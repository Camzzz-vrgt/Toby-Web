// Gameplay renderer — port of obj_rhythmgame Draw_0 + scr_rhythmgame_draw_*.
// All coordinates are the original 640x480 room coordinates (freeplay y = 0).
import { spr, rect, rectOutline, merge, hsv, C, newCanvas } from './gfx.js';
import { drawText } from './font.js';
import A from './assets.js';
import { easeIn2 } from './game.js';
import { drawEventScene, drawEventBack, drawEventMid, drawEventTop, eventPerformerSprite } from './events.js';
import { LyricRenderer } from './lyrics.js';

const LEAD_COL = ['#01EA9E', '#17EEFF', '#FFA040'];
const DESS_COL = ['#B5651D', '#ED5807', '#FBE15C']; // her browns + flame-guitar orange/yellow
const NOELLE_COL = ['#FDFFFC', '#9BF7F4', '#5ECCF5']; // icy white + pale cyan (the mod's own lane colors)
const PCOL = g => g.playerChar === 'dess' ? DESS_COL : g.playerChar === 'noelle' ? NOELLE_COL : LEAD_COL;
const SPOT = ['#2D2D2D', '#BD0F17', '#4A7CE8', '#79D7FF'];
const GOLD = '#FFED72';
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const inv = (a, b, v) => (v - a) / (b - a);
const lyricR = new LyricRenderer();

// scr_rhythmgame_get_rainbow_color(trackpos, i) — BRG rainbow hit sparks
const rainbowCol = (tp, i) => {
  const hue = ((tp + tp + i * 0.1) * 3 * 60) % 360;
  const ch = d => Math.round((((Math.sin(d * Math.PI / 180) + 1) * 0.5) * 0.7 + 0.3) * 255);
  return `rgb(${ch(hue)},${ch(hue + 120)},${ch(hue + 240)})`;
};
// BRG hold-strip palettes per instrument [start, end]
const HOLD_MOD = [['#87CEEB', '#4682B4'], ['#FF69B4', '#8B008B'], ['#90EE90', '#228B22']];
const HOLD_DESS = ['#FBE15C', '#ED5807']; // Dess's flame-orange hold strip
const HOLD_NOELLE = ['#FDFFFC', '#5ECCF5']; // Noelle's icy hold strip

function spotlightCol(g, i) {
  if (g.fame >= 12000 && g.combo >= 15) return hsv((g.hue + i * 85) % 255, 43, 223);
  const score = g.fame + g.holdScore;
  let col = merge(SPOT[1], SPOT[2], clamp01(inv(3000, 4000, g.fame)));
  const ss = score - 4000 + i * 2000;
  if (score < 6000) col = merge(SPOT[0], col, clamp01(inv(0, 2000, ss)));
  else col = merge(col, SPOT[3], clamp01(inv(6000, 8000, ss)));
  return col;
}

// pal_swap_set(spr_dw_rhythm_stage_palette, 1): column 0 colors -> column 1 colors
let palCanvas = null;
function paletteStage() {
  if (palCanvas) return palCanvas;
  const src = A.sprites.spr_rhythmgame_bg?.[1], pal = A.sprites.spr_dw_rhythm_stage_palette?.[0];
  if (!src || !pal) return null;
  const pc = newCanvas(pal.width, pal.height), pctx = pc.getContext('2d');
  pctx.drawImage(pal, 0, 0);
  const pd = pctx.getImageData(0, 0, pal.width, pal.height).data, map = new Map();
  for (let y = 0; y < pal.height; y++) {
    const i0 = y * pal.width * 4, i1 = i0 + 4;
    map.set((pd[i0] << 16) | (pd[i0 + 1] << 8) | pd[i0 + 2], [pd[i1], pd[i1 + 1], pd[i1 + 2]]);
  }
  palCanvas = newCanvas(src.width, src.height);
  const c = palCanvas.getContext('2d');
  c.drawImage(src, 0, 0);
  const img = c.getImageData(0, 0, src.width, src.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = map.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    if (r) { d[i] = r[0]; d[i + 1] = r[1]; d[i + 2] = r[2]; }
  }
  c.putImageData(img, 0, 0);
  return palCanvas;
}

