// Der Verkehr: Jedes Auto hat einen Fahrer, der eine Strecke durch die Stadt fährt, Tempolimits, Ampeln und Vorfahrt beachtet, Abstand hält
// und für Fußgänger bremst. Wird ein Auto angefahren, übernimmt die normale Fahrphysik aus auto.js.
import { GESPERRT, KREISEL } from './netz.js';

const HALT = .16;                                 // so viele Sekunden vergehen höchstens zwischen zwei Entscheidungen eines Fahrers
const zufall = (a = 1, b = 0) => b + Math.random() * (a - b);
const klemme = (v, a, b) => Math.max(a, Math.min(b, v));
const RANG = [0, .10, .45, .9, 2.4, 4, 5, 5];     // wie beliebt ist eine Straße?
// Wer fährt hier herum? [Typ, Häufigkeit in kleinen Straßen, auf großen Straßen]
const MISCHUNG = [['kompakt', 26, 20], ['kleinwagen', 16, 10], ['limousine', 12, 14], ['kombi', 18, 17], ['suv', 14, 13], ['transporter', 4, 5], ['kastenwagen', 4, 5], ['pickup', 1.5, 1.5], ['sport', 2, 3], ['super', .5, .9], ['cabrio', 2, 2],
  ['motorrad', 2, 3.2], ['roller', 2.6, 1.6], ['taxi', 1.6, 2.4], ['polizei', .7, 1.2], ['rettung', .2, .8], ['muell', .7, .6], ['lkw', 0, 3.4], ['bus', 0, 1.8], ['gelenkbus', 0, 1.2], ['ueberland', 0, .8]];
const BUSSE = ['bus', 'bus', 'bus', 'gelenkbus', 'gelenkbus', 'gelenkbus', 'ueberland'];                    // was am Busbahnhof fährt

// Wie lange dauert es, d Meter zu fahren, wenn man v schnell ist und bis vmax beschleunigt?
const fahrzeit = (d, v, a = 1.8, vmax = 9) => { if (d <= 0) return 0; if (v >= vmax) return d / v; const db = (vmax * vmax - v * v) / (2 * a); return d < db ? (Math.sqrt(v * v + 2 * a * d) - v) / a : (vmax - v) / a + (d - db) / vmax; };

export class Fahrer {
  constructor(verkehr, auto) {
    Object.assign(this, { verkehr, netz: verkehr.netz, auto, zustand: 'faehrt', v: 0, a: 0, s: 0, uhr: Math.random() * HALT, steht: 0, wartet: 0, hupt: 0, verdeckt: 0 });
    auto.fahrer = this; const t = auto.t; this.L = t.achseV - t.achseH; this.nase = t.laenge / 2 - t.achseV; this.heck = (t.gesamt || t.laenge) - this.nase;     // Abstand Vorderachse – Nase und Vorderachse – Heck
    this.schnell = (t.eilig || 1) * zufall(1.08, .92); this.beschl = t.zieht || 1.9; this.folge = zufall(1.5, .95); this.geduld = zufall(7, 3.5); this.gross = t.laenge > 6; this.ganz = t.gesamt || t.laenge;
    this.px = []; this.py = []; this.pv = []; this.p0 = 0; this.lang = 0; this.ereignisse = []; this.offen = -1; this.letzte = null; this.halb = t.breite / 2;
  }

  // ---------- Strecke ----------
  // Die Strecke ist eine Punktreihe mit genau 1 m Abstand; this.s ist der Ort der Vorderachse darauf
  punkte(x, y, von, bis, tempo) {
    const { px, py, pv } = this, alt = px.length;
    for (let i = von; i <= bis; i++) {
      if (!px.length) { px.push(x[i]); py.push(y[i]); pv.push(tempo); this.lx = x[i]; this.ly = y[i]; this.rest = 0; continue; }
      let dx = x[i] - this.lx, dy = y[i] - this.ly, l = Math.hypot(dx, dy); if (l < 1e-5) continue; dx /= l; dy /= l; let w = 1 - this.rest;
      while (w <= l) { px.push(this.lx + dx * w); py.push(this.ly + dy * w); pv.push(tempo); w += 1; }
      this.rest = l - (w - 1); this.lang += l; this.lx = x[i]; this.ly = y[i];
    }
    // Knicke glätten und das Kurventempo bestimmen
    const n = px.length, a = Math.max(1, alt - 3);
    for (let r = 0; r < 2; r++) { let qx = px[a - 1], qy = py[a - 1]; for (let i = a; i < n - 1; i++) { const x0 = px[i], y0 = py[i]; px[i] = (qx + 2 * x0 + px[i + 1]) / 4; py[i] = (qy + 2 * y0 + py[i + 1]) / 4; qx = x0; qy = y0; } }
    for (let i = Math.max(3, alt - 4); i < n - 3; i++) {
      const w1 = Math.atan2(py[i] - py[i - 3], px[i] - px[i - 3]), w2 = Math.atan2(py[i + 3] - py[i], px[i + 3] - px[i]), k = Math.abs(Math.atan2(Math.sin(w2 - w1), Math.cos(w2 - w1))) / 3;
      if (k > .012) pv[i] = Math.min(pv[i], Math.sqrt(2.5 / k));
    }
  }
  // Ort auf der Strecke
  ort(s, ziel) { const { px, py } = this, f = klemme(s - this.p0, 0, px.length - 1.001), i = Math.floor(f), t = f - i; ziel.x = px[i] + (px[i + 1] - px[i]) * t; ziel.y = py[i] + (py[i + 1] - py[i]) * t; return ziel; }

