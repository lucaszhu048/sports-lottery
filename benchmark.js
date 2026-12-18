'use strict';
const E = require('./web/engine');
const sources = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const pct = (n) => (n * 100).toFixed(2) + '%';
const lines = [
  '# 球场实验室 V0.4 · 六联赛同场回测',
  '',
  '使用 Football-Data 的联赛常规时间赛果及 AvgH、AvgD、AvgA。以 2022/23 为预热期，按日期前推评估 2023/24 至 2025/26。每个比赛日仅使用此前日期的赛果，各联赛独立估计。每场取概率最大的结果，三种方法只比较共同可评估的比赛。',
  '',
  '| 联赛 | 可比场次 | 原始命中 | DC 命中 | 市场命中 | 原始 Log Loss | DC Log Loss | 市场 Log Loss |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
];
const all = [],
  pairs = [];
const combined = { n: 0, model: 0, dc: 0, base: 0 };
const evaluate = (label, rows) => {
  const result = E.backtest(rows, 'normal', 'dc');
  const keys = ['model', 'dc', 'base'];
  const metrics = keys.map((k) => result[k].single);
  if (rows !== all) {
    combined.n += result.model.n;
    for (const k of keys) combined[k] += result[k].records.filter((p) => p.hit).length;
    pairs.push(
      '| ' +
        [label, result.model.n, ...keys.map((k) => pct(result[k].accuracy))].join(' | ') +
        ' |',
    );
  }
  lines.push(
    '| ' +
      [
        label,
        result.items.length,
        ...metrics.map((x) => pct(x.accuracy)),
        ...metrics.map((x) => x.loss.toFixed(4)),
      ].join(' | ') +
      ' |',
  );
};
for (const [label, csv] of Object.entries(sources)) {
  const data = E.rollingDC(E.run(csv));
  const test = data.rows.filter((r) => !r.code.startsWith('2223'));
  evaluate(label, test);
  all.push(...test);
}
evaluate('按场合计', all);
lines.push(
  '',
  '对数损失越低越好。DC 使用过去 365 天同联赛赛果和 150 天半衰期。原始模型按离线版规则从预热赛季开始累积 Elo 和近期进失球，联网版原始模型的统计窗口较短。市场基准为平均赔率倒数归一化。',
  '',
  '## 二场组合',
  '',
  '在每个联赛内部按比赛日期分组，各方法独立选择最大概率最高的两场，每个联赛每天最多一组。只有两场均命中才算命中。合计按组合数加权，未跨联赛或跨日期配对。',
  '',
  '| 联赛 | 组合数 | 原始命中 | DC 命中 | 市场命中 |',
  '|---|---:|---:|---:|---:|',
  ...pairs,
  '| ' +
    [
      '按组合合计',
      combined.n,
      ...['model', 'dc', 'base'].map((k) => pct(combined[k] / combined.n)),
    ].join(' | ') +
    ' |',
  '',
  '此为历史回放，未做独立的前瞻验证。历史报价缺少精确时间，不能代表竞彩实际可得价格。各项差异未做显著性检验。',
  '',
  '数据来源为 [Football-Data](https://www.football-data.co.uk/data.php)，可运行 `python benchmark.py` 复现。',
);
console.log(lines.join('\n'));
