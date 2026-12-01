/* 계산 엔진 단위 테스트 — 실행: node tests/run.js */
'use strict';
const E = require('../src/engine.js');

let passed = 0, failed = 0, current = '';
const failures = [];

function ok(cond, msg) {
  if (cond) { passed++; } else { failed++; failures.push((current ? current + ' / ' : '') + msg); }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  ok(a === b, msg + ' — 기대 ' + b + ', 실제 ' + a);
}
function near(actual, expected, tol, msg) {
  ok(Math.abs(actual - expected) <= tol, msg + ' — 기대 ' + expected + '±' + tol + ', 실제 ' + actual);
}
function group(name, fn) { current = name; fn(); current = ''; }

function st(over) {
  return E.normalizeState(Object.assign({}, E.DEF, over || {}));
}
/* 열거형 검증을 건너뛰고 계산식 자체를 시험할 때 (예: LTV 50%) */
function raw(over) {
  return Object.assign(E.defaults(), over || {});
}

module.exports = function runEngineTests() {
  /* ── P0-02 취득세 ─────────────────────────────────────────── */
  group('P0-02 취득세 세율', () => {
    eq(E.baseRatePct(60000), 1, '6억 경계 = 1%');
    near(E.baseRatePct(60001), 1 + 1 / 15000, 1e-9, '6억 초과 직후 비례');
    near(E.baseRatePct(75000), 2, 1e-9, '7.5억 = 2%');
    eq(E.baseRatePct(90000), 3, '9억 경계 = 3%');
    eq(E.baseRatePct(90001), 3, '9억 초과 = 3%');
    /* 경계 연속성 */
    near(E.baseRatePct(90000) - E.baseRatePct(89999), 0, 0.001, '9억 경계 연속');

    const t600 = E.taxBreakdown({ taxBase: 60000, ratePct: 1, firstHome: false, area: 84.81 });
    near(t600.acq, 600, 0.001, '6억 1% 취득세 600만');
    near(t600.edu, 60, 0.001, '지방교육세 10%');
    eq(t600.rural, 0, '84.81㎡ 농특세 없음');

    const t900 = E.taxBreakdown({ taxBase: 90000, ratePct: 3, firstHome: false, area: 84.81 });
    near(t900.acq, 2700, 0.001, '9억 3% 취득세 2,700만');
    near(t900.edu, 270, 0.001, '9억 지방교육세 270만');

    const t85 = E.taxBreakdown({ taxBase: 90000, ratePct: 3, firstHome: false, area: 90 });
    near(t85.rural, 540, 0.001, '85㎡ 초과 농특세 20%');

    const cut = E.taxBreakdown({ taxBase: 61033.8, ratePct: E.baseRatePct(61033.8), firstHome: true, area: 73.99 });
    near(cut.acqBefore, 61033.8 * E.baseRatePct(61033.8) / 100, 0.01, '감면 전 취득세');
    near(cut.cut, 200, 0.001, '감면 200만원 한도');
    near(cut.acq, cut.acqBefore - 200, 0.01, '감면 후 취득세');
    near(cut.edu, cut.acqBefore * 0.1, 0.01, '지방교육세는 감면 전 기준');

    const small = E.taxBreakdown({ taxBase: 15000, ratePct: 1, firstHome: true, area: 60 });
    eq(small.acq, 0, '산출세액이 200만 이하면 취득세 0');
    eq(small.edu, 0, '전액 면제 시 지방교육세도 0');
  });

  /* ── P0-01 상태 복원 ─────────────────────────────────────── */
  group('P0-01 저장값 복원', () => {
    eq(E.normalizeState({ firstHome: 'false' }).firstHome, false, "문자열 'false'는 false");
    eq(E.normalizeState({ firstHome: 'true' }).firstHome, true, "문자열 'true'는 true");
    eq(E.normalizeState({ firstHome: true }).firstHome, true, 'boolean true 유지');
    eq(E.normalizeState({ firstHome: false }).firstHome, false, 'boolean false 유지');
    eq(E.normalizeState({ bonus2030: 'false' }).bonus2030, false, 'bonus2030 문자열 false');
    eq(E.normalizeState(null).firstHome, false, 'null → 기본값');
    eq(E.normalizeState({ cash: 999999 }).cash, 30000, '숫자 범위 상한 클램프');
    eq(E.normalizeState({ cash: -50 }).cash, 0, '음수 클램프');
    eq(E.normalizeState({ cash: 'abc' }).cash, E.DEF.cash, '숫자 아님 → 기본값');
    eq(E.normalizeState({ type: 'ZZZ' }).type, E.DEF.type, '잘못된 타입 → 기본값');
    eq(E.normalizeState({ taxSel: '2.1' }).taxSel, '2', '구버전 취득세율 2.1 → 2');
    eq(E.normalizeState({ taxSel: '1.1' }).taxSel, '1', '구버전 취득세율 1.1 → 1');
    eq(E.normalizeState({ midPayMode: 'cash' }).midLoanPct, 0, '구버전 자기자금 → 중도금 대출 0%');
    eq(E.normalizeState({ midPayMode: 'loan' }).midLoanPct, 60, '구버전 집단대출 → 60%');
    eq(E.normalizeState({ depositYM: '2030-06' }).depositYM, '2030-06', '유효한 회수 시점 유지');
    eq(E.normalizeState({ depositYM: '2031-01' }).depositYM, E.DEF.depositYM, '범위 밖 회수 시점 → 기본값');

    /* localStorage 왕복 */
    const mem = (function () {
      const m = {};
      return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
    })();
    E.saveState(mem, st({ firstHome: true }));
    eq(E.loadState(mem).firstHome, true, '저장 후 복원 true');
    mem.setItem(E.LS_KEY, '{broken json');
    eq(E.loadState(mem).firstHome, false, '깨진 JSON → 기본값');

    /* 구버전 키 마이그레이션 */
    const mem2 = (function () {
      const m = { [E.LS_KEY_LEGACY]: JSON.stringify({ firstHome: 'false', cash: 7000, taxSel: '3.1', midPayMode: 'cash' }) };
      return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
    })();
    const legacy = E.loadState(mem2);
    eq(legacy.firstHome, false, '구버전 키의 문자열 false 복원');
    eq(legacy.cash, 7000, '구버전 현금 유지');
    eq(legacy.taxSel, '3', '구버전 세율 마이그레이션');
    eq(legacy.midLoanPct, 0, '구버전 자기자금 마이그레이션');
    eq(legacy.fundLoan, 9000, '구버전의 손대지 않은 기금 융자 0은 공고값 9,000만으로 승계');

    const mem3 = (function () {
      const m = { [E.LS_KEY_LEGACY]: JSON.stringify({ fundLoan: 5000 }) };
      return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
    })();
    eq(E.loadState(mem3).fundLoan, 5000, '구버전에서 직접 넣은 기금 융자는 유지');
  });

  /* ── P0-05 입금일·보증금·상여금 ───────────────────────────── */
  group('P0-05 현금 유입 날짜', () => {
    const base = { cash: 0, deposit: 0, extra: 0, monthly: 2000, bonus: 0, bonus2030: false, fees: 0, reserve: 0 };

    const base2 = Object.assign({}, base, { monthly: 1000, extra: 2000 });
    const s25 = st(Object.assign({}, base2, { salaryDay: 25 }));
    const c25 = E.compute(s25);
    const r25 = E.plan(s25, c25);
    const contract25 = r25.events.find(e => e.kind === 'contract');
    near(contract25.after, 1000 * 3 + 2000 - c25.contract, 0.01, '급여일 25일 → 3월 급여는 계약금에 미반영 (12·1·2월 3회만)');
    ok(contract25.after < 0, '급여일 25일이면 계약금 부족');

    const s5 = st(Object.assign({}, base2, { salaryDay: 5 }));
    const c5 = E.compute(s5);
    const r5 = E.plan(s5, c5);
    const contract5 = r5.events.find(e => e.kind === 'contract');
    near(contract5.after, 1000 * 4 + 2000 - c5.contract, 0.01, '급여일 5일 → 3월 급여가 계약금 전에 입금');

    /* 보증금 반환 시점 */
    const dep = st({ cash: 0, monthly: 0, extra: 0, bonus: 0, deposit: 5000, depositYM: '2028-01', fees: 0, reserve: 0 });
    const depC = E.compute(dep);
    const depR = E.plan(dep, depC);
    const beforeDep = depR.events.filter(e => e.ym < '2028-01');
    ok(beforeDep.every(e => e.kind !== 'deposit'), '보증금 회수 전에는 입금되지 않음');
    ok(beforeDep[beforeDep.length - 1].after < 0, '회수 전 잔고는 마이너스');
    const jan = depR.events.filter(e => e.ym === '2028-01' && e.kind === 'deposit')[0];
    near(jan.after, beforeDep[beforeDep.length - 1].after + 5000, 0.01, '1월 1일에 보증금 5,000만 입금');
    const dep2 = st({ cash: 0, monthly: 0, extra: 0, bonus: 0, deposit: 5000, depositYM: '2027-01', fees: 0, reserve: 0 });
    const r2 = E.plan(dep2, E.compute(dep2));
    near(r2.events.find(e => e.kind === 'contract').after, 5000 - E.compute(dep2).contract, 0.01, '계약 전 회수면 계약금에 사용 가능');

    /* 상여금 2030 상반기 토글 */
    const on = E.run(st({ bonus: 1200, bonus2030: true }));
    const off = E.run(st({ bonus: 1200, bonus2030: false }));
    eq(on.res.bonusCount, 5, '상여금 5회 (2026~2029 + 2030.06)');
    eq(off.res.bonusCount, 4, '토글 끄면 4회');
    eq(on.res.bonusCount - off.res.bonusCount, 1, '2030 상반기 상여금 1회 차이');
    const junOn = on.res.events.filter(e => e.kind === 'bonus' && e.ym === '2030-06');
    eq(junOn.length, 1, '2030.06 보너스 반영');
    eq(off.res.events.filter(e => e.kind === 'bonus' && e.ym === '2030-06').length, 0, '끄면 2030.06 보너스 없음');
  });

  /* ── P0-03 대출 구조 ─────────────────────────────────────── */
  group('P0-03 대출 한도·기금·대환', () => {
    const s60 = st({ midLoanPct: 60, ltv: '70', limit: '40000', fundLoan: 9000 });
    const c60 = E.compute(s60);
    near(c60.midLoan, c60.price * 0.6, 0.01, '중도금 대출 60%');
    near(c60.fundLoan, 9000, 0.01, '공고 기금 융자 9,000만');
    ok(c60.balLoan <= c60.ltvCap - c60.midLoan + 0.01, '잔금대출은 LTV 잔여 한도 이내');
    ok(c60.balLoan <= 40000, '잔금대출은 상품 한도 이내');
    near(c60.moveInShort, Math.max(0, c60.price * 0.3 - c60.fundLoan - c60.balLoan) + Math.max(0, c60.midLoan - c60.refinancedMid), 0.01, '입주 부족분 = 잔금 부족 + 대환 초과');

    const s0 = st({ midLoanPct: 0, fundLoan: 0 });
    const c0 = E.compute(s0);
    eq(c0.midLoan, 0, '중도금 미실행이면 중도금 대출 0');
    near(c0.midCash, (c0.price * 0.6 + c0.exp * 0.6) / 4, 0.01, '중도금 전액 자기자금');
    eq(c0.midInterest, 0, '중도금 대출 없으면 이자 0');

    const s30 = st({ midLoanPct: 30 });
    const c30 = E.compute(s30);
    near(c30.midLoan, c30.price * 0.3, 0.01, '중도금 30% 일부 실행');

    /* LTV가 중도금보다 작으면 대환 초과분이 현금 부족으로 잡힌다 */
    const lowLtv = raw({ midLoanPct: 60, ltv: '50', fundLoan: 0 });
    const cLow = E.compute(lowLtv);
    near(cLow.ltvCap, cLow.price * 0.5, 0.01, 'LTV 50% 한도');
    near(cLow.refinanceShort, cLow.midLoan - cLow.ltvCap, 0.01, '대환 초과분 계산');
    ok(cLow.moveInShort >= cLow.refinanceShort, '대환 초과분이 입주 현금 부족에 합산');
    near(cLow.moveInShort, cLow.refinanceShort + Math.max(0, cLow.price * 0.3 - cLow.balLoan), 0.01, '입주 부족분 합산 정확');

    /* 기금 융자는 잔금을 넘을 수 없다 */
    const bigFund = st({ fundLoan: 20000, midLoanPct: 0 });
    const cBig = E.compute(bigFund);
    near(cBig.fundLoan, cBig.price * 0.3, 0.01, '기금 융자는 잔금(30%)까지만');
    ok(cBig.fundCapped, '기금 요청액이 잔금을 넘으면 경고 플래그');

    /* 한도 3억 + 기금 9,000만 조합 */
    const lim = st({ limit: '30000', midLoanPct: 60, fundLoan: 9000 });
    const cLim = E.compute(lim);
    ok(cLim.balLoan <= 30000, '잔금대출은 3억 한도 이내');
    ok(cLim.midLoan + cLim.balLoan <= cLim.ltvCap + 1e-6, '은행 대출(중도금+잔금)은 LTV 한도 이내');
    ok(cLim.debt <= Math.min(cLim.ltvCap, 30000) + 1e-6, '기금 포함 총대출 상한 이내');
    near(cLim.debt, cLim.refinancedMid + cLim.fundLoan + cLim.balLoan, 0.01, '입주 후 총대출 = 대환잔액+기금+잔금');

    /* 기금 병용은 조건부 사유로 표시 */
    const v = E.run(st({ fundLoan: 9000 })).verdict;
    ok(v.reasons.some(r => r.indexOf('기금') >= 0), '기금 융자 병용 확인 필요를 사유로 표시');
  });

  /* ── P0-04 판정 일관성 ───────────────────────────────────── */
  group('P0-04 부족 판정 일관성', () => {
    /* 마지막은 플러스지만 중도금 때 부족한 사례 */
    const s = st({ cash: 2000, extra: 6000, deposit: 30000, depositYM: '2030-01', monthly: 0, bonus: 0, bonus2030: false, midLoanPct: 30, fees: 0, reserve: 0 });
    const out = E.run(s);
    ok(out.res.finalBal > 0, '마지막 잔고는 플러스');
    ok(!!out.res.firstShortage, '기간 중 최초 부족이 존재');
    eq(out.verdict.status, 'short', '전체 판정은 자금 부족');
    eq(out.stages.find(g => g.key === 'mid').status, 'short', '중도금 단계 부족');
    ok(out.stages.find(g => g.key === 'mid').short > 0, '중도금 단계 부족액 표시');
    ok(out.res.firstShortage.ym.startsWith('2028'), '최초 부족 시점은 중도금 1차');
    ok(out.res.minBal < 0, '최저 잔고는 음수');
    eq(out.res.minBal, Math.min.apply(null, out.res.events.map(e => e.after)), '최저 잔고 = 이벤트 최소값');

    /* 최초 부족 이벤트가 정말 가장 이른 음수인지 */
    const idx = out.res.events.indexOf(out.res.firstShortage);
    ok(out.res.events.slice(0, idx).every(e => e.after >= 0), '최초 부족 이전에는 음수가 없음');

    const good = E.run(st({ cash: 20000, extra: 0, monthly: 200, deposit: 0 }));
    ok(!good.res.firstShortage, '자금이 넉넉하면 부족 없음');
    ok(['ok', 'cond'].indexOf(good.verdict.status) >= 0, '부족 없으면 충족/조건부');
  });

  /* ── P0-06 역산 ──────────────────────────────────────────── */
  group('P0-06 추가 저축 역산', () => {
    const s = st({ cash: 0, extra: 0, deposit: 0, monthly: 100, bonus: 0, bonus2030: false, fees: 0, reserve: 0 });
    const c = E.compute(s);
    const ex = E.solveExtra(s, c, 100);
    ok(ex.needed > 0, '부족하면 추가 저축액 > 0');
    ok(ex.feasible, '상한 안에서 해가 존재');
    eq(ex.needed, Math.round(ex.needed), '표시 금액은 정수(올림)');
    ok(!E.plan(s, c, 100 + ex.needed).firstShortage, '역산값으로 다시 계산하면 부족 없음');
    ok(!!E.plan(s, c, 100 + ex.needed - 1).firstShortage, '1만원 모자라면 다시 부족 (올림 확인)');

    const okCase = E.solveExtra(st({ cash: 20000 }), E.compute(st({ cash: 20000 })), 150);
    eq(okCase.needed, 0, '이미 충족이면 0');

    const worst = raw({ cash: 0, extra: 0, deposit: 0, monthly: 1000, bonus: 0, bonus2030: false, fees: 2000, reserve: 5000, type: '84A', tier: 'max', ltv: '50', midLoanPct: 0 });
    const worstEx = E.solveExtra(worst, E.compute(worst), 1000);
    ok(worstEx.feasible, '최고가·최악 조건도 월 5,000만 안에서 해를 찾음');
    ok(worstEx.target <= 5000, '해는 설정 상한 이내');
    ok(!E.plan(worst, E.compute(worst), worstEx.target).firstShortage, '상한 안의 해를 다시 검증');

    /* 상한이 낮으면 ‘해 없음’으로 표시 (화면의 상한 초과 안내 경로) */
    const capEx = E.solveExtra(worst, E.compute(worst), 1000, 1500);
    eq(capEx.feasible, false, '설정 상한으로도 부족하면 해 없음');
    eq(capEx.cap, 1500, '상한값을 함께 돌려줌');
  });

  /* ── 회계·이벤트 ─────────────────────────────────────────── */
  group('현금흐름 회계', () => {
    const s = st({});
    const out = E.run(s);
    const inflow = out.res.events.filter(e => e.dir > 0).reduce((a, e) => a + e.amt, 0);
    const outflow = out.res.events.filter(e => e.dir < 0).reduce((a, e) => a + e.amt, 0);
    near(out.res.finalBal, s.cash + inflow - outflow, 0.01, '최종 잔고 = 보유 + 유입 − 유출');
    eq(out.res.monthsCount, 43, '저축 개월 수 43');
    eq(E.MONTHS.length, 43, '월 목록 43개');
    const sumNeed = out.res.events.filter(e => e.kind === 'contract').reduce((a, e) => a + e.amt, 0)
      + out.res.events.filter(e => e.kind === 'mid').reduce((a, e) => a + e.amt, 0)
      + out.res.events.filter(e => e.kind === 'movein').reduce((a, e) => a + e.amt, 0);
    near(out.c.cashNeed, sumNeed, 0.01, '총 필요 현금 = 계약+중도금+입주 합계');

    /* 같은 날 입금이 납부보다 먼저 */
    const sameDay = st({ salaryDay: 25, cash: 0, extra: 0, monthly: 500, deposit: 0, bonus: 0 });
    const r = E.plan(sameDay, E.compute(sameDay));
    const feb = r.events.filter(e => e.ym === '2028-02');
    ok(feb[0].dir === 1 && feb[0].day === 25, '2월 25일 입금이 납부보다 먼저');
    ok(feb[feb.length - 1].dir === -1, '같은 날 납부는 입금 뒤');

    /* 6회 분할은 공고에 없는 임의 배분 */
    const six = E.compute(st({ midRounds: '6' }));
    eq(six.midDates.length, 6, '6회 분할 회차');
    ok(six.midDates.indexOf('2027-09-25') >= 0, '6회 분할 일정');
  });

  /* ── 공고 데이터 대조 ────────────────────────────────────── */
  group('공고 데이터', () => {
    const err = E.compute(st({ type: '65A', tier: 'avg' })).price;
    near(err, 52855.9, 0.01, '65A 평균 분양가 (LH 528,559,000원)');
    near(E.compute(st({ type: '84A', tier: 'max' })).price, 69218, 0.01, '84A 최고가 (청약홈 69,218만)');
    near(E.TYPES['61A'].exp, 409.4, 0.01, '61A 확장비 4,094천원');
    near(E.TYPES['84A'].exp, 703.8, 0.01, '84A 확장비 7,038천원');
    eq(E.NOTICE.fundLoan, 9000, '공고 기금 융자 9,000만원');
    eq(E.NOTICE.midDates4.join(','), '2028-02-25,2028-09-25,2029-02-25,2029-09-25', '공고 중도금 납부일');
    eq(E.NOTICE.contractFrom, '2027-03-09', '계약 시작일');
    eq(E.NOTICE.amendStatus.indexOf('정정공고 없음'), 0, '2026-11-30 정정공고 없음 상태 기록');
    const hh = E.ORDER.reduce((a, k) => a + E.TYPES[k].hh, 0);
    eq(hh, 726, '타입별 세대수 합계 726');
  });

  group('V3 회계 및 상한 회귀 테스트', () => {
    for(const type of E.ORDER) for(const tier of ['min','avg','max']) for(const ltv of ['70','80']) for(const limit of ['30000','40000','none']) for(const fundLoan of [0,9000]) for(const midLoanPct of [0,30,60]){
      const s=raw({type,tier,ltv,limit,fundLoan,midLoanPct}), c=E.compute(s), r=E.plan(s,c);
      const name=[type,tier,ltv,limit,fundLoan,midLoanPct].join('/');
      ok(c.debt<=c.totalCap+1e-6 && c.refinancedMid<=c.midLoan+1e-6 &&
        Math.abs(c.debt-c.refinancedMid-c.fundLoan-c.balLoan)<1e-6 &&
        Math.abs(c.cashNeed+c.debt-c.total-c.taxTotal-c.midInterest-s.fees-s.reserve)<1e-6 &&
        r.rows.every(x=>Number.isFinite(x.balMin)) &&
        Math.abs(r.finalBal-(s.cash+r.events.reduce((a,x)=>a+x.dir*x.amt,0)))<1e-6, name+' 회계 정합성');
    }
    const s=raw({cash:20000,monthly:0,bonus:0,extra:0});
    ok(E.plan(s,E.compute(s)).rows[0].balMin>0,'양수 월 최저잔고');
    eq(E.MAX_MONTHLY,E.SCHEMA.monthly.max,'입력과 역산 상한 일치');
  });
  return { passed, failed, failures };
};
