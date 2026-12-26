// Baut Automodelle nur aus Zahlen: Aus Querschnitten entsteht eine glatte Karosserie, alle Einzelheiten (Fenster, Lichter,
// Türfugen, Kennzeichen) rechnet die Grafikkarte dazu. Eigene Formen, keine echten Marken.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';
import { BUSTYPEN, BUS_FRAGMENT, BUS_VERTEX, baueBus } from './busbau.js';

// Im Modell gilt: x = nach links, y = nach oben, z = nach vorn; Nullpunkt auf dem Boden in der Mitte.
// koerper: [z, Unterkante, Oberkante, halbe Breite]   haus: [z, Dachhöhe]
export const TYPEN = {
  kompakt: {
    laenge: 4.12, breite: 1.78, hoehe: 1.47, achseV: 1.27, achseH: -1.26, rad: .315, spur: .765, masse: 1250, kraft: 85,
    koerper: [[-2.06, .40, .56, .52], [-2.045, .32, .66, .66], [-2.0, .27, .82, .75], [-1.93, .24, .93, .80], [-1.8, .22, .965, .838], [-1.45, .20, .972, .870], [-1, .19, .962, .885], [-.3, .18, .945, .890], [.4, .18, .928, .890], [.85, .18, .910, .888], [1.15, .185, .880, .884], [1.45, .19, .835, .870], [1.7, .20, .775, .838], [1.86, .21, .710, .790], [1.96, .22, .640, .725], [2.02, .25, .570, .650], [2.055, .32, .480, .540]],
    haus: [[-1.90, .92], [-1.80, 1.06], [-1.66, 1.24], [-1.50, 1.375], [-1.2, 1.432], [-.75, 1.462], [-.3, 1.470], [.02, 1.452], [.24, 1.400], [.52, 1.245], [.80, 1.060], [1.02, .895]],
    hb: .800, ht: .560, scheibeV: 1, scheibeH: .5, b: -.32, c: -1.18, seite: [[.72, .985], [.12, 1.385], [-1.30, 1.365], [-1.56, 1.02]],
    lichtV: [.60, .655, .175, .062], lichtH: [.665, .80, .115, .125], tuerV: .78, tuerH: -1.12,
  },
  limousine: {
    laenge: 4.68, breite: 1.84, hoehe: 1.44, achseV: 1.42, achseH: -1.40, rad: .33, spur: .785, masse: 1500, kraft: 125,
    koerper: [[-2.34, .42, .60, .54], [-2.325, .33, .72, .69], [-2.28, .28, .87, .775], [-2.2, .25, .955, .825], [-2.0, .22, .985, .858], [-1.6, .20, .985, .895], [-1, .19, .968, .912], [-.3, .18, .948, .918], [.4, .18, .930, .918], [.95, .18, .912, .915], [1.3, .185, .875, .908], [1.65, .19, .825, .892], [1.95, .20, .765, .855], [2.13, .21, .700, .800], [2.24, .22, .625, .730], [2.30, .25, .555, .650], [2.335, .32, .470, .540]],
    haus: [[-1.95, .93], [-1.72, 1.08], [-1.45, 1.25], [-1.2, 1.365], [-.9, 1.420], [-.45, 1.440], [-.05, 1.430], [.20, 1.385], [.50, 1.235], [.82, 1.055], [1.08, .895]],
    hb: .815, ht: .555, scheibeV: 1, scheibeH: .8, b: -.36, c: -1.22, seite: [[.74, .985], [.12, 1.355], [-.98, 1.350], [-1.55, 1.03]],
    lichtV: [.635, .645, .185, .055], lichtH: [.66, .835, .165, .075], tuerV: .82, tuerH: -1.20,
  },
  kombi: {
    laenge: 4.70, breite: 1.83, hoehe: 1.49, achseV: 1.41, achseH: -1.40, rad: .33, spur: .78, masse: 1550, kraft: 115,
    koerper: [[-2.35, .42, .58, .54], [-2.335, .33, .70, .69], [-2.29, .28, .87, .775], [-2.21, .25, .965, .825], [-2.02, .22, .990, .858], [-1.6, .20, .985, .893], [-1, .19, .968, .910], [-.3, .18, .950, .915], [.4, .18, .932, .915], [.95, .18, .915, .912], [1.3, .185, .880, .905], [1.65, .19, .830, .890], [1.95, .20, .770, .853], [2.13, .21, .705, .800], [2.24, .22, .630, .730], [2.30, .25, .560, .650], [2.335, .32, .475, .540]],
    haus: [[-2.24, .94], [-2.17, 1.10], [-2.06, 1.29], [-1.92, 1.405], [-1.6, 1.450], [-1, 1.478], [-.45, 1.488], [-.05, 1.470], [.20, 1.420], [.50, 1.260], [.82, 1.070], [1.08, .900]],
    hb: .815, ht: .575, scheibeV: 1, scheibeH: .35, b: -.36, c: -1.26, seite: [[.74, .99], [.12, 1.40], [-1.72, 1.385], [-1.98, 1.03]],
    lichtV: [.63, .65, .18, .058], lichtH: [.72, .84, .085, .15], tuerV: .82, tuerH: -1.22,
  },
  transporter: {
    laenge: 4.95, breite: 1.92, hoehe: 1.95, achseV: 1.52, achseH: -1.48, rad: .34, spur: .82, masse: 2050, kraft: 100,
    koerper: [[-2.475, .44, .70, .70], [-2.46, .34, .90, .82], [-2.42, .30, 1.04, .875], [-2.3, .27, 1.08, .915], [-1.9, .25, 1.085, .945], [-1, .24, 1.08, .958], [0, .23, 1.07, .960], [.7, .23, 1.06, .958], [1.2, .23, 1.045, .952], [1.6, .23, 1.02, .935], [1.95, .235, .965, .895], [2.2, .24, .870, .835], [2.36, .26, .745, .760], [2.44, .30, .640, .680], [2.475, .37, .540, .570]],
    haus: [[-2.44, 1.02], [-2.40, 1.35], [-2.33, 1.70], [-2.18, 1.875], [-1.7, 1.925], [-.8, 1.950], [0, 1.948], [.55, 1.915], [.82, 1.835], [1.12, 1.62], [1.45, 1.34], [1.76, 1.03]],
    hb: .885, ht: .735, scheibeV: 1, scheibeH: .15, b: .10, c: -1.05, seite: [[1.36, 1.13], [.72, 1.78], [-2.10, 1.78], [-2.22, 1.14]],
    lichtV: [.70, .80, .14, .10], lichtH: [.82, 1.00, .055, .24], tuerV: 1.32, tuerH: -1.02,
  },
  kleinwagen: {
    laenge: 3.58, breite: 1.64, hoehe: 1.49, achseV: 1.19, achseH: -1.17, rad: .295, spur: .70, masse: 980, kraft: 58, vmax: 44,
    koerper: [[-1.79, .40, .58, .50], [-1.775, .32, .70, .62], [-1.73, .27, .85, .70], [-1.66, .24, .945, .750], [-1.5, .22, .975, .782], [-1.2, .20, .980, .806], [-.8, .19, .972, .818], [-.2, .18, .955, .820], [.4, .18, .940, .820], [.8, .18, .925, .816], [1.1, .185, .895, .806], [1.32, .19, .850, .786], [1.52, .20, .780, .742], [1.66, .22, .690, .670], [1.74, .25, .600, .590], [1.785, .32, .490, .490]],
    haus: [[-1.69, .93], [-1.63, 1.10], [-1.53, 1.28], [-1.38, 1.40], [-1.1, 1.460], [-.6, 1.488], [-.15, 1.488], [.14, 1.455], [.38, 1.365], [.64, 1.20], [.88, 1.035], [1.06, .905]],
    hb: .745, ht: .545, scheibeV: .9, scheibeH: .35, b: -.36, c: -1.06, seite: [[.80, 1.0], [.26, 1.40], [-1.20, 1.375], [-1.42, 1.03]],
    lichtV: [.56, .70, .125, .085], lichtH: [.625, .86, .085, .13], tuerV: .80, tuerH: -1.40,
  },
  suv: {
    laenge: 4.62, breite: 1.90, hoehe: 1.70, achseV: 1.39, achseH: -1.36, rad: .368, spur: .81, masse: 1850, kraft: 135,
    koerper: [[-2.31, .50, .68, .56], [-2.295, .40, .82, .71], [-2.25, .34, .99, .80], [-2.17, .30, 1.085, .850], [-2.0, .28, 1.115, .885], [-1.6, .26, 1.110, .925], [-1, .25, 1.095, .942], [-.3, .24, 1.080, .947], [.4, .24, 1.066, .947], [.95, .24, 1.052, .944], [1.3, .245, 1.025, .936], [1.65, .25, .985, .918], [1.93, .26, .935, .880], [2.10, .27, .860, .825], [2.21, .29, .770, .755], [2.27, .33, .660, .670], [2.305, .41, .550, .560]],
    haus: [[-2.16, 1.06], [-2.08, 1.24], [-1.96, 1.45], [-1.78, 1.595], [-1.45, 1.650], [-.9, 1.685], [-.4, 1.698], [0, 1.682], [.24, 1.630], [.53, 1.460], [.84, 1.250], [1.10, 1.045]],
    hb: .845, ht: .625, scheibeV: 1, scheibeH: .4, b: -.34, c: -1.24, seite: [[.78, 1.13], [.16, 1.60], [-1.60, 1.58], [-1.90, 1.17]],
    lichtV: [.67, .80, .165, .060], lichtH: [.735, .96, .115, .10], tuerV: .84, tuerH: -1.20,
  },
  sport: {
    laenge: 4.50, breite: 1.88, hoehe: 1.30, achseV: 1.33, achseH: -1.27, rad: .345, spur: .805, masse: 1480, kraft: 235, vmax: 72, art: 5,
    koerper: [[-2.25, .42, .62, .58], [-2.235, .33, .74, .74], [-2.19, .28, .86, .825], [-2.1, .24, .905, .872], [-1.8, .20, .915, .915], [-1.4, .18, .905, .938], [-.9, .16, .870, .932], [-.3, .15, .840, .915], [.3, .15, .828, .912], [.8, .15, .822, .920], [1.2, .155, .800, .930], [1.55, .16, .755, .915], [1.85, .17, .685, .868], [2.05, .18, .605, .795], [2.16, .20, .530, .705], [2.22, .23, .460, .610], [2.248, .29, .400, .510]],
    haus: [[-2.02, .88], [-1.75, .965], [-1.35, 1.085], [-1.0, 1.185], [-.65, 1.262], [-.3, 1.296], [.0, 1.290], [.22, 1.245], [.52, 1.110], [.82, .965], [1.08, .835]],
    hb: .800, ht: .520, scheibeV: 1.1, scheibeH: 1.0, b: -.62, c: -1.30, seite: [[.72, .905], [.12, 1.222], [-.62, 1.215], [-1.22, .965]],
    lichtV: [.665, .600, .165, .040], lichtH: [.60, .780, .260, .035], tuerV: .84, tuerH: -.62,
  },
  super: {
    laenge: 4.56, breite: 1.99, hoehe: 1.17, achseV: 1.38, achseH: -1.27, rad: .355, spur: .855, masse: 1420, kraft: 340, vmax: 88, art: 7,
    koerper: [[-2.28, .42, .66, .66], [-2.265, .32, .80, .82], [-2.22, .26, .885, .905], [-2.1, .21, .915, .955], [-1.8, .17, .920, .990], [-1.3, .14, .890, .995], [-.8, .13, .840, .970], [-.2, .125, .790, .945], [.4, .125, .770, .945], [.9, .125, .765, .960], [1.35, .13, .745, .968], [1.7, .14, .660, .945], [1.95, .15, .560, .885], [2.12, .16, .465, .800], [2.21, .18, .400, .700], [2.26, .21, .355, .600], [2.278, .26, .315, .500]],
    haus: [[-1.90, .885], [-1.55, .955], [-1.15, 1.040], [-.75, 1.120], [-.40, 1.163], [-.08, 1.160], [.20, 1.110], [.55, .980], [.90, .835], [1.18, .725]],
    hb: .770, ht: .470, scheibeV: 1.2, scheibeH: .6, b: -.50, c: -1.20, seite: [[.80, .800], [.12, 1.095], [-.50, 1.085], [-.98, .880]],
    lichtV: [.690, .520, .170, .030], lichtH: [.62, .775, .300, .024], tuerV: .92, tuerH: -.50,
  },
  cabrio: {
    laenge: 4.18, breite: 1.80, hoehe: 1.30, achseV: 1.27, achseH: -1.24, rad: .325, spur: .775, masse: 1350, kraft: 120, vmax: 58, art: 4,
    koerper: [[-2.09, .40, .60, .54], [-2.075, .32, .72, .68], [-2.03, .27, .85, .765], [-1.95, .24, .925, .812], [-1.75, .21, .945, .850], [-1.4, .19, .945, .880], [-.9, .18, .935, .895], [-.3, .17, .920, .900], [.3, .17, .908, .900], [.8, .17, .898, .897], [1.15, .175, .870, .890], [1.48, .18, .820, .870], [1.74, .19, .755, .826], [1.92, .20, .680, .760], [2.02, .22, .600, .680], [2.07, .26, .520, .590], [2.088, .32, .450, .500]],
    haus: null, oeffnung: [-1.02, .50, .66],
    hb: .800, ht: .560, scheibeV: 1, scheibeH: .5, b: -.55, c: -1.3, seite: [[.5, .95], [.4, .96], [-.5, .96], [-.6, .95]],
    lichtV: [.625, .640, .150, .070], lichtH: [.640, .790, .150, .060], tuerV: .82, tuerH: -.55,
  },
  pickup: {
    laenge: 5.32, breite: 1.93, hoehe: 1.82, achseV: 1.62, achseH: -1.55, rad: .39, spur: .82, masse: 2050, kraft: 125, art: 3,
    koerper: [[-2.66, .52, .78, .72], [-2.645, .42, .96, .83], [-2.60, .36, 1.09, .885], [-2.5, .33, 1.125, .915], [-2.2, .31, 1.13, .935], [-1.5, .30, 1.125, .950], [-.9, .29, 1.115, .955], [-.2, .28, 1.105, .957], [.5, .28, 1.095, .957], [1.1, .28, 1.080, .955], [1.5, .285, 1.060, .950], [1.95, .29, 1.030, .932], [2.25, .30, .985, .895], [2.45, .32, .900, .840], [2.56, .36, .790, .770], [2.62, .42, .680, .690], [2.655, .50, .580, .590]],
    haus: [[-.86, 1.08], [-.82, 1.35], [-.74, 1.62], [-.60, 1.755], [-.2, 1.810], [.2, 1.815], [.5, 1.780], [.74, 1.690], [1.02, 1.480], [1.28, 1.270], [1.48, 1.075]],
    hb: .840, ht: .640, scheibeV: .9, scheibeH: .1, b: .16, c: -.70, seite: [[1.16, 1.17], [.66, 1.70], [-.60, 1.68], [-.68, 1.19]], oeffnung: [-2.50, -.98, .70],
    lichtV: [.690, .860, .140, .075], lichtH: [.835, .98, .060, .13], tuerV: 1.26, tuerH: -.72,
  },
  kastenwagen: {
    laenge: 5.94, breite: 2.02, hoehe: 2.58, achseV: 1.92, achseH: -1.74, rad: .35, spur: .86, masse: 2700, kraft: 110, vmax: 42, art: 8,
    koerper: [[-2.97, .46, .74, .78], [-2.955, .36, .96, .90], [-2.91, .32, 1.12, .945], [-2.8, .29, 1.175, .975], [-2.3, .27, 1.18, .995], [-1, .26, 1.18, 1.005], [.5, .25, 1.18, 1.005], [1.3, .25, 1.170, 1.000], [1.9, .25, 1.140, .985], [2.25, .255, 1.090, .955], [2.55, .26, .990, .900], [2.75, .28, .870, .825], [2.88, .31, .755, .740], [2.945, .36, .640, .650], [2.97, .43, .550, .560]],
    haus: [[-2.945, 1.12], [-2.93, 1.60], [-2.90, 2.15], [-2.82, 2.44], [-2.55, 2.545], [-1.6, 2.575], [0, 2.578], [.70, 2.535], [1.02, 2.420], [1.32, 2.13], [1.68, 1.73], [2.02, 1.35], [2.26, 1.10]],
    hb: .955, ht: .870, scheibeV: .9, scheibeH: 0, b: .60, c: .52, seite: [[1.86, 1.26], [1.32, 1.93], [.68, 1.93], [.68, 1.24]],
    lichtV: [.755, .860, .130, .115], lichtH: [.90, 1.05, .050, .20], tuerV: 1.72, tuerH: .56,
  },
  lkw: { form: 'lkw', laenge: 8.40, breite: 2.50, hoehe: 3.60, achseV: 2.92, achseH: -2.15, rad: .48, radbreit: 1.35, spur: 1.02, masse: 8200, kraft: 210, vmax: 27, traeg: 5.6, zieht: 1.0, eilig: .95 },
  muell: { form: 'muell', laenge: 8.10, breite: 2.50, hoehe: 3.35, achseV: 2.85, achseH: -1.75, rad: .48, radbreit: 1.35, spur: 1.02, masse: 11000, kraft: 210, vmax: 25, traeg: 5.4, zieht: .9, eilig: .8 },
  ...BUSTYPEN,
  motorrad: { form: 'motorrad', zweirad: true, laenge: 2.12, breite: .78, hoehe: 1.55, achseV: .74, achseH: -.69, rad: .315, radbreit: .62, spur: 0, masse: 260, kraft: 62, vmax: 64, traeg: .5, zieht: 3.0, eilig: 1.08 },
  roller: { form: 'roller', zweirad: true, laenge: 1.82, breite: .70, hoehe: 1.50, achseV: .64, achseH: -.58, rad: .225, radbreit: .56, spur: 0, masse: 190, kraft: 14, vmax: 24, traeg: .4, zieht: 1.9 },
};
Object.assign(TYPEN, {
  taxi: { ...TYPEN.limousine, art: 1 }, polizei: { ...TYPEN.kombi, art: 2, kraft: 190, vmax: 66 }, rettung: { ...TYPEN.kastenwagen, art: 6, kraft: 150 },
});

