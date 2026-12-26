// Bilder für Haltestellen: Schild mit Name und Linien, Namensband am Wartehaus. Es gibt über 350 Haltestellen, darum werden
// immer nur die nächsten gezeichnet und in ein gemeinsames Bild gelegt.
import * as THREE from '../bibliothek/three.module.min.js';
import { halt } from './zeichen.js';

const S = 'DINish, "Arial Narrow", Arial, sans-serif', SP = 8, ZE = 5;

export class Haltbilder {
  constructor(liste, handy) {
    this.liste = liste; this.b = handy ? 128 : 256; this.h = handy ? 204 : 408; const c = this.c = document.createElement('canvas'); c.width = this.b * SP; c.height = this.h * ZE; this.g = c.getContext('2d'); this.g.fillStyle = '#f4f3ee'; this.g.fillRect(0, 0, c.width, c.height);
    const t = this.bild = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = false; t.anisotropy = handy ? 4 : 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.raster = [SP, ZE];
    this.wo = new Map(); this.belegt = new Array(SP * ZE).fill(-1); this.weit = new Float32Array(SP * ZE).fill(1e9); this.offen = [];
  }
  /** Feld für Haltestelle nr; belegt notfalls das am weitesten entfernte. −1 = gerade kein Platz */
  platz(nr, dx, dy) {
    const d = Math.hypot(dx, dy); let k = this.wo.get(nr); if (k !== undefined) { this.weit[k] = d; return k; } k = this.belegt.indexOf(-1);
    if (k < 0) { let w = d; k = -1; this.weit.forEach((v, i) => { if (v > w) { w = v; k = i; } }); if (k < 0) return -1; this.wo.delete(this.belegt[k]); } this.belegt[k] = nr; this.wo.set(nr, k); this.weit[k] = d; this.offen.push(k); return k;
  }
  vergiss() { this.weit.fill(1e9); }
  male() {
    if (!this.offen.length) return; const { g, b, h } = this, m = b / 256;
    for (const k of new Set(this.offen)) {
      const e = this.liste[this.belegt[k]]; if (!e) continue; g.save(); g.translate(k % SP * b, Math.floor(k / SP) * h); g.beginPath(); g.rect(0, 0, b, h); g.clip(); g.scale(m, m); g.fillStyle = '#f7f6f1'; g.fillRect(0, 0, 256, 408); g.textAlign = 'center'; g.textBaseline = 'middle';
      halt(g, 128, 100, 88); const teile = e.name.split(/\s+/), zeilen = ['']; for (const t of teile) { const z = zeilen[zeilen.length - 1]; if (z && (z + ' ' + t).length > 17 && zeilen.length < 3) zeilen.push(t); else zeilen[zeilen.length - 1] = z ? z + ' ' + t : t; }
      g.fillStyle = '#17181a'; const gr = zeilen.length > 2 ? 27 : 32; zeilen.forEach((z, i) => { g.font = `700 ${gr}px ${S}`; g.fillText(z, 128, 212 + i * (gr + 3), 238); }); const y = 212 + zeilen.length * (gr + 3) + 14, L = (e.linien || []).slice(0, 10), je = L.length > 5 ? 5 : L.length; g.font = `700 25px ${S}`;
      L.forEach((l, i) => { const z = Math.floor(i / 5), n = Math.min(5, L.length - z * 5), x = 128 + (i % 5 - (n - 1) / 2) * 48; g.fillStyle = l[1]; g.beginPath(); g.roundRect(x - 21, y - 15 + z * 35, 42, 30, 4); g.fill(); g.fillStyle = '#fff'; g.fillText(l[0], x, y + 1 + z * 35, 38); });
      g.fillStyle = '#1c3a78'; g.fillRect(0, 372, 256, 36); g.fillStyle = '#ffffff'; g.font = `600 24px ${S}`; g.fillText(e.name, 128, 391, 244); g.restore();
    }
    this.offen.length = 0; this.bild.needsUpdate = true;
  }
}
