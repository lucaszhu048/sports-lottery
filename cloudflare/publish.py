"""Optional private snapshot upload. Only a locally pinned, verified deployment may sync."""

from datetime import datetime, timezone
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import artwork
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
SETTINGS = ROOT / "data" / "cloudflare.json"

STATUS = ROOT / "data" / "cloudflare-status.txt"


class NoFollow(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def verify_access(host):
    if not re.fullmatch(r"pitch-lab-private\.[a-z0-9-]+\.workers\.dev", host):
        raise ValueError("Unexpected Worker hostname")
    # Ensure Cloudflare Access intercepts unauthenticated requests before publishing.
    try:
        with build_opener(NoFollow).open("https://" + host + "/", timeout=12):
            pass
    except HTTPError as exc:
        dest = urlparse(exc.headers.get("Location", ""))
        if (
            exc.code in (302, 303, 307, 308)
            and dest.scheme == "https"
            and (dest.hostname or "").endswith(".cloudflareaccess.com")
            and dest.path.startswith("/cdn-cgi/access/login/")
        ):
            return
    raise RuntimeError("Access login redirect not verified. Upload stopped.")


def payload(contents, feed):
    if not feed or not contents.get("jc") or not feed.get("matches"):
        raise ValueError("Missing match data")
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
    for key in ("account_id", "namespace_id"):
        if not re.fullmatch("[0-9a-f]{32}", cfg[key]):
            raise ValueError("Invalid Cloudflare identifier")
    body = payload(contents, feed)
    if not (0 < len(body) <= 25 * 1024 * 1024):
        raise ValueError("Invalid live snapshot")
    verify_access(cfg["hostname"])
    env = {
        **os.environ,
        "CLOUDFLARE_ACCOUNT_ID": cfg["account_id"],
        "WRANGLER_SEND_METRICS": "false",
        "WRANGLER_HIDE_BANNER": "true",
        "WRANGLER_LOG_PATH": str(SETTINGS.parent / "wrangler-logs") + "/",
    }
    with TemporaryDirectory() as temp:
        snapshot = Path(temp) / "snapshot.v1"
        snapshot.write_bytes(body)
        subprocess.run(
            [
                cfg["wrangler"],
                "kv",
                "key",
                "put",
                "snapshot.v1",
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
        HTTPException,
        RuntimeError,
        subprocess.SubprocessError,
    ) as exc:
        message = "上传失败，保留云端上次快照 " + type(exc).__name__
    else:
        message = "快照上传成功"
    STATUS.write_text(datetime.now(timezone.utc).isoformat() + " " + message + "\n")
    print(message, flush=True)
