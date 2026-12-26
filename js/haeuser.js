// Alle Häuser. Fenster, Türen, Schaufenster und Dachziegel sind keine Fotos, sondern werden von der
// Grafikkarte berechnet. Darum sind sie aus jeder Entfernung scharf und flimmern nicht.
import * as THREE from '../bibliothek/three.module.min.js';
import { material, HOEHE0 } from './gemeinsam.js';

const JE_ZEILE = 512, FELDER = 5;                 // Aufbau der Fassaden-Tabelle (als Textur)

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
uniform highp usampler2D uTab;
uniform vec4 uDach[13];

uvec4 tab(int k){ int n = int(vNr); return texelFetch(uTab, ivec2((n % ${JE_ZEILE}) * ${FELDER} + k, n / ${JE_ZEILE}), 0); }
vec3 farbe(uint ab, uint c){ vec3 f = vec3(ab & 255u, ab >> 8, c & 255u) / 255.; return f * f; }

float W, HL, HR, HA, UA;                          // Breite, Höhe links/rechts, First
float dachkante(float u){ return u < UA ? mix(HL, HA, clamp(u / max(UA, .01), 0., 1.)) : mix(HA, HR, clamp((u - UA) / max(W - UA, .01), 0., 1.)); }

void main(){
  vec2 m = vec2(vWelt.x, -vWelt.z);
  vec2 fuv = fwidth(vUV);
  vec3 dx = dFdx(vWelt), dy = dFdy(vWelt);
  vec3 geo = normalize(cross(dx, dy));
  float weit = distance(vWelt, cameraPosition);
  vec3 blick = (vWelt - cameraPosition) / weit;
  uvec4 b = tab(1), c = tab(2), d = tab(3);
  uint typ = c.y & 255u;
  float saat = float(d.w >> 8);
  vec3 wand = farbe(d.z, d.w);
  vec4 korn = texture(tRauschen, vUV * .37 + saat * .13);
  vec4 fleck = texture(tRauschen, vUV * .021 + saat * .31);

  if (typ == 15u) {                               // ---------- Dach: Ziegel, Schiefer, Blech, Kies … mit der echten Dachfarbe
    uint sorte = c.y >> 8;
    vec4 st = uDach[sorte];                       // Lage im Bilderstapel (negativ: Bodenstoff), Größe, Relief, Glanz
    float neigung = float(b.x) / 65535. * 1.5707963, si = sin(neigung), co = cos(neigung);
    vec3 auf = vNormale * co + vec3(0., si, 0.), quer = vec3(-vNormale.z, 0., vNormale.x), n0 = vec3(0., co, 0.) - vNormale * si;
    float hang = si > .1 ? vUV.y / si : dot(vWelt, vNormale), laengs = dot(vWelt, quer);
    vec2 uv = vec2(laengs, hang) / st.y, gx = dFdx(uv), gy = dFdy(uv);
    vec3 t, r;
    if (st.x < 0.) { t = textureGrad(tStoff, vec3(uv, -st.x - 1.), gx, gy).rgb / .35; r = textureGrad(tRelief, vec3(uv, -st.x - 1.), gx, gy).rgb; }
    else { t = textureGrad(tBau, vec3(uv, st.x), gx, gy).rgb / .35; r = textureGrad(tBauRelief, vec3(uv, st.x), gx, gy).rgb; }
    if (sorte == 0u) { t = vec3(1.); r = vec3(.5, .5, 1.); }
    vec3 k = wand * mix(vec3(1.), t, .92) * (1. + (fleck.a - .5) * .3 + (texture(tRauschen, vec2(laengs, hang) * .11 + saat).g - .5) * .2);
    vec2 rn = (r.xy * 2. - 1.) * st.z * smoothstep(140., 25., weit);
    vec3 n = normalize(n0 + quer * rn.x + auf * rn.y);
    float hoch = float(b.y) * .01 + vUV.y;        // Höhe über dem Gelände
    vec2 lk = lichtkarte(m);
    float so = max(dot(n, uSonne), 0.) * smoothstep(-1.7, -.5, hoch - lk.x), ao = mix(1., r.z, .7 * smoothstep(140., 30., weit));
    vec3 hv = normalize(uSonne - blick);
    vec3 l = SONNENLICHT * so + (HIMMELSLICHT * (.75 + .5 * n.y) + vec3(.06, .055, .045) * (1. - n.y)) * ao;
    k = k * l + (SONNENLICHT * so * pow(max(dot(n, hv), 0.), 30.) * .8 + himmelsfarbe(reflect(blick, n)) * (.04 + .96 * pow(1. - max(dot(-blick, n), 0.), 5.)) * .4) * st.w;
    bild = ausgabe(dunst(k, vWelt));
    return;
  }

  vec3 N = typ == 14u ? geo : vNormale;
  vec2 lk = lichtkarte(m + vec2(N.x, -N.z) * 1.6);

  if (typ == 14u) {                               // ---------- Dachrinne und Dachkasten
    float s = max(dot(N, uSonne), 0.);
    vec3 l = SONNENLICHT * s + HIMMELSLICHT * (.6 + .6 * max(N.y, 0.)) + vec3(.13, .12, .10) * (1. - .5 * abs(N.y)) * (N.y < -.5 ? 1.6 : 1.);
    if ((c.y >> 8) > 0u) l = (vec3(.115, .112, .10) + .035 * N.y) * (1. + .25 * (korn.r - .5));       // im Torbogen ist es dunkel
    bild = ausgabe(dunst(wand * l, vWelt));
    return;
  }

  // ---------- Wand
  uvec4 e = tab(4);
  W = float(b.x) * .01; HL = float(b.y) * .01; HR = float(b.z) * .01; HA = float(b.w) * .01; UA = float(c.x) * .01;
  uint fl = c.y >> 8;
  float n = float(c.z & 255u), dichte = float(c.z >> 8) / 255.;
  float eg = float(c.w & 255u) * .02, gh = max(float(c.w >> 8) * .02, 1.);
  float fb = float(d.x & 255u) * .02, fh = float(d.x >> 8) * .1;
  float brh = float(d.y & 255u) * .1, ab = float(d.y >> 8) * .1;
  vec3 gew = farbe(e.x, e.y), lad = vec3(e.y >> 8, e.z & 255u, e.z >> 8) / 255.; lad *= lad;
  float tuer = float(e.w & 255u), sockel = float(e.w >> 8) * .02;
  bool laden = (fl & 1u) > 0u, laeden = (fl & 2u) > 0u, alt = (fl & 4u) > 0u;
  float u = vUV.x, v = vUV.y, fu = max(fuv.x, 1e-3), fv = max(fuv.y, 1e-3);
  float nah = smoothstep(.12, .03, max(fu, fv));  // 1 = so nah, dass man Kleinteile sieht
  float oben = dachkante(u);
  float traufe = min(HL, HR); if (HA - traufe < 1.2) traufe = HA;

  // Putz mit leichten Flecken, Sockel, Gesims und Eckquader
  vec3 k = wand * (1. + (fleck.g - .5) * .16 + (korn.r - .5) * .13 * nah);
  float dunkel = 1.;
  if (typ == 5u) {                                // Halle: Blechprofil
    k *= 1. - .16 * (reihe(u / .28, fu / .28, 0., .3) - .3);
    k *= 1. - .3 * (reihe(v / 3., fv / 3., 0., .02) - .02);
  }
  if (typ != 5u && typ != 0u) {
    float so = streifen(v, fv, -9., sockel);
    k = mix(k, alt ? gew * .92 : k * .62 + .02, so * (typ == 6u ? .4 : .85));
  }
  if (alt && n > 0.) {
    float ecke = mod(saat, 3.) < 1. && W > 5. ? 1. : 0.;
    float lang = mix(.5, mix(.62, .38, step(.5, fract(v / .72))), nah);
    float q = (streifen(u, fu, 0., lang) + streifen(W - u, fu, 0., lang)) * ecke * step(v, traufe);
    k = mix(k, gew * (1. - .3 * nah * reihe(v / .36, fv / .36, 0., .07)), q * .9);
    float gesims = streifen(v, fv, traufe - .34, traufe - .06) * step(HA - .4, traufe + 5.) + streifen(v, fv, sockel + eg - .14, sockel + eg + .04) * step(mod(saat, 5.), 2.5);
    k = mix(k, gew, clamp(gesims, 0., 1.) * .8);
    dunkel *= 1. - .35 * streifen(v, fv, traufe - .46, traufe - .34) * nah;
  }

  // Fenster
  vec3 spiegel = reflect(blick, N);
  float fresnel = .06 + .94 * pow(1. - clamp(dot(-blick, N), 0., 1.), 5.);
  vec3 himmelbild = himmelsfarbe(normalize(vec3(spiegel.x, abs(spiegel.y) + .08, spiegel.z))) * (.35 + .65 * lk.y);
  vec3 glas = mix(vec3(.022, .027, .032), himmelbild, clamp(fresnel * 1.5 + .05, 0., .9));
  if (typ == 4u && n > 0.) {                      // Kirche: hohe Rundbogenfenster
    float zb = W / n, x = (fract(u / zb) - .5) * zb, unten = brh, spitze = brh + fh, r = fb * .5;
    float ff = max(fu, fv);
    float dist = v < spitze - r ? max(abs(x) - r, unten - v) : length(vec2(x, v - spitze + r)) - r;
    float dr = v < spitze - r ? max(abs(x) - r - .3, unten - .3 - v) : length(vec2(x, v - spitze + r)) - r - .3;
    float da = clamp(.5 - dist / ff, 0., 1.), rahmen = clamp(.5 - dr / ff, 0., 1.);
    k = mix(k, gew * 1.05, rahmen * .8);
    float sprossen = max(reihe(x / .5 + .25, fu / .5, 0., .08), reihe(v / .6, fv / .6, 0., .07));
    k = mix(k, mix(glas, vec3(.05), sprossen * nah), da);
  } else if (n > 0.) {
    float zb = (W - .9) / n, x = (u - .45) / zb, fx = fu / zb;
    bool erd = v < sockel + eg;
    float basis = erd ? sockel : sockel + eg, hoch = erd ? eg : gh;
    float y = erd ? (v - sockel) / eg : (v - sockel - eg) / gh, fy = fv / hoch;
    float i = floor(x), j = erd ? 0. : floor(y) + 1.;
    float innen = step(0., x) * step(x, n) * step(0., v - sockel);
    if (erd) y = clamp(y, 0., .9999);
    // Fenster nur dort, wo über ihnen noch Wand ist (Giebel!) und nichts davorsteht
    float um = .45 + (i + .5) * zb, vo = basis + (erd ? 0. : floor(y) * gh) + brh + fh, vu = vo - fh;
    float platz = step(vo + .22, min(dachkante(um - fb * .5), dachkante(um + fb * .5))) * step(ab, vu);
    vec2 zelle = vec2(i, j) + saat;
    float z1 = zufall(zelle), z2 = zufall(zelle + 37.7), da = platz * step(z1, dichte);
    float mittel = step(v + .5, oben) * step(ab, v) * dichte;
    float fern = smoothstep(.35, .9, max(fx, fy));
    bool istTuer = erd && i == tuer;
    da = mix(istTuer ? 0. : da, mittel, fern) * innen;
    if (laden && erd) da = 0.;

    float h = hoch, xb = fb / zb * .5, r1 = .13 / zb;
    float fX = reihe(x, fx, .5 - xb, .5 + xb), fY = reihe(y, fy, brh / h, (brh + fh) / h);
    if (alt || typ == 1u) {                       // Fenstergewände und Fensterbank
      float gX = reihe(x, fx, .5 - xb - r1, .5 + xb + r1), gY = reihe(y, fy, (brh - .16) / h, (brh + fh + (alt ? .17 : .06)) / h);
      k = mix(k, alt ? gew : min(k * 1.25 + .05, vec3(.86)), gX * gY * da * (alt ? .95 : .6));
      dunkel *= 1. - .4 * nah * da * reihe(x, fx, .5 - xb - r1, .5 + xb + r1) * reihe(y, fy, (brh - .24) / h, (brh - .16) / h);
    }
    if (laeden && traufe < 11.5) {                // Fensterläden
      float br = fb * .5 / zb, sX = reihe(x, fx, .5 - xb - r1 - br, .5 - xb - r1 * .6) + reihe(x, fx, .5 + xb + r1 * .6, .5 + xb + r1 + br);
      k = mix(k, lad * (1. - .35 * nah * reihe(v / .07, fv / .07, 0., .4)), clamp(sX, 0., 1.) * fY * da * step(fb * 2.1, zb));
    }
    vec3 rahmen = z2 < -1. ? k : mix(vec3(.80, .79, .76), vec3(.16, .12, .09), step(.86, fract(saat * .137)) * step(.5, float(typ != 7u)));
    if (typ == 2u || typ == 3u) rahmen = mix(vec3(.72), vec3(.07, .075, .08), step(.45, fract(saat * .137)));
    k = mix(k, rahmen, fX * fY * da);
    float s = .065 / zb, t = .035 / zb;           // Glasflächen zwischen Rahmen und Sprossen
    float gX = typ == 3u ? reihe(x * 2., fx * 2., .04, .96) * step(.5 - xb, fract(x)) : reihe(x, fx, .5 - xb + s, .5 - t) + reihe(x, fx, .5 + t, .5 + xb - s);
    if (typ == 3u) gX = min(gX, fX);
    float teil = alt ? .66 : 2.;
    float gY = alt ? reihe(y, fy, (brh + .07) / h, (brh + fh * teil - .03) / h) + reihe(y, fy, (brh + fh * teil + .04) / h, (brh + fh - .07) / h)
                   : reihe(y, fy, (brh + .07) / h, (brh + fh - .07) / h);
    float yf = (fract(y) * h - brh) / fh;         // 0 = Fensterbank, 1 = Sturz
    vec3 vorhang = vec3(.42, .40, .36) * (.35 + .4 * lk.y) * (.75 + .25 * sin(u * 34. + saat));
    vec3 scheibe = mix(glas, vorhang, (1. - fern) * step(z2, .34) * step(.18 + z1 * .3, yf) * .55);
    scheibe = mix(scheibe, scheibe * .25, (1. - fern) * smoothstep(.80, .90, yf) * .8);   // Schatten der Laibung
    k = mix(k, scheibe, clamp(gX, 0., 1.) * clamp(gY, 0., 1.) * da);

    if (laden && erd) {                           // Schaufenster mit Schild darüber
      float ns = max(1., floor(W / 2.7)), sb = W / ns, sx = u / sb, sf = fu / sb;
      float oberk = min(eg - .55, 3.1) + sockel;
      float fenster = reihe(sx, sf, .16 / sb, 1. - .16 / sb) * streifen(v, fv, .42, oberk);
      vec3 stein = mix(gew, wand * .75, step(.4, fract(saat * .71)));
      k = mix(k, stein, streifen(v, fv, -9., oberk + .08) * .85);
      vec2 fach = vec2(floor(sx * 4.), floor(v / .62)); float wz = zufall(fach + saat), wf = 1. - smoothstep(.15, .5, max(sf * 4., fv / .62));
      vec3 innenlicht = vec3(.16, .13, .10) * (.45 + .55 * smoothstep(.4, oberk, v));                      // dunkler Laden, oben Lampen
      innenlicht = mix(innenlicht, mix(vec3(.42, .36, .28), vec3(fract(wz * 7.3), fract(wz * 3.1), fract(wz * 5.7)) * .45, .5),
        wf * step(.45, wz) * step(v, oberk - .9) * reihe(sx * 4., sf * 4., .18, .82) * reihe(v / .62, fv / .62, .1, .7) * .55);
      innenlicht += vec3(.95, .80, .55) * wf * streifen(v, fv, oberk - .34, oberk - .22) * reihe(sx * 2., sf * 2., .3, .7) * .7;
      k = mix(k, mix(vec3(.05), mix(innenlicht, himmelbild, clamp(fresnel * 1.4 + .06, 0., .85)), reihe(sx, sf, .22 / sb, 1. - .22 / sb) * streifen(v, fv, .5, oberk - .07)), fenster);
      float schild = streifen(v, fv, oberk + .12, oberk + .62) * streifen(u, fu, .3, W - .3);
      float f = fract(saat * .381);
      vec3 sf3 = f < .3 ? vec3(.045) : f < .5 ? vec3(.75, .74, .70) : f < .62 ? vec3(.38, .05, .04) : f < .74 ? vec3(.04, .12, .22) : f < .84 ? vec3(.05, .16, .09) : wand * .8;
      k = mix(k, sf3, schild * .9);
      dunkel *= 1. - .3 * streifen(v, fv, oberk - .12, oberk + .12);
    }
    if (istTuer || (tuer < 250. && erd && fern > 0.)) {   // Haustür
      float tx = u - (.45 + (tuer + .5) * zb), tb = min(1.15, zb * .7) * .5, th = min(2.35, traufe - .2);
      float a = streifen(tx, fu, -tb - .14, tb + .14) * streifen(v, fv, -.5, th + .16), q = streifen(tx, fu, -tb, tb) * streifen(v, fv, .02, th);
      float f = fract(saat * .557);
      vec3 holz = f < .35 ? vec3(.13, .065, .032) : f < .55 ? vec3(.055, .085, .06) : f < .75 ? vec3(.05, .055, .065) : vec3(.55, .54, .50);
      k = mix(k, gew, a * .9);
      k = mix(k, holz * (1. - .5 * nah * (reihe(tx / tb * 1.5 + .5, fu / tb * 1.5, 0., .06) + reihe(v / .8, fv / .8, 0., .05))), q);
      k = mix(k, glas, streifen(abs(tx), fu, .06, tb - .12) * streifen(v, fv, th - .55, th - .1) * .9);
    }
  } else if (typ == 6u && W > 2.2 && HL < 3.6 && W < 7.) {   // Garage: Tor
    float q = streifen(u, fu, .3, W - .3) * streifen(v, fv, .05, min(2.15, traufe - .2)) * step(mod(saat, 4.), 1.5);
    k = mix(k, vec3(.55, .56, .55) * (1. - .25 * nah * reihe(v / .42, fv / .42, 0., .06)), q);
  }

  // Licht: Sonne mit echtem Schattenwurf aus der Licht-Karte, Himmel und Widerschein vom Boden
  float sonnig = smoothstep(-.7, .7, v - lk.x);
  float s = max(dot(N, uSonne), 0.);
  float himmel = mix(lk.y, 1., clamp(v / 16., 0., 1.));
  float rand = 1. - .42 * exp(-max(oben - v, 0.) * 2.6);          // Schatten unter der Traufe
  float fuss = .72 + .28 * smoothstep(0., 1.6, v);
  vec3 licht = SONNENLICHT * s * sonnig * mix(rand, 1., .35) + (HIMMELSLICHT * (.35 + .65 * himmel) * .95 + vec3(.165, .150, .125) * (.35 + .65 * himmel)) * rand * fuss;
  bild = ausgabe(dunst(k * licht * dunkel, vWelt));
}`;

// Dachbeläge: Name der Lage in material.json (mit * = Bodenstoff), Reihenfolge wie in pipeline/haeuser_bauen.py
const DACH = ['putz', '*kies', '*strasse_neu', '*wiese', 'wellblech', 'ziegel', 'ziegel_neu', 'ziegel_grau', 'biber', 'schiefer', 'schiefer_rund', 'putz', 'schiefer'];

export function baueHaeuser(daten, stoffe) {
  const { meta, x, y, z, zahl, dreiecke, idx, tab } = daten;
  const M = meta.mass, anzahl = zahl.length;

  // Fassaden-Tabelle: liegt spaltenweise in der Datei, die Grafikkarte will sie zeilenweise
  const hoch = Math.ceil(anzahl / JE_ZEILE), bild = new Uint16Array(JE_ZEILE * FELDER * 4 * hoch);
  for (let k = 0; k < meta.spalten; k++) {
    let summe = 0;
    for (let i = 0, q = k * anzahl; i < anzahl; i++, q++) {
      if (k < 3) summe = (summe + tab[q]) & 65535; else summe = tab[q];
      bild[i * FELDER * 4 + k] = summe;
    }
  }
  const t = new THREE.DataTexture(bild, JE_ZEILE * FELDER, hoch, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  t.internalFormat = 'RGBA16UI';
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;

  const mat = material(VERTEX, FRAGMENT, { uniforms: { uTab: { value: t }, uDach: { value: DACH.map((n) => {
    const b = n[0] === '*', i = stoffe.lagen.indexOf(b ? n.slice(1) : n), l = stoffe.schichten[i]; return new THREE.Vector4(b ? -i - 1 : i - 32, l[0], l[1], l[2]);
  }) } } });
  const gruppe = new THREE.Group();
  let p = 0, f = 0, q = 0, ax = 0, ay = 0, az = 0;
  for (const b of meta.bloecke) {
    const pos = new Int16Array(b.punkte * 4), nr = new Uint32Array(b.punkte);
    const index = b.punkte > 65535 ? new Uint32Array(b.indizes) : new Uint16Array(b.indizes);
    let v = 0, i = 0;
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
    const netz = new THREE.Mesh(g, mat);
    netz.position.set(b.x, meta.z0 - HOEHE0, -b.y);
    netz.scale.setScalar(1 / M);
    netz.updateMatrixWorld(); netz.matrixAutoUpdate = false;
    // Dachrinnen stehen am Ende der Liste. Ab 900 m sind sie kleiner als ein Bildpunkt und werden übersprungen.
    netz.onBeforeRender = (r, s, kamera) => g.setDrawRange(0, Math.hypot(kamera.position.x - b.x, kamera.position.z + b.y) > 900 + meta.block * .7 ? b.haupt : b.indizes);
    gruppe.add(netz);
  }
  return gruppe;
}
