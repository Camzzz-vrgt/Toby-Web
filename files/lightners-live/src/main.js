// App shell: title -> albums -> doors -> countdown -> play -> victory / game over -> results.
import A, { loadSprites, loadAudio, loadImage } from './assets.js';
import { loadFonts, drawText, textWidth } from './font.js';
import { Music } from './audio.js';
import { RhythmGame, BossGame, FPS } from './game.js';
import { renderGame } from './render.js';
import { SONGS, ALL_SONGS } from './songs.js';
import { spr, rect, crisp, newCanvas, rgb, drawSmooth } from './gfx.js';
import { Title, Albums, CAMZZZ_RECT, TUT_RECT, DMCA_RECT, DISCORD_RECT, MAKER_RECT, menuBg } from './title.js';
import { MakerHub, Editor, loadForPlay, analyse, store as makerStore } from './maker.js';
import { Settings } from './settings.js';
import { Intro } from './intro.js';
import { MusLogo } from './muslogo.js';
import { Credits } from './credits.js';
import { Menu, modsMul, loadMods } from './menu.js';
import { Victory } from './cutscene.js';
import { Results } from './results.js';
import { Choice, darkbox, UI, ACCENT_DEF } from './ui.js';
import { input, installKeys } from './input.js';
import { initTouch, setScene as touchScene, touchRestyle } from './touch.js';

