"""Baut die Brücken. Im Geländemodell fehlen sie (dort fällt die Straße in den Fluss hinunter), im
Oberflächenmodell sind sie dagegen als glatte Fahrbahn zu sehen. Wo Brücken stehen, sagt das Basis-DLM.

Jede Brücke wird ein Streifen entlang ihrer Achse: alle 2 m eine Station mit Höhe und Breite links/rechts.
Ihre Fahrbahn bekommt ein eigenes Stück Luftbild, alle zusammen in einem Sammelbild.
Ergebnis: web/daten/bruecken.json, web/daten/bruecken.webp zwischen/brueckenmaske.npy (der Boden darunter wird später aufgefüllt)
und zwischen/gelaende.npy (Geländemodell mit aufgeschütteten Rampen, damit rechnen alle folgenden Schritte)"""
import json
import cv2
import numpy as np
import shapely
from PIL import Image
from scipy import ndimage as nd
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from bodenbild import ausschnitt, entwickeln
from gebiet import ZWISCHEN, WEB, MITTE, LINKS, RECHTS, UNTEN, OBEN, RAND
from wege import dlm

SCHRITT = 2.0
STRASSE, BAHN, WEG = 0, 1, 2


def probe(raster, xy):
    z, s = OBEN + RAND - xy[..., 1] - 0.5, xy[..., 0] - LINKS + RAND - 0.5
    return nd.map_coordinates(raster, [z, s], order=1, mode="nearest")


def stationen(achse, vor=0.0, nach=None):
    """Punkte und Richtungen alle 2 m entlang der Achse, vorn und hinten um einige Meter verlängert"""
    nach = vor if nach is None else nach
    p = np.asarray(achse.coords)[:, :2]
    p = p[np.r_[True, np.hypot(*np.diff(p, axis=0).T) > 0.05]]
    a, b = p[0] - p[1], p[-1] - p[-2]
    p = np.r_[[p[0] + a / np.hypot(*a) * vor], p, [p[-1] + b / np.hypot(*b) * nach]]
    l = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    s = np.linspace(0, l[-1], max(2, int(round(l[-1] / SCHRITT)) + 1))
    q = np.c_[np.interp(s, l, p[:, 0]), np.interp(s, l, p[:, 1])]
    r = np.gradient(q, axis=0)
    r = nd.uniform_filter1d(r, min(5, len(r)), axis=0, mode="nearest")
    return q, r / np.hypot(*r.T)[:, None], s


QUER = np.arange(-14, 14.01, 0.5)


