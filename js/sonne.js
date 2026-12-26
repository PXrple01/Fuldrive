// Scharfe Sonnenschatten rund um die Kamera. Häuser, Bäume, Mauern und Anbauten werden aus Sicht der Sonne in zwei Tiefenbilder gezeichnet
// (nah: ±70 m, weit: ±280 m). Weil die Sonne still steht, muss das nur neu geschehen, wenn man ein Stück weitergegangen ist.
// Außerhalb gilt die vorberechnete Licht-Karte; der Übergang ist weich.
import * as THREE from '../bibliothek/three.module.min.js';
import { SONNE, werte } from './gemeinsam.js';

const HOCH = 160;                                  // so weit über und unter der Kamera liegende Dinge werfen noch Schatten
const TIEFE = 'precision mediump float;\nout vec4 c;\nvoid main(){ c = vec4(1.); }';

export function tiefenstoff(vertex, fragment = TIEFE, extra = {}) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;\nprecision highp int;\n' + vertex, fragmentShader: fragment, side: THREE.DoubleSide, ...extra });
}
const EINFACH = 'void main(){ gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }';

class Stufe {
  constructor(halb, punkte, schritt, nr) {
    this.halb = halb; this.punkte = punkte; this.weg = schritt; this.mitte = new THREE.Vector3(1e9, 0, 0); this.nr = nr;
    const t = this.tiefe = new THREE.DepthTexture(punkte, punkte, THREE.UnsignedIntType); t.compareFunction = THREE.LessEqualCompare; t.minFilter = t.magFilter = THREE.LinearFilter;
    this.ziel = new THREE.WebGLRenderTarget(punkte, punkte, { depthTexture: t, format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const k = this.kamera = new THREE.OrthographicCamera(-halb, halb, halb, -halb, 1, 2 * HOCH + 400); k.layers.set(nr); k.up.set(0, 1, 0);
    this.matrix = new THREE.Matrix4(); werte[`tSonne${nr}`].value = t; werte[`uSonne${nr}`].value = this.matrix; werte.uSonnenbild.value.setComponent(nr - 1, 2 * halb / punkte); this.fertig = false;
  }

  /** Kamera so auf das Raster des Tiefenbildes setzen, dass die Schattenkanten beim Gehen nicht flimmern */
  stelle(p) {
    const k = this.kamera, m = 2 * this.halb / this.punkte; k.position.copy(SONNE).multiplyScalar(HOCH + 200).add(p); k.lookAt(p); k.updateMatrixWorld();
    const q = p.clone().applyQuaternion(k.quaternion.clone().invert()), v = new THREE.Vector3(Math.round(q.x / m) * m - q.x, Math.round(q.y / m) * m - q.y, 0).applyQuaternion(k.quaternion);
    k.position.add(v); k.updateMatrixWorld(); k.updateProjectionMatrix();
    this.matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(k.projectionMatrix).multiply(k.matrixWorldInverse);
  }
}

export class Sonnenschatten {
  constructor(renderer, handy) {
    this.r = renderer; this.szene = new THREE.Scene(); this.szene.matrixWorldAutoUpdate = false;
    this.stufen = [new Stufe(handy ? 45 : 70, handy ? 1024 : 2048, handy ? 8 : 6, 1), new Stufe(handy ? 170 : 280, handy ? 1024 : 2048, handy ? 40 : 35, 2)];
  }

  /** Werfer anmelden: dieselbe Form wie im Bild, aber mit einem Stoff, der nur die Tiefe schreibt. stufen: 1 = nah, 2 = weit */
  dazu(netz, stoff = null, stufen = [1, 2]) {
    this.einfach ||= tiefenstoff(EINFACH); const m = new THREE.Mesh(netz.geometry, stoff || this.einfach); netz.updateMatrixWorld(); m.matrixAutoUpdate = false; m.matrix.copy(netz.matrixWorld); m.matrixWorld.copy(netz.matrixWorld);
    m.frustumCulled = netz.frustumCulled; m.layers.disableAll(); stufen.forEach((s) => m.layers.enable(s)); m.userData.quelle = netz; this.szene.add(m); return m;
  }

  neu() { for (const s of this.stufen) s.mitte.x = 1e9; }

  /** p: Kamera, v: Blickrichtung (waagerecht, Länge 1), boden: Höhe des Bodens unter der Kamera */
  schritt(p, v, boden) {
    const r = this.r; let alt = null, einmal = false;
    for (const s of this.stufen) {
      const m = new THREE.Vector3(p.x + v.x * s.halb * .35, boden, p.z + v.z * s.halb * .35); const weg = s.mitte.distanceTo(m); if (weg < s.weg || einmal && s.fertig && weg < s.halb * .5) continue;
      if (!einmal) { alt = [r.getRenderTarget(), r.autoClear]; r.autoClear = false; } einmal = true;
      s.mitte.copy(m); s.stelle(m); r.setRenderTarget(s.ziel); r.clear(); r.render(this.szene, s.kamera); s.fertig = true;
    }
    if (alt) { r.setRenderTarget(alt[0]); r.autoClear = alt[1]; werte.uSonnenbild.value.z = 1; }
  }
}
