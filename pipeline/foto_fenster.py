"""Liest aus den Erkennungs-Karten (foto_wand.py) die Fenster, Türen, Schaufenster und Balkone jeder Wand als saubere Rechtecke, dazu die Farben.

Fenster stehen an echten Häusern in Reihen und Spalten. Das wird genutzt, um kleine Messfehler zu glätten und Verdecktes (Baum, Auto) zu ergänzen.
Ergebnis: zwischen/fenster.pkl { Wandnummer: dict(el=[(x0, x1, y0, y1, art, rollo, sicher)], farben …) }, alle Maße in Metern ab linker unterer Wandecke"""
import json, os, pickle, sys, time, zlib
from collections import defaultdict
from multiprocessing import get_context
import cv2, numpy as np
from gebiet import *

Z = 16; SEITE, OBEN_, UNTEN_ = .6, .8, .6                            # Raster: 16 Zellen je Meter; Rand der geraden Bilder
FENSTER, TUER, LADEN, TOR, BALKON = range(5)


def lies(e):
    """Bild und Erkennungs-Karten eines Wandfotos, umgerechnet auf das gemeinsame Raster"""
    w, pid, pm, h, b, ort, lj, lz, kh, kb = e; f = FA[w]
    with open(ZWISCHEN / "fassade_netz.bin", "rb") as d: d.seek(ort); jpg = d.read(lj); k = np.frombuffer(zlib.decompress(d.read(lz)), np.uint8).reshape(8, kh, kb).astype(np.float32) / 255
    bild = cv2.imdecode(np.frombuffer(jpg, np.uint8), 1); gb, gh = int(round((f["b"] + 2 * SEITE) * Z)), int(round((f["h"] + OBEN_ + UNTEN_) * Z)); s = pm / 4 / Z
    M = np.float32([[s, 0, .5 * s - .5], [0, s, .5 * s - .5]]); k = np.stack([cv2.warpAffine(q, M, (gb, gh), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE) for q in k])
    s = pm / Z; klein = cv2.warpAffine(cv2.GaussianBlur(bild, (0, 0), max(.4, .42 * s)), np.float32([[s, 0, .5 * s - .5], [0, s, .5 * s - .5]]), (gb, gh), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    return bild, k, klein


def wandmaske(f, form):
    """Wo ist überhaupt Wand (Giebel!)? 1 innerhalb des Umrisses"""
    gh, gb = form; u = (np.arange(gb) + .5) / Z - SEITE; v = f["h"] + OBEN_ - (np.arange(gh) + .5) / Z
    o = np.where(u < f["f"], f["l"] + (f["h"] - f["l"]) * np.clip(u / max(f["f"], .01), 0, 1), f["h"] + (f["r"] - f["h"]) * np.clip((u - f["f"]) / max(f["b"] - f["f"], .01), 0, 1))
    return (v[:, None] < o[None] - .02) & (v[:, None] > 0) & (u[None] > 0) & (u[None] < f["b"]), o


def sichtbar(k, c):
    """Anteil 0…1, mit dem man an jeder Stelle wirklich die Wand sieht (kein Laub, Auto, Himmel)"""
    x = c.astype(np.float32); b, g, r = x[..., 0], x[..., 1], x[..., 2]; s = b + g + r + 12; gruen = ((2 * g - r - b) / s > .035) & (g > b * 1.06); gruen = cv2.blur(gruen.astype(np.float32), (9, 9))
    h = x.mean(2); m = cv2.GaussianBlur(h, (0, 0), 3.2); st = np.sqrt(np.maximum(cv2.GaussianBlur(h * h, (0, 0), 3.2) - m * m, 0)) / (m + 14); dinge = k[:6].sum(0); unruhig = cv2.blur(((st > .2) & (dinge < .3)).astype(np.float32), (13, 13))
    v = np.clip(1.25 - np.maximum(np.clip(gruen * 2.2 - .35, 0, 1), np.clip(unruhig * 2.4 - .6, 0, 1)) * 1.25, 0, 1) * np.clip(1.6 - 1.6 * k[7], 0, 1); return v


def verschiebung(A, B):
    """Um wie viele Zellen muss Karte B geschoben werden, damit sie auf A passt?"""
    r, s = int(.75 * Z), int(.55 * Z); P = cv2.copyMakeBorder(A, s, s, r, r, cv2.BORDER_CONSTANT); m = cv2.matchTemplate(P, B, cv2.TM_CCOEFF_NORMED); i, j = np.unravel_index(m.argmax(), m.shape); return j - r, i - s, float(m[i, j])


def rechtecke(P, maske, schwelle=.45):
    """Zusammenhängende Flächen zu Rechtecken machen; nebeneinander verwachsene Fenster trennen"""
    m = ((P > schwelle) & maske).astype(np.uint8); m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)); n, l, st, _ = cv2.connectedComponentsWithStats(m, connectivity=4); aus = []
    for i in range(1, n):
        x, y, b, h, a = st[i]
        if a < .16 * Z * Z or b < .28 * Z or h < .28 * Z: continue
        t = l[y:y + h, x:x + b] == i; sp = t.sum(0).astype(float); teile = [(0, b)]
        if b > .9 * Z:                               # Täler in der Spaltensumme: dort endet ein Fenster und das nächste beginnt
            g = cv2.GaussianBlur(sp[None].astype(np.float32), (0, 0), 1.2)[0]; voll = np.percentile(g, 85); tal = g < voll * .5
            if tal.any():
                rand = np.flatnonzero(np.diff(np.r_[0, (~tal).astype(int), 0])); teile = [(p, q) for p, q in zip(rand[::2], rand[1::2]) if q - p > .28 * Z]
        for p, q in teile:
            z = t[:, p:q].sum(1).astype(float); v = np.flatnonzero(z > .45 * np.percentile(z, 85))
            if len(v) < .28 * Z: continue
            o, u = v[0], v[-1] + 1; s = t[o:u, p:q].sum(0); w = np.flatnonzero(s > .45 * np.percentile(s, 85)); q, p = p + w[-1] + 1, p + w[0]; fl = t[o:u, p:q].mean()
            if fl > .55 and q - p > .28 * Z: aus.append([x + p, x + q, y + o, y + u, fl])
    return aus