export function renderGame(ctx, g, tp, opts = {}) {
  const bgCon = g.bgCon;
  rect(ctx, 0, 0, 639, 479, '#000000');
  const ease = g.chartEase, inv1 = ease - 1;

  // stage — BRG albums/songs swap in their own backdrops + event scenes
  const evScene = drawEventScene(ctx, g);
  if (!evScene && g.palettePos > 0) {
    spr(ctx, 'spr_rhythmgame_bg', 1, 0, 100);
    const pc = paletteStage();
    if (pc) { ctx.save(); ctx.globalAlpha = g.palettePos; ctx.drawImage(pc, 0, 100); ctx.restore(); }
  } else if (!evScene) {
    spr(ctx, 'spr_rhythmgame_bg', bgCon, 0, 100);
    spr(ctx, 'spr_rhythmgame_bg', bgCon, 0, 100, 1, 1, '#FFFFFF', 0.1 + Math.sin(g.bgTimer / 6) * 0.1 * (ease * 0.65), { add: true });
    spr(ctx, 'spr_rhythmgame_bg_mask', 1, 0, 100, 1, 1, '#FFFFFF', ease * 0.65);
  }
  const evAlb = g.ev?.album, evSid = g.ev?.sid;
  // mod: undertale/utyellow/mc albums + songs 40/47 get no spotlights; pizza/fnaf use theirs
  // show the popularity spotlights on every track (pizza/fnaf keep their own themed sprites)
  const noSpots = false;
  const spotSpr = evAlb === 'pizzatower' ? 'spr_rhythmgame_pizza_spotlight' : evAlb === 'fnaf' ? 'spr_rhythmgame_fnaf_spotlight' : 'spr_rhythmgame_spotlight';
  if (!evScene && g.stageCon >= 1) spr(ctx, 'spr_rhythmgame_bg_mask', 0, 0, 100, 1, 1, SPOT[3], (g.stageCon - 1) / 2 + 0.25);
  if (!evScene && (g.missTimer > 0 || g.fame <= 2000)) {
    let glow = g.missTimer / 20;
    if (g.fame <= 2000) glow += Math.sin((g.siner / 20) * Math.PI) * 0.25 + 0.25;
    spr(ctx, 'spr_rhythmgame_bg_mask', 0, 0, 100, 1, 1, SPOT[1], glow, { add: true });
  }

  // spotlights + POPU LARITY + score HUD
  const y0 = 116;
  const rows = [[16, y0 - 50 * ease], [16 + 110 * inv1, y0 + 60 - 30 * ease], [16 + 220 * inv1, y0 + 120 - 10 * ease]];
  const spotScale = spotSpr === 'spr_rhythmgame_spotlight' ? 1 : 2;
  const pair = (r, frame, col, a, add) => {
    if (noSpots) return;
    const [x, y] = rows[r];
    spr(ctx, spotSpr, frame, x, y, spotScale, spotScale, col, a, { add });
    spr(ctx, spotSpr, frame, 640 - x, y, -spotScale, spotScale, col, a, { add });
  };
  pair(0, g.palettePos > 0 ? 0 : bgCon, '#FFFFFF', 1);
  if (ease > 0) {
    spr(ctx, 'spr_rhythmgame_popularity', 0, 60 + 110 * inv1, y0 - 90 + 4, 1, 1, SPOT[2]);
    spr(ctx, 'spr_rhythmgame_popularity', 1, 640 - 60 - 110 * inv1, y0 - 90 + 4, 1, 1, SPOT[2]);
    pair(1, bgCon, '#FFFFFF', 1);
    pair(2, bgCon, '#FFFFFF', 1);
    const th = [12000, 10000, 8000];
    for (let r = 0; r < 3; r++) {
      const col = spotlightCol(g, r);
      pair(r, 5, col, 1);
      if (g.fame >= th[r]) pair(r, 6, col, 0.1, true);
    }
    const plc = PCOL(g);
    drawText(ctx, 'main', 110 + 300 * inv1, 467, 'SCORE', { color: plc[0], valign: 'bottom', outline: '#000000' });
    drawText(ctx, 'mainbig', 20 + 200 * inv1, 470, String(g.finalScore()).padStart(6, '0'), { color: plc[0], valign: 'bottom', outline: '#000000' });
    drawText(ctx, 'main', 530 - 300 * inv1, 467, 'MAX COMBO', { color: plc[1], valign: 'bottom', halign: 'right', outline: '#000000' });
    drawText(ctx, 'mainbig', 620 - 200 * inv1, 470, String(g.maxCombo).padStart(6, '0'), { color: plc[1], valign: 'bottom', halign: 'right', outline: '#000000' });
    if (g.missTimer > 0) for (let r = 0; r < 3; r++) pair(r, 6, SPOT[1], g.missTimer / 20, true);
  }

  // song progress timer — accessory, on by default (ll_songtimer), toggle in settings/pause
  if (g.started && !g.boss && g.trackLength > 0 && localStorage.getItem('ll_songtimer') !== '0') {
    const prog = Math.min(1, Math.max(0, tp) / g.trackLength);
    const tc = PCOL(g)[0];
    const fmt = t => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
    drawText(ctx, 'main', 320, 472, `${fmt(tp)}/${fmt(g.trackLength)}${g.speedRate && g.speedRate !== 1 ? `  @${g.speedRate}X` : ''}`, { halign: 'center', valign: 'bottom', outline: '#000000', color: '#BBBBBB' });
    rect(ctx, 0, 476, 639, 479, '#140A20');
    if (prog > 0) rect(ctx, 0, 476, 639 * prog, 479, tc);
  }

  drawEventBack(ctx, g); // axis data-grid, vine tower, lantern parade

  // player lane — centered at 320, instrument matches the picked character
  const pc = g.playerInst || 0;
  const bottomy = 240 + 300 * inv1, cx = 320;
  const speed = g.notespeed;
  const lead = {
    instrument: pc, cx, notes: g.notes, minNote: g.minNote, holdEnd: g.holdEnd, hitTimer: g.hitTimer,
    hitScore: g.hitScore, hitPink: g.hitPink, combo: g.combo, brightness: g.brightness, invc: g.invc, hurtFlash: g.hurtFlash,
    noteColor: (g.playerChar === 'dess' || g.playerChar === 'noelle') ? PCOL(g) : [LEAD_COL, ['#D1176A', '#EA79C8', '#33CCFF'], ['#008000', '#B5E61D', '#00FF00']][pc],
    fade: g.fade, isPlayer: true, char: g.playerChar, autoPlay: g.auto,
    lastNote: g.lastNote || 0, cooldown: g.cooldown || 0, notex: g.notex ?? 1,
  };
  backing(ctx, g, lead, tp, speed, bottomy);
  const ud = g.mods?.flip, mo = o => bottomy + (ud ? o : -o);
  const whiteness = merge(C.black, C.white, g.brightness);
  if (pc === 0) {
    // the stock pads have kris's teal/blue baked into the sprite — forced-char
    // leads get recolored copies in their own lane colors
    const bspr = g.playerChar === 'dess' ? 'spr_dessbutton' : g.playerChar === 'noelle' ? 'spr_noellebutton' : 'spr_rhythmgame_button';
    spr(ctx, bspr, 0, cx - 20, bottomy, 1, 1, whiteness);
    spr(ctx, bspr, 1, cx + 20, bottomy, 1, 1, whiteness);
    spr(ctx, bspr, 0, cx - 20, bottomy, 1, 1, whiteness, g.hitTimer[0] / 5, { fog: true });
    spr(ctx, bspr, 1, cx + 20, bottomy, 1, 1, whiteness, g.hitTimer[1] / 5, { fog: true });
  } else if (pc === 1) {
    spr(ctx, 'spr_rhythmgame_button', 4, cx - 20, bottomy, 1, 1, whiteness);
    spr(ctx, 'spr_rhythmgame_button', 4, cx + 20, bottomy, 1, 1, whiteness);
    spr(ctx, 'spr_rhythmgame_button', 4, cx - 20, bottomy, 1, 1, whiteness, g.hitTimer[0] / 5, { fog: true });
    spr(ctx, 'spr_rhythmgame_button', 4, cx + 20, bottomy, 1, 1, whiteness, g.hitTimer[1] / 5, { fog: true });
  }
  combo(ctx, lead, bottomy, ud);
  chart(ctx, g, lead, tp, speed, bottomy);
  border(ctx, g, lead, bottomy, true);
  if (pc === 2 && g.started && !g.songDone) {
    // Ralsei's voice orb — slides between the three pitch positions
    const vx = cx - 30 + (g.voice || 0) * 30;
    const oy0 = Math.min(mo(200), mo(-50)), oy1 = Math.max(mo(200), mo(-50));
    rect(ctx, vx - 13, oy0, vx + 13, oy1, '#FFE9A0', 0.07 * g.brightness); // aim column
    spr(ctx, 'spr_whitegradientdown_rhythm', 1, vx, bottomy, 0.45, ud ? -1 : 1, merge(C.black, C.white, g.brightness), 0.7, { add: true });
    spr(ctx, 'spr_rhythmgame_heldnote', 0, vx, bottomy, 1.3, 1.3, merge(C.black, GOLD, g.brightness));
    // key hints under each pitch row: shown through the first few seconds of
    // singing, then faded out so they don't sit on the stage all song
    const hintEnd = (g.notes[0]?.t ?? 0) + 6, hintA = Math.min(1, Math.max(0, hintEnd - tp));
    if (g.vocKeys && hintA > 0) {
      for (let i = 0; i < 3; i++) {
        const lit = Math.abs((g.voice || 0) - i) < 0.5;
        drawText(ctx, 'main', cx - 30 + i * 30, bottomy + (ud ? -26 : 10), 'ZXC'[i], { halign: 'center', color: lit ? C.yellow : '#9A8AB0', outline: '#000000', alpha: hintA });
      }
    }
  }
  if (g.buttonAlpha > 0 && pc !== 2) {
    const a = Math.min(1, Math.max(0, g.buttonAlpha));
    for (const [i, label, x, al] of [[0, 'Z', cx - 80 + ease * 34, 'right'], [1, 'X', cx + 82 - ease * 34, 'left']]) {
      const played = g.hitTimer[i] > 0;
      drawText(ctx, 'main', x, mo(16) + played * 2 * (ud ? -1 : 1), label, { xs: 2, color: played ? C.yellow : C.white, halign: al, outline: '#000000', alpha: a });
    }
  }
  if (g.loseCon >= 1) laneDark(ctx, cx, bottomy, g.fade, ud);

  // side lanes hide on a forced-char solo act
  if (g.song.char !== 'dess' && g.song.char !== 'noelle') {
    for (const c of [g.drums, g.vocals]) {
      if (c.off) continue;
      backing(ctx, g, c, tp, speed, bottomy);
      combo(ctx, c, bottomy, ud);
      chart(ctx, g, c, tp, speed, bottomy);
    }
    for (const c of [g.drums, g.vocals]) {
      if (c.off) continue;
      if (c.instrument === 1 && c.fade < 1 && g.song.id <= 1 && tp > 0) {
        laneDark(ctx, c.cx, bottomy, c.fade, ud);
        if (c.fade <= 0 || c.fade % 0.25 > 0.125) spr(ctx, 'spr_rhythmgame_mute', 0, c.cx, mo(75), 1, 1, merge(C.black, C.white, c.brightness));
      }
      border(ctx, g, c, bottomy, true);
    }
  }

  if (g.boss && g.speedMod >= 2 && ease > 0) {
    const sh = Math.max(0, (g.speedMod - 2) * 1.5), sx = (Math.random() * 2 - 1) * sh, sy = (Math.random() * 2 - 1) * sh;
    const txt = (Number.isInteger(g.speedMod) ? g.speedMod : g.speedMod.toFixed(1)) + 'x';
    for (const [col, o] of [['#330000', 2], ['#FF0000', 0]]) {
      drawText(ctx, 'main', cx + 50 + o + sx, bottomy + 15 + o + sy, txt, { xs: 2, color: col });
      drawText(ctx, 'main', cx + 50 + o + sx, bottomy + 40 + o + sy, 'SPEED', { color: col });
    }
  }

  // performers (drawn above the charts; song events can corrupt/remove/hide them)
  if (!opts.noPerformers && !g.ev?.hidePerformers)
    for (const [pn, p] of Object.entries(g.performers))
      if (p.visible) {
        const dp = eventPerformerSprite(g, p, pn);
        if (dp) spr(ctx, dp.sprite, dp.frame, p.x + (p.drawOff || 0), dp.y, 2, 2);
      }
  drawEventMid(ctx, g, tp); // petals, mew dancers, lyric heads, chickens, sparks

  if (!opts.noLyrics) lyricR.draw(ctx, g, tp);
  if (g.curHint) drawText(ctx, 'mainbig', 320, 396, g.curHint, { halign: 'center', color: '#FFFF00', outline: '#000000' });
  if (g.boss) bossUI(ctx, g, tp);
  drawEventTop(ctx, g, tp, ctx.canvas); // souls, CRT, glitch bursts, jumpscare
  malwareDraw(ctx, g); // MALWARE: Ch2 popup ads cover the lanes — tap to slam shut
}

