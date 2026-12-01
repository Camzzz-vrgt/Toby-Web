// BRG custom-stage + mid-song event system.
// Port of the mod's album backgrounds (obj_rhythmgame Draw_0 album branch) and
// per-song event objects: obj_rhythmgame_pizzachase_visuals, *_petals,
// *_lyric_heads, axis_visuals, jackenstein_events, jumpscare_shimbers,
// screen_channel_change, the song-68 Flowey sequence, the song-29 soul gather,
// scr_rhythmgame_chicken_screensaver, and the pink/flowery extras.
import { spr, rect, merge, hsv, C, newCanvas } from './gfx.js';
import { drawText } from './font.js';
import A from './assets.js';

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// album -> flat backdrop (mod: global.*_album_selected picks these)
// undertale intentionally absent — the purple stage/band-shift read worse
// than the normal LIGHTNERS LIVE stage, so that album keeps the default.
const ALBUM_BG = {
  utyellow: 'spr_rhythmgame_yellow_bg',
  pizzatower: 'spr_rhythmgame_pizza_bg',
  minecraft: 'spr_mcrhythmgame_bg',
  fnaf: 'spr_rhythmgame_fnaf_bg',
};
// sid -> per-song backdrop overrides (Draw_0 switches on song_id)
const SONG_BG = {
  39: 'spr_mewersgame_bg',            // Cutie Mew Mew Magic
  40: 'spr_floweryrhythmgame_bg',     // Flower Man
  58: 'spr_mcrhythmgame_schlatt_bg',  // Stal
  59: 'spr_mcrhythmgame_nether_bg',   // Pigstep
  60: 'spr_mcrhythmgame_lush_bg',     // Otherside
  61: 'spr_mcrhythmgame_trial_bg',    // Precipice
  62: 'spr_mcrhythmgame_movie_bg',    // Lava Chicken
};
const PIZZACHASE = { 47: 0, 49: 1 };  // It's Pizza Time! / The Death That I Deservioli
const AXIS_SONGS = { 67: 1, 72: 1 };  // Guns Blazing / Retribution
const HEART_SPRS = ['spr_heartaqua', 'spr_heartblue', 'spr_heartgreen', 'spr_heartorange', 'spr_heartpurple', 'spr_heartyellow'];

export function eventReset(g) {
  const sid = g.song.sid, album = g.song.album;
  const ev = g.ev = {
    sid, album,
    bg: SONG_BG[sid] || ALBUM_BG[album] || null,
    hidePerformers: sid in PIZZACHASE,
    utShift: 0,
    crt: album === 'fnaf' || g.song.fx === 'crt',
    vhs: g.song.fx === 'vhs',
    petalsOn: sid === 39 || sid === 40 || g.song.fx === 'petals',
    t: 0,
    petals: [], petalT: 0,
    dancers: sid === 39 ? [{ x: 52, ph: 0 }, { x: 588, ph: 2.1 }] : null,
    axis: AXIS_SONGS[sid] ? { dark: [], lite: [], darkT: 0, liteT: 0 } : null,
    chase: sid in PIZZACHASE ? { gx: 0, bx: 0, k: 0, s: 0, r: 0, pf: 0, bob: 0, debris: [[120, -80, 4.2, 0], [400, -300, 5.1, 1]] } : null,
    flowey: sid === 68 ? { d1: 0, d2: 0, d3: 0, next: -1 } : null,
    souls: sid === 29 ? {} : null,
    jump: sid === 50 ? { con: 0, t: 0, monster: (Math.random() * 5) | 0 } : null,
    chickens: sid === 62 || g.song.fx === 'chickens' ? { list: [], spawnT: 40 } : null,
    lantern: sid === 34 ? { t: 0 } : null,
    lyricHead: { 39: 'spr_pink_lyrics', 40: 'spr_flowery_lyrics', 46: 'spr_pizzaface_lyrics' }[sid] || null,
    lhBob: 0,
    glitch: 0,
    glitchStatic: 0,
  };
  // seed the axis backdrop grid (mod pre-fills the field on spawn)
  if (ev.axis) {
    for (let yy = 480; yy >= 0; yy -= 36)
      for (let xx = 640; xx >= 0; xx -= 36)
        if (((Math.random() * 3) | 0) !== 0) ev.axis.dark.push({ x: xx + (Math.random() * 8 - 4), y: yy, f: (Math.random() * 2) | 0 });
  }
  return ev;
}

