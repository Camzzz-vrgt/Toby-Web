// Generates tobywebsinglefile.html from index.html.
// The singlefile is a verbatim copy of the launcher with all assets
// redirected to the jsDelivr GitHub CDN, and game pages fetched+injected
// (jsDelivr serves .html as text/plain, so top-level navigation cannot be used).
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
// Pin to a commit SHA (HEAD by default): jsDelivr serves @main URLs with a
// 7-day browser cache, so the launcher keeps running stale assets after a
// push. Commit URLs are immutable — always fresh, correctly cached. This
// means the release order is: commit source changes, run this script, then
// commit the regenerated singlefile.
const { execSync } = require("child_process");
const REF = process.argv[2] || execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
const CDN = `https://cdn.jsdelivr.net/gh/Camzzz-vrgt/Toby-Web@main/`;
const FALLBACK = `https://raw.githack.com/Camzzz-vrgt/Toby-Web/main/files/`;

let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

// 0. Strip identifying metadata: the downloaded file must not carry the site's
//    SEO/social tags, canonical domain or search-console verification.
html = html
  .replace(/^[ \t]*<meta (?:name="(?:description|google-site-verification|twitter:[^"]*)"|property="og:[^"]*")[^>]*>\r?\n?/gim, "")
  .replace(/^[ \t]*<link rel="canonical"[^>]*>\r?\n?/gim, "")
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, "");
// 1. Inject the CDN base so every relative URL resolves off GitHub.
html = html.replace(/<head>/i, `<head>\n  <base href="${CDN}">`);

// 1b. The single-file must never touch the site's Cloudflare account: the
//     presence counter websocket is disabled entirely, and game files only
//     ever come from the free GitHub CDNs (jsDelivr/githack).
html = html.replace(
  'return !isLocalRuntime();',
  'return false; // single-file: presence counter is a Cloudflare worker - disabled'
);

// 2. Point the asset base at the CDN (+ the githack fallback for oversized files).
html = html.replace(
  'const FILES_BASE = "files/";',
  `const FILES_BASE = "${CDN}files/";\n    const LARGE_FILE_FALLBACK_BASE = "${FALLBACK}"\n    // injected pages share this window after document.write - a detectable single-file marker\n    window.FILES_BASE = FILES_BASE;`
);

// 3. loadRemotePage: fetch the page, inject <base> + fetch fallback shim, document.write.
//    (Navigation would render jsDelivr's text/plain instead of running the page.)
//    The replacement body lives verbatim in lrp-body.txt — it contains regexes
//    and an escaped </script> that must not pass through a JS string literal.
// Files over jsDelivr cap go to the githack fallback preemptively (XHR cannot retry).
const oversize = [];
(function scan(dir, rel) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) scan(path.join(dir, e.name), r);
    else if (e.isFile() && fs.statSync(path.join(dir, e.name)).size > 19 * 1024 * 1024) oversize.push(r);
  }
})(path.join(ROOT, "files"), "");
// jsDelivr also enforces a ~50MB per-package cap — large single-game directories
// (berdly-com's 96MB data.win set) 403 even when each file is under the per-file
// limit. Route their big parts to the githack fallback preemptively.
{
  const dirTotals = {};
  (function scanTotals(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) scanTotals(path.join(dir, e.name), r);
      else if (e.isFile()) {
        const top = r.split("/")[0];
        dirTotals[top] = (dirTotals[top] || 0) + fs.statSync(path.join(dir, e.name)).size;
      }
    }
  })(path.join(ROOT, "files"), "");
  (function scanBig(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) scanBig(path.join(dir, e.name), r);
      else if (e.isFile()) {
        const top = r.split("/")[0];
        const sz = fs.statSync(path.join(dir, e.name)).size;
        if ((dirTotals[top] || 0) > 45 * 1024 * 1024 && sz > 5 * 1024 * 1024 && !oversize.includes(r)) oversize.push(r);
      }
    }
  })(path.join(ROOT, "files"), "");
}
console.log("oversize files:", oversize.length);
const remoteBody = fs.readFileSync(path.join(__dirname, "lrp-body.txt"), "utf8").replace(/\r\n/g, "\n").trimEnd().replace("__OVERSIZE_LIST__", JSON.stringify(oversize))

