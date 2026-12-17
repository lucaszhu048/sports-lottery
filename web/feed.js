// Match metadata is embedded by the collector. No remote requests are made in the browser.
function restoreForecasts(rows, snapshot) {
  for (const r of rows) {
    const meta = snapshot.matches[r.date + '|' + r.code];
    r.live = meta;
    // Never reconstruct a missing forecast from the results acquired later.
    r.info = meta.quoteAt && meta.info ? meta.info : { elo: [1500, 1500], games: [0, 0] };
    r.offers = [E.offer(r, 0, r.normal)];
    if (r.line) r.offers.push(E.offer(r, r.line, r.hand));
  }
  rows.sort((a, b) => a.live.kickoff.localeCompare(b.live.kickoff));
  const days = new Map();
  for (const r of rows) {
    if (!days.has(r.date)) days.set(r.date, []);
    days.get(r.date).push(r);
  }
  return { rows, days };
}

function currentStatus(r) {
  const m = r.live;
  if (m.status === 'done') return '已完赛';
  if (m.status === 'closed' || Date.now() >= Date.parse(m.end)) return '已截止';
  if (Date.now() - Date.parse(m.checked) > 90 * 60000 || m.checked !== feed.updated) return '待更新';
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
            return `<section class="card pad"><h2 class="club">${badge(name)}${esc(name)}</h2><p class="sub">同赛事近五场 · ${esc(extra.names[i])}</p>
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
 }</section></div>`;
}
function reviewPanel(scope) {
  const finished = scope.filter((r) => r.done).reverse();
  const assessed = finished.filter((r) => r.live.quoteAt && r.info.rates);
  const body = finished
    .map((r) => {
      const o = r.offers.find((o) => o.odds && !!o.line === (testMode === 'hand'));
      let result = '无对应玩法';
      if (!r.live.quoteAt) result = '赛后补录';
      else if (o)
        result = !o.model ? '无模型预测' : E.indexMax(o.model) === o.actual ? '命中' : '未命中';
      return (
        '<tr><td>' +
        esc(r.date + ' ' + r.code) +
        '</td><td>' +
        esc(r.home + ' ' + r.hg + ' : ' + r.ag + ' ' + r.away) +
        '</td><td>' +
        (r.live.quoteAt ? timeStamp(r.live.quoteAt) : '—') +
        '</td><td>' +
        (o?.model ? o.model.map(pct).join(' / ') : '—') +
        '</td><td>' +
        result +
        '</td></tr>'
      );
    })
    .join('');
  return (
    '<section class="card mt"><div class="pad"><h2>竞彩赛后复盘</h2><p class="sub">已完赛 ' +
    finished.length +
    ' 场，有赛前模型记录 ' +
    assessed.length +
    ' 场。赛后补录只展示比分。二场复盘要求两场在同一次采集时均未截止。</p></div>' +
    (body
      ? table(['销售日与场次', '赛果', '最后赛前采集', '模型 · 胜 / 平 / 负', '状态'], body)
      : empty('等待赛果更新')) +
    '</section>'
  );
}

function dailyReport(rows) {
  const report = [
    '球场实验室 · 销售日 ' + date,
    '数据采集 ' + feed.updated + ' · 北京时间',
    '来源为 500 彩票网第三方页面与 ESPN。仅作研究。未核实首发、伤停及战意。',
  ];
  for (const r of rows) {
    const m = r.live;
    report.push(
      '',
      r.code + ' ' + r.league + ' ' + r.home + ' vs ' + r.away + ' · ' + currentStatus(r),
      '开球 ' + m.kickoff + ' · 销售截止 ' + m.end,
      m.quoteAt ? '赛前记录 ' + m.quoteAt : '无赛前记录，无法评估预测',
    );
    for (const o of r.offers.filter((x) => x.odds)) {
      report.push(
        lineTitle(o) +
          '（胜 / 平 / 负） 赔率 ' +
          formatPrices(o.odds) +
          ' · 市场 ' +
          o.base.map(pct).join(' / ') +
          ' · 模型 ' +
          (o.model ? o.model.map(pct).join(' / ') : '样本或数据不足'),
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
      for (const item of m.extra.news || []) report.push(item.at + ' ' + item.title + ' ' + item.url);
    }
  }
  return report.join('\n');
}
