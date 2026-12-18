import csv
import io
import json
import os
from unittest import TestCase, mock
from datetime import timedelta
import subprocess
from feeds import archive, lottery, football, brief
import sync

at = lottery.parse_time("2030-06-01 16:00")
HTML = """<tr class="bet-tb-tr" data-fixtureid="10" data-homesxname="青松队" data-awaysxname="白帆队"
data-matchdate="2030-06-02" data-matchtime="02:30" data-rangqiu="-1" data-simpleleague="模拟联赛"
data-processdate="2030-06-01" data-buyendtime="2030-06-01 21:00:00" data-isactive="1"
data-subactive="nspfgg:0,spfgg:1" data-matchnum="演示001" data-isend="0">
<td><p data-type="spf" data-value="1" data-sp="3.20"></p>
<p data-type="spf" data-value="0" data-sp="1.7"></p>
<p data-type="spf" data-value="3" data-sp="4.15"></p></td></tr>"""


class SourceTests(TestCase):
    def test_cross_midnight_handicap_only(self):
        r = lottery.parse(HTML.encode())[0]
        self.assertIsNone(r["normal"])
        self.assertEqual(r["hand"], [4.15, 3.2, 1.7])
        self.assertEqual(r["line"], -1)
        self.assertNotEqual(r["day"], r["kickoff"][:10])
        self.assertEqual(r["end"], "2030-06-01T21:00:00+08:00")
        closed = HTML.replace('data-isend="0"', 'data-isend="1"').replace(
            "<td>", '<td><a class="score">0:0</a>'
        )
        self.assertEqual(lottery.parse(closed.encode())[0]["score"], [0, 0])

    @mock.patch("sync.fetch")
    def test_retry_bad_current_page(self, fetch):
        invalid = HTML.replace('data-sp="3.20"', 'data-sp="0"').encode()
        fetch.side_effect = [invalid, HTML.encode()]
        self.assertEqual(sync.current_schedule(at.date())[0]["hand"], [4.15, 3.2, 1.7])
        self.assertEqual(fetch.call_args.args[0], lottery.schedule_url(at.date()))
        fetch.side_effect = [OSError("temporary"), invalid]
        with self.assertRaises(ValueError):
            sync.current_schedule(at.date())

    def test_invalid_tables(self):
        for markup in ("<html/>", HTML + HTML, HTML.replace('data-sp="3.20"', "")):
            with self.assertRaises(ValueError):
                lottery.parse(markup.encode())

    @mock.patch.dict(football.TEAMS, {"青松队": 10, "白帆队": 20})
    def test_strict_match_cutoff_and_time(self):
        row = lottery.parse(HTML.encode())[0]
        event = dict(
            id="1",
            home=10,
            away=20,
            kickoff=lottery.parse_time(row["kickoff"]),
            reference=None,
            score=None,
            names=["A", "B"],
        )
        past = dict(event, id="2", kickoff=at - timedelta(days=1), score=[0, 2])
        future = dict(event, id="3", kickoff=at, score=[8, 3])
        match = football.match(row, [event, past, future], at)
        self.assertEqual(len(match["history"]), 1)
        self.assertEqual(match["form"][0][0][-2:], [0, 2])
        self.assertIsNone(football.match(row, [dict(event, home=20, away=10)], at))
        self.assertIsNone(football.match(row, [past], at))

    def test_odds_and_news(self):
        self.assertEqual(football.price("+150"), 2.5)
        self.assertEqual(football.price("-200"), 1.5)
        item = dict(
            published=at.isoformat(),
            headline="Test",
            categories=[dict(type="team", teamId=90)],
            links={"web": {"href": "https://www.espn.com/test"}},
        )
        raw = json.dumps(
            {"articles": [item, dict(item, published=(at + timedelta(days=1)).isoformat())]}
        )
        self.assertEqual(len(football.headlines(raw, [90], at)), 1)
        self.assertFalse(football.headlines(raw, [91], at))

    def test_model(self):
        input = [
            dict(
                teams=[1, 2],
                date="2030-06-01",
                history=[[f"2030-05-0{i}", 1, 2, 1, 0] for i in range(1, 6)],
            )
        ]
        output = subprocess.check_output(
            ["node", "forecast.js"], input=json.dumps(input), text=True
        )
        self.assertEqual(json.loads(output)[0]["games"], [5, 5])
        self.assertEqual(len(json.loads(output)[0]["rates"]), 2)

    @mock.patch.dict(os.environ, {"OPENAI_API_KEY": "placeholder"})
    @mock.patch("feeds.brief.urlopen")
    def test_opt_in_brief_mocked(self, call):
        response = {
            "status": "completed",
            "output": [{"content": [{"type": "output_text", "text": "测试"}]}],
        }
        call.return_value.__enter__.return_value = io.BytesIO(json.dumps(response).encode())
        row = lottery.parse(HTML.encode())[0]
        row["extra"] = {"form": [[], []]}
        self.assertEqual(brief.summarize([row]), "测试")
        self.assertFalse(json.loads(call.call_args.args[0].data)["store"])


class SnapshotTests(TestCase):
    def setUp(self):
        self.db = archive.connect(":memory:")
        self.addCleanup(self.db.close)
        self.r = lottery.parse(HTML.encode())[0]
        self.r["info"] = {"rates": [1.1, 2.2]}

    def inspect(self, when):
        data, m = archive.snapshot(self.db, when)
        return next(csv.DictReader(io.StringIO(data))), next(iter(m.values()))

    def test_idempotent_change_and_settlement(self):
        for hour in [0, 0, 1, 2]:
            archive.record(self.db, [self.r], at + timedelta(hours=hour))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM observations").fetchone()[0], 3)
        archive.record(self.db, [dict(self.r, hand=[3.7, 3, 2])], at + timedelta(hours=3))
        after = at + timedelta(days=1)
        archive.record(self.db, [dict(self.r, closed=True, score=[0, 1], info=None)], after)
        row, meta = self.inspect(after)
        self.assertEqual(row["rh"], "3.7")
        self.assertEqual(row["hg"], "0")
        self.assertEqual(meta["info"]["rates"], [1.1, 2.2])
        self.assertEqual(len(meta["changes"]), 2)
        self.assertEqual(self.inspect(at)[0]["hg"], "")

    def test_no_backfilling_or_rescheduled_forecast(self):
        archive.record(self.db, [self.r], at)
        after = at + timedelta(days=1)
        archive.record(
            self.db, [dict(self.r, fid="22", score=[2, 1], closed=True, info=None)], after
        )
        _, meta = self.inspect(after)
        self.assertIsNone(meta["quoteAt"])
        self.assertEqual(meta["status"], "done")

    def test_cutoff_and_no_premature_score(self):
        end = lottery.parse_time(self.r["end"])
        archive.record(self.db, [self.r], end)
        self.assertIsNone(self.inspect(end)[1]["quoteAt"])
        early = lottery.parse_time(self.r["kickoff"]) + timedelta(minutes=15)
        archive.record(self.db, [dict(self.r, closed=True, score=[0, 0])], early)
        self.assertEqual(self.inspect(early)[1]["status"], "closed")
