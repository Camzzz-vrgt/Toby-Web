// SONG MAKER — upload audio, chart it (click-to-place editor or record-as-you-play),
// save locally (IndexedDB), export/import as a single .llsong file, playtest in the
// real engine. Songs only reach the public site via the Discord #song-submitting channel.
import A from './assets.js';
import { spr, rect, rectOutline, drawSmooth } from './gfx.js';
import { drawText, textWidth } from './font.js';
import { ribbon, panel, inRect, UI } from './ui.js';
import { menuBg } from './title.js';
import { input } from './input.js';

export const DISCORD_URL = 'https://discord.gg/cMfYkbGdrs';
export const SUBMIT_LINE = 'WANT IT ON THE SITE? POST IT IN #song-submitting ON THE DISCORD!';
const LANE_COL = ['#01EA9E', '#17EEFF'];
const DEATH_COL = '#FF2A4A';
// chartable parts — same lane conventions the engine judges with
export const PARTS = {
  lead: { lanes: 2, holds: true, char: 'kris', col: LANE_COL, labels: ['L', 'R'], name: 'GUITAR' },
  // drums: two tap lanes; note type 2 is the crash bar across both (ntypes counts it)
  drums: { lanes: 2, ntypes: 3, holds: false, char: 'susie', col: ['#D1176A', '#EA79C8', '#FFA040'], labels: ['L', 'R'], name: 'DRUMS' },
  // vocals: a pitch track, not tap lanes — the voice orb slides between 3 rows
  vocals: { lanes: 3, holds: true, char: 'ralsei', col: ['#008000', '#B5E61D', '#00FF00'], labels: ['LOW', 'MID', 'HIGH'], name: 'VOCALS', orb: true },
};
const NOTE_OPTS = { lead: ['normal', 'death'], drums: ['normal', 'crash', 'death'], vocals: ['normal', 'death'] };
const nTypes = part => PARTS[part].ntypes || PARTS[part].lanes;
const SOLO_COL = { dess: ['#ED5807', '#FBE15C'], noelle: ['#FDFFFC', '#9BF7F4'] };
const PERFORMERS = [null, 'dess', 'noelle']; // null = the usual band
const STAGE = {
  kris: ['spr_kris_guitar_ready', 'spr_kris_guitar', 'spr_kris_guitar_high', 'spr_kris_guitar_high'],
  susie: ['spr_susie_drum_ready', 'spr_susie_drum_play', 'spr_susie_drum_play_right', 'spr_susie_drumsticks'],
  ralsei: ['spr_ralsei_sing_polite_closed', 'spr_ralsei_sing_polite', 'spr_ralsei_sing_polite', 'spr_ralsei_sing_polite'],
  dess: ['spr_dess_guitar_ready', 'spr_dess_guitar', 'spr_dess_guitar_high', 'spr_dess_guitar_high'],
  noelle: ['spr_noelle_idle', 'spr_noelle_sing', 'spr_noelle_sing', 'spr_noelle_sing'],
  kris_piano: ['spr_kris_piano_idle', 'spr_kris_piano_left', 'spr_kris_piano_right', 'spr_kris_piano_both'],
};
// kris lead skins — GUITAR is the default stage rig, PIANO sits him at the keys
const SKIN_OPTS = [['GUITAR', null], ['PIANO', 'piano']];
const HEADS = { kris: 'spr_headkris', susie: 'spr_headsusie', ralsei: 'spr_headralsei', dess: 'spr_headdess', noelle: 'spr_headnoelle' };
// LOOKS tab — stage backdrops already shipped with the site + screen effects
const BG_OPTS = [
  ['STAGE', null], ['VOID', 'black'], ['FLOWERS', 'spr_floweryrhythmgame_bg'], ['MEW MEW', 'spr_mewersgame_bg'],
  ['YELLOW', 'spr_rhythmgame_yellow_bg'], ['PIZZA', 'spr_rhythmgame_pizza_bg'], ['FNAF', 'spr_rhythmgame_fnaf_bg'],
  ['CRAFT', 'spr_mcrhythmgame_bg'], ['SCHLATT', 'spr_mcrhythmgame_schlatt_bg'], ['NETHER', 'spr_mcrhythmgame_nether_bg'],
  ['LUSH', 'spr_mcrhythmgame_lush_bg'], ['TRIAL', 'spr_mcrhythmgame_trial_bg'], ['MOVIE', 'spr_mcrhythmgame_movie_bg'],
  ['RUINS', 'spr_undertalerhythmgame_bg'],
];
const FX_OPTS = [['OFF', null], ['CRT', 'crt'], ['VHS', 'vhs'], ['PETALS', 'petals'], ['CHICKENS', 'chickens']];
const optName = (opts, v) => (opts.find(o => o[1] === v) || opts[0])[0];
const cycleOpt = (opts, v, d) => opts[(Math.max(0, opts.findIndex(o => o[1] === v)) + d + opts.length) % opts.length][1]; // unset field behaves like option 0
const cleanLyrics = arr => (Array.isArray(arr) ? arr : [])
  .filter(l => l && Number.isFinite(+l.t) && typeof l.lyric === 'string' && l.lyric.trim())
  .map(l => {
    const o = { t: +(+l.t).toFixed(4), lyric: String(l.lyric).slice(0, 80) };
    if (typeof l.censored === 'string' && l.censored.trim()) o.censored = String(l.censored).slice(0, 80);
    return o;
  }).sort((a, b) => a.t - b.t);
export const partsOf = rec => rec.parts || { lead: rec.notes || [], drums: [], vocals: [] };
const totalNotes = rec => Object.values(partsOf(rec)).reduce((a, p) => a + (p?.length || 0), 0);
const SNAPS = [4, 8, 12, 16, 24, 32, 48, 64, 0]; // 1/N notes, 0 = free
const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
const PEAK_RATE = 200; // waveform / analysis bins per second

