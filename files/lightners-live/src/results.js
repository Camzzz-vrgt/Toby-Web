// CONCERT RESULTS — port of obj_minigame_evaluation (boardnumber 2, replayversion).
import { spr, merge } from './gfx.js';
import { textWidth } from './font.js';
import { spText, SHADOW } from './ui.js';
import { rect } from './gfx.js';
import { getRank, RANK_NAMES } from './songs.js';

function easeOutBounce(t, b, c, d) {
  t /= d;
  if (t < 1 / 2.75) return c * (7.5625 * t * t) + b;
  if (t < 2 / 2.75) { t -= 1.5 / 2.75; return c * (7.5625 * t * t + 0.75) + b; }
  if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return c * (7.5625 * t * t + 0.9375) + b; }
  t -= 2.625 / 2.75; return c * (7.5625 * t * t + 0.984375) + b;
}

export class Results {
  constructor(music, game) {
    this.m = music; this.g = game;
    this.boss = game.boss;
    this.total = this.boss ? Math.floor(game.tennaScore * (game.scoreMul || 1)) : Math.floor(game.points * (game.scoreMul || 1));
    this.modTag = game.usedAuto ? 'AUTOPILOT - SCORE NOT SAVED' : game.scoreMul && game.scoreMul !== 1 ? `MODS x${game.scoreMul} - NO RECORD SET` : null;
    this.rows = this.boss
      ? [['ROUNDS CLEARED', game.cleared, '#FFFFFF'], ['NORMAL NOTES', game.good, '#FFFFFF'], ['GOLD NOTES', game.great, '#FFFF00'], ['LONGEST COMBO', game.maxCombo, '#FFFFFF']]
      : [['MISSED NOTES', game.miss, '#FF3396'], ['NORMAL NOTES', game.good, '#FFFFFF'], ['GOLD NOTES', game.great, '#FFFF00'], ['LONGEST COMBO', game.maxCombo, '#FFFFFF']];
    Object.assign(this, {
      con: 0, timer: 0, bgY: -640, bgXExtra: 0, bounceBuff: 0, bounceCount: 0, star: 0,
      bgSpeed: 1, bgSpeedY: 1, rtimer: 0, cur: 0, gradecon: 0, gradeT: 0, shake: 0, shakeX: 0, siner: 0,
      grade: null, done: false, exiting: 0,
    });
    this.rank = this.total === 0 ? -2 : getRank(game.song, this.total, game.maxPoints);
    this.pizza = game.song.album === 'pizzatower'; // BRG: pizza album shows P-RANK
  }

  step(p) {
    const any = p.confirm || p.cancel || p.menu;
    this.star += 0.5;
    if (this.shake > 0) { this.shakeX = (this.rtimer % 2 ? 1 : -1) * this.shake; this.shake--; } else this.shakeX = 0;
    if (this.con === 0) {
      this.timer++;
      this.bgY = easeOutBounce(this.timer, -640, 640, 60);
      this.bgXExtra -= 3;
      this.bounceBuff--;
      if (this.bgY > -6) {
        if (this.bounceBuff <= 0) { this.bounceCount++; this.m.sfx('snd_impact.wav', Math.max(0, 1 - this.bounceCount / 8)); }
        this.bounceBuff = 3;
      }
      if (this.timer >= 60) { this.con = 0.5; this.timer = 0; this.bgSpeed -= 20; this.bgSpeedY -= 8; }
      return;
    }
    this.bgSpeed -= 3; this.bgSpeedY += 3;
    if (this.bgSpeed < -640) this.bgSpeed += 640;
    if (this.bgSpeedY > -480) this.bgSpeedY -= 480;
    if (this.con === 0.5) { if (++this.timer >= 24) { this.con = 1; this.timer = 0; } return; }

    const r = ++this.rtimer;
    if (r === 1) { this.m.sfx('snd_closet_impact.ogg'); this.shake = 12; }
    // rcheckskip: confirm jumps to the next reveal
    const marks = [28, 42, 56, 70, 84, 98];
    if (p.confirm && r < 98) { const nx = marks.find(mk => mk > r + 1); if (nx) this.rtimer = nx - 1; }
    if ([28, 42, 56, 70, 84].includes(this.rtimer)) this.m.sfx('snd_punchmed.wav');
    if (this.rtimer > 98 && this.cur < this.total) {
      this.cur = Math.min(this.total, this.cur + 200);
      if (this.cur % 400 === 0) this.m.sfx('snd_bump.wav');
      if (p.confirm && this.cur > 100) this.cur = this.total;
    }
    if (this.rtimer > 112 && this.cur === this.total && this.gradecon === 0) { this.gradecon = 0.05; this.gradeT = 0; }
    if (this.gradecon > 0 && this.gradecon < 2) {
      this.gradeT++;
      if (this.gradecon === 0.05 && this.gradeT >= 14) { this.gradecon = 0.2; this.gradeT = 0; this.m.sfx('snd_drumroll.wav'); }
      else if (this.gradecon === 0.2 && this.gradeT >= 40) { this.gradecon = 1; this.revealGrade(); }
      else if (this.gradecon === 1 && this.gradeT >= 68) {
        this.gradecon = 2;
        this.m.sfx('snd_board_text_main_end.wav');
        if (this.rank === 0 || this.rank === -2 || (this.rank === -1 && !this.g.gameWon)) this.m.playTrack('tv_changingroom.ogg', { vol: 0.7 });
        else { this.m.playTrack('nes_intro_extended_part2.ogg', { vol: 0.7 }); this.m.sfx('snd_crowd_cheer_single.wav'); }
      }
    }
    if (this.gradecon >= 2) {
      this.siner += 0.3;
      if (any && !this.exiting) { this.exiting = 1; this.m.stopTrack(); this.m.sfx('snd_explosion_mmx.wav'); }
    }
    if (this.exiting && ++this.exiting > 20) this.done = true;
  }

