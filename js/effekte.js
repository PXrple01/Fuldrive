// Rauch, Feuer, Funken, Staub, Glassplitter und Wasser: viele kleine Bildchen, die sich immer zur Kamera drehen.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';

const VERTEX = /* glsl */`
in vec4 iOrt, iFarbe, iArt, iZug;                 // Ort und Größe; Farbe und Deckkraft; Drehung, Sorte, Alter 0…1, Zufall; Bewegung (für Funken)
out vec2 vUV; out vec4 vFarbe; flat out vec3 vArt; out vec3 vWelt;
void main(){
  vec4 p = viewMatrix * vec4(iOrt.xyz, 1.); vec2 q = position.xy; vUV = q;
  if (iZug.w > 0.) { vec2 r = (viewMatrix * vec4(iZug.xyz, 0.)).xy; float l = length(r); r = l > 1e-4 ? r / l : vec2(0., 1.); q = r * q.y * (iOrt.w + l * iZug.w) + vec2(-r.y, r.x) * q.x * iOrt.w; }
  else { float c = cos(iArt.x), s = sin(iArt.x); q = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * iOrt.w; }
  p.xy += q; if (iArt.y < 1.5) p.z += min(iOrt.w * .5, 1.); vFarbe = iFarbe; vArt = iArt.yzw; vWelt = iOrt.xyz; gl_Position = projectionMatrix * p;
}`;
const FRAGMENT = /* glsl */`
in vec2 vUV; in vec4 vFarbe; flat in vec3 vArt; in vec3 vWelt;
void main(){
  float d = length(vUV), a = 0., dazu = 0.; vec3 k = vFarbe.rgb * vFarbe.rgb;
  if (vArt.x < 1.5) {                             // 0 Rauch und Staub, 1 Feuer
    vec2 u = vUV * .23 + vArt.z * vec2(7.31, 3.77); float n = texture(tRauschen, u + vArt.y * .06).r * .62 + texture(tRauschen, u * 2.7 - vArt.y * .1).r * .38, f = 1. - d + (n - .5) * 1.25;
    if (vArt.x < .5) { a = smoothstep(.02, .62, f) * vFarbe.a; k *= SONNENLICHT * (.42 + .30 * n + .22 * max(0., dot(vec3(vUV, .4), vec3(-.3, .8, .3)))) + HIMMELSLICHT * .8; }
    else { float h = smoothstep(.0, .75, f - vArt.y * .45); k = mix(vec3(.9, .10, .01), vec3(1.6, .75, .16), smoothstep(.15, .7, h)); k = mix(k, vec3(2., 1.6, .9), smoothstep(.7, 1., h)); a = h * vFarbe.a; dazu = .75; }
  } else if (vArt.x < 2.5) { a = smoothstep(1., .1, abs(vUV.x)) * smoothstep(1., .5, abs(vUV.y)) * vFarbe.a; k *= 1.6; dazu = .9; }        // Funken
  else if (vArt.x < 3.5) { a = step(abs(vUV.x) + abs(vUV.y) * (.6 + vArt.z * .8), .9) * vFarbe.a; k *= .7 + 1.6 * step(.82, fract(vArt.z * 7. + vArt.y * 9.)); }        // Splitter
  else { a = smoothstep(1., .55, d) * vFarbe.a; k = mix(k, himmelsfarbe(vec3(0., 1., 0.)), .4); }                                         // Tropfen
  if (a < .004) discard; bild = ausgabe(dunst(k, vWelt)); bild = vec4(bild.rgb * a, a * (1. - dazu));
}`;
const RAUCH = 0, FEUER = 1, FUNKE = 2, SPLITTER = 3, TROPFEN = 4, MAX = 900;
const z = (a = 1, b = 0) => b + Math.random() * (a - b);

