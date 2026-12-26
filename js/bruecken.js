// Brücken: Fahrbahn mit echtem Luftbild, Betonkanten, Geländer und Pfeiler. Daten: pipeline/bruecken.py
import * as THREE from '../bibliothek/three.module.min.js';
import { material, HOEHE0 } from './gemeinsam.js';

const DICKE = .85, GELAENDER = 1.05, FACHWERK = 5;
const STRASSE = 0, BAHN = 1;

const VERTEX = /* glsl */`
in vec4 aBild;                                    // "normal" kennt three.js schon von selbst
out vec3 vWelt, vN; out vec4 vB;
void main(){ vWelt = position; vN = normal; vB = aBild; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

const FAHRBAHN = /* glsl */`
in vec3 vWelt, vN; in vec4 vB;
uniform sampler2D tBruecken;
void main(){
  vec2 m = vec2(vWelt.x, -vWelt.z), mw = fwidth(m);
  vec3 c = texture(tBruecken, vB.xy).rgb; c *= c;
  float nah = 1. - smoothstep(.02, .30, max(mw.x, mw.y));
  c *= 1. + nah * ((texture(tRauschen, m * .9).r - .5) * .55 + (texture(tRauschen, m * .31 + .11).r - .5) * .35);
  bild = ausgabe(dunst(c, vWelt));
}`;

const BETON = /* glsl */`
in vec3 vWelt, vN; in vec4 vB;
void main(){
  vec3 n = normalize(vN);
  float r = texture(tRauschen, vec2(vWelt.x + vWelt.z, vWelt.y * 1.7) * .13).a - .5 + (texture(tRauschen, vec2(vWelt.x - vWelt.z, vWelt.y) * .6).r - .5) * .4;
  vec3 k = vec3(.40, .385, .355) * (1. + r * .5) * vB.x;
  vec3 licht = SONNENLICHT * max(dot(n, uSonne), 0.) * vB.y + (n.y < -.5 ? vec3(.10, .095, .085) : HIMMELSLICHT * .7 + vec3(.13, .12, .10));
  bild = ausgabe(dunst(k * licht, vWelt));
}`;

// Geländer und Fachwerk sind Muster aus Stäben, die in der Ferne sauber zu einem zarten Grau werden
const STAEBE = /* glsl */`
in vec3 vWelt, vN; in vec4 vB;                    // vB: Meter entlang, Meter hoch, Sorte, Höhe
void main(){
  float u = vB.x, v = vB.y, H = vB.w, fu = fwidth(u), fv = fwidth(v), a;
  vec3 k;
  if (vB.z > 1.5) {                               // Fachwerk der Eisenbahnbrücke
    float f = fract(u / 6.) * 2., d = abs(f - 1.) * H, fd = fwidth(vB.y) + fwidth(u) * H / 3.;
    a = max(streifen(d - v, fd, -.16, .16), max(streifen(v, fv, 0., .35), streifen(v, fv, H - .35, H)));
    a = max(a, reihe(u / 6. + .02, fu / 6., 0., .04));
    k = vec3(.20, .23, .22);
  } else {
    a = max(streifen(v, fv, H - .07, H), streifen(v, fv, .10, .14));
    a = max(a, reihe(u / 2., fu / 2., 0., .03));
    a = max(a, (vB.z > .5 ? streifen(v, fv, H * .5, H * .5 + .04) : reihe(u / .14, fu / .14, 0., .13)) * step(v, H));
    k = vec3(.30, .32, .33);
  }
  if (a < .04) discard;
  bild = ausgabe(dunst(k * (SONNENLICHT * .45 * abs(dot(normalize(vN), uSonne)) + HIMMELSLICHT + .16), vWelt));
  bild.a = a;
}`;

class Teile {                                     // sammelt Vierecke für ein Netz
  constructor() { this.p = []; this.n = []; this.b = []; this.i = []; }
  viereck(ecken, n, b) {                          // Ecken gegen den Uhrzeigersinn
    const k = this.p.length / 3;
    ecken.forEach((e, q) => { this.p.push(...e); this.n.push(...n); this.b.push(...b[q]); });
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  netz(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aBild', new THREE.Float32BufferAttribute(this.b, 4)); g.setIndex(this.i);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

// Kürzester Abstand zwischen zwei Strecken (Geländer a–c und Straße) und der Punkt auf der Straße, wo das ist
function naechsterPunkt(a, c, x1, y1, x2, y2) {
  const ex = c[0] - a[0], ey = c[1] - a[1], fx = x2 - x1, fy = y2 - y1, n = ex * fy - ey * fx, gx = x1 - a[0], gy = y1 - a[1];
  if (Math.abs(n) > 1e-9) { const s = (gx * fy - gy * fx) / n, t = (gx * ey - gy * ex) / n; if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return [0, x1 + fx * t, y1 + fy * t]; }
  let beste = [1e9, 0, 0]; const klemme = (v) => Math.min(1, Math.max(0, v)), pruefe = (px, py, qx, qy) => { const d = Math.hypot(px - qx, py - qy); if (d < beste[0]) beste = [d, qx, qy]; };
  for (const p of [a, c]) { const t = klemme(((p[0] - x1) * fx + (p[1] - y1) * fy) / (fx * fx + fy * fy || 1)); pruefe(p[0], p[1], x1 + fx * t, y1 + fy * t); }
  for (const [qx, qy] of [[x1, y1], [x2, y2]]) { const s = klemme(((qx - a[0]) * ex + (qy - a[1]) * ey) / (ex * ex + ey * ey || 1)); pruefe(a[0] + ex * s, a[1] + ey * s, qx, qy); }
  return beste;
}

export class Bruecken {
  // boden: Funktion (ost, nord) → Höhe des Geländes, strassennetz: Fahrbahnen aus netz.js
  constructor(daten, bild, boden, strassennetz = []) {
    this.liste = []; this.hindernisse = [];       // Hindernisse: Strecken [x1, y1, x2, y2, von Höhe, bis Höhe]
    const gelaender = [];
    this.gruppe = new THREE.Group();
    const [BW, BH] = daten.bild, fahrbahn = new Teile(), beton = new Teile(), staebe = new Teile();
    const v3 = (x, y, h) => [x, h, -y];
    for (const d of daten.bruecken) {
      const n = d.x.length, px = d.x.map((v) => v / 100), py = d.y.map((v) => v / 100), hh = d.h.map((v) => v / 100 + 300 - HOEHE0), li = d.links.map((v) => v / 100), re = d.rechts.map((v) => v / 100);
      const nx = [], ny = [], lang = [0];
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = px[b] - px[a], dy = py[b] - py[a], l = Math.hypot(dx, dy);
        nx.push(-dy / l); ny.push(dx / l);
        if (i) lang.push(lang[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]));
      }
      const L = lang[n - 1], K = Math.max(2, Math.round((li[0] + re[0]) / 3));
      const [bx, by, bw, bh] = d.bild;
      // Punkte der Fahrbahn; an beiden Enden schmiegt sie sich an das Gelände an
      const punkt = (i, k) => {
        const q = k / K, ab = li[i] * (1 - q) - re[i] * q, x = px[i] + nx[i] * ab, y = py[i] + ny[i] * ab;
        const rand = Math.max(0, 1 - Math.min(lang[i], L - lang[i]) / 7);
        return [x, y, hh[i] + rand * Math.min(.7, Math.max(-.4, boden(x, y) + .035 - hh[i])), (bx + lang[i] / L * bw) / BW, (by + q * bh) / BH];
      };
      const netz = Array.from({ length: n }, (_, i) => Array.from({ length: K + 1 }, (_, k) => punkt(i, k)));
      const b = { n, px, py, li, re, netz, K, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      for (const r of netz) for (const p of r) { b.x0 = Math.min(b.x0, p[0]); b.x1 = Math.max(b.x1, p[0]); b.y0 = Math.min(b.y0, p[1]); b.y1 = Math.max(b.y1, p[1]); }
      this.liste.push(b); b.strassen = [];
      for (const s of strassennetz) if (s.x1 > b.x0 - 2 && s.x0 < b.x1 + 2 && s.y1 > b.y0 - 2 && s.y0 < b.y1 + 2) for (let i = 0; i + 1 < s.x.length; i++) {
        const x1 = s.x[i], y1 = s.y[i], x2 = s.x[i + 1], y2 = s.y[i + 1];
        if (Math.max(x1, x2) > b.x0 - 2 && Math.min(x1, x2) < b.x1 + 2 && Math.max(y1, y2) > b.y0 - 2 && Math.min(y1, y2) < b.y1 + 2) b.strassen.push([x1, y1, x2, y2]);
      }

      for (let i = 0; i + 1 < n; i++) {
        for (let k = 0; k < K; k++) {
          const e = [netz[i][k], netz[i][k + 1], netz[i + 1][k + 1], netz[i + 1][k]];
          fahrbahn.viereck(e.map((p) => v3(p[0], p[1], p[2])), [0, 1, 0], e.map((p) => [p[3], p[4], 0, 0]));
        }
        const l0 = netz[i][0], l1 = netz[i + 1][0], r0 = netz[i][K], r1 = netz[i + 1][K];
        const frei = Math.max(...[l0, l1, r0, r1].map((p) => p[2] - boden(p[0], p[1])));
        if (frei < .25) continue;
        const u = (p, t) => v3(p[0], p[1], p[2] - t), w = [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]];
        beton.viereck([u(l1, 0), u(l0, 0), u(l0, DICKE), u(l1, DICKE)], [nx[i], 0, -ny[i]], w);
        beton.viereck([u(r0, 0), u(r1, 0), u(r1, DICKE), u(r0, DICKE)], [-nx[i], 0, ny[i]], w);
        beton.viereck([u(l0, DICKE), u(r0, DICKE), u(r1, DICKE), u(l1, DICKE)].reverse(), [0, -1, 0], w);
        for (const [p, q, s] of [[l0, l1, 1], [r0, r1, -1]]) {
          if (Math.max(p[2] - boden(p[0], p[1]), q[2] - boden(q[0], q[1])) < .6) continue;
          const H = d.fachwerk ? FACHWERK : GELAENDER, sorte = d.fachwerk ? 2 : d.art === BAHN ? 1 : 0, ein = .15 * s;
          const a = [p[0] - nx[i] * ein, p[1] - ny[i] * ein, p[2]], c = [q[0] - nx[i + 1] * ein, q[1] - ny[i + 1] * ein, q[2]];
          gelaender.push({ b, a, c, H, sorte, n: [nx[i], 0, -ny[i]], l0: lang[i], l1: lang[i + 1], aus: [nx[i] * s, ny[i] * s] });
        }
      }
      // Pfeiler
      for (const i of d.pfeiler) {
        const W = li[i] + re[i], saeulen = W > 9 ? Math.max(2, Math.round(W / 7)) : 1, breit = saeulen > 1 ? .55 : Math.min(1.6, W * .3), tief = .45;
        for (let s = 0; s < saeulen; s++) {
          const ab = saeulen > 1 ? (s / (saeulen - 1) - .5) * (W - 3) : 0, x = px[i] + nx[i] * ab, y = py[i] + ny[i] * ab;
          const oben = hh[i] - DICKE + .05, unten = boden(x, y) - .6;
          if (oben - unten < 1.5) continue;
          const tx = ny[i], ty = -nx[i];          // Richtung entlang der Brücke
          // Kein Pfeiler auf einer Straße, die unter der Brücke hindurchführt
          if (b.strassen.some(([x1, y1, x2, y2]) => naechsterPunkt([x, y], [x, y], x1, y1, x2, y2)[0] < 2.2 + breit && Math.abs(((x2 - x1) * tx + (y2 - y1) * ty) / Math.hypot(x2 - x1, y2 - y1)) < .92)) continue;
          const e = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [x + nx[i] * breit * p + tx * tief * q, y + ny[i] * breit * p + ty * tief * q]);
          for (let k = 0; k < 4; k++) {
            const [ax, ay] = e[k], [cx, cy] = e[(k + 1) % 4], mx = (ax + cx) / 2 - x, my = (ay + cy) / 2 - y, l = Math.hypot(mx, my), hell = [[1, .5, 0, 0], [1, .5, 0, 0], [1, .1, 0, 0], [1, .1, 0, 0]];
            beton.viereck([v3(ax, ay, unten), v3(cx, cy, unten), v3(cx, cy, oben), v3(ax, ay, oben)], [mx / l, 0, -my / l], hell);
            this.hindernisse.push([ax, ay, cx, cy, unten, oben]);
          }
        }
      }
    }
    // Geländer kommen zum Schluss: wo eine Straße auf gleicher Höhe einmündet oder eine zweite Brücke anschließt, bleibt eine Lücke
    this.luecken = 0;
    for (const g of gelaender) {
      const { a, c, H, sorte, l0, l1, aus } = g, z = (a[2] + c[2]) / 2, mx = (a[0] + c[0]) / 2 + aus[0] * .6, my = (a[1] + c[1]) / 2 + aus[1] * .6;
      let offen = Math.abs(this.hoehe(mx, my, z + .7, g.b) - z) < .7;
      for (const [x1, y1, x2, y2] of offen ? [] : g.b.strassen) {
        const [d, x, y] = naechsterPunkt(a, c, x1, y1, x2, y2), X = x + aus[0] * 1.5, Y = y + aus[1] * 1.5; if (d > 1.35) continue;
        if (Math.abs(Math.max(boden(X, Y), this.hoehe(X, Y, z + 1.2, g.b)) - z) < 1.35) { offen = true; break; }       // Höhe gleich hinter dem Geländer
      }
      if (offen) { this.luecken++; continue; }
      staebe.viereck([v3(a[0], a[1], a[2]), v3(c[0], c[1], c[2]), v3(c[0], c[1], c[2] + H), v3(a[0], a[1], a[2] + H)], g.n, [[l0, 0, sorte, H], [l1, 0, sorte, H], [l1, H, sorte, H], [l0, H, sorte, H]]);
      this.hindernisse.push([a[0], a[1], c[0], c[1], Math.min(a[2], c[2]) - .3, Math.max(a[2], c[2]) + GELAENDER]);
    }
    const beid = { side: THREE.DoubleSide };
    this.gruppe.add(fahrbahn.netz(material(VERTEX, FAHRBAHN, { uniforms: { tBruecken: { value: bild } }, ...beid })), beton.netz(material(VERTEX, BETON, beid)),
      staebe.netz(material(VERTEX, STAEBE, { alphaToCoverage: true, ...beid })));
  }

  // Höhe der höchsten Fahrbahn an dieser Stelle, die nicht über "grenze" liegt (sonst fährt man unter der Brücke durch)
  hoehe(x, y, grenze, ohne = null) {
    let beste = -Infinity;
    for (const b of this.liste) {
      if (b === ohne || x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      for (let i = 0; i + 1 < b.n; i++) {
        const dx = b.px[i + 1] - b.px[i], dy = b.py[i + 1] - b.py[i], l2 = dx * dx + dy * dy, t = ((x - b.px[i]) * dx + (y - b.py[i]) * dy) / l2;
        if (t < -.08 || t > 1.08) continue;
        const ab = (dx * (y - b.py[i]) - dy * (x - b.px[i])) / Math.sqrt(l2);      // links ist positiv
        if (ab > b.li[i] || ab < -b.re[i]) continue;
        const k = (b.li[i] - ab) / (b.li[i] + b.re[i]) * b.K, k0 = Math.min(b.K - 1, Math.floor(k)), f = k - k0, s = Math.min(1, Math.max(0, t));
        const h = (b.netz[i][k0][2] * (1 - f) + b.netz[i][k0 + 1][2] * f) * (1 - s) + (b.netz[i + 1][k0][2] * (1 - f) + b.netz[i + 1][k0 + 1][2] * f) * s;
        if (h <= grenze && h > beste) beste = h;
        break;
      }
    }
    return beste;
  }
}
