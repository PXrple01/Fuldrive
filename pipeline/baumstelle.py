"""Stellt jeden Baum dahin, wo sein Stamm wirklich stehen kann.

baeume.py findet Bäume als Kronen im Höhenmodell. Die Mitte der Krone liegt aber oft über der Fahrbahn, obwohl der Stamm daneben steht.
Hier kommen zuerst die eingemessenen Bäume und Alleen aus OpenStreetMap an die Reihe. Alle übrigen, die auf Fahrbahn, Weg, Gleis, Parkplatz
oder im Wasser stehen, rücken auf den nächsten Grünstreifen oder in eine Baumscheibe am Gehweg. Was nirgends hinpasst, fällt weg.

Eingang: zwischen/baeume_roh.npz (von baeume.py) und zwischen/flaechen/*.pkl; Ergebnis: baeume.npz, baumbeete.pkl, web/daten/baeume.bin"""
import json, math, pickle, sys, time
from collections import Counter
from multiprocessing import get_context
import cv2, numpy as np, shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from gebiet import *
from material import M

F, UEBER, BLOCK = .25, 15.0, 400
GRUEN, FEST, BAHN, WEG, WASSER, HAUS, PARK, PLATZ = 1, 2, 3, 4, 5, 6, 7, 8
NATUR = {M[n] for n in ("rasen", "wiese", "waldboden", "gebuesch", "acker", "erde", "mulch")}
NX, NY = BREIT // BLOCK, HOCH // BLOCK
RASTER = ZWISCHEN / "boden_klassen.npy"


def klasse(art, mat):
    if mat == M["wasser"]: return WASSER
    if art in ("bahn", "rinne", "bord"): return BAHN
    if mat in NATUR: return GRUEN
    if art in ("hof", "gewerbe", "bahnhof"): return FEST
    if art in ("gehflaeche", "platz", "", "insel"): return PLATZ
    return PARK if art in ("parkplatz", "stellplatz") else WEG


def zeichnen(a):
    """Bodenflächen eines Blocks ins Klassenbild (25 cm je Pixel)"""
    i, j = a; d = pickle.load(open(ZWISCHEN / "flaechen" / f"{i}_{j}.pkl", "rb")); n = int(BLOCK / F); b = np.zeros((n, n), np.uint8); X, Y = LINKS + i * BLOCK, UNTEN + (j + 1) * BLOCK
    for g, art, mat in zip(d["form"], d["art"], d["mat"]):
        if g.is_empty: continue
        ringe = [np.round(np.c_[(shapely.get_coordinates(r)[:, 0] - X) / F - .5, (Y - shapely.get_coordinates(r)[:, 1]) / F - .5] * 16).astype(np.int32) for q in shapely.get_parts(g) for r in shapely.get_rings(q)]
        cv2.fillPoly(b, ringe, klasse(str(art), int(mat)), cv2.LINE_8, 4)
    B = np.load(RASTER, mmap_mode="r+"); y = (NY - 1 - j) * n; B[y:y + n, i * n:i * n + n] = b


def fenster(x0, y1, n):
    """Ausschnitt aus dem Klassenbild; außerhalb der Karte: 0"""
    B = np.load(RASTER, mmap_mode="r"); c, r = int(round((x0 - LINKS) / F)), int(round((OBEN - y1) / F)); aus = np.zeros((n, n), np.uint8); r0, c0, r1, c1 = max(r, 0), max(c, 0), min(r + n, B.shape[0]), min(c + n, B.shape[1]); aus[r0 - r:r1 - r, c0 - c:c1 - c] = B[r0:r1, c0:c1]
    h = HAUSMASKE[OBEN + RAND - int(y1):OBEN + RAND - int(y1) + int(n * F), int(x0) - LINKS + RAND:int(x0) - LINKS + RAND + int(n * F)]; return aus, np.kron(h.astype(np.uint8), np.ones((4, 4), np.uint8)) > 0


