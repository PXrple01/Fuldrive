// Stadtplan: kleine runde Karte und großer Plan. Dunkler Grund, helle Straßen, bunte Symbole, damit man alles sofort erkennt.
import { KARTE } from './gemeinsam.js';

// Meter östlich/nördlich der Stadtmitte und Blickrichtung (0 = Norden, 90 = Osten)
export const ZOB = { name: 'ZOB Fulda', x: 575.5, y: 141.5, kurs: 319 };
export const ORTE = [
  { name: 'Bahnhof', x: 520, y: 236, kurs: 50, art: 'bahnhof' }, { name: 'Segelflugplatz Johannisau', x: -775, y: -1590, kurs: 240, art: 'flug' }, { name: 'Domplatz', x: -205, y: 190, kurs: 283 }, { name: 'Universitätsplatz', x: 190, y: -30, kurs: 250 },
  { name: 'Schlossgarten', x: 60, y: 330, kurs: 15 }, { name: 'Aschenberg', x: -1212, y: 2492, kurs: 40 }, { name: 'Horas', x: -1194, y: 1388, kurs: 180 },
  { name: 'Maberzeller Straße', x: -1700, y: 760, kurs: 245 }, { name: 'Fuldaer Weg', x: -1500, y: 1140, kurs: 60 }, { name: 'Frauenberg', x: -353, y: 960, kurs: 190 }, { name: 'Ziehers-Nord', x: 1376, y: 1209, kurs: 200 },
];
const TEILE = [['Aschenberg', -1282, 2514, 620], ['Horas', -1194, 1388, 480], ['Niesig', 166, 3191, 560], ['Neuenberg', -1031, -474, 480], ['Lehnerz', 1705, 2318, 560], ['Ziehers-Nord', 1376, 1209, 480], ['Ziehers-Süd', 2257, -309, 480],
  ['Münsterfeld', -1826, 295, 380], ['Fulda-Galerie', -2138, -1289, 560], ['Frauenberg', -353, 986, 300], ['Petersberg', 2556, 914, 500], ['Edelzell', 2022, -2821, 560], ['Kohlhaus', 290, -2856, 480], ['Bachrain', 2372, -1606, 450], ['Innenstadt', 60, 0, 620]];

const SCHRIFT = 'DINish, "DIN Alternate", Bahnschrift, sans-serif';
export const WEGFARBE = '#c46bff', DUNKEL = '#11151a';
// Straßen nach Wichtigkeit: [Farbe, Mindestbreite in Bildpunkten]
const KLASSEN = [['#56616b', .9], ['#909ca6', 1.7], ['#c4ccd1', 2.6], ['#f3f4f2', 3.6], ['#ffffff', 4.6]];
const klasse = (e) => (e.zu || e.rang < 1 ? 0 : e.rang < 4 ? 1 : e.rang === 4 ? 2 : e.rang < 7 ? 3 : 4);

