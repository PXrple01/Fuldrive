// Die Stadt: lädt alle Daten, baut daraus die 3D-Welt und zeichnet sie.
import * as THREE from '../bibliothek/three.module.min.js';
import { ladeDateien, entpacke, alsBild } from './laden.js';
import { werte, textur, HOEHE0, KARTE } from './gemeinsam.js';
import { Boden, Kacheln } from './boden.js';
import { baueHaeuser } from './haeuser.js';
import { Baeume } from './baeume.js';
import { Bruecken } from './bruecken.js';
import { Hindernisse } from './hindernisse.js';
import { baueHimmel, baueRauschen } from './himmel.js';
import { Fuhrpark } from './auto.js';
import { Figur } from './figur.js';
import { FigurSchatten } from './schatten.js';
import { Netz } from './netz.js';

// Damit in der Ferne nichts flackert, wird in zwei Runden gezeichnet: erst alles ab 180 m, dann alles bis 200 m.
// So hat die Grafikkarte für beide Bereiche genug Genauigkeit, um "vorne" und "hinten" zu unterscheiden.
const GRENZE_NAH = 200, GRENZE_FERN = 180;

export class Welt {
  constructor(leinwand, { handy = false, schaerfe = 0 } = {}) {
    this.handy = handy;
    // Undurchsichtige Zeichenfläche: sonst scheint an Baumkanten der Hintergrund der Seite durch
    const context = leinwand.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' });
    if (!context) throw new Error('WebGL 2 fehlt');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: leinwand, context, antialias: true });
    r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false;
    this.pixel = schaerfe || Math.min(window.devicePixelRatio || 1, handy ? 1.6 : 2);
    this.szene = new THREE.Scene(); this.szene.matrixAutoUpdate = false;
    this.kamera = new THREE.PerspectiveCamera(60, 1, .1, 1000);
    this.nah = new THREE.PerspectiveCamera(60, 1, .12, GRENZE_NAH); this.fern = new THREE.PerspectiveCamera(60, 1, GRENZE_FERN, 40000);
    this.nah.layers.set(0); this.nah.layers.enable(2); this.fern.layers.set(0); this.fern.layers.enable(1);
    this.zeit = 0;
    this.groesse();
  }

  async lade(melde) {
    const uebersicht = this.handy ? 'uebersicht_klein.webp' : 'uebersicht.webp';
    const { dateien: d, pakete } = await ladeDateien(['haeuser.bin', 'gelaende.bin', 'umland.bin', 'baeume.bin', uebersicht, 'weit.webp', 'schatten.webp', 'himmel.webp', 'bodenart.png', 'bruecken.json', 'bruecken.webp', 'verkehr.bin', 'plan.json', 'figur.bin', 'figur.webp', 'karte.webp'], melde);
    const [haeuser, gelaende, umland, baeume, bu, bw, bs, bh, ba, bruecken, bb, verkehr, plan, figur, bf, karte] = await Promise.all([entpacke(d['haeuser.bin']), entpacke(d['gelaende.bin']), entpacke(d['umland.bin']),
      entpacke(d['baeume.bin']), alsBild(d[uebersicht]), alsBild(d['weit.webp']), alsBild(d['schatten.webp']), alsBild(d['himmel.webp']), alsBild(d['bodenart.png']),
      d['bruecken.json'].text().then(JSON.parse), alsBild(d['bruecken.webp']), entpacke(d['verkehr.bin']), d['plan.json'].text().then(JSON.parse), entpacke(d['figur.bin']), alsBild(d['figur.webp']), alsBild(d['karte.webp'])]);
    const a = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    werte.tUebersicht.value = textur(bu, { schaerfe: a }); werte.tWeit.value = textur(bw, { schaerfe: a });
    werte.tSchatten.value = textur(bs, { mip: false, schaerfe: 1 }); werte.tHimmel.value = textur(bh, { mip: false, schaerfe: 1 }); werte.tArt.value = textur(ba, { schaerfe: 4 });
    werte.tRauschen.value = baueRauschen();
    this.boden = new Boden(gelaende, umland); this.netz = new Netz(verkehr); this.plan = plan;
    this.haeuser = baueHaeuser(haeuser);
    this.baeume = new Baeume(baeume);
    this.bruecken = new Bruecken(bruecken, textur(bb, { schaerfe: a }), (x, y) => this.boden.hoehe(x, y), this.netz.kanten);
    this.szene.add(baueHimmel(), this.boden.gruppe, this.haeuser, this.bruecken.gruppe, this.baeume.gruppe);
    this.hindernisse = new Hindernisse(haeuser, this.bruecken.hindernisse, this.baeume);
    this.artLesen(ba); this.kartenBild = karte;
    this.fuhrpark = new Fuhrpark(this); this.fuhrpark.parken(this.netz);
    this.figur = new Figur(figur, textur(bf, { schaerfe: a })); this.figurSchatten = new FigurSchatten(this.figur);
    this.szene.add(this.fuhrpark.gruppe, this.figur.netz, this.figurSchatten.netz);
    this.kacheln = new Kacheln(this.renderer, pakete, this.handy ? 16 : 44, this.handy ? 260 : 480);
  }

  groesse() {
    const b = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.pixel); this.renderer.setSize(b, h, false);
    this.seite = b / h;
  }

  zeichne(dt) {
    this.zeit += dt; werte.uZeit.value = this.zeit;
    const k = this.kamera; k.updateMatrixWorld();
    const p = k.position, v = new THREE.Vector3(0, 0, -1).applyQuaternion(k.quaternion);
    const l = Math.hypot(v.x, v.z) || 1;
    const hoch = p.y - this.boden.hoehe(p.x, -p.z);
    this.kacheln.schritt({ x: p.x, y: -p.z, h: hoch }, { x: v.x / l, y: -v.z / l }, dt);
    this.baeume.schritt(p); this.fuhrpark.zeichne(k);
    const r = this.renderer; r.info.reset();
    for (const c of [this.fern, this.nah]) {
      c.position.copy(p); c.quaternion.copy(k.quaternion); c.fov = k.fov; c.aspect = this.seite; c.updateProjectionMatrix();
    }
    r.clear();
    r.render(this.szene, this.fern);
    r.clearDepth();
    r.render(this.szene, this.nah);
  }

  // Aus dem Bild der Bodenarten ablesen, wo fester Belag, Grün oder Wasser ist (2 Meter pro Pixel)
  artLesen(bild) {
    const B = this.artBreit = bild.width, H = bild.height, S = 400, c = document.createElement('canvas'); c.width = B; c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true }); this.art = new Uint8Array(B * H); this.artHoch = H;
    for (let y = 0; y < H; y += S) {
      g.clearRect(0, 0, B, S); g.drawImage(bild, 0, -y); const d = g.getImageData(0, 0, B, Math.min(S, H - y)).data;
      for (let i = 0, o = y * B; i < d.length; i += 4) this.art[o++] = d[i + 2] > 127 ? 2 : d[i + 1] > 127 ? 1 : 0;
    }
  }
  // 0 = fester Belag, 1 = Grün, 2 = Wasser
  untergrundArt(x, z) {
    const i = Math.floor((x - KARTE.links) * this.artBreit / KARTE.breit), j = Math.floor((KARTE.unten + KARTE.hoch + z) * this.artHoch / KARTE.hoch);
    const a = i < 0 || j < 0 || i >= this.artBreit || j >= this.artHoch ? 1 : this.art[j * this.artBreit + i];
    return { fest: a === 0, wasser: a === 2 ? 1 : 0 };
  }

  hoehe(x, z) { return this.boden.hoehe(x, -z); }

  // Worauf steht etwas, das sich gerade auf der Höhe "jetzt" befindet? Gelände oder Brücke
  untergrund(x, z, jetzt) { return Math.max(this.boden.hoehe(x, -z), this.bruecken.hoehe(x, -z, jetzt + .9)); }
}
export { HOEHE0 };
