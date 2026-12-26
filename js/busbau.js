// Die Busse, nach Fotos vom Fuldaer Busbahnhof gebaut: hellgrüner Stadtbus, Gelenkbus mit Faltenbalg, Überlandbus. Eigene Formen, keine Marken.
// Der Gelenkbus besteht aus zwei Wagen: dem Vorderwagen und dem Nachläufer, der am Gelenk hängt (siehe Auto.folge in auto.js).
import * as THREE from '../bibliothek/three.module.min.js';

// Maße in Metern. x = links, y = hoch, z = vorn. kupplung: Gelenk hinter der Mitte des Vorderwagens, deichsel: Gelenk vor der Mitte des Nachläufers
const GEMEINSAM = { form: 'bus', bus: true, breite: 2.55, hoehe: 3.02, rad: .478, radbreit: 1.32, spur: 1.03, vmax: 25, zieht: 1.05, eilig: .93 };
export const BUSTYPEN = {
  bus: { ...GEMEINSAM, laenge: 12.0, achseV: 3.28, achseH: -2.62, masse: 11500, kraft: 215, traeg: 11, art: 0, tueren: [4.70, .33, -99, -99] },
  gelenkbus: { ...GEMEINSAM, laenge: 9.74, achseV: 2.15, achseH: -3.75, masse: 11000, kraft: 260, traeg: 9, art: 1, tueren: [3.57, -1.15, -99, -99], wagen: 'gelenkheck', kupplung: -5.49, gesamt: 18.0 },
  gelenkheck: { ...GEMEINSAM, laenge: 7.02, achseV: 4.13, achseH: -.11, masse: 7000, kraft: 0, traeg: 6, art: 2, tueren: [1.95, -99, -99, -99], deichsel: 4.13, haengt: true },
  ueberland: { ...GEMEINSAM, hoehe: 3.16, laenge: 12.2, achseV: 3.42, achseH: -2.70, masse: 12500, kraft: 250, traeg: 11.5, vmax: 28, art: 3, tueren: [4.92, -.2, -99, -99] },
};
// Teile, die nur Busse haben: Front, Heck, Faltenbalg, heller Dachaufbau, Dach
export const TB = { SEITE: 20, FRONT: 26, HECK: 27, BALG: 28, AUFBAU: 29, DACH: 30 };

