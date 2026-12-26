"""Straßenmöbel für die ganze Stadt: Laternen, Verkehrszeichen, Straßennamen, Ampelmasten, Bänke, Eimer, Poller, Fahrradständer, Spielgeräte …

Eingemessene Dinge kommen aus OpenStreetMap. Was dort fehlt, wird nach den deutschen Regeln ergänzt: Laternen alle 30 bis 40 m, Schilder dort,
wo Vorfahrt, Tempo oder Einbahnstraße sie verlangen, Straßennamen an jeder Ecke. Nichts steht auf der Fahrbahn oder in einem Haus.

Ergebnis: web/daten/moebel.bin; gebaut werden die Dinge in web/js/moebelbau.js, hingestellt von web/js/moebel.js"""
import json, math, pickle, re, time
from collections import Counter, defaultdict
import numpy as np, shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from shapely import LineString, Point, Polygon, STRtree
from gebiet import *
from osm import alles, um
from packen import schreibe
import baumstelle as BS, verkehr as V, zob

MM = np.array(MITTE, float); F = BS.F
D = defaultdict(list)                                                        # Name → [(x, y, Winkel der Vorderseite, Variante, Zahl)]
ALTSTADT = Polygon([(-430, -80), (-440, 330), (-230, 430), (30, 410), (60, 250), (130, 215), (262, 40), (335, -70), (330, -330), (60, -460), (-150, -640), (-250, -420)])
BAHNHOF = Polygon([(180, -20), (380, 160), (430, 200), (500, 262), (560, 235), (550, 205), (470, 150), (230, -40)])
# Reihenfolge der Verkehrszeichen im Bildbogen (gezeichnet in web/js/zeichen.js)
ZEICHEN = ["205", "206", "306", "301", "274-20", "274-30", "274-40", "274-50", "274-60", "274-70", "274-80", "274-100", "274.1", "274.2", "282", "220", "267", "250", "260", "253", "237", "239", "240", "241", "242.1", "242.2", "325.1", "325.2", "350", "215", "222", "209",
           "283", "286", "314", "314r", "357", "101", "133", "136", "138", "1022-10", "1026-35", "1026-36", "1020-30", "276", "278", "331", "224", "102", "103", "131", "365", "274-10", "274-7"]
NR = {z: i for i, z in enumerate(ZEICHEN)}
GROSS = {z: g for l, g in ((("205", "101", "133", "136", "138", "102", "103", "131"), (.90, .79)), (("206",), (.90, .90)), (("306", "301"), (.60, .60)), (("220",), (.80, .30)), (("274.1", "274.2", "242.1", "242.2"), (.60, .84)), (("325.1", "325.2"), (.90, .60)), (("1022-10", "1026-35", "1026-36", "1020-30"), (.42, .23)), (("224",), (.42, .42))) for z in l for g in [g]}


def kl(x, y): return KL[np.clip(((OBEN - y) / F).astype(int), 0, KL.shape[0] - 1), np.clip(((x - LINKS) / F).astype(int), 0, KL.shape[1] - 1)]
def haus(x, y): return HAUS[np.clip((OBEN + RAND - y).astype(int), 0, HAUS.shape[0] - 1), np.clip((x - LINKS + RAND).astype(int), 0, HAUS.shape[1] - 1)] > 0


def rand(p, n, ab=.45, weit=15.0, start=.75):
    """Vom Punkt p in Richtung n bis hinter den Bordstein gehen: (Ort, gefunden, Klasse dort, Entfernung)"""
    p, n = np.atleast_2d(p).astype(float), np.atleast_2d(n).astype(float); t = np.arange(start, weit, .25); X = p[:, None] + n[:, None] * t[None, :, None]; k = kl(X[..., 0], X[..., 1]); frei = (k != BS.BAHN) & (k != 0); frei[:, :-2] &= frei[:, 1:-1] & frei[:, 2:]
    e = frei.argmax(1); q = np.arange(len(p)); d = t[e] + ab; o = p + n * d[:, None]; return o, frei.any(1) & ~haus(o[:, 0], o[:, 1]), k[q, np.minimum(e + 2, len(t) - 1)], d


def stelle(k, s, d=0):
    """Ort und Fahrtrichtung auf Fahrbahn k, s Meter ab Beginn der Fahrtrichtung d"""
    l = k["l"]; s = np.clip(s, 0, l[-1]); q = s if d == 0 else l[-1] - s; j = min(max(int(np.searchsorted(l, q, side="right")) - 1, 0), len(l) - 2); r = (k["xy"][j + 1] - k["xy"][j]) / max(l[j + 1] - l[j], 1e-6); return k["xy"][j] + r * (q - l[j]), r if d == 0 else -r


rechts = lambda r: np.array([r[1], -r[0]])
wi = lambda r: math.atan2(r[1], r[0])
zufall = lambda *a: (math.sin(sum(v * f for v, f in zip(a, (12.9898, 78.233, 37.719)))) * 43758.5453) % 1


def dazu(name, x, y, w=0., v=0, p=0): D[name].append((float(x), float(y), float(w), int(v), int(round(p))))


def schild(x, y, w, zeichen, mast=True, h=2.25):
    """Mast mit einem oder mehreren Zeichen übereinander, Vorderseite in Richtung w. zeichen: von unten nach oben"""
    z = h
    for q in zeichen: hoch = GROSS.get(q, (.60, .60))[1]; dazu("schild", x + math.cos(w) * .05, y + math.sin(w) * .05, w, NR[q], (z + hoch / 2) * 40); z += hoch + .04
    if mast: dazu("mast", x, y, w, 0, (z + .02) * 40)


