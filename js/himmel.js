// Himmel mit Sonne und ruhigen Wolken. Wird als Erstes gezeichnet, alles andere kommt davor.
import * as THREE from '../bibliothek/three.module.min.js';
import { material } from './gemeinsam.js';

export function baueHimmel() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = material(/* glsl */`
uniform mat4 uRichtung;
out vec3 vR;
void main(){ vec4 a = uRichtung * vec4(position.xy, 1., 1.); vR = a.xyz / a.w; gl_Position = vec4(position.xy, 1., 1.); }`, /* glsl */`
in vec3 vR;
float wolke(vec2 p){
  float s = 0., g = .5;
  for (int i = 0; i < 4; i++) { s += texture(tRauschen, p).a * g; p = p * 2.13 + .17; g *= .5; }
  return s;
}
void main(){
  vec3 r = normalize(vR - cameraPosition);
  vec3 c = himmelsfarbe(r);
  float s = max(dot(r, uSonne), 0.);
  c += vec3(1., .93, .8) * smoothstep(.99965, .99985, s) * 3.;
  if (r.y > .01) {
    vec2 p = r.xz / (r.y + .09) * .055 + uZeit * .00012;
    float w = smoothstep(.50, .70, wolke(p)) * smoothstep(.01, .22, r.y);
    float dick = smoothstep(.50, .78, wolke(p + uSonne.xz * .012));
    c = mix(c, mix(vec3(1., .985, .96), vec3(.66, .71, .78), dick * .75), w * .8);
  }
  c = mix(c, vec3(.075, .075, .066), smoothstep(-.02, -.10, r.y));          // unter dem Horizont Bodenfarbe: falls irgendwo ein Haarriss bleibt, blitzt kein Himmel durch
  bild = ausgabe(c);
}`, { uniforms: { uRichtung: { value: new THREE.Matrix4() } }, depthTest: false, depthWrite: false });
  const netz = new THREE.Mesh(g, m);
  netz.frustumCulled = false; netz.renderOrder = -10;
  netz.layers.set(1);
  netz.onBeforeRender = (r, s, kamera) => m.uniforms.uRichtung.value.multiplyMatrices(kamera.matrixWorld, kamera.projectionMatrixInverse);
  return netz;
}

// Kleine nahtlos wiederholbare Struktur-Textur, wird beim Start berechnet:
// rot = feines Korn, grün = Grasbüschel, blau = Pflastersteine, alpha = weiche Wolken
export function baueRauschen() {
  const N = 256, daten = new Uint8Array(N * N * 4);
  let saat = 7;
  const zufall = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
  const wolken = (stufen, start) => {
    const a = new Float32Array(N * N);
    let g = 1, summe = 0;
    for (let s = 0, z = start; s < stufen; s++, z *= 2, g *= .55) {
      const r = Float32Array.from({ length: z * z }, zufall);
      summe += g;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x / N * z, fy = y / N * z, i = Math.floor(fx), j = Math.floor(fy);
        let u = fx - i, v = fy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const i1 = (i + 1) % z, j1 = (j + 1) % z;
        a[y * N + x] += g * ((r[j * z + i] * (1 - u) + r[j * z + i1] * u) * (1 - v) + (r[j1 * z + i] * (1 - u) + r[j1 * z + i1] * u) * v);
      }
    }
    // auf Mittelwert 0,5 und gleichmäßige Streuung bringen
    let m = 0, q = 0;
    for (const w of a) m += w; m /= a.length;
    for (const w of a) q += (w - m) ** 2; q = Math.sqrt(q / a.length);
    return a.map((w) => .5 + (w - m) / q * .17);
  };
  const korn = wolken(3, 64), gras = wolken(4, 16), weich = wolken(5, 4);
  const S = 16, R = 16;                           // Pflaster: 16 Reihen, jede zweite versetzt
  const hell = Float32Array.from({ length: S * R }, () => .47 + zufall() * .16);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const reihe = Math.floor(y / N * R), sx = x / N * S + (reihe % 2) * .5, st = Math.floor(sx) % S;
    const a = Math.abs(sx - Math.floor(sx) - .5) * 2, b = Math.abs(y / N * R - reihe - .5) * 2;
    const rand = Math.max(0, Math.hypot(Math.max(0, a - .62), Math.max(0, b - .62)) / .38);
    const stein = rand > .72 ? .2 : hell[reihe * S + st] + .06 * (1 - rand);
    const i = y * N + x;
    const byte = (w) => Math.max(0, Math.min(255, Math.round(w * 255)));
    daten[i * 4] = byte(korn[i]); daten[i * 4 + 1] = byte(gras[i]); daten[i * 4 + 2] = byte(stein); daten[i * 4 + 3] = byte(weich[i]);
  }
  const t = new THREE.DataTexture(daten, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