// ---------------------------------------------------------------- storage (IndexedDB)
// two stores so the song list never has to pull every audio file into memory
let dbP = null;
function db() {
  return dbP ||= new Promise((res, rej) => {
    const r = indexedDB.open('ll_maker', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('audio'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function req(storeName, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(storeName, mode), r = fn(t.objectStore(storeName));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
  });
}
export const store = {
  list: () => req('songs', 'readonly', s => s.getAll()),
  put: rec => req('songs', 'readwrite', s => s.put(rec)),
  audio: id => req('audio', 'readonly', s => s.get(id)),
  putAudio: (id, buf) => req('audio', 'readwrite', s => s.put(buf, id)),
  del: async id => { await req('songs', 'readwrite', s => s.delete(id)); await req('audio', 'readwrite', s => s.delete(id)); },
};

// ---------------------------------------------------------------- .llsong file format
// 'LLSONG' magic, u8 version, u32 LE json length, utf-8 json, then the raw audio bytes
const MAGIC = 'LLSONG', VERSION = 1;
const META_KEYS = ['name', 'artist', 'bpm', 'offset', 'speed', 'cover', 'audioName', 'audioType', 'charter', 'char', 'bg', 'fx', 'lyrics', 'band', 'leadSkin'];
export function encodeLLSong(rec, audio) {
  const meta = { format: 'llsong', version: VERSION, site: 'lightnerslive.com' };
  for (const k of META_KEYS) meta[k] = rec[k] ?? null;
  meta.chart = partsOf(rec);
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const head = new Uint8Array(11);
  for (let i = 0; i < 6; i++) head[i] = MAGIC.charCodeAt(i);
  head[6] = VERSION;
  new DataView(head.buffer).setUint32(7, json.length, true);
  return new Blob([head, json, audio], { type: 'application/octet-stream' });
}
export function decodeLLSong(buf) {
  const u = new Uint8Array(buf);
  if (u.length < 11 || String.fromCharCode(...u.slice(0, 6)) !== MAGIC) throw new Error('not a .llsong file');
  if (u[6] > VERSION) throw new Error('made with a newer version of the site');
  const len = new DataView(buf).getUint32(7, true);
  const meta = JSON.parse(new TextDecoder().decode(u.slice(11, 11 + len)));
  const audio = buf.slice(11 + len);
  if (!audio.byteLength) throw new Error('file has no audio');
  const ch = meta.chart || {};
  const rec = { parts: { lead: cleanNotes(ch.lead, 'lead'), drums: cleanNotes(ch.drums, 'drums'), vocals: cleanNotes(ch.vocals, 'vocals') } };
  rec.notes = rec.parts.lead;
  for (const k of META_KEYS) rec[k] = meta[k] ?? null;
  if (!PERFORMERS.includes(rec.char)) rec.char = null;
  if (!BG_OPTS.some(o => o[1] === rec.bg)) rec.bg = null;
  if (!FX_OPTS.some(o => o[1] === rec.fx)) rec.fx = null;
  rec.lyrics = cleanLyrics(rec.lyrics);
  rec.band = Array.isArray(rec.band) ? rec.band.filter(m => ['kris', 'susie', 'ralsei'].includes(m)) : null;
  if (!rec.band?.length) rec.band = null;
  if (rec.leadSkin !== 'piano') rec.leadSkin = null;
  rec.bpm = +rec.bpm || 120; rec.offset = +rec.offset || 0; rec.speed = +rec.speed || 150;
  rec.name = String(rec.name || 'Imported Song').slice(0, 40); rec.artist = String(rec.artist || '').slice(0, 40);
  return { rec, audio };
}
const cleanNotes = (arr, part = 'lead') => (Array.isArray(arr) ? arr : [])
  .filter(n => Number.isFinite(+n.t) && Number.isInteger(n.type) && n.type >= 0 && n.type < nTypes(part))
  .map(n => {
    const o = { t: +(+n.t).toFixed(4), type: n.type };
    if (PARTS[part].holds && +n.end > +n.t) o.end = +(+n.end).toFixed(4);
    if (n.death) o.death = true;
    return o;
  }).sort((a, b) => a.t - b.t);

// ---------------------------------------------------------------- audio analysis
// peaks for the waveform + a beat-tracking guess at BPM and first-beat offset
export function analyse(buf) {
  const sr = buf.sampleRate, c0 = buf.getChannelData(0), c1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const hop = Math.max(1, Math.floor(sr / PEAK_RATE)), n = Math.floor(c0.length / hop);
  const peaks = new Float32Array(n), env = new Float32Array(n), lvl = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let mx = 0, e = 0;
    for (let j = i * hop, J = j + hop; j < J; j++) {
      const v = c1 ? (c0[j] + c1[j]) * 0.5 : c0[j], a = v < 0 ? -v : v;
      if (a > mx) mx = a; e += v * v;
    }
    peaks[i] = mx; e = Math.sqrt(e / hop); lvl[i] = e;
    env[i] = Math.max(0, e - prev); prev = e; // onset strength
  }
  // comb-filter tempo search over the first ~90s, 80..180 BPM
  const N = Math.min(n, PEAK_RATE * 90);
  const at = x => { const i = x | 0, f = x - i; return i + 1 < N ? env[i] * (1 - f) + env[i + 1] * f : 0; };
  let best = 120, bestS = -1;
  for (let bpm = 80; bpm <= 180; bpm += 0.5) {
    const L = 60 * PEAK_RATE / bpm;
    let s = 0;
    for (let i = 0; i + 4 * L < N; i += 2) s += env[i] * (at(i + L) + 0.5 * at(i + 2 * L) + 0.25 * at(i + 4 * L));
    if (s > bestS) { bestS = s; best = bpm; }
  }
  const bpm = Math.abs(best - Math.round(best)) < 0.26 ? Math.round(best) : best;
  // phase: where do the beats line up best?
  const P = 60 * PEAK_RATE / bpm;
  let bestPh = 0, bestPS = -1;
  for (let ph = 0; ph < P; ph++) {
    let s = 0;
    for (let x = ph; x < n; x += P) s += env[Math.round(x)] || 0;
    if (s > bestPS) { bestPS = s; bestPh = ph; }
  }
  return { peaks, env, lvl, bpm, offset: +(bestPh / PEAK_RATE).toFixed(3) };
}

// ---------------------------------------------------------------- browser helpers
// must be called from inside a user gesture (pointerup / keydown handler)
function pickFile(accept) {
  return new Promise(res => {
    const el = document.createElement('input');
    el.type = 'file'; el.accept = accept; el.style.display = 'none';
    el.onchange = () => { res(el.files?.[0] || null); el.remove(); };
    document.body.appendChild(el);
    el.click();
  });
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const safeName = s => (s || 'song').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40) || 'song';
const fmt = t => { t = Math.max(0, t); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const fmtMs = t => { t = Math.max(0, t); return `${fmt(t)}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')}`; };
const covers = new Map();
function coverImg(rec) {
  if (!rec.cover) return null;
  let c = covers.get(rec.id);
  if (!c || c.src !== rec.cover) { c = new Image(); c.src = rec.cover; covers.set(rec.id, c); }
  return c.complete && c.naturalWidth ? c : null;
}
async function makeCover(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const s = Math.min(im.width, im.height);
    c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 128, 128);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
// rough difficulty from notes-per-second, shown as hearts
export function difficulty(notes, len) {
  if (!notes.length || !len) return 0;
  let peak = 0;
  for (let i = 0, j = 0; i < notes.length; i++) {
    while (notes[i].t - notes[j].t > 2) j++;
    peak = Math.max(peak, (i - j + 1) / 2);
  }
  const avg = notes.length / len;
  return Math.max(1, Math.min(10, Math.round(avg * 1.1 + peak * 0.45)));
}

// a playable song object for the real engine; chart + audio go straight into the caches
export function gameSong(rec, buffer, extraChar) {
  const key = `usr_${rec.id}`, chart = `maker/${rec.id}`;
  A.audio[key] = buffer;
  const P = partsOf(rec), solo = !!rec.char; // dess / noelle front a lead-only show
  // the lineup pick decides which members' parts ship — a playtested part always previews
  const band = new Set(rec.band?.length ? rec.band : ['kris', 'susie', 'ralsei']);
  if (extraChar && ['kris', 'susie', 'ralsei'].includes(extraChar)) band.add(extraChar);
  const mk = arr => (arr || []).map(n => ({ ...n, end: n.end || 0 }));
  A.json[chart] = { parts: { lead: !solo && !band.has('kris') ? [] : mk(P.lead), drums: solo || !band.has('susie') ? [] : mk(P.drums), vocals: solo || !band.has('ralsei') ? [] : mk(P.vocals) } };
  const lyr = cleanLyrics(rec.lyrics), lyrKey = `${chart}_lyrics`;
  if (lyr.length) A.json[lyrKey] = lyr;
  return {
    id: 900, key, name: rec.name || 'Untitled', artist: rec.artist, brg: true, maker: true, makerId: rec.id,
    album: 'maker', t1: key, t2: key, bpm: rec.bpm, len: buffer.duration, speed: rec.speed || 150,
    trackstart: -2, oneAtATime: true, chart, lyrics: lyr.length ? lyrKey : null, ranks: 'auto', pbpm: rec.bpm,
    char: rec.char || null, bg: rec.bg || null, fx: rec.fx || null, band: solo ? null : [...band], leadSkin: rec.leadSkin || null,
  };
}
export async function loadForPlay(music, rec, extraChar) {
  const raw = await store.audio(rec.id);
  const buffer = await music.ctx.decodeAudioData(raw.slice(0));
  return { buffer, song: gameSong(rec, buffer, extraChar) };
}

// ---------------------------------------------------------------- shared drawing bits
function button(ctx, list, r, label, fn, o = {}) {
  const hot = inRect(input.mouse, r) || o.sel;
  const [x1, y1, x2, y2] = r, sl = o.slant ?? 8;
  ribbon(ctx, x1 + 3, y1 + 3, x2 + 3, y2 + 3, sl, '#000000', null, 0.55);
  const on = o.on, fill = hot ? UI.gold : on ? (o.onCol || UI.blue) : 'rgba(26,12,40,0.9)';
  ribbon(ctx, x1, y1, x2, y2, sl, fill, hot ? '#FFFFFF' : (o.edge || UI.blue));
  const tc = hot ? UI.ink : on ? '#FFFFFF' : (o.col || '#FFFFFF');
  const cy = (y1 + y2) / 2;
  if (o.icon) {
    // icon in a fixed slot after the slant, label centred in what's left
    const ix = x1 + sl + 10;
    ICONS[o.icon](ctx, ix, cy, tc);
    if (label) drawText(ctx, 'main', (ix + 10 + x2 - sl / 2) / 2, cy - 8, label, { halign: 'center', color: tc });
  } else drawText(ctx, 'main', (x1 + x2) / 2, cy - 8, label, { halign: 'center', color: tc });
  list.push({ r, fn });
}
// buttons are rebuilt every frame, so a press and its release match by position
const sameBtn = (a, b) => !!a && !!b && a.r.every((v, i) => v === b.r[i]);
// one icon family: ~12px, solid, drawn in the button's text colour
// Pixel Icon Library (HackerNoon, CC BY 4.0) sprites, centred on (x, y) in the text colour
const picon = name => (c, x, y, k) => spr(c, name, 0, x - 8, y - 8, 1, 1, k);
const ICONS = {
  play: picon('spr_icon_play'),
  stop: picon('spr_icon_stop'),
  rec: (c, x, y, k) => spr(c, 'spr_icon_rec', 0, x - 8, y - 8, 1, 1, k === UI.ink ? UI.ink : '#FF3355'),
  test: (c, x, y, k) => spr(c, 'spr_icon_heart', 0, x - 8, y - 8, 1, 1, k === UI.ink ? UI.ink : '#FFFFFF'),
  plus: picon('spr_icon_plus'),
  down: picon('spr_icon_down'),
  up: picon('spr_icon_up'),
  save: picon('spr_icon_save'),
  back: picon('spr_icon_back'),
  trash: picon('spr_icon_trash'),
  help: picon('spr_icon_help'),
};
function submitBanner(ctx, list, r, t) {
  const hot = inRect(input.mouse, r), [x1, y1, x2, y2] = r;
  ribbon(ctx, x1 + 4, y1 + 4, x2 + 4, y2 + 4, 12, '#000000', null, 0.6);
  ribbon(ctx, x1, y1, x2, y2, 12, hot ? '#5865F2' : 'rgba(14,14,40,0.92)', hot ? '#FFFFFF' : '#5865F2');
  spr(ctx, 'spr_icon_discord', 0, x1 + 19, (y1 + y2) / 2 - 8, 1, 1, hot ? '#FFFFFF' : '#C8D0FF');
  drawText(ctx, 'main', x1 + 46, (y1 + y2) / 2 - 8, SUBMIT_LINE, { color: hot ? '#FFFFFF' : '#C8D0FF' });
  spr(ctx, 'spr_heart', 0, x2 - 30, (y1 + y2) / 2 - 8 + Math.sin(t / 9) * 2, 1, 1);
  list.push({ r, fn: () => window.open(DISCORD_URL, '_blank') });
}
function toastDraw(ctx, toast, y = 404) {
  if (!toast || toast.t <= 0) return;
  const a = Math.min(1, toast.t / 20), w = Math.min(600, textWidth('main', toast.msg) + 40);
  ctx.save(); ctx.globalAlpha = a;
  ribbon(ctx, 320 - w / 2, y, 320 + w / 2, y + 28, 10, toast.bad ? '#5A0A1E' : 'rgba(14,8,26,0.97)', toast.bad ? '#FF3355' : UI.gold);
  drawText(ctx, 'main', 320, y + 6, toast.msg, { halign: 'center', color: toast.bad ? '#FFB0C0' : '#FFFFFF' });
  ctx.restore();
}

// ================================================================ HUB
export class MakerHub {
  constructor(music) {
    this.m = music; this.t = 0; this.songs = null; this.sel = 0; this.scroll = 0; this.result = null;
    this.btns = []; this.toast = null; this.confirmDel = null; this.busy = null; this.down = null;
    this.reload();
  }
  async reload() {
    try { this.songs = (await store.list()).sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
    catch (e) { this.songs = []; this.say('SAVING IS BLOCKED IN THIS BROWSER (PRIVATE MODE?)', true); }
    this.sel = Math.min(this.sel, Math.max(0, this.songs.length - 1));
  }
  say(msg, bad = false) { this.toast = { msg, t: 150, bad }; }

  async newSong() {
    const f = await pickFile('audio/*,.mp3,.ogg,.wav,.m4a,.flac');
    if (!f) return;
    this.busy = 'LISTENING TO YOUR SONG...';
    try {
      const raw = await f.arrayBuffer();
      const buffer = await this.m.ctx.decodeAudioData(raw.slice(0));
      const an = analyse(buffer);
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const rec = {
        id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), artist: '', bpm: an.bpm, offset: an.offset, speed: 150,
        cover: null, notes: [], audioName: f.name, audioType: f.type || 'audio/mpeg', len: buffer.duration,
        char: null, charter: '', bg: null, fx: null, band: null, leadSkin: null, lyrics: [],
        created: Date.now(), updated: Date.now(),
      };
      await store.putAudio(id, raw);
      await store.put(rec);
      this.m.sfx('snd_coin.wav');
      this.result = { edit: rec, buffer, peaks: an.peaks, hello: `BPM DETECTED: ${an.bpm}  -  CHANGE IT ANYTIME IN THE SONG TAB` };
    } catch (e) { this.say("COULDN'T READ THAT AUDIO FILE - TRY MP3, OGG OR WAV", true); }
    this.busy = null;
  }
  async importSong() {
    const f = await pickFile('.llsong');
    if (!f) return;
    this.busy = 'UNPACKING...';
    try {
      const { rec, audio } = decodeLLSong(await f.arrayBuffer());
      const buffer = await this.m.ctx.decodeAudioData(audio.slice(0));
      rec.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      Object.assign(rec, { len: buffer.duration, created: Date.now(), updated: Date.now() });
      await store.putAudio(rec.id, audio);
      await store.put(rec);
      this.m.sfx('snd_coin.wav');
      await this.reload();
      this.sel = Math.max(0, this.songs.findIndex(s => s.id === rec.id));
      this.say(`IMPORTED "${rec.name.toUpperCase()}"!`);
    } catch (e) { this.say(`IMPORT FAILED: ${String(e.message || e).toUpperCase()}`, true); }
    this.busy = null;
  }
  async exportSong(rec) {
    this.busy = 'PACKING...';
    try {
      const audio = await store.audio(rec.id);
      download(encodeLLSong(rec, audio), `${safeName(rec.name)}.llsong`);
      this.m.sfx('snd_coin.wav');
      this.say('EXPORTED! POST THE .LLSONG IN #song-submitting TO GET IT ADDED');
    } catch (e) { this.say('EXPORT FAILED', true); }
    this.busy = null;
  }
  async deleteSong(rec) {
    if (this.confirmDel?.id !== rec.id) { this.confirmDel = { id: rec.id, t: 120 }; this.m.sfx('snd_menumove.wav'); return; }
    this.confirmDel = null;
    await store.del(rec.id);
    this.m.sfx('snd_hurt1.wav', 0.6);
    this.say(`DELETED "${rec.name.toUpperCase()}"`);
    await this.reload();
  }
  open(rec) { this.m.sfx('snd_select.wav'); this.result = { edit: rec }; }
  // solo acts / single-part songs start straight away; otherwise pick who plays
  play(rec) {
    this.m.sfx('snd_select.wav');
    const P = partsOf(rec), avail = Object.keys(PARTS).filter(k => P[k]?.length && (!rec.band || rec.band.includes(PARTS[k].char)));
    if (!avail.length) { this.say('THIS SONG HAS NO NOTES YET - OPEN IT IN THE EDITOR', true); return; }
    if (rec.char || avail.length === 1) { this.result = { play: rec, char: rec.char || PARTS[avail[0]].char }; return; }
    this.pick = { rec, avail };
  }
  drawPick(ctx, B) {
    const { rec, avail } = this.pick;
    B.length = 0; // modal: nothing underneath is clickable
    rect(ctx, 0, 0, 639, 479, '#000000', 0.7);
    panel(ctx, 120, 150, 520, 330, "WHO'S PLAYING?");
    Object.keys(PARTS).forEach((k, i) => {
      const ok = avail.includes(k), x = 140 + i * 124, r = [x, 186, x + 112, 290], hot = ok && inRect(input.mouse, r);
      rect(ctx, r[0], r[1], r[2], r[3], hot ? 'rgba(80,30,90,0.95)' : 'rgba(10,6,20,0.9)');
      rectOutline(ctx, r[0], r[1], r[2], r[3], hot ? '#FFFF00' : ok ? UI.blue : '#2A1E3A');
      const sp = STAGE[k === 'lead' && rec.leadSkin === 'piano' ? 'kris_piano' : PARTS[k].char][0], m = A.meta[sp] || { w: 40, h: 40 }, sc = Math.min(2, 64 / m.h, 96 / m.w);
      ctx.save(); ctx.globalAlpha = ok ? 1 : 0.25;
      spr(ctx, sp, 0, x + 56 - (m.w * sc) / 2, 196, sc, sc);
      ctx.restore();
      drawText(ctx, 'main', x + 56, 268, ok ? PARTS[k].char.toUpperCase() : 'NO CHART', { halign: 'center', color: ok ? '#FFFFFF' : '#4A3A60' });
      if (ok) B.push({ r, fn: () => { this.pick = null; this.m.sfx('snd_select.wav'); this.result = { play: rec, char: PARTS[k].char }; } });
    });
    button(ctx, B, [270, 298, 370, 322], 'CANCEL', () => { this.pick = null; this.m.sfx('snd_menumove.wav'); });
  }

  // ---- input
  pointer(kind, p) {
    if (this.busy) return;
    if (kind === 'down') { this.down = this.btns.find(b => inRect(p, b.r)) || null; return; }
    if (kind === 'up') { const b = this.btns.find(b => inRect(p, b.r)); if (b && sameBtn(b, this.down)) b.fn(); this.down = null; }
  }
  wheel(dy) { if (this.songs) this.sel = Math.max(0, Math.min(this.songs.length - 1, this.sel + Math.sign(dy))); }
  key(e) {
    if (this.busy || e.repeat) return;
    const s = this.songs?.[this.sel], c = e.code;
    if (this.pick) { if (c === 'Escape' || c === 'KeyX') { this.pick = null; this.m.sfx('snd_menumove.wav'); } return; }
    if (c === 'ArrowUp') { this.sel = Math.max(0, this.sel - 1); this.m.sfx('snd_menumove.wav'); }
    else if (c === 'ArrowDown') { this.sel = Math.min((this.songs?.length || 1) - 1, this.sel + 1); this.m.sfx('snd_menumove.wav'); }
    else if (c === 'KeyN') this.newSong();
    else if (c === 'KeyI') this.importSong();
    else if ((c === 'KeyZ' || c === 'Enter') && s) this.open(s);
    else if (c === 'KeyP' && s) this.play(s);
    else if (c === 'KeyE' && s) this.exportSong(s);
    else if (c === 'Delete' && s) this.deleteSong(s);
    else if (c === 'KeyX' || c === 'Escape' || c === 'ShiftLeft') { this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }
  }
  step() {
    this.t++;
    if (this.toast) this.toast.t--;
    if (this.confirmDel && --this.confirmDel.t <= 0) this.confirmDel = null;
    const vis = 4;
    if (this.sel < this.scroll) this.scroll = this.sel;
    if (this.sel >= this.scroll + vis) this.scroll = this.sel - vis + 1;
  }

  draw(ctx) {
    const t = this.t, B = this.btns = [];
    menuBg(ctx, t);
    // header
    drawText(ctx, 'mainbig', 36, 18, 'SONG MAKER', { outline: '#000000', color: '#FFFFFF' });
    drawText(ctx, 'main', 38, 52, 'upload a song. chart it. play it. share it.', { color: '#C090D8' });
    // back pill
    button(ctx, B, [520, 16, 620, 46], 'BACK', () => { this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }, { icon: 'back' });

    // big actions
    button(ctx, B, [36, 80, 236, 116], 'NEW SONG', () => this.newSong(), { slant: 12, icon: 'plus' });
    button(ctx, B, [250, 80, 450, 116], 'IMPORT .LLSONG', () => this.importSong(), { slant: 12, icon: 'down' });

    // song list
    panel(ctx, 24, 130, 466, 400, 'MY SONGS', {});
    if (!this.songs) drawText(ctx, 'main', 245, 250, 'LOADING...', { halign: 'center', color: '#BBBBBB' });
    else if (!this.songs.length) {
      spr(ctx, 'spr_kris_guitar_ready', 0, 200, 190, 2, 2);
      drawText(ctx, 'main', 245, 290, 'NO SONGS YET!', { halign: 'center', color: '#FFFF00' });
      drawText(ctx, 'main', 245, 312, 'hit NEW SONG and pick an audio file', { halign: 'center', color: '#BBBBBB' });
      drawText(ctx, 'main', 245, 332, 'or IMPORT someone\'s .llsong', { halign: 'center', color: '#BBBBBB' });
    } else {
      const vis = 4;
      for (let k = 0; k < vis; k++) {
        const i = this.scroll + k, s = this.songs[i];
        if (!s) break;
        const y = 162 + k * 58, on = i === this.sel, r = [32, y, 458, y + 52];
        if (inRect(input.mouse, r) && !inRect(input.mouse, [258, y, 458, y + 52])) this.sel = i;
        rect(ctx, r[0], r[1], r[2], r[3], on ? 'rgba(80,30,90,0.9)' : 'rgba(10,6,20,0.85)');
        rectOutline(ctx, r[0], r[1], r[2], r[3], on ? '#FFFF00' : '#40305A');
        // cover / tv sign
        rect(ctx, 38, y + 4, 82, y + 48, '#000000');
        const im = coverImg(s);
        if (im) ctx.drawImage(im, 40, y + 6, 40, 40);
        else spr(ctx, 'spr_dw_castle_tv_sign_guitar', 0, 47, y + 18, 1, 1);
        let nm = (s.name || 'UNTITLED').toUpperCase();
        while (textWidth('main', nm) > 116 && nm.length > 3) nm = nm.slice(0, -2) + '…';
        drawText(ctx, 'main', 90, y + 6, nm.replace('……', '…'), { color: on ? '#FFFF00' : '#FFFFFF' });
        const P = partsOf(s), inBand = k => P[k]?.length && (!s.band || s.band.includes(PARTS[k].char));
        const hearts = Math.max(0, ...Object.keys(PARTS).filter(inBand).map(k => difficulty(P[k], s.len || 0)));
        drawText(ctx, 'main', 90, y + 28, `${totalNotes(s)} NOTES  ${fmt(s.len || 0)}`, { color: '#9A8FB0' });
        // who's in it (heads, top right of the text) + difficulty hearts under them
        const who = s.char ? [s.char] : Object.keys(PARTS).filter(inBand).map(k => PARTS[k].char);
        who.forEach((c, j) => spr(ctx, HEADS[c], 0, 210 + j * 16, y + 8, 0.5, 0.5));
        for (let h = 0; h < Math.min(5, Math.ceil(hearts / 2)); h++) spr(ctx, 'spr_heartsmall', 0, 210 + h * 9, y + 32, 1, 1, h * 2 + 1 < hearts ? '#FF3355' : '#FF99AA');
        // per-song actions
        const by = y + 15, bh = 22;
        button(ctx, B, [262, by, 305, by + bh], 'EDIT', () => this.open(s), { slant: 6 });
        button(ctx, B, [312, by, 355, by + bh], 'PLAY', () => this.play(s), { slant: 6 });
        button(ctx, B, [362, by, 405, by + bh], 'FILE', () => this.exportSong(s), { slant: 6 });
        const sure = this.confirmDel?.id === s.id;
        button(ctx, B, [412, by, 455, by + bh], sure ? '??' : 'DEL', () => this.deleteSong(s), { slant: 6, col: '#FF8090', on: sure, onCol: '#8A1030' });
      }
      if (this.songs.length > vis) {
        const h = 230, th = Math.max(20, h * vis / this.songs.length), ty = 162 + (h - th) * (this.scroll / (this.songs.length - vis));
        rect(ctx, 461, 162, 463, 162 + h, '#2A1E3A'); rect(ctx, 460, ty, 464, ty + th, UI.blue);
      }
    }

    // the host cheers you on
    spr(ctx, 'spr_tenna_dance_cane', Math.floor(t * 0.35) % 59, 556, 340, 1, 1);

    submitBanner(ctx, B, [24, 438, 616, 470], t);
    if (this.pick) this.drawPick(ctx, B);
    toastDraw(ctx, this.toast);
    if (this.busy) {
      rect(ctx, 0, 0, 639, 479, '#000000', 0.7);
      spr(ctx, 'spr_dw_castle_tv_speaker', Math.floor(t / 8) % 2, 296, 190, 2, 2);
      drawText(ctx, 'mainbig', 320, 290, this.busy, { halign: 'center', color: '#FFFF00' });
    }
  }
}

// ================================================================ EDITOR
const GRID = { top: 78, bot: 438, x1: 248, x2: 392 };
const JY = 386; // the judge line (pads), future scrolls in from above like in game
const lanesFor = n => {
  const w = (136 - (n - 1) * 4) / n;
  return [...Array(n)].map((_, i) => [Math.round(252 + i * (w + 4)), Math.round(252 + i * (w + 4) + w)]);
};

export class Editor {
  constructor(music, rec, buffer, peaks) {
    this.m = music; this.rec = rec; this.buf = buffer; this.peaks = peaks || analyse(buffer).peaks;
    const P = partsOf(rec);
    this.parts = Object.fromEntries(Object.keys(PARTS).map(k => [k, cleanNotes(P[k], k)]));
    this.part = 'lead'; this.len = buffer.duration;
    this.cur = 0; this.pps = 260; this.snapI = 3; this.rateI = 3; this.tab = 'tools'; this.mode = 'place';
    this.metro = false; this.hits = true; this.noteType = 'normal'; this.recSnap = true;
    this.pb = null; this.recording = false; this.held = [null, null, null]; this.flash = [0, 0, 0];
    this.sel = new Set(); this.clip = null; this.undo = []; this.redo = []; this.drag = null;
    this.btns = []; this.down = null; this.toast = null; this.edit = null; this.help = false; this.dirty = false; this.saveT = 0;
    this.result = null; this.t = 0; this.wacc = 0; this.taps = []; this.confirmClear = 0; this.pose = 0; this.poseT = 0;
    this.countIn = null; this.lyrScroll = 0;
    this.lastHit = 0; this.lastBeat = null;
    this.gain = music.ctx.createGain(); this.gain.connect(music.master);
  }
  say(msg, bad = false) { this.toast = { msg, t: 150, bad }; }
  get notes() { return this.parts[this.part]; }
  set notes(v) { this.parts[this.part] = v; }
  get spec() { return PARTS[this.part]; }
  get lanes() { return lanesFor(this.spec.lanes); }
  get who() { return this.part === 'lead' && this.rec.char ? this.rec.char : this.spec.char; }
  get cols() { return this.part === 'lead' && this.rec.char ? SOLO_COL[this.rec.char] : this.spec.col; }
  get stepLen() { const s = SNAPS[this.snapI]; return s ? (60 / this.rec.bpm) * 4 / s : 0; }
  get rate() { return RATES[this.rateI]; }
  snapT(t) { const st = this.stepLen, o = this.rec.offset || 0; return st ? Math.round((t - o) / st) * st + o : t; }
  yOf(t) { return JY - (t - this.cur) * this.pps; }
  tOf(y) { return this.cur + (JY - y) / this.pps; }
  setPart(k) {
    if (k === this.part) return;
    if (k !== 'lead' && this.rec.char) { this.say(`${this.rec.char.toUpperCase()} PLAYS SOLO - ONLY THE GUITAR CHART IS USED`, true); return; }
    this.endHolds(); this.part = k; this.sel.clear();
    if (!NOTE_OPTS[k].includes(this.noteType)) this.noteType = 'normal';
    this.m.sfx('snd_menumove.wav');
  }

  // ---- history (covers every part so undo works across tab switches)
  snapshot() { this.undo.push(JSON.stringify(this.parts)); if (this.undo.length > 200) this.undo.shift(); this.redo = []; this.dirty = true; }
  doUndo() { if (!this.undo.length) return; this.redo.push(JSON.stringify(this.parts)); this.parts = JSON.parse(this.undo.pop()); this.sel.clear(); this.dirty = true; this.say('UNDO'); }
  doRedo() { if (!this.redo.length) return; this.undo.push(JSON.stringify(this.parts)); this.parts = JSON.parse(this.redo.pop()); this.sel.clear(); this.dirty = true; this.say('REDO'); }
  sort() { this.notes.sort((a, b) => a.t - b.t || a.type - b.type); }

  // ---- playback (own source so scrubbing / rate changes are instant)
  pos() { return this.pb ? this.pb.pos0 + (this.m.heardTime() - this.pb.ctx0) * this.pb.rate : this.cur; }
  play() {
    this.stop(true);
    if (this.cur >= this.len - 0.05) this.cur = 0;
    const c = this.m.ctx; c.resume();
    const src = c.createBufferSource();
    src.buffer = this.buf; src.playbackRate.value = this.rate; src.connect(this.gain);
    const when = c.currentTime + 0.04;
    src.start(when, Math.max(0, this.cur));
    this.pb = { src, ctx0: when, pos0: this.cur, rate: this.rate };
    this.lastHit = this.cur; this.lastBeat = null;
  }
  stop(quiet) {
    this.countIn = null; // any manual transport move kills a pending count-in
    if (!this.pb) return;
    try { this.pb.src.stop(); } catch (e) { /* not started */ }
    this.cur = Math.max(0, Math.min(this.len, this.pos()));
    this.pb = null;
    if (this.recording && !quiet) { this.recording = false; this.endHolds(); this.say('RECORDING STOPPED'); }
  }
  toggle() { this.recording ? this.stop() : this.pb ? this.stop() : this.play(); }
  record() {
    if (this.recording) { this.stop(); return; }
    if (this.countIn) { this.countIn = null; this.say('COUNT-IN CANCELLED'); return; }
    this.snapshot(); // one undo step covers the whole take
    this.countIn = { left: 3, next: 0 };
  }
  seek(t) { const was = !!this.pb; this.stop(true); this.cur = Math.max(0, Math.min(this.len, t)); if (was) this.play(); }

  // ---- note ops
  noteAt(lane, y) {
    const st = this.snapT(this.tOf(y));
    let bar = null;
    for (const n of this.notes) {
      const hy = this.yOf(n.t);
      const hit = Math.abs(hy - y) <= 8 || Math.abs(n.t - st) < 0.002 || (n.end && y <= hy && y >= this.yOf(n.end));
      if (!hit) continue;
      if (n.type === lane) return n;
      // a drum crash bar spans both lanes — it counts anywhere, but lane notes win
      if (this.part === 'drums' && n.type === 2) bar = n;
    }
    return bar;
  }
  spanOf(n) { return this.part === 'drums' && n.type === 2 ? [GRID.x1 + 4, GRID.x2 - 4] : this.lanes[n.type]; }
  addNote(t, lane, end) {
    t = Math.max(0, +t.toFixed(4)); // the audio source starts ~40ms late — early takes can land below 0
    if (this.part === 'drums' && this.noteType === 'crash') lane = 2;
    const clash = this.notes.find(n => n.type === lane && Math.abs(n.t - t) < 0.012);
    if (clash) return clash;
    const n = { t, type: lane };
    if (this.spec.holds && end && end > t + 0.05) n.end = +end.toFixed(4);
    if (this.noteType === 'death') n.death = true;
    this.notes.push(n); this.sort(); this.dirty = true;
    return n;
  }
  hitPose(lane) { this.flash[lane] = 8; this.pose = Math.min(lane + 1, (STAGE[this.who] || []).length - 1); this.poseT = 10; }
  // the BOTH button / C key: a crash bar across both drum pads — never a lane
  crashTap() {
    this.hitPose(2); this.m.sfx('snd_guitarpickup2.wav', 0.5);
    if (this.countIn) return;
    if (this.recording && this.pb) { this.addNote(this.recSnap ? this.snapT(this.pos()) : this.pos(), 2); return; }
    if (!this.pb) { this.snapshot(); this.addNote(this.snapT(this.cur), 2); }
  }
  laneDown(lane) {
    if (this.part === 'drums' && lane === 2) { this.crashTap(); return; }
    if (lane >= this.spec.lanes) return;
    this.hitPose(lane);
    if (this.countIn) return; // warm-up taps during the count-in don't chart
    if (this.recording && this.pb) { this.held[lane] = this.pos(); return; }
    if (!this.pb) { this.snapshot(); this.addNote(this.snapT(this.cur), lane); this.m.sfx('snd_guitarpickup1.wav', 0.5); }
  }
  laneUp(lane) {
    const t0 = this.held[lane];
    if (t0 == null) return;
    this.held[lane] = null;
    const t1 = this.pos(), q = v => (this.recSnap ? this.snapT(v) : v);
    const st = q(t0), en = this.spec.holds && t1 - t0 >= Math.max(0.2, this.stepLen * 1.5) ? q(t1) : 0;
    this.addNote(st, lane, en > st ? en : 0);
  }
  endHolds() { for (let l = 0; l < 3; l++) this.laneUp(l); }
  delSel() { if (!this.sel.size) return; this.snapshot(); this.notes = this.notes.filter(n => !this.sel.has(n)); this.say(`DELETED ${this.sel.size} NOTE${this.sel.size > 1 ? 'S' : ''}`); this.sel.clear(); }
  copy(cut) {
    if (!this.sel.size) { this.say('SELECT SOME NOTES FIRST (SELECT MODE, THEN DRAG A BOX)'); return; }
    const s = [...this.sel].sort((a, b) => a.t - b.t), t0 = s[0].t;
    this.clip = { part: this.part, notes: s.map(n => ({ ...n, t: n.t - t0, end: n.end ? n.end - t0 : 0 })) };
    this.say(`${cut ? 'CUT' : 'COPIED'} ${s.length} NOTE${s.length > 1 ? 'S' : ''} - PASTE GOES TO THE PLAYHEAD`);
    if (cut) this.delSel();
  }
  paste() {
    if (!this.clip) { this.say('NOTHING COPIED YET'); return; }
    this.snapshot(); this.sel.clear();
    const base = this.snapT(this.cur);
    for (const c of this.clip.notes) {
      if (c.type >= nTypes(this.part)) continue;
      const n = { t: +(base + c.t).toFixed(4), type: c.type };
      if (c.end && this.spec.holds) n.end = +(base + c.end).toFixed(4);
      if (c.death && this.part === 'lead') n.death = true;
      if (!this.notes.some(o => o.type === n.type && Math.abs(o.t - n.t) < 0.012)) { this.notes.push(n); this.sel.add(n); }
    }
    this.sort(); this.say(`PASTED ${this.sel.size}`);
  }
  mirror() {
    if (!this.sel.size) { this.say('SELECT SOME NOTES FIRST'); return; }
    this.snapshot();
    const L = this.spec.lanes;
    for (const n of this.sel) if (!(this.part === 'drums' && n.type === 2)) n.type = L - 1 - n.type;
    this.sort(); this.say('MIRRORED');
  }
  selectAll() { this.sel = new Set(this.notes); this.say(`SELECTED ALL ${this.notes.length}`); }
  nudge(d) {
    if (!this.sel.size) return;
    const st = this.stepLen || 0.01; this.snapshot();
    for (const n of this.sel) { n.t = +(n.t + d * st).toFixed(4); if (n.end) n.end = +(n.end + d * st).toFixed(4); }
    this.sort();
  }

  // ---- saving
  async save(quiet) {
    this.rec.parts = Object.fromEntries(Object.entries(this.parts).map(([k, v]) => [k, v.map(n => ({ ...n }))]));
    this.rec.notes = this.rec.parts.lead; // older builds read .notes
    this.rec.updated = Date.now(); this.rec.len = this.len;
    try { await store.put(this.rec); this.dirty = false; if (!quiet) { this.say('SAVED!'); this.m.sfx('snd_coin.wav', 0.6); } }
    catch (e) { this.say('SAVE FAILED - BROWSER STORAGE FULL OR BLOCKED', true); }
  }
  async exportFile() {
    await this.save(true);
    try {
      const audio = await store.audio(this.rec.id);
      download(encodeLLSong(this.rec, audio), `${safeName(this.rec.name)}.llsong`);
      this.say('EXPORTED! POST IT IN #song-submitting ON THE DISCORD');
    } catch (e) { this.say('EXPORT FAILED', true); }
  }
  async setCover() {
    const f = await pickFile('image/*');
    if (!f) return;
    try { this.rec.cover = await makeCover(f); this.dirty = true; this.say('COVER SET!'); }
    catch (e) { this.say("COULDN'T READ THAT IMAGE", true); }
  }
  async swapAudio() {
    const f = await pickFile('audio/*,.mp3,.ogg,.wav,.m4a,.flac');
    if (!f) return;
    try {
      const raw = await f.arrayBuffer();
      const buffer = await this.m.ctx.decodeAudioData(raw.slice(0));
      this.stop(true);
      await store.putAudio(this.rec.id, raw);
      Object.assign(this.rec, { audioName: f.name, audioType: f.type || 'audio/mpeg', len: buffer.duration });
      this.buf = buffer; this.len = buffer.duration; this.peaks = analyse(buffer).peaks; this.dirty = true;
      this.say('AUDIO REPLACED - YOUR NOTES WERE KEPT');
    } catch (e) { this.say("COULDN'T READ THAT AUDIO FILE", true); }
  }
  autoBpm() {
    const an = analyse(this.buf);
    this.rec.bpm = an.bpm; this.rec.offset = an.offset; this.dirty = true;
    this.say(`DETECTED ${an.bpm} BPM, FIRST BEAT AT ${Math.round(an.offset * 1000)}MS`);
  }
  tapBpm() {
    const now = performance.now();
    this.taps = this.taps.filter(x => now - x < 2500); this.taps.push(now);
    if (this.taps.length >= 4) {
      const iv = (this.taps[this.taps.length - 1] - this.taps[0]) / (this.taps.length - 1);
      this.rec.bpm = Math.round(60000 / iv * 2) / 2; this.dirty = true;
      this.say(`TAPPED ${this.rec.bpm} BPM`);
    } else this.say(`KEEP TAPPING TO THE BEAT... (${this.taps.length})`);
  }
  setNum(key, v, lo, hi) { this.rec[key] = Math.max(lo, Math.min(hi, +v.toFixed(3))); this.dirty = true; }
  cyclePerformer() {
    const i = PERFORMERS.indexOf(this.rec.char ?? null);
    this.rec.char = PERFORMERS[(i + 1) % PERFORMERS.length]; this.dirty = true;
    if (this.rec.char) { this.setPartForce('lead'); this.say(`${this.rec.char.toUpperCase()} FRONTS THIS SONG SOLO (GUITAR CHART ONLY)`); }
    else this.say('THE USUAL BAND IS BACK - CHART ANY PART');
  }
  setPartForce(k) { this.endHolds(); this.part = k; this.sel.clear(); }
  toggleBand(m) {
    const B = this.rec.band ||= ['kris', 'susie', 'ralsei'];
    if (B.includes(m)) {
      if (B.length <= 1) { this.say('THE SHOW NEEDS AT LEAST ONE PERFORMER', true); return; }
      B.splice(B.indexOf(m), 1);
      this.say(`${m.toUpperCase()} STEPS OFF - THEIR CHART STAYS SAVED BUT WON'T PLAY`);
    } else { B.push(m); this.say(`${m.toUpperCase()} IS BACK IN THE LINEUP`); }
    this.dirty = true;
  }

  // ---- text fields (canvas typing on desktop, prompt() on touch)
  beginEdit(key, label, touch) {
    const cur = key === 'offsetMs' ? String(Math.round((this.rec.offset || 0) * 1000)) : String(this.rec[key] ?? '');
    if (touch) {
      const v = window.prompt(label, cur);
      if (v != null) this.commitField(key, v);
      return;
    }
    this.edit = { key, buf: cur, label };
    window.__typing = true;
  }
  commitField(key, v) {
    if (key === 'bpm') { const n = parseFloat(v); if (n > 20 && n < 400) this.rec.bpm = n; }
    else if (key === 'offsetMs') { const n = parseFloat(v); if (Number.isFinite(n)) this.rec.offset = n / 1000; }
    else this.rec[key] = String(v).slice(0, 40);
    this.dirty = true;
  }
  beginLyric(i, touch) {
    const L = this.rec.lyrics ||= [];
    if (!L[i]) return;
    if (touch) {
      const v = window.prompt('LYRIC LINE', L[i].lyric);
      if (v != null && v.trim()) { L[i].lyric = v.trim().slice(0, 80); this.dirty = true; }
      return;
    }
    this.edit = { lyr: i, buf: L[i].lyric, label: `LYRIC @ ${fmtMs(L[i].t)}`, hint: "'-' splits syllables (SING-ING) - '#' starts a second line" };
    window.__typing = true;
  }
  endEdit(ok) {
    if (ok && this.edit) {
      if (this.edit.lyr != null) {
        const L = this.rec.lyrics || [];
        if (L[this.edit.lyr] && this.edit.buf.trim()) { L[this.edit.lyr].lyric = this.edit.buf.trim().slice(0, 80); this.dirty = true; }
      } else this.commitField(this.edit.key, this.edit.buf);
    }
    this.edit = null; window.__typing = false;
  }

  // ---- input (keyboard stays as shortcuts; everything is reachable by mouse/touch)
  key(e, down) {
    const c = e.code, ctrl = e.ctrlKey || e.metaKey;
    if (this.edit) {
      if (!down) return;
      e.preventDefault();
      if (c === 'Enter') this.endEdit(true);
      else if (c === 'Escape') this.endEdit(false);
      else if (c === 'Backspace') this.edit.buf = this.edit.buf.slice(0, -1);
      else if (e.key.length === 1 && this.edit.buf.length < 40) this.edit.buf += e.key;
      return;
    }
    if (this.help) { this.help = false; return; }
    const lane = input.binds.laneL.includes(c) ? 0 : input.binds.laneR.includes(c) ? 1 : c === 'KeyC' ? 2 : -1;
    if (lane >= 0 && !ctrl) { e.preventDefault(); if (down && !e.repeat) this.laneDown(lane); else if (!down) this.laneUp(lane); return; }
    if (!down) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(c) || ctrl) e.preventDefault();
    const sh = e.shiftKey;
    if (c === 'Space') this.toggle();
    else if (c === 'KeyR' && !e.repeat) this.record();
    else if (c === 'Escape') this.leave();
    else if (ctrl && c === 'KeyZ') sh ? this.doRedo() : this.doUndo();
    else if (ctrl && c === 'KeyY') this.doRedo();
    else if (ctrl && c === 'KeyC') this.copy(false);
    else if (ctrl && c === 'KeyX') this.copy(true);
    else if (ctrl && c === 'KeyV') this.paste();
    else if (ctrl && c === 'KeyA') this.selectAll();
    else if (ctrl && c === 'KeyS') this.save();
    else if (c === 'Delete' || c === 'Backspace') this.delSel();
    else if (c === 'ArrowUp') { if (this.sel.size && e.altKey) this.nudge(1); else this.seek(this.snapT(this.cur) + (this.stepLen || 0.05) * (sh ? 4 : 1)); }
    else if (c === 'ArrowDown') { if (this.sel.size && e.altKey) this.nudge(-1); else this.seek(this.snapT(this.cur) - (this.stepLen || 0.05) * (sh ? 4 : 1)); }
    else if (c === 'KeyQ') this.snapI = Math.max(0, this.snapI - 1);
    else if (c === 'KeyE') this.snapI = Math.min(SNAPS.length - 1, this.snapI + 1);
    else if (c === 'Home') this.seek(0);
    else if (c === 'End') this.seek(this.len);
    else if (c === 'KeyT') this.tapBpm();
    else if (c === 'Digit1') this.setPart('lead');
    else if (c === 'Digit2') this.setPart('drums');
    else if (c === 'Digit3') this.setPart('vocals');
    else if (c === 'Enter') this.test();
  }
  wheel(dy, ctrl, shift) {
    if (ctrl) { this.pps = Math.max(60, Math.min(1000, this.pps * (dy > 0 ? 1 / 1.15 : 1.15))); return; }
    // scroll the lyric list when the cursor is over the left panel
    if (this.tab === 'lyrics' && input.mouse.x >= 8 && input.mouse.x <= 220 && input.mouse.y >= 48 && input.mouse.y <= 436) {
      const over = (this.rec.lyrics || []).length * 26 - 274;
      this.lyrScroll = Math.max(0, Math.min(Math.max(0, over), this.lyrScroll + Math.sign(dy) * 26));
      return;
    }
    this.wacc += dy;
    while (Math.abs(this.wacc) >= 50) {
      const d = Math.sign(this.wacc); this.wacc -= d * 50;
      this.seek(this.snapT(this.cur) + d * (this.stepLen || 0.05) * (shift ? 4 : 1));
    }
  }
  laneOf(x) { return this.lanes.findIndex(([a, b]) => x >= a - 2 && x <= b + 2); }
  pointer(kind, p, e) {
    const touch = e?.pointerType === 'touch';
    if (this.help) {
      if (kind === 'down') this.down = this.btns.find(b => inRect(p, b.r)) || null;
      else if (kind === 'up') {
        const b = this.btns.find(b => inRect(p, b.r));
        if (b && sameBtn(b, this.down)) b.fn(touch); else this.help = false;
        this.down = null;
      }
      return;
    }
    if (kind === 'down') {
      if (this.edit) this.endEdit(true);
      this.down = this.btns.find(b => inRect(p, b.r)) || null;
      if (this.down) return;
      // timeline scrub
      if (p.y >= 446 && p.y <= 472 && p.x >= 16 && p.x <= 624) { this.drag = { kind: 'scrub' }; this.seek((p.x - 16) / 608 * this.len); return; }
      const inGrid = p.x >= GRID.x1 && p.x <= GRID.x2 && p.y >= GRID.top && p.y <= GRID.bot;
      if (!inGrid) { this.sel.clear(); return; }
      const lane = this.laneOf(p.x);
      if (this.recording || this.countIn) { if (lane >= 0) { this.laneDown(lane); if (this.recording) this.drag = { kind: 'tap', lane }; } return; } // tap-to-record
      const boxSel = this.mode === 'select' || e?.shiftKey;
      const hit = lane >= 0 ? this.noteAt(lane, p.y) : null;
      if (hit && this.sel.has(hit)) { this.snapshot(); this.drag = { kind: 'move', y0: p.y, lane0: lane, orig: [...this.sel].map(n => [n, n.t, n.end, n.type]) }; return; }
      if (boxSel) {
        if (hit && !e?.shiftKey) { this.sel.has(hit) ? this.sel.delete(hit) : this.sel.add(hit); return; }
        if (!e?.shiftKey) this.sel.clear();
        this.drag = { kind: 'box', x0: p.x, y0: p.y, x: p.x, y: p.y }; return;
      }
      if (lane < 0) return;
      if (hit) {
        if (e?.ctrlKey || e?.metaKey) { this.sel.has(hit) ? this.sel.delete(hit) : this.sel.add(hit); return; }
        this.snapshot(); this.notes = this.notes.filter(n => n !== hit); this.sel.delete(hit); this.m.sfx('snd_menumove.wav', 0.4); return;
      }
      if (e?.button === 2) return;
      this.snapshot(); this.sel.clear();
      const t = this.snapT(this.tOf(p.y));
      if (t < 0 || t > this.len) return;
      const n = this.addNote(t, lane);
      this.hitPose(n.type);
      if (this.spec.holds) this.drag = { kind: 'hold', note: n };
      this.m.sfx('snd_guitarpickup1.wav', 0.4);
      return;
    }
    if (kind === 'move') {
      const d = this.drag;
      if (!d) return;
      if (d.kind === 'scrub') this.seek((Math.max(16, Math.min(624, p.x)) - 16) / 608 * this.len);
      else if (d.kind === 'hold') {
        const end = this.snapT(this.tOf(p.y)), min = Math.max(0.08, this.stepLen * 0.99);
        if (end - d.note.t >= min) d.note.end = +Math.min(this.len, end).toFixed(4); else delete d.note.end;
      } else if (d.kind === 'box') { d.x = p.x; d.y = p.y; }
      else if (d.kind === 'move') {
        const st = this.stepLen;
        const dt = st ? Math.round(((d.y0 - p.y) / this.pps) / st) * st : (d.y0 - p.y) / this.pps;
        const lo = this.laneOf(p.x), dl = lo >= 0 && d.lane0 >= 0 ? lo - d.lane0 : 0;
        for (const [n, t, en, ty] of d.orig) { n.t = +(t + dt).toFixed(4); if (en) n.end = +(en + dt).toFixed(4); n.type = this.part === 'drums' && ty === 2 ? 2 : Math.max(0, Math.min(this.spec.lanes - 1, ty + dl)); }
      }
      return;
    }
    if (kind === 'up') {
      const b = this.btns.find(b => inRect(p, b.r));
      if (b && sameBtn(b, this.down)) b.fn(touch);
      this.down = null;
      const d = this.drag; this.drag = null;
      if (!d) return;
      if (d.kind === 'tap') this.laneUp(d.lane);
      if (d.kind === 'box') {
        const [y1, y2] = [Math.min(d.y0, d.y), Math.max(d.y0, d.y)], [x1, x2] = [Math.min(d.x0, d.x), Math.max(d.x0, d.x)];
        for (const n of this.notes) {
          const [a, b] = this.spanOf(n), cx = (a + b) / 2, y = this.yOf(n.t);
          if (cx >= x1 && cx <= x2 && y >= y1 && y <= y2) this.sel.add(n);
        }
        if (this.sel.size) this.say(`${this.sel.size} SELECTED - DRAG THEM TO MOVE`);
      }
      if (d.kind === 'move' || d.kind === 'hold') this.sort();
    }
  }
  test() {
    this.stop(true); this.endEdit(true); this.save(true);
    if (!this.notes.length) { this.say('CHART SOME NOTES IN THIS PART FIRST', true); return; }
    this.result = { test: true, char: this.who };
  }
  leave() { this.stop(true); this.endEdit(true); this.save(true); this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }
  resume() {
    this.result = null; this.countIn = null; this.recording = false;
    const P = partsOf(this.rec);
    this.parts = Object.fromEntries(Object.keys(PARTS).map(k => [k, cleanNotes(P[k], k)]));
  }

  step() {
    this.t++;
    if (this.toast) this.toast.t--;
    for (let l = 0; l < 3; l++) if (this.flash[l] > 0) this.flash[l]--;
    if (this.poseT > 0 && --this.poseT === 0 && !this.held.some(h => h != null)) this.pose = 0;
    if (this.confirmClear > 0) this.confirmClear--;

    // count-in ticks on the beat, then the take starts
    if (this.countIn) {
      const fpb = 3600 / this.rec.bpm; // frames per beat at 60fps
      if (!this.countIn.next) { this.countIn.next = this.t + fpb; this.m.sfx('snd_menumove.wav', 0.55, 1); }
      if (this.t >= this.countIn.next) {
        this.countIn.next += fpb;
        if (--this.countIn.left <= 0) {
          this.countIn = null; this.play(); this.recording = true;
          this.m.sfx('snd_menumove.wav', 0.7, 2);
          this.say(this.part === 'drums' ? 'RECORDING! Z / X = PADS, BOTH BUTTON OR C = CRASH' : this.spec.lanes === 3 ? 'RECORDING! PLAY ALONG ON THE PITCH ROWS (Z / X / C)' : 'RECORDING! PLAY ALONG ON THE LANES (Z / X)');
        } else this.m.sfx('snd_menumove.wav', 0.55, this.countIn.left === 1 ? 1.5 : 1);
      }
    }
    if (this.pb) {
      const t = this.pos();
      if (t >= this.len) { this.stop(); this.cur = this.len; }
      else {
        // hitsounds + metronome as the audible playhead crosses things
        if (this.hits && !this.recording) {
          for (const n of this.notes) {
            if (n.t > t) break;
            if (n.t > this.lastHit) { this.m.sfx(n.death ? 'snd_hurt1.wav' : 'snd_guitarpickup2.wav', n.death ? 0.3 : 0.45); this.hitPose(n.type); }
          }
        }
        if (this.metro) {
          const bl = 60 / this.rec.bpm, bi = Math.floor((t - (this.rec.offset || 0)) / bl);
          if (this.lastBeat != null && bi !== this.lastBeat && bi >= 0) this.m.sfx('snd_menumove.wav', 0.55, bi % 4 === 0 ? 1.5 : 1);
          this.lastBeat = bi;
        }
        this.lastHit = t; this.cur = t;
      }
    }
    if (this.dirty && ++this.saveT > 30 * 20) { this.saveT = 0; this.save(true); }
  }

  // ---- drawing
  draw(ctx) {
    const B = this.btns = [], t = this.t;
    menuBg(ctx, t * 0.3);
    rect(ctx, 0, 0, 639, 479, '#000000', 0.35);
    this.drawGrid(ctx, B);
    this.drawTop(ctx, B);
    this.drawLeft(ctx, B);
    this.drawRight(ctx, B);
    this.drawTimeline(ctx);
    toastDraw(ctx, this.toast, 78);
    if (this.edit) {
      B.length = 0;
      rect(ctx, 0, 0, 639, 479, '#000000', 0.55);
      panel(ctx, 120, 180, 520, 290, this.edit.label);
      rect(ctx, 136, 220, 504, 252, '#000000'); rectOutline(ctx, 136, 220, 504, 252, '#FFFFFF');
      const caret = (t >> 4) % 2 ? '_' : '';
      drawText(ctx, 'main', 144, 228, this.edit.buf + caret, { color: '#FFFF00' });
      if (this.edit.hint) drawText(ctx, 'main', 320, 258, this.edit.hint, { halign: 'center', color: '#9A8FB0' });
      drawText(ctx, 'main', 320, this.edit.hint ? 272 : 262, 'ENTER to save  -  ESC to cancel', { halign: 'center', color: '#9A8FB0' });
    }
    if (this.help) {
      B.length = 0;
      rect(ctx, 0, 0, 639, 479, '#000000', 0.6);
      panel(ctx, 56, 46, 584, 434, 'HOW TO MAKE A HIT');
      const sec = [
        ['CHART TAB', 'snap sets the timing grid - MOUSE: PLACE adds/removes, SELECT boxes + moves',
          'drums: the BOTH button (or C) between the pads drops a big crash bar',
          'vocals: the 3 rows are pitches - the orb slides to them, drag down to hold'],
        ['SONG TAB', 'name / artist / bpm / offset / scroll / cover / audio file',
          'AUTO BPM finds the tempo - TAP BPM sets it by ear'],
        ['LOOKS TAB', 'stage backdrop + screen effects + LINEUP picks who takes the stage'],
        ['WORDS TAB', '+ LINE pins a karaoke lyric at the playhead (- splits, # = second line)'],
        ['PLAYING', 'SPACE plays - R records (3-2-1 count-in, then tap Z / X / C or the lanes)',
          'T playtests it for real - CTRL+Z/Y undo - CTRL+C/X/V clipboard - DEL deletes'],
      ];
      let y = 84;
      for (const [h, ...ls] of sec) {
        drawText(ctx, 'main', 78, y, h, { color: '#FFFF00' }); y += 18;
        for (const l of ls) { drawText(ctx, 'main', 92, y, l, { color: '#C8C8D8' }); y += 15; }
        y += 6;
      }
      drawText(ctx, 'main', 78, y + 4, 'tips: REC while stopped just starts recording', { color: '#6A5A80' });
      drawText(ctx, 'main', 78, y + 19, 'TEST always plays whichever part you are editing', { color: '#6A5A80' });
      button(ctx, B, [478, 392, 566, 418], 'GOT IT', () => { this.help = false; });
    }
  }
  drawGrid(ctx, B) {
    const { top, bot, x1, x2 } = GRID, r = this.rec, lanes = this.lanes, cols = this.cols;
    // part tabs: one head per band member (the solo act takes the guitar tab)
    Object.keys(PARTS).forEach((k, i) => {
      const tx = x1 + i * 49, tr = [tx, 48, tx + 46, 74], on = this.part === k, locked = k !== 'lead' && !!r.char;
      const offBand = !r.char && r.band && !r.band.includes(PARTS[k].char);
      const hot = !locked && inRect(input.mouse, tr);
      rect(ctx, tr[0], tr[1], tr[2], tr[3], on ? UI.blue : hot ? 'rgba(80,30,90,0.95)' : 'rgba(14,8,26,0.95)');
      rectOutline(ctx, tr[0], tr[1], tr[2], tr[3], on ? '#FFFFFF' : hot ? '#FFFF00' : '#3A2E55');
      const head = HEADS[k === 'lead' && r.char ? r.char : PARTS[k].char], hm = A.meta[head] || { w: 32, h: 24 }, hs = Math.min(1, 22 / hm.h, 40 / hm.w);
      ctx.save(); ctx.globalAlpha = locked || offBand ? 0.3 : 1;
      spr(ctx, head, 0, (tr[0] + tr[2]) / 2 - (hm.w * hs) / 2, 50 + (22 - hm.h * hs) / 2, hs, hs);
      ctx.restore();
      if (this.parts[k].length && !locked) rect(ctx, tr[2] - 6, tr[1] + 3, tr[2] - 3, tr[1] + 6, '#FFFF00');
      B.push({ r: tr, fn: () => this.setPart(k) });
    });
    rect(ctx, x1, top, x2, bot, 'rgba(6,4,14,0.92)');
    // waveform behind the lanes
    ctx.save(); ctx.globalAlpha = 0.35; ctx.fillStyle = UI.blue;
    for (let y = top; y < bot; y += 2) {
      const ta = this.tOf(y + 2), tb = this.tOf(y);
      if (tb < 0 || ta > this.len) continue;
      let mx = 0;
      for (let i = Math.max(0, Math.floor(ta * PEAK_RATE)), I = Math.min(this.peaks.length, Math.ceil(tb * PEAK_RATE) + 1); i < I; i++) if (this.peaks[i] > mx) mx = this.peaks[i];
      const w = Math.min(70, mx * 80);
      ctx.fillRect(320 - w, y, w * 2, 2);
    }
    ctx.restore();
    // beat grid
    const bl = 60 / r.bpm, off = r.offset || 0, sub = this.stepLen || bl;
    const tTop = this.tOf(top), tBot = this.tOf(bot);
    let k = Math.floor((tBot - off) / sub);
    for (let tt = off + k * sub; tt <= tTop; tt = off + (++k) * sub) {
      if (tt < 0 || tt > this.len) continue;
      const y = Math.round(this.yOf(tt)), bIdx = (tt - off) / bl, isBeat = Math.abs(bIdx - Math.round(bIdx)) < 1e-3;
      const isBar = isBeat && Math.round(bIdx) % 4 === 0;
      rect(ctx, x1, y, x2, y, isBar ? '#FFFFFF' : isBeat ? '#6A5A90' : '#2C2440', isBar ? 0.7 : 1);
      if (isBar) drawText(ctx, 'small', x1 + 3, y - 4, String(Math.round(bIdx) / 4 + 1), { xs: 2, color: '#9A8FB0' });
    }
    for (const [a, b] of lanes) { rect(ctx, a, top, a, bot, '#3A2E55'); rect(ctx, b, top, b, bot, '#3A2E55'); }
    // outside the song
    const yEnd = this.yOf(this.len); if (yEnd > top) rect(ctx, x1, top, x2, Math.min(bot, yEnd), '#000000', 0.6);
    const y0 = this.yOf(0); if (y0 < bot) rect(ctx, x1, Math.max(top, y0), x2, bot, '#000000', 0.6);
    // notes
    ctx.save(); ctx.beginPath(); ctx.rect(x1, top, x2 - x1, bot - top); ctx.clip();
    for (const n of this.notes) {
      const y = this.yOf(n.t), ye = n.end ? this.yOf(n.end) : y;
      if (y < top - 12 || ye > bot + 12) continue;
      const [a, b] = this.spanOf(n), cx = (a + b) / 2, col = n.death ? DEATH_COL : cols[n.type] || cols[0], on = this.sel.has(n);
      if (n.end) {
        rect(ctx, cx - 6, ye, cx + 6, y, '#000000');
        rect(ctx, cx - 4, ye, cx + 4, y, col, 0.75);
        rect(ctx, cx - 9, ye - 2, cx + 9, ye + 2, col);
      }
      if (this.spec.orb) {
        // vocal pitch orb — same look as the game's heldnote markers
        ctx.save(); ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.arc(cx, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        spr(ctx, 'spr_rhythmgame_heldnote', 0, cx, y, 1.7, 1.7, col);
        if (n.death) rect(ctx, cx - 4, y - 1, cx + 4, y + 1, '#000000');
      } else if (this.part === 'drums' && n.type === 2) {
        // crash: one bar across BOTH pads — not a lane of its own
        rect(ctx, a, y - 7, b, y + 7, '#000000');
        rect(ctx, a + 2, y - 5, b - 2, y + 5, col);
        drawText(ctx, 'small', cx, y - 3, 'BOTH', { halign: 'center', color: '#1A0A20' });
        if (n.death) rect(ctx, cx - 4, y - 1, cx + 4, y + 1, '#000000');
      } else {
        rect(ctx, a + 3, y - 6, b - 3, y + 6, '#000000');
        rect(ctx, a + 5, y - 4, b - 5, y + 4, col);
        rect(ctx, a + 7, y - 3, b - 7, y - 2, '#FFFFFF', 0.6);
        if (n.death) rect(ctx, cx - 4, y - 1, cx + 4, y + 1, '#000000');
      }
      if (on) rectOutline(ctx, a + 1, Math.min(ye, y) - 8, b - 1, y + 8, '#FFFF00');
    }
    const d = this.drag;
    if (d?.kind === 'box') { rect(ctx, Math.min(d.x0, d.x), Math.min(d.y0, d.y), Math.max(d.x0, d.x), Math.max(d.y0, d.y), '#FFFF00', 0.15); rectOutline(ctx, Math.min(d.x0, d.x), Math.min(d.y0, d.y), Math.max(d.x0, d.x), Math.max(d.y0, d.y), '#FFFF00'); }
    this.held.forEach((h, l) => {
      if (h == null || !lanes[l]) return;
      const cx = (lanes[l][0] + lanes[l][1]) / 2;
      rect(ctx, cx - 4, JY, cx + 4, this.yOf(h), '#FF3355', 0.6);
    });
    ctx.restore();
    // judge line + pads + lane names
    rect(ctx, x1, JY - 1, x2, JY + 1, this.recording ? '#FF3355' : '#FFFFFF');
    if (this.spec.orb) {
      // vocals aren't tapped — an orb slides between the three pitch rows
      rect(ctx, x1 - 2, JY + 4, x2 + 2, JY + 14, '#000000');
      rect(ctx, x1 - 1, JY + 5, x2 + 1, JY + 13, '#8A4A00');
      lanes.forEach(([a, b], l) => {
        const on = this.flash[l] > 0 || this.held[l] != null;
        spr(ctx, 'spr_rhythmgame_heldnote', 0, (a + b) / 2, JY + 9, on ? 2 : 1.5, on ? 2 : 1.5, cols[l] || cols[0]);
        drawText(ctx, 'main', (a + b) / 2, JY + 26, this.spec.labels[l], { halign: 'center', color: '#6A5A80' });
      });
    } else {
      lanes.forEach(([a, b], l) => {
        const on = this.flash[l] > 0 || this.held[l] != null || (this.part === 'drums' && this.flash[2] > 0), w = b - a, sc = Math.min(1.5, (w - 2) / 38);
        spr(ctx, 'spr_rhythmgame_button', on ? 1 : 0, (a + b) / 2, JY + 4 + 7 * sc, sc, sc, cols[l] || cols[0]);
        drawText(ctx, 'main', (a + b) / 2, JY + 30, this.spec.labels[l], { halign: 'center', color: '#6A5A80' });
      });
      if (this.part === 'drums') {
        // the BOTH button between the pads — taps/records the crash bar
        const c0 = (lanes[0][0] + lanes[0][1]) / 2, c1 = (lanes[1][0] + lanes[1][1]) / 2;
        rect(ctx, c0 + 27, JY + 9, c1 - 27, JY + 11, cols[2], 0.5);
        const br = [306, JY + 6, 334, JY + 22], on = this.flash[2] > 0, hot = inRect(input.mouse, br);
        rect(ctx, br[0], br[1], br[2], br[3], on ? '#FFFFFF' : hot ? UI.gold : cols[2]);
        rectOutline(ctx, br[0], br[1], br[2], br[3], '#000000');
        drawText(ctx, 'small', (br[0] + br[2]) / 2, br[1] + 4, 'BOTH', { halign: 'center', color: '#1A0A20' });
        B.push({ r: br, fn: () => this.crashTap() });
      }
    }
    rectOutline(ctx, x1, top, x2, bot, this.recording ? '#FF3355' : UI.blue);
    // lyric lines tick on the grid's left edge
    for (const l of this.rec.lyrics || []) {
      const y = this.yOf(l.t);
      if (y >= top && y <= bot) { rect(ctx, x1 - 6, y - 3, x1 - 1, y + 3, '#FFFF00'); rect(ctx, x1, y, x1 + 3, y, '#FFFF00'); }
    }
    if (this.countIn) {
      drawText(ctx, 'mainbig', 320, 200, String(this.countIn.left), { halign: 'center', color: '#FFFF00', outline: '#000000' });
      drawText(ctx, 'main', 320, 262, 'GET READY', { halign: 'center', color: '#FFFFFF', outline: '#000000' });
    }
  }
  drawTop(ctx, B) {
    rect(ctx, 0, 0, 639, 40, 'rgba(14,8,26,0.96)'); rect(ctx, 0, 40, 639, 41, UI.blue);
    button(ctx, B, [8, 7, 82, 33], 'BACK', () => this.leave(), { icon: 'back' });
    let nm = (this.rec.name || 'UNTITLED').toUpperCase();
    while (textWidth('main', nm) > 150 && nm.length > 3) nm = nm.slice(0, -2) + '…';
    drawText(ctx, 'main', 90, 4, nm.replace('……', '…'), { color: '#FFFF00' });
    drawText(ctx, 'main', 90, 21, `${fmtMs(this.cur)} / ${fmt(this.len)}`, { color: '#BBBBBB' });
    const playing = this.pb && !this.recording;
    button(ctx, B, [246, 7, 316, 33], playing ? 'STOP' : 'PLAY', () => this.toggle(), { icon: playing ? 'stop' : 'play', on: playing });
    button(ctx, B, [325, 7, 395, 33], this.recording || this.countIn ? 'STOP' : 'REC', () => this.record(), { icon: this.recording || this.countIn ? 'stop' : 'rec', on: this.recording || !!this.countIn, onCol: '#8A1030', edge: '#FF3355' });
    button(ctx, B, [404, 7, 474, 33], 'TEST', () => this.test(), { icon: 'test' });
    button(ctx, B, [483, 7, 553, 33], this.dirty ? 'SAVE*' : 'SAVE', () => this.save(), { icon: 'save' });
    button(ctx, B, [562, 7, 632, 33], 'FILE', () => this.exportFile(), { icon: 'up' });
  }
  drawLeft(ctx, B) {
    const x1 = 8, x2 = 220, r = this.rec;
    rect(ctx, x1, 48, x2, 436, 'rgba(14,8,26,0.92)'); rectOutline(ctx, x1, 48, x2, 436, UI.blue);
    button(ctx, B, [x1 + 6, 54, 62, 78], 'CHART', () => { this.tab = 'tools'; }, { on: this.tab === 'tools', slant: 4 });
    button(ctx, B, [66, 54, 110, 78], 'SONG', () => { this.tab = 'song'; }, { on: this.tab === 'song', slant: 4 });
    button(ctx, B, [114, 54, 160, 78], 'LOOKS', () => { this.tab = 'looks'; }, { on: this.tab === 'looks', slant: 4 });
    button(ctx, B, [164, 54, x2 - 6, 78], 'WORDS', () => { this.tab = 'lyrics'; this.lyrScroll = 0; }, { on: this.tab === 'lyrics', slant: 4 });
    const row = (py, label, val, minus, plus, o = {}) => {
      const y = py;
      drawText(ctx, 'main', x1 + 8, y + 3, label, { color: '#9A8FB0' });
      if (minus) button(ctx, B, [x1 + 92, y, x1 + 114, y + 20], '-', minus, { slant: 4 });
      const vr = [x1 + 118, y, plus ? x2 - 32 : x2 - 8, y + 20], hot = o.click && inRect(input.mouse, vr);
      rect(ctx, vr[0], vr[1], vr[2], vr[3], hot ? 'rgba(80,30,90,0.95)' : '#000000'); rectOutline(ctx, vr[0], vr[1], vr[2], vr[3], hot ? '#FFFF00' : '#3A2E55');
      let v = String(val);
      while (textWidth('main', v) > vr[2] - vr[0] - 8 && v.length > 2) v = v.slice(0, -2) + '…';
      drawText(ctx, 'main', (vr[0] + vr[2]) / 2, y + 3, v.replace('……', '…'), { halign: 'center', color: o.col || '#FFFFFF' });
      if (o.click) B.push({ r: vr, fn: o.click });
      if (plus) button(ctx, B, [x2 - 28, y, x2 - 6, y + 20], '+', plus, { slant: 4 });
    };
    const pair = (y, a, b) => {
      const w = ((x2 - x1 - 24) / 2) | 0; // margins + a gap that clears the 8px slant + 3px shadow
      button(ctx, B, [x1 + 6, y, x1 + 6 + w, y + 20], a[0], a[1], a[2] || {});
      button(ctx, B, [x2 - 6 - w, y, x2 - 6, y + 20], b[0], b[1], b[2] || {});
    };
    const hdr = (y, s) => {
      drawText(ctx, 'main', x1 + 8, y, s, { color: '#FFFF00' });
      rect(ctx, x1 + 14 + textWidth('main', s), y + 7, x2 - 8, y + 8, '#3A2E55');
    };
    if (this.tab === 'tools') {
      const sn = SNAPS[this.snapI], onOff = v => ({ col: v ? '#FFFF00' : '#707088' });
      hdr(84, 'EDIT');
      row(102, 'SNAP', sn ? `1/${sn}` : 'FREE', () => { this.snapI = Math.max(0, this.snapI - 1); }, () => { this.snapI = Math.min(SNAPS.length - 1, this.snapI + 1); });
      row(128, 'ZOOM', `${Math.round(this.pps / 2.6)}%`, () => { this.pps = Math.max(60, this.pps / 1.2); }, () => { this.pps = Math.min(1000, this.pps * 1.2); });
      row(154, 'SPEED', `${this.rate}x`, () => { this.rateI = Math.max(0, this.rateI - 1); if (this.pb) this.play(); }, () => { this.rateI = Math.min(RATES.length - 1, this.rateI + 1); if (this.pb) this.play(); });
      row(180, 'MOUSE', this.mode === 'select' ? 'SELECT' : 'PLACE', null, null, { col: this.mode === 'select' ? '#FFFF00' : '#FFFFFF', click: () => { this.mode = this.mode === 'select' ? 'place' : 'select'; } });
      const no = NOTE_OPTS[this.part], ni = Math.max(0, no.indexOf(this.noteType));
      hdr(208, 'NOTES + SOUND');
      row(226, 'NOTE', no[ni].toUpperCase(), null, null, { col: no[ni] === 'death' ? DEATH_COL : no[ni] === 'crash' ? this.cols[2] : this.cols[0], click: () => { this.noteType = no[(ni + 1) % no.length]; } });
      row(252, 'METRONOME', this.metro ? 'ON' : 'OFF', null, null, { ...onOff(this.metro), click: () => { this.metro = !this.metro; } });
      row(278, 'HITSOUND', this.hits ? 'ON' : 'OFF', null, null, { ...onOff(this.hits), click: () => { this.hits = !this.hits; } });
      row(304, 'REC SNAP', this.recSnap ? 'ON' : 'OFF', null, null, { ...onOff(this.recSnap), click: () => { this.recSnap = !this.recSnap; } });
      pair(330, ['UNDO', () => this.doUndo()], ['REDO', () => this.doRedo()]);
      pair(356, ['COPY', () => this.copy(false)], ['PASTE', () => this.paste()]);
      pair(382, ['ALL', () => this.selectAll()], ['MIRROR', () => this.mirror()]);
      const sure = this.confirmClear > 0;
      pair(408, ['DELETE', () => (this.sel.size ? this.delSel() : this.say('SELECT NOTES TO DELETE (OR CLICK A NOTE IN PLACE MODE)')), { col: '#FF8090' }],
        [sure ? 'SURE?' : 'CLEAR', () => {
          if (!sure) { this.confirmClear = 90; this.say(`CLICK AGAIN TO WIPE THE WHOLE ${this.spec.name} CHART`); return; }
          this.snapshot(); this.notes = []; this.sel.clear(); this.confirmClear = 0; this.say('CHART CLEARED (UNDO BRINGS IT BACK)');
        }, { col: '#FF8090', on: sure, onCol: '#8A1030' }]);
    } else if (this.tab === 'song') {
      row(88, 'NAME', r.name || '-', null, null, { click: tch => this.beginEdit('name', 'SONG NAME', tch) });
      row(118, 'ARTIST', r.artist || '-', null, null, { click: tch => this.beginEdit('artist', 'ARTIST', tch) });
      row(148, 'BPM', r.bpm, () => this.setNum('bpm', r.bpm - 1, 20, 400), () => { this.setNum('bpm', r.bpm + 1, 20, 400); }, { click: tch => this.beginEdit('bpm', 'BPM', tch) });
      row(178, 'OFFSET', `${Math.round((r.offset || 0) * 1000)}MS`, () => this.setNum('offset', (r.offset || 0) - 0.005, -5, 30), () => this.setNum('offset', (r.offset || 0) + 0.005, -5, 30), { click: tch => this.beginEdit('offsetMs', 'FIRST BEAT OFFSET (MS)', tch) });
      row(208, 'SCROLL', r.speed || 150, () => this.setNum('speed', (r.speed || 150) - 30, 60, 360), () => this.setNum('speed', (r.speed || 150) + 30, 60, 360));
      row(238, 'STAR', r.char ? r.char.toUpperCase() : 'THE BAND', null, null, { col: r.char ? SOLO_COL[r.char][1] : '#FFFFFF', click: () => this.cyclePerformer() });
      pair(272, ['TAP BPM', () => this.tapBpm()], ['AUTO BPM', () => this.autoBpm()]);
      pair(300, ['COVER', () => this.setCover()], ['AUDIO', () => this.swapAudio()]);
      const im = coverImg(r);
      rect(ctx, x1 + 8, 334, x1 + 72, 398, '#000000'); rectOutline(ctx, x1 + 8, 334, x1 + 72, 398, '#3A2E55');
      if (im) ctx.drawImage(im, x1 + 10, 336, 60, 60); else spr(ctx, 'spr_dw_castle_tv_sign_guitar', 0, x1 + 27, 357, 1, 1);
      let an = (r.audioName || '').toUpperCase();
      while (textWidth('main', an) > 132 && an.length > 3) an = an.slice(0, -2) + '…';
      drawText(ctx, 'main', x1 + 80, 340, 'AUDIO FILE', { color: '#6A5A80' });
      drawText(ctx, 'main', x1 + 80, 358, an.replace('……', '…') || '-', { color: '#BBBBBB' });
    } else if (this.tab === 'looks') {
      row(88, 'BACKDROP', optName(BG_OPTS, r.bg), () => { r.bg = cycleOpt(BG_OPTS, r.bg, -1); this.dirty = true; }, () => { r.bg = cycleOpt(BG_OPTS, r.bg, 1); this.dirty = true; });
      row(118, 'EFFECT', optName(FX_OPTS, r.fx), () => { r.fx = cycleOpt(FX_OPTS, r.fx, -1); this.dirty = true; }, () => { r.fx = cycleOpt(FX_OPTS, r.fx, 1); this.dirty = true; });
      // KRIS — guitar rig or piano seat (dead control on solo-star songs, kris never plays those)
      row(148, 'KRIS', optName(SKIN_OPTS, r.leadSkin), r.char ? null : () => { r.leadSkin = cycleOpt(SKIN_OPTS, r.leadSkin, -1); this.dirty = true; }, r.char ? null : () => { r.leadSkin = cycleOpt(SKIN_OPTS, r.leadSkin, 1); this.dirty = true; }, { col: r.char ? '#55506A' : '#FFFFFF' });
      // LINEUP — which band members take the stage (solo stars ignore this)
      drawText(ctx, 'main', x1 + 8, 181, 'LINEUP', { color: '#9A8FB0' });
      const band = r.band || ['kris', 'susie', 'ralsei'];
      ['kris', 'susie', 'ralsei'].forEach((m, i) => {
        const hr = [x1 + 96 + i * 40, 178, x1 + 130 + i * 40, 200], inn = band.includes(m), off = !!r.char;
        const hot = !off && inRect(input.mouse, hr);
        rect(ctx, hr[0], hr[1], hr[2], hr[3], hot ? 'rgba(80,30,90,0.95)' : inn ? 'rgba(26,44,26,0.9)' : '#000000');
        rectOutline(ctx, hr[0], hr[1], hr[2], hr[3], hot ? '#FFFF00' : inn ? '#7FE07F' : '#3A2E55');
        const hm = A.meta[HEADS[m]] || { w: 32, h: 24 }, hs = Math.min(1, 16 / hm.h, 30 / hm.w);
        ctx.save(); ctx.globalAlpha = off || !inn ? 0.3 : 1;
        spr(ctx, HEADS[m], 0, (hr[0] + hr[2]) / 2 - (hm.w * hs) / 2, hr[1] + (22 - hm.h * hs) / 2, hs, hs);
        ctx.restore();
        if (!off) B.push({ r: hr, fn: () => this.toggleBand(m) });
      });
      if (r.char) drawText(ctx, 'main', x1 + 8, 204, `${r.char.toUpperCase()} TAKES THE SOLO`, { color: SOLO_COL[r.char][1] });
      // live thumbnail of the picked backdrop
      const pv = [x1 + 8, 214, x2 - 8, 342], pw = pv[2] - pv[0], ph = pv[3] - pv[1];
      ctx.save(); ctx.beginPath(); ctx.rect(pv[0], pv[1], pw, ph); ctx.clip();
      rect(ctx, pv[0], pv[1], pv[2], pv[3], '#000000');
      const bgs = r.bg === 'black' ? null : (r.bg || 'spr_rhythmgame_bg');
      if (bgs) spr(ctx, bgs, (this.t / 8 | 0) % (A.meta[bgs]?.n || 1), pv[0], pv[1], pw / 640, ph / 480);
      ctx.restore();
      rectOutline(ctx, pv[0], pv[1], pv[2], pv[3], '#3A2E55');
      drawText(ctx, 'main', x1 + 8, 350, 'the stage skin for your song', { color: '#6A5A80' });
      drawText(ctx, 'main', x1 + 8, 370, 'EFFECT draws over everything', { color: '#6A5A80' });
      drawText(ctx, 'main', x1 + 8, 390, '- TEST shows it for real', { color: '#6A5A80' });
    } else { // tab === 'lyrics'
      const L = r.lyrics ||= [];
      drawText(ctx, 'main', x1 + 8, 88, `${L.length} LYRIC LINE${L.length === 1 ? '' : 'S'}`, { color: '#FFFF00' });
      drawText(ctx, 'main', x1 + 8, 106, 'words scroll karaoke-style', { color: '#6A5A80' });
      const rowH = 26, y0 = 126, shown = Math.floor((400 - y0) / rowH);
      const start = Math.max(0, Math.min(Math.max(0, L.length - shown), Math.floor(this.lyrScroll / rowH)));
      ctx.save(); ctx.beginPath(); ctx.rect(x1, y0 - 4, x2 - x1, 400 - y0); ctx.clip();
      L.slice(start, start + shown).forEach((l, vi) => {
        const i = start + vi, y = y0 + vi * rowH;
        const tr = [x1 + 6, y, x1 + 60, y + 20], thot = inRect(input.mouse, tr);
        rect(ctx, tr[0], tr[1], tr[2], tr[3], thot ? 'rgba(80,30,90,0.95)' : '#000000'); rectOutline(ctx, tr[0], tr[1], tr[2], tr[3], thot ? '#FFFF00' : '#3A2E55');
        drawText(ctx, 'main', (tr[0] + tr[2]) / 2, y + 3, fmt(l.t), { halign: 'center', color: '#9BF7F4' });
        B.push({ r: tr, fn: () => { l.t = +this.snapT(this.cur).toFixed(4); L.sort((a, b) => a.t - b.t); this.dirty = true; this.say('LINE PINNED TO THE PLAYHEAD'); } });
        const xr = [x1 + 64, y, x2 - 34, y + 20], xhot = inRect(input.mouse, xr);
        rect(ctx, xr[0], xr[1], xr[2], xr[3], xhot ? 'rgba(80,30,90,0.95)' : '#000000'); rectOutline(ctx, xr[0], xr[1], xr[2], xr[3], xhot ? '#FFFF00' : '#3A2E55');
        let tx = l.lyric;
        while (textWidth('main', tx) > xr[2] - xr[0] - 8 && tx.length > 2) tx = tx.slice(0, -2) + '…';
        drawText(ctx, 'main', xr[0] + 5, y + 3, tx.replace('……', '…'), { color: '#FFFFFF' });
        B.push({ r: xr, fn: tch => this.beginLyric(i, tch) });
        const dr = [x2 - 30, y, x2 - 6, y + 20], dhot = inRect(input.mouse, dr);
        rect(ctx, dr[0], dr[1], dr[2], dr[3], dhot ? 'rgba(120,20,40,0.95)' : '#000000'); rectOutline(ctx, dr[0], dr[1], dr[2], dr[3], dhot ? '#FF8090' : '#3A2E55');
        drawText(ctx, 'main', (dr[0] + dr[2]) / 2, y + 3, 'X', { halign: 'center', color: '#FF8090' });
        B.push({ r: dr, fn: () => { L.splice(i, 1); this.dirty = true; } });
      });
      ctx.restore();
      button(ctx, B, [x1 + 6, 404, x2 - 6, 428], '+ LINE AT PLAYHEAD', () => {
        const n = { t: +this.snapT(this.cur).toFixed(4), lyric: 'NEW LYRIC' };
        L.push(n); L.sort((a, b) => a.t - b.t); this.dirty = true;
      }, { slant: 6 });
    }
  }
  drawRight(ctx, B) {
    const x1 = 420, x2 = 632, n = this.notes;
    rect(ctx, x1, 48, x2, 436, 'rgba(14,8,26,0.92)'); rectOutline(ctx, x1, 48, x2, 436, UI.blue);
    // a tiny stage: whoever owns this part jams along to playback / your recording
    rect(ctx, x1 + 6, 54, x2 - 6, 160, '#0A0616');
    for (let i = 0; i < 6; i++) spr(ctx, 'spr_dw_tv_starbgtile', this.t * 0.1 + i, x1 + 6 + i * 34, 54, 0.45, 0.45, UI.blue, 0.25, { fog: 'hue' });
    rect(ctx, x1 + 6, 140, x2 - 6, 160, '#2A1240');
    const frames = STAGE[this.rec.leadSkin === 'piano' && this.who === 'kris' ? 'kris_piano' : this.who], sp = frames[this.pose] || frames[0], m = A.meta[sp] || { w: 40, h: 40, ox: 0, oy: 0 };
    const sc = Math.min(2, 84 / m.h, 190 / m.w);
    spr(ctx, sp, 0, (x1 + x2) / 2 - (m.w * sc) / 2 + (m.ox || 0) * sc, 142 - m.h * sc + (m.oy || 0) * sc, sc, sc);
    drawText(ctx, 'main', x1 + 12, 60, this.spec.name, { color: '#FFFF00' });
    if (this.recording && (this.t >> 4) % 2) {
      ctx.save(); ctx.fillStyle = '#FF3355'; ctx.beginPath(); ctx.arc(x2 - 40, 67, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      drawText(ctx, 'main', x2 - 32, 60, 'REC', { color: '#FF3355' });
    }
    // chart stats
    const holds = this.part === 'drums' ? n.filter(o => o.type === 2).length : n.filter(o => o.end).length, deaths = n.filter(o => o.death).length, diff = difficulty(n, this.len);
    [['NOTES', n.length], [this.part === 'drums' ? 'CRASH' : 'HOLDS', holds], ['DEATH', deaths], ['BPM', this.rec.bpm], ['SELECTED', this.sel.size]].forEach(([k, v], i) => {
      drawText(ctx, 'main', x1 + 12, 170 + i * 20, k, { color: '#9A8FB0' });
      drawText(ctx, 'main', x2 - 12, 170 + i * 20, String(v), { halign: 'right', color: '#FFFFFF' });
    });
    drawText(ctx, 'main', x1 + 12, 274, 'DIFFICULTY', { color: '#9A8FB0' });
    for (let h = 0; h < 10; h++) spr(ctx, 'spr_heartsmall', 0, x1 + 12 + h * 19, 296, 1.6, 1.6, h < diff ? '#FF3355' : '#3A2E55');
    button(ctx, B, [x1 + 8, 404, x2 - 8, 428], 'HOW TO', () => { this.help = true; }, { icon: 'help' });
  }
  drawTimeline(ctx) {
    const x1 = 16, x2 = 624, y1 = 446, y2 = 472, w = x2 - x1, cols = this.cols;
    rect(ctx, x1, y1, x2, y2, '#0A0616'); rectOutline(ctx, x1, y1, x2, y2, '#3A2E55');
    const bins = new Uint16Array(w);
    for (const n of this.notes) { const i = Math.floor(n.t / this.len * w); if (i >= 0 && i < w) bins[i]++; }
    for (let i = 0; i < w; i++) if (bins[i]) rect(ctx, x1 + i, y2 - 2 - Math.min(20, bins[i] * 5), x1 + i, y2 - 2, cols[i % cols.length], 0.8);
    const px = x1 + (this.cur / this.len) * w;
    rect(ctx, px - 1, y1 - 3, px + 1, y2 + 3, '#FFFF00');
    spr(ctx, 'spr_heartsmall', 0, px - 4, y1 - 12, 1, 1);
  }
}
