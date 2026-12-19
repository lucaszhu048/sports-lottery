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
    "日职": "jpn.1",
    "日职联": "jpn.1",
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
# Longer lookback is limited to domestic league fixtures.
DOMESTIC = frozenset(
    {
        "eng.1",
        "eng.2",
        "ger.1",
        "ger.2",
        "ita.1",
        "esp.1",
        "fra.1",
        "ned.1",
        "ned.2",
        "jpn.1",
        "aus.1",
        "usa.1",
    }
)
# A missing alias disables enrichment, not the original fixture.
TEAMS = {
    "AC米兰": 103,
    "FC东京": 3384,
    "SBV精英": 2566,
    "不来梅": 137,
    "东京FC": 3384,
    "东京绿茵": 3393,
    "东京绿茵1969": 3393,
    "中央海岸": 5325,
    "中央海岸水手": 5325,
    "中日德兰": 572,
    "乌德勒支": 153,
    "乌迪内斯": 118,
    "亚特兰大": 105,
    "京都": 21361,
    "京都不死鸟": 21361,
    "伊普斯": 373,
    "伊普斯维奇": 373,
    "伯恩茅斯": 349,
    "佛罗伦萨": 109,
    "兹沃勒": 2565,
    "冈山绿雉": 22522,
    "切尔西": 363,
    "利兹联": 357,
    "利物浦": 364,
    "前进之鹰": 3706,
    "勒沃": 131,
    "勒沃库森": 131,
    "北西兰": 3101,
    "千叶": 7111,
    "千叶市原": 7111,
    "南锡": 3267,
    "博洛尼亚": 107,
    "卡利亚里": 2925,
    "名古屋": 7108,
    "名古屋鲸": 7108,
    "国米": 110,
    "国际米兰": 110,
    "图卢兹": 179,
    "坎布尔": 3736,
    "埃因霍温": 148,
    "埃尔切": 3751,
    "埃弗斯堡": 10388,
    "埃弗顿": 368,
    "埃沃斯堡": 10388,
    "塞尔塔": 85,
    "塞维利亚": 243,
    "墨尔本城": 11143,
    "墨尔本胜利": 5328,
    "墨胜利": 5328,
    "多特": 124,
    "多特蒙德": 124,
    "大阪樱花": 7109,
    "大阪钢巴": 7102,
    "奈梅亨": 147,
    "奥克兰": 22344,
    "奥克兰FC": 22344,
    "奥斯纳": 7013,
    "奥格斯堡": 3841,
    "奥萨苏纳": 97,
    "威尼斯": 17530,
    "威廉二世": 156,
    "富勒姆": 370,
    "尤文": 111,
    "尤文图斯": 111,
    "尼斯": 2502,
    "川崎前锋": 7112,
    "川崎前锋队": 7112,
    "巴伦西亚": 94,
    "巴列卡": 101,
    "巴列卡诺": 101,
    "巴塞罗那": 83,
    "巴萨": 83,
    "布伦特": 337,
    "布伦特福德": 337,
    "布兰": 620,
    "布莱顿": 331,
    "布里斯班": 5326,
    "布里斯班狮吼": 5326,
    "帕尔马": 115,
    "帕德博恩": 3307,
    "广岛三箭": 7114,
    "库奥皮奥": 8169,
    "弗洛西诺": 4057,
    "弗赖堡": 126,
    "悉尼FC": 5327,
    "惠灵顿": 8352,
    "惠灵顿凤凰": 8352,
    "拉科": 90,
    "拉科鲁尼亚": 90,
    "拉齐奥": 112,
    "拜仁": 132,
    "拜仁慕尼黑": 132,
    "摩纳哥": 174,
    "斯图加特": 134,
    "斯海杜克": 489,
    "新英格兰": 189,
    "曼城": 382,
    "曼联": 360,
    "柏太阳神": 7476,
    "柏林联": 598,
    "柏林联合": 598,
    "根特": 3611,
    "格拉夫": 144,
    "格罗宁根": 145,
    "桑坦德": 87,
    "桑坦德竞技": 87,
    "桑德兰": 366,
    "森林": 393,
    "横滨F水手": 7116,
    "横滨水手": 7116,
    "比利亚雷": 102,
    "比利亚雷亚尔": 102,
    "毕尔巴鄂": 93,
    "毕尔巴鄂竞技": 93,
    "水户": 131701,
    "水户蜀葵": 131701,
    "水晶宫": 384,
    "汉堡": 127,
    "沙尔克": 133,
    "沙尔克04": 133,
    "法兰克福": 125,
    "浦和": 3385,
    "浦和红钻": 3385,
    "海伦芬": 146,
    "海牙": 2726,
    "清水鼓动": 7104,
    "温哥华": 9727,
    "热刺": 367,
    "热那亚": 3263,
    "特尔斯达": 3735,
    "特拉布宗": 997,
    "特温特": 152,
    "珀斯": 5322,
    "瓦伦西亚": 94,
    "町田泽维": 22167,
    "町田泽维亚": 22167,
    "皇家社会": 89,
    "皇家贝蒂斯": 244,
    "皇家马德里": 86,
    "皇马": 86,
    "社会": 89,
    "神户胜利": 7477,
    "神户胜利船": 7477,
    "福冈黄蜂": 7107,
    "福图纳": 143,
    "福图纳锡塔德": 143,
    "科莫": 2572,
    "科隆": 122,
    "米亚尔比": 20301,
    "米兰": 103,
    "红色小鬼": 17856,
    "纽伦堡": 269,
    "纽卡": 361,
    "纽卡斯尔": 361,
    "纽卡斯尔喷气机": 5323,
    "纽卡斯尔联": 361,
    "纽喷气机": 5323,
    "维拉": 362,
    "罗马": 104,
    "美因茨": 2950,
    "美因茨05": 2950,
    "考文垂": 388,
    "莱万特": 1538,
    "莱切": 113,
    "莱比锡": 11420,
    "莱比锡红牛": 11420,
    "莱红牛": 11420,
    "萨索洛": 3997,
    "萨索罗": 3997,
    "蒙扎": 4007,
    "西布罗姆": 383,
    "西悉尼": 13696,
    "西悉尼流浪者": 13696,
    "西班牙人": 88,
    "诺丁汉森林": 393,
    "谢菲尔德联": 398,
    "谢菲联": 398,
    "贝红星": 2290,
    "贝蒂斯": 244,
    "费耶诺德": 142,
    "赫塔费": 2922,
    "赫尔城": 306,
    "赫拉克勒": 3708,
    "那不勒斯": 114,
    "都灵": 239,
    "里昂": 167,
    "锡塔德": 143,
    "长崎": 19001,
    "长崎航海": 19001,
    "门兴": 268,
    "门兴格拉德巴赫": 268,
    "阿尔克马": 140,
    "阿尔克马尔": 140,
    "阿德莱德": 5321,
    "阿德莱德联": 5321,
    "阿拉木图": 2528,
    "阿拉维斯": 96,
    "阿斯顿维拉": 362,
    "阿森纳": 359,
    "阿贾克斯": 139,
    "霍芬海姆": 7911,
    "马德里竞技": 1068,
    "马拉加": 99,
    "马竞": 1068,
    "鹿岛鹿角": 7115,
    "鹿斯巴达": 151,
    "鹿特丹斯巴达": 151,
    "鹿特丹精英": 2566,
    "麦克阿瑟": 19340,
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
                return [
                    price(ml[side][key]["odds"]) for side in ("home", "draw", "away")
                ]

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
        kickoff = datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(
            CN
        )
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


def months(dt, since=None):
    first = dt.astimezone(timezone.utc).date().replace(day=1)
    if since is None:
        since = first
        for _ in range(2):
            since = (since - timedelta(days=1)).replace(day=1)
    else:
        since = since.astimezone(timezone.utc).date().replace(day=1)
    while first >= since:
        yield first.strftime("%Y%m")
        first = (first - timedelta(days=1)).replace(day=1)


def match(row, pool, now):
    kickoff = datetime.fromisoformat(row["kickoff"])
    home, away = TEAMS.get(row["home"]), TEAMS.get(row["away"])
    found = [
        e
        for e in pool
        if e["home"] == home and e["away"] == away and e["kickoff"] == kickoff
    ]
    if len(found) != 1:
        return None
    event = found[0]
    cutoff = min(now.date(), kickoff.date())
    earliest = cutoff - timedelta(days=365)
    prior = sorted(
        (
            e
            for e in pool
            if e["score"] is not None and earliest <= e["kickoff"].date() < cutoff
        ),
        key=lambda e: (e["kickoff"], e["id"]),
    )
    last_kickoffs = []
    form = []
    venue = []
    for team in [home, away]:
        games = []
        latest = None
        for e in prior:
            if team in (e["home"], e["away"]):
                latest = e["kickoff"].isoformat()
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
        last_kickoffs.append(latest)
        side = len(venue)
        results = [
            e["score"][side] - e["score"][1 - side]
            for e in prior
            if e[("home", "away")[side]] == team
        ][-10:]
        venue.append(
            [sum(v > 0 for v in results), results.count(0), sum(v < 0 for v in results)]
        )
    return dict(
        id=event["id"],
        names=event["names"],
        reference=event["reference"],
        form=form,
        lastKickoffs=last_kickoffs,
        venue=venue,
        teams=[home, away],
        history=[
            [e["kickoff"].date().isoformat(), e["home"], e["away"], *e["score"]]
            for e in prior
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
        published = datetime.fromisoformat(
            article["published"].replace("Z", "+00:00")
        ).astimezone(CN)
        if cutoff - timedelta(days=14) <= published <= cutoff:
            out.append(
                dict(
                    at=published.isoformat(), title=article["headline"][:240], url=link
                )
            )
    return sorted(out, key=lambda a: a["at"], reverse=True)[:3]
