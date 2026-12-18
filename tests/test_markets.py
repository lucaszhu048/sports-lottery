from datetime import timedelta
import unittest
from feeds import archive, lottery, markets


class MarketTests(unittest.TestCase):
    def setUp(self):
        self.now = lottery.parse_time("2030-07-01 12:05")
        self.r = dict(
            day="2030-07-01",
            code="001",
            fid="1",
            league="英超",
            home="甲",
            away="乙",
            extra=dict(names=["A", "B"]),
            kickoff="2030-07-01T22:00:00+08:00",
            end="2030-07-01T21:00:00+08:00",
            closed=False,
            score=None,
            normal=[2, 4, 4],
            hand=None,
            line=0,
            prediction=dict(
                offers=[dict(odds=[2, 4, 4], line=0, base=[0.5, 0.25, 0.25])]
            ),
        )
        self.header = "Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA,B365H,B365D,B365A,AvgCH,AvgCD,AvgCA\n"
        self.line = "E0,01/07/2030,15:00,A,B,2,4,4,2.5,3,3,1.5,6,6\n"

    def test_exact_summer_time(self):
        for line in [
            self.line * 2,
            self.line.replace("A,B", "B,A"),
            self.line.replace("15:00", "14:00"),
            self.line.replace("E0", "D1"),
            self.line.replace("2,4,4", "2,,4"),
        ]:
            markets.attach([self.r], (self.header + line).encode(), self.now)
            self.assertNotIn("international", self.r)
        markets.attach([self.r], (self.header + self.line).encode(), self.now)
        self.assertEqual(self.r["international"]["avg"], [2, 4, 4])
        self.assertEqual(self.r["international"]["books"], {"B365": [2.5, 3, 3]})

    def test_checkpoint_and_first_shared_batch(self):
        db = archive.connect(":memory:")
        self.addCleanup(db.close)
        other = dict(self.r, code="002", fid="2", home="丙")
        for minutes in [-30, 0, 60, 120, 176, 390, 475, 476, 500]:
            archive.record(
                db,
                [self.r, other] if minutes else [self.r],
                self.now + timedelta(minutes=minutes),
            )
        after = self.now + timedelta(days=1)
        meta = archive.snapshot(db, after)[1]["2030-07-01|001"]
        self.assertEqual(meta["batch"]["at"][11:16], "13:05")
        self.assertEqual(meta["checkpoints"]["6"]["at"][11:16], "14:05")
        self.assertEqual(meta["checkpoints"]["1"]["at"][11:16], "20:00")
        self.assertNotIn("24", meta["checkpoints"])
        archive.record(db, [dict(other, fid="3")], after)
        self.assertIsNone(archive.snapshot(db, after)[1]["2030-07-01|001"]["batch"])

    def test_changed_prices_and_cutoff(self):
        db = archive.connect(":memory:")
        self.addCleanup(db.close)
        for i in range(3):
            r = dict(self.r)
            markets.attach(
                [r],
                (
                    self.header
                    + self.line.replace("2,4,4", "2,4,5" if i == 2 else "2,4,4")
                ).encode(),
                self.now,
            )
            archive.record(db, [r], self.now + timedelta(hours=i))
        end = lottery.parse_time(self.r["end"])
        archive.record(db, [r], end)
        meta = archive.snapshot(db, end)[1]["2030-07-01|001"]
        self.assertEqual(len(meta["internationalChanges"]), 2)
        self.assertEqual(meta["international"]["avg"], [2, 4, 5])
        self.assertNotIn(
            "international",
            db.execute(
                "SELECT payload FROM observations WHERE phase='closed'"
            ).fetchone()[0],
        )
