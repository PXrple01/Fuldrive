// Rund 77.000 Bäume, alle dort, wo in Fulda wirklich einer steht. Weit weg ist jeder Baum ein gerechnetes "Kronenbild", nah dran besteht er aus vielen
// kleinen Blattbüscheln. Der Übergang ist weich gekörnt, darum sieht man kein Umspringen.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, werte, HOEHE0 } from './gemeinsam.js';
import { tiefenstoff } from './sonne.js';

const WEICH = 24, MAX_NAH = 520;
export const grenze = { value: 85 };               // bis zu dieser Entfernung (m) haben Bäume einzelne Blattbüschel

const KRONE = /* glsl */`
uniform float NAH;
const float WEICH = ${WEICH.toFixed(1)};
void krone(float h, float r, float nadel, out float unten, out float ry){
  unten = nadel > .5 ? h * .10 : clamp(h - 2.35 * r, .14 * h, .40 * h);
  ry = (h - unten) * .5;
}`;

// ---------- Ferne Bäume ----------
const VERTEX_FERN = /* glsl */`
in vec4 iOrt; in vec3 iMass; in vec3 iFarbe;
out vec2 vP; out vec3 vWelt;
flat out vec3 vFarbe, vRechts, vHoch, vVorn;
flat out vec4 vArt;
${KRONE}
void main(){
  float h = iMass.x, r = iMass.y, unten, ry;
  krone(h, r, iMass.z, unten, ry);
  vec3 c = iOrt.xyz + vec3(0., unten + ry, 0.);
  vec3 v = normalize(cameraPosition - c);
  vec3 rechts = normalize(cross(vec3(0., 1., 0.), abs(v.y) > .999 ? vec3(0., 0., 1.) : v));
  vec3 hoch = cross(v, rechts), w;
  float weit = distance(cameraPosition, c);
  if (position.z < .5) {
    float hp = sqrt(pow(ry * length(v.xz), 2.) + pow(r * v.y, 2.));
    w = c + rechts * position.x * r * 1.25 + hoch * position.y * hp * 1.25 + v * r * .4;
  } else {                                        // Stamm
    float dick = .05 + h * .013;
    w = iOrt.xyz + normalize(vec3(rechts.x, 0., rechts.z)) * position.x * dick + vec3(0., (position.y * .5 + .5) * (unten + ry * .7) - .2, 0.);
    if (weit > 700.) w = c;                       // so weit weg unsichtbar dünn
  }
  if (weit < NAH - WEICH) w = c;                  // ganz nah übernehmen die Blattbüschel
  vP = position.xy; vWelt = w; vFarbe = iFarbe * iFarbe; vRechts = rechts; vHoch = hoch; vVorn = v;
  vArt = vec4(iOrt.w, position.z, iMass.z, smoothstep(NAH - WEICH, NAH, weit));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;

const FRAGMENT_FERN = /* glsl */`
in vec2 vP; in vec3 vWelt;
flat in vec3 vFarbe, vRechts, vHoch, vVorn;
flat in vec4 vArt;
float koernung(){ return zufall(floor(gl_FragCoord.xy) + 17.3); }
void main(){
  if (vArt.w < 1. && koernung() > vArt.w) discard;
  vec3 k; float a = 1.;
  if (vArt.y > .5) {
    float s = clamp(.5 + .5 * dot(normalize(vRechts * vP.x + vVorn * .6), uSonne), 0., 1.);
    k = vec3(.095, .078, .062) * (.5 + 1.2 * s);
  } else {
    vec2 p = vP * 1.25;
    float saat = vArt.x;
    if (vArt.z > .5) p.x /= clamp(.98 - p.y * .62, .2, 1.6);     // Nadelbaum: unten breit, oben spitz
    float r = length(p);
    float n1 = texture(tRauschen, vP * .17 + saat).a, n2 = texture(tRauschen, vP * .29 + saat * 1.7).g, n3 = texture(tRauschen, vP * .63 + saat * 2.3).g;
    float rand = r + (n1 - .5) * .95 + (n2 - .5) * .42 + (n3 - .5) * .30;
    a = clamp((.98 - rand) / max(fwidth(rand), .015) + .5, 0., 1.);
    if (a < .02) discard;
    vec3 n = normalize(vRechts * p.x + vHoch * p.y + vVorn * sqrt(max(.04, 1. - min(r * r, 1.))) + (n2 - .5) * vec3(1.4, 1.8, 1.4));
    float s = pow(clamp(dot(n, uSonne) * .66 + .34, 0., 1.), 1.3) * sonnig(vWelt + uSonne * 6., uSonne, 1.);
    float tief = .62 + .38 * clamp(n.y * .6 + .55, 0., 1.);
    k = vFarbe * (vec3(1.52, 1.44, 1.06) * s + vec3(.27, .33, .38) * tief) * (.55 + .90 * n3) * (.75 + .5 * n1) * (1. - .30 * smoothstep(.55, 1.05, r));
  }
  bild = ausgabe(dunst(k, vWelt));
  bild.a = a;
}`;

// ---------- Nahe Bäume ----------
const VERTEX_NAH = /* glsl */`
in vec4 aKarte; in vec4 aSeite;
in vec4 iOrt; in vec3 iMass; in vec3 iFarbe;
uniform float uZeit;
out vec2 vP; out vec3 vWelt, vOrt;
flat out vec3 vFarbe, vN; flat out vec2 vArt;
${KRONE}
void main(){
  float h = iMass.x, r = iMass.y, unten, ry;
  krone(h, r, iMass.z, unten, ry);
  vec3 d = aKarte.xyz, nn = aSeite.xyz;
  float dreh = iOrt.w * 40.;
  mat2 D = mat2(cos(dreh), sin(dreh), -sin(dreh), cos(dreh));
  d.xz = D * d.xz; nn.xz = D * nn.xz;
  if (iMass.z > .5) d.xz *= clamp(.62 - d.y * .55, .08, 1.2);
  vec3 c = iOrt.xyz + vec3(0., unten + ry, 0.);
  vec3 o = c + d * vec3(r, ry, r) * .90;
  o += vec3(sin(uZeit * 1.1 + o.x * .35), 0., cos(uZeit * .9 + o.z * .35)) * .035 * (1. + d.y);   // leichter Wind
  vec3 v = normalize(cameraPosition - o);
  vec3 rechts = normalize(cross(vec3(0., 1., 0.), v)), hoch = cross(v, rechts);
  float g = aKarte.w * (iMass.z > .5 ? r * .8 : min(r, ry) * .55 + max(r, ry) * .45), t = aSeite.w + iOrt.w * 9.;
  vec2 q = mat2(cos(t), sin(t), -sin(t), cos(t)) * position.xy;
  float weit = distance(cameraPosition, c);
  vec3 w = o + (rechts * q.x + hoch * q.y) * g;
  vP = position.xy * .5 + .5; vWelt = w; vFarbe = iFarbe * iFarbe;
  // Licht nach der Lage in der ganzen Krone, nicht nach dem einzelnen Büschel: so sieht man keine Scheiben
  vOrt = (w - c) / vec3(r, ry, r);
  vN = nn;
  vArt = vec2(fract(iOrt.w * 7.31), 1. - smoothstep(NAH - WEICH, NAH, weit));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;

const FRAGMENT_NAH = /* glsl */`
in vec2 vP; in vec3 vWelt, vOrt;
flat in vec3 vFarbe, vN; flat in vec2 vArt;
uniform sampler2D tBlatt;
float koernung(){ return zufall(floor(gl_FragCoord.xy) + 17.3); }
void main(){
  float weit = distance(cameraPosition, vWelt), da = vArt.y * smoothstep(1.2, 3.6, weit);   // direkt vor der Kamera durchsichtig
  if (da < 1. && 1. - koernung() > da) discard;
  vec4 b = texture(tBlatt, vP);
  float a = clamp((b.a - .42) / max(fwidth(b.a), .001) + .5, 0., 1.);
  if (a < .05) discard;
  float tief = length(vOrt);                      // 0 = Mitte der Krone, 1 = außen
  float ballen = texture(tRauschen, vWelt.xz * .06 + vWelt.y * vec2(.043, .037) + vArt.x).a, fleck = texture(tRauschen, vWelt.xy * .11 + vWelt.zx * .07).g;
  vec3 n = normalize(vOrt / max(tief, .05) + vN * .32 + (vec3(b.r, ballen, fleck) - .45) * vec3(.9, .7, .9)), v = normalize(cameraPosition - vWelt);
  float offen = clamp(smoothstep(.15, 1.02, tief) * .85 + (ballen - .5) * .9 + .12, .10, 1.) * (.60 + .40 * smoothstep(-.95, .45, vOrt.y));
  float s = pow(clamp(dot(n, uSonne) * .66 + .34, 0., 1.), 1.35) * sonnig(vWelt + uSonne * 5., uSonne, 1.);
  float durch = pow(max(dot(-v, uSonne), 0.), 3.) * .7 * clamp(dot(n, uSonne) + .6, 0., 1.);     // Sonne scheint durch die Blätter
  vec3 k = vFarbe * .91 * (.18 + 1.25 * b.r * b.r + .25 * b.r) * (vec3(1.95, 1.82, 1.30) * (s * offen + durch * offen) + vec3(.30, .38, .44) * (.25 + .75 * offen));
  bild = ausgabe(dunst(k, vWelt));
  bild.a = a;
}`;

const VERTEX_STAMM = /* glsl */`
in vec4 iOrt; in vec3 iMass;
out vec3 vWelt, vN; out vec2 vP; flat out float vDa;
${KRONE}
void main(){
  float unten, ry; krone(iMass.x, iMass.y, iMass.z, unten, ry);
  float dick = (.05 + iMass.x * .013) * (1. + .55 * pow(1. - position.y, 6.)) * (1. - .45 * position.y);
  vec3 w = iOrt.xyz + vec3(position.x * dick, position.y * (unten + ry * 1.1) - .25, position.z * dick);
  vWelt = w; vN = vec3(position.x, 0., position.z); vP = vec2(atan(position.z, position.x) * .32, w.y * .22) + iOrt.w;
  vDa = 1. - smoothstep(NAH - WEICH, NAH, distance(cameraPosition, w));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;
const FRAGMENT_STAMM = /* glsl */`
in vec3 vWelt, vN; in vec2 vP; flat in float vDa;
float koernung(){ return zufall(floor(gl_FragCoord.xy) + 17.3); }
void main(){
  if (vDa < 1. && 1. - koernung() > vDa) discard;
  float r = texture(tRauschen, vP * vec2(1., .35)).g, s = max(dot(normalize(vN), uSonne), 0.) * sonnig(vWelt, uSonne, .4);
  vec3 k = vec3(.122, .102, .082) * (.45 + 1.1 * r) * (.42 + .75 * s);
  bild = ausgabe(dunst(k, vWelt));
}`;

// ---------- Schattenwurf: dieselben Bäume, von der Sonne aus gesehen ----------
const SCHATTEN_NAH = /* glsl */`
in vec4 aKarte; in vec4 aSeite; in vec4 iOrt; in vec3 iMass;
uniform vec3 uSonne; out vec2 vP;
${KRONE}
void main(){
  float h = iMass.x, r = iMass.y, unten, ry; krone(h, r, iMass.z, unten, ry);
  vec3 d = aKarte.xyz; float dreh = iOrt.w * 40.; d.xz = mat2(cos(dreh), sin(dreh), -sin(dreh), cos(dreh)) * d.xz;
  if (iMass.z > .5) d.xz *= clamp(.62 - d.y * .55, .08, 1.2);
  vec3 o = iOrt.xyz + vec3(0., unten + ry, 0.) + d * vec3(r, ry, r) * .90, rechts = normalize(cross(vec3(0., 1., 0.), uSonne)), hoch = cross(uSonne, rechts);
  float g = aKarte.w * (iMass.z > .5 ? r * .8 : min(r, ry) * .55 + max(r, ry) * .45), t = aSeite.w + iOrt.w * 9.; vec2 q = mat2(cos(t), sin(t), -sin(t), cos(t)) * position.xy;
  vP = position.xy * .5 + .5; gl_Position = projectionMatrix * viewMatrix * vec4(o + (rechts * q.x + hoch * q.y) * g, 1.);
}`;
const SCHATTEN_STAMM = /* glsl */`
in vec4 iOrt; in vec3 iMass;
${KRONE}
void main(){ float unten, ry; krone(iMass.x, iMass.y, iMass.z, unten, ry); float dick = (.05 + iMass.x * .013) * (1. - .45 * position.y); gl_Position = projectionMatrix * viewMatrix * vec4(iOrt.xyz + vec3(position.x * dick, position.y * (unten + ry * 1.1) - .25, position.z * dick), 1.); }`;
const SCHATTEN_FERN = /* glsl */`
in vec4 iOrt; in vec3 iMass; uniform vec3 uSonne; out vec2 vP; flat out vec2 vArt;
${KRONE}
void main(){
  float h = iMass.x, r = iMass.y, unten, ry; krone(h, r, iMass.z, unten, ry);
  vec3 c = iOrt.xyz + vec3(0., unten + ry, 0.), rechts = normalize(cross(vec3(0., 1., 0.), uSonne)), hoch = cross(uSonne, rechts); float hp = sqrt(pow(ry * length(uSonne.xz), 2.) + pow(r * uSonne.y, 2.));
  vP = position.xy * 1.2; vArt = vec2(iOrt.w, iMass.z); vec3 w = position.z < .5 ? c + rechts * position.x * r * 1.2 + hoch * position.y * hp * 1.2 : c; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;
const LOCH_NAH = 'precision highp float; in vec2 vP; uniform sampler2D tBlatt; out vec4 c; void main(){ if (texture(tBlatt, vP).a < .42) discard; c = vec4(1.); }';
const LOCH_FERN = `precision highp float; in vec2 vP; flat in vec2 vArt; uniform sampler2D tRauschen; out vec4 c;
void main(){ vec2 p = vP; if (vArt.y > .5) p.x /= clamp(.98 - p.y * .62, .2, 1.6); float r = length(p) + (texture(tRauschen, vP * .17 + vArt.x).a - .5) * .8 + (texture(tRauschen, vP * .4 + vArt.x * 1.7).g - .5) * .7; if (r > .95) discard; c = vec4(1.); }`;

function blattBild() {                            // Ein Büschel Blätter, beim Start gemalt
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  let saat = 11; const z = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
  const ANZAHL = 1900, zweige = Array.from({ length: 11 }, (_, i) => [i * .571 + z() * .5, .30 + .62 * z(), .13 + .11 * z()]);
  for (let i = 0; i < ANZAHL; i++) {              // Blätter sitzen an elf Zweigen, dazwischen bleiben Lücken
    const [zw, zl, zb] = zweige[Math.floor(z() * zweige.length)], t = Math.pow(z(), .75) * zl * N * .47, q = (z() + z() + z() - 1.5) * zb * N * (.45 + .8 * t / (N * .47));
    const x = N / 2 + Math.cos(zw) * t - Math.sin(zw) * q, y = N / 2 + Math.sin(zw) * t + Math.cos(zw) * q;
    if (Math.hypot(x - N / 2, y - N / 2) > N * .47) continue;
    const hell = Math.round(30 + 165 * (i / ANZAHL) * (.45 + .55 * z()) + 45 * z());
    g.save(); g.translate(x, y); g.rotate(z() * 6.283);
    g.fillStyle = `rgb(${hell},${hell},${hell})`;
    g.beginPath(); g.ellipse(0, 0, 7 + z() * 4, 3 + z() * 2, 0, 0, 6.283); g.fill(); g.restore();
  }
  const d = g.getImageData(0, 0, N, N);           // durchsichtige Pixel bekommen Blattgrau statt Schwarz
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) d.data[i] = d.data[i + 1] = d.data[i + 2] = 95;
  const t = new THREE.DataTexture(new Uint8Array(d.data.buffer), N, N);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export class Baeume {
  constructor(d) {
    const n = this.anzahl = d.x.length, { links, unten, block, ny } = d.meta;
    this.gruppe = new THREE.Group();
    this.ort = new Float32Array(n * 4); this.mass = new Float32Array(n * 3); this.farbe = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      this.ort.set([links + d.x[i] / 10, d.z[i] / 100 + 200 - HOEHE0, -(unten + d.y[i] / 10), (i * .61803) % 1], i * 4);
      this.mass.set([d.h[i] / 5, d.r[i] / 25, d.nadel[i]], i * 3);
      this.farbe.set([d.rot[i], d.gruen[i], d.blau[i]], i * 3);
    }
    // ferne Bäume, ein Paket je Block
    const viereck = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]);
    const mat = material(VERTEX_FERN, FRAGMENT_FERN, { uniforms: { NAH: grenze }, alphaToCoverage: true, side: THREE.DoubleSide });
    let start = 0;
    d.meta.proBlock.forEach((zahl, nr) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(viereck, 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
      g.setAttribute('iOrt', new THREE.InstancedBufferAttribute(this.ort.subarray(start * 4, (start + zahl) * 4), 4));
      g.setAttribute('iMass', new THREE.InstancedBufferAttribute(this.mass.subarray(start * 3, (start + zahl) * 3), 3));
      g.setAttribute('iFarbe', new THREE.InstancedBufferAttribute(this.farbe.subarray(start * 3, (start + zahl) * 3), 3, true));
      g.instanceCount = zahl;
      const mx = links + (Math.floor(nr / ny) + .5) * block, my = unten + (nr % ny + .5) * block;
      let tief = 1e9, hoch = -1e9;
      for (let i = start; i < start + zahl; i++) { tief = Math.min(tief, this.ort[i * 4 + 1]); hoch = Math.max(hoch, this.ort[i * 4 + 1] + this.mass[i * 3]); }
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(mx, (tief + hoch) / 2, -my), Math.hypot(block * .71 + 8, (hoch - tief) / 2));
      if (zahl) { const netz = new THREE.Mesh(g, mat); this.gruppe.add(netz); (this.ferne ||= []).push(netz); }
      start += zahl;
    });

    // nahe Bäume: ein gemeinsames Paket, das dem Spieler folgt
    // Die Krone besteht aus mehreren Ballen, jeder Ballen aus Blattbüscheln
    const ecken = [], karte = [], seite = [], index = [];
    let saat = 5; const z = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
    const ballen = [[0, .52, 0, .46]];
    for (let i = 0; i < 5; i++) ballen.push([Math.cos(i * 1.257 + .3) * .52, .10 + .16 * z(), Math.sin(i * 1.257 + .3) * .52, .42 + .08 * z()]);
    for (let i = 0; i < 4; i++) ballen.push([Math.cos(i * 1.571 + 1) * .46, -.42 - .10 * z(), Math.sin(i * 1.571 + 1) * .46, .38 + .06 * z()]);
    let k = 0;
    for (const [bx, by, bz, br] of ballen) {
      const JE = by > .4 ? 10 : 8;
      for (let i = 0; i < JE; i++, k++) {
        const y = 1 - 2 * (i + .5) / JE, w = i * 2.39996 + bx * 9, q = Math.sqrt(1 - y * y), n = [Math.cos(w) * q, y, Math.sin(w) * q];
        const gr = br * (.78 + .34 * z()), dr = z() * 6.283;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ecken.push(a, b, 0); karte.push(bx + n[0] * br * .78, by + n[1] * br * .78, bz + n[2] * br * .78, gr); seite.push(n[0], n[1], n[2], dr);
        }
        index.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
      }
    }
    const g = this.nah = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ecken, 3));
    g.setAttribute('aKarte', new THREE.Float32BufferAttribute(karte, 4));
    g.setAttribute('aSeite', new THREE.Float32BufferAttribute(seite, 4));
    g.setIndex(index);
    const ort = new THREE.InstancedBufferAttribute(new Float32Array(MAX_NAH * 4), 4), mass = new THREE.InstancedBufferAttribute(new Float32Array(MAX_NAH * 3), 3);
    const farbe = new THREE.InstancedBufferAttribute(new Uint8Array(MAX_NAH * 3), 3, true);
    for (const a of [ort, mass, farbe]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iOrt', ort); g.setAttribute('iMass', mass); g.setAttribute('iFarbe', farbe);
    const blaetter = new THREE.Mesh(g, material(VERTEX_NAH, FRAGMENT_NAH, { uniforms: { NAH: grenze, tBlatt: { value: this.blatt = blattBild() } }, alphaToCoverage: true, side: THREE.DoubleSide }));
    const rohr = new THREE.CylinderGeometry(1, 1, 1, 7, 3, true).translate(0, .5, 0);
    const s = this.stamm = new THREE.InstancedBufferGeometry();
    s.setAttribute('position', rohr.attributes.position); s.setIndex(rohr.index);
    s.setAttribute('iOrt', ort); s.setAttribute('iMass', mass);
    const staemme = new THREE.Mesh(s, material(VERTEX_STAMM, FRAGMENT_STAMM, { uniforms: { NAH: grenze } }));
    this.nahe = [blaetter, staemme];
    for (const m of [blaetter, staemme]) { m.frustumCulled = false; m.layers.set(2); this.gruppe.add(m); }
    this.puffer = { ort, mass, farbe };
    this.letzte = new THREE.Vector3(1e9, 0, 0);

    // Raster zum schnellen Finden der Bäume in der Nähe (auch für Zusammenstöße)
    this.zellen = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(this.ort[i * 4] / 25) * 4096 + Math.floor(this.ort[i * 4 + 2] / 25);
      let l = this.zellen.get(k); if (!l) this.zellen.set(k, l = []); l.push(i);
    }
  }

  /** Bäume beim Schattenwurf anmelden (siehe sonne.js) */
  wirfSchatten(s) {
    const u = { NAH: grenze, uSonne: werte.uSonne }; s.dazu(this.nahe[0], tiefenstoff(SCHATTEN_NAH, LOCH_NAH, { uniforms: { ...u, tBlatt: { value: this.blatt } } }), [1]); s.dazu(this.nahe[1], tiefenstoff(SCHATTEN_STAMM, undefined, { uniforms: u }), [1]);
    const fern = tiefenstoff(SCHATTEN_FERN, LOCH_FERN, { uniforms: { ...u, tRauschen: werte.tRauschen } }); for (const n of this.ferne) s.dazu(n, fern, [2]);
  }

  inDerNaehe(x, z, umkreis, tu) {
    const a = Math.floor((x - umkreis) / 25), b = Math.floor((x + umkreis) / 25), c = Math.floor((z - umkreis) / 25), d = Math.floor((z + umkreis) / 25);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const l = this.zellen.get(i * 4096 + j); if (l) for (const k of l) tu(k); }
  }

  schritt(kamera) {
    if (this.letzte.distanceToSquared(kamera) < 9) return;
    this.letzte.copy(kamera);
    const liste = [];
    this.inDerNaehe(kamera.x, kamera.z, grenze.value + 6, (i) => {
      const e = Math.hypot(this.ort[i * 4] - kamera.x, this.ort[i * 4 + 1] + 6 - kamera.y, this.ort[i * 4 + 2] - kamera.z);
      if (e < grenze.value + 6) liste.push([e, i]);
    });
    liste.sort((a, b) => a[0] - b[0]);
    const n = Math.min(liste.length, MAX_NAH), { ort, mass, farbe } = this.puffer;
    for (let k = 0; k < n; k++) {
      const i = liste[k][1];
      for (let q = 0; q < 4; q++) ort.array[k * 4 + q] = this.ort[i * 4 + q];
      for (let q = 0; q < 3; q++) { mass.array[k * 3 + q] = this.mass[i * 3 + q]; farbe.array[k * 3 + q] = this.farbe[i * 3 + q]; }
    }
    ort.needsUpdate = mass.needsUpdate = farbe.needsUpdate = true;
    this.nah.instanceCount = this.stamm.instanceCount = n;
  }
}