// spr_poppup_ad_* windows: scale in, linger ~4s, scale out. Click anywhere on
// the window to slam it shut early (the sprite's own chrome shows the close X).
function malwareDraw(ctx, g) {
  const mw = g.malware;
  if (!mw || !g.started) return;
  for (const w of mw.wins) {
    const k = Math.min(1, w.t / 0.25), e = 1 - (1 - k) * (1 - k);
    const fade = w.t > 5.4 ? Math.max(0, (6 - w.t) / 0.6) : 1;
    const s = 1.5 * (0.15 + 0.85 * e) * (0.3 + 0.7 * fade);
    if (s <= 0.02 || fade <= 0) continue;
    const nF = A.sprites[w.ad]?.length || 1;
    spr(ctx, w.ad, Math.floor(w.t * 5) % nF, w.x, w.y, s, s, '#FFFFFF', fade);
  }
}

// obj_tenna_minigame_ui, minigametype "music"
function bossUI(ctx, g, tp) {
  rect(ctx, 0, 410, 639, 479, '#000000');
  const frac = g.phase === 'round' ? Math.min(1, Math.max(0, (tp - g.chartStart + 45 / 30) / (g.chartEnd - g.chartStart + 45 / 30))) : g.phase === 'intro' ? 0 : 1;
  const barsize = 150 - 150 * frac;
  spr(ctx, 'spr_tenna_minigame_ui', 0, 30, 420, 0.5, 0.5);
  rect(ctx, 56, 424, 56 + 149, 424 + 13, '#FF0000');
  if (barsize > 0) rect(ctx, 56, 424, 56 + barsize - 1, 424 + 13, '#FFFFFF');
  drawText(ctx, 'main', 33, 440, 'SCORE', { xs: 3, ys: 2 });
  drawText(ctx, 'main', 33 + 175, 440, String(g.tennaScore).padStart(3, '0'), { xs: 3, ys: 2, halign: 'right' });
  drawText(ctx, 'main', 272, 422, 'ROUND', { halign: 'center', color: '#808080' });
  drawText(ctx, 'main', 272, 440, g.endless ? `${Math.max(1, g.round)}` : `${Math.max(1, Math.min(g.round, 5))}/5`, { xs: 2, ys: 2, halign: 'center' });
  const shake = [10, -9, 8, -7, 6, -5, 4, -3, 2, -1, 0];
  const blend = k => (g.failCount >= k + 1 ? '#FF0000' : '#FFFFFF');
  drawText(ctx, 'main', 428 - 93, 440, 'MISS', { xs: 3, ys: 2, color: blend(0) });
  for (let k = 0; k < 3; k++) spr(ctx, 'spr_tenna_minigame_ui', 1, 428 + k * 52, 422, 1.1, 1.1, blend(k));
  for (let k = 0; k < 3; k++) {
    if (g.failCount < k + 1) continue;
    const t = g.xShake[k], sx = t >= 4 && t <= 14 ? shake[14 - t] : 0;
    spr(ctx, 'spr_tenna_x', 1, 428 + k * 52 + 22 + sx, 422 + 22);
  }
}

