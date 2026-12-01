// Title screen + album select, in the castle-TV style of the door room.
import { spr, rect, rectOutline, merge, drawSmooth } from './gfx.js';
import { drawText, textWidth, lineHeight } from './font.js';
import { darkbox, ribbon, panel, pill, inRect, UI } from './ui.js';
import { loadImage } from './assets.js';
import A from './assets.js';
import { ALBUMS } from './songs.js';

// title-screen spotlight: Birdbrain, Dess's song, then crowd favourites
const FEATURED = ['brg34', 'cst2', 'cst15', 'cst0', 'brg5', 'brg26', 'brg15', 'brg41', 'brg56'];
import { input } from './input.js';

const easeOut = k => 1 - (1 - k) * (1 - k);
// clickable credit link, bottom-right of the title screen
export const CAMZZZ_RECT = [480, 450, 630, 476];
// clickable tutorial shortcut, top-right
export const TUT_RECT = [485, 14, 630, 46];
export const DMCA_RECT = [296, 452, 344, 474];
export const DISCORD_RECT = [485, 54, 630, 86];
// SONG MAKER, bottom-left on the floor — sits on top of the waveform for a short stretch
export const MAKER_RECT = [24, 392, 204, 426];

// shared menu backdrop: dark room, slow star field, deep blue floor
export function menuBg(ctx, t, camX = 0) {
  rect(ctx, 0, 0, 639, 479, '#000000');
  for (let x = -((camX * 0.25) % 160) - 160; x < 640; x += 160)
    for (let y = 0; y < 480; y += 160) spr(ctx, 'spr_dw_tv_starbgtile', t * 0.15, x, y, 2, 2, UI.blue, 0.2, { fog: 'hue' });
  rect(ctx, 0, 368, 639, 479, '#160A22');
  rect(ctx, 0, 368, 639, 369, UI.blue, 0.5);
}

// Pixel Icon Library (HackerNoon, CC BY 4.0) icons beside each button label
const MENU_ICON = { play: 'spr_icon_play', settings: 'spr_icon_gear', credits: 'spr_icon_star' };
function icon(ctx, kind, x, y, col) {
  const name = MENU_ICON[kind];
  if (name) spr(ctx, name, 0, x - 1, y - 8, 1, 1, col);
}

const BTN = { x: 36, y: 200, w: 262, h: 42, gap: 54, slant: 14 };
const CARD = [366, 120, 616, 340];

