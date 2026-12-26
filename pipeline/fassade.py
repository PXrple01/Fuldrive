"""Bestimmt für jede Hauswand, wie sie aussieht: Stoff, Farben, Sockel und eine Liste aller Fenster, Türen, Tore, Schaufenster und Balkone.

Quellen der Reihe nach: 1. Straßenfotos genau dieser Wand, 2. andere fotografierte Wände desselben Hauses, 3. ähnliche Häuser aus der Nachbarschaft.
Ergebnis: web/daten/fassaden.bin (Listen für die Grafikkarte) und zwischen/fassade.pkl (dieselben Angaben für die nächsten Schritte)."""
import json, pickle, sys, time, zlib
from collections import defaultdict
from datetime import datetime, timezone
import numpy as np
from scipy.spatial import cKDTree
from gebiet import *
from packen import schreibe

PLATT, WOHNEN, MODERN, BUERO, KIRCHE, HALLE, GARAGE, ALTBAU = range(8)
FENSTER, TUER, LADEN, TOR, BALKON, KFENSTER, BOGENTOR = range(7)
# Merkmale einzelner Teile
KLAPP, KEINROLLO, EINFASSUNG, BANK, BOGEN, MARKISE, VORDACH, GITTER = (1 << i for i in range(8))
# Merkmale der ganzen Wand
UEBERSTAND, ECKSTEINE, TRAUFGESIMS, STOCKGESIMS, FACHWERK = 2, 4, 8, 16, 32
STOFFE = ("putz", "putz_rau", "klinker", "backstein", "sandstein", "quader", "bruchstein", "mauer", "bretter", "wellblech", "schiefer", "platten", "glas")
STOFF = {n: i for i, n in enumerate(STOFFE)}
# Farben von Rahmen, Türen und Rollläden: dieselbe Liste wie PALETTE in web/js/haeuser.js
PALETTE = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in ("f1f1ee", "e6dfcb", "c3c6c6", "8b9092", "3a3f44", "3b2a20", "6b4629", "a87545", "3f5c46", "3d5674", "8c3a30", "a9c6ae", "24392e", "d9b64c", "5b2328", "cdbb98")], float)
WEISS, CREME, HELLGRAU, GRAU, ANTHRAZIT, DUNKELBRAUN, BRAUN, HOLZ, GRUEN, BLAU, ROT, MINT, DUNKELGRUEN, GELB, WEINROT, SAND = range(16)
RGB = lambda h: np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
GRUND = {                                          # falls weder ein Foto noch ein Nachbar etwas verrät
    ALTBAU: ["e4d7bb", "dcc594", "d2b172", "e8e1d2", "d3bfa0", "d9b096", "c6c9b9", "d5d0c6", "dfc4ab"], WOHNEN: ["e8e6df", "e3dbca", "dfd3b7", "dad9d4", "d0cdc6", "e1d6c0", "d6c6a5", "e0caB4", "eae8e2"],
    MODERN: ["e9e9e6", "d9d9d6", "cccdcb", "e3e1db", "c6cacb", "dcd4c7", "b9bdbf"], BUERO: ["d0d1cf", "c0c3c4", "dbdad5", "b0b5b8", "cfc8bb"], HALLE: ["c4c8ca", "b3babf", "d6d9d9", "a0aab1", "d0cdc3"],
    GARAGE: ["cdcac2", "bfbbb1", "d9d6ce", "c6c6c1"], KIRCHE: ["cbb48a", "bf9f7c", "dcd2bc"], PLATT: ["d6d2c8", "c9c4ba", "dedad0"]}
FESTE = {                                          # bekannte Gebäude, von Fotos abgelesen: Wand, Einfassung, Stoff
    "Dom und": ("cdb08a", "b8946f", "quader"), "Stadtpfarrkirche": ("e2d9c6", "a86f58", "putz"), "Stadtschloss": ("e2c88f", "a3866a", "putz"), "Michaelskirche": ("b09a80", "9a8469", "bruchstein"), "(1:Bahnhof)": ("e6c35a", "e9e4d6", "putz")}
kurz = lambda *a: zlib.crc32(repr(a).encode())      # feste "Zufallszahl"


def sonnenstand(t):
    """Himmelsrichtung und Höhe der Sonne über Fulda zu den Zeiten t (Sekunden seit 1970)"""
    d = np.asarray(t, float) / 86400 - 10957.5; r = np.radians; g = r((357.529 + .98560028 * d) % 360); L = r((280.459 + .98564736 * d) % 360 + 1.915 * np.sin(g) + .02 * np.sin(2 * g)); e = r(23.439)
    ra, de = np.arctan2(np.cos(e) * np.sin(L), np.cos(L)), np.arcsin(np.sin(e) * np.sin(L)); H = r((18.697374558 + 24.06570982441908 * d) % 24 * 15 + 9.68) - ra; b = r(50.555)
    return np.degrees(np.arctan2(-np.sin(H), np.tan(de) * np.cos(b) - np.sin(b) * np.cos(H))) % 360, np.degrees(np.arcsin(np.sin(b) * np.sin(de) + np.cos(b) * np.cos(de) * np.cos(H)))


FARBTON = {"white": (.76, .75, .71), "light grey": (.60, .595, .575), "dark grey": (.17, .175, .18), "beige": (.62, .53, .40), "yellow": (.70, .52, .21), "orange": (.60, .30, .12), "red": (.42, .12, .09), "dark red": (.25, .065, .05), "brown": (.25, .16, .10), "pink": (.66, .41, .36), "green": (.38, .47, .28), "blue": (.31, .42, .60), "black": (.06, .06, .065)}


def farbton(walls, C, gruen):
    """Welche Farbe würde ein Mensch nennen? Das Bild-Netz lässt sich von Schatten und blauem Licht weniger täuschen als eine Messung. Zurück: mittlere Farbe oder None"""
    s = np.zeros(3); g = 0
    for w, gw in walls:
        for rang, _, r in C.get(w, ())[:2]:
            q = gw * (.6 if rang else 1) * r["sicht"]["wand"]; g += q; t = dict(r["farbe"]); t["green"] *= 1 if gruen else .05; m = sum(t.values()) or 1; s += q * sum(v / m * np.log(FARBTON[k]) for k, v in t.items())
    return np.sqrt(np.exp(s / g)) * 255 if g > 0 else None


def glaubhaft(c, wand, tiefst):
    """Farben am Boden sind oft durch Hecken und Schatten verfälscht: Grünes verwerfen, zu Dunkles aufhellen"""
    if c is None or c[1] > max(c[0], c[2]) * 1.02 and c[1] - min(c[0], c[2]) > 9: return None
    h, m = hell(c), max(.075, hell(wand) * tiefst); c = np.asarray(c, float) * (np.sqrt(m / h) if h < m else 1); g = c.mean(); return np.clip(g + (c - g) * .9, 0, 245)


