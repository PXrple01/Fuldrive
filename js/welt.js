// Die Stadt: lädt alle Daten, baut daraus die 3D-Welt und zeichnet sie.
import * as THREE from '../bibliothek/three.module.min.js';
import { ladeDateien, entpacke, alsBild } from './laden.js';
import { werte, textur, HOEHE0, KARTE } from './gemeinsam.js';
import { Boden } from './boden.js';
import { Fernbild } from './fernbild.js';
import { ladeStoffe, ladeFarben } from './stoffe.js';
import { baueHaeuser } from './haeuser.js';
import { Anbauten } from './anbauten.js';
import { Sonnenschatten } from './sonne.js';
import { Baeume } from './baeume.js';
import { Bruecken } from './bruecken.js';
import { baueMauern } from './mauern.js';
import { baueMarkierung } from './markierung.js';
import { Hindernisse } from './hindernisse.js';
import { Moebel } from './moebel.js';
import { baueZob, ort } from './zob.js';
import { baueWahrzeichen } from './wahrzeichen.js';
import { baueVorplatz } from './vorplatz.js';
import { baueHimmel, baueRauschen } from './himmel.js';
import { Fuhrpark } from './auto.js';
import { Figur } from './figur.js';
import { FigurSchatten } from './schatten.js';
import { Netz } from './netz.js';
import { Leute } from './leute.js';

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
    const karte0 = this.handy ? 'bodenkarte_klein.webp' : 'bodenkarte.webp', stoffe = this.handy ? 'stoffe_klein.bin' : 'stoffe.bin';
    const { dateien: d, pakete } = await ladeDateien(['haeuser.bin', 'fassaden.bin', 'gelaende.bin', 'umland.bin', 'baeume.bin', karte0, stoffe, 'relief.bin', 'material.json', 'farbe1.webp', 'farbe2.webp', 'farbe3.webp', 'weit.webp', 'schatten.webp', 'himmel.webp', 'bodenart.png', 'bruecken.json', 'bruecken.webp', 'mauern.bin', 'markierung.bin', 'zeichen.webp', 'verkehr.bin', 'plan.json', 'figur.bin', 'figur.webp', 'karte.webp', 'fronten.json', 'vorplatz.json', 'moebel.bin', 'bus.json'], melde);
    const [haeuser, gelaende, umland, baeume, bu, bw, bs, bh, ba, bruecken, bb, verkehr, plan, figur, bf, karte, mauern, markierung, bz, fassaden] = await Promise.all([entpacke(d['haeuser.bin']), entpacke(d['gelaende.bin']), entpacke(d['umland.bin']),
      entpacke(d['baeume.bin']), alsBild(d[karte0]), alsBild(d['weit.webp']), alsBild(d['schatten.webp']), alsBild(d['himmel.webp']), alsBild(d['bodenart.png']),
      d['bruecken.json'].text().then(JSON.parse), alsBild(d['bruecken.webp']), entpacke(d['verkehr.bin']), d['plan.json'].text().then(JSON.parse), entpacke(d['figur.bin']), alsBild(d['figur.webp']), alsBild(d['karte.webp']), entpacke(d['mauern.bin']), entpacke(d['markierung.bin']), alsBild(d['zeichen.webp']), entpacke(d['fassaden.bin'])]);
    const a = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    werte.tBodenkarte.value = textur(bu, { schaerfe: a }); werte.tWeit.value = textur(bw, { schaerfe: a });
    werte.tSchatten.value = textur(bs, { mip: false, schaerfe: 1 }); werte.tHimmel.value = textur(bh, { mip: false, schaerfe: 1 }); werte.tArt.value = textur(ba, { schaerfe: 4 });
    werte.tRauschen.value = baueRauschen();
    Object.entries(await ladeStoffe(this.renderer, d[stoffe], d['relief.bin'], this.handy, a)).forEach(([k, t]) => { werte[k].value = t; });
    werte.tFarben.value = await ladeFarben(this.renderer, [1, 2, 3].map((i) => d[`farbe${i}.webp`]));
    const lagen = JSON.parse(await d['material.json'].text());
    const farbe = baueMarkierung(markierung, bz);
    this.boden = new Boden(gelaende, umland); this.boden.genau(lagen, pakete, this.handy ? 150 : 205, farbe.werte); this.netz = new Netz(verkehr); this.plan = plan;
    this.haeuser = baueHaeuser(haeuser, fassaden, lagen); this.anbauten = new Anbauten(lagen, this.handy ? 80 : 130);
    this.baeume = new Baeume(baeume);
    this.bruecken = new Bruecken(bruecken, textur(bb, { schaerfe: a }), (x, y) => this.boden.hoehe(x, y), this.netz.kanten);
    const wand = baueMauern(mauern, lagen), zob = this.zob = baueZob(lagen, (x, y) => this.boden.hoehe(x, y), karte), wahr = baueWahrzeichen(lagen, JSON.parse(await d['fronten.json'].text())), platz = this.platz = baueVorplatz(lagen, JSON.parse(await d['vorplatz.json'].text()), (x, y) => this.boden.hoehe(x, y));
    this.szene.add(baueHimmel(), this.boden.gruppe, this.haeuser, this.anbauten.gruppe, this.bruecken.gruppe, wand.gruppe, zob.gruppe, wahr.gruppe, platz.gruppe, this.baeume.gruppe);
    this.hindernisse = new Hindernisse(haeuser, this.bruecken.hindernisse.concat(wand.hindernisse, zob.hindernisse, wahr.hindernisse, platz.hindernisse), this.baeume);
    this.bus = JSON.parse(await d['bus.json'].text()); this.moebel = new Moebel(this, await entpacke(d['moebel.bin']), lagen, this.handy, this.bus.halte); this.hindernisse.moebel = this.moebel; this.szene.add(this.moebel.gruppe);
    this.artLesen(ba); this.kartenBild = karte;
    this.fuhrpark = new Fuhrpark(this); this.fuhrpark.parken(this.netz, farbe.plaetze);
    // Wartende Busse in den schrägen Parkbuchten am ZOB
    for (const [k, typ, ton, schrift] of [[1, 'bus', [.36, .76, .20], 1], [2, 'ueberland', [.76, .78, .81], 2], [4, 'bus', [.90, .91, .90], 0], [6, 'bus', [.90, .91, .90], 4]]) { const [x, y] = ort(17.5 + 8.05 * k, 20.0), a = this.fuhrpark.neu(typ, ton, x, -y, -.0697, 1e9, true); a.aufschrift = schrift; }
    this.figur = new Figur(figur, textur(bf, { schaerfe: a })); this.figurSchatten = new FigurSchatten(this.figur);
    this.szene.add(this.fuhrpark.gruppe, this.figur.netz, this.figurSchatten.netz);
    const s = this.sonnenschatten = new Sonnenschatten(this.renderer, this.handy);
    for (const g of [this.haeuser, this.bruecken.gruppe, wand.gruppe, zob.gruppe, wahr.gruppe, platz.gruppe]) g.traverse((n) => { if (n.isMesh && !n.material.alphaToCoverage && !n.userData.fern && !n.userData.ohneSchatten) s.dazu(n, null, n.userData.saum ? [1] : [1, 2]); });
    this.baeume.wirfSchatten(s); this.anbauten.wirfSchatten(s); this.moebel.wirfSchatten(s);
    this.kacheln = new Fernbild(this.renderer, pakete, this.handy ? 9 : 20, this.handy ? 700 : 1300);
  }

  // Die Menschen kommen kurz nach dem Start dazu, damit das Laden nicht länger dauert
  async ladeLeute() {
    const a = Math.min(4, this.renderer.capabilities.getMaxAnisotropy()), hole = async (n) => { const r = await fetch('daten/' + n); if (!r.ok) throw new Error(n + ' fehlt'); return r.blob(); };
    const [d, ...bilder] = await Promise.all([hole('leute.bin').then(entpacke), ...Array.from({ length: 15 }, (_, i) => hole(`leute/${i}.webp`).then(alsBild).then((b) => textur(b, { schaerfe: a })))]);
    const l = new Leute(this, d, bilder, { zahl: this.handy ? 26 : 54 }); l.klang = (n, o, v) => this.klang?.(n, o, v); this.szene.add(l.gruppe); this.leute = l; return l;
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
    this.boden.schritt(p.x, -p.z); this.baeume.schritt(p); this.anbauten.schritt(p); this.moebel.schritt(p); this.fuhrpark.zeichne(k); this.leute?.zeichne(k);
    const r = this.renderer; r.info.reset(); this.sonnenschatten.schritt(p, { x: v.x / l, z: v.z / l }, p.y - hoch);
    for (const c of [this.fern, this.nah]) {
      c.position.copy(p); c.quaternion.copy(k.quaternion); c.fov = k.fov; c.aspect = this.seite; c.updateProjectionMatrix();
    }
    werte.uPixel.value = 2 * Math.tan(k.fov * Math.PI / 360) / r.domElement.height;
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

  // Worauf steht etwas, das sich gerade auf der Höhe "jetzt" befindet? Gelände, Brücke, Galerie oder Unterführung
  untergrund(x, z, jetzt) {
    const hohl = this.platz.boeden.hohl(x, -z, jetzt); if (hohl !== null) return hohl;
    return Math.max(this.boden.hoehe(x, -z), this.bruecken.hoehe(x, -z, jetzt + .9), this.platz.boeden.hoehe(x, -z, jetzt + .9));
  }
}
export { HOEHE0 };
