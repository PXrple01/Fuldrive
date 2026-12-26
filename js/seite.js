// Start der Seite: laden, Startbild, Menü, Stadtplan und die Hauptschleife.
import { Welt } from './welt.js';
import { Eingabe } from './eingabe.js';
import { Ton } from './ton.js';
import { Spiel, ORTE, ZOB } from './spiel.js';

const $ = (id) => document.getElementById(id), seite = document.body;
const finger = matchMedia('(pointer: coarse)').matches, handy = finger && Math.min(screen.width, screen.height) < 900;
const merke = { lies: (k) => { try { return localStorage.getItem('fulda3d.' + k); } catch { return null; } }, schreibe: (k, v) => { try { localStorage.setItem('fulda3d.' + k, v); } catch { /* Speicher nicht erlaubt */ } } };
let zustand = 'laden', begonnen = false, zurueck = null, spiel = null, letzteMeldung = 0;
if (finger) seite.dataset.finger = '';

const setze = (z) => { zustand = seite.dataset.zustand = z; $('karte').hidden = z !== 'karte'; eingabe.aktiv = z === 'spiel'; if (z !== 'spiel') { eingabe.loslassen(); eingabe.freigeben(); ton.still(); } };

const eingabe = new Eingabe($('bild'), $('stick')), ton = new Ton();
if (merke.lies('stumm')) { ton.laut = false; seite.dataset.stumm = ''; }

// ---------- Was das Spiel auf der Seite anzeigen darf ----------
const teilSchild = document.querySelector('#schilder .teil'), strassenSchild = document.querySelector('#schilder .strasse'), tempoZahl = document.querySelector('#tempo b');
const text = (el, t) => { if (el.textContent !== t) el.textContent = t; el.hidden = !t; };
const teile = {
  plan: $('plan'), grossePlan: $('karte'),
  tempo: (n) => { const t = String(n); if (tempoZahl.textContent !== t) tempoZahl.textContent = t; },
  schild: (strasse, teil) => { text(strassenSchild, strasse || ''); text(teilSchild, teil || ''); },
  hinweis: (h) => { $('hinweis').hidden = !h; if (h) { const t = $('hinweis').lastElementChild; if (t.textContent !== h) t.textContent = h; } },
  leben: (n) => { const l = $('leben'); l.hidden = n >= 100; l.firstElementChild.style.width = n + '%'; l.toggleAttribute('data-wenig', n < 35); },
  ohnmacht: (an) => { $('ohnmacht').classList.toggle('da', an); },
  wechsel: (imAuto) => { seite.toggleAttribute('data-auto', imAuto); if (imAuto && !merke.lies('gefahren')) { merke.schreibe('gefahren', 1); teile.melde(finger ? 'Links lenken, rechts Gas und Bremse' : 'W Gas, S Bremse, A und D lenken, Leertaste Handbremse', 5500); } },
  melde: (t, ms = 2600) => { const m = $('meldung'); m.textContent = t; m.classList.add('da'); clearTimeout(letzteMeldung); letzteMeldung = setTimeout(() => m.classList.remove('da'), ms); },
  zielGesetzt: (z, laenge) => { $('zielknoepfe').hidden = !z; $('zieltext').textContent = !z ? 'Tippe auf den Plan, um ein Ziel zu setzen.' : laenge ? `${z.name}: ${laenge < 950 ? Math.round(laenge / 10) * 10 + ' m' : (laenge / 1000).toFixed(1).replace('.', ',') + ' km'} auf der Straße` : z.name; },
};

// ---------- Knöpfe ----------
const oeffneKarte = () => { const o = spiel.ort; spiel.gross.x = o.x; spiel.gross.y = o.y; setze('karte'); spiel.zeigePlan(); };
const TUN = {
  los: () => { ton.start(); if (!begonnen) { spiel.beginne(); if (zurueck) spiel.springe(zurueck.x, zurueck.y); setTimeout(() => teile.melde(finger ? 'Links schieben: laufen. Rechts wischen: umsehen' : 'W A S D laufen, Maus umsehen, am Auto E drücken', 6500), 500); begonnen = true; } $('los').textContent = 'Weiterspielen'; setze('spiel'); eingabe.fangen(); },
  pause: () => { setze('pause'); $('los').focus({ preventScroll: true }); },
  karte: oeffneKarte, weiter: () => { setze('spiel'); eingabe.fangen(); },
  ton: () => { ton.start(); const an = ton.um(); seite.toggleAttribute('data-stumm', !an); merke.schreibe('stumm', an ? '' : 1); },
  steuerung: () => $('steuerung').showModal(), quellen: () => $('quellen').showModal(),
  hin: () => { const z = spiel.ziel; if (!z) return; spiel.loescheZiel(); spiel.springe(z.x, z.y); setze('spiel'); eingabe.fangen(); }, zielweg: () => spiel.loescheZiel(),
};
document.addEventListener('click', (e) => { const k = e.target.closest?.('[data-tu]'); if (k) { TUN[k.dataset.tu](); if (zustand === 'spiel') k.blur(); } const z = e.target.closest?.('[data-zoom]'); if (z) spiel.gross.zoom(+z.dataset.zoom); });
$('plan').addEventListener('click', oeffneKarte);
for (const k of document.querySelectorAll('[data-taste]')) eingabe.knopf(k, k.dataset.taste);
eingabe.knopf($('hinweis'), 'KeyE');
addEventListener('keydown', (e) => {
  if (e.repeat || !spiel) return;
  if (zustand === 'spiel' && e.code === 'KeyM') oeffneKarte(); else if (zustand === 'karte' && (e.code === 'KeyM' || e.code === 'Escape')) TUN.weiter();
  else if (zustand === 'spiel' && (e.code === 'Escape' || e.code === 'KeyP')) TUN.pause(); else if (zustand === 'pause' && e.code === 'Escape' && !document.querySelector('dialog[open]')) TUN.los();
});
// Mauszeiger wieder frei (Escape): Menü zeigen
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && zustand === 'spiel' && document.hasFocus()) TUN.pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && zustand === 'spiel') TUN.pause(); });
addEventListener('resize', () => welt.groesse());

