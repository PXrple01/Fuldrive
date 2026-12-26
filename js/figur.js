// Die Spielfigur: Netz und Bewegungen stammen aus der freien Sammlung "Microsoft Rocketbox" (MIT-Lizenz), siehe pipeline/figur_packen.py.
// Aus Einzelbildern der Bewegungen (stehen, gehen, laufen, rennen) wird je nach Tempo weich gemischt.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';

const VERTEX = /* glsl */`
in vec4 aKnochen, aGewicht;
uniform highp sampler2D tKnochen;                 // je Knochen eine Zeile mit drei Pixeln = Matrix 3 × 4
uniform vec4 uOrt;                                // Fußpunkt x, y, z und Blickrichtung
out vec3 vWelt, vN; out vec2 vUV;
void main(){
  mat3x4 M = mat3x4(0.);
  for (int i = 0; i < 4; i++) { int k = int(aKnochen[i] + .5); M += aGewicht[i] * mat3x4(texelFetch(tKnochen, ivec2(0, k), 0), texelFetch(tKnochen, ivec2(1, k), 0), texelFetch(tKnochen, ivec2(2, k), 0)); }
  vec3 p = vec4(position * 3.2767, 1.) * M, n = vec4(normal, 0.) * M;
  float c = cos(uOrt.w), s = sin(uOrt.w);
  mat3 D = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
  vWelt = D * p + uOrt.xyz; vN = D * n; vUV = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWelt, 1.);
}`;

const FRAGMENT = /* glsl */`
in vec3 vWelt, vN; in vec2 vUV;
uniform sampler2D tFigur; uniform vec4 uOrt;
void main(){
  vec4 b = texture(tFigur, vUV);
  float weit = distance(cameraPosition, vWelt);
  if (weit < 1.1 && zufall(floor(gl_FragCoord.xy)) > smoothstep(.35, 1.1, weit)) discard;       // direkt vor der Kamera durchsichtig
  float a = clamp((b.a - .5) / max(fwidth(b.a), .001) + .5, 0., 1.);
  if (a < .05) discard;
  vec3 n = normalize(vN), v = normalize(cameraPosition - vWelt), k = b.rgb * b.rgb;
  if (!gl_FrontFacing) n = -n;
  vec2 lk = lichtkarte(vec2(vWelt.x, -vWelt.z));
  float ueber = vWelt.y - uOrt.y, sonne = sonnig(vWelt, uSonne, smoothstep(-.5, .5, ueber - lk.x + .3));
  float s = max(dot(n, uSonne), 0.) * sonne, haut = smoothstep(.02, .12, k.r - k.g) * step(k.b, k.g);
  float weich = max(dot(n, uSonne) * .75 + .25, 0.) * sonne;                                    // Haut lässt Licht weich auslaufen
  vec3 licht = SONNENLICHT * mix(s, mix(s, weich, .6), haut) + (HIMMELSLICHT * (.62 + .38 * n.y) * 1.25 + vec3(.17, .16, .135) * (.55 - .45 * n.y) * (.6 + .4 * sonne)) * mix(.55, 1., lk.y);
  float rand = pow(1. - max(dot(n, v), 0.), 4.);
  vec3 c = k * licht + himmelsfarbe(reflect(-v, n)) * rand * .10 * lk.y;
  bild = ausgabe(dunst(c, vWelt)); bild.a = a;
}`;

const STUFEN = ['stehen', 'gehen', 'laufen', 'rennen'];
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

