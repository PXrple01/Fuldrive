"""Findet Stützmauern im amtlichen Geländemodell. Dort ist eine Mauer nur als steile Böschung zu sehen (1-m-Raster).

Wo das Gelände auf zwei Metern kräftig springt und davor und dahinter eben ist, steht eine Mauer. Ihre Linie verläuft auf halber Höhe.
Ergebnis: zwischen/mauern.pkl  [ {xy (n × 2), oben (n), unten (n)} ]; links von der Linie ist oben."""
import pickle, sys, time
import cv2, numpy as np, shapely
from skimage.measure import find_contours
from scipy import ndimage as nd
from shapely import LineString, STRtree
from gebiet import *

DICKE = .15                                       # halbe Breite der Mauerkrone


def probe(g, p):
    return nd.map_coordinates(g, [OBEN + RAND - p[..., 1] - .5, p[..., 0] - LINKS + RAND - .5], order=1, mode="nearest")


def glaetten(l, tol=.3):
    """Gezackte Rasterlinie → möglichst gerade Stücke"""
    p = np.asarray(l.coords); q = p.copy()
    for _ in range(3): q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    return LineString(q).simplify(tol)


def finde(g, haus):
    kreis = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)); hi, lo, hi4, lo4 = cv2.dilate(g, kreis(2)), cv2.erode(g, kreis(2)), cv2.dilate(g, kreis(4)), cv2.erode(g, kreis(4)); rel, rel4 = hi - lo, hi4 - lo4
    gy, gx = np.gradient(g); steig = np.hypot(gx, gy); steil = (rel > .6) & (steig > .30) & ((rel4 < 1.45 * rel) | (steig > 1.05)) & (steig > .42 * rel / 1.6)
    steil = nd.binary_closing(steil, np.ones((3, 3))); nr, n = nd.label(steil, np.ones((3, 3))); gr = nd.sum_labels(steil, nr, range(n + 1)); steil = steil & (gr >= 5)[nr]
    f = g - (hi + lo) / 2; maske = ~cv2.dilate(steil.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool); H, B = g.shape; aus = []
    for y in range(0, H, 800):                    # stückweise, das spart Speicher
        for x in range(0, B, 800):
            t, m = f[y:y + 801, x:x + 801], ~maske[y:y + 801, x:x + 801]
            if not m.any(): continue
            for l in find_contours(t.astype(np.float64), 0.0, mask=m):
                if len(l) > 3: aus.append(np.c_[l[:, 1] + x + .5 + LINKS - RAND, OBEN + RAND - (l[:, 0] + y + .5)])
    return aus, steil


def lade():
    """Mauern mit so wenigen Punkten wie nötig (gleiche Linie, Höhen auf 5 cm genau)"""
    aus = []
    for w in pickle.load(open(ZWISCHEN / "mauern.pkl", "rb")):
        P = np.c_[w["xy"], w["oben"], w["unten"]]; n = len(P); bleibt = np.zeros(n, bool); bleibt[[0, -1]] = True; stapel = [(0, n - 1)]
        while stapel:
            a, b = stapel.pop()
            if b - a < 2: continue
            s = np.r_[0, np.cumsum(np.hypot(*np.diff(P[a:b + 1, :2], axis=0).T))]; t = (s / max(s[-1], 1e-6))[1:-1, None]; d = np.abs(P[a + 1:b] - (P[a] + (P[b] - P[a]) * t)) / [.03, .03, .05, .07]; q = d.max(1); k = int(np.argmax(q))
            if q[k] > 1: k += a + 1; bleibt[k] = True; stapel += [(a, k), (k, b)]
        aus.append(dict(xy=P[bleibt, :2], oben=P[bleibt, 2], unten=P[bleibt, 3], **({"art": w["art"]} if "art" in w else {})))
    return aus


BETON, BRUCHSTEIN, STEINE, SANDSTEIN = range(4); LADENFRONT = 8
FARBE = {BETON: (158, 155, 148), BRUCHSTEIN: (156, 132, 110), STEINE: (150, 143, 132), SANDSTEIN: (164, 122, 102)}
ALT = [(-650, -320), (330, -320), (420, 120), (330, 640), (-420, 660), (-650, 420)]                 # Altstadt mit Dom, Michaelsberg und Schloss (Meter ab Mitte)


