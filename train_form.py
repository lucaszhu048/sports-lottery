"""Time-split comparisons of league workload, venue form, xG and upset probabilities."""

import argparse
import json
from pathlib import Path
import numpy as np
from scipy.optimize import minimize
from scipy.special import expit, logsumexp
from feeds import performance as F, learning, markets
import train


def samples(root, season, download):
    batch = train.load(root, season, download, [])
    leagues = {}
    for div in markets.LEAGUE.values():
        path = root / "leagues" / f"{div}{season}.csv"
        if div == "E0" and season != "2627" and (root / f"{season}.csv").exists():
            path = root / f"{season}.csv"
        leagues[div] = F.history(path.read_bytes(), div, season)
    out = []
    for r in batch:
        day, div, _, teams, _, quote = r
        profile = F.stats(leagues[div], teams, day, day)
        if not profile or min(t["n"] for t in profile["sides"]) < 5:
            continue
        out.append((r, profile, learning.implied(quote["avg"], 3)))
    return out


def fit(data):
    p = np.array([p for _, _, p in data])
    x = np.array([F.signals(g) for _, g, _ in data])
    y = np.array([r[-2] for r, _, _ in data])
    off = np.log(p)
    sign = np.array([1, 0, -1])

    def train_adjust(weights):
        scores = off + np.outer(x @ weights, sign)
        logp = scores - logsumexp(scores, axis=1, keepdims=True)
        grad = x.T @ (np.exp(logp) @ sign - sign[y])
        return -logp[np.arange(len(y)), y].sum() + 50 * (
            weights @ weights
        ), grad + 100 * weights

    def solve(fn, n):
        sol = minimize(fn, np.zeros(n), method="BFGS", jac=True, tol=1e-5)
        if not sol.success:
            raise ValueError(sol.message)
        return sol.x.tolist()

    models = {}
    original = x.copy()
    for name, mask in [
        ("load", [1, 1, 1, 0]),
        ("venue", [0, 0, 0, 1]),
        ("both", [1, 1, 1, 1]),
    ]:
        x = original * np.array(mask)
        models[name] = solve(train_adjust, 4)
    risk = [F.risk_features(q, z) for q, z in zip(p, original)]
    idx = [i for i, f in enumerate(risk) if f]
    features = np.array([risk[i] for i in idx])
    target = (p[idx].argmax(1) != y[idx]).astype(float)
    top = p[idx].max(1)
    prior = np.log((1 - top) / top)

    def binary(weights):
        s = prior + features @ weights
        return np.sum(np.logaddexp(0, s) - s * target) + 50 * (
            weights @ weights
        ), features.T @ (expit(s) - target) + 100 * weights

    models["risk"] = solve(binary, features.shape[1])
    return dict(
        schema=F.SCHEMA,
        through=max(r[0] for r, _, _ in data).isoformat(),
        n=len(data),
        riskN=len(idx),
        **models,
    )


def evaluate(data, model):
    rows = [r for r, _, _ in data]
    metrics = {}

    def scores(key, ps, ref=None):
        a, loss = train.score(rows, np.array(ps))
        if ref is not None:
            a["deltaCI"] = train.intervals(loss - ref, rows)
        metrics[key] = a
        return loss

    baseline = scores("market", [p for _, _, p in data])
    for k in ("load", "venue", "both"):
        scores(k, [F.adjust(p, F.signals(g), model[k]) for _, g, p in data], baseline)
    if all("xgProb" in g for _, g, _ in data):
        scores("xg", [g["xgProb"] for _, g, _ in data], baseline)
        scores(
            "xgBlend",
            [[0.8 * a + 0.2 * b for a, b in zip(p, g["xgProb"])] for _, g, p in data],
            baseline,
        )
        scores(
            "context", [F.predict(g, p, model)["context"] for _, g, p in data], baseline
        )
    actual, prior, pred = [], [], []
    for r, g, p in data:
        risk = F.predict(g, p, model).get("upset")
        if risk:
            actual.append(int(r[-2] != risk["index"]))
            prior.append(risk["base"])
            pred.append(risk["prob"])
    a = np.array(actual)
    metrics["risk"] = dict(
        n=len(a),
        misses=sum(actual),
        forecast=float(np.mean(pred)),
        prior=float(np.mean(prior)),
        brier=float(np.mean((a - pred) ** 2)),
        baseBrier=float(np.mean((a - prior) ** 2)),
    )
    return metrics


def run(root, download=False):
    past = [x for s in train.TRAIN for x in samples(root, s, download)]
    model = fit(past)
    tests = {s: samples(root, s, download) for s in train.TEST}
    total = tests["2526"] + tests["2627"]
    if min(r[0] for r, _, _ in total).isoformat() <= model["through"]:
        raise ValueError("Overlapping samples")
    available = [t for t in tests["2627"] if t[1].get("xgProb")]
    model["validation"] = {
        k: evaluate(batch, model)
        for k, batch in {**tests, "all": total, "xg": available}.items()
    }
    return model


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true")
    parser.add_argument(
        "--data", type=Path, default=Path(__file__).resolve().parent / "data"
    )
    args = parser.parse_args()
    results = run(args.data, args.download)
    out = args.data / "form-model.json"
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(results, indent=2, allow_nan=False))
    tmp.replace(out)
    print(results["n"], results["riskN"])
    for k in ("all", "xg"):
        print(k, results["validation"][k])
