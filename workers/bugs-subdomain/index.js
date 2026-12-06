// Serves the toby-web R2 bucket on bugs.tobyweb.online, with the bare
// subdomain root (and /bugs/) mapped to the bug-board page instead of the
// launcher index. Everything else passes through to the bucket verbatim.
const CT = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", ico: "image/x-icon",
  ogg: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf",
  wasm: "application/wasm", mp4: "video/mp4", txt: "text/plain; charset=utf-8",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let key = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (key === "" || key === "bugs" || key === "bugs/") key = "bugs/index.html";
    else if (key.endsWith("/")) key += "index.html";
    const obj = await env.R2.get(key);
    if (!obj) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("etag", obj.httpEtag);
    if (!headers.has("content-type")) {
      const ext = key.split(".").pop().toLowerCase();
      headers.set("content-type", CT[ext] || "application/octet-stream");
    }
    return new Response(obj.body, { headers });
  },
};
