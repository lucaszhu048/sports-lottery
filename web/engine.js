'use strict';
const Engine = (() => {
  const DC = typeof module !== 'undefined' ? require('./dixon-coles') : DixonColes;
  const fields = 'date,time,league,code,home,away,h,d,a,line,rh,rd,ra,hg,ag'.split(',');
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const normalize = (xs) => xs.map((x) => x / sum(xs));
  const market = (odds) => normalize(odds.map((x) => 1 / x));
  const indexMax = (p) => p.indexOf(Math.max(...p));
  const result = (diff) => (diff > 0 ? 0 : diff === 0 ? 1 : 2);
  const labels = (line) => (line ? ['让胜', '让平', '让负'] : ['主胜', '平局', '客胜']);
  const signed = (n) => (n > 0 ? '+' + n : String(n));

  // CSV dialect: UTF-8, single-line fields with optional double quotes.
  function readLine(s) {
    const values = [];
    let word = '',
      quoted = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') {
        if (quoted && s[i + 1] === '"') {
          word += '"';
          i++;
        } else quoted = !quoted;
      } else if (!quoted && s[i] === ',') {
        values.push(word.trim());
        word = '';
      } else word += s[i];
    }
    if (quoted) throw Error('引号未闭合');
    return [...values, word.trim()];
  }
  function parse(text) {
    const lines = text.trim().split(/\r?\n/);
    if (readLine(lines[0]).join(',') !== fields.join(','))
      throw Error('表头不符，请按模板填写 15 列');
    const seen = new Set(),
      ids = new Set(),
      rows = [],
      counts = new Map();
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      try {
        const cells = readLine(lines[i]);
        if (cells.length !== fields.length) throw Error('应为 15 列，空字段也请保留逗号');
        const r = Object.fromEntries(fields.map((k, j) => [k, cells[j]]));
        if (
          !/^\d{4}-\d\d-\d\d$/.test(r.date) ||
          !Number.isFinite(Date.parse(r.date)) ||
          new Date(r.date).toISOString().slice(0, 10) !== r.date
        )
          throw Error('日期无效');
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) throw Error('时间应为 HH:mm');
        if (
          cells.slice(2, 6).some((v) => !v || v.length > 50 || /^[=+@-]/.test(v)) ||
          r.home === r.away
        )
          throw Error('请检查联赛、编号及主客队名');
        const key = JSON.stringify([r.date, r.home, r.away]),
          id = r.date + '|' + r.code;
        if (seen.has(key) || ids.has(id)) throw Error('同日比赛或编号重复');
        seen.add(key);
        ids.add(id);
        const odds = (values) => {
          if (values.every((v) => !v)) return null;
          if (!values.every((v) => /^\d+(\.\d+)?$/.test(v) && +v > 1 && +v <= 1000))
            throw Error('每个玩法需填齐三个大于 1 的有效赔率，或全部留空');
          return values.map(Number);
        };
        r.normal = odds(cells.slice(6, 9));
        r.hand = odds(cells.slice(10, 13));
        if (r.line && !/^[+-]?[1-9]$/.test(r.line))
          throw Error('主队让球须为非零整数，范围 -9 到 +9');
        r.line = Number(r.line);
        if (r.hand && !r.line) throw Error('缺少主队让球数');
        r.done = !!(r.hg || r.ag);
        if (r.done && ![r.hg, r.ag].every((v) => /^\d{1,2}$/.test(v)))
          throw Error('比分应为两个非负整数或全部留空');
        if (!r.done && !r.hand && !r.normal) throw Error('没有可分析的赔率或赛果');
        counts.set(r.date, (counts.get(r.date) || 0) + 1);
        if (counts.get(r.date) > 100 || rows.length >= 20000)
          throw Error('每日至多 100 场，每次至多 20000 场');
        rows.push(r);
      } catch (e) {
        throw Error('第 ' + (i + 1) + ' 行 · ' + e.message);
      }
    }
    if (!rows.length) throw Error('请至少填写一场比赛');
    return rows.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }

  function poisson(rate) {
    const ps = [Math.exp(-rate)];
    for (let i = 1; i <= 24; i++) ps.push((ps[i - 1] * rate) / i);
    return normalize(ps);
  }
  function distribution(rates, line, rho = 0) {
    const [a, b] = rates.map(poisson),
      p = [0, 0, 0];
    for (let i = 0; i < a.length; i++)
      for (let j = 0; j < b.length; j++)
        p[result(i - j + line)] += a[i] * b[j] * (rho ? DC.tau(i, j, rates[0], rates[1], rho) : 1);
    return p;
  }
  function predict(h, a, homeAvg, awayAvg) {
    const info = { elo: [h.elo, a.elo], games: [h.n, a.n] };
    if (Math.min(h.n, a.n) < 5) return info;
    // Shrink recent goals towards the league prior before adding a separate Elo estimate.
    const avg = (homeAvg + awayAvg) / 2;
    const ratio = (team, field) => (team[field] + 8 * avg) / ((team.weight + 8) * avg);
    const gap = (h.elo - a.elo) / 800;
    const limit = (x) => Math.max(0.15, Math.min(5, x));
    const rates = [homeAvg, awayAvg].map((base, i) => {
      const [attack, defense] = i ? [a, h] : [h, a];
      const form = ratio(attack, 'scored') * ratio(defense, 'allowed');
      const strength = Math.exp(i ? -gap : gap);
      return limit(base * Math.pow(form, 0.6) * Math.pow(strength, 0.4));
    });
    return { ...info, rates };
  }
  function update(t, gf, ga, change) {
    t.elo += change;
    t.n++;
    t.weight = t.weight * 0.95 + 1;
    t.scored = t.scored * 0.95 + gf;
    t.allowed = t.allowed * 0.95 + ga;
  }
  function offer(row, line, odds) {
    const model = row.info.rates ? distribution(row.info.rates, line) : null;
    const base = odds ? market(odds) : null;
    const dc = odds && row.info.dc ? distribution(row.info.dc.rates, line, row.info.dc.rho) : null;
    return {
      line,
      odds,
      model,
      base,
      ...(dc ? { dc } : {}),
      actual: row.done ? result(row.hg - row.ag + line) : null,
    };
  }
  // Version the raw model and experimental formulas together. Never refit a past quote.
  const version = '0.7.0';
  const minTraining = 300;
  const calibrate = (p, alpha) => normalize(p.map((v) => v ** alpha));
  function fitPower(past) {
    if (past.length < minTraining) return null;
    let best = { alpha: 1, loss: Infinity };
    for (let i = 10; i <= 40; i++) {
      const alpha = i / 20;
      let loss = 0;
      for (const { model, actual } of past)
        loss -= Math.log(Math.max(1e-15, calibrate(model, alpha)[actual]));
      if (loss < best.loss) best = { alpha, loss };
    }
    return { alpha: best.alpha, n: past.length };
  }
  function compare(o, fit) {
    if (o.model && o.base) {
      o.blend = o.base.map((v, i) => 0.8 * v + 0.2 * o.model[i]);
      if (fit) {
        o.fit = fit;
        o.calibrated = calibrate(o.model, fit.alpha);
      }
    }
    return o;
  }

  // Run this on the whole chronological EPL dataset before applying a season filter.
  // Fit once per match day, using strictly earlier dates in the same competition.
  function rollingDC(data) {
    const leagues = new Map();
    for (const [date, batch] of data.days) {
      const fits = new Map();
      for (const r of batch) {
        if (!leagues.has(r.league)) leagues.set(r.league, []);
        if (!fits.has(r.league)) {
          const past = leagues.get(r.league);
          const start = new Date(Date.parse(date) - DC.lookback * 86400000)
            .toISOString()
            .slice(0, 10);
          while (past.length && past[0][0] < start) past.shift();
          fits.set(r.league, DC.fit(past, date));
        }
        const estimate = fits.get(r.league)?.(r.home, r.away);
        if (!estimate) continue;
        r.info.dc = estimate;
        for (const o of r.offers)
          if (o.odds) o.dc = distribution(estimate.rates, o.line, estimate.rho);
      }
      for (const r of batch)
        if (r.done) leagues.get(r.league).push([date, r.home, r.away, +r.hg, +r.ag]);
    }
    return data;
  }
  function epl(csv) {
    const data = rollingDC(run(csv)),
      seasons = new Map(),
      past = [];
    for (const r of data.rows) {
      const season = r.code.slice(0, 4);
      if (!seasons.has(season)) seasons.set(season, []);
      seasons.get(season).push(r.offers[0]);
    }
    let completed = 0;
    for (const current of seasons.values()) {
      const fit = completed >= 3 ? fitPower(past) : null;
      for (const o of current) compare(o, fit);
      past.push(...current.filter((o) => o.model && o.base && o.actual !== null));
      completed++;
    }
    return data;
  }

  const floors = [0, 50, 55, 60, 65];
  const internationalKeys = ['consensus', 'panel', 'ml', 'context'];
  function international(o, source) {
    const valid = (a) =>
      Array.isArray(a) &&
      a.length === 3 &&
      a.every((v) => Number.isFinite(v) && v > 1 && v <= 1000);
    if (o.line || !valid(source?.avg)) return;
    o.consensus = market(source.avg);
    const prices = ['B365', 'BW', 'BFD', 'BV'].map((k) => source.books?.[k]);
    if (!prices.every(valid)) return;
    const probabilities = prices.map(market);
    o.panel = [0, 1, 2].map((i) => sum(probabilities.map((p) => p[i])) / 4);
    const top = indexMax(o.consensus);
    const votes = probabilities.map((p) => p[top]);
    o.spread = Math.max(...votes) - Math.min(...votes);
    o.agree = probabilities.filter((p) => indexMax(p) === top).length;
  }

  // Independent denominators: these summaries do not require a second model.
  function study(rows, mode, key) {
    const single = [],
      leagues = new Map(),
      days = new Map(),
      times = new Map();
    const pick = (offers) =>
      offers?.find((o) => o.odds && !!o.line === (mode === 'hand') && o[key]);
    const add = (map, group, item) => {
      if (!map.has(group)) map.set(group, []);
      map.get(group).push(item);
    };
    for (const r of rows) {
      const live = r.live;
      if (!live?.quoteAt) continue;
      const batch = live.batch;
      const b = pick(batch?.offers);
      if (b) add(days, r.date, { r, at: batch.at, o: b, p: Math.max(...b[key]) });
      if (!r.done) continue;
      const settle = (o) => ({ ...o, actual: result(r.hg - r.ag + o.line) });
      const latest = pick(live.prediction?.offers);
      if (latest) {
        const item = settle(latest);
        single.push(item);
        add(leagues, r.league, item);
      }
      for (const h of [24, 6, 1]) {
        const frozen = pick(live.checkpoints?.[h]?.offers);
        if (frozen) add(times, h, settle(frozen));
      }
    }
    const groups = (map) =>
      Array.from(map, ([label, items]) => ({ label, ...metrics(items, key) }));
    const thresholds = floors.map((min) => ({ min, n: 0, hits: 0, pending: 0, prob: 0 }));
    for (const batch of days.values()) {
      if (batch.length < 2 || new Set(batch.map((x) => x.at)).size !== 1) continue;
      // Rank all available matches before inspecting settlement. No substitution.
      const top = batch.sort((a, b) => b.p - a.p).slice(0, 2);
      for (const t of thresholds) {
        if (top[1].p < t.min / 100) continue;
        if (!top.every((x) => x.r.done)) {
          t.pending++;
          continue;
        }
        t.n++;
        t.prob += top[0].p * top[1].p;
        if (top.every(({ r, o }) => indexMax(o[key]) === result(r.hg - r.ag + o.line))) t.hits++;
      }
    }
    return {
      single: metrics(single, key),
      leagues: groups(leagues),
      times: groups(times).sort((a, b) => b.label - a.label),
      thresholds,
    };
  }

  function freeze(rows, settled) {
    const key = (r, line) => JSON.stringify([r.league, Boolean(line)]);
    const groups = new Map(),
      fits = new Map();
    for (const r of settled) {
      if (!r.done || r.live.prediction?.version !== version || !r.live.quoteAt) continue;
      for (const o of r.offers) {
        if (!o.base || !o.model) continue;
        const k = key(r, o.line);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(o);
      }
    }
    return rows.map((r) => {
      const offers = [];
      for (const [line, odds] of [
        [0, r.normal],
        [r.line, r.hand],
      ]) {
        if (!odds) continue;
        const k = key(r, line);
        if (!fits.has(k)) fits.set(k, fitPower(groups.get(k) || []));
        const o = offer({ info: r.info || {} }, line, odds);
        international(o, r.international);
        const profile = r.profile;
        if (
          o.consensus &&
          profile?.schema === 'form-1' &&
          profile.through < r.kickoff?.slice(0, 10) &&
          profile.asOf < r.kickoff?.slice(0, 10)
        ) {
          const { context, upset } = profile;
          if (
            Array.isArray(context) &&
            context.length === 3 &&
            context.every((v) => Number.isFinite(v) && v > 0 && v < 1) &&
            Math.abs(sum(context) - 1) < 1e-9
          ) {
            o.context = context.slice();
          }
          const i = indexMax(o.consensus);
          if (
            i !== 1 &&
            o.consensus[i] >= 0.5 &&
            upset?.index === i &&
            Number.isFinite(upset.prob) &&
            upset.prob > 0 &&
            upset.prob < 1
          ) {
            o.upset = { index: i, prob: upset.prob, base: 1 - o.consensus[i] };
          }
        }
        const learned = r.ml?.probability;
        if (
          o.consensus &&
          r.ml?.schema === 'residual-1' &&
          Array.isArray(learned) &&
          learned.length === 3 &&
          learned.every((v) => Number.isFinite(v) && v > 0 && v < 1) &&
          Math.abs(sum(learned) - 1) < 1e-9
        ) {
          o.ml = learned.slice();
          o.training = { schema: r.ml.schema, through: r.ml.through, n: r.ml.n };
        }
        offers.push(compare(o, fits.get(k)));
      }
      return { version, offers };
    });
  }

  function restore(rows, snapshot) {
    for (const r of rows) {
      const m = snapshot.matches[r.date + '|' + r.code];
      r.live = m;
      r.info = m.quoteAt && m.info ? m.info : { elo: [1500, 1500], games: [0, 0] };
      r.offers = [];
      const markets = [[0, r.normal]];
      if (r.line && r.hand) markets.push([r.line, r.hand]);
      for (const [line, odds] of markets) {
        const saved = m.quoteAt && m.prediction;
        if (!saved || !odds) {
          // Legacy snapshots store only rates. No retrospective experimental outputs.
          const legacy = offer(r, line, odds);
          delete legacy.dc;
          r.offers.push(legacy);
          continue;
        }
        const o = saved.offers.find((x) => x.line === line);
        if (!o || !odds.every((price, i) => o.odds[i] === price))
          throw Error('赛前存档与赔率不一致');
        r.offers.push({ ...o, actual: r.done ? result(r.hg - r.ag + line) : null });
      }
    }
    rows.sort((a, b) => a.live.kickoff.localeCompare(b.live.kickoff));
    const days = new Map();
    for (const r of rows) {
      if (!days.has(r.date)) days.set(r.date, []);
      days.get(r.date).push(r);
    }
    return { rows, days };
  }
  function run(csv) {
    const days = new Map(),
      leagues = new Map(),
      rows = parse(csv);
    for (const r of rows) {
      if (!days.has(r.date)) days.set(r.date, []);
      days.get(r.date).push(r);
    }
    for (const batch of days.values()) {
      // Do not update any team until the entire day has been forecast.
      for (const r of batch) {
        if (!leagues.has(r.league))
          leagues.set(r.league, { teams: new Map(), n: 50, h: 75, a: 60 });
        const l = leagues.get(r.league);
        const team = (name) => {
          if (!l.teams.has(name))
            l.teams.set(name, { n: 0, elo: 1500, weight: 0, scored: 0, allowed: 0 });
          return l.teams.get(name);
        };
        r.info = predict(team(r.home), team(r.away), l.h / l.n, l.a / l.n);
        r.offers = [offer(r, 0, r.normal)];
        if (r.line) r.offers.push(offer(r, r.line, r.hand));
      }
      for (const r of batch.filter((r) => r.done)) {
        const l = leagues.get(r.league),
          h = l.teams.get(r.home),
          a = l.teams.get(r.away);
        const expected = 1 / (1 + 10 ** ((a.elo - h.elo - 60) / 400));
        const change = 20 * ((Math.sign(r.hg - r.ag) + 1) / 2 - expected);
        update(h, +r.hg, +r.ag, change);
        update(a, +r.ag, +r.hg, -change);
        l.n++;
        l.h += Number(r.hg);
        l.a += Number(r.ag);
      }
    }
    return { days, rows };
  }

  function choices(r, mode, source) {
    return r.offers
      .filter((o) => o.odds && (mode === 'all' || (mode === 'hand') === !!o.line))
      .flatMap((o) => {
        const p = source === 'auto' ? o.model || o.base : o[source];
        return p
          ? p.map((v, i) => ({
              r,
              o,
              i,
              v,
              price: o.odds[i],
              hit: o.actual === null ? null : o.actual === i,
            }))
          : [];
      });
  }
  function pair(left, right) {
    const prob = left.v * right.v,
      odds = left.price * right.price;
    return {
      left,
      right,
      prob,
      odds,
      ev: prob * odds - 1,
      hit: left.hit === null || right.hit === null ? null : left.hit && right.hit,
    };
  }
  function pairs(rows, mode = 'all', source = 'auto', sort = 'prob', minimum = 0) {
    const options = rows.map((r) => choices(r, mode, source).filter((x) => x.v >= minimum / 100)),
      out = [];
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++) {
        if (rows[i].date !== rows[j].date) continue;
        for (const a of options[i]) for (const b of options[j]) out.push(pair(a, b));
      }
    return out.sort((a, b) => b[sort] - a[sort]);
  }
  function metrics(items, key) {
    if (!items.length) return null;
    const bins = Array.from({ length: 10 }, (_, i) => ({ lower: i * 10, n: 0, hits: 0, prob: 0 }));
    let loss = 0,
      brier = 0,
      hits = 0,
      net = 0;
    for (const item of items) {
      const p = item[key],
        i = indexMax(p),
        hit = Number(i === item.actual);
      hits += hit;
      net += hit * item.odds[i] - 1;
      loss -= Math.log(Math.max(1e-15, p[item.actual]));
      brier += sum(p.map((v, j) => (v - Number(j === item.actual)) ** 2));
      const b = bins[Math.min(9, Math.floor(p[i] * 10))];
      b.n++;
      b.hits += hit;
      b.prob += p[i];
    }
    const n = items.length;
    return {
      n,
      accuracy: hits / n,
      loss: loss / n,
      brier: brier / n,
      roi: net / n,
      bins: bins.filter((b) => b.n),
    };
  }
  function marketReview(rows, mode) {
    const offers = rows
      .filter((r) => r.done && r.live?.quoteAt)
      .map((r) => r.offers.find((o) => o.base && !!o.line === (mode === 'hand')))
      .filter(Boolean);
    return metrics(offers, 'base');
  }
  function riskReview(rows) {
    const totals = { n: 0, misses: 0, forecast: 0, prior: 0, brier: 0, baseBrier: 0 };
    for (const r of rows) {
      if (!r.done || !r.live?.quoteAt) continue;
      const risk = r.live.prediction?.offers.find((o) => !o.line)?.upset;
      if (!risk) continue;
      const miss = Number(result(r.hg - r.ag) !== risk.index);
      totals.n++;
      totals.misses += miss;
      totals.forecast += risk.prob;
      totals.prior += risk.base;
      totals.brier += (risk.prob - miss) ** 2;
      totals.baseBrier += (risk.base - miss) ** 2;
    }
    if (!totals.n) return null;
    for (const key of ['forecast', 'prior', 'brier', 'baseBrier']) totals[key] /= totals.n;
    return totals;
  }
  function backtest(rows, mode = 'normal', method = 'model') {
    const items = [],
      byDay = new Map();
    for (const r of rows) {
      const o = r.offers.find((o) => !!o.line === (mode === 'hand'));
      if (
        !o?.odds ||
        !o.model ||
        !o[method] ||
        (['context', 'ml'].includes(method) && !o.consensus)
      )
        continue;
      if (!byDay.has(r.date)) byDay.set(r.date, []);
      byDay.get(r.date).push(r);
      if (r.done) items.push({ ...o, row: r });
    }
    const summarize = (key) => {
      const records = [];
      for (const batch of byDay.values()) {
        if (batch.length < 2 || batch.some((r) => !r.done)) continue;
        const tops = batch
          .map((r) => choices(r, mode, key).sort((a, b) => b.v - a.v)[0])
          .sort((a, b) => b.v - a.v);
        if (batch[0].live && new Set(batch.map((r) => r.live.quoteAt)).size !== 1) continue;
        records.push(pair(tops[0], tops[1]));
      }
      const n = records.length;
      return {
        single: metrics(items, key),
        records,
        n,
        meanProbability: n ? sum(records.map((r) => r.prob)) / n : null,
        accuracy: n ? sum(records.map((r) => +r.hit)) / n : null,
        roi: n ? sum(records.map((r) => (r.hit ? r.odds - 1 : -1))) / n : null,
      };
    };
    return {
      items,
      model: summarize('model'),
      base: summarize('base'),
      ...(['context', 'ml'].includes(method) ? { consensus: summarize('consensus') } : {}),
      ...(method === 'model' ? {} : { [method]: summarize(method) }),
    };
  }
  return {
    version,
    internationalKeys,
    floors,
    study,
    minTraining,
    marketReview,
    riskReview,
    fitPower,
    calibrate,
    freeze,
    restore,
    epl,
    rollingDC,
    fields,
    parse,
    run,
    market,
    poisson,
    distribution,
    offer,
    pairs,
    backtest,
    labels,
    indexMax,
    signed,
    result,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
