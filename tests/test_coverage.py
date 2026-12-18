"""Synthetic checks for historical data coverage and date boundaries."""

from datetime import timedelta
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

from feeds import football, lottery


class Coverage(unittest.TestCase):
    def test_months_cross_year(self):
        day = lottery.parse_time("2030-01-02 15:00")
        self.assertEqual(list(football.months(day)), ["203001", "202912", "202911"])
        self.assertEqual(len(list(football.months(day, day - timedelta(days=365)))), 13)

    @patch.dict(football.TEAMS, {"主": 100, "客": 200})
    def test_history_boundaries(self):
        now = lottery.parse_time("2030-01-01 18:00")
        event = dict(
            home=100,
            away=200,
            names=["A", "B"],
            kickoff=now + timedelta(days=1),
            reference=None,
            id="1",
            score=None,
        )
        row = dict(home="主", away="客", kickoff=event["kickoff"].isoformat())
        pool = [event] + [
            dict(event, id=str(i), score=[2, 1], kickoff=now - timedelta(days=i))
            for i in (0, 30, 365, 366)
        ]
        result = football.match(row, pool, now)
        self.assertEqual(len(result["history"]), 2)
        self.assertIsNone(football.match(row, [event, event], now))
        self.assertIsNone(football.match(dict(row, home="客", away="主"), pool, now))

    def test_forecast_separate_windows_and_cup(self):
        now = lottery.parse_time("2030-12-01 15:00")
        games = [
            [(now - timedelta(days=i)).date().isoformat(), 1, 2, 1, 1]
            for i in range(1, 101)
        ]
        request = dict(
            date="2030-12-01",
            recentFrom="203010",
            teams=[1, 2],
            history=games,
            domestic=True,
            league="test",
        )
        src = Path(__file__).resolve().parents[1] / "forecast.js"
        result = json.loads(
            subprocess.check_output(
                ["node", str(src)],
                input=json.dumps([request, dict(request, domestic=False)]),
                text=True,
            )
        )
        self.assertEqual(result[0]["games"], [61, 61])
        self.assertEqual(result[0]["dc"]["n"], 100)
        self.assertNotIn("dc", result[1])
