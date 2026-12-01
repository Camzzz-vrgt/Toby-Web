// Credits (liner-notes layout) + DMCA (card layout) — link rows are clickable.
import { spr, rect } from './gfx.js';
import { drawText, textWidth } from './font.js';
import { panel, pill, heading, inRect, UI } from './ui.js';
import { menuBg } from './title.js';
import { input } from './input.js';

export const BACK_RECT = [485, 14, 630, 46];
const TXT = '#DDDDDD', DIM = '#A088B0', LNK = '#F0A0FF', Y = '#FFFF00', GOLD = '#FFD800';
const GB = id => `https://gamebanana.com/mods/${id}`;
const LH = 15;
const AUDIO_NOTE = [
  ['every DELTARUNE / UNDERTALE song on this site is a', DIM],
  ['fan recreation rebuilt in FL Studio - NOT the', DIM],
  ['original game audio. No Materia Music audio is used.', DIM],
];

// ---------------------------------------------------------------- credits
// sections: [title, rows]; row = [text, url|DIM] or {sub: label}
const LEFT = [
  ['SITE', [
    ['made by CAMZZZ', 'https://gtag.pro/camzzz'],
    ['AI was used in the making of this site.'],
    ['models used: SWE-2 and Claude Opus 5.5', DIM],
    ['icons: Pixel Icon Library by HackerNoon', 'https://pixeliconlibrary.com'],
    ['(CC BY 4.0)', DIM],
  ]],
  ['ORIGINAL GAME', [
    ['DELTARUNE Chapter 3 - "Lightners Live"'],
    ['by Toby Fox & team', 'https://deltarune.com'],
  ]],
  ['MENU MUSIC', [
    ['"Black Friday"', 'https://www.youtube.com/watch?v=GQ6r9JrXfwo'],
    ["Black Knife but it's a shop theme", DIM],
    ['"Ramb" (Fanmade Shop Theme)', 'https://www.youtube.com/watch?v=Azd11IZI6OA'],
    ['by cianeatsgrass', 'https://www.youtube.com/channel/UCaEkvDNwdMEFaQuHbhp7Scg'],
    ['"FRIEND" Shop (Deltarune UST)', 'https://www.youtube.com/watch?v=Y3ygPVwUdto'],
    ['one of the three plays at random', DIM],
  ]],
];
const RIGHT = [
  ['SONGS, CHARTS & COVERS', [
    ['"Better Rhythm Games" mod', GB(601024)],
    ['by LIGHTNITE / Lightnite Productions'],
    { sub: 'CUSTOM SONG MODS (D:LLP)' },
    ['Birdbrain', GB(622075)],
    ["Gaster's Sea Shanty", GB(692050)],
    ["Deltarune (V2) - Dess's Song", GB(709631)],
    ["Who might Sneakers O'Toole be?", GB(733535)],
    ["and give it all you've got", GB(727689)],
    ['Skies Forever Blue', GB(709815)],
    ["Charlie's Inferno (sung by Ralsei)", GB(681023)],
  ]],
  ['LEGAL', [
    ['unofficial fan project - not affiliated', DIM],
    ['with Toby Fox or any album artists.', DIM],
  ]],
];
const HEAD_H = 24, SEC_GAP = 16, SUB_H = 22, TOP = 70, BOT = 452;
const colHeight = secs => secs.reduce((h, [, rows]) =>
  h + HEAD_H + rows.reduce((a, r) => a + (r.sub ? SUB_H : LH), 0), 0) + SEC_GAP * (secs.length - 1);

// ---------------------------------------------------------------- dmca
// cards: [title, span ('full' | 0 | 1), rows]; consecutive 0/1 cards share a row
const DMCA_CARDS = [
  ['DMCA', 'full', [
    ['If you own or developed a game, song or asset on this site and'],
    ['would like it removed, please do one of the following:'],
  ]],
  ['INSTANT RESPONSE', 0, [
    ['Join the Discord', 'https://discord.gg/cMfYkbGdrs'],
    ['and DM camzzz or ping me in'],
    ['a public channel.'],
  ]],
  ['DELAYED RESPONSE', 1, [
    ['Email camzzz.dev@gmail.com', 'mailto:camzzz.dev@gmail.com?subject=!DMCA%20'],
    ['with the subject starting with !DMCA'],
    ['Please show proof you own the', DIM],
    ['content before I have to ask.', DIM],
  ]],
  ['MUSIC NOTICE', 'full', AUDIO_NOTE],
];
function layoutCards(cards) {
  const out = [];
  let y = 70;
  for (let i = 0; i < cards.length;) {
    const row = cards[i][1] === 'full' ? [cards[i++]] : cards.slice(i, (i += 2));
    const h = 32 + Math.max(...row.map(c => c[2].length)) * LH + 6;
    row.forEach(([title, span, rows]) => {
      const [x1, x2] = span === 'full' ? [24, 616] : span === 0 ? [24, 312] : [328, 616];
      out.push([title, x1, y, x2, y + h, rows]);
    });
    y += h + 14;
  }
  return out;
}
const DMCA_LAYOUT = layoutCards(DMCA_CARDS);

