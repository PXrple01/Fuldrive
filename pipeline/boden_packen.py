"""Gibt den Flächen aus flaechen.py ihre Farbe und packt alles für das Spiel.

1. Farben: Das Luftbild liefert nur noch den Farbton (stark geglättet, 4 m je Punkt) und je Hof, Parkplatz oder Sportfeld einen Mittelwert.
2. web/daten/boden/b_<i>_<j>.bin: Höhen (2-m-Raster) und Flächen je Block von 400 m, daraus baut das Spiel die Umgebung der Figur
3. web/daten/boden/f_<i>_<j>.webp: gemalte Karte derselben Flächen für die Ferne (40 cm je Punkt)"""
import json, pickle, sys, time
from multiprocessing import get_context
import cv2, numpy as np, shapely
from PIL import Image
from scipy import ndimage as nd
from gebiet import *
from material import B, M, NAMEN, SCHICHT
from packen import schreibe
import mauern, markierung

BLOCK, KACHEL = 400, 100
EIGEN, NATUR, FEST, STRASSE = 0, 1, 2, 3                              # woher die Farbe kommt
GRUPPE = {**{M[n]: NATUR for n in ("rasen", "wiese", "acker")}, **{M[n]: STRASSE for n in ("asphalt", "asphalt_neu", "flicken")}}
# Luftbilder sind viel zu hell und gelblich. Damit üblicher Asphalt, Pflaster und Rasen im Spiel ihre wirkliche Farbe bekommen, wird umgerechnet:
UM = {NATUR: np.array([.86, .88, .70], np.float32), FEST: np.array([.80, .825, .885], np.float32), STRASSE: np.array([.70, .725, .765], np.float32)}
STANDARD = np.array([b[1] for b in B.values()], np.float32)
bloecke = [(i, j) for i in range(BREIT // BLOCK) for j in range(HOCH // BLOCK)]
lade = lambda a: pickle.load(open(ZWISCHEN / "flaechen" / f"{a[0]}_{a[1]}.pkl", "rb"))
teile = lambda g: [] if g.is_empty else [g] if g.geom_type == "Polygon" else [q for q in g.geoms if q.geom_type == "Polygon"]


def male(bild, g, x0, y1, m, wert):
    for p in teile(g): cv2.fillPoly(bild, [np.round(np.c_[(np.asarray(q.coords)[:, 0] - x0) * m - .5, (y1 - np.asarray(q.coords)[:, 1]) * m - .5] * 16).astype(np.int32) for q in (p.exterior, *p.interiors)], wert, cv2.LINE_8, 4)


# ------------------------------------------------------------------ Farben
def klassen(a):
    """Rasterbild des Blocks (1 m): laufende Nummer der Fläche"""
    r = lade(a); x0, y1 = LINKS + a[0] * BLOCK, UNTEN + (a[1] + 1) * BLOCK; b = np.zeros((BLOCK, BLOCK), np.int32)
    for n, g in enumerate(r["form"], 1): male(b, g, x0, y1, 1, n)
    return a, b, r["mat"], r["art"], r["flur"], r["schicht"]


def farben():
    """Farbfelder und eigene Farben. Zurück: {Block: (Material je Fläche, Modus, Farbe)}"""
    t0 = time.time(); R = np.load(ZWISCHEN / "boden_raster.npz"); foto = R["foto"][RAND:-RAND, RAND:-RAND].astype(np.float32); sonne = R["sonne"][RAND:-RAND, RAND:-RAND]
    # im Schatten ist das Bild zu blau und dunkel: nur sonnige Punkte zählen
    gruppe = np.zeros((HOCH, BREIT), np.uint8); hof = np.full((HOCH, BREIT), -1, np.int32); nr = np.full((HOCH, BREIT), -1, np.int32); basis = 0; info = {}
    with get_context("fork").Pool(4) as p:
        for a, b, mat, art, flur, schicht in p.imap_unordered(klassen, bloecke, 4):
            y, x = HOCH - (a[1] + 1) * BLOCK, a[0] * BLOCK; s = slice(y, y + BLOCK), slice(x, x + BLOCK); m = np.r_[255, mat][b]; g = np.zeros_like(b, np.uint8)
            for k, v in GRUPPE.items(): g[m == k] = v
            ar = np.concatenate([np.array([""]), np.asarray(art, str)])[b]; g[(g == 0) & np.isin(ar, ("gehflaeche", "gehweg", "hof", "weg", "platz", "gewerbe", "parkplatz", "zufahrt")) & np.isin(m, [0] + [M[n] for n in ("pflaster", "platten", "asphalt", "beton")])] = FEST
            gruppe[s] = g; hof[s] = np.where(b > 0, np.r_[-1, flur][b], -1); nr[s] = np.where(b > 0, b + basis, -1); info[a] = (basis, mat, art, flur); basis += len(mat) + 1
    felder = []; blau = foto[..., 2] > foto[..., 1] * .97                                             # Planschbecken, Trampoline und Autos im Garten
    for v, sig in ((NATUR, 3.0), (FEST, 5.0), (STRASSE, 6.0)):
        w = (gruppe == v) & sonne
        if v == NATUR: w &= ~blau
        w = cv2.erode(w.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32) if v != NATUR else w.astype(np.float32)
        def glatt(w, s):
            f, g = np.zeros_like(foto), np.zeros(w.shape, np.float32)
            for k, q in ((1, 1), (4, .02), (16, .0005), (64, 1e-5)):
                kl = lambda a: cv2.resize(a, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA); gr = lambda a: cv2.resize(cv2.GaussianBlur(a, (0, 0), s), (BREIT, HOCH)); f += gr(kl(foto * w[..., None])) * q; g += gr(kl(w)) * q
            return f / np.maximum(g, 1e-9)[..., None]
        f0 = glatt(w, 14.0)
        if v != NATUR: w = w * (np.abs(foto.mean(2) - f0.mean(2)) < (24 if v == FEST else 16))                     # Autos und Markierungen zählen nicht
        f = glatt(w, sig) * UM[v]
        if v == STRASSE: h = f.mean(2, keepdims=True); f = h + (f - h) * .5; f = np.clip(110 + (f - 110) * .8, 84, 134)
        if v == FEST: h = f.mean(2, keepdims=True); f = h + (f - h) * .8; f = np.clip(f, 84, 182)
        if v == NATUR: h = f.mean(2, keepdims=True); f = np.clip(h + (f - h) * 1.15, 30, 190)
        k = cv2.resize(f, (BREIT // 4, HOCH // 4), interpolation=cv2.INTER_AREA); felder.append(np.clip(k, 0, 255).astype(np.uint8)); Image.fromarray(felder[-1]).save(WEB / f"farbe{v}.webp", quality=88, method=6)
        print("Farbfeld", v, "Mitte", np.median(felder[-1].reshape(-1, 3), 0), "%.0f s" % (time.time() - t0), flush=True)
    # Median je Hof (Grundstück) und je Fläche
    def median(schluessel, gut, n):
        i = np.flatnonzero(gut.ravel() & (schluessel.ravel() >= 0)); k = schluessel.ravel()[i]; o = np.argsort(k, kind="stable"); k = k[o]; f = foto.reshape(-1, 3)[i[o]]; grenzen = np.flatnonzero(np.diff(k)) + 1; aus = np.zeros((n, 4), np.float32)
        for a, b in zip(np.r_[0, grenzen], np.r_[grenzen, len(k)]):
            if b - a >= 6: aus[k[a]] = (*np.median(f[a:b], axis=0) * UM[FEST], b - a)
        return aus
    H = median(hof, sonne & (gruppe != NATUR), hof.max() + 2); F = median(nr, sonne, basis + 1); aus = {}
    fest = cv2.resize(felder[1], (BREIT, HOCH), interpolation=cv2.INTER_LINEAR)
    for a, (bs, mat, art, flur) in info.items():
        r = lade(a); mat = mat.copy(); n = len(mat); modus = np.array([GRUPPE.get(m, EIGEN) for m in mat]); farbe = STANDARD[mat].copy(); eigen = F[bs + 1:bs + 1 + n]; ort = shapely.get_coordinates(shapely.point_on_surface(r["form"])); feld = fest[np.clip((OBEN - ort[:, 1]).astype(int), 0, HOCH - 1), np.clip((ort[:, 0] - LINKS).astype(int), 0, BREIT - 1)].astype(np.float32); z = np.random.default_rng(a[0] * 100 + a[1])
        for k in range(n):
            m, q = mat[k], art[k]; name = NAMEN[m]; fest_ = r["S"][r["schicht"][k]][2].get("farbe")
            if fest_: farbe[k], modus[k] = fest_, EIGEN; continue
            if q in ("hof", "gewerbe", "bahnhof") and name != "schotter" and name != "split":
                c = H[flur[k]] if flur[k] >= 0 else np.zeros(4); c = c[:3] if c[3] > 8 else feld[k]; mat[k], farbe[k] = hofbelag(c, int(flur[k]), q); modus[k] = EIGEN
            elif q in ("gehflaeche", "insel") and m == 0: mat[k] = M["pflaster"]; modus[k] = FEST
            elif q in ("spielfeld", "spielplatz", "parkplatz", "stellplatz", "bahn", "platz", "bahnsteig", "") and q != "bahn":
                c = eigen[k][:3] if eigen[k][3] > 10 else None
                if q == "spielplatz" and name == "rasen" and c is not None and c[0] > c[1] + 3: mat[k] = M["sand"] if c.mean() > 128 else M["mulch"]; modus[k] = EIGEN; farbe[k] = begrenze(c, mat[k]); continue
                if m == 0:
                    if c is None: mat[k] = M["rasen"] if q in ("spielfeld", "spielplatz") else M["pflaster"]; modus[k] = GRUPPE.get(mat[k], EIGEN); farbe[k] = STANDARD[mat[k]]; continue
                    if c[1] > c[0] and c[1] > c[2] + 6: mat[k] = M["kunstrasen"] if c[2] > c[0] * .8 and q == "spielfeld" else M["rasen"]
                    elif c[0] > c[2] + 45 and c[0] > c[1] + 25: mat[k] = M["tartan"]
                    elif c[2] > c[0] + 12: mat[k] = M["kunststoff"]
                    elif c[0] > c[2] + 28: mat[k] = M["sand"] if q == "spielplatz" else M["asche"]
                    elif q in ("spielfeld", "spielplatz"): mat[k] = M["gehasphalt"]
                    elif c.mean() < 126: mat[k] = M["asphalt"]
                    else: mat[k] = M["pflaster"] if z.random() < .6 else M["doppelt"]
                    modus[k] = NATUR if NAMEN[mat[k]] == "rasen" else EIGEN
                if c is not None and modus[k] == EIGEN or c is not None and q in ("parkplatz", "stellplatz") and modus[k] != NATUR: modus[k] = EIGEN; farbe[k] = begrenze(c, mat[k])
                elif c is None and modus[k] == EIGEN and q in ("platz", "parkplatz"): farbe[k] = begrenze(feld[k], mat[k])
            elif q in ("weg", "zufahrt", "pfad", "gehweg", "treppe") and modus[k] == EIGEN and name not in ("wasser", "holz", "gitter"):
                c = eigen[k][:3] if eigen[k][3] > 14 else feld[k]; farbe[k] = begrenze(.6 * c + .4 * STANDARD[m], m)
        aus[a] = (mat, modus, np.clip(farbe, 0, 255).astype(np.uint8))
    pickle.dump((aus, felder), open(ZWISCHEN / "boden_farben.pkl", "wb")); print("Farben fertig, %.0f s" % (time.time() - t0), flush=True)


def begrenze(c, m):
    """Gemessene Farbe nah genug am Üblichen halten (Autos, Schatten und Dreck verfälschen sie sonst)"""
    if GRUPPE.get(m) == STRASSE: c = c * .885
    d = STANDARD[m]; h = np.clip(c.mean(), d.mean() * .74, min(205, d.mean() * 1.28)); t = c / max(c.mean(), 1) * .75 + d / d.mean() * .25; return np.clip(t * h, 20, 225)


def hofbelag(c, flur, art):
    """Welcher Belag liegt im Hof? Die Farbe verrät es: rötlich = rotes Pflaster, dunkelgrau = Asphalt, hell = Beton oder Platten"""
    h = c.mean(); rot = c[0] - c[2]; z = (flur * 7919 % 997) / 997
    if rot > 24 and c[0] - c[1] > 13: m = "pflaster_rot"
    elif h < (118 if art == "hof" else 130): m = "asphalt" if art != "hof" or z < .45 else "pflaster" if z < .85 else "doppelt"
    elif h > 161: m = "beton" if art != "hof" and z < .5 else "platten" if z < .55 else "pflaster_alt"
    elif art != "hof": m = "asphalt" if z < .35 else "beton" if z < .55 else "doppelt" if z < .8 else "pflaster"
    else: m = ("pflaster", "pflaster_alt", "doppelt", "quadrat", "platten", "pflaster")[int(z * 6)]
    return M[m], begrenze(c, M[m]) if m != "pflaster_rot" else np.clip(c * [1.0, .97, .95], 40, 210)


# ------------------------------------------------------------------ Packen
zick = lambda a: ((np.asarray(a, np.int32) << 1) ^ (np.asarray(a, np.int32) >> 31)).astype(np.uint16)
ebenen = lambda a: np.concatenate([(a & 255).astype(np.uint8), (a >> 8).astype(np.uint8)])


def bemale(b, X0, Y0):
    """Straßenmarkierungen ins Fernbild: genau so viel Weiß je Bildpunkt, wie Farbe darin liegt"""
    if MARK is None: return b
    N = 4096; m = N / BLOCK; L = MARK["linien"]; x0, y1 = X0 - MITTE[0], Y0 - MITTE[1] + BLOCK; da = (np.maximum(L[:, 0], L[:, 2]) > x0 - 3) & (np.minimum(L[:, 0], L[:, 2]) < x0 + BLOCK + 3) & (np.maximum(L[:, 1], L[:, 3]) > y1 - BLOCK - 3) & (np.minimum(L[:, 1], L[:, 3]) < y1 + 3) & (L[:, 7] < .5); M = np.zeros((N, N), np.uint8); P = []
    for ax, ay, bx, by, w, mu, ph, _ in L[da]:
        a = np.array([ax, ay]); r = np.array([bx, by]) - a; l = np.hypot(*r); r /= max(l, 1e-6); q = np.array([-r[1], r[0]]) * w / 2; strich, luecke = markierung.MUSTER[int(mu)]; t = strich + luecke
        for k in ([(0, l)] if not mu else [(max(0, i * t - ph), min(l, i * t - ph + strich)) for i in range(int(ph // t), int((ph + l) // t) + 1)]):
            if k[1] > k[0]: P.append(np.array([a + r * k[0] + q, a + r * k[1] + q, a + r * k[1] - q, a + r * k[0] - q]))
    for p in P: cv2.fillConvexPoly(M, np.round(np.c_[p[:, 0] - x0, y1 - p[:, 1]] * m * 16 - 8).astype(np.int32), 255, cv2.LINE_AA, 4)
    k = cv2.resize(M, (1024, 1024), interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255 * .8; return b * (1 - k) + 196 * k


def packe(a):
    i, j = a; X0, Y0 = LINKS + i * BLOCK, UNTEN + j * BLOCK; r = lade(a); mat, modus, farbe = FARBEN[0][a]; felder = {}
    # Höhen: 2-m-Raster mit einem Punkt Überstand, geglättet; in cm, als Unterschied zu den Nachbarn gespeichert
    y0, x0 = OBEN + RAND - (Y0 + BLOCK) - 2, X0 - LINKS + RAND - 2; g = GEL[y0 - 2:y0 + BLOCK + 8, x0 - 2:x0 + BLOCK + 8]; X, Y = np.meshgrid(np.arange(203) * 2 + 2 - .5, np.arange(203) * 2 + 2 - .5); h = cv2.remap(cv2.GaussianBlur(g, (0, 0), .8), X.astype(np.float32), Y.astype(np.float32), cv2.INTER_LINEAR); h = np.round(h * 100).astype(np.int32); basis = int(h.min()); h -= basis
    d = h.copy(); d[:, 1:] -= h[:, :-1]; e = d.copy(); e[1:] -= d[:-1]; felder["hoehe"] = ebenen(zick(e))
    o = np.lexsort((mat, r["kachel"])); ringe, zahl, xy, reihe = [], [], [], []
    for k in o:
        kx, ky = X0 + r["kachel"][k] % 4 * KACHEL, Y0 + r["kachel"][k] // 4 * KACHEL
        for p in teile(shapely.orient_polygons(r["form"][k])):                              # Außenrand gegen den Uhrzeigersinn, Löcher im Uhrzeigersinn
            q = [np.round((np.asarray(c.coords)[:-1] - (kx, ky)) * 100).astype(np.int32) for c in (p.exterior, *p.interiors)]; q = [c for c in q if len(c) > 2]
            if not q: continue
            ringe.append(len(q)); reihe.append(k)
            for c in q: zahl.append(len(c)); xy.append(np.r_[c[:1], np.diff(c, axis=0)])
    reihe = np.array(reihe); xy = np.concatenate(xy); zx = zick(xy[:, 0]), zick(xy[:, 1]); tief = np.array([bool(r["S"][s][2].get("tief")) for s in r["schicht"]])
    felder.update(xl=ebenen(zx[0]), yl=ebenen(zx[1]), ringe=np.array(ringe, np.uint16), zahl=np.array(zahl, np.uint16), kachel=r["kachel"][reihe].astype(np.uint8), mat=mat[reihe].astype(np.uint8), modus=(modus[reihe] | tief[reihe] << 4 | (r["art"][reihe] == "mauer") << 5).astype(np.uint8), winkel=r["winkel"][reihe].astype(np.uint8), farbe=farbe[reihe].ravel())
    mx, my = X0 + BLOCK / 2, Y0 + BLOCK / 2                                                  # Meter ab Blockmitte passen in 16 Bit
    s = np.array([q for q in RAMPEN if X0 - 2 < q[0] < X0 + BLOCK + 2 and Y0 - 2 < q[1] < Y0 + BLOCK + 2]).reshape(-1, 5); felder["rampe"] = np.round((s - [mx, my, mx, my, 0]) * 100).astype(np.int16).ravel()
    # Stützmauern: Strecken mit Höhe oben und unten, links ist oben; Merkmal 1 = Anfang frei, 2 = Ende frei
    w_ = []
    for w in MAUERN:
        p = w["xy"]
        if p[:, 0].max() < X0 - 4 or p[:, 0].min() > X0 + BLOCK + 4 or p[:, 1].max() < Y0 - 4 or p[:, 1].min() > Y0 + BLOCK + 4: continue
        n = len(p) - 1
        for k in range(n):
            if max(p[k, 0], p[k + 1, 0]) > X0 - 4 and min(p[k, 0], p[k + 1, 0]) < X0 + BLOCK + 4 and max(p[k, 1], p[k + 1, 1]) > Y0 - 4 and min(p[k, 1], p[k + 1, 1]) < Y0 + BLOCK + 4:
                w_.append([*(p[k] - (mx, my)), *(p[k + 1] - (mx, my)), *(np.array([w["oben"][k], w["oben"][k + 1], w["unten"][k], w["unten"][k + 1]]) - basis / 100), ((k == 0) + 2 * (k == n - 1)) / 100])
    felder["mauer"] = np.clip(np.round(np.array(w_).reshape(-1, 9) * 100), -32767, 32767).astype(np.int16).ravel()
    import io, contextlib
    with contextlib.redirect_stdout(io.StringIO()): schreibe(WEB / "boden" / f"b_{i}_{j}.bin", felder, basis=basis, x=X0 - MITTE[0], y=Y0 - MITTE[1])
    # Fernbild: dieselben Flächen gemalt (doppelt so groß gerechnet und verkleinert, das glättet die Kanten)
    m = 2048 / BLOCK; b = np.zeros((2048, 2048, 3), np.uint8); f = farbe.astype(float); feld = [np.zeros((1, 1, 3), np.uint8)] + FARBEN[1]; maske = np.zeros((2048, 2048), np.uint8)
    for k, g in enumerate(r["form"]): male(b, g, X0, Y0 + BLOCK, m, [int(v) for v in farbe[k]]); male(maske, g, X0, Y0 + BLOCK, m, int(modus[k]))
    for v in (NATUR, FEST, STRASSE):
        w = maske == v; F = FARBEN[1][v - 1]; xs, ys = (np.arange(2048) + .5) / m + X0 - LINKS, OBEN - Y0 - BLOCK + (np.arange(2048) + .5) / m; X, Y = np.meshgrid((xs / 4 - .5).astype(np.float32), (ys / 4 - .5).astype(np.float32)); t = cv2.remap(F, X, Y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); b[w] = t[w]
    b = bemale(cv2.resize(b, (1024, 1024), interpolation=cv2.INTER_AREA), X0, Y0).astype(np.uint8); z = np.random.default_rng(i * 99 + j); n = 1 + cv2.resize(z.normal(0, .03, (256, 256)).astype(np.float32), (1024, 1024), interpolation=cv2.INTER_CUBIC) + z.normal(0, .012, (1024, 1024))
    Image.fromarray(np.clip(b * n[..., None], 0, 255).astype(np.uint8)).save(WEB / "boden" / f"f_{i}_{j}.webp", quality=72, method=5)
    return a, len(ringe), len(xy), (WEB / "boden" / f"b_{i}_{j}.bin").stat().st_size, (WEB / "boden" / f"f_{i}_{j}.webp").stat().st_size, cv2.resize(b, (200, 200), interpolation=cv2.INTER_AREA)


if __name__ == "__main__":
    if "packen" not in sys.argv: farben()
    FARBEN = pickle.load(open(ZWISCHEN / "boden_farben.pkl", "rb")); GEL = np.load(ZWISCHEN / "gelaende.npy").astype(np.float32); RAMPEN = pickle.load(open(ZWISCHEN / "flaechen_rampen.pkl", "rb")); MAUERN = mauern.lade(); MARK = pickle.load(open(ZWISCHEN / "markierung.pkl", "rb")) if (ZWISCHEN / "markierung.pkl").exists() else None; (WEB / "boden").mkdir(exist_ok=True); t0 = time.time(); gesamt = np.zeros((HOCH // 2, BREIT // 2, 3), np.uint8)
    with get_context("fork").Pool(4) as p: e = list(p.imap_unordered(packe, bloecke, 2))
    for a, _, _, _, _, b in e: y, x = (HOCH - (a[1] + 1) * BLOCK) // 2, a[0] * BLOCK // 2; gesamt[y:y + 200, x:x + 200] = b
    Image.fromarray(gesamt).save(WEB / "bodenkarte.webp", quality=80, method=6); Image.fromarray(cv2.resize(gesamt, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)).save(WEB / "bodenkarte_klein.webp", quality=78, method=6)
    print("%d Blöcke, %d Vielecke, %d Ecken; Flächen %.1f MB (größter Block %.0f KB), Fernbilder %.1f MB, %.0f s" % (len(e), sum(q[1] for q in e), sum(q[2] for q in e), sum(q[3] for q in e) / 1e6, max(q[3] for q in e) / 1e3, sum(q[4] for q in e) / 1e6, time.time() - t0))
