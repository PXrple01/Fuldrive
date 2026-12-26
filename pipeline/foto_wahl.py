# Welches Straßenfoto zeigt welche Hauswand am besten? Wählt möglichst wenige Fotos aus, die möglichst viele Wände gut zeigen.
# Ergebnis: zwischen/foto_wahl.json  { fotos: [id …], waende: { nr der Fassade: [[foto-nr, güte] …] } }
import json, os, sys, numpy as np
from collections import defaultdict
from scipy.spatial import cKDTree
from gebiet import ZWISCHEN, ROH, LINKS, UNTEN, OBEN, RAND
WEIT = 34
fa = [f for f in json.load(open(ZWISCHEN / 'fassaden.json')) if not f.get('gaube')]; fo = json.load(open(ROH / 'pano' / 'alle.json'))
lage = json.load(open(ZWISCHEN / 'foto_lage.json')) if (ZWISCHEN / 'foto_lage.json').exists() and 'neu' not in sys.argv else None       # zweiter Durchgang: nur die geladenen, genau eingepassten Fotos
ids = [k for k, v in fo.items() if v['fov'] == 360 and v['az'] is not None and (lage is None or k in lage and lage[k][4] < 6.5)]; P = np.array([(fo[k]['x'], fo[k]['y']) if lage is None else lage[k][:2] for k in ids])
haus = np.load(ZWISCHEN / 'hausmaske.npy', mmap_mode='r') > 0; dom, dgm = np.load(ZWISCHEN / 'dom1.npy', mmap_mode='r'), np.load(ZWISCHEN / 'dgm1.npy', mmap_mode='r'); hoch = np.asarray(dom) - np.asarray(dgm)
def raster(a, x, y): return a[np.clip((OBEN + RAND - y).astype(int), 0, a.shape[0] - 1), np.clip((x - LINKS + RAND).astype(int), 0, a.shape[1] - 1)]
A = np.array([(f['x'], f['y'], f['nx'], f['ny'], f['b'], f['t'], f['verdeckt'], f['weg']) for f in fa]); r = np.c_[-A[:, 3], A[:, 2]]; C = A[:, :2] + r * A[:, 4:5] / 2 + A[:, 2:4] * .15
gut = (A[:, 4] >= 2.2) & (A[:, 5] >= 2.3) & (A[:, 6] < .7); nr = np.nonzero(gut)[0]; print(len(fa), 'Wände,', len(nr), 'brauchbar')
baum = cKDTree(P); nah = baum.query_ball_point(C[nr], WEIT, workers=4); I = np.repeat(nr, [len(q) for q in nah]); J = np.concatenate([np.array(q, int) for q in nah if q]); print(len(I), 'Paare')
d = P[J] - C[I]; l = np.hypot(*d.T); c = (d * A[I, 2:4]).sum(1) / l; m = (c > .34) & (l > 3); I, J, d, l, c = I[m], J[m], d[m], l[m], c[m]
frei = np.zeros(len(I)); baeume = np.zeros(len(I))                 # Sichtlinien zu drei Stellen der Wand
for t in (.2, .5, .8):
    Z = A[I, :2] + r[I] * A[I, 4:5] * t + A[I, 2:4] * 1.3; v = P[J] - Z; k = np.linspace(.0, .94, 24)[:, None, None]; q = Z[None] + v[None] * k; zu = raster(haus, q[..., 0], q[..., 1]); h = raster(hoch, q[..., 0], q[..., 1]); frei += ~zu.any(0); baeume += ((h > 2.2) & ~zu).mean(0)
g = c / np.maximum(l, 6) * 10 * (frei / 3) ** 2 * np.exp(-baeume / 3 * 5); g *= np.where(l < A[I, 5] * .55, .6, 1); m = g > .10; I, J, g = I[m], J[m], g[m]; print(len(np.unique(I)), 'Wände sichtbar')
if lage:                                          # je Wand einfach die drei besten Fotos
    o = np.lexsort((-g, I)); I, J, g = I[o], J[o], g[o]; erst = np.r_[True, I[1:] != I[:-1]]; rang = np.arange(len(I)) - np.maximum.accumulate(np.where(erst, np.arange(len(I)), 0)); aus = defaultdict(list); nahe = {}
    for i, j, w in zip(I, J, g):
        q = aus[int(i)]
        if len(q) < 3 and w > .55 * (q[0][1] if q else 0) and all(np.hypot(*(P[j] - P[k])) > 2.5 for k, _ in q): q.append([int(j), round(float(w), 3)])
    json.dump(dict(fotos=ids, waende=aus), open(ZWISCHEN / 'foto_wahl2.json', 'w')); print(len(aus), 'Wände mit Foto,', len({fa[i]['id'] for i in aus}), 'Häuser'); sys.exit()
best = np.zeros(len(fa)); np.maximum.at(best, I, g); ok = g >= best[I] * .62; I, J, g = I[ok], J[ok], g[ok]; wert = np.minimum(A[:, 4], 25) ** .5 * np.where(A[:, 7] < 14, 1.6, 1)
je = defaultdict(list); [je[j].append(k) for k, j in enumerate(J)]; offen = np.zeros(len(fa), bool); offen[np.unique(I)] = True; wahl = []; import heapq
def nutzen(j): return sum(wert[I[k]] * g[k] / best[I[k]] for k in je[j] if offen[I[k]])
H = [(-nutzen(j), j) for j in je]; heapq.heapify(H)
while H:
    n, j = heapq.heappop(H); w = nutzen(j)
    if w < 1.2: continue
    if H and -w > H[0][0]: heapq.heappush(H, (-w, j)); continue
    wahl.append(j)
    for k in je[j]: offen[I[k]] = False
print(len(wahl), 'Fotos,', int(offen.sum()), 'Wände offen'); platz = {j: i for i, j in enumerate(wahl)}; aus = defaultdict(list)
for k in range(len(I)):
    if J[k] in platz: aus[int(I[k])].append([platz[J[k]], round(float(g[k]), 3)])
for v in aus.values(): v.sort(key=lambda q: -q[1]); del v[3:]
json.dump(dict(fotos=[ids[j] for j in wahl], waende=aus), open(ZWISCHEN / 'foto_wahl.json', 'w')); print(len(aus), 'Wände mit Foto')
