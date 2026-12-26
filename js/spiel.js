// Das Spiel: Figur laufen lassen, in Autos ein- und aussteigen, Kamera, Ziele und Anzeigen.
import * as THREE from '../bibliothek/three.module.min.js';
import { KARTE } from './gemeinsam.js';
import { Karte, KleineKarte, GrosserPlan, ORTE, ZOB } from './karte.js';
import { Verkehr } from './verkehr.js';
import { farbeFuer } from './auto.js';
import { Geschehen } from './geschehen.js';

const wickel = (w) => Math.atan2(Math.sin(w), Math.cos(w));                 // Winkel auf -180° bis 180° bringen
const weich = (tempo, dt) => 1 - Math.exp(-tempo * dt);
const kursAus = (grad) => Math.PI - grad * Math.PI / 180;                   // Kompass → Drehung in der 3D-Welt
const kompass = (w) => Math.atan2(Math.sin(w), -Math.cos(w));
const LAUF = { gehen: 1.5, laufen: 3.4, rennen: 6.6, waten: 1.5 };

export class Spiel {
  constructor(welt, eingabe, ton, teile) {
    Object.assign(this, { welt, ein: eingabe, ton, teile });
    this.p = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, kurs: 0, luft: false, sinkt: 0 };        // die Figur
    this.auto = null; this.blick = { w: 0, n: -.12 }; this.zoom = 1; this.weg = 4; this.wackel = 0; this.zeit = 0;
    this.auge = new THREE.Vector3(); this.karte = new Karte(welt.kartenBild, welt.netz, welt.hindernisse, welt.plan);
    this.klein = new KleineKarte(teile.plan, this.karte); this.gross = new GrosserPlan(teile.grossePlan, this.karte, (x, y, name) => this.setzeZiel(x, y, name));
    this.verkehr = new Verkehr(welt.netz, welt, welt.fuhrpark, { zahl: welt.handy ? 24 : 46 }); this.verkehr.farbe = farbeFuer; welt.verkehr = this.verkehr; this.geschehen = new Geschehen(this);
    this.laeuft = false; this.fahrt = null; this.strasse = ''; this.anders = 0; this.naechsteSuche = 0;
  }

  // Neues Spiel: immer zu Fuß am Busbahnhof
  beginne() { this.auto = null; this.springe(ZOB.x, ZOB.y, ZOB.kurs); }

  // An einen Ort springen: nächste passende Straße suchen und dort hinstellen
  springe(x, y, kurs = null) {
    const s = this.karte.strasseBei(x, y, 4, (q) => !this.auto || q.navi); let ost = x, nord = y;
    if (s && (this.auto || kurs === null)) { ost = s.x; nord = s.y; }
    const w = kurs === null || this.auto ? Math.PI - (s ? s.kurs : 0) : kursAus(kurs), a = this.auto;
    if (a) { Object.assign(a, { x: ost, z: -nord, y: this.welt.untergrund(ost, -nord, 1e9), kurs: w, vx: 0, vz: 0, vy: 0, dreh: 0, wach: true }); a.aufBoden(1, this.welt); a.vy = 0; this.welt.fuhrpark.umziehen(a); }
    const f = this.welt.hindernisse.schiebe(ost, nord, .35, this.welt.untergrund(ost, -nord, 1e9), this.welt.untergrund(ost, -nord, 1e9) + 1.8);
    Object.assign(this.p, { x: f.x, z: -f.y, vx: 0, vz: 0, vy: 0, kurs: w }); this.p.y = this.welt.untergrund(this.p.x, this.p.z, 1e9);
    this.blick.w = w; this.blick.n = a ? -.16 : -.10; this.auge.set(0, -1e6, 0); this.naechsteSuche = 0; this.verkehr.fuelle(ost, nord); this.welt.leute?.fuelle(ost, nord);
  }

  setzeZiel(x, y, name = '') {
    const o = this.ort, s = this.karte.strasseBei(x, y, 2); this.ziel = { x, y, name: name || (s && s.ab < 40 && s.e.name) || this.karte.teilBei(x, y) || 'Ziel' };
    this.route = this.karte.route(o.x, o.y, x, y); this.fahrt = { start: this.zeit, weg: 0, x: o.x, y: o.y };
    this.zeigePlan(); this.teile.zielGesetzt(this.ziel, this.routeLaenge());
  }
  loescheZiel() { this.ziel = this.route = this.fahrt = null; this.zeigePlan(); this.teile.zielGesetzt(null); }
  routeLaenge() { let l = 0; const r = this.route; if (r) for (let i = 1; i < r.length; i++) l += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); return l; }
  zeigePlan() { const o = this.ort; this.gross.zeigt = { spieler: { x: o.x, y: o.y, kurs: kompass(this.auto ? this.auto.kurs : this.p.kurs) }, ziel: this.ziel, route: this.route }; this.gross.male(); }
  get ort() { const q = this.auto || this.p; return { x: q.x, y: -q.z }; }

  // ---------- eine Runde ----------
  schritt(dt) {
    this.zeit += dt; this.ein.gamepad(dt);
    const e = this.ein; this.umsehen(dt);
    if (e.nimm('KeyE') | e.nimm('KeyF') | e.nimm('Enter')) this.auto ? this.aussteigen() : this.einsteigen();
    if (e.nimm('KeyR')) { const o = this.ort; this.springe(o.x, o.y); this.teile.melde('Zurück auf die Straße gestellt'); }
    if (e.nimm('KeyC')) this.zoom = this.zoom > 1.2 ? .75 : this.zoom < .9 ? 1 : 1.5;
    const G = this.geschehen, vorher = this.auto && [this.auto.vx, this.auto.vz]; if (this.auto) this.imAuto(dt); else if (!G.liegt) this.zuFuss(dt); else { e.nimm('Space'); this.teile.hinweis(null); this.ton.fahrt(false, 0, 0, 0, false, dt); }
    const q = this.auto || this.p, k = this.welt.kamera.position, b = this.blick, blick = { x: q.x, y: -q.z, h: k.y, dx: Math.sin(b.w), dy: -Math.cos(b.w), vx: q.vx, vy: -q.vz };
    this.verkehr.schritt(dt, this.auto, blick); this.welt.fuhrpark.schritt(dt, this.auto); this.welt.moebel.bewege(dt, q.x, -q.z); this.welt.leute?.schritt(dt, blick, this.auto);
    const a = this.auto; if (a) {
      const s = a.stoss; if (s > 1.2) this.wackel = Math.min(1, this.wackel + s / 16);
      if (a.t.zweirad && s > 5.5) { this.auto = null; a.besetzt = false; this.letztes = a; Object.assign(this.p, { x: a.x, y: a.y + .7, z: a.z, vx: vorher[0], vz: vorher[1], kurs: a.kurs }); this.teile.wechsel(false); G.verletze((s - 4) * 5); if (!G.umwerfen(vorher[0] * .8, 2.4 + s * .12, vorher[1] * .8, s)) this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = true; }        // vom Motorrad gestürzt
    }
    G.schritt(dt);
    e.neu.clear(); this.kamera(dt); this.anzeigen(dt);
  }

  umsehen() {
    const e = this.ein, b = this.blick; b.w = wickel(b.w - e.dx); b.n = Math.max(-1.25, Math.min(.85, b.n - e.dy)); this.zoom = Math.max(.6, Math.min(2.6, this.zoom * Math.exp(e.rad * .12))); e.dx = e.dy = e.rad = 0;
  }

  zuFuss(dt) {
    const p = this.p, e = this.ein, w = this.welt, g = e.gehen, l = Math.hypot(g.vor, g.seit), S = Math.sin(this.blick.w), C = Math.cos(this.blick.w);
    const boden = w.hoehe(p.x, p.z), nass = !p.luft && p.y - boden < .5 && w.untergrundArt(p.x, p.z).wasser;
    const rennt = e.an('ShiftLeft', 'ShiftRight') || g.voll; let tempo = l < .08 ? 0 : rennt ? LAUF.rennen : g.weich ? LAUF.gehen + (LAUF.laufen - LAUF.gehen) * Math.max(0, l - .35) / .65 : LAUF.laufen; if (nass) tempo = Math.min(tempo, LAUF.waten);
    const dx = l ? (g.vor * S - g.seit * C) / l : 0, dz = l ? (g.vor * C + g.seit * S) / l : 0, f = weich(p.luft ? 1.6 : 10, dt);
    p.vx += (dx * tempo - p.vx) * f; p.vz += (dz * tempo - p.vz) * f; if (!tempo && Math.hypot(p.vx, p.vz) < .05) p.vx = p.vz = 0;
    if (tempo) p.kurs = wickel(p.kurs + wickel(Math.atan2(dx, dz) - p.kurs) * weich(11, dt));
    p.x += p.vx * dt; p.z += p.vz * dt;
    // Wände, Bäume, Autos
    const r = .30, s = w.hindernisse.schiebe(p.x, -p.z, r, p.y + .05, p.y + 1.75); p.x = s.x; p.z = -s.y;
    if (s.nx || s.ny) { const v = p.vx * s.nx - p.vz * s.ny; if (v < 0) { p.vx -= v * s.nx; p.vz += v * s.ny; } }
    w.fuhrpark.inDerNaehe(p.x, p.z, 5, (a) => {
      if (Math.abs(a.x - p.x) > 5 || Math.abs(a.z - p.z) > 5 || p.y > a.y + a.t.hoehe || p.y < a.y - 1.7) return;
      const q = Math.sin(a.kurs), k = Math.cos(a.kurs), X = p.x - a.x, Z = p.z - a.z, vor = X * q + Z * k, quer = X * k - Z * q, L = a.t.laenge / 2 + r - .05, B = a.t.breite / 2 + r - .05;
      if (Math.abs(vor) >= L || Math.abs(quer) >= B) return;
      const tv = L - Math.abs(vor), tq = B - Math.abs(quer); let nv = vor, nq = quer; if (tv < tq) nv = Math.sign(vor || 1) * L; else nq = Math.sign(quer || 1) * B;
      p.x = a.x + q * nv + k * nq; p.z = a.z + k * nv - q * nq;
    });
    p.x = Math.max(KARTE.links + 4, Math.min(KARTE.links + KARTE.breit - 4, p.x)); p.z = Math.max(-(KARTE.unten + KARTE.hoch - 4), Math.min(-(KARTE.unten + 4), p.z));
    // Springen und Fallen
    const h = w.untergrund(p.x, p.z, p.y); if (e.nimm('Space') && !p.luft && !nass) { p.vy = 5.1; p.luft = true; }
    if (p.luft || p.y - h > .45) { p.luft = true; p.vy -= 14.5 * dt; p.y += p.vy * dt; if (p.y <= h && p.vy <= 0) { p.y = h; const v = -p.vy; if (v > 4) this.ton.schritt(0, 7); p.vy = 0; p.luft = false; this.geschehen.sturz(v); if (this.geschehen.liegt) return; } } else p.y = h > p.y ? h : p.y + (h - p.y) * weich(24, dt);
    p.sinkt += ((nass ? .82 : 0) - p.sinkt) * weich(3.5, dt);
    const v = Math.hypot(p.vx, p.vz), fig = w.figur; if (fig.bewege(dt, nass ? v * .9 : v, p.luft)) this.ton.schritt(nass ? 2 : w.untergrundArt(p.x, p.z).fest ? 0 : 1, v);
    fig.setze(p.x, p.y - p.sinkt, p.z, p.kurs); w.figurSchatten.schritt((x, z) => w.untergrund(x, z, p.y)); w.figurSchatten.netz.visible = !nass;
    this.ton.fahrt(false, 0, 0, 0, false, dt);
    const a = this.naechstesAuto(); this.teile.hinweis(!a ? null : a.fahrer ? 'Fahrer herausziehen' : a.t.zweirad ? 'Aufsteigen' : 'Einsteigen');
  }

  naechstesAuto() {
    const p = this.p; let b = null, w = 1e9;
    this.welt.fuhrpark.inDerNaehe(p.x, p.z, 5, (a) => { if (a.ausgebrannt || a.tempo > 3.2) return; const X = p.x - a.x, Z = p.z - a.z, q = Math.sin(a.kurs), k = Math.cos(a.kurs), d = Math.hypot(Math.max(0, Math.abs(X * q + Z * k) - a.t.laenge / 2), Math.max(0, Math.abs(X * k - Z * q) - a.t.breite / 2)); if (d < 1.9 && Math.abs(a.y - p.y) < 1.5 && d < w) { w = d; b = a.zug || a; } });
    return b;
  }

  einsteigen() {
    if (this.geschehen.liegt) return; const a = this.naechstesAuto(); if (!a) return;
    if (a.fahrer) { const m = this.geschehen.raus(a.fahrer, true); if (m) this.welt.leute.erschrecke(m, 16); }
    this.auto = this.letztes = a; this.welt.fuhrpark.wecke(a); a.besetzt = true; a.blinker = 0; a.steuer = null; a.licht = 1; this.ton.tuer(); this.ton.anlassen();
    this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = false; this.teile.wechsel(true); this.ein.letzterBlick = -1e9;
  }

  aussteigen() {
    const a = this.auto, p = this.p; if (a.tempo > 3.5) { this.teile.melde('Erst anhalten, dann aussteigen'); return; }
    for (const seite of [1, -1]) {                // Fahrertür, sonst die andere Seite
      const o = (a.t.breite / 2 + .42) * seite, x = a.x + Math.cos(a.kurs) * o, z = a.z - Math.sin(a.kurs) * o, s = this.welt.hindernisse.schiebe(x, -z, .3, a.y + .05, a.y + 1.75);
      if (Math.hypot(s.x - x, -s.y - z) > .25 && seite > 0) continue;
      Object.assign(p, { x: s.x, z: -s.y, y: this.welt.untergrund(s.x, -s.y, a.y + .3), vx: 0, vz: 0, vy: 0, luft: false, kurs: a.kurs + seite * Math.PI / 2, sinkt: 0 }); break;
    }
    a.licht = 0; a.besetzt = false; a.verlassen = this.geschehen.zeit; this.auto = null; this.ton.tuer(); this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = true; this.teile.wechsel(false);
  }

  imAuto(dt) {
    const a = this.auto, e = this.ein.fahren; a.schritt(dt, e, this.welt); this.welt.fuhrpark.umziehen(a);
    this.ton.fahrt(true, a.vor, a.rueck ? e.bremse : e.gas, a.gleiten, this.ein.an('KeyH'), dt); this.teile.hinweis(null);
    // Blick folgt dem Auto, wenn man nicht selbst umherschaut
    const v = a.tempo, ruhig = performance.now() - this.ein.letzterBlick > 1100;
    if (ruhig && v > 1.2) { const ziel = a.vor > -1 ? Math.atan2(a.vx, a.vz) * .5 + (Math.atan2(a.vx, a.vz) + wickel(a.kurs - Math.atan2(a.vx, a.vz))) * .5 : a.kurs; this.blick.w = wickel(this.blick.w + wickel(ziel - this.blick.w) * weich(Math.min(4.2, .8 + v * .25), dt)); this.blick.n += (-.15 - a.nick * -.6 - this.blick.n) * weich(1.6, dt); }
  }

  kamera(dt) {
    const k = this.welt.kamera, b = this.blick, a = this.auto, w = this.welt, v = a ? a.tempo : 0, cn = Math.cos(b.n), dx = Math.sin(b.w) * cn, dy = Math.sin(b.n), dz = Math.cos(b.w) * cn;
    // Zu Fuß ohne Maus dreht sich der Blick langsam mit
    if (!a && performance.now() - this.ein.letzterBlick > 1500) { const p = this.p, t = Math.hypot(p.vx, p.vz); if (t > .6) { const d = wickel(p.kurs - b.w); b.w = wickel(b.w + Math.sin(d) * Math.min(1, t / 3) * 1.1 * dt); } }
    const q = a || this.p, hoch = a ? a.t.hoehe * .72 + .35 : 1.52 - this.p.sinkt, s = a ? 0 : -.28;                    // Schulterblick
    const zx = q.x + Math.cos(b.w) * s, zy = q.y + hoch, zz = q.z - Math.sin(b.w) * s;
    if (this.auge.y < -1e5) { this.auge.set(zx, zy, zz); this.weg = 1e3; }
    this.auge.x = zx; this.auge.z = zz; this.auge.y += (zy - this.auge.y) * weich(a ? 14 : 18, dt);                        // Höhe leicht glätten
    const o = this.auge, soll = (a ? 5.4 + (a.t.gesamt || a.t.laenge) * .28 + Math.min(1.8, v * .045) : 3.3) * this.zoom;
    let frei = w.hindernisse.frei(o.x, -o.z, o.y, o.x - dx * soll, -(o.z - dz * soll), o.y - dy * soll) * soll; if (frei < soll) frei = Math.max(.35, frei - .28);
    this.weg = frei < this.weg ? frei : this.weg + (frei - this.weg) * weich(4, dt);
    k.position.set(o.x - dx * this.weg, o.y - dy * this.weg, o.z - dz * this.weg);
    const grund = w.untergrund(k.position.x, k.position.z, o.y) + .32; if (k.position.y < grund) k.position.y = grund;
    if (this.wackel > .01) { this.wackel *= Math.exp(-dt * 5); const t = this.zeit * 60; k.position.y += Math.sin(t) * this.wackel * .09; k.position.x += Math.sin(t * 1.3) * this.wackel * .06; }
    k.up.set(0, 1, 0); k.lookAt(o.x + dx * 4, o.y + dy * 4, o.z + dz * 4);
    const f = (a ? 60 + Math.min(16, v * .36) : 60) * (w.seite < 1 ? 1.12 : 1); k.fov += (f - k.fov) * weich(3, dt);
  }

  anzeigen(dt) {
    const o = this.ort, a = this.auto, t = this.teile, v = a ? a.tempo : Math.hypot(this.p.vx, this.p.vz);
    this.klein.schritt(dt, o.x, o.y, kompass(a ? a.kurs : this.p.kurs), kompass(this.blick.w), a ? v : 0, this.ziel, this.route);
    if (a) t.tempo(Math.round(v * 3.6));
    // Straßenname: erst wechseln, wenn man wirklich auf der neuen Straße ist
    if ((this.naechsteSuche -= dt) < 0) {
      this.naechsteSuche = .25; const s = this.karte.strasseBei(o.x, o.y, 1, (q) => q.name), name = s && s.ab < 9 ? s.e.name : this.strasse && s && s.ab < 30 ? this.strasse : '';
      if (name === this.strasse) this.anders = 0; else if (++this.anders > 1 || !this.strasse) { this.strasse = name; this.anders = 0; }
      t.schild(this.strasse, this.karte.teilBei(o.x, o.y));
      if (this.ziel) this.verfolgeRoute(o);
      const rand = Math.min(o.x - KARTE.links, KARTE.links + KARTE.breit - o.x, o.y - KARTE.unten, KARTE.unten + KARTE.hoch - o.y);
      if (rand < 9 && this.zeit - (this.randMeldung || -99) > 8) { this.randMeldung = this.zeit; t.melde('Hier endet die Karte'); }
    }
    if (this.fahrt) { this.fahrt.weg += Math.hypot(o.x - this.fahrt.x, o.y - this.fahrt.y); this.fahrt.x = o.x; this.fahrt.y = o.y; }
  }

  verfolgeRoute(o) {                              // zurückgelegtes Stück abschneiden, bei falschem Weg neu rechnen, Ankunft melden
    if (Math.hypot(this.ziel.x - o.x, this.ziel.y - o.y) < 22) {
      const f = this.fahrt, s = Math.round(this.zeit - f.start); if (f.weg > 60) { this.teile.melde(`Ziel erreicht: ${this.ziel.name}. ${(f.weg / 1000).toFixed(1).replace('.', ',')} km in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} Minuten`, 6000); this.ton.ziel(); }
      this.loescheZiel(); return;
    }
    const r = this.route; if (!r) return; let beste = 1e9, bi = 0, bp = null;
    for (let i = 0; i + 1 < Math.min(r.length, 60); i++) { const [ax, ay] = r[i], bx = r[i + 1][0] - ax, by = r[i + 1][1] - ay, l = bx * bx + by * by, t = l ? Math.min(1, Math.max(0, ((o.x - ax) * bx + (o.y - ay) * by) / l)) : 0, d = Math.hypot(ax + bx * t - o.x, ay + by * t - o.y); if (d < beste) { beste = d; bi = i; bp = [ax + bx * t, ay + by * t]; } }
    if (beste > 45) { if (this.zeit - (this.neuGerechnet || -9) > 1.5) { this.neuGerechnet = this.zeit; this.route = this.karte.route(o.x, o.y, this.ziel.x, this.ziel.y) || r; } } else if (bi > 0 || Math.hypot(bp[0] - r[0][0], bp[1] - r[0][1]) > 12) this.route = [bp, ...r.slice(bi + 1)];
  }

  // Ruhiger Rundflug hinter dem Startbildschirm
  vorschau(dt, ort) {
    this.zeit += dt; const k = this.welt.kamera, w = this.zeit * .035 + 2.2, R = 175, x = ort.x, z = -ort.y, h = this.welt.hoehe(x, z);
    k.position.set(x + Math.sin(w) * R, h + 74, z + Math.cos(w) * R); k.up.set(0, 1, 0); k.lookAt(x, h + 12, z); k.fov = this.welt.seite < 1 ? 62 : 46;
  }
}
export { ORTE, ZOB };
