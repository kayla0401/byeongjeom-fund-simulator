#!/usr/bin/env python3
"""병점 자금 시뮬레이터 — 실제 브라우저 동작·회귀 검증 (PC 1440 / 모바일 390)"""
import json, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = "file://" + str(ROOT / "index.html")
CHROME = "/workspace/.pw/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
OUT = ROOT / "qa"
OUT.mkdir(exist_ok=True)
res = {"checks": [], "errors": {}}


def chk(name, cond, detail=""):
    res["checks"].append({"name": name, "ok": bool(cond), "detail": detail})
    print(("OK  " if cond else "FAIL") + " " + name + ((" — " + str(detail)) if detail else ""))


def run_pc(p):
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append("console:" + m.text) if m.type == "error" else None)
    pg.goto(URL); pg.wait_for_timeout(500)

    # 1. 기본 상태
    chk("초기 판정 표시", pg.inner_text("#vLabel").strip() == "조건부 충족", pg.inner_text("#vLabel"))
    chk("히어로 최저 잔고 3,300", pg.inner_text("#heroMin").strip() == "3,300", pg.inner_text("#heroMin"))
    chk("달성률 166%", pg.inner_text("#progPct").strip() == "166%", pg.inner_text("#progPct"))

    # 2. 현금 0으로 → 판정 변화 + 델타 표시 + 레이아웃 유지
    h0 = pg.evaluate("document.querySelector('.hero').getBoundingClientRect().height")
    pg.click('#deskTabs button[data-tab="setup"]'); pg.wait_for_timeout(250)
    pg.fill("#cashN", "0"); pg.wait_for_timeout(250)
    pg.click('#deskTabs button[data-tab="home"]'); pg.wait_for_timeout(300)
    v2 = pg.inner_text("#vLabel")
    chk("현금 0이면 판정 바뀜", v2 != "조건부 충족", v2)
    chk("변경 전후 델타 표시", pg.inner_text("#heroDelta").strip() != "", pg.inner_text("#heroDelta"))
    h1 = pg.evaluate("document.querySelector('.hero').getBoundingClientRect().height")
    chk("히어로 높이 안정(±10%p)", abs(h1 - h0) <= max(30, h0 * 0.1), f"{h0}->{h1}")
    over = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    chk("입력 변경 후 가로 오버플로 0", over == 0, over)

    # 3. 프리셋
    pg.click('#deskTabs button[data-tab="setup"]'); pg.wait_for_timeout(250)
    pg.click('.pbtn[data-preset="cash"][data-val="5000"]'); pg.wait_for_timeout(200)
    chk("프리셋 5,000 적용", pg.input_value("#cashN") == "5000", pg.input_value("#cashN"))

    # 4. 구간 접기
    pg.click('#deskTabs button[data-tab="setup"]'); pg.wait_for_timeout(250)
    pg.click('#sec-funds .icard-t'); pg.wait_for_timeout(150)
    chk("구간 접기 동작", pg.evaluate("document.getElementById('sec-funds').classList.contains('closed')"))
    pg.click('#sec-funds .icard-t'); pg.wait_for_timeout(150)

    # 5. 툴팁
    pg.click('#fundsFields .field[data-fid="cash"] .lab'); pg.wait_for_timeout(150)
    chk("계산 기준 툴팁 열림", pg.evaluate("document.querySelector('#fundsFields .field[data-fid=\"cash\"]').classList.contains('tipon')"))
    chk("툴팁 텍스트 있음", len(pg.inner_text('#fundsFields .field[data-fid="cash"] .tip')) > 10)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(100)

    # 6. 시나리오 저장
    pg.fill("#scenName", "테스트 시나리오"); pg.click("#scenSave"); pg.wait_for_timeout(300)
    saved = pg.evaluate("JSON.parse(localStorage.getItem('byeongjeom-fund-sim-scenarios-v1')||'[]')")
    chk("시나리오 localStorage 저장", len(saved) == 1 and saved[0]["name"] == "테스트 시나리오", str(saved)[:80])
    chk("저장 토스트 표시", pg.evaluate("document.getElementById('toast').classList.contains('show')"))
    chk("저장 목록에 현재+저장 2행", pg.evaluate("document.querySelectorAll('#scenList tbody tr').length") == 2)

    # 7. 조건 변경 후 시나리오 비교에 차이 표시
    pg.click('#deskTabs button[data-tab="compare"]'); pg.wait_for_timeout(300)
    rows = pg.evaluate("[...document.querySelectorAll('#scenList tbody tr')].map(r=>r.innerText.replace(/\\s+/g,' '))")
    chk("비교표에 저장 시나리오 표시", any("테스트 시나리오" in r for r in rows), rows[:2])

    # 8. 주택형 전환(비교표 행)
    pg.click('#cmp .trow.cmp[data-type="84A"]'); pg.wait_for_timeout(400)
    chk("84A 전환", pg.evaluate("document.getElementById('ctxType').textContent").startswith("84A"))
    chk("전환 후 홈 탭", pg.evaluate("document.getElementById('view-home').classList.contains('active')"))

    # 9. 시나리오 불러오기(되돌리기 포함)
    pg.click('#deskTabs button[data-tab="compare"]'); pg.wait_for_timeout(250)
    pg.click('[data-scen-apply]'); pg.wait_for_timeout(400)
    chk("시나리오 불러오기로 65A 복귀", pg.evaluate("document.getElementById('ctxType').textContent").startswith("65A"),
        pg.evaluate("document.getElementById('ctxType').textContent"))
    chk("되돌리기 토스트", pg.evaluate("!!document.getElementById('toastAct')"))

    # 10. 초기화(확인 대화상자 수락)
    pg.on("dialog", lambda d: d.accept())
    pg.click('#deskTabs button[data-tab="detail"]'); pg.wait_for_timeout(250)
    pg.click("#resetBtn2"); pg.wait_for_timeout(400)
    chk("초기화 후 기본 판정", pg.inner_text("#vLabel").strip().startswith("조건부"), pg.inner_text("#vLabel"))
    chk("초기화 후 현금 5000", pg.input_value("#cashN") == "5000", pg.input_value("#cashN"))

    # 11. 접근성/구조
    chk("h1 하나 이상", pg.evaluate("document.querySelectorAll('h1').length") >= 1)
    chk("탭 role/aria", pg.evaluate("document.querySelectorAll('[role=tab]').length") >= 9)
    chk("이미지 대체텍스트(svg aria-label)", pg.evaluate("document.querySelectorAll('svg[role=img][aria-label]').length") >= 2)
    small = pg.evaluate("""[...document.querySelectorAll('#view-setup button, #view-setup input, #view-setup select')]
        .filter(e=>e.offsetParent).map(e=>({t:(e.id||e.className||e.tagName).toString().slice(0,24),h:Math.round(e.getBoundingClientRect().height)}))
        .filter(x=>x.h>0&&x.h<40)""")
    chk("설정 화면 터치영역 40px 미만 없음", len([s for s in small if not s["t"].startswith("pbtn")]) == 0, small[:4])

    res["errors"]["pc"] = errs
    b.close()