document.querySelector('#karte .orte').replaceChildren(...ORTE.map((o) => { const k = document.createElement('button'); k.type = 'button'; k.textContent = o.name; k.onclick = () => { spiel.gross.x = o.x; spiel.gross.y = o.y; spiel.gross.mpp = Math.min(spiel.gross.mpp, 2); spiel.setzeZiel(o.x, o.y); }; return k; }));

// ---------- Bildschärfe an die Grafikkarte anpassen ----------
// Ruckelt es, werden etwas weniger Bildpunkte gerechnet. An der Stadt selbst ändert sich nichts.
const schaerfe = { summe: 0, zahl: 0, gut: 0, versuche: 2, max: Math.min(devicePixelRatio || 1, handy ? 1.8 : 2) };
const passeAn = (dt) => {
  if (dt > .2) return; schaerfe.summe += dt; if (++schaerfe.zahl < 50) return;
  const mittel = schaerfe.summe / schaerfe.zahl; schaerfe.summe = schaerfe.zahl = 0;
  if (mittel > 1 / 40 && welt.pixel > .55) { welt.pixel = Math.max(.55, welt.pixel * (mittel > 1 / 22 ? .72 : .86)); welt.groesse(); schaerfe.gut = 0; }
  else if (mittel < 1 / 55) { if (++schaerfe.gut > 14 && schaerfe.versuche && welt.pixel < schaerfe.max) { schaerfe.versuche--; schaerfe.gut = 0; welt.pixel = Math.min(schaerfe.max, welt.pixel * 1.16); welt.groesse(); } } else schaerfe.gut = 0;
};

// ---------- Los geht's ----------
const striche = document.querySelector('.striche'); striche.replaceChildren(...Array.from({ length: 14 }, () => document.createElement('i')));
const fortschritt = (a, da, gesamt) => { [...striche.children].forEach((s, i, l) => s.classList.toggle('voll', i < a * l.length)); $('lade').setAttribute('aria-valuenow', Math.round(a * 100)); $('ladezahl').textContent = a < 1 ? `(${(da / 1e6).toFixed(0)} von ${(gesamt / 1e6).toFixed(0)} MB)` : '– fast fertig'; };
let welt;
try {
  const px = innerWidth * innerHeight, dichte = Math.min(schaerfe.max, Math.sqrt((handy ? 1.6e6 : 3.9e6) / px));
  welt = new Welt($('bild'), { handy, schaerfe: Math.max(1, Math.min(dichte, devicePixelRatio || 1)) * (devicePixelRatio < 1 ? devicePixelRatio : 1) });
  await welt.lade(fortschritt);
  spiel = new Spiel(welt, eingabe, ton, teile); welt.ladeLeute().then((l) => { const o = spiel.ort; if (begonnen) l.fuelle(o.x, o.y); }).catch((e) => console.error('Menschen:', e)); window.fulda = { welt, spiel, eingabe, ton };        // zum Ausprobieren in der Browser-Konsole
  // Kommt eine neue Fassung der Seite, geht es am selben Ort weiter
  const hot = window.claude?.hot; hot?.snapshot?.(() => (begonnen ? { ...spiel.ort } : null));
  welt.zeichne(.016); setze('titel');
  hot?.ready?.((d) => { if (d && Number.isFinite(d.x)) zurueck = d; });
  let alt = performance.now();
  const runde = (jetzt) => {
    requestAnimationFrame(runde); const roh = (jetzt - alt) / 1000, dt = Math.min(.05, Math.max(.001, roh)); alt = jetzt;
    if (zustand === 'karte' || window.fulda.halt) return;
    if (zustand === 'spiel') spiel.schritt(dt); else if (zustand === 'titel') spiel.vorschau(dt, ZOB);
    welt.zeichne(dt); passeAn(roh);
  };
  requestAnimationFrame(runde);
} catch (e) {
  console.error(e); $('lade').querySelector('p').textContent = /WebGL|context/i.test(e.message) ? 'Dieser Browser kann leider keine 3D-Grafik anzeigen (WebGL 2 fehlt).' : 'Das Laden hat nicht geklappt. Prüfe die Internetverbindung und lade die Seite neu. (' + e.message + ')';
}
