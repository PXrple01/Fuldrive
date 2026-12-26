// Wichtige Gebäude: alles, was vor oder auf ihren Wänden steht (Pfeiler, Gesimse, Vordächer, Türme, Uhren). Wände und Fenster selbst
// beschreibt pipeline/handwand.py. Jede Wand hat ihr eigenes Achsenkreuz: u nach rechts, v hoch über dem Wandfuß, w nach außen.
import * as THREE from '../bibliothek/three.module.min.js';
import { Ding, Bogen, dingstoff } from './ding.js';

const S = 'DINish, "Arial Narrow", Arial, sans-serif', V = THREE.Vector3;

function bilder() {
  const b = new Bogen(1024, 1024), f = {};
  f.fries = b.feld(512, 64, (g, w, h) => {                                 // Schlaufenfries am Bahnhof
    g.fillStyle = '#b9b0a2'; g.fillRect(0, 0, w, h); g.lineWidth = 3.2; const n = 16, t = w / n;
    for (const [c, d] of [['#8a8174', 1.6], ['#d6cec1', 0]]) { g.strokeStyle = c; for (let i = 0; i <= n; i++) { const x = i * t + d; g.beginPath(); g.ellipse(x, 36 + d, t * .40, 21, 0, -.35 * Math.PI, 1.35 * Math.PI); g.stroke(); g.beginPath(); g.moveTo(x - t * .27, 22 + d); g.lineTo(x - t * .5, 6 + d); g.moveTo(x + t * .27, 22 + d); g.lineTo(x + t * .5, 6 + d); g.stroke(); } }
  });
  f.bahnhof = b.feld(256, 110, (g, w, h) => { g.fillStyle = '#f7f6f2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d2222a'; g.lineWidth = 13; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 16); g.stroke(); g.fillStyle = '#d2222a'; g.font = `700 50px ${S}`; g.fillText('BAHNHOF', w / 2, h / 2 + 3, w - 44); });
  f.plan = b.feld(180, 130, (g, w, h) => { g.fillStyle = '#e8cf4a'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d2f5e'; g.fillRect(0, 0, w, 16); g.fillStyle = '#5a5230'; for (let i = 0; i < 17; i++) for (let k = 0; k < 6; k++) if ((i * 5 + k * 3) % 7) g.fillRect(8 + k * 28, 24 + i * 6, 22, 2.4); });
  f.aushang = b.feld(180, 130, (g, w, h) => { g.fillStyle = '#e9e9e6'; g.fillRect(0, 0, w, h); g.fillStyle = '#c33a30'; g.fillRect(10, 14, 48, 34); g.fillStyle = '#f7f7f4'; g.fillRect(66, 12, 100, 66); g.fillStyle = '#777'; for (let i = 0; i < 8; i++) g.fillRect(72, 20 + i * 7, 60 + (i * 17) % 28, 2.5); g.fillStyle = '#3b6ea5'; g.fillRect(12, 58, 46, 60); });
  f.bank = b.feld(400, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#e2552b'; g.font = `700 58px Rockwell, "Roboto Slab", Georgia, serif`; g.fillText('Sparda-Bank', w / 2, h / 2 + 4, w - 8); });
  f.stein = b.feld(8, 8, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); });
  return [b.textur(), f];
}

