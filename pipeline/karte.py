"""Malt den Untergrund für den Stadtplan im Spiel (2 Meter pro Pixel): Grün, Wald, Wasser, Häuser. Straßen zeichnet der Browser scharf darüber.

Ergebnis: web/daten/karte.webp und web/daten/plan.json (Bahngleise und Symbole)"""
import json
import cv2
import numpy as np
import pyogrio
import shapely
from PIL import Image
from gebiet import *
from osm import alles

lade = lambda n: np.load(ZWISCHEN / f"{n}.npy")[RAND:-RAND, RAND:-RAND]
art, haus, wald, bruecke = (lade(n) for n in ("bodenart", "hausmaske", "wald", "brueckenmaske"))
H, W = art.shape
bild = np.empty((H, W, 3), np.float32)
bild[:] = (31, 37, 44)                             # dunkler Grund, damit Straßen und Symbole leuchten
for maske, farbe in [(art == 3, (36, 62, 44)), (wald > 0, (27, 75, 48)), (np.isin(art, (1, 2)), (43, 50, 58)), (art == 4, (34, 116, 182)), (haus > 0, (77, 87, 98))]:
    bild[maske] = farbe
klein = cv2.resize(bild, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
klein = Image.fromarray(klein.round().astype(np.uint8))
klein.save(WEB / "karte.webp", quality=70, method=5)
print("karte.webp", klein.size, round((WEB / "karte.webp").stat().st_size / 1e6, 2), "MB")

# ---------- Bahngleise ----------
rahmen = shapely.box(LINKS, UNTEN, RECHTS, OBEN)
_, _, geo, _ = pyogrio.raw.read(ROH / "dlm" / "shp" / "dlm_42014_ax_bahnstrecke.shp", bbox=(LINKS, UNTEN, RECHTS, OBEN), columns=[])
bahn = []
for l in shapely.get_parts(shapely.line_merge(shapely.union_all(shapely.intersection(shapely.from_wkb(geo), rahmen)))):
    if l.geom_type == "LineString" and l.length > 15:
        bahn.append(np.round((np.array(l.simplify(.7).coords)[:, :2] - MITTE) * 10).astype(int).ravel().tolist())

# ---------- Symbole ----------
symbole = []
def dazu(art, x, y, name=""):
    if not any(s[0] == art and np.hypot(s[1] - x, s[2] - y) < 70 for s in symbole):
        symbole.append([art, round(float(x)), round(float(y)), name])
NAMEN = {"fuel": "tanken", "police": "polizei", "hospital": "klinik", "fire_station": "feuerwehr"}
wege, punkte, _ = alles()
for o in wege + punkte:
    t = o["tags"].get("amenity")
    if t in NAMEN:
        p = o["xy"].mean(0) if o["xy"].ndim > 1 else o["xy"]
        if rahmen.contains(shapely.Point(p)):
            dazu(NAMEN[t], *(p - MITTE), o["tags"].get("name") or o["tags"].get("brand") or "")
(WEB / "plan.json").write_text(json.dumps(dict(bahn=bahn, symbole=symbole), ensure_ascii=False, separators=(",", ":")))
print("plan.json: %d Gleise, %d Symbole, %.0f KB" % (len(bahn), len(symbole), (WEB / "plan.json").stat().st_size / 1e3))
for s in symbole:
    print("  ", s)
