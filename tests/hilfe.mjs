// Gemeinsame Helfer für die automatischen Tests: kleiner Webserver für den Spielordner,
// three.js und jsQR aus node_modules statt aus dem Netz (unpkg ist in der Testumgebung oft gesperrt).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css'};

export function serve(dir){
  const srv = http.createServer((req, res) => {
    const p = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, {'content-type': TYPES[path.extname(p)] || 'application/octet-stream'}); fs.createReadStream(p).pipe(res);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({url: 'http://127.0.0.1:' + srv.address().port + '/', close: () => srv.close()})));
}

function local(name){ try { return require.resolve(name); } catch(e) { return null; } }
export async function browser(){
  const b = await chromium.launch();
  const ctx = await b.newContext({viewport: {width: 1000, height: 800}, deviceScaleFactor: 1});
  const t = local('three'), three = t && path.join(path.dirname(t), 'three.module.js'), jsqr = local('jsqr');
  await ctx.route(/unpkg\.com\/three@[^/]+\/build\/three\.module\.js/, r => three ? r.fulfill({path: three, contentType: 'text/javascript'}) : r.continue());
  await ctx.route(/unpkg\.com\/jsqr@[^/]+\/dist\/jsQR\.js/, r => jsqr ? r.fulfill({path: jsqr, contentType: 'text/javascript'}) : r.continue());
  return {b, ctx};
}
