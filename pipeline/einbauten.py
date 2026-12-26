"""Was in den Boden eingelassen ist: Baumscheiben, Wartebereiche der Haltestellen und Böschungen.

flaechen.py ruft lade() einmal auf und schicht(B, …) für jeden Rechenblock. Zurück kommen fertige Schichten (Fläche, Material, Art, Merkmale)."""
import math, pickle
import cv2, numpy as np, shapely
from shapely import LineString, Point, STRtree, box
from gebiet import *
from material import M
import zob

MM = np.array(MITTE, float)
HELL, KANTE = (178, 174, 165), (206, 203, 195)                             # Platten und Hochbord an Haltestellen
STEIL = .25                                                                 # ab dieser Neigung (25 cm je Meter) liegt kein Pflaster mehr
D = {}


def lade(K, bahn):
    """K: Fahrbahnen (strassenrand.pkl), bahn: ihre Umrisse"""
    # Baumscheiben
    p = ZWISCHEN / "baumbeete.pkl"; b = pickle.load(open(p, "rb")) if p.exists() else []; b = [q for q in b if not (q[2] == "rund" and q[3] < .75 and hash_(q) % 3)]; D["beet"] = b; D["beet_baum"] = STRtree([Point(q[0], q[1]) for q in b])
    # Haltestellen: Streifen neben der Fahrbahn, 12 m lang, vorn steht der Mast
    achsen = [LineString(k["xy"]) for k in K]; baum = STRtree(achsen); H = pickle.load(open(ZWISCHEN / "bus.pkl", "rb"))["halte"]; aus = []
    for h in H:
        q = np.array([h["x"], h["y"]]) + MM; P = Point(q)
        if zob.BEREICH.buffer(3).contains(P): continue
        wahl = [(achsen[i].distance(P) - K[i]["b"] / 2 + (0 if K[i]["rang"] else 3), i) for i in baum.query(P, predicate="dwithin", distance=16) if not K[i]["merkmal"] & 3 and not bahn[i].is_empty]
        if not wahl: continue
        ab, i = min(wahl); l = achsen[i]; s = l.project(P); a, e = (np.array(l.interpolate(np.clip(s + t, 0, l.length)).coords[0]) for t in (-.8, .8)); d = (e - a) / max(np.hypot(*(e - a)), 1e-6); c = np.array(l.interpolate(s).coords[0]); rechts = float((q - c) @ np.array([d[1], -d[0]])) > 0
        if not rechts: d = -d                                                   # Bus hält rechts: Fahrtrichtung so, dass die Haltestelle rechts liegt
        if K[i]["ein"] and not rechts: d = -d
        r = np.array([d[1], -d[0]]) * (1 if rechts or not K[i]["ein"] else -1); w = K[i]["b"] / 2 + 6
        form = shapely.polygons([c + d * 1.6, c + d * 1.6 + r * w, c - d * 11 + r * w, c - d * 11]); aus.append((form, dict(noppen=h["noppen"], hoch=h["hochbord"], c=c, d=d, r=r, i=i)))
    D["halt"] = aus; D["halt_baum"] = STRtree([f for f, _ in aus]); D["gel"] = np.load(ZWISCHEN / ("gelaende_roh.npy" if (ZWISCHEN / "gelaende_roh.npy").exists() else "gelaende.npy"), mmap_mode="r")
    print("Einbauten: %d Baumscheiben, %d Haltestellen" % (len(b), len(aus)), flush=True)


hash_ = lambda q: int(q[0] * 7.3 + q[1] * 13.7) * 2654435761 % 1000


