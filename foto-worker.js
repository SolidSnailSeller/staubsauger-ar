// Fotoabgleich im Hintergrund (Web Worker), damit die AR-Darstellung nicht hängt.
// 1. Kamerabild -> Draufsicht auf den Boden (entzerrt, fester Maßstab in Metern pro Pixel)
// 2. ORB-Merkmale (OpenCV.js) in der Draufsicht
// 3. Beim Laden: Merkmale mit den gespeicherten Fotos abgleichen und per RANSAC
//    Drehung + Verschiebung auf dem Boden schätzen (Maßstab ist durch ARCore bekannt).
'use strict';
let cv = null, cvErr = null;

function loadCv(urls){
  for (const u of urls) {
    try { importScripts(u); break; } catch(e) { cvErr = 'Laden fehlgeschlagen: ' + u; }
  }
  if (!self.cv) return Promise.reject(new Error(cvErr || 'OpenCV nicht geladen'));
  return new Promise((res, rej) => {
    let mod = null;
    if (typeof self.cv.then === 'function') self.cv.then(m => { mod = m; });   // nicht zurückgeben (Endlosschleife bei thenable)
    else self.cv.onRuntimeInitialized = () => { mod = self.cv; };
    const t0 = Date.now();
    (function poll(){
      const c = mod || self.cv;
      if (c && c.Mat && c.ORB) return res({c});   // eingepackt: cv ist selbst „thenable“
      if (Date.now() - t0 > 90000) return rej(new Error('OpenCV startet nicht'));
      setTimeout(poll, 50);
    })();
  });
}

// ---------- Matrizen (spaltenweise wie WebXR/three.js) ----------
function mul(a, b){
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
  }
  return o;
}
function invRigid(m){                     // Kamera-Weltmatrix ist Drehung + Verschiebung
  const o = new Float64Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1; return o;
}

// Draufsicht: Quadrat um (cx, cz) mit halber Kantenlänge half, mpp Meter pro Pixel.
// img: RGBA, Zeilen von unten nach oben (wie readPixels).
function rectify(img, w, h, proj, world, floorY, rect){
  const M = mul(proj, invRigid(world));
  const N = Math.round(2 * rect.half / rect.mpp);
  const gray = new Uint8Array(N * N), valid = new Uint8Array(N * N);
  const x0 = rect.cx - rect.half, z0 = rect.cz - rect.half;
  let nValid = 0;
  for (let j = 0; j < N; j++) {
    const z = z0 + (j + .5) * rect.mpp;
    for (let i = 0; i < N; i++) {
      const x = x0 + (i + .5) * rect.mpp;
      const cw = M[3] * x + M[7] * floorY + M[11] * z + M[15];
      if (cw <= 1e-6) continue;
      const nx = (M[0] * x + M[4] * floorY + M[8] * z + M[12]) / cw;
      const ny = (M[1] * x + M[5] * floorY + M[9] * z + M[13]) / cw;
      if (nx < -1 || nx > 1 || ny < -1 || ny > 1) continue;
      const px = (nx + 1) / 2 * w - .5, py = (ny + 1) / 2 * h - .5;
      const ix = Math.floor(px), iy = Math.floor(py);
      if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) continue;
      const fx = px - ix, fy = py - iy;
      const p = (iy * w + ix) * 4, q = p + w * 4;
      const g = k => (img[k] * 77 + img[k + 1] * 150 + img[k + 2] * 29) >> 8;
      const v = (g(p) * (1 - fx) + g(p + 4) * fx) * (1 - fy) + (g(q) * (1 - fx) + g(q + 4) * fx) * fy;
      gray[j * N + i] = v; valid[j * N + i] = 255; nValid++;
    }
  }
  return {gray, valid, N, x0, z0, cover: nValid / (N * N)};
}

let orb = null, clahe = null;
function features(r, mpp){
  const g = cv.matFromArray(r.N, r.N, cv.CV_8UC1, r.gray);
  const mk = cv.matFromArray(r.N, r.N, cv.CV_8UC1, r.valid);
  const kern = cv.Mat.ones(17, 17, cv.CV_8U);
  cv.erode(mk, mk, kern);                 // Rand der gültigen Fläche meiden (sonst Merkmale an der Bildkante)
  try {
    if (!clahe) clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
    clahe.apply(g, g);                      // örtlicher Kontrast, hilft bei blassen Böden
  } catch(e) { clahe = false; }
  cv.GaussianBlur(g, g, new cv.Size(3, 3), 0);
  if (!orb) { orb = new cv.ORB(700, 1.2, 6); try { orb.setFastThreshold(8); } catch(e) {} }
  const kps = new cv.KeyPointVector(), desc = new cv.Mat();
  orb.detectAndCompute(g, mk, kps, desc);
  const n = kps.size(), pts = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const k = kps.get(i).pt;
    pts[i * 2] = r.x0 + (k.x + .5) * mpp;
    pts[i * 2 + 1] = r.z0 + (k.y + .5) * mpp;
  }
  const d = n ? new Uint8Array(desc.data) : new Uint8Array(0);
  g.delete(); mk.delete(); kern.delete(); kps.delete(); desc.delete();
  return {pts, desc: d, n};
}

