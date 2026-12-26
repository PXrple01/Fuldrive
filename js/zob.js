// Der Busbahnhof (ZOB) Fulda, nach Fotos und amtlichen Messdaten nachgebaut: gewölbtes Milchglasdach auf Stahlträgern, Säulen mit
// Buchstaben, Bänke, Abfahrtstafeln, Fahrpläne, Fahrkartenautomat. Der Boden mit den Sägezahn-Buchten kommt aus pipeline/zob.py.
// Eigenes Achsenkreuz wie dort: s = Meter vom Dachende im Südosten nach Nordwesten, q = Meter nach Nordosten (zum Bahnhof).
import * as THREE from '../bibliothek/three.module.min.js';
import { material, werte } from './gemeinsam.js';
import { Ding, Bogen, dingstoff } from './ding.js';

const A = [604.375, 104.43], E = [-.63486, .77263], N = [.77263, .63486], LANG = 107.68, HALB = 6.1, R = 29.5, FIRST = 5.35;
const glasHoehe = (q) => FIRST - R + Math.sqrt(R * R - q * q);
export const ort = (s, q) => [A[0] + E[0] * s + N[0] * q, A[1] + E[1] * s + N[1] * q];
export const STEIGE = [['I', 1, 3], ['G', 1, 12], ['E', 1, 24], ['C', 1, 36], ['A', 1, 48], ['K', -1, 3], ['H', -1, 24], ['F', -1, 42], ['D', -1, 60], ['B', -1, 78]];
const SAEULEN = [3, 7.5, 12, ...Array.from({ length: 14 }, (_, i) => 18 + 6 * i), 100.4, 104.8];
const STAHL = '4d4744', TRAEGER = '56565c', ROHR = '4a3f38', S = 'DINish, "Arial Narrow", Arial, sans-serif';