export function eventStep(g, input) {
  const ev = g.ev;
  if (!ev) return;
  ev.t++;
  const tp = g.trackpos;

  // petals — songs 39 (pink) / 40 (flowey) / maker FX: drift in from the right edge
  if (ev.petalsOn) {
    if (++ev.petalT >= 6) {
      ev.petalT = 0;
      const dir = (155 + Math.random() * 10) * Math.PI / 180;
      ev.petals.push({ x: 660, y: Math.random() * 480, hx: -(2.5 + Math.random() * 2), vy: 1 + Math.random() * 1.5, gx: Math.cos(dir) * 0.1, gy: -Math.sin(dir) * 0.1, img: (Math.random() * 5) | 0, spd: 0.1 + Math.random() * 0.2, s: 1.5 + Math.random() * 0.75, a: 0.85 + Math.random() * 0.15, life: 240 });
    }
    for (let i = ev.petals.length - 1; i >= 0; i--) {
      const p = ev.petals[i];
      p.hx += p.gx; p.vy += p.gy; p.x += p.hx; p.y += p.vy; p.img += p.spd;
      if (--p.life <= 0 || p.x < -60 || p.y > 560) ev.petals.splice(i, 1);
    }
  }

  // axis — rising data-grid columns + falling sparks (songs 67/72)
  if (ev.axis) {
    const ax = ev.axis;
    if (++ax.darkT >= 9) {
      ax.darkT = 0;
      for (let xx = 640; xx >= 0; xx -= 30)
        if (((Math.random() * 3) | 0) !== 0) ax.dark.push({ x: xx, y: 480, f: (Math.random() * 2) | 0 });
    }
    if (++ax.liteT >= 4) {
      ax.liteT = 0;
      const s = [1, 1, 1, 2, 2, 3][(Math.random() * 6) | 0];
      ax.lite.push({ x: Math.round(Math.random() * 640 / 40) * 40, y: Math.random() * 30, s, life: 90 });
    }
    for (const p of ax.dark) p.y -= 4;
    while (ax.dark.length && ax.dark[0].y < -20) ax.dark.shift();
    for (let i = ax.lite.length - 1; i >= 0; i--) {
      const p = ax.lite[i]; p.y += 5;
      if (--p.life <= 0 || p.y > 500) ax.lite.splice(i, 1);
    }
  }

  // pizza chase — scrolling tower/forest scene, band flees Pizzaface (songs 47/49)
  if (ev.chase) {
    const c = ev.chase, v2 = ev.sid === 49;
    const gw = 640, bw = v2 ? 1070 : 600;
    c.gx = (c.gx - 24) % gw; if (c.gx > 0) c.gx -= gw;
    c.bx = (c.bx - 9) % bw; if (c.bx > 0) c.bx -= bw;
    c.k = (c.k + 0.35) % 6; c.s = (c.s + 0.35) % 6; c.r = (c.r + 0.35) % 6;
    c.pf = (c.pf + 0.7) % 16; c.bob += 0.06;
    if (!v2) for (const d of c.debris) {
      d[1] += d[2];
      if (d[1] > 490) { d[1] = -60 - Math.random() * 50; d[0] = Math.random() * 640; d[3] = 1 - d[3] ? 1 - d[3] : (Math.random() * 3) | 0; }
    }
  }

  // song 68 — BEST FRIENDS FOREVER: gray-out, flowey takeover, recurring glitches
  if (ev.flowey) {
    const f = ev.flowey;
    if (!f.d1 && tp >= 12.25) { f.d1 = 1; ev.glitch = 160; }
    if (!f.d2 && tp >= 15.25) { f.d2 = 1; ev.glitch = 160; }
    if (!f.d3 && tp >= 19.75) { f.d3 = 1; ev.glitch = 160; }
    if (tp >= 19.75 && tp < 131) {
      if (f.next < 19.75) f.next = 19.75 + 2 + Math.random() * 2;
      if (tp >= f.next) { f.next = tp + 2 + Math.random() * 2; ev.glitch = 20 + Math.random() * 40; }
    }
    if (tp < 12.25) { f.d1 = f.d2 = f.d3 = 0; f.next = -1; }
  }
  if (ev.glitch > 0) ev.glitch = Math.max(0, ev.glitch - 160 / 7);

  // jumpscare — Tunnely Shimbers punishes a loss (sid 50)
  if (ev.jump && !ev.jump.con && g.loseCon === 1 && !g.songDone) {
    ev.jump.con = 1; ev.jump.t = 0;
    g.music?.sfx('snd_jumpscare.wav');
  }
  if (ev.jump?.con === 1) {
    ev.jump.t++;
    if (ev.jump.t === 71) g.music?.sfx('snd_tvswitchback.wav');
    if (ev.jump.t > 96) ev.jump.con = 2;
  }

  // lava chicken screensaver (sid 62)
  if (ev.chickens) {
    const ck = ev.chickens;
    if (--ck.spawnT <= 0) {
      ck.spawnT = 600 + Math.random() * 1200;
      if (ck.list.length < 20) {
        const vx = (Math.random() * 2 + 1) * (Math.random() < 0.5 ? -1 : 1);
        const vy = (Math.random() * 2 + 1) * (Math.random() < 0.5 ? -1 : 1);
        ck.list.push({ x: Math.random() * 560, y: Math.random() * 400, vx, vy, hue: (Math.random() * 360) | 0, tx: [], ty: [] });
      }
    }
    for (const c of ck.list) {
      c.tx.unshift(c.x); c.ty.unshift(c.y);
      if (c.tx.length > 12) { c.tx.pop(); c.ty.pop(); }
      c.x += c.vx; c.y += c.vy; c.hue = (c.hue + 4) % 360;
      if (c.x <= 0) { c.x = 0; c.vx = Math.abs(c.vx); } else if (c.x >= 580) { c.x = 580; c.vx = -Math.abs(c.vx); }
      if (c.y <= 0) { c.y = 0; c.vy = Math.abs(c.vy); } else if (c.y >= 420) { c.y = 420; c.vy = -Math.abs(c.vy); }
    }
  }

  // jackenstein lantern parade — sid 34 dark stretch
  if (ev.lantern && tp >= 20.4) ev.lantern.t += 2.2;

  // lyric-head bob while lyrics are up (songs 39/40/46)
  ev.lhBob = g.curLyric ? ev.lhBob + 0.22 : 0;
}

