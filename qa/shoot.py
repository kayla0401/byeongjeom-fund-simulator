#!/usr/bin/env python3
"""병점 자금 시뮬레이터 — 디자인 QA 캡처 (PC 1440x900 / 모바일 390x844)"""
import sys, json, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]   # work/byeongjeom-fund-simulator
OUT = ROOT / "qa"
OUT.mkdir(exist_ok=True)
URL = "file://" + str(ROOT / "index.html")

VIEWS = ["home", "setup", "compare", "schedule", "detail"]
SIZES = {"pc": (1440, 900), "mobile": (390, 844)}


def measure(page):
    return page.evaluate("""() => {
      const d = document.documentElement, b = document.body;
      const overflowX = Math.max(d.scrollWidth, b.scrollWidth) - d.clientWidth;
      const vw = d.clientWidth;
      const wide = [...document.querySelectorAll('body *')]
        .filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > vw + 1 || r.left < -1);
        })
        .slice(0, 8)
        .map(el => (el.tagName + '.' + (el.className||'')).slice(0,60) + ' [' + Math.round(el.getBoundingClientRect().left) + ',' + Math.round(el.getBoundingClientRect().right) + ']');
      // clipped text: element with children but scrollWidth > clientWidth and no ellipsis intent
      const clipped = [...document.querySelectorAll('h1,h2,h3,p,span,b,dd,td,th')]
        .filter(el => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1 &&
                      getComputedStyle(el).overflow !== 'visible' && el.clientWidth > 0)
        .slice(0, 10)
        .map(el => (el.tagName + '.' + (el.className||'')).slice(0,50) + ' "' + (el.textContent||'').trim().slice(0,26) + '"');
      const small = [...document.querySelectorAll('button, input, select')]
        .filter(el => el.offsetParent !== null)
        .map(el => { const r = el.getBoundingClientRect(); return {t:(el.id||el.className||el.tagName).toString().slice(0,32), h: Math.round(r.height), w: Math.round(r.width)}; })
        .filter(x => x.h > 0 && x.h < 40)
        .slice(0, 12);
      return {
        url: location.href,
        docW: d.scrollWidth, clientW: d.clientWidth, docH: d.scrollHeight,
        overflowX, wide, clipped, small,
        verdict: (document.getElementById('vLabel')||{}).textContent,
        min: (document.getElementById('heroMin')||{}).textContent,
      };
    }""")


def run():
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/workspace/.pw/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell")
        for key, (w, h) in SIZES.items():
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if key == "pc" else 3,
                                      is_mobile=(key == "mobile"), has_touch=(key == "mobile"))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append("console:" + m.text) if m.type == "error" else None)
            page.goto(URL, wait_until="load")
            page.wait_for_timeout(700)
            report[key] = {"errors": errors[:6]}
            for v in VIEWS:
                if v != "home":
                    sel = f'#deskTabs button[data-tab="{v}"]' if key == "pc" else f'#mobTabs button[data-tab="{v}"]'
                    if page.locator(sel).count():
                        page.click(sel)
                    else:
                        page.locator('[data-goto="detail"]:visible').first.wait_for(state="visible", timeout=5000)
                        page.locator('[data-goto="detail"]:visible').first.click()
                        page.wait_for_timeout(250)
                        assert page.evaluate("document.getElementById('view-detail').classList.contains('active')"), 'detail not active' 
                page.wait_for_timeout(350)
                name = f"{key}-{v}"
                page.screenshot(path=str(OUT / f"{name}.png"), full_page=False)
                try:
                    page.screenshot(path=str(OUT / f"{name}-full.png"), full_page=True)
                except Exception as e:
                    pass
                report[key][v] = measure(page)
            ctx.close()
        browser.close()
    (ROOT / "qa" / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    run()