export class Figur {
  constructor(d, bild) {
    const { eltern, namen, clips } = d.meta, n = this.n = eltern.length;
    this.eltern = eltern; this.namen = namen; this.d = d;
    this.clips = Object.fromEntries(clips.map((c) => [c.name, c]));
    this.ruhe = []; this.inv = [];
    for (let i = 0; i < n; i++) {
      this.ruhe.push(new THREE.Vector3().fromArray(d.ruhe, i * 7));
      this.inv.push(new THREE.Matrix4().fromArray(d.inv, i * 16));
    }
    this.lage = Array.from({ length: n }, () => new THREE.Quaternion()); this.becken = new THREE.Vector3();
    this.welt = Array.from({ length: n }, () => new THREE.Matrix4());                             // Knochen im Raum der Figur
    this.puffer = new Float32Array(n * 12);
    this.tKnochen = new THREE.DataTexture(this.puffer, 3, n, THREE.RGBAFormat, THREE.FloatType);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3, true)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2, true));
    g.setAttribute('aKnochen', new THREE.BufferAttribute(d.knr, 4)); g.setAttribute('aGewicht', new THREE.BufferAttribute(d.gew, 4, true));
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    this.uOrt = { value: new THREE.Vector4() };
    this.netz = new THREE.Mesh(g, material(VERTEX, FRAGMENT, { uniforms: { tKnochen: { value: this.tKnochen }, tFigur: { value: bild }, uOrt: this.uOrt }, side: THREE.DoubleSide, alphaToCoverage: true }));
    this.netz.frustumCulled = false; this.netz.renderOrder = 2; this.netz.layers.set(2);
    // Wann steht in jeder Bewegung der linke Fuß am weitesten vorn? Danach werden die Schritte aufeinander abgestimmt
    const li = namen.indexOf('L_Foot'), re = namen.indexOf('R_Foot');
    for (const name of STUFEN.slice(1)) {
      const c = this.clips[name]; let beste = -9;
      for (let i = 0; i < c.bilder - 1; i++) {
        this.mische([[name, i / (c.bilder - 1), 1]], 0); this.rechne();
        const s = this.welt[li].elements[14] - this.welt[re].elements[14];
        if (s > beste) { beste = s; c.versatz = i / (c.bilder - 1); }
      }
    }
    this.takt = 0; this.ruhezeit = 0; this.luft = 0; this.schritte = 0;
  }

  // Lage aller Knochen aus mehreren Bewegungen mischen: liste = [[name, Stelle 0 bis 1, Gewicht]]
  mische(liste) {
    const { quat, ort } = this.d, n = this.n; let summe = 0;
    for (const [name, stelle, gewicht] of liste) {
      if (gewicht < .001) continue;
      summe += gewicht; const t = gewicht / summe, c = this.clips[name];
      const f = c.bilder > 1 ? (((stelle % 1) + 1) % 1) * (c.bilder - 1) : 0, i = Math.floor(f), s = f - i, a = c.start + i, b = c.bilder > 1 ? a + 1 : a;
      for (let k = 0; k < n; k++) {
        qa.fromArray(quat, (a * n + k) * 4); qb.fromArray(quat, (b * n + k) * 4);
        if (qa.dot(qb) < 0) qb.set(-qb.x, -qb.y, -qb.z, -qb.w);
        qa.set(qa.x + (qb.x - qa.x) * s, qa.y + (qb.y - qa.y) * s, qa.z + (qb.z - qa.z) * s, qa.w + (qb.w - qa.w) * s).normalize();
        if (t >= .999) this.lage[k].copy(qa);
        else { const l = this.lage[k]; if (l.dot(qa) < 0) qa.set(-qa.x, -qa.y, -qa.z, -qa.w); l.set(l.x + (qa.x - l.x) * t, l.y + (qa.y - l.y) * t, l.z + (qa.z - l.z) * t, l.w + (qa.w - l.w) * t).normalize(); }
      }
      const o = [0, 1, 2].map((q) => ort[a * 3 + q] * (1 - s) + ort[b * 3 + q] * s);
      if (t >= .999) this.becken.fromArray(o); else this.becken.set(...this.becken.toArray().map((v, q) => v + (o[q] - v) * t));
    }
  }

  rechne() {                                      // von der Hüfte bis zu den Fingerspitzen: jeder Knochen hängt am vorigen
    const eins = Figur.eins ||= new THREE.Vector3(1, 1, 1), m = Figur.m ||= new THREE.Matrix4();
    for (let k = 0; k < this.n; k++) {
      const w = this.welt[k], e = this.eltern[k];
      w.compose(e < 0 ? this.becken : this.ruhe[k], this.lage[k], eins);
      if (e >= 0) w.premultiply(this.welt[e]);
      const q = m.multiplyMatrices(w, this.inv[k]).elements, p = this.puffer, o = k * 12;
      p[o] = q[0]; p[o + 1] = q[4]; p[o + 2] = q[8]; p[o + 3] = q[12]; p[o + 4] = q[1]; p[o + 5] = q[5]; p[o + 6] = q[9]; p[o + 7] = q[13]; p[o + 8] = q[2]; p[o + 9] = q[6]; p[o + 10] = q[10]; p[o + 11] = q[14];
    }
    this.tKnochen.needsUpdate = true;
  }

  // tempo in m/s, luft = springt oder fällt gerade. Zurück: true, wenn gerade ein Fuß aufsetzt
  bewege(dt, tempo, inLuft) {
    const T = { gehen: 1.02, laufen: 2.88, rennen: 5.84 }, g = { stehen: 0, gehen: 0, laufen: 0, rennen: 0 };
    if (tempo < T.gehen) { g.gehen = Math.min(1, tempo / .7); g.stehen = 1 - g.gehen; }
    else if (tempo < T.laufen) { g.laufen = (tempo - T.gehen) / (T.laufen - T.gehen); g.gehen = 1 - g.laufen; }
    else { g.rennen = Math.min(1, (tempo - T.laufen) / (T.rennen - T.laufen)); g.laufen = 1 - g.rennen; }
    // Schrittweite passt zum Tempo, damit die Füße nicht rutschen
    const c = this.clips, geh = g.gehen + g.laufen + g.rennen;
    const weite = geh > .01 ? (g.gehen * c.gehen.weg + g.laufen * c.laufen.weg + g.rennen * c.rennen.weg) / geh : 1, alt = this.takt;
    this.luft += ((inLuft ? 1 : 0) - this.luft) * Math.min(1, dt * 12);
    this.takt += tempo / weite * dt * (1 - this.luft * .85); this.ruhezeit += dt / c.stehen.dauer;
    const liste = [['stehen', this.ruhezeit, g.stehen], ...STUFEN.slice(1).map((s) => [s, this.takt + c[s].versatz, g[s]])];
    if (this.luft > .01) liste.push(['rennen', c.rennen.versatz + .04, this.luft * 1.6]);
    this.mische(liste); this.rechne();
    return !inLuft && geh > .5 && Math.floor(alt * 2 + .5) !== Math.floor(this.takt * 2 + .5);
  }

  setze(x, y, z, kurs) { this.uOrt.value.set(x, y, z, kurs); }

  // Ort eines Knochens in der Welt (für den Schatten)
  knochenOrt(k, ziel) {
    const o = this.uOrt.value, e = this.welt[k].elements, c = Math.cos(o.w), s = Math.sin(o.w);
    return ziel.set(e[12] * c + e[14] * s + o.x, e[13] + o.y, -e[12] * s + e[14] * c + o.z);
  }
}
