"""Read the public match table, without accounts, cookies or betting operations."""

from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
import re

CN = timezone(timedelta(hours=8))
SOURCE = "https://trade.500.com/jczq/"


def schedule_url(day):
    return SOURCE + "?playid=269&g=2&date=" + day.isoformat()


def parse_time(text):
    return datetime.fromisoformat(text).replace(tzinfo=CN)


def odds(values):
    if not values:
        return None
    if set(values) != {"3", "1", "0"}:
        raise ValueError("残缺的三项赔率")
    prices = [float(values[key]) for key in ("3", "1", "0")]
    if not all(1 < v <= 1000 for v in prices):
        raise ValueError("赔率超出范围")
    return prices


class Table(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.scoring = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = (a.get("class") or "").split()
        if tag == "tr" and "bet-tb-tr" in classes:
            self.row = {k[5:]: v for k, v in attrs if k.startswith("data-")}
            self.markets = {"nspf": {}, "spf": {}}
            self.score = ""
        if self.row is None:
            return
        if tag == "a" and "score" in classes:
            self.scoring = True
        if tag == "p" and a.get("data-type") in self.markets and "data-sp" in a:
            self.markets[a["data-type"]][a["data-value"]] = a["data-sp"]

    def handle_data(self, text):
        if self.scoring:
            self.score += text

    def handle_endtag(self, tag):
        if tag == "a":
            self.scoring = False
        if self.row is None or tag != "tr":
            return
        d, self.row = self.row, None
        day = d["processdate"]
        kickoff = parse_time(d["matchdate"] + "T" + d["matchtime"])
        end = min(kickoff, parse_time(d["buyendtime"]))
        if not 0 <= (kickoff.date() - datetime.fromisoformat(day).date()).days <= 1:
            raise ValueError("销售日与开球时间不一致")
        if not d["fixtureid"].isdigit():
            raise ValueError("缺少比赛标识")
        for k in ("matchnum", "simpleleague", "homesxname", "awaysxname"):
            if not re.fullmatch(r"[^=+@\-\s][^\r\n]{0,49}", d[k]) or "\ufffd" in d[k]:
                raise ValueError("比赛信息异常")
        flags = dict(x.split(":") for x in d.get("subactive", "").split(",") if ":" in x)

        def available(key):
            return odds(self.markets[key]) if flags.get(key + "gg") == "1" else None

        normal, hand = available("nspf"), available("spf")
        line = int(d["rangqiu"]) if hand else 0
        if hand and not 1 <= abs(line) <= 9:
            raise ValueError("让球数异常")
        score = None
        match = re.fullmatch(r"(\d{1,2})\s*:\s*(\d{1,2})", self.score.strip())
        if match and d["isend"] == "1":
            score = [int(x) for x in match.groups()]
        self.rows.append(
            dict(
                fid=d["fixtureid"],
                day=day,
                code=d["matchnum"],
                league=d["simpleleague"],
                home=d["homesxname"],
                away=d["awaysxname"],
                kickoff=kickoff.isoformat(),
                end=end.isoformat(),
                normal=normal,
                hand=hand,
                line=line,
                score=score,
                closed=d["isend"] != "0" or d["isactive"] != "1",
            )
        )


def parse(raw):
    page = Table()
    encoding = "gb18030" if b"gb2312" in raw[:800].lower() else "utf-8"
    page.feed(raw.decode(encoding, errors="replace"))
    page.close()
    keys = {(r["day"], r["code"]) for r in page.rows}
    fixtures = {(r["day"], r["fid"]) for r in page.rows}
    if not keys or len(keys) != len(page.rows) or len(keys) > 400 or len(fixtures) != len(keys):
        raise ValueError("竞彩表格为空或编号重复")
    return page.rows
