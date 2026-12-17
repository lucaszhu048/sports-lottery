// This process has no network access requirements. Reuse the offline model.
const E = require('./web/engine');
const fs = require('node:fs');
const requests = JSON.parse(fs.readFileSync(0, 'utf8'));
const result = requests.map(({ history, teams, date }) => {
  const csv = [E.fields.join(',')];
  for (const [i, [day, home, away, h, a]] of history.entries()) {
    if (day >= date) throw Error('Invalid history cutoff');
    csv.push([day, '00:00', 'league', i, home, away, '', '', '', '', '', '', '', h, a].join(','));
  }
  // A placeholder price only satisfies the CSV schema and is never used by predict().
  csv.push([date, '00:00', 'league', 'target', ...teams, 3, 3, 3, '', '', '', '', '', ''].join(','));
  return E.run(csv.join('\n')).rows.at(-1).info;
});
process.stdout.write(JSON.stringify(result));
