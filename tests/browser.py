"""Local-only integration tests. Run from the repository root after build.py."""

import os
import shutil
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright


def exercise(browser, url, width):
    errors = []
    page = browser.new_page(viewport=dict(width=width, height=880))
    page.set_default_timeout(4500)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)
    c = page.locator
    assert c(".match").count() == 10
    c("#reveal").click()
    assert all(v.isdigit() for v in c(".duel strong").inner_text().split(" : "))
    c("#line").select_option("-1")
    assert "模拟" in c("#detail .hint").inner_text()
    if c("#showList").is_visible():
        c("#showList").click()
    c("#search").fill("热刺")
    assert c(".match").count() == 1
    c(".match").click()
    assert "热刺" in c(".duel").inner_text()
    c("#dataset").select_option("sample")
    if c("#showList").is_visible():
        c("#showList").click()
    c(".match").nth(1).click()
    assert c("#line").input_value() == "-2"
    c('[data-nav="1"]').click()
    assert "117" in c(".hint").inner_text()
    c("#next").click()
    assert c("td").first.inner_text() == "21"
    c("#basis").select_option("model")
    assert c(".empty").is_visible()
    c("#basis").select_option("base")
    c("#mode").select_option("normal")
    assert c("tbody tr").count() == 9
    with page.expect_download() as info:
        c("#export").click()
    assert len(info.value.path().read_text().splitlines()) == 10
    c('[data-nav="2"]').click()
    assert c(".empty").is_visible()
    c("#dataset").select_option("epl")
    assert "%" in c(".kpis").inner_text()
    if width <= 800:
        assert page.evaluate(
            "Array.from(document.querySelectorAll('.review')).every(t => t.scrollWidth <= t.clientWidth)"
        )
    c("#season").select_option("2526")
    with page.expect_download() as info:
        c("#export").click()
    assert len(info.value.path().read_text().splitlines()) > 340
    c("#testMode").select_option("hand")
    assert c(".empty").is_visible()
    c('[data-nav="3"]').click()
    assert "2,660" in c(".kpis").inner_text()
    c("#import").click()
    c("#apply").click()
    assert c("#error").inner_text()
    c("#entry summary").click()
    for k, v in dict(
        home="主队A", away="客队B", time="15:00", league="测试", code="001", h="2.2", d="3", a="3"
    ).items():
        c(f'[name="{k}"]').fill(v)
    c("#game button").click()
    assert "已添加" in c("#entryStatus").inner_text()
    c("#apply").click()
    assert "主队A" in c(".duel").inner_text()
    c("#import").click()
    c("#file").set_input_files("samples/fixtures.csv")
    page.wait_for_function("document.getElementById('csv').value.includes('青松队')")
    c("#apply").click()
    assert c(".match").count() == 4
    for i in range(4):
        c(f'[data-nav="{i}"]').click()
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert not errors, errors
    page.close()
    print(f"{width}px OK")


def check_layout(browser, url):
    page = browser.new_page(reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)
    page.locator("#dataset").select_option("sample")
    for scheme in ("dark", "light"):
        page.emulate_media(color_scheme=scheme)
        expected = "rgb(28, 28, 30)" if scheme == "dark" else "rgb(255, 255, 255)"
        assert page.locator(".prediction").evaluate("el => getComputedStyle(el).backgroundColor") == expected
        for width in (320, 390, 768, 900, 901, 1024, 1440):
            page.set_viewport_size({"width": width, "height": 850})
            for size in (16, 32):
                page.evaluate("size => document.documentElement.style.fontSize = size + 'px'", size)
                for i in (0, 1, 2, 3):
                    page.locator(f'[data-nav="{i}"]').click()
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (
                        scheme, width, size, i
                    )
                    if width <= 900:
                        assert page.evaluate("""() => [...document.querySelectorAll(
                            'button,summary,select,input[type=search]'
                        )].every(el => !el.offsetWidth || (el.offsetHeight >= 44 && el.offsetWidth >= 44))
                        """), (scheme, width, size, i)
            page.evaluate("document.documentElement.style.fontSize = ''")
            page.locator('[data-nav="0"]').click()
    assert not errors, errors
    page.close()
    print("Light, dark, layout and touch targets OK")


if __name__ == "__main__":
    handler = partial(SimpleHTTPRequestHandler, directory=str(Path("dist").resolve()))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROME") or shutil.which("chromium")
        )
        for w in (1440, 390):
            exercise(browser, f"http://127.0.0.1:{server.server_port}/football.html", w)
        check_layout(browser, f"http://127.0.0.1:{server.server_port}/football.html")
        browser.close()
        server.shutdown()