def gruppen(werte, gewicht, weit):
    """Ordnet Zahlen, die nahe beieinander liegen, zu Gruppen. Zurück: Gruppennummer je Wert"""
    o = np.argsort(werte); nr = np.zeros(len(werte), int); g = 0
    for a, b in zip(o[:-1], o[1:]):
        if werte[b] - werte[a] > weit: g += 1
        nr[b] = g
    return nr


def median_farbe(x): return np.median(x, 0) if len(x) > 11 else None


def farben(bild, f, el, S, K, pm, versatz):
    """Farben von Wand oben/unten, Sockel, Fensterrahmen, Einfassung, Fensterläden und Tür, wie sie im Foto erscheinen (BGR 0–255)"""
    h, b = bild.shape[:2]; du, dv = versatz; aus = {}; Y, X = np.mgrid[0:h:2, 0:b:2]; u = X / pm - SEITE + du; v = f["h"] + OBEN_ - Y / pm - dv; p = bild[0:h:2, 0:b:2].astype(np.float32); hoch, breit = S.shape
    i = np.clip(((f["h"] + OBEN_ - v) * Z).astype(int), 0, hoch - 1); j = np.clip(((u + SEITE) * Z).astype(int), 0, breit - 1); s = S[i, j]; wand = (s > .75) & (K[6][i, j] > .72) & (u > .2) & (u < f["b"] - .2)
    frei = np.ones(u.shape, bool)
    for x0, x1, y0, y1, *_ in el: frei &= ~((u > x0 - .3) & (u < x1 + .3) & (v > y0 - .35) & (v < y1 + .3))
    o = np.interp(u[0], [0, f["f"], f["b"]], [f["l"], f["h"], f["r"]]); unter = v < o[None] - .5
    aus["oben"] = median_farbe(p[wand & frei & unter & (v > 3.3)]); aus["unten"] = median_farbe(p[wand & frei & unter & (v > .9) & (v < 2.8)]); aus["sockel"] = median_farbe(p[(s > .6) & (K[6][i, j] > .5) & frei & (v > .06) & (v < .38)])
    aus["profil"] = profil(p, v, wand & unter, frei); ring, rahmen, laeden, tuer = [], [], [], []
    for x0, x1, y0, y1, art, rollo, sicher, lad in el:
        if not sicher or art not in (FENSTER, TUER): continue
        drin = (u > x0) & (u < x1) & (v > y0) & (v < y1)
        if art == TUER: tuer.append(median_farbe(p[(u > x0 + .15) & (u < x1 - .15) & (v > y0 + .1) & (v < y0 + 1.0)])); continue
        r = median_farbe(p[(u > x0 - .17) & (u < x1 + .17) & (v < y1 + .17) & (v > y0 + .1) & ~((u > x0 - .06) & (u < x1 + .06) & (v < y1 + .06))]); ring.append(r); q = p[drin & ((u < x0 + .1) | (u > x1 - .1) | (v > y1 - .1) | (v < y0 + .1))]
        if len(q) > 11: rahmen.append(q[np.argsort(q.sum(1))[int(len(q) * .7)]])
        if lad: t = min(.7, (x1 - x0) * .55); laeden.append(median_farbe(p[(v > y0 + .1) & (v < y1 - .1) & ((u > x0 - t) & (u < x0 - .12) | (u > x1 + .12) & (u < x1 + t))]))
    for n, l in (("ring", ring), ("rahmen", rahmen), ("laeden", laeden), ("tuer", tuer)):
        l = [q for q in l if q is not None]; aus[n] = np.median(l, 0) if l else None
    pr = aus.pop("profil"); return {k: None if v is None else [round(float(q), 1) for q in v] for k, v in aus.items()} | dict(profil=pr)


