// Was passiert, wenn es kracht: Beulen, Rauch, Feuer und Explosionen, Unfälle der anderen Fahrer, Fahrer aus dem Auto ziehen
// und die eigene Figur, wenn sie umgefahren wird oder zu tief fällt.
import { Effekte } from './effekte.js';

const zufall = (a = 1, b = 0) => b + Math.random() * (a - b), klemme = (v, a, b) => Math.max(a, Math.min(b, v)), wickel = (w) => Math.atan2(Math.sin(w), Math.cos(w));
const ICH = 14;                                   // so heißt die eigene Figur in leute.bin (Haltungen fürs Umfallen)

export class Geschehen {
  constructor(spiel) {
    this.spiel = spiel; const w = this.welt = spiel.welt; this.zeit = 0; this.leben = 100; this.getroffen = -99; this.liegt = null; this.leise = new Map();
    this.effekte = w.effekte = new Effekte((x, z, y) => w.untergrund(x, z, y)); w.szene.add(this.effekte.netz); w.unfall = (f) => this.unfall(f);
    spiel.verkehr.menschen = () => { const l = w.leute ? w.leute.gefaehrdet : []; if (!spiel.auto && !this.liegt) l.push(spiel.p); return l; };
    w.spielerOrt = spiel.p;
  }
  klang(name, ort, laut = 1) { this.welt.klang?.(name, ort, laut); }

  // ---------- Unfälle der anderen ----------
  unfall(f) {                                     // wird gerufen, sobald das Auto eines anderen Fahrers angestoßen wurde
    const a = f.auto; if (a === this.spiel.auto) { this.spiel.verkehr.befreie(f); return; }
    f.zustand = 'unfall'; f.v = f.a = 0; f.ruhe = 0; f.schreck = zufall(3.2, .9); a.steuer = { gas: 0, bremse: .8, lenk: 0, hand: false }; a.gas = 0; if (a.t.zweirad && a.stoss > 3) this.raus(f, true);
  }
  // Fahrer verlässt das Auto (geworfen: gezogen oder gestürzt); das Auto bleibt mit Warnblinker stehen
  raus(f, geworfen = false) {
    const a = f.auto, L = this.welt.leute, m = L ? L.steigtAus(a, geworfen) : null; this.spiel.verkehr.befreie(f); a.besetzt = false; if (!a.t.zweirad) a.blinker = 3; a.verlassen = this.zeit; return m;
  }
  fahrer(dt) {
    const S = this.spiel, V = S.verkehr, o = S.ort;
    for (const f of [...V.fahrer]) {
      if (f.zustand !== 'unfall') continue; const a = f.auto, d = Math.hypot(a.x - o.x, a.z + o.y); if (a === S.auto) { V.befreie(f); continue; } if (d > 330) { V.entferne(f); continue; }
      if (a.wach || a.tempo > .2) { f.ruhe = 0; continue; } f.ruhe += dt; f.steht += dt; if (f.ruhe < f.schreck) continue;
      if (a.schaden < .42 && !a.brennt && f.zurueck()) { a.steuer = null; f.hupt = zufall(1.2, .3); continue; }                                 // halb so wild: weiterfahren
      const m = this.raus(f); if (m) { const nah = Math.hypot(m.x - o.x, m.z + o.y) < 28; if (a.brennt) m.fliehe(a, 6); else if (nah && Math.random() < .65) m.schimpfe(zufall(9, 5), S.auto || S.p); else m.warte(zufall(26, 12), 'telefon', a); }
    }
    // Liegengebliebene Autos weit weg vom Spieler verschwinden
    if ((this.kehren = (this.kehren || 0) - dt) < 0) { this.kehren = 1.5; for (const a of [...this.welt.fuhrpark.lose]) { if (a.fahrer || a === S.auto || a === S.letztes) continue; const d = Math.hypot(a.x - o.x, a.z + o.y); if (d > 260 && (d > 420 || this.zeit - (a.verlassen || 0) > 40)) this.welt.fuhrpark.entferne(a); } }
  }

