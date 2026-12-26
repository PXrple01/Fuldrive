"""Holt das amtliche Luftbild (DOP20, 20 cm pro Pixel) kachelweise vom Kartendienst des Landes Hessen."""
import io, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from gebiet import ZWISCHEN, MITTE, LINKS, RECHTS, UNTEN, OBEN, ist_scharf

WMS = "https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows"


def hole(x0, y0, meter, px, ebene="he_dop_rgb"):
    q = dict(SERVICE="WMS", VERSION="1.3.0", REQUEST="GetMap", LAYERS=ebene, STYLES="", CRS="EPSG:25832",
             BBOX=f"{x0},{y0},{x0 + meter},{y0 + meter}", WIDTH=px, HEIGHT=px, FORMAT="image/png")
    for versuch in range(4):
        try:
            with urllib.request.urlopen(WMS + "?" + urllib.parse.urlencode(q), timeout=90) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGB")
        except Exception as e:
            time.sleep(2 * versuch + 1)
            fehler = e
    raise fehler


def block(a):
    name, x0, y0, meter, px = a
    ziel = ZWISCHEN / "luft" / f"{name}_{x0}_{y0}.png"
    if not ziel.exists():
        hole(x0, y0, meter, px, "he_dop20_cir" if name == "infra" else "he_dop_rgb").save(ziel, compress_level=1)
    return ziel.name


def infrarot():
    """Infrarot-Luftbild (40 cm pro Pixel): darin leuchten Pflanzen, deshalb erkennt man Wiesen sicher"""
    jobs = [("infra", x, y, 800, 2000) for x in range(LINKS, RECHTS, 800) for y in range(UNTEN, OBEN, 800)]
    with ThreadPoolExecutor(5) as ex:
        list(ex.map(block, jobs))


if __name__ == "__main__" and sys.argv[1:] == ["infrarot"]:
    infrarot()
elif __name__ == "__main__":
    (ZWISCHEN / "luft").mkdir(parents=True, exist_ok=True)
    jobs = []
    for x in range(LINKS - 200, RECHTS, 400):              # ganz scharf: 20 cm pro Pixel, nur in den wichtigen Gebieten
        for y in range(UNTEN, OBEN, 400):
            if any(ist_scharf(x + dx, y + dy) for dx in (100, 300) for dy in (100, 300)):
                jobs.append(("fein", x, y, 400, 2000))
    for x in range(LINKS, RECHTS, 800):                    # überall: 40 cm pro Pixel
        for y in range(UNTEN, OBEN, 800):
            jobs.append(("mittel", x, y, 800, 2000))
    for i in range(6):                                     # weites Umland: 8 m pro Pixel
        for j in range(6):
            jobs.append(("weit", MITTE[0] - 12000 + i * 4000, MITTE[1] - 12000 + j * 4000, 4000, 500))
    t = time.time()
    with ThreadPoolExecutor(5) as ex:
        for k, n in enumerate(ex.map(block, jobs), 1):
            if k % 10 == 0 or k == len(jobs):
                print(k, "/", len(jobs), n, "%.0f s" % (time.time() - t), flush=True)
