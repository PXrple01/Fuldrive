"""Materialien für Boden, Wände und Dächer. Die Vorlagen stammen von ambientCG.com (CC0, frei nutzbar).

Jede Vorlage wird so umgerechnet, dass nur noch Struktur übrig bleibt (Mittelwert 1). Die Farbe kommt getrennt dazu. So kann dasselbe
Pflaster grau, rot oder beige sein und bleibt trotzdem scharf.  Ergebnis: zusammengefasst in stoffe.bin (Struktur), stoffe_klein.bin (für Handys) und relief.bin

  python3 material.py            alle Bilder bauen
  python3 material.py platten    nur diese Schicht neu bauen"""
import io, json, sys, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
from gebiet import ROH, WEB, ZWISCHEN

SPIELRAUM = .35                 # so hell wird der Mittelwert gespeichert (Reserve für helle Stellen)
# Schicht: Name → (Vorlage, Größe eines Bildes in Metern, Relief, Glanz)
S = dict(
    strasse=("Asphalt031", 2.1, 1.0, .11), strasse_neu=("Road012A", 3.6, .7, .22), flicken=("Road015B", 6.0, .7, .20), gehasphalt=("Asphalt024A", 1.8, .8, .10),
    pflaster=("PavingStones015", 1.2, 1.0, .10), pflaster_alt=("PavingStones037", 1.2, 1.0, .08), platten=("eigen:platten", 2.4, 1.0, .10), doppelt=("PavingStones099", 2.2, 1.0, .10),
    bogen=("PavingStones151", 3.0, 1.0, .10), kopfstein=("PavingStones070", 1.9, 1.0, .12), kleinstein=("PavingStones046", 1.5, 1.0, .12), grossplatte=("PavingStones133", 1.6, 1.0, .10),
    quadrat=("PavingStones038", 1.28, 1.0, .10), betonplatte=("PavingStones136", 1.6, 1.0, .10), beton=("Concrete034", 2.5, .7, .12), waschbeton=("Concrete037", 1.2, .8, .06),
    split=("Gravel036S", 1.6, 1.0, .04), kies=("Gravel022", 1.4, 1.2, .06), schotter=("Gravel043", 2.2, 1.6, .05), rasen=("Grass004", 1.7, 1.2, .05), wiese=("Moss001", 1.5, 1.2, .04),
    laub=("ScatteredLeaves009", 2.2, 1.2, .04), acker=("Ground103", 2.4, 1.3, .03), erde=("Ground062L", 2.0, 1.0, .03), mulch=("Ground082L", 1.6, 1.2, .03), sand=("Ground080", 1.8, 1.0, .03),
    noppen=("TactilePaving002", 1.2, 1.0, .10), rippen=("TactilePaving004", 1.5, 1.0, .10), granit=("Granite002B", .9, .5, .14), rasengitter=("Ground075", 1.8, 1.0, .05), holz=("Planks037A", 2.0, 1.0, .10), gitter=("MetalWalkway006", 1.2, 1.0, .5),
    # Wände und Dächer
    putz=("Plaster001", 2.5, .8, .03), putz_rau=("Plaster003", 2.0, .9, .03), quader=("Bricks103", 3.2, .8, .04), bruchstein=("Bricks084", 3.0, 1.0, .03), sandstein=("Bricks105", 3.4, .8, .04), klinker=("Bricks101", 1.6, 1.0, .05), backstein=("Bricks085", 2.0, 1.0, .05),
    mauer=("Bricks108A", 2.6, 1.0, .03), wellblech=("CorrugatedSteel005", 2.5, 1.0, .35), bretter=("WoodSiding008", 2.5, 1.0, .06), rinde=("Bark007", 1.0, 1.2, .02), fels=("Rock023", 3.0, 1.2, .04),
    ziegel=("RoofingTiles014A", 3.0, 1.2, .08), ziegel_neu=("RoofingTiles012A", 3.0, 1.2, .14), ziegel_grau=("RoofingTiles013A", 3.0, 1.2, .16), biber=("RoofingTiles002", 1.6, 1.2, .12), schiefer=("RoofingTiles003", 1.7, 1.1, .20), schiefer_rund=("RoofingTiles004", 2.0, 1.1, .20))
