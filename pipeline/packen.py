"""Kleines Dateiformat für den Browser: ein Verzeichnis (JSON) und dahinter die Zahlenreihen, alles gzip-gepackt.

Aufbau: 4 Byte Länge | JSON {"meta":…, "felder":[{name, typ, start, anzahl}]} | Zahlenreihen"""
import gzip, json, struct
import numpy as np

TYPEN = {"int8": "i1", "uint8": "u1", "int16": "i2", "uint16": "u2", "int32": "i4", "uint32": "u4", "float32": "f4"}


def schreibe(pfad, felder, **meta):
    koerper, liste, start = [], [], 0
    for name, a in felder.items():
        a = np.ascontiguousarray(a).ravel()
        assert a.dtype.name in TYPEN, a.dtype
        roh = a.astype("<" + TYPEN[a.dtype.name]).tobytes()
        roh += b"\0" * (-len(roh) % 4)          # auf 4 Byte auffüllen, das verlangt der Browser
        liste.append({"name": name, "typ": a.dtype.name, "start": start, "anzahl": int(a.size)})
        koerper.append(roh)
        start += len(roh)
    kopf = json.dumps({"meta": meta, "felder": liste}, separators=(",", ":")).encode()
    kopf += b" " * (-(len(kopf) + 4) % 4)
    daten = struct.pack("<I", len(kopf)) + kopf + b"".join(koerper)
    pfad.parent.mkdir(parents=True, exist_ok=True)
    pfad.write_bytes(gzip.compress(daten, 9, mtime=0))
    print(f"{pfad.name}: {len(daten) / 1e6:.1f} MB, gepackt {pfad.stat().st_size / 1e6:.2f} MB")
