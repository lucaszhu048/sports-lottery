'use strict';
const E = Engine,
  $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const pct = (x) => (x == null ? '—' : (x * 100).toFixed(1) + '%');
const exact = (x) => (x == null ? '—' : (x * 100).toFixed(2) + '%');
const num = (x) => (x == null ? '—' : x.toFixed(2));
const icon = (name, size = 17) => {
  const icons = {
    list: 'M4 5h16M4 12h16M4 19h16',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    star: 'm12 2 3 6.6 7.3.8-5.4 5 1.5 7.2-6.4-3.7-6.4 3.7 1.5-7.2-5.4-5L9 8.6z',
    chevron: 'm6 9 6 6 6-6',
    cup: 'M6 3h12v5a6 6 0 1 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 14v5m-4 2h8',
    refresh: 'M21 3v6h-6M3 21v-6h6M4 9a8.5 8.5 0 0 1 16-1m0 7a8.5 8.5 0 0 1-16 1',
    ball: 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0 M12 7l5 4-2 5H9l-2-5z M12 3v4M4 9l3 2m10 0 3-2M9 16l-2 3m8-3 2 3',
    pair: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-3 3m3 5a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l3-3',
    chart: 'M3 3v18h18M7 15l5-6 4 3 5-7',
    disk: 'M4 6a8 3 0 0 0 16 0 8 3 0 0 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
    up: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
    down: 'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
    calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
    search: 'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0m-2 5 6 6',
    right: 'M9 6l6 6-6 6',
    info: 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0M12 11v5m0-9v.5',
    x: 'M5 5l14 14M19 5 5 19',
  };
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  );
};

function badge(name) {
  if (Object.hasOwn(crests, name)) return `<img class="badge" alt="" src="${crests[name]}">`;
  const color = ['326be0', 'cf434e', '1d8a71', '6644c1', 'cf7224'][name.charCodeAt(0) % 5];
  return `<svg class="badge" viewBox="0 0 32 32" aria-hidden="true"><path fill="#${color}" stroke="#fff" d="m2 9 9-5q5 6 10 0l9 5-3 7-4-2v15H9V14l-4 2z"/><path fill="#fff" opacity=".85" d="M14 7h4v21h-4z"/></svg>`;
}
const names = {
  jc: '竞彩足球',
  epl: '英超历史',
  sample: '模拟赛程',
  custom: '我的 CSV',
};
const pages = ['赛事预测', '二场组合', '历史回测', '数据管理'];
const hint = (txt, warn = false) =>
  '<div class="hint ' +
  (warn ? 'warn' : '') +
  '">' +
  icon('info', 16) +
  '<span>' +
  txt +
  '</span></div>';
const table = (headers, body) =>
  '<div class="tablebox"><table><thead><tr>' +
  headers.map((h) => '<th>' + h + '</th>').join('') +
  '</tr></thead><tbody>' +
  body +
  '</tbody></table></div>';
