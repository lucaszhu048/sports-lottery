"""Run against the local synchronization service using its actual data snapshot."""

import os
import shutil
from playwright.sync_api import sync_playwright


def exercise(browser, width):
    p = browser.new_page(viewport={"width": width, "height": 900})
    errors = []
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.set_default_timeout(5000)
    p.goto("http://127.0.0.1:3000/")
    c = p.locator
    assert c("#dataset").input_value() == "jc"
    assert c(".match").count() > 0
    assert "竞彩赔率记录" in c("#detail").inner_text()
    assert c("#daily").is_visible()
    with p.expect_download() as d:
        c("#daily").click()
    report = d.value.path().read_text()
    assert "销售截止" in report
    with_market = p.evaluate(
        'day.filter(r=>currentStatus(r)==="赛前").map(r=>r.offers.filter(o=>o.odds).length*3)'
    )
    count = sum(a * b for i, a in enumerate(with_market) for b in with_market[i + 1 :])
    c('[data-nav="1"]').click()
    assert f"{count:,} 种" in c(".hint").inner_text()
    if count:
        with p.expect_download() as d:
            c("#export").click()
        assert len(d.value.path().read_text().splitlines()) == count + 1
    c('[data-nav="2"]').click()
    assert "竞彩赛后复盘" in c("#body").inner_text()
    c("#testMode").select_option("hand")
    assert "竞彩赛后复盘" in c("#body").inner_text()
    c('[data-nav="3"]').click()
    assert "500 彩票网" in c("#body").inner_text()
    c("#dataset").select_option("epl")
    assert p.evaluate("data.rows.length") >= 2660
    c("#dataset").select_option("jc")
    c('[data-nav="0"]').click()
    for opt in c("#date option").all():
        c("#date").select_option(opt.get_attribute("value"))
        for button in c(".match").all():
            button.click()
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
            for val in c("#line option").all():
                c("#line").select_option(val.get_attribute("value"))
                assert c("#detail .barGroup").count() == 3
    assert not errors, errors
    print(width, "OK", len(with_market), "fixtures", count, "combinations", flush=True)
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.getenv("CHROME") or shutil.which("chromium"))
        for width in [1440, 390]:
            exercise(b, width)
        b.close()
