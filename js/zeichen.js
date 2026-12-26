// Verkehrszeichen nach der deutschen Straßenverkehrsordnung, als Bilder gezeichnet. Alle liegen in einem gemeinsamen Raster aus Feldern;
// die Reihenfolge gibt pipeline/moebel.py vor. Gezeichnet wird in Metern, Mitte = 0/0.
import * as THREE from '../bibliothek/three.module.min.js';

const S = 'DINish, "Arial Narrow", Arial, sans-serif', ROT = '#b8141d', BLAU = '#0d4f9e', GELB = '#f6bb12', WEISS = '#f4f3ef', SCHWARZ = '#17181a', GRAU = '#9a9c9d';
const TAFEL = { '205': [.90, .79], '101': [.90, .79], '133': [.90, .79], '136': [.90, .79], '138': [.90, .79], '102': [.90, .79], '103': [.90, .79], '131': [.90, .79], '301': [.90, .79], '206': [.90, .90], '220': [.80, .30], '274.1': [.60, .84], '274.2': [.60, .84], '242.1': [.60, .84], '242.2': [.60, .84],
  '325.1': [.90, .60], '325.2': [.90, .60], '1022-10': [.42, .23], '1026-35': [.42, .23], '1026-36': [.42, .23], '1020-30': [.42, .23], '224': [.42, .42] };
export const groesse = (z) => TAFEL[z] || [.60, .60];

