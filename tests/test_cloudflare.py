"""No live account, records or network needed."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from cloudflare import publish

HOST = "pitch-lab-private.sandbox.workers.dev"


class PrivateUpload(unittest.TestCase):
    def test_private_block(self):
        body = publish.payload({"jc": "</script>"}, {"matches": {"x": {}}})
        self.assertEqual(body.count(b"</script>"), 1)
        self.assertNotIn(b"<body>", body)
        self.assertIn(b"const datasets = ", body)

    def test_disabled_without_settings(self):
        with (
            TemporaryDirectory() as directory,
            patch.object(publish, "SETTINGS", Path(directory) / "missing"),
            patch.object(publish, "publish") as upload,
        ):
            publish.sync_if_enabled({}, None)
            upload.assert_not_called()

    def test_refuse_unprotected_or_unexpected_hosts(self):
        with patch.object(publish, "build_opener") as opener:
            with self.assertRaises(ValueError):
                publish.verify_access("other.example.invalid")
            opener.assert_not_called()
            with self.assertRaises(RuntimeError):
                publish.verify_access(HOST)
            opener.return_value.open.side_effect = HTTPError(
                "", 302, "", {"Location": "https://example.invalid/cdn-cgi/access/login/"}, None
            )
            with self.assertRaises(RuntimeError):
                publish.verify_access(HOST)

    def test_single_snapshot_after_access_gate(self):
        with (
            TemporaryDirectory() as directory,
            patch.object(publish, "SETTINGS", Path(directory) / "settings.json"),
            patch.object(publish, "build_opener") as opener,
            patch.object(publish.subprocess, "run") as run,
        ):
            publish.SETTINGS.write_text(
                json.dumps(
                    dict(
                        account_id="a" * 32,
                        namespace_id="b" * 32,
                        hostname=HOST,
                        wrangler="wrangler",
                    )
                )
            )
            opener.return_value.open.side_effect = HTTPError(
                "",
                302,
                "",
                {"Location": "https://unit.cloudflareaccess.com/cdn-cgi/access/login/" + HOST},
                None,
            )
            publish.publish({"jc": "<test>"}, {"matches": {"x": {}}})
            args = run.call_args.args[0]
            self.assertEqual(args[-2], "--path")
            self.assertFalse(Path(args[-1]).exists())
            self.assertEqual(run.call_args.kwargs["env"]["CLOUDFLARE_ACCOUNT_ID"], "a" * 32)
            self.assertIn("snapshot.v1", args)
            self.assertIn("b" * 32, args)
