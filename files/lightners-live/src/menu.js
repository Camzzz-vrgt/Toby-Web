// Song select for one album — the Ch4 castle TV freeplay room: scrolling
// doors (spr_dw_ranking_doors_narrow) with album-cover posters or TV signs,
// rank letters (obj_dw_rhythm_symbol), beat-pulsing speakers playing the
// song's preview (obj_dw_rhythm_speakers).
import { spr, rect, rectOutline } from './gfx.js';
import { drawText, textWidth } from './font.js';
import { Choice, darkbox, UI } from './ui.js';
import { SONGS, DOOR, getRank, RANK_NAMES, chartMaxPoints } from './songs.js';
import { loadImage, loadAudio, loadJSON } from './assets.js';
import A from './assets.js';
import { menuBg } from './title.js';

const LET = ['Z', 'C', 'B', 'A', 'S', 'T'];
const CHARS = [
  { key: 'kris', name: 'KRIS', spr: 'spr_kris_dance', sub: 'LEAD GUITAR' },
  { key: 'susie', name: 'SUSIE', spr: 'spr_susie_dance', sub: 'DRUMS' },
  { key: 'ralsei', name: 'RALSEI', spr: 'spr_ralsei_dance', sub: 'VOCALS' },
];
const easeOut = k => 1 - (1 - k) * (1 - k);
// Beat Saber-style modifiers: speed scales the whole track; no-death strips death notes.
// Score multiplier rewards risk mods, penalizes assists.
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SPEED_MUL = { 0.5: 0.7, 0.75: 0.85, 1: 1, 1.25: 1.05, 1.5: 1.1, 2: 1.25 };
// [key, label, score multiplier when on] — speed is a cycle, the rest are toggles
export const MOD_DEFS = [
  ['speed', 'SONG SPEED', 'cycle'],
  ['noDeath', 'NO DEATH', 0.8],
  ['ghost', 'GHOST NOTES', 1.05],
  ['perfect', 'PIXEL PERFECT', 1.15],
  ['fragile', 'FRAGILE', 1.15],
  ['accel', 'ACCELERATION', 1.1],
  ['malware', 'MALWARE', 1.1],
  ['blind', 'COLOR BLIND', 1.05],
  ['flip', 'UPSIDE DOWN', 1.1],
];
export const modsMul = m => Math.round(MOD_DEFS.reduce((mul, [k, , mm]) =>
  k === 'speed' ? mul * (SPEED_MUL[m.speed] ?? 1) : m[k] ? mul * mm : mul, 1) * 100) / 100;
const MOD_DEFAULTS = Object.fromEntries(MOD_DEFS.map(([k]) => [k, k === 'speed' ? 1 : false]));
export const loadMods = () => { let saved = {}; try { saved = JSON.parse(localStorage.getItem('ll_mods') || '{}'); } catch {} return { ...MOD_DEFAULTS, ...saved }; };

export class Menu {
  constructor(music, best, album, selKey) {
    this.m = music; this.best = best; this.album = album;
    this.songs = album.songs;
    this.sel = Math.max(0, this.songs.findIndex(s => s.key === selKey));
    this.camX = this.doorX(this.sel) + 68 - 320;
    this.state = 'browse'; this.t = 0; this.star = 0; this.signAnim = 0;
    this.spk = { timer: 0, con: 0, anim: 0, scale: 2, from: 2, k: 1 };
    this.openT = 0; this.choice = null; this.result = null; this.preview = null; this.previewSeq = 0;
    this.mods = loadMods(); this.modsRow = 0; this.modsFlow = false; // mods overlay: row 0 = speed, 1 = nodeath
    for (const s of this.songs) if (s.cover) loadImage(`song_${s.key}`, `assets/brg/${s.cover}`);
    this.selectSong(this.sel);
  }

  doorX(i) { return 180 + i * 260; }