  // ---------- Schäden ----------
  schaeden(dt) {
    const S = this.spiel, W = this.welt, E = this.effekte, k = W.kamera.position;
    for (const a0 of [...W.fuhrpark.lose]) for (const a of a0.wagen ? [a0, a0.wagen] : [a0]) {
      if (a.hart.length) {
        let b = null; for (const h of a.hart) { a.beule(h[0], h[1], h[2], h[3], h[4]); if (!b || h[4] > b[4]) b = h; } a.hart.length = 0; const s = b[4];
        if (!b[5] || !(this.leise.get(b[5]) > this.zeit - .12)) {
          this.leise.set(a, this.zeit); const x = b[0], z = b[1], y = a.y + .55; if (s > 2.4) E.funken(x, y, z, Math.min(26, Math.round(s * 2)), a.vx, a.vz, 2 + s * .35);
          if (s > 5) { E.splitter(x, y + .15, z, Math.min(28, Math.round(s * 1.6)), a.vx, a.vz); this.klang('glas', a, klemme(s / 14, .2, 1)); } if (s > 3.5) E.staub(x, a.y + .1, z, 3, .8, [.5, .48, .45]);
          this.klang(s < 3 ? 'rempler' : s < 6 ? 'unfall1' : s < 10 ? 'unfall2' : 'unfall3', a, klemme(.25 + s / 14, .25, 1)); if (s > 6) W.leute?.erschrecke(a, 26);
        }
        if (a === S.auto && s > 9) this.verletze((s - 9) * 4.5);
      }
      const weit = Math.hypot(a.x - k.x, a.z - k.z); if (weit > 260) { a.brennt = 0; continue; } const q = Math.sin(a.kurs), c = Math.cos(a.kurs), t = a.t, l = t.motorHinten ? -t.laenge * .34 : t.laenge * (t.masse > 5000 ? .46 : .36), hx = a.x + q * l, hz = a.z + c * l, hy = a.y + (t.masse > 5000 ? 1.0 : .82);
      if (a.schaden > .5 && !a.ausgebrannt && Math.random() < dt * (3 + (a.schaden - .5) * 34)) E.rauch(hx, hy, hz, { dunkel: klemme((a.schaden - .6) * 2.6, 0, .95), vx: a.vx, vz: a.vz, gross: .5 + a.schaden * .7 });
      if (a.schaden >= .97 && !a.brennt && !a.ausgebrannt) { a.brennt = zufall(9, 6); if (a.fahrer && a !== S.auto && a.fahrer.zustand === 'unfall') { const m = this.raus(a.fahrer); m?.fliehe(a, 7); } if (a === S.auto) S.teile.melde('Dein Auto brennt! Schnell raus (E)', 4000); }
      if (a.brennt > 0) { a.brennt -= dt; for (let i = 0; i < 2; i++) if (Math.random() < dt * 34) E.feuer(hx + zufall(.4, -.4), hy, hz + zufall(.4, -.4), 1 + zufall(.4), a.vx, a.vz); if (Math.random() < dt * 9) E.rauch(hx, hy + .7, hz, { dunkel: .95, vx: a.vx, vz: a.vz, gross: 1.5, hoch: 2.4 }); if (a.brennt <= 0) this.explodiere(a); }
      else if (a.glut > 0) { a.glut -= dt; if (Math.random() < dt * 14) E.feuer(a.x + zufall(1, -1), a.y + .8, a.z + zufall(1, -1), .8 + zufall(.4)); if (Math.random() < dt * 5) E.rauch(a.x, a.y + 1.3, a.z, { dunkel: .95, gross: 1.7, hoch: 2.6 }); }
      // Reifenqualm und Staub
      if (weit < 90 && a.gleiten > .35 && !a.inLuft && Math.random() < dt * 26 * a.gleiten) { const art = W.untergrundArt(a.x, a.z), x = a.x + q * t.achseH, z = a.z + c * t.achseH; if (art.wasser) E.wasser(x, a.y + .2, z, 3); else if (art.fest) E.rauch(x, a.y + .15, z, { vx: a.vx * .3, vz: a.vz * .3, gross: .55, hoch: .5 }); else E.staub(x, a.y, z, 2, 1.1, [.50, .42, .30]); }
      if (a.nass && a.tempo > 1.5 && weit < 90 && Math.random() < dt * 16) E.wasser(a.x + q * t.achseV, a.y + .1, a.z + c * t.achseV, 4, 2 + a.tempo * .3);
    }
    if (this.leise.size > 60) this.leise.clear();
  }

