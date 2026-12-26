"""Barocke Turmhauben und die Domkuppel.

Im amtlichen Modell enden alle Türme als einfache Pyramide. Beim Dom und bei der Stadtpfarrkirche sieht das falsch aus:
Dort sitzen achteckige Aufsätze, geschwungene Hauben, Laternen, Kugel und Kreuz. Die Höhen und Breiten hier sind aus dem
amtlichen Oberflächenmodell (DOM1) und aus Straßenfotos abgelesen. Alles besteht aus einfarbigen Flächen (Sorte SAUM)."""
import cv2
import numpy as np
from shapely.geometry import LineString, Polygon

SCHIEFER, RIPPE, GOLD, DUNKEL = (92, 96, 104), (76, 80, 88), (206, 160, 66), (44, 48, 54)
SANDSTEIN, GESIMS = (210, 176, 138), (184, 148, 114)            # Dom
TUER, WAPPEN, NISCHE = (104, 60, 46), (150, 52, 44), (150, 120, 92)
ROTSTEIN = (184, 112, 92)                                       # Stadtpfarrkirche
REGELMAESSIG = 2 - 2 ** 0.5                                     # so viel schneidet ein regelmäßiges Achteck von den Ecken ab


class Teile:
    """Sammelt Flächen je Farbe in Stücken mit höchstens 250 Punkten"""
    def __init__(self):
        self.farben = {}

    def dazu(self, farbe, punkte, dreiecke):
        liste = self.farben.setdefault(tuple(int(v) for v in farbe), [])
        if not liste or liste[-1][2] + len(punkte) > 250:
            liste.append([[], [], 0])
        s = liste[-1]
        s[0].append(np.asarray(punkte, float)); s[1].append(np.asarray(dreiecke, int).ravel() + s[2]); s[2] += len(punkte)

    def fertig(self):
        return [(f, np.concatenate(p), np.concatenate(d)) for f, liste in self.farben.items() for p, d, _ in liste]


def rund(n):
    return lambda r, w: np.c_[np.cos(w + (np.arange(n) + .5) * 2 * np.pi / n), np.sin(w + (np.arange(n) + .5) * 2 * np.pi / n)] * r


def achteck(schnitt=REGELMAESSIG):
    """Quadrat mit abgeschnittenen Ecken; r ist der Abstand von der Mitte zu den vier Hauptseiten"""
    def form(r, w):
        s = 1 - schnitt
        p = np.array([[1, -s], [1, s], [s, 1], [-s, 1], [-1, s], [-1, -s], [-s, -1], [s, -1]]) * r
        return p @ np.array([[np.cos(w), np.sin(w)], [-np.sin(w), np.cos(w)]])
    return form


def mantel(t, farbe, mitte, w, form, profil, deckel=False):
    """Zieht eine Form an einem Profil hoch. profil: Liste (Größe, Höhe) von unten nach oben"""
    ringe = [np.c_[form(r, w) + mitte, np.full(len(form(1, w)), z)] for r, z in profil]
    n = len(ringe[0])
    for a, b in zip(ringe, ringe[1:]):
        t.dazu(farbe, np.concatenate([a, b]), [x for i in range(n) for j in [(i + 1) % n] for x in (i, j, j + n, i, j + n, i + n)])
    if deckel:
        t.dazu(farbe, ringe[-1], [x for i in range(1, n - 1) for x in (0, i, i + 1)])


