// DELTARUNE bitmap fonts (extracted atlases) with GML draw_text semantics:
// halign/valign, x/y scale, flat or 4-corner gradient color, draw_text_outline.
import { tinted, newCanvas } from './gfx.js';

const fonts = {};
export const fontReady = name => !!fonts[name];
const FILES = { main: 'fnt_main', mainbig: 'fnt_mainbig', '8bit': 'fnt_8bit', small: 'fnt_small' };

export async function loadFonts() {
  await Promise.all(Object.entries(FILES).map(async ([key, file]) => {
    const [meta, img] = await Promise.all([
      fetch(`./assets/fonts/${file}.json`).then(r => r.json()),
      new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = `./assets/fonts/${file}.png`; }),
    ]);
    const g = {};
    let lh = 0;
    for (const gl of meta.glyphs) { g[gl.ch] = gl; lh = Math.max(lh, gl.h); }
    fonts[key] = { img, g, lh, space: g[32]?.shift ?? 6 };
  }));
}

export function textWidth(font, str) {
  const f = fonts[font];
  let w = 0;
  for (const ch of str) w += f.g[ch.codePointAt(0)]?.shift ?? f.space;
  return w;
}
export const lineHeight = font => fonts[font].lh;

function glyphs(ctx, f, src, x, y, str, xs, ys) {
  let pen = 0;
  for (const ch of str) {
    const gl = f.g[ch.codePointAt(0)];
    if (!gl) { pen += f.space; continue; }
    if (gl.w > 0 && gl.h > 0)
      ctx.drawImage(src, gl.x, gl.y, gl.w, gl.h, x + (pen + gl.offset) * xs, y, gl.w * xs, gl.h * ys);
    pen += gl.shift;
  }
}

let scratch;
// opts: xs, ys, color | grad:[top,bottom], halign: left|center|right, valign: top|middle|bottom,
//       alpha, outline: color (1px 8-dir, unscaled like draw_text_outline)
export function drawText(ctx, font, x, y, str, o = {}) {
  const f = fonts[font];
  if (!f || str === '' || str == null) return;
  str = String(str);
  const xs = o.xs ?? 1, ys = o.ys ?? xs;
  const w = textWidth(font, str) * xs, h = f.lh * ys;
  if (o.halign === 'center') x -= w / 2; else if (o.halign === 'right') x -= w;
  if (o.valign === 'middle') y -= h / 2; else if (o.valign === 'bottom') y -= h;
  x = Math.round(x); y = Math.round(y);
  ctx.save();
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  if (o.outline) {
    const s = o.os ?? 1, src = tinted(f.img, o.outline, true);
    for (const [dx, dy] of [[-s, 0], [-s, -s], [-s, s], [s, 0], [s, s], [s, -s], [0, s], [0, -s]])
      glyphs(ctx, f, src, x + dx, y + dy, str, xs, ys);
  }
  if (o.grad) {
    const cw = Math.ceil(w) + 4, ch = Math.ceil(h) + 4;
    if (!scratch || scratch.width < cw || scratch.height < ch)
      scratch = newCanvas(Math.max(cw, scratch?.width || 0), Math.max(ch, scratch?.height || 0));
    const s = scratch.getContext('2d');
    s.imageSmoothingEnabled = false;
    s.clearRect(0, 0, scratch.width, scratch.height);
    s.globalCompositeOperation = 'source-over';
    glyphs(s, f, f.img, 0, 0, str, xs, ys);
    s.globalCompositeOperation = 'source-in';
    const gr = s.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, o.grad[0]); gr.addColorStop(1, o.grad[1]);
    s.fillStyle = gr; s.fillRect(0, 0, cw, ch);
    ctx.drawImage(scratch, 0, 0, cw, ch, x, y, cw, ch);
  } else {
    glyphs(ctx, f, tinted(f.img, o.color ?? '#FFFFFF', true), x, y, str, xs, ys);
  }
  ctx.restore();
}

// draw a single glyph centered (halign center, valign middle) — used by lyrics
export function drawGlyphCentered(ctx, font, x, y, ch, xs, ys, color) {
  const f = fonts[font];
  const gl = f.g[ch.codePointAt(0)];
  if (!gl) return;
  const w = gl.shift * xs, h = f.lh * ys;
  const src = tinted(f.img, color, true);
  ctx.drawImage(src, gl.x, gl.y, gl.w, gl.h, Math.round(x - w / 2 + gl.offset * xs), Math.round(y - h / 2), gl.w * xs, gl.h * ys);
}
