// Autos: Fahrgefühl (Reifen, Lenkung, Bremsen, Gefälle), Zusammenstöße und das Zeichnen vieler Autos auf einmal.
import * as THREE from '../bibliothek/three.module.min.js';
import { TYPEN, karosserie, rad, autoMaterial, radMaterial, dellenBild, SCHADEN_PLAETZE } from './autobau.js';
import { AutoSchatten } from './schatten.js';
import { KARTE } from './gemeinsam.js';

const G = 9.81;
const FARBEN = [[.93, .93, .92], [.90, .91, .92], [.10, .10, .11], [.14, .15, .17], [.42, .44, .46], [.62, .64, .66], [.70, .72, .73], [.30, .32, .35], [.12, .20, .42], [.10, .30, .55], [.62, .07, .07], [.50, .06, .09], [.12, .28, .20], [.72, .56, .30], [.85, .62, .10], [.35, .24, .18]];
const HAEUFIG = [9, 6, 10, 8, 7, 6, 5, 6, 4, 3, 4, 2, 1, 1, 1, 1];
// Manche Fahrzeuge haben eigene Farben
const EIGEN = { taxi: [[.88, .84, .70]], polizei: [[.72, .74, .76]], rettung: [[.88, .88, .88]], muell: [[.90, .42, .06]], bus: [[.36, .76, .20], [.36, .76, .20], [.36, .76, .20], [.40, .73, .23], [.90, .91, .90]], gelenkbus: [[.36, .76, .20], [.36, .76, .20], [.37, .74, .21], [.90, .91, .90]], ueberland: [[.74, .76, .79], [.80, .82, .84]], lkw: [[.88, .88, .88], [.16, .30, .55], [.62, .10, .08], [.12, .34, .22], [.80, .55, .10]],
  kastenwagen: [[.92, .92, .91], [.92, .92, .91], [.92, .92, .91], [.80, .60, .10], [.16, .30, .55], [.60, .62, .64]], transporter: [[.92, .92, .91], [.62, .64, .66], [.12, .20, .42], [.10, .10, .11], [.62, .07, .07]],
  sport: [[.75, .06, .05], [.90, .91, .92], [.09, .09, .10], [.12, .30, .62], [.86, .62, .06], [.42, .44, .46]], super: [[.85, .30, .03], [.80, .05, .05], [.86, .74, .06], [.36, .62, .10], [.09, .09, .10], [.90, .91, .92]], cabrio: [[.62, .07, .07], [.10, .30, .55], [.93, .93, .92], [.72, .56, .30], [.12, .28, .20]],
  motorrad: [[.10, .10, .11], [.75, .06, .05], [.10, .30, .62], [.88, .40, .05], [.20, .50, .16], [.62, .64, .66]], roller: [[.60, .78, .74], [.93, .93, .92], [.75, .06, .05], [.10, .10, .11], [.86, .74, .30]] };
export function farbeFuer(typ, z = Math.random) { const e = EIGEN[typ]; if (e) return e[Math.floor(z() * e.length)]; let q = z() * HAEUFIG.reduce((a, b) => a + b), i = 0; while ((q -= HAEUFIG[i]) > 0 && i < HAEUFIG.length - 1) i++; return FARBEN[i].map((v) => v * (.92 + .1 * z())); }

export class Auto {
  constructor(typ, farbe, x, y, z, kurs, nummer = 0) {
    Object.assign(this, { typ, farbe, x, y, z, kurs, nummer });
    this.t = TYPEN[typ]; this.vx = this.vz = this.vy = 0; this.dreh = 0;      // Geschwindigkeit in der Welt, Drehung um die Hochachse
    this.lenk = 0; this.radweg = 0; this.nick = this.roll = 0;                 // Neigung durch den Boden
    this.wipp = this.wank = 0;                                                // Neigung durch Bremsen und Kurven
    this.bremst = 0; this.licht = 0; this.gleiten = 0; this.schaden = 0; this.boden = y;
    this.sinkt = 0; this.nass = 0; this.wach = false; this.aLaengs = this.aQuer = 0; this.inLuft = false;
    this.fahrer = null; this.besetzt = false; this.aufschrift = nummer % 8; this.blinker = 0; this.blaulicht = 0; this.neigung = this.t.zweirad ? .16 : 0;      // neigung: Schräglage von Zweirädern
    this.platz = 0; this.dellen = null; this.russ = 0; this.brennt = 0; this.kaputt = 0; this.glasbruch = 0; this.gas = 0; this.hart = [];          // Schäden; hart: heftige Stöße dieser Runde
  }
  get tempo() { return Math.hypot(this.vx, this.vz); }
  // Geschwindigkeit nach vorn
  get vor() { return this.vx * Math.sin(this.kurs) + this.vz * Math.cos(this.kurs); }

