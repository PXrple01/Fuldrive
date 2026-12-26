"""Straßenmarkierungen der ganzen Stadt: Mittellinien, Fahrstreifen, Haltelinien, Zebrastreifen, Radstreifen, Pfeile, Parkplätze, Kanaldeckel.

Alles bleibt Linie oder Zeichen (kein Bild) und wird erst auf der Grafikkarte gezeichnet, dadurch ist es aus jeder Nähe scharf.
Grundlage: Fahrbahnränder aus flaechen.py, Spuren, Ampeln und Vorfahrt aus verkehr.py, Abbiegepfeile und Radstreifen aus OpenStreetMap.
Ergebnis: web/daten/markierung.bin, web/daten/zeichen.webp, zwischen/markierung.pkl und zwischen/stellplaetze.json"""
import json, math, pickle, sys, zlib
from collections import Counter, defaultdict
import cv2, numpy as np, shapely, shapely.ops
from shapely import LineString, Point, Polygon, STRtree
from pyproj import Transformer
from gebiet import *
import osm, verkehr
from flaechen import glatte_achse
from packen import schreibe

# Muster: (Strichlänge, Lücke) in Metern
MUSTER = [(1, 0), (3, 6), (6, 12), (.5, .25), (.5, .5), (1, 1), (.5, .2), (1.5, 1.5)]
DURCH, LEIT, WEIT, WARTE, ZEBRA, SCHUTZ, FURT, KURZ = range(8)
ZEICHEN = ["gerade", "links", "rechts", "gerade_links", "gerade_rechts", "links_rechts", "rad", "bus", "dreissig", "rolli", "taxi", "deckel", "gully", "einordnen", "schule", "laden"]
Z = {n: i for i, n in enumerate(ZEICHEN)}
linien, zeichen, stell = [], [], []
streu = lambda *a: (zlib.crc32(repr(a).encode()) % 100003) / 100003


def linie(a, b, breit, muster=DURCH, phase=0.0, bruecke=0): linien.append((*a, *b, breit, muster, phase, bruecke))
def setze(n, p, r, breit, lang, bruecke=0): zeichen.append((*p, r[0], r[1], Z[n], breit, lang, bruecke))


class Bahn:
    """Mittellinie und halbe Breite einer Fahrbahn; Orte werden als (Meter entlang, Meter nach rechts) angegeben"""
    def __init__(s, k, prof, n):
        s.bruecke = int(bool(k["merkmal"] & verkehr.BRUECKE)); xy = glatte_achse(k["xy"] if prof else n["xy"]); l = verkehr.laenge(xy); t = np.unique(np.round(np.r_[l, np.arange(0, l[-1], 2.0)], 2)); t = t[(t <= l[-1])]; t = t[np.r_[True, np.diff(t) > .05]]
        p = np.c_[np.interp(t, l, xy[:, 0]), np.interp(t, l, xy[:, 1])]; r = np.gradient(p, t, axis=0) if len(p) > 1 else np.zeros_like(p); r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]; q = np.c_[r[:, 1], -r[:, 0]]      # q zeigt nach rechts
        if prof: L, R = np.interp(t, *prof[0]), np.interp(t, *prof[1])
        else: L = R = np.full(len(t), n["b"] / 2)
        p = p + q * ((R - L) / 2)[:, None]; s.t = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; s.p, s.r, s.q, s.w, s.l = p, r, q, (L + R) / 2, s.t[-1]

    def an(s, t, o=0.0):
        t = np.clip(t, 0, s.l); f = lambda a: np.interp(t, s.t, a); return np.array([f(s.p[:, 0]) + f(s.q[:, 0]) * o, f(s.p[:, 1]) + f(s.q[:, 1]) * o])

    def richtung(s, t): r = np.array([np.interp(t, s.t, s.r[:, 0]), np.interp(t, s.t, s.r[:, 1])]); return r / max(np.hypot(*r), 1e-6)
    def breite(s, t): return float(np.interp(t, s.t, s.w))

    def zug(s, a, b, o, breit, muster=DURCH, rueck=False):
        """Linie von a bis b Metern im Abstand o(w) von der Mitte; o ist eine Funktion der halben Breite"""
        if b - a < .4: return
        t = np.unique(np.r_[a, s.t[(s.t > a) & (s.t < b)], b]); w = np.interp(t, s.t, s.w); w = np.convolve(np.pad(w, 3, "edge"), np.ones(7) / 7, "valid") if len(w) > 3 else w; p = np.array([s.an(q, o(v)) for q, v in zip(t, w)])
        g = shapely.simplify(LineString(p), .02); p = np.array(g.coords); p = p[::-1] if rueck else p; ph = 0.0
        for c, d in zip(p[:-1], p[1:]): linie(c, d, breit, muster, ph, s.bruecke); ph += float(np.hypot(*(d - c)))

    def quer(s, t, a, b, breit, muster=DURCH, phase=0.0): linie(s.an(t, a), s.an(t, b), breit, muster, phase, s.bruecke)


