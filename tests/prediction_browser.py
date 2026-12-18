"""Exercise the V0.4 comparisons on an existing live snapshot, without changing it."""

import csv
import os
import shutil

from playwright.sync_api import expect, sync_playwright


def exercise(browser, width, url="http://127.0.0.1:3000/"):
    errors = []
    p = browser.new_page(
        viewport={"width": width, "height": 840}, has_touch=width <= 900
    )
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.set_default_timeout(18000)
    p.goto(url, timeout=30000)
    c = p.locator

    def nav(i):
        c(f'[data-nav="{i}"]').click()

    def check_width():
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")

    if p.evaluate("!!selected.offers.find(o=>o.line===line)?.blend"):
        expect(c(".metrics")).to_contain_text("融合实验")
    if p.evaluate("!!selected.offers.find(o=>o.line===line)?.dc"):
        expect(c(".metrics")).to_contain_text("DC 实验")
        c(".method summary").click()
        expect(c(".method")).to_contain_text("Dixon–Coles")
        check_width()
    nav(1)
    c("#basis").select_option("dc")
    if c("#export").count():
        expect(c(".pairs tbody tr").first).to_contain_text("DC 实验")
        check_width()
    c("#basis").select_option("blend")
    if c("#export").count():
        assert p.evaluate(
            "day.filter(r=>currentStatus(r)==='赛前' && r.offers.some(o=>o.blend)).length >= 2"
        )
        expect(c(".pairs tbody tr").first).to_contain_text("融合实验")
    nav(2)
    c("#testMethod").select_option("calibrated")
    expect(c("#body")).to_contain_text("300 场")
    check_width()
    with p.expect_navigation():
        c("#refreshFeed").click()
    expect(c("#testMethod")).to_have_value("calibrated")
    c("#dataset").select_option("epl")
    expect(c("#testMethod")).to_have_value("model")
    for method in ("dc", "blend", "calibrated"):
        c("#testMethod").select_option(method)
        c("#season").select_option("2526")
        check_width()
        expected = p.evaluate(
            "E.backtest(data.rows.filter(r=>seasonOf(r)===season),testMode,testMethod).items.length"
        )
        assert expected > 300
        expect(c(".kpis")).to_contain_text(str(expected))
        expect(c(".review").first.locator("tbody tr")).to_have_count(3)
        with p.expect_download() as info:
            c("#export").click()
        with info.value.path().open(encoding="utf-8-sig") as stream:
            rows = list(csv.DictReader(stream))
        assert len(rows) == expected
        for row in rows:
            assert abs(sum(float(row["比较" + r]) for r in "胜平负") - 1) < 1e-10
            if method == "dc":
                assert int(row["DC 样本"]) >= 60
                assert abs(float(row["DC 相关参数"])) <= 0.15
                assert row["DC 截止日（不含）"] == row["日期"]
            if method == "calibrated":
                assert row["校准样本"] == "2196"
                assert row["校准指数"] == "1.3"
        with p.expect_download() as info:
            c("#pairExport").click()
        with info.value.path().open(encoding="utf-8-sig") as stream:
            assert {r["方法"] for r in csv.DictReader(stream)} == {
                "base",
                "model",
                method,
            }
    c("#season").select_option("1920")
    expect(c(".empty")).to_contain_text("尚无校准样本")
    expect(c("#export")).to_have_count(0)
    nav(0)
    c("#date").select_option(index=0)
    check_width()
    assert not errors, errors
    print(
        width, "comparison, same-sample exports, cold start and refresh OK", flush=True
    )
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(
            executable_path=os.getenv("CHROME") or shutil.which("chromium")
        )
        for w in (390, 1440):
            exercise(b, w)
        b.close()
