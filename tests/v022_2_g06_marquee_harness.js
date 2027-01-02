"use strict";
/* Page side of test_v022_2_g06_marquee.py: the one marquee (lib/marquee_page.js) in the Mixer, the Plugins view and its 4 px rule.
   usage: node v022_2_g06_marquee_harness.js <rendered page.html> <tests dir> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const copy = pageFile + ".g06.html";   // hands out the Plugins view's pointerdown, which the stub DOM can't reach
fs.writeFileSync(copy, fs.readFileSync(pageFile, "utf8").replace('root.id = "plroot";', 'root.id = "plroot"; window.__pl = {down: e => marqueeDown(e), V: () => V};'));
const g = makeLoader(copy)({dom: true});
const R = g.R, J = g.J;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + JSON.stringify(extra).slice(0, 900)); }
const section = (name, fn) => { try { fn(); } catch (e) { ck(name + " ran to the end", false, String(e && e.stack).replace(/\n/g, " | ").slice(0, 700)); } };

ck("the page loads", g.errs.length === 0, g.errs);
/* fake elements: a rectangle, the selectors it matches, classes */
R(`mode = "setup"; globalThis.L = {}; addEventListener = (t, f) => { L[t] = f; }; removeEventListener = t => { delete L[t]; };
  globalThis.el = (x, y, w, h, tags, data, parent) => { const C = new Set(); return {dataset: data || {}, cls: C, clientWidth: 0,
    classList: {add: c => C.add(c), remove: c => C.delete(c), toggle: (c, on) => on ? C.add(c) : C.delete(c), contains: c => C.has(c)},
    getBoundingClientRect: () => ({left: x, top: y, right: x + w, bottom: y + h}),
    closest(s){ if (s.split(",").some(p => tags.includes(p))) return this; return parent ? parent.closest(s) : null; }}; };
  globalThis.press = (target, x, y, mods) => Object.assign({button: 0, clientX: x, clientY: y, target, stopped: 0, preventDefault(){}, stopPropagation(){ this.stopped = 1; }}, mods || {});
  globalThis.move = (x, y) => { if (L.pointermove) L.pointermove({clientX: x, clientY: y}); };
  globalThis.up = () => { if (L.pointerup) L.pointerup({}); };`);

section("Mixer", () => {
  R(`mxToggle(true);
    globalThis.ids = mxOrder().slice(0, 4);
    globalThis.strips = ids.map((id, i) => el(i * 100, 0, 90, 300, [".strip"], {strip: id}));
    globalThis.heads = ids.map((id, i) => el(i * 100, 0, 90, 30, [".sth", "[data-mi]", "[draggable=true]"], {mi: "strip|" + id + "|" + id + "|"}, strips[i]));
    globalThis.fader = el(0, 100, 20, 100, ["[data-fad]"], {fad: ids[0]}, strips[0]);
    globalThis.empty = el(0, 250, 90, 40, [".cell"], {}, strips[0]);
    const W = document.getElementById("mxstrips");
    W.querySelectorAll = s => s === ".strip[data-strip]" ? strips : s === ".sth[data-mi]" ? heads : [];
    globalThis.keys = () => mxM.keys.map(k => pk_(k).strip);
    mxSetMulti([]); globalThis.e0 = press(empty, 5, 260); teMxMarqueeDown(e0); move(7, 261);`);
  ck("Mixer: under 4 px it is still a click (no selection, no rectangle)", J("keys().length") === 0 && J("teMqOwn === null || teMqOwn.style.display !== 'block'"));
  R("move(150, 280)");
  ck("Mixer: a drag from empty space selects strips while dragging", J("keys().join()") === J("ids.slice(0, 2).join()") && J("teMqOwn.style.display") === "block", J("keys()"));
  R("move(250, 280)");
  ck("Mixer: ... and follows the pointer", J("keys().length") === 3);
  R("up()");
  ck("Mixer: released: a strip multi-selection", J("mxM.kind") === "strip" && J("keys().length") === 3 && J("tab") === "m" && J("mxSel") === null);
  R("teMxMarqueeDown(press(empty, 305, 260, {ctrlKey: true})); move(390, 280); up()");
  ck("Mixer: Ctrl adds to the selection", J("keys().length") === 4, J("keys()"));
  R("teMxMarqueeDown(press(empty, 5, 260)); move(5, 400); move(1000, 400); move(1000, 900); move(2000, 900); up()");
  ck("Mixer: a plain marquee replaces the selection", J("keys().length") === 4);
  R("globalThis.e1 = press(fader, 5, 110); mxSetMulti([]); teSelType(false); teMxMarqueeDown(e1)");
  ck("Mixer, Select: a press on a fader or a strip name is left alone", J("e1.stopped") === 0 && J("!L.pointermove"));
  R("teSelType(true); globalThis.e2 = press(heads[0], 5, 10); teMxMarqueeDown(e2); move(150, 40); up()");
  ck("Mixer, Marquee select: a drag from a strip name draws the marquee", J("e2.stopped") === 1 && J("keys().length") === 2);
  R("mxSetMulti([]); globalThis.g0 = mo(ids[0]).gain; globalThis.n0 = undoS.length; teMxMarqueeDown(press(fader, 5, 110)); move(150, 200); up()");
  ck("Mixer, Marquee select: a drag from a fader changes no value", J("keys().length") === 2 && J("mo(ids[0]).gain === g0 && undoS.length === n0"));
  R("teSelType(false)");
});