// ---------- Karosserie ----------
// Die Hülle besteht aus waagerechten Schnitten: jeder ist ein geschlossener Umriss mit runden Ecken
export function baueBus(b, t, fein, { radkasten, T }) {
  const W = t.breite / 2, z1 = t.laenge / 2, z0 = -z1, H = t.hoehe, front = t.art !== 2, heck = t.art !== 1, E = fein ? 7 : 2, S = fein ? Math.round(t.laenge / .9) : 2;
  // Höhe, Einzug nach innen, Neigung der Front (nach hinten), Neigung des Hecks (nach vorn)
  const R = fein ? 5 : 2, zeilen = [[.29, .075, .05, .03], [.35, .014, .012, .01], [.46, 0, 0, 0], [.80, 0, 0, 0], [1.02, 0, .012, 0], [1.5, .002, .05, .01], [2.1, .010, .125, .035], [2.60, .022, .205, .07]];
  for (let k = 0; k <= R; k++) { const w = k / R * Math.PI / 2; zeilen.push([H - .24 + Math.sin(w) * .22, .024 + (1 - Math.cos(w)) * .22, .225 + (1 - Math.cos(w)) * .10, .08 + (1 - Math.cos(w)) * .05]); }
  const hoch = (x) => Math.sign(x) * Math.pow(Math.abs(x), .47), wer = [], umriss = ([y, e, f, h], enger = 1) => {
    const l = [], add = (x, z, nr) => { l.push([x * enger, y, z]); if (!fertig) wer.push(nr); }, w = W - e, tv = .62, th = .30, v = z1 - f - e * .4, u = z0 + h + e * .4;
    if (front) for (let k = 0; k <= 2 * E; k++) { const a = -Math.PI / 2 + k / (2 * E) * Math.PI; add(hoch(Math.sin(a)) * w, v - tv + hoch(Math.cos(a)) * tv, 1); } else { add(-w, z1, 0); add(w, z1, 0); }
    const a0 = front ? v - tv : z1, a1 = heck ? u + th : z0; for (let k = 0; k <= S; k++) add(w, a0 + (a1 - a0) * k / S, 0);
    if (heck) for (let k = 0; k <= 2 * E; k++) { const a = Math.PI / 2 - k / (2 * E) * Math.PI; add(hoch(Math.sin(a)) * w, u + th - hoch(Math.cos(a)) * th, 2); } else { add(w, z0, 0); add(-w, z0, 0); }
    for (let k = 0; k <= S; k++) add(-w, a1 + (a0 - a1) * k / S, 0);
    return l;
  };
  let fertig = false; const ringe = zeilen.map((z) => { const l = umriss(z); fertig = true; return l; }), n = ringe[0].length;
  const o = ringe[ringe.length - 1]; for (const [q, y] of [[.72, H + .012], [.36, H + .024], [0, H + .028]]) ringe.push(o.map(([x, , z]) => [x * q, y, z]));      // Dach leicht gewölbt
  // Bereiche mit eigenem Muster in der Grafikkarte: Seite, Front, Heck; u = Bogenlänge ab der Mitte
  const N = (j, k) => { const p = (a, c) => ringe[Math.max(0, Math.min(ringe.length - 1, a))][(c + n) % n]; let l = k - 1, r = k + 1; while (l > k - 4 && Math.hypot(p(j, l)[0] - p(j, k)[0], p(j, l)[2] - p(j, k)[2]) < 1e-3) l--; while (r < k + 4 && Math.hypot(p(j, r)[0] - p(j, k)[0], p(j, r)[2] - p(j, k)[2]) < 1e-3) r++;
    const A = p(j, r), B = p(j, l), C = p(j + 1, k), D = p(j - 1, k), x = [A[0] - B[0], A[1] - B[1], A[2] - B[2]], y = [C[0] - D[0], C[1] - D[1], C[2] - D[2]], m = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], L = Math.hypot(...m) || 1; const g = p(j, k), v = m[0] * g[0] + m[1] * (g[1] - H / 2) + m[2] * (g[2] - Math.max(z0 + 1.3, Math.min(z1 - 1.3, g[2]))) < 0 ? -L : L; return [m[0] / v, m[1] / v, m[2] / v]; };
  const weich = (k) => { const z = ringe[2][k % n][2]; return Math.abs(z - z0) > .01 && Math.abs(z - z1) > .01; };                  // am offenen Ende keine runde Kante
  const oben = zeilen.length - 1, stueck = (k0, k1, j0, j1, teil, u) => {                   // u: 1 = Bogenlänge ab der Mitte nach links, -1 = andersherum gezählt
    const s = b.p.length / 3, m = k1 - k0 + 1; for (let j = j0; j <= j1; j++) { let weg = 0; for (let k = k0; k <= k1; k++) { const q = ringe[j][k % n]; if (k > k0) { const v = ringe[j][(k - 1) % n]; weg += Math.hypot(q[0] - v[0], q[2] - v[2]); } b.p.push(...q); b.t.push(teil); b.u.push(weg, 0); let nn = j > oben ? [0, 1, 0] : N(j, teil !== TB.SEITE || k === k0 && weich(k0) || k === k1 && weich(k1) ? k : (k0 + k1) >> 1); if (j === oben) nn = [nn[0] * .3, 1, nn[2] * .3]; b.n.push([b.p.length / 3 - 1, ...nn]); } if (u) for (let k = 0; k < m; k++) { const i = (s + (j - j0) * m + k) * 2; b.u[i] = (b.u[i] - weg / 2) * u; } }
    for (let j = 0; j < j1 - j0; j++) for (let k = 0; k < m - 1; k++) { const a = s + j * m + k; b.i.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); }
  };
  b.n ||= []; let k = 0; while (k < n) { const nr = wer[k]; let e = k; while (e + 1 < n && wer[e + 1] === nr) e++; if (nr || Math.abs(ringe[2][k][0] - ringe[2][e][0]) < .1) stueck(k, e, 0, oben, nr === 1 ? TB.FRONT : nr === 2 ? TB.HECK : TB.SEITE, nr === 1 ? 1 : nr === 2 ? -1 : 0); else { const m = wer.slice(k, e + 1).length; let a = k; for (let q = k; q < e; q++) if (Math.abs(ringe[2][q][0] - ringe[2][q + 1][0]) > 1) { if (q > a) stueck(a, q, 0, oben, TB.SEITE, 0); a = q + 1; } if (e > a) stueck(a, e, 0, oben, TB.SEITE, 0); } k = e + 1; }
  stueck(0, n, oben, ringe.length - 1, TB.DACH, 0);
  // Boden und offene Enden am Gelenk
  b.viereck([-.86, .30, z0 + .1], [.86, .30, z0 + .1], [.86, .30, z1 - .3], [-.86, .30, z1 - .3], T.SCHWARZ);
  for (const [da, z] of [[front, z1], [heck, z0]]) if (!da) b.kasten(-1.16, 1.16, .34, H - .10, z - .02, z + .02, T.SCHWARZ);
  // ---- Räder: dunkle Kästen
  for (const z of t.haengt ? [t.achseH] : [t.achseV, t.achseH]) radkasten(b, z, t.rad, .70, W - .012, fein);
  // ---- Dachaufbauten: helle Klimakästen, grüne Hauben vorn und hinten
  const kiste = (a, c, w, h, teil) => b.rumpf([[a, w - .10, H - .05, H + h - .07, .06], [a + .10, w, H - .06, H + h, .09], [c - .16, w, H - .06, H + h, .09], [c, w - .12, H - .05, H + h - .10, .05]], teil, fein ? 3 : 1);
  if (t.art === 0) { kiste(-1.2, 1.9, .98, .25, TB.AUFBAU); kiste(-4.6, -2.6, .92, .20, TB.AUFBAU); kiste(-5.78, -4.7, 1.02, .13, T.LACK); }
  if (t.art === 1) { kiste(-2.7, .5, .98, .25, TB.AUFBAU); kiste(1.2, 2.6, .8, .16, TB.AUFBAU); }
  if (t.art === 2) { kiste(-.4, 2.7, .98, .25, TB.AUFBAU); kiste(-3.32, -1.2, 1.04, .14, T.LACK); }
  if (t.art === 3) { kiste(-.8, 2.0, 1.0, .20, TB.AUFBAU); kiste(-4.9, -3.4, .8, .14, TB.AUFBAU); }
  if (front && t.art !== 3) kiste(z1 - 1.6, z1 - .42, 1.02, .07, T.LACK);
  // ---- Spiegel an langen Armen, Scheibenwischer
  if (front) for (const s of [1, -1]) {
    const Y = H - .42; b.rohr([[s * 1.10, Y + .10, z1 - .42], [s * 1.34, Y + .08, z1 - .05], [s * 1.43, Y - .06, z1 + .13], [s * 1.44, Y - .22, z1 + .14]], fein ? .026 : .03, T.PLASTIK, fein ? 6 : 3);
    const ab = b.p.length; b.rumpf([[z1 + .05, .085, Y - .74, Y - .20, .05], [z1 + .10, .115, Y - .78, Y - .16, .06], [z1 + .19, .085, Y - .72, Y - .22, .05]], T.PLASTIK, fein ? 3 : 1); for (let i = ab; i < b.p.length; i += 3) b.p[i] += s * 1.44;
  }
  if (front && fein) { const v = z1 + .012; for (const [x0, y0, x1, y1] of [[.10, 1.05, .86, 1.62], [-.92, 1.05, -.16, 1.62]]) { b.rohr([[x0, y0, v - .015], [(x0 + x1) / 2, (y0 + y1) / 2, v - .028], [x1, y1, v - .075]], .011, T.PLASTIK, 4); } }
  // ---- Kennzeichen
  if (front) b.viereck([-.26, .43, z1 + .012], [.26, .43, z1 + .012], [.26, .54, z1 + .012], [-.26, .54, z1 + .012], T.SCHILD);
  if (heck) b.viereck([.26, .60, z0 - .012], [-.26, .60, z0 - .012], [-.26, .71, z0 - .012], [.26, .71, z0 - .012], T.SCHILD);
  // ---- Faltenbalg: Ringe im Zickzack, die Grafikkarte biegt ihn mit dem Knickwinkel
  if (t.art === 2) {
    const F = fein ? 15 : 5, L = 1.24, ring = [], C = fein ? 4 : 1; for (let i = 0; i <= 2 * F; i++) {
      const q = i / (2 * F), e = i % 2 ? 0 : .065, w = 1.235 - e, u = .40 + e, o2 = H - .06 - e, r = .15, l = []; for (const [mx, my, a] of [[w - r, u + r, -Math.PI / 2], [w - r, o2 - r, 0], [-w + r, o2 - r, Math.PI / 2], [-w + r, u + r, Math.PI]]) for (let c = 0; c <= C; c++) { const g = a + c / C * Math.PI / 2; l.push([mx + Math.cos(g) * r, my + Math.sin(g) * r, t.deichsel + (.5 - q) * L]); } l.push(l[0].slice()); ring.push([l, q, i % 2]);
    }
    const s = b.p.length / 3; b.gitter(ring.map((r) => r[0]), TB.BALG, false); let i = s; for (const [l, q, a] of ring) for (let c = 0; c < l.length; c++) { b.u[i * 2] = q; b.u[i * 2 + 1] = a; i++; }
  }
}

