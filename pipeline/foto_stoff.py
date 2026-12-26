"""Woraus besteht eine Hauswand? Ein Bildverständnis-Netz (CLIP von LAION, MIT-Lizenz) vergleicht jedes gerade Wandfoto mit kurzen Beschreibungen.

Ergebnis: zwischen/wandstoff.pkl { Wandnummer: { gruppe: { name: Wahrscheinlichkeit } } }"""
import json, os, pickle, sys, time
import cv2, numpy as np
from gebiet import *
from foto_wand import KI

GRUPPEN = {
    "stoff": {"putz": ["a photo of a German house with a smooth plaster facade", "a photo of a plain painted house wall with windows", "a photo of a white rendered residential building", "a photo of a yellow or beige painted house", "a photo of a house gable with plaster and small windows"],
              "klinker": ["a photo of a brick building", "a house with a red brick facade", "a wall of clinker bricks"], "sandstein": ["a photo of a building made of sandstone blocks", "an old stone building with ashlar masonry"],
              "bruchstein": ["a photo of a rubble stone wall building", "a church wall of rough natural stone"], "fachwerk": ["a photo of a half-timbered house with many visible dark timber beams in the wall", "a Fachwerk facade with exposed diagonal wooden beams and white infill"],
              "holz": ["a photo of a house wall completely covered with wooden boards", "a barn with timber cladding"], "blech": ["a photo of a metal clad industrial building", "a warehouse with corrugated metal facade"],
              "platten": ["a photo of a facade with large concrete panels", "a modern facade with fibre cement panels", "a facade with ceramic tiles"], "schiefer": ["a photo of a house wall covered with slate shingles", "a wall clad with small dark grey shingles"], "glas": ["a photo of a glass curtain wall office building", "a modern glass facade"]},
    "sicht": {"wand": ["a photo of a house facade with windows", "a building seen from the street", "a plain house wall"], "gruen": ["a photo of a tree with leaves", "a photo of a hedge", "bushes in front of a house"], "auto": ["a photo of a parked car", "a photo of the side of a van or truck"], "sonst": ["a photo of the sky", "a photo of a road", "a blurry photo", "a photo of a roof"]},
    "laden": {"nein": ["a photo of a residential house", "a photo of an apartment building"], "laden": ["a photo of a shop front", "a photo of a store with display windows and a sign", "a restaurant with a sign"], "garage": ["a photo of a garage door", "a row of garages"], "halle": ["a photo of an industrial hall", "a warehouse"], "kirche": ["a photo of a church"], "buero": ["a photo of an office building", "a photo of a school building"]},
    "schmuck": {"schlicht": ["a photo of a simple plain modern house", "a photo of a simple post-war apartment building", "a photo of a single-family house from the 1970s"], "gruenderzeit": ["a photo of an ornate 19th century building with stucco decoration", "a Wilhelminian facade with decorated window surrounds and cornices"], "barock": ["a photo of a baroque town house with sandstone window frames", "an old town house with red sandstone window surrounds"]},
    "rahmen": {"weiss": ["a photo of a house with white window frames"], "braun": ["a photo of a house with brown wooden window frames"], "dunkel": ["a photo of a house with dark grey or black window frames"]},
    "laeden": {"ohne": ["a photo of a house with windows without shutters"], "mit": ["a photo of a house with open wooden shutters beside the windows", "a house with green window shutters"]},
    "farbe": {n: [f"a photo of a {n} house", f"a {n} painted building facade"] for n in ("white", "light grey", "dark grey", "beige", "yellow", "orange", "red", "dark red", "brown", "pink", "green", "blue", "black")},
}