const cv = document.getElementById('game');
const ctx = crisp(cv.getContext('2d'));
// back the 640x480 logical canvas with an integer multiple that covers the
// on-screen size: sprites stay evenly pixelated, hi-res art keeps its detail
let viewK = 1;
// console border, after DELTARUNE's obj_border_controller: a 1920x1080 window
// with the border art drawn full-bleed and the 640x480 game surface at integer
// scale floor(min(3, 2.25)) = 2 -> 1280x960 at (320,60). We use the same layout
// at half size (960x540, game at 160,30). Menus only, and only when the screen
// is wide enough to have side gaps to fill.
const BW = 960, BH = 540, BX = 160, BY = 30;
const BORDER_SCENES = new Set(['title', 'intro', 'albums', 'doors', 'settings', 'credits', 'maker', 'editor']);
let bordered = false, borderA = 0;
let curScene = 'loading';
const wantBorder = () => localStorage.getItem('ll_border') !== '0' && BORDER_SCENES.has(curScene) && innerWidth / innerHeight >= 1.5;
const touchEl = document.getElementById('touch');
function fitCanvas() {
  const b = wantBorder();
  if (b !== bordered) {
    bordered = b;
    const [w, h] = b ? ['min(100vw, calc(100vh * 16 / 9))', 'min(100vh, calc(100vw * 9 / 16))'] : ['', ''];
    cv.style.width = w; cv.style.height = h;
    // touch overlay tracks the inner game screen (same center, 2/3 x 8/9 of the 16:9 box)
    touchEl.style.width = b ? 'min(66.667vw, calc(100vh * 32 / 27))' : '';
    touchEl.style.height = b ? 'min(88.889vh, calc(100vw * 1 / 2))' : '';
  }
  const W = bordered ? BW : 640, H = bordered ? BH : 480;
  const k = Math.max(1, Math.ceil(cv.clientWidth * (devicePixelRatio || 1) / W));
  if (k !== viewK || cv.width !== W * k || cv.height !== H * k) { viewK = k; cv.width = W * k; cv.height = H * k; }
  ctx.setTransform(viewK, 0, 0, viewK, 0, 0);
  crisp(ctx);
}
// ambient bleed: leftover bars get the border art's outer-edge color, so the
// wallpaper reads as continuing to the window edge (star smears can't happen).
const AMB_DIV = 2;
const amb = document.createElement('canvas');
amb.style.cssText = 'position:fixed;left:-15vw;top:-15vh;width:130vw;height:130vh;z-index:0;filter:blur(3px);pointer-events:none;display:none';
document.body.prepend(amb);
const actx = amb.getContext('2d');
let ambT = 0;
function drawAmbient() {
  if (!bordered) { if (amb.style.display !== 'none') amb.style.display = 'none'; return; }
  if (amb.style.display === 'none') amb.style.display = '';
  if (ambT++ % 2) return;
  const vw = innerWidth * 1.3, vh = innerHeight * 1.3;
  const w = Math.ceil(vw / AMB_DIV), h = Math.ceil(vh / AMB_DIV);
  if (amb.width !== w || amb.height !== h) { amb.width = w; amb.height = h; }
  const r = cv.getBoundingClientRect(), s = 1 / AMB_DIV;
  const x1 = (r.left + innerWidth * 0.15) * s, y1 = (r.top + innerHeight * 0.15) * s;
  const x2 = x1 + r.width * s, y2 = y1 + r.height * s;
  actx.fillStyle = borderEdge || '#000000';
  actx.fillRect(0, 0, w, h);
  actx.imageSmoothingEnabled = false;
  actx.drawImage(cv, x1, y1, x2 - x1, y2 - y1); // live screen copy at its true spot
}
// border art recolored to the accent: hue-rotate so the frame lands on the
// accent's hue, cached per color
let borderArt = null, borderKey = '', borderEdge = '';
const hueOf = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return [0, 0];
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / mx];
};
function borderImage() {
  const im = A.sprites.ui_border?.[0];
  if (!im) return null;
  if (borderKey === UI.blue) return borderArt;
  borderKey = UI.blue;
  const c = newCanvas(im.width, im.height), o = c.getContext('2d');
  o.drawImage(im, 0, 0);
  {
    const [ah, as] = hueOf(rgb(UI.blue)), [fh] = hueOf([87, 8, 213]); // frame color in the art
    const sat = Math.min(1, as / 0.9);
    const d = o.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx === mn) continue;
      let [h, s] = hueOf([r, g, b]);
      h = ((h + ah - fh) % 360 + 360) % 360; s *= sat;
      const v = mx / 255, C2 = v * s, X = C2 * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - C2;
      const [rr, gg, bb] = h < 60 ? [C2, X, 0] : h < 120 ? [X, C2, 0] : h < 180 ? [0, C2, X] : h < 240 ? [0, X, C2] : h < 300 ? [X, 0, C2] : [C2, 0, X];
      p[i] = (rr + m) * 255; p[i + 1] = (gg + m) * 255; p[i + 2] = (bb + m) * 255;
    }
    o.putImageData(d, 0, 0);
  }
  // bars match the wallpaper's outer ring: average the recolored edge pixels
  const d = o.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
  let r2 = 0, g2 = 0, b2 = 0, n = 0;
  const acc = (x, y) => { const i = (y * W + x) * 4; r2 += d[i]; g2 += d[i + 1]; b2 += d[i + 2]; n++; };
  for (let x = 0; x < W; x += 4) { acc(x, 0); acc(x, H - 1); }
  for (let y = 0; y < H; y += 4) { acc(0, y); acc(W - 1, y); }
  borderEdge = `rgb(${Math.round(r2 / n)},${Math.round(g2 / n)},${Math.round(b2 / n)})`;
  return (borderArt = c);
}
addEventListener('resize', fitCanvas);
fitCanvas();
const params = new URLSearchParams(location.search);
const music = new Music();
const SFX = ['snd_guitarerror.wav', 'snd_guitarerror2.wav', 'snd_guitarpickup1.wav', 'snd_guitarpickup2.wav',
  'snd_guitarpickup3.wav', 'snd_guitarpickup4.wav', 'snd_hurt1.wav', 'rhythm_battle_snare.wav', 'snd_orchhit.wav',
  'snd_bell.wav', 'snd_crowd_cheer_single.wav', 'snd_applause_single.wav', 'snd_menumove.wav', 'snd_select.wav',
  'snd_drumroll.wav', 'snd_splat.wav', 'snd_coin.wav', 'snd_punchmed.wav', 'snd_locker.wav', 'snd_impact.wav',
  'snd_closet_impact.ogg', 'snd_bump.wav', 'snd_board_text_main_end.wav', 'snd_explosion_mmx.wav', 'snd_jump.wav',
  'snd_text.wav', 'snd_txtral.wav', 'snd_txtsus.wav', 'snd_songpreview_video.wav', 'snd_songpreview_tenna.wav',
  'snd_songpreview_knockdown.wav', 'snd_txtspam.wav', 'snd_txtspam2.wav', 'snd_spamton_laugh.wav',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `snd_tv_voice_short${n > 1 ? '_' + n : ''}.wav`)];