  tempoVon(e) { return Math.min(e.tempo >= 130 ? 38 : e.tempo / 3.6, e.parkt ? 9.8 : 99, e.rang < 2 ? 7 : 99, e.merkmal & KREISEL ? 8.5 : 99) * (e.tempo < 20 ? 1.15 : this.schnell); }

  // Losfahren auf einer Spur, s Meter nach ihrem Anfang
  beginne(id, s, v) {
    const e = this.netz.kanten[id >> 1]; this.offen = id; this.start = s; this.waehle(); this.waehle(); this.s = klemme(s, this.heck + .5, Math.max(this.heck + .5, this.lang - 2)); this.v = v ?? this.tempoVon(e) * .8; this.verlaengere(); this.setze(0);
  }

  verlaengere() { let schutz = 0; while (this.lang < this.s + 95 && this.offen >= 0 && schutz++ < 40) this.waehle(); }

  // Nächste Straße auswählen und das vorherige Stück an die Strecke hängen
  waehle() {
    const n = this.netz, id = this.offen, r = id & 1, e = n.kanten[id >> 1], k = r ? e.von : e.nach, t = this.auto.t; let summe = 0, wahl = -1, weg = 0; const l = [];
    const q = n.punkt(e, r, e.lang, {});
    for (const i of n.raus[k]) {
      if (i >> 1 === e.nr) continue; const z = n.kanten[i >> 1]; if (z.nurBus && !t.bus) continue;
      const p = n.punkt(z, i & 1, Math.min(3, z.lang / 2), {}), w = Math.atan2(q.rx * p.ry - q.ry * p.rx, q.rx * p.rx + q.ry * p.ry), g = Math.abs(w);
      let m = RANG[z.rang] * (g < .5 ? 3 : g > 2.3 ? .02 : 1); if (z.nurBus) m = 9; if (this.gross && z.rang < 4 && !z.nurBus) m *= .002; if (e.rang > 3 && z.rang < 3) m *= .35;
      l.push([i, m, w]); summe += m;
    }
    if (l.length) { let z = Math.random() * summe; wahl = l[l.length - 1][0]; weg = l[l.length - 1][2]; for (const [i, m, w] of l) if ((z -= m) <= 0) { wahl = i; weg = w; break; } }
    // Spur passend zum Abbiegen
    const spuren = r ? e.rueck : e.vor, alt = this.letzte ? this.letzte.spur.j : Math.floor(Math.random() * spuren), j = spuren < 2 ? 0 : weg > .5 ? spuren - 1 : weg < -.5 ? 0 : Math.min(alt, spuren - 1);
    this.haenge(n.spur(e, r, j)); this.offen = wahl;
  }