def profil(p, v, wand, frei):
    """Farbe der freien Wand je 10 cm Höhe: daraus lassen sich Sockel und ein andersfarbiges Erdgeschoss ablesen. Zurück: Liste (Höhe in dm, B, G, R)"""
    m = wand & frei & (v < 6.5); z = (v[m] * 10).astype(int); q = p[m]; aus = []
    for i in range(int(z.max()) + 1 if len(z) else 0):
        t = q[z == i]
        if len(t) > 14: aus.append((i, *np.median(t, 0).round(1).tolist()))
    return aus


def teilung(bild, f, el, pm, S):
    """Wie sind die Fenster unterteilt? Gleich große Fenster einer Wand werden übereinandergelegt, dann treten die Rahmen klar hervor.
    Zurück je Größe: [Breite, Höhe, Anzahl, Mittelpfosten, Drittelpfosten, Querholz oben, dessen Lage von oben, Rahmenhelligkeit gegen Glas]"""
    g = [q for q in el if q[4] == FENSTER and q[6] and q[5] < .25 and q[1] - q[0] > .5 and q[3] - q[2] > .6]; aus = []
    if not g or pm < 14: return aus
    a = np.array([[q[1] - q[0], q[3] - q[2]] for q in g]); nr = gruppen(a[:, 0], None, .16) * 100 + gruppen(a[:, 1], None, .25); grau = bild.astype(np.float32).mean(2)
    for n in np.unique(nr):
        L = []
        for q in (g[i] for i in np.flatnonzero(nr == n)):
            i0, i1, j0, j1 = [int(round(t * Z)) for t in (f["h"] + OBEN_ - q[3], f["h"] + OBEN_ - q[2], q[0] + SEITE, q[1] + SEITE)]
            if S[max(i0, 0):i1, max(j0, 0):j1].mean() < .6: continue
            sx, sy = (q[1] - q[0]) * pm / 48, (q[3] - q[2]) * pm / 64; c = cv2.warpAffine(grau, np.float32([[sx, 0, (q[0] + SEITE) * pm + .5 * sx - .5], [0, sy, (f["h"] + OBEN_ - q[3]) * pm + .5 * sy - .5]]), (48, 64), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP); lo, hi = np.percentile(c, [20, 92])
            if hi - lo > 12: L.append((c - lo) / (hi - lo))
        if not L: continue
        M = np.mean(L[:24], 0); P = np.median(M[14:58], 0); Q = np.median(np.c_[M[:, 6:20], M[:, 28:42]], 1); m = lambda A, x, y: float(A[x:y].mean()); hoch = lambda c: m(P, c - 1, c + 2) - max(m(P, c - 8, c - 4), m(P, c + 5, c + 9)); q = [(float(Q[i - 1:i + 2].mean() - max(Q[i - 7:i - 3].mean(), Q[i + 4:i + 8].mean())), i / 64) for i in range(12, 34)]
        aus.append([round(float(v), 3) for v in (*a[nr == n].mean(0), len(L), max(hoch(c) for c in (23, 24, 25)), min(max(hoch(c) for c in (15, 16, 17)), max(hoch(c) for c in (31, 32, 33))), *max(q), (P[1:4].mean() + P[44:47].mean()) / 2 - np.median(P[8:40]))])
    return aus


