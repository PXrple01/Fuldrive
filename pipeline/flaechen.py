"""Teilt den ganzen Boden lückenlos in Flächen mit echtem Material auf: Fahrbahn, Bordstein, Gehweg, Pflaster, Hof, Rasen, Acker …

Früher lag hier ein Luftbild. Jetzt ist jede Fläche ein eigenes Vieleck mit Material (siehe material.py), eigener Farbe und
Verlegerichtung. Grundlage: amtliches Kataster (Grundstücke und Nutzung), OpenStreetMap (Wege, Beläge, Parkplätze) und die im
Luftbild gemessenen Bordsteine (strassenrand.py).

Ergebnis je Block (400 × 400 m): zwischen/flaechen/<i>_<j>.pkl, daraus macht boden_packen.py die Dateien für das Spiel."""
import math, pickle, sys, time
from collections import defaultdict
from multiprocessing import get_context
import cv2, numpy as np, shapely
from shapely import STRtree, box, LineString, Point, Polygon
from shapely.ops import substring
from scipy import ndimage as nd
from gebiet import *
from bodenbild import ausschnitt
from material import M, NAMEN
from osm import FAHRBAR, alles, um
import json, verkehr, zob, belagfelder, einbauten

BLOCK, KACHEL, UEBER = 400, 100, 22                  # Rechenblock, Kachel und Überstand, damit an den Rändern alles zusammenpasst
G = .01                                              # Genauigkeit 1 cm
GRUENWERT = .13                                      # ab diesem Pflanzenwert (NDVI) ist der Boden grün
TIEF = .10                                           # so tief liegt die Fahrbahn unter dem Gehweg
FEST, STEIN = {"asphalt", "paved", "concrete", "concrete:lanes", "asphaltparking:both:staggered=yes"}, {"paving_stones", "concrete:plates"}
eck = lambda g, r: g.buffer(r, join_style="mitre").buffer(-r, join_style="mitre")


# ------------------------------------------------------------------ Eingangsdaten
def glatte_achse(xy):
    """Rundet die Knicke der gezeichneten Straßenachse aus"""
    p = np.asarray(xy, float); p = p[np.r_[True, np.hypot(*np.diff(p, axis=0).T) > .05]]
    if len(p) < 3: return p
    aus = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = a - b, c - b; lu, lv = np.hypot(*u), np.hypot(*v); w = math.degrees(math.acos(np.clip(-(u @ v) / (lu * lv), -1, 1)))
        if w < 3 or w > 75: aus.append(b); continue
        d = min(lu * .45, lv * .45, 9.0); s, e = b + u / lu * d, b + v / lv * d
        for t in np.linspace(0, 1, max(3, int(w / 7) + 2)): aus.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    aus.append(p[-1]); return np.array(aus)


def vereinfache(s, w, tol):
    """Linienzug durch die Messwerte, der höchstens tol abweicht (gibt gerade Bordsteine)"""
    g = LineString(np.c_[s, w * 10]).simplify(tol * 10); c = np.array(g.coords); return c[:, 0], c[:, 1] / 10


def seiten(K, geh, grund):
    """Zu jeder Fahrbahn und Seite: Abstand bis zur Mitte des Gehwegs und bis zur Grenze des Straßengrundstücks (Median, sonst nan)"""
    strahl, wer, seite = [], [], []
    for i, k in enumerate(K):
        l = verkehr.laenge(k["xy"]); n = max(3, min(40, int(l[-1] / 5))); s = np.linspace(l[-1] * .12, l[-1] * .88, n); p = np.c_[np.interp(s, l, k["xy"][:, 0]), np.interp(s, l, k["xy"][:, 1])]
        d = np.c_[np.interp(np.minimum(s + 1, l[-1]), l, k["xy"][:, 0]) - np.interp(np.maximum(s - 1, 0), l, k["xy"][:, 0]), np.interp(np.minimum(s + 1, l[-1]), l, k["xy"][:, 1]) - np.interp(np.maximum(s - 1, 0), l, k["xy"][:, 1])]; d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]; m = np.c_[-d[:, 1], d[:, 0]]
        for q, v in ((0, 1), (1, -1)): strahl.append(np.stack([p + m * v * .8, p + m * v * 15], 1)); wer += [i] * n; seite += [q] * n
    strahl = shapely.linestrings(np.concatenate(strahl)); wer, seite = np.array(wer), np.array(seite); a0 = shapely.get_point(strahl, 0); aus = []
    for linien_ in (geh, grund):
        baum = STRtree(linien_); q, z = baum.query(strahl, predicate="intersects"); ab = shapely.distance(a0[q], shapely.intersection(strahl[q], linien_[z])) + .8; kl = np.full(len(strahl), np.nan); o = np.argsort(-ab); kl[q[o]] = ab[o]
        r = np.full((len(K), 2), np.nan)
        for v in (0, 1):
            w = seite == v; g = defaultdict(list)
            for i, x in zip(wer[w], kl[w]): g[i].append(x)
            for i, x in g.items():
                x = np.array(x); ok = ~np.isnan(x)
                if ok.sum() >= max(2, len(x) * .45): r[i, v] = np.median(x[ok])
        aus.append(r)
    return aus


def halbe_breiten(k, vorn, hinten, geh, grund):
    """Abstand Achse–Bordstein links und rechts: gemessen im Luftbild, begrenzt durch Gehweg (Karte) und Grundstücksgrenze (Kataster)"""
    l = verkehr.laenge(k["xy"])[-1]; halb = k["b"] / 2; r = k.get("rand"); eng = k["merkmal"] & (verkehr.BRUECKE | verkehr.TUNNEL); aus = []
    for v, q in enumerate(("L", "R")):
        gm, gr = geh[v], grund[v]; hat = not np.isnan(gm) or bool(k["geh"] & (1 << v)); lo, hi = halb - 1.0, halb + 3.0; ziel = None
        if not np.isnan(gm):                                                    # Gehweg eingezeichnet: Bordstein liegt so weit davor wie die Grenze dahinter
            b2 = gr - gm if not np.isnan(gr) and .5 < gr - gm < 2.6 else 1.15; ziel = max(gm - b2, halb - 1.0); lo, hi = ziel - .5, min(ziel + .5, gm - .6)
        elif not np.isnan(gr): hi = min(hi, gr - (1.4 if hat else .05)); hi = max(hi, min(halb, gr)); lo = min(lo, hi - .3)
        lo = max(lo, 1.5 if k["rang"] else 1.2); hi = max(hi, lo + .1); std = np.clip(ziel if ziel is not None else halb, lo, hi)
        if r is None or eng or k["rang"] < 1: aus.append((np.array([0, l]), np.array([std, std]))); continue
        s, w = r["s"], r[q]; ok = (s > vorn) & (s < l - hinten) & (w > lo - .35) & (w < hi + .6)
        if ok.sum() < 6: aus.append((np.array([0, l]), np.array([std, std]))); continue
        med = np.clip(np.median(w[ok]), lo, hi); f = np.where(ok, w, np.nan); g = np.full(len(s), med); wf = 14
        for i in range(len(s)):
            t = f[max(0, i - wf):i + wf + 1]; t = t[~np.isnan(t)]
            if len(t) >= 9: g[i] = np.median(t)
        g = np.where(np.abs(g - med) < .45, med, np.clip(g, lo, hi + .2)) - .03; aus.append(vereinfache(s, g, .22))
    return aus


