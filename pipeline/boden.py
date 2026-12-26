"""Baut das Gelände: innen fein (aus DGM1), außen herum grobe Hügel bis 12 km Entfernung."""
import numpy as np
from PIL import Image
from pydelatin import Delatin
from pyproj import Transformer
from scipy import ndimage as nd
from scipy.spatial import Delaunay
from gebiet import ROH, ZWISCHEN, WEB, MITTE, LINKS, RECHTS, UNTEN, OBEN, BREIT, HOCH, RAND, BLOCK
from packen import schreibe

WEIT, SCHRITT = 12000, 40


def netz(z, fehler):
    """Dreiecksnetz, das höchstens um "fehler" Meter vom Raster abweicht: flache Stellen brauchen kaum Dreiecke"""
    d = Delatin(z.astype(np.float32), width=z.shape[1], height=z.shape[0], max_error=fehler)
    v, t = np.array(d.vertices, np.float64), np.array(d.triangles, np.int64)
    v[:, 1] = z.shape[0] - 1 - v[:, 1]                          # die Bibliothek zählt die Zeilen von unten
    assert np.abs(z[v[:, 1].astype(int), v[:, 0].astype(int)] - v[:, 2]).max() < 1e-3
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    k = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    t[k < 0] = t[k < 0][:, ::-1]
    return v, t[np.abs(k) > 1e-6]


def strassengenau(v, z, strasse, fehler=0.12):
    """Auf Straßen merkt man jede Delle. Dort kommen so lange Punkte dazu, bis das Netz fast genau zum Raster passt."""
    p = v[:, :2].astype(np.int64)
    y, x = np.nonzero(strasse)
    k = (x + y) % 2 == 0                                         # jeder zweite Punkt genügt zum Prüfen
    y, x = y[k], x[k]
    q, soll = np.c_[x, y].astype(float), z[y, x]
    for _ in range(7):
        d = Delaunay(p)
        s = d.find_simplex(q)
        T = d.transform[s]
        b = np.einsum("nij,nj->ni", T[:, :2], q - T[:, 2])
        b = np.c_[b, 1 - b.sum(1)]
        ist = (z[p[d.simplices[s], 1], p[d.simplices[s], 0]] * b).sum(1)
        f = np.where(s < 0, 0, np.abs(ist - soll))
        o = np.argsort(-f)[: int((f > fehler).sum())]            # je Dreieck den schlechtesten Punkt dazunehmen
        _, eins = np.unique(s[o], return_index=True)
        neu = o[eins]
        if len(neu) < 50:
            break
        p = np.unique(np.concatenate([p, np.c_[x[neu], y[neu]]]), axis=0)
    print("  Straßen: Abweichung im Mittel %.2f m, 99 %% unter %.2f m" % (f.mean(), np.percentile(f, 99)))
    t = Delaunay(p).simplices.astype(np.int64)
    a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
    k = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    t[k < 0] = t[k < 0][:, ::-1]
    return np.c_[p, z[p[:, 1], p[:, 0]]].astype(np.float64), t[k != 0]


