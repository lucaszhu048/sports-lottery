"""Append-only observations. Keep the exact pre-cutoff inputs for evaluation."""

import csv
from datetime import datetime, timedelta
import io
import json
import sqlite3
from build import FIELDS


def connect(path):
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS observations (
          day TEXT NOT NULL, code TEXT NOT NULL, fid TEXT NOT NULL, at TEXT NOT NULL,
          phase TEXT NOT NULL, payload TEXT NOT NULL,
          PRIMARY KEY(day,code,fid,at)
        );
        CREATE INDEX IF NOT EXISTS observations_time ON observations(at);
    """)
    return db


def record(db, rows, at):
    for r in rows:
        if r["score"] is not None and at >= datetime.fromisoformat(
            r["kickoff"]
        ) + timedelta(hours=2):
            phase = "result"
        elif (
            not r["closed"]
            and r["score"] is None
            and at < datetime.fromisoformat(r["end"])
            and (r["normal"] or r["hand"])
        ):
            phase = "pre"
        else:
            phase = "closed"
        if phase != "pre" and "prediction" in r:
            r = {k: v for k, v in r.items() if k != "prediction"}
        db.execute(
            "INSERT OR IGNORE INTO observations VALUES (?,?,?,?,?,?)",
            (
                r["day"],
                r["code"],
                r["fid"],
                at.isoformat(),
                phase,
                json.dumps(r, ensure_ascii=False),
            ),
        )


def snapshot(db, now, *, allow_empty=False):
    table = {}
    for day, code, fid, at, phase, payload in db.execute(
        "SELECT * FROM observations WHERE at<=? ORDER BY at,rowid", (now.isoformat(),)
    ):
        row = json.loads(payload)
        key = day + "|" + code
        # A replacement or reschedule cannot inherit a forecast for another event.
        signature = (fid, row["kickoff"], row["home"], row["away"], row["league"])
        if key not in table or table[key]["id"] != signature:
            table[key] = dict(id=signature, changes=[])
        slot = table[key]
        if phase == "pre" and "score" not in slot:
            quote = [row["normal"], row["line"], row["hand"]]
            if not slot["changes"] or slot["changes"][-1][1:] != quote:
                slot["changes"].append([at, *quote])
            slot.update(pre=row, at=at)
        if phase == "result":
            slot["score"] = row["score"]
        slot.update(last=row, checked=at, phase=phase)
    meta = {}
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(FIELDS)
    for key, slot in sorted(table.items()):
        row = slot.get("pre", slot["last"])
        score = slot.get("score")
        if not (score or row["normal"] or row["hand"]):
            continue
        kickoff = row["kickoff"]
        writer.writerow(
            [
                row["day"],
                kickoff[11:16],
                row["league"],
                row["code"],
                row["home"],
                row["away"],
                *(row["normal"] or [""] * 3),
                row["line"] or "",
                *(row["hand"] or [""] * 3),
                *(score or ["", ""]),
            ]
        )
        meta[key] = dict(
            kickoff=kickoff,
            end=row["end"],
            quoteAt=slot.get("at"),
            checked=slot["checked"],
            status="done"
            if score
            else "open"
            if slot["phase"] == "pre" and now.isoformat() < row["end"]
            else "closed",
            changes=slot["changes"],
            extra=row.get("extra"),
            info=row.get("info"),
            prediction=slot.get("pre", {}).get("prediction"),
        )
    if not meta and not allow_empty:
        raise ValueError("没有可展示的有效赛事")
    return out.getvalue(), meta
