// Schatten von Autos, Figuren und Passanten. Sie werden für jeden Bodenpunkt ausgerechnet: Trifft der Weg zur Sonne auf etwas?
// Gezeichnet wird auf eine durchsichtige Fläche, die dicht über dem Boden liegt und ihn nur abdunkelt.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, SONNE } from './gemeinsam.js';

const HEBEN = /* glsl */`
vec4 gehoben(vec3 w){                             // Tiefe etwas zur Kamera ziehen, damit der Boden den Schatten nicht verdeckt
  vec4 p = projectionMatrix * viewMatrix * vec4(w, 1.), q = projectionMatrix * viewMatrix * vec4(w + normalize(cameraPosition - w) * .30, 1.);
  p.z = q.z / q.w * p.w; return p;
}`;
const DUNKEL = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, depthWrite: false };
const ENDE = /* glsl */`
void dunkel(float sonne, float himmel, vec3 welt){
  float frei = sonnig(welt, vec3(0., 1., 0.), 1. - smoothstep(.05, .45, lichtkarte(vec2(welt.x, -welt.z)).x));               // liegt der Boden hier schon im Schatten?
  float f = mix(1., .36, sonne * frei) * himmel;
  float d = distance(cameraPosition, welt); f = mix(f, 1., smoothstep(250., 600., d));
  bild = vec4(vec3(sqrt(f)), 1.);
}`;

const VERTEX_AUTO = /* glsl */`
in vec4 iMasse;                                   // halbe Breite, halbe Länge, Höhe, Fensterhöhe
out vec3 vWelt; out vec2 vP; flat out vec4 vMasse; flat out vec3 vSonne;
uniform vec3 uSonne;
${HEBEN}
void main(){
  mat4 M = instanceMatrix; vMasse = iMasse;
  vP = position.xz * (iMasse.xy + 2.3);
  vWelt = (M * vec4(vP.x, .03, vP.y, 1.)).xyz;
  vSonne = transpose(mat3(M)) * uSonne;
  gl_Position = gehoben(vWelt);
}`;
const FRAGMENT_AUTO = /* glsl */`
in vec3 vWelt; in vec2 vP; flat in vec4 vMasse; flat in vec3 vSonne;
${ENDE}
// Schatten eines Quaders (halbe Größe h, Mitte m) zwischen den Höhen a und b
float quader(vec2 p, vec2 m, vec2 h, float a, float b){
  vec2 k = vSonne.xz / vSonne.y; k = sign(k) * max(abs(k), 1e-3);
  vec2 u = (m - h - p) / k, o = (m + h - p) / k, lo = min(u, o), hi = max(u, o);
  return smoothstep(0., .14, min(min(hi.x, hi.y), b) - max(max(lo.x, lo.y), a));
}
void main(){
  float s = max(quader(vP, vec2(0.), vMasse.xy * vec2(.95, .98), .22, vMasse.w), quader(vP, vec2(0., -vMasse.y * .12), vec2(vMasse.x * .72, vMasse.y * .52), vMasse.w - .1, vMasse.z - .04));
  vec2 q = abs(vP) - vMasse.xy + .45; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .45;
  dunkel(s, mix(.24, 1., smoothstep(-.42, .50, d)), vWelt);
}`;

const TEILE = 12;
const VERTEX_FIGUR = /* glsl */`
uniform vec4 uFuss; uniform vec3 uHang;           // Fußpunkt und Größe der Fläche; Gefälle des Bodens in x und z
out vec3 vWelt;
${HEBEN}
void main(){
  vec2 p = position.xz * uFuss.w;
  vWelt = uFuss.xyz + vec3(p.x, .02 + dot(p, uHang.xz), p.y);
  gl_Position = gehoben(vWelt);
}`;
const FRAGMENT_FIGUR = /* glsl */`
in vec3 vWelt;
uniform vec4 uA[${TEILE}], uB[${TEILE}];          // Körperteile als Stäbe von A nach B mit Dicke A.w
${ENDE}
void main(){
  float s = 0., fuss = 1.;
  for (int i = 0; i < ${TEILE}; i++) {            // Abstand zwischen Sonnenstrahl und Stab
    vec3 u = uB[i].xyz - uA[i].xyz, w = uA[i].xyz - vWelt;
    float a = dot(u, u), b = dot(u, uSonne), d = dot(u, w), e = dot(uSonne, w), n = max(a - b * b, 1e-5);
    float t = clamp((b * e - d) / n, 0., 1.); vec3 p = w + u * t; float l = max(dot(p, uSonne), 0.);
    float r = length(p - uSonne * l) - uA[i].w;
    s = max(s, 1. - smoothstep(-.012, .018 + l * .012, r));
    if (i >= ${TEILE - 2}) fuss *= 1. - .55 * exp(-dot(p, p) * 26.);
  }
  dunkel(s, fuss, vWelt);
}`;

