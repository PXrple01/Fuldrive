"""Der Bauplan: welche Straße ist wie weit?  Schreibt web/daten/bauplan.json für die Seite web/bauplan.html.

Hier trage ich nach jedem fertigen Teil ein, was erledigt ist. Die Datei ist damit auch das Gedächtnis des Projekts.
Stufen: 0 = Grundbau steht (Boden, Häuser und Farben nach Vermessung und Fotos) · 1 = in Arbeit · 2 = im Detail fertig"""
import json, pickle, time
from collections import defaultdict
import numpy as np
from gebiet import *
from osm import alles

# ------------------------------------------------------------------ Etappen (Text, Stand)
ETAPPEN = [
    ("Fehler aus deinen Bildern", "", [
        ("Netze um die Autos", 2), ("Bäume mitten auf der Straße", 2), ("Pflaster an steilen Hängen", 2), ("Haltestellen fehlen", 1)]),
    ("Bausteine für die ganze Stadt", "Was hier fertig wird, ist sofort in jeder Straße zu sehen.", [
        ("Haltestellen mit Wartehaus, Schild und Leitstreifen", 1), ("Busnetz: alle Linien fahren, mitfahren und selbst fahren", 1), ("Laternen, Ampeln, Schilder, Bänke, Poller", 1), ("Zäune, Hecken und Mauern vor den Häusern", 1),
        ("Schönere Bäume in verschiedenen Arten", 0), ("Tunnel, Unterführungen und Brücken", 0), ("Treppen", 0), ("Läden mit Namen, Schaufenstern und Innenräumen", 0), ("Bahngleise mit Oberleitung", 0)]),
    ("Innenstadt, Straße für Straße", "Jedes Haus wird mit einem echten Foto verglichen.", [
        ("ZOB", 2), ("Bahnhofsplatz", 1), ("Bahnhofstraße", 1), ("Universitätsplatz", 0), ("Marktstraße", 0), ("Friedrichstraße", 0), ("Buttermarkt", 0), ("Unterm Heilig Kreuz", 0), ("Borgiasplatz", 0), ("Domplatz und Dom", 0), ("Michaelskirche", 0), ("Pauluspromenade", 0),
        ("Stadtschloss und Schlossgarten", 0), ("Schlossstraße", 0), ("Heinrichstraße", 0), ("Rabanusstraße", 0), ("Lindenstraße", 0), ("Löherstraße", 0), ("Karlstraße", 0), ("Kanalstraße", 0), ("Königstraße", 0), ("Peterstor", 0), ("Leipziger Straße", 0)]),
    ("Große Bauten, innen begehbar", "Außen nach Fotos. Innen so genau, wie es Fotos und Pläne gibt.", [
        ("Centhof", 0), ("Emaillierwerk", 0), ("Parkhaus Richthalle", 0), ("Parkhaus Rosengarten", 0), ("Parkhaus Zentrum", 0), ("Parkhaus Altstadt", 0), ("Parkhaus Ochsenwiese", 0), ("Tiefgarage Stadtschloss", 0), ("Tiefgarage Ruprechtstraße", 0), ("Bahnhof innen", 0)]),
    ("Stadtteile", "In dieser Reihenfolge, wieder Straße für Straße.", [
        ("Aschenberg", 0), ("Maberzeller Straße und B 254", 0), ("Horas", 0), ("Nordend und Frauenberg", 0), ("Südend und Fulda-Aue", 0), ("Ostend und Klinikum", 0), ("Ziehers", 0), ("Neuenberg", 0), ("Fulda-Galerie", 0), ("Niesig, Lehnerz und Petersberg", 0)]),
    ("Spiel", "Kommt zwischendurch dazu.", [
        ("Laufen, sprinten, einsteigen, Fahrer herausziehen", 2), ("Unfälle und Schäden", 2), ("Minimap und große Karte", 2), ("Echte Blitzer", 0), ("Flugzeuge am Segelflugplatz", 0), ("Echte Geräusche", 1)]),
]
# Straßen, an denen schon von Hand gearbeitet wurde
STAND = {"Bahnhofstraße": 1, "Am Bahnhof": 1}
STEHT = ["Boden aus echten Materialien statt Luftbild", "30.600 Gebäude in echter Form, 20.900 Hauswände mit Farben und Fenstern nach echten Fotos", "Straßen, Ampelkreuzungen und Vorfahrt wie in echt"]

