"""Haltestellen und Buslinien für das Spiel: web/daten/bus.json aus zwischen/bus.pkl (buslinien.py) und zwischen/moebel.pkl (moebel.py)."""
import json, math, pickle
from collections import defaultdict
from gebiet import *
import buslinien as BL

H, B, _ = pickle.load(open(ZWISCHEN / "moebel.pkl", "rb")); L = B["linien"]; F = getattr(BL, "FARBE", {})
regional = lambda n: "#" + (F.get(n) or ("5b6670" if n.startswith("V") else "3f4a8c" if n.startswith("AT") else "9a3b54"))
je = defaultdict(set)
for l in L:
    for h in l["halte"]: je[h].add(l["linie"])
ordne = lambda n: (0 if n.isdigit() and int(n) < 20 else 1 if n.isdigit() else 2, int("".join(c for c in n if c.isdigit()) or 0), n)
halte = []
for e, h in zip(H, B["halte"]):
    q = dict(x=round(float(e["x"] - MITTE[0]), 1), y=round(float(e["y"] - MITTE[1]), 1), w=round(float(e["w"]), 3), name=e["name"].replace("Fulda ", "", 1) if e["name"].startswith("Fulda ") and len(e["name"]) > 9 and "Galerie" not in e["name"] else e["name"], linien=[[n, regional(n)] for n in sorted(je[e["i"]], key=ordne) if not n.startswith(("V", "AT"))])
    if e["steig"]: q["steig"] = str(e["steig"])
    if "kante" in e: q.update(mast=1, kante=int(e["kante"]), r=int(e["r"]), s=float(e["s"]))
    if "haus" in e: x, y, w, l, b = e["haus"]; q["haus"] = [round(float(x - MITTE[0]), 1), round(float(y - MITTE[1]), 1), round(float(w), 3), float(l), float(b), (0, 0, 0, 1, 2)[int(abs(math.sin(x * 3.7 + y)) * 5) % 5]]
    halte.append(q)
linien = [dict(linie=l["linie"], farbe=regional(l["linie"]), ziel=l["ziel"], von=l["von"], halte=[int(h) for h in l["halte"]], orte=[[int(a), round(float(s), 1)] for a, s in l["orte"]], min=[round(float(m), 1) for m in l["min"]], ab=[int(a) for a in l["ab"]], weg=[int(w) for w in l["weg"]], rein=int(bool(l.get("rein"))), raus=int(bool(l.get("raus"))), lang=round(float(l["lang"]))) for l in L if l.get("weg") is not None and len(l["weg"])]
p = WEB / "bus.json"; p.write_text(json.dumps(dict(halte=halte, linien=linien), ensure_ascii=False, separators=(",", ":")), "utf8")
print("bus.json: %d Haltestellen (%d mit Schild, %d mit Linie), %d Fahrwege, %.0f KB" % (len(halte), sum("mast" in h for h in halte), sum(bool(h["linien"]) for h in halte), len(linien), p.stat().st_size / 1e3))
