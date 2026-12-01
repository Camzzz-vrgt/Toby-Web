// Core gameplay — ported from obj_rhythmgame (Create/Step/Draw logic),
// obj_rhythmgame_chart (Susie/Ralsei sub-charts) and obj_rhythmgame_performer.
// Logic runs at a fixed 30 steps/sec (GML room_speed 30).
import { loadJSON, loadAudio } from './assets.js';
import { frameCount } from './gfx.js';
import { buildEvents, roundToBeat, chartMaxPoints } from './songs.js';
import { eventReset, eventStep } from './events.js';
import { IS_COARSE } from './touch.js';

export const FPS = 30;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
export const movetowards = (a, b, amt) => (a < b ? Math.min(b, a + amt) : Math.max(b, a - amt));
export const easeOut2 = x => -x * (x - 2);
export const easeIn2 = x => x * x;
const irandom = n => Math.floor(Math.random() * (n + 1));
const mkNotes = arr => (arr || []).map(n => ({ t: n.t, type: n.type, end: n.end || 0, anim: n.anim || 0, alive: 1, score: 0, death: !!n.death, pink: !!n.pink }))
  .sort((a, b) => a.t - b.t);

// ---------------------------------------------------------------- performer
export class Performer {
  constructor(name, x, y, sprite, { imageSpeed = 0.5, loop = false, animspeed = 1, mid, idle } = {}) {
    Object.assign(this, { name, x, y, sprite, imageSpeed, loop, animspeed, mid, idle });
    this.frame = 0; this.mainSpeed = 0; this.shake = 0; this.on = 1; this.visible = true;
  }
  set(sprite) { this.sprite = sprite; }
  trigger() { if (!this.loop) { this.frame = 0; this.imageSpeed = this.mainSpeed; } } // event_user(0)
  step(g) {
    if (this.loop) {
      const n = frameCount(this.sprite);
      const x = (g.trackpos * this.animspeed) / g.notespacing;
      this.frame = ((x % 1) + 1) % 1 * n;
    } else {
      this.frame += this.imageSpeed;
      const n = frameCount(this.sprite) || 1;
      if (this.frame >= n) { this.mainSpeed = this.imageSpeed; this.imageSpeed = 0; this.frame = n - 1; } // animation end
    }
    this.drawOff = 0;
    if (this.shake > 0) { this.drawOff = this.shake * this.on; this.shake -= 2; this.on *= -1; }
  }
}

// ---------------------------------------------------------------- sub chart
class Chart {
  constructor(game, instrument) {
    this.g = game; this.instrument = instrument;
    this.notes = []; this.minNote = 0;
    this.holdStart = [0, 0, 0]; this.holdEnd = [0, 0, 0]; this.holdPink = [0, 0, 0];
    this.hitTimer = [0, 0, 0]; this.pressedT = [10, 10, 10]; this.buffer = [0, 0, 0];
    this.combo = 0; this.fade = 1; this.brightness = 1; this.targetBrightness = 1;
    this.autoPlay = false; this.invc = 0; this.hurtFlash = 0; this.missCon = 0; this.missTimer = 0;
    this.off = false; // excluded from a maker lineup — lane + notes don't draw
    this.con = -1; this.masher = 0; this.mashHit = -1; this.mashSpeed = 3;
    this.cooldown = 0; this.lastNote = 0; this.notex = 1;
    this.hitScore = [0, 0, 0]; this.hitPink = [false, false, false]; // used when a lead chart sits in a side lane
    this.noteColor = instrument === 1 ? ['#D1176A', '#EA79C8', '#FFA040'] : instrument === 0 ? ['#01EA9E', '#17EEFF', '#FFA040'] : ['#008000', '#B5E61D', '#00FF00'];
    this.cx = 170 + (instrument - 1) * 300;
  }

  step() {
    const g = this.g, tp = g.trackpos, avg = g.avg;
    const cand = [];
    for (let i = this.minNote; i < this.notes.length; i++) {
      const n = this.notes[i];
      const d = n.t - tp;
      if (Math.abs(d) < 0.12 || (this.autoPlay && d < 0)) cand.push(i); else break;
    }
    this.pressedT[0]++; this.pressedT[1]++;
    this.buffer[0]--; this.buffer[1]--;
    if (this.con >= 0 && this.instrument === 1) {
      this.masher -= g.pitch;
      if (this.masher <= 0) {
        if (this.con < 3) this.mashHit = this.con;
        else if (this.con === 5) { this.mashHit = 0; this.con = 6; }
        else if (this.con === 6) { this.mashHit = 1; this.con = 5; }
        else if (this.con === 7) this.mashHit = irandom(2);
        else if (this.con >= 8) this.mashHit = this.con - 5;
        this.masher = this.mashSpeed;
      }
    }
    if (this.hurtFlash > 0) this.hurtFlash--;
    this.invc--;
    if (this.fade > 0 && this.fade < 1) this.fade = Math.max(0, this.fade - 0.02);

    const perf = this.performer;
    for (let i = 0; i < 3; i++) {
      let checkpress = false;
      if (this.mashHit === i && !this.autoPlay) {
        if (this.fade > 0) {
          this.missTimer = 10;
          if (this.fade === 1) {
            g.missCon = 1;
            g.fixedPenalty = g.fame > 3000 ? 200 : g.song.id === 1 ? 100 : -1;
            this.missCon = 1;
          }
          if (g.song.id !== 1) g.music.sfx('rhythm_battle_snare.wav', clamp01(this.fade), g.pitch);
        }
        checkpress = true;
        perf.set(['spr_susie_drum_play', 'spr_susie_drum_play_right', 'spr_susie_drum_play_mid', 'spr_susie_drumsticks', 'spr_susie_drumsticks_2'][this.mashHit] || perf.sprite);
        perf.trigger();
        this.mashHit = -1;
      }
      if (this.holdEnd[i] > 0) {
        if (this.holdEnd[i] < tp || !this.autoPlay) {
          if (tp >= this.holdStart[i]) {
            const chain = Math.floor(((Math.min(this.holdEnd[i], tp) - this.holdStart[i]) / g.meter) * 40) * 10 + 50;
            g.totalScore += chain; g.totalFame += chain;
            if (this.instrument === 2) perf.set(perf.idle);
            if (this.fade === 1) {
              if (this.instrument === 2) {
                const inc = g.song.id === 0 && tp < 37.56 ? 100 : 0;
                g.fame = movetowards(g.fame, g.maxFame, inc);
              }
              this.combo++;
            }
          }
          this.holdEnd[i] = 0;
        } else if (tp >= this.holdStart[i]) {
          if (this.hitTimer[i] <= 1) this.hitTimer[i] = 3;
        }
      }
      if (checkpress && this.buffer[i] <= 0) { this.hitTimer[i] = 5; this.pressedT[i] = 0; this.buffer[i] = 2; }
      if ((this.pressedT[i] < 3 || this.autoPlay) && cand.length && this.fade === 1) {
        for (const ni of cand) {
          const n = this.notes[ni];
          if (n.type !== i || n.alive !== 1) continue;
          if (this.autoPlay && n.death) continue; // autoplay avoids death notes
          const acc = Math.abs(n.t - tp);
          if (this.autoPlay) {
            if (n.t <= tp + avg) {
              n.score = 100;
              if (this.instrument === 2) perf.set(perf.mid);
              if (this.instrument === 0) { // a same-t note on the other lane = both hands down
                const dbl = perf.both && cand.some(nj => { const m2 = this.notes[nj]; return nj !== ni && m2.alive === 1 && m2.type === 1 - i && Math.abs(m2.t - n.t) < 0.001; });
                perf.set(dbl ? perf.both : i === 0 ? perf.hitL : perf.hitR); perf.trigger();
              }
              if (this.instrument === 1) {
                if (i === 0) perf.set('spr_susie_drum_play_mid');
                if (i === 1) perf.set('spr_susie_drum_play');
                perf.trigger();
              }
            } else break;
          } else if (acc < avg * 1.6) n.score = 100;
          else if (acc < avg * 1.6 * 1.5) n.score = 60;
          else n.score = 40;
          g.totalScore += n.score; g.totalFame += n.score;
          if (n.score >= 40 && n.end > 0) { this.holdStart[i] = n.t; this.holdEnd[i] = n.end; this.holdPink[i] = n.pink; }
          else if (n.score >= 40 && this.fade === 1) this.combo++;
          if (n.score > 0 && this.autoPlay) {
            if (this.instrument === 2) this.hitTimer = [0, 0, 0];
            this.hitTimer[i] = 5; this.hitScore[i] = n.score;
          }
          n.alive = 0;
        }
      }
    }
    if (this.missCon === 1) {
      this.missCon = 0; this.combo = 0; this.invc = 60;
      if (this.fade >= 1) this.hurtFlash = 6;
    }
  }

