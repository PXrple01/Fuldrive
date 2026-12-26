"""Wichtige Gebäude, von Hand nach Fotos beschrieben: Farben, Stoffe, jedes Fenster und alles, was vor der Wand steht (Pfeiler, Gesimse, Felder).

fassade.py ruft anwenden() auf. Maße in Metern auf der Wand: u nach rechts (von außen gesehen), v hoch über dem Wandfuß, w nach außen.
Die Kästen landen in web/daten/fronten.json und werden von web/js/wahrzeichen.js gebaut."""
import json
import numpy as np

HAND, KAESTEN, ORTE = {}, [], set()
FEN, TUE, LAD, TORE, BAL, KIR = range(6)                                   # Arten der Teile, wie in fassade.py
RING, BANK, BOGEN, KEINROLLO = 4, 8, 16, 2
WEISS, CREME, HELLGRAU, GRAU, ANTHRAZIT, DUNKELBRAUN, BRAUN, HOLZ, GRUEN, BLAU, ROT, MINT, DUNKELGRUEN, GELB, WEINROT, SAND = range(16)
RGB = lambda h: np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


class Wand:
    def __init__(s, nr, b, **stil):
        s.nr, s.b, s.stil, s.teile, s.spiegel, s.k = nr, b, stil, [], None, []; HAND[nr] = s
    def fenster(s, mitten, b, y, h, teil=0, rahmen=WEISS, merk=0, zu=0, art=FEN, c2=GRAU):
        for i, m in enumerate(mitten): s.teile.append((m - b / 2, b, y, h, art, teil[i % len(teil)] if isinstance(teil, (list, tuple)) else teil, 128 | int((zu[i % len(zu)] if isinstance(zu, (list, tuple)) else zu) * 100), merk, rahmen, c2))
        return s
    def laden(s, mitten, b, y, h, rahmen=GRAU, teil=0): return s.fenster(mitten, b, y, h, teil, rahmen, 0, 0, LAD)
    def tuer(s, m, b, h, rahmen=GRAU, teil=2, y=0, merk=0): return s.fenster([m], b, y, h, teil, rahmen, merk, 0, TUE)
    def kasten(s, u0, u1, v0, v1, w1, farbe, stoff=None, mass=0, w0=0, glanz=.12): s.k.append([u0, u1, v0, v1, w0, w1, farbe, stoff, mass, glanz]); return s
    def gleich(s, nr, gedreht=False, b=None):
        """Dieselbe Wand noch einmal an anderer Stelle, auf Wunsch gespiegelt"""
        B = b or s.b; n = Wand(nr, B, **s.stil); n.teile = [((B - t[0] - t[1]) if gedreht else t[0], *t[1:]) for t in s.teile]; n.k = [([B - q[1], B - q[0]] if gedreht else q[:2]) + q[2:] for q in s.k]; return n


def galerie():
    """Läden unter der Straße am Bahnhofsvorplatz (Wände aus vorplatz.py, angesprochen über ihren Namen)"""
    import vorplatz
    for n, a, b, z, h in vorplatz.waende(None):
        l = float(np.hypot(*(b - a))); art = n[3:].rstrip("0123456789"); k = int(n[-1])
        if art in ("ende", "schluss"): Wand(n, l, wand="b9b3a6", stoff="putz"); continue
        if art == "gang":                                                  # Ende des Durchgangs: Glastüren zu den Gleisen
            w = Wand(n, l, wand="4b4f52", stoff="platten"); w.tuer(l * .32, 2.6, 2.7, HELLGRAU, 2).tuer(l * .5, 2.6, 2.7, HELLGRAU, 2).tuer(l * .68, 2.6, 2.7, HELLGRAU, 2).laden([1.9, l - 1.9], 2.6, .5, 2.2, HELLGRAU, 1).kasten(l * .2, l * .8, 2.78, 3.12, .10, "e8bf2c"); continue
        if art in ("gangl", "gangr"): Wand(n, l, wand="d6d1c4", stoff="platten").laden([2.0, 5.4, 8.8], 2.4, .35, 2.3, HELLGRAU, 1); continue
        dunkel = art in ("links", "rundl"); w = Wand(n, l, wand="3a3a3a" if dunkel else "55585a" if art == "bank" else "8f9596", stoff="putz"); m = max(1, round((l - .3) / 2.35)); t = (l - .3) / m
        for i in range(m):
            u = .15 + (i + .5) * t; tuer = art == "rechts" and i % 5 == 1 or art == "bank" and i % 4 == 2 or art == "rundl" and k == 2 and i == 0
            if tuer: w.tuer(u, min(1.9, t - .3), 2.75, ANTHRAZIT if dunkel else HELLGRAU, 2)
            else: w.laden([u], t - .10, .14, 2.86, ANTHRAZIT if dunkel or art == "bank" else HELLGRAU, 1)