const kreis = (g, x, y, r, f) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = f; g.fill(); };
const eck = (g, x, y, b, h, r, f) => { g.beginPath(); g.roundRect(x, y, b, h, r); g.fillStyle = f; g.fill(); };
const vieleck = (g, p, f) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = f; g.fill(); };
const linie = (g, p, d, f) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineWidth = d; g.strokeStyle = f; g.lineCap = g.lineJoin = 'round'; g.stroke(); };
const text = (g, t, x, y, h, f, b = 1e9, dick = 700) => { g.save(); g.translate(x, y); g.scale(h / 100, h / 100); g.font = `${dick} 138px ${S}`; const l = g.measureText(t).width; if (l * h / 100 > b) g.scale(b / (l * h / 100), 1); g.fillStyle = f; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(t, 0, 50); g.restore(); };
/** Dreieck mit runden Ecken; auf = Spitze oben */
const dreieck = (g, auf) => { const s = auf ? 1 : -1, f = (k) => [[0, -.385 * k], [.44 * k, .375 * k], [-.44 * k, .375 * k]].map(([x, y]) => [x, (y + (k < 1 ? .055 * (1 - k) * 2.2 : 0)) * s]); g.lineJoin = 'round'; for (const [k, d, c] of [[.93, .055, WEISS], [.90, .04, ROT], [.60, .02, WEISS]]) { g.beginPath(); f(k).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.lineWidth = d; g.strokeStyle = g.fillStyle = c; g.fill(); g.stroke(); } };
const verbot = (g, r = .295) => { kreis(g, 0, 0, r + .004, WEISS); kreis(g, 0, 0, r - .004, ROT); kreis(g, 0, 0, r * .765, WEISS); };
const gebot = (g, x = 0, y = 0, r = .295) => { kreis(g, x, y, r + .004, WEISS); kreis(g, x, y, r - .008, BLAU); };
export const rad = (g, x, y, s, f) => { g.save(); g.translate(x, y); g.scale(s, s); for (const q of [-.29, .29]) { g.beginPath(); g.arc(q, .12, .175, 0, 7); g.lineWidth = .045; g.strokeStyle = f; g.stroke(); } linie(g, [[-.29, .12], [-.13, -.13], [.17, -.13], [.0, .12], [-.29, .12]], .042, f); linie(g, [[0, .12], [-.16, -.21]], .042, f); linie(g, [[-.24, -.21], [-.09, -.21]], .05, f); linie(g, [[.29, .12], [.15, -.23], [.26, -.25]], .042, f); g.restore(); };
/** gehender Mensch */
export const mensch = (g, x, y, s, f, rock) => { g.save(); g.translate(x, y); g.scale(s, s); kreis(g, .02, -.39, .085, f); linie(g, [[0, -.24], [-.02, .03]], .17, f); linie(g, [[-.02, .04], [.09, .22], [.10, .43]], .085, f); linie(g, [[-.04, .04], [-.10, .24], [-.22, .41]], .085, f); linie(g, [[.03, -.24], [.17, -.08], [.24, .02]], .055, f); linie(g, [[-.03, -.24], [-.16, -.10], [-.19, .04]], .055, f); if (rock) vieleck(g, [[-.07, -.1], [.07, -.1], [.17, .2], [-.17, .2]], f); g.restore(); };
const auto = (g, x, y, s, f) => { g.save(); g.translate(x, y); g.scale(s, s); vieleck(g, [[-.42, .10], [-.42, -.03], [-.28, -.06], [-.17, -.20], [.14, -.20], [.27, -.06], [.42, -.02], [.42, .10]], f); kreis(g, -.23, .11, .085, f); kreis(g, .24, .11, .085, f); g.restore(); };
const krad = (g, x, y, s, f) => { g.save(); g.translate(x, y); g.scale(s, s); for (const q of [-.27, .27]) { g.beginPath(); g.arc(q, .14, .125, 0, 7); g.lineWidth = .05; g.strokeStyle = f; g.stroke(); } linie(g, [[-.27, .14], [-.1, 0], [.15, 0], [.27, .14]], .075, f); linie(g, [[.15, -.02], [.12, -.16]], .045, f); kreis(g, -.03, -.34, .07, f); linie(g, [[-.12, -.04], [-.07, -.22], [.12, -.16]], .08, f); g.restore(); };
const lkw = (g, x, y, s, f) => { g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = f; g.fillRect(-.42, -.24, .56, .34); vieleck(g, [[.17, -.14], [.31, -.14], [.41, 0], [.41, .10], [.17, .10]], f); for (const q of [-.26, .27]) kreis(g, q, .13, .085, f); g.restore(); };
const rolli = (g, x, y, s, f) => { g.save(); g.translate(x, y); g.scale(s, s); kreis(g, -.06, -.36, .07, f); linie(g, [[-.06, -.24], [-.03, .02], [.16, .02], [.24, .26], [.32, .24]], .07, f); linie(g, [[-.05, -.12], [.12, -.12]], .05, f); g.beginPath(); g.arc(-.01, .14, .21, .15, 4.1); g.lineWidth = .055; g.strokeStyle = f; g.stroke(); g.restore(); };
const streifenEnde = (g, f = SCHWARZ) => { for (let i = -2; i <= 2; i++) linie(g, [[-.17 + i * .045, .19 + i * .045 * 0], [.17 + i * .045, -.19]], .014, f); };
const pfeil = (g, p, d, f) => { linie(g, p, d, f); const [a, b] = p.slice(-2), w = Math.atan2(b[1] - a[1], b[0] - a[0]); g.save(); g.translate(b[0], b[1]); g.rotate(w); vieleck(g, [[d * 1.7, 0], [-d * .5, -d * 1.35], [-d * .5, d * 1.35]], f); g.restore(); };
const tempo = (g, v) => { verbot(g); text(g, v, 0, .004, v.length > 2 ? .155 : .205, SCHWARZ, .39); };
const quadrat = (g) => { eck(g, -.297, -.297, .594, .594, .03, WEISS); eck(g, -.287, -.287, .574, .574, .025, BLAU); };
const zone = (g, tu, grau) => { eck(g, -.297, -.417, .594, .834, .03, SCHWARZ); eck(g, -.292, -.412, .584, .824, .028, WEISS); g.save(); g.translate(0, -.12); g.scale(.86, .86); tu(); g.restore(); text(g, 'ZONE', 0, .28, .13, grau ? GRAU : SCHWARZ, .46); if (grau) for (let i = -2; i <= 2; i++) linie(g, [[-.24 + i * .03, .33], [.24 + i * .03, -.37]], .011, SCHWARZ); };
const zusatz = (g, ...z) => { eck(g, -.208, -.113, .416, .226, .015, SCHWARZ); eck(g, -.203, -.108, .406, .216, .013, WEISS); z.forEach((t, i) => text(g, t, 0, (i - (z.length - 1) / 2) * .075, .052, SCHWARZ, .37)); };
const spiel = (g) => { eck(g, -.447, -.297, .894, .594, .03, WEISS); eck(g, -.436, -.286, .872, .572, .025, BLAU); vieleck(g, [[-.38, .02], [-.38, -.12], [-.25, -.23], [-.12, -.12], [-.12, .02]], WEISS); g.fillStyle = BLAU; g.fillRect(-.29, -.08, .07, .1); auto(g, .24, .15, .32, WEISS); mensch(g, .10, -.05, .40, WEISS); mensch(g, -.20, .13, .25, WEISS); kreis(g, -.34, .20, .025, WEISS); };