  // Mehrere Kreise hintereinander decken das Auto von oben gesehen ab
  kreise() { const r = this.t.breite / 2, l = this.t.laenge / 2 - r, n = Math.max(3, Math.round(this.t.laenge / this.t.breite * 1.15)), S = Math.sin(this.kurs), C = Math.cos(this.kurs), k = []; for (let i = 0; i < n; i++) { const o = l * (1 - 2 * i / (n - 1)); k.push({ x: this.x + S * o, z: this.z + C * o, r }); } return k; }

  // e: { gas 0…1, bremse 0…1, lenk -1…1 (links positiv), hand: Handbremse }; stadt: Welt
  schritt(dt, e, stadt) {
    const n = Math.max(1, Math.ceil(dt * 120));
    this.stoss = 0;
    for (let i = 0; i < n; i++) this.teilschritt(dt / n, e, stadt);
    // Karosserie wippt weich nach
    const w = Math.min(1, dt * 7);
    this.wipp += (THREE.MathUtils.clamp(-this.aLaengs * .0065, -.05, .06) - this.wipp) * w; this.wank += (THREE.MathUtils.clamp(this.aQuer * .0075, -.075, .075) - this.wank) * w;
    this.bremst = e.bremse > 0 && !this.rueck ? 1 : 0; this.gas = this.rueck ? e.bremse : e.gas;
    if (this.t.zweirad) this.neigung += ((this.besetzt ? THREE.MathUtils.clamp(-Math.atan(this.vor * this.dreh / G) * .95, -.85, .85) : .16) - this.neigung) * Math.min(1, dt * 6);
    this.sinkt += ((this.nass ? .5 : 0) - this.sinkt) * Math.min(1, dt * 2.5);
  }