// ---------- Grafikkarte ----------
// Wird zwischen die gemeinsamen Teile aus autobau.js gesetzt: GRUND (Hilfen) + BUS + ENDE (Licht)
export const BUS_FRAGMENT = /* glsl */`
uniform vec4 uTuer; uniform vec4 uKasten;                 // Türmitten rechts; Kasten: hinten, vorn, Art (0 Stadtbus, 1 Vorderwagen, 2 Nachläufer, 3 Überland), Höhe
const vec3 TUERKIS = vec3(.012, .36, .42), NACHT = vec3(.012, .035, .14), WEISS = vec3(.72, .73, .72);
float ecke(vec2 p, vec2 a, vec2 b, float r){ return rund(p, (a + b) * .5, (b - a) * .5, r); }
// Unterkante der Fenster: Welle über den Rädern, am Heck steigt sie an
float kante(float z){
  float h = uKasten.z > 2.5 ? 1.32 : 1.03, w = uKasten.z > 2.5 ? 0. : .17, a = (z - uMasse.x) / .86, b = (z - uMasse.y) / .86; if (uKasten.z != 2.) h += w * exp(-a * a * a * a); h += w * exp(-b * b * b * b);
  if (uKasten.z != 1.) h = mix(h, uKasten.z > 2.5 ? 1.5 : 1.38, smoothstep(uKasten.x + 1.75, uKasten.x + 1.0, z)); return h;
}
// Muster einer Reihe von Sitzen von der Seite (z nach vorn, y hoch): x = Sitz, y = Mensch
vec2 sitze(vec2 q, float saat, float w){
  float n = floor(q.x / .80), z = q.x - n * .80, wer = zufall(vec2(n, saat + floor(vInfo.y) * 3.)), y = q.y; if (q.x < uKasten.x + 1.3 || q.x > uMasse.x - .1 && uKasten.z != 2.) return vec2(0.);
  float s = max(ecke(vec2(z - (1.4 - y) * .10, y), vec2(.03, .72), vec2(.13, 1.52), .05), ecke(vec2(z, y), vec2(.08, .72), vec2(.52, .84), .04)), m = 0.;
  if (vLeer < .5 && wer < .42) { vec2 k = vec2(z - .22, y - 1.66); m = clamp(.5 - (length(k * vec2(1., .82)) - .10) / w, 0., 1.); m = max(m, ecke(vec2(z, y), vec2(.10, .84), vec2(.36, 1.50), .10)); m = max(m, ecke(vec2(z, y), vec2(.2, .82), vec2(.62, .98), .05)); }
  return vec2(s, m);
}
// Was sieht man hinter der Scheibe? p: Ort auf dem Glas, d: Blickrichtung, beide im Bus
vec3 innen(vec3 p, vec3 d, float sonne, float fern){
  float X = 1.2, zu = uKasten.w - .48, tx = ((d.x > 0. ? X : -X) - p.x) / d.x, ty = ((d.y > 0. ? zu : .40) - p.y) / d.y, z0 = uKasten.x + (uKasten.z == 1. ? -1. : .9), z1 = uKasten.y - .1, tz = ((d.z > 0. ? z1 : z0) - p.z) / d.z, t = min(tx, min(ty, tz)); vec3 q = p + d * t, c; float hell = .35 + .65 * sonne;
  vec3 aussen = umgebung(d, sonne);
  if (t == tx) { float f = streifen(q.y, .03, kante(q.z) + .06, zu - .08) * reihe(q.z / 1.46 + .13, .03 + fern, .06, .94); c = mix(vec3(.060, .064, .066) * hell, aussen * .62, f); }
  else if (t == ty) { c = d.y > 0. ? mix(vec3(.13, .13, .125), vec3(.62, .60, .52), streifen(abs(q.x), .03, .52, .62)) * hell : vec3(.020, .021, .024) * hell; }
  else c = d.z > 0. ? mix(vec3(.02), aussen * .6, streifen(q.y, .03, 1.15, 2.4)) : vec3(.03);
  if (fern < .75) for (int i = 0; i < 4; i++) {           // von hinten nach vorn: ferne Sitze, Stangen, nahe Sitze
    float x = (d.x > 0. ? 1. : -1.) * (i == 0 ? .78 : i == 1 ? .34 : i == 2 ? -.34 : -.78), s = (x - p.x) / d.x; if (s <= .02 || s >= t) continue; vec3 r = p + d * s; float w = .012 + fern * .05;
    if (i == 0 || i == 3) { vec2 m = sitze(r.zy, float(i), w); float l = i == 3 ? 1. : .8; c = mix(c, vec3(.020, .035, .085) * l * (.6 + .8 * hell), m.x * (1. - fern)); float n = floor(r.z / .8); vec3 haut = r.y > 1.56 ? mix(vec3(.30, .17, .11), vec3(.03, .02, .015), step(.55, zufall(vec2(n, 7.))) * .8 + .1) : vec3(zufall(vec2(n, 1.)), zufall(vec2(n, 2.)), zufall(vec2(n, 3.))) * .18 + .015; c = mix(c, haut * (.4 + .8 * hell), m.y * (1. - fern)); }
    else { float g = strich(mod(r.z + .3, 1.92) - .96, .020) * step(.40, r.y); g = max(g, strich(r.y - 1.98, .018)); c = mix(c, vec3(.62, .42, .03) * (.3 + .6 * hell), g * (1. - fern) * .9); }
  }
  return c;
}
float balken(vec2 p, vec2 a, vec2 b, float d){ vec2 q = p - a, r = b - a; float h = clamp(dot(q, r) / dot(r, r), 0., 1.); return clamp(.5 + (d - length(q - r * h)) / max(fwidth(p.y), 1e-4), 0., 1.); }

void malen(vec3 p){
  float fy = fwidth(p.y), fz = fwidth(p.z), art = uKasten.z, H = uKasten.w, u = vUV.x, fu = fwidth(u); int teil = int(vTeil + .5); bool land = art > 2.5;
  vec3 lack = vFarbe; float hell = dot(lack, vec3(.3, .6, .1)), weiss = step(.5, hell) * (land ? 0. : 1.), y1 = H - .40, saat = vMehr.w;
  k = lack; glanz = 1.;
  if (teil == 29) { k = vec3(.66, .64, .56); k *= 1. - .5 * strich(p.z - 0., .006); glanz = .45; return; }
  if (teil == 30) { k = land ? vec3(.60) : mix(lack, vec3(.60, .60, .55), smoothstep(1.02, .98, abs(p.x)) * .9); k *= 1. - .35 * reihe(p.z / 1.5, fz / 1.5, 0., .012); glanz = .5; return; }
  if (teil == 28) { float q = vUV.y; k = mix(vec3(.075, .073, .07), vec3(.30, .295, .28), smoothstep(.1, .95, q)); k *= .75 + .35 * texture(tRauschen, vec2(p.y * .35, vUV.x * 9.)).r; k *= mix(.62, 1., smoothstep(.4, 1.3, p.y)); glanz = .12; return; }
  if (teil == 20) {                               // ---- Seite
    float un = kante(p.z), band = clamp((p.y - un) / max(fy, 1e-4) + .5, 0., 1.) * (1. - smoothstep(y1 - fy, y1 + fy, p.y));
    if (land) { k = mix(lack, vec3(.012, .035, .30), streifen(p.y, fy, -1., .78) * smoothstep(-.4, .5, p.z - uKasten.y + 3.2 - p.y)); k *= 1. - .5 * max(strich(p.y - .92, .004), reihe(p.z / 1.42 + .2, fz / 1.42, 0., .005) * step(p.y, .92)); }
    else {
      float rechts = step(p.x, 0.), wer = mod(saat, 8.);
      if (art == 0. && wer > 5.5 && weiss < .5) { float r = ecke(p.zy, vec2(uMasse.y + .72, .50), vec2(uMasse.x - .75, 1.16), .02); k = mix(k, vec3(.72, .42, .012), r); vec4 s = schrift(wer > 6.5 ? 1. : 2., vec2((laengs + 1.3) / 3.4, (p.y - .60) / .42)); k = mix(k, vec3(.03, .03, .02), s.a * r); }
      if (art == 0. && weiss > .5 && wer > 3.5) k = mix(k, vec3(.72, .17, .015), smoothstep(-.02, .02, -(p.z + .8 - (p.y - 1.) * .5)) * step(p.y, un + .02));
      k *= 1. - .55 * max(reihe(p.z / 1.46 + .2, fz / 1.46, 0., .005), strich(p.y - .62, .003)) * step(p.y, un);
    }
    k = mix(k, vec3(.018), 1. - smoothstep(.355 - fy, .355 + fy, p.y)); glanz = mix(.25, 1., smoothstep(.35, .37, p.y));
    if (weiss > .5) k = mix(k, TUERKIS, streifen(p.y, fy, un - .115, un - .045));
    float r = length(p.zy - vec2(p.z > 0. && art != 2. ? uMasse.x : uMasse.y, uMasse.z)) - uMasse.z - .058; k *= 1. - .75 * strich(r - .02, .014) * step(r, .06);
    k = mix(k, schwarz, band);
    // Zierstreifen unter der Dachkante
    if (!land) { float o = y1 - p.y; k = mix(k, TUERKIS, streifen(o, fy, .010, .062)); k = mix(k, WEISS, streifen(o, fy, .062, .082)); k = mix(k, NACHT, streifen(o, fy, .092, .122)); }
    else { float s = p.z + (p.y - 1.3) * 1.2; float f = smoothstep(uKasten.x + 5.6, uKasten.x + 1.4, s); k = mix(k, mix(vec3(.62, .05, .02), vec3(.80, .26, .02), smoothstep(1.4, 2.4, p.y)), band * f * (.55 + .45 * reihe(s / .16, fz / .16, 0., .72 * f))); }
    float scheibe = streifen(p.y, fy, un + .05, y1 - (land ? .05 : .15)) * reihe(p.z / 1.46 + .13, fz / 1.46, .020, .980) * streifen(p.z, fz, art == 1. ? uKasten.x + .10 : uKasten.x + (art == 2. ? 1.05 : 1.10), art == 2. ? uKasten.y - .10 : uKasten.y - .66);
    float klapp = strich(p.y - 2.18, .012) * reihe(p.z / 2.92 + .065, fz / 2.92, .02, .48); glas = scheibe * (1. - klapp * .9) * (land ? 1. - .75 * smoothstep(uKasten.x + 5.6, uKasten.x + 1.4, p.z) : 1.);
    if (p.x < 0.) for (int i = 0; i < 2; i++) {     // Türen: zwei Flügel ganz aus Glas
      float c = p.z - uTuer[i], b = land ? .46 : .64; if (abs(c) > b + .05) continue; float yo = y1 - .14, t = streifen(c, fz, -b, b) * streifen(p.y, fy, .37, yo);
      k = mix(k, schwarz, t); float fl = land ? c : abs(c) - b * .5, br = land ? b : b * .5; glas = mix(glas, ecke(vec2(fl, p.y), vec2(-br + .045, .47), vec2(br - .045, yo - .06), .04), t);
      k = mix(k, vec3(.50, .36, .03), strich(fl - br + .10, .012) * streifen(p.y, fy, .95, 1.75) * t * .9); k *= 1. - .8 * strich(abs(c) - b, .007) * streifen(p.y, fy, .37, yo);
    }
    if (p.x > 0. && art != 2. && !land) { float c = ecke(p.zy, vec2(uKasten.y - 1.95, 1.34), vec2(uKasten.y - .72, 2.2), .05); k = mix(k, schwarz, c); }
    if (art != 1. && p.x > 0.) { float g = ecke(p.zy, vec2(uKasten.x + .55, .74), vec2(uKasten.x + 1.35, 1.14), .03); k = mix(k, vec3(.012) + .03 * reihe(p.y / .045, fy / .045, 0., .45), g); }                 // Lüftungsgitter
    if (art != 2.) { vec4 z = schrift(10. + mod(saat, 5.), vec2((laengs + uTuer.x * sign(p.x) + (p.x < 0. ? 3.15 : 3.4)) / 1.5, (p.y - y1 + .42) / .20)); if (p.x < 0.) leucht += z.a * vec3(1.15, .52, .06) * .8 * band; }
    return;
  }
  // Ab hier: u = Bogenlänge von der Mitte aus, positiv = zur linken Seite
  vec2 q = vec2(abs(u), p.y); float links = step(0., p.x);
  if (teil == 26) {                               // ---- Front
    float unten = land ? 1.22 : 1.00 + .05 * smoothstep(.6, 1.2, q.x), fens = ecke(q, vec2(-2., unten), vec2(1.52, H - .24), .10);
    if (land) k = mix(lack, vec3(.012, .035, .30), streifen(p.y, fy, -1., 1.02 + .10 * smoothstep(0., 1.2, q.x)));
    k = mix(k, schwarz, fens); glas = ecke(q, vec2(-2., unten + .06), vec2(1.36, H - .62), .08);
    float zeile = 10. + mod(saat, 5.); vec2 punkt = vec2(reihe(u / .021, fu / .021, 0., .78), reihe(p.y / .021, fy / .021, 0., .78)); vec4 z = schrift(zeile, vec2((u + .82) / 1.64, (p.y - H + .565) / .27)); leucht += z.a * vec3(1.35, .60, .07) * punkt.x * punkt.y * 1.3;
    k *= 1. - .6 * strich(p.y - .82, .004) * step(q.x, .80); k *= 1. - .6 * strich(q.x - .82, .004) * step(p.y, unten);
    k = mix(k, vec3(.012), ecke(q, vec2(-1., .905), vec2(.62, .955), .02)); k = mix(k, vec3(.02), ecke(q, vec2(-1., .30), vec2(1.5, .385), .02)); k = mix(k, vec3(.010) + .02 * reihe(p.y / .03, fy / .03, 0., .4), ecke(q, vec2(-1., .575), vec2(.55, .70), .05));
    // Scheinwerfer: zwei runde Linsen in einem dunklen, schrägen Gehäuse, darüber Tagfahrlicht
    float sx = q.x - .98, sy = p.y - .735 - sx * .22, geh = rund(vec2(sx, sy), vec2(0.), vec2(.27, .098), .075); k = mix(k, vec3(.045, .05, .055), geh); chrom = max(chrom, geh * .25);
    float an = heil(links > .5 ? 1. : 2.); for (int i = 0; i < 2; i++) { vec2 m = vec2(i == 0 ? -.13 : .055, -.012); float d = length(vec2(sx, sy) - m); float l = smoothstep(.072, .062, d); k = mix(k, vec3(.55, .57, .60) * (.5 + .5 * smoothstep(.02, .06, d)), l * an); chrom = max(chrom, l * .5 * an); leucht += l * an * vInfo.w * vec3(1.6, 1.55, 1.4) * smoothstep(.07, .01, d); }
    float tag = streifen(sy, fy, .058, .078) * step(abs(sx), .215); k = mix(k, vec3(.7), tag); leucht += tag * an * .9; leucht += rund(vec2(sx, sy), vec2(.195, -.01), vec2(.045, .05), .03) * blinkt(links) * ORANGE;
    k = mix(k, vec3(.40, .16, .02), rund(vec2(sx, sy), vec2(.195, -.01), vec2(.045, .05), .03) * .7);
    glanz = mix(1., .3, 1. - smoothstep(.385, .39, p.y)); return;
  }
  // ---- Heck
  float o = H - .30, fens = ecke(q, vec2(-2., land ? 1.55 : 1.62), vec2(1.02, o), .13); k = mix(k, schwarz, fens); glas = ecke(q, vec2(-2., land ? 1.61 : 1.68), vec2(.95, o - .24), .10);
  vec4 z = schrift(10. + mod(saat, 5.), vec2((-u + .45) / .9, (p.y - o + .175) / .115)); leucht += z.a * vec3(1.15, .52, .06);
  float werb = ecke(q, vec2(-1., .86), vec2(.80, 1.44), .03) * (mod(saat, 3.) > .5 && !land ? 1. : 0.); vec3 w = mod(saat, 3.) > 1.5 ? vec3(.74, .73, .70) : vec3(.70, .30, .03); vec4 t = schrift(mod(saat + 1., 6.), vec2((-u + .72) / 1.44, (p.y - 1.02) / .24)); w = mix(w, mix(vec3(.02), t.rgb * t.rgb, step(1.5, mod(saat, 3.))), t.a); k = mix(k, w, werb);
  k = mix(k, vec3(.012) + .03 * reihe(p.y / .05, fy / .05, 0., .5), ecke(q, vec2(-1., .92), vec2(.80, 1.36), .03) * (1. - step(.5, werb)) * .92); k *= 1. - .65 * max(strich(p.y - 1.50, .004), strich(p.y - .82, .004)) * step(q.x, .92); k *= 1. - .65 * strich(q.x - .92, .004) * streifen(p.y, fy, .50, 1.50);
  k = mix(k, vec3(.02), 1. - smoothstep(.40, .405, p.y));
  float leuchte = ecke(q, vec2(.97, .88), vec2(1.20, 1.50), .07), an = heil(links > .5 ? 4. : 8.); k = mix(k, vec3(.10, .006, .006), leuchte); float y = (p.y - .88) / .62;
  float rot = max(smoothstep(.085, .075, length(q - vec2(1.085, 1.36))), smoothstep(.085, .075, length(q - vec2(1.085, 1.18)))); k = mix(k, ROT * 1.3, rot * an); leucht += rot * an * GLUT * (vInfo.x * 1.0 + .10); float bl = smoothstep(.075, .065, length(q - vec2(1.085, 1.01))); k = mix(k, vec3(.50, .20, .02), bl); leucht += bl * blinkt(links) * an * ORANGE;
  float brems = ecke(q, vec2(-1., o + .02), vec2(.22, o + .055), .01); k = mix(k, ROT, brems); leucht += brems * GLUT * vInfo.x;
}

void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vWelt), p = vP; deckel(vWelt, n); if (!gl_FrontFacing) n = -n; laengs = p.x > 0. ? -p.z : p.z;
  k = vFarbe; leucht = vec3(0.); glanz = 1.; glas = 0.; chrom = 0.; int t = int(vTeil + .5);
  if (t == 20 || t == 26 || t == 27) for (int i = 0; i < 2; i++) { float z = i == 0 ? uMasse.x : uMasse.y; if (i == 0 && uKasten.z == 2.) continue; if (length(vec2(p.z - z, p.y - uMasse.z)) < uMasse.z + .058 && abs(p.x) > .75) discard; }
  if (t == 20 || t >= 26) malen(p);
  else { glanz = .25; if (t == 2) { k = vec3(.004); glanz = 0.; } else if (t == 4) k = vec3(.018); else if (t == 8) { glanz = .9; k *= 1. - .4 * reihe(p.z / .9, fwidth(p.z) / .9, 0., .01); } else if (t == 17) k = schild(vUV); }
  vec3 drin = vec3(.012, .016, .017);
  if (glas > .01) { vec3 d = normalize(vBlick), a = abs(d); d = sign(d + 1e-5) * max(a, vec3(1e-3)); drin = innen(p, d, .8, smoothstep(.02, .12, fwidth(p.y) + fwidth(p.z) * .5)) * .46;
    if (t == 26) { float yy = p.y, x = vUV.x; float s = (uKasten.y - 1.05 - p.z) / min(d.z, -1e-3); vec3 r = p + d * s; float w = max(fwidth(r.y), .01); if (s > 0. && s < 6.) { float kopf = clamp(.5 - (length((r.xy - vec2(.62, 1.98)) * vec2(1., .85)) - .105) / w, 0., 1.), leib = ecke(r.xy, vec2(.38, 1.10), vec2(.86, 1.80), .16), lenk = clamp(.5 - (abs(length((r.xy - vec2(.62, 1.46)) * vec2(1., 1.25)) - .23) - .018) / w, 0., 1.); if (vLeer < .5) { drin = mix(drin, vec3(.035, .05, .085), leib * .9); drin = mix(drin, vec3(.16, .09, .06), kopf * .9); } drin = mix(drin, vec3(.008), lenk); } drin = mix(drin, vec3(.012), smoothstep(1.36, 1.30, r.y) * step(0., s) * .85); } }
`;

export const BUS_VERTEX = `
  if (aTeil > 27.5 && aTeil < 28.5) { float b = iMehr.z * (1. - aUV.x), c = cos(b), s = sin(b); vec3 r = q - vec3(0., 0., uGelenk); q = vec3(r.x * c + r.z * s, r.y, uGelenk - r.x * s + r.z * c); }
`;
