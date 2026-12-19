// Match metadata is embedded by the collector. No remote requests are made in the browser.
const restoreForecasts = Engine.restore;

function currentStatus(r) {
  const m = r.live;
  if (m.status === 'done') return '已完赛';
  if (m.status === 'closed' || Date.now() >= Date.parse(m.end)) return '已截止';
  if (Date.now() - Date.parse(m.checked) > 90 * 60000 || m.checked !== feed.updated)
    return '待更新';
  return '赛前';
}

function timeStamp(s) {
  return esc(s.slice(5, 16).replace('T', ' '));
}

function isStale() {
  return Date.now() - Date.parse(feed.updated) > 90 * 60000;
}
function liveHeader() {
  const old = isStale();
  const stamp = timeStamp(feed.updated);
  return `<div class="sync ${old ? 'old' : ''}" title="最近同步 ${stamp} · 北京时间"><span>${old ? '快照过期' : stamp.slice(-5) + ' 更新'}</span>${location.protocol.startsWith('http') ? `<button class="square" id="refreshFeed" aria-label="重新载入最新快照">${icon('refresh', 16)}</button>` : ' 离线'}</div>`;
}
function formatPrices(prices) {
  return prices ? prices.map(num).join(' / ') : '暂无';
}
function results(games) {
  return (
    '<span class="results">' +
    games
      .map(([d, t, a, b]) => {
        const v = a > b ? '胜' : a === b ? '平' : '负';
        return `<span class="result result${v}" title="${esc(d + ' 对 ' + t + ' ' + a + ':' + b)}">${v}</span>`;
      })
      .join('') +
    '</span>'
  );
}
function contextPanel(r, panel) {
  const m = r.live,
    extra = m?.extra,
    ref = extra?.reference;
  if (panel === 'form') {
    const history = extra
      ? extra.form
          .map((games, i) => {
            const name = [r.home, r.away][i];
            const venue = extra.venue?.[i];
            const record =
              venue && venue.some(Boolean)
                ? '<p class="sub">' +
                  (i ? '客场' : '主场') +
                  '近 ' +
                  venue.reduce((a, b) => a + b, 0) +
                  ' 场 · ' +
                  venue[0] +
                  ' 胜 ' +
                  venue[1] +
                  ' 平 ' +
                  venue[2] +
                  ' 负</p>'
                : '';
            return `<section class="card pad"><h2 class="club">${badge(name)}${esc(name)}</h2><p class="sub">同赛事近五场 · ${esc(extra.names[i])}</p>${record}
       ${
         [...games]
           .reverse()
           .map(
             ([d, t, a, b]) =>
               `<div class="game"><small>${esc(d)}</small><span>${esc(t)}</span><b>${a} : ${b}</b>${results([[d, t, a, b]])}</div>`,
           )
           .join('') || empty('暂无记录')
       }</section>`;
          })
          .join('')
      : '';
    return (history ? '<div class="split">' + history + '</div>' : '') + strength(r);
  }
  if (panel === 'news') {
    const news = extra?.news
      ?.map(
        (n) =>
          `<a class="story" href="${esc(n.url)}" target="_blank" rel="noreferrer"><small>${timeStamp(n.at)}</small>${esc(n.title)}${icon('right')}</a>`,
      )
      .join('');
    return (
      `<div class="card pad"><h2>球队新闻</h2><p class="sub">ESPN · 未核实首发和伤停，新闻不参与概率计算。</p>
      ${news || empty('近 14 天暂无匹配的球队报道')}</div>` +
      (feed.brief
        ? `<details class="card pad"><summary>GPT 赛前简报 · 需核实原文</summary><div style="white-space:pre-wrap">${esc(feed.brief)}</div></details>`
        : '')
    );
  }
  const changes = [...m.changes]
    .reverse()
    .map(
      ([at, n, l, h]) => `<div class="change"><b>${timeStamp(at)}</b>
    <div class="formline"><span>胜平负</span><b>${formatPrices(n)}</b></div>
    ${h ? `<div class="formline"><span>让球 ${E.signed(l)}</span><b>${formatPrices(h)}</b></div>` : ''}</div>`,
    )
    .join('');
  return `<div class="split"><section class="card pad"><h2>竞彩赔率记录</h2><p class="sub">主胜 / 平 / 客胜 · 首次及变价记录</p>
 ${m.quoteAt ? `<p class="sub">最后采集 ${timeStamp(m.quoteAt)}</p>${changes}` : empty('仅有赛后补录，无赛前快照')}</section>
 <section class="card pad"><h2>国际胜平负对照</h2>${
   ref
     ? `<p class="sub">${esc(ref.provider)} · 主胜 / 平 / 客胜</p>
 <div class="formline"><span>初始赔率</span><b>${formatPrices(ref.opening)}</b></div>
 <div class="formline"><span>采集赔率</span><b>${formatPrices(ref.latest)}</b></div>
 <div class="formline"><span>归一化概率</span><b>${E.market(ref.latest).map(pct).join(' / ')}</b></div>`
     : empty('无完整国际三项报价')
 }${internationalPanel(m)}</section></div>`;
}
function reviewPanel(scope, assessedCount) {
  const all = Engine.marketReview(scope, testMode);
  const coverage = all
    ? '全部有赛前报价的 ' +
      all.n +
      ' 场中，市场命中率为 ' +
      exact(all.accuracy) +
      '。下方对比仅用共同样本。'
    : '';
  const finished = scope.filter((r) => r.done).reverse();
  const body = finished
    .map((r) => {
      const o = r.offers.find((o) => o.odds && !!o.line === (testMode === 'hand'));
      let result = '无对应玩法';
      if (!r.live.quoteAt) result = '赛后补录';
      else if (o)
        result = !o[testMethod]
          ? '无对应预测'
          : E.indexMax(o[testMethod]) === o.actual
            ? '命中'
            : '未命中';
      return (
        '<tr><td>' +
        esc(r.date + ' ' + r.code) +
        '</td><td>' +
        esc(r.home + ' ' + r.hg + ' : ' + r.ag + ' ' + r.away) +
        '</td><td>' +
        (r.live.quoteAt
          ? timeStamp(r.live.quoteAt) +
            (r.live.prediction ? ' · v' + esc(r.live.prediction.version) : ' · 旧版还原')
          : '—') +
        '</td><td>' +
        (o?.[testMethod] ? o[testMethod].map(pct).join(' / ') : '—') +
        '</td><td>' +
        result +
        '</td></tr>'
      );
    })
    .join('');
  return (
    '<section class="card mt"><div class="pad"><h2>竞彩赛后复盘</h2><p class="sub">已完赛 ' +
    finished.length +
    ' 场，当前玩法有' +
    methods[testMethod] +
    '记录且可与原始模型比较的有 ' +
    assessedCount +
    ' 场。' +
    coverage +
    '赛后补录只展示比分。下方模型对比仅计入最后一次赛前采集时间相同的二场组合，和上方首批跟踪分开统计。</p></div>' +
    (body
      ? table(
          ['销售日与场次', '赛果', '最后赛前采集', methods[testMethod] + ' · 胜 / 平 / 负', '状态'],
          body,
        )
      : empty('等待赛果更新')) +
    '</section>'
  );
}