def anwenden(FA, S, L, Teil, zusatz=()):
    """Ersetzt die Listen der beschriebenen Wände und schreibt die Kästen auf"""
    from gebiet import MITTE, WEB
    galerie(); namen = {f["id"]: nr for nr, f in enumerate(FA) if f["id"].startswith("VP_")}
    for k in [k for k in HAND if isinstance(k, str)]:
        w = HAND.pop(k)
        if k in namen: w.nr = namen[k]; HAND[w.nr] = w
    buerohaus(FA); alle, waende = [], {}
    for nr, f in enumerate(FA):
        r = REST.get(f["id"][-4:])
        if r and nr not in HAND and not f.get("gaube"): Wand(nr, f["b"], **r)
    for nr, h in HAND.items():
        f = FA[nr]; alt = f["id"]; neu = f"{alt}#{nr}"; s = dict(S[alt]); [s.pop(k, None) for k in ("eg", "eg_z", "sockel_z", "geschosse", "gefach", "egstoff", "ring")]
        s.update(foto=True, eigen=True, hand=True, merk=0, sockel_rel=0, klapp=False, stoff="putz")
        for k, v in h.stil.items(): s[k] = RGB(v) if k in ("wand", "eg", "sockel", "ring") and isinstance(v, str) else v
        if "eg_h" in s: s["eg_z"] = f["z"] + s["eg_h"]
        S[neu] = s; f["id"] = neu; q = f["b"] / h.b
        L[nr] = [Teil(t[0] * q, t[1] * q, *t[2:]) for t in sorted(h.teile, key=lambda t: (t[2], t[0]))]; alle += [[nr, round(k[0] * q, 3), round(k[1] * q, 3), k[2], round(float(max(f["l"], f["r"])) + .06, 3) if k[3] == OBEN_ else k[3], *k[4:]] for k in h.k]
    for nr in set(HAND) | ORTE | set(zusatz):
        f = FA[nr]; waende[f["id"].split("#")[0] if f["id"].startswith("VP_") else nr] = [round(f["x"] - MITTE[0], 3), round(f["y"] - MITTE[1], 3), round(f["z"] - 300, 3), round(f["nx"], 5), round(f["ny"], 5), round(f["b"], 3), round(f["h"], 3)]
    json.dump(dict(waende=waende, kaesten=alle), open(WEB / "fronten.json", "w"), separators=(",", ":")); print(len(HAND), "Wände von Hand,", len(alle), "Kästen")


# ==================== Bank am Ende des Busbahnhofs: Sandsteinpfeiler, mintgrüne Felder, Bogendächer ====================
SAND_, MINT_, SIMS = "a98d6f", "a9c6ae", "6f5b49"; OBEN_ = 999                       # 999 = bis zur Oberkante der Wand
bank = dict(wand=MINT_, stoff="putz")
BF = [1.6, 3.7, 5.75, 7.42, 9.45, 11.4, 13.35]                              # Fensterachsen der Seite zum Bahnhof


def pfeiler(w, us, v0, v1, d=.10):
    for a, b in us: w.kasten(a, b, v0, v1, d, SAND_, "fugen", 1.2)


