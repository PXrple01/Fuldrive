// Baukasten für alles aus Stahl, Stein, Holz und Kunststoff: Busbahnhof, Laternen, Bänke, Schilder, Blitzer, Flugzeuge …
// Ein "Ding" sammelt einfache Formen (Kästen, Rohre, Träger, Drehteile, Bildtafeln) und macht daraus ein einziges Netz.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';

const V = THREE.Vector3;
export const hell = (h, k = 1) => [0, 2, 4].map((i) => Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * k)));

const VERTEX = /* glsl */`
in vec4 aFarbe, aStoff; in vec2 aUV; uniform float uSchwund;
#ifdef USE_INSTANCING
in vec4 iTon;                                      // Farbe (rgb) und Zufallszahl je Stück
flat out vec4 vTon;
#endif
out vec3 vWelt, vN, vL, vLn; out vec4 vFarbe; flat out vec4 vStoff; out vec2 vUV;
void main(){
  vec4 p = vec4(position, 1.); vec3 n = normal; vL = position; vLn = normal;
#ifdef USE_INSTANCING
  p = instanceMatrix * p; n = mat3(instanceMatrix) * n; vTon = iTon;
  if (uSchwund > .5 && iTon.a > .002) { vec3 m = instanceMatrix[3].xyz; float s = iTon.a * 510.; p.xyz = mix(p.xyz, m, smoothstep(s * .86, s, distance(m, cameraPosition))); }      // am Ende der Sichtweite weich verschwinden
#endif
  p = modelMatrix * p; vWelt = p.xyz; vN = mat3(modelMatrix) * n; vFarbe = aFarbe; vStoff = aStoff; vUV = aUV;
  vec4 v = viewMatrix * p; if (aStoff.z == 1. || aStoff.z == 2. || aStoff.z == 6. || (aStoff.z > 8.5 && aStoff.z < 11.5)) v.xyz *= .9988;       // Bilder liegen einen Hauch vor ihrer Unterlage, damit nichts flimmert
  gl_Position = projectionMatrix * v;
}`;

