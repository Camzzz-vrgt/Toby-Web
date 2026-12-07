const COI_SW_NAME = "coi-serviceworker.js";
const COI_RETRY_KEY = "tobyweb.butterscotch.coiRetries";
const COI_MAX_RETRIES = 6;

if (typeof window !== "undefined" && window.crossOriginIsolated) {
  try { sessionStorage.removeItem(COI_RETRY_KEY); } catch (_) {}
}

// Resolves when the page is isolated enough for SharedArrayBuffer. When it is
// not, this (re)registers the per-game coi-serviceworker.js and reloads; while
// a reload is pending the returned promise never settles, so callers can
// `await` it before showing their "needs cross-origin isolation" error without
// the error flashing during a recovery that would have succeeded.
export async function ensureRunnerIsolation() {
  // The single-threaded runtime has no SharedArrayBuffer/OPFS requirements,
  // so no cross-origin isolation or serviceworker reload dance is needed.
  // Kept exported as a no-op: older boot scripts await it before starting.
  return;
}

function waitForWorker(worker, expectedType) {
  return new Promise((resolve, reject) => {
    const onMessage = event => {
      if (event.data.type === expectedType) {
        cleanup();
        resolve(event.data);
      } else if (event.data.type === "error") {
        cleanup();
        reject(new Error(event.data.message));
      }
    };
    const onError = event => {
      cleanup();
      console.error("[worker-onerror]", JSON.stringify({ message: event.message, filename: event.filename, lineno: event.lineno, colno: event.colno, error: event.error && (event.error.stack || event.error.message) }));
      reject(event.error || new Error(event.message));
    };
    const cleanup = () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
  });
}

function gameMakerKey(event) {
  const named = {
    Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18,
    Pause: 19, Escape: 27, " ": 32, PageUp: 33, PageDown: 34,
    End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39,
    ArrowDown: 40, Insert: 45, Delete: 46,
  };
  if (Object.hasOwn(named, event.key)) return named[event.key];
  if (/^F(?:[1-9]|1[0-2])$/.test(event.key)) return 111 + Number(event.key.slice(1));
  if (/^Numpad[0-9]$/.test(event.code)) return 96 + Number(event.code.slice(-1));
  const numpad = { NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109, NumpadDecimal: 110, NumpadDivide: 111 };
  if (Object.hasOwn(numpad, event.code)) return numpad[event.code];
  return event.key.length === 1 ? event.key.toUpperCase().charCodeAt(0) : -1;
}

async function initializeAudio(worker) {
  if (typeof window.butterscotchAudioStart !== "function") return null;
  return window.butterscotchAudioStart(worker, new URL("./butterscotch-audio-worklet.js", import.meta.url).href);
}

function installKeyboard(worker, canvas, releaseDelay) {
  const held = new Set();
  const send = (key, down) => worker.postMessage({ type: "key", key, down });
  const keyDown = event => {
    const key = gameMakerKey(event);
    if (key < 0 || key >= 256) return;
    event.preventDefault();
    if (!held.has(key)) {
      held.add(key);
      send(key, true);
    }
  };
  const keyUp = event => {
    const key = gameMakerKey(event);
    if (key < 0 || key >= 256) return;
    event.preventDefault();
    setTimeout(() => {
      held.delete(key);
      send(key, false);
    }, releaseDelay);
  };
  const releaseAll = () => {
    for (const key of held) send(key, false);
    held.clear();
  };
  document.addEventListener("keydown", keyDown, true);
  document.addEventListener("keyup", keyUp, true);
  window.addEventListener("blur", releaseAll);
  canvas.addEventListener("pointerdown", () => canvas.focus());
}

