// Alles, was an den Häusern vorsteht: Fensterbänke, Balkone, Vordächer, Stufen, Markisen, Fallrohre, Lampen und Ladenschilder.
// Diese Teile gibt es nur rund um die Kamera. Am Rand des Kreises schrumpfen sie weich in die Wand hinein, darum sieht man kein Aufploppen.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, HOEHE0 } from './gemeinsam.js';
import { tiefenstoff } from './sonne.js';
import { listen, PALETTE, ART } from './haeuser.js';

const RASTER = 40, NEU = 14, HOECHSTENS = 24000;                       // Suchraster (m), ab diesem Weg wird neu gesammelt
const PUTZ = 0, METALL = 1, STAEBE = 2, STOFF = 3, HOLZ = 4, GLAS = 5, ZIEGEL = 6, SCHILD = 7, STEIN = 8, LAMPE = 9, SCHRIFT = 10, ROHR = 11;
const KLAPP = 1, EINFASSUNG = 4, BANK = 8, MARKISE = 32, VORDACH = 64;
const vz = (v) => (v > 32767 ? v - 65536 : v), farbe = (h) => [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2), PAL = PALETTE.map(farbe);
const zufall = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return h >>> 0; };

const VERTEX = /* glsl */`
in vec4 iOrt, iMass, iFarbe, iMehr;               // Mitte + Winkel der Wand; halbe Maße + Neigung; Farbe + Art; Zufall/Schild, Fußhöhe, Abstand von der Wand, Zusatz
uniform float uWeit;
out vec3 vWelt, vN, vP; flat out vec4 vMass, vFarbe, vMehr; flat out vec3 vNl, vWand;
void main(){
  float c = cos(iOrt.w), s = sin(iOrt.w), k = iMass.w;
  vec3 R = vec3(-s, 0., -c), N = vec3(c, 0., -s), U = vec3(0., cos(k), 0.) + N * sin(k), V = N * cos(k) - vec3(0., sin(k), 0.);
  vP = position * iMass.xyz;
  vec3 w = iOrt.xyz + R * vP.x + U * vP.y + V * vP.z;
  w = mix(iOrt.xyz - N * iMehr.z, w, smoothstep(uWeit, uWeit * .84, distance(iOrt.xyz, cameraPosition)));
  vWelt = w; vNl = normal; vN = R * normal.x + U * normal.y + V * normal.z; vWand = N; vMass = iMass; vFarbe = iFarbe; vMehr = iMehr;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;

const FRAGMENT = /* glsl */`
in vec3 vWelt, vN, vP; flat in vec4 vMass, vFarbe, vMehr; flat in vec3 vNl, vWand;
uniform sampler2D tSchild; uniform vec4 uStein, uHolz, uZiegel;
vec2 QX, QY; vec3 stoff(vec4 s, vec2 q){ return textureGrad(tBau, vec3(q / s.y, s.x), QX / s.y, QY / s.y).rgb / .35; }
void main(){
  int art = int(vFarbe.w + .5); vec3 N = normalize(vN), f = vFarbe.rgb, blick = normalize(vWelt - cameraPosition); float weit = distance(vWelt, cameraPosition), a = 1., glanz = 0., hoch = vWelt.y - vMehr.y;
  bool vorn = abs(vNl.z) > .5, flach = abs(vNl.y) > .5; vec2 q = vorn ? vP.xy : flach ? vP.xz : vP.zy, h = vorn ? vMass.xy : flach ? vMass.xz : vMass.zy, fw = max(fwidth(q), vec2(1e-4)); QX = dFdx(q); QY = dFdy(q); deckel(vWelt, N); float nah = smoothstep(.03, .006, max(fw.x, fw.y));
  if (art == ${STAEBE}) {                         // Geländer aus Stäben
    if (!flach) {
      float lang = vMass.x > vMass.z ? q.x : q.x, n = vMehr.x; vec2 p = q + h; a = max(streifen(p.y, fw.y, 2. * h.y - .045, 2. * h.y + .1), streifen(p.y, fw.y, .06, .09));
      float t = n < .5 ? reihe(p.x / .11, fw.x / .11, 0., .13) : n < .8 ? max(reihe(p.x / .9, fw.x / .9, 0., .045), reihe(p.y / .19, fw.y / .19, 0., .11)) : reihe(p.x / .13, fw.x / .13, 0., .62);
      a = max(a, t * step(.05, p.y)); a = max(a, reihe((p.x + .02) / max(2. * h.x, .3), fw.x / max(2. * h.x, .3), 0., .04 / max(2. * h.x, .3)));
      if (a < .05) discard;
    } glanz = .15;
  } else if (art == ${STOFF}) {                   // Markise mit Streifen
    f = mix(f, vec3(.72, .70, .65), step(.5, vMehr.x) * reihe(vP.x / .34, fwidth(vP.x) / .34, 0., .5)); if (!flach && vNl.y < .1 && vMass.y < .2) { float w = .035 * sin(vP.x * 18.); if (q.y < -h.y + .04 + w) discard; }
  } else if (art == ${HOLZ}) { f *= stoff(uHolz, vec2(q.y, q.x) + vMehr.x * 7.); f *= 1. - .4 * nah * reihe(q.x / .12, fw.x / .12, 0., .05); }
  else if (art == ${STEIN}) f *= mix(vec3(1.), stoff(uStein, q + vMehr.x * 5.), .7);
  else if (art == ${ZIEGEL}) f *= flach || abs(vNl.y) > .3 ? stoff(uZiegel, vP.xz * vec2(1., -1.)) : vec3(.6);
  else if (art == ${PUTZ}) f *= 1. + .16 * (texture(tRauschen, q * .23 + vMehr.x).a - .5);
  else if (art == ${METALL} || art == ${ROHR}) glanz = .35;
  if (art == ${ROHR}) { float x = vP.x / vMass.x, z = vP.z / vMass.z; vec3 R = vec3(vWand.z, 0., -vWand.x); N = normalize(R * (vorn ? x : vNl.x) + vWand * (vorn ? sqrt(max(0., 1. - x * x * .85)) : z)); float sch = reihe((vP.y + vMass.y) / 2., fwidth(vP.y) / 2., 0., .02); f *= 1. - .35 * sch; }
  if ((art == ${SCHILD} || art == ${SCHRIFT}) && vorn && vNl.z > 0.) {
    float n = vMehr.x, spalte = mod(n, 4.), zeile = floor(n / 4.); vec2 p = vec2(.5 + q.x / h.x * .5 * vMehr.w, .5 - q.y / h.y * .5); vec4 t = texture(tSchild, (vec2(spalte, zeile) + clamp(p, .002, .998)) * vec2(.25, 1. / 32.));
    if (art == ${SCHRIFT}) { a = clamp((t.a - .5) / clamp(abs(dFdx(t.a)) + abs(dFdy(t.a)), .01, .6) + .5, 0., 1.); if (a < .05) discard; f = t.rgb * t.rgb / max(t.a * t.a, .05); } else f = mix(f, t.rgb * t.rgb / max(t.a * t.a, .05), t.a) * (1. - .35 * (1. - streifen(q.x, fw.x, -h.x + .02, h.x - .02) * streifen(q.y, fw.y, -h.y + .02, h.y - .02)));
    glanz = .05;
  } else if (art == ${SCHRIFT}) discard;
  vec2 m = vec2(vWelt.x, -vWelt.z) + vec2(vWand.x, -vWand.z) * 1.2, lk = lichtkarte(m); float s0 = sonnig(vWelt, N, smoothstep(-.7, .7, hoch - lk.x)), s = max(dot(N, uSonne), 0.) * s0, himmel = mix(lk.y, 1., clamp(hoch / 16., 0., 1.));
  if (art == ${STAEBE} || art == ${STOFF}) s = max(s, .45 * s0 * abs(dot(N, uSonne)));                                  // dünner Stoff lässt Licht durch
  vec3 l = SONNENLICHT * s + (HIMMELSLICHT * (.55 + .45 * N.y + .2) + vec3(.165, .150, .125) * (.55 - .3 * N.y)) * (.35 + .65 * himmel);
  vec3 c = f * l; vec3 hv = normalize(uSonne - blick);
  c += glanz * (SONNENLICHT * s0 * pow(max(dot(N, hv), 0.), 40.) + himmelsfarbe(reflect(blick, N)) * (.05 + .6 * pow(1. - max(dot(-blick, N), 0.), 4.)));
  if (art == ${GLAS}) { a = .42; c = mix(c * .8, himmelsfarbe(reflect(blick, N)), .35); }
  if (art == ${LAMPE}) c += vec3(.25, .22, .16);
  bild = ausgabe(dunst(c, vWelt)); bild.a = a;
}`;

// Schattenwurf der Quader; Schriften und Geländerstäbe werfen einen löchrigen Schatten
const SCHATTEN = /* glsl */`
in vec4 iOrt, iMass, iFarbe, iMehr; out vec2 vP; flat out float vArt;
void main(){ float c = cos(iOrt.w), s = sin(iOrt.w), k = iMass.w; vec3 R = vec3(-s, 0., -c), N = vec3(c, 0., -s), U = vec3(0., cos(k), 0.) + N * sin(k), V = N * cos(k) - vec3(0., sin(k), 0.), p = position * iMass.xyz; vP = abs(normal.z) > .5 ? p.xy : p.zy; vArt = iFarbe.w; gl_Position = projectionMatrix * viewMatrix * vec4(iOrt.xyz + R * p.x + U * p.y + V * p.z, 1.); }`;
const SCHATTENLOCH = `precision highp float; in vec2 vP; flat in float vArt; out vec4 c; void main(){ if (vArt > 9.5 && vArt < 10.5 || vArt > 4.5 && vArt < 5.5) discard; if (vArt > 1.5 && vArt < 2.5 && fract(vP.x / .13) > .42) discard; c = vec4(1.); }`;

/** Schilder: ein großes Bild mit 128 Feldern (4 × 32), in das die Namen der nächsten Läden geschrieben werden */
class Schilder {
  constructor(liste, orte) {
    this.leinwand = document.createElement('canvas'); this.leinwand.width = 2048; this.leinwand.height = 2048; this.g = this.leinwand.getContext('2d', { willReadFrequently: false });
    this.bild = new THREE.CanvasTexture(this.leinwand); this.bild.flipY = false; this.bild.colorSpace = THREE.NoColorSpace; this.bild.generateMipmaps = true; this.bild.minFilter = THREE.LinearMipmapLinearFilter; this.bild.anisotropy = 8; this.bild.premultiplyAlpha = false;
    this.felder = new Array(128).fill(null); this.wo = new Map(); this.liste = liste.map(([w, u, name, art], i) => ({ w, u, name, art, i, x: orte.x[w], y: orte.y[w] }));
    this.je = new Map(); for (const s of this.liste) (this.je.get(s.w) || this.je.set(s.w, []).get(s.w)).push(s);
  }

  /** Feld für ein Schild besorgen: { nr, breite (0–1) } */
  feld(s, nahe) {
    let n = this.wo.get(s.i); if (n !== undefined) return this.felder[n];
    n = this.felder.indexOf(null); if (n < 0) { n = this.felder.findIndex((f) => !nahe.has(f.i)); if (n < 0) return null; this.wo.delete(this.felder[n].i); }
    const g = this.g, x = (n % 4) * 512, y = Math.floor(n / 4) * 64, z = zufall(s.i, 77), stil = z % 6; g.clearRect(x, y, 512, 64); g.save(); g.beginPath(); g.rect(x, y, 512, 64); g.clip();
    const schrift = ['600 {}px "Helvetica Neue", Arial, sans-serif', '700 {}px Georgia, "Times New Roman", serif', 'italic 600 {}px Georgia, serif', '800 {}px "Arial Black", Arial, sans-serif', '500 {}px "Trebuchet MS", Verdana, sans-serif', '700 {}px "Arial Narrow", Arial, sans-serif'][stil];
    let name = s.name.length > 34 ? s.name.slice(0, 33) + '…' : s.name; if (stil === 5 || stil === 3 && name.length < 14) name = name.toUpperCase(); let hoch = 44; g.font = schrift.replace('{}', hoch); let b = g.measureText(name).width; if (b > 488) { hoch *= 488 / b; g.font = schrift.replace('{}', hoch); b = g.measureText(name).width; }
    const nurSchrift = (z >>> 4) % 5 < 2, dunkel = ['#1d2226', '#7a1f22', '#1f3f63', '#24462f', '#3a2a20', '#1d2226', '#5a5f62'][(z >>> 8) % 7], [grund, text] = nurSchrift ? [null, (z >>> 12) % 3 ? dunkel : '#e9e6dc'] : (z >>> 12) % 2 ? [dunkel, '#f3f0e6'] : ['#efece2', dunkel];
    g.fillStyle = text; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(name, x + 256, y + 34); g.restore();
    const f = { i: s.i, nr: n, breit: Math.min(1, (b + 40) / 512), nurSchrift, grund: grund && farbe(grund.slice(1)) }; this.felder[n] = f; this.wo.set(s.i, n); this.bild.needsUpdate = true; return f;
  }
}

export class Anbauten {
  constructor(stoffe, weit = 130) {
    this.weit = weit; this.alt = new THREE.Vector3(1e9, 0, 0); const { bild, felder: Z, wand, meta, f } = listen, W = f.typ.length, M = meta.mass;
    const o = this.orte = { x: new Float32Array(W), y: new Float32Array(W), z: new Float32Array(W), a: new Float32Array(W), zeile: new Uint32Array(W) }; this.raster = new Map();
    for (const b of meta.bloecke) for (let i = b.von; i < b.von + b.flaechen; i++) {
      const w = wand[i]; if (w < 0) continue; const q = i * Z;
      o.x[w] = b.x + vz(bild[q]) / M; o.y[w] = b.y + vz(bild[q + 1]) / M; o.z[w] = meta.z0 - HOEHE0 + vz(bild[q + 2]) / M; o.a[w] = bild[q + 3] / 65536 * Math.PI * 2; o.zeile[w] = q;
      if (!f.rn[w] && !(f.merk[w] & 2)) continue;
      const k = Math.floor(o.x[w] / RASTER) * 4096 + Math.floor(o.y[w] / RASTER); (this.raster.get(k) || this.raster.set(k, []).get(k)).push(w);
    }
    this.schilder = new Schilder(listen.schilder, o); this.meta = f;
    const lage = (n) => { const i = stoffe.lagen.indexOf(n), l = stoffe.schichten[i]; return new THREE.Vector4(i - 32, l[0], l[1], l[2]); };
    const g = this.g = new THREE.InstancedBufferGeometry(), k = new THREE.BoxGeometry(2, 2, 2); g.setAttribute('position', k.attributes.position); g.setAttribute('normal', k.attributes.normal); g.setIndex(k.index);
    this.puffer = {}; for (const n of ['iOrt', 'iMass', 'iFarbe', 'iMehr']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(HOECHSTENS * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); this.puffer[n] = a.array; }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.instanceCount = 0;
    this.stoff = material(VERTEX, FRAGMENT, { alphaToCoverage: true, uniforms: { uWeit: { value: weit }, tSchild: { value: this.schilder.bild }, uStein: { value: lage('sandstein') }, uHolz: { value: lage('bretter') }, uZiegel: { value: lage('ziegel') } } });
    this.gruppe = new THREE.Mesh(g, this.stoff); this.gruppe.frustumCulled = false; this.gruppe.layers.set(2);
  }

  wirfSchatten(s) { s.dazu(this.gruppe, tiefenstoff(SCHATTEN, SCHATTENLOCH), [1]); }

  /** Einen Quader anhängen: w Wand, u/v/d Mitte (entlang, hoch, vor der Wand), b/h/t volle Maße */
  quader(w, u, v, d, b, h, t, c, art, saat = 0, neigung = 0, zusatz = 0) {
    const n = this.n; if (n >= HOECHSTENS) return; const o = this.orte, s = Math.sin(o.a[w]), k = Math.cos(o.a[w]), q = n * 4, p = this.puffer; this.n++;
    p.iOrt[q] = o.x[w] - s * u + k * d; p.iOrt[q + 1] = o.z[w] + v; p.iOrt[q + 2] = -(o.y[w] + k * u + s * d); p.iOrt[q + 3] = o.a[w];
    p.iMass[q] = b / 2; p.iMass[q + 1] = h / 2; p.iMass[q + 2] = t / 2; p.iMass[q + 3] = neigung;
    p.iFarbe[q] = c[0]; p.iFarbe[q + 1] = c[1]; p.iFarbe[q + 2] = c[2]; p.iFarbe[q + 3] = art;
    p.iMehr[q] = saat; p.iMehr[q + 1] = o.z[w]; p.iMehr[q + 2] = d; p.iMehr[q + 3] = zusatz;
  }

  schritt(k) {
    if (this.alt.distanceToSquared(k) < NEU * NEU) return; this.alt.copy(k); this.n = 0; const x = k.x, y = -k.z, R = this.weit + NEU, o = this.orte, nahe = new Set();
    for (const s of this.schilder.liste) if (Math.hypot(s.x - x, s.y - y) < R + 10) nahe.add(s.i);
    for (let i = Math.floor((x - R - 20) / RASTER); i <= Math.floor((x + R + 20) / RASTER); i++) for (let j = Math.floor((y - R - 20) / RASTER); j <= Math.floor((y + R + 20) / RASTER); j++) for (const w of this.raster.get(i * 4096 + j) || []) {
      const l = listen.bild[o.zeile[w] + 4] / 100, s = Math.sin(o.a[w]), c = Math.cos(o.a[w]), t = Math.max(0, Math.min(l, (x - o.x[w]) * -s + (y - o.y[w]) * c)), d = Math.hypot(o.x[w] - s * t - x, o.y[w] + c * t - y);
      if (d < R) this.wand(w, l, d, nahe);
    }
    this.g.instanceCount = this.n; for (const n in this.puffer) { const a = this.g.attributes[n]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
  }

  wand(w, B, d, nahe) {
    const { bild, erste, anfang, f } = listen, z = this.orte.zeile[w], HL = bild[z + 5] / 100, HR = bild[z + 6] / 100, HA = bild[z + 7] / 100, saat = bild[z + 11] & 255, ring = [bild[z + 16] & 255, bild[z + 16] >> 8, bild[z + 17] & 255].map((v) => (v / 255) ** 2), wandfarbe = [bild[z + 12] & 255, bild[z + 12] >> 8, bild[z + 13] & 255].map((v) => (v / 255) ** 2), alt = ring.some((v, i) => Math.abs(v - wandfarbe[i]) > .02);
    const bank = alt ? ring : saat % 5 < 2 ? [.60, .60, .58] : saat % 5 < 4 ? [.42, .42, .41] : [.70, .69, .66], ladenTeile = []; let tuer = null, tiefster = 99;
    for (let r = erste[w], e = r + f.rn[w]; r < e; r++) for (let k = anfang[r], kk = k + f.rz[r], y0 = f.ry[r] / 100; k < kk; k++) {
      const x = f.ex[k] / 100, b = f.eb[k] / 100, y = y0 + f.ey[k] / 100, h = f.eh[k] / 100, art = f.ea[k], m = f.ef[k], u = x + b / 2, zz = zufall(w * 64 + r, k);
      if (art === ART.FENSTER) { if (y > 1.9 && y < tiefster) tiefster = y; if ((m & BANK) && d < 95) this.quader(w, u, y - .03, .045, b + .1, .05, .15, bank, alt ? STEIN : METALL, (zz & 255) / 255); }
      else if (art === ART.BALKON) this.balkon(w, u, y, b, h, f.et[k], PAL[f.ec[k] & 15], wandfarbe, saat);
      else if (art === ART.LADEN) { ladenTeile.push([x, b, y, h]); if (m & MARKISE) this.markise(w, u, y + h, b, zz); }
      else if (art === ART.TUER) { tuer ||= [u, b, y, h]; this.tuer(w, u, b, y, h, m, zz, alt, bank, d); }
    }
    // Fallrohr an einer Ecke, nur an der Traufseite
    const traufe = Math.min(HL, HR); if ((f.merk[w] & 2) && HA - traufe < 1 && B > 4.5 && traufe > 2.4) { const c = [[.36, .37, .38], [.55, .55, .53], [.20, .105, .06], [.45, .46, .47]][saat % 4], u = saat & 1 ? .13 : B - .13; this.quader(w, u, traufe / 2 - .15, .09, .10, traufe - .25, .10, c, ROHR); this.quader(w, u, traufe - .2, .22, .10, .10, .34, c, METALL, 0, -.45); }
    const s = this.schilder.je.get(w); if (s) for (const q of s) this.schild(w, q, B, ladenTeile, tiefster, HL, nahe);
  }

  balkon(w, u, y, b, h, art, c, wand, saat) {
    const t = 1.45, hoch = Math.max(.95, Math.min(1.1, h)), platte = [.52, .51, .49], d = t / 2;
    this.quader(w, u, y - .09, d, b, .18, t, platte, PUTZ, saat / 255);
    if (art === 0) { for (const [x, dd, bb, tt] of [[u, t - .05, b, .1], [u - b / 2 + .05, d, .1, t], [u + b / 2 - .05, d, .1, t]]) this.quader(w, x, y + hoch / 2, dd, bb, hoch, tt, c, PUTZ, saat / 255); }
    else {
      const k = art === 1 ? STAEBE : PUTZ, ho = art === 1 ? hoch : hoch - .22, mitte = art === 1 ? hoch / 2 : hoch / 2 - .02, g = [.42, .43, .44], stil = art === 1 ? (saat % 10) / 10 : saat / 255;
      this.quader(w, u, y + mitte, t - .03, b, ho, .03, c, k, stil); this.quader(w, u - b / 2 + .015, y + mitte, d, .03, ho, t - .06, c, k, stil); this.quader(w, u + b / 2 - .015, y + mitte, d, .03, ho, t - .06, c, k, stil);
      if (art !== 1) { this.quader(w, u, y + hoch, t - .03, b, .045, .05, g, METALL); this.quader(w, u - b / 2 + .02, y + hoch, d, .045, .045, t, g, METALL); this.quader(w, u + b / 2 - .02, y + hoch, d, .045, .045, t, g, METALL); }
    }
  }

  tuer(w, u, b, y, h, m, z, alt, bank, d) {
    this.quader(w, u, y - .29, .26, b + .5, .62, .55, alt ? bank : [.40, .39, .375], STEIN, (z & 255) / 255);                  // Stufe
    if (m & VORDACH) {
      const v = y + h + .22, art = (z >>> 8) % 4, t = 1.05, br = b + .9;
      if (art === 0) { this.quader(w, u, v + .22, t / 2, br, .07, t + .1, [.30, .10, .055], ZIEGEL, 0, .42); for (const s of [-1, 1]) this.quader(w, u + s * (br / 2 - .12), v - .12, t * .42, .08, .08, t * .95, [.12, .07, .04], HOLZ, 0, -.75); }
      else if (art === 1) { this.quader(w, u, v + .1, t / 2, br, .025, t, [.55, .62, .62], GLAS, 0, .12); for (const s of [-1, 1]) this.quader(w, u + s * (br / 2 - .1), v + .06, t / 2, .035, .05, t, [.5, .51, .52], METALL, 0, .12); }
      else { this.quader(w, u, v, t / 2, br, .13, t, art === 2 ? [.62, .61, .58] : [.13, .14, .15], PUTZ, (z & 255) / 255); }
    }
    if (d < 60 && !alt) { const s = z & 1 ? 1 : -1; this.quader(w, u + s * (b / 2 + .28), y + 1.85, .07, .12, .22, .12, [.75, .72, .62], LAMPE); if ((z >>> 3) % 3 === 0) this.quader(w, u - s * (b / 2 + .42), y + 1.25, .06, .37, .34, .11, [[.55, .56, .57], [.60, .60, .58], [.08, .085, .09]][(z >>> 5) % 3], METALL); }
    else if (d < 60) this.quader(w, u + (z & 1 ? 1 : -1) * (b / 2 + .34), y + 2.1, .16, .16, .30, .18, [.05, .05, .055], METALL);
  }

  markise(w, u, v, b, z) {
    const c = [[.30, .03, .035], [.04, .10, .22], [.05, .16, .08], [.62, .60, .55], [.45, .16, .03], [.12, .12, .13]][z % 6], t = 1.35, k = .48, x = (z >>> 4) % 100 / 100, br = b + .24;
    this.quader(w, u, v + .22 - Math.sin(k) * t / 2, .06 + Math.cos(k) * t / 2, br, .02, t, c, STOFF, x, k); this.quader(w, u, v + .11 - Math.sin(k) * t, .06 + Math.cos(k) * t, br, .20, .012, c, STOFF, x); this.quader(w, u, v + .26, .07, br, .13, .14, [.55, .55, .54], METALL);
  }

  schild(w, q, B, laden, tiefster, HL, nahe) {
    if (!nahe.has(q.i)) return; const f = this.schilder.feld(q, nahe); if (!f) return;
    let oben = 0; for (const [x, b, y, h] of laden) if (q.u > x - 2.5 && q.u < x + b + 2.5) oben = Math.max(oben, y + h); const v0 = Math.max(oben, 2.4) + .14; let h = Math.min(.58, Math.max(.26, tiefster - v0 - .12), HL - v0 - .1); if (h < .24) return;
    let b = f.breit * 8 * h * .92; if (b > B - .4) { h *= (B - .4) / b; b = B - .4; } const u = Math.max(b / 2 + .2, Math.min(B - b / 2 - .2, q.u)), nr = f.nr;
    if (f.nurSchrift) this.quader(w, u, v0 + h / 2, .05, b, h, .02, [0, 0, 0], SCHRIFT, nr, 0, f.breit);
    else this.quader(w, u, v0 + h / 2, .07, b, h, .12, f.grund, SCHILD, nr, 0, f.breit);
    if (zufall(q.i, 5) % 3 === 0 && tiefster - v0 > .2) { this.quader(w, Math.min(B - .15, Math.max(.15, u + b / 2 + .25)), v0 + .35, .45, .06, .6, .75, f.grund || [.7, .69, .66], PUTZ); }   // Schild quer zur Wand
  }
}
