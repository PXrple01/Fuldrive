// Gemalte Bodenkarte für die Ferne: Kacheln von 400 m (40 cm je Bildpunkt), nur die nächsten liegen auf der Grafikkarte.
import * as THREE from '../bibliothek/three.module.min.js';
import { werte, KARTE } from './gemeinsam.js';

const M = 400, N = 1024, STUFEN = 11;

export class Fernbild {
  // vorhanden: Dateinamen wie "f_7_6"; plaetze: so viele Kacheln passen in den Speicher
  constructor(renderer, vorhanden, plaetze, umkreis) {
    const gl = this.gl = renderer.getContext(); this.renderer = renderer; this.plaetze = plaetze; this.umkreis = umkreis;
    this.belegt = new Array(plaetze).fill(null); this.kacheln = []; this.unterwegs = 0; this.S = KARTE.breit / M; this.Z = KARTE.hoch / M;
    const da = new Set(vorhanden);
    for (let i = 0; i < this.S; i++) for (let j = 0; j < this.Z; j++) if (da.has(`f_${i}_${j}`)) this.kacheln.push({ i, j, x: KARTE.links + i * M, y: KARTE.unten + j * M, platz: -1, blende: 0, laedt: false, rang: 0 });
    const ext = gl.getExtension('EXT_texture_filter_anisotropic'), t = this.feld = gl.createTexture(), A = gl.TEXTURE_2D_ARRAY; renderer.resetState();
    gl.bindTexture(A, t); gl.texStorage3D(A, STUFEN, gl.RGBA8, N, N, plaetze);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(A, k, v);
    if (ext) gl.texParameterf(A, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    this.zwischen = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.zwischen); gl.texStorage2D(gl.TEXTURE_2D, STUFEN, gl.RGBA8, N, N);
    this.rahmen = gl.createFramebuffer(); renderer.resetState();
    const huelle = new THREE.DataArrayTexture(null, N, N, plaetze), eig = renderer.properties.get(huelle);   // three.js kennt so unsere eigene Textur
    eig.__webglTexture = t; eig.__webglInit = true; eig.__version = huelle.version; werte.tKacheln.value = huelle;
    this.nummern = new Uint8Array(this.S * this.Z * 4); const nr = this.nrTextur = new THREE.DataTexture(this.nummern, this.S, this.Z);
    nr.minFilter = nr.magFilter = THREE.NearestFilter; nr.needsUpdate = true; werte.tKachelnr.value = nr;
  }

  // Jede Runde: Welche Kacheln sind am wichtigsten? Fehlende laden, neue weich einblenden.
  schritt(kamera, blick, dt) {
    let geaendert = false; const wunsch = [];
    for (const k of this.kacheln) {
      const dx = Math.max(k.x - kamera.x, 0, kamera.x - k.x - M), dy = Math.max(k.y - kamera.y, 0, kamera.y - k.y - M), vorne = (k.x + M / 2 - kamera.x) * blick.x + (k.y + M / 2 - kamera.y) * blick.y;
      k.rang = Math.hypot(dx, dy, kamera.h * .8) + (vorne < 0 ? 180 : 0);
      if (k.platz >= 0 && k.blende < 1) { k.blende = Math.min(1, k.blende + dt * 1.6); geaendert = true; }
      if (k.rang < this.umkreis) wunsch.push(k);
    }
    wunsch.sort((a, b) => a.rang - b.rang); if (wunsch.length > this.plaetze) wunsch.length = this.plaetze;
    this.fehlend = 0;
    for (const k of wunsch) if (k.platz < 0) { this.fehlend++; if (!k.laedt && this.unterwegs < 4 && !(k.pause > performance.now())) this.lade(k); }
    if (geaendert) this.nummernSchreiben();
  }

  nummernSchreiben() {
    this.nummern.fill(0);
    for (const k of this.kacheln) if (k.platz >= 0) { const p = (k.j * this.S + k.i) * 4; this.nummern[p] = k.platz; this.nummern[p + 1] = Math.round(k.blende * k.blende * (3 - 2 * k.blende) * 255); }
    this.nrTextur.needsUpdate = true;
  }

  async lade(k) {
    k.laedt = true; this.unterwegs++;
    try {
      const a = await fetch(`daten/boden/f_${k.i}_${k.j}.webp`); if (!a.ok) throw new Error(a.status);
      const bild = await createImageBitmap(await a.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      let platz = this.belegt.indexOf(null);
      if (platz < 0) {                            // kein Platz frei: die unwichtigste Kachel weicht
        let raus = null; for (const q of this.belegt) if (!raus || q.rang > raus.rang) raus = q;
        if (raus.rang <= k.rang) { bild.close(); return; }
        platz = raus.platz; raus.platz = -1; raus.blende = 0;
      }
      this.hochladen(bild, platz); bild.close(); this.belegt[platz] = k; k.platz = platz; k.blende = .001; this.nummernSchreiben();
    } catch (e) { console.warn('Fernbild', k.i, k.j, e); k.pause = performance.now() + 5000; }                 // z. B. Funkloch: erst in 5 Sekunden wieder versuchen
    finally { k.laedt = false; this.unterwegs--; }
  }

  hochladen(bild, platz) {
    const gl = this.gl; this.renderer.resetState(); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, this.zwischen); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bild); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.feld); gl.bindFramebuffer(gl.FRAMEBUFFER, this.rahmen);
    for (let s = 0; s < STUFEN; s++) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.zwischen, s); gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, s, 0, 0, platz, 0, 0, N >> s, N >> s); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.renderer.resetState();
  }
}
