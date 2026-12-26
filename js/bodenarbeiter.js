// Baut im Hintergrund aus den Bodenflächen (Fahrbahn, Bordstein, Pflaster, Rasen …) fertige 3D-Kacheln von 100 × 100 m.
// Läuft als eigener "Arbeiter", damit das Spiel dabei nicht ruckelt.
import earcut from '../bibliothek/earcut.js';
import { entpacke } from './laden.js';

const BLOCK = 400, KACHEL = 100, ZELLE = 4, N = KACHEL / ZELLE, TIEF = .10, RAMPE = 1.2, HOEHE0 = 300;
const WAND_NAH = 1.7, WAND_WEIT = 3, KRONE = .06;   // Stützmauern: bis 1,70 m daneben gilt die gemessene Höhe oben bzw. unten, ab 3 m wieder das normale Gelände
const bloecke = new Map();
let bord = 0, bordfarbe = [200, 196, 188], materialien = null;

const entzick = (v) => (v >>> 1) ^ -(v & 1);

async function holeBlock(i, j, url) {
  const name = i + '_' + j; let b = bloecke.get(name);
  if (!b) {
    b = fetch(url).then((a) => { if (!a.ok) throw new Error(a.status); return a.blob(); }).then(entpacke).then(lies);
    bloecke.set(name, b); b.catch(() => bloecke.delete(name));
  }
  return b;
}

// Datei → Höhenraster und Liste der Flächen
function lies(d) {
  const H = 203, h = new Float32Array(H * H), roh = new Int32Array(H * H), n = H * H;
  for (let k = 0; k < n; k++) roh[k] = entzick(d.hoehe[k] | d.hoehe[k + n] << 8);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) { const k = y * H + x; if (y) roh[k] += roh[k - H]; }        // erst die Zeilen-, dann die Spaltenunterschiede aufsummieren
  for (let y = 0; y < H; y++) for (let x = 1; x < H; x++) roh[y * H + x] += roh[y * H + x - 1];
  for (let k = 0; k < n; k++) h[k] = (roh[k] + d.meta.basis) / 100 - HOEHE0;
  const flaechen = Array.from({ length: 16 }, () => []); let r = 0, p = 0; const m = d.xl.length / 2;
  for (let f = 0; f < d.ringe.length; f++) {
    const ringe = [];
    for (let q = 0; q < d.ringe[f]; q++, r++) {
      const z = d.zahl[r], c = new Int32Array(z * 2); let x = 0, y = 0;
      for (let k = 0; k < z; k++, p++) { x += entzick(d.xl[p] | d.xl[p + m] << 8); y += entzick(d.yl[p] | d.yl[p + m] << 8); c[k * 2] = x; c[k * 2 + 1] = y; }
      ringe.push(c);
    }
    flaechen[d.kachel[f]].push({ ringe, mat: d.mat[f], modus: d.modus[f] & 15, tief: d.modus[f] >> 4 & 1, mauer: d.modus[f] >> 5 & 1, winkel: d.winkel[f], farbe: [d.farbe[f * 3], d.farbe[f * 3 + 1], d.farbe[f * 3 + 2]] });
  }
  const rampe = Float32Array.from(d.rampe, (v, k) => v / 100 + (k % 5 < 4 ? BLOCK / 2 : 0)), mauer = [], z = (v) => (v + d.meta.basis) / 100 - HOEHE0, w = d.mauer || [];
  for (let k = 0; k < w.length; k += 9) mauer.push([w[k] / 100 + BLOCK / 2, w[k + 1] / 100 + BLOCK / 2, w[k + 2] / 100 + BLOCK / 2, w[k + 3] / 100 + BLOCK / 2, z(w[k + 4]), z(w[k + 5]), z(w[k + 6]), z(w[k + 7]), w[k + 8]]);
  return { h, H, flaechen, rampe, mauer, x: d.meta.x, y: d.meta.y };
}

// Höhe des Geländes im Block (Meter vom linken unteren Eck). Das Raster beginnt 2 m links und 2 m oberhalb.
function gelaende(B, x, y) {
  const u = Math.min(Math.max(x / 2 + 1, 0), B.H - 1.001), v = Math.min(Math.max((BLOCK - y) / 2 + 1, 0), B.H - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * B.H + i, h = B.h;
  return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + B.H] * (1 - a) + h[k + B.H + 1] * a) * b;
}

