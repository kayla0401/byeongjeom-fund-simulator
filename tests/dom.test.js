/* 화면 통합 테스트 (jsdom) — index.html을 실제로 실행해 확인
   실행: node tests/run.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const engineSrc = fs.readFileSync(path.join(ROOT, 'src', 'engine.js'), 'utf8');
const rawHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const html = rawHtml.replace('<script src="src/engine.js"></script>', '<script>\n' + engineSrc + '\n</script>');

let passed = 0, failed = 0, current = '';
const failures = [];
function ok(cond, msg) {
  if (cond) passed++; else { failed++; failures.push((current ? current + ' / ' : '') + msg); }
}
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + ' — 기대 ' + JSON.stringify(b) + ', 실제 ' + JSON.stringify(a)); }
function group(name, fn) { current = name; fn(); current = ''; }

/* jsdom이 구현하지 않은 window.scrollTo 알림은 테스트 결과와 무관하므로 숨긴다 */
const vc = new VirtualConsole();
vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) console.error(e.message); });

function makeDom(seed) {
  const store = seed ? JSON.stringify(seed) : null;
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://sim.test/',
    pretendToBeVisual: true,
    beforeParse(window) {
      if (store) window.localStorage.setItem('byeongjeom-fund-sim-v3', store);
    }
  });
  return dom;
}

function txt(doc, id) {
  const el = doc.getElementById(id);
  return el ? el.textContent.trim() : '(없음)';
}
function click(doc, el) {
  el.dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
}

