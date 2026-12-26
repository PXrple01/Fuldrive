// Das Straßennetz: Fahrspuren, Kreuzungen, Ampeln, Vorfahrt, Bushaltestellen und Gehwege. Es ist die Grundlage für den Verkehr,
// die Fußgänger, die geparkten Autos, das Navi und den Stadtplan. Alle Orte in Metern östlich (x) und nördlich (y) der Stadtmitte.
export const BRUECKE = 1, TUNNEL = 2, KREISEL = 4, GESPERRT = 8, ENG = 16, BUS = 32, KRAFTFAHR = 64;
const ZELLE = 60;

// Eine "Richtung" (gerichtete Kante) ist kante * 2 + 0 (vorwärts) oder + 1 (rückwärts)
export class Netz {
  constructor(d) {
    const m = d.meta, n = d.von.length; this.meta = m;
    this.kx = Float32Array.from(d.kx, (v) => v / 100); this.ky = Float32Array.from(d.ky, (v) => v / 100);
    this.kanten = []; this.zellen = new Map(); let q = 0;
    for (let i = 0; i < n; i++) {
      const z = d.zahl[i], x = new Float32Array(z), y = new Float32Array(z), s = new Float32Array(z); let X = d.ax[i], Y = d.ay[i];
      x[0] = X / 100; y[0] = Y / 100;
      for (let k = 1; k < z; k++) { X += d.dx[q]; Y += d.dy[q]; q++; x[k] = X / 100; y[k] = Y / 100; s[k] = s[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]); }
      const e = { nr: i, von: d.von[i], nach: d.nach[i], rang: d.rang[i], tempo: d.tempo[i], vor: d.spuren[i] & 15, rueck: d.spuren[i] >> 4, breit: d.breite[i] / 10, name: m.namen[d.name[i]], merkmal: d.merkmal[i],
        links: d.links[i] / 10, rechts: d.rechts[i] / 10, regel: [d.regel[i] & 15, d.regel[i] >> 4], x, y, s, lang: s[z - 1], ampeln: [[], []], halte: [[], []], ueber: [], x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y), rand: [0, 0] };
      e.zu = !!(e.merkmal & (GESPERRT | ENG));
      this.kanten.push(e);
      for (let k = 0; k + 1 < z; k++) for (let t = 0, l = Math.ceil((s[k + 1] - s[k]) / 30); t <= l; t++) {
        const f = Netz.zelle(x[k] + (x[k + 1] - x[k]) * t / l, y[k] + (y[k + 1] - y[k]) * t / l); let c = this.zellen.get(f); if (!c) this.zellen.set(f, c = new Set()); c.add(i * 1024 + k);
      }
    }
    // Ampeln: Gruppe (Kreuzung), Phase, Haltelinie in Metern ab Anfang der Fahrtrichtung
    this.ampeln = []; for (let i = 0; i < d.ampel.length; i += 5) { const [gruppe, kante, r, s, phase] = d.ampel.subarray(i, i + 5), a = { nr: this.ampeln.length, gruppe, kante, r, s: s / 10, phase }; this.ampeln.push(a); this.kanten[kante].ampeln[r].push(a); }
    for (const e of this.kanten) for (const l of e.ampeln) l.sort((a, b) => a.s - b.s);
    this.halte = m.halte.map(([kante, r, s, name]) => ({ kante, r, s, name })); for (const h of this.halte) this.kanten[h.kante].halte[h.r].push(h);
    // Stellen, an denen Fußgänger die Straße queren: Art 1 einfach, 2 Zebrastreifen, 3 Ampel
    this.ueber = []; for (let i = 0; i < d.ueber.length; i += 7) { const [art, kante, s, gruppe, phase, x, y] = d.ueber.subarray(i, i + 7), u = { nr: this.ueber.length, art, kante, s: s / 10, gruppe, phase, x: x / 10, y: y / 10, wartet: 0, drauf: 0 }; this.ueber.push(u); this.kanten[kante].ueber.push(u); }
    this.gehwege(d); this.verkehrsnetz(); this.navinetz();
  }
  static zelle(x, y) { return Math.floor(x / ZELLE) * 4096 + Math.floor(y / ZELLE); }

  // Punkt auf einer Kante: s Meter in Fahrtrichtung r, dazu die Fahrtrichtung (rx, ry)
  punkt(e, r, s, ziel = {}) {
    let w = Math.max(0, Math.min(e.lang, r ? e.lang - s : s)), k = 0; while (k < e.s.length - 2 && e.s[k + 1] < w) k++;
    const l = e.s[k + 1] - e.s[k] || 1e-6, t = (w - e.s[k]) / l, dx = (e.x[k + 1] - e.x[k]) / l, dy = (e.y[k + 1] - e.y[k]) / l, v = r ? -1 : 1;
    ziel.x = e.x[k] + (e.x[k + 1] - e.x[k]) * t; ziel.y = e.y[k] + (e.y[k + 1] - e.y[k]) * t; ziel.rx = dx * v; ziel.ry = dy * v; return ziel;
  }

  // ---------- Straßen für den Verkehr ----------
  verkehrsnetz() {
    for (const e of this.kanten) {
      const zweiseitig = e.vor && e.rueck, bus = !!(e.merkmal & BUS);
      e.npc = !e.zu && e.rang >= 1 && e.lang > .5 && (!zweiseitig || e.breit >= 4.4 && Math.min(e.links, e.rechts) > 1.9) && (e.rang > 1 || e.breit >= 4.4 || !zweiseitig);
      e.nurBus = bus && !e.npc && !(e.merkmal & ENG);
      // Parkende Autos stehen auf einer Straßenseite, halb auf dem Gehweg; die Fahrspuren rücken dafür etwas zur Seite
      const wuerfel = Netz.streu(e.nr); e.parkt = 0;
      if (e.npc && e.rang <= 3 && !(e.merkmal & (BRUECKE | TUNNEL | KREISEL)) && e.lang > 34 && wuerfel < .72) {
        if (e.vor === 1 && e.rueck === 1 && e.breit >= 5.4 && e.breit < 9.5) e.parkt = wuerfel < .36 ? 1 : -1; else if (e.vor === 1 && !e.rueck && e.breit >= 4.6 && e.breit < 8) e.parkt = 1;
        if (e.parkt && (e.parkt > 0 ? e.rechts : e.links) < e.breit / 2 + 1.1) e.parkt = -e.parkt;
        if (e.parkt && (e.parkt > 0 ? e.rechts : e.links) < e.breit / 2 + 1.1 || !e.rueck && e.parkt < 0) e.parkt = 0;
      }
    }
    // Sackgassen weglassen: Fahrzeuge sollen nie wenden müssen. An abgeschnittenen Straßen am Kartenrand kommen und gehen Autos.
    const g = this.grad = this.kx.map ? new Uint16Array(this.kx.length) : null, amRand = (k) => this.kx[k] < -2925 || this.kx[k] > 2525 || this.ky[k] < -2725 || this.ky[k] > 3525;
    const bau = () => { this.raus = Array.from(this.kx, () => []); this.rein = Array.from(this.kx, () => []); for (const e of this.kanten) if (e.npc || e.nurBus) { if (e.vor) { this.raus[e.von].push(e.nr * 2); this.rein[e.nach].push(e.nr * 2); } if (e.rueck) { this.raus[e.nach].push(e.nr * 2 + 1); this.rein[e.von].push(e.nr * 2 + 1); } } };
    for (let runde = 0; runde < 60; runde++) {
      bau(); let weg = 0;
      for (const e of this.kanten) if (e.npc) for (const r of [0, 1]) {
        if (!(r ? e.rueck : e.vor)) continue; const id = e.nr * 2 + r, a = r ? e.nach : e.von, b = r ? e.von : e.nach, normal = (l) => l.some((q) => q >> 1 !== e.nr && this.kanten[q >> 1].npc);
        const vor = normal(this.raus[b]) || amRand(b), her = normal(this.rein[a]) || amRand(a);
        if (!vor || !her) { if (r) e.rueckNpc = 0; e.tot = (e.tot || 0) | 1 << r; if (!(e.vor && !(e.tot & 1)) && !(e.rueck && !(e.tot & 2))) { e.npc = false; weg++; } else if (e.vor && e.rueck) { e.npc = false; weg++; } }
      }
      if (!weg) break;
    }
    bau();
    for (let k = 0; k < g.length; k++) { const s = new Set(); for (const q of this.raus[k]) if (this.kanten[q >> 1].npc) s.add(q >> 1); for (const q of this.rein[k]) if (this.kanten[q >> 1].npc) s.add(q >> 1); g[k] = s.size; }
    // Wie weit vor einer Kreuzung endet die Spur? So weit, dass man vor der querenden Straße steht
    const richtung = (e, ende) => { const p = this.punkt(e, ende, Math.min(9, e.lang)), q = { x: this.kx[ende ? e.nach : e.von], y: this.ky[ende ? e.nach : e.von] }, l = Math.hypot(p.x - q.x, p.y - q.y) || 1; return [(p.x - q.x) / l, (p.y - q.y) / l]; };
    const an = Array.from(this.kx, () => []); for (const e of this.kanten) if (e.npc || e.nurBus) { an[e.von].push([e, 0, richtung(e, 0)]); an[e.nach].push([e, 1, richtung(e, 1)]); }
    for (const l of an) if (l.length > 2) for (const [e, ende, a] of l) {
      let weit = 2.2; for (const [o, , b] of l) { if (o === e) continue; const c = a[0] * b[0] + a[1] * b[1], w = Math.abs(a[0] * b[1] - a[1] * b[0]); if (c > -.86) weit = Math.max(weit, (o.breit / 2 + 1) / Math.max(w, .35)); }
      e.rand[ende] = Math.min(weit, 13, e.lang * .45);
    }
    this.kreuzung = Uint8Array.from(an, (l) => (l.length > 2 ? 1 : 0));
    this.drin = Array.from(this.kx, () => null); this.naht = Array.from(this.kx, () => null);       // wer ist gerade auf der Kreuzung, wer kommt?
    this.manoever = new Map(); this.fahrbar = this.kanten.filter((e) => e.npc);
  }
  static streu(n) { const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); }

  // Seitlicher Abstand der Spur j (0 = ganz rechts) von der Straßenmitte, nach rechts in Fahrtrichtung
  versatz(e, r, j) {
    const n = r ? e.rueck : e.vor, W = e.breit, lw = W / ((e.vor + e.rueck) || 1), platz = r ? e.links : e.rechts; let o;
    if (e.parkt) o = (e.parkt > 0) === !r ? (e.rueck ? W / 2 - 2.25 : -(W / 2 - 1.15)) : W / 2 - 1.05; else o = W / 2 - (Math.min(j, n - 1) + .5) * lw;
    return Math.max(-(r ? e.rechts : e.links) + 1.15, Math.min(o, platz - 1.15));
  }

  // Spur als Punktreihe mit 1 m Abstand, vom Rand der einen bis zum Rand der nächsten Kreuzung
  spur(e, r, j) {
    const key = `${r}${j}`; e.spuren ||= {}; if (e.spuren[key]) return e.spuren[key];
    const o = this.versatz(e, r, j), a = e.rand[r], b = e.lang - e.rand[1 - r], n = Math.max(1, Math.round(b - a)), x = new Float32Array(n + 1), y = new Float32Array(n + 1), p = {};
    // seitlich verschobene Eckpunkte; an Knicken wird die Verschiebung gemittelt
    const z = e.x.length, ox = [], oy = [], os = []; for (let k = 0; k < z; k++) {
      const i = r ? z - 1 - k : k, v = r ? i + 1 : i - 1, w = r ? i - 1 : i + 1; let nx = 0, ny = 0;
      for (const [s, t] of [[v, i], [i, w]]) if (s >= 0 && t >= 0 && s < z && t < z) { const dx = e.x[t] - e.x[s], dy = e.y[t] - e.y[s], l = Math.hypot(dx, dy) || 1; nx += dy / l; ny -= dx / l; }
      const l = Math.hypot(nx, ny) || 1, eng = Math.max(.6, l / (k && k < z - 1 ? 2 : 1)); ox.push(e.x[i] + nx / l * o / eng); oy.push(e.y[i] + ny / l * o / eng); os.push(r ? e.lang - e.s[i] : e.s[i]);
    }
    let k = 0; for (let i = 0; i <= n; i++) { const s = a + (b - a) * i / n; while (k < z - 2 && os[k + 1] < s) k++; const t = Math.max(0, Math.min(1, (s - os[k]) / (os[k + 1] - os[k] || 1e-6))); x[i] = ox[k] + (ox[k + 1] - ox[k]) * t; y[i] = oy[k] + (oy[k + 1] - oy[k]) * t; }
    const kopf = (i, q) => { const l = Math.hypot(x[q] - x[i], y[q] - y[i]); if (l < .05) { this.punkt(e, r, i ? b : a, p); return [p.rx, p.ry]; } return [(x[q] - x[i]) / l, (y[q] - y[i]) / l]; };
    const s = { e, r, j, x, y, n, a, lang: b - a, ra: kopf(0, Math.min(2, n)), re: kopf(Math.max(0, n - 2), n) };
    if (n >= 2) { /* Richtung am Ende zeigt nach vorn */ } return (e.spuren[key] = s);
  }

  // Weg über eine Kreuzung von Spur A nach Spur B: eine weiche Kurve, ebenfalls mit etwa 1 m Abstand
  ueberfahrt(A, B) {
    const key = (A.e.nr * 2 + A.r) * 8 + A.j + ',' + ((B.e.nr * 2 + B.r) * 8 + B.j); let m = this.manoever.get(key); if (m) return m;
    const x1 = A.x[A.n], y1 = A.y[A.n], x2 = B.x[0], y2 = B.y[0], d = Math.hypot(x2 - x1, y2 - y1), [ax, ay] = A.re, [bx, by] = B.ra;
    const w = Math.atan2(ax * by - ay * bx, ax * bx + ay * by), t = Math.min(Math.PI, Math.abs(w)), k = d * (t < .05 ? 1 / 3 : 4 / 3 * Math.tan(t / 4) / (2 * Math.sin(t / 2)));
    const n = Math.max(1, Math.round(d * (1 + t * .08))), x = new Float32Array(n + 1), y = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) { const u = i / n, v = 1 - u, p = v * v * v, q = 3 * v * v * u, r = 3 * v * u * u, s = u * u * u; x[i] = p * x1 + q * (x1 + ax * k) + r * (x2 - bx * k) + s * x2; y[i] = p * y1 + q * (y1 + ay * k) + r * (y2 - by * k) + s * y2; }
    m = { key, von: A, nach: B, knoten: A.r ? A.e.von : A.e.nach, x, y, n, winkel: w, art: w > .5 ? 'links' : w < -.5 ? 'rechts' : 'gerade', regel: A.e.regel[A.r], kreuzt: new Map(), x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
    this.manoever.set(key, m); return m;
  }
  // Kommen sich zwei Wege über dieselbe Kreuzung in die Quere?
  kreuzen(m, o) {
    if (m === o || m.von === o.von) return false; let k = m.kreuzt.get(o.key); if (k !== undefined) return k;
    k = false; if (m.x0 < o.x1 + 2.3 && m.x1 > o.x0 - 2.3 && m.y0 < o.y1 + 2.3 && m.y1 > o.y0 - 2.3) out: for (let i = 0; i <= m.n; i++) for (let j = 0; j <= o.n; j++) if ((m.x[i] - o.x[j]) ** 2 + (m.y[i] - o.y[j]) ** 2 < 4.4) { k = true; break out; }
    m.kreuzt.set(o.key, k); o.kreuzt.set(m.key, k); return k;
  }

  // ---------- Ampeln ----------
  // Zwei Phasen: 18 s und 14 s Grün, dazwischen Gelb, kurz alles Rot, dann Rot-Gelb.  Zurück: 'gruen' | 'gelb' | 'rot' | 'rotgelb'
  ampelStand(gruppe, phase, zeit) {
    const T = 44, t = (zeit + gruppe * 7.3) % T;        // 0–18 Grün 1, 18–21 Gelb 1, 21–23 Rot, 23–24 Rot-Gelb 2, 24–38 Grün 2, 38–41 Gelb 2, 41–43 Rot, 43–44 Rot-Gelb 1
    if (!phase) return t < 18 ? 'gruen' : t < 21 ? 'gelb' : t < 43 ? 'rot' : 'rotgelb';
    return t < 23 ? 'rot' : t < 24 ? 'rotgelb' : t < 38 ? 'gruen' : t < 41 ? 'gelb' : 'rot';
  }
  // Fußgänger dürfen los, solange die Autos dort noch länger Rot haben
  fussGruen(u, zeit) { const T = 44, t = (zeit + u.gruppe * 7.3) % T; return u.phase ? t < 15 || t > 42.5 : t > 22.5 && t < 35; }

  // ---------- Wo bin ich? ----------
  // Nächste Straße: { e, ab (Meter bis zum Fahrbahnrand), mitte (Meter bis zur Mitte), x, y, kurs, s }
  strasseBei(x, y, weit = 1, nur = null) {
    let b = null; const cx = Math.floor(x / ZELLE), cy = Math.floor(y / ZELLE);
    for (let i = cx - weit; i <= cx + weit; i++) for (let j = cy - weit; j <= cy + weit; j++) { const c = this.zellen.get(i * 4096 + j); if (c) for (const q of c) {
      const e = this.kanten[Math.floor(q / 1024)], k = q % 1024; if (nur && !nur(e)) continue;
      const ax = e.x[k], ay = e.y[k], bx = e.x[k + 1] - ax, by = e.y[k + 1] - ay, l = bx * bx + by * by, t = l ? Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by) / l)) : 0, px = ax + bx * t, py = ay + by * t, mitte = Math.hypot(x - px, y - py), ab = mitte - e.breit / 2;
      if (!b || ab < b.ab) b = { e, ab, mitte, x: px, y: py, kurs: Math.atan2(bx, by), s: e.s[k] + Math.sqrt(l) * t };
    } }
    return b;
  }

  // ---------- Navi ----------
  // Alle Straßen, auf denen man wirklich überall hinkommt (größter zusammenhängender Teil, Einbahnstraßen beachtet)
  navinetz() {
    const n = this.kx.length, vor = Array.from({ length: n }, () => []), rueck = Array.from({ length: n }, () => []);
    for (const e of this.kanten) if (!e.zu) { if (e.vor) { vor[e.von].push(e.nach); rueck[e.nach].push(e.von); } if (e.rueck) { vor[e.nach].push(e.von); rueck[e.von].push(e.nach); } }
    const flut = (start, l) => { const da = new Uint8Array(n), s = [start]; da[start] = 1; while (s.length) for (const k of l[s.pop()]) if (!da[k]) { da[k] = 1; s.push(k); } return da; };
    const mitte = this.strasseBei(130, 40, 4, (e) => !e.zu && e.rang >= 4).e.von, a = flut(mitte, vor), b = flut(mitte, rueck); this.dabei = a.map((v, i) => v & b[i]);
    this.wege = Array.from({ length: n }, () => []); for (const e of this.kanten) { e.navi = !e.zu && !!this.dabei[e.von] && !!this.dabei[e.nach]; if (!e.navi) continue; if (e.vor) this.wege[e.von].push(e.nr * 2); if (e.rueck) this.wege[e.nach].push(e.nr * 2 + 1); }
  }
  // Schnellster Weg (Verfahren "A*"): immer dort weitersuchen, wo es am aussichtsreichsten ist. Ergebnis: Liste von Punkten [x, y]
  route(x1, y1, x2, y2) {
    const von = this.strasseBei(x1, y1, 5, (e) => e.navi), nach = this.strasseBei(x2, y2, 5, (e) => e.navi); if (!von || !nach) return null;
    const n = this.kx.length, zeit = new Float64Array(n).fill(Infinity), her = new Int32Array(n).fill(-1), haufen = [], V = 24;
    const kosten = (e, l) => l / Math.min(V, Math.max(2.5, e.tempo / 3.6 * (e.rang ? 1 : .6))) + (e.ampeln[0].length + e.ampeln[1].length ? 4 : 0) + 1.2, luft = (k) => Math.hypot(this.kx[k] - nach.x, this.ky[k] - nach.y) / V;
    const rein = (w, k) => { let i = haufen.push([w, k]) - 1; while (i) { const e = (i - 1) >> 1; if (haufen[e][0] <= haufen[i][0]) break; [haufen[e], haufen[i]] = [haufen[i], haufen[e]]; i = e; } };
    const raus = () => { const o = haufen[0], l = haufen.pop(); if (haufen.length) { haufen[0] = l; let i = 0; for (;;) { let k = i, a = 2 * i + 1; if (a < haufen.length && haufen[a][0] < haufen[k][0]) k = a; if (++a < haufen.length && haufen[a][0] < haufen[k][0]) k = a; if (k === i) break; [haufen[k], haufen[i]] = [haufen[i], haufen[k]]; i = k; } } return o; };
    const punkte = (e, a, b) => { const l = [], v = a < b ? 1 : -1, p = this.punkt(e, 0, a); l.push([p.x, p.y]); for (let i = v > 0 ? 0 : e.s.length - 1; i >= 0 && i < e.s.length; i += v) if ((e.s[i] - a) * v > .01 && (b - e.s[i]) * v > .01) l.push([e.x[i], e.y[i]]); const q = this.punkt(e, 0, b); l.push([q.x, q.y]); return l; };
    // liegt das Ziel gleich vorn auf derselben Straße?
    if (von.e === nach.e && (nach.s >= von.s ? von.e.vor : von.e.rueck)) return punkte(von.e, von.s, nach.s);
    if (von.e.vor) { zeit[von.e.nach] = kosten(von.e, von.e.lang - von.s); her[von.e.nach] = von.e.nr * 2; rein(zeit[von.e.nach] + luft(von.e.nach), von.e.nach); }
    if (von.e.rueck) { const z = kosten(von.e, von.s); if (z < zeit[von.e.von]) { zeit[von.e.von] = z; her[von.e.von] = von.e.nr * 2 + 1; rein(z + luft(von.e.von), von.e.von); } }
    const E = nach.e; let bestes = Infinity, ende = -1;
    while (haufen.length) {
      const [w, k] = raus(); if (w >= bestes) break; if (w > zeit[k] + luft(k) + 1e-6) continue;
      if (k === E.von && E.vor && zeit[k] + kosten(E, nach.s) < bestes) { bestes = zeit[k] + kosten(E, nach.s); ende = E.nr * 2; }
      if (k === E.nach && E.rueck && zeit[k] + kosten(E, E.lang - nach.s) < bestes) { bestes = zeit[k] + kosten(E, E.lang - nach.s); ende = E.nr * 2 + 1; }
      for (const id of this.wege[k]) { if (id === (her[k] ^ 1)) continue; const e = this.kanten[id >> 1], b = id & 1 ? e.von : e.nach, z = zeit[k] + kosten(e, e.lang); if (z < zeit[b]) { zeit[b] = z; her[b] = id; rein(z + luft(b), b); } }
    }
    if (ende < 0) return null;
    const teile = [punkte(E, ende & 1 ? E.lang : 0, nach.s)]; let k = ende & 1 ? E.nach : E.von;
    for (let schutz = 0; schutz < 5000; schutz++) { const id = her[k], e = this.kanten[id >> 1], r = id & 1; if (e === von.e && k === (r ? e.von : e.nach) && (zeit[k] <= kosten(e, r ? von.s : e.lang - von.s) + 1e-6)) { teile.push(punkte(e, von.s, r ? 0 : e.lang)); break; } teile.push(punkte(e, r ? e.lang : 0, r ? 0 : e.lang)); k = r ? e.nach : e.von; }
    const weg = []; for (const t of teile.reverse()) for (const p of t) { const l = weg[weg.length - 1]; if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > .3) weg.push(p); } return weg;
  }

  // ---------- Gehwege ----------
  gehwege(d) {
    const n = d.fvon.length; this.wegstuecke = []; this.fussKnoten = []; let q = 0;
    for (let i = 0; i < n; i++) {
      const z = d.fzahl[i], x = new Float32Array(z), y = new Float32Array(z), s = new Float32Array(z); let X = d.fax[i], Y = d.fay[i]; x[0] = X / 100; y[0] = Y / 100;
      for (let k = 1; k < z; k++) { X += d.fdx[q]; Y += d.fdy[q]; q++; x[k] = X / 100; y[k] = Y / 100; s[k] = s[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]); }
      const w = { nr: i, von: d.fvon[i], nach: d.fnach[i], x, y, s, lang: s[z - 1], breit: d.fbreit[i] / 10, ueber: d.fueber[i] === 65535 ? null : this.ueber[d.fueber[i]] }; this.wegstuecke.push(w);
      for (const k of [w.von, w.nach]) (this.fussKnoten[k] ||= []).push(i);
      if (w.ueber) { let b = 1e9; for (let k = 0; k + 1 < z; k++) { const bx = x[k + 1] - x[k], by = y[k + 1] - y[k], l = bx * bx + by * by, t = l ? Math.min(1, Math.max(0, ((w.ueber.x - x[k]) * bx + (w.ueber.y - y[k]) * by) / l)) : 0, ab = Math.hypot(x[k] + bx * t - w.ueber.x, y[k] + by * t - w.ueber.y); if (ab < b) { b = ab; w.querS = s[k] + Math.sqrt(l) * t; } } w.halb = this.kanten[w.ueber.kante].breit / 2 + .4; }
    }
    this.fussZellen = new Map(); for (const w of this.wegstuecke) { const f = Netz.zelle(w.x[w.x.length >> 1], w.y[w.y.length >> 1]); let l = this.fussZellen.get(f); if (!l) this.fussZellen.set(f, l = []); l.push(w); }
  }
  // Gehwegstücke in einem Umkreis
  wegeUm(x, y, umkreis) { const l = [], a = Math.floor((x - umkreis) / ZELLE), b = Math.floor((x + umkreis) / ZELLE), c = Math.floor((y - umkreis) / ZELLE), e = Math.floor((y + umkreis) / ZELLE); for (let i = a; i <= b; i++) for (let j = c; j <= e; j++) { const f = this.fussZellen.get(i * 4096 + j); if (f) l.push(...f); } return l; }

  // ---------- Plätze für geparkte Autos ----------
  *parkplaetze() {
    for (const e of this.kanten) {
      if (!e.parkt) continue; const r = e.parkt > 0 ? 0 : 1, seite = e.breit / 2 - .1, p = {}; let z = Netz.streu(e.nr + .5), s = e.rand[r] + 7 + z * 14; const ende = e.lang - e.rand[1 - r] - 7;
      for (let nr = 0; s < ende; nr++) {
        z = Netz.streu(e.nr * 31 + nr * 7 + .25); const frei = e.ueber.every((u) => Math.abs((r ? e.lang - u.s : u.s) - s) > 8) && e.halte[r].every((h) => Math.abs(h.s - s) > 16) && e.ampeln[r].every((a) => a.s - s > 14 || s - a.s > 5);
        if (frei) { this.punkt(e, r, s, p); yield { x: p.x + p.ry * seite, y: p.y - p.rx * seite, kurs: Math.atan2(p.rx, -p.ry), z, e }; }
        s += z < .5 ? 6 + z * 3 : 9 + z * 46;
      }
    }
  }
}
