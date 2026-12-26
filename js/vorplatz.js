// Bahnhofsvorplatz: Der Gehweg vor dem Bahnhof liegt auf einer Galerie, vier Meter tiefer sind der Platz, Läden, weiße Säulen und der Eingang
// zur Unterführung. Umrisse und Höhen kommen aus pipeline/vorplatz.py, das Aussehen aus Straßenfotos. Die Läden selbst sind normale Hauswände.
import * as THREE from '../bibliothek/three.module.min.js';
import earcut from '../bibliothek/earcut.js';
import { Ding, Bogen, dingstoff } from './ding.js';

// Eigenes Achsenkreuz: x entlang der Galerie (nach Südosten), z zum Platz hin. So liegen Platten und Fugen gerade zur Kante.
const O = [518.2, 243.4], EX = [.6359, -.7718], NX = [.7718, .6359], S = 'DINish, "Arial Narrow", Arial, sans-serif';
const lok = (x, y) => [(x - O[0]) * EX[0] + (y - O[1]) * EX[1], -((x - O[0]) * NX[0] + (y - O[1]) * NX[1])], welt = (a, b) => [O[0] + EX[0] * a - NX[0] * b, O[1] + EX[1] * a - NX[1] * b];
const BRUNNEN = [510.0, 219.5], PLATTE = 'a8958e', BETON = 'aaa190', WEISS = 'dedbd2', STAHL = '6d7173', DUNKEL = '2f3335';

/** Linie parallel nach links (oben) verschieben, mit Gehrung */
function versatz(P, d) {
  return P.map((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], r = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [-(v[1] - u[1]) / l, (v[0] - u[0]) / l]; }, n1 = i ? r(a, p) : r(p, b), n2 = i < P.length - 1 ? r(p, b) : n1;
    let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const l = Math.hypot(mx, my) || 1; mx /= l; my /= l; const f = d / Math.max(.5, mx * n1[0] + my * n1[1]); return [p[0] + mx * f, p[1] + my * f];
  });
}
/** Linienzug mit Längen; an(s) gibt Punkt, Richtung und Index */
function zug(P) {
  const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return { L, lang: L[L.length - 1], an(s) { let i = 0; while (i < P.length - 2 && L[i + 1] < s) i++; const l = L[i + 1] - L[i] || 1, t = Math.min(1, Math.max(0, (s - L[i]) / l)), dx = (P[i + 1][0] - P[i][0]) / l, dy = (P[i + 1][1] - P[i][1]) / l; return { x: P[i][0] + (P[i + 1][0] - P[i][0]) * t, y: P[i][1] + (P[i + 1][1] - P[i][1]) * t, dx, dy, i, t }; },
    naechster(x, y) { let b = 1e9, s = 0; for (let i = 0; i + 1 < P.length; i++) { const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], q = dx * dx + dy * dy, t = Math.min(1, Math.max(0, ((x - P[i][0]) * dx + (y - P[i][1]) * dy) / q)), d = Math.hypot(P[i][0] + dx * t - x, P[i][1] + dy * t - y); if (d < b) { b = d; s = L[i] + Math.sqrt(q) * t; } } return s; } };
}
const inRing = (R, x, y) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > y) !== (R[j][1] > y) && x < (R[j][0] - R[i][0]) * (y - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c; return c; };
let saat = 7; const zufall = () => ((saat = (saat * 16807) % 2147483647) / 2147483647);

