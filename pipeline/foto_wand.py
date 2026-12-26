"""Schneidet Hauswände gerade aus den 360°-Fotos heraus und lässt ein Bilderkennungs-Netz (CMP-Fassaden, MIT-Lizenz) darin Fenster, Türen, Läden und Balkone suchen."""
import json, os, re, sys, time
import cv2, numpy as np
from gebiet import *
import foto_lage

KI = Path(os.environ.get("FULDA_KI", str(ROH.parent / "tools" / "ki"))); PM = 32                 # Bildpunkte je Meter
KLASSEN = ("unbekannt", "hintergrund", "wand", "fenster", "tuer", "gesims", "bank", "balkon", "rollo", "leiste", "zier", "pfeiler", "laden")


def entzerre(im, lage, f, pm=PM, unten=.6, oben=.8, seite=.6, breit=None, von=0.0):
    """Gerades Bild der Wand f; Spalte 0 = links (von außen gesehen) minus "seite", Zeile 0 = Oberkante plus "oben". Zurück: Bild, Maske (im Bild sichtbar)"""
    x0, y0, az = lage[:3]; z0 = f["zk"]; T = f.get("h", f["t"]); B = breit or f["b"]; w, h = int((B + 2 * seite) * pm), int((T + unten + oben) * pm); u = (np.arange(w) + .5) / pm - seite + von; v = T + oben - (np.arange(h) + .5) / pm; U, V = np.meshgrid(u, v)
    # von außen gesehen läuft die Wand von links nach rechts in Richtung r = (-ny, nx)
    X = f["x"] - f["ny"] * U - x0; Y = f["y"] + f["nx"] * U - y0; Z = f["z"] + V - z0; H, W = im.shape[:2]
    if len(lage) > 6 and (lage[5] or lage[6]):    # Kamera war geneigt: Blickrichtungen in ihr schiefes Bild umrechnen
        q = np.array([np.radians(lage[6]), np.radians(lage[5]), 1.0]); q /= np.hypot(np.hypot(q[0], q[1]), q[2]); c = q[2]; ax, ay = q[1], -q[0]; k = 1 / (1 + c)      # kleinste Drehung, die q senkrecht stellt
        X, Y, Z = (c + ax * ax * k) * X + ax * ay * k * Y + ay * Z, ax * ay * k * X + (c + ay * ay * k) * Y - ax * Z, -ay * X + ax * Y + c * Z
    a = (np.degrees(np.arctan2(X, Y)) - az + 180) % 360; e = np.degrees(np.arctan2(Z, np.hypot(X, Y)))
    return cv2.remap(im, (a / 360 * W - .5).astype(np.float32), ((90 - e) / 180 * H - .5).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)


def netz(faeden=4):
    sys.path.insert(0, str(KI / "pakete")); import torch; torch.set_num_threads(faeden)
    from transformers import SegformerConfig, SegformerForSemanticSegmentation
    c = json.load(open(KI / "cmp" / "config.json")); m = SegformerForSemanticSegmentation(SegformerConfig(num_labels=13, depths=c["depths"], hidden_sizes=c["hidden_sizes"], decoder_hidden_size=c["decoder_hidden_size"]))
    s = torch.load(KI / "cmp" / "pytorch_model.bin", map_location="cpu", weights_only=True); neu = {}
    for k, v in s.items():                        # Namen aus einer älteren Fassung der Bibliothek übersetzen
        k = re.sub(r"^segformer\.encoder\.patch_embeddings\.(\d)\.", r"segformer.stages.\1.patch_embeddings.", k); k = re.sub(r"^segformer\.encoder\.block\.(\d)\.(\d)\.", r"segformer.stages.\1.blocks.\2.", k); k = re.sub(r"^segformer\.encoder\.layer_norm\.(\d)\.", r"segformer.stages.\1.layer_norm.", k)
        for x, y in (("layer_norm_1", "layernorm_before"), ("layer_norm_2", "layernorm_after"), ("attention.self.query", "attention.q_proj"), ("attention.self.key", "attention.k_proj"), ("attention.self.value", "attention.v_proj"), ("attention.self.sr.", "attention.sequence_reduction.sequence_reduction."), ("attention.self.layer_norm", "attention.sequence_reduction.layer_norm"), ("attention.output.dense", "attention.o_proj"), ("mlp.dense1", "mlp.fc1"), ("mlp.dense2", "mlp.fc2"), ("decode_head.linear_c.", "decode_head.linear_projections.")): k = k.replace(x, y)
        neu[k] = v
    m.load_state_dict(neu, strict=True); m.eval()
    mi, st = torch.tensor([.485, .456, .406]).view(1, 3, 1, 1), torch.tensor([.229, .224, .225]).view(1, 3, 1, 1)
    def lauf(bilder):                             # gleich große BGR-Bilder → Wahrscheinlichkeiten je Klasse (Viertel der Größe)
        t = torch.from_numpy(np.stack(bilder)[..., ::-1].copy()).permute(0, 3, 1, 2).float() / 255
        with torch.inference_mode(): return torch.softmax(m((t - mi) / st).logits, 1).numpy()
    return lauf