  // expiry pass (done in GML draw_chart)
  expire() {
    const g = this.g, tp = g.trackpos, endBuf = tp - 0.12;
    for (let i = Math.max(this.minNote - 8, 0); i < this.notes.length; i++) {
      const n = this.notes[i];
      const t = this.instrument !== 1 && g.song.id === 0 ? g.noteskip(n.t) : n.t;
      if (t >= endBuf) { if (n.t > tp + 2) break; continue; }
      if (n.score <= 0 && n.alive === 1 && this.fade === 1) {
        if (n.death) this.combo++;
        else this.missCon = 1;
        if (n.pink && g.loseCon === 0) {
          g.missTimer = 60; g.hurtFlash = 60; g.invc = 180; g.hurts += 5;
          g.fame = 0; g.loseCon = 1;
        }
      }
      n.alive = 0; this.minNote = i + 1;
    }
  }
}

// ---------------------------------------------------------------- main game
export class RhythmGame {
  constructor(music) {
    this.music = music;
    this.hardmode = false;
    this.story = false;
    this.auto = false; // debug autoplay for Kris lane (GML auto_play == 1)
  }

  async load(song) {
    this.song = song;
    const chartKey = this.hardmode && song.chartHard ? song.chartHard : song.chart;
    const [chart, lyr] = await Promise.all([
      loadJSON(chartKey),
      song.lyrics ? loadJSON(song.lyrics) : null,
      loadAudio(this.music.ctx, [song.t1, song.t2]),
    ]);
    this.chart = chart.parts;
    this.chartEvts = chart.evts || {};
    this.hintData = chart.hints || [];
    this.trackstartOv = this.hardmode && song.trackstartHard != null ? song.trackstartHard : song.trackstart;
    this.lyricData = lyr || [];
  }

  // displayed score = raw points + hold bonus, scaled by the modifier multiplier
  finalScore() { return Math.floor((this.points + this.holdScore) * (this.scoreMul || 1)); }

