#!/bin/bash
# Baut die komplette Karte aus den heruntergeladenen Rohdaten. Aufruf:  FULDA_ROH=/pfad/zu/rohdaten ./bauen.sh
set -e
cd "$(dirname "$0")"
python3 luftbild.py                                  # fehlende Luftbild-Stücke holen (dauert beim ersten Mal einige Minuten)
python3 gelaende.py & python3 haeuser_lesen.py & wait
[ -f "${FULDA_ROH:-../rohdaten}/zwischen/sonne.json" ] || python3 licht.py
python3 bruecken.py
python3 neubauten.py                                 # fehlende Hoehen von Neubauten aus dem Laserbild ergaenzen
python3 wege.py
python3 baeume.py
python3 boden.py & python3 haeuser_bauen.py & wait
python3 netz.py                                      # Straßennetz für Navi und Autos: Abstand zu Hauswänden prüfen
python3 bodenbild.py
python3 karte.py                                     # Stadtplan im Spiel
python3 groessen.py                                  # immer zuletzt: Dateiliste für den Ladebalken
# Die Spielfigur (figur_lesen.cjs, figur_packen.py) ist unabhängig von der Karte und muss nur einmal gebaut werden.
