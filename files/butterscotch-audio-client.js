// Shared client-side audio plumbing for the single-threaded butterscotch
// runtime. The runner worker pulls mixed PCM out of the wasm and posts chunks
// here; this forwards them into the port-fed worklet and reports consumption
// back for flow control. No SharedArrayBuffer anywhere, so this works on
// file:// and non-isolated contexts.
(() => {
  "use strict";

  window.butterscotchAudioStart = async function (worker, workletUrl) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      const context = new AudioContextClass({ latencyHint: "interactive" });
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, "toby-web-butterscotch-audio", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const gain = context.createGain();
      gain.gain.value = new URLSearchParams(location.search).has("mute-test") ? 0 : 1;
      node.connect(gain).connect(context.destination);

      const root = document.documentElement;
      root.dataset.audioReady = "true";
      root.dataset.audioState = context.state;
      root.dataset.audioActive = "false";
      context.addEventListener("statechange", () => { root.dataset.audioState = context.state; });
      node.port.addEventListener("message", event => {
        const data = event.data || {};
        if (data.type === "consumed") {
          worker.postMessage({ type: "audioConsumed", frames: data.frames });
        } else if (data.peak > 0.00001) {
          root.dataset.audioActive = "true";
          root.dataset.audioPeak = data.peak.toFixed(6);
        }
      });
      node.port.start();

      worker.addEventListener("message", event => {
        const data = event.data || {};
        if (data.type === "pcm" && data.buffer) {
          node.port.postMessage({ type: "pcm", buffer: data.buffer }, [data.buffer]);
        }
      });

      const resume = () => context.resume().catch(() => {});
      document.addEventListener("keydown", resume, { capture: true });
      document.addEventListener("pointerdown", resume, { capture: true });
      worker.postMessage({ type: "audioInit", sampleRate: context.sampleRate });
      return { context, node, gain };
    } catch (error) {
      console.warn("butterscotch audio unavailable:", error);
      return null;
    }
  };
})();
