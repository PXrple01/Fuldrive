// Gelände, Umland und das scharfe Luftbild, das in Kacheln rund um den Spieler nachgeladen wird.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, werte, HOEHE0, KARTE } from './gemeinsam.js';

const VERTEX = /* glsl */`
out vec3 vWelt;
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWelt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const FRAGMENT = /* glsl */`
in vec3 vWelt;
void main(){
  vec2 m = vec2(vWelt.x, -vWelt.z);
  float weit = distance(vWelt, cameraPosition);
  vec3 c = luftbild(m);
  // Aus der Nähe reicht ein Luftbild nicht: Asphalt, Pflaster und Gras bekommen feine Struktur
  vec2 mw = fwidth(m);
  float breit = max(mw.x, mw.y);
  float nah = 1. - smoothstep(.02, .30, breit);
  vec3 art = texture(tArt, kartenUV(m)).rgb;      // rot = Pflaster, grün = Bewuchs, blau = Wasser
  vec4 fein = texture(tRauschen, m * .9), grob = texture(tRauschen, m * .083 + .37), mittel = texture(tRauschen, m * .31 + .11);
  if (nah > 0.) {
    float asphalt = (fein.r - .5) * .55 + (mittel.r - .5) * .35;
    float gras = (fein.g - .5) * .95 + (mittel.g - .5) * .75;
    float stein = (texture(tRauschen, m * .5).b - .5) * .85 + (mittel.r - .5) * .3;
    float d = mix(mix(asphalt, stein, art.r), gras, art.g);
    c *= 1. + d * nah + (grob.a - .5) * .18 * nah;
  }
  if (art.b > .35) {                              // Wasser spiegelt den Himmel
    vec2 w1 = texture(tRauschen, m * .06 + uZeit * vec2(.010, .006)).ga - .5, w2 = texture(tRauschen, m * .17 - uZeit * vec2(.012, -.009)).ag - .5;
    vec3 n = normalize(vec3((w1.x + w2.x) * .22, 1., (w1.y + w2.y) * .22));
    vec3 v = normalize(vWelt - cameraPosition), r = reflect(v, n); r.y = abs(r.y);
    float f = .03 + .97 * pow(1. - max(dot(-v, n), 0.), 5.);
    vec3 spiegel = mix(vec3(.055, .075, .045), himmelsfarbe(r), smoothstep(.10, .42, r.y));      // flach am Ufer spiegeln sich Bäume, oben der Himmel
    vec3 wasser = mix(c * .60 + vec3(.008, .016, .012), spiegel, clamp(f, 0., .72));
    c = mix(c, wasser, smoothstep(.35, .75, art.b));
  }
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

const FELD = 16;                                  // Kantenlänge der Suchfelder für die Höhenabfrage in Metern

export class Boden {
  constructor(gelaende, umland) {
    this.gruppe = new THREE.Group();
    const { meta, x, y, z, idx } = gelaende;
    for (const k of ['links', 'unten', 'breit', 'hoch']) if (meta[k] !== KARTE[k]) throw new Error('Kartengröße passt nicht zu den Daten: ' + k);
    const px = new Float32Array(x.length), py = new Float32Array(x.length), pz = new Float32Array(x.length), ecken = new Uint32Array(idx.length);
    const mat = material(VERTEX, FRAGMENT);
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
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      g.computeBoundingSphere();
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
    const netz = new THREE.Mesh(g, material(VERTEX, FRAGMENT_WEIT));
    netz.frustumCulled = false;
    netz.layers.set(1);                           // nur in der Fern-Runde zeichnen
    this.gruppe.add(netz);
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

  hoehe(ost, nord) {
    const x = Math.min(Math.max(ost - KARTE.links, 0), KARTE.breit - .001), y = Math.min(Math.max(nord - KARTE.unten, 0), KARTE.hoch - .001);
    let h = this.imDreieck(this.letztes, x, y); if (h === h) return h;       // meistens fragt man gleich nebenan noch einmal
    const f = Math.floor(y / FELD) * this.spalten + Math.floor(x / FELD);
    for (let k = this.start[f]; k < this.start[f + 1]; k++) { h = this.imDreieck(this.liste[k], x, y); if (h === h) { this.letztes = this.liste[k]; return h; } }
    return this.pz[this.ecken[this.letztes * 3]];
  }
}

// ---------- Scharfe Kacheln ----------
// Zwei Sorten: "fein" (200 m, 20 cm pro Pixel, nur in wichtigen Gebieten) und "mittel" (400 m, 40 cm pro Pixel, überall).
// Nur die nächsten liegen im Speicher der Grafikkarte. Je vier Kacheln stecken zusammen in einer Datei.
const SORTEN = {
  fein: { m: KARTE.fein, spalten: KARTE.breit / KARTE.fein, zeilen: KARTE.hoch / KARTE.fein, zeile0: 0, faktor: 1 },
  mittel: { m: KARTE.grob, spalten: KARTE.breit / KARTE.grob, zeilen: KARTE.hoch / KARTE.grob, zeile0: KARTE.hoch / KARTE.fein, faktor: .5 },
};
const MAX_PAKETE = 40;                            // so viele Dateien bleiben (klein gepackt) im Arbeitsspeicher

export class Kacheln {
  // vorhanden: Liste der Paketnamen wie "fein_7_6"; umkreis: Reichweite der feinen Kacheln in Metern
  constructor(renderer, vorhanden, plaetze, umkreis) {
    const gl = this.gl = renderer.getContext();
    this.renderer = renderer; this.plaetze = plaetze; this.umkreis = umkreis;
    this.belegt = new Array(plaetze).fill(null); this.kacheln = []; this.unterwegs = 0; this.pakete = new Map();
    const da = new Set(vorhanden);
    for (const [art, s] of Object.entries(SORTEN)) for (let i = 0; i < s.spalten; i++) for (let j = 0; j < s.zeilen; j++) {
      const paket = `${art}_${i >> 1}_${j >> 1}`;
      if (da.has(paket)) this.kacheln.push({ s, i, j, paket, nr: (j & 1) * 2 + (i & 1), x: KARTE.links + i * s.m, y: KARTE.unten + j * s.m, platz: -1, blende: 0, laedt: false, leer: false, rang: 0 });
    }
    const N = this.N = 1024, S = this.stufen = 11, ext = gl.getExtension('EXT_texture_filter_anisotropic');
    const t = this.feld = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, S, gl.RGBA8, N, N, plaetze);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (ext) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    this.zwischen = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.zwischen);
    gl.texStorage2D(gl.TEXTURE_2D, S, gl.RGBA8, N, N);
    this.rahmen = gl.createFramebuffer();
    renderer.resetState();
    const huelle = new THREE.DataArrayTexture(null, N, N, plaetze);   // three.js kennt so unsere eigene Textur
    const eig = renderer.properties.get(huelle);
    eig.__webglTexture = t; eig.__webglInit = true; eig.__version = huelle.version;
    werte.tKacheln.value = huelle;
    this.breite = SORTEN.fein.spalten;
    const zeilen = SORTEN.fein.zeilen + SORTEN.mittel.zeilen;
    this.nummern = new Uint8Array(this.breite * zeilen * 4);
    const nr = this.nrTextur = new THREE.DataTexture(this.nummern, this.breite, zeilen);
    nr.minFilter = nr.magFilter = THREE.NearestFilter; nr.needsUpdate = true;
    werte.tKachelnr.value = nr;
  }

  // Jede Runde: Welche Kacheln sind am wichtigsten? Fehlende laden, neue weich einblenden.
  schritt(kamera, blick, dt) {
    let geaendert = false;
    const wunsch = [];
    for (const k of this.kacheln) {
      const m = k.s.m, dx = Math.max(k.x - kamera.x, 0, kamera.x - k.x - m), dy = Math.max(k.y - kamera.y, 0, kamera.y - k.y - m);
      const vorne = (k.x + m / 2 - kamera.x) * blick.x + (k.y + m / 2 - kamera.y) * blick.y;
      k.rang = (Math.hypot(dx, dy, kamera.h * .8) + (vorne < 0 ? 90 : 0)) * k.s.faktor;     // mittlere Kacheln reichen doppelt so weit
      if (k.platz >= 0 && k.blende < 1) { k.blende = Math.min(1, k.blende + dt * 1.6); geaendert = true; }
      if (k.rang < this.umkreis && !k.leer) wunsch.push(k);
    }
    wunsch.sort((a, b) => a.rang - b.rang);
    if (wunsch.length > this.plaetze) wunsch.length = this.plaetze;
    this.fehlend = 0;
    for (const k of wunsch) if (k.platz < 0) {
      this.fehlend++;
      if (!k.laedt && this.unterwegs < 4 && !(k.pause > performance.now())) this.lade(k);
    }
    if (geaendert) this.nummernSchreiben();
  }

  nummernSchreiben() {
    this.nummern.fill(0);
    for (const k of this.kacheln) if (k.platz >= 0) {
      const p = ((k.j + k.s.zeile0) * this.breite + k.i) * 4;
      this.nummern[p] = k.platz; this.nummern[p + 1] = Math.round(k.blende * k.blende * (3 - 2 * k.blende) * 255);
    }
    this.nrTextur.needsUpdate = true;
  }

  // Eine Datei mit vier Kacheln holen (oder aus dem Arbeitsspeicher nehmen)
  paket(name) {
    let p = this.pakete.get(name);
    if (p) this.pakete.delete(name);              // wieder ans Ende stellen: zuletzt benutzt
    else {
      p = fetch(`daten/boden/${name}.bin`).then((a) => { if (!a.ok) throw new Error(a.status); return a.arrayBuffer(); });
      p.catch(() => this.pakete.delete(name));
    }
    this.pakete.set(name, p);
    if (this.pakete.size > MAX_PAKETE) this.pakete.delete(this.pakete.keys().next().value);
    return p;
  }

  async lade(k) {
    k.laedt = true; this.unterwegs++;
    try {
      const puffer = await this.paket(k.paket), laengen = new Uint32Array(puffer, 0, 4);
      let start = 16; for (let i = 0; i < k.nr; i++) start += laengen[i];
      if (!laengen[k.nr]) { k.leer = true; return; }
      const bild = await createImageBitmap(new Blob([new Uint8Array(puffer, start, laengen[k.nr])], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      let platz = this.belegt.indexOf(null);
      if (platz < 0) {                            // kein Platz frei: die unwichtigste Kachel weicht
        let raus = null;
        for (const q of this.belegt) if (!raus || q.rang > raus.rang) raus = q;
        if (raus.rang <= k.rang) { bild.close(); return; }
        platz = raus.platz; raus.platz = -1; raus.blende = 0;
      }
      this.hochladen(bild, platz); bild.close();
      this.belegt[platz] = k; k.platz = platz; k.blende = 0.001;
      this.nummernSchreiben();
    } catch (e) {
      console.warn('Kachel', k.paket, k.nr, e);
      k.pause = performance.now() + 5000;         // z. B. Funkloch: erst in 5 Sekunden wieder versuchen
    } finally { k.laedt = false; this.unterwegs--; }
  }

  hochladen(bild, platz) {
    const gl = this.gl, N = this.N;
    this.renderer.resetState();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, this.zwischen);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bild);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.feld);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rahmen);
    for (let s = 0; s < this.stufen; s++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.zwischen, s);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, s, 0, 0, platz, 0, 0, N >> s, N >> s);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.renderer.resetState();
  }
}