SCHICHT = {n: i for i, n in enumerate(S)}
# Bodenmaterial: Name → (Schicht, übliche Farbe als sRGB, Untergrund für Geräusche/Haftung: 1 Asphalt, 2 Pflaster, 3 Grün, 4 Wasser, 5 lose)
B = dict(
    nichts=("beton", (120, 120, 118), 1),
    asphalt=("strasse", (112, 112, 113), 1), asphalt_neu=("strasse_neu", (88, 88, 91), 1), flicken=("flicken", (108, 108, 109), 1), gehasphalt=("gehasphalt", (128, 127, 126), 1), pflaster=("pflaster", (150, 147, 142), 2), pflaster_rot=("pflaster", (150, 104, 88), 2),
    pflaster_alt=("pflaster_alt", (160, 158, 154), 2), platten=("platten", (160, 158, 153), 2), doppelt=("doppelt", (146, 144, 139), 2), kleinstein=("kleinstein", (140, 137, 132), 2), bogen=("bogen", (132, 127, 122), 2), kopfstein=("kopfstein", (128, 122, 117), 2),
    grossplatte=("grossplatte", (134, 96, 80), 2), quadrat=("quadrat", (150, 147, 142), 2), betonplatte=("betonplatte", (172, 168, 158), 2), beton=("beton", (178, 173, 163), 1), waschbeton=("waschbeton", (158, 152, 143), 2), split=("split", (170, 158, 138), 5), kies=("kies", (150, 144, 134), 5),
    schotter=("schotter", (122, 112, 104), 5), rasen=("rasen", (98, 118, 60), 3), wiese=("wiese", (112, 124, 66), 3), waldboden=("laub", (96, 88, 58), 3), gebuesch=("laub", (84, 92, 52), 3), acker=("acker", (134, 112, 84), 3), erde=("erde", (140, 116, 88), 5), mulch=("mulch", (98, 66, 46), 5),
    sand=("sand", (206, 186, 146), 5), tartan=("waschbeton", (164, 74, 60), 2), asche=("waschbeton", (178, 100, 72), 5), kunstrasen=("rasen", (62, 112, 56), 3), noppen=("noppen", (208, 206, 198), 2), rippen=("rippen", (208, 206, 198), 2), bord=("granit", (166, 163, 156), 2), rinne=("quadrat", (140, 138, 133), 2),
    rasengitter=("rasengitter", (124, 134, 92), 3), holz=("holz", (120, 96, 74), 2), gitter=("gitter", (110, 114, 120), 2), wasser=("beton", (70, 84, 78), 4), kunststoff=("waschbeton", (92, 130, 150), 2))
M = {n: i for i, n in enumerate(B)}; NAMEN = list(B)
lin = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - .055)


def bild(z, wort):
    n = [q for q in z.namelist() if wort in q and q.lower().endswith((".jpg", ".png"))]
    return np.asarray(Image.open(io.BytesIO(z.read(n[0]))).convert("RGB"), np.float32) / 255 if n else None


def rausch(n, fein, saat):
    """Weiches, nahtlos wiederholbares Rauschen (Mittel 0, Streuung 1); fein = Größe der Flecken in Bildpunkten"""
    r = np.fft.fft2(np.random.default_rng(saat).normal(size=(n, n))); f = np.fft.fftfreq(n); r *= np.exp(-2 * (np.pi * fein) ** 2 * (f[None] ** 2 + f[:, None] ** 2)); r = np.fft.ifft2(r).real
    return (r - r.mean()) / r.std()


