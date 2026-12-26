// Macht aus den Figuren einfachere Fassungen für die Ferne (Bibliothek "meshoptimizer", MIT-Lizenz).
// Aufruf: node leute_vereinfachen.cjs <rein.json> <raus.json>     rein = [{ pos, attr, idx, ziele: [Anteil…] }]
const fs = require('fs'), { MeshoptSimplifier: M } = require(process.env.MESHOPT || 'meshoptimizer');
(async () => {
  await M.ready; const aus = [];
  for (const { pos, attr, idx, ziele } of JSON.parse(fs.readFileSync(process.argv[2]))) {
    const P = Float32Array.from(pos), A = Float32Array.from(attr), I = Uint32Array.from(idx), stufen = [];
    for (const z of ziele) { const n = Math.floor(I.length * z / 3) * 3, [l, fehler] = M.simplifyWithAttributes(I, P, 3, A, 5, [.35, .35, .35, .8, .8], null, n, .25, ['Prune']); stufen.push({ idx: Array.from(l), fehler: +fehler.toFixed(4) }); }
    aus.push(stufen);
  }
  fs.writeFileSync(process.argv[3], JSON.stringify(aus));
})().catch((e) => { console.error(e); process.exit(1); });
