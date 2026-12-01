// Settings: rebindable keys + audio options, laid out as cards in the title-screen style.
import { spr, rect, rectOutline } from './gfx.js';
import { drawText, textWidth } from './font.js';
import { ribbon, panel, pill, heading, inRect, UI, ACCENT_DEF } from './ui.js';
import { menuBg } from './title.js';
import { input, BIND_DEFS } from './input.js';
import { IS_COARSE, touchEnabled, touchRestyle } from './touch.js';

export const BACK_RECT = [485, 14, 630, 46];
// tabs — the card layout is full, so mobile gets its own page
const TABS = [
  {
    name: 'CONTROLS', reset: true,
    // card columns stacked top-down; heights derive from their rows, gaps are real
    cols: [
      { x: [24, 312], cards: [['KEYBINDS', ['bind']]] },
      { x: [328, 616], cards: [['GAMEPLAY', ['quirks', 'timer', 'vocmode']]] },
    ],
  },
  {
    name: 'SOUND',
    cols: [{ x: [120, 520], cards: [['AUDIO', ['menumus', 'menumusvol', 'music', 'sfx', 'offset']]] }],
  },
  {
    name: 'DISPLAY',
    cols: [
      { x: [24, 312], cards: [['SCREEN', ['border']], ['STYLE', ['color']]] },
      { x: [328, 616], cards: [['TOUCH CONTROLS', ['tmode', 'tsize', 'topacity', 'tvib']], ['DEVICE', ['tdetect', 'tstate']]] },
    ],
  },
];
// tab pills live in the header row, between the SETTINGS heading and BACK
const TAB_RECT = [196, 12, 478, 40], TAB_SP = 95, TAB_W = 88;
// accent card: wheel on the left, readout + DEFAULT stacked on the right
const colorLayout = r => {
  const [x1, y1, x2, y2] = r.rect, cx = x1 + 76, cy = (y1 + y2) / 2, rx = cx + 54 + 22, rx2 = x2 - 12;
  return { cx, cy, rx, rx2, hex: [rx, cy - 22, rx2, cy + 2], def: [rx, cy + 16, rx2, cy + 42] };
};
const TIPS = ['AUTO shows controls on touch', 'screens - or after your first tap.', '', 'Buttons send your bound keys;', 'rebind them under GENERAL.'];
const ROW_H = 38, SLIDER = ['menumusvol', 'music', 'sfx'], ROW_H_COLOR = 112, CARD_TOP = 74, CARD_GAP = 10;
const MSLIDER = { tsize: ['ll_touch_size', 0.5, 2, 1, 'x'], topacity: ['ll_touch_op', 0.2, 1, 0.7, ''] }; // key, min, max, default, suffix
const TOGGLES = { quirks: 'll_quirks', timer: 'll_songtimer', menumus: 'll_menumus', tvib: 'll_touch_vib', border: 'll_border' };
const rowH = r => r.kind === 'color' ? ROW_H_COLOR : ROW_H;
// hsv <-> hex helpers for the accent wheel
const hsvHex = (h, s, v) => {
  const f = (n, k = (n + h / 60) % 6) => Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  return '#' + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
};
const hexHsv = hex => {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = d === 0 ? 0 : mx === r ? 60 * ((g - b) / d % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (h + 360) % 360, s: mx === 0 ? 0 : d / mx, v: mx };
};