export function baueWahrzeichen(lagen, daten) {
  const { waende, kaesten } = daten, [bild, F] = bilder(), d = new Ding(lagen), fern = new Ding(lagen), hindernisse = [];
  // Achsenkreuz einer Wand: x = u, y = v, z = w (nach außen)
  const rahmen = (nr) => { const [x, y, z, nx, ny] = waende[nr]; return new THREE.Matrix4().makeBasis(new V(-ny, 0, -nx), new V(0, 1, 0), new V(nx, 0, -ny)).setPosition(x, z, -y); };
  const an = (nr, tu, q = d) => { if (waende[nr]) q.mit(rahmen(nr), () => tu(q, waende[nr][5], waende[nr][6])); };
  const nach = new Map(); for (const k of kaesten) (nach.get(k[0]) || nach.set(k[0], []).get(k[0])).push(k);
  for (const [nr, l] of nach) an(nr, (q) => { for (const [, u0, u1, v0, v1, w0, w1, farbe, stoff, mass, glanz] of l) q.farbe(farbe, stoff === 'fugen' ? { stoff: 'putz', mass: 2.5, glanz, art: 7, leucht: mass * 10 } : { stoff, mass, glanz }).kasten(u0, u1, v0, v1, w0, w1, w0 === 0 ? 'h' : ''); });

  const MINT = 'a9c6ae', SAND = 'a98d6f', PLATTEN = { stoff: 'putz', mass: 2.5, art: 7, leucht: 12 }, METALL = '74797e', GLAS = '3c4a50';
  /** Bogendach (Tonne) quer zur Wand mit verglastem Giebel: u-Mitte, Breite, Kämpferhöhe, Stichhöhe, Vorderkante w1, hinten w0 */
  const bogendach = (q, m, b, v, stich, w1, w0, { ueber = .35, dick = .14, sprossen = 4, unten = v } = {}) => {
    const r = (b * b / 4 + stich * stich) / (2 * stich), mv = v + stich - r, n = 14, a0 = Math.asin(Math.min(1, b / 2 / r)), p = (k, R) => { const a = -a0 + 2 * a0 * k / n; return [m + Math.sin(a) * R, mv + Math.cos(a) * R]; };
    q.farbe(METALL, { glanz: .35 });
    for (let k = 0; k < n; k++) { const [x0, y0] = p(k, r + dick), [x1, y1] = p(k + 1, r + dick), [a0_, b0] = p(k, r), [a1, b1] = p(k + 1, r), vw = w1 + ueber;
      q.viereck([x0, y0, vw], [x1, y1, vw], [x1, y1, w0], [x0, y0, w0]); q.viereck([a0_, b0, w0], [a1, b1, w0], [a1, b1, vw], [a0_, b0, vw]); q.viereck([a0_, b0, vw], [a1, b1, vw], [x1, y1, vw], [x0, y0, vw]); }
    for (const s of [0, n]) { const [x0, y0] = p(s, r + dick), [x1, y1] = p(s, r); q.viereck([x0, y0, w1 + ueber], [x1, y1, w1 + ueber], [x1, y1, w0], [x0, y0, w0]); }
    // Glasgiebel mit mintgrünen Sprossen
    q.farbe(GLAS, { glanz: .8 }); for (let k = 0; k < n; k++) { const [x0, y0] = p(k, r - .02), [x1, y1] = p(k + 1, r - .02); q.viereck([x0, unten, w1], [x1, unten, w1], [x1, y1, w1], [x0, y0, w1]); }
    q.farbe(MINT); for (let k = 0; k <= sprossen; k++) { const x = m - b / 2 + .08 + (b - .16) * k / sprossen, o = mv + Math.sqrt(Math.max(0, r * r - (x - m) ** 2)); q.kasten(x - .05, x + .05, unten, o, w1 - .02, w1 + .07); }
    q.kasten(m - b / 2, m + b / 2, v - .06, v + .06, w1 - .02, w1 + .07); for (let k = 0; k < n; k++) { const [x0, y0] = p(k, r - .16), [x1, y1] = p(k + 1, r - .16), [X0, Y0] = p(k, r), [X1, Y1] = p(k + 1, r); q.viereck([x0, y0, w1 + .07], [x1, y1, w1 + .07], [X1, Y1, w1 + .07], [X0, Y0, w1 + .07]); }
  };
  /** Glasfeld mit Rahmen: linke untere Ecke, Größe, Teilung */
  const scheibe = (q, u, v, b, h, w, nx, ny, farbe = MINT, glas = GLAS, r = .05, glanz = .8) => {
    q.farbe(glas, { glanz }).kasten(u, u + b, v, v + h, w - .06, w, 'h'); q.farbe(farbe);
    for (let i = 0; i <= nx; i++) { const x = u + b * i / nx; q.kasten(Math.max(u, x - r), Math.min(u + b, x + r), v, v + h, w - .02, w + .05, 'h'); }
    for (let i = 0; i <= ny; i++) { const y = v + h * i / ny; q.kasten(u, u + b, Math.max(v, y - r), Math.min(v + h, y + r), w - .02, w + .06, 'h'); }
  };

  // ---------- Bank am ZOB: Bogenfenster, Türme, Fensterbänder im Dach, Lampen, Schrift ----------
  for (const nr of [54323, 53594]) an(nr, (q, b) => {
    const m = b / 2 + .05; bogendach(q, m, 5.7, 14.35, 1.75, .02, -9, { sprossen: 6, unten: 14.0 }); q.farbe(MINT).kasten(6.0, 6.3, 11.2, 14.4, 0, .06).kasten(8.55, 8.85, 11.2, 14.4, 0, .06).kasten(6.0, 8.85, 13.85, 14.05, 0, .08).kasten(m - .09, m + .09, 10.9, 15.3, 0, .55);
    for (const x of [-.0, b]) q.farbe(SAND, PLATTEN).kasten(Math.min(x, x), x + .001, 0, .01, 0, .01);
    q.farbe('d8d5cc'); for (const u of [.36, 6.42, 8.42, 14.34]) { q.farbe('e6e3da', { glanz: .3 }).mit(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(u, 4.18, .10), () => q.dreh([[.17, 0], [.15, .1], [.09, .16], [0, .18]], 10)); }
  });
  for (const nr of [54320, 53591]) an(nr, (q, b) => {                       // Türme: oben ein vorstehender Erker unter dem Bogendach
    const a = .5, e = b - .5; q.farbe(MINT).kasten(a, e, 12.05, 12.35, -.1, .75); for (const x of [a, e - .12]) q.kasten(x, x + .12, 12.35, 16.0, -.1, .75);
    scheibe(q, a + .12, 12.35, e - a - .24, 3.4, .70, 4, 3); q.farbe(MINT).kasten(a, e, 15.75, 15.95, .55, .80);
    bogendach(q, b / 2, b - .5, 15.95, 1.35, .70, -9, { sprossen: 4, unten: 15.9 });
    q.farbe(SAND, PLATTEN).kasten(0, a, 14.1, 15.95, -9, .1).kasten(e, b, 14.1, 15.95, -9, .1).kasten(a, e, 14.1, 15.95, -9, -.1);
  });
  const dachband = (nr, u0, u1, v0, v1, w, felder) => an(nr, (q) => {        // schräges Dach wird unterbrochen von einem Fensterband
    q.farbe(MINT).kasten(u0, u1, v0, v1, w - 3.2, w); q.farbe('5d6064', { glanz: .2 }).kasten(u0 - .25, u1 + .25, v1, v1 + .16, w - 3.2, w + .35); const t = (u1 - u0) / felder;
    for (let i = 0; i < felder; i++) scheibe(q, u0 + i * t + .12, v0 + .35, t - .24, v1 - v0 - .5, w + .03, 2, 1, MINT, GLAS, .045);
  });
  dachband(54325, 2.6, 12.2, 14.4, 16.5, -2.0, 5); dachband(53589, 18.4 - 12.2, 18.4 - 2.6, 14.4, 16.5, -2.0, 5);
  dachband(54321, 1.6, 5.6, 14.4, 16.6, -2.2, 2); dachband(53590, 2.1, 6.1, 14.4, 16.6, -2.2, 2);
  an(54325, (q, b) => bogendach(q, b, 9.6, 16.1, 2.3, -.5, -9, { sprossen: 8, unten: 14.4, dick: .2 }));
  an(54325, (q, b) => q.farbe(MINT).kasten(b - 5.6, b + 5.6, 13.3, 14.45, -.4, .05).kasten(b - .08, b + .08, 11, 18.2, -.5, .7));
  an(54321, (q) => { for (let i = 0; i < 4; i++) q.farbe(i < 3 ? 'a83a1c' : 'ee5a2b', { art: 6 }).tafel([5.55, 7.55, .30 + i * .04], 0, 3.7, .6, F.bank); }); an(54325, (q) => { for (let i = 0; i < 4; i++) q.farbe(i < 3 ? 'a83a1c' : 'ee5a2b', { art: 6 }).tafel([4.8, 7.5, .30 + i * .04], 0, 3.9, .62, F.bank); });

  // ---------- Bahnhof: Mittelbau mit fünf hohen Fenstern, Uhr, Fries und Vordach ----------
  an(53859, (q, b) => {
    const u0 = 2.95, u1 = b - 2.95, v0 = 3.95, v1 = 11.75, n = 5, t = (u1 - u0 - .3) / n; q.farbe('c9c0b2', { stoff: 'putz', mass: 2.5 });
    q.kasten(u0 - .12, u0 + .15, v0, v1 + .25, 0, .30).kasten(u1 - .15, u1 + .12, v0, v1 + .25, 0, .30).kasten(u0 - .12, u1 + .12, v1, v1 + .25, 0, .30); for (let i = 1; i < n; i++) q.kasten(u0 + .15 + i * t - .15, u0 + .15 + i * t + .15, v0, v1, 0, .24);
    for (let i = 0; i < n; i++) {
      const a = u0 + .15 + i * t + (i ? .15 : 0), e = u0 + .15 + (i + 1) * t - (i < n - 1 ? .15 : 0), m = (a + e) / 2; q.farbe('565b5e', { glanz: .45 }).kasten(a, e, v0, v1, .0, .03, 'h');
      q.farbe('d9d3c6'); for (let k = 1; k < 4; k++) { const x = a + (e - a) * k / 4, r = k === 2 ? .035 : .018; q.kasten(x - r, x + r, v0, v1, .02, .10, 'h'); }
      for (let k = 0; k < 7; k++) { const y = v0 + .1 + k * .98; q.kasten(a, e, y - .018, y + .018, .02, .08, 'h'); } q.kasten(a, e, v1 - 1.2, v1 - 1.02, .02, .14, 'h').kasten(a, a + .05, v0, v1, .02, .12, 'h').kasten(e - .05, e, v0, v1, .02, .12, 'h').kasten(a, e, v1 - .06, v1, .02, .12, 'h');
    }
    q.farbe('ffffff', { art: 1 }); for (let i = 0; i < 2; i++) q.viereck([i * b / 2, 11.98, .03], [(i + 1) * b / 2, 11.98, .03], [(i + 1) * b / 2, 12.56, .03], [i * b / 2, 12.56, .03], F.fries);
    // Uhr: schwarzer Drahtring mit goldenen Strichen und Zeigern, zeigt die echte Zeit
    const m = b / 2, y = 7.1, w = .55, R = 1.17; q.farbe('1d1c1a'); for (const r of [R, R - .26]) q.rohr(Array.from({ length: 41 }, (_, i) => [m + Math.sin(i / 20 * Math.PI) * r, y + Math.cos(i / 20 * Math.PI) * r, w]), .022, 5, { zu: false });
    for (let i = 0; i < 60; i++) { const a = i / 30 * Math.PI, s = Math.sin(a), c = Math.cos(a); if (i % 5) q.farbe('1d1c1a').balken([m + s * (R - .25), y + c * (R - .25), w], [m + s * R, y + c * R, w], .02, .02, { oben: [0, 0, 1] }); else q.farbe('d9a93a', { glanz: .5 }).balken([m + s * (R - .30), y + c * (R - .30), w + .03], [m + s * (R + .05), y + c * (R + .05), w + .03], .07, .05, { oben: [0, 0, 1] }); }
    const z = new Date(), min = z.getMinutes() / 30 * Math.PI, st = ((z.getHours() % 12) + z.getMinutes() / 60) / 6 * Math.PI; q.farbe('d9a93a', { glanz: .5 });
    for (const [a, l, d_] of [[min, .98, .06], [st, .66, .085]]) q.balken([m - Math.sin(a) * .22, y - Math.cos(a) * .22, w + .08], [m + Math.sin(a) * l, y + Math.cos(a) * l, w + .08], d_, .03, { oben: [0, 0, 1] });
    q.farbe('1d1c1a').rohr([[m, y, 0], [m, y, w + .1]], .05, 8); for (const s of [-1, 1]) q.balken([m + s * R, y, w], [m + s * R, y, .1], .03, .03);
    // Schild und Schaukästen
    q.farbe('8b2a2a').kasten(.35, 2.35, 8.45, 9.40, 0, .28); q.farbe('ffffff', { art: 1 }).tafel([1.35, 8.925, .29], 0, 2.0, .95, F.bahnhof);
    for (const [x, f] of [[1.45, F.aushang], [b - 1.45, F.plan]]) { q.farbe('4c4f52', { glanz: .3 }).kasten(x - .85, x + .85, 1.05, 2.35, 0, .10); q.farbe('ffffff', { art: 1 }).tafel([x, 1.7, .105], 0, 1.56, 1.16, f); }
    // Vordach: flache Platte auf Kragträgern, darunter Leuchten
    q.farbe('8f979b', { glanz: .25 }).kasten(.55, b - .55, 3.42, 3.68, 0, 3.6); q.farbe('a9b0b3').kasten(.55, b - .55, 3.36, 3.42, 3.3, 3.62); for (let i = 0; i < 6; i++) { const x = 1.6 + i * (b - 3.2) / 5; q.farbe('9aa0a3').profil([[-.08, 0], [.08, 0], [.08, .28], [-.08, .28]], [[x, 3.14, 0], [x, 3.30, 3.4]]); }
    for (let i = 0; i < 5; i++) q.farbe('f4f1e4', { art: 5, leucht: .55 }).kasten(2.9 + i * 3 - .22, 2.9 + i * 3 + .22, 3.36, 3.42, 1.8, 2.25);
    // Türrahmen des Eingangs
    q.farbe('80878b', { glanz: .3 }); for (let i = 0; i <= 5; i++) { const x = 2.95 + i * (b - 5.9) / 5; q.kasten(x - .11, x + .11, 0, 3.4, 0, .22); } q.kasten(2.84, b - 2.84, 3.12, 3.42, 0, .22);
  });
  // Restaurant mit Glasfront vor dem linken Flügel
  an(54952, (q, b) => {
    const a = 17.6, e = 37.3, w = 3.7; q.farbe('a9a49a', { stoff: 'putz', mass: 2 }).kasten(a, a + 4, 0, 3.7, 0, w).kasten(a, e, 0, .12, 0, w); q.farbe('4c5a47').kasten(a - .15, e, 3.55, 4.35, -.05, w + .25); q.farbe('d9dbd6').kasten(a - .15, e, 3.42, 3.55, -.05, w + 1.1);
    q.farbe('8f9c86'); for (let i = 0; i < 46; i++) { const x = a + i * (e - a) / 46, k = (i * 7) % 5 * .16; q.balken([x, 3.57 + k * .3, w + .26], [x + .62, 4.33 - k * .3, w + .26], .012, .03, { oben: [0, 0, 1] }).balken([x + .3, 4.33, w + .26], [x + .1 + k, 3.57, w + .26], .012, .03, { oben: [0, 0, 1] }); }
    scheibe(q, a + 4, .12, e - a - 4, 3.3, w, 9, 1, 'c9ccc8', '2b3336', .06, .7); q.farbe('2a2c2d').kasten(e - .1, e, 0, 3.6, 0, w);
    const [x, y, z, nx, ny] = waende[54952], P = (u, t) => [x - ny * u + nx * t, y + nx * u + ny * t]; for (const [p, r] of [[P(a, 0), P(a, w)], [P(a, w), P(e, w)], [P(e, w), P(e, 0)]]) hindernisse.push([...p, ...r, z - .5, z + 4.2]);
  });

  // ---------- Rotes Haus: weit überstehendes Flachdach ----------
  an(53914, (q, b) => { q.farbe('5a5d60', { glanz: .2 }).kasten(-1.2, 17.2, 17.85, 18.35, -10.5, 1.5); q.farbe('c9c8c3').kasten(-1.2, 17.2, 17.78, 17.86, -10.5, 1.5); });

  const g = d.fertig(), netz = new THREE.Mesh(g, dingstoff(bild)); netz.matrixAutoUpdate = false; const gruppe = new THREE.Group(); gruppe.add(netz);
  return { gruppe, hindernisse, ecken: d.ecken };
}