def bankfront(nr, b, achsen, breit, pf, oben, eg, giebel=None):
    """Ein Sandstein-Teil der Bank: Erdgeschoss verglast, zwei Geschosse mit mintgrünen Feldern, darüber ein Sandsteingeschoss"""
    w = Wand(nr, b, **bank); w.fenster(achsen, breit, 4.95, 2.05, 9, MINT, KEINROLLO, [0, 0, .3, 0, .55, 0, 1.0]).fenster(achsen, breit, 8.05, 2.15, 9, MINT, KEINROLLO, [0, 1.0, 0, 0, .4, 0]); w.fenster(oben, breit, 11.35, 2.05, 9, MINT, KEINROLLO, [0, 0, 1.0, 0])
    for m, k in eg: w.fenster([m], k, .12, 3.5, 3, MINT, KEINROLLO)
    pfeiler(w, pf, 0, 10.25)
    # Sandsteingeschoss: Bänder und Pfeiler zwischen den Fenstern, darüber die Brüstung
    luecken = [(max(0, a - breit / 2), min(b, a + breit / 2)) for a in oben]; frei = [giebel] if giebel else []
    for lo, hi in _ohne(0, b, frei): w.kasten(lo, hi, 10.2, 11.35, .10, SAND_, "fugen", 1.2).kasten(lo, hi, 13.4, OBEN_, .10, SAND_, "fugen", 1.2).kasten(lo - (lo < .1) * .06, hi + (hi > b - .1) * .06, 11.1, 11.24, .19, SIMS)
    for lo, hi in _ohne(0, b, luecken + frei): w.kasten(lo, hi, 11.35, 13.4, .10, SAND_, "fugen", 1.2)
    w.kasten(0, b, 3.78, 3.83, .02, "6f8f78"); return w


def _ohne(a, b, luecken):
    aus, x = [], a
    for lo, hi in sorted(luecken):
        if lo > x + .02: aus.append((x, lo))
        x = max(x, hi)
    if b > x + .02: aus.append((x, b))
    return aus


EG = [(1.5, 1.4), (3.35, 1.9), (5.2, 1.5), (7.42, 1.25), (9.6, 1.6), (11.4, 1.7), (13.2, 1.55)]
nordost = bankfront(54323, 14.7, BF, 1.22, [(0, .68), (6.08, 6.74), (8.1, 8.74), (14.02, 14.7)], [1.45, 3.4, 11.4, 13.35], EG, (6.02, 8.8))
nordost.fenster([6.78, 8.06], .98, 11.3, 2.5, 0, MINT, KEINROLLO)
nordost.gleich(53594, True, 14.8)                                          # Rückseite zur Stadt
# Seite zum Busbahnhof, rechts und links der beiden Türme
suedost = bankfront(54321, 7.9, [.72, 2.68, 4.85, 6.85], 1.2, [(3.3, 3.98), (7.4, 7.9)], [.72, 2.68, 4.85, 6.85], [(.72, 1.15), (2.45, 1.6), (4.85, 1.5), (6.7, 1.35)])
suedost.gleich(53590, True, 7.7)
# Türme: hohe Glasfelder zwischen Sandstein, oben ein Erker mit Bogendach (der Erker selbst steht in wahrzeichen.js)
for nr in (54320, 53591):
    t = Wand(nr, 4.9, **bank); t.fenster([1.5, 3.4], 1.72, .9, 1.6, 0, MINT, KEINROLLO)
    for y in (3.3, 6.05, 8.8): t.fenster([1.5, 3.4], 1.72, y, 2.4, 9, MINT, KEINROLLO)
    pfeiler(t, [(0, .55), (4.35, 4.9)], 0, 14.2)
for nr in (54322, 53596):                                                  # zwischen den Türmen: schmale Fenster, drei Sandsteinstreifen
    t = Wand(nr, 5.5, **bank)
    for y, h in ((5.0, 2.05), (8.05, 2.15), (11.35, 2.05)): t.fenster([.95, 2.8, 4.65], 1.15, y, h, 9, MINT, KEINROLLO, [1.0, 0, .5])
    pfeiler(t, [(1.62, 2.12), (3.48, 3.98)], 4.6, 10.2)