export class Settings {
  constructor(music) {
    this.m = music; this.sel = 0; this.t = 0; this.result = null; this.capturing = null;
    this.tab = +(localStorage.getItem('ll_settab') || 0) || 0;
    this.rows = [
      { kind: 'tab', label: 'TAB' },
      ...BIND_DEFS.map(([k, label]) => ({ kind: 'bind', k, label })),
      { kind: 'quirks', label: 'GAMEPLAY QUIRKS' },
      { kind: 'timer', label: 'SONG TIMER' },
      { kind: 'vocmode', label: 'RALSEI SINGS' },
      { kind: 'menumus', label: 'MENU MUSIC' },
      { kind: 'menumusvol', label: 'MENU VOL' },
      { kind: 'music', label: 'MUSIC VOL' },
      { kind: 'sfx', label: 'SFX VOL' },
      { kind: 'offset', label: 'AUDIO OFFSET' },
      { kind: 'color', label: 'ACCENT COLOR' },

      { kind: 'border', label: 'CONSOLE BORDER' },
      { kind: 'tmode', label: 'TOUCH CONTROLS' },
      { kind: 'tsize', label: 'BUTTON SIZE' },
      { kind: 'topacity', label: 'BTN OPACITY' },
      { kind: 'tvib', label: 'VIBRATION' },
      { kind: 'tdetect', label: 'TOUCH SCREEN' },
      { kind: 'tstate', label: 'CONTROLS VISIBLE' },
      { kind: 'reset', label: 'RESET DEFAULTS' },
      { kind: 'back', label: 'BACK', rect: BACK_RECT },
    ];
    this.buildLayout();
    const h0 = hexHsv(UI.blue);
    this.hsv = { ...h0, h: Math.round(h0.h), s: +h0.s.toFixed(2), v: +h0.v.toFixed(2) };
    this.wheelCv = null; this.wheelDrag = null; this.volDrag = null;
  }

