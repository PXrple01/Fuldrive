// Gemeinsame Bausteine für alle Grafik-Programme (Shader): Bodenkarte, Baustoffe, Licht, Himmel und Dunst.
import * as THREE from '../bibliothek/three.module.min.js';

export const SONNE = (() => {                     // Sonnenstand beim Luftbildflug, siehe pipeline/licht.py
  const az = THREE.MathUtils.degToRad(125.25), h = THREE.MathUtils.degToRad(42);
  return new THREE.Vector3(Math.sin(az) * Math.cos(h), Math.sin(h), -Math.cos(az) * Math.cos(h));
})();

export const HOEHE0 = 300;                        // Diese Meereshöhe ist in der 3D-Welt die Null

// Ausschnitt der Karte in Metern, gemessen von der Stadtmitte. Muss zu pipeline/gebiet.py passen.
export const KARTE = { links: -3000, unten: -2800, breit: 5600, hoch: 6400, fein: 200, grob: 400 };

export const werte = {                            // Werte, die alle Shader teilen
  tBodenkarte: { value: null }, tWeit: { value: null }, tSchatten: { value: null }, tHimmel: { value: null }, tArt: { value: null },
  tKacheln: { value: null }, tKachelnr: { value: null }, tRauschen: { value: null },
  tStoff: { value: null }, tRelief: { value: null }, tBau: { value: null }, tBauRelief: { value: null }, tFarben: { value: null },
  uSonne: { value: SONNE }, uZeit: { value: 0 }, uDunst: { value: 9000 }, uPixel: { value: .001 },                       // uPixel: Größe eines Bildpunkts in 1 m Entfernung
  tSonne1: { value: null }, tSonne2: { value: null }, uSonne1: { value: new THREE.Matrix4() }, uSonne2: { value: new THREE.Matrix4() }, uSonnenbild: { value: new THREE.Vector3(.07, .27, 0) },   // Tiefenbilder aus Sicht der Sonne, siehe sonne.js
};

