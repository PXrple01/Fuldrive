"""Das echte Busnetz von Fulda: alle Haltestellen, alle Linien mit Fahrweg, Haltefolge und Abfahrtszeiten.

Fahrplan: gtfs.de (Daten von DELFI e.V., CC BY 4.0); Lage und Ausstattung der Haltestellen: OpenStreetMap. Der Fahrplan nennt nur die Halte.
Welche Straßen der Bus dazwischen nimmt, sucht dieses Programm im Straßennetz (kürzester erlaubter Weg, Halt immer rechts der Fahrtrichtung).

Ergebnis: zwischen/bus.pkl und web/daten/bus.json"""
import heapq, json, math, pickle, re, sys
from collections import Counter, defaultdict
import numpy as np
import shapely
from gebiet import *
from osm import um

BUS, GESPERRT, ENG = 32, 8, 16
FEST = ["1", "2", "3", "4", "5", "6", "7", "8", "15", "16"]                                  # Stadtlinien
LAND = ["20", "21", "22", "30", "31", "32", "33", "35", "36", "41", "42", "43", "60", "90", "591", "750"]
FARBE = {"1": "d2232a", "2": "1f6fb8", "3": "2e9b47", "4": "f39200", "5": "8d3f97", "6": "00a0b0", "7": "e5508b", "8": "8b5a2b", "15": "6d7f1c", "16": "4a5aa8"}   # eigene, gut unterscheidbare Farben
M = np.array(MITTE, float)


def sauber(n):
    """'FD Stadtschloss Bst D' → 'Stadtschloss'"""
    n = re.sub(r"\s+(R\.?|Richtung|MP|Bst|Bussteig|ausw|L\.\d).*$", "", n.replace("AmT", "Am T")); n = re.sub(r"^FDG?\s+", "", n); n = re.sub(r"\s+(N[A-ZÄÖÜ]?[a-zxü]+.*|AST|Schleife|Wende\.?|Wendeschleife)$", "", n)
    return {"Bahnhof / ZOB": "Bahnhof/ZOB", "Fulda Bahnhof/ZOB": "Bahnhof/ZOB", "Bahnhof/ZOB, Fulda": "Bahnhof/ZOB", "Petersberg K.-Adenauer-Schule": "Petersberg Konrad-Adenauer-Schule"}.get(n, n).strip()


def steig(n):
    m = re.search(r"(?:Bst|Bussteig)\s+([A-M])\b", n); return m.group(1) if m else ""


def haltestellen():
    """Haltepunkte aus OpenStreetMap mit Ausstattung, dazu passend die Kennungen des Fahrplans"""
    e = json.load(open(ROH / "osm/verkehr.json"))["elements"]; g = pickle.load(open(ROH / "gtfs/halte.pkl", "rb")); o = {x["id"]: x for x in e if x["type"] == "node" and x.get("tags", {}).get("highway") == "bus_stop"}; o = list(o.values())
    xy = np.array([um.transform(x["lon"], x["lat"]) for x in o]) - M; H = []
    for x, p in zip(o, xy):
        t = x["tags"]; n = t.get("name", ""); ja = lambda k: t.get(k) == "yes"
        H.append(dict(x=float(p[0]), y=float(p[1]), name=re.sub(r"^(Fulda|FD) ", "", n), osm=x["id"], dach=t.get("shelter") in ("yes", "separate"), bank=ja("bench"), eimer=t.get("bin") in ("yes", "separate"), noppen=ja("tactile_paving"), licht=ja("lit"), anzeige="realtime" in t.get("departures_board", ""), hochbord=t.get("kerb") == "raised", steig=t.get("local_ref", ""), gname=t.get("gtfs:name", ""), kenn=[]))
    # Fahrplan-Halte zuordnen: nächster Punkt mit ähnlichem Namen
    woerter = lambda s: set(re.findall(r"[a-zäöüß]{4,}", s.lower())) - {"fulda", "straße", "richtung", "bussteig", "bahnhof"}
    st = {k: v for k, v in g["alle"].items() if v[3]}; zu = {}
    for k, (n, la, lo, _, _) in st.items():
        p = np.array(um.transform(lo, la)) - M
        if not (LINKS - M[0] - 50 < p[0] < RECHTS - M[0] + 50 and UNTEN - M[1] - 50 < p[1] < OBEN - M[1] + 50): continue
        d = np.hypot(*(xy - p).T); w = woerter(n); beste = None
        for i in np.argsort(d)[:8]:
            if d[i] > 60: break
            gleich = bool(w & (woerter(H[i]["name"]) | woerter(H[i]["gname"]))); s = d[i] + (0 if gleich else 25) + (0 if not H[i]["kenn"] else 3)
            if beste is None or s < beste[0]: beste = (s, i)
        if beste and beste[0] < 45: zu[k] = beste[1]; H[beste[1]]["kenn"].append(k)
        else: zu[k] = len(H); H.append(dict(x=float(p[0]), y=float(p[1]), name=sauber(n), osm=None, dach=False, bank=False, eimer=False, noppen=False, licht=False, anzeige=False, hochbord=False, steig=steig(n), gname=n, kenn=[k])); xy = np.r_[xy, p[None]]
    for h in H:
        for k in h["kenn"]: h["steig"] = h["steig"] or steig(st[k][0])
        if not h["name"]: h["name"] = sauber(st[h["kenn"][0]][0]) if h["kenn"] else "Haltestelle"
    return H, zu, g["alle"]