const MUSIC = ['berdly_audience.ogg', 'tv_changingroom.ogg', 'nes_intro_extended_part2.ogg', 'menu_blackfriday.mp3', 'menu_ramb.mp3', 'menu_friend.mp3'];
// pick this visit's menu theme once: 1/3 between the three shop themes
const MENU_TRACK = ['menu_blackfriday.mp3', 'menu_ramb.mp3', 'menu_friend.mp3'][(Math.random() * 3) | 0];
music.menuTrackName = MENU_TRACK;

// ---------------------------------------------------------------- input
let offsetShown = 0;
installKeys(music, () => { offsetShown = 60; });
initTouch(music);
const toLogical = e => {
  const r = cv.getBoundingClientRect();
  if (bordered) return { x: (e.clientX - r.left) * BW / r.width - BX, y: (e.clientY - r.top) * BH / r.height - BY };
  return { x: (e.clientX - r.left) * 640 / r.width, y: (e.clientY - r.top) * 480 / r.height };
};
const overCamzzz = p => scene === 'title' && p.x >= CAMZZZ_RECT[0] && p.x <= CAMZZZ_RECT[2] && p.y >= CAMZZZ_RECT[1] && p.y <= CAMZZZ_RECT[3];
const overDisc = p => scene === 'title' && p.x >= DISCORD_RECT[0] && p.x <= DISCORD_RECT[2] && p.y >= DISCORD_RECT[1] && p.y <= DISCORD_RECT[3];
const overDmca = p => scene === 'title' && p.x >= DMCA_RECT[0] && p.x <= DMCA_RECT[2] && p.y >= DMCA_RECT[1] && p.y <= DMCA_RECT[3];
const overTut = p => scene === 'title' && p.x >= TUT_RECT[0] && p.x <= TUT_RECT[2] && p.y >= TUT_RECT[1] && p.y <= TUT_RECT[3];
const overMaker = p => scene === 'title' && p.x >= MAKER_RECT[0] && p.x <= MAKER_RECT[2] && p.y >= MAKER_RECT[1] && p.y <= MAKER_RECT[3];
// song maker scenes get raw pointer / wheel / key events (drag-to-hold, typing, file pickers)
const makerObj = () => (scene === 'maker' ? hub : scene === 'editor' ? editor : null);
cv.addEventListener('pointerup', e => makerObj()?.pointer('up', toLogical(e), e));
cv.addEventListener('contextmenu', e => { if (makerObj()) e.preventDefault(); });
addEventListener('keydown', e => makerObj()?.key(e, true));
addEventListener('keyup', e => { if (scene === 'editor') editor?.key(e, false); });
cv.addEventListener('pointermove', e => {
  input.mouse = toLogical(e);
  input.mouseT = performance.now();
  if (scene === 'editor') editor?.pointer('move', input.mouse, e);
  if (scene === 'title') title?.hover(input.mouse);
  if (scene === 'intro') intro?.hover(input.mouse);
  if (scene === 'doors') menu?.hover(input.mouse);
  if (scene === 'settings') { settings?.hover(input.mouse); settings?.drag(input.mouse); }
  const link = overCamzzz(input.mouse) || overTut(input.mouse) || overMaker(input.mouse) || overDmca(input.mouse) || overDisc(input.mouse) || (scene === 'credits' && credits?.linkAt(input.mouse) >= 0) || (scene === 'settings' && settings?.hotAt(input.mouse) >= 0) ||
    (scene === 'title' && ([0, 1, 2].some(i => { const r = title?.btnRect(i); return r && input.mouse.x >= r[0] && input.mouse.x <= r[2] && input.mouse.y >= r[1] && input.mouse.y <= r[3]; }) || (input.mouse.x >= 366 && input.mouse.x <= 616 && input.mouse.y >= 120 && input.mouse.y <= 340)));
  cv.style.cursor = link ? 'pointer' : 'default';
});
cv.addEventListener('pointerleave', () => { input.mouse = { x: -1, y: -1 }; cv.style.cursor = 'default'; settings?.release?.(); });
cv.addEventListener('pointerup', () => settings?.release?.());
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const mk = makerObj();
  if (mk) { mk.wheel(e.deltaY, e.ctrlKey || e.metaKey, e.shiftKey); return; }
  input.wheel = (input.wheel || 0) + e.deltaY;
}, { passive: false });
cv.addEventListener('pointerdown', e => {
  music.ctx.resume();
  const p = toLogical(e);
  const mk = makerObj();
  if (mk) { try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ok */ } mk.pointer('down', p, e); return; }
  if (overCamzzz(p)) window.open('https://gtag.pro/camzzz', '_blank');
  else if (overTut(p)) { music.sfx('snd_select.wav'); openDoors('tutorial'); }
  else if (overDisc(p)) window.open('https://discord.gg/cMfYkbGdrs', '_blank');
  else if (overDmca(p)) { music.sfx('snd_select.wav'); credits = new Credits(music, 'dmca'); go('credits'); }
  else if (scene === 'title') title?.click(p);
  else if (scene === 'settings') settings?.click(p);
  else if (scene === 'intro') intro?.click(p);
  else if (scene === 'doors') menu?.click(p);
  else if (scene === 'albums') albums?.click(p);
  else if (scene === 'credits') { const u = credits?.urlAt(p); if (u) window.open(u, '_blank'); }
});