class Liste {                                     // wachsende Zahlenreihe
  constructor(Typ, n) { this.a = new Typ(n); this.n = 0; }
  platz(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  fertig() { return this.a.slice(0, this.n); }
}

function baue(B, nr) {
  const X0 = nr % 4 * KACHEL, Y0 = (nr >> 2) * KACHEL, liste = B.flaechen[nr];
  // abgesenkte Bordsteine in der Nähe
  const rampen = [];
  for (let k = 0; k < B.rampe.length; k += 5) {
    const ax = B.rampe[k] - X0, ay = B.rampe[k + 1] - Y0, bx = B.rampe[k + 2] - X0, by = B.rampe[k + 3] - Y0;
    if (Math.max(ax, bx) > -2 && Math.min(ax, bx) < KACHEL + 2 && Math.max(ay, by) > -2 && Math.min(ay, by) < KACHEL + 2) rampen.push([ax, ay, bx - ax, by - ay, (bx - ax) ** 2 + (by - ay) ** 2 || 1e-6, B.rampe[k + 4]]);
  }
  const absenkung = (x, y) => {
    let o = 0;
    for (const r of rampen) {
      const dx = x - r[0], dy = y - r[1]; if (dx * dx + dy * dy > 100) continue;
      const t = Math.min(Math.max((dx * r[2] + dy * r[3]) / r[4], 0), 1), ab = Math.hypot(dx - t * r[2], dy - t * r[3]); if (ab < RAMPE) o = Math.max(o, r[5] * (1 - ab / RAMPE));
    }
    return o;
  };

  // Stützmauern in der Nähe, nach 4-m-Feldern sortiert
  const wandfeld = new Map(), feldnr = (x, y) => (Math.floor(y / ZELLE) + 2) * 64 + Math.floor(x / ZELLE) + 2;
  for (const m of B.mauer) {
    const ax = m[0] - X0, ay = m[1] - Y0, bx = m[2] - X0, by = m[3] - Y0, W = WAND_WEIT + .1; if (Math.max(ax, bx) < -W - 2 || Math.min(ax, bx) > KACHEL + W + 2 || Math.max(ay, by) < -W - 2 || Math.min(ay, by) > KACHEL + W + 2) continue;
    const w = { ax, ay, dx: bx - ax, dy: by - ay, l: Math.hypot(bx - ax, by - ay) || 1e-3, o: m[4], o2: m[5], u: m[6], u2: m[7], frei: m[8] };
    const g = (v) => Math.min(26, Math.max(-2, Math.floor(v / ZELLE)));
    for (let j = g(Math.min(ay, by) - W); j <= g(Math.max(ay, by) + W); j++) for (let i = g(Math.min(ax, bx) - W); i <= g(Math.max(ax, bx) + W); i++) { const k = (j + 2) * 64 + i + 2; if (!wandfeld.has(k)) wandfeld.set(k, []); wandfeld.get(k).push(w); }
  }
  // Höhe des Bodens; an einer Mauer zählt, auf welcher Seite man steht. seite: 0 = selbst herausfinden, 1 = oben, -1 = unten
  let wandseite = 0, wandoben = 0;
  const hoehe = (x, y, seite = 0) => {
    const h = gelaende(B, X0 + x, Y0 + y); wandseite = 0; if (!wandfeld.size) return h;
    const l = wandfeld.get(feldnr(x, y)); if (!l) return h;
    let d2 = WAND_WEIT * WAND_WEIT, quer = 0, w = null, tb = 0, jenseits = 0;
    for (const m of l) {
      const px = x - m.ax, py = y - m.ay, t = (px * m.dx + py * m.dy) / (m.l * m.l), c = t < 0 ? 0 : t > 1 ? 1 : t, ex = px - c * m.dx, ey = py - c * m.dy, d = ex * ex + ey * ey; if (d > d2 + 1e-6) continue;
      const k = (m.dx * py - m.dy * px) / m.l / Math.sqrt(d + 1e-12); if (d > d2 - 1e-6 && Math.abs(k) <= Math.abs(quer)) continue;       // an einer Ecke zählt die Wand, auf die man gerader schaut
      d2 = d; quer = k; w = m; tb = c; jenseits = t < 0 && m.frei & 1 ? -t * m.l : t > 1 && m.frei & 2 ? (t - 1) * m.l : 0;
    }
    if (!w) return h;
    const d = Math.sqrt(d2), s = seite || (quer >= 0 ? 1 : -1); let g = d <= WAND_NAH ? 1 : (WAND_WEIT - d) / (WAND_WEIT - WAND_NAH); g = g * g * (3 - 2 * g) * Math.max(0, 1 - jenseits / 1.2);
    wandoben = w.o + (w.o2 - w.o) * tb; const z = s > 0 ? wandoben : w.u + (w.u2 - w.u) * tb; wandseite = g > .01 ? s : 0; return h + (z - h) * g;
  };

  // 1. Ränder an den Rasterlinien teilen: welche Zellen sind geschnitten, wo grenzt etwas an die Fahrbahn?
  const schnitt = new Uint8Array(N * N), mitteTief = new Set(), schl = (x, y) => Math.round(x * 1000) * 131072 + Math.round(y * 1000);
  const stuecke = (c, tu) => {
    const n = c.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = c[i * 2] / 100, ay = c[i * 2 + 1] / 100, bx = c[j * 2] / 100, by = c[j * 2 + 1] / 100, t = [0, 1];
      for (let g = Math.floor(Math.min(ax, bx) / ZELLE) + 1; g * ZELLE < Math.max(ax, bx); g++) t.push((g * ZELLE - ax) / (bx - ax));
      for (let g = Math.floor(Math.min(ay, by) / ZELLE) + 1; g * ZELLE < Math.max(ay, by); g++) t.push((g * ZELLE - ay) / (by - ay));
      if (t.length > 2) t.sort((p, q) => p - q);
      let px = ax, py = ay;
      for (let k = 1; k < t.length; k++) {
        if (t[k] - t[k - 1] < 1e-7 && k < t.length - 1) continue;
        const qx = ax + (bx - ax) * t[k], qy = ay + (by - ay) * t[k]; tu(px, py, qx, qy); px = qx; py = qy;
      }
    }
  };
  for (const f of liste) for (const c of f.ringe) stuecke(c, (ax, ay, bx, by) => {
    const mx = (ax + bx) / 2, my = (ay + by) / 2, gx = mx / ZELLE, gy = my / ZELLE;
    if (!(Math.abs(gx - Math.round(gx)) < 1e-6 && Math.abs(ax - bx) < 1e-6) && !(Math.abs(gy - Math.round(gy)) < 1e-6 && Math.abs(ay - by) < 1e-6)) schnitt[Math.min(N - 1, Math.max(0, gy | 0)) * N + Math.min(N - 1, Math.max(0, gx | 0))] = 1;
    if (f.tief) mitteTief.add(schl(mx, my));
  });
  const amWeg = new Set(), amBord = new Set();
  if (mitteTief.size) for (const f of liste) if (!f.tief && !f.mauer) for (const c of f.ringe) stuecke(c, (ax, ay, bx, by) => {
    if (!mitteTief.has(schl((ax + bx) / 2, (ay + by) / 2))) return;
    const s = f.mat === bord ? amBord : amWeg; s.add(schl(ax, ay)); s.add(schl(bx, by));
  });

