#!/usr/bin/env node
/* 테스트 러너 — 실행: node tests/run.js
   (1) 계산 엔진 단위 테스트  (2) jsdom 화면 통합 테스트 */
'use strict';

const engine = require('./engine.test.js');
const dom = require('./dom.test.js');

function report(name, r) {
  console.log('\n' + (r.failed === 0 ? '✅' : '❌') + ' ' + name + ' — 통과 ' + r.passed + ' / 실패 ' + r.failed);
  if (r.failed) {
    r.failures.forEach(f => console.log('   · ' + f));
  }
}

const a = engine();
report('엔진 단위 테스트', a);

let b = { passed: 0, failed: 0, failures: [] };
try {
  b = dom();
  report('화면 통합 테스트 (jsdom)', b);
} catch (e) {
  console.log('\n❌ 화면 통합 테스트 실행 오류: ' + e.stack);
  b.failed = 1;
  b.failures = [String(e.message)];
}

const total = a.passed + b.passed, fail = a.failed + b.failed;
console.log('\n합계 — 통과 ' + total + ' / 실패 ' + fail);
if (fail) process.exit(1);