  reset() {
    const s = this.song, p = this.chart;
    const ts = this.trackstartOv ?? s.trackstart;
    Object.assign(this, {
      bpm: s.bpm, notespacing: 60 / s.bpm, notespeed: s.speed, trackstart: ts, trackLength: s.len,
      trackpos: ts < 0 ? ts : 0, pitch: 1, avg: 1 / FPS,
      points: 0, totalScore: 0, holdScore: 0, combo: 0, maxCombo: 0,
      great: 0, good: 0, miss: 0, hurts: 0,
      fame: 6000, totalFame: 6000, maxFame: 12000, fameMul: 1, difficulty: 5,
      bonus: this.hardmode ? 10 : 0,
      invc: 0, hurtFlash: 0, missTimer: 0, missCon: 0, fixedPenalty: 0, fade: 1, loseCon: 0,
      minNote: 0, holdStart: [0, 0], holdEnd: [0, 0], heldNote: [0, 0], holdPink: [0, 0],
      hitTimer: [0, 0, 0], hitScore: [0, 0, 0], pressedT: [10, 10, 10], buffer: [0, 0, 0],
      voice: 1, lastNote: 0, cooldown: 0, notex: 1, // Ralsei pitch-track state
      scoreScale: 2, soloCon: 0, soloDiff: -1,
      hue: 0, beat: false, lastBeat: null, smooth: 0, stageCon: 0, redGlow: 0, siner: 0, bgTimer: 0,
      showChart: 0, chartLerp: 0, chartEase: 0, buttonAlpha: 0, brightness: 1,
      songDone: false, gameWon: false, started: false, frame: 0, lastNoteTime: 0, doneT: 0, usedAuto: false,
      begun: false, bgCon: 0, palettePos: 1, boss: !!s.boss,
      lyricIdx: 0, curLyric: '', censLyric: '', updateLyrics: false, lyricStartIndex: 0,
      hintIdx: 0, curHint: '',
      lyricStart: [0], lyricEnd: [0], lineSwitch: -1,
      hitPink: [false, false],
      _lastMiss: 0, hurtPoseT: 0,
    });
    // BRG "gameplay quirks" (settings toggle): rainbow hit sparks on sids 16/69.
    const quirks = localStorage.getItem('ll_quirks') !== '0';
    this.quirksOn = quirks;
    // vocals control mode: keys (Z/X/C snap to the three pitches, default) or mouse aim
    this.vocKeys = (localStorage.getItem('ll_vocmode') || 'keys') !== 'mouse';
    this.rainbowMode = quirks && (s.sid === 16 || s.sid === 69);
    // BRG custom stages + mid-song events (album backdrops, petal/chase/glitch/soul FX)
    eventReset(this);
    // BRG notechart events: BPM / time-signature / scroll-speed changes
    const ev = this.chartEvts || {};
    this.bpmEv = (ev.bpm || []).slice().sort((a, b) => a[0] - b[0]);
    this.tsEv = (ev.ts || []).slice().sort((a, b) => a[0] - b[0]);
    const nsEv = (ev.ns || []).slice().sort((a, b) => a[0] - b[0]);
    this.bpmI = 0; this.tsI = 0;
    this.signature = this.tsEv.length ? this.tsEv[0][1] : 4;
    this.meter = this.notespacing * this.signature;
    // scroll position integral of notespeed over chart time: seg = [t0, speed, posAtT0]
    {
      const anchor = nsEv.length ? nsEv[0][0] : 0;
      this.segs = [[anchor, s.speed, 0]];
      let pos = 0, last = anchor, sp = s.speed;
      for (const [t, v] of nsEv) { pos += (t - last) * sp; this.segs.push([t, v, pos]); last = t; sp = v; }
    }
    this.scrollOf = t => {
      const segs = this.segs;
      let seg = segs[0];
      for (let i = 1; i < segs.length; i++) { if (segs[i][0] <= t) seg = segs[i]; else break; }
      return seg[2] + (t - seg[0]) * seg[1];
    };
    // beat/bar line times (beat grid follows bpm/ts events)
    {
      const evs = [[Math.min(0, ts), s.bpm], ...this.bpmEv].sort((a, b) => a[0] - b[0]);
      const svs = [[Math.min(0, ts), this.signature], ...this.tsEv].sort((a, b) => a[0] - b[0]);
      const val = (arr, t) => { let v = arr[0][1]; for (const e of arr) { if (e[0] <= t) v = e[1]; else break; } return v; };
      const start = Math.min(0, ts), ns0 = 60 / val(evs, start);
      let bt = Math.floor(start / ns0) * ns0, bars = 0;
      this.beatTimes = []; this.barTimes = [];
      while (bt < this.trackLength + 30) {
        const sig = Math.max(1, Math.round(val(svs, bt)));
        this.beatTimes.push(bt);
        if (bars % sig === 0) this.barTimes.push(bt);
        bars++;
        bt += 60 / val(evs, bt);
      }
    }
    // character select: which band member the player controls. The player's
    // part becomes this.notes on the center lane; the other two autoplay on
    // the side lanes (player's instrument is always centered at cx=320).
    // forced-char performers live only on their own songs — anywhere else the
    // char resets to kris (kills stale ?char=X / selection leaks).
    if ((this.playerChar === 'dess' || this.playerChar === 'noelle') && s.char !== this.playerChar) this.playerChar = 'kris';
    this.playerInst = { kris: 0, susie: 1, ralsei: 2, dess: 0, noelle: 0 }[this.boss ? 'kris' : this.playerChar || 'kris'] ?? 0;
    if (!(p[['lead', 'drums', 'vocals'][this.playerInst]] || []).length)
      this.playerInst = [0, 1, 2].find(i => (p[['lead', 'drums', 'vocals'][i]] || []).length) ?? this.playerInst;
    this.playerLanes = this.playerInst === 2 ? 3 : 2;
    const L = this.playerLanes;
    this.holdStart = new Array(L).fill(0); this.holdEnd = new Array(L).fill(0);
    this.heldNote = new Array(L).fill(0); this.holdPink = new Array(L).fill(0);
    this.hitTimer = new Array(L).fill(0); this.hitScore = new Array(L).fill(0);
    this.pressedT = new Array(L).fill(10); this.buffer = new Array(L).fill(0);
    this.hitPink = new Array(L).fill(false);
    const mkP = { lead: mkNotes(p.lead), drums: mkNotes(p.drums), vocals: mkNotes(p.vocals) };
    this.notes = mkP[['lead', 'drums', 'vocals'][this.playerInst]];
    if (this.mods?.noDeath) this.notes = this.notes.filter(n => !n.death); // modifier: death notes removed
    this.speedRate = this.mods?.speed ?? 1;
    this.judgeScale = this.mods?.perfect ? 0.5 : 1; // PIXEL PERFECT: half the timing windows
    this.scrollK = 1; // ACCELERATION: ramps with combo (applied to scroll positions in render)
    // MALWARE: Ch2 popup-ad windows spawn on a timer and cover the lanes
    this.malware = this.mods?.malware ? { next: 6 + Math.random() * 6, wins: [] } : null;
    this.maxPoints = chartMaxPoints(this.notes, this.bpm, this.signature, this.bonus);
    // karaoke mechanic (ruyb): the lead gets a solo insert picked by fame —
    // driven by the chart actually shipping solo parts, not a song flag
    if (p.solo_0 || p.solo_1 || p.solo_2 || p.finale) {
      this.timestamps = [37.56, 58.43, 79.3, 100.17].map(t => roundToBeat(t, s.bpm, 1) - this.notespacing);
      this.soloCharts = [mkNotes(p.solo_0), mkNotes(p.solo_1), mkNotes(p.solo_2)];
      this.finale = mkNotes(p.finale);
    }
    this.performers = {
      kris: new Performer('kris', 280, 316, 'spr_kris_rock_2', { imageSpeed: 0.5 }),
      susie: new Performer('susie', 56, 281, 'spr_susie_drum', { imageSpeed: 0.5, animspeed: 3 }),
      ralsei: new Performer('ralsei', 486, 304, 'spr_ralsei_rock_1', {
        imageSpeed: 0, loop: true, animspeed: 0.5, mid: 'spr_ralsei_sing_polite', idle: 'spr_ralsei_sing_polite_closed',
      }),
      dess: new Performer('dess', 280, 290, 'spr_dess_rock', {
        imageSpeed: 0.5, mid: 'spr_dess_guitar', idle: 'spr_dess_rock',
      }),
      noelle: new Performer('noelle', 280, 290, 'spr_noelle_idle', {
        imageSpeed: 0.5, mid: 'spr_noelle_idle', idle: 'spr_noelle_idle', // sits still; the sing strip only plays on hits
      }),
    };
    // per-performer hit/ready sprites so any of them can take a player lane
    Object.assign(this.performers.kris, {
      hitL: 'spr_kris_guitar', hitR: 'spr_kris_guitar_high',
      hold: 'spr_kris_guitar_high_hold', crash: 'spr_kris_guitar_high', ready: 'spr_kris_guitar_ready',
    });
    Object.assign(this.performers.susie, {
      hitL: 'spr_susie_drum_play', hitR: 'spr_susie_drum_play_right',
      hold: 'spr_susie_drum_play_mid', crash: 'spr_susie_drumsticks', ready: 'spr_susie_drum_ready',
    });
    Object.assign(this.performers.ralsei, { hitL: 'spr_ralsei_sing_polite', hitR: 'spr_ralsei_sing_polite', hold: 'spr_ralsei_sing_polite', crash: 'spr_ralsei_sing_clap', ready: 'spr_ralsei_sing_polite_closed' });
    Object.assign(this.performers.dess, {
      hitL: 'spr_dess_guitar', hitR: 'spr_dess_guitar_high',
      hold: 'spr_dess_guitar_high_hold', crash: 'spr_dess_guitar_high', ready: 'spr_dess_guitar_ready',
    });
    Object.assign(this.performers.noelle, {
      hitL: 'spr_noelle_sing', hitR: 'spr_noelle_sing',
      hold: 'spr_noelle_sing', crash: 'spr_noelle_idle', ready: 'spr_noelle_idle',
      hurt: 'spr_noelle_miss', // her custom miss pose
    });
    // maker "KRIS: PIANO" style — kris sits at the piano; one pose per hand, both = both pads at once
    if (s.leadSkin === 'piano')
      Object.assign(this.performers.kris, {
        sprite: 'spr_kris_piano_idle', hitL: 'spr_kris_piano_left', hitR: 'spr_kris_piano_right',
        hold: 'spr_kris_piano_both', crash: 'spr_kris_piano_both', both: 'spr_kris_piano_both',
        ready: 'spr_kris_piano_idle', idle: 'spr_kris_piano_idle', mid: 'spr_kris_piano_idle', hurt: 'spr_kris_piano_miss',
      });
    // side lanes, left->right by home position (susie 170 < kris 320 < ralsei 470),
    // minus the player's instrument which moves to the center lane instead
    const side = [[1, 'drums', 'susie', 170], [0, 'lead', 'kris', 320], [2, 'vocals', 'ralsei', 470]].filter(d => d[0] !== this.playerInst);
    const freeCx = [170, 470];
    this.drums = new Chart(this, side[0][0]); this.drums.notes = mkP[side[0][1]];
    this.drums.performer = this.performers[side[0][2]]; this.drums.cx = freeCx[0]; this.drums.autoPlay = true;
    this.vocals = new Chart(this, side[1][0]); this.vocals.notes = mkP[side[1][1]];
    this.vocals.performer = this.performers[side[1][2]]; this.vocals.cx = freeCx[1]; this.vocals.autoPlay = true;
    this.sideLead = [this.drums, this.vocals].find(c => c.instrument === 0) || null;
    // maker lineup pick — excluded members don't take the stage or draw their lanes
    const band = s.band ? new Set(s.band) : null;
    this.drums.off = !!(band && !band.has(side[0][2]));
    this.vocals.off = !!(band && !band.has(side[1][2]));
    // stage follows the pick too: played character moves to center (Dess
    // fronts on her own song and the lane's usual member steps offstage)
    const CHARNAMES = ['kris', 'susie', 'ralsei'], slotX = [56, 280, 486];
    this.performers.dess.visible = this.playerChar === 'dess';
    this.performers.noelle.visible = this.playerChar === 'noelle';
    // a char-led song is a true one-person show — everywhere else the band stays
    // (ruyb's 'solo' is the karaoke insert, not a visual solo)
    if (s.char === 'dess' || s.char === 'noelle') for (const n of CHARNAMES) this.performers[n].visible = false;
    else if (band) for (const n of CHARNAMES) if (!band.has(n)) this.performers[n].visible = false;
    if (this.playerChar === 'dess' || this.playerChar === 'noelle') {
      this.performers[this.playerChar].x = 280;
      this.performers[CHARNAMES[this.playerInst]].x = -200;
    } else {
      this.performers[CHARNAMES[this.playerInst]].x = 280;
    }
    this.performers[side[0][2]].x = slotX[0];
    this.performers[side[1][2]].x = slotX[2];
    this.lyrics = this.lyricData.map(e => {
      if (e.clear) return { t: e.t, main: '', cens: '' };
      if (e.censored != null) return { t: e.t, main: e.lyric, cens: e.censored };
      return { t: e.t, main: e.lyric.replace(/[-<>+＜＞＋]/g, ''), cens: e.lyric };
    });
    this.events = buildEvents(this);
    this.evIdx = 0;
  }