# ---------- Durchlauf für alle Wände: gerade Bilder und Erkennungs-Karten ablegen (zwischen/fassade_netz.bin + .json) ----------
GRUPPEN = ((3,), (8,), (4,), (7,), (12,), (6,), (2, 5, 9, 10, 11), (0, 1))                       # Fenster, Rollladen, Tür, Balkon, Laden, Fensterbank, Wand mit Zierrat, Rest


def _bereite(a):
    pid, waende = a; im = cv2.imread(str(foto_lage.SD / f"{pid}.jpg")); aus = []
    if im is None: return pid, aus
    x, y = LAGE[pid][:2]; zk = float(foto_lage.DGM[int(OBEN + RAND - y), int(x - LINKS + RAND)]) + foto_lage.AUGE
    for w in waende:
        f = dict(FA[w], zk=zk); pm = min(PM, 1400 / (f["b"] + 1.2), 1100 / (f["h"] + 1.4)); b = entzerre(im, LAGE[pid], f, pm=pm); h, q = [max(4, (n + 31) // 32) * 32 for n in b.shape[:2]]
        aus.append((w, pm, b.shape[:2], cv2.imencode(".jpg", b, [1, 88])[1].tobytes(), cv2.copyMakeBorder(b, 0, h - b.shape[0], 0, q - b.shape[1], cv2.BORDER_REPLICATE)))
    return pid, aus


def schnellnetz(fertig):
    sys.path.insert(0, str(KI / "pakete")); import openvino as ov
    k = ov.Core(); c = k.compile_model(k.read_model(KI / "cmp" / "netz.xml"), "CPU", {"PERFORMANCE_HINT": "THROUGHPUT"}); q = ov.AsyncInferQueue(c); q.set_callback(lambda r, info: fertig(r.get_output_tensor(0).data[0], info)); return q


if __name__ == "__main__":
    import zlib; from multiprocessing import get_context; from collections import defaultdict
    t0 = time.time(); foto_lage.lade(); LAGE = json.load(open(ZWISCHEN / "foto_lage.json")); FA = json.load(open(ZWISCHEN / "fassaden.json")); wahl = json.load(open(ZWISCHEN / "foto_wahl2.json")); je = defaultdict(list)
    for w, l in wahl["waende"].items():
        for j, g in l: je[wahl["fotos"][j]].append(int(w))
    L = sorted(je.items()); L = L[:int(sys.argv[1])] if len(sys.argv) > 1 else L; verz = []; datei = open(ZWISCHEN / "fassade_netz.bin", "wb"); n = sum(len(l) for _, l in L); print(len(L), "Fotos,", n, "Wandbilder", flush=True)
    def fertig(p, info):
        w, pid, pm, (h, b), jpg = info; k = p[:, :-(-h // 4), :-(-b // 4)]; k = np.stack([k[list(g)].sum(0) for g in GRUPPEN]); z = zlib.compress((k * 255 + .5).clip(0, 255).astype(np.uint8).tobytes(), 1); verz.append([w, pid, round(pm, 3), h, b, datei.tell(), len(jpg), len(z), k.shape[1], k.shape[2]]); datei.write(jpg); datei.write(z)
        if len(verz) % 2000 == 0: print(len(verz), "von", n, "%.0f s" % (time.time() - t0), flush=True)
    mi, st = np.array([.485, .456, .406], np.float32) * 255, np.array([.229, .224, .225], np.float32) * 255
    with get_context("fork").Pool(2) as p:
        q = schnellnetz(fertig)
        for i in range(0, len(L), 48):             # in Häppchen, sonst stauen sich die Bilder im Speicher
            for pid, aus in p.imap_unordered(_bereite, L[i:i + 48], 2):
                for w, pm, form, jpg, b in aus: q.start_async({0: ((b[..., ::-1].astype(np.float32) - mi) / st).transpose(2, 0, 1)[None]}, (w, pid, pm, form, jpg))
        q.wait_all()
    datei.close(); json.dump(verz, open(ZWISCHEN / "fassade_netz.json", "w")); print("fertig", len(verz), "%.0f s" % (time.time() - t0))
