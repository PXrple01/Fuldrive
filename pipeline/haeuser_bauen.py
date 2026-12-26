"""Macht aus den amtlichen Häusern eine kompakte 3D-Datei für den Browser (web/daten/haeuser.bin).

Jede zusammenhängende Wand wird zu einer "Fassade" mit eigenen Angaben: Breite, Höhe von Traufe und
Giebel, Farbe, Anzahl der Fenster. Die Fenster selbst zeichnet später die Grafikkarte, deshalb sind
sie in jeder Entfernung scharf und brauchen keinen Speicherplatz."""
import json, pickle, zlib
from collections import defaultdict
from multiprocessing import get_context
import cv2
import mapbox_earcut as earcut
import numpy as np
from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree
import tuerme, dachaufbau
from gebiet import ZWISCHEN, WEB, ROH, MITTE, LINKS, UNTEN, OBEN, BREIT, HOCH, RAND, BLOCK
from bodenbild import entwickeln
from licht import schattenhoehe, uebersicht
from packen import schreibe

MASS = 64                      # 1 Einheit = 1/64 m
Z0 = 350                       # Bezugshöhe über dem Meer
RASTER = 0.5                   # Auflösung der Dachhöhen-Karte
PLATT, WOHNEN, MODERN, BUERO, KIRCHE, HALLE, GARAGE, ALTBAU = range(8)
SAUM, DACH = 14, 15

ALT_MITTE, ALT_RADIUS = (547880, 5600200), 520      # grob die barocke Altstadt

FARBEN = {
    ALTBAU: ["e9dcc0", "e4cd9c", "d9b878", "efe8d9", "dac6a8", "e2b99d", "cdd0c0", "dcd7cd", "e6cbb2", "cda883", "f1ece0", "e8d8a8", "d3a98c", "c8ccc6"],
    WOHNEN: ["f0eee8", "ece4d3", "e8dcc0", "e3e2dd", "d9d6cf", "eadfc9", "dfcfae", "e9d3bd", "f3f1ec", "d2cdc2", "c9bda6", "e6e0d4", "d7dad6"],
    MODERN: ["f2f2ef", "e2e2df", "d5d6d4", "eceae4", "cfd2d3", "e5ddd0", "c2c6c8", "f4f3f0", "d9cdbb"],
    BUERO: ["d9dad8", "c9cccd", "e4e3de", "b9bec1", "d8d1c4", "cfc7b8", "eae9e5"],
    HALLE: ["cdd1d3", "bcc3c8", "dfe2e2", "a9b3ba", "d9d6cc", "c4c8c4", "e6e6e2"],
    GARAGE: ["d6d3cb", "c8c4ba", "e2dfd7", "b7a78f", "a99478", "cfcfca"],
    KIRCHE: ["d9c6a0", "d2bb93", "e6dcc6", "cfae8b"],
    PLATT: ["cfcac0", "bfbab0", "d8d4ca"],
}
GEWAENDE = ["a4614a", "93563f", "b07a5c", "b8ad9b", "f1eee6", "8d8a83"]     # Fensterrahmen aus Sandstein, Putz, Grau
LAEDEN = ["4d6350", "6b4a34", "7d8488", "8a3f35", "3f5566"]
WAHRZEICHEN = {                # bekannte Gebäude: Wandfarbe und Farbe der Fensterrahmen, von Fotos abgelesen
    "Dom und": ("d2b08a", "b8946f"), "Stadtpfarrkirche": ("eeeae0", "b8705c"), "Stadtschloss": ("e6ca90", "a3866a"), "Michaelskirche": ("bba88e", "94826a"), "(1:Bahnhof)": ("e6cb86", "a88f66"),
}


BLENDE = 0.5                     # Höhe der Dachkante bei Überdachungen in Metern
UEBERDACHUNG = "51009_1610"      # Dach ohne Wände: Tankstelle, Carport, Bushaltestelle
RINNE = ["e9e6df", "8a8f92", "6b5a4a", "f2f0ea", "74695c", "9aa0a3"]                 # Dachrinnen und Dachkästen


def rgb(s):
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def newell(r):
    q = np.roll(r, -1, 0)
    return np.array([((r[:, 1] - q[:, 1]) * (r[:, 2] + q[:, 2])).sum(), ((r[:, 2] - q[:, 2]) * (r[:, 0] + q[:, 0])).sum(),
                     ((r[:, 0] - q[:, 0]) * (r[:, 1] + q[:, 1])).sum()]) / 2


class Karte:
    """Rasterkarte mit Zugriff über UTM-Koordinaten"""
    def __init__(self, a, meter):
        self.a, self.m = a, meter

    def __call__(self, x, y):
        i = np.clip(((OBEN + RAND - y) / self.m).astype(int), 0, self.a.shape[0] - 1)
        j = np.clip(((x - LINKS + RAND) / self.m).astype(int), 0, self.a.shape[1] - 1)
        return self.a[i, j]


def dachkarte(haeuser):
    """Höhe der Dächer als Raster: damit finden wir heraus, wo Häuser aneinanderstoßen"""
    a = np.zeros((int((HOCH + 2 * RAND) / RASTER), int((BREIT + 2 * RAND) / RASTER)), np.float32)
    for h in haeuser:
        for art, r, loecher in h["flaechen"]:
            if art != "dach":
                continue
            p = np.c_[(r[:, 0] - LINKS + RAND) / RASTER, (OBEN + RAND - r[:, 1]) / RASTER]
            x0, y0 = np.floor(p.min(0)).astype(int)
            x1, y1 = np.ceil(p.max(0)).astype(int) + 1
            if x0 < 0 or y0 < 0 or x1 >= a.shape[1] or y1 >= a.shape[0]:
                continue
            maske = np.zeros((y1 - y0, x1 - x0), np.uint8)
            cv2.fillPoly(maske, [np.round((p - (x0, y0) - 0.5) * 16).astype(np.int32)], 1, shift=4)
            m = r.mean(0)
            N = newell(r)
            if abs(N[2]) < 1e-3:
                continue
            yy, xx = np.nonzero(maske)
            wx, wy = LINKS - RAND + (xx + x0 + 0.5) * RASTER, OBEN + RAND - (yy + y0 + 0.5) * RASTER
            z = np.minimum(m[2] - (N[0] * (wx - m[0]) + N[1] * (wy - m[1])) / N[2], r[:, 2].max())
            ziel = a[y0:y1, x0:x1]
            ziel[yy, xx] = np.maximum(ziel[yy, xx], z)
    return Karte(a, RASTER)


def gruppiere(waende):
    """Fasst Wandstücke zusammen, die in einer Ebene liegen und sich berühren"""
    n = len(waende)
    N = np.array([newell(w) for w in waende])
    gross = np.linalg.norm(N, axis=1)
    gut = gross > 0.02
    N = N / np.maximum(gross, 1e-9)[:, None]
    eltern = list(range(n))

    def wurzel(i):
        while eltern[i] != i:
            eltern[i] = eltern[eltern[i]]
            i = eltern[i]
        return i

    mitte = np.array([w.mean(0) for w in waende])
    for i in range(n):
        if not gut[i]:
            continue
        r = np.array([-N[i, 1], N[i, 0]])
        ui = waende[i][:, :2] @ r
        for j in range(i + 1, n):
            if gut[j] and N[i] @ N[j] > 0.9988 and abs((mitte[j] - mitte[i])[:2] @ N[i, :2]) < 0.15:
                uj = waende[j][:, :2] @ r
                if uj.min() < ui.max() + 0.1 and ui.min() < uj.max() + 0.1:
                    eltern[wurzel(i)] = wurzel(j)
    g = defaultdict(list)
    for i in range(n):
        if gut[i]:
            g[wurzel(i)].append(i)
    for idx in g.values():
        m = (N[idx] * gross[idx, None]).sum(0)
        m[2] = 0
        yield idx, m / np.linalg.norm(m)


