"""Liest die gespeicherte OpenStreetMap-Abfrage (Straßen, Wege, Ampeln, Haltestellen …) und rechnet sie in Meter um."""
import json
from functools import lru_cache
import numpy as np
from pyproj import Transformer
from gebiet import ROH

FAHRBAR = {"motorway": 7, "motorway_link": 6, "trunk": 7, "trunk_link": 6, "primary": 6, "primary_link": 5, "secondary": 5, "secondary_link": 4,
           "tertiary": 4, "tertiary_link": 3, "unclassified": 3, "residential": 2, "living_street": 1, "service": 0}          # Rang: hohe Zahl = wichtige Straße
um = Transformer.from_crs(4326, 25832, always_xy=True)


@lru_cache(1)
def alles():
    """(Wege, Punkte, Beziehungen); Wege bekommen "xy" (n × 2, Meter in UTM), Punkte ebenso"""
    e = json.load(open(ROH / "osm" / "verkehr.json"))["elements"]
    wege, punkte, rest = [], [], []
    for x in e:
        t = x.setdefault("tags", {})
        if t.get("highway") not in (None, "service"): t.pop("service", None)      # Eintragsfehler: die Buttlarstraße ist als Parkplatzgasse markiert
        if x["type"] == "way":
            g = x.get("geometry") or []
            if len(g) > 1 and all(g):
                x["xy"] = np.c_[um.transform([p["lon"] for p in g], [p["lat"] for p in g])]
                wege.append(x)
        elif x["type"] == "node":
            x["xy"] = np.array(um.transform(x["lon"], x["lat"]))
            punkte.append(x)
        else:
            rest.append(x)
    return wege, punkte, rest


def fahrbar():
    """Alle Straßen, auf denen Autos fahren dürfen (auch Zufahrten)"""
    return [w for w in alles()[0] if w["tags"].get("highway") in FAHRBAR and w["tags"].get("area") != "yes"]
