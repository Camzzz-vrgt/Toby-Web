/* Toby Web — local music bridge.
   Serves user-uploaded songs (Toby Music Library, IndexedDB "toby-music") in
   place of soundtrack files that were removed from the site.
   - Service-worker mode: registered by the launcher; intercepts every request
     under /files/ (covers fetch, XHR and <audio>/media element loads).
   - Page mode: included directly in game pages; wraps fetch() and
     XMLHttpRequest for contexts where service workers cannot run (file://). */
(function () {
  'use strict';
  var DB_NAME = 'toby-music';
  var STORE = 'files';
  var AUDIO_EXT = /\.(ogg|wav|mp3|flac|m4a)$/i;
  var MIME = {
    ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg',
    flac: 'audio/flac', m4a: 'audio/mp4'
  };

  function extOf(path) {
    var m = AUDIO_EXT.exec(path);
    return m ? m[1].toLowerCase() : '';
  }

  /* Map a /files/<dir>/<tail> request path to its music-library key.
     Mirrors the grouping in files/music-manifest.json. */
  function keyForPath(pathname) {
    var i = pathname.indexOf('/files/');
    if (i < 0) return null;
    if (!AUDIO_EXT.test(pathname)) return null;
    var segs = pathname.slice(i + 7).split('/');
    if (segs.length < 2 && !/^mus_/.test(segs[segs.length - 1])) return null;
    var top = segs[0];
    var tail = segs.slice(1).join('/');
    var base = segs[segs.length - 1];
    var key;
    var m = /(?:^|\/)chapter([1-5])(?:\/|$)/.exec(tail);
    if (m) key = 'chapter' + m[1];
    else if (top.indexOf('undertale') >= 0 || /^mus_/.test(base)) key = 'undertale';
    else key = top;
    return key + '|' + base;
  }

  var dbPromise = null;
  function idb() {
    if (!dbPromise) {
      dbPromise = new Promise(function (res, rej) {
        var rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      });
    }
    return dbPromise;
  }

  function lookup(key) {
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(STORE, 'readonly');
        var rq = tx.objectStore(STORE).get(key);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { res(null); };
      });
    });
  }

  function audioKeyFromUrl(url) {
    try {
      var u = new URL(url, typeof location !== 'undefined' ? location.href : undefined);
      return keyForPath(u.pathname);
    } catch (e) { return null; }
  }

  function blobResponse(blob, path) {
    return new Response(blob, {
      status: 200,
      headers: { 'Content-Type': MIME[extOf(path)] || 'application/octet-stream' }
    });
  }

  var scriptUrl = typeof window === 'undefined'
    ? self.location.href
    : (document.currentScript && document.currentScript.src) || location.href;
  var originalFetch = (typeof window === 'undefined' ? self.fetch : window.fetch).bind(
    typeof window === 'undefined' ? self : window
  );
  var knownMusic;
  function removedMusicKeys() {
    if (!knownMusic) {
      var manifestUrl = new URL('music-manifest.json', scriptUrl).href;
      var fromNet = originalFetch(manifestUrl);
      var fromCache = typeof caches !== 'undefined'
        ? caches.match(manifestUrl).catch(function () { return null; })
        : Promise.resolve(null);
      knownMusic = fromNet.catch(function () { return fromCache; })
        .then(function (response) { if (!response || !response.ok) throw new Error('No music manifest'); return response.json(); })
        .then(function (manifest) {
          var keys = new Set();
          manifest.groups.forEach(function (group) {
            group.files.forEach(function (name) { keys.add(group.key + '|' + name); });
          });
          // Per-track silent stand-ins as long as the real song, so sections that follow
          // the music position (rhythm games, chases) play out instead of stalling.
          keys.silent = manifest.silent || {};
          return keys;
        }).catch(function () { return null; });
    }
    return knownMusic;
  }

  function silentUrlsFor(keys, key) {
    var urls = [];
    var secs = keys && keys.silent && keys.silent[key];
    if (secs) urls.push(new URL('silent/' + secs + '.ogg', scriptUrl).href);
    urls.push(new URL('silent-music.ogg', scriptUrl).href);
    return urls;
  }

  function firstOk(urls, fallback) {
    if (!urls.length) return Promise.resolve(fallback);
    return originalFetch(urls[0])
      .then(function (r) { return r.ok ? r : firstOk(urls.slice(1), fallback); })
      .catch(function () { return firstOk(urls.slice(1), fallback); });
  }

  function withSilentMusic(response, key, path) {
    if (response.status !== 404) return Promise.resolve(response);
    return removedMusicKeys().then(function (keys) {
      if (!keys || !keys.has(key)) return response;
      return firstOk(silentUrlsFor(keys, key), response);
    });
  }

  // offline path: a removed-music request whose network fetch threw should
  // still resolve to the silent stub (itself pinned in Cache Storage by the
  // launcher's download flow). Non-removed keys keep failing loudly.
  function silentIfRemoved(key, path) {
    var silentUrl = new URL('silent-music.ogg', scriptUrl).href;
    return removedMusicKeys().then(function (keys) {
      if (!keys || !keys.has(key)) throw new Error('network unavailable');
      var exact = silentUrlsFor(keys, key)[0];
      return caches.match(exact).then(function (hit) {
        return hit || caches.match(silentUrl);
      }).then(function (hit) {
        return hit || originalFetch(silentUrl);
      });
    });
  }

  if (typeof window === 'undefined') {
    /* ---------------- service worker mode ---------------- */
    self.addEventListener('install', function (ev) { self.skipWaiting(); });
    self.addEventListener('activate', function (ev) { ev.waitUntil(clients.claim()); });
    self.addEventListener('fetch', function (ev) {
      if (ev.request.method !== 'GET') return;
      var url;
      try { url = new URL(ev.request.url); } catch (e) { return; }
      if (url.origin !== location.origin) return;
      // Some ports build lazy import()/asset paths from location.pathname —
      // under /files/<port>/ that doubles to /files/<port>/files/<port>/...
      // Resolve the doubled prefix back to the real path before lookup.
      var eff = url;
      var m = /^\/files\/([^/]+)\/files\/\1\//.exec(eff.pathname);
      while (m) {
        eff = new URL('/files/' + m[1] + '/' + eff.pathname.slice(m[0].length) + eff.search, eff);
        m = /^\/files\/([^/]+)\/files\/\1\//.exec(eff.pathname);
      }
      var key;
      try { key = keyForPath(eff.pathname); } catch (e) { return; }
      if (!key) {
        // offline downloads live in Cache Storage (written by the launcher UI);
        // non-audio files just pass through to the cache or network
        ev.respondWith(
          caches.match(eff.href).then(function (hit) {
            return hit || fetch(eff.href);
          })
        );
        return;
      }
      ev.respondWith(
        lookup(key).then(function (blob) {
          if (blob) return blobResponse(blob, key);
          return caches.match(eff.href).then(function (hit) {
            if (hit) return hit;
            return fetch(eff.href)
              .then(function (response) { return withSilentMusic(response, key, eff.pathname); })
              .catch(function () { return silentIfRemoved(key, eff.pathname); });
          });
        }).catch(function () { return fetch(eff.href); })
      );
    });
    return;
  }

  /* ---------------- page mode ---------------- */
  if (!window.indexedDB) return;

  var OF = window.fetch;
  if (OF) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var key = url && audioKeyFromUrl(url);
      if (!key) return OF.apply(this, arguments);
      var self = this, args = arguments;
      return lookup(key).then(function (blob) {
        return blob ? blobResponse(blob, key)
          : OF.apply(self, args).then(function (response) {
            return withSilentMusic(response, key, new URL(url, location.href).pathname);
          });
      }).catch(function () { return OF.apply(self, args); });
    };
  }

  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function () {
    this.__mbu = arguments[1];
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var args = arguments;
    var key = xhr.__mbu && audioKeyFromUrl(xhr.__mbu);
    if (!key) return XS.apply(xhr, args);
    lookup(key).then(function (blob) {
      if (!blob) { XS.apply(xhr, args); return; }
      var finish = function (val) {
        try {
          Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
          Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
          Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true });
          if (xhr.responseType === '' || xhr.responseType === 'text') {
            Object.defineProperty(xhr, 'response', { value: val, configurable: true });
            Object.defineProperty(xhr, 'responseText', { value: val, configurable: true });
          } else {
            Object.defineProperty(xhr, 'response', { value: val, configurable: true });
          }
          Object.defineProperty(xhr, 'responseURL', { value: xhr.__mbu, configurable: true });
        } catch (e) {}
        try { xhr.dispatchEvent(new ProgressEvent('readystatechange')); } catch (e) {}
        try { xhr.dispatchEvent(new ProgressEvent('load')); } catch (e) {}
        try { xhr.dispatchEvent(new ProgressEvent('loadend')); } catch (e) {}
      };
      var rt = xhr.responseType;
      if (rt === 'blob') finish(blob);
      else if (rt === 'arraybuffer') blob.arrayBuffer().then(finish);
      else if (rt === 'json') blob.text().then(function (t) { try { finish(JSON.parse(t)); } catch (e) { finish(t); } });
      else blob.text().then(finish);
    }).catch(function () { XS.apply(xhr, args); });
  };

  /* Also self-register as a service worker so <audio>/media loads get
     covered when the page is served over http(s). */
  try {
    if ('serviceWorker' in navigator && document.currentScript) {
      navigator.serviceWorker.register(document.currentScript.src).catch(function () {});
    }
  } catch (e) {}
})();
