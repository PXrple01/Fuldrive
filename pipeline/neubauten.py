"""Prüft jedes Haus gegen die gemessene Oberfläche (DOM1) und verbessert zwischen/haeuser.pkl.

Im amtlichen Modell liegt bei vielen Neubauten das Dach noch auf Bodenhöhe, weil ihre Höhe dort nicht bekannt ist. Das Laserbild
kennt sie aber. Solche Häuser bekommen hier neue Wände und ein flaches oder ein Satteldach. Was in Wirklichkeit gar nicht aus
dem Boden ragt (Tiefgaragen, Fundamente), fliegt raus. Mehrfaches Ausführen schadet nicht."""
import pickle
from multiprocessing import Pool
import cv2
import numpy as np
import shapely
from shapely import make_valid
from shapely.geometry import LineString, Polygon
from shapely.ops import split
from gebiet import ZWISCHEN, MITTE, LINKS, OBEN, RAND
from osm import FAHRBAR, fahrbar


def newell(r):
    q = np.roll(r, -1, 0)
    return np.array([((r[:, 1] - q[:, 1]) * (r[:, 2] + q[:, 2])).sum(), ((r[:, 2] - q[:, 2]) * (r[:, 0] + q[:, 0])).sum(),
                     ((r[:, 0] - q[:, 0]) * (r[:, 1] + q[:, 1])).sum()]) / 2