def lade():
    sys.path.insert(0, str(KI / "pakete")); import torch, openvino as ov
    from transformers import CLIPModel, CLIPTokenizerFast
    d = KI / "clip"; m = CLIPModel.from_pretrained(d, local_files_only=True).eval(); t = CLIPTokenizerFast.from_pretrained(d, local_files_only=True); texte = {}
    nimm = lambda x: x if torch.is_tensor(x) else x.pooler_output
    with torch.inference_mode():
        for g, k in GRUPPEN.items(): texte[g] = np.stack([(lambda e: e / np.linalg.norm(e))(torch.nn.functional.normalize(nimm(m.get_text_features(**t(s, padding=True, return_tensors="pt"))), dim=-1).mean(0).numpy()) for s in k.values()])
    if not (d / "bild.xml").exists():
        class H(torch.nn.Module):
            def __init__(s): super().__init__(); s.m = m
            def forward(s, x): return torch.nn.functional.normalize(nimm(s.m.get_image_features(pixel_values=x)), dim=-1)
        ov.save_model(ov.convert_model(torch.export.export(H().eval(), (torch.zeros(1, 3, 224, 224),))), d / "bild.xml", compress_to_fp16=True)
    k = ov.Core(); return k.compile_model(k.read_model(d / "bild.xml"), "CPU", {"PERFORMANCE_HINT": "THROUGHPUT"}), ov, texte, float(m.logit_scale.exp())


def bilder(c, ov):
    """Bild-Vektoren aller Wandfotos (die beiden besten je Wand), einmal berechnet und abgelegt"""
    wahl = json.load(open(ZWISCHEN / "foto_wahl2.json")); rang = {(int(w), wahl["fotos"][j]): i for w, l in wahl["waende"].items() for i, (j, g) in enumerate(l)}; L = [e for e in json.load(open(ZWISCHEN / "fassade_netz.json")) if rang.get((e[0], e[1])) in (0, 1)]; V = np.zeros((len(L), 512), np.float32)
    q = ov.AsyncInferQueue(c); q.set_callback(lambda r, n: V.__setitem__(n, r.get_output_tensor(0).data[0])); mi, st = np.array([.48145466, .4578275, .40821073], np.float32) * 255, np.array([.26862954, .26130258, .27577711], np.float32) * 255
    with open(ZWISCHEN / "fassade_netz.bin", "rb") as d:
        for n, e in enumerate(L):
            d.seek(e[5]); b = cv2.imdecode(np.frombuffer(d.read(e[6]), np.uint8), 1); pm = e[2]; b = b[int(.5 * pm):, int(.3 * pm):-max(1, int(.3 * pm))]; b = cv2.resize(b, (224, 224), interpolation=cv2.INTER_AREA)[..., ::-1].astype(np.float32); q.start_async({0: ((b - mi) / st).transpose(2, 0, 1)[None]}, n)
        q.wait_all()
    np.savez(ZWISCHEN / "wandbilder.npz", v=V.astype(np.float16), wand=np.array([e[0] for e in L]), foto=np.array([e[1] for e in L]), rang=np.array([rang[e[0], e[1]] for e in L]))


if __name__ == "__main__":
    t0 = time.time(); c, ov, texte, skala = lade()
    if not (ZWISCHEN / "wandbilder.npz").exists() or "neu" in sys.argv: bilder(c, ov); print("Bilder %.0f s" % (time.time() - t0), flush=True)
    d = np.load(ZWISCHEN / "wandbilder.npz"); V = d["v"].astype(np.float32); aus = {}; P = {}
    for g, T in texte.items(): z = skala * V @ T.T; z = np.exp(z - z.max(1, keepdims=True)); P[g] = (z / z.sum(1, keepdims=True)).round(3)
    for i, (w, f, r) in enumerate(zip(d["wand"].tolist(), d["foto"].tolist(), d["rang"].tolist())): aus.setdefault(w, []).append((r, f, {g: dict(zip(GRUPPEN[g], P[g][i].tolist())) for g in texte}))
    for l in aus.values(): l.sort(key=lambda q: q[0])
    pickle.dump(aus, open(ZWISCHEN / "wandstoff.pkl", "wb")); from collections import Counter
    for g in GRUPPEN: print(g, Counter(max(l[0][2][g], key=l[0][2][g].get) for l in aus.values()).most_common())
    print(len(aus), "Wände %.0f s" % (time.time() - t0))