# Seite zum Bahnhofsvorplatz: zwei Sandstein-Teile außen, in der Mitte mintgrün mit großem Bogen
for nr, dreh in ((54325, False), (53589, True)):
    t = Wand(nr, 18.4, **bank); A = [1.31, 3.37, 5.43, 7.4, 9.4, 11.4]; M = [13.85, 15.75, 17.55]; X = A + M
    t.fenster(X, 1.22, 4.95, 2.05, 9, MINT, KEINROLLO, [0, 0, .3, 0, 0, 1.0]).fenster(X, 1.22, 8.05, 2.15, 9, MINT, KEINROLLO, [0, .4, 0, 0]).fenster(X, 1.22, 11.35, 2.05, 9, MINT, KEINROLLO)
    for m in (1.35 + 1.05, 5.4 + 1.0, 9.4 + 1.0): t.fenster([m - .95, m + .95], 1.75, .12, 3.5, 3, MINT, KEINROLLO)
    t.tuer(15.6, 2.4, 3.0, MINT); t.laden([17.6], 1.4, .1, 3.2, MINT)
    pfeiler(t, [(0, .66), (4.1, 4.76), (8.1, 8.76), (12.05, 12.7)], 0, 10.25); pfeiler(t, [(14.6, 15.0), (16.5, 16.9)], 4.2, 9.2)
    luecken = [(a - .61, a + .61) for a in A]; t.kasten(0, 12.7, 10.2, 11.35, .10, SAND_, "fugen", 1.2).kasten(0, 12.7, 13.4, OBEN_, .10, SAND_, "fugen", 1.2).kasten(-.06, 12.76, 11.1, 11.24, .19, SIMS)
    for lo, hi in _ohne(0, 12.7, luecken): t.kasten(lo, hi, 11.35, 13.4, .10, SAND_, "fugen", 1.2)
    if dreh: k = t.gleich(nr, True)
for nr in (53588, 54324): Wand(nr, 14.7, **bank)
# Alle übrigen Wandstücke dieser Häuser (Turmseiten, Rücksprünge) ohne Fenster in der passenden Farbe
REST = {"oNuM": dict(wand=SAND_, stoff="platten"), "oNuH": dict(wand=SAND_, stoff="platten"), "oMZY": dict(wand="cfc6b8", stoff="platten"), "oMPa": dict(wand="d7a54c", stoff="putz"), "oMPb": dict(wand="d7a54c", stoff="putz"), "oNrC": dict(wand="9a9c9d", stoff="platten"), "oNus": dict(wand="d9d7d2", stoff="putz")}

# ==================== Bahnhof: heller Mittelbau aus Naturstein, gelbe Flügel mit weißen Sprossenfenstern ====================
TRAV, BAND, GELB_, STEIN = "cfc6b8", "8d8478", "d7a54c", "b3aa98"
mitte = Wand(53859, 17.9, wand=TRAV, stoff="platten")
for v in (4.95, 7.05, 9.15, 11.25):
    for a, b in ((0, 2.92), (14.98, 17.9)): mitte.kasten(a, b, v, v + .34, .025, BAND, "putz", 2.5)
for a, b in ((0, 2.92), (14.98, 17.9)): mitte.kasten(a, b, 2.85, 3.15, .025, BAND, "putz", 2.5)
for u0, u1, v0, v1, w in ((0, 17.9, 12.55, 12.72, .16), (0, 17.9, 12.72, 12.95, .34), (0, 17.9, 12.95, 13.25, .62), (0, 17.9, 13.25, 13.5, .80)): mitte.kasten(u0 - w, u1 + w, v0, v1, w, "c3bbae", "putz", 2.5, -.4)
mitte.laden([4.05, 8.95, 13.85], 2.2, .02, 3.15, GRAU, 1); mitte.tuer(6.5, 2.3, 3.15, GRAU, 2); mitte.tuer(11.4, 2.3, 3.15, GRAU, 2)
for nr in (53856, 53857): Wand(nr, 22.2, wand=TRAV, stoff="platten")
Wand(53858, 17.9, wand=TRAV, stoff="platten").fenster([3, 6, 9, 12, 15], 1.8, 6.2, 4.6, 5, WEISS, KEINROLLO)
fluegel = dict(wand=GELB_, stoff="putz", ring="ddd7ca", eg=STEIN, eg_h=4.25, egstoff="platten", gb=17, sockel="8d8577", sockel_rel=.45)


def fluegelwand(nr, b, oben, unten, tueren=(), hoch=0.0, doppelt=()):
    w = Wand(nr, b, **fluegel); w.fenster(oben, 1.06, 5.5 + hoch, 2.25, 5, WEISS, RING | KEINROLLO).fenster(oben, 1.06, 9.45 + hoch, 1.2, 4, WEISS, RING | KEINROLLO)
    for d in doppelt: w.fenster([d - .72, d + .72], 1.2, 5.5 + hoch, 2.25, 5, WEISS, RING | KEINROLLO).fenster([d - .72, d + .72], 1.2, 9.45 + hoch, 1.2, 4, WEISS, RING | KEINROLLO)
    for m, k, y, h in unten: w.fenster([m], k, y, h, 5, WEISS, KEINROLLO)
    for m, k in tueren: w.tuer(m, k, 3.4, WEISS, 2)
    h = 12.5 + hoch
    for v0, v1, d in ((4.15, 4.32, .10), (4.32, 4.42, .16)): w.kasten(-d if nr == 54207 else 0, b, v0, v1, d, "938a7d", "putz", 2.5)
    for v0, v1, d in ((h - .85, h - .62, .10), (h - .62, h - .3, .26), (h - .3, h + .02, .50)): w.kasten(-d, b + d, v0, v1, d, "bdb5a7", "putz", 2.5, -.3)
    return w


