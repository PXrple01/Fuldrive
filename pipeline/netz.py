"""Macht Straßenlinien fahrbar, damit niemand gegen eine Wand fährt (wird von verkehr.py benutzt).

Die Straßenlinien der Karte sind auf ein, zwei Meter genau. In engen Gassen laufen sie manchmal direkt an einer
Hauswand entlang. Hier rücken sie so weit weg, dass ein Auto durchpasst. Wo gar kein Auto durchpasst, wird die
Stelle als "zu eng" markiert."""
import json
import numpy as np
import shapely
from gebiet import ZWISCHEN, WEB, MITTE, LINKS, OBEN, RAND

LUFT = 1.9                     # so weit soll die Straßenmitte von jeder Wand weg sein
AUTO = 1.05                    # weniger geht nicht: halbe Autobreite plus etwas Platz


def waende():
    """Alle Wände als Strecken mit der Richtung nach draußen. Dächer auf Stützen zählen nicht."""
    f = json.load(open(ZWISCHEN / "fassaden.json"))
    a = np.array([[w["x"], w["y"], w["z"], w["nx"], w["ny"], w["b"], w["t"]] for w in f])
    dgm = np.load(ZWISCHEN / "gelaende.npy", mmap_mode="r")
    m = a[:, :2] + a[:, 3:5] * 0.8 + np.c_[-a[:, 4], a[:, 3]] * a[:, 5:6] / 2
    grund = dgm[np.clip((OBEN + RAND - m[:, 1]).astype(int), 0, dgm.shape[0] - 1), np.clip((m[:, 0] - LINKS + RAND).astype(int), 0, dgm.shape[1] - 1)]
    a = a[(a[:, 2] - grund < 2.3) & (a[:, 2] + a[:, 6] - grund > 0.4)]
    p = a[:, :2]
    q = p + np.c_[-a[:, 4], a[:, 3]] * a[:, 5:6]
    return shapely.linestrings(np.stack([p, q], 1)), a[:, 3:5]


def bruecken():
    """Je Brücke: Umriss der Fahrbahn, Achse, Höhe über dem Boden"""
    for b in json.load(open(WEB / "bruecken.json"))["bruecken"]:
        q = np.c_[b["x"], b["y"]] / 100 + MITTE
        r = np.gradient(q, axis=0)
        r /= np.hypot(*r.T)[:, None]
        n = np.c_[-r[:, 1], r[:, 0]]
        li, re = np.array(b["links"]) / 100, np.array(b["rechts"]) / 100
        frei = (np.array(b["h"]) - np.array(b["boden"])) / 100
        yield dict(q=q, r=r, n=n, halb=float(np.median(li + re) / 2), frei=frei, flaeche=shapely.Polygon(np.r_[q + n * li[:, None], (q - n * re[:, None])[::-1]]).buffer(0))


def torwege():
    """Flächen der Torbögen (z. B. Paulustor): dort führt die Straße durch ein Haus"""
    tore = [shapely.LineString([t[0:2], t[2:4]]).buffer(max(t[4] - 0.4, 1.0), cap_style="square") for t in json.load(open(ZWISCHEN / "tore.json"))]
    return shapely.union_all(tore).buffer(0.3)