const MALE = {
  205: (g) => dreieck(g, false),
  206: (g) => { const a = (r) => Array.from({ length: 8 }, (_, i) => [Math.cos((i + .5) * Math.PI / 4) * r, Math.sin((i + .5) * Math.PI / 4) * r]); vieleck(g, a(.485), WEISS); vieleck(g, a(.455), ROT); text(g, 'STOP', 0, 0, .27, WEISS, .74); },
  306: (g) => { g.save(); g.rotate(Math.PI / 4); eck(g, -.208, -.208, .416, .416, .03, SCHWARZ); eck(g, -.203, -.203, .406, .406, .028, WEISS); eck(g, -.142, -.142, .284, .284, .012, SCHWARZ); eck(g, -.137, -.137, .274, .274, .01, GELB); g.restore(); },
  301: (g) => { dreieck(g, true); g.save(); g.translate(0, .08); vieleck(g, [[-.045, .2], [.045, .2], [.03, -.08], [.07, -.08], [0, -.2], [-.07, -.08], [-.03, -.08]], SCHWARZ); g.fillStyle = SCHWARZ; g.fillRect(-.13, .06, .26, .045); g.restore(); },
  '274.1': (g) => zone(g, () => { verbot(g, .27); text(g, '30', 0, .004, .19, SCHWARZ); }), '274.2': (g) => zone(g, () => { kreis(g, 0, 0, .27, '#b4b6b6'); kreis(g, 0, 0, .21, WEISS); text(g, '30', 0, .004, .19, GRAU); }, true),
  282: (g) => { kreis(g, 0, 0, .299, SCHWARZ); kreis(g, 0, 0, .293, WEISS); for (let i = -2; i <= 2; i++) linie(g, [[-.18 + i * .042, .2], [.18 + i * .042, -.2]], .014, SCHWARZ); },
  220: (g) => { eck(g, -.397, -.147, .794, .294, .02, WEISS); eck(g, -.387, -.137, .774, .274, .016, BLAU); vieleck(g, [[-.34, -.075], [.18, -.075], [.18, -.12], [.35, 0], [.18, .12], [.18, .075], [-.34, .075]], WEISS); text(g, 'Einbahnstraße', -.08, 0, .066, BLAU, .44); },
  267: (g) => { kreis(g, 0, 0, .299, WEISS); kreis(g, 0, 0, .290, ROT); g.fillStyle = WEISS; g.fillRect(-.215, -.055, .43, .11); },
  250: (g) => verbot(g), 260: (g) => { verbot(g); krad(g, .01, -.10, .34, SCHWARZ); auto(g, 0, .09, .36, SCHWARZ); }, 253: (g) => { verbot(g); lkw(g, 0, .01, .44, SCHWARZ); },
  237: (g) => { gebot(g); rad(g, 0, 0, .74, WEISS); }, 239: (g) => { gebot(g); mensch(g, -.06, .0, .46, WEISS); mensch(g, .11, .07, .31, WEISS, true); },
  240: (g) => { gebot(g); mensch(g, -.045, -.135, .25, WEISS); mensch(g, .055, -.10, .17, WEISS, true); g.fillStyle = WEISS; g.fillRect(-.24, -.006, .48, .014); rad(g, 0, .105, .42, WEISS); },
  241: (g) => { gebot(g); rad(g, -.145, .0, .32, WEISS); g.fillStyle = WEISS; g.fillRect(-.006, -.25, .012, .5); mensch(g, .12, .0, .28, WEISS); mensch(g, .20, .05, .17, WEISS, true); },
  '242.1': (g) => zone(g, () => { gebot(g, 0, 0, .27); mensch(g, -.055, 0, .42, WEISS); mensch(g, .10, .065, .28, WEISS, true); }), '242.2': (g) => zone(g, () => { kreis(g, 0, 0, .27, '#a9acad'); mensch(g, -.055, 0, .42, WEISS); mensch(g, .10, .065, .28, WEISS, true); }, true),
  '325.1': spiel, '325.2': (g) => { spiel(g); linie(g, [[-.40, .25], [.40, -.25]], .035, ROT); },
  350: (g) => { quadrat(g); vieleck(g, [[0, -.235], [.235, .19], [-.235, .19]], WEISS); mensch(g, .0, .03, .27, SCHWARZ); for (let i = -2; i <= 2; i++) { g.fillStyle = SCHWARZ; g.fillRect(-.018 + i * .062, .145, .036, .035); } },
  215: (g) => { gebot(g); for (let i = 0; i < 3; i++) { g.save(); g.rotate(i * Math.PI * 2 / 3 - .5); g.beginPath(); g.arc(0, 0, .15, -1.15, .35, false); g.lineWidth = .05; g.strokeStyle = WEISS; g.stroke(); g.rotate(-1.15); g.translate(.15, 0); vieleck(g, [[-.07, .012], [.07, .012], [0, -.085]], WEISS); g.restore(); } },
  222: (g) => { gebot(g); pfeil(g, [[-.12, -.12], [.08, .08]], .065, WEISS); }, 209: (g) => { gebot(g); pfeil(g, [[-.09, .16], [-.09, -.04], [.08, -.04]], .06, WEISS); },
  283: (g) => { kreis(g, 0, 0, .299, WEISS); kreis(g, 0, 0, .291, ROT); kreis(g, 0, 0, .235, BLAU); for (const s of [1, -1]) linie(g, [[-.17 * s, -.17], [.17 * s, .17]], .052, ROT); }, 286: (g) => { kreis(g, 0, 0, .299, WEISS); kreis(g, 0, 0, .291, ROT); kreis(g, 0, 0, .235, BLAU); linie(g, [[-.17, -.17], [.17, .17]], .052, ROT); },
  314: (g) => { quadrat(g); text(g, 'P', 0, 0, .36, WEISS); }, '314r': (g) => { quadrat(g); text(g, 'P', -.12, -.05, .24, WEISS); rolli(g, .13, .08, .36, WEISS); },
  357: (g) => { quadrat(g); g.fillStyle = WEISS; g.fillRect(-.05, -.08, .10, .30); g.fillStyle = WEISS; g.fillRect(-.16, -.19, .32, .105); g.fillStyle = ROT; g.fillRect(-.15, -.18, .30, .085); },
  101: (g) => { dreieck(g, true); vieleck(g, [[-.032, -.14], [.032, -.14], [.02, .10], [-.02, .10]], SCHWARZ); kreis(g, 0, .17, .032, SCHWARZ); }, 133: (g) => { dreieck(g, true); mensch(g, 0, .075, .33, SCHWARZ); }, 136: (g) => { dreieck(g, true); mensch(g, .055, .07, .30, SCHWARZ); mensch(g, -.07, .10, .24, SCHWARZ, true); }, 138: (g) => { dreieck(g, true); rad(g, 0, .10, .40, SCHWARZ); },
  102: (g) => { dreieck(g, true); for (const s of [1, -1]) linie(g, [[-.075 * s, 0], [.075 * s, .19]], .045, SCHWARZ); }, 103: (g) => { dreieck(g, true); pfeil(g, [[-.05, .21], [-.05, .10], [.04, .02]], .04, SCHWARZ); }, 131: (g) => { dreieck(g, true); eck(g, -.05, -.13, .1, .33, .02, SCHWARZ); kreis(g, 0, -.075, .034, '#e02020'); kreis(g, 0, .035, .034, '#f2c200'); kreis(g, 0, .145, .034, '#1ea04a'); },
  '1022-10': (g) => { zusatz(g); rad(g, -.095, -.005, .22, SCHWARZ); text(g, 'frei', .085, .0, .055, SCHWARZ); }, '1026-35': (g) => zusatz(g, 'Lieferverkehr', 'frei'), '1026-36': (g) => zusatz(g, 'Landwirtsch.', 'Verkehr frei'), '1020-30': (g) => zusatz(g, 'Anlieger', 'frei'),
  276: (g) => { verbot(g); auto(g, -.105, .02, .23, ROT); auto(g, .105, .02, .23, SCHWARZ); }, 278: (g) => { kreis(g, 0, 0, .299, SCHWARZ); kreis(g, 0, 0, .293, WEISS); text(g, '80', 0, 0, .2, GRAU); streifenEnde(g); }, 331: (g) => { quadrat(g); auto(g, 0, .02, .5, WEISS); }, 365: (g) => { quadrat(g); text(g, 'i', 0, 0, .36, WEISS); },
  224: (g) => halt(g, 0, 0, .205),
};
/** Haltestellenzeichen: gelbe Scheibe, grüner Ring, grünes H */
export function halt(g, x, y, r) { const G = '#0a7a3c'; kreis(g, x, y, r, G); kreis(g, x, y, r * .93, '#fbd01a'); g.beginPath(); g.arc(x, y, r * .74, 0, 7); g.lineWidth = r * .15; g.strokeStyle = G; g.stroke(); const h = r * .72, b = r * .28, d = r * .17; g.fillStyle = G; g.fillRect(x - b - d / 2, y - h / 2, d, h); g.fillRect(x + b - d / 2, y - h / 2, d, h); g.fillRect(x - b, y - d / 2, b * 2, d); }