achsen = [33.7 - 3.47 * k for k in range(9, -1, -1)]
fluegelwand(54208, 38.9, achsen, [(u, 1.95, .75, 2.65) for i, u in enumerate(achsen) if i != 7] + [(36.6, 1.7, .75, 2.65)], [(achsen[7], 1.9)])
fluegelwand(54207, 14.3, [2.4, 4.8, 7.15, 9.5, 11.9], [(2.4, 1.6, .75, 2.65), (11.9, 1.6, .75, 2.65)])
fluegelwand(54205, 38.9, [2.2 + 3.45 * k for k in range(11)], [(3.9 + 3.45 * k, 1.9, .75, 2.65) for k in range(10)])
nw = [3.43 * k for k in range(1, 12)]
fluegelwand(54952, 44.5, nw, [(3.43, 1.1, .9, 2.8), (6.86, 1.1, .9, 2.8), (13.7, 1.1, .9, 2.8), (16.2, 1.8, .9, 2.8)], [(10.3, 1.15)], .45, [42.0]).laden([39.2, 42.4], 2.6, .1, 3.2, GRAU, 1)
fluegelwand(54953, 16.6, [2.4, 5.4, 8.3, 11.2, 14.2], [(2.4, 1.6, .75, 2.65), (8.3, 1.6, .75, 2.65), (14.2, 1.6, .75, 2.65)], (), .45)
fluegelwand(54951, 44.5, [2.4 + 3.43 * k for k in range(12)], [(4.1 + 3.43 * k, 1.9, .75, 2.65) for k in range(12)], (), .45)
# Flacher weißer Anbau rechts am Bahnhof
anbau = dict(wand="dcd8cf", stoff="putz", sockel="8b877f", sockel_rel=.45)
Wand(53397, 10.7, **anbau).fenster([2.2, 5.4, 8.6], 1.7, 1.25, 1.75, 8, WEISS, BANK).kasten(0, 10.7, 3.25, 3.55, .22, "8f887c", None, 0, -.2)
Wand(53399, 19.9, **anbau).fenster([2.4, 6.3, 10.2, 14.1, 17.6], 1.7, 1.25, 1.75, 8, WEISS, BANK).kasten(0, 19.9, 3.25, 3.55, .22, "8f887c", None, 0, -.2)
Wand(53398, 10.7, **anbau).fenster([2.2, 5.4, 8.6], 1.7, 1.25, 1.75, 8, WEISS, BANK)

# ==================== Weißes Haus mit dunkelrotem Walmdach hinter dem Busbahnhof ====================
weiss = dict(wand="e9e7e2", stoff="putz", sockel="a8a49c", sockel_rel=.6)
for nr, b, erste in ((54744, 28.0, 1.7), (54745, 28.0, 1.7)):
    w = Wand(nr, b, **weiss); a = [erste + 2.46 * k for k in range(11)]
    w.fenster(a, 1.0, 1.7, 1.45, 1, WEISS, BANK, [0, 0, .4, 0, 0, 1.0, 0]).fenster(a, 1.0, 5.0, 1.45, 1, WEISS, BANK, [0, .3, 0, 0, 0, 0]).fenster(a, 1.0, 8.3, 1.45, 1, WEISS, BANK, [0, 0, 0, .5, 0])

# ==================== Haus mit roten Feldern und weit überstehendem Flachdach ====================
ROT_, GRAUF, BAND2, RAHMEN = "a83c34", "9a9c9d", "b9b6ae", "3b3d40"
grau = dict(wand=GRAUF, stoff="platten")


