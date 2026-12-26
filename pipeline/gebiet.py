"""Welcher Ausschnitt von Fulda gebaut wird. Alle Angaben in Metern (UTM Zone 32, EPSG:25832).

Zum Vergrößern der Karte reicht es, LINKS/RECHTS/UNTEN/OBEN zu ändern und "bauen.sh" neu zu starten."""
import os
from pathlib import Path

MITTE = (547900, 5600250)      # Nullpunkt der Spielwelt, zwischen Dom und Universitätsplatz
LINKS, RECHTS = MITTE[0] - 3000, MITTE[0] + 2600
UNTEN, OBEN = MITTE[1] - 2800, MITTE[1] + 3600
BREIT, HOCH = RECHTS - LINKS, OBEN - UNTEN      # 5600 × 6400 m
RAND = 100                     # so viel Überstand haben die Höhenraster an jeder Seite

BLOCK = 400                    # Häuser, Gelände und Bäume werden in Blöcken gespeichert
GROB, FEIN = 400, 200          # Kantenlänge der Luftbild-Kacheln: 40 cm und 20 cm pro Pixel

# Hier gibt es das ganz scharfe Luftbild (links, unten, rechts, oben)
SCHARF = {
    "Innenstadt": (546700, 5599050, 549100, 5601450),
    "Aschenberg": (546100, 5602050, 547900, 5603650),
    "Maberzeller Straße": (545300, 5600650, 546700, 5601650),
    "Horas": (546100, 5601450, 547700, 5602050),
}

ROH = Path(os.environ.get("FULDA_ROH", Path(__file__).parent.parent / "rohdaten"))
ZWISCHEN = ROH / "zwischen"    # halbfertige Dateien, dürfen jederzeit gelöscht werden
WEB = Path(__file__).parent.parent / "web" / "daten"


def ist_scharf(x, y):
    return any(a <= x < c and b <= y < d for a, b, c, d in SCHARF.values())
