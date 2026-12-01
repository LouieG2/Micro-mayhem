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

  /** Map held keys to a car control state. */
  carControls() {
    const left = this.down('KeyA', 'ArrowLeft');
    const right = this.down('KeyD', 'ArrowRight');
    return {
      throttle: this.down('KeyW', 'ArrowUp') ? 1 : 0,
      brake: this.down('KeyS', 'ArrowDown') ? 1 : 0,
      steer: (left ? 1 : 0) - (right ? 1 : 0), // +1 = left
      handbrake: this.down('Space'),
    };
  }
}