// Drehung + Verschiebung (ohne Maßstab), die a -> b im Mittel am besten abbildet
function fitRigid(a, b, idx){
  let au = 0, av = 0, bx = 0, bz = 0; const n = idx.length;
  for (const i of idx) { au += a[i * 2]; av += a[i * 2 + 1]; bx += b[i * 2]; bz += b[i * 2 + 1]; }
  au /= n; av /= n; bx /= n; bz /= n;
  let sc = 0, sd = 0;
  for (const i of idx) {
    const p = a[i * 2] - au, q = a[i * 2 + 1] - av, r = b[i * 2] - bx, s = b[i * 2 + 1] - bz;
    sd += p * r + q * s; sc += p * s - q * r;
  }
  const th = Math.atan2(sc, sd), c = Math.cos(th), sn = Math.sin(th);
  return {th, tx: bx - (c * au - sn * av), tz: bz - (sn * au + c * av)};
}
function inliersOf(a, b, n, T, tol){
  const c = Math.cos(T.th), s = Math.sin(T.th), out = [];
  for (let i = 0; i < n; i++) {
    const x = c * a[i * 2] - s * a[i * 2 + 1] + T.tx, z = s * a[i * 2] + c * a[i * 2 + 1] + T.tz;
    if (Math.hypot(x - b[i * 2], z - b[i * 2 + 1]) < tol) out.push(i);
  }
  return out;
}
function ransac(a, b, n, tol){
  let best = [];
  if (n < 3) return {inl: best};
  for (let it = 0; it < 600; it++) {
    const i = Math.random() * n | 0, j = Math.random() * n | 0; if (i === j) continue;
    const da = Math.hypot(a[i * 2] - a[j * 2], a[i * 2 + 1] - a[j * 2 + 1]);
    const db = Math.hypot(b[i * 2] - b[j * 2], b[i * 2 + 1] - b[j * 2 + 1]);
    if (da < 0.05 || Math.abs(da - db) > tol) continue;      // Abstände müssen gleich sein (Maßstab bekannt)
    const inl = inliersOf(a, b, n, fitRigid(a, b, [i, j]), tol);
    if (inl.length > best.length) best = inl;
  }
  if (best.length < 3) return {inl: best};
  let T = fitRigid(a, b, best);
  for (let k = 0; k < 2; k++) { best = inliersOf(a, b, n, T, tol); if (best.length < 3) break; T = fitRigid(a, b, best); }
  return {inl: best, T};
}

function matchRef(ref, live){
  if (!ref.n || !live.n) return {matches: 0, inliers: 0};
  const A = cv.matFromArray(ref.n, 32, cv.CV_8UC1, ref.desc);
  const B = cv.matFromArray(live.n, 32, cv.CV_8UC1, live.desc);
  const bf = new cv.BFMatcher(cv.NORM_HAMMING, false), mv = new cv.DMatchVectorVector();
  bf.knnMatch(A, B, mv, 2);
  const a = [], b = [];
  for (let i = 0; i < mv.size(); i++) {
    const m = mv.get(i); if (m.size() < 2) continue;
    const m0 = m.get(0), m1 = m.get(1);
    if (m0.distance < 0.8 * m1.distance && m0.distance < 70) {
      a.push(ref.pts[m0.queryIdx * 2], ref.pts[m0.queryIdx * 2 + 1]);
      b.push(live.pts[m0.trainIdx * 2], live.pts[m0.trainIdx * 2 + 1]);
    }
  }
  A.delete(); B.delete(); bf.delete(); mv.delete();
  const n = a.length / 2, fa = Float64Array.from(a), fb = Float64Array.from(b);
  const r = ransac(fa, fb, n, 0.025);
  const pa = [], pb = [];
  for (const i of r.inl) { pa.push(fa[i * 2], fa[i * 2 + 1]); pb.push(fb[i * 2], fb[i * 2 + 1]); }
  return {matches: n, inliers: r.inl.length, T: r.T, pa, pb};
}

onmessage = async e => {
  const m = e.data;
  if (m.type === 'init') {
    try { cv = (await loadCv(m.urls)).c; postMessage({type: 'ready'}); }
    catch(err) { postMessage({type: 'error', msg: String(err.message || err)}); }
    return;
  }
  if (m.type !== 'job') return;
  const t0 = performance.now();
  try {
    const r = rectify(m.img, m.w, m.h, m.proj, m.world, m.floorY, m.rect);
    if (r.cover < 0.15) { postMessage({type: 'result', id: m.id, mode: m.mode, cover: r.cover, n: 0, ms: performance.now() - t0}); return; }
    const f = features(r, m.rect.mpp);
    const out = {type: 'result', id: m.id, mode: m.mode, cover: r.cover, n: f.n, ms: 0};
    if (m.mode === 'save') {
      out.pts = f.pts; out.desc = f.desc; out.gray = r.gray; out.N = r.N;
    } else {
      out.hits = m.refs.map(ref => matchRef(ref, f));
    }
    out.ms = performance.now() - t0;
    postMessage(out);
  } catch(err) {
    postMessage({type: 'result', id: m.id, mode: m.mode, error: String(err.message || err)});
  }
};
