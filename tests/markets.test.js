'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../web/engine');
const books = { B365: [2, 4, 4], BFD: [4, 4, 2], BW: [2, 4, 4], BV: [2, 4, 4] };
const r = {
  normal: [2, 4, 4],
  hand: [3, 3, 3],
  line: -1,
  international: { avg: [2, 4, 4], books },
};
test('四家分别归一化，不借用收盘价或让球赔率', () => {
  const [full, missing] = E.freeze(
    [r, { ...r, international: { avg: r.international.avg, books: { ...books, BV: null } } }],
    [],
  );
  const [a, b] = full.offers;
  assert.deepEqual(a.panel, [0.4375, 0.25, 0.3125]);
  assert.equal(a.agree, 3);
  assert.equal(a.spread, 0.25);
  assert.equal(b.panel, undefined);
  assert.equal(b.consensus, undefined);
  assert.equal(missing.offers[0].panel, undefined);
  assert.deepEqual(missing.offers[0].consensus, [0.5, 0.25, 0.25]);
});
function row(p, at = '2030-07-01T12:05:00+08:00') {
  const offers = [{ odds: r.normal, line: 0, base: [p, (1 - p) / 2, (1 - p) / 2] }];
  return {
    league: '甲',
    done: true,
    hg: 1,
    ag: 0,
    date: '2030-07-01',
    offers,
    live: {
      quoteAt: at,
      batch: { at, offers },
      prediction: { offers },
      checkpoints: { 1: { at, offers } },
    },
  };
}
test('单场门槛同时作用于两场，边界使用原始精度', () => {
  const rows = [row(0.7), row(0.6), row(0.59999)];
  assert.equal(E.pairs(rows, 'normal', 'base', 'prob', 60).length, 1);
  assert.equal(E.pairs(rows, 'normal', 'base', 'prob', 65).length, 0);
  const s = E.study(rows, 'normal', 'base');
  assert.deepEqual(
    s.thresholds.map((x) => x.hits),
    [1, 1, 1, 1, 0],
  );
  assert.equal(s.times[0].n, 3);
  assert.equal(s.leagues[0].n, 3);
});
test('缺赛果不替补，不拼接跨时点预测', () => {
  const a = row(0.7);
  const b = row(0.6);
  a.done = false;
  const s = E.study([a, b, row(0.55)], 'normal', 'base');
  assert.equal(s.thresholds[0].pending, 1);
  assert.equal(s.thresholds[0].n, 0);
  assert.equal(s.single.n, 2);
  assert.equal(E.study([b, row(0.7, 'other')], 'normal', 'base').thresholds[0].n, 0);
  assert.equal(E.study([b, row(0.7)], 'hand', 'base').single, null);
});
test('机器学习只用已封存的有效胜平负概率，旧记录不回填', () => {
  const ml = {
    probability: [0.55, 0.2, 0.25],
    schema: 'residual-1',
    n: 120,
    through: '2029-03-31',
  };
  const [a, b, c, d] = E.freeze(
    [
      { ...r, ml },
      r,
      { ...r, ml: { ...ml, probability: [0.8, 0.8, 0.3] } },
      { ...r, ml, international: null },
    ],
    [],
  );
  assert.deepEqual(a.offers[0].ml, ml.probability);
  assert.equal(a.offers[0].training.n, 120);
  assert.equal(a.offers[1].ml, undefined);
  for (const record of [b, c, d]) assert.equal(record.offers[0].ml, undefined);
  assert.deepEqual(a.offers[0].model, b.offers[0].model);
});

test('xG 只封存普通胜平负，冷门含平局，旧记录和越界记录留空', () => {
  const profile = {
    schema: 'form-1',
    asOf: '2030-05-01',
    through: '2029-06-01',
    context: [0.52, 0.24, 0.24],
    upset: { index: 0, prob: 0.46 },
  };
  const example = { ...r, kickoff: '2030-05-02T22:00:00+08:00', profile };
  const [a, b, c, d] = E.freeze(
    [
      example,
      { ...example, profile: { ...profile, asOf: '2030-05-02' } },
      { ...example, profile: { ...profile, context: [0.1, 0.1, 0.1] } },
      r,
    ],
    [],
  );
  assert.deepEqual(a.offers[0].context, profile.context);
  assert.equal(a.offers[0].upset.base, 0.5);
  assert.equal(a.offers[1].context, undefined);
  assert.equal(a.offers[1].upset, undefined);
  for (const x of [b, c, d]) assert.equal(x.offers[0].context, undefined);
  assert.equal(c.offers[0].upset.prob, 0.46);
  assert.equal(b.offers[0].upset, undefined);
  const game = row(0.5);
  game.live.prediction = a;
  const stats = E.riskReview([game, { ...game, ag: 1 }, { ...game, done: false }, row(0.7)]);
  assert.equal(stats.n, 2);
  assert.equal(stats.misses, 1);
  assert.equal(stats.baseBrier, 0.25);
  assert.ok(Math.abs(stats.brier - 0.2516) < 1e-9);
  assert.equal(E.riskReview([row(0.5)]), null);
});
