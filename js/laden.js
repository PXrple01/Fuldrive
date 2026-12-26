// Lädt die vorbereiteten Dateien aus dem Ordner "daten" und meldet dabei den echten Fortschritt.

export async function ladeDateien(namen, melde) {
  const { groessen, pakete } = await (await fetch('daten/liste.json')).json();
  const gesamt = namen.reduce((s, n) => s + groessen[n], 0);
  let da = 0;
  const lade = async (name) => {
    const antwort = await fetch('daten/' + name);
    if (!antwort.ok) throw new Error(name + ' fehlt (' + antwort.status + ')');
    const leser = antwort.body.getReader();
    const teile = [];
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      teile.push(value);
      da += value.length;
      melde(Math.min(1, da / gesamt), da, gesamt);
    }
    return new Blob(teile);
  };
  const fertig = await Promise.all(namen.map(lade));
  return { dateien: Object.fromEntries(namen.map((n, i) => [n, fertig[i]])), pakete };
}

// Eigenes kleines Format: Verzeichnis (JSON) + Zahlenreihen, siehe pipeline/packen.py
const TYPEN = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, int32: Int32Array, uint32: Uint32Array, float32: Float32Array };

export async function entpacke(blob) {
  const strom = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  const puffer = await new Response(strom).arrayBuffer();
  const laenge = new DataView(puffer).getUint32(0, true);
  const kopf = JSON.parse(new TextDecoder().decode(new Uint8Array(puffer, 4, laenge)));
  const felder = {};
  for (const f of kopf.felder) felder[f.name] = new TYPEN[f.typ](puffer, 4 + laenge + f.start, f.anzahl);
  return { meta: kopf.meta, ...felder };
}

// Bild laden, ohne dass der Browser die Farben verändert
export const alsBild = (blob) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
