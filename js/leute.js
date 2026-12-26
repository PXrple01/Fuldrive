// Passanten: verschiedene Menschen auf den Gehwegen. Sie warten an Ampeln und Haltestellen, reden, telefonieren, springen vor Autos zur Seite
// und fallen um, wenn sie angefahren werden. Figuren und Bewegungen: "Microsoft Rocketbox" (MIT-Lizenz), siehe pipeline/leute_packen.py.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, KARTE } from './gemeinsam.js';
import { LeuteSchatten } from './schatten.js';

const N = 23, PLAETZE = 72;                       // Knochen je Mensch, höchstens so viele Menschen gleichzeitig
const zufall = (a = 1, b = 0) => b + Math.random() * (a - b), klemme = (v, a, b) => Math.max(a, Math.min(b, v)), wickel = (w) => Math.atan2(Math.sin(w), Math.cos(w));
const [BECKEN, HALS, KOPF, L_ARM, L_ELLE, L_HAND, R_ARM, R_ELLE, R_HAND, L_BEIN, L_KNIE, L_FUSS, R_BEIN, R_KNIE, R_FUSS] = [1, 5, 6, 8, 9, 10, 12, 13, 14, 15, 16, 17, 19, 20, 21];

const VERTEX = /* glsl */`
in vec4 aKnochen, aGewicht;
in vec4 iOrt, iArt;                               // Fußpunkt und Zeile im Knochenbild;  Größe, Farbton, Bodenhöhe, Helligkeit der Kleidung
uniform highp sampler2D tKnochen;
out vec3 vWelt, vN; out vec2 vUV; flat out vec4 vArt;
void main(){
  mat3x4 M = mat3x4(0.); int z = int(iOrt.w + .5);
  for (int i = 0; i < 4; i++) { if (aGewicht[i] < .004) continue; int k = int(aKnochen[i] + .5) * 3; M += aGewicht[i] * mat3x4(texelFetch(tKnochen, ivec2(k, z), 0), texelFetch(tKnochen, ivec2(k + 1, z), 0), texelFetch(tKnochen, ivec2(k + 2, z), 0)); }
  vWelt = vec4(position * 3.2767 * iArt.x, 1.) * M + iOrt.xyz; vN = vec4(normal, 0.) * M; vUV = uv; vArt = iArt;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWelt, 1.);
}`;
const FRAGMENT = /* glsl */`
in vec3 vWelt, vN; in vec2 vUV; flat in vec4 vArt;
uniform sampler2D tFigur;
void main(){
  vec4 b = texture(tFigur, vUV); float weit = distance(cameraPosition, vWelt);
  if (weit < 1.0 && zufall(floor(gl_FragCoord.xy)) > smoothstep(.3, 1.0, weit)) discard;
  float a = clamp((b.a - .5) / max(fwidth(b.a), .001) + .5, 0., 1.); if (a < .05) discard;
  vec3 n = normalize(vN), v = normalize(cameraPosition - vWelt); if (!gl_FrontFacing) n = -n;
  // Kleidung umfärben, Haut und Gesicht bleiben
  float rg = b.r - b.g, istHaut = step(b.b, b.g + .02) * smoothstep(.02, .06, rg) * (1. - smoothstep(.24, .32, rg)), stoff = (1. - istHaut) * step(vUV.x, .6666);
  vec3 k = b.rgb * b.rgb, g = vec3(.57735); vec3 t = k * cos(vArt.y) + cross(g, k) * sin(vArt.y) + g * dot(g, k) * (1. - cos(vArt.y)); k = mix(k, max(t, 0.) * vArt.w, stoff);
  vec2 lk = lichtkarte(vec2(vWelt.x, -vWelt.z)); float ueber = vWelt.y - vArt.z, sonne = sonnig(vWelt, uSonne, smoothstep(-.5, .5, ueber - lk.x + .3)), s = max(dot(n, uSonne), 0.) * sonne, weich = max(dot(n, uSonne) * .75 + .25, 0.) * sonne;
  vec3 licht = SONNENLICHT * mix(s, mix(s, weich, .6), istHaut) + (HIMMELSLICHT * (.62 + .38 * n.y) * 1.25 + vec3(.17, .16, .135) * (.55 - .45 * n.y) * (.6 + .4 * sonne)) * mix(.55, 1., lk.y);
  float rand = pow(1. - max(dot(n, v), 0.), 4.);
  bild = ausgabe(dunst(k * licht + himmelsfarbe(reflect(-v, n)) * rand * .10 * lk.y, vWelt)); bild.a = a;
}`;

// ---------- Rechnen mit Drehungen (x, y, z, w) in flachen Listen ----------
const mal = (a, i, b, j, z, k) => { const x = a[i], y = a[i + 1], q = a[i + 2], w = a[i + 3], X = b[j], Y = b[j + 1], Q = b[j + 2], W = b[j + 3]; z[k] = w * X + x * W + y * Q - q * Y; z[k + 1] = w * Y - x * Q + y * W + q * X; z[k + 2] = w * Q + x * Y - y * X + q * W; z[k + 3] = w * W - x * X - y * Y - q * Q; };
const drehe = (q, i, x, y, z, o, k) => { const X = q[i], Y = q[i + 1], Z = q[i + 2], W = q[i + 3], a = 2 * (Y * z - Z * y), b = 2 * (Z * x - X * z), c = 2 * (X * y - Y * x); o[k] = x + W * a + Y * c - Z * b; o[k + 1] = y + W * b + Z * a - X * c; o[k + 2] = z + W * c + X * b - Y * a; };
const um = (a, i, z, k) => { z[k] = -a[i]; z[k + 1] = -a[i + 1]; z[k + 2] = -a[i + 2]; z[k + 3] = a[i + 3]; };
const mische = (a, i, b, j, t, z, k) => { const v = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3] < 0 ? -t : t, u = 1 - t, x = a[i] * u + b[j] * v, y = a[i + 1] * u + b[j + 1] * v, q = a[i + 2] * u + b[j + 2] * v, w = a[i + 3] * u + b[j + 3] * v, l = 1 / Math.sqrt(x * x + y * y + q * q + w * w || 1); z[k] = x * l; z[k + 1] = y * l; z[k + 2] = q * l; z[k + 3] = w * l; };
const t1 = new Float64Array(16), t2 = new Float64Array(16), t3 = new Float64Array(16);
// kürzeste Drehung von Richtung a nach Richtung b (beide werden normiert)
const vonNach = (ax, ay, az, bx, by, bz, z, k) => { const l = 1 / (Math.hypot(ax, ay, az) || 1), m = 1 / (Math.hypot(bx, by, bz) || 1); ax *= l; ay *= l; az *= l; bx *= m; by *= m; bz *= m; let x = ay * bz - az * by, y = az * bx - ax * bz, q = ax * by - ay * bx, w = 1 + ax * bx + ay * by + az * bz; if (w < 1e-4) { [x, y, q, w] = Math.abs(ax) > .7 ? [-ay, ax, 0, 0] : [0, -az, ay, 0]; } const n = 1 / Math.hypot(x, y, q, w); z[k] = x * n; z[k + 1] = y * n; z[k + 2] = q * n; z[k + 3] = w * n; };
// Drehung aus zwei Achsen: x-Achse genau, y-Achse ungefähr (oder umgekehrt)
const ausAchsen = (xx, xy, xz, yx, yy, yz, yGenau, z, k) => {
  let l; if (yGenau) { l = 1 / (Math.hypot(yx, yy, yz) || 1); yx *= l; yy *= l; yz *= l; const d = xx * yx + xy * yy + xz * yz; xx -= yx * d; xy -= yy * d; xz -= yz * d; l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l; } else { l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l; const d = xx * yx + xy * yy + xz * yz; yx -= xx * d; yy -= xy * d; yz -= xz * d; l = 1 / (Math.hypot(yx, yy, yz) || 1); yx *= l; yy *= l; yz *= l; }
  const zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx, sp = xx + yy + zz;
  if (sp > 0) { const s = .5 / Math.sqrt(sp + 1); z[k + 3] = .25 / s; z[k] = (yz - zy) * s; z[k + 1] = (zx - xz) * s; z[k + 2] = (xy - yx) * s; }
  else if (xx > yy && xx > zz) { const s = 2 * Math.sqrt(1 + xx - yy - zz); z[k + 3] = (yz - zy) / s; z[k] = .25 * s; z[k + 1] = (yx + xy) / s; z[k + 2] = (zx + xz) / s; }
  else if (yy > zz) { const s = 2 * Math.sqrt(1 + yy - xx - zz); z[k + 3] = (zx - xz) / s; z[k] = (yx + xy) / s; z[k + 1] = .25 * s; z[k + 2] = (zy + yz) / s; }
  else { const s = 2 * Math.sqrt(1 + zz - xx - yy); z[k + 3] = (xy - yx) / s; z[k] = (zx + xz) / s; z[k + 1] = (zy + yz) / s; z[k + 2] = .25 * s; }
};