def messe(h):
    """Vergleicht Dach und Oberfläche im 1-m-Raster. Zurück: X, Y, Dachhöhe, Oberfläche, Boden je Messpunkt oder None"""
    d = [(r, l) for a, r, l in h["flaechen"] if a == "dach"]
    if not d:
        return None
    p = np.concatenate([r for r, _ in d])
    x0, y0, x1, y1 = *np.floor(p[:, :2].min(0)) - 1, *np.ceil(p[:, :2].max(0)) + 1
    b, hh, r0, c0 = int(x1 - x0), int(y1 - y0), int(OBEN + RAND - y1), int(x0 - LINKS + RAND)
    if r0 < 0 or c0 < 0 or r0 + hh > dom.shape[0] or c0 + b > dom.shape[1]:
        return None
    X, Y = np.meshgrid(x0 + np.arange(b) + .5, y1 - np.arange(hh) - .5)
    zl = np.full((hh, b), np.nan)
    pixel = lambda r: np.round(np.c_[r[:, 0] - x0, y1 - r[:, 1]] - .5).astype(np.int32)
    for r, l in d:
        N = newell(r)
        if abs(N[2]) < .05:
            continue
        m = np.zeros((hh, b), np.uint8)
        cv2.fillPoly(m, [pixel(r)], 1)
        for q in l:
            cv2.fillPoly(m, [pixel(q)], 0)
        zl[m > 0] = (r[:, 2].mean() - (N[0] * (X - r[:, 0].mean()) + N[1] * (Y - r[:, 1].mean())) / N[2])[m > 0]
    ok = np.isfinite(zl)
    innen = cv2.erode(ok.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    innen = innen if innen.sum() >= 9 else ok
    if innen.sum() < 3:
        return None
    s = np.s_[r0:r0 + hh, c0:c0 + b]
    return X[innen], Y[innen], zl[innen], np.asarray(dom[s])[innen], np.asarray(boden[s])[innen]


def neu(h, X, Y, z, g):
    """Baut das Haus aus Grundriss und gemessenen Höhen neu auf"""
    grund = [(r, l) for a, r, l in h["flaechen"] if a == "boden" and len(r) > 2]
    if not grund:
        return None
    flaechen = []
    ganz = max(grund, key=lambda q: abs(newell(q[0])[2]))[0]
    o = ganz[0, :2]
    (cx, cy), (b, l), w = cv2.minAreaRect((ganz[:, :2] - o).astype(np.float32))
    lang = np.radians(w) if b >= l else np.radians(w + 90)
    mitte, halb = np.array([cx, cy]) + o, min(b, l) / 2
    u, v = np.array([np.cos(lang), np.sin(lang)]), np.array([-np.sin(lang), np.cos(lang)])
    fuss = float(np.median(g))
    flach = float(np.percentile(z, 62))
    dach = lambda q: np.full(len(q), flach)
    first = None
    if halb < 9 and len(z) >= 25:                 # Satteldach probieren: fällt die Höhe vom First nach beiden Seiten gleichmäßig ab?
        t = np.abs((np.c_[X, Y] - mitte) @ v)
        gut = np.abs(z - np.median(z)) < 6
        A = np.c_[np.ones(gut.sum()), -t[gut]]
        (oben, steil), *_ = np.linalg.lstsq(A, z[gut], rcond=None)
        rest, rest_flach = np.std(z[gut] - A @ [oben, steil]), np.std(z[gut])
        if steil > .22 and rest < .8 * rest_flach and oben - steil * halb > fuss + 1.8:
            steil = min(steil, 1.4)
            dach = lambda q: oben - steil * np.abs((q[:, :2] - mitte) @ v)
            first = LineString([mitte - u * 200, mitte + u * 200])
    for r, loecher in grund:
        p = make_valid(Polygon(r[:, :2], [q[:, :2] for q in loecher if len(q) > 2]))
        for teil in getattr(p, "geoms", [p]):
            if teil.geom_type != "Polygon" or teil.area < 1:
                continue
            for stueck in (split(teil, first).geoms if first is not None and not teil.interiors else [teil]):
                if stueck.geom_type == "Polygon" and stueck.area > .3:
                    ringe = [np.array(k.coords)[:-1, :2] for k in (stueck.exterior, *stueck.interiors)]
                    ringe = [np.c_[k, dach(k)] for k in ringe]
                    flaechen.append(("dach", ringe[0], ringe[1:]))
            for k in (teil.exterior, *teil.interiors):
                e = np.array(k.coords)[:, :2]
                if first is not None:                 # Giebelspitze dort, wo die Wand den First kreuzt
                    s, neu_ = (e - mitte) @ v, []
                    for i in range(len(e) - 1):
                        neu_.append(e[i])
                        if s[i] * s[i + 1] < -1e-6:
                            neu_.append(e[i] + (e[i + 1] - e[i]) * s[i] / (s[i] - s[i + 1]))
                    e = np.array(neu_ + [e[-1]])
                t = dach(e)
                for i in range(len(e) - 1):
                    if np.hypot(*(e[i + 1] - e[i])) > .05:
                        unten = min(r[:, 2].min(), fuss - .5)
                        flaechen.append(("wand", np.array([[*e[i], unten], [*e[i + 1], unten], [*e[i + 1], t[i + 1]], [*e[i], t[i]]]), []))
        flaechen.append(("boden", r, loecher))
    return dict(h, flaechen=flaechen, dach="3100" if first is not None else "1000")


def pruefe(nr):
    h = haeuser[nr]
    if (h["art"] or "").startswith("51009") or "Dom und" in (h["name"] or ""):
        return nr, "", None
    m = messe(h)
    if m is None:
        return nr, "", None
    X, Y, zl, zo, g = m
    dach_hoch, wirklich, d = np.median(zl - g), np.median(zo - g), zo - zl
    q1, q3 = np.percentile(d, (25, 75))
    if dach_hoch < 1.3:
        if wirklich < 1.2 or (wirklich < 2 and len(X) > 70):
            return nr, "weg", None
        if wirklich < 2.3:
            grund = [Polygon(r[:, :2]).buffer(0) for a, r, _ in h["flaechen"] if a == "boden" and len(r) > 2]
            if any(len(strassen.query(p, predicate="intersects")) for p in grund):
                return nr, "weg", None                    # auf der Fahrbahn: Mauer oder Rampe, aber keine Garage
            zo = np.full(len(zo), np.median(g) + 2.4)     # Garage, im groben Raster an den Rändern verschmiert
        return nr, "neu", neu(h, X, Y, zo, g)
    if len(X) > 45 and np.median(d) > 2.4 and q1 > 1.9 and q3 - q1 < 2.8:    # deutlich höher, aber glatt: kein Baum darüber
        return nr, "höher", neu(h, X, Y, zo, g)
    return nr, "", None


if __name__ == "__main__":
    haeuser = pickle.load(open(ZWISCHEN / "haeuser.pkl", "rb"))
    boden, dom = (np.load(ZWISCHEN / f"{n}.npy", mmap_mode="r") for n in ("gelaende" if (ZWISCHEN / "gelaende.npy").exists() else "dgm1", "dom1"))
    strassen = shapely.STRtree([LineString(w["xy"]).buffer(2.6 if FAHRBAR[w["tags"]["highway"]] > 1 else 1.7) for w in fahrbar()])
    with Pool(4) as pool:
        aus = pool.map(pruefe, range(len(haeuser)), chunksize=400)
    liste, stat, sattel = [], {}, 0
    for nr, was, h in aus:
        stat[was] = stat.get(was, 0) + 1
        if was == "weg":
            continue
        liste.append(h or haeuser[nr])
        sattel += bool(h) and h["dach"] == "3100"
    pickle.dump(liste, open(ZWISCHEN / "haeuser.pkl", "wb"), protocol=4)
    print(f"Neubauten: {stat.get('neu', 0)} aus dem Laserbild aufgebaut, {stat.get('höher', 0)} zu niedrige erhöht (davon {sattel} mit Satteldach), "
          f"{stat.get('weg', 0)} unterirdische entfernt, bleibt: {len(liste)} Gebäudeteile")
