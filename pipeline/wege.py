"""Straßen, Wege, Wasser und Wiesen.

Grundlage ist das amtliche "Basis-DLM" (Straßen mit Namen und Breite, Gewässer, Wald, Bahn). In der
Innenstadt kommen Gehwege, Plätze und Pflaster aus OpenStreetMap dazu.

Ergebnis: zwischen/bodenart.npy (0 sonstiges, 1 Asphalt, 2 Pflaster, 3 Grün, 4 Wasser),
zwischen/wegabstand.npy (Abstand zur nächsten Straße) und zwischen/strassen_roh.json (Straßennetz, siehe netz.py)."""
import json
import cv2
import numpy as np
import pyogrio, shapely
from pyproj import Transformer
from scipy import ndimage as nd
from gebiet import ROH, ZWISCHEN, WEB, MITTE, LINKS, RECHTS, UNTEN, OBEN, BREIT, HOCH, RAND
from licht import uebersicht

SONST, ASPHALT, PFLASTER, GRUEN, WASSER = range(5)
BREITE = dict(motorway=11, trunk=10, primary=9.5, secondary=8.5, tertiary=7.5, unclassified=6, residential=6, living_street=5.5, service=3.8,
              pedestrian=6, footway=2, cycleway=2.2, path=1.6, steps=2.4, track=3, platform=2.5, corridor=0, construction=0, proposed=0)
STEIN = {"paving_stones", "sett", "cobblestone", "unhewn_cobblestone", "pebblestone", "stone", "grass_paver"}
STRASSEN = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "trunk"}
WIESE = {"grass", "meadow", "village_green", "recreation_ground", "park", "garden", "cemetery", "flowerbed", "forest", "wood", "scrub", "shrubbery", "orchard", "allotments", "grassland"}


def dlm(name):
    """Eine Ebene des Landschaftsmodells im Ausschnitt: (Eigenschaften, Formen)"""
    m, _, g, a = pyogrio.raw.read(ROH / "dlm" / "shp" / f"{name}.shp", bbox=(LINKS - RAND, UNTEN - RAND, RECHTS + RAND, OBEN + RAND))
    return dict(zip(m["fields"], a)), shapely.from_wkb(g)


def pixel(xy):
    xy = np.asarray(xy)
    return np.round(np.c_[xy[:, 0] - LINKS + RAND - 0.5, OBEN + RAND - xy[:, 1] - 0.5] * 16).astype(np.int32)


def linien(g):
    return [np.asarray(t.coords)[:, :2] for t in (g.geoms if hasattr(g, "geoms") else [g])]


def flaeche(bild, g, wert):
    for p in (g.geoms if hasattr(g, "geoms") else [g]):
        cv2.fillPoly(bild, [pixel(p.exterior.coords)] + [pixel(r.coords) for r in p.interiors], int(wert), shift=4)