// Höhe eines Autos entlang seiner Länge, damit Menschen über die Motorhaube rollen können
const profil = (t) => (t.profil ||= (() => {
  const n = Math.ceil(t.laenge / .1) + 1, h = new Float32Array(n), lin = (l, s, z) => { if (z < l[0][0] || z > l[l.length - 1][0]) return 0; let i = 0; while (i < l.length - 2 && z > l[i + 1][0]) i++; return l[i][s] + (l[i + 1][s] - l[i][s]) * (z - l[i][0]) / (l[i + 1][0] - l[i][0]); };
  for (let i = 0; i < n; i++) { const z = -t.laenge / 2 + i * .1; h[i] = t.koerper ? Math.max(lin(t.koerper, 2, klemme(z, t.koerper[0][0], t.koerper[t.koerper.length - 1][0])), t.haus ? lin(t.haus, 1, z) : 0) : t.zweirad ? .85 : t.hoehe; } return h;
})());

// ---------- Umfallen ----------
// 15 Punkte (Gelenke) mit festen Abständen, die von Schwerkraft, Boden, Wänden und Autos bewegt werden
const GELENK = [BECKEN, HALS, KOPF, L_ARM, R_ARM, L_ELLE, R_ELLE, L_HAND, R_HAND, L_BEIN, R_BEIN, L_KNIE, R_KNIE, L_FUSS, R_FUSS], DICKE = [.12, .08, .115, .07, .07, .05, .05, .045, .045, .10, .10, .065, .065, .06, .06];
const STAEBE = [[0, 1, .8], [0, 3, .7], [0, 4, .7], [0, 9, 1], [0, 10, 1], [1, 3, 1], [1, 4, 1], [1, 9, .7], [1, 10, .7], [3, 4, 1], [9, 10, 1], [3, 9, .6], [4, 10, .6], [3, 10, .6], [4, 9, .6], [3, 5, 1], [5, 7, 1], [4, 6, 1], [6, 8, 1], [9, 11, 1], [11, 13, 1], [10, 12, 1], [12, 14, 1], [1, 2, 1]];
const ABSTAND = [[2, 3, .85, 1.12], [2, 4, .85, 1.12], [2, 0, .8, 1.1], [7, 3, .45, 9], [8, 4, .45, 9], [13, 9, .5, 9], [14, 10, .5, 9], [11, 12, .6, 2.6], [13, 14, .5, 3.2], [11, 1, .45, 9], [12, 1, .45, 9]];

