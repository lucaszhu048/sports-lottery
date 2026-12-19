"""Optional pre-closing Football-Data prices. No guessing, no closing fields."""

import csv
import io
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

SOURCE = "https://www.football-data.co.uk/fixtures.csv"
BOOKS = ("B365", "BW", "BFD", "BV")
LEAGUE = {
    "英超": "E0",
    "西甲": "SP1",
    "意甲": "I1",
    "德甲": "D1",
    "荷甲": "N1",
    "法甲": "F1",
}
# Explicit identities only. Do not infer a team's identity from odds or kickoff alone.
ALIASES = {
    "Newcastle United": "Newcastle",
    "Racing Santander": "Santander",
    "FC Cologne": "FC Koln",
    "SV Elversberg": "Elversberg",
    "Hamburg SV": "Hamburg",
    "AFC Bournemouth": "Bournemouth",
    "Coventry City": "Coventry",
    "Leeds United": "Leeds",
    "Manchester City": "Man City",
    "Hull City": "Hull",
    "Brighton & Hove Albion": "Brighton",
    "Ipswich Town": "Ipswich",
    "Leicester City": "Leicester",
    "Nottingham Forest": "Nott'm Forest",
    "West Ham United": "West Ham",
    "Wolverhampton Wanderers": "Wolves",
    "Bayer Leverkusen": "Leverkusen",
    "Eintracht Frankfurt": "Ein Frankfurt",
    "SC Freiburg": "Freiburg",
    "VfB Stuttgart": "Stuttgart",
    "Internazionale": "Inter",
    "Athletic Club": "Ath Bilbao",
    "Real Sociedad": "Sociedad",
    "Real Betis": "Betis",
    "Espanyol": "Espanol",
    "Paris Saint-Germain": "Paris SG",
    "FC Utrecht": "Utrecht",
    "AS Roma": "Roma",
    "AC Milan": "Milan",
    "Tottenham Hotspur": "Tottenham",
    "Borussia Dortmund": "Dortmund",
    "NEC Nijmegen": "Nijmegen",
    "ADO Den Haag": "Den Haag",
    "Rayo Vallecano": "Vallecano",
    "Málaga": "Malaga",
    "Celta Vigo": "Celta",
    "Atlético Madrid": "Ath Madrid",
    "Manchester United": "Man United",
    "1. FC Union Berlin": "Union Berlin",
    "TSG Hoffenheim": "Hoffenheim",
    "Borussia Mönchengladbach": "M'gladbach",
}


def fixture_key(r):
    dt = datetime.strptime(r["Date"] + " " + r["Time"], "%d/%m/%Y %H:%M").replace(
        tzinfo=ZoneInfo("Europe/London")
    )
    return r["Div"], dt, r["HomeTeam"], r["AwayTeam"]


def local_key(r):
    names = (r.get("extra") or {}).get("names") or []
    if len(names) != 2 or r["league"] not in LEAGUE:
        return None
    return (
        LEAGUE[r["league"]],
        datetime.fromisoformat(r["kickoff"]),
        *(ALIASES.get(n, n) for n in names),
    )


def prices(row, prefix):
    try:
        triple = [float(row[prefix + side]) for side in "HDA"]
    except (KeyError, ValueError, TypeError):
        return None
    return triple if all(1 < v <= 1000 for v in triple) else None


def goals(row):
    try:
        pair = [float(row["Avg>2.5"]), float(row["Avg<2.5"])]
    except (ValueError, KeyError, TypeError):
        return None
    return pair if all(1 < v <= 1000 for v in pair) else None


def attach(rows, raw, at):
    source = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    headers = source.fieldnames or []
    if len(set(headers)) != len(headers) or not {
        "Div",
        "Date",
        "Time",
        "HomeTeam",
        "AwayTeam",
        "AvgH",
        "AvgD",
        "AvgA",
    } <= set(headers):
        raise ValueError("Unexpected Football-Data fixtures schema")
    index = defaultdict(list)
    for f in source:
        if f["Div"] not in LEAGUE.values():
            continue
        try:
            key = fixture_key(f)
        except (TypeError, ValueError):
            continue
        index[key].append(f)
    for r in rows:
        if (
            r["score"] is not None
            or r["closed"]
            or not r["normal"]
            or at >= min(datetime.fromisoformat(r[k]) for k in ("end", "kickoff"))
        ):
            continue
        matches = index.get(local_key(r), [])
        if len(matches) != 1:
            continue
        f = matches[0]
        avg = prices(f, "Avg")
        if not avg:
            continue
        books = {b: p for b in BOOKS if (p := prices(f, b))}
        r["international"] = {
            "at": at.isoformat(),
            "avg": avg,
            "books": books,
            "total": goals(f),
        }
