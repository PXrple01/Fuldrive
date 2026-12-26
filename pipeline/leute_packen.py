"""Packt alle Passanten (Ausgaben von figur_lesen.cjs) in eine Datei: 23 Knochen statt 53, drei Genauigkeitsstufen, gemeinsame Bewegungen.

Aufruf: python3 leute_packen.py <ordner mit den JSON-Dateien> <ordner mit den Rocketbox-Bildern> …      Figuren: Microsoft Rocketbox (MIT-Lizenz)"""
import json, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
from gebiet import WEB
from packen import schreibe

ordner, bilder = Path(sys.argv[1]), [Path(p) for p in sys.argv[2:]]
# Die letzte Figur ist die Spielfigur: Sie wird nur gebraucht, wenn man hinfällt
LEUTE = ["Female_Adult_01", "Female_Adult_05", "Female_Adult_09", "Female_Adult_12", "Female_Adult_17", "Business_Female_04", "Male_Adult_02", "Male_Adult_08", "Male_Adult_12", "Male_Adult_17", "Male_Adult_18",
         "Business_Male_03", "Construction_Male_08", "Medical_Male_02", "Male_Adult_10"]
KNOCHEN = ["Bip01", "Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head", "L_Clavicle", "L_UpperArm", "L_Forearm", "L_Hand", "R_Clavicle", "R_UpperArm", "R_Forearm", "R_Hand",
           "L_Thigh", "L_Calf", "L_Foot", "L_Toe0", "R_Thigh", "R_Calf", "R_Foot", "R_Toe0"]
# Bewegungen: Name -> (von, bis in Sekunden, Bilder pro Sekunde, hin und zurück abspielen)
CLIPS = dict(stehen=(0, 9, 15, 0), gehen=(0, 9, 30, 0), gehen2=(0, 9, 30, 0), laufen=(0, 9, 30, 0), rennen=(0, 9, 30, 0), telefon=(5, 13, 12, 1), reden=(4, 13, 12, 1), schimpfen=(3, 11, 15, 1), aufstehen=(0, 9, 15, 0), humpeln=(0, 9, 20, 0), sitzen=(3, 8, 8, 1))
matrix = lambda a: np.array(a, float).reshape(4, 4).T
S, S1 = np.diag([0.01, 0.01, 0.01, 1]), np.diag([100, 100, 100, 1.0])
kurz = lambda n: n.replace("Bip01_", "")