export const GLSL_GEMEINSAM = /* glsl */`
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2D tBodenkarte, tWeit, tSchatten, tHimmel, tArt, tRauschen;
uniform highp sampler2D tKachelnr;
uniform sampler2DArray tKacheln, tStoff, tRelief, tBau, tBauRelief, tFarben;
uniform vec3 uSonne;
uniform float uZeit, uDunst, uPixel;
// Viele Grafikkarten liefern fwidth() (Unterschied zum Nachbarpunkt) genau an den Kanten der Dreiecke viel zu groß, wenn es in einer
// Verzweigung steht. Dann zeichnet sich das ganze Drahtnetz ab. Darum gilt: nie mehr, als bei dieser Entfernung und Schräge möglich ist.
// deckel() gehört an den Anfang von main(), wenn dort mit Metern gerechnet wird. FUSS: Größe des Bildpunkts auf der Fläche in Metern.
float DECKEL = 1e9, FUSS = .002;
void deckel(vec3 welt, vec3 N){ vec3 v = welt - cameraPosition; float d = max(length(v), .01), c = max(abs(dot(N, v)) / d, .06); FUSS = d * uPixel / sqrt(c); DECKEL = d * uPixel * 2.5 / c; }
#define fwidth(x) min(fwidth(x), DECKEL)
uniform highp sampler2DShadow tSonne1, tSonne2;
uniform mat4 uSonne1, uSonne2;
uniform vec3 uSonnenbild;                          // Meter je Punkt (nah, weit), 1 = Bilder sind da

const vec2 ECKE = vec2(${KARTE.links}., ${KARTE.unten}.), GROESSE = vec2(${KARTE.breit}., ${KARTE.hoch}.);
const float GROB = ${KARTE.grob}.;
const vec3 SONNENLICHT = vec3(1.36, 1.26, 1.06);
const vec3 HIMMELSLICHT = vec3(.235, .275, .355);

float zufall(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 57.31); }

// Himmel: oben kräftig blau, am Horizont hell
vec3 himmelsfarbe(vec3 r){
  float h = max(r.y, 0.);
  vec3 c = mix(vec3(.62, .74, .86), vec3(.13, .30, .62), 1. - exp(-h * 3.4));
  float s = max(dot(r, uSonne), 0.);
  return c + vec3(1., .82, .55) * (.10 * pow(s, 6.) + .22 * pow(s, 60.));
}

// Luftperspektive: weit entfernte Dinge werden blasser, verschwinden aber nicht
vec3 dunst(vec3 c, vec3 welt){
  vec3 v = welt - cameraPosition;
  float d = length(v);
  float f = 1. - exp(-pow(d / uDunst, 1.25));
  vec3 r = v / d; r.y = max(r.y, 0.) * .5 + .02;
  return mix(c, himmelsfarbe(normalize(r)), f * .92);
}

// Farbwerte für den Bildschirm: sehr helle Stellen weich auslaufen lassen
vec4 ausgabe(vec3 c){
  c = mix(c, .72 + .28 * (1. - exp(-(c - .72) / .28)), step(.72, c));
  c = sqrt(clamp(c, 0., 1.));
  return vec4(c + (zufall(gl_FragCoord.xy) - .5) / 255., 1.);
}

vec2 kartenUV(vec2 m){ return vec2(m.x - ECKE.x, ECKE.y + GROESSE.y - m.y) / GROESSE; }

// Gemalte Karte des Bodens (nur für die Ferne) an der Stelle m (Meter östlich/nördlich der Mitte).
// Grundlage ist die Übersicht; die schärferen Kacheln (40 cm pro Pixel) werden weich darübergeblendet.
vec3 bodenkarte(vec2 m){
  vec3 c = texture(tBodenkarte, kartenUV(m)).rgb;
  vec2 q = (m - ECKE) / GROB, dx = dFdx(m) / GROB, dy = dFdy(m) / GROB; dx.y = -dx.y; dy.y = -dy.y;
  if (q.x > 0. && q.y > 0. && q.x < GROESSE.x / GROB && q.y < GROESSE.y / GROB) {
    vec4 g = texelFetch(tKachelnr, ivec2(q), 0);
    if (g.g > 0.) { vec2 f = fract(q); f.y = 1. - f.y; c = mix(c, textureGrad(tKacheln, vec3(f, floor(g.r * 255. + .5)), dx, dy).rgb, g.g); }
  }
  return c * c;
}

// Struktur eines Baustoffs (Putz, Ziegel …) als Vielfaches seines Mittelwerts; der Farbton kommt vom Haus selbst
vec3 baustoff(float lage, vec2 uv){ return texture(tBau, vec3(uv, lage)).rgb / .35; }
vec3 baurelief(float lage, vec2 uv){ return texture(tBauRelief, vec3(uv, lage)).rgb; }

// Licht-Karten: x = bis zu welcher Höhe über dem Boden liegt Schatten, y = sichtbarer Himmel (0 bis 1)
vec2 lichtkarte(vec2 m){
  vec2 uv = clamp(kartenUV(m), .0005, .9995);
  return vec2(texture(tSchatten, uv).r * 51., texture(tHimmel, uv).r);
}

// Scheint an der Stelle w die Sonne (1) oder liegt sie im Schatten (0)? N: Richtung der Fläche, grob: Wert aus der Licht-Karte für die Ferne
float schattenbild(highp sampler2DShadow t, vec3 p, float s){
  return .25 * (textureLod(t, p + vec3(-.75, -.30, 0.) * s, 0.) + textureLod(t, p + vec3(.30, -.75, 0.) * s, 0.) + textureLod(t, p + vec3(.75, .30, 0.) * s, 0.) + textureLod(t, p + vec3(-.30, .75, 0.) * s, 0.));
}
// Milchglasdach des Busbahnhofs (Lage wie in zob.js). glasdach: 1 = darunter; dort ist es hell, aber ohne scharfe Sonne
vec2 zobort(vec3 w){ vec2 d = vec2(w.x - 604.375, -w.z - 104.43); return vec2(dot(d, vec2(-.63486, .77263)), dot(d, vec2(.77263, .63486))); }
float glasdach(vec3 w){
  vec2 o = zobort(w); if (abs(o.x - 53.8) > 60. || abs(o.y) > 9. || w.y > -13.4 || w.y < -20.) return 0.;
  return smoothstep(-2., 2., min(min(o.x, 107.7 - o.x), 6.1 - abs(o.y)));
}
float glassonne(vec3 w){
  float h = (-14.2 - w.y) / uSonne.y; if (h < 0. || h > 11.) return 1.;
  vec2 o = zobort(w + uSonne * h); return 1. - .62 * smoothstep(-.05, .05, min(min(o.x, 107.7 - o.x), 6.1 - abs(o.y)));
}
float sonnig_(vec3 w, vec3 N, float grob){
  if (uSonnenbild.z < .5) return grob;
  float schraeg = .35 + 1.5 * sqrt(max(0., 1. - pow(dot(N, uSonne), 2.)));
  vec3 p = (uSonne2 * vec4(w + (N * schraeg + uSonne * .5) * uSonnenbild.y, 1.)).xyz; vec2 r = abs(p.xy * 2. - 1.); float g = 1. - smoothstep(.84, .98, max(r.x, r.y));
  if (g <= 0.) return grob;
  vec3 q = (uSonne1 * vec4(w + (N * schraeg + uSonne * .5) * uSonnenbild.x, 1.)).xyz; r = abs(q.xy * 2. - 1.); float n = 1. - smoothstep(.86, .98, max(r.x, r.y)), s = 0.;
  if (n < 1.) s = schattenbild(tSonne2, p, 1. / float(textureSize(tSonne2, 0).x));
  if (n > 0.) s = mix(s, schattenbild(tSonne1, q, 1. / float(textureSize(tSonne1, 0).x)), n);
  return mix(grob, s, g);
}
float sonnig(vec3 w, vec3 N, float grob){ return sonnig_(w, N, grob) * glassonne(w); }

// Kantenglättung durch Rechnen: Wie viel vom Streifen a…b (Wiederholung alle 1) liegt im Bildpunkt der Breite w?
float integral(float x, float a, float b){ return floor(x) * (b - a) + clamp(fract(x) - a, 0., b - a); }
float reihe(float x, float w, float a, float b){ w = max(w, 1e-4); return (integral(x + .5 * w, a, b) - integral(x - .5 * w, a, b)) / w; }
float streifen(float x, float w, float a, float b){ w = max(w, 1e-4); return clamp((min(x + .5 * w, b) - max(x - .5 * w, a)) / w, 0., 1.); }
`;

export function material(vertex, fragment, extra = {}) {
  const { uniforms = {}, ...rest } = extra;
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...werte, ...uniforms },
    vertexShader: 'precision highp float;\nprecision highp int;\n' + vertex,
    fragmentShader: GLSL_GEMEINSAM + 'layout(location = 0) out vec4 bild;\n' + fragment,
    ...rest,
  });
}

// Bild als Textur; Zeile 0 ist Norden, die Farben bleiben unverändert
export function textur(bild, { wiederholen = false, schaerfe = 8, mip = true } = {}) {
  const t = new THREE.Texture(bild);
  t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.anisotropy = schaerfe;
  if (wiederholen) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}