function dailyReport(rows) {
  const report = [
    '球场实验室 · 销售日 ' + date,
    '数据采集 ' + feed.updated + ' · 北京时间',
    '来源为 500 彩票网第三方页面、ESPN 与 Football-Data。仅作研究。未核实首发、伤停及战意。',
  ];
  for (const r of rows) {
    const m = r.live;
    report.push(
      '',
      r.code + ' ' + r.league + ' ' + r.home + ' vs ' + r.away + ' · ' + currentStatus(r),
      '开球 ' + m.kickoff + ' · 销售截止 ' + m.end,
      m.quoteAt
        ? '赛前记录 ' +
            m.quoteAt +
            (m.prediction ? ' · v' + m.prediction.version : ' · 旧版参数还原')
        : '无赛前记录，无法评估预测',
    );
    for (const o of r.offers.filter((x) => x.odds)) {
      report.push(
        lineTitle(o) +
          '（胜 / 平 / 负） 赔率 ' +
          formatPrices(o.odds) +
          ' · 市场 ' +
          o.base.map(pct).join(' / ') +
          ' · 模型 ' +
          (o.model ? o.model.map(pct).join(' / ') : '样本或数据不足') +
          (o.consensus ? ' · 国际均价 ' + o.consensus.map(pct).join(' / ') : '') +
          (o.context ? ' · xG 融合 ' + o.context.map(pct).join(' / ') : '') +
          (o.upset
            ? ' · 均价首选' +
              (o.upset.index === 0 ? '主队' : '客队') +
              '未胜概率（含平局）实验值 ' +
              pct(o.upset.prob)
            : '') +
          (o.ml ? ' · 机器学习 ' + o.ml.map(pct).join(' / ') : '') +
          (o.panel ? ' · 四家等权 ' + o.panel.map(pct).join(' / ') : '') +
          (o.dc ? ' · DC 实验 ' + o.dc.map(pct).join(' / ') : '') +
          (o.blend ? ' · 融合实验 ' + o.blend.map(pct).join(' / ') : '') +
          (o.calibrated ? ' · 校准实验 ' + o.calibrated.map(pct).join(' / ') : ''),
      );
    }
    if (m.extra) {
      for (const [i, games] of m.extra.form.entries()) {
        report.push(
          m.extra.names[i] +
            ' 近期比赛 ' +
            games.map(([d, t, a, b]) => d + ' 对 ' + t + ' ' + a + ':' + b).join('，'),
        );
      }
      const ref = m.extra.reference;
      if (ref) report.push('国际对照 ' + ref.provider + ' ' + formatPrices(ref.latest));
      for (const item of m.extra.news || [])
        report.push(item.at + ' ' + item.title + ' ' + item.url);
    }
  }
  return report.join('\n');
}
function evidence(r, o) {
  const main = o.model || o.base;
  const top = E.indexMax(main);
  const label = E.labels(o.line)[top];
  const signals = [];
  const views = [
    ['竞彩', o.base],
    ['原始模型', o.model],
    ['DC', o.dc],
    ['国际均价', o.consensus],
  ].filter(([, p]) => p);
  if (views.length > 1) {
    const against = views.filter(([, p]) => E.indexMax(p) !== top);
    signals.push(
      against.length
        ? against.map(([k, p]) => k + ' 首选' + E.labels(o.line)[E.indexMax(p)]).join('，')
        : views.length + ' 种方法首选一致',
    );
  }
  if (!o.model) signals.push('缺少原始模型样本');
  if (o.consensus) {
    const gap = 100 * (o.consensus[top] - o.base[top]);
    signals.push(
      '国际均价对' +
        label +
        '的估计' +
        (Math.abs(gap) < 0.05
          ? '与竞彩接近'
          : '比竞彩' + (gap > 0 ? '高' : '低') + Math.abs(gap).toFixed(1) + ' 个百分点'),
    );
  }
  if (o.panel)
    signals.push(
      '国际均价首选' +
        E.labels(0)[E.indexMax(o.consensus)] +
        '，四家中 ' +
        o.agree +
        ' 家首选相同，概率极差 ' +
        (o.spread * 100).toFixed(1) +
        ' 个百分点',
    );
  const initial = r.live.changes?.find(([, n, l, h]) => (o.line ? l === o.line && h : n));
  if (initial) {
    const delta = 100 * (o.base[top] - E.market(initial[o.line ? 3 : 1])[top]);
    if (Math.abs(delta) >= 0.05)
      signals.push(
        (Math.abs(delta) >= 5 ? '变动较大，' : '') +
          '竞彩对' +
          label +
          '较首次记录' +
          (delta > 0 ? '上升' : '下降') +
          Math.abs(delta).toFixed(1) +
          ' 个百分点',
      );
  }
  if (!signals.length) return '';
  return '<p class="sub mt evidence">' + esc(signals.join('。')) + '。</p>';
}
function internationalPanel(m) {
  const data = m.international;
  const labels = { B365: 'Bet365', BW: 'Bet&Win', BFD: 'Betfred', BV: 'BetVictor' };
  if (!data && !m.internationalChanges?.length) return '';
  const line = (name, prices) =>
    '<div class="formline"><span>' + esc(name) + '</span><b>' + formatPrices(prices) + '</b></div>';
  return (
    '<div class="change"><h2>国际市场均价</h2>' +
    (data
      ? '<p class="sub">Football-Data · ' +
        timeStamp(data.at) +
        ' 获取，报价按批次更新。</p>' +
        line('市场均价', data.avg) +
        Object.entries(labels)
          .map(([k, name]) => line(name, data.books[k]))
          .join('')
      : '<p class="sub">最后一轮没有匹配报价。</p>') +
    (m.internationalChanges?.length
      ? '<details><summary>首次及均价变化 · ' +
        m.internationalChanges.length +
        ' 次</summary>' +
        [...m.internationalChanges]
          .reverse()
          .map(([at, prices]) => line(at.slice(5, 16).replace('T', ' '), prices))
          .join('') +
        '</details>'
      : '') +
    '</div>'
  );
}