def dreh(q):                                                            # Quaternion (x, y, z, w) -> Drehmatrix
    x, y, z, w = np.asarray(q, float) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quat(R):                                                            # Drehmatrix -> Quaternion
    w = np.sqrt(max(0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    if w > 1e-3:
        q = [(R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w), w]
    else:
        i = int(np.argmax(np.diag(R))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(max(1e-12, 1 + R[i, i] - R[j, j] - R[k, k])) * 2
        q = [0, 0, 0, (R[k, j] - R[j, k]) / s]; q[i] = s / 4; q[j] = (R[j, i] + R[i, j]) / s; q[k] = (R[k, i] + R[i, k]) / s
    return np.array(q) / np.linalg.norm(q)


def sammelbild(nr, materialien):                                        # 1152 × 768: links Körper, rechts Kopf und Haare oder Helm
    atlas = Image.new("RGBA", (1152, 768))
    for mat in materialien:
        x, y, n = PLATZ[mat.split("_")[-1]]; b = Image.open(sorted(p for o in bilder for p in o.rglob(f"{mat}_color*.tga"))[0]).convert("RGBA")
        if n == 768 or mat.endswith("head"):
            b.putalpha(255)
        atlas.paste(b.resize((n, n), Image.LANCZOS), (x, y))
    atlas.save(WEB / "leute" / f"{nr}.webp", quality=80, method=4)


PLATZ = dict(body=(0, 0, 768), head=(768, 0, 384), opacity=(768, 384, 384), helmet=(768, 384, 384))
(WEB / "leute").mkdir(exist_ok=True)
helfer = ProcessPoolExecutor(4); auftraege = []
clips = {g: json.load(open(ordner / f"clips_{g}.json")) for g in "mf"}
felder = {k: [] for k in ("pos", "nor", "uv", "knr", "gew", "idx")}
koepfe, rein, netze = [], [], []
for nr, name in enumerate(LEUTE):
    d = json.load(open(ordner / f"{name}.json"))
    g = "f" if "Female" in name else "m"
    M, bind = matrix(d["matrix"]), matrix(d["bind"])
    pos = np.array(d["position"]).reshape(-1, 3); pos = (np.c_[pos, np.ones(len(pos))] @ (S @ M).T)[:, :3]
    nor = np.array(d["normal"]).reshape(-1, 3) @ M[:3, :3].T; nor /= np.linalg.norm(nor, axis=1)[:, None]
    uv = np.array(d["uv"]).reshape(-1, 2)
    kn = d["knochen"]; namen = [kurz(k["name"]) for k in kn]
    inv = [S @ matrix(k["inv"]) @ bind @ np.linalg.inv(M) @ S1 for k in kn]
    ruhe = np.array([k["ruhe"] for k in kn]); ruhe[:, :3] *= .01

    # Finger leicht gekrümmt wie beim entspannten Stehen, danach hängen sie fest an der Hand
    c = clips[g]; cn = [kurz(k["name"]) for k in c["knochen"]]; bild = c["clips"]["stehen"]["bilder"][0]
    welt = [None] * len(kn)
    for i, k in enumerate(kn):
        m = np.eye(4); m[:3, :3] = dreh(bild[cn.index(namen[i])]); m[:3, 3] = ruhe[i, :3]
        welt[i] = m if k["eltern"] < 0 else welt[k["eltern"]] @ m
    skin = [w @ i for w, i in zip(welt, inv)]
    zu, biege = [], []
    for i, n in enumerate(namen):
        if "Finger" in n:
            h = namen.index(n[0] + "_Hand"); zu.append(KNOCHEN.index(n[0] + "_Hand")); biege.append(np.linalg.inv(skin[h]) @ skin[i])
        else:
            zu.append(KNOCHEN.index(n)); biege.append(np.eye(4))
    zu, biege = np.array(zu), np.array(biege)
    si, sw = np.array(d["skinIndex"]).reshape(-1, 4), np.array(d["skinWeight"]).reshape(-1, 4)
    sw = sw / sw.sum(1, keepdims=True)
    B = (biege[si] * sw[..., None, None]).sum(1)
    pos = np.einsum("nij,nj->ni", B, np.c_[pos, np.ones(len(pos))])[:, :3]
    nor = np.einsum("nij,nj->ni", B[:, :3, :3], nor); nor /= np.linalg.norm(nor, axis=1)[:, None]
    voll = np.zeros((len(pos), len(KNOCHEN)))
    for j in range(4):
        np.add.at(voll, (np.arange(len(pos)), zu[si[:, j]]), sw[:, j])
    best = np.argsort(-voll, axis=1)[:, :4]; gew = np.take_along_axis(voll, best, 1); gew = np.round(gew / gew.sum(1, keepdims=True) * 255).astype(int); gew[:, 0] += 255 - gew.sum(1)

    auftraege.append(helfer.submit(sammelbild, nr, d["material"]))
    teil, neu = np.array(d["teil"]), np.zeros_like(uv)
    for i, mat in enumerate(d["material"]):
        x, y, n = PLATZ[mat.split("_")[-1]]; m = teil == i
        neu[m] = np.c_[(x + .5 + np.clip(uv[m, 0], 0, 1) * (n - 1)) / 1152, (y + .5 + (1 - np.clip(uv[m, 1], 0, 1)) * (n - 1)) / 768]

    nur = [namen.index(n) for n in KNOCHEN]; eltern = [-1 if kn[i]["eltern"] < 0 else KNOCHEN.index(namen[kn[i]["eltern"]]) for i in nur]
    if nr:
        assert eltern == ELTERN, name
    ELTERN = eltern
    lage = np.linalg.inv(np.array([inv[i] for i in nur]))               # Grundhaltung: Ort und Drehung jedes Knochens
    netze.append(dict(pos=pos, nor=nor, uv=neu, knr=best, gew=gew, grund=np.array([[*quat(m[:3, :3]), *m[:3, 3]] for m in lage]), ruhe=np.array([ruhe[i, :3] for i in nur])))
    rein.append(dict(pos=np.round(pos, 5).ravel().tolist(), attr=np.round(np.c_[nor, neu], 5).ravel().tolist(), idx=d["index"], ziele=[.38, .11]))
    koepfe.append(dict(name=name, frau=int(g == "f"), hoch=round(float(pos[:, 1].max()), 3)))

(ordner / "rein.json").write_text(json.dumps(rein))
subprocess.run(["node", str(Path(__file__).with_name("leute_vereinfachen.cjs")), str(ordner / "rein.json"), str(ordner / "raus.json")], check=True)
ecke = start = 0
for k, n, r, stufen in zip(koepfe, netze, rein, json.load(open(ordner / "raus.json"))):
    k["ecke"], k["ecken"], k["stufen"] = ecke, len(n["pos"]), []
    # Ecken so sortieren, dass die einfachen Fassungen vorn liegen und zusammenhängen
    folge = np.array(stufen[1]["idx"] + stufen[0]["idx"] + r["idx"]); _, erst = np.unique(folge, return_index=True); ordnung = folge[np.sort(erst)]; um = np.zeros(len(n["pos"]), int); um[ordnung] = np.arange(len(ordnung)); k["ecken"] = len(ordnung)
    for i in (r["idx"], stufen[0]["idx"], stufen[1]["idx"]):
        k["stufen"].append([start, len(i)]); felder["idx"].append(um[np.array(i)].astype(np.uint16)); start += len(i)
    felder["pos"].append(np.round(n["pos"][ordnung] * 10000).astype(np.int16).ravel()); felder["nor"].append(np.round(n["nor"][ordnung] * 127).astype(np.int8).ravel()); felder["uv"].append(np.round(n["uv"][ordnung] * 65535).astype(np.uint16).ravel())
    felder["knr"].append(n["knr"][ordnung].astype(np.uint8).ravel()); felder["gew"].append(n["gew"][ordnung].astype(np.uint8).ravel()); ecke += len(ordnung)
    print("%-22s %4.2f m  Dreiecke %5d %5d %4d  Fehler %.3f %.3f" % (k["name"], k["hoch"], len(r["idx"]) / 3, len(stufen[0]["idx"]) / 3, len(stufen[1]["idx"]) / 3, stufen[0]["fehler"], stufen[1]["fehler"]))

liste, quats, orte, bild = [], [], [], 0
for g in "mf":
    c = clips[g]; cn = [kurz(k["name"]) for k in c["knochen"]]; nur = [cn.index(n) for n in KNOCHEN]; h0 = c["knochen"][0]["ruhe"][1]
    for name, roh in c["clips"].items():
        von, bis, fps, pendeln = CLIPS[name]; bis = min(bis, roh["dauer"]); q, o = np.array(roh["bilder"])[:, nur], np.array(roh["orte"]) * .01
        n = max(2, round((bis - von) * fps) + 1); t = np.linspace(von, bis, n) * 30; a = np.clip(np.floor(t).astype(int), 0, len(q) - 2); f = (t - a)[:, None]
        p, r = q[a], q[a + 1].copy(); r[(p * r).sum(-1) < 0] *= -1; q = p + (r - p) * f[..., None]; q /= np.linalg.norm(q, axis=-1, keepdims=True); o = o[a] + (o[a + 1] - o[a]) * f
        weg = 0 if pendeln else float(o[-1, 2] - o[0, 2]); o[:, 2] -= np.linspace(0, weg, n); o[:, [0, 2]] -= o[:, [0, 2]].mean(0)
        liste.append(dict(name=name, frau=int(g == "f"), start=bild, bilder=n, dauer=round(bis - von, 4), weg=round(abs(weg), 3) if name != "aufstehen" else 0, pendeln=pendeln)); bild += n; quats.append(q); orte.append(np.c_[o[:, 0], o[:, 1] / (h0 * .01), o[:, 2]])
felder["quat"] = np.round(np.concatenate(quats) * 32767).astype(np.int16).ravel(); felder["ort"] = np.concatenate(orte).astype(np.float32).ravel()      # Höhe des Beckens als Anteil der Beinlänge
for k in ("pos", "nor", "uv", "knr", "gew", "idx"):
    felder[k] = np.concatenate(felder[k])
felder["grund"] = np.concatenate([n["grund"] for n in netze]).astype(np.float32).ravel(); felder["ruhe"] = np.concatenate([n["ruhe"] for n in netze]).astype(np.float32).ravel()
schreibe(WEB / "leute.bin", felder, knochen=KNOCHEN, eltern=ELTERN, leute=koepfe, clips=liste)
for c in liste:
    print(c)
print("Beinlänge:", {k["name"]: round(float(n["ruhe"][0, 1]), 3) for k, n in zip(koepfe, netze)})
for a in auftraege:
    a.result()
