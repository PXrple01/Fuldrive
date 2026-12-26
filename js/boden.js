// Der Boden. In der Nähe besteht er aus echten Flächen mit scharfen Materialien und Bordsteinkanten (gebaut in bodenarbeiter.js),
// in der Ferne aus dem Geländenetz mit einer gemalten Karte derselben Flächen.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, werte, HOEHE0, KARTE } from './gemeinsam.js';
import { GLSL_MARKIERUNG } from './markierung.js';

export const NAH_REICHT = 200;                    // bis hier reicht die Nah-Runde (siehe welt.js)

const WASSER = /* glsl */`
vec3 wasserfarbe(vec3 grund, vec2 m, vec3 welt){
  vec2 w1 = texture(tRauschen, m * .06 + uZeit * vec2(.010, .006)).ga - .5, w2 = texture(tRauschen, m * .17 - uZeit * vec2(.012, -.009)).ag - .5, w3 = texture(tRauschen, m * .61 + uZeit * vec2(.03, -.02)).ga - .5;
  vec3 n = normalize(vec3((w1.x + w2.x) * .22 + w3.x * .10, 1., (w1.y + w2.y) * .22 + w3.y * .10));
  vec3 v = normalize(welt - cameraPosition), r = reflect(v, n); r.y = abs(r.y);
  float f = .03 + .97 * pow(1. - max(dot(-v, n), 0.), 5.);
  vec3 spiegel = mix(vec3(.055, .075, .045), himmelsfarbe(r), smoothstep(.10, .42, r.y));      // flach am Ufer spiegeln sich Bäume, oben der Himmel
  return mix(grund * .5 + vec3(.010, .020, .014), spiegel, clamp(f, 0., .75)) + SONNENLICHT * pow(max(dot(r, uSonne), 0.), 400.) * .8;
}`;

// ---------- Ferne: Geländenetz mit gemalter Karte ----------
const VERTEX = /* glsl */`
in vec3 richtung;
out vec3 vWelt, vN;
out float vTiefe;
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWelt = w.xyz; vN = richtung; gl_Position = projectionMatrix * viewMatrix * w; vTiefe = gl_Position.w; }`;

const FRAGMENT = /* glsl */`
in vec3 vWelt, vN;
in float vTiefe;
uniform sampler2D tNahDa;
void main(){
  vec2 m = vec2(vWelt.x, -vWelt.z);
  if (vTiefe < ${NAH_REICHT}. && texelFetch(tNahDa, ivec2(floor((m - ECKE) / 100.)), 0).r > .5) discard;      // hier liegt schon der genaue Boden
  vec3 c = bodenkarte(m);
  float breit = max(fwidth(m.x), fwidth(m.y)), nah = 1. - smoothstep(.05, .5, breit);
  c *= 1. + (texture(tRauschen, m * .083 + .37).a - .5) * .16 * (1. - .5 * nah) + (texture(tRauschen, m * .9).r - .5) * .3 * nah;
  vec2 lk = lichtkarte(m);
  vec3 N = normalize(vN);
  float s = max(dot(N, uSonne), 0.) * sonnig(vWelt, N, smoothstep(1.4, .2, lk.x));
  c *= SONNENLICHT * s + HIMMELSLICHT * (.48 + .52 * lk.y) * 1.3;
  if (texture(tArt, kartenUV(m)).b > .5) c = wasserfarbe(c, m, vWelt);
  bild = ausgabe(dunst(c, vWelt));
}`;

const FRAGMENT_WEIT = /* glsl */`
in vec3 vWelt;
void main(){
  vec2 m = vec2(vWelt.x, -vWelt.z);
  vec3 c = texture(tWeit, vec2(m.x, -m.y) / 24000. + .5).rgb; c *= c;
  c *= 1. + (texture(tRauschen, m * .004).a - .5) * .25;
  bild = ausgabe(dunst(c, vWelt));
}`;

// ---------- Nähe: echte Flächen mit Material ----------
const VERTEX_NAH = /* glsl */`
in vec3 normale;
in vec4 info, farbe;
flat out int vMat;
flat out vec2 vDreh;
flat out float vModus, vTief;
out vec3 vFarbe, vWelt, vN;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.); vWelt = w.xyz; vN = normale; vMat = int(info.x + .5); vModus = info.z; vTief = info.w; vFarbe = farbe.rgb;
  float a = info.y * 3. * 0.017453293; vDreh = vec2(cos(a), sin(a));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT_NAH = /* glsl */`