function studyPanel(scope) {
  const report = E.study(scope, testMode, testMethod);
  const stats = report.single;
  const statsTable = (title, items) =>
    items.length
      ? table(
          [title, '场次', '命中率', 'Log Loss'],
          items
            .map(
              (x) =>
                '<tr><td>' +
                esc(x.label) +
                '</td><td>' +
                x.n +
                '</td><td>' +
                exact(x.accuracy) +
                '</td><td>' +
                x.loss.toFixed(4) +
                '</td></tr>',
            )
            .join(''),
        )
      : '<p class="sub">等待已封存的比赛结算。</p>';
  const rows = report.thresholds
    .map(
      (t) =>
        '<tr><td>' +
        (t.min ? '每场 ≥ ' + t.min + '%' : '不限') +
        '</td><td>' +
        t.n +
        '</td><td>' +
        t.pending +
        '</td><td>' +
        t.hits +
        '</td><td>' +
        exact(t.n ? t.prob / t.n : null) +
        '</td><td>' +
        exact(t.n ? t.hits / t.n : null) +
        '</td></tr>',
    )
    .join('');
  const base = E.study(scope, testMode, 'base');
  const comparison = table(
    ['每场门槛', '已结算', '待赛果', '两场全中', '平均预测', '命中率'],
    rows,
  );
  const timing = report.times.map((x) => ({ ...x, label: '提前 ' + x.label + ' 小时' }));
  if (stats) timing.push({ ...stats, label: '最后一轮' });
  return (
    '<section class="card mt pad study"><h2>赛前跟踪 · ' +
    methods[testMethod] +
    '</h2><p class="sub">最后一轮有 ' +
    (stats?.n || 0) +
    ' 场已结算，命中率 ' +
    exact(stats?.accuracy) +
    '。竞彩市场同期封存 ' +
    (base.single?.n || 0) +
    ' 场。各组样本可能不同。只统计已存档的概率。</p>' +
    '<details><summary>二场门槛对照 · ' +
    report.thresholds[0].n +
    ' 天已结算</summary><p class="sub">销售日北京时间 12 点起，固定首个至少两场有存档的批次。按当前方法取前两场，缺赛果不替补。门槛分别用于每一场，联合概率假设两场独立。</p>' +
    comparison +
    '</details>' +
    '<details><summary>按联赛和距截止时间查看</summary><p class="sub">同一比赛每个时点只计一次，取目标时点及此前 90 分钟内最近的记录。各时点的可用场次可能不同。</p>' +
    statsTable('距销售截止', timing) +
    statsTable('联赛', report.leagues) +
    '</details></section>'
  );
}

