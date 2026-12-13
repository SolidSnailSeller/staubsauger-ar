// Spielt alle Aufnahmen in tests/runden (oder die angegebenen Dateien) ab und prüft,
// ob dasselbe Ergebnis herauskommt wie bei der Aufnahme.
// Aufruf: node tests/abspielen.mjs [datei.json …]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serve, browser} from './hilfe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const files = process.argv.slice(2).length ? process.argv.slice(2)
  : fs.readdirSync(path.join(here, 'runden')).filter(f => f.endsWith('.json')).map(f => path.join(here, 'runden', f));
const srv = await serve(root), {b, ctx} = await browser();
let bad = 0;
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(t => sessionStorage.setItem('saugArReplay', t), txt);
  await page.goto(srv.url + 'index.html?replay');
  const r = await page.waitForFunction(() => window.__replayResult, null, {timeout: 60000}).then(h => h.jsonValue()).catch(e => ({ok: false, diff: [String(e)]}));
  const ok = r.ok && !errs.length;
  if (!ok) bad++;
  console.log((ok ? '✓ ' : '✗ ') + path.basename(f) + (r.got ? '  ' + r.got.done + ' Zellen, ' + r.ms + ' ms' : '') + (ok ? '' : '\n   ' + [...(r.diff || []), ...errs].join('\n   ')));
  await page.close();
}
await b.close(); srv.close();
console.log(bad ? bad + ' von ' + files.length + ' Aufnahmen weichen ab.' : 'Alle ' + files.length + ' Aufnahmen gleich.');
process.exit(bad ? 1 : 0);
