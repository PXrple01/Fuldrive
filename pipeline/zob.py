"""Der Busbahnhof (ZOB) am Bahnhof, von Hand nachgemessen.

Alle Maße stammen aus dem amtlichen Luftbild (Fahrspuren, Buchten, Pfeile, Busparkplätze), dem amtlichen Höhenmodell (Dach) und aus
Straßenfotos (Säulen, Sägezahn-Kanten, Platten, Leitstreifen). Gemessen wird in einem eigenen Achsenkreuz:
s = Meter vom Dachende im Südosten entlang der Dachachse nach Nordwesten, q = Meter von der Achse nach Nordosten (zum Bahnhof).
flaechen.py legt diese Flächen über alles andere, markierung.py malt die Linien. Das Dach selbst baut web/js/zob.js."""
import numpy as np, shapely
from shapely import LineString, Point, Polygon, box
from gebiet import MITTE
from material import M

A, E, N, LANG = np.array([604.375, 104.43]), np.array([-.63486, .77263]), np.array([.77263, .63486]), 107.68
HALB = 6.1                                                             # halbe Breite des Glasdachs
ort = lambda s, q: A + E * s + N * q + np.array(MITTE, float)
form = lambda p: Polygon([ort(*q) for q in p])
zug = lambda *p: LineString([ort(*q) for q in p])
BETON, PLATTE, BORD, LEIT, DUNKEL = (170, 164, 155), (152, 120, 107), (196, 187, 164), (204, 196, 182), (92, 96, 90)
# Bussteige: Säule mit Buchstabe, Seite (+1 Bahnhof, −1 Stadt), Meter s
STEIGE = [("I", 1, 3.0), ("G", 1, 12.0), ("E", 1, 24.0), ("C", 1, 36.0), ("A", 1, 48.0), ("K", -1, 3.0), ("H", -1, 24.0), ("F", -1, 42.0), ("D", -1, 60.0), ("B", -1, 78.0)]
SAEULEN = [3.0, 7.5, 12.0] + [12.0 + 6 * i for i in range(1, 15)] + [100.5, 104.6]


def bussteig():
    """Umriss des erhöhten Bussteigs: zum Bahnhof hin 7 Buchten zu 12 m, zur Stadt hin 5 Buchten zu 18 m, wie Sägezähne"""
    p = [(-.35, 0), (-.25, 1.2), (.35, 1.95), (1.2, 2.2), (9.8, 5.2)]
    for k in range(6):
        t = 9.8 + 12 * k
        if k: p.append((t - .15, 5.2))
        p += [(t + .75, 4.75), (t + 1.5, 3.75), (t + 2.6, 3.0), (t + 3.9, 2.72)]
    p += [(82.2, 5.2), (85.5, 4.95), (89, 3.9), (91.6, 2.1), (92.6, 0), (91.6, -2.1), (89.2, -3.9), (86.3, -5.2)]
    for k in range(3, -1, -1): t = 29.0 + 18 * k; p += [(t + .3, -2.75), (t - 14.7, -5.5)]
    return form(p + [(11.3, -2.7), (2.4, -3.8), (1.0, -3.65), (0, -2.6), (-.3, -1.3)])


DACH = form([(0, -HALB), (0, HALB), (LANG, HALB), (LANG, -HALB)])
BEREICH = form([(-7.4, -17.5), (99.4, -17.5), (99.4, 25.4), (-7.4, 25.4)])


