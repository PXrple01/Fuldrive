// Tastatur, Maus, Finger und Gamepad. Alles landet in denselben Werten, das Spiel fragt nur noch: "Wohin? Wie schnell? Welche Taste?"
const TOT = .16;                                  // kleine Ausschläge am Gamepad ignorieren

export class Eingabe {
  constructor(flaeche, stick) {
    this.flaeche = flaeche; this.tasten = new Set(); this.neu = new Set();
    this.dx = this.dy = this.rad = 0;             // Blickbewegung seit der letzten Abfrage
    this.letzterBlick = -1e9; this.aktiv = false; this.finger = false;
    this.stick = { x: 0, y: 0, an: false }; this.pad = { x: 0, y: 0, gas: 0, bremse: 0 }; this.padAlt = [];

    addEventListener('keydown', (e) => {
      if (!this.aktiv || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!e.repeat) this.neu.add(e.code);
      this.tasten.add(e.code);
      if (/^(Space|Arrow|Tab|Key|Shift)/.test(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.tasten.delete(e.code));
    addEventListener('blur', () => this.loslassen());

    // Maus: Klick fängt den Mauszeiger ein. Geht das nicht, dreht man den Blick bei gedrückter Taste
    flaeche.addEventListener('mousedown', () => { if (this.aktiv) { this.zieht = true; this.fangen(); } });
    addEventListener('mouseup', () => { this.zieht = false; });
    addEventListener('mousemove', (e) => { if (this.aktiv && (document.pointerLockElement === flaeche || this.zieht)) this.blicken(e.movementX, e.movementY, .0024); });
    flaeche.addEventListener('wheel', (e) => { if (this.aktiv) { this.rad += Math.sign(e.deltaY); e.preventDefault(); } }, { passive: false });
    flaeche.addEventListener('contextmenu', (e) => e.preventDefault());

    // Finger: links steuern, rechts umsehen
    const knauf = stick.querySelector('i'), WEIT = 52; let links = null, rechts = null;
    flaeche.addEventListener('touchstart', (e) => {
      if (!this.aktiv) return; e.preventDefault(); this.finger = true;
      for (const t of e.changedTouches) {
        if (!links && t.clientX < innerWidth * .45) {
          links = { id: t.identifier, x: t.clientX, y: t.clientY }; this.stick.an = true;
          stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; stick.classList.add('an');
        } else if (!rechts) rechts = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }, { passive: false });
    flaeche.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (links && t.identifier === links.id) {
          let x = (t.clientX - links.x) / WEIT, y = (t.clientY - links.y) / WEIT; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
          this.stick.x = x; this.stick.y = y; knauf.style.transform = `translate(${x * WEIT}px, ${y * WEIT}px)`;
        } else if (rechts && t.identifier === rechts.id) { this.blicken(t.clientX - rechts.x, t.clientY - rechts.y, .0052); rechts.x = t.clientX; rechts.y = t.clientY; }
      }
    }, { passive: false });
    const ende = (e) => {
      for (const t of e.changedTouches) {
        if (links && t.identifier === links.id) { links = null; Object.assign(this.stick, { x: 0, y: 0, an: false }); knauf.style.transform = ''; stick.classList.remove('an'); stick.style.left = stick.style.top = ''; }
        if (rechts && t.identifier === rechts.id) rechts = null;
      }
    };
    flaeche.addEventListener('touchend', ende); flaeche.addEventListener('touchcancel', ende);
  }

  // Knöpfe auf dem Bildschirm tun so, als wären sie Tasten
  knopf(el, taste) {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); this.tasten.add(taste); this.neu.add(taste); el.classList.add('gedrueckt'); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, () => { this.tasten.delete(taste); el.classList.remove('gedrueckt'); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  fangen() { if (!this.finger && document.pointerLockElement !== this.flaeche) { try { this.flaeche.requestPointerLock()?.catch?.(() => {}); } catch { /* geht hier nicht, dann eben mit Ziehen */ } } }
  freigeben() { if (document.pointerLockElement) document.exitPointerLock(); }
  blicken(x, y, mal) { this.dx += x * mal; this.dy += y * mal; if (Math.abs(x) + Math.abs(y) > .5) this.letzterBlick = performance.now(); }
  loslassen() { this.tasten.clear(); this.neu.clear(); this.zieht = false; }

  gamepad(dt) {
    let g = null; try { g = [...navigator.getGamepads()].find(Boolean); } catch { /* nicht erlaubt */ }
    if (!g) return;
    const a = (i) => { const v = g.axes[i] || 0; return Math.abs(v) < TOT ? 0 : (v - Math.sign(v) * TOT) / (1 - TOT); }, k = (i) => g.buttons[i]?.value || 0;
    Object.assign(this.pad, { x: a(0), y: a(1), gas: k(7), bremse: k(6) });
    if (a(2) || a(3)) this.blicken(a(2) * dt * 1100, a(3) * dt * 700, .0024);
    [[0, 'Space'], [3, 'KeyE'], [2, 'KeyH'], [9, 'Escape'], [8, 'KeyM'], [10, 'ShiftLeft'], [1, 'ShiftLeft']].forEach(([i, t]) => {
      const an = k(i) > .5, alt = this.padAlt[i];
      if (an && !alt) { this.neu.add(t); this.tasten.add(t); } else if (!an && alt) this.tasten.delete(t);
      this.padAlt[i] = an;
    });
  }

  nimm(taste) { return this.neu.delete(taste); }  // wurde die Taste gerade gedrückt?
  an(...t) { return t.some((k) => this.tasten.has(k)) ? 1 : 0; }
  // zu Fuß: nach vorn und nach rechts, jeweils -1 bis 1
  get gehen() {
    const v = this.an('KeyW', 'ArrowUp') - this.an('KeyS', 'ArrowDown') - this.stick.y - this.pad.y, s = this.an('KeyD', 'ArrowRight') - this.an('KeyA', 'ArrowLeft') + this.stick.x + this.pad.x, l = Math.max(1, Math.hypot(v, s));
    return { vor: v / l, seit: s / l, voll: this.stick.an ? Math.hypot(this.stick.x, this.stick.y) > .93 : false, weich: this.stick.an || Math.abs(this.pad.x) + Math.abs(this.pad.y) > 0 };
  }
  // im Auto
  get fahren() {
    return { gas: Math.max(this.an('KeyW', 'ArrowUp'), this.pad.gas), bremse: Math.max(this.an('KeyS', 'ArrowDown'), this.pad.bremse), hand: !!this.an('Space'),
      lenk: Math.max(-1, Math.min(1, this.an('KeyA', 'ArrowLeft') - this.an('KeyD', 'ArrowRight') - this.stick.x - this.pad.x)) };
  }
}
