"""Match by competition, both team IDs and kickoff. Never guess from odds."""

from datetime import datetime, timedelta, timezone
import json
import re
from .lottery import CN

ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer/"
LEAGUES = {
    "欧协联": "uefa.europa.conf",
    "欧冠": "uefa.champions",
    "欧罗巴": "uefa.europa",
    "英超": "eng.1",
    "英冠": "eng.2",
    "西甲": "esp.1",
    "德甲": "ger.1",
    "德乙": "ger.2",
    "意甲": "ita.1",
    "法甲": "fra.1",
    "法国杯": "fra.coupe_de_france",
    "澳超": "aus.1",
    "美职足": "usa.1",
    "荷乙": "ned.2",
    "荷甲": "ned.1",
}
# Team dictionary only. A missing alias disables enrichment, not the original fixture.
TEAMS = {
    "不来梅": 137,
    "中日德兰": 572,
    "亚特兰大": 105,
    "伊普斯": 373,
    "伊普斯维奇": 373,
    "伯恩茅斯": 349,
    "切尔西": 363,
    "利兹联": 357,
    "利物浦": 364,
    "北西兰": 3101,
    "图卢兹": 179,
    "埃弗顿": 368,
    "奥斯纳": 7013,
    "富勒姆": 370,
    "尼斯": 2502,
    "布伦特": 337,
    "布伦特福德": 337,
    "布兰": 620,
    "布莱顿": 331,
    "库奥皮奥": 8169,
    "弗洛西诺": 4057,
    "悉尼FC": 5327,
    "拉齐奥": 112,
    "拜仁": 132,
    "摩纳哥": 174,
    "斯海杜克": 489,
    "新英格兰": 189,
    "曼城": 382,
    "曼联": 360,
    "根特": 3611,
    "格拉夫": 144,
    "桑德兰": 366,
    "森林": 393,
    "水晶宫": 384,
    "温哥华": 9727,
    "热刺": 367,
    "特拉布宗": 997,
    "特温特": 152,
    "珀斯": 5322,
    "米亚尔比": 20301,
    "红色小鬼": 17856,
    "纽伦堡": 269,
    "纽卡斯尔": 361,
    "维拉": 362,
    "考文垂": 388,
    "西布罗姆": 383,
    "诺丁汉森林": 393,
    "谢菲联": 398,
    "贝红星": 2290,
    "赫塔费": 2922,
    "赫尔城": 306,
    "赫拉克勒": 3708,
    "阿拉木图": 2528,
    "阿斯顿维拉": 362,
    "阿森纳": 359,
    "阿贾克斯": 139,
}


def price(s):
    if not re.fullmatch("[+-][0-9]+", str(s)):
        raise ValueError("未知价格格式")
    n = int(s)
    return round(1 + (n / 100 if n > 0 else -100 / n), 4)


def reference(c):
    for o in c.get("odds") or []:
        if not o:
            continue
        try:
            ml = o["moneyline"]

            def triple(key):
                return [price(ml[side][key]["odds"]) for side in ("home", "draw", "away")]

            latest = triple("close")
            try:
                opening = triple("open")
            except (KeyError, TypeError, ValueError, ZeroDivisionError):
                opening = None
            return dict(provider=o["provider"]["name"], opening=opening, latest=latest)
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            continue
    return None


def events(raw):
    items = []
    for e in json.loads(raw)["events"]:
        c = e["competitions"][0]
        teams = {t["homeAway"]: t for t in c["competitors"]}
        h, a = teams["home"], teams["away"]
        status = e["status"]["type"]
        kickoff = datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(CN)
        # Exclude extra time, penalty shoot-outs, and ongoing games.
        score = None
        if status["completed"] and status["name"] == "STATUS_FULL_TIME":
            score = [int(h["score"]), int(a["score"])]
        items.append(
            dict(
                id=e["id"],
                home=int(h["id"]),
                away=int(a["id"]),
                names=[h["team"]["displayName"], a["team"]["displayName"]],
                kickoff=kickoff,
                score=score,
                reference=reference(c) if status["state"] == "pre" else None,
            )
        )
    return items


def months(dt):
    first = dt.astimezone(timezone.utc).date().replace(day=1)
    for _ in range(3):
        yield first.strftime("%Y%m")
        first = (first - timedelta(days=1)).replace(day=1)


def match(row, pool, now):
    kickoff = datetime.fromisoformat(row["kickoff"])
    home, away = TEAMS.get(row["home"]), TEAMS.get(row["away"])
    found = [e for e in pool if e["home"] == home and e["away"] == away and e["kickoff"] == kickoff]
    if len(found) != 1:
        return None
    event = found[0]
    prior = sorted(
        (
            e
            for e in pool
            if e["score"] is not None and e["kickoff"].date() < min(now.date(), kickoff.date())
        ),
        key=lambda e: (e["kickoff"], e["id"]),
    )
    form = []
    for team in [home, away]:
        games = []
        for e in prior:
            if team in (e["home"], e["away"]):
                i = int(team == e["away"])
                games.append(
                    [
                        e["kickoff"].strftime("%m-%d"),
                        e["names"][1 - i],
                        e["score"][i],
                        e["score"][1 - i],
                    ]
                )
        form.append(games[-5:])
    return dict(
        id=event["id"],
        names=event["names"],
        reference=event["reference"],
        form=form,
        teams=[home, away],
        history=[
            [e["kickoff"].date().isoformat(), e["home"], e["away"], *e["score"]] for e in prior
        ],
    )


def headlines(raw, teams, cutoff):
    """Limit to team-tagged items with public timestamps and ESPN source links."""
    out = []
    for article in json.loads(raw).get("articles", []):
        ids = {
            str(tag.get("teamId"))
            for tag in article.get("categories", [])
            if tag.get("type") == "team"
        }
        if not ids.intersection(map(str, teams)):
            continue
        link = article.get("links", {}).get("web", {}).get("href", "")
        if not link.startswith("https://www.espn.com/"):
            continue
        published = datetime.fromisoformat(article["published"].replace("Z", "+00:00")).astimezone(
            CN
        )
        if cutoff - timedelta(days=14) <= published <= cutoff:
            out.append(dict(at=published.isoformat(), title=article["headline"][:240], url=link))
    return sorted(out, key=lambda a: a["at"], reverse=True)[:3]
