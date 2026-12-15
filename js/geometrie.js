// Fläche eines Vielecks (x/z) in m²
function polyArea(pts){ let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].z - pts[i].z); return Math.abs(a / 2); }
const m2 = v => v.toFixed(1).replace('.', ',');
// Abstand von Punkt p zur Geraden durch a und b
function lineDist(p, a, b){ const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1e-9; return Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / L; }
function dpChain(pts, a, b, eps, out){        // fügt die nötigen Punkte zwischen a und b (ohne a, b) an
  let best = -1, bi = -1;
  for (let i = a + 1; i < b; i++) { const d = lineDist(pts[i], pts[a], pts[b]); if (d > best) { best = d; bi = i; } }
  if (best > eps) { dpChain(pts, a, bi, eps, out); out.push(pts[bi]); dpChain(pts, bi, b, eps, out); }
}
function lineHit(a, b, c, d){                 // Schnittpunkt der Geraden a-b und c-d
  const r = {x: b.x - a.x, z: b.z - a.z}, s = {x: d.x - c.x, z: d.z - c.z}, den = r.x * s.z - r.z * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
  return {x: a.x + r.x * t, z: a.z + r.z * t};
}
function simplifyClosed(pts, eps){
  if (pts.length < 3) return [];
  let far = 1, fd = -1;                       // geschlossen: Start und weitester Punkt teilen die Spur in zwei Hälften
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[0].x, pts[i].z - pts[0].z); if (d > fd) { fd = d; far = i; } }
  // Über den Start hinaus gefahren? Spur dort abschneiden, wo sie dem Start am nächsten kommt
  let cut = pts.length - 1, cd = Infinity;
  for (let i = Math.floor(pts.length * 0.7); i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[0].x, pts[i].z - pts[0].z); if (d < cd) { cd = d; cut = i; } }
  if (cd < 0.3) pts = pts.slice(0, cut + 1);
  if (far > cut) far = Math.floor(cut / 2);
  const ring = pts.concat([pts[0]]);
  let out = [ring[0]]; dpChain(ring, 0, far, eps, out); out.push(ring[far]); dpChain(ring, far, ring.length - 1, eps, out);
  const cutMax = Math.max(eps * 2.5, 0.12);   // so weit schneidet die Spur eine Ecke höchstens ab
  for (let changed = true, guard = 0; changed && guard < 500; guard++) {
    changed = false;
    const n = out.length; if (n <= 3) break;
    for (let i = 0; i < n; i++) {
      const a = out[(i + n - 1) % n], b = out[i], c = out[(i + 1) % n], d = out[(i + 2) % n];
      // Punkt fast auf der Geraden (z. B. der Startpunkt mitten an einer Wand): weg damit
      if (lineDist(b, a, c) < eps) { out.splice(i, 1); changed = true; break; }
      // schräge Kante b-c an einer Ecke, weil die Düse nicht ganz hineinkam: Wände bis zum Schnitt verlängern
      const x = n > 3 && lineHit(a, b, c, d);
      if (!x) continue;
      const ahead = (x.x - b.x) * (b.x - a.x) + (x.z - b.z) * (b.z - a.z) > -1e-4 && (x.x - c.x) * (c.x - d.x) + (x.z - c.z) * (c.z - d.z) > -1e-4;
      if (ahead && lineDist(x, b, c) < cutMax && Math.hypot(x.x - b.x, x.z - b.z) < 0.6 && Math.hypot(x.x - c.x, x.z - c.z) < 0.6) {
        out.splice(i, 1, x); out.splice(out.indexOf(c), 1); changed = true; break;
      }
    }
  }
  return out.length >= 3 ? out.map(p => ({x: p.x, z: p.z})) : [];
}
export {polyArea, m2, lineDist, dpChain, lineHit, simplifyClosed};
