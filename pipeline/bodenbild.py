"""Macht aus dem amtlichen Luftbild die Bodenbilder für die Webseite.

* Unter Bäumen sieht man im Luftbild nur die Krone. Die Bäume bauen wir selbst in 3D, deshalb wird der
  Boden darunter aufgefüllt (Wiese oder Straße, je nach Karte) und passend beschattet.
* scharf:    20 cm pro Pixel in den wichtigen Gebieten (siehe gebiet.py)
* mittel:    40 cm pro Pixel überall
* Übersicht: ganzer Ausschnitt, rund 1,5 m pro Pixel
* weit:      Umland, rund 12 m pro Pixel
* Licht:     Schattenhöhe und Himmelsanteil, 2,5 m pro Pixel

Je vier benachbarte Kacheln stecken in einer Datei, damit das Spiel weniger einzelne Dateien laden muss."""
import io, json, struct, sys
from concurrent.futures import ProcessPoolExecutor
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from gebiet import ZWISCHEN, WEB, MITTE, LINKS, RECHTS, UNTEN, OBEN, BREIT, HOCH, RAND, GROB, FEIN, ist_scharf
from licht import uebersicht, schattenhoehe, himmelsoffenheit

GRUEN, PFLASTER, WASSER = 3, 2, 4       # wie in wege.py
UEBERSTAND = 12                          # Pixel, damit an den Kachelgrenzen keine Naht entsteht


def entwickeln(b):
    """Luftbild etwas wärmer, kräftiger und kontrastreicher machen (Werte 0 bis 255)"""
    f = np.asarray(b, np.float32) / 255 * np.array([1.05, 1.01, 0.945], np.float32)
    grau = f @ np.array([0.3, 0.55, 0.15], np.float32)
    f = grau[..., None] + (f - grau[..., None]) * 1.18
    dunkel = np.clip((0.40 - grau) / 0.30, 0, 1)[..., None]                      # Schatten sind im Luftbild zu blau
    f = f * (1 + dunkel * np.array([0.16, 0.04, -0.17], np.float32))
    f = np.clip(f, 0, 1.15)
    f = f * (1 + 0.32 * (1 - f)) * 1.0 - 0.035 * (1 - f) ** 3
    return np.clip(f * 255, 0, 255)