def rotfront(nr, b, kopf=True, basis=0.0):
    """Drei Geschosse mit roten und grauen Feldern im Wechsel mit Fenstern, seitlich gelbe Wangen"""
    w = Wand(nr, b, **(dict(grau, eg=GRAUF, eg_h=0) if not kopf else grau)); takt = 5.75; n = max(1, round(b / takt)); t = b / n
    for g, y in enumerate((3.55, 6.75, 9.95)):
        for k in range(n):
            a = k * t; fest = (k + g) % 4 == 0
            if fest: w.kasten(a + .3, a + t - 1.5, y, y + 2.65, .03, "a5a6a8", "putz", 2)
            else: w.fenster([a + (t - 1.35) / 2 + .15], t - 1.75, y + .05, 2.55, 8 if t > 5 else 7, ANTHRAZIT, KEINROLLO, 0)
            w.kasten(a + t - 1.4, a + t - .02 if k < n - 1 else a + t - .75, y, y + 2.65, .05, ROT_, "putz", 2)
        w.kasten(0, b, y - .42, y, .14, BAND2, "beton", 2)
    w.kasten(0, b, 12.6, 13.35, .02, "55585b").kasten(0, b, 13.35, 14.15, .28, BAND2, "beton", 2, -.1)
    for k in range(n): w.kasten(k * t + 1.0, k * t + 2.6, 12.62, 13.3, .05, ROT_, "putz", 2)
    for a in (-.12, b - .62): w.kasten(a, a + .74, 0, 14.15, .32, "dda53f", "putz", 2, -.1)
    w.laden([k * t + t / 2 - .4 for k in range(n)], t - 1.6, .15, 2.7, ANTHRAZIT, 1)
    if kopf:                                                               # gläsernes Dachgeschoss in dunklem Rahmen
        m = max(1, round((b - 1) / 2.75)); q = (b - 1) / m; w.fenster([.5 + q * (k + .5) for k in range(m)], q - .22, 14.45, 2.35, 3, ANTHRAZIT, KEINROLLO, 0)
        w.kasten(0, b, 16.9, 17.75, .12, RAHMEN).kasten(0, .42, 14.15, 16.9, .12, RAHMEN).kasten(b - .42, b, 14.15, 16.9, .12, RAHMEN)
    return w


rotfront(53914, 23.0); rotfront(53917, 23.0); rotfront(53915, 11.7); rotfront(53916, 11.6)
rotfront(53919, 25.6, False); rotfront(53922, 25.3, False)


# ==================== Bürohaus aus hellroten Steinplatten mit schmalen Fenstergruppen und dunklem Mansarddach ====================
def buerohaus(FA):
    platten = dict(wand="c9ab9a", stoff="platten", sockel="8f7a6d", sockel_rel=.5)
    for nr, f in enumerate(FA):
        if not f["id"].endswith("oN25") or f.get("gaube") or f["dach_nur"] or nr in HAND: continue
        b, t = f["b"], f["t"]; w = Wand(nr, b, **platten)
        if b < 2.2 or f["verdeckt"] > .9: continue
        reihen = [t - 3.0 - 3.05 * k for k in range(6)]; reihen = [y for y in reihen if y > 3.4]; unten = min(reihen) if reihen else t
        # Gruppen aus drei oder vier schmalen Fenstern; an langen Wänden dazwischen ein großes grünes Sprossenfenster
        n = max(1, round(b / 5.2)); takt = b / n; m = 4 if takt > 5.4 else 3 if takt > 3.8 else 2 if takt > 2.6 else 1
        for g in range(n):
            c = (g + .5) * takt; gross = n >= 3 and g % 3 == 1
            for i, y in enumerate(reihen):
                if gross and i < 3: w.fenster([c], 2.7, y - .05, 1.95, 5, GRUEN, KEINROLLO)
                else: w.fenster([c + (k - (m - 1) / 2) * 1.02 for k in range(m)], .74, y, 1.75, 9, GRUEN, KEINROLLO, [0, 0, .35, 0, 0])
        if unten > 3.3 and f["weg"] < 12: w.laden([(g + .5) * takt for g in range(n)], min(3.6, takt - 1.0), .1, 2.75, ANTHRAZIT, 1)
        w.kasten(0, b, t - .34, t - .02, .16, "a88f80", "putz", 2.5)
        if unten - 1.05 > 2.8: w.kasten(0, b, unten - 1.0, unten - .78, .07, "a88f80", "putz", 2.5)
