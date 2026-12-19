"""Train on prior seasons and replay later fixtures. Writes model and aggregate metrics locally."""

import argparse
import csv
from datetime import date, datetime
import io
import sys
import json
from pathlib import Path
from urllib.request import urlopen
from collections import defaultdict

import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp
from sklearn.ensemble import GradientBoostingClassifier

from feeds import learning
from feeds.markets import LEAGUE, prices, goals

TRAIN = ("2223", "2324", "2425")
TEST = ("2526", "2627")
END = date(2026, 12, 14)


def load(root, season, download, records):
    batch = []
    for div in LEAGUE.values():
        file = root / "leagues" / f"{div}{season}.csv"
        if div == "E0" and season != "2627" and (root / f"{season}.csv").exists():
            file = root / f"{season}.csv"
        if not file.exists() and download:
            file.parent.mkdir(parents=True, exist_ok=True)
            with urlopen(
                f"https://www.football-data.co.uk/mmz4281/{season}/{div}.csv",
                timeout=30,
            ) as resp:
                raw = resp.read(2_000_000)
            if not raw.decode("utf-8-sig").startswith("Div,Date,"):
                raise ValueError("Invalid data file")
            file.write_bytes(raw)
        seen = set()
        for r in csv.DictReader(io.StringIO(file.read_text(encoding="utf-8-sig"))):
            day = datetime.strptime(r["Date"], "%d/%m/%Y").date()
            if day > END:
                continue
            teams = (r["HomeTeam"], r["AwayTeam"])
            diff = int(r["FTHG"]) - int(r["FTAG"])
            outcome = 0 if diff > 0 else 1 if diff == 0 else 2
            if (
                r["Div"] != div
                or teams in seen
                or day.year - (day.month < 7) != 2000 + int(season[:2])
                or r["FTR"] != "HDA"[outcome]
            ):
                raise ValueError(f"Invalid fixture in {file}")
            seen.add(teams)
            # Same whitelist as the hourly collector. Never use closing fields or post-match stats.
            q = dict(
                avg=prices(r, "Avg"), books={"B365": prices(r, "B365")}, total=goals(r)
            )
            records.append(
                ((day, div, r["Time"], teams), q["avg"], int(r["FTHG"]), int(r["FTAG"]))
            )
            inputs = learning.features(q)
            if not inputs:
                print(f"Exclude invalid quote {div} {day}", file=sys.stderr)
                continue
            batch.append((day, div, r["Time"], teams, outcome, q))
        expected = (
            306 if div in ("D1", "N1") or (div == "F1" and season != "2223") else 380
        )
        if not seen or (season != "2627" and len(seen) != expected):
            raise ValueError(f"Incomplete {file}")
    return sorted(batch)


def arrays(rows):
    p, x = zip(*(learning.features(r[-1]) for r in rows))
    return np.array(p), np.array(x), np.array([r[-2] for r in rows])


def fit(rows):
    p, x, y = arrays(rows)
    target = np.eye(3)[y]

    # Ridge-regularized multinomial regression with log market probabilities as offset.
    def objective(w):
        score = np.log(p) + x @ w
        logp = score - logsumexp(score, axis=1, keepdims=True)
        delta = np.exp(logp) - target
        return -(target * logp).sum() + 50 * (w @ w), np.einsum(
            "ij,ijk->k", delta, x
        ) + 100 * w

    res = minimize(
        objective, np.zeros(learning.SIZE), jac=True, method="BFGS", tol=1e-5
    )
    if not res.success:
        raise ValueError(res.message)
    return dict(
        schema=learning.SCHEMA,
        through=max(r[0] for r in rows).isoformat(),
        weights=res.x.tolist(),
        n=len(rows),
    )


def intervals(delta, rows):
    keys = [r[0].isocalendar()[:2] for r in rows]
    idx = np.unique(keys, axis=0, return_inverse=True)[1].ravel()
    n = np.bincount(idx)
    totals = np.bincount(idx, weights=delta)
    draws = np.random.default_rng(20261219).integers(len(n), size=(10000, len(n)))
    return np.quantile(totals[draws].sum(1) / n[draws].sum(1), [0.025, 0.975]).tolist()