// ---------------------------------------------------------------- state
let scene = 'loading', sceneT = 0;
let game = null, muslogo = null, title = null, albums = null, menu = null, settings = null, credits = null,
  victory = null, results = null, gameover = null, cd = null, current = null, pause = null, settingsFrom = null,
  hub = null, editor = null, intro = null;
let curAlbum = localStorage.getItem('ll_album') || 'lightners';
const best = (() => { try { return JSON.parse(localStorage.getItem('ll_best') || '{}'); } catch { return {}; } })();
function go(s) { scene = s; curScene = s; sceneT = 0; touchScene(s); }

// menus play the Black Friday shop theme; the door room stays quiet for previews
function menuMusic() {
  menu?.stopPreview();
  if (localStorage.getItem('ll_menumus') === '0') { music.stopTrack(); return; }
  if (music.trackName !== MENU_TRACK) { music.playTrack(MENU_TRACK, { vol: music.menuVol() }); if (!muslogo) muslogo = new MusLogo(MENU_TRACK); }
}
function quietRoom() { menu?.stopPreview(); music.stopTrack(); }

function openTitle() {
  title = new Title(music);
  menuMusic();
  go('title');
}

function openMaker() {
  editor = null;
  hub = new MakerHub(music);
  menuMusic();
  go('maker');
}
async function openEditor(rec, buffer, peaks, hello) {
  music.stopTrack();
  go('loadsong');
  try {
    if (!buffer) {
      const raw = await makerStore.audio(rec.id);
      buffer = await music.ctx.decodeAudioData(raw.slice(0));
      peaks = analyse(buffer).peaks;
    }
    editor = new Editor(music, rec, buffer, peaks);
    if (hello) editor.say(hello);
    go('editor');
  } catch (e) { openMaker(); hub.say("COULDN'T LOAD THAT SONG'S AUDIO", true); }
}
async function playMaker(rec, fromEditor, char) {
  go('loadsong');
  try {
    const { song } = await loadForPlay(music, rec, char);
    await startSong({ song, mods: {}, char: rec.char || char || 'kris', maker: fromEditor ? 'editor' : 'hub' });
  } catch (e) { openMaker(); hub.say("COULDN'T LOAD THAT SONG", true); }
}