  selectSong(i) {
    this.sel = i;
    this.playPreview();
    this.spk.timer = 0;
    this.selParts = null;
    const s = this.songs[i];
    for (const key of [s.chart, s.chartHard].filter(Boolean)) {
      loadJSON(key).then(c => {
        if (this.songs[this.sel] !== s) return;
        const parts = { kris: !!c.parts.lead?.length, susie: !!c.parts.drums?.length, ralsei: !!c.parts.vocals?.length };
        const dkey = key === s.chartHard ? 'hard' : 'norm';
        (this.selParts ||= {})[dkey] = parts;
        (s.maxBy ||= {})[dkey] = {
          kris: chartMaxPoints(c.parts.lead, s.bpm), susie: chartMaxPoints(c.parts.drums, s.bpm),
          ralsei: chartMaxPoints(c.parts.vocals, s.bpm), dess: chartMaxPoints(c.parts.lead, s.bpm),
          noelle: chartMaxPoints(c.parts.lead, s.bpm),
        };
        if (!s.chart && s.chartHard) { this.selParts.norm = parts; s.maxBy.norm = s.maxBy[dkey]; } // hard-only: same chart feeds both cols
      }).catch(() => {});
    }
  }

  async playPreview() {
    this.preview?.stop?.();
    this.preview = null;
    const s = this.songs[this.sel], seq = ++this.previewSeq;
    let name = null, pitch = 1;
    if (s.preview) { name = s.preview; pitch = 1; }                 // BRG preview snippet
    else if (s.previewWav) { name = s.previewWav; pitch = 0.5; }  // vanilla snd_pitch(0.5)
    if (!name) return;
    await loadAudio(this.m.ctx, [name]);
    if (seq !== this.previewSeq) return;
    const src = this.m.sfx(name, 1, pitch);
    if (src) { src.loop = true; this.preview = src; }
  }

  stopPreview() { this.previewSeq++; try { this.preview?.stop(); } catch (e) { /* noop */ } this.preview = null; }

  rankOf(s, hard) {
    const b = this.best[s.key + (hard ? '_hard' : '')];
    if (!b || !b.score || !s.ranks) return '-';
    const r = getRank(s, b.score, s.maxBy?.[hard ? 'hard' : 'norm']?.kris);
    return r === 5 && this.album.key === 'pizzatower' ? 'P' : LET[r];
  }

  // mouse: hover moves the cursor like the arrows, click confirms (same as the title menu)
  hover(m) {
    const st = this.state;
    if ((st === 'choice' || st === 'modask') && this.choice) {
      const k = this.choice.hit(m);
      if (k >= 0 && k !== this.choice.sel) { this.choice.sel = k; this.m.sfx('snd_menumove.wav'); }
    } else if (st === 'char' && this.partsOk) {
      const i = this.charAt(m);
      if (i >= 0 && this.partsOk[CHARS[i].key] && i !== this.charSel) { this.charSel = i; this.m.sfx('snd_menumove.wav'); }
    } else if (st === 'mods') {
      const i = this.modAt(m);
      if (i >= 0 && i !== this.modsRow) { this.modsRow = i; this.m.sfx('snd_menumove.wav'); }
    }
  }
  click(m) {
    const st = this.state;
    if (st === 'browse') {
      const cam = Math.round(this.camX);
      const i = this.songs.findIndex((s, k) => { const dx = this.doorX(k) - cam; return m.x >= dx - 10 && m.x <= dx + 146 && m.y >= 80 && m.y <= 270; });
      if (i < 0) return;
      if (i === this.sel) this.pend = { confirm: true };
      else { this.selectSong(i); this.m.sfx('snd_menumove.wav'); }
    } else if ((st === 'choice' || st === 'modask') && this.choice) {
      if (this.choice.hit(m) >= 0) { this.choice.sel = this.choice.hit(m); this.pend = { confirm: true }; }
    } else if (st === 'char') {
      const i = this.charAt(m);
      if (i >= 0 && this.partsOk?.[CHARS[i].key]) { this.charSel = i; this.pend = { confirm: true }; }
    } else if (st === 'mods') {
      const i = this.modAt(m);
      if (i >= 0) { this.modsRow = i; this.pend = { confirm: true }; }
    }
  }
  charAt(m) {
    for (let i = 0; i < 3; i++) { const cx = 175 + i * 145; if (m.x >= cx - 58 && m.x <= cx + 58 && m.y >= 196 && m.y <= 360) return i; }
    return -1;
  }
  modAt(m) {
    const gx = 154, gy = 158, tw = 104, th = 46, gpx = 10, gpy = 12;
    for (let i = 0; i < 9; i++) {
      const c = i % 3, r = (i - c) / 3, x = gx + c * (tw + gpx), y = gy + r * (th + gpy);
      if (m.x >= x && m.x <= x + tw && m.y >= y && m.y <= y + th) return i;
    }
    const dy = gy + 3 * (th + gpy) + 2;
    return m.x >= gx && m.x <= gx + tw * 3 + gpx * 2 && m.y >= dy && m.y <= dy + 30 ? 9 : -1;
  }