def oberkante(polys, r, us):
    """Höhe der Wandoberkante an den Stellen us (entlang der Wand gemessen)"""
    z = np.full(len(us), -1e9)
    for p in polys:
        u = p[:, :2] @ r
        q, v = np.roll(p[:, 2], -1), np.roll(u, -1)
        for a, b, za, zb in zip(u, v, p[:, 2], q):
            if abs(b - a) < 1e-6:
                continue
            t = (us - a) / (b - a)
            m = (t >= -1e-6) & (t <= 1 + 1e-6)
            z[m] = np.maximum(z[m], (za + t * (zb - za))[m])
    return z


def ueberstand(ring, N):
    """Zieht das Dach an freien Kanten ein Stück über die Wand hinaus, wie bei echten Häusern.

    Zurück kommen der neue Umriss und die Traufkanten (für Dachrinne und Unterseite)."""
    n = len(ring)
    if N[2] > 0.990 or N[2] < 0.35 or n < 3:
        return ring, []
    if newell(ring)[2] < 0:
        ring = ring[::-1]
    e = np.roll(ring, -1, 0)[:, :2] - ring[:, :2]
    L = np.hypot(e[:, 0], e[:, 1])
    if L.min() < 1e-3:
        return ring, []
    aus = np.c_[e[:, 1], -e[:, 0]] / L[:, None]
    m = (ring + np.roll(ring, -1, 0)) / 2
    p = m[:, :2] + aus * 0.9
    frei = (dach(p[:, 0], p[:, 1]) < m[:, 2] - 0.8) & (L > 0.35)
    berg = -N[:2] / np.hypot(*N[:2])
    s = aus @ berg
    d = np.where(frei, np.where(s < -0.6, 0.42, np.where(s < 0.6, 0.2, 0.12)), 0.0)
    if not d.any():
        return ring, []
    neu, start, ende = [], [None] * n, [None] * n
    for i in range(n):
        a, b = aus[i - 1], aus[i]
        da, db = d[i - 1], d[i]
        det = a[0] * b[1] - a[1] * b[0]
        if abs(det) > 0.2:
            v = np.array([da * b[1] - db * a[1], a[0] * db - b[0] * da]) / det
            g = np.hypot(*v)
            punkte = [v if g < 1.1 else v / g * 1.1]
        elif abs(da - db) > 0.05:
            punkte = [a * da, b * db]
        else:
            punkte = [b * db]
        punkte = [np.array([ring[i, 0] + v[0], ring[i, 1] + v[1], ring[i, 2] - (N[0] * v[0] + N[1] * v[1]) / N[2]]) for v in punkte]
        ende[i - 1], start[i] = punkte[0], punkte[-1]
        neu += punkte
    neu = np.array(neu)
    alt_f, neu_f = newell(ring)[2], newell(neu)[2]
    if neu_f < alt_f * 0.98:
        return ring, []
    traufen = [(ring[i], ring[(i + 1) % n], start[i], ende[i]) for i in range(n) if d[i] > 0.3 and L[i] > 0.8]
    return neu, traufen


SONNE = np.array([np.sin(np.radians(125.25)) * np.cos(np.radians(42)), np.cos(np.radians(125.25)) * np.cos(np.radians(42)), np.sin(np.radians(42))])
# Dachbeläge, Nummern wie in web/js/haeuser.js
GLATT, KIES, BITUMEN, GRUEN, BLECH, ZIEGEL, ZIEGEL_NEU, ZIEGEL_GRAU, BIBER, SCHIEFER, RUNDSCHIEFER, GLAS, KUPFER = range(13)
# Von Hand nachgebaut (handwand.py, wahrzeichen.js): Gesimse und Dachaufbauten kommen von dort
VERSENKT = {"oNuS"}                               # Galerie an der Bank, das baut web/js/vorplatz.js
HANDHAUS = {"oNuM", "oNuH", "oMZY", "oMPa", "oMPb", "oMP9", "oNrC", "oNus"}
# Dächer wichtiger Gebäude, Farbe und Belag nach Fotos (Bank, weißes Haus und Bürohaus am Busbahnhof)
DACH_FEST = {"oNuM": ((84, 84, 88), SCHIEFER), "oNuH": ((84, 84, 88), SCHIEFER), "oN25": ((82, 72, 68), SCHIEFER), "oN7Q": ((112, 62, 48), BIBER), "oN7l": ((104, 70, 58), BIBER)}
licht = lambda N: 1.22 * max(float(N @ SONNE), 0) + 0.24          # so viel Licht fällt auf eine Fläche mit dieser Richtung


