/* =============================================================================
   병점복합타운 주복1블록 · 자금 전략 시뮬레이터 — 계산 엔진 (순수 함수)
   -----------------------------------------------------------------------------
   DOM·localStorage에 직접 의존하지 않습니다. index.html이 window.BJS로 사용하고,
   tests/가 module.exports로 같은 코드를 검증합니다.
   단위: 모든 금액은 '만원' (원 단위는 세금 계산 안에서만 사용)
   ============================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BJS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 3;
  var LS_KEY = 'byeongjeom-fund-sim-v3';
  var LS_KEY_LEGACY = 'byeongjeom-fund-sim-v2';

  /* ── 공고 데이터 ─────────────────────────────────────────────────────────── */
  /* 층별 공급금액 최저~최고, 발코니 확장비(기본형), 전용면적, 세대수
     출처: LH 입주자모집공고문(최종) 2026.11.26, 5~8쪽 (2026-11-30 대조) */
  var TYPES = {
    '61A': { min: 47114, avg: 49565.8, max: 50089, exp: 409.4, area: 61.98, hh: 36, floors: '2층~10~19층' },
    '63A': { min: 48520, avg: 51045.1, max: 51584, exp: 647.7, area: 63.83, hh: 54, floors: '2층~10~19층' },
    '65A': { min: 50161, avg: 52855.9, max: 53858, exp: 643.9, area: 65.99, hh: 78, floors: '2층~최상층' },
    '66A': { min: 50906, avg: 53613.6, max: 54657, exp: 643.2, area: 66.97, hh: 38, floors: '2층~최상층' },
    '71A': { min: 53488, avg: 57548.6, max: 58665, exp: 625.3, area: 71.88, hh: 119, floors: '1층~최상층' },
    '72A': { min: 54307, avg: 58394.4, max: 59562, exp: 640.4, area: 72.98, hh: 120, floors: '1층~최상층' },
    '72B': { min: 54307, avg: 58394.4, max: 59562, exp: 513.0, area: 72.98, hh: 120, floors: '1층~최상층' },
    '73A': { min: 55059, avg: 59238.6, max: 60388, exp: 645.8, area: 73.99, hh: 119, floors: '1층~최상층' },
    '84A': { min: 63110, avg: 67731.2, max: 69218, exp: 703.8, area: 84.81, hh: 42, floors: '1층~최상층' }
  };
  var ORDER = ['61A', '63A', '65A', '66A', '71A', '72A', '72B', '73A', '84A'];
  var TIER_LABEL = { min: '최저가', avg: '평균가', max: '최고가' };

  var NOTICE = {
    name: '병점복합타운 주복1블록 공공분양주택 입주자모집공고',
    no: '2026000611',
    noticeDate: '2026-11-26',
    checkedAt: '2026-11-30',
    status: '공고중',
    /* 2026-11-30 확인: LH 공고 목록·상세 모두 상태 '공고중', 정정공고 표시 없음.
       공고문 파일명은 '(최종)'이며, 공고내용에 780세대 중 726세대 공공분양 ·
       54호실 오피스텔(12월 말 별도 공고) 문구가 포함되어 있습니다. */
    amendStatus: '정정공고 없음 (공고상태: 공고중)',
    contractFrom: '2027-03-09',
    contractTo: '2027-03-12',
    contractDay: 9,
    midDates4: ['2028-02-25', '2028-09-25', '2029-02-25', '2029-09-25'],
    midDates6: ['2027-09-25', '2028-03-25', '2028-09-25', '2029-03-25', '2029-09-25', '2030-03-25'],
    moveInDate: '2030-06-25',
    fundLoan: 9000,          /* 공고 융자금(주택도시기금) — 전 타입 공통 9,000만원 */
    midLoanNote: '공고 1쪽은 중도금 집단대출 협약을 "추진 계획" 단계로 안내합니다. 실제 조건·금리·한도는 협약 체결 후 안내 예정이며, 정부 정책·금융기관 규제로 알선이 제한될 수 있습니다.',
    moveInMonth: '2030-06',
    sourceUrl: 'https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000061217&uppAisTpCd=05',
    sourcePdf: 'https://apply.lh.or.kr/lhapply/lhFile.do?fileid=69618419',
    sourceNote: 'LH청약플러스 공고 상세 · 공고문(최종) PDF 5~8쪽(공급금액·확장비·납부일정), 16쪽(입주금 납부 안내)'
  };

  var POLICY = {
    taxAsOf: '2026 현행 기준 (지방세법 시행 2026-07-01 · 지방세특례제한법 시행 2026-06-02)',
    taxNote: '2030년 입주 시점 세율·감면은 달라질 수 있습니다. 실제 신고 전 관할 지자체·세무 상담으로 확인하세요.',
    firstHomeLimit: 200,   /* 만원 */
    eduRate: 0.10,         /* 지방교육세 = 취득세액의 10% */
    ruralRate: 0.20,       /* 농특세 = 취득세액의 20% (전용 85㎡ 초과) */
    rateFormula: '6억 이하 1% · 6억 초과~9억 이하 1%+(취득가액-6억)/3억×2% · 9억 초과 3%'
  };

  var START = { y: 2026, m: 12 };
  var END = { y: 2030, m: 6 };
  var MAX_MONTHLY = 5000;     /* 월 저축 설정 상한(만원) — 역산 상한 */
  var EPS = 1e-6;

  /* ── 입력 스키마 ─────────────────────────────────────────────────────────── */
  var SCHEMA = {
    type: { t: 'enum', v: ORDER },
    tier: { t: 'enum', v: ['min', 'avg', 'max'] },
    cash: { t: 'num', min: 0, max: 30000, step: 100 },
    deposit: { t: 'num', min: 0, max: 30000, step: 100 },
    depositYM: { t: 'month' },
    extra: { t: 'num', min: 0, max: 10000, step: 100 },
    monthly: { t: 'num', min: 0, max: 5000, step: 1 },
    salaryDay: { t: 'num', min: 1, max: 28, step: 1 },
    bonus: { t: 'num', min: 0, max: 5000, step: 100 },
    bonus2030: { t: 'bool' },
    taxSel: { t: 'enum', v: ['auto', '1', '2', '3'], map: { '1.1': '1', '2.1': '2', '3.1': '3' } },
    firstHome: { t: 'bool' },
    fees: { t: 'num', min: 0, max: 2000, step: 10 },
    reserve: { t: 'num', min: 0, max: 5000, step: 100 },
    midLoanPct: { t: 'num', min: 0, max: 60, step: 5 },
    midRounds: { t: 'enum', v: ['4', '6'] },
    midRate: { t: 'num', min: 0, max: 8, step: 0.1 },
    ltv: { t: 'enum', v: ['70', '80'] },
    limit: { t: 'enum', v: ['40000', '30000', 'none'] },
    term: { t: 'enum', v: ['20', '30', '40'] },
    rep: { t: 'enum', v: ['eq', 'pp'] },
    rate: { t: 'num', min: 0, max: 8, step: 0.1 },
    fundLoan: { t: 'num', min: 0, max: 20000, step: 100 }
  };

  var DEF = {
    type: '65A', tier: 'avg',
    cash: 5000, deposit: 0, depositYM: '2027-02', extra: 2000,
    monthly: 150, salaryDay: 25, bonus: 1200, bonus2030: true,
    taxSel: 'auto', firstHome: false,
    fees: 200, reserve: 1200,
    midLoanPct: 60, midRounds: '4', midRate: 4.5,
    ltv: '70', limit: '40000', term: '30', rep: 'eq', rate: 3.5,
    fundLoan: NOTICE.fundLoan
  };

  /* 숫자 입력 UI 목록 (섹션별) */
  var FIELDS = [
    { id: 'cash', sec: 'funds', label: '지금 바로 쓸 수 있는 현금', hint: '예·적금처럼 오늘 인출 가능한 돈. 전세보증금은 아래에 따로 넣으세요.' },
    { id: 'deposit', sec: 'funds', label: '전세보증금 회수 예정액', hint: '돌려받을 보증금. 아래 회수 시점 전에는 쓸 수 없는 돈으로 계산합니다.' },
    { id: 'extra', sec: 'funds', label: '2027.03까지 추가 조달', hint: '상여금·지원금 등 계약 전에 확보 가능한 돈 (2027.03.01 입금 가정)' },
    { id: 'monthly', sec: 'funds', label: '두 분 합산 월 저축액', hint: '매달 적립할 수 있는 금액 (아래 급여일에 입금)' },
    { id: 'bonus', sec: 'funds', label: '연간 보너스·추가 적립', hint: '매년 12월 급여일에 1회 반영 (2030년은 아래 토글)' },
    { id: 'fees', sec: 'tax', label: '등기·법무사·인지세 등', hint: '부대비용' },
    { id: 'reserve', sec: 'tax', label: '인테리어·가전·이사 예비비', hint: '입주 때 쓸 돈' },
    { id: 'midLoanPct', sec: 'mid', label: '중도금 집단대출 실행 비율', hint: '분양가의 60%가 중도금. 전체 분양가 기준 대출 비율(0~60%). 나머지는 현금으로 냅니다.', unit: '%' },
    { id: 'midRate', sec: 'mid', label: '중도금 대출 금리', hint: '이자후불제, 연 %', unit: '%' },
    { id: 'rate', sec: 'loan', label: '잔금 대출 금리', hint: '연 % (입주 후 상환에 적용)', unit: '%' },
    { id: 'fundLoan', sec: 'loan', label: '주택도시기금 융자', hint: '공고상 전 타입 공통 9,000만원. 0으로 두면 미적용.' }
  ];

  var SELECTS = [
    { id: 'depositYM', sec: 'funds', label: '전세보증금 회수 시점', hint: '선택한 달 1일에 입금되는 것으로 계산합니다(즉시 가용 현금과 분리).' },
    { id: 'salaryDay', sec: 'funds', label: '급여일 · 저축 입금일', hint: '이 날에 월 저축이 들어옵니다. 계약일(2027.03.09)보다 늦으면 3월 저축은 계약금에 쓰지 못합니다.' }
  ];

  /* ── 유틸 ───────────────────────────────────────────────────────────────── */
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function wonText(v) { return Math.round(v).toLocaleString('ko-KR') + '만원'; }
  function keyOf(y, m) { return y + '-' + (m < 10 ? '0' + m : '' + m); }
  function ymParts(ym) { var p = String(ym).split('-'); return { y: +p[0], m: +p[1] }; }
  function monthIndex(ym) { var p = ymParts(ym); return p.y * 12 + (p.m - 1); }
  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

  function monthList() {
    var out = [], y = START.y, m = START.m;
    while (y < END.y || (y === END.y && m <= END.m)) {
      out.push(keyOf(y, m));
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  var MONTHS = monthList();

  function validMonth(v) { return MONTHS.indexOf(String(v)) >= 0; }

  /* ── 상태 정규화(저장값 복원) ─────────────────────────────────────────────── */
  function defaults() {
    var s = {};
    for (var k in DEF) s[k] = DEF[k];
    return s;
  }

  /* raw(JSON.parse 결과) → 안전한 상태. 문자열 'false'가 truthy가 되지 않게 한다. */
  function normalizeState(raw) {
    var s = defaults(), key, spec, v;
    if (!raw || typeof raw !== 'object') return s;

    for (key in SCHEMA) {
      if (!Object.prototype.hasOwnProperty.call(SCHEMA, key)) continue;
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      spec = SCHEMA[key];
      v = raw[key];

      if (spec.t === 'bool') {
        s[key] = (v === true || v === 'true' || v === 1 || v === '1');
      } else if (spec.t === 'num') {
        var n = Number(v);
        if (!isFinite(n)) { s[key] = DEF[key]; continue; }
        n = clamp(n, spec.min, spec.max);
        s[key] = spec.step >= 1 ? Math.round(n) : Math.round(n * 10) / 10;
      } else if (spec.t === 'enum') {
        var str = String(v);
        if (spec.map && spec.map[str]) str = spec.map[str];
        s[key] = spec.v.indexOf(str) >= 0 ? str : DEF[key];
      } else if (spec.t === 'month') {
        s[key] = validMonth(v) ? String(v) : DEF[key];
      }
    }

    /* 구버전(v2) 마이그레이션: midPayMode('loan'|'cash') → midLoanPct */
    if (!Object.prototype.hasOwnProperty.call(raw, 'midLoanPct') &&
        Object.prototype.hasOwnProperty.call(raw, 'midPayMode')) {
      s.midLoanPct = String(raw.midPayMode) === 'cash' ? 0 : 60;
    }
    /* 구버전: 취득세율 총부담 표기(1.1/2.1/3.1) → 본세율 */
    if (raw.taxSel !== undefined) {
      var ts = String(raw.taxSel);
      if (ts === '1.1') s.taxSel = '1';
      else if (ts === '2.1') s.taxSel = '2';
      else if (ts === '3.1') s.taxSel = '3';
    }
    return s;
  }

  function loadState(store) {
    var s = defaults();
    if (!store || typeof store.getItem !== 'function') return s;
    try {
      var raw = store.getItem(LS_KEY);
      if (raw) return normalizeState(JSON.parse(raw));

      var legacyRaw = store.getItem(LS_KEY_LEGACY);
      if (!legacyRaw) return s;
      var legacy = JSON.parse(legacyRaw);
      var migrated = normalizeState(legacy);
      /* 구버전에서는 기금 융자의 기본값이 0(선택 사항)이었습니다.
         공고문에서 전 타입 9,000만 원으로 확인되어, 손대지 않은 0은 공고값으로 승계합니다. */
      if (!legacy || legacy.fundLoan === undefined || num(legacy.fundLoan) === 0) {
        migrated.fundLoan = DEF.fundLoan;
      }
      return migrated;
    } catch (e) {
      return s;
    }
  }

  function saveState(store, s) {
    try {
      if (store && typeof store.setItem === 'function') store.setItem(LS_KEY, JSON.stringify(s));
    } catch (e) { /* 저장 실패는 계산에 영향 없음 */ }
  }

  /* ── 취득세 ──────────────────────────────────────────────────────────────
     지방세법 제11조 제1항 제8호(주택 유상취득) 표준세율
       6억 이하 1% / 6억 초과~9억 이하 1% + (취득가액-6억)/3억 × 2% / 9억 초과 3%
     지방교육세 = 취득세액 × 10% (지방세법 제151조 제1항 제1호)
     농어촌특별세 = 취득세액 × 20% (전용 85㎡ 초과만)
     생애최초 감면 = min(취득세액, 200만원) — 취득세에서 공제,
       지방교육세는 감면 전 취득세액 기준(감면 범위는 지자체 확인 필요) */
  function baseRatePct(taxBaseMan) {
    if (taxBaseMan <= 60000) return 1;
    if (taxBaseMan <= 90000) return taxBaseMan / 15000 - 3;
    return 3;
  }

  function taxBreakdown(o) {
    var taxBase = num(o.taxBase);
    var rate = num(o.ratePct);
    var area = num(o.area);
    var baseWon = Math.round(taxBase * 10000);
    var acqWon = Math.floor(baseWon * rate / 100 + 1e-7);
    var eduWon = Math.floor(acqWon * POLICY.eduRate + 1e-7);
    var ruralWon = area > 85 ? Math.floor(acqWon * POLICY.ruralRate + 1e-7) : 0;
    var cutWon = 0, acqAfter = acqWon, eduAfter = eduWon;

    if (o.firstHome) {
      var limitWon = POLICY.firstHomeLimit * 10000;
      if (acqWon <= limitWon) {          /* 전액 면제 → 지방교육세도 함께 면제 */
        cutWon = acqWon; acqAfter = 0; eduAfter = 0;
      } else {                            /* 한도만큼 공제 → 지방교육세는 감면 전 기준 */
        cutWon = limitWon; acqAfter = acqWon - cutWon;
      }
    }
    return {
      base: taxBase, rate: rate,
      acqBefore: acqWon / 10000,
      acq: acqAfter / 10000,
      edu: eduAfter / 10000,
      rural: ruralWon / 10000,
      cut: cutWon / 10000,
      total: (acqAfter + eduAfter + ruralWon) / 10000
    };
  }

  function effectiveRate(s) {
    var t = TYPES[s.type], price = priceOf(s);
    var taxBase = price + t.exp;
    var auto = baseRatePct(taxBase);
    return s.taxSel === 'auto' ? auto : num(s.taxSel);
  }

  function priceOf(s) {
    var t = TYPES[s.type] || TYPES[DEF.type];
    return s.tier === 'min' ? t.min : (s.tier === 'max' ? t.max : t.avg);
  }

  /* ── 대출 ────────────────────────────────────────────────────────────────
     중도금 집단대출: 분양가 60%까지, 입력 비율만큼 실행
     입주 시: 잔금(30%)은 기금융자 → 잔금대출(주담대) 순서로 충당,
       잔금대출은 LTV 한도 안에서 '중도금 대환 + 잔금'을 함께 떠안는다.
       LTV 한도가 중도금보다 작으면 그 차액은 현금 상환.
     기금 융자는 정책자금(별도) — 병용·승계는 확인 필요 항목으로 표시. */
  function loanPlan(s, price) {
    var ltvPct = num(s.ltv);
    var limit = s.limit === 'none' ? Infinity : num(s.limit);
    var ltvCap = price * ltvPct / 100;

    var midTarget = price * 0.60;                       /* 공고 중도금 총액 */
    var midRequested = price * clamp(num(s.midLoanPct), 0, 60) / 100;
    var midLoan = Math.min(midRequested, midTarget);
    var midCapped = midLoan < midRequested - EPS;       /* LTV·한도로 실행이 줄었는지 */

    var moveInNeed = price * 0.30 + midLoan;            /* 잔금 + 중도금 대환 */
    var fundApplied = Math.min(Math.max(0, num(s.fundLoan)), price * 0.30);

    /* Conservative planning assumption: total secured debt including fund loan. */
    var totalCap = Math.min(ltvCap, limit);
    fundApplied = Math.min(fundApplied, totalCap);
    var bankRoom = Math.max(0, totalCap - fundApplied);
    var refinancedMid = Math.min(midLoan, bankRoom);
    var balRoomByNeed = Math.max(0, price * 0.30 - fundApplied);
    var balLoan = Math.min(Math.max(0, bankRoom - refinancedMid), balRoomByNeed);
    var refinanceShort = Math.max(0, midLoan - refinancedMid);
    var balanceShort = Math.max(0, price * 0.30 - fundApplied - balLoan);
    var moveInShort = refinanceShort + balanceShort;
    var debt = refinancedMid + fundApplied + balLoan;
    return {
      ltvPct: ltvPct, limit: limit, ltvCap: ltvCap,
      totalCap: totalCap, refinancedMid: refinancedMid,
      midTarget: midTarget, midLoan: midLoan, midRequested: midRequested, midCapped: midCapped,
      fundRequested: Math.max(0, num(s.fundLoan)), fundApplied: fundApplied,
      fundCapped: Math.max(0, num(s.fundLoan)) > fundApplied + EPS,
      balLoan: balLoan, moveInNeed: moveInNeed,
      refinanceShort: refinanceShort, balanceShort: balanceShort,
      moveInShort: moveInShort, debt: debt,
      debtRatio: price > 0 ? debt / price * 100 : 0
    };
  }

  function repayment(debt, annual, years, method) {
    if (!(debt > 0)) return { first: 0, last: 0, totalInterest: 0, monthly: 0, n: 0 };
    var r = annual / 100 / 12, n = Math.round(years * 12);
    if (method === 'pp') {
      var principal = debt / n;
      var totalInterest = r * debt * (n + 1) / 2;
      return { first: principal + debt * r, last: principal + principal * r, totalInterest: totalInterest, monthly: principal + totalInterest / n, n: n };
    }
    var m = r === 0 ? debt / n : debt * r / (1 - Math.pow(1 + r, -n));
    return { first: m, last: m, totalInterest: m * n - debt, monthly: m, n: n };
  }

  /* ── 계산 ───────────────────────────────────────────────────────────────── */
  function compute(s) {
    var t = TYPES[s.type] || TYPES[DEF.type];
    var price = priceOf(s);
    var exp = t.exp;
    var total = price + exp;

    var rounds = s.midRounds === '6' ? 6 : 4;
    var midDates = (rounds === 6 ? NOTICE.midDates6 : NOTICE.midDates4).slice();

    var loan = loanPlan(s, price);

    var midSelf = price * 0.60 - loan.midLoan;          /* 중도금 중 현금 부담(분양가분) */
    var midCash = (midSelf + exp * 0.60) / rounds;       /* 회차당 현금 (확장비 60% 포함) */

    /* 중도금 이자: 회차 실행일 ~ 입주일 단리 */
    var tranche = loan.midLoan / rounds;
    var midInterest = 0;
    var moveInIdx = monthIndex('2030-06');
    for (var i = 0; i < midDates.length; i++) {
      var d = ymParts(midDates[i]);
      var months = moveInIdx - (d.y * 12 + (d.m - 1));
      if (months > 0) midInterest += tranche * num(s.midRate) / 100 * months / 12;
    }

    /* 취득세 */
    var taxBase = price + exp;
    var rate = s.taxSel === 'auto' ? baseRatePct(taxBase) : num(s.taxSel);
    var tax = taxBreakdown({ taxBase: taxBase, ratePct: rate, firstHome: !!s.firstHome, area: t.area });

    var contract = total * 0.10;
    var moveInPay = loan.moveInShort + exp * 0.30;       /* 잔금·대환 부족분 + 확장비 30% */
    var moveInAll = moveInPay + tax.total + num(s.fees) + midInterest + num(s.reserve);
    var cashNeed = contract + midCash * rounds + moveInAll;

    var pay = repayment(loan.debt, num(s.rate), num(s.term), s.rep);

    return {
      t: t, price: price, exp: exp, total: total,
      rounds: rounds, midDates: midDates,
      totalCap: loan.totalCap, refinancedMid: loan.refinancedMid,
      midLoan: loan.midLoan, midRequested: loan.midRequested, midCapped: loan.midCapped,
      midSelf: midSelf, midCash: midCash, midInterest: midInterest,
      fundLoan: loan.fundApplied, fundRequested: loan.fundRequested, fundCapped: loan.fundCapped,
      balLoan: loan.balLoan, ltvCap: loan.ltvCap, ltvPct: loan.ltvPct, limit: loan.limit,
      moveInNeed: loan.moveInNeed, refinanceShort: loan.refinanceShort, balanceShort: loan.balanceShort,
      moveInShort: loan.moveInShort, debt: loan.debt, debtRatio: loan.debtRatio,
      contract: contract,
      taxBase: taxBase, taxRate: rate, tax: tax, taxTotal: tax.total,
      moveInPay: moveInPay, moveInAll: moveInAll, cashNeed: cashNeed,
      pay: pay
    };
  }

  /* ── 현금흐름 ────────────────────────────────────────────────────────────
     모든 입금·납부를 '날짜' 단위 이벤트로 만들고, 같은 날은 입금을 먼저 처리한다. */
  function buildEvents(s, c, monthlyOverride) {
    var monthly = monthlyOverride === undefined ? num(s.monthly) : num(monthlyOverride);
    var day = clamp(Math.round(num(s.salaryDay)) || 25, 1, 28);
    var ev = [];
    var i;

    /* 월 저축 (2026.12 ~ 2030.06) */
    for (i = 0; i < MONTHS.length; i++) {
      ev.push({ ym: MONTHS[i], day: day, dir: 1, amt: monthly, kind: 'save', label: '월 저축' });
    }

    /* 연간 보너스: 매년 12월 + (선택) 2030.06 */
    var years = [2026, 2027, 2028, 2029];
    for (i = 0; i < years.length; i++) {
      if (num(s.bonus) > 0) ev.push({ ym: keyOf(years[i], 12), day: day, dir: 1, amt: num(s.bonus), kind: 'bonus', label: years[i] + '년 보너스' });
    }
    if (s.bonus2030 && num(s.bonus) > 0) {
      ev.push({ ym: '2030-06', day: day, dir: 1, amt: num(s.bonus), kind: 'bonus', label: '2030년 상반기 보너스' });
    }

    /* 전세보증금 회수 */
    if (num(s.deposit) > 0) {
      ev.push({ ym: s.depositYM, day: 1, dir: 1, amt: num(s.deposit), kind: 'deposit', label: '전세보증금 회수' });
    }

    /* 계약 전 추가 조달 (계약일 이전 입금 가정) */
    if (num(s.extra) > 0) {
      ev.push({ ym: '2027-03', day: 1, dir: 1, amt: num(s.extra), kind: 'extra', label: '계약 전 추가 조달' });
    }

    /* 계약금 (2027.03.09) */
    ev.push({ ym: '2027-03', day: NOTICE.contractDay, dir: -1, amt: c.contract, kind: 'contract', label: '계약금·확장비 10%' });

    /* 중도금 회차 */
    for (i = 0; i < c.midDates.length; i++) {
      var md = ymParts(c.midDates[i]);
      ev.push({
        ym: keyOf(md.y, md.m), day: c.midDates[i].slice(8) * 1, dir: -1, amt: c.midCash, kind: 'mid',
        label: '중도금 ' + (i + 1) + '차 ' + (c.rounds === 4 ? '15%' : '(6회 분할 10%)') + (c.midLoan > 0 ? ' 중 현금' : '')
      });
    }

    /* 입주 (2030.06.25 가정) */
    var mi = ymParts(NOTICE.moveInDate);
    ev.push({ ym: keyOf(mi.y, mi.m), day: NOTICE.moveInDate.slice(8) * 1, dir: -1, amt: c.moveInAll, kind: 'movein', label: '잔금·취득세·부대비용' });

    /* 정렬: 월 → 일 → 입금(dir 1) 먼저 */
    ev.sort(function (a, b) {
      if (a.ym !== b.ym) return a.ym < b.ym ? -1 : 1;
      if (a.day !== b.day) return a.day - b.day;
      return b.dir - a.dir;
    });
    return ev;
  }

  function plan(s, c, monthlyOverride) {
    var events = buildEvents(s, c, monthlyOverride);
    var bal = num(s.cash);
    var i, e;
    var minBal = bal, minEvent = null, firstShortage = null;

    for (i = 0; i < events.length; i++) {
      e = events[i];
      e.before = bal;
      bal = bal + e.dir * e.amt;
      e.after = bal;
      if (bal < minBal) { minBal = bal; minEvent = e; }
      if (!firstShortage && bal < -EPS) firstShortage = e;
    }

    /* 월별 집계 */
    var byMonth = {}, rows = [], m, j;
    for (i = 0; i < MONTHS.length; i++) byMonth[MONTHS[i]] = { key: MONTHS[i], inflow: 0, outflow: 0, events: [], balEnd: 0, balMin: Infinity, shortage: false };
    for (i = 0; i < events.length; i++) {
      e = events[i];
      m = byMonth[e.ym];
      if (!m) continue;
      if (e.dir > 0) m.inflow += e.amt; else m.outflow += e.amt;
      m.events.push(e);
      if (e.after < m.balMin) m.balMin = e.after;
      m.balEnd = e.after;
    }
    var running = num(s.cash);
    for (i = 0; i < MONTHS.length; i++) {
      m = byMonth[MONTHS[i]];
      if (m.events.length === 0) m.balMin = m.balEnd = running;
      else m.balMin = Math.min(m.balMin, m.events[0].before);
      m.balEnd = m.events.length ? m.events[m.events.length - 1].after : running;
      running = m.balEnd;
      m.shortage = m.balMin < -EPS;
      m.ev = m.outflow > 0;
      rows.push(m);
    }

    /* 적립 누계 */
    var savedCum = 0;
    for (i = 0; i < rows.length; i++) {
      var k, evs = rows[i].events;
      for (k = 0; k < evs.length; k++) if (evs[k].kind === 'save' || evs[k].kind === 'bonus') savedCum += evs[k].amt;
      rows[i].saved = savedCum;
    }

    var bonusCount = 0, saveCount = 0;
    for (i = 0; i < events.length; i++) {
      if (events[i].kind === 'bonus') bonusCount++;
      if (events[i].kind === 'save') saveCount++;
    }

    return {
      events: events, rows: rows,
      startBal: num(s.cash),
      finalBal: bal,
      minBal: minBal, minEvent: minEvent,
      firstShortage: firstShortage,
      monthsCount: saveCount, bonusCount: bonusCount
    };
  }

  /* 단계별 판정: 계약금 / 중도금 / 잔금 */
  function stages(s, c, res) {
    var groups = [
      { key: 'contract', label: '계약금 (2027.03)' },
      { key: 'mid', label: '중도금 ' + c.rounds + '회' },
      { key: 'movein', label: '잔금·입주 (' + NOTICE.moveInMonth.replace('-', '.') + ')' }
    ];
    return groups.map(function (g) {
      var list = res.events.filter(function (e) { return e.kind === g.key; });
      var minBal = Infinity, required = 0, bad = null;
      list.forEach(function (e) {
        required += e.amt;
        if (e.after < minBal) minBal = e.after;
        if (e.after < -EPS && !bad) bad = e;
      });
      if (!list.length) minBal = res.finalBal;
      return {
        key: g.key, label: g.label, required: required,
        minBal: minBal, short: bad ? -bad.after : 0,
        status: bad ? 'short' : 'ok',
        date: bad ? bad.ym + '.' + (bad.day < 10 ? '0' + bad.day : bad.day) : null
      };
    });
  }

  /* ── 역산: 필요한 월 추가 저축 ───────────────────────────────────────────── */
  function solveExtra(s, c, baseMonthly, capMonthly) {
    var base = baseMonthly === undefined ? num(s.monthly) : num(baseMonthly);
    var cap = capMonthly === undefined ? MAX_MONTHLY : num(capMonthly);
    if (!plan(s, c, base).firstShortage) return { needed: 0, feasible: true, target: base, base: base, cap: cap };

    var hiExtra = cap - base;
    if (hiExtra <= 0) return { needed: 0, feasible: false, cap: cap, base: base };
    if (plan(s, c, base + hiExtra).firstShortage) {
      return { needed: 0, feasible: false, cap: cap, base: base };
    }

    var lo = 0, hi = hiExtra, i, mid;
    for (i = 0; i < 60; i++) {
      mid = (lo + hi) / 2;
      if (plan(s, c, base + mid).firstShortage) lo = mid; else hi = mid;
    }
    var need = Math.ceil(hi - 1e-9);
    var guard = 0;
    while (need <= hiExtra + 1 && plan(s, c, base + need).firstShortage && guard++ < 2) need += 1;
    if (need > Math.ceil(hiExtra)) return { needed: 0, feasible: false, cap: cap, base: base };
    return { needed: need, feasible: true, target: base + need, base: base, cap: cap };
  }

  /* ── 전체 판정 ───────────────────────────────────────────────────────────── */
  function verdict(s, c, res, extra) {
    var reasons = [];
    if (c.midLoan > 0) reasons.push('중도금 집단대출 ' + wonText(c.midLoan) + ' 실행 가정');
    if (c.fundLoan > 0) reasons.push('주택도시기금 융자 ' + wonText(c.fundLoan) + ' 병용·승계 확인 필요');
    if (c.balLoan > 0) reasons.push('입주 잔금대출 ' + wonText(c.balLoan) + ' 승인 가정');
    if (s.firstHome) reasons.push('생애최초 감면이 입주 시 적용된다는 가정');
    if (num(s.extra) > 0) reasons.push('계약 전 추가 조달 ' + wonText(num(s.extra)) + ' 확보 가정');
    if (res.firstShortage) {
      return {
        status: 'short', label: '자금 부족',
        reasons: ['최초 부족 ' + res.firstShortage.ym + ' (' + res.firstShortage.label + ')'].concat(reasons),
        firstShortage: res.firstShortage,
        minBal: res.minBal
      };
    }
    if (reasons.length) return { status: 'cond', label: '조건부 충족', reasons: reasons, minBal: res.minBal };
    return { status: 'ok', label: '자금 충족(가정상)', reasons: ['대출 없이 자체 자금으로 충당'], minBal: res.minBal };
  }

  function run(s, monthlyOverride) {
    var c = compute(s);
    var res = plan(s, c, monthlyOverride);
    var extra = solveExtra(s, c, monthlyOverride === undefined ? s.monthly : monthlyOverride);
    var v = verdict(s, c, res, extra);
    return { c: c, res: res, extra: extra, verdict: v, stages: stages(s, c, res) };
  }

  return {
    VERSION: VERSION, LS_KEY: LS_KEY, LS_KEY_LEGACY: LS_KEY_LEGACY,
    TYPES: TYPES, ORDER: ORDER, TIER_LABEL: TIER_LABEL,
    NOTICE: NOTICE, POLICY: POLICY, MONTHS: MONTHS, MAX_MONTHLY: MAX_MONTHLY,
    SCHEMA: SCHEMA, DEF: DEF, FIELDS: FIELDS, SELECTS: SELECTS,
    defaults: defaults, normalizeState: normalizeState, loadState: loadState, saveState: saveState,
    priceOf: priceOf, baseRatePct: baseRatePct, taxBreakdown: taxBreakdown, effectiveRate: effectiveRate,
    loanPlan: loanPlan, repayment: repayment, compute: compute,
    buildEvents: buildEvents, plan: plan, stages: stages, solveExtra: solveExtra, verdict: verdict, run: run,
    keyOf: keyOf, monthIndex: monthIndex, daysInMonth: daysInMonth, num: num, clamp: clamp
  };
});