def normiere(E, FA, P, C):
    """Fotos sind mal hell, mal dunkel, im Schatten blau. Verglichen wird deshalb jede Wand mit den Wänden, die dieselbe Kamera in denselben Minuten sah.
    Zurück: Funktion (Wand, Farbe im Foto BGR) → Eigenfarbe RGB 0–255, wie das Spiel sie braucht"""
    W = [w for w, e in E.items() if (e.get("oben") or e.get("unten")) and e["sicht"] > .3]; zeit = np.array([datetime.fromisoformat(P[E[w]["foto"]]["t"]).timestamp() for w in W]); az, ho = sonnenstand(zeit)
    n = np.array([[FA[w]["nx"], FA[w]["ny"]] for w in W]); ein = np.cos(np.radians(ho)) * (n[:, 0] * np.sin(np.radians(az)) + n[:, 1] * np.cos(np.radians(az))); wer = np.array([P[E[w]["foto"]]["wer"][0] for w in W]); klasse = ((ein > .12) & (ho > 4)).astype(int)
    lin = np.array([(np.array(E[w].get("oben") or E[w]["unten"])[::-1] / 255) ** 2.2 for w in W]) + .002; Y = lin @ (.3, .59, .11); faktor = np.zeros((len(W), 3)); info = {}
    for q in set(wer):
        for k in (0, 1):
            i = np.flatnonzero((wer == q) & (klasse == k)); i = i[np.argsort(zeit[i])]
            if len(i) < 20: i = np.flatnonzero(wer == q); i = i[np.argsort(zeit[i])]
            m = np.median(np.log(Y[i])); rot, blau = np.median(lin[i, 0] / lin[i, 1]), np.median(lin[i, 2] / lin[i, 1]); info[q, k] = (len(i), round(float(np.exp(m)), 3), round(float(rot), 3), round(float(blau), 3))
            for a, j in enumerate(i):
                if klasse[j] != k and len(i) >= 20: continue
                u = i[max(0, a - 14):a + 15]; u = u[np.abs(zeit[u] - zeit[j]) < 300]; ort = (np.median(np.log(Y[u])) * len(u) + m * 7) / (len(u) + 7); r2, b2 = np.median(lin[u, 0] / lin[u, 1]), np.median(lin[u, 2] / lin[u, 1]); g = .35 * len(u) / (len(u) + 12); faktor[j] = [np.exp(ort), rot ** (1 - g) * r2 ** g, blau ** (1 - g) * b2 ** g]
    F = {w: faktor[i] for i, w in enumerate(W)}; print("Belichtung je Kamera (0 Schatten, 1 Sonne): Anzahl, Helligkeit, Rot/Grün, Blau/Grün", info)

    blau_echt = lambda w: any(q[2]["farbe"]["blue"] > .45 for q in C.get(w, ())[:1])

    def eigen(w, bgr):
        if bgr is None or w not in F: return None
        y, r, b = F[w]; c = (np.array(bgr[::-1]) / 255) ** 2.2 + .002; h = float(c @ (.3, .59, .11)); q = np.array([c[0] / c[1] / r * 1.055, 1, c[2] / c[1] / b * .885]) ** .92; q[2] = q[2] if q[2] < .96 else .96 + (q[2] - .96) * (1 if blau_echt(w) else .3); A = .64 * (h / y) ** .84; q = q * A / float(q @ (.3, .59, .11)); q = np.where(q > .6, .6 + .32 * (1 - np.exp(-(q - .6) / .32)), q); return np.sqrt(np.clip(q, .012, .90)) * 255
    return eigen


hell = lambda c: float((np.asarray(c, float) / 255) ** 2 @ (.3, .59, .11))                    # Rückstrahlung 0…1
def abstand(a, b):
    """Wie verschieden sind zwei Farben (Helligkeit und Ton)? 0 = gleich, ab .15 sieht man es deutlich"""
    a, b = (np.asarray(q, float) / 255 + .02 for q in (a, b)); d = 2 * np.log(a / b); return float(np.abs(d).max())


def gewichtet(werte, g):
    a = np.array(werte, float); g = np.asarray(g, float); aus = []
    for k in range(a.shape[1]): o = np.argsort(a[:, k]); c = np.cumsum(g[o]); aus.append(a[o[np.searchsorted(c, c[-1] / 2)], k])
    return np.array(aus)


def grenze(pr, von, bis, unten, oben):
    """Sucht im Farbprofil die Höhe, an der sich die Wandfarbe ändert. Zurück: (Höhe, Farbe darunter, Farbe darüber, Stärke) oder None"""
    a = np.array(pr, float)
    if len(a) < 8: return None
    z = a[:, 0] / 10 + .05; L = 2.2 * np.log(a[:, 1:] / 255 + .02); best = None
    for s in np.arange(von, bis, .1):
        u, o = L[(z < s) & (z > s - unten)], L[(z >= s) & (z < s + oben)]
        if len(u) < 2 or len(o) < 4: continue
        mu, mo = np.median(u, 0), np.median(o, 0); d = np.abs(mu - mo).max(); q = d - 1.3 * (np.abs(u - mu).mean() + np.abs(o - mo).mean())
        if d > .24 and q > .08 and (best is None or q > best[3]): best = (float(s), a[(z < s) & (z > s - unten), 1:], a[(z >= s) & (z < s + oben), 1:], float(q))
    return best and (best[0], np.median(best[1], 0).tolist(), np.median(best[2], 0).tolist(), best[3])


def holzton(c, dunkel=False):
    """Nächste Farbe der Palette (für Türen, Rahmen, Balkone)"""
    q = (np.asarray(c, float) / 255) ** 2; p = (PALETTE / 255) ** 2; d = np.abs(np.log(p + .03) - np.log(q + .03)) @ (.3, .4, .3) + 1.2 * np.abs((p[:, 0] - p[:, 2]) / (p.sum(1) + .05) - (q[0] - q[2]) / (q.sum() + .05)) + .8 * np.abs((p[:, 1] * 2 - p[:, 0] - p[:, 2]) / (p.sum(1) + .05) - (2 * q[1] - q[0] - q[2]) / (q.sum() + .05)); d[MINT] = 9; return int(d.argmin())      # Mint gibt es nur an von Hand beschriebenen Häusern


# ---------- Was die Fotos über ein Haus verraten ----------

# Von Hand an den Fotos ausgewählt (Nummern der Wände): echtes Fachwerk, davon nur im Giebel, mit Ziegeln ausgefacht, Holzverkleidung
FACHWERK_WAND = {3793, 3740, 5149, 80608, 1806, 3165, 2974, 3477, 2968, 1867, 4002, 80405, 1804, 3741, 110207, 3997, 143673, 561, 143931, 23565, 143809, 79805, 49407, 34333, 176664, 3598, 7823, 80274, 178656, 110198, 69427, 5183, 110209, 3207, 3808, 7079,
                 79751, 23930, 563, 69424, 80869, 177399, 80698, 68513, 49411, 24169, 112725, 34618, 79680, 100051, 26152, 69426, 178509, 82894}
NUR_GIEBEL, ZIEGELFACH, BRUCHFUSS = {3598, 26152, 178509, 82894, 100051}, {23565, 80274, 178656, 24169}, {5183, 23930}
HOLZ_WAND = {99674, 79683, 176415, 113096, 113097, 13308, 130489, 113093, 173406, 120829, 126508, 50208, 24215, 7547, 126811}


def stoff_von(walls, C, FA, farbe, typ):
    """Mauerwerk aus den Bild-Bewertungen aller Fotos des Hauses, mit der Farbe auf Plausibilität geprüft"""
    if any(w in FACHWERK_WAND for w, _ in walls): return "fachwerk", 1.0
    if any(w in HOLZ_WAND for w, _ in walls): return "bretter", 1.0
    s = defaultdict(float); g = 0
    for w, gw in walls:
        for rang, _, r in C.get(w, ())[:2]:
            q = gw * (.6 if rang else 1) * r["sicht"]["wand"]; g += q
            for k, v in r["stoff"].items(): s[k] += v * q
    if g <= 0: return "putz", 0.0
    s = {k: v / g for k, v in s.items()}; n = max(s, key=s.get); p = s[n]; h = hell(farbe); rot = (farbe[0] - farbe[2]) / 255
    if n == "klinker": n = "putz" if p < .55 or h > .5 or (rot < .06 and h > .33) else "backstein" if rot > .24 and h > .13 else "klinker"
    elif n == "sandstein": n = "putz" if p < .62 or h > .62 else "sandstein" if rot > .22 else "quader"
    elif n == "bruchstein": n = "bruchstein" if p > .6 and h < .5 else "putz"
    elif n == "fachwerk": n = "putz"
    elif n == "holz": n = "bretter" if p > .6 and h < .55 else "putz"
    elif n == "blech": n = "wellblech" if p > .7 and typ in (HALLE, BUERO, PLATT, MODERN) else "putz"
    elif n == "platten": n = "platten" if p > .6 and typ in (BUERO, MODERN, HALLE) else "putz"
    elif n == "schiefer": n = "putz"               # erkennt das Netz nicht zuverlässig
    elif n == "glas": n = "glas" if p > .75 and typ in (BUERO, MODERN, HALLE) and max(FA[w]["b"] for w, _ in walls) > 7 else "putz"
    return n, p