  haenge(B) {
    const n = this.netz, A = this.letzte, e = B.e, tempo = this.tempoVon(e); let ab = 0;
    if (A) {
      const k = A.spur.r ? A.spur.e.von : A.spur.e.nach, vt = this.tempoVon(A.spur.e);
      if (n.kreuzung[k]) {
        this.punkte(A.spur.x, A.spur.y, A.bis, A.spur.n, vt); const m = n.ueberfahrt(A.spur, B), ev = { typ: 'knoten', s0: this.lang, m, k, f: this, frei: false, regel: m.regel };
        this.punkte(m.x, m.y, 0, m.n, Math.min(tempo, vt)); ev.s1 = this.lang; this.ereignisse.push(ev); (n.naht[k] ||= []).push(ev);
      } else {                                    // Straße geht einfach weiter: seitlichen Versatz auf einigen Metern ausgleichen
        const g = Math.hypot(B.x[0] - A.spur.x[A.spur.n], B.y[0] - A.spur.y[A.spur.n]), w = Math.round(klemme(g * 4, 0, 8)), a = Math.max(A.bis, A.spur.n - w); ab = Math.min(w, Math.floor(B.n * .45));
        this.punkte(A.spur.x, A.spur.y, A.bis, a, vt);
        if (w) { const x1 = A.spur.x[a], y1 = A.spur.y[a], x2 = B.x[ab], y2 = B.y[ab], d = Math.hypot(x2 - x1, y2 - y1) * .4, [ax, ay] = A.spur.re, [bx, by] = B.ra, X = [], Y = []; for (let i = 0; i <= 10; i++) { const u = i / 10, v = 1 - u, p = v * v * v, q = 3 * v * v * u, r = 3 * v * u * u, s = u * u * u; X.push(p * x1 + q * (x1 + ax * d) + r * (x2 - bx * d) + s * x2); Y.push(p * y1 + q * (y1 + ay * d) + r * (y2 - by * d) + s * y2); } this.punkte(X, Y, 0, 10, vt); }
      }
    }
    // Ereignisse auf dieser Spur: Haltelinien, Übergänge, Haltestellen
    const los = this.lang - ab, hier = [];
    for (const a of e.ampeln[B.r]) hier.push({ typ: 'ampel', s: los + klemme(a.s - B.a, 0, B.lang), a });
    for (const u of e.ueber) { const s = (B.r ? e.lang - u.s : u.s) - B.a; if (s > -3 && s < B.lang + 3) hier.push({ typ: 'ueber', s: los + s, u }); }
    if (this.auto.t.bus) for (const h of e.halte[B.r]) if (h.s > B.a + 8 && h.s < B.a + B.lang - 4) hier.push({ typ: 'halt', s: los + h.s - B.a, dauer: zufall(12, 6) });
    if (this.auto.t.bus && e.nurBus && B.lang > 60) for (const q of [.34, .62, .86]) if (Math.random() < .5) { hier.push({ typ: 'halt', s: los + B.lang * q, dauer: zufall(38, 14) }); break; }
    hier.sort((p, q) => p.s - q.s); this.ereignisse.push(...hier);
    const bis = Math.max(ab, B.n - Math.min(8, Math.floor(B.n * .45))); this.punkte(B.x, B.y, ab, bis, tempo); this.letzte = { spur: B, bis };
  }

  raeume() {                                      // gefahrene Punkte und erledigte Ereignisse vergessen
    const weg = Math.floor(this.s - this.p0 - this.heck - 12); if (weg > 60) { this.px.splice(0, weg); this.py.splice(0, weg); this.pv.splice(0, weg); this.p0 += weg; }
    const nase = this.s + this.nase, heck = this.s - this.heck + this.nase * 0;
    for (let i = 0; i < this.ereignisse.length; i++) {
      const e = this.ereignisse[i]; if (e.typ === 'knoten' ? heck > e.s1 - .5 : e.typ === 'ampel' ? nase > e.s + 1.2 : e.typ === 'halt' ? e.fertig : heck > e.s + 2) { this.ereignisse.splice(i--, 1); if (e.typ === 'knoten') this.austragen(e); }
    }
  }
  austragen(e) { const l = this.netz.naht[e.k], i = l ? l.indexOf(e) : -1; if (i >= 0) l.splice(i, 1); }
  allesAustragen() { for (const e of this.ereignisse) if (e.typ === 'knoten') this.austragen(e); this.ereignisse.length = 0; }

