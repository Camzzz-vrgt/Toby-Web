// Song table + scripted music events, ported from scr_rhythmgame_song_load /
// scr_rhythmgame_load_events (ch3 story behaviour + ch4 freeplay behaviour).
export const roundToBeat = (t, bpm, div = 4, off = 0) => {
  if (div <= 0) div = 1;
  const mps = 60 / bpm / div;
  return Math.round((t - off) / mps) * mps + off;
};

export const SONGS = [
  {
    id: 0, key: 'ruyb', name: 'Raise Up Your Bat',
    t1: 'ch3_karaoke_no_guitar.ogg', t2: 'ch3_karaoke_full.ogg',
    bpm: 230, len: 174.26, speed: 150, trackstart: 0, oneAtATime: true,
    chart: 'ch3/lightners_live', lyrics: 'ch3/lightners_live_lyrics', solo: true,
    ranks: [14500, 18000, 22000, 25000, 28000],
  },
  {
    id: 2, key: 'tvtime', name: "It's TV Time!",
    t1: 'tenna_battle.ogg', t2: 'tenna_battle_guitar.ogg',
    bpm: 148, len: 165.405, speed: 120 * 1.5, trackstart: -(60 / 148) * 4, oneAtATime: false,
    chart: 'ch3/tenna_boss',
    ranks: [33500, 37000, 41000, 44000, 47000],
  },
  {
    id: 10, key: 'knockdown', name: 'Knock You Down!!',
    t1: 'rhythm_knockdown_no_guit.ogg', t2: 'rhythm_knockdown_combined.ogg',
    bpm: 195, len: 137.846, speed: 120 * 1.5, trackstart: roundToBeat(-2 * (240 / 195), 195), oneAtATime: true,
    chart: 'ch4/knockdown',
    ranks: [32500, 36000, 40000, 43000, 45000],
  },
  {
    id: 2, key: 'tennabattle', name: 'Tenna Battle', boss: true,
    t1: 'tenna_battle.ogg', t2: 'tenna_battle_guitar.ogg',
    bpm: 148, len: 165.405, speed: 120, trackstart: 0, oneAtATime: false,
    chart: 'ch3/tenna_boss', ranks: null,
  },
  {
    id: 1, key: 'soundcheck', name: 'Sound Check',
    t1: 'ch3-practice_song_noguit.ogg', t2: 'ch3-practice_song_combined.ogg',
    bpm: 75, len: 24, speed: 90, trackstart: 0, oneAtATime: true,
    chart: 'ch3/soundcheck',
    ranks: null, // tutorial song, not ranked
  },
];
for (const s of SONGS) if (!s.boss) s.speed = Math.round(s.speed / 30) * 30; // round_to_multiple(notespeed, 30)

// castle TV door signs (obj_dw_rhythm_symbol) + local previews (scr_rhythmgame_song_select)
export const DOOR = {
  knockdown: { sign: 'spr_dw_castle_tv_sign_queen_laugh', sx: 0, sy: 0, preview: 'snd_songpreview_knockdown.wav', anim: 0.2 },
  tvtime: { sign: 'spr_board_tennaface', frame: 2, sx: 9, sy: 1, preview: 'snd_songpreview_tenna.wav' },
  ruyb: { sign: 'spr_dw_castle_tv_sign_guitar', sx: 20, sy: 12, preview: 'snd_songpreview_video.wav', pulse: true },
  tennabattle: { sign: 'spr_sepia_room_tv_smile', sx: 1, sy: 3, preview: 'snd_songpreview_tenna.wav' },
  soundcheck: { sign: 'spr_musical_notes_small', sx: 25, sy: 17, preview: null },
  tut_kris: { sign: 'spr_dw_castle_tv_sign_guitar', sx: 20, sy: 12, preview: null },
  tut_susie: { sign: 'spr_flat_note_symbol', sx: 24, sy: 12, preview: null },
  tut_ralsei: { sign: 'spr_sharp_note_symbol', sx: 24, sy: 12, preview: null },
  tut_mods: { sign: 'spr_dw_castle_tv_sign_hand', sx: 24, sy: 12, preview: null },
};
export const MENU_ORDER = ['knockdown', 'tvtime', 'ruyb', 'tennabattle', 'soundcheck'];