def run_mobile(p):
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(500)

    chk("모바일 하단 탭 4개", pg.evaluate("document.querySelectorAll('#mobTabs button').length") == 4)
    chk("모바일 상단 요약 표시", pg.inner_text("#mbVerdict").strip() == "조건부", pg.inner_text("#mbVerdict"))

    # 탭 이동
    for tab in ["setup", "compare", "schedule"]:
        pg.click(f'#mobTabs button[data-tab="{tab}"]'); pg.wait_for_timeout(300)
        chk(f"모바일 {tab} 탭 활성", pg.evaluate(f"document.getElementById('view-{tab}').classList.contains('active')"))
        chk(f"모바일 {tab} 가로 오버플로 0",
            pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") == 0)

    # 하단 탭 고정 위치
    bar = pg.evaluate("document.getElementById('mobTabs').getBoundingClientRect()")
    chk("하단 탭 화면 하단 고정", abs(bar["bottom"] - 844) < 2, bar["bottom"])

    # 입력 + 슬라이더
    pg.click('#mobTabs button[data-tab="setup"]'); pg.wait_for_timeout(200)
    pg.fill("#monthlyN", "250"); pg.wait_for_timeout(300)
    chk("모바일 입력 반영", pg.evaluate("document.getElementById('mbMin').textContent").strip() != "3,300만원",
        pg.evaluate("document.getElementById('mbMin').textContent"))
    chk("모바일 입력 후 오버플로 0",
        pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") == 0)

    # 칩 · 툴팁 터치
    pg.click('#fundsFields .field[data-fid="monthly"] .lab'); pg.wait_for_timeout(200)
    chk("모바일 툴팁 열림", pg.evaluate("document.querySelector('#fundsFields .field[data-fid=\"monthly\"]').classList.contains('tipon')"))
    pg.screenshot(path=str(OUT / "mobile-setup-tip.png"))

    # 상세표 진입
    pg.click('#mobTabs button[data-tab="schedule"]'); pg.wait_for_timeout(250)
    pg.locator('[data-goto="detail"]:visible').first.click(); pg.wait_for_timeout(300)
    chk("모바일 상세표 진입", pg.evaluate("document.getElementById('view-detail').classList.contains('active')"))

    res["errors"]["mobile"] = errs
    b.close()


with sync_playwright() as p:
    run_pc(p)
    run_mobile(p)

fails = [c for c in res["checks"] if not c["ok"]]
print("\n== 결과:", len(res["checks"]) - len(fails), "통과 /", len(fails), "실패")
for e, v in res["errors"].items():
    if v:
        print(f"== {e} 콘솔/페이지 오류:", v[:5])
(OUT / "interaction-report.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
sys.exit(1 if fails else 0)
