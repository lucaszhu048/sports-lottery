// Re-run exactly the same walk-forward engine used in the UI.
'use strict';
const E = require('./web/engine');
const fs = require('node:fs');
const { rows } = E.epl(fs.readFileSync('data/history.csv', 'utf8'));
const pct = (x) => (x * 100).toFixed(2) + '%';
const seasons = [...new Set(rows.map((r) => r.code.slice(0, 4)))];
const evaluation = [...seasons, 'all'].map((id) => {
  const scope = id === 'all' ? rows : rows.filter((r) => r.code.startsWith(id));
  return {
    label: id === 'all' ? '合计' : '20' + id.slice(0, 2) + '/' + id.slice(2),
    ...E.backtest(scope),
  };
});
const totals = evaluation.at(-1);
const trials = [
  ['Dixon–Coles', 'dc'],
  ['融合实验', 'blend'],
  ['校准实验', 'calibrated'],
].flatMap(([label, method]) => {
  const b = E.backtest(rows, 'normal', method);
  return [
    ['原始模型', 'model'],
    ['市场基准', 'base'],
    [label, method],
  ].map(([name, key]) => {
    const { single, n, meanProbability, accuracy } = b[key];
    return (
      '| ' +
      [
        label,
        name,
        single.n,
        pct(single.accuracy),
        single.loss.toFixed(4),
        single.brier.toFixed(4),
        n,
        pct(meanProbability),
        pct(accuracy),
      ].join(' | ') +
      ' |'
    );
  });
});
const report = [
  '# 球场实验室 V0.4 · 英超历史回测',
  '',
  '数据来自 [Football-Data](https://www.football-data.co.uk/englandm.php) 的 E0 赛季文件，共 ' +
    rows.length +
    ' 场比赛。使用常规时间比分和 AvgH、AvgD、AvgA 平均赔率，未使用收盘列。原始文件没有精确报价时间，无法还原特定开售时刻或中国竞彩的可得价格。',
  '',
  '## 单场胜平负',
  '',
  '每场选择模型或市场各自概率最大的结果。对数损失越小越好，它会更重地惩罚自信但错误的预测。Brier 采用三项误差平方之和的均值。',
  '',
  '| 赛季 | 可比场次 | 模型命中 | 市场命中 | 模型 Log Loss | 市场 Log Loss | 模型 Brier | 市场 Brier |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...evaluation.map(
    ({ label, model: { single: m }, base: { single: b } }) =>
      '| ' +
      [
        label,
        m.n,
        pct(m.accuracy),
        pct(b.accuracy),
        m.loss.toFixed(4),
        b.loss.toFixed(4),
        m.brier.toFixed(4),
        b.brier.toFixed(4),
      ].join(' | ') +
      ' |',
  ),
  '',
  '## 二场组合',
  '',
  '同一英国比赛日有至少两场可比赛事时，两种方法各按每场最大概率排序，选前两场，每个日期只记录一个组合。只做历史模拟，每组 1 单位，两项均命中才按赔率乘积计算返还。忽略税费、限额和特殊结算。受数据源及玩法所限，不能推断实际销售时的收益。',
  '',
  '| 赛季 | 组合天数 | 模型命中 | 市场命中 | 模型模拟 ROI | 市场模拟 ROI |',
  '|---|---:|---:|---:|---:|---:|',
  ...evaluation.map(
    ({ label, model: m, base: b }) =>
      '| ' +
      [label, m.n, pct(m.accuracy), pct(b.accuracy), pct(m.roi), pct(b.roi)].join(' | ') +
      ' |',
  ),
  '',
  '## V0.4 同场对照',
  '',
  'Dixon–Coles 每个比赛日用此前 365 天的同联赛赛果重新拟合，权重半衰期 150 天。融合实验按市场 80% 和原始模型 20% 计算。校准实验前三季只积累历史，之后逐季使用此前赛季拟合概率指数。每组仅使用三种方法共同可评估的比赛，不能跨组直接比较命中率。',
  '',
  '| 实验组 | 方法 | 场次 | 单场命中 | Log Loss | Brier | 组合天数 | 平均联合概率 | 两场均命中 |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...trials,
  '',
  '## 解读',
  '',
  '在 ' +
    totals.model.single.n +
    ' 场可比样本中，模型有 ' +
    evaluation.slice(0, -1).filter((v) => v.model.single.loss < v.base.single.loss).length +
    ' 个赛季的对数损失低于同期市场。' +
    (totals.model.single.loss >= totals.base.single.loss
      ? '总体预测质量未超过市场，不能据此宣称存在稳定优势。'
      : '总体对数损失低于市场，仍需独立样本验证。'),
  '',
  '按日期顺序执行，整天预测完成后再更新 Elo 和进失球统计。赛季间沿用历史，双方此前同联赛记录均不少于 5 场才参与对照。原始模型使用固定的启发式参数，没有利用赔率进行拟合。本报告是历史回放，没有预注册独立测试集。未接入实时伤停、阵容或赔率变动信息。',
  '',
  '复现命令为 `python build.py` 和 `node report.js`。原始数据校验值在 data/sources.json 中。',
  '',
];
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/backtest.md', report.join('\n'));