def balken(W, FA):
    """Ist es wirklich Fachwerk? Dann wechseln sich auf der Wand dunkle Balken und helle Felder ab; durchgehend dunkel heißt Holzverkleidung"""
    import cv2
    aus = []
    for w in W[:3]:
        b, pm = wandbild(w)
        if b is None: continue
        f = FA[w]; g = cv2.GaussianBlur(b, (0, 0), pm * .02).mean(2); i0, i1, j0, j1 = [int(q * pm) for q in (.8 + f["h"] - f["t"] + .4, .8 + f["h"] - max(1.6, f["t"] * .35), .9, .3 + f["b"])]; g = g[max(0, i0):i1, max(0, j0):j1]
        if g.size < 400: continue
        z = np.zeros(g.shape, np.uint8); m = np.percentile(g, 85); dunkel = (g < m * .5).mean(); hell_ = (g > m * .78).mean(); kanten = np.abs(np.diff((g < m * .62).astype(int), axis=1)).sum() / g.shape[0] / f["b"]; q = g.astype(np.float32); gx, gy = cv2.Sobel(q, cv2.CV_32F, 1, 0), cv2.Sobel(q, cv2.CV_32F, 0, 1); st = np.hypot(gx, gy); wi = np.degrees(np.arctan2(gy, gx)) % 90; gerade = float(st[(st > np.percentile(st, 70)) & ((wi < 9) | (wi > 81))].sum() / max(1, st[st > np.percentile(st, 70)].sum())); aus.append((dunkel, hell_, kanten, gerade))
    if not aus: return "putz"
    d, h, k, ge = np.median(np.array(aus), 0); return "fachwerk" if .10 < d < .60 and h > .22 and k > .75 and ge > .46 else "bretter" if h < .3 and m < 95 else "putz"


def wandbild(w):
    """Das gerade Foto einer Wand aus foto_wand.py: (Bild, Bildpunkte je Meter)"""
    import cv2
    global NETZ
    if "NETZ" not in globals(): NETZ = {(e[0], e[1]): e for e in json.load(open(ZWISCHEN / "fassade_netz.json"))}
    e = NETZ.get((w, FOTO.get(w)))
    if not e: return None, 0
    with open(ZWISCHEN / "fassade_netz.bin", "rb") as d: d.seek(e[5]); return cv2.imdecode(np.frombuffer(d.read(e[6]), np.uint8), 1), e[2]


def teilungen(E, walls):
    """Fensterteilung je Größenklasse (Breite schmal/normal/breit/sehr breit): Mittelpfosten, Drittel, Oberlicht"""
    s = defaultdict(list)
    for w, _ in walls:
        for b, h, n, mi, dr, ob, wo, rahmen in E[w].get("teilung") or (): s[0 if b < .85 else 1 if b < 1.45 else 2 if b < 2.2 else 3].append((min(n, 6), mi, dr, ob, wo, rahmen, h))
    return {k: np.average(np.array(v)[:, 1:], axis=0, weights=np.array(v)[:, 0]) for k, v in s.items()}


def teil_von(b, h, t, typ, z):
    """Nummer der Fensterteilung (siehe fenster() in haeuser.js) aus Messung und Größe"""
    k = 0 if b < .85 else 1 if b < 1.45 else 2 if b < 2.2 else 3; m = t.get(k) if t else None; hoch = h > 1.55
    if m is not None and m[4] > .12:                # helle Rahmen: die Teilung ist im Foto zu sehen
        mitte, drittel, quer = m[0] > .16, m[1] > .14 and m[1] > m[0], m[2] > .22 and .2 < m[3] < .45
        if drittel: return 2
        if mitte: return 3 if quer and hoch else 1
        if k >= 2: return 0 if b < 1.9 else 1
        return 3 if quer and hoch and b > .9 else 0
    if b < .85: return 0
    if b < 1.5: return (3 if z % 3 == 0 and hoch else 1) if typ == ALTBAU else 1 if z % 5 < 3 else 0
    return 1 if b < 2.0 else 2 if b < 3.2 else 8


def stil_aus_fotos(hid, walls, E, C, FA, eigen, typ):
    """Fasst alle fotografierten Wände eines Hauses zusammen"""
    g = [w[1] for w in walls]; st = dict(typ=typ, foto=True); farben = [(eigen(w, E[w].get("oben") or E[w].get("unten")), gw) for w, gw in walls]; farben = [(c, q) for c, q in farben if c is not None]
    if not farben: return None
    st["wand"] = gewichtet([c for c, _ in farben], [q for _, q in farben]); c_ = st["wand"]; ton = farbton(walls, C, c_[1] > c_[0] * .995 and c_[1] > c_[2] * 1.03); misch = lambda c: c if ton is None else np.exp(.66 * np.log(np.asarray(c) + 2) + .34 * np.log(ton + 2)) - 2; st["wand"] = misch(st["wand"]); st["stoff"], st["sicher"] = stoff_von(walls, C, FA, st["wand"], typ)
    sch = [(r["schmuck"]["gruenderzeit"] + r["schmuck"]["barock"], gw) for w, gw in walls for _, _, r in C.get(w, ())[:1]]; st["schmuck"] = float(np.average([a for a, _ in sch], weights=[b for _, b in sch])) if sch else 0.0
    # Sockel und Erdgeschoss
    so, eg = [], []
    for w, gw in walls:
        pr = E[w].get("profil") or (); q = grenze(pr, .2, 1.75, .8, 1.0); f = FA[w]
        if q: so.append((q[0] + f["z"], q[3] * gw, eigen(w, q[1]), q[0]))
        q = grenze(pr, 2.3, 5.0, 1.4, 1.2)
        if q and f["t"] > q[0] + 1.6: eg.append((q[0] + f["z"], q[3] * gw, eigen(w, q[1]), eigen(w, q[2])))
    if so:
        so = [(*q[:2], glaubhaft(q[2], st["wand"], .36), q[3]) for q in so]; so = [q for q in so if q[2] is not None]
        if so: a = max(so, key=lambda q: q[1]); st["sockel_z"], st["sockel"], st["sockel_rel"] = a[0], a[2], a[3]
    if eg:
        a = max(eg, key=lambda q: q[1])
        u = glaubhaft(a[2], st["wand"], .22)
        if u is not None and a[3] is not None and abstand(u, a[3]) > .28: st["eg_z"], st["eg"] = a[0], u; st["wand"] = misch(a[3]) if abstand(a[3], st["wand"]) < .5 else st["wand"]
    if st["stoff"] == "fachwerk":
        alle = {w for w, _ in walls}; st["gefach"] = "backstein" if alle & ZIEGELFACH else "putz"
        if alle & NUR_GIEBEL: w = next(iter(alle & NUR_GIEBEL)); st["eg_z"], st["eg"] = FA[w]["z"] + FA[w]["t"] - .1, st["wand"]
        if alle & BRUCHFUSS: st["egstoff"] = "bruchstein"
    # Einfassungen, Klappläden, Rahmen, Tür
    r = [(eigen(w, E[w].get("ring")), gw) for w, gw in walls if E[w].get("ring")]; r = [q for q in r if q[0] is not None]
    if r:
        c = gewichtet([q[0] for q in r], [q[1] for q in r])
        if abstand(c, st["wand"]) > .20 and st["stoff"] != "platten" and typ not in (HALLE, GARAGE): st["ring"] = c
    el = [q for w, _ in walls for q in E[w]["el"] if q[4] == FENSTER and q[6]]; st["klapp"] = bool(el) and np.mean([q[7] for q in el]) > .3
    l = [eigen(w, E[w].get("laeden")) for w, _ in walls]; l = [q for q in l if q is not None]; st["laeden"] = l[0] if l and st["klapp"] else None
    ra = [(eigen(w, E[w]["rahmen"]), gw) for w, gw in walls if E[w].get("rahmen")]; ra = [q for q in ra if q[0] is not None]; t = st["teil"] = teilungen(E, walls)
    if ra:
        c = gewichtet([q[0] for q in ra], [q[1] for q in ra]); h = hell(c); kontrast = np.mean([v[4] for v in t.values()]) if t else 0; warm = (c[0] - c[2]) / (c.sum() + 1) * 3
        st["rahmen"] = WEISS if kontrast > .2 or h > .32 else (BRAUN if warm > .28 else DUNKELBRAUN if warm > .12 and h < .1 else ANTHRAZIT if h < .12 else GRAU) if kontrast < .08 and h < .2 else WEISS
    tu = [eigen(w, E[w].get("tuer")) for w, _ in walls]; tu = [q for q in tu if q is not None]; st["tuer"] = holzton(tu[0]) if tu else None
    # Geschosse (Höhe über dem Meer), Fenstermaße, Achsabstand
    z = sorted((q[2] + FA[w]["z"], q[3] + FA[w]["z"], q[1] - q[0]) for w, _ in walls for q in E[w]["el"] if q[4] == FENSTER and q[6] and q[3] - q[2] > .75 and q[1] - q[0] > .45); ge = []
    for a, b, br in sorted(z, key=lambda q: q[0] + q[1]):
        if ge and (a + b) / 2 - np.mean([(q[0] + q[1]) / 2 for q in ge[-1]]) < 1.25: ge[-1].append((a, b, br))
        else: ge.append([(a, b, br)])
    st["geschosse"] = [(*np.median(np.array(q), 0), len(q)) for q in ge if len(q) > 1 or len(z) < 5]
    d = []
    for w, _ in walls:
        reihen = defaultdict(list)
        for q in E[w]["el"]:
            if q[4] == FENSTER: reihen[round(q[3], 1)].append((q[0] + q[1]) / 2)
        for q in reihen.values(): d += np.diff(sorted(q)).tolist()
    d = [q for q in d if 1.3 < q < 6]; st["takt"] = float(np.clip(np.median(d), 1.7, 4.6)) if len(d) > 1 else None
    return st


