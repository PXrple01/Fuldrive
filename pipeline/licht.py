"""Findet heraus, wo die Sonne beim Luftbildflug stand, und berechnet daraus eine Licht-Karte.

Trick: Schatten im Foto sind dunkel. Wir probieren viele Sonnenstände durch, werfen mit dem
Oberflächenmodell (DOM1) Schatten und nehmen den Stand, der am besten zu den dunklen Stellen passt."""
import json
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from gebiet import ZWISCHEN, MITTE, LINKS, OBEN, BREIT, HOCH, RAND


def uebersicht(px_pro_m=1):
    """Luftbild des ganzen Ausschnitts, 1 Pixel pro Meter (oder feiner)"""
    n = round(800 * px_pro_m)
    bild = np.zeros((HOCH // 800 * n, BREIT // 800 * n, 3), np.uint8)
    for i in range(BREIT // 800):
        for j in range(HOCH // 800):
            b = np.asarray(Image.open(ZWISCHEN / "luft" / f"mittel_{LINKS + i * 800}_{OBEN - (j + 1) * 800}.png"))
            bild[j * n:(j + 1) * n, i * n:(i + 1) * n] = cv2.resize(b, (n, n), interpolation=cv2.INTER_AREA)
    return bild


def schattenhoehe(dom, azimut, hoehe, weite=130):
    """Bis zu welcher Höhe liegt jeder Punkt im Schatten? Azimut 0 = Norden, 90 = Osten."""
    a, tan = np.radians(azimut), np.tan(np.radians(hoehe))
    dx, dy = np.sin(a), -np.cos(a)          # Bildkoordinaten: y zeigt nach unten
    h = np.full_like(dom, -1e3)
    H, B = dom.shape
    for t in range(1, weite):
        ix, iy = int(round(dx * t)), int(round(dy * t))
        z = slice(max(0, -iy), min(H, H - iy)), slice(max(0, -ix), min(B, B - ix))
        q = slice(max(0, iy), min(H, H + iy)), slice(max(0, ix), min(B, B + ix))
        np.maximum(h[z], dom[q] - np.hypot(ix, iy) * tan, out=h[z])
    return h


def himmelsoffenheit(dom, boden, meter=2, richtungen=16):
    """Wie viel Himmel sieht man vom Boden aus? 1 = freies Feld, 0 = tiefer Schacht."""
    summe = np.zeros_like(dom)
    H, B = dom.shape
    for k in range(richtungen):
        a = 2 * np.pi * k / richtungen
        m = np.zeros_like(dom)
        for t in (1, 2, 3, 5, 8, 13, 21):
            ix, iy = int(round(np.cos(a) * t)), int(round(np.sin(a) * t))
            z = slice(max(0, -iy), min(H, H - iy)), slice(max(0, -ix), min(B, B - ix))
            q = slice(max(0, iy), min(H, H + iy)), slice(max(0, ix), min(B, B + ix))
            np.maximum(m[z], (dom[q] - boden[z]) / (t * meter), out=m[z])
        summe += 1 - m / np.sqrt(1 + m * m)
    return summe / richtungen


if __name__ == "__main__":
    dgm, dom = (np.load(ZWISCHEN / f"{n}.npy") for n in ("dgm1", "dom1"))
    foto = uebersicht()
    zeile, spalte = OBEN - MITTE[1] - 500, MITTE[0] - LINKS - 500      # ein Quadratkilometer Innenstadt reicht zum Messen
    bild = foto[zeile:zeile + 1000, spalte:spalte + 1000].astype(np.float32)
    g, d = (a[zeile + RAND:zeile + RAND + 1000, spalte + RAND:spalte + RAND + 1000] for a in (dgm, dom))
    hell = bild.mean(2)
    gruen = bild[..., 1] - bild[..., [0, 2]].max(2)
    boden = (d - g < 0.4) & (gruen < 6)      # Straßen, Plätze, Höfe
    boden[:130] = boden[-130:] = False
    boden[:, :130] = boden[:, -130:] = False
    x = hell[boden] - hell[boden].mean()

    def guete(az, el):
        m = ((schattenhoehe(d, az, el, 90) > g + 0.3)[boden]).astype(np.float32)
        m -= m.mean()
        return float((m * -x).sum() / np.sqrt((m * m).sum() * (x * x).sum() + 1e-9))

    best = max((guete(a, e), a, e) for a in range(75, 300, 15) for e in (25, 35, 45, 55))
    for schritt in (6, 3, 1.5, 0.75):
        _, a0, e0 = best
        best = max((guete(a, e), a, e) for a in (a0 - schritt, a0, a0 + schritt) for e in (e0 - schritt, e0, e0 + schritt))
    g_, az, el = best
    print("Sonne: Azimut %.1f°, Höhe %.1f°, Übereinstimmung %.2f" % (az, el, g_))
    json.dump({"azimut": az, "hoehe": el, "guete": g_}, open(ZWISCHEN / "sonne.json", "w"))