def band(xy, lr):
    """Fläche einer Fahrbahn aus Achse und Rändern"""
    xy = np.asarray(xy); l = verkehr.laenge(xy); (sl, wl), (sr, wr) = lr; s = np.unique(np.clip(np.round(np.r_[l, sl, sr], 2), 0, l[-1])); s = s[np.r_[True, np.diff(s) > .02]]
    if len(s) < 2: return Polygon()
    p = np.c_[np.interp(s, l, xy[:, 0]), np.interp(s, l, xy[:, 1])]; d = np.diff(p, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    r = np.r_[d[:1], d[:-1] + d[1:], d[-1:]]; r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]; k = 1 / np.clip((r * np.r_[d[:1], d]).sum(1), .5, 1); n = np.c_[-r[:, 1], r[:, 0]] * k[:, None]
    L, R = p + n * np.interp(s, sl, wl)[:, None], p - n * np.interp(s, sr, wr)[:, None]
    v = shapely.polygons([[a, b, c, e] for a, b, c, e in zip(L[:-1], L[1:], R[1:], R[:-1])]); v = shapely.make_valid(v); return shapely.union_all(v[shapely.area(v) > 1e-4], grid_size=G)


def belag(t, sonst):
    s = t.get("surface")
    return {None: sonst, "asphalt": M["asphalt"], "paving_stones": M["pflaster"], "sett": M["kleinstein"], "unhewn_cobblestone": M["kopfstein"], "cobblestone": M["kopfstein"], "concrete": M["beton"], "concrete:plates": M["platten"],
            "concrete:lanes": M["beton"], "compacted": M["split"], "fine_gravel": M["split"], "gravel": M["kies"], "pebblestone": M["kies"], "grass": M["rasen"], "ground": M["erde"], "dirt": M["erde"], "earth": M["erde"], "sand": M["sand"],
            "wood": M["holz"], "metal": M["gitter"], "grass_paver": M["rasengitter"], "unpaved": M["split"], "tartan": M["tartan"], "artificial_turf": M["kunstrasen"], "clay": M["asche"], "rock": M["kopfstein"], "trittsteine": M["platten"]}.get(s, sonst)


def zahl(t, k, sonst):
    try: return float(str(t[k]).split()[0].replace(",", "."))
    except (KeyError, ValueError, IndexError): return sonst


def ring_aus(e):
    """OSM-Element (Weg oder Relation) → Fläche"""
    if e["type"] == "way":
        g = e.get("geometry") or []
        if len(g) < 4 or g[0] != g[-1]: return None
        return Polygon(np.c_[um.transform([p["lon"] for p in g], [p["lat"] for p in g])])
    teile = {"outer": [], "inner": []}
    for m in e.get("members", ()):
        g = m.get("geometry") or []
        if m["type"] == "way" and len(g) > 1 and all(g): teile["inner" if m.get("role") == "inner" else "outer"].append(LineString(np.c_[um.transform([p["lon"] for p in g], [p["lat"] for p in g])]))
    f = [shapely.union_all(list(shapely.polygonize(teile[r]).geoms)) if teile[r] else Polygon() for r in ("outer", "inner")]
    return f[0].difference(f[1]) if not f[0].is_empty else None


def ueber_tage(g):
    """Tiefgaragen stehen auch im Kataster. Als Haus zählt nur, was im amtlichen 3D-Modell oder im Höhenmodell herausragt"""
    if "masken" not in ueber_tage.__dict__: ueber_tage.masken = [np.load(ZWISCHEN / f"{n}.npy", mmap_mode="r") for n in ("hausmaske", "dom1", "dgm1")]
    H, o, u = ueber_tage.masken; x0, y0, x1, y1 = g.bounds; X, Y = np.meshgrid(np.linspace(x0, x1, 9)[1:-1], np.linspace(y0, y1, 9)[1:-1]); w = shapely.contains_xy(g, X, Y); X, Y = (X[w], Y[w]) if w.any() else (np.array([g.representative_point().x]), np.array([g.representative_point().y]))
    r, c = np.clip((OBEN + RAND - Y).astype(int), 0, H.shape[0] - 1), np.clip((X - LINKS + RAND).astype(int), 0, H.shape[1] - 1); return bool((H[r, c] > 0).mean() > .25 or np.median(np.asarray(o[r, c]) - np.asarray(u[r, c])) > 1.2)


