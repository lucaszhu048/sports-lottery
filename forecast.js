'use strict';
const E = require('./web/engine');
const DC = require('./web/dixon-coles');
const fs = require('node:fs');
const requests = JSON.parse(fs.readFileSync(0, 'utf8'));
// Multiple fixtures in a league share a training history, never across cutoffs.
const fits = new Map();
const result = requests.map(({ history, teams, date, domestic, league, recentFrom }) => {
  const csv = [E.fields.join(',')];
  let index = 0;
  for (const [day, home, away, h, a] of history) {
    if (day >= date) throw Error('Invalid history cutoff');
    if (recentFrom && day.slice(0, 7).replace('-', '') < recentFrom) continue;
    csv.push(
      [day, '00:00', 'league', index++, home, away, '', '', '', '', '', '', '', h, a].join(','),
    );
  }
  // Placeholder prices satisfy the schema. Neither model fits to these prices.
  csv.push(
    [date, '00:00', 'league', 'target', ...teams, 3, 3, 3, '', '', '', '', '', ''].join(','),
  );
  const info = E.run(csv.join('\n')).rows.at(-1).info;
  if (domestic) {
    const k = JSON.stringify([league, date, history]);
    if (!fits.has(k)) fits.set(k, DC.fit(history, date));
    const estimate = fits.get(k)?.(...teams);
    if (estimate) info.dc = estimate;
  }
  return info;
});
process.stdout.write(JSON.stringify(result));