def wegtags():
    """Eigenschaften des OSM-Wegs für jedes Paar benachbarter Punkte, dazu +1/−1 für die Zeichenrichtung"""
    d = {}
    for w in osm.alles()[0]:
        if "highway" in w["tags"]:
            for a, b in zip(w["nodes"][:-1], w["nodes"][1:]): d[a, b] = (w["tags"], 1); d[b, a] = (w["tags"], -1)
    return d


def fahrbahnen(N, K, F):
    T = wegtags(); B = []; an = defaultdict(list); knotentags = {p["id"]: p["tags"] for p in osm.alles()[1]}
    for i, (k, n, f) in enumerate(zip(K, N["kanten"], F)):
        b = Bahn(k, f[3], n); b.k, b.n, b.i = k, n, i; b.lw = lambda w, n=n: 2 * w / max(1, n["vor"] + n["rueck"]); b.tags, b.dreh = next(((t, r) for a, c in zip(k["ids"][:-1], k["ids"][1:]) if (a, c) in T for t, r in [T[a, c]]), ({}, 1)); B.append(b)
        if n["merkmal"] & verkehr.TUNNEL: b.zu = True; continue
        b.zu = False; an[n["von"]].append((i, 0)); an[n["nach"]].append((i, 1))
    for b in B:                                   # Hat die Straße eine Mittellinie?
        n, t = b.n, b.tags; z = n["vor"] + n["rueck"]; w = float(np.median(b.w)) * 2; lm = t.get("lane_markings"); b.mitte = bool(n["vor"] and n["rueck"] and lm != "no" and not n["merkmal"] & verkehr.KREISEL and w > 5.3 and (lm == "yes" or n["rang"] >= 4 or z >= 3 or n["rang"] == 3 and w >= 6.2 and n["tempo"] >= 40)); b.spurig = lm != "no" and (n["rang"] >= 3 or lm == "yes")
    signal = defaultdict(list)
    for g, i, d, s, *_ in N["ampeln"]: signal[int(i), int(d)].append(float(s))
    ab = {}                                       # Wie weit vor dem Kreuzungspunkt enden die Linien?
    for kn, l in an.items():
        r = {(i, e): (lambda b: b.richtung(min(6, b.l / 2)) if not e else -b.richtung(b.l - min(6, b.l / 2)))(B[i]) for i, e in l}
        for i, e in l:
            a = B[i]; weit = 0.0; durch = False
            if len(l) > 2:
                partner = [(o, f) for o, f in l if (o, f) != (i, e) and r[i, e] @ r[o, f] < -.82]
                for o, f in partner: durch |= a.mitte and B[o].mitte and not signal.get((i, 1 if e == 0 else 0)) and all(B[q].n["rang"] < min(a.n["rang"], B[o].n["rang"]) for q, _ in l if q not in (i, o))
                for o, f in l:
                    if (o, f) == (i, e): continue
                    c, s = r[i, e] @ r[o, f], abs(r[i, e][0] * r[o, f][1] - r[i, e][1] * r[o, f][0])
                    if c > -.82: weit = max(weit, (B[o].breite(0 if f == 0 else B[o].l) + .25) / max(s, .4))
                weit = min(max(weit, 1.5), 14, a.l * .48)
            ab[i, e] = (0.0 if durch else weit, weit)
    stopp = {}
    for b in B:
        i, n = b.i, b.n
        if b.zu or b.l < 1.5 or n["merkmal"] & verkehr.GESPERRT and n["rang"] < 2: continue
        z = n["vor"] + n["rueck"]; a0, a1 = ab.get((i, 0), (0, 0)), ab.get((i, 1), (0, 0)); mitte = lambda w: w - n["vor"] * b.lw(w)
        halb = {0: (lambda w: mitte(w) if b.n["rueck"] else -w), 1: (lambda w: mitte(w) if b.n["vor"] else w)}
        # Haltelinien an Ampeln und Stoppschildern, Wartelinien an "Vorfahrt achten"
        for d in (0, 1):
            if not (n["vor"] if d == 0 else n["rueck"]): continue
            ende = b.l - a1[1] if d == 0 else a0[1]; orte = []
            for s in signal.get((i, d), []):
                q = s / max(n["l"][-1], .1) * b.l if d == 0 else b.l - s / max(n["l"][-1], .1) * b.l; orte.append((min(q, ende - .3) if d == 0 else max(q, ende + .3), 0))
            if not orte and n["rang"] >= 1:
                re = int(N["regel"][i][1 - d]); voll = len(an[n["nach"] if d == 0 else n["von"]]) > 2
                if voll and re == verkehr.HALT: orte.append((ende - .3 if d == 0 else ende + .3, 0))
                elif voll and re == verkehr.ACHTEN and n["rang"] >= 2 and not n["merkmal"] & verkehr.GESPERRT and (n["rang"] >= 3 or streu(i, d, "w") < .55): orte.append((ende - .25 if d == 0 else ende + .25, 1))
            for q, art in orte:
                if not 1 < q < b.l - 1: continue
                w = b.breite(q); m = halb[d](w); u, v = (m + .1, w - .12) if d == 0 else (-w + .12, m - .1)
                if v - u > 1: b.quer(q, u, v, .5, WARTE if art else DURCH, .12); stopp[i, d] = (q, art)
        # Mittellinie und Fahrstreifen
        von, bis = a0[0], b.l - a1[0]; solid = [(None, None)] * 2
        def abschnitte():                         # durchgezogen kurz vor Ampeln, sonst gestrichelt
            u, v = von, bis; x = min(30, b.l * .45)
            if (i, 1) in stopp and not stopp[i, 1][1]: u = max(u, stopp[i, 1][0]); yield u, min(u + x, v), DURCH; u = min(u + x, v)
            if (i, 0) in stopp and not stopp[i, 0][1]: v = min(v, stopp[i, 0][0]); w_ = max(v - x, u); yield w_, v, DURCH; v = w_
            yield u, v, None
        muster, breit = (WEIT, .15) if n["rang"] >= 6 or n["tempo"] >= 70 else (LEIT, .12)
        for u, v, m in abschnitte():
            if b.mitte:
                if z >= 4 and n["vor"] > 1 and n["rueck"] > 1:
                    for s in (-.13, .13): b.zug(u, v, lambda w, s=s: mitte(w) + s, .12)
                else: b.zug(u, v, mitte, breit, muster if m is None else m)
            if b.spurig:
                for j in range(1, n["vor"]): b.zug(u, v, lambda w, j=j: w - j * b.lw(w), breit, muster if m is None else m)
                for j in range(1, n["rueck"]): b.zug(u, v, lambda w, j=j: -w + j * b.lw(w), breit, muster if m is None else m, True)
        if (n["rang"] >= 6 or n["tempo"] >= 70) and b.tags.get("lane_markings") != "no":
            u, v = a0[1], b.l - a1[1]
            for s in (-1, 1): b.zug(u, v, lambda w, s=s: s * (w - .28), .15 if n["rang"] < 7 else .2)
        # Radstreifen: Schutzstreifen gestrichelt, Radfahrstreifen durchgezogen
        for seite, s in (("right", 1), ("left", -1)):
            echt = seite if b.dreh > 0 else {"right": "left", "left": "right"}[seite]; g = lambda q: b.tags.get(f"cycleway:{echt}{q}", b.tags.get(f"cycleway:both{q}"))
            if g("") != "lane" or not b.spurig and n["rang"] < 2: continue
            fest = g(":lane") == "exclusive"; o = 1.95 if fest else 1.55
            if np.median(b.w) < 2.6: continue
            b.zug(a0[0] if a0[0] < 1 else a0[1], b.l - (a1[0] if a1[0] < 1 else a1[1]), lambda w, s=s, o=o: s * (w - o), .25 if fest else .12, DURCH if fest else SCHUTZ); r = 1 if s > 0 or not n["rueck"] else -1
            for q in np.arange(a0[1] + 9, b.l - a1[1] - 5, 58): setze("rad", b.an(q, s * (b.breite(q) - o / 2)), b.richtung(q) * r, .95, 1.5, b.bruecke)
        # Abbiegepfeile
        for d in (0, 1):
            zahl = n["vor"] if d == 0 else n["rueck"]
            if not zahl: continue
            vorw = (d == 0) == (b.dreh > 0); s = b.tags.get("turn:lanes:forward" if vorw else "turn:lanes:backward") or (b.tags.get("turn:lanes") if not n["rueck"] or not n["vor"] else None)
            if not s: continue
            teile = s.split("|"); q0 = stopp[i, d][0] if (i, d) in stopp else b.l - a1[1] - 1 if d == 0 else a0[1] + 1
            for m, t in enumerate(teile):
                j = len(teile) - 1 - m; t = set(t.split(";")); L, R, G = bool(t & {"left", "slight_left", "sharp_left"}), bool(t & {"right", "slight_right", "sharp_right"}), "through" in t
                art = "gerade_links" if G and L else "gerade_rechts" if G and R else "links_rechts" if L and R else "links" if L else "rechts" if R else "gerade" if G else "einordnen" if t & {"merge_to_left", "merge_to_right"} else None
                if not art or j >= zahl + 1: continue
                for weg in ((9, 31, 53, 80) if n["rang"] >= 4 else (9, 30)):
                    q = q0 - weg if d == 0 else q0 + weg
                    if not (a0[1] + 4 < q < b.l - a1[1] - 3): continue
                    w = b.breite(q); lw = 2 * w / max(1, n["vor"] + n["rueck"]) if len(teile) == zahl else (w - mitte(w) if d == 0 else w + mitte(w)) / len(teile); o = w - (j + .5) * lw; r = b.richtung(q) * (1 if d == 0 else -1); setze(art, b.an(q, o if d == 0 else -o), -r if art == "einordnen" and "merge_to_right" in t else r, 1.5 if art not in ("gerade",) else 1.1, 5.0, b.bruecke)
        if n["merkmal"] & verkehr.BUS and n["rang"] >= 1:
            for q in np.arange(a0[1] + 8, b.l - a1[1] - 6, 55): setze("bus", b.an(q, b.breite(q) / 2 if n["rueck"] else 0), b.richtung(q), 1.9, 4.0, b.bruecke)
        if n["tempo"] == 30 and n["rang"] in (2, 3):   # "30" am Anfang der Zone
            for e, kn in ((0, n["von"]), (1, n["nach"])):
                if any(B[o].n["tempo"] >= 50 and B[o].n["rang"] >= 3 for o, _ in an[kn]) and b.l > 30 and streu(i, e, "30") < .5: q = a0[1] + 9 if e == 0 else b.l - a1[1] - 9; w = b.breite(q); r = b.richtung(q) * (1 if e == 0 else -1); setze("dreissig", b.an(q, (w / 2 if n["rueck"] else 0) * (1 if e == 0 else -1)), r, 1.5, 3.2, b.bruecke)
        # Kanaldeckel und Gullys
        if not b.bruecke and n["rang"] >= 1 and n["tempo"] <= 60:
            for q in np.arange(6 + 30 * streu(i, "d"), b.l - 3, 46): v = streu(i, q, "o"); setze("deckel", b.an(q, (v - .5) * b.breite(q) * 1.3), b.richtung(q), .64, .64)
            for m, q in enumerate(np.arange(max(a0[1], 3) + 9 * streu(i, "g"), b.l - max(a1[1], 3), 24)):
                s = 1 if (m + i) % 2 else -1; setze("gully", b.an(q, s * (b.breite(q) - .2)), b.richtung(q), .32, .5)
    # Übergänge
    ort = {}
    for b in B:
        if b.zu: continue
        l = verkehr.laenge(b.k["xy"])
        for j, kn in enumerate(b.k["ids"]):
            if kn in knotentags and (kn not in ort or b.n["rang"] > B[ort[kn][0]].n["rang"]): ort[kn] = (b.i, l[j] / max(l[-1], .1) * b.l)
    zahl = Counter()
    for kn, (i, q) in ort.items():
        t = knotentags[kn]; b = B[i]; m = t.get("crossing:markings", ""); c = t.get("crossing", "")
        if t.get("highway") != "crossing" and not c or b.n["rang"] < 1 or b.l < 5: continue
        q = float(np.clip(q, min(ab.get((i, 0), (0, 0))[1] + 2, b.l / 2), max(b.l - ab.get((i, 1), (0, 0))[1] - 2, b.l / 2))); w = b.breite(q)
        if c == "zebra" or m.startswith("zebra") or t.get("crossing_ref") == "zebra": b.quer(q, -w + .06, w - .06, 4.0, ZEBRA, (.25 - (w - .06)) % 1.0); zahl["Zebra"] += 1
        elif c == "traffic_signals" or t.get("crossing:signals") == "yes" or m in ("dashes", "lines", "yes"):
            for s in (-1.9, 1.9): b.quer(np.clip(q + s, 0, b.l), -w + .1, w - .1, .12, DURCH if m == "lines" else FURT)
            zahl["Furt"] += 1
    # Bushaltestellen am Straßenrand: Zickzacklinie
    for i, d, s, name in N["halt"]:
        b = B[int(i)]; n = b.n
        if b.zu or n["rang"] < 2 or n["merkmal"] & verkehr.BUS or streu(name, int(i), "z") > .6 or b.l < 24: continue
        q = float(s) / max(n["l"][-1], .1) * b.l; q = q if d == 0 else b.l - q; r = 1 if d == 0 else -1; u, v = sorted((q - 14 * r, q + 3 * r)); u, v = max(u, 5), min(v, b.l - 5)
        if v - u < 10: continue
        x = np.arange(u, v + .1, 3.0); P = [b.an(t, r * (b.breite(t) - (.25 if m % 2 else 1.95))) for m, t in enumerate(x)]
        for p0, p1 in zip(P[:-1], P[1:]): linie(p0, p1, .12, bruecke=b.bruecke)
        for o in (.25, 1.95): linie(b.an(x[0], r * (b.breite(x[0]) - o)), b.an(x[-1], r * (b.breite(x[-1]) - o)), .12, bruecke=b.bruecke)
        setze("bus", b.an((x[0] + x[-1]) / 2, r * (b.breite(q) - 2.9 if b.breite(q) > 3.4 else b.breite(q) - 1.1)), b.richtung(q) * r, 1.6, 3.2, b.bruecke); zahl["Haltestelle"] += 1
    print("Übergänge und Haltestellen:", dict(zahl), "| Haltelinien", len(stopp), "| mit Mittellinie %.0f km" % (sum(b.l for b in B if b.mitte) / 1e3)); return B


