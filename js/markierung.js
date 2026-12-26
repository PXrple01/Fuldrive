// Straßenmarkierungen, Kanaldeckel und Gullys. Sie liegen als Linien und Zeichen in Tabellen auf der Grafikkarte; der Boden schaut für
// jeden Bildpunkt nach, was dort gemalt ist. Darum sind sie aus jeder Nähe scharf. Daten: pipeline/markierung.py
import * as THREE from '../bibliothek/three.module.min.js';
import { KARTE, textur } from './gemeinsam.js';

const FELD = 4, SPALTEN = KARTE.breit / FELD, ZEILEN = KARTE.hoch / FELD, B = 2048;

const summe = (a) => { const o = new Float64Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) o[i] = (s += a[i]) / 100; return o; };

export const GLSL_MARKIERUNG = /* glsl */`
uniform highp usampler2D uMarkFeld, uMarkListe;
uniform highp sampler2D uMarkDaten;
uniform sampler2D tZeichen;
uniform vec2 uMuster[8];
// Zurück: x = Deckkraft der weißen Farbe, y = Deckkraft von Gusseisen, z = dessen Helligkeit
vec3 gemalt(vec2 m, bool bruecke){
  vec3 aus = vec3(0.);
  vec2 z = (m - ECKE) / ${FELD}.;
  if (z.x < 0. || z.y < 0. || z.x >= ${SPALTEN}. || z.y >= ${ZEILEN}.) return aus;
  uint e = texelFetch(uMarkFeld, ivec2(z), 0).r; int n = int(e & 63u), o = int(e >> 6);
  if (n == 0) return aus;
  vec2 mx = dFdx(m), my = dFdy(m);
  for (int i = 0; i < n; i++) {
    int q = o + i, k = int(texelFetch(uMarkListe, ivec2(q % ${B}, q / ${B}), 0).r) * 2;
    vec4 b = texelFetch(uMarkDaten, ivec2(k % ${B} + 1, k / ${B}), 0), a = texelFetch(uMarkDaten, ivec2(k % ${B}, k / ${B}), 0);
    if ((b.w > .5) != bruecke) continue;
    vec2 d = m - a.xy;
    if (b.z < 0.) {                               // Zeichen: a.zw = Richtung, b.xy = halbe Breite und Länge
      vec2 r = vec2(a.w, -a.z), p = vec2(dot(d, r), -dot(d, a.zw)) / b.xy;
      if (max(abs(p.x), abs(p.y)) >= 1.) continue;
      float nr = -1. - b.z; vec2 g = .5 / b.xy * vec2(.125, .5), lage = vec2(mod(nr, 8.), floor(nr / 8.));
      vec2 uv = (lage + p * .5 + .5) * vec2(.125, .5), gx = vec2(dot(mx, r), -dot(mx, a.zw)) * g, gy = vec2(dot(my, r), -dot(my, a.zw)) * g;
      vec3 t = textureGrad(tZeichen, uv, gx, gy).rgb;
      float fuss = max(length(gx * vec2(1024., 512.)), length(gy * vec2(1024., 512.))), c = clamp((t.r * 255. - 128.) / 10. / max(fuss, .35) + .5, 0., 1.);
      if (nr == 11. || nr == 12.) { if (c > aus.y) aus.yz = vec2(c, t.g); } else aus.x = max(aus.x, c);
    } else {                                      // Linie: b = Breite, Beginn des Musters, Muster
      vec2 l = a.zw - a.xy; float lang = length(l); l /= lang;
      float s = dot(d, l), t = l.x * d.y - l.y * d.x, ft = abs(l.x * mx.y - l.y * mx.x) + abs(l.x * my.y - l.y * my.x), fs = abs(dot(mx, l)) + abs(dot(my, l));
      float c = streifen(t, ft, -.5 * b.x, .5 * b.x) * streifen(s, fs, 0., lang);
      int mu = int(b.z); if (mu > 0) { vec2 u = uMuster[mu]; float p = u.x + u.y; c *= reihe((s + b.y) / p, fs / p, 0., u.x / p); }
      aus.x = max(aus.x, c);
    }
  }
  return aus;
}`;

