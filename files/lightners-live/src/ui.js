// Shared DELTARUNE UI pieces: scr_darkbox, sp_draw_text, obj_writer-style
// textbox (typewriter + portrait + voice), choice box, obj_ch3_audience, tv roses.
import { spr, rect, rectOutline, frameCount, merge } from './gfx.js';
import { drawText, textWidth } from './font.js';

// slanted ribbon (parallelogram) — the house shape for every title-screen control
export function ribbon(ctx, x1, y1, x2, y2, slant, fill, stroke, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.moveTo(x1 + slant, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2 - slant, y2); ctx.lineTo(x1, y2);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
  ctx.restore();
}
export const inRect = (p, r) => p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3];
export const ACCENT_DEF = '#CE3CC1';
export const UI = { navy: 'rgba(26,12,40,0.92)', blue: localStorage.getItem('ll_accent') || ACCENT_DEF, gold: '#FFD800', ink: '#1E1028' };
// card with a coloured header strip + drop shadow (title featured card, settings, credits)
export function panel(ctx, x1, y1, x2, y2, title, o = {}) {
  ctx.save(); ctx.globalAlpha *= 0.6; ctx.fillStyle = '#000'; ctx.fillRect(x1 + 5, y1 + 5, x2 - x1, y2 - y1); ctx.restore();
  rect(ctx, x1, y1, x2, y2, UI.navy);
  ctx.save(); ctx.strokeStyle = o.hot ? '#FFFF00' : UI.blue; ctx.lineWidth = 2; ctx.strokeRect(x1, y1, x2 - x1, y2 - y1); ctx.restore();
  if (title != null) {
    rect(ctx, x1, y1, x2, y1 + 24, o.head || UI.blue);
    drawText(ctx, 'main', x1 + 10, y1 + 5, title, { color: o.headText || '#FFFFFF' });
  }
}
// slanted pill button (TUTORIAL / BACK)
export function pill(ctx, r, label, hot) {
  const [x1, y1, x2, y2] = r;
  ribbon(ctx, x1 + 4, y1 + 4, x2 + 4, y2 + 4, 10, '#000000', null, 0.6);
  ribbon(ctx, x1, y1, x2, y2, 10, hot ? UI.gold : 'rgba(26,12,40,0.88)', hot ? '#FFFFFF' : UI.blue);
  drawText(ctx, 'main', (x1 + x2) / 2 + 1, (y1 + y2) / 2 - 16, label, { halign: 'center', xs: 2, color: hot ? UI.ink : UI.gold });
}
// big screen heading
export function heading(ctx, x, y, label) {
  drawText(ctx, 'mainbig', x, y, label, { outline: '#000000' });
}

// scr_darkbox_black(x1, y1, x2, y2)
export function darkbox(ctx, x1, y1, x2, y2, jewel = 0) {
  rect(ctx, x1 + 20, y1 + 20, x2 - 20, y2 - 20, '#000000');
  const tw = x2 - x1 - 63, th = y2 - y1 - 63;
  if (tw > 0) {
    spr(ctx, 'spr_textbox_top', 0, x1 + 32, y1, tw, 2);
    spr(ctx, 'spr_textbox_top', 0, x1 + 32, y2 + 1, tw, -2);
  }
  if (th > 0) {
    spr(ctx, 'spr_textbox_left', 0, x2 + 1, y1 + 32, -2, th);
    spr(ctx, 'spr_textbox_left', 0, x1, y1 + 32, 2, th);
  }
  const f = jewel / 10;
  spr(ctx, 'spr_textbox_topleft', f, x1, y1, 2, 2);
  spr(ctx, 'spr_textbox_topleft', f, x2 + 1, y1, -2, 2);
  spr(ctx, 'spr_textbox_topleft', f, x1, y2 + 1, 2, -2);
  spr(ctx, 'spr_textbox_topleft', f, x2 + 1, y2 + 1, -2, -2);
}