def dachfarbe(p, t, zufall):
    """Mittlere Farbe der Dachfläche im Luftbild und Anteil der sonnigen Messpunkte"""
    a, b, c = p[t[:, 0], :2], p[t[:, 1], :2], p[t[:, 2], :2]
    fl = np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])) + 1e-9
    k = zufall.choice(len(t), 40, p=fl / fl.sum())
    w = zufall.dirichlet((1.6, 1.6, 1.6), 40)
    q = a[k] * w[:, :1] + b[k] * w[:, 1:2] + c[k] * w[:, 2:]
    i = np.clip(((OBEN - q[:, 1]) * 2).astype(int), 0, luft.shape[0] - 1)
    j = np.clip(((q[:, 0] - LINKS) * 2).astype(int), 0, luft.shape[1] - 1)
    s = dachsonne[np.clip(i // 2, 0, HOCH - 1), np.clip(j // 2, 0, BREIT - 1)]
    f = luft[i, j]
    return entwickeln(np.median(f[s] if s.sum() > 7 else f, 0)[None])[0], float(s.mean())


def dachstoff(neigung, farbe, h, alt, saat):
    """Welcher Belag liegt auf dem Dach? Das verraten Neigung und Farbe (0 bis 255, vom Licht befreit)"""
    r, g, b = farbe
    hell, rot = farbe.mean(), r - b
    if h["art"] == UEBERDACHUNG:
        return GLATT
    if neigung < 7:
        return GRUEN if g > r + 3 and g > b + 9 and hell < 150 else BITUMEN if hell < 104 else GLATT if hell > 176 else KIES
    if h["typ"] == HALLE or neigung < 13:
        return ZIEGEL if rot > 34 and neigung > 12 else BLECH
    if h["typ"] == KIRCHE:
        return RUNDSCHIEFER if rot < 24 and neigung > 50 else SCHIEFER if rot < 24 else BIBER
    if rot > 23:
        return BIBER if alt and saat % 5 < 3 else ZIEGEL_NEU if rot > 62 or hell > 128 else ZIEGEL
    return SCHIEFER if alt and saat % 7 < 4 else ZIEGEL_GRAU


def dachalbedo(liste):
    """Alle Dachflächen eines Hauses: Lichteinfall herausrechnen und gleichartige Flächen zusammenfassen. liste = [(N, Fläche, Farbe, sonnig)]"""
    a = np.array([(f / 255) ** 2 / licht(N) for N, _, f, _ in liste])
    L = np.array([licht(N) for N, *_ in liste])
    steil = np.array([N[2] < 0.993 for N, *_ in liste])
    w = np.array([fl * max(s, .05) for _, fl, _, s in liste]) * np.maximum(L - .25, .02)
    aus = a.copy()
    if steil.any():
        m = (a[steil] * w[steil, None]).sum(0) / w[steil].sum()
        fremd = np.abs(np.log(np.maximum(a, 1e-4) / np.maximum(m, 1e-4))).max(1) > .55
        gut = (L > .55) & np.array([s > .5 for *_, s in liste])
        aus[steil] = np.where((fremd & gut)[steil, None], a[steil], m)
    return np.clip(np.sqrt(aus * .92) * 255, 14, 235)


def lies_osm():
    """Geschosszahlen, Farben und Läden aus OpenStreetMap"""
    d = json.load(open(ROH / "osm" / "laeden.json"))["elements"]
    um = Transformer.from_crs(4326, 25832, always_xy=True)
    geb, laeden = [], []
    for e in d:
        c = e.get("center", e)
        x, y = um.transform(c["lon"], c["lat"])
        t = e["tags"]
        if "building" in t:
            geb.append((x, y, t))
        if "shop" in t or t.get("amenity") in ("restaurant", "cafe", "bank", "pharmacy", "bar", "pub", "fast_food", "ice_cream"):
            laeden.append((x, y))
    return geb, np.array(laeden)


def fassade(h, breite, traufe, nb_anteil, nb_hoehe, laden, strasse, zufall):
    """Entscheidet, wie eine Wand aussieht. Alle Längen in Metern."""
    typ = h["typ"]
    f = dict(typ=typ, spalten=0, sockel=0.5, eg=3.2, gh=3.0, fb=1.1, fh=1.4, brh=0.95, dichte=255, ab=0, tuer=255, laden=0)
    if nb_anteil > 0.45:
        if nb_hoehe < 4.8 and traufe - nb_hoehe > 2.6:
            f["ab"] = nb_hoehe + 0.4             # niedriger Anbau: darüber sind wieder Fenster
        else:
            return f | dict(typ=PLATT)           # Brandwand zum Nachbarn
    if typ in (PLATT, GARAGE) or breite < 1.9 or traufe < 2.1:
        return f | dict(typ=GARAGE if typ == GARAGE else PLATT)
    if typ == KIRCHE:
        f |= dict(spalten=int(breite // 5.2), sockel=0.8, eg=traufe, gh=99, fb=1.5, fh=max(1.5, traufe * 0.52), brh=traufe * 0.26)
        return f
    if typ == HALLE:
        f |= dict(spalten=max(1, round(breite / 5)), sockel=0.4, eg=traufe, gh=99, fb=3.6, fh=1.0, brh=max(1.4, traufe - 2.1), dichte=170)
        return f
    achse = {ALTBAU: 2.35, WOHNEN: 2.9, MODERN: 3.2, BUERO: 2.6}[typ] * h["takt"]
    n = int((breite - 0.9) / achse + 0.35)
    if n < 1:
        n = 1 if breite > 1.9 else 0
    f["spalten"] = min(n, 250)
    stock = h["stock"]
    if stock is None:
        stock = max(1, round((traufe - 0.35) / {ALTBAU: 3.15, BUERO: 3.4}.get(typ, 2.85)))
    hoehe = traufe - 0.45
    gh = hoehe / stock
    if gh > 4.4:
        stock = max(1, round(hoehe / 3.4)); gh = hoehe / stock
    if gh < 2.35:
        stock = max(1, int(hoehe / 2.5)); gh = hoehe / stock
    f["sockel"] = 0.45
    f["eg"] = f["gh"] = gh
    if typ == ALTBAU and stock > 1:
        f["eg"] = min(gh * 1.12, 4.4)
        f["gh"] = (hoehe - f["eg"]) / (stock - 1)
    zelle = (breite - 0.9) / max(1, f["spalten"])
    if typ == ALTBAU:
        f |= dict(fb=min(1.05, zelle * 0.5), fh=min(1.75, f["gh"] * 0.56), brh=0.82)
    elif typ == WOHNEN:
        f |= dict(fb=min(1.25, zelle * 0.52), fh=min(1.4, f["gh"] * 0.5), brh=0.9)
    elif typ == MODERN:
        f |= dict(fb=min(1.9, zelle * 0.62), fh=min(1.6, f["gh"] * 0.56), brh=0.8)
    else:
        f |= dict(fb=zelle * 0.86, fh=min(1.8, f["gh"] * 0.54), brh=0.85)
    if not strasse:
        f["dichte"] = 205 if typ != BUERO else 245
        if breite < 4.5:
            f["dichte"] = 140
    if laden:
        f["laden"] = 1
        f["eg"] = max(f["eg"], 3.4) if traufe > 5.5 else f["eg"]
        if stock > 1:
            f["gh"] = (hoehe - f["eg"]) / (stock - 1)
    elif strasse and f["spalten"] and typ in (ALTBAU, WOHNEN, MODERN):
        f["tuer"] = int(zufall.integers(0, f["spalten"]))
    return f


def haus_art(h, flaeche, traufe, mitte):
    code = h["art"] or ""
    alt = np.hypot(mitte[0] - ALT_MITTE[0], mitte[1] - ALT_MITTE[1]) < ALT_RADIUS
    if code.endswith(("_3041", "_3043", "_3040")) or code == "51001_1002":
        return KIRCHE
    if code.endswith(("_2460", "_2461", "_2523", "_2513")) or code.startswith("51009") or code.startswith("53001") or code == "51001_1009":
        return PLATT
    if flaeche < 45 and traufe < 3.6:
        return GARAGE
    if code.endswith("_2740"):
        return BUERO
    if code.endswith("_2000"):
        if flaeche > 500 and traufe < 11 and not alt:
            return HALLE
        if alt:
            return ALTBAU if flaeche < 700 else MODERN
        return BUERO if traufe > 6.5 else HALLE if flaeche > 250 else MODERN
    if alt:
        return ALTBAU if flaeche < 900 or code.endswith("_3031") else MODERN
    if code.endswith(("_3000", "_3051", "_3010", "_2073")):
        return BUERO if traufe > 7 else MODERN
    return MODERN if traufe > 11 or flaeche > 420 else WOHNEN


def stuetzen(ring):
    """Wo stehen die Stützen eines freien Daches? Etwas eingerückt an den langen Seiten, höchstens 7 m auseinander"""
    (cx, cy), (b, h), w = cv2.minAreaRect((ring[:, :2] - ring[0, :2]).astype(np.float32))
    u = np.array([np.cos(np.radians(w)), np.sin(np.radians(w))])
    if b < h:
        b, h, u = h, b, np.array([-u[1], u[0]])
    v = np.array([-u[1], u[0]])
    ein = lambda l: l * 0.25 if l > 8 else min(0.3, l * 0.2)          # große Dächer kragen weit aus
    laengs = np.linspace(-1, 1, max(2, int(np.ceil((b - 2 * ein(b)) / 7)) + 1)) * (b / 2 - ein(b))
    quer = np.array([-1, 1]) * (h / 2 - ein(h)) if h > 2.2 else np.array([0.0])
    mitte = np.array([cx, cy]) + ring[0, :2]
    umriss = (ring[:, :2] - mitte).astype(np.float32).reshape(-1, 1, 2)
    for a in laengs:
        for q in quer:
            p = u * a + v * q
            if cv2.pointPolygonTest(umriss, (float(p[0]), float(p[1])), False) >= 0:
                yield mitte + p


def finde_durchfahrten():
    """Wo führt eine Straße durch ein Haus (z. B. Paulustor)? Dort entsteht ein Torbogen, sonst wäre das Haus ein massiver Block."""
    umrisse, wer = [], []
    for nr, h in enumerate(haeuser):
        if "Busbahnhof" in (h["name"] or ""):       # der ZOB ist ein offenes Dach auf Stützen
            h["art"] = UEBERDACHUNG
        if h["art"] != UEBERDACHUNG:
            for a, r, l in h["flaechen"]:
                if a == "boden" and len(r) > 2:
                    p = make_valid(Polygon(r[:, :2], [q[:, :2] for q in l if len(q) > 2]))
                    if p.area > 2:
                        umrisse.append(p); wer.append(nr)
    baum, aus, weg = STRtree(umrisse), [], set()
    for s in json.load(open(ZWISCHEN / "strassen_roh.json"))["netz"]:
        linie = LineString(np.array(s[4:], float).reshape(-1, 2) / 10 + MITTE)
        stuecke = []                                # (Anfang, Ende) entlang der Straße, Haus, Höhe des Hauses
        for i in baum.query(linie):
            x, h = linie.intersection(umrisse[i]), haeuser[wer[i]]
            if x.length < 0.3:
                continue
            z = np.concatenate([r for _, r, _ in h["flaechen"]])[:, 2]
            hoch = z.max() - z.min()
            if x.length > 25 and hoch < 6:
                h["art"] = UEBERDACHUNG             # großes flaches Dach über der Straße: Busbahnhof
            elif hoch < 3.6:
                if x.length > 3:
                    weg.add(wer[i])                 # Garage mitten auf der Straße
            else:
                for t in getattr(x, "geoms", [x]):
                    if t.geom_type == "LineString":
                        stuecke.append((*sorted(linie.project(Point(t.coords[k])) for k in (0, -1)), wer[i], hoch))
        # Häuser direkt hintereinander ergeben eine gemeinsame Durchfahrt. Kurze Stücke sind nur gestreifte Hausecken, siehe netz.py
        stuecke.sort()
        while stuecke:
            gruppe = [stuecke.pop(0)]
            while stuecke and stuecke[0][0] < max(q[1] for q in gruppe) + 1.0:
                gruppe.append(stuecke.pop(0))
            a, b = (np.array(linie.interpolate(v).coords[0]) for v in (gruppe[0][0], max(q[1] for q in gruppe)))
            lang = np.hypot(*(b - a))
            if lang < 5:
                continue
            d = (b - a) / lang
            grund = max(boden(np.array([a[0], b[0]]), np.array([a[1], b[1]])))
            aus.append(dict(a=a - d * 0.3, b=b + d * 0.3, d=d, w=max(1.9, s[2] / 10 * 0.4), h=min(4.5, min(q[3] for q in gruppe if q[1] - q[0] > 2) - 1.0), grund=float(grund),
                            haus=max(gruppe, key=lambda q: q[1] - q[0])[2]))
    return aus, weg


def bogen(w, h, n=12):
    """Umriss eines Torbogens: unten gerade, oben rund (Korbbogen)"""
    r = min(w, h * 0.42)
    k = np.linspace(0, np.pi, n + 1)
    return np.r_[[[w, -2.0]], np.c_[np.cos(k) * w, h - r + np.sin(k) * r], [[-w, -2.0]]]


def schneide(p, r, anfang, N, tor):
    """Schneidet den Torbogen aus einem Wandstück. Zurück: Liste der übrigen Stücke oder None, wenn die Wand nicht im Weg ist"""
    nd = tor["d"] @ N[:2]
    if abs(nd) < 0.35:
        return None
    t = ((anfang - tor["a"]) @ N[:2]) / nd                # wo trifft die Straßenachse auf die Wand?
    if not -0.9 < t < np.hypot(*(tor["b"] - tor["a"])) + 0.9:
        return None
    u = (tor["a"] + tor["d"] * t - anfang) @ r
    loch = Polygon(bogen(tor["w"] / abs(nd), tor["h"]) + (u, tor["grund"]))
    wand = make_valid(Polygon(np.c_[(p[:, :2] - anfang) @ r, p[:, 2]]))
    if not wand.intersects(loch):
        return None
    rest = wand.difference(loch)
    tief = np.median((p[:, :2] - anfang) @ N[:2])
    return [np.c_[anfang + np.array(g.exterior.coords)[:-1, :1] * r + N[:2] * tief, np.array(g.exterior.coords)[:-1, 1]] for g in getattr(rest, "geoms", [rest]) if g.geom_type == "Polygon" and g.area > 0.02]


def lade_grundlagen():
    global haeuser, boden, dach, laeden, wege, farbe_foto, osm_raster, luft, tore, weg_damit, dachsonne, aufbauten
    aufbauten = pickle.load(open(ZWISCHEN / "dachaufbau.pkl", "rb"))
    luft = uebersicht(2)
    dom = np.load(ZWISCHEN / "dom1.npy").astype(np.float32)
    dachsonne = (schattenhoehe(dom, 125.25, 42, 70) <= dom + 0.8)[RAND:-RAND, RAND:-RAND]
    haeuser = pickle.load(open(ZWISCHEN / "haeuser.pkl", "rb"))
    boden = Karte(np.load(ZWISCHEN / ("gelaende_roh.npy" if (ZWISCHEN / "gelaende_roh.npy").exists() else "gelaende.npy")), 1)   # ohne den Graben am Bahnhof (vorplatz.py), sonst rutschen die Wandfüße der Bank nach unten
    tore, weg_damit = finde_durchfahrten()
    dach = dachkarte([h for h in haeuser if h["art"] != UEBERDACHUNG])
    osm_geb, laeden = lies_osm()
    wege = Karte(np.load(ZWISCHEN / "wegabstand.npy"), 1)
    farbe_foto = json.load(open(ZWISCHEN / "farben.json")) if (ZWISCHEN / "farben.json").exists() else {}
    osm_raster = defaultdict(list)
    for x, y, t in osm_geb:
        osm_raster[int(x // 20), int(y // 20)].append((x, y, t))


def block_von(h):
    alle = np.concatenate([r for _, r, _ in h["flaechen"]])
    mitte = (alle.min(0) + alle.max(0)) / 2
    bx, by = int((mitte[0] - LINKS) // BLOCK), int((mitte[1] - UNTEN) // BLOCK)
    return mitte, min(max(bx, 0), BREIT // BLOCK - 1), min(max(by, 0), HOCH // BLOCK - 1)


def leerer_block():
    return dict(haupt=leer(), saum=leer())      # Dachrinnen getrennt: sie sind ab einigen hundert Metern unsichtbar klein


def leer():
    return dict(xyz=[], zahl=[], idx=[], dreiecke=[], tab=[])


def dach_eintrag(ring, N, stoff, farbe, saat, ursprung):
    """Tabellenzeile einer Dachfläche: Lage der Traufe, Richtung und Neigung, Material, Farbe"""
    berg = -N[:2] / max(np.hypot(*N[:2]), 1e-6) if N[2] < 0.9995 else np.array([0.0, 1.0]); w = int(round((np.arctan2(berg[1], berg[0]) % (2 * np.pi)) / (2 * np.pi) * 65536)) % 65536; tief = ring[np.argmin(ring[:, 2])]; o = np.round((tief - ursprung) * MASS).astype(int)
    return [o[0] & 65535, o[1] & 65535, o[2] & 65535, w, int(np.arccos(min(1, N[2])) / np.pi * 2 * 65535), int(np.clip((tief[2] - float(boden(tief[0:1], tief[1:2])[0])) * 100, 0, 65535)), 0, 0, 0, DACH | stoff << 8, 0, 0, 0, 0, farbe[0] | farbe[1] << 8, farbe[2] | (saat & 255) << 8, 0, 0, 0, 0]


KAMINFARBEN = ["9a5f48", "8c5a48", "a86f55", "5a5d61", "4b4e53", "cfc8ba", "b9b3a6", "7d7f82"]


def setze_aufbauten(l, h, fuege, gauben, ursprung, dachstil, wand, saat, nr):
    """Gauben, Schornsteine und Kästen (aus dachaufbau.py) als richtige Körper auf das Dach stellen"""
    blech = [rgb("8f969a"), rgb("6f7679"), rgb("a9afb2"), rgb("5c6266")][saat % 4]; leiste = [rgb("e8e6e0"), rgb("5a4a3e"), rgb("6b6f73"), rgb("d8d4ca")][(saat >> 3) % 4]
    saum = lambda c: [0] * 9 + [SAUM, 0, 0, 0, 0, c[0] | c[1] << 8, c[2] | (saat & 255) << 8, 0, 0, 0, 0]
    faecher = lambda n: sum(([0, k, k + 1] for k in range(1, n - 1)), [])
    def koerper(m, e, b, t, unten, oben, c, deckel=None, teil="saum"):      # Quader mit Deckel, ohne Boden
        n = np.array([-e[1], e[0]]); q = np.array([m - e * b / 2 - n * t / 2, m + e * b / 2 - n * t / 2, m + e * b / 2 + n * t / 2, m - e * b / 2 + n * t / 2]); p, d = [], []
        for k in range(4): a, z = q[k], q[(k + 1) % 4]; p += [[*a, unten], [*z, unten], [*z, oben], [*a, oben]]; d += [k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3]
        fuege(np.array(p, float), d, saum(c), teil); fuege(np.c_[q, [oben] * 4], [0, 1, 2, 0, 2, 3], saum(deckel or c), teil)
    def flaeche(p, stoff, farbe):                              # Dachfläche, Punkte gegen den Uhrzeigersinn von oben gesehen
        N = newell(p); N = N / np.linalg.norm(N)
        if N[2] < 0: p, N = p[::-1], -N
        fuege(p, faecher(len(p)), dach_eintrag(p, N, stoff, farbe, saat, ursprung))
    def mauer(p, anfang, N, b, fuss, links, rechts, hoch, first, vorn, haus):
        gauben.append(dict(id=h["id"] + "|g", gaube=1 if vorn else 2, typ=h["typ"], x=float(anfang[0]), y=float(anfang[1]), z=float(fuss), nx=float(N[0]), ny=float(N[1]), b=float(b), t=float(min(links, rechts)), h=float(hoch), l=float(links), r=float(rechts), f=float(first), verdeckt=0.0, weg=99.0, haus=haus, steil=0.0, stock=0, offen=0, dach_nur=False, nb=[]))
        o = np.round((np.array([anfang[0], anfang[1], fuss]) - ursprung) * MASS).astype(int); w = int(round((np.arctan2(N[1], N[0]) % (2 * np.pi)) / (2 * np.pi) * 65536)) % 65536; cm = lambda v: int(np.clip(round(v * 100), 0, 65535))
        fuege(p, faecher(len(p)), [o[0] & 65535, o[1] & 65535, o[2] & 65535, w, cm(b), cm(links), cm(rechts), cm(hoch), cm(first), h["typ"], 0, 0, 0, 0, 0, 0, 0, 0, 1, len(gauben)])
    for a in l:
        if a["art"] == dachaufbau.KAMIN:
            if h["typ"] in (HALLE, GARAGE, PLATT) or a["oben"] - a["unten"] < .5: continue
            u = np.array(a["u"]); z = zlib.crc32(f"{a['x']:.1f}{a['y']:.1f}".encode()); b = .5 + (z % 4) * .1; t = .5 + (z >> 3) % 3 * .1; c = rgb(KAMINFARBEN[(saat >> 5) % 8]); oben = float(np.clip(a["oben"], a["unten"] + .8, a["unten"] + 2.6)); m = np.array([a["x"], a["y"]])
            koerper(m, u, b, t, a["unten"] - .9, oben, c, rgb("6a6a68"), "haupt"); koerper(m, u, b + .14, t + .14, oben - .05, oben + .03, rgb("6a6a68")); continue
        if a["art"] != dachaufbau.GAUBE:
            e = np.array([np.cos(a["w"]), np.sin(a["w"])]); m = np.array([a["x"], a["y"]]); hh = a["oben"] - a["unten"]
            if a["art"] == dachaufbau.KUPPEL: koerper(m, e, min(a["b"], 12) - .2, min(a["t"], 12) - .2, a["unten"] - .1, a["unten"] + .28, rgb("9a9d9e"), rgb("dfe6ea"))
            elif hh > 2 and a["b"] * a["t"] > 9: koerper(m, e, a["b"], a["t"], a["unten"] - .1, a["oben"], tuple(wand), rgb("8a8a86"), "haupt"); koerper(m, e, a["b"] + .1, a["t"] + .1, a["oben"], a["oben"] + .08, blech)
            else: koerper(m, e, max(.6, a["b"] - .3), max(.6, a["t"] - .3), a["unten"] - .1, a["oben"], rgb(["b9bdbf", "a3a8ab", "8d9296", "c9cac6"][(saat + int(a["x"])) % 4]), teil="haupt" if hh > 1.2 else "saum")
            continue
        if h["typ"] in (HALLE, GARAGE, PLATT, KIRCHE): continue
        u, b, p, n, ta = np.array(a["u"]), np.array(a["berg"]), np.array(a["p"]), np.array(a["n"]), a["ta"]; hb, s0, hf = a["breite"] / 2, a["s0"], a["hf"]; ebene = lambda q: p[2] - (n[0] * (q[0] - p[0]) + n[1] * (q[1] - p[1])) / n[2]
        ort = lambda x, s: u * (a["um"] + x) + b * s; z0 = ebene(ort(0, s0)); zt = z0 + hf; giebel = a["breite"] < 3.4 and (a["giebel"] > .34 or a["breite"] < 1.8 and (saat >> 9) % 3 > 0); _, _, stoff, farbe = min(dachstil, key=lambda q: np.linalg.norm(q[0] - p) + 25 * (1 - q[1] @ n)) if dachstil else (0, 0, 5, (150, 90, 70)); P = lambda x, s, z: [*ort(x, s), z]; unten = z0 - .12
        if giebel:
            tg = min(ta, .95); zr = zt + hb * tg; d1, d2 = hf / ta, (zr - z0) / ta; mauer(np.array([P(-hb, s0, unten), P(hb, s0, unten), P(hb, s0, zt), P(0, s0, zr), P(-hb, s0, zt)]), ort(-hb, s0), -b, 2 * hb, z0, hf, hf, zr - z0, hb, True, nr)
            for v in (-1, 1):
                x = v * hb; hinten = s0 + d1; q = [P(x, s0, unten), P(x, hinten, zt - .05), P(x, hinten, zt), P(x, s0, zt)]; mauer(np.array(q if v > 0 else q[::-1]), ort(x, s0) if v > 0 else ort(x, hinten), u * v, d1, z0, hf if v > 0 else hf, hf, hf, 0, False, nr)
                x2 = v * (hb + .14); ze = zt - .14 * tg + .05; e1, e2 = np.array(P(x2, s0 - .2, ze)), np.array(P(0, s0 - .2, zr + .05)); flaeche(np.array([e1, e2, P(0, s0 + d2 + .05, zr + .05), P(x2, s0 + (ze - z0) / ta + .05, ze)]), stoff, farbe)
                q = np.array([e1 - (0, 0, .14), e2 - (0, 0, .14), e2, e1]); fuege(q if v < 0 else q[::-1], [0, 1, 2, 0, 2, 3], saum(leiste))
        else:
            tb = .27 if ta > .72 and (saat >> 11) % 2 else .05; d = hf / (ta - tb)
            if tb > .1 and d > a.get("platz", 9) or d > 6: tb = .02; d = hf / (ta - tb)
            zb = zt + d * tb; mauer(np.array([P(-hb, s0, unten), P(hb, s0, unten), P(hb, s0, zt), P(-hb, s0, zt)]), ort(-hb, s0), -b, 2 * hb, z0, hf, hf, hf, 0, True, nr)
            for v in (-1, 1):
                x = v * hb; q = [P(x, s0, unten), P(x, s0 + d, zb), P(x, s0, zt)]; mauer(np.array(q if v > 0 else q[::-1]), ort(x, s0) if v > 0 else ort(x, s0 + d), u * v, d, z0, hf if v > 0 else zb - z0, zb - z0 if v > 0 else hf, max(hf, zb - z0), 0 if v < 0 else d, False, nr)
            v0, x2 = s0 - .22, hb + .12; z1 = zt - .22 * tb + .09; o1, o2, o3, o4 = np.array(P(-x2, v0, z1)), np.array(P(x2, v0, z1)), np.array(P(x2, s0 + d + .12, zb + .09 + .12 * tb)), np.array(P(-x2, s0 + d + .12, zb + .09 + .12 * tb)); flaeche(np.array([o1, o2, o3, o4]), stoff if tb > .1 else 4, farbe if tb > .1 else blech)
            t_ = np.array((0, 0, .15)); fuege(np.array([o1 - t_, o2 - t_, o2, o1, o2 - t_, o3 - t_, o3, o2, o4 - t_, o1 - t_, o1, o4]), sum(([k, k + 1, k + 2, k, k + 2, k + 3] for k in (0, 4, 8)), []), saum(leiste))


def baue(nummern):
    """Baut einen Teil der Häuser. Läuft auf mehreren Prozessorkernen gleichzeitig."""
    bloecke = defaultdict(leerer_block)
    liste, gauben = [], []                       # für spätere Schritte (Farben aus Fotos)
    stat = defaultdict(int)
    hausfarbe = {}
    for nr in nummern:
        h = haeuser[nr]
        if nr in weg_damit:
            continue
        saat = zlib.crc32(h["id"].encode())
        zufall = np.random.default_rng(saat)
        waende = [r for a, r, _ in h["flaechen"] if a == "wand"]
        daecher = [(r, l) for a, r, l in h["flaechen"] if a == "dach"]
        grund = [r for a, r, _ in h["flaechen"] if a == "boden"]
        mitte, bx, by = block_von(h)
        flaeche = sum(abs(newell(r)[2]) for r in grund)
        gruppen = list(gruppiere(waende)) if waende else []
        tz = [r[:, 2].min() for r, _ in daecher]
        traufe_haus = (np.median(tz) if tz else mitte[2]) - float(boden(mitte[0:1], mitte[1:2])[0])
        h["typ"] = haus_art(h, flaeche, traufe_haus, mitte)
        h["takt"] = float(zufall.uniform(0.9, 1.15))
        dn = [newell(r) for r, _ in daecher]; dfl = sum(np.linalg.norm(q) for q in dn); steil = round(float(sum(np.linalg.norm(q) for q in dn if abs(q[2]) < .97 * np.linalg.norm(q)) / dfl), 2) if dfl > 0 else 0.0
        h["stock"] = None
        bunt = None
        g = grund[0][:, :2].astype(np.float32) if grund else None
        if g is not None:
            for gx in range(int(mitte[0] // 20) - 2, int(mitte[0] // 20) + 3):
                for gy in range(int(mitte[1] // 20) - 2, int(mitte[1] // 20) + 3):
                    for x, y, t in osm_raster.get((gx, gy), ()):
                        if cv2.pointPolygonTest((g - g[0]).reshape(-1, 1, 2), (float(x - g[0, 0]), float(y - g[0, 1])), False) >= 0:
                            try:
                                h["stock"] = max(1, round(float(t.get("building:levels", "x"))))
                                stat["Stockwerke aus OSM"] += 1
                            except ValueError:
                                pass
        # Farben: gleiches Haus = gleiche Farbe
        if h["id"] not in hausfarbe:
            p = FARBEN.get(h["typ"], FARBEN[WOHNEN])
            hausfarbe[h["id"]] = (rgb(p[int(zufall.integers(len(p)))]), rgb(GEWAENDE[int(zufall.choice(6, p=[.26, .16, .12, .14, .22, .10]))]),
                                  rgb(LAEDEN[int(zufall.integers(len(LAEDEN)))]), bool(zufall.random() < 0.25))
        wand, gew, lad, hat_laeden = hausfarbe[h["id"]]
        for name, farben in WAHRZEICHEN.items():
            if name in (h["name"] or ""):
                wand, gew = map(rgb, farben)
        if h["id"] in farbe_foto:
            wand = tuple(farbe_foto[h["id"]])
            stat["Farbe aus Foto"] += 1

        ursprung = np.array([LINKS + (bx + 0.5) * BLOCK, UNTEN + (by + 0.5) * BLOCK, Z0])
        beide = bloecke[bx, by]

        versenkt = "Busbahnhof" in (h["name"] or "") or h["id"][-4:] in VERSENKT     # das Glasdach baut web/js/zob.js; die alte Platte verschwindet tief unter der Erde (die Nummern der Wände bleiben gleich)

        def fuege(punkte, dreiecke, eintrag, teil="haupt"):
            ziel = beide[teil]
            if versenkt: punkte = np.asarray(punkte) - (0, 0, 60); eintrag = [*eintrag[:2], (int(eintrag[2]) - 60 * MASS) & 65535, *eintrag[3:]]
            q = np.round((punkte - ursprung) * MASS).astype(int)
            assert abs(q).max() < 32768, (h["id"], q)
            ziel["xyz"].append(q.astype(np.int16)); ziel["zahl"].append(len(q))
            ziel["idx"].append(np.asarray(dreiecke, np.uint16)); ziel["dreiecke"].append(len(dreiecke) // 3)
            ziel["tab"].append(eintrag)

        haube = tuerme.art(h)
        if haube == "weg":
            continue
        if haube:                                 # Türme von Dom und Stadtpfarrkirche, Domkuppel
            teile, gesims = tuerme.baue(haube, h)
            for farbe, p, d in teile:
                fuege(p, d, [0] * 9 + [SAUM, 0, 0, 0, 0, farbe[0] | farbe[1] << 8, farbe[2] | (saat & 255) << 8, 0, 0, 0, 0])
            if haube != "fassade":                # die Fassade steht nur davor, sonst ersetzt die Haube das Pyramidendach
                waende = [np.c_[r[:, :2], np.minimum(r[:, 2], gesims)] for r in waende] if gesims else []
                gruppen, daecher = (gruppen if gesims else []), []
            stat["Hauben"] += 1

        for idx, N in gruppen:
            polys = [waende[i] for i in idx]
            r = np.array([-N[1], N[0]])
            punkte = np.concatenate(polys)
            u = punkte[:, :2] @ r
            u0, breite = u.min(), np.ptp(u)
            if breite < 0.05:
                continue
            tiefe = punkte[:, :2] @ N[:2]
            anfang = r * u0 + N[:2] * np.median(tiefe)
            k = int(np.clip(np.ceil(breite / 0.8), 3, 60))
            us = np.linspace(0.02, breite - 0.02, k)
            top = oberkante(polys, r, us + u0)
            ok = top > -1e8
            if not ok.any():
                continue
            draussen = lambda d: (anfang[None] + us[:, None] * r + N[None, :2] * d)
            p1, p2 = draussen(0.6), draussen(1.0)
            nb = np.minimum(dach(p1[:, 0], p1[:, 1]), dach(p2[:, 0], p2[:, 1]))
            gz = boden(p2[:, 0], p2[:, 1])
            fuss = float(np.percentile(gz, 60))
            fuss = min(fuss, top[ok].max() - 0.3)
            verdeckt = nb > gz + 1.5
            if h["art"] == UEBERDACHUNG:          # nur ein Streifen unter der Dachkante, darunter ist offen
                fuss = max(fuss, float(top[ok].min()) - BLENDE)
                polys = [np.c_[p[:, :2], np.maximum(p[:, 2], np.interp(p[:, :2] @ r - u0, us, top) - BLENDE)] for p in polys]
            offen = 0                             # Torbogen ausschneiden
            for tor in tore:
                if np.hypot(*(tor["a"] - mitte[:2])) < 150:
                    neu = []
                    for p in polys:
                        q = schneide(p, r, anfang, N, tor)
                        if q is None:
                            neu.append(p)
                        else:
                            neu += q; offen = max(offen, tor["grund"] + tor["h"] - fuss)
                    polys = neu
            sichtbar = []
            for p in polys:                       # Wandstücke hinter dem Nachbarhaus weglassen
                pu = p[:, :2] @ r - u0
                m = ok & (us >= pu.min() - 0.3) & (us <= pu.max() + 0.3)
                if m.any() and np.all(nb[m] >= top[m] - 0.12):
                    stat["verdeckte Wandstücke"] += 1
                    continue
                sichtbar.append(p)
            if not sichtbar:
                continue
            links, rechts = top[ok][0] - fuss, top[ok][-1] - fuss
            hoch = punkte[:, 2].max() - fuss
            am = u[punkte[:, 2] > hoch + fuss - 0.06] - u0
            first = float((am.min() + am.max()) / 2)
            traufe = min(links, rechts) if hoch - min(links, rechts) > 0.3 else hoch
            traufe_innen = float(np.percentile(top[ok], 20)) - fuss
            traufe = max(traufe, min(traufe_innen, hoch)) if hoch - traufe < 1.2 else traufe
            m = anfang + r * breite / 2 + N[:2] * 2.5
            weg = float(wege(m[0:1], m[1:2])[0])
            laden = False
            if len(laeden) and h["typ"] in (ALTBAU, MODERN, BUERO) and breite > 3 and verdeckt.mean() < 0.4:
                d = laeden - m
                laden = bool(((np.abs(d @ r) < breite / 2 + 2) & (np.abs(d @ N[:2]) < 14)).any()) and weg < 14
            f = fassade(h, breite, traufe, float(verdeckt.mean()), float(np.median(nb[verdeckt]) - fuss) if verdeckt.any() else 0,
                        laden and not offen, weg < 11, zufall)
            if offen:
                f["ab"], f["tuer"] = max(f["ab"], offen + 0.5), 255
                stat["Torbögen"] += 1
            stat["Fassaden"] += 1
            stat["mit Fenstern"] += f["spalten"] > 0
            stat["Läden"] += f["laden"]
            liste.append(dict(id=h["id"], typ=f["typ"], x=float(anfang[0]), y=float(anfang[1]), z=fuss, nx=float(N[0]), ny=float(N[1]),
                              b=float(breite), t=float(traufe), h=float(hoch), l=float(links), r=float(rechts), f=first, verdeckt=float(verdeckt.mean()), weg=weg, haus=nr,
                              steil=steil, stock=h["stock"] or 0, offen=round(float(offen), 2), dach_nur=h["art"] == UEBERDACHUNG,
                              nb=[[round(float(a), 2), round(float(q - fuss), 1)] for a, q, v in zip(us, nb, verdeckt) if v] if verdeckt.any() else []))
            o = np.round((np.array([anfang[0], anfang[1], fuss]) - ursprung) * MASS).astype(int)
            w = int(round((np.arctan2(N[1], N[0]) % (2 * np.pi)) / (2 * np.pi) * 65536)) % 65536
            cm = lambda v: int(np.clip(round(v * 100), 0, 65535))
            b8 = lambda v, s: int(np.clip(round(v * s), 0, 255))
            flags = (1 if f["laden"] else 0) | (2 if hat_laeden and h["typ"] in (ALTBAU, WOHNEN) else 0) | (4 if h["typ"] == ALTBAU else 0)
            eintrag = [o[0] & 65535, o[1] & 65535, o[2] & 65535, w,
                       cm(breite), cm(links), cm(rechts), cm(hoch),
                       cm(first), f["typ"] | flags << 8, f["spalten"] | f["dichte"] << 8, b8(f["eg"], 50) | b8(min(f["gh"], 5.1), 50) << 8,
                       b8(f["fb"], 50) | b8(min(f["fh"], 25), 10) << 8, b8(min(f["brh"], 25), 10) | b8(f["ab"], 10) << 8, wand[0] | wand[1] << 8, wand[2] | (saat & 255) << 8,
                       gew[0] | gew[1] << 8, gew[2] | lad[0] << 8, lad[1] | lad[2] << 8, len(liste)]          # letzte Spalte: welche Wand (für fassade.py)
            pts, dre, n = [], [], 0
            for p in sichtbar:
                uv = np.c_[p[:, :2] @ r, p[:, 2]]
                t = earcut.triangulate_float64(uv, np.array([len(uv)], np.uint32)).reshape(-1, 3)
                a, b, c = uv[t[:, 0]], uv[t[:, 1]], uv[t[:, 2]]
                kreuz = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
                t[kreuz < 0] = t[kreuz < 0][:, ::-1]   # von außen gesehen gegen den Uhrzeigersinn
                t = t[np.abs(kreuz) > 1e-4]
                pts.append(p); dre.append(t.ravel() + n); n += len(p)
            fuege(np.concatenate(pts), np.concatenate(dre), eintrag)

        for tor in tore:                          # Tunnel zwischen den Torbögen: Seiten und Gewölbe
            if tor["haus"] == nr:
                q = bogen(tor["w"], tor["h"])
                n2, pts, dre = np.array([-tor["d"][1], tor["d"][0]]), [], []
                for i in range(len(q) - 1):
                    k = len(pts) * 4
                    ecke = lambda o, v: [*(o + n2 * v[0]), tor["grund"] + v[1]]
                    pts.append(np.array([ecke(tor["a"], q[i]), ecke(tor["b"], q[i]), ecke(tor["b"], q[i + 1]), ecke(tor["a"], q[i + 1])]))
                    dre += [k, k + 1, k + 2, k, k + 2, k + 3]
                fuege(np.concatenate(pts), dre, [0] * 9 + [SAUM | 1 << 8, 0, 0, 0, 0, wand[0] | wand[1] << 8, wand[2] | (saat & 255) << 8, 0, 0, 0, 0])
        fertig = []; dachstil = []
        for ring, loecher in daecher:
            N = newell(ring)
            if np.linalg.norm(N) < 0.02:
                continue
            N /= np.linalg.norm(N)
            if N[2] < 0:
                N = -N
            if N[2] < 0.03:
                continue
            ring, traufen = (ring, []) if h["id"][-4:] in HANDHAUS else ueberstand(ring, N)
            ringe = [ring] + loecher
            p = np.concatenate(ringe)
            t = earcut.triangulate_float64(p[:, :2], np.cumsum([len(x) for x in ringe]).astype(np.uint32)).reshape(-1, 3)
            if not len(t):
                continue
            a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
            kreuz = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
            t[kreuz < 0] = t[kreuz < 0][:, ::-1]
            t = t[np.abs(kreuz) > 1e-4]
            if not len(t):
                continue
            fertig.append((ring, traufen, N, p, t, *dachfarbe(p, t, zufall)))
        alt = np.hypot(mitte[0] - ALT_MITTE[0], mitte[1] - ALT_MITTE[1]) < ALT_RADIUS
        albedo = dachalbedo([(N, float(np.abs(newell(ring)[2])), f, so) for ring, _, N, _, _, f, so in fertig]) if fertig else ()
        fest = next((v for k, v in DACH_FEST.items() if h["id"].endswith(k)), None)
        for (ring, traufen, N, p, t, _, _), farbe in zip(fertig, albedo):
            if fest: farbe = np.array(fest[0], float)
            stoff = fest[1] if fest and N[2] < .995 else dachstoff(np.degrees(np.arccos(min(1, N[2]))), farbe, h, alt, saat)
            stat["Dach " + "GLATT KIES BITUMEN GRUEN BLECH ZIEGEL ZIEGEL_NEU ZIEGEL_GRAU BIBER SCHIEFER RUNDSCHIEFER GLAS KUPFER".split()[stoff]] += 1
            farbe = farbe.round().astype(int)
            # Traufrichtung = waagerechte Richtung in der Dachfläche
            berg = -N[:2] / max(np.hypot(*N[:2]), 1e-6) if N[2] < 0.9995 else np.array([0.0, 1.0])
            w = int(round((np.arctan2(berg[1], berg[0]) % (2 * np.pi)) / (2 * np.pi) * 65536)) % 65536
            tief = ring[np.argmin(ring[:, 2])]
            o = np.round((tief - ursprung) * MASS).astype(int)
            eintrag = [o[0] & 65535, o[1] & 65535, o[2] & 65535, w, int(np.arccos(min(1, N[2])) / np.pi * 2 * 65535), int(np.clip((tief[2] - float(boden(tief[0:1], tief[1:2])[0])) * 100, 0, 65535)), 0, 0, 0, DACH | stoff << 8, 0, 0, 0, 0,
                       farbe[0] | farbe[1] << 8, farbe[2] | (saat & 255) << 8, 0, 0, 0, 0]
            fuege(p, t.ravel(), eintrag); dachstil.append((ring.mean(0), N, stoff, tuple(int(v) for v in farbe))); stat["Dachflächen"] += 1
            if h["art"] == UEBERDACHUNG:
                hell = rgb("d9d8d2")
                platte = lambda b, hoch: [0] * 3 + [0, b, hoch, 0, 0, 0, SAUM, 0, 0, 0, 0, hell[0] | hell[1] << 8, hell[2] | (saat & 255) << 8, 0, 0, 0, 0]
                fuege(p - (0, 0, BLENDE * 0.8), t[:, ::-1].ravel(), platte(0, 0))         # Unterseite
                klein = abs(newell(ring)[2]) < 40
                for x, y in stuetzen(ring):
                    fz = float(boden(np.array([x]), np.array([y]))[0])
                    oben = ring[:, 2].mean() - (N[0] * (x - ring[:, 0].mean()) + N[1] * (y - ring[:, 1].mean())) / N[2] - BLENDE * 0.8
                    if oben - fz < 1.5 or oben - fz > (5.2 if klein else 9) or float(wege(np.array([x]), np.array([y]))[0]) < 0.5:       # zu niedrig oder mitten auf der Straße
                        continue
                    e = np.array([(x - .1, y - .1), (x + .1, y - .1), (x + .1, y + .1), (x - .1, y + .1)])
                    vier = [np.array([[*e[k], fz - .3], [*e[(k + 1) % 4], fz - .3], [*e[(k + 1) % 4], oben], [*e[k], oben]]) for k in range(4)]
                    ein = platte(24, int(round((oben - fz) * 100)))
                    ein[:3] = [int(v) & 65535 for v in np.round((np.array([x, y, fz]) - ursprung) * MASS)]
                    fuege(np.concatenate(vier), sum(([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3] for k in range(4)), []), ein)
                    stat["Stützen"] += 1
            if traufen:                           # Dachrinne (senkrecht) und Dachkasten (von unten sichtbar)
                r = rgb(RINNE[saat % len(RINNE)])
                pts, dre = [], []
                for A, B, a2, b2 in traufen:
                    if B[2] - A[2] > 0.4 * np.hypot(*(B - A)[:2]) or A[2] - B[2] > 0.4 * np.hypot(*(B - A)[:2]):
                        continue
                    k = len(pts) * 4
                    ua, ub = a2 - (0, 0, 0.17), b2 - (0, 0, 0.17)
                    pts.append(np.array([ua, ub, b2, a2]))
                    pts.append(np.array([[A[0], A[1], ua[2]], [B[0], B[1], ub[2]], ub, ua]))
                    dre += [k, k + 1, k + 2, k, k + 2, k + 3, k + 4, k + 5, k + 6, k + 4, k + 6, k + 7]
                if pts:
                    fuege(np.concatenate(pts), dre, [0] * 9 + [SAUM, 0, 0, 0, 0, r[0] | r[1] << 8, r[2] | (saat & 255) << 8, 0, 0, 0, 0], "saum")
                    stat["Traufkanten"] += len(pts) // 2

        if nr in aufbauten and h["art"] != UEBERDACHUNG and not haube and h["id"][-4:] not in HANDHAUS and not any(n in (h["name"] or "") for n in ("Dom und", "Stadtpfarrkirche", "Michaelskirche")): setze_aufbauten(aufbauten[nr], h, fuege, gauben, ursprung, dachstil, wand, saat, nr); stat["Aufbauten"] += len(aufbauten[nr])
    return dict(bloecke), liste, dict(stat), gauben


def main():
    lade_grundlagen()
    gruppen = defaultdict(list)
    for nr, h in enumerate(haeuser):
        gruppen[block_von(h)[1:]].append(nr)
    arbeit = sorted(gruppen.values(), key=len, reverse=True)
    bloecke, liste, stat, kopf, felder, nummern = {}, [], defaultdict(int), [], defaultdict(list), []
    with get_context("fork").Pool(4) as pool:
        gauben = []
        for b, l, s, g in pool.imap(baue, arbeit):              # feste Reihenfolge: die Wandnummern müssen bei jedem Lauf gleich sein
            for q in b.values(): q["von"], q["gvon"] = len(liste), len(gauben)
            bloecke |= b; liste += l; gauben += g
            for k, v in s.items():
                stat[k] += v
    # Wände ohne Haus: die Läden unter der Galerie am Bahnhof. Sie bekommen Nummern ganz am Ende, damit alle anderen gleich bleiben
    import vorplatz
    for name, a, b_, z, hoch in vorplatz.waende(boden):
        bx, by = int((a[0] - LINKS) // BLOCK), int((a[1] - UNTEN) // BLOCK); b = bloecke[bx, by]; ursprung = np.array([LINKS + (bx + 0.5) * BLOCK, UNTEN + (by + 0.5) * BLOCK, Z0]); r = b_ - a; breit = float(np.hypot(*r)); r /= breit; N = np.array([r[1], -r[0]])
        p = np.array([[*a, z - .3], [*b_, z - .3], [*b_, z + hoch], [*a, z + hoch]]); q = np.round((p - ursprung) * MASS).astype(int); o = np.round((np.array([*a, z]) - ursprung) * MASS).astype(int); w = int(round((np.arctan2(N[1], N[0]) % (2 * np.pi)) / (2 * np.pi) * 65536)) % 65536; cm = lambda v: int(round(v * 100))
        gauben.append(dict(id=name, typ=BUERO, x=float(a[0]), y=float(a[1]), z=float(z), nx=float(N[0]), ny=float(N[1]), b=breit, t=float(hoch), h=float(hoch), l=float(hoch), r=float(hoch), f=0.0, verdeckt=0.0, weg=5.0, haus=0, steil=0.0, stock=0, offen=0, dach_nur=False, nb=[]))
        for k, v in dict(xyz=q.astype(np.int16), zahl=4, idx=np.array([0, 1, 2, 0, 2, 3], np.uint16), dreiecke=2, tab=[o[0] & 65535, o[1] & 65535, o[2] & 65535, w, cm(breit), cm(hoch), cm(hoch), cm(hoch), 0, BUERO, 0, 0, 0, 0, 0, 0, 0, 0, 1, len(gauben) - b["gvon"]]).items(): b["haupt"][k].append(v)
    # Blöcke hintereinander schreiben
    for (bx, by), b in sorted(bloecke.items()):
        haupt = int(sum(len(i) for i in b["haupt"]["idx"])); teile = []
        for q in ("haupt", "saum"):               # nach Vierteln des Blocks ordnen, damit die Nahansicht nur das zeichnet, was wirklich nah ist
            l = b[q]; v = np.array([(p[:, 0].mean() > 0) + 2 * (p[:, 1].mean() > 0) for p in l["xyz"]], int); o = np.argsort(v, kind="stable"); teile += [int(sum(len(l["idx"][k]) for k in np.flatnonzero(v == j))) for j in range(4)]
            for k in l: l[k] = [l[k][j] for j in o]
        von, gvon = b["von"], b["gvon"]; b = {k: b["haupt"][k] + b["saum"][k] for k in b["haupt"]}
        xyz = np.concatenate(b["xyz"])
        kopf.append(dict(x=LINKS + (bx + 0.5) * BLOCK - MITTE[0], y=UNTEN + (by + 0.5) * BLOCK - MITTE[1], punkte=len(xyz), flaechen=len(b["zahl"]),
                         haupt=haupt, teile=teile, indizes=int(sum(len(i) for i in b["idx"])), zmin=float(xyz[:, 2].min() / MASS), zmax=float(xyz[:, 2].max() / MASS)))
        felder["x"].append(xyz[:, 0]); felder["y"].append(xyz[:, 1]); felder["z"].append(xyz[:, 2])
        felder["zahl"].append(np.array(b["zahl"], np.uint16)); felder["dreiecke"].append(np.array(b["dreiecke"], np.uint16))
        felder["idx"].append(np.concatenate(b["idx"]))
        t = np.array(b["tab"], np.uint16); w = (t[:, 9] & 255) < SAUM; nummern.append(np.where(w, t[:, 19].astype(np.int64) - 1 + np.where(t[:, 18] == 1, gvon + len(liste), von), -1)); t[:, 10:] *= ~w[:, None]; felder["tab"].append(t)
    f = {k: np.concatenate(v) for k, v in felder.items()}
    for k in "xyz":                               # Unterschiede statt absoluter Werte: lässt sich viel besser packen
        f[k] = np.diff(f[k].astype(np.int32), prepend=0).astype(np.int16)
    tab = f.pop("tab")
    for k in range(0, 3):
        tab[:, k] = np.diff(tab[:, k].astype(np.int32), prepend=0).astype(np.uint16)
    f["tab"] = tab.T.copy()                       # spaltenweise
    f["zahl"], f["dreiecke"] = f["zahl"].astype(np.uint16), f["dreiecke"].astype(np.uint16)
    if f["idx"].max() < 256:
        f["idx"] = f["idx"].astype(np.uint8)
    schreibe(WEB / "haeuser.bin", f, mass=MASS, z0=Z0, block=BLOCK, spalten=tab.shape[1], bloecke=kopf,
             tore=[[round(float(v), 2) for v in (*(t["a"] - MITTE), *(t["b"] - MITTE), t["w"], t["grund"], t["h"])] for t in tore])
    json.dump(liste + gauben, open(ZWISCHEN / "fassaden.json", "w")); np.save(ZWISCHEN / "wandzeile.npy", np.concatenate(nummern))
    json.dump([[*t["a"], *t["b"], t["w"]] for t in tore], open(ZWISCHEN / "tore.json", "w"))
    print(dict(stat), "Ecken", len(f["x"]), "Dreiecke", len(f["idx"]) // 3, "Blöcke", len(kopf), "größter", max(k["punkte"] for k in kopf))


if __name__ == "__main__":
    main()