class Fall {
  constructor(m, vx, vy, vz, wucht) {
    this.m = m; const p = this.p = new Float64Array(45), o = this.o = new Float64Array(45), P = m.P; this.W0 = Float64Array.from(m.W); this.P0 = Float64Array.from(P); this.ruhig = 0; this.zeit = 0; this.boden = new Float32Array(15); this.h = 1 / 120; this.wucht = wucht;
    GELENK.forEach((k, i) => { p[i * 3] = m.x + P[k * 3]; p[i * 3 + 1] = m.y + P[k * 3 + 1]; p[i * 3 + 2] = m.z + P[k * 3 + 2]; });
    p[6] = m.x + m.kx; p[7] = m.y + m.ky; p[8] = m.z + m.kz; this.p0 = Float64Array.from(p);
    const q = zufall(1, -1) * .5, r = zufall(1, -1) * .5; for (let i = 0; i < 15; i++) { const hoch = p[i * 3 + 1] - m.y; o[i * 3] = p[i * 3] - (vx + q * hoch) * this.h; o[i * 3 + 1] = p[i * 3 + 1] - vy * this.h; o[i * 3 + 2] = p[i * 3 + 2] - (vz + r * hoch) * this.h; }
    const l = (a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); this.laenge = STAEBE.map(([a, b]) => l(a, b)); const g = (m.frau ? 1.0 : 1.04) * m.s;
    this.grenzen = ABSTAND.map(([a, b, u, w], i) => { const voll = i < 3 ? l(a, b) : i < 5 ? .52 * g : i < 7 ? .82 * g : i === 7 ? .2 * g : i === 8 ? .22 * g : .62 * g; return [a, b, voll * u, voll * w]; });
  }
  // autos: Fahrzeuge in der Nähe
  schritt(dt, autos) {
    const n = Math.max(1, Math.min(7, Math.round(dt * 120))), h = dt / n, { p, o, boden: g, m } = this, S = m.L.stadt; this.zeit += dt;
    for (let i = 0; i < 15; i++) g[i] = S.untergrund(p[i * 3], p[i * 3 + 2], p[i * 3 + 1] - .3);
    for (const i of [0, 2, 13, 14]) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], f = S.hindernisse.schiebe(x, -z, DICKE[i] + .05, y - .15, y + .15); if (f.nx || f.ny) { const vx = x - o[i * 3], vz = z - o[i * 3 + 2], q = vx * f.nx - vz * f.ny; p[i * 3] = f.x; p[i * 3 + 2] = -f.y; o[i * 3] = f.x - (vx - f.nx * q * 1.25) * .8; o[i * 3 + 2] = -f.y - (vz + f.ny * q * 1.25) * .8; if (q < -.05) this.stoss = Math.max(this.stoss || 0, -q / this.h); } }
    const nah = autos.map((a) => ({ a, S: Math.sin(a.kurs), C: Math.cos(a.kurs), h: profil(a.t), b: a.t.breite / 2, l: a.t.laenge / 2 }));
    for (let r = 0; r < n; r++) {
      const v = h / this.h * (1 - .25 * h); this.h = h;
      for (let i = 0; i < 45; i += 3) { const x = p[i], y = p[i + 1], z = p[i + 2]; p[i] += (x - o[i]) * v; p[i + 1] += (y - o[i + 1]) * v - 10.5 * h * h; p[i + 2] += (z - o[i + 2]) * v; o[i] = x; o[i + 1] = y; o[i + 2] = z; }
      for (const c of nah) { const a = c.a, ax = a.x - a.vx * h * (n - 1 - r), az = a.z - a.vz * h * (n - 1 - r); for (let i = 0; i < 15; i++) {
        const j = i * 3, R = DICKE[i], X = p[j] - ax, Z = p[j + 2] - az, Y = p[j + 1] - a.y, l = X * c.S + Z * c.C, q = X * c.C - Z * c.S; if (Math.abs(l) > c.l + R || Math.abs(q) > c.b + R || Y < .12) continue;
        const hoch = c.h[klemme(Math.round((l + c.l) * 10), 0, c.h.length - 1)] + R; if (Y > hoch) continue;
        const oben = (hoch - Y) * .8, vorn = c.l + R - Math.abs(l), quer = c.b + R - Math.abs(q); let nx = 0, ny = 0, nz = 0, t; if (oben < vorn && oben < quer) { ny = 1; t = hoch - Y; } else if (vorn < quer) { const s = Math.sign(l); nx = c.S * s; nz = c.C * s; t = vorn; } else { const s = Math.sign(q); nx = c.C * s; nz = -c.S * s; t = quer; }
        p[j] += nx * t; p[j + 1] += ny * t; p[j + 2] += nz * t; const cx = (a.vx + a.dreh * Z) * h, cz = (a.vz - a.dreh * X) * h; let ux = p[j] - o[j] - cx, uy = p[j + 1] - o[j + 1], uz = p[j + 2] - o[j + 2] - cz; const w = ux * nx + uy * ny + uz * nz; if (w < 0) { ux -= nx * w; uy -= ny * w; uz -= nz * w; } o[j] = p[j] - cx - ux * .94; o[j + 1] = p[j + 1] - uy * .94; o[j + 2] = p[j + 2] - cz - uz * .94; this.amAuto = this.zeit;
      } }
      for (let k = 0; k < 5; k++) {
        for (let s = 0; s < STAEBE.length; s++) { const [a, b, f] = STAEBE[s], i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, q = (d - this.laenge[s]) / d * .5 * f; p[i] += dx * q; p[i + 1] += dy * q; p[i + 2] += dz * q; p[j] -= dx * q; p[j + 1] -= dy * q; p[j + 2] -= dz * q; }
        for (const [a, b, u, w] of this.grenzen) { const i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (d >= u && d <= w) continue; const q = (d - (d < u ? u : w)) / d * .35; p[i] += dx * q; p[i + 1] += dy * q; p[i + 2] += dz * q; p[j] -= dx * q; p[j + 1] -= dy * q; p[j + 2] -= dz * q; }
        for (let i = 0; i < 15; i++) { const u = g[i] + DICKE[i]; if (p[i * 3 + 1] < u) p[i * 3 + 1] = u; }
      }
      for (let i = 0; i < 15; i++) { const j = i * 3; if (p[j + 1] > g[i] + DICKE[i] + .004) continue; const vy = p[j + 1] - o[j + 1]; if (vy / h < -2.2 && i < 5) this.stoss = Math.max(this.stoss || 0, -vy / h); o[j + 1] = p[j + 1] - Math.max(0, -vy * .12) * (vy / h < -1.5 ? 1 : 0); const x = p[j] - o[j], z = p[j + 2] - o[j + 2], l = Math.hypot(x, z), f = l > 1e-7 ? Math.max(0, 1 - 7.5 * h * h / l - .02) : 0; o[j] = p[j] - x * f; o[j + 2] = p[j + 2] - z * f; }
    }
    let v = 0; for (let i = 0; i < 45; i++) v += (p[i] - o[i]) ** 2; v = Math.sqrt(v / 15) / this.h; this.ruhig = v < .22 ? this.ruhig + dt : 0; this.tempo = v; return this.ruhig > .35 || this.zeit > 9;
  }
  // Punkte → Knochen
  knochen() {
    const { p, p0, W0, P0, m } = this, W = m.W, P = m.P, L = m.L, D = Fall.D ||= new Float64Array(N * 4), sp = (a, b) => [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]], alt = (a, b) => [p0[b * 3] - p0[a * 3], p0[b * 3 + 1] - p0[a * 3 + 1], p0[b * 3 + 2] - p0[a * 3 + 2]];
    m.x = p[0]; m.z = p[2]; m.y = this.boden[0]; m.vx = (p[0] - this.o[0]) / this.h; m.vz = (p[2] - this.o[2]) / this.h;
    const rahmen = (a, b, genau, k) => { ausAchsen(...alt(a, b), ...alt(0, 1), genau, t1, 0); ausAchsen(...sp(a, b), ...sp(0, 1), genau, t1, 4); um(t1, 0, t1, 8); mal(t1, 4, t1, 8, D, k * 4); };
    rahmen(10, 9, false, 1); rahmen(4, 3, true, 4); const d = (z, q) => { for (let i = 0; i < 4; i++) D[z * 4 + i] = D[q * 4 + i]; };
    d(0, 1); d(2, 1); mische(D, 4, D, 16, .5, D, 12); d(7, 4); d(11, 4);
    const glied = (k, eltern, a, b) => { drehe(D, eltern * 4, ...alt(a, b), t2, 0); vonNach(t2[0], t2[1], t2[2], ...sp(a, b), t2, 4); mal(t2, 4, D, eltern * 4, D, k * 4); };
    glied(6, 4, 1, 2); mische(D, 16, D, 24, .5, D, 20); glied(8, 4, 3, 5); glied(9, 8, 5, 7); d(10, 9); glied(12, 4, 4, 6); glied(13, 12, 6, 8); d(14, 13); glied(15, 1, 9, 11); glied(16, 15, 11, 13); d(17, 16); d(18, 16); glied(19, 1, 10, 12); glied(20, 19, 12, 14); d(21, 20); d(22, 20);
    for (let k = 0; k < N; k++) mal(D, k * 4, W0, k * 4, W, k * 4);
    // Becken an seinen Platz, alles andere hängt daran
    drehe(D, 4, P0[0] - P0[3], P0[1] - P0[4], P0[2] - P0[5], t3, 0); P[0] = t3[0]; P[1] = p[1] - m.y + t3[1]; P[2] = t3[2]; L.kette(m, 1);
  }
}

// ---------- Ein Mensch ----------
class Mensch {
  constructor(L, nr, platz) {
    const k = L.meta.leute[nr]; Object.assign(this, { L, nr, platz, frau: k.frau, x: 0, y: 0, z: 0, vx: 0, vz: 0, kurs: 0, s: zufall(1.03, .95), farbton: Math.random() < .5 ? 0 : zufall(1, -1), hell: zufall(1.25, .7), schnell: zufall(1.62, 1.12), zustand: 'geht', uhr: Math.random() * .2, bis: 0, weg: null, r: 0, ws: 0, seit: 0, ueber: null, drauf: false, fest: 0, t: Math.random(), misch: 1, mischZeit: .25, wut: 0, tempo: 0 });
    this.q = new Float32Array(N * 4); this.alt = new Float32Array(N * 4); this.b = new Float32Array(3); this.ab = new Float32Array(3); this.W = new Float64Array(N * 4); this.P = new Float64Array(N * 3); this.kx = this.ky = this.kz = 0; this.gang = !this.frau && Math.random() < .5 ? 'gehen2' : 'gehen'; this.neuerClip('stehen', 0);
  }
  neuerClip(name, dauer = .25, stelle) {
    const c = this.L.clips[this.frau][name] || this.L.clips[0][name]; if (this.clip === c) return; const lauf = this.clip?.weg && c.weg;
    if (this.clip && dauer) { this.alt.set(this.q); this.ab.set(this.b); this.misch = 0; this.mischZeit = dauer; } this.clip = c; this.clipName = name; if (stelle !== undefined) this.t = stelle; else if (!lauf) this.t = c.weg ? 0 : Math.random();
  }
  // Bewegung passend zum Tempo
  gehe(v) { this.tempo = v; const n = v < .12 ? 'stehen' : v < 2.1 ? (this.lahm > 0 ? 'humpeln' : this.gang) : v < 4.3 || this.frau ? 'laufen' : 'rennen'; if (this.clipName !== n && !(v < .12 && this.ruheClip)) this.neuerClip(n); if (v < .12 && this.ruheClip && this.clipName !== this.ruheClip) this.neuerClip(this.ruheClip, .4); }