export class Effekte {
  constructor(boden) {
    this.boden = boden; this.liste = []; const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const n of ['iOrt', 'iFarbe', 'iArt', 'iZug']) g.setAttribute(n, this[n] = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.netz = new THREE.Mesh(g, material(VERTEX, FRAGMENT, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }));
    this.netz.frustumCulled = false; this.netz.renderOrder = 20; this.netz.visible = false; g.instanceCount = 0;
  }
  neu(art, x, y, q, o) { if (this.liste.length >= MAX) { if (art === RAUCH) return; this.liste.shift(); } this.liste.push({ art, x, y, z: q, vx: 0, vy: 0, vz: 0, alt: 0, leben: 1, g0: .2, g1: .6, r: .5, g: .5, b: .5, a: .6, dreh: z(6.28), drall: z(1, -1), zug: 0, fall: 0, brems: .8, saat: Math.random(), ...o }); }

  rauch(x, y, q, { dunkel = 0, zahl = 1, vx = 0, vz = 0, gross = 1, hoch = 1.4 } = {}) { for (let i = 0; i < zahl; i++) { const h = (1 - dunkel) * .72 + .10 + z(.08); this.neu(RAUCH, x + z(.3, -.3), y + z(.15), q + z(.3, -.3), { vx: vx * .5 + z(.4, -.4), vy: hoch * z(1.3, .7), vz: vz * .5 + z(.4, -.4), leben: z(3.4, 1.8), g0: .22 * gross, g1: z(1.8, 1.0) * gross, r: h, g: h, b: h * 1.02, a: .30 + dunkel * .42, brems: .5 }); } }
  feuer(x, y, q, gross = 1, vx = 0, vz = 0) { this.neu(FEUER, x + z(.5, -.5) * gross, y, q + z(.5, -.5) * gross, { vx: vx * .7 + z(.5, -.5), vy: z(2.4, 1.2), vz: vz * .7 + z(.5, -.5), leben: z(.75, .35), g0: .42 * gross, g1: .16 * gross, a: .95 }); }
  funken(x, y, q, zahl, vx = 0, vz = 0, wucht = 4) { for (let i = 0; i < zahl; i++) { const w = z(6.28), s = z(wucht, wucht * .2); this.neu(FUNKE, x, y, q, { vx: vx + Math.cos(w) * s, vy: z(wucht * .8, .3), vz: vz + Math.sin(w) * s, leben: z(.65, .18), g0: .016, g1: .008, r: 1, g: z(.86, .6), b: .3, a: 1, zug: .022, fall: 9.8, brems: .5 }); } }
  splitter(x, y, q, zahl, vx = 0, vz = 0) { for (let i = 0; i < zahl; i++) { const w = z(6.28), s = z(3.2, .4); this.neu(SPLITTER, x + z(.3, -.3), y + z(.2, -.2), q + z(.3, -.3), { vx: vx * .7 + Math.cos(w) * s, vy: z(2.6, .2), vz: vz * .7 + Math.sin(w) * s, leben: z(2.6, 1.2), g0: z(.034, .014), g1: .014, r: .82, g: .90, b: .92, a: .85, fall: 9.8, drall: z(14, -14), brems: .3, liegt: true }); } }
  staub(x, y, q, zahl = 3, gross = 1, ton = [.62, .56, .46]) { for (let i = 0; i < zahl; i++) this.neu(RAUCH, x + z(.4, -.4), y + .1, q + z(.4, -.4), { vx: z(.8, -.8), vy: z(.7, .1), vz: z(.8, -.8), leben: z(1.5, .6), g0: .18 * gross, g1: z(1.1, .6) * gross, r: ton[0], g: ton[1], b: ton[2], a: .30, brems: 1.4 }); }
  wasser(x, y, q, zahl = 8, wucht = 3) { for (let i = 0; i < zahl; i++) { const w = z(6.28), s = z(wucht * .5); this.neu(TROPFEN, x, y, q, { vx: Math.cos(w) * s, vy: z(wucht, wucht * .3), vz: Math.sin(w) * s, leben: z(.8, .4), g0: .05, g1: .02, r: .8, g: .88, b: .92, a: .7, fall: 9.8 }); } }
  knall(x, y, q) {
    for (let i = 0; i < 46; i++) { const w = z(6.28), h = z(1.3, -.1), s = z(9, 2); this.neu(FEUER, x + z(.8, -.8), y + z(1), q + z(.8, -.8), { vx: Math.cos(w) * Math.cos(h) * s, vy: Math.sin(h) * s + 2, vz: Math.sin(w) * Math.cos(h) * s, leben: z(.95, .4), g0: z(1.4, .7), g1: z(2.6, 1.2), a: 1, brems: 2.6 }); }
    for (let i = 0; i < 16; i++) this.neu(FEUER, x + z(1.2, -1.2), y + z(2.2, .2), q + z(1.2, -1.2), { vx: z(2, -2), vy: z(4, 1), vz: z(2, -2), leben: z(.8, .45), g0: z(2.0, 1.2), g1: z(3.4, 2.2), a: 1, brems: 2 });
    for (let i = 0; i < 40; i++) { const w = z(6.28), s = z(5, .6), h = z(.22, .08); this.neu(RAUCH, x + z(1, -1), y + z(1.6), q + z(1, -1), { vx: Math.cos(w) * s, vy: z(5.5, 1.5), vz: Math.sin(w) * s, leben: z(6.5, 3), g0: z(1.1, .6), g1: z(4.6, 2.4), r: h, g: h, b: h, a: .72, brems: 1.1, alt: -z(.075, .035) }); }
    this.funken(x, y + .6, q, 60, 0, 0, 13); this.splitter(x, y + .8, q, 40);
  }

  schritt(dt) {
    const l = this.liste; for (let i = l.length - 1; i >= 0; i--) {
      const p = l[i]; if ((p.alt += dt / p.leben) >= 1) { l[i] = l[l.length - 1]; l.pop(); continue; }
      const f = Math.exp(-p.brems * dt); p.vx *= f; p.vz *= f; p.vy = p.vy * (p.fall ? 1 : f) - p.fall * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.dreh += p.drall * dt;
      if (p.fall && p.vy < 0) { p.b0 ??= this.boden(p.x, p.z, p.y + .5); if (p.y < p.b0 + .02) { p.y = p.b0 + .02; if (p.liegt) { p.vx *= .3; p.vz *= .3; p.vy = 0; p.fall = 0; p.drall = 0; } else { p.vy *= -.35; p.vx *= .6; p.vz *= .6; } } }
    }
    const n = l.length; this.netz.visible = n > 0; this.g.instanceCount = n; if (!n) return;
    for (let i = 0; i < n; i++) { const p = l[i], a = Math.max(0, p.alt), w = p.alt < 0 ? 0 : p.art === RAUCH ? Math.min(1, a * 7) * (1 - a) * (1 - a * .3) : p.art === FEUER ? Math.min(1, a * 9) * (1 - a * a) : p.art === SPLITTER ? Math.min(1, (1 - a) * 4) : 1 - a * a; this.iOrt.setXYZW(i, p.x, p.y, p.z, p.g0 + (p.g1 - p.g0) * Math.sqrt(a)); this.iFarbe.setXYZW(i, p.r, p.g, p.b, p.a * w); this.iArt.setXYZW(i, p.dreh, p.art, a, p.saat); this.iZug.setXYZW(i, p.vx, p.vy, p.vz, p.zug); }
    this.iOrt.needsUpdate = this.iFarbe.needsUpdate = this.iArt.needsUpdate = this.iZug.needsUpdate = true;
  }
}