  explodiere(a) {
    const S = this.spiel, W = this.welt; a.brennt = 0; a.glut = 14; a.ausgebrannt = true; a.schaden = 1; a.russ = 1; a.kaputt = 15; a.glasbruch = 1; a.licht = a.blinker = 0; for (const [x, z] of [[1, .7], [-1, .7], [.6, -1], [-.7, -1]]) a.beule(a.x + Math.cos(a.kurs) * x + Math.sin(a.kurs) * z * 1.5, a.z - Math.sin(a.kurs) * x + Math.cos(a.kurs) * z * 1.5, 0, 0, 12, .8);
    if (!a.platz) a.platz = a.constructor.freierPlatz(a); a.schreibeSchaden(); this.effekte.knall(a.x, a.y + .5, a.z); this.klang('explosion', a, 1); W.fuhrpark.wecke(a); a.vy = 5.2; a.inLuft = true; a.dreh += zufall(2.4, -2.4); if (a.fahrer) this.spiel.verkehr.befreie(a.fahrer); a.besetzt = false;
    const druck = (b, weit) => { const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || .1; return d > weit ? null : [dx / d, dz / d, 1 - d / weit]; };
    W.fuhrpark.inDerNaehe(a.x, a.z, 10, (b) => { if (b === a || b.zug) return; const p = druck(b, 10); if (!p) return; const g = p[2] * 9 * Math.min(1, 1500 / b.t.masse); W.fuhrpark.wecke(b); b.vx += p[0] * g; b.vz += p[1] * g; b.dreh += zufall(1.4, -1.4) * p[2]; b.beule(b.x - p[0], b.z - p[1], p[0], p[1], 3 + p[2] * 9, .7); b.schaden = Math.min(1, b.schaden + p[2] * .5); });
    if (W.leute) { for (const m of [...W.leute.liste]) { if (m.spieler || m.fall) continue; const p = druck(m, 11); if (p) m.falle(p[0] * p[2] * 11, 3 + p[2] * 5, p[1] * p[2] * 11, 14); } W.leute.erschrecke(a, 70); }
    if (S.auto === a) { S.auto = null; S.teile.wechsel(false); S.p.x = a.x; S.p.y = a.y + 1; S.p.z = a.z; this.verletze(200); this.umwerfen(zufall(4, -4), 8, zufall(4, -4), 16); }
    else if (!S.auto && !this.liegt) { const p = druck(S.p, 10); if (p) { this.verletze(p[2] * 95); this.umwerfen(p[0] * p[2] * 11, 3 + p[2] * 4, p[1] * p[2] * 11, 10); } }
    S.wackel = Math.max(S.wackel, klemme(1.3 - Math.hypot(a.x - S.ort.x, a.z + S.ort.y) / 60, 0, 1));
  }