const FRAGMENT = /* glsl */`
in vec3 vWelt, vN, vL, vLn; in vec4 vFarbe; flat in vec4 vStoff; in vec2 vUV;
#ifdef STUECKE
flat in vec4 vTon;
#endif
uniform sampler2D tBild; uniform float uBoden; uniform vec2 uRaster;
void main(){
  vec3 G = normalize(vN) * (gl_FrontFacing ? 1. : -1.), N = G, blick = normalize(vWelt - cameraPosition); float weit = distance(vWelt, cameraPosition), a = 1.; deckel(vWelt, G);
  vec3 lx = dFdx(vL), ly = dFdy(vL), lw = fwidth(vLn); vec2 ux = dFdx(vUV), uy = dFdy(vUV);          // Unterschiede zum Nachbarpunkt immer vor jeder Verzweigung holen
  vec3 f = vFarbe.rgb * vFarbe.rgb; float glanz = vFarbe.a, leucht = 0.; int art = int(vStoff.z + .5);
#ifdef STUECKE
  if (art == 3) f = vTon.rgb * vTon.rgb * (f / .25);                                 // Farbe kommt vom einzelnen Stück
#endif
  if (vStoff.x > .5) {                                                               // echte Oberfläche (Putz, Stein, Holz …)
    vec3 b = abs(vLn), t, r; float m = vStoff.y * .1; vec2 uv, gx, gy; vec3 T, B; bool eben = dot(lw, vec3(1.)) < 1e-3;
    if (eben && b.y < .7) { T = normalize(vec3(vLn.z, 0., -vLn.x)); B = vec3(0., 1., 0.); uv = vec2(dot(vL, T), vL.y); gx = vec2(dot(lx, T), lx.y); gy = vec2(dot(ly, T), ly.y); }
    else if (b.y > b.x && b.y > b.z) { uv = vL.xz; gx = lx.xz; gy = ly.xz; T = vec3(1., 0., 0.); B = vec3(0., 0., -1.); } else if (b.x > b.z) { uv = vL.zy; gx = lx.zy; gy = ly.zy; T = vec3(0., 0., 1.); B = vec3(0., 1., 0.); } else { uv = vL.xy; gx = lx.xy; gy = ly.xy; T = vec3(1., 0., 0.); B = vec3(0., 1., 0.); }
    vec2 uvw = abs(gx) + abs(gy); gx /= m; gy /= m; if (vStoff.x > 100.) { t = textureGrad(tStoff, vec3(uv / m, vStoff.x - 101.), gx, gy).rgb / .35; r = textureGrad(tRelief, vec3(uv / m, vStoff.x - 101.), gx, gy).rgb; } else { t = textureGrad(tBau, vec3(uv / m, vStoff.x - 1.), gx, gy).rgb / .35; r = textureGrad(tBauRelief, vec3(uv / m, vStoff.x - 1.), gx, gy).rgb; } f *= t;
    N = normalize(G + (T * (r.x * 2. - 1.) + B * (r.y * 2. - 1.)) * .7 * smoothstep(90., 15., weit)); f *= mix(1., r.z, .5);
    if (art == 7) { vec2 g = vec2(1., .62) * vStoff.w * .1, q = uv / g; q.x += .5 * mod(floor(q.y), 2.); vec2 w = uvw / g; f *= (.93 + .14 * zufall(floor(q) + 7.)) * (1. - .62 * clamp(reihe(q.x, w.x, 0., .012 / g.x) + reihe(q.y, w.y, 0., .012 / g.y), 0., 1.)); }        // Steinplatten mit schmalen Fugen
  } else f *= .92 + .16 * texture(tRauschen, (vL.xy + vL.zx) * .37).a;               // etwas Staub und Wetter
  if (art == 1 || art == 2) { vec4 t = textureGrad(tBild, vUV, ux, uy); f = mix(f, t.rgb * t.rgb, t.a); if (art == 2) { leucht = vStoff.w / 255. * 2.; } }   // Bild; 2 = leuchtet von selbst
  else if (art == 12) {                                                              // Holz: Maserung entlang der Achse Stoff.w (0 = x, 1 = y, 2 = z)
    int k = int(vStoff.w + .5); vec3 q = k == 0 ? vL : k == 1 ? vL.yzx : vL.zxy, qx = k == 0 ? lx : k == 1 ? lx.yzx : lx.zxy, qy = k == 0 ? ly : k == 1 ? ly.yzx : ly.zxy; vec2 m = vec2(.22, 3.1), h = vec2(q.y + q.z * .7, 0.);
    float g = textureGrad(tRauschen, vec2(q.x * m.x, h.x * m.y), vec2(qx.x * m.x, (qx.y + qx.z * .7) * m.y), vec2(qy.x * m.x, (qy.y + qy.z * .7) * m.y)).a, w = textureGrad(tRauschen, vec2(q.x * .9, h.x * 11.), vec2(qx.x * .9, (qx.y + qx.z * .7) * 11.), vec2(qy.x * .9, (qy.y + qy.z * .7) * 11.)).a; f *= .55 + .62 * g + .36 * w;
  }
  else if (art == 6) { if (textureGrad(tBild, vUV, ux, uy).a < .5) discard; }                    // ausgeschnittene Buchstaben
  else if (art == 4) {                                                               // Gitter aus Stäben: uv in Metern, Stoff.w = Abstand in cm
    float d = vStoff.w * .01, w = (abs(ux.x) + abs(uy.x)) / d; a = reihe(vUV.x / d, w, 0., .16); if (a < .05) discard;
  } else if (art == 5) leucht = vStoff.w / 255.;
#ifdef STUECKE
  else if (art == 8 || art == 9) {                                                   // Feld aus einem Bildraster; welches, sagt jedes Stück selbst
    float nr = floor(vTon.r * 255. + .5) + 256. * floor(vTon.g * 255. + .5); vec2 q = clamp(vUV, 0., 1.), z = vec2(mod(nr, uRaster.x), floor(nr / uRaster.x)), s = vec2(art == 9 ? vTon.b : 1., 1.);
    vec4 t = textureGrad(tBild, (z + (art == 9 ? q * s * .996 + .002 : q * .994 + .003)) / uRaster, ux * s / uRaster, uy * s / uRaster);
    if (art == 9) f = mix(f, vec3(.88, .88, .85), t.r); else { a = clamp((t.a - .5) / max(abs(dFdx(t.a)) + abs(dFdy(t.a)), .02) + .5, 0., 1.); if (a < .06) discard; if (gl_FrontFacing) f = t.rgb * t.rgb / max(t.a, .5); }
  } else if (art == 10 || art == 11) {                                               // Ampellicht: an oder aus
    bool an = ((int(vTon.r * 255. + .5) >> int(vStoff.w + .5)) & 1) == 1; if (art == 11) { vec4 t = textureGrad(tBild, vUV, ux, uy); f = t.rgb * t.rgb; } leucht = an ? 1. : 0.; f *= an ? 1.25 : art == 11 ? .05 : .13;
  }
#endif
  vec2 lk = lichtkarte(vec2(vWelt.x, -vWelt.z)); float hoch = vWelt.y - uBoden, s0 = sonnig(vWelt, G, 1. - smoothstep(-.5, .5, lk.x - 2.)), s = max(dot(N, uSonne), 0.) * s0, glas = glasdach(vWelt);
  if (art == 4) s = max(s, .5 * s0);
  vec3 l = SONNENLICHT * s + (HIMMELSLICHT * (.95 + (N.y > 0. ? .35 : .65) * N.y) + vec3(.165, .150, .125) * (1. - .55 * max(N.y, 0.))) * (.35 + .65 * lk.y) + vec3(.30, .30, .27) * glas * (.55 + .45 * N.y);
  vec3 c = f * l, h = normalize(uSonne - blick); float fr = pow(1. - max(dot(-blick, N), 0.), 4.);
  vec3 um = mix(vec3(.10, .095, .09), himmelsfarbe(reflect(blick, N)), smoothstep(-.25, .25, reflect(blick, N).y)) * mix(1., .55, glas);
  c += glanz * (SONNENLICHT * s0 * pow(max(dot(N, h), 0.), 60.) * .9 + um * (.10 + .75 * fr));
  c = mix(c, f, leucht);
  bild = ausgabe(dunst(c, vWelt)); bild.a = a;
}`;

