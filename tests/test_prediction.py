"""End-to-end collector tests using only fictional fixtures and an in-memory archive."""

from datetime import timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from feeds import archive, lottery
import sync


class PredictionTests(unittest.TestCase):
    def setUp(self):
        self.db = archive.connect(":memory:")
        self.addCleanup(self.db.close)
        self.now = lottery.parse_time("2030-06-01 16:00")
        self.r = dict(
            day="2030-06-01",
            code="虚构001",
            fid="1",
            league="示例",
            home="甲队",
            away="乙队",
            closed=False,
            score=None,
            kickoff="2030-06-01T19:30:00+08:00",
            end="2030-06-01T19:00:00+08:00",
            info={"rates": [1.9, 1.0]},
            normal=[2, 3, 4],
            hand=[4, 3, 2],
            line=-1,
        )

    def test_freeze_and_review(self):
        sync.freeze_predictions(self.db, [self.r], self.now)
        snapshot = self.r["prediction"]
        self.assertEqual(snapshot["trainingThrough"], "2030-05-31")
        self.assertEqual(len(snapshot["offers"]), 2)
        archive.record(self.db, [self.r], self.now)
        archive.record(self.db, [dict(self.r, info=None)], self.now)
        after = self.now + timedelta(days=1)
        archive.record(
            self.db, [dict(self.r, score=[1, 1], closed=True, info=None)], after
        )
        csv, matches = archive.snapshot(self.db, after)
        self.assertEqual(next(iter(matches.values()))["prediction"], snapshot)
        with TemporaryDirectory() as folder, patch.object(sync, "DATA", Path(folder)):
            sync.write_review(csv, {"matches": matches, "updated": after.isoformat()})
            report = json.loads((Path(folder) / "review.json").read_text())
            for mode in ["normal", "hand"]:
                stats = report["methods"][mode]
                self.assertEqual(stats["frozen"], 1)
                self.assertEqual(stats["blend"]["n"], 1)
                self.assertEqual(stats["calibrated"]["n"], 0)

    def test_late_calculation_and_reschedule(self):
        sync.freeze_predictions(self.db, [self.r], self.now)
        end = lottery.parse_time(self.r["end"])
        archive.record(self.db, [self.r], end)
        self.assertIsNone(
            next(iter(archive.snapshot(self.db, end)[1].values()))["prediction"]
        )
        archive.record(self.db, [self.r], self.now)
        new = dict(self.r, fid="2", closed=True, score=[2, 0])
        after = self.now + timedelta(days=1)
        archive.record(self.db, [new], after)
        self.assertIsNone(
            next(iter(archive.snapshot(self.db, after)[1].values()))["prediction"]
        )

    def test_exclude_results_learned_on_same_day(self):
        before = self.now - timedelta(days=1)
        earlier = dict(
            self.r,
            day="2030-05-31",
            code="旧001",
            fid="3",
            end="2030-05-31T17:00:00+08:00",
            kickoff="2030-05-31T18:00:00+08:00",
        )
        archive.record(self.db, [earlier], before)
        archive.record(
            self.db, [dict(earlier, score=[0, 1])], self.now - timedelta(hours=1)
        )
        with patch.object(sync, "run_review", wraps=sync.run_review) as review:
            sync.freeze_predictions(self.db, [self.r], self.now)
            previous = review.call_args.kwargs["matches"]
            self.assertEqual(previous["2030-05-31|旧001"]["status"], "closed")