  haltung(dt) {
    const c = this.clip, L = this.L, q = this.q, b = this.b, s = this.s; this.t += c.weg ? Math.max(.12, this.tempo) / (c.weg * s) * dt : c.name === 'aufstehen' ? 0 : dt / c.dauer;
    let t = c.name === 'aufstehen' ? klemme(this.t, 0, 1) : this.t % (c.pendeln ? 2 : 1); if (t > 1) t = 2 - t; const f = t * (c.bilder - 1), i = Math.min(c.bilder - 2, Math.floor(f)), u = f - i, A = (c.start + i) * N * 4, B = A + N * 4, Q = L.quat, O = L.ort, o = (c.start + i) * 3;
    for (let k = 0; k < N * 4; k += 4) mische(Q, A + k, Q, B + k, u, q, k); for (let k = 0; k < 3; k++) b[k] = O[o + k] + (O[o + 3 + k] - O[o + k]) * u;
    if (this.misch < 1) { this.misch = Math.min(1, this.misch + dt / this.mischZeit); const w = this.misch * this.misch * (3 - 2 * this.misch); for (let k = 0; k < N * 4; k += 4) mische(this.alt, k, q, k, w, q, k); for (let k = 0; k < 3; k++) b[k] = this.ab[k] + (b[k] - this.ab[k]) * w; }
    const S = Math.sin(this.kurs / 2), C = Math.cos(this.kurs / 2), SK = Math.sin(this.kurs), CK = Math.cos(this.kurs), W = this.W, P = this.P, x = b[0] * s, z = b[2] * s; t1[0] = 0; t1[1] = S; t1[2] = 0; t1[3] = C;
    mal(t1, 0, q, 0, W, 0); P[0] = x * CK + z * SK; P[1] = b[1] * L.bein[this.nr] * s; P[2] = -x * SK + z * CK;
    for (let k = 1; k < N; k++) mal(W, L.eltern[k] * 4, q, k * 4, W, k * 4); L.kette(this, 0);
  }

  // Umfallen: v = Tempo in der Welt
  falle(vx, vy, vz, wucht = 5) { this.raeume(); this.fall = new Fall(this, vx, vy, vz, wucht); this.zustand = 'faellt'; this.aufStrasse = true; }
  // aus der liegenden Haltung weiter: Drehungen wieder auf die Knochen umrechnen
  stehAuf() {
    const p = this.fall.p, W = this.W, L = this.L; let dx = p[3] - p[0], dz = p[5] - p[2]; // Becken → Hals
    const lx = p[9] - p[12], ly = p[10] - p[13], lz = p[11] - p[14], bauch = lz * dx - lx * dz; if (bauch < 0) { dx = -dx; dz = -dz; }            // liegt auf dem Rücken: Blick zu den Füßen, sonst zum Kopf
    this.kurs = Math.atan2(dx, dz); const S = Math.sin(this.kurs / 2), C = Math.cos(this.kurs / 2), q = this.q, SK = Math.sin(this.kurs), CK = Math.cos(this.kurs), P = this.P; t1[0] = 0; t1[1] = -S; t1[2] = 0; t1[3] = C; mal(t1, 0, W, 0, q, 0);
    for (let k = 1; k < N; k++) { um(W, L.eltern[k] * 4, t1, 0); mal(t1, 0, W, k * 4, q, k * 4); }
    this.b[0] = (P[0] * CK - P[2] * SK) / this.s; this.b[2] = (P[0] * SK + P[2] * CK) / this.s; this.b[1] = P[1] / (L.bein[this.nr] * this.s); this.fall = null; this.clip ||= {}; this.clip = { ...this.clip }; this.neuerClip('aufstehen', 1.0, 0); this.zustand = 'steht_auf'; this.uhr = 0; this.tempo = this.vx = this.vz = 0;
  }

  raeume() { if (this.ueber) { if (this.wartend) this.ueber.wartet--; if (this.drauf) this.ueber.drauf--; } this.ueber = null; this.wartend = this.drauf = false; }

  // ---------- Verhalten ----------
  schritt(dt) {
    const L = this.L; this.uhr += dt; if (!this.fall && (this.hoehenUhr = (this.hoehenUhr || 0) - dt) < 0) { this.hoehenUhr = .3; const h = L.stadt.untergrund(this.x, this.z, this.y); if (Math.abs(h - this.y) > .04) this.y = h; }      // auch wer steht, soll auf dem Boden stehen, sobald der genaue Boden geladen ist
 if (this.lahm > 0) this.lahm -= dt; this.aufStrasse = this.drauf;
    switch (this.zustand) {
      case 'faellt': if (this.fall.schritt(dt, L.autosBei(this.x, this.z, 3.5))) { this.zustand = 'liegt'; this.uhr = 0; this.liegtBis = this.spieler ? .15 : klemme(this.fall.wucht * .22, .5, 9) * zufall(1.3, .7); } if (this.fall.stoss) { L.klang('sturz', this, klemme(this.fall.stoss / 7, .15, 1)); this.fall.stoss = 0; } this.fall.knochen(); this.aufStrasse = true; return;
      case 'liegt': { const n = L.autosBei(this.x, this.z, 3.5).some((a) => a.tempo > .4); if (n) { this.fall.schritt(dt, L.autosBei(this.x, this.z, 3.5)); this.fall.knochen(); } this.vx = this.vz = 0; this.aufStrasse = true; if (this.uhr > this.liegtBis) this.stehAuf(); return; }
      case 'steht_auf': this.t = klemme((this.uhr - .75) / (this.clip.dauer * (this.spieler ? .55 : .75)), 0, 1); this.haltung(dt); this.y = L.stadt.untergrund(this.x, this.z, this.y); this.aufStrasse = true;
        if (this.t >= 1) { if (this.spieler) this.zustand = 'fertig'; else { this.lahm = zufall(25, 6); if (this.wut > 0 && Math.random() < this.wut) this.schimpfe(zufall(6, 3)); else this.fliehe(L.stadt.spielerOrt || this, zufall(5, 2), 2.6); } } return;
      case 'schimpft': { const p = this.gegen || L.stadt.spielerOrt; if (p) this.schaueZu(p.x, p.z, dt); this.vx = this.vz = 0; if (this.uhr > this.bis) { this.ruheClip = null; this.weiter(); } this.haltung(dt); break; }
      case 'schaut': case 'wartet': if (this.blickZu) this.schaueZu(this.blickZu.x, this.blickZu.z, dt); else this.kurs = wickel(this.kurs + wickel(this.soll - this.kurs) * Math.min(1, dt * 4)); this.vx = this.vz = 0; this.gehe(0); this.haltung(dt); if (this.uhr > this.bis) { this.ruheClip = null; this.blickZu = null; this.weiter(); } break;
      case 'flieht': { const d = Math.atan2(this.fx, this.fz); this.kurs = wickel(this.kurs + wickel(d - this.kurs) * Math.min(1, dt * 9)); this.bewege(dt, Math.sin(this.kurs), Math.cos(this.kurs), this.ftempo); this.aufStrasse = true; if (this.uhr > this.bis) this.weiter(); break; }
      default: this.geht(dt);
    }
    this.achtung(dt);
  }
  schaueZu(x, z, dt) { this.kurs = wickel(this.kurs + wickel(Math.atan2(x - this.x, z - this.z) - this.kurs) * Math.min(1, dt * 5)); }
  schimpfe(dauer, gegen = null) { this.raeume(); this.zustand = 'schimpft'; this.uhr = 0; this.bis = dauer; this.gegen = gegen; this.neuerClip('schimpfen', .3, zufall(.6)); this.tempo = 0; }
  fliehe(vor, dauer, tempo = 0) { this.raeume(); const dx = this.x - vor.x, dz = this.z - vor.z, l = Math.hypot(dx, dz), w = l > .1 ? Math.atan2(dx, dz) + zufall(.6, -.6) : zufall(6.28); this.zustand = 'flieht'; this.uhr = 0; this.bis = dauer; this.fx = Math.sin(w); this.fz = Math.cos(w); this.ftempo = tempo || (this.frau ? zufall(4.4, 3.6) : zufall(5.6, 4.2)); this.ruheClip = null; }
  weiter() { this.zustand = 'geht'; this.uhr = 0; this.weg = null; this.fest = 0; }
  warte(dauer, clip, blick, soll) { this.raeume(); this.zustand = 'wartet'; this.uhr = 0; this.bis = dauer; this.ruheClip = clip; this.blickZu = blick; this.soll = soll ?? this.kurs; }

