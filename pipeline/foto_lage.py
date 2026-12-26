"""Rückt die Straßenfotos an ihren genauen Platz. Das GPS liegt oft 3 bis 5 m daneben.

Vergleicht die Linie, an der in jedem 360°-Foto der Himmel beginnt, mit der Linie, die das amtliche Oberflächenmodell (Häuser und Bäume) dort ergeben müsste,
und verschiebt und dreht das Foto, bis beide am besten passen. Ergebnis: zwischen/foto_lage.json { id: [x, y, Blickrichtung, Güte vorher, Güte nachher, Neigung nach Norden, Neigung nach Osten] }"""
import json, os, sys, time
from multiprocessing import get_context
import cv2, numpy as np
from gebiet import *

N = 360; AUGE = 2.45
AZ = np.radians(np.arange(N)); SIN, COS = np.sin(AZ), np.cos(AZ); WEG = np.unique(np.round(np.geomspace(2.0, 170, 64), 2))
SD = ROH / "pano" / "sd"


def himmelslinie(im):
    """Höhenwinkel (Grad), bei dem in jeder Richtung der Himmel beginnt; NaN = unklar"""
    H, W = im.shape[:2]; k = cv2.resize(im, (1024, 512), interpolation=cv2.INTER_AREA); H, W = 512, 1024; f = cv2.GaussianBlur(k, (0, 0), 1.0).astype(np.float32); g = f.mean(2); b, gr, r = f[..., 0], f[..., 1], f[..., 2]
    kante = np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)) / 4; koernig = cv2.GaussianBlur(np.abs(k.astype(np.float32).mean(2) - g), (0, 0), 2.0)
    himmel = ((b > r + 6) & (g > 85) | (g > 168) & (np.abs(b - r) < 26)) & (koernig < 5.5) & (b > r - 14) & (b >= gr - 6)
    himmel &= kante < 16; himmel[:40] = True                                                            # ganz oben ist immer Himmel (oder der verwischte Pol)
    m = cv2.morphologyEx(himmel.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 5), np.uint8)); m[:40] = 1; nr, l = cv2.connectedComponents(m, connectivity=4); m = l == l[0, W // 2]
    zu = ~m; zu[:60] = False; lauf = cv2.erode(zu.astype(np.uint8), np.ones((5, 1), np.uint8), anchor=(0, 0)) > 0; erst = np.where(lauf.any(0), lauf.argmax(0), H - 1)      # Leitungen und Vögel überspringen
    e = 90 - (erst + .5) / H * 180; e[erst >= H * .56] = np.nan; q = np.interp((np.arange(N) + .5) / N * W, np.arange(W) + .5, np.nan_to_num(e, nan=0)); return q


def modell(x, y, z):
    """Himmelslinie des Oberflächenmodells für mehrere Standorte (n) → n × 360 Winkel"""
    X = x[:, None, None] + SIN[None, :, None] * WEG[None, None]; Y = y[:, None, None] + COS[None, :, None] * WEG[None, None]
    i = np.clip((OBEN + RAND - Y).astype(np.int32), 0, DOM.shape[0] - 1); j = np.clip((X - LINKS + RAND).astype(np.int32), 0, DOM.shape[1] - 1)
    return np.degrees(np.arctan(((DOM[i, j] - z[:, None, None]) / WEG).max(2)))


def suche(a):
    pid, p = a
    try:
        im = cv2.imread(str(SD / f"{pid}.jpg"))
        if im is None: return pid, None
        s = himmelslinie(im); x0, y0, az = p["x"], p["y"], p["az"] % 360; s = np.interp((np.arange(N) - az + 180) % 360, np.arange(N) + .5, s, period=360)      # jetzt nach Himmelsrichtung sortiert
        boden = lambda x, y: DGM[np.clip((OBEN + RAND - y).astype(int), 0, DGM.shape[0] - 1), np.clip((x - LINKS + RAND).astype(int), 0, DGM.shape[1] - 1)] + AUGE
        def guete(x, y, dreh):                    # kleinster mittlerer Fehler über alle Drehungen
            M = modell(x, y, boden(x, y)); F = np.stack([np.minimum(np.abs(np.interp((np.arange(N) + d) % 360, np.arange(N), s, period=360) - M), 9).mean(1) for d in dreh]); return F
        f0 = float(guete(np.array([x0]), np.array([y0]), [0])[0, 0]); g = np.arange(-6, 6.1, 1.5); gx, gy = [q.ravel() for q in np.meshgrid(g, g)]; strafe = np.hypot(gx, gy) * .035
        d = np.arange(-7, 8, 1.0); F = guete(x0 + gx, y0 + gy, d) + strafe + np.abs(d)[:, None] * .02; k = np.unravel_index(F.argmin(), F.shape); bx, by, bd = gx[k[1]], gy[k[1]], d[k[0]]
        for schritt, dd in ((.75, .5), (.35, .25)):
            g = np.arange(-2, 2.1) * schritt; ax, ay = [q.ravel() for q in np.meshgrid(g, g)]; ax, ay = ax + bx, ay + by; d = bd + np.arange(-2, 3) * dd; F = guete(x0 + ax, y0 + ay, d) + np.hypot(ax, ay) * .035 + np.abs(d)[:, None] * .02; k = np.unravel_index(F.argmin(), F.shape); bx, by, bd = ax[k[1]], ay[k[1]], d[k[0]]
        # Neigung der Kamera: eine schräg gehaltene Kamera hebt die Himmelslinie auf einer Seite und senkt sie gegenüber
        f1 = float(guete(np.array([x0 + bx]), np.array([y0 + by]), [bd])[0, 0]); neig = np.zeros(2); roh = s
        for _ in range(3):
            q = np.array([x0 + bx]), np.array([y0 + by]); M = modell(*q, boden(*q))[0]; i = np.arange(N); r = np.interp((i + bd) % 360, i, s, period=360) - M; A = np.c_[COS, SIN, np.ones(N)]; w = np.ones(N); c = np.zeros(3)
            for g in (9, 6, 4, 3, 2.5, 2.5, 2.5): w = np.clip(1 - ((r - A @ c) / g) ** 2, 0, None) ** 2 + 1e-4; c = np.linalg.solve((A * w[:, None]).T @ A + np.diag([2, 2, 6]), (A * w[:, None]).T @ r)
            n2 = neig + c[:2]; n2 *= min(1, 11 / max(np.hypot(*n2), 1e-6)); a = np.radians(i - bd); s2 = roh - n2[0] * np.cos(a) - n2[1] * np.sin(a); alt = s; s = s2
            g = np.arange(-2, 2.1) * .5; ax, ay = [q.ravel() for q in np.meshgrid(g, g)]; ax, ay = ax + bx, ay + by; d = bd + np.arange(-2, 3) * .4; F = guete(x0 + ax, y0 + ay, d) + np.hypot(ax, ay) * .035; k = np.unravel_index(F.argmin(), F.shape); f2 = float(guete(x0 + ax[k[1]:k[1] + 1], y0 + ay[k[1]:k[1] + 1], [d[k[0]]])[0, 0])
            if f2 > f1 * .985: s = alt; break
            f1, bx, by, bd, neig = f2, ax[k[1]], ay[k[1]], d[k[0]], n2
        return pid, [round(x0 + bx, 2), round(y0 + by, 2), round((az - bd) % 360, 2), round(f0, 3), round(f1, 3), round(float(neig[0]), 2), round(float(neig[1]), 2)]
    except Exception as e: return pid, str(e)


def lade():
    global DOM, DGM
    DOM, DGM = np.load(ZWISCHEN / "dom1.npy").astype(np.float32), np.load(ZWISCHEN / "dgm1.npy").astype(np.float32)


if __name__ == "__main__":
    t0 = time.time(); lade(); A = json.load(open(ROH / "pano" / "alle.json")); da = {f[:-4] for f in os.listdir(SD)}; L = [k for k in json.load(open(ZWISCHEN / "foto_wahl.json"))["fotos"] if k in da]
    if len(sys.argv) > 1: L = L[::max(1, len(L) // int(sys.argv[1]))]
    with get_context("fork").Pool(4) as p: E = dict(p.imap_unordered(suche, [(k, A[k]) for k in L], 8))
    gut = {k: v for k, v in E.items() if isinstance(v, list)}; q = np.array([v[3:] for v in gut.values()]); print('Neigung', np.percentile(np.hypot(q[:, 2], q[:, 3]), [25, 50, 75, 95]).round(1)); w = np.array([np.hypot(v[0] - A[k]["x"], v[1] - A[k]["y"]) for k, v in gut.items()])
    print(len(gut), "Fotos, Fehler vorher", np.percentile(q[:, 0], [25, 50, 75]).round(2), "nachher", np.percentile(q[:, 1], [25, 50, 75]).round(2), "Verschiebung", np.percentile(w, [25, 50, 75, 95]).round(1), "Fehler:", [v for v in E.values() if isinstance(v, str)][:2], "%.0f s" % (time.time() - t0))
    json.dump(gut, open(ZWISCHEN / ("foto_lage.json" if len(sys.argv) < 2 else "foto_lage_probe.json"), "w"))
