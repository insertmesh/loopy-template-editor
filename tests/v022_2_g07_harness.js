"use strict";
/* Page side of test_v022_2_g07_plugins.py: Remove from this strip, the Library without State, the Chains search.
   usage: node v022_2_g07_harness.js <rendered page.html> <tests dir> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const copy = pageFile + ".stub.html";
fs.writeFileSync(copy, fs.readFileSync(pageFile, "utf8").replace('root.id = "plroot";', 'root.id = "plroot"; window.__plroot = root;'));
const g = makeLoader(copy)({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra === "string" ? extra : q(extra)).slice(0, 900)); }

R("mode='setup'");
R("var MENU = null; mxMenu = function(e, t, items){ MENU = items.filter(x => Array.isArray(x)); }");
R("var EV = {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5}");
R("__plroot.classList.contains = () => true; window.PLUGINS_TAB.open()");
const main = () => String(R("document.getElementById('plmain')")._h), side = () => String(R("document.getElementById('plside')")._h);
const set = s => R(`Object.assign(window.PLUGINS_TAB.V, ${s}); window.PLUGINS_TAB.render()`);
const strips = () => [...main().matchAll(/data-strip="([^"]*)"/g)].map(m => m[1]);
const chips = () => R("document.getElementById('plmain')").querySelectorAll("[data-chip]");

/* SW-18 */
const all = strips();
ck("Chains has the search box, same placeholder as the Library", main().includes('<input id="plqc" placeholder="Search name / maker"'));
const chip = chips()[0].dataset.chip.split("|"), plug = J(`fxName(${q(chip[0])})`);
const has = (s, t) => J(`[mxName(${q(s)})].concat((mo(${q(s)}).pre || []).concat(mo(${q(s)}).post || []).map(fxName)).join("|")`).toLowerCase().includes(t);
set(`{qc: ${q(plug.slice(1, 6).toUpperCase())}}`);
const byPlug = strips(), t = plug.slice(1, 6).toLowerCase();
ck("search by a part of a plugin name, any capitals: only chains that hold it", byPlug.includes(chip[1]) && byPlug.length <= all.length && all.filter(s => has(s, t)).every(s => byPlug.includes(s)), [plug, byPlug.length, all.length]);
const sname = J(`mxName(${q(chip[1])})`);
set(`{qc: ${q(sname.toLowerCase())}}`);
ck("search by strip name", strips().includes(chip[1]) && all.filter(s => has(s, sname.toLowerCase())).every(s => strips().includes(s)), [sname, strips()]);
set(`{qc: "zzqqxx"}`);
ck("no match: no chain, the box stays", !strips().length && main().includes('id="plqc"'), strips());
const box = R("document.getElementById('plqc')");
try { box.oninput({target: {value: sname, selectionStart: sname.length}}); } catch (e) {}   // the stub has no setSelectionRange
ck("typing in the box filters", R("window.PLUGINS_TAB.V.qc") === sname && strips().includes(chip[1]));
set(`{qc: ""}`);
ck("empty box: every chain again", strips().length === all.length);

/* SW-16 */
const menu = c => { c.oncontextmenu({preventDefault(){}, clientX: 5, clientY: 5}); return String(R("document.getElementById('plctx')")._h); };
const key = chip.join("|"), first = () => chips().find(c => c.dataset.chip === key);
ck("Plugins effect menu: Remove from <strip>", menu(first()).includes(">Remove from " + sname + "<"), menu(first()));
set(`{sel: {chip: ${q(key)}, fid: ${q(chip[0])}, strip: ${q(chip[1])}, slot: ${q(chip[2])}}}`);
ck("Plugins side panel: Remove from <strip>", side().includes(">Remove from " + sname + "</button>"), side());
set(`{sel: null, ms: {kind: null, keys: []}}`);
const two = chips().slice(0, 2).map(c => c.dataset.chip);
two.forEach(k => chips().find(c => c.dataset.chip === k).onclick({ctrlKey: true}));
const m = menu(chips().find(c => c.dataset.chip === two[0]));
ck("Plugins, several effects: the Mixer's label in menu and panel", m.includes(">Remove 2 from their strips<") && side().includes(">Remove 2 from their strips</button>") && !m.includes("Remove all") && !side().includes("Remove all"), m);
R(`mxSelect(${q(chip[1])})`);
ck("Mixer panel, effect list: the remove button is named Remove from this strip", String(R("document.getElementById('pbody')")._h).includes('title="Remove from this strip">✕'));
R(`mxSelect(${q(chip[1])}, {kind: "fx", id: ${q(chip[0])}, strip: ${q(chip[1])}, where: ${q(chip[2])}})`);
ck("Mixer panel, one effect: Remove from this strip", String(R("document.getElementById('pbody')")._h).includes('id="sfxrm">Remove from this strip</button>'));
R(`MENU = null; mxM = {kind: null, keys: []}; fxMenu(EV, ${q(chip[1])}, ${q(chip[2])}, ${q(chip[0])})`);
ck("Mixer effect menu: Remove from this strip", J("MENU.map(x => x[0])").includes("🗑 Remove from this strip"));

/* SW-17 */
set(`{view: "lib", sel: null, type: "all", q: "", ms: {kind: null, keys: []}}`);
ck("Library: no State column", !main().includes("<th>State</th>") && main().includes("<th>Maker</th><th>Used in this file</th>"));
ck("Library: BYOD (second state), no internal code", main().includes("BYOD (second state)") && !/other saved state|\bT04\b/.test(main()), main().match(/BYOD[^<]*/g));
const k = J(`window.LP_PLUGINS.entries.find(e => e.name === "BYOD (second state)").key`);
set(`{sel: {key: ${q(k)}}}`);
ck("... also in its side panel", side().includes("BYOD (second state)") && !/other saved state|\bT04\b/.test(side()), side().slice(0, 500));