  // ---------- Die eigene Figur ----------
  verletze(n) { this.leben = Math.max(0, this.leben - n); this.getroffen = this.zeit; }
  // Figur stürzt; auto: das Auto, das sie erwischt hat
  umwerfen(vx, vy, vz, wucht, auto = null) {
    const S = this.spiel, L = this.welt.leute, p = S.p; if (!L || this.liegt) return false; const m = L.neu(ICH); if (!m) return false;
    m.spieler = true; m.farbton = 0; m.hell = 1; m.s = 1; L.stelle(m, p.x, -p.z, p.kurs); m.y = p.y; m.vx = p.vx; m.vz = p.vz; m.misch = 1; m.haltung(0); if (auto) L.treffer(m, auto); else m.falle(vx, vy, vz, wucht);
    this.liegt = m; this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = false; return true;
  }
  figur(dt) {
    const S = this.spiel, p = S.p, m = this.liegt;
    if (m) {                                      // die Kamera bleibt bei der gestürzten Figur
      p.x = m.x; p.z = m.z; p.y = m.y; p.vx = p.vz = p.vy = 0; p.luft = false; p.sinkt += ((m.zustand === 'steht_auf' ? 0 : .85) - p.sinkt) * Math.min(1, dt * 4);
      if (m.zustand === 'fertig') { p.kurs = m.kurs; p.y = this.welt.untergrund(m.x, m.z, m.y + .3); p.sinkt = 0; this.welt.leute.entferne(m); this.liegt = null; if (!S.auto) this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = true; }
    } else if (!S.auto && this.welt.leute) {
      for (const a of S.verkehr.rollende) {
        const v = a.tempo; if (v < 2 || Math.abs(a.x - p.x) > 9 || Math.abs(a.z - p.z) > 9 || p.y > a.y + a.t.hoehe * .8 || p.y < a.y - 1.6) continue; const s = Math.sin(a.kurs), c = Math.cos(a.kurs), X = p.x - a.x, Z = p.z - a.z, l = X * s + Z * c, q = X * c - Z * s;
        if (Math.abs(l) > a.t.laenge / 2 + .42 || Math.abs(q) > a.t.breite / 2 + .38) continue; const wx = a.vx + a.dreh * Z - p.vx, wz = a.vz - a.dreh * X - p.vz, n = Math.hypot(X, Z) || 1, auf = Math.max((wx * X + wz * Z) / n, l * (a.vor > 0 ? 1 : -1) > a.t.laenge / 2 - .5 ? v : 0); if (auf < 2.6) continue;
        this.verletze(Math.max(4, (auf - 2) * 5.2)); this.umwerfen(0, 0, 0, 0, a); S.wackel = Math.min(1, auf / 14); if (a.fahrer && a.fahrer.zustand === 'faehrt') this.schreckbremse(a.fahrer); break;
      }
    }
    // Leben: wird gezeigt, solange es nicht voll ist, und erholt sich langsam
    if (this.leben < 100 && this.leben > 0 && this.zeit - this.getroffen > 5) this.leben = Math.min(100, this.leben + dt * 5);
    if (this.leben <= 0 && !this.aus) { this.aus = this.zeit; S.teile.ohnmacht?.(true); }
    if (this.aus && this.zeit - this.aus > 4.2) { this.aus = 0; this.leben = 100; if (this.liegt) { this.welt.leute.entferne(this.liegt); this.liegt = null; } p.sinkt = 0; if (S.auto) { S.auto = null; S.teile.wechsel(false); } this.welt.figur.netz.visible = this.welt.figurSchatten.netz.visible = true; S.beginne(); S.teile.ohnmacht?.(false); }
    S.teile.leben?.(this.leben);
  }
  schreckbremse(f) { f.a = -8.5; f.hupt = Math.max(f.hupt, .8); f.schock = this.spiel.verkehr.zeit + 2.5; }
  sturz(v) { if (v < 9.4) return; this.verletze((v - 8.5) * 9); this.umwerfen(this.spiel.p.vx, 0, this.spiel.p.vz, v * .6); }        // hart aufgekommen

  // ---------- eine Runde ----------
  schritt(dt) { this.zeit += dt; this.fahrer(dt); this.schaeden(dt); this.figur(dt); this.effekte.schritt(dt); }
}