function bilder(karte) {
  const b = new Bogen(2048, 1024), f = {};
  for (const [t] of STEIGE) f['s' + t] = b.feld(96, 160, (g, w, h) => { g.fillStyle = '#1b1a19'; g.fillRect(0, 0, w, h); g.fillStyle = '#f3f1ea'; g.fillRect(3, 3, w - 6, h - 6); g.fillStyle = '#141414'; g.font = `700 128px ${S}`; g.fillText(t, w / 2, h / 2 + 6); });
  const jetzt = new Date(), uhr = (m) => { const d = new Date(jetzt.getTime() + m * 6e4); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const fahrt = [['1', 'Aschenberg', 'K', 2], ['3', 'Ziehers-Süd', 'I', 4], ['5', 'Klinikum', 'H', 5], ['7', 'Petersberg', 'G', 9], ['2', 'Maberzell', 'F', 12], ['4', 'Ziehers-Nord', 'E', 14], ['6', 'Johannesberg', 'D', 17], ['8', 'Niesig', 'C', 21], ['35', 'Rasdorf', 'A', 24], ['9', 'Kohlhaus', 'B', 28], ['43', 'Hofbieber', 'I', 31], ['52', 'Künzell', 'G', 36]];
  [0, 1].forEach((n) => { f['tafel' + n] = b.feld(512, 240, (g, w, h) => {
    g.fillStyle = '#0b1220'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d3a6b'; g.fillRect(0, 0, w, 34); g.font = `700 22px ${S}`; g.textAlign = 'left'; g.fillStyle = '#ffffff'; g.fillText('Linie', 12, 18); g.fillText('Ziel', 92, 18); g.fillText('Steig', 340, 18); g.fillText('Abfahrt', 420, 18);
    fahrt.slice(n * 6, n * 6 + 6).forEach(([l, z, s, m], i) => { const y = 53 + i * 34; if (i & 1) { g.fillStyle = '#121c30'; g.fillRect(0, y - 17, w, 34); } g.fillStyle = '#ffd23c'; g.font = `700 25px ${S}`; g.fillText(l, 16, y); g.fillText(z, 92, y, 240); g.fillText(s, 356, y); g.fillText(m < 10 ? m + ' min' : uhr(m), 424, y); });
  }); });
  f.uhr = b.feld(200, 200, (g, w) => { const c = w / 2; g.fillStyle = '#fbfbf7'; g.beginPath(); g.arc(c, c, 97, 0, 7); g.fill(); g.lineWidth = 5; g.strokeStyle = '#26282b'; g.stroke(); g.translate(c, c); for (let i = 0; i < 60; i++) { g.save(); g.rotate(i * Math.PI / 30); g.fillStyle = '#111'; i % 5 ? g.fillRect(-1, -90, 2, 6) : g.fillRect(-4, -90, 8, 22); g.restore(); }
    const z = (a, l, d) => { g.save(); g.rotate(a); g.fillStyle = '#111'; g.fillRect(-d / 2, -l, d, l + 16); g.restore(); }; const m = jetzt.getMinutes(), st = jetzt.getHours() % 12 + m / 60; z(st * Math.PI / 6, 52, 11); z(m * Math.PI / 30, 80, 8); });
  [0, 1, 2, 3].forEach((n) => { f['plan' + n] = b.feld(150, 200, (g, w, h) => { g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, w, h); g.fillStyle = '#c8202a'; g.fillRect(0, 0, w, 17); g.fillRect(0, h - 11, w, 11); g.fillStyle = '#fff'; g.font = `700 12px ${S}`; g.fillText(['Stadtverkehr', 'Regionalverkehr', 'Nachtbus', 'Tarife'][n], w / 2, 9); g.textAlign = 'left';
    for (let k = 0; k < 2; k++) { const x = 8 + k * 70; g.fillStyle = '#1b3f94'; g.fillRect(x, 24, 64, 11); g.fillStyle = '#333'; for (let i = 0; i < 15; i++) { g.fillRect(x, 40 + i * 9.4, 8, 3.2); for (let c = 0; c < 5; c++) if ((i * 7 + c * 5 + n) % 9) g.fillRect(x + 13 + c * 10, 40 + i * 9.4, 7, 3.2); } } }); });
  f.stadtplan = b.feld(330, 380, (g, w, h) => { g.fillStyle = '#f7f6f1'; g.fillRect(0, 0, w, h); if (karte) g.drawImage(karte, (3000 - 700) / 5600 * karte.width, (3600 - 900) / 6400 * karte.height, 1900 / 5600 * karte.width, 1980 / 6400 * karte.height, 12, 50, w - 24, h - 66); g.fillStyle = '#c8202a'; g.fillRect(0, 0, 44, 42); g.fillStyle = '#fff'; g.font = `700 36px ${S}`; g.fillText('i', 22, 23); g.fillStyle = '#1b1a17'; g.font = `700 25px ${S}`; g.textAlign = 'left'; g.fillText('Stadtplan Fulda', 56, 23); g.fillStyle = '#c8202a'; g.beginPath(); g.arc(12 + (700 + 571) / 1900 * (w - 24), 50 + (900 - 147) / 1980 * (h - 66), 7, 0, 7); g.fill(); });
  f.automat = b.feld(200, 390, (g, w, h) => { g.fillStyle = '#e4e6e4'; g.fillRect(0, 0, w, h); g.fillStyle = '#17315f'; g.fillRect(0, 0, w, 46); g.fillStyle = '#fff'; g.font = `700 25px ${S}`; g.fillText('Fahrkarten', w / 2, 24); g.fillStyle = '#2f9c95'; g.beginPath(); g.moveTo(0, 300); g.bezierCurveTo(60, 250, 120, 380, w, 300); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.fillStyle = '#17315f'; g.fillRect(0, h - 26, w, 26); g.fillStyle = '#10151c'; g.fillRect(20, 76, 104, 84); g.fillStyle = '#5b9ad8'; g.fillRect(26, 82, 92, 72); g.fillStyle = '#e9f1f8'; for (let i = 0; i < 5; i++) g.fillRect(32, 90 + i * 12, 60 + i % 2 * 18, 6); g.fillStyle = '#3a4048'; g.fillRect(138, 80, 42, 54); g.fillRect(138, 146, 42, 12); g.fillStyle = '#23272c'; g.fillRect(34, 210, 130, 50); g.fillStyle = '#7b8288'; g.fillRect(40, 216, 118, 38); });
  f.aushang = b.feld(300, 230, (g, w, h) => { g.fillStyle = '#d9dbd9'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const x = 10 + i * 72, y = 10 + j * 108; g.fillStyle = '#fbfbf8'; g.fillRect(x, y, 66, 100); g.fillStyle = ['#c8202a', '#1b3f94', '#2f8a3f', '#e0a11c'][(i + j) % 4]; g.fillRect(x, y, 66, 13); g.fillStyle = '#8b8e90'; for (let k = 0; k < 13; k++) g.fillRect(x + 5, y + 20 + k * 6, 40 + (k * 7 + i) % 17, 2.4); } });
  f.halt = b.feld(128, 128, (g, w) => { g.fillStyle = '#0a7a34'; g.beginPath(); g.arc(64, 64, 63, 0, 7); g.fill(); g.fillStyle = '#ffd21f'; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill(); g.lineWidth = 9; g.strokeStyle = '#0a7a34'; g.beginPath(); g.arc(64, 64, 43, 0, 7); g.stroke(); g.fillStyle = '#0a7a34'; g.font = `700 76px ${S}`; g.fillText('H', w / 2, 68); });
  f.name = b.feld(256, 60, (g, w, h) => { g.fillStyle = '#0a7a34'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd21f'; g.font = `700 34px ${S}`; g.fillText('Fulda ZOB', w / 2, h / 2 + 2); });
  return [b.textur(), f];
}

const GLAS_VERTEX = /* glsl */`
in vec2 aOrt; out vec3 vWelt, vN; out vec2 vO;
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWelt = w.xyz; vN = mat3(modelMatrix) * normal; vO = aOrt; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GLAS_FRAGMENT = /* glsl */`
in vec3 vWelt, vN; in vec2 vO;
void main(){
  vec3 N = normalize(vN), blick = normalize(vWelt - cameraPosition); bool unten = dot(blick, N) > 0.; float s = vO.x, q = vO.y, fs = fwidth(s), fq = fwidth(q);
  float schmutz = texture(tRauschen, vec2(s * .9, q * .13)).a, fleck = texture(tRauschen, vec2(s * .11, q * .17)).a, scheibe = zufall(floor(vec2(s, q / 2.03)) + 3.);
  float leiste = reihe(s + .03, fs, 0., .06), quer = max(streifen(abs(q), fq, 1.99, 2.03), max(streifen(abs(q), fq, 4.0, 4.04), streifen(abs(q), fq, -1., .02)));
  float mitte = smoothstep(2.05, 1.95, abs(q)), a = mix(.70, .90, mitte) + .10 * (schmutz - .5) + .05 * (scheibe - .5), rand = smoothstep(.45, .02, 6.1 - abs(q));
  vec3 t = mix(vec3(.80, .825, .76), vec3(.86, .87, .82), mitte) * (.86 + .22 * schmutz) * (.93 + .10 * scheibe); t *= mix(vec3(1.), vec3(.74, .72, .60), smoothstep(.45, .8, fleck) * .55 + rand * .6);
  float so = sonnig(vWelt + N * .4, N, 1.), nv = abs(dot(N, blick)); vec3 licht = SONNENLICHT * max(dot(N, uSonne), 0.) * so + HIMMELSLICHT * 1.15, c;
  if (unten) c = t * licht * .62; else { c = t * licht * .60; float F = .04 + .9 * pow(1. - nv, 4.); c = mix(c, himmelsfarbe(reflect(blick, N)), F * .8); a = mix(a, 1., F); vec3 h = normalize(uSonne - blick); c += SONNENLICHT * so * pow(max(dot(N, h), 0.), 300.) * 1.5; }
  vec3 alu = unten ? vec3(.10, .10, .10) : vec3(.55, .56, .55) * licht; float b = max(leiste, quer * .8); c = mix(c, alu, b); a = mix(a, 1., b);
  bild = ausgabe(dunst(c, vWelt)); bild.a = clamp(a, 0., 1.);
}`;

export function baueZob(lagen, boden, karte) {
  const h = (s, q) => boden(...ort(s, q)), h0 = (h(20, 0) + h(12, 0)) / 2, h1 = (h(84, 0) + h(78, 0)) / 2, steigung = (h1 - h0) / 65, basis = h0 - steigung * 16;
  // Eigenes Koordinatensystem: x = −q (zur Stadt), y = hoch, z = s
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-N[0], 0, N[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(E[0], 0, -E[1])).setPosition(A[0], basis, -A[1]), y0 = (s) => steigung * s;
  const [bild, F] = bilder(karte), u = new Ding(lagen), o = new Ding(lagen), hindernisse = [];
  const sperre = (s, q, ls, lq, von, bis) => { const y = basis + y0(s), e = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ort(s + a * ls / 2, q + b * lq / 2)); for (let i = 0; i < 4; i++) hindernisse.push([...e[i], ...e[(i + 1) % 4], y + von - .3, y + bis]); };
  const an = (s, q, dreh, tu) => u.bei(-q, y0(s) + h(s, q) * 0, s, dreh, tu);

  // ---- Säulen mit aufgeweitetem Kopf
  for (const s of SAEULEN) for (const v of [1, -1]) {
    const y = y0(s), q = v * 1.975; u.farbe(STAHL, { glanz: .22 }).dreh([[.135, y - .3], [.135, y + .03], [.105, y + .035], [.105, y + 3.33], [.13, y + 3.45], [.215, y + 3.64], [.215, y + 3.68]], 16, -q, s); sperre(s, q, .24, .24, 0, 3.7);
    const st = STEIGE.find((t) => t[2] === s && t[1] === v); if (!st) continue;
    for (let k = 0; k < 4; k++) { const w = k * Math.PI / 2; u.farbe('1b1a19', { glanz: .1 }); u.farbe('ffffff', { glanz: .12, art: 1 }).tafel([-q + Math.sin(w) * .122, y + 2.88, s + Math.cos(w) * .122], w, .236, .40, F['s' + st[0]]); }
  }
  // ---- Zwei Hauptträger: je zwei Stahlprofile, dazwischen helle Verkleidung mit Lampen
  const I42 = Ding.doppelT(.42, .13, .012, .02), I16 = Ding.doppelT(.16, .085), I14 = Ding.doppelT(.14, .075), ys = (s) => y0(s), L = LANG - .1;
  for (const v of [1, -1]) {
    const x = v * 1.975; for (const d of [-.21, .21]) u.farbe(TRAEGER, { glanz: .2 }).profil(I42, [[x + d, 3.89 + ys(.1), .1], [x + d, 3.89 + ys(L), L]]);
    u.farbe('c9bfa9', { glanz: .06 }); for (let s = .1; s < L; s += 1.5) { const e = Math.min(L, s + 1.44); u.viereck([x + .15, 3.735 + ys(s), s], [x - .15, 3.735 + ys(s), s], [x - .15, 3.735 + ys(e), e], [x + .15, 3.735 + ys(e), e]); }
    for (let s = 4.8; s < L - 2; s += 3) u.farbe('fffdf2', { glanz: .1, art: 5, leucht: .55 }).viereck([x + .06, 3.728 + ys(s), s], [x - .06, 3.728 + ys(s), s], [x - .06, 3.728 + ys(s), s + 1.2], [x + .06, 3.728 + ys(s), s + 1.2]);
    u.farbe(STAHL, { glanz: .15 }); for (let s = .1; s < L; s += 1.5) u.kasten(x - .15, x + .15, 3.70 + ys(s), 3.95 + ys(s), s - .035, s + .025); u.kasten(x - .15, x + .15, 4.06 + ys(0), 4.10 + ys(0), .1, L);
  }
  // ---- Rahmen alle 1,5 m: Querträger, Pfosten, gebogene Rippe mit Spitzen, Streben
  const ripp = Array.from({ length: 15 }, (_, i) => -HALB + i * 2 * HALB / 14), yr = (q) => glasHoehe(q) - .17;
  for (let k = 0; k <= 71; k++) {
    const s = .08 + 1.5 * k, y = ys(s); o.farbe(TRAEGER, { glanz: .2 }).profil(I14, ripp.map((q) => [q, y + yr(q), s])).profil(I16, [[-1.76, y + 3.96, s], [1.76, y + 3.96, s]]);
    for (const v of [1, -1]) {
      o.profil(I16, [[v * 2.19, y + 4.06, s], [v * 4.22, y + 4.06, s]]); o.kasten(v * 3.95 - .03, v * 3.95 + .03, y + 4.14, y + yr(3.95) - .06, s - .03, s + .03, 'uo').kasten(v * 1.975 - .035, v * 1.975 + .035, y + 4.10, y + yr(1.975) - .06, s - .035, s + .035, 'uo');
      o.kasten(v * 3.95 - .06, v * 3.95 + .06, y + 4.14, y + 4.16, s - .06, s + .06); o.balken([v * 3.97, y + 4.2, s], [v * 4.55, y + yr(4.55) - .05, s], .035, .035);
      // Spitze der Rippe über die Dachkante hinaus
      const a = y + yr(HALB), b = v * HALB, c = v * (HALB + .42); o.viereck([b, a - .07, s + .03], [c, a + .045, s + .006], [c, a + .06, s + .006], [b, a + .07, s + .03]); o.viereck([b, a - .07, s - .03], [c, a + .045, s - .006], [c, a + .06, s - .006], [b, a + .07, s - .03]); o.viereck([b, a - .07, s - .03], [b, a - .07, s + .03], [c, a + .045, s + .006], [c, a + .045, s - .006]);
      if (k % 2 === 0) o.balken([v * 1.9, y + 4.12, s], [v * .05, y + yr(0) - .08, s], .014, .014);
    }
    o.farbe(TRAEGER, { glanz: .2 }).kasten(-.03, .03, y + 4.04, y + yr(0) - .06, s - .03, s + .03, 'uo');
  }
  // ---- Längsrohre unter den Rippen, Dachrinne und Randprofil
  for (const q of [-3.95, -1.975, 0, 1.975, 3.95]) o.farbe(ROHR, { glanz: .2 }).rohr([[q, ys(0) + yr(q) - .10, .05], [q, ys(L) + yr(q) - .10, L]], .034, 6);
  for (const v of [1, -1]) {
    const x = v * HALB, y = glasHoehe(HALB); o.farbe('a9adab', { glanz: .45 }); o.profil([[-.05, -.075], [.05, -.075], [.05, .03], [-.05, .03]], [[x + v * .04, ys(0) + y - .01, -.02], [x + v * .04, ys(L) + y - .01, LANG + .02]]);
    for (const q of [5.1, 2.96, .98]) o.farbe('8b8f8e', { glanz: .3 }).balken([v * q, ys(0) + glasHoehe(q) - .055, .02], [v * q, ys(L) + glasHoehe(q) - .055, L], .05, .07);
  }

  // ---- Bänke in der Mitte: grüner Stahlrahmen mit hellen Platten, weiter hinten lange graue Blöcke
  const bank = (s) => an(s, 0, 0, () => {
    u.farbe('24423a', { glanz: .25 }); for (const x of [-.29, .29]) { for (const z of [-1.2, 0, 1.2]) u.kasten(x - .02, x + .02, 0, .44, z - .02, z + .02); for (const y of [.03, .42]) u.kasten(x - .02, x + .02, y, y + .04, -1.2, 1.2); }
    for (const z of [-1.2, 1.2]) for (const y of [.03, .42]) u.kasten(-.29, .29, y, y + .04, z - .02, z + .02);
    u.farbe('b9ac96', { glanz: .1 }); for (const z of [-1.19, 1.19]) u.kasten(-.27, .27, .08, .41, z - .006, z + .006); for (const x of [-.285, .285]) u.kasten(x - .006, x + .006, .08, .41, -1.18, 1.18);
    u.farbe('5d6a62', { glanz: .15 }); for (let i = 0; i < 7; i++) u.kasten(-.285 + i * .083, -.285 + i * .083 + .07, .455, .475, -1.21, 1.21);
  });
  const block = (s) => an(s, 0, 0, () => { u.farbe('9a9a96', { glanz: .06, stoff: 'beton' }).kasten(-.3, .3, .06, .45, -1.5, 1.5); u.farbe('55565a', { glanz: .05 }).kasten(-.24, .24, 0, .07, -1.4, 1.4); });
  for (const s of [10, 15.4, 31, 39, 45]) { bank(s); sperre(s, 0, 2.45, .62, 0, .47); } for (const s of [55, 67.5, 75.6]) { block(s); sperre(s, 0, 3, .6, 0, .45); }
  // ---- Mülleimer
  for (const [s, q] of [[8.9, 2.35], [19.6, -2.4], [34.4, 2.4], [50.2, -2.4], [70, 2.4], [87, 2.4], [88.6, -2.4]]) { an(s, q, 0, () => { u.farbe('25302c', { glanz: .25 }).dreh([[.23, 0], [.25, .04], [.25, .80], [.27, .82], [.27, .90], [.2, 1.02], [.0, 1.05]], 18).farbe('0c0e0d', { glanz: .02 }).tafel([0, .89, .272], 0, .26, .09, [0, 0, 0, 0]).tafel([0, .89, -.272], Math.PI, .26, .09, [0, 0, 0, 0]); }); sperre(s, q, .46, .46, 0, 1.05); }
  // ---- Abfahrtstafeln quer über dem Steig, mit Uhr in der Mitte
  for (const s of [22.5, 47.6, 72]) an(s, 0, 0, () => {
    u.farbe('2a2d31', { glanz: .3 }).kasten(-1.33, -.28, 2.70, 3.38, -.13, .13).kasten(.28, 1.33, 2.70, 3.38, -.13, .13).kasten(-.3, .3, 2.74, 3.34, -.10, .10); for (const x of [-1.0, 1.0]) u.rohr([[x, 3.36, 0], [x, 3.9, 0]], .025, 6);
    for (const [z, w] of [[.134, 0], [-.134, Math.PI]]) { u.farbe('ffffff', { art: 2, leucht: .75, glanz: .12 }).tafel([-.805, 3.04, z], w, .97, .56, F[w ? 'tafel1' : 'tafel0']).tafel([.805, 3.04, z], w, .97, .56, F[w ? 'tafel0' : 'tafel1']); u.farbe('e9e9e4', { art: 1, glanz: .1 }).tafel([0, 3.04, z * .79], w, .52, .52, F.uhr); }
  });
  // ---- Fahrpläne in der Säulenreihe, Stadtplan, Aushang, Automat
  [0, 1, 2, 3].forEach((n) => an(20.2 + n * 1.05, 1.975, Math.PI / 2, () => { u.farbe('8d9294', { glanz: .35 }); for (const x of [-.44, .44]) u.kasten(x - .02, x + .02, 0, 2.05, -.02, .02); u.farbe('d9dad6').kasten(-.42, .42, .67, 2.0, -.025, .025); for (const [z, w] of [[.028, 0], [-.028, Math.PI]]) u.farbe('ffffff', { art: 1, glanz: .25 }).tafel([0, 1.335, z], w, .82, 1.31, F['plan' + n]); }));
  sperre(21.8, 1.975, 4.1, .06, 0, 2.05);
  const brett = (s, q, b, unten, oben, feld) => { an(s, q, -Math.PI / 2, () => { u.farbe('9aa0a2', { glanz: .4 }); for (const x of [-b / 2, b / 2]) u.rohr([[x, 0, 0], [x, oben + .08, 0]], .035, 8); u.kasten(-b / 2, b / 2, oben, oben + .05, -.05, .05); u.farbe('b5b9ba', { glanz: .2 }).kasten(-b / 2 + .03, b / 2 - .03, unten, oben, -.035, .035); for (const [z, w] of [[.038, 0], [-.038, Math.PI]]) u.farbe('ffffff', { art: 1, glanz: .3 }).tafel([0, (unten + oben) / 2, z], w, b - .1, oben - unten - .06, F[feld]); }); sperre(s, q, b, .1, 0, oben); };
  brett(61.8, .3, 1.75, .55, 2.45, 'stadtplan'); brett(84.2, 0, 2.1, .75, 2.2, 'aushang');
  an(80.4, 0, -Math.PI / 2, () => { u.farbe('d3d6d4', { glanz: .2 }).kasten(-.52, .52, .04, 2.1, -.33, .33); u.farbe('17315f', { glanz: .2 }).kasten(-.55, .55, 2.1, 2.2, -.38, .38); u.farbe('ffffff', { art: 1, glanz: .25 }).tafel([0, 1.07, .334], 0, 1.03, 2.04, F.automat); }); sperre(80.4, 0, 1.05, .7, 0, 2.2);
  // ---- Haltestellenschilder an der Kante zur Stadt hin und am Ende des Steigs
  for (const sq of [[22, -17.75], [58, -17.75], [90.2, 1.2]]) { an(sq[0], sq[1], 0, () => { u.farbe('8f9496', { glanz: .4 }).rohr([[0, 0, 0], [0, 2.75, 0]], .03, 8); for (const w of [0, Math.PI]) { const z = w ? -.034 : .034; u.farbe('0a7a34', { art: 1, glanz: .2 }).scheibe([0, 2.52, z], [0, 0, w ? -1 : 1], .21, 24, w ? [F.halt[2], F.halt[1], F.halt[0], F.halt[3]] : F.halt); u.farbe('ffffff', { art: 1, glanz: .2 }).tafel([0, 2.2, z], w, .46, .108, F.name); } }); sperre(sq[0], sq[1], .08, .08, 0, 2.7); }

  // ---- Glas
  const P = [], Q = [], O = [], I = [], n = 16, m = 22; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const s = j / m * LANG, q = -HALB + i / n * 2 * HALB; P.push(-q, y0(s) + glasHoehe(q), s); const l = Math.hypot(q, R); Q.push(-q / l, Math.sqrt(R * R - q * q) / l, 0); O.push(s, q); if (i < n && j < m) { const a = j * (n + 1) + i; I.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1); } }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); gg.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); gg.setAttribute('aOrt', new THREE.Float32BufferAttribute(O, 2)); gg.setIndex(I); gg.computeBoundingSphere();
  const glas = new THREE.Mesh(gg, material(GLAS_VERTEX, GLAS_FRAGMENT, { transparent: true, depthWrite: false, side: THREE.DoubleSide })); glas.renderOrder = 5;
  const stoff = dingstoff(bild); stoff.uniforms.uBoden.value = basis; const unten = new THREE.Mesh(u.fertig(), stoff), oben = new THREE.Mesh(o.fertig(), stoff), gruppe = new THREE.Group(); gruppe.add(unten, oben, glas);
  gruppe.matrixAutoUpdate = false; gruppe.matrix.copy(M); gruppe.updateMatrixWorld(true); oben.userData.ohneSchatten = glas.userData.ohneSchatten = true;
  return { gruppe, hindernisse, ecken: [u.ecken, o.ecken] };
}
