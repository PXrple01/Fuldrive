"""Misst im amtlichen Luftbild (20 cm pro Pixel), wo der Asphalt jeder Straße links und rechts aufhört.

Zu jeder Fahrbahn aus verkehr.py wird das Bild entlang der Achse "geradegezogen". Von der Mitte nach außen wird geprüft, bis wohin
der Belag gleich aussieht. Ergebnis: zwischen/strassenrand.pkl  [ {xy, links, rechts, …} je Fahrbahn ]"""
import pickle, sys
from multiprocessing import get_context
import cv2, numpy as np, shapely
from scipy import ndimage as nd
from gebiet import *
from bodenbild import ausschnitt
import verkehr

Q = np.arange(-10, 10.01, .2); DS = 1.0


def gerade(xy, l, s, q):
    """Punkte neben der Achse: s Meter entlang, q Meter nach links (+)"""
    p = np.c_[np.interp(s, l, xy[:, 0]), np.interp(s, l, xy[:, 1])]; a, b = np.clip(s - 1.5, 0, l[-1]), np.clip(s + 1.5, 0, l[-1])
    r = np.c_[np.interp(b, l, xy[:, 0]) - np.interp(a, l, xy[:, 0]), np.interp(b, l, xy[:, 1]) - np.interp(a, l, xy[:, 1])]; r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]
    return p[:, None] + np.c_[-r[:, 1], r[:, 0]][:, None] * q[None, :, None]


def miss(k):
    xy = k["xy"]; l = verkehr.laenge(xy); n = max(2, int(l[-1] / DS) + 1); s = np.linspace(0, l[-1], n); P = gerade(xy, l, s, Q); x0, y0, x1, y1 = *(P.reshape(-1, 2).min(0) - 1), *(P.reshape(-1, 2).max(0) + 1)
    m = int(np.ceil(max(x1 - x0, y1 - y0) * 5)) + 2
    if m > 6000 or k["merkmal"] & verkehr.TUNNEL: return None
    b = ausschnitt("fein", x0, y1, m); f = cv2.remap(b, ((P[..., 0] - x0) * 5 - .5).astype(np.float32), ((y1 - P[..., 1]) * 5 - .5).astype(np.float32), cv2.INTER_LINEAR).astype(np.float32) + 4
    hell = f.mean(-1); c = f / hell[..., None]                                       # Farbton unabhängig von der Helligkeit
    halb = k["b"] / 2; mitte = np.abs(Q) < max(1.0, halb - .9); w = min(31, 2 * (n // 2) + 1)
    # Vergleichswert: heller, sonniger Asphalt in der Nähe der Mitte
    ref = nd.percentile_filter(np.percentile(hell[:, mitte], 65, axis=1), 70, size=w, mode="nearest"); rc = nd.median_filter(np.median(c[:, mitte], 1), size=(w, 1), mode="nearest")
    rel = hell / ref[:, None]; dc = np.abs(c - rc[:, None]).max(-1)
    sonne = (rel > .80) & (rel < 1.15) & (dc < .045); schatten = (rel > .22) & (rel < .62) & (dc < .16) & (c[..., 1] < c[..., 2] * 1.02)
    a = (sonne | schatten).astype(np.float32); a = nd.grey_closing(a, size=(1, 5))         # Striche der Markierung überspringen
    t = nd.uniform_filter1d(a, min(n, 21), axis=0, mode="nearest"); t = nd.uniform_filter1d(t, 3, axis=1)
    m0 = len(Q) // 2; L, R = np.zeros(n), np.zeros(n)
    for i in range(n):
        j = m0
        while j + 1 < len(Q) and (t[i, j + 1] > .5 or t[i, j + 2:j + 4].min(initial=1) > .6 and j + 4 < len(Q)): j += 1
        L[i] = Q[j]; j = m0
        while j - 1 >= 0 and (t[i, j - 1] > .5 or j > 4 and t[i, j - 3:j - 1].min(initial=1) > .6): j -= 1
        R[i] = -Q[j]
    return dict(L=L, R=R, s=s, hell=ref, farbe=(rc * ref[:, None]).astype(np.float32))


def lauf(i): return i, miss(K[i])


if __name__ == "__main__":
    K = verkehr.kanten_bauen(); verkehr.breiten(K)
    with get_context("fork").Pool(4) as p: e = dict(p.imap_unordered(lauf, range(len(K)), 16))
    for i, k in enumerate(K): k["rand"] = e[i]
    pickle.dump(K, open(ZWISCHEN / "strassenrand.pkl", "wb")); g = [k for k in K if k["rand"]]
    print(len(K), "Fahrbahnen; halbe Breite bisher/gemessen:", *(f"Rang {r}: {np.mean([k['b'] / 2 for k in g if k['rang'] == r]):.1f}/{np.mean(np.concatenate([(k['rand']['L'] + k['rand']['R']) / 2 for k in g if k['rang'] == r])):.1f}" for r in range(8) if any(k['rang'] == r for k in g)))
