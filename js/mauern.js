// Stützmauern aus dem amtlichen Geländemodell: Beton, Bruchstein oder Mauersteine, oben mit Abdeckplatte und Geländer.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';

const HALB = .15, KRONE = .06, PLATTE = .10, UEBERSTAND = .045, GELAENDER = 1.0, BLOCK = 400;
const BETON = 0, BRUCHSTEIN = 1, STEINE = 2, SANDSTEIN = 3, BRUESTUNG = 4;
// Baustoff: Lage im Bilderstapel (mit * = Bodenstoff), Farbe
const STOFF = [['*beton', [158, 155, 148]], ['bruchstein', [156, 132, 110]], ['mauer', [150, 143, 132]], ['sandstein', [164, 122, 102]], ['*beton', [158, 140, 122]]];

const VERTEX = /* glsl */`
in vec4 aN, aI;                                   // Richtung; Meter entlang, Fuß der Mauer, Oberkante, Zufallszahl
out vec3 vWelt, vN; out vec3 vI; flat out int vArt; flat out float vSaat;
void main(){ vWelt = position; vN = aN.xyz; vArt = int(aN.w * 127. + .5); vI = aI.xyz; vSaat = aI.w; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

const FRAGMENT = /* glsl */`
in vec3 vWelt, vN; in vec3 vI; flat in int vArt; flat in float vSaat;
uniform vec4 uMauer[5]; uniform vec3 uFarbe[5];
void main(){
  vec3 N = normalize(vN); vec4 s = uMauer[vArt]; vec2 m = vec2(vWelt.x, -vWelt.z); bool flach = abs(N.y) > .5;
  float v = vWelt.y, hoch = v - vI.y, weit = distance(vWelt, cameraPosition);
  vec2 q = vec2(vI.x, flach ? dot(m, vec2(.31, .95)) * .4 : v), uv = q / s.y + vSaat * 7.3, gx = dFdx(uv), gy = dFdy(uv); float fu = fwidth(vI.x), fv = fwidth(v);
  vec3 t, r;
  if (s.x < 0.) { t = textureGrad(tStoff, vec3(uv, -s.x - 1.), gx, gy).rgb; r = textureGrad(tRelief, vec3(uv, -s.x - 1.), gx, gy).rgb; }
  else { t = textureGrad(tBau, vec3(uv, s.x), gx, gy).rgb; r = textureGrad(tBauRelief, vec3(uv, s.x), gx, gy).rgb; }
  t /= .35;
  vec3 f = uFarbe[vArt] * (.88 + .24 * vSaat); f *= f;
  float gross = texture(tRauschen, vec2(q.x, v) * .06 + vSaat).a - .5, laufer = texture(tRauschen, vec2(q.x * .55, v * .035) + vSaat).g - .5;
  vec3 c = f * t * (1. + gross * .3);
  if (!flach) {
    c *= 1. + laufer * .35 * smoothstep(0., 1.5, vI.z - vI.y);                       // Wasserläufer von oben nach unten
    c = mix(c, c * vec3(.62, .70, .50), smoothstep(.55, 0., hoch) * .55 * smoothstep(.3, .7, texture(tRauschen, m * .31).a));      // Moos am Fuß
    if (vArt == 0) { c *= 1. - .55 * reihe(vI.x / 5., fu / 5., 0., .004) - .16 * reihe(vI.x / 1.25, fu / 1.25, 0., .010) - .16 * reihe((vI.z - v) / 1.3, fv / 1.3, .985, 1.); }  // Fugen und Schalungsbretter
  }
  float ao = mix(1., r.z, .75 * smoothstep(90., 20., weit)), staerke = s.z * smoothstep(110., 20., weit); vec3 rn = r * 2. - 1.;
  vec3 quer = flach ? vec3(1., 0., 0.) : vec3(N.z, 0., -N.x), n = normalize(N + (quer * rn.x + (flach ? vec3(0., 0., -1.) : vec3(0., 1., 0.)) * rn.y) * staerke * .8);
  vec2 lk = lichtkarte(m + vec2(N.x, -N.z) * 1.3);
  float so = max(dot(n, uSonne), 0.); if (so > 0.) so *= sonnig(vWelt, N, smoothstep(-.5, .5, hoch + .4 - lk.x));
  vec3 l = SONNENLICHT * so + (HIMMELSLICHT * (.75 + .5 * n.y) + vec3(.165, .150, .125) * (.6 - .4 * n.y)) * (.62 + .38 * lk.y) * ao * (.70 + .30 * smoothstep(0., .9, hoch));
  bild = ausgabe(dunst(c * l, vWelt));
}`;

// Metallgeländer: zwei Holme, Pfosten und senkrechte Stäbe, in der Ferne ein zartes Grau
const STAEBE = /* glsl */`
in vec3 vWelt, vN; in vec3 vI; flat in int vArt; flat in float vSaat;
void main(){
  float u = vI.x, v = vWelt.y - vI.y, fu = fwidth(u), fv = fwidth(v), a = max(streifen(v, fv, ${(GELAENDER - .05).toFixed(2)}, ${GELAENDER.toFixed(2)}), streifen(v, fv, .10, .13));
  a = max(a, reihe(u / 1.8, fu / 1.8, 0., .028)); a = max(a, reihe(u / .125, fu / .125, 0., .115) * streifen(v, fv, .10, ${GELAENDER.toFixed(2)}));
  if (a < .04) discard;
  vec3 k = vSaat < .55 ? vec3(.30, .32, .33) : vSaat < .8 ? vec3(.055, .06, .065) : vec3(.05, .10, .075);
  vec2 lk = lichtkarte(vec2(vWelt.x, -vWelt.z)); float s = sonnig(vWelt, uSonne, smoothstep(1.8, .3, lk.x));
  bild = ausgabe(dunst(k * (SONNENLICHT * s * (.35 + .4 * abs(dot(normalize(vN), uSonne))) + HIMMELSLICHT + .10), vWelt)); bild.a = a;
}`;

class Netz {
  constructor() { this.p = []; this.n = []; this.i = []; this.x = []; }
  // Ecken gegen den Uhrzeigersinn (von außen gesehen), je Ecke [x, Höhe, z, Meter entlang]
  viereck(e, n, art, fuss, oben, saat) {
    const k = this.p.length / 3; for (const q of e) { this.p.push(q[0], q[1], q[2]); this.n.push(n[0] * 127, n[1] * 127, n[2] * 127, art); this.i.push(q[3], q[4] ?? fuss, oben, saat); }
    this.x.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  fertig(mat) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(Int8Array.from(this.n), 4, true)); g.setAttribute('aI', new THREE.Float32BufferAttribute(this.i, 4)); g.setIndex(this.x); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; return m;
  }
  // Quader entlang einer Strecke: Mitte a → b, halbe Breite w, Höhe von ha/hb bis plus d
  balken(a, b, w, ha, hb, d, art, fa, fb, saat, unten = false) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-6, nx = -dy / l * w, ny = dx / l * w, P = (q, s, h, u, f) => [q[0] + nx * s, h, -(q[1] + ny * s), u, f], N = [nx / w, 0, -ny / w];
    this.viereck([P(a, -1, ha, 0, fa), P(b, -1, hb, l, fb), P(b, -1, hb + d, l, fb), P(a, -1, ha + d, 0, fa)], [-N[0], 0, -N[2]], art, 0, ha + d, saat);
    this.viereck([P(b, 1, hb, l, fb), P(a, 1, ha, 0, fa), P(a, 1, ha + d, 0, fa), P(b, 1, hb + d, l, fb)], N, art, 0, ha + d, saat);
    this.viereck([P(a, -1, ha + d, 0, fa), P(b, -1, hb + d, l, fb), P(b, 1, hb + d, l, fb), P(a, 1, ha + d, 0, fa)], [0, 1, 0], art, 0, ha + d, saat);
    if (unten) this.viereck([P(a, 1, ha, 0, fa), P(b, 1, hb, l, fb), P(b, -1, hb, l, fb), P(a, -1, ha, 0, fa)], [0, -1, 0], art, 0, ha + d, saat);
    const t = [dx / l, 0, -dy / l]; this.viereck([P(a, 1, ha, 0, fa), P(a, -1, ha, w * 2, fa), P(a, -1, ha + d, w * 2, fa), P(a, 1, ha + d, 0, fa)], [-t[0], 0, -t[2]], art, 0, ha + d, saat); this.viereck([P(b, -1, hb, 0, fb), P(b, 1, hb, w * 2, fb), P(b, 1, hb + d, w * 2, fb), P(b, -1, hb + d, 0, fb)], t, art, 0, ha + d, saat);
  }
  // Gedrechselte Säule der Steinbrüstung
  docke(x, y, h, art, saat) {
    const R = [[0, .055], [.10, .055], [.22, .085], [.42, .038], [.56, .055], [.60, .055]], S = 6; for (let k = 0; k + 1 < R.length; k++) for (let i = 0; i < S; i++) {
      const a = i / S * 6.2832, b = (i + 1) / S * 6.2832, [h0, r0] = R[k], [h1, r1] = R[k + 1], P = (w, r, z) => [x + Math.cos(w) * r, h + z, -(y + Math.sin(w) * r), w * .1, h]; const m = (a + b) / 2;
      this.viereck([P(a, r0, h0), P(b, r0, h0), P(b, r1, h1), P(a, r1, h1)], [Math.cos(m), 0, -Math.sin(m)], art, h, h + .6, saat);
    }
  }
}

export function baueMauern(daten, stoffe) {
  const { zahl, art, anfang, xy, oben, unten, gelaender } = daten, n = oben.length, gruppe = new THREE.Group(), hindernisse = [], bloecke = new Map();
  let p = 0;
  for (let w = 0; w < zahl.length; w++) {
    const z = zahl[w], P = [], sorte = art[w], saat = (w * 7919 % 997) / 997; let x = anfang[w * 2], y = anfang[w * 2 + 1];
    for (let k = 0; k < z; k++, p++) { x += xy[p]; y += xy[p + n]; P.push({ x: x / 100, y: y / 100, o: oben[p] / 100, u: unten[p] / 100, g: gelaender[p] }); }
    if (sorte === 8) continue;                    // Läden unter der Galerie am Bahnhof: das sind normale Hauswände (vorplatz.js)
    const s = Math.floor(P[0].x / BLOCK) + '_' + Math.floor(P[0].y / BLOCK); if (!bloecke.has(s)) bloecke.set(s, [new Netz(), new Netz()]); const [N, G] = bloecke.get(s);
    // Gehrung an den Ecken, passend zum ausgesparten Streifen im Boden
    let u = 0; P.forEach((q, k) => {
      const a = P[Math.max(0, k - 1)], b = P[Math.min(z - 1, k + 1)], r = (c, d) => { const l = Math.hypot(d.x - c.x, d.y - c.y) || 1; return [-(d.y - c.y) / l, (d.x - c.x) / l]; }, n1 = k ? r(a, q) : r(q, b), n2 = k < z - 1 ? r(q, b) : n1;
      let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const l = Math.hypot(mx, my) || 1; mx /= l; my /= l; const f = 1 / Math.max(.5, mx * n1[0] + my * n1[1]); q.nx = mx * f; q.ny = my * f; q.n = n2; if (k) u += Math.hypot(q.x - a.x, q.y - a.y); q.l = u;
    });
    const hoch = P.reduce((m, q) => m + q.o - q.u, 0) / z, platte = hoch > 1.1, V = (q, ab, h) => [q.x + q.nx * ab, h, -(q.y + q.ny * ab), q.l, q.u];
    for (let k = 0; k + 1 < z; k++) {
      const a = P[k], b = P[k + 1], nn = [a.n[0], 0, -a.n[1]], rn = [-a.n[0], 0, a.n[1]], K = platte ? KRONE - PLATTE + .04 : KRONE, W = HALB + UEBERSTAND, H = KRONE + .04;
      N.viereck([V(a, -HALB, a.u - .45), V(b, -HALB, b.u - .45), V(b, -HALB, b.o + K), V(a, -HALB, a.o + K)], rn, sorte, a.u, a.o, saat);
      if (platte) {
        N.viereck([V(a, -W, a.o + K), V(b, -W, b.o + K), V(b, -W, b.o + H), V(a, -W, a.o + H)], rn, sorte === STEINE ? BETON : sorte, a.u, a.o, saat * .6); N.viereck([V(b, W, b.o - .1), V(a, W, a.o - .1), V(a, W, a.o + H), V(b, W, b.o + H)], nn, sorte === STEINE ? BETON : sorte, a.u, a.o, saat * .6);
        N.viereck([V(a, -W, a.o + H), V(b, -W, b.o + H), V(b, W, b.o + H), V(a, W, a.o + H)], [0, 1, 0], sorte === STEINE ? BETON : sorte, a.u, a.o, saat * .6); N.viereck([V(a, -HALB, a.o + K), V(b, -HALB, b.o + K), V(b, -W, b.o + K), V(a, -W, a.o + K)], [0, -1, 0], sorte === STEINE ? BETON : sorte, a.u, a.o, saat);
      } else {
        N.viereck([V(b, HALB, b.o - .1), V(a, HALB, a.o - .1), V(a, HALB, a.o + K), V(b, HALB, b.o + K)], nn, sorte, a.u, a.o, saat); N.viereck([V(a, -HALB, a.o + K), V(b, -HALB, b.o + K), V(b, HALB, b.o + K), V(a, HALB, a.o + K)], [0, 1, 0], sorte, a.u, a.o, saat);
      }
      const ob = platte ? H : KRONE;
      if (a.g === 1) { const e = (q, h) => [q.x, q.o + h, -q.y, q.l, q.o + ob]; G.viereck([e(a, ob), e(b, ob), e(b, ob + GELAENDER), e(a, ob + GELAENDER)], nn, 0, a.o, a.o, saat); }
      else if (a.g === 2) {                       // Steinbrüstung mit Docken (Michaelsberg)
        const A = [a.x, a.y], B = [b.x, b.y], L = b.l - a.l, za = a.o + ob, zb = b.o + ob, t = (q) => [a.x + (b.x - a.x) * q, a.y + (b.y - a.y) * q, za + (zb - za) * q];
        N.balken(A, B, .13, za - .02, zb - .02, .16, BRUESTUNG, a.u, b.u, .25); N.balken(A, B, .16, za + .74, zb + .74, .15, BRUESTUNG, a.u, b.u, .3, true);
        for (let q = Math.ceil(a.l / 2.6) * 2.6; q < b.l; q += 2.6) { const [px, py, pz] = t((q - a.l) / L), dx = (b.x - a.x) / L * .17, dy = (b.y - a.y) / L * .17; N.balken([px - dx, py - dy], [px + dx, py + dy], .17, pz, pz, .95, BRUESTUNG, a.u, b.u, .2); }
        for (let q = Math.ceil(a.l / .26) * .26; q < b.l; q += .26) { const r = ((q + 1.3) % 2.6) - 1.3; if (Math.abs(r) < .24) continue; const [px, py, pz] = t((q - a.l) / L); N.docke(px, py, pz + .14, BRUESTUNG, .3); }
      }
      hindernisse.push([a.x, a.y, b.x, b.y, Math.min(a.u, b.u) - .5, Math.max(a.o, b.o) + ob + (a.g ? GELAENDER - .08 : 0)]);
    }
    // Stirnseiten
    for (const [q, d] of [[P[0], -1], [P[z - 1], 1]]) { const t = [q.n[1] * d, 0, q.n[0] * d], e = [V(q, -d * HALB, q.u - .45), V(q, d * HALB, q.u - .45), V(q, d * HALB, q.o + KRONE), V(q, -d * HALB, q.o + KRONE)]; e.forEach((c, i) => { c[3] = i === 1 || i === 2 ? .3 : 0; }); N.viereck(e, t, sorte, q.u, q.o, saat); }
  }
  const uMauer = STOFF.map(([name]) => { const b = name[0] === '*', i = stoffe.lagen.indexOf(b ? name.slice(1) : name), l = stoffe.schichten[i]; return new THREE.Vector4(b ? -i - 1 : i - 32, l[0], l[1], l[2]); });
  const wand = material(VERTEX, FRAGMENT, { uniforms: { uMauer: { value: uMauer }, uFarbe: { value: STOFF.map(([, f]) => new THREE.Vector3(...f.map((v) => v / 255))) } } }), stab = material(VERTEX, STAEBE, { alphaToCoverage: true, side: THREE.DoubleSide });
  for (const [N, G] of bloecke.values()) { gruppe.add(N.fertig(wand)); if (G.p.length) gruppe.add(G.fertig(stab)); }
  return { gruppe, hindernisse };
}
