"""Findet Gauben, Schornsteine und Dachaufbauten der echten Häuser.

Das amtliche Gebäudemodell kennt nur glatte Dächer. Das Oberflächenmodell (1 Messwert je Quadratmeter) enthält aber alles, was darauf steht.
Zieht man beide voneinander ab, bleiben genau die Gauben und Schornsteine übrig. Ergebnis: zwischen/dachaufbau.pkl { Haus: [Aufbau, …] }"""
import pickle, sys, time
from multiprocessing import get_context
import cv2, numpy as np, shapely
from shapely.geometry import Polygon
from gebiet import *

GAUBE, KAMIN, KASTEN, KUPPEL = range(4)


def newell(r):
    q = np.roll(r, -1, 0); return np.array([((r[:, 1] - q[:, 1]) * (r[:, 2] + q[:, 2])).sum(), ((r[:, 2] - q[:, 2]) * (r[:, 0] + q[:, 0])).sum(), ((r[:, 0] - q[:, 0]) * (r[:, 1] + q[:, 1])).sum()]) / 2


def haus(nr):
    h = HA[nr]; F = []
    for art, r, loecher in h["flaechen"]:
        if art != "dach" or len(r) < 3: continue
        N = newell(r); l = np.linalg.norm(N)
        if l < 1.5 or abs(N[2]) / l < .2: continue
        N = N / l * np.sign(N[2]); F.append((r, loecher, N))
    if not F: return nr, []
    a = np.concatenate([f[0][:, :2] for f in F]); x0, y0 = np.floor(a.min(0)).astype(int) - 1; x1, y1 = np.ceil(a.max(0)).astype(int) + 1; b, t = x1 - x0, y1 - y0; j0, i0 = x0 - LINKS + RAND, OBEN + RAND - y1
    if j0 < 0 or i0 < 0 or i0 + t > DOM.shape[0] or j0 + b > DOM.shape[1] or b * t > 60000: return nr, []
    D = np.asarray(DOM[i0:i0 + t, j0:j0 + b], np.float32); X, Y = np.meshgrid(x0 + np.arange(b) + .5, y1 - np.arange(t) - .5); hoch = np.full((t, b), -1e9); wer = np.full((t, b), -1); baum = KRONE[i0:i0 + t, j0:j0 + b] > 0
    for k, (r, lo, N) in enumerate(F):
        p = Polygon(r[:, :2], [q[:, :2] for q in lo if len(q) > 2]);
        if not p.is_valid: p = p.buffer(0)
        q = p.buffer(-.25);
        if q.is_empty: continue
        m = shapely.contains_xy(q, X, Y); z = r[:, 2].mean() - (N[0] * (X - r[:, 0].mean()) + N[1] * (Y - r[:, 1].mean())) / N[2]; m &= z > hoch; hoch[m] = z[m]; wer[m] = k
    R = np.where(wer >= 0, D - hoch, np.nan); aus = []
    # Neben einem höheren Dach (Nachbarhaus, höherer Hausteil) misst der Laser schon dessen Kante: das ist kein Aufbau
    G = GZ[i0:i0 + t, j0:j0 + b]; stufe = np.zeros((t, b), bool); V_ = [r[:, 2].mean() + (N[0] * r[:, 0].mean() + N[1] * r[:, 1].mean()) / N[2] for r, _, N in F]; ax, ay, c0 = (np.array(q)[np.maximum(wer, 0)] for q in ([-f[2][0] / f[2][2] for f in F], [-f[2][1] / f[2][2] for f in F], V_))
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            if di or dj: zn = np.full((t, b), -1e9); q = G[max(0, di):t + min(0, di), max(0, dj):b + min(0, dj)]; zn[max(0, -di):max(0, -di) + q.shape[0], max(0, -dj):max(0, -dj) + q.shape[1]] = q; stufe |= (zn - (c0 + ax * (X + dj) + ay * (Y - di)) > .5) & (D < zn + .5)
    for k, (r, lo, N) in enumerate(F):                 # Dach des Modells an die Messung anpassen (kleine Fehler in Höhe und Neigung)
        m = wer == k; n = m.sum()
        if n < 5: continue
        v = R[m]; A = np.c_[np.ones(n), X[m] - r[:, 0].mean(), Y[m] - r[:, 1].mean()]; c = np.array([np.median(v), 0, 0])
        if n > 14:
            for g in (1.2, .8, .5, .4): w = 1 / (1 + ((v - A @ c) / g) ** 2) ** 2 * np.where(v - A @ c > .3, .5, 1); c = np.linalg.solve((A * w[:, None]).T @ A + np.diag([1e-3, 40, 40]), (A * w[:, None]).T @ v)
            c[1:] = np.clip(c[1:], -.12, .12)
        R[m] = v - A @ c; F[k] = (*F[k], c, float(np.median(np.abs(v - A @ c))))
    R = np.where(np.isfinite(R), R, 0); R[stufe] = np.minimum(R[stufe], 0); steil = np.array([np.degrees(np.arccos(f[2][2])) for f in F])[np.maximum(wer, 0)]; steil[wer < 0] = 0; P = R.copy()
    maske = (R > np.where(steil > 14, .42, .30)) & (wer >= 0); n, l, st, mi = cv2.connectedComponentsWithStats(maske.astype(np.uint8), connectivity=4)
    for i in range(1, n):
        m = l == i; k = np.bincount(wer[m]).argmax()
        if len(F[k]) < 5 or F[k][4] > .45: continue
        r, lo, N, c, streu = F[k]; al = np.degrees(np.arccos(N[2])); zahl = int(m.sum()); hm = float(R[m].max())
        if baum[m].mean() > .35 or hm > (3.6 if al > 14 else 5) or zahl > 400: continue
        breiter = cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & (wer >= 0) & ((l == 0) | m) & (R > .08); V = float(R[breiter].sum()); w = np.maximum(R, 0) * breiter; cx, cy = float((X * w).sum() / w.sum()), float((Y * w).sum() / w.sum())
        ebene = lambda x, y: r[:, 2].mean() - (N[0] * (x - r[:, 0].mean()) + N[1] * (y - r[:, 1].mean())) / N[2]
        if al > 14:
            berg = -N[:2] / np.hypot(*N[:2]); u = np.array([berg[1], -berg[0]]); ta = np.hypot(*N[:2]) / N[2]; U, S = X * u[0] + Y * u[1], X * berg[0] + Y * berg[1]; bu, bs = np.ptp(U[m]) + 1, np.ptp(S[m]) + 1
            if zahl <= 2 and hm > .5 or zahl <= 4 and hm > 1.0 and bu < 2.3 and V < 2.6:
                grenz = r[:, :2] @ berg; aus.append(dict(art=KAMIN, x=cx, y=cy, oben=float(D[m].max()) + .12, unten=float(ebene(cx, cy)), v=V, u=u.tolist(), dach=k, um=float((U * w).sum() / w.sum()), s=float((S * w).sum() / w.sum()), rel=float(((S * w).sum() / w.sum() - grenz.min()) / max(1, np.ptp(grenz))), hm=hm, ta=float(ta), n=N.tolist(), p=r.mean(0).tolist(), berg=berg.tolist(), al=float(al))); continue
            if zahl < 3 or al < 24: continue
            # Gaube: vorderste Reihe finden, daraus Höhe, Tiefe und (über das Volumen) die Breite
            s = S[m]; vorn = s < s.min() + 1.05; hv = float(np.percentile(R[m][vorn], 70)); tb = min(.10, ta * .3); hf = hv + .5 * (ta - tb); hf = float(np.clip(hf, .9, 2.4)); tief = hf / (ta - tb); breite = V / (hf * tief / 2); u0, u1 = U[m].min() - .5, U[m].max() + .5; breite = float(np.clip(breite, max(1.0, bu - 1.1), bu + .5)); um = float((U * w).sum() / w.sum()); s0 = float(S[m][vorn].mean() - .5); grenz = r[:, :2] @ berg
            davor = breiter & ~m & (S < s0 + .4) & (np.abs(U - um) < breite / 2); f = float(np.clip(np.median(R[davor]) / max(hv, .3), 0, .8)) if davor.any() else 0; s0 = max(s0 - f * .6, float(grenz.min()) + .05)
            mitte = np.abs(U - um) < breite * .2; rand = np.abs(U - um) > breite * .3; giebel = float(np.median(D[m & mitte & (S < s0 + 1.6)]) - np.median(D[m & rand & (S < s0 + 1.6)])) if (m & mitte & (S < s0 + 1.6)).any() and (m & rand & (S < s0 + 1.6)).any() else 0.0
            if tief > (grenz.max() - s0) * 1.35 + .6: hf = max(.9, (grenz.max() - s0) * (ta - tb) * 1.1)
            aus.append(dict(art=GAUBE, um=um, s0=s0, breite=breite, hf=hf, giebel=giebel, u=u.tolist(), berg=berg.tolist(), ta=float(ta), dach=k, zahl=zahl, n=N.tolist(), p=r.mean(0).tolist()))
        else:
            if zahl < 2 and hm < .5: aus.append(dict(art=KUPPEL, x=cx, y=cy, unten=float(ebene(cx, cy)), oben=float(ebene(cx, cy)) + .35, b=1.2, t=1.2, w=0.0, dach=k)); continue
            pts = np.c_[X[m], Y[m]].astype(np.float32); q = np.concatenate([pts + (dx, dy) for dx in (-.45, .45) for dy in (-.45, .45)]).astype(np.float32); kante = r[np.argmax(np.hypot(*(np.roll(r, -1, 0) - r)[:, :2].T))]; e = (np.roll(r, -1, 0) - r)[np.argmax(np.hypot(*(np.roll(r, -1, 0) - r)[:, :2].T)), :2]; e = e / np.hypot(*e); o = np.array([-e[1], e[0]]); a, b_ = q @ e, q @ o; fuell = zahl / max(1, np.ptp(a) * np.ptp(b_))
            if fuell < .6 or zahl > 2 and R[m].std() > .3 * hm: continue
            mx, my = e * (a.min() + a.max()) / 2 + o * (b_.min() + b_.max()) / 2; hh = float(np.median(R[m]))
            aus.append(dict(art=KASTEN if hh > .5 else KUPPEL, x=float(mx), y=float(my), unten=float(ebene(mx, my)), oben=float(ebene(mx, my)) + float(np.clip(np.percentile(R[m], 75), .3, 4)), b=float(np.ptp(a)), t=float(np.ptp(b_)), w=float(np.arctan2(e[1], e[0])), dach=k))
    # Kleine Erhebungen weit unten auf dem Dach oder in einer Reihe sind kleine Gauben, keine Schornsteine
    for a in [q for q in aus if q["art"] == KAMIN and q["al"] > 28]:
        reihe = [q for q in aus if q is not a and q["dach"] == a["dach"] and (q["art"] == KAMIN and abs(q["s"] - a["s"]) < .8 or q["art"] == GAUBE and -.4 < a["s"] - q["s0"] < 1.4) and abs(q["um"] - a["um"]) > 1.7]
        if a["rel"] < .42 and a["v"] > .9 or a["rel"] < .7 and len(reihe) > 1: a["klein"] = True
    for a in aus:
        if a.pop("klein", False): hf = float(np.clip(a["hm"] + .45 * a["ta"], 1.0, 1.7)); a.update(art=GAUBE, s0=a["s"] - .75, breite=float(np.clip(a["v"] / (hf * hf / a["ta"] / 2), 1.0, 1.7)), hf=hf, giebel=.3, zahl=2)
    # Gauben einer Dachseite angleichen: gleiche Höhe, Tiefe und Breite, wenn sie sich ähnlich sind
    for k in {a["dach"] for a in aus if a["art"] == GAUBE}:
        g = [a for a in aus if a["art"] == GAUBE and a["dach"] == k]
        for a in g:
            q = [b for b in g if abs(b["s0"] - a["s0"]) < .9 and abs(b["breite"] - a["breite"]) < 1.0]
            if len(q) > 1: a["neu"] = [float(np.median([b[f] for b in q])) for f in ("s0", "hf", "breite", "giebel")]
        for a in g:
            if "neu" in a: a["s0"], a["hf"], a["breite"], a["giebel"] = a.pop("neu")
    return nr, aus