def umland(dgm):
    """Höhen aus freien Geländekacheln (Terrarium-Format) auf ein 40-m-Raster in UTM umrechnen"""
    z = 12
    xs = np.arange(-WEIT, WEIT + 1, SCHRITT) + MITTE[0]
    ys = np.arange(-WEIT, WEIT + 1, SCHRITT) + MITTE[1]
    X, Y = np.meshgrid(xs, ys)
    lon, lat = Transformer.from_crs(25832, 4326, always_xy=True).transform(X, Y)
    n = 2 ** z
    px = ((lon + 180) / 360 * n) * 256 - 0.5
    py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n) * 256 - 0.5
    x0, x1, y0, y1 = int(px.min() // 256), int(px.max() // 256), int(py.min() // 256), int(py.max() // 256)
    gross = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            a = np.asarray(Image.open(ROH / "fern" / f"{z}_{x}_{y}.png").convert("RGB")).astype(np.float32)
            gross[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    h = nd.map_coordinates(nd.gaussian_filter(gross, 0.7), [py - y0 * 256, px - x0 * 256], order=1)
    # am Rand des feinen Geländes auf die genauen Höhen einpassen
    innen = (X >= LINKS - 80) & (X <= RECHTS + 80) & (Y >= UNTEN - 80) & (Y <= OBEN + 80)
    i = (OBEN + RAND - Y[innen]).astype(int), (X[innen] - LINKS + RAND).astype(int)
    fein = nd.gaussian_filter(dgm, 12)[i]
    diff = np.zeros_like(h); diff[innen] = fein - h[innen]
    ab = nd.distance_transform_edt(~innen, return_indices=True)
    h += diff[tuple(ab[1])] * np.exp(-ab[0] * SCHRITT / 700)
    tief = np.minimum.reduce([X - LINKS, RECHTS - X, Y - UNTEN, OBEN - Y])         # unter dem feinen Gelände absenken
    h -= np.clip(tief / 200, 0, 1) * 40
    return h


if __name__ == "__main__":
    dgm = np.load(ZWISCHEN / "gelaende.npy")
    glatt = nd.gaussian_filter(dgm, 1.5)
    z = glatt[RAND:RAND + HOCH + 1, RAND:RAND + BREIT + 1][::-1]   # Zeile 0 = Süden
    nx, ny = BREIT // BLOCK, HOCH // BLOCK
    v, t = netz(z, 0.55)
    weg = np.load(ZWISCHEN / "wegabstand.npy")[RAND:RAND + HOCH + 1, RAND:RAND + BREIT + 1][::-1]
    v, t = strassengenau(v, z, weg < 3)
    m = v[t].mean(1)
    block = np.minimum(m[:, 0] // BLOCK, nx - 1).astype(int) * ny + np.minimum(m[:, 1] // BLOCK, ny - 1).astype(int)
    kopf, X, Y, Z, I = [], [], [], [], []
    for b in range(nx * ny):
        tt = t[block == b]
        nr, inv = np.unique(tt, return_inverse=True)
        p, idx = v[nr], inv.reshape(-1, 3)
        # Schürze am äußeren Rand, damit keine Lücke zum Umland entsteht
        extra, k = [], []
        for a_, b_ in np.concatenate([idx[:, [0, 1]], idx[:, [1, 2]], idx[:, [2, 0]]]):
            pa, pb = p[a_], p[b_]
            if any(pa[j] == pb[j] and pa[j] in (0, (BREIT, HOCH)[j]) for j in (0, 1)):
                s = len(p) + len(extra)
                extra += [pa - (0, 0, 15), pb - (0, 0, 15)]
                k += [(a_, s, b_), (b_, s, s + 1)]
        if extra:
            p, idx = np.concatenate([p, extra]), np.concatenate([idx, k])
        kopf.append(dict(punkte=len(p), indizes=int(idx.size), zmin=float(p[:, 2].min()), zmax=float(p[:, 2].max())))
        X.append(p[:, 0]); Y.append(p[:, 1]); Z.append(p[:, 2]); I.append(idx.ravel())
    X, Y, Z, I = (np.concatenate(a) for a in (X, Y, Z, I))
    d16 = lambda a: np.diff(np.round(a).astype(np.int64), prepend=0).astype(np.int16)
    schreibe(WEB / "gelaende.bin", dict(x=d16(X), y=d16(Y), z=d16((Z - 200) * 100), idx=d16(I)), block=BLOCK, nx=nx, ny=ny, links=LINKS - MITTE[0], unten=UNTEN - MITTE[1], breit=BREIT, hoch=HOCH, z0=200, bloecke=kopf)
    print("Gelände:", len(v), "Punkte,", len(t), "Dreiecke")

    h = umland(dgm)
    v, t = netz(h, 5)
    schreibe(WEB / "umland.bin", dict(x=np.round(v[:, 0]).astype(np.uint16), y=np.round(v[:, 1]).astype(np.uint16), z=np.round(v[:, 2] * 10).astype(np.uint16),
                                      idx=t.ravel().astype(np.uint32)), schritt=SCHRITT, halb=WEIT, zfaktor=0.1)
    print("Umland:", len(v), "Punkte,", len(t), "Dreiecke, Höhe %.0f bis %.0f m" % (h.min(), h.max()))
