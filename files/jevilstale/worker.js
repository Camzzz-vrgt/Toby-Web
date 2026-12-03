// Butterscotch single-threaded worker: no OPFS, no shared memory, no pthreads.
// Assets are fetched in-worker into MEMFS; input arrives by postMessage.
var Module = null, keyDownPtr = 0, keyUpPtr = 0, keyCount = 0;

function mkdirP(FS, path) {
  var parts = path.split("/"), cur = "";
  for (var i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    cur += "/" + parts[i];
    try { FS.mkdir(cur); } catch (e) {}
  }
}


function writeMem(FS, path, data) {
  var dir = path.slice(0, path.lastIndexOf("/"));
  var name = path.slice(path.lastIndexOf("/") + 1);
  if (typeof FS.writeFile === "function") { FS.writeFile(path, data); return; }
  if (typeof FS.createDataFile === "function") { FS.createDataFile(dir, name, data, true, true); return; }
  var stream = FS.open(path, "w");
  throw new Error("no usable FS write api");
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
        print: function () {}, printErr: function () {}
      });
      var FS = Module.FS;
      mkdirP(FS, "/butterscotch/games/" + msg.gameId);
      mkdirP(FS, "/butterscotch/saves/" + msg.gameId);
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
      writeMem(FS, "/butterscotch/games/" + msg.gameId + "/data.win", data);
      for (var k = 0; k < msg.audioFiles.length; k++) {
        var af = msg.audioFiles[k];
        var rr = await fetch(msg.assetBase + af.source);
        if (!rr.ok) { postMessage({ type: "audioSkip", file: af.source }); continue; }
        var ab = await rr.arrayBuffer();
        writeMem(FS, "/butterscotch/games/" + msg.gameId + "/" + af.target, new Uint8Array(ab));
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
      }
      keyDownPtr = Module._getKeyDownPtr();
      keyUpPtr = Module._getKeyUpPtr();
      keyCount = Module._getKeyCount();
      Module._setCanvasSize(msg.w || 640, msg.h || 480);
      postMessage({ type: "startedRunner" });
      Module.ccall("startRunner", null, ["string", "string"],
        ["/butterscotch/games/" + msg.gameId + "/data.win", "/butterscotch/saves/" + msg.gameId + "/"]);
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
  }
};