def lade():
    """Alles einmal laden und vorbereiten; die Rechenblöcke suchen sich dann heraus, was sie brauchen"""
    t0 = time.time(); D = {}
    nu = list(pickle.load(open(ROH / "alkis" / "Nutzung.pkl", "rb")).values()); D["nutzung"] = [(shapely.make_valid(g), a.get("nutzart") or "", a.get("bez") or "") for g, a in nu]; D["nutzung_baum"] = STRtree([g for g, _, _ in D["nutzung"]])
    ge = [(g, a) for g, a in pickle.load(open(ROH / "alkis" / "GebaeudeBauwerk.pkl", "rb")).values() if a.get("gebnutzbez") in ("Gebäude", "Turm")]; D["haus"] = [shapely.make_valid(g) for g, _ in ge if ueber_tage(g)]; D["haus_baum"] = STRtree(D["haus"]); print("ohne unterirdische Bauteile:", len(ge) - len(D["haus"]), flush=True)
    # Fahrbahnen
    K = pickle.load(open(ZWISCHEN / "strassenrand.pkl", "rb")); an = defaultdict(list)
    for i, k in enumerate(K):
        for e, n in ((0, k["ids"][0]), (1, k["ids"][-1])): an[n].append((i, e))
    W, P, rel = alles(); strassen = shapely.union_all([g for g, n, b in D["nutzung"] if n == "Straßenverkehr" or n == "Platz" and b != "Parkplatz"], grid_size=G)
    grund = np.array([q for g in shapely.get_parts(strassen) for r in shapely.get_rings(g) for q in [LineString(r.coords)]]); D["strassen"] = strassen
    geh = np.array([LineString(w["xy"]) for w in W if w["tags"].get("footway") == "sidewalk" or w["tags"].get("highway") in ("footway", "cycleway") and w["tags"].get("path") == "sidewalk" or w["tags"].get("is_sidepath") == "yes"]); sg, sp = seiten(K, geh, grund)
    hb = shapely.points([shapely.centroid(g).coords[0] for g in D["haus"]]); hb = STRtree(hb); D["stadt"] = np.array([len(hb.query(LineString(k["xy"]), predicate="dwithin", distance=45)) / max(verkehr.laenge(k["xy"])[-1], 40) * 100 > 2.5 and k["tempo"] <= 60 for k in K])
    print("Gehweg-Abstand bekannt bei %.0f %%, Grenze bei %.0f %%, innerorts %.0f %%" % (np.mean(~np.isnan(sg)) * 100, np.mean(~np.isnan(sp)) * 100, D["stadt"].mean() * 100), flush=True)
    bahn = []; profil = [None] * len(K)
    for i, k in enumerate(K):
        if k["merkmal"] & (verkehr.TUNNEL | verkehr.BRUECKE): bahn.append(Polygon()); continue
        frei = [max([K[j]["b"] / 2 for j, _ in an[n] if j != i], default=0) + 3 if len(an[n]) > 2 else 0 for n in (k["ids"][0], k["ids"][-1])]
        profil[i] = halbe_breiten(k, *frei, sg[i], sp[i]); bahn.append(band(glatte_achse(k["xy"]), profil[i]))
    pickle.dump([(k["ids"][0], k["ids"][-1], len(k["ids"]), p) for k, p in zip(K, profil)], open(ZWISCHEN / "fahrbahnen.pkl", "wb"))
    shapely.prepare(strassen); D["haupt"] = np.array([k["rang"] >= 1 or not b.is_empty and shapely.intersection(b, strassen).area > .6 * b.area for k, b in zip(K, bahn)])
    D["K"], D["bahn"] = K, bahn; D["bahn_baum"] = STRtree(bahn); einbauten.lade(K, bahn); einbauten.D["achsen"] = [LineString(k["xy"]) for k in K]; einbauten.D["achse_baum"] = STRtree(einbauten.D["achsen"])
    knoten = []                                       # Kreuzungen: dort werden die Ecken ausgerundet
    for n, l in an.items():
        if len(l) < 3: continue
        i, e = l[0]; p = K[i]["xy"][-1 if e else 0]; r = [K[j]["rang"] for j, _ in l]; knoten.append((Point(p), 7.0 if sorted(r)[-2] >= 4 else 5.5 if max(r) >= 3 else 4.5, max(K[j]["b"] for j, _ in l) / 2 + 9))
    D["knoten"] = knoten; D["knoten_baum"] = STRtree([k[0] for k in knoten])
    in_netz = set()
    for k in K: in_netz.update(zip(k["ids"][:-1], k["ids"][1:])); in_netz.update(zip(k["ids"][1:], k["ids"][:-1]))
    wege = []                                         # (Fläche, Art, Material, Rang der Wichtigkeit, Achse)
    for w in W:
        t = w["tags"]; h = t.get("highway")
        if not h or t.get("tunnel") not in (None, "no") or t.get("bridge") not in (None, "no") or t.get("indoor") == "yes" or t.get("area") == "yes" or h in ("corridor", "elevator", "proposed", "construction", "razed", "platform"): continue
        if t.get("layer", "0").lstrip("-").isdigit() and int(t.get("layer", "0")) < 0 and t.get("covered") == "yes": continue
        if t.get("footway") == "crossing" or t.get("cycleway") == "crossing": continue
        if h in FAHRBAR:
            if zip(w["nodes"][:-1], w["nodes"][1:]) and all(q in in_netz for q in zip(w["nodes"][:-1], w["nodes"][1:])) and FAHRBAR[h] > 0: continue
            neben = t.get("service"); b = zahl(t, "width", {"parking_aisle": 5.5, "driveway": 3.0}.get(neben, 3.6)); art, mat, rang = "zufahrt", belag(t, M["asphalt"]), 3 if neben == "driveway" else 4
        else:
            b = zahl(t, "width", {"footway": 1.9, "path": 1.4, "cycleway": 2.2, "steps": 2.2, "track": 2.8, "pedestrian": 4.5, "bridleway": 2}.get(h, 1.8)); grob = h in ("path", "track") or t.get("informal") == "yes"
            art = "treppe" if h == "steps" else "weg"; mat = belag(t, M["split"] if grob else M["pflaster"] if t.get("footway") == "sidewalk" else M["asphalt"]); rang = 6 if h == "steps" else 5 if not grob else 2
            if t.get("footway") == "sidewalk": art = "gehweg"
        if not .3 < b < 25: continue
        l = LineString(glatte_achse(w["xy"])); wege.append((l.buffer(b / 2, cap_style="flat", join_style="round", quad_segs=3), art, mat, rang, l, t))
    D["wege"] = wege; D["wege_baum"] = STRtree([w[0] for w in wege])
    # Flächen aus OSM
    F = []
    def flaeche(g, mat, rang, art="", t=None):
        if g is None: return
        g = shapely.make_valid(g)
        if not g.is_empty and g.area > .3: F.append((g, mat, rang, art, t or {}))
    quellen = [dict(e, tags=e.get("tags", {})) for e in json.load(open(ROH / "osm" / "gesamt.json"))["elements"] if e["type"] != "node"]; da = {e["id"] for e in quellen}
    quellen += [e for e in json.load(open(ROH / "osm" / "verkehr.json"))["elements"] if e["type"] != "node" and e["id"] not in da and (e.get("tags", {}).get("area") == "yes" or e.get("tags", {}).get("highway") == "platform" or e["type"] == "relation" and e.get("tags", {}).get("highway"))]
    for e in quellen:
        t = e.get("tags") or {}; h, lu, le, na, am = (t.get(k) for k in ("highway", "landuse", "leisure", "natural", "amenity"))
        if t.get("building") or t.get("indoor") == "yes" or t.get("location") == "underground" or t.get("layer", "0") in ("-1", "-2") or t.get("tunnel") not in (None, "no", "culvert"): continue
        if h in ("pedestrian", "footway", "platform", "path", "service", "residential", "living_street", "cycleway"): flaeche(ring_aus(e), belag(t, M["platten"] if h == "platform" else M["pflaster"] if h in ("pedestrian", "footway") else M["asphalt"]), 24 if h == "platform" else 21, "platz", t)
        elif t.get("railway") == "platform": flaeche(ring_aus(e), belag(t, M["pflaster"]), 24, "bahnsteig", t)
        elif t.get("area:highway") == "traffic_island": flaeche(ring_aus(e), belag(t, 0), 40, "insel", t)
        elif am in ("parking", "motorcycle_parking") and t.get("parking") not in ("multi-storey", "underground", "rooftop", "carports", "garage_boxes", "sheds"): flaeche(ring_aus(e), belag(t, 0), 20, "parkplatz", t)
        elif am == "parking_space": flaeche(ring_aus(e), belag(t, 0), 22, "stellplatz", t)
        elif am == "bicycle_parking": flaeche(ring_aus(e), belag(t, M["pflaster"]), 22, "", t)
        elif am == "fountain" or le == "swimming_pool" and t.get("covered") != "yes": flaeche(ring_aus(e), M["wasser"], 45, "becken", t)
        elif na == "water" or t.get("waterway") == "riverbank": flaeche(ring_aus(e), M["wasser"], 9, "wasser", t)
        elif na == "sand" or t.get("playground") == "sandpit" or t.get("golf") == "bunker" or t.get("sport") == "beachvolleyball": flaeche(ring_aus(e), M["sand"], 30, "", t)
        elif le == "track": flaeche(ring_aus(e), belag(t, M["tartan"]), 27, "bahn", t)
        elif le == "pitch":
            s = t.get("sport", ""); flaeche(ring_aus(e), belag(t, M["asche"] if "tennis" in s and "table" not in s else M["rasen"] if any(q in s for q in ("soccer", "football", "rugby")) else 0), 28, "spielfeld", t)
        elif le == "playground": flaeche(ring_aus(e), belag(t, 0), 12, "spielplatz", t)
        elif lu == "flowerbed" or na == "shrubbery": flaeche(ring_aus(e), M["mulch"], 26, "beet", t)
        elif na == "scrub": flaeche(ring_aus(e), M["gebuesch"], 8, "busch", t)
        elif na == "wood" or lu == "forest": flaeche(ring_aus(e), M["waldboden"], 7, "wald", t)
        elif lu in ("grass", "village_green", "recreation_ground") or t.get("landcover") == "grass": flaeche(ring_aus(e), M["rasen"], 11, "rasen", t)
        elif lu in ("meadow", "orchard") or na == "grassland": flaeche(ring_aus(e), M["wiese"], 6, "wiese", t)
        elif lu == "farmland": flaeche(ring_aus(e), M["acker"], 5, "acker", t)
        elif t.get("man_made") == "courtyard" or le in ("outdoor_seating", "schoolyard"): flaeche(ring_aus(e), belag(t, M["pflaster"]), 14, "", t)
        elif t.get("aeroway") == "helipad": flaeche(ring_aus(e), belag(t, M["asphalt"]), 25, "heli", t)
    D["osm"] = F; D["osm_baum"] = STRtree([f[0] for f in F])
    # Gleise: 2,8 m breites Schotterbett; Brücken gehören nicht zum Boden
    gl = []
    for e in quellen:
        t = e.get("tags") or {}
        if e["type"] == "way" and t.get("railway") in ("rail", "narrow_gauge", "light_rail") and t.get("tunnel") in (None, "no") and t.get("bridge") in (None, "no") and len(e.get("geometry") or ()) > 1:
            g = e["geometry"]; gl.append(LineString(np.c_[um.transform([p["lon"] for p in g], [p["lat"] for p in g])]).buffer(2.1, cap_style="flat", quad_segs=2))
    D["gleis"] = gl; D["gleis_baum"] = STRtree(gl)
    # Punkte mit abgesenktem Bordstein
    ab = []
    for p in P:
        t = p["tags"]
        if t.get("kerb") in ("lowered", "flush") or t.get("barrier") == "kerb" and t.get("kerb") in ("lowered", "flush", None): ab.append((p["xy"], 1.6, .09 if t.get("kerb") == "flush" else .075))
        elif t.get("highway") == "crossing" and t.get("kerb") != "raised": ab.append((p["xy"], -2.0, .075))        # auf der Achse: gilt für beide Ränder
    D["ab"] = ab; D["ab_baum"] = STRtree([Point(a[0]) for a in ab])
    fl = [(shapely.make_valid(g), a) for g, a in pickle.load(open(ROH / "alkis" / "Flurstueck.pkl", "rb")).values()]; D["flur"] = [pol(g) for g, _ in fl]; D["flur_baum"] = STRtree(D["flur"])
    r = shapely.minimum_rotated_rectangle(D["haus"]); c = [np.array(q.exterior.coords) if q.geom_type == "Polygon" else np.zeros((5, 2)) for q in r]; e = [q[1] - q[0] if np.hypot(*(q[1] - q[0])) > np.hypot(*(q[2] - q[1])) else q[2] - q[1] for q in c]; D["haus_ri"] = np.degrees(np.arctan2([q[1] for q in e], [q[0] for q in e]))
    import mauern
    mw = pickle.load(open(ZWISCHEN / "mauern.pkl", "rb")); D["mauer"] = [shapely.make_valid(LineString(w["xy"]).buffer(mauern.DICKE, cap_style="flat", join_style="mitre", mitre_limit=2)) for w in mw]; D["mauer_baum"] = STRtree(D["mauer"]); D["mauer_fest"] = ["art" in w for w in mw]          # fest: Wände unter der Galerie am Bahnhof, die gelten auch innerhalb von Gebäudeumrissen
    D["rampe"], D["rampe_seg"] = rampen(D); D["rampe_baum"] = STRtree(D["rampe"])
    print("geladen: %d Fahrbahnen, %d Wege, %d Flächen, %d Absenkungen, %.0f s" % (len(bahn), len(wege), len(F), len(ab), time.time() - t0), flush=True)
    return D