  teilschritt(dt, e, stadt) {
    const t = this.t, m = t.masse, S = Math.sin(this.kurs), C = Math.cos(this.kurs), L = t.achseV - t.achseH, a = t.achseV, b = -t.achseH;
    let vF = this.vx * S + this.vz * C, vS = this.vx * C - this.vz * S;        // nach vorn, nach links
    const art = stadt.untergrundArt(this.x, this.z), griff = this.inLuft ? 0 : art.wasser > .5 && this.boden === this.gelaende ? .45 : art.fest ? 1 : .62;
    const nass = this.nass = art.wasser > .5 && this.boden === this.gelaende ? 1 : 0;

    // Lenkung: je schneller, desto weniger Einschlag; beim Gegenlenken mehr
    const schraeg = Math.abs(vF) > 3 ? Math.atan2(vS, Math.abs(vF)) : 0;
    let voll = Math.min(.60, L * (m > 5000 ? 6 : 9.5) / (vF * vF + 1) + .05); if (e.lenk * schraeg > 0) voll = Math.min(.62, voll + Math.abs(schraeg));
    const ziel = e.lenk * voll, schnell = (Math.abs(ziel) < Math.abs(this.lenk) || ziel * this.lenk < 0 ? 4.6 : 2.7) * dt;
    this.lenk += THREE.MathUtils.clamp(ziel - this.lenk, -schnell, schnell);

    // Längs: Motor, Bremse, Luftwiderstand, Hangabtrieb
    let gas = e.gas, bremse = e.bremse, kraft = 0;
    if (vF > .6 || (gas > 0 && vF > -.4)) this.rueck = false; else if (bremse > 0) this.rueck = true;
    if (this.rueck) { [gas, bremse] = [vF > .3 ? 0 : -bremse, gas]; }
    const P = t.kraft * 1750 * (1 - Math.min(.92, Math.max(0, this.schaden - .35) * 1.5)), haft = (t.zweirad ? 10.2 : t.masse > 5000 ? 6.6 : 9.3) * griff, cw = t.kraft * 1750 / Math.pow(t.vmax || 50, 3), zieht = t.masse > 5000 ? 2.2 : t.kraft > 200 ? 8.4 : t.zweirad ? 7.4 : 6.4;
    if (gas > 0) kraft = gas * Math.min(m * zieht * Math.min(1, griff + .1), P / Math.max(3, Math.abs(vF)));
    else if (gas < 0) kraft = vF > (t.zweirad ? -2.5 : -9) ? gas * m * Math.min(4, zieht) * griff : 0;
    let brems = bremse * m * haft * .98 + (gas === 0 ? m * (.35 + Math.min(.5, Math.abs(vF) * .05)) : m * .12);
    if (e.hand) brems += m * haft * .42;
    if (nass) { brems += m * (1.5 + Math.abs(vF) * .9); kraft *= .5; }
    if (!art.fest && !nass) brems += m * Math.min(1.2, Math.abs(vF) * .05);
    let aF = this.inLuft ? 0 : kraft / m - cw * vF * Math.abs(vF) / m - G * Math.sin(this.nick);
    const halt = this.inLuft ? 0 : brems / m * dt; let neu = vF + aF * dt;
    neu = Math.abs(neu) <= halt ? 0 : neu - Math.sign(neu) * halt;
    this.aLaengs = (neu - vF) / dt; vF = neu;

    // Quer: Vorder- und Hinterreifen halten die Spur, bis sie rutschen
    if (!this.inLuft) {
      const N = G * m / 2, laengs = Math.min(.9, Math.abs(kraft - Math.sign(vF || 1) * bremse * m * haft) / (m * 9.5)), rest = Math.sqrt(1 - laengs * laengs * .75);
      const av = Math.atan2(vS + a * this.dreh, Math.abs(vF) + .3) - this.lenk * Math.sign(vF || 1), ah = Math.atan2(vS - b * this.dreh, Math.abs(vF) + .3);
      const Fv = -Math.tanh(av * 8.5) * 1.12 * griff * N, Fh = -Math.tanh(ah * 10) * (e.hand ? .42 : 1.24 * rest) * griff * N;
      const quer = (Fv * Math.cos(this.lenk) + Fh) / m;
      vS += (quer - G * Math.sin(this.roll) * .5) * dt;
      this.dreh += (a * Fv * Math.cos(this.lenk) - b * Fh) / (m * (t.traeg || 1.75)) * dt;
      this.aQuer = quer;
      this.gleiten = Math.max(0, Math.min(1, (Math.abs(ah) - .16) * 3)) * Math.min(1, Math.hypot(vF, vS) / 6);
      if (bremse > .9 && Math.abs(vF) > 9) this.gleiten = Math.max(this.gleiten, .35);
      // Beim Rangieren rollen die Räder ohne Schlupf
      const f = THREE.MathUtils.clamp((Math.abs(vF) - 1.2) / 3, 0, 1);
      if (f < 1) { const w = vF * Math.tan(this.lenk) / L; this.dreh += (w - this.dreh) * (1 - f) * Math.min(1, dt * 40); vS += (w * b - vS) * (1 - f) * Math.min(1, dt * 40); }
      this.dreh *= 1 - .25 * dt;
    }
    // zurück in Weltrichtungen; die Drehung des Autos ändert die Bewegungsrichtung nicht von selbst
    this.vx = vF * S + vS * C; this.vz = vF * C - vS * S;
    this.kurs += this.dreh * dt; this.x += this.vx * dt; this.z += this.vz * dt; this.radweg += vF * dt / t.rad * (e.hand ? .2 : 1);
    const rand = 6;                               // Kartenrand
    this.x = THREE.MathUtils.clamp(this.x, KARTE.links + rand, KARTE.links + KARTE.breit - rand); this.z = THREE.MathUtils.clamp(this.z, -(KARTE.unten + KARTE.hoch - rand), -(KARTE.unten + rand));

    this.stosse(stadt);
    this.aufBoden(dt, stadt);
  }

  // Rückstoß an einem Berührungspunkt. nx/nz zeigt vom Hindernis weg; anderer = zweites Auto oder nichts
  rueckstoss(px, pz, nx, nz, anderer) {
    const rx = px - this.x, rz = pz - this.z, m1 = 1 / this.t.masse, i1 = m1 / (this.t.traeg || 1.75);
    let vx = this.vx + this.dreh * rz, vz = this.vz - this.dreh * rx, m2 = 0, i2 = 0, qx = 0, qz = 0;
    if (anderer) { m2 = 1 / anderer.t.masse; i2 = m2 / (anderer.t.traeg || 1.75); qx = px - anderer.x; qz = pz - anderer.z; vx -= anderer.vx + anderer.dreh * qz; vz -= anderer.vz - anderer.dreh * qx; }
    const vn = vx * nx + vz * nz; if (vn >= 0) return 0;
    const k1 = rz * nx - rx * nz, k2 = qz * nx - qx * nz, j = -1.22 * vn / (m1 + m2 + k1 * k1 * i1 + k2 * k2 * i2);
    const tx = -nz, tz = nx, vt = vx * tx + vz * tz, l1 = rz * tx - rx * tz, l2 = qz * tx - qx * tz;
    const jt = THREE.MathUtils.clamp(-vt / (m1 + m2 + l1 * l1 * i1 + l2 * l2 * i2), -j * .25, j * .25), X = nx * j + tx * jt, Z = nz * j + tz * jt;
    this.vx += X * m1; this.vz += Z * m1; this.dreh += (rz * X - rx * Z) * i1;
    if (anderer) { anderer.vx -= X * m2; anderer.vz -= Z * m2; anderer.dreh -= (qz * X - qx * Z) * i2; anderer.wach = true; }
    this.stoss = Math.max(this.stoss, -vn); if (anderer) anderer.stoss = Math.max(anderer.stoss || 0, -vn);
    if (-vn > 1.8) { const s = -vn * (anderer ? 2 * m1 / (m1 + m2) : 1); this.hart.push([px, pz, nx, nz, s, anderer]); if (anderer) anderer.hart.push([px, pz, -nx, -nz, -vn * 2 * m2 / (m1 + m2), this]); }
    return -vn;
  }