def stellen(a):
    """Neue Plätze für alle Bäume eines Blocks: (Nummer, x, y, Klasse, Abstand zur Fahrbahn)"""
    i, j = a; m = np.flatnonzero((BX // BLOCK == i) & (BY // BLOCK == j))
    if not len(m): return []
    x0, y1 = LINKS + i * BLOCK - UEBER, UNTEN + (j + 1) * BLOCK + UEBER; n = int((BLOCK + 2 * UEBER) / F); K, haus = fenster(x0, y1, n); weit = lambda q: cv2.distanceTransform((~q).astype(np.uint8), cv2.DIST_L2, 5) * F
    db, dh, dw = weit(K == BAHN), weit(haus), weit(np.isin(K, (WEG, WASSER, PARK))); drin = lambda q: cv2.distanceTransform(q.astype(np.uint8), cv2.DIST_L2, 5) * F
    g = K == GRUEN; gut = g & (drin(g) > .4) & (db > .7) & (dh > .8); knapp = g & (db > .45) & (dh > .5); hart = np.isin(K, (FEST, PLATZ)); fest = hart & (db > .95) & (dh > 1.1) & (dw > .5); eckig = np.zeros_like(g)
    for x, y in ECKEN[(ECKEN[:, 0] > x0) & (ECKEN[:, 0] < x0 + n * F) & (ECKEN[:, 1] < y1) & (ECKEN[:, 1] > y1 - n * F)]: eckig[int((y1 - y) / F), int((x - x0) / F)] = True
    eckig &= (db > .8) & (dh > .8); ziel = {}
    for name, q in (("gut", gut), ("knapp", knapp), ("fest", fest), ("ecke", eckig)): ziel[name] = nd.distance_transform_edt(~q, return_indices=True) if q.any() else None
    aus = []
    for k in m:
        c, r = min(n - 1, int((B["x"][k] - x0) / F)), min(n - 1, int((y1 - B["y"][k]) / F)); kl = K[r, c]; fertig = gut[r, c] or knapp[r, c] or fest[r, c]; rad = B["r"][k]
        if ECHT[k] and (fertig or db[r, c] > .3 and dh[r, c] > .4 and kl != WASSER): aus.append((k, B["x"][k], B["y"][k], kl, db[r, c])); continue
        if fertig: aus.append((k, B["x"][k], B["y"][k], kl, db[r, c])); continue
        grenze = 8.0 if kl == WASSER else max(2.2, 1.15 * rad); wahl = None
        for name, strafe, mehr in (("gut", 0, 1), ("knapp", .8, 1), ("ecke", .8, 1.1) if kl == PARK else ("fest", 1.6, 1), ("fest", 1.6, 1)):
            if ziel[name] is None or kl == WASSER and name != "gut": continue
            ab, idx = ziel[name]; d = ab[r, c] * F
            if d < grenze * mehr and (wahl is None or d + strafe < wahl[0]): wahl = (d + strafe, idx[0][r, c], idx[1][r, c])
        if wahl is None: continue
        _, r, c = wahl; w = zufall[k] * .12; aus.append((k, x0 + (c + .5) * F + w[0], y1 - (r + .5) * F + w[1], K[r, c], db[r, c]))
    return aus


def osm_baeume():
    from osm import um
    e = json.load(open(ROH / "osm/gesamt.json"))["elements"]; b = [x for x in e if x["type"] == "node" and x.get("tags", {}).get("natural") == "tree"]; reihen = [np.c_[um.transform([p["lon"] for p in x["geometry"]], [p["lat"] for p in x["geometry"]])] for x in e if x["type"] == "way" and x.get("tags", {}).get("natural") == "tree_row" and len(x.get("geometry") or ()) > 1]
    xy = np.c_[um.transform([x["lon"] for x in b], [x["lat"] for x in b])]; t = [x["tags"] for x in b]; innen = (xy[:, 0] > LINKS + 1) & (xy[:, 0] < RECHTS - 1) & (xy[:, 1] > UNTEN + 1) & (xy[:, 1] < OBEN - 1); return xy[innen], [q for q, i in zip(t, innen) if i], reihen


def zahl(t, k):
    try: return float(str(t[k]).split()[0].replace(",", "."))
    except (KeyError, ValueError, IndexError): return None


def einmessen(b):
    """Eingemessene Bäume und Baumreihen aus der Karte mit den gefundenen Kronen zusammenbringen"""
    xy, tags, reihen = osm_baeume(); dgm, dom = (np.load(ZWISCHEN / f"{n}.npy", mmap_mode="r") for n in ("dgm1", "dom1")); P = np.c_[b["x"], b["y"]]; n = len(P); echt = np.zeros(n, bool); neu = []
    def hoch(p, r=2):
        x, y = int(p[0]) - LINKS + RAND, OBEN + RAND - int(p[1]) - 1; q = np.asarray(dom[y - r:y + r + 1, x - r:x + r + 1]) - np.asarray(dgm[y - r:y + r + 1, x - r:x + r + 1]); h = np.asarray(HAUSMASKE[y - r:y + r + 1, x - r:x + r + 1]) > 0; q = q[~h]; return float(np.percentile(q, 85)) if q.size else 0.
    baum = cKDTree(P); d, i = baum.query(xy, k=6, distance_upper_bound=9); paare = sorted((d[a, q], a, i[a, q]) for a in range(len(xy)) for q in range(6) if np.isfinite(d[a, q])); fertig = {}; benutzt = set()
    for ab, a, k in paare:
        if a in fertig or k in benutzt or ab > max(3.0, .9 * b["r"][k]): continue
        fertig[a] = k; benutzt.add(k); b["x"][k], b["y"][k] = xy[a]; echt[k] = True
    q = cKDTree(xy)
    for a in range(len(xy)):
        t = tags[a]
        if a in fertig:
            k = fertig[a]
            if t.get("leaf_type") == "needleleaved": b["nadel"][k] = True
            elif t.get("leaf_type") == "broadleaved": b["nadel"][k] = False
            continue
        h = hoch(xy[a]); nah = np.partition(q.query(xy[a], k=2)[0], 1)[1]; h = h if h > 2.5 else zahl(t, "height") if (zahl(t, "height") or 99) < 9 else 4.6; r = float(np.clip(min(h * .30, nah * .62), 1.2, 5.0)); neu.append((xy[a][0], xy[a][1], h, r, t.get("leaf_type") == "needleleaved", True))
    # Baumreihen: Kronen nahe der Linie auf die Linie rücken, Lücken füllen, wo das Höhenmodell Laub zeigt
    dabei = 0; auf = 0
    for l in reihen:
        g = shapely.LineString(l); s_da = []
        if not shapely.box(LINKS + 3, UNTEN + 3, RECHTS - 3, OBEN - 3).contains(g): continue
        k = np.array(cKDTree(np.c_[b["x"], b["y"]]).query_ball_point(shapely.get_coordinates(g.segmentize(3)), 5.5), object); k = sorted({z for w in k for z in w}); pk = shapely.points(np.c_[b["x"][k], b["y"][k]]) if k else []
        for z, p in zip(k, pk):
            s = g.project(p); ab = g.distance(p)
            if echt[z]: s_da.append(s); continue
            if ab < 4.2 and .2 < s < g.length - .2: c = g.interpolate(s); b["x"][z], b["y"][z] = c.x, c.y; echt[z] = True; s_da.append(s); auf += 1
        for s in np.arange(1.0, g.length, 8.0):
            if all(abs(s - w) > 6 for w in s_da):
                c = g.interpolate(s); h = hoch((c.x, c.y))
                if h > 2.5: neu.append((c.x, c.y, h, float(np.clip(h * .3, 1.2, 4.2)), False, True)); s_da.append(s); dabei += 1
    print("OSM: %d Bäume, %d davon als Krone gefunden, %d ergänzt; Reihen: %d Kronen eingerückt, %d ergänzt" % (len(xy), len(fertig), len(neu) - dabei, auf, dabei), flush=True)
    N = np.array(neu, float); k = cKDTree(P).query(N[:, :2])[1]; farbe = b["farbe"][k]            # Farbe vom nächsten Nachbarn
    z = [float(dgm[OBEN + RAND - int(y) - 1, int(x) - LINKS + RAND]) for x, y in N[:, :2]]
    b = dict(x=np.r_[b["x"], N[:, 0]], y=np.r_[b["y"], N[:, 1]], z=np.r_[b["z"], z], h=np.r_[b["h"], N[:, 2]], r=np.r_[b["r"], N[:, 3]], farbe=np.r_[b["farbe"], farbe], nadel=np.r_[b["nadel"], N[:, 4] > 0]); return b, np.r_[echt, np.ones(len(N), bool)]


def lichten(b, echt):
    """Bäume, die fast an derselben Stelle stehen: der größere (oder eingemessene) bleibt"""
    P = np.c_[b["x"], b["y"]]; wert = b["h"] + echt * 100; weg = np.zeros(len(P), bool)
    for i, j in cKDTree(P).query_pairs(2.6):
        if weg[i] or weg[j]: continue
        d = np.hypot(*(P[i] - P[j])); k = i if wert[i] < wert[j] else j
        if d < (1.1 if echt[i] and echt[j] else min(2.6, .45 * min(b["r"][i], b["r"][j]) + .7)): weg[k] = True
    return ~weg


def beete(b, kl, ab, echt):
    """Baumscheiben: auf Gehwegen und Plätzen eckig mit Einfassung, in Höfen rund"""
    aus = []
    for k in np.flatnonzero(np.isin(kl, (FEST, PLATZ, PARK, WEG))):
        r = b["r"][k]; platz = ab[k] - .22
        if kl[k] == FEST: aus.append((b["x"][k], b["y"][k], "rund", float(np.clip(.35 * r, .7, min(1.8, max(.7, platz)))), int(k)))
        else: aus.append((b["x"][k], b["y"][k], "eckig", float(np.clip(.32 * r, .55, min(.9, max(.5, platz)))), int(k)))
    return aus


if __name__ == "__main__":
    t0 = time.time(); alt = ZWISCHEN / "baeume_roh.npz"
    if not alt.exists(): alt.write_bytes((ZWISCHEN / "baeume.npz").read_bytes())
    HAUSMASKE = np.load(ZWISCHEN / "hausmaske.npy", mmap_mode="r"); b = {k: v.copy() for k, v in np.load(alt).items()}; vorher = len(b["x"]); b, ECHT = einmessen(b)
    s = np.array(json.load(open(ZWISCHEN / "stellplaetze.json")), float)[:, :5]; w = np.radians(s[:, 2]) if np.abs(s[:, 2]).max() > 7 else s[:, 2]; quer, laengs = np.c_[-np.sin(w), np.cos(w)], np.c_[np.cos(w), np.sin(w)]
    ECKEN = np.concatenate([s[:, :2] + laengs * (s[:, 4:5] / 2 + .05) * u + quer * s[:, 3:4] / 2 * v for u in (1, -1) for v in (1, -1)]); ECKEN = ECKEN + (0 if ECKEN[0, 0] > 1e5 else np.array(MITTE))
    np.lib.format.open_memmap(RASTER, "w+", np.uint8, (int(HOCH / F), int(BREIT / F))).flush(); jobs = [(i, j) for i in range(NX) for j in range(NY)]
    with get_context("fork").Pool(4) as p: list(p.imap_unordered(zeichnen, jobs, 4))
    print("Klassenbild %.0f s" % (time.time() - t0), flush=True); B = b; BX, BY = b["x"] - LINKS, b["y"] - UNTEN; zufall = np.random.default_rng(5).uniform(-1, 1, (len(BX), 2))
    with get_context("fork").Pool(4) as p: r = [x for l in p.imap_unordered(stellen, jobs, 2) for x in l]
    r.sort(); k = np.array([x[0] for x in r]); neu = {n: v[k].copy() for n, v in b.items()}; weit = np.hypot(np.array([x[1] for x in r]) - neu["x"], np.array([x[2] for x in r]) - neu["y"]); neu["x"], neu["y"] = np.array([x[1] for x in r]), np.array([x[2] for x in r]); kl, ab, e = np.array([x[3] for x in r]), np.array([x[4] for x in r]), ECHT[k]
    da = lichten(neu, e); neu = {n: v[da] for n, v in neu.items()}; kl, ab, e = kl[da], ab[da], e[da]; dgm = np.load(ZWISCHEN / "dgm1.npy", mmap_mode="r"); neu["z"] = np.array(dgm[(OBEN + RAND - neu["y"]).astype(int), (neu["x"] - LINKS + RAND).astype(int)])
    np.savez(ZWISCHEN / "baeume.npz", **neu, echt=e); B_ = beete(neu, kl, ab, e); pickle.dump(B_, open(ZWISCHEN / "baumbeete.pkl", "wb"))
    import baeume; baeume.packe(neu); print("%d → %d Bäume, %d verschoben (Mitte %.1f m), %d weggefallen, %d zu dicht; %d Baumscheiben; Klassen %s; %.0f s" % (vorher, len(neu["x"]), (weit > .3).sum(), np.median(weit[weit > .3]), len(b["x"]) - len(k), (~da).sum(), len(B_), dict(Counter(kl.tolist())), time.time() - t0))