// backdrop sprite for this frame — null means "draw the default stage"
export function eventBG(g) {
  const ev = g.ev, tp = g.trackpos;
  if (g.song.bg === 'black') return 'black';
  if (ev?.sid === 29 && tp >= 18.94) return 'spr_undertalerhythmgame_vines_bg'; // Finale: souls gather -> vines
  if (ev?.sid === 68 && tp >= 15.25) return 'spr_rhythmgame_yellow_flowey_bg';
  return g.song.bg || ev?.bg || null; // maker songs carry their backdrop pick on song.bg
}

// drawn instead of the stage art (returns true if it took over)
export function drawEventScene(ctx, g) {
  const ev = g.ev, bg = eventBG(g);
  if (ev?.chase) { drawChase(ctx, ev); return true; }
  if (!bg || bg === 'black') return bg === 'black';
  const gray = ev?.flowey ? clamp01((g.trackpos - 12.25) / 0.3) : 0;
  ctx.save();
  if (gray > 0) ctx.filter = `grayscale(${Math.round(gray * 100)}%)`;
  spr(ctx, bg, 0, 0, 0);
  ctx.restore();
  if (ev?.sid === 40 || bg === 'spr_floweryrhythmgame_bg') {
    drawTower(ctx, ev); // between the sky bg and the stage, like the BRG draw order
    spr(ctx, 'spr_floweryrhythmgame_stage_bg', 0, 14, 331); // stage floor piece
  }
  return true;
}