  step(p) {
    if (this.pend) { p = { ...p, ...this.pend }; this.pend = null; }
    this.t++; this.star += 0.15;
    const s = this.songs[this.sel];
    this.signAnim += (DOOR[s.key]?.anim || 0.4);
    const target = this.doorX(this.sel) + 68 - 320;
    this.camX += (target - this.camX) * 0.2;
    // speakers (beat pulse at the song's bpm)
    const sp = this.spk;
    let bt = (60 / (s.pbpm || s.bpm)) * 30; if (bt < 8) bt *= 2;
    sp.timer++;
    if (sp.timer >= 1 && sp.con === 0) { sp.con = 1; sp.anim = 0; sp.k = 0; }
    if (sp.timer >= bt / 4 && sp.con === 1) { sp.con = 2; sp.anim = 1; }
    if (sp.timer >= bt) { sp.con = 0; sp.timer -= bt; }
    if (sp.k < 1) { sp.k = Math.min(1, sp.k + 1 / 12); sp.scale = 2.2 - 0.2 * easeOut(sp.k); }

    if (this.state === 'browse') {
      const n = this.songs.length;
      if (p.left) { this.selectSong((this.sel + n - 1) % n); this.m.sfx('snd_menumove.wav'); }
      if (p.right) { this.selectSong((this.sel + 1) % n); this.m.sfx('snd_menumove.wav'); }
      if (p.confirm) { this.state = 'opening'; this.openT = 0; this.m.sfx('snd_locker.wav'); this.stopPreview(); }
      if (p.cancel) { this.m.sfx('snd_menumove.wav'); this.stopPreview(); this.result = { back: true }; }
      if (p.up) { this.state = 'mods'; this.modsRow = 0; this.m.sfx('snd_select.wav'); }
    } else if (this.state === 'mods') {
      // 3x3 tile grid (0-8) + a wide DONE button (9); arrows move, Z activates
      let ni = this.modsRow;
      const r = (ni - ni % 3) / 3, c = ni % 3;
      if (p.up) ni = ni === 9 ? 7 : ni - 3 < 0 ? ni : ni - 3;
      if (p.down) ni = ni === 9 ? ni : ni + 3 > 8 ? 9 : ni + 3;
      if (p.left) ni = ni === 9 ? ni : r * 3 + (c + 2) % 3;
      if (p.right) ni = ni === 9 ? ni : r * 3 + (c + 1) % 3;
      if (ni !== this.modsRow) { this.modsRow = ni; this.m.sfx('snd_menumove.wav'); }
      if (p.confirm) {
        if (this.modsRow === 9) {
          this.m.sfx('snd_select.wav');
          if (this.modsFlow) { this.modsFlow = false; this.afterMods(this.selV); } // start flow: mods -> char/start
          else this.state = 'browse';
        } else {
          const si = SPEEDS.indexOf(this.mods.speed) < 0 ? 2 : SPEEDS.indexOf(this.mods.speed);
          const k = MOD_DEFS[this.modsRow][0];
          if (k === 'speed') this.mods.speed = SPEEDS[(si + 1) % SPEEDS.length];
          else this.mods[k] = !this.mods[k];
          localStorage.setItem('ll_mods', JSON.stringify(this.mods));
          this.m.sfx('snd_select.wav');
        }
      } else if (p.cancel) {
        this.m.sfx('snd_menumove.wav');
        if (this.modsFlow) { this.modsFlow = false; this.state = 'opening'; this.openT = 29; } // back to difficulty
        else this.state = 'browse';
      }
    } else if (this.state === 'opening') {
      if (++this.openT >= 30) {
        this.state = 'choice';
        let opts;
        if (s.boss) opts = [{ label: '5 Rounds', v: { hard: false } }, { label: 'Endless', v: { hard: false, endless: true }, color: '#FFA040' }, { label: 'Back', v: null }];
        else if (!s.ranks) opts = [{ label: 'Start', v: { hard: false } }, { label: 'Back', v: null }];
        else if (s.hardOnly) opts = [{ label: 'Hard', v: { hard: true }, color: '#FFA040' }, { label: 'Back', v: null }];
        else if (!s.chartHard) opts = [{ label: 'Normal', v: { hard: false } }, { label: 'Back', v: null }];
        else opts = [{ label: 'Normal', v: { hard: false } }, { label: 'Hard', v: { hard: true }, color: '#FFA040' }];
        if (s.id === 0 && !s.boss) opts.push({ label: 'Ch3 Story', v: { hard: false, story: true }, color: '#EA79C8' });
        if (!opts.some(o => o.v === null)) opts.push({ label: 'Back', v: null });
        this.choice = new Choice(
          s.boss ? '* Take on TENNA?' : s.tutorial ? '* Start the lesson?' : !s.ranks ? '* Warm up with a Sound Check?'
            : s.hardOnly ? '* Brace yourself - Hard only!' : '* Play on which difficulty?', opts);
      }
    } else if (this.state === 'choice') {
      this.choice.step(p);
      const back = () => { this.state = 'browse'; this.choice = null; this.playPreview(); };
      if (p.cancel) { this.m.sfx('snd_menumove.wav'); back(); }
      else if (p.confirm) {
        const v = this.choice.options[this.choice.sel].v;
        if (!v) { this.m.sfx('snd_menumove.wav'); back(); }
        else {
          this.m.sfx('snd_select.wav'); this.selV = v; this.choice = null;
          if (s.tutorial) this.enterChar(v); // lessons are scripted — no modifier picks
          else {
            this.state = 'modask';
            this.choice = new Choice('* Use modifiers?',
              [{ label: 'Nah', v: 0 }, { label: 'Sure!', v: 1 }], 1,
              'your score still counts - modifiers are just for fun & extra challenges!');
          }
        }
      }
    } else if (this.state === 'modask') {
      this.choice.step(p);
      if (p.cancel) { this.m.sfx('snd_menumove.wav'); this.state = 'opening'; this.openT = 29; this.choice = null; }
      else if (p.confirm) {
        this.m.sfx('snd_select.wav');
        const want = this.choice.options[this.choice.sel].v;
        this.choice = null;
        if (want) { this.mods = loadMods(); this.modsFlow = true; this.state = 'mods'; this.modsRow = 0; }
        else { this.mods = {}; this.afterMods(this.selV); }
      }
    } else if (this.state === 'char') {
      const ok = this.partsOk;
      if (p.cancel) { this.m.sfx('snd_menumove.wav'); this.state = 'opening'; this.openT = 29; return; }
      const enabled = i => ok ? ok[CHARS[i].key] : false;
      if (ok) {
        if (p.left || p.right) {
          const d = p.right ? 1 : -1;
          for (let k = 1; k <= 3; k++) { const j = (this.charSel + d * k + 6) % 3; if (enabled(j)) { this.charSel = j; break; } }
          this.m.sfx('snd_menumove.wav');
        }
        if (p.confirm && enabled(this.charSel)) {
          this.m.sfx('snd_select.wav');
          this.result = { song: this.songs[this.sel], ...this.selV, char: CHARS[this.charSel].key, mods: { ...this.mods } };
        }
      }
    }
  }

