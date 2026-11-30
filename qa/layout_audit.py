#!/usr/bin/env python3
"""병점 자금 시뮬레이터 — 모바일 레이아웃 전수 감사
  · SVG(차트·도넛)가 부모 박스를 넘어 텍스트/다른 요소를 침범하는지
  · 서로 다른 계층의 글자끼리 사각형이 겹치는지
  · 5개 화면 전체를 390px 기준으로 캡처
실행: python3 qa/layout_audit.py
"""
import json, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "qa"
URL = "file://" + str(ROOT / "index.html")
VIEWS = ["home", "setup", "compare", "schedule", "detail"]

AUDIT = r"""() => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const fixedish = el => { for (let n = el; n && n !== document.body; n = n.parentElement) {
      const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const rect = el => el.getBoundingClientRect();
  const hits = (a, b) => !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);

  // 1) SVG 박스가 자기 부모(.donut, .chartbox, .icwrap) 밖으로 삐져나오는지
  const svgOut = [];
  document.querySelectorAll('svg').forEach(sv => {
    if (!vis(sv) || sv.classList.contains('ic') || sv.classList.contains('sprite')) return;
    const p = sv.parentElement; if (!p) return;
    const a = rect(sv), b = rect(p);
    const dx = Math.max(0, Math.round(a.right - b.right), Math.round(b.left - a.left));
    const dy = Math.max(0, Math.round(a.bottom - b.bottom), Math.round(b.top - a.top));
    if (dx > 1 || dy > 1) svgOut.push({svg: (sv.id || sv.parentElement.className || 'svg').toString().slice(0, 40), dx, dy});
  });

  // 2) 글자끼리 겹침 — 자기 글자를 가진 요소 중 서로 포함관계가 아닌 쌍
  const leaves = [...document.querySelectorAll('body *')].filter(el => {
    if (!vis(el) || fixedish(el)) return false;
    if (getComputedStyle(el).display === 'inline') return false; // 줄바꿔 걸친 인라인은 사각형이 여러 줄을 감싸 오탐이 된다
    if (['SCRIPT','STYLE','svg','path','circle','rect','line','text','g','defs','use'].includes(el.tagName)) return false;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
    return own;
  });
  const boxes = leaves.map(el => ({el, r: rect(el), txt: (el.textContent || '').trim().slice(0, 24)}));
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
      if (!hits(A.r, B.r)) continue;
      const ax = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
      const ay = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
      if (ax < 3 || ay < 3) continue; // 1~2px 스침은 무시
      overlaps.push({a: A.txt, b: B.txt, ax: Math.round(ax), ay: Math.round(ay)});
    }
  }
  return {
    active: (document.querySelector('.view.active') || {}).id || '',
    svgOut, overlaps: overlaps.slice(0, 15), overlapCount: overlaps.length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth
  };
}"""

def main():
    rep = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/workspace/.pw/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell")
        for w in (390, 320, 768):
            ctx = b.new_context(viewport={"width": w, "height": 900}, device_scale_factor=3 if w == 390 else 2,
                                is_mobile=w < 960, has_touch=w < 960)
            pg = ctx.new_page()
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(URL, wait_until="load")
            pg.wait_for_timeout(700)
            rep[w] = {"errors": errs}
            for v in VIEWS:
                if v != "home":
                    sel = f'#mobTabs button[data-tab="{v}"]'
                    if pg.locator(sel).count():
                        pg.eval_on_selector(sel, "el=>el.click()")
                    else:
                        pg.eval_on_selector('[data-goto="detail"]', "el=>el.click()")
                    pg.wait_for_timeout(350)
                rep[w][v] = pg.evaluate(AUDIT)
                if w in (390, 320):
                    pg.screenshot(path=str(OUT / f"audit-{w}-{v}-full.png"), full_page=True)
            ctx.close()
        b.close()
    (OUT / "layout-audit.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1))
    for w, d in rep.items():
        for v in VIEWS:
            r = d[v]
            print(f"{w} {v:<9} svgOut={r['svgOut']} overlaps={r['overlapCount']} overX={r['overflowX']}")
            for o in r["overlaps"]:
                print("      ·", o)

if __name__ == "__main__":
    main()