// ambience behind the performers/lanes
export function drawEventBack(ctx, g) {
  const ev = g.ev;
  if (!ev) return;
  if (ev.axis) {
    for (const p of ev.axis.dark)
      spr(ctx, 'spr_axis_background_particles', p.f, p.x, p.y, 3, 3, '#1F5A2A', 0.22);
  }
  if (ev.lantern && ev.lantern.t > 0) {
    for (let i = 0; i < 5; i++) {
      const x = 640 + i * 128 - ev.lantern.t;
      if (x > -60 && x < 700) spr(ctx, 'spr_dancing_lantern', (ev.t / 4) % 17, x, 424, 2, 2);
    }
  }
}

// mid-layer: above the stage, below the HUD
export function drawEventMid(ctx, g, tp) {
  const ev = g.ev;
  if (!ev) return;
  if (ev.axis) for (const p of ev.axis.lite)
    spr(ctx, 'spr_axis_background_particles', 0, p.x, p.y, p.s, p.s, '#CFFFC0', Math.min(0.8, p.life / 45), { add: true });
  for (const p of ev.petals)
    spr(ctx, 'spr_spin_petal', p.img, p.x, p.y, p.s, p.s, ev.sid === 40 ? '#99BB99' : '#FFFFFF', p.a);
  if (ev.dancers) for (const d of ev.dancers) {
    const bob = Math.sin(tp * 6 + d.ph) * 4;
    spr(ctx, 'spr_pink_fg_dummy_hlowstick', (ev.t / 10 + d.ph) % 3, d.x + 10, 430 + bob - 20, 2, 2, '#FFFFFF', 1);
    spr(ctx, 'spr_pink_fg_dummy', (ev.t / 12 + d.ph) % 5, d.x, 430 + bob, 2, 2);
  }
  if (ev.lyricHead && g.curLyric) {
    const s = ev.sid === 46 ? 0.25 : 1;
    const hop = Math.abs(Math.sin(ev.lhBob)) * -14;
    spr(ctx, ev.lyricHead, 0, 320 + Math.sin(ev.lhBob * 0.7) * 30, 392 + hop, s, s);
  }
  if (ev.chickens) for (const c of ev.chickens.list) {
    for (let i = 0; i < c.tx.length; i++) {
      const t = i / 12;
      spr(ctx, 'spr_happy_days_are_ahead', 0, c.tx[i], c.ty[i], 1 - t * 0.6, 1 - t * 0.6, `hsl(${(c.hue + i * 20) % 360},90%,60%)`, (1 - t) * 0.5);
    }
    spr(ctx, 'spr_happy_days_are_ahead', 0, c.x, c.y, 1, 1, `hsl(${c.hue},90%,70%)`);
  }
}

// top layer — over everything (CRT, souls, glitch, jumpscare)
export function drawEventTop(ctx, g, tp, canvas) {
  const ev = g.ev;
  if (!ev) return;
  if (ev.souls) drawSouls(ctx, g, tp, ev);
  if (ev.crt) spr(ctx, 'spr_fnaf_crt_thing', 0, 0, 0);
  if (ev.vhs) spr(ctx, 'spr_vhs_effect', (ev.t / 3 | 0) % 8, 0, 0);
  if (ev.glitch > 0) drawGlitch(ctx, canvas, ev.glitch / 160, ev.t);
  if (ev.jump?.con === 1) drawJumpscare(ctx, ev.jump);
}

function drawChase(ctx, ev) {
  const c = ev.chase, v2 = ev.sid === 49;
  const bg = v2 ? 'bg_forest2' : 'bg_tower', gr = v2 ? 'spr_grass_ground_tower_run' : 'spr_ground_tower_run';
  const bw = v2 ? 1070 : 600, bh = v2 ? 624 : 539;
  rect(ctx, 0, 0, 639, 479, '#000');
  for (let x = c.bx - bw; x < 640; x += bw) spr(ctx, bg, 0, x, (480 - bh) / 2);
  if (!v2) for (const d of c.debris) spr(ctx, 'spr_ruindebris1', d[3], d[0], d[1]);
  for (let x = c.gx - 640; x < 640; x += 640) spr(ctx, gr, 0, x, 0);
  spr(ctx, 'spr_pizzaface', Math.floor(c.pf), 360, 0 + Math.sin(c.bob) * 8 + 89, -2, 2);
  spr(ctx, 'spr_kris_sword_run', Math.floor(c.k), 400, 245, 2, 2);
  if (v2) {
    spr(ctx, 'spr_susie_run_serious_right', Math.floor(c.s), 340, 230, 2, 2);
    spr(ctx, 'spr_ralsei_run_right', Math.floor(c.r), 480, 237, 2, 2);
  }
}

