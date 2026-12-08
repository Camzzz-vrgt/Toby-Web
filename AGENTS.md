# AGENTS.md — Toby Web

## What this is

Toby Web is a static, browser-based launcher for web ports of DELTARUNE, UNDERTALE, their mods, and fan games. No build system, no package manager, no automated test suite. Runtime files are committed/served directly.

## Deploy model

- The repo root IS the web root. `index.html` and `dltrn.html` are byte-identical launchers — keep them in sync.
- `tobywebsinglefile.html` is the downloadable launcher that pulls game assets from the GitHub CDN.
- GitHub repo (`Camzzz-vrgt/Toby-Web`) = file storage + the singlefile version. The live site is a Cloudflare R2 bucket (`toby-web`, served at toby.booksforschool.online).
- Site uploads: use `aws s3 cp <file> s3://toby-web/<key> --profile cloudflare-r2 --endpoint-url https://0653d26ef384c1a3a4252e507b9684ae.r2.cloudflarestorage.com --content-type <type>` (see `~/.aws/credentials`). Do NOT use `wrangler r2 object put` for site files — the wrangler OAuth account has a stale same-named `toby-web` bucket on a different account that does NOT serve the domain.
- After uploads, run `bash tools/purge-site-cache.sh [key ...]` (defaults to the HTML entry points) — the R2 custom-domain gateway caches by bare URL and serves stale pages for hours otherwise. Token lives in `~/.cf-toby-purge.env` (zone-scoped cache-purge token, not committed).
- NEVER push to GitHub or Cloudflare. Releases ship in big updates (1.1 is live; 1.2 is in development — tracked in `TODO.md`).
- The site is served as an **R2 custom domain** — do NOT route the hostname through a Worker. Workers are for `themes-api` (community themes), `dul-presence` (online counter), and `bugs-subdomain` (rewrites bugs.tobyweb.online root to the bug board; the rest passes through to R2) only; the account is on the free tier (100k req/day shared), and site asset traffic alone far exceeds that. `toby-web-site` exists but is intentionally unused.
- To bust stale asset copies after a deploy, bump `?v=` keys on changed files (ASSET_VERSION / launcher URL params) — there is no cache-purge access on the wrangler token.

## Layout

| Path | What it is |
|---|---|
| `index.html`, `dltrn.html`, `themes.html`, `tobywebsinglefile.html` | Site pages — served URLs, do not move or rename |
| `camzzz_deltarune_allbossessave.data` | Featured save, referenced by the launcher |
| `tobyweb.svg` | Site logo asset |
| `files/` | All runtime assets + every game port (`files/<short-lowercase-name>/`). Large — every path here is a public URL |
| `tools/` | Local dev scripts (gitignored): `local_server.py`, `smoke-port.js`, `probe-*.js`, `build-*.ps1`, UTMT `*.csx` scripts |
| `workers/presence-worker/` | Cloudflare presence counter (deployed separately) |
| `workers/themes-worker/` | Community themes API: D1 + private R2 + Turnstile + Discord OAuth |
| `docs/` | Dev docs: `OFFLINE_RUNTIME.md`, `developer-setup.txt` (contributor guide), `message.txt` (porting brief), `CODEX_PROJECT_CONTEXT.md` (historical Codex handoff — partly stale; trust current code) |
| `.tmp/` | All porting scratch. Source archives in here are load-bearing — TODO.md requires keeping exact mod sources for reproducible builds. Also holds `pw/` (local Playwright), `tools/xdelta`, `ports/` (port staging), `npm-cache` |
| `TODO.md` | Update 1.2 roadmap and verification queue — read it before porting work |

## Dev commands

- Serve the site: `start-local.bat` or `py -3 tools/local_server.py --port 2000` → http://127.0.0.1:2000
- Smoke-test a port startup: `node tools/smoke-port.js` (uses `.tmp/pw` Playwright)
- Theme API probes: `node tools/probe-theme-*.js`
- Offline asset audit: `py -3 tools/audit_offline.py`

## Hard rules

- Keep `index.html` and `dltrn.html` byte-identical.
- Never break paths under `files/` — they are public URLs on the live site.
- No runtime dependency on external hosts (GameBanana, jsDelivr, raw GitHub, etc.). Everything a game needs ships from `files/`.
- Keep individual Git objects under GitHub's 100 MB limit; split large files and reconstruct in the browser.
- Include `files/mobile-controls.js` in game runner pages (disabled by default).
- Record port provenance (source page, exact version, checksums) per the process in `TODO.md`.
- Do not commit `.tmp/`, `tools/`, worker state, or other dev scratch.

## Porting guidance (learned the hard way)