# ------------------------------------------------------------------ Laternen
def lampen():
    e = [x for x in GES if x["type"] == "node" and x.get("tags", {}).get("highway") == "street_lamp"]; achsen = [LineString(k["xy"]) for k in K]; baum = STRtree(achsen); gut = np.array([k["rang"] >= 1 and not k["merkmal"] & 3 for k in K]); da = []
    wege = [w for w in WEGE if w["tags"].get("highway") in ("footway", "path", "cycleway", "pedestrian", "steps") and w["tags"].get("footway") not in ("sidewalk", "crossing")]; wl = [LineString(w["xy"]) for w in wege]; wb = STRtree(wl)
    alt, bhf = shapely.prepared.prep(shapely.transform(ALTSTADT, lambda c: c + MM)), shapely.prepared.prep(shapely.transform(BAHNHOF, lambda c: c + MM)); zb = zob.BEREICH.buffer(1)
    def art(p, rang, name=""):
        q = Point(p)
        if bhf.contains(q): return "lampe_stab"
        if alt.contains(q) and rang <= 3: return "lampe_alt"
        if rang >= 3: return "lampe_peitsche"
        if rang < 0: return "lampe_pilz" if zufall(int(p[0] / 180), int(p[1] / 180)) < .6 else "lampe_park"
        return "lampe_klein" if zufall(len(name), sum(map(ord, name or "x"))) < .62 else "lampe_pilz"
    for x in e:
        p = np.array(um.transform(x["lon"], x["lat"])); q = Point(p)
        if zb.contains(q): continue
        n = [i for i in baum.query(q, predicate="dwithin", distance=13) if gut[i]]
        if n: i = min(n, key=lambda i: achsen[i].distance(q)); c = np.array(achsen[i].interpolate(achsen[i].project(q)).coords[0]); rang, name = K[i]["rang"], K[i]["name"]
        else: j = wb.nearest(q); c = np.array(wl[j].interpolate(wl[j].project(q)).coords[0]); rang, name = -1, ""
        t = x["tags"].get("lamp_mount", ""); a = art(p, rang, name); a = "lampe_peitsche" if t.startswith("bent") and a not in ("lampe_stab", "lampe_alt") else a; ab = np.hypot(*(c - p)); w = wi(c - p) if ab > .3 else 0.
        if kl(p[:1], p[1:])[0] == BS.BAHN and ab > .3: o, ok, _, _ = rand(c, (p - c) / ab); p = o[0] if ok[0] else p
        dazu(a, *p, w, 0, 80 if rang >= 4 else 65 if rang == 3 else 48); da.append(p)
    n0 = len(da); kand = []
    lit = {}
    for w in WEGE:
        l = w["tags"].get("lit")
        if l and w["tags"].get("highway"): lit.update({q: l for q in zip(w["nodes"][:-1], w["nodes"][1:])}); lit.update({q: l for q in zip(w["nodes"][1:], w["nodes"][:-1])})
    for i, k in enumerate(K):                                               # Straßen
        if not gut[i] or k["rang"] >= 7 or k["l"][-1] < 14: continue
        l = lit.get((k["ids"][0], k["ids"][1])); m = k["xy"][len(k["xy"]) // 2]
        if l == "no" or l is None and DICHT[int(OBEN + RAND - m[1]), int(m[0] - LINKS + RAND)] < .045: continue
        ab = {6: 36, 5: 35, 4: 34, 3: 34, 2: 36, 1: 32}[k["rang"]]; L = k["l"][-1]; n = max(1, round(L / ab)); breit = k["b"] > 11.5; seite = 1 if zufall(sum(map(ord, k["name"] or "a")), 3) < .5 else -1
        fest = k["xy"][-1] - k["xy"][0]; seite *= 1 if fest[0] + fest[1] * .01 > 0 else -1             # dieselbe Straßenseite, egal wie herum das Stück gezeichnet ist
        for j in range(n):
            p, r = stelle(k, (j + .5) * L / n); s = seite * (1 if k["rang"] <= 2 or j % 2 else -1)
            for q in ((s, -s) if breit else (s,)): kand.append((p, rechts(r) * q, k["rang"], ab, k["name"]))
    P = np.array([q[0] for q in kand]); N = np.array([q[1] for q in kand]); o, ok, kk, _ = rand(P, N)
    o2, ok2, _, _ = rand(P, -N); m = ~ok & ok2; o[m], N[m] = o2[m], -N[m]; ok = ok | ok2; frei = Haeufung(da)
    for i in sorted(range(len(kand)), key=lambda i: -kand[i][2]):
        if not ok[i] or zb.contains(Point(o[i])) or frei.nah(o[i], kand[i][3] * .60) or kl(o[i][:1], o[i][1:])[0] in (BS.BAHN, BS.WASSER, 0): continue
        dazu(art(o[i], kand[i][2], kand[i][4]), *o[i], wi(-N[i]), 0, 80 if kand[i][2] >= 4 else 65 if kand[i][2] == 3 else 48); frei.dazu(o[i])
    for w, g in zip(wege, wl):                                              # beleuchtete Fußwege
        if w["tags"].get("lit") != "yes" or g.length < 12 or w["tags"].get("tunnel") or w["tags"].get("indoor") or w["tags"].get("covered") == "yes" or w["tags"].get("bridge"): continue
        n = max(1, round(g.length / 28)); s = 1 if zufall(w["id"] % 997, 5) < .5 else -1; b = V.zahl(w["tags"], "width", 2) or 2
        for j in range(n):
            t = (j + .5) * g.length / n; p, q = (np.array(g.interpolate(v).coords[0]) for v in (t, min(g.length, t + .4))); r = q - p; h = np.hypot(*r)
            if h < 1e-3: continue
            r /= h; x = p + rechts(r) * s * (b / 2 + .45)
            if zb.contains(Point(x)) or frei.nah(x, 17) or haus(x[:1], x[1:])[0] or kl(x[:1], x[1:])[0] in (BS.BAHN, BS.WASSER, 0): continue
            dazu(art(x, -1), *x, wi(p - x), 0, 42); frei.dazu(x)
    print("Laternen: %d aus der Karte, %d ergänzt" % (n0, len(frei.p) - n0), {k: len(v) for k, v in D.items() if k.startswith("lampe")}, flush=True)


class Haeufung:
    """Merkt sich Orte und sagt, ob in der Nähe schon etwas steht"""
    def __init__(self, p=(), z=20.0): self.z, self.g, self.p = z, defaultdict(list), []; [self.dazu(q) for q in p]
    def dazu(self, p): self.p.append(p); self.g[int(p[0] // self.z), int(p[1] // self.z)].append((float(p[0]), float(p[1])))
    def nah(self, p, r): n = int(r // self.z) + 1; a, b = int(p[0] // self.z), int(p[1] // self.z); return any((x - p[0]) ** 2 + (y - p[1]) ** 2 < r * r for i in range(a - n, a + n + 1) for j in range(b - n, b + n + 1) for x, y in self.g.get((i, j), ()))


# ------------------------------------------------------------------ Verkehrszeichen
def zeichen():
    an = defaultdict(list); regel = NETZ["regel"]
    for i, k in enumerate(K): an[k["von"]].append((i, 0)); an[k["nach"]].append((i, 1))
    frei = Haeufung(z=5.0); gesetzt = Counter()
    def setze(k, s, d, z, seite=1, wo=None, blick=None, ab=.5):
        """rechts neben die Fahrbahn stellen; Vorderseite dem Verkehr entgegen"""
        if not 0 < s < k["l"][-1]: return False
        p, r = stelle(k, s, d); o, ok, kk, _ = rand(p, rechts(r) * seite, ab)
        if not ok[0] or kk[0] == BS.WASSER or zob.BEREICH.contains(Point(o[0])): return False
        w = wi(-r) if blick is None else blick
        if frei.nah(o[0], 1.1): o[0] = o[0] + r * 1.4
        if frei.nah(o[0], 1.1): return False
        schild(*o[0], w, z); frei.dazu(o[0]); gesetzt[z[-1]] += 1; return True
    halb = lambda n, i: max([K[j]["b"] / 2 for j, _ in an[n] if j != i], default=3.0)
    ueblich = lambda k: k["rang"] >= 1 and not k["merkmal"] & (V.TUNNEL | V.ENG)
    doppelt = [LineString(k["xy"]) for k in K]; db = STRtree(doppelt)
    def getrennt(i):                                                          # zweite Fahrbahn derselben Straße in Gegenrichtung daneben?
        m = doppelt[i].interpolate(.5, normalized=True); r = stelle(K[i], K[i]["l"][-1] / 2)[1]
        return any(j != i and K[j]["ein"] and K[j]["name"] == K[i]["name"] and stelle(K[j], doppelt[j].project(m))[1] @ r < -.6 for j in db.query(m, predicate="dwithin", distance=26))
    for i, k in enumerate(K):
        if not ueblich(k) or k["rang"] >= 7: continue
        L = k["l"][-1]
        for d in ((0, 1) if k["rueck"] else (0,)):
            n, a = (k["nach"], k["von"]) if d == 0 else (k["von"], k["nach"]); R = regel[i][0 if d == 0 else 1]; kreuz = [q for q in an[n] if q[0] != i and K[q[0]]["rang"] >= 1]; h = halb(n, i)
            kreisel = any(K[j]["merkmal"] & V.KREISEL for j, _ in kreuz) and not k["merkmal"] & V.KREISEL
            if len(kreuz) >= 2 and not k["merkmal"] & V.KREISEL:
                if kreisel: setze(k, L - h - 1.2, d, ["205", "215"])
                elif R == V.HALT: setze(k, L - h - 1.0, d, ["206"])
                elif R == V.ACHTEN: setze(k, L - h - 1.0, d, ["205"])
                elif R == V.VORFAHRT and k["rang"] >= 3 and any(regel[j][0 if e else 1] in (V.HALT, V.ACHTEN) for j, e in kreuz) and L > 25: setze(k, L - h - 6.5, d, ["306"])
            # Anfang der Straße: Tempo, Einbahnstraße, Sackgasse
            her = [K[j] for j, _ in an[a] if j != i and K[j]["rang"] >= 1]; h2 = halb(a, i); s0 = h2 + 5.5
            if her and L > s0 + 3 and not k["merkmal"] & V.KREISEL:
                t = max(q["tempo"] for q in her); z = []
                if k["rang"] == 1 and not any(q["rang"] == 1 for q in her): z = ["325.1"]
                elif k["tempo"] == 30 and k["rang"] <= 2 and t >= 50: z = ["274.1"]
                elif k["rang"] >= 3 and len(her) >= 1 and all(q["tempo"] != k["tempo"] for q in her if q["rang"] >= 3) and f"274-{k['tempo']}" in NR and not (k["tempo"] == 50 and t < 50 and False): z = [f"274-{k['tempo']}"] if any(q["rang"] >= 3 for q in her) else []
                if z and setze(k, s0, d, z) and z[0] in ("274.1", "325.1") and k["rueck"]: setze(k, L - s0, 1 - d, [{"274.1": "274.2", "325.1": "325.2"}[z[0]]])
            if k["ein"] and k["rang"] <= 5 and not k["merkmal"] & V.KREISEL and L > 12 and len(an[k["von"]]) > 2 and any(K[j]["rueck"] for j, _ in an[k["von"]] if j != i) and not getrennt(i):
                p, r = stelle(k, h2 + 2.0); setze(k, h2 + 2.0, 0, ["220"], blick=wi(rechts(r) * -1), ab=.4); q = L - halb(k["nach"], i) - 1.5
                if len(an[k["nach"]]) > 2: p, r = stelle(k, q); setze(k, q, 0, ["267"], blick=wi(r)); setze(k, q, 0, ["267"], seite=-1, blick=wi(r))
    # Sackgassen: vom Ende her bis zur ersten Kreuzung zurücklaufen
    for n, l in an.items():
        if len(l) != 1: continue
        i, e = l[0]; weg = 0; ort = np.asarray(K[i]["xy"][-1 if e else 0])
        if min(ort[0] - LINKS, RECHTS - ort[0], ort[1] - UNTEN, OBEN - ort[1]) < 25: continue
        while True:
            weg += K[i]["l"][-1]; a = K[i]["von"] if e else K[i]["nach"]; w = [q for q in an[a] if q[0] != i]
            if len(w) != 1 or weg > 900: break
            i, e2 = w[0]; e = e2
        if weg > 45 and K[i]["rang"] in (1, 2) and len(an[a]) > 2 and weg < 900: setze(K[i], halb(a, i) + 7.5, 0 if e else 1, ["357"])
    # Zebrastreifen
    for q in NETZ["ueber"]:
        if q[0] != 2: continue
        k = K[int(q[1])]; s = q[2] / 100 if q[2] > k["l"][-1] + 1 or q[2] > 200 else float(q[2]); m = np.array([q[5], q[6]]) / 100 + MM; s = LineString(k["xy"]).project(Point(m))
        for d in (0, 1): setze(k, (s if d == 0 else k["l"][-1] - s) - 2.6, d, ["350"])
    # Wege und Fußgängerzonen mit eigenem Schild
    ab = Haeufung(z=20.0); n = 0
    for w in WEGE:
        t = w["tags"]; h = t.get("highway"); z = re.findall(r"\b(23[79]|24[01]|250|260|325\.1|242\.1)\b", t.get("traffic_sign", "")); z = z[:1] or (["242.1"] if h == "pedestrian" and t.get("area") != "yes" else [])
        if not z or h not in ("footway", "path", "cycleway", "pedestrian", "service", "track") or z[0] == "325.1": continue
        frei2 = ["1022-10"] if "1022-10" in t.get("traffic_sign", "") else []; b = V.zahl(t, "width", 0) or {"pedestrian": 5.0, "service": 3.6}.get(h, 2.2)
        for u in (0, -1):
            p, q = w["xy"][u], w["xy"][1 if u == 0 else -2]; r = q - p; r = r / max(np.hypot(*r), 1e-6)
            if ab.nah(p, 45) or kl(p[:1], p[1:])[0] == 0: continue
            o, ok, kk, d = rand(p, r, 1.0, 10, 0); p2 = o[0]; x = p2 + rechts(r) * (b / 2 + .35)
            if not ok[0] or haus(x[:1], x[1:])[0] or kl(x[:1], x[1:])[0] in (BS.BAHN, BS.WASSER, 0) or frei.nah(x, 1.0): continue
            schild(*x, wi(-r), [*frei2, *z]); frei.dazu(x); ab.dazu(p); n += 1; gesetzt[z[0]] += 1
    print("Verkehrszeichen:", dict(gesetzt.most_common(30)), flush=True)
    return frei, an


def namen(frei, an):
    """Blaue Straßennamen an den Ecken"""
    nr = {}; aus = []; grenze = 0
    for n, l in an.items():
        q = [(K[i], e) for i, e in l if K[i]["name"] and K[i]["rang"] >= 1 and not K[i]["merkmal"] & (V.TUNNEL | V.KREISEL)]
        if len(l) < 3 or len({k["name"] for k, _ in q}) < 2: continue
        ort = np.asarray(l and K[l[0][0]]["xy"][-1 if l[0][1] else 0]); arme = []
        for i, e in l:
            k = K[i]; p, r = stelle(k, min(9, k["l"][-1] * .6), 1 if e else 0); arme.append((wi(p - ort), k, r))
        arme.sort(key=lambda a: a[0]); ecken = []
        for a, b in zip(arme, arme[1:] + arme[:1]):
            w = (b[0] - a[0]) % (2 * math.pi)
            if a[1]["name"] and b[1]["name"] and a[1]["name"] != b[1]["name"] and .5 < w < 2.9 and min(a[1]["rang"], b[1]["rang"]) >= 1: ecken.append((abs(w - 1.57), a, b, a[0] + w / 2))
        ecken.sort(key=lambda q: q[0]); zahl = 0
        for _, a, b, m in ecken:
            if zahl >= (2 if max(a[1]["rang"], b[1]["rang"]) >= 4 else 1): break
            o, ok, kk, d = rand(ort, (math.cos(m), math.sin(m)), .7, 26); x = o[0]
            if not ok[0] or zob.BEREICH.contains(Point(x)) or kk[0] == BS.WASSER: continue
            if frei.nah(x, 1.2): x = x + np.array([math.cos(m), math.sin(m)]) * 1.3
            if frei.nah(x, 1.0) or haus(x[:1], x[1:])[0]: continue
            schon = [q for q in aus if (q[0] - x[0]) ** 2 + (q[1] - x[1]) ** 2 < 28 ** 2 and q[3] in (a[1]["name"], b[1]["name"])]
            if len(schon) >= 2: continue
            for j, (w, k, r) in enumerate((a, b)): aus.append((x[0], x[1], wi(rechts(r) if rechts(r) @ (ort - x) > 0 else -rechts(r)), k["name"], 2.62 + j * .24))
            dazu("mast", *x, 0, 0, 3.02 * 40); frei.dazu(x); zahl += 1
    for q in aus: nr.setdefault(q[3], len(nr))
    print("Straßennamen: %d Tafeln, %d Namen" % (len(aus), len(nr)), flush=True); return aus, list(nr)


# ------------------------------------------------------------------ Ampeln
def ampeln(frei):
    """Masten für Autos (mit Ausleger bei großen Straßen) und für Fußgänger"""
    A, FU = [], []
    for a, z in enumerate(NETZ["ampeln"]):
        k = K[int(z[1])]; d = int(z[2]); spuren = max(1, k["vor"] if d == 0 else k["rueck"]); s = min(float(z[3]) + .6, k["l"][-1] - .1); p, r = stelle(k, s, d); o, ok, _, ab = rand(p, rechts(r), .55)
        if not ok[0]: o, ok, _, ab = rand(p, rechts(r), .3, 20)
        if not ok[0]: continue
        x = o[0]
        while frei.nah(x, .8): x = x + r * .5
        frei.dazu(x); mitte = k["b"] / 4 if k["rueck"] else 0; arm = ab[0] - (mitte if spuren == 1 and k["rueck"] else k["b"] / 2 - (spuren * 3.1) / 2 if k["rueck"] else 0) if spuren >= 2 or k["rang"] >= 5 else 0; A.append((*x, wi(-r), min(max(arm, 0), 7.5), a, spuren))
    for u, z in enumerate(NETZ["ueber"]):
        if z[0] != 3: continue
        k = K[int(z[1])]; m = np.array([z[5], z[6]]) / 100 + MM; g = LineString(k["xy"]); p, r = stelle(k, g.project(Point(m)))
        for q in (1, -1):
            n = rechts(r) * q; o, ok, _, ab = rand(p, n, .45); x = o[0] + r * 1.7
            if not ok[0]: continue
            if frei.nah(x, .7): x = o[0] - r * 1.7
            if frei.nah(x, .7): continue
            frei.dazu(x); FU.append((*x, wi(-n), 0, u, 0))
    print("Ampelmasten: %d für Autos, davon %d mit Ausleger, %d für Fußgänger" % (len(A), sum(a[3] > 0 for a in A), len(FU)), flush=True); return A, FU


# ------------------------------------------------------------------ alles andere aus OpenStreetMap
def dinge(frei):
    achsen = [LineString(w["xy"]) for w in WEGE if w["tags"].get("highway")]; baum = STRtree(achsen); alt = shapely.transform(ALTSTADT, lambda c: c + MM); shapely.prepare(alt); fahr = [LineString(k["xy"]) for k in K]; fb = STRtree(fahr)
    def ort(x):
        if x["type"] == "node": return np.array(um.transform(x["lon"], x["lat"])), None
        g = x.get("geometry") or []
        if len(g) < 2: return None, None
        c = np.c_[um.transform([p["lon"] for p in g], [p["lat"] for p in g])]; return c.mean(0) if len(c) < 4 else np.array(shapely.centroid(shapely.MultiPoint(c)).coords[0]), c
    def zur(p, bm, l): i = bm.nearest(Point(p)); c = np.array(l[i].interpolate(l[i].project(Point(p))).coords[0]); return c - p, l[i]
    def laengs(p, bm, l): i = bm.nearest(Point(p)); s = l[i].project(Point(p)); a, b = (np.array(l[i].interpolate(np.clip(s + t, 0, l[i].length)).coords[0]) for t in (-.6, .6)); return wi(b - a)
    def blick(t, p): return math.radians(90 - float(t["direction"])) if re.fullmatch(r"\d+(\.\d+)?", t.get("direction", "")) else wi(zur(p, baum, achsen)[0])
    def weg_von_fahrbahn(p):
        if kl(p[:1], p[1:])[0] != BS.BAHN: return p
        d, l = zur(p, fb, fahr); c = p + d; r = -d if np.hypot(*d) > .3 else np.array([math.cos(1), math.sin(1)]); o, ok, _, _ = rand(c, r / np.hypot(*r), .4); return o[0] if ok[0] else None
    for x in GES:
        t = x.get("tags") or {}
        if not t or x["type"] == "relation" or t.get("indoor") == "yes" or t.get("level", "0") not in ("0", "", "0;1", "-1") or t.get("location") == "underground": continue
        am, ba, mm, le, pl, hi, to, na, hw, ad, em, po = (t.get(k, "") for k in ("amenity", "barrier", "man_made", "leisure", "playground", "historic", "tourism", "natural", "highway", "advertising", "emergency", "power"))
        if not (am or ba or mm or le or pl or hi or to or ad or po or t.get("traffic_sign")): continue
        p, form = ort(x)
        if p is None or not (LINKS + 3 < p[0] < RECHTS - 3 and UNTEN + 3 < p[1] < OBEN - 3): continue
        if x["type"] == "way" and form is not None and am not in ("bench", "bicycle_parking") and not pl and hi not in ("memorial", "wayside_shrine", "wayside_cross") and ba != "block": continue
        if zob.BEREICH.contains(Point(p)): continue
        z = zufall(*(p - MM)); innen = haus(p[:1], p[1:])[0]
        if am == "bench":
            if innen: continue
            p = weg_von_fahrbahn(p)
            if p is None: continue
            if form is not None and len(form) == 2: d = form[1] - form[0]; w = wi(rechts(d) if rechts(d) @ zur(p, baum, achsen)[0] > 0 else -rechts(d))
            else: w = blick(t, p)
            art = 2 if t.get("material") in ("stone", "concrete") else 1 if t.get("material") == "metal" else 0; dazu("bank", *p, w, art * 2 + (t.get("backrest") == "no"), 0); frei.dazu(p)
            if z < .3: q = p + np.array([-math.sin(w), math.cos(w)]) * 1.55; dazu("eimer", *q, w, 0)
        elif am == "waste_basket": p = weg_von_fahrbahn(p); (p is not None and not innen) and dazu("eimer", *p, blick(t, p), 0 if not alt.contains(Point(p)) else 1)
        elif ba == "bollard" or ba == "block" and x["type"] == "node": dazu("poller" if ba == "bollard" else "block", *p, laengs(p, baum, achsen), 1 if alt.contains(Point(p)) else 0 if t.get("bollard") in ("removable", "foldable") else 2)
        elif ba == "lift_gate": dazu("schranke", *p, laengs(p, baum, achsen), 0, 0)
        elif ba == "cycle_barrier": dazu("umlauf", *p, laengs(p, baum, achsen))
        elif am == "bicycle_parking" and t.get("bicycle_parking") not in ("building", "shed", "lockers"):
            if innen: continue
            p = weg_von_fahrbahn(p)
            if p is None: continue
            c = int(V.zahl(t, "capacity", 6) or 6); n = max(1, min(24, math.ceil(c / 2))); w = laengs(p, baum, achsen)
            if form is not None and len(form) > 3: r = np.array(shapely.minimum_rotated_rectangle(Polygon(form)).exterior.coords); a, b = r[1] - r[0], r[2] - r[1]; w = wi(a if np.hypot(*a) > np.hypot(*b) else b); n = max(1, min(30, int(max(np.hypot(*a), np.hypot(*b)) / .95)))
            d = np.array([math.cos(w), math.sin(w)])
            for j in range(n):
                q = p + d * (j - (n - 1) / 2) * .95
                if haus(q[:1], q[1:])[0] or kl(q[:1], q[1:])[0] == BS.BAHN: continue
                dazu("buegel", *q, w)
                for s in (1, -1):
                    if zufall(q[0], q[1], s) < .42: dazu("fahrrad", *(q + d * s * .17), w + math.pi / 2 + (math.pi if zufall(q[1], q[0], s) < .5 else 0), int(zufall(q[0] * 3, s) * 8))
        elif mm == "street_cabinet": dazu("kasten", *p, wi(zur(p, fb, fahr)[0]), int(z * 3), 0)
        elif mm == "flagpole": dazu("fahne", *p, 0, int(z * 4), 0)
        elif mm == "planter": dazu("kuebel", *p, 0, int(z * 2))
        elif mm == "water_tap" or am == "drinking_water": dazu("trinkbrunnen", *p, blick(t, p))
        elif am == "post_box": dazu("briefkasten", *p, wi(zur(p, baum, achsen)[0]))
        elif am == "parcel_locker" or am == "vending_machine" and t.get("vending") in ("parcel_pickup", "parcel_pickup;parcel_mail_in"): innen or dazu("paketkasten", *p, wi(zur(p, baum, achsen)[0]))
        elif am == "vending_machine":
            a = {"parking_tickets": "parkautomat", "cigarettes": "zigaretten", "excrement_bags": "hundebeutel"}.get(t.get("vending"))
            if a and not innen: dazu(a, *p, wi(zur(p, baum, achsen)[0]))
        elif am == "charging_station" or mm == "charge_point": innen or dazu("ladesaeule", *p, wi(zur(p, baum, achsen)[0]))
        elif am == "recycling" and t.get("recycling_type") != "centre":
            if innen: continue
            w = wi(zur(p, baum, achsen)[0]); d = np.array([-math.sin(w), math.cos(w)]); l = (["glas0", "glas1", "glas2"] if t.get("recycling:glass_bottles") == "yes" or t.get("recycling:glass") == "yes" else []) + (["kleider"] if t.get("recycling:clothes") == "yes" else []) or ["glas0"]
            for j, a in enumerate(l): q = p + d * (j - (len(l) - 1) / 2) * 1.75; dazu("kleider" if a == "kleider" else "glas", *q, w, int(a[-1]) if a != "kleider" else 0)
        elif ad == "column": dazu("litfass", *p, z * 6.28, int(z * 3))
        elif ad in ("billboard", "poster_box", "board", "totem"): innen or dazu("plakat" if ad == "billboard" else "vitrine", *p, blick(t, p), int(z * 4))
        elif le == "picnic_table": dazu("tisch", *p, z * 6.28)
        elif to == "information" and t.get("information") in ("board", "map"): innen or dazu("infotafel", *p, blick(t, p), int(z * 3))
        elif to == "information" and t.get("information") == "guidepost": dazu("radweiser", *p, laengs(p, baum, achsen), int(z * 4))
        elif pl or le == "playground" and False:
            a = {"swing": "schaukel", "slide": "rutsche", "springy": "wipptier", "seesaw": "wippe", "structure": "kletterturm", "sandpit": "sandkasten", "balancebeam": "balken", "climbingframe": "klettergeruest", "basketswing": "nestschaukel", "playhouse": "spielhaus", "roundabout": "karussell", "climbingnet": "klettergeruest", "horizontal_bar": "reck", "zipwire": None, "trampoline": None}.get(pl)
            if a: dazu(a, *p, z * 6.28 if form is None or len(form) < 3 else wi(form[1] - form[0]), int(z * 4))
        elif hi in ("wayside_cross", "wayside_shrine", "memorial", "monument") or to == "artwork":
            if innen or t.get("memorial") in ("plaque", "stolperstein", "stolpersteine", "blue_plaque") or t.get("artwork_type") in ("mural", "graffiti", "relief", "mosaic", "painting"): continue
            a = "wegkreuz" if hi == "wayside_cross" else "bildstock" if hi == "wayside_shrine" else "standbild" if t.get("artwork_type") in ("statue", "bust") or t.get("memorial") in ("statue", "bust") else "stele"; dazu(a, *p, blick(t, p), int(z * 3))
        elif am == "fountain" and form is None: dazu("brunnen", *p, z * 6.28, int(z * 2))
        elif am == "clock": innen or dazu("uhr", *p, blick(t, p))
        elif am == "telephone": innen or dazu("telefon", *p, blick(t, p))
        elif am == "hunting_stand": dazu("hochsitz", *p, z * 6.28)
        elif po in ("pole", "tower"): dazu("strommast" if po == "tower" else "holzmast", *p, 0, 1 if t.get("design") == "donau" else 0)
        elif mm == "utility_pole": dazu("holzmast", *p, 0)


def anlagen():
    """Haltestellen: Schild, Wartehaus und Eimer; zwischen/bus.pkl kommt aus buslinien.py"""
    B = pickle.load(open(ZWISCHEN / "bus.pkl", "rb")); H = B["halte"]; achsen = [LineString(k["xy"]) for k in K]; baum = STRtree(achsen); dach = []
    for x in GES:
        t = x.get("tags", {})
        if t.get("amenity") == "shelter" and t.get("shelter_type") == "public_transport" and x["type"] == "way" and len(x.get("geometry") or ()) > 3:
            g = Polygon(np.c_[um.transform([p["lon"] for p in x["geometry"]], [p["lat"] for p in x["geometry"]])]); r = np.array(shapely.minimum_rotated_rectangle(g).exterior.coords); a, b = r[1] - r[0], r[2] - r[1]; l, br = np.hypot(*a), np.hypot(*b); dach.append((np.array(g.centroid.coords[0]), wi(a if l > br else b), max(l, br), min(l, br)))
    dk = cKDTree(np.array([d[0] for d in dach])); vergeben = set(); aus = []
    for i, h in enumerate(H):
        p = np.array([h["x"], h["y"]]) + MM; P = Point(p); e = dict(i=i, name=h["name"], steig=h["steig"], zob=bool(zob.BEREICH.buffer(3).contains(P)))
        wahl = [(achsen[j].distance(P) - K[j]["b"] / 2 + (0 if K[j]["rang"] or K[j]["merkmal"] & V.BUS else 3), j) for j in baum.query(P, predicate="dwithin", distance=20) if not K[j]["merkmal"] & 3]
        if wahl and not e["zob"]:
            j = min(wahl)[1]; k = K[j]; s = achsen[j].project(P); c, r = stelle(k, s); q = 1 if (p - c) @ rechts(r) > 0 else -1; d = 0 if q > 0 or k["ein"] else 1; r = r if d == 0 else -r; n = rechts(r) * (q if k["ein"] else 1); o, ok, _, ab = rand(c, n, .55)
            if ok[0]:
                x = o[0]; e.update(x=x[0], y=x[1], w=wi(-r), kante=j, r=d, s=round(float(s if d == 0 else k["l"][-1] - s), 1)); hinten = c - r * 6; q2, ok2, _, _ = rand(hinten, n, 2.1)
                if h["dach"]:
                    nah = [m for m in dk.query_ball_point(p, 24) if m not in vergeben]; nah = [m for m in nah if (dach[m][0] - c) @ n > 0]
                    if nah: m = min(nah, key=lambda m: np.hypot(*(dach[m][0] - p))); vergeben.add(m); m = dach[m]; g = m[1]; vorn = np.array([-math.sin(g), math.cos(g)]); vorn = vorn if vorn @ -n > 0 else -vorn; pos = m[0]; e["haus"] = [pos[0], pos[1], wi(vorn), round(min(m[2], 9), 1), round(float(np.clip(m[3], 1.2, 2.2)), 1)]
                    elif ok2[0] and not haus(q2[0][:1], q2[0][1:])[0]: e["haus"] = [q2[0][0], q2[0][1], wi(-n), 4.0, 1.5]
                    if "haus" in e:
                        hp = np.array(e["haus"][:2]); w = e["haus"][2]; v = np.array([math.cos(w), math.sin(w)]); kante = [t for t in np.arange(0, 3, .25) if kl(*[(hp + v * (e["haus"][4] / 2 + t))[u:u + 1] for u in (0, 1)])[0] == BS.BAHN]
                        if kante and kante[0] < .5: hp = hp - v * (.5 - kante[0]); e["haus"][:2] = hp.tolist()                     # Dach darf nicht über die Fahrbahn ragen
                if h["eimer"]: g = x - r * 2.2; dazu("eimer", *g, wi(-n), 0)
                if h["bank"] and "haus" not in e: g = x - r * 4.5 + n * .9; haus(g[:1], g[1:])[0] or dazu("bank", *g, wi(-n), 0)
        if "x" not in e: e.update(x=float(p[0]), y=float(p[1]), w=0.)
        aus.append(e)
    print("Haltestellen: %d mit Schild, %d mit Wartehaus (%d nach Grundriss)" % (sum("kante" in e for e in aus), sum("haus" in e for e in aus), len(vergeben)), flush=True); return aus, B


if __name__ == "__main__":
    t0 = time.time(); neu = max(p.stat().st_mtime for p in (ZWISCHEN / "flaechen").glob("*.pkl"))
    if not BS.RASTER.exists() or BS.RASTER.stat().st_mtime < neu:
        from multiprocessing import get_context
        np.lib.format.open_memmap(BS.RASTER, "w+", np.uint8, (int(HOCH / F), int(BREIT / F))).flush()
        with get_context("fork").Pool(4) as p: list(p.imap_unordered(BS.zeichnen, [(i, j) for i in range(BS.NX) for j in range(BS.NY)], 4))
    KL = np.load(BS.RASTER, mmap_mode="r"); HAUS = np.load(ZWISCHEN / "hausmaske.npy", mmap_mode="r"); DICHT = nd.uniform_filter((np.asarray(HAUS) > 0).astype(np.float32), 90)
    NETZ = pickle.load(open(ZWISCHEN / "netz.pkl", "rb")); K = NETZ["kanten"]; WEGE = alles()[0]; GES = json.load(open(ROH / "osm" / "gesamt.json"))["elements"]; print("geladen %.0f s" % (time.time() - t0), flush=True)
    for k in K: k["xy"] = np.asarray(k["xy"], float); k["l"] = V.laenge(k["xy"])
    lampen(); fr, an = zeichen(); st, sn = namen(fr, an); A, FU = ampeln(fr); dinge(fr); H, BUS_ = anlagen()
    typen, felder = [], defaultdict(list)
    for name in sorted(D):
        l = np.array(D[name], float); l = l[(l[:, 0] > LINKS + 1) & (l[:, 0] < RECHTS - 1) & (l[:, 1] > UNTEN + 1) & (l[:, 1] < OBEN - 1)]; o = np.lexsort((l[:, 0] // 50, l[:, 1] // 50)); l = l[o]; typen.append([name, len(l)])
        for f, w in dict(x=np.round((l[:, 0] - LINKS) * 10), y=np.round((l[:, 1] - UNTEN) * 10), w=np.round(l[:, 2] / (2 * math.pi) * 256) % 256, v=l[:, 3], p=np.clip(l[:, 4], 0, 255)).items(): felder[f].append(w)
    felder = {f: np.concatenate(v).astype(np.uint16 if f in "xy" else np.uint8) for f, v in felder.items()}; idx = {n: i for i, n in enumerate(sn)}; ein = lambda l, i, m, t: np.round(np.array([q[i] for q in l], float) * m).astype(t)
    schreibe(WEB / "moebel.bin", dict(**felder, sx=np.round((np.array([q[0] for q in st]) - LINKS) * 10).astype(np.uint16), sy=np.round((np.array([q[1] for q in st]) - UNTEN) * 10).astype(np.uint16), sw=(np.round(np.array([q[2] for q in st]) / (2 * math.pi) * 256) % 256).astype(np.uint8), sn=np.array([idx[q[3]] for q in st], np.uint16), sh=ein(st, 4, 40, np.uint8),
        ax=np.round((np.array([q[0] for q in A + FU]) - LINKS) * 10).astype(np.uint16), ay=np.round((np.array([q[1] for q in A + FU]) - UNTEN) * 10).astype(np.uint16), aw=(np.round(np.array([q[2] for q in A + FU]) / (2 * math.pi) * 256) % 256).astype(np.uint8), aa=ein(A + FU, 3, 20, np.uint8), an=ein(A + FU, 4, 1, np.uint16)), typen=typen, namen=sn, autos=len(A), zeichen=ZEICHEN, links=LINKS - MITTE[0], unten=UNTEN - MITTE[1])
    pickle.dump((H, BUS_, dict(D)), open(ZWISCHEN / "moebel.pkl", "wb")); print(dict((n, z) for n, z in typen), "| %.0f s" % (time.time() - t0))