function validationPanel(v) {
  if (!v?.all) return '';
  const rows = [
    ['国际均价', 'market'],
    ['机器学习', 'ml'],
    ['梯度提升树', 'boost'],
  ]
    .map(([name, key]) => {
      const a = v.all[key];
      return (
        '<tr><td>' +
        name +
        '</td><td>' +
        a.hits +
        ' / ' +
        a.n +
        '</td><td>' +
        exact(a.hits / a.n) +
        '</td><td>' +
        a.loss.toFixed(5) +
        '</td><td>' +
        a.brier.toFixed(5) +
        '</td></tr>'
      );
    })
    .join('');
  const periods = [
    ['2025/26', '2526'],
    ['2026/27 至 ' + esc(v.all.end), '2627'],
  ]
    .map(([name, k]) => {
      const { market, ml } = v[k];
      return (
        '<tr><td>' +
        name +
        '</td><td>' +
        ml.n +
        '</td><td>' +
        exact(ml.hits / ml.n) +
        '</td><td>' +
        exact(market.hits / market.n) +
        '</td><td>' +
        ml.loss.toFixed(5) +
        '</td><td>' +
        market.loss.toFixed(5) +
        '</td></tr>'
      );
    })
    .join('');
  return (
    '<section class="card mt validation"><div class="pad"><h2>六联赛历史验证</h2><p class="sub">训练 ' +
    v.n +
    ' 场，截止 ' +
    esc(v.through) +
    '。以下 ' +
    v.all.market.n +
    ' 场来自后续赛季，独立于竞彩赛前跟踪，不随上方年份切换。</p></div>' +
    table(['方法', '命中 / 场次', '命中率', 'Log Loss', 'Brier'], rows) +
    '<div class="pad"><p class="sub">命中率只看首选结果。后两项衡量三项概率的误差，越低越好。历史报价按批次采集，无法代表实际销售截止时的报价。</p>' +
    '<details><summary>分赛季比较</summary>' +
    table(['赛季', '场次', '机器学习', '国际均价', '模型损失', '均价损失'], periods) +
    '<p class="sub">损失采用 Log Loss。梯度提升树只做离线对照。历史结果不能保证未来表现。</p></details></div></section>'
  );
}

