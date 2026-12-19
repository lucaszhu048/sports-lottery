"""UK match dates, completed league games only. Live and replay use the same features."""

from collections import defaultdict
from datetime import date, datetime
import csv
import io
import math
import json
from zoneinfo import ZoneInfo

from . import markets, learning

SCHEMA = "form-1"
UK = ZoneInfo("Europe/London")


def history(raw, div, season):
    games = []
    seen = set()
    for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        if not r.get("FTR"):
            continue
        d = datetime.strptime(r["Date"], "%d/%m/%Y").date()
        teams = r["HomeTeam"], r["AwayTeam"]
        h, a = int(r["FTHG"]), int(r["FTAG"])
        if (
            r["Div"] != div
            or d.year - (d.month < 7) != 2000 + int(season[:2])
            or teams in seen
            or not all(teams)
            or teams[0] == teams[1]
            or min(h, a) < 0
            or r["FTR"] != ("H" if h > a else "A" if a > h else "D")
        ):
            raise ValueError("Unexpected league history")
        seen.add(teams)
        try:
            pair = (float(r["HxG"]), float(r["AxG"]))
            if not all(0 <= v <= 15 for v in pair) or sum(pair) == 0:
                pair = None
        except (TypeError, ValueError, KeyError):
            pair = None
        games.append((d, teams, (h, a), pair))
    if not games:
        raise ValueError("No completed games")
    return sorted(games)


def stats(games, teams, kickoff, cutoff):
    prior = [g for g in games if g[0] < min(cutoff, kickoff)]
    if not prior:
        return None
    sides = []
    for side, name in enumerate(teams):
        matches = [g for g in prior if name in g[1]]
        if not matches:
            return None
        ages = [(kickoff - g[0]).days for g in matches]
        venue = [g for g in matches if name == g[1][side]][-5:]
        last = matches[-10:]
        x = [g[3] if g[1][0] == name else g[3][::-1] for g in last if g[3] is not None]
        rec = dict(
            n=len(matches),
            last=matches[-1][0].isoformat(),
            gap=ages[-1],
            d14=sum(v <= 14 for v in ages),
            d30=sum(v <= 30 for v in ages),
            venue=len(venue),
            gd=sum(g[2][side] - g[2][1 - side] for g in venue),
            xn=len(x),
        )
        if len(x) >= 5:
            rec.update(
                xg=sum(g[0] for g in x) / len(x), xga=sum(g[1] for g in x) / len(x)
            )
        sides.append(rec)
    out = dict(asOf=prior[-1][0].isoformat(), sides=sides)
    pairs = [g[3] for g in prior if g[3] is not None]
    if min(t["xn"] for t in sides) >= 5:
        mean = [sum(p[i] for p in pairs) / len(pairs) for i in (0, 1)]
        avg = sum(mean) / 2

        def ratio(t, k):
            return (t[k] * t["xn"] + 6 * avg) / (avg * (t["xn"] + 6))

        rates = [
            max(
                0.15,
                min(5, mean[i] * ratio(sides[i], "xg") * ratio(sides[1 - i], "xga")),
            )
            for i in (0, 1)
        ]
        out.update(rates=rates, xgProb=poisson(rates))
    return out


def poisson(rates):
    def mass(rate):
        p = [math.exp(-rate)]
        for i in range(1, 25):
            p.append(p[-1] * rate / i)
        return p

    p = [0.0, 0.0, 0.0]
    a, b = map(mass, rates)
    for i, v in enumerate(a):
        for j, w in enumerate(b):
            p[0 if i > j else 1 if i == j else 2] += v * w
    return [v / sum(p) for v in p]


def signals(profile):
    a, b = profile["sides"]

    def load(t):
        return [min(10, t["gap"]) / 5, t["d14"] / 2, t["d30"] / 4]

    return [i - j for i, j in zip(load(a), load(b))] + [
        a["gd"] / (a["venue"] + 3) - b["gd"] / (b["venue"] + 3)
    ]


def risk_features(p, features):
    i = max(range(3), key=p.__getitem__)
    if i == 1 or p[i] < 0.50:
        return None
    sign = 1 if i == 0 else -1
    return [1.0, (p[i] - 0.60) * 5, p[1] * 3, sign, *[v * sign for v in features]]


def adjust(p, features, weights):
    v = sum(a * b for a, b in zip(features, weights, strict=True))
    q = [p[0] * math.exp(v), p[1], p[2] * math.exp(-v)]
    return [a / sum(q) for a in q]