function openAlbums() {
  albums = new Albums(music, curAlbum);
  menuMusic();
  go('albums');
}

function openDoors(albumKey, selKey) {
  if (albumKey) { curAlbum = albumKey; localStorage.setItem('ll_album', albumKey); }
  quietRoom();
  menu = new Menu(music, best, window.__albums.albumOf(curAlbum), selKey || localStorage.getItem('ll_sel'));
  go('doors');
}

async function startSong(sel) {
  current = sel;
  localStorage.setItem('ll_sel', sel.song.key);
  localStorage.setItem('ll_album', sel.song.album || curAlbum);
  menu?.stopPreview();
  music.stopTrack(); music.track = null;
  go('loadsong');
  game = sel.song.boss ? new BossGame(music) : new RhythmGame(music);
  game.playerChar = sel.char || sel.song.char || params.get('char') || 'kris';
  game.hardmode = !!sel.hard;
  game.story = !!sel.story;
  game.endless = !!sel.endless;
  game.auto = params.has('auto');
  game.mods = sel.song.tutorial ? {} : sel.mods || null; // lessons control mods via chart hints
  game.scoreMul = sel.mods && !sel.song.tutorial ? modsMul(sel.mods) : 1;
  await game.load(sel.song);
  game.reset();
  if (params.has('nocountdown')) { go('play'); return; }
  cd = { n: 3, t: 0, pitch: 1 };
  go('countdown');
  music.sfx('snd_orchhit.wav', 1, 1);
}

function saveBest() {
  const s = game.song, key = s.key + (game.endless ? '_endless' : '') + (game.hardmode ? '_hard' : '') + (game.playerChar && game.playerChar !== 'kris' ? '_' + game.playerChar : '');
  const score = Math.floor(game.boss ? game.tennaScore : game.points);
  if (game.scoreMul !== 1 || game.usedAuto) return; // modified/autoplayed runs don't set records
  if ((game.gameWon || game.boss) && score > (best[key]?.score || 0)) {
    best[key] = { score };
    localStorage.setItem('ll_best', JSON.stringify(best));
  }
}

function backToDoors() {
  music.stop();
  // song maker runs return to where they were launched from
  if (current?.maker === 'editor' && editor) { editor.resume(); go('editor'); return; }
  if (current?.maker) { openMaker(); return; }
  openDoors(null, localStorage.getItem('ll_sel') || 'ruyb');
}

