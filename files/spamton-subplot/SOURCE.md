# Original game and source

Spamton Subplot by SaRlow.
Original: https://sarlow.itch.io/spamton-subplot
Version: V3.5 (itch.io Windows upload 19300966, downloaded 2026-11).

GameMaker VM build (data.win FORM/GEN8, VM bytecode — not YYC). Ported to
the web with the GX/OperaGX-style Emscripten runner (runner.js /
runner.wasm / runner.data + index.js loader). game.unx is the unmodified
V3.5 data.win; audio_music.dat, font.otf, keybinds.txt and options.ini are
the unmodified shipped files.

Checksums (MD5):
- game.unx        b22204939719a7da9a8e97a0bcf7821c  (= V3.5 data.win)
- audio_music.dat d0720e5cfe6cc427d0e5f8e78a194632  (= V3.5 audio_music.dat)
- runner.wasm     f71a3a6a351db50641cec0b037fb7aa3
- runner.data     6e3351ac7125126022ae9608c7b095fa

The runner does not use SharedArrayBuffer/WASM threads, so no
cross-origin isolation is required; coi-serviceworker.js is kept
unregistered as a port marker.

Launcher adaptation: Toby Web, 2026-11. Added home-button and
mobile-controls includes; game content unchanged.
Characters and original DELTARUNE music belong to their respective creators.
