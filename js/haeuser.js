// Alle Häuser. Jedes Fenster, jede Tür und jedes Schaufenster steht mit Ort und Größe in einer Liste (viele davon aus echten Straßenfotos
// gemessen). Die Grafikkarte zeichnet daraus Rahmen, Glas, Vorhänge, Rollläden und die Tiefe der Fensternischen, gestochen scharf aus jeder Nähe.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, HOEHE0 } from './gemeinsam.js';

const JE_ZEILE = 512, FELDER = 6, BR = 2048;      // Aufbau der Wand-Tabelle und der Listen (als Texturen)
export const ART = { FENSTER: 0, TUER: 1, LADEN: 2, TOR: 3, BALKON: 4, KIRCHE: 5, BOGENTOR: 6 };

// Farben von Rahmen, Türen und Rollläden
export const PALETTE = ['f1f1ee', 'e6dfcb', 'c3c6c6', '8b9092', '3a3f44', '3b2a20', '6b4629', 'a87545', '3f5c46', '3d5674', '8c3a30', 'a9c6ae', '24392e', 'd9b64c', '5b2328', 'cdbb98'];

const VERTEX = /* glsl */`
in uint nummer;
uniform highp usampler2D uTab;
flat out uint vNr;
out vec3 vWelt;
out vec2 vUV;
flat out vec3 vNormale;
int mitVorzeichen(uint v){ return int(v) - (v > 32767u ? 65536 : 0); }
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  int n = int(nummer);
  uvec4 a = texelFetch(uTab, ivec2((n % ${JE_ZEILE}) * ${FELDER}, n / ${JE_ZEILE}), 0);
  vec3 o = vec3(mitVorzeichen(a.x), mitVorzeichen(a.z), -mitVorzeichen(a.y));
  float wi = float(a.w) / 65536. * 6.28318531;
  vNormale = vec3(cos(wi), 0., -sin(wi));
  vec3 rechts = vec3(-sin(wi), 0., -cos(wi));
  vec3 q = (position - o) / 64.;
  vUV = vec2(dot(q, rechts), q.y);
  vNr = nummer;
  vWelt = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */`
flat in uint vNr;
in vec3 vWelt;
in vec2 vUV;
flat in vec3 vNormale;
uniform highp usampler2D uTab, uReihe, uTeil;
uniform vec4 uDach[13], uWand[16];
uniform vec3 uPal[16];

uvec4 tab(int k){ int n = int(vNr); return texelFetch(uTab, ivec2((n % ${JE_ZEILE}) * ${FELDER} + k, n / ${JE_ZEILE}), 0); }
vec3 farbe(uint ab, uint c){ vec3 f = vec3(ab & 255u, ab >> 8, c & 255u) / 255.; return f * f; }

float W, HL, HR, HA, UA;                          // Breite, Höhe links/rechts, First
float dachkante(float u){ return u < UA ? mix(HL, HA, clamp(u / max(UA, .01), 0., 1.)) : mix(HA, HR, clamp((u - UA) / max(W - UA, .01), 0., 1.)); }

vec3 bl, so;                                      // Blick und Sonne aus Sicht der Wand: rechts, hoch, in die Wand hinein bzw. heraus
float fu, fv, nah, saat, himmel, weit;            // Bildpunktbreite in Metern
vec3 sonne0, hauch;                               // Licht der Sonne und des Himmels an dieser Stelle

// Was sich in einer Scheibe spiegelt: Himmel, unten die Häuser und Bäume gegenüber
vec3 spiegelbild(vec3 r){
  float a = atan(r.x, r.z), sil = .10 + .16 * texture(tRauschen, vec2(a * .45, .3)).g + .06 * texture(tRauschen, vec2(a * 2.3, .7)).r;
  vec3 h = himmelsfarbe(normalize(vec3(r.x, max(r.y, .03), r.z)));
  return mix(vec3(.115, .11, .10) * (.7 + .6 * texture(tRauschen, vec2(a * 5., r.y * 4.)).r), h, smoothstep(-.012, .012, r.y - sil));
}
vec3 glasfarbe(vec3 hinten, vec3 N){
  float f = .05 + .95 * pow(1. - clamp(bl.z, 0., 1.), 5.);
  vec3 r = reflect(normalize(vWelt - cameraPosition), N);
  return mix(hinten, spiegelbild(r) * (.4 + .6 * himmel), clamp(f * 1.35 + .07, 0., .92));
}

// Zimmer hinter der Scheibe: ein einfacher Kasten, in den man schräg hineinsieht
vec3 zimmer(vec2 q, float b, float h, vec2 z){
  float tief = 2.6 + 1.6 * z.x, t = tief / bl.z; vec2 links = vec2(-.9 - z.y, -.85), rechts = vec2(b + 1.2 + z.x, h + .35);
  vec2 g = vec2((bl.x > 0. ? rechts.x - q.x : links.x - q.x) / (abs(bl.x) < 1e-4 ? 1e-4 : bl.x), (bl.y > 0. ? rechts.y - q.y : links.y - q.y) / (abs(bl.y) < 1e-4 ? 1e-4 : bl.y));
  float s = min(t, min(g.x, g.y)), d = s * bl.z; vec3 wand = mix(vec3(.52, .49, .43), vec3(.42, .45, .47), z.y);
  float hell = .13 * exp(-d * .75) + .022;
  vec3 c = s == t ? wand : g.y < g.x ? (bl.y > 0. ? vec3(.62) : vec3(.20, .135, .085)) : wand * .8;
  vec2 p = q + bl.xy * s;
  if (s == t) c = mix(c, vec3(.10, .07, .045), step(p.y, .55 + z.x * .6) * step(abs(p.x - b * z.y), .8 + z.x));       // ein Schrank oder Sofa
  return c * hell * (.5 + himmel);
}