  // Bewegen mit Wänden und Autos
  bewege(dt, rx, rz, tempo) {
    const L = this.L, S = L.stadt, f = 1 - Math.exp(-8 * dt); this.vx += (rx * tempo - this.vx) * f; this.vz += (rz * tempo - this.vz) * f; let x = this.x + this.vx * dt, z = this.z + this.vz * dt; const ax = x, az = z;
    if (this.weit < 70) {
      const q = S.hindernisse.schiebe(x, -z, .26, this.y + .1, this.y + 1.7); x = q.x; z = -q.y;
      S.fuhrpark.inDerNaehe(x, z, 4, (a) => { if (Math.abs(a.x - x) > 7 || Math.abs(a.z - z) > 7 || Math.abs(a.y - this.y) > 1.5) return; const s = Math.sin(a.kurs), c = Math.cos(a.kurs), X = x - a.x, Z = z - a.z, l = X * s + Z * c, b = X * c - Z * s, tl = a.t.laenge / 2 + .28 - Math.abs(l), tb = a.t.breite / 2 + .28 - Math.abs(b); if (tl <= 0 || tb <= 0) return; if (tl < tb) { const v = Math.sign(l || 1) * tl; x += s * v; z += c * v; } else { const v = Math.sign(b || 1) * tb; x += c * v; z -= s * v; } });
    }
    this.geschoben = Math.hypot(x - ax, z - az) / Math.max(dt, .001); this.x = klemme(x, KARTE.links + 3, KARTE.links + KARTE.breit - 3); this.z = klemme(z, -(KARTE.unten + KARTE.hoch - 3), -(KARTE.unten + 3));
    const h = S.untergrund(this.x, this.z, this.y); this.y += (h - this.y) * Math.min(1, dt * 14); if (Math.abs(h - this.y) > .6) this.y = h; const v = Math.hypot(this.vx, this.vz); this.gehe(v); this.haltung(dt);
  }

  geht(dt) {
    const L = this.L; if (!this.weg && !this.sucheWeg()) { this.vx = this.vz = 0; this.gehe(0); this.haltung(dt); return; }
    const w = this.weg, z = Mensch.z ||= {}; let tempo = this.lahm > 0 ? .8 : this.schnell;
    if (w.ueber) {                                // dieses Stück führt über eine Straße
      const q = this.r ? w.lang - w.querS : w.querS, a = q - w.halb, b = q + w.halb;
      if (this.ws < a && this.ws > a - 2.4 && !this.drauf) { if (!this.wartend) { this.ueber = w.ueber; this.wartend = true; w.ueber.wartet++; this.uhr = 0; this.naechsteFrage = 0; this.los = false; } if (!this.los && this.uhr > this.naechsteFrage) { this.naechsteFrage = this.uhr + .3; this.los = L.freieBahn(this, w); if (!this.los && this.uhr > 30) { this.raeume(); this.r = 1 - this.r; this.ws = w.lang - this.ws; return; } } if (!this.los && this.ws > a - .5) tempo = 0; }
      if (this.ws >= a && this.ws < b) { if (!this.drauf) { this.ueber = w.ueber; if (this.wartend) { w.ueber.wartet--; this.wartend = false; } this.drauf = true; w.ueber.drauf++; } tempo *= 1.22; } else if (this.drauf) this.raeume();
    }
    if (tempo) { L.aufWeg(w, this.r, this.ws + .9, this.seit, z); const dx = z.x - this.x, dz = -z.y - this.z, l = Math.hypot(dx, dz) || 1e-3; if (l < 1.7) this.ws += tempo * dt * (l < .9 ? 1.12 : l > 1.2 ? .8 : 1); this.kurs = wickel(this.kurs + wickel(Math.atan2(dx, dz) - this.kurs) * Math.min(1, dt * 5)); this.bewege(dt, dx / l, dz / l, tempo); if (l > 2.5 || this.geschoben > .8) { this.fest += dt; if (this.fest > 2.5) { this.fest = 0; this.raeume(); if (l > 5) this.weg = null; else { this.r = 1 - this.r; this.ws = w.lang - this.ws; this.seit = -this.seit; } } } else this.fest = Math.max(0, this.fest - dt); }
    else this.bewege(dt, 0, 0, 0);
    if (this.ws > w.lang) this.naechster();
  }
  sucheWeg() { const n = this.L.naechsterWeg(this.x, -this.z); if (!n) return false; this.weg = n.w; this.ws = n.s; this.r = Math.random() < .5 ? 1 : 0; if (this.r) this.ws = n.w.lang - n.s; this.seit = klemme(zufall(1, -1), -1, 1) * Math.max(0, n.w.breit / 2 - .35); return true; }
  naechster() {
    this.raeume(); const w = this.weg, k = this.r ? w.von : w.nach, l = this.L.netz.fussKnoten[k] || [], wahl = []; let s = 0;
    for (const i of l) { const q = this.L.netz.wegstuecke[i]; if (q === w && l.length > 1) continue; const g = (q.ueber ? .45 : 1) * (q.lang < 3 ? 2 : 1); wahl.push([q, g]); s += g; }
    let z = Math.random() * s, n = w; for (const [q, g] of wahl) { n = q; if ((z -= g) < 0) break; } this.ws = Math.max(0, this.ws - w.lang); this.r = n === w ? 1 - this.r : n.von === k ? 0 : 1; this.weg = n; const max = Math.max(0, n.breit / 2 - .3); this.seit = klemme(this.seit, -max, max);
    if (Math.random() < .05 && !n.ueber && this.weit > 12) this.warte(zufall(16, 5), Math.random() < .7 ? 'telefon' : null, null);
  }

  // Kommt ein Auto auf mich zu? Dann zur Seite springen
  achtung(dt) {
    if ((this.frage = (this.frage || 0) - dt) > 0) return; this.frage = zufall(.24, .12); const L = this.L;
    for (const a of L.wilde) {
      const dx = this.x - a.x, dz = this.z - a.z, d2 = dx * dx + dz * dz; if (d2 > 900 || Math.abs(a.y - this.y) > 3) continue; const v2 = a.vx * a.vx + a.vz * a.vz; if (v2 < (a.hupt ? 1 : 9)) continue;
      const t = (dx * a.vx + dz * a.vz) / v2, ab = Math.hypot(dx - a.vx * t, dz - a.vz * t); if (t < -.1 || t > 1.7 || ab > a.t.breite / 2 + 1.0) continue;
      const v = Math.sqrt(v2), quer = (dx * -a.vz + dz * a.vx) > 0 ? 1 : -1; this.raeume(); this.zustand = 'flieht'; this.uhr = 0; this.bis = zufall(1.5, .8); this.fx = -a.vz / v * quer + a.vx / v * .25; this.fz = a.vx / v * quer + a.vz / v * .25; this.ftempo = zufall(5.4, 3.8); this.ruheClip = null; if (Math.random() < .3) L.klang(this.frau ? 'frau_schrei' : 'mann_schrei', this, .6); return;
    }
  }
}