  // ---------- Entscheiden ----------
  denke() {
    const v = this.v, nase = this.s + this.nase, n = this.netz, zeit = this.verkehr.zeit, bmax = this.gross ? 1.9 : 2.5; this.verlaengere();
    // 1. Tempolimit und Kurven voraus
    let v0 = 40; const bis = Math.min(this.px.length - 1, Math.ceil(this.s - this.p0 + 8 + v * v / (2 * bmax) + v)), ab = Math.max(0, Math.floor(this.s - this.p0 - this.L * .7)); let vj = 40;
    for (let i = ab; i <= bis; i++) { const d = Math.max(0, i + this.p0 - this.s), w = this.pv[i]; if (d < 1) vj = Math.min(vj, w); const g = Math.sqrt(w * w + 2 * bmax * .8 * d); if (g < v0) v0 = g; }
    if (this.gross) v0 = Math.min(v0, 22); let a = v > v0 ? Math.max(-4.5, -(v - v0) * 2.2) : this.beschl * (1 - (v / Math.max(v0, .5)) ** 4);
    const folge = (abstand, vl, s0, hart = 8) => { const d = Math.max(abstand, .05), s = s0 + Math.max(0, v * this.folge + v * (v - vl) / (2 * Math.sqrt(this.beschl * bmax))), q = this.beschl * (1 - (v / Math.max(v0, .5)) ** 4 - (s / d) ** 2); a = Math.min(a, abstand < .1 ? -hart : Math.max(-hart, q)); };
    const halte = (s) => { const d = s - nase; if (d < -.6) return; if (d < .5) { a = Math.min(a, v > .3 ? -6 : -1); return; } const b = v * v / (2 * d), s0 = .5; folge(d, 0, s0, 8); if (b > 1.6) a = Math.min(a, -b * 1.05); };
    // 2. Was ist im Weg?
    const vorn = this.vorn = this.schaue(14 + v * 3.2 + (v < 3 ? 10 : 0)); this.grund = '';
    if (vorn) { folge(vorn.s - nase, Math.max(0, vorn.v), vorn.mensch ? 2.6 : 2.0); if (vorn.s - nase < 7 && vorn.v < 1) this.grund = vorn.mensch ? 'mensch' : 'auto'; }
    // 3. Ampeln, Kreuzungen, Fußgänger, Haltestellen
    const brems = v * v / (2 * 3.0) + 2.5;
    for (let i = 0; i < this.ereignisse.length; i++) {
      const e = this.ereignisse[i], s = e.typ === 'knoten' ? e.s0 : e.s, d = s - nase; if (d > 75) break;
      if (e.typ === 'ampel') {
        if (d < -.8) continue; const f = n.ampelStand(e.a.gruppe, e.a.phase, zeit); if (f === 'gruen' || (f === 'gelb' && v * v / (2 * Math.max(d, .1)) > 3.4)) continue; halte(s - .3); if (d < 30) this.grund ||= 'ampel'; break;
      } else if (e.typ === 'ueber') {
        if (d < -1 || e.u.art === 3) continue; const u = e.u; if (u.drauf > 0 || u.art === 2 && u.wartet > 0) if (d > 1.5 || v < 4) { halte(s - 2.6); if (d < 20) this.grund ||= 'mensch'; break; }
      } else if (e.typ === 'halt') {
        if (e.los && zeit > e.los) { e.fertig = true; continue; } halte(s); if (d < 1.4 && v < .15 && !e.los) { e.los = zeit + e.dauer; this.verkehr.stadt.klang?.('bustuer', this.auto); } if (d < 6) this.grund ||= 'halt'; break;
      } else {
        if (e.frei) continue;
        if (e.regel) { const vm = e.regel === 3 && !e.hielt ? 0 : e.regel === 2 ? 5.5 : 7.5; const g = Math.sqrt(vm * vm + 2 * bmax * .7 * Math.max(0, d)); if (v > g) a = Math.min(a, -Math.min(4, (v - g) * 2 + .4)); if (e.regel === 3 && d < 1.6 && v < .5) e.hielt = true; }
        const ok = (e.regel !== 3 || e.hielt) && this.darfRein(e, i);
        if (!ok) { halte(s - .3); if (d < 12) this.grund ||= 'vorfahrt'; break; }
        if (d < brems) { e.frei = true; for (const k of this.kette) k.frei = true; } else break;
      }
    }
    // 4. Wartezeiten: hupen, ausweichen
    if (v < .25) { this.steht += HALT * .8; if (this.grund === 'vorfahrt') this.wartet += HALT * .8; } else { this.steht = 0; if (v > 2) this.wartet = 0; }
    if (this.steht > 3.5 + this.geduld * .5 && vorn && this.grund !== 'ampel' && this.grund !== 'halt' && this.grund !== 'vorfahrt' && vorn.s - nase < 7) {
      const grund = vorn.auto?.fahrer?.grund; if (!vorn.auto?.fahrer || vorn.auto.fahrer.zustand !== 'faehrt' || !grund || grund === 'auto' && vorn.auto.fahrer.steht > 12 && !['ampel', 'vorfahrt', 'halt'].includes(grund)) { if (this.steht > this.hupzeit || !this.hupzeit) { this.hupt = zufall(.9, .25); this.hupzeit = this.steht + zufall(9, 3); } if (this.steht > 5 + this.geduld * .4) this.weiche(vorn); }
    } else if (this.steht < 1) this.hupzeit = 0;
    if (this.schock > this.verkehr.zeit) a = -8.5;
    this.a = klemme(a, -8.5, this.beschl);
    // Blinker vor dem Abbiegen und beim Halten an der Haltestelle
    let bl = this.grund === 'halt' ? 2 : 0; for (const e of this.ereignisse) if (e.typ === 'knoten') { if (e.s0 - nase < 12 + v * 2.6 && e.s1 > this.s - 1) bl = e.m.art === 'links' ? 1 : e.m.art === 'rechts' ? 2 : bl; if (e.s1 > this.s - 1) break; } this.auto.blinker = bl;
    if (this.offen < 0 && this.s > this.lang - 6) this.amEnde = true;
  }