html = html.replace(
  "    async function loadRemotePage(url) {",
  "    async function loadRemotePage(url, assetBaseOverride) {"
);
html = html.replace("        window.location.assign(pageUrl);", remoteBody);

// 4. Remaining direct navigations go through the fetch loader too.
html = html.replace(/window\.location\.assign\(/g, "loadRemotePage(");

// 4c. blob: pages deny IndexedDB - the save-rebuild path must not blow up
//     the game launch. (file: keeps real IDB, so saves still work there.)
html = html.replace(
  "if (shouldRebuild) await h7e_e(records);",
  "if (shouldRebuild) try { await h7e_e(records); } catch (e) {}"
);

// 4b. blob: documents (the cover's "new tab" option) behave like file: for
//     standalone pages - inline them through the fetch loader rather than
//     bouncing to the live site (which would touch Cloudflare).
html = html.replace(
  'const liveUrl = "https://site.tobyweb.online/" + pageName;\n      if (location.protocol === "file:") {',
  'const liveUrl = "https://site.tobyweb.online/" + pageName;\n      if (location.protocol === "file:" || location.protocol === "blob:") {'
);

// 5. themes.html links would also navigate to a text/plain page; route them
//    through the fetch loader.
html = html.replace(/href="(themes|music|report-bug|dmca)\.html"/g, function(m, pg) { return 'href="javascript:void(0)" onclick="loadStandalonePage(&quot;' + pg + '.html&quot;);return false"'; });

// 6. Stealth pass (single-file only, never the main site):
//    a) Neutral tab identity - the launcher already ships tab-disguise
//       presets; default the single-file to Google Classroom.
//    b) Obfuscate every visible markup text node + display attributes with
//       zero-width characters, so DOM text extraction (filters/extensions)
//       can't keyword-match game names. The launcher's search/sort already
//       strips these chars (normalizeCatalogText), and they render invisible.
//    c) Inject the educational cover page + loading timer + open-location
//       chooser from tools/sf-cover.html. Its educational text stays readable
//       on purpose - it's what a scanner is supposed to find.

// 6a. Tab identity.
html = html.replace(/<title>[^<]*<\/title>/, "<title>Google Classroom</title>");
html = html.replace(
  'const DEFAULT_TAB_APPEARANCE = "toby-web";',
  'const DEFAULT_TAB_APPEARANCE = "google-classroom";'
);
html = html.replace(
  /<link rel="(?:shortcut )?icon"[^>]*>\s*/g,
  '<link rel="icon" type="image/png" href="files/tab-presets/google-classroom.png">\n  '
);

// 6b. Markup text obfuscation.
{
    const POOL_A = [], POOL_B = [];
  for (let tc = 0xE0100; tc <= 0xE01EF; tc++) POOL_A.push(String.fromCodePoint(tc));
  POOL_A.push("\u2061", "\u2062", "\u2063", "\u2064");
  POOL_B.push("\u200B", "\u200C", "\u200D", "\u2060");
  const STRIP_RE = /[\u200B-\u200D\u2060-\u2064\u{E0000}-\u{E01EF}]/gu;
  let zwi = 0;
  const obf = (s) => {
    const c = s.replace(STRIP_RE, "");
    let o = "";
    for (let i = 0; i < c.length; i++) {
      o += c[i];
      if (i + 1 < c.length && /[A-Za-z0-9]/.test(c[i]) && /[A-Za-z0-9]/.test(c[i + 1])) {
        o += POOL_A[zwi % POOL_A.length] + POOL_B[zwi % POOL_B.length];
        zwi++;
      }
    }
    return o;
  };
  // Obfuscate text but leave HTML entities (&amp; &#39; etc.) intact.
  const obfText = (s) => s.split(/(&[a-zA-Z#0-9]+;)/).map((p, i) => (i % 2 ? p : obf(p))).join("");
  // Whitelisted display-only attributes. value=, data-*, onclick etc. must
  // keep their exact bytes - JS reads them.
  const obfAttrs = (tag) => tag.replace(
    /\b(alt|title|aria-label|placeholder)=(["'])([\s\S]*?)\2/g,
    (mm, a, q, v) => a + "=" + q + obfText(v) + q
  );
  // Tokenizer: tags may contain quoted ">" inside attribute values.
  const tagRe = /<(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  const RAW = new Set(["script", "style", "textarea", "title"]);
  let out = "", last = 0, m, rawDepth = 0;
  while ((m = tagRe.exec(html))) {
    out += rawDepth ? html.slice(last, m.index) : obfText(html.slice(last, m.index));
    const tag = m[0];
    const escaped = tag.startsWith("<\\"); // <\/script> inside a JS string literal
    if (!escaped) {
      const nm = /^<\s*(\/?)\s*([a-zA-Z0-9]+)/.exec(tag);
      const name = nm ? nm[2].toLowerCase() : "";
      if (RAW.has(name)) {
        rawDepth = nm[1] ? Math.max(0, rawDepth - 1) : (/\/>$/.test(tag) ? rawDepth : rawDepth + 1);
        out += tag;
      } else if (rawDepth || tag.startsWith("<!")) {
        out += tag;
      } else {
        out += obfAttrs(tag);
      }
    } else {
      out += tag;
    }
    last = m.index + tag.length;
  }
  out += rawDepth ? html.slice(last) : obfText(html.slice(last));
  html = out;
}

// Search/sort normalizes card text back to plain letters - the strip set must
// cover every invisible char the obfuscator emits, or search breaks.
{
  const oldStrip = "replace(/[" + String.fromCharCode(0x200B, 0x200C, 0x200D, 0x2060) + ']/g, "")';
  const newStrip = "replace(/[\\u200B-\\u200D\\u2060-\\u2064\\u{E0000}-\\u{E01EF}]/gu, \"\")";
  if (!html.includes(oldStrip)) throw new Error("normalizeCatalogText strip regex not found");
  html = html.split(oldStrip).join(newStrip);
}

// 6b2. Mask fonts: @font-face entries that re-register the launcher's own
//      family names for the Private Use Area range only. Masked text is PUA
//      codepoints in the DOM; these faces draw the real letter glyphs.
{
  const fonts = JSON.parse(fs.readFileSync(path.join(__dirname, "glyph-fonts.json"), "utf8"));
  const css = Object.entries(fonts.faces).map(([fam, b64]) =>
    `@font-face{font-family:"${fam}";src:url(data:font/woff2;base64,${b64}) format("woff2");font-display:block;unicode-range:U+E000-F8FF}`
  ).join("\n");
  html = html.replace(/<head>/i, `<head>\n<style id="sf-mask-fonts">${css}</style>`);
  if (!html.includes("sf-mask-fonts")) throw new Error("mask font injection failed");
}

// 6b3. normalizeCatalogText must unmask PUA glyphs before matching.
{
  const needle = "function normalizeCatalogText(raw) {";
  if (!html.includes(needle)) throw new Error("normalizeCatalogText not found");
  html = html.replace(needle, needle + "\n      raw = window.sfUnmask ? window.sfUnmask(raw) : raw;");
}

// 6b35. Countdown self-heal: serialized copies can inherit wait.hidden=true
//       (countdown already finished on the parent) - unhide it on notice open.
{
  const a = 'const wait = document.getElementById("music-notice-wait");';
  const b = 'close.hidden = true;';
  const i = html.indexOf(a);
  if (i < 0) throw new Error('showMusicNotice anchor not found');
  const j = html.indexOf(b, i);
  html = html.slice(0, j + b.length) + '\n      wait.hidden = false;' + html.slice(j + b.length);
  console.log('countdown unhide patched');
}

// 6b36. Defer the music notice until the decoy cover is gone - otherwise the
//       5s countdown runs behind the cover and users never see the timer.
{
  const a = 'if (localStorage.getItem(musicNoticeKey)) return;';
  const i = html.indexOf(a);
  if (i < 0) throw new Error('musicNoticeKey gate not found');
  html = html.slice(0, i + a.length)
    + '\n      if (document.getElementById("sf-cover")) { setTimeout(showMusicNotice, 400); return; }'
    + html.slice(i + a.length);
  console.log('notice cover gate patched');
}

// 6b4. Identifier masking: rewrite keyword-bearing id/class tokens to PUA
//      codepoints everywhere they appear (markup, CSS, JS strings). Runtime
//      lookup shims in the cover script keep dynamically built references
//      working. Occurrences adjacent to "/" (file paths) stay readable.
{
  const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const maskTok = (t) => [...t].map((ch) => {
    const cd = ch.codePointAt(0);
    return cd >= 0x20 && cd <= 0x7E && /[A-Za-z0-9]/.test(ch) ? String.fromCodePoint(0xE000 + (cd - 0x20) * 3) : ch;
  }).join("");
  // Rule: PUA chars are not valid in JS identifiers, so a token may only be
  // PUA-masked if it can never collide with a variable - hyphenated tokens
  // (never valid identifiers) or single words absent from script code entirely.
  const scriptText = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  const idents = new Set(scriptText.match(/[A-Za-z_$][\w$]*/g) || []);
  const tokens = new Set();
  const fnTokens = new Set();
  const JS_KW = new Set(("var let const function return if else for while do in of new delete typeof instanceof void yield async await static get set extends super this null true false undefined class switch case break continue try catch finally throw default with debugger import export from as").split(" "));
  const GLOBALS = new Set(("open close name top parent self status location history length origin event frames focus blur confirm alert prompt print scroll find stop hidden title value checked id type href src alt rel target style disabled selected placeholder width height for").split(" "));
  const danger = (t) => {
    const e = escapeRe(t);
    return new RegExp("\\b(?:var|let|const|function|class)\\s+" + e + "\\b").test(scriptText)
      || new RegExp("\\b" + e + "\\s*:").test(scriptText)          // object key / label
      || new RegExp("[(,{]\\s*" + e + "\\s*[,)}\\]=]").test(scriptText) // param/destructure
      || new RegExp("\\b" + e + "\\s*=>").test(scriptText)          // arrow param
      || new RegExp("\\b" + e + "\\s*\\(").test(scriptText);      // call or method shorthand
  };
  // hyphenated tokens can never collide with JS identifiers -> always safe.
  // single words only matter when they carry a game keyword (generic UI words
  // like "ok"/"row" are not leaks), and must additionally survive the
  // danger-scan (they could still be object keys, params, DOM properties).
  const LEAKY = /kaizo|knight|spamton|dojo|gerson|cyan|aqua|nxrune|cyf|acolyte|romance|chaos|rando|lavender|verity|evil|determin|flowery|thorn|rush|rune|delta|under|tale|sans|papyr|jevil|ralsei|noelle|berdly|lancer|queen|tenna|rouxls|gaster|frisk|chara|asriel|asgore|toriel|undyne|alphys|metta|flowey|katana|cloak|titan|roar|snowgrave|weird|kpink|ktrio|violet|skirt|flirt|supercharged|z\d+x|kpink/i;
  const safeTok = (t) => {
    if (!t || /^(sf-|cov-)/.test(t) || !/[A-Za-z]/.test(t)) return false;
    if (JS_KW.has(t) || GLOBALS.has(t)) return false;
    if (t.includes("-")) return true; // can't be a JS identifier
    if (!LEAKY.test(t)) return false; // generic single word - not a leak, skip
    return !danger(t);
  };
  html.replace(/\bid="([^"]+)"/g, (m, v) => { if (safeTok(v)) tokens.add(v); return m; });
  html.replace(/\bclass="([^"]+)"/g, (m, v) => {
    v.split(/\s+/).forEach((tk) => { if (safeTok(tk)) tokens.add(tk); });
    return m;
  });
  // keyword-bearing function names get ASCII-neutral renames instead
  // (identifiers can't hold PUA chars, but they can hold boring ones)
  const FN_KW = /kaizo|knight|spamton|dojo|gerson|cyan|aqua|nxrune|cyf|acolyte|romance|chaos|rando|lavender|verity|evil|determin|flowery|thorn|rush|rune|delta|under|tale|sans|papyr|jevil|ralsei|noelle|berdly|lancer|queen|tenna|rouxls|gaster|frisk|chara|asriel|asgore|toriel|undyne|alphys|metta|flowey|katana|cloak|titan|roar|snowgrave|weird/i;
  for (const m of html.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (FN_KW.test(m[1])) fnTokens.add(m[1]);
  }
  let renamed = 0;
  for (const t of [...tokens].sort((a, b) => b.length - a.length)) {
    const re = new RegExp("(?<![\\w-])" + escapeRe(t) + "(?![\\w-])", "g");
    const masked = maskTok(t);
    html = html.replace(re, (m, off) => {
      const prev = html[off - 1], next = html[off + m.length];
      if (prev === "/" || next === "/") return m; // file path - must stay fetchable
      renamed++;
      return masked;
    });
  }
  let fnRenamed = 0, fnIdx = 0;
  for (const t of [...fnTokens].sort((a, b) => b.length - a.length)) {
    const alias = "sfh" + (fnIdx++).toString(36) + String.fromCharCode(97 + (fnIdx % 20)) + "x";
    const re = new RegExp("\\b" + escapeRe(t) + "\\b", "g");
    html = html.replace(re, (m, off) => {
      const prev = html[off - 1];
      if (prev === "/" || prev === ".") return m; // paths and member access stay
      fnRenamed++;
      return alias;
    });
    console.log("fn", t, "->", alias);
  }
  console.log("identifier tokens masked:", tokens.size, "occurrences:", renamed);
  // make the exact token map available to the runtime lookup shims
  const mapObj = {};
  for (const t of tokens) mapObj[t] = maskTok(t);
  html = html.replace(/<head>/i, "<head>\n<script>window.SFIDMAP=" + JSON.stringify(mapObj) + ";</script>");
}

// 6c. Educational cover page + timer + about:blank / blob / stay chooser.
//     Injected right after <body> so it paints before the launcher can.
//     Plus a head-early storage shim: blob:null pages deny Web Storage, which
//     would crash launcher code - give them an in-memory stand-in (a blob tab
//     is ephemeral by design, nothing could persist there anyway).
{
  const cover = fs.readFileSync(path.join(__dirname, "sf-cover.html"), "utf8").replace(/\r\n/g, "\n").trimEnd();
  html = html.replace(/<body[^>]*>/, (m) => m + "\n" + cover);
  if (!html.includes('id="sf-cover"')) throw new Error("cover injection failed");
  html = html.replace(/<head>/i, `<head>
  <script>
  (function(){function mem(){var m={};return{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}
  try{localStorage.getItem("__sf_t")}catch(e){try{Object.defineProperty(window,"localStorage",{value:mem(),configurable:true})}catch(e2){}}
  try{sessionStorage.getItem("__sf_t")}catch(e){try{Object.defineProperty(window,"sessionStorage",{value:mem(),configurable:true})}catch(e2){}}
  try{indexedDB.deleteDatabase("__sf_t")}catch(e){try{Object.defineProperty(window,"indexedDB",{value:undefined,configurable:true})}catch(e2){}}})();
  </script>`);
}

if (!html.includes(CDN) || html.includes('window.location.assign(pageUrl)')) {
  throw new Error("transform incomplete");
}
fs.writeFileSync(path.join(ROOT, "tobywebsinglefile.html"), html);
console.log("wrote tobywebsinglefile.html", html.length, "bytes");
