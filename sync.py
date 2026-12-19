"""Update the local V0.7 snapshot once, or run a private preview with periodic refresh."""

import argparse
import csv
import io
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import shutil
import sqlite3
import subprocess
from threading import Thread
from time import sleep
from urllib.request import urlopen

import build
from cloudflare.publish import sync_if_enabled
from feeds import archive, brief, football, lottery, markets, learning, performance

DATA, DIST = build.DATA, build.DIST
TARGET = DIST / "live.html"


def fetch(url):
    with urlopen(url, timeout=18) as response:
        body = response.read(8_000_001)
    if len(body) > 8_000_000:
        raise ValueError("响应过大")
    return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body


def enrich(rows, now):
    active = [
        r
        for r in rows
        if not r["closed"]
        and now.isoformat() < r["end"]
        and r["league"] in football.LEAGUES
        and all(t in football.TEAMS for t in (r["home"], r["away"]))
    ]
    start = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=365)
    jobs = {
        (r["league"], month)
        for r in active
        for month in football.months(
            datetime.fromisoformat(r["kickoff"]),
            start if football.LEAGUES[r["league"]] in football.DOMESTIC else None,
        )
    }
    cache = DATA / "scoreboards"
    cache.mkdir(exist_ok=True)

    def load(job):
        league, month = job
        slug = football.LEAGUES[league]
        path = cache / (slug + "-" + month + ".json")
        url = football.ESPN + slug + "/scoreboard?dates=" + month
        past = month < (now - timedelta(days=2)).strftime("%Y%m")
        if past and path.exists():
            try:
                return football.events(path.read_bytes())
            except (ValueError, KeyError, TypeError, OSError):
                pass
        try:
            raw = fetch(url)
            events = football.events(raw)
            if past and all(e["score"] is not None for e in events):
                temp = path.with_suffix(".tmp")
                temp.write_bytes(raw)
                temp.replace(path)
            return events
        except Exception as e:
            print("跳过外部数据", slug, month, str(e), flush=True)
            return []

    pools = {}
    with ThreadPoolExecutor(max_workers=3) as worker:
        for (league, month), events in zip(jobs, worker.map(load, jobs)):
            pools.setdefault(league, {}).update({e["id"]: e for e in events})

    def news(league):
        try:
            return fetch(football.ESPN + football.LEAGUES[league] + "/news?limit=20")
        except Exception:
            return None

    with ThreadPoolExecutor(max_workers=3) as worker:
        articles = dict(zip(pools, worker.map(news, pools)))
    requests, matched = [], []
    for r in active:
        extra = football.match(r, pools[r["league"]].values(), now)
        if not extra:
            continue
        try:
            extra["news"] = football.headlines(
                articles[r["league"]], extra["teams"], now
            )
        except (ValueError, KeyError, TypeError):
            extra["news"] = None
        requests.append(
            dict(
                league=football.LEAGUES[r["league"]],
                domestic=football.LEAGUES[r["league"]] in football.DOMESTIC,
                recentFrom=list(football.months(datetime.fromisoformat(r["kickoff"])))[
                    -1
                ],
                history=extra.pop("history"),
                teams=extra.pop("teams"),
                date=now.date().isoformat(),
            )
        )
        r["extra"] = extra
        matched.append(r)
    if requests and shutil.which("node"):
        result = subprocess.run(
            ["node", str(build.ROOT / "forecast.js")],
            input=json.dumps(requests),
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        )
        for r, info in zip(matched, json.loads(result.stdout), strict=True):
            r["info"] = info


def run_review(**inputs):
    result = subprocess.run(
        ["node", str(build.ROOT / "review.js")],
        input=json.dumps(inputs, ensure_ascii=False, allow_nan=False),
        capture_output=True,
        text=True,
        timeout=45,
        check=True,
    )
    return json.loads(result.stdout)


def freeze_predictions(db, rows, now):
    # Use only results already known before this Beijing calendar day.
    # archive.record rechecks the actual completion time against the deadline.
    active = [
        r
        for r in rows
        if not r["closed"]
        and r["score"] is None
        and (r["normal"] or r["hand"])
        and now < datetime.fromisoformat(r["end"])
    ]
    if not active:
        return
    today = now.astimezone(lottery.CN).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    cutoff = today - timedelta(microseconds=1)
    source, matches = archive.snapshot(db, cutoff, allow_empty=True)
    saved = run_review(csv=source if matches else "", matches=matches, rows=active)
    if len(saved) != len(active):
        raise ValueError("预测存档数量异常")
    for r, prediction in zip(active, saved, strict=True):
        prediction["trainingThrough"] = cutoff.date().isoformat()
        r["prediction"] = prediction