// ---------------------------------------------------------------- BRG import
// Songs + albums from the "Better Rhythm Games" mod (tools/import_brg.py output).
import { BRG_ALBUMS, BRG_SONGS } from './songs_brg.js';

const DEF_RANKS = 'auto';
const DEFAULT_COVER = {
  knockdown: 'spr_dw_castle_tv_sign_queen_laugh', tvtime: 'spr_board_tennaface',
  ruyb: 'spr_dw_castle_tv_sign_guitar', tennabattle: 'spr_sepia_room_tv_smile', soundcheck: 'spr_musical_notes_small',
};
const BRG = BRG_SONGS.map(s => ({
  id: s.ruyb ? 0 : 100 + +s.key.slice(3), key: s.key, name: s.name, brg: true, vanilla: !!s.ruyb, sid: s.sid,
  album: s.album, cover: s.cover ? `covers/${s.cover}` : null,
  t1: `brg/${s.t1}`, t2: `brg/${s.t2 || s.t1}`,
  bpm: s.bpm, len: s.len, speed: s.speed,
  trackstart: s.trackstart, trackstartHard: s.trackstartHard,
  oneAtATime: s.oneAtATime, solo: !!s.ruyb,
  chart: s.chart, chartHard: s.chartHard, lyrics: s.lyrics,
  preview: s.preview ? `brg/${s.preview}` : null, pbpm: s.pbpm || s.bpm,
  hardOnly: s.hardOnly, ranks: DEF_RANKS,
}));
for (const s of SONGS) { s.vanilla = true; s.album = 'lightners'; s.previewWav = DOOR[s.key]?.preview; s.pbpm = s.bpm; s.cover = null; s.icon = DEFAULT_COVER[s.key]; }

// ---------------------------------------------------------------- tutorial
// HOW TO PLAY lesson stages: same song + three char-forced charts teaching
// each mechanic. Unranked, no difficulty/char pickers (menu checks s.char).
const TUT = [
  { key: 'tut_kris', name: 'How To Play: GUITAR', char: 'kris', icon: 'spr_dw_castle_tv_sign_guitar' },
  { key: 'tut_susie', name: 'How To Play: DRUMS', char: 'susie', icon: 'spr_flat_note_symbol' },
  { key: 'tut_ralsei', name: 'How To Play: VOCALS', char: 'ralsei', icon: 'spr_sharp_note_symbol' },
  { key: 'tut_mods', name: 'How To Play: MODIFIERS', char: 'kris', icon: 'spr_dw_castle_tv_sign_hand', chart: 'tut/mods' },
].map((o, i) => ({
  id: 400 + i, ...o, tutorial: true, brg: true, album: 'tutorial', cover: `covers/${o.key}.png`,
  t1: 'tut_back.ogg', t2: 'tut_full.ogg',
  bpm: 140, len: 76.6, speed: 120, trackstart: -4 * (60 / 140), oneAtATime: true,
  chart: o.chart || `tut/${o.char}`, ranks: null, pbpm: 140, preview: null,
}));

// ---------------------------------------------------------------- custom import
// User-dropped mods (D:LLP etc) via tools/import_custom.py -> songs_custom.js
import { CUSTOM_ALBUMS, CUSTOM_SONGS } from './songs_custom.js';

