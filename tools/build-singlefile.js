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

// 1. Inject the CDN base so every relative URL resolves off GitHub.
html = html.replace(/<head>/i, `<head>\n  <base href="${CDN}">`);

// 2. Point the asset base at the CDN (+ the githack fallback for oversized files).
html = html.replace(
  'const FILES_BASE = "files/";',
  `const FILES_BASE = "${CDN}files/";\n    const LARGE_FILE_FALLBACK_BASE = "${FALLBACK}"`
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
console.log("oversize files:", oversize.length);
const remoteBody = fs.readFileSync(path.join(__dirname, "lrp-body.txt"), "utf8").replace(/\r\n/g, "\n").trimEnd().replace("__OVERSIZE_LIST__", JSON.stringify(oversize))

html = html.replace(
  "    async function loadRemotePage(url) {",
  "    async function loadRemotePage(url, assetBaseOverride) {"
);
html = html.replace("        window.location.assign(pageUrl);", remoteBody);

// 4. Remaining direct navigations go through the fetch loader too.
html = html.replace(/window\.location\.assign\(/g, "loadRemotePage(");

// 5. themes.html links would also navigate to a text/plain page; route them
//    through the fetch loader.
html = html.replace(
  /href="themes\.html"/g,
  'href="#" onclick="loadStandalonePage(FILES_BASE.replace(/files\/$/,\'\')+\'themes.html\');return false"'
);

if (!html.includes(CDN) || html.includes('window.location.assign(pageUrl)')) {
  throw new Error("transform incomplete");
}
fs.writeFileSync(path.join(ROOT, "tobywebsinglefile.html"), html);
console.log("wrote tobywebsinglefile.html", html.length, "bytes");