export class Credits {
  constructor(music, page = 'credits') { this.page = page; this.m = music; this.t = 0; this.result = null; this.links = []; }
  step(p) {
    this.t++;
    if (p.cancel || p.confirm) { this.m.sfx('snd_menumove.wav'); this.result = { back: true }; }
  }
  linkAt(pt) { return inRect(pt, BACK_RECT) ? 0 : this.links.findIndex(r => inRect(pt, r)); }
  urlAt(pt) {
    if (inRect(pt, BACK_RECT)) { this.m.sfx('snd_select.wav'); this.result = { back: true }; return null; }
    const i = this.links.findIndex(r => inRect(pt, r));
    return i >= 0 ? this.links[i].url : null;
  }
  // one text row; registers a link rect when the row has a url
  row(ctx, x, y, [txt, extra], align, alpha = 1) {
    const url = extra && extra !== DIM ? extra : null, w = textWidth('main', txt);
    let col = extra === DIM ? DIM : url ? LNK : TXT;
    if (url) {
      const x0 = align === 'center' ? x - w / 2 : x, r = [x0 - 4, y - 1, x0 + w + 4, y + 12];
      r.url = url; this.links.push(r);
      if (inRect(input.mouse, r)) { col = Y; rect(ctx, x0, y + 12, x0 + w, y + 12, Y); }
    }
    drawText(ctx, 'main', x, y, txt, { halign: align, color: col, alpha });
  }
  draw(ctx) {
    menuBg(ctx, this.t);
    pill(ctx, BACK_RECT, 'BACK', inRect(input.mouse, BACK_RECT));
    this.links = [];
    if (this.page === 'dmca') return this.drawDmca(ctx);
    heading(ctx, 36, 18, 'CREDITS');
    // soft dark sheet behind the notes, feathered top + bottom (hides the floor seam)
    const g = ctx.createLinearGradient(0, TOP - 10, 0, BOT + 20);
    g.addColorStop(0, 'rgba(16,6,26,0)'); g.addColorStop(0.08, 'rgba(16,6,26,1)');
    g.addColorStop(0.92, 'rgba(16,6,26,1)'); g.addColorStop(1, 'rgba(16,6,26,0)');
    ctx.fillStyle = g; ctx.fillRect(0, TOP - 10, 640, BOT - TOP + 30);
    // soft vertical divider between the columns
    for (let y = TOP + 6; y < BOT - 6; y += 6) rect(ctx, 320, y, 320, y + 2, UI.blue, 0.5);
    let k = 0;
    const y0 = TOP + (BOT - TOP - Math.max(colHeight(LEFT), colHeight(RIGHT))) / 2;
    const col = (secs, cx) => {
      let y = y0;
      for (const [title, rows] of secs) {
        // staggered fade-in as the page opens
        const a = Math.max(0, Math.min(1, (this.t - k++ * 5) / 18)), dy = (1 - a) * 6;
        drawText(ctx, 'main', cx + 10, y + dy, title, { color: GOLD, alpha: a });
        y += HEAD_H;
        for (const r of rows) {
          if (r.sub) {
            drawText(ctx, 'main', cx + 10, y + 5 + dy, r.sub, { color: '#C090D8', alpha: a });
            y += SUB_H;
          } else { this.row(ctx, cx + 10, y + dy, r, 'left', a); y += LH; }
        }
        y += SEC_GAP;
      }
    };
    col(LEFT, 36);
    col(RIGHT, 340);
  }
  drawDmca(ctx) {
    heading(ctx, 36, 18, 'DMCA');
    for (const [title, x1, y1, x2, y2, rows] of DMCA_LAYOUT) {
      panel(ctx, x1, y1, x2, y2, title, { head: GOLD, headText: UI.ink });
      rows.forEach((r, j) => this.row(ctx, x1 + 14, y1 + 32 + j * LH, r, 'left'));
    }
  }
}