// ---------- Symbole ----------
// Zeichnungen auf einem Feld von 24 × 24
const FORM = {
  bahnhof: 'M8 3h8a3 3 0 0 1 3 3v8.500a3 3 0 0 1-3 3l2 3h-2.500l-1.300-2h-4.400l-1.300 2H6l2-3a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM7.500 6.500v4.500h9V6.500zM8.700 13a1.200 1.200 0 1 0 .01 0zM15.300 13a1.200 1.200 0 1 0 .01 0z',
  flug: 'M12 1.500c1.100 0 1.700 1.100 1.700 2.600v4.700l8.300 5v2.200l-8.300-2.600v4.500l2.500 2v1.700L12 20.500l-4.200 1.100v-1.700l2.500-2v-4.500L2 16v-2.200l8.300-5V4.100c0-1.500.6-2.600 1.700-2.600z',
  klinik: 'M9.300 3.500h5.400v5.800h5.800v5.400h-5.800v5.800H9.300v-5.800H3.500V9.300h5.800z',
  tanken: 'M4.500 3h9v8.500h1.300a1.700 1.700 0 0 1 1.700 1.700v4.100a.9.9 0 0 0 1.800 0V9.800l-2.600-2.600 1.200-1.200 3.200 3.200v8.100a2.600 2.600 0 0 1-5.200 0v-4.100h-1.400V21h-9zM6.500 5v4.500h5V5z',
  polizei: 'M12 2l2.200 3 3.600-1 .1 3.700 3.500 1.200L19.300 12l2.100 3.100-3.500 1.200-.1 3.700-3.600-1L12 22l-2.200-3-3.600 1-.1-3.700-3.500-1.200L4.700 12 2.600 8.900l3.500-1.200L6.200 4l3.600 1zM12 8.500a3.500 3.500 0 1 0 .01 0z',
  blitzer: 'M2.500 7h4.300l1.800-2.700h6.800L17.200 7h4.300v12.500h-19zM12 9.200a3.900 3.900 0 1 0 .01 0zM12 11a2.100 2.100 0 1 1-.01 0z',
  feuerwehr: 'M12.500 1.500c.6 4.300 5.500 6.300 5.500 12a6 6 0 0 1-12 0c0-2.600 1.300-4 2.400-5.200.3 1.700.9 2.600 1.900 2.900-.6-3.700.2-7.100 2.200-9.700z',
};
export const SYMBOLE = { zob: ['ZOB und Bushalte', '#ffd21f'], bahnhof: ['Bahnhof', '#12968f'], flug: ['Flugplatz', '#2f9df0'], blitzer: ['Blitzer', '#ffffff'], klinik: ['Krankenhaus', '#22a35a'], polizei: ['Polizei', '#2a62d4'], tanken: ['Tankstelle', '#e58a17'], feuerwehr: ['Feuerwehr', '#d9362c'] };
const formen = {};
export function symbol(g, art, x, y, r) {          // r = Radius in Bildpunkten
  g.save(); g.translate(x, y); g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = SYMBOLE[art][1]; g.fill(); g.lineWidth = r * .24; g.strokeStyle = DUNKEL; g.stroke();
  if (art === 'zob') { g.beginPath(); g.arc(0, 0, r * .76, 0, 7); g.lineWidth = r * .17; g.strokeStyle = '#0a7a34'; g.stroke(); g.font = `700 ${r * 1.25}px ${SCHRIFT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#0a7a34'; g.fillText('H', 0, r * .09); }
  else {
    if (art === 'blitzer') { g.beginPath(); g.arc(0, 0, r * .87, 0, 7); g.lineWidth = r * .2; g.strokeStyle = '#d9241c'; g.stroke(); }
    const m = r * (art === 'blitzer' ? .047 : .055); g.scale(m, m); g.translate(-12, -12); g.fillStyle = art === 'blitzer' ? DUNKEL : '#fff'; g.fill(formen[art] ||= new Path2D(FORM[art]), 'evenodd');
  }
  g.restore();
}
function pfeil(g, x, y, w, r) { g.save(); g.translate(x, y); g.rotate(w); g.beginPath(); g.moveTo(0, -r * 1.25); g.lineTo(r * .92, r); g.lineTo(0, r * .52); g.lineTo(-r * .92, r); g.closePath(); g.lineJoin = 'round'; g.lineWidth = r * .55; g.strokeStyle = DUNKEL; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore(); }

export class Karte {
  constructor(bild, netz, hindernisse, plan) {
    this.bild = bild; this.netz = netz; this.hindernisse = hindernisse; this.bahn = plan.bahn.map((l) => Float32Array.from(l, (v) => v / 10));
    this.symbole = [{ art: 'zob', x: 571, y: 147, name: 'ZOB Fulda' }, { art: 'zob', x: 64, y: 175, name: 'Busbahnhof Stadtschloss' }, { art: 'bahnhof', x: 538, y: 282, name: 'Bahnhof Fulda' }, { art: 'flug', x: -775, y: -1640, name: 'Segelflugplatz Johannisau' },
      ...netz.meta.blitzer.map((b) => ({ art: 'blitzer', x: b.x, y: b.y, name: `Blitzer ${b.strasse}`, v: b.v })), ...plan.symbole.map(([art, x, y, name]) => ({ art, x, y, name: name || SYMBOLE[art][0] }))];
    this.teile = [[], [], [], [], []]; for (const e of netz.kanten) this.teile[klasse(e)].push(e);
  }
  strasseBei(x, y, weit = 1, nur = null) { return this.netz.strasseBei(x, y, weit, nur); }
  route(x1, y1, x2, y2) { return this.netz.route(x1, y1, x2, y2); }
  teilBei(x, y) { let b = null, w = 1; for (const [n, a, c, r] of TEILE) { const d = Math.hypot(x - a, y - c) / r; if (d < w) { w = d; b = n; } } return b; }

  // Zeichnet einen Ausschnitt: Mitte cx/cy in Metern, mpp = Meter pro Pixel, d = Pixeldichte des Bildschirms
  male(g, b, h, cx, cy, mpp, d, { route, namen } = {}) {
    const X = (x) => (x - cx) / mpp + b / 2, Y = (y) => h / 2 - (y - cy) / mpp, W = b / 2 * mpp, H = h / 2 * mpp, m = mpp * d;       // m = Meter pro sichtbarem Bildpunkt
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#1f252c'; g.fillRect(0, 0, b, h);
    const s = this.bild.width / KARTE.breit, sx = Math.max(0, (cx - W - KARTE.links) * s), sy = Math.max(0, (KARTE.unten + KARTE.hoch - cy - H) * s), ex = Math.min(this.bild.width, (cx + W - KARTE.links) * s), ey = Math.min(this.bild.height, (KARTE.unten + KARTE.hoch - cy + H) * s);
    if (ex > sx && ey > sy) g.drawImage(this.bild, sx, sy, ex - sx, ey - sy, X(KARTE.links + sx / s), Y(KARTE.unten + KARTE.hoch - sy / s), (ex - sx) / s / mpp, (ey - sy) / s / mpp);
    if (m < 1.3) {                                // nah dran: Hauswände als feine helle Linien
      const q = this.hindernisse.s, n = this.hindernisse.haeuser * 6; g.beginPath();
      this.hindernisse.strecken(cx - W, cy - H, cx + W, cy + H, (i) => { if (i < n) { g.moveTo(X(q[i]), Y(q[i + 1])); g.lineTo(X(q[i + 2]), Y(q[i + 3])); } });
      g.strokeStyle = '#8f9dab'; g.lineWidth = Math.max(.8 * d, .35 / mpp); g.stroke();
    }
    g.lineCap = g.lineJoin = 'round';
    const drin = (e) => e.x1 > cx - W - 20 && e.x0 < cx + W + 20 && e.y1 > cy - H - 20 && e.y0 < cy + H + 20, linie = (e) => { g.moveTo(X(e.x[0]), Y(e.y[0])); for (let i = 1; i < e.x.length; i++) g.lineTo(X(e.x[i]), Y(e.y[i])); };
    // Bahngleise
    g.beginPath(); for (const l of this.bahn) { g.moveTo(X(l[0]), Y(l[1])); for (let i = 2; i < l.length; i += 2) g.lineTo(X(l[i]), Y(l[i + 1])); }
    g.lineWidth = Math.max(2.6 * d, 4 / mpp); g.strokeStyle = DUNKEL; g.stroke(); g.lineWidth = Math.max(1.5 * d, 2.6 / mpp); g.strokeStyle = '#a88b6d'; g.setLineDash([7 * d, 6 * d]); g.lineCap = 'butt'; g.stroke(); g.setLineDash([]); g.lineCap = 'round';
    // Straßen: erst die dunklen Ränder, dann die Flächen, unwichtige zuerst
    const da = this.teile.map((l, k) => (k < 1 && m > 4.5 ? [] : l.filter(drin)));
    for (const rand of [1, 0]) da.forEach((liste, k) => {
      const [farbe, mind] = KLASSEN[k], gruppen = new Map(), dick = m > 4 ? .72 : 1;
      for (const e of liste) { const w = Math.round(Math.max(mind * d * dick, e.breit * (k > 2 ? 1.25 : 1.05) / mpp) * 2) / 2; let l = gruppen.get(w); if (!l) gruppen.set(w, l = []); l.push(e); }
      for (const [w, l] of gruppen) { g.beginPath(); for (const e of l) linie(e); g.lineWidth = w + (rand ? 2.2 * d : 0); g.strokeStyle = rand ? DUNKEL : farbe; g.stroke(); }
    });
    if (route && route.length > 1) for (const [w, f] of [[9.5, DUNKEL], [5.8, WEGFARBE]]) { g.beginPath(); route.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.lineWidth = w * d; g.strokeStyle = f; g.stroke(); }
    if (namen) { const belegt = []; this.orte(g, X, Y, b, h, m, d, belegt); if (m < 2.8) this.beschrifte(g, da.slice(1).flat(), X, Y, b, h, mpp, d, belegt); }
  }

  // Stadtteile und bekannte Orte
  orte(g, X, Y, b, h, m, d, belegt) {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const schreibe = (t, x, y, gr, farbe) => { const w = g.measureText(t).width / 2 + 4 * d; if (x < -w || x > b + w || y < -gr || y > h + gr || belegt.some((q) => Math.abs(q.x - x) < q.w + w && Math.abs(q.y - y) < q.h + gr * .7)) return; belegt.push({ x, y, w, h: gr * .7 }); g.lineWidth = 4.5 * d; g.strokeStyle = 'rgba(14,18,22,.88)'; g.strokeText(t, x, y); g.fillStyle = farbe; g.fillText(t, x, y); };
    for (const s of this.symbole) { const x = X(s.x), y = Y(s.y); if (x > 0 && y > 0 && x < b && y < h) belegt.push({ x, y, w: 13 * d, h: 13 * d }); }
    if (m > .9) for (const o of ORTE) if (!o.art && !TEILE.some((t) => t[0] === o.name)) { g.font = `700 ${15 * d}px ${SCHRIFT}`; schreibe(o.name, X(o.x), Y(o.y), 15 * d, '#ffffff'); }
    if (m > 1.7) { if ('letterSpacing' in g) g.letterSpacing = 1.4 * d + 'px'; for (const [n, x, y] of TEILE) { g.font = `700 ${16 * d}px ${SCHRIFT}`; schreibe(n.toUpperCase(), X(x), Y(y), 17 * d, '#ffe27a'); } if ('letterSpacing' in g) g.letterSpacing = '0px'; }
  }
  // Straßennamen
  beschrifte(g, da, X, Y, b, h, mpp, d, belegt) {
    const gr = 13.5 * d; g.font = `700 ${gr}px ${SCHRIFT}`; const zug = new Map();        // Straßen bestehen aus vielen Stücken: das längste sichtbare gerade Stück bekommt den Namen
    for (const e of da) if (e.name) for (let i = 0; i + 1 < e.x.length; i++) {
      let k = Math.min(e.x.length - 1, i + 1); const x1 = X(e.x[i]), y1 = Y(e.y[i]), w = Math.atan2(Y(e.y[k]) - y1, X(e.x[k]) - x1); while (k + 1 < e.x.length) { const v = Math.atan2(Y(e.y[k + 1]) - Y(e.y[k]), X(e.x[k + 1]) - X(e.x[k])); if (Math.abs(Math.sin(v - w)) > .22 || Math.cos(v - w) < 0) break; k++; }
      const x2 = X(e.x[k]), y2 = Y(e.y[k]), l = Math.hypot(x2 - x1, y2 - y1), mx = (x1 + x2) / 2, my = (y1 + y2) / 2; if (mx < 0 || my < 0 || mx > b || my > h) continue;
      let z = zug.get(e.name); if (!z) zug.set(e.name, z = { l: 0, art: 0, ganz: 0 }); z.ganz += l; z.art = Math.max(z.art, e.rang); if (l > z.l) Object.assign(z, { l, mx, my, w: Math.atan2(y2 - y1, x2 - x1) }); i = k - 1;
    }
    for (const [name, z] of [...zug].sort((p, q) => q[1].art - p[1].art || q[1].ganz - p[1].ganz)) {
      const breit = g.measureText(name).width; if (z.l < breit * .62) continue; const c = Math.abs(Math.cos(z.w)), s = Math.abs(Math.sin(z.w)), w = breit / 2 * c + gr * .6 * s, H = breit / 2 * s + gr * .6 * c;
      if (belegt.some((q) => Math.abs(q.x - z.mx) < q.w + w && Math.abs(q.y - z.my) < q.h + H)) continue; belegt.push({ x: z.mx, y: z.my, w, h: H });
      let v = z.w; if (v > Math.PI / 2) v -= Math.PI; if (v < -Math.PI / 2) v += Math.PI;
      g.save(); g.translate(z.mx, z.my); g.rotate(v); g.lineWidth = 4 * d; g.strokeStyle = 'rgba(14,18,22,.92)'; g.strokeText(name, 0, 0); g.fillStyle = '#fff'; g.fillText(name, 0, 0); g.restore();
    }
  }
}

// ---------- Runde Karte im Spiel ----------
// Das Kartenbild wird nur selten neu gemalt, dazwischen dreht und schiebt es der Browser. Symbole und Pfeil liegen in einem zweiten Bild darüber und bleiben aufrecht
export class KleineKarte {
  constructor(el, karte) { this.el = el; this.karte = karte; [this.bild, this.zeichen] = el.querySelectorAll('canvas'); this.R = 90; this.alt = null; }

  schritt(dt, x, y, kurs, blick, tempo, ziel, route, punkte = []) {
    const D = this.el.clientWidth, d = Math.min(2, devicePixelRatio || 1); if (!D) return;
    this.R += ((tempo > 4 ? 120 + Math.min(tempo > 60 ? 700 : 170, tempo * 5) : 88) - this.R) * Math.min(1, dt * .8);
    const a = this.alt;
    if (!a || Math.hypot(x - a.x, y - a.y) > a.R * .32 || Math.abs(this.R / a.R - 1) > .12 || a.route !== route || a.D !== D) {
      const S = Math.round(D * 1.55), R = this.R; this.bild.width = this.bild.height = S * d; this.bild.style.width = this.bild.style.height = S + 'px';
      this.alt = { x, y, R, route, D, S, mpp: 2 * R / D }; this.karte.male(this.bild.getContext('2d'), S * d, S * d, x, y, 2 * R / D / d, d, { route });
    }
    const q = this.alt, m = q.R / this.R;         // Meter pro Pixel im fertigen Bild und jetzt
    this.bild.style.transform = `translate(${D / 2}px,${D / 2}px) rotate(${-blick}rad) scale(${m}) translate(${-(x - q.x) / q.mpp - q.S / 2}px,${(y - q.y) / q.mpp - q.S / 2}px)`;
    const z = this.zeichen, P = Math.round(D * d); if (z.width !== P) { z.width = z.height = P; } const g = z.getContext('2d'), M = P / 2, C = Math.cos(blick), S = Math.sin(blick), f = M / this.R, gr = D < 150 ? 8.5 : 10.5;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, P, P);
    const ort = (o, rand) => { const dx = o.x - x, dy = o.y - y; let u = (dx * C - dy * S) * f, v = -(dx * S + dy * C) * f; const l = Math.hypot(u, v), max = M - rand * d; if (l > max) { if (!o.immer) return null; u *= max / l; v *= max / l; } return [M + u, M + v]; };
    for (const s of this.karte.symbole) { const o = ort(s, 5); if (o) symbol(g, s.art, o[0], o[1], gr * d); }
    for (const s of punkte) { const o = ort(s, 6); if (o) { g.beginPath(); g.arc(o[0], o[1], (s.r || 4) * d, 0, 7); g.fillStyle = s.farbe; g.fill(); g.lineWidth = 1.6 * d; g.strokeStyle = DUNKEL; g.stroke(); } }
    if (ziel) { const o = ort({ ...ziel, immer: true }, 11); g.beginPath(); g.arc(o[0], o[1], 7.5 * d, 0, 7); g.fillStyle = WEGFARBE; g.fill(); g.lineWidth = 2.6 * d; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 1.4 * d; g.beginPath(); g.arc(o[0], o[1], 9.4 * d, 0, 7); g.strokeStyle = DUNKEL; g.stroke(); }
    pfeil(g, M, M, kurs - blick, 8.6 * d);
    const n = [M - S * (M - 10 * d), M - C * (M - 10 * d)]; g.beginPath(); g.arc(n[0], n[1], 9 * d, 0, 7); g.fillStyle = DUNKEL; g.fill(); g.font = `700 ${13 * d}px ${SCHRIFT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('N', n[0], n[1] + .8 * d);
  }
}

// ---------- Großer Plan zum Schieben und Zoomen ----------
export class GrosserPlan {
  constructor(el, karte, tippen) {
    this.el = el; this.karte = karte; this.bild = el.querySelector('canvas'); this.x = this.y = 0; this.mpp = 1.9; this.zeigt = {};
    const f = new Map(); let weg = 0, abstand = 0;
    const b = this.bild, ort = (e) => { const r = b.getBoundingClientRect(); return [this.x + (e.clientX - r.left - r.width / 2) * this.mpp, this.y - (e.clientY - r.top - r.height / 2) * this.mpp]; };
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); f.set(e.pointerId, [e.clientX, e.clientY]); if (f.size === 1) weg = 0; abstand = 0; });
    b.addEventListener('pointermove', (e) => {
      const a = f.get(e.pointerId); if (!a) return; const dx = e.clientX - a[0], dy = e.clientY - a[1]; f.set(e.pointerId, [e.clientX, e.clientY]); weg += Math.abs(dx) + Math.abs(dy);
      if (f.size === 2) { const [p, q] = [...f.values()], l = Math.hypot(p[0] - q[0], p[1] - q[1]); if (abstand) this.zoom(abstand / l, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); abstand = l; }
      this.x -= dx * this.mpp / f.size; this.y += dy * this.mpp / f.size; this.male();
    });
    // Tippen: liegt ein Symbol unter dem Finger, wird genau dieser Ort das Ziel
    const los = (e) => { if (f.size === 1 && weg < 8 && e.type === 'pointerup') { const [x, y] = ort(e); let s = null, w = 16 * this.mpp; for (const q of karte.symbole) { const l = Math.hypot(q.x - x, q.y - y); if (l < w) { w = l; s = q; } } if (s) tippen(s.x, s.y, s.name); else tippen(x, y); } f.delete(e.pointerId); abstand = 0; };
    b.addEventListener('pointerup', los); b.addEventListener('pointercancel', los);
    b.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(Math.sign(e.deltaY) * .18), e.clientX, e.clientY); }, { passive: false });
    this.beobachter = new ResizeObserver(() => this.male()); this.beobachter.observe(b);
  }
  zoom(mal, px, py) {
    const r = this.bild.getBoundingClientRect(), alt = this.mpp, ox = (px ?? r.left + r.width / 2) - r.left - r.width / 2, oy = (py ?? r.top + r.height / 2) - r.top - r.height / 2;
    this.mpp = Math.min(9, Math.max(.3, this.mpp * mal)); this.x += ox * (alt - this.mpp); this.y -= oy * (alt - this.mpp); this.male();
  }
  male() { if (this.bald) return; this.bald = requestAnimationFrame(() => { this.bald = 0; this.jetzt(); }); }
  jetzt() {
    const b = this.bild, d = Math.min(2, devicePixelRatio || 1), W = b.clientWidth, H = b.clientHeight; if (!W || !H) return;
    this.x = Math.min(KARTE.links + KARTE.breit, Math.max(KARTE.links, this.x)); this.y = Math.min(KARTE.unten + KARTE.hoch, Math.max(KARTE.unten, this.y));
    if (b.width !== Math.round(W * d) || b.height !== Math.round(H * d)) { b.width = Math.round(W * d); b.height = Math.round(H * d); }
    const g = b.getContext('2d'), { spieler, ziel, route, punkte = [] } = this.zeigt; this.karte.male(g, b.width, b.height, this.x, this.y, this.mpp / d, d, { route, namen: true });
    const X = (x) => ((x - this.x) / this.mpp + W / 2) * d, Y = (y) => (H / 2 - (y - this.y) / this.mpp) * d, r = this.mpp > 4.5 ? 9 : 12;
    for (const s of [...this.karte.symbole].reverse()) symbol(g, s.art, X(s.x), Y(s.y), r * d);
    for (const s of punkte) { g.beginPath(); g.arc(X(s.x), Y(s.y), 5 * d, 0, 7); g.fillStyle = s.farbe; g.fill(); g.lineWidth = 1.8 * d; g.strokeStyle = DUNKEL; g.stroke(); }
    if (ziel) { const x = X(ziel.x), y = Y(ziel.y); g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 5 * d, y - 12 * d, x - 13 * d, y - 17 * d, x - 13 * d, y - 27 * d); g.arc(x, y - 27 * d, 13 * d, Math.PI, 0); g.bezierCurveTo(x + 13 * d, y - 17 * d, x + 5 * d, y - 12 * d, x, y); g.fillStyle = WEGFARBE; g.lineWidth = 5 * d; g.strokeStyle = DUNKEL; g.stroke(); g.fill(); g.lineWidth = 2 * d; g.strokeStyle = '#fff'; g.stroke(); g.beginPath(); g.arc(x, y - 27 * d, 4.8 * d, 0, 7); g.fillStyle = '#fff'; g.fill(); }
    if (spieler) { g.beginPath(); g.arc(X(spieler.x), Y(spieler.y), 21 * d, 0, 7); g.fillStyle = 'rgba(255,255,255,.18)'; g.fill(); pfeil(g, X(spieler.x), Y(spieler.y), spieler.kurs, 12 * d); }
  }
}