function stepScene(p) {
  sceneT++;
  if (muslogo) { muslogo.step(); if (muslogo.dead) muslogo = null; }
  if (offsetShown > 0) offsetShown--;
  if (scene === 'intro') {
    intro.step(p);
    if (intro.result?.done) { localStorage.setItem('ll_seen', '1'); openTitle(); }
  } else if (scene === 'title') {
    title.step(p);
    if (title.result === 'play') openAlbums();
    else if (title.result?.album) { music.stopTrack(); openDoors(title.result.album, title.result.song); }
    else if (title.result === 'settings') { settings = new Settings(music); go('settings'); }
    else if (title.result === 'credits') { credits = new Credits(music); go('credits'); }
    else if (title.result === 'maker') openMaker();
  } else if (scene === 'maker') {
    hub.step(p);
    const r = hub.result; hub.result = null;
    if (r?.back) openTitle();
    else if (r?.edit) openEditor(r.edit, r.buffer, r.peaks, r.hello);
    else if (r?.play) playMaker(r.play, false, r.char);
  } else if (scene === 'editor') {
    editor.step(p);
    const r = editor.result; editor.result = null;
    if (r?.back) openMaker();
    else if (r?.test) playMaker(editor.rec, true, r.char);
  } else if (scene === 'albums') {
    albums.step(p);
    if (albums.result?.back) openTitle();
    else if (albums.result?.album) {
      curAlbum = albums.result.album.key;
      localStorage.setItem('ll_album', curAlbum);
      quietRoom();
      menu = new Menu(music, best, albums.result.album, localStorage.getItem('ll_sel'));
      go('doors');
    }
  } else if (scene === 'doors') {
    menu.step(p);
    if (menu.result?.back) openAlbums();
    else if (menu.result?.song) startSong(menu.result);
  } else if (scene === 'settings') {
    settings.step(p);
    if (settings.result?.back) { if (settingsFrom === 'pause') { settingsFrom = null; go('pause'); } else openTitle(); }
  } else if (scene === 'credits') {
    credits.step(p);
    if (credits.result?.back) openTitle();
  } else if (scene === 'countdown') {
    cd.t++;
    if (cd.n > 0 && cd.t % 30 === 0) {
      cd.n--;
      if (cd.n <= 0) music.sfx('snd_bell.wav');
      else { music.sfx('snd_orchhit.wav', 1, 1 + cd.pitch / 16); cd.pitch++; }
    }
    if (cd.n <= 0 && cd.t >= 120) go('play');
  } else if (scene === 'play') {
    if (sceneT === 20) game.begin(); // room fades in on the dark (palette) stage first
    if (p.esc) {
      pause = { sel: 0, t: 0 };
      music.pauseTrack(); // stops stems, keeps ctx alive for menu sfx
      music.sfx('snd_menumove.wav');
      go('pause'); return;
    }
    if (game.songDone) {
      game.doneT++;
      if (game.boss && !game.gameWon) { if (game.doneT >= 60) { music.stop(); saveBest(); results = new Results(music, game); go('results'); } }
      else if (game.gameWon && game.doneT >= (game.boss ? 40 : 20)) { music.stop(); victory = new Victory(music, game, game.story); go('victory'); }
      else if (!game.gameWon && game.doneT >= 20) { gameover = { t: 0, choice: null }; go('gameover'); }
    }
  } else if (scene === 'pause') {
    pause.t++;
    const N = 5, v = ['resume', 'retry', 'settings', 'auto', 'quit'][pause.sel];
    if (p.up) { pause.sel = (pause.sel + N - 1) % N; music.sfx('snd_menumove.wav'); }
    if (p.down) { pause.sel = (pause.sel + 1) % N; music.sfx('snd_menumove.wav'); }
    const unpause = () => { pause = null; music.resumeTrack(); music.stopTrack(); }; // stopTrack kills any jingle toggled in pause-settings
    if (p.esc || p.cancel || (p.confirm && v === 'resume')) { unpause(); music.sfx('snd_select.wav'); go('play'); return; }
    if ((p.confirm || p.left || p.right) && v === 'auto') { game.auto = !game.auto; music.sfx('snd_select.wav'); return; }
    if (p.confirm && v === 'retry') { pause = null; music.paused = null; music.sfx('snd_select.wav'); startSong(current); return; }
    if (p.confirm && v === 'settings') { settings = new Settings(music); settingsFrom = 'pause'; music.sfx('snd_select.wav'); go('settings'); return; }
    if (p.confirm && v === 'quit') { pause = null; music.paused = null; music.stop(); music.sfx('snd_select.wav'); backToDoors(); return; }
  } else if (scene === 'victory') {
    victory.step(p);
    if (victory.done) { music.stop(); music.stopTrack(); saveBest(); results = new Results(music, game); go('results'); }
  } else if (scene === 'gameover') {
    gameover.t++;
    if (gameover.t === 75) gameover.choice = new Choice('* Try again?', [{ label: 'Retry', v: 'retry' }, { label: 'Song Select', v: 'menu' }]);
    if (gameover.choice) {
      gameover.choice.step(p);
      if (p.confirm) { music.sfx('snd_select.wav'); gameover.choice.options[gameover.choice.sel].v === 'retry' ? startSong(current) : backToDoors(); }
      else if (p.cancel) backToDoors();
    }
  } else if (scene === 'results') {
    results.step(p);
    if (results.done) backToDoors();
  }
}