def wegschieben(stuecke):
    """stuecke: Liste (Kennung, Punkte n × 2, Punktnummern). Gleiche Nummer = gleicher Ort, dort bleiben Straßen verbunden.
    Zurück: Liste (Kennung, verschobene Punkte, je Strecke "zu eng?")"""
    W, N = waende()
    wand, tore = shapely.STRtree(W), torwege()
    nummer, orte = {}, []

    def punkt(xy, k):
        if k not in nummer:
            nummer[k] = len(orte)
            orte.append(tuple(xy))
        return nummer[k]

    # Netz in Punkte und Strecken zerlegen; nah an Wänden kommt alle 2 m ein Punkt dazu
    alle = shapely.linestrings(np.concatenate([np.stack([p[:-1], p[1:]], 1) for _, p, _ in stuecke]))
    eng = np.zeros(len(alle), bool)
    eng[wand.query(alle, predicate="dwithin", distance=LUFT)[0]] = True
    decks = list(bruecken())
    for b in decks:
        eng |= shapely.intersects(alle, b["flaeche"])
    ketten, i, zusatz = [], 0, set()
    for kopf, p, ids in stuecke:
        kette = [punkt(p[0], ids[0])]
        for q, (a, b) in enumerate(zip(p[:-1], p[1:])):
            n = max(1, int(np.ceil(np.hypot(*(b - a)) / 2))) if eng[i] else 1
            for t in range(1, n + 1):
                k = punkt(a + (b - a) * t / n, ids[q + 1] if t == n else (i, t))
                if t < n:
                    zusatz.add(k)
                if k != kette[-1]:
                    kette.append(k)
            i += 1
        if len(kette) > 1:
            ketten.append((kopf, kette))
    P = np.array(orte, float)
    start = P.copy()
    kanten = np.unique(np.sort(np.concatenate([np.c_[k[:-1], k[1:]] for _, k in ketten]), 1), axis=0)

    # Punkte Schritt für Schritt von der nächsten Wand wegschieben und dabei die Linie glatt halten
    frei = ~shapely.contains(tore, shapely.points(P))
    # Auf Brücken: welche Punkte gehören zur oberen Straße (sie verläuft längs)? Sie sollen in der Mitte der Fahrbahn bleiben
    richtung = np.zeros_like(P)
    for _, k in ketten:
        v = np.gradient(P[k], axis=0)
        richtung[k] = v / np.maximum(np.hypot(*v.T), 1e-6)[:, None]
    oben = []
    for b in decks:
        k = np.flatnonzero(shapely.contains_xy(b["flaeche"].buffer(2.5), P))
        j = np.argmin(np.hypot(P[k, None, 0] - b["q"][None, :, 0], P[k, None, 1] - b["q"][None, :, 1]), 1) if len(k) else np.zeros(0, int)
        gut = (np.abs((richtung[k] * b["r"][j]).sum(1)) > 0.8) & (b["frei"][j] > 0.3)
        oben.append((k[gut], b))
    for runde in range(60):
        for k, b in oben:
            j = np.argmin(np.hypot(P[k, None, 0] - b["q"][None, :, 0], P[k, None, 1] - b["q"][None, :, 1]), 1) if len(k) else np.zeros(0, int)
            quer = ((P[k] - b["q"][j]) * b["n"][j]).sum(1)
            grenze = max(0.0, b["halb"] - 2.0)
            P[k] += b["n"][j] * ((np.clip(quer, -grenze, grenze) - quer) * 0.5)[:, None]
        pt = shapely.points(P)
        i, w = wand.query(pt, predicate="dwithin", distance=LUFT)
        ok = frei[i]
        i, w = i[ok], w[ok]
        d = shapely.distance(pt[i], W[w])
        o = np.argsort(d, kind="stable")
        i, w, d = i[o], w[o], d[o]
        i, eins = np.unique(i, return_index=True)
        w, d = w[eins], d[eins]
        ort = shapely.line_locate_point(W[w], pt[i])
        q = shapely.line_interpolate_point(W[w], ort)
        v = P[i] - np.c_[shapely.get_x(q), shapely.get_y(q)]
        mitten = (ort > 0.01) & (ort < shapely.length(W[w]) - 0.01)
        innen = (mitten & ((v * N[w]).sum(1) < 0)) | (d < 0.02)               # Punkt liegt im Haus: nach draußen schieben
        r = np.where(innen[:, None], N[w], v / np.maximum(d, 1e-6)[:, None])
        weit = np.where(innen, d + LUFT, LUFT - d)
        P[i] += r * np.minimum(weit * 0.6, 0.6 * 0.95 ** runde)[:, None]
        # glätten: nur Punkte, die schon bewegt wurden oder neu sind
        if runde < 50:
            summe, zahl = np.zeros_like(P), np.zeros(len(P))
            for a, b in ((0, 1), (1, 0)):
                np.add.at(summe, kanten[:, a], P[kanten[:, b]] - start[kanten[:, b]])
                np.add.at(zahl, kanten[:, a], 1)
            weich = np.zeros(len(P), bool)
            weich[list(zusatz)] = True
            P[weich] += 0.25 * ((summe[weich] / zahl[weich, None]) - (P[weich] - start[weich]))
    versatz = np.hypot(*(P - start).T)

    # Wo passt immer noch kein Auto durch?
    strecke = shapely.linestrings(np.stack([P[kanten[:, 0]], P[kanten[:, 1]]], 1))
    aussen = shapely.difference(strecke, tore)
    schmal = np.zeros(len(kanten), bool)
    schmal[wand.query(aussen, predicate="dwithin", distance=AUTO)[0]] = True
    schmal = {tuple(k) for k in kanten[schmal]}
    zu_eng = lambda a, b: (min(a, b), max(a, b)) in schmal

    # Überflüssige Zwischenpunkte wieder weglassen
    aus = []
    for kopf, kette in ketten:
        liste, eng_da, k = [kette[0]], [], 0
        while k + 1 < len(kette):
            e, m = zu_eng(kette[k], kette[k + 1]), k + 1
            while m + 1 < len(kette) and kette[m] in zusatz and zu_eng(kette[m], kette[m + 1]) == e:
                a, b, c = P[kette[k]], P[kette[m + 1]], P[kette[k + 1:m + 1]]
                if shapely.distance(shapely.points(c), shapely.LineString([a, b])).max() > 0.12:
                    break
                m += 1
            liste.append(kette[m]); eng_da.append(e)
            k = m
        aus.append((kopf, P[liste], eng_da))
    v = versatz[versatz > 0.1]
    print("Straßen von Wänden weggeschoben: %d Punkte, im Mittel %.1f m, höchstens %.1f m" % (len(v), v.mean() if len(v) else 0, versatz.max()))
    return aus