  // after modifiers are confirmed in the start flow: boss skips char select, others pick who plays
  afterMods(v) {
    const s = this.songs[this.sel];
    if (s.boss) this.result = { song: s, ...v, mods: { ...this.mods } };
    else this.enterChar(v);
  }

  enterChar(v) {
    const s = this.songs[this.sel];
    if (s.char) { this.result = { song: s, ...v, char: s.char, mods: s.tutorial ? {} : { ...this.mods } }; return; } // tutorial: forced character + clean mods (lesson controls them)
    this.selV = v; this.choice = null; this.partsOk = null;
    const key = v.hard && s.chartHard ? s.chartHard : s.chart;
    this.state = 'charwait'; // hold off-screen until parts resolve
    loadJSON(key).then(c => {
      const ok = { kris: !!c.parts.lead?.length, susie: !!c.parts.drums?.length, ralsei: !!c.parts.vocals?.length };
      const avail = CHARS.filter(ch => ok[ch.key]);
      if (avail.length <= 1) { this.result = { song: s, ...v, char: avail[0]?.key || 'kris', mods: { ...this.mods } }; return; }
      this.partsOk = ok; this.state = 'char'; this.charSel = 0;
      while (!ok[CHARS[this.charSel].key]) this.charSel++;
    }).catch(() => { this.result = { song: s, ...v, char: 'kris', mods: { ...this.mods } }; });
  }

