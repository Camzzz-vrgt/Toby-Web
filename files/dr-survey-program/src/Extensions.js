// Extension shims for ULB mobile Clickteam export (cc1).
// oiType - 32 = extension slot. ULB's registered extensions:
//   slot 0 (32): ListItems (List object)
//   slot 1 (33): Multiple Touch
//   slot 2 (34): Text Blitter / BlitterBox family (txtblt)
//   slot 3 (35): Easing Object
//   slot 4 (36): Ultimate Fullscreen
//   slot 5 (37): Clickteam Movement Controller
//   slot 6 (38): Android object
//   slot 7 (39): Layer object
//   slot 8 (40): Window Control
//   slot 9 (41): AndroidPlus
//   slot 10 (42): Screen scale
//   slot 11 (43): Perspective
//   slot 12 (44): File
//   slot 13 (45): Ini
//   slot 14 (46): Android Email
//   slot 17 (49): Platform Movement
//   slot 18 (50): Physics - Engine
//   slot 19 (51): Items
(function () {
    var EXT_DEBUG = !!window.__ulbDbg;
    var logged = {};

    function log(msg) {
        if (!EXT_DEBUG || !window.console) return;
        if (logged[msg]) return;
        logged[msg] = 1;
        console.log("[ext] " + msg);
    }
    function logOnce(tag, msg) {
        if (!EXT_DEBUG) return;
        if (logged[tag + msg]) return;
        logged[tag + msg] = 1;
        console.log("[ext:" + tag + "] " + msg);
    }

    function paramString(act, rhPtr, n) {
        try {
            return act.getParamExpString(rhPtr, n);
        } catch (e) {
            var p = act.evtParams && act.evtParams[n];
            return (p && p.string) || "";
        }
    }
    function paramInt(act, rhPtr, n) {
        try {
            return act.getParamExpression(rhPtr, n);
        } catch (e) {
            var p = act.evtParams && act.evtParams[n];
            return (p && p.value) || 0;
        }
    }

    // -- generic stub --------------------------------------------------------
    function StubImpl(name) { this.name = name; }
    StubImpl.prototype = {
        readData: function (file) {
            if (!window.__extDataDump) window.__extDataDump = {};
            try {
                var pos = file.getFilePointer();
                var end = Math.min(pos + 13000, pos + file.getLength());
                var hex = '';
                for (var p = pos; p < end; p++) { file.seek(p); hex += file.readAByte().toString(16).padStart(2, '0'); }
                file.seek(pos);
                window.__extDataDump[this.name + '@' + (this.ext && this.ext.ho ? this.ext.ho.hoOi : '?')] = hex;
            } catch (e) {}
        },
        action: function (num, act) { logOnce(this.name, "action " + num); },
        condition: function (num, cnd) { logOnce(this.name, "condition " + num); return false; },
        expression: function (num) { logOnce(this.name, "expression " + num); return 0; },
        handleRunObject: function () { return 0; },
        displayRunObject: function () {}
    };

    // -- Android object -----------------------------------------------------------
    // The export is Android-targeted; report the platform as present so mobile
    // gating works, and fake touch-capable answers.
    function activeTouches(app) {
        var n = 0;
        for (var i = 0; i < app.touchesID.length; i++)
            if (app.touchesID[i] != 0x69865358 /* CRunApp.TOUCHID_EMPTY */)
                n++;
        return n;
    }

    function AndroidImpl() { this.prevTouch = undefined; this.justPressed = false; }
    AndroidImpl.prototype = {
        handleRunObject: function () {
            var app = this.ext.ho.hoAdRunHeader.rhApp;
            var t = activeTouches(app);
            if (this.prevTouch === undefined) {
                // Seed on spawn: a touch already held when this object is
                // created (e.g. across a frame transition) is not a new press.
                this.prevTouch = t;
                return 0;
            }
            if (t > 0 && this.prevTouch == 0) {
                try {
                    this.justPressed = true;
                    if (!window.__ulbNoGen10) this.ext.ho.generateEvent(10, 0);
                    this.justPressed = false;
                } catch (e) { this.justPressed = false; }
                log("Android: touch event 10 fired");
            }
            this.prevTouch = t;
            return 0;
        },
        condition: function (num, cnd) {
            logOnce("Android", "condition " + num);
            if (window.__ulbExtCnd) console.log("[xc] Android cnd=" + num + " oi=" + this.ext.ho.hoOi);
            // Condition 10 is the "new touch" trigger: true only while the
            // generated event is being evaluated.
            if (num == 10) return this.justPressed;
            return activeTouches(this.ext.ho.hoAdRunHeader.rhApp) > 0;
        },
        action: function (num, act) { logOnce("Android", "action " + num); },
        expression: function (num) { logOnce("Android", "expression " + num); return 0; }
    };

    // -- Multiple Touch --------------------------------------------------------
    // Reports the app touch arrays back to the game's conditions/expressions.
    function MTouchImpl() {
        this.touchCount = 0;
        this.justPressed = false;
    }
    MTouchImpl.prototype = {
        createRunObject: function (file, cob, version) {
            var app = this.ext.ho.hoAdRunHeader.rhApp;
            this.app = app;
            app.addTouchCall(this);
            log("MultipleTouch created + registered for touch callbacks");
        },
        // CTouchExtension-style callbacks from the runtime
        touchStarted: function (touch) {
            if (!window.__mtouchFired) { window.__mtouchFired = 1; logOnce("MTouch", "touchStarted"); }
            try {
                this.justPressed = true;
                this.ext.ho.generateEvent(0, touch.identifier);
                this.justPressed = false;
            } catch (e) { this.justPressed = false; }
            return false;   // don't lock the touch
        },
        touchMoved: function (touch) { return false; },
        touchEnded: function (touch) {
            logOnce("MTouch", "touchEnded");
            return false;
        },
        condition: function (num, cnd) {
            logOnce("MTouch", "condition " + num);
            if (num == 0) return this.justPressed;
            return activeTouches(this.app) > 0;
        },
        action: function (num, act) { logOnce("MTouch", "action " + num); },
        expression: function (num) {
            logOnce("MTouch", "expression " + num);
            var app = this.app;
            if (!app) return 0;
            switch (num) {
                case 0: return activeTouches(app);
                case 1: return app.touchesX[0] || 0;
                case 2: return app.touchesY[0] || 0;
                case 3: return app.touchesX[1] || 0;
                case 4: return app.touchesY[1] || 0;
                case 5: return app.mouseX;
                case 6: return app.mouseY;
                default: return 0;
            }
        }
    };

    // -- txtblt (Text Blitter) -------------------------------------------------
    function readFixString(file, size) {
        var out = "";
        for (var i = 0; i < size; i++) {
            var b = file.readAByte();
            if (b < 10) { file.skipBytes(size - i - 1); break; }
            out += String.fromCharCode(b);
        }
        return out;
    }

    function TxtBltImpl() {
        this.text = "";
        this.charW = 16; this.charH = 32;
        this.spacingX = 0; this.spacingY = 0;
        this.charOffset = 0;
        this.imgW = 0; this.imgH = 0;
        this.xOff = 0; this.yOff = 0;
        this.flags = 0;
        this.imageHandle = -1;
        this.charmap = "";
        this.hAlign = 0; this.vAlign = 0;
        this.rectL = 0; this.rectT = 0; this.rectR = 0; this.rectB = 0;
        this.width = 0; this.height = 0;
        this.imgEl = null;
        this.hasData = false;
    }
    TxtBltImpl.prototype = {
        readData: function (file) {
            var base = file.getFilePointer();
            file.skipBytes(4);
            this.width = file.readAShort();
            this.height = file.readAShort();
            file.skipBytes(128);
            file.skipBytes(4);
            this.text = readFixString(file, 1024);
            file.skipBytes(256);
            this.transColor = file.readAColor();
            this.charW = file.readAInt();
            this.charH = file.readAInt();
            this.spacingX = file.readAInt();
            this.spacingY = file.readAInt();
            this.charOffset = file.readAInt() % 255;
            this.imgW = file.readAInt();
            this.imgH = file.readAInt();
            this.xOff = file.readAInt();
            this.yOff = file.readAInt();
            this.flags = file.readAInt();
            this.tabWidth = file.readAInt();
            this.imageHandle = file.readAShort();
            this.charmap = readFixString(file, 256);
            file.skipBytes(256);
            file.skipBytes(4096);
            file.skipBytes(1024);
            file.skipBytes(2);
            this.rectL = file.readAInt();
            this.rectT = file.readAInt();
            this.rectR = file.readAInt();
            this.rectB = file.readAInt();
            this.hAlign = file.readAInt();
            this.vAlign = file.readAInt();
            file.skipBytes(4);
            this.animType = file.readAByte();
            this.hasData = true;
            log("txtblt data: w=" + this.width + " h=" + this.height + " cw=" + this.charW + " ch=" + this.charH + " img=" + this.imageHandle + " text=" + this.text.slice(0, 40));
        },
        glyphIndex: function (c) {
            return this.charmap.indexOf(c) + this.charOffset;
        },
        enumImages: function (bank) {
            if (this.imageHandle > 0) bank.setToLoad(this.imageHandle);
        },
        displayRunObject: function (context, xDraw, yDraw) {
            var ext = this.ext, ho = ext.ho;
            if (this.imgEl == null && this.imageHandle >= 0) {
                try {
                    var im = ext.rh.rhApp.imageBank.getImageFromHandle(this.imageHandle);
                    if (im && im.img) { this.imgEl = im.img; }
                    else {
                        var h = ("000" + this.imageHandle).slice(-4);
                        this.imgEl = new Image();
                        this.imgEl.src = ext.rh.rhApp.resources + "M" + h + ".png";
                    }
                } catch (e) { this.imageHandle = -1; }
            }
            var iw = this.imgEl ? (this.imgEl.naturalWidth || this.imgEl.width) : 0;
            var ih = this.imgEl ? (this.imgEl.naturalHeight || this.imgEl.height) : 0;
            if (!this.text || !iw || !ih || (this.imgEl.complete === false) ||
                this.charW <= 0 || this.charH <= 0) return;
            var ctx = context._context || context;
            ctx.save();
            var imgEl = this.imgEl;
            var cols = Math.max(1, Math.floor((this.imgW || iw) / this.charW));
            var x0 = xDraw + ho.hoX - ext.rh.rhWindowX + (ext.pLayer ? ext.pLayer.x : 0) + this.xOff;
            var y0 = yDraw + ho.hoY - ext.rh.rhWindowY + (ext.pLayer ? ext.pLayer.y : 0) + this.yOff;
            var advX = this.charW + this.spacingX;
            var advY = this.charH + this.spacingY;
            var boxW = this.width || 800, boxH = this.height || 480;
            var lines = this.text.split("\r\n");
            var lh;
            if (this.vAlign == 1) lh = Math.floor((boxH - lines.length * advY) / 2);
            else if (this.vAlign == 2) lh = boxH - lines.length * advY;
            else lh = 0;
            for (var li = 0; li < lines.length; li++) {
                var line = lines[li];
                var lx;
                if (this.hAlign == 1) lx = x0 + Math.floor((boxW - line.length * advX) / 2);
                else if (this.hAlign == 2) lx = x0 + boxW - line.length * advX;
                else lx = x0;
                var ly = y0 + lh + li * advY;
                for (var ci = 0; ci < line.length; ci++) {
                    var gi = this.glyphIndex(line.charAt(ci));
                    if (gi >= 0 && gi < 256) {
                        var sx = (gi % cols) * this.charW;
                        var sy = Math.floor(gi / cols) * this.charH;
                        if (sx + this.charW <= iw && sy + this.charH <= ih) {
                            try {
                                ctx.drawImage(imgEl, sx, sy, this.charW, this.charH,
                                    lx, ly, this.charW, this.charH);
                            } catch (e) {}
                        }
                    }
                    lx += advX;
                }
            }
            ctx.restore();
        },
        condition: function (num, cnd) {
            logOnce("txtblt", "condition " + num);
            return false;
        },
        action: function (num, act) {
            logOnce("txtblt", "action " + num);
            var rh = this.ext.rh;
            switch (num) {
                case 0: this.text = paramString(act, rh, 0); break;       // set_text
                case 4: this.charW = paramInt(act, rh, 0); break;
                case 5: this.charH = paramInt(act, rh, 0); break;
                case 6: this.charOffset = paramInt(act, rh, 0) % 255; break;
                case 7: this.charmap = paramString(act, rh, 0); break;
                case 13: break;                                           // load
                case 17: this.xOff = paramInt(act, rh, 0); break;
                case 18: this.yOff = paramInt(act, rh, 0); break;
                case 19: break;                                           // transparent
                case 36: this.hAlign = paramInt(act, rh, 0); break;
                case 37: this.vAlign = paramInt(act, rh, 0); break;
                case 42: this.xOff = paramInt(act, rh, 0); break;
                case 43: this.yOff = paramInt(act, rh, 0); break;
                case 44: this.spacingX = paramInt(act, rh, 0); break;
                case 45: this.spacingY = paramInt(act, rh, 0); break;
                case 49: this.text += paramString(act, rh, 0); break;     // append_text
                case 58: this.width = paramInt(act, rh, 0); break;
                case 59: this.height = paramInt(act, rh, 0); break;
                default:
                    // try image-handle-ish actions: log param
                    try { logOnce("txtblt", "action " + num + " p0=" + paramInt(act, rh, 0)); } catch (e) {}
                    break;
            }
        },
        expression: function (num) {
            logOnce("txtblt", "expression " + num);
            switch (num) {
                case 0: return this.text;
                case 1: return this.charW;
                case 2: return this.charH;
                case 4: return this.charmap;
                case 5: return this.imgW;
                case 6: return this.imgH;
                case 9: return this.hAlign;
                case 10: return this.vAlign;
                case 16: return this.yOff;
                case 17: return this.spacingX;
                case 18: return this.spacingY;
                case 21: return this.width;
                case 22: return this.height;
                case 32: return this.text.split("\r\n").length;
                case 34: return this.xOff;
                case 35: return this.yOff;
                case 37: return this.animType || 0;
            }
            return 0;
        }
    };

    // -- kcini (Ini++ style) ---------------------------------------------------
    // Desktop slot 10. File contents live in a shared per-name store seeded
    // from the shipped Data.ini; writes persist to localStorage so save data
    // survives sessions like the desktop build's Data.ini writes.
    var INI_SEED = {};
    var iniStore = {};

    function iniParse(text) {
        var data = {};
        var group = "";
        var lines = String(text).split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line || line.charAt(0) == ";") continue;
            var m = line.match(/^\[(.*)\]$/);
            if (m) { group = m[1]; continue; }
            var eq = line.indexOf("=");
            if (eq < 0) continue;
            data[group.toLowerCase() + "." + line.substring(0, eq).trim().toLowerCase()] =
                line.substring(eq + 1).trim();
        }
        return data;
    }
    function iniSerialize(data) {
        var groups = {};
        var order = [];
        for (var k in data) {
            var dot = k.indexOf(".");
            var g = k.substring(0, dot), item = k.substring(dot + 1);
            if (!groups[g]) { groups[g] = []; order.push(g); }
            groups[g].push(item + "=" + data[k]);
        }
        var out = "";
        for (var i = 0; i < order.length; i++)
            out += "[" + order[i] + "]\n" + groups[order[i]].join("\n") + "\n";
        return out;
    }
    function iniData(name) {
        name = String(name || "Data.ini").toLowerCase();
        if (!iniStore[name]) {
            var text = null;
            try { text = localStorage.getItem("survey-ini:" + name); } catch (e) {}
            if (text == null) text = INI_SEED[name] || "";
            iniStore[name] = iniParse(text);
        }
        return iniStore[name];
    }
    function iniPersist(name) {
        name = String(name || "Data.ini").toLowerCase();
        try { localStorage.setItem("survey-ini:" + name, iniSerialize(iniStore[name] || {})); } catch (e) {}
    }
    // ULB's single-argument ini calls reference items without a group; resolve
    // bare keys first, then any group's "<group>.<item>" entry.
    function iniKey(file, key) {
        var d = iniData(file);
        var k = String(key).toLowerCase();
        if (d[k] != null) return k;
        var suf = "." + k;
        for (var p in d) {
            if (p.length > suf.length && p.slice(-suf.length) === suf) return p;
        }
        return k;
    }
    function iniGet(file, key) {
        var d = iniData(file);
        var v = d[iniKey(file, key)];
        return v == null ? "" : v;
    }
    function iniSet(file, key, value) {
        var d = iniData(file);
        d[iniKey(file, key)] = String(value);
        iniPersist(file);
    }

    function KcIniImpl() {
        this.curFile = "Data.ini";
        iniData(this.curFile);
    }
    KcIniImpl.prototype = {
        action: function (num, act) {
            var rh = this.ext.ho.hoAdRunHeader;
            var f, g, it, v;
            switch (num) {   // num = raw event code - EVENTS_EXTBASE(80)
                case 6:    // 86: set current file
                    f = paramString(act, rh, 0);
                    if (f) { this.curFile = f; iniData(f); }
                    break;
                case 8:    // 88: write value (group, item, expr)
                    g = paramString(act, rh, 0); it = paramString(act, rh, 1);
                    v = paramInt(act, rh, 2);
                    iniData(this.curFile)[g.toLowerCase() + "." + it.toLowerCase()] = String(v);
                    iniPersist(this.curFile);
                    break;
                case 10:   // 90: write string (group, item, string)
                    g = paramString(act, rh, 0); it = paramString(act, rh, 1);
                    v = paramString(act, rh, 2);
                    iniData(this.curFile)[g.toLowerCase() + "." + it.toLowerCase()] = v;
                    iniPersist(this.curFile);
                    break;
                case 7: {  // 87:26 — write item (key, value); ULB uses this before frame jumps
                    var k7 = paramString(act, rh, 0);
                    var v7;
                    try { v7 = rh.get_EventExpressionAny(act.evtParams[1]); }
                    catch (e) { v7 = paramInt(act, rh, 1); }
                    if (EXT_DEBUG) console.log("[ini] write7 " + k7 + "=" + v7);
                    iniSet(this.curFile, k7, v7);
                    break;
                }
                default:
                    logOnce("kcini", "action " + num);
                    break;
            }
        },
        condition: function (num, cnd) {
            var rh = this.ext.ho.hoAdRunHeader;
            if (num == -168) {   // serialized 5701670 — compare ini item to value
                var key = paramString(cnd, rh, 0);
                var p1 = cnd.evtParams[1];
                var rhs = 0;
                try { rhs = rh.get_EventExpressionAny(p1); } catch (e) { rhs = (p1 && p1.value) || 0; }
                var v = iniGet(this.curFile, key);
                var vn = parseFloat(v);
                if (!isNaN(vn)) v = vn;
                return CRun.compareTo(v, rhs, p1 && p1.comparaison != null ? p1.comparaison : 0);
            }
            logOnce("kcini", "condition " + num);
            return false;
        },
        expression: function (num) {
            var rh = this.ext.ho.hoAdRunHeader;
            if (num == 2) {   // raw 82 — read item by key (single string arg)
                rh.rh4CurToken++;
                var key2 = rh.getExpression();
                var v2 = iniGet(this.curFile, key2);
                var n2 = parseFloat(v2);
                return isNaN(n2) ? v2 : n2;
            }
            if (num == 3 || num == 5) {   // raw 83: read value, raw 85: read string
                rh.rh4CurToken++;
                var group = rh.getExpression();
                rh.rh4CurToken++;
                var item = rh.getExpression();
                var v = iniData(this.curFile)[String(group).toLowerCase() + "." + String(item).toLowerCase()];
                if (v == null) v = iniGet(this.curFile, item);
                return num == 3 ? (parseInt(v, 10) || 0) : v;
            }
            logOnce("kcini", "expression " + num);
            return 0;
        },
        handleRunObject: function () { return 0; },
        displayRunObject: function () {}
    };

    // -- List object -------------------------------------------------------------
    function ListImpl() {
        this.items = [];
        this.selIndex = -1;
        this.visible = true;
    }
    ListImpl.prototype = {
        addSprite: function () {},
        condition: function (num, cnd) {
            logOnce("List", "condition " + num);
            switch (num) {
                case 0: return this.visible;
                case 1: return !this.visible;
                case 5: return this.selIndex >= 0;
            }
            return false;
        },
        action: function (num, act) {
            logOnce("List", "action " + num);
            var rh = this.ext.rh;
            switch (num) {
                case 0: this.items.push(paramString(act, rh, 0)); break;          // add line
                case 3: this.selIndex = paramInt(act, rh, 0); break;              // select
                case 4: this.items = []; this.selIndex = -1; break;               // reset
                case 15: this.visible = true; break;                              // show
                case 16: this.visible = false; break;                             // hide
            }
        },
        expression: function (num) {
            logOnce("List", "expression " + num);
            switch (num) {
                case 0: return this.items[this.selIndex] || "";
                case 1: return this.selIndex;
                case 2: return this.items.length;
                case 7: return this.selIndex + 1;
            }
            return 0;
        },
        displayRunObject: function () {},
        handleRunObject: function () { return 0; }
    };

    var SLOTS = {};
    function slot(i, name, C) { SLOTS[i] = { name: name, cls: C }; }
    // DR:SURVEY PROGRAM extension slots — keyed by raw oiType-32, NOT the
    // 0x2234 list order. Verified against the app's OI table (object names):
    //   t32 kcwctrl, t34 ultimatefullscreen, t35 Layer, t36 ctrlx,
    //   t37 CharImage (Box Font/Name/Data/Time objects), t38 kclist
    //   (ValueNames/FriendList/Desspos), t39 kcini, t40 parser, t41 DRPC,
    //   t42 Easing, t43 Perspective, t48 KcCursor. Types 33/44-47 unused.
    slot(0,  "kcwctrl",            StubImpl);
    slot(2,  "ultimatefullscreen", StubImpl);
    slot(3,  "Layer",              StubImpl);
    slot(4,  "ctrlx",              StubImpl);
    slot(5,  "CharImage",          CharImageImpl);
    slot(6,  "kclist",             ListImpl);
    slot(7,  "kcini",              KcIniImpl);
    slot(8,  "parser",             StubImpl);
    slot(9,  "DRPC",               StubImpl);
    slot(10, "Easing",             EasingImpl);
    slot(11, "Perspective",        PerspectiveImpl);
    slot(16, "KcCursor",           StubImpl);
    // -- kcedit (Edit Box) ------------------------------------------------------
    // ULB uses it as the name-entry text store: expr 0 = current text,
    // action 4 = set text (name screen appends letters via setText(text+"X")).
    function KcEditImpl() { this.text = ""; }
    KcEditImpl.prototype = {
        action: function (num, act) {
            var rh = this.ext.ho.hoAdRunHeader;
            switch (num) {
                case 4: this.text = paramString(act, rh, 0); break;
                case 0: this.text += paramString(act, rh, 0); break;
                case 1: this.text = ""; break;
                default: logOnce("kcedit", "action " + num); break;
            }
        },
        expression: function (num) {
            switch (num) {
                case 0: return this.text;
                case 1: return this.text.length;
                default: logOnce("kcedit", "expression " + num); return 0;
            }
        },
        handleRunObject: function () { return 0; },
        displayRunObject: function () {}
    };
    // -- CharImage ------------------------------------------------------------
    // Bitmap-font text object. Edit data (12532B record):
    //   +0 u32 boxW, +4 u32 boxH, +8 LOGFONT(60), +68..87 flags
    //   +88 NUL-term text1, then text2, then zero-pad
    //   +3164 u32 flag, +3168 charmap[128], +3296 u32 count,
    //   +3300 u32, +3304 u32, +3308 i16[count] image handles,
    //   (later: per-glyph dim records, "Default" anim name, color table)
    function CharImageImpl() {
        this.text = "";
        this.text2 = "";
        this.charmap = "";
        this.handles = null;
        this.boxW = 0; this.boxH = 0;
        this.lineH = 0;
        this.hasData = false;
    }
    CharImageImpl.prototype = {
        readData: function (file) {
            var base = file.getFilePointer();
            this._raw = file.ccfBytes.substr(base, file.getLength());
            this.boxW = file.readAInt();
            this.boxH = file.readAInt();
            file.skipBytes(72);                        // LOGFONT + flags
            this.boxW2 = file.readAInt();
            this.boxH2 = file.readAInt();
            var texts = [];
            for (var t = 0; t < 8; t++) {
                var s = "";
                for (;;) {
                    var b = file.readAByte();
                    if (b === 0) break;
                    s += String.fromCharCode(b);
                }
                // stop when the rest of the text area is just zeros
                var probe = file.getFilePointer();
                var onlyZero = true;
                for (var q = probe; q < Math.min(probe + 64, base + file.getLength()); q++) {
                    file.seek(q);
                    if (file.readAByte() !== 0) { onlyZero = false; break; }
                }
                file.seek(probe);
                texts.push(s);
                if (onlyZero) break;
            }
            this.text = texts[0] || "";
            this.text2 = texts[1] || "";
            // locate the charmap by its ASCII signature
            var cmOff = -1;
            for (var p = base + 88; p < base + file.getLength() - 8; p++) {
                file.seek(p);
                if (file.readAByte() === 0x20 && file.readAByte() === 0x21 &&
                    file.readAByte() === 0x22 && file.readAByte() === 0x23 &&
                    file.readAByte() === 0x24) { cmOff = p; break; }
            }
            if (cmOff < 0) { file.seek(base + file.getLength()); return; }
            file.seek(cmOff + 128);
            var count = file.readAInt();
            file.skipBytes(8);
            this.handles = new Int16Array(Math.min(count, 256));
            for (var i = 0; i < this.handles.length; i++)
                this.handles[i] = file.readShort();
            file.seek(cmOff);
            var cm = "";
            for (var c = 0; c < count && c < 128; c++) {
                var ch = file.readAByte();
                cm += String.fromCharCode(ch);
            }
            this.charmap = cm;
            file.seek(base + file.getLength());
            this.hasData = true;
            log("CharImage data: box=" + this.boxW + "x" + this.boxH +
                " text1=\"" + this.text.slice(0, 30) + "\" count=" + count +
                " cmLen=" + cm.length);
        },
        enumImages: function (bank) {
            if (!this.handles) return;
            for (var i = 0; i < this.handles.length; i++)
                if (this.handles[i] > 0) bank.setToLoad(this.handles[i] + 1);
        },
        glyphFor: function (c) {
            var i = this.charmap.indexOf(c);
            if (i < 0 || !this.handles || i >= this.handles.length) return null;
            var h = this.handles[i];
            if (h <= 0) return null;
            try {
                // stored handles are 1 below the real bank handle for this
                // game's glyph range (space stores -1 and stays blank)
                var im = this.ext.rh.rhApp.imageBank.getImageFromHandle(h + 1);
                if (im && im.img) return im.img;
            } catch (e) {}
            return null;
        },
        drawLine: function (ctx, str, x0, y0) {
            var x = x0, maxH = 0;
            for (var i = 0; i < str.length; i++) {
                var g = this.glyphFor(str.charAt(i));
                if (g) {
                    var w = g.width || g.naturalWidth || 0;
                    var h = g.height || g.naturalHeight || 0;
                    if (w && h) {
                        try { ctx.drawImage(g, x, y0); } catch (e) {}
                        if (h > maxH) maxH = h;
                        x += w;
                        continue;
                    }
                }
                x += 8;
            }
            return maxH;
        },
        displayRunObject: function (context, xDraw, yDraw) {
            if (!this.hasData) return;
            var ext = this.ext, ho = ext.ho;
            var ctx = context._context || context;
            ctx.save();
            var x0 = xDraw + ho.hoX - ext.rh.rhWindowX + (ext.pLayer ? ext.pLayer.x : 0);
            var y0 = yDraw + ho.hoY - ext.rh.rhWindowY + (ext.pLayer ? ext.pLayer.y : 0);
            var lineH = this.lineH || (this.boxH || 27);
            var lines = this.text.split("\r\n");
            for (var li = 0; li < lines.length; li++) {
                var lh = this.drawLine(ctx, lines[li], x0, y0 + li * lineH);
                if (lh > 0 && !this.lineH) lineH = lh;
            }
            ctx.restore();
        },
        action: function (num, act) {
            var rh = this.ext.ho.hoAdRunHeader;
            switch (num) {
                // ext action codes arrive already shifted by EVENTS_EXTBASE:
                // event code (80<<16)|0x25 => num 0 = "Set text"
                case 0: this.text = paramString(act, rh, 0); break;
                default: logOnce("CharImage", "action " + num); break;
            }
        },
        condition: function (num, cnd) {
            // observed: name-entry "confirm" gates on this ext condition against
            // oi225; treat as "has text" so Done can't save an empty name
            logOnce("CharImage", "condition " + num);
            return (this.text || "").length > 0;
        },
        expression: function (num) {
            // observed: expression 2 = current text (used by Len(), Left$() and
            // string concat when appending typed letters)
            if (num !== 2) logOnce("CharImage", "expression " + num);
            return this.text || "";
        },
        handleRunObject: function () { return 0; }
    };
    // -- Viewport -------------------------------------------------------------
    // ULB:Renewed renders the whole fake-OS screen through a Perspective-warped
    // quad: the "virtual screen" lives at frame coords 0-640x0-480 and the
    // desktop build blits it into the Borderview object's rect (160,30,640,480)
    // with a slight CRT tilt, while opaque "hide" covers mask the raw unwarped
    // draws underneath. Flat approximation: at layer-6 draw time (after all
    // content layers painted) copy the virtual-screen rect of the main canvas
    // into the Borderview rect. Content inside the quad then shows the FULL
    // virtual screen — Start button, leftmost icons and all — instead of the
    // clipped right 75% that raw draws alone would show.
    function ViewportImpl() {
        this.rect = { x: 160, y: 30, w: 640, h: 480 };
        this.srcRect = { x: 0, y: 0, w: 640, h: 480 };
    }
    ViewportImpl.prototype = {
        readData: function (file) {
            try {
                var x = file.readAInt(), y = file.readAInt();
                var w = file.readAInt(), h = file.readAInt();
                if (w > 0 && h > 0 && w <= 2000 && h <= 2000) {
                    this.rect = { x: x, y: y, w: w, h: h };
                }
            } catch (e) {}
        },
        action: function (num, act) {
            var rh = this.ext.rh;
            switch (num) {
                case 0: break;
                case 1: this.rect.x = paramInt(act, rh, 0); break;
                case 2: this.rect.y = paramInt(act, rh, 0); break;
                case 3:
                    this.rect.w = paramInt(act, rh, 0);
                    this.rect.h = paramInt(act, rh, 1);
                    break;
                case 38:
                    this.srcRect.x = paramInt(act, rh, 0);
                    this.srcRect.y = paramInt(act, rh, 1);
                    break;
                default: logOnce("Viewport", "action " + num); break;
            }
        },
        displayRunObject: function (context, xDraw, yDraw) {
            var rh = this.ext.ho.hoAdRunHeader;
            var app = rh.rhApp;
            var canvas = app.canvas || document.getElementById("MMFCanvas");
            if (!canvas) return;
            var ctx = context && context._context ? context._context : context;
            if (!ctx || !ctx.drawImage) return;
            var s = this.srcRect, r = this.rect;
            var sx = Math.max(0, s.x), sy = Math.max(0, s.y);
            var sw = Math.min(s.w, canvas.width - sx), sh = Math.min(s.h, canvas.height - sy);
            if (sw <= 0 || sh <= 0 || r.w <= 0 || r.h <= 0) return;
            // draw state leaks in from the previously drawn sprite's ink effect
            // (globalAlpha was observed at 0 -> blit fully transparent); own it
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = "source-over";
            if (ctx.filter !== undefined) ctx.filter = "none";
            try {
                ctx.drawImage(canvas, sx, sy, sw, sh,
                    xDraw + this.ext.ho.hoX - rh.rhWindowX,
                    yDraw + this.ext.ho.hoY - rh.rhWindowY,
                    r.w, r.h);
            } catch (e) {}
            ctx.restore();
        },
        condition: function (num, cnd) { logOnce("Viewport", "condition " + num); return false; },
        expression: function (num) { logOnce("Viewport", "expression " + num); return 0; },
        handleRunObject: function () { return 0; }
    };

    // -- Perspective --------------------------------------------------------
    // The desktop build applies a slight 3D tilt to the frame via the
    // Perspective extension, which blits the rendered scene into a surface
    // object's image every frame. Without it the surface sprites stay on
    // their authored (white) frames and cover the screen. This shim copies
    // the game canvas into any surface object the game attaches, which
    // renders the scene flat (no warp) but correct.
    function PerspectiveImpl() { this.surfaces = {}; }
    PerspectiveImpl.prototype = {
        action: function (num, act) {
            var eps = (act.evtParams || []).map(function (e) {
                if (!e) return "null";
                var keys = [];
                for (var k in e) if (e[k] !== undefined && typeof e[k] != "function") keys.push(k + "=" + e[k]);
                return "{" + keys.join(",") + "}";
            });
            logOnce("Perspective", "action " + num + " " + eps.join(" | "));
            for (var i = 0; i < (act.evtParams || []).length; i++) {
                var e = act.evtParams[i];
                if (e && e.oi !== undefined && e.oi >= 0)
                    this.surfaces[e.oi] = true;
            }
        },
        handleRunObject: function () {
            var rh = this.ext.ho.hoAdRunHeader;
            var app = rh.rhApp;
            var canvas = app.canvas || (app.mainSprite && app.mainSprite.canvas) || document.getElementById("MMFCanvas");
            if (!canvas) return 0;
            for (var n = 0; n < rh.rhNObjects; n++) {
                var ho = rh.rhObjectList[n];
                if (!ho || !this.surfaces[ho.hoOi]) continue;
                var img = ho.roc && app.imageBank.getImageFromHandle(ho.roc.rcImage);
                if (img && img.img && img.img.getContext) {
                    try {
                        var g = img.img.getContext("2d");
                        g.globalCompositeOperation = "source-over";
                        g.globalAlpha = 1.0;
                        g.clearRect(0, 0, img.width, img.height);
                        g.drawImage(canvas, 0, 0, img.width, img.height);
                    } catch (e) {}
                }
            }
            return 0;
        },
        condition: function (num, cnd) { logOnce("Perspective", "condition " + num); return false; },
        expression: function (num) { logOnce("Perspective", "expression " + num); return 0; },
        displayRunObject: function () {}
    };

    // Andos' Easing Object: action 0 sets up a single-axis tween on a target
    // object: (PARAM_OBJECT target, PARAM_EXTENSION spec1, expr from, expr to,
    // PARAM_EXTENSION spec2, expr duration-ms). The spec blob holds two
    // 4-short recs at +8 and +17 shorts: (flag1, flag2, 10, value); flag1=-1
    // means literal, flag1=2 references a property of an object; flag2 1 vs 11
    // distinguishes X from Y axis in ULB's data.
    function EasingImpl() { this.tweens = []; }
    EasingImpl.prototype = {
        action: function (num, act) {
            var rh = this.ext.rh;
            var eps = act.evtParams || [];
            // ULB uses action 0 and action 80 with the same 6-param layout:
            // (PARAM_OBJECT target, PARAM_EXTENSION spec, expr from, expr to,
            // PARAM_EXTENSION spec, expr duration-ms). The num selects the
            // easing curve; a single ease-out curve is a fine approximation.
            if ((num !== 0 && num !== 80) || eps.length < 6) { logOnce("Easing", "action " + num); return; }
            var p0 = eps[0];
            if (p0.oi === undefined) return;
            var axis = 'y';
            var specOff = eps[1].data;
            if (specOff) {
                var file = this.ext.ho.hoAdRunHeader.rhApp.file;
                var cur = file.getFilePointer();
                file.seek(specOff);
                var recA = [8, 9, 11].map(o => { file.seek(specOff + o * 2); return file.readAShort(); });
                var recB = [18, 19, 21].map(o => { file.seek(specOff + o * 2); return file.readAShort(); });
                file.seek(cur);
                // flag2 11 = Y, 1 = X on the object-reference rec; prefer whichever appears
                if (recA[0] != 0xFFFF && recA[1] == 11) axis = 'y';
                else if (recB[0] != 0xFFFF && recB[1] == 11) axis = 'y';
                else if (recA[0] != 0xFFFF && recA[1] == 1) axis = 'x';
                else if (recB[0] != 0xFFFF && recB[1] == 1) axis = 'x';
            }
            var from = 0, to = 0, dur = 1000;
            try { from = act.getParamExpression(rh, 2); } catch (e) {}
            try { to = act.getParamExpression(rh, 3); } catch (e) {}
            try { dur = act.getParamExpression(rh, 5); } catch (e) {}
            if (!(dur > 0)) dur = 1000;
            this.tweens.push({ oi: p0.oi, axis: axis, from: from, to: to, dur: dur, t: 0 });
            logOnce("Easing", "setup " + p0.oi + " " + axis + " " + from + "->" + to + " " + dur + "ms");
        },
        handleRunObject: function () {
            if (this.tweens.length == 0) return 0;
            var rh = this.ext.rh;
            var app = rh.rhApp;
            var dt = 20;   // per-tick approx ms
            for (var i = this.tweens.length - 1; i >= 0; i--) {
                var tw = this.tweens[i];
                tw.t += dt;
                var k = Math.min(1, tw.t / tw.dur);
                // ease-out cubic for a natural slide-in
                var e = 1 - Math.pow(1 - k, 3);
                var v = tw.from + (tw.to - tw.from) * e;
                // apply to every live object with this OI
                for (var n = 0; n < rh.rhNObjects; n++) {
                    var ho = rh.rhObjectList[n];
                    if (ho && ho.hoOi == tw.oi) {
                        if (tw.axis == 'y') ho.hoY = v; else ho.hoX = v;
                        if (ho.roc) ho.roc.rcChanged = true;
                    }
                }
                if (k >= 1) {
                    this.tweens.splice(i, 1);
                }
            }
            return 0;
        },
        condition: function (num, cnd) { logOnce("Easing", "condition " + num); return false; },
        expression: function (num) { logOnce("Easing", "expression " + num); return 0; },
        displayRunObject: function () {}
    };


    window.BttExt = {
        log: log,
        create: function (slotNum, ext, file, cob, version) {
            var s = SLOTS[slotNum];
            var impl;
            if (!s) {
                impl = new StubImpl("slot" + slotNum);
            } else {
                impl = s.cls === StubImpl ? new StubImpl(s.name) : new s.cls();
                impl.name = s.name;
            }
            impl.ext = ext;
            impl.file = file;
            impl.cob = cob;
            log("create slot " + slotNum + " -> " + impl.name);
            if (!window.__extFileLog) window.__extFileLog = [];
            try {
                var rec = { slot: slotNum, name: impl.name, hasFile: !!file, len: (file && file.getLength) ? file.getLength() : -1, ptr: (file && file.getFilePointer) ? file.getFilePointer() : -1 };
                window.__extFileLog.push(rec);
            } catch (e) {}
            if (impl.readData && file && file.getLength && file.getLength() > 100) {
                try { impl.readData(file); }
                catch (e) { console.log("[ext] " + impl.name + " init data parse failed: " + e); }
            }
            if (impl.createRunObject) {
                try { impl.createRunObject(file, cob, version); } catch (e) {}
            }
            return impl;
        },
        // Called from COI.enumElements for extension objects: parse the
        // extension's edit-data blob and mark any referenced image handles
        // so the frame's image-bank load includes them.
        enumData: function (slotNum, file, bank) {
            var s = SLOTS[slotNum];
            if (!s || s.cls === StubImpl || !file) return;
            try {
                var impl = new s.cls();
                if (impl.readData) impl.readData(file);
                if (impl.enumImages) impl.enumImages(bank);
            } catch (e) {}
        }
    };
})();
