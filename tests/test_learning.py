"""Forecast and settlement checks using only fictitious training metadata and quotes."""

from datetime import date, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from feeds import learning, archive, lottery, markets
import sync


class Learning(unittest.TestCase):
    def setUp(self):
        self.day = date(2030, 2, 1)
        self.quote = dict(avg=[2, 4, 4], books={"B365": [2, 4, 4]}, total=[1.9, 1.9])
        stats = dict(hits=4, n=10, loss=1, brier=0.6)
        summary = dict(
            start="2029-04-01",
            end="2029-07-30",
            market=stats,
            ml=stats,
            boost=stats,
            private="hidden",
        )
        self.model = dict(
            schema=learning.SCHEMA,
            through="2029-01-03",
            weights=[0] * 5,
            n=12,
            validation=dict.fromkeys(["2526", "2627", "all"], summary),
        )

    def test_no_training_leakage(self):
        self.assertIsNone(learning.predict(self.quote, self.model, date(2029, 1, 3)))
        self.assertIsNone(learning.predict(self.quote, self.model, date(2028, 1, 3)))
        self.assertEqual(
            learning.predict(self.quote, self.model, self.day), [0.5, 0.25, 0.25]
        )
        self.model["weights"][1] = 0.1
        p = learning.predict(self.quote, self.model, self.day)
        self.assertGreater(p[0], 0.5)
        self.assertAlmostEqual(sum(p), 1)
        self.assertEqual(
            p,
            learning.predict(
                dict(self.quote, score=[0, 9], AvgCH=100), self.model, self.day
            ),
        )

    def test_decline_incomplete_market(self):
        for quote in [
            dict(self.quote, books={}),
            dict(self.quote, total=None),
            dict(self.quote, total=[2, -0.25]),
            dict(self.quote, avg=[float("nan"), 4, 4]),
        ]:
            self.assertIsNone(learning.predict(quote, self.model, self.day))
        self.assertIsNone(
            markets.goals({"Avg>2.5": "1.9", "Avg<2.5": "-0.25", "AvgC<2.5": "2.01"})
        )

    def test_public_projection(self):
        public = json.dumps(learning.projection(self.model))
        self.assertNotIn("weights", public)
        self.assertNotIn("hidden", public)
        self.model["through"] = "2029-04-01"
        with self.assertRaises(ValueError):
            learning.projection(self.model)

    def test_round_trip(self):
        now = lottery.parse_time("2030-02-01 13:00")
        r = dict(
            day="2030-02-01",
            fid="1",
            code="虚构001",
            league="示例",
            home="青队",
            away="白队",
            normal=[2, 3, 4],
            hand=[3, 3, 2],
            line=-1,
            kickoff="2030-02-01T19:00:00+08:00",
            end="2030-02-01T18:45:00+08:00",
            closed=False,
            score=None,
            international=self.quote,
            info={"rates": [1.5, 1]},
        )
        db = archive.connect(":memory:")
        self.addCleanup(db.close)
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "model.json"
            self.assertIsNone(learning.apply([r], path, self.day))
            path.write_text(json.dumps(self.model))
            done = dict(r, score=[2, 1])
            learning.apply([r, done], path, self.day)
            self.assertNotIn("ml", done)
            sync.freeze_predictions(db, [r], now)
        archive.record(db, [r], now)
        after = now + timedelta(days=1)
        archive.record(db, [done], after)
        csv, matches = archive.snapshot(db, after)
        offers = next(iter(matches.values()))["prediction"]["offers"]
        self.assertEqual(offers[0]["ml"], [0.5, 0.25, 0.25])
        self.assertNotIn("ml", offers[1])
        report = sync.run_review(csv=csv, matches=matches, updated=after.isoformat())
        test = report["methods"]["normal"]["ml"]
        self.assertEqual(test["ml"]["single"]["accuracy"], 1)
        self.assertEqual(test["consensus"]["single"]["n"], 1)
        self.assertNotIn("ml", report["methods"]["hand"])
