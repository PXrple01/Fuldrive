// Materialbilder (Asphalt, Pflaster, Rasen, Putz, Dachziegel …) als Stapel auf die Grafikkarte laden.
import * as THREE from '../bibliothek/three.module.min.js';

const BODEN = 32;                                 // so viele Lagen gehören zum Boden, der Rest zu Wänden und Dächern

// Datei: Anzahl, Längen, dann die WebP-Bilder hintereinander
async function bilder(blob) {
  const p = await blob.arrayBuffer(), n = new DataView(p).getUint32(0, true), l = new Uint32Array(p, 4, n), aus = []; let s = 4 + n * 4;
  for (const k of l) { aus.push(new Blob([new Uint8Array(p, s, k)], { type: 'image/webp' })); s += k; }
  return aus;
}

function stapel(renderer, liste, N, farbe, anisotropie) {
  const gl = renderer.getContext(), S = Math.log2(N) + 1, t = gl.createTexture(), A = gl.TEXTURE_2D_ARRAY; renderer.resetState();
  gl.bindTexture(A, t); gl.texStorage3D(A, S, farbe ? gl.SRGB8_ALPHA8 : gl.RGBA8, N, N, liste.length);
  gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(A, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(anisotropie, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const fertig = () => {
    const h = new THREE.DataArrayTexture(null, N, N, liste.length), eig = renderer.properties.get(h); eig.__webglTexture = t; eig.__webglInit = true; eig.__version = h.version; return h;
  };
  return { t, gl, fertig };
}

export async function ladeStoffe(renderer, dStoffe, dRelief, klein, anisotropie = 8) {
  const [a, b] = await Promise.all([bilder(dStoffe), bilder(dRelief)]), aus = {}, opt = { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' };
  for (const [name, liste, N, farbe] of [['tStoff', a.slice(0, BODEN), klein ? 512 : 1024, true], ['tRelief', b.slice(0, BODEN), klein ? 256 : 512, false], ['tBau', a.slice(BODEN), klein ? 512 : 1024, true], ['tBauRelief', b.slice(BODEN), klein ? 256 : 512, false]]) {
    const bm = await Promise.all(liste.map((x) => createImageBitmap(x, N === 256 ? { ...opt, resizeWidth: 256, resizeHeight: 256, resizeQuality: 'medium' } : opt)));
    const { t, gl, fertig } = stapel(renderer, liste, N, farbe, anisotropie); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    bm.forEach((x, i) => { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, N, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, x); x.close(); });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY); renderer.resetState(); aus[name] = fertig();
  }
  return aus;
}

// Drei Farbfelder (Natur, Pflaster, Straße) als Stapel: liefern nur den weichen Farbton
export async function ladeFarben(renderer, blobs) {
  const bm = await Promise.all(blobs.map((x) => createImageBitmap(x, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))), gl = renderer.getContext(), A = gl.TEXTURE_2D_ARRAY, t = gl.createTexture(), B = bm[0].width, H = bm[0].height; renderer.resetState();
  gl.bindTexture(A, t); gl.texStorage3D(A, 1, gl.RGBA8, B, H, bm.length);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(A, k, v);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); bm.forEach((x, i) => { gl.texSubImage3D(A, 0, 0, 0, i, B, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, x); x.close(); }); renderer.resetState();
  const h = new THREE.DataArrayTexture(null, B, H, bm.length), eig = renderer.properties.get(h); eig.__webglTexture = t; eig.__webglInit = true; eig.__version = h.version; return h;
}