# ---------- Listen für einzelne Wände ----------

def dachkante(f, u): return f["l"] + (f["h"] - f["l"]) * u / max(f["f"], .01) if u < f["f"] else f["h"] + (f["r"] - f["h"]) * min(1, (u - f["f"]) / max(f["b"] - f["f"], .01))


class Teil:
    __slots__ = ("x", "b", "y", "h", "art", "teil", "zu", "merk", "c1", "c2")
    def __init__(s, x, b, y, h, art, teil=0, zu=0, merk=0, c1=0, c2=0): s.x, s.b, s.y, s.h, s.art, s.teil, s.zu, s.merk, s.c1, s.c2 = x, b, y, h, art, teil, zu, merk, c1, c2


def frei(f, t, luft=.12):
    """Passt das Teil unter die Dachkante und ist es nicht vom Nachbarhaus verdeckt?"""
    if t.x < .1 or t.x + t.b > f["b"] - .1 or t.y + t.h > min(dachkante(f, t.x), dachkante(f, t.x + t.b)) - luft: return False
    return not any(t.x - .1 < u < t.x + t.b + .1 and h > t.y + .1 for u, h in f["nb"])


def fenster_teil(st, x, b, y, h, z, zu=0, klapp=None):
    klapp = st.get("klapp") if klapp is None else klapp; typ = st["typ"]; ring = st.get("ring") is not None
    m = (KLAPP if klapp and b < 1.7 and h > .9 else 0) | (EINFASSUNG if ring and h > .7 else 0) | (BANK if h > .55 else 0) | (KEINROLLO if typ == ALTBAU and st["alt"] and not zu or typ in (HALLE,) or h < .6 or klapp else 0)
    return Teil(x, b, y, h, FENSTER, teil_von(b, h, st.get("teil"), typ, z) if typ not in (BUERO, HALLE) else (6 if b < 1.7 else 1 if b < 2.6 else 8), zu, m, st["rahmen"], st["rollo"])


def tuer_teil(st, x, b, h, z, glas=None):
    if glas is None: glas = .8 if st["typ"] in (BUERO, MODERN) and z % 3 else .2
    return Teil(x, b, 0, h, TUER, 2 if glas > .55 else 3 if st["alt"] else 1 if z % 2 else 0, 0, (EINFASSUNG if st.get("ring") is not None else 0) | (VORDACH if not st["alt"] and z % 7 < 5 else 0), st["tuer"])


def balkonbild(w, f, x0, x1, y0, y1):
    """Art und Farbe eines Balkongeländers aus dem Foto: (1 Stäbe / 2 geschlossen, Farbe der Palette)"""
    import cv2
    b, pm = wandbild(w)
    if b is None: return None
    H = .8 + f["h"]; c = b[max(0, int((H - y1 + .08) * pm)):int((H - y0 - .15) * pm), max(0, int((.3 + x0 + .1) * pm)):int((.3 + x1 - .1) * pm)]
    if c.size < 200: return None
    c = c.astype(np.float32); g = c.mean(2); k = np.abs(np.diff(g, axis=1)).mean() / (g.mean() + 8); q = np.median(c.reshape(-1, 3), 0)[::-1] if k < .16 else np.percentile(c.reshape(-1, 3), 68, 0)[::-1]; q = EIGEN(w, q.tolist())
    return None if q is None else (1 if k > .11 else 2, holzton(q))


