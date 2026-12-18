'use strict';
// Time-weighted, penalized Dixon–Coles model. The inputs are completed league
// games [ISO day, home id, away id, home goals, away goals] available at cutoff.
const DixonColes = (() => {
  const lookback = 365,
    halfLife = 150;
  const dayNumber = (date) => Date.parse(date + 'T00:00:00Z') / 86400000;
  const clip = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const rate = (x) => clip(Math.exp(x), 0.15, 5);
  const rhoLimit = (lambda, mu) => Math.min(0.15, 0.98 / (lambda * mu));

  function tau(x, y, lambda, mu, rho) {
    if (x === 0 && y === 0) return 1 - lambda * mu * rho;
    if (x === 0 && y === 1) return 1 + lambda * rho;
    if (x === 1 && y === 0) return 1 + mu * rho;
    if (x === 1 && y === 1) return 1 - rho;
    return 1;
  }

  function fit(history, cutoff) {
    const today = dayNumber(cutoff),
      ids = new Map(),
      counts = [],
      samples = [];
    if (!Number.isFinite(today)) throw Error('Invalid fit date');
    const team = (id) => {
      if (!ids.has(id)) ids.set(id, ids.size);
      const i = ids.get(id);
      counts[i] = (counts[i] || 0) + 1;
      return 2 * i;
    };
    for (const [date, h, a, x, y] of history) {
      const age = today - dayNumber(date);
      if (
        !(age > 0 && age <= lookback) ||
        h === a ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        y < 0
      )
        continue;
      samples.push({ i: team(h), j: team(a), x, y, w: 2 ** (-age / halfLife) });
    }
    if (samples.length < 60) return null;
    // Two log strengths per team (attack, goals conceded) and two league
    // intercepts. Ridge priors anchor the scale and shrink sparse teams.
    const H = 2 * ids.size,
      A = H + 1,
      n = A + 1;
    const beta = new Float64Array(n),
      grad = new Float64Array(n),
      diag = new Float64Array(n);
    const homePrior = Math.log(1.5),
      awayPrior = Math.log(1.2);
    beta[H] = homePrior;
    beta[A] = awayPrior;
    let rho = 0;
    for (let pass = 0; pass < 36; pass++) {
      for (let k = 0; k < n; k++) {
        const prior = k === H ? homePrior : k === A ? awayPrior : 0;
        diag[k] = k >= H ? 10 : 6;
        grad[k] = -diag[k] * (beta[k] - prior);
      }
      let score = -60 * rho,
        curvature = 60,
        upper = 0.15;
      for (const { i, j, x, y, w } of samples) {
        const l = rate(beta[H] + beta[i] + beta[j + 1]);
        const m = rate(beta[A] + beta[j] + beta[i + 1]);
        upper = Math.min(upper, rhoLimit(l, m));
        let dh = x - l,
          da = y - m;
        if (x <= 1 && y <= 1) {
          // tau is affine in rho. Derivatives for the log intensities
          // are nonzero only if the corresponding observed count is zero.
          const slope = x === 0 ? (y === 0 ? -l * m : l) : y === 0 ? m : -1;
          const r = slope / Math.max(0.02, 1 + rho * slope);
          score += w * r;
          curvature += w * r * r;
          if (x === 0) dh += rho * r;
          if (y === 0) da += rho * r;
        }
        grad[H] += w * dh;
        grad[i] += w * dh;
        grad[j + 1] += w * dh;
        grad[A] += w * da;
        grad[j] += w * da;
        grad[i + 1] += w * da;
        diag[H] += w * l;
        diag[i] += w * l;
        diag[j + 1] += w * l;
        diag[A] += w * m;
        diag[j] += w * m;
        diag[i + 1] += w * m;
      }
      // Damped diagonal scoring steps for the weighted log likelihood.
      const next = clip(rho + (0.45 * score) / curvature, -0.15, upper);
      let change = Math.abs(next - rho);
      rho = next;
      for (let k = 0; k < n; k++) {
        const step = clip((0.32 * grad[k]) / diag[k], -0.2, 0.2);
        beta[k] += step;
        change = Math.max(change, Math.abs(step));
      }
      if (change < 1e-5) break;
    }
    return (home, away) => {
      const h = ids.get(home),
        a = ids.get(away);
      if (h === undefined || a === undefined || h === a || Math.min(counts[h], counts[a]) < 5)
        return null;
      const l = rate(beta[H] + beta[2 * h] + beta[2 * a + 1]),
        m = rate(beta[A] + beta[2 * a] + beta[2 * h + 1]);
      return {
        rates: [l, m],
        rho: Math.min(rho, rhoLimit(l, m)),
        games: [counts[h], counts[a]],
        n: samples.length,
        cutoff,
      };
    };
  }
  return { fit, tau, lookback, halfLife };
})();
if (typeof module !== 'undefined') module.exports = DixonColes;