function laneDark(ctx, cx, bottomy, fade, ud) {
  rect(ctx, cx - 40, ud ? bottomy - 50 : bottomy - 200, cx + 40, ud ? bottomy + 200 : bottomy + 50, '#000000', (1 - fade) * 0.5);
}

function damageFlash(c) {
  return c.invc > 0 ? clamp01(c.hurtFlash / 6) : 0;
}

function backing(ctx, g, c, tp, speed, bottomy) {
  const cx = c.cx;
  const ud = g.mods?.flip, dir = ud ? 1 : -1; // UPSIDE DOWN: notes approach from below
  const y0 = ud ? bottomy - 50 : bottomy - 200, y1 = ud ? bottomy + 200 : bottomy + 50;
  rect(ctx, cx - 40, y0, cx + 40, y1, '#000000', 0.75);
  const gray = merge(C.black, C.gray, c.brightness);
  const sAt = g.scrollOf ? g.scrollOf(tp) : tp * speed;
  const ak = c.isPlayer ? g.scrollK || 1 : 1; // keep the beat grid in step with accel-scaled notes
  const posOf = t => ((g.scrollOf ? g.scrollOf(t) : t * speed) - sAt) * ak;
  for (const bt of g.beatTimes) {
    const y = Math.round(bottomy + dir * posOf(bt));
    if (ud ? y < y0 : y > y1) continue;
    if (ud ? y > y1 : y < y0) break;
    rect(ctx, cx - 40, y, cx + 40, y, gray);
  }
  for (const bt of g.barTimes) {
    const y = Math.round(bottomy + dir * posOf(bt));
    if (ud ? y + 1 < y0 : y + 1 > y1) continue;
    if (ud ? y - 1 > y1 : y - 1 < y0) break;
    rect(ctx, cx - 40, y - 1, cx + 40, y + 1, gray);
  }
  const fl = damageFlash(c);
  if (fl > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(ud ? 1 : 0, '#000000'); gr.addColorStop(ud ? 0 : 1, merge(C.black, C.red, fl * c.fade * c.brightness));
    ctx.fillStyle = gr;
    ctx.fillRect(cx - 40, y0, 81, y1 - y0 + 1);
    ctx.restore();
  }
}