export const SPALTEN = 8;
/** Bildbogen mit allen Zeichen. feld: Kantenlänge eines Feldes in Bildpunkten */
export function zeichenbogen(namen, feld, schaerfe) {
  const zeilen = Math.ceil(namen.length / SPALTEN), c = document.createElement('canvas'); c.width = SPALTEN * feld; c.height = zeilen * feld; const g = c.getContext('2d');
  namen.forEach((z, i) => {
    const [b, h] = groesse(z), x = i % SPALTEN * feld, y = Math.floor(i / SPALTEN) * feld; g.save(); g.beginPath(); g.rect(x, y, feld, feld); g.clip(); g.translate(x + feld / 2, y + feld / 2); g.scale(feld * .97 / b, feld * .97 / h);
    const t = /^274-(\d+)$/.exec(z); if (t) tempo(g, t[1]); else (MALE[z] || (() => {}))(g); g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = false; t.anisotropy = schaerfe; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.raster = [SPALTEN, zeilen]; return t;
}

/** Straßennamen: weiße Schrift als Maske, je Feld 256 × 32 Punkte. breiten[i] = benutzter Anteil des Feldes */
export function namenbogen(namen, schaerfe) {
  const k = schaerfe > 4 ? 1.5 : 1, B = 256 * k, H = 32 * k, sp = 8, zeilen = Math.ceil(namen.length / sp), W = B * sp, c = document.createElement('canvas'); c.width = W; c.height = zeilen * H; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, W, c.height); g.textBaseline = 'middle'; g.textAlign = 'center';
  const breiten = namen.map((n, i) => {
    const x = i % sp * B, y = Math.floor(i / sp) * H; g.font = `600 ${21 * k}px ${S}`; const r = 22 * k, q = 2.6 * k, l = Math.min(B - r, g.measureText(n).width), b = Math.max(64 * k, Math.ceil(l + r)); g.strokeStyle = '#fff'; g.lineWidth = 1.6 * k; g.beginPath(); g.roundRect(x + q, y + q, b - 2 * q, H - 2 * q, 3 * k); g.stroke(); g.fillStyle = '#fff'; g.fillText(n, x + b / 2, y + H / 2 + 1, B - r); return b / B;
  });
  const roh = g.getImageData(0, 0, W, c.height).data, d = new Uint8Array(W * c.height); for (let i = 0; i < d.length; i++) d[i] = roh[i * 4];
  const t = new THREE.DataTexture(d, W, c.height, THREE.RedFormat); t.colorSpace = THREE.NoColorSpace; t.anisotropy = schaerfe; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; t.raster = [sp, zeilen]; return { bild: t, breiten };
}
