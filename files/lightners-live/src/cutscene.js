// Victory cutscene — port of obj_victory_rhythm (Ch3 story) with the audience
// (obj_ch3_audience) and tv roses. Freeplay gets the short crowd celebration.
import { spr } from './gfx.js';
import { renderGame } from './render.js';
import { Textbox, Audience } from './ui.js';

const easeOut = k => 1 - (1 - k) * (1 - k);
const easeIn = k => k * k;

export class Victory {
  constructor(music, game, story) {
    Object.assign(this, { m: music, g: game, story });
    this.aud = new Audience();
    this.tweens = []; this.timers = [];
    this.wait = 0; this.box = null; this.done = false; this.fade = 0;
    this.tenna = { x: 720, y: 237, xs: 2, ys: 2, sprite: 'spr_tenna_laugh_pose', visible: false, front: false };
    const { kris, susie, ralsei, dess, noelle } = game.performers;
    for (const p of [kris, susie, ralsei, dess, noelle]) { p.loop = false; p.imageSpeed = 0; p.frame = 0; p.shake = 0; p.drawOff = 0; }
    kris.set('spr_kris_rock_2'); susie.set('spr_susie_drum'); ralsei.set('spr_ralsei_rock_1'); dess.set('spr_dess_rock'); noelle.set('spr_noelle_sing');
    game.showChart = 0;
    music.playTrack('berdly_audience.ogg', { vol: 1 });
    this.aud.show(); this.aud.throwing = true;
    this.gen = story ? this.storyScript() : this.freeScript();
  }

  tween(obj, key, to, frames, ease = easeOut) { this.tweens.push({ obj, key, from: obj[key], to, frames, t: 0, ease }); }
  later(frames, fn) { this.timers.push({ t: frames, fn }); }
  say(messages, onMsg) { this.box = new Textbox(this.m, messages, { side: 0, onMsg }); }

  *freeScript() {
    const { ralsei, susie, dess } = this.g.performers;
    yield 30;
    ralsei.set('spr_ralsei_rock_pose');
    yield 15;
    susie.set('spr_susie_drum_ready'); dess.set('spr_dess_guitar_high');
    yield 75;
    this.aud.throwing = false; this.aud.hide(); this.m.trackVolume(0, 30);
    yield 30;
  }

  *storyScript() {
    const { ralsei, susie } = this.g.performers, te = this.tenna;
    yield 30;
    ralsei.set('spr_ralsei_rock_pose');
    this.say([
      { who: 'ralsei', face: 'H', text: "* Wow^1, they loved it^1! I'm starting to feel like a real rocker!" },
      { who: 'susie', face: '9', text: '* Yeah^1, that was sick^1! Though^1, uh...' },
      { who: 'susie', face: 'L', text: '* Lucky I was carrying you guys. We barely passed.' },
    ], i => {
      if (i === 1) susie.set('spr_susie_drum_ready');
      if (i === 2) { susie.set('spr_susie_drum'); ralsei.set('spr_ralsei_rock_surprise'); }
    });
    yield 'box';
    yield 30;
    this.say([{ who: 'ralsei', face: 'K', text: '* S-Susie...? Are you serious right now...?' }]);
    yield 'box';
    ralsei.set('spr_ralsei_rock_1');
    te.visible = true;
    this.tween(te, 'x', 334, 10);
    this.say([{ who: 'tenna', text: "* Wow^1, looks like the band's already splitting up due to drama!" }]);
    yield 'box';
    this.say([
      { who: 'tenna', text: "* That's how you know we've got a REAL winner on our hands^1, folks!" },
      { who: 'tenna', text: "* Anyway^1, BOARD'S OVER^1! So without further ado..." },
      { who: 'tenna', text: "* Let's see those RESULTS!!!" },
    ], i => {
      if (i === 1) {
        te.sprite = 'spr_tenna_laugh_pose';
        this.m.trackVolume(0, 30);
        this.aud.throwing = false; this.aud.hide();
      }
      if (i === 2) {
        this.m.sfx('snd_jump.wav');
        te.sprite = 'spr_tenna_attack'; te.x = 407;
        this.tween(te, 'xs', 3, 16, k => k); this.tween(te, 'ys', 3, 16, k => k);
        this.tween(te, 'x', 333, 16, k => k);
        this.tween(te, 'y', 200, 8);
        this.later(9, () => { te.front = true; this.tween(te, 'y', 440, 8, easeIn); });
        this.later(18, () => { te.sprite = 'spr_tenna_point_at_screen'; });
      }
    });
    yield 'box';
    yield 15;
  }

  step(p) {
    this.aud.step();
    for (const tw of this.tweens) { tw.t++; tw.obj[tw.key] = tw.from + (tw.to - tw.from) * tw.ease(Math.min(1, tw.t / tw.frames)); }
    this.tweens = this.tweens.filter(tw => tw.t < tw.frames);
    for (const t of this.timers) if (--t.t === 0) t.fn();
    this.timers = this.timers.filter(t => t.t > 0);
    this.g.chartLerp = Math.max(0, this.g.chartLerp - 0.05);
    this.g.chartEase = -this.g.chartLerp * (this.g.chartLerp - 2);
    this.g.bgTimer++;
    if (this.box) { this.box.step(p.confirm, p.cancel); if (this.box.done) this.box = null; }
    if (this.finishing) { if (++this.fade >= 20) this.done = true; return; }
    if (this.wait > 0) { this.wait--; return; }
    if (this.box && this.blocking) return;
    this.blocking = false;
    const r = this.gen.next();
    if (r.done) { this.finishing = true; return; }
    if (r.value === 'box') this.blocking = true;
    else this.wait = r.value - 1;
  }

  draw(ctx) {
    const g = this.g;
    renderGame(ctx, g, g.trackpos, { noPerformers: true, noLyrics: true });
    const te = this.tenna;
    const drawTenna = () => te.visible && spr(ctx, te.sprite, 0, te.x, te.y, te.xs, te.ys);
    if (!te.front) drawTenna();
    for (const p of [g.performers.kris, g.performers.susie, g.performers.ralsei, g.performers.dess, g.performers.noelle])
      if (p.visible !== false) spr(ctx, p.sprite, p.frame, p.x, p.y, 2, 2);
    this.aud.drawRoses(ctx);
    this.aud.draw(ctx);
    if (te.front) drawTenna();
    this.box?.draw(ctx);
    if (this.fade > 0) { ctx.save(); ctx.globalAlpha = this.fade / 20; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 640, 480); ctx.restore(); }
  }
}