export class AutoSchatten {
  constructor(anzahl) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.masse = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iMasse', this.masse);
    this.netz = new THREE.InstancedMesh(g, material(VERTEX_AUTO, FRAGMENT_AUTO, DUNKEL), anzahl);
    this.netz.frustumCulled = false; this.netz.renderOrder = 1; this.netz.count = 0; this.netz.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
}

export class FigurSchatten {
  constructor(figur) {
    this.figur = figur;
    const nr = (n) => figur.namen.indexOf(n);
    this.staebe = [['Pelvis', 'Neck', .15], ['Head', 'Head', .11], ['L_UpperArm', 'L_Forearm', .055], ['R_UpperArm', 'R_Forearm', .055], ['L_Forearm', 'L_Hand', .045], ['R_Forearm', 'R_Hand', .045],
      ['L_Thigh', 'L_Calf', .085], ['R_Thigh', 'R_Calf', .085], ['L_Calf', 'L_Foot', .06], ['R_Calf', 'R_Foot', .06], ['L_Foot', 'L_Toe0', .045], ['R_Foot', 'R_Toe0', .045]].map(([a, b, r]) => [nr(a), nr(b), r]);
    this.a = this.staebe.map(() => new THREE.Vector4()); this.b = this.staebe.map(() => new THREE.Vector4());
    this.fuss = new THREE.Vector4(0, 0, 0, 2.6); this.hang = new THREE.Vector3();
    this.netz = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material(VERTEX_FIGUR, FRAGMENT_FIGUR, { ...DUNKEL, uniforms: { uA: { value: this.a }, uB: { value: this.b }, uFuss: { value: this.fuss }, uHang: { value: this.hang } } }));
    this.netz.frustumCulled = false; this.netz.renderOrder = 1; this.netz.layers.set(2);
  }

  schritt(boden) {                                // boden(x, z) = Höhe unter der Figur
    const p = FigurSchatten.p ||= new THREE.Vector3(), o = this.figur.uOrt.value, h = boden(o.x, o.z);
    this.staebe.forEach(([a, b, r], i) => {
      this.figur.knochenOrt(a, p); this.a[i].set(p.x, p.y, p.z, r);
      this.figur.knochenOrt(b, p); if (a === b) p.y += .13; this.b[i].set(p.x, p.y, p.z, r);
    });
    this.hang.set((boden(o.x + .8, o.z) - boden(o.x - .8, o.z)) / 1.6, 0, (boden(o.x, o.z + .8) - boden(o.x, o.z - .8)) / 1.6);
    const w = Math.min(3, (o.y - h) / SONNE.y);   // im Sprung wandert der Schatten weg von den Füßen
    this.fuss.set(o.x - SONNE.x * w, boden(o.x - SONNE.x * w, o.z - SONNE.z * w), o.z - SONNE.z * w, 2.6);
  }
}

