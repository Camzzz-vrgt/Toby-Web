// "Now playing" logo — Ch1's obj_fieldmuslogo: the real spr_fieldmuslogo
// note+squiggle (its baked title swapped for our track name in the same
// white/navy style), 2x scale, slides in, holds, sweeps left while fading.
import A from './assets.js';
import { newCanvas } from './gfx.js';
import { drawText, textWidth } from './font.js';

export const TRACK_NAMES = {
  'menu_blackfriday.mp3': 'Black Friday',
  'menu_ramb.mp3': 'Ramb',
  'menu_friend.mp3': 'FRIEND Shop',
};

const PREFIX_W = 29; // note + squiggle columns of spr_fieldmuslogo

export class MusLogo {
  constructor(track) {
    this.name = TRACK_NAMES[track] || 'Unknown Tune';
    this.siner = 0; this.offx = 0; this.alpha = 0; this.dead = false; this.acc = 0; this.img = null;
  }
  get t() { return this.siner; }
  set t(v) { while (this.siner < v && !this.dead) this.tick(); }
  // exact obj_fieldmuslogo Step (30fps ticks)
  tick() {
    this.siner += 1;
    if (this.siner <= 30) { this.offx += 2 - this.siner / 15; if (this.alpha < 1) this.alpha += 0.05; }
    if (this.siner >= 120) { this.offx += -8 + this.siner / 15; this.alpha -= 1 / 30; if (this.alpha <= 0) this.dead = true; }
  }
  step() { this.acc ^= 1; if (!this.acc) return; this.tick(); } // our loop is 60fps
  build() {
    const src = A.sprites.spr_fieldmuslogo?.[0];
    if (!src) return null;
    const tw = textWidth('main', this.name), h = src.height, W = PREFIX_W + tw + 4;
    const c = newCanvas(W, h), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, PREFIX_W, h, 0, 0, PREFIX_W, h);
    // text: white glyphs + 4-dir 1px navy outline, like the baked title
    const t = newCanvas(W, h), tg = t.getContext('2d');
    drawText(tg, 'main', PREFIX_W + 2, 1, this.name, { color: '#FFFFFF' });
    const s = tg.getImageData(0, 0, W, h).data, d = g.getImageData(0, 0, W, h), p = d.data;
    const on = (x, y) => x >= 0 && y >= 0 && x < W && y < h && s[(y * W + x) * 4 + 3] > 127;
    for (let y = 0; y < h; y++) for (let x = PREFIX_W; x < W; x++) {
      const i = (y * W + x) * 4;
      const col = on(x, y) ? [255, 255, 255] : (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) ? [17, 31, 151] : null;
      if (col) { p[i] = col[0]; p[i + 1] = col[1]; p[i + 2] = col[2]; p[i + 3] = 255; }
    }
    g.putImageData(d, 0, 0);
    return c;
  }
  draw(ctx, right = 640) {
    if (this.dead || this.alpha <= 0) return;
    if (!this.img) this.img = this.build();
    if (!this.img) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha *= Math.min(1, this.alpha);
    ctx.drawImage(this.img, Math.round(right - this.img.width * 2 - 34 + this.offx), 2, this.img.width * 2, this.img.height * 2);
    ctx.restore();
  }
}