// song 29 "Finale" — six souls orbit Kris, converge, white out to the vine stage
function drawSouls(ctx, g, tp, ev) {
  const k = g.performers.kris;
  const heartStart = 0.09, gatherS = 15.15, gatherE = 16.41, whiteInE = 18.94, whiteOutS = 19.58, whiteOutE = 20.2;
  if (tp >= heartStart && tp < gatherE + 0.2 && k) {
    const gt = tp < gatherS ? 0 : clamp01((tp - gatherS) / (gatherE - gatherS));
    const ease = 1 - Math.pow(1 - gt, 3);
    const cx = k.x + 26, cy = k.y - 68 + 46;
    for (let i = 0; i < 6; i++) {
      const ang = (tp * 24 + i * 60) * Math.PI / 180;
      spr(ctx, HEART_SPRS[i], 0, cx + Math.cos(ang) * 50 * (1 - ease), cy + Math.sin(ang) * 50 * (1 - ease));
    }
  }
  let wa = 0;
  if (tp >= gatherE && tp < whiteOutE)
    wa = tp < whiteInE ? clamp01((tp - gatherE) / (whiteInE - gatherE)) : tp < whiteOutS ? 1 : 1 - clamp01((tp - whiteOutS) / (whiteOutE - whiteOutS));
  if (wa > 0) rect(ctx, 0, 0, 639, 479, '#FFFFFF', wa);
}

// screen_channel_change port — slice displacement + static instead of the shader
function drawGlitch(ctx, canvas, amt, t) {
  const strength = Math.min(1, amt);
  const slices = 4 + ((strength * 10) | 0), k = canvas.width / 640; // canvas may be backed at k×
  for (let i = 0; i < slices; i++) {
    const y = (Math.random() * 430) | 0, h = 6 + ((Math.random() * 30) | 0);
    const dx = (Math.random() - 0.5) * 90 * strength;
    ctx.drawImage(canvas, 0, y * k, 640 * k, h * k, dx, y, 640, h);
  }
  ctx.save();
  ctx.globalAlpha = Math.min(0.5, strength * 0.7);
  spr(ctx, 'spr_tvstatic', (t / 2) % 9, 0, 0);
  ctx.restore();
}

// Tunnely Shimbers end-of-loss jumpscare
function drawJumpscare(ctx, j) {
  const t = j.t;
  if (t < 70) {
    rect(ctx, 0, 0, 639, 479, '#F80000');
    spr(ctx, 'spr_monsterjumpscarebg', 0, (640 - 960) / 2, (480 - 540) / 2);
    const yy = Math.max(4, 480 - t * 32), shake = t < 8 ? 4 : 0;
    spr(ctx, 'spr_monsterjumpscare', j.monster, (640 - 960) / 2 + (Math.random() * 2 - 1) * shake, Math.max(-60, yy - 540) + (Math.random() * 2 - 1) * shake);
  } else {
    const f = Math.max(0, 8 - (t - 70) * 0.35);
    spr(ctx, 'spr_tvstatic', f, (640 - 960) / 2, (480 - 540) / 2);
  }
}