function border(ctx, g, c, bottomy, labels) {
  const cx = c.cx;
  const ud = g.mods?.flip, mo = o => bottomy + (ud ? o : -o); // fixed offsets mirror about the pad line
  const y0 = ud ? bottomy - 50 : bottomy - 200, y1 = ud ? bottomy + 200 : bottomy + 50;
  let bc = c.noteColor[1];
  if (c.invc > 0) bc = merge(bc, C.red, damageFlash(c));
  const col = merge(C.black, bc, c.brightness);
  if (labels) {
    const [icon, name] = c.isPlayer && c.char === 'dess'
      ? ['spr_headdess', 'spr_bnamedess']
      : c.isPlayer && c.char === 'noelle'
      ? ['spr_headnoelle', 'spr_bnamenoelle']
      : [['spr_headkris', 'spr_bnamekris'], ['spr_headsusie', 'spr_bnamesusie'], ['spr_headralsei', 'spr_bnameralsei']][c.instrument];
    // hoff = half the banner width so the plate stays centered on the lane
    const hoff = Math.round((A.sprites[name]?.[0]?.width || 45) / 2);
    // dark nameplate backing — the bare name sprites drown on bright album stages
    const x0 = cx - hoff - 22, x1 = cx - hoff + 22 + (A.sprites[name]?.[0]?.width || 48);
    const py0 = Math.min(mo(204), mo(237)), py1 = Math.max(mo(204), mo(237));
    rect(ctx, x0, py0, x1, py1, '#000000', 0.8);
    rectOutline(ctx, x0, py0, x1, py1, col);
    spr(ctx, icon, 0, cx - hoff - 20, mo(234), 1, 1, merge(C.black, C.white, c.brightness));
    spr(ctx, name, 0, cx - hoff + 20, mo(228), 1, 1, col);
  }
  rectOutline(ctx, cx - 40 + 2, y0 + 2, cx + 40 + 2, y1 + 2, '#000000', 0.5);
  rectOutline(ctx, cx - 41 + 2, y0 - 2, cx + 41 + 2, y1 + 2, '#000000', 0.5);
  rectOutline(ctx, cx - 40, y0, cx + 40, y1, col);
  rectOutline(ctx, cx - 41, y0 - 1, cx + 41, y1 + 1, col);
}