def schichten():
    """Flächen von oben nach unten: (Form, Material, Art, Merkmale)"""
    S = []; achse = zug((-20, 0), (125, 0)); dazu = lambda g, mat, art, farbe=None, **m: S.append((g, M[mat], art, {**m, **({"farbe": farbe} if farbe else {})}))
    steig = bussteig(); kante = steig.difference(steig.buffer(-.22, join_style="mitre", mitre_limit=2)); innen = steig.difference(kante)
    dazu(kante, "bord", "bord", BORD, achse=achse)
    # Leitstreifen für Blinde mit Feldern an jeder Haltestelle, dunkle Streifen in den Säulenreihen
    felder = []; streif = [zug((.2, 1.35), (92, 1.35)).buffer(.15, cap_style="flat")]
    for _, seite, s in STEIGE:
        if seite > 0: felder += [form([(s + .75, .92), (s + 1.55, .92), (s + 1.55, 1.8), (s + .75, 1.8)]), form([(s + 2.1, 1.5), (s + 2.85, 1.5), (s + 2.85, 2.1), (s + 2.1, 2.1)])]
        else: felder += [form([(s + 4.2, .5), (s + 5.0, .5), (s + 5.0, 1.25), (s + 4.2, 1.25)]), form([(s + 4.2, -1.8), (s + 5.0, -1.8), (s + 5.0, -1.1), (s + 4.2, -1.1)])]; streif.append(zug((s + 4.6, .5), (s + 4.6, -1.1)).buffer(.15, cap_style="flat"))
    noppen = shapely.union_all(felder); dazu(noppen, "noppen", "platz", LEIT, achse=achse); dazu(shapely.union_all(streif), "rippen", "platz", LEIT, achse=achse)
    dazu(shapely.union_all([zug((-.3, v), (92, v)).buffer(.08, cap_style="flat").intersection(innen) for v in (1.975, -1.975)]), "kleinstein", "platz", DUNKEL, achse=achse)
    dazu(innen, "grossplatte", "platz", PLATTE, achse=achse)
    # Busparkplätze am Bahnhof: runde Pflanzinseln an beiden Enden, Schlitzrinne zur Fahrspur
    for s, r in ((4.9, 3.5), (86.8, 3.45)): i = Point(ort(s, 20.4)).buffer(r); dazu(i.buffer(.16).difference(i), "bord", "bord", BORD); dazu(i, "mulch", "beet", (92, 84, 58))
    dazu(zug((4.4, 14.72), (87.6, 14.72)).buffer(.14, cap_style="flat"), "rinne", "rinne", (150, 150, 146), tief=1, achse=achse)
    # Buchten aus hellem Beton
    linse = form([(-1.0, 0), (-.75, 3), (-.2, 5), (1.5, 6.4), (4, 8.1), (7.5, 9.0), (86, 9.05), (89, 8.1), (91.2, 6.3), (93.6, 3.4), (94.5, 0), (93.6, -3.4), (91.4, -6.2), (89, -8.0), (86, -9.0), (8, -9.0), (5.2, -8.4), (2, -6.4), (-.2, -5), (-.75, -3)]).buffer(-1.5).buffer(1.5)
    fugen = shapely.union_all([zug((s, -9.2), (s, 9.2)).buffer(.03, cap_style="flat") for s in (11.9, 28.7, 45.6, 62.0, 75.0)])
    dazu(linse.intersection(fugen), "asphalt", "bahn", (70, 68, 66), tief=1); dazu(linse, "beton", "bahn", BETON, tief=1)
    rand = [(-7.3, -14.4), (12.6, -14.4), (14.6, -14.75), (16.4, -15.75), (18.0, -16.75), (20.2, -17.3), (99.25, -17.3)]; g = zug(*rand)
    dazu(g.buffer(.15, single_sided=True, cap_style="flat"), "bord", "bord", BORD); dazu(zug((99.4, -17.3), (99.4, 24.0)).buffer(.15, cap_style="flat"), "bord", "bord", BORD)
    dazu(form([*rand[1:], (99.25, -14.5), (12.6, -14.4)]).buffer(0), "beton", "bahn", BETON, tief=1)
    dazu(form([*rand, (99.25, 25.2), (-7.3, 25.2)]).buffer(0), "asphalt", "bahn", tief=1)
    # Gehweg zur Stadt hin, oberhalb der Stützmauer
    dazu(form([(-6, -19.3), (99.3, -19.3), (99.3, -17.4), (20.2, -17.4), (18, -16.9), (12.6, -14.5), (-6, -14.5)]).buffer(0), "platten", "gehweg", (176, 160, 149), achse=achse)
    return S


def markierung(linie, setze):
    l = lambda a, b, breit, *m: linie(ort(*a), ort(*b), breit, *m); r = lambda s, q: (E * s + N * q) / np.hypot(s, q)
    for k in range(9): l((7.85 + 8.15 * k, 15.0), (18.0 + 8.15 * k, 24.6), .26)                               # schräge Busparkplätze
    for k in range(8): setze("bus", ort(17.5 + 8.05 * k, 20.0), r(-10.15, -9.6), 2.9, 4.2)
    for q in (24.72, 25.28): l((3.6, q), (88.2, q), .20)
    bogen = lambda sm, a, b, rs: [(sm + rs * np.cos(np.radians(w)), 20.0 + 5.28 * np.sin(np.radians(w))) for w in np.linspace(a, b, 13)]
    for p in (bogen(3.6, 90, 270, 4.0), bogen(88.2, -90, 90, 3.6)):
        for a, b in zip(p[:-1], p[1:]): l(a, b, .26)
    l((-.45, 1.5), (-.45, 17.6), .26); l((-7.2, 14.0), (-7.2, -4.0), .16, 5)
    for s in (25.5, 49.5, 71.0): setze("gerade", ort(s, 12.0), r(-1, 0), .8, 5.0)
    for s in (16.0, 42.0, 70.0): setze("gerade", ort(s, -11.6), r(1, 0), .8, 5.0)
    l((94.6, 0), (99.2, 0), 4.0, 4)                                                                            # Zebrastreifen zur Unterführung am Bankhaus


if __name__ == "__main__":
    g = bussteig(); print("Bussteig %.0f m², gültig %s" % (g.area, g.is_valid)); [print(a, round(f.area, 1), f.is_valid) for f, m, a, _ in schichten()]
