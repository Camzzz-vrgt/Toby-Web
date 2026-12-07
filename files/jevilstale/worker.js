// [toby] Retry transient download failures. The single-file launcher loads games through a
// CDN that answers 403 for a file it has not cached yet; the next request succeeds.
{
  const nativeFetch = self.fetch.bind(self);
  self.fetch = async (input, init) => {
    let response;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        response = await nativeFetch(input, init);
        if (response.ok || (response.status !== 403 && response.status !== 429 && response.status < 500)) return response;
      } catch (error) {
        if (attempt === 3) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
    }
    return response;
  };
}
// Butterscotch single-threaded worker: no OPFS, no shared memory, no pthreads.
// Assets are fetched in-worker into MEMFS; input arrives by postMessage.
var Module = null, keyDownPtr = 0, keyUpPtr = 0, keyCount = 0;

function mkdirP(FS, path) {
  // WASMFS exposes createPath(parent, path) rather than mkdir.
  var parts = path.split("/").filter(function (p) { return !!p; });
  var cur = "";
  for (var i = 0; i < parts.length; i++) {
    var parent = cur || "/";
    cur = cur + "/" + parts[i];
    try {
      if (typeof FS.createPath === "function") FS.createPath(parent, parts[i], true, true);
      else if (typeof FS.mkdir === "function") FS.mkdir(cur);
    } catch (e) {}
  }
}


function writeMem(FS, path, data) {
  var dir = path.slice(0, path.lastIndexOf("/"));
  var name = path.slice(path.lastIndexOf("/") + 1);
  if (typeof FS.writeFile === "function") { FS.writeFile(path, data); return; }
  if (typeof FS.createDataFile === "function") {
    try { FS.createDataFile(dir, name, data, true, true); return; }
    catch (e) {
      try { if (typeof FS.unlink === "function") FS.unlink(path); } catch (e2) {}
      FS.createDataFile(dir, name, data, true, true); return;
    }
  }
  var stream = FS.open(path, "w");
  throw new Error("no usable FS write api");
}

// postMessage-fed audio pump — same design as the host-architecture worker:
// pull mixed PCM from the wasm, transfer to main, consume-reports throttle.
var AUDIO_CHUNK_FRAMES = 512;
var AUDIO_TARGET_BUFFERED = 6144;
var audioScratch = 0, audioSent = 0, audioConsumed = 0, audioTimer = 0;

function pumpAudio() {
  if (!audioScratch || !Module) return;
  var guard = 0;
  while (audioSent - audioConsumed < AUDIO_TARGET_BUFFERED && guard < 32) {
    Module._pullAudioFrames(audioScratch, AUDIO_CHUNK_FRAMES);
    var copy = Module.HEAPF32.slice(audioScratch >> 2, (audioScratch >> 2) + AUDIO_CHUNK_FRAMES * 2);
    audioSent += AUDIO_CHUNK_FRAMES;
    postMessage({ type: 'pcm', buffer: copy.buffer }, [copy.buffer]);
    guard += 1;
  }
  audioTimer = setTimeout(pumpAudio, 5);
}

// Save persistence bridge: forwards finished save writes to the main thread.
self.butterscotchSaveWrite = function (path, bytes) {
  try {
    var copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    postMessage({ type: "saveWrite", path: path, data: copy.buffer }, [copy.buffer]);
  } catch (e) {}
};
self.butterscotchSaveDelete = function (path) {
  try { postMessage({ type: "saveDelete", path: path }); } catch (e) {}
};
var pendingSaves = null;
function restoreSaves(FS) {
  if (!pendingSaves || !FS) return;
  for (var fullPath of Object.keys(pendingSaves)) {
    try {
      var parts = fullPath.split("/").filter(Boolean);
      var cur = "";
      for (var i = 0; i < parts.length - 1; i++) {
        var parent = cur || "/";
        cur = cur + "/" + parts[i];
        try { if (typeof FS.createPath === "function") FS.createPath(parent, parts[i]); } catch (e) {}
        try { if (typeof FS.mkdir === "function") FS.mkdir(cur); } catch (e) {}
      }
      writeMem(FS, fullPath, new Uint8Array(pendingSaves[fullPath]));
    } catch (e) {
      postMessage({ type: "werr", args: ["save restore failed for " + fullPath + ": " + (e && e.message)] });
    }
  }
  pendingSaves = null;
}

