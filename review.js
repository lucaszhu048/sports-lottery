// Local bridge. All inputs are supplied by the collector, never fetched by the model.
'use strict';
const E = require('./web/engine');
const fs = require('node:fs');

function review(rows, updated) {
  const active = rows.filter(
    (r) =>
      r.live.status === 'open' &&
      r.live.checked === r.live.quoteAt &&
      (!updated || r.live.checked === updated),
  );
  const output = {
    version: E.version,
    methods: {},
    upset: E.riskReview(rows),
    coverage: {
      open: active.length,
      consensus: active.filter((r) => r.offers.some((o) => o.consensus)).length,
      context: active.filter((r) => r.offers.some((o) => o.context)).length,
      upset: active.filter((r) => r.offers.some((o) => o.upset)).length,
      ml: active.filter((r) => r.offers.some((o) => o.ml)).length,
      panel: active.filter((r) => r.offers.some((o) => o.panel)).length,
      matched: active.filter((r) => r.live.extra).length,
      original: active.filter((r) => r.offers.some((o) => o.odds && o.model)).length,
      dc: active.filter((r) => r.offers.some((o) => o.dc)).length,
    },
  };
  for (const mode of ['normal', 'hand']) {
    const summary = (output.methods[mode] = {});
    const priced = rows.filter(
      (r) =>
        r.live.quoteAt && r.done && r.offers.some((o) => o.odds && !!o.line === (mode === 'hand')),
    );
    summary.settled = priced.length;
    summary.marketAll = E.marketReview(rows, mode);
    summary.frozen = priced.filter((r) => r.live.prediction?.version === E.version).length;
    const methods = [
      'model',
      'dc',
      'blend',
      'calibrated',
      ...(mode === 'normal' ? E.internationalKeys : []),
    ];
    summary.studies = Object.fromEntries(
      ['base', ...methods].map((key) => [key, E.study(rows, mode, key)]),
    );
    for (const method of methods) {
      const result = E.backtest(rows, mode, method);
      const entry = (summary[method] = { n: result.items.length });
      for (const key of new Set([
        'model',
        'base',
        method,
        ...(['context', 'ml'].includes(method) ? ['consensus'] : []),
      ])) {
        const { single, n, accuracy, roi, meanProbability } = result[key];
        entry[key] = {
          single,
          pairs: {
            n,
            accuracy,
            roi,
            meanProbability,
          },
        };
      }
    }
  }
  return output;
}

if (require.main === module) {
  const { csv, matches, rows, updated } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const prior = csv ? E.restore(E.parse(csv), { matches }).rows : [];
  const output = rows ? E.freeze(rows, prior) : { updated, ...review(prior, updated) };
  process.stdout.write(JSON.stringify(output));
}
module.exports = review;