// Fenster: Rahmen, Flügel, Sprossen, Glas, Vorhang, Rollladen. q = Stelle in der Öffnung, hell = scheint die Sonne darauf?
vec3 fenster(vec2 q, float b, float h, int teil, float zu, vec3 rahmen, vec3 rollo, vec2 z, float hell, vec3 N, float fern){
  vec3 licht = sonne0 * hell + hauch;
  if (fern > .98) return mix(glasfarbe(vec3(.03, .034, .038), N) * .8 + rahmen * licht * .2, rollo * licht, zu);
  float fl = teil == 0 || teil == 6 || teil == 9 ? 1. : teil == 2 || teil == 7 ? 3. : teil == 8 ? 4. : 2.;                // Zahl der Flügel
  float r = teil == 6 ? .05 : min(.075, b * .1), ob = teil == 3 || teil == 5 ? h * .68 : teil == 9 ? h * .20 : -1.;             // Höhe des Oberlichts
  float x = q.x / b * fl, fx = fu / b * fl, rx = r / b * fl;
  float gx = reihe(x, fx, rx, 1. - rx) * step(0., q.x) * step(q.x, b), gy = ob > 0. ? streifen(q.y, fv, r, ob - .045) + streifen(q.y, fv, ob + .045, h - r) : streifen(q.y, fv, r, h - r);
  float glas = gx * gy;
  if (teil == 4 || teil == 5) {                   // Sprossen
    float zy = max(2., floor(h / .42)); glas *= 1. - reihe(q.y / h * zy + .5, fv / h * zy, .5 - .014 * zy / h, .5 + .014 * zy / h) * .92; if (b / fl > .62) glas *= 1. - reihe(x * 2. + .5, fx * 2., .5 - .013 * fl * 2. / b, .5 + .013 * fl * 2. / b) * .92;
  }
  // Rahmen: innen am Glas eine dunkle Fuge, Kanten fangen Licht
  float fuge = (1. - glas) * nah * (reihe(x, fx, rx * .9, 1. - rx * .9) * .5 + reihe(x + .5, fx, .5 - rx * .08, .5 + rx * .08) * step(1.5, fl)) * .45;
  vec3 k = rahmen * licht * (1. - fuge);
  if (glas > 0.) {
    vec3 innen = zimmer(q, b, h, z);
    vec2 v = q + bl.xy / bl.z * .10; float falten = .80 + .2 * sin(v.x * (38. + 14. * z.x) + 3. * sin(v.x * 7. + z.y * 9.)), a = 0.; vec3 stoff = vec3(.60, .585, .55);
    float w = z.x;
    if (w < .30) a = .82;                                                          // Gardine über die ganze Höhe
    else if (w < .46) a = .85 * step(v.y, h * .5);                                 // Scheibengardine
    else if (w < .66) { a = .92 * (1. - smoothstep(.16, .22, min(v.x, b - v.x) / b + .03 * sin(v.y * 2.))); stoff = mix(stoff, vec3(.45, .36, .28), step(.6, z.y)); }        // Vorhänge an den Seiten
    else if (w < .72) { a = .9; falten = .72 + .28 * reihe(v.y / .05, fv / .05, .2, 1.); }                    // Jalousie
    innen = mix(innen, stoff * falten * (hauch * .55 + sonne0 * hell * .5), a * step(0., v.x) * step(v.x, b));
    if (z.y > .72 && w >= .46) { float d = length((v - vec2(b * (.3 + .4 * z.x), .16)) * vec2(1., .8)) - .13 - .05 * sin(v.x * 40.) * sin(v.y * 33.); innen = mix(innen, vec3(.05, .10, .03) * (hauch + sonne0 * hell) * 1.4, clamp(.5 - d / max(fu, .01), 0., 1.) * nah); }     // Pflanze
    k = mix(k, glasfarbe(innen, N), clamp(glas, 0., 1.));
  }
  if (zu > 0.) {                                  // Rollladen von oben
    float u = h * (1. - zu), z0 = streifen(q.y, fv, u, h + .1); vec3 p = rollo * (1. - .30 * reihe(q.y / .055, fv / .055, .0, .22)) * (1. - .35 * streifen(q.y, fv, u, u + .025));
    k = mix(k * (1. - .3 * streifen(q.y, fv, u - .07, u) ), p * licht, z0);
  }
  return mix(k, mix(glasfarbe(vec3(.03, .034, .038), N) * .8 + rahmen * licht * .2, rollo * licht, zu), fern);
}

vec3 haustuer(vec2 q, float b, float h, int teil, vec3 f, vec2 z, float hell, vec3 N){
  vec3 licht = sonne0 * hell + hauch; float oben = h > 2.45 ? h - max(.35, h - 2.15) : h;                    // Oberlicht über hohen Türen
  float b2 = b > 1.45 ? b * .5 : b, x = mod(q.x, b2), rahmen = 1. - streifen(q.x, fu, .06, b - .06) * streifen(q.y, fv, .0, h - .06);
  float glas = 0.; vec3 k = f;
  if (teil == 1) glas = streifen(x, fu, b2 * .60, b2 * .78) * streifen(q.y, fv, .35, oben - .3);                      // schmaler Glasstreifen
  else if (teil == 2) glas = streifen(x, fu, .13, b2 - .13) * streifen(q.y, fv, .22, oben - .14) * (1. - streifen(q.y, fv, .95, 1.05) * .9);       // Glastür
  else if (teil == 3) { float fy = q.y / oben * 3.; k *= 1. - .35 * nah * (1. - reihe(x / b2 * 2., fu / b2 * 2., .16, .84) * reihe(fy, fv / oben * 3., .10, .90)); glas = streifen(x, fu, b2 * .22, b2 * .78) * streifen(q.y, fv, oben * .70, oben - .16) * step(.4, z.x); }    // Füllungstür
  else { k *= 1. - .22 * nah * reihe(x / .12, fu / .12, 0., .06); glas = streifen(x, fu, b2 * .3, b2 * .7) * streifen(q.y, fv, oben - .62, oben - .22); }
  if (oben < h) { glas = max(glas, streifen(q.x, fu, .09, b - .09) * streifen(q.y, fv, oben + .05, h - .09)); k *= 1. - .3 * streifen(q.y, fv, oben - .03, oben + .02); }
  if (b2 < b) k *= 1. - .5 * streifen(q.x, fu, b2 - .008, b2 + .008);
  k *= 1. - .25 * rahmen; k *= licht * (.9 + .2 * smoothstep(0., 2., q.y));
  k = mix(k, glasfarbe(zimmer(q, b, h, z) * .7 + vec3(.012), N), glas);
  float g = streifen(x, fu, b2 - .13, b2 - .095) * streifen(q.y, fv, .95, teil == 2 ? 1.45 : 1.12); return mix(k, vec3(.55) * licht, g * nah);
}

// Rückwand eines Ladens. p: Stelle auf der Wand, a: Art des Ladens (0 bis 1), fein: Breite eines Bildpunkts dort hinten
vec3 ladenwand(vec2 p, float a, vec2 z, float fein){
  vec3 wand = mix(vec3(.50, .47, .42), vec3(.44, .46, .47), z.y), ton = .42 + .30 * cos(6.2832 * (a * 5.3 + vec3(0., .33, .67))); float nahe = 1. - smoothstep(.02, .07, fein);
  if (a < .42) {                                  // Regale: immer mehrere gleiche Waren nebeneinander
    float g = p.y / .40, reg = floor(p.x / 1.2), u = zufall(vec2(reg * 3. + floor(p.x / .4), floor(g)) + floor(a * 90.)), w = zufall(vec2(floor(p.x / .085), floor(g) + reg)), hoch = .50 + .34 * u;
    vec3 ware = mix(ton, .40 + .34 * cos(6.2832 * (u * 2. + vec3(.1, .4, .6))), .5) * mix(1., .75 + .5 * w, nahe), c = mix(wand * .45, ware, smoothstep(hoch + .08, hoch, fract(g)));
    c = mix(c, vec3(.62, .58, .52), max(reihe(g, fein / .4, .90, 1.), reihe(p.x / 1.2, fein / 1.2, .97, 1.))); return mix(wand, c, step(p.y, 2.05));
  }
  if (a < .66) {                                  // Kleidung auf Stangen
    float g = floor(p.x / .55), lang = .78 + .25 * zufall(vec2(g, a * 40.)), da = step(.16, zufall(vec2(floor(p.x / 1.6), 7. + a * 30.)));
    vec3 stoff = mix(vec3(.10, .11, .14), mix(vec3(.62, .58, .52), ton, .5), zufall(vec2(g, 2. + a * 50.))) * mix(1., .6 + .8 * zufall(vec2(floor(p.x / .07), 3.)), nahe);
    return mix(mix(wand, stoff, streifen(p.y, fein, 1.56 - lang, 1.55) * da), vec3(.25), streifen(p.y, fein, 1.56, 1.60) * da);
  }
  if (a < .84) {                                  // Café: dunkles Holz, darüber warme Wand mit Bildern
    vec3 c = mix(mix(vec3(.20, .13, .08), vec3(.26, .20, .15), z.x) * (.8 + .2 * reihe(p.x / .3, fein / .3, .03, 1.)), vec3(.45, .37, .26), step(1.25, p.y));
    return mix(c, ton * .6, step(.35, zufall(vec2(floor(p.x / 1.1), 4.))) * reihe(p.x / 1.1, fein / 1.1, .2, .75) * streifen(p.y, fein, 1.5, 2.1));
  }
  return mix(vec3(.60, .59, .56) * (p.y < .9 ? .8 : 1.), ton, step(.55, zufall(vec2(floor(p.x / 1.5), 9.))) * reihe(p.x / 1.5, fein / 1.5, .2, .7) * streifen(p.y, fein, 1.1, 2.1));        // Büro oder Praxis mit Plakaten
}