// Schatten vieler Passanten auf einmal: je Mensch neun Punkte (Becken, Hals, Kopf, Hände, Knie, Füße), dazwischen Stäbe
const VERTEX_LEUTE = /* glsl */`
in vec4 iFuss, iHang, iA, iB, iC, iD, iE, iF, iG; // Mitte und Größe der Fläche; Gefälle; neun Punkte hintereinander
out vec3 vWelt; flat out vec4 vA, vB, vC, vD, vE, vF, vG;
${HEBEN}
void main(){
  vec2 p = position.xz * iFuss.w; vWelt = iFuss.xyz + vec3(p.x, .02 + dot(p, iHang.xy), p.y); gl_Position = gehoben(vWelt);
  vA = iA; vB = iB; vC = iC; vD = iD; vE = iE; vF = iF; vG = iG;
}`;
const FRAGMENT_LEUTE = /* glsl */`
in vec3 vWelt; flat in vec4 vA, vB, vC, vD, vE, vF, vG;
${ENDE}
float stab(vec3 a, vec3 b, float dick){
  vec3 u = b - a, w = a - vWelt; float q = dot(u, u), r = dot(u, uSonne), d = dot(u, w), e = dot(uSonne, w), n = max(q - r * r, 1e-5), t = clamp((r * e - d) / n, 0., 1.); vec3 p = w + u * t; float l = max(dot(p, uSonne), 0.);
  return 1. - smoothstep(-.015, .02 + l * .014, length(p - uSonne * l) - dick);
}
void main(){
  vec3 becken = vA.xyz, hals = vec3(vA.w, vB.xy), kopf = vec3(vB.zw, vC.x), lh = vC.yzw, rh = vD.xyz, lk = vec3(vD.w, vE.xy), rk = vec3(vE.zw, vF.x), lf = vF.yzw, rf = vG.xyz;
  float s = max(max(stab(becken, hals, .155), stab(kopf, kopf + vec3(0., .02, 0.), .115)), max(max(stab(hals, lh, .055), stab(hals, rh, .055)), max(max(stab(becken, lk, .085), stab(lk, lf, .06)), max(stab(becken, rk, .085), stab(rk, rf, .06)))));
  vec3 a = lf - vWelt, b = rf - vWelt, c = becken - vWelt; float fuss = (1. - .5 * exp(-dot(a, a) * 24.)) * (1. - .5 * exp(-dot(b, b) * 24.)) * (1. - .45 * exp(-dot(c, c) * 9.));
  dunkel(s, fuss, vWelt);
}`;
const PUNKTE = [1, 5, -1, 10, 14, 16, 20, 17, 21];

export class LeuteSchatten {
  constructor(anzahl) {
    const g = new THREE.InstancedBufferGeometry(), e = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); g.setAttribute('position', e.attributes.position); g.setIndex(e.index); this.max = anzahl;
    this.felder = ['iFuss', 'iHang', 'iA', 'iB', 'iC', 'iD', 'iE', 'iF', 'iG'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }); g.instanceCount = 0; this.g = g;
    this.netz = new THREE.Mesh(g, material(VERTEX_LEUTE, FRAGMENT_LEUTE, DUNKEL)); this.netz.frustumCulled = false; this.netz.renderOrder = 1; this.netz.layers.set(2);
  }
  zeichne(sicht, boden) {                         // sicht: [[Entfernung, Mensch]], die nächsten zuerst
    const n = Math.min(this.max, sicht.length), F = this.felder;
    for (let i = 0; i < n; i++) {
      const m = sicht[i][1], y = m.y, h = boden(m.x, m.z, y); F[0].setXYZW(i, m.x, h, m.z, 2.4); F[1].setXYZW(i, (boden(m.x + .8, m.z, y) - boden(m.x - .8, m.z, y)) / 1.6, (boden(m.x, m.z + .8, y) - boden(m.x, m.z - .8, y)) / 1.6, 0, 0); let o = 0;
      for (const k of PUNKTE) { const q = k < 0 ? [m.kx, m.ky, m.kz] : [m.P[k * 3], m.P[k * 3 + 1], m.P[k * 3 + 2]]; F[2 + (o >> 2)].array[i * 4 + (o & 3)] = m.x + q[0]; o++; F[2 + (o >> 2)].array[i * 4 + (o & 3)] = m.y + q[1]; o++; F[2 + (o >> 2)].array[i * 4 + (o & 3)] = m.z + q[2]; o++; }
    }
    this.g.instanceCount = n; this.netz.visible = n > 0; if (n) for (const a of F) a.needsUpdate = true;
  }
}
