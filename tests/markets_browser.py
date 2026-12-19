"""Run on a fresh live snapshot with at least two four-book matches on one day."""

import csv
import os
import shutil
import time
from playwright.sync_api import expect, sync_playwright


def exercise(browser, width, url="http://127.0.0.1:3000/"):
    errors = []
    p = browser.new_page(
        viewport={"width": width, "height": 850}, has_touch=width <= 900
    )
    p.on("pageerror", lambda x: errors.append(str(x)))
    p.set_default_timeout(8000)
    p.goto(url)
    c = p.locator

    def fits():
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")

    chosen = p.evaluate(
        """[...data.days].find(([d,rs])=>rs.filter(r=>currentStatus(r)==='赛前'&&r.offers.some(o=>o.panel)).length>=2)?.[0]"""
    )
    assert chosen, "Need a fresh test snapshot with four-book coverage"
    c("#date").select_option(chosen)
    i = p.evaluate(
        "day.findIndex(r=>currentStatus(r)==='赛前'&&r.offers.some(o=>o.panel))"
    )
    with_form = p.evaluate(
        "day.findIndex(r=>currentStatus(r)==='赛前'&&r.offers.some(o=>o.panel&&o.context&&o.upset))"
    )
    if with_form >= 0:
        i = with_form
    if c("#showList").is_visible():
        c("#showList").click()
    c(".match").nth(i).click()
    c("#line").select_option("0")
    expect(c(".metrics")).to_contain_text("四家等权")
    if with_form >= 0:
        expect(c(".metrics")).to_contain_text("xG 融合")
        c(".profile summary").click()
        expect(c(".profile")).to_contain_text("场均 xG")
        expect(c(".profile")).to_contain_text("未胜")
        fits()
    expect(c(".evidence")).to_contain_text("概率极差")
    fits()
    c('[data-panel="odds"]').click()
    expect(c("#detail")).to_contain_text("Betfred")
    fits()
    c('[data-panel="form"]').click()
    expect(c("#detail")).to_contain_text("主场近")
    fits()
    c('[data-nav="1"]').click()
    learned = p.evaluate("!!feed.validation && day.some(r=>r.offers.some(o=>o.ml))")
    keys = ["panel", "consensus"]
    if learned:
        keys.insert(0, "ml")
    if with_form >= 0:
        keys.insert(0, "context")
    for key in keys:
        # Keep bursts under Chromium’s automatic download limit.
        time.sleep(1.1)
        c("#basis").select_option(key)
        expect(c("#mode")).to_have_value("normal")
        for minimum in (0, 50, 60, 65):
            c("#minimum").select_option(str(minimum))
            n = p.evaluate(
                """([key,min])=>{
            const counts=day.filter(r=>currentStatus(r)==='赛前').map(r=>(r.offers.find(o=>!o.line)?.[key]||[]).filter(x=>x>=min/100).length);
            return counts.reduce((s,n,i)=>s+n*counts.slice(i+1).reduce((a,b)=>a+b,0),0);
            }""",
                [key, minimum],
            )
            expect(c(".hint")).to_contain_text(f"{n:,} 种")
            fits()
            if not n:
                expect(c(".pairs")).to_contain_text("暂无符合条件")
                expect(c("#export")).to_have_count(0)
                continue
            with p.expect_download() as d:
                c("#export").click()
            with d.value.path().open(encoding="utf-8-sig") as f:
                rows = list(csv.DictReader(f))
            assert len(rows) == n and all(
                min(float(r["概率一"]), float(r["概率二"])) >= minimum / 100
                for r in rows
            )
    with p.expect_navigation():
        c("#refreshFeed").click()
    expect(c("#minimum")).to_have_value("65")
    expect(c("#basis")).to_have_value("consensus")
    c("#mode").select_option("hand")
    expect(c("#basis option[value=panel]")).to_have_count(0)
    c('[data-nav="2"]').click()
    if learned:
        c("#testMethod").select_option("ml")
        expect(c(".validation")).to_contain_text("六联赛历史验证")
        expect(c(".validation table").first.locator("tbody tr")).to_have_count(3)
        c(".validation summary").click()
        expect(c(".validation")).to_contain_text("2026/27")
        fits()
        assert p.evaluate("!('weights' in feed.validation)")
        expect(c(".study")).to_contain_text("机器学习")
    if with_form >= 0:
        c("#testMethod").select_option("context")
        expect(c(".validation")).to_contain_text("xG 与赛程验证")
        expect(c(".validation")).to_contain_text("冷门观察")
        c(".validation summary").click()
        expect(c(".study")).to_contain_text("xG 融合")
        assert p.evaluate("!('both' in feed.formValidation)")
        fits()
    c("#testMethod").select_option("panel")
    for det in c(".study summary").all():
        det.click()
    expect(c(".study")).to_contain_text("每场 ≥ 60%")
    fits()
    c("#testMode").select_option("hand")
    expect(c("#testMethod")).to_have_value("model")
    assert not errors, errors
    print(width, "market details, filters, export, restore, review OK", flush=True)
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROME") or shutil.which("chromium")
        )
        for width in (390, 1440):
            exercise(browser, width)
        browser.close()
