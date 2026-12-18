"""Regression checks for the live build. Run with python tests/interactions.py."""

import os
import shutil
from playwright.sync_api import expect, sync_playwright


def exercise(browser, width, url="http://127.0.0.1:3000/"):
    mobile = width <= 900
    p = browser.new_page(
        viewport={"width": width, "height": 810},
        has_touch=mobile,
        is_mobile=mobile and browser.browser_type.name != "firefox",
    )
    p.set_default_timeout(7000)
    errors, confirmations, downloads = [], [], []
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    p.on("download", lambda item: downloads.append(item.suggested_filename))
    accept = False

    def confirm(dialog):
        confirmations.append(dialog.message)
        if accept:
            dialog.accept()
        else:
            dialog.dismiss()

    p.on("dialog", confirm)
    p.goto(url, timeout=25000)
    c = p.locator

    def nav(index):
        c(f'[data-nav="{index}"]').click()

    def show_list():
        if not c("#search").is_visible():
            c("#showList").tap()

    c("#dataset").select_option("sample")
    show_list()
    c("#search").fill("白帆")
    expect(c(".chosen")).to_have_count(1)
    expect(c(".duel")).to_contain_text("白帆")
    c("#search").press("Enter")
    if mobile:
        expect(c("#search")).to_be_hidden()
    expect(c("#line option")).to_have_count(1)
    expect(c("#line")).to_have_value("-2")
    show_list()
    c("#search").fill("不存在")
    expect(c(".duel")).to_have_count(0)
    c("#clearFilters").click()
    expect(c("#search")).to_have_value("")
    c(".star").nth(2).click()
    c("#bookmarks").click()
    expect(c(".duel")).to_contain_text("星湖")
    c(".star").click()
    expect(c("#bookmarks")).to_be_focused()
    c("#clearFilters").click()
    nav(1)
    c("#next").click()
    nav(0)
    nav(1)
    expect(c("td").first).to_have_text("21")
    c("#basis").select_option("model")
    expect(c(".empty")).to_contain_text("模型")
    c("#basis").select_option("base")
    expect(c("td").first).to_have_text("1")

    nav(2)
    c("#dataset").select_option("epl")
    c("#next").click()
    results = c(".page").locator("xpath=..")
    expect(results).to_be_focused()
    assert abs(results.bounding_box()["y"]) < 100
    nav(0)
    show_list()
    c("#earlier").click()
    expect(c("#search")).to_be_visible()
    nav(2)
    expect(c("#prev")).to_be_enabled()
    c("#season").select_option("2526")
    expect(c("#prev")).to_be_disabled()

    nav(3)
    c("#import").click()
    c("#csv").fill("尚未保存")
    with p.expect_event("dialog"):
        p.keyboard.press("Escape")
    expect(c("#dialog")).to_be_visible()
    c("#close").click()
    c("#append").click()
    expect(c("#csv")).to_have_value("尚未保存")
    for accept in (False, True):
        with p.expect_event("dialog"):
            c("#file").set_input_files("samples/fixtures.csv")
        if not accept:
            expect(c("#csv")).to_have_value("尚未保存")
    assert len(confirmations) == 5, confirmations
    accept = False
    p.wait_for_function("document.getElementById('csv').value.includes('青松队')")
    sample = c("#csv").input_value()
    for raw, reason in [(b"", "空"), (b"\xff", "UTF-8")]:
        c("#file").set_input_files({"name": "test.csv", "mimeType": "text/csv", "buffer": raw})
        expect(c("#error")).to_contain_text(reason)
        expect(c("#csv")).to_have_value(sample)
        c("#apply").click()
        expect(c("#dialog")).to_be_visible()
    c("#csv").fill(sample + "\n")
    c("#image").set_input_files({"name": "x.png", "mimeType": "image/png", "buffer": b"bad"})
    expect(c("#error")).to_contain_text("截图")
    expect(c("#reference")).to_be_hidden()
    c("#entry summary").click()
    c('[name="league"]').fill("草稿")
    c("#apply").click()
    expect(c("#entryStatus")).to_contain_text("未添加")
    c('[name="league"]').fill("")
    c("#apply").click()
    expect(c("#dataset")).to_have_value("custom")
    show_list()
    c(".star").first.click()
    c("#import").click()
    c("#apply").click()
    expect(c('.star[aria-pressed="true"]')).to_have_count(1)
    assert "custom" not in p.evaluate("localStorage.getItem('match-favorites') || ''")
    c("#dataset").select_option("jc")
    nav(1)
    c("#mode").select_option("hand")
    c("#sort").select_option("ev")
    c("#basis").select_option("base")
    day = c("#date").input_value()
    c("#refreshFeed").click()
    expect(c('#dataset option[value="custom"]')).to_have_count(1)
    accept = True
    with p.expect_navigation():
        c("#refreshFeed").click()
    for key, expected in dict(mode="hand", sort="ev", basis="base", date=day).items():
        expect(c("#" + key)).to_have_value(expected)
    expect(c('#dataset option[value="custom"]')).to_have_count(0)
    assert not p.evaluate("history.state?.pitchReload")
    c("#mode").select_option("all")
    if c("#export").count():
        # Change time and click in the same task, before a periodic status check.
        p.evaluate("""() => {
            Date.now = () => Date.parse(feed.updated) + 91 * 60000;
            document.getElementById('export').click();
        }""")
        expect(c(".empty")).to_contain_text("过期")
        expect(c("#export")).to_have_count(0)
        assert not downloads
    else:
        print("No current combinations, skipping expiry check")
    assert not errors, errors
    print(browser.browser_type.name, width, "interaction checks passed", flush=True)
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        engine = os.getenv("BROWSER", "chromium")
        path = (os.getenv("CHROME") or shutil.which("chromium")) if engine == "chromium" else None
        b = getattr(pw, engine).launch(executable_path=path)
        for w in (1366, 390):
            exercise(b, w)
        b.close()
