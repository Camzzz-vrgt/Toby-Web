// On-screen touch controls. Buttons inject the player's bound key codes into
// input's held/pressed sets, so every scene (menus, pause, gameplay) works
// without per-screen tap handling. Visibility: ll_touch auto|1|0 — auto shows
// when the primary pointer is touch (phones/tablets) or after any real touch
// on a hybrid device. Touchscreen PCs with a mouse report pointer:fine, so
// auto stays hidden on desktop until a finger actually lands.
import { input } from './input.js';
import { drawText, fontReady, textWidth, lineHeight } from './font.js';
import { newCanvas } from './gfx.js';

export const IS_COARSE = matchMedia('(pointer: coarse)').matches;
// [action, face, hAnchor l/r/c, x%, vAnchor t/b/c, y%, w%, h%]
// face: {g:'Z',s:2} = baked DELTARUNE-font glyph, {img:'spr_x'} = sprite file
export const GAME_LAYOUT = [
  ['laneL', { img: 'spr_rhythmgame_button_4' }, 'l', 1.5, 'b', 2, 24, 11],
  ['laneR', { img: 'spr_rhythmgame_button_4' }, 'r', 1.5, 'b', 2, 24, 11],
  ['esc', { g: 'II', s: 2 }, 'c', 0, 't', 1.5, 9, 7],
  ['menu', { g: 'C', s: 2 }, 'r', 1.5, 't', 2, 10, 11],
];
export const MENU_LAYOUT = [
  ['up', { g: '^', s: 2 }, 'l', 14, 'b', 21.5, 9, 9.5],
  ['left', { g: '<', s: 2 }, 'l', 2.5, 'b', 9, 9, 9.5],
  ['down', { g: 'v', s: 2 }, 'l', 14, 'b', 9, 9, 9.5],
  ['right', { g: '>', s: 2 }, 'l', 25.5, 'b', 9, 9, 9.5],
  ['cancel', { g: 'X', s: 2 }, 'r', 14, 'b', 21.5, 10, 11],
  ['confirm', { g: 'Z', s: 2.5 }, 'r', 1.5, 'b', 8, 12, 14],
];
const GAME_SCENES = new Set(['play', 'countdown']);

let music = null, root = null, mode = null, built = null, seen = false;
const touchVal = (k, d) => localStorage.getItem(k) ?? d;
export const touchEnabled = () => {
  const v = touchVal('ll_touch', 'auto');
  return v === '1' || (v === 'auto' && (IS_COARSE || seen));
};
const btnSize = () => +touchVal('ll_touch_size', 1) || 1;
const btnOp = () => +touchVal('ll_touch_op', 0.7) || 0.7;

// bake a glyph in the game's own bitmap font to a data URL (fallback = plain text)
const glyphCache = {};
function glyphUrl(str, s) {
  if (!fontReady('main')) return null; // only cache real bakes — retried on restyle
  const key = str + s;
  if (glyphCache[key]) return glyphCache[key];
  const w = Math.ceil(textWidth('main', str) * s) + 6, h = Math.ceil(lineHeight('main') * s) + 6;
  const cv = newCanvas(w, h), ctx = cv.getContext('2d');
  drawText(ctx, 'main', w / 2, h / 2, str, { halign: 'center', valign: 'middle', xs: s, ys: s, color: '#FFFFFF' });
  return (glyphCache[key] = cv.toDataURL());
}

function press(act, el) {
  const code = (input.binds[act] || [])[0];
  if (!code) return;
  music.ctx.resume();
  input.held.add(code); input.pressedQ.add(code);
  el.classList.add('on');
  if (touchVal('ll_touch_vib', '1') !== '0') navigator.vibrate?.(12);
}
function release(act, el) {
  const code = (input.binds[act] || [])[0];
  if (code) input.held.delete(code);
  el.classList.remove('on');
}

function build(layout) {
  root.textContent = '';
  const k = btnSize();
  for (const [act, face, ha, x, va, y, w, h] of layout) {
    const el = document.createElement('div');
    el.className = 'tb';
    el.style.width = (w * k) + '%'; el.style.height = (h * k) + '%';
    if (face.img) { // real sprite face (the guitar pads)
      el.classList.add('img');
      el.style.backgroundImage = `url(./assets/sprites/${face.img.slice(0, face.img.lastIndexOf('_'))}/${face.img}.png)`;
    } else { // baked DELTARUNE-font glyph, or plain text until fonts load
      const url = glyphUrl(face.g, face.s || 2);
      if (url) { el.classList.add('glyph'); el.style.backgroundImage = `url(${url})`; }
      else { el.textContent = face.g; el.style.fontSize = '18px'; }
    }
    if (ha === 'l') el.style.left = x + '%'; else if (ha === 'r') el.style.right = x + '%';
    else { el.style.left = '50%'; el.style.transform = 'translateX(-50%)'; }
    if (va === 't') el.style.top = y + '%'; else if (va === 'c') el.style.top = '50%';
    else el.style.bottom = y + '%';
    if (va === 'c') el.style.transform = 'translateY(-50%)' + (ha === 'c' ? ' translateX(-50%)' : '');
    el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch {} press(act, el); });
    el.addEventListener('pointerup', e => { e.preventDefault(); release(act, el); });
    el.addEventListener('pointercancel', () => release(act, el));
    el.addEventListener('lostpointercapture', () => release(act, el));
    root.appendChild(el);
  }
  built = layout;
}

function update() {
  if (!root) return;
  const show = touchEnabled() && mode !== 'hidden';
  root.style.display = show ? '' : 'none';
  root.style.setProperty('--op', btnOp());
  if (show) {
    const layout = mode === 'game' ? GAME_LAYOUT : MENU_LAYOUT;
    if (built !== layout || root._k !== btnSize()) { root._k = btnSize(); build(layout); }
  }
}

export function initTouch(m) {
  music = m;
  root = document.getElementById('touch');
  addEventListener('touchstart', () => { if (!seen) { seen = true; update(); } }, { passive: true });
  document.addEventListener('contextmenu', e => { if (touchEnabled()) e.preventDefault(); }); // no long-press callout over buttons
  update();
}
export function setScene(s) {
  // the song maker is driven by taps on its own canvas buttons/lanes
  const m = GAME_SCENES.has(s) ? 'game' : s === 'loadsong' || s === 'maker' || s === 'editor' ? 'hidden' : 'menu';
  if (m !== mode) { mode = m; update(); }
}
export const touchRestyle = () => { built = null; update(); }; // force rebuild (settings changes, fonts finishing)
