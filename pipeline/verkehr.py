"""Baut aus OpenStreetMap das Verkehrsnetz: Fahrbahnen mit Spuren und Tempolimits, Vorfahrt, Ampeln, Fußwege, Übergänge,
Haltestellen und die echten festen Blitzer. Navi, Verkehr, Fußgänger und Stadtplan benutzen alle diese eine Datei.

Ergebnis: web/daten/verkehr.bin"""
import math, pickle
from collections import Counter, defaultdict
import numpy as np
import shapely
from shapely.ops import substring
from gebiet import *
from netz import wegschieben, platz, torwege, waende, bruecken
from osm import FAHRBAR, alles, fahrbar
from packen import schreibe
from wege import dlm, linien

NEBEN = {"parking_aisle", "driveway", "emergency_access"}                      # Zufahrten: nicht im Netz
BREITE = {7: 8.0, 6: 7.5, 5: 7.0, 4: 6.5, 3: 5.8, 2: 5.6, 1: 5.0, 0: 3.6}
TEMPO = {7: 100, 6: 50, 5: 50, 4: 50, 3: 50, 2: 50, 1: 7, 0: 10}
# Eigenschaften einer Fahrbahn
BRUECKE, TUNNEL, KREISEL, GESPERRT, ENG, BUS, KRAFTFAHR = 1, 2, 4, 8, 16, 32, 64
# Vorfahrt am Ende einer Fahrbahn
VORFAHRT, RECHTS_VOR_LINKS, ACHTEN, HALT = 0, 1, 2, 3
rahmen = shapely.box(LINKS + 14, UNTEN + 14, RECHTS - 14, OBEN - 14)
laenge = lambda p: np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]


def zahl(t, k, sonst=0):
    try:
        return int(float(t.get(k, sonst)))
    except ValueError:
        return sonst


def tempo(t, rang):
    m = t.get("maxspeed", "")
    if m == "none":
        return 130
    if m == "walk":
        return 7
    if m.isdigit():
        return int(m)
    return 30 if "30" in t.get("zone:maxspeed", t.get("zone:traffic", "")) else TEMPO[rang]