def beete(B, fahr):
    """Kleine Beete um die Stämme"""
    aus = []; rand = fahr.buffer(.17) if not fahr.is_empty else fahr
    for k in D["beet_baum"].query(B):
        x, y, art, r, nr = D["beet"][k]; z = hash_((x, y)); p = Point(x, y)
        if art == "rund":
            w = np.arange(9) / 9 * 2 * math.pi + z; innen = shapely.polygons(np.c_[x + np.cos(w) * r * (1 + .08 * np.sin(w * 2 + z)), y + np.sin(w) * r]); aussen = None; mat = "rasen" if z % 10 < 5 else "mulch" if z % 10 < 8 else "gebuesch"
        else:
            i = achse(p); c, s = math.cos(i), math.sin(i); q = lambda r: shapely.polygons([(x + c * a - s * b, y + s * a + c * b) for a, b in ((-r, -r), (r, -r), (r, r), (-r, r))]); innen, aussen = q(r), q(r + .08); mat = "mulch" if z % 10 < 6 else "gebuesch" if z % 10 < 8 else "erde"
        if not rand.is_empty and rand.intersects(innen):
            innen = innen.difference(rand); aussen = aussen.difference(rand) if aussen is not None else None
            if innen.geom_type != "Polygon" or innen.area < .5: continue
        aus.append((innen, M[mat], "beet", dict(beet=1)))
        if aussen is not None: aus.append((aussen, M["bord"], "beetrand", dict(farbe=(150, 146, 138), beet=1)))
    return aus


def achse(p):
    """Richtung der nächsten Fahrbahn (Bogenmaß)"""
    i = D["achse_baum"].nearest(p); l = D["achsen"][i]; s = l.project(p); a, e = (np.array(l.interpolate(np.clip(s + t, 0, l.length)).coords[0]) for t in (-1, 1)); return math.atan2(*(e - a)[::-1])


def halte(B, fahr, sonst):
    """Wartefläche: hohes helles Bord, Leitstreifen und Platten; sonst: was hier nicht überbaut werden darf"""
    aus = []
    for k in D["halt_baum"].query(B):
        form, m = D["halt"][k]
        if fahr.is_empty: continue
        f = fahr.intersection(form.buffer(4)); ring = lambda a, b: form.intersection(f.buffer(b, join_style="mitre").difference(f.buffer(a, join_style="mitre") if a else f)).difference(sonst); l = LineString([m["c"] - m["d"] * 40, m["c"] + m["d"] * 40])
        if m["hoch"] or m["noppen"]: aus.append((ring(0, .18), M["bord"], "bord", dict(farbe=KANTE, halt=1)))
        if m["noppen"]:
            c = m["c"] - m["d"] * .9; feld = shapely.polygons([c - m["d"] * .45, c + m["d"] * .45, c + m["d"] * .45 + m["r"] * 20, c - m["d"] * .45 + m["r"] * 20]); aus.append((ring(.55, 2.35).intersection(feld), M["noppen"], "halt", dict(farbe=(222, 219, 210), achse=l, halt=1))); aus.append((ring(.55, .85), M["rippen"], "halt", dict(farbe=(222, 219, 210), achse=l, halt=1)))
        aus.append((ring(.15, 2.35 if m["noppen"] or m["hoch"] else 1.9), M["platten"] if m["noppen"] else M["pflaster"], "halt", dict(farbe=HELL if m["noppen"] else (166, 160, 152), achse=l, halt=1)))
    return aus


def boeschung(B, frei):
    """Steile Hänge sind bewachsen, nicht gepflastert. frei: Flächen, die trotzdem befestigt bleiben (Fahrbahn, Zufahrten, Mauern, Häuser)"""
    from flaechen import umrisse
    x0, y0, x1, y1 = (int(v) for v in B.bounds); r = 4; z = np.asarray(D["gel"][OBEN + RAND - y1 - r:OBEN + RAND - y0 + r, x0 - LINKS + RAND - r:x1 - LINKS + RAND + r]).astype(np.float32); g = cv2.GaussianBlur(z, (0, 0), 1.3); n = np.hypot((g[2:, 1:-1] - g[:-2, 1:-1]) / 2, (g[1:-1, 2:] - g[1:-1, :-2]) / 2)[r - 1:-(r - 1), r - 1:-(r - 1)]
    m = cv2.morphologyEx((n > STEIL).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)); f = umrisse(m > 0, x0, y1, 1.0, 14, .4)
    if f.is_empty: return f
    f = f.difference(frei).buffer(-.7).buffer(.7); return shapely.union_all([q for q in shapely.get_parts(f) if q.area > 9])