/** Stoff für ein Ding-Netz. bild: Textur mit Schriften und Tafeln */
export function dingstoff(bild = null, extra = {}) {
  dingstoff.leer ||= (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1); t.needsUpdate = true; return t; })();
  return material(VERTEX, FRAGMENT, { uniforms: { tBild: { value: bild || dingstoff.leer }, uBoden: { value: 0 }, uSchwund: { value: 0 }, uRaster: { value: new THREE.Vector2(...(bild?.raster || [1, 1])) } }, side: THREE.DoubleSide, ...extra });
}

export class Ding {
  constructor(lagen) { this.lagen = lagen; this.p = []; this.n = []; this.f = []; this.s = []; this.u = []; this.i = []; this.m = null; this.farbe('808080'); }

  /** Farbe und Oberfläche für alles, was danach gebaut wird. stoff: Name einer Material-Schicht, leucht 0–1 */
  farbe(h, { glanz = .12, stoff = null, mass = 0, art = 0, leucht = 0, k = 1 } = {}) {
    const lage = stoff ? this.lagen.lagen.indexOf(stoff) : -1, erste = this.lagen ? this.lagen.lagen.indexOf('putz') : 0;
    this.jf = [...hell(h, k), Math.round(glanz * 255)]; this.js = [lage < 0 ? 0 : lage >= erste ? lage - erste + 1 : lage + 101, Math.round((mass || (lage < 0 ? 1 : this.lagen.schichten[lage][0])) * 10), art, Math.round(art === 4 || art === 7 || art >= 10 ? leucht : leucht * 255)]; return this;
  }
  /** alles in tu() wird mit dieser Matrix verschoben und gedreht */
  mit(m, tu) { const alt = this.m; this.m = alt ? alt.clone().multiply(m) : m; tu(); this.m = alt; return this; }
  bei(x, y, z, dreh, tu) { return this.mit(new THREE.Matrix4().makeRotationY(dreh || 0).setPosition(x, y, z), tu); }