def write_review(csv, feed):
    report = run_review(csv=csv, matches=feed["matches"], updated=feed["updated"])
    path = DATA / "review.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False),
        encoding="utf-8",
    )
    tmp.replace(path)


def current_schedule(today):
    valid_days = {today.isoformat(), (today + timedelta(days=1)).isoformat()}
    # A daily table can remain available while the rolling page is updating.
    for url in (lottery.SOURCE, lottery.schedule_url(today)):
        try:
            rows = lottery.parse(fetch(url))
            if not any(r["day"] in valid_days for r in rows):
                raise ValueError("竞彩页没有今天或明天的销售记录，保留上次快照")
            return rows
        except (OSError, ValueError, KeyError) as error:
            if url != lottery.SOURCE:
                raise
            print("首页暂不可用，改查当日赛程", type(error).__name__, flush=True)


def collect(db, now, history_days):
    today = now.date()
    rows = current_schedule(today)
    present = {r["day"] for r in rows}
    errors = []
    for i in range(1, history_days + 1):
        day = today - timedelta(days=i)
        if day.isoformat() in present:
            continue
        try:
            old = lottery.parse(fetch(lottery.schedule_url(day)))
            valid = [r for r in old if r["day"] == day.isoformat()]
            if not valid:
                raise ValueError("缺少对应销售日")
            rows.extend(valid)
        except Exception as e:
            errors.append(day.isoformat() + " 赛果未取得")
            print("跳过历史日", day, e, flush=True)
    try:
        enrich(rows, now)
    except Exception as e:
        errors.append("部分外部战绩或模型未取得")
        print("补充数据失败", e, flush=True)
    if any(
        r.get("extra") and r["normal"] and r["league"] in markets.LEAGUE for r in rows
    ):
        try:
            raw = fetch(markets.SOURCE)
            markets.attach(rows, raw, datetime.now(lottery.CN).replace(microsecond=0))
        except Exception as error:
            errors.append("国际均价本轮未取得，未沿用旧报价")
            print("跳过国际均价", type(error).__name__, flush=True)
    validation = None
    try:
        validation = learning.apply(rows, DATA / "ml-model.json", now.date())
    except (
        OSError,
        ValueError,
        TypeError,
        AttributeError,
        KeyError,
        OverflowError,
    ) as error:
        errors.append("机器学习实验暂不可用，其他预测照常更新")
        print("跳过实验模型", type(error).__name__, flush=True)
    form_validation = None
    try:
        form_validation = performance.attach(rows, DATA, now, fetch)
    except (
        OSError,
        ValueError,
        TypeError,
        AttributeError,
        KeyError,
        OverflowError,
    ) as error:
        errors.append("赛程与 xG 实验暂不可用，其他预测照常更新")
        print("跳过联赛实验", type(error).__name__, flush=True)
    if shutil.which("node"):
        try:
            freeze_predictions(db, rows, now)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            errors.append("本次未能封存预测概率，仅保留赛前输入")
            print("概率存档失败", type(error).__name__, flush=True)
    at = datetime.now(lottery.CN).replace(microsecond=0)
    # Only timestamp new observations after all the inputs have actually arrived.
    with db:
        archive.record(db, rows, at)
        csv, meta = archive.snapshot(db, at)
    return csv, dict(
        updated=at.isoformat(),
        matches=meta,
        warnings=errors,
        validation=validation,
        formValidation=form_validation,
    )


def season_history(now):
    base = DATA / "history.csv"
    if not base.exists():
        try:
            build.history()
        except Exception as error:
            print("历史文件不可用", error, flush=True)
            return ""
    season = now.year % 100 - int(now.month < 7)
    code = f"{season:02}{season + 1:02}"
    history = base.read_text(encoding="utf-8")
    if code in build.SEASONS:
        return history
    path = DATA / (code + "-partial.csv")
    if not path.exists() or now.timestamp() - path.stat().st_mtime > 43200:
        try:
            raw = fetch(build.SOURCE.format(code))
            rows = build.parse_season(raw, code, partial=True)
            f = io.StringIO()
            csv.writer(f).writerows(rows)
            path.write_text(f.getvalue(), encoding="utf-8")
        except Exception as error:
            print("本赛季更新失败", error, flush=True)
    return history + (path.read_text(encoding="utf-8") if path.exists() else "")