def aus_foto(w, f, e, st, laden):
    """Teile einer fotografierten Wand"""
    aus = []; z0 = kurz(f["id"], round(f["x"], 1))
    for i, (x0, x1, y0, y1, art, ro, sicher, lad) in enumerate(sorted(e["el"], key=lambda q: q[4] != TUER)):
        b, h, z = x1 - x0, y1 - y0, kurz(z0, i)
        if art == BALKON: continue
        if art == LADEN:
            if not laden and (st["typ"] in (WOHNEN, GARAGE) or h < 1.9): art = TOR if b > 1.9 and h > 1.7 and y0 < .5 else -1       # parkende Autos sehen aus wie Schaufenster
            elif y0 < .7: h += y0 - .05; y0 = .05
        if art == TOR and not 1.9 < b < 7: continue
        if art < 0 or any(x0 < q.x + q.b + .02 and x1 > q.x - .02 and y0 < q.y + q.h + .02 and y1 > q.y - .02 for q in aus): continue
        if art == FENSTER:
            if y0 < .35 and h > 1.85: t = tuer_teil(st, x0, b, y1, z, .9)
            elif b > 3.4 and st["typ"] not in (BUERO, HALLE) and h < 2.2:                                                   # sehr breite Bänder sind mehrere Fenster nebeneinander
                n = max(2, round(b / 1.6)); aus += [fenster_teil(st, x0 + j * b / n, b / n - .08, y0, h, z, int(ro * 100) | 128) for j in range(n)]; continue
            else: t = fenster_teil(st, x0, b, y0, h, z, int(min(ro, 1) * 100) | 128 if sicher else 0, bool(lad) if sicher and st.get("klapp") is False else None)
        elif art == TUER: t = tuer_teil(st, x0, b, y1, z, ro if ro else None)
        elif art == LADEN: t = Teil(x0, b, y0, h, LADEN, z % 3, 0, MARKISE if z % 10 < 3 and b > 1.6 else 0, st["rahmen"] if st["rahmen"] != WEISS or z % 2 else ANTHRAZIT)
        elif art == TOR: t = Teil(x0, b, 0, y1, TOR, z % 3, 0, 0, [WEISS, WEISS, HELLGRAU, BRAUN, ANTHRAZIT, CREME][z % 6])
        aus.append(t)
    # Balkone nur dort, wo dahinter eine Tür oder ein Fenster über das Geländer schaut; schmale sind Gitter vor bodentiefen Fenstern
    for x0, x1, y0, y1, art, *_ in e["el"]:
        if art != BALKON or st["typ"] in (GARAGE, HALLE, KIRCHE) or y1 > min(dachkante(f, x0), dachkante(f, x1)) - .8 or y1 - y0 > 2.3: continue
        b = x1 - x0; hinten = [t for t in aus if t.art == FENSTER and min(x1, t.x + t.b) - max(x0, t.x) > .5 * min(b, t.b) and t.y < y1 + .5 and t.y + t.h > y1 + .5]
        if not hinten or any(t.art == BALKON and t.x < x1 and t.x + t.b > x0 and abs(t.y + t.h - y1) < 1.6 for t in aus): continue
        breit = max(hinten, key=lambda t: t.b); unten = max(.1, y1 - 1.0)
        for t in (hinten if b < 2.6 and b < breit.b * 1.35 + .3 else [breit]):
            if t.y > unten + .06: t.h += t.y - unten - .04; t.y = unten + .04
        if b < 2.6 and b < breit.b * 1.35 + .3:
            for t in hinten: t.merk = (t.merk | GITTER) & ~BANK
        elif b < 9: breit.merk &= ~BANK; art_, farbe_ = balkonbild(w, f, x0, x1, unten, y1) or st["balkon"]; aus.append(Teil(x0, b, unten, 1.02, BALKON, art_, 0, 0, farbe_))
    return aus


def geschosse(f, st):
    """Unter- und Oberkante der Fensterreihen über dem Wandfuß"""
    if st.get("geschosse") and st.get("eigen"):
        g = [(a - f["z"], b - f["z"], br) for a, b, br, n in st["geschosse"]]; d = np.diff([q[0] for q in g]); d = d[(d > 2.2) & (d < 4.6)]; stock = float(np.median(d)) if len(d) else 2.85
        while g and g[0][0] - stock > .55 and len(g) < 20: g.insert(0, (g[0][0] - stock, g[0][1] - stock, g[0][2]))
        while g and g[-1][1] + stock < f["h"] - .3 and len(g) < 20: g.append((g[-1][0] + stock, g[-1][1] + stock, g[-1][2]))
        return [q for q in g if q[0] > .25 and q[1] < f["h"] - .15]
    typ, t = st["typ"], f["t"]; n = f["stock"] or max(1, round((t - .35) / {ALTBAU: 3.15, BUERO: 3.4}.get(typ, 2.8))); hoch = t - .45; gh = hoch / n
    if gh > 4.4: n = max(1, round(hoch / 3.3)); gh = hoch / n
    if gh < 2.3: n = max(1, int(hoch / 2.45)); gh = hoch / n
    b, h, br = st["mass"]; h = min(h, gh * .62); br = min(br, gh - h - .3); aus = [(i * gh + .2 + br, i * gh + .2 + br + h, b) for i in range(n)]; i = n
    while i * gh + .2 + br + h * .85 < f["h"] - .5: aus.append((i * gh + .1 + br, i * gh + .1 + br + h * .85, b)); i += 1           # Fenster im Giebel
    return aus


