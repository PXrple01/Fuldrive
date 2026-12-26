// Liest eine Figur und ihre Bewegungen aus der freien "Microsoft Rocketbox"-Sammlung (MIT-Lizenz) und schreibt sie als JSON.
// Aufruf: node figur_lesen.cjs <ordner mit fbx-dateien und three/> <figur.fbx> <ziel.json> name=bewegung.fbx ...
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const [, , ordner, figur, ziel, ...bewegungen] = process.argv;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script><body>'); }
  fs.readFile(path.join(ordner, u), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': /js$/.test(u) ? 'text/javascript' : 'application/octet-stream' }); r.end(d); });
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const b = await chromium.launch(), p = await b.newPage();
  p.on('pageerror', (e) => console.log('FEHLER', e.message));
  await p.goto(`http://localhost:${srv.address().port}/`);
  const aus = await p.evaluate(async ([figur, bewegungen]) => {
    const THREE = await import('three'), { FBXLoader } = await import('/three/examples/jsm/loaders/FBXLoader.js'), { mergeVertices } = await import('/three/examples/jsm/utils/BufferGeometryUtils.js');
    const L = new FBXLoader(), g = await L.loadAsync('/' + figur);
    let netz = null; g.traverse((o) => { if (o.isSkinnedMesh) netz = o; });
    g.updateMatrixWorld(true);
    // Gesichtsknochen bewegen sich hier nicht: sie werden dem Kopf zugeschlagen
    const alle = netz.skeleton.bones, behalten = (n) => /^Bip01(_(Pelvis|Spine\d?|Neck|Head|[LR]_(Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe0|Finger\d+)))?$/.test(n);
    const wurzel = g.getObjectByName('Bip01'), knochen = [];
    (function geh(o) { if (o.isBone && behalten(o.name)) knochen.push(o); o.children.forEach(geh); })(wurzel);
    const nr = new Map(knochen.map((k, i) => [k, i])), umsetzen = alle.map((k) => { while (!nr.has(k)) k = k.parent; return nr.get(k); });
    const geo = mergeVertices(netz.geometry.index ? netz.geometry.toNonIndexed() : netz.geometry.clone().deleteAttribute('uv1'), 1e-4);
    const inv = knochen.map((k) => { const i = alle.indexOf(k); return i >= 0 ? netz.skeleton.boneInverses[i].toArray() : new THREE.Matrix4().copy(k.matrixWorld).invert().multiply(netz.matrixWorld).toArray(); });
    const material = [].concat(netz.material).map((m) => m.name);
    const teil = new Uint8Array(geo.attributes.position.count);
    for (const q of geo.groups) for (let i = q.start; i < q.start + q.count; i++) teil[geo.index.getX(i)] = q.materialIndex;
    const ruhe = knochen.map((k) => [...k.position.toArray(), ...k.quaternion.toArray(), ...k.scale.toArray()]);
    const clips = {};
    for (const b of bewegungen) {
      const [name, datei] = b.split('='), a = await L.loadAsync('/' + datei), clip = a.animations[0];
      clip.tracks = clip.tracks.filter((t) => /quaternion$/.test(t.name) || /^Bip01\.position$/.test(t.name));
      const m = new THREE.AnimationMixer(g); m.clipAction(clip).play();
      const n = Math.round(clip.duration * 30), bilder = [], orte = [];
      for (let i = 0; i <= n; i++) { m.setTime(Math.min(clip.duration - 1e-4, i / 30)); bilder.push(knochen.map((k) => k.quaternion.toArray())); orte.push(knochen[0].position.toArray()); }
      clips[name] = { dauer: clip.duration, bilder, orte }; m.stopAllAction();
      knochen.forEach((k, i) => { k.position.fromArray(ruhe[i]); k.quaternion.fromArray(ruhe[i], 3); });
    }
    const f = (a) => Array.from(a.array);
    return { material, teil: Array.from(teil), position: f(geo.attributes.position), normal: f(geo.attributes.normal), uv: f(geo.attributes.uv), index: Array.from(geo.index.array),
      skinIndex: f(geo.attributes.skinIndex).map((i) => umsetzen[i] ?? 0), skinWeight: f(geo.attributes.skinWeight), matrix: netz.matrixWorld.toArray(), bind: netz.bindMatrix.toArray(),
      knochen: knochen.map((k, i) => ({ name: k.name, eltern: nr.has(k.parent) ? nr.get(k.parent) : -1, vater: k.parent.name, ruhe: ruhe[i], inv: inv[i] })), clips };
  }, [figur, bewegungen]);
  fs.writeFileSync(ziel, JSON.stringify(aus));
  console.log('Ecken', aus.position.length / 3, 'Dreiecke', aus.index.length / 3, 'Knochen', aus.knochen.length, 'Material', aus.material.join(), 'erste Knochen', aus.knochen.slice(0, 8).map((k) => k.name + '<' + k.vater).join(' '));
  for (const [n, c] of Object.entries(aus.clips)) { const a = c.orte[0], z = c.orte[c.orte.length - 1]; console.log(n, c.dauer.toFixed(3), 's', c.bilder.length, 'Bilder, Weg', a.map((v, i) => (z[i] - v).toFixed(1)).join(' '), 'Start', a.map((v) => v.toFixed(1)).join(' ')); }
  await b.close(); srv.close();
})();