def eigenschaften(w):
    """Alles, was zwei Wege gleich haben müssen, damit sie zu einem Stück verschmelzen"""
    t = w["tags"]
    rang = FAHRBAR[t["highway"]]
    kreisel = t.get("junction") in ("roundabout", "circular")
    ein = t.get("oneway") in ("yes", "-1", "1") or kreisel or t["highway"] in ("motorway", "motorway_link")
    n = zahl(t, "lanes", 1 if ein else 2)
    vor, rueck = (max(1, n), 0) if ein else (zahl(t, "lanes:forward", 0), zahl(t, "lanes:backward", 0))
    if not ein and not (vor and rueck):
        vor = vor or max(1, n - rueck if rueck else (n + 1) // 2)
        rueck = rueck or max(1, n - vor)
    zu = t.get("motor_vehicle", t.get("access", "yes")) in ("no", "private", "private;delivery", "agricultural", "delivery") or t.get("vehicle") == "no"
    m = (BRUECKE if t.get("bridge") not in (None, "no") else 0) | (TUNNEL if t.get("tunnel") not in (None, "no") else 0) | (KREISEL if kreisel else 0) | (GESPERRT if zu else 0)
    m |= (BUS if t.get("bus") in ("yes", "designated") and zu or t["highway"] == "busway" else 0) | (KRAFTFAHR if t.get("motorroad") == "yes" or rang == 7 else 0)
    try:
        b = float(t.get("width", "0").split()[0].replace(",", "."))
    except ValueError:
        b = 0
    neben = t.get("sidewalk:both") or t.get("sidewalk") or ""
    li, re = (s in (neben, t.get(f"sidewalk:{n}")) or t.get(f"sidewalk:{n}") == "yes" or neben in ("both", "yes") for s, n in (("left", "left"), ("right", "right")))
    name = t.get("name") or (t.get("ref") if rang >= 4 else None) or ""
    return dict(rang=rang, vor=vor, rueck=rueck, tempo=tempo(t, rang), merkmal=m, b=b if b > 2.4 else 0, name=name, geh=(1 if li else 0) | (2 if re else 0), ein=ein, um=t.get("oneway") == "-1")


def kanten_bauen():
    """Zerlegt alle Straßen an Kreuzungen und verschmilzt gleichartige Stücke. Zurück: Liste mit ids, xy und Eigenschaften"""
    wege = []
    for w in fahrbar():
        t = w["tags"]
        if t.get("service") in NEBEN or t.get("access") == "no" or t.get("indoor") == "yes" or t.get("amenity") == "parking":
            continue
        e = eigenschaften(w)
        ids, xy = list(w["nodes"]), w["xy"]
        if e["um"]:
            ids, xy = ids[::-1], xy[::-1]
        drin = shapely.contains_xy(rahmen, xy)
        i = 0
        while i < len(ids):                                       # am Kartenrand abschneiden
            if not drin[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(ids) and drin[j + 1]:
                j += 1
            if j > i:
                wege.append(dict(e, ids=ids[i:j + 1], xy=xy[i:j + 1]))
            i = j + 1
    n = Counter()
    for w in wege:
        for i, k in enumerate(w["ids"]):
            n[k] += 1 if i in (0, len(w["ids"]) - 1) else 2
    teile = []
    for w in wege:
        a = 0
        for i in range(1, len(w["ids"])):
            if i == len(w["ids"]) - 1 or n[w["ids"][i]] != 2:
                teile.append(dict(w, ids=w["ids"][a:i + 1], xy=w["xy"][a:i + 1], dreh=set()))
                a = i
    # Verschmelzen: an Punkten, wo genau zwei gleichartige Stücke zusammenstoßen
    an = defaultdict(list)
    for t in teile:
        an[t["ids"][0]].append(t); an[t["ids"][-1]].append(t)
    gleich = lambda a, b: all(a[k] == b[k] for k in ("rang", "tempo", "merkmal", "name", "ein", "b"))
    for k, l in list(an.items()):
        if n[k] != 2 or len(l) != 2 or l[0] is l[1]:
            continue
        a, b = l
        if not gleich(a, b):
            continue
        if a["ids"][-1] != k:
            a, b = b, a
        if a["ids"][-1] != k or b["ids"][0] != k:                 # laufen gegeneinander: ein Stück umdrehen, wenn es keine Einbahnstraße ist
            if a["ein"]:
                continue
            if a["ids"][-1] != k:
                a, b = b, a
            if a["ids"][-1] != k:
                drehe(a)
            if b["ids"][0] != k:
                drehe(b)
        if (a["vor"], a["rueck"], a["geh"]) != (b["vor"], b["rueck"], b["geh"]):
            continue
        a["ids"], a["xy"], a["dreh"] = a["ids"] + b["ids"][1:], np.r_[a["xy"], b["xy"][1:]], a["dreh"] | b["dreh"]
        b["tot"] = True
        l2 = an[b["ids"][-1]]
        l2[[x is b for x in l2].index(True)] = a
        an[k] = []
    return [t for t in teile if not t.get("tot") and laenge(t["xy"])[-1] > .5]


def drehe(t):
    """Zeichenrichtung umkehren und merken, welche Punkte jetzt andersherum liegen"""
    t["dreh"] = set(t["ids"]) - t["dreh"]
    t["ids"], t["xy"], t["vor"], t["rueck"], t["geh"] = t["ids"][::-1], t["xy"][::-1], t["rueck"], t["vor"], (t["geh"] & 1) << 1 | t["geh"] >> 1


def breiten(kanten):
    """Fahrbahnbreite: Angabe aus OSM, sonst von der gleich laufenden amtlichen Straße, sonst üblicher Wert"""
    a, achsen = dlm("dlm_42003_ax_strassnachse")
    strecken, werte = [], []
    for i, g in enumerate(achsen):
        try:
            b = float(a["brf_breite"][i])
        except (TypeError, ValueError):
            continue
        for l in linien(g):
            for p, q in zip(l[:-1], l[1:]):
                strecken.append((p, q)); werte.append(b)
    strecken, werte = np.array(strecken), np.array(werte)
    ri = strecken[:, 1] - strecken[:, 0]
    ri /= np.maximum(np.hypot(*ri.T), 1e-6)[:, None]
    baum = shapely.STRtree(shapely.linestrings(strecken))
    for k in kanten:
        spuren = k["vor"] + k["rueck"]
        if k["b"] and k["b"] / spuren > 2.2:
            continue
        l = laenge(k["xy"])
        s = np.linspace(0, l[-1], 7)[1:-1]
        p = np.c_[np.interp(s, l, k["xy"][:, 0]), np.interp(s, l, k["xy"][:, 1])]
        r = np.c_[np.gradient(p[:, 0]), np.gradient(p[:, 1])]
        r /= np.maximum(np.hypot(*r.T), 1e-6)[:, None]
        i, j = baum.query(shapely.points(p), predicate="dwithin", distance=4)
        ok = np.abs((r[i] * ri[j]).sum(1)) > .93
        b = float(np.median(werte[j[ok]])) if ok.sum() >= 2 else 0
        if k["ein"] and spuren == 1 and b > 5.5:                  # Richtungsfahrbahn: die amtliche Breite gilt oft für beide zusammen
            b = 0
        min_b, max_b = spuren * 2.6, spuren * 3.75
        k["b"] = float(np.clip(b or (BREITE[k["rang"]] / 2 * max(2, spuren) if not k["ein"] else spuren * 3.3 + .6), min_b, max(max_b, 4.4)))


def vorfahrt(kanten, punkte, an, vz):
    """Regel am Ende jeder Fahrtrichtung: Schilder aus OSM, sonst nach Rang der Straße, sonst rechts vor links"""
    regel = np.zeros((len(kanten), 2), int)
    for k, l in an.items():
        if len(l) < 3 and not (len(l) == 2 and kanten[l[0][0]]["rang"] != kanten[l[1][0]]["rang"]):
            continue
        rang = [kanten[e]["rang"] for e, _ in l]
        kreisel = any(kanten[e]["merkmal"] & KREISEL for e, _ in l)
        schild = [vz.get((e, d)) for e, d in l]
        for (e, d), r, s in zip(l, rang, schild):                 # d = 1: Fahrtrichtung vorwärts endet hier
            if len(l) < 3:
                v = VORFAHRT
            elif s is not None:
                v = s
            elif kreisel:
                v = VORFAHRT if kanten[e]["merkmal"] & KREISEL else ACHTEN
            elif any(q is not None for q in schild) or (max(rang) >= 4 and r >= 4 and min(rang) < 4 and sum(q >= 4 for q in rang) >= 2):
                v = VORFAHRT if r == max(rang) or r >= 4 else ACHTEN
            elif r <= 1 < max(rang):
                v = ACHTEN
            elif r >= 2 and sum(q >= 2 for q in rang) <= 2:       # nur Zufahrten münden ein
                v = VORFAHRT
            elif max(rang) >= 4 and r < 4:
                v = ACHTEN
            else:
                v = RECHTS_VOR_LINKS
            regel[e, 0 if d else 1] = v
    return regel


def mittig(kanten):
    """Achse in die Mitte der wirklichen Fahrbahn rücken (gemessen in flaechen.py), damit Autos, Mittellinie und Bordsteine zusammenpassen"""
    if not (ZWISCHEN / "fahrbahnen.pkl").exists(): return
    P = {(a, b, n): p for a, b, n, p in pickle.load(open(ZWISCHEN / "fahrbahnen.pkl", "rb")) if p}; knoten = defaultdict(list); z = 0
    normale = lambda xy: (lambda r: np.c_[-r[:, 1], r[:, 0]] / np.maximum(np.hypot(*r.T), 1e-6)[:, None])(np.gradient(xy, axis=0))
    for k in kanten:
        p = P.get((k["ids"][0], k["ids"][-1], len(k["ids"]))); l = laenge(k["xy"]); n = normale(k["xy"]); c = np.zeros(len(l))
        if p is not None:
            f = p[0][0][-1] / max(l[-1], 1e-6); s = np.linspace(0, l[-1], max(5, int(l[-1] / 3) + 1)); L, R = np.interp(s * f, *p[0]), np.interp(s * f, *p[1]); m = (L - R) / 2; c = np.array([m[np.abs(s - q) < 12].mean() for q in l]); k["b"] = float(np.clip(np.median(L + R), 2.8, 25)); z += 1
        k["versatz"] = n * c[:, None]
        for e in (0, -1): knoten[k["ids"][e]].append((n[e], c[e], k["rang"] + 1 if p is not None else .2))
    weg = {}
    for i, l in knoten.items():                   # gemeinsame Verschiebung am Kreuzungspunkt: passt für alle Straßen dort möglichst gut
        A = np.eye(2) * .3; b = np.zeros(2)
        for n, c, w in l: A += w * np.outer(n, n); b += w * c * n
        weg[i] = np.linalg.solve(A, b)
    for k in kanten: k["versatz"][0], k["versatz"][-1] = weg[k["ids"][0]], weg[k["ids"][-1]]; k["xy"] = k["xy"] + k.pop("versatz")
    print("Achse gemessen bei %d von %d Fahrbahnen, Verschiebung im Mittel %.2f m" % (z, len(kanten), np.mean([np.hypot(*v) for v in weg.values()])))


def main():
    kanten = kanten_bauen()
    breiten(kanten)
    mittig(kanten)
    neu = wegschieben([(i, k["xy"], k["ids"]) for i, k in enumerate(kanten)])
    osm_ort = {}                                                  # Ort jedes OSM-Punkts entlang seiner Straße (vor dem Schieben gemessen)
    for i, k in enumerate(kanten):
        l = laenge(k["xy"])
        for j, n in enumerate(k["ids"]):
            osm_ort.setdefault(n, []).append((i, l[j] / max(l[-1], 1e-6), k["xy"][j]))
    for i, p, eng in neu:
        kanten[i]["xy"] = p
        if any(eng) and sum(np.hypot(*(p[j + 1] - p[j])) for j, e in enumerate(eng) if e) > .8:
            kanten[i]["merkmal"] |= ENG
    pl = platz([k["xy"] for k in kanten])

    # Punkte des Netzes: Nummern vergeben
    nr, ort = {}, []
    for k in kanten:
        for n, p in ((k["ids"][0], k["xy"][0]), (k["ids"][-1], k["xy"][-1])):
            if n not in nr:
                nr[n] = len(ort)
                ort.append(p)
        k["von"], k["nach"] = nr[k["ids"][0]], nr[k["ids"][-1]]
        k["l"] = laenge(k["xy"])
    ort = np.array(ort)
    an = defaultdict(list)                                        # je Punkt: (Fahrbahn, endet sie hier?)
    for i, k in enumerate(kanten):
        an[k["von"]].append((i, 0)); an[k["nach"]].append((i, 1))

    # ---------- Schilder ----------
    schild, ampeln = {}, []
    for p in alles()[1]:
        h = p["tags"].get("highway")
        if h not in ("give_way", "stop", "traffic_signals") or p["id"] not in osm_ort:
            continue
        ri = p["tags"].get("traffic_signals:direction") or p["tags"].get("direction")
        stellen = osm_ort[p["id"]]
        if len(stellen) > 1:                                      # Punkt sitzt genau auf einer Kreuzung: gilt für alle, die ankommen
            stellen = [(i, t, q) for i, t, q in stellen]
        for i, t, _ in stellen:
            k = kanten[i]
            L, s = k["l"][-1], t * k["l"][-1]
            richtungen = [0, 1] if k["rueck"] else [0]            # 0 = vorwärts, 1 = gegen die Zeichenrichtung
            if len(stellen) > 1:
                richtungen = [d for d in richtungen if (t > .5) == (d == 0)]
            elif ri in ("forward", "backward") and k["rueck"]:
                richtungen = [0 if (ri == "forward") != (p["id"] in k["dreh"]) else 1]
            elif len(richtungen) == 2 and min(s, L - s) < 35 and len(an[k["nach"] if s > L / 2 else k["von"]]) > 2:
                richtungen = [0 if s > L / 2 else 1]
            for d in richtungen:
                if h == "traffic_signals":
                    ampeln.append((i, d, s if d == 0 else L - s))
                elif (L - s if d == 0 else s) < 60:
                    schild[i, 1 - d] = HALT if h == "stop" else ACHTEN
    regel = vorfahrt(kanten, ort, an, schild)

    # ---------- Ampeln zu Kreuzungen zusammenfassen ----------
    def stelle(i, d, s):
        """Ort und Fahrtrichtung bei s Metern (in Fahrtrichtung gemessen)"""
        k = kanten[i]
        q = s if d == 0 else k["l"][-1] - s
        j = min(max(int(np.searchsorted(k["l"], q, side="right")) - 1, 0), len(k["xy"]) - 2)
        r = (k["xy"][j + 1] - k["xy"][j]) / max(k["l"][j + 1] - k["l"][j], 1e-6)
        return k["xy"][j] + r * (q - k["l"][j]), r if d == 0 else -r

    ziele = []
    for i, d, s in ampeln:                                        # welche Kreuzung liegt vor der Ampel?
        weg, e, r = kanten[i]["l"][-1] - s, i, d
        while True:
            k = kanten[e]["nach" if r == 0 else "von"]
            if len(an[k]) > 2 or weg > 60 or len(an[k]) < 2:
                break
            f = [q for q in an[k] if q[0] != e]
            if not f:
                break
            e, r = f[0][0], f[0][1]
            weg += kanten[e]["l"][-1]
        ziele.append(ort[k] if weg < 60 and len(an[k]) > 2 else stelle(i, d, s)[0])
    gruppe = list(range(len(ampeln)))
    finde = lambda a: a if gruppe[a] == a else finde(gruppe[a])
    for a in range(len(ampeln)):
        for b in range(a):
            if np.hypot(*(ziele[a] - ziele[b])) < 42:
                gruppe[finde(a)] = finde(b)
    kreuz, aus = {}, []
    for a, (i, d, s) in enumerate(ampeln):
        g = kreuz.setdefault(finde(a), len(kreuz))
        p, r = stelle(i, d, s)
        aus.append([g, i, d, s, math.atan2(r[0], r[1]), kanten[i]["rang"], *p])
    aus = np.array(aus)
    phase = np.zeros(len(aus), int)
    for g in range(len(kreuz)):
        w = np.flatnonzero(aus[:, 0] == g)
        haupt = aus[w[np.argmax(aus[w, 5])], 4]
        phase[w] = np.abs(np.sin(aus[w, 4] - haupt)) > .71
    mitte_g = np.array([aus[aus[:, 0] == g][:, 6:8].mean(0) for g in range(len(kreuz))])

    # ---------- Fußwege ----------
    fuss = fusswege(kanten, osm_ort, aus, phase, stelle, mitte_g)

    # ---------- Haltestellen: nächste Fahrbahn, auf deren rechter Seite der Bussteig liegt ----------
    linien_k = np.array([shapely.LineString(k["xy"]) for k in kanten])
    baum = shapely.STRtree(linien_k)
    halt = []
    for p in alles()[1]:
        t = p["tags"]
        if t.get("highway") != "bus_stop" and t.get("public_transport") not in ("platform", "stop_position"):
            continue
        q = shapely.Point(p["xy"])
        if not rahmen.contains(q):
            continue
        beste = None
        for i in baum.query(q, predicate="dwithin", distance=14):
            k = kanten[i]
            if k["rang"] < 1 and not k["merkmal"] & BUS:
                continue
            s = shapely.line_locate_point(linien_k[i], q)
            _, r = stelle(i, 0, s)
            o = p["xy"] - np.array(shapely.line_interpolate_point(linien_k[i], s).coords[0])
            links = r[0] * o[1] - r[1] * o[0] > 0
            d = 1 if links and k["rueck"] else 0
            ab = np.hypot(*o) + (4 if links and not k["rueck"] else 0)
            if beste is None or ab < beste[0]:
                beste = (ab, i, d, s if d == 0 else k["l"][-1] - s, t.get("name", ""))
        if beste:
            halt.append(beste[1:])
    halt = [h for a, h in enumerate(halt) if not any(h[0] == g[0] and h[1] == g[1] and abs(h[2] - g[2]) < 12 for g in halt[:a])]

    # ---------- echte feste Blitzer ----------
    geraete = [(1350, 46, 50, (45, 225), "Petersberger Straße"), (2257, 95, 50, (60, 240), "Petersberger Straße"), (-1354, 1366, 30, None, "Fuldaer Weg"), (-937, 1522, 30, None, "Niesiger Straße"),
               (437, 972, 50, (240,), "Leipziger Straße"), (384, 947, 50, (65,), "Leipziger Straße"), (869, 1441, 50, None, "Leipziger Straße"), (879, 1476, 50, None, "Leipziger Straße"),
               (1162, 866, 80, None, "Berliner Straße"), (1105, 1054, 80, None, "Berliner Straße")]
    blitzer = []
    for x, y, v, richtungen, name in geraete:
        q = np.array([x, y]) + MITTE
        kand = [(shapely.distance(linien_k[i], shapely.Point(q)), i) for i in baum.query(shapely.Point(q), predicate="dwithin", distance=30) if kanten[i]["rang"] >= 2]
        ab, i = min(kand, key=lambda q: q[0] + (0 if kanten[q[1]]["name"] == name else 50))
        s = shapely.line_locate_point(linien_k[i], shapely.Point(q))
        p, r = stelle(i, 0, s)
        if ab < kanten[i]["b"] / 2 + .8:                          # in der Karte mitten auf der Straße eingezeichnet: an den Rand stellen
            x, y = (float(v) for v in p - MITTE + np.array([r[1], -r[0]]) * (kanten[i]["b"] / 2 + 1.3))
        blitzer.append(dict(x=round(x, 1), y=round(y, 1), v=v, strasse=kanten[i]["name"] or name, sx=round(float(p[0] - MITTE[0]), 1), sy=round(float(p[1] - MITTE[1]), 1), rx=round(float(r[0]), 3), ry=round(float(r[1]), 3),
                            breit=round(kanten[i]["b"], 1), beide=bool(kanten[i]["rueck"]), aussen=bool(kanten[i]["tempo"] > 60)))
        print("  Blitzer %-20s %2d km/h, %4.1f m neben der Fahrbahn von %s (Limit %d)" % (name, v, ab, kanten[i]["name"], kanten[i]["tempo"]))

    # ---------- Aufschreiben ----------
    namen = {"": 0}
    felder = defaultdict(list)
    punkte = []
    for i, k in enumerate(kanten):
        p = np.round((k["xy"] - MITTE) * 100).astype(int)
        for f, v in dict(von=k["von"], nach=k["nach"], zahl=len(p), rang=k["rang"], tempo=k["tempo"], spuren=k["vor"] | k["rueck"] << 4, breite=round(k["b"] * 10), name=namen.setdefault(k["name"], len(namen)),
                         merkmal=k["merkmal"], links=round(pl[i, 0] * 10), rechts=round(pl[i, 1] * 10), regel=regel[i, 0] | regel[i, 1] << 4).items():
            felder[f].append(v)
        punkte.append(p)
    anfang = np.array([p[0] for p in punkte])
    delta = np.concatenate([np.diff(p, axis=0) for p in punkte])
    lang = np.abs(delta).max(1) > 32000
    assert not lang.any(), "zu lange Strecke"
    u8, u16 = np.uint8, np.uint16
    schreibe(WEB / "verkehr.bin", dict(
        kx=np.round((ort - MITTE) * 100).astype(np.int32)[:, 0], ky=np.round((ort - MITTE) * 100).astype(np.int32)[:, 1],
        von=np.array(felder["von"], u16), nach=np.array(felder["nach"], u16), zahl=np.array(felder["zahl"], u16), rang=np.array(felder["rang"], u8), tempo=np.array(felder["tempo"], u8), spuren=np.array(felder["spuren"], u8),
        breite=np.array(felder["breite"], u8), name=np.array(felder["name"], u16), merkmal=np.array(felder["merkmal"], u8), links=np.array(felder["links"], u8), rechts=np.array(felder["rechts"], u8), regel=np.array(felder["regel"], u8),
        ax=anfang[:, 0].astype(np.int32), ay=anfang[:, 1].astype(np.int32), dx=delta[:, 0].astype(np.int16), dy=delta[:, 1].astype(np.int16),
        ampel=np.c_[aus[:, 0], aus[:, 1], aus[:, 2], np.round(aus[:, 3] * 10), phase].astype(u16), **fuss),
        namen=list(namen), blitzer=blitzer, halte=[[int(h[0]), int(h[1]), round(float(h[2]), 1), h[3]] for h in halt], kreuzungen=len(kreuz))
    pickle.dump(dict(kanten=[{q: k[q] for q in ("ids", "xy", "l", "b", "vor", "rueck", "rang", "tempo", "merkmal", "name", "ein", "von", "nach", "dreh")} for k in kanten], regel=regel, ampeln=aus, halt=halt, ueber=fuss["ueber"], ort=ort), open(ZWISCHEN / "netz.pkl", "wb"))
    km = lambda f: sum(k["l"][-1] for k in kanten if f(k)) / 1e3
    print("Netz: %d Fahrbahnen, %d Punkte, %.0f km befahrbar, %.1f km gesperrt, %.2f km zu eng" % (len(kanten), len(ort), km(lambda k: not k["merkmal"] & (GESPERRT | ENG)), km(lambda k: k["merkmal"] & GESPERRT), km(lambda k: k["merkmal"] & ENG)))
    print("Ampelkreuzungen: %d mit %d Haltelinien, davon Phase 2: %d | Haltestellen: %d" % (len(kreuz), len(aus), phase.sum(), len(halt)))
    print("Regeln:", Counter(regel[np.array([[len(an[k["nach"]]) > 2, len(an[k["von"]]) > 2] for k in kanten])].tolist()))
    for k in kanten:
        if k["merkmal"] & ENG and k["rang"] > 1:
            print("  zu eng: %-28s (%5.0f, %5.0f) %3.0f m" % (k["name"], *(k["xy"][len(k["xy"]) // 2] - MITTE), k["l"][-1]))


def fusswege(kanten, osm_ort, ampeln, phase, stelle, mitte_g):
    """Wege für Fußgänger. Übergänge über Straßen bekommen eine Nummer, damit Autos und Fußgänger aufeinander achten können"""
    GEHT = {"footway", "path", "pedestrian", "steps", "cycleway", "track", "living_street", "corridor"}
    wege, n = [], Counter()
    for w in alles()[0]:
        t = w["tags"]
        h = t.get("highway")
        if h not in GEHT or t.get("area") == "yes" or t.get("foot") in ("no", "private") or t.get("access") in ("no", "private") and t.get("foot") not in ("yes", "designated", "permissive") or t.get("indoor") == "yes" or h == "corridor":
            continue
        if h == "cycleway" and t.get("foot") not in ("yes", "designated") or h in ("track",) and t.get("tracktype") not in (None, "grade1", "grade2"):
            continue
        drin = shapely.contains_xy(rahmen, w["xy"])
        if not drin.all():
            continue
        wege.append((w, list(w["nodes"]), w["xy"]))
        for k in w["nodes"][1:-1]:
            n[k] += 2
        for k in (w["nodes"][0], w["nodes"][-1]):
            n[k] += 1
    # Bürgersteige, die in OSM nur als Eigenschaft der Straße stehen
    selbst = 0
    neu_id = -1
    for k in kanten:
        if not k["geh"] or k["l"][-1] < 18 or k["rang"] > 6:
            continue
        for bit, s in ((1, 1), (2, -1)):
            if k["geh"] & bit:
                g = shapely.LineString(k["xy"]).offset_curve(s * (k["b"] / 2 + 1.0))
                if g.is_empty or g.geom_type != "LineString" or g.length < 14:
                    continue
                g = substring(g, 4.5, g.length - 4.5)
                p = np.array(g.coords)
                ids = list(range(neu_id, neu_id - len(p), -1))
                neu_id -= len(p)
                wege.append((dict(tags=dict(highway="footway", footway="sidewalk")), ids, p))
                n[ids[0]] += 1; n[ids[-1]] += 1
                for q in ids[1:-1]:
                    n[q] += 2
                selbst += 1
    W, _ = waende()
    wand, tore = shapely.STRtree(W), torwege()
    decks = [b["flaeche"] for b in bruecken()]
    nr, ort, kan, ueber = {}, [], [], {}
    # Ampelkreuzungen: Übergang gehört zur nächsten, wenn sie nah genug ist
    for w, ids, xy in wege:
        a = 0
        t = w["tags"]
        for i in range(1, len(ids)):
            strasse = ids[i] in osm_ort
            if not (i == len(ids) - 1 or n[ids[i]] != 2):
                continue
            p = xy[a:i + 1]
            linie = shapely.LineString(p)
            if linie.length < .3:
                a = i
                continue
            quer = shapely.difference(linie, tore)
            zu = not quer.is_empty and any(quer.crosses(W[j]) for j in wand.query(quer))
            if not zu:
                for k in (ids[a], ids[i]):
                    if k not in nr:
                        nr[k] = len(ort)
                        ort.append(xy[ids.index(k)] if k in ids else None)
                kan.append(dict(von=nr[ids[a]], nach=nr[ids[i]], xy=p, t=t, innen=ids[a:i + 1]))
            a = i
    # Übergänge: Punkte, die ein Fußweg mit einer Fahrbahn teilt
    tags = {p["id"]: p["tags"] for p in alles()[1]}
    for f in kan:
        f["ueber"] = 65535
        for k, p in zip(f["innen"], f["xy"]):
            if k not in osm_ort or f["t"].get("highway") == "living_street":
                continue
            stellen = [(i, s, q) for i, s, q in osm_ort[k] if kanten[i]["rang"] >= 1]
            if not stellen or f["t"].get("footway") != "crossing" and k in (f["innen"][0], f["innen"][-1]) and len(f["innen"]) > 1 and f["t"].get("footway") == "sidewalk":
                continue
            if k not in ueber:
                i, s, _ = max(stellen, key=lambda q: kanten[q[0]]["rang"])
                q = tags.get(k, {})
                x, _ = stelle(i, 0, s * kanten[i]["l"][-1])
                art, g, ph = 1, 0, 0
                if q.get("crossing") == "zebra" or q.get("crossing:markings") == "zebra" or q.get("crossing_ref") == "zebra" or f["t"].get("crossing:markings") == "zebra" or f["t"].get("crossing") == "zebra":
                    art = 2
                if q.get("crossing") == "traffic_signals" or q.get("crossing:signals") == "yes" or f["t"].get("crossing") == "traffic_signals":
                    d = np.hypot(*(mitte_g - x).T)
                    if d.min() < 55:
                        g = int(d.argmin())
                        gl = np.flatnonzero(ampeln[:, 0] == g)
                        r = stelle(i, 0, s * kanten[i]["l"][-1])[1]
                        # Autos auf dieser Straße gehören zu Phase ph; Fußgänger dürfen, wenn diese rot haben
                        w = ampeln[gl, 4]
                        ph = int(phase[gl[np.argmax(np.abs(np.cos(w - math.atan2(r[0], r[1]))))]])
                        art = 3
                ueber[k] = (len(ueber), art, i, round(s * kanten[i]["l"][-1] * 10), g, ph, *np.round((x - MITTE) * 10).astype(int))
            f["ueber"] = ueber[k][0]
            break
    # lose Enden der selbst gebauten Bürgersteige mit dem nächsten Weg verbinden
    ort = np.array(ort)
    baum = shapely.STRtree(shapely.points(ort))
    grad = Counter()
    for f in kan:
        grad[f["von"]] += 1; grad[f["nach"]] += 1
    da = {(min(f["von"], f["nach"]), max(f["von"], f["nach"])) for f in kan}
    verbunden = 0
    ids_neg = {v for k, v in nr.items() if k < 0}
    strassen = shapely.STRtree([shapely.LineString(k["xy"]) for k in kanten if k["rang"] >= 1])
    for a in [v for v in ids_neg if grad[v] == 1]:
        for b in sorted(baum.query(shapely.Point(ort[a]), predicate="dwithin", distance=9), key=lambda j: np.hypot(*(ort[j] - ort[a]))):
            if b == a or (min(a, b), max(a, b)) in da:
                continue
            l = shapely.LineString([ort[a], ort[b]])
            if l.length < .2 or len(strassen.query(l, predicate="crosses")) or any(l.crosses(W[j]) for j in wand.query(l)):
                continue
            kan.append(dict(von=a, nach=b, xy=np.array([ort[a], ort[b]]), t={}, ueber=65535)); da.add((min(a, b), max(a, b)))
            verbunden += 1
            break
    breit = {"pedestrian": 50, "living_street": 34, "steps": 16, "path": 12, "footway": 16, "cycleway": 16, "track": 20}
    pl = platz([f["xy"] for f in kan], 3.0, 2.5).min(1)
    b = np.array([min(breit.get(f["t"].get("highway"), 12), pl[i] * 20 - 7) for i, f in enumerate(kan)]).clip(0, 60)
    p = [np.round((f["xy"] - MITTE) * 100).astype(int) for f in kan]
    d = np.concatenate([np.diff(q, axis=0) for q in p])
    lang = sum(np.hypot(*np.diff(f["xy"], axis=0).T).sum() for f in kan) / 1e3
    print("Fußwege: %d Stücke, %.0f km, dazu %d Bürgersteige aus Straßen, %d Enden verbunden, Übergänge: %s" % (len(kan), lang, selbst, verbunden, dict(Counter({1: "einfach", 2: "Zebra", 3: "Ampel"}[u[1]] for u in ueber.values()))))
    return dict(fvon=np.array([f["von"] for f in kan], np.uint16), fnach=np.array([f["nach"] for f in kan], np.uint16), fzahl=np.array([len(q) for q in p], np.uint16), fbreit=np.round(b).astype(np.uint8), fueber=np.array([f["ueber"] for f in kan], np.uint16),
                fax=np.array([q[0, 0] for q in p], np.int32), fay=np.array([q[0, 1] for q in p], np.int32), fdx=d[:, 0].astype(np.int16), fdy=d[:, 1].astype(np.int16),
                ueber=np.array([u[1:] for u in ueber.values()], np.int32))


if __name__ == "__main__":
    main()
