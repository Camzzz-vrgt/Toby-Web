// First-run intro: three full-screen pages that teach the controls, pick
// Ralsei's playstyle, and set the accent color. Runs once (ll_seen).
import { spr, rect, merge } from './gfx.js';
import { drawText } from './font.js';
import { ribbon, inRect, UI, ACCENT_DEF } from './ui.js';
import { IS_COARSE } from './touch.js';

const SWATCHES = [ACCENT_DEF, '#FF5B5B', '#FFA040', '#FFD800', '#7CFF8E', '#40C8FF', '#8A6BFF', '#FF7AD9'];
const NEXT_RECT = [470, 428, 616, 462], BACK_RECT = [24, 428, 170, 462];
const CARD_L = [36, 92, 312, 406], CARD_R = [328, 92, 604, 406];
const SW_Y = 132, SW_S = 56, SW_GAP = 10;
const swRect = i => { const w = SW_S * 8 + SW_GAP * 7, x0 = 320 - w / 2; return [x0 + i * (SW_S + SW_GAP), SW_Y, x0 + i * (SW_S + SW_GAP) + SW_S, SW_Y + SW_S]; };
const TITLES = ['HOW TO NAVIGATE', 'HOW SHOULD RALSEI SING?', 'PICK YOUR COLOR'];
const NOPTS = [1, 2, SWATCHES.length + 1];

// keyboard keycap: dark cap, accent rim, drop shadow; lit = gold
function keycap(ctx, x, y, w, label, lit) {
  rect(ctx, x + 3, y + 4, x + w + 3, y + 31, '#000000', 0.6);
  rect(ctx, x, y, x + w, y + 27, lit ? UI.gold : '#24143A');
  rect(ctx, x, y + 23, x + w, y + 27, lit ? '#B89800' : merge('#000000', UI.blue, 0.35));
  ctx.save(); ctx.strokeStyle = lit ? '#FFFFFF' : UI.blue; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, 26); ctx.restore();
  drawText(ctx, 'main', x + w / 2, y + 4, label, { halign: 'center', color: lit ? UI.ink : '#FFFFFF' });
}
function button(ctx, r, label, hot) {
  ribbon(ctx, r[0] + 4, r[1] + 4, r[2] + 4, r[3] + 4, 12, '#000000', null, 0.6);
  ribbon(ctx, ...r, 12, hot ? UI.gold : '#24143A', hot ? '#FFFFFF' : UI.blue);
  drawText(ctx, 'main', (r[0] + r[2]) / 2, (r[1] + r[3]) / 2 - 8, label, { halign: 'center', color: hot ? UI.ink : UI.gold });
}
const label = (ctx, x, y, s, c = '#FFFFFF', o = {}) => drawText(ctx, 'main', x, y, s, { halign: 'center', color: c, ...o });
const sub = '#A8A0C0';

export class Intro {
  constructor(music) {
    this.m = music; this.t = 0; this.page = 0; this.result = null;
    this.sel = 0; this.hov = -1; this.hovNav = null; this.pageT = 0;
    const acc = localStorage.getItem('ll_accent');
    this.col = acc ? Math.max(0, SWATCHES.indexOf(acc.toUpperCase())) : 0;
  }
  sfx(n) { this.m.sfx(n); }
  done() { this.result = { done: true }; }
  pickColor(i) {
    this.sel = i; this.col = i; UI.blue = SWATCHES[i]; localStorage.setItem('ll_accent', SWATCHES[i]);
  }
  next() {
    this.sfx('snd_select.wav');
    if (this.page === 1) localStorage.setItem('ll_vocmode', this.sel === 1 ? 'mouse' : 'keys');
    if (this.page === 2 && this.sel < SWATCHES.length) this.pickColor(this.sel);
    if (this.page === 2) { this.done(); return; }
    this.page++; this.sel = this.page === 1 ? 0 : this.col; this.pageT = 0;
  }
  back() {
    if (this.page === 0) { this.done(); return; }
    this.page--; this.pageT = 0; this.sel = this.page === 2 ? this.col : 0; this.sfx('snd_menumove.wav');
  }
  step(p) {
    this.t++; this.pageT++;
    const n = NOPTS[this.page];
    if (p.left) { this.sel = (this.sel + n - 1) % n; this.sfx('snd_menumove.wav'); }
    if (p.right) { this.sel = (this.sel + 1) % n; this.sfx('snd_menumove.wav'); }
    if (this.page === 2 && this.sel < SWATCHES.length && (p.left || p.right)) this.pickColor(this.sel);
    if (p.confirm) {
      if (this.page === 2 && this.sel < SWATCHES.length) { this.sel = SWATCHES.length; this.sfx('snd_menumove.wav'); }
      else this.next();
    }
    if (p.esc) this.done();
    else if (p.cancel) this.back();
  }
  optRect(i) {
    if (this.page === 0) return NEXT_RECT;
    if (this.page === 1) return i === 0 ? CARD_L : CARD_R;
    return i < SWATCHES.length ? swRect(i) : NEXT_RECT;
  }
  hover(p) {
    this.hov = -1;
    this.hovNav = inRect(p, NEXT_RECT) ? 'next' : inRect(p, BACK_RECT) ? 'back' : null;
    for (let i = 0; i < NOPTS[this.page]; i++) if (inRect(p, this.optRect(i))) { this.hov = i; break; }
  }
  click(p) {
    if (inRect(p, BACK_RECT)) { this.back(); return; }
    if (inRect(p, NEXT_RECT)) { if (this.page === 2) this.sel = SWATCHES.length; this.next(); return; }
    for (let i = 0; i < NOPTS[this.page]; i++) {
      if (!inRect(p, this.optRect(i))) continue;
      if (this.page === 2) { this.pickColor(i); this.sfx('snd_select.wav'); return; }
      this.sel = i; this.next(); return;
    }
  }