class Netz:
    def __init__(self, kanten):
        self.k = kanten; self.xy = [np.asarray(k["xy"], float) - M if np.asarray(k["xy"], float)[0, 0] > 1e5 else np.asarray(k["xy"], float) for k in kanten]; self.lang = np.array([k["l"][-1] for k in kanten])
        self.linie = [shapely.LineString(p) for p in self.xy]; self.baum = shapely.STRtree(self.linie); self.raus = defaultdict(list)
        for i, k in enumerate(kanten):
            if k["merkmal"] & ENG or k["merkmal"] & GESPERRT and not k["merkmal"] & BUS: continue
            if k["vor"]: self.raus[k["von"]].append(i * 2)
            if k["rueck"] or k["merkmal"] & BUS: self.raus[k["nach"]].append(i * 2 + 1)
        self.darf = {q for l in self.raus.values() for q in l}

    def ende(self, q): return self.k[q >> 1]["von" if q & 1 else "nach"]
    def kosten(self, q): k = self.k[q >> 1]; l = self.lang[q >> 1]; gegen = q & 1 and not k["rueck"]; return l * {7: .9, 6: .92, 5: .95, 4: 1., 3: 1.1, 2: 1.25, 1: 1.8, 0: 2.2}[k["rang"]] * (.8 if k["merkmal"] & BUS else 1) * (6 if gegen else 1) + 4

    def stellen(self, p, weit=32):
        """mögliche Halteplätze: (gerichtete Kante, Meter ab Anfang in Fahrtrichtung, Strafe)"""
        P = shapely.Point(p); aus = []
        for i in self.baum.query(P.buffer(weit), predicate="intersects"):
            l = self.linie[i]; s = l.project(P); a = np.array(l.interpolate(max(0, s - .5)).coords[0]); b = np.array(l.interpolate(min(l.length, s + .5)).coords[0]); r = (b - a) / max(np.hypot(*(b - a)), 1e-6); q = np.array(l.interpolate(s).coords[0]); quer = float((p - q) @ np.array([r[1], -r[0]])); ab = abs(quer); luft = float(np.hypot(*(p - q)))
            for d in (0, 1):
                if i * 2 + d not in self.darf: continue
                rechts = quer * (1 if d == 0 else -1) > -.5; k = self.k[i]; bus = k["merkmal"] & BUS
                aus.append((i * 2 + d, float(l.length - s if d else s), max(0, luft - k["b"] / 2) * 3 + (0 if rechts else 14 if bus or not k["rueck"] else 60) + (0 if bus else 3 if k["rang"] else 12)))
        return sorted(aus, key=lambda x: x[2])[:7]

    def wege(self, start, ziele, grenze):
        """Dijkstra über gerichtete Kanten; start = (Kante, s, Strafe). Zurück: je Ziel (Kosten, [Kanten])"""
        q0, s0, _ = start; offen = {z[0] for z in ziele}; fertig = {}; aus = [None] * len(ziele)
        for i, (q, s, _) in enumerate(ziele):
            if q == q0 and s >= s0 - .5: aus[i] = ((s - s0) * 1.0, [q0])
        heap = [(self.kosten(q0) * max(0, 1 - s0 / max(self.lang[q0 >> 1], .1)), q0, None)]; her = {}
        while heap:
            c, q, v = heapq.heappop(heap)
            if q in fertig and q != q0 or c > grenze: continue
            if q != q0 or v is not None: fertig[q] = c; her[q] = v
            naechste = [n for n in self.raus[self.ende(q)] if n != q ^ 1] or ([q ^ 1] if q ^ 1 in self.darf else [])
            for n in naechste:
                if n in fertig: continue
                heapq.heappush(heap, (c + self.kosten(n), n, q))
                if n in offen:
                    for i, (z, s, _) in enumerate(ziele):
                        if z == n:
                            k = c + self.kosten(n) * s / max(self.lang[n >> 1], .1)
                            if aus[i] is None or k < aus[i][0]: aus[i] = (k, (q, n))
            if len(fertig) > 6000: break
        def spur(q, n):
            l = [n]
            while q is not None and q != q0: l.append(q); q = her.get(q)
            l.append(q0); return l[::-1]
        return [None if a is None else a if isinstance(a[1], list) else (a[0], spur(*a[1])) for a in aus]