def wand(w):
    f = FA[w]; P = []
    for e, g in EIN[w]:
        bild, k, c = lies(e); P.append([g, bild, k, sichtbar(k, c), e])
    maske, ober = wandmaske(f, P[0][3].shape)
    if maske.sum() < 200: return w, None
    for q in P: q.append(q[0] * max(float(q[3][maske].mean()), .02))
    P.sort(key=lambda q: -q[5]); dinge = lambda k: np.minimum(k[0] + k[1] + .85 * k[2] + k[4], 1); A = dinge(P[0][2]); K = P[0][2] * (P[0][3] * P[0][0])[None]; G = P[0][3] * P[0][0]; S = P[0][3].copy()
    for g, bild, k, v, e, _ in P[1:]:
        du, dv, c = verschiebung(A * P[0][3], dinge(k) * v)
        if c < .35: continue
        M = np.float32([[1, 0, du], [0, 1, dv]]); form = v.shape[::-1]; k = np.stack([cv2.warpAffine(q, M, form, borderMode=cv2.BORDER_CONSTANT) for q in k]); v = cv2.warpAffine(v, M, form, borderMode=cv2.BORDER_CONSTANT); K += k * (v * g)[None]; G += v * g; S = np.maximum(S, v)
    K /= np.maximum(G, 1e-4)[None]; D = dinge(K); H = f["h"]; sicht = float(S[maske].mean()); X = lambda i: i / Z - SEITE; Y = lambda i: H + OBEN_ - i / Z; el = []; weit = cv2.dilate(maske.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    for x0, x1, o, u, fl in rechtecke(D * (S > .2), weit):
        m = K[:, o:u, x0:x1].mean((1, 2)); el.append(dict(x0=X(x0), x1=X(x1), y0=Y(u), y1=Y(o), p=m, spalte=K[1, o:u, x0:x1].mean(1), fe=K[0, o:u, x0:x1].mean(1), sicher=1, lad=0))
    # schmale Rollladen-Flächen links und rechts eines Fensters sind Klappläden
    fen = [q for q in el if q["p"][0] >= q["p"][1]]; weg = set()
    for i, q in enumerate(el):
        if q["p"][1] > q["p"][0] and q["x1"] - q["x0"] < .85:
            for r in fen:
                if min(q["y1"], r["y1"]) - max(q["y0"], r["y0"]) > .6 * (r["y1"] - r["y0"]) and (0 <= r["x0"] - q["x1"] + .12 < .45 or 0 <= q["x0"] - r["x1"] + .12 < .45): r["lad"] += 1; weg.add(i); break
    el = [q for i, q in enumerate(el) if i not in weg]; aus = []
    for q in el:
        b, h = q["x1"] - q["x0"], q["y1"] - q["y0"]; p = q["p"]
        if b > 9 or h > 7 or b * h < .16: continue
        if q["y0"] < 1.3 and h > 1.75 and b < 2.6 and (p[2] > .22 or q["y0"] < .8 and p[4] < .35): art = TUER
        elif q["y0"] < 1.6 and q["y1"] < 5 and (p[4] > .3 or b > 1.9 and h > 1.7 and q["y0"] < .9): art = LADEN
        else: art = FENSTER
        if art == TUER and b > 2.15: art = TOR if p[0] + p[4] < .35 else LADEN
        if art == TUER: q["glas"] = float(p[0] + p[4]) / float(p[0] + p[2] + p[4] + .01)
        z = q["spalte"] > q["fe"]; rollo = 0.0
        if art == FENSTER and z.any(): n = len(z); rollo = 1.0 if z.mean() > .8 else float(np.argmin(np.r_[z[:n], False]) / n) if z[:max(1, n // 6)].all() else 0.0
        aus.append([q["x0"], q["x1"], q["y0"], q["y1"], art, round(q.get("glas", rollo), 2), 1, int(q["lad"] > 0)])
    bal = [[X(x0), X(x1), Y(u), Y(o), BALKON, 0, 1, 0] for x0, x1, o, u, fl in rechtecke(K[3] * (S > .2), weit, .5) if x1 - x0 > 1.1 * Z and .35 * Z < u - o < 2.6 * Z and Y(u) > 1.6]
    e = P[0][4]; aus = ordne(aus, f, S, D, ober) if len(aus) else aus; far = farben(P[0][1], f, aus + bal, P[0][3], P[0][2], e[2], (0, 0))
    return w, dict(el=[[round(float(v), 3) for v in q] for q in aus + bal], sicht=round(sicht, 3), foto=e[1], g=P[0][0], n=len(P), teilung=teilung(P[0][1], f, aus, e[2], P[0][3]), **far)


def ordne(el, f, S, D, ober):
    """Reihen und Spalten bilden, Maße angleichen, Verdecktes ergänzen"""
    a = np.array(el, float); art = a[:, 4].astype(int); H, B = f["h"], f["b"]; fe = np.flatnonzero(art == FENSTER)
    if len(fe) >= 2:
        w = a[fe]; mitte = (w[:, 2] + w[:, 3]) / 2; r = gruppen(mitte, None, .42)
        for g in range(r.max() + 1):                 # Reihe: gleiche Unter- und Oberkante
            i = np.flatnonzero(r == g)
            for s in (2, 3):
                m = np.median(w[i, s]); nah = np.abs(w[i, s] - m) < .24; w[i[nah], s] = m
        breit = w[:, 1] - w[:, 0]; c = (w[:, 0] + w[:, 1]) / 2; b = gruppen(breit, None, .13)
        for g in range(b.max() + 1): i = b == g; breit[i] = np.median(breit[i])
        s = gruppen(c, None, .28)
        for g in range(s.max() + 1):
            i = np.flatnonzero(s == g); m = np.median(c[i]); nah = np.abs(c[i] - m) < .26; c[i[nah]] = m
        w[:, 0], w[:, 1] = c - breit / 2, c + breit / 2; a[fe] = w
        # verdeckte Fenster ergänzen: Spalte und Reihe sind aus dem Sichtbaren bekannt
        typisch = lambda q: float(np.median(q)); neu = []; reihen = [np.flatnonzero(r == g) for g in range(r.max() + 1)]; spalten = [np.flatnonzero(s == g) for g in range(s.max() + 1)]; R = [(typisch(w[i, 2]), typisch(w[i, 3]), len(i)) for i in reihen]; C = [(typisch(c[i]), typisch(breit[i]), len(i)) for i in spalten]
        if len(R) > 1: d = np.diff(sorted(q[1] for q in R)); d = d[(d > 2.3) & (d < 4.6)]; stock = typisch(d) if len(d) else 2.85
        else: stock = 3.2 if f["typ"] == 7 else 2.85
        voll = [q for q in R if q[2] >= 2 and q[1] - q[0] > .8]
        for y0, y1, n in list(voll):                 # ganze Reihen, die hinter Hecken oder Autos verschwinden
            for z in range(1, 12):
                u = y0 - z * stock
                if u < .55 or any(abs(u + (y1 - y0) / 2 - (q[0] + q[1]) / 2) < 1.4 for q in R): break
                R.append((u, u + y1 - y0, 0))
        def sieht(x0, x1, y0, y1):
            i0, i1, j0, j1 = [int(round(q * Z)) for q in (H + OBEN_ - y1, H + OBEN_ - y0, x0 + SEITE, x1 + SEITE)]; return float(S[max(i0, 0):i1, max(j0, 0):j1].mean()), float(D[max(i0, 0):i1, max(j0, 0):j1].mean())
        d = np.diff(sorted(q[0] for q in C)); d = d[d > 1.2]; takt = typisch(d) if len(d) else None
        if takt and len(C) >= 2:
            q = sorted(C)
            for (c0, b0, _), (c1, b1, _) in list(zip(q[:-1], q[1:])):        # Lücke zwischen Spalten, durch die man nichts sieht
                n = int(round((c1 - c0) / takt)) - 1
                if n > 0 and (c1 - c0) / takt > 1.6:
                    for i in range(n): C.append((c0 + (c1 - c0) * (i + 1) / (n + 1), min(b0, b1), 0))
            for start, ri in ((q[0], -1), (q[-1], 1)):
                for i in range(1, 30):
                    x = start[0] + ri * takt * i
                    if x - start[1] / 2 < .5 or x + start[1] / 2 > B - .5: break
                    C.append((x, start[1], 0))
        alle = a.tolist()
        for y0, y1, n in R:
            if n == 1 or y1 - y0 < .7: continue
            for x, b, m in C:
                x0, x1 = x - b / 2, x + b / 2; oben = min(np.interp((x0 + SEITE) * Z, np.arange(len(ober)), ober), np.interp((x1 + SEITE) * Z, np.arange(len(ober)), ober))
                if x0 < .25 or x1 > B - .25 or y1 > oben - .15 or any(x0 < q[1] + .15 and x1 > q[0] - .15 and y0 < q[3] + .1 and y1 > q[2] - .1 for q in alle): continue
                s, dd = sieht(x0, x1, y0, y1)
                if s < .45 or dd > .28 and m + n > 1: q = [x0, x1, y0, y1, FENSTER, 0, 0, 0]; alle.append(q); neu.append(q)
        a = np.array(alle, float)
    # alles muss in der Wand liegen
    a[:, 0] = np.maximum(a[:, 0], .08); a[:, 1] = np.minimum(a[:, 1], B - .08); a[:, 2] = np.maximum(a[:, 2], 0); a[:, 3] = np.minimum(a[:, 3], H - .05); a = a[(a[:, 1] - a[:, 0] > .28) & (a[:, 3] - a[:, 2] > .28)]
    boden_ = np.isin(a[:, 4], (TUER, LADEN, TOR)); a[boden_ & (a[:, 2] < .35), 2] = 0; return a.tolist()


def vorbereiten(anzahl=0):
    global FA, EIN
    FA = json.load(open(ZWISCHEN / "fassaden.json")); wahl = json.load(open(ZWISCHEN / "foto_wahl2.json")); g = {(int(w), wahl["fotos"][j]): q for w, l in wahl["waende"].items() for j, q in l}; EIN = defaultdict(list)
    if (ZWISCHEN / "wandstoff.pkl").exists():       # Fotos, auf denen gar keine Hauswand zu sehen ist, zählen kaum
        for w, l in pickle.load(open(ZWISCHEN / "wandstoff.pkl", "rb")).items():
            for _, pid, r in l: g[w, pid] = g.get((w, pid), .1) * (.12 + r["sicht"]["wand"])
    for e in json.load(open(ZWISCHEN / "fassade_netz.json")): EIN[e[0]].append((e, g.get((e[0], e[1]), .1)))
    return sorted(EIN)


if __name__ == "__main__":
    t0 = time.time(); L = vorbereiten()
    with get_context("fork").Pool(4) as p: E = dict(p.imap_unordered(wand, L, 16))
    E = {k: v for k, v in E.items() if v}; n = np.array([len(v["el"]) for v in E.values()]); s = np.array([v["sicht"] for v in E.values()])
    print(len(E), "Wände,", int(n.sum()), "Teile, ohne Fenster", int((n == 0).sum()), "schlecht sichtbar", int((s < .35).sum()), "%.0f s" % (time.time() - t0)); pickle.dump(E, open(ZWISCHEN / "fenster.pkl", "wb"))