// ---------- Alle Passanten ----------
export class Leute {
  // d: entpackte leute.bin, bilder: Texturen je Figur
  constructor(stadt, d, bilder, { zahl = 44 } = {}) {
    Object.assign(this, { stadt, netz: stadt.netz, soll: zahl, meta: d.meta, eltern: d.meta.eltern, ruhe: d.ruhe, grund: d.grund, ort: d.ort }); this.liste = []; this.wilde = []; this.gruppe = new THREE.Group(); this.frei = Array.from({ length: PLAETZE }, (_, i) => PLAETZE - 1 - i);
    this.quat = Float32Array.from(d.quat, (v) => v / 32767); this.clips = [{}, {}]; for (const c of d.meta.clips) this.clips[c.frau][c.name] = c; this.bein = d.meta.leute.map((_, i) => d.ruhe[i * N * 3 + 1]); this.klang = () => {};
    this.puffer = new Float32Array(N * 3 * 4 * PLAETZE); this.tKnochen = new THREE.DataTexture(this.puffer, N * 3, PLAETZE, THREE.RGBAFormat, THREE.FloatType); this.schatten = new LeuteSchatten(48); this.gruppe.add(this.schatten.netz);
    this.netze = d.meta.leute.map((f, nr) => {
      const teil = (a, n, k) => a.subarray(f.ecke * n, (f.ecke + f.ecken) * n), attr = { position: new THREE.BufferAttribute(teil(d.pos, 3), 3, true), normal: new THREE.BufferAttribute(teil(d.nor, 3), 3, true), uv: new THREE.BufferAttribute(teil(d.uv, 2), 2, true), aKnochen: new THREE.BufferAttribute(teil(d.knr, 4), 4), aGewicht: new THREE.BufferAttribute(teil(d.gew, 4), 4, true) };
      const a = f.stufen[0][0], e = f.stufen[2][0] + f.stufen[2][1], index = new THREE.BufferAttribute(d.idx.subarray(a, e), 1), mat = material(VERTEX, FRAGMENT, { uniforms: { tKnochen: { value: this.tKnochen }, tFigur: { value: bilder[nr] } }, side: THREE.DoubleSide, alphaToCoverage: true });
      return f.stufen.map(([s, n]) => { const g = new THREE.InstancedBufferGeometry(); for (const k in attr) g.setAttribute(k, attr[k]); g.setIndex(index); g.setDrawRange(s - a, n); const ort = new THREE.InstancedBufferAttribute(new Float32Array(16 * 4), 4).setUsage(THREE.DynamicDrawUsage), art = new THREE.InstancedBufferAttribute(new Float32Array(16 * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iOrt', ort); g.setAttribute('iArt', art); g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; m.layers.set(2); m.visible = false; this.gruppe.add(m); return { m, g, ort, art, n: 0 }; });
    });
  }

  // Orte aller Knochen aus den Drehungen; ab = 1: Wurzel (0) steht schon fest. Danach die Matrizen für die Grafikkarte
  kette(m, fall) {
    const W = m.W, P = m.P, R = this.ruhe, o = m.nr * N * 3, s = m.s; if (fall) { for (let k = 1; k < N; k++) { const e = this.eltern[k] * 3; drehe(W, this.eltern[k] * 4, R[o + k * 3] * s, R[o + k * 3 + 1] * s, R[o + k * 3 + 2] * s, t2, 8); P[k * 3] = P[e] + t2[8]; P[k * 3 + 1] = P[e + 1] + t2[9]; P[k * 3 + 2] = P[e + 2] + t2[10]; } }
    else for (let k = 1; k < N; k++) { const e = this.eltern[k] * 3; drehe(W, this.eltern[k] * 4, R[o + k * 3] * s, R[o + k * 3 + 1] * s, R[o + k * 3 + 2] * s, t2, 8); P[k * 3] = P[e] + t2[8]; P[k * 3 + 1] = P[e + 1] + t2[9]; P[k * 3 + 2] = P[e + 2] + t2[10]; }
    drehe(W, KOPF * 4, .11 * s, 0, 0, t2, 8); m.kx = P[KOPF * 3] + t2[8]; m.ky = P[KOPF * 3 + 1] + t2[9]; m.kz = P[KOPF * 3 + 2] + t2[10]; m.neu = true;
  }
  schreibe(m) {
    const W = m.W, P = m.P, G = this.grund, o = m.nr * N * 7, z = this.puffer, s = m.s; let i = m.platz * N * 12;
    for (let k = 0; k < N; k++, i += 12) {
      const g = o + k * 7; um(G, g, t1, 0); mal(W, k * 4, t1, 0, t1, 4); const x = t1[4], y = t1[5], q = t1[6], w = t1[7], xx = x * x, yy = y * y, zz = q * q, xy = x * y, xz = x * q, yz = y * q, wx = w * x, wy = w * y, wz = w * q, a = 1 - 2 * (yy + zz), b = 2 * (xy - wz), c = 2 * (xz + wy), d = 2 * (xy + wz), e = 1 - 2 * (xx + zz), f = 2 * (yz - wx), h = 2 * (xz - wy), j = 2 * (yz + wx), l = 1 - 2 * (xx + yy), X = G[g + 4] * s, Y = G[g + 5] * s, Z = G[g + 6] * s;
      z[i] = a; z[i + 1] = b; z[i + 2] = c; z[i + 3] = P[k * 3] - (a * X + b * Y + c * Z); z[i + 4] = d; z[i + 5] = e; z[i + 6] = f; z[i + 7] = P[k * 3 + 1] - (d * X + e * Y + f * Z); z[i + 8] = h; z[i + 9] = j; z[i + 10] = l; z[i + 11] = P[k * 3 + 2] - (h * X + j * Y + l * Z);
    } m.neu = false;
  }

  neu(nr = Math.floor(Math.random() * (this.meta.leute.length - 1))) { if (!this.frei.length) return null; const m = new Mensch(this, nr, this.frei.pop()); this.liste.push(m); return m; }
  entferne(m) { m.raeume(); m.weg_ = true; this.frei.push(m.platz); const i = this.liste.indexOf(m); if (i >= 0) this.liste.splice(i, 1); }
  stelle(m, x, y, kurs) { m.x = x; m.z = -y; m.y = this.stadt.untergrund(x, -y, this.stadt.hoehe(x, -y)); m.kurs = kurs; m.haltung(0); }

  // Punkt auf einem Gehweg: s Meter in Richtung r, seitlich versetzt
  aufWeg(w, r, s, seit, z) { const a = klemme(r ? w.lang - s : s, 0, w.lang), S = w.s; let k = 0; while (k < S.length - 2 && S[k + 1] < a) k++; const l = S[k + 1] - S[k] || 1e-6, t = (a - S[k]) / l, v = r ? -1 : 1, dx = (w.x[k + 1] - w.x[k]) / l * v, dy = (w.y[k + 1] - w.y[k]) / l * v; z.x = w.x[k] + (w.x[k + 1] - w.x[k]) * t + dy * seit; z.y = w.y[k] + (w.y[k + 1] - w.y[k]) * t - dx * seit; z.kurs = Math.atan2(dx, -dy); return z; }
  naechsterWeg(x, y) {
    let b = null, best = 1e9; for (const w of this.netz.wegeUm(x, y, 70)) { if (w.ueber) continue; for (let k = 0; k + 1 < w.x.length; k++) { const ax = w.x[k], ay = w.y[k], bx = w.x[k + 1] - ax, by = w.y[k + 1] - ay, l = bx * bx + by * by, t = l ? klemme(((x - ax) * bx + (y - ay) * by) / l, 0, 1) : 0, d = (ax + bx * t - x) ** 2 + (ay + by * t - y) ** 2; if (d < best) { best = d; b = { w, s: w.s[k] + Math.sqrt(l) * t }; } } }
    return best < 3600 ? b : null;
  }
  // Darf dieser Mensch jetzt über die Straße?
  freieBahn(m, w) {
    const u = w.ueber, V = this.stadt.verkehr; if (!V) return true; if (u.art === 3) return this.netz.fussGruen(u, V.zeit); const dauer = (w.halb * 2 + .8) / m.schnell;
    for (const a of V.rollende) { const dx = u.x - a.x, dz = -u.y - a.z; if (dx * dx + dz * dz > 4900) continue; const v = a.tempo, S = Math.sin(a.kurs), C = Math.cos(a.kurs), d = dx * S + dz * C - a.t.laenge / 2, q = Math.abs(dx * C - dz * S); if (d < -1.5 - a.t.laenge || q > 7) continue; if (v < .6) { if (d < 1 && d > -a.t.laenge - .5) return false; continue; } if (u.art === 2 && a.fahrer && d > v * v / 5 + 2) continue; if (d / v < dauer + .8 && d > -a.t.laenge) return false; }
    return true;
  }
  autosBei(x, z, r) { const l = this.nahe ||= []; l.length = 0; this.stadt.fuhrpark.inDerNaehe(x, z, r + 6, (a) => { if (Math.hypot(a.x - x, a.z - z) < r + a.t.laenge / 2) l.push(a); }); return l; }

  // ---------- Leute verteilen ----------
  passt(x, y, blick, innen) {                     // nicht vor den Augen des Spielers auftauchen
    const vx = x - blick.x, vy = y - blick.y, l = Math.hypot(vx, vy); if (l < innen) return false; if (!blick.pruefe || l > 135) return true; if ((vx * blick.dx + vy * blick.dy) / l < .3) return true; const h = this.stadt.hoehe(x, -y) + 1.3; return this.stadt.hindernisse.frei(blick.x, blick.y, blick.h, x, y, h) < 1;
  }
  fuegeHinzu(blick, innen, aussen) {
    const N_ = this.netz, x = blick.x, y = blick.y;
    if (Math.random() < .22) {                    // jemand wartet an einer Haltestelle
      const nah = this.halteNah; if (nah.length) { const h = nah[Math.floor(Math.random() * nah.length)], e = N_.kanten[h.kante], p = N_.punkt(e, h.r, h.s - zufall(6, 0), {}), o = e.breit / 2 + zufall(2.4, 1.1), X = p.x + p.ry * o, Y = p.y - p.rx * o; if (this.passt(X, Y, blick, innen) && this.liste.filter((m) => Math.hypot(m.x - X, m.z + Y) < 9).length < 4 && !this.belegt(X, Y)) { const m = this.neu(); if (!m) return; this.stelle(m, X, Y, Math.atan2(-p.ry, -p.rx) + zufall(.5, -.5)); m.warte(zufall(90, 20), Math.random() < .4 ? 'telefon' : null, null, Math.atan2(-p.ry, -p.rx) + zufall(.6, -.6)); return; } }
    }
    const l = this.wegeNah; if (!l.length) return; let z = Math.random() * this.wegeSumme, w = l[0]; for (const q of l) if ((z -= q.lang) < 0) { w = q; break; } if (w.ueber || w.lang < 4) return;
    const p = this.aufWeg(w, 0, zufall(w.lang), zufall(1, -1) * Math.max(0, w.breit / 2 - .35), {}), d = Math.hypot(p.x - x, p.y - y); if (d < innen || d > aussen || !this.passt(p.x, p.y, blick, innen) || this.belegt(p.x, p.y)) return;
    const m = this.neu(); if (!m) return; this.stelle(m, p.x, p.y, 0); m.sucheWeg(); m.kurs = this.aufWeg(m.weg, m.r, m.ws + .5, m.seit, {}).kurs; m.gehe(m.schnell); m.vx = Math.sin(m.kurs) * m.schnell; m.vz = Math.cos(m.kurs) * m.schnell; m.misch = 1; m.t = Math.random(); m.haltung(0);
    if (w.breit > 2.1 && Math.random() < .14) {   // zwei bleiben stehen und unterhalten sich
      const k = this.neu(); if (!k) return; const r = zufall(6.28); this.stelle(k, p.x + Math.sin(r) * .95, p.y - Math.cos(r) * .95, 0); if (this.belegt(k.x, -k.z, k)) { this.entferne(k); return; } const dauer = zufall(60, 20); m.warte(dauer, 'reden', k); k.warte(dauer, 'reden', m); m.kurs = Math.atan2(k.x - m.x, k.z - m.z); k.kurs = Math.atan2(m.x - k.x, m.z - k.z);
    }
  }
  belegt(x, y, ich) { const S = this.stadt, h = S.hoehe(x, -y), f = S.hindernisse.schiebe(x, y, .35, h + .1, h + 1.7); if (f.nx || f.ny || S.untergrundArt(x, -y).wasser) return true; let da = false; S.fuhrpark.inDerNaehe(x, -y, 5, (a) => { if (da) return; const X = x - a.x, Z = -y - a.z, s = Math.sin(a.kurs), c = Math.cos(a.kurs); if (Math.abs(X * s + Z * c) < a.t.laenge / 2 + .4 && Math.abs(X * c - Z * s) < a.t.breite / 2 + .4) da = true; }); return da || this.liste.some((m) => m !== ich && Math.hypot(m.x - x, m.z + y) < .8); }
  umsehen(blick) { const r = 125; this.wegeNah = this.netz.wegeUm(blick.x, blick.y, r); this.wegeSumme = this.wegeNah.reduce((s, w) => s + w.lang, 0); this.halteNah = this.netz.halte.filter((h) => { const e = this.netz.kanten[h.kante]; return Math.hypot(e.x[0] - blick.x, e.y[0] - blick.y) < r + 60 && Math.hypot(e.x[e.x.length >> 1] - blick.x, e.y[e.y.length >> 1] - blick.y) < r; }); this.ziel = Math.min(this.soll, Math.round(this.wegeSumme / 38)); }
  fuelle(x, y) { for (const m of [...this.liste]) if (!m.spieler) this.entferne(m); const b = { x, y, dx: 0, dy: 1, h: 0 }; this.umsehen(b); this.zob(b); for (let i = 0; i < 700 && this.liste.length < this.ziel; i++) this.fuegeHinzu(b, 5, 120); this.naechsteUmschau = 0; }
  // Am ZOB warten immer ein paar Leute unter dem Dach
  zob(b) {
    const A = [540, 184], B = [601, 110]; if (Math.hypot(b.x - 571, b.y - 147) > 125) return; const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy), da = this.liste.filter((m) => m.zob).length;
    for (let i = da, v = 0; i < Math.min(9, this.soll * .3) && v < 40; v++) { const t = zufall(.97, .03), q = zufall(2.6, 1.2) * (Math.random() < .5 ? -1 : 1), x = A[0] + dx * t + dy / l * q, y = A[1] + dy * t - dx / l * q; if (!this.passt(x, y, b, 4) || this.belegt(x, y)) continue; const m = this.neu(); if (!m) return; const w = Math.atan2(dy / l * Math.sign(q), dx / l * Math.sign(q)); this.stelle(m, x, y, w + zufall(.7, -.7)); m.zob = true; m.warte(zufall(200, 40), Math.random() < .45 ? 'telefon' : null, null, m.kurs); i++; }
  }

  // Ein Fahrer verlässt sein Auto. geworfen: unsanft herausgezogen
  steigtAus(a, geworfen) {
    const S = Math.sin(a.kurs), C = Math.cos(a.kurs), o = a.t.breite / 2 + .45, z = a.t.koerper ? a.t.tuerV - .7 : a.t.zweirad ? 0 : a.t.laenge / 2 - 1.2; let x = a.x + C * o + S * z, y = -(a.z - S * o + C * z); const f = this.stadt.hindernisse.schiebe(x, y, .3, a.y + .1, a.y + 1.7); x = f.x; y = f.y;
    const m = this.neu(); if (!m) return null; this.stelle(m, x, y, a.kurs + Math.PI / 2); m.y = this.stadt.untergrund(x, -y, a.y + .3); m.haltung(0); if (geworfen) { m.wut = .4; m.falle(C * 2.6 + a.vx, 1.4, -S * 2.6 + a.vz, 2.5); this.klang(m.frau ? 'frau_aua' : 'mann_aua', m, .8); } return m;
  }
  // Ein Auto trifft einen Menschen. Zurück: Wucht in m/s
  treffer(m, a) {
    const v = a.tempo, S = Math.sin(a.kurs), C = Math.cos(a.kurs), X = m.x - a.x, Z = m.z - a.z, vx = a.vx + a.dreh * Z, vz = a.vz - a.dreh * X; m.wut = Math.max(m.wut, v < 6 ? .8 : .3); m.falle(m.vx * .4 + vx * .55, .5 + v * .10, m.vz * .4 + vz * .55, v);
    const f = 1 - 70 / (a.t.masse + 70) * .8; a.vx *= f; a.vz *= f; this.klang('aufprall', m, klemme(v / 13, .25, 1)); if (Math.random() < .7) this.klang(m.frau ? 'frau_aua' : 'mann_aua', m, .8); if (v > 9) a.beule(m.x - (X * S + Z * C > 0 ? S : -S) * .25, m.z - (X * S + Z * C > 0 ? C : -C) * .25, 0, 0, Math.min(5, v * .2), .75); this.erschrecke(m, 22); return v;
  }
  // Leute ringsum laufen weg, schauen oder rufen Hilfe
  erschrecke(ort, weit) { for (const m of this.liste) { if (m === ort || m.spieler || !['geht', 'wartet'].includes(m.zustand)) continue; const d = Math.hypot(m.x - ort.x, m.z - ort.z); if (d > weit) continue; const z = Math.random(); if (z < .5) { m.fliehe(ort, zufall(6, 2.5)); if (z < .18) this.klang(m.frau ? 'frau_schrei' : 'mann_schrei', m, .8); } else if (d > 4) { m.warte(zufall(14, 6), Math.random() < .5 ? 'telefon' : null, { x: ort.x, z: ort.z }); m.zustand = 'schaut'; } } }

  // blick: { x, y, h, dx, dy, vx, vy }; eigenes: Auto des Spielers
  schritt(dt, blick, eigenes) {
    const l = this.liste, V = this.stadt.verkehr; this.wilde.length = 0; for (const a of V?.rollende || []) if (a === eigenes || a.wach || a.hupt) this.wilde.push(a);
    if ((this.naechsteUmschau = (this.naechsteUmschau || 0) - dt) < 0) { this.naechsteUmschau = 1.3; this.umsehen(blick); this.zob({ ...blick, pruefe: true }); }
    for (let i = l.length - 1; i >= 0; i--) { const m = l[i]; m.weit = Math.hypot(m.x - blick.x, m.z + blick.y); if (!m.spieler && (m.weit > 175 || m.weit > 130 && (m.x - blick.x) * blick.dx - (m.z + blick.y) * blick.dy < 0)) { this.entferne(m); continue; } m.schritt(dt); }
    // Zusammenstöße: Autos und andere Leute
    for (const a of V?.rollende || []) { const v = a.tempo; if (v < .5) continue; const S = Math.sin(a.kurs), C = Math.cos(a.kurs), L = a.t.laenge / 2 + .2, B = a.t.breite / 2 + .18; for (const m of l) { if (m.fall || m.zustand === 'fertig') continue; const X = m.x - a.x, Z = m.z - a.z; if (Math.abs(X) > 8 || Math.abs(Z) > 8 || m.y > a.y + a.t.hoehe || m.y < a.y - 1.6) continue; const q = X * S + Z * C, p = X * C - Z * S; if (Math.abs(q) > L || Math.abs(p) > B) continue; const rel = Math.hypot(a.vx - m.vx, a.vz - m.vz); if (rel > 2.1 || m.zustand === 'steht_auf') this.treffer(m, a); else { const tl = L - Math.abs(q), tb = B - Math.abs(p); if (tl < tb) { const s = Math.sign(q) * tl; m.x += S * s; m.z += C * s; } else { const s = Math.sign(p) * tb; m.x += C * s; m.z -= S * s; } if (m.zustand === 'geht' && Math.random() < .5) { m.schimpfe(zufall(4, 2), a); } } } }
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = l[i], b = l[j]; if (a.fall || b.fall) continue; const dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) > .6 || Math.abs(dz) > .6) continue; const d = Math.hypot(dx, dz) || .01; if (d < .55) { const s = (.55 - d) / d * .5 * Math.min(1, dt * 8); a.x -= dx * s; a.z -= dz * s; b.x += dx * s; b.z += dz * s; } }
    for (let i = 0; i < 4 && l.length < this.ziel; i++) this.fuegeHinzu({ ...blick, pruefe: true }, 28, 122);
  }

