// Music engine. Mirrors the GML dual-stem setup (track1 = no guitar,
// track2 = full / guitar) and exposes `trackpos` as the position of the
// audio that is *currently audible* (output-latency compensated), like
// audio_sound_get_track_position. Solo jumps are scheduled sample-exact.
import A from './assets.js';

export class Music {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.connect(this.ctx.destination);
    this.userOffset = +(localStorage.getItem('ll_offset') || 0); // ms, + = notes later
    this.segs = [];
    this.live = [];
    this.guitar = true;
    this.oneAtATime = true;
    this.volume = +(localStorage.getItem('ll_mvol') || 1);
    this.sfxVol = +(localStorage.getItem('ll_svol') || 1);
    this.master.gain.value = this.volume;
    this.sfxGain.gain.value = this.sfxVol;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this.master.gain.value = this.volume;
    localStorage.setItem('ll_mvol', this.volume);
  }
  setSfxVolume(v) {
    this.sfxVol = Math.max(0, Math.min(1, v));
    this.sfxGain.gain.value = this.sfxVol;
    localStorage.setItem('ll_svol', this.sfxVol);
  }

  // context time of the sample that is reaching the speakers at perf time `perfMs`
  heardTime(perfMs = performance.now()) {
    const c = this.ctx;
    let t;
    if (c.getOutputTimestamp) {
      const ts = c.getOutputTimestamp();
      if (ts.contextTime > 0 && ts.performanceTime > 0)
        t = ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    }
    if (t === undefined) t = c.currentTime - (c.outputLatency || c.baseLatency || 0);
    return t - this.userOffset / 1000;
  }

  start(t1, t2, trackstart, { oneAtATime = true, lead = 0.12, loop = 0, guitar = true, t1vol = 1, rate = 1 } = {}) {
    this.stop();
    this.t1 = t1; this.t2 = t2;
    this.oneAtATime = oneAtATime;
    this.guitar = guitar;
    this.loop = loop;
    this.t1vol = t1vol;
    this.rate = rate;
    const when = this.ctx.currentTime + lead;
    const ctxStart = trackstart < 0 ? when - trackstart / rate : when;
    const offset = trackstart < 0 ? 0 : trackstart;
    this.segs = [{ ctxStart, offset, rate }];
    this.live = [this._spawn(ctxStart, offset)];
  }

  _spawn(when, offset) {
    const pair = {};
    for (const k of ['t1', 't2']) {
      const s = this.ctx.createBufferSource();
      s.buffer = A.audio[this[k]];
      s.playbackRate.value = this.rate ?? 1;
      if (this.loop) { s.loop = true; s.loopStart = 0; s.loopEnd = Math.min(this.loop, s.buffer.duration); offset %= s.loopEnd; }
      const g = this.ctx.createGain();
      s.connect(g); g.connect(this.master);
      s.start(when, Math.max(0, offset));
      pair[k] = s; pair['g' + k] = g;
    }
    this._applyMix(pair);
    return pair;
  }

  _seg(t) {
    let s = this.segs[0];
    for (const seg of this.segs) if (seg.ctxStart <= t) s = seg;
    return s;
  }

  trackpos(perfMs) {
    if (!this.segs.length) return 0;
    const t = this.heardTime(perfMs);
    const s = this._seg(t);
    return s.offset + (t - s.ctxStart) * s.rate;
  }

  // when audible position reaches `fromTp`, continue playback from `toTp`
  jump(fromTp, toTp) {
    const s = this.segs[this.segs.length - 1];
    let when = s.ctxStart + (fromTp - s.offset) / s.rate;
    if (when < this.ctx.currentTime + 0.005) when = this.ctx.currentTime + 0.005;
    const old = this.live[this.live.length - 1];
    old.t1.stop(when); old.t2.stop(when);
    this.live.push(this._spawn(when, toTp));
    this.segs.push({ ctxStart: when, offset: toTp, rate: s.rate }); // keep the current speed across jumps
  }

  _applyMix(p) {
    const v = this.volume, g = this.guitar;
    const t = this.ctx.currentTime;
    p.gt1.gain.cancelScheduledValues(t); p.gt2.gain.cancelScheduledValues(t);
    // ramped, not stepped — instant .value toggles click on every hit/miss
    p.gt1.gain.setTargetAtTime(this.oneAtATime ? (g ? 0 : v) : v * (this.t1vol ?? 1), t, 0.01);
    p.gt2.gain.setTargetAtTime(g ? v : 0, t, 0.01);
  }

  // mus_volume(track1, t1, frames) style fade for both stems
  fadeStems(t1, t2, frames) {
    const now = this.ctx.currentTime, dur = frames / 30;
    for (const p of this.live) {
      p.gt1.gain.setTargetAtTime(t1, now, dur / 3);
      p.gt2.gain.setTargetAtTime(t2, now, dur / 3);
    }
  }

  // simple looping/one-shot music track (results jingles, cutscene music)
  playTrack(name, { loop = true, vol = 1, pitch = 1 } = {}) {
    this.stopTrack();
    const b = A.audio[name];
    if (!b) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.loop = loop; s.playbackRate.value = pitch;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    s.connect(g); g.connect(this.master);
    s.start();
    this.track = { s, g };
    this.trackName = name;
  }
  menuVol() { return parseFloat(localStorage.getItem('ll_menumus_vol') ?? '0.15'); }
  // menu theme pool; main.js picks this visit's track and stores it in menuTrackName
  isMenuTrack() { return !!this.menuTrackName && this.trackName === this.menuTrackName; }
  trackVolume(v, frames = 0) {
    if (!this.track) return;
    const now = this.ctx.currentTime;
    if (frames <= 0) this.track.g.gain.value = v;
    else this.track.g.gain.setTargetAtTime(v, now, frames / 90);
  }
  stopTrack() { try { this.track?.s.stop(); } catch (e) { /* noop */ } this.track = null; this.trackName = null; }

  // GML: hit -> track2 on (track1 off if oneAtATime); miss -> track2 off (track1 on)
  setGuitar(on) {
    if (this.guitar === on) return;
    this.guitar = on;
    for (const p of this.live) this._applyMix(p);
  }

  setPitch(p) {
    if (!this.segs.length) return;
    const now = this.heardTime();
    const tp = this.trackpos();
    this.segs.push({ ctxStart: now, offset: tp, rate: p });
    for (const pair of this.live) {
      pair.t1.playbackRate.value = Math.max(0.0001, p);
      pair.t2.playbackRate.value = Math.max(0.0001, p);
    }
    this.rate = p;
  }

  stop() {
    for (const p of this.live) for (const k of ['t1', 't2']) { try { p[k].stop(); } catch (e) { /* not started */ } }
    this.live = [];
    this.segs = [];
  }

  // pause: stop the stems but keep the context running so menu sfx still work;
  // resume: seek back to the frozen trackpos with the same mix/rate
  pauseTrack() {
    if (!this.live.length) return;
    this.paused = {
      t1: this.t1, t2: this.t2, tp: this.trackpos(), rate: this.segs[this.segs.length - 1].rate,
      oneAtATime: this.oneAtATime, loop: this.loop, guitar: this.guitar, t1vol: this.t1vol,
    };
    this.stop();
  }
  resumeTrack() {
    const s = this.paused;
    if (!s) return;
    this.paused = null;
    this.start(s.t1, s.t2, s.tp, { oneAtATime: s.oneAtATime, loop: s.loop, guitar: s.guitar, t1vol: s.t1vol, rate: s.rate });
  }

  sfx(name, vol = 1, pitch = 1) {
    const b = A.audio[name];
    if (!b) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = pitch;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    s.connect(g); g.connect(this.sfxGain);
    s.start();
    return s;
  }
}