  draw(ctx) {
    menuBg(ctx, this.star, this.camX);
    rect(ctx, 0, 240, 639, 479, '#160A22');
    rect(ctx, 0, 240, 639, 241, UI.blue);
    const cam = Math.round(this.camX);
    this.songs.forEach((s, i) => {
      const dx = this.doorX(i) - cam, dy = 130, on = i === this.sel;
      if (dx < -240 || dx > 880) return;
      const open = on && this.state !== 'browse' ? 1 : 0;
      spr(ctx, 'spr_dw_ranking_doors_narrow', open, dx, dy, 2, 2);
      // poster/sign above the door
      const sx = dx + 44, sy = dy - 40;
      const cover = A.sprites[`song_${s.key}`]?.[0];
      if (cover) {
        const cx0 = dx + 68; // centred on the door, not on the sign sprite
        rect(ctx, cx0 - 32, sy - 20, cx0 + 32, sy + 43, '#000000');
        ctx.drawImage(cover, cx0 - 29, sy - 17, 58, 58);
        rectOutline(ctx, cx0 - 32, sy - 20, cx0 + 32, sy + 43, on ? '#FFFF00' : '#404060');
      } else {
        const d = DOOR[s.key] || { sign: s.icon || 'spr_musical_notes_small', sx: 10, sy: 4 };
        spr(ctx, 'spr_dw_castle_tv_sign_empty', 0, sx, sy, 2, 2);
        let scl = 2;
        if (on && d.pulse) { const ph = (this.t % 15.65) / 12; scl = ph < 1 ? 3 - easeOut(ph) : 2; }
        spr(ctx, d.sign, (d.frame || 0) + (on ? this.signAnim : 0), sx + d.sx, sy + d.sy, scl, scl);
      }
      if (s.ranks) {
        const rn = this.rankOf(s, false), rh = this.rankOf(s, true);
        if (rn !== '-') {
          drawText(ctx, 'main', sx - 32 + 2, sy - 6 + 2, rn, { xs: 3, color: '#000000' });
          drawText(ctx, 'main', sx - 32, sy - 6, rn, { xs: 3, color: '#FFFF00' });
        }
        if (rh !== '-') {
          drawText(ctx, 'main', sx + 66 + 2, sy - 6 + 2, rh, { xs: 3, color: '#000000' });
          drawText(ctx, 'main', sx + 66, sy - 6, rh, { xs: 3, color: '#FFA040' });
        }
      }
      // speakers
      const sc = on ? this.spk.scale : 2, an = on ? this.spk.anim : 0;
      spr(ctx, 'spr_dw_castle_tv_speaker', an, dx - 32, dy + 40, sc, sc);
      spr(ctx, 'spr_dw_castle_tv_speaker', an, dx + 168, dy + 40, sc, sc);
      drawText(ctx, 'main', dx + 68, dy + 122, s.name, { halign: 'center', color: on ? '#FFFF00' : '#808080', outline: '#000000' });
    });
    const s = this.songs[this.sel];
    if (this.state === 'browse' || this.state === 'opening') {
      darkbox(ctx, 24, 286, 616, 478, this.t);
      drawText(ctx, 'mainbig', 58, 322, s.name);
      const mins = Math.floor(s.len / 60), secs = String(Math.floor(s.len % 60)).padStart(2, '0');
      const diff = s.boss ? 'SURVIVE 5 RHYTHM TURNS (3 MISSES = OUT)' : s.hardOnly ? 'HARD CHART ONLY' : s.chartHard ? 'NORMAL + HARD' : 'NORMAL';
      drawText(ctx, 'main', 58, 358, `${s.bpm} BPM  -  ${s.boss ? diff : `${mins}:${secs}  -  ${diff}`}`, { xs: 1, color: '#BBBBBB' });
      if (s.boss) {
        const bn = this.best[s.key], be = this.best[s.key + '_endless'];
        drawText(ctx, 'main', 58, 392, 'BEST SCORE', { xs: 2, color: '#FFFF00' });
        drawText(ctx, 'main', 330, 392, bn ? `${bn.score}` : '-', { xs: 2 });
        drawText(ctx, 'main', 58, 428, 'BEST ENDLESS', { xs: 2, color: '#FFA040' });
        drawText(ctx, 'main', 330, 428, be ? `${be.score}` : '-', { xs: 2 });
      } else if (s.ranks) {
        // per-character best grid: who earned which rank (forced-char songs show just that one)
        const CH = s.char ? [[CHARS.find(c => c.key === s.char)?.name || s.char.toUpperCase(), s.char]]
          : [['KRIS', 'kris'], ['SUSIE', 'susie'], ['RALSEI', 'ralsei']];
        drawText(ctx, 'main', 330, 378, 'NORMAL', { xs: 1, color: '#FFFF00', halign: 'right' });
        drawText(ctx, 'main', 560, 378, 'HARD', { xs: 1, color: '#FFA040', halign: 'right' });
        CH.forEach(([label, ch], r) => {
          const y = 396 + r * 16;
          drawText(ctx, 'main', 58, y, label, { xs: 1, color: ['#17EEFF', '#EA79C8', '#7CE87C', '#FFB040'][r] });
          [['norm', ''], ['hard', '_hard']].forEach(([diff, suf], c) => {
            const noChart = c === 1 ? !s.chartHard : s.hardOnly; // chart doesn't exist -> N/A, not "-"
            const has = this.selParts?.[diff]?.[ch];
            const b = this.best[s.key + suf + (ch === 'kris' ? '' : '_' + ch)];
            const txt = noChart ? 'N/A' : has === false ? 'NO PART'
              : b?.score ? `${b.score} ${RANK_NAMES[getRank(s, b.score, s.maxBy?.[diff]?.[ch])].replace('RANK', '')}RANK` : '-';
            drawText(ctx, 'main', [330, 560][c], y, txt, { xs: 1, color: noChart || has === false ? '#404040' : '#FFFFFF', halign: 'right' });
          });
        });
      }
    }
    this.choice?.draw(ctx);
    if (this.state === 'char') this.drawChar(ctx);
    else if (this.state === 'mods') this.drawMods(ctx);
    else if (this.state !== 'choice')
      drawText(ctx, 'mainbig', 320, 22, this.album.title, { halign: 'center', outline: '#000000' });
  }

