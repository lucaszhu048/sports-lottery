"""Optional multi-league validation. Only aggregate metrics go into the local report."""

import csv
from datetime import datetime
import io
import json
import subprocess
from urllib.request import urlopen

import build

LEAGUES = {
    "E0": "英超",
    "D1": "德甲",
    "SP1": "西甲",
    "I1": "意甲",
    "N1": "荷甲",
    "F1": "法甲",
}
SEASONS = ("2223", "2324", "2425", "2526")


def read_season(folder, league, season):
    path = folder / (league + season + ".csv")
    if league == "E0" and (build.DATA / (season + ".csv")).exists():
        path = build.DATA / (season + ".csv")
    if path.exists():
        raw = path.read_bytes()
    else:
        url = f"https://www.football-data.co.uk/mmz4281/{season}/{league}.csv"
        with urlopen(url, timeout=25) as response:
            raw = response.read(2_000_000)
    records = []
    pairs = set()
    for i, r in enumerate(csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))):
        day = datetime.strptime(r["Date"], "%d/%m/%Y")
        home, away = r["HomeTeam"], r["AwayTeam"]
        if (
            r["Div"] != league
            or day.year % 100 not in (int(season[:2]), int(season[2:]))
            or (home, away) in pairs
        ):
            raise ValueError(f"Invalid fixture in {league} {season}")
        pairs.add((home, away))
        records.append(
            [
                day.date().isoformat(),
                r["Time"],
                LEAGUES[league],
                f"{season}-{i}",
                home,
                away,
                *[float(r[k]) for k in ("AvgH", "AvgD", "AvgA")],
                "",
                "",
                "",
                "",
                int(r["FTHG"]),
                int(r["FTAG"]),
            ]
        )
    expected = (
        306 if league in ("D1", "N1") or (league == "F1" and season != "2223") else 380
    )
    if len(records) != expected:
        raise ValueError(f"Incomplete {league} {season}")
    if not path.exists():
        path.write_bytes(raw)
    return records


def benchmark(folder):
    folder.mkdir(parents=True, exist_ok=True)
    sources = {}
    for league, label in LEAGUES.items():
        text = io.StringIO()
        writer = csv.writer(text)
        writer.writerow(build.FIELDS)
        for season in SEASONS:
            writer.writerows(read_season(folder, league, season))
        sources[label] = text.getvalue()
    result = subprocess.run(
        ["node", str(build.ROOT / "benchmark.js")],
        input=json.dumps(sources),
        check=True,
        text=True,
        capture_output=True,
        timeout=120,
    )
    build.DIST.mkdir(exist_ok=True)
    (build.DIST / "leagues.md").write_text(result.stdout, encoding="utf-8")
    print(result.stdout)


if __name__ == "__main__":
    benchmark(build.DATA / "leagues")