// song 40 vine tower (obj_rhythmgame_flowery_visuals): the vine texture is
// wrapped around a spinning cylinder (1 deg/frame, 360px circumference) and
// drawn column by column with cosine shading; flowers orbit on the front face
const TOWER_W = 240, TOWER_CIRC = 360, TOWER_H = 360;
function towerStrip() {
  const c = document.createElement('canvas');
  c.width = TOWER_CIRC; c.height = TOWER_H;
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
  // layers back-to-front: solid base (0), lattice core (4), then vines 3->1 on top;
  // deeper layers darker so the outer leaves read as the surface
  const order = [[0, '#3A4A2E'], [4, '#4A5A3A'], [3, '#6E8460'], [2, '#84A078'], [1, '#99BB99']];
  for (const [f, col] of order)
    for (let ty = 0; ty < TOWER_H; ty += 180) for (let tx = 0; tx < TOWER_CIRC; tx += 180)
      spr(x, 'spr_towery_vines', f, tx + 90, ty + 90, 1, 1, col, 1);
  return c;
}
function drawTower(ctx, ev) {
  if (!ev.tower) {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    ev.tower = { strip: towerStrip(), rise: 0, flowers: [...Array(60)].map((_, i) => ({
      fx: i * 110 + (rnd() * 10 - 5) * 2, fy: i * 10 + Math.round(rnd() * 10 - 5) * 2, fpop: Math.floor(rnd() * 11) * 2 })) };
  }
  const tw = ev.tower, mid = 320, rot = ev.t % 360;
  tw.rise = Math.min(1, tw.rise + 0.01);
  const top = Math.round((1 - easeOutQ(tw.rise)) * 480), cols = TOWER_W / 2;
  ctx.save(); ctx.imageSmoothingEnabled = false;
  // black outline either side, then the cylinder face
  rect(ctx, mid - TOWER_W / 2 - 2, top, mid + TOWER_W / 2 + 1, 479, '#000000');
  for (let c = 0; c < cols; c++) {
    const u = ((c + 0.5) / cols) * 2 - 1, ang = Math.asin(u) * 180 / Math.PI;
    const sx = (((rot + ang + 90) % TOWER_CIRC) + TOWER_CIRC) % TOWER_CIRC;
    const dx = mid - TOWER_W / 2 + c * 2;
    for (let y = top; y < 480; y += TOWER_H * 2) ctx.drawImage(tw.strip, Math.floor(sx), 0, 1, TOWER_H, dx, y, 2, TOWER_H * 2);
    const shade = (1 - Math.cos(Math.asin(u))) * 0.75;
    if (shade > 0.02) rect(ctx, dx, top, dx + 1, 479, '#000000', Math.min(0.85, shade));
  }
  ctx.restore();
  // flowers on the front half, back-to-front
  const fl = [];
  for (const f of tw.flowers) {
    const frot = rot + f.fx, fr = frot * Math.PI / 180, si = Math.sin(fr);
    if (si < 0) continue;
    const fyy = ((f.fy % 600) + 600) % 600 - 40 + top;
    if (fyy < -40 || fyy > 500) continue;
    const fx = mid + Math.cos(fr) * ((TOWER_W + f.fpop - 16) / 2 - 6);
    // facing frame from the flower's own angle on the cylinder (GML: final_spin + frot,
    // final_spin = spin speed 1, not the rotation) — 24 frames x 15deg
    const img = ((((1 + frot - 90 + 7.5) % 360) + 360) % 360) / 15;
    const k = Math.round(255 * (1 - Math.min(1, Math.max(0, 1 - si)) * 0.65)).toString(16).padStart(2, '0');
    fl.push({ fx, fyy, img, col: `#${k}${k}${k}`, si });
  }
  fl.sort((a, b) => a.si - b.si);
  for (const f of fl) spr(ctx, 'spr_fcastle_tower_flower', f.img, f.fx, f.fyy, 2, 2, f.col, 1);
}
const easeOutQ = k => 1 - (1 - k) * (1 - k);

// song-68 performer swap helper — corrupt susie/ralsei 15.25->19.75, then remove
export function eventPerformerSprite(g, p, name) {
  const ev = g.ev, tp = g.trackpos;
  if (ev?.flowey && (name === 'susie' || name === 'ralsei')) {
    if (tp >= 19.75) return null;
    if (tp >= 15.25) return { sprite: name === 'susie' ? 'spr_susie_drum_corrupt' : 'spr_ralsei_sing_corrupt', frame: (ev.t / 5) | 0, y: p.y };
  }
  return { sprite: p.sprite, frame: p.frame, y: p.y + (ev?.utShift || 0) };
}
