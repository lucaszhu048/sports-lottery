'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const DC = require('../web/dixon-coles');
const E = require('../web/engine');
const review = require('../review');
const iso = (i) => new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10);
const history = Array.from({ length: 100 }, (_, i) => [
  iso(i),
  i % 2 ? 'B' : 'A',
  i % 2 ? 'A' : 'B',
  i % 3 === 0 ? 0 : 1,
  i % 3 === 0 ? 0 : 1,
]);
const fit = DC.fit(history, iso(101));
test('四种低比分的校正不改变总质量，净胜球让球后再结算', () => {
  const rates = [1.4, 0.8],
    rho = -0.1;
  const delta = -rho * 1.4 * 0.8 * Math.exp(-2.2);
  assert.equal(DC.tau(2, 1, ...rates, rho), 1);
  for (const line of [-3, -1, 0, 1, 3]) {
    const raw = E.distribution(rates, line),
      p = E.distribution(rates, line, rho);
    assert.ok(Math.abs(p.reduce((s, n) => s + n) - 1) < 1e-12 && p.every((n) => n >= 0));
    for (const [d, shift] of [
      [0, 2 * delta],
      [1, -delta],
      [-1, -delta],
    ])
      raw[E.result(line + d)] += shift;
    p.forEach((n, i) => assert.ok(Math.abs(raw[i] - n) < 1e-12));
  }
});
test('小样本、未出现球队和过期历史不生成 DC 值', () => {
  assert.equal(DC.fit(history.slice(0, 59), iso(101)), null);
  assert.equal(DC.fit(history, iso(500)), null);
  assert.equal(fit('C', 'B'), null);
  const sparse = DC.fit(
    [...history, ...history.slice(0, 4).map((r) => [r[0], 'C', 'B', 1, 2])],
    iso(101),
  );
  assert.equal(sparse('C', 'B'), null);
});
test('未来、同日和超过 365 天的赛果不进入拟合', () => {
  const extra = [
    [iso(101), 'A', 'B', 20, 0],
    [iso(110), 'A', 'B', 10, 0],
    [iso(-270), 'A', 'B', 20, 1],
  ];
  const before = fit('A', 'B');
  assert.deepEqual(DC.fit([...history, ...extra], iso(101))('A', 'B'), before);
  assert.equal(before.n, 100);
  assert.ok(before.rho < 0 && Math.abs(before.rho) <= 0.15);
});
test('近期相反赛果权重更高，攻防强度能区分球队', () => {
  const games = history.map((v, i) => [iso(i * 3), 'A', 'B', i < 50 ? 3 : 0, i < 50 ? 0 : 3]);
  const recent = DC.fit(games, iso(300))('A', 'B');
  const other = DC.fit(
    games.map(([day, h, a, x, y]) => [day, h, a, y, x]),
    iso(300),
  )('A', 'B');
  assert.ok(recent.rates[0] < other.rates[0] && recent.rates[1] > other.rates[1]);
});
test('赛前封存、让球回测、复盘与旧版记录互不污染', () => {
  const r = {
    home: 'A',
    away: 'B',
    date: iso(101),
    league: '模拟',
    code: '1',
    line: -1,
    normal: [2, 3, 4],
    hand: [3, 3, 2],
    info: { rates: [1, 1], dc: fit('A', 'B') },
  };
  const [prediction] = E.freeze([r], []);
  const saved = structuredClone(prediction);
  const restore = (prediction) =>
    E.restore([{ ...r, done: true, hg: 2, ag: 1 }], {
      matches: {
        [r.date + '|1']: { prediction, quoteAt: iso(100), kickoff: iso(101), info: r.info },
      },
    }).rows[0];
  const a = restore(prediction),
    legacy = restore(null);
  assert.ok(!legacy.offers[0].dc);
  assert.deepEqual(a.offers[1].dc, prediction.offers[1].dc);
  assert.equal(a.offers[1].actual, 1);
  assert.deepEqual(prediction, saved);
  assert.equal(review([a, legacy]).methods.hand.dc.n, 1);
  assert.equal(E.pairs([a, legacy], 'all', 'dc').length, 0);
});
test('每日按联赛隔离训练，不因本场比分变化而重算预测', () => {
  const make = (goals) => {
    const rows = [
      ...history.map(([d, h, a, x, y]) => [
        d,
        '10:00',
        '甲',
        '1',
        h,
        a,
        2,
        3,
        4,
        '',
        '',
        '',
        '',
        x,
        y,
      ]),
      ...[
        ['甲', goals],
        ['乙', 0],
      ].map(([l, g], i) => [
        iso(101),
        '10:00',
        l,
        2 + i,
        i ? 'B' : 'A',
        i ? 'A' : 'B',
        2,
        3,
        4,
        '',
        '',
        '',
        '',
        g,
        0,
      ]),
    ];
    return E.rollingDC(E.run([E.fields, ...rows].map((r) => r.join(',')).join('\n'))).rows;
  };
  const a = make(1),
    b = make(8);
  assert.deepEqual(a.at(-2).offers[0].dc, b.at(-2).offers[0].dc);
  assert.ok(a.at(-2).info.dc && !a.at(-1).info.dc);
});