  // GML obj_rhythmgame event_user(0): start performance
  begin() {
    this.begun = true;
    this.bgCon = 1;
    this.showChart = 1;
    this.buttonAlpha = 9;
    this.frame = 0;
  }

  noteskip(t) {
    const ts = this.timestamps, d = this.soloDiff, tp = this.trackpos;
    if (!ts) return t;
    if (d < 2) {
      const sd = ts[d + 1], skip = ts[3] - sd;
      if (tp <= sd && t >= ts[3]) t -= skip;
      else if (tp >= ts[3] && t <= sd) t += skip;
    }
    if (d > 0) {
      const sd = ts[d], skip = sd - ts[0];
      if (tp <= ts[0] && t >= sd) t -= skip;
      else if (tp >= sd && t <= ts[0]) t += skip;
    }
    return t;
  }

  fireEvents() {
    while (this.evIdx < this.events.length && this.trackpos >= this.events[this.evIdx][0]) {
      this.events[this.evIdx][1](this);
      this.evIdx++;
    }
  }

  // one 30Hz frame. input: { pressed:[b0,b1], held:[b0,b1] }
  step(input, perfMs) {
    const m = this.music;
    this.frame++;
    this.bgTimer++;
    this.mx = input.mx; this.my = input.my; this.mouseLive = input.mouseLive; // for vocal aim
    if (input.menu) this.malwareClose(); // C slams the topmost virus window
    if (this.auto) this.usedAuto = true; // autoplay taints the whole run — score never counts
    this.palettePos = movetowards(this.palettePos, 1 - this.bgCon, 0.1);
    this.chartLerp = movetowards(this.chartLerp, this.showChart, 0.05);
    this.chartEase = easeOut2(this.chartLerp);
    if (!this.begun) { for (const p of Object.values(this.performers)) p.step(this); return; }
    if (!this.started && this.frame >= 3 && !this.songDone) {
      m.start(this.song.t1, this.song.t2, this.trackstart, { oneAtATime: this.song.oneAtATime, rate: this.speedRate || 1 });
      this.started = true;
    }
    // safety net: if any live source isn't at the modifier rate, fix it (and the seg bookkeeping)
    if (this.started && this.speedRate !== 1 && this.loseCon < 1) {
      let bad = false;
      for (const pair of m.live)
        for (const k of ['t1', 't2'])
          if (pair[k] && Math.abs(pair[k].playbackRate.value - this.speedRate) > 0.001) { pair[k].playbackRate.value = this.speedRate; bad = true; }
      if (bad) {
        m.rate = this.speedRate;
        const t = m.heardTime(), last = m.segs[m.segs.length - 1];
        if (last) { last.offset += (t - last.ctxStart) * last.rate; last.ctxStart = t; last.rate = this.speedRate; } // keep trackpos continuous
      }
    }
    if (this.started && this.loseCon < 2) this.trackpos = m.trackpos(perfMs);
    // BRG notechart events: switch bpm / signature at their scheduled times
    if (this.bpmEv.length || this.tsEv.length) {
      const tp = this.trackpos;
      while (this.bpmI + 1 < this.bpmEv.length && tp >= this.bpmEv[this.bpmI + 1][0]) this.bpmI++;
      while (this.bpmI > 0 && tp < this.bpmEv[this.bpmI][0]) this.bpmI--;
      while (this.tsI + 1 < this.tsEv.length && tp >= this.tsEv[this.tsI + 1][0]) this.tsI++;
      while (this.tsI > 0 && tp < this.tsEv[this.tsI][0]) this.tsI--;
      this.bpm = this.bpmEv.length ? this.bpmEv[this.bpmI][1] : this.song.bpm;
      this.signature = this.tsEv.length ? this.tsEv[this.tsI][1] : 4;
      this.notespacing = 60 / this.bpm;
      this.meter = this.notespacing * this.signature;
    }
    // tutorial hint pointer — [t, text] or [t, text, modsPatch]
    while (this.hintIdx < this.hintData.length && this.trackpos > this.hintData[this.hintIdx][0]) {
      const h = this.hintData[this.hintIdx];
      this.curHint = h[1];
      if (h[2]) this.applyMods(h[2]);
      this.hintIdx++;
    }
    for (const p of Object.values(this.performers)) p.step(this);
    if (!this.started) return;

    this.fireEvents();
    const b = Math.floor(this.trackpos / this.notespacing);
    if (this.lastBeat !== null && b !== this.lastBeat) this.beat = true;
    this.lastBeat = b;
    if (this.soloCharts) this.stepSolo();
    if (this.loseCon < 2 && !this.songDone) {
      this.stepLyrics(this.trackpos); // every instrument, not just the guitar lane loop
      (this.playerInst === 2 ? this.stepVoice(input) : this.stepLead(input));
    }
    if (this.ev) eventStep(this, input);
    if (this.loseCon < 2) { this.drums.step(); this.vocals.step(); }
    this.drawPhase();
    this.stepEnd();
  }

  stepSolo() {
    const tp = this.trackpos, ts = this.timestamps, m = this.music;
    if (this.soloCon === 0 && tp >= ts[0] - 2) {
      if (this.soloDiff < 0) this.soloDiff = this.fame >= 10000 ? 2 : this.fame >= 6000 ? 1 : 0;
      const tgt = this.sideLead || this; // solo notes always belong to the lead part
      for (const n of this.soloCharts[this.soloDiff]) tgt.notes.push({ ...n });
      for (const n of this.finale) tgt.notes.push({ ...n });
      tgt.notes.sort((a, b) => a.t - b.t);
      if (this.soloDiff !== 0) m.jump(ts[0], ts[this.soloDiff]);
      this.soloCon = 1;
    } else if (this.soloCon === 1 && tp >= ts[0]) {
      this.soloCon = 2;
    } else if (this.soloCon === 2 && tp >= ts[this.soloDiff + 1] - 2) {
      if (this.soloDiff + 1 !== 3) m.jump(ts[this.soloDiff + 1], ts[3]);
      this.soloCon = 3;
    } else if (this.soloCon === 3 && tp >= ts[this.soloDiff + 1]) {
      this.soloCon = 4;
    }
  }