onmessage = async function (e) {
  var msg = e.data || {};
  if (msg.type === "boot") {
    try {
      var mod = await import(msg.mjsUrl);
      var initModule = mod.default;
      Module = await initModule({
        locateFile: function (p) { return msg.assetBase + p; },
        noInitialRun: true,
        print: function () { var a = Array.prototype.slice.call(arguments); postMessage({ type: "wlog", args: a.map(String) }); },
        printErr: function () { var a = Array.prototype.slice.call(arguments); postMessage({ type: "werr", args: a.map(String) }); }
      });
      if (msg.saves) pendingSaves = msg.saves;
      var FS = Module.FS;
      // flat layout at fs root: wasm mkdirs its own saves dir, parents never needed
      var total = 0, bufs = [];
      for (var i = 0; i < msg.dataParts.length; i++) {
        var r = await fetch(msg.assetBase + msg.dataParts[i]);
        if (!r.ok) throw new Error(msg.dataParts[i] + " HTTP " + r.status);
        var b = await r.arrayBuffer();
        bufs.push(new Uint8Array(b));
        total += b.byteLength;
        postMessage({ type: "progress", index: i + 1, of: msg.dataParts.length });
      }
      var data = new Uint8Array(total), off = 0;
      for (var j = 0; j < bufs.length; j++) { data.set(bufs[j], off); off += bufs[j].length; bufs[j] = null; }
      writeMem(FS, "/data.win", data);
      for (var k = 0; k < msg.audioFiles.length; k++) {
        var af = msg.audioFiles[k];
        var rr = await fetch(msg.assetBase + af.source);
        if (!rr.ok) { postMessage({ type: "audioSkip", file: af.source }); continue; }
        var ab = await rr.arrayBuffer();
        writeMem(FS, "/" + af.target, new Uint8Array(ab));
      }
      postMessage({ type: "ready" });
    } catch (err) {
      postMessage({ type: "bootError", error: String(err && err.stack || err) });
    }
    return;
  }
  if (!Module) return;
  if (msg.type === "startRunner") {
    try {
      if (msg.canvas) {
        msg.canvas.style = {};
        Module.canvas = msg.canvas;
        // emscripten's findCanvasEventTarget falls through to document.querySelector,
        // which does not exist inside a worker. Provide a minimal fake that resolves
        // the canvas selector the runtime uses.
        var heldCanvas = msg.canvas;
        if (typeof document === "undefined") {
          self.document = {
            querySelector: function (sel) { return sel === "#canvas" || sel === "canvas" ? heldCanvas : null; },
            querySelectorAll: function () { return []; },
            getElementById: function () { return null; },
            addEventListener: function () {},
            removeEventListener: function () {},
            hidden: false,
            body: null
          };
        }
      }
      keyDownPtr = Module._getKeyDownPtr();
      keyUpPtr = Module._getKeyUpPtr();
      keyCount = Module._getKeyCount();
      Module._setCanvasSize(msg.w || 640, msg.h || 480);
      postMessage({ type: "startedRunner" });
      restoreSaves(Module.FS);
      Module.ccall("startRunner", null, ["string", "string"],
        ["/data.win", "/saves/" + msg.gameId + "/"], { async: true });
    } catch (err) {
      postMessage({ type: "runnerError", error: String(err && err.stack || err) });
    }
  } else if (msg.type === "key") {
    var ptr = msg.down ? keyDownPtr : keyUpPtr;
    if (ptr && msg.code < keyCount) Module.HEAPU8[ptr + msg.code] = 1;
  } else if (msg.type === "mousePos") {
    Module._setMousePos(msg.x, msg.y);
  } else if (msg.type === "mouseButton") {
    Module._setMouseButton(msg.button, msg.down);
  } else if (msg.type === "canvasSize") {
    Module._setCanvasSize(msg.w, msg.h);
  } else if (msg.type === "audioInit") {
    if (!audioScratch && Module._setAudioSampleRate) {
      Module._setAudioSampleRate(msg.sampleRate);
      audioScratch = Module._malloc(AUDIO_CHUNK_FRAMES * 2 * Float32Array.BYTES_PER_ELEMENT);
      if (!audioTimer) pumpAudio();
    }
  } else if (msg.type === "audioConsumed") {
    audioConsumed = msg.frames;
  }
};
