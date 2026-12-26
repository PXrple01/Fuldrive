// Gemeinsame Bausteine für alle Grafik-Programme (Shader): Luftbild, Licht, Himmel und Dunst.
import * as THREE from '../bibliothek/three.module.min.js';

export const SONNE = (() => {                     // Sonnenstand beim Luftbildflug, siehe pipeline/licht.py
  const az = THREE.MathUtils.degToRad(125.25), h = THREE.MathUtils.degToRad(42);
  return new THREE.Vector3(Math.sin(az) * Math.cos(h), Math.sin(h), -Math.cos(az) * Math.cos(h));
})();

export const HOEHE0 = 300;                        // Diese Meereshöhe ist in der 3D-Welt die Null

// Ausschnitt der Karte in Metern, gemessen von der Stadtmitte. Muss zu pipeline/gebiet.py passen.
export const KARTE = { links: -3000, unten: -2800, breit: 5600, hoch: 6400, fein: 200, grob: 400 };

export const werte = {                            // Werte, die alle Shader teilen
  tUebersicht: { value: null }, tWeit: { value: null }, tSchatten: { value: null }, tHimmel: { value: null }, tArt: { value: null },
  tKacheln: { value: null }, tKachelnr: { value: null }, tRauschen: { value: null },
  uSonne: { value: SONNE }, uZeit: { value: 0 }, uDunst: { value: 9000 },
};

export const GLSL_GEMEINSAM = /* glsl */`
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2D tUebersicht, tWeit, tSchatten, tHimmel, tArt, tRauschen;
uniform highp sampler2D tKachelnr;
uniform sampler2DArray tKacheln;
uniform vec3 uSonne;
uniform float uZeit, uDunst;

const vec2 ECKE = vec2(${KARTE.links}., ${KARTE.unten}.), GROESSE = vec2(${KARTE.breit}., ${KARTE.hoch}.);
const float FEIN = ${KARTE.fein}., GROB = ${KARTE.grob}.;
const int ZEILE_GROB = ${KARTE.hoch / KARTE.fein};          // in der Nummern-Textur liegen die groben Kacheln hinter den feinen
const vec3 SONNENLICHT = vec3(1.36, 1.26, 1.06);
const vec3 HIMMELSLICHT = vec3(.17, .215, .32);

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

// Ein Bild aus dem Kachelstapel; q = Ort in Kacheln gezählt
vec3 kachel(vec2 q, float platz, vec2 dx, vec2 dy){
  vec2 f = fract(q) * .9765625 + .01171875;      // 1000 von 1024 Pixeln, der Rest ist Überstand
  f.y = 1. - f.y;
  return textureGrad(tKacheln, vec3(f, floor(platz * 255. + .5)), dx, dy).rgb;
}

// Amtliches Luftbild an der Stelle m (Meter östlich/nördlich der Mitte).
// Grundlage ist immer die Übersicht; die schärferen Kacheln (40 cm und 20 cm pro Pixel) werden weich darübergeblendet.
vec3 luftbild(vec2 m){
  vec3 c = texture(tUebersicht, kartenUV(m)).rgb;
  vec2 q = m - ECKE, dx = dFdx(m), dy = dFdy(m);
  dx.y = -dx.y; dy.y = -dy.y;
  if (q.x > 0. && q.y > 0. && q.x < GROESSE.x && q.y < GROESSE.y) {
    vec4 f = texelFetch(tKachelnr, ivec2(q / FEIN), 0);
    if (f.g < 1.) {
      vec4 g = texelFetch(tKachelnr, ivec2(q / GROB) + ivec2(0, ZEILE_GROB), 0);
      if (g.g > 0.) c = mix(c, kachel(q / GROB, g.r, dx * .9765625 / GROB, dy * .9765625 / GROB), g.g);
    }
    if (f.g > 0.) c = mix(c, kachel(q / FEIN, f.r, dx * .9765625 / FEIN, dy * .9765625 / FEIN), f.g);
  }
  return c * c;
}

// Licht-Karten: x = bis zu welcher Höhe über dem Boden liegt Schatten, y = sichtbarer Himmel (0 bis 1)
vec2 lichtkarte(vec2 m){
  vec2 uv = clamp(kartenUV(m), .0005, .9995);
  return vec2(texture(tSchatten, uv).r * 51., texture(tHimmel, uv).r);
}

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
