"""Der Bahnhofsvorplatz hat zwei Ebenen: oben Straße und Gehweg, vier Meter tiefer der Platz. Der Gehweg liegt auf einer Galerie, darunter sind
Läden, weiße Säulen und der Eingang zur Unterführung.

Das amtliche Höhenmodell kennt nur die Oberseite der Galerie. Hier wird das Gelände darunter freigelegt; die Umrisse stammen aus ALKIS
("Bauteil Sonstiges" und "Gebäude"), Säulen, Brüstung und Läden aus Straßenfotos. Gebaut wird das Ganze in web/js/vorplatz.js.

Alle Punkte in Metern ab der Mitte. Entlang der Linien liegt oben immer links."""
import json
import numpy as np, shapely, shapely.ops
from shapely import LineString, Point, Polygon
from gebiet import *

M = np.array(MITTE, float)
KANTE1 = [(499.2, 264.6), (500.3, 263.8), (501.7, 262.6), (503.0, 261.4), (504.2, 260.2), (505.4, 258.9), (506.6, 257.6), (507.7, 256.1), (508.2, 255.3), (508.8, 253.4), (509.5, 251.8), (510.4, 250.3), (511.5, 248.7), (512.9, 247.1), (514.2, 245.9), (515.6, 244.8), (517.2, 243.9), (518.2, 243.4), (540.9, 215.8)]
KANTE2 = [(540.9, 215.8), (525.4, 200.5), (523.2, 198.8), (520.9, 197.0), (518.0, 194.9), (515.6, 193.3), (513.3, 191.7), (510.8, 190.2), (507.7, 188.4)]
TIEF, ECKE_W, BANK_N, BANK_W = 3.2, (545.8, 214.9), (540.8, 210.7), (512.5, 187.4)
LADEN_L = [(512.8, 258.1), (516.2, 258.6), (519.2, 260.8), (520.6, 264.0), (522.5, 267.4)]                          # runde Glasfront links vom Durchgang
LADEN_R = [(532.5, 255.3), (529.2, 254.0), (525.5, 253.3), (522.7, 250.8), (521.5, 247.2)]                          # und rechts davon
GANG = 11.0                                                               # so weit reicht der begehbare Teil der Unterführung


def _versatz(p, d):
    """Linie parallel nach links verschieben (Gehrung an den Ecken)"""
    p = np.asarray(p, float); r = np.diff(p, axis=0); r /= np.hypot(*r.T)[:, None]; n = np.c_[-r[:, 1], r[:, 0]]; a, b = np.r_[n[:1], n], np.r_[n, n[-1:]]; m = a + b; m /= np.hypot(*m.T)[:, None]
    return p + m * (d / np.maximum(.5, (m * a).sum(1)))[:, None]


def linien():
    """Rückwand der Galerie als Kette: Endstück, Läden links, offener Durchgang, Läden rechts, Ecke, Bank, Endstück"""
    w = LineString(_versatz(KANTE1, TIEF)); a, b = w.project(Point(LADEN_L[0])), w.project(Point(LADEN_R[-1]))
    links, mitte, rechts = (shapely.get_coordinates(shapely.ops.substring(w, *q)) for q in ((0, a), (a, b), (b, w.length)))
    rechts = np.r_[rechts[:-1], [ECKE_W]]
    return dict(ende=np.array([KANTE1[0], links[0]]), links=links, gang=mitte, rechts=rechts, ecke=np.array([ECKE_W, BANK_N]), bank=np.array([BANK_N, (526.6, 199.0), BANK_W]), schluss=np.array([BANK_W, KANTE2[-1]]))


def zonen():
    """unten: hier liegt das Gelände frei auf dem unteren Niveau; gang: begehbarer Hohlraum unter der Straße"""
    l = linien(); innen = np.concatenate([l[k] for k in ("links", "gang", "rechts", "ecke", "bank")]); unten = shapely.make_valid(Polygon(np.r_[KANTE1, KANTE2[1:], innen[::-1]]))
    r = np.array([.7703, .6377]); a, b = np.array(LADEN_L[-1]), np.array(LADEN_R[0]); gang = Polygon(np.r_[l["gang"], [l["gang"][-1]], LADEN_R[::-1], [b + r * GANG], [a + r * GANG], LADEN_L[::-1]]).buffer(0)
    return unten, gang


def _raster(g, H, B):
    y, x = np.mgrid[0:H, 0:B]; return shapely.contains_xy(g, x + .5 + LINKS - RAND - M[0], OBEN + RAND - y - .5 - M[1])


def graben(dgm):
    """Legt das Gelände unter der Galerie frei (Höhe vom Platz davor)"""
    from scipy import ndimage as nd
    dgm = dgm.copy(); unten, _ = zonen(); j0, i0 = int(OBEN + RAND - M[1] - 300), int(M[0] + 470 - LINKS + RAND); t = dgm[j0:j0 + 140, i0:i0 + 110]
    y, x = np.mgrid[0:t.shape[0], 0:t.shape[1]]; X, Y = x + i0 + .5 + LINKS - RAND - M[0], OBEN + RAND - (y + j0) - .5 - M[1]; P = shapely.points(X, Y)
    kante = LineString(KANTE1 + KANTE2[1:]); weg = shapely.contains(unten, P) | (shapely.distance(kante, P) < 1.6) & ~shapely.contains(unten.buffer(4), P) | (shapely.distance(kante, P) < 1.6) & shapely.contains(unten.buffer(1.7), P) & ~shapely.contains(_oben(), P)
    gut = ~weg & ~shapely.contains(_oben(), P) & (shapely.distance(kante, P) < 7) & (t < 278.4); q = nd.distance_transform_edt(~gut, return_distances=False, return_indices=True); neu = nd.gaussian_filter(t[tuple(q)], 1.5); t[weg] = neu[weg]
    return dgm


