// Geräusche. Alle werden live im Browser erzeugt (Web Audio), es gibt keine Tondateien.
const GAENGE = [0, 5.5, 11.5, 19, 28, 39, 60];

export class Ton {
  constructor() { this.laut = true; this.k = null; }

  start() {                                       // darf erst nach einem Klick beginnen, so verlangt es der Browser
    if (this.k) { this.k.resume(); return; }
    const K = window.AudioContext || window.webkitAudioContext; if (!K) return;
    const k = this.k = new K(), haupt = this.haupt = k.createGain(); haupt.gain.value = this.laut ? .8 : 0;
    const presse = k.createDynamicsCompressor(); haupt.connect(presse); presse.connect(k.destination);
    const n = k.sampleRate * 2, r = this.rauschen = k.createBuffer(1, n, k.sampleRate), d = r.getChannelData(0); let b = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = b * .72 + w * .28; d[i] = b * 1.6; }
    const schleife = (typ, f, q) => { const s = k.createBufferSource(); s.buffer = r; s.loop = true; const x = k.createBiquadFilter(); x.type = typ; x.frequency.value = f; x.Q.value = q; const g = k.createGain(); g.gain.value = 0; s.connect(x); x.connect(g); g.connect(haupt); s.start(); return { f: x.frequency, g: g.gain, s }; };
    this.wind = schleife('lowpass', 420, .3); this.reifen = schleife('bandpass', 1150, 3.2); this.rollen = schleife('lowpass', 260, .5);
    // Motor: drei Töne, die mit der Drehzahl steigen, durch einen dämpfenden Filter
    const filter = k.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 300; filter.Q.value = 1.1; const g = k.createGain(); g.gain.value = 0; filter.connect(g); g.connect(haupt);
    const toene = [['sawtooth', .5, .55], ['square', .25, .30], ['triangle', 1.01, .35]].map(([typ, mal, l]) => { const o = k.createOscillator(), h = k.createGain(); o.type = typ; h.gain.value = l; o.connect(h); h.connect(filter); o.start(); return [o.frequency, mal]; });
    this.motorTeile = { filter: filter.frequency, g: g.gain, toene }; this.dreh = .2; this.gang = 1;
    const hg = this.hupeG = k.createGain(); hg.gain.value = 0; hg.connect(haupt); for (const f of [415, 523]) { const o = k.createOscillator(); o.type = 'square'; o.frequency.value = f; const x = k.createBiquadFilter(); x.type = 'lowpass'; x.frequency.value = 1900; o.connect(x); x.connect(hg); o.start(); }
  }

  um() { this.laut = !this.laut; if (this.haupt) this.haupt.gain.setTargetAtTime(this.laut ? .8 : 0, this.k.currentTime, .05); return this.laut; }
  still() { if (!this.k) return; const t = this.k.currentTime; for (const g of [this.wind.g, this.reifen.g, this.rollen.g, this.motorTeile.g, this.hupeG.gain]) g.setTargetAtTime(0, t, .08); }

  // jede Runde: v = Tempo in m/s, gas 0…1, rutscht 0…1
  fahrt(imAuto, v, gas, rutscht, hupe, dt) {
    if (!this.k) return; const t = this.k.currentTime, zu = (p, w, z = .06) => p.setTargetAtTime(w, t, z), m = this.motorTeile, a = Math.abs(v);
    if (imAuto) {
      if (a > GAENGE[this.gang] * .93 && this.gang < 6 && gas > 0) this.gang++; else if (this.gang > 1 && a < GAENGE[this.gang - 1] * .72) this.gang--;
      const ziel = Math.max(.16, .26 + .74 * a / GAENGE[this.gang]) + gas * .05; this.dreh += (Math.min(1.05, ziel) - this.dreh) * Math.min(1, dt * 7);
      const f = 42 + this.dreh * 185; for (const [p, mal] of m.toene) zu(p, f * mal, .03);
      zu(m.filter, 190 + this.dreh * 620 + gas * 520); zu(m.g, .085 + gas * .10 + this.dreh * .03);
    } else zu(m.g, 0, .15);
    zu(this.wind.g, imAuto ? Math.min(.16, a * a * .00016) + .006 : .012, .3); zu(this.wind.f, 380 + a * 16, .3);
    zu(this.rollen.g, imAuto ? Math.min(.20, a * .008) : 0, .1); zu(this.reifen.g, imAuto ? rutscht * .22 : 0, .05); zu(this.reifen.f, 950 + a * 9, .1);
    zu(this.hupeG.gain, hupe ? .10 : 0, .012);
  }

  // kurzer Rausch-Schlag: Grundlage für Schritte, Türen und Stöße
  schlag(frequenz, laut, dauer, typ = 'lowpass', q = .7) {
    if (!this.k || !this.laut) return; const k = this.k, t = k.currentTime, s = k.createBufferSource(), f = k.createBiquadFilter(), g = k.createGain();
    s.buffer = this.rauschen; f.type = typ; f.frequency.value = frequenz; f.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(laut, t + .004); g.gain.exponentialRampToValueAtTime(.0001, t + dauer);
    s.connect(f); f.connect(g); g.connect(this.haupt); s.start(t, Math.random() * 1.5, dauer + .02);
  }
  schritt(art, tempo) { if (art === 2) this.schlag(900, .16, .22, 'bandpass'); else this.schlag(art === 1 ? 420 : 780 + Math.random() * 300, .05 + Math.min(.07, tempo * .010), art === 1 ? .11 : .06); }
  knall(s) { s = Math.min(1, s); this.schlag(180, .55 * s + .1, .30 + s * .25); this.schlag(2300, .28 * s, .16 + s * .2, 'bandpass', 1.4); if (s > .35) for (let i = 0; i < 4; i++) setTimeout(() => this.schlag(2600 + Math.random() * 2600, .10 * s, .10, 'bandpass', 5), 50 + i * 55 + Math.random() * 40); }
  tuer() { this.schlag(300, .30, .12); setTimeout(() => this.schlag(150, .42, .16), 45); }
  anlassen() { for (let i = 0; i < 5; i++) setTimeout(() => this.schlag(330, .13, .07), 130 + i * 75); }
  ziel() { if (!this.k || !this.laut) return; const t = this.k.currentTime; [523, 659, 784].forEach((f, i) => { const o = this.k.createOscillator(), g = this.k.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .12); g.gain.linearRampToValueAtTime(.16, t + i * .12 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + i * .12 + .55); o.connect(g); g.connect(this.haupt); o.start(t + i * .12); o.stop(t + i * .12 + .6); }); }
}