  // Sucht das nächste Hindernis im eigenen Fahrschlauch. Zurück: { s: hinteres Ende auf meiner Strecke, v: Tempo in meiner Richtung }
  schaue(weit) {
    const { px, py, p0 } = this, nase = this.s + this.nase, i0 = Math.max(0, Math.floor(this.s - p0)), i1 = Math.min(px.length - 2, Math.ceil(nase + weit - p0)); let beste = null; if (i1 <= i0) return null;
    const mx = px[i0], my = py[i0];
    const pruefe = (x, y, r, luft, vx, vy, auto, mensch) => {
      let d = 1e9, k = -1; for (let i = i0; i <= i1; i += 2) { const q = (px[i] - x) ** 2 + (py[i] - y) ** 2; if (q < d) { d = q; k = i; } }
      const grenze = this.halb + r + luft; if (d > (grenze + 1) ** 2) return; for (const i of [k - 1, k + 1]) if (i >= i0 && i <= i1) { const q = (px[i] - x) ** 2 + (py[i] - y) ** 2; if (q < d) { d = q; k = i; } }
      const j = Math.min(k, px.length - 2), tx = px[j + 1] - px[j], ty = py[j + 1] - py[j], quer = Math.abs((x - px[j]) * ty - (y - py[j]) * tx), laengs = (x - px[j]) * tx + (y - py[j]) * ty;
      if ((k > i0 && k < i1 ? quer : Math.sqrt(d)) > grenze) return; const s = p0 + k + laengs - Math.sqrt(Math.max(.02, r * r - Math.max(0, quer - this.halb) ** 2)); if (s + r * 2 < nase - .3 || s > nase + weit) return;
      if (!beste || s < beste.s) beste = { s, v: vx * tx + vy * ty, auto, mensch };
    };
    for (const a of this.verkehr.rollende) {
      if (a === this.auto || a === this.auto.wagen) continue; const dx = a.x - mx, dy = -a.z - my; if (dx * dx + dy * dy > (weit + 14) ** 2 || Math.abs(a.y - this.auto.y) > 3.2) continue;
      const S = Math.sin(a.kurs), C = -Math.cos(a.kurs), r = a.t.breite / 2, l = a.t.laenge / 2 - r, f = a.fahrer, h = this.auto, gegen = S * Math.sin(h.kurs) + C * -Math.cos(h.kurs), luft = f && f.zustand === 'faehrt' ? (gegen < -.6 ? -.02 : .2) : .3, n = Math.max(3, Math.ceil(l / 1.2));
      for (let i = 0; i < n; i++) { const o = l * (1 - 2 * i / (n - 1)); pruefe(a.x + S * o, -a.z + C * o, r, luft, a.vx, -a.vz, a); }
    }
    for (const m of this.verkehr.menschen()) { const dx = m.x - mx, dy = -m.z - my; if (dx * dx + dy * dy > (weit + 4) ** 2 || Math.abs(m.y - this.auto.y) > 2.5) continue; pruefe(m.x + m.vx * .5, -(m.z + m.vz * .5), .3, .55, m.vx, -m.vz, null, m); pruefe(m.x, -m.z, .3, .45, m.vx, -m.vz, null, m); }
    return beste;
  }