function combo(ctx, c, bottomy, ud) {
  if (c.combo <= 0) return;
  const mo = o => bottomy + (ud ? o : -o);
  const txt = c.combo > 999 ? 'BIG' : String(c.combo);
  drawText(ctx, 'main', c.cx + 2, mo(121), txt, { xs: c.combo >= 100 ? 3.5 : 5, ys: 5, grad: ['#666666', '#BBBBBB'], halign: 'center', alpha: 0.25 });
  drawText(ctx, 'main', c.cx + 2, mo(60), 'COMBO', { xs: 2, grad: ['#BBBBBB', '#DDDDDD'], halign: 'center', alpha: 0.25 });
}

function noteSprite(ctx, c, cx, y, type, color) {
  if (c.instrument === 2) spr(ctx, 'spr_rhythmgame_heldnote', 0, cx - 30 + type * 30, y, 1, 1, color);
  else if (c.instrument === 1 && type === 2) rect(ctx, cx - 45, y - 1, cx + 45, y + 1, color);
  else spr(ctx, 'spr_rhythmgame_note', 0, cx - 20 + type * 40, y, 1, 1, color);
}

// dir: -1 strips extend upward (normal), +1 downward (UPSIDE DOWN)
function noteLong(ctx, c, cx, y, type, len, color, active, pal, dir = -1) {
  let x;
  if (c.instrument === 2) {
    x = cx - 30 + type * 30;
    spr(ctx, 'spr_rhythmgame_heldnote', 0, x, y + dir * len, 1, 1, color);
    spr(ctx, 'spr_rhythmgame_heldnote', 0, x, y, 1, 1, color);
  } else x = cx - 20 + type * 40;
  rect(ctx, x - 3, Math.min(y, y + dir * len), x + 3, Math.max(y, y + dir * len), color);
  if (active) {
    const [sCol, eCol] = pal || [C.yellow, C.orange];
    const end = merge(C.black, merge(sCol, eCol, clamp01(inv(y, y - 40, y + dir * len))), c.brightness);
    const start = merge(C.black, sCol, c.brightness);
    if (c.instrument === 2) spr(ctx, 'spr_rhythmgame_heldnote', 0, x, y + dir * len, 1, 1, end);
    const gr = ctx.createLinearGradient(0, y + dir * len, 0, y);
    gr.addColorStop(0, end); gr.addColorStop(1, start);
    ctx.fillStyle = gr;
    ctx.fillRect(x - 3, Math.min(y, y + dir * len), 7, Math.abs(len) + 1);
  }
}

