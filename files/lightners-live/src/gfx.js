// GameMaker-style drawing helpers: draw_sprite_ext with blend color, fog
// silhouettes, merge_color, and GML color constants.
import A from './assets.js';

export const C = {
  black: '#000000', white: '#FFFFFF', gray: '#808080', red: '#FF0000', yellow: '#FFFF00',
  orange: '#FFA040', green: '#008000', lime: '#00FF00', blue: '#0000FF', pink: '#FFC0CB',
};

const rgbCache = new Map();
export function rgb(c) {
  let v = rgbCache.get(c);
  if (!v) {
    if (c.startsWith('rgb')) v = c.match(/[\d.]+/g).slice(0, 3).map(Number);
    else v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    rgbCache.set(c, v);
  }
  return v;
}
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export function merge(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const A1 = rgb(a), B1 = rgb(b);
  return toHex([0, 1, 2].map(i => A1[i] + (B1[i] - A1[i]) * t));
}
// GML make_color_hsv: all components 0..255
export function hsv(h, s, v) {
  h = (h / 255) * 360; s /= 255; v /= 255;
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

// every canvas we create must be nearest-neighbour, or scaled text/sprites blur
export function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').imageSmoothingEnabled = false;
  return c;
}
export function crisp(ctx) { ctx.imageSmoothingEnabled = false; return ctx; }
// hi-res art (the logo) — downscale with smoothing so it isn't nearest-neighbour mangled
export function drawSmooth(ctx, im, ...a) {
  ctx.save();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, ...a);
  ctx.restore();
}

const tintCache = new WeakMap();
// multiply-tint (GML image_blend), fog = solid color silhouette, fog 'hue' = recolour keeping brightness
export function tinted(im, color, fog = false) {
  if (!fog && (color === '#FFFFFF' || !color)) return im;
  // quantize: brightness fades produce a new colour every frame, and an
  // unbounded per-colour canvas cache blows iOS Safari's canvas memory cap
  // (canvases silently go blank -> no chart while audio keeps playing)
  if (color.length === 7 && color[0] === '#') {
    const q = i => Math.min(255, Math.round(parseInt(color.slice(i, i + 2), 16) / 12) * 12).toString(16).padStart(2, '0');
    color = '#' + q(1) + q(3) + q(5);
  }
  let m = tintCache.get(im);
  if (!m) tintCache.set(im, m = new Map());
  if (m.size > 48) m.clear();
  const key = (fog === 'hue' ? 'H' : fog ? 'F' : 'T') + color;
  let c = m.get(key);
  if (!c) {
    c = newCanvas(im.width, im.height);
    const o = c.getContext('2d');
    o.drawImage(im, 0, 0);
    o.globalCompositeOperation = fog === 'hue' ? 'color' : fog ? 'source-in' : 'multiply';
    o.fillStyle = color;
    o.fillRect(0, 0, c.width, c.height);
    if (!fog || fog === 'hue') { o.globalCompositeOperation = 'destination-in'; o.drawImage(im, 0, 0); }
    m.set(key, c);
  }
  return c;
}

export function frameCount(name) { return A.sprites[name]?.length || 0; }

// draw_sprite_ext(sprite, frame, x, y, xscale, yscale, rot(ignored), color, alpha)
export function spr(ctx, name, frame, x, y, xs = 1, ys = 1, color = '#FFFFFF', alpha = 1, opts = {}) {
  const frames = A.sprites[name];
  if (!frames || !frames.length || alpha <= 0) return;
  const n = frames.length;
  const im = frames[((Math.floor(frame) % n) + n) % n];
  if (!im) return;
  const m = A.meta[name] || { ox: 0, oy: 0 };
  const src = tinted(im, color, opts.fog);
  ctx.save();
  if (alpha < 1) ctx.globalAlpha *= alpha;
  if (opts.add) ctx.globalCompositeOperation = 'lighter';
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(xs, ys);
  ctx.drawImage(src, -m.ox, -m.oy);
  ctx.restore();
}

// GML-style inclusive rectangle fill (x1,y1)-(x2,y2)
export function rect(ctx, x1, y1, x2, y2, color, alpha = 1) {
  if (x1 > x2) [x1, x2] = [x2, x1];
  if (y1 > y2) [y1, y2] = [y2, y1];
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x1), Math.round(y1), Math.round(x2 - x1) + 1, Math.round(y2 - y1) + 1);
  ctx.restore();
}
// GML outline rectangle
export function rectOutline(ctx, x1, y1, x2, y2, color, alpha = 1) {
  rect(ctx, x1, y1, x2, y1, color, alpha);
  rect(ctx, x1, y2, x2, y2, color, alpha);
  rect(ctx, x1, y1, x1, y2, color, alpha);
  rect(ctx, x2, y1, x2, y2, color, alpha);
}
