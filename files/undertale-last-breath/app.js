(() => {
  "use strict";

  const GAME_ID = "undertale-last-breath";
  const DATA_PARTS = ["data.win.part1"];
  const LOCAL_AUDIO = [];

  const canvas = document.getElementById("game");
  const loading = document.getElementById("loading");
  const status = document.getElementById("status");
  const progress = document.getElementById("progress");
  const error = document.getElementById("error");
  const startButton = document.getElementById("start");

  let worker;

  function setStatus(message, current = 0, total = 1) {
    status.textContent = message;
    progress.max = Math.max(total, 1);
    progress.value = current;
  }

  function attachInput() {
    const handledKeys = new Set([13, 16, 27, 37, 38, 39, 40, 88, 90]);
    window.addEventListener("keydown", (event) => {
      if (event.repeat || !worker) return;
      worker.postMessage({ type: "key", code: event.keyCode, down: 1 });
      if (handledKeys.has(event.keyCode)) event.preventDefault();
    });
    window.addEventListener("keyup", (event) => {
      if (!worker) return;
      worker.postMessage({ type: "key", code: event.keyCode, down: 0 });
      if (handledKeys.has(event.keyCode)) event.preventDefault();
    });
  }

  async function startGame() {
    startButton.disabled = true;
    setStatus("Starting the runner...", 1, 1);
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({
      type: "startRunner",
      gameId: GAME_ID,
      canvas: offscreen,
      w: canvas.width || 640,
      h: canvas.height || 480
    }, [offscreen]);
  }

  async function boot() {
    if (!HTMLCanvasElement.prototype.transferControlToOffscreen) {
      throw new Error("This browser does not support OffscreenCanvas, which this runner requires.");
    }

    const manifestResponse = await fetch("audio-manifest.json", { cache: "no-store" });
    const audioFiles = manifestResponse.ok ? await manifestResponse.json() : [];
    const allAudio = [
      ...audioFiles,
      ...LOCAL_AUDIO.map((name) => ({ target: name, source: name }))
    ];

    setStatus("Loading the engine...", 0, 1);
    worker = new Worker("worker.js?v=st1");
    worker.addEventListener("message", (event) => {
      const message = event.data || {};
      if (message.type === "progress") {
        setStatus(`Installing game data (${message.index}/${message.of})...`, message.index, message.of);
      } else if (message.type === "ready") {
        setStatus("Ready. Click start.", 1, 1);
        startButton.hidden = false;
        startButton.disabled = false;
      } else if (message.type === "startedRunner") {
        if (window.butterscotchAudioStart) {
          window.butterscotchAudioStart(worker, new URL("../butterscotch-audio-worklet.js", document.baseURI).href);
        }
        loading.hidden = true;
        canvas.focus();
      } else if (message.type === "windowTitle" && message.title) {
        document.title = message.title;
      } else if (message.type === "runnerExit") {
        loading.hidden = false;
        setStatus("The game closed. Refresh the page to restart it.", 1, 1);
      } else if (message.type === "saveWrite") {
        if (window.TobyButterscotchSaves) window.TobyButterscotchSaves.write(GAME_ID, message.path, message.data);
      } else if (message.type === "saveDelete") {
        if (window.TobyButterscotchSaves) window.TobyButterscotchSaves.remove(GAME_ID, message.path);
      } else if (message.type === "bootError" || message.type === "runnerError") {
        // worker.js stringifies non-Error throws (emscripten ExitStatus) to "[object Object]".
        let detail = message.error || "The runner failed.";
        if (detail === "[object Object]") {
          detail = "The runner exited during " + (message.type === "bootError" ? "boot" : "startup") +
            " (" + message.type + "). This build of the game is natively compiled (YYC) and cannot run in the browser runner.";
        }
        showError(new Error(detail));
      }
    });
    worker.addEventListener("error", (event) => {
      showError(new Error(event.message || "The runner failed to load."));
    }, { once: true });

    const rawBase = document.baseURI;
    const base = rawBase.slice(0, rawBase.lastIndexOf("/") + 1);
    let savedFiles = {};
    if (window.TobyButterscotchSaves) {
      try { savedFiles = await window.TobyButterscotchSaves.loadAll(GAME_ID); } catch (e) {}
    }
    worker.postMessage({
      type: "boot",
      gameId: GAME_ID,
      assetBase: base,
      mjsUrl: new URL("butterscotch.mjs", base).href,
      dataParts: DATA_PARTS,
      audioFiles: allAudio,
      saves: savedFiles
    });

    attachInput();
    startButton.addEventListener("click", () => startGame().catch(showError), { once: true });
  }

  function showError(cause) {
    console.error(cause);
    error.hidden = false;
    error.textContent = cause && cause.message ? cause.message : String(cause);
    status.textContent = "The game could not start.";
    progress.hidden = true;
    startButton.hidden = true;
  }

  boot().catch(showError);
})();
