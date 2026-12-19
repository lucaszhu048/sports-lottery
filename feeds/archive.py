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
            and at < min(datetime.fromisoformat(r[k]) for k in ("end", "kickoff"))
            and (r["normal"] or r["hand"])
        ):
            phase = "pre"
        else:
            phase = "closed"
        if phase != "pre":
            r = {
                k: v
                for k, v in r.items()
                if k not in ("prediction", "international", "ml", "profile")
            }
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
    # Lock each sales day's first shared archived batch from noon Beijing time.
    batches = {}
    invalid = set()

    for day, code, fid, at, phase, payload in db.execute(
        "SELECT * FROM observations WHERE at<=? ORDER BY at,rowid", (now.isoformat(),)
    ):
        row = json.loads(payload)
        key = day + "|" + code
        # A replacement or reschedule cannot inherit a forecast for another event.
        signature = (fid, row["kickoff"], row["home"], row["away"], row["league"])
        if key not in table or table[key]["id"] != signature:
            if key in table and table[key].get("batch"):
                invalid.add(day)
            table[key] = dict(
                id=signature, changes=[], checkpoints={}, internationalChanges=[]
            )
        slot = table[key]
        if phase == "pre" and "score" not in slot:
            quote = [row["normal"], row["line"], row["hand"]]
            if not slot["changes"] or slot["changes"][-1][1:] != quote:
                slot["changes"].append([at, *quote])
            intl = row.get("international")
            if intl:
                track = slot["internationalChanges"]
                if not track or track[-1][1] != intl["avg"]:
                    track.append([at, intl["avg"]])
            if row.get("prediction"):
                frozen = dict(at=at, offers=row["prediction"]["offers"])
                lead = (
                    datetime.fromisoformat(row["end"]) - datetime.fromisoformat(at)
                ).total_seconds()
                for hours in (24, 6, 1):
                    # Closest available record on or before the target, never after.
                    if 0 <= lead - hours * 3600 <= 5400:
                        slot["checkpoints"][str(hours)] = frozen
                if at[:10] == day and at[11:16] >= "12:00":
                    batch = batches.get(day)
                    if not batch or (batch["at"] != at and batch["n"] < 2):
                        batch = batches[day] = dict(at=at, n=0)
                    if batch["at"] == at:
                        slot["batch"] = frozen
                        batch["n"] += 1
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
            international=slot.get("pre", {}).get("international"),
            internationalChanges=slot["internationalChanges"],
            checkpoints=slot["checkpoints"],
            batch=slot.get("batch")
            if row["day"] not in invalid
            and slot.get("batch", {}).get("at") == batches.get(row["day"], {}).get("at")
            else None,
            extra=row.get("extra"),
            info=row.get("info"),
            profile=slot.get("pre", {}).get("profile"),
            prediction=slot.get("pre", {}).get("prediction"),
        )
    if not meta and not allow_empty:
        raise ValueError("没有可展示的有效赛事")
    return out.getvalue(), meta
