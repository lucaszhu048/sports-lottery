// Workers Builds only needs the public website sources, never dist/ or data/.
import { readFileSync, writeFileSync } from 'node:fs';
const source = (name) => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8');
const marker =
  '<script>const crests = /* crests */ {}; const datasets = /* datasets */; const feed = /* feed */;</script>';
let page = source('index.html').replace(marker, '').replace('/* artwork */', '');
for (const name of ['theme.css', 'dixon-coles.js', 'engine.js', 'feed.js', 'app.js']) {
  page = page.replace('<!-- ' + name + ' -->', () => source(name));
}
const parts = page.split('</head>');
if (parts.length !== 2 || page.includes('/* datasets */')) throw new Error('Invalid web template');
parts[1] = '</head>' + parts[1];
writeFileSync(
  new URL('./template.generated.mjs', import.meta.url),
  'export default ' + JSON.stringify(parts) + ';\n',
);
