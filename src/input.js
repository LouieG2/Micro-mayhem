// Keyboard input. Tracks held keys (by physical code so layout doesn't
// matter) plus a queue of fresh presses for one-shot actions.

const GAME_CODES = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  'ShiftLeft', 'ShiftRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
]);

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    this.listeners = [];
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (GAME_CODES.has(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) {
        this.pressed.add(e.code);
        for (const l of this.listeners) l(e.code, e);
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Register a callback fired on every fresh key press (for menus). */
  onPress(fn) {
    this.listeners.push(fn);
  }

  down(...codes) {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  /** True once per physical key press, until consumed. */
  consume(...codes) {
    for (const c of codes) {
      if (this.pressed.has(c)) {
        this.pressed.delete(c);
        return true;
      }
    }
    return false;
  }

  flush() {
    this.pressed.clear();
  }

  /**
   * On-screen touch buttons. Each finger is tracked separately and may slide
   * between buttons (e.g. from left to right steering) without lifting.
   */
  setupTouch(root) {
    this.touch = { left: false, right: false, gas: false, brake: false, drift: false };
    this.touchEnabled = false;
    const fingers = new Map(); // pointerId -> control name
    const buttons = [...root.querySelectorAll('[data-touch]')];
    const refresh = () => {
      for (const k of Object.keys(this.touch)) this.touch[k] = false;
      for (const c of fingers.values()) if (c in this.touch) this.touch[c] = true;
      for (const b of buttons) b.classList.toggle('on', [...fingers.values()].includes(b.dataset.touch));
    };
    const controlAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const b = el && el.closest && el.closest('[data-touch]');
      return b ? b.dataset.touch : null;
    };
    const oneShot = (c) => {
      if (c === 'item') this.pressed.add('ShiftLeft');
      if (c === 'pause') for (const l of this.listeners) l('Escape');
    };
    for (const b of buttons) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const c = b.dataset.touch;
        if (c === 'item' || c === 'pause') { oneShot(c); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 150); return; }
        fingers.set(e.pointerId, c);
        refresh();
      });
    }
    window.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      const c = controlAt(e.clientX, e.clientY);
      // slide between the steering pair, or between gas and brake
      const cur = fingers.get(e.pointerId);
      const pairs = { left: 'right', right: 'left', gas: 'brake', brake: 'gas' };
      if (c && c !== cur && pairs[cur] === c) { fingers.set(e.pointerId, c); refresh(); }
    });
    const end = (e) => {
      if (fingers.delete(e.pointerId)) refresh();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', () => { fingers.clear(); refresh(); });
  }

  /** Map held keys (and touch buttons) to a car control state. */
  carControls() {
    const t = this.touch || {};
    const left = this.down('KeyA', 'ArrowLeft') || t.left;
    const right = this.down('KeyD', 'ArrowRight') || t.right;
    return {
      throttle: this.down('KeyW', 'ArrowUp') || t.gas ? 1 : 0,
      brake: this.down('KeyS', 'ArrowDown') || t.brake ? 1 : 0,
      steer: (left ? 1 : 0) - (right ? 1 : 0), // +1 = left
      handbrake: this.down('Space') || !!t.drift,
    };
  }
}
