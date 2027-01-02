"use strict";
/* Browser-free checks for tests/test_quick_fixes.py (node, stubbed DOM, no server, no files written).
   usage: node quick_fixes_harness.js <lib dir> <ctrl.json (lib\ctrl_view.build of a project)> <frame-data.json (ctrl_view.fresh_data)>
   A) action collapse (lib\action_collapse_page.js)  B) plugin "not in the library" grouping (lib\plugins_tab.js plMissing)
   C) profile New / Copy / Rename / Delete through window.CTRL_API.profileOps (lib\ctrl_view.js, real data)
   D) the buttons and form on the Controllers page (lib\ctrl_v2.js) against a recording API */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, ctrlFile, frameFile] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const read = f => fs.readFileSync(path.join(libDir, f), "utf8");
const J = o => JSON.stringify(o);

/* ================= A) action collapse ================= */
{
  const aj = read("action_collapse_page.js");
  const names = {"Mute/Unmute": 1};
  const ctx = vm.createContext({window: {}, JSON, Object, Array, Set, Math, console,
    esc: s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])),
    resolveR: a => ({name: a.act, t: a.kind}), aName: a => a.act, kindOf: a => a.kind || "x",
    nameOfV3: s => s === "Group #5" ? "Color Pads" : s,
    RT: {clips: [], colors: [{id: "5", name: "Pads", color: "#f00"}], pages: [], buses: [], effects: [], sources: [], midiSources: [], widgets: [], midiOut: []},
    OTYPE: {}, KLABEL: {}, FIXED: {}, ACT: {names: {}}, colorById: id => ({id: "5", name: "Pads", color: "#f00"}[id === "5" ? "name" : "x"] ? {id: "5", name: "Pads", color: "#f00"} : null),
    pageName: i => "Page " + (i + 1), MIDI_T: {}, midiDecode: () => ({t: 11, ch: 1, d1: 0, d2: 0, n: 3})});
  vm.runInContext("var TE_EMPTY_IN = 'Empty Input '; function commit(fn){ fn(); }", ctx);   // the page defines both before this file
  vm.runInContext(read("action_options_page.js"), ctx, {filename: "action_options_page.js"});
  vm.runInContext(aj, ctx, {filename: "action_collapse_page.js"});
  const F = e => vm.runInContext(e, ctx);
  F(`var U="7", G="Press";`);
  F(`var ACTS={}; function draftOf(u){ return ["Press","Hold"].map(g => ({g, a: ACTS[u+"|"+g] || (ACTS[u+"|"+g] = [0,1,2,3,4].map(i => ({act: "A" + i})))})); }`);
  const open = () => F("[0,1,2,3,4,5].filter(i=>!teIsCol(U,G,i)).join()");
  const A = () => F('ACTS["7|Press"]');
  ck("A1 everything collapsed at first", F("[0,1,2,3,4].every(i=>teIsCol(U,G,i))"));
  F("teColSet(U,G,1,false)");
  ck("A2 expand one", open() === "1", open());
  F("teColSet(U,G,3,false)");
  const swap = (x, y) => { const l = A(); [l[x], l[y]] = [l[y], l[x]]; };
  F(`teColOp(U,G,"up",1)`); swap(0, 1);   // action 1 moved up -> its mark moves to 0; 3 untouched
  ck("A3 move up: the mark follows the action", open() === "0,3", open());
  F(`teColOp(U,G,"down",0)`); swap(0, 1);
  ck("A4 move down: back to 1", open() === "1,3", open());
  F(`teColOp(U,G,"dup",1)`); A().splice(2, 0, {act: "A1"});   // copy of action 1 sits at 2; old 3 -> 4
  ck("A5 duplicate: the copy starts collapsed, later marks shift", open() === "1,4", open());
  F(`teColOp(U,G,"del",2)`); A().splice(2, 1);
  ck("A6 delete: later marks shift down", open() === "1,3", open());
  F("teColAll(U,G,5,false)");
  ck("A7 expand all", open() === "0,1,2,3,4", open());
  F("teColAll(U,G,5,true)");
  ck("A8 collapse all", open() === "" && F("Object.keys(teColStore()).length") === 0, open());
  ck("A9 other widgets / gestures keep their own state", (F(`teColSet("8","Press",0,false); !teIsCol("8","Press",0)`) && F(`teIsCol("8","Hold",0)`) && F(`teIsCol("9","Press",0)`)));
  ck("A10 the bar has Collapse all / Expand all (off below 2 actions) next to the group buttons", /Collapse all/.test(F("teColBar(U,G,2)")) && /Expand all/.test(F("teColBar(U,G,2)")) &&
     /data-acall="1"[^>]*disabled/.test(F("teColBar(U,G,1)")) && !/data-acall="1"[^>]*disabled/.test(F("teColBar(U,G,2)")) && /Remove all/.test(F("teColBar(U,G,2)")));
  const sym = t => F(`teTimSym({t:${J(t)}})`);
  ck("A11 timing symbols: Simultaneous = O, Sequential = return arrow, Next Trigger = right arrow, each with a tooltip",
     sym("Simultaneous").includes(">O<") && sym("Simultaneous").includes("With last") &&
     sym("Sequential").includes("\u21A9") && sym("Sequential").includes("After last") &&
     sym("Next Trigger").includes("\u2192") && sym("Next Trigger").includes("Next trigger"));
  ck("A12 an unknown timing shows '?' and its raw name, it is never invented", sym("Whenever").includes(">?<") && sym("Whenever").includes("Whenever"));
  ck("A13 summary line = action name + target", F(`teActSum({act:"Mute/Unmute", subj:"Group #5", kind:"color_specific"})`) === "Mute/Unmute Pads");
  ck("A14 no target kind: only the action name", F(`teActSum({act:"Play/Stop", subj:"", kind:"none"})`) === "Play/Stop");
  ck("A15 enable exclusively: only the profile it switches to; other choices: the first two, then +N", F(`teActSum({act:"Select Profile", subj:"Foo", kind:"control_profile", p:{List:["A","B"]}})`) === "Select Profile Foo" && F(`teActSum({act:"Select Profile", subj:"Foo", kind:"control_profile", p:{Action:5, List:["A","B"]}})`).includes("Foo, A +1"), F(`teActSum({act:"Select Profile", subj:"Foo", kind:"control_profile", p:{List:["A","B"]}})`));
  const code = aj.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ck("A16 collapse state never touches drafts / undo / Changes; only the group buttons write, and only through setDraft (no commit( / E.)", !/\bcommit\s*\(|\bE\./.test(code) && (code.match(/\bsetDraft\s*\(/g) || []).length === 2 &&
     !/setDraft/.test(code.slice(code.indexOf("function teColStore"), code.indexOf("function teColOp"))));
  /* the wiring: clicking the arrow toggles the class, re-wiring after a re-render keeps it */
  const mkCard = i => { const cls = new Set(); const btn = {textContent: "", title: ""}; return {dataset: {i: String(i)}, cls, btn,
    classList: {toggle(c, on){ on ? cls.add(c) : cls.delete(c); }, contains: c => cls.has(c)}, querySelector: s => s === "[data-ac]" ? btn : null}; };
  const cards = [mkCard(0), mkCard(1), mkCard(2)], allBtn = [{dataset: {acall: "1"}}, {dataset: {acall: "0"}}];
  const P = {querySelectorAll: s => s === ".acard[data-i]" ? cards : s === "[data-acall]" ? allBtn : []};
  ctx.__P = P; ctx.__B = {g: "Hold", a: [{}, {}, {}]};
  F(`ACTS["u1|Hold"] = __B.a`);
  F(`teColWire(__P,"u1",__B)`);
  cards[1].btn.onclick({stopPropagation(){}});
  ck("A17 the cards start collapsed; clicking the arrow expands that card only", cards[0].cls.has("collapsed") && cards[2].cls.has("collapsed") && !cards[1].cls.has("collapsed") && cards[1].btn.textContent === "\u25BE");
  const cards2 = [mkCard(0), mkCard(1), mkCard(2)]; P.querySelectorAll = s => s === ".acard[data-i]" ? cards2 : [];
  F(`teColWire(__P,"u1",__B)`);
  ck("A18 after a re-render (new elements) the card is still expanded", !cards2[1].cls.has("collapsed") && cards2[0].cls.has("collapsed"));
  P.querySelectorAll = s => s === ".acard[data-i]" ? cards2 : s === "[data-acall]" ? allBtn : [];
  F(`teColWire(__P,"u1",__B)`); allBtn[1].onclick();
  ck("A19 Expand all, then Collapse all", cards2.every(c => !c.cls.has("collapsed")));
  allBtn[0].onclick();
  ck("A20 ... and collapsed again", cards2.every(c => c.cls.has("collapsed")));
}

/* ================= B) plugin grouping ================= */
{
  const src = read("plugins_tab.js"), m = /function plMissing\(used, inFile\)\{[\s\S]*?\r?\n  \}\r?\n/.exec(src);
  ck("B0 plMissing found in plugins_tab.js", !!m);
  const ctx = vm.createContext({Object, Map, Set, Array});
  vm.runInContext(m[0].replace(/^function/, "var plMissing = function"), ctx);
  const used = {
    "10": {key: "a_key", known: true, type: "fx", identifier: "ParametricEq", title: "ParametricEq"},
    "11": {key: null, known: true, type: "fx", identifier: "ParametricEq", title: "ParametricEq"},
    "12": {key: null, known: true, type: "fx", identifier: "ParametricEq", title: "ParametricEq"},
    "13": {key: null, known: true, type: "fx", identifier: "ParametricEq", title: "ParametricEq"},
    "20": {key: null, known: false, type: "fx", identifier: "AudioUnit.Xxxx:aufx:Zzzz", title: "Zed"},
    "21": {key: null, known: false, type: "fx", identifier: "AudioUnit.Xxxx:aufx:Zzzz", title: "Zed"},
    "22": {key: null, known: false, type: "fx", identifier: "AudioUnit.Xxxx:aufx:Zzzz", title: "Zed"},
    "30": {key: null, known: false, type: "inst", identifier: "AudioUnit.Yyyy:aumu:Qqqq", title: "Quux"},
    "31": {key: null, known: false, type: "midi", identifier: "AudioUnit.Yyyy:aumu:Qqqq", title: "Quux"},
    "40": {key: null, known: false, type: "fx", identifier: "AudioUnit.Gone:aufx:Obj1", title: "NotInProject"}};
  const old = Object.entries(used).filter(([id, u]) => !u.key).length;
  const r = vm.runInContext("plMissing", ctx)(used, id => id !== "40");
  ck("B1 old rule counted every instance without an exact state match (9); new rule lists 3 plugins", old === 9 && r.length === 3, J(r));
  ck("B2 several instances of a plugin that IS in the library count zero", !r.some(x => x.identifier === "ParametricEq"));
  ck("B3 an unknown plugin with 3 instances is listed once with count 3", (r.find(x => x.identifier === "AudioUnit.Xxxx:aufx:Zzzz") || {}).count === 3);
  ck("B4 the same AU as instrument and as MIDI plugin are two library types, so two lines", r.filter(x => x.identifier === "AudioUnit.Yyyy:aumu:Qqqq").length === 2);
  ck("B5 objects that are not in the file's mixer are ignored", !r.some(x => x.identifier === "AudioUnit.Gone:aufx:Obj1"));
  ck("B6 the instance id never appears in the warning text", !/#\d/.test(src.slice(src.indexOf("plugin(s) in this file are not in the library"), src.indexOf("plugin(s) in this file are not in the library") + 220)));
}

/* B7-B14) library usage per entry ("not used" must not hide the same plugin used with other settings / as another AU type) */
{
  const src = read("plugins_tab.js"), a = src.indexOf("  const byKey = "), b = src.indexOf("  function letter(fid)");
  ck("B7 usage helpers found in plugins_tab.js", a > 0 && b > a && src.indexOf("function usageCell") > a && src.indexOf("function usageCell") < b);
  const ent = (key, type, identifier, name) => ({key, type, identifier, name: name || key, code: "", form: "external"});
  const PL = {entries: [ent("eq_a", "fx", "AudioUnit.Aaaa:aufx:Eqqq", "Eq"), ent("eq_b", "fx", "AudioUnit.Aaaa:aufx:Eqqq", "Eq"), ent("eq_c", "fx", "AudioUnit.Aaaa:aufx:Eqqq", "Eq"),
      ent("syn_inst", "inst", "AudioUnit.Bbbb:aumu:Synn", "Syn"), ent("syn_midi", "midi", "AudioUnit.Bbbb:aumi:Synn", "Syn"), ent("lone", "fx", "AudioUnit.Cccc:aufx:Lone", "Lone")],
    used: {"10": {key: "eq_a", known: true, type: "fx", identifier: "AudioUnit.Aaaa:aufx:Eqqq"}, "11": {key: null, known: true, type: "fx", identifier: "AudioUnit.Aaaa:aufx:Eqqq"},
      "30": {key: null, known: true, type: "inst", identifier: "AudioUnit.Bbbb:aumu:Synn"}, "31": {key: "syn_midi", known: true, type: "midi", identifier: "AudioUnit.Bbbb:aumi:Synn"}}};
  const MOx = {"1": {t: "AudioBus", name: "Bus", pre: [], post: [10]}, "2": {t: "Group", name: "Col", pre: [11], post: ["n1"]}, "10": {t: "Effect", name: "Eq"}, "11": {t: "Effect", name: "Eq"},
    "n1": {t: "Effect", name: "Eq"}, "30": {t: "PluginAudioSource", name: "Syn", pre: [], post: []}, "31": {t: "PluginMIDISource", name: "Syn", dest: []}};
  const ctx = vm.createContext({PL, window: {LP_PLUGINS: PL}, Object, Array, Set, Map, String, JSON, console, TYN: {fx: "Effect", inst: "Instrument", midi: "MIDI plugin"}, TYI: {}, TNAME: {},
    E: {mx: {add: {"n1": {t: "Effect", copyOf: "11"}}}}, MO: MOx, mo: id => MOx[id], mxOrder: () => ["1", "2", "30", "31"], AUDIO_T: [],
    h: s => String(s == null ? "" : s), mxName: id => MOx[id].name, fxName: id => MOx[id].name, fxLetter: () => "", fxOwners: f => ["1", "2"].filter(i => [].concat(MOx[i].pre, MOx[i].post).includes(f)).map(i => [i, "post"]),
    letter: () => "", swatch: () => "", allFx: () => [10, 11, "n1"].map(String)});
  vm.runInContext(src.slice(a, b).replace(/const byKey/, "var byKey").replace(/let LIB/, "var LIB").replace(/const (\w+) =/g, "var $1 ="), ctx);
  const cell = k => vm.runInContext("usageCell(LIB[" + J(k) + "])", ctx);
  ck("B8 the entry with the exact state lists its instance", /Eq: /.test(cell("eq_a")) && !/not used/.test(cell("eq_a")), cell("eq_a"));
  ck("B9 another entry of the SAME plugin says the plugin is used with other settings (not a bare 'not used'), listing all three instances of it (incl. a new copy)",
    /used with other settings/.test(cell("eq_b")) && (cell("eq_b").match(/class="plref"/g) || []).length === 3, cell("eq_b"));
  ck("B10 a plugin that is really unused stays 'not used'", /not used<\/span>$/.test(cell("lone")) && !/same plugin/.test(cell("lone")), cell("lone"));
  ck("B11 an instrument used (other state) is no longer 'not used'", /used with other settings/.test(cell("syn_inst")), cell("syn_inst"));
  ck("B12 the MIDI version used exactly lists it", /🎼 Syn/.test(cell("syn_midi")) && !/not used/.test(cell("syn_midi")), cell("syn_midi"));
  const row = vm.runInContext("auType('AudioUnit.Bbbb:aumi:Synn') + auType('LowPass') + '|' + auCore('AudioUnit.Bbbb:aumi:Synn')", ctx);
  ck("B14 auType / auCore parse the identifier (built-in: no type)", row === "aumi|Bbbb:Synn", row);
  // other-type: the instrument is used, the MIDI-version entry is not -> it must say so
  MOx["31"].t = "PluginAudioSource"; PL.used["31"] = {key: null, known: false, type: "inst", identifier: "AudioUnit.Bbbb:aumu:Synn"};
  const c2 = vm.runInContext("usageCell(LIB['syn_midi'])", ctx);
  ck("B15 same plugin used only as another AU type: 'not used as MIDI plugin (aumi); used as Instrument (aumu)'", /not used as MIDI plugin \(aumi\); used as Instrument \(aumu\)/.test(c2), c2);
}

/* ================= C) profile operations of the parent page ================= */
const C0 = JSON.parse(fs.readFileSync(ctrlFile, "utf8"));
function parentPage(){
  const el = () => new Proxy(function(){}, {get: (t, k) => k === "style" ? {} : k === "classList" ? {add(){}, remove(){}, toggle(){}, contains(){ return false; }} : k === "dataset" ? {} :
    k === "children" ? [] : k === "length" ? 0 : k === Symbol.toPrimitive ? () => "" : (t[k] !== undefined ? t[k] : (t[k] = el())), set: (t, k, v) => { t[k] = v; return true; }, apply: () => el()});
  const anchor = {parentNode: {insertBefore(){}}}, body = {appendChild(){}, classList: {add(){}, remove(){}}};
  const win = {LP_CTRL: JSON.parse(JSON.stringify(C0)), TE: {stem: "t"}, addEventListener(){}}, docL = {};
  const doc = {getElementById: id => id === "apply" ? anchor : el(), body, createElement: () => ({style: {}, classList: {add(){}, remove(){}}, appendChild(){}, set innerHTML(v){ this._h = v; }, get innerHTML(){ return this._h || ""; }}),
    addEventListener(){}, querySelector: () => null, querySelectorAll: () => []};
  const ctx = vm.createContext({window: win, document: doc, JSON, Object, Array, Set, Math, Number, String, console, localStorage: {getItem: () => null, setItem(){}},
    setTimeout: () => 0, clearTimeout(){}, confirm: () => true});
  vm.runInContext(`
    var E = {edits:{}, added:[], actions:{}, drafts:{}, hw:{}, hwd:{}, mx:{}}; var undoS = [];
    function commit(fn){ undoS.push(JSON.stringify(E)); fn(); }
    function undo(){ E = JSON.parse(undoS.pop()); }
    var redoS = []; function redo(){}
    function applyHwd(){} function openApply(){}
    var $ = () => null;
  `, ctx);
  vm.runInContext(read("ctrl_view.js"), ctx, {filename: "ctrl_view.js"});
  return {win, F: e => vm.runInContext(e, ctx)};
}
let pg = parentPage();
const API = pg.win.CTRL_API;
ck("C0 the parent offers profileOps and reopen", !!(API && API.profileOps && API.reopen));
const PO = API.profileOps;
const list0 = API.profileList().map(p => p.name);
ck("C1 profiles of the file are listed", list0.length >= 2, J(list0));
const first = list0[0], inf = PO.info(first);
ck("C2 info: name, source, not busy, page-switch references", inf && inf.name === first && inf.source === first && inf.busy === false && typeof inf.refs === "number", J(inf));
ck("C3 devices() offers the controllers of the project", PO.devices().length >= 2 && PO.devices().every(d => d.dev && d.label));
const hw = () => pg.F("JSON.parse(JSON.stringify(E.hw))");
let r = PO.run("copy", first, "Copy of first");
ck("C4 Copy: no error, one draft 'new profile ... copy of', listed by profileList as new", !r.error && Object.keys(hw()).length === 1 &&
   J(hw()).includes('"pop":"new"') && J(hw()).includes('"from":"' + first + '"') && API.profileList().some(p => p.name === "Copy of first" && p.state === "new"), J(r) + J(hw()));
pg.F("undo()");
ck("C5 Copy is ONE undo step", Object.keys(hw()).length === 0 && !API.profileList().some(p => p.name === "Copy of first"));
r = PO.run("copy", first, first);
ck("C6 Copy with a name that is taken: error text, nothing changed", !!r.error && Object.keys(hw()).length === 0, J(r));
r = PO.run("copy", first, "bad/name");
ck("C7 a bad name is refused with the same rule text as the list view", /Use 1/.test(r.error || "") && Object.keys(hw()).length === 0, J(r));
r = PO.run("rename", first, "Renamed one");
ck("C8 Rename: a draft rename, profileList shows the new name with state 'renamed'", !r.error && API.profileList().some(p => p.name === "Renamed one" && p.state === "renamed" && p.source === first) && J(hw()).includes('"pop":"rename"'), J(r));
ck("C9 renamed profile: info() follows the new name", PO.info("Renamed one") && PO.info("Renamed one").source === first && PO.info(first) === null);
pg.F("undo()");
r = PO.run("delete", first, "");
ck("C10 Delete: a draft delete, the profile leaves profileList, others stay", !r.error && !API.profileList().some(p => p.name === first) && API.profileList().length === list0.length - 1 && J(hw()).includes('"pop":"delete"'));
pg.F("undo()");
ck("C11 Delete is undoable: back to the same list", J(API.profileList().map(p => p.name)) === J(list0));
const dev = PO.devices().find(d => /APC/.test(d.dev)) || PO.devices()[0];
r = PO.create("Brand new", [dev.dev]);
ck("C12 New empty profile: a draft with its device, listed as new", !r.error && API.profileList().some(p => p.name === "Brand new" && p.state === "new") && J(hw()).includes('"from":null'), J(r));
r = PO.create("Another", []);
ck("C13 New without a device: error 'Tick at least one device', no draft added", /at least one device/.test(r.error || "") && !API.profileList().some(p => p.name === "Another"));
r = PO.create("  ", [dev.dev]);
ck("C14 New with an empty name is refused", !!r.error);
ck("C15 a copy of a NEW empty profile is not offered (nothing to copy): info shows source null", PO.info("Brand new").source === null);
r = PO.run("rename", "Brand new", "Brand newer");
ck("C16 a new profile can be renamed (replaces its draft, one entry)", !r.error && API.profileList().some(p => p.name === "Brand newer" && p.state === "new") && Object.keys(hw()).length === 1);
r = PO.run("delete", "Brand newer", "");
ck("C17 deleting a new profile just drops its draft", !r.error && Object.keys(hw()).length === 0);
r = PO.run("rename", "No such", "X");
ck("C18 an unknown profile name is an error, not a crash", !!r.error);
pg.F(`E.hwd["set\\u0000${first}\\u0000d\\u0000t"] = {x:1}`);
ck("C19 a profile with staged control edits is 'busy' (Rename / Delete are disabled for it)", PO.info(first).busy === true);
pg.win.CTRL_REOPEN = null; const vdiv = pg.F("document.getElementById('cv2')");
API.reopen({page: 1, dev: 0, prof: "X"});
ck("C20 reopen leaves the state for the reloaded view", pg.win.CTRL_REOPEN && pg.win.CTRL_REOPEN.prof === "X" && pg.win.CTRL_REOPEN.page === 1);

/* ================= D) the Controllers page itself ================= */
{
  const DATA_TXT = fs.readFileSync(frameFile, "utf8"), DEV = "Akai MPD232";
  function openFrame(profiles, busyOf){
    const DATA = JSON.parse(DATA_TXT), els = {}, calls = [], parentWin = {};
    const mk = id => ({id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, title: "", className: "", children: [],
      classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(t, f){ (this._l = this._l || {})[t] = f; }, appendChild(){}, remove(){}, setAttribute(){},
      insertAdjacentHTML(){}, focus(){}, select(){}, click(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; },
      getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; }, getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}],
      parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100});
    const $ = id => els[id] || (els[id] = mk(id));
    const doc = {getElementById: $, body: Object.assign(mk("body"), {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}}), createElement: () => mk(""),
      addEventListener(){}, querySelector: () => null, querySelectorAll: s => s === "#pfDevs [data-nd]" ? [{dataset: {nd: "devX"}, checked: true}] : []};
    const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
    parentWin.LP_CTRL = {views: DATA.views, pictures: DATA.pictures, layout: [{sid: 1, n: 1, name: "P1", items: []}], files: [], pageLinks: {}};
    parentWin.CTRL_API = {profileList: () => profiles.map(name => ({name})), devicesOf: () => ({[DEV]: "f"}), effective: () => [], links: () => ({}), stageLinks(){}, stageFor(){},
      openList(){}, applyAndPush(){}, close(){}, reopen: s => calls.push(["reopen", s]),
      profileOps: {info: n => profiles.includes(n) ? {name: n, source: n.startsWith("NEW") ? null : n, state: n.startsWith("NEW") ? "new" : "", busy: busyOf.includes(n), refs: n === "A" ? 2 : 0} : null,
        devices: () => [{dev: "devX", label: "Dev X"}],
        run: (w, n, v) => { calls.push(["run", w, n, v]); return v === "taken" ? {error: "That name is already used or reserved."} : {}; },
        create: (n, d) => { calls.push(["create", n, d]); return {}; }}};
    const ctx = vm.createContext({window: win, document: doc, JSON, Object, Array, Set, Math, Number, String, console, setTimeout: () => 0, clearTimeout(){},
      XMLHttpRequest: class { open(){} send(){} get status(){ return 0; } }, confirm: () => true, alert(){}, localStorage: {}, Image: class {}, URL: {createObjectURL: () => ""},
      requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
    vm.runInContext(read("ctrl_v2.js"), ctx, {filename: "ctrl_v2.js"});
    return {$, calls, F: e => vm.runInContext(e, ctx), parentWin};
  }
  let f = openFrame(["A", "B"], []);
  ck("D1 with profiles: Copy / Rename / Delete / New are enabled", !f.$("pCopy").disabled && !f.$("pRen").disabled && !f.$("pDel").disabled && !f.$("pNew").disabled);
  f.$("pCopy").onclick();
  ck("D2 Duplicate opens a form with the suggested name '<name> copy'", f.$("profForm").style.display === "flex" && f.$("pfName").value === "A copy" && /duplicate of/i.test(f.$("pfLabel").textContent));
  f.$("pfName").value = "taken"; f.$("pfOk").onclick();
  ck("D3 an error from the parent stays in the form, nothing reloads", f.$("pfErr").textContent.length > 0 && !f.calls.some(c => c[0] === "reopen"));
  f.$("pfName").value = "My copy"; f.$("pfOk").onclick();
  ck("D4 OK runs the parent's copy and reloads the view on the new profile", J(f.calls.filter(c => c[0] === "run")[1]) === J(["run", "copy", "A", "My copy"]) && J(f.calls.find(c => c[0] === "reopen")[1].prof) === J("My copy"));
  f = openFrame(["A", "B"], []);
  f.$("pDel").onclick();
  ck("D5 Delete asks first and names the profile (and its page-switch references)", f.$("profForm").style.display === "flex" && f.$("pfLabel").textContent.includes("\u201CA\u201D") && f.$("pfLabel").textContent.includes("2 page-switch") && f.$("pfName").style.display === "none");
  ck("D6 nothing is deleted before OK", !f.calls.some(c => c[0] === "run" || c[0] === "reopen"));
  f.$("pfNo").onclick();
  ck("D7 Cancel closes the form, still nothing done", f.$("profForm").style.display === "none" && f.calls.length === 0);
  f.$("pDel").onclick(); f.$("pfOk").onclick();
  ck("D8 OK deletes via the parent and reloads (no profile to select afterwards)", J(f.calls[0]) === J(["run", "delete", "A", ""]) && f.calls[1][0] === "reopen" && f.calls[1][1].prof === null);
  f = openFrame(["A", "B"], []);
  f.$("pRen").onclick(); f.$("pfName").value = "Zed"; f.$("pfOk").onclick();
  ck("D9 Rename", J(f.calls[0]) === J(["run", "rename", "A", "Zed"]) && f.calls[1][1].prof === "Zed");
  f.$("pNew").onclick();
  ck("D10 New offers the project's controllers as checkboxes", f.$("pfDevs").innerHTML.includes("Dev X") && /New empty profile/.test(f.$("pfLabel").textContent));
  f.calls.length = 0; f.$("pfName").value = "Fresh"; f.$("pfOk").onclick();
  ck("D11 New runs create(name, devices) and reloads on it", J(f.calls[0]) === J(["create", "Fresh", ["devX"]]) && f.calls[1][1].prof === "Fresh");
  f = openFrame([], []);
  ck("D12 no profile selected: Copy / Rename / Delete disabled, New still works", f.$("pCopy").disabled && f.$("pRen").disabled && f.$("pDel").disabled && !f.$("pNew").disabled);
  f = openFrame(["A"], ["A"]);
  ck("D13 a profile with unsaved control edits: Rename / Delete disabled with a reason, Copy allowed", f.$("pRen").disabled && f.$("pDel").disabled && !f.$("pCopy").disabled && /unsaved/.test(f.$("pDel").title));
  f = openFrame(["NEW1"], []);
  ck("D14 a new empty profile cannot be copied, but can be renamed or deleted", f.$("pCopy").disabled && !f.$("pRen").disabled && !f.$("pDel").disabled);
  f = openFrame(["A", "B"], []);
  f.$("pCopy").onclick();
  ck("D15 mapping changes are in the editor at once: the form opens, nothing is lost by the reload", f.$("profForm").style.display === "flex" && f.calls.length === 0);
  f = openFrame(["A", "B"], []);
  f.parentWin.CTRL_API.profileOps = undefined; f.F("renderBars()");
  ck("D16 an old parent page without profileOps: no crash", true);
}
console.log(fails ? "FAILED " + fails : "ALL PASSED");
process.exit(fails ? 1 : 0);