  stepLead(input) {
    const tp = this.trackpos, avg = this.avg, m = this.music;
    const susie = this.playerInst === 1;
    const pf = this.playerPerf(); // the played performer gets the hit anims
    const hitSpr = i => pf[i ? 'hitR' : 'hitL'];
    const hard = this.hardmode;
    const cand = [];
    let lastNt = 0;
    for (let i = this.minNote; i < this.notes.length; i++) {
      const n = this.notes[i];
      lastNt = n.t - tp;
      const w = (n.death ? 0.06 : 0.12) * this.judgeScale; // BRG: death notes have a tighter detection window
      const ok = hard ? lastNt >= -0.2 * this.judgeScale && lastNt <= w : Math.abs(lastNt) <= w;
      if (ok || (this.auto && lastNt < 0)) cand.push(i); else break;
    }
    // Susie's drums: type 2 is a full-width crash bar — a hit on either pad counts
    const matchNote = (n, i) => n.type === i || (susie && n.type === 2);
    this.pressedT[0]++; this.pressedT[1]++;
    this.buffer[0]--; this.buffer[1]--;
    this.holdScore = 0;
    for (let i = 0; i < 2; i++) {
      let checkpress = input.pressed[i], holdpress = input.held[i];
      if (this.auto) {
        checkpress = false; holdpress = false;
        if (this.holdEnd[i] > 0 && tp < this.holdEnd[i]) holdpress = true;
        else for (const ni of cand) {
          const n = this.notes[ni];
          if (n.death) continue; // autoplay avoids death notes
          if (matchNote(n, i) && n.alive === 1 && n.t <= tp + avg * 0.1) { checkpress = true; holdpress = true; break; }
        }
      }
      if (checkpress) { // BOTH pose when both pads fire together (press or a double note), else the lane's hand
        const dbl = pf.both && (this.auto
          ? cand.some(ni => { const m2 = this.notes[ni]; return m2.alive === 1 && !m2.death && m2.type === 1 - i && m2.t <= tp + avg * 0.1; })
          : input.pressed[0] && input.pressed[1]);
        pf.set(dbl ? pf.both : hitSpr(i)); pf.trigger();
      }
      if (this.holdEnd[i] > 0) {
        if (this.holdEnd[i] < tp || !holdpress) {
          let hp = tp;
          if (tp >= this.holdEnd[i] - avg * 3) hp = Math.max(this.holdEnd[i], hp);
          let chain = Math.floor(((Math.min(this.holdEnd[i], hp) - this.holdStart[i]) / this.meter) * 4) * 10;
          if (hp >= this.holdEnd[i]) {
            this.scoreScale = 4; chain *= 2; this.hitTimer[i] = 4;
            if (this.boss) this.tennaScore += Math.ceil((this.holdEnd[i] - this.holdStart[i]) / (this.meter / 2) / 2);
          } else {
            if (this.boss) this.tennaScore += Math.round((tp - this.holdStart[i]) / this.meter / 2);
            m.setGuitar(false);
            const hn = this.notes[this.heldNote[i]];
            if (hn) hn.score = this.holdStart[i] - tp;
          }
          this.heldNote[i] = 0;
          this.totalScore += chain;
          this.fame += chain * this.fameMul; this.totalFame += chain * this.fameMul;
          this.points += chain;
          this.maxCombo = Math.max(this.combo, this.maxCombo);
          this.holdEnd[i] = 0;
        } else if (tp >= this.holdStart[i]) {
          pf.frame = 0;
          this.holdScore += Math.floor(((tp - this.holdStart[i]) / this.meter) * 40);
          if (this.scoreScale < 2.5) this.scoreScale += 0.4;
          if (this.hitTimer[i] <= 1) this.hitTimer[i] = 3;
        }
      }
      if (checkpress && this.buffer[i] <= 0) { this.hitTimer[i] = 5; this.hitScore[i] = 0; this.pressedT[i] = 0; this.buffer[i] = 2; }

      let firstNote = true;
      const pressBuffer = hard ? 0 : (this.judgeScale < 1 ? 1 : 3);
      if (this.pressedT[i] <= pressBuffer && cand.length) {
        for (const ni of cand) {
          const n = this.notes[ni];
          if (!matchNote(n, i) || n.alive !== 1) continue;
          if (this.auto && n.death) continue;
          let fameGain = 0;
          const acc = n.t - tp;
          // BRG death note: pressing it (outside a hair-thin safe window) hurts
          // and starts the lose sequence; dodging it entirely is the goal.
          if (n.death && Math.abs(acc) >= avg * 0.2) {
            for (let di = 0; di < 25; di++) { // death_note_penalty
              this.miss++; this.combo = 0;
              const penalty = (this.fame <= 2000 ? 100 : 200) * this.difficulty * this.fameMul;
              this.fame -= penalty; this.totalFame -= penalty;
            }
            if (this.fame > 1000) this.fame = 500;
            m.sfx('snd_hurt1.wav', 0.6, 0.4);
            this.missTimer = 60; this.hurtFlash = 60; this.invc = 180; this.hurts += 5;
            n.score = -666; n.alive = 0; this.hitScore[i] = -666;
            if (this.loseCon === 0) this.loseCon = 1;
            m.setGuitar(false);
            firstNote = false;
            break;
          }
          if (Math.abs(acc) < avg * 1.6 * this.judgeScale) {
            n.score = 100 + this.bonus; fameGain = 100; this.great++;
            if (this.boss) { this.scoreVar = (this.scoreVar % 4) + 1; this.tennaScore += this.scoreVar === 1 ? 2 : 1; }
          } else if (!hard || Math.abs(acc) < avg * 2.4 * this.judgeScale) {
            n.score = 50 + this.bonus; fameGain = this.fame < 5950 ? 60 : 50; this.good++;
            if (this.boss) this.tennaScore += 1;
          }
          else if (hard && firstNote && this.pressedT[i] === 0) {
            if (tp < n.t) {
              n.score = 0; n.alive = 0; this.missCon = 1; this.miss++;
              m.sfx(irandom(1) ? 'snd_guitarerror2.wav' : 'snd_guitarerror.wav');
            } else continue;
          } else break;
          this.totalScore += n.score;
          this.fame += fameGain * this.fameMul; this.totalFame += fameGain * this.fameMul;
          this.points += n.score;
          this.scoreScale = Math.min(4, this.scoreScale + n.score / 100);
          if (n.anim > 0 && i === 1 && !susie) pf.set(pf.hold);
          if (susie && n.type === 2) { pf.set(pf.crash); pf.trigger(); }
          if (n.score >= 40 && n.end > 0) { this.holdStart[i] = n.t; this.holdEnd[i] = n.end; this.heldNote[i] = ni; this.holdPink[i] = n.pink; }
          if (n.score >= 40) { this.combo++; this.maxCombo = Math.max(this.combo, this.maxCombo); }
          n.alive = 0;
          this.hitScore[i] = n.score;
          this.hitPink[i] = this.quirksOn && n.pink; // hit_pink_flag
          if (susie) {
            if (n.type === 2) { // crash: quiet thud + both pads flash
              m.sfx('snd_impact.wav', 0.3);
              this.hitTimer[1 - i] = 5; this.hitScore[1 - i] = n.score;
            }
            // flam accents: absorb same-moment notes on this lane + crash bars
            for (const nj of cand) {
              const m2 = this.notes[nj];
              if (m2 === n || m2.alive !== 1 || Math.abs(m2.t - n.t) > 0.07) continue;
              if (m2.type !== i && m2.type !== 2) continue;
              m2.score = n.score; m2.alive = 0;
              this.combo++; this.maxCombo = Math.max(this.combo, this.maxCombo);
              this.totalScore += m2.score; this.points += m2.score;
              if (m2.type === 2) { this.hitTimer[1 - i] = 5; this.hitScore[1 - i] = n.score; }
            }
          }
          this.pressedT[i] = 4;
          if (tp >= 0) m.setGuitar(true);
          firstNote = false;
          break;
        }
      } else if (this.pressedT[i] === 0 && this.missCon !== 1 && this.holdEnd[i] <= 0 && (hard || lastNt > pressBuffer / 30 + 0.12)) {
        // ghost strum — whiffing empty air costs the same as dropping a note
        m.sfx(['snd_guitarpickup3.wav', 'snd_guitarpickup4.wav', 'snd_guitarpickup1.wav', 'snd_guitarpickup2.wav'][irandom(1) + i * 2]);
        this.missCon = 1; this.miss++;
      }
    }
    this.fame = Math.max(0, Math.min(this.maxFame, this.fame));
  }