  // Nachläufer (hinterer Teil eines Gelenkbusses): hängt mit der Kupplung am Vorderwagen, seine Achse läuft dem Gelenk hinterher
  folge(dt, stadt) {
    const z = this.zug, t = this.t, um = (w) => Math.atan2(Math.sin(w), Math.cos(w)), jx = z.x + Math.sin(z.kurs) * z.t.kupplung, jz = z.z + Math.cos(z.kurs) * z.t.kupplung; let k = z.kurs;
    if (dt > 0) { const hx = this.x + Math.sin(this.kurs) * t.achseH, hz = this.z + Math.cos(this.kurs) * t.achseH; k = Math.atan2(jx - hx, jz - hz); const d = um(z.kurs - k); if (Math.abs(d) > .92) k = z.kurs - Math.sign(d) * .92; }
    const S = Math.sin(k), C = Math.cos(k), x = jx - S * t.deichsel, y = jz - C * t.deichsel;
    if (dt > 0) { this.vx = (x - this.x) / dt; this.vz = (y - this.z) / dt; this.dreh = THREE.MathUtils.clamp(um(k - this.kurs) / dt, -2, 2); this.radweg += (this.vx * S + this.vz * C) * dt / t.rad; }
    this.x = x; this.z = y; this.kurs = k; this.knick = um(z.kurs - k); if (!dt) this.y = z.y;
    for (const n of ['bremst', 'licht', 'blinker', 'wipp', 'wank', 'besetzt', 'gleiten', 'sinkt']) this[n] = z[n]; this.aufBoden(dt || 1, stadt); if (!dt) this.vy = 0;
  }

  // Aus einem heftigen Stoß wird eine Beule: Ort im Auto, Tiefe nach Wucht. staerke = Tempoänderung in m/s
  beule(px, pz, nx, nz, staerke, hoehe = .55) {
    if (staerke < 1.8) return false; if (!this.platz) { this.platz = Auto.freierPlatz(this); if (!this.platz) return false; }
    const S = Math.sin(this.kurs), C = Math.cos(this.kurs), X = px - this.x, Z = pz - this.z, t = this.t, halb = t.breite / 2, lang = t.laenge / 2, q = THREE.MathUtils.clamp(X * C - Z * S, -halb, halb), l = THREE.MathUtils.clamp(X * S + Z * C, -lang, lang), tief = Math.min(t.masse > 5000 ? .16 : .42, (staerke - 1.2) * .034);
    const D = this.dellen ||= []; let alt = D.find((d) => Math.hypot(d[0] - q, d[2] - l) < .42); if (alt) alt[3] = Math.min(.46, alt[3] + tief * .5); else if (D.length < 8) D.push([q, hoehe, l, tief]); else { D.sort((a, b) => b[3] - a[3]); alt = D[7]; if (alt[3] < tief) D[7] = [q, hoehe, l, tief]; }
    this.schaden = Math.min(1, this.schaden + Math.max(0, staerke - 2) * (t.masse > 5000 ? .010 : .024));
    if (staerke > 3) { const vorn = l > lang * .72, hinten = l < -lang * .72; if (vorn || hinten) { if (q > -.35) this.kaputt |= vorn ? 1 : 4; if (q < .35) this.kaputt |= vorn ? 2 : 8; } }
    if (staerke > 5) this.glasbruch = Math.min(1, this.glasbruch + staerke * .045); this.schreibeSchaden(); return true;
  }
  schreibeSchaden() {
    if (!this.platz) return; const d = dellenBild.image.data, o = (this.platz - 1) * 36; d[o] = this.russ; d[o + 1] = this.kaputt; d[o + 2] = this.glasbruch; d[o + 3] = 0;
    for (let i = 0; i < 8; i++) { const q = this.dellen?.[i]; for (let k = 0; k < 4; k++) d[o + 4 + i * 4 + k] = q ? q[k] : 0; } dellenBild.needsUpdate = true;
  }
  static plaetze = new Array(SCHADEN_PLAETZE).fill(null);
  static freierPlatz(a) { const l = Auto.plaetze; let i = l.indexOf(null); if (i < 0) { let w = -1; l.forEach((b, k) => { const d = Math.hypot(b.x - a.x, b.z - a.z) - (b.schaden > .5 ? 60 : 0); if (d > w && !b.wach) { w = d; i = k; } }); if (i < 0) return 0; l[i].repariere(); } l[i] = a; return i + 1; }
  repariere() { if (this.platz) Auto.plaetze[this.platz - 1] = null; this.platz = 0; this.dellen = null; this.schaden = this.russ = this.brennt = this.kaputt = this.glasbruch = 0; }

