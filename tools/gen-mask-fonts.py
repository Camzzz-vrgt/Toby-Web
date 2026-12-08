"""Generate PUA-remapped 'mask' fonts for the single-file obfuscator.

For each source font we keep only ASCII printable glyphs, then add cmap
entries that point PUA codepoints at the same glyphs. Each ASCII char gets
ALIASES_PER_CHAR PUA aliases: cp = 0xE000 + (ord(c)-0x20)*ALIASES_PER_CHAR + k.

Output: tools/glyph-fonts.json  { "faces": { "<family>": "<woff2 b64>" } }
"""
import base64, io, json, sys
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options

import os.path
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALIASES_PER_CHAR = 3
PUA_BASE = 0xE000

FONTS = {
    "Monster Friend": "files/monster-friend-fore.woff2",
    "z3x": "files/font.otf",
    "Deltarune": "files/font.otf",  # no real Deltarune font ships - z3x stands in
}


def build_mask_font(path):
    font = TTFont(path)
    opt = Options()
    opt.name_IDs = []          # drop name table (no identifying metadata)
    opt.notdef_outline = True
    opt.recalc_bounds = True
    opt.drop_tables += ["DSIG", "GSUB", "GPOS", "kern"]
    opt.glyph_names = True     # keep glyph names so we can remap cmap reliably
    ascii_cps = [cp for cp in font.getBestCmap() if 0x20 <= cp <= 0x7E]
    ss = Subsetter(options=opt)
    ss.populate(unicodes=ascii_cps)
    ss.subset(font)
    # now add PUA cmap entries pointing at the same glyphs
    best = font.getBestCmap()
    glyph_order = font.getGlyphOrder()
    name_of = {cp: gname for cp, gname in best.items() if 0x20 <= cp <= 0x7E}
    pua_map = {}
    for cp, gname in name_of.items():
        idx = cp - 0x20
        for k in range(ALIASES_PER_CHAR):
            pua_map[PUA_BASE + idx * ALIASES_PER_CHAR + k] = gname
    # replace all cmaps with a single format-4/format-12 table covering ASCII + PUA
    full = dict(name_of)
    full.update(pua_map)
    from fontTools.ttLib.tables import _c_m_a_p
    cmap = _c_m_a_p.table__c_m_a_p()
    cmap.tableVersion = 0
    cmap.cmap = {}
    cmap.tables = []
    # format 12 subtable (covers >0xFFFF too, safe for everything)
    sub = _c_m_a_p.CmapSubtable.newSubtable(12)
    sub.platformID = 3
    sub.platEncID = 10
    sub.language = 0
    sub.cmap = full
    cmap.tables.append(sub)
    # format 4 for BMP-only viewers
    sub4 = _c_m_a_p.CmapSubtable.newSubtable(4)
    sub4.platformID = 3
    sub4.platEncID = 1
    sub4.language = 0
    sub4.cmap = full
    cmap.tables.append(sub4)
    font["cmap"] = cmap
    font.flavor = "woff2"
    buf = io.BytesIO()
    font.save(buf)
    return base64.b64encode(buf.getvalue()).decode()


def main():
    faces = {}
    for family, path in FONTS.items():
        faces[family] = build_mask_font(ROOT + "/" + path)
        print(family, "<-", path, len(faces[family]), "b64 chars")
    out = ROOT + "/tools/glyph-fonts.json"
    with open(out, "w") as f:
        json.dump({"aliasesPerChar": ALIASES_PER_CHAR, "puaBase": PUA_BASE, "faces": faces}, f)
    print("wrote", out)


if __name__ == "__main__":
    main()
