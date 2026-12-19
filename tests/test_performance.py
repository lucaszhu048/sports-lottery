import unittest
from datetime import date, timedelta, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from feeds import performance as F, archive, lottery
import sync


class FormTests(unittest.TestCase):
    def setUp(self):
        self.day = date(2030, 9, 10)
        self.history = [
            (self.day - timedelta(days=i), ("H", "A"), (2, 0), (1.8, 0.6))
            for i in (35, 28, 21, 14, 7)
        ]
        self.model = {"both": [0] * 4, "risk": [0] * 8}

    def test_prior_days_only(self):
        prior = F.stats(self.history, ("H", "A"), self.day, self.day)
        more = self.history + [(self.day, ("H", "A"), (0, 10), (0, 14))]
        self.assertEqual(
            prior, F.stats(more, ("H", "A"), self.day, self.day + timedelta(days=1))
        )
        earlier = F.stats(more, ("H", "A"), self.day, self.day - timedelta(days=7))
        self.assertNotIn("xgProb", earlier)
        self.assertEqual(F.predict(earlier, [0.5, 0.3, 0.2], self.model), {})
        h, a = prior["sides"]
        self.assertEqual(
            (h["gap"], h["d14"], h["d30"], h["gd"], a["gd"]), (7, 2, 4, 10, -10)
        )
        self.assertAlmostEqual(a["xg"], 0.6)
        self.assertAlmostEqual(a["xga"], 1.8)
        result = F.predict(prior, [0.5, 0.25, 0.25], self.model)
        self.assertAlmostEqual(sum(result["context"]), 1)
        self.assertGreater(result["context"][0], 0.5)
        self.assertAlmostEqual(result["upset"]["prob"], 0.5)

    def test_no_xg_and_no_favorite(self):
        profile = F.stats(
            [(*r[:3], None) for r in self.history], ("H", "A"), self.day, self.day
        )
        self.assertEqual(F.predict(profile, [0.48, 0.25, 0.27], self.model), {})
        self.assertEqual(F.predict(profile, [0.22, 0.53, 0.25], self.model), {})
        self.assertEqual(
            F.predict(profile, [0.2, 0.2, 0.6], self.model)["upset"]["index"], 2
        )

    def test_conflicting_dates(self):
        r = dict(
            league="英超",
            extra=dict(
                names=["H", "A"], lastKickoffs=["2030-09-06T03:00:00+08:00", None]
            ),
            international=dict(avg=[2, 4, 4]),
            normal=[2, 4, 4],
            closed=False,
            score=None,
            kickoff="2030-09-10T23:00:00+08:00",
        )
        with (
            TemporaryDirectory() as d,
            patch.object(F, "cached", return_value=self.history),
        ):
            F.attach([r], Path(d), lottery.parse_time("2030-09-09 20:00"), None)
            self.assertNotIn("profile", r)
            r["extra"]["lastKickoffs"][0] = "2030-09-04T03:00:00+08:00"
            F.attach([r], Path(d), lottery.parse_time("2030-09-09 20:00"), None)
            self.assertIn("profile", r)

    def test_invalid_history(self):
        header = b"Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HxG,AxG\n"
        line = b"E0,01/09/2030,H,A,2,1,H,nan,1\n"
        self.assertIsNone(F.history(header + line, "E0", "3031")[0][-1])
        for data in [
            line + line,
            line.replace(b",H,nan", b",A,nan"),
            line.replace(b"E0", b"D1"),
        ]:
            with self.assertRaises(ValueError):
                F.history(header + data, "E0", "3031")

    def test_restart_and_duplicate_collectors(self):
        with (
            TemporaryDirectory() as d,
            patch.object(sync, "DATA", Path(d)),
            patch.object(sync, "TARGET", Path(d) / "page"),
            patch.object(sync, "update") as update,
        ):
            sync.TARGET.touch()
            status = Path(d) / "sync-status.txt"
            now = datetime.now(lottery.CN).replace(microsecond=0)
            db = archive.connect(Path(d) / "observations.sqlite")
            db.execute(
                "INSERT INTO observations VALUES ('a','b','c',?,'pre','{}')",
                (now.isoformat(),),
            )
            db.commit()
            db.close()
            status.write_text("采集中")

            def nested(days, brief):
                self.assertEqual(days, 7)
                self.assertFalse(sync.refresh(2))

            update.side_effect = nested
            self.assertTrue(sync.refresh(2, recover=True))
            self.assertEqual(
                sync.recovery_days(2, status, now + timedelta(minutes=90)), 2
            )
            self.assertEqual(
                sync.recovery_days(2, status, now + timedelta(minutes=91)), 7
            )
            update.side_effect = ValueError()
            with self.assertRaises(ValueError):
                sync.refresh(2)
            self.assertIn("同步失败", status.read_text())
            self.assertEqual(sync.recovery_days(2, status, now), 7)