  // Zeit, bis dieses Auto die Kreuzung e erreicht (unendlich, wenn es dort gerade nicht hinkommt)
  ankunft(e) {
    if (this.zustand !== 'faehrt') return Infinity; const d = e.s0 - this.s - this.nase; let plus = 0;
    for (const q of this.ereignisse) { if (q === e) break; if (q.typ === 'ampel' && q.s > this.s + this.nase - .8 && !['gruen', 'gelb'].includes(this.netz.ampelStand(q.a.gruppe, q.a.phase, this.verkehr.zeit))) return Infinity; if (q.typ === 'knoten' && !q.frei) plus += 2.5; if (q.typ === 'halt' && !q.fertig) return Infinity; }
    if (this.grund === 'auto' && this.v < .5 && this.vorn && this.vorn.s < e.s0 + 2 && d > 2) return Infinity;                                  // steht hinter jemandem
    return Math.max(0, d) / Math.max(2.5, this.v + 1) + plus;
  }
  // Muss ich (Ereignis e) auf das andere Auto (Ereignis o) warten?
  wartetAuf(e, o) {
    if (e.regel !== o.regel && !(e.regel > 1 && o.regel > 1)) return e.regel > o.regel;
    const [ax, ay] = e.m.von.re, [bx, by] = o.m.von.re, kreuz = ax * by - ay * bx, gegen = ax * bx + ay * by;
    if (gegen < -.55) return e.m.art === 'links' && o.m.art !== 'links' || (e.m.art === o.m.art && kreuz > 0);         // Linksabbieger lassen den Gegenverkehr durch
    return kreuz > 0;                                                                                                // rechts vor links
  }
  darfRein(e, nr, tiefe = 0) {
    if (!tiefe) this.kette = []; const n = this.netz, nase = this.s + this.nase, l = this.ganz, v = this.vorn;
    if (v && v.s > e.s0 - 1 && v.s - e.s1 < l + 1.6 && v.v < 2.2) return false;                                      // hinter der Kreuzung ist kein Platz
    const zeitRein = fahrzeit(e.s0 - nase, this.v), zeitRaus = fahrzeit(e.s1 - nase + l, this.v, this.beschl, 8);
    for (const o of n.naht[e.k] || []) {
      if (o.f === this || !n.kreuzen(e.m, o.m)) continue; const f = o.f;
      if (o.frei) { if (f.zustand !== 'faehrt' && f.steht > 4) continue; if (f.steht > 7 && this.steht > 5) continue; if (fahrzeit(o.s1 - f.s + f.heck, f.v, f.beschl, 9) + .5 > zeitRein) return false; continue; }
      if (!this.wartetAuf(e, o)) continue; const an = f.ankunft(o); if (an === Infinity) continue;
      if (this.wartet > this.geduld && (f.v < .6 || an > 2.2)) continue;                                             // irgendwann muss einer anfangen
      if (an < zeitRaus + 1.1 + (o.m.nach === e.m.nach ? f.v * .14 : 0)) return false;
    }
    // Folgt gleich die nächste Kreuzung, muss auch dort frei sein, sonst stünde man quer
    if (tiefe < 3) for (let i = nr + 1; i < this.ereignisse.length; i++) { const q = this.ereignisse[i]; if (q.typ !== 'knoten') continue; if (q.s0 - e.s1 < l + 1.5) { if (!q.frei) { if (!this.darfRein(q, i, tiefe + 1)) return false; this.kette.push(q); } } break; }
    return true;
  }

  // Um etwas herumfahren, das länger im Weg steht: Strecke weich nach links verschieben, wenn dort niemand kommt
  weiche(vorn) {
    if (this.ausgewichen > this.verkehr.zeit) return; this.ausgewichen = this.verkehr.zeit + 2.5; const { px, py, p0 } = this, a = Math.max(1, Math.floor(this.s - p0)), sperre = Math.round(vorn.s - p0), lang = vorn.auto ? Math.ceil(vorn.auto.t.gesamt || vorn.auto.t.laenge) : 2;
    for (const o of [2.2, 2.9, -2.0]) {
      const von = a + 1, voll = Math.max(von + 5, sperre - 1), zu = sperre + lang + 2, bis = zu + 9; if (bis > px.length - 6) { this.verlaengere(); if (bis > px.length - 6) return; }
      const X = px.slice(), Y = py.slice(), nx = [], ny = []; for (let i = von; i <= bis; i++) { const tx = px[i + 1] - px[i - 1], ty = py[i + 1] - py[i - 1], l = Math.hypot(tx, ty) || 1; nx.push(-ty / l); ny.push(tx / l); }
      let frei = true; for (let i = von; i <= bis; i++) { const f = i < voll ? (i - von) / (voll - von) : i > zu ? (bis - i) / (bis - zu) : 1, w = f * f * (3 - 2 * f) * o; px[i] += nx[i - von] * w; py[i] += ny[i - von] * w; if (i % 2 === 0) { const s = this.verkehr.stadt.hindernisse.schiebe(px[i], py[i], this.halb + .1, this.auto.y + .3, this.auto.y + 1.3); if (s.nx || s.ny) { frei = false; } } }
      if (frei) { const h = this.schaue(bis - a + 14); if (h && h.s < p0 + bis && !(h.auto === vorn.auto && h.s > this.s + this.nase + 5)) frei = false; }
      if (frei) { for (let i = von; i <= bis; i++) this.pv[i] = Math.min(this.pv[i], 4.2); this.steht = 0; return; }
      for (let i = 0; i < X.length; i++) { px[i] = X[i]; py[i] = Y[i]; }
    }
  }