def art(w, i):
    """Woraus ist die Mauer? In der Altstadt Bruchstein und Sandstein, sonst je nach Höhe Beton oder Mauersteine"""
    if "art" in w: return LADENFRONT                      # Läden unter der Galerie (vorplatz.py): gezeichnet als Hauswand
    m = w["xy"].mean(0) - MITTE; h = np.median(w["oben"] - w["unten"]); z = (i * 7919 % 997) / 997
    if shapely.contains_xy(shapely.Polygon(ALT), *m): return BRUCHSTEIN if z < .75 or np.hypot(m[0] + 296, m[1] - 275) < 130 else SANDSTEIN
    if h > 1.3: return BETON if z < .62 else STEINE if z < .84 else BRUCHSTEIN
    return BETON if z < .36 else STEINE if z < .72 else BRUCHSTEIN


def packen():
    from material import M
    from packen import schreibe
    F = pickle.load(open(ZWISCHEN / "boden_farben.pkl", "rb"))[0]; fest = {M[n] for n in M if n not in ("nichts", "rasen", "wiese", "waldboden", "gebuesch", "acker", "erde", "mulch", "wasser", "schotter", "kies", "sand", "split", "rasengitter")}
    W = lade(); mitte = np.concatenate([(w["xy"][1:] + w["xy"][:-1]) / 2 for w in W]); r = np.concatenate([np.diff(w["xy"], axis=0) for w in W]); r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]; n = np.c_[-r[:, 1], r[:, 0]]
    belag = np.zeros((len(mitte), 2), int); p = [mitte + n * q for q in (.7, 1.4)]
    for i in range(BREIT // 400):
        for j in range(HOCH // 400):
            d = [np.flatnonzero((q[:, 0] >= LINKS + i * 400) & (q[:, 0] < LINKS + i * 400 + 400) & (q[:, 1] >= UNTEN + j * 400) & (q[:, 1] < UNTEN + j * 400 + 400)) for q in p]
            if not len(d[0]) and not len(d[1]): continue
            f = pickle.load(open(ZWISCHEN / "flaechen" / f"{i}_{j}.pkl", "rb"))["form"]; b = STRtree(f)
            for s in (0, 1): a, k = b.query(shapely.points(p[s][d[s]]), predicate="within"); belag[d[s][a], s] = F[i, j][0][k]
    hoch = np.concatenate([np.minimum(w["oben"][1:], w["oben"][:-1]) - np.maximum(w["unten"][1:], w["unten"][:-1]) for w in W]); gel = (hoch > .95) & np.isin(belag, list(fest)).all(1)
    g = np.split(gel, np.cumsum([len(w["xy"]) - 1 for w in W])[:-1]); arten = [art(w, i) for i, w in enumerate(W)]; glatt = []
    for w, q in zip(W, g):                        # kurze Lücken im Geländer schließen, einzelne Stummel weglassen
        l = np.hypot(*np.diff(w["xy"], axis=0).T); nr, m = nd.label(~q)
        for k in range(1, m + 1):
            z = np.flatnonzero(nr == k)
            if z[0] > 0 and z[-1] < len(q) - 1 and l[z].sum() < 4: q[z] = True
        nr, m = nd.label(q)
        for k in range(1, m + 1):
            if l[nr == k].sum() < 2.5: q[nr == k] = False
        mi = w["xy"].mean(0) - MITTE; glatt.append(np.r_[q * (2 if np.hypot(mi[0] + 296, mi[1] - 268) < 130 and np.median(w["oben"] - w["unten"]) > 2.5 else 1), 0])
    P = [np.round((w["xy"] - MITTE) * 100).astype(np.int32) for w in W]; schreibe(WEB / "mauern.bin", dict(zahl=np.array([len(q) for q in P], np.uint16), art=np.array(arten, np.uint8), anfang=np.array([q[0] for q in P], np.int32).ravel(), xy=np.concatenate([np.diff(q, axis=0, prepend=q[:1]) for q in P]).astype(np.int16).T.ravel(),
        oben=np.round((np.concatenate([w["oben"] for w in W]) - 300) * 100).astype(np.int16), unten=np.round((np.concatenate([w["unten"] for w in W]) - 300) * 100).astype(np.int16), gelaender=np.concatenate(glatt).astype(np.uint8)))
    print(len(W), "Mauern mit", len(mitte), "Stücken, Geländer %.1f km" % (sum((np.hypot(*np.diff(w["xy"], axis=0).T) * (q[:-1] > 0)).sum() for w, q in zip(W, glatt)) / 1e3), "Arten", np.bincount(arten))


if __name__ == "__main__" and "packen" in sys.argv: packen()
elif __name__ == "__main__":
    t0 = time.time(); g = np.load(ZWISCHEN / "gelaende.npy").astype(np.float32); haus = None; gruen = np.load(ZWISCHEN / "boden_raster.npz")["gruen"]
    roh, steil = finde(g, haus); print(len(roh), "Linien, %.1f km, steil %.2f %% der Fläche, %.0f s" % (sum(LineString(l).length for l in roh) / 1e3, steil.mean() * 100, time.time() - t0), flush=True)
    houses = [shapely.make_valid(x) for x, a in pickle.load(open(ROH / "alkis" / "GebaeudeBauwerk.pkl", "rb")).values() if a.get("gebnutzbez") in ("Gebäude", "Turm")]; baum = STRtree(houses)
    linien = []; import osm, verkehr
    # Wo eine Straße, ein Weg oder eine Treppe die Linie wirklich kreuzt, steht keine Mauer
    quer = [(LineString(w["xy"]), (verkehr.BREITE[osm.FAHRBAR[h]] / 2 + .6 if h in osm.FAHRBAR else 1.3 if h == "steps" else 1.2)) for w in osm.alles()[0] for h in [w["tags"].get("highway")] if h and w["tags"].get("bridge") in (None, "no") and w["tags"].get("tunnel") in (None, "no") and w["tags"].get("indoor") != "yes" and w["tags"].get("area") != "yes"]; qbaum = STRtree([q[0] for q in quer])
    for l in shapely.get_parts(shapely.line_merge(shapely.union_all([LineString(np.round(l, 3)) for l in roh]))):
        k = baum.query(l, predicate="dwithin", distance=.9)
        if len(k): l = shapely.difference(l, shapely.union_all([houses[i].buffer(.9, quad_segs=2) for i in k]))
        k = qbaum.query(l, predicate="intersects")
        if len(k): l = shapely.difference(l, shapely.union_all([shapely.intersection(l, quer[i][0]).buffer(quer[i][1], quad_segs=2) for i in k]))
        for q in shapely.get_parts(l):
            if q.geom_type == "LineString" and q.length > 2.5: linien.append(glaetten(q))
    aus = []; hoch = []
    for l in linien:
        s = np.linspace(0, l.length, max(2, int(np.ceil(l.length / 2)) + 1)); s = np.unique(np.r_[s, [l.project(shapely.Point(c)) for c in l.coords]]); s = s[np.r_[True, np.diff(s) > .3]]; p = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        if len(p) < 2: continue
        r = np.gradient(p, axis=0); r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]; n = np.c_[-r[:, 1], r[:, 0]]
        L, R = (np.median([probe(g, p + v * n * d) for d in (1.5, 1.9, 2.3)], 0) for v in (1, -1))
        if np.median(L - R) < 0: p, n, L, R = p[::-1], -n[::-1], R[::-1], L[::-1]
        L, R = (nd.median_filter(q, 3, mode="nearest") for q in (L, R)); d = L - R
        # Wie breit ist der Übergang von unten nach oben? Mauern sind schmal, Böschungen breit und meistens grün
        q = np.arange(-3, 3.01, .25); quer = (probe(g, p[:, None] + n[:, None] * q[None, :, None]) - R[:, None]) / np.maximum(d, .2)[:, None]; breit = ((quer > .15) & (quer < .85)).sum(1) * .25
        i, j = np.clip((OBEN + RAND - p[:, 1]).astype(int), 0, g.shape[0] - 1), np.clip((p[:, 0] - LINKS + RAND).astype(int), 0, g.shape[1] - 1); gr = gruen[i, j]; k = min(5, len(p) | 1)
        mauer = (nd.median_filter(breit, k, mode="nearest") <= np.where(nd.median_filter(gr, k, mode="nearest") > 40, 1.3, 1.55)) & (d > .42); mauer = nd.binary_closing(np.pad(mauer, 2), np.ones(3))[2:-2] if len(mauer) > 4 else mauer
        nr_, m_ = nd.label(mauer)
        for a in range(1, m_ + 1):
            z = np.flatnonzero(nr_ == a); lang = np.hypot(*np.diff(p[z], axis=0).T).sum() if len(z) > 1 else 0
            if lang < 3 or np.median(d[z]) < .5: continue
            aus.append(dict(xy=p[z], oben=L[z], unten=np.minimum(R[z], L[z] - .02))); hoch.append((np.median(d[z]), lang))
    hoch = np.array(hoch); print(len(aus), "Mauern, %.1f km;" % (hoch[:, 1].sum() / 1e3), "Höhe (10/50/90 %):", np.percentile(np.repeat(hoch[:, 0], np.maximum(hoch[:, 1], 1).astype(int)), [10, 50, 90]).round(2), "%.0f s" % (time.time() - t0))
    import vorplatz; aus += vorplatz.mauern(g)
    pickle.dump(aus, open(ZWISCHEN / "mauern.pkl", "wb"))