  // Ralsei's vocals — pitch-tracking instead of tapping. The voice orb slides
  // between three pitch rows (types 0/1/2); a note is sung if the orb is on
  // its pitch when it crosses the line. Sustains must be held on-pitch.
  stepLyrics(tp) {
    if (this.lyricIdx < this.lyrics.length && tp > this.lyrics[this.lyricIdx].t) {
      while (this.lyricIdx + 1 < this.lyrics.length && tp > this.lyrics[this.lyricIdx + 1].t) this.lyricIdx++;
      this.curLyric = this.lyrics[this.lyricIdx].main;
      this.censLyric = this.lyrics[this.lyricIdx].cens;
      this.lyricIdx++;
      this.updateLyrics = true;
    }
  }
  // the vocal line: Ralsei's own chart when he's the player, else the side chart
  get vocalNotes() { return this.playerInst === 2 ? this.notes : this.vocals.notes; }
  stepVoice(input) {
    const tp = this.trackpos, avg = this.avg, m = this.music, ral = this.playerPerf();
    const hard = this.hardmode;
    const spd = 0.11; // orb slide speed per 30Hz frame (~3.3 rows/sec)
    if (this.auto) {
      // autoplay: glide toward the nearest live note's pitch
      let tgt = this.voice;
      for (let i = this.minNote; i < this.notes.length; i++) {
        const n = this.notes[i];
        if (n.alive === 1 && !n.death && n.t >= tp - 0.05) { tgt = n.type; break; }
        if (n.t - tp > 1) break;
      }
      this.voice = movetowards(this.voice, tgt, spd);
    } else if (this.vocKeys && !IS_COARSE) {
      // keys mode: only Z/X/C move the voice; it holds its row when released
      if (input.vkey >= 0) this.voice = input.vkey;
    } else if (input.mouseLive && input.mx >= 0) {
      // mouse aims the voice directly: lane pitch positions span cx-30..cx+30
      this.voice = Math.max(0, Math.min(2, (input.mx - (320 - 30)) / 30));
    } else {
      if (input.held[0]) this.voice -= spd;
      if (input.held[1]) this.voice += spd;
    }
    this.voice = Math.max(0, Math.min(2, this.voice));

    this.holdScore = 0;
    for (let i = 0; i < 3; i++) {
      if (this.holdEnd[i] > 0) {
        const offPitch = Math.abs(this.voice - i) > 1.05;
        if (this.holdEnd[i] < tp || (!this.auto && offPitch)) { // sustained to the end or slid off pitch
          let hp = tp;
          if (tp >= this.holdEnd[i] - avg * 3) hp = Math.max(this.holdEnd[i], hp);
          let chain = Math.floor(((Math.min(this.holdEnd[i], hp) - this.holdStart[i]) / this.meter) * 4) * 10;
          if (hp >= this.holdEnd[i]) { this.scoreScale = 4; chain *= 2; this.hitTimer[i] = 4; }
          else { m.setGuitar(false); const hn = this.notes[this.heldNote[i]]; if (hn) hn.score = this.holdStart[i] - tp; }
          this.heldNote[i] = 0;
          this.totalScore += chain;
          this.fame += chain * this.fameMul; this.totalFame += chain * this.fameMul;
          this.points += chain;
          this.maxCombo = Math.max(this.combo, this.maxCombo);
          this.holdEnd[i] = 0;
          ral.set(ral.idle);
        } else if (tp >= this.holdStart[i]) {
          ral.frame = 0;
          this.holdScore += Math.floor(((tp - this.holdStart[i]) / this.meter) * 40);
          if (this.scoreScale < 2.5) this.scoreScale += 0.4;
          if (this.hitTimer[i] <= 1) this.hitTimer[i] = 3;
        }
      }
    }

    // sing candidates in the timing window
    const cand = [];
    for (let i = this.minNote; i < this.notes.length; i++) {
      const n = this.notes[i];
      const d = n.t - tp;
      const ok = hard ? d >= -0.2 * this.judgeScale && d <= 0.12 * this.judgeScale : Math.abs(d) <= 0.12 * this.judgeScale;
      if (ok || (this.auto && d < 0)) cand.push(i); else break;
    }
    for (const ni of cand) {
      const n = this.notes[ni];
      if (n.alive !== 1) continue;
      const pacc = this.auto ? 0 : Math.abs(this.voice - n.type);
      const acc = n.t - tp;
      if (n.death) { // singing a death note = the hit lands on you
        if (pacc < 0.45 && Math.abs(acc) < avg * 2) {
          for (let di = 0; di < 25; di++) {
            this.miss++; this.combo = 0;
            const penalty = (this.fame <= 2000 ? 100 : 200) * this.difficulty * this.fameMul;
            this.fame -= penalty; this.totalFame -= penalty;
          }
          if (this.fame > 1000) this.fame = 500;
          m.sfx('snd_hurt1.wav', 0.6, 0.4);
          this.missTimer = 60; this.hurtFlash = 60; this.invc = 180; this.hurts += 5;
          n.score = -666; n.alive = 0;
          if (this.loseCon === 0) this.loseCon = 1;
          m.setGuitar(false);
        }
        continue;
      }
      if (pacc < 0.5 * this.judgeScale) {
        n.score = pacc < 0.25 * this.judgeScale ? 100 + this.bonus : 60 + this.bonus;
        const fameGain = n.score >= 100 ? 100 : (this.fame < 5950 ? 60 : 50);
        if (n.score >= 100) this.great++; else this.good++;
        this.totalScore += n.score;
        this.fame += fameGain * this.fameMul; this.totalFame += fameGain * this.fameMul;
        this.points += n.score;
        this.scoreScale = Math.min(4, this.scoreScale + n.score / 100);
        if (n.end > 0) { this.holdStart[n.type] = n.t; this.holdEnd[n.type] = n.end; this.heldNote[n.type] = ni; this.holdPink[n.type] = n.pink; }
        this.combo++; this.maxCombo = Math.max(this.combo, this.maxCombo);
        n.alive = 0;
        this.hitScore[n.type] = n.score;
        this.hitTimer[n.type] = 5;
        this.hitPink[n.type] = this.quirksOn && n.pink;
        this.lastNote = n.type; this.cooldown = 2;
        ral.set(ral.mid);
        if (tp >= 0) m.setGuitar(true);
      }
    }
    this.cooldown = Math.max(0, this.cooldown - 1 / 15);
    if (this.cooldown <= 0 && !this.holdEnd.some(v => v > 0)) ral.set(ral.idle);
    this.notex = movetowards(this.notex, 0, 4);
    this.fame = Math.max(0, Math.min(this.maxFame, this.fame));
  }