def rampen(D):
    """Abgesenkte Bordsteine: an Übergängen und Einfahrten. Zurück: Umrisse der Rampen und die Strecken am Bordstein (x1, y1, x2, y2, Tiefe)"""
    form, seg = [], []; achsen = [LineString(k["xy"]) for k in D["K"]]; baum = STRtree(achsen); gut = np.array([k["rang"] >= 1 and not k["merkmal"] & 3 for k in D["K"]])
    def eintragen(p, i, halb, tief, seite=None):
        l = achsen[i]; s = l.project(Point(p)); a, b = (np.array(l.interpolate(q).coords[0]) for q in (max(0, s - .5), min(l.length, s + .5))); d = (b - a) / max(np.hypot(*(b - a)), 1e-6); n = np.array([-d[1], d[0]]); c = np.array(l.interpolate(s).coords[0]); rand = D["bahn"][i]
        for v in (1, -1) if seite is None else (seite,):
            z = LineString([c, c + n * v * 14]).intersection(rand)
            if z.is_empty: continue
            q = np.array(z.coords[-1]) if z.geom_type == "LineString" else c + n * v * z.length
            seg.append((*(q - d * halb), *(q + d * halb), tief)); form.append(LineString([q - d * halb, q + d * halb]).buffer(1.25, quad_segs=2))
    for p, halb, tief in D["ab"]:
        k = [i for i in baum.query(Point(p), predicate="dwithin", distance=11 if halb > 0 else 1.5) if gut[i]]
        if not k: continue
        i = min(k, key=lambda i: achsen[i].distance(Point(p)))
        if halb < 0: eintragen(p, i, -halb, tief)
        else:
            l = achsen[i]; s = l.project(Point(p)); c = np.array(l.interpolate(s).coords[0]); e = np.array(l.interpolate(min(l.length, s + .5)).coords[0]) - np.array(l.interpolate(max(0, s - .5)).coords[0]); o = np.asarray(p) - c; eintragen(p, i, halb, tief, 1 if e[0] * o[1] - e[1] * o[0] > 0 else -1)
    for f, art, mat, rang, l, t in D["wege"]:                                    # Einfahrten
        if art != "zufahrt": continue
        for p in (l.coords[0], l.coords[-1]):
            k = [i for i in baum.query(Point(p), predicate="dwithin", distance=.6) if gut[i]]
            if k:
                i = k[0]; m = np.array(l.interpolate(6, normalized=False).coords[0] if p == l.coords[0] else l.interpolate(max(0, l.length - 6)).coords[0]) - np.array(p); a = achsen[i]; s = a.project(Point(p)); e = np.array(a.interpolate(min(a.length, s + .5)).coords[0]) - np.array(a.interpolate(max(0, s - .5)).coords[0])
                eintragen(p, i, f.area / max(l.length, 1) / 2 + .7, .07, 1 if e[0] * m[1] - e[1] * m[0] > 0 else -1)
    return form, seg