def aus_regel(f, st, laden, braucht_tuer, garage):
    """Teile einer Wand ohne Foto, im Stil des Hauses"""
    typ, B, T = st["typ"], f["b"], f["t"]; z = kurz(f["id"], round(f["x"], 1), round(f["y"], 1)); strasse = f["weg"] < 11; aus = []
    if f["dach_nur"]: return aus
    if typ == GARAGE or garage:
        if garage and T > 1.9 and B > 2.2:
            n = max(1, int((B - .3) / 3.0)); b = min(2.5 if n > 1 or B < 4.6 else 4.2, B / n - .35)
            for i in range(n): aus.append(Teil((i + .5) * B / n - b / 2, b, 0, min(2.12, T - .25), TOR, z % 3, 0, 0, [WEISS, HELLGRAU, WEISS, BRAUN, GRAU, CREME, ANTHRAZIT][(z // 7) % 7]))
        return [t for t in aus if frei(f, t, .05)]
    if B < 1.9 or T < 2.1 or typ == PLATT: return aus
    if typ == KIRCHE:
        n = int(B // 4.6); b, h, y = 1.35, max(1.5, T * .5), T * .27
        return [t for t in (Teil((i + .5) * B / n - b / 2, b, y, h, KFENSTER, 0, 0, EINFASSUNG, ANTHRAZIT) for i in range(n)) if frei(f, t)]
    if typ == HALLE:
        n = max(1, round(B / 5)); tor = strasse and B > 7
        for i in range(n):
            x = (i + .5) * B / n
            if tor and i % 3 == z % 3: aus.append(Teil(x - 1.75, 3.5, 0, min(3.9, T - .6), TOR, 0, 0, 0, [HELLGRAU, GRAU, WEISS, BLAU][z % 4]))
            elif kurz(z, i) % 3: aus.append(Teil(x - B / n * .36, B / n * .72, max(1.5, T - 2.0), 1.0, FENSTER, 8, 0, KEINROLLO, HELLGRAU))
        return [t for t in aus if frei(f, t)]
    takt = (st.get("takt") or {ALTBAU: 2.4, WOHNEN: 2.9, MODERN: 3.1, BUERO: 2.6}[typ]) * (1.0 if strasse else 1.12); n = int((B - .9) / takt + .4)
    if n < 1: n = 1 if B > 2.4 and z % 3 else 0
    if n < 1: return aus
    giebel = f["h"] - T > 1.5; dichte = 1.0 if strasse else .8 if not giebel else .66; an = [kurz(z, i, "s") % 100 < dichte * 100 for i in range(n)]
    if not any(an): an[z % n] = True
    if giebel and n > 1 and all(an) and not strasse: an[z % n] = False
    G = geschosse(f, st); tuer = braucht_tuer and G and T > 2.3; tx = z % n if tuer else -1; mitte = [(i + .5) * (B - .9) / n + .45 for i in range(n)]
    for k, (y0, y1, b) in enumerate(G):
        h = y1 - y0; b = min(b, (B - .9) / n - .5) if n > 1 else min(b, B - .7)
        if b < .5: continue
        for i, x in enumerate(mitte):
            if not an[i] or i == tx and y0 < 2.2: continue
            if laden and y0 < 2.4: continue
            t = fenster_teil(st, x - b / 2, b, y0, h, kurz(z, k, i)); klein = not strasse and kurz(z, i, "bad") % 6 == 0
            if klein: t = fenster_teil(st, x - .35, .7, y0 + h * .35, h * .65, 0, klapp=False)
            if y0 + h > dachkante(f, min(max(x - b / 2, 0), B)) - .2 or y0 + h > dachkante(f, x + b / 2) - .2: continue
            if frei(f, t): aus.append(t)
    if giebel and G and not any(t.y > T - .8 for t in aus):                                                                  # Dachgeschoss: Fenster in die Mitte des Giebels
        y0, y1, b = G[-1]; stock = 2.7; y = y0 + (stock if y1 < T + .4 else 0); h = min(1.2, f["h"] - y - 1.0)
        if h > .7:
            for x in ((f["f"],) if f["h"] - T < 4.2 or B < 7 else (f["f"] - 1.0, f["f"] + 1.0)):
                t = fenster_teil(st, x - .5, 1.0, y, h, z)
                if frei(f, t): aus.append(t)
    if laden:                                                                                                               # Ladenfront: Schaufenster mit einer Glastür dazwischen
        n = max(1, round((B - .5) / 3.3)); q = (B - .5) / n; h = min(2.75, (min(q2[0] for q2 in G if q2[0] > 2.4) if any(q2[0] > 2.4 for q2 in G) else T) - .75)
        if h > 1.9:
            for i in range(n):
                x = .25 + i * q
                if i == z % n: aus.append(Teil(x + q / 2 - .5, 1.0, 0, min(h, 2.4), TUER, 2, 0, 0, ANTHRAZIT if z % 3 else st["rahmen"])); aus += [Teil(a, b, .05, h, LADEN, z % 3, 0, 0, ANTHRAZIT if z % 3 else st["rahmen"]) for a, b in ((x + .15, q / 2 - .8), (x + q / 2 + .65, q / 2 - .8)) if b > .7]
                else: aus.append(Teil(x + .18, q - .36, .05, h, LADEN, z % 3, 0, MARKISE if z % 10 < 3 else 0, ANTHRAZIT if z % 3 else st["rahmen"]))
            aus = [t for t in aus if frei(f, t, .05)]
    elif tuer:
        b, h = (1.6, 2.4) if typ in (MODERN, BUERO) and B > 9 else (1.1, 2.15) if not st["alt"] else (1.2, 2.5); t = tuer_teil(st, mitte[tx] - b / 2, b, min(h, T - .3), z)
        if frei(f, t): aus.append(t)
    # Mehrfamilienhäuser haben hinten Balkone
    if typ == MODERN and not strasse and len(G) >= 3 and B > 8 and n >= 3 and z % 3:
        for k, (y0, y1, b) in enumerate(G):
            if y0 < 2.4 or y1 > T: continue
            for i in range(1 + z % 2, n - 1, 3):
                x = mitte[i]; t = Teil(x - 1.7, 3.4, y0 - .9, 1.05, BALKON, st["balkon"][0], 0, 0, st["balkon"][1])
                if frei(f, t):
                    aus = [q for q in aus if not (abs(q.x + q.b / 2 - x) < .3 and abs(q.y - y0) < .3)]; aus += [t, Teil(x - .95, 1.9, y0 - .85, y1 - y0 + .85, FENSTER, 1, 0, 0, st["rahmen"], st["rollo"])]
    return aus


def reihen(teile):
    """Ordnet die Teile zu Reihen, in denen sich nichts überdeckt: [(y in cm, [Teile nach x])] von unten nach oben"""
    R = []
    for t in sorted(teile, key=lambda t: (t.y, t.x)):
        for r in R:
            if t.y - r[0] < .9 and all(t.x > q.x + q.b + .05 or t.x + t.b < q.x - .05 for q in r[1]): r[1].append(t); break
        else: R.append([t.y, [t]])
    return [(int(round(y * 100)), sorted(l, key=lambda t: t.x)) for y, l in sorted(R, key=lambda r: r[0])]


# ---------- Hauptprogramm ----------

def gesehen(w, E, C):
    """Zeigt das benutzte Foto wirklich eine Hauswand (und nicht Hecke, Auto oder leeren Platz)? 0…1"""
    for _, pid, r in C.get(w, ()):
        if pid == E[w]["foto"]: return r["sicht"]["wand"]
    return .5


def stile(FA, E, C, P, wahl):
    """Je Haus ein Stil"""
    global FOTO, EIGEN
    FOTO = {w: e["foto"] for w, e in E.items()}; C = {w: sorted(l, key=lambda q: (q[1] != FOTO.get(w), q[0])) for w, l in C.items()}; eigen = EIGEN = normiere(E, FA, P, C); je = defaultdict(list); typ, ort, namen = {}, {}, {}; H = pickle.load(open(ZWISCHEN / "haeuser.pkl", "rb"))
    for w, f in enumerate(FA):
        if not f.get("gaube"): je[f["id"]].append(w)
    for i, l in je.items():
        a = np.array([FA[w]["b"] * FA[w]["h"] for w in l]); t = defaultdict(float)
        for w, q in zip(l, a): t[H[FA[w]["haus"]].get("typ_", FA[w]["typ"])] += q * (1 if FA[w]["typ"] != PLATT else .02)
        typ[i] = max(t, key=t.get); ort[i] = (float(np.mean([FA[w]["x"] for w in l])), float(np.mean([FA[w]["y"] for w in l]))); namen[i] = H[FA[l[0]]["haus"]]["name"] or ""
    S = {}
    for i, l in je.items():
        q = [(w, FA[w]["b"] * FA[w]["h"] * E[w]["sicht"] * (.2 + wahl.get(w, .2))) for w in l if w in E and E[w]["sicht"] > .3 and gesehen(w, E, C) > .4]
        if q:
            s = stil_aus_fotos(i, sorted(q, key=lambda a: -a[1]), E, C, FA, eigen, typ[i])
            if s: s["eigen"] = True; S[i] = s
    print(len(S), "von", len(je), "Häusern mit eigenen Farben aus Fotos")
    # Die übrigen Häuser übernehmen den Stil eines ähnlichen Hauses in der Nähe
    art = lambda t: {PLATT: WOHNEN}.get(t, t); nah = {}
    for t in range(8):
        k = [i for i in S if art(typ[i]) == t]
        if len(k) > 4: nah[t] = (k, cKDTree([ort[i] for i in k]))
    for i in je:
        if i in S: continue
        t = art(typ[i]); z = kurz(i); s = None
        if t in nah:
            k, b = nah[t]; d, j = b.query(ort[i], k=min(7, len(k))); j = [a for a, q in zip(j, d) if q < (90 if t in (WOHNEN, ALTBAU) else 260)]
            if j: s = {k_: v for k_, v in S[k[j[z % len(j)]]].items() if k_ not in ("sockel_z", "eg_z", "eg", "geschosse", "egstoff", "gefach")}; s["stoff"] = "putz" if s["stoff"] in ("fachwerk", "bretter") else s["stoff"]; s["foto"] = False; s["eigen"] = False; s["wand"] = np.clip(s["wand"] * (1 + ((z >> 8) % 9 - 4) * .008), 0, 240)
        if s is None: c = GRUND.get(t, GRUND[WOHNEN]); s = dict(typ=typ[i], wand=RGB(c[z % len(c)]), stoff="wellblech" if t == HALLE and z % 3 else "putz", foto=False, eigen=False)
        S[i] = s
    for i, s in S.items():
        z = kurz(i, "stil"); s["typ"] = t = typ[i]; s["alt"] = np.hypot(ort[i][0] - 547880, ort[i][1] - 5600200) < 520 and t in (ALTBAU, KIRCHE)
        for n, (w, g, m) in FESTE.items():
            if n in namen[i]: s["wand"], s["ring"], s["stoff"] = RGB(w), RGB(g), m; s.pop("eg", None)
        if s["stoff"] == "putz" and z % 4 == 0 and t != HALLE: s["stoff"] = "putz_rau"
        s.setdefault("rahmen", WEISS if z % 10 < 8 else BRAUN if z % 2 else ANTHRAZIT); s["rollo"] = [WEISS, CREME, HELLGRAU, WEISS, HELLGRAU, HELLGRAU, SAND, GRAU][(z >> 5) % 8] if s["rahmen"] != ANTHRAZIT else [GRAU, HELLGRAU, ANTHRAZIT][z % 3]
        if s.get("tuer") is None: s["tuer"] = ([BRAUN, DUNKELBRAUN, DUNKELGRUEN, HOLZ, WEINROT, BLAU] if s["alt"] else [WEISS, WEISS, BRAUN, ANTHRAZIT, HOLZ, GRAU, DUNKELBRAUN, WEISS])[(z >> 9) % (6 if s["alt"] else 8)]
        s["balkon"] = ((z >> 12) % 3, [WEISS, HELLGRAU, GRAU, ANTHRAZIT, CREME, HELLGRAU][(z >> 14) % 6]); s["mass"] = {ALTBAU: (1.02, 1.62, .85), WOHNEN: (1.2, 1.3, .95), MODERN: (1.5, 1.4, .88), BUERO: (1.9, 1.7, .9)}.get(t, (1.1, 1.2, 1.0))
        g = s.get("geschosse")
        if g: q = np.median(np.array(g)[:, :3], 0); s["mass"] = (float(np.clip(q[2], .7, 2.6)), float(np.clip(q[1] - q[0], .8, 2.3)), .9)
        if s.get("ring") is None and s["alt"] and not s["foto"] and z % 3: s["ring"] = RGB(["a4614a", "93563f", "b07a5c", "b8ad9b", "e8e5da"][(z >> 3) % 5])
        if s.get("klapp") is None: s["klapp"] = False
        if s.get("laeden") is None: s["laeden"] = RGB(["4d6350", "6b4a34", "7d8488", "8a3f35", "3f5566"][(z >> 6) % 5])
        if s.get("sockel") is None: s["sockel"] = np.clip(s["wand"] * (.62 if z % 3 else .8), 0, 255) if z % 5 else RGB("8f8a82")
        s.setdefault("sockel_rel", .35 + (z >> 7) % 5 * .1)
    # Gauben: verkleidet mit Schiefer, Holz oder verputzt, Fenster wie am Haus
    for i in {f["id"] for f in FA if f.get("gaube")}:
        h = S.get(i[:-2]) or next(iter(S.values())); z = kurz(i); s = S[i] = dict(h); k = z % 20; s["stoff"] = "schiefer" if k < 9 or s["alt"] and k < 14 else "bretter" if k < 14 else "putz"
        s["wand"] = {"schiefer": RGB(["4a4d52", "55585c", "3f4247", "5f5a58"][(z >> 6) % 4]), "bretter": RGB(["5a4030", "4a3a30", "6e4a34", "8b8d8c", "3f3d3b", "7a5a40"][(z >> 6) % 6]), "putz": np.clip(np.asarray(h["wand"], float) * 1.02, 0, 240)}[s["stoff"]]
        s.update(sockel_rel=0, ring=None, klapp=False, schmuck=0.0, eg=None); [s.pop(q, None) for q in ("sockel_z", "eg_z", "geschosse", "egstoff", "gefach")]
    return S, je, namen


def gaube(f, st):
    """Fenster einer Gaube: füllen fast die ganze Vorderseite"""
    if f["gaube"] != 1: return []
    z = kurz(f["id"], round(f["x"], 1)); B, H = f["b"], f["t"]; y = .22 if H < 1.25 else .34; h = H - y - .16; frei_ = B - .36; n = max(1, round(frei_ / (1.25 if frei_ > 2 else 1.5))); b = min(1.5, frei_ / n - .10)
    if n > 2 and z % 3 == 0: n -= 1; b = min(1.4, b)
    takt = frei_ / n; return [fenster_teil(st, .18 + (i + .5) * takt - b / 2, b, y, h, z + i * (n > 3)) for i in range(n)] if b > .45 and h > .4 else []


def main():
    t0 = time.time(); FA = json.load(open(ZWISCHEN / "fassaden.json")); E = pickle.load(open(ZWISCHEN / "fenster.pkl", "rb")); C = pickle.load(open(ZWISCHEN / "wandstoff.pkl", "rb")); P = json.load(open(ROH / "pano" / "alle.json")); q = json.load(open(ZWISCHEN / "foto_wahl2.json")); wahl = {int(w): l[0][1] for w, l in q["waende"].items()}
    S, je, namen = stile(FA, E, C, P, wahl); laeden = laden_orte(FA); L = [()] * len(FA); quelle = np.zeros(len(FA), np.uint8); stat = defaultdict(int)
    vertrau = lambda w: w in E and E[w]["sicht"] > .34 and gesehen(w, E, C) > .4 and FA[w]["verdeckt"] < .8
    for i, l in je.items():
        s = S[i]; fotos = {w for w in l if vertrau(w)}
        for w in fotos: L[w] = aus_foto(w, FA[w], E[w], s, w in laeden); quelle[w] = 2
        hat = any(t.art in (TUER, BOGENTOR) for w in fotos for t in L[w]); rest = [w for w in l if w not in fotos]; vorn = None; tor = None
        gut = [w for w in rest if FA[w]["b"] > 2.4 and FA[w]["verdeckt"] < .5 and FA[w]["t"] > 2.1]
        if not hat and gut and s["typ"] not in (GARAGE, HALLE, KIRCHE): vorn = min(gut, key=lambda w: FA[w]["weg"] - .3 * min(FA[w]["b"], 9))
        if s["typ"] == GARAGE and not any(t.art == TOR for w in fotos for t in L[w]):
            tief = [w for w in rest if FA[w]["b"] > 2.2 and FA[w]["verdeckt"] < .5]; tor = min(tief, key=lambda w: FA[w]["weg"] + abs(FA[w]["b"] - 3) * .4) if tief else None
        for w in rest: L[w] = aus_regel(FA[w], s, w in laeden, w == vorn, w == tor); quelle[w] = s["eigen"]
    for w, f in enumerate(FA):
        if f.get("gaube"): L[w] = gaube(f, S[f["id"]])
    print("Listen fertig %.0f s:" % (time.time() - t0), sum(len(q) for q in L), "Teile an", sum(len(q) > 0 for q in L), "Wänden, davon aus Fotos", sum(len(q) for q, k in zip(L, quelle) if k == 2)); from collections import Counter
    print(Counter(s["stoff"] for s in S.values()).most_common(), "Einfassung", sum(s.get("ring") is not None for s in S.values()), "EG anders", sum(s.get("eg") is not None for s in S.values()), "Klappläden", sum(bool(s["klapp"]) for s in S.values()), Counter(s["rahmen"] for s in S.values()))
    pickle.dump((S, [[(t.x, t.b, t.y, t.h, t.art, t.teil, t.zu, t.merk, t.c1, t.c2) for t in q] for q in L], quelle, laeden), open(ZWISCHEN / "fassade_vor.pkl", "wb")); fertig(FA, S, L, quelle, laeden, t0)


def fertig(FA, S, L, quelle, laeden, t0):
    import handwand; handwand.anwenden(FA, S, L, Teil)
    pickle.dump(dict(stil=S, liste=[[(t.x, t.b, t.y, t.h, t.art, t.teil, t.zu, t.merk, t.c1, t.c2) for t in q] for q in L], quelle=quelle, laeden=laeden), open(ZWISCHEN / "fassade.pkl", "wb")); packe(FA, S, L, laeden); print("%.0f s" % (time.time() - t0))


def laden_orte(FA):
    """Welche Wand gehört zu welchem Laden? { Wand: [(Name, Art, Stelle entlang der Wand)] }"""
    from pyproj import Transformer
    um = Transformer.from_crs(4326, 25832, always_xy=True); aus = defaultdict(list); W = [w for w, f in enumerate(FA) if f["b"] > 2.4 and f["verdeckt"] < .5 and f["t"] > 2.6 and f["weg"] < 16 and not f["dach_nur"]]; m = np.array([[FA[w]["x"] - FA[w]["ny"] * FA[w]["b"] / 2, FA[w]["y"] + FA[w]["nx"] * FA[w]["b"] / 2] for w in W]); baum = cKDTree(m); gesehen = set()
    for datei in ("laeden.json", "gesamt.json"):
        for e in json.load(open(ROH / "osm" / datei))["elements"]:
            t = e.get("tags", {}); art = t.get("shop") or (t.get("amenity") if t.get("amenity") in ("restaurant", "cafe", "bank", "pharmacy", "bar", "pub", "fast_food", "ice_cream", "cinema", "nightclub", "post_office", "doctors", "dentist", "driving_school") else None) or ("hotel" if t.get("tourism") in ("hotel", "guest_house") else None) or (t.get("office") and "buero") or (t.get("craft") and "handwerk")
            if not art or art == "vacant" or (e["type"], e["id"]) in gesehen: continue
            gesehen.add((e["type"], e["id"])); c = e.get("center") or (e if "lon" in e else None)
            if c is None:
                g = e.get("geometry") or []; c = dict(lon=np.mean([q["lon"] for q in g]), lat=np.mean([q["lat"] for q in g])) if g else None
            if c is None: continue
            x, y = um.transform(c["lon"], c["lat"]); best = None
            for j in baum.query_ball_point((x, y), 45):
                f = FA[W[j]]; dx, dy = x - f["x"], y - f["y"]; u = -dx * f["ny"] + dy * f["nx"]; d = dx * f["nx"] + dy * f["ny"]
                if u < -1.5 or u > f["b"] + 1.5 or d > 5 or d < -30: continue
                g = abs(d) * .55 + f["weg"] * .9 - min(f["b"], 12) * .25 + max(0, -u, u - f["b"]) * 2
                if best is None or g < best[0]: best = (g, W[j], float(np.clip(u, 1, max(1, f["b"] - 1))))
            if best and best[0] < 22: aus[best[1]].append((t.get("name", ""), art, best[2]))
    print("Läden:", sum(len(q) for q in aus.values()), "an", len(aus), "Wänden"); return dict(aus)


def packe(FA, S, L, laeden):
    zeile = np.load(ZWISCHEN / "wandzeile.npy"); zeile = zeile[zeile >= 0]; assert len(zeile) == len(set(zeile.tolist())); nr = {}; wand = defaultdict(list); R = defaultdict(list); T = defaultdict(list); wo = {}
    b8 = lambda v: int(min(255, max(0, round(v)))); n = 0
    for w in zeile:
        f, s = FA[w], S[FA[w]["id"]]; k = nr.setdefault(f["id"], len(nr)); r = reihen(L[w]); fl = 0; typ = s["typ"]
        so = s["sockel_z"] - f["z"] if "sockel_z" in s else s["sockel_rel"]; so = 0 if typ in (HALLE, GARAGE) and not s["foto"] or f["dach_nur"] or so < .12 or f.get("gaube") else min(so, 2.2)
        if (f["steil"] > .5 or f.get("gaube")) and typ not in (KIRCHE,): fl |= UEBERSTAND
        if f.get("gaube"): pass
        elif typ == KIRCHE or s["alt"] and s.get("ring") is not None and kurz(f["id"], "ecke") % 3 == 0: fl |= ECKSTEINE
        schmuck = s.get("schmuck", .5) > .72 and s.get("ring") is not None and typ in (ALTBAU, WOHNEN, MODERN, BUERO, PLATT)
        if f.get("gaube"): pass
        elif typ == KIRCHE or (s["alt"] or schmuck) and f["t"] > 5 and s["stoff"] != "fachwerk": fl |= TRAUFGESIMS
        if (s["alt"] and kurz(f["id"], "g") % 2 or schmuck) and f["t"] > 6 and s["stoff"] not in ("fachwerk", "platten", "glas"): fl |= STOCKGESIMS
        if s["stoff"] == "fachwerk": fl |= FACHWERK
        eg = s["eg_z"] - f["z"] if s.get("eg") is not None and "eg_z" in s else 3.35 if fl & STOCKGESIMS else 0; eg = eg if 1.8 < eg < (25 if s["stoff"] == "fachwerk" else 6.5) else 0
        if s.get("hand"): fl, so, eg = s["merk"], s["sockel_rel"], s.get("eg_h", 0)
        fl_ = sum(t.b * t.h for t in L[w] if t.art != BALKON); wand["stil"].append(k); wand["typ"].append(14 if typ > 13 else typ); wand["merk"].append(fl); wand["sockel"].append(b8(so * 50)); wand["egh"].append(b8(eg * 10)); wand["anteil"].append(b8(255 * min(.9, fl_ / max(4, f["b"] * (f["t"] + f["h"]) / 2)))); wand["rn"].append(len(r))
        for y, l in r:
            inhalt = tuple((round(t.x * 100), round(t.b * 100), int(round((t.y * 100) - y)), round(t.h * 100), t.art, t.teil, t.zu, t.merk, t.c1 | t.c2 << 4) for t in l); alt = wo.get(inhalt); R["ry"].append(max(0, y)); R["rz"].append(len(l))
            if alt is not None and n - alt < 256: R["rwie"].append(n - alt)
            else:
                R["rwie"].append(0); wo[inhalt] = n
                for q in inhalt:
                    for name, v in zip(("ex", "eb", "ey", "eh", "ea", "et", "ez", "ef", "ec"), q): T[name].append(v)
            n += 1
    st = defaultdict(list)
    for i in nr:
        s = S[i]; stoff = s.get("gefach", "putz") if s["stoff"] == "fachwerk" else s["stoff"]; st["egst"].append(STOFF[s.get("egstoff", "putz" if s["stoff"] == "fachwerk" or s.get("eg") is not None and stoff not in ("putz", "putz_rau", "platten", "glas") else stoff)]); st["wand"] += [b8(v) for v in s["wand"]]; st["eg"] += [b8(v) for v in (s["eg"] if s.get("eg") is not None else s["wand"])]; st["sockelfarbe"] += [b8(v) for v in s["sockel"]]; st["ring"] += [b8(v) for v in (s["ring"] if s.get("ring") is not None else s["wand"])]
        st["laeden"] += [b8(v) for v in s["laeden"]]; st["stoff"].append(STOFF[stoff]); st["gb"].append(0 if s.get("ring") is None else s.get("gb", 15 if s["alt"] else 11)); st["egan"].append(int(s.get("eg") is not None)); st["saat"].append(kurz(i, "saat") & 255)
    k = np.array(wand["stil"], np.int64); u8 = np.uint8; ex = np.array(T["ex"], np.int32); f = dict(stil=(np.diff(k, prepend=0) & 65535).astype(np.uint16), **{n: np.array(wand[n], u8) for n in ("typ", "merk", "sockel", "egh", "anteil", "rn")}, ry=np.array(R["ry"], np.uint16), rz=np.array(R["rz"], u8), rwie=np.array(R["rwie"], u8), ex=ex.astype(np.uint16), eb=np.array(T["eb"], np.uint16), ey=np.array(T["ey"], u8), eh=np.array(T["eh"], np.uint16), **{n: np.array(T[n], u8) for n in ("ea", "et", "ez", "ef", "ec")}, **{n: np.array(v, u8) for n, v in st.items()})
    # Ladenschilder: Reihe der Wand in der Tabelle, Stelle, Name
    ort = {int(w): i for i, w in enumerate(zeile)}; schilder = [[ort[w], round(u, 1), name, art] for w, l in laeden.items() if w in ort and "#" not in FA[w]["id"] for name, art, u in l if name]
    schreibe(WEB / "fassaden.bin", f, schilder=schilder); print(len(k), "Wände,", len(nr), "Stile,", n, "Reihen,", len(ex), "Teile gespeichert,", len(schilder), "Schilder")


if __name__ == "__main__":
    if "schnell" in sys.argv:                      # nur die von Hand beschriebenen Wände neu einsetzen
        t0 = time.time(); S, L, quelle, laeden = pickle.load(open(ZWISCHEN / "fassade_vor.pkl", "rb")); fertig(json.load(open(ZWISCHEN / "fassaden.json")), S, [[Teil(*t) for t in q] for q in L], quelle, laeden, t0)
    else: main()