  stosse(stadt) {
    if (this.tempo < .05 && !this.wach) return;
    for (const k of this.kreise()) {
      stadt.moebel?.ramme(this, k);
      const f = stadt.hindernisse.schiebe(k.x, -k.z, k.r, this.y + .22, this.y + 1.25);
      const dx = f.x - k.x, dz = -f.y - k.z;
      if (!f.nx && !f.ny) continue;
      this.x += dx; this.z += dz;
      this.rueckstoss(k.x - f.nx * k.r, k.z + f.ny * k.r, f.nx, -f.ny, null);
    }
  }

  aufBoden(dt, stadt) {
    const t = this.t, S = Math.sin(this.kurs), C = Math.cos(this.kurs), s = t.spur || .28, h = (l, q) => stadt.untergrund(this.x + S * l + C * q, this.z + C * l - S * q, this.y);
    const vl = h(t.achseV, s), vr = h(t.achseV, -s), hl = h(t.achseH, s), hr = h(t.achseH, -s), L = t.achseV - t.achseH;
    const ziel = Math.max((vl + vr + hl + hr) / 4, (Math.max(vl, vr) + Math.max(hl, hr)) / 2 - .12);
    const f = this.y + this.vy * dt - .5 * G * dt * dt;
    this.gelaende = stadt.hoehe(this.x, this.z);
    if (f > ziel + .015) {                        // Sprung über eine Kuppe
      this.y = f; this.vy -= G * dt; this.inLuft = f > ziel + .16;
    } else {
      if (this.inLuft && this.vy < -2.5) this.stoss = Math.max(this.stoss, -this.vy * .7);
      const v = THREE.MathUtils.clamp((ziel - this.y) / dt, -14, 9);
      this.vy = this.inLuft ? 0 : this.vy + (v - this.vy) * Math.min(1, dt * 18); this.y = ziel; this.inLuft = false;
    }
    if (this.y - this.gelaende > .5 && !this.inLuft) this.boden = ziel; else this.boden = this.gelaende;
    const w = this.inLuft ? dt * 1.2 : Math.min(1, dt * 16);
    this.nick += (Math.atan2((vl + vr - hl - hr) / 2, L) - this.nick) * w; this.roll += ((t.zweirad ? 0 : Math.atan2((vl + hl - vr - hr) / 2, 2 * s)) - this.roll) * w;
  }

  // Lage im Raum: erst Boden, dann das Wippen der Karosserie
  matrix(ziel, wippen) {
    const e = Auto.e ||= new THREE.Euler(0, 0, 0, 'YXZ'), q = Auto.q ||= new THREE.Quaternion(), p = Auto.p ||= new THREE.Vector3(), g = Auto.g ||= new THREE.Vector3();
    e.set(-this.nick + (wippen ? this.wipp : 0), this.kurs, this.roll + (this.t.zweirad ? this.neigung : wippen ? this.wank : 0));
    const f = Math.min(1, this.groesse ?? 1);
    return ziel.compose(p.set(this.x, this.y - this.sinkt, this.z), q.setFromEuler(e), g.set(f, f, f));
  }
}

// ---------- Alle Autos der Stadt ----------
const NAH = 75, FERN = 900, MAX_NAH = 40, MAX_FERN = 420, SCHATTEN = 300;
const SELTEN = new Set(['taxi', 'polizei', 'rettung', 'muell', 'bus', 'gelenkbus', 'gelenkheck', 'ueberland', 'lkw', 'motorrad', 'roller', 'super', 'pickup']);