  // 2. Dreiecke
  const ort = new Liste(Float32Array, 24000), nor = new Liste(Int8Array, 32000), info = new Liste(Uint8Array, 32000), farbe = new Liste(Uint8Array, 32000), zellen = Array.from({ length: N * N }, () => []); let eckeNr = 0;
  const ecke = (x, y, h, nx, ny, nz, f, mat, winkel, modus, fa) => {
    ort.platz(3); nor.platz(4); info.platz(4); farbe.platz(4);
    ort.a[ort.n++] = x; ort.a[ort.n++] = h; ort.a[ort.n++] = -y;
    nor.a[nor.n++] = Math.round(nx * 127); nor.a[nor.n++] = Math.round(ny * 127); nor.a[nor.n++] = Math.round(nz * 127); nor.a[nor.n++] = 0;
    info.a[info.n++] = mat; info.a[info.n++] = winkel; info.a[info.n++] = modus; info.a[info.n++] = f.tief;
    farbe.a[farbe.n++] = fa[0]; farbe.a[farbe.n++] = fa[1]; farbe.a[farbe.n++] = fa[2]; farbe.a[farbe.n++] = 255;
    return eckeNr++;
  };
  const versatz = (f, x, y) => {
    if (f.tief) return -TIEF;
    if (f.mat !== bord && amWeg.size) { const s = schl(x, y); if (amWeg.has(s) && !amBord.has(s)) return -TIEF; }
    return rampen.length ? -absenkung(x, y) : 0;
  };
  const tmp = new Float64Array(64), tmp2 = new Float64Array(64), volle = [], randpunkte = new Map();
  // Punkte auf Zellgrenzen merken: ungeteilte Nachbarzellen müssen dieselben Punkte benutzen, sonst entstehen feine Risse
  const merkeRand = (x, y) => {
    const gx = x / ZELLE, gy = y / ZELLE, ix = Math.round(gx), iy = Math.round(gy), aufX = Math.abs(gx - ix) < 1e-6, aufY = Math.abs(gy - iy) < 1e-6; if (aufX === aufY) return;
    const k = aufX ? ix * 64 + Math.floor(gy) : 4096 + iy * 64 + Math.floor(gx), w = aufX ? y : x; let l = randpunkte.get(k); if (!l) randpunkte.set(k, l = []); if (!l.some((q) => Math.abs(q - w) < 1e-4)) l.push(w);
  };
  // Am Kachelrand läuft die Höhe gerade von Rasterpunkt zu Rasterpunkt, dann passt die Nachbarkachel immer
  const randhoehe = (x, y) => {
    const amX = x < 1e-6 || x > KACHEL - 1e-6, amY = y < 1e-6 || y > KACHEL - 1e-6, w = amX ? y : x; if (!amX && !amY || amX && amY) return NaN;
    const a = Math.floor(w / ZELLE) * ZELLE, t = (w - a) / ZELLE; if (t < 1e-6) return NaN; const h0 = amX ? hoehe(x, a) : hoehe(a, y); if (wandseite) return NaN; const h1 = amX ? hoehe(x, a + ZELLE) : hoehe(a + ZELLE, y); if (wandseite) return NaN; return h0 + (h1 - h0) * t;
  };
  for (const f of liste) {
    const merk = new Map();
    const punkt = (x, y) => {
      const s = schl(x, y); let k = merk.get(s);
      if (k === undefined) {
        let h = randhoehe(x, y), u = 0; if (h !== h) { h = hoehe(x, y); u = wandseite; } merkeRand(x, y);
        if (f.mauer) k = ecke(x, y, (u ? wandoben : h) + KRONE - .02, 0, 1, 0, f, f.mat, f.winkel, f.modus, f.farbe);                          // Mauerkrone, sichtbar wird sie durch mauern.js
        else { const gx = (hoehe(x + 1.5, y, u) - hoehe(x - 1.5, y, u)) / 3, gy = (hoehe(x, y + 1.5, u) - hoehe(x, y - 1.5, u)) / 3, l = Math.hypot(gx, gy, 1); k = ecke(x, y, h + versatz(f, x, y), -gx / l, 1 / l, gy / l, f, f.mat, f.winkel, f.modus, f.farbe); }
        merk.set(s, k);
      }
      return k;
    };
    const flach = [], ohr = [], loecher = [];
    f.ringe.forEach((c, i) => {
      if (i) loecher.push(flach.length / 2);
      for (let k = 0, n = c.length; k < n; k += 2) {
        const x = c[k], y = c[k + 1], a = (k + n - 2) % n, b = (k + 2) % n, ux = x - c[a], uy = y - c[a + 1], vx = c[b] - x, vy = c[b + 1] - y; flach.push(x / 100, y / 100);
        if (Math.abs(ux * vy - uy * vx) < .5) { const l = Math.hypot(ux, uy) || 1; ohr.push(x / 100 - uy / l * .002, y / 100 + ux / l * .002); } else ohr.push(x / 100, y / 100);    // Punkte mitten auf einer geraden Kante würde earcut weglassen: 2 mm nach innen
      }
    });
    const dre = flach.length === 6 ? [0, 1, 2] : earcut(ohr, loecher.length ? loecher : null, 2);
    const voll = new Set();
    for (let t = 0; t < dre.length; t += 3) {
      const a = dre[t] * 2; let b = dre[t + 1] * 2, c = dre[t + 2] * 2; const ax = flach[a], ay = flach[a + 1]; let bx = flach[b], by = flach[b + 1], cx = flach[c], cy = flach[c + 1];
      const fl = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(fl) < 1e-6) continue;
      if (fl < 0) { [bx, by, cx, cy] = [cx, cy, bx, by]; }
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) / ZELLE + 1e-7)), i1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx) / ZELLE - 1e-7) - 1), j0 = Math.max(0, Math.floor(Math.min(ay, by, cy) / ZELLE + 1e-7)), j1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy) / ZELLE - 1e-7) - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const z = j * N + i, x0 = i * ZELLE, y0 = j * ZELLE, x1 = x0 + ZELLE, y1 = y0 + ZELLE;
        if (!schnitt[z]) {
          const mx = x0 + ZELLE / 2, my = y0 + ZELLE / 2;
          if ((bx - ax) * (my - ay) - (by - ay) * (mx - ax) >= -1e-9 && (cx - bx) * (my - by) - (cy - by) * (mx - bx) >= -1e-9 && (ax - cx) * (my - cy) - (ay - cy) * (mx - cx) >= -1e-9) voll.add(z);
          continue;
        }
        // Dreieck auf die Zelle zuschneiden (Sutherland-Hodgman)
        let p = tmp, q = tmp2, n = 3; p[0] = ax; p[1] = ay; p[2] = bx; p[3] = by; p[4] = cx; p[5] = cy;
        for (let s = 0; s < 4 && n; s++) {
          const achse = s >> 1, w = s === 0 ? x0 : s === 1 ? x1 : s === 2 ? y0 : y1, v = s & 1 ? -1 : 1; let m = 0, k = n - 1, dk = (p[k * 2 + achse] - w) * v;
          for (let e = 0; e < n; e++) {
            const de = (p[e * 2 + achse] - w) * v;
            if ((de >= 0) !== (dk >= 0) && Math.abs(de) > 1e-9 && Math.abs(dk) > 1e-9) { const r = dk / (dk - de); q[m * 2] = p[k * 2] + (p[e * 2] - p[k * 2]) * r; q[m * 2 + 1] = p[k * 2 + 1] + (p[e * 2 + 1] - p[k * 2 + 1]) * r; q[m * 2 + achse] = w; m++; }
            if (de >= -1e-9) { q[m * 2] = p[e * 2]; q[m * 2 + 1] = p[e * 2 + 1]; m++; }
            k = e; dk = de;
          }
          [p, q] = [q, p]; n = m;
        }
        if (n < 3) continue;
        const erst = punkt(p[0], p[1]); let vor = punkt(p[2], p[3]);
        for (let e = 2; e < n; e++) { const nun = punkt(p[e * 2], p[e * 2 + 1]); if (erst !== vor && vor !== nun && erst !== nun) zellen[z].push(erst, vor, nun); vor = nun; }
      }
    }
    if (voll.size) volle.push([voll, punkt]);
    // 3. Senkrechte Seite von Bordstein, Verkehrsinsel und Gehweg zur Fahrbahn hin
    if (!f.tief && !f.mauer && mitteTief.size) for (const c of f.ringe) stuecke(c, (ax, ay, bx, by) => {
      const mx = (ax + bx) / 2, my = (ay + by) / 2; if (!mitteTief.has(schl(mx, my))) return;
      const oa = versatz(f, ax, ay), ob = versatz(f, bx, by); if (oa + TIEF < .004 && ob + TIEF < .004) return;
      const l = Math.hypot(bx - ax, by - ay); if (l < 1e-4) return;
      const ha = hoehe(ax, ay), hb = hoehe(bx, by), nx = (by - ay) / l, ny = -(bx - ax) / l;                  // Außenringe laufen gegen den Uhrzeigersinn: rechts ist außen
      const w = Math.round(((Math.atan2(by - ay, bx - ax) * 180 / Math.PI % 180 + 180) % 180) / 3) % 60, z = Math.min(N - 1, Math.max(0, my / ZELLE | 0)) * N + Math.min(N - 1, Math.max(0, mx / ZELLE | 0));
      const fa = f.mat === bord ? f.farbe : bordfarbe, v = (x, y, h) => ecke(x, y, h, nx, 0, -ny, f, bord, w, 0, fa), p = v(ax, ay, ha - TIEF - .02), q = v(bx, by, hb - TIEF - .02), r = v(bx, by, hb + ob), s = v(ax, ay, ha + oa);
      zellen[z].push(p, q, r, p, r, s);
    });
  }
  // 4. Ungeteilte Zellen: zwei Dreiecke, oder ein Fächer, wenn am Rand Punkte der Nachbarn liegen
  for (const [voll, punkt] of volle) for (const z of voll) {
    const i = z % N, j = z / N | 0, x0 = i * ZELLE, y0 = j * ZELLE, x1 = x0 + ZELLE, y1 = y0 + ZELLE, r = [randpunkte.get(4096 + j * 64 + i), randpunkte.get((i + 1) * 64 + j), randpunkte.get(4096 + (j + 1) * 64 + i), randpunkte.get(i * 64 + j)];
    if (r.some((q) => q)) {
      const ring = [punkt(x0, y0)], auf = (l) => (l ? l.slice().sort((a, b) => a - b) : []), ab = (l) => auf(l).reverse();
      for (const x of auf(r[0])) ring.push(punkt(x, y0)); ring.push(punkt(x1, y0)); for (const y of auf(r[1])) ring.push(punkt(x1, y)); ring.push(punkt(x1, y1)); for (const x of ab(r[2])) ring.push(punkt(x, y1)); ring.push(punkt(x0, y1)); for (const y of ab(r[3])) ring.push(punkt(x0, y));
      const m = punkt(x0 + 2, y0 + 2); ring.forEach((a, k) => { const b = ring[(k + 1) % ring.length]; if (a !== b) zellen[z].push(m, a, b); }); continue;
    }
    const a = punkt(x0, y0), b = punkt(x1, y0), c = punkt(x1, y1), d = punkt(x0, y1), mi = 2 * hoehe(x0 + 2, y0 + 2);
    if (Math.abs(ort.a[a * 3 + 1] + ort.a[c * 3 + 1] - mi) < Math.abs(ort.a[b * 3 + 1] + ort.a[d * 3 + 1] - mi)) zellen[z].push(a, b, c, a, c, d); else zellen[z].push(a, b, d, b, c, d);
  }
  const start = new Uint32Array(N * N + 1); let n = 0; for (let z = 0; z < N * N; z++) { start[z] = n; n += zellen[z].length; } start[N * N] = n;
  const index = eckeNr > 65535 ? new Uint32Array(n) : new Uint16Array(n); n = 0; for (const z of zellen) for (const v of z) index[n++] = v;
  return { ort: ort.fertig(), nor: nor.fertig(), info: info.fertig(), farbe: farbe.fertig(), index, start };
}

if (typeof self !== 'undefined') self.onmessage = async ({ data: d }) => {
  if (d.tu === 'start') { bord = d.bord; materialien = d.boden; return; }
  if (d.tu === 'vergiss') { bloecke.delete(d.i + '_' + d.j); return; }
  try {
    const B = await holeBlock(d.i, d.j, d.url), t = performance.now(), k = baue(B, d.nr);
    self.postMessage({ schluessel: d.schluessel, ...k, ms: performance.now() - t }, [k.ort.buffer, k.nor.buffer, k.info.buffer, k.farbe.buffer, k.index.buffer, k.start.buffer]);
  } catch (e) { self.postMessage({ schluessel: d.schluessel, fehler: String(e) }); }
};

export { lies, baue, gelaende };                   // nur für Prüfungen außerhalb des Spiels