const CUSTOM = CUSTOM_SONGS.map(s => ({
  id: 300 + +s.key.slice(4), key: s.key, name: s.name, artist: s.artist, brg: true, sid: s.sid,
  album: s.album, cover: s.cover ? `covers/${s.cover}` : null,
  t1: `brg/${s.t1}`, t2: `brg/${s.t2 || s.t1}`,
  bpm: s.bpm, len: s.len, speed: s.speed,
  trackstart: s.trackstart, trackstartHard: s.trackstartHard,
  oneAtATime: s.oneAtATime, solo: !!s.solo, char: s.char, bg: s.bg,
  chart: s.chart, chartHard: s.chartHard, lyrics: s.lyrics,
  preview: s.preview ? `brg/${s.preview}` : null, pbpm: s.pbpm || s.bpm,
  hardOnly: s.hardOnly, ranks: DEF_RANKS,
}));

export const ALL_SONGS = [...SONGS, ...TUT, ...BRG, ...CUSTOM];
export const ALBUMS = [
  { key: 'lightners', title: 'LIGHTNERS LIVE', cover: null, songs: MENU_ORDER.map(k => SONGS.find(s => s.key === k)) },
  { key: 'tutorial', title: 'HOW TO PLAY', cover: 'covers/tutorial.png', songs: TUT },
  ...BRG_ALBUMS.map(a => ({ key: a.key, title: a.title, cover: `covers/${a.cover}`, songs: BRG.filter(s => s.album === a.key) })),
  ...CUSTOM_ALBUMS.map(a => ({ key: a.key, title: a.title, cover: a.cover ? `covers/${a.cover}` : null, songs: CUSTOM.filter(s => s.album === a.key) })),
];
export const albumOf = key => ALBUMS.find(a => a.key === key);

// scr_rhythmgame_rank_scores(song, arg1). The evaluation screen and castle TV
// both call it without arg1, so Hard is graded on the normal table.
//
// Songs without a hand-tuned table ('auto') scale to the chart's own max —
// a 1200-note marathon and a 30-second jingle can't share one threshold bar.
export const RANK_FRACS = [0.5, 0.62, 0.76, 0.87, 0.95];
export function chartMaxPoints(notes, bpm, signature = 4, bonus = 0) {
  const meter = (60 / bpm) * signature;
  let max = 0;
  for (const n of notes || []) {
    if (n.death) continue;
    max += 100 + bonus;
    if ((n.end || 0) > n.t) max += Math.floor((n.end - n.t) / meter * 4) * 20;
  }
  return max;
}
export function rankScores(song, hardTable = false, maxPoints = 0) {
  const base = song.ranks === 'auto' ? RANK_FRACS.map(f => Math.round(f * (maxPoints || 28000))) : song.ranks;
  return base.map(r => (hardTable ? r * 1.1 - 1200 : r));
}
export function getRank(song, points, maxPoints = 0) {
  if (!song.ranks) return -1;
  const r = rankScores(song, false, maxPoints);
  if (points >= r[4]) return 5;
  for (let i = 0; i < 5; i++) if (points < r[i]) return i;
  return 5;
}
export const RANK_NAMES = ['Z-RANK', 'C-RANK', 'B-RANK', 'A-RANK', 'S-RANK', 'T-RANK'];