vec3 schaufenster(vec2 q, float b, float h, int teil, vec3 f, vec2 z, float hell, vec3 N, float art){
  vec3 licht = sonne0 * hell + hauch; float n = max(1., floor(b / 1.75 + .5)), x = q.x / b * n, fx = fu / b * n, r = .035 * n / b, unten = teil == 1 ? .04 : .12;
  float glas = reihe(x, fx, r, 1. - r) * streifen(q.y, fv, unten, h - .05); if (h > 2.6) glas *= 1. - streifen(q.y, fv, h - .75, h - .69);
  // Innenraum: Rückwand, Boden und Decke mit Lampen
  bool cafe = art >= .66 && art < .84; float t = (4.2 + 2.4 * z.x) / bl.z; vec2 g = vec2(1e3, ((bl.y > 0. ? h + .15 : -.05) - q.y) / (abs(bl.y) < 1e-4 ? 1e-4 : bl.y)); float s = min(t, g.y), d = s * bl.z, fein = fu * 2.6; vec2 p = q + bl.xy * s; vec3 c;
  if (s < t) c = bl.y > 0. ? (cafe ? vec3(.20, .17, .14) : vec3(.36, .35, .33) + vec3(1.7, 1.6, 1.35) * reihe(p.x / 1.8, fein / 1.8, .42, .58) * reihe(d / 1.9, fv * 4., .30, .70)) : mix(vec3(.17, .12, .08), vec3(.27, .26, .25), step(.5, z.x)) * (.75 + .25 * reihe(p.x / .6, fein / .6, .02, 1.));
  else c = ladenwand(p, art, z, fein);
  // Einrichtung in der Mitte des Raums
  float t1 = 2.3 / bl.z; if (t1 < s) {
    vec2 a = q + bl.xy * t1; float u = zufall(vec2(floor(a.x / 1.6), 5.) + floor(art * 70.)), m = fract(a.x / 1.6) * 1.6 - .8, da = 0.; vec3 k = vec3(.2);
    if (cafe) { da = max(streifen(a.y, fv * 2., .70, .75) * step(abs(m), .42), step(abs(m), .03) * step(a.y, .72)); da = max(da, step(.3, u) * step(abs(abs(m) - .58), .17) * step(a.y, .90) * step(.42, a.y)); k = vec3(.16, .10, .06); }        // Tische und Stühle
    else if (art < .42) { da = step(.4, u) * step(abs(m), .5) * step(a.y, 1.15); vec3 ding = mix(vec3(.55, .53, .49), .42 + .30 * cos(6.28 * (zufall(vec2(floor(a.x / .19), floor(a.y / .36))) * 3. + vec3(0., .3, .6))), .55); k = mix(vec3(.50, .42, .33), ding, reihe(a.y / .36, fv * 2. / .36, .14, .80) * reihe(a.x / .19, fu * 2. / .19, .06, .94)); }        // Tische mit Ware
    else if (art < .66) { da = step(.35, u) * step(abs(m), .55) * streifen(a.y, fv * 2., .45, 1.25); k = mix(vec3(.12), vec3(.5, .47, .42), fract(u * 7.)) * (.7 + .6 * zufall(vec2(floor(a.x / .07), 8.))); }
    c = mix(c, k, da);
  }
  c *= (.16 + .26 * exp(-d * .30)) * (cafe ? vec3(1.12, .95, .70) : mix(vec3(1.05, 1., .90), vec3(1.), z.y));
  if (cafe) { vec2 a = q + bl.xy * (1.8 / bl.z); a.x = fract(a.x / 1.35) * 1.35 - .675; float l = length((a - vec2(0., 2.05)) * vec2(1., 1.3)); c += vec3(1.5, .85, .35) * (clamp((.13 - l) / max(fu, .01) + .5, 0., 1.) + .10 * exp(-l * 5.)); c *= 1. - .8 * step(abs(a.x), .008) * step(2.1, a.y); }        // Hängelampen
  // Auslage gleich hinter der Scheibe
  vec2 a = q + bl.xy * (.65 / bl.z); float u = zufall(vec2(floor(a.x / 1.15), 3.) + floor(art * 30. + z.y * 9.)), m = fract(a.x / 1.15) * 1.15 - .575; vec3 raum = hauch * .8 + sonne0 * hell * .45 + .05;
  if (art < .42) { float hoch = .22 + .50 * fract(u * 5.), w = .16 + .26 * fract(u * 11.); float fach = floor((m + .6) / .15), wo = zufall(vec2(fach, u * 77.)), ho = hoch + .08 + .20 * wo; vec3 ding = mix(vec3(.66, .64, .59), .44 + .32 * cos(6.28 * (wo * 4. + vec3(0., .33, .67))), .55); c = mix(c, vec3(.66, .64, .60) * raum * (.75 + .25 * step(hoch - .03, a.y)), step(.35, u) * step(abs(m), w + .06) * step(a.y, hoch)); c = mix(c, ding * raum, step(.35, u) * step(abs(m), w) * step(hoch, a.y) * step(a.y, ho) * reihe((m + .6) / .15, fu / .15, .10, .88)); }
  else if (art < .66 && u > .42) {                // Schaufensterpuppe
    float bein = step(abs(abs(m) - .075), .055) * streifen(a.y, fv, .10, .86), rumpf = clamp((1. - length(vec2(m / (.19 - .05 * smoothstep(1., 1.25, a.y)), (a.y - 1.16) / .36))) * .2 / max(fu, .004), 0., 1.), kopf = clamp((.095 - length((vec2(m, a.y - 1.62)) * vec2(1.15, .9))) / max(fu, .004) + .5, 0., 1.);
    c = mix(c, mix(vec3(.10, .12, .18), vec3(.42, .36, .28), fract(u * 17.)) * raum, bein); c = mix(c, (.34 + .30 * cos(6.28 * (u * 9. + vec3(0., .33, .67)))) * raum, rumpf); c = mix(c, vec3(.72, .64, .56) * raum, max(kopf, step(abs(m), .035) * streifen(a.y, fv, 1.45, 1.56))); c = mix(c, vec3(.5) * raum, step(abs(m), .3) * step(a.y, .10));
  }
  vec3 k = f * licht, v = reflect(normalize(vWelt - cameraPosition), N), i = mix(glasfarbe(c, N), spiegelbild(v) * (.4 + .6 * himmel), .10);
  // einzelne Plakate auf der Scheibe
  float nr = floor(x), w = zufall(vec2(nr + 2., art * 51. + z.y * 13.)); if (w < .20) { vec2 e = vec2((fract(x) - .5) * b / n, q.y - 1.45); float da = streifen(e.x, fu, -.30, .30) * streifen(e.y, fv, -.42, .42); vec3 bunt = .52 + .34 * cos(6.28 * (w * 19. + vec3(0., .33, .67))); bunt = mix(bunt, vec3(.86, .85, .82), step(e.y, -.08) * .9); bunt = mix(bunt, vec3(.25), nah * step(e.y, -.14) * reihe(e.y / .075, fv / .075, .3, .6) * step(abs(e.x), .22) * .7); i = mix(i, bunt * licht * .72, da * .92); }
  return mix(k, i, clamp(glas, 0., 1.));
}