  punkt(p, n, u = 0, v = 0) {
    if (this.m) { p = new V(...p).applyMatrix4(this.m).toArray(); n = new V(...n).transformDirection(this.m).toArray(); }
    this.p.push(...p); this.n.push(...n.map((q) => Math.round(q * 127)), 0); this.f.push(...this.jf); this.s.push(...this.js); this.u.push(u, v); return this.p.length / 3 - 1;
  }
  /** vier Ecken gegen den Uhrzeigersinn; uv = [links, unten, rechts, oben] im Bild */
  viereck(a, b, c, d, uv = [0, 0, 1, 1]) {
    const A = new V(...a), n = new V(...b).sub(A).cross(new V(...d).sub(A)); if (n.lengthSq() < 1e-12) n.copy(new V(...c).sub(A).cross(new V(...d).sub(A))); n.normalize(); const N = n.toArray(), [l, u, r, o] = uv;
    const s = this.punkt(a, N, l, u); this.punkt(b, N, r, u); this.punkt(c, N, r, o); this.punkt(d, N, l, o); this.i.push(s, s + 1, s + 2, s, s + 2, s + 3); return this;
  }
  /** ohne: Seiten weglassen, z. B. 'u' (unten) */
  kasten(x0, x1, y0, y1, z0, z1, ohne = '') {
    if (!ohne.includes('v')) this.viereck([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); if (!ohne.includes('h')) this.viereck([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    if (!ohne.includes('r')) this.viereck([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); if (!ohne.includes('l')) this.viereck([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!ohne.includes('o')) this.viereck([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); if (!ohne.includes('u')) this.viereck([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    return this;
  }
  /** Umriss (Liste [seitlich, hoch], gegen den Uhrzeigersinn) entlang eines Weges ziehen. oben: feste Richtung für "hoch" */
  profil(umriss, weg, { oben = [0, 1, 0], zu = true, glatt = false } = {}) {
    const P = weg.map((q) => new V(...q)), O = new V(...oben), ringe = P.map((p, i) => {
      const t = new V().subVectors(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(), r = new V().crossVectors(t, O).normalize(), h = new V().crossVectors(r, t);
      return umriss.map(([a, b]) => p.clone().addScaledVector(r, a).addScaledVector(h, b));
    }), m = umriss.length;
    const mitten = glatt ? ringe.map((r) => r.reduce((s, q) => s.add(q), new V()).multiplyScalar(1 / m)) : null;
    for (let i = 0; i + 1 < ringe.length; i++) for (let k = 0; k < m; k++) {
      const a = ringe[i][k], b = ringe[i][(k + 1) % m], c = ringe[i + 1][(k + 1) % m], d = ringe[i + 1][k];
      if (!glatt) { this.viereck(a.toArray(), b.toArray(), c.toArray(), d.toArray()); continue; }
      const n = (q, j) => q.clone().sub(mitten[j]).normalize().toArray(), s = this.punkt(a.toArray(), n(a, i)); this.punkt(b.toArray(), n(b, i)); this.punkt(c.toArray(), n(c, i + 1)); this.punkt(d.toArray(), n(d, i + 1)); this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
    }
    if (zu) for (const [r, um, e] of [[ringe[0], true, 0], [ringe[ringe.length - 1], false, 1]]) {
      const n = new V().subVectors(P[P.length - 1 - (e ? 0 : P.length - 1)], P[e ? P.length - 2 : 1]).normalize().toArray(), s = r.map((q) => this.punkt(q.toArray(), n))[0];
      const f = THREE.ShapeUtils.triangulateShape(umriss.map((q) => new THREE.Vector2(...q)), []); for (const [x, y, z] of f) this.i.push(...(um ? [s + x, s + z, s + y] : [s + x, s + y, s + z]));
    }
    return this;
  }
  balken(a, b, breit, hoch, o) { return this.profil([[-breit / 2, -hoch / 2], [breit / 2, -hoch / 2], [breit / 2, hoch / 2], [-breit / 2, hoch / 2]], [a, b], o); }
  /** Doppel-T-Träger, Ursprung in der Mitte des Profils */
  static doppelT(h, b, steg = .008, fl = .011) { const s = steg / 2, x = b / 2, y = h / 2, i = y - fl; return [[-x, -y], [x, -y], [x, -i], [s, -i], [s, i], [x, i], [x, y], [-x, y], [-x, i], [-s, i], [-s, -i], [-x, -i]]; }
  rohr(weg, r, n = 8, o = {}) {
    const R = Array.isArray(r) ? r : null, P = weg.map((q) => new V(...q)), ringe = P.map((p, i) => {
      const t = new V().subVectors(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(), x = new V(Math.abs(t.x) > .9 ? 0 : 1, Math.abs(t.x) > .9 ? 1 : 0, 0), y = new V().crossVectors(t, x).normalize(); x.crossVectors(y, t);
      return Array.from({ length: n + 1 }, (_, k) => { const w = k / n * Math.PI * 2, d = x.clone().multiplyScalar(Math.cos(w)).addScaledVector(y, Math.sin(w)); return this.punkt(p.clone().addScaledVector(d, R ? R[i] : r).toArray(), d.toArray()); });
    });
    for (let i = 0; i + 1 < ringe.length; i++) for (let k = 0; k < n; k++) { const a = ringe[i][k], b = ringe[i][k + 1], c = ringe[i + 1][k + 1], d = ringe[i + 1][k]; this.i.push(a, b, c, a, c, d); }
    if (o.zu !== false) for (const e of [0, P.length - 1]) this.scheibe(P[e].toArray(), new V().subVectors(P[e], P[e ? e - 1 : 1]).normalize().toArray(), R ? R[e] : r, n);
    return this;
  }
  scheibe(m, nor, r, n = 16, uv = null) {
    if (r < .002) return this; const N = new V(...nor), x = Math.abs(N.y) > .9 ? new V(1, 0, 0) : new V(0, 1, 0).cross(N).normalize(), y = new V().crossVectors(N, x), M = new V(...m), z = this.punkt(m, nor, uv ? (uv[0] + uv[2]) / 2 : 0, uv ? (uv[1] + uv[3]) / 2 : 0);
    for (let k = 0; k <= n; k++) { const w = k / n * Math.PI * 2, c = Math.cos(w), s = Math.sin(w); this.punkt(M.clone().addScaledVector(x, c * r).addScaledVector(y, s * r).toArray(), nor, uv ? uv[0] + (uv[2] - uv[0]) * (.5 + c / 2) : 0, uv ? uv[1] + (uv[3] - uv[1]) * (.5 + s / 2) : 0); if (k) this.i.push(z, z + k, z + k + 1); }
    return this;
  }
  /** Drehteil um die senkrechte Achse: Liste [Radius, Höhe] von unten nach oben */
  dreh(form, n = 16, x = 0, z = 0) {
    for (let j = 0; j + 1 < form.length; j++) {
      const [r0, y0] = form[j], [r1, y1] = form[j + 1]; if (r0 < 1e-4 && r1 < 1e-4) continue; const l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = -(r1 - r0) / l; let s = -1;
      for (let k = 0; k <= n; k++) { const w = k / n * Math.PI * 2, c = Math.cos(w), q = Math.sin(w), N = [c * nr, ny, q * nr], a = this.punkt([x + c * r0, y0, z + q * r0], N); this.punkt([x + c * r1, y1, z + q * r1], N); if (k) this.i.push(s, s + 1, a + 1, s, a + 1, a); s = a; }
    }
    return this;
  }
  kugel(m, r, n = 12) { const [a, b, c] = Array.isArray(r) ? r : [r, r, r], z = n >> 1, s = this.p.length / 3; for (let j = 0; j <= z; j++) for (let k = 0; k <= n; k++) { const h = j / z * Math.PI, w = k / n * Math.PI * 2, d = new V(Math.sin(h) * Math.cos(w), -Math.cos(h), Math.sin(h) * Math.sin(w)); this.punkt([m[0] + d.x * a, m[1] + d.y * b, m[2] + d.z * c], new V(d.x / a, d.y / b, d.z / c).normalize().toArray()); }
    for (let j = 0; j < z; j++) for (let k = 0; k < n; k++) { const q = s + j * (n + 1) + k; this.i.push(q, q + n + 1, q + n + 2, q, q + n + 2, q + 1); } return this; }
  /** Bildtafel: Mitte, Richtung der Vorderseite (Drehung um y; 0 = nach +z), Breite, Höhe, Feld [links, unten, rechts, oben] im Bild */
  tafel(m, dreh, b, h, uv, tiefe = 0) { const c = Math.cos(dreh), s = Math.sin(dreh), q = (x, y, z = tiefe) => [m[0] + x * c + z * s, m[1] + y, m[2] - x * s + z * c]; this.viereck(q(-b / 2, -h / 2), q(b / 2, -h / 2), q(b / 2, h / 2), q(-b / 2, h / 2), uv); return this; }

  get ecken() { return this.p.length / 3; }
  fertig() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Int8BufferAttribute(this.n, 4, true)); g.setAttribute('aFarbe', new THREE.Uint8BufferAttribute(this.f, 4, true));
    g.setAttribute('aStoff', new THREE.Uint8BufferAttribute(this.s, 4, false)); g.setAttribute('aUV', new THREE.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

/** Bildbogen: ein Zeichenblatt, auf dem viele Schilder und Tafeln nebeneinander liegen. feld() gibt die Bildkoordinaten zurück */
export class Bogen {
  constructor(b = 1024, h = 1024) { this.c = document.createElement('canvas'); this.c.width = b; this.c.height = h; this.g = this.c.getContext('2d'); this.x = this.y = 2; this.zeile = 0; }
  feld(b, h, male) {
    if (this.x + b + 4 > this.c.width) { this.x = 2; this.y += this.zeile + 4; this.zeile = 0; } if (this.y + h > this.c.height) throw new Error('Bildbogen ist voll'); const { x, y, g } = this;
    g.save(); g.beginPath(); g.rect(x - 1, y - 1, b + 2, h + 2); g.clip(); g.translate(x, y); g.textAlign = 'center'; g.textBaseline = 'middle'; male(g, b, h); g.restore(); this.x += b + 4; this.zeile = Math.max(this.zeile, h);
    const W = this.c.width, H = this.c.height; return [(x + .5) / W, (y + h - .5) / H, (x + b - .5) / W, (y + .5) / H];
  }
  textur() { const t = new THREE.CanvasTexture(this.c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }
}