- Do NOT attempt ports of mobile-only game builds again — the user has explicitly asked to be told no. The ULB Clickteam mobile port burned ~8 hours on touch-layer stubs (Multiple Touch extension, on-screen button proxies) that a desktop audience never needed.
- Before committing to a port, verify the build is actually portable: GameMaker YYC builds have no VM bytecode (unrunnable by butterscotch — see the ULB Resurrection PC build); Clickteam `.ccn` needs the HTML5 runtime and any stubbed extensions implemented.
- Prefer the path of least resistance: official HTML5 builds > VM-format data.win on butterscotch > anything requiring a custom engine runtime.
- Ports requiring cross-origin isolation (SharedArrayBuffer, OPFS, WASM threads) must keep a detectable marker in their `index.html` so the single-file's `loadRemotePage` redirects them to the live site: `coi-serviceworker`, a `crossOriginIsolated` gate, `GODOT_THREADS_ENABLED = true`, or a COOP/COEP-injecting service worker. Detection lives in `tools/lrp-body.txt`. Ports that need a real document for other reasons (module scripts, huge runtime downloads, origin-scoped persistence) use the `SINGLEFILE_STANDALONE` comment marker — same redirect path, no isolation implied. `files/northernlight/` is the example.
- **Music policy ("Materia scrub")**: never ship DELTARUNE/UNDERTALE soundtrack recordings (Materia Collective) in a port. Strip them from `files/<game>/`, then register a group in `files/music-manifest.json` — `{key: <dir>, title, files: [basenames]}` — so `files/music-bridge.js` answers those requests with `files/silent-music.ogg` or the visitor's own Music Library import (IndexedDB `toby-music`). Keep SFX and the fangame's own compositions; a fangame mirroring its itch audio (e.g. northernlight's `mus/*.wav`) ships as-is. Where an engine hard-requires a valid file, ship a real silent asset — never invent a stub format without verifying the loader.
- At release/push time a port's deliverable is the **complete `files/<game>/` tree** — every file including 100 MB+ payloads (R2 has no per-object size limit; the 100 MB rule is only for git-tracked objects). Large ports stay git-untracked and upload via `aws s3 cp` (see deploy commands above). `files/offline-manifest.json` is regenerated with `py -3 tools/gen_offline_manifest.py` after adding or changing a port.

## Deploy + triage lessons (2026-12-06)

- The R2 custom-domain gateway can keep serving a **stale body for a bare URL** even after a successful zone purge (`cf-cache-status: DYNAMIC`, ETag header already new). After changing a shared script, check freshness with `curl -H 'Accept-Encoding: identity' <bare url> | md5sum`; if stale, bump the reference (`?v=`) in every page (`.tmp/triage/bump-*.py` pattern). Query-string URLs are fresh immediately.
- Upload many files with boto3 threads + ETag verify (`.tmp/triage/upload-list.py <list>`); never parallel `aws s3 cp`. Multipart (>8 MB) ETags never equal the md5 — compare sizes instead.
- Silent music stand-ins must match the **original track length**: DELTARUNE/UNDERTALE sections (Ch2 slide/waterfall, Ch3 rhythm games) follow `audio_sound_get_track_position`, so a 30 s stub softlocks them. Lengths live in `music-manifest.json` → `silent` (`key|file` → seconds), files in `files/silent/<seconds>.ogg`; the music bridge serves those on 404. Original lengths came from `toby-music-library.zip` (GoFile copy: https://gofile.io/d/Opd0vbc1).
- Shared page scripts: `mobile-controls.js` (Godot ignores key events with `repeat: true`), `home-button.js` (pause-menu fallback; "game closed itself → Reopen" detector for GameMaker `game_end()`).
- Whole-site boot sweep: `.tmp/pw/sweep404.js <pages.txt> <out.json>` (6 parallel, collects 404 audio + page errors). Probe tool: `.tmp/pw/mprobe.js <url> <prefix> <waitms> <actions-json|@file> [m|d]`.
- Single-file: regenerate with `node tools/build-singlefile.js` after launcher changes (never hand-edit `tobywebsinglefile.html`); it rebuilds the >20 MB OVERSIZE list (githack fallback). The single-file serves games from GitHub `@main` via jsDelivr, so fixes only reach it after a push; then purge changed html/js/json at `https://purge.jsdelivr.net/gh/Camzzz-vrgt/Toby-Web@main/<path>`. Test harness: `.tmp/pw/sftest4.js <fns.txt> <out.json> [m|d]` (set NOROUTE=1 for the real CDN; without it CDN requests are served from the local repo). jsDelivr returns intermittent 403s while files are uncached — retest serially before treating them as bugs.
- The purge token in `~/.cf-toby-purge.env` only covers booksforschool.online; purges of site.tobyweb.online do nothing (edge max-age 24h).

## User preferences

- When reporting a deploy of `tobywebsinglefile.html` (or anything the user can test), always include BOTH the live URL and the local copy location (`D:\Documents\GitHub\Toby-Web\tobywebsinglefile.html`).
