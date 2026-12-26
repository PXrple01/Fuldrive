"""Findet jeden Baum automatisch: Oberfläche minus Gelände minus Häuser = Bäume.

Jede Baumkrone ist ein kleiner Hügel im Oberflächenmodell. Wir suchen die Gipfel, teilen die Kronen
voneinander ab und lesen die Farbe aus dem Luftbild."""
import json, pickle
import cv2
import numpy as np
import shapely
from scipy import ndimage as nd
from skimage.segmentation import watershed
from gebiet import ZWISCHEN, WEB, MITTE, LINKS, RECHTS, UNTEN, OBEN, BREIT, HOCH, RAND, BLOCK
from bodenbild import entwickeln
from licht import uebersicht
import zob
from packen import schreibe


def haeusermaske(haeuser, form, px=1.0):
    maske = np.zeros(form, np.uint8)
    for h in haeuser:
        for art, r, _ in h["flaechen"]:
            if art == "boden":
                p = np.c_[(r[:, 0] - LINKS + RAND) / px - 0.5, (OBEN + RAND - r[:, 1]) / px - 0.5]
                cv2.fillPoly(maske, [np.round(p * 16).astype(np.int32)], 1, shift=4)
    return maske.astype(bool)


def an_den_strassenrand(x, y, haus):
    """Die Mitte einer Baumkrone liegt oft über der Fahrbahn, der Stamm steht in Wirklichkeit daneben.

    Stämme auf der Straße rücken deshalb an den Rand. Klappt das nicht (Haus oder nächste Straße im Weg), fällt der Baum weg."""
    linien, halb = [], []
    for s in json.load(open(ZWISCHEN / "strassen_roh.json"))["netz"]:
        linien.append(shapely.LineString(np.array(s[4:], float).reshape(-1, 2) / 10 + MITTE)); halb.append(max(s[2] / 20, 2.4))
    linien, halb = np.array(linien), np.array(halb)
    netz, p = shapely.STRtree(linien), np.c_[x, y]
    for abstand in (1.0, 0.9, 0.8, 0.8, 0.7, 0.7, None):
        i, k = netz.query(shapely.points(p), predicate="dwithin", distance=float(halb.max()) + 1)
        d = shapely.distance(shapely.points(p[i]), linien[k])
        drin = d < halb[k] + 0.6
        i, k, d = i[drin], k[drin], d[drin]
        if abstand is None:
            break
        o = np.argsort(d - halb[k]); i, k, d = i[o], k[o], d[o]
        i, eins = np.unique(i, return_index=True); k, d = k[eins], d[eins]        # je Baum nur die Straße, auf der er am tiefsten steht
        q = shapely.line_interpolate_point(linien[k], shapely.line_locate_point(linien[k], shapely.points(p[i])))
        q = np.c_[shapely.get_x(q), shapely.get_y(q)]
        v = p[i] - q
        nah = d < 0.05
        v[nah] = [0.6, 0.8]
        p[i] = q + v / np.hypot(*v.T)[:, None] * (halb[k] + abstand)[:, None]
    bleibt = np.ones(len(p), bool); bleibt[i] = False
    z, s = (OBEN + RAND - p[:, 1]).astype(int), (p[:, 0] - LINKS + RAND).astype(int)
    versetzt = np.hypot(p[:, 0] - x, p[:, 1] - y)
    bleibt &= ~((versetzt > 0.1) & haus[np.clip(z, 0, haus.shape[0] - 1), np.clip(s, 0, haus.shape[1] - 1)])
    print("an den Straßenrand gerückt: %d (im Mittel %.1f m, höchstens %.1f m), entfernt: %d" % ((versetzt > 0.1).sum(), versetzt[versetzt > 0.1].mean(), versetzt.max(), (~bleibt).sum()))
    return p[:, 0], p[:, 1], bleibt