def raster():
    """Raster aus dem Luftbild: Was ist grün, was befestigt, welche Farbe hat der Boden?  (1 m je Pixel, mit Rand)"""
    foto = np.zeros((HOCH + 2 * RAND, BREIT + 2 * RAND, 3), np.float32)
    from licht import uebersicht, schattenhoehe
    from bodenbild import entwickeln
    foto[RAND:-RAND, RAND:-RAND] = uebersicht(); dgm, dom, haus, krone = (np.load(ZWISCHEN / f"{n}.npy") for n in ("dgm1", "dom1", "hausmaske", "kronen")); s = json.load(open(ZWISCHEN / "sonne.json"))
    schatten = schattenhoehe(dom, s["azimut"], s["hoehe"], 90) - dgm > .35; hoch = (dom - dgm > .7) & ~haus.astype(bool)
    frei = ~(haus.astype(bool) | krone.astype(bool) | hoch); frei &= ~cv2.dilate((~frei).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool); summe = foto.sum(2) + 1
    gruen = (foto[..., 1] - np.maximum(foto[..., 0], foto[..., 2] * .98)) / summe
    np.savez(ZWISCHEN / "boden_raster.npz", foto=entwickeln(foto).astype(np.uint8), sonne=frei & ~schatten, frei=frei, gruen=np.clip(gruen * 2000, -127, 127).astype(np.int8), hoch=np.clip((dom - dgm) * 10, 0, 255).astype(np.uint8))


# ------------------------------------------------------------------ ein Block
def pol(g):
    """nur die Flächen einer beliebigen Form"""
    if g is None or g.is_empty: return Polygon()
    if g.geom_type in ("Polygon", "MultiPolygon"): return g
    return shapely.union_all([q for q in getattr(g, "geoms", ()) if q.geom_type in ("Polygon", "MultiPolygon")])


teile = lambda g: [] if g.is_empty else [g] if g.geom_type == "Polygon" else [q for q in g.geoms if q.geom_type == "Polygon"]


def umrisse(maske, x0, y1, m, mindest, tol, loecher=None):
    """Raster → geglättete Flächen"""
    k, h = cv2.findContours(maske.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE); aus = []
    if h is None: return Polygon()
    ringe = {}
    for i, c in enumerate(k):
        c = c[:, 0].astype(float)
        if len(c) < 8: continue
        c = np.c_[nd.uniform_filter1d(c[:, 0], 5, mode="wrap"), nd.uniform_filter1d(c[:, 1], 5, mode="wrap")]; ringe[i] = Polygon(np.c_[x0 + (c[:, 0] + .5) * m, y1 - (c[:, 1] + .5) * m]).simplify(tol)
    for i, p in ringe.items():
        if h[0][i][3] != -1 or p.area < mindest: continue
        p = shapely.make_valid(p); j = h[0][i][2]; loch = []
        while j != -1:
            if j in ringe and ringe[j].area > (loecher or mindest): loch.append(shapely.make_valid(ringe[j]))
            j = h[0][j][0]
        aus.append(p.difference(shapely.union_all(loch)) if loch else p)
    return pol(shapely.union_all(aus)) if aus else Polygon()


def sicher_(f, a, b):
    try: return f(a, b, grid_size=G)
    except shapely.errors.GEOSException: return f(shapely.set_precision(shapely.make_valid(a), G).buffer(0), shapely.set_precision(shapely.make_valid(b), G).buffer(0), grid_size=G)


ohne = lambda a, b: sicher_(shapely.difference, a, b)
schnitt = lambda a, b: sicher_(shapely.intersection, a, b)
dazu_ = lambda a, b: sicher_(shapely.union, a, b)


