// Alles, wogegen man laufen oder fahren kann: Hauswände, Brückengeländer, Stützen und Baumstämme.
// Von oben gesehen sind Wände einfache Strecken. Ein Raster aus 8-Meter-Feldern sagt schnell, welche in der Nähe sind.
import { HOEHE0, KARTE } from './gemeinsam.js';

const FELD = 8, SPALTEN = Math.ceil(KARTE.breit / FELD), ZEILEN = Math.ceil(KARTE.hoch / FELD);
const vz = (v) => (v > 32767 ? v - 65536 : v);

export class Hindernisse {
  // haeuser: entpackte haeuser.bin, extra: Strecken von den Brücken, baeume: Baeume
  constructor(haeuser, extra, baeume) {
    this.baeume = baeume;
    const { meta, zahl, tab } = haeuser, n = zahl.length, spalte = (k) => tab.subarray(k * n, (k + 1) * n);
    const [tx, ty, tz] = [0, 1, 2].map((k) => { const a = new Uint16Array(n), t = spalte(k); let s = 0; for (let i = 0; i < n; i++) a[i] = s = (s + t[i]) & 65535; return a; });
    const winkel = spalte(3), breite = spalte(4), links = spalte(5), rechts = spalte(6), hoch = spalte(7), art = spalte(9);
    const s = [];                                 // je Strecke: x1, y1, x2, y2, unten, oben
    this.pfosten = [];
    let f = 0;
    for (const b of meta.bloecke) for (let k = 0; k < b.flaechen; k++, f++) {
      const typ = art[f] & 255;
      if (typ === 15 || !breite[f]) continue;     // Dächer
      const x = b.x + vz(tx[f]) / meta.mass, y = b.y + vz(ty[f]) / meta.mass, z = meta.z0 - HOEHE0 + vz(tz[f]) / meta.mass;
      if (typ === 14) { s.push(x - .12, y, x + .12, y, z, z + links[f] / 100, x, y - .12, x, y + .12, z, z + links[f] / 100); continue; }     // Stütze
      const w = winkel[f] / 65536 * Math.PI * 2, l = breite[f] / 100;
      s.push(x, y, x - Math.sin(w) * l, y + Math.cos(w) * l, z - .4, z + Math.max(links[f], rechts[f], hoch[f]) / 100);
    }
    this.tore(meta.tore || [], s);
    this.haeuser = s.length / 6;                  // ab hier: Geländer und Pfeiler
    for (const e of extra) s.push(...e);
    this.s = new Float32Array(s);
    // Raster füllen: erst zählen, dann eintragen
    const anzahl = this.s.length / 6, start = new Uint32Array(SPALTEN * ZEILEN + 1);
    const felder = (i, tu) => {
      const q = this.s, x1 = (q[i * 6] - KARTE.links) / FELD, y1 = (q[i * 6 + 1] - KARTE.unten) / FELD, x2 = (q[i * 6 + 2] - KARTE.links) / FELD, y2 = (q[i * 6 + 3] - KARTE.unten) / FELD;
      const schritte = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 3)); let alt = -1;
      for (let k = 0; k <= schritte; k++) {
        const cx = Math.floor(x1 + (x2 - x1) * k / schritte), cy = Math.floor(y1 + (y2 - y1) * k / schritte), c = cy * SPALTEN + cx;
        if (c !== alt && cx >= 0 && cy >= 0 && cx < SPALTEN && cy < ZEILEN) tu(c);
        alt = c;
      }
    };
    for (let i = 0; i < anzahl; i++) felder(i, (c) => start[c + 1]++);
    for (let c = 0; c < SPALTEN * ZEILEN; c++) start[c + 1] += start[c];
    const ende = start.slice(), eintrag = new Uint32Array(start[SPALTEN * ZEILEN]);
    for (let i = 0; i < anzahl; i++) felder(i, (c) => { eintrag[ende[c]++] = i; });
    this.start = start; this.eintrag = eintrag;
  }

  // Torbögen: Wände, durch die eine Straße führt, bekommen eine Lücke; dafür gibt es links und rechts Tunnelwände
  tore(liste, s) {
    for (const [ax, ay, bx, by, w, grund, h] of liste) {
      const l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, z = grund - HOEHE0, n = s.length;
      for (let i = 0; i < n; i += 6) {
        // Endpunkte der Wand entlang (p) und quer (q) zur Durchfahrt
        const p1 = (s[i] - ax) * dx + (s[i + 1] - ay) * dy, q1 = (s[i + 1] - ay) * dx - (s[i] - ax) * dy, p2 = (s[i + 2] - ax) * dx + (s[i + 3] - ay) * dy, q2 = (s[i + 3] - ay) * dx - (s[i + 2] - ax) * dy;
        if (Math.min(q1, q2) > w || Math.max(q1, q2) < -w || Math.abs(q2 - q1) < .01) continue;
        const t = Math.max(0, Math.min(1, -q1 / (q2 - q1))), p = p1 + (p2 - p1) * t; if (p < -.9 || p > l + .9 || s[i + 4] > z + h) continue;
        const [x1, y1, x2, y2, u, o] = s.slice(i, i + 6), an = (q) => { const f = Math.max(0, Math.min(1, (q - q1) / (q2 - q1))); return [x1 + (x2 - x1) * f, y1 + (y2 - y1) * f]; };
        const a = an(q1 < q2 ? -w : w), b = an(q1 < q2 ? w : -w);
        s[i + 2] = a[0]; s[i + 3] = a[1]; s.push(b[0], b[1], x2, y2, u, o, a[0], a[1], b[0], b[1], z + h, o);
      }
      for (const q of [-w, w]) s.push(ax - dy * q, ay + dx * q, bx - dy * q, by + dx * q, z - 1, z + h);
    }
  }

  // Alle Strecken in den Feldern rund um einen Bereich
  strecken(x0, y0, x1, y1, tu) {
    const a = Math.max(0, Math.floor((x0 - KARTE.links) / FELD)), b = Math.min(SPALTEN - 1, Math.floor((x1 - KARTE.links) / FELD));
    const c = Math.max(0, Math.floor((y0 - KARTE.unten) / FELD)), d = Math.min(ZEILEN - 1, Math.floor((y1 - KARTE.unten) / FELD));
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const f = j * SPALTEN + i; for (let k = this.start[f]; k < this.start[f + 1]; k++) tu(this.eintrag[k] * 6); }
  }

  // Schiebt einen Kreis (Mitte x/y, Radius r, Höhe von unten bis oben) aus allen Hindernissen heraus.
  // Zurück: { x, y } neue Mitte und { nx, ny } Richtung des Stoßes (0, 0 = frei)
  schiebe(x, y, r, unten, oben) {
    const q = this.s; let nx = 0, ny = 0;
    const weg = (px, py, rand) => {               // px/py = nächster Punkt des Hindernisses
      const dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
      if (d >= rand || d < 1e-6) return;
      const s = (rand - d) / d; x += dx * s; y += dy * s; nx += dx / d; ny += dy / d;
    };
    for (let runde = 0; runde < 3; runde++) {
      const vorher = nx + ny;
      this.strecken(x - r, y - r, x + r, y + r, (i) => {
        if (q[i + 4] > oben || q[i + 5] < unten + .35) return;        // darüber oder niedriger als eine Stufe
        const ax = q[i], ay = q[i + 1], bx = q[i + 2] - ax, by = q[i + 3] - ay, l = bx * bx + by * by;
        const t = l ? Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by) / l)) : 0;
        weg(ax + bx * t, ay + by * t, r);
      });
      if (nx + ny === vorher) break;
    }
    this.baeume.inDerNaehe(x, -y, r + 1, (i) => {
      const o = this.baeume.ort, h = this.baeume.mass[i * 3];
      if (h > 3 && o[i * 4 + 1] < oben) weg(o[i * 4], -o[i * 4 + 2], r + .08 + h * .013);
    });
    this.moebel?.schiebe(x, y, r, unten, oben, weg);
    const l = Math.hypot(nx, ny);
    return { x, y, nx: l ? nx / l : 0, ny: l ? ny / l : 0 };
  }

  // Wie weit ist der Blick von a nach b frei? 1 = ganz, sonst Anteil bis zur ersten Wand (für die Kamera)
  frei(ax, ay, az, bx, by, bz) {
    const q = this.s, dx = bx - ax, dy = by - ay; let beste = 1;
    this.strecken(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (i) => {
      const ex = q[i + 2] - q[i], ey = q[i + 3] - q[i + 1], n = dx * ey - dy * ex;
      if (Math.abs(n) < 1e-9) return;
      const t = ((q[i] - ax) * ey - (q[i + 1] - ay) * ex) / n, u = ((q[i] - ax) * dy - (q[i + 1] - ay) * dx) / n;
      if (t <= 0 || t >= beste || u < 0 || u > 1) return;
      const z = az + (bz - az) * t;
      if (z > q[i + 4] && z < q[i + 5]) beste = t;
    });
    return beste;
  }
}