def lade():
    global HA, DOM, KRONE
    global GZ
    HA = pickle.load(open(ZWISCHEN / "haeuser.pkl", "rb")); DOM = np.load(ZWISCHEN / "dom1.npy", mmap_mode="r"); KRONE = np.load(ZWISCHEN / "kronen.npy", mmap_mode="r"); GZ = np.zeros(DOM.shape, np.float32)       # GZ: höchste Dachfläche des Modells je Quadratmeter
    for h in HA:
        for art, r, _ in h["flaechen"]:
            if art != "dach": continue
            N = newell(r)
            if abs(N[2]) < .3: continue
            q = np.c_[r[:, 0] - LINKS + RAND, OBEN + RAND - r[:, 1]]; a, b = np.floor(q.min(0)).astype(int), np.ceil(q.max(0)).astype(int) + 1
            if a.min() < 0 or b[0] >= GZ.shape[1] or b[1] >= GZ.shape[0]: continue
            m = np.zeros((b[1] - a[1], b[0] - a[0]), np.uint8); cv2.fillPoly(m, [np.round((q - a - .5) * 16).astype(np.int32)], 1, shift=4); i, j = np.nonzero(m); z = r[:, 2].mean() - (N[0] * (j + a[0] + .5 + LINKS - RAND - r[:, 0].mean()) + N[1] * (OBEN + RAND - i - a[1] - .5 - r[:, 1].mean())) / N[2]; t = GZ[a[1]:b[1], a[0]:b[0]]; t[i, j] = np.maximum(t[i, j], np.minimum(z, r[:, 2].max()))


if __name__ == "__main__":
    t0 = time.time(); lade()
    with get_context("fork").Pool(4) as p: E = dict(q for q in p.imap(haus, range(len(HA)), 64) if q[1])
    pickle.dump(E, open(ZWISCHEN / "dachaufbau.pkl", "wb")); a = [q for l in E.values() for q in l]; z = np.bincount([q["art"] for q in a], minlength=4); print(len(E), "Häuser:", dict(zip(("Gauben", "Schornsteine", "Kästen", "Kuppeln"), z.tolist())), "%.0f s" % (time.time() - t0))
    g = [q for q in a if q["art"] == GAUBE]; print("Breite", np.percentile([q["breite"] for q in g], [10, 50, 90]).round(2), "Höhe", np.percentile([q["hf"] for q in g], [10, 50, 90]).round(2), "Giebel", np.percentile([q["giebel"] for q in g], [10, 50, 90]).round(2))
