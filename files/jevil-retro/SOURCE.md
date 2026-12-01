# Original game and source

Jevil Retro Recreation by Lily Garcia / CherrySodaPop.
Original: https://cherrysodapop.itch.io/jevil-retro-recreation
Source: https://github.com/CherrySodaPop/Jevil-VGB
Game data and audio are unchanged from the author's published browser build
at itch.io HTML upload 6855337.
The Godot JavaScript runtime has one input compatibility change: keydown
and keyup listeners attach to window instead of only the canvas, so lost
canvas focus cannot swallow keyboard input. Runtime source: index.js.
Godot engine: https://godotengine.org/license/ (MIT license).
Characters and original DELTARUNE music belong to their respective creators.

Launcher adaptation follows the MIMIC765/Sekta Spamton NEO Retro Recreation
wrapper: separate Play button, fixed-size 510 x 288 player, pixel scaling,
fullscreen wrapper/F4 routing, master audio mute, sound startup handling,
and a 50% opacity port credit. Launcher sources: index.html and runner.html.
The pixel font has its own OFL license (FONT-LICENSE.txt).
