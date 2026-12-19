"""Small, versioned, pre-match classifier. Only the trainer needs scientific packages."""

from datetime import date
import json
import math

SCHEMA = "residual-1"
SIZE = 5


def implied(prices, n):
    if (
        not isinstance(prices, (tuple, list))
        or len(prices) != n
        or not all(type(x) in (int, float) and 1 < x <= 1000 for x in prices)
    ):
        return None
    inv = [1 / x for x in prices]
    return [v / sum(inv) for v in inv]


def features(quote):
    p = implied(quote.get("avg"), 3)
    ref = implied((quote.get("books") or {}).get("B365"), 3)
    total = implied(quote.get("total"), 2)
    if not p or not ref or not total:
        return None
    # Log market probabilities are the offset. Home and draw corrections are relative to away.
    x = [
        [
            math.log(q),
            float(i == 0),
            float(i == 1),
            float(i == 1) * (total[0] - 0.5) * 5,
            (ref[i] - q) * 10,
        ]
        for i, q in enumerate(p)
    ]
    return p, x


def predict(quote, model, day):
    inputs = features(quote)
    if (
        not inputs
        or model.get("schema") != SCHEMA
        or date.fromisoformat(model["through"]) >= day
    ):
        return None
    w = model["weights"]
    if len(w) != SIZE or any(not math.isfinite(v) or abs(v) > 5 for v in w):
        return None
    p, x = inputs
    scores = [
        math.log(q) + sum(a * b for a, b in zip(v, w, strict=True))
        for q, v in zip(p, x)
    ]
    raw = [math.exp(z - max(scores)) for z in scores]
    return [a / sum(raw) for a in raw]


def apply(rows, path, day):
    if not path.exists():
        return None
    model = json.loads(path.read_text(encoding="utf-8"))
    if model.get("schema") != SCHEMA or type(model["n"]) is not int or model["n"] < 1:
        raise ValueError("Invalid model metadata")
    public = projection(model)
    staged = []
    for r in rows:
        source = r.get("international")
        if not source or not r.get("normal") or r["closed"] or r["score"] is not None:
            continue
        probability = predict(
            source, model, min(day, date.fromisoformat(r["kickoff"][:10]))
        )
        if probability:
            staged.append((r, probability))
    for r, probability in staged:
        r["ml"] = dict(
            probability=probability,
            schema=SCHEMA,
            through=model["through"],
            n=model["n"],
        )
    return public


def projection(model):
    """Expose only dated aggregate scores, never the model file or input records."""
    result = {
        "through": date.fromisoformat(model["through"]).isoformat(),
        "n": model["n"],
    }
    for season in ("2526", "2627", "all"):
        stats = model["validation"][season]
        entry = {k: date.fromisoformat(stats[k]).isoformat() for k in ("start", "end")}
        if entry["start"] <= result["through"] or entry["start"] > entry["end"]:
            raise ValueError("Invalid validation dates")
        for key in ("market", "ml", "boost"):
            v = stats[key]
            numbers = {k: v[k] for k in ("hits", "n", "loss", "brier")}
            if (
                not all(
                    type(x) in (float, int) and math.isfinite(x) and x >= 0
                    for x in numbers.values()
                )
                or not 0 < v["n"]
                or v["hits"] > v["n"]
            ):
                raise ValueError("Invalid validation scores")
            entry[key] = numbers
        result[season] = entry
    return result
