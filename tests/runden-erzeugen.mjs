// Erzeugt künstliche Saugrunden im Testmodus (Maus = Düse) und legt sie in tests/runden ab.
// Aufruf: node tests/runden-erzeugen.mjs [spielordner] [zielordner]
// Gibt pro Runde die sichtbare Anzeige aus; damit lässt sich auch ein alter Stand ohne Aufnahme vergleichen.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serve, browser} from './hilfe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] || path.resolve(here, '..')), out = process.argv[3] ?? path.join(here, 'runden');
const srv = await serve(dir), {b, ctx} = await browser();
const wait = ms => new Promise(r => setTimeout(r, ms));

async function line(page, pts, step = 6, ms = 16){
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 1; i <= n; i++) { await page.mouse.move(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await wait(ms); }
  }
}
// Knopf drücken; ist die Bedienung ausgeblendet, erst einmal neben die Fläche tippen
async function btn(page, sel){
  if (await page.evaluate(() => document.getElementById('hud').classList.contains('idle'))) { await page.mouse.click(40, 420); await wait(500); }
  await page.click(sel);
}
// Schlangenlinie über ein Rechteck (Bildschirm-Pixel)
function zigzag(x0, y0, x1, y1, gap){
  const p = []; let right = true;
  for (let y = y0; y <= y1; y += gap) { p.push(right ? [x0, y] : [x1, y], right ? [x1, y] : [x0, y]); right = !right; }
  return p;
}

const RUNDEN = {
  // Ränder abfahren, zurück im Startkreis schließt sich der Raum, dann zweimal schlängeln
  'ablaufen-und-saugen': async page => {
    await line(page, [[330, 330], [690, 330], [690, 640], [330, 640], [330, 345]]);
    await wait(300);
    await line(page, zigzag(350, 350, 670, 620, 28), 8);
    await wait(800);
    await line(page, zigzag(350, 360, 670, 620, 40), 8);
    await line(page, [[500, 480], [520, 480], [500, 480]], 4);
  },
  // Ecken antippen, Fläche fertig, saugen, Düse breiter, Neu saugen, nochmal
  'ecken-antippen': async page => {
    await btn(page, '#walkCancel');
    for (const [x, y] of [[300, 220], [720, 200], [760, 530], [280, 520]]) { await line(page, [[x - 30, y], [x, y]]); await page.mouse.click(x, y); await wait(50); }
    await btn(page, '#done');
    await line(page, zigzag(320, 240, 700, 500, 30), 8);
    await btn(page, '#brush');
    await line(page, zigzag(320, 240, 700, 500, 50), 8);
    await btn(page, '#clear');
    await line(page, zigzag(400, 300, 600, 460, 30), 8);
  },
  // Ohne Raum saugen
  'ohne-raum': async page => {
    await btn(page, '#noRoom');
    await line(page, [[480, 480], [500, 480]]);
    await page.mouse.click(500, 480);
    await line(page, zigzag(250, 250, 800, 700, 35), 8);
    await wait(800);
    await line(page, zigzag(400, 400, 600, 600, 30), 8);
  },
};

for (const [name, run] of Object.entries(RUNDEN)) {
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(srv.url + 'index.html');
  if (await page.$('#recOn')) await page.check('#recOn');
  await page.click('#test');
  await wait(200);
  await run(page);
  await wait(300);
  const shown = await page.evaluate(() => [document.getElementById('pct').textContent, document.getElementById('area').textContent].join(' | '));
  const data = await page.evaluate(() => window.__saug ? window.__saug.recording() : null);
  if (data && out) { fs.mkdirSync(out, {recursive: true}); fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data)); }
  console.log(name + ': ' + shown + (data ? '  (' + data.events.length + ' Ereignisse)' : '') + (errs.length ? '\n  Fehler: ' + errs.join('; ') : ''));
  await page.close();
}
await b.close(); srv.close();
