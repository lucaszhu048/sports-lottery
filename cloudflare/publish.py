"""Publish the public dashboard snapshot only after explicit opt-in on this collector."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import artwork

ROOT = Path(__file__).resolve().parents[1]
SETTINGS = ROOT / "data" / "cloudflare.json"

STATUS = ROOT / "data" / "cloudflare-status.txt"


def payload(contents, feed):
    if not feed or not contents.get("jc") or not feed.get("matches"):
        raise ValueError("Missing match data")
    # Never publish custom imports, paid briefs or local runtime configuration.
    contents = {k: contents[k] for k in ("jc", "epl", "sample") if k in contents}
    feed = {k: feed[k] for k in ("updated", "matches", "warnings", "validation", "formValidation") if k in feed}
    block = artwork.embed("<style>/* artwork */</style><script>const crests = /* crests */ {};")

    def encode(value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")

    return (
        block
        + " const datasets = "
        + encode(contents)
        + "; const feed = "
        + encode(feed)
        + ";</script>"
    ).encode()


def publish(contents, feed):
    cfg = json.loads(SETTINGS.read_text())
    if cfg.get("publish_public") is not True:
        raise RuntimeError("Public upload not enabled")
    if not re.fullmatch(r"pitch-lab-private\.[a-z0-9-]+\.workers\.dev", cfg["hostname"]):
        raise ValueError("Unexpected Worker hostname")
    for key in ("account_id", "namespace_id"):
        if not re.fullmatch("[0-9a-f]{32}", cfg[key]):
            raise ValueError("Invalid Cloudflare identifier")
    body = payload(contents, feed)
    if not (0 < len(body) <= 25 * 1024 * 1024):
        raise ValueError("Invalid live snapshot")
    env = {
        **os.environ,
        "CLOUDFLARE_ACCOUNT_ID": cfg["account_id"],
        "WRANGLER_SEND_METRICS": "false",
        "WRANGLER_HIDE_BANNER": "true",
        "WRANGLER_LOG_PATH": str(SETTINGS.parent / "wrangler-logs") + "/",
    }
    with TemporaryDirectory() as temp:
        snapshot = Path(temp) / "public.v1"
        snapshot.write_bytes(body)
        subprocess.run(
            [
                cfg["wrangler"],
                "kv",
                "key",
                "put",
                "public.v1",
                "--remote",
                "--namespace-id",
                cfg["namespace_id"],
                "--path",
                str(snapshot),
            ],
            cwd=ROOT,
            env=env,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=75,
            check=True,
        )


def sync_if_enabled(contents, feed):
    if not SETTINGS.exists():
        return
    try:
        publish(contents, feed)
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        RuntimeError,
        subprocess.SubprocessError,
    ) as exc:
        message = "上传失败，保留云端上次快照 " + type(exc).__name__
    else:
        message = "快照上传成功"
    STATUS.write_text(datetime.now(timezone.utc).isoformat() + " " + message + "\n")
    print(message, flush=True)