export function baueVorplatz(lagen, daten, boden) {
  const { steg, bank_ab: ab, gang, boden: tief, decke, runde } = daten, d = new Ding(lagen), hindernisse = [], K = steg.map((q) => [q[0], q[1]]), I = steg.map((q) => [q[2], q[3]]), H = steg.map((q) => q[4]), n = K.length;
  const b = new Bogen(512, 256), F = {
    zug: b.feld(400, 56, (g, w, h) => { g.fillStyle = '#e9bd2a'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1d1f'; g.font = `700 34px ${S}`; g.fillText('Zu den Zügen', w / 2 - 20, h / 2 + 2); g.lineWidth = 6; g.strokeStyle = '#1b1d1f'; g.beginPath(); g.moveTo(w - 58, h - 12); g.lineTo(w - 58, 14); g.moveTo(w - 74, 30); g.lineTo(w - 58, 13); g.lineTo(w - 42, 30); g.stroke(); }),
    bank: b.feld(400, 60, (g, w, h) => { g.fillStyle = '#1c3f86'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8ecf2'; g.font = `600 36px ${S}`; g.fillText('Sparda-Bank', w / 2, h / 2 + 2); }),
    baecker: b.feld(300, 60, (g, w, h) => { g.fillStyle = '#0f6f6c'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2f2ea'; g.font = `700 36px ${S}`; g.fillText('Backshop', w / 2, h / 2 + 2); }),
  };
  const p = (q, h) => { const [a, c] = lok(q[0], q[1]); return [a, h, c]; };
  const innenK = versatz(K, .34), mitteK = versatz(K, .17), Z = zug(K), M = zug(mitteK), hoch = (s) => { const a = Z.an(s); return H[a.i] + (H[a.i + 1] - H[a.i]) * a.t; };

  // ---------- Platte mit rötlichen Steinen, darunter die helle Decke ----------
  for (let i = 0; i + 1 < n; i++) {
    d.farbe(PLATTE, { stoff: 'grossplatte' }).viereck(p(K[i], H[i]), p(K[i + 1], H[i + 1]), p(I[i + 1], H[i + 1]), p(I[i], H[i]));
    d.farbe('b9b2a3', { stoff: 'putz', mass: 2.5 }).viereck(p(I[i], H[i] - .62), p(I[i + 1], H[i + 1] - .62), p(innenK[i + 1], H[i + 1] - .62), p(innenK[i], H[i] - .62));
    // Brüstung aus Sichtbeton
    d.farbe(BETON, { stoff: 'beton', mass: 2.6 }).viereck(p(K[i], H[i] - .92), p(K[i + 1], H[i + 1] - .92), p(K[i + 1], H[i + 1] + .42), p(K[i], H[i] + .42));
    d.viereck(p(innenK[i + 1], H[i + 1] - .02), p(innenK[i], H[i] - .02), p(innenK[i], H[i] + .42), p(innenK[i + 1], H[i + 1] + .42)); d.viereck(p(innenK[i + 1], H[i + 1] - .92), p(innenK[i], H[i] - .92), p(innenK[i], H[i] - .6), p(innenK[i + 1], H[i + 1] - .6));
    d.viereck(p(K[i], H[i] + .42), p(K[i + 1], H[i + 1] + .42), p(innenK[i + 1], H[i + 1] + .42), p(innenK[i], H[i] + .42)); d.farbe('8f887a').viereck(p(innenK[i], H[i] - .92), p(innenK[i + 1], H[i + 1] - .92), p(K[i + 1], H[i + 1] - .92), p(K[i], H[i] - .92));
    // Geländer: Stäbe als Gitter, Holme als Rohr
    const a = mitteK[i], c = mitteK[i + 1], l0 = M.L[i], l1 = M.L[i + 1], g = (q, s, h, y) => p(q, h + y); d.farbe(STAHL, { art: 4, leucht: 13, glanz: .3 }).viereck(g(a, l0, H[i], .52), g(c, l1, H[i + 1], .52), g(c, l1, H[i + 1], 1.26), g(a, l0, H[i], 1.26), [l0, 0, l1, 1]);
    d.farbe('80858a', { glanz: .45 }).rohr([p(a, H[i] + 1.32), p(c, H[i + 1] + 1.32)], .028, 7, { zu: false }).balken(p(a, H[i] + 1.24), p(c, H[i + 1] + 1.24), .04, .03).balken(p(a, H[i] + .52), p(c, H[i + 1] + .52), .04, .03);
    hindernisse.push([K[i][0], K[i][1], K[i + 1][0], K[i + 1][1], Math.min(H[i], H[i + 1]) - .92, Math.max(H[i], H[i + 1]) + 1.3]);
  }
  // Fugen der Betonfertigteile und Schmutzfahnen, Pfosten, Blumenkästen, Leuchten an der Decke
  const quer = (s, ab_, y0, y1, breit, tu) => { const q = Z.an(s), nx = -q.dy, ny = q.dx, m = [q.x + nx * ab_, q.y + ny * ab_], [x, z] = lok(...m); d.bei(x, hoch(s), z, Math.atan2(-(q.dx * -NX[0] + q.dy * -NX[1]), q.dx * EX[0] + q.dy * EX[1]), () => tu(y0, y1, breit)); };
  for (let s = 1.55; s < Z.lang; s += 1.55) quer(s, 0, -.92, .42, .012, (a, c, t) => d.farbe(Math.round(s / 1.55) % 2 ? '7b7467' : '625c51').kasten(-t, t, a, c, -.02, .004));
  for (let s = .4; s < Z.lang; s += .37 + zufall() * .9) { const l = .12 + zufall() * .5; quer(s, 0, .42 - l, .42, .02 + zufall() * .06, (a, c, t) => d.farbe('6f685b', { stoff: 'beton', mass: 2.6 }).viereck([-t * .3, a, .005], [t * .3, a, .005], [t, c, .005], [-t, c, .005])); }
  for (let s = .1; s < Z.lang; s += 1.95) quer(s, .17, .42, 1.34, .028, (a, c, t) => d.farbe('74797c', { glanz: .35 }).kasten(-t, t, a, c, -t, t, 'u'));
  const bunt = ['c8447e', '8f55b5', 'e7dfe6', 'd56a9c', 'b33a5f', '7a49a8'];
  for (let s = 5.2; s < Z.lang - 3; s += 3.9) quer(s, .42, 0, 0, 0, () => {
    d.farbe('33363a').kasten(-.48, .48, .50, .70, -.24, -.03);
    for (let i = 0; i < 74; i++) { const x = -.5 + zufall(), y = .68 + zufall() * .22 - Math.abs(x) * .08, z = -.30 + zufall() * .34, w = .035 + zufall() * .045, a = zufall() * 6.28, h = (zufall() - .5) * 1.6, c = Math.cos(a) * w, e = Math.sin(a) * w; d.farbe(zufall() < .52 ? ['3e5e2a', '4d7032', '2f4a22'][i % 3] : bunt[Math.floor(zufall() * 6)]).viereck([x - c, y - w * h, z - e], [x + c, y - w * h * .3, z + e], [x + c * .4, y + w, z + e + w * .5], [x - c, y + w * .8, z - e + w * .5]); }
  });
  for (let s = 2; s < Z.lang - 1; s += 2.9) quer(s, 1.75, -.68, -.62, .7, (a, c, t) => d.farbe('fbf6e6', { art: 5, leucht: .75 }).kasten(-t, t, a, c, -.06, .06, 'o'));

  // ---------- Säulen ----------
  const sL = Z.naechster(...runde.l[0]), sR = Z.naechster(...runde.r[runde.r.length - 1]), m = (sL + sR) / 2 - .4, saeule = (s, ab_, r) => {
    const q = Z.an(s), x = q.x - q.dy * ab_, y = q.y + q.dx * ab_, u = boden(x, y), [a, c] = lok(x, y), o = hoch(s) - .62; d.farbe(WEISS, { glanz: .18 }).dreh([[r, u - .1], [r, o]], 18, a, c); d.farbe('9b958a').dreh([[r + .004, u - .1], [r + .004, u + .10]], 18, a, c);
    hindernisse.push([x - r, y, x + r, y, u - .5, o], [x, y - r, x, y + r, u - .5, o]);
  };
  for (const s of [m - 4.35, m + 4.35]) saeule(s, 1.05, .40);
  for (let s = m - 10.2; s > .8; s -= 5.9) saeule(s, .62, .23); for (let s = m + 10.2; s < Z.L[ab] - .8; s += 5.9) saeule(s, .62, .23); for (let s = Z.L[ab] + 3.2; s < Z.lang - 1.5; s += 4.9) saeule(s, .55, .2);

  // ---------- Unterführung: Boden, Decke mit Leuchten, gelbe Hinweistafeln ----------
  const flach = gang.slice(0, -1), dreiecke = earcut(flach.flat(), null, 2), blatt = (y, oben) => { for (let i = 0; i < dreiecke.length; i += 3) { const [q, r, t] = [0, 1, 2].map((k) => p(flach[dreiecke[i + k]], y)), hochwaerts = (r[2] - q[2]) * (t[0] - q[0]) - (r[0] - q[0]) * (t[2] - q[2]) > 0, e = hochwaerts === oben ? [q, r, t] : [q, t, r]; d.viereck(e[0], e[1], e[2], e[2]); } };
  d.farbe('77706a', { stoff: 'grossplatte', glanz: .25 }); blatt(tief + .012, true); d.farbe('8d8a82', { stoff: 'putz', mass: 2.5 }); blatt(decke, false);
  const G0 = welt(...(() => { const q = Z.an(m), [a, c] = lok(q.x, q.y); return [a, c]; })()), [gx, gz] = lok(...G0);
  for (let t = 5; t < 26; t += 3.4) for (const x of [-4.6, 0, 4.6]) d.farbe('fff8e6', { art: 5, leucht: .85 }).kasten(gx + x - .75, gx + x + .75, decke - .05, decke + .01, gz - t - .07, gz - t + .07, 'o');
  for (const [x, t] of [[-3.4, 8.2], [2.2, 8.2], [-.6, 17]]) { d.farbe('3a3d40').kasten(gx + x - 1.45, gx + x + 1.45, decke - .58, decke - .14, gz - t - .07, gz - t + .07); d.farbe('ffffff', { art: 2, leucht: .55 }).tafel([gx + x, decke - .36, gz - t + .075], 0, 2.8, .40, F.zug); d.farbe('3a3d40').kasten(gx + x - 1.2, gx + x - 1.17, decke - .14, decke, gz - t - .02, gz - t + .02).kasten(gx + x + 1.17, gx + x + 1.2, decke - .14, decke, gz - t - .02, gz - t + .02); }

  // ---------- Bank: Schilder am Galerieband, gewölbtes Vordach auf Säulen ----------
  const BM = [526.6, 199.0], dx = .772, dy = .636, B = (u, w) => [BM[0] + dx * u - dy * w, BM[1] + dy * u + dx * w], hb = 281.3 - 300, q3 = (u, w, y) => p(B(u, w), hb + y);
  { const N = 18, R = [], f = (t) => [6.1 * t, .25 + 2.75 * Math.sqrt(Math.max(0, 1 - .93 * t * t)), 4.42 + .62 * (1 - t * t)]; for (let i = 0; i <= N; i++) R.push(f(i / N * 2 - 1));
    for (let i = 0; i < N; i++) { const [u0, w0, y0] = R[i], [u1, w1, y1] = R[i + 1]; d.farbe('4b5154', { glanz: .3 }).viereck(q3(u0, w0, y0 + .26), q3(u1, w1, y1 + .26), q3(u1, 0, y1 + .42), q3(u0, 0, y0 + .42)); d.farbe('34393b').viereck(q3(u1, 0, y1 + .06), q3(u1, w1, y1), q3(u0, w0, y0), q3(u0, 0, y0 + .06)); d.farbe(DUNKEL, { glanz: .35 }).viereck(q3(u0, w0, y0), q3(u1, w1, y1), q3(u1, w1, y1 + .26), q3(u0, w0, y0 + .26)); if (i % 2 === 0) d.balken(q3(u0, 0, y0 - .02), q3(u0, w0 - .05, y0 - .08), .07, .20); }
    for (let k = 1; k < 5; k++) d.farbe('3d4244').rohr(R.map(([u, w, y]) => q3(u, w * k / 5, y - .02)), .03, 5, { zu: false });
    for (const t of [-.72, -.26, .26, .72]) { const [u, w, y] = f(t), P = B(u, Math.min(w * .55, 1.35)), [a, c] = lok(...P), un = boden(...P); d.farbe('c9c8c2', { glanz: .2 }).dreh([[.13, un - .1], [.13, hb + y]], 12, a, c); hindernisse.push([P[0] - .13, P[1], P[0] + .13, P[1], un - .5, hb + y]); } }
  for (const [s, breit, f] of [[Z.L[ab] + 4.6, 3.0, F.bank], [Z.L[ab] + 26.5, 2.6, F.baecker]]) quer(s, 0, 0, 0, 0, () => d.farbe('ffffff', { art: 2, leucht: .25 }).tafel([0, -.28, .03], 0, breit, breit * .15, f).farbe('24272b').kasten(-breit / 2 - .03, breit / 2 + .03, -.28 - breit * .08, -.28 + breit * .08, -.02, .02));

  // ---------- Ringbrunnen aus dunklem Stein ----------
  { const [bx, by] = BRUNNEN, u = boden(bx + 7, by), [a, c] = lok(bx, by), ring = (r0, r1, h, von, bis) => { const N = Math.max(3, Math.round((bis - von) * r1 / .7)), P = (r, w, y) => [a + Math.cos(w) * r, u + y, c + Math.sin(w) * r];
      for (let i = 0; i < N; i++) { const w0 = von + (bis - von) * i / N, w1 = von + (bis - von) * (i + 1) / N; d.farbe('59605f', { stoff: 'beton', mass: 1.6, glanz: .2 }).viereck(P(r1, w1, -.6), P(r1, w0, -.6), P(r1, w0, h), P(r1, w1, h)); d.viereck(P(r0, w0, -.6), P(r0, w1, -.6), P(r0, w1, h), P(r0, w0, h)); d.farbe('7d8583', { stoff: 'beton', mass: 1.6, glanz: .25 }).viereck(P(r1, w0, h), P(r0, w0, h), P(r0, w1, h), P(r1, w1, h)); const A = welt(P(r1, w0, 0)[0], P(r1, w0, 0)[2]), E = welt(P(r1, w1, 0)[0], P(r1, w1, 0)[2]); hindernisse.push([...A, ...E, u - .5, u + h]); }
      for (const [w, s] of [[von, 1], [bis, -1]]) if (bis - von < 6.2) d.farbe('59605f', { stoff: 'beton', mass: 1.6 }).viereck(...(s > 0 ? [P(r0, w, -.6), P(r1, w, -.6), P(r1, w, h), P(r0, w, h)] : [P(r1, w, -.6), P(r0, w, -.6), P(r0, w, h), P(r1, w, h)])); };
    for (let k = 0; k < 3; k++) ring(4.85, 5.75, .46, k * 2.0944 + .28, k * 2.0944 + 1.92); ring(2.55, 3.35, .62, 0, Math.PI * 2);
    d.farbe('2c4a4c', { glanz: .95 }).scheibe([a, u + .44, c], [0, 1, 0], 2.6, 40); d.farbe('6a7270', { stoff: 'beton', mass: 1.6, glanz: .4 }).dreh([[.95, u - .5], [.95, u + .62], [.80, u + .72], [0, u + .74]], 24, a, c);
    for (let k = 0; k < 8; k++) { const w = k / 8 * 6.283, P = (t) => [a + Math.cos(w) * (.55 + 1.35 * t), u + .72 + 1.25 * t - 1.52 * t * t, c + Math.sin(w) * (.55 + 1.35 * t)]; d.farbe('dfe9ec', { glanz: .6, art: 5, leucht: .35 }).rohr(Array.from({ length: 9 }, (_, i) => P(i / 8)), [.012, .014, .016, .018, .02, .022, .024, .026, .03], 4, { zu: false }); } }

  const netz = new THREE.Mesh(d.fertig(), dingstoff(b.textur())); netz.matrixAutoUpdate = false; netz.matrix.makeBasis(new THREE.Vector3(EX[0], 0, -EX[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-NX[0], 0, NX[1])).setPosition(O[0], 0, -O[1]); netz.updateMatrixWorld(true);
  const gruppe = new THREE.Group(); gruppe.add(netz);

  // Worauf man steht: Galerie oben, Durchgang unten. Gibt −∞ zurück, wo beides nicht liegt
  const felder = []; for (let i = 0; i + 1 < n; i++) { const r = [K[i], K[i + 1], I[i + 1], I[i]], ax = (K[i][0] + I[i][0]) / 2, ay = (K[i][1] + I[i][1]) / 2, ex = (K[i + 1][0] + I[i + 1][0]) / 2 - ax, ey = (K[i + 1][1] + I[i + 1][1]) / 2 - ay; felder.push({ r, h0: H[i], h1: H[i + 1], ax, ay, ex, ey, l: ex * ex + ey * ey }); }
  const kasten = [...K, ...I, ...gang].reduce((k, [x, y]) => [Math.min(k[0], x), Math.min(k[1], y), Math.max(k[2], x), Math.max(k[3], y)], [1e9, 1e9, -1e9, -1e9]);
  const boeden = {
    /** oben: begehbare Platte, höchstens so hoch wie grenze */
    hoehe(x, y, grenze) { if (x < kasten[0] || x > kasten[2] || y < kasten[1] || y > kasten[3]) return -Infinity; for (const f of felder) if (inRing(f.r, x, y)) { const h = f.h0 + (f.h1 - f.h0) * Math.min(1, Math.max(0, ((x - f.ax) * f.ex + (y - f.ay) * f.ey) / f.l)); return h <= grenze ? h : -Infinity; } return -Infinity; },
    /** Hohlraum unter dem Gelände: Höhe des Bodens, wenn man sich darin befindet, sonst null */
    hohl(x, y, jetzt) { return jetzt < decke - .4 && x > kasten[0] && x < kasten[2] && y > kasten[1] && y < kasten[3] && inRing(gang, x, y) ? tief : null; },
  };
  return { gruppe, hindernisse, boeden, ecken: d.ecken };
}