  // Nach einem Rempler zurück auf die eigene Strecke. Geht nur, wenn das Auto noch fast richtig steht
  zurueck() {
    const a = this.auto, t = a.t, { px, py, p0 } = this, x = a.x + Math.sin(a.kurs) * t.achseV, y = -(a.z + Math.cos(a.kurs) * t.achseV); let d = 1e9, k = -1;
    for (let i = Math.max(1, Math.floor(this.s - p0) - 12), e = Math.min(px.length - 3, Math.floor(this.s - p0) + 22); i <= e; i++) { const q = (px[i] - x) ** 2 + (py[i] - y) ** 2; if (q < d) { d = q; k = i; } }
    if (k < 1 || d > 10) return false; const w = Math.atan2(px[k + 1] - px[k - 1], -(py[k + 1] - py[k - 1])) - a.kurs; if (Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) > .75) return false;
    const alt = [a.x, a.z, a.kurs]; this.s = p0 + k; this.v = 0; this.versatz = null; this.setze(0); this.versatz = { x: alt[0] - a.x, z: alt[1] - a.z, k: Math.atan2(Math.sin(alt[2] - a.kurs), Math.cos(alt[2] - a.kurs)), w: 1 }; [a.x, a.z, a.kurs] = alt; this.zustand = 'faehrt'; this.steht = this.wartet = 0; return true;
  }

  // ---------- Bewegen ----------
  schritt(dt) {
    if ((this.uhr -= dt) < 0) { this.uhr += HALT * zufall(1, .6); if (this.uhr < 0) this.uhr = 0; this.denke(); this.raeume(); }
    this.v = Math.max(0, this.v + this.a * dt); if (this.v < .04 && this.a <= 0) this.v = 0; this.s += this.v * dt; this.setze(dt);
  }
  setze(dt) {
    const a = this.auto, t = a.t, p = Fahrer.p ||= {}, q = Fahrer.q ||= {}, w = Fahrer.w ||= {}; this.ort(this.s, p); this.ort(this.s - this.L, q); this.ort(this.s + 1.2, w);
    let dx = p.x - q.x, dy = p.y - q.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; const kurs = Math.atan2(dx, -dy), dreh = dt ? Math.atan2(Math.sin(kurs - a.kurs), Math.cos(kurs - a.kurs)) / dt : 0;
    a.x = p.x - dx * t.achseV; a.z = -(p.y - dy * t.achseV); a.kurs = kurs; a.vx = dx * this.v; a.vz = -dy * this.v; if (this.versatz) { const o = this.versatz; o.w -= this.v * (dt || 0) / 11; if (o.w <= 0) this.versatz = null; else { const g = o.w * o.w * (3 - 2 * o.w); a.x += o.x * g; a.z += o.z * g; a.kurs += o.k * g; } } a.dreh = klemme(dreh, -2, 2);
    const vor = Math.atan2(w.x - p.x, -(w.y - p.y)), soll = klemme(Math.atan2(Math.sin(vor - kurs), Math.cos(vor - kurs)), -.6, .6), f = Math.min(1, dt * 8); a.lenk += (soll - a.lenk) * (dt ? f : 1); a.radweg += this.v * dt / t.rad;
    a.bremst = this.a < -.7 || this.v < .1 && this.grund ? 1 : 0; a.wipp += (klemme(-this.a * .0065, -.05, .05) - a.wipp) * f; a.wank += (klemme(this.v * a.dreh * .0075, -.06, .06) - a.wank) * f; a.gas = Math.max(0, this.a / this.beschl);
    if (dt) a.aufBoden(dt, this.verkehr.stadt); if (a.wagen) { a.wagen.folge(dt, this.verkehr.stadt); this.verkehr.fuhrpark.umziehen(a.wagen); }
  }
}

// ---------- Alle zusammen ----------
export class Verkehr {
  constructor(netz, stadt, fuhrpark, { zahl = 46 } = {}) { Object.assign(this, { netz, stadt, fuhrpark, soll: zahl }); this.fahrer = []; this.rollende = []; this.zeit = 100; this.menschen = () => []; this.farbe = () => [.6, .6, .6]; }

  // Fahrzeugtyp würfeln; große Fahrzeuge nur auf großen Straßen
  typFuer(e) { const g = e.rang >= 4 ? 2 : 1; let s = 0; for (const m of MISCHUNG) s += m[g]; let z = Math.random() * s; for (const m of MISCHUNG) if ((z -= m[g]) < 0) return this.fuhrpark.kennt(m[0]) ? m[0] : 'kompakt'; return 'kompakt'; }