export function baueMarkierung(d, bild) {
  const n = d.x.length, k = d.zx.length, x = summe(d.x), y = summe(d.y), zx = summe(d.zx), zy = summe(d.zy), hoch = Math.ceil((n + k) * 2 / B), daten = new Float32Array(B * hoch * 4), zahl = new Uint32Array(SPALTEN * ZEILEN);
  for (let i = 0, o = 0; i < n; i++, o += 8) daten.set([x[i], y[i], x[i] + d.dx[i] / 100, y[i] + d.dy[i] / 100, d.breit[i] / 100, d.phase[i] / 100, d.muster[i] & 127, d.muster[i] >> 7], o);
  for (let i = 0, o = n * 8; i < k; i++, o += 8) { const w = d.zw[i] / 65536 * 2 * Math.PI; daten.set([zx[i], zy[i], Math.cos(w), Math.sin(w), d.zb[i] / 100, d.zl[i] / 80, -1 - (d.art[i] & 127), d.art[i] >> 7], o); }
  // In welche Felder ragt ein Eintrag?
  const felder = (i, tu) => {
    const o = i * 8; let ax = daten[o], ay = daten[o + 1], bx = daten[o + 2], by = daten[o + 3], w = daten[o + 4] / 2 + .06;
    if (i >= n) { const l = daten[o + 5], b = daten[o + 4], ux = bx, uy = by, cx = ax, cy = ay; ax = cx - ux * l; ay = cy - uy * l; bx = cx + ux * l; by = cy + uy * l; w = b + .05; }
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1e-6, rx = dx / l, ry = dy / l, ex = Math.abs(rx) * .06 + Math.abs(ry) * w, ey = Math.abs(ry) * .06 + Math.abs(rx) * w;
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - ex - KARTE.links) / FELD)), x1 = Math.min(SPALTEN - 1, Math.floor((Math.max(ax, bx) + ex - KARTE.links) / FELD)), y0 = Math.max(0, Math.floor((Math.min(ay, by) - ey - KARTE.unten) / FELD)), y1 = Math.min(ZEILEN - 1, Math.floor((Math.max(ay, by) + ey - KARTE.unten) / FELD));
    for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) {
      const mx = KARTE.links + (u + .5) * FELD - ax, my = KARTE.unten + (v + .5) * FELD - ay; if (Math.abs(rx * my - ry * mx) > w + FELD / 2 * (Math.abs(rx) + Math.abs(ry))) continue; tu(v * SPALTEN + u);
    }
  };
  for (let i = 0; i < n + k; i++) felder(i, (f) => { zahl[f]++; });
  let s = 0; const feld = new Uint32Array(SPALTEN * ZEILEN), ende = new Uint32Array(SPALTEN * ZEILEN); for (let f = 0; f < feld.length; f++) { const z = Math.min(63, zahl[f]); feld[f] = s * 64 + z; ende[f] = s; s += z; zahl[f] = 0; }
  const lh = Math.ceil(s / B), liste = new Uint32Array(B * lh); for (let i = 0; i < n + k; i++) felder(i, (f) => { if (zahl[f] < 63) liste[ende[f] + zahl[f]++] = i; });
  const ganz = (a, b, h) => { const t = new THREE.DataTexture(a, b, h, THREE.RedIntegerFormat, THREE.UnsignedIntType); t.internalFormat = 'R32UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
  const t = new THREE.DataTexture(daten, B, hoch, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  const muster = Array.from({ length: 8 }, (_, i) => new THREE.Vector2(...(d.meta.muster[i] || [1, 0])));
  // Stellplätze für geparkte Autos: Ort und Richtung der Motorhaube
  const px = summe(d.px), py = summe(d.py), plaetze = Array.from(px, (v, i) => { const w = d.pw[i] / 65536 * 2 * Math.PI; return { x: v, y: py[i], kurs: Math.atan2(Math.cos(w), -Math.sin(w)), lang: d.pl[i] / 20 }; });
  return { plaetze, werte: { uMarkFeld: { value: ganz(feld, SPALTEN, ZEILEN) }, uMarkListe: { value: ganz(liste, B, lh) }, uMarkDaten: { value: t }, tZeichen: { value: textur(bild, { schaerfe: 4 }) }, uMuster: { value: muster } } };
}