export class Title {
  constructor(music) {
    this.m = music; this.sel = 0; this.t = 0; this.result = null; this.hot = [0, 0, 0, 0]; this.ft = 0;
    this.opts = [['PLAY', 'play'], ['SETTINGS', 'settings'], ['CREDITS', 'credits']];
    this.feat = FEATURED.map(k => {
      for (const a of ALBUMS) { const s = a.songs.find(x => x?.key === k); if (s) return { s, a }; }
    }).filter(Boolean);
    for (const { s } of this.feat) if (s.cover) loadImage(`fsong_${s.key}`, `assets/brg/${s.cover}`);
    this.songCount = ALBUMS.reduce((n, a) => n + a.songs.length, 0);
  }
  featIdx() { return Math.floor(this.ft / 300) % this.feat.length; }
  dotRect(d) {
    const x = CARD[2] - 14 - (this.feat.length - 1 - d) * 11;
    return [x - 3, CARD[1] + 6, x + 8, CARD[1] + 20];
  }
  btnRect(i) {
    const y = BTN.y + i * BTN.gap;
    return [BTN.x, y, BTN.x + BTN.w, y + BTN.h];
  }
  // pointer support: hover selects, click confirms
  hover(p) {
    for (let i = 0; i < this.opts.length; i++)
      if (inRect(p, this.btnRect(i)) && this.sel !== i) { this.sel = i; this.m.sfx('snd_menumove.wav'); }
    if (inRect(p, MAKER_RECT) && this.sel !== 3) { this.sel = 3; this.m.sfx('snd_menumove.wav'); }
  }
  click(p) {
    for (let i = 0; i < this.opts.length; i++)
      if (inRect(p, this.btnRect(i))) { this.sel = i; this.m.sfx('snd_select.wav'); this.result = this.opts[i][1]; return true; }
    if (inRect(p, MAKER_RECT)) { this.sel = 3; this.m.sfx('snd_select.wav'); this.result = 'maker'; return true; }
    for (let d = 0; d < this.feat.length; d++)
      if (inRect(p, this.dotRect(d))) { this.m.sfx('snd_menumove.wav'); this.ft = d * 300 + 20; return true; }
    if (inRect(p, CARD) && this.feat.length) { this.m.sfx('snd_select.wav'); const f = this.feat[this.featIdx()]; this.result = { album: f.a.key, song: f.s.key }; return true; }
    return false;
  }
  step(p) {
    this.t++; this.ft++;
    const N = this.opts.length + 1; // + the song maker button on the floor
    if (p.up) { this.sel = (this.sel + N - 1) % N; this.m.sfx('snd_menumove.wav'); }
    if (p.down) { this.sel = (this.sel + 1) % N; this.m.sfx('snd_menumove.wav'); }
    if (p.confirm) { this.m.sfx('snd_select.wav'); this.result = this.sel === 3 ? 'maker' : this.opts[this.sel][1]; }
    for (let i = 0; i < this.hot.length; i++) this.hot[i] += ((i === this.sel ? 1 : 0) - this.hot[i]) * 0.3;
  }
  draw(ctx) {
    menuBg(ctx, this.t);
    // soft vertical vignette so the panels sit on something
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    const an = parseInt(UI.blue.slice(1), 16);
    g.addColorStop(0, `rgba(${an >> 16},${an >> 8 & 255},${an & 255},0.18)`); g.addColorStop(0.6, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 480);

    // logo, top-left, aligned to the button column
    const logo = A.sprites.logo?.[0];
    if (logo) {
      // the PNG is padded — draw only the art's bounding box (41,182 716x264)
      const [bx, by, bw, bh] = [41, 182, 716, 264], w = BTN.w;
      drawSmooth(ctx, logo, bx, by, bw, bh, BTN.x, 70, w, w * bh / bw);
    } else drawText(ctx, 'mainbig', BTN.x, 40, 'LIGHTNERS LIVE WEB');

    // main buttons
    for (const [i, [label, key]] of this.opts.entries()) {
      const [x1, y1, x2, y2] = this.btnRect(i), k = this.hot[i], dx = k * 14;
      ribbon(ctx, x1 + 5 + dx, y1 + 5, x2 + 5 + dx, y2 + 5, BTN.slant, '#000000', null, 0.6);
      const fill = k > 0.5 ? '#FFD800' : 'rgba(26,12,40,0.88)';
      ribbon(ctx, x1 + dx, y1, x2 + dx, y2, BTN.slant, fill, k > 0.5 ? '#FFFFFF' : UI.blue);
      // accent stripe on the leading edge
      ribbon(ctx, x1 + dx, y1, x1 + dx + 24, y2, BTN.slant, k > 0.5 ? '#FFFFFF' : UI.blue, null, 0.9);
      const tc = k > 0.5 ? '#1E1028' : '#FFFFFF';
      drawText(ctx, 'mainbig', x1 + 44 + dx, y1 + 6, label, k > 0.5 ? { color: tc } : { color: tc, outline: '#000000' });
      icon(ctx, key, x2 - 44 + dx, y1 + BTN.h / 2, tc);
      if (k > 0.5) spr(ctx, 'spr_heart', 0, x1 - 22 + dx, y1 + 13 + Math.sin(this.t / 8) * 2);
    }

    // featured album card (rotates every ~5s)
    const [cx1, cy1, cx2, cy2] = CARD, chov = inRect(input.mouse, CARD);
    ribbon(ctx, cx1 + 5, cy1 + 5, cx2 + 5, cy2 + 5, 0, '#000000', null, 0.6);
    rect(ctx, cx1, cy1, cx2, cy2, 'rgba(26,12,40,0.92)');
    rectOutline(ctx, cx1, cy1, cx2, cy2, chov ? '#FFFF00' : UI.blue);
    rect(ctx, cx1, cy1, cx2, cy1 + 26, chov ? '#FFD800' : UI.blue);
    drawText(ctx, 'main', cx1 + 10, cy1 + 6, 'FEATURED SONG', { color: chov ? '#1E1028' : '#FFFFFF' });
    if (this.feat.length) {
      const idx = this.featIdx(), { s: a, a: alb } = this.feat[idx];
      const fade = Math.min(1, (this.ft % 300) / 20, (300 - this.ft % 300) / 20);
      for (let d = 0; d < this.feat.length; d++) {
        const r = this.dotRect(d), dh = inRect(input.mouse, r);
        rect(ctx, r[0] + 3, r[1] + 4, r[0] + 8, r[1] + 9, d === idx ? '#FFFFFF' : dh ? '#FFFF00' : '#4A1E6A');
      }
      ctx.save(); ctx.globalAlpha = fade;
      const im = A.sprites[`fsong_${a.key}`]?.[0], cs = 112, ix = (cx1 + cx2) / 2 - cs / 2, iy = cy1 + 34;
      rect(ctx, ix - 3, iy - 3, ix + cs + 2, iy + cs + 2, '#000000');
      if (im) ctx.drawImage(im, ix, iy, cs, cs);
      ctx.restore();
      let title = a.name.toUpperCase();
      while (textWidth('main', title) * 2 > cx2 - cx1 - 20 && title.length > 4) title = title.slice(0, -2) + '…';
      drawText(ctx, 'main', (cx1 + cx2) / 2, cy2 - 62, title.replace('……', '…'), { halign: 'center', xs: 2, color: '#FFFF00', outline: '#000000', alpha: fade });
    }
    if (this.feat.length) {
      const { s: fs, a: fa } = this.feat[this.featIdx()];
      let sub = (fs.artist || fa.title).toUpperCase();
      while (textWidth('main', sub) > CARD[2] - CARD[0] - 20 && sub.length > 4) sub = sub.slice(0, -1);
      drawText(ctx, 'main', (cx1 + cx2) / 2, cy2 - 20, sub, { halign: 'center', color: '#C090D8' });
    }

    // animated waveform along the bottom
    for (let x = 0; x < 640; x += 3) {
      const y = 404 + Math.sin(x * 0.045 + this.t * 0.22) * 4 + Math.sin(x * 0.11 - this.t * 0.35) * 2;
      rect(ctx, x, y, x + 3, y + 2, '#FFFFFF');
      const y2 = y + 9 + Math.sin(x * 0.07 + this.t * 0.3) * 3;
      rect(ctx, x, y2, x + 3, y2 + 1, UI.blue, 0.5);
    }
    // SONG MAKER button riding on the waves
    {
      const [x1, y1, x2, y2] = MAKER_RECT, k = this.hot[3], on = k > 0.5, dx = k * 6;
      ribbon(ctx, x1 + 5 + dx, y1 + 5, x2 + 5 + dx, y2 + 5, 10, '#000000', null, 0.6);
      ribbon(ctx, x1 + dx, y1, x2 + dx, y2, 10, on ? '#FFD800' : 'rgba(26,12,40,0.94)', on ? '#FFFFFF' : UI.blue);
      ribbon(ctx, x1 + dx, y1, x1 + dx + 18, y2, 10, on ? '#FFFFFF' : UI.blue, null, 0.9);
      const tc = on ? '#1E1028' : '#FFFFFF';
      drawText(ctx, 'main', x1 + 30 + dx, y1 + 9, 'SONG MAKER', { color: tc });
      spr(ctx, 'spr_musical_notes', 0, x2 - 38 + dx, (y1 + y2) / 2, 1, 1, tc); // sprite origin is its centre
      if (on) spr(ctx, 'spr_heart', 0, x1 - 20 + dx, y1 + 9 + Math.sin(this.t / 8) * 2);
    }
    drawText(ctx, 'main', 24, 458, 'UNOFFICIAL FAN PROJECT', { color: '#606060' });
    const dhov = inRect(input.mouse, DMCA_RECT);
    drawText(ctx, 'main', 320, 458, 'DMCA', { halign: 'center', color: dhov ? '#FFFF00' : '#C090D8' });
    const hov = inRect(input.mouse, CAMZZZ_RECT);
    drawText(ctx, 'main', 616, 458, 'SITE BY CAMZZZ', { halign: 'right', color: hov ? '#FFFF00' : '#C090D8' });
    if (hov) spr(ctx, 'spr_heart', 0, 616 - textWidth('main', 'SITE BY CAMZZZ') - 30, 458);

    // TUTORIAL pill, top-right
    pill(ctx, TUT_RECT, 'TUTORIAL', inRect(input.mouse, TUT_RECT));
    const dsh = inRect(input.mouse, DISCORD_RECT), [dx1, dy1, dx2, dy2] = DISCORD_RECT;
    ribbon(ctx, dx1 + 4, dy1 + 4, dx2 + 4, dy2 + 4, 10, '#000000', null, 0.6);
    ribbon(ctx, dx1, dy1, dx2, dy2, 10, dsh ? '#5865F2' : 'rgba(14,14,40,0.88)', dsh ? '#FFFFFF' : '#5865F2');
    spr(ctx, 'spr_icon_discord', 0, dx1 + 13, dy1 + 8, 1, 1, dsh ? '#FFFFFF' : '#8C9EFF');
    drawText(ctx, 'main', (dx1 + dx2) / 2 + 10, (dy1 + dy2) / 2 - lineHeight('main'), 'DISCORD', { halign: 'center', xs: 2, color: dsh ? '#FFFFFF' : '#8C9EFF' });
  }
}