def predict(profile, p, model):
    if min(t["n"] for t in profile["sides"]) < 5:
        return {}
    features = signals(profile)
    result = {}
    if profile.get("xgProb"):
        q = adjust(p, features, model["both"])
        result["context"] = [0.8 * a + 0.2 * b for a, b in zip(q, profile["xgProb"])]
    x = risk_features(p, features)
    if x:
        idx = p.index(max(p))
        delta = sum(a * b for a, b in zip(x, model["risk"], strict=True))
        risk = 1 / (1 + math.exp(math.log(p[idx] / (1 - p[idx])) + (-delta)))
        result["upset"] = dict(index=idx, base=1 - p[idx], prob=risk)
    return result


def cached(root, div, season, now, fetch):
    path = root / "form" / f"{div}{season}.csv"
    path.parent.mkdir(exist_ok=True)
    if path.exists() and 0 <= now.timestamp() - path.stat().st_mtime < 6 * 3600:
        return history(path.read_bytes(), div, season)
    raw = fetch(f"https://www.football-data.co.uk/mmz4281/{season}/{div}.csv")
    games = history(raw, div, season)
    if path.exists():
        try:
            previous = history(path.read_bytes(), div, season)
        except ValueError:
            previous = []
        if len(games) < len(previous):
            raise ValueError("Truncated league history")
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(raw)
    tmp.replace(path)
    return games


def projection(model):
    """Whitelist only summary numbers. Never pass weights to the public feed."""
    if model["schema"] != SCHEMA or type(model["n"]) is not int or model["n"] <= 0:
        raise ValueError("Invalid form model")
    for name, size in [("both", 4), ("risk", 8)]:
        if len(model[name]) != size or not all(
            math.isfinite(v) and abs(v) <= 5 for v in model[name]
        ):
            raise ValueError("Invalid weights")
    out = dict(n=model["n"], through=date.fromisoformat(model["through"]).isoformat())
    for group, keys in [
        ("all", ["market", "load", "venue", "both", "risk"]),
        ("xg", ["market", "xg", "xgBlend", "context"]),
    ]:
        out[group] = {}
        for key in keys:
            v = model["validation"][group][key]
            fields = (
                ("n", "misses", "forecast", "prior", "baseBrier", "brier")
                if key == "risk"
                else ("n", "hits", "loss", "brier")
            )
            values = {k: v[k] for k in fields}
            if (
                not all(
                    type(x) in (float, int) and math.isfinite(x) and x >= 0
                    for x in values.values()
                )
                or not 0 < v["n"]
                or v["misses" if key == "risk" else "hits"] > v["n"]
            ):
                raise ValueError("Invalid validation scores")
            out[group][key] = values
    return out


def attach(rows, root, now, fetch):
    targets = defaultdict(list)
    for r in rows:
        if (
            not r.get("international")
            or not r.get("normal")
            or r["closed"]
            or r["score"] is not None
        ):
            continue
        key = markets.local_key(r)
        if not key:
            continue
        div, kick, home, away = key
        d = kick.astimezone(UK).date()
        year = d.year % 100 - (d.month < 7)
        targets[div, f"{year:02}{year + 1:02}"].append((r, d, (home, away)))
    path = root / "form-model.json"
    model = json.loads(path.read_text()) if path.exists() else None
    public = projection(model) if model else None
    today = now.astimezone(UK).date()
    if model and (
        model["schema"] != SCHEMA or date.fromisoformat(model["through"]) >= today
    ):
        raise ValueError("Wrong form model cutoff")
    for (div, season), group in targets.items():
        try:
            games = cached(root, div, season, now, fetch)
        except (ValueError, KeyError, TypeError, OSError) as error:
            print("跳过联赛历史", div, type(error).__name__, flush=True)
            continue
        for r, d, teams in group:
            profile = stats(games, teams, d, today)
            if not profile:
                continue
            # Avoid outdated rest or workload estimates if the other feed is ahead.
            if any(
                stamp
                and datetime.fromisoformat(stamp).astimezone(UK).date().isoformat()
                > side["last"]
                for stamp, side in zip(
                    r["extra"].get("lastKickoffs", []), profile["sides"]
                )
            ):
                continue
            if model and date.fromisoformat(model["through"]) < d:
                p = learning.implied(r["international"]["avg"], 3)
                profile.update(
                    predict(profile, p, model),
                    through=public["through"],
                    trainN=public["n"],
                    schema=SCHEMA,
                )
            r["profile"] = profile
    return public