def quader(t, farbe, mitte, u, a, b, z0, z1):
    """Kasten, halbe Kantenlängen a (in Richtung u) und b"""
    v = np.array([-u[1], u[0]])
    e = [mitte + u * a * i + v * b * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    d = [x for i in range(4) for j in [(i + 1) % 4] for x in (i, j, j + 4, i, j + 4, i + 4)]
    t.dazu(farbe, [[*q, z] for z in (z0, z1) for q in e], d + [4, 5, 6, 4, 6, 7, 0, 2, 1, 0, 3, 2])


def richtungen(w, n=4):
    return [np.array([np.cos(w + k * 2 * np.pi / n), np.sin(w + k * 2 * np.pi / n)]) for k in range(n)]


def oeffnung(t, farbe, mitte, richtung, abstand, breit, z0, z1):
    """Rundbogenöffnung, flach vor die Wand gesetzt"""
    v, r = np.array([-richtung[1], richtung[0]]), breit / 2
    w = np.linspace(0, np.pi, 9)
    form = np.r_[[[r, z0]], np.c_[np.cos(w) * r, z1 - r + np.sin(w) * r], [[-r, z0]]]
    t.dazu(farbe, np.c_[mitte + richtung * abstand + v * form[:, :1], form[:, 1]], [x for i in range(1, len(form) - 1) for x in (0, i, i + 1)])


def fenster(t, rahmen, mitte, richtung, abstand, breit, z0, z1, rand=.28):
    oeffnung(t, rahmen, mitte, richtung, abstand, breit + 2 * rand, z0 - rand, z1 + rand)
    oeffnung(t, DUNKEL, mitte, richtung, abstand + .05, breit, z0, z1)


def uhr(t, mitte, richtung, abstand, z, r):
    v, w = np.array([-richtung[1], richtung[0]]), np.arange(20) * np.pi / 10
    for farbe, g, d in ((GOLD, r, 0), (DUNKEL, r * .84, .04)):
        t.dazu(farbe, np.c_[mitte + richtung * (abstand + d) + v * (np.cos(w) * g)[:, None], z + np.sin(w) * g], [x for i in range(1, 19) for x in (0, i, i + 1)])
    for w, lang in ((.9, .5), (2.6, .72)):                       # Zeiger
        e, q = np.array([np.cos(w), np.sin(w)]), np.array([-np.sin(w), np.cos(w)]) * .05
        f = np.array([-q, e * r * lang - q, e * r * lang + q, q])
        t.dazu(GOLD, np.c_[mitte + richtung * (abstand + .08) + v * f[:, :1], z + f[:, 1]], [0, 1, 2, 0, 2, 3])


def figur(t, farbe, ort, z, k=1.0):
    """Angedeutete Heiligenfigur, zwei Meter hoch (mal k)"""
    mantel(t, farbe, ort, 0, rund(8), [(a * k, z + b * k) for a, b in ((.34, 0), (.36, .5), (.27, 1.05), (.33, 1.4), (.26, 1.58), (.09, 1.66), (.15, 1.75), (.15, 1.9), (.02, 2.02))])


def dreieck(t, farbe, mitte, q, d, halb, z0, z1, vorn, dick):
    """Dreiecksgiebel als Körper: Breite 2*halb in Richtung q, Vorderseite `vorn` Meter vor `mitte` in Richtung d"""
    e = np.array([[*(mitte + d * a + q * x), z] for a in (vorn, vorn - dick) for x, z in ((-halb, z0), (halb, z0), (0, z1))])
    t.dazu(farbe, e, [0, 1, 2, 3, 5, 4, 1, 4, 5, 1, 5, 2, 0, 2, 5, 0, 5, 3, 0, 3, 4, 0, 4, 1])


def kreuz(t, mitte, u, kugel, spitze, r):
    """Goldene Kugel in der Höhe `kugel` und ein Kreuz bis `spitze`"""
    mantel(t, GOLD, mitte, 0, rund(10), [(r * np.cos(a) + .01, kugel + r * np.sin(a)) for a in np.linspace(-1.5, 1.5, 7)])
    quader(t, GOLD, mitte, u, .07, .07, kugel, spitze)
    v, z = np.array([-u[1], u[0]]), kugel + (spitze - kugel) * .68
    quader(t, GOLD, mitte, v, (spitze - kugel) * .22, .07, z - .07, z + .07)


def vase(t, farbe, ort, u, z, k=1.0):
    quader(t, farbe, ort, u, .48 * k, .48 * k, z, z + 1.1 * k)
    mantel(t, farbe, ort, 0, rund(8), [(a * k, z + b * k) for a, b in ((.2, 1.1), (.42, 1.45), (.46, 1.85), (.2, 2.35), (.27, 2.55), (.14, 2.8), (.03, 3.3))])


def domfassade(t, mitte, u, halb, first, umriss):
    """Schauseite zum Domplatz zwischen den Türmen: Portal, Säulen, Figurennischen, großes Fenster, Giebel mit Figur"""
    d = max(richtungen(np.arctan2(u[1], u[0])), key=lambda r: r[0])           # zeigt nach Osten zum Platz
    q, g = np.array([-d[1], d[0]]), first - 31.5                             # g = Höhe des Platzes
    o = mitte + d * (max((np.array(umriss.exterior.coords) - mitte) @ d) - .8)
    ort = lambda x, vor=0.0: o + q * x + d * vor
    kasten = lambda farbe, x, breit, vor, z0, z1: quader(t, farbe, ort(x, vor / 2 - .3), q, breit, vor / 2 + .3, g + z0, g + z1)
    kasten(SANDSTEIN, 0, 6.35, 0, -1, 27)
    kasten(GESIMS, 0, 6.45, .3, -1, 1.3)
    for x in (-6.0, -3.35, -2.15, 2.15, 3.35, 6.0):                          # Säulen im Erdgeschoss
        kasten(GESIMS, x, .56, .95, -1, 2.5)
        mantel(t, SANDSTEIN, ort(x, .42), 0, rund(12), [(.52, g + 2.5), (.52, g + 2.7), (.44, g + 2.8), (.45, g + 7), (.39, g + 13.0), (.5, g + 13.15)])
        kasten(GESIMS, x, .52, .94, 13.15, 13.7)
    for z0, z1, vor, breit in ((13.7, 14.5, .85, 6.5), (14.5, 14.75, 1.1, 6.6), (14.75, 15.3, 1.35, 6.75), (26.3, 27.0, .6, 6.45), (27.0, 27.5, .95, 6.65)):
        kasten(GESIMS, 0, breit, vor, z0, z1)
    for k in range(3):                                                       # Stufen und Portal
        kasten(GESIMS, 0, 2.0 + .4 * (3 - k), .7 + .45 * (3 - k), -1, .16 * (k + 1))
    kasten(GESIMS, 0, 1.72, .22, 0, 5.4)
    oeffnung(t, TUER, o, d, .24, 2.2, g + .45, g + 4.8)
    for z in (1.3, 2.4, 3.5):
        for x in (-.52, .52):
            kasten(tuple(int(c * .72) for c in TUER), x, .36, .27, z - .35, z + .5)
    dreieck(t, GESIMS, o, q, d, 2.05, g + 5.4, g + 6.7, .55, .6)
    kasten(WAPPEN, 0, .42, .62, 7.0, 8.1)
    kasten(GOLD, 0, .30, .66, 8.1, 8.45)
    for x in (-4.67, 4.67):                                                  # Nischen mit Figuren
        fenster_ = lambda z0, z1, b: (oeffnung(t, GESIMS, ort(x), d, .03, b + .5, g + z0 - .2, g + z1 + .25), oeffnung(t, NISCHE, ort(x), d, .06, b, g + z0, g + z1))
        fenster_(4.4, 7.9, 1.35); kasten(GESIMS, x, .5, .6, 4.0, 4.4); figur(t, GESIMS, ort(x, .3), g + 4.4, 1.4)
        fenster_(17.6, 20.8, 1.2); kasten(GESIMS, x, .45, .55, 17.2, 17.6); figur(t, GESIMS, ort(x, .28), g + 17.6, 1.3)
        oeffnung(t, GESIMS, ort(x), d, .03, 1.5, g + 22.0, g + 24.4); oeffnung(t, DUNKEL, ort(x), d, .06, 1.0, g + 22.25, g + 24.15)
    for x in (-5.9, -3.2, 3.2, 5.9):                                         # Pfeiler im Obergeschoss
        kasten(GESIMS, x, .52, .42, 15.3, 16.6); kasten(SANDSTEIN, x, .42, .32, 16.6, 25.6); kasten(GESIMS, x, .5, .42, 25.6, 26.3)
    fenster(t, GESIMS, o, d, .04, 3.0, g + 16.6, g + 25.2, .42)
    for x in (-.75, 0, .75):
        kasten(GESIMS, x, .05, .13, 16.6, 23.4)
    for z in np.arange(17.8, 23.6, 1.3):
        kasten(GESIMS, 0, 1.5, .13, z, z + .09)
    dreieck(t, GESIMS, o, q, d, 6.75, g + 27.5, g + 32.6, .5, 1.3)
    dreieck(t, SANDSTEIN, o, q, d, 5.6, g + 27.9, g + 32.05, .55, .3)
    uhr_ = np.arange(20) * np.pi / 10
    for farbe, r, vor in ((GESIMS, .95, .58), (DUNKEL, .72, .62)):           # rundes Fenster im Giebel
        t.dazu(farbe, np.c_[ort(0, vor) + q * (np.cos(uhr_) * r)[:, None], g + 29.6 + np.sin(uhr_) * r], [x for i in range(1, 19) for x in (0, i, i + 1)])
    quader(t, GESIMS, ort(0, 0), q, .5, .5, g + 32.0, g + 33.2)
    figur(t, GESIMS, ort(0, 0), g + 33.2, 1.5)
    for x in (-6.1, 6.1):
        vase(t, SANDSTEIN, ort(x, .1), q, g + 27.5, .9)


def domturm(t, mitte, u, halb, c, seite):
    """Aufsatz der beiden Domtürme. c = Höhe des Gesimses, auf dem das achteckige Geschoss steht"""
    w, m, form = np.arctan2(u[1], u[0]), min(halb), achteck(.40)
    v = np.array([-u[1], u[0]])
    vorn = max(richtungen(w), key=lambda r: r[0])                 # Seite zum Domplatz
    quader(t, GESIMS, mitte, u, halb[0] + .25, halb[1] + .25, c - 22.3, c - 21.5)
    quader(t, GESIMS, mitte, u, halb[0] + .55, halb[1] + .55, c - 21.5, c - 20.7)
    fenster(t, GESIMS, mitte, vorn, seite(vorn) + .03, 1.7, c - 18.6, c - 12.4, .35)
    fenster(t, GESIMS, mitte, vorn, seite(vorn) + .03, 1.7, c - 30.6, c - 25.0, .35)
    for i in (-1, 1):                                            # Eckpfeiler, in jedem Stockwerk etwas schmaler
        for j in (-1, 1):
            e = mitte + u * (halb[0] - .5) * i + v * (halb[1] - .5) * j
            for z0, z1, b in ((c - 37, c - 34, .72), (c - 34, c - 22.3, .60), (c - 20.7, c - 8.5, .57), (c - 8.1, c - .7, .54)):
                quader(t, GESIMS, e, u, b, b, z0, z1)
    for d in richtungen(w):                                      # Glockenfenster und Uhr am Schaft
        fenster(t, GESIMS, mitte, d, seite(d) + .03, 1.7, c - 5.6, c - 1.7)
        uhr(t, mitte, d, seite(d) + .05, c - 7.0, .85)
    for z, h, a in ((c - 8.5, .45, .30), (c - .75, .45, .25), (c - .30, .50, .55)):       # Gesimse
        quader(t, GESIMS, mitte, u, halb[0] + a, halb[1] + a, z, z + h)
    for i in (-1, 1):
        for j in (-1, 1):
            vase(t, SANDSTEIN, mitte + u * (halb[0] - .35) * i + v * (halb[1] - .35) * j, u, c + .2)
    r = m * .90
    mantel(t, SANDSTEIN, mitte, w, form, [(r + .15, c + .2), (r + .15, c + .8), (r, c + .8), (r, c + 6.4)])
    for d in richtungen(w):
        fenster(t, GESIMS, mitte, d, r + .03, 1.6, c + 1.7, c + 5.2)
    mantel(t, GESIMS, mitte, w, form, [(r, c + 6.3), (r + .35, c + 6.55), (r + .5, c + 6.9), (r + .5, c + 7.1), (r * .8, c + 7.2)])
    mantel(t, SCHIEFER, mitte, w, achteck(.45), [(r * a, c + z) for a, z in
           ((.80, 7.1), (.86, 7.5), (.90, 8.1), (.90, 8.8), (.86, 9.4), (.76, 10.1), (.72, 10.5), (.60, 11.0), (.50, 11.6), (.47, 11.95))])
    # offene Laterne: acht Pfosten, dazwischen sieht man hindurch
    mantel(t, SCHIEFER, mitte, w, achteck(), [(1.75, c + 11.9), (1.75, c + 12.15), (.2, c + 12.2)])
    for d in richtungen(w + np.pi / 8, 8):
        quader(t, SCHIEFER, mitte + d * 1.5, d, .17, .17, c + 12.1, c + 15.1)
    mantel(t, SCHIEFER, mitte, w, achteck(), [(.2, c + 14.6), (1.6, c + 14.65), (1.7, c + 15.05), (2.15, c + 15.3), (2.15, c + 15.5), (1.6, c + 15.9), (1.62, c + 16.5),
           (1.72, c + 17.1), (1.62, c + 17.8), (1.25, c + 18.5), (.80, c + 19.1), (.62, c + 19.7), (.58, c + 20.6), (.62, c + 21.3), (1.0, c + 21.6), (.95, c + 21.9),
           (.58, c + 22.4), (.34, c + 23.2), (.18, c + 24.4), (.12, c + 25.2)])
    kreuz(t, mitte, u, c + 25.5, c + 28.7, .52)


def stadtturm(t, mitte, u, halb, c, seite):
    """Türme der Stadtpfarrkirche: weiß verputzt, Kanten und Bänder aus rotem Sandstein, schlanke Haube mit Laterne"""
    w, v = np.arctan2(u[1], u[0]), np.array([-u[1], u[0]])
    for z in (c - 8.3, c - 16.2, c - 24.0):
        quader(t, ROTSTEIN, mitte, u, halb[0] + .16, halb[1] + .16, z, z + .5)
    quader(t, ROTSTEIN, mitte, u, halb[0] + .25, halb[1] + .25, c - 1.0, c - .45)
    quader(t, ROTSTEIN, mitte, u, halb[0] + .6, halb[1] + .6, c - .45, c + .1)
    for i in (-1, 1):                                            # Eckpfeiler
        for j in (-1, 1):
            quader(t, ROTSTEIN, mitte + u * (halb[0] - .42) * i + v * (halb[1] - .42) * j, u, .5, .5, c - 31, c - .9)
    for d in richtungen(w):
        fenster(t, ROTSTEIN, mitte, d, seite(d) + .03, 1.5, c - 6.2, c - 2.6)
        fenster(t, ROTSTEIN, mitte, d, seite(d) + .03, 1.4, c - 13.6, c - 10.4)
    for d in richtungen(w):                                      # Geländer der Plattform
        q, a = np.array([-d[1], d[0]]), max(halb) + .4
        for z in (c + .55, c + 1.1):
            quader(t, DUNKEL, mitte + d * a, q, a, .04, z, z + .07)
        for k in np.linspace(-a, a, 9):
            quader(t, DUNKEL, mitte + d * a + q * k, q, .03, .03, c + .1, c + 1.15)
    r = min(halb) * .80
    mantel(t, SCHIEFER, mitte, w, achteck(), [(r, c + .1), (r, c + .9), (r * .90, c + 1.5), (r * .76, c + 2.6), (r * .66, c + 3.9), (r * .55, c + 5.2), (r * .43, c + 6.2), (1.65, c + 6.5)])
    mantel(t, SCHIEFER, mitte, w, achteck(), [(1.65, c + 6.45), (1.65, c + 6.8), (1.4, c + 6.85), (1.4, c + 10.3)])
    for d in richtungen(w, 8):
        oeffnung(t, DUNKEL, mitte, d, 1.43, .72, c + 7.3, c + 9.7)
    mantel(t, SCHIEFER, mitte, w, achteck(), [(1.4, c + 10.2), (1.9, c + 10.5), (1.9, c + 10.75), (1.72, c + 11.2), (1.68, c + 11.8), (1.4, c + 12.4), (.85, c + 13.0), (.45, c + 13.6), (.2, c + 14.5), (.12, c + 15.1)])
    kreuz(t, mitte, u, c + 15.4, c + 18.0, .45)


def kuppel(t, mitte, u, halb, c, first, kehle):
    """Vierungskuppel: gekreuzte Satteldächer, achteckige Trommel mit Fenstern, Kuppel mit Rippen, Laterne, Kugel und Kreuz.
    c = Höhe des Trommelgesimses, first und kehle = höchster und tiefster Punkt der angrenzenden Dächer"""
    w, v = np.arctan2(u[1], u[0]), np.array([-u[1], u[0]])
    ort = lambda i, j, z: [*(mitte + u * halb[0] * i + v * halb[1] * j), z]
    ring = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
    t.dazu(SCHIEFER, [ort(0, 0, first)] + [ort(i, j, kehle if i and j else first) for i, j in ring], [x for k in range(8) for x in (0, 1 + k, 1 + (k + 1) % 8)])
    for i, j in ((-1, -1), (-1, 1), (1, -1), (1, 1)):             # kleine Lücken unter den Kehlen schließen
        quader(t, SANDSTEIN, mitte + u * (halb[0] - .55) * i + v * (halb[1] - .55) * j, u, .6, .6, kehle - 12, kehle - .25)
    r = 9.1
    mantel(t, SANDSTEIN, mitte, w, achteck(), [(r + .2, kehle), (r + .2, c - 8.2), (r, c - 8.1), (r, c - .9)])
    for d in richtungen(w, 8):
        fenster(t, GESIMS, mitte, d, r + .04, 2.1, c - 7.4, c - 1.9, .35)
    for d in richtungen(w + np.pi / 8, 8):                        # Eckpfeiler
        quader(t, GESIMS, mitte + d * (r / np.cos(np.pi / 8) - .25), d, .45, .85, kehle, c - .8)
    mantel(t, GESIMS, mitte, w, achteck(), [(r, c - 1.0), (r + .3, c - .8), (r + .65, c - .35), (r + .75, c), (8.6, c + .15)])
    rr, h = 8.6, 9.9
    bogen = [(rr * np.cos(a), c + .1 + h * np.sin(a)) for a in np.linspace(0, 1.36, 12)]
    mantel(t, SCHIEFER, mitte, w, rund(32), bogen)
    for d in richtungen(w + np.pi / 8, 8):
        q = np.array([-d[1], d[0]])
        p = [[*(mitte + d * (x + .16) + q * s * .24), y + .07] for x, y in bogen for s in (-1, 1)]
        t.dazu(RIPPE, p, [x for i in range(len(bogen) - 1) for x in (2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2)])
        vase(t, GESIMS, mitte + d * (r / np.cos(np.pi / 8) + .05), d, c + .05, .62)
    for d in richtungen(w, 8):                                    # kleine Gauben
        quader(t, RIPPE, mitte + d * 7.0, d, .85, .42, c + 4.2, c + 5.7)
        oeffnung(t, DUNKEL, mitte, d, 7.87, .55, c + 4.5, c + 5.5)
    b = c + 9.75
    mantel(t, SCHIEFER, mitte, w, achteck(), [(2.3, b - .5), (2.3, b), (1.8, b + .05), (1.72, b + 5.0)])
    for d in richtungen(w, 8):
        oeffnung(t, DUNKEL, mitte, d, 1.80, .78, b + .9, b + 4.3)
    mantel(t, SCHIEFER, mitte, w, achteck(), [(1.7, b + 4.9), (2.15, b + 5.2), (2.15, b + 5.45), (1.75, b + 5.9), (1.78, b + 6.5), (1.4, b + 7.2), (.8, b + 7.9), (.45, b + 8.6), (.2, b + 9.5)])
    kreuz(t, mitte, u, b + 10.0, b + 12.9, .55)


def art(h):
    """Welche Haube bekommt dieses Gebäudeteil? None = keine"""
    if h["dach"] not in ("3200", "3100") or not h["name"]:
        return None
    p = np.concatenate([r for _, r, _ in h["flaechen"]])
    hoch, breit = np.ptp(p[:, 2]), min(np.ptp(p[:, 0]), np.ptp(p[:, 1]))
    if h["dach"] == "3100":                                       # das kurze Dach zwischen den Domtürmen
        if "Dom und" in h["name"] and hoch > 30 and breit < 3:    # dünne Scheibe vor der Fassade: stört, denn die Fassade wird neu gebaut
            return "weg"
        return "fassade" if "Dom und" in h["name"] and hoch > 30 and 6 < breit < 12 and max(np.ptp(p[:, 0]), np.ptp(p[:, 1])) < 16 else None
    if "Dom und" in h["name"] and hoch > 50:
        return "kuppel" if breit > 14 else "domturm"
    return "stadtturm" if "Stadtpfarrkirche" in h["name"] and hoch > 50 else None


def baue(welche, h):
    """Gibt (Flächenstücke, Höhe des Gesimses) zurück. Oberhalb des Gesimses fallen die amtlichen Wände weg"""
    grund = max((r for a, r, _ in h["flaechen"] if a == "boden"), key=len)
    dach = np.concatenate([r for a, r, _ in h["flaechen"] if a == "dach"])
    o = grund[0, :2]
    (cx, cy), (b, l), w = cv2.minAreaRect((grund[:, :2] - o).astype(np.float32))
    mitte, u, halb = np.array([cx, cy]) + o, np.array([np.cos(np.radians(w)), np.sin(np.radians(w))]), (b / 2, l / 2)
    umriss = Polygon(grund[:, :2])

    def seite(d):                                                 # Abstand von der Mitte bis zur Außenwand
        q = umriss.intersection(LineString([mitte, mitte + d * 30]))
        return float(np.hypot(*(np.array(q.bounds).reshape(2, 2) - mitte).T).max())

    t = Teile()
    if welche == "fassade":
        domfassade(t, mitte, u, halb, float(dach[:, 2].max()), umriss)
        return t.fertig(), None
    if welche == "kuppel":
        c = float(np.median(dach[dach[:, 2] < dach[:, 2].mean(), 2]))
        kuppel(t, mitte, u, halb, c + .3, c - 3.2, c - 12.0)
        return t.fertig(), None
    kante = dach[:, 2]
    c = float(np.median(kante[kante < np.percentile(kante, 60)]))
    {"domturm": domturm, "stadtturm": stadtturm}[welche](t, mitte, u, halb, c, seite)
    return t.fertig(), c
