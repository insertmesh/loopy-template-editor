"use strict";
/* Browser-free check of VIEWED profiles in the Controllers view (several profiles on one control, remove / move, remembered ticks, warning; called by test_view_profiles.py; node, stubbed DOM, no server, no files).
   usage: node globals_view_harness.js <lib dir>
   Runs lib\ctrl_v2.js in a stubbed "iframe" with a made-up controller ("Test Pad": 4 pads with a Shift layer, 2 knobs with 2 encoder sets)
   and a made-up project (2 pages). The server answer for /api/globals/all is made up here too. Nothing here is a real device or file. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const DEV = "Test Pad", OTHER = "Other Pad", GPATH = "G:/one.lpcontrolprofile", OPATH = "G:/other.lpcontrolprofile";
const shape = (x, y, type) => ({x, y, w: 8, h: 10, type: type || "button"});
const VIEWS = {[DEV]: {short: "Test pad", img: "x.png", imgW: 1000, imgH: 500, crop: {x: 0, y: 0, w: 100, h: 100},
  shapes: {pad_1: shape(5, 5), pad_2: shape(15, 5), pad_3: shape(25, 5), pad_4: shape(35, 5), knob_1: shape(5, 50, "encoder"), knob_2: shape(15, 50, "encoder"),
    shift_key: shape(60, 5), set_1: shape(60, 20), set_2: shape(70, 20)}, nomap: [],
      banks: [{name: "Shift", kind: "shift", ids: "^pad_", keys: [{label: "Normal"}, {id: "shift_key", label: "Shift", q: "0001", unmapped: true, names: {}}]},
    {name: "Set", kind: "bank", requires: "shift_key", ids: "^knob_", keys: [{id: "set_1", label: "Vol", setName: "Volume", q: "0002"}, {id: "set_2", label: "Snd", setName: "Send", q: "0004"}]}]}};
const PICS = {[DEV]: {controls: [
  {id: "pad_1", label: "Pad 1", kind: "note", num: 36, ch: 1, type: "button"}, {id: "pad_2", label: "Pad 2", kind: "note", num: 37, ch: 1, type: "button"},
  {id: "pad_3", label: "Pad 3", kind: "note", num: 38, ch: 1, type: "button"}, {id: "pad_4", label: "Pad 4", kind: "note", num: 39, ch: 1, type: "button"},
  {id: "knob_1", label: "Knob 1", kind: "cc", num: 48, ch: 1, type: "knob"}, {id: "knob_2", label: "Knob 2", kind: "cc", num: 49, ch: 1, type: "knob"}]}};
const it = (kind, id, label, type, x, y) => ({kind, id, label, color: "#888", frame: [x, y, 1, 1], gestures: [], type});
const LAYOUT = [{sid: 900, n: 1, name: "Page one", rows: 4, cols: 8, items: [it("button", 101, "Rec", "ButtonWidget", 0, 0), it("button", 102, "Play", "ButtonWidget", 1, 0),
    it("button", 103, "Stop", "ButtonWidget", 2, 0), it("button", 104, "Undo btn", "ButtonWidget", 3, 0), it("slider", 105, "Vol", "SliderWidget", 4, 0), it("track", 106, "Clip A", "Track", 5, 0)]},
  {sid: 901, n: 2, name: "Page two", rows: 4, cols: 8, items: [it("button", 201, "Other", "ButtonWidget", 0, 0)]}];
const PAGES = [{i: 0, title: "Page one", sid: 900, types: {ButtonWidget: ["Rec", "Play", "Stop", "Undo btn"], SliderWidget: ["Vol"]}, ids: {ButtonWidget: [101, 102, 103, 104], SliderWidget: [105]}},
  {i: 1, title: "Page two", sid: 901, types: {ButtonWidget: ["Other"]}, ids: {ButtonWidget: [201]}}];
const act = (id, subj, wa, pos, wid, title) => ({id, subj, wa, editable: id === "Trigger Widget" && !!pos, target: pos ? {pos, id: wid, title: title || "", page_title: ""} : null});
const ROWS = [
  {i: 0, trig: "90247f", actions: [act("Trigger Widget", "LPButtonWidget:0:0", "Press", ["ButtonWidget", 0, 0], 101, "Rec")]},                  // pad 1, Press -> Rec
  {i: 1, trig: "90257f#0001", actions: [act("Trigger Widget", "LPButtonWidget:0:1", "Press", ["ButtonWidget", 0, 1], 102, "Play")]},            // pad 2 with Shift held
  {i: 2, trig: "r:b030#0002", actions: [act("Trigger Widget", "LPSliderWidget:0:0", "Value", ["SliderWidget", 0, 0], 105, "Vol")]},          // knob 1, encoder set 1 only
  {i: 3, trig: "90267f", actions: [act("Trigger Widget", "LPButtonWidget:0:9", "Press", ["ButtonWidget", 0, 9], null, "")]},                  // pad 3: target does not exist
  {i: 4, trig: "90277f", actions: [act("Group Mute", "LPGroup:2", "", null, null)]}];                                                          // pad 4: not editable here
const SERVER = {ok: true, project: "p.lpproj", items: [
  {ok: true, name: "G One", device: DEV, path: GPATH, rows: ROWS, pages: PAGES, project: "p.lpproj"},
  {ok: true, name: "G Other", device: OTHER, path: OPATH, rows: [], pages: PAGES, project: "p.lpproj"},
  {ok: false, name: "Broken.lpcontrolprofile", path: "G:/Broken.lpcontrolprofile", error: "expected exactly one .controllerprofile"}]};
/* the same reading of a trigger as lib\ctrl_view.js parseTrig */
function parseTrig(t){
  const m = /^(?:([a-z]):)?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?(?:#([0-9a-f]+))?$/i.exec(t);
  if (!m) return null;
  const st = parseInt(m[2], 16), type = (st & 0xF0) === 0xB0 ? "cc" : (st & 0xF0) === 0xC0 ? "pc" : "note";
  const g = {h: "hold", d: "double-tap", r: "turn / range"}[m[1] || ""] || (type === "cc" && !m[4] ? "turn / range" : "press");
  return {type, num: parseInt(m[3], 16), ch: (st & 0x0F) + 1, gesture: g, q: m[5] || ""};
}
const ptarget = (id, name) => ({id, cell: null, name, type: "button", page: 900, gone: false});
const prow = (trig, id, name, k) => ({trig, msg: parseTrig(trig), key: k, actions: [{id: "Trigger Widget", wa: "Press", subj: "", targets: [ptarget(id, name)]}], specs: [{keep: null}], orig: []});
const PROJ = {P: [prow("90247f", 101, "Rec", "p0"), prow("90257f", 102, "Play", "p1")], Q: [prow("90247f", 103, "Stop", "q0"), prow("90267f", 104, "Undo btn", "q1")]};
const store = {};                                                     // the browser's local storage, kept between two "opens" of the view
const lstore = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }};
let pending = {};                                                      // what the editor page holds as pending global edits (E.ctrlGlobals)
let undoCalls = 0;
const staged = [];                                                     // every stageGlobal call
let toasts = [], made = [], docL = {}, stageFor = [];