export class Fuhrpark {
  constructor(stadt) {
    this.stadt = stadt; this.autos = []; this.lose = []; this.gruppe = new THREE.Group(); this.arten = {}; this.zellen = new Map(); this.nummer = 0;
    this.schatten = new AutoSchatten(SCHATTEN); this.gruppe.add(this.schatten.netz);
    const raeder = [rad(true), rad(false)], rm = radMaterial();
    const netz = (geo, mat, anzahl) => {
      const g = new THREE.BufferGeometry(); for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v); g.setIndex(geo.index);
      const farbe = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 3), 3), info = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4), mehr = new THREE.InstancedBufferAttribute(new Float32Array(anzahl * 4), 4);
      g.setAttribute('iFarbe', farbe); g.setAttribute('iInfo', info); g.setAttribute('iMehr', mehr);
      const n = new THREE.InstancedMesh(g, mat, anzahl); n.frustumCulled = false; n.renderOrder = 2; n.count = 0; n.visible = false;
      for (const a of [farbe, info, mehr, n.instanceMatrix]) a.setUsage(THREE.DynamicDrawUsage);
      this.gruppe.add(n); return { n, farbe, info, mehr, max: anzahl };
    };
    for (const typ of Object.keys(TYPEN)) {
      const m = autoMaterial(typ), s = SELTEN.has(typ);
      this.arten[typ] = { nah: netz(karosserie(typ, true), m, s ? 16 : MAX_NAH), fern: netz(karosserie(typ, false), m, s ? 60 : MAX_FERN) };
    }
    this.radNah = netz(raeder[0], rm, 60 * 4); this.radFern = netz(raeder[1], rm, 1400);
  }
  kennt(typ) { return !!TYPEN[typ]; }
  typ(typ) { return TYPEN[typ]; }

  // lose = gehört zu keinem Parkplatz, wird also bewegt oder steht im Weg
  neu(typ, farbe, x, z, kurs, hoehe = 1e9, geparkt = false) {
    const y = hoehe > 1e8 ? this.stadt.untergrund(x, z, 1e9) : hoehe, a = new Auto(typ, farbe || farbeFuer(typ), x, y, z, kurs, this.nummer++ % 8);
    a.aufBoden(1, this.stadt); a.vy = 0; this.autos.push(a); if (!geparkt) this.lose.push(a); a.geparkt = geparkt; this.eintragen(a);
    if (a.t.wagen) { const b = a.wagen = new Auto(a.t.wagen, a.farbe, x, y, z, kurs, a.nummer); b.zug = a; b.knick = 0; Object.defineProperty(b, 'fahrer', { get: () => a.fahrer, set() {} }); b.folge(0, this.stadt); this.autos.push(b); this.eintragen(b); }
    return a;
  }
  eintragen(a) { const k = a.feld = Fuhrpark.feld(a.x, a.z); let l = this.zellen.get(k); if (!l) this.zellen.set(k, l = []); l.push(a); }
  entferne(a) { if (a.wagen) { const b = a.wagen; a.wagen = null; this.entferne(b); } a.repariere(); a.weg = true; for (const l of [this.autos, this.lose, this.zellen.get(a.feld) || []]) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); } }
  // Ein geparktes Auto, das bewegt wurde, zählt ab jetzt zu den losen
  wecke(a) { a = a.zug || a; a.wach = true; if (a.geparkt) { a.geparkt = false; this.lose.push(a); } }

  // Geparkte Autos: am Straßenrand und auf den eingezeichneten Stellplätzen
  parken(netz, plaetze = []) {
    let saat = 4711; const z = () => (saat = (saat * 16807) % 2147483647) / 2147483647, S = this.stadt;
    const arten = [['kompakt', 27], ['kleinwagen', 17], ['kombi', 18], ['limousine', 11], ['suv', 14], ['transporter', 4], ['kastenwagen', 3], ['cabrio', 1.6], ['sport', 1.4], ['pickup', 1], ['super', .25], ['motorrad', 1.6], ['roller', 1.6]], summe = arten.reduce((s, a) => s + a[1], 0);
    const alle = [...netz.parkplaetze()]; for (const p of plaetze) if (z() < .44) alle.push({ ...p, kurs: p.kurs + (z() < .3 && p.lang < 5.6 ? Math.PI : 0), eng: true });
    for (const o of alle) {
      let q = z() * summe, typ = 'kompakt'; for (const [n, w] of arten) if ((q -= w) < 0) { typ = n; break; }
      const t = TYPEN[typ], kurs = o.kurs + (z() - .5) * .05 + (t.zweirad ? .5 : 0), x = o.x, y = o.y; if (S.bruecken.hoehe(x, y, 1e9) > -1e8 || S.untergrundArt(x, -y).wasser > .2) continue;
      const g = S.boden.hoehe(x, y), s = Math.sin(kurs), c = Math.cos(kurs), l = t.laenge / 2 - .8;
      if ([l, 0, -l].some((v) => { const f = S.hindernisse.schiebe(x + s * v, y - c * v, t.breite / 2 + .06, g + .2, g + 1.6); return f.nx || f.ny || Math.abs(S.boden.hoehe(x + s * v, y - c * v) - g) > .9; })) continue;
      let frei = true; this.inDerNaehe(x, -y, 9, (a) => { const d = Math.hypot(a.x - x, a.z + y); if (d < (o.eng && a.eng ? 2.2 : (a.t.laenge + t.laenge) / 2 + .5)) frei = false; }); if (!frei) continue;
      const neu = this.neu(typ, farbeFuer(typ, z), x, -y, kurs, 1e9, true); if (neu) neu.eng = o.eng;
    }
  }

  static feld(x, z) { return Math.floor(x / 50) * 4096 + Math.floor(z / 50); }
  umziehen(a) { const k = Fuhrpark.feld(a.x, a.z); if (k === a.feld) return; const l = this.zellen.get(a.feld), i = l ? l.indexOf(a) : -1; if (i >= 0) l.splice(i, 1); let n = this.zellen.get(k); if (!n) this.zellen.set(k, n = []); n.push(a); a.feld = k; }
  inDerNaehe(x, z, umkreis, tu) {
    const a = Math.floor((x - umkreis) / 50), b = Math.floor((x + umkreis) / 50), c = Math.floor((z - umkreis) / 50), d = Math.floor((z + umkreis) / 50);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const l = this.zellen.get(i * 4096 + j); if (l) for (const q of l) tu(q); }
  }

  // Nachläufer mitziehen; stößt er an eine Wand, bremst das den ganzen Zug
  nachziehen(a, dt) {
    const b = a.wagen; b.stoss = 0; b.folge(dt, this.stadt); const x = b.x, z = b.z, vx = b.vx, vz = b.vz; b.wach = true; b.stosse(this.stadt); b.wach = false;
    if (b.x !== x || b.z !== z) { a.x += (b.x - x) * .6; a.z += (b.z - z) * .6; a.vx += (b.vx - vx) * .5; a.vz += (b.vz - vz) * .5; a.stoss = Math.max(a.stoss, b.stoss); } this.umziehen(b);
  }

  // Autos stoßen sich gegenseitig an; angestoßene Autos rollen aus
  schritt(dt, eigenes) {
    const leer = { gas: 0, bremse: 0, lenk: 0, hand: true }, wach = this.lose.filter((a) => a.wach || a === eigenes);
    for (const a of wach) {
      if (a !== eigenes) { a.schritt(dt, a.steuer || leer, this.stadt); if (a.tempo < .08 && Math.abs(a.dreh) < .05 && !a.inLuft) { a.wach = false; a.vx = a.vz = a.dreh = 0; } }
      this.umziehen(a); if (a.wagen) this.nachziehen(a, dt);
    }
    for (const a of [...wach]) if (a.wagen) wach.push(a.wagen);
    for (const a of wach) {
      const nah = [], R = a.t.laenge / 2; this.inDerNaehe(a.x, a.z, R + 6.5, (b) => { if (b !== a && b !== a.wagen && b !== a.zug && Math.abs(b.y - a.y) < 1.9 && Math.hypot(b.x - a.x, b.z - a.z) < R + b.t.laenge / 2 + .3) nah.push(b); });
      for (const b of nah) {
        if ((b.wach || b === eigenes) && wach.indexOf(b) >= 0 && wach.indexOf(b) < wach.indexOf(a)) continue;
        let tief = 0, nx = 0, nz = 0, px = 0, pz = 0;
        for (const p of a.kreise()) for (const q of b.kreise()) {
          const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz) || .01, t = p.r + q.r - d;
          if (t > tief) { tief = t; nx = dx / d; nz = dz / d; px = q.x + nx * q.r; pz = q.z + nz * q.r; }
        }
        if (!tief) continue; this.wecke(b);
        const f = b.t.masse / (a.t.masse + b.t.masse); a.x += nx * tief * f; a.z += nz * tief * f; b.x -= nx * tief * (1 - f); b.z -= nz * tief * (1 - f);
        const v = [a, b].map((c) => c.zug && [c, c.vx, c.vz, c === a ? nx * tief * f : -nx * tief * (1 - f), c === a ? nz * tief * f : -nz * tief * (1 - f)]); a.rueckstoss(px, pz, nx, nz, b); this.umziehen(b);
        for (const q of v) if (q) { const [c, vx, vz, dx, dz] = q, g = c.t.masse / c.zug.t.masse * .8; c.zug.vx += (c.vx - vx) * g; c.zug.vz += (c.vz - vz) * g; c.zug.x += dx * .5; c.zug.z += dz * .5; }      // der Stoß geht über das Gelenk auf den Vorderwagen
      }
    }
  }

  // Welche Autos sieht man? Nah genau, fern einfach
  zeichne(kamera) {
    const M = Fuhrpark.M ||= [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()], liste = [], c = kamera.position;
    this.inDerNaehe(c.x, c.z, FERN, (a) => { const d = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z); if (d < FERN && !a.unsichtbar) liste.push([d, a]); });
    liste.sort((p, q) => p[0] - q[0]);
    // Nur was im Blickfeld liegt, muss gezeichnet werden
    const e = kamera.matrixWorld.elements, vx = -e[8], vy = -e[9], vz = -e[10], grenze = Math.cos(Math.min(1.5, Math.atan(Math.tan(kamera.fov * Math.PI / 360) * Math.hypot(1, kamera.aspect)) + .03));
    const zahl = {}; for (const t in this.arten) zahl[t] = [0, 0]; let rn = 0, rf = 0, sn = 0;
    for (const [d, a] of liste) {
      if (d > 14 && (a.x - c.x) * vx + (a.y - c.y) * vy + (a.z - c.z) * vz < grenze * d - 13) continue;
      const z = zahl[a.typ], art = this.arten[a.typ], nah = d < (a.t.bus ? 110 : NAH) && z[0] < art.nah.max, w = nah ? art.nah : art.fern, i = z[nah ? 0 : 1], t = a.t;
      if (i >= w.max) continue; z[nah ? 0 : 1]++;
      a.groesse = d > FERN - 120 ? (FERN - d) / 120 : 1;
      a.matrix(M[0], true); w.n.setMatrixAt(i, M[0]); w.farbe.setXYZ(i, ...a.farbe); w.info.setXYZW(i, a.bremst, a.nummer, a.y, a.licht); w.mehr.setXYZW(i, a.platz, a.blinker, t.haengt ? a.knick : a.blaulicht, a.besetzt ? a.aufschrift : -1 - a.aufschrift);
      a.matrix(M[1], false);
      if (sn < SCHATTEN && !a.inLuft && d < 620) { this.schatten.netz.setMatrixAt(sn, M[1]); this.schatten.masse.setXYZW(sn++, t.breite / 2 * (t.zweirad ? .55 : 1), t.laenge / 2, t.zweirad && !a.besetzt ? 1.0 : t.hoehe, t.zweirad ? .75 : t.seite && t.haus ? t.seite[0][1] : t.hoehe * .9); }
      if (d < 420) for (const v of t.haengt ? [0] : [1, 0]) for (const s of [1, -1]) {
        const g = nah ? this.radNah : this.radFern, k = nah ? rn : rf; if (k >= g.max) continue; if (nah) rn++; else rf++;
        const lenk = v ? a.lenk : 0, R = t.rad, B = t.radbreit || 1;
        M[2].makeRotationY(lenk + (s < 0 ? Math.PI : 0)); M[3].makeRotationX((s < 0 ? -1 : 1) * a.radweg); M[2].multiply(M[3]);
        const e = M[2].elements; for (const q of [0, 1, 2]) e[q] *= B; for (const q of [4, 5, 6, 8, 9, 10]) e[q] *= R; e[12] = s * t.spur; e[13] = R; e[14] = v ? t.achseV : t.achseH;
        M[2].premultiply(t.zweirad ? M[0] : M[1]); g.n.setMatrixAt(k, M[2]); g.info.setXYZW(k, 0, 0, a.y, 0); g.mehr.setXYZW(k, 0, t.zweirad || t.kraft > 200 && t.masse < 3000 ? 1 : t.masse > 5000 ? 2 : 0, 0, 0);
      }
    }
    const fertig = (w, n) => { w.n.count = n; w.n.visible = n > 0; if (n) w.n.instanceMatrix.needsUpdate = w.farbe.needsUpdate = w.info.needsUpdate = w.mehr.needsUpdate = true; };
    for (const t in this.arten) { fertig(this.arten[t].nah, zahl[t][0]); fertig(this.arten[t].fern, zahl[t][1]); }
    fertig(this.radNah, rn); fertig(this.radFern, rf);
    this.schatten.netz.count = sn; this.schatten.netz.instanceMatrix.needsUpdate = this.schatten.masse.needsUpdate = true;
  }
}