// sp_draw_text: 8bit text with the evaluation drop shadow
export const SHADOW = '#060B3C';
export function spText(ctx, x, y, str, o = {}) {
  drawText(ctx, o.font || '8bit', x + 2, y + 2, str, { ...o, color: SHADOW, grad: null, alpha: 0.65 * (o.alpha ?? 1) });
  drawText(ctx, o.font || '8bit', x, y, str, o);
}

const FACES = { ralsei: 'spr_face_r_nohat', susie: 'spr_face_susie_alt' };
const VOICES = { ralsei: ['snd_txtral.wav'], susie: ['snd_txtsus.wav'], tenna: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `snd_tv_voice_short${n > 1 ? '_' + n : ''}.wav`) };
const faceFrame = c => (c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.charCodeAt(0) - 55);

function wrap(text, maxW) {
  const out = [];
  for (const para of text.split('&')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (textWidth('mainbig', t.replace(/\^\d/g, '')) > maxW && line) { out.push(line); line = '  ' + word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

// messages: [{ who, face, text }] ; onMsg(i) fires when message i starts
export class Textbox {
  constructor(music, messages, { side = 0, onMsg } = {}) {
    Object.assign(this, { music, messages, side, onMsg });
    this.i = -1; this.jewel = 0; this.done = false;
    this.next();
  }
  next() {
    this.i++;
    if (this.i >= this.messages.length) { this.done = true; return; }
    const m = this.messages[this.i];
    this.face = m.face != null && FACES[m.who] ? faceFrame(String(m.face)) : null;
    this.textX = this.face != null ? 24 + 30 + 116 : 24 + 34;
    this.lines = wrap(m.text, 616 - 24 - this.textX);
    this.flat = this.lines.join('\n');
    this.shown = 0; this.wait = 0; this.voiceT = 0;
    this.onMsg?.(this.i);
  }
  get complete() { return this.shown >= this.flat.length; }
  step(confirm, cancel) {
    if (this.done) return;
    this.jewel++;
    if (cancel) { this.shown = this.flat.length; return; }
    if (this.complete) { if (confirm) this.next(); return; }
    if (this.wait > 0) { this.wait--; return; }
    // advance one character per frame; ^N = pause
    const ch = this.flat[this.shown];
    if (ch === '^') { this.wait = (+this.flat[this.shown + 1] || 1) * 10; this.shown += 2; return; }
    this.shown++;
    if (/[A-Za-z0-9]/.test(ch) && this.voiceT-- <= 0) {
      const v = VOICES[this.messages[this.i].who] || ['snd_text.wav'];
      this.music.sfx(v[Math.floor(Math.random() * v.length)], 0.8);
      this.voiceT = 1;
    }
  }
  draw(ctx) {
    if (this.done) return;
    const y1 = 2 + this.side * 310, y2 = y1 + 166;
    darkbox(ctx, 24, y1, 616, y2, this.jewel);
    if (this.face != null) spr(ctx, FACES[this.messages[this.i].who], this.face, 24 + 26, y1 + 26, 2, 2);
    const vis = this.flat.slice(0, this.shown).replace(/\^\d/g, '').split('\n');
    vis.forEach((l, k) => drawText(ctx, 'mainbig', this.textX, y1 + 20 + k * 36, l));
  }
}

// DR-style choice: heart soul next to options inside a darkbox
export class Choice {
  constructor(prompt, options, side = 1, sub = null) { Object.assign(this, { prompt, options, side, sub }); this.sel = 0; this.jewel = 0; }
  step(p) {
    this.jewel++;
    if (p.up || p.left) this.sel = (this.sel + this.options.length - 1) % this.options.length;
    if (p.down || p.right) this.sel = (this.sel + 1) % this.options.length;
  }
  hit(m) { // option index under the mouse, -1 if none
    const y1 = 2 + this.side * 310, colW = 540 / this.options.length;
    if (m.y < y1 + 84 || m.y > y1 + 136) return -1;
    const k = Math.floor((m.x - 70) / colW);
    return k >= 0 && k < this.options.length ? k : -1;
  }
  draw(ctx) {
    const y1 = 2 + this.side * 310, y2 = y1 + 166;
    darkbox(ctx, 24, y1, 616, y2, this.jewel);
    drawText(ctx, 'mainbig', 58, y1 + 20, this.prompt);
    if (this.sub) drawText(ctx, 'main', 58, y1 + 62, this.sub, { color: '#9A8FB0', xs: 1 });
    const n = this.options.length, colW = 540 / n;
    this.options.forEach((o, k) => {
      const x = 70 + k * colW + 26;
      drawText(ctx, 'mainbig', x, y1 + 96, o.label, { color: o.color || '#FFFFFF' });
      if (k === this.sel) spr(ctx, 'spr_heart', 0, x - 28, y1 + 104);
    });
  }
}

// obj_ch3_audience (blend 13788985 = #3966D2)
export class Audience {
  constructor() { this.siner = 0; this.y = 780; this.ty = 780; this.tFrom = 780; this.t = 1; this.dur = 1; this.roses = []; this.roseT = 20; this.throwing = false; }
  show() { this.tween(450, 10); }
  hide() { this.tween(630, 22); }
  tween(to, dur) { this.tFrom = this.y; this.ty = to; this.t = 0; this.dur = dur; }
  step() {
    this.siner += 0.15;
    if (this.t < this.dur) { this.t++; const k = this.t / this.dur, e = 1 - Math.pow(1 - k, 2); this.y = this.tFrom + (this.ty - this.tFrom) * e; }
    if (this.throwing && --this.roseT === 0) {
      this.roseT = 20;
      const jt = 10 + Math.floor(Math.random() * 6) + 10, h = 100 + Math.floor(Math.random() * 51);
      this.roses.push({ sx: Math.random() * 500, sy: 520, ex: 100 + Math.random() * 460, ey: 300 + Math.random() * 5, jt, h, t: 0,
        frame: Math.floor(Math.random() * 7), xs: Math.random() < 0.5 ? 2 : -2, land: 0 });
    }
    for (const r of this.roses) {
      if (r.t < r.jt) r.t++; else r.land++;
    }
    this.roses = this.roses.filter(r => r.land < 10);
  }
  drawRoses(ctx) {
    for (const r of this.roses) {
      const k = r.t / r.jt, x = r.sx + (r.ex - r.sx) * k, y = r.sy + (r.ey - r.sy) * k;
      const jy = 4 * r.h * k * (1 - k);
      spr(ctx, 'spr_dw_tv_rose', r.frame, x, y - jy, r.xs, 2);
    }
  }
  draw(ctx) {
    const s = this.siner, by = this.y, ev = v => Math.round(v / 2) * 2, col = '#3966D2';
    for (let i = 0; i < 4; i++) spr(ctx, 'spr_gameshow_crowd_a', s + i + 0.1, ev(i * 200 + Math.sin(s) * 2), ev(by + Math.sin(s * 4) * 8 + i * 2), 2, 2, col);
    for (let i = 0; i < 3; i++) spr(ctx, 'spr_gameshow_crowd_a', s + i + 0.1, ev(120 + i * 200 + Math.sin(s) * 4), ev(by + 20 + Math.sin(s * 2) * 6 + i * 2), 2, 2, col);
    for (let i = 0; i < 4; i++) spr(ctx, i % 2 ? 'spr_gameshow_crowd_b' : 'spr_gameshow_crowd_c', s + i + 0.1, ev(50 + i * 180 + Math.sin(s)), ev(by - 12), 2, 2, col);
    for (let i = 0; i < 5; i++) spr(ctx, i % 2 ? 'spr_gameshow_crowd_c' : 'spr_gameshow_crowd_b', s + i + 0.4, ev(i * 160 + Math.sin(s)), ev(by + Math.sin(s * 2) * 4 + i * 2), 2, 2, col);
  }
}
export { frameCount };