vec3 garagentor(vec2 q, float b, float h, int teil, vec3 f, float hell){
  vec3 licht = sonne0 * hell + hauch; float m;
  if (teil == 1) m = 1. - .28 * nah * reihe(q.x / .11, fu / .11, 0., .09);                                       // Schwingtor mit senkrechten Brettern
  else { m = 1. - .45 * nah * reihe(q.y / .5, fv / .5, 0., .025); if (teil == 0) m *= 1. - .16 * nah * reihe(q.y / .125, fv / .125, 0., .12); }
  m *= 1. - .3 * (1. - streifen(q.x, fu, .05, b - .05) * streifen(q.y, fv, -1., h - .05)); vec3 k = f * m * licht;
  return mix(k, vec3(.12) * licht, streifen(q.x, fu, b * .5 - .07, b * .5 + .07) * streifen(q.y, fv, .92, .96) * nah);
}

void main(){
  if (!gl_FrontFacing) { bild = ausgabe(dunst(vec3(.045, .042, .038), vWelt)); return; }       // Innenseite: schließt haarfeine Ritzen zwischen den Wänden
  vec2 m = vec2(vWelt.x, -vWelt.z);
  vec3 dx = dFdx(vWelt), dy = dFdy(vWelt);
  vec2 ux = dFdx(vUV), uy = dFdy(vUV);
  vec3 geo = normalize(cross(dx, dy));
  weit = distance(vWelt, cameraPosition);
  vec3 blick = (vWelt - cameraPosition) / weit;
  uvec4 b = tab(1), c = tab(2), d = tab(3);
  uint typ = c.y & 255u;

  if (typ == 15u) {                               // ---------- Dach: Ziegel, Schiefer, Blech, Kies … mit der echten Dachfarbe
    saat = float(d.w >> 8);
    vec3 wand = farbe(d.z, d.w);
    vec4 fleck = texture(tRauschen, vUV * .021 + saat * .31);
    uint sorte = c.y >> 8;
    vec4 st = uDach[sorte];                       // Lage im Bilderstapel (negativ: Bodenstoff), Größe, Relief, Glanz
    float neigung = float(b.x) / 65535. * 1.5707963, si = sin(neigung), co = cos(neigung);
    vec3 auf = vNormale * co + vec3(0., si, 0.), quer = vec3(-vNormale.z, 0., vNormale.x), n0 = vec3(0., co, 0.) - vNormale * si;
    float hang = si > .1 ? vUV.y / si : dot(vWelt, vNormale), laengs = dot(vWelt, quer);
    vec2 uv = vec2(laengs, hang) / st.y, gx = vec2(dot(dx, quer), si > .1 ? ux.y / si : dot(dx, vNormale)) / st.y, gy = vec2(dot(dy, quer), si > .1 ? uy.y / si : dot(dy, vNormale)) / st.y;
    vec3 t, r;
    if (st.x < 0.) { t = textureGrad(tStoff, vec3(uv, -st.x - 1.), gx, gy).rgb / .35; r = textureGrad(tRelief, vec3(uv, -st.x - 1.), gx, gy).rgb; }
    else { t = textureGrad(tBau, vec3(uv, st.x), gx, gy).rgb / .35; r = textureGrad(tBauRelief, vec3(uv, st.x), gx, gy).rgb; }
    if (sorte == 0u) { t = vec3(1.); r = vec3(.5, .5, 1.); }
    vec3 k = wand * mix(vec3(1.), t, .92) * (1. + (fleck.a - .5) * .3 + (texture(tRauschen, vec2(laengs, hang) * .11 + saat).g - .5) * .2);
    vec2 rn = (r.xy * 2. - 1.) * st.z * smoothstep(140., 25., weit);
    vec3 n = normalize(n0 + quer * rn.x + auf * rn.y);
    float hoch = float(b.y) * .01 + vUV.y;        // Höhe über dem Gelände
    vec2 lk = lichtkarte(m);
    float s = max(dot(n, uSonne), 0.); if (s > 0.) s *= sonnig(vWelt, n0, smoothstep(-1.7, -.5, hoch - lk.x)); float ao = mix(1., r.z, .7 * smoothstep(140., 30., weit));
    vec3 hv = normalize(uSonne - blick);
    vec3 l = SONNENLICHT * s + (HIMMELSLICHT * (.75 + .5 * n.y) + vec3(.06, .055, .045) * (1. - n.y)) * ao;
    k = k * l + (SONNENLICHT * s * pow(max(dot(n, hv), 0.), 30.) * .8 + himmelsfarbe(reflect(blick, n)) * (.04 + .96 * pow(1. - max(dot(-blick, n), 0.), 5.)) * .4) * st.w;
    bild = ausgabe(dunst(k, vWelt));
    return;
  }

  vec3 N = typ == 14u ? geo : vNormale;
  vec2 lk = lichtkarte(m + vec2(N.x, -N.z) * 1.6);

  if (typ == 14u) {                               // ---------- Dachrinne und Dachkasten
    vec3 wand = farbe(d.z, d.w);
    float s = max(dot(N, uSonne), 0.) * sonnig(vWelt, N, 1.);
    vec3 l = SONNENLICHT * s + HIMMELSLICHT * (.6 + .6 * max(N.y, 0.)) + vec3(.13, .12, .10) * (1. - .5 * abs(N.y)) * (N.y < -.5 ? 1.6 : 1.);
    if ((c.y >> 8) > 0u) l = (vec3(.115, .112, .10) + .035 * N.y) * (1. + .25 * (texture(tRauschen, vUV * .37).r - .5));       // im Torbogen ist es dunkel
    bild = ausgabe(dunst(wand * l, vWelt));
    return;
  }

  // ---------- Wand
  uvec4 e = tab(4), g = tab(5);
  W = float(b.x) * .01; HL = float(b.y) * .01; HR = float(b.z) * .01; HA = float(b.w) * .01; UA = float(c.x) * .01;
  uint fl = c.y >> 8, stoff = c.z & 255u;
  float sockel = float(c.z >> 8) * .02, gb = float(c.w >> 8) * .01, anteil = float(d.y >> 8) / 255.; saat = float(c.w & 255u);
  vec3 wand = farbe(d.x, d.y), sockelfarbe = farbe(d.z, d.w), gew = farbe(e.x, e.y), lad = vec3(e.y >> 8, e.z & 255u, e.z >> 8) / 255.; lad *= lad;
  float egh = float(d.w >> 8) * .1;
  if (e.w > 0u && vUV.y < egh) { wand = vec3(e.w >> 11, (e.w >> 5) & 63u, e.w & 31u) / vec3(31., 63., 31.); wand *= wand; stoff = g.w >> 8; }                     // Erdgeschoss aus anderem Stoff
  float u = vUV.x, v = vUV.y; fu = max((abs(ux.x) + abs(uy.x)) * .85, 5e-4); fv = max((abs(ux.y) + abs(uy.y)) * .85, 5e-4);
  nah = smoothstep(.07, .02, max(fu, fv));        // 1 = so nah, dass man Kleinteile sieht
  float oben = dachkante(u), traufe = min(HL, HR); if (HA - traufe < 1.2) traufe = HA;
  vec3 R = vec3(N.z, 0., -N.x);
  bl = vec3(dot(blick, R), blick.y, max(-dot(blick, N), .04)); so = vec3(dot(uSonne, R), uSonne.y, dot(uSonne, N));

  // Licht: Sonne mit Schattenwurf aus der Licht-Karte und scharfer Schattenkante unter dem Dachüberstand
  himmel = mix(lk.y, 1., clamp(v / 16., 0., 1.));
  float s0 = smoothstep(-.7, .7, v - lk.x), rand = 1. - .40 * exp(-max(oben - v, 0.) * 2.4), fuss = .74 + .26 * smoothstep(0., 1.4, v);
  if ((fl & 2u) > 0u && so.z > .02) { float w = (HA - traufe > .5 ? .2 : .42) / so.z, kante = dachkante(clamp(u + so.x * w, 0., W)) - so.y * w; s0 *= 1. - smoothstep(-.02 - fv, .02 + fv, v - kante); }
  s0 = so.z > 0. ? so.z * sonnig(vWelt, N, s0) : 0.;
  sonne0 = SONNENLICHT * s0;
  hauch = (HIMMELSLICHT * (.35 + .65 * himmel) * .95 + vec3(.165, .150, .125) * (.35 + .65 * himmel)) * rand * fuss;

  // Oberfläche der Wand: Putz, Klinker, Stein, Holz …
  vec4 st = uWand[stoff]; vec2 uv = vec2(u + saat * .37, v) / st.y, gx = ux / st.y, gy = uy / st.y;
  vec3 t = textureGrad(tBau, vec3(uv, st.x), gx, gy).rgb / .35, r = textureGrad(tBauRelief, vec3(uv, st.x), gx, gy).rgb;
  vec4 fleck = texture(tRauschen, vec2(u, v) * .021 + saat * .31), lauf = textureLod(tRauschen, vec2(u * .16 + saat * .17, v * .012 + saat * .29), 1.5);
  float glatt = stoff < 2u || stoff > 10u ? 1. : 0.;             // Putz und Platten
  vec3 k = wand * mix(vec3(1.), t, glatt > 0. ? .55 : .95) * (1. + (fleck.g - .5) * .13), licht = sonne0 + hauch; float relief = st.z * smoothstep(70., 12., weit);
  if (glatt > 0.) k *= 1. - .10 * smoothstep(.55, .9, lauf.r) * smoothstep(2.8, 0., oben - v) - .10 * smoothstep(1.1, .0, v - sockel) * (.4 + lauf.g);           // Regenfahnen und Spritzwasser
  float dunkel = 1.;
  float glaswand = 0.;
  if (stoff == 11u) k *= 1. - .42 * nah * max(reihe(u / 1.25, fu / 1.25, 0., .010), reihe((v - sockel) / .92, fv / .92, 0., .013));       // Fassadenplatten mit Fugen
  else if (stoff == 12u) {                        // Glasfassade: Scheiben zwischen schmalen Metallprofilen, je Stockwerk ein dunkles Brüstungsfeld
    glaswand = reihe(u / 1.3, fu / 1.3, .025, .975) * reihe((v - sockel) / 3.4, fv / 3.4, .012, .988) * (1. - .9 * streifen(fract((v - sockel) / 3.4) * 3.4, fv, .94, .99)) * step(sockel, v) * step(v, oben - .25);
    k = mix(k, vec3(.17, .18, .19), .75);
  }
  // Sockel
  if (sockel > .02) { float q = streifen(v, fv, -9., sockel); vec3 z = sockelfarbe * mix(vec3(1.), textureGrad(tBau, vec3(vec2(u, v) / 2., uWand[1].x), ux / 2., uy / 2.).rgb / .35, .6); k = mix(k, z, q); dunkel *= 1. - .28 * nah * streifen(v, fv, sockel - .012, sockel + .004); if (q > .5) relief *= .6; }
  // Ecksteine und Gesimse
  if ((fl & 4u) > 0u) {
    float lang = mix(.5, mix(.62, .38, step(.5, fract(v / .72))), nah), q = (streifen(u, fu, 0., lang) + streifen(W - u, fu, 0., lang)) * step(v, traufe) * step(sockel, v);
    k = mix(k, gew * mix(vec3(1.), t, .5) * (1. - .4 * nah * reihe(v / .36, fv / .36, 0., .045)), q);
  }
  if ((fl & 8u) > 0u) {                           // Traufgesims
    float q = streifen(v, fv, traufe - .36, traufe) * step(HA - .4, traufe + 5.); k = mix(k, gew * (.86 + .2 * streifen(v, fv, traufe - .16, traufe)), q); dunkel *= 1. - .42 * smoothstep(.16, 0., traufe - .36 - v) * step(v, traufe - .36) * (.4 + .6 * step(.01, s0));
  }
  if ((fl & 16u) > 0u) { float q = streifen(v, fv, egh - .1, egh + .12); k = mix(k, gew * 1.05, q); dunkel *= 1. - .35 * smoothstep(.12, 0., egh - .1 - v) * step(v, egh - .1); }          // Stockwerksgesims

  if (glaswand > 0.) { bool dicht = fract((v - sockel) / 3.4) < .28; vec3 q = glasfarbe(dicht ? wand * .25 * licht : zimmer(vec2(mod(u, 1.3), fract((v - sockel) / 3.4) * 3.4), 1.3, 3.4, vec2(zufall(floor(vec2(u / 5.2, v / 3.4))), .3)), N); k = mix(k, q / max(licht, vec3(.02)), glaswand); relief *= 1. - glaswand; }

  // ---------- Das nächste Fenster, die nächste Tür suchen
  int start = int(g.x | g.y << 16), zeilen = int(g.z & 255u); float best = 9., nr = 0.; uvec4 E = uvec4(0u); vec4 kasten = vec4(0.);
  for (int i = 0; i < zeilen; i++) {
    int q = start + i; uvec2 z = texelFetch(uReihe, ivec2(q % ${BR}, q / ${BR}), 0).rg; float y0 = float(z.x & 65535u) * .01, y1 = float(z.x >> 16) * .01;
    if (v < y0 - .4) break; if (v > y1 + .35) continue;
    int s = int(z.y & 0xffffffu), lo = 0, hi = int(z.y >> 24) - 1;
    for (int r = 0; r < 8 && lo < hi; r++) { int mi = (lo + hi + 1) >> 1, w = s + mi; if (float(texelFetch(uTeil, ivec2(w % ${BR}, w / ${BR}), 0).z & 65535u) * .01 <= u) lo = mi; else hi = mi - 1; }
    s += lo; uvec4 a = texelFetch(uTeil, ivec2(s % ${BR}, s / ${BR}), 0); vec4 ka = vec4(a.x & 65535u, a.y & 65535u, a.x >> 16, a.y >> 16) * .01 + vec4(0., y0, 0., y0);
    float ab = max(max(ka.x - u, u - ka.z), max(ka.y - v, v - ka.w)); if (ab < best) { best = ab; E = a; kasten = ka; nr = float(i * 64 + lo); }
  }
  if ((fl & 32u) > 0u && v > max(egh, zeilen > 1 ? 2.7 : .0) && v < oben) {       // Fachwerk: Stockwerksbalken, Riegel, Ständer neben den Fenstern, Streben an den Ecken
    float d = .10, t = 0., y0 = kasten.y, y1 = kasten.w; bool nahe = best < 1.6; float yo = nahe ? y1 + .38 : traufe - .2, z0 = nahe ? y0 - .95 : yo - 2.6;
    t = max(streifen(v, fv, yo, yo + .24), streifen(v, fv, z0 - .1, z0 + .14)); t = max(t, streifen(abs(v - traufe + .1), fv, -1., .12));
    if (nahe) t = max(t, max(streifen(v, fv, y0 - .2, y0 - .06), streifen(v, fv, y1 + .02, y1 + .14)) );
    float g = 1.18, n = floor(W / g + .5), x = u / W * n, ab = abs(fract(x + .5) - .5) * W / n; if (nahe && u > kasten.x - .3 && u < kasten.z + .3) ab = 9.;
    t = max(t, clamp((.085 - ab) / fu + .5, 0., 1.)); if (nahe) t = max(t, max(streifen(u, fu, kasten.x - .17, kasten.x - .02), streifen(u, fu, kasten.z + .02, kasten.z + .17)) * step(z0, v) * step(v, yo));
    float ecke = min(u, W - u), str = abs(ecke - .1 - (yo - v) / max(yo - z0, .5) * 1.0); if (ecke < 1.2) t = max(t, clamp((.075 - str * .9) / fu + .5, 0., 1.) * step(z0, v) * step(v, yo));
    vec2 q = vec2(u, v) * vec2(3., 3.); vec3 holz = mix(vec3(.085, .045, .025), vec3(.16, .085, .05), step(.5, fract(saat * .37))) * (.7 + .6 * texture(tRauschen, q * .09).g); t *= step(.0, d); k = mix(k, holz, t); dunkel *= 1. - .35 * nah * (1. - t) * smoothstep(.0, 1., t); relief *= 1. - .6 * t;
  }
  vec3 ganz = vec3(0.); float da = 0.;
  if (best < 1.6) {
    float x0 = kasten.x, y0 = kasten.y, x1 = kasten.z, y1 = kasten.w, w = x1 - x0, h = y1 - y0; uint art = (E.z >> 16) & 255u; int teil = int(E.z >> 24); uint ff = (E.w >> 8) & 255u;
    float zu = float(E.w & 127u) / 100.; vec3 pal = uPal[int((E.w >> 16) & 15u)], pal2 = uPal[int((E.w >> 20) & 15u)]; vec2 z = vec2(zufall(vec2(nr, saat)), zufall(vec2(saat + 3.7, nr * 1.7)));
    float fern = smoothstep(.30, .75, max(fu / w, fv / h));
    if ((E.w & 128u) == 0u && art == 0u) { float q = zufall(vec2(nr * 3.1, saat * 1.3)); zu = q < .10 ? 1. : q < .17 ? .55 : q < .26 ? .22 : 0.; if ((ff & 2u) > 0u) zu = 0.; }        // Rollladen: zufällig verteilt, wenn kein Foto etwas anderes zeigt
    if (art == 0u || art == 1u || art == 2u || art == 5u || art == 6u) {
      if ((ff & 4u) > 0u && gb > 0.) {            // Einfassung aus Sandstein oder Putz
        float q = streifen(u, fu, x0 - gb, x1 + gb) * streifen(v, fv, art == 0u ? y0 - gb * .9 : y0 - .3, y1 + gb), i = max(max(x0 - u, u - x1), max(y0 - v, v - y1));
        float kante = nah * (streifen(i, fu, gb - .02, gb) * .25 - streifen(i, fu, 0., .012) * .3); k = mix(k, gew * mix(vec3(1.), t, .45) * (1. - kante), q); dunkel *= 1. - .22 * nah * streifen(u, fu, x0 - gb, x1 + gb) * smoothstep(.09, 0., y0 - gb * .9 - v) * step(v, y0 - gb * .9);
      }
      if (art == 0u && (ff & 8u) > 0u) {          // Fensterbank mit Schatten darunter und Regenfahnen an den Enden
        float q = streifen(u, fu, x0 - .05, x1 + .05), bank = q * streifen(v, fv, y0 - .055, y0); vec3 metall = (ff & 4u) > 0u ? gew : mix(vec3(.50, .50, .49), vec3(.32, .31, .29), step(.6, fract(saat * .23)));
        k = mix(k, metall, bank); licht = mix(licht, SONNENLICHT * s0 * 1.05 + hauch * 1.2, bank); float sch = so.z > .05 ? clamp(.045 * so.y / so.z, .03, .16) : .05; dunkel *= 1. - (.12 + .5 * step(.02, s0)) * q * streifen(v, fv, y0 - .055 - sch, y0 - .055);
        if (glatt > 0.) k *= 1. - .16 * nah * smoothstep(1.0, .0, y0 - v) * step(v, y0 - .06) * (smoothstep(.09, .0, abs(u - x0 + .02)) + smoothstep(.09, .0, abs(u - x1 - .02))) * lauf.a;
      }
      if ((ff & 1u) > 0u) {                       // Klappläden
        float l = w * .5, a = streifen(u, fu, x0 - l - .03, x0 - .03) + streifen(u, fu, x1 + .03, x1 + l + .03), q = a * streifen(v, fv, y0 - .02, y1 + .02), x = u < x0 ? (u - x0 + l + .03) : (u - x1 - .03);
        float lam = streifen(x, fu, .06, l - .06) * (streifen(v, fv, y0 + .06, y0 + h * .48) + streifen(v, fv, y0 + h * .53, y1 - .06));
        float ve = so.z > .05 ? .04 * so.x / so.z : 0.; dunkel *= 1. - .45 * step(.02, s0) * (1. - q) * (streifen(u + ve, fu, x0 - l - .03, x0 - .03) + streifen(u + ve, fu, x1 + .03, x1 + l + .03)) * streifen(v, fv, y0 - .08, y1);
        k = mix(k, lad * (1. - lam * nah * .5 * reihe(v / .045, fv / .045, 0., .45)) * (1. - .25 * nah * (1. - lam) * streifen(x, fu, .05, .06)), q); relief *= 1. - q;
      }
    }
    if (art == 4u) {                              // Balkon: aus der Nähe steht hier echte Geometrie, das Bild an der Wand dient der Ferne
      float weg = smoothstep(150., 190., weit), q = streifen(u, fu, x0, x1); vec3 br = uPal[int((E.w >> 16) & 15u)];
      k = mix(k, br, weg * q * streifen(v, fv, y0, y0 + 1.05)); dunkel *= 1. - (.35 + .2 * step(.02, s0)) * q * mix(streifen(v, fv, y0 - 1.3, y0 - .1), streifen(v, fv, y0 - 1.3, y0 - .1) * .8, weg);
    } else {
      da = streifen(u, fu, x0, x1) * streifen(v, fv, y0, y1); float bogen = 0.;
      if (art == 5u || art == 6u || (ff & 16u) > 0u) {                  // oben rund
        float r = w * .5, y = v - (y1 - r); if (y > 0.) { float q = length(vec2(u - .5 * (x0 + x1), y)) - r; da = clamp(.5 - q / max(fu, fv), 0., 1.) * streifen(u, fu, x0, x1); if (gb > 0. && q > 0.) k = mix(k, wand * t, clamp((q - gb) / max(fu, .001) + .5, 0., 1.) * step(q, r)); }
      }
      if (da > 0.) {
        float tief = art == 0u ? (gb > .05 ? .16 : .11) : art == 1u ? .20 : art == 2u ? .12 : art == 3u ? .16 : .3;
        vec2 p = clamp(vec2(u - x0, v - y0), vec2(0.), vec2(w, h)), q = p + bl.xy * tief / bl.z;
        vec2 schatten = so.z > .02 ? so.xy * tief / so.z : vec2(99.);
        if (fern < .98 && (q.x < 0. || q.x > w || q.y < 0. || q.y > h)) {       // Laibung
          vec2 a = vec2((bl.x > 0. ? w - p.x : -p.x) / (abs(bl.x) < 1e-4 ? 1e-4 : bl.x), (bl.y > 0. ? h - p.y : -p.y) / (abs(bl.y) < 1e-4 ? 1e-4 : bl.y)); float s = min(a.x, a.y), t2 = s * bl.z; vec2 P = p + bl.xy * s; bool seite = a.x < a.y;
          float ns = seite ? (bl.x > 0. ? -so.x : so.x) : (bl.y > 0. ? -so.y : so.y); vec2 aus = P + (so.z > .02 ? so.xy * t2 / so.z : vec2(99.)); float hell = step(0., aus.x) * step(aus.x, w) * step(0., aus.y) * step(aus.y, h);
          vec3 f = !seite && bl.y < 0. && art == 0u ? vec3(.46) : gb > 0. && (ff & 4u) > 0u ? gew : wand;
          ganz = f * (SONNENLICHT * max(ns, 0.) * hell * step(.01, s0) + hauch * (seite ? .8 : bl.y > 0. ? .55 : 1.1) * mix(1., .72, t2 / tief));
        } else {
          q = clamp(q, vec2(0.), vec2(w, h)); vec2 aus = q + schatten; float weich = max(fu, .004), hell = s0 > .001 ? clamp((min(aus.x, w - aus.x)) / weich + .5, 0., 1.) * clamp((min(aus.y, h - aus.y)) / weich + .5, 0., 1.) : 0.; hell = mix(hell, .6, fern);
          if (art == 0u) ganz = fenster(q, w, h, teil, zu, pal, pal2, z, hell, N, fern);
          else if (art == 1u || art == 6u) ganz = haustuer(q, w, h, art == 6u ? 3 : teil, pal, z, hell, N);
          else if (art == 2u) ganz = schaufenster(q, w, h, teil, pal, z, hell, N, zufall(vec2(saat * 1.7, saat * .37 + 4.)));
          else if (art == 3u) ganz = garagentor(q, w, h, teil, pal, hell);
          else {                                   // Kirchenfenster: Bleiglas
            float gl = 1. - max(reihe(q.x / .42, fu / .42, 0., .09), reihe(q.y / .55, fv / .55, 0., .07)) * nah, r = zufall(floor(q / vec2(.14, .18)) + saat); ganz = mix(vec3(.05) * (sonne0 + hauch), glasfarbe(mix(vec3(.05, .055, .06), vec3(fract(r * 5.), fract(r * 11.), fract(r * 17.)) * .10, .5 * nah), N), gl);
          }
          float ao = mix(1., .72, nah * (1. - smoothstep(0., .10, min(min(q.x, w - q.x), h - q.y)))); ganz *= ao;
        }
      }
    }
  }
  // Feines Relief nur auf der freien Wand
  vec2 rn = (r.xy * 2. - 1.) * relief; float bump = s0 > .001 ? max(dot(normalize(vec3(rn, 1.)), so), 0.) / max(so.z, .05) : 1. + dot(rn, vec2(.0, .35));
  vec3 aus = k * dunkel * (glatt > 0. ? mix(licht, licht * clamp(bump, .3, 1.8), .7) : sonne0 * clamp(bump, .2, 2.) + hauch * mix(1., r.z, .6 * smoothstep(60., 10., weit)));
  if (stoff == 9u) aus += (sonne0 * pow(max(dot(reflect(blick, N), uSonne), 0.), 24.) + spiegelbild(reflect(blick, N)) * .06) * .6;             // Blech glänzt
  // ganz weit weg: Fenster sind kleiner als ein Bildpunkt, dann zählt nur ihr Anteil an der Fläche
  float klein = zeilen > 0 ? smoothstep(.7, 1.6, max(fu, fv)) : 0.;
  if (klein > 0.) { aus = mix(aus, k * licht, klein); ganz = mix(ganz, glasfarbe(vec3(.03), N) * .75 + .2 * hauch, klein); da = mix(da, anteil * step(v, oben), klein); }
  bild = ausgabe(dunst(mix(aus, ganz, da), vWelt));
}`;

// Dachbeläge: Name der Lage in material.json (mit * = Bodenstoff), Reihenfolge wie in pipeline/haeuser_bauen.py
const DACH = ['putz', '*kies', '*strasse_neu', '*wiese', 'wellblech', 'ziegel', 'ziegel_neu', 'ziegel_grau', 'biber', 'schiefer', 'schiefer_rund', 'putz', 'schiefer'];
// Wandstoffe, Reihenfolge wie STOFFE in pipeline/fassade.py ("platten" und "glas" zeichnet die Grafikkarte selbst)
const WAND = ['putz', 'putz_rau', 'klinker', 'backstein', 'sandstein', 'quader', 'bruchstein', 'mauer', 'bretter', 'wellblech', 'schiefer', 'putz', 'putz', 'putz', 'putz', 'putz'];
const SAUM = 14;

// Wandlisten für alles, was aus der Nähe echte Form bekommt (Balkone, Vordächer, Fensterbänke, Schilder …), siehe anbauten.js
export const listen = {};

const ganzzahlig = (a, b, h, format, art, typ = THREE.UnsignedIntType) => { const t = new THREE.DataTexture(a, b, h, format, typ); t.internalFormat = art; t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };

/** Geschosse und Teile in Texturen packen. Gleiche Geschosse teilen sich ihre Liste. */
function packeListen(f) {
  const { rz, ry, rwie, ex, eb, ey, eh, ea, et, ez, ef, ec } = f, reihen = ry.length, teile = ex.length, anfang = new Uint32Array(reihen);
  const rt = new Uint32Array(BR * 2 * Math.ceil(reihen / BR)), tt = new Uint32Array(BR * 4 * Math.ceil(teile / BR));
  for (let i = 0, p = 0; i < reihen; i++) {
    const n = rz[i]; let s;
    if (rwie[i]) s = anfang[i - rwie[i]];
    else {
      s = p; p += n;
      for (let k = s; k < p; k++) {
        const grenze = k === s ? 0 : Math.max(0, Math.round((ex[k - 1] + eb[k - 1] + ex[k]) / 2)), o = k * 4;
        tt[o] = ex[k] | (ex[k] + eb[k]) << 16; tt[o + 1] = ey[k] | (ey[k] + eh[k]) << 16; tt[o + 2] = grenze | ea[k] << 16 | et[k] << 24; tt[o + 3] = ez[k] | ef[k] << 8 | ec[k] << 16;
      }
    }
    anfang[i] = s; let hoch = 0; for (let k = s; k < s + n; k++) hoch = Math.max(hoch, ey[k] + eh[k]);
    rt[i * 2] = ry[i] | (ry[i] + hoch) << 16; rt[i * 2 + 1] = s | n << 24;
  }
  listen.anfang = anfang;
  return [ganzzahlig(rt, BR, Math.ceil(reihen / BR), THREE.RGIntegerFormat, 'RG32UI'), ganzzahlig(tt, BR, Math.ceil(teile / BR), THREE.RGBAIntegerFormat, 'RGBA32UI')];
}

/** Die Tabelle: je Fläche 6 Bildpunkte mit Lage, Maßen, Farben und dem Verweis auf die Liste */
function packeTabelle(meta, tab, anzahl, f) {
  const Z = FELDER * 4, bild = new Uint16Array(JE_ZEILE * Z * Math.ceil(anzahl / JE_ZEILE)), wand = new Int32Array(anzahl).fill(-1), erste = new Uint32Array(f.typ.length);
  for (let k = 0; k < 20; k++) { let summe = 0; for (let i = 0, q = k * anzahl; i < anzahl; i++, q++) { summe = k < 3 ? (summe + tab[q]) & 65535 : tab[q]; bild[i * Z + k] = summe; } }
  let w = 0, s = 0, r = 0;
  for (let i = 0; i < anzahl; i++) {
    const o = i * Z; if ((bild[o + 9] & 255) >= SAUM) continue;
    s = (s + f.stil[w]) & 65535; const d = s * 3, st = f.stoff[s], eg = f.egan[s]; wand[i] = w; erste[w] = r;
    bild[o + 9] = f.typ[w] | f.merk[w] << 8; bild[o + 10] = st | f.sockel[w] << 8; bild[o + 11] = f.saat[s] | f.gb[s] << 8;
    bild[o + 12] = f.wand[d] | f.wand[d + 1] << 8; bild[o + 13] = f.wand[d + 2] | f.anteil[w] << 8; bild[o + 14] = f.sockelfarbe[d] | f.sockelfarbe[d + 1] << 8; bild[o + 15] = f.sockelfarbe[d + 2] | f.egh[w] << 8;
    bild[o + 16] = f.ring[d] | f.ring[d + 1] << 8; bild[o + 17] = f.ring[d + 2] | f.laeden[d] << 8; bild[o + 18] = f.laeden[d + 1] | f.laeden[d + 2] << 8; bild[o + 19] = eg ? (f.eg[d] >> 3) << 11 | (f.eg[d + 1] >> 2) << 5 | f.eg[d + 2] >> 3 | 1 : 0;
    bild[o + 20] = r & 65535; bild[o + 21] = r >>> 16; bild[o + 22] = f.rn[w]; bild[o + 23] = f.egst[s] << 8; r += f.rn[w]; w++;
  }
  Object.assign(listen, { bild, wand, erste, felder: Z, f });
  return ganzzahlig(bild, JE_ZEILE * FELDER, Math.ceil(anzahl / JE_ZEILE), THREE.RGBAIntegerFormat, 'RGBA16UI', THREE.UnsignedShortType);
}

export function baueHaeuser(daten, fassaden, stoffe) {
  const { meta, x, y, z, zahl, dreiecke, idx, tab } = daten;
  const M = meta.mass, anzahl = zahl.length;
  const lage = (n) => { const b = n[0] === '*', i = stoffe.lagen.indexOf(b ? n.slice(1) : n), l = stoffe.schichten[i]; return new THREE.Vector4(b ? -i - 1 : i - 32, l[0], l[1], l[2]); };
  const linear = (h) => new THREE.Vector3(...[0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2));
  const [uReihe, uTeil] = packeListen(fassaden), uTab = packeTabelle(meta, tab, anzahl, fassaden); listen.meta = meta; listen.schilder = fassaden.meta.schilder || [];
  const mat = material(VERTEX, FRAGMENT, { uniforms: { uTab: { value: uTab }, uReihe: { value: uReihe }, uTeil: { value: uTeil }, uDach: { value: DACH.map(lage) }, uWand: { value: WAND.map(lage) }, uPal: { value: PALETTE.map(linear) } }, side: THREE.DoubleSide });
  const gruppe = new THREE.Group();
  let p = 0, f = 0, q = 0, ax = 0, ay = 0, az = 0;
  for (const b of meta.bloecke) {
    const pos = new Int16Array(b.punkte * 4), nr = new Uint32Array(b.punkte);
    const index = b.punkte > 65535 ? new Uint32Array(b.indizes) : new Uint16Array(b.indizes);
    let v = 0, i = 0; b.von = f;
    for (let k = 0; k < b.flaechen; k++, f++) {
      const start = v;
      for (let e = 0; e < zahl[f]; e++, v++, p++) {
        ax = (ax + x[p]) << 16 >> 16; ay = (ay + y[p]) << 16 >> 16; az = (az + z[p]) << 16 >> 16;
        pos[v * 4] = ax; pos[v * 4 + 1] = az; pos[v * 4 + 2] = -ay;
        nr[v] = f;
      }
      for (let e = dreiecke[f] * 3; e > 0; e--) index[i++] = start + idx[q++];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 4));
    g.setAttribute('nummer', new THREE.BufferAttribute(nr, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const r = meta.block / 2 + 60, h = (b.zmax - b.zmin) / 2;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (b.zmin + b.zmax) / 2 * M, 0), Math.hypot(r, r, h) * M);
    const setze = (g, ebene) => { const n = new THREE.Mesh(g, mat); n.position.set(b.x, meta.z0 - HOEHE0, -b.y); n.scale.setScalar(1 / M); n.updateMatrixWorld(); n.matrixAutoUpdate = false; n.layers.set(ebene); gruppe.add(n); return n; };
    // Ferne: der ganze Block auf einmal. Nähe (und Schatten): vier Viertel, damit nur wenig gezeichnet werden muss
    let ab = 0; b.teile.forEach((n, i) => {
      if (n) { const v = new THREE.BufferGeometry(); v.attributes = g.attributes; v.setIndex(g.index); v.setDrawRange(ab, n); const q = meta.block / 4, s = q + 45; v.boundingSphere = new THREE.Sphere(new THREE.Vector3((i & 1 ? q : -q) * M, (b.zmin + b.zmax) / 2 * M, (i & 2 ? -q : q) * M), Math.hypot(s, s, h) * M); setze(v, 2).userData.saum = i > 3; }
      ab += n;
    });
    const netz = setze(g, 1); netz.userData.fern = true;
    // Dachrinnen stehen am Ende der Liste. Ab 900 m sind sie kleiner als ein Bildpunkt und werden übersprungen.
    netz.onBeforeRender = (r, s, kamera) => g.setDrawRange(0, Math.hypot(kamera.position.x - b.x, kamera.position.z + b.y) > 900 + meta.block * .7 ? b.haupt : b.indizes);
  }
  return gruppe;
}