def eigen_platten(n=1024, meter=2.4, zahl=6, fuge=.006):
    """Betonplatten 40 x 40 cm mit schmalen Fugen: jede Platte etwas anders hell, feine Körnung, abgenutzte Kanten. Gibt Farbe, Relief und Schattigkeit"""
    p = (np.arange(n) + .5) / n * meter; g = meter / zahl; d = np.minimum(p % g, g - p % g); D = np.minimum(d[None], d[:, None]); k = (p // g).astype(int); w = np.random.default_rng(5)
    ton = w.normal(1, .045, (zahl, zahl))[k[:, None], k[None]]; warm = w.normal(0, .012, (zahl, zahl))[k[:, None], k[None]]
    korn = 1 + .040 * rausch(n, .7, 1) + .035 * rausch(n, 2.2, 2) + .035 * rausch(n, 22, 3); punkte = np.clip(rausch(n, 1.0, 4) - 2.1, 0, 1) * .5; loch = np.clip(-rausch(n, 1.1, 6) - 2.4, 0, 1) * .55
    h = ton * korn * (1 + punkte - loch) * (1 - .10 * np.exp(-((D - .010) / .008) ** 2) * (1 + .5 * rausch(n, 9, 7))); zu = np.clip((D - fuge / 2) / (meter / n) + .5, 0, 1); breite = np.clip((fuge / 2 - D) / (meter / n) + .5, 0, 1)
    schmutz = .40 + .06 * rausch(n, 5, 8); h = h * zu + schmutz * breite * (1 - zu) + h * (1 - zu) * (1 - breite); f = np.clip(np.dstack([h * (1 + warm), h, h * (1 - warm)]), .02, 2.5) * .38
    hoehe = np.minimum(D, .009) * .55 + .00022 * rausch(n, 1.0, 1) + .00025 * rausch(n, 2.4, 2) - loch * .0008; e = meter / n; nx = (np.roll(hoehe, 1, 1) - np.roll(hoehe, -1, 1)) / (2 * e); ny = (np.roll(hoehe, -1, 0) - np.roll(hoehe, 1, 0)) / (2 * e)
    l = np.sqrt(nx * nx + ny * ny + 1); return f.astype(np.float32), (np.dstack([nx / l, ny / l, 1 / l]) * .5 + .5).astype(np.float32), np.clip(.62 + .38 * np.clip(D / .012, 0, 1), 0, 1).astype(np.float32)


EIGEN = {"eigen:platten": eigen_platten}


def mach(a):
    i, name = a; q = S[name][0]; eigen = EIGEN[q]() if q in EIGEN else None; z = None if eigen else zipfile.ZipFile(ROH / "mat" / "zip" / f"{q}.zip"); f = eigen[0] if eigen else lin(bild(z, "_Color")); f = np.tile(f, (max(1, f.shape[1] // f.shape[0]), 1, 1)) if f.shape[0] < f.shape[1] else f
    gross = np.asarray(Image.fromarray((np.clip(srgb(f / f.mean((0, 1)) * .4), 0, 1) * 255).astype(np.uint8)).resize((16, 16), Image.BOX).resize(f.shape[1::-1], Image.BICUBIC), np.float32) / 255
    r = f / f.mean((0, 1)); g = lin(gross) / .4; r = r / np.clip(g, .4, 2) ** .55; r /= r.mean((0, 1))                    # große Flecken dämpfen, sonst sieht man die Wiederholung
    d = ZWISCHEN / "material"; d.mkdir(parents=True, exist_ok=True); aus = Image.fromarray((np.clip(srgb(r * SPIELRAUM), 0, 1) * 255).round().astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
    aus.save(d / f"{i}.webp", quality=74, method=6); aus.resize((512, 512), Image.LANCZOS).save(d / f"{i}k.webp", quality=76, method=6)
    if eigen: n, ao, ho = eigen[1], eigen[2], None
    else: n = bild(z, "_NormalGL"); ao = bild(z, "_AmbientOcclusion"); ho = bild(z, "_Displacement"); n = np.full_like(r, .5) if n is None else n; ao = np.ones(n.shape[:2], np.float32) if ao is None else ao[..., 0]
    if n.shape[0] < n.shape[1]: n, ao = np.tile(n, (2, 1, 1)), np.tile(ao, (2, 1)); ho = np.tile(ho, (2, 1, 1)) if ho is not None else None
    k = np.dstack([n[..., 0], n[..., 1], ao]); Image.fromarray((k * 255).round().astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(d / f"{i}n.webp", quality=80, method=6)
    return i, name, [round(float(v)) for v in srgb(f.mean((0, 1))) * 255], [p.stat().st_size for p in (d / f"{i}.webp", d / f"{i}k.webp", d / f"{i}n.webp")]


if __name__ == "__main__":
    nur = sys.argv[1:]
    with ProcessPoolExecutor(4) as ex: e = list(ex.map(mach, [(i, n) for n, i in SCHICHT.items() if not nur or n in nur]))        # python3 material.py platten  baut nur diese Schicht neu
    for i, n, f, g in e: print("%2d %-14s mittlere Farbe %s  %s KB" % (i, n, f, [round(q / 1024) for q in g]))
    for datei, art in (("stoffe", ""), ("stoffe_klein", "k"), ("relief", "n")):
        t = [(ZWISCHEN / "material" / f"{i}{art}.webp").read_bytes() for i in range(len(S))]; (WEB / f"{datei}.bin").write_bytes(np.array([len(t), *map(len, t)], "<u4").tobytes() + b"".join(t))
    (WEB / "material.json").write_text(json.dumps(dict(spielraum=SPIELRAUM, schichten=[[S[n][1], S[n][2], S[n][3]] for n in S], boden=[[SCHICHT[b[0]], b[2]] for b in B.values()], namen=NAMEN, lagen=list(S)), separators=(",", ":")))
    print("zusammen: %.1f MB groß, %.1f MB klein, %.1f MB Relief" % tuple(sum(q[3][k] for q in e) / 1e6 for k in range(3)))