  revealGrade() {
    if (this.g.usedAuto) { this.grade = 'AUTOPILOT'; return; }
    const r = this.rank;
    this.grade = r === -2 ? 'NO RANK' : r < 0 ? (this.g.gameWon ? 'CLEAR!' : 'NO RANK') : (r === 5 && this.pizza ? 'P-RANK' : RANK_NAMES[r]);
    if (r === -1 && this.g.gameWon) { this.m.sfx('snd_punchmed.wav'); this.m.sfx('snd_applause_single.wav'); return; }
    if (r <= 1) this.m.sfx('snd_splat.wav');
    else if (r <= 3) this.m.sfx('snd_coin.wav');
    else { this.m.sfx('snd_punchmed.wav'); this.m.sfx('snd_applause_single.wav'); }
  }

  draw(ctx) {
    rect(ctx, 0, 0, 639, 479, '#000000');
    if (this.con === 0) {
      for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++)
        spr(ctx, 'spr_dw_tv_starbgtile', this.star, x * 160 + this.bgXExtra, y * 160 + this.bgY - 320, 2, 2);
      return;
    }
    for (let x = this.bgSpeed; x < 640; x += 160) for (let y = this.bgSpeedY; y < 480; y += 160)
      spr(ctx, 'spr_dw_tv_starbgtile', this.star, x, y, 2, 2);
    if (this.con < 1) return;
    const sx = this.shakeX, yy = 96, leftx = 140 + sx, rightx = 500 + sx, midx = 320 + sx, ms = 32;
    const title = this.boss ? 'TENNA BATTLE RESULTS' : 'CONCERT RESULTS';
    spText(ctx, midx, yy, title, { halign: 'center' });
    if (this.g.playerInst) {
      const name = ['KRIS', 'SUSIE', 'RALSEI'][this.g.playerInst];
      spText(ctx, midx, yy + 18, `PLAYED BY ${name}`, { halign: 'center', xs: 0.5, color: '#BBBBBB' });
    }
    const hw = Math.round(textWidth('8bit', title) / 2 + 10);
    rect(ctx, midx - hw - 80 + 2, yy + 6 + 2, midx - hw - 1 + 2, yy + 7 + 2, SHADOW, 0.65);
    rect(ctx, midx + hw - 2 + 2, yy + 6 + 2, midx + hw + 77 + 2, yy + 7 + 2, SHADOW, 0.65);
    rect(ctx, midx - hw - 80, yy + 6, midx - hw - 1, yy + 7, '#FFFFFF');
    rect(ctx, midx + hw - 2, yy + 6, midx + hw + 77, yy + 7, '#FFFFFF');
    this.rows.forEach(([k, v, col], i) => {
      if (this.rtimer <= 28 + i * 14) return;
      spText(ctx, leftx, yy + ms * (i + 1), k, { color: col });
      spText(ctx, rightx, yy + ms * (i + 1), String(Math.round(v)), { color: col, halign: 'right' });
    });
    if (!this.boss && this.g.miss === 0 && this.rtimer > 70)
      spText(ctx, rightx - 30, yy + ms * 4 + 20, 'FULL CLEAR!', { color: '#FFFF00', xs: 0.5 });
    if (this.rtimer > 84) spText(ctx, leftx, yy + ms * 5, 'TOTAL SCORE');
    if (this.rtimer > 98) spText(ctx, rightx, yy + ms * 5, String(Math.round(this.cur)), { halign: 'right' });
    if (this.modTag && this.rtimer > 98) spText(ctx, leftx, yy + ms * 5 + 20, this.modTag, { xs: 0.5, color: '#806090' });
    if (this.gradecon >= 1 && this.grade) {
      const col = '#FFFF00';
      spText(ctx, 320, yy + ms * 6 + 10, this.grade, { xs: 3, halign: 'center', grad: [col, '#FFFFFF'] });
    }
    if (this.gradecon >= 2) {
      const fc = merge('#FFFFFF', '#FFFF00', 0.4 + Math.sin(this.siner) / 3);
      spText(ctx, 320, yy + ms * 8.5, 'PRESS ANY BUTTON', { halign: 'center', color: fc });
    }
    if (this.exiting) rect(ctx, 0, 0, 639, 479, '#FFFFFF', Math.max(0, 1 - this.exiting / 20));
  }
}