def lichtkarten():
    """schatten.webp (bis zu welcher Höhe liegt Schatten) und himmel.webp (wie viel Himmel ist zu sehen), 2,5 m je Punkt"""
    dgm, dom, haus = (np.load(ZWISCHEN / f"{n}.npy") for n in ("dgm1", "dom1", "hausmaske")); sonne = json.load(open(ZWISCHEN / "sonne.json"))
    import zob, shapely                                              # Das Milchglasdach des Busbahnhofs lässt Licht durch, es zählt hier nicht als Dach
    x, y = np.meshgrid(np.arange(dgm.shape[1]) + LINKS - RAND + .5, OBEN + RAND - np.arange(dgm.shape[0]) - .5); glas = shapely.contains_xy(zob.DACH.buffer(1.6), x, y); dom = np.where(glas, dgm, dom); haus = haus.astype(bool) & ~glas
    s = schattenhoehe(dom, sonne["azimut"], sonne["hoehe"], 90)
    klein = lambda a: cv2.resize(a, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    himmel = cv2.resize(himmelsoffenheit(klein(dom), klein(dgm)), dgm.shape[::-1])
    # Im Haus gibt es kein Licht zu messen: dort den Wert direkt daneben übernehmen
    innen = cv2.dilate(haus.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    i = nd.distance_transform_edt(innen, return_distances=False, return_indices=True)
    gr = (round(BREIT / 2.5), round(HOCH / 2.5))
    for name, karte in (("schatten", np.clip((s - dgm)[tuple(i)], 0, 51) * 5), ("himmel", himmel[tuple(i)] * 255)):
        a = cv2.resize(karte[RAND:-RAND, RAND:-RAND], gr, interpolation=cv2.INTER_AREA)
        Image.fromarray(a.round().astype(np.uint8)).save(WEB / f"{name}.webp", quality=80, method=4)


def berechne_fuellung():
    lichtkarten(); dgm, dom = (np.load(ZWISCHEN / f"{n}.npy") for n in ("dgm1", "dom1"))
    haus, krone, art = (np.load(ZWISCHEN / f"{n}.npy") for n in ("hausmaske", "kronen", "bodenart"))
    sonne = json.load(open(ZWISCHEN / "sonne.json"))
    s = schattenhoehe(dom, sonne["azimut"], sonne["hoehe"], 90)
    foto = np.zeros((*dgm.shape, 3), np.float32)
    foto[RAND:-RAND, RAND:-RAND] = uebersicht()
    maske = (cv2.dilate(krone.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~haus
    maske |= np.load(ZWISCHEN / "brueckenmaske.npy")                  # Brücken haben ihr eigenes Bild, darunter ist Fluss oder Wiese
    schatten = np.clip((s - dgm - 0.2) / 0.8, 0, 1)
    fuell = np.zeros_like(foto)
    for gruppe in (True, False):                                      # Wiese und befestigter Boden getrennt
        ziel = (art == GRUEN) == gruppe
        quelle = (ziel & ~maske & ~haus & (schatten < 0.05)).astype(np.float32)
        farbe, gewicht = np.zeros_like(foto), np.zeros(dgm.shape, np.float32)
        for klein, g in ((1, 1), (4, 0.05), (16, 0.002)):             # erst nah, dann immer weiter weg suchen
            f = cv2.resize(foto * quelle[..., None], None, fx=1 / klein, fy=1 / klein, interpolation=cv2.INTER_AREA)
            w = cv2.resize(quelle, None, fx=1 / klein, fy=1 / klein, interpolation=cv2.INTER_AREA)
            farbe += cv2.resize(cv2.GaussianBlur(f, (0, 0), 2.7), dgm.shape[::-1]) * g
            gewicht += cv2.resize(cv2.GaussianBlur(w, (0, 0), 2.7), dgm.shape[::-1]) * g
        fuell[ziel] = (farbe / np.maximum(gewicht, 1e-7)[..., None])[ziel]
    weich = cv2.GaussianBlur(schatten, (0, 0), 0.7)[..., None]
    fuell *= 1 - weich * np.array([0.69, 0.64, 0.54], np.float32)          # so dunkel wie echte Schatten im Foto
    np.save(ZWISCHEN / "fuell_farbe.npy", np.clip(fuell, 0, 255).astype(np.uint8))
    np.save(ZWISCHEN / "fuell_maske.npy", maske.astype(np.uint8) * 255)
    print("aufgefüllt: %.1f %% der Fläche" % (maske.mean() * 100))


def fuelle(bild, x0, y1, px_pro_m, saat):
    """Ersetzt Baumkronen im Bild (linke obere Ecke x0/y1 in UTM) durch den aufgefüllten Boden"""
    fuell, maske = np.load(ZWISCHEN / "fuell_farbe.npy", mmap_mode="r"), np.load(ZWISCHEN / "fuell_maske.npy", mmap_mode="r")
    h, b = bild.shape[:2]
    gx, gy = (np.arange(b) + 0.5) / px_pro_m + x0 - LINKS + RAND - 0.5, (np.arange(h) + 0.5) / px_pro_m + OBEN + RAND - y1 - 0.5
    ax, ay = max(0, int(gx[0]) - 1), max(0, int(gy[0]) - 1)
    teil = slice(ay, int(gy[-1]) + 3), slice(ax, int(gx[-1]) + 3)
    X, Y = np.meshgrid((gx - ax).astype(np.float32), (gy - ay).astype(np.float32))
    f = cv2.remap(np.ascontiguousarray(fuell[teil]), X, Y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    m = cv2.remap(np.ascontiguousarray(maske[teil]), X, Y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255
    m = np.clip((m - 0.35) / 0.3, 0, 1)[..., None]
    if px_pro_m > 2:
        z = np.random.default_rng(saat)
        r = sum(cv2.resize(z.normal(0, 1, (h // k + 1, b // k + 1)).astype(np.float32), (b, h), interpolation=cv2.INTER_CUBIC) * g
                for k, g in ((1, 0.035), (3, 0.045), (9, 0.04)))
        f = f * (1 + r[..., None])
    return bild * (1 - m) + f * m


BLOECKE = {"fein": (LINKS - 200, UNTEN, 400, 5), "mittel": (LINKS, UNTEN, 800, 2.5), "infra": (LINKS, UNTEN, 800, 2.5)}     # Anfang, Kantenlänge, Pixel pro Meter
_merk = {}


def block(art, i, j):
    k = art, i, j
    if k not in _merk:
        if len(_merk) > 6:
            _merk.pop(next(iter(_merk)))
        x0, y0, m, _ = BLOECKE[art]
        p = ZWISCHEN / "luft" / f"{art}_{x0 + i * m}_{y0 + j * m}.png"
        _merk[k] = np.asarray(Image.open(p)) if p.exists() else None
    return _merk[k]


def ausschnitt(art, x0, y1, n):
    """n×n Pixel ab der linken oberen Ecke x0/y1; fehlende Ränder werden aus dem nächsten vorhandenen Bild ergänzt"""
    bx, by, m, p = BLOECKE[art]
    aus = np.zeros((n, n, 3), np.uint8)
    da = np.zeros((n, n), bool)
    X, Y = x0 + (np.arange(n) + 0.5) / p, y1 - (np.arange(n) + 0.5) / p
    i, j = ((X - bx) // m).astype(int), ((Y - by) // m).astype(int)
    u, v = ((X - bx - i * m) * p).astype(int), (((j + 1) * m - (Y - by)) * p).astype(int)
    for a in np.unique(i):
        for b in np.unique(j):
            q = block(art, a, b)
            if q is not None:
                s, z = np.nonzero(i == a)[0], np.nonzero(j == b)[0]
                aus[np.ix_(z, s)] = q[np.ix_(np.clip(v[z], 0, 1999), np.clip(u[s], 0, 1999))]
                da[np.ix_(z, s)] = True
    if not da.all():
        k = nd.distance_transform_edt(~da, return_distances=False, return_indices=True)
        aus = aus[tuple(k)]
    return aus


def kachelpaket(a):
    """Vier Kacheln (2 × 2) in eine Datei: erst viermal die Länge, dann die Bilder"""
    art, I, J, guete = a
    m, p = {"fein": (FEIN, 5), "mittel": (GROB, 2.5)}[art]
    teile = []
    for dj in (0, 1):
        for di in (0, 1):
            x0, y0 = LINKS + (2 * I + di) * m, UNTEN + (2 * J + dj) * m
            if x0 >= RECHTS or y0 >= OBEN or (art == "fein" and not ist_scharf(x0 + m / 2, y0 + m / 2)):
                teile.append(b"")
                continue
            n, r = round(m * p) + 2 * UEBERSTAND, UEBERSTAND / p
            b = fuelle(ausschnitt(art, x0 - r, y0 + m + r, n).astype(np.float32), x0 - r, y0 + m + r, p, I * 991 + J * 4 + dj * 2 + di)
            puffer = io.BytesIO()
            Image.fromarray(entwickeln(b).astype(np.uint8)).save(puffer, format="WEBP", quality=guete, method=5)
            teile.append(puffer.getvalue())
    if not any(teile):
        return 0, 0
    (WEB / "boden" / f"{art}_{I}_{J}.bin").write_bytes(struct.pack("<4I", *map(len, teile)) + b"".join(teile))
    return sum(map(len, teile)), sum(1 for t in teile if t)


def grosse_bilder():
    b = entwickeln(fuelle(uebersicht().astype(np.float32), LINKS, OBEN, 1, 0)).astype(np.uint8)
    for n, name in ((4096, "uebersicht.webp"), (2048, "uebersicht_klein.webp")):
        Image.fromarray(cv2.resize(b, (n, n), interpolation=cv2.INTER_AREA)).save(WEB / name, quality=80, method=4)
    w = np.concatenate([np.concatenate([np.asarray(Image.open(ZWISCHEN / "luft" / f"weit_{MITTE[0] - 12000 + i * 4000}_{MITTE[1] + 12000 - (j + 1) * 4000}.png")) for i in range(6)], 1)
                        for j in range(6)])
    Image.fromarray(cv2.resize(entwickeln(w).astype(np.uint8), (2048, 2048), interpolation=cv2.INTER_AREA)).save(WEB / "weit.webp", quality=76, method=4)
    art = np.load(ZWISCHEN / "bodenart.npy")[RAND:-RAND, RAND:-RAND]
    k = lambda v: cv2.resize((art == v).astype(np.uint8) * 255, (BREIT // 2, HOCH // 2), interpolation=cv2.INTER_AREA) > 110
    p = Image.fromarray(np.select([k(WASSER), k(PFLASTER), k(GRUEN)], [3, 1, 2], 0).astype(np.uint8), "P")   # 2 m pro Pixel
    p.putpalette([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
    p.save(WEB / "bodenart.png", optimize=True)


if __name__ == "__main__":
    if "bilder" not in sys.argv:
        berechne_fuellung()
    (WEB / "boden").mkdir(parents=True, exist_ok=True)
    arbeit = [("mittel", i, j, 68) for i in range(BREIT // GROB // 2) for j in range(HOCH // GROB // 2)]
    arbeit += [("fein", i, j, 80) for i in range(BREIT // FEIN // 2) for j in range(HOCH // FEIN // 2)]
    with ProcessPoolExecutor(4) as ex:
        g = ex.submit(grosse_bilder)
        e = list(ex.map(kachelpaket, arbeit, chunksize=2))
        g.result()
    for art in ("mittel", "fein"):
        t = [x for a, x in zip(arbeit, e) if a[0] == art and x[1]]
        print(art, len(t), "Pakete mit", sum(x[1] for x in t), "Kacheln, %.1f MB" % (sum(x[0] for x in t) / 1e6))