  playerPerf() { return this.playerChar === 'dess' ? this.performers.dess : this.playerChar === 'noelle' ? this.performers.noelle : [this.performers.kris, this.performers.susie, this.performers.ralsei][this.playerInst]; }

  // C key slams the topmost virus window shut (MALWARE modifier)
  malwareClose() {
    const mw = this.malware;
    const w = mw?.wins[mw.wins.length - 1];
    if (!w || w.t < 0.25) return;
    w.t = Math.max(w.t, 5.4);
    this.music.sfx('snd_menumove.wav');
  }

  // tutorial lessons toggle modifiers mid-song via chart hints: [t, text, {ghost:1}]
  applyMods(patch) {
    this.mods = this.mods || {};
    Object.assign(this.mods, patch);
    if ('perfect' in patch) this.judgeScale = patch.perfect ? 0.5 : 1;
    if ('malware' in patch) this.malware = patch.malware ? (this.malware || { next: this.trackpos + 1.5, wins: [] }) : null;
  }

  // logic that GML performs inside Draw events (note expiry + miss penalties)
  drawPhase() {
    const tp = this.trackpos, m = this.music;
    // lead expiry
    const endBuf = tp - (this.hardmode ? 0.08666666666666667 : 0.12) * this.judgeScale;
    for (let i = Math.max(this.minNote - 8, 0); i < this.notes.length; i++) {
      const n = this.notes[i];
      const t = this.song.id === 0 ? this.noteskip(n.t) : n.t;
      if (t >= endBuf) { if (n.t > tp + 2) break; continue; }
      if (n.score <= 0 && n.alive === 1 && this.fade === 1) {
        if (n.death) { this.combo++; this.maxCombo = Math.max(this.combo, this.maxCombo); } // survived
        else { this.missCon = 1; this.miss++; }
        if (n.pink) { // BRG pink note: letting it pass is instant death
          this.missTimer = 60; this.hurtFlash = 60; this.invc = 180; this.hurts += 5;
          this.fame = 0;
          if (this.loseCon === 0) this.loseCon = 1;
        }
      }
      n.alive = 0; this.minNote = i + 1;
    }
    this.drums.expire();
    this.vocals.expire();

    if (this.missCon === 1 && this.loseCon === 0) {
      const susie = this.fixedPenalty !== 0;
      if (this.invc <= 0) {
        if (!susie) m.sfx('snd_hurt1.wav', 0.6, 0.9);
        if (susie && this.fixedPenalty > 0) {
          if (this.fade < 1 || this.fame > 2000 || this.song.id === 1) { this.fame -= this.fixedPenalty; this.totalFame -= this.fixedPenalty; }
        } else {
          let pen = (this.fame <= 2000 ? 100 : 200) * this.difficulty * this.fameMul;
          if (susie && this.fade === 1) pen = this.fame <= 2000 ? 0 : Math.min(pen, this.fame - 2000);
          this.fame -= pen; this.totalFame -= pen;
          if (this.fame < 0 && !this.boss) this.loseCon = 1; // event_user(5): freeplay / song 0 only
        }
      }
      if (!susie) { this.combo = 0; if (!this.boss) m.setGuitar(false); }
      this.missCon = 2;
      if (susie) this.missTimer = 10;
      else if (this.invc <= 0) {
        if (this.boss) { this.failCount = Math.min(3, this.failCount + 1); this.roundFails++; }
        this.hurts++; this.missTimer = 10;
        if (this.fade === 1) this.hurtFlash = 12;
        this.playerPerf().shake = 10;
        this.invc = this.hardmode || this.boss ? 20 : 60;
      }
      this.fixedPenalty = 0;
    } else if (this.invc > 0) { this.invc--; this.hurtFlash--; }
    // FRAGILE: any miss on the counter is a run-ender, whatever path set it
    if (this.mods?.fragile && this.miss > 0 && this.loseCon === 0) this.loseCon = 1;
  }

  stepEnd() {
    const m = this.music;
    for (let i = 0; i < this.hitTimer.length; i++) if (this.hitTimer[i] > 0) this.hitTimer[i] -= this.pitch;
    for (const c of [this.drums, this.vocals]) {
      for (let i = 0; i < 3; i++) if (c.hitTimer[i] > 0) c.hitTimer[i] -= this.pitch;
      if (c.cooldown > 0) c.cooldown -= 1 / 15;
      c.notex = movetowards(c.notex, 0, 4);
      c.brightness = movetowards(c.brightness, c.targetBrightness, 0.025);
    }
    if (this.missTimer > 0) this.missTimer--;
    if (this.drums.missTimer > 0) this.drums.missTimer--;
    // hurt pose: hurt flashes and every missed note flash the player's miss
    // sprite briefly (only chars that have one — Noelle); restores when done
    if (this.miss > (this._lastMiss || 0)) { this._lastMiss = this.miss; this.hurtPoseT = 25; }
    if (this.hurtPoseT > 0) this.hurtPoseT--;
    const hpf = this.playerPerf();
    if (hpf?.hurt) {
      if ((this.hurtFlash > 0 || this.hurtPoseT > 0) && hpf.sprite !== hpf.hurt) hpf.set(hpf.hurt);
      else if (this.hurtFlash <= 0 && this.hurtPoseT <= 0 && hpf.sprite === hpf.hurt) hpf.set(hpf.mid || hpf.ready || hpf.sprite);
    }
    // noelle: once a hit's sing strip finishes, back to her static idle
    const np = this.performers.noelle;
    if (np?.visible && np.sprite === 'spr_noelle_sing' && !np.imageSpeed && np.frame >= frameCount(np.sprite) - 1) np.set(np.idle);
    // ACCELERATION: note scroll speed climbs with combo (up to 2x at 150), eases back on a drop
    if (this.mods?.accel) {
      const tgt = 1 + Math.min(this.combo, 150) / 150;
      this.scrollK = movetowards(this.scrollK, tgt, 0.045);
    } else this.scrollK = movetowards(this.scrollK || 1, 1, 0.045); // tutorial toggles: decay to 1
    // MALWARE: popup ads spawn on a timer, hold ~4s, then slide off
    const mw = this.malware;
    if (mw && this.started && !this.songDone && this.loseCon < 1 && this.trackpos > 0) {
      if (this.trackpos > mw.next && mw.wins.length < 6) {
        mw.next = this.trackpos + 2 + Math.random() * 1.5;
        const ADS = ['spr_poppup_ad_error', 'spr_poppup_ad_infected', 'spr_poppup_ad_restricted',
          'spr_poppup_ad_loading', 'spr_poppup_ad_maus', 'spr_poppup_ad_addison',
          'spr_poppup_ad_everyman', 'spr_poppup_ad_poppup', 'spr_poppup_ad_1'];
        mw.wins.push({
          x: 60 + Math.random() * 400, y: 50 + Math.random() * 290, t: 0,
          ad: ADS[irandom(ADS.length - 1)],
        });
        m.sfx('snd_txtspam.wav');
        if (Math.random() < 0.25) m.sfx('snd_spamton_laugh.wav', 0.5);
      }
      for (const w of mw.wins) w.t += 1 / FPS;
      mw.wins = mw.wins.filter(w => w.t < 6); // ~5.4s linger, 0.6s slide-out
    }
    if (this.fame <= 2000 && this.loseCon < 2) this.siner++;
    if (this.buttonAlpha > 0) this.buttonAlpha -= 0.05;
    if (this.stageCon >= 1) this.stageCon = movetowards(this.stageCon, 1, 0.05);
    if (this.smooth) this.hue = (this.hue + 4) % 255;
    else if (this.beat) { this.hue = (this.hue + 106.25) % 255; this.beat = false; }

    // spotlight / full-fame state (side effects of spotlight_col)
    if (this.fame >= 12000 && this.combo >= 15) {
      if (this.stageCon === 0) { this.stageCon = 2; m.sfx('snd_crowd_cheer_single.wav', 0.7); }
    } else if (this.stageCon >= 1) this.stageCon = 0;

    // losing
    if (this.loseCon >= 1) this.fade = movetowards(this.fade, 0, 0.05);
    if (this.loseCon === 1 && !this.songDone) {
      this.pitch = this.fade;
      m.setPitch((this.speedRate || 1) * this.fade);
      if (this.fade <= 0.5) { this.performers.ralsei.set('spr_ralsei_rock_surprise'); this.performers.ralsei.loop = false; this.performers.ralsei.imageSpeed = 0; this.performers.ralsei.frame = 1; }
      if (this.fade === 0) { m.stop(); this.loseCon = 2; }
    }
    if (!this.songDone && (this.trackpos >= this.trackLength || this.loseCon === 2)) {
      this.gameWon = this.fame > 0 && this.loseCon === 0;
      this.songDone = true;
      this.showChart = 0;
    }
  }
}