def _oben():
    """Alles hinter der Rückwand (Straßenseite und Bank)"""
    l = linien(); k = np.concatenate([l[n] for n in ("ende", "links", "gang", "rechts", "ecke", "bank", "schluss")]); return shapely.make_valid(Polygon(np.r_[k, [(500, 170), (580, 170), (580, 300), (499, 300)]]))


def mauern(dgm):
    """Stufen im Gelände für mauern.py: Art 4 = Rückwand mit Läden (zeichnet die Fassade), 5 = offener Durchgang"""
    from mauern import probe
    aus = []
    for name, p in linien().items():
        l = LineString(p); s = np.unique(np.r_[np.linspace(0, l.length, max(2, int(l.length / 2) + 1)), [l.project(Point(c)) for c in p]]); s = s[np.r_[True, np.diff(s) > .3]]; s[-1] = l.length; q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        r = np.gradient(q, axis=0); r /= np.hypot(*r.T)[:, None]; n = np.c_[-r[:, 1], r[:, 0]]; hoch, tief = (np.median([probe(dgm, q + M + v * n * d) for d in (1.5, 1.9, 2.3)], 0) for v in (1, -1))
        if name in ("ecke", "bank", "schluss"): hoch = np.full(len(q), 281.3)          # hier steht das Haus dahinter
        gut = tief < 278.1; tief = np.where(gut, tief, np.median(tief[gut]) if gut.any() else 277.4); aus.append(dict(xy=q + M, oben=np.maximum(hoch, 280.7), unten=tief, art=5 if name == "gang" else 4, name=name))
    return aus


def waende(boden):
    """Schaufensterfronten als zusätzliche Hauswände: (Name, Anfang, Ende, Fuß, Höhe), von außen gesehen von links nach rechts"""
    l = linien(); r = np.array([.7703, .6377]); a, b = np.array(LADEN_L[-1]), np.array(LADEN_R[0]); D = {"VP_ende": l["ende"], "VP_links": LineString(l["links"]).simplify(.35), "VP_rundl": np.array(LADEN_L), "VP_gangl": np.array([a, a + r * GANG]), "VP_gang": np.array([a + r * GANG, b + r * GANG]), "VP_gangr": np.array([b + r * GANG, b]),
        "VP_rundr": np.array(LADEN_R), "VP_rechts": LineString(l["rechts"]).simplify(.2), "VP_ecke": l["ecke"], "VP_bank": l["bank"], "VP_schluss": l["schluss"]}
    aus = []
    for n, p in D.items():
        p = np.asarray(p.coords) if hasattr(p, "coords") else np.asarray(p, float)
        for k in range(len(p) - 1): z = 277.0; aus.append((f"{n}{k}", p[k] + M, p[k + 1] + M, z, 280.62 - z))
    return aus


def daten(dgm):
    """Alles, was der Browser für Platte, Brüstung und Durchgang braucht"""
    from mauern import probe
    M_ = {m["name"]: m for m in mauern(dgm)}; l = linien(); k = np.array(KANTE1 + KANTE2[1:]); innen = np.r_[_versatz(KANTE1, TIEF)[:-1], [ECKE_W]]
    hoch = probe(dgm, _versatz(KANTE1, TIEF + 1.9) + M); hoch[-1] = 281.3; steg = [[*map(lambda v: round(float(v), 2), (*KANTE1[i], *innen[i], hoch[i] - 300))] for i in range(len(KANTE1))]
    b = LineString(l["bank"]); steg += [[*map(lambda v: round(float(v), 2), (*q, *(b.interpolate(b.project(Point(q))).coords[0] if i < len(KANTE2) - 1 else BANK_W), 281.3 - 300))] for i, q in enumerate(KANTE2) if i]
    _, gang = zonen(); return dict(steg=steg, bank_ab=len(KANTE1) - 1, gang=[[round(x, 2), round(y, 2)] for x, y in gang.exterior.coords], boden=round(float(np.median(probe(dgm, l["gang"] + M - np.array([.77, .63]) * 1.0))) - 300, 2), decke=280.55 - 300, runde=dict(l=LADEN_L, r=LADEN_R))


if __name__ == "__main__":
    import sys
    from mauern import probe
    roh = np.load(ZWISCHEN / "gelaende_roh.npy") if (ZWISCHEN / "gelaende_roh.npy").exists() else np.load(ZWISCHEN / "gelaende.npy")
    if not (ZWISCHEN / "gelaende_roh.npy").exists(): np.save(ZWISCHEN / "gelaende_roh.npy", roh)
    neu = graben(roh); np.save(ZWISCHEN / "gelaende.npy", neu.astype(roh.dtype)); print("geändert:", int((neu != roh).sum()), "m²", [round(z.area) for z in zonen()], [z.is_valid for z in zonen()])
    import pickle; W = [w for w in pickle.load(open(ZWISCHEN / "mauern.pkl", "rb")) if "name" not in w]; neue = mauern(neu); pickle.dump(W + neue, open(ZWISCHEN / "mauern.pkl", "wb"))
    for w in neue: print(w["name"], len(w["xy"]), "oben", w["oben"].round(2)[[0, -1]], "unten", w["unten"].round(2)[[0, -1]])
    json.dump(daten(neu), open(WEB / "vorplatz.json", "w"), separators=(",", ":")); print("Boden im Durchgang", daten(neu)["boden"], [(n, h) for n, a, b, z, h in waende(None)][:2], len(waende(None)), "Wände")