// Glatte Kurve durch Stützpunkte, ohne überzuschwingen
function kurve(punkte, spalte) {
  const n = punkte.length, x = punkte.map((p) => p[0]), y = punkte.map((p) => p[spalte]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return (q) => {
    if (q <= x[0]) return y[0]; if (q >= x[n - 1]) return y[n - 1];
    let i = 0; while (q > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (q - x[i]) / h, a = 1 - t;
    return y[i] * a * a * (1 + 2 * t) + y[i + 1] * t * t * (3 - 2 * t) + m[i] * h * a * a * t - m[i + 1] * h * t * t * a;
  };
}

// Nummern der Bauteile. Die Grafikkarte weiß dadurch, welches Material sie malen soll
export const T = { BLECH: 0, HAUS: 1, SCHWARZ: 2, RAD: 3, PLASTIK: 4, BLAULICHT: 5, TAXI: 6, SITZ: 7, LACK: 8, METALL: 9, HAUT: 10, JACKE: 11, HAAR: 12, HELM: 13, VISIER: 14, BREMSE: 15, LAMPE: 16, SCHILD: 17, BLINKL: 18, BLINKR: 19, BUS: 20, KABINE: 21, KOFFER: 22, MUELL: 23, HOSE: 24, WARN: 25 };

export class Bau {
  constructor() { this.p = []; this.t = []; this.i = []; this.u = []; this.n = []; }                  // n: vorgegebene Normalen [Ecke, x, y, z]
  // Gitter aus Reihen gleich vieler Punkte
  gitter(reihen, teil, umdrehen) {
    const s = this.p.length / 3, m = reihen[0].length;
    for (const r of reihen) for (const q of r) { this.p.push(q[0], q[1], q[2]); this.t.push(teil); this.u.push(0, 0); }
    for (let j = 0; j + 1 < reihen.length; j++) for (let k = 0; k + 1 < m; k++) {
      const a = s + j * m + k, b = a + 1, c = a + m, d = c + 1;
      if (umdrehen) this.i.push(a, b, c, b, d, c); else this.i.push(a, c, b, b, c, d);
    }
  }
  // flache Fläche aus vier Ecken (unten links, unten rechts, oben rechts, oben links), dazu Bildkoordinaten
  viereck(a, b, c, d, teil) { const s = this.p.length / 3; for (const q of [a, b, c, d]) { this.p.push(...q); this.t.push(teil); } this.u.push(0, 0, 1, 0, 1, 1, 0, 1); this.i.push(s, s + 1, s + 2, s, s + 2, s + 3); }
  kasten(x0, x1, y0, y1, z0, z1, teil) {
    this.viereck([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], teil); this.viereck([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], teil);
    this.viereck([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], teil); this.viereck([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], teil);
    this.viereck([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], teil); this.viereck([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], teil);
  }
  // Rumpf entlang der z-Achse. Stationen: [z, halbe Breite, unten, oben, Eckenradius]
  rumpf(stationen, teil, ecken = 3, zu = true) {
    const ring = ([z, w, u, o, r]) => { const l = []; for (const [mx, my, a] of [[w - r, u + r, -Math.PI / 2], [w - r, o - r, 0], [-w + r, o - r, Math.PI / 2], [-w + r, u + r, Math.PI]]) for (let k = 0; k <= ecken; k++) { const q = a + k / ecken * Math.PI / 2; l.push([mx + Math.cos(q) * r, my + Math.sin(q) * r, z]); } l.push(l[0].slice()); return l; };
    const ringe = stationen.map(ring); this.gitter(ringe, teil, true);
    if (zu) for (const [r, um] of [[ringe[0], false], [ringe[ringe.length - 1], true]]) { const m = [0, r.reduce((s, q) => s + q[1], 0) / r.length, r[0][2]]; this.gitter([r.map(() => m), r], teil, um); }
  }
  // Rohr durch Punkte mit Radius (Zahl oder je Punkt), n Ecken
  rohr(punkte, radius, teil, n = 8, zu = true) {
    const P = punkte.map((q) => new THREE.Vector3(...q)), R = (i) => (Array.isArray(radius) ? radius[i] : radius), ringe = [], x = new THREE.Vector3(), y = new THREE.Vector3(), t = new THREE.Vector3();
    P.forEach((q, i) => {
      t.subVectors(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(); x.set(Math.abs(t.x) > .9 ? 0 : 1, Math.abs(t.x) > .9 ? 1 : 0, 0); y.crossVectors(t, x).normalize(); x.crossVectors(y, t);
      ringe.push(Array.from({ length: n + 1 }, (_, k) => { const a = k / n * Math.PI * 2, r = R(i); return [q.x + (x.x * Math.cos(a) + y.x * Math.sin(a)) * r, q.y + (x.y * Math.cos(a) + y.y * Math.sin(a)) * r, q.z + (x.z * Math.cos(a) + y.z * Math.sin(a)) * r]; }));
    });
    if (zu) { ringe.unshift(ringe[0].map(() => punkte[0])); ringe.push(ringe[0].map(() => punkte[punkte.length - 1])); }
    this.gitter(ringe, teil, false);
  }
  kugel(m, r, teil, n = 8) { const [a, b, c] = Array.isArray(r) ? r : [r, r, r]; this.gitter(Array.from({ length: n / 2 + 1 | 0 }, (_, j) => { const h = j / (n / 2 | 0) * Math.PI; return Array.from({ length: n + 1 }, (_, k) => { const w = k / n * Math.PI * 2; return [m[0] + Math.sin(h) * Math.cos(w) * a, m[1] + Math.cos(h) * b, m[2] + Math.sin(h) * Math.sin(w) * c]; }); }), teil, false); }
  fertig() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aTeil', new THREE.Float32BufferAttribute(this.t, 1)); g.setAttribute('aUV', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i); g.computeVertexNormals(); for (const [i, x, y, z] of this.n) g.attributes.normal.setXYZ(i, x, y, z);
    return g;
  }
}

// dunkler Tunnel hinter einem ausgeschnittenen Radlauf
function radkasten(b, z, rad, innen, aussen, fein, max = 9) {
  const R = rad + .062, W = fein ? 12 : 5;
  for (const s of [1, -1]) {
    const bogen = (x) => Array.from({ length: W + 1 }, (_, k) => { const a = Math.PI * (k / W * 1.16 - .08); return [x, Math.min(max, rad + Math.sin(a) * R), z + Math.cos(a) * R]; });
    b.gitter([bogen(s * innen), bogen(s * aussen)], T.SCHWARZ, s < 0); const i = bogen(s * innen); b.gitter([i, i.map(() => [s * innen, rad, z])], T.SCHWARZ, s > 0);
  }
}

// Mensch, der auf einem Zweirad oder im offenen Wagen sitzt. o: Hüfte, Schultern, Kopf, Hände, Knie, Füße
function mensch(b, o, helm, fein) {
  const n = fein ? 10 : 5, s = (q, v) => [q[0] * v, q[1], q[2]].map((w, i) => (i ? w : w + (o.x || 0))), X = o.x || 0, h = o.huefte, r = o.schulter;
  b.rohr([[X, h[1] - .06, h[2]], [X, h[1] + .10, h[2] + (r[2] - h[2]) * .2], [X, (h[1] + r[1]) / 2 + .05, (h[2] + r[2]) / 2 + .01], [X, r[1] - .02, r[2]], [X, r[1] + .07, r[2] + .01]], [.13, .155, .17, .165, .07], T.JACKE, n);
  b.kugel([X, r[1] - .035, r[2]], [.215, .085, .10], T.JACKE, n);
  const k = o.kopf; if (helm) { b.kugel([X, k[1], k[2]], [.128, .142, .148], T.HELM, fein ? 14 : 7); b.kugel([X, k[1] + .015, k[2] + .040], [.104, .062, .118], T.VISIER, n); }
  else { b.kugel([X, k[1], k[2]], [.082, .115, .10], T.HAUT, n); b.kugel([X, k[1] + .035, k[2] - .022], [.092, .100, .102], T.HAAR, n); }
  for (const v of [1, -1]) {
    b.rohr([s([.205, r[1] - .03, r[2]], v), s(o.ellbogen, v), s(o.hand, v)], [.058, .047, .038], T.JACKE, n); b.kugel(s(o.hand, v), [.045, .04, .055], helm ? T.HAAR : T.HAUT, n);
    if (o.knie) { b.rohr([s([.095, h[1], h[2]], v), s(o.knie, v), s(o.fuss, v)], [.092, .068, .046], T.HOSE, n); b.kugel(s([o.fuss[0], o.fuss[1] - .035, o.fuss[2] + .05], v), [.048, .045, .125], T.HAAR, n); }
  }
}

// ---------- Fahrzeuge aus Einzelteilen ----------
const FORMEN = {
  bus(b, t, fein) { baueBus(b, t, fein, { radkasten, T }); },
  kabine(b, t, fein) {
    b.rumpf([[2.06, 1.19, .62, 2.90, .10], [2.10, 1.235, .58, 2.97, .12], [3.70, 1.235, .50, 2.98, .12], [3.86, 1.225, .48, 2.90, .12], [4.10, 1.205, .46, 1.86, .10], [4.16, 1.185, .47, 1.58, .10], [4.19, 1.12, .52, 1.48, .10]], T.KABINE, fein ? 3 : 1);
    radkasten(b, t.achseV, t.rad, .68, 1.222, fein);
    if (fein) for (const s of [1, -1]) { b.rohr([[s * 1.20, 2.45, 3.72], [s * 1.42, 2.42, 3.90]], .02, T.PLASTIK, 5); b.kasten(s * 1.45 - .11, s * 1.45 + .11, 1.85, 2.45, 3.88, 3.95, T.PLASTIK); }
    b.viereck([-.26, .56, 4.195], [.26, .56, 4.195], [.26, .67, 4.195], [-.26, .67, 4.195], T.SCHILD);
    b.kasten(-.42, .42, .62, .98, -t.laenge / 2 + .1, 3.4, T.PLASTIK); b.kasten(-1.05, 1.05, .52, .98, t.achseH - .12, t.achseH + .12, T.PLASTIK);
  },
  lkw(b, t, fein) {
    FORMEN.kabine(b, t, fein); b.rumpf([[-4.20, 1.25, 1.04, 3.60, .035], [1.94, 1.25, 1.04, 3.60, .035]], T.KOFFER, fein ? 2 : 1);
    for (const s of [1, -1]) { for (const y of [.55, .80]) b.kasten(s * 1.20 - .02, s * 1.20 + .02, y, y + .11, -1.30, 1.75, T.METALL); b.kasten(s * .98 - .15, s * .98 + .15, .80, .96, -4.24, -4.14, T.BREMSE); b.kasten(s * .74 - .07, s * .74 + .07, .80, .96, -4.24, -4.14, s > 0 ? T.BLINKL : T.BLINKR); b.kasten(s * .85 - .28, s * .85 + .28, .99, 1.03, t.achseH - .60, t.achseH + .60, T.PLASTIK); }
    b.kasten(-1.2, 1.2, .56, .70, -4.22, -4.12, T.METALL); b.viereck([.26, .82, -4.245], [-.26, .82, -4.245], [-.26, .93, -4.245], [.26, .93, -4.245], T.SCHILD);
  },
  muell(b, t, fein) {
    FORMEN.kabine(b, t, fein); b.rumpf([[-2.95, 1.20, 1.02, 3.25, .30], [-2.9, 1.24, 1.0, 3.32, .32], [1.88, 1.24, 1.0, 3.32, .32], [1.93, 1.20, 1.03, 3.28, .30]], T.MUELL, fein ? 5 : 1);
    b.rumpf([[-4.02, 1.18, .62, 2.05, .10], [-3.85, 1.20, .55, 2.75, .12], [-3.25, 1.22, .60, 3.30, .14], [-2.93, 1.22, .75, 3.33, .14]], T.LACK, fein ? 3 : 1); b.kasten(-1.0, 1.0, .98, 1.75, -4.09, -3.98, T.SCHWARZ);
    for (const s of [1, -1]) { b.viereck([s * 1.17 + .10, 1.10, -4.10], [s * 1.17 - .10, 1.10, -4.10], [s * 1.17 - .10, 1.95, -4.10], [s * 1.17 + .10, 1.95, -4.10], T.WARN); b.kasten(s * .98 - .16, s * .98 + .16, .66, .80, -4.11, -4.0, T.BREMSE); b.kasten(s * .70 - .07, s * .70 + .07, .66, .80, -4.11, -4.0, s > 0 ? T.BLINKL : T.BLINKR); b.kugel([s * .95, 3.40, -3.1], [.09, .10, .09], T.BLINKL, 8); for (const y of [.55, .80]) b.kasten(s * 1.18 - .02, s * 1.18 + .02, y, y + .11, -.95, 1.65, T.METALL); }
    b.viereck([.26, .84, -4.112], [-.26, .84, -4.112], [-.26, .95, -4.112], [.26, .95, -4.112], T.SCHILD);
  },
  motorrad(b, t, fein) {
    const n = fein ? 10 : 5;
    b.rohr([[0, .80, -.12], [0, .87, .02], [0, .895, .22], [0, .87, .40], [0, .78, .50]], [.07, .145, .175, .150, .06], T.LACK, n); b.rohr([[0, .80, -.02], [0, .815, -.30], [0, .86, -.62]], [.10, .125, .085], T.SITZ, n);
    b.rohr([[0, .79, -.35], [0, .88, -.72], [0, .95, -.90]], [.10, .085, .035], T.LACK, n); b.kasten(-.06, .06, .885, .925, -.925, -.895, T.BREMSE); b.kasten(-.155, .155, .28, .58, -.22, .26, T.PLASTIK); b.rohr([[-.17, .43, .02], [.17, .43, .02]], .115, T.METALL, n);
    b.rohr([[0, .56, .22], [0, .66, .40], [0, .92, .47]], .035, T.PLASTIK, n); b.rohr([[0, .54, -.15], [0, .74, -.40], [0, .78, -.62]], .030, T.PLASTIK, n);
    for (const s of [1, -1]) { b.rohr([[s * .095, .97, .46], [s * .095, .62, .60], [s * .095, t.rad, t.achseV]], [.024, .026, .030], T.METALL, n); b.rohr([[s * .10, .40, -.15], [s * .10, t.rad, t.achseH]], .030, T.PLASTIK, n); b.rohr([[s * .04, 1.03, .42], [s * .20, 1.07, .38], [s * .36, 1.045, .30]], .015, T.PLASTIK, 6); b.kasten(s * .13 - .03, s * .13 + .03, .86, .90, .60, .625, s > 0 ? T.BLINKL : T.BLINKR); b.kasten(s * .11 - .03, s * .11 + .03, .82, .86, -.90, -.88, s > 0 ? T.BLINKL : T.BLINKR); if (fein) { b.rohr([[s * .27, 1.06, .35], [s * .33, 1.22, .34]], .008, T.PLASTIK, 4); b.kugel([s * .35, 1.25, .33], [.065, .040, .015], T.PLASTIK, 8); } }
    b.rohr([[-.13, .33, .18], [-.16, .30, -.20], [-.17, .42, -.62], [-.17, .47, -.80]], [.030, .035, .055, .050], T.METALL, n);
    b.kugel([0, .92, .53], [.115, .115, .10], T.LACK, n); b.kugel([0, .92, .585], [.095, .095, .06], T.LAMPE, n); b.viereck([-.16, 1.02, .52], [.16, 1.02, .52], [.12, 1.20, .43], [-.12, 1.20, .43], T.VISIER);
    b.gitter([.07, -.07].map((x) => Array.from({ length: 8 }, (_, k) => { const a = .25 + k / 7 * 2.0; return [x, t.rad + Math.sin(a) * (t.rad + .035), t.achseV + Math.cos(a) * (t.rad + .035)]; })), T.LACK, false);
    b.viereck([.10, .60, -.935], [-.10, .60, -.935], [-.10, .74, -.915], [.10, .74, -.915], T.SCHILD);
    mensch(b, { huefte: [0, .93, -.28], schulter: [0, 1.36, .02], kopf: [0, 1.555, .12], ellbogen: [.30, 1.15, .13], hand: [.325, 1.065, .30], knie: [.205, .80, .16], fuss: [.17, .40, -.10] }, true, fein);
  },
  roller(b, t, fein) {
    const n = fein ? 10 : 5;
    b.rohr([[0, .40, -.20], [0, .50, -.36], [0, .56, -.62], [0, .60, -.86]], [.12, .20, .185, .07], T.LACK, n); b.rohr([[0, .74, -.10], [0, .755, -.40], [0, .78, -.70]], [.10, .13, .09], T.SITZ, n); b.kasten(-.155, .155, .24, .30, -.26, .32, T.PLASTIK);
    b.gitter([[.155, .28, .34], [.185, .52, .42], [.165, .78, .43], [.09, .93, .42]].map(([w, y, z]) => [-1, -.5, 0, .5, 1].map((q) => [q * w, y, z + .07 * (1 - q * q)])), T.LACK, false); b.gitter([[.155, .28, .30], [.185, .52, .37], [.165, .78, .38], [.09, .93, .38]].map(([w, y, z]) => [-1, 0, 1].map((q) => [q * w, y, z])), T.PLASTIK, true);
    b.rohr([[0, .95, .40], [0, .50, .52], [0, t.rad, t.achseV]], .028, T.PLASTIK, n); b.kugel([0, t.rad + .12, t.achseV], [.09, .17, .24], T.LACK, n); b.kugel([0, .96, .43], [.13, .085, .085], T.LACK, n); b.kugel([0, .96, .49], [.075, .062, .045], T.LAMPE, n);
    for (const s of [1, -1]) { b.rohr([[s * .05, .98, .40], [s * .32, 1.02, .30]], .014, T.PLASTIK, 6); b.kasten(s * .15 - .025, s * .15 + .025, .72, .77, .455, .48, s > 0 ? T.BLINKL : T.BLINKR); b.kasten(s * .13 - .025, s * .13 + .025, .60, .64, -.905, -.88, s > 0 ? T.BLINKL : T.BLINKR); if (fein) { b.rohr([[s * .22, 1.01, .34], [s * .28, 1.18, .33]], .007, T.PLASTIK, 4); b.kugel([s * .29, 1.21, .32], [.055, .038, .014], T.PLASTIK, 8); } }
    b.kasten(-.07, .07, .60, .66, -.925, -.89, T.BREMSE); b.viereck([.09, .40, -.90], [-.09, .40, -.90], [-.09, .52, -.90], [.09, .52, -.90], T.SCHILD); b.rohr([[-.15, .24, -.25], [-.17, .25, -.72]], [.03, .05], T.METALL, n);
    mensch(b, { huefte: [0, .86, -.34], schulter: [0, 1.34, -.24], kopf: [0, 1.545, -.19], ellbogen: [.27, 1.07, -.05], hand: [.29, 1.03, .28], knie: [.16, .80, .14], fuss: [.115, .37, .12] }, true, fein);
  },
};

export function karosserie(typ, fein) {
  const t = TYPEN[typ], b = new Bau(); if (t.form) { FORMEN[t.form](b, t, fein); return b.fertig(); }
  const unten = kurve(t.koerper, 1), oben = kurve(t.koerper, 2), halb = kurve(t.koerper, 3);
  const zwischen = (liste, teile) => { const z = []; for (let i = 0; i + 1 < liste.length; i++) { const n = Math.max(1, Math.round((liste[i + 1][0] - liste[i][0]) / teile)); for (let k = 0; k < n; k++) z.push(liste[i][0] + (liste[i + 1][0] - liste[i][0]) * k / n); } z.push(liste[liste.length - 1][0]); return z; };
  const schritt = fein ? .12 : .75;
  // Unterteil: geschlossener Ring, unten kantig, an der Schulter rund, die Haube leicht gewölbt
  const ringe = zwischen(fein ? t.koerper : t.koerper.filter((_, i, a) => i % 2 === 0 || i === a.length - 1), schritt).map((z) => {
    const u = unten(z), o = oben(z), w = halb(z), h = o - u, r1 = Math.min(.09, h * .3), r2 = Math.min(.13, h * .38), seite = [];
    const bauch = (y) => { const q = (y - u) / h; return w * (1 - .075 * Math.pow(Math.max(0, .42 - q) / .42, 2) - .055 * Math.pow(Math.max(0, q - .55) / .45, 2)); };
    const B = fein ? 4 : 1, S = fein ? 7 : 1;
    seite.push([0, u]); seite.push([bauch(u) - r1, u]);
    for (let k = 1; k <= B; k++) { const a = k / B * Math.PI / 2; seite.push([bauch(u + r1) - r1 + Math.sin(a) * r1, u + r1 - Math.cos(a) * r1]); }
    for (let k = 1; k <= S; k++) { const y = u + r1 + (h - r1 - r2) * k / S; seite.push([bauch(y), y]); }
    for (let k = 1; k <= B; k++) { const a = k / B * Math.PI / 2; seite.push([bauch(o - r2) - r2 + Math.cos(a) * r2, o - r2 + Math.sin(a) * r2]); }
    const kante = bauch(o - r2) - r2, D = fein ? 5 : 1;
    for (let k = 1; k <= D; k++) { const q = 1 - k / D; seite.push([kante * q, o + .028 * (1 - q * q)]); }
    return [...seite.map(([x, y]) => [x, y, z]), ...seite.slice(0, -1).reverse().map(([x, y]) => [-x, y, z])];
  });
  b.gitter(ringe, T.BLECH, true);
  for (const [r, d] of [[ringe[0], false], [ringe[ringe.length - 1], true]]) { const m = [0, r.reduce((s, p) => s + p[1], 0) / r.length, r[0][2]]; b.gitter([r.map(() => m), r], T.BLECH, d); }
  if (t.haus) {                                   // Aufbau mit Fenstern: die Seiten neigen sich nach innen, Front- und Heckscheibe sind leicht gebogen
    const dach = kurve(t.haus, 1), unterkante = t.haus[0][1] - .04, gipfel = t.hoehe - unterkante, zMitte = (t.haus[0][0] + t.haus[t.haus.length - 1][0]) / 2;
    const seiteX = (y) => t.hb - (t.hb - t.ht) * Math.pow(Math.max(0, y - unterkante) / gipfel, 1.25);
    b.gitter(zwischen(t.haus, fein ? .1 : .8).map((z) => {
      const o = dach(z), u = Math.min(oben(z) - .05, o - .02), h = o - u, r = Math.min(.085, h * .45), seite = [], S = fein ? 6 : 1, B = fein ? 4 : 1, D = fein ? 6 : 1;
      const enge = 1 - .05 * Math.pow(Math.min(1, Math.abs(z - zMitte) / 2), 2) * (t.art === 8 || t.art === 6 ? 0 : 1), x = (y) => seiteX(y) * enge;
      for (let k = 0; k <= S; k++) { const y = u + (h - r) * k / S; seite.push([x(y), y]); }
      const kante = x(o - r) - r * .9;
      for (let k = 1; k <= B; k++) { const a = k / B * Math.PI / 2; seite.push([kante + Math.cos(a) * r * .9, o - r + Math.sin(a) * r]); }
      for (let k = 1; k <= D; k++) { const q = 1 - k / D; seite.push([kante * q, o + .022 * (1 - q * q)]); }
      const steil = (z > zMitte ? .15 * t.scheibeV : -.10) * THREE.MathUtils.smoothstep(t.hoehe - o, 0, gipfel * .9);
      const biege = (q, y) => z + steil * (1 - Math.pow(q / t.hb, 2)) * THREE.MathUtils.smoothstep(y, u, o);
      return [...seite.map(([q, y]) => [q, y, biege(q, y)]), ...seite.slice(0, -1).reverse().map(([q, y]) => [-q, y, biege(q, y)])];
    }), T.HAUS, true);
  }
  for (const z of [t.achseV, t.achseH]) radkasten(b, z, t.rad, t.breite / 2 - .30, halb(z) - .012, fein, oben(z) - .075);
  // ---------- Anbauteile ----------
  const H = t.hoehe, L = t.laenge / 2, [sz, sy] = t.seite[0];
  if (fein) for (const s of [1, -1]) { b.rohr([[s * (t.hb - .02), sy + .02, sz - .06], [s * (t.hb + .09), sy + .045, sz - .07]], .022, T.PLASTIK, 5); b.kugel([s * (t.hb + .135), sy + .065, sz - .07], [.085, .062, .055], T.LACK, 10); }
  if (t.oeffnung) {                               // offene Ladefläche oder offener Innenraum
    const [z0, z1, w] = t.oeffnung, u = t.art === 3 ? .74 : .34, o = (z) => oben(z) + .012, i = t.art === 3 ? T.PLASTIK : T.SITZ;
    b.viereck([-w, u, z1], [w, u, z1], [w, u, z0], [-w, u, z0], T.PLASTIK); b.viereck([-w, u, z0], [w, u, z0], [w, o(z0), z0], [-w, o(z0), z0], i); b.viereck([w, u, z1], [-w, u, z1], [-w, o(z1), z1], [w, o(z1), z1], T.PLASTIK);
    for (const s of [1, -1]) b.viereck([s * w, u, z0], [s * w, u, z1], [s * w, o(z1), z1], [s * w, o(z0), z0], i);
  }
  if (t.art === 4) {                              // Cabrio: Rahmen der Frontscheibe, Sitze, Lenkrad, Fahrer
    const rahmen = [[.70, .885, .74], [.60, 1.24, .32], [0, 1.29, .29], [-.60, 1.24, .32], [-.70, .885, .74]]; b.rohr(rahmen, .024, T.LACK, fein ? 7 : 4);
    for (const x of [.34, -.34]) for (const [z, h] of [[-.30, 1.0], [-.86, .96]]) { b.kasten(x - .24, x + .24, .36, .54, z - .12, z + .40, T.SITZ); b.rumpf([[z - .26, .20, .45, h - .04, .08], [z - .20, .235, .42, h, .09], [z - .10, .235, .42, h - .05, .09]], T.SITZ, 2); }
    b.rohr([[.34, .78, .34], [.34, .86, .18]], .02, T.PLASTIK, 6); b.rohr(Array.from({ length: 13 }, (_, k) => { const a = k / 12 * 6.2832; return [.34 + Math.cos(a) * .165, .87 + Math.sin(a) * .15, .16 - Math.sin(a) * .05]; }), .014, T.PLASTIK, 5, false);
    mensch(b, { x: .34, huefte: [0, .56, -.24], schulter: [0, 1.02, -.34], kopf: [0, 1.20, -.31], ellbogen: [.25, .82, -.12], hand: [.14, .90, .14] }, false, fein);
  }
  if (t.art === 1) b.kasten(-.21, .21, H - .005, H + .13, -.30, -.16, T.TAXI);
  if (t.art === 2) { b.kasten(-.62, .62, H + .015, H + .045, -.42, -.20, T.PLASTIK); for (const s of [1, -1]) b.rumpf([[-.43, .16, H + .04, H + .135, .03], [-.19, .16, H + .04, H + .135, .03]], T.BLAULICHT, 2); b.kasten(-.62, -.17, H + .045, H + .13, -.42, -.20, T.BLAULICHT); b.kasten(.17, .62, H + .045, H + .13, -.42, -.20, T.BLAULICHT); }
  if (t.art === 6) for (const s of [1, -1]) { b.kasten(s * .60 - .20, s * .60 + .20, 2.54, 2.68, .55, .78, T.BLAULICHT); b.kasten(s * .66 - .14, s * .66 + .14, 2.55, 2.68, -2.72, -2.50, T.BLAULICHT); }
  if (t.art === 5) { b.rumpf([[-2.20, .60, .905, .925, .009], [-2.05, .66, .930, .955, .012], [-1.93, .64, .905, .945, .012]], T.LACK, 1); for (const s of [.52, .40, -.40, -.52]) b.rohr([[s, .33, -L + .10], [s, .33, -L - .025]], .042, T.METALL, 8); }
  if (t.art === 7) { b.rumpf([[-2.24, .86, 1.10, 1.125, .010], [-2.08, .88, 1.125, 1.16, .015], [-1.92, .86, 1.115, 1.135, .008]], T.PLASTIK, 1); for (const s of [1, -1]) b.kasten(s * .55 - .015, s * .55 + .015, .86, 1.13, -2.15, -2.0, T.PLASTIK); for (const s of [.13, -.13]) b.rohr([[s, .56, -L + .10], [s, .56, -L - .02]], .055, T.METALL, 10); }
  if (t.art === 3) for (const s of [1, -1]) b.rohr([[s * .66, 1.10, -.98], [s * .60, 1.42, -.99]], .025, T.PLASTIK, 6);
  if (fein && !t.art && typ !== 'kleinwagen') b.rohr([[-.45, .27, -L + .12], [-.45, .27, -L - .005]], .032, T.METALL, 8);
  return b.fertig();
}

// Ein Rad: Reifen mit runder Flanke, Felge außen (zeigt nach +x)
export function rad(fein) {
  const profil = [[-.11, .55], [-.112, .80], [-.098, .955], [-.06, 1], [.06, 1], [.098, .955], [.112, .80], [.108, .70], [.085, .665], [.05, .60], [.055, .22], [.085, .15], [.09, 0]], N = fein ? 28 : 10, b = new Bau();
  b.gitter(profil.map(([x, r]) => Array.from({ length: N + 1 }, (_, k) => { const a = k / N * Math.PI * 2; return [x, Math.sin(a) * r, Math.cos(a) * r]; })), T.RAD, false);
  return b.fertig();                              // Radius 1, wird beim Zeichnen skaliert
}

const eckenprogramm = (kopf = '', mitte = '') => /* glsl */`${kopf}
in float aTeil; in vec2 aUV;
in vec3 iFarbe; in vec4 iInfo, iMehr;             // iInfo: Bremslicht, Kennzeichen-Nummer, Höhe des Bodens, Licht an;  iMehr: Platz in der Schadensliste, Blinker (1 links, 2 rechts, 3 beide), Blaulicht, Aufschrift (negativ: niemand sitzt drin)
uniform highp sampler2D tDellen; uniform float uLang;
out vec3 vWelt, vN, vP, vNo; flat out vec3 vFarbe; flat out vec4 vInfo, vMehr, vZu; flat out float vTeil, vLeer; out vec2 vUV; out float vDelle; out vec3 vBlick;
void main(){
  vec3 q = position; vDelle = 0.; vZu = vec4(0.);
  if (iMehr.x > .5) {                             // Beulen: jede drückt das Blech in ihrer Nähe nach innen
    int s = int(iMehr.x + .5) - 1; vZu = texelFetch(tDellen, ivec2(0, s), 0);
    for (int i = 1; i <= 8; i++) {
      vec4 d = texelFetch(tDellen, ivec2(i, s), 0); if (d.w <= 0.) break;
      vec3 u = position - d.xyz; float r = .30 + d.w * 1.5, f = exp(-dot(u, u) / (r * r)); vec3 rein = normalize(vec3(0., min(position.y, .6), clamp(d.z, -uLang * .25, uLang * .25)) - d.xyz);
      q += rein * d.w * f; vDelle += f * min(1., d.w * 4.);
    }
    vec3 w = sin(position.yzx * 21.) * .6 + sin(position.zxy * 37. + 1.) * .4; q += w * .030 * min(1.4, vDelle) * (aTeil > 9.5 && aTeil < 14.5 ? 0. : 1.);
  }
  if (iMehr.w < -.5 && (aTeil > 9.5 && aTeil < 14.5 && aTeil != 14. || aTeil == 24.)) q = vec3(0., .5, 0.);     // niemand sitzt drin
  ${mitte}
  mat4 M = modelMatrix * instanceMatrix;
  vec4 w = M * vec4(q, 1.);
  vWelt = w.xyz; vN = mat3(M) * normal; vP = position; vNo = normal; vFarbe = iFarbe * iFarbe; vInfo = iInfo; vMehr = vec4(iMehr.xyz, iMehr.w < -.5 ? -1. - iMehr.w : iMehr.w); vTeil = aTeil; vUV = aUV; vLeer = step(iMehr.w, -.5); vBlick = transpose(mat3(M)) * (w.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const VERTEX = eckenprogramm();

const GRUND = /* glsl */`
in vec3 vWelt, vN, vP, vNo, vBlick; flat in vec3 vFarbe; flat in vec4 vInfo, vMehr, vZu; flat in float vTeil, vLeer; in vec2 vUV; in float vDelle;
uniform vec4 uMasse;                              // Achse vorn, Achse hinten, Radradius, Länge
uniform vec4 uLichtV, uLichtH, uTeilung;          // Lichter: Mitte x, y, halbe Größe; Teilung: Tür vorn, Mittelsäule, hintere Säule, Tür hinten
uniform vec2 uSeite[4]; uniform vec4 uHaus;       // Fensterumriss an der Seite; Haus: Unterkante Fenster, Dachhöhe, halbe Breite unten, oben
uniform vec4 uExtra; uniform vec3 uOeff; uniform int uArt;      // Extra: Höhe Kennzeichen vorn, hinten, Grill, dunkler Sockel;  Oeff: offene Fläche von z bis z, halbe Breite
uniform sampler2D tSchild, tSchrift;
float rund(vec2 p, vec2 m, vec2 h, float r){ vec2 q = abs(p - m) - h + r; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; return clamp(.5 - d / max(fwidth(d), 1e-4), 0., 1.); }
float linie(vec2 p, vec2 a, vec2 b){ vec2 n = normalize(vec2(a.y - b.y, b.x - a.x)); return dot(p - a, n); }
float strich(float d, float b){ float w = max(fwidth(d), 1e-4); return streifen(d, w, -b, b); }
vec4 schrift(float zeile, vec2 q){ vec4 c = textureLod(tSchrift, vec2(clamp(q.x, .004, .996), (zeile + 1. - clamp(q.y, .03, .97)) / 16.), max(log2(FUSS * 400.), 0.)); return c * step(abs(q.x - .5), .5) * step(abs(q.y - .5), .5); }
vec3 schild(vec2 q){ vec3 c = textureLod(tSchild, vec2(q.x, (floor(vInfo.y) + 1. - q.y) / 8.), max(log2(FUSS * 900.), 0.)).rgb; return c * c; }

// Was spiegelt sich im Lack? Oben Himmel, am Horizont Häuser und Bäume, unten Straße
vec3 umgebung(vec3 r, float sonne){
  vec3 himmel = himmelsfarbe(vec3(r.x, max(r.y, .02), r.z)), rand = vec3(.115, .125, .105) * (.7 + .5 * sonne), boden = vec3(.105, .105, .105) * (.5 + .9 * sonne);
  float h = r.y + (textureLod(tRauschen, vec2(atan(r.z, r.x) * .8, .37), 1.).a - .5) * .22;
  return mix(boden, mix(rand, himmel, smoothstep(.10, .24, h)), smoothstep(-.05, .03, r.y));
}

vec3 k, leucht; float glanz, glas, chrom, laengs;
const vec3 schwarz = vec3(.016), ROT = vec3(.30, .008, .010), GLUT = vec3(.95, .03, .02), ORANGE = vec3(1.7, .55, .03);
float blinkt(float links){ return step(.5, fract(uZeit * 1.45)) * (vMehr.y > 2.5 || (vMehr.y > 1.5 ? links < .5 : vMehr.y > .5 && links > .5) ? 1. : 0.); }
float heil(float nr){ return 1. - step(.5, mod(floor(vZu.y / nr), 2.)); }                          // Lampe noch ganz? 1 vorn links, 2 vorn rechts, 4 hinten links, 8 hinten rechts

`;

const AUTO_FRAGMENT = /* glsl */`
// Innenraum der Autos: Sitze, Lenkrad, Leute und die Fenster gegenüber. p: Ort auf der Scheibe, d: Blickrichtung (im Auto)
vec3 drinnen(vec3 p, vec3 d, float fern){
  float S = uHaus.x, X = mix(uHaus.z, uHaus.w, .4) - .09, zv = max(uSeite[0].x, max(uSeite[1].x, uSeite[2].x)) + .25, zh = min(uSeite[0].x, min(uSeite[2].x, uSeite[3].x)) - .30, dach = uHaus.y - .05;
  float tx = ((d.x > 0. ? X : -X) - p.x) / d.x, ty = ((d.y > 0. ? dach : .32) - p.y) / d.y, tz = ((d.z > 0. ? zv : zh) - p.z) / d.z, t = max(.0, min(tx, min(ty, tz))); vec3 q = p + d * t, aussen = umgebung(d, .8), c;
  float ton = fract(vFarbe.r * 7.1 + vFarbe.b * 3.7 + vInfo.y * .31), w = .010 + fern * .05; vec3 stoff = ton < .62 ? vec3(.030, .031, .034) : ton < .82 ? vec3(.095, .092, .088) : vec3(.17, .125, .085);
  float fenster = smoothstep(S + .015, S + .045, q.y) * smoothstep(dach + .01, dach - .05, q.y); if (t == tx) { float e = 1e3; for (int i = 0; i < 4; i++) e = min(e, linie(q.zy, uSeite[i], uSeite[(i + 1) & 3])); fenster = smoothstep(-.01, .02, e) * (1. - streifen(q.z, .03, uTeilung.y - .05, uTeilung.y + .05)); }
  if (t == ty) c = d.y > 0. ? vec3(.13, .13, .125) : vec3(.012); else c = mix(stoff * .8 + .01, aussen * .62, fenster * (uArt == 6 || uArt == 8 ? step(uTeilung.y, q.z) : 1.));
  if (t == tz && d.z > 0. && q.y < S + .05) c = vec3(.016);                  // Armaturenbrett
  if (fern > .8) return c;
  float tn = t, z1 = uTeilung.y + .10, z2 = uTeilung.y - .82; bool leer = vLeer > .5, hinten = uArt != 6 && uArt != 8 && uArt != 7 && uArt != 5 && z2 > zh;
  float r1 = zufall(vec2(vInfo.y, floor(vFarbe.g * 90.))), r2 = zufall(vec2(vInfo.y + 3., floor(vFarbe.r * 90.))); vec3 jacke = r2 < .3 ? vec3(.02, .025, .04) : r2 < .5 ? vec3(.22, .03, .03) : r2 < .7 ? vec3(.30, .30, .28) : r2 < .85 ? vec3(.03, .09, .18) : vec3(.10, .12, .06), haut = vec3(.34, .20, .13), haar = r1 < .6 ? vec3(.03, .02, .012) : vec3(.16, .09, .035);
  for (int i = 0; i < 6; i++) {                   // 0,1: Sitze von der Seite; 2: Vordersitze von vorn; 3: Rückbank; 4: Lenkrad; 5: Mittelkonsole und Lehnen
    float s, m = 0.; vec3 f = stoff;
    if (i < 2) {
      float x = i == 0 ? .36 : -.36; s = (x - p.x) / d.x; if (s < .01 || s > tn) continue; vec2 r = (p + d * s).zy; for (int j = 0; j < 2; j++) { if (j == 1 && !hinten) break; float z = r.x - (j == 0 ? z1 : z2) + (r.y - S) * .24;
        m = max(m, rund(vec2(z, r.y), vec2(0., S - .13), vec2(.065, .33), .05)); m = max(m, rund(vec2(z, r.y), vec2(.02, S + .285), vec2(.045, .075), .04)); m = max(m, rund(vec2(r.x - (j == 0 ? z1 : z2), r.y), vec2(.26, S - .42), vec2(.27, .07), .05)); }
      if (!leer && (i == 0 || r1 < .35)) { vec2 k = r - vec2(z1 + .06, S + .295); float kopf = clamp(.5 - (length(k * vec2(1., .82)) - .098) / w, 0., 1.), leib = rund(r, vec2(z1 + .09, S - .06), vec2(.115, .24), .09), arm = clamp(.5 + (.045 - length(r - vec2(z1 + .10, S + .02) - vec2(.42, -.05) * clamp(dot(r - vec2(z1 + .10, S + .02), vec2(.42, -.05)) / .179, 0., 1.))) / w, 0., 1.);
        f = mix(f, jacke, max(leib, arm)); f = mix(f, k.y > .03 || k.x < -.045 ? haar : haut, kopf); m = max(m, max(kopf, max(leib, arm))); }
    } else if (i == 2 || i == 3) {
      if (i == 3 && !hinten) continue; float z = i == 2 ? z1 : z2; s = (z - p.z) / d.z; if (s < .01 || s > tn) continue; vec2 r = (p + d * s).xy; float ax = i == 2 ? abs(r.x) - .36 : abs(r.x) - .30; m = i == 2 ? rund(vec2(ax, r.y), vec2(0., S - .12), vec2(.235, .32), .10) : rund(vec2(abs(r.x), r.y), vec2(0., S - .14), vec2(.62, .27), .08); m = max(m, rund(vec2(ax, r.y), vec2(0., S + (i == 2 ? .285 : .20)), vec2(.125, .075), .05));
      if (i == 2 && !leer && (r.x > 0. || r1 < .35)) { vec2 k = vec2(ax, r.y - S - .295); float kopf = clamp(.5 - (length(k * vec2(1., .80)) - .088) / w, 0., 1.), leib = rund(vec2(ax, r.y), vec2(0., S - .10), vec2(.215, .24), .12); f = mix(f, jacke, leib); f = mix(f, d.z > 0. || k.y > .05 ? haar : haut, kopf); m = max(m, max(kopf, leib)); }
    } else if (i == 4) { s = (z1 + .55 - p.z) / d.z; if (s < .01 || s > tn) continue; vec2 r = (p + d * s).xy - vec2(.36, S + .015); float l = length(r); m = clamp(.5 - (abs(l - .175) - .016) / w, 0., 1.); m = max(m, clamp(.5 - (abs(r.y + .01) - .018) / w, 0., 1.) * step(l, .17)); f = vec3(.010); }
    else continue;
    if (m > .02) { c = mix(c, f * 1.15, m * (1. - fern)); if (m > .5) tn = s; }
  }
  return c;
}
void kabine(vec3 p){
  float seite = smoothstep(.5, .8, abs(vNo.x)), vorn = smoothstep(.35, .6, abs(vNo.z)) * step(3., p.z), fy = fwidth(p.y), fz = fwidth(p.z), fx = fwidth(p.x); vec2 xy = vec2(abs(p.x), p.y);
  float d = max(max(2.72 - p.z, p.z - 3.98 + max(0., p.y - 1.72) * .26), max(1.72 - p.y, p.y - 2.62)); glas = clamp(.5 - d / max(fwidth(d), 1e-4), 0., 1.) * seite; k = mix(k, schwarz, clamp(.5 - (d - .04) / max(fwidth(d), 1e-4), 0., 1.) * seite);
  k *= 1. - .8 * seite * max(max(strich(p.z - 2.62, .006), strich(p.z - 4.02, .006)) * step(.9, p.y), strich(p.y - 1.15, .005));
  k = mix(k, vec3(.03), 1. - smoothstep(.80, .82, p.y)); k = mix(k, vec3(.02), seite * streifen(p.z, fz, 2.2, 2.55) * streifen(p.y, fy, .8, 1.5) * .6);
  float s = streifen(p.y, fy, 1.72, 2.80) * smoothstep(.25, .45, abs(vNo.z)) * step(3., p.z); k = mix(k, schwarz, s * streifen(xy.x, fx, -1., 1.17)); glas = max(glas, s * streifen(xy.x, fx, -1., 1.10) * streifen(p.y, fy, 1.78, 2.74));
  k = mix(k, vec3(.015) + .03 * reihe(p.y / .075, fy / .075, 0., .4), rund(xy, vec2(0., 1.18), vec2(.72, .24), .06) * vorn);
  float l = rund(xy, vec2(.94, .69), vec2(.15, .085), .04) * vorn; k = mix(k, vec3(.55), l); leucht += l * vInfo.w * vec3(1.2, 1.15, 1.05) * heil(p.x > 0. ? 1. : 2.); leucht += rund(xy, vec2(1.10, .86), vec2(.05, .04), .01) * vorn * blinkt(step(0., p.x)) * ORANGE;
}
void koffer(vec3 p, float z0, float z1, float y0, float y1){
  float seite = smoothstep(.5, .8, abs(vNo.x)), hinten = smoothstep(.5, .8, abs(vNo.z)) * step(p.z, 0.), fy = fwidth(p.y), fz = fwidth(p.z);
  k = mod(vMehr.w, 3.) < .5 ? vFarbe : vec3(.76, .77, .76); float rahmen = max(max(1. - streifen(p.y, fy, y0 + .09, y1 - .07), seite * (1. - streifen(p.z, fz, z0 + .07, z1 - .07))), hinten * (1. - streifen(abs(p.x), fwidth(p.x), -1., 1.17)));
  vec4 s = schrift(mod(vMehr.w, 6.), vec2((laengs + z1 - .5) / (z1 - z0 - 1.), (p.y - y0 - .78) / ((z1 - z0 - 1.) * .125))) * seite; k = mix(k, s.rgb * s.rgb, s.a);
  k = mix(k, vec3(.42, .43, .44), rahmen); glanz = .55; k *= 1. - .8 * hinten * strich(p.x, .008); k = mix(k, vec3(.3), hinten * max(strich(abs(p.x) - .22, .012), strich(abs(p.x) - 1.02, .012)) * .7);
}

void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vWelt), p = vP; deckel(vWelt, n);
  if (!gl_FrontFacing) n = -n;
  vec2 yz = vec2(p.z, p.y), xy = vec2(abs(p.x), p.y);
  float vorn = step(0., p.z), links = step(0., p.x); laengs = p.x > 0. ? -p.z : p.z;
  k = vFarbe; leucht = vec3(0.); glanz = 1.; glas = 0.; chrom = 0.;
  if (vTeil > 19.5 && vTeil < 23.5) {             // Bus, Lastwagen, Müllwagen
    if (length(yz - vec2(vorn > .5 ? uMasse.x : uMasse.y, uMasse.z)) < uMasse.z + .058 && abs(p.x) > .75) discard;
    if (vTeil < 21.5) kabine(p); else if (vTeil < 22.5) koffer(p, -4.20, 1.94, 1.04, 3.60);
    else { float s = smoothstep(.5, .8, abs(vNo.x)); k *= 1. - .35 * s * reihe(p.z / .78, fwidth(p.z) / .78, 0., .10); vec4 q = schrift(9., vec2((laengs + 1.35) / 3.3, (p.y - 1.95) / .41)) * s; k = mix(k, vec3(.8), q.a); }
  } else if (vTeil > 3.5) {                       // Anbauteile, Fahrer
    int t = int(vTeil + .5); glanz = .25;
    if (t == 4) k = vec3(.022); else if (t == 5) { k = vec3(.012, .05, .34); glanz = 1.; float a = fract(uZeit * 1.9 + (p.x > 0. ? 0. : .5)); leucht += vMehr.z * vec3(.12, .50, 3.4) * (step(a, .12) + step(abs(a - .24), .06)); }
    else if (t == 6) { k = vec3(.80, .52, .02); vec4 s = schrift(8., vUV); if (abs(vNo.z) > .5) k = mix(k, vec3(.01), s.a); leucht += k * .25; }
    else if (t == 7) k = vec3(.045, .036, .030); else if (t == 9) { k = vec3(.34); glanz = 1.; chrom = .55; }
    else if (t == 10) { k = vec3(.52, .32, .22); glanz = .05; } else if (t == 11) { float q = fract(vInfo.y * .37 + vFarbe.r * 7.3 + vFarbe.b * 3.1); k = q < .3 ? vec3(.03) : q < .5 ? vec3(.10, .13, .20) : q < .65 ? vec3(.26, .04, .04) : q < .8 ? vec3(.20, .22, .17) : vec3(.45, .43, .38); glanz = .08; }
    else if (t == 12) { k = vec3(.035, .025, .018); glanz = .1; } else if (t == 13) { float q = fract(vInfo.y * .61 + vFarbe.g * 5.7); k = q < .35 ? vec3(.02) : q < .65 ? vec3(.75) : q < .85 ? vFarbe : vec3(.55, .05, .04); glanz = 1.; k = mix(k, vec3(.015), rund(vec2(p.x, p.z), vec2(0., p.z), vec2(.012, 1.), .001) * .0); }
    else if (t == 14) glas = 1.; else if (t == 15) { k = ROT; glanz = .8; leucht += GLUT * (vInfo.x * .95 + vInfo.w * .22) * heil(p.x > 0. ? 4. : 8.); }
    else if (t == 16) { k = vec3(.55, .56, .58); chrom = .4; leucht += vInfo.w * vec3(1.3, 1.25, 1.1) * heil(1.); } else if (t == 17) k = schild(vUV); else if (t == 18 || t == 19) { k = vec3(.55, .20, .02); leucht += blinkt(t == 18 ? 1. : 0.) * ORANGE; }
    else if (t == 24) { k = vec3(.045, .060, .10); glanz = .05; } else if (t == 25) k = mix(vec3(.75), vec3(.55, .02, .02), step(.5, fract((vUV.x * .20 + vUV.y * .85) * 4.)));
  } else if (vTeil > 1.5) { k = vec3(.004); glanz = 0.; }
  else {
    // Radläufe ausschneiden
    vec2 a = yz - vec2(vorn > .5 ? uMasse.x : uMasse.y, uMasse.z);
    float rl = length(a) - (uMasse.z + .058);
    if (rl < 0. && abs(p.x) > .55 && vTeil < .5) discard;
    float seite = smoothstep(.45, .7, abs(vNo.x));
    if (vTeil < .5) {
      if (uOeff.z > 0. && p.z > uOeff.x && p.z < uOeff.y && abs(p.x) < uOeff.z && vNo.y > .5) discard;
      if (uArt == 2) { vec3 b = mix(vec3(.50, .52, .54), vec3(.008, .055, .30), streifen(p.y, fwidth(p.y), .40, .86) * max(seite, step(1.9, abs(p.z)) * .0)); vec4 s = schrift(6., vec2((laengs + .98) / 1.95, (p.y - .50) / .244)) * seite; k = mix(b, vec3(.85), s.a); k = mix(k, vec3(.62, .60, .02), strich(p.y - .875, .014) * seite); }
      if (uArt == 6) { k = mix(vec3(.78), vec3(.66, .035, .02), streifen(p.y, fwidth(p.y), .58, .98) * max(seite, step(2.6, abs(p.z)))); k = mix(k, vec3(.70, .62, .02), strich(p.y - 1.02, .03) * seite); }
      k = mix(k, schwarz, (1. - step(.5, step(uExtra.w, p.y))) * .92);
      glanz = mix(glanz, .25, 1. - step(uExtra.w, p.y));
      k = mix(k, k * .35, strich(rl - .012, .010 + (uExtra.w > .36 ? .035 : 0.)) * step(rl, .05) * seite);
      // Fugen: Türen, Motorhaube, Kofferraum; Türgriffe
      float fug = max(max(strich(p.z - uTeilung.x, .004), strich(p.z - uTeilung.y, .004)), strich(p.z - uTeilung.w - (p.y - .6) * .25 * step(.6, p.y), .004)) * step(uExtra.w + .03, p.y) * seite;
      fug = max(fug, strich(p.y - uExtra.w - .03, .004) * step(uTeilung.w, p.z) * step(p.z, uTeilung.x) * seite);
      fug = max(fug, strich(abs(p.x) - uHaus.z * .93 - .02, .004) * smoothstep(.5, .8, vNo.y) * vorn);
      k *= 1. - .82 * fug;
      float griff = max(rund(yz, vec2(uTeilung.y + .16, uHaus.x - .13), vec2(.075, .012), .01), rund(yz, vec2(uTeilung.w + .20, uHaus.x - .13), vec2(.075, .012), .01) * step(.12, abs(uTeilung.y - uTeilung.w))) * seite;
      k = mix(k, vFarbe * .45 + .02, griff);
      if (uArt < 2 || uArt == 8) k = mix(k, schwarz, strich(p.y - uExtra.w - .17, .018) * step(uTeilung.w, p.z) * step(p.z, uTeilung.x) * seite * .85);     // Schutzleiste
      if (uArt == 7) { float e = rund(yz + vec2((p.y - .6) * .5, 0.), vec2(-.92, .60), vec2(.26, .10), .06) * seite; k = mix(k, vec3(.006), e); glanz = mix(glanz, .1, e); }
      float stirn = smoothstep(.35, .55, abs(vNo.z)), ende = smoothstep(uMasse.w * .5 - .46, uMasse.w * .5 - .40, abs(p.z));
      if (vorn > .5) {
        float g = rund(xy, vec2(0., uExtra.z), vec2(uArt == 7 ? .70 : .50, .062), .03) * stirn, o = uArt == 5 || uArt == 7 ? 0. : rund(xy, vec2(0., uLichtV.y - .01), vec2(uLichtV.x - uLichtV.z - .03, .036), .015);
        k = mix(k, vec3(.006), max(g, o)); glanz = mix(glanz, .2, max(g, o));
        k += (max(g, o)) * .035 * reihe(p.y / .022, fwidth(p.y) / .022, 0., .4);
        float s = rund(xy, uLichtV.xy, uLichtV.zw, .035) * ende, an = heil(links > .5 ? 1. : 2.);   // Scheinwerfer
        vec2 l = (xy - uLichtV.xy) / uLichtV.zw; float kreis = min(length((l - vec2(-.35, 0.)) * vec2(uLichtV.z / uLichtV.w, 1.)), length((l - vec2(.38, 0.)) * vec2(uLichtV.z / uLichtV.w, 1.)));
        k = mix(k, mix(vec3(.62, .64, .66), vec3(.10, .11, .12), smoothstep(.55, .75, kreis) * .85) * mix(.12, 1., an), s); chrom = max(chrom, s * .6 * an);
        leucht += s * an * (vInfo.w * vec3(1.5, 1.45, 1.3) * smoothstep(.8, .3, kreis) + blinkt(links) * ORANGE * smoothstep(.35, .5, l.x));
        k = mix(k, vec3(.55, .56, .58), rund(xy, vec2(0., uLichtV.y + .045), vec2(.05, .03), .03) * stirn);
      } else {
        float s = rund(xy, uLichtH.xy, uLichtH.zw, .03) * ende, an = heil(links > .5 ? 4. : 8.);     // Rückleuchten
        k = mix(k, ROT * mix(.3, 1., an), s); leucht += s * an * GLUT * (vInfo.x * .95 + vInfo.w * .25);
        float w = rund(xy, uLichtH.xy - vec2(uLichtH.z * .45, uLichtH.w * .45), uLichtH.zw * vec2(.35, .22), .015) * s; k = mix(k, vec3(.62), w * .8 * an); leucht += rund(xy, uLichtH.xy + vec2(uLichtH.z * .5, uLichtH.w * .1), uLichtH.zw * vec2(.36, .6), .01) * s * an * blinkt(links) * ORANGE;
        k = mix(k, k * .25, strich(p.y - uExtra.y + .10, .004) * stirn); if (uArt == 5 || uArt == 7) k = mix(k, vec3(.01), stirn * (1. - smoothstep(.44, .46, p.y)));
        if (uArt == 6 || uArt == 8) k *= 1. - .8 * strich(p.x, .006) * stirn;
        if (uArt == 6) k = mix(k, mix(vec3(.70, .60, .02), vec3(.62, .03, .02), step(.5, fract((abs(p.x) + p.y) * 2.6))), stirn * step(.72, p.y) * (1. - s));
      }
      // Kennzeichen aus Fulda
      vec2 q = (vec2(vorn > .5 ? p.x : -p.x, p.y) - vec2(0., vorn > .5 ? uExtra.x : uExtra.y)) / vec2(.52, .112) + .5;
      if (stirn > .3 && q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) { k = schild(q); glanz = .15; }
    } else {
      if (uArt == 2) k = vec3(.50, .52, .54);
      if (uArt == 6 || uArt == 8) {               // Kastenwagen: Aufschrift auf der Seitenwand
        if (uArt == 6) k = vec3(.78); vec2 q = uArt == 6 ? vec2((laengs + .42) / 2.96, (p.y - 1.62) / .37) : vec2((laengs + .42) / 2.88, (p.y - 1.50) / .36); vec4 s = schrift(uArt == 6 ? 7. : mod(vMehr.w, 8.), q) * seite * (uArt == 8 && mod(vMehr.w, 8.) > 5.5 ? 0. : 1.); k = mix(k, s.rgb * s.rgb, s.a);
        k *= 1. - .7 * seite * max(strich(p.z - .50, .005), strich(p.z + 1.05, .004)) * step(1.2, p.y);
      }
      // Fenster: Seite als Vieleck, Front- und Heckscheibe als Trapez
      float d = 1e3; for (int i = 0; i < 4; i++) d = min(d, linie(yz, uSeite[i], uSeite[(i + 1) & 3]));
      float w = max(fwidth(d), 1e-4), fs = clamp(d / w + .5, 0., 1.) * seite, gummiS = clamp((d + .022) / w + .5, 0., 1.) * seite;
      float sB = streifen(p.z, fwidth(p.z), uTeilung.y - .045, uTeilung.y + .045), sC = streifen(p.z + (p.y - uHaus.x) * .12, fwidth(p.z), uTeilung.z - .030, uTeilung.z + .030);
      k = mix(k, schwarz, gummiS); glanz = mix(glanz, .5, gummiS);
      glas = max(glas, fs * (1. - max(sB, sC)));
      float hoehe = (p.y - uHaus.x) / (uHaus.y - uHaus.x), breit = mix(uHaus.z, uHaus.w, clamp(hoehe, 0., 1.)) - .075;
      float flach = smoothstep(.12, .3, abs(vNo.z)) * (1. - seite), rand = vorn > .5 ? .84 : .80;
      if (uArt == 6 || uArt == 8) { rand = .74; if (vorn < .5) { k *= 1. - .8 * flach * strich(p.x, .006); float f = rund(xy, vec2(.42, 1.72), vec2(.28, .30), .06) * flach; k = mix(k, schwarz, f); glas = f * .9; flach = 0.; } }
      float sch = streifen(abs(p.x), fwidth(p.x), -1., breit) * streifen(hoehe, fwidth(hoehe), vorn > .5 ? .03 : .10, rand) * flach;
      float rahmen = streifen(abs(p.x), fwidth(p.x), -1., breit + .03) * streifen(hoehe, fwidth(hoehe), -.2, rand + .05) * flach;
      if (uArt == 7 && vorn < .5) { float r = reihe(p.z / .11, fwidth(p.z) / .11, 0., .55); rahmen = max(rahmen, streifen(abs(p.x), fwidth(p.x), -1., .52) * smoothstep(.5, .7, vNo.y) * step(p.z, -.72)); sch *= 0.; k = mix(k, vec3(.006), rahmen * r); rahmen *= .0; }
      k = mix(k, schwarz, rahmen); glanz = mix(glanz, .5, rahmen);
      glas = max(glas, sch);
    }
  }
  vec3 drin = vec3(.012, .016, .017); if (glas > .01 && vTeil < 1.5) { vec3 d = normalize(vBlick); d = sign(d + 1e-5) * max(abs(d), vec3(1e-3)); drin = drinnen(p, d, smoothstep(.012, .06, fwidth(p.y) + fwidth(p.z) * .5)) * (uArt == 7 ? .30 : .42); }
`;

const ENDE = /* glsl */`
  // Schäden: zerknittertes, zerkratztes Blech, Risse im Glas, Ruß
  if (vMehr.x > .5) {
    vec3 r = vec3(texture(tRauschen, p.yz * 1.7).r, texture(tRauschen, p.xz * 1.9 + .3).r, texture(tRauschen, p.xy * 1.6 + .6).r); float f = min(1.5, vDelle);
    n = normalize(n + (r - .5) * f * 1.9); k = mix(k, vec3(.13, .125, .12), clamp(f * 1.6 - .35, 0., 1.) * smoothstep(.48, .62, r.x) * step(vTeil, 3.) * .85); glanz *= 1. - .5 * min(1., f);
    if (glas > .01 && vZu.z > .01) { float g = texture(tRauschen, p.xy * 2.3 + p.zy * 1.1).r, h = abs(g - .5) + (1. - vZu.z) * .05; float riss = 1. - smoothstep(.004, .022, h); k = mix(k, vec3(.45), riss); glas *= 1. - riss * .85; if (vZu.z > .75) { k = mix(vec3(.010), k, riss); glas *= .25; glanz *= .4; } }
    k = mix(k, vec3(.010, .009, .008) * (1. + r.y), vZu.x * smoothstep(.15, .6, vZu.x + (r.z - .5) * .6)); glanz *= 1. - vZu.x; leucht *= 1. - vZu.x; glas *= 1. - vZu.x * .9;
  }
  vec2 m = vec2(vWelt.x, -vWelt.z), lk = lichtkarte(m);
  float ueber = vWelt.y - vInfo.z, sonne = sonnig(vWelt, uSonne, smoothstep(-.6, .6, ueber - lk.x)), offen = mix(.55, 1., lk.y);
  float nv = max(dot(n, v), 0.), s = max(dot(n, uSonne), 0.) * sonne;
  vec3 r = reflect(-v, n), um = umgebung(r, sonne) * offen;
  float unten = smoothstep(-.05, .55, ueber);                                  // dicht über der Straße kommt weniger Licht an
  vec3 licht = SONNENLICHT * s * .86 + (HIMMELSLICHT * (.55 + .45 * n.y) * 1.15 + vec3(.15, .14, .12) * (.5 - .4 * n.y)) * offen * mix(.35, 1., unten);
  float F = .045 + .955 * pow(1. - nv, 5.);
  vec3 blech = k * licht + um * F * glanz + SONNENLICHT * glanz * sonne * (pow(max(dot(r, uSonne), 0.), 900.) * 5. + pow(max(dot(r, uSonne), 0.), 60.) * .10);
  blech = mix(blech, k * licht * .35 + um * .75, chrom);
  float Fg = .07 + .93 * pow(1. - nv, 4.);
  vec3 scheibe = drin * (.55 + .45 * offen) + um * Fg * 1.1 + SONNENLICHT * sonne * pow(max(dot(r, uSonne), 0.), 1500.) * 6.;
  bild = ausgabe(dunst(mix(blech, scheibe, glas) + leucht, vWelt));
}`;

const FRAGMENT = GRUND + AUTO_FRAGMENT + ENDE;

const FRAGMENT_RAD = /* glsl */`
in vec3 vWelt, vN, vP, vNo; flat in vec3 vFarbe; flat in vec4 vInfo, vMehr, vZu; flat in float vTeil; in vec2 vUV; in float vDelle;
float strich(float d, float b){ float w = max(fwidth(d), 1e-4); return streifen(d, w, -b, b); }
void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vWelt); deckel(vWelt, n); DECKEL *= 3.;       // Das Rad ist im Modell 1 m groß, in echt nur ein Drittel
  float r = length(vP.yz), w = atan(vP.y, vP.z), fr = fwidth(r);
  float felge = streifen(r, fr, -1., .665) * step(0., vP.x), art = vMehr.y, W = w / 6.2831853; vec3 k = vec3(.013); float metall = 0.;
  k *= 1. + step(.93, r) * .8 * reihe(w * 9., max(fwidth(w * 9.), .001), 0., .3) + .5 * strich(r - .80, .006);                                        // Reifen mit Profil
  if (art > 1.5) {                                // Lastwagen und Busse: helle Stahlfelge mit runden Löchern, Nabe mit Schrauben
    float n = 10., a = (fract(W * n + .5) - .5) * 6.2831853 / n * r, loch = clamp(.5 - (length(vec2(a, r - .455)) - .062) / max(fr, .004), 0., 1.), b = (fract(W * n) - .5) * 6.2831853 / n * r, mutter = clamp(.5 - (length(vec2(b, r - .255)) - .024) / max(fr, .004), 0., 1.);
    vec3 f = vec3(.30, .31, .32) * (1. - .35 * strich(r - .60, .012)) * (1. - .45 * strich(r - .33, .010)); f = mix(f, vec3(.006), loch); f = mix(f, vec3(.44), mutter); f = mix(f, vec3(.10, .10, .105), streifen(r, fr, -1., .165)); f = mix(f, vec3(.34), streifen(r, fr, .125, .165)); k = mix(k, f, felge); metall = felge * (1. - loch) * .5;
  } else {                                        // Leichtmetall: fünf Doppelspeichen oder zehn schmale, dahinter Bremsscheibe und Sattel
    float n = art < .5 ? 5. : 10., a = (fract(W * n + .5) - .5) * 6.2831853 / n * r, breit = (art < .5 ? .052 : .030) + .035 * (1. - r), sp = art < .5 ? abs(abs(a) - .062 * smoothstep(.1, .6, r)) : abs(a), sw = max(fwidth(a) < .3 ? fwidth(a) : .01, .004), s = clamp(.5 - (sp - breit * .62) / sw, 0., 1.) * streifen(r, fr, .10, .625);
    float horn = streifen(r, fr, .612, .665), nabe = streifen(r, fr, -1., .165); vec3 tief = mix(vec3(.006), vec3(.13, .125, .12) * (.8 + .2 * sin(r * 260.) * clamp(1. - fr * 90., 0., 1.)), streifen(r, fr, .20, .50)); tief = mix(tief, vec3(.24, .022, .015) * (art > .5 ? 1. : .12), streifen(r, fr, .34, .56) * streifen(abs(vP.z + .45), fwidth(vP.z), -1., .13) * step(abs(vP.y), .30) * 0.);
    vec3 alu = (art < .5 ? vec3(.42, .43, .45) : vec3(.20, .205, .215)) * (1. - .30 * smoothstep(0., breit, sp) * step(r, .60)); float schr = clamp(.5 - (length(vec2((fract(W * 5. + .5) - .5) * 1.2566 * r, r - .115)) - .016) / max(fr, .004), 0., 1.);
    vec3 f = mix(tief, alu, max(s, max(horn, nabe))); f = mix(f, vec3(.05), max(schr, strich(r - .062, .006))); k = mix(k, f, felge); metall = felge * max(s, max(horn, nabe));
  }
  vec2 lk = lichtkarte(vec2(vWelt.x, -vWelt.z));
  float ueber = vWelt.y - vInfo.z, sonne = sonnig(vWelt, uSonne, smoothstep(-.6, .6, ueber - lk.x)), s = max(dot(n, uSonne), 0.) * sonne;
  vec3 c = k * (SONNENLICHT * s + (HIMMELSLICHT * (.6 + .4 * n.y) + .12) * mix(.55, 1., lk.y) * (.45 + .55 * smoothstep(0., .5, ueber)));
  c += metall * himmelsfarbe(reflect(-v, n)) * .14;
  bild = ausgabe(dunst(c, vWelt));
}`;

// Kennzeichen "FD …" für Fulda, acht verschiedene untereinander
function schilder() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 8 * 110;
  const g = c.getContext('2d'); g.textBaseline = 'middle';
  ['FD LK 36', 'FD AB 104', 'FD KS 711', 'FD MR 88', 'FD HZ 527', 'FD EW 19', 'FD TJ 340', 'FD GA 65'].forEach((t, i) => {
    const y = i * 110;
    g.fillStyle = '#111'; g.fillRect(0, y, 512, 110); g.fillStyle = '#f4f4f0'; g.fillRect(5, y + 5, 502, 100);
    g.fillStyle = '#1b3f94'; g.fillRect(5, y + 5, 44, 100); g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.fillText('D', 18, y + 84);
    g.fillStyle = '#111'; g.font = 'bold 82px "Arial Narrow", Arial, sans-serif'; g.fillText(t, 66, y + 60, 430);
  });
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}
// Aufschriften, 16 Zeilen: erfundene Firmen, POLIZEI, Rettungsdienst, Taxi, Ziele der Busse
function aufschriften() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 16 * 128; const g = c.getContext('2d'); g.textBaseline = 'middle'; g.textAlign = 'center';
  [['Rhönkurier', '#c4161c', 'italic 900 118px'], ['Backhaus Steinofen', '#7a4a1e', '700 96px'], ['Fuldataler Getränke', '#0c4da2', '900 92px'], ['Barock Blumen', '#1c7c3a', 'italic 700 108px'], ['Umzüge Flott', '#1b1a17', '900 112px'], ['Elektro Blitz', '#d86a00', 'italic 900 114px'],
    ['POLIZEI', '#ffffff', '900 122px'], ['RETTUNGSDIENST', '#c81414', '900 104px'], ['TAXI', '#111111', '900 126px'], ['Stadtreinigung', '#ffffff', '700 112px'], ['1  ZOB', '#ffffff', '700 104px'], ['3  Aschenberg', '#ffffff', '700 104px'], ['4  Ziehers-Nord', '#ffffff', '700 104px'], ['7  Klinikum', '#ffffff', '700 104px'], ['5  Horas', '#ffffff', '700 104px'], ['', '#ffffff', '700 90px']]
    .forEach(([t, farbe, schrift], i) => { g.fillStyle = farbe; g.globalAlpha = 1; g.font = schrift + ' DINish, "Arial Narrow", Arial, sans-serif'; g.fillText(t, 512, i * 128 + 68, t === 'TAXI' ? 900 : 1000); });
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}

// Liste der Schäden: je Auto eine Zeile. Pixel 0: Ruß, kaputte Lampen, Glasbruch; Pixel 1 bis 8: Beulen (Ort und Tiefe)
export const SCHADEN_PLAETZE = 64;
export const dellenBild = new THREE.DataTexture(new Float32Array(9 * SCHADEN_PLAETZE * 4), 9, SCHADEN_PLAETZE, THREE.RGBAFormat, THREE.FloatType);

let gemeinsamSchild = null, gemeinsamSchrift = null;
export function autoMaterial(typ) {
  const t = TYPEN[typ], V = (a) => new THREE.Vector4(...a), leer = [0, 0, 0, 0], seite = t.seite || [[0, 1], [0, 1], [0, 1], [0, 1]];
  gemeinsamSchild ||= schilder(); gemeinsamSchrift ||= aufschriften(); dellenBild.needsUpdate = true;
  if (t.bus) return material(eckenprogramm('uniform float uGelenk;\n', BUS_VERTEX), GRUND + BUS_FRAGMENT + ENDE, { side: THREE.DoubleSide, uniforms: {
    uMasse: { value: V([t.achseV, t.achseH, t.rad, t.laenge]) }, uKasten: { value: V([-t.laenge / 2, t.laenge / 2, t.art, t.hoehe]) }, uTuer: { value: V(t.tueren) }, uGelenk: { value: t.deichsel || 0 },
    tSchild: { value: gemeinsamSchild }, tSchrift: { value: gemeinsamSchrift }, tDellen: { value: dellenBild }, uLang: { value: t.laenge } } });
  const hoch = { suv: [.55, .84, .56, .42], pickup: [.60, .74, .62, .44], transporter: [.44, .62, .45, .34], kastenwagen: [.50, .64, .56, .42], rettung: [.50, .64, .56, .36], super: [.30, .50, .24, .20], sport: [.34, .56, .33, .25] }[typ] || [.41, .60, .41, .30];
  return material(VERTEX, FRAGMENT, { side: THREE.DoubleSide, uniforms: {
    uMasse: { value: V([t.achseV, t.achseH, t.rad, t.laenge]) }, uLichtV: { value: V(t.lichtV || leer) }, uLichtH: { value: V(t.lichtH || leer) }, uTeilung: { value: V(t.koerper ? [t.tuerV, t.b, t.c, t.tuerH] : leer) },
    uSeite: { value: seite.map((q) => new THREE.Vector2(...q)) }, uHaus: { value: V([Math.min(...seite.map((q) => q[1])), t.hoehe, t.hb || 1, t.ht || 1]) }, tSchild: { value: gemeinsamSchild }, tSchrift: { value: gemeinsamSchrift },
    uExtra: { value: V(hoch) }, uOeff: { value: new THREE.Vector3(...(t.oeffnung || [0, 0, 0])) }, uArt: { value: t.art || 0 }, tDellen: { value: dellenBild }, uLang: { value: t.laenge } } });
}
export const radMaterial = () => material(VERTEX, FRAGMENT_RAD, { uniforms: { tDellen: { value: dellenBild }, uLang: { value: 1 } } });