function chart(ctx, g, c, tp, speed, bottomy) {
  const cx = c.cx, br = c.brightness, fl = damageFlash(c);
  const ud = g.mods?.flip, dir = ud ? 1 : -1, bs = ud ? -1 : 1; // UPSIDE DOWN flips scroll dir + beam dir
  const y0 = ud ? bottomy - 50 : bottomy - 200, y1 = ud ? bottomy + 200 : bottomy + 50;
  const mod = !!g.song.brg; // BRG songs use the mod's recolored beams/holds
  const s39 = mod && g.song.sid === 39 && c.instrument === 2; // Cutie Mew Mew Magic: pink vocals
  const nc = s39 ? [0, 1, 2].map(() => merge(C.black, merge('#F06496', C.red, fl), br))
    : c.noteColor.map(col => merge(C.black, merge(col, C.red, fl), br));
  const yellow = merge(C.black, merge(C.yellow, C.red, fl), br);
  const gold = merge(C.black, GOLD, br);
  const orange = merge(C.black, merge(C.orange, C.red, fl), br);
  const white = merge(C.black, merge(C.white, C.red, fl), br);
  const gray = merge(C.black, merge(C.gray, C.red, fl), br);
  // mod palette: lead light_blue, drums light_magenta, vocals light_green
  // drum lane special notes read blue — magenta-on-magenta was indistinguishable
  const specC = c.instrument === 1 ? '#30B8FF' : '#FF1493';
  const pinkC = merge(C.black, specC, br);
  const beamMod = [
    merge(C.black, g.playerChar === 'dess' ? '#ED5807' : g.playerChar === 'noelle' ? '#9BF7F4' : '#87CEEB', br),
    merge(C.black, '#FF69B4', br),
    s39 ? merge(C.black, 'rgb(255,145,175)', br) : merge(C.black, '#90EE90', br),
  ];

  if (c.instrument === 1) {
    spr(ctx, 'spr_rhythmgame_button', 4, cx - 20, bottomy, 1, 1, nc[0]);
    spr(ctx, 'spr_rhythmgame_button', 4, cx + 20, bottomy, 1, 1, nc[1]);
  }
  if (c.instrument === 2) {
    rect(ctx, cx - 40, bottomy - 2, cx + 40, bottomy + 2, '#000000');
    rect(ctx, cx - 40, bottomy - 1, cx + 40, bottomy + 1, orange);
    for (let i = 0; i < 3; i++) {
      if (c.hitTimer[i] > 0) {
        const beam = easeIn2(c.hitTimer[i] / 5);
        const [b1, b2] = mod && g.rainbowMode ? [rainbowCol(tp, i + 35), rainbowCol(tp, i + 36)]
          : mod ? [beamMod[2], white] : [gold, white];
        spr(ctx, 'spr_whitegradientdown_rhythm', 1, cx - 30 + 30 * i, bottomy, beam * 0.75, bs, b1);
        spr(ctx, 'spr_whitegradientdown_rhythm', 2, cx - 30 + 30 * i, bottomy, beam * 0.75, bs, b2);
        if (c.lastNote !== i && c.cooldown > 1) c.notex = clamp01(c.lastNote - i) * 6;
        else if (c.cooldown <= 1) c.notex = 0;
        c.lastNote = i; c.cooldown = 2;
      }
    }
    if (c.cooldown > 0) {
      const ac = c.cooldown >= 1.9 ? (mod ? (g.rainbowMode ? rainbowCol(tp, 30) : beamMod[2]) : yellow) : white;
      spr(ctx, 'spr_custommenu_arrow', 0, cx - 30 + 30 * c.lastNote + c.notex, bottomy + 10, 1, -2, ac, clamp01(c.cooldown));
    }
  } else {
    for (let i = 0; i < 2; i++) {
      if (c.hitTimer[i] <= 0) continue;
      const beam = easeIn2(c.hitTimer[i] / 5), e = c.hitTimer[i] / 5;
      const side = i * 2 - 1, cenx = cx + 20 * side;
      let score = 0, cool = false, col = white;
      const hp = mod && c.hitPink && c.hitPink[i];
      if (c.instrument === 0) { score = c.hitScore[i]; cool = score >= 100; col = cool ? (mod ? (hp ? pinkC : beamMod[0]) : gold) : white; }
      if (c.instrument === 1) {
        if (c.isPlayer) { score = c.hitScore[i]; cool = score >= 100; col = cool ? (mod ? (hp ? pinkC : beamMod[1]) : gold) : white; }
        else if (c.autoPlay) { score = 100; cool = true; col = mod ? (hp ? pinkC : beamMod[1]) : gold; }
        spr(ctx, 'spr_rhythmgame_button', 3, cenx, bottomy, 1, 1, white, e);
      }
      if (g.fame >= 12000 && score > 0)
        spr(ctx, 'spr_rhythmgame_note_hit', (1 - beam) * 2.9, cenx + side * (1 - e) * 2, bottomy, 2 - beam, (2 - beam) * bs, merge(white, col, 1 - e), e);
      if (cool) {
        const [b1, b2] = mod && g.rainbowMode
          ? [rainbowCol(tp, i + (c.instrument === 1 ? 15 : 5)), rainbowCol(tp, i + (c.instrument === 1 ? 16 : 6))]
          : mod ? [hp ? pinkC : beamMod[c.instrument], white] : [gold, white];
        spr(ctx, 'spr_whitegradientdown_rhythm', 1, cenx, bottomy, beam, bs, b1);
        spr(ctx, 'spr_whitegradientdown_rhythm', 2, cenx, bottomy, beam, bs, b2);
      } else spr(ctx, 'spr_whitegradientdown_rhythm', 0, cenx, bottomy, beam, bs, white);
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - 40, y0, 81, y1 - y0 + 1);
  ctx.clip();
  const skip = c.instrument !== 1 && g.song.id === 0;
  const sAt = g.scrollOf ? g.scrollOf(tp) : tp * speed;
  const ak = c.isPlayer ? g.scrollK || 1 : 1; // ACCELERATION: combo-scaled scroll speed (player lane only)
  const posOf = t => ((g.scrollOf ? g.scrollOf(t) : t * speed) - sAt) * ak;
  const pink = merge(C.black, specC, c.brightness);
  const blind = c.isPlayer && g.mods?.blind, ghost = c.isPlayer && g.mods?.ghost;
  const modCol = (n, col, d) => { // COLOR BLIND: gray until a white flash, real color only just before the pad
    if (!blind || n.alive !== 1 || n.death || n.pink) return col;
    return d > 55 ? gray : d > 40 ? white : col;
  };
  // drum crash bars (type 2) draw underneath the regular notes, subdued
  if (c.instrument === 1) {
    for (let i = Math.max(c.minNote - 8, 0); i < c.notes.length; i++) {
      const n = c.notes[i];
      if (n.type !== 2) continue;
      const t = skip ? g.noteskip(n.t) : n.t;
      const d = posOf(t), y = bottomy + dir * d;
      if (ud ? y > 500 : y < -20) { if (n.t - tp > 10) break; continue; }
      if (!(n.alive === 1 || n.score <= 0)) continue;
      const barCol = modCol(n, n.alive !== 1 ? gray : n.death ? '#FF5050' : n.pink ? pink : '#C8CCDA', d);
      ctx.globalAlpha = ghost && n.alive === 1 ? clamp01((d - 30) / 110) : 1;
      rect(ctx, cx - 42, y - 2, cx + 42, y + 2, barCol, 0.85 * br);
      ctx.globalAlpha = 1;
    }
  }
  for (let i = Math.max(c.minNote - 8, 0); i < c.notes.length; i++) {
    const n = c.notes[i];
    let t = skip ? g.noteskip(n.t) : n.t;
    let end = n.end > 0 && skip ? g.noteskip(n.end) : n.end;
    let d = posOf(t), y = bottomy + dir * d;
    if (ud ? y > 500 : y < -20) { if (n.t - tp > 10) break; continue; }
    if (!(i >= c.minNote || n.score <= 0)) continue;
    if (!(n.alive === 1 || n.score <= 0)) continue;
    let col = n.alive === 1 ? (n.death ? '#FF0000' : n.pink ? pink : nc[n.type]) : gray;
    if (n.score >= 100) col = yellow; else if (n.score >= 30) col = orange;
    col = modCol(n, col, d);
    if (n.score < 0 && end > 0 && n.alive === 0) { t -= n.score; d = posOf(t); y = bottomy + dir * d; }
    ctx.globalAlpha = ghost && n.alive === 1 ? clamp01((d - 30) / 110) : 1;
    if (!(c.instrument === 1 && n.type === 2)) noteSprite(ctx, c, cx, y, n.type, col);
    if (end > 0) noteLong(ctx, c, cx, y, n.type, posOf(end) - posOf(t), col, false, null, dir);
    ctx.globalAlpha = 1;
  }
  const cnt = c.instrument === 0 ? 1 : 2;
  for (let i = 0; i <= cnt; i++) {
    if (!(c.holdEnd[i] > 0)) continue;
    const hp = c.holdPink && c.holdPink[i];
    const pal = hp ? [pinkC, c.instrument === 1 ? '#1470B8' : '#C71585'] : mod ? (c.instrument === 0 && g.playerChar === 'dess' ? HOLD_DESS : c.instrument === 0 && g.playerChar === 'noelle' ? HOLD_NOELLE : HOLD_MOD[c.instrument]) : null;
    const hc = hp ? pink : mod ? HOLD_MOD[c.instrument][0] : orange;
    noteLong(ctx, c, cx, bottomy, i, posOf(c.holdEnd[i]), hc, true, pal, dir);
    noteSprite(ctx, c, cx, bottomy, i, hp ? pink : yellow);
  }
  ctx.restore();
}
