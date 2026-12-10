// Toby Web — in-game "home" button.
// Shared script included at the bottom of every game runner page. Injects a
// small semi-transparent launcher-styled button at the top-left that returns
// to the site's main menu (top-level), never to a game-internal menu.
// Inside the single-file launcher (file:// document.write context — the
// launcher's own globals survive on window) it reloads to restore the menu.
// Next to it: a per-game volume slider and a bug-report shortcut.
(function () {
  "use strict";
  if (window.__tobyHomeButton) return;
  window.__tobyHomeButton = true;

  // Blob-iframe ports (Turg's webport, the bog page) embed a chapter page that
  // also carries this script. If a parent frame already shows the button, skip.
  if (window !== window.top) {
    try {
      if (window.top.document.querySelector(".toby-home-btn")) return;
    } catch (e) { /* cross-origin parent — still show ours */ }
  }

  var scriptUrl =
    (document.currentScript && document.currentScript.src) ||
    (document.querySelector('script[src$="home-button.js"]') || {}).src ||
    location.href;
  var filesBase = scriptUrl.slice(0, scriptUrl.lastIndexOf("/") + 1);
  // files/ always sits one level under the site root.
  var siteRoot = filesBase.slice(0, filesBase.slice(0, -1).lastIndexOf("/") + 1);
  var inLauncherDom = typeof window.loadRemotePage === "function";

  function goHome() {
    // Blob: copies of the single-file: the launcher copy is the previous
    // history entry (opening a game is a real blob navigation), so back
    // reloads it. siteRoot would land on the raw CDN page instead.
    if (location.protocol === "blob:") {
      if (history.length > 1) { history.back(); return; }
      window.close();
      return;
    }
    // document.write contexts: reload restores the launcher on file://, but
    // about:blank reloads to an empty page — rewrite the menu through the
    // surviving launcher machinery instead.
    if (location.protocol === "about:" && typeof window.loadRemotePage === "function") {
      window.loadRemotePage("dltrn.html");
      return;
    }
    if (inLauncherDom || location.protocol === "file:") {
      location.reload();
    } else {
      window.top.location.href = siteRoot;
    }
  }

  var style = document.createElement("style");
  style.textContent =
    "@font-face{font-family:'Monster Friend';src:url('" + filesBase + "monster-friend-fore.woff2') format('woff2');font-display:swap;}" +
    ".toby-home-btn{position:fixed!important;top:8px!important;left:8px!important;right:auto!important;" +
    "width:auto!important;max-width:none!important;min-width:0!important;height:auto!important;" +
    "z-index:2147483647;margin:0;float:none!important;" +
    "border:2px solid #fff;background:rgba(0,0,0,.55);color:#fff;" +
    "font-family:'Monster Friend','Deltarune',monospace;font-size:11px;" +
    "text-transform:uppercase;letter-spacing:0;padding:4px 9px;cursor:pointer;" +
    "line-height:1;display:inline-flex!important;align-items:center;user-select:none;-webkit-user-select:none;}" +
    ".toby-home-btn:hover{color:#ffff00;border-color:#ffff00;}" +
    ".toby-home-bar{position:fixed!important;top:8px!important;left:8px!important;z-index:2147483647;" +
    "display:flex!important;align-items:stretch;gap:6px;margin:0;padding:0;pointer-events:none;}" +
    ".toby-home-bar>*{pointer-events:auto;}" +
    ".toby-home-bar .toby-home-btn{position:static!important;}" +
    ".toby-home-bar .toby-home-extra{opacity:.5;}" +
    ".toby-home-bar:hover .toby-home-extra,.toby-home-bar .toby-home-extra:focus-visible,.toby-home-bar.toby-vol-open .toby-home-extra{opacity:1;}" +
    ".toby-vol-pop{display:none;align-items:center;gap:8px;border:2px solid #fff;background:rgba(0,0,0,.85);color:#fff;" +
    "font-family:'Monster Friend','Deltarune',monospace;font-size:11px;line-height:1;padding:0 9px;}" +
    ".toby-vol-open .toby-vol-pop{display:inline-flex;}" +
    ".toby-vol-pop input{width:110px;margin:0;accent-color:#ffff00;cursor:pointer;}" +
    ".toby-vol-pop span{min-width:28px;text-align:right;font-variant-numeric:tabular-nums;}";

  var btn = document.createElement("button");
  btn.className = "toby-home-btn";
  btn.type = "button";
  btn.textContent = "Home";
  btn.addEventListener("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    goHome();
  });

  // Which game is this? files/<game>/... on the site; the page title inside
  // the single-file launcher (its location is the launcher file itself).
  var gameKey = (function () {
    var m = /\/files\/([^\/?#]+)\//.exec(location.pathname);
    return m ? decodeURIComponent(m[1]) : (document.title || "game").trim().toLowerCase().slice(0, 60);
  })();
  // Folder names are reliable; many runner pages share a generic <title>.
  var gameLabel = (function () {
    var m = /\/files\/([^\/?#]+)\/(?:chapter(\d+)\/)?/.exec(location.pathname);
    if (!m) return (document.title || "").trim() || gameKey;
    return decodeURIComponent(m[1]).replace(/-/g, " ") + (m[2] ? " (chapter " + m[2] + ")" : "");
  })();
  var VOLUME_KEY = "toby-game-volume:" + gameKey;

  function makeExtra(label, title) {
    var b = document.createElement("button");
    b.className = "toby-home-btn toby-home-extra";
    b.type = "button";
    b.textContent = label;
    b.title = title;
    b.setAttribute("aria-label", title);
    return b;
  }

  // Volume: one slider that scales everything this game plays.
  var volBtn = makeExtra("Vol", "Game volume");
  var volPop = document.createElement("label");
  volPop.className = "toby-vol-pop";
  var volSlider = document.createElement("input");
  volSlider.type = "range";
  volSlider.min = "0";
  volSlider.max = "100";
  volSlider.step = "1";
  volSlider.setAttribute("aria-label", "Game volume");
  var volValue = document.createElement("span");
  volPop.appendChild(volSlider);
  volPop.appendChild(volValue);

  // Bug report: a small popup over the game, so the player never leaves it.
  // The form lives in a srcdoc iframe: typing in it cannot reach the game's
  // key handlers, the game's CSS cannot touch it, and it inherits this page's
  // cross-origin-isolation policy (a normal iframe would be blocked there).
  var bugBtn = makeExtra("Bug", "Report a bug in this game");
  var onSite = !inLauncherDom && /^https?:$/.test(location.protocol);
  var bugApi = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? location.origin + "/bugs-api" : "https://themes-api.booksforschool.online";
  var bugFrame = null, bugShade = null;

  function fullReportUrl() {
    var base = onSite ? siteRoot : "https://site.tobyweb.online/";
    return base + "report-bug.html?game=" + encodeURIComponent(gameLabel.slice(0, 80)) +
      "&from=" + encodeURIComponent(location.href.slice(0, 280));
  }

  function closeBugPopup() {
    if (bugFrame) { bugFrame.remove(); bugFrame = null; }
    if (bugShade) { bugShade.remove(); bugShade = null; }
    var canvas = document.querySelector("canvas");
    if (canvas) { try { canvas.focus(); } catch (e) {} }
  }

  function bugPopupHtml() {
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var config = JSON.stringify({ api: bugApi, game: gameLabel.slice(0, 80), from: location.href.slice(0, 280), full: fullReportUrl() }).replace(/</g, "\\u003c");
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><style>' +
      "@font-face{font-family:Deltarune;src:url('" + filesBase + "font.otf') format('opentype');font-display:swap}" +
      "@font-face{font-family:'Monster Friend';src:url('" + filesBase + "monster-friend-fore.woff2') format('woff2');font-display:swap}" +
      "*{box-sizing:border-box}html,body{margin:0;height:100%;background:#000;color:#fff;font:15px/1.4 Deltarune,monospace;letter-spacing:0}" +
      "body{border:2px solid #fff;display:flex;flex-direction:column}" +
      "header{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:2px solid #fff}" +
      "h1{margin:0;flex:1;font:18px/1 'Monster Friend',monospace}" +
      "main{flex:1;overflow-y:auto;padding:16px;display:grid;gap:12px;align-content:start}" +
      ".game{color:#a9a9b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.game b{color:#ffff00;font-weight:400}" +
      "label{display:grid;gap:4px;color:#a9a9b8}label:focus-within{color:#fff}" +
      "input,textarea,select,button{font:inherit;color:#fff;background:#000;border:2px solid #fff;border-radius:0}" +
      "input,textarea,select{width:100%;padding:8px}textarea{height:96px;resize:none}" +
      "input:focus,textarea:focus,select:focus{outline:none;border-color:#ffff00}" +
      ".row{display:flex;gap:8px;align-items:center}.row .grow{flex:1;min-width:0;color:#ff2b2b;font-size:13px}" +
      "button{padding:8px 16px;text-transform:uppercase;cursor:pointer}button:hover:not(:disabled),button:focus-visible{color:#ffff00;border-color:#ffff00;outline:none}" +
      "button:disabled{opacity:.45;cursor:default}header button{padding:4px 10px}" +
      "a{color:#a9a9b8}a:hover{color:#ffff00}" +
      ".done{display:none;flex:1;place-content:center;justify-items:center;gap:12px;padding:24px;text-align:center}.done p{margin:0}.done .dim{color:#a9a9b8}" +
      "body.sent main{display:none}body.sent .done{display:grid}" +
      '</style></head><body>' +
      '<header><h1>Report a Bug</h1><button type="button" id="x" aria-label="Close">X</button></header>' +
      '<main><div class="game">In <b>' + esc(gameLabel.slice(0, 80)) + '</b></div>' +
      '<label>What broke<input id="title" maxlength="120" placeholder="Black screen after the title" autocomplete="off"></label>' +
      '<label>Kind of bug<select id="kind"><option value="crash">Crash</option><option value="wont-load">Won\'t load</option><option value="audio">Audio</option><option value="visual">Visual</option><option value="controls">Controls</option><option value="saves">Saves</option><option value="other">Other</option></select></label>' +
      '<label>What happened<textarea id="desc" maxlength="4000" placeholder="Where you were and what went wrong"></textarea></label>' +
      '<label>Discord name, if you want a reply<input id="contact" maxlength="100" placeholder="Optional" autocomplete="off"></label>' +
      '<div class="row"><button type="button" id="send">Send</button><span class="grow" id="err" role="alert"></span><a id="full" target="_blank" rel="noopener">Full form</a></div></main>' +
      '<div class="done" aria-live="polite"><p>* Your report was sent.</p><p class="dim">* Back to the game.</p></div>' +
      '<script>var C=' + config + ';' +
      'var $=function(i){return document.getElementById(i)};' +
      'function close(){parent.postMessage({tobyBug:"close"},"*")}' +
      '$("full").href=C.full;$("x").onclick=close;' +
      'addEventListener("keydown",function(e){if(e.key==="Escape")close()});' +
      '$("send").onclick=function(){' +
      'var t=$("title").value.trim(),d=$("desc").value.trim();' +
      'if(!t||!d){$("err").textContent="Fill in what broke and what happened";(t?$("desc"):$("title")).focus();return}' +
      '$("err").textContent="";$("send").disabled=true;$("send").textContent="Sending";' +
      'fetch(C.api+"/api/bugs",{method:"POST",headers:{"content-type":"application/json","X-Toby-Theme-Action":"1"},' +
      'body:JSON.stringify({title:t,game:C.game,category:$("kind").value,description:d,contact:$("contact").value,browser:navigator.userAgent,pageUrl:C.from})})' +
      '.then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(!r.ok)throw new Error(j.error||"Could not send. Try the full form");})})' +
      '.then(function(){document.body.classList.add("sent");setTimeout(close,1800)})' +
      '.catch(function(e){$("err").textContent=e.message==="Failed to fetch"?"Could not reach the server":e.message;$("send").disabled=false;$("send").textContent="Send"})};' +
      '$("title").oninput=$("desc").oninput=function(){$("err").textContent=""};' +
      'setTimeout(function(){$("title").focus()},50);' +
      '<\/script></body></html>';
  }

  function openBugPopup() {
    if (bugFrame) { closeBugPopup(); return; }
    bugShade = document.createElement("div");
    bugShade.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.45);";
    bugShade.addEventListener("pointerdown", function (e) { e.stopPropagation(); closeBugPopup(); });
    bugFrame = document.createElement("iframe");
    bugFrame.title = "Report a bug";
    bugFrame.style.cssText = "position:fixed;z-index:2147483647;left:50%;top:50%;transform:translate(-50%,-50%);" +
      "width:min(440px,calc(100vw - 24px));height:min(560px,calc(100vh - 24px));border:0;background:#000;color-scheme:dark;";
    bugFrame.srcdoc = bugPopupHtml();
    document.documentElement.appendChild(bugShade);
    document.documentElement.appendChild(bugFrame);
  }

  window.addEventListener("message", function (e) {
    if (bugFrame && e.source === bugFrame.contentWindow && e.data && e.data.tobyBug === "close") closeBugPopup();
  });

  bugBtn.addEventListener("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    bugBtn.blur();
    // The report API only accepts the site's own pages. Anywhere else (the
    // downloadable single-file launcher) falls back to the full form in a tab.
    if (onSite) openBugPopup();
    else window.open(fullReportUrl(), "_blank", "noopener");
  });

  var bar = document.createElement("div");
  bar.className = "toby-home-bar";
  bar.appendChild(btn);
  bar.appendChild(volBtn);
  bar.appendChild(volPop);
  bar.appendChild(bugBtn);
  // Keep clicks and keys on the bar from reaching the game underneath.
  ["pointerdown", "mousedown", "touchstart", "keydown", "keyup"].forEach(function (type) {
    bar.addEventListener(type, function (e) { e.stopPropagation(); });
  });

  // documentElement, not body — some runners replace body contents on boot.
  document.documentElement.appendChild(style);
  document.documentElement.appendChild(bar);

  // Game audio level. Two inputs: the launcher's Audio toggle ("toby-site-muted"
  // in localStorage, re-read here because game pages are full navigations) and
  // the per-game Vol slider above. Both are applied as one master level to
  // every way a port can make sound.
  (function () {
    var siteMuted = false;
    try { siteMuted = localStorage.getItem("toby-site-muted") === "true"; } catch (e) {}
    var volume = 100;
    try {
      var stored = parseInt(localStorage.getItem(VOLUME_KEY), 10);
      if (isFinite(stored)) volume = Math.max(0, Math.min(100, stored));
    } catch (e) {}

    function level() { return siteMuted ? 0 : volume / 100; }

    // <audio>/new Audio() playback (GameMaker music/SFX, launcher-style games):
    // the game keeps reading and writing its own .volume, we scale underneath.
    var mediaEls = [];
    var volDesc = null;
    try { volDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume"); } catch (e) {}
    function applyMedia(el) {
      if (!volDesc || !volDesc.set) return;
      var own = typeof el.__tobyVolume === "number" ? el.__tobyVolume : volDesc.get.call(el);
      el.__tobyVolume = own;
      try { volDesc.set.call(el, Math.max(0, Math.min(1, own * level()))); } catch (e) {}
    }
    function track(el) {
      if (mediaEls.indexOf(el) !== -1) return;
      if (mediaEls.length > 400) mediaEls = mediaEls.filter(function (m) { return m.isConnected || !m.paused; });
      mediaEls.push(el);
    }
    try {
      if (volDesc && volDesc.get && volDesc.set) {
        Object.defineProperty(HTMLMediaElement.prototype, "volume", {
          configurable: true,
          enumerable: volDesc.enumerable,
          get: function () { return typeof this.__tobyVolume === "number" ? this.__tobyVolume : volDesc.get.call(this); },
          set: function (value) {
            var v = Number(value);
            if (!(v >= 0 && v <= 1)) { volDesc.set.call(this, value); return; }
            this.__tobyVolume = v;
            track(this);
            volDesc.set.call(this, v * level());
          }
        });
      }
      var origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (siteMuted) this.muted = true;
        track(this);
        applyMedia(this);
        return origPlay.apply(this, arguments);
      };
    } catch (e) {}

    // WebAudio (Godot, Lightners Live, Fight Simulator, butterscotch): route
    // ctx.destination through a master gain. Timing is preserved — sources
    // still play, the graph just comes out quieter (or silent).
    var gains = [];
    try {
      var Proto = window.BaseAudioContext || window.AudioContext;
      var desc = Proto && Object.getOwnPropertyDescriptor(Proto.prototype, "destination");
      if (desc && desc.get) {
        var gainFor = new WeakMap();
        Object.defineProperty(Proto.prototype, "destination", {
          configurable: true,
          get: function () {
            var real = desc.get.call(this);
            var g = gainFor.get(this);
            if (!g) {
              g = this.createGain();
              g.gain.value = level();
              try {
                Object.defineProperty(g, "maxChannelCount", {
                  configurable: true,
                  get: function () { return real.maxChannelCount; }
                });
              } catch (e) {}
              g.connect(real);
              gainFor.set(this, g);
              gains.push(g);
            }
            return g;
          }
        });
      }
    } catch (e) {}

    function render() {
      volSlider.value = String(volume);
      volValue.textContent = String(volume);
      volBtn.textContent = siteMuted ? "Muted" : "Vol";
    }

    function setVolume(next) {
      volume = Math.max(0, Math.min(100, Math.round(next)));
      try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch (e) {}
      gains.forEach(function (g) { try { g.gain.value = level(); } catch (e) {} });
      mediaEls.forEach(applyMedia);
      render();
    }

    volSlider.addEventListener("input", function () { setVolume(parseInt(volSlider.value, 10) || 0); });
    // Hand the keyboard back to the game as soon as the drag ends.
    volSlider.addEventListener("change", function () { volSlider.blur(); });
    volBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      bar.classList.toggle("toby-vol-open");
      volBtn.blur();
    });
    document.addEventListener("pointerdown", function (e) {
      if (!bar.contains(e.target)) bar.classList.remove("toby-vol-open");
    }, true);
    render();
  })();
  // GameMaker runner pages pause on tab/desktop switch and show #pauseMenuContainer,
  // a sibling of the canvas. When the canvas itself is fullscreen that menu can't be
  // seen, leaving the game frozen with no Resume button. Leave canvas fullscreen when
  // the menu opens, and let a click or confirm key resume as a fallback.
  (() => {
    const menu = document.getElementById("pauseMenuContainer");
    if (!menu) return;
    const isPaused = () => !menu.hidden;
    const onPause = () => {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs && !fs.contains(menu)) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    };
    new MutationObserver(() => { if (isPaused()) onPause(); }).observe(menu, { attributes: true, attributeFilter: ["hidden"] });
    const tryResume = event => {
      if (!isPaused() || document.hidden || menu.contains(event.target) || typeof window.resume !== "function") return;
      if (event.type === "keydown" && !["Enter", " ", "z", "Z", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      window.resume();
    };
    window.addEventListener("pointerdown", tryResume, true);
    window.addEventListener("keydown", tryResume, true);
  })();
  // GameMaker's game_end() (UNDERTALE closes itself after Flowey takes the souls, when you
  // die to Omega Flowey, at the end of a route; DELTARUNE at chapter ends) just stops the
  // runner in a browser, leaving a frozen black canvas. Detect it and offer to reopen.
  (() => {
    let draws = 0;
    for (const proto of [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean).map(c => c.prototype)) {
      for (const name of ["drawArrays", "drawElements", "clear"]) {
        const original = proto[name];
        proto[name] = function () { draws++; return original.apply(this, arguments); };
      }
    }
    let shown = false;
    const showReopen = () => {
      if (shown) return;
      shown = true;
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#fff;font:16px monospace;text-align:center";
      box.innerHTML = '<div style="max-width:440px;padding:20px;border:2px solid #fff;background:#000">'
        + '<p style="margin:0 0 12px">The game closed itself.</p>'
        + '<p style="margin:0 0 16px;opacity:.8">Some games do this on purpose at certain story moments. Reopen it to continue - your save is kept.</p>'
        + '<button type="button" style="font:inherit;padding:8px 18px;background:#fff;color:#000;border:0;cursor:pointer">Reopen</button></div>';
      box.querySelector("button").addEventListener("click", () => location.reload());
      document.body.appendChild(box);
    };
    let idle = 0, lastDraws = 0, wrapped = false;
    setInterval(() => {
      const M = window.Module;
      if (!M || !M.calledRun || typeof window.GM_pause !== "function") return;
      if (!wrapped) {
        wrapped = true;
        const onExit = M.onExit;
        M.onExit = function () { setTimeout(showReopen, 1500); if (onExit) return onExit.apply(this, arguments); };
      }
      const menu = document.getElementById("pauseMenuContainer");
      const busy = document.hidden || (menu && !menu.hidden) || lastDraws === 0;
      idle = draws === lastDraws && !busy ? idle + 1 : 0;
      if (draws !== lastDraws) lastDraws = draws;
      if (idle >= 4) showReopen();
    }, 1000);
  })();
})();