def score(rows, p):
    y = np.array([r[-2] for r in rows])
    hits = (p.argmax(1) == y).astype(int)
    loss = -np.log(p[np.arange(len(y)), y])
    days = defaultdict(list)
    for i, r in enumerate(rows):
        days[r[0]].append(i)
    pairs = [
        sorted(ix, key=lambda i: -max(p[i]))[:2] for ix in days.values() if len(ix) >= 2
    ]
    return dict(
        n=len(rows),
        hits=int(hits.sum()),
        loss=float(loss.mean()),
        brier=float(np.mean(np.sum((p - np.eye(3)[y]) ** 2, axis=1))),
        pairDays=len(pairs),
        pairHits=int(sum(hits[a] * hits[b] for a, b in pairs)),
    ), loss


def evaluate(rows, model, tree):
    p, x, _ = arrays(rows)
    forecast = np.array(
        [learning.predict(r[-1], model, r[0]) for r in rows], dtype=float
    )
    if forecast.shape != p.shape or not np.isfinite(forecast).all():
        raise ValueError("Overlapping dates or missing predictions")
    tree_p = tree.predict_proba(x.reshape(len(rows), -1))
    baseline, ll = score(rows, p)
    ml, ml_ll = score(rows, forecast)
    boost, _ = score(rows, tree_p)
    return dict(
        start=rows[0][0].isoformat(),
        end=rows[-1][0].isoformat(),
        market=baseline,
        ml=ml,
        boost=boost,
        deltaCI=intervals(ml_ll - ll, rows),
    )


def existing_comparison(records, test, model):
    """Rebuild the existing offline models, including prior scores without valid ML inputs."""
    import subprocess
    from build import FIELDS

    data = io.StringIO()
    writer = csv.writer(data)
    writer.writerow(FIELDS)
    records = sorted(records)
    for i, (key, odds, h, a) in enumerate(records):
        d, div, t, teams = key
        writer.writerow(
            [d, t, div, f"g{i}", *teams, *(odds or ["", "", ""]), "", "", "", "", h, a]
        )
    js = """
    const E=require('./web/engine');
    const s=require('node:fs').readFileSync(0,'utf8');
    const rows=E.rollingDC(E.run(s)).rows;
    console.log(JSON.stringify(Object.fromEntries(rows.map(r=>{
      const {base,model,dc,actual}=r.offers[0];
      return [r.code, {base,model,dc,actual}];
    }))));
    """
    output = json.loads(
        subprocess.check_output(
            ["node", "-e", js],
            cwd=Path(__file__).resolve().parent,
            input=data.getvalue(),
            text=True,
            timeout=180,
        )
    )
    forecasts = {r[0]: output[f"g{i}"] for i, r in enumerate(records)}
    rows = [
        r for r in test if forecasts[r[:4]].get("dc") and forecasts[r[:4]].get("model")
    ]
    if any(forecasts[r[:4]]["actual"] != r[-2] for r in rows):
        raise ValueError("Scoring mismatch")
    ps = {
        k: np.array([forecasts[r[:4]][k] for r in rows])
        for k in ("base", "model", "dc")
    }
    if not np.allclose(ps["base"], arrays(rows)[0]):
        raise ValueError("Market mismatch")
    ps["blend"] = 0.8 * ps["base"] + 0.2 * ps["model"]
    ps["ml"] = np.array([learning.predict(r[-1], model, r[0]) for r in rows])
    return {k: score(rows, p)[0] for k, p in ps.items()}


def train(root, download, compare=False):
    records = []
    rows = sorted(r for s in TRAIN for r in load(root, s, download, records))
    tests = {s: load(root, s, download, records) for s in TEST}
    if rows[-1][0] >= min(r[0] for batch in tests.values() for r in batch):
        raise ValueError("Training must precede evaluation")
    model = fit(rows)
    _, x, y = arrays(rows)
    tree = GradientBoostingClassifier(
        n_estimators=80,
        max_depth=2,
        min_samples_leaf=100,
        learning_rate=0.05,
        random_state=42,
    )
    tree.fit(x.reshape(len(rows), -1), y)
    tests["all"] = sorted(r for batch in tests.values() for r in batch)
    model["validation"] = {
        s: evaluate(batch, model, tree) for s, batch in tests.items()
    }
    if compare:
        model["comparison"] = existing_comparison(records, tests["all"], model)
    return model


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument(
        "--data", type=Path, default=Path(__file__).resolve().parent / "data"
    )
    cli.add_argument("--download", action="store_true")
    cli.add_argument(
        "--compare",
        action="store_true",
        help="compare original, blend and DC on the same fixtures",
    )
    args = cli.parse_args()
    model = train(args.data, args.download, args.compare)
    path = args.data / "ml-model.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(model, indent=2, allow_nan=False), encoding="utf8")
    tmp.replace(path)
    print(path.read_text())