  // Wer ist auf oder nahe der Straße? Darauf achten die Autofahrer
  get gefaehrdet() { const l = this.gef ||= []; l.length = 0; for (const m of this.liste) if (m.aufStrasse) l.push(m); return l; }

  zeichne(k) {
    const c = k.position, v = Leute.v ||= new THREE.Vector3(); v.set(0, 0, -1).applyQuaternion(k.quaternion); for (const f of this.netze) for (const s of f) s.n = 0; const sicht = [];
    for (const m of this.liste) {
      const dx = m.x - c.x, dy = m.y + 1 - c.y, dz = m.z - c.z, d = Math.hypot(dx, dy, dz); if (d > 190 || (dx * v.x + dy * v.y + dz * v.z < -2.5) || m.unsichtbar) continue; const s = this.netze[m.nr][d < 9 ? 0 : d < 34 ? 1 : 2]; if (s.n > 15) continue;
      if (m.neu) { this.schreibe(m); this.tKnochen.needsUpdate = true; } s.ort.setXYZW(s.n, m.x, m.y, m.z, m.platz); s.art.setXYZW(s.n++, m.s, m.farbton, m.y, m.farbton || m.hell < 1 ? m.hell : 1); if (d < 80) sicht.push([d, m]);
    }
    for (const f of this.netze) for (const s of f) { s.m.visible = s.n > 0; s.g.instanceCount = s.n; if (s.n) s.ort.needsUpdate = s.art.needsUpdate = true; }
    this.schatten.zeichne(sicht.sort((a, b) => a[0] - b[0]), (x, z, y) => this.stadt.untergrund(x, z, y));
  }
}