def fahrbahn(q, n, dgm, dom, art, breite, spuren):
    """Höhe entlang der Brücke und Ausdehnung quer dazu. Zurück: Höhe, Meter nach links, Meter nach rechts, Güte.

    Die Fahrbahn liegt ungefähr auf der geraden Linie zwischen den Straßen davor und dahinter. Bäume, Lastwagen und
    Masten ragen nur nach oben heraus und werden deshalb kaum gewichtet."""
    def boden_davor(p, richtung):
        return np.median(probe(dgm, p + richtung * np.array([[8], [12], [16]])))
    r0, r1 = q[0] - q[1], q[-1] - q[-2]
    ahnung = np.linspace(boden_davor(q[0], r0 / np.hypot(*r0)), boden_davor(q[-1], r1 / np.hypot(*r1)), len(q))
    D = probe(dom, q[:, None] + n[:, None] * QUER[None, :, None])
    frei = np.zeros(len(q), bool)
    frei[3:-3] = (ahnung - probe(dgm, q))[3:-3] > 0.5
    if frei.sum() < 2:
        frei[2:-2] = True
    # Seitliche Lage: dort, wo die meisten Stationen auf Fahrbahnhöhe liegen (die Kartenachse ist manchmal versetzt)
    passt = np.abs(D - ahnung[:, None]) < 2.2
    anteil = nd.uniform_filter1d(passt[frei].mean(0), 5)
    k = int(np.argmax(np.where(np.abs(QUER) <= 5, anteil - np.abs(QUER) * 0.03, -1)))
    t = np.linspace(-1, 1, len(q))
    A = np.vander(t, min(4, max(2, len(q) // 5 + 1)))
    h = np.median(D[:, max(0, k - 2):k + 3], 1)
    w = 1 / (1 + (h - ahnung) ** 2 * 2)
    w[:2], w[-2:] = np.maximum(w[:2], 0.3), np.maximum(w[-2:], 0.3)
    h[:2], h[-2:] = np.where(abs(h[:2] - ahnung[0]) > 1.5, ahnung[0], h[:2]), np.where(abs(h[-2:] - ahnung[-1]) > 1.5, ahnung[-1], h[-2:])
    for _ in range(40):
        z = np.linalg.lstsq(A * w[:, None], h * w, rcond=None)[0]
        r = h - A @ z
        w = np.where(r > 0.08, 0.02 / (0.02 + r), 1.0) / (1 + (h - ahnung) ** 2 * 0.5)
    fit = A @ z
    gut = float((np.abs(r) < 0.25).mean())
    if gut < 0.35 or np.abs(fit - ahnung).max() > 3.5:                # Fachwerkbrücke oder zugewachsen: gerade Linie nehmen
        fit = ahnung
        eben = (D[frei] > fit[frei][:, None] - 0.8).mean(0) > 0.6
    else:
        eben = (np.abs(D[frei] - fit[frei][:, None]) < 0.7).mean(0) > 0.5
    li = re = k
    while li + 1 < len(QUER) and eben[li + 1]:
        li += 1
    while re > 0 and eben[re - 1]:
        re -= 1
    mitte, weite = (QUER[li] + QUER[re]) / 2, QUER[li] - QUER[re] + 0.5
    klein, gross = {STRASSE: (breite, breite + 6), BAHN: (4.6 * spuren, 5.2 * spuren + 1.5), WEG: (1.8, breite + 1.5)}[art]
    if weite > gross + 3:                                              # Bäume daneben mitgezählt: Kartenachse behalten
        mitte = 0
    weite = np.clip(weite, klein, gross)
    return fit, mitte + weite / 2, weite / 2 - mitte, gut


def bis_zum_boden(q, n, h, li, re, dgm):
    """Wie viele Meter muss die Brücke an ihrem Ende noch länger werden, bis sie überall auf dem Gelände aufliegt?"""
    richtung = q[0] - q[1]
    richtung = richtung / np.hypot(*richtung)
    quer = np.linspace(-re, li, 7)
    for m in np.arange(0, 31, 1.0):
        if (h[0] + (h[0] - h[1]) / SCHRITT * m - probe(dgm, q[0] + richtung * m + n[0] * quer[:, None])).max() < 0.35:
            return m + 1.5
    return 5.0


def rampen(liste, achsen, baum, dgm, dom):
    """Schüttet die Straßen vor und hinter den Brücken auf.

    Das Geländemodell "glättet" Brücken weg und nimmt dabei oft ein Stück vom Damm davor mit: Dort läge die Straße bis zu 2 m zu tief.
    Das Oberflächenmodell kennt die echte Höhe. Wir folgen der Straße vom Brückenende aus und heben den Boden an, bis beide wieder gleich sind."""
    neu, WEITE = dgm.copy(), 75
    gehoben, groesste = 0, 0.0
    for b in liste:
        umriss = b["flaeche"] if b["flaeche"] is not None else b["achse"].buffer(max(b["li"], b["re"]), cap_style="flat")
        kern = umriss.buffer(-1.0)                                    # unter der Brücke selbst bleibt der Boden unten
        for ende, vorher, hoehe in ((b["q"][2], b["q"][5], b["h"][2]), (b["q"][-3], b["q"][-6], b["h"][-3])):
            aus = (ende - vorher) / np.hypot(*(ende - vorher))
            kreis = shapely.Point(ende).buffer(WEITE)
            erlaubt = {STRASSE: (STRASSE,), BAHN: (BAHN,), WEG: (STRASSE, WEG)}[b["art"]]
            punkte, breiten, quer, folge, unten = [], [], [], [], []
            for i in baum.query(kreis, predicate="intersects"):
                l, art, breite, sp = achsen[i]
                breite = 4.6 * sp if art == BAHN else breite
                if l.intersects(kern):                                # führt diese Straße quer unter der Brücke hindurch?
                    t = np.asarray(shapely.intersection(l, umriss.buffer(3)).segmentize(2).coords)[[0, -1], :2] if shapely.intersection(l, umriss.buffer(3)).geom_type == "LineString" else None
                    if t is not None and abs((t[1] - t[0]) @ aus) / max(np.hypot(*(t[1] - t[0])), 1e-6) < 0.8 and b["frei"] > 2.6:
                        unten.append(l.buffer(breite / 2 + 0.6))
                if art not in erlaubt:
                    continue
                t = shapely.difference(shapely.intersection(l, kreis), kern)
                for g in getattr(t, "geoms", [t]):
                    if g.geom_type != "LineString" or g.length < 1:
                        continue
                    k = np.linspace(0, g.length, int(np.ceil(g.length)) + 1)
                    p = shapely.get_coordinates(shapely.line_interpolate_point(g, k))
                    r = np.gradient(p, axis=0)
                    r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]
                    n0 = sum(len(x) for x in punkte)
                    folge.append(np.c_[np.arange(len(p) - 1), np.arange(1, len(p))] + n0)
                    punkte.append(p); breiten.append(np.full(len(p), breite / 2)); quer.append(np.c_[-r[:, 1], r[:, 0]])
            if not punkte:
                continue
            p, hw, n, paare = (np.concatenate(x) for x in (punkte, breiten, quer, folge))
            baum2 = cKDTree(p)
            anfang = baum2.query_ball_point(ende, 4.5)
            paare = np.concatenate([paare, baum2.query_pairs(1.3, output_type="ndarray")])
            if not anfang:
                continue
            boden = probe(dgm, p)
            ab = np.linspace(-1, 1, 7)[None, :, None] * np.maximum(hw - 0.8, 0.5)[:, None, None]
            strasse = np.percentile(probe(dom, p[:, None] + n[:, None] * ab), 25, axis=1)      # Autos und Bäume ragen nur nach oben
            roh = np.maximum(strasse - boden, 0)
            lang = np.hypot(*(p[paare[:, 0]] - p[paare[:, 1]]).T) + 1e-3
            m = len(p)
            g = csr_matrix((lang, paare.T), (m, m))
            weit, her, _ = dijkstra(g, directed=False, indices=anfang, return_predecessors=True, min_only=True)
            hub = np.zeros(m)
            for k in np.argsort(weit):
                if not np.isfinite(weit[k]):
                    break
                grenze = max(0.0, hoehe - boden[k]) + 0.3 if her[k] < 0 else hub[her[k]] + 0.06
                hub[k] = min(roh[k], grenze)
            for _ in range(4):                                        # kleine Unebenheiten ausgleichen
                summe, zahl = hub.copy(), np.ones(m)
                for x, y in ((0, 1), (1, 0)):
                    np.add.at(summe, paare[:, x], hub[paare[:, y]]); np.add.at(zahl, paare[:, x], 1)
                hub = np.where(np.isfinite(weit), summe / zahl, 0)
            hub *= np.clip((WEITE - 3 - np.where(np.isfinite(weit), weit, 1e9)) / 20, 0, 1)
            an = hub > 0.05
            if not an.any():
                continue
            q, z, hw = p[an], (boden + hub)[an], hw[an] + 0.9
            mehr = hub.max() * 1.6 + hw.max() + 2
            x0, x1 = int(q[:, 0].min() - mehr - LINKS + RAND), int(q[:, 0].max() + mehr - LINKS + RAND)
            y0, y1 = int(OBEN + RAND - q[:, 1].max() - mehr), int(OBEN + RAND - q[:, 1].min() + mehr)
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, dgm.shape[1]), min(y1, dgm.shape[0])
            X, Y = np.meshgrid(np.arange(x0, x1) + 0.5 + LINKS - RAND, OBEN + RAND - np.arange(y0, y1) - 0.5)
            d, k = cKDTree(q).query(np.c_[X.ravel(), Y.ravel()], distance_upper_bound=mehr)
            gut = np.isfinite(d); ziel = np.full(X.size, -1e9)
            ziel[gut] = z[k[gut]] - np.maximum(0, d[gut] - hw[k[gut]]) / 1.5       # Böschung: 1 m tiefer auf 1,5 m
            gesperrt = shapely.contains_xy(shapely.union_all([kern] + unten), X, Y)
            fenster = neu[y0:y1, x0:x1]
            fenster[:] = np.where(gesperrt, fenster, np.maximum(fenster, ziel.reshape(X.shape)))
            gehoben += 1; groesste = max(groesste, float(hub.max()))
    print("Rampen: %d Brückenenden aufgeschüttet, höchstens %.1f m" % (gehoben, groesste))
    return neu


def foto(q, n, links, rechts, px=5):
    """Luftbild der Fahrbahn, gerade gezogen: nach rechts entlang der Brücke, nach unten von links nach rechts"""
    laenge = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    b, h = max(8, round(laenge[-1] * px)), max(8, round((links + rechts).max() * px))
    u, v = (np.arange(b) + 0.5) / b * laenge[-1], (np.arange(h) + 0.5) / h
    mitte = np.c_[np.interp(u, laenge, q[:, 0]), np.interp(u, laenge, q[:, 1])]
    quer = np.c_[np.interp(u, laenge, n[:, 0]), np.interp(u, laenge, n[:, 1])]
    ab = np.interp(u, laenge, links)[None] * (1 - v[:, None]) - np.interp(u, laenge, rechts)[None] * v[:, None]
    xy = mitte[None] + quer[None] * ab[..., None]
    x0, y1 = xy[..., 0].min() - 2, xy[..., 1].max() + 2
    seite = max(np.ptp(xy[..., 0]), np.ptp(xy[..., 1])) + 4
    scharf = all((ZWISCHEN / "luft" / f"fein_{LINKS - 200 + int((x - LINKS + 200) // 400) * 400}_{UNTEN + int((y - UNTEN) // 400) * 400}.png").exists()
                 for x in (x0, x0 + seite) for y in (y1 - seite, y1))
    art, p = ("fein", 5) if scharf else ("mittel", 2.5)
    bild = ausschnitt(art, x0, y1, int(np.ceil(seite * p)) + 1)
    return cv2.remap(bild, ((xy[..., 0] - x0) * p - 0.5).astype(np.float32), ((y1 - xy[..., 1]) * p - 0.5).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def sammelbild(bilder, breite=1024, rand=8):
    """Packt alle Fahrbahn-Bilder zeilenweise in ein großes Bild"""
    ordnung = sorted(range(len(bilder)), key=lambda i: -bilder[i].shape[0])
    x = y = zeile = 0
    platz = [None] * len(bilder)
    for i in ordnung:
        h, b = bilder[i].shape[0] + 2 * rand, bilder[i].shape[1] + 2 * rand
        if x + b > breite:
            x, y, zeile = 0, y + zeile, 0
        platz[i] = (x + rand, y + rand)
        x, zeile = x + b, max(zeile, h)
    hoch = 2 ** int(np.ceil(np.log2(y + zeile)))
    aus = np.full((hoch, breite, 3), 120, np.uint8)
    for (px, py), b in zip(platz, bilder):
        r = cv2.copyMakeBorder(b, rand, rand, rand, rand, cv2.BORDER_REPLICATE)
        aus[py - rand:py - rand + r.shape[0], px - rand:px - rand + r.shape[1]] = r
    return aus, platz


def main():
    dgm, dom = (np.load(ZWISCHEN / f"{n}.npy") for n in ("dgm1", "dom1"))
    achsen = []                                                       # (Linie, Art, Breite)
    a, g = dlm("dlm_42003_ax_strassnachse")
    for i, l in enumerate(g):
        sp = a["fsz_anzahl"][i]; sp = int(sp) if sp == sp and sp else 2
        b = float(a["brf_breite"][i]) if a["brf_breite"][i] not in (None, "None", "") else {1: 4.5, 2: 6.0, 3: 9.5, 4: 13.0}.get(sp, 6.0)
        achsen.append((l, STRASSE, b, sp))
    a, g = dlm("dlm_42005_ax_fahrbhnachse")
    for i, l in enumerate(g):
        sp = a["fsz_anzahl"][i]; sp = int(sp) if sp == sp and sp else 2
        b = float(a["brf_breite"][i]) if a["brf_breite"][i] not in (None, "None", "") else {1: 5.0, 2: 8.0, 3: 11.5}.get(sp, 8.0)
        achsen.append((l, STRASSE, b, sp))
    a, g = dlm("dlm_42014_ax_bahnstrecke")
    for i, l in enumerate(g):
        gl = a["gls_anzahl"][i]
        achsen.append((l, BAHN, 0, 2 if "2" in str(gl) or "mehr" in str(gl) else 1))
    for name in ("dlm_42008_ax_fahrwegachse", "dlm_53003_ax_wegpfadsteig"):
        try:
            achsen += [(l, WEG, 3.0, 1) for l in dlm(name)[1]]
        except Exception as e:
            print(name, "fehlt:", e)
    achsen = [(t, *r) for l, *r in achsen for t in (l.geoms if hasattr(l, "geoms") else [l])]
    baum = shapely.STRtree([x[0] for x in achsen])

    kandidaten = []
    d, g = dlm("dlm_53001_ax_bwimverkber_area")
    flaechen = [x for t, x in zip(d["bwf_bauwer"], g) if "Brücke" in str(t) or "Steg" in str(t)]
    for f in flaechen:
        oben = []
        for i in baum.query(f, predicate="intersects"):
            l, art, b, sp = achsen[i]
            teil = shapely.intersection(l, f)
            teil = max(teil.geoms, key=lambda x: x.length) if hasattr(teil, "geoms") else teil
            if teil.geom_type != "LineString" or teil.length < 5:
                continue
            e = np.asarray(teil.coords)[[0, -1], :2]
            unten = (probe(dom, e) - probe(dgm, e)).max()             # an den Enden der oberen Straße ist Boden = Oberfläche
            mitte = np.asarray(teil.interpolate(0.5, normalized=True).coords)
            if unten < 1.2 and (probe(dom, mitte) - probe(dgm, mitte))[0] > 1.0:
                oben.append((teil, art, b, sp))
        if not oben:
            c = f.centroid
            print("Fläche ohne Achse oben: (%.0f, %.0f) %.0f m²" % (c.x - MITTE[0], c.y - MITTE[1], f.area))
            continue
        art = min(x[1] for x in oben)                                 # Straße vor Bahn vor Weg
        oben = [x for x in oben if x[1] == art]
        oben.sort(key=lambda x: x[0].distance(f.centroid) - x[0].length * 0.05)
        kandidaten.append((oben[0][0], f, oben[0], len(oben)))
    vereint = shapely.union_all(flaechen).buffer(2)
    d, g = dlm("dlm_53001_ax_bwimverkber_line")
    for t, l in zip(d["bwf_bauwer"], g):
        if not ("Brücke" in str(t) or "Steg" in str(t)):
            continue
        for l in (l.geoms if hasattr(l, "geoms") else [l]):
            if vereint.contains(l.interpolate(0.5, normalized=True)) and l.intersection(vereint).length > 0.6 * l.length:
                continue
            nah = []
            for i in baum.query(l.buffer(4), predicate="intersects"):
                gemeinsam = shapely.intersection(achsen[i][0], l.buffer(3)).length
                if gemeinsam > 0.6 * l.length or gemeinsam > 25:
                    nah.append((achsen[i][1], -gemeinsam, achsen[i]))
            info = min(nah, key=lambda x: x[:2])[2] if nah else (l, WEG, 2.5, 1)
            kandidaten.append((l, None, info, 1))

    # Erster Durchgang: grob messen und die Straßen davor und dahinter aufschütten
    erste = []
    for achse, flaeche, (_, art, breite, spuren), anzahl in kandidaten:
        c = achse.interpolate(0.5, normalized=True)
        if not (LINKS + 5 < c.x < RECHTS - 5 and UNTEN + 5 < c.y < OBEN - 5):
            continue
        q, r, s = stationen(achse, 4.0)
        if len(q) < 7:
            continue
        n = np.c_[-r[:, 1], r[:, 0]]
        h, li, re, gut = fahrbahn(q, n, dgm, dom, art, breite, spuren)
        frei = float((h - probe(dgm, q)).max())
        if 0.7 < frei < 40 and gut > 0.35:
            erste.append(dict(achse=achse, flaeche=flaeche, art=art, q=q, h=h, li=li, re=re, frei=frei))
    dgm = rampen(erste, achsen, baum, dgm, dom)
    import vorplatz; np.save(ZWISCHEN / "gelaende_roh.npy", dgm); dgm = vorplatz.graben(dgm).astype(dgm.dtype)      # Bahnhofsvorplatz: untere Ebene unter der Galerie
    np.save(ZWISCHEN / "gelaende.npy", dgm)

    aus, maske, belegt, bilder = [], np.zeros(dgm.shape, np.uint8), [], []
    for achse, flaeche, (_, art, breite, spuren), anzahl in kandidaten:
        c = achse.interpolate(0.5, normalized=True)
        if not (LINKS + 5 < c.x < RECHTS - 5 and UNTEN + 5 < c.y < OBEN - 5):
            continue
        # Erst grob messen, dann vorn und hinten so weit verlängern, bis die Brücke auf dem Boden aufliegt
        q, r, s = stationen(achse, 3.0)
        if len(q) < 4:
            continue
        n = np.c_[-r[:, 1], r[:, 0]]                                  # zeigt nach links
        h, li, re, gut = fahrbahn(q, n, dgm, dom, art, breite, spuren)
        if flaeche is not None:                                       # Breite aus der Umrissfläche, gemessen in der Mitte der Brücke
            mitten = range(len(q) // 4, max(len(q) * 3 // 4, len(q) // 4 + 1))
            li, re = (float(np.percentile([shapely.intersection(shapely.LineString([q[i], q[i] + n[i] * z * 40]), flaeche).length for i in mitten], 70)) for z in (1, -1))
        vor, nach = 3 + bis_zum_boden(q, n, h, li, re, dgm), 3 + bis_zum_boden(q[::-1], n[::-1], h[::-1], li, re, dgm)
        q, r, s = stationen(achse, vor, nach)
        n = np.c_[-r[:, 1], r[:, 0]]
        h, l2, r2, gut = fahrbahn(q, n, dgm, dom, art, breite, spuren)
        if flaeche is None:
            li, re = l2, r2
        q = q + n * (li - re) / 2                                     # Achse in die Mitte der Fahrbahn rücken
        links = rechts = np.full(len(q), (li + re) / 2)
        boden = probe(dgm, q)
        frei = h - boden > 0.7
        if frei.sum() < 2 or (h - boden).max() > 40:
            print("übersprungen (%.0f, %.0f): schwebt nicht" % (c.x - MITTE[0], c.y - MITTE[1]))
            continue
        band = shapely.Polygon(np.r_[q + n * links[:, None], (q - n * rechts[:, None])[::-1]]).buffer(0)
        if any(shapely.intersection(band, b).area > 0.5 * band.area for b in belegt):
            continue
        belegt.append(band)
        for p in (band.geoms if hasattr(band, "geoms") else [band]):
            e = np.asarray(p.exterior.coords)
            cv2.fillPoly(maske, [np.round(np.c_[e[:, 0] - LINKS + RAND - 0.5, OBEN + RAND - e[:, 1] - 0.5] * 16).astype(np.int32)], 1, shift=4)
        # Pfeiler: nur bei langen, hohen Brücken und nicht auf einer Straße oder einem Gleis
        pfeiler, felder = [], int(np.ceil(s[-1] / 28))
        for k in range(1, felder):
            i = int(round(k / felder * (len(q) - 1)))
            for di in (0, 1, -1, 2, -2, 3, -3, 4, -4):
                if 2 < i + di < len(q) - 3 and h[i + di] - boden[i + di] > 2.5:
                    pkt = shapely.Point(q[i + di]).buffer(3.5)
                    if not any(achsen[j][1] != WEG and abs(np.dot(np.subtract(*np.asarray(achsen[j][0].coords)[[-1, 0], :2]) / max(achsen[j][0].length, 1), r[i + di])) < 0.8
                               for j in baum.query(pkt, predicate="intersects")):
                        pfeiler.append(i + di)
                        break
        z = lambda w, f=100: np.round(np.asarray(w) * f).astype(int).tolist()
        aus.append(dict(art=art, breite=round(breite, 1), spuren=spuren, x=z(q[:, 0] - MITTE[0]), y=z(q[:, 1] - MITTE[1]), h=z(h - 300), links=z(links), rechts=z(rechts),
                        boden=z(boden - 300), pfeiler=pfeiler, fachwerk=int(art == BAHN and gut < 0.6 and flaeche is None and s[-1] > 80)))
        bilder.append(foto(q, n, links, rechts))
        print("%-7s (%5.0f, %5.0f) Länge %3.0f  Breite %4.1f  frei %4.1f m  glatt %3.0f %%  Pfeiler %d%s" % (("Straße", "Bahn", "Weg")[art], c.x - MITTE[0], c.y - MITTE[1], s[-1] - vor - nach,
              np.median(links + rechts), (h - boden).max(), gut * 100, len(pfeiler), "  Fläche" if flaeche is not None else ""))
    bild, platz = sammelbild([entwickeln(b).astype(np.uint8) for b in bilder])
    Image.fromarray(bild).save(WEB / "bruecken.webp", quality=84, method=5)
    for a, (x, y), b in zip(aus, platz, bilder):
        a["bild"] = [x, y, b.shape[1], b.shape[0]]
    aus = dict(bild=[bild.shape[1], bild.shape[0]], bruecken=aus)
    (WEB / "bruecken.json").write_text(json.dumps(aus, separators=(",", ":")))
    np.save(ZWISCHEN / "brueckenmaske.npy", maske.astype(bool))
    print(len(aus["bruecken"]), "Brücken, %.0f KB + Bild %.0f KB" % ((WEB / "bruecken.json").stat().st_size / 1e3, (WEB / "bruecken.webp").stat().st_size / 1e3), bild.shape)


if __name__ == "__main__":
    main()