flat in int vMat;
flat in vec2 vDreh;
flat in float vModus, vTief;
in vec3 vFarbe, vWelt, vN;
uniform vec4 uStoff[64];                          // je Bodenmaterial: Schicht, Größe, Relief, Glanz
void main(){
  vec4 s = uStoff[vMat];
  vec2 m = vec2(vWelt.x, -vWelt.z), q; vec3 N = normalize(vN);
  bool wand = abs(N.y) < .5;                      // senkrechte Seite eines Bordsteins
  if (wand) q = vec2(dot(m, vec2(N.z, N.x)), vWelt.y); else q = vec2(dot(m, vDreh), dot(m, vec2(-vDreh.y, vDreh.x)));
  bool lose = s.x >= 0. && uStoff[vMat].w < .065; // Rasen, Kies, Erde: ohne feste Fugen, darf gemischt werden
  vec2 uv = q / s.y, gx = dFdx(uv), gy = dFdy(uv);
  float schicht = s.x, weit = distance(vWelt, cameraPosition);
  vec4 gr = texture(tRauschen, m * .021 + .37), mi = texture(tRauschen, m * .13 + .11);
  vec3 t = textureGrad(tStoff, vec3(uv, schicht), gx, gy).rgb, r = textureGrad(tRelief, vec3(uv, schicht), gx, gy).rgb;
  bool asphalt = schicht < 3.5;
  if (lose || asphalt) {                          // zweite, verdrehte Lage gegen sichtbare Wiederholung
    mat2 d = mat2(.788, .616, -.616, .788) * 1.13; vec2 u2 = d * uv + .43; float w = smoothstep(.38, .62, texture(tRauschen, m * .047 + .7).a);
    t = mix(t, textureGrad(tStoff, vec3(u2, schicht), d * gx, d * gy).rgb, w); r = mix(r, textureGrad(tRelief, vec3(u2, schicht), d * gx, d * gy).rgb, w);
  }
  t /= .35;                                       // zurück zu "Vielfaches des Mittelwerts"
  // Farbton: eigener Wert oder aus dem sehr weichen Farbfeld
  vec3 f = vFarbe;
  if (vModus > .5) f = texture(tFarben, vec3(kartenUV(m), vModus - 1.)).rgb;
  f *= f;
  // große, weiche Unterschiede: Flicken, ausgeblichene Stellen, Laufwege
  float fleck = (gr.a - .5) * .22 + (mi.g - .5) * .12;
  if (vModus > .5 && vModus < 1.5) { f *= 1. + (gr.g - .5) * .5 + (mi.a - .5) * .35; f = mix(f, f * vec3(1.12, 1.02, .78), smoothstep(.45, .8, mi.a) * .5); }
  vec3 c = f * t * (1. + fleck); float glanz = s.w, glatt = 1.;
  if (!wand && (vMat > 0 && vMat < 17 || vMat == RINNENR)) {      // Farbe auf der Straße: abgefahren, in den Poren des Asphalts fehlt sie
    vec3 g = gemalt(m, false);
    if (g.x > 0.) { float ab = texture(tRauschen, m * .53 + .2).g * .55 + mi.a * .5 + gr.g * .35, d = g.x * smoothstep(.98, .42, ab) * mix(1., smoothstep(.45, .95, t.g), .55 * smoothstep(50., 8., weit)); c = mix(c, vec3(.62, .62, .59) * (.93 + .1 * t.g), d); glanz = mix(glanz, .10, d); glatt = 1. - .6 * d; }
    if (g.y > 0.) { c = mix(c, vec3(.105, .098, .092) * (.25 + 1.5 * g.z) * (.8 + .4 * mi.g), g.y); glanz = mix(glanz, .5 * g.z, g.y); glatt = 1. - .9 * g.y; }
  }
  vec2 lk = lichtkarte(m);
  float ao = mix(1., r.z, .75 * smoothstep(60., 15., weit));
  vec3 rn = r * 2. - 1.; float staerke = s.z * smoothstep(110., 20., weit) * glatt;
  vec3 n = N;
  if (wand) n = normalize(N + (vec3(N.z, 0., -N.x) * rn.x + vec3(0., 1., 0.) * rn.y) * staerke * .6);
  else { vec2 h = vDreh * rn.x + vec2(-vDreh.y, vDreh.x) * rn.y; n = normalize(N + vec3(h.x, 0., -h.y) * staerke); }
  float sch = sonnig(vWelt, N, smoothstep(1.4, .2, lk.x));
  float so = max(dot(n, uSonne), 0.) * sch;
  vec3 v = normalize(cameraPosition - vWelt), hv = normalize(v + uSonne);
  float fr = .04 + .96 * pow(1. - max(dot(v, n), 0.), 5.);
  vec3 l = SONNENLICHT * so + HIMMELSLICHT * 1.3 * (.48 + .52 * lk.y) * ao * (.6 + .4 * n.y);
  if (wand) l += SONNENLICHT * .10 * sch;
  c *= l;
  c += (SONNENLICHT * so * pow(max(dot(n, hv), 0.), 38.) * .9 + himmelsfarbe(reflect(-v, n)) * fr * .45 * lk.y) * glanz * ao;
  if (vMat == ${'WASSERNR'}) c = wasserfarbe(f * .5, m, vWelt);
  bild = ausgabe(dunst(c, vWelt));
}`;

const FELD = 16;                                  // Kantenlänge der Suchfelder für die Höhenabfrage in Metern

export class Boden {
  constructor(gelaende, umland) {
    this.gruppe = new THREE.Group(); this.nah = new Map(); this.fertig = 0;
    const { meta, x, y, z, idx } = gelaende;
    for (const k of ['links', 'unten', 'breit', 'hoch']) if (meta[k] !== KARTE[k]) throw new Error('Kartengröße passt nicht zu den Daten: ' + k);
    const da = this.da = new Uint8Array(KARTE.breit / 100 * KARTE.hoch / 100), td = this.daTextur = new THREE.DataTexture(da, KARTE.breit / 100, KARTE.hoch / 100, THREE.RedFormat); td.minFilter = td.magFilter = THREE.NearestFilter; td.unpackAlignment = 1; td.needsUpdate = true;
    const px = new Float32Array(x.length), py = new Float32Array(x.length), pz = new Float32Array(x.length), ecken = new Uint32Array(idx.length);
    const mat = material(VERTEX, WASSER + FRAGMENT, { uniforms: { tNahDa: { value: td } } });
    let p = 0, q = 0, ax = 0, ay = 0, az = 0, ai = 0;
    meta.bloecke.forEach((b, nr) => {
      const mx = (Math.floor(nr / meta.ny) + .5) * meta.block + meta.links, my = (nr % meta.ny + .5) * meta.block + meta.unten;
      const pos = new Float32Array(b.punkte * 3), index = new Uint16Array(b.indizes), p0 = p;
      for (let i = 0; i < b.punkte; i++, p++) {
        ax = (ax + x[p]) << 16 >> 16; ay = (ay + y[p]) << 16 >> 16; az = (az + z[p]) << 16 >> 16;
        px[p] = ax; py[p] = ay; pz[p] = az / 100 + meta.z0 - HOEHE0; pos[i * 3] = ax + meta.links - mx; pos[i * 3 + 1] = az / 100 + meta.z0 - HOEHE0; pos[i * 3 + 2] = -(ay + meta.unten - my);
      }
      for (let i = 0; i < b.indizes; i++) { ai = (ai + idx[q++]) << 16 >> 16; index[i] = ai; ecken[q - 1] = p0 + ai; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
      g.computeVertexNormals(); g.setAttribute('richtung', g.getAttribute('normal')); g.deleteAttribute('normal'); g.computeBoundingSphere();
      const netz = new THREE.Mesh(g, mat);
      netz.position.set(mx, 0, -my); netz.updateMatrixWorld(); netz.matrixAutoUpdate = false;
      this.gruppe.add(netz);
    });
    this.einsortieren(px, py, pz, ecken);

    const u = umland, k = u.x.length, pos = new Float32Array(k * 3);
    for (let i = 0; i < k; i++) {
      pos[i * 3] = u.x[i] * u.meta.schritt - u.meta.halb;
      pos[i * 3 + 1] = u.z[i] * u.meta.zfaktor - HOEHE0;
      pos[i * 3 + 2] = -(u.y[i] * u.meta.schritt - u.meta.halb);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(u.idx.slice(), 1));
    const netz = new THREE.Mesh(g, material(VERTEX.replace('in vec3 richtung;', '').replace('vN = richtung;', 'vN = vec3(0., 1., 0.);'), FRAGMENT_WEIT));
    netz.frustumCulled = false;
    netz.layers.set(1);                           // nur in der Fern-Runde zeichnen
    this.gruppe.add(netz);
  }

  // Genauen Boden einschalten; stoffe = Inhalt von material.json, bloecke = Namen der vorhandenen Dateien
  genau(stoffe, bloecke, umkreis = 205, markierung = null) {
    this.umkreis = umkreis; this.stoffe = stoffe; this.vorhanden = new Set(bloecke);
    const uStoff = Array.from({ length: 64 }, (_, i) => { const b = stoffe.boden[i], s = b && stoffe.schichten[b[0]]; return new THREE.Vector4(b ? b[0] : 0, s ? s[0] : 1, s ? s[1] : 0, s ? s[2] : 0); });
    this.matNah = material(VERTEX_NAH, WASSER + GLSL_MARKIERUNG + FRAGMENT_NAH.replace('WASSERNR', String(stoffe.namen.indexOf('wasser'))).replace('RINNENR', String(stoffe.namen.indexOf('rinne'))), { uniforms: { uStoff: { value: uStoff }, ...markierung } });
    this.arten = stoffe.boden.map((b) => b[1]);
    this.arbeiter = Array.from({ length: Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
      const a = new Worker(new URL('./bodenarbeiter.js', import.meta.url), { type: 'module' });
      a.postMessage({ tu: 'start', bord: stoffe.namen.indexOf('bord'), boden: stoffe.boden }); a.offen = 0;
      a.onmessage = (e) => { a.offen--; this.angekommen(e.data); }; a.onerror = (e) => console.warn('Bodenarbeiter', e.message); return a;
    });
  }

  // Jede Runde: fehlende Kacheln rund um die Kamera bestellen, weit entfernte wegwerfen
  schritt(x, y) {
    if (!this.arbeiter) return;
    const u = this.umkreis, S = KARTE.breit / 100, Z = KARTE.hoch / 100, cx = (x - KARTE.links) / 100, cy = (y - KARTE.unten) / 100, w = [];
    for (let j = Math.max(0, Math.floor(cy - u / 100)); j <= Math.min(Z - 1, Math.floor(cy + u / 100)); j++) for (let i = Math.max(0, Math.floor(cx - u / 100)); i <= Math.min(S - 1, Math.floor(cx + u / 100)); i++) {
      const dx = Math.max(i - cx, 0, cx - i - 1) * 100, dy = Math.max(j - cy, 0, cy - j - 1) * 100, d = Math.hypot(dx, dy); if (d < u) w.push([d, i, j]);
    }
    w.sort((a, b) => a[0] - b[0]); this.fehlend = 0;
    for (const [d, i, j] of w) {
      const s = j * S + i; let k = this.nah.get(s); if (k) { k.d = d; if (!k.netz) this.fehlend++; continue; }
      const bi = i >> 2, bj = j >> 2; if (!this.vorhanden.has(`b_${bi}_${bj}`)) continue;
      const a = this.arbeiter[(bi * 3 + bj) % this.arbeiter.length]; this.fehlend++; if (a.offen >= 3) continue;      // derselbe Block geht immer an denselben Arbeiter
      this.nah.set(s, k = { i, j, d, netz: null }); a.offen++; a.postMessage({ tu: 'kachel', schluessel: s, i: bi, j: bj, nr: (j & 3) * 4 + (i & 3), url: new URL(`../daten/boden/b_${bi}_${bj}.bin`, import.meta.url).href });
    }
    for (const [s, k] of this.nah) if (k.netz) {
      const dx = Math.max(k.i - cx, 0, cx - k.i - 1) * 100, dy = Math.max(k.j - cy, 0, cy - k.j - 1) * 100;
      if (Math.hypot(dx, dy) > u + 130) { this.gruppe.remove(k.netz); k.netz.geometry.dispose(); this.nah.delete(s); this.da[s] = 0; this.daTextur.needsUpdate = true; }
    }
  }

  angekommen(d) {
    const k = this.nah.get(d.schluessel); if (!k) return;
    if (d.fehler) { console.warn('Boden', d.fehler); setTimeout(() => { if (!k.netz) this.nah.delete(d.schluessel); }, 4000); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.ort, 3)); g.setAttribute('normale', new THREE.BufferAttribute(d.nor, 4, true)); g.setAttribute('info', new THREE.BufferAttribute(d.info, 4)); g.setAttribute('farbe', new THREE.BufferAttribute(d.farbe, 4, true));
    g.setIndex(new THREE.BufferAttribute(d.index, 1)); g.computeBoundingSphere();
    const n = k.netz = new THREE.Mesh(g, this.matNah); n.position.set(k.i * 100 + KARTE.links, 0, -(k.j * 100 + KARTE.unten)); n.updateMatrixWorld(); n.matrixAutoUpdate = false; n.layers.set(2);
    k.ort = d.ort; k.index = d.index; k.start = d.start; k.info = d.info; k.letztes = 0; this.gruppe.add(n);
    this.da[d.schluessel] = 255; this.daTextur.needsUpdate = true; this.fertig++; this.msKachel = d.ms;
  }

  // Dreiecke in Felder einsortieren, damit hoehe(x, y) schnell das richtige findet. So stehen Räder und Füße genau auf dem sichtbaren Boden.
  einsortieren(px, py, pz, ecken) {
    const S = this.spalten = Math.ceil(KARTE.breit / FELD), Z = this.zeilen = Math.ceil(KARTE.hoch / FELD), n = ecken.length / 3, start = new Uint32Array(S * Z + 1);
    const felder = (i, tu) => {
      const a = ecken[i * 3], b = ecken[i * 3 + 1], c = ecken[i * 3 + 2], ax = px[a], ay = py[a], bx = px[b], by = py[b], cx = px[c], cy = py[c];
      if (Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) < 1e-3) return;            // senkrechte Schürze am Kartenrand
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) / FELD)), x1 = Math.min(S - 1, Math.floor(Math.max(ax, bx, cx) / FELD)), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) / FELD)), y1 = Math.min(Z - 1, Math.floor(Math.max(ay, by, cy) / FELD));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tu(y * S + x);
    };
    for (let i = 0; i < n; i++) felder(i, (f) => start[f + 1]++);
    for (let f = 0; f < S * Z; f++) start[f + 1] += start[f];
    const ende = start.slice(), liste = new Uint32Array(start[S * Z]);
    for (let i = 0; i < n; i++) felder(i, (f) => { liste[ende[f]++] = i; });
    Object.assign(this, { px, py, pz, ecken, start, liste, letztes: 0 });
  }

  // Höhe im Dreieck i an der Stelle x, y oder NaN, wenn der Punkt nicht darin liegt
  imDreieck(i, x, y) {
    const { px, py, pz, ecken } = this, a = ecken[i * 3], b = ecken[i * 3 + 1], c = ecken[i * 3 + 2], ax = px[a], ay = py[a], ux = px[b] - ax, uy = py[b] - ay, vx = px[c] - ax, vy = py[c] - ay, d = ux * vy - vx * uy;
    const s = ((x - ax) * vy - vx * (y - ay)) / d, t = (ux * (y - ay) - (x - ax) * uy) / d;
    return s >= -1e-5 && t >= -1e-5 && s + t <= 1.00001 ? pz[a] + s * (pz[b] - pz[a]) + t * (pz[c] - pz[a]) : NaN;
  }

  // Genaues Dreieck unter einem Punkt suchen. Zurück: Höhe oder NaN; this.mat = Material dort
  genauHoehe(ost, nord) {
    const x = ost - KARTE.links, y = nord - KARTE.unten, i = Math.floor(x / 100), j = Math.floor(y / 100), k = this.nah.get(j * KARTE.breit / 100 + i); if (!k || !k.netz) return NaN;
    const px = x - i * 100, pz = -(y - j * 100), O = k.ort, I = k.index;
    const probe = (t) => {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = O[a], az = O[a + 2], ux = O[b] - ax, uz = O[b + 2] - az, vx = O[c] - ax, vz = O[c + 2] - az, d = ux * vz - vx * uz; if (Math.abs(d) < 1e-7) return NaN;
      const s = ((px - ax) * vz - vx * (pz - az)) / d, r = (ux * (pz - az) - (px - ax) * uz) / d;
      if (s < -1e-4 || r < -1e-4 || s + r > 1.0001) return NaN;
      this.mat = k.info[I[t] * 4]; return O[a + 1] + s * (O[b + 1] - O[a + 1]) + r * (O[c + 1] - O[a + 1]);
    };
    let h = probe(k.letztes); if (h === h) return h;
    const z = Math.min(24, Math.floor(-pz / 4)) * 25 + Math.min(24, Math.floor(px / 4));
    for (let t = k.start[z]; t < k.start[z + 1]; t += 3) { h = probe(t); if (h === h) { k.letztes = t; return h; } }
    return NaN;
  }

  hoehe(ost, nord) {
    const g = this.genauHoehe(ost, nord); if (g === g) return g;
    this.mat = -1; return this.grobHoehe(ost, nord);
  }

  grobHoehe(ost, nord) {
    const x = Math.min(Math.max(ost - KARTE.links, 0), KARTE.breit - .001), y = Math.min(Math.max(nord - KARTE.unten, 0), KARTE.hoch - .001);
    let h = this.imDreieck(this.letztes, x, y); if (h === h) return h;       // meistens fragt man gleich nebenan noch einmal
    const f = Math.floor(y / FELD) * this.spalten + Math.floor(x / FELD);
    for (let k = this.start[f]; k < this.start[f + 1]; k++) { h = this.imDreieck(this.liste[k], x, y); if (h === h) { this.letztes = this.liste[k]; return h; } }
    return this.pz[this.ecken[this.letztes * 3]];
  }
}
