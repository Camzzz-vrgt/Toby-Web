// Karaoke lyrics — port of scr_draw_text_monospace (English path) and the
// obj_rhythmgame user event 2 renderer. Unsung text shows the "real" lyric
// (white); as Ralsei sings, the sung part is replaced by the censored lyric
// (blue) whose [N:WORD] tags squeeze a word into N monospace cells.
import { drawGlyphCentered, lineHeight } from './font.js';
import { tinted, newCanvas } from './gfx.js';

const TIMESYNTAX = '-<>+~＜＞＋～';

// returns { starts, ends, lineSwitch } when timing; otherwise draws via ctx
export function monospace(ctx, x0, y0, str, hs = 8, vs = 18, len = -1, timing = false, xsc = 2, ysc = 2, len2 = -1) {
  hs *= xsc; vs *= ysc;
  let length = len > 0 ? len : str.length;
  let width = length * hs;
  let x = x0, y = y0, hspace = hs, scale = 1, prealign = true, midword = false, idx = 0;
  const starts = [], ends = [];
  let lineSwitch = -1;
  const lb = str.indexOf('#') + 1;
  if (lb > 0) {
    y -= vs / 2 - 6;
    if (len === 0) length--;
    if (len2 === 0) width = (lb - 1) * hs;
  }
  if (timing) lineSwitch = 0;
  x += -width / 2 + hs / 2; // halign center
  for (let i = 0; i < str.length; i++) {
    let ch = str[i];
    if (prealign) {
      if (ch === ' ' || ch === '　') { length--; x -= hs; continue; }
      prealign = false;
    }
    if (ch === '[') {
      i++;
      const sub = parseInt(str[i], 10) || 1;
      i += 2;
      let cnt = 0;
      for (let j = i; j < str.length && str[j] !== ']'; j++) if (!TIMESYNTAX.includes(str[j])) cnt++;
      scale = sub / Math.max(1, cnt);
      hspace = hs * scale;
      x += -hs / 2 + hspace / 2;
      ch = str[i];
    } else if (ch === ']') {
      scale = 1;
      x += -hspace / 2 + hs / 2;
      hspace = hs;
      continue;
    }
    if (ch === ' ' || ch === '　') {
      if (midword && timing) { ends[idx] = x - hspace / 2 + 2; idx++; midword = false; }
    } else if (ch === '-') {
      if (timing) { ends[idx] = x - hspace / 2 + 2; idx++; starts[idx] = x - hspace / 2 + 2; }
      continue;
    } else if (ch === '#') {
      if (timing) {
        if (midword) { midword = false; ends[idx] = x - hspace / 2 + 2; idx++; }
        lineSwitch = idx;
      }
      y = y0 + (vs / 2 - 6);
      length = len2 > 0 ? len2 : (len > 0 ? len : str.length) - lb;
      width = length * hs;
      x = x0 - width / 2 + hs / 2;
      continue;
    } else {
      if (!midword && timing) { starts[idx] = x - hspace / 2 - 2; midword = true; }
      if (!timing) drawGlyphCentered(ctx, 'main', x, y, ch, scale * xsc, ysc, '#FFFFFF');
    }
    x += hspace;
  }
  if (midword && timing) ends[idx] = x - hs / 2 + 2;
  return { starts, ends, lineSwitch };
}

// pre-render a lyric line into a 640x100 canvas (origin 320,50)
function renderLine(str, len, len2) {
  const c = newCanvas(640, 100);
  monospace(c.getContext('2d'), 320, 50, str, 8, 18, len, false, 2, 2, len2);
  return c;
}

export class LyricRenderer {
  update(g) {
    let len = g.curLyric.length, len2 = 0;
    const hash = g.curLyric.indexOf('#');
    if (hash >= 0) { len = hash; len2 = g.curLyric.length - (len + 1); }
    this.len2 = len2;
    // lyric_start_index: first vocal note ending after this lyric started
    const tStart = Math.max(0, g.lyrics[g.lyricIdx - 1]?.t ?? 0);
    const v = g.vocalNotes;
    for (let i = g.lyricStartIndex; i < v.length; i++) if (tStart + 0.03 < v[i].end) { g.lyricStartIndex = i; break; }
    const tm = monospace(null, 320, 420, g.censLyric, 8, 18, len, true, 2, 2, len2);
    this.starts = tm.starts; this.ends = tm.ends; this.lineSwitch = tm.lineSwitch;
    const main = renderLine(g.curLyric, len, len2), cens = renderLine(g.censLyric, len, len2);
    this.main = { black: tinted(main, '#000000', true), white: tinted(main, '#FFFFFF', true) };
    this.cens = { white: tinted(cens, '#FFFFFF', true), blue: tinted(cens, '#0000FF', true) };
    g.updateLyrics = false;
  }

  draw(ctx, g, tp) {
    if (!g.curLyric || !g.lyrics.length) return;
    if (g.updateLyrics || !this.main) this.update(g);
    const tx = 320, ty = 420;
    const maxLen = this.ends.length;
    let cur = Math.max(0, maxLen - 1), lerp = 1;
    const v = g.vocalNotes;
    for (let i = 0; i < maxLen; i++) {
      const idx = i + g.lyricStartIndex;
      if (idx >= v.length) break;
      if (tp < v[idx].end) {
        cur = Math.min(Math.max(i, 0), maxLen - 1);
        lerp = Math.min(1, Math.max(0, (tp - v[idx].t) / (v[idx].end - v[idx].t)));
        break;
      }
    }
    let progress = (this.starts[cur] ?? 0) + ((this.ends[cur] ?? 0) - (this.starts[cur] ?? 0)) * lerp;
    if (cur === 0 && tp < (v[g.lyricStartIndex]?.t ?? 0)) progress = tx - 320;
    // once the last word's note ends the line is sung through — it lingers a
    // moment, then fades out instead of waiting for the next line
    const lyricT = g.lyrics[g.lyricIdx - 1]?.t ?? 0;
    const lastN = v[Math.min(g.lyricStartIndex + maxLen - 1, v.length - 1)];
    const doneT = lastN ? Math.max(lastN.end, lastN.t, lyricT) : lyricT + 3;
    const past = tp - doneT;
    if (past > 2) return;
    const fadeA = past > 1.5 ? Math.max(0, 1 - (past - 1.5) / 0.5) : 1;
    const two = this.len2 > 0, early = cur < this.lineSwitch;
    const unsung = two ? (early ? [[progress, ty - 48, 640, ty], [0, ty, 640, ty + 48]] : [[progress, ty, 640, ty + 48]])
      : [[progress, ty - 24, 640, ty + 24]];
    const sung = two ? (early ? [[0, ty - 48, progress, ty]] : [[0, ty - 48, 640, ty], [0, ty, progress, ty + 48]])
      : [[0, ty - 24, progress, ty + 24]];
    const blit = (rects, layers) => {
      ctx.save();
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of rects) ctx.rect(x1, y1, x2 - x1, y2 - y1);
      ctx.clip();
      for (const [im, dx, dy] of layers) ctx.drawImage(im, tx - 320 + dx, ty - 50 + dy);
      ctx.restore();
    };
    ctx.save();
    ctx.globalAlpha *= fadeA;
    blit(unsung, [[this.main.black, -2, 0], [this.main.black, 2, 0], [this.main.black, 0, -2], [this.main.black, 0, 2], [this.main.white, 0, 0]]);
    blit(sung, [[this.cens.white, -2, 0], [this.cens.white, 2, 0], [this.cens.white, 0, -2], [this.cens.white, 0, 2], [this.cens.blue, 0, 0]]);
    ctx.restore();
  }
}
export { lineHeight };