section("Plugins", () => {
  R(`globalThis.row = [0, 1].map(i => el(0, i * 50, 800, 40, [".plrow"], {}));
    globalThis.names = [0, 1].map(i => el(0, i * 50, 200, 40, ["[data-strip]"], {strip: "s" + i}, row[i]));
    globalThis.chips = [0, 1].map(i => el(300, i * 50 + 10, 80, 20, ["[data-chip]"], {chip: "f" + i + "|s" + i + "|pre"}, row[i]));
    const M = document.getElementById("plmain");
    M.querySelectorAll = s => s === "[data-chip]" ? chips : s === "[data-strip]" ? names : [];
    M.getBoundingClientRect = () => ({left: 0, top: 0, right: 900, bottom: 900});
    globalThis.bg = el(0, 0, 900, 900, [], {}); globalThis.V = __pl.V(); V.view = "chains";
    __pl.down(press(bg, 500, 5)); move(250, 90);`);
  ck("Plugins: a drag from empty space selects effects", J("V.ms.kind") === "fx" && J("V.ms.keys.length") === 2 && J("chips[0].cls.has('sel')"), J("V.ms"));
  R("up(); V.ms = {kind: null, keys: []}; __pl.down(press(bg, 250, 95)); move(100, 5); up()");
  ck("Plugins: over the names only, it selects strips", J("V.ms.kind") === "strips" && J("V.ms.keys.join()") === "s0,s1", J("V.ms"));
  R("__pl.down(press(bg, 500, 55, {shiftKey: true})); move(250, 90); up()");
  ck("Plugins: Shift keeps the kind already selected", J("V.ms.kind") === "strips" && J("V.ms.keys.length") === 2, J("V.ms"));
  R("V.ms = {kind: null, keys: []}; teSelType(false); globalThis.e3 = press(chips[0], 310, 15); __pl.down(e3)");
  ck("Plugins, Select: a press on an effect is left alone", J("!L.pointermove"));
  R("teSelType(true); __pl.down(press(chips[0], 310, 15)); move(320, 75); up()");
  ck("Plugins, Marquee select: a drag from an effect draws the marquee", J("V.ms.kind") === "fx" && J("V.ms.keys.length") === 2, J("V.ms"));
  R(`globalThis.lr = [0, 1].map(i => el(0, i * 50, 800, 40, ["tr[data-key]"], {key: window.LP_PLUGINS.entries[i].key}));
    document.getElementById("plmain").querySelectorAll = s => s === "tr[data-key]" ? lr : [];
    V.view = "lib"; V.sel = null; V.ms = {kind: null, keys: []}; __pl.down(press(lr[0], 500, 5)); move(520, 90); up()`);
  ck("Plugins library: a drag that starts on a row selects plugins", J("V.ms.kind") === "lib" && J("V.ms.keys.length") === 2, J("V.ms"));
  R("teSelType(false)");
});