  // Ein neues Auto irgendwo in der Umgebung; blick = { x, y, h, dx, dy } für "nicht vor den Augen des Spielers"
  neues(mx, my, innen, aussen, blick) {
    const w = zufall(6.2832), R = Math.sqrt(zufall(aussen * aussen, innen * innen)), x = mx + Math.sin(w) * R, y = my + Math.cos(w) * R, n = this.netz;
    const g = n.strasseBei(x, y, 1, (e) => e.npc || e.nurBus); if (!g || g.mitte > 60 || g.e.lang < 14) return null; const e = g.e; if (Math.random() > (e.nurBus ? .5 : [0, .12, .3, .5, 1, 1, 1, 1][e.rang])) return null;
    const r = !e.vor || e.rueck && Math.random() < .5 ? 1 : 0, id = e.nr * 2 + r, typ = e.nurBus ? BUSSE[Math.floor(Math.random() * BUSSE.length)] : this.typFuer(e), p = {}; const t = this.fuhrpark.typ(typ), ganz = t.gesamt || t.laenge; if (e.nurBus && !this.fuhrpark.kennt('bus')) return null;
    const s = zufall(e.lang - e.rand[1 - r] - 3, e.rand[r] + ganz + 1); if (e.lang < ganz + e.rand[0] + e.rand[1] + 5) return null; n.punkt(e, r, s, p); const d = Math.hypot(p.x - mx, p.y - my); if (d < innen || d > aussen + 20) return null;
    if (blick) { const vx = p.x - blick.x, vy = p.y - blick.y, l = Math.hypot(vx, vy); if (l < 90 || (l < 330 && (vx * blick.dx + vy * blick.dy) / l > .35)) { const h = this.stadt.hoehe(p.x, -p.y) + 1.2; if (l < 60 || this.stadt.hindernisse.frei(blick.x, blick.y, blick.h, p.x, p.y, h) >= 1) return null; } }
    for (const a of this.rollende) { const q = Math.hypot(a.x - p.x, -a.z - p.y); if (q < 13 + (a.t.laenge + ganz * 1.2) / 2) return null; }
    const a = this.fuhrpark.neu(typ, this.farbe(typ), p.x, -p.y, 0, e.merkmal & 1 ? 1e9 : this.stadt.hoehe(p.x, -p.y)), f = new Fahrer(this, a); a.licht = 0;
    a.besetzt = true; f.beginne(id, s - e.rand[r]); if (e.nurBus) f.v = 0; a.y = e.merkmal & 1 ? this.stadt.untergrund(a.x, a.z, 1e9) : this.stadt.hoehe(a.x, a.z); a.aufBoden(1, this.stadt); a.vy = 0; this.fuhrpark.umziehen(a);
    this.fahrer.push(f); this.rollende.push(a); return f;
  }
  // Das Auto verliert seinen Fahrer und bleibt stehen, wo es ist
  befreie(f) { f.allesAustragen(); const i = this.fahrer.indexOf(f); if (i >= 0) this.fahrer.splice(i, 1); f.zustand = 'weg'; f.auto.fahrer = null; f.auto.steuer = null; }
  entferne(f) { f.allesAustragen(); const i = this.fahrer.indexOf(f); if (i >= 0) this.fahrer.splice(i, 1); f.auto.fahrer = null; this.fuhrpark.entferne(f.auto); }

  // Beim Start überall Autos verteilen, auch in Sichtweite
  fuelle(x, y) { for (const f of [...this.fahrer]) this.entferne(f); this.sammle(null); for (let i = 0; i < this.soll * 40 && this.fahrer.length < this.soll; i++) this.neues(x, y, 14, 300, null); this.vorlauf(); }
  vorlauf() { for (let i = 0; i < 40; i++) { this.zeit += .1; for (const f of this.fahrer) f.schritt(.1); } }

  sammle(eigenes) { const l = this.rollende; l.length = 0; const dazu = (a) => { l.push(a); if (a.wagen) l.push(a.wagen); }; for (const f of this.fahrer) dazu(f.auto); for (const a of this.fuhrpark.lose) if (!a.fahrer) dazu(a); if (eigenes && !l.includes(eigenes)) dazu(eigenes); }

  // blick: Kamera und Tempo des Spielers { x, y, h, dx, dy, vx, vy }
  schritt(dt, eigenes, blick) {
    this.zeit += dt; this.sammle(eigenes);
    for (const f of this.fahrer) if (f.zustand === 'faehrt') { if (f.auto.wach || f.auto === eigenes) this.stadt.unfall?.(f); else { f.schritt(dt); this.fuhrpark.umziehen(f.auto); } }
    // Nachschub und Aufräumen
    const mx = blick.x + (blick.vx || 0) * 3, my = blick.y + (blick.vy || 0) * 3;
    for (let i = this.fahrer.length - 1; i >= 0; i--) { const f = this.fahrer[i], d = Math.hypot(f.auto.x - blick.x, -f.auto.z - blick.y); if (f.zustand === 'faehrt' && (d > 370 || f.amEnde && (d > 60 || f.v < .1) || f.steht > 75 && d > 120)) this.entferne(f); }
    for (let i = 0; i < 5 && this.fahrer.length < this.soll; i++) this.neues(mx, my, 60, 320, blick);
  }
}