export class Albums {
  constructor(music, selKey) {
    this.m = music; this.albums = ALBUMS.filter(a => a.key !== 'tutorial'); this.sel = Math.max(0, this.albums.findIndex(a => a.key === selKey));
    this.pos = this.sel; this.t = 0; this.result = null;
    for (const a of this.albums) if (a.cover) loadImage(`cover_${a.key}`, `assets/brg/${a.cover}`);
  }
  click(m) {
    if (m.y < 100 || m.y > 260) return;
    const i = this.albums.findIndex((a, k) => Math.abs(320 + (k - this.pos) * 150 - m.x) <= 70);
    if (i < 0) return;
    if (i === this.sel) this.pend = { confirm: true };
    else { this.sel = i; this.m.sfx('snd_menumove.wav'); }
  }
  step(p) {
    if (this.pend) { p = { ...p, ...this.pend }; this.pend = null; }
    this.t++; this.ft++;
    const n = this.albums.length;
    // no wraparound — the carousel stops at the first/last album
    const was = this.sel;
    if (p.left) this.sel = Math.max(0, this.sel - 1);
    if (p.right) this.sel = Math.min(n - 1, this.sel + 1);
    if (this.sel !== was) this.m.sfx('snd_menumove.wav');
    this.pos += (this.sel - this.pos) * 0.25;
    if (p.confirm) { this.m.sfx('snd_select.wav'); this.result = { album: this.albums[this.sel] }; }
    if (p.cancel) { this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }
  }
  draw(ctx) {
    menuBg(ctx, this.t, this.pos * 140);
    drawText(ctx, 'mainbig', 320, 26, 'SELECT AN ALBUM', { halign: 'center', outline: '#000000' });
    const n = this.albums.length;
    for (let i = 0; i < n; i++) {
      const off = i - this.pos;
      const x = 320 + off * 150, y = 110;
      if (x < -90 || x > 730) continue;
      const on = Math.abs(off) < 0.5, a = this.albums[i];
      const size = on ? 132 : 96, alpha = on ? 1 : 0.45;
      const im = A.sprites[`cover_${a.key}`]?.[0];
      rect(ctx, x - size / 2 - 4, y - 4, x + size / 2 + 3, y + size + 3, '#000000', alpha);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (a.key === 'lightners' && A.sprites.logo?.[0]) {
        const lg = A.sprites.logo[0], lsc = Math.min(size / lg.width, size / lg.height);
        rect(ctx, x - size / 2, y, x + size / 2 - 1, y + size - 1, '#101020');
        drawSmooth(ctx, lg, x - lg.width * lsc / 2, y + (size - lg.height * lsc) / 2, lg.width * lsc, lg.height * lsc);
      }
      else if (im) ctx.drawImage(im, x - size / 2, y, size, size);
      else {
        rect(ctx, x - size / 2, y, x + size / 2 - 1, y + size - 1, '#101020');
        spr(ctx, 'spr_dw_castle_tv_sign_guitar', this.t * 0.4, x - 25, y + size / 2 - 17, 2, 2);
      }
      ctx.restore();
      rectOutline(ctx, x - size / 2 - 4, y - 4, x + size / 2 + 3, y + size + 3, on ? '#FFFF00' : '#404060', alpha);
      drawText(ctx, 'main', x, y + size + 12, a.title, { halign: 'center', color: on ? '#FFFF00' : '#808080', outline: '#000000', alpha });
    }
    const a = this.albums[this.sel];
    darkbox(ctx, 24, 330, 616, 474, this.t);
    drawText(ctx, 'mainbig', 58, 364, a.title);
    drawText(ctx, 'main', 58, 402, `${a.songs.length} SONG${a.songs.length === 1 ? '' : 'S'}`, { xs: 2, color: '#BBBBBB' });
  }
}
