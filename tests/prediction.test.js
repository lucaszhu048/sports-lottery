'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const E = require('../web/engine');
const review = require('../review');
const fixture = {
  date: '2030-02-01',
  league: '虚构联赛',
  code: 'A',
  normal: [2, 3, 4],
  line: -1,
  hand: [3, 3, 2],
  info: { rates: [1.9, 0.9] },
};
const [prediction] = E.freeze([fixture], []);
const meta = {
  prediction,
  quoteAt: '2030-02-01T10:00:00+08:00',
  kickoff: '2030-02-01T18:00:00+08:00',
  info: fixture.info,
};
const restore = (m = meta) =>
  E.restore([{ ...fixture, done: true, hg: 2, ag: 1 }], { matches: { '2030-02-01|A': m } }).rows[0];
test('封存原始模型、归一化市场和实验概率，赛后只结算比分', () => {
  const changed = restore({ ...meta, info: { rates: [0.5, 4.1] } });
  for (const [i, o] of changed.offers.entries()) {
    assert.deepEqual(o.model, prediction.offers[i].model);
    assert.equal(o.actual, i);
    assert.equal(prediction.offers[i].actual, null);
    assert.deepEqual(
      o.blend,
      o.base.map((p, i) => 0.8 * p + 0.2 * o.model[i]),
    );
    assert.ok(Math.abs(o.blend.reduce((s, x) => s + x) - 1) < 1e-12);
    assert.equal(o.calibrated, undefined);
  }
  assert.throws(() => restore({ ...meta, prediction: { offers: [] } }), /不一致/);
});
test('无模型不冒充融合，旧记录不补算新预测，赛后补录不参与评估', () => {
  const [market] = E.freeze([{ ...fixture, info: null }], []);
  assert.ok(market.offers[0].base);
  assert.equal(market.offers[0].blend, undefined);
  const old = restore({ ...meta, prediction: undefined });
  assert.ok(old.offers[0].model);
  const missing = restore({ ...meta, quoteAt: null });
  assert.equal(missing.offers[0].model, null);
  const stats = review([old, missing]).methods.normal;
  assert.equal(stats.model.n, 1);
  assert.equal(stats.blend.n, 0);
  assert.equal(stats.frozen, 0);
});
test('同联赛、同玩法、同版本满门槛才拟合，实验不回退到其他来源', () => {
  const r = restore();
  const history = Array.from({ length: E.minTraining }, (_, i) => ({
    ...r,
    code: String(i),
    offers: [r.offers[0]],
  }));
  const [p, other] = E.freeze([fixture, { ...fixture, league: '其他' }], history);
  assert.equal(p.offers[0].fit.n, E.minTraining);
  assert.equal(p.offers[1].calibrated, undefined);
  assert.equal(other.offers[0].calibrated, undefined);
  assert.deepEqual(p.offers[0].calibrated, E.calibrate(p.offers[0].model, p.offers[0].fit.alpha));
  history[0] = restore({ ...meta, prediction: { ...prediction, version: 'old' } });
  assert.equal(E.freeze([fixture], history)[0].offers[0].fit, undefined);
  assert.equal(E.pairs([r, restore()], 'all', 'calibrated').length, 0);
});
test('同场对照、两个玩法独立结算，二场不拼接不同时点', () => {
  const a = restore(),
    b = restore(),
    c = restore({ ...meta, prediction: null });
  const x = E.backtest([a, b, c], 'hand', 'blend');
  assert.equal(x.items.length, 2);
  for (const key of ['model', 'base', 'blend']) {
    assert.equal(x[key].single.n, 2);
    assert.equal(x[key].n, 1);
  }
  assert.equal(review([a, b]).methods.hand.blend.blend.pairs.n, 1);
  const later = restore({ ...meta, quoteAt: '2030-02-01T11:00:00+08:00' });
  assert.equal(E.backtest([a, later], 'normal', 'blend').blend.n, 0);
});
test(
  '英超按赛季前推，前三季不出校准值，后续赛果不影响本季拟合',
  { skip: !fs.existsSync('data/history.csv') },
  () => {
    const csv = fs.readFileSync('data/history.csv', 'utf8');
    const { rows } = E.epl(csv);
    const b = E.backtest(rows, 'normal', 'calibrated');
    assert.equal(b.items.length, 1500);
    assert.equal(b.items[0].fit.n, 1071);
    assert.ok(b.items.every((o) => o.row.code.slice(0, 4) >= '2223'));
    assert.equal(b.calibrated.n, 309);
    assert.equal(b.calibrated.single.loss.toFixed(4), '0.9852');
    assert.equal(E.backtest(rows, 'normal', 'blend').items.length, 2571);
    const changed = E.epl(
      csv
        .split('\n')
        .map((l) => (l.includes(',2223-') ? l.trimEnd().replace(/,\d+,\d+$/, ',0,9') : l))
        .join('\n'),
    ).rows;
    const fits = (rs) => rs.filter((r) => r.code.startsWith('2223')).map((r) => r.offers[0].fit);
    assert.deepEqual(fits(rows), fits(changed));
  },
);