def packe(b):
    """Bäume nach Blöcken sortiert für den Browser schreiben"""
    ux, uy, z, h, radius, nadel = (b[k] for k in ("x", "y", "z", "h", "r", "nadel")); farbe = b["farbe"]
    farbe = entwickeln(farbe)
    nx, ny = BREIT // BLOCK, HOCH // BLOCK
    block = ((ux - LINKS) // BLOCK).astype(int) * ny + ((uy - UNTEN) // BLOCK).astype(int)
    o = np.lexsort((uy, block))
    ux, uy, z, h, radius, farbe, nadel, block = (v[o] for v in (ux, uy, z, h, radius, farbe, nadel, block))
    schreibe(WEB / "baeume.bin", dict(
        x=np.round((ux - LINKS) * 10).astype(np.uint16), y=np.round((uy - UNTEN) * 10).astype(np.uint16),
        z=np.round((z - 200) * 100).astype(np.uint16), h=np.clip(np.round(h * 5), 1, 255).astype(np.uint8),
        r=np.clip(np.round(radius * 25), 1, 255).astype(np.uint8), rot=farbe[:, 0].round().astype(np.uint8),
        gruen=farbe[:, 1].round().astype(np.uint8), blau=farbe[:, 2].round().astype(np.uint8), nadel=nadel.astype(np.uint8)),
        block=BLOCK, nx=nx, ny=ny, links=LINKS - MITTE[0], unten=UNTEN - MITTE[1], proBlock=np.bincount(block, minlength=nx * ny).tolist())


if __name__ == "__main__":
    dgm, dom = (np.load(ZWISCHEN / f"{n}.npy") for n in ("gelaende", "dom1"))
    haus = haeusermaske(pickle.load(open(ZWISCHEN / "haeuser.pkl", "rb")), dgm.shape)
    np.save(ZWISCHEN / "hausmaske.npy", haus)
    hoehe = np.maximum(dom - dgm, 0)
    foto = np.zeros((*dgm.shape, 3), np.float32)
    foto[RAND:-RAND, RAND:-RAND] = uebersicht()
    summe = foto.sum(2) + 1
    gruen = nd.gaussian_filter(foto[..., 1] / summe - np.maximum(foto[..., 0], foto[..., 2]) / summe, 1.0)
    nah = nd.binary_dilation(haus, iterations=1)
    krone = (hoehe > 2.2) & ~nah & (gruen > 0.008)
    krone &= ~np.load(ZWISCHEN / "brueckenmaske.npy")
    krone = nd.binary_opening(krone, iterations=1)
    wald = np.load(ZWISCHEN / "wald.npy")                        # im Wald genügen weniger, dafür größere Kronen
    h0 = np.where(krone, hoehe, 0)
    glatt = np.where(wald, nd.gaussian_filter(h0, 2.0), nd.gaussian_filter(h0, 1.1))
    kreis = lambda r: np.hypot(*np.mgrid[-r:r + 1, -r:r + 1]) <= r + 0.3
    fenster = np.where(wald, nd.maximum_filter(glatt, footprint=kreis(4)), nd.maximum_filter(glatt, footprint=kreis(2)))
    gipfel = (glatt == fenster) & krone & (glatt > 1.6)
    marken, n = nd.label(gipfel, structure=np.ones((3, 3)))
    gebiete = watershed(-glatt, marken, mask=krone)
    nr = np.arange(1, n + 1)
    flaeche = nd.sum_labels(np.ones_like(glatt), gebiete, nr)
    h = nd.maximum(hoehe, gebiete, nr)
    mitte = np.array(nd.center_of_mass(np.maximum(hoehe - 1, 0.1), gebiete, nr))
    mittel = nd.mean(hoehe, gebiete, nr)
    farbe = np.stack([nd.mean(foto[..., k], gebiete, nr) for k in range(3)], 1)
    radius = np.sqrt(flaeche / np.pi) * 1.12
    gut = (flaeche >= 4) & (radius > 1.0)
    y, x = mitte[gut].T
    h, radius, farbe, mittel = h[gut], np.clip(radius[gut], 1.1, 8.5), farbe[gut], mittel[gut]
    ux, uy = LINKS - RAND + x + 0.5, OBEN + RAND - y - 0.5
    ux, uy, bleibt = an_den_strassenrand(ux, uy, haus)
    x, y = ux - LINKS + RAND - 0.5, OBEN + RAND - uy - 0.5
    innen = bleibt & (ux > LINKS) & (ux < RECHTS) & (uy > UNTEN) & (uy < OBEN)
    ux, uy, h, radius, farbe, mittel, x, y = (v[innen] for v in (ux, uy, h, radius, farbe, mittel, x, y))
    # die beiden Büsche auf den Inseln am Busbahnhof fehlen in den Höhendaten
    b = np.array([zob.ort(*q) for q in ((4.9, 20.4), (86.8, 20.4))]); weg = shapely.dwithin(shapely.points(np.c_[ux, uy]), shapely.MultiPoint(b), 4)
    ux, uy, h, radius, farbe, mittel = (np.r_[v[~weg], w] for v, w in ((ux, b[:, 0]), (uy, b[:, 1]), (h, [3.3, 3.5]), (radius, [2.9, 3.0]), (farbe, [[62, 84, 44]] * 2), (mittel, [2.9, 3.1])))
    x, y = ux - LINKS + RAND - 0.5, OBEN + RAND - uy - 0.5
    z = dgm[y.astype(int), x.astype(int)]
    spitz = np.clip((h - mittel) / h, 0, 1)                      # hoher Wert = kegelförmig (Nadelbaum)
    nadel = (spitz > 0.36) & (h > 7) & (h / radius > 3.2) & (farbe.sum(1) < 250)
    np.savez(ZWISCHEN / "baeume_roh.npz", x=ux, y=uy, z=z, h=h, r=radius, farbe=farbe, nadel=nadel)
    np.save(ZWISCHEN / "kronen.npy", krone)
    packe(dict(x=ux, y=uy, z=z, h=h, r=radius, farbe=farbe, nadel=nadel))
    print("Bäume:", len(ux), "davon Nadelbäume", int(nadel.sum()), "| Höhe Median %.1f m, max %.1f m | Kronenradius Median %.1f m"
          % (np.median(h), h.max(), np.median(radius)), "| Kronenfläche %.1f %%" % (krone.mean() * 100))
