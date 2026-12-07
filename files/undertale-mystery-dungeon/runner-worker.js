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
// Butterscotch single-threaded runner worker.

// The runner's HLSL->GLSL transpiler emits two constructs its GLSL ES 1.00
// shader bodies can't compile under WebGL2: assigning a vecN into a
// single-component swizzle (`x.r += vec3(v)`), and `fwidth`, which only
// exists in GLSL ES 3.00. Rewrite the assignment and upgrade the affected
// shaders to 300 es using the same #define shim the runner itself emits
// for 3.00 shaders.
(function patchShaderSource() {
  const TEX_DEFS =
    "#define texture2D texture\n#define textureCube texture\n" +
    "#define texture2DProj textureProj\n#define texture2DLod textureLod\n" +
    "#define texture2DProjLod textureProjLod\n#define textureCubeLod textureLod\n" +
    "#define texture2DLodEXT textureLod\n#define texture2DProjLodEXT textureProjLod\n" +
    "#define textureCubeLodEXT textureLod\n";
  const FRAG_UPGRADE =
    "#version 300 es\n#define varying in\n#define gl_FragColor _bsFragColor\n" +
    "precision highp float;\nprecision highp int;\n" + TEX_DEFS +
    "layout(location = 0) out vec4 _bsFragColor;\n";
  const VERT_UPGRADE =
    "#version 300 es\n#define varying out\n#define attribute in\n" +
    "precision highp float;\nprecision highp int;\n" + TEX_DEFS;
  const patch = proto => {
    if (!proto) return;
    const original = proto.shaderSource;
    proto.shaderSource = function(shader, source) {
      if (typeof source === "string") {
        if (/\.\s*[rgbaxyzw]\s*[-+*\/]?=\s*vec[234]\(/.test(source)) {
          source = source.replace(/(\.[rgbaxyzw]\s*(?:[-+*\/]=|=))\s*vec[234]\(/g, "$1 (");
        }
        if (!source.includes("#version")) {
          const isVertex = source.includes("gl_Position") && !source.includes("gl_FragColor") && !source.includes("gl_FragData");
          source = (isVertex ? VERT_UPGRADE : FRAG_UPGRADE) + source;
        }
      }
      return original.call(this, shader, source);
    };
  };
  patch(self.WebGLRenderingContext && WebGLRenderingContext.prototype);
  patch(self.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
})();
// No OPFS, no SharedArrayBuffer, no pthreads — safe on file:// and plain http.
// Assets are fetched in-worker (per install-manifest.json) into MEMFS.

let module;
let workerBase = "";
let keyDownPtr = 0, keyUpPtr = 0, keyCount = 0;

self.addEventListener("error", event => {
  self.postMessage({ type: "error", message: "uncaught: " + (event.message || "?") + " @" + (event.filename || "").slice(-60) + ":" + event.lineno });
});
self.addEventListener("unhandledrejection", event => {
  self.postMessage({ type: "error", message: "unhandledrejection: " + (event.reason && (event.reason.stack || event.reason.message) || event.reason) });
});

// Save persistence bridge: the wasm calls these (via EM_JS) whenever a save
// file is finished writing. Forward to the main thread for IDB/localStorage.
self.butterscotchSaveWrite = function (path, bytes) {
  try {
    const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    self.postMessage({ type: "saveWrite", path, data: copy.buffer }, [copy.buffer]);
  } catch (e) {}
};
self.butterscotchSaveDelete = function (path) {
  try { self.postMessage({ type: "saveDelete", path }); } catch (e) {}
};

let pendingSaves = null;

function restoreSaves() {
  if (!pendingSaves || !module || !module.FS) return;
  const FS = module.FS;
  for (const fullPath of Object.keys(pendingSaves)) {
    try {
      const parts = fullPath.split("/").filter(Boolean);
      let cur = "";
      for (let i = 0; i < parts.length - 1; i++) {
        const parent = cur || "/";
        cur = cur + "/" + parts[i];
        try { if (typeof FS.createPath === "function") FS.createPath(parent, parts[i]); } catch (e) {}
        try { if (typeof FS.mkdir === "function") FS.mkdir(cur); } catch (e) {}
      }
      writeMem(FS, fullPath, new Uint8Array(pendingSaves[fullPath]));
    } catch (e) {
      self.postMessage({ type: "errorLog", args: ["save restore failed for " + fullPath + ": " + (e && e.message)] });
    }
  }
  pendingSaves = null;
}

function sendError(error) {
  self.postMessage({
    type: "error",
    message: error?.stack || error?.message || String(error),
  });
}

function writeMem(FS, path, data) {
  const dir = path.slice(0, path.lastIndexOf("/")) || "/";
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (typeof FS.createDataFile === "function") {
    try { FS.createDataFile(dir, name, data, true, true); return; }
    catch (e) {
      try { if (typeof FS.unlink === "function") FS.unlink(path); } catch (e2) {}
      FS.createDataFile(dir, name, data, true, true);
      return;
    }
  }
  throw new Error("WASMFS glue missing createDataFile");
}

// postMessage-fed audio pump: pull mixed PCM from the wasm, transfer to the
// main thread, and let consumed-frame reports throttle production.
const AUDIO_CHUNK_FRAMES = 512;
const AUDIO_TARGET_BUFFERED = 6144;
let audioScratch = 0;
let audioSent = 0;
let audioConsumed = 0;
let audioTimer = 0;

function pumpAudio() {
  if (!audioScratch || !module) return;
  let guard = 0;
  while (audioSent - audioConsumed < AUDIO_TARGET_BUFFERED && guard < 32) {
    module._pullAudioFrames(audioScratch, AUDIO_CHUNK_FRAMES);
    const copy = module.HEAPF32.slice(audioScratch >> 2, (audioScratch >> 2) + AUDIO_CHUNK_FRAMES * 2);
    audioSent += AUDIO_CHUNK_FRAMES;
    self.postMessage({ type: "pcm", buffer: copy.buffer }, [copy.buffer]);
    guard += 1;
  }
  audioTimer = setTimeout(pumpAudio, 5);
}

async function initialize() {
  const createButterscotch = (await import(new URL("./butterscotch.mjs", workerBase).href)).default;
  module = await createButterscotch({
    locateFile: file => new URL(`./${file}`, workerBase).href,
    print: (...args) => self.postMessage({ type: "log", args }),
    printErr: (...args) => self.postMessage({ type: "errorLog", args }),
  });
  self.postMessage({ type: "ready" });
}

async function installAssets(manifestUrl) {
  const FS = module.FS;
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error(`install-manifest.json: HTTP ${response.status}`);
  const manifest = await response.json();
  const base = new URL("./", manifestUrl);

  // data.win: concatenated parts, flat at /data.win
  const bufs = [];
  let total = 0;
  const parts = manifest.dataParts || [];
  for (let i = 0; i < parts.length; i++) {
    const url = new URL(parts[i].source, base).href;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${parts[i].source}: HTTP ${r.status}`);
    const b = await r.arrayBuffer();
    bufs.push(new Uint8Array(b));
    total += b.byteLength;
    self.postMessage({ type: "installProgress", index: i + 1, of: parts.length + (manifest.files || []).length });
  }
  const data = new Uint8Array(total);
  let off = 0;
  for (const buf of bufs) { data.set(buf, off); off += buf.length; }
  writeMem(FS, "/data.win", data);

  // audio/other files: flat at /<basename>
  const files = manifest.files || [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const url = new URL(f.source, base).href;
      const r = await fetch(url);
      if (!r.ok) continue;
      const ab = await r.arrayBuffer();
      const name = (f.target || f.source).split("/").pop();
      writeMem(FS, "/" + name, new Uint8Array(ab));
    } catch (_) {}
    self.postMessage({ type: "installProgress", index: parts.length + i + 1, of: parts.length + files.length });
  }
  return manifest;
}

let initialized = null;

self.addEventListener("message", async event => {
  const message = event.data;
  if (message.type === "boot") {
    workerBase = message.workerBase || workerBase;
    if (message.saves) pendingSaves = message.saves;
    if (!initialized) initialized = initialize().catch(sendError);
    return;
  }
  if (!initialized) initialized = initialize().catch(sendError);
  await initialized;
  if (!module) return;

  if (message.type === "audioInit") {
    if (!audioScratch && module._setAudioSampleRate) {
      module._setAudioSampleRate(message.sampleRate);
      audioScratch = module._malloc(AUDIO_CHUNK_FRAMES * 2 * Float32Array.BYTES_PER_ELEMENT);
      if (!audioTimer) pumpAudio();
    }
    return;
  }

  if (message.type === "audioConsumed") {
    audioConsumed = message.frames;
    return;
  }

  if (message.type === "audio") {
    // legacy shared-ring message from older hosts — unsupported, ignored
    return;
  }

  if (message.type === "install") {
    try {
      await installAssets(new URL(message.manifestUrl || "./install-manifest.json", workerBase).href);
      self.postMessage({ type: "installed" });
    } catch (error) {
      sendError(error);
    }
    return;
  }

  if (message.type === "start") {
    try {
      if (!message.canvas) throw new Error("start message missing canvas");
      const canvas = message.canvas;
      module.specialHTMLTargets["#canvas"] = canvas;
      module.canvas = canvas;
      const heldCanvas = canvas;
      if (typeof document === "undefined") {
        self.document = {
          querySelector: sel => (sel === "#canvas" || sel === "canvas") ? heldCanvas : null,
          querySelectorAll: () => [],
          getElementById: () => null,
          addEventListener: () => {},
          removeEventListener: () => {},
          hidden: false,
          body: null
        };
      }
      keyDownPtr = module._getKeyDownPtr();
      keyUpPtr = module._getKeyUpPtr();
      keyCount = module._getKeyCount();
      if (module._setCanvasSize && canvas.width > 0 && canvas.height > 0) {
        module._setCanvasSize(canvas.width, canvas.height);
      }
      self.postMessage({ type: "started" });
      // flat layout: game at /data.win, saves dir created by the wasm itself
      restoreSaves();
      module.ccall(
        "startRunner",
        null,
        ["string", "string"],
        ["/data.win", "/saves/"],
        { async: true }
      ).catch(err => {
        if (err && err.name !== "ExitStatus") sendError(err);
      });
    } catch (error) {
      sendError(error);
    }
    return;
  }

  if (message.type === "key") {
    const pointer = message.down ? keyDownPtr : keyUpPtr;
    const key = typeof message.key === "number" ? message.key : message.code;
    if (pointer && key >= 0 && key < keyCount) {
      module.HEAPU8[pointer + key] = 1;
    }
    return;
  }

  if (message.type === "mouse" && module._setMousePos) {
    module._setMousePos(message.x, message.y);
    return;
  }

  if (message.type === "mouseButton" && module._setMouseButton) {
    module._setMouseButton(message.button, message.down ? 1 : 0);
    return;
  }

  if (message.type === "canvasSize" && module._setCanvasSize) {
    module._setCanvasSize(message.w, message.h);
    return;
  }

  if (message.type === "dumpState") {
    if (module._requestDump) {
      module._requestDump();
    } else if (module._dumpStateJson) {
      const ptr = module._dumpStateJson();
      const json = ptr ? module.UTF8ToString(ptr) : null;
      if (ptr) module._free(ptr);
      self.postMessage({ type: "dumpState", json });
    }
    return;
  }

  if (message.type === "gotoRoom" && module._debugGotoRoom) {
    module._debugGotoRoom(message.room);
    return;
  }

  if (message.type === "stepFrames" && module._debugStepFrames) {
    module._debugStepFrames(message.frames);
    return;
  }

  if (message.type === "stop" && module._stopRunner) {
    clearTimeout(audioTimer);
    audioTimer = 0;
    module._stopRunner();
  }
});