  drawFrame(ctx) {
    // opaque full-screen page: accent-tinted gradient + scanlines, not the menu room
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, merge('#0A0612', UI.blue, 0.28)); g.addColorStop(0.55, '#0C0716'); g.addColorStop(1, '#050309');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 480);
    for (let y = 0; y < 480; y += 4) rect(ctx, 0, y, 639, y, '#000000', 0.25);
    for (let i = 0; i < 9; i++) { // slow diagonal accent streaks
      const x = ((i * 97 + this.t * 0.4) % 860) - 110;
      ctx.save(); ctx.globalAlpha = 0.06; ctx.fillStyle = UI.blue;
      ctx.beginPath(); ctx.moveTo(x, 64); ctx.lineTo(x + 40, 64); ctx.lineTo(x - 60, 416); ctx.lineTo(x - 100, 416); ctx.fill(); ctx.restore();
    }
    // header band
    rect(ctx, 0, 0, 639, 63, merge('#000000', UI.blue, 0.55));
    rect(ctx, 0, 60, 639, 63, UI.blue);
    drawText(ctx, 'mainbig', 28, 14, TITLES[this.page], { outline: '#000000' });
    for (let i = 0; i < 3; i++) { // step pips
      const x = 548 + i * 26, cur = i === this.page;
      ribbon(ctx, x, 24, x + 20, 38, 5, cur ? UI.gold : i < this.page ? UI.blue : '#2A1A3A', cur ? '#FFFFFF' : null);
    }
    // footer band
    rect(ctx, 0, 416, 639, 479, '#07040C');
    rect(ctx, 0, 416, 639, 418, UI.blue);
    const nextLit = this.hovNav === 'next' || (this.page === 0 && this.sel === 0) || (this.page === 2 && this.sel === SWATCHES.length);
    button(ctx, BACK_RECT, this.page === 0 ? 'SKIP' : 'BACK', this.hovNav === 'back');
    button(ctx, NEXT_RECT, this.page === 2 ? "LET'S GO" : 'NEXT', nextLit);
    drawText(ctx, 'small', 320, 448, IS_COARSE ? '' : 'ESC = SKIP ALL', { halign: 'center', color: '#5A5070' });
  }

  draw(ctx) {
    this.drawFrame(ctx);
    const a = Math.min(1, this.pageT / 12), dy = (1 - a) * 10; // page slide-in
    ctx.save(); ctx.globalAlpha = a; ctx.translate(0, dy);
    [this.drawControls, this.drawRalsei, this.drawColors][this.page].call(this, ctx);
    ctx.restore();
  }

  drawControls(ctx) {
    label(ctx, 320, 76, 'an unofficial DELTARUNE fan rhythm game', sub);
    const col = (x1, x2, title) => {
      rect(ctx, x1, 104, x2, 400, '#000000', 0.35);
      rect(ctx, x1, 104, x2, 106, UI.blue);
      label(ctx, (x1 + x2) / 2, 114, title, UI.gold);
    };
    col(36, 312, 'MENUS'); col(328, 604, 'IN A SONG');
    if (IS_COARSE) {
      ['TAP BUTTONS AND CARDS', 'TO PICK THEM', '', 'SWIPE LISTS TO SCROLL'].forEach((l, i) => label(ctx, 174, 170 + i * 26, l));
      ['THE ON-SCREEN PADS', 'ARE YOUR Z AND X KEYS', '', 'TAP WHEN NOTES HIT', 'THE LINE'].forEach((l, i) => label(ctx, 466, 170 + i * 26, l));
      return;
    }
    const blink = Math.floor(this.t / 30) % 4;
    keycap(ctx, 156, 150, 36, '^', blink === 0);
    keycap(ctx, 116, 184, 36, '<', blink === 3);
    keycap(ctx, 156, 184, 36, 'v', blink === 2);
    keycap(ctx, 196, 184, 36, '>', blink === 1);
    label(ctx, 174, 222, 'MOVE', sub);
    keycap(ctx, 74, 262, 70, 'Z', false); label(ctx, 109, 298, 'CONFIRM', sub);
    keycap(ctx, 204, 262, 70, 'X', false); label(ctx, 239, 298, 'BACK', sub);
    label(ctx, 174, 342, 'ENTER also confirms', '#6A6088');
    label(ctx, 174, 362, 'or just use the mouse!', '#6A6088');
    // song side: a mini two-lane highway, notes falling onto the Z / X pads
    const lanes = [400, 532], top = 140, hit = 244, cyc = 80;
    let lit = [false, false];
    lanes.forEach((lx, li) => {
      rect(ctx, lx - 18, top, lx + 18, hit + 4, '#000000', 0.45);
      rect(ctx, lx - 18, top, lx - 17, hit + 4, merge('#000000', UI.blue, 0.6));
      rect(ctx, lx + 17, top, lx + 18, hit + 4, merge('#000000', UI.blue, 0.6));
      for (let n = 0; n < 2; n++) {
        const ph = ((this.t + li * cyc / 2 + n * cyc) % (cyc * 2)) / (cyc * 2);
        const ny = top + ph * (hit - top + 20);
        if (ny > hit + 6) continue;
        if (Math.abs(ny - hit) < 6) lit[li] = true;
        rect(ctx, lx - 13, ny - 4, lx + 13, ny + 4, li ? UI.gold : UI.blue);
        rect(ctx, lx - 13, ny + 2, lx + 13, ny + 4, '#000000', 0.35);
      }
      rect(ctx, lx - 20, hit - 1, lx + 20, hit + 1, '#FFFFFF', lit[li] ? 1 : 0.5);
    });
    keycap(ctx, 360, 262, 80, 'Z', lit[0]); label(ctx, 400, 298, 'LEFT PAD', sub);
    keycap(ctx, 492, 262, 80, 'X', lit[1]); label(ctx, 532, 298, 'RIGHT PAD', sub);
    label(ctx, 466, 342, 'hit notes as they cross', '#6A6088');
    label(ctx, 466, 362, 'the line - hold the long ones', '#6A6088');
  }

  drawRalsei(ctx) {
    const on = i => i === this.sel || i === this.hov;
    const tiles = [[CARD_L, 'KEYS', 'snaps to each pitch', 'RECOMMENDED'], [CARD_R, 'MOUSE', 'slide like the original', '']];
    tiles.forEach(([r, big, desc, tag], i) => {
      const hot = on(i), cx = (r[0] + r[2]) / 2;
      rect(ctx, r[0] + 5, r[1] + 5, r[2] + 5, r[3] + 5, '#000000', 0.55);
      rect(ctx, r[0], r[1], r[2], r[3], hot ? merge('#120A1C', UI.blue, 0.22) : '#120A1C');
      rect(ctx, r[0], r[1], r[2], r[1] + 34, hot ? UI.blue : merge('#000000', UI.blue, 0.4));
      ctx.save(); ctx.strokeStyle = hot ? UI.gold : UI.blue; ctx.lineWidth = hot ? 3 : 2;
      ctx.strokeRect(r[0] + 1, r[1] + 1, r[2] - r[0] - 2, r[3] - r[1] - 2); ctx.restore();
      drawText(ctx, 'mainbig', cx, r[1] + 1, big, { halign: 'center', color: hot ? UI.gold : '#FFFFFF', outline: '#000000' });
      if (hot) spr(ctx, 'spr_heart', 0, r[0] + 14, r[1] + 9);
      // three pitch rows with a vocal note scrolling across them
      const ph0 = (this.t / 50) % 3, rowY = k => r[1] + 136 - k * 28;
      for (let k = 0; k < 3; k++) rect(ctx, r[0] + 30, rowY(k), r[2] - 30, rowY(k) + 1, '#3A2A50');
      const nRow = i === 0 ? Math.floor(ph0) : 1 - Math.cos((this.t / 80) * Math.PI);
      const nx = r[0] + 30 + ((this.t * 1.5) % (r[2] - r[0] - 60));
      ctx.save(); ctx.globalAlpha = hot ? 1 : 0.55;
      rect(ctx, nx - 22, rowY(nRow) - 5, nx + 22, rowY(nRow) + 6, hot ? UI.blue : '#6A5A80');
      ctx.restore();
      // pitch strip: three stops, the orb either jumps (keys) or glides (mouse)
      const sy = r[1] + 186, x0 = cx - 90, x2 = cx + 90;
      rect(ctx, x0, sy - 1, x2, sy + 1, '#4A3A60');
      const ph = (this.t / 50) % 3;
      const pos = i === 0 ? Math.floor(ph) : 1 - Math.cos((this.t / 80) * Math.PI) ;
      for (let k = 0; k < 3; k++) rect(ctx, x0 + k * 90 - 3, sy - 6, x0 + k * 90 + 3, sy + 6, '#6A5A80');
      spr(ctx, 'spr_heart', 0, x0 + pos * 90 - 8, sy - 8, 1, 1, hot ? '#FFFFFF' : '#B0A8C8');
      if (i === 0) {
        ['Z', 'X', 'C'].forEach((k, j) => keycap(ctx, x0 + j * 90 - 18, sy + 22, 36, k, hot && Math.floor(ph) === j));
        ['LOW', 'MID', 'HIGH'].forEach((k, j) => label(ctx, x0 + j * 90, sy + 56, k, sub));
      } else {
        label(ctx, cx, sy + 26, 'AIM LEFT / RIGHT', '#FFFFFF');
        label(ctx, cx, sy + 50, 'WITH THE CURSOR', '#FFFFFF');
      }
      label(ctx, cx, r[3] - 42, desc, sub);
      if (tag) label(ctx, cx, r[3] - 22, tag, UI.gold, { font: 'small' });
    });
    label(ctx, 320, 72, 'you can switch this later in SETTINGS', sub);
  }

  drawColors(ctx) {
    const on = i => i === this.sel || i === this.hov;
    label(ctx, 320, 92, 'this recolors the whole site', sub);
    for (let i = 0; i < SWATCHES.length; i++) {
      const r = swRect(i), lift = on(i) ? -4 : 0;
      rect(ctx, r[0] + 4, r[1] + 5, r[2] + 4, r[3] + 5, '#000000', 0.6);
      rect(ctx, r[0], r[1] + lift, r[2], r[3] + lift, SWATCHES[i]);
      rect(ctx, r[0], r[3] + lift - 8, r[2], r[3] + lift, merge(SWATCHES[i], '#000000', 0.35));
      ctx.save(); ctx.strokeStyle = on(i) ? '#FFFFFF' : '#00000088'; ctx.lineWidth = on(i) ? 3 : 1;
      ctx.strokeRect(r[0] + 1.5, r[1] + lift + 1.5, r[2] - r[0] - 3, r[3] - r[1] - 3); ctx.restore();
      if (i === this.col) spr(ctx, 'spr_heart', 0, (r[0] + r[2]) / 2 - 8, r[3] + 12);
    }
    const r0 = swRect(0); // the site's own pink
    drawText(ctx, 'small', (r0[0] + r0[2]) / 2, r0[1] - 16, 'RECOMMENDED', { halign: 'center', color: UI.gold });
    // live preview of the pick on real UI pieces
    const px1 = 120, px2 = 520, py = 238;
    rect(ctx, px1, py, px2, 400, '#000000', 0.35);
    rect(ctx, px1, py, px2, py + 2, UI.blue);
    label(ctx, 320, py + 10, 'PREVIEW', UI.gold);
    ribbon(ctx, 150, py + 44, 330, py + 82, 14, UI.gold, '#FFFFFF');
    drawText(ctx, 'main', 240, py + 55, 'PLAY', { halign: 'center', color: UI.ink });
    ribbon(ctx, 150, py + 96, 330, py + 134, 14, '#24143A', UI.blue);
    drawText(ctx, 'main', 240, py + 107, 'SETTINGS', { halign: 'center', color: UI.gold });
    rect(ctx, 356, py + 44, 490, py + 134, '#120A1C');
    rect(ctx, 356, py + 44, 490, py + 66, UI.blue);
    drawText(ctx, 'main', 364, py + 48, 'CARD', { color: '#FFFFFF' });
    rect(ctx, 372, py + 92, 474, py + 104, '#2A1A3A');
    rect(ctx, 372, py + 92, 372 + 102 * (0.5 + 0.5 * Math.sin(this.t / 40)), py + 104, UI.blue);
  }
}
