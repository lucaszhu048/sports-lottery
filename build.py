"""Build the private, standalone research notebook with Python 3.10+."""

import argparse
import artwork
import csv
import hashlib
import io
import json
from datetime import datetime
from pathlib import Path
import sqlite3
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DIST = ROOT / "dist"
FIELDS = (ROOT / "samples/fixtures.csv").read_text().splitlines()[0].split(",")
SEASONS = [f"{y}{y + 1}" for y in range(19, 26)]
SOURCE = "https://www.football-data.co.uk/mmz4281/{}/E0.csv"
TEAMS = dict(
    zip(
        "Arsenal|Aston Villa|Bournemouth|Brentford|Brighton|Burnley|Chelsea|Crystal Palace|Everton|Fulham|Ipswich|Leeds|Leicester|Liverpool|Luton|Man City|Man United|Newcastle|Norwich|Nott'm Forest|Sheffield United|Southampton|Sunderland|Tottenham|Watford|West Brom|West Ham|Wolves".split(
            "|"
        ),
        "阿森纳 阿斯顿维拉 伯恩茅斯 布伦特福德 布莱顿 伯恩利 切尔西 水晶宫 埃弗顿 富勒姆 伊普斯维奇 利兹联 莱斯特城 利物浦 卢顿 曼城 曼联 纽卡斯尔 诺维奇 诺丁汉森林 谢菲联 南安普顿 桑德兰 热刺 沃特福德 西布朗 西汉姆联 狼队".split(),
        strict=True,
    )
)


TEAMS.update({"Coventry": "考文垂", "Hull": "赫尔城"})


def parse_season(content, season, partial=False):
    rows = []
    for i, r in enumerate(csv.DictReader(io.StringIO(content.decode("utf-8-sig"))), 1):
        day = datetime.strptime(r["Date"], "%d/%m/%Y")
        if day.year not in (2000 + int(season[:2]), 2000 + int(season[2:])):
            raise ValueError(f"Wrong season {season}")
        score = [int(r[k]) for k in ("FTHG", "FTAG")]
        odds = [float(r["Avg" + k]) for k in "HDA"]
        if min(score) < 0 or not all(1 < x <= 1000 for x in odds):
            raise ValueError(f"Invalid data, season {season}, game {i}")
        rows.append(
            [
                day.date().isoformat(),
                r["Time"],
                "英超",
                f"{season}-{i:03}",
                TEAMS.get(r["HomeTeam"], r["HomeTeam"]),
                TEAMS.get(r["AwayTeam"], r["AwayTeam"]),
                *odds,
                "",
                "",
                "",
                "",
                *score,
            ]
        )
    if (
        not rows
        or (not partial and len(rows) != 380)
        or len({(r[4], r[5]) for r in rows}) != len(rows)
    ):
        raise ValueError(f"Incomplete season {season}")
    return rows


def history():
    DATA.mkdir(exist_ok=True)
    db = sqlite3.connect(DATA / "history.sqlite")
    db.execute(
        "CREATE TABLE IF NOT EXISTS games (" + ",".join(FIELDS) + ", PRIMARY KEY (date,home,away))"
    )
    manifests = []
    with db:
        db.execute("DELETE FROM games")
        for season in SEASONS:
            path = DATA / f"{season}.csv"
            url = SOURCE.format(season)
            raw = path.read_bytes() if path.exists() else urlopen(url, timeout=30).read()
            rows = parse_season(raw, season)
            path.write_bytes(raw)
            manifests.append(dict(url=url, games=len(rows), sha256=hashlib.sha256(raw).hexdigest()))
            db.executemany("INSERT INTO games VALUES (" + ",".join("?" * len(FIELDS)) + ")", rows)
    f = io.StringIO()
    writer = csv.writer(f)
    writer.writerow(FIELDS)
    writer.writerows(db.execute("SELECT * FROM games ORDER BY date, time, code"))
    db.close()
    (DATA / "sources.json").write_text(json.dumps(manifests, indent=2))
    (DATA / "history.csv").write_text(f.getvalue())
    return f.getvalue()


def build(sample_only=False):
    contents = {
        "sample": (ROOT / "samples/fixtures.csv").read_text(),
        "epl": "" if sample_only else history(),
    }
    render(contents, DIST / "football.html", None)


def render(contents, target, feed):
    web = ROOT / "web"
    html = (web / "index.html").read_text()
    for name in ("theme.css", "dixon-coles.js", "engine.js", "feed.js", "app.js"):
        html = html.replace("<!-- " + name + " -->", (web / name).read_text())
    html = artwork.embed(html)
    html = html.replace(
        "/* datasets */", json.dumps(contents, ensure_ascii=False).replace("<", r"\u003c")
    )
    DIST.mkdir(exist_ok=True)
    html = html.replace("/* feed */", json.dumps(feed, ensure_ascii=False).replace("<", r"\u003c"))
    tmp = target.with_suffix(".tmp")
    tmp.write_text(html, encoding="utf-8")
    tmp.replace(target)
    print(target, target.stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample-only", action="store_true", help="Skip historical downloads")
    build(parser.parse_args().sample_only)