# ---------- Parkplätze ----------
def parken(B):
    """Einzelne Stellplätze: eingezeichnete, solche am Straßenrand und auf Parkplätzen mit Fahrgassen. Dort stehen später auch geparkte Autos"""
    um = Transformer.from_crs(4326, 25832, always_xy=True); E = json.load(open(ROH / "osm" / "gesamt.json"))["elements"]; fl = []
    for e in E:
        t = e.get("tags", {})
        if e["type"] != "way" or t.get("amenity") not in ("parking", "parking_space") or len(e.get("geometry", ())) < 4 or t.get("building") or t.get("parking") in ("multi-storey", "underground", "rooftop", "carports", "sheds", "garage_boxes") or t.get("layer", "0").startswith("-"): continue
        g = shapely.make_valid(Polygon(np.c_[um.transform([q["lon"] for q in e["geometry"]], [q["lat"] for q in e["geometry"]])]))
        if g.geom_type == "Polygon" and g.area > 7 and shapely.box(LINKS, UNTEN, RECHTS, OBEN).contains(g): fl.append((g, t))
    haus = pickle.load(open(ROH / "alkis" / "GebaeudeBauwerk.pkl", "rb")); haus = [shapely.make_valid(g) for g, a in haus.values() if a.get("gebnutzbez") in ("Gebäude", "Turm")]; hb = STRtree(haus); bahn = [LineString(b.p) for b in B if not b.zu and len(b.p) > 1]; bb = STRtree(bahn); breit = [float(np.median(b.w)) for b in B if not b.zu and len(b.p) > 1]
    gassen = [LineString(w["xy"]) for w in osm.alles()[0] if w["tags"].get("service") == "parking_aisle" and len(w["xy"]) > 1]; gb = STRtree(gassen); feld = defaultdict(list); n = Counter()
    def platz(m, r, b, l, strich=True, rolli=False):
        """Ein Stellplatz: Mitte m, Richtung r (Nase des Autos), Breite, Länge. Zurück: passt er?"""
        q = np.array([-r[1], r[0]]); e = [m + r * l / 2 + q * b / 2, m + r * l / 2 - q * b / 2, m - r * l / 2 - q * b / 2, m - r * l / 2 + q * b / 2]; g = Polygon(e); f = (int(m[0] // 12), int(m[1] // 12))
        if any(g.intersection(h).area > .25 for i in (-1, 0, 1) for j in (-1, 0, 1) for h in feld.get((f[0] + i, f[1] + j), ())) or any(haus[i].intersects(g) for i in hb.query(g)): return False
        feld[f].append(g); stell.append((*m, math.atan2(r[1], r[0]), b, l, int(rolli)))
        if strich:
            for s in (-1, 1): linie(m - r * l / 2 + q * s * b / 2, m + r * l / 2 + q * s * b / 2, .1)
        if rolli: setze("rolli", m - r * l * .1, r, 1.3, 1.5)
        return True
    for g, t in sorted(fl, key=lambda q: q[0].area):
        kiste = shapely.minimum_rotated_rectangle(g); c = np.array(kiste.exterior.coords); a, b = c[1] - c[0], c[2] - c[1]; la, lb = np.hypot(*a), np.hypot(*b); u = (a / la) if la > lb else (b / lb); L, W = max(la, lb), min(la, lb); m = np.array(kiste.centroid.coords[0]); v = np.array([-u[1], u[0]]); rolli = t.get("parking_space") == "disabled" or t.get("access:disabled") == "designated" or t.get("wheelchair") == "designated"
        fest = t.get("surface", "asphalt") in ("asphalt", "paving_stones", "concrete", "sett", "concrete:plates"); strich = fest and t.get("markings") != "no"; art = t.get("parking")
        if t["amenity"] == "parking_space" and g.area < 28: n["einzeln"] += platz(m, u, W, L, strich, rolli); continue
        if art in ("street_side", "lane", "on_kerb", "half_on_kerb") or t["amenity"] == "parking_space":
            laengs = t.get("orientation", "parallel" if W < 3.4 else "perpendicular") == "parallel" or W < 3.4
            # gebogene Streifen: der Achse der nächsten Straße folgen
            j = min(bb.query(g, predicate="dwithin", distance=14), key=lambda i: bahn[i].distance(g.centroid), default=None); w = 5.7 if laengs else 2.5
            if j is None: achse = LineString([m - u * L / 2, m + u * L / 2]); quer0 = 0
            else:
                s = sorted(bahn[j].project(Point(p)) for p in g.exterior.coords); achse = shapely.ops.substring(bahn[j], s[0], s[-1])
                if achse.length < .6 * L: achse = LineString([m - u * L / 2, m + u * L / 2])
            zahl = int((achse.length + .3) / w)
            for i in range(zahl):
                s = (achse.length - zahl * w) / 2 + (i + .5) * w; p0 = np.array(achse.interpolate(s - .3).coords[0]); p1 = np.array(achse.interpolate(s + .3).coords[0]); r = p1 - p0
                if np.hypot(*r) < .1: continue
                r /= np.hypot(*r); q = np.array([-r[1], r[0]]); p = (p0 + p1) / 2; schnitt = LineString([p - q * 16, p + q * 16]).intersection(g)
                if schnitt.is_empty or schnitt.geom_type != "LineString" or not 1.5 < schnitt.length < 9: continue
                k = np.array(schnitt.coords); mm = k.mean(0); tief = schnitt.length
                if laengs: ok = platz(mm, r, min(tief, 2.2), w, strich and streu(round(m[0])) < .7 and t.get("surface") == "asphalt")
                else: ok = platz(mm, q if (mm - p) @ q > 0 else -q, w, min(tief, 5.2), strich)
                n["Straßenrand"] += ok
            continue
        if g.area < 90: continue
        innen = shapely.buffer(g, .5); lokal = [gassen[i] for i in gb.query(innen, predicate="intersects")]; strassen_ = [shapely.buffer(bahn[i], breit[i]) for i in bb.query(innen, predicate="intersects")]; frei = shapely.union_all([shapely.buffer(x, 2.6) for x in lokal] + strassen_) if lokal or strassen_ else Polygon(); reihen = []
        achsen = [x for x in lokal] + [bahn[i] for i in bb.query(innen, predicate="intersects") if B[i].n["rang"] <= 1]
        for x in sorted(achsen, key=lambda q: -q.length):
            for p0, p1 in zip(np.array(x.coords)[:-1], np.array(x.coords)[1:]):
                l = np.hypot(*(p1 - p0))
                if l < 3: continue
                r = (p1 - p0) / l; q = np.array([-r[1], r[0]])
                for s in (1, -1): reihen += [(p0 + r * (i + .5) * 2.5 + q * s * 5.55, q * s) for i in range(int(l / 2.5))]
        if not achsen:                            # keine Fahrgassen bekannt: Reihen von einer Längsseite her füllen
            y = -W / 2 + 2.6; k = 0
            while y < W / 2 - 2.4:
                reihen += [(m + u * (-L / 2 + 1.35 + i * 2.5) + v * y, v * (1 if k % 2 == 0 else -1)) for i in range(int(L / 2.5))]; y += 11.0 if k % 2 == 0 else 5.1; k += 1
        for mm, r in reihen:
            q = np.array([-r[1], r[0]]); e = Polygon([mm + r * 2.4 + q * 1.2, mm + r * 2.4 - q * 1.2, mm - r * 2.4 - q * 1.2, mm - r * 2.4 + q * 1.2])
            if innen.contains(e) and (frei.is_empty or e.intersection(frei).area < .4): n["Parkplatz"] += platz(mm, r, 2.5, 5.0, strich)
    print("Stellplätze:", dict(n))


# ---------- Zeichen als Abstandsbilder ----------
def bilder():
    """Jedes Zeichen in 128 × 256 Punkten: R = Abstand zum Rand (128 = Rand), G = Helligkeit (nur Deckel und Gully)"""
    from PIL import Image, ImageDraw, ImageFont
    X, Y, N = 128, 256, 4; aus = np.zeros((2 * Y, 8 * X, 3), np.uint8); fett = str(WEB.parent / "schrift" / "dinish-latin-700-normal.woff2")
    def schrift(s, hoch, d):
        for datei in ("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
            try: f = ImageFont.truetype(datei, hoch * N); break
            except OSError: continue
        b = d.textbbox((0, 0), s, font=f); t = Image.new("L", (b[2] - b[0], b[3] - b[1])); ImageDraw.Draw(t).text((-b[0], -b[1]), s, font=f, fill=255); return t
    pfeil = lambda x, y, r, g=1.0: [(x + dx * g * (1 if r == 0 else 0) + dy * g * r, y + (dy * g if r == 0 else dx * g)) for dx, dy in ((-24, 0), (0, -62), (24, 0))]
    for nr, name in enumerate(ZEICHEN):
        im = Image.new("L", (X * N, Y * N)); d = ImageDraw.Draw(im); P = lambda l: [(a * N, b * N) for a, b in l]; hell = np.full((Y, X), 255, np.uint8)
        if name in ("gerade", "gerade_links", "gerade_rechts"): x = 64 if name == "gerade" else 78 if name == "gerade_links" else 50; d.polygon(P([(x - 7, 246), (x - 7, 92), (x - 24, 92), (x, 10), (x + 24, 92), (x + 7, 92), (x + 7, 246)]), fill=255)
        for s, da in ((-1, "links" in name.split("_")), (1, "rechts" in name.split("_"))):
            if name in ("links_rechts",) or da:
                x = 64 if name in ("links", "rechts", "links_rechts") else 78 if s < 0 else 50; x += -s * 26 if name in ("links", "rechts") else 0; y = 118 if not name.startswith("gerade") else 168; w = 38 if name == "links_rechts" else 58
                d.polygon(P([(x - 7, 246), (x - 7, y + 60), (x + 7, y + 60), (x + 7, 246)]), fill=255) if not name.startswith("gerade") else None
                k = [(x + s * 7, y + 70), (x + s * 9, y + 30), (x + s * (w - 22), y + 8), (x + s * (w - 22), y + 34), (x + s * w, y - 6), (x + s * (w - 22), y - 52), (x + s * (w - 22), y - 18), (x - s * 4, y + 8), (x - s * 7, y + 40), (x - s * 7, y + 70)]; d.polygon(P(k), fill=255)
        if name == "einordnen": d.polygon(P([(86, 246), (86, 150), (48, 92), (62, 74), (20, 22), (24, 116), (38, 104), (72, 158), (72, 246)]), fill=255)
        if name == "rad":
            y = 158
            for x in (31, 97): d.ellipse([(x - 27) * N, (y - 40) * N, (x + 27) * N, (y + 40) * N], outline=255, width=6 * N)
            for a, b in (((31, y), (52, y - 66)), ((52, y - 66), (88, y - 66)), ((52, y - 66), (62, y)), ((62, y), (88, y - 66)), ((31, y), (62, y)), ((97, y), (84, y - 92)), ((84, y - 92), (98, y - 98)), ((52, y - 66), (48, y - 84)), ((38, y - 85), (58, y - 85))): d.line(P([a, b]), fill=255, width=6 * N)
        if name in ("bus", "dreissig", "taxi", "schule"):
            t = schrift({"bus": "BUS", "dreissig": "30", "taxi": "TAXI", "schule": "SCHULE"}[name], 90, d); t = t.resize((116 * N, (230 if name != "dreissig" else 224) * N)); im.paste(t, (6 * N, 13 * N))
        if name == "rolli":
            d.ellipse([54 * N, 14 * N, 76 * N, 54 * N], fill=255); d.line(P([(62, 58), (64, 128), (96, 134), (108, 196), (120, 190)]), fill=255, width=10 * N); d.line(P([(63, 88), (92, 92)]), fill=255, width=8 * N); d.arc([22 * N, 96 * N, 92 * N, 236 * N], 20, 262, fill=255, width=9 * N)
        if name == "laden": d.polygon(P([(74, 14), (30, 142), (62, 142), (50, 240), (100, 108), (68, 108)]), fill=255)
        if name == "deckel":
            d.ellipse([4 * N, 8 * N, 124 * N, 248 * N], fill=255); yy, xx = np.mgrid[0:Y, 0:X]; u, v = (xx - 63.5) / 60, (yy - 127.5) / 120; r = np.hypot(u, v); g = np.full((Y, X), 118.0); g[((np.floor(u * 7) + np.floor(v * 7)) % 2 == 0) & (r < .8)] = 175; g[(np.abs(r - .84) < .025) | (np.abs(r - .97) < .03)] = 40; g[(r < .16)] = 150; g[np.abs(r - .17) < .025] = 50; hell = g
        if name == "gully":
            d.rounded_rectangle([4 * N, 8 * N, 124 * N, 248 * N], 6 * N, fill=255); yy, xx = np.mgrid[0:Y, 0:X]; g = np.full((Y, X), 170.0); g[(xx > 14) & (xx < 114) & (yy > 20) & (yy < 236) & (yy % 27 > 9) & (np.abs(xx - 64) > 5)] = 14; hell = g
        m = np.asarray(im) > 127; ab = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5) - cv2.distanceTransform((~m).astype(np.uint8), cv2.DIST_L2, 5); ab = cv2.resize(ab.astype(np.float32), (X, Y), interpolation=cv2.INTER_AREA) / N; oy, ox = nr // 8 * Y, nr % 8 * X
        aus[oy:oy + Y, ox:ox + X, 0] = np.clip(128 + ab * 10, 0, 255); aus[oy:oy + Y, ox:ox + X, 1] = np.clip(hell, 0, 255)
    Image.fromarray(aus).save(WEB / "zeichen.webp", lossless=True, method=6); return aus


def main():
    N, K, F = (pickle.load(open(ZWISCHEN / n, "rb")) for n in ("netz.pkl", "strassenrand.pkl", "fahrbahnen.pkl")); B = fahrbahnen(N, K, F); print(len(linien), "Linien,", len(zeichen), "Zeichen"); parken(B); bilder()
    # Der Busbahnhof ist von Hand nachgemessen: dort zählt nur, was in zob.py steht
    import zob
    for l, k in ((linien, lambda q: ((q[0] + q[2]) / 2, (q[1] + q[3]) / 2)), (zeichen, lambda q: q[:2]), (stell, lambda q: q[:2])): p = np.array([k(q) for q in l], float); w = shapely.contains_xy(zob.BEREICH, p[:, 0], p[:, 1]); l[:] = [q for q, d in zip(l, w) if not d]
    zob.markierung(linie, setze)
    L, S = np.array(linien, float), np.array(zeichen, float); m = np.array(MITTE); L[:, :2] -= m; L[:, 2:4] -= m; S[:, :2] -= m; pickle.dump(dict(linien=L, zeichen=S), open(ZWISCHEN / "markierung.pkl", "wb"))
    T = np.array(stell, float).reshape(-1, 6); T[:, :2] -= m; json.dump(T.round(3).tolist(), open(ZWISCHEN / "stellplaetze.json", "w"))
    o = np.lexsort((L[:, 0] // 100, L[:, 1] // 100)); L = L[o]; o = np.lexsort((S[:, 0] // 100, S[:, 1] // 100)); S = S[o]; a = np.round(L[:, :4] * 100).astype(np.int32); d = lambda v: np.diff(v, prepend=0).astype(np.int32)
    schreibe(WEB / "markierung.bin", dict(x=d(a[:, 0]), y=d(a[:, 1]), dx=np.clip(a[:, 2] - a[:, 0], -32767, 32767).astype(np.int16), dy=np.clip(a[:, 3] - a[:, 1], -32767, 32767).astype(np.int16), breit=np.round(L[:, 4] * 100).astype(np.uint16), muster=(L[:, 5].astype(int) | L[:, 7].astype(int) << 7).astype(np.uint8), phase=np.round(L[:, 6] % 12 * 100).astype(np.uint16),
        zx=d(np.round(S[:, 0] * 100).astype(np.int32)), zy=d(np.round(S[:, 1] * 100).astype(np.int32)), zw=np.round((np.arctan2(S[:, 3], S[:, 2]) % (2 * np.pi)) / (2 * np.pi) * 65536).astype(np.int64).astype(np.uint16), art=(S[:, 4].astype(int) | S[:, 7].astype(int) << 7).astype(np.uint8), zb=np.round(S[:, 5] * 50).astype(np.uint8), zl=np.round(S[:, 6] * 40).clip(0, 255).astype(np.uint8),
        px=d(np.round(T[:, 0] * 100).astype(np.int32)), py=d(np.round(T[:, 1] * 100).astype(np.int32)), pw=np.round((T[:, 2] % (2 * np.pi)) / (2 * np.pi) * 65536).astype(np.int64).astype(np.uint16), pl=np.round(T[:, 4] * 20).astype(np.uint8)), muster=MUSTER, zeichen=ZEICHEN)
    print(Counter(ZEICHEN[int(i)] for i in S[:, 4]), len(L), "Linien", len(T), "Stellplätze")


if __name__ == "__main__":
    main()