M = np.array(MITTE, float)
VIERTEL = {"Innenstadt": [(60, -60), (-60, 150), (120, 180), (-40, -260), (200, -200)], "Domviertel": [(-330, 230), (-300, 40)], "Bahnhofsviertel": [(420, 180), (430, 420), (330, 20)], "Südend": [(40, -760), (330, -700), (-150, -900), (450, -1200)], "Nordend und Frauenberg": [(120, 760), (-180, 700), (-140, 1050), (350, 1000)],
           "Ostend und Klinikum": [(900, -150), (900, -600), (1500, -500), (2000, -700), (1300, 150)], "Ziehers-Süd": [(2257, -309), (1900, 120)], "Ziehers-Nord": [(1376, 1209), (1500, 750), (1900, 1300)], "Aschenberg": [(-1282, 2514), (-900, 2300), (-1600, 2700)], "Horas": [(-1194, 1388), (-800, 1100), (-900, 1700)],
           "Neuenberg": [(-1031, -474), (-900, -50), (-1100, 200)], "Maberzell und Münsterfeld": [(-1826, 295), (-2300, 800), (-1700, 800)], "Fulda-Galerie und Haimbach": [(-2138, -1289), (-2700, -500), (-1500, -1500)], "Niesig": [(166, 3191), (100, 2700)], "Lehnerz": [(1705, 2318), (1300, 2700)], "Fulda-Aue und Kohlhaus": [(-700, -1500), (290, -2700), (0, -1800)], "Edelzell und Bachrain": [(1900, -2600), (2372, -1606), (1400, -1700)], "Petersberg": [(2500, 900), (2550, 1900), (2300, 600)]}


def main():
    K = pickle.load(open(ZWISCHEN / "netz.pkl", "rb"))["kanten"]; S = defaultdict(lambda: [0, np.zeros(2)])
    def dazu(n, xy):
        xy = np.asarray(xy, float); xy = xy - M if xy[0, 0] > 1e5 else xy; l = np.hypot(*np.diff(xy, axis=0).T).sum(); s = S[n]; s[0] += l; s[1] = s[1] + xy.mean(0) * l
    for k in K:
        if k["name"] and not (k["name"][:2] in ("A ", "B ", "L ", "K ") and k["name"][2:3].isdigit()): dazu(k["name"], k["xy"])
    for w in alles()[0]:
        t = w["tags"]
        if t.get("name") and t.get("highway") in ("pedestrian", "footway", "living_street", "steps") and t["name"] not in S and not t["name"][0].isdigit(): dazu(t["name"], w["xy"])
    P = [(n, q) for n, l in VIERTEL.items() for q in l]; Q = np.array([q for _, q in P], float); G = defaultdict(list)
    for n, (l, p) in S.items():
        p = p / max(l, 1e-6)
        if l > 25 and -3000 < p[0] < 2600 and -2800 < p[1] < 3600: G[P[int(np.argmin(np.hypot(*(Q - p).T)))][0]].append([n, STAND.get(n, 0), round(float(p[0])), round(float(p[1]))])
    aus = dict(stand=time.strftime("%Y-%m-%d"), steht=STEHT, etappen=[dict(name=n, text=t, punkte=p) for n, t, p in ETAPPEN], viertel=[dict(name=n, strassen=sorted(G[n])) for n in VIERTEL if G[n]])
    json.dump(aus, open(WEB / "bauplan.json", "w"), ensure_ascii=False, separators=(",", ":")); print({v["name"]: len(v["strassen"]) for v in aus["viertel"]}, sum(len(v["strassen"]) for v in aus["viertel"]))


if __name__ == "__main__":
    main()