// events: [time, fn(game)]
export function buildEvents(g) {
  const s = g.song, m = g.meter, ts = g.trackstart;
  const { kris, susie, ralsei } = g.performers;
  const ev = [];
  const at = (t, fn) => ev.push([t, fn]);

  if (s.id > 3) {
    at(-m * 5, () => { g.drums.targetBrightness = 0.75; g.vocals.targetBrightness = 0.75; });
  }
  if (s.id === 0) {
    at(16.7 - m * 6, () => susie.set('spr_susie_drum_ready'));
    at(16.7 - m * 5.75, () => kris.set(kris.ready));
    at(16.7 - m * 5.5, () => ralsei.set('spr_ralsei_sing_polite_closed'));
    at(16.7 - m * 5, () => { g.drums.targetBrightness = 0.75; g.vocals.targetBrightness = 0.75; });
    if (g.story) {
      at(16.7 - m * 4, () => { g.drums.mashHit = 1; ralsei.set('spr_ralsei_rock_shock'); ralsei.shake = 10; });
      at(16.94 - m * 4, () => { g.drums.con = 0; });
      at(18.7 - m * 4, () => { g.drums.fade = 0.98; });
    } else {
      g.drums.autoPlay = true;
    }
    at(38, () => ralsei.set('spr_ralsei_sing_clap'));
    if (g.story) {
      at(39, () => { g.drums.con = -1; });
      at(39.12, () => { g.drums.mashHit = 2; });
      at(39.24, () => { g.drums.mashHit = 0; });
      at(39.36, () => { g.drums.mashHit = 0; });
      at(39.48, () => { g.drums.mashHit = 1; });
      at(39.72, () => { g.drums.con = 1; });
      at(98.09 - m, () => { g.drums.con = 5; });
    }
    at(134.5, () => { g.smooth = 1; ralsei.set('spr_ralsei_sing_clap'); });
    at(149.75, () => { g.smooth = 0; });
  } else if (s.id === 1) {
    g.drums.autoPlay = true;
    susie.imageSpeed = 0.25;
    at(ts + m * 0.5, () => { susie.set('spr_susie_drumsticks'); susie.frame = 1; });
    at(ts + m * 1.5, () => kris.set(kris.ready));
    at(ts + m * 1, () => ralsei.set('spr_ralsei_sing_clap'));
    at(ts + m * 2, () => { g.drums.fade = 1; });
    at(11, () => susie.set('spr_susie_drumsticks_2'));
    at(14.3, () => {
      susie.imageSpeed = 1; ralsei.set('spr_ralsei_rock_shock'); ralsei.shake = 10;
      g.drums.autoPlay = false; g.drums.con = 7;
    });
    at(20.3, () => { g.drums.fade = 0.98; });
    at(22.6, () => { g.drums.mashHit = 0; g.drums.con = -1; });
    at(23.5, () => susie.set('spr_susie_drum_ready'));
    at(24, () => susie.set('spr_susie_drum'));
  } else if (s.id === 2) {
    g.drums.autoPlay = true;
    at(0, () => ralsei.set('spr_ralsei_sing_clap'));
    at(17, () => ralsei.set('spr_ralsei_sing_polite_closed'));
    at(74.6, () => ralsei.set('spr_ralsei_sing_clap'));
    at(86.95, () => ralsei.set('spr_ralsei_sing_polite_closed'));
    at(158.92, () => {
      ralsei.mid = 'spr_ralsei_sing_rude'; ralsei.idle = 'spr_ralsei_sing_cuss';
      ralsei.animspeed = 2; ralsei.set('spr_ralsei_sing_rude');
    });
    at(162.16, () => { ralsei.set('spr_ralsei_sing_cuss'); ralsei.shake = 10; ralsei.animspeed = 1; });
    at(165.4, () => {
      ralsei.mid = 'spr_ralsei_sing_polite'; ralsei.idle = 'spr_ralsei_sing_polite_closed';
      ralsei.set('spr_ralsei_sing_clap');
    });
  } else {
    g.drums.autoPlay = true;
    at(ts + m * 0.5, () => susie.set('spr_susie_drum_ready'));
    at(ts + m * 1.5, () => kris.set(kris.ready));
    at(ts + m * 1, () => ralsei.set('spr_ralsei_sing_clap'));
    if (s.id === 10) {
      at(49.22, () => ralsei.set('spr_ralsei_sing_clap_wait'));
      at(53.52, () => ralsei.set('spr_ralsei_sing_clap'));
      at(132.91, () => ralsei.set('spr_ralsei_sing_clap_wait'));
    }
  }
  // music beat event -> obj_rhythmgame.beat = true
  return ev.sort((a, b) => a[0] - b[0]);
}
