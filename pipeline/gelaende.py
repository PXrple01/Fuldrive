"""Setzt Gelände (DGM1) und Oberfläche mit Bäumen und Dächern (DOM1) zu je einem 1-Meter-Raster zusammen."""
import re, sys, zipfile
import numpy as np, rasterio
from rasterio.io import MemoryFile
from gebiet import ROH, ZWISCHEN, LINKS, RECHTS, UNTEN, OBEN, RAND


def mosaik(ordner):
    b, h = RECHTS - LINKS + 2 * RAND, OBEN - UNTEN + 2 * RAND
    x0, y1 = LINKS - RAND, OBEN + RAND
    bild = np.full((h, b), np.nan, np.float32)
    for zp in sorted(ordner.glob("*.zip")):
        with zipfile.ZipFile(zp) as z:
            for n in z.namelist():
                m = re.search(r"_32_(\d+)_(\d+)_1_he\.tif$", n)
                if not m:
                    continue
                kx, ky = int(m[1]) * 1000, int(m[2]) * 1000
                if kx + 1000 <= x0 or kx >= x0 + b or ky + 1000 <= y1 - h or ky >= y1:
                    continue
                with MemoryFile(z.read(n)) as mf, mf.open() as d:
                    a = d.read(1).astype(np.float32)
                    if d.nodata is not None:
                        a[a == d.nodata] = np.nan
                    ox, oy = round(d.bounds.left) - x0, y1 - round(d.bounds.top)
                sx, sy = max(0, -ox), max(0, -oy)
                ex, ey = min(a.shape[1], b - ox), min(a.shape[0], h - oy)
                if ex > sx and ey > sy:
                    teil = a[sy:ey, sx:ex]
                    ziel = bild[oy + sy:oy + ey, ox + sx:ox + ex]
                    gut = ~np.isnan(teil)
                    ziel[gut] = teil[gut]
    return bild


if __name__ == "__main__":
    ZWISCHEN.mkdir(parents=True, exist_ok=True)
    for n in sys.argv[1:] or ("dgm1", "dom1"):
        a = mosaik(ROH / n)
        np.save(ZWISCHEN / f"{n}.npy", a)
        print(n, a.shape, "Höhe %.1f bis %.1f m" % (np.nanmin(a), np.nanmax(a)), "Lücken %.2f %%" % (np.isnan(a).mean() * 100))