def rechne(a):
    i, j = a; t0 = time.time(); X0, Y0 = LINKS + i * BLOCK, UNTEN + j * BLOCK; innen = box(X0, Y0, X0 + BLOCK, Y0 + BLOCK); B = box(X0 - UEBER, Y0 - UEBER, X0 + BLOCK + UEBER, Y0 + BLOCK + UEBER)
    un = lambda l: shapely.set_precision(shapely.union_all([pol(g) for g in l], grid_size=G), G) if len(l) else Polygon()
    schneid = lambda g: pol(shapely.intersection(g, B))
    # ---- Fahrbahn mit ausgerundeten Ecken
    f = [k for k in D["bahn_baum"].query(B) if not D["bahn"][k].is_empty]; haupt = [k for k in f if D["haupt"][k]]; stich = [k for k in f if not D["haupt"][k]]
    bahn = schneid(un([D["bahn"][k] for k in haupt])); rund = []
    for k in D["knoten_baum"].query(B):
        p, r, w = D["knoten"][k]; s = schnitt(bahn, p.buffer(w + r))
        if not s.is_empty: rund.append(schnitt(s.buffer(r, quad_segs=5).buffer(-r, quad_segs=5), p.buffer(w)))
    osmf = [D["osm"][k] for k in D["osm_baum"].query(B)]; insel = [q for q in osmf if q[3] == "insel"]
    bahn = pol(un([bahn, *rund])); bahn = pol(bahn.buffer(.25, join_style="round", quad_segs=2).buffer(-.25, join_style="round", quad_segs=2)).simplify(.03)
    # ---- Straßengrundstück
    nu = [D["nutzung"][k] for k in D["nutzung_baum"].query(B)]
    strasse = un([g for g, n, b in nu if n == "Straßenverkehr" or n == "Platz" and b != "Parkplatz"]); weggrund = un([g for g, n, b in nu if n == "Weg"])
    rs = lambda n: RA[n][zy, zx]
    zy, zx = slice(OBEN + RAND - (Y0 + BLOCK + UEBER), OBEN + RAND - (Y0 - UEBER)), slice(X0 - UEBER - LINKS + RAND, X0 + BLOCK + UEBER - LINKS + RAND); x0, y1 = X0 - UEBER, Y0 + BLOCK + UEBER
    # grün oder befestigt: aus dem Infrarotbild (40 cm je Pixel), unter Bäumen vom Rand her aufgefüllt
    frei = cv2.resize(rs("frei").astype(np.uint8), (rs("frei").shape[1] * 5 // 2, rs("frei").shape[0] * 5 // 2), interpolation=cv2.INTER_NEAREST) > 0; n = frei.shape[0]
    ir = ausschnitt("infra", x0, y1, n).astype(np.float32); ndvi = (ir[..., 0] - ir[..., 1]) / (ir[..., 0] + ir[..., 1] + 12)
    gr = cv2.GaussianBlur(np.where(frei, ndvi, 0).astype(np.float32), (0, 0), .8); ge = cv2.GaussianBlur(frei.astype(np.float32), (0, 0), .8); sicher = ge > .4; idx = nd.distance_transform_edt(~sicher, return_distances=False, return_indices=True)
    wert = np.where(sicher, gr / np.maximum(ge, .01), 0); offen = np.where(sicher, wert, -1).astype(np.float32); wert = cv2.GaussianBlur(cv2.medianBlur(wert[tuple(idx)].astype(np.float32), 5), (0, 0), 1.4)
    gruen = umrisse(wert > GRUENWERT, x0, y1, .4, 5, .2, 32); streifen = umrisse(cv2.GaussianBlur(cv2.medianBlur(offen, 5), (0, 0), 1.2) > GRUENWERT, x0, y1, .4, 3, .22)
    # ---- Schichten, von oben nach unten: (Fläche, Material, Art, Merkmale)
    S = []; dazu = lambda g, mat, art, **m: None if g is None or g.is_empty else S.append((g, mat, art, m))
    haus = un([D["haus"][k] for k in D["haus_baum"].query(B)])
    inseln = un([q[0] for q in insel]) if insel else Polygon(); fahr = pol(ohne(bahn, inseln))
    gehflaeche = pol(ohne(strasse, fahr)); gehflaeche = pol(ohne(gehflaeche, streifen)) if not streifen.is_empty else gehflaeche
    wege = [D["wege"][k] for k in D["wege_baum"].query(B)]; geh_osm = un([w[0] for w in wege if w[1] == "gehweg"])
    # Bordstein gibt es, wo neben der Fahrbahn ein Gehweg oder eine befestigte Fläche liegt
    bord_aussen = pol(ohne(fahr.buffer(.15, join_style="mitre", mitre_limit=2), fahr)); innerorts = [D["bahn"][k] for k in haupt if D["stadt"][k]]; neben = dazu_(un([schnitt(gehflaeche, fahr.buffer(2.5)), geh_osm, inseln]).buffer(.4), un(innerorts).buffer(.3) if innerorts else Polygon())
    bord = pol(schnitt(bord_aussen, neben)); rinne = pol(schnitt(ohne(fahr, fahr.buffer(-.30, join_style="mitre", mitre_limit=2)), bord.buffer(.5)))
    # Fahrbahn je Straße (eigene Farbe, eigener Belag)
    k = D["mauer_baum"].query(B); mauer = pol(dazu_(ohne(un([D["mauer"][i] for i in k if not D["mauer_fest"][i]]), haus), un([D["mauer"][i] for i in k if D["mauer_fest"][i]]))) if len(k) else Polygon(); dazu(mauer, M["beton"], "mauer")
    if B.intersects(zob.BEREICH): S += [q for q in ZOB if q[0].intersects(B)]
    for g, mat, rang, art, t in insel: dazu(pol(ohne(g, bord_aussen)), mat or M["pflaster"], "insel")
    for q in einbauten.halte(B, fahr, dazu_(haus, mauer)): dazu(q[0], q[1], q[2], **q[3])                    # Wartebereiche der Haltestellen
    dazu(bord, M["bord"], "bord"); dazu(rinne, M["rinne"], "rinne", tief=1)
    for q in einbauten.beete(B, fahr): dazu(q[0], q[1], q[2], **q[3])                                       # Baumscheiben
    for g, mat, rang, art, t in sorted((q for q in osmf if q[2] >= 40 and q[3] != "insel"), key=lambda q: -q[2]): dazu(g, mat, art, t=t)
    rest = fahr
    for k in sorted(haupt, key=lambda k: -D["K"][k]["rang"]):
        q = D["K"][k]; g = pol(schnitt(D["bahn"][k].buffer(.02), rest)); dazu(g, BELAG_K[k], "bahn", tief=1, k=int(k), axis=1)
    dazu(fahr, M["asphalt"], "bahn", tief=1)
    for w in sorted((w for w in wege if w[1] == "treppe"), key=lambda w: -w[3]): dazu(w[0], w[2] if w[2] != M["asphalt"] else M["platten"], "treppe", achse=w[4], t=w[5])
    for w in (w for w in wege if w[1] == "gehweg"): dazu(pol(ohne(w[0], gehflaeche)), w[2], "gehweg", achse=w[4])
    zug = [w for w in wege if w[1] in ("weg", "zufahrt")]
    for g, mat, rang, art, t in sorted((q for q in osmf if 20 <= q[2] < 40), key=lambda q: -q[2]):
        if rang >= 22: dazu(g, mat or M["pflaster"], art, t=t)
    for w in sorted((w for w in zug if w[3] >= 5), key=lambda w: (w[2] == M["asphalt"], -w[3])): dazu(w[0], w[2], "weg", achse=w[4])
    fest_ = un([haus.buffer(1.0), mauer.buffer(1.6) if not mauer.is_empty else mauer, fahr.buffer(2.6), *[w[0].buffer(.4) for w in zug if w[3] in (3, 4)], *[D["bahn"][k].buffer(.5) for k in stich], *[q[0] for q in osmf if q[3] in ("platz", "bahnsteig")]])
    dazu(einbauten.boeschung(B, fest_), M["gebuesch"], "garten", hang=1)                                    # steile Hänge sind bewachsen
    dazu(pol(ohne(schnitt(gehflaeche, fahr.buffer(6.5)), un([q[0] for q in osmf if q[3] in ("platz", "parkplatz")]))) , 0, "gehflaeche")
    for w in sorted((w for w in zug if w[3] in (3, 4)), key=lambda w: -w[3]): dazu(w[0], w[2], "zufahrt", achse=w[4])
    for k in stich: dazu(D["bahn"][k], BELAG_K[k], "zufahrt", k=int(k), axis=1)
    for g, mat, rang, art, t in sorted((q for q in osmf if 20 <= q[2] < 22), key=lambda q: (-q[2], q[0].area)): dazu(pol(ohne(g, streifen)) if art == "parkplatz" else g, mat or M["asphalt"], art, t=t)
    for w in (w for w in zug if w[3] == 2): dazu(w[0], w[2], "pfad", achse=w[4])
    dazu(gehflaeche, 0, "gehflaeche")
    gl = un([D["gleis"][k] for k in D["gleis_baum"].query(B)]); dazu(gl, M["schotter"], "gleis")
    for g, n, b in nu:
        if "gewässer" in n.lower() and b not in ("Graben",): dazu(g, M["wasser"], "wasser")
    for g, mat, rang, art, t in sorted((q for q in osmf if q[2] < 20), key=lambda q: (-q[2], q[0].area)):
        if art == "wasser": dazu(g, mat, art); continue
        if art == "spielplatz" and not mat: continue
        dazu(g if art in ("acker", "wald", "busch") else pol(schnitt(g, gruen.buffer(.3))) if art in ("rasen", "wiese") else g, mat, art, t=t)
    # Grundstücke: grün oder befestigt laut Luftbild
    for g, n, b in nu:
        g = schneid(g)
        if g.is_empty: continue
        gartig = n in ("Wohnbaufläche", "Friedhof", "Fläche gemischter Nutzung") or n.startswith(("Sport", "Fläche besonderer")); mg = M["acker"] if b == "Ackerland" else M["wiese"] if n in ("Landwirtschaft", "Sumpf") or n.startswith("Unland") or b in ("Graben",) else M["waldboden"] if n in ("Wald", "Gehölz") else M["rasen"] if gartig else M["wiese"]
        if n in ("Landwirtschaft", "Wald", "Gehölz", "Sumpf") or b == "Graben": dazu(g, mg, "natur"); continue
        if "gewässer" in n.lower(): continue
        gg = pol(schnitt(g, gruen)); dazu(gg, mg, "garten"); art = "bahnhof" if n == "Bahnverkehr" else "gewerbe" if n.startswith("Industrie") else "hof"
        dazu(pol(ohne(g, gruen)), {"bahnhof": M["schotter"], "gewerbe": M["asphalt"]}.get(art, M["pflaster"]) if n != "Weg" else M["split"] if b is None else M["pflaster"], art)
    dazu(B, M["wiese"], "rest"); S = belagfelder.anwenden(S, B)
    return S, dict(haus=haus, fahr=fahr, bord=bord, t=time.time() - t0, innen=innen, B=B, strasse=strasse, inseln=inseln)


# ------------------------------------------------------------------ Schichten → lückenloses Netz aus Flächen
def stuecke(l, grenze=11):
    """Achse in Stücke fast gleicher Richtung teilen: [(Linie, Richtung)] und Schnitte dazwischen"""
    p = np.array(l.coords)[:, :2]; d = np.diff(p, axis=0); n = np.hypot(*d.T); p = p[np.r_[True, n > .01]]; d = d[n > .01]
    if len(d) == 0: return [], []
    w = np.degrees(np.arctan2(d[:, 1], d[:, 0])); aus, schnitt, a = [], [], 0
    for i in range(1, len(d) + 1):
        if i == len(d) or abs((w[i] - w[a] + 90) % 180 - 90) > grenze:
            v = p[i] - p[a]; aus.append((LineString(p[a:i + 1]), math.degrees(math.atan2(v[1], v[0]))))
            if i < len(d):
                m = d[i - 1] / np.hypot(*d[i - 1]) + d[i] / np.hypot(*d[i]); m /= max(np.hypot(*m), 1e-6); schnitt.append((p[i], np.array([-m[1], m[0]])))
            a = i
    return aus, schnitt


MUSTER = {M[n] for n in ("pflaster", "pflaster_rot", "pflaster_alt", "platten", "doppelt", "kleinstein", "bogen", "kopfstein", "grossplatte", "quadrat", "betonplatte", "rinne", "bord", "noppen", "rippen", "rasengitter", "holz", "gitter")}
NATUR = {M[n] for n in ("rasen", "wiese", "waldboden", "gebuesch", "acker")}


def zerlege(S, inf):
    """Alle Linien der Schichten zu einem Netz verschneiden; jede Masche bekommt die oberste Schicht, die dort liegt"""
    B, innen = inf["B"], inf["innen"]; X0, Y0, X1, Y1 = innen.bounds; R = innen.buffer(3, join_style="mitre")
    g = [pol(shapely.make_valid(shapely.set_precision(shapely.intersection(s[0], R), G))) for s in S]; da = [i for i, q in enumerate(g) if not q.is_empty]; S = [S[i] for i in da]; g = [g[i] for i in da]
    k = [i for i in D["bahn_baum"].query(R) if not D["bahn"][i].is_empty]; achsen = []; linien = []; ri = []
    for i in k:
        st, sn = stuecke(LineString(glatte_achse(D["K"][i]["xy"])))
        for l, w in st:
            if l.distance(R) < 20: achsen.append(l); ri.append(w)
        for p, n in sn:
            if R.contains(Point(p)): linien.append(LineString([p - n * 9, p + n * 9]))
    eigen = {}
    for q, s in enumerate(S):
        if "achse" in s[3] and s[1] in MUSTER | {0} or s[2] == "treppe":
            st, sn = stuecke(s[3]["achse"], 14); eigen[q] = (STRtree([l for l, _ in st]), [w for _, w in st])
            linien += [LineString([p - n * 3, p + n * 3]) for p, n in sn]
    geh = [S[q][0] for q in range(len(S)) if S[q][2] in ("gehflaeche", "gehweg", "insel")]
    fl = D["flur_baum"].query(R); ab = [D["rampe"][i] for i in D["rampe_baum"].query(R)]
    netz = [shapely.boundary(q) for q in g] + [D["flur"][i].boundary for i in fl] + [LineString([(X0 + t, Y0 - 3), (X0 + t, Y1 + 3)]) for t in range(0, BLOCK + 1, KACHEL)] + [LineString([(X0 - 3, Y0 + t), (X1 + 3, Y0 + t)]) for t in range(0, BLOCK + 1, KACHEL)] + linien + [r.boundary for r in ab]
    netz = shapely.union_all([shapely.intersection(shapely.set_precision(q, G), R) for q in netz], grid_size=G); f = shapely.get_parts(shapely.polygonize([netz])); f = f[shapely.area(f) > 0]
    p = shapely.point_on_surface(f); x, y = shapely.get_x(p), shapely.get_y(p); w = (x > X0) & (x < X1) & (y > Y0) & (y < Y1); f, p, x, y = f[w], p[w], x[w], y[w]; nr = np.full(len(f), -1)
    for q, h in enumerate(g):
        r = np.flatnonzero(nr < 0)
        if not len(r): break
        a, b, c, d = h.bounds; r = r[(x[r] > a) & (x[r] < c) & (y[r] > b) & (y[r] < d)]
        if len(r): shapely.prepare(h); nr[r[shapely.contains_xy(h, x[r], y[r])]] = q
    f, p, x, y, nr = (q[nr >= 0] for q in (f, p, x, y, nr))
    # ganz schmale Splitter gehören zum Nachbarn mit der längsten gemeinsamen Kante
    um_ = shapely.length(f); schmal = np.flatnonzero(2 * shapely.area(f) / um_ < .05)
    schmal = [i for i in schmal if S[nr[i]][2] not in ("bord", "rinne", "mauer") or shapely.area(f[i]) < 1e-3]
    netz_baum = STRtree(f)
    if schmal:
        for i in schmal:
            n = [j for j in netz_baum.query(f[i], predicate="intersects") if j != i]
            if n: s = shapely.length(shapely.intersection(f[n], f[i])); j = n[int(np.argmax(s))]; nr[i] = nr[j] if s.max() > 0 else nr[i]
    # Verlegerichtung
    art = np.array([s[2] for s in S])[nr]; mat = np.array([s[1] for s in S])[nr]; winkel = np.zeros(len(f)); ab_strasse = np.isin(art, ("gehflaeche", "bord", "rinne", "insel", "bahn", "gehweg")) & np.isin(mat, list(MUSTER | {0}))
    if achsen and ab_strasse.any(): baum = STRtree(achsen); i, j = baum.query_nearest(p[ab_strasse], all_matches=False); winkel[np.flatnonzero(ab_strasse)[i]] = np.array(ri)[j]
    for q, (baum, ws) in eigen.items():
        m = np.flatnonzero(nr == q)
        if len(m): i, j = baum.query_nearest(p[m], all_matches=False); winkel[m[i]] = np.array(ws)[j]
    m = np.flatnonzero(np.isin(art, ("hof", "parkplatz", "stellplatz", "platz", "gewerbe", "", "bahnhof", "bahnsteig", "zufahrt")) & (np.array([("achse" in s[3]) for s in S])[nr] == False))
    if len(m): i, j = D["haus_baum"].query_nearest(p[m], all_matches=False); winkel[m[i]] = D["haus_ri"][j]
    winkel = np.round((winkel % 180) / 3).astype(int) % 60; winkel[~np.isin(mat, list(MUSTER | {0}))] = 0
    # Grundstück für Höfe (eigene Farbe und eigener Belag je Grundstück)
    flur = np.full(len(f), -1); m = np.flatnonzero(np.isin(art, ("hof", "gewerbe", "bahnhof")))
    if len(m):
        i, j = D["flur_baum"].query(p[m], predicate="within"); flur[m[i]] = j
    # Belag der Gehwege: vom nächsten eingezeichneten Gehweg übernehmen
    q = [w for w in (D["wege"][i] for i in D["wege_baum"].query(R)) if w[1] == "gehweg"]; m = np.flatnonzero((art == "gehflaeche") & (mat == 0))
    if q and len(m): i, j = STRtree([w[4] for w in q]).query_nearest(p[m], max_distance=7, all_matches=False); mat[m[i]] = np.array([w[2] for w in q])[j]
    for i in schmal:                              # Splitter übernehmen auch Richtung und Grundstück des Nachbarn
        n = [j for j in netz_baum.query(f[i], predicate="intersects") if j != i and nr[j] == nr[i]]
        if n: j = max(n, key=lambda j: f[j].area); winkel[i], flur[i], mat[i] = winkel[j], flur[j], mat[j]
    kachel = ((x - X0) // KACHEL).astype(int) + 4 * ((y - Y0) // KACHEL).astype(int)
    schl = np.c_[nr, kachel, winkel, flur, mat]; _, inv = np.unique(schl, axis=0, return_inverse=True); inv = inv.ravel(); o = np.argsort(inv, kind="stable"); gr = np.split(o, np.flatnonzero(np.diff(inv[o])) + 1)
    neu = np.array([f[q[0]] if len(q) == 1 else shapely.coverage_union_all(f[q]) for q in gr]); erst = np.array([q[0] for q in gr])
    v0 = shapely.get_num_coordinates(neu).sum()
    try: neu = shapely.coverage_simplify(neu, .035)
    except Exception as e: print("coverage_simplify", e)
    return dict(form=neu, mat=mat[erst], art=art[erst], winkel=winkel[erst], kachel=kachel[erst], flur=flur[erst], schicht=nr[erst], S=[(s[1], s[2], {k_: v for k_, v in s[3].items() if k_ in ("k", "tief", "t", "farbe")}) for s in S], ecken=(int(v0), int(shapely.get_num_coordinates(neu).sum())), maschen=len(f))


BELAG_K = {}
D = RA = None
ZOB = zob.schichten()


def belaege():
    """Belag jeder Fahrbahn aus OSM"""
    W, _, _ = alles(); paar = {}
    for w in W:
        if w["tags"].get("highway") in FAHRBAR:
            for q in zip(w["nodes"][:-1], w["nodes"][1:]): paar[q] = w["tags"]; paar[q[::-1]] = w["tags"]
    return {i: belag(paar.get((k["ids"][0], k["ids"][1]), {}), M["asphalt"]) for i, k in enumerate(D["K"])}


def vorbereiten():
    global D, RA, BELAG_K
    D = lade(); BELAG_K = belaege()
    if not (ZWISCHEN / "boden_raster.npz").exists(): raster()
    RA = dict(np.load(ZWISCHEN / "boden_raster.npz"))


def lauf(a):
    try: S, inf = rechne(a); r = zerlege(S, inf); pickle.dump(r, open(ZWISCHEN / "flaechen" / f"{a[0]}_{a[1]}.pkl", "wb")); return a, len(r["form"]), r["ecken"][1], ""
    except Exception as e:
        import traceback; return a, 0, 0, traceback.format_exc()[-600:]


if __name__ == "__main__":
    t0 = time.time(); vorbereiten(); (ZWISCHEN / "flaechen").mkdir(exist_ok=True); jobs = [(i, j) for i in range(BREIT // BLOCK) for j in range(HOCH // BLOCK)]
    pickle.dump([tuple(map(float, q)) for q in D["rampe_seg"]], open(ZWISCHEN / "flaechen_rampen.pkl", "wb")); jobs = [a for a in jobs if len(sys.argv) < 2 or f"{a[0]}_{a[1]}" in sys.argv[1:]]
    with get_context("fork").Pool(4) as p:
        n = v = 0
        for k, (a, f, e, fehler) in enumerate(p.imap_unordered(lauf, jobs), 1):
            n += f; v += e
            if fehler: print("FEHLER", a, fehler, flush=True)
            if k % 40 == 0 or k == len(jobs): print(k, "von", len(jobs), "Blöcken,", n, "Flächen,", v, "Ecken, %.0f s" % (time.time() - t0), flush=True)