function openFrame(){
  made = []; toasts = []; docL = {};
  const els = {};
  const mk = id => { const e = {id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [], className: "",
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(){}, appendChild(){}, remove(){}, setAttribute(){}, insertAdjacentHTML(){}, focus(){}, click(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; },
    getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100};
    if (id === "toast") Object.defineProperty(e, "textContent", {get(){ return this._t || ""; }, set(v){ this._t = v; toasts.push(v); }});
    return e; };
  const $ = id => els[id] || (els[id] = mk(id));
  const doc = {getElementById: $, body: Object.assign(mk("body"), {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}}),
    createElement: () => { const e = mk(""); made.push(e); return e; }, addEventListener(t, f){ (docL[t] = docL[t] || []).push(f); }, querySelector: () => null, querySelectorAll: () => []};
  const parentWin = {};
  const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
  parentWin.LP_CTRL = {views: JSON.parse(JSON.stringify(VIEWS)), pictures: JSON.parse(JSON.stringify(PICS)), layout: JSON.parse(JSON.stringify(LAYOUT)), files: [], pageLinks: {}};
  parentWin.CTRL_API = {profileList: () => [{name: "P"}, {name: "Q"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: (p) => PROJ[p] || [], links: () => ({}), stageLinks(){}, canUndo: () => true, undo(){ undoCalls++; }, batch: fn => fn(), stageFor(...a){ stageFor.push(a); },
    openList(){}, applyAndPush(){}, profileOps: {info: n => ({name: n, source: "x", busy: false, refs: 0, state: "file"}), devices: () => [], create(){}, run(){}}, close(){}, shapes: () => ({}), openGlobals(){}, parseTrig, words: () => "",
    globals: () => JSON.parse(JSON.stringify(pending)),
    stageGlobal(p, g){ staged.push({path: p, g: JSON.parse(JSON.stringify(g))}); if (!g || !(g.edits || []).length) delete pending[p]; else pending[p] = JSON.parse(JSON.stringify(g)); return 1; }};
  const xhr = class { open(m, u){ this.m = m; this.u = u; } setRequestHeader(){} send(){ this.status = (this.m === "POST" && /\/api\/globals\/all$/.test(this.u)) ? 200 : 0; this.responseText = JSON.stringify(SERVER); } };
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: () => 0, clearTimeout(){},
    XMLHttpRequest: xhr, confirm: () => true, alert(){}, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: lstore, Image: class {},
    URL: {createObjectURL: () => ""}, requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
  vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
  const F = expr => vm.runInContext(expr, ctx);
  return {F, $, doc, els};
}
const click = (fr, target) => (docL.click || []).forEach(f => f({target: {closest: () => target}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}));
const lastStage = () => staged[staged.length - 1];


const G1 = "\u{1F310} G One", DEVQ = JSON.stringify(DEV);
let fr = openFrame();
const F = e => fr.F(e);
const tick = (name, on) => F(`setViewTick(${DEVQ}, ${JSON.stringify(name)}, ${on}); renderAll()`);
const padEl = id => { made.length = 0; F("renderCtrl()"); return made.find(e => e.dataset && e.dataset.c === id); };
/* 1. the edited profile is P; Q is not viewed, the global profile is ticked at first */
ck("edited profile is the first project profile", F("curProf()") === "P");
ck("global profile of this controller is ticked at first, project profile Q is not", F(`viewTick(${DEVQ}, ${JSON.stringify(G1)})`) === true && F(`viewTick(${DEVQ}, "Q")`) === false);
ck("the edited profile counts as viewed even when it has no tick", F(`viewedHas(${DEVQ}, "P")`) === true && F(`viewedHas(${DEVQ}, "Q")`) === false);
/* 2. one viewed profile per control: drawn as before, no badge */
let e = padEl("pad_2");
ck("pad 2 (mapped in P only): its target name is drawn, no badge", !!e && e.innerHTML.includes("Play") && !e.innerHTML.includes("mcount"), e && e.innerHTML);
e = padEl("pad_3");
ck("pad 3 (Q only, Q not viewed): nothing drawn on it", !!e && !e.innerHTML.includes("Undo") && !e.innerHTML.includes("mcount"), e && e.innerHTML);
/* 3. several viewed profiles on pad 1: P (Rec), G One (Rec), after ticking Q (Stop) three */
e = padEl("pad_1");
ck("pad 1 is mapped in P and in the ticked global profile: ONE badge with 2, no target name drawn", !!e && (e.innerHTML.match(/class="mcount( both)?"/g) || []).length === 1 && />2</.test(e.innerHTML) && !e.innerHTML.includes("Rec</span>") && !/>Rec</.test(e.innerHTML), e && e.innerHTML);
tick("Q", true);
e = padEl("pad_1");
ck("tick Q too: the badge says 3, still exactly one badge and no names on top of each other", !!e && (e.innerHTML.match(/class="mcount( both)?"/g) || []).length === 1 && />3</.test(e.innerHTML) && !/>(Rec|Stop)</.test(e.innerHTML), e && e.innerHTML);
ck("the tooltip lists every profile with its target", ["P:", "Q:", "G One:"].every(t => e.title.includes(t)) && e.title.includes("Rec") && e.title.includes("Stop"), e && e.title);
ck("pad 3 is used by Q and by an (invalid) global mapping: two profiles, one badge", (padEl("pad_3").innerHTML.match(/class="mcount( both)?"/g) || []).length === 1);
tick(G1, false);
e = padEl("pad_3");
ck("with the global profile hidden, pad 3 shows Q's target, no badge", !!e && e.innerHTML.includes("Undo btn") && !e.innerHTML.includes("mcount"), e && e.innerHTML);
tick(G1, true);
/* 4. the page side */
F(`st.page=0; renderAll()`);
const widHtml = k => { const h = fr.$("page").innerHTML, i = h.indexOf('data-w="' + k + '"'); if (i < 0) return null; const j = h.indexOf('data-w="', i + 5); return h.slice(i, j < 0 ? h.length : j); };
const w101 = widHtml("101"), w104 = widHtml("104");
ck("widget Rec is controlled by P and G One: one count badge on the page", !!w101 && (w101.match(/class="mcount( both)?"/g) || []).length === 1 && />2</.test(w101), w101);
ck("widget Undo btn is controlled by Q only: no badge", !!w104 && !w104.includes("mcount"), w104);
/* 5. the side panel lists every mapping with its profile, a Remove button each, and Move for those outside the edited profile */
F(`st.sel.c.clear(); st.sel.c.add("pad_1"); renderAll()`);
let side = fr.$("side").innerHTML;
ck("side panel of pad 1: the edited mapping and two viewed ones, each with Remove", (side.match(/data-del=/g) || []).length === 3, (side.match(/data-del=/g) || []).length);
ck("... profile names are written on the cards", side.includes("profile Q") && side.includes("G One"));
ck("... Move to P is offered for the two viewed profiles that are not edited (once enabled for Q, not for the global read-only?)", (side.match(/data-move=/g) || []).length === 2);
ck("... the fact is said once: one list heading, no extra note or warning line", /Also mapped in other viewed profiles \(2\)/.test(side) && !/3 viewed profiles/.test(side) && !side.includes("Also used by the viewed profile"));
ck("... the mappings come right under the heading, before the MIDI message (the Shift / Bank link is gone with the wizard)", side.indexOf("data-del=") < side.indexOf("MIDI message") && !side.includes("Make this a Shift"));
/* 6. the warning when mapping */
F(`st.sel.c.clear(); st.sel.c.add("pad_3"); renderAll()`);
const nb0 = F("binds.length"), nP0 = F(`binds.filter(b=>b.prof==="P").length`);
F(`addMap(ctrlById("pad_1"), "Long press", allT["102"], "Long Press")`);
ck("mapping a control another viewed profile uses: ONE short warning, the mapping is made", /WARNING/.test(toasts[toasts.length - 1]) && F("binds.length") === nb0 + 1 && (toasts[toasts.length - 1].match(/WARNING/g) || []).length === 1, toasts[toasts.length - 1]);
ck("... it names the other profiles", /“Q”|“G One”|G One/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
tick("Q", false); tick(G1, false);
const nb1 = F("binds.length");
F(`addMap(ctrlById("pad_4"), "Press", allT["103"], "Press")`);
ck("no other profile viewed: no warning", !/WARNING/.test(toasts[toasts.length - 1]) && F("binds.length") === nb1 + 1, toasts[toasts.length - 1]);
tick("Q", true); tick(G1, true);
F(`st.sel.c.clear(); ["pad_1","pad_3","pad_4"].forEach(i=>st.sel.c.add(i)); ["101","102","103"].forEach(k=>st.sel.w.add(k)); buildAuto("auto"); renderAll();`);
ck("mass mapping: ONE combined warning in the preview", (fr.$("side").innerHTML.match(/Warning:/g) || []).length === 1 && /control/.test(fr.$("side").innerHTML), fr.$("side").innerHTML.slice(0, 200));
F(`st.sel.c.clear(); st.sel.w.clear(); st.auto=null; st.arm=null; renderAll()`);
/* 7. remove a mapping of a viewed profile that is NOT edited: project (Q) and global */
const qBind = () => F(`binds.find(b=>b.prof==="Q"&&b.trig==="90247f")`);
const nQ = F(`binds.filter(b=>b.prof==="Q").length`);
F(`removeMap(binds.find(b=>b.prof==="Q"&&b.trig==="90247f"))`);
ck("remove in the viewed (not edited) project profile Q: the row is gone and a del change is recorded", F(`binds.filter(b=>b.prof==="Q").length`) === nQ - 1 && F(`st.changes.some(c=>c.kind==="del"&&c.b.prof==="Q")`));
ck("... P is unchanged", F(`binds.filter(b=>b.prof==="P").length`) === nP0 + 2);
const nG = F(`binds.filter(b=>b.glob).length`);
F(`removeMap(binds.find(b=>b.glob&&b.trig==="90247f"))`);
ck("remove in the viewed (not edited) global profile: the row is gone and a del change is recorded", F(`binds.filter(b=>b.glob).length`) === nG - 1 && F(`st.changes.some(c=>c.kind==="del"&&c.b.glob)`));
const u0 = undoCalls; fr.$("undoBtn").onclick(); fr.$("undoBtn").onclick();
ck("Undo asks the editor to take a step back each time", undoCalls === u0 + 2);
pending = {}; fr = openFrame();
/* 8. move a mapping of a viewed profile into the edited profile */
const pN = F(`binds.filter(b=>b.prof==="P").length`);
ck("Move is disabled for a mapping already in the edited profile, with a reason", F(`moveWhyNot(binds.find(b=>b.prof==="P"))`) !== "");
ck("Move is allowed for a widget mapping in viewed Q", F(`moveWhyNot(binds.find(b=>b.prof==="Q"&&b.trig==="90267f"))`) === "", F(`moveWhyNot(binds.find(b=>b.prof==="Q"&&b.trig==="90267f"))`));
F(`moveMap(binds.find(b=>b.prof==="Q"&&b.trig==="90267f"))`);
ck("Move: the control is also mapped in a third viewed profile, so the clash dialog opens first and nothing moved yet", fr.$("clashDlg").style.display === "flex" && F(`binds.filter(b=>b.prof==="P").length`) === pN);
fr.$("clashKeep").onclick();
ck("move from viewed project profile Q to the edited P: P has it, Q does not", F(`binds.filter(b=>b.prof==="P").length`) === pN + 1 && F(`binds.some(b=>b.prof==="P"&&b.trig==="90267f"&&b.actions[0].targets[0].id===104)`) && !F(`binds.some(b=>b.prof==="Q"&&b.trig==="90267f")`));
const gMoved = F(`binds.filter(b=>b.glob&&b.trig==="90257f#0001").length`);
ck("Move of a mapping with a Shift layer is refused until that layer is shown, with a reason", F(`moveWhyNot(binds.find(b=>b.glob&&b.trig==="90257f#0001"))`) !== "");
F(`st.bank[${DEVQ}][0]=1`);
ck("... with the layer shown it is allowed", F(`moveWhyNot(binds.find(b=>b.glob&&b.trig==="90257f#0001"))`) === "", F(`moveWhyNot(binds.find(b=>b.glob&&b.trig==="90257f#0001"))`));
F(`moveMap(binds.find(b=>b.glob&&b.trig==="90257f#0001"))`);
ck("move from the viewed global profile to the edited project profile P", F(`binds.filter(b=>b.glob&&b.trig==="90257f#0001").length`) === gMoved - 1 && F(`binds.some(b=>b.prof==="P"&&b.trig==="90257f#0001")`));
ck("Group Mute (read-only global action) cannot be moved", F(`moveWhyNot(binds.find(b=>b.glob&&b.trig==="90277f"))`) !== "");
F(`st.bank[${DEVQ}][0]=0`);
/* 9. edit a global profile like a project profile: select it as the edited profile, map, remove, change */
fr = openFrame(); F(`st.page=0`);
F(`$("profSel").onchange({target:{value:${JSON.stringify(G1)}}})`);
ck("choosing a global profile in 'Active profile' makes it the edited profile", F("isGlob(curProf())") && F("viewedGlob().name") === "G One");
ck("the edit dropdown lists project and global profiles in two groups and 'Open another file'", /Project profiles/.test(fr.$("profSel").innerHTML) && /Global profiles/.test(fr.$("profSel").innerHTML) && /Open another file/.test(fr.$("profSel").innerHTML));
ck("an edited global profile is viewed even if its tick is off", (tick(G1, false), F(`viewedHas(${DEVQ}, ${JSON.stringify(G1)})`)) === true);
tick(G1, true);
const nG2 = F("binds.length");
F(`addMap(ctrlById("pad_2"), "Press", allT["103"], "Press")`);
F(`addMap(ctrlById("knob_2~q0002"), "Turn", allT["105"], "Value")`);
ck("Map works in the edited global profile", F("binds.length") === nG2 + 2 && F(`binds.filter(b=>b.isNew&&b.glob).length`) === 2);
F(`removeMap(binds.find(b=>b.glob&&b.trig==="90247f"))`);
F("flush()");
const last = staged[staged.length - 1];
ck("Remove + Map in the global profile are staged for the saved copy (same flow as a project profile)", !!last && last.path === GPATH && last.g.edits.some(x => x.trig === "90247f" && x.remove) && last.g.edits.length === 3, last && JSON.stringify(last.g.edits));
ck("New is enabled; Copy, Rename and Delete are disabled for a global profile, each with a reason", F(`$("pNew").disabled`) === false && ["pCopy", "pRen", "pDel"].every(i => fr.$(i).disabled === true && fr.$(i).title.length > 10));
/* 10. switching back: a project profile again offers all four buttons (when it has no unsaved edits) */
F(`$("profSel").onchange({target:{value:"P"}})`);
ck("switching back to a project profile: Copy is enabled again", fr.$("pCopy").disabled === false);
/* 11. remembered ticks and remembered extra files */
tick("Q", true); tick(G1, false);
fr = openFrame();
ck("ticks of project and global profiles are remembered after a reload", F(`viewTick(${DEVQ}, "Q")`) === true && F(`viewTick(${DEVQ}, ${JSON.stringify(G1)})`) === false);
ck("the View button shows how many profiles are viewed", /View profiles \(2\)/.test(fr.$("viewBtn").textContent), fr.$("viewBtn").textContent);
ck("the panel has a checkbox per profile, the edited one disabled", /data-vw="P"[^>]*disabled/.test(fr.$("viewPanel").innerHTML) && /data-vw="Q"[^>]*checked/.test(fr.$("viewPanel").innerHTML), fr.$("viewPanel").innerHTML.slice(0, 400));
/* part 0a: first-time default ticks: of "<name>" and "<name>_edited" only the edited one */
{
  const r = JSON.parse(F(`JSON.stringify((()=>{ const keep=GP.items; const mk=(n,d)=>({name:n,device:d,key:"k:"+n});
    GP.items=[mk("Pads","d1"),mk("Pads_edited","d1"),mk("Solo","d1"),mk("Keys","d1"),mk("Keys_edited","d1"),mk("Keys_edited2","d1"),mk("Keys_edited_3","d1"),mk("Pads","d2")];
    const o=GP.items.map(g=>defaultGlobTick(g)); GP.items=keep; return o; })())`));
  ck("0a: original beside its _edited copy is not ticked, the edited one is", r[0] === false && r[1] === true, JSON.stringify(r));
  ck("0a: a profile on its own stays ticked; the same name on another device too", r[2] === true && r[7] === true, JSON.stringify(r));
  ck("0a: _edited, _edited2, _edited_3: only the highest number is ticked", r[3] === false && r[4] === false && r[5] === false && r[6] === true, JSON.stringify(r));
}
process.exit(fails ? 1 : 0);