def platz(linien, weit=6.0, schritt=3.0):
    """Wie viel Platz ist links und rechts jeder Linie bis zur nächsten Wand? Zurück: n × 2 (links, rechts) in Metern, höchstens "weit" """
    W, _ = waende()
    wand, tore = shapely.STRtree(W), torwege()
    pt, ri, wer = [], [], []
    for i, p in enumerate(linien):
        l = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        for s in np.arange(min(schritt / 2, l[-1] / 2), l[-1], schritt):
            j = min(int(np.searchsorted(l, s, side="right")) - 1, len(p) - 2)
            r = (p[j + 1] - p[j]) / max(l[j + 1] - l[j], 1e-6)
            pt.append(p[j] + r * (s - l[j])); ri.append(r); wer.append(i)
    pt, ri, wer = np.array(pt), np.array(ri), np.array(wer)
    aus = np.full((len(linien), 2), weit)
    a, w = wand.query(shapely.points(pt), predicate="dwithin", distance=weit)
    ok = ~shapely.contains(tore, shapely.points(pt))[a]
    a, w = a[ok], w[ok]
    q = shapely.line_interpolate_point(W[w], shapely.line_locate_point(W[w], shapely.points(pt[a])))
    v = np.c_[shapely.get_x(q), shapely.get_y(q)] - pt[a]
    quer, laengs = ri[a, 0] * v[:, 1] - ri[a, 1] * v[:, 0], (ri[a] * v).sum(1)
    neben = np.abs(laengs) < 2.2
    d = np.hypot(*v.T)
    np.minimum.at(aus, (wer[a[neben]], (quer[neben] < 0).astype(int)), np.maximum(np.abs(quer[neben]), d[neben] * .7))
    return aus