def fahrweg(N, punkte):
    """Beste Kette durch alle Halte (Viterbi)"""
    alt = [(s[2], [(s, None)]) for s in N.stellen(punkte[0])]; k0 = [x[1][0][0] for x in alt]; stand = [(c, [s], []) for (c, _), s in zip(alt, k0)]
    for a, p in zip(punkte, punkte[1:]):
        ziele = N.stellen(p); luft = float(np.hypot(*(np.array(p) - a))); neu = [None] * len(ziele)
        for c, halte, weg in stand:
            for i, w in enumerate(N.wege(halte[-1], ziele, luft * 4 + 900)):
                if w is None: continue
                k = c + w[0] + ziele[i][2] * 4
                if neu[i] is None or k < neu[i][0]: neu[i] = (k, halte + [ziele[i]], weg + [w[1]])
        neu = [n for n in neu if n]
        if not neu: return None
        stand = sorted(neu, key=lambda x: x[0])[:6]
    return min(stand, key=lambda x: x[0]) if stand else None


def main():
    H, zu, alle = haltestellen(); D = pickle.load(open(ROH / "gtfs/fulda.pkl", "rb")); N = Netz(pickle.load(open(ZWISCHEN / "netz.pkl", "rb"))["kanten"]); print(len(H), "Haltepunkte,", len(zu), "Fahrplan-Kennungen zugeordnet, davon neu", sum(h["osm"] is None for h in H))
    # Werktage: Dienste, die am häufigsten montags bis freitags fahren
    werk = {s for s, r in D["kal"].items() if sum(r[t] == "1" for t in ("monday", "tuesday", "wednesday", "thursday", "friday")) >= 3} | {s for s, a in D["aus"].items() if s not in D["kal"] or not any(D["kal"][s][t] == "1" for t in ("saturday", "sunday"))}
    minuten = lambda t: int(t[:2]) * 60 + int(t[3:5]); muster = defaultdict(list)
    for t, (r, s) in D["trip"].items():
        nr = D["route"][r]["route_short_name"]
        if nr in FEST + LAND: muster[nr, tuple(q for _, q, _ in D["zeiten"][t])].append((minuten(D["zeiten"][t][0][2]), t, s in werk))
    L = []; fehlt = Counter()
    for nr in FEST + LAND:
        zeilen = sorted(((k[1], v) for k, v in muster.items() if k[0] == nr), key=lambda x: -sum(q[2] for q in x[1]) * 10 - len(x[0])); da = []
        for halte, fahrten in zeilen:
            innen = [i for i, q in enumerate(halte) if q in zu and in_karte(H[zu[q]])]
            if len(innen) < 3: continue
            # längstes zusammenhängendes Stück in der Karte
            gr = np.split(np.array(innen), np.flatnonzero(np.diff(innen) > 1) + 1); g = max(gr, key=len)
            if len(g) < 3: continue
            stopps = [zu[halte[i]] for i in g]
            if [s for s, t in zip(stopps, stopps[1:]) if s == t]: i = [0] + [j for j in range(1, len(g)) if stopps[j] != stopps[j - 1]]; g = g[i]; stopps = [stopps[j] for j in i]
            if any(set(stopps) <= set(x["halte"]) and [q for q in x["halte"] if q in stopps] == stopps for x in da):      # nur ein Teilstück: Abfahrten der ganzen Linie zuschlagen
                x = next(x for x in da if set(stopps) <= set(x["halte"]) and [q for q in x["halte"] if q in stopps] == stopps); x["teil"] += len(fahrten); continue
            if len(da) >= (6 if nr in FEST else 3): continue
            z = D["zeiten"][fahrten[0][1]]; t0 = minuten(z[g[0]][2]); ab = sorted({(minuten(D["zeiten"][t][g[0]][2])) % 1440 for _, t, w in fahrten if w}) or sorted({minuten(D["zeiten"][t][g[0]][2]) % 1440 for _, t, w in fahrten})
            w = fahrweg(N, [np.array([H[s]["x"], H[s]["y"]]) for s in stopps])
            if w is None: fehlt[nr] += 1; print("kein Weg:", nr, [H[s]["name"] for s in stopps][:3], "…"); continue
            kosten, stellen, stuecke = w; weg = [stellen[0][0]]; orte = [[0, round(stellen[0][1], 1)]]
            for s, teil in zip(stellen[1:], stuecke): weg += teil[1:]; orte.append([len(weg) - 1, round(s[1], 1)])
            lang = sum(N.lang[q >> 1] for q in weg); luft = sum(math.hypot(H[a]["x"] - H[b]["x"], H[a]["y"] - H[b]["y"]) for a, b in zip(stopps, stopps[1:])); umkehr = sum(a == b ^ 1 for a, b in zip(weg, weg[1:]))
            von, bis = (sauber(alle[halte[i]][0]) if halte[i] in alle else "" for i in (0, -1)); wo = H[stopps[-1]]["name"]
            da.append(dict(linie=nr, ziel=bis or wo, von=von or H[stopps[0]]["name"], halte=stopps, orte=orte, min=[minuten(z[i][2]) - t0 for i in g], ab=ab, weg=weg, teil=len(fahrten), lang=float(lang), luft=luft, umkehr=umkehr, rein=bool(g[0] > 0), raus=bool(g[-1] < len(halte) - 1)))
        L += da
    pickle.dump(dict(halte=H, linien=L), open(ZWISCHEN / "bus.pkl", "wb"))
    for l in L: print("%-4s %-28s → %-30s %2d Halte %5.1f km (Luft %4.1f) %d Abfahrten, Wenden %d%s%s" % (l["linie"], l["von"][:28], l["ziel"][:30], len(l["halte"]), l["lang"] / 1000, l["luft"] / 1000, len(l["ab"]), l["umkehr"], " kommt von außen" if l["rein"] else "", " fährt hinaus" if l["raus"] else ""))
    print("ohne Weg:", dict(fehlt), "| Halte mit Linie:", len({h for l in L for h in l["halte"]}))


def in_karte(h): return LINKS - M[0] + 20 < h["x"] < RECHTS - M[0] - 20 and UNTEN - M[1] + 20 < h["y"] < OBEN - M[1] - 20


if __name__ == "__main__":
    main()