// ---------------------------------------------------------------- drawing
function drawLoading(msg) {
  rect(ctx, 0, 0, 639, 479, '#000000');
  drawText(ctx, 'main', 320, 230, msg, { xs: 2, halign: 'center' });
}

function drawScene(now) {
  fitCanvas();
  if (bordered) {
    // border fades in like the controller's _border_image_temp_alpha crossfade
    borderA = Math.min(1, borderA + 0.05);
    rect(ctx, 0, 0, BW - 1, BH - 1, '#000000');
    const art = borderImage();
    if (art) { ctx.save(); ctx.globalAlpha = borderA; drawSmooth(ctx, art, 0, 0, BW, BH); ctx.restore(); }
    ctx.save();
    ctx.translate(BX, BY);
    ctx.beginPath(); ctx.rect(0, 0, 640, 480); ctx.clip();
  } else borderA = 0;
  drawSceneInner(now);
  if (bordered) ctx.restore();
  if (muslogo && BORDER_SCENES.has(curScene)) muslogo.draw(ctx, bordered ? BW : 640); // overlay, very top-right of the whole screen
  drawAmbient();
}
function drawSceneInner(now) {
  if (scene === 'title') title.draw(ctx);
  else if (scene === 'intro') intro.draw(ctx);
  else if (scene === 'albums') albums.draw(ctx);
  else if (scene === 'doors') menu.draw(ctx);
  else if (scene === 'settings') settings.draw(ctx);
  else if (scene === 'credits') credits.draw(ctx);
  else if (scene === 'maker') hub.draw(ctx);
  else if (scene === 'editor') editor.draw(ctx);
  else if (scene === 'countdown') {
    rect(ctx, 0, 0, 639, 479, '#000000');
    if (cd.n > 0) drawText(ctx, 'main', 320, 240 - 50, String(cd.n), { xs: 6, halign: 'center' });
  } else if (scene === 'play') {
    const tp = game.started && game.loseCon < 2 && !game.songDone ? music.trackpos(now) : game.trackpos;
    renderGame(ctx, game, tp);
    if (game.boss && game.phase !== 'round' && game.phaseT < 60 && !game.bossOver) {
      const f = Math.min(spriteLen('spr_funnytext_tv_time') - 1, Math.floor(game.phaseT / 2));
      spr(ctx, game.phase === 'intro' ? 'spr_funnytext_tv_time' : 'spr_funnytext_round', f, 320, 200);
    }
    if (params.has('debug')) drawText(ctx, 'small', 4, 4, `tp ${tp.toFixed(3)} fame ${Math.round(game.fame)} d${game.soloDiff} off ${music.userOffset}`, { xs: 2 });
  } else if (scene === 'pause') {
    renderGame(ctx, game, game.trackpos);
    rect(ctx, 0, 0, 639, 479, '#000000', 0.5);
    darkbox(ctx, 170, 120, 470, 372, pause.t);
    drawText(ctx, 'mainbig', 320, 148, 'PAUSED', { halign: 'center', color: '#FFFF00' });
    const opts = ['Resume', 'Restart', 'Settings', `Auto Play: ${game.auto ? 'ON' : 'OFF'}`, 'Quit'];
    opts.forEach((o, i) => {
      const y = 186 + i * 32, on = i === pause.sel;
      drawText(ctx, 'mainbig', 320, y, o, { halign: 'center', color: on ? '#FFFFFF' : '#707088' });
      if (on) spr(ctx, 'spr_heart', 0, 320 - textWidth('mainbig', o) / 2 - 30, y + 10);
    });
  } else if (scene === 'victory') victory.draw(ctx);
  else if (scene === 'gameover') {
    renderGame(ctx, game, game.trackpos);
    rect(ctx, 0, 0, 639, 479, '#000000', Math.min(0.6, gameover.t / 30));
    spr(ctx, 'spr_funnytext_game_over', Math.min(29, Math.floor(gameover.t / 2)), 320, 200);
    gameover.choice?.draw(ctx);
  } else if (scene === 'results') results.draw(ctx);
  else drawLoading('LOADING...');
  if (offsetShown > 0) drawText(ctx, 'main', 632, 8, `AUDIO OFFSET ${music.userOffset >= 0 ? '+' : ''}${music.userOffset}ms`, { halign: 'right', outline: '#000000' });
}
const spriteLen = n => (window.__A?.sprites[n]?.length || 1);

