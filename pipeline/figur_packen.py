"""Packt eine Figur (Ausgabe von figur_lesen.cjs) klein: Netz, Knochen und Bewegungen in eine Datei, alle Bilder in ein Sammelbild.

Aufruf: python3 figur_packen.py figur.json texturordner/präfix zielname        z. B. m10.json …/m024 figur"""
import json, sys
import numpy as np
from PIL import Image
from gebiet import WEB
from packen import schreibe

quelle, bilder, ziel = sys.argv[1:4]
d = json.load(open(quelle))
matrix = lambda a: np.array(a, float).reshape(4, 4).T                  # three.js speichert spaltenweise
S, S1 = np.diag([0.01, 0.01, 0.01, 1]), np.diag([100, 100, 100, 1.0])   # Zentimeter → Meter
M, bind = matrix(d["matrix"]), matrix(d["bind"])

pos = np.array(d["position"]).reshape(-1, 3)
pos = (np.c_[pos, np.ones(len(pos))] @ (S @ M).T)[:, :3]
nor = np.array(d["normal"]).reshape(-1, 3) @ M[:3, :3].T
nor /= np.linalg.norm(nor, axis=1)[:, None]
uv = np.array(d["uv"]).reshape(-1, 2)
print("Größe", np.round(pos.min(0), 2), np.round(pos.max(0), 2), "| UV", np.round(uv.min(0), 3), np.round(uv.max(0), 3))

# Sammelbild 1536 × 1024: links Körper, rechts oben Kopf, rechts unten Haare (mit Durchsichtigkeit)
flaechen = {"body": (0, 0, 1024), "head": (1024, 0, 512), "opacity": (1024, 512, 512)}
atlas = Image.new("RGBA", (1536, 1024))
teil = np.array(d["teil"])
neu = np.zeros_like(uv)
for i, name in enumerate(d["material"]):
    x, y, n = flaechen[name.split("_")[-1]]
    b = Image.open(f"{bilder}_{name.split('_')[-1]}_color.tga").convert("RGBA")
    atlas.paste(b.resize((n, n), Image.LANCZOS), (x, y))
    m = teil == i
    neu[m] = np.c_[(x + 0.5 + np.clip(uv[m, 0], 0, 1) * (n - 1)) / 1536, (y + 0.5 + (1 - np.clip(uv[m, 1], 0, 1)) * (n - 1)) / 1024]
atlas.save(WEB / f"{ziel}.webp", quality=84, method=6)

knochen = d["knochen"]
inv = np.array([(S @ matrix(k["inv"]) @ bind @ np.linalg.inv(M) @ S1).T.ravel() for k in knochen], np.float32)
ruhe = np.array([k["ruhe"] for k in knochen], np.float32)
assert np.allclose(ruhe[:, 7:], 1, atol=1e-2)
ruhe[:, :3] *= 0.01

gew = np.array(d["skinWeight"]).reshape(-1, 4)
gew = np.round(gew / gew.sum(1, keepdims=True) * 255).astype(int)
gew[:, 0] += 255 - gew.sum(1)
clips, start = [], 0
quats, orte = [], []
for name, c in d["clips"].items():
    q, o = np.array(c["bilder"]), np.array(c["orte"]) * 0.01
    if name == "sitzen":
        q, o = q[:1], o[:1]
    n = len(q)
    if n > 1:                                                          # Vorwärtsbewegung herausnehmen: läuft auf der Stelle
        weg = o[-1, 2] - o[0, 2]
        o[:, 2] -= np.linspace(0, weg, n)
    else:
        weg = 0
    o[:, 2] -= o[:, 2].mean(); o[:, 0] -= o[:, 0].mean()
    clips.append(dict(name=name, start=start, bilder=n, dauer=round(c["dauer"], 4), weg=round(float(weg), 3)))
    start += n
    quats.append(q); orte.append(o)
q = np.concatenate(quats)
schreibe(WEB / f"{ziel}.bin", dict(
    pos=np.round(pos * 10000).astype(np.int16).ravel(), nor=np.round(nor * 127).astype(np.int8).ravel(), uv=np.round(neu * 65535).astype(np.uint16).ravel(),
    knr=np.array(d["skinIndex"], np.uint8), gew=gew.astype(np.uint8).ravel(), idx=np.array(d["index"], np.uint16), inv=inv.ravel(), ruhe=ruhe[:, :7].ravel(),
    quat=np.round(q * 32767).astype(np.int16).ravel(), ort=np.concatenate(orte).astype(np.float32).ravel()),
    eltern=[k["eltern"] for k in knochen], namen=[k["name"].replace("Bip01_", "") for k in knochen], clips=clips)
print(clips)