  // character picker — who's playing this song
  drawChar(ctx) {
    rect(ctx, 0, 0, 639, 479, '#000000', 0.55);
    darkbox(ctx, 70, 110, 570, 400, this.t);
    drawText(ctx, 'mainbig', 320, 146, 'WHO\'S PLAYING?', { halign: 'center', color: '#FFFF00' });
    drawText(ctx, 'main', 320, 180, this.songs[this.sel].name, { halign: 'center', color: '#BBBBBB' });
    const ok = this.partsOk, meta = A.sprites;
    for (let i = 0; i < 3; i++) {
      const c = CHARS[i], cx = 175 + i * 145, baseY = 296;
      const on = i === this.charSel, en = !ok || ok[c.key];
      const fx0 = cx - 58, fx1 = cx + 58, fy0 = 196, fy1 = 304;
      rectOutline(ctx, fx0, fy0, fx1, fy1, en ? (on ? '#FFFF00' : '#3A3A55') : '#23233A', on ? 1 : 0.7);
      if (en) {
        const img = meta[c.spr]?.[0], sc = 2;
        if (img) {
          ctx.save(); ctx.beginPath(); ctx.rect(fx0 + 3, fy0 + 3, fx1 - fx0 - 6, fy1 - fy0 - 6); ctx.clip();
          spr(ctx, c.spr, Math.floor(this.t / 6), cx - img.width * sc / 2, baseY - img.height * sc, sc, sc, undefined, on ? 1 : 0.55);
          ctx.restore();
        }
      } else {
        drawText(ctx, 'main', cx, (fy0 + fy1) / 2 - 6, 'NO PART', { halign: 'center', color: '#454555' });
      }
      const col = en ? (on ? '#FFFF00' : '#FFFFFF') : '#404040';
      drawText(ctx, 'main', cx, 312, c.name, { halign: 'center', xs: 2, color: col });
      drawText(ctx, 'main', cx, 348, c.sub, { halign: 'center', color: en ? '#808080' : '#303030' });
      if (on && en) {
        const w = textWidth('main', c.name) * 2;
        spr(ctx, 'spr_heart', 0, cx - w / 2 - 18, 316);
      }
    }
  }

