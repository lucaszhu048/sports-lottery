"""No live account, records or network needed."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from cloudflare import publish

HOST = "pitch-lab-private.sandbox.workers.dev"


class PublicUpload(unittest.TestCase):
    def managed(self, patcher):
        mock = patcher.start()
        self.addCleanup(patcher.stop)
        return mock

    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.settings = Path(folder.name) / "settings.json"
        self.managed(patch.object(publish, "SETTINGS", self.settings))
        self.run = self.managed(patch.object(publish.subprocess, "run"))
        self.cfg = dict(
            account_id="a" * 32, namespace_id="b" * 32, hostname=HOST, wrangler="wrangler"
        )
        self.contents = {"jc": "</script>", "custom": "sensitive-import"}
        self.feed = {"matches": {"x": {}}, "brief": "sensitive-brief", "token": "sensitive-token"}

    def test_public_block(self):
        body = publish.payload(self.contents, self.feed)
        self.assertEqual(body.count(b"</script>"), 1)
        self.assertNotIn(b"<body>", body)
        self.assertNotIn(b"sensitive-", body)
        self.assertIn(b"const datasets = ", body)

    def test_disabled_without_settings(self):
        publish.sync_if_enabled({}, None)
        self.run.assert_not_called()

    def test_require_explicit_public_opt_in(self):
        for flag in (None, False, "true", 1):
            self.settings.write_text(json.dumps({**self.cfg, "publish_public": flag}))
            with self.assertRaises(RuntimeError):
                publish.publish(self.contents, self.feed)
        self.run.assert_not_called()

    def test_refuse_unexpected_destination(self):
        for key in ("hostname", "account_id", "namespace_id"):
            self.settings.write_text(
                json.dumps({**self.cfg, "publish_public": True, key: "unexpected"})
            )
            with self.assertRaises(ValueError):
                publish.publish(self.contents, self.feed)
        self.run.assert_not_called()

    def test_single_public_snapshot(self):
        self.settings.write_text(json.dumps({**self.cfg, "publish_public": True}))
        publish.publish(self.contents, self.feed)
        args = self.run.call_args.args[0]
        self.assertEqual(args[-2], "--path")
        self.assertFalse(Path(args[-1]).exists())
        self.assertEqual(self.run.call_args.kwargs["env"]["CLOUDFLARE_ACCOUNT_ID"], "a" * 32)
        self.assertIn("public.v1", args)
        self.assertIn("b" * 32, args)
