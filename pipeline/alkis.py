# Lädt das amtliche Liegenschaftskataster (ALKIS, vereinfachtes Schema) für die ganze Karte: Nutzungsflächen, Gebäude, Flurstücksgrenzen.
# Quelle: Hessische Verwaltung für Bodenmanagement und Geoinformation, offene Geobasisdaten. Ergebnis: roh/alkis/<ebene>.pkl
import os, sys, re, time, pickle, subprocess, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
import numpy as np, shapely
from gebiet import *
U = 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs'; Z = os.path.join(os.environ['FULDA_ROH'], 'alkis'); os.makedirs(Z, exist_ok=True)
X0, Y0, X1, Y1 = 544900 - 60, 5597450 - 60, 550500 + 60, 5603850 + 60; SCHRITT = 715
G = '{http://www.opengis.net/gml/3.2}'; EBENEN = {'Nutzung': ('nutzart', 'bez', 'name'), 'GebaeudeBauwerk': ('gebnutzbez', 'funktion', 'anzahlgs', 'name', 'hausnr', 'lagebeztxt'), 'Flurstueck': ('flaeche',)}
def hole(ebene, i, j):
    p = f'{Z}/{ebene}_{i}_{j}.xml'; b = (X0 + i * SCHRITT, Y0 + j * SCHRITT, min(X1, X0 + (i + 1) * SCHRITT), min(Y1, Y0 + (j + 1) * SCHRITT))
    for v in range(4):
        if os.path.exists(p) and open(p, 'rb').read()[-40:].strip().endswith(b'FeatureCollection>'): return p
        subprocess.run(['curl', '-s', '-m', '120', '-G', U] + sum((['--data-urlencode', q] for q in ('SERVICE=WFS', 'VERSION=2.0.0', 'REQUEST=GetFeature', 'TYPENAMES=ave:' + ebene, 'SRSNAME=urn:ogc:def:crs:EPSG::25832', 'BBOX=%d,%d,%d,%d,urn:ogc:def:crs:EPSG::25832' % b)), []) + ['-o', p]); time.sleep(.3 + v * 3)
    print('unvollständig:', p); return p
def ring(e): z = np.array(e.find('.//' + G + 'posList').text.split(), float).reshape(-1, 2); return z
def lies(ebene, dateien):
    aus = {}
    for p in dateien:
        for m in ET.parse(p).getroot().iter('{http://www.opengis.net/wfs/2.0}member'):
            o = m[0]; k = o.get(G + 'id')
            if k in aus: continue
            fl = [shapely.Polygon(ring(q.find(G + 'exterior')), [ring(r) for r in q.findall(G + 'interior')]) for q in o.iter(G + 'Polygon')]
            if not fl: continue
            g = shapely.make_valid(shapely.unary_union(fl) if len(fl) > 1 else fl[0]); aus[k] = (g, {re.sub('{.*}', '', c.tag): c.text for c in o if c.text and c.text.strip() and len(c) == 0})
    return aus
if __name__ == '__main__':
    nx, ny = int(np.ceil((X1 - X0) / SCHRITT)), int(np.ceil((Y1 - Y0) / SCHRITT)); t = time.time()
    for ebene in EBENEN:
        with ThreadPoolExecutor(3) as ex: d = list(ex.map(lambda q: hole(ebene, *q), [(i, j) for i in range(nx) for j in range(ny)]))
        a = lies(ebene, d); pickle.dump(a, open(f'{Z}/{ebene}.pkl', 'wb')); print(ebene, len(a), 'Objekte', round(time.time() - t), 's', flush=True)
