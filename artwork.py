"""Optional display assets for the standalone site. Run once to cache locally."""

from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.request import urlopen

from feeds.football import TEAMS

CACHE = Path(__file__).resolve().parent / "data" / "artwork"
CLUBS = {
    **TEAMS,
    "伯恩利": 379,
    "西汉姆联": 371,
    "狼队": 380,
    "西布朗": 383,
    "莱斯特城": 375,
    "卢顿": 301,
    "诺维奇": 381,
    "南安普顿": 376,
    "沃特福德": 395,
}
STADIUM = "https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1680&q=85"
FONT = "https://fonts.gstatic.com/s/barlowcondensed/v13/HTxwL3I-JCGChYJ8VI-L6OO_au7B4873_3E.ttf"
BADGE = "https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/{}.png&w=160&h=160"


def cache(item):
    filename, url, magic = item
    path = CACHE / filename
    if path.is_file():
        return
    try:
        with urlopen(url, timeout=12) as response:
            raw = response.read(2_000_001)
        if not raw.startswith(magic) or len(raw) > 2_000_000:
            raise ValueError("invalid asset")
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(raw)
        tmp.replace(path)
    except (OSError, ValueError) as exc:
        print(filename, "unavailable, using fallback:", exc)


def embed(html):
    def uri(filename, mime):
        path = CACHE / filename
        if not path.is_file():
            return ""
        return f"data:{mime};base64," + b64encode(path.read_bytes()).decode("ascii")

    stadium = uri("stadium.jpg", "image/jpeg")
    font = uri("digits.ttf", "font/ttf")
    license_path = CACHE / "OFL.txt"
    rules = ""
    if stadium:
        rules += f':root{{--stadium:url("{stadium}")}}'
    if font and license_path.exists():
        rules += (
            f'@font-face{{font-family:Barlow;src:url("{font}");font-weight:600;font-display:swap}}'
        )
        license_text = license_path.read_text().replace("<", "&lt;").replace("*/", "* /")
        rules += f"/* {license_text} */"
    badges = {name: img for name, club in CLUBS.items() if (img := uri(f"{club}.png", "image/png"))}
    return html.replace("/* artwork */", rules).replace("/* crests */ {}", json.dumps(badges))


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    assets = [
        ("stadium.jpg", STADIUM, b"\xff\xd8"),
        ("digits.ttf", FONT, b"\x00\x01\x00\x00"),
        (
            "OFL.txt",
            "https://raw.githubusercontent.com/google/fonts/main/ofl/barlowcondensed/OFL.txt",
            b"Copyright",
        ),
        *(
            (f"{club}.png", BADGE.format(club), b"\x89PNG\r\n\x1a\n")
            for club in set(CLUBS.values())
        ),
    ]
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(cache, assets))
