"""Liest das amtliche 3D-Gebäudemodell (LoD2, CityGML) und behält nur die Häuser im Ausschnitt.

Ergebnis: zwischen/haeuser.pkl, eine Liste von Häusern mit Wänden, Dächern und Grundriss."""
import pickle, sys, zipfile
from multiprocessing import Pool
import numpy as np
from lxml import etree
from gebiet import ROH, ZWISCHEN, LINKS, RECHTS, UNTEN, OBEN

G = "{http://www.opengis.net/gml}"
B = "{http://www.opengis.net/citygml/building/1.0}"
A = "{http://www.opengis.net/citygml/generics/1.0}"
ARTEN = {"WallSurface": "wand", "RoofSurface": "dach", "GroundSurface": "boden"}


def ring(el):
    p = el.find(".//" + G + "posList")
    q = np.array(p.text.split(), dtype=np.float64).reshape(-1, 3)
    return q[:-1] if len(q) > 1 and np.allclose(q[0], q[-1]) else q


def flaechen(el):
    """Alle Polygone eines Gebäudeteils: (Art, Außenring, [Löcher])"""
    for name, art in ARTEN.items():
        for s in el.iterfind(B + "boundedBy/" + B + name):
            for poly in s.iter(G + "Polygon"):
                a = poly.find(G + "exterior")
                if a is not None:
                    yield art, ring(a), [ring(i) for i in poly.iterfind(G + "interior")]


def lies(pfad):
    out = []
    with zipfile.ZipFile(pfad) as z:
        gml = next(n for n in z.namelist() if n.endswith(".gml"))
        with z.open(gml) as f:
            for _, geb in etree.iterparse(f, tag=B + "Building", huge_tree=True):
                attr = {}
                for t in geb.iterfind(A + "stringAttribute"):
                    attr[t.get("name")] = t.findtext(A + "value")
                teile = [geb] + [t for t in geb.iterfind(B + "consistsOfBuildingPart/" + B + "BuildingPart")]
                for teil in teile:
                    fl = list(flaechen(teil))
                    if not fl:
                        continue
                    p = np.concatenate([f[1] for f in fl])
                    mx, my = p[:, 0].mean(), p[:, 1].mean()
                    if LINKS < mx < RECHTS and UNTEN < my < OBEN:
                        dach = teil.findtext(B + "roofType") or geb.findtext(B + "roofType")
                        out.append({"id": geb.get(G + "id"), "art": geb.findtext(B + "function"), "dach": dach,
                                    "name": geb.findtext(G + "name"), "flaechen": fl})
                geb.clear()
                while geb.getparent() is not None and geb.getprevious() is not None:
                    del geb.getparent()[0]
    return out


if __name__ == "__main__":
    ZWISCHEN.mkdir(parents=True, exist_ok=True)
    haeuser = []
    dateien = sys.argv[1:] or sorted((ROH / "lod2").glob("*.zip"))
    with Pool(len(dateien)) as pool:                 # jede Gemeinde auf einem eigenen Prozessorkern
        for z, h in zip(dateien, pool.map(lies, dateien)):
            print(z, len(h), "Gebäudeteile", flush=True)
            haeuser += h
    haeuser = [h for h in haeuser if not (h["art"] or "").startswith("53001")]     # Brücken stehen dort als massive Klötze, siehe bruecken.py
    pickle.dump(haeuser, open(ZWISCHEN / "haeuser.pkl", "wb"))
    n = {}
    for h in haeuser:
        for a, *_ in h["flaechen"]:
            n[a] = n.get(a, 0) + 1
    print("gesamt", len(haeuser), n)
