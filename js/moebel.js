// Stellt alle Straßenmöbel hin: Laternen, Schilder, Ampeln, Bänke, Fahrräder, Haltestellen … Die Liste kommt aus pipeline/moebel.py,
// die Formen aus moebelbau.js. Gezeichnet wird nur, was in der Nähe ist, und jede Form in einem einzigen Aufruf für alle Stücke.
// Fährt ein Auto schnell genug dagegen, fliegen Laternen, Schilder, Eimer und Bänke weg.
import * as THREE from '../bibliothek/three.module.min.js';
import { KARTE, material } from './gemeinsam.js';
import { Ding, dingstoff, hell } from './ding.js';
import { BAU, FEST, HAUSGLAS, WEIT, moebelbilder } from './moebelbau.js';
import { groesse, namenbogen, zeichenbogen } from './zeichen.js';
import { Haltbilder } from './haltbilder.js';
import { tiefenstoff } from './sonne.js';

const FELD = 50, SP = Math.ceil(KARTE.breit / FELD), ZE = Math.ceil(KARTE.hoch / FELD), PI = Math.PI, NAH = 45, MITTEL = 140;
const RAEDER = ['2b2f33', '8e2f35', '2f5f8c', 'c8cbca', '3c6a4b', '1c1d1f', 'b98a2e', '5d6f80'], GLASFARBE = ['dfe2dc', '356a3c', '6b4a2a'];
const DREH = new THREE.Matrix4(), ORT = new THREE.Vector3(), Q = new THREE.Quaternion(), HOCH = new THREE.Vector3(0, 1, 0), GR = new THREE.Vector3();
const SCHATTEN = /* glsl */`uniform float uX; void main(){ gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }`;
const GLASV = /* glsl */`out vec3 vWelt, vN; void main(){ vec4 w = instanceMatrix * vec4(position, 1.); vWelt = w.xyz; vN = mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GLASF = /* glsl */`in vec3 vWelt, vN; void main(){ vec3 N = normalize(vN), b = normalize(vWelt - cameraPosition); if (dot(N, b) > 0.) N = -N; float F = .05 + .85 * pow(1. - abs(dot(N, b)), 4.), so = sonnig(vWelt, N, 1.);
  vec3 r = reflect(b, N), c = himmelsfarbe(vec3(r.x, abs(r.y), r.z)) * (r.y > 0. ? 1. : .35); c = mix(vec3(.62, .70, .68) * (.35 + .5 * so), c, F * .8) + SONNENLICHT * so * pow(max(dot(normalize(uSonne - b), N), 0.), 200.); bild = ausgabe(dunst(c, vWelt)); bild.a = .13 + .75 * F; }`;

export class Moebel {
  /** d: entpackte moebel.bin, haltestellen: Liste aus bus.json oder null */
  constructor(stadt, d, lagen, handy, haltestellen = null) {
    this.stadt = stadt; this.handy = handy; this.gruppe = new THREE.Group(); this.lagen = lagen; const M = d.meta, { bild, f } = moebelbilder(); this.F = f; this.zeit = 0;
    const s = handy ? 4 : 8, namen = namenbogen(M.namen, s), je = { defines: { STUECKE: 1 } }, extra = { ...je, alphaToCoverage: true }; this.halt = haltestellen ? new Haltbilder(haltestellen, handy) : null;
    this.stoffe = { ding: dingstoff(bild, je), zeichen: dingstoff(zeichenbogen(M.zeichen, handy ? 128 : 256, s), extra), name: dingstoff(namen.bild, je), halt: this.halt ? dingstoff(this.halt.bild, extra) : null, glas: material(GLASV, GLASF, { transparent: true, depthWrite: false, side: THREE.DoubleSide }) };
    for (const m of Object.values(this.stoffe)) if (m?.uniforms.uSchwund) m.uniforms.uSchwund.value = 1;
    this.formen = []; this.formNr = new Map(); this.teile = []; this.rohT = []; const w8 = (v) => v / 256 * PI * 2 + PI / 2;
    let i = 0; M.typen.forEach(([typ, zahl]) => {
      for (const e = i + zahl; i < e; i++) {
        const x = d.x[i] / 10 + M.links, y = d.y[i] / 10 + M.unten, w = w8(d.w[i]), v = d.v[i], p = d.p[i];
        if (typ === 'schild') { const [b, h] = groesse(M.zeichen[v]); this.teil('schild', x, y, w, { dy: p / 40, gx: b, gy: h, ton: [v, 0, 0] }); }
        else if (typ === 'mast') this.teil('mast', x, y, w, { gy: p / 40 });
        else if (typ === 'bank' || typ === 'eimer' || typ === 'poller' || typ === 'kasten') this.teil(typ + v, x, y, w);
        else if (typ === 'fahrrad') this.teil(typ, x, y, w, { ton: hell(RAEDER[v % 8]) });
        else if (typ === 'glas') this.teil(typ, x, y, w, { ton: hell(GLASFARBE[v % 3]) });
        else if (typ.startsWith('lampe')) { const g = typ === 'lampe_peitsche' ? p / 80 : typ === 'lampe_klein' ? p / 48 : typ === 'lampe_pilz' ? .94 + (p / 48 - 1) * .5 : 1; this.teil(typ, x, y, w, { gx: g, gy: g, gz: g }); }
        else this.teil(BAU[typ].length > 3 && v ? typ + v : typ, x, y, w);
      }
    });
    for (let k = 0; k < d.sx.length; k++) { const n = d.sn[k], b = namen.breiten[n]; this.teil('name', d.sx[k] / 10 + M.links, d.sy[k] / 10 + M.unten, w8(d.sw[k]), { dy: d.sh[k] / 40, gx: 1.7 * b, gy: .2125, ton: [n & 255, n >> 8, Math.round(b * 255)] }); }
    for (let k = 0; k < d.ax.length; k++) {                                          // Ampeln: Mast, Ausleger, Lichter
      const x = d.ax[k] / 10 + M.links, y = d.ay[k] / 10 + M.unten, w = w8(d.aw[k]), arm = d.aa[k] / 20, nr = d.an[k];
      if (k >= M.autos) { this.teil('ampel_fuss', x, y, w, { ton: [1, 0, 0], fuss: nr }); continue; }
      const o = { ton: [1, 0, 0], ampel: nr }; if (arm > 1.4) { this.teil('ampel_hoch', x, y, w); const l = arm - .86; this.teil('ampel_arm', x, y, w, { gx: l, ax: -.86 + .86 * l }); this.teil('ampel_kopf', x, y, w, { ...o, dy: 5.53 + .16 * l - .5, ax: -arm - .02, az: .19 }); } else this.teil('ampel_mast', x, y, w);
      this.teil('ampel_kopf', x, y, w, { ...o, dy: arm > 1.4 ? 2.65 : 2.95, az: .17 });
    }
    if (haltestellen) haltestellen.forEach((h, nr) => {
      if (h.mast) { this.teil('halt_mast', h.x, h.y, h.w + PI / 2); this.teil('halt_bild', h.x, h.y, h.w + PI / 2, { halt: nr }); }
      if (h.haus) { const [x, y, w, l, b, art] = h.haus, g = { gx: l / 4, gz: b / 1.5 }; this.teil('halt_haus' + (art || ''), x, y, w + PI / 2, g); this.teil('halt_glas', x, y, w + PI / 2, g); this.teil('halt_name', x, y, w + PI / 2, { halt: nr, dy: art ? 2.42 : 2.24, az: art === 1 ? b * .69 - .5 : art ? b * .64 - .5 : b / 2 - 1.02 }); }
    });
    this.packen(); this.mitte = [1e9, 1e9]; this.fliegen = []; this.alleRunden = 0; this.ampeln = [];
  }

  form(name) {
    let n = this.formNr.get(name); if (n !== undefined) return n; const m = /^([a-z_]+?)(\d*)$/.exec(name), typ = m[1], v = +(m[2] || 0); n = this.formen.length; this.formNr.set(name, n);
    const stoff = typ === 'schild' ? 'zeichen' : typ === 'name' ? 'name' : typ === 'halt_bild' || typ === 'halt_name' ? 'halt' : typ === 'halt_glas' ? 'glas' : 'ding', weit = (WEIT[typ] || (typ.startsWith('halt') ? 200 : typ === 'mast' ? 170 : 150)) * (this.handy ? .62 : 1);
    this.formen.push({ name, typ, v, stoff, weit: Math.min(weit, typ === 'strommast' ? 3000 : 508), netze: [null, null, null], zahl: [0, 0, 0] }); return n;
  }
  teil(name, x, y, w, { dy = 0, gx = 1, gy = 1, gz = 1, ton = [128, 128, 128], ax = 0, az = 0, ampel = -1, fuss = -1, halt = -1 } = {}) { this.rohT.push([this.form(name), x, y, w, dy, gx, gy, gz, ax, az, ton, ampel, fuss, halt]); }

  /** Teile nach Feldern sortieren; Teile am selben Ort (Mast und Schild) gehören zusammen */
  packen() {
    const feld = (t) => Math.min(ZE - 1, Math.max(0, Math.floor((t[2] - KARTE.unten) / FELD))) * SP + Math.min(SP - 1, Math.max(0, Math.floor((t[1] - KARTE.links) / FELD))), T = this.rohT.map((t) => [feld(t), t]).sort((a, b) => a[0] - b[0] || a[1][2] - b[1][2] || a[1][1] - b[1][1]).map((q) => q[1]), n = T.length; this.rohT = null; this.n = n;
    this.F_ = new Uint8Array(n); this.x = new Float32Array(n); this.y = new Float32Array(n); this.w = new Float32Array(n); this.dy = new Float32Array(n); this.g = new Float32Array(n * 3); this.ax = new Float32Array(n); this.az = new Float32Array(n); this.ton = new Uint8Array(n * 3); this.amp = new Int16Array(n).fill(-1); this.fus = new Int16Array(n).fill(-1); this.hal = new Int16Array(n).fill(-1); this.h = new Float32Array(n).fill(NaN); this.sicher = new Uint8Array(n); this.weg = new Uint8Array(n); this.start = new Uint32Array(SP * ZE + 1);
    if (this.formen.length > 255) throw new Error('zu viele Möbelformen'); T.forEach((t, i) => { this.F_[i] = t[0]; this.x[i] = t[1]; this.y[i] = t[2]; this.w[i] = t[3]; this.dy[i] = t[4]; this.g.set([t[5], t[6], t[7]], i * 3); this.ax[i] = t[8]; this.az[i] = t[9]; this.ton.set(t[10], i * 3); this.amp[i] = t[11]; this.fus[i] = t[12]; this.hal[i] = t[13]; this.start[feld(t) + 1]++; });
    for (let i = 0; i < SP * ZE; i++) this.start[i + 1] += this.start[i];
    this.maximal = new Uint32Array(this.formen.length * 3);
  }
  inDerNaehe(x, y, r, tu) {
    const a = Math.max(0, Math.floor((x - r - KARTE.links) / FELD)), b = Math.min(SP - 1, Math.floor((x + r - KARTE.links) / FELD)), c = Math.max(0, Math.floor((y - r - KARTE.unten) / FELD)), e = Math.min(ZE - 1, Math.floor((y + r - KARTE.unten) / FELD));
    for (let j = c; j <= e; j++) for (let i = this.start[j * SP + a], z = this.start[j * SP + b + 1]; i < z; i++) tu(i);
  }
  hoehe(i) {
    if (this.sicher[i]) return this.h[i]; const B = this.stadt.boden, x = this.x[i], y = this.y[i], g = B.genauHoehe(x, y); if (g === g) { this.sicher[i] = 1; const br = this.stadt.bruecken.hoehe(x, y, 1e9); return this.h[i] = br > g + 1.2 && br < g + 30 && this.aufBruecke(i) ? br : g; }
    if (this.h[i] !== this.h[i]) this.h[i] = B.grobHoehe(x, y); return this.h[i];
  }
  aufBruecke() { return false; }

  geometrie(form, f) {
    const { typ, v } = form; if (typ === 'halt_glas') { const P = [], N = [], I = []; for (const [m, u, b, h] of HAUSGLAS) { const s = P.length / 3; for (const [a, c] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) { P.push(m[0] + u[0] * a * b, m[1] + c * h, m[2] + u[2] * a * b); N.push(u[2], 0, u[0]); } I.push(s, s + 1, s + 2, s, s + 2, s + 3); } const D = [[-2.12, 2.5, -1.0], [2.12, 2.5, -1.0], [2.12, 2.76, 1.1], [-2.12, 2.76, 1.1]], s = P.length / 3; if (!v) { for (const p of D) { P.push(...p); N.push(0, 1, 0); } I.push(s, s + 1, s + 2, s, s + 2, s + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I); return g; }
    const d = new Ding(this.lagen); BAU[typ](d, f, this.F, v); return d.fertig();
  }
  netz(form, stufe, zahl) {
    let n = form.netze[stufe]; if (n && n.max >= zahl) return n; if (n) { this.gruppe.remove(n); n.dispose(); if (n.schatten) { this.sonne?.szene.remove(n.schatten); n.schatten.dispose(); } }
    const roh = form.geo ||= [null, null, null], g0 = roh[stufe] ||= this.geometrie(form, 2 - stufe), g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g0.attributes)) g.setAttribute(k, a); g.setIndex(g0.index);
    const max = Math.ceil(zahl * 1.4) + 6; n = form.netze[stufe] = new THREE.InstancedMesh(g, this.stoffe[form.stoff], max); n.max = max; n.ton = new THREE.InstancedBufferAttribute(new Uint8Array(max * 4), 4, true); g.setAttribute('iTon', n.ton); n.frustumCulled = false; n.instanceMatrix.setUsage(THREE.DynamicDrawUsage); n.ton.setUsage(THREE.DynamicDrawUsage); n.wer = new Int32Array(max); if (form.stoff === 'glas') n.renderOrder = 4;
    // nahe Dinge braucht nur die nahe Kamera, weite Dinge beide
    n.layers.set(stufe < 2 ? 2 : 0); this.gruppe.add(n);
    if (this.sonne && stufe < 2 && form.stoff !== 'glas' && form.stoff !== 'halt') { const s = n.schatten = new THREE.InstancedMesh(g, this.schattenstoff, max); s.instanceMatrix = n.instanceMatrix; s.frustumCulled = false; s.layers.disableAll(); s.layers.enable(1); this.sonne.szene.add(s); }
    return n;
  }
  wirfSchatten(sonne) { this.sonne = sonne; this.schattenstoff = tiefenstoff(SCHATTEN); }

  lage(i, m = new THREE.Matrix4()) {
    const c = Math.cos(this.w[i]), s = Math.sin(this.w[i]), ax = this.ax[i], az = this.az[i]; return m.compose(ORT.set(this.x[i] + ax * c + az * s, this.hoehe(i) + this.dy[i], -this.y[i] - ax * s + az * c), Q.setFromAxisAngle(HOCH, this.w[i]), GR.set(this.g[i * 3], this.g[i * 3 + 1], this.g[i * 3 + 2]));
  }

  /** Neu zusammenstellen, was rund um die Kamera zu sehen ist */
  fuelle(px, py) {
    const listen = this.formen.map((f) => f.listen ||= [[], [], []]), k = this.handy ? .65 : 1; for (const l of listen) for (const q of l) q.length = 0;
    this.inDerNaehe(px, py, 520, (i) => { if (this.weg[i]) return; const d = Math.hypot(this.x[i] - px, this.y[i] - py), F = this.formen[this.F_[i]]; if (d > F.weit + 10 || F.weit > 600) return; listen[this.F_[i]][d < NAH * k ? 0 : d < Math.min(MITTEL * k, 168) ? 1 : 2].push(i); });
    if (this.weit === undefined) { this.weit = []; for (let i = 0; i < this.n; i++) if (this.formen[this.F_[i]].weit > 600) this.weit.push(i); } for (const i of this.weit) { const d = Math.hypot(this.x[i] - px, this.y[i] - py); listen[this.F_[i]][d < 120 ? 1 : 2].push(i); }
    this.ampeln.length = 0; this.stuecke = 0;
    this.formen.forEach((F, fi) => listen[fi].forEach((l, st) => {
      if (!l.length) { if (F.netze[st]) { F.netze[st].count = 0; F.netze[st].visible = false; if (F.netze[st].schatten) F.netze[st].schatten.count = 0; } return; }
      const n = this.netz(F, st, l.length), a = n.instanceMatrix.array, t = n.ton.array, weit = F.weit > 600 ? 0 : Math.round(F.weit / 2); let z = 0;
      for (const i of l) { if (F.stoff === 'halt') { const q = this.halt.platz(this.hal[i], this.x[i] - px, this.y[i] - py); if (q < 0) continue; t[z * 4] = q; } else { t[z * 4] = this.ton[i * 3]; t[z * 4 + 1] = this.ton[i * 3 + 1]; t[z * 4 + 2] = this.ton[i * 3 + 2]; } t[z * 4 + 3] = weit; this.lage(i, DREH).toArray(a, z * 16); n.wer[z] = i; if (this.amp[i] >= 0 || this.fus[i] >= 0) this.ampeln.push([n, z, i, -1]); z++; }
      n.count = z; n.visible = z > 0; n.instanceMatrix.needsUpdate = n.ton.needsUpdate = true; if (n.schatten) n.schatten.count = z; this.stuecke += z;
    }));
    this.lichter(true); this.halt?.male();
  }

  /** Ampeln schalten: 1 = rot, 2 = gelb, 4 = grün; Fußgänger: 1 = rot, 2 = grün */
  lichter(alle) {
    const V = this.stadt.verkehr, N = this.stadt.netz, t = V ? V.zeit : 0;
    for (const e of this.ampeln) { const [n, z, i] = e; let b; if (this.fus[i] >= 0) b = N.fussGruen(N.ueber[this.fus[i]], t) ? 2 : 1; else { const a = N.ampeln[this.amp[i]], s = N.ampelStand(a.gruppe, a.phase, t); b = s === 'rot' ? 1 : s === 'rotgelb' ? 3 : s === 'gelb' ? 2 : 4; } if (b !== e[3] || alle) { e[3] = b; n.ton.array[z * 4] = b; n.ton.needsUpdate = true; } }
  }

  schritt(p) {
    const x = p.x, y = -p.z, B = this.stadt.boden, d = Math.hypot(x - this.mitte[0], y - this.mitte[1]); this.takt = (this.takt || 0) + 1;
    if (d > 7 || this.neu || (this.kacheln !== B.fertig && this.takt % 20 === 0)) { this.kacheln = B.fertig; this.mitte = [x, y]; this.neu = false; this.fuelle(x, y); this.sonne?.neu(); }
    if (this.takt % 6 === 0) this.lichter(false);
    if (this.fliegen.length) this.zeichneFliegende(x, y);
  }

  // ---------- Zusammenstöße ----------
  /** nächster Punkt auf der Mittelstrecke des Möbels */
  abstand(i, F, x, y) { const c = Math.cos(this.w[i]), s = Math.sin(this.w[i]), l = F[0] * (F[4] ? this.g[i * 3] : 1), q = (F[4] || 0) * this.g[i * 3 + 2], ox = this.x[i] + s * q, oy = this.y[i] - c * q, dx = x - ox, dy = y - oy, t = Math.max(-l, Math.min(l, dx * c + dy * s)); return [ox + c * t, oy + s * t]; }
  /** Kreis aus allen Möbeln herausschieben; Aufbau wie Hindernisse.schiebe */
  schiebe(x, y, r, unten, oben, weg) {
    this.inDerNaehe(x, y, r + 2.6, (i) => {
      if (this.weg[i]) return; const F = FEST[this.formen[this.F_[i]].typ]; if (!F || Math.abs(this.x[i] - x) > r + 3 || Math.abs(this.y[i] - y) > r + 3) return; const h = this.hoehe(i); if (h > oben || h + F[2] < unten + .3) return; const [a, b] = this.abstand(i, F, x, y); weg(a, b, r + F[1]);
    });
  }
  /** Auto a trifft mit dem Kreis k auf Möbel: Was leicht genug ist, fliegt weg */
  ramme(a, k) {
    if (a.tempo < 2.6) return; let treffer = null; this.inDerNaehe(k.x, -k.z, k.r + 2.6, (i) => { if (this.weg[i] || treffer) return; const T = FEST[this.formen[this.F_[i]].typ]; if (!T || !T[3]) return; if (Math.abs(this.x[i] - k.x) > 3.5 || Math.abs(this.y[i] + k.z) > 3.5) return; const h = this.hoehe(i); if (h > a.y + 1.4 || h + T[2] < a.y + .2) return; const [x, y] = this.abstand(i, T, k.x, -k.z), d = Math.hypot(x - k.x, y + k.z); if (d < k.r + T[1] && a.tempo * a.t.masse > T[3] * 22) treffer = [i, T, x, y]; });
    if (!treffer) return; const [i, T, x, y] = treffer, v = a.tempo, m = T[3], q = m / (m + a.t.masse), nx = x - k.x, nz = -y - k.z, l = Math.hypot(nx, nz) || 1; this.umwerfen(i, a.vx * (1 - q), a.vz * (1 - q), x, y, a.y + .45);
    a.vx *= 1 - q * 1.15; a.vz *= 1 - q * 1.15; a.beule?.(x, -y, -nx / l, -nz / l, 1.2 + v * Math.min(1, m / 110) * .55, .55); a.stoss = Math.max(a.stoss || 0, v * Math.min(.8, m / 160)); this.stadt.klang?.(m > 50 ? 'rempler' : 'schrammen', { x, y: a.y + .5, z: -y }, Math.min(1, .3 + v / 25));
  }
  umwerfen(i, vx, vz, x, y, h) {
    const gruppe = []; this.inDerNaehe(this.x[i], this.y[i], 1, (j) => { if (!this.weg[j] && Math.abs(this.x[j] - this.x[i]) < .06 && Math.abs(this.y[j] - this.y[i]) < .06) gruppe.push(j); }); const T = FEST[this.formen[this.F_[i]].typ], H = Math.max(T[2], .5), b = Math.max(.16, T[1] * .8, Math.min(.8, T[0])), h0 = this.hoehe(i), c = Math.cos(this.w[i]), s = Math.sin(this.w[i]), P = [[-b, 0, -.16], [b, 0, -.16], [0, 0, .24], [0, H, 0]].map(([a, k, e]) => new THREE.Vector3(this.x[i] + a * c + e * s, h0 + k, -this.y[i] - a * s + e * c));
    const M = new THREE.Matrix4().compose(new THREE.Vector3(this.x[i], h0, -this.y[i]), new THREE.Quaternion().setFromAxisAngle(HOCH, this.w[i]), new THREE.Vector3(1, 1, 1)), inv = M.clone().invert(), teile = gruppe.map((j) => { this.weg[j] = 1; const L = inv.clone().multiply(this.lage(j)); return { j, form: this.F_[j], L }; });
    const v = Math.hypot(vx, vz), hub = Math.min(3.4, .8 + v * .12), an = Math.min(1, (h - h0) / H + .15), V = P.map((p, k) => new THREE.Vector3(vx * (k === 3 ? an * .5 : 1.02), hub * (k === 3 ? .3 : 1), vz * (k === 3 ? an * .5 : 1.02))), D = [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]].map(([a, e]) => [a, e, P[a].distanceTo(P[e])]);
    const R = this.rahmen(P); this.fliegen.push({ P, A: P.map((p, k) => p.clone().addScaledVector(V[k], -1 / 90)), D, teile, R0: R.clone().invert().multiply(M), M: new THREE.Matrix4(), ruht: 0, zeit: 0, x: this.x[i], y: this.y[i], dick: Math.min(.25, T[1]) }); this.neu = true;
    if (this.fliegen.length > (this.handy ? 10 : 26)) this.zurueck(0);
  }
  rahmen(P) { const m = P[0].clone().add(P[1]).add(P[2]).multiplyScalar(1 / 3), y = P[3].clone().sub(m).normalize(), x = P[1].clone().sub(P[0]).normalize(), z = x.clone().cross(y).normalize(); x.copy(y).cross(z).normalize(); return new THREE.Matrix4().makeBasis(x, y, z).setPosition(m); }
  zurueck(k) { const [f] = this.fliegen.splice(k, 1); for (const t of f.teile) this.weg[t.j] = 0; this.neu = true; }
  bewege(dt, px, py) {
    this.rest = Math.min(.1, (this.rest || 0) + dt); for (let k = this.fliegen.length - 1; k >= 0; k--) { const f = this.fliegen[k]; f.zeit += dt; if (Math.hypot(f.x - px, f.y - py) > 260 && f.zeit > 20) this.zurueck(k); }
    while (this.rest >= 1 / 90) {
      this.rest -= 1 / 90; for (const f of this.fliegen) {
        if (f.ruht > 40) continue; let weg = 0; f.P.forEach((p, k) => { const a = f.A[k], x = p.x, y = p.y, z = p.z; p.x += (p.x - a.x) * .998; p.y += (p.y - a.y) * .998 - 9.81 / 8100; p.z += (p.z - a.z) * .998; a.set(x, y, z); });
        for (let r = 0; r < 4; r++) { for (const [a, b, l] of f.D) { const p = f.P[a], q = f.P[b], dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, e = Math.hypot(dx, dy, dz) || 1e-6, s = (e - l) / e * .5; p.x += dx * s; p.y += dy * s; p.z += dz * s; q.x -= dx * s; q.y -= dy * s; q.z -= dz * s; }
          f.P.forEach((p, k) => { const g = this.stadt.untergrund(p.x, p.z, p.y) + (k === 3 ? f.dick : .02); if (p.y < g) { const a = f.A[k]; p.y = g; if (!r) { a.x += (p.x - a.x) * .22; a.z += (p.z - a.z) * .22; const vy = p.y - a.y; if (vy < 0) a.y = p.y + vy * .28; } } }); }
        f.P.forEach((p, k) => { weg = Math.max(weg, Math.abs(p.x - f.A[k].x) + Math.abs(p.y - f.A[k].y) + Math.abs(p.z - f.A[k].z)); }); f.ruht = weg < .0016 ? f.ruht + 1 : 0; f.neu = true;
      }
    }
  }
  zeichneFliegende(px, py) {
    this.los ||= new Map(); const je = new Map(); for (const f of this.fliegen) { if (f.neu) { f.M.copy(this.rahmen(f.P)).multiply(f.R0); f.neu = false; } for (const t of f.teile) { let l = je.get(t.form); if (!l) je.set(t.form, l = []); l.push([f, t]); } }
    for (const [k, n] of this.los) if (!je.has(k)) { n.count = 0; n.visible = false; }
    for (const [k, l] of je) {
      let n = this.los.get(k); const F = this.formen[k]; if (!n || n.max < l.length) { if (n) { this.gruppe.remove(n); n.dispose(); } const roh = F.geo ||= [null, null, null], g0 = roh[0] ||= this.geometrie(F, 2), g = new THREE.BufferGeometry(); for (const [q, a] of Object.entries(g0.attributes)) g.setAttribute(q, a); g.setIndex(g0.index); n = new THREE.InstancedMesh(g, this.stoffe[F.stoff], l.length + 6); n.max = l.length + 6; n.ton = new THREE.InstancedBufferAttribute(new Uint8Array(n.max * 4), 4, true); g.setAttribute('iTon', n.ton); n.frustumCulled = false; this.gruppe.add(n); this.los.set(k, n); }
      l.forEach(([f, t], z) => { DREH.copy(f.M).multiply(t.L).toArray(n.instanceMatrix.array, z * 16); for (let q = 0; q < 3; q++) n.ton.array[z * 4 + q] = this.ton[t.j * 3 + q]; if (this.amp[t.j] >= 0 || this.fus[t.j] >= 0) n.ton.array[z * 4] = 0; if (F.stoff === 'halt') n.ton.array[z * 4] = Math.max(0, this.halt.platz(this.hal[t.j], f.x - px, f.y - py)); n.ton.array[z * 4 + 3] = 0; }); n.count = l.length; n.visible = true; n.instanceMatrix.needsUpdate = n.ton.needsUpdate = true;
    }
  }
}
