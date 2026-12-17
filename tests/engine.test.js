'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs');
const E = require('../web/engine');
const sample = fs.readFileSync('samples/fixtures.csv', 'utf8');
const csv = (rows) => [E.fields.join(','), ...rows].join('\n');
const historical = Array.from({ length: 10 }, (_, i) =>
  [
    '2025-01-' + String(i + 1).padStart(2, '0'),
    '12:00',
    '甲',
    '001',
    'A',
    'B',
    1.9,
    3.0,
    3.7,
    -1,
    3,
    4,
    1.8,
    2,
    1,
  ].join(','),
);
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
test('市场归一化、赛果概率与让球符号', () => {
  const base = E.market([2, 4, 4]);
  assert.deepEqual(base, [0.5, 0.25, 0.25]);
  const p = E.distribution([1.2, 1.2], 0);
  approx(p[0], p[2]);
  const down = E.distribution([1.2, 1.2], -1);
  approx(p[0], down[0] + down[1]);
  for (const n of [-9, -2, 0, 1, 9])
    approx(
      E.distribution([5, 0.15], n).reduce((a, b) => a + b),
      1,
    );
  assert.equal(E.result(2 - 1 - 1), 1);
  assert.equal(E.result(1 - 2 + 2), 0);
});
test('模拟部分开售，混合组合不重复、不同场、不跨日', () => {
  const { rows } = E.run(sample);
  const p = E.pairs(rows);
  assert.equal(p.length, 117);
  assert.equal(E.pairs(rows, 'normal').length, 9);
  assert.equal(E.pairs(rows, 'hand').length, 54);
  assert.equal(E.pairs(rows, 'all', 'model').length, 0);
  assert.ok(p.every((x, i) => x.left.r !== x.right.r && (!i || x.prob <= p[i - 1].prob)));
  assert.equal(p[0].hit, null);
  assert.equal(E.pairs(E.run(csv(historical)).rows).length, 0);
});
test('错误赔率、重复赛事、错误日期、部分赛果被拒绝', () => {
  for (const bad of [
    sample.replace('2.10', '0'),
    sample.replace('2.10', ''),
    sample.replace('001', '002'),
    sample.replace('06-01', '02-31'),
    sample.replace('1.62,,', '1.62,0,'),
    sample.replace('-2', '0'),
  ]) {
    assert.throws(() => E.run(bad), /第/);
  }
  assert.equal(E.run(sample.replace('青松队', '"Be, ""Star"""')).rows[0].home, 'Be, "Star"');
});
test('按日滚动，交换当天或未来赛果不会改变当天概率', () => {
  const row = historical[7].replace('001', '002').replace('A,B', 'B,A');
  const inputs = [...historical, row];
  const changed = inputs.map((s) =>
    s.startsWith('2025-01-08') || s.startsWith('2025-01-10') ? s.replace(',2,1', ',0,7') : s,
  );
  const a = E.run(csv(inputs)),
    b = E.run(csv(changed));
  assert.equal(a.rows[4].info.rates, undefined);
  assert.ok(a.rows[5].info.rates);
  assert.deepEqual(
    a.days.get('2025-01-08').map((r) => r.info),
    b.days.get('2025-01-08').map((r) => r.info),
  );
  assert.notDeepEqual(a.days.get('2025-01-09')[0].info, b.days.get('2025-01-09')[0].info);
});
test('让球回测按让球后比分结算，两场组合只评估完整日期', () => {
  const extra = historical.map((s) => s.replace('001', '002').replace('A,B', 'C,D'));
  const { rows } = E.run(csv([...historical, ...extra]));
  const b = E.backtest(rows, 'hand');
  assert.equal(b.items.length, 10);
  assert.ok(b.items.every((x) => x.actual === 1));
  assert.equal(b.model.n, 5);
  assert.equal(b.base.roi, -1);
  const partial = E.run(csv([...historical, ...extra.slice(0, -1), extra.at(-1).replace(/2,1$/, ',')]));
  assert.equal(E.backtest(partial.rows).model.n, 4);
});
test('无赔率的完赛记录可用于训练，不计入可比样本', () => {
  const rows = historical.map((x, i) => (i < 9 ? x.replace('1.9,3,3.7,-1,3,4,1.8', ',,,,,,') : x));
  assert.equal(E.backtest(E.run(csv(rows)).rows).items.length, 1);
});
test('英超全样本基准回归', { skip: !fs.existsSync('data/history.csv') }, () => {
  const { rows } = E.run(fs.readFileSync('data/history.csv', 'utf8'));
  assert.equal(rows.length, 2660);
  const { model, base } = E.backtest(rows);
  assert.ok(model.n > 0 && model.n === base.n);
  assert.ok(model.single.n > 0 && model.single.n === base.single.n);
  for (const {single} of [model, base]) {
    assert.ok(single.loss > 0 && Number.isFinite(single.loss));
    assert.ok(single.brier >= 0 && single.brier <= 2);
    assert.equal(single.bins.reduce((total, bin) => total + bin.n, 0), single.n);
  }
});