  // modifier picker — Beat Saber style: risk mods raise the multiplier, assists cut it
  drawMods(ctx) {
    rect(ctx, 0, 0, 639, 479, '#000000', 0.55);
    darkbox(ctx, 120, 84, 520, 424, this.t);
    drawText(ctx, 'mainbig', 320, 118, 'MODIFIERS', { halign: 'center', color: '#FFFF00' });
    // 3x3 tile grid + wide DONE button — score readout sits outside the box
    const gx = 154, gy = 158, tw = 104, th = 46, gpx = 10, gpy = 12;
    MOD_DEFS.forEach(([k, label], i) => {
      const c = i % 3, r = (i - c) / 3, x = gx + c * (tw + gpx), y = gy + r * (th + gpy), on = i === this.modsRow;
      rect(ctx, x, y, x + tw, y + th, 'rgba(26,12,40,0.92)');
      rectOutline(ctx, x, y, x + tw, y + th, on ? '#FFFF00' : '#3A3A50');
      drawText(ctx, 'main', x + tw / 2, y + 7, label, { halign: 'center', color: on ? '#FFFF00' : '#BBBBBB' });
      let v, vc;
      if (k === 'speed') { v = `< ${this.mods.speed}x >`; vc = '#FFFFFF'; }
      else { v = this.mods[k] ? 'ON' : 'OFF'; vc = this.mods[k] ? '#7CFF8E' : '#606078'; }
      drawText(ctx, 'main', x + tw / 2, y + 27, v, { halign: 'center', color: vc });
      if (on) spr(ctx, 'spr_heart', 0, x - 9, y - 6);
    });
    const dy = gy + 3 * (th + gpy) + 2, dw = tw * 3 + gpx * 2, on = this.modsRow === 9;
    rect(ctx, gx, dy, gx + dw, dy + 30, on ? '#4A3A00' : 'rgba(26,12,40,0.92)');
    rectOutline(ctx, gx, dy, gx + dw, dy + 30, on ? '#FFFF00' : '#3A3A50');
    drawText(ctx, 'main', gx + dw / 2, dy + 7, this.modsFlow ? 'START' : 'DONE', { halign: 'center', color: on ? '#FFFF00' : '#BBBBBB' });
    if (on) spr(ctx, 'spr_heart', 0, gx + 6, dy + 8);
    const mul = modsMul(this.mods);
    drawText(ctx, 'main', 320, 436, `SCORE MULTIPLIER  x${mul}`, { halign: 'center', color: mul > 1 ? '#01EA9E' : mul < 1 ? '#FF8080' : '#BBBBBB' });
    drawText(ctx, 'main', 320, 454, mul === 1 ? 'STANDARD SCORING' : 'MODIFIED SCORES DON\'T SET RECORDS', { halign: 'center', color: '#806090' });
  }
}