// ---------------------------------------------------------------- loop
let nextStep = performance.now();
function frame(now) {
  if (now - nextStep > 500) nextStep = now; // tab was hidden
  while (nextStep <= now) {
    const pset = input.pressedQ; input.pressedQ = new Set();
    const p = input.toP(pset);
    if (p.esc && !['play', 'pause', 'intro', 'maker', 'editor'].includes(scene)) p.cancel = true; // ESC = back a page
    if (scene === 'play') {
      let vkey = -1; // most recently pressed vocal key still held (Z/X/C = low/mid/high)
      for (const c of input.held) {
        if (c === 'KeyZ') vkey = 0; else if (c === 'KeyX') vkey = 1; else if (c === 'KeyC') vkey = 2;
      }
      game.step({
        pressed: [p.laneL, p.laneR],
        held: [input.is(input.held, 'laneL'), input.is(input.held, 'laneR')],
        mx: input.mouse.x,
        my: input.mouse.y,
        mouseLive: !!input.mouseT && performance.now() - input.mouseT < 4000,
        vkey,
        menu: p.menu, // C — virus popup close
      }, nextStep);
    }
    stepScene(p);
    nextStep += 1000 / FPS;
  }
  drawScene(now);
  requestAnimationFrame(frame);
}

(async () => {
  requestAnimationFrame(frame);
  await loadFonts();
  touchRestyle(); // buttons built pre-font get real baked glyphs now
  const A = (await import('./assets.js')).default;
  window.__A = A;
  loadImage('logo', './assets/lightners-live-web-logo.png');
  loadImage('ui_border', './assets/ui_border.png');
  loadImage('spr_fieldmuslogo', './assets/sprites/spr_fieldmuslogo/spr_fieldmuslogo_0.png');

  const { ALBUMS, albumOf } = await import('./songs.js');
  window.__albums = { ALBUMS, albumOf };
  await Promise.all([loadSprites(), loadAudio(music.ctx, [...SFX, ...MUSIC])]);
  const qs = params.get('song');
  if (qs) {
    const song = ALL_SONGS.find(s => s.key === qs) || SONGS[0];
    startSong({ song, hard: params.has('hard') || !song.chart, story: params.has('story'), mods: loadMods() });
  }
  else if (!localStorage.getItem('ll_seen')) { intro = new Intro(music); menuMusic(); go('intro'); }
  else openTitle();
})();

// test hook
window.__ll = {
  get game() { return game; }, music, get scene() { return scene; }, get results() { return results; },
  get menu() { return menu; }, get victory() { return victory; }, get title() { return title; },
  get albums() { return albums; }, get settings() { return settings; }, get credits() { return credits; },
  get hub() { return hub; }, get editor() { return editor; }, get intro() { return intro; }, openMaker, openEditor,
  get muslogo() { return muslogo; }, set muslogo(v) { muslogo = v; },
};
