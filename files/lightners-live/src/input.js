// Bindable input. Actions map to KeyboardEvent.code lists, persisted in
// localStorage. Settings captures the next keydown via input.capture.
export const BIND_DEFS = [
  ['laneL', 'GUITAR LEFT'], ['laneR', 'GUITAR RIGHT'],
  ['confirm', 'CONFIRM'], ['cancel', 'CANCEL'],
];
const DEFAULTS = {
  confirm: ['KeyZ', 'Enter'], cancel: ['KeyX', 'ShiftLeft', 'ShiftRight'], menu: ['KeyC', 'ControlLeft', 'ControlRight'],
  left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], esc: ['Escape'],
  laneL: ['KeyZ', 'ArrowLeft'], laneR: ['KeyX', 'ArrowRight'],
};
const savedBinds = (() => { try { return JSON.parse(localStorage.getItem('ll_binds') || '{}'); } catch { return {}; } })(); // drop stale actions (e.g. removed 'dodge')
export const input = {
  held: new Set(), pressedQ: new Set(), capture: null, lastCode: null,
  mouse: { x: -1, y: -1 },
  binds: { ...DEFAULTS, ...Object.fromEntries(Object.entries(savedBinds).filter(([k]) => k in DEFAULTS)) },
  is(set, k) { return (this.binds[k] || []).some(c => set.has(c)); },
  toP(set = this.pressedQ) {
    const p = {};
    for (const k of Object.keys(this.binds)) p[k] = this.is(set, k);
    return p;
  },
  save() { localStorage.setItem('ll_binds', JSON.stringify(this.binds)); },
  reset() { this.binds = { ...DEFAULTS }; this.save(); },
  keyName(code) {
    const SP = {
      ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', ArrowUp: 'UP', ArrowDown: 'DOWN', Enter: 'ENTER', Escape: 'ESC',
      Space: 'SPACE', ShiftLeft: 'LSHIFT', ShiftRight: 'RSHIFT', ControlLeft: 'LCTRL', ControlRight: 'RCTRL',
      BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
      Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Tab: 'TAB', CapsLock: 'CAPS',
    };
    return SP[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'NUM');
  },
  bindList(k) { return (this.binds[k] || []).map(c => this.keyName(c)).join(' / ') || '-'; },
};

export function installKeys(music, onOffset) {
  window.addEventListener('keydown', e => {
    if (Object.values(input.binds).flat().includes(e.code) || input.capture) e.preventDefault();
    if (music.ctx.state !== 'running') music.ctx.resume();
    if (window.__typing) return; // song maker text field owns the keyboard
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      music.userOffset += e.code === 'BracketLeft' ? -5 : 5;
      localStorage.setItem('ll_offset', music.userOffset);
      onOffset?.();
    }
    if (e.repeat) return;
    if (input.capture) { input.lastCode = e.code; return; } // settings picks it up next step
    input.held.add(e.code); input.pressedQ.add(e.code);
  });
  window.addEventListener('keyup', e => input.held.delete(e.code));
  window.addEventListener('blur', () => input.held.clear());
}