  // assign each row a rect inside its card; info cards carry text lines, no rows
  buildLayout() {
    this.cards = [];
    const tab = TABS[this.tab];
    const NO_SEL = new Set(['tdetect', 'tstate']); // display-only rows
    for (const r of this.rows) if (r.kind !== 'back') r.rect = null;
    this.rows[0].rect = TAB_RECT;
    this.nav = [0]; // tab row is always first
    const colBot = [];
    for (const col of tab.cols) {
      let y = CARD_TOP;
      for (const [title, kinds] of col.cards) {
        if (!kinds) { // info card — text lines only, snug under the 24px header
          const card = { x1: col.x[0], y1: y, x2: col.x[1], y2: y + 40 + TIPS.length * 15, title, info: TIPS };
          this.cards.push(card); y = card.y2 + CARD_GAP; continue;
        }
        const rs = this.rows.filter(r => kinds.includes(r.kind));
        const card = { x1: col.x[0], y1: y, x2: col.x[1], y2: y + 36 + rs.reduce((h, r) => h + rowH(r), 0) + 4, title };
        let ry = y + 36;
        for (const r of rs) {
          const h = rowH(r);
          r.rect = [card.x1 + 10, ry, card.x2 - 10, ry + h - 6];
          if (!NO_SEL.has(r.kind)) this.nav.push(this.rows.indexOf(r));
          ry += h;
        }
        this.cards.push(card);
        y = card.y2 + CARD_GAP;
      }
      colBot.push({ x: col.x, bot: y - CARD_GAP });
    }
    if (tab.reset) {
      const ri = this.rows.findIndex(r => r.kind === 'reset');
      const c = colBot.reduce((a, b) => (b.bot < a.bot ? b : a)); // under the shorter column
      this.rows[ri].rect = [c.x[1] - 228, c.bot + 14, c.x[1], c.bot + 46];
      this.nav.push(ri);
    }
    this.nav.push(this.rows.findIndex(r => r.kind === 'back'));
    this.sel = Math.min(this.sel, this.nav.length - 1);
  }
  switchTab(d) {
    this.tab = (this.tab + d + TABS.length) % TABS.length;
    localStorage.setItem('ll_settab', this.tab);
    this.buildLayout(); this.sel = 0;
    this.m.sfx('snd_menumove.wav');
  }
  // current accent as hex; writes through to the shared UI color
  get accentHex() { return hsvHex(this.hsv.h, this.hsv.s, this.hsv.v); }
  applyAccent(exact) {
    UI.blue = exact || this.accentHex;
    localStorage.setItem('ll_accent', UI.blue);
    this.wheelCv = null; // repaint the wheel next draw (hue ring changes with hue)
  }
  resetAccent() {
    const d = hexHsv(ACCENT_DEF);
    this.hsv = { h: Math.round(d.h), s: +d.s.toFixed(2), v: +d.v.toFixed(2) };
    this.applyAccent(ACCENT_DEF);
  }
  // wheel hit-testing: returns 'ring'|'box'|null for a logical point on the color row
  wheelZone(p, r) {
    const [x1, y1, x2, y2] = r.rect;
    const { cx, cy } = colorLayout(r), R = 54;
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d <= R && d >= R - 16) return 'ring';
    const s = 34; // SV square half-size
    if (Math.abs(p.x - cx) <= s && Math.abs(p.y - cy) <= s) return 'box';
    return null;
  }
  wheelPick(p, r, zone) {
    const [x1, y1, x2, y2] = r.rect;
    const { cx, cy } = colorLayout(r);
    if (zone === 'ring') {
      const a = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI;
      this.hsv.h = Math.round(((a + 360) % 360));
    } else {
      const s = 34;
      this.hsv.s = Math.max(0, Math.min(1, (p.x - cx + s) / (s * 2)));
      this.hsv.v = Math.max(0, Math.min(1, 1 - (p.y - cy + s) / (s * 2)));
    }
    this.applyAccent();
  }
  // vol helpers keyed by row kind
  vol(kind) { return kind === 'music' ? this.m.volume : kind === 'sfx' ? this.m.sfxVol : this.m.menuVol(); }
  setVol(kind, v) {
    v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100; // 1% granularity
    if (v === this.vol(kind)) return;
    if (kind === 'music') this.m.setVolume(v);
    else if (kind === 'sfx') this.m.setSfxVolume(v);
    else {
      localStorage.setItem('ll_menumus_vol', String(v));
      if (this.m.isMenuTrack()) this.m.trackVolume(v);
    }
    this.m.sfx('snd_menumove.wav');
  }
  adj(r, d) {
    if (r.kind === 'color') { this.hsv.h = (this.hsv.h + d * 15 + 360) % 360; this.applyAccent(); this.m.sfx('snd_menumove.wav'); }
    else if (r.kind === 'offset') { this.m.userOffset += d * 5; localStorage.setItem('ll_offset', this.m.userOffset); this.m.sfx('snd_menumove.wav'); }
    else if (SLIDER.includes(r.kind)) this.setVol(r.kind, this.vol(r.kind) + d * 0.01);
    else if (r.kind === 'tmode') { // AUTO -> ON -> OFF
      const modes = ['auto', '1', '0'], cur = localStorage.getItem('ll_touch') || 'auto';
      localStorage.setItem('ll_touch', modes[(modes.indexOf(cur) + d + 3) % 3]);
      touchRestyle(); this.m.sfx('snd_select.wav');
    }
    else if (r.kind === 'vocmode') {
      const cur = localStorage.getItem('ll_vocmode') || 'keys';
      localStorage.setItem('ll_vocmode', cur === 'keys' ? 'mouse' : 'keys'); this.m.sfx('snd_select.wav');
    }
    else if (MSLIDER[r.kind]) {
      const [k, lo, hi, def] = MSLIDER[r.kind];
      const v = Math.round(Math.max(lo, Math.min(hi, (+localStorage.getItem(k) || def) + d * 0.05)) * 100) / 100;
      localStorage.setItem(k, v); touchRestyle(); this.m.sfx('snd_menumove.wav');
    }
    else if (r.kind === 'quirks' || r.kind === 'timer' || r.kind === 'tvib' || r.kind === 'border') {
      const k = TOGGLES[r.kind];
      localStorage.setItem(k, localStorage.getItem(k) === '0' ? '1' : '0'); this.m.sfx('snd_select.wav');
    }
    else if (r.kind === 'menumus') {
      const wasOn = localStorage.getItem('ll_menumus') !== '0';
      localStorage.setItem('ll_menumus', wasOn ? '0' : '1');
      if (wasOn) this.m.stopTrack(); else this.m.playTrack(this.m.menuTrackName ?? 'menu_blackfriday.mp3', { vol: this.m.menuVol() });
      this.m.sfx('snd_select.wav');
    }
  }
  activate(r) {
    if (r.kind === 'bind') { this.capturing = r.k; input.capture = r.k; input.lastCode = null; this.m.sfx('snd_select.wav'); }
    else if (r.kind === 'reset') { input.reset(); this.resetAccent(); this.m.sfx('snd_select.wav'); }
    else if (r.kind === 'back') { this.m.sfx('snd_select.wav'); this.result = { back: true }; }
    else if (r.kind === 'quirks' || r.kind === 'menumus' || r.kind === 'timer' || r.kind === 'tmode' || r.kind === 'vocmode' || r.kind === 'tvib' || r.kind === 'border') this.adj(r, 1);
    else this.m.sfx('snd_menumove.wav');
  }
  sliderRect(r) { const [, y1, x2, y2] = r.rect; return [x2 - 145, y1 + 10, x2 - 55, y2 - 10]; }
  mslGet(kind) { const [k, lo, hi, def] = MSLIDER[kind]; return { v: +localStorage.getItem(k) || def, lo, hi }; }
  mslSet(kind, raw) {
    const [k, lo, hi] = MSLIDER[kind];
    localStorage.setItem(k, Math.round(Math.max(lo, Math.min(hi, raw)) * 100) / 100);
    touchRestyle();
  }
  // pointer support — indices are into this.nav
  hotAt(p) { const i = this.rows.findIndex(r => r.rect && inRect(p, r.rect)); return this.nav.indexOf(i); }
  hover(p) {
    if (this.capturing) return;
    const i = this.hotAt(p);
    if (i >= 0 && i !== this.sel) { this.sel = i; this.m.sfx('snd_menumove.wav'); }
  }
  click(p) {
    if (this.capturing) return;
    const i = this.hotAt(p);
    if (i < 0) return;
    const r = this.rows[this.nav[this.sel = i]];
    if (r.kind === 'tab') {
      const ti = Math.max(0, Math.min(TABS.length - 1, Math.floor((p.x - TAB_RECT[0]) / TAB_SP)));
      if (ti !== this.tab) this.switchTab(ti - this.tab);
      return;
    }
    if (SLIDER.includes(r.kind)) {
      const [sx1, , sx2] = this.sliderRect(r);
      if (p.x >= sx1 - 6) { this.volDrag = r.kind; return this.setVol(r.kind, (p.x - sx1) / (sx2 - sx1)); }
    }
    if (MSLIDER[r.kind]) {
      const [sx1, , sx2] = this.sliderRect(r);
      if (p.x >= sx1 - 6) { this.volDrag = r.kind; const { lo, hi } = this.mslGet(r.kind); return this.mslSet(r.kind, lo + (hi - lo) * (p.x - sx1) / (sx2 - sx1)); }
    }
    if (r.kind === 'offset') return this.adj(r, p.x < (r.rect[0] + r.rect[2]) / 2 + 60 ? -1 : 1);
    if (r.kind === 'color') {
      if (inRect(p, colorLayout(r).def)) { this.resetAccent(); this.m.sfx('snd_select.wav'); return; } // DEFAULT swatch
      const z = this.wheelZone(p, r);
      if (z) { this.wheelDrag = z; this.wheelPick(p, r, z); this.m.sfx('snd_menumove.wav'); }
      return;
    }
    this.activate(r);
  }
  // wheel/slider drag: main.js forwards pointermove (while held) + pointerup
  drag(p) {
    if (this.wheelDrag) {
      const r = this.rows.find(x => x.kind === 'color');
      if (r) this.wheelPick(p, r, this.wheelDrag);
    }
    if (this.volDrag) {
      const r = this.rows.find(x => x.kind === this.volDrag);
      if (r && MSLIDER[r.kind]) { const [sx1, , sx2] = this.sliderRect(r); const { lo, hi } = this.mslGet(r.kind); this.mslSet(r.kind, lo + (hi - lo) * (p.x - sx1) / (sx2 - sx1)); }
      else if (r) { const [sx1, , sx2] = this.sliderRect(r); this.setVol(r.kind, (p.x - sx1) / (sx2 - sx1)); }
    }
  }
  release() { this.wheelDrag = null; this.volDrag = null; }

  step(p) {
    this.t++;
    if (this.capturing) {
      if (input.lastCode) {
        if (input.lastCode !== 'Escape') { input.binds[this.capturing] = [input.lastCode]; input.save(); this.m.sfx('snd_select.wav'); }
        input.capture = null; this.capturing = null; input.lastCode = null;
      }
      return;
    }
    const n = this.nav.length;
    if (p.up) { this.sel = (this.sel + n - 1) % n; this.m.sfx('snd_menumove.wav'); }
    if (p.down) { this.sel = (this.sel + 1) % n; this.m.sfx('snd_menumove.wav'); }
    if (p.menu) { this.switchTab(1); return; } // C cycles tabs
    const r = this.rows[this.nav[this.sel]];
    if (r.kind === 'tab') {
      if (p.left) this.switchTab(-1);
      if (p.right || p.confirm) this.switchTab(1);
    } else {
      if (p.left) this.adj(r, -1);
      if (p.right) this.adj(r, 1);
      if (p.confirm) this.activate(r);
    }
    if (p.cancel) { this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }
  }
  draw(ctx) {
    menuBg(ctx, this.t);
    heading(ctx, 36, 12, 'SETTINGS');
    this.cards.forEach(c => {
      panel(ctx, c.x1, c.y1, c.x2, c.y2, c.title);
      c.info?.forEach((l, i) => drawText(ctx, 'main', c.x1 + 12, c.y1 + 32 + i * 15, l, { color: '#9898B0' }));
    });
    const mouse = input.mouse;
    this.rows.forEach((r, i) => {
      const on = i === this.nav[this.sel];
      if (r.kind === 'back') return pill(ctx, BACK_RECT, 'BACK', on || inRect(mouse, BACK_RECT));
      if (!r.rect) return; // other tab's rows
      if (r.kind === 'tab') { // GENERAL / MOBILE pills — inline with the header
        TABS.forEach((t, ti) => {
          const pr = [TAB_RECT[0] + ti * TAB_SP, TAB_RECT[1], TAB_RECT[0] + ti * TAB_SP + TAB_W, TAB_RECT[3]];
          const act = ti === this.tab;
          ribbon(ctx, pr[0] + 3, pr[1] + 3, pr[2] + 3, pr[3] + 3, 8, '#000000', null, 0.6);
          ribbon(ctx, pr[0], pr[1], pr[2], pr[3], 8, act ? UI.blue : 'rgba(26,12,40,0.88)', on || act ? '#FFFFFF' : UI.blue);
          drawText(ctx, 'main', (pr[0] + pr[2]) / 2, (pr[1] + pr[3]) / 2 - 8, t.name, { halign: 'center', color: act ? '#FFFFFF' : '#9898B0' });
        });
        return;
      }
      const [x1, y1, x2, y2] = r.rect, cy = (y1 + y2) / 2;
      if (r.kind === 'reset') {
        ribbon(ctx, x1 + 4, y1 + 4, x2 + 4, y2 + 4, 12, '#000000', null, 0.6);
        ribbon(ctx, x1, y1, x2, y2, 12, on ? UI.gold : 'rgba(26,12,40,0.88)', on ? '#FFFFFF' : '#C04040');
        drawText(ctx, 'main', (x1 + x2) / 2, cy - 8, r.label, { halign: 'center', color: on ? UI.ink : '#FF8080' });
        return;
      }
      rect(ctx, x1, y1, x2, y2, on ? 'rgba(255,216,0,0.16)' : 'rgba(255,255,255,0.04)');
      if (on) { rect(ctx, x1, y1, x1 + 3, y2, UI.gold); if (r.kind !== 'color') spr(ctx, 'spr_heart', 0, x1 + 10, cy - 8); }
      if (r.kind !== 'color') drawText(ctx, 'main', x1 + 32, cy - 8, r.label, { color: on ? '#FFFF00' : '#FFFFFF' });
      // value widgets, right-aligned
      if (r.kind === 'bind') {
        const cap = this.capturing === r.k, v = cap ? 'PRESS A KEY' : input.bindList(r.k), w = textWidth('main', v) + 16;
        rect(ctx, x2 - 8 - w, y1 + 5, x2 - 8, y2 - 5, cap ? '#5A3A00' : '#140A20');
        ctx.save(); ctx.strokeStyle = cap ? '#FFA040' : on ? '#FFFF00' : UI.blue; ctx.lineWidth = 1;
        ctx.strokeRect(x2 - 8 - w + 0.5, y1 + 5.5, w - 1, y2 - y1 - 11); ctx.restore();
        drawText(ctx, 'main', x2 - 8 - w / 2, cy - 8, v, { halign: 'center', color: cap ? '#FFA040' : '#FFFFFF' });
      } else if (TOGGLES[r.kind]) {
        const onV = localStorage.getItem(TOGGLES[r.kind]) !== '0';
        const sx = x2 - 58, sy = cy - 8;
        rect(ctx, sx, sy, sx + 48, sy + 16, onV ? '#2E8B3E' : '#3A3A50');
        rect(ctx, onV ? sx + 28 : sx + 2, sy + 2, onV ? sx + 46 : sx + 20, sy + 14, '#FFFFFF');
        drawText(ctx, 'main', sx - 8, sy, onV ? 'ON' : 'OFF', { halign: 'right', color: onV ? '#7CFF8E' : '#909090' });
      } else if (r.kind === 'tmode') {
        const v = { auto: 'AUTO', 1: 'ON', 0: 'OFF' }[localStorage.getItem('ll_touch') || 'auto'];
        drawText(ctx, 'main', x2 - 60, cy - 8, v, { halign: 'center', color: '#BBBBBB' });
        drawText(ctx, 'main', x2 - 110, cy - 8, '<', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
        drawText(ctx, 'main', x2 - 12, cy - 8, '>', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
      } else if (r.kind === 'vocmode') {
        const v = (localStorage.getItem('ll_vocmode') || 'keys') === 'mouse' ? 'MOUSE' : 'KEYS';
        drawText(ctx, 'main', x2 - 60, cy - 8, v, { halign: 'center', color: '#BBBBBB' });
        drawText(ctx, 'main', x2 - 110, cy - 8, '<', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
        drawText(ctx, 'main', x2 - 12, cy - 8, '>', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
      } else if (MSLIDER[r.kind]) {
        const { v, lo, hi } = this.mslGet(r.kind);
        const [sx1, sy1, sx2, sy2] = this.sliderRect(r), k = (v - lo) / (hi - lo);
        rect(ctx, sx1, sy1, sx2, sy2, '#2E1E3A');
        rectOutline(ctx, sx1 - 1, sy1 - 1, sx2 + 1, sy2 + 1, '#6A5080'); // visible socket edge — dark track alone reads as empty space
        rect(ctx, sx1, sy1, sx1 + (sx2 - sx1) * k, sy2, on ? '#FFFF00' : UI.blue);
        const nx = sx1 + (sx2 - sx1) * k;
        rect(ctx, nx - 2, sy1 - 2, nx + 2, sy2 + 2, '#FFFFFF');
        const txt = MSLIDER[r.kind][4] === 'x' ? `${v}x` : `${Math.round(v * 100)}%`;
        drawText(ctx, 'main', x2 - 8, cy - 8, txt, { halign: 'right', color: '#BBBBBB' });
      } else if (r.kind === 'tdetect' || r.kind === 'tstate') {
        const v = r.kind === 'tdetect' ? IS_COARSE || navigator.maxTouchPoints > 0 : touchEnabled();
        drawText(ctx, 'main', x2 - 8, cy - 8, v ? 'YES' : 'NO', { halign: 'right', color: v ? '#7CFF8E' : '#909090' });
      } else if (SLIDER.includes(r.kind)) {
        const [sx1, sy1, sx2, sy2] = this.sliderRect(r), v = this.vol(r.kind);
        rect(ctx, sx1, sy1, sx2, sy2, '#2E1E3A');
        rectOutline(ctx, sx1 - 1, sy1 - 1, sx2 + 1, sy2 + 1, '#6A5080');
        rect(ctx, sx1, sy1, sx1 + (sx2 - sx1) * v, sy2, on ? '#FFFF00' : UI.blue);
        const nx = sx1 + (sx2 - sx1) * v;
        rect(ctx, nx - 2, sy1 - 2, nx + 2, sy2 + 2, '#FFFFFF');
        drawText(ctx, 'main', x2 - 8, cy - 8, `${Math.round(v * 100)}%`, { halign: 'right', color: '#BBBBBB' });
      } else if (r.kind === 'color') {
        // hue ring + SV square wheel, cached per hue
        const L = colorLayout(r), { cx, cy } = L, R = 54, S = 34;
        if (!this.wheelCv) {
          const cv = document.createElement('canvas'); cv.width = cv.height = 2 * R + 2;
          const w = cv.getContext('2d'), id = w.createImageData(cv.width, cv.height), C = R + 1;
          for (let py = 0; py < cv.height; py++) for (let px = 0; px < cv.width; px++) {
            const dx = px - C, dy = py - C, d = Math.hypot(dx, dy), i = (py * cv.width + px) * 4;
            if (d <= R && d >= R - 16) { // hue ring
              const c = hsvHex(((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360, 1, 1), n = parseInt(c.slice(1), 16);
              id.data[i] = n >> 16; id.data[i + 1] = n >> 8 & 255; id.data[i + 2] = n & 255; id.data[i + 3] = 255;
            } else if (Math.abs(dx) <= S && Math.abs(dy) <= S) { // SV square
              const c = hsvHex(this.hsv.h, (dx + S) / (S * 2), 1 - (dy + S) / (S * 2)), n = parseInt(c.slice(1), 16);
              id.data[i] = n >> 16; id.data[i + 1] = n >> 8 & 255; id.data[i + 2] = n & 255; id.data[i + 3] = 255;
            }
          }
          w.putImageData(id, 0, 0); this.wheelCv = cv;
        }
        ctx.drawImage(this.wheelCv, cx - R - 1, cy - R - 1);
        // markers: ring wedge at hue, crosshair at S/V
        const a = this.hsv.h * Math.PI / 180, rm = R - 8;
        ctx.save();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rm, cy + Math.sin(a) * rm, 4, 0, 7); ctx.stroke();
        const bx = cx - S + this.hsv.s * S * 2, by = cy - S + (1 - this.hsv.v) * S * 2;
        ctx.beginPath(); ctx.arc(bx, by, 4, 0, 7); ctx.stroke();
        ctx.restore();
        // readout + default-reset button (label sits top-right so the wheel can't cover it)
        const { rx, rx2, hex, def } = L, mid = (rx + rx2) / 2;
        drawText(ctx, 'main', mid, cy - 46, r.label, { halign: 'center', color: on ? '#FFFF00' : '#FFFFFF' });
        rect(ctx, ...hex, UI.blue);
        ctx.save(); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1; ctx.strokeRect(hex[0] + 0.5, hex[1] + 0.5, hex[2] - hex[0] - 1, hex[3] - hex[1] - 1); ctx.restore();
        drawText(ctx, 'main', mid, hex[1] + 4, UI.blue.toUpperCase(), { halign: 'center', color: '#FFFFFF', outline: '#000000' });
        const dh = inRect(input.mouse, def);
        ribbon(ctx, def[0] + 3, def[1] + 3, def[2] + 3, def[3] + 3, 8, '#000000', null, 0.6);
        ribbon(ctx, ...def, 8, dh ? UI.gold : 'rgba(26,12,40,0.88)', dh ? '#FFFFFF' : UI.blue);
        drawText(ctx, 'main', mid, def[1] + 5, 'DEFAULT', { halign: 'center', color: dh ? UI.ink : UI.gold });
      } else if (r.kind === 'offset') {
        const v = `${this.m.userOffset >= 0 ? '+' : ''}${this.m.userOffset}MS`;
        drawText(ctx, 'main', x2 - 60, cy - 8, v, { halign: 'center', color: '#BBBBBB' });
        drawText(ctx, 'main', x2 - 110, cy - 8, '<', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
        drawText(ctx, 'main', x2 - 12, cy - 8, '>', { halign: 'center', color: on ? '#FFFF00' : '#806090' });
      }
    });
  }
}