module.exports = function runDomTests() {
  /* 1. 기본 렌더 — 판정이 배너·카드·상단 바·비교표에서 일치 */
  group('기본 화면', () => {
    const dom = makeDom(null);
    const doc = dom.window.document;

    ok(doc.querySelectorAll('#fundsFields .field').length === 7, '자금 입력 7개(현금·보증금·회수시점·추가조달·월저축·급여일·보너스)');
    ok(doc.getElementById('salaryDay').options.length === 28, '급여일 1~28일 선택');
    ok(doc.getElementById('depositYM').options.length === 43, '보증금 회수 시점 43개월');
    ok(txt(doc, 'ctxType').indexOf('65A') >= 0, '기본 타입 65A');
    ok(txt(doc, 'vLabel').length > 0, '전체 판정 배너 표시');

    const label = txt(doc, 'vLabel');
    const mb = txt(doc, 'mbVerdict');
    const cV = txt(doc, 'cVerdict');
    const expected = label.indexOf('부족') >= 0 ? '부족' : (label.indexOf('조건부') >= 0 ? '조건부' : '충족');
    eq(mb, expected, '모바일 상단 바 판정이 배너와 일치');
    ok(cV.indexOf(label) >= 0 || label.indexOf(cV) >= 0, '전체 판정 카드가 배너와 일치');

    const cur = doc.querySelector('#cmp .trow.cmp.cur');
    ok(!!cur, '비교표에 현재 타입 행');
    ok(cur.textContent.indexOf(expected) >= 0, '비교표 판정이 같은 값');

    ok(txt(doc, 'taxHint').indexOf('2026 현행') >= 0, '세율 힌트에 2026 현행 기준 표시');
    ok(doc.getElementById('taxBox').textContent.indexOf('2030년 입주 시') >= 0, '취득세 박스에 미래 변동 안내');
    ok(doc.getElementById('stageTbl').textContent.indexOf('계약금') >= 0, '단계별 판정 표시');
    dom.window.close();
  });

  /* 2. P0-01 감면 상태 저장·복원 */
  group('생애최초 감면 저장', () => {
    const dom = makeDom(null);
    const doc = dom.window.document;
    const chk = doc.getElementById('firstHome');
    ok(chk.checked === false, '기본은 해제');
    click(doc, chk);  /* jsdom: click이 checked를 토글하고 change 발생 */
    ok(chk.checked === true, '클릭하면 체크');
    const saved = JSON.parse(dom.window.localStorage.getItem('byeongjeom-fund-sim-v3'));
    eq(saved.firstHome, true, 'localStorage에 boolean true 저장');
    ok(txt(doc, 'taxRows').indexOf('생애최초 감면') >= 0, '감면 행 표시');
    dom.window.close();

    /* 새로고침 시뮬레이션: 저장값으로 다시 열기 */
    const dom2 = makeDom({ firstHome: true });
    ok(dom2.window.document.getElementById('firstHome').checked === true, '적용 상태로 복원');
    dom2.window.close();

    const dom3 = makeDom({ firstHome: false });
    ok(dom3.window.document.getElementById('firstHome').checked === false, '해제 상태로 복원');
    dom3.window.close();

    /* 문자열 'false'가 저장돼 있어도 해제 유지 (P0-01 핵심) */
    const dom4 = makeDom({ firstHome: 'false' });
    ok(dom4.window.document.getElementById('firstHome').checked === false, "문자열 'false'도 해제로 복원");
    ok(dom4.window.document.getElementById('taxRows').textContent.indexOf('생애최초 감면') < 0, '감면이 자동 적용되지 않음');
    dom4.window.close();
  });

  /* 3. P0-02 6억~9억 비례세율 */
  group('취득세 비례세율', () => {
    const dom = makeDom({ type: '73A', tier: 'max', firstHome: false });
    const doc = dom.window.document;
    const tax = doc.getElementById('taxRows').textContent;
    ok(tax.indexOf('1.07%') >= 0, '73A 최고가(6.1억) 과세표준에 1.07% 비례세율');
    ok(tax.indexOf('2.1%') < 0, '2.1% 일괄 계산이 남아 있지 않음');
    ok(doc.getElementById('taxHint').textContent.indexOf('1.07') >= 0, '힌트에도 비례세율');
    dom.window.close();
  });

  /* 4. P0-04 중간 부족 → 전체 판정 부족 (마지막 잔고 플러스) */
  group('중간 부족 판정', () => {
    const seed = {
      cash: 2000, extra: 6000, deposit: 30000, depositYM: '2030-01',
      monthly: 0, bonus: 0, bonus2030: false, midLoanPct: 30, fees: 0, reserve: 0
    };
    const dom = makeDom(seed);
    const doc = dom.window.document;
    const app = dom.window.__BJS_APP__.run();
    ok(app.res.finalBal > 0, '마지막 잔고는 플러스');
    eq(txt(doc, 'vLabel'), '자금 부족', '배너는 자금 부족');
    eq(txt(doc, 'mbVerdict'), '부족', '모바일 바도 부족');
    ok(txt(doc, 'cVerdict').indexOf('부족') >= 0, '전체 판정 카드도 부족');
    ok(doc.querySelector('#cmp .trow.cmp.cur').textContent.indexOf('부족') >= 0, '비교표도 부족');
    ok(txt(doc, 'vText').indexOf('최초 부족') >= 0, '최초 부족일 표시');
    ok(txt(doc, 'vText').indexOf('최저 잔고') >= 0, '최저 잔고 표시');
    ok(txt(doc, 'bVerdict').indexOf('기간 중 부족') >= 0, '입주 카드도 기간 중 부족 표시');
    dom.window.close();
  });

  /* 5. P0-05 급여일이 계약일 이후면 계약금에 미반영 */
  group('급여일 반영', () => {
    const late = makeDom({ cash: 0, extra: 2000, deposit: 0, monthly: 1000, bonus: 0, bonus2030: false, salaryDay: 25, fees: 0, reserve: 0 });
    const early = makeDom({ cash: 0, extra: 2000, deposit: 0, monthly: 1000, bonus: 0, bonus2030: false, salaryDay: 5, fees: 0, reserve: 0 });
    const lateA = late.window.__BJS_APP__.run();
    const earlyA = early.window.__BJS_APP__.run();
    const lateC = lateA.res.events.find(e => e.kind === 'contract').after;
    const earlyC = earlyA.res.events.find(e => e.kind === 'contract').after;
    ok(lateC < earlyC, '급여일 25일이 5일보다 계약금 잔고가 적다');
    eq(txt(late.window.document, 'aVerdict').indexOf('부족'), 0, '25일은 계약금 부족');
    ok(txt(early.window.document, 'aVerdict').indexOf('여유') === 0, '5일은 계약금 통과');
    late.window.close(); early.window.close();
  });

  /* 6. P0-06 역산 표시 (올림) */
  group('역산 표시', () => {
    const dom = makeDom({ cash: 0, extra: 0, deposit: 0, monthly: 100, bonus: 0, bonus2030: false, fees: 0, reserve: 0 });
    const doc = dom.window.document;
    const app = dom.window.__BJS_APP__.run();
    ok(app.extra.needed > 0, '추가 저축 필요');
    ok(txt(doc, 'cSub').indexOf('월 +') >= 0, '전체 판정 카드에 월 추가 저축액');
    ok(doc.getElementById('needMore').textContent.indexOf('올림') >= 0, '올림 검증 안내');
    dom.window.close();
  });

  /* 7. 탭·타입 전환 */
  group('탭과 타입 전환', () => {
    const dom = makeDom(null);
    const doc = dom.window.document;
    const cmpTab = doc.querySelector('#deskTabs button[data-tab="compare"], #mobTabs button[data-tab="compare"]');
    click(doc, cmpTab);
    ok(doc.getElementById('view-compare').classList.contains('active'), '비교 탭 활성화');
    const row = doc.querySelector('#cmp .trow.cmp[data-type="84A"]');
    click(doc, row);
    eq(dom.window.__BJS_APP__.state().type, '84A', '비교표 줄 클릭으로 타입 전환');
    ok(txt(doc, 'ctxType').indexOf('84A') >= 0, '결과에 84A 반영');
    dom.window.close();
  });

  /* 8. 대출 구조 경고 */
  group('대출 경고', () => {
    const dom = makeDom({ fundLoan: 9000, midLoanPct: 60, ltv: '70' });
    const doc = dom.window.document;
    const warns = doc.getElementById('warns').textContent;
    ok(warns.indexOf('주택도시기금') >= 0, '기금 융자 병용 확인 필요 경고');
    ok(warns.indexOf('총 대출') >= 0, '총 대출 비율 안내');
    ok(doc.getElementById('loanKv').textContent.indexOf('LTV 한도') >= 0, 'LTV 한도 표시');
    dom.window.close();
  });

  return { passed, failed, failures };
};