// Forwards pointer position + buttons to the runner as GameMaker mouse input.
// Coordinates are sent in canvas drawing-buffer pixels (the "window" the game sees).
function installMouse(worker, canvas) {
  const toCanvasCoords = event => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };
  canvas.addEventListener("pointermove", event => {
    const p = toCanvasCoords(event);
    if (p) worker.postMessage({ type: "mouse", x: p.x, y: p.y });
  });
  canvas.addEventListener("pointerdown", event => {
    const p = toCanvasCoords(event);
    worker.postMessage({ type: "mouseButton", button: event.button, down: true, x: p?.x ?? 0, y: p?.y ?? 0 });
    if (p) worker.postMessage({ type: "mouse", x: p.x, y: p.y });
  });
  canvas.addEventListener("pointerup", event => {
    worker.postMessage({ type: "mouseButton", button: event.button, down: false });
  });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
}

export async function startButterscotch({ canvas, gamePath, savePath, releaseDelay = 0, workerUrl }) {
  const workerScript = new URL(workerUrl ?? new URL("./butterscotch-runner-worker.js", import.meta.url), document.baseURI);
  let worker;
  try {
    worker = new Worker(workerScript, { type: "module" });
  } catch (error) {
    // Cross-origin page (the downloaded single-file launcher loads games from a CDN):
    // browsers refuse cross-origin worker scripts, so run it from a same-origin blob with
    // its relative imports and import.meta.url pointed back at the real location.
    const source = (await (await fetch(workerScript)).text())
      .replace(/(from\s*|import\s*\(\s*)(["'])(\.{1,2}\/[^"']+)\2/g, (m, pre, q, spec) => pre + q + new URL(spec, workerScript).href + q)
      .replace(/import\.meta\.url/g, JSON.stringify(workerScript.href));
    worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })), { type: "module" });
  }
  const opts = arguments[0] || {};
  const workerBaseHref = workerUrl ? workerUrl.href || String(workerUrl) : new URL("./butterscotch-runner-worker.js", import.meta.url).href;
  // Save persistence: namespace per game folder, restore into MEMFS at boot.
  const saveNs = (workerBaseHref.match(/files\/([^/]+)\//) || [])[1] || workerBaseHref;
  let savedFiles = {};
  if (window.TobyButterscotchSaves) {
    try { savedFiles = await window.TobyButterscotchSaves.loadAll(saveNs); } catch (e) {}
  }
  worker.postMessage({ type: "boot", workerBase: workerBaseHref, saves: savedFiles });
  worker.addEventListener("message", event => {
    if (event.data.type === "log") console.log(...event.data.args);
    if (event.data.type === "errorLog") console.error(...event.data.args);
    if (event.data.type === "dumpState") window.__bsDumpState = event.data.json;
    if (event.data.type === "error") console.error("[worker-error]", event.data.message);
    if (event.data.type === "installProgress" && typeof opts.onProgress === "function") {
      opts.onProgress(event.data.index, event.data.of);
    }
    if (event.data.type === "saveWrite" && window.TobyButterscotchSaves) {
      window.TobyButterscotchSaves.write(saveNs, event.data.path, event.data.data);
    }
    if (event.data.type === "saveDelete" && window.TobyButterscotchSaves) {
      window.TobyButterscotchSaves.remove(saveNs, event.data.path);
    }
  });
  window.__bsRequestDump = () => worker.postMessage({ type: "dumpState" });
  window.__bsGotoRoom = (room) => worker.postMessage({ type: "gotoRoom", room });
  window.__bsStepFrames = (frames) => worker.postMessage({ type: "stepFrames", frames });
  await waitForWorker(worker, "ready");
  if (opts.manifestUrl) {
    const installed = waitForWorker(worker, "installed");
    worker.postMessage({ type: "install", manifestUrl: new URL(opts.manifestUrl, document.baseURI).href });
    await installed;
  }
  const audio = await initializeAudio(worker);
  const started = waitForWorker(worker, "started");
  const offscreen = canvas.transferControlToOffscreen();
  worker.postMessage({ type: "start", canvas: offscreen, gamePath, savePath }, [offscreen]);
  await started;
  installKeyboard(worker, canvas, releaseDelay);
  installMouse(worker, canvas);

  window.addEventListener("pagehide", () => {
    worker.postMessage({ type: "stop" });
    if (audio) audio.context.close().catch(() => {});
    worker.terminate();
  }, { once: true });
  return { worker, audio };
}