function profilePanel(r, o) {
  const f = r.live?.profile;
  if (!f || o.line || !r.live.quoteAt) return '';
  const stat = (label, fn) =>
    '<div class="stat"><b>' +
    esc(fn(f.sides[0])) +
    '</b><span>' +
    label +
    '</span><b>' +
    esc(fn(f.sides[1])) +
    '</b></div>';
  const risk = o.upset;
  const note = risk
    ? '<p class="sub">国际均价首选' +
      esc(risk.index === 0 ? r.home : r.away) +
      '取胜。该队未胜（含平局）的概率，均价折算 ' +
      pct(risk.base) +
      '，实验估计 ' +
      pct(risk.prob) +
      '。仅在首选胜率达到 50% 时计算，历史验证未见改善。</p>'
    : '';
  return (
    '<details class="profile mt"><summary>射门质量与赛程' +
    (risk ? ' · 冷门观察' : '') +
    '</summary>' +
    stat('同联赛', (t) => (t === f.sides[0] ? '主队' : '客队')) +
    stat('上场日期', (t) => t.last.slice(5)) +
    stat('距上场', (t) => t.gap + ' 天') +
    stat('近 14 / 30 天场次', (t) => t.d14 + ' / ' + t.d30) +
    stat('主 / 客净胜球', (t) => t.gd + '（' + t.venue + ' 场）') +
    stat('xG 样本', (t) => t.xn + ' 场') +
    stat('场均 xG', (t) => num(t.xg)) +
    stat('场均对手 xG', (t) => num(t.xga)) +
    '<p class="sub">Football-Data 联赛记录截至 ' +
    esc(f.asOf) +
    '（英国日期）。xG 按射门质量估算进球，近 10 场至少 5 场有数据才取均值。净胜球取主队近 5 个主场和客队近 5 个客场。间隔与场次未计杯赛、旅行或伤停，不能直接衡量疲劳。</p>' +
    note +
    '</details>'
  );
}

function formValidationPanel(v, scope) {
  const live = E.riskReview(scope);
  const risk = (s) =>
    s
      ? '首选未胜 ' +
        s.misses +
        ' / ' +
        s.n +
        '，实际占比 ' +
        exact(s.misses / s.n) +
        '。平均预测 ' +
        exact(s.forecast) +
        '。Brier 误差为 ' +
        s.brier.toFixed(5) +
        '，均价基准为 ' +
        s.baseBrier.toFixed(5) +
        '。'
      : '等待带有冷门预测的赛前记录结算。';
  const compare = (scores, labels) =>
    table(
      ['方法', '命中 / 场次', '命中率', 'Log Loss'],
      Object.entries(labels)
        .map(([key, label]) => {
          const a = scores[key];
          return (
            '<tr><td>' +
            label +
            '</td><td>' +
            a.hits +
            ' / ' +
            a.n +
            '</td><td>' +
            exact(a.hits / a.n) +
            '</td><td>' +
            a.loss.toFixed(5) +
            '</td></tr>'
          );
        })
        .join(''),
    );
  return (
    '<section class="card mt pad validation"><h2>xG 与赛程验证</h2>' +
    (v?.xg
      ? '<p class="sub">训练截至 ' +
        esc(v.through) +
        '。六联赛 2026/27 赛季截至 12 月 14 日，逐日回放双方都有足够 xG 记录的比赛。Log Loss 越低越好。融合模型在这批比赛中未超过国际均价。</p>' +
        compare(v.xg, {
          market: '国际均价',
          xg: '仅 xG',
          xgBlend: '均价与 xG',
          context: 'xG 融合',
        }) +
        '<details><summary>赛程与主客场分项验证</summary><p class="sub">加入 2025/26 赛季，双方此前各有至少 5 场联赛记录。历史报价时间和 xG 实际发布时间无法还原。历史验证不随年份切换。</p>' +
        compare(v.all, {
          market: '国际均价',
          load: '加赛程',
          venue: '加主客场',
          both: '两项都加',
        }) +
        '</details><p class="sub">冷门定义为均价胜率至少 50% 的球队未胜，包含平局。冷门模型单独验证，无需 xG，误差越低越好。' +
        risk(v.all.risk) +
        '</p>'
      : '') +
    '<h3>冷门观察 · 竞彩赛前存档</h3><p class="sub">' +
    risk(live) +
    '</p></section>'
  );
}