def main():
    form = (HOCH + 2 * RAND, BREIT + 2 * RAND)
    art, strasse = np.zeros(form, np.uint8), np.zeros(form, np.uint8)

    # ---------- amtliches Landschaftsmodell, ganzer Ausschnitt ----------
    for name in ("dlm_43002_ax_wald", "dlm_43003_ax_gehoelz"):
        for g in dlm(name)[1]:
            flaeche(art, g, GRUEN)
    wald = np.zeros(form, np.uint8)
    for g in dlm("dlm_43002_ax_wald")[1]:
        flaeche(wald, g, 1)
    np.save(ZWISCHEN / "wald.npy", wald.astype(bool))
    netz, namen = [], {None: 0}
    s, _ = dlm("dlm_42002_ax_strasse")
    strname = {o: (n, w, b) for o, n, w, b in zip(s["oid"], s["nam_name"], s["wdm_widmun"], s["bez_bezeic"])}
    f, wege = dlm("dlm_42008_ax_fahrwegachse")
    for typ, g in zip(f["fkt_funkti"], wege):
        for l in linien(g):
            cv2.polylines(art, [pixel(l)], False, ASPHALT if "Haupt" in str(typ) else SONST, 3, cv2.LINE_8, 4)
    a, achsen = dlm("dlm_42003_ax_strassnachse")
    for i, g in enumerate(achsen):
        if "Außer Betrieb" in str(a["zus_zustan"][i]):
            continue
        spuren = a["fsz_anzahl"][i]
        spuren = int(spuren) if spuren == spuren and spuren else 2
        breite = float(a["brf_breite"][i]) if a["brf_breite"][i] not in (None, "None", "") else {1: 4.5, 2: 6.0, 3: 9.5, 4: 13.0}.get(spuren, 6.0)
        fuss = "Fußgänger" in str(a["fkt_funkti"][i])
        name, widmung, nummer = strname.get(a["istteilvon"][i], (None, None, None))
        for l in linien(g):
            cv2.polylines(art, [pixel(l)], False, PFLASTER if fuss else ASPHALT, max(3, round(breite)), cv2.LINE_8, 4)
            cv2.polylines(strasse, [pixel(l)], False, 1, max(3, round(breite)), cv2.LINE_8, 4)
            k = namen.setdefault(name, len(namen))
            netz.append([k, spuren, round(breite * 10), 1 if fuss else 0] + np.round((l - MITTE) * 10).astype(int).ravel().tolist())
    for name in ("dlm_44001_ax_fliessgewssr", "dlm_44006_ax_stehndgewssr"):
        for g in dlm(name)[1]:
            flaeche(art, g, WASSER)
    w, achse = dlm("dlm_44004_ax_gewssrachse")
    for b, z, g in zip(w["brg_breite"], w["zus_zustan"], achse):
        if z in (None, "None") and str(b) in ("6", "12"):          # schmale Gräben sind meist zugewachsen: Luftbild genügt
            for l in linien(g):
                cv2.polylines(art, [pixel(l)], False, WASSER, {"6": 4, "12": 9}[str(b)], cv2.LINE_8, 4)
    namensliste = [n or "" for n in namen]
    (ZWISCHEN / "strassen_roh.json").write_text(json.dumps({"namen": namensliste, "netz": netz}, ensure_ascii=False, separators=(",", ":")))

    # ---------- OpenStreetMap, nur Innenstadt: feinere Angaben ----------
    um = Transformer.from_crs(4326, 25832, always_xy=True)
    nach = lambda geom: pixel(np.c_[um.transform([p["lon"] for p in geom], [p["lat"] for p in geom])])
    flaechen, striche = [], []
    for e in json.load(open(ROH / "osm" / "mitte.json"))["elements"]:
        t = e.get("tags", {})
        if e["type"] == "relation":
            k = t.get("natural") == "water" and WASSER or (t.get("landuse") in WIESE or t.get("leisure") in WIESE) and GRUEN
            for m in e["members"]:
                if k and m["type"] == "way" and m.get("role") != "inner" and len(m.get("geometry", ())) > 2:
                    flaechen.append((k, nach(m["geometry"]), 1))
            continue
        if e["type"] != "way" or len(e.get("geometry", ())) < 2:
            continue
        p = nach(e["geometry"])
        zu = len(p) > 3 and (p[0] == p[-1]).all()
        hw = t.get("highway")
        stein = t.get("surface") in STEIN or (hw == "pedestrian" and "surface" not in t)
        if hw:
            if zu and (t.get("area") == "yes" or hw == "platform"):
                flaechen.append((PFLASTER if stein else ASPHALT, p, 3 if hw == "pedestrian" else 2))
                if hw == "pedestrian":
                    cv2.fillPoly(strasse, [p], 1, shift=4)
            else:
                b = BREITE.get(hw, 3)
                try:
                    b = min(20, float(t.get("width", b)))
                except ValueError:
                    pass
                if b and t.get("tunnel") != "yes" and t.get("indoor") != "yes":
                    striche.append((b, PFLASTER if stein else ASPHALT if t.get("surface") not in ("grass", "ground", "dirt") else SONST, p, hw in STRASSEN))
        elif zu:
            if t.get("natural") == "water" or t.get("amenity") == "fountain" or t.get("leisure") == "swimming_pool":
                flaechen.append((WASSER, p, 5))
            elif t.get("amenity") == "parking":
                flaechen.append((PFLASTER if stein else ASPHALT, p, 2))
            elif t.get("landuse") in WIESE or t.get("leisure") in WIESE or t.get("natural") in WIESE:
                flaechen.append((GRUEN, p, 1))
        elif t.get("waterway") in ("river", "canal") and t.get("tunnel") not in ("yes", "culvert"):
            striche.append((dict(river=14, canal=5)[t["waterway"]], WASSER, p, False))
    for k, p, _ in sorted(flaechen, key=lambda q: q[2]):
        cv2.fillPoly(art, [p], int(k), shift=4)
    for b, k, p, str_ in sorted(striche, key=lambda q: (q[1] == PFLASTER, q[0])):
        cv2.polylines(art, [p], False, int(k), max(1, round(b)), cv2.LINE_8, 4)
        if str_:
            cv2.polylines(strasse, [p], False, 1, max(1, round(b)), cv2.LINE_8, 4)

    # Wo keine Karte etwas sagt, entscheidet das Luftbild: grün oder nicht
    foto = np.zeros((*form, 3), np.float32)
    foto[RAND:-RAND, RAND:-RAND] = uebersicht()
    gruen = nd.gaussian_filter((foto[..., 1] - np.maximum(foto[..., 0], foto[..., 2])) / (foto.sum(2) + 1), 1.2) > 0.012
    art[(art == SONST) & gruen] = GRUEN
    unter = np.load(ZWISCHEN / "brueckenmaske.npy")               # unter Brücken gilt, was direkt daneben liegt (Fluss, Wiese, Gleise)
    k = nd.distance_transform_edt(cv2.dilate(unter.astype(np.uint8), np.ones((3, 3), np.uint8)), return_distances=False, return_indices=True)
    art[unter] = art[tuple(k)][unter]
    np.save(ZWISCHEN / "bodenart.npy", art)
    np.save(ZWISCHEN / "wegabstand.npy", np.minimum(nd.distance_transform_edt(strasse == 0), 200).astype(np.float32))
    print("Anteile:", {n: round(float((art == i).mean() * 100), 1) for i, n in enumerate(("sonst", "Asphalt", "Pflaster", "Grün", "Wasser"))},
          "| Straßen:", len(netz), "Stücke,", len(namensliste) - 1, "Namen, %.0f km" % (sum(np.hypot(*np.diff(np.reshape(n[4:], (-1, 2)), axis=0).T).sum() for n in netz) / 1e4))
    farben = np.array([[190, 185, 178], [110, 110, 115], [205, 160, 120], [120, 170, 90], [80, 140, 210]], np.uint8)
    cv2.imwrite(str(ZWISCHEN / "bodenart_ansicht.jpg"), farben[art][::6, ::6, ::-1])


if __name__ == "__main__":
    main()