def sqlite_rows(at):
    db = archive.connect(DATA / "observations.sqlite")
    try:
        return db.execute(
            "SELECT payload FROM observations WHERE at=? AND phase='pre'", (at,)
        ).fetchall()
    finally:
        db.close()


def update(history_days, include_brief=False):
    DATA.mkdir(exist_ok=True)
    db = archive.connect(DATA / "observations.sqlite")
    try:
        csv, feed = collect(db, datetime.now(lottery.CN), history_days)
    finally:
        db.close()
    (DATA / "lottery.csv").write_text(csv, encoding="utf-8")
    history = season_history(datetime.now(lottery.CN))
    if not shutil.which("node"):
        feed["warnings"].append("未安装 Node，缺少模型估计、概率存档和自动复盘")
    else:
        try:
            write_review(csv, feed)
        except (OSError, ValueError, subprocess.SubprocessError) as err:
            feed["warnings"].append("本次自动复盘失败，已保留上次报告")
            print("复盘失败", type(err).__name__, flush=True)
    if include_brief:
        content = brief.summarize(
            [json.loads(row[0]) for row in sqlite_rows(feed["updated"])]
        )
        if content:
            (DATA / "brief.txt").write_text(
                feed["updated"] + "\n" + content, encoding="utf-8"
            )
            feed["brief"] = content
    contents = {
        "jc": csv,
        "epl": history,
        "sample": (build.ROOT / "samples/fixtures.csv").read_text(encoding="utf-8"),
    }
    build.render(contents, TARGET, feed)
    sync_if_enabled(contents, feed)
    m = list(feed["matches"].values())
    print(
        feed["updated"],
        len(m),
        "场，赛前快照",
        sum(bool(x["quoteAt"]) for x in m),
        "模型",
        sum(bool((x["info"] or {}).get("rates")) for x in m),
        "赛果",
        sum(x["status"] == "done" for x in m),
        flush=True,
    )


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] not in ("/", "/live.html"):
            self.send_error(404)
            return
        if not TARGET.exists():
            self.send_error(503, "Waiting for first sync")
            return
        body = TARGET.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def recovery_days(days, status, now):
    path = DATA / "observations.sqlite"
    if not path.exists():
        return days
    if (
        not TARGET.exists()
        or not status.exists()
        or "同步成功" not in status.read_text(encoding="utf-8")
    ):
        return 7
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    try:
        at = db.execute("SELECT MAX(at) FROM observations").fetchone()[0]
        if not at or now - datetime.fromisoformat(at) > timedelta(minutes=90):
            return 7
    finally:
        db.close()
    return days


def refresh(days, include_brief=False, recover=False):
    # A separate advisory transaction never holds a write lock on observations.
    DATA.mkdir(exist_ok=True)
    lock = sqlite3.connect(DATA / "sync-lock.sqlite", timeout=0)
    status = DATA / "sync-status.txt"

    def log(message):
        tmp = status.with_suffix(".tmp")
        tmp.write_text(
            datetime.now(lottery.CN).isoformat() + " " + message + "\n",
            encoding="utf-8",
        )
        tmp.replace(status)

    try:
        try:
            lock.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as error:
            if "locked" not in str(error):
                raise
            print("已有同步任务运行，本轮跳过", flush=True)
            return False
        try:
            if recover:
                days = recovery_days(days, status, datetime.now(lottery.CN))
            log("采集中")
            update(days, include_brief)
            log("同步成功")
            return True
        except Exception as error:
            log("同步失败 " + type(error).__name__)
            raise
    finally:
        lock.close()


def serve(args):
    def loop():
        while True:
            try:
                completed = refresh(args.history_days, recover=True)
            except Exception as e:
                print("更新失败，保留上一版", e, flush=True)
                completed = True
            sleep(args.minutes * 60 if completed else 60)

    server = ThreadingHTTPServer((args.host, args.port), Page)
    Thread(target=loop, daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument(
        "--brief",
        action="store_true",
        help="One paid OpenAI API call using local credentials",
    )
    cli.add_argument("--serve", action="store_true")
    cli.add_argument("--host", default="127.0.0.1")
    cli.add_argument("--port", type=int, default=3000)
    cli.add_argument("--minutes", type=int, default=60)
    cli.add_argument("--history-days", type=int, choices=range(1, 8), default=2)
    args = cli.parse_args()
    if args.minutes < 30:
        cli.error("最小间隔 30 分钟")
    if args.serve and args.brief:
        cli.error("仅支持手动单次生成 GPT 简报")
    if args.serve:
        serve(args)
    else:
        refresh(args.history_days, args.brief)