const select = (id, options, current, label, symbol = '') =>
  '<label class="select">' +
  (symbol ? icon(symbol) : '') +
  '<select aria-label="' +
  label +
  '" id="' +
  id +
  '">' +
  options
    .map(
      ([k, v]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (String(k) === String(current) ? 'selected' : '') +
        '>' +
        esc(v) +
        '</option>',
    )
    .join('') +
  '</select></label>';
const ctrl = (id, fn) => {
  if ($(id))
    $(id).onchange = (e) => {
      const focused = document.activeElement === e.target;
      fn(e.target.value);
      if (focused && !e.target.isConnected) $(id)?.focus({ preventScroll: true });
    };
};
const click = (id, fn) => {
  if ($(id)) $(id).onclick = fn;
};
const cards = (rows) =>
  '<div class="kpis">' +
  rows
    .map(
      ([title, value, subtitle]) =>
        '<div class="card pad"><span class="sub">' +
        title +
        '</span><b>' +
        value +
        '</b><small>' +
        subtitle +
        '</small></div>',
    )
    .join('') +
  '</div>';
const btn = (id, txt, sym = 'down') =>
  '<button id="' + id + '" class="btn">' + icon(sym) + txt + '</button>';
const empty = (t) => '<div class="card empty">' + t + '</div>';
let source = datasets.jc ? 'jc' : datasets.epl ? 'epl' : 'sample',
  data,
  date,
  day,
  selected,
  section = 0,
  line = 0,
  reveal = false;
let mode = 'all',
  basis = 'auto',
  sort = 'prob',
  minimum = 0,
  comboPage = 0,
  reviewPage = 0,
  season = 'all',
  testMode = 'normal',
  testMethod = 'model',
  query = '';
const methods = {
  model: '原始模型',
  base: '市场基准',
  blend: '融合实验',
  calibrated: '校准实验',
  dc: 'DC 实验',
  ml: '机器学习',
  context: 'xG 融合',
  consensus: '国际均价',
  panel: '四家等权',
};
const experiments = (marketMode) =>
  ['jc', 'epl'].includes(source)
    ? [
        ...(source === 'jc' && marketMode !== 'hand'
          ? E.internationalKeys.map((k) => [k, methods[k]])
          : []),
        ['dc', methods.dc],
        ['blend', methods.blend],
        ['calibrated', methods.calibrated],
      ]
    : [];
function experimentNote(key) {
  if (key === 'context')
    return 'xG 融合用赛程和主客场战绩调整国际均价，再混入 20% 的历史 xG 模型概率。仅限普通胜平负，缺数据留空。历史验证尚未显示优势。';
  if (key === 'ml')
    return '机器学习实验用多项逻辑回归校正国际均价，参考单家胜平负与 2.5 球大小盘的赛前报价。只用于普通胜平负，缺报价时留空。';
  if (key === 'consensus')
    return '国际均价取 Football-Data 赛前批次的平均赔率，按倒数归一化。仅覆盖已匹配的普通胜平负，报价可能早于采集时间。';
  if (key === 'panel')
    return '四家等权先将每家胜平负赔率换算为概率，再取平均。四家缺一不计算，仅用于普通胜平负。';
  if (key === 'dc')
    return 'Dixon–Coles 根据此前 365 天的同联赛赛果估算攻防实力和主场优势，近期比赛权重更高，并修正 0:0、1:0、0:1、1:1 的概率。';
  if (key === 'blend')
    return '融合实验采用 80% 市场概率和 20% 原始模型，权重固定，尚未证实优于市场。';
  if (key === 'calibrated')
    return source === 'epl'
      ? '前三个赛季用于积累样本，此后每季用此前赛季的胜平负结果拟合校准参数。'
      : '按同联赛和玩法分别校准，至少需要 ' + E.minTraining + ' 场截至前一天已结算的同版预测。';
  return '';
}
const cache = {};
function load(key) {
  source = key;
  data = cache[key] ??=
    key === 'jc'
      ? restoreForecasts(E.parse(datasets.jc), feed)
      : key === 'epl'
        ? E.epl(datasets.epl)
        : E.run(datasets[key]);
  const openDay = key === 'jc' ? data.rows.find((r) => currentStatus(r) === '赛前')?.date : null;
  chooseDay(openDay || [...data.days.keys()].at(-1));
  reviewPage = 0;
  season = 'all';
  mode = 'all';
  basis = 'auto';
  testMode = 'normal';
  testMethod = 'model';
  sort = 'prob';
  minimum = 0;
}
function chooseDay(d) {
  date = d;
  day = data.days.get(d);
  comboPage = 0;
  query = '';
  savedOnly = false;
  expanded = false;
  panel = 'forecast';
  // Prefer a pre-match model estimate. Keep the chronological order in the list.
  const upcoming = source === 'jc' ? day.filter((r) => currentStatus(r) === '赛前') : [];
  const initial = upcoming.find((r) => r.offers.some((o) => o.odds && o.model));
  choose(day.indexOf(initial || upcoming[0] || day[0]));
}
function choose(i) {
  if (selected === day[i]) return;
  selected = day[i];
  grid = false;
  line = selected.normal ? 0 : selected.hand ? selected.line : 0;
  reveal = false;
}
let phaseKey;
let panel = 'forecast',
  savedOnly = false,
  expanded = false,
  grid = false;
const saved = new Set();
try {
  for (const key of JSON.parse(localStorage.getItem('match-favorites') || '[]'))
    if (typeof key === 'string') saved.add(key);
} catch {
  /* Storage can be unavailable in private browsing. */
}
const matchKey = (r) => JSON.stringify([source, r.date, r.code, r.home, r.away]);
const isSaved = (r) => saved.has(matchKey(r));
const prettyDate = (d) => {
  const [, m, n] = d.split('-');
  return +m + '月' + +n + '日 周' + '日一二三四五六'[new Date(d + 'T12:00:00Z').getUTCDay()];
};
function datePicker() {
  const dates = [...data.days.keys()],
    i = dates.indexOf(date);
  const arrow = (dir, label, disabled) =>
    `<button class="square" id="${dir}" aria-label="${label}" ${disabled ? 'disabled' : ''}>${icon('right', 19)}</button>`;
  return `<div class="datebox">${arrow('earlier', '上一个比赛日', !i)}<label>${icon('calendar', 18)}${prettyDate(date)}${icon('chevron', 15)}
 <select id="date" aria-label="${source === 'jc' ? '销售日' : '比赛日期'}">${dates
   .reverse()
   .map(
     (d) =>
       `<option value="${d}" ${date === d ? 'selected' : ''}>${d} 周${prettyDate(d).at(-1)}</option>`,
   )
   .join('')}</select></label>${arrow('later', '下一个比赛日', i === dates.length - 1)}</div>`;
}
function render() {
  $('nav').innerHTML = pages
    .map(
      (x, i) =>
        `<button data-nav="${i}" ${section === i ? 'aria-current="page"' : ''}>${icon(['ball', 'pair', 'chart', 'disk'][i], 21)}${x}</button>`,
    )
    .join('');
  const dataset = select(
    'dataset',
    Object.keys(names)
      .filter((k) => datasets[k])
      .map((k) => [k, names[k]]),
    source,
    '数据集',
  );
  $('tools').innerHTML = (source === 'jc' ? liveHeader() : '') + dataset;
  const descriptions = [
    '',
    '同一比赛日的两场比赛，按联合概率、赔率或理论期望排序。',
    '对比模型与市场在已完赛场次中的预测表现。',
    '管理本地数据，了解各项指标和数据来源。',
  ];
  const warnings =
    source === 'jc' && feed.warnings.length ? hint(feed.warnings.map(esc).join('，'), true) : '';
  $('main').innerHTML =
    warnings +
    (section
      ? `<div class="between title"><div><h1>${pages[section]}</h1><p class="sub">${descriptions[section]}</p></div>${section === 1 ? datePicker() : ''}</div>`
      : '') +
    '<div id="body"></div>';
  click('refreshFeed', () => {
    if (datasets.custom && !confirm('重新载入将清除本次导入的数据，继续吗？')) return;
    // Save just this public view for one reload. Never serialize imported rows.
    try {
      const view = {
        section,
        date,
        match: matchKey(selected),
        panel,
        line,
        grid,
        savedOnly,
        mode,
        basis,
        sort,
        minimum,
        comboPage,
        season,
        testMode,
        testMethod,
        reviewPage,
      };
      history.replaceState({ ...history.state, pitchReload: view }, '');
    } catch {
      /* Reload also works when history storage is restricted. */
    }
    location.reload();
  });
  ctrl('dataset', (key) => {
    load(key);
    render();
    window.scrollTo(0, 0);
  });
  [matches, combos, backtest, manage][section]();
  phaseKey = statusSignature();
  const setDay = (d) => {
    const active = document.activeElement.id;
    const keepOpen = expanded;
    chooseDay(d);
    expanded = keepOpen;
    render();
    if (active === 'earlier' || active === 'later') {
      ($(active).disabled ? $('date') : $(active)).focus({ preventScroll: true });
    }
  };
  ctrl('date', setDay);
  const days = [...data.days.keys()];
  click('earlier', () => setDay(days[days.indexOf(date) - 1]));
  click('later', () => setDay(days[days.indexOf(date) + 1]));
}
$('nav').onclick = (e) => {
  const target = e.target.closest('[data-nav]');
  if (target) {
    section = +target.dataset.nav;
    expanded = false;
    render();
    $('nav').querySelector('[aria-current]').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
};
function matches() {
  $('body').innerHTML = `<div class="layout">
 <section class="card schedule" aria-label="当日赛程">
 <div class="schedule-title"><h1>赛程</h1><span>${day.length} 场比赛</span></div>
 <div class="datebar">${datePicker()}<button id="showList" aria-controls="fixtures">${icon('list', 18)}赛程 (${day.length})</button></div>
 <div id="fixtures">
 <div class="filters"><label class="search">${icon('search', 19)}<input type="search" id="search" placeholder="搜索球队、联赛或编号" aria-label="搜索球队、联赛或编号" value="${esc(query)}"></label>
 <button id="bookmarks" aria-pressed="${savedOnly}">${icon('star', 17)}关注</button></div>
 <div id="list"></div></div></section>
 <section id="detail" aria-label="比赛详情"></section></div>`;
  const show = (val) => {
    expanded = val;
    $('fixtures').classList.toggle('open', val);
    $('showList').setAttribute('aria-expanded', val);
    $('showList').innerHTML = val
      ? icon('x') + '收起'
      : icon('list', 18) + '赛程 (' + day.length + ')';
    const current = $('list').querySelector('.chosen');
    if (current && (val || !$('showList').offsetWidth))
      current.scrollIntoView({ block: 'nearest' });
  };
  click('showList', () => show(!expanded));
  click('bookmarks', () => {
    savedOnly = !savedOnly;
    $('bookmarks').setAttribute('aria-pressed', savedOnly);
    list();
  });
  $('search').oninput = (e) => {
    query = e.target.value;
    list();
    const chosen = $('list').querySelector('.chosen');
    if (chosen) chosen.scrollIntoView({ block: 'nearest' });
  };
  $('search').onkeydown = (e) => {
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    const match = $('list').querySelector('.chosen');
    if (match) {
      match.focus({ preventScroll: true });
      match.click();
    } else notify('没有匹配的比赛，请调整筛选条件');
  };
  $('list').onclick = (e) => {
    const star = e.target.closest('[data-star]');
    if (star) {
      const r = day[+star.dataset.star],
        k = matchKey(r);
      if (saved.has(k)) saved.delete(k);
      else saved.add(k);
      if (source !== 'custom')
        try {
          localStorage.setItem(
            'match-favorites',
            JSON.stringify([...saved].filter((s) => !s.startsWith('["custom",'))),
          );
        } catch {}
      list();
      const next =
        $('list').querySelector('[data-star="' + star.dataset.star + '"]') ||
        $('list').querySelector('.chosen + .star') ||
        $('bookmarks');
      next.focus({ preventScroll: true });
      return;
    }
    const target = e.target.closest('[data-index]');
    if (target) {
      choose(+target.dataset.index);
      for (const b of $('list').querySelectorAll('.match')) {
        b.classList.toggle('chosen', b === target);
        b.setAttribute('aria-pressed', b === target);
      }
      const compact = $('showList').offsetWidth > 0;
      show(false);
      detail();
      if (compact) $('showList').focus({ preventScroll: true });
      if (compact || $('detail').getBoundingClientRect().top < 0) window.scrollTo(0, 0);
    }
  };
  list();
  show(expanded);
}
function list() {
  const visible = day
    .map((r, i) => ({ r, i }))
    .filter(
      ({ r }) =>
        (!savedOnly || isSaved(r)) &&
        [r.home, r.away, r.code, r.league]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  // A filter must never leave another match's forecast next to the results.
  const changed = visible.length && !visible.some(({ r }) => r === selected);
  if (changed) choose(visible[0].i);
  if (!visible.length) {
    $('detail').innerHTML = empty(
      '当前筛选没有匹配的比赛。<button id="clearFilters" class="link">清除筛选</button>',
    );
    click('clearFilters', () => {
      query = $('search').value = '';
      savedOnly = false;
      $('bookmarks').setAttribute('aria-pressed', 'false');
      list();
      if ($('search').offsetWidth) $('search').focus();
      else $('showList').focus();
    });
  } else if (changed || !$('detail').querySelector('.duel')) detail();
  $('list').innerHTML =
    visible
      .map(({ r, i }) => {
        const clubs = [r.home, r.away]
          .map((t) => `<span class="club">${badge(t)}<span>${esc(t)}</span></span>`)
          .join('');
        return `<div class="fixture"><button class="match ${r === selected ? 'chosen' : ''}" aria-pressed="${r === selected}" data-index="${i}">
   <span class="matchtime"><b>${r.time}${r.live && r.live.kickoff.slice(0, 10) !== date ? '<sup title="次日开球">+1</sup>' : ''}</b><span>${esc(r.league)}</span></span>
   <span class="clubs">${clubs}</span><span class="code">${esc(r.code)}</span></button>
   <button class="star" data-star="${i}" aria-label="关注 ${esc(r.home + ' 对 ' + r.away)}" aria-pressed="${isSaved(r)}">${icon('star', 19)}</button></div>`;
      })
      .join('') ||
    `<div class="empty">${savedOnly ? '当日没有匹配的关注赛事' : '没有匹配的比赛'}</div>`;
}
// Field markings stay circular as the scoreboard changes aspect ratio.
function pitch() {
  const goal = `<svg viewBox="0 0 130 240" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M-4 23H86V217H-4M-4 72H31V168H-4M86 78a48 48 0 0 1 0 84"/>
      <circle cx="61" cy="120" r="2" fill="currentColor"/>
    </svg>`;
  return `<div class="field" aria-hidden="true">${goal}<i></i>${goal}</div>`;
}
function hero(r) {
  const team = (t) => `<div class="team">${badge(t)}<b>${esc(t)}</b></div>`;
  const status = r.done
    ? `<button id="reveal">${reveal ? '隐藏赛果' : '查看赛果'}</button>`
    : r.live
      ? '<span id="phase">' + currentStatus(r) + '</span>'
      : source === 'sample'
        ? '模拟'
        : '未完赛';
  const kickoff = r.live?.kickoff.slice(0, 10) || date;
  return `<div class="headline"><div class="hero">
 ${pitch()}
 <div class="hero-top"><span>${icon('cup', 16)}${esc(r.league)} · ${esc(r.code)}</span>
 ${r.live ? `<button id="daily" aria-label="导出当日分析" title="导出当日分析">${icon('down', 18)}<span>导出分析</span></button>` : ''}</div>
 <div class="duel">${team(r.home)}
 <div class="kick"><span>${prettyDate(kickoff)}</span><strong>${reveal ? r.hg + ' : ' + r.ag : r.time}</strong><div>${status}</div></div>
 ${team(r.away)}</div>
 <div class="timing">${r.live ? '北京时间 · ' + timeStamp(r.live.end) + ' 截止销售' : source === 'epl' ? kickoff.slice(0, 4) + ' 年 · 英国当地时间' : source === 'sample' ? '模拟赛程 · 虚构数据' : kickoff + ' · 本地导入'}</div></div>
 <div class="tabs" role="group" aria-label="比赛视图">${[
   ['forecast', '预测分析'],
   ['form', '球队近况'],
   ['odds', '赔率变化'],
   ['news', '赛事资讯'],
 ]
   .filter(([k]) => r.live || k === 'forecast' || k === 'form')
   .map(([k, v]) => `<button data-panel="${k}" aria-pressed="${panel === k}">${v}</button>`)
   .join('')}</div></div>`;
}
function probabilities(series, labels, r) {
  const symbols = [badge(r.home), '<span class="equal">=</span>', badge(r.away)];
  return `<div class="numbers">${series
    .map(
      (p, i) => `
    <div class="barGroup">
      <div class="ring" aria-hidden="true">
        <svg viewBox="0 0 72 72">
          <circle cx="36" cy="36" r="31" />
          <circle cx="36" cy="36" r="31" pathLength="100" stroke-dasharray="${p * 100} 100"/>
        </svg>${symbols[i]}
      </div>
      <div><span>${labels[i]}</span><strong>${(p * 100).toFixed(1)}<em>%</em></strong></div>
    </div>`,
    )
    .join('')}</div>`;
}
function availableLines(r) {
  if (r.live || !r.info.rates) return r.offers.filter((x) => x.odds).map((x) => x.line);
  return r.line ? [0, r.line] : [0, -1, 1, -2, 2];
}
function forecast(r) {
  const o = r.offers.find((x) => x.line === line) || E.offer(r, line, null);
  const lines = availableLines(r);
  const pick = select(
    'line',
    (lines.length ? lines : [0]).map((n) => [
      n,
      n ? '让球 ' + E.signed(n) + (r.line ? '' : ' · 模拟') : '胜平负',
    ]),
    line,
    '选择玩法',
  );
  const series = o.model || o.base,
    labels = E.labels(line);
  let note = '';
  if (!series) note = hint('没有可用赔率或足够的赛前记录，暂无法估计概率。', true);
  else if (!o.model)
    note = hint(
      r.live && !r.live.quoteAt
        ? '未留存赛前预测，以下赔率不计入模型成绩。'
        : o.dc
          ? '原始模型样本不足，可在下方查看 DC 实验。'
          : r.live?.extra
            ? '已匹配赛事，同赛事历史样本不足，仅展示市场概率。'
            : '赛前样本不足或未匹配，暂无模型预测。',
    );
  else if (!o.base) note = hint('此玩法按比分分布模拟，未参与组合和回测。');
  const chart = series ? probabilities(series, labels, r) : '';
  const ref = !line && r.live?.extra?.reference;
  const row = (title, values) =>
    `<div class="metric"><span>${title}</span>${values.map((x) => `<b>${x}</b>`).join('')}</div>`;
  const comparison = o.base
    ? `<div class="metrics">${row('市场对照', labels)}${row(source === 'jc' ? '竞彩赔率' : '赛前赔率', o.odds.map(num))}${o.model ? row('市场概率', o.base.map(pct)) : ''}${o.dc ? row('DC 实验', o.dc.map(pct)) : ''}${o.blend ? row('融合实验', o.blend.map(pct)) : ''}${o.calibrated ? row('校准实验', o.calibrated.map(pct)) : ''}${o.consensus ? row('国际均价', o.consensus.map(pct)) : ''}${o.ml ? row('机器学习', o.ml.map(pct)) : ''}${o.context ? row('xG 融合', o.context.map(pct)) : ''}${o.panel ? row('四家等权', o.panel.map(pct)) : ''}${ref ? row('单家对照', E.market(ref.latest).map(pct)) : ''}</div>`
    : '';
  const provenance = r.live?.quoteAt
    ? r.live.prediction
      ? ' 赛前存档 v' + esc(r.live.prediction.version) + '。'
      : ' 旧版按赛前存档参数还原。'
    : '';
  const extra =
    provenance +
    (r.live?.quoteAt
      ? ' 当前首选结果的竞彩概率较首次记录变动至少 5 个百分点时提示变动较大。分歧和变价不调整预测。'
      : '') +
    (o.ml
      ? experimentNote('ml') +
        ' 训练样本 ' +
        esc(o.training.n) +
        ' 场，训练截至 ' +
        esc(o.training.through) +
        '。未替换默认预测。'
      : '') +
    (o.context ? experimentNote('context') : '') +
    (o.consensus ? experimentNote('consensus') : '') +
    (o.panel ? experimentNote('panel') : '') +
    (o.dc && r.info.dc
      ? experimentNote('dc') +
        ' 拟合样本 ' +
        r.info.dc.n +
        ' 场，主客队各 ' +
        r.info.dc.games.join(' / ') +
        ' 场。预计进球 ' +
        r.info.dc.rates.map(num).join(' / ') +
        '，低比分相关参数 ρ = ' +
        r.info.dc.rho.toFixed(3) +
        '。'
      : '') +
    (o.blend ? experimentNote('blend') : '') +
    (o.fit
      ? experimentNote('calibrated') + ' 本次使用 ' + o.fit.n + ' 场，指数 ' + o.fit.alpha + '。'
      : '');
  const method = `<details class="method"><summary>${icon('info', 16)}概率说明${icon('chevron', 14)}</summary><p>${o.model ? '模型结合 Elo 和近期进失球，用泊松分布计算各比分的概率。' : ''}市场概率由三项赔率取倒数后归一化。${ref ? '单家对照来自 ' + esc(ref.provider) + ' 的同场胜平负报价。' : ''}${r.live?.quoteAt ? ' 赛前采集于 ' + timeStamp(r.live.quoteAt) + '。' : ''}${extra}</p></details>`;
  return `<div class="card pad prediction"><div class="between"><h2>${o.model ? '赛果预测' : o.base ? '市场概率' : '赛果分析'}${series ? `<small>${o.model ? '模型估算' : '赔率换算'}</small>` : ''}</h2>${pick}</div>${chart}${note}${r.live?.quoteAt && o.base ? evidence(r, o) : ''}${comparison}${r.live?.profile ? profilePanel(r, o) : ''}${method}</div>
 <div class="split">${scores(r)}${strength(r)}</div>`;
}
function strength(r) {
  const elo = (i) => (r.info.games[i] ? Math.round(r.info.elo[i]) : '—');
  const info = r.info,
    form = r.live?.extra?.form;
  const stat = (a, label, b) =>
    `<div class="stat"><b>${a}</b><span>${label}</span><b>${b}</b></div>`;
  return `<section class="card pad"><h2>实力对比</h2>
 ${stat(badge(r.home) + esc(r.home), '球队', esc(r.away) + badge(r.away))}
 ${form ? stat(results(form[0]), '近五场', results(form[1])) : ''}
 ${stat(elo(0), 'Elo 评分', elo(1))}
 ${stat(num(info.rates?.[0]), '预期进球', num(info.rates?.[1]))}
 ${stat(info.games[0], '历史场次', info.games[1])}
 <p class="sub mt">${r.live ? '原始模型取开球月及前两个月已知的同赛事赛果。' : '仅使用此前日期的同联赛赛果。'}预期进球为模型估计。</p></section>`;
}
function scores(r) {
  let chart = '<div class="empty">历史样本不足，暂无比分分布</div>';
  if (r.info.rates) {
    const [h, a] = r.info.rates.map(E.poisson);
    const all = h
        .flatMap((v, i) => a.map((w, j) => ({ i, j, p: v * w })))
        .sort((x, y) => y.p - x.p),
      peak = all[0].p;
    if (grid) {
      const axis = [0, 1, 2, 3, 4, 5];
      const cells = axis
        .map(
          (i) =>
            `<b>${i}</b>` +
            axis
              .map((j) => {
                const p = h[i] * a[j],
                  alpha = Math.round(6 + (94 * p) / peak);
                return `<span class="${alpha > 54 ? 'hot' : ''}" title="${i} : ${j} · ${exact(p)}" style="--level:${alpha}%">${(p * 100).toFixed(1)}</span>`;
              })
              .join(''),
        )
        .join('');
      chart = `<div class="heat"><b></b>${axis.map((i) => '<b>' + i + '</b>').join('')}${cells}</div><small>主队 ↓ 客队 → · 仅列 0 至 5 球，单位 %</small>`;
    } else
      chart =
        '<div class="scores">' +
        all
          .slice(0, 5)
          .map(
            ({ i, j, p }) =>
              `<div><b>${i} : ${j}</b><span><i style="width:${(p / peak) * 100}%"></i></span>${pct(p)}</div>`,
          )
          .join('') +
        '</div><small>按模型概率排序 · 主队在前</small>';
  }
  return `<section class="card pad"><div class="between"><h2>比分分布</h2>${r.info.rates ? `<button id="grid" class="link">${icon(grid ? 'list' : 'grid', 16)}${grid ? '前五名' : '热力图'}</button>` : ''}</div>${chart}</section>`;
}
function detail() {
  const r = selected;
  const active = document.activeElement;
  const restore =
    $('detail').contains(active) && active.tagName === 'BUTTON'
      ? active.dataset.panel
        ? '[data-panel="' + active.dataset.panel + '"]'
        : '#' + active.id
      : null;
  $('detail').innerHTML = hero(r) + (panel === 'forecast' ? forecast(r) : contextPanel(r, panel));
  if (restore) $('detail').querySelector(restore)?.focus({ preventScroll: true });
  click('daily', () =>
    download(date + '-赛前研究.txt', dailyReport(day), 'text/plain;charset=utf-8'),
  );
  click('reveal', () => {
    reveal = !reveal;
    detail();
  });
  click('grid', () => {
    grid = !grid;
    detail();
  });
  ctrl('line', (v) => {
    line = Number(v);
    detail();
  });
  $('detail')
    .querySelectorAll('[data-panel]')
    .forEach(
      (button) =>
        (button.onclick = () => {
          panel = button.dataset.panel;
          detail();
        }),
    );
}
let toastTimeout;
function notify(message) {
  clearTimeout(toastTimeout);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => ($('toast').hidden = true), 3000);
}
function download(name, content, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([type.startsWith('text/csv') ? '\uFEFF' : '', content], { type }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function csv(values) {
  return values
    .map((row) => row.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(','))
    .join('\r\n');
}
function pagination(n, page) {
  const pages = Math.ceil(n / 20);
  return pages <= 1
    ? ''
    : '<div class="page"><button id="prev" class="btn" ' +
        (page ? '' : 'disabled') +
        '>上一页</button>' +
        (page + 1) +
        ' / ' +
        pages +
        '<button id="next" class="btn" ' +
        (page + 1 === pages ? 'disabled' : '') +
        '>下一页</button></div>';
}
function pager(move) {
  for (const [id, dir] of [
    ['prev', -1],
    ['next', 1],
  ])
    click(id, () => {
      move(dir);
      // Keep the newly paged results in view, even below a long review summary.
      const results = $('body').querySelector('.page')?.parentElement;
      if (results) {
        results.tabIndex = -1;
        results.focus({ preventScroll: true });
        results.scrollIntoView({ block: 'start' });
      }
    });
}
const lineTitle = (o) => (o.line ? '让球 ' + E.signed(o.line) : '胜平负');
const pickName = (c) =>
  c.r.home + ' vs ' + c.r.away + ' · ' + lineTitle(c.o) + ' / ' + E.labels(c.o.line)[c.i];
function emptyPairs(eligible) {
  if (source === 'jc' && isStale()) return '快照过期，请刷新数据后再查看组合。';
  if (eligible.length < 2)
    return source === 'jc'
      ? '当前销售日可用的赛前比赛不足两场，请切换日期或刷新数据。'
      : '当天不足两场比赛，请切换日期或数据集。';
  const priced = eligible.filter((r) =>
    r.offers.some((o) => o.odds && (mode === 'all' || (mode === 'hand') === !!o.line)),
  );
  if ([...E.internationalKeys, 'dc', 'blend', 'calibrated'].includes(basis) && priced.length >= 2)
    return '当前玩法可用的' + methods[basis] + '记录不足两场，可切换概率来源。';
  if (basis === 'model' && priced.length >= 2)
    return '该玩法有模型预测的场次不足两场，可切换到「优先模型，缺失用市场」。';
  return '该玩法有完整赔率的场次不足两场，请切换玩法或日期。';
}
function combos() {
  const signature = statusSignature();
  const eligible = source === 'jc' ? day.filter((r) => currentStatus(r) === '赛前') : day;
  const results = E.pairs(eligible, mode, basis, sort, minimum);
  const below = !results.length && minimum && E.pairs(eligible, mode, basis, sort).length;
  comboPage = Math.min(comboPage, Math.max(0, Math.ceil(results.length / 20) - 1));
  const src = (c) => (basis === 'auto' ? (c.o.model ? '模型' : '市场') : methods[basis]);
  const leg = (c) =>
    '<b class="pairTeams">' +
    badge(c.r.home) +
    esc(c.r.home) +
    ' vs ' +
    esc(c.r.away) +
    badge(c.r.away) +
    '</b><small>' +
    lineTitle(c.o) +
    ' · ' +
    E.labels(c.o.line)[c.i] +
    '　' +
    src(c) +
    ' ' +
    pct(c.v) +
    '</small>';
  const controls =
    '<div class="controls">' +
    select(
      'mode',
      [
        ['all', '全部玩法'],
        ['normal', '仅胜平负'],
        ['hand', '仅让球'],
      ],
      mode,
      '玩法',
    ) +
    select(
      'basis',
      [
        ['auto', '优先模型，缺失用市场'],
        ['model', '仅模型概率'],
        ['base', '仅市场概率'],
        ...experiments(mode),
      ],
      basis,
      '概率来源',
    ) +
    select(
      'minimum',
      E.floors.map((v) => [v, v ? '每场 ≥ ' + v + '%' : '每场不限']),
      minimum,
      '每场最低概率',
    ) +
    select(
      'sort',
      [
        ['prob', '联合概率 ↓'],
        ['ev', '理论期望 ↓'],
        ['odds', '组合赔率 ↓'],
      ],
      sort,
      '排序',
    ) +
    (results.length ? btn('export', '导出组合') : '') +
    '</div>';
  const view = results
    .slice(comboPage * 20, comboPage * 20 + 20)
    .map(
      (x, i) =>
        '<tr><td>' +
        (comboPage * 20 + i + 1) +
        '</td><td>' +
        leg(x.left) +
        '</td><td>' +
        leg(x.right) +
        '</td><td class="good">' +
        exact(x.prob) +
        '</td><td>' +
        num(x.odds) +
        '</td><td>' +
        exact(1 / x.odds) +
        '</td><td>' +
        exact(x.ev) +
        '</td></tr>',
    )
    .join('');
  $('body').innerHTML =
    controls +
    hint(
      (source === 'jc' ? '有效赛前场次 ' + eligible.length + ' 场，' : '') +
        (minimum ? '两场各自的所选结果概率均须达到 ' + minimum + '%，' : '') +
        '共 <b>' +
        results.length.toLocaleString() +
        ' 种</b>组合。联合概率假定两场比赛相互独立，实际可能存在关联。' +
        experimentNote(basis),
    ) +
    '<div class="card mt pairs">' +
    (view
      ? table(['排名', '第一场', '第二场', '联合概率', '组合赔率', '平衡概率', '理论期望'], view)
      : empty(
          below
            ? '当日暂无符合条件的组合。没有两场同时达到 ' + minimum + '% 的门槛。'
            : emptyPairs(eligible),
        )) +
    pagination(results.length, comboPage) +
    '</div><p class="sub mt">仅计入赔率完整的玩法。理论期望 = 联合概率 × 组合赔率 − 1。</p>';
  ctrl('minimum', (v) => {
    minimum = Number(v);
    comboPage = 0;
    combos();
  });
  ctrl('mode', (v) => {
    if (v === 'hand' && E.internationalKeys.includes(basis)) {
      basis = 'auto';
      notify('国际报价仅支持胜平负，已切换至优先模型');
    }
    mode = v;
    comboPage = 0;
    combos();
  });
  ctrl('basis', (v) => {
    basis = v;
    if (E.internationalKeys.includes(v)) mode = 'normal';
    comboPage = 0;
    combos();
  });
  ctrl('sort', (v) => {
    sort = v;
    comboPage = 0;
    combos();
  });
  pager((step) => {
    comboPage += step;
    combos();
  });
  click('export', () => {
    // The sales cutoff can pass between the last timer tick and this click.
    if (source === 'jc' && signature !== statusSignature()) {
      checkStatus();
      notify('比赛状态已变化，请核对最新组合后再导出');
      return;
    }
    download(
      date + '-组合.csv',
      csv([
        [
          '日期',
          '第一场',
          '来源一',
          '概率一',
          '第二场',
          '来源二',
          '概率二',
          '联合概率',
          '组合赔率',
          '盈亏平衡概率',
          '理论期望',
        ],
        ...results.map((x) => [
          date,
          pickName(x.left),
          src(x.left),
          x.left.v,
          pickName(x.right),
          src(x.right),
          x.right.v,
          x.prob,
          x.odds,
          1 / x.odds,
          x.ev,
        ]),
      ]),
    );
  });
}
function seasonOf(r) {
  return source === 'epl' ? r.code.slice(0, 4) : r.date.slice(0, 4);
}
function backtest() {
  renderBacktest();
  for (const table of $('body').querySelectorAll('table')) {
    table.classList.add('review');
    const headers = Array.from(table.tHead.rows[0].cells, (cell) => cell.textContent);
    for (const row of table.tBodies[0].rows) {
      for (const cell of row.cells) cell.dataset.label = headers[cell.cellIndex];
    }
  }
}
function renderBacktest() {
  const years = [...new Set(data.rows.map(seasonOf))].reverse();
  const scope = data.rows.filter((r) => season === 'all' || seasonOf(r) === season);
  const b = E.backtest(scope, testMode, testMethod),
    m = b[testMethod].single,
    t = (['ml', 'context'].includes(testMethod) ? b.consensus : b.base).single;
  reviewPage = Math.min(reviewPage, Math.max(0, Math.ceil(b.items.length / 20) - 1));
  const controls =
    '<div class="controls">' +
    select(
      'season',
      [
        ['all', '全部时段'],
        ...years.map((y) => [
          y,
          source === 'epl' ? '20' + y.slice(0, 2) + ' / ' + y.slice(2) + ' 赛季' : y + ' 年',
        ]),
      ],
      season,
      '时间范围',
    ) +
    select(
      'testMode',
      [
        ['normal', '胜平负'],
        ['hand', '让球胜平负'],
      ],
      testMode,
      '回测玩法',
    ) +
    (experiments(testMode).length
      ? select(
          'testMethod',
          [['model', methods.model], ...experiments(testMode)],
          testMethod,
          '对比方法',
        )
      : '') +
    (m
      ? btn('export', '导出单场明细') + (b.model.n ? btn('pairExport', '导出二场明细') : '')
      : '') +
    '</div>';
  $('body').innerHTML = controls;
  ctrl('season', (v) => {
    season = v;
    reviewPage = 0;
    backtest();
  });
  ctrl('testMode', (v) => {
    testMode = v;
    if (v === 'hand' && E.internationalKeys.includes(testMethod)) {
      testMethod = 'model';
      notify('国际报价仅支持胜平负，已切换至原始模型');
    }
    reviewPage = 0;
    backtest();
  });
  ctrl('testMethod', (v) => {
    testMethod = v;
    reviewPage = 0;
    backtest();
  });
  if (testMethod !== 'model')
    $('body').insertAdjacentHTML(
      'beforeend',
      hint(experimentNote(testMethod) + ' 下方模型对比仅统计各方法均有记录的场次。'),
    );
  if (source === 'jc')
    $('body').insertAdjacentHTML(
      'beforeend',
      (testMethod === 'ml'
        ? validationPanel(feed.validation)
        : testMethod === 'context'
          ? formValidationPanel(feed.formValidation, scope)
          : '') +
        studyPanel(scope) +
        reviewPanel(scope, b.items.length),
    );
  if (!m) {
    if (source === 'epl' && testMethod === 'calibrated' && testMode === 'normal') {
      $('body').insertAdjacentHTML(
        'beforeend',
        empty('本赛季尚无校准样本，请选择 2022 / 23 或之后的赛季。'),
      );
      return;
    }
    if (source === 'jc') {
      if (testMethod !== 'model')
        $('body').insertAdjacentHTML(
          'beforeend',
          empty('尚无该实验与原始模型的共同已完赛样本。旧版记录不补算实验结果。'),
        );
      return;
    }
    $('body').insertAdjacentHTML(
      'beforeend',
      empty(
        (testMethod === 'dc' ? 'DC 实验至少需要此前 60 场同联赛比赛，且双方各有 5 场。' : '') +
          '没有可比样本。需要已完赛、有对应三项赔率、主客队此前各有至少 5 场同联赛记录的比赛。' +
          (source === 'epl'
            ? '内置英超数据只包含普通胜平负赔率。'
            : '可切换至英超历史赛程或导入完整历史 CSV。'),
      ),
    );
    return;
  }
  const compare = [
    ['Elo + 泊松', b.model],
    ['市场基准', b.base],
    ...(['ml', 'context'].includes(testMethod) ? [[methods.consensus, b.consensus]] : []),
    ...(testMethod === 'model' ? [] : [[methods[testMethod], b[testMethod]]]),
  ]
    .map(
      ([name, r]) =>
        '<tr><td><b>' +
        name +
        '</b></td><td>' +
        exact(r.single.accuracy) +
        '</td><td>' +
        r.single.loss.toFixed(4) +
        '</td><td>' +
        r.single.brier.toFixed(4) +
        '</td><td>' +
        exact(r.single.roi) +
        '</td><td>' +
        exact(r.accuracy) +
        '</td><td>' +
        exact(r.roi) +
        '</td></tr>',
    )
    .join('');
  const compareText =
    m.loss === t.loss
      ? '持平'
      : m.loss < t.loss
        ? methods[testMethod] + '更低'
        : ['ml', 'context'].includes(testMethod)
          ? '国际均价更低'
          : '市场基准更低';
  const bins = m.bins
    .map(
      (x) =>
        '<tr><td>' +
        x.lower +
        '–' +
        (x.lower + 10) +
        '%</td><td>' +
        x.n +
        '</td><td>' +
        exact(x.prob / x.n) +
        '</td><td>' +
        exact(x.hits / x.n) +
        '</td><td>' +
        (((x.hits - x.prob) * 100) / x.n).toFixed(2) +
        ' 个百分点</td></tr>',
    )
    .join('');
  const recent = [...b.items]
    .reverse()
    .slice(reviewPage * 20, reviewPage * 20 + 20)
    .map(
      (x) =>
        '<tr><td>' +
        x.row.date +
        '</td><td>' +
        esc(x.row.home) +
        ' ' +
        x.row.hg +
        ' : ' +
        x.row.ag +
        ' ' +
        esc(x.row.away) +
        '</td><td>' +
        lineTitle(x) +
        '</td><td>' +
        x[testMethod].map(pct).join(' / ') +
        '</td><td>' +
        x.base.map(pct).join(' / ') +
        '</td><td>' +
        E.labels(x.line)[x.actual] +
        '</td></tr>',
    )
    .join('');
  $('body').insertAdjacentHTML(
    'beforeend',
    cards([
      ['可比场次', m.n.toLocaleString(), '范围内共 ' + scope.length + ' 场'],
      [methods[testMethod] + '命中率', exact(m.accuracy), '每场取概率最高的结果'],
      [
        ['ml', 'context'].includes(testMethod) ? '国际均价命中率' : '市场命中率',
        exact(t.accuracy),
        '同样本 · 赔率归一化',
      ],
      [
        '二场组合样本',
        b.model.n + ' 天',
        b.model.n
          ? '平均预测 ' +
            exact(b[testMethod].meanProbability) +
            ' · 实际 ' +
            exact(b[testMethod].accuracy)
          : '每天各取一组',
      ],
    ]) +
      hint(
        '本期对数损失（Log Loss）比较结果为<b>' +
          compareText +
          '</b>。' +
          (source === 'epl'
            ? '价格取自 Football-Data 英超平均赔率，无法验证中国体彩实际返奖。'
            : source === 'jc'
              ? '仅使用截止前实存的竞彩快照。'
              : '价格来自导入文件，请确认采集时间。') +
          ' 所有收益率仅为历史模拟。',
        m.loss > t.loss,
      ) +
      '<section class="card mt"><div class="pad"><h2>模型与市场对比</h2><p class="sub">对数损失和 Brier 分数越低越好。二场组合只评估至少两场、符合条件的比赛均已结束的日期。</p></div>' +
      table(
        ['方法', '单场命中率', 'Log Loss', 'Brier', '单场模拟 ROI', '二场命中率', '二场模拟 ROI'],
        compare,
      ) +
      '<div class="pad sub">按每次 1 单位等额模拟，每日将各场最高概率选项从高到低排序，取前两场。用两项赔率的乘积计算返还，未计限额、税费及特殊结算。各方法独立选取，可能选择不同的比赛。</div></section>' +
      '<section class="card mt"><div class="pad"><h2>' +
      methods[testMethod] +
      '的概率校准</h2><p class="sub">按每场最高概率分组。小样本的命中率波动很大。</p></div>' +
      table(['预测区间', '场次', '平均预测', '实际命中', '实际 − 预测'], bins) +
      '</section>' +
      '<section class="card mt"><div class="pad"><h2>逐场复盘</h2></div>' +
      table(
        [
          '日期',
          '对阵与赛果',
          '玩法',
          methods[testMethod] + ' · 胜 / 平 / 负',
          '市场 · 胜 / 平 / 负',
          '实际结果',
        ],
        recent,
      ) +
      pagination(m.n, reviewPage) +
      '</section>',
  );
  click('export', () =>
    download(
      '单场回测.csv',
      csv([
        [
          '日期',
          '编号',
          '主队',
          '客队',
          '比分',
          '让球',
          '模型胜',
          '模型平',
          '模型负',
          '市场胜',
          '市场平',
          '市场负',
          '胜赔',
          '平赔',
          '负赔',
          '实际结果',
          '采集时间',
          '预测来源',
          '比较方法',
          '比较胜',
          '比较平',
          '比较负',
          '校准样本',
          '校准指数',
          'DC 样本',
          'DC 主队进球率',
          'DC 客队进球率',
          'DC 相关参数',
          'DC 截止日（不含）',
          ...(['ml', 'context'].includes(testMethod)
            ? ['国际均价胜', '国际均价平', '国际均价负', '训练截止日', '训练场次']
            : []),
        ],
        ...b.items.map((x) => [
          x.row.date,
          x.row.code,
          x.row.home,
          x.row.away,
          x.row.hg + ':' + x.row.ag,
          x.line,
          ...x.model,
          ...x.base,
          ...x.odds,
          E.labels(x.line)[x.actual],
          x.row.live?.quoteAt,
          x.row.live ? x.row.live.prediction?.version || '旧版参数还原' : '历史模拟',
          methods[testMethod],
          ...x[testMethod],
          x.fit?.n,
          x.fit?.alpha,
          x.row.info.dc?.n,
          x.row.info.dc?.rates[0],
          x.row.info.dc?.rates[1],
          x.row.info.dc?.rho,
          x.row.info.dc?.cutoff,
          ...(['ml', 'context'].includes(testMethod)
            ? [
                ...x.consensus,
                ...(testMethod === 'ml'
                  ? [x.training.through, x.training.n]
                  : [x.row.live.profile.through, x.row.live.profile.trainN]),
              ]
            : []),
        ]),
      ]),
    ),
  );
  click('pairExport', () =>
    download(
      '二场回测.csv',
      csv([
        ['日期', '方法', '第一场', '第二场', '联合概率', '组合赔率', '净变化'],
        ...[
          ...new Set([
            'model',
            'base',
            testMethod,
            ...(['ml', 'context'].includes(testMethod) ? ['consensus'] : []),
          ]),
        ].flatMap((k) =>
          b[k].records.map((p) => [
            p.left.r.date,
            k,
            pickName(p.left),
            pickName(p.right),
            p.prob,
            p.odds,
            p.hit ? p.odds - 1 : -1,
          ]),
        ),
      ]),
    ),
  );
  pager((step) => {
    reviewPage += step;
    backtest();
  });
}
function manage() {
  const rows = data.rows;
  $('body').innerHTML =
    cards([
      ['当前数据', rows.length.toLocaleString() + ' 场', names[source]],
      ['已完赛', rows.filter((r) => r.done).length, '已填写双方进球数'],
      ['胜平负', rows.filter((r) => r.normal).length, '含完整三项赔率'],
      ['让球胜平负', rows.filter((r) => r.hand).length, '含让球数和三项赔率'],
    ]) +
    '<div class="card pad"><div class="between"><h2>数据来源</h2>' +
    btn('save', '导出当前 CSV') +
    '</div><p class="sub mt">' +
    rows[0].date +
    ' 至 ' +
    rows.at(-1).date +
    '</p><p class="mt">' +
    {
      jc: '竞彩足球赛程、过关赔率、截止时间和赛果来自 <a href="https://trade.500.com/jczq/" target="_blank" rel="noreferrer">500 彩票网</a> 的第三方公开页面，非官方接口。赛前战绩和单家对照来自 ESPN。国际均价及四家机构的赛前报价来自 Football-Data，按批次更新。按联赛、主客队 ID 和开球时刻匹配，未匹配时保留原始数据。数据可能延迟，请以官方公告为准。',
      sample: '4 场虚构比赛，展示部分玩法未开售时的计算方式。所有队名、时间和赔率均为示例。',
      custom:
        '由你导入的 CSV。请确保同一支球队名称一致，日期为同一时区，且赔率在赛前已公开。刷新后需要重新导入，建议保留文件。',
      epl: '来自 <a href="https://www.football-data.co.uk/englandm.php" target="_blank" rel="noreferrer">Football-Data.co.uk</a> 英格兰顶级联赛 E0，包含 2019/20 至 2025/26 七个完整赛季，联网同步版可追加当季已完赛记录。比赛时间为英国当地时间，比分取 FTHG / FTAG，赔率取 AvgH / AvgD / AvgA，无体彩让球数据。',
    }[source] +
    '</p><div class="mt">' +
    hint(
      source === 'jc'
        ? '当前页展示生成时的快照。运行同步服务可定时更新，重新载入页面查看。CSV 只含场次、赔率和比分，不含已保存的预测与实际开球日。'
        : '这是离线研究版，不自动更新赛程。切换数据集不会合并历史记录。要分析新赛程，请将同一联赛的历史比分与新比赛放入同一个 CSV 文件。',
    ) +
    '</div></div>' +
    '<div class="card pad mt"><h2>方法与限制</h2><details open><summary>市场概率与模型概率如何得到？</summary><p>市场基准取三项赔率的倒数再归一化。模型先计算带主场优势的 Elo 评分，再结合按每场 0.95 衰减的近期进失球和联赛均值，估计两队进球率。以独立泊松分布生成 0–24 球的比分矩阵，按净胜球加主队让球数汇总。原始模型与 DC 实验均不使用赔率拟合。DC 实验按联赛独立估计攻防参数，历史赛果的权重每 150 天减半。融合实验单独使用市场概率。</p></details>' +
    '<details><summary>回测如何避免使用未来赛果？</summary><p>先预测同一天的所有比赛，之后才更新双方实力和联赛均值。选择某个赛季只改变评估窗口，沿用之前的历史。每队至少 5 场才生成模型概率。首次预测的参数为预设值，未单独做概率再校准。无赔率场次仅更新历史，不参与对照。</p></details>' +
    '<details><summary>还存在哪些局限？</summary><p>对赔率没有精确采集时间，无法重建特定开售时点。未纳入首发、伤停、新闻和跨联赛实力。单场理论期望与组合理论期望都依赖概率估计。历史模拟不能保证未来收益。</p></details></div>';
  click('save', () => download(source + '.csv', datasets[source]));
}
function formMarkup() {
  const captions = [
    '比赛日期',
    '时间',
    '联赛',
    '编号',
    '主队',
    '客队',
    '主胜',
    '平局',
    '客胜',
    '主队让球',
    '让胜',
    '让平',
    '让负',
    '主队进球',
    '客队进球',
  ];
  const hints = [
    '',
    '',
    '英超',
    'DEMO001',
    '球队名称',
    '球队名称',
    '2.10',
    '3.30',
    '3.00',
    '-1',
    '4.20',
    '3.60',
    '1.62',
    '赛后填',
    '赛后填',
  ];
  const fields = E.fields.map(
    (k, i) =>
      '<label>' +
      captions[i] +
      '<input name="' +
      k +
      '" type="' +
      (i === 0 ? 'date' : i === 1 ? 'time' : 'text') +
      '" ' +
      (i < 6 ? 'required' : '') +
      ' ' +
      (i >= 6 && i !== 9 ? 'inputmode="decimal"' : '') +
      ' placeholder="' +
      hints[i] +
      '"></label>',
  );
  return (
    '<details id="entry"><summary>逐场录入</summary><form id="game"><div class="formgrid">' +
    fields.slice(0, 6).join('') +
    '</div>' +
    '<div class="formgrid triple">' +
    fields.slice(6, 9).join('') +
    '</div><div class="formgrid">' +
    fields.slice(9).join('') +
    '</div>' +
    '<div class="between mt"><span id="entryStatus" role="status" class="sub">空白玩法请整组留空</span><button type="submit" class="btn">添加到下方表格</button></div></form></details>'
  );
}
function setupEntry(onAdded) {
  const form = $('game'),
    fields = form.elements;
  fields.namedItem('date').value = date;
  let baseline = new FormData(form);
  const changed = () => E.fields.some((k) => fields.namedItem(k).value !== baseline.get(k));
  form.onsubmit = (e) => {
    e.preventDefault();
    const row = E.fields.map((k) => fields.namedItem(k).value.trim());
    const newText = ($('csv').value.trim() || E.fields.join(',')) + '\n' + csv([row]);
    try {
      const count = E.parse(newText).length;
      $('csv').value = newText;
      $('csv').scrollTop = $('csv').scrollHeight;
      $('entryStatus').textContent = '已添加，共 ' + count + ' 场';
      onAdded();
      E.fields.slice(3).forEach((k) => (fields.namedItem(k).value = ''));
      baseline = new FormData(form);
      fields.namedItem('code').focus();
    } catch (err) {
      $('entryStatus').textContent = err.message;
    }
  };
  return changed;
}

function importDialog() {
  const dialog = $('dialog');
  dialog.innerHTML =
    '<div class="between"><h2>导入本地数据</h2><button aria-label="关闭" id="close">' +
    icon('x', 22) +
    '</button></div>' +
    '<p class="sub mt">可逐场录入或上传 UTF-8 CSV。可打开截图对照录入，图片仅在本机显示，需手工核对和填写数字。</p>' +
    '<div class="row mt"><label class="btn" for="file">' +
    icon('up') +
    '选择 CSV</label><input type="file" id="file" accept=".csv,text/csv"><label for="image" class="btn">' +
    icon('ball') +
    '对照截图</label><input type="file" id="image" accept="image/jpeg,image/png,image/webp">' +
    btn('template', '下载模板') +
    '</div>' +
    '<img id="reference" alt="本地对照截图" hidden>' +
    formMarkup() +
    '<div class="between mt"><strong>CSV 数据</strong><button class="btn" id="append">载入当前数据集</button></div><textarea class="mt" id="csv" wrap="off" aria-label="CSV 数据" spellcheck="false"></textarea>' +
    '<p class="sub">前六列为日期、时间、联赛、编号、主队、客队。h / d / a 为普通胜平负赔率，line 为主队让球数，rh / rd / ra 为让球赔率，hg / ag 为主客进球。未开售的玩法整组三列留空，未完赛的比分留空。</p><div id="error" role="alert"></div>' +
    '<div class="between"><small>仅在本次页面会话中保留</small><button class="primary" id="apply">校验并分析</button></div>';
  const initial = datasets.custom || E.fields.join(',') + '\n';
  const editor = $('csv');
  editor.value = initial;
  const original = editor.value; // textareas normalize CRLF
  let reading = false;
  let readError = '';
  const report = (message) => {
    $('error').textContent = message;
    if (message) $('error').scrollIntoView({ block: 'nearest' });
  };
  const edited = () => {
    readError = '';
    report('');
  };
  editor.oninput = edited;
  const hasEntry = setupEntry(edited);
  const dirty = () => hasEntry() || editor.value !== original;
  const discard = () => !dirty() || confirm('尚有未保存的录入，确定放弃并关闭？');
  const beforeUnload = (event) => {
    if (!dialog.open || !dirty()) return;
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('beforeunload', beforeUnload);
  let readId = 0;
  let imageURL;
  const replaceCSV = (text) => {
    if (
      editor.value !== original &&
      editor.value.trim() &&
      !confirm('确定替换编辑区中未保存的 CSV 内容？')
    )
      return;
    editor.value = text;
    editor.scrollTop = editor.scrollHeight;
    edited();
  };
  click('append', () => replaceCSV(datasets[source]));
  click('template', () => download('竞彩模板.csv', datasets.sample));
  click('close', () => {
    if (discard()) dialog.close();
  });
  dialog.oncancel = (e) => {
    if (!discard()) e.preventDefault();
  };
  $('file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const id = ++readId;
    const active = () => dialog.open && editor.isConnected && id === readId;
    const loading = (flag) => {
      reading = flag;
      $('apply').disabled =
        $('append').disabled =
        $('game').querySelector('button').disabled =
          flag;
    };
    loading(true);
    try {
      if (file.size > 5e6) {
        readError = '文件大小不能超过 5 MB。';
        return;
      }
      const bytes = await file.arrayBuffer();
      if (!active()) return;
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!text.trim()) {
        readError = '文件是空的，请选择包含比赛记录的 CSV。';
        return;
      }
      replaceCSV(text);
    } catch {
      if (active()) readError = '文件读取失败，请另存为 UTF-8 编码的 CSV。';
    } finally {
      if (active()) {
        loading(false);
        if (readError) report(readError + ' 编辑区未被替换，可重新选择文件或手动编辑。');
      }
    }
  };
  $('image').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = URL.createObjectURL(file);
    const reference = $('reference');
    reference.onerror = () => {
      if (!reference.isConnected) return;
      reference.hidden = true;
      report('截图无法显示，请选择有效的 PNG、JPEG 或 WebP 图片。');
    };
    report(readError);
    reference.src = imageURL;
    reference.hidden = false;
  };
  dialog.addEventListener('close', function cleanup() {
    if (dialog.open && editor.isConnected) return;
    dialog.removeEventListener('close', cleanup);
    window.removeEventListener('beforeunload', beforeUnload);
    if (imageURL) URL.revokeObjectURL(imageURL);
    if (editor.isConnected) dialog.innerHTML = '';
    checkStatus();
  });
  click('apply', () => {
    if (reading) return;
    if (readError) {
      report(readError + ' 请重新选择文件或手动编辑后再分析。');
      return;
    }
    if (hasEntry()) {
      $('entry').open = true;
      $('error').textContent = '仍有未添加的比赛，请先点击「添加到下方表格」。';
      $('entryStatus').textContent = $('error').textContent;
      $('entryStatus').scrollIntoView({ block: 'center' });
      return;
    }
    const text = $('csv').value;
    try {
      cache.custom = E.run(text);
    } catch (e) {
      report(e.message);
      return;
    }
    datasets.custom = text;
    load('custom');
    const imported = new Set(data.rows.map(matchKey));
    for (const key of saved)
      if (key.startsWith('["custom",') && !imported.has(key)) saved.delete(key);
    section = 0;
    dialog.close();
    render();
    $('nav').querySelector('[aria-current]').focus({ preventScroll: true });
    window.scrollTo(0, 0);
    notify('已导入 ' + data.rows.length + ' 场比赛');
  });
  dialog.showModal();
}
$('import').innerHTML = icon('up') + '<span>导入数据</span>';
click('import', importDialog);
function restoreRefresh() {
  if (source !== 'jc') return;
  const state = history.state;
  const view = state?.pitchReload;
  if (!view) return;
  try {
    delete state.pitchReload;
    history.replaceState(state, '');
  } catch {
    return;
  }
  if (Number.isInteger(view.section) && pages[view.section]) section = view.section;
  if (['normal', 'hand'].includes(view.testMode)) testMode = view.testMode;
  if (data.rows.some((r) => seasonOf(r) === view.season)) season = view.season;
  const validPage = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
  reviewPage = validPage(view.reviewPage);
  if (['model', ...experiments(testMode).map((x) => x[0])].includes(view.testMethod))
    testMethod = view.testMethod;
  if (!data.days.has(view.date)) return;
  chooseDay(view.date);
  if (['all', 'hand', 'normal'].includes(view.mode)) mode = view.mode;
  if (E.floors.includes(view.minimum)) minimum = view.minimum;
  if (['base', 'model', 'auto', ...experiments(mode).map((x) => x[0])].includes(view.basis))
    basis = view.basis;
  if (['prob', 'ev', 'odds'].includes(view.sort)) sort = view.sort;
  comboPage = validPage(view.comboPage);
  savedOnly = view.savedOnly === true;
  const i = day.findIndex((r) => matchKey(r) === view.match);
  if (i < 0) return;
  choose(i);
  if (['forecast', 'form', 'news', 'odds'].includes(view.panel)) panel = view.panel;
  if (availableLines(selected).includes(view.line)) line = view.line;
  grid = view.grid === true;
}
load(source);
restoreRefresh();
render();

// A tab may stay open across the sales deadline or past snapshot expiry.
function statusSignature() {
  if (source !== 'jc') return '';
  return [isStale(), ...day.map(currentStatus)].join('|');
}
function checkStatus() {
  if (source !== 'jc' || document.hidden || $('dialog').open) return;
  const key = statusSignature();
  if (key === phaseKey) return;
  phaseKey = key;
  const sync = document.querySelector('.sync');
  if (sync) {
    const old = isStale();
    sync.classList.toggle('old', old);
    sync.querySelector('span').textContent = old
      ? '快照过期'
      : timeStamp(feed.updated).slice(-5) + ' 更新';
  }
  if ($('phase')) $('phase').textContent = currentStatus(selected);
  if (section === 1) {
    const { id } = document.activeElement;
    combos();
    if (id) $(id)?.focus({ preventScroll: true });
  }
}
if (feed) {
  setInterval(checkStatus, 30000);
  document.addEventListener('visibilitychange', checkStatus);
  window.addEventListener('pageshow', checkStatus);
}