// ---------------------------------------------------------------- Tenna boss
// obj_rhythmgame with tenna_boss = true: the battle music loops forever, and
// each turn charts an ~8s window starting from wherever the song currently is.
const ceilToBeat = (t, bpm, div = 4) => { const mps = 60 / bpm / div; return Math.ceil(t / mps) * mps; };
const floorToMultiple = (v, m) => Math.floor(v / m) * m;
export const BOSS_ROUNDS = 5;

export class BossGame extends RhythmGame {
  reset() {
    super.reset();
    this.all = { lead: this.notes, drums: this.drums.notes, vocals: this.vocals.notes };
    this.notes = []; this.drums.notes = []; this.vocals.notes = [];
    this.events = []; this.lyrics = [];
    this.trackLength = Infinity;
    this.trackstart = Math.random() * 82.5; // track start randomized
    this.trackpos = this.trackstart;
    Object.assign(this, {
      tennaScore: 0, scoreVar: 0, failCount: 0, roundFails: 0, speedMod: 2, clean: 0, round: 0, cleared: 0,
      phase: 'intro', phaseT: 0, chartStart: 0, chartEnd: 0, bossOver: false, xShake: [0, 0, 0], prevFails: 0,
    });
    this.drums.autoPlay = true;
    this.drums.targetBrightness = this.vocals.targetBrightness = 0.75;
    const { kris, susie, ralsei, dess, noelle } = this.performers;
    kris.set(kris.ready);
    susie.set('spr_susie_drum_ready');
    ralsei.set('spr_ralsei_sing_polite_closed');
    dess.set('spr_dess_guitar_ready');
    noelle.set('spr_noelle_idle');
  }

  begin() { super.begin(); this.showChart = 0; this.buttonAlpha = 0; }

  step(input, perfMs) {
    const m = this.music;
    this.frame++; this.bgTimer++;
    this.palettePos = movetowards(this.palettePos, 1 - this.bgCon, 0.1);
    this.chartLerp = movetowards(this.chartLerp, this.showChart, 0.05);
    this.chartEase = easeOut2(this.chartLerp);
    for (const p of Object.values(this.performers)) p.step(this);
    if (!this.begun) return;
    if (!this.started && this.frame >= 3) {
      m.start(this.song.t1, this.song.t2, this.trackstart, { oneAtATime: false, loop: this.song.len, guitar: false, t1vol: 0.9 });
      this.started = true;
    }
    if (!this.started) return;
    this.trackpos = m.trackpos(perfMs);
    const b = Math.floor(this.trackpos / this.notespacing);
    if (this.lastBeat !== null && b !== this.lastBeat) this.beat = true;
    this.lastBeat = b;
    this.phaseT++;
    if (this.phase === 'intro' && this.phaseT >= 75) this.startRound();
    else if (this.phase === 'between' && this.phaseT >= 75) this.startRound();
    if (this.phase === 'round') {
      this.stepLead(input);
      this.drums.step(); this.vocals.step();
      this.drawPhase();
      if (this.failCount >= 3) this.endRun();
      else if (this.trackpos >= this.chartEnd) this.endRound();
    }
    // MISS box shake (obj_tenna_minigame_ui)
    for (let k = 0; k < 3; k++) {
      if (this.failCount >= k + 1 && this.prevFails === k) this.xShake[k] = 15;
      if (this.xShake[k] > 0) this.xShake[k]--;
    }
    this.prevFails = this.failCount;
    this.stepEnd();
  }

  startRound() {
    const tp = this.trackpos, len = this.song.len;
    this.round++;
    this.chartStart = ceilToBeat(tp + 45 / 30, this.bpm, 0.5);
    this.chartEnd = tp + floorToMultiple((270 - 30) / 30, this.meter / 2);
    const pick = arr => {
      const out = [];
      for (let k = Math.floor(this.chartStart / len); k <= Math.floor(this.chartEnd / len); k++)
        for (const n of arr) {
          const t = n.t + k * len;
          if (t >= this.chartStart && t <= this.chartEnd) out.push({ ...n, t, end: n.end ? n.end + k * len : 0, alive: 1, score: 0 });
        }
      return out.sort((a, b) => a.t - b.t);
    };
    this.notes = pick(this.all.lead); this.minNote = 0;
    this.drums.notes = pick(this.all.drums); this.drums.minNote = 0;
    this.vocals.notes = pick(this.all.vocals); this.vocals.minNote = 0;
    for (const c of [this, this.drums, this.vocals]) { c.holdEnd = c.holdEnd.map(() => 0); c.combo = 0; }
    this.fameMul = 80 / Math.max(1, this.notes.length);
    this.notespeed = Math.round((120 * this.speedMod) / 30) * 30;
    this.roundFails = 0;
    this.showChart = 1;
    this.buttonAlpha = this.speedMod <= 2 ? 5 : 0;
    const v0 = this.vocals.notes[0];
    if (!v0 || this.chartStart + this.meter * 2 < v0.t) this.performers.ralsei.set('spr_ralsei_sing_clap');
    else this.performers.ralsei.set('spr_ralsei_sing_polite_closed');
    this.phase = 'round'; this.phaseT = 0;
  }

  endRound() {
    const m = this.music;
    m.t1vol = 1; m.guitar = false;
    m.fadeStems(1, 0, 30); // mus_volume(track1, 1, 30); mus_volume(track2, 0, 30)
    this.showChart = 0;
    this.cleared++;
    if (this.roundFails === 0) { this.clean++; this.speedMod = this.clean >= 2 ? 3 : 2.5; }
    if (this.endless && this.cleared > 3) this.speedMod = Math.min(5, 3 + (this.cleared - 3) * 0.25); // endless keeps ramping
    this.phase = 'between'; this.phaseT = 0;
    if (!this.endless && this.cleared >= BOSS_ROUNDS) { this.phase = 'over'; this.bossOver = true; this.songDone = true; this.gameWon = true; }
  }

  endRun() {
    this.music.fadeStems(0, 0, 45);
    this.showChart = 0;
    this.phase = 'over';
    this.bossOver = true;
    this.songDone = true;
    this.gameWon = false;
  }
}
