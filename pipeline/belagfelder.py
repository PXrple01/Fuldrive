"""Echte Pflastermuster wichtiger Plätze und Straßen, abgemessen auf dem Luftbild (20 cm) und auf entzerrten Straßenfotos.

Jedes Feld hat eine Verlegerichtung, einen Grundbelag und Muster darüber (Streifen, Rinnen, Raster). Es ersetzt nur Gehwege und Plätze,
Fahrbahnen und Grünflächen bleiben, wie sie sind.  Eingebaut in flaechen.py mit anwenden(S, B)."""
import numpy as np, shapely
from shapely import LineString, Polygon
from gebiet import MITTE
from material import M

MM = np.array(MITTE, float)
ARTEN = ("gehweg", "gehflaeche", "platz", "weg", "hof", "zufahrt", "pfad", "insel")


class Feld:
    """Rechtwinkliges Netz: Ursprung O (Meter ab der Mitte), u zählt in Richtung EX, w in Richtung NX (links davon)"""
    def __init__(self, name, O, EX, form, grund, farbe, arten=ARTEN):
        self.name, self.O, self.EX = name, np.array(O, float), np.array(EX, float) / np.hypot(*EX); self.NX = np.array([-self.EX[1], self.EX[0]]); self.form = self.flaeche(form); self.grund, self.farbe, self.arten = M[grund], farbe, arten; self.muster = []; self.auch = set()        # auch: diese Beläge werden auch auf der Fahrbahn ersetzt (Fußgängerzone)
    def ort(self, u, w): return self.O + self.EX * u + self.NX * w + MM
    def flaeche(self, p): return shapely.make_valid(Polygon([self.ort(*q) for q in p]))
    def kasten(self, u0, u1, w0, w1): return self.flaeche([(u0, w0), (u1, w0), (u1, w1), (u0, w1)])
    def dazu(self, geom, mat, farbe, dreh=0): self.muster.append((geom.intersection(self.form), M[mat], farbe, dreh)); return self
    def achse(self, dreh=0): a, b = (self.EX, self.NX) if not dreh else (self.NX, self.EX); return LineString([self.O + MM - a * 500, self.O + MM + a * 500])


def bahnhof():
    # Oben an Straße und Bahnhof: rötliche Platten ohne Raster
    oben = Feld("Bahnhofstraße oben", (518.2, 243.4), (.6359, -.7718), [(-100, -4), (80, -4), (80, 60), (-100, 60)], "platten", (170, 154, 148))
    # Unterer Platz und Bahnhofstraße bis zum Universitätsplatz: Platten 40 x 40, Raster aus kleinen graugrünen Steinen alle 4 m
    f = Feld("Bahnhofsplatz", (518.2, 243.4), (.6359, -.7718), [(-38, -3), (33, -3), (33, -30), (18, -48), (13, -60), (13, -352), (-21, -352), (-21, -46), (-38, -44)], "platten", (172, 157, 151), arten=ARTEN + ("bahn",)); DUNKEL, GRUEN, HELL = (104, 94, 88), (164, 164, 157), (178, 170, 159); f.auch = {M["kleinstein"], M["pflaster"], M["kopfstein"], M["bogen"]}
    f.dazu(f.kasten(-7.45, 17.0, -15.38, -14.93), "waschbeton", (232, 227, 214)).dazu(f.kasten(17.0, 30, -15.27, -15.04), "kleinstein", (170, 176, 172))                                   # weißer Streifen
    f.dazu(f.kasten(-7.82, -7.50, -352, -4.6), "rippen", (82, 86, 90)).dazu(f.kasten(-8.38, -7.82, -352, -4.6), "platten", HELL).dazu(f.kasten(-7.50, -6.94, -352, -4.6), "platten", HELL)      # Rinne zwischen hellen Platten
    f.dazu(f.kasten(-.02, .12, -31.5, -4.2), "kleinstein", DUNKEL, 1).dazu(f.kasten(-15.97, -15.83, -19.5, -9.6), "kleinstein", DUNKEL, 1).dazu(f.kasten(-15.9, .05, -19.57, -19.43), "kleinstein", DUNKEL)
    f.dazu(f.flaeche([(.12, -33.5), (.12, -20.5), (.30, -20.5), (.95, -33.5)]), "betonplatte", (168, 174, 166), 1)                                                                          # schmaler grünlicher Keil
    f.dazu(f.kasten(17.0, 17.6, -15.2, -9.0), "kleinstein", (158, 166, 164), 1)
    f.dazu(shapely.union_all([f.kasten(.05 + 4 * k - .065, .05 + 4 * k + .065, -352, -3) for k in range(-10, 9)]), "kleinstein", GRUEN, 1).dazu(shapely.union_all([f.kasten(-38, 33, -3.45 - 4 * k - .065, -3.45 - 4 * k + .065) for k in range(0, 88)]), "kleinstein", GRUEN)
    return [f, oben]


FELDER = None


def anwenden(S, B):
    global FELDER
    if FELDER is None: FELDER = bahnhof()
    fest = {M[n] for n in ("noppen", "rippen", "bord", "rinne", "grossplatte", "kleinstein")}
    for f in FELDER:
        if not B.intersects(f.form): continue
        aus = []
        for g, mat, art, m in S:
            if art not in f.arten or mat in fest and mat not in f.auch or art == "bahn" and mat not in f.auch or m.get("feld") or not g.intersects(f.form): aus.append((g, mat, art, m)); continue
            t = g.intersection(f.form); m2 = {k: v for k, v in m.items() if k not in ("achse", "k", "axis", "tief")}
            for q, qm, qf, dreh in f.muster:
                if q.intersects(t): aus.append((q.intersection(t), qm, art, {**m2, "farbe": qf, "achse": f.achse(dreh), "feld": 1}))
            aus.append((t, f.grund, art, {**m2, "farbe": f.farbe, "achse": f.achse(), "feld": 1})); aus.append((g, mat, art, m))
        S = aus
    return S
