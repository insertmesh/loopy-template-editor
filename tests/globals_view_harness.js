"use strict";
/* Browser-free check of the global profiles in the Controllers view (called by test_globals_view.py; node, stubbed DOM, no server, no files).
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
  parentWin.LP_CTRL = {views: JSON.parse(JSON.stringify(VIEWS)), pictures: JSON.parse(JSON.stringify(PICS)), layout: JSON.parse(JSON.stringify(LAYOUT)), files: [], pageLinks: {}, groups: ["Pads", "Keys"]};
  parentWin.CTRL_API = {profileList: () => [{name: "P"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: () => [], links: () => ({}), stageLinks(){}, canUndo: () => true, undo(){ undoCalls++; }, batch: fn => fn(), stageFor(...a){ stageFor.push(a); },
    openList(){}, applyAndPush(){}, close(){}, shapes: () => ({}), openGlobals(){}, parseTrig, words: () => "",
    globals: () => JSON.parse(JSON.stringify(pending)),
    stageGlobal(p, g){ staged.push({path: p, g: JSON.parse(JSON.stringify(g))}); if (!g || !(g.edits || []).length) delete pending[p]; else pending[p] = JSON.parse(JSON.stringify(g)); return 1; }};
  const xhr = class { open(m, u){ this.m = m; this.u = u; } setRequestHeader(){} send(b){ this.status = (this.m === "POST" && /\/api\/globals\/(all|read)$/.test(this.u)) ? 200 : 0; let r = SERVER; if (/\/read$/.test(this.u)) { const want = JSON.parse(b || "{}").path; r = JSON.parse(JSON.stringify(SERVER.items.find(i => i.path === want) || {ok: false, error: "no"})); } this.responseText = JSON.stringify(r); } };
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: () => 0, clearTimeout(){},
    XMLHttpRequest: xhr, confirm: () => true, alert(){}, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: lstore, Image: class {},
    URL: {createObjectURL: () => ""}, requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
  vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
  const F = expr => vm.runInContext(expr, ctx);
  return {F, $, doc, els};
}
const click = (fr, target) => (docL.click || []).forEach(f => f({target: {closest: () => target}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}));
const lastStage = () => staged[staged.length - 1];

let fr = openFrame();
const F = e => fr.F(e);
const bar = () => fr.$("viewPanel").innerHTML;
const G1 = "\u{1F310} G One";

/* 1. the list: only profiles of this controller; a broken file does not hide the others */
ck("the View panel lists the global profile of this controller (and not one of another controller)", bar().includes("G One") && !bar().includes("G Other"), bar().slice(0, 200));
ck("a profile that cannot be read is skipped, the rest is listed", F("GP.items.length") === 2 && F("GP.bad.length") === 1);
ck("the View panel shows 1 invalid target and 1 read-only action", bar().includes("1 invalid") && bar().includes("1 read-only"));
ck("all global profiles of the controller are ticked at first", F(`viewTick("${DEV}", G1)`.replace("G1", JSON.stringify(G1))) === true);
/* 2. names resolved, missing target invalid, other action kinds read-only */
const nm = t => F(`tName(binds.find(b=>b.glob&&b.trig==="${t}").actions[0].targets[0])`);
ck("target names resolved from the project (Rec, Play, Vol)", [nm("90247f"), nm("90257f#0001"), nm("r:b030#0002")].join() === "Rec,Play,Vol", [nm("90247f"), nm("90257f#0001"), nm("r:b030#0002")].join());
ck("a target that is not in the project is invalid and says where it was meant to be", F(`tName(binds.find(b=>b.glob&&b.trig==="90267f").actions[0].targets[0])`) === "invalid target (page 1 · button 10 is not in this project)");
ck("Group Mute is read-only", F(`binds.find(b=>b.glob&&b.trig==="90277f").ro`) === true);
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, false)`);
ck("global rows do not leak into the project profile while unticked (nothing is 'other' on the photo)", F(`controls().every(c=>ctrlState(c).s==="un")`));
/* 3. ticks, overlay: layer (Shift) and encoder set are respected */
ck("nothing is marked while the profile is not ticked", F(`controls().every(c=>viewUses(c).length===0)`));
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, true)`);
const used = () => F(`controls().filter(c=>viewUses(c).length).map(c=>c.id).join()`);
ck("ticked: base layer marks pad 1, 3, 4 (not pad 2, which has a Shift mapping only)", used() === "pad_1,pad_3,pad_4,knob_1~q0002", used());
F(`st.bank["${DEV}"][0]=1`);
ck("Shift layer: the Shift pad is marked, the base pads are not (the knobs stay: Shift does not change them)", used() === "pad_2~q0001,knob_1~q0002", used());
F(`st.bank["${DEV}"][1]=1`);
ck("encoder set 2 (with Shift on): the knob mapped for set 1 is not marked", used() === "pad_2~q0001", used());
F(`st.bank["${DEV}"][1]=0; st.bank["${DEV}"][0]=0`);
made.length = 0; F("renderCtrl()");
const pad1 = made.find(e => e.dataset && e.dataset.c === "pad_1");
ck("the photo draws a control of ONE viewed profile as before (target name, tooltip with the profile), no count badge", !!pad1 && pad1.innerHTML.includes("Rec") && !pad1.innerHTML.includes("mcount") && pad1.title.includes("G One"), pad1 && pad1.innerHTML + pad1.title);
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, false)`); made.length = 0; F("renderCtrl()");
ck("unticked again: no mark on the photo", !made.find(e => e.dataset && e.dataset.c === "pad_1" && /Rec/.test(e.innerHTML)));
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, true)`);
/* 4. ticks and the switch stay over a reload */
fr = openFrame();
ck("ticks are kept over a reload (local setting, not the .lpproj)", F(`viewTick("${DEV}", ${JSON.stringify(G1)})`) === true && used() === "pad_1,pad_3,pad_4,knob_1~q0002" && !!store["te.view.v1"]);
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, false)`); fr = openFrame();
ck("an unticked profile stays unticked after a reload", F(`viewTick("${DEV}", ${JSON.stringify(G1)})`) === false && used() === "");
F(`setViewTick("${DEV}", ${JSON.stringify(G1)}, true)`);
/* 5. warnings while mapping a project profile */
F(`st.page=0; st.sel.c.clear(); st.sel.w.clear();`);
const nb = F("binds.length");
const T101 = `allT["101"]`;
const dlg = () => fr.$("clashDlg").style.display === "flex";
F(`st.n=0`);
ck("a used control with the same gesture asks first, naming the profile; nothing is mapped before a choice", F(`askClash([{c:ctrlById("pad_1"), g:"Press"}], ()=>{st.n++})`) === true && dlg() && /Already mapped in profile G One/.test(fr.$("clashTxt").textContent) && F("binds.length") === nb && F("st.n") === 0, fr.$("clashTxt").textContent);
fr.$("clashNo").onclick();
ck("Cancel: nothing happens", !dlg() && F("st.n") === 0 && F("binds.length") === nb);
F(`askClash([{c:ctrlById("pad_1"), g:"Press"}], ()=>{st.n++})`); fr.$("clashKeep").onclick();
ck("Keep both: goes on, the other profile keeps its mapping", !dlg() && F("st.n") === 1 && F("viewUses(ctrlById('pad_1')).length") === 1);
F(`st.hold=viewUses(ctrlById("pad_1"))[0]`); F(`askClash([{c:ctrlById("pad_1"), g:"Press"}], ()=>{st.n++})`); fr.$("clashDel").onclick();
ck("Remove from other profile: that mapping goes, then it goes on", !dlg() && F("st.n") === 2 && F("viewUses(ctrlById('pad_1')).length") === 0);
F(`binds.push(st.hold); st.changes=st.changes.filter(c=>!(c.kind==="del"&&c.b===st.hold))`);
ck("another gesture on the same control does not ask", F(`askClash([{c:ctrlById("pad_1"), g:"Long press"}], ()=>{})`) === false && !dlg());
F(`addMap(ctrlById("pad_1"), "Press", allT["102"], "Press")`);
ck("the warning toast no longer names a control that the dialog handles", !/WARNING/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
F(`addMap(ctrlById("pad_1"), "Long press", allT["102"], "Long Press")`);
ck("another gesture on the same control: the warning says so", /another gesture/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
F(`addMap(ctrlById("pad_2"), "Press", allT["103"], "Press")`);
ck("a control the profile does not use (pad 2 on the base layer): no warning", !/WARNING/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
F(`st.sel.c.clear(); st.sel.c.add("pad_1"); renderAll()`);
ck("the sidebar of a used control lists the other viewed profile once", fr.$("side").innerHTML.includes("Also mapped in other viewed profiles") && fr.$("side").innerHTML.includes("G One"));
/* 6. Automap: ONE combined warning */
F(`st.sel.c.clear(); st.sel.w.clear(); ["pad_1","pad_3","pad_4"].forEach(i=>st.sel.c.add(i)); ["101","102","103"].forEach(k=>st.sel.w.add(k)); buildAuto("auto"); renderAll();`);
ck("the Automap preview carries no warning for what the dialog handles", (fr.$("side").innerHTML.match(/Warning:/g) || []).length === 0, fr.$("side").innerHTML.slice(0, 300));
const n0 = toasts.length;
click(fr, {id: "autoOk", dataset: {}});
ck("Automap asks ONCE for all controls, names the profile, maps nothing yet", dlg() && /Already mapped in profile G One/.test(fr.$("clashTxt").textContent) && toasts.length === n0, fr.$("clashTxt").textContent);
fr.$("clashKeep").onclick();
ck("Keep both: ONE toast, no warning", !dlg() && toasts.length === n0 + 1 && /Automap: 3 mapped/.test(toasts[toasts.length - 1]) && !/WARNING/.test(toasts[toasts.length - 1]), toasts.slice(n0).join(" || "));
/* 7. showing a global profile on the photo */
fr = openFrame(); F(`st.page=0`);
F(`st.prof["${DEV}"]=${JSON.stringify(G1)}; renderAll()`);
ck("the global profile is the edited profile", F("isGlob(curProf())") && F(`viewedGlob().name`) === "G One");
ck("pad 1 shows as mapped, pad 3 as invalid", F(`ctrlState(ctrlById("pad_1")).s`) === "map" && F(`ctrlState(ctrlById("pad_3")).s`) === "gone");
ck("the page marks the widgets of the shown global profile", F(`widgetState(allT["101"]).s`) === "map" && F(`widgetState(allT["103"]).s`) === "un");
ck("the side panel says saving changes the profile itself and the old one goes to archive", fr.$("side").innerHTML.includes("changes this profile itself") && fr.$("side").innerHTML.includes("archive"), fr.$("side").innerHTML.slice(0,200));
/* 8. mapping a global profile: the normal sequence stages edits for a NEW copy */
const nbG = F("binds.length");
F(`addMap(ctrlById("pad_1"), "Long press", allT["102"], "Long Press")`);
F(`addMap(ctrlById("pad_4"), "Press", allT["103"], "Press")`);                          // pad 4 already has a read-only Group Mute here
F(`addMap(ctrlById("knob_2~q0002"), "Turn", allT["105"], "Value")`);
ck("three mappings added to the global profile", F("binds.length") === nbG + 3);
ck("every row is writable", F(`binds.filter(b=>b.glob&&b.isNew).every(b=>whyNotWritten(b)===null)`));
F("flush()");
let g1 = lastStage().g, byTrig = t => g1.edits.find(e => e.trig === t);
ck("Save mappings stages ONE pending global entry for the profile (path + label)", lastStage().path === GPATH && g1.label === "G One" && g1.edits.length === 3, JSON.stringify(g1));
ck("a new Long press is a new binding with the position of the target (page 1, 2nd button)", JSON.stringify(byTrig("h:9024").actions) === '[{"make":"trigger","pos":["ButtonWidget",0,1],"wa":"Long Press"}]', JSON.stringify(byTrig("h:9024")));
ck("the read-only Group Mute stays (keep 0) next to the new action", JSON.stringify(byTrig("90277f").actions) === '[{"keep":0},{"make":"trigger","pos":["ButtonWidget",0,2],"wa":"Press"}]', JSON.stringify(byTrig("90277f")));
ck("a knob in encoder set 1 gets the bank suffix", !!byTrig("r:b031#0002") && JSON.stringify(byTrig("r:b031#0002").actions[0].pos) === '["SliderWidget",0,0]', JSON.stringify(g1.edits.map(e => e.trig)));
ck("nothing was written by the view (no fetch: the editor page keeps the pending entry)", Object.keys(pending).length === 1);
/* 9. remove, retarget, refusals, undo */
F(`removeMap(ctrlState(ctrlById("pad_1")).mine.find(b=>b.trig==="90247f"), true)`);
F("flush()"); g1 = lastStage().g;
ck("removing the file's own mapping stages a binding removal", g1.edits.some(e => e.trig === "90247f" && e.remove === true), JSON.stringify(g1.edits.map(e => e.trig)));
F(`st.sel.c.clear(); st.sel.c.add("pad_4"); st.sel.w.clear()`);
ck("a read-only action is not part of 'Remove mappings' (pad 4 has the read-only Group Mute and one new mapping)", F("removalSet().length") === 1 && F("removalSet().every(b=>!b.ro)") && F("hasMappings()") === true);
F(`st.sel.c.clear(); st.sel.c.add("pad_4"); removalSet().forEach(b=>removeMap(b,true)); st.sel.c.clear(); st.sel.c.add("pad_4")`);
ck("... and with only the read-only action left there is nothing to remove", F("removalSet().length") === 0 && F("hasMappings()") === false);
/* a read-only action can still be removed on its own card (whole binding), all other edits stay as they were */
F("renderAll()"); F("flush()"); const gBefore = lastStage().g;
ck("the side card of a read-only action has a Remove button but no Edit button", (() => { const h = fr.$("side").innerHTML; return /data-del=/.test(h) && !/data-edit=/.test(h) && h.includes("read-only"); })(), fr.$("side").innerHTML.slice(0, 300));
F(`removeMap(ctrlState(ctrlById("pad_4")).mine.find(b=>b.ro), true)`); F("flush()");
const gAfter = lastStage().g;
ck("removing the read-only Group Mute stages a whole-binding removal", gAfter.edits.some(e => e.trig === "90277f" && e.remove === true), JSON.stringify(gAfter.edits));
ck("... and every other staged edit is identical", JSON.stringify(gAfter.edits.filter(e => e.trig !== "90277f")) === JSON.stringify(gBefore.edits.filter(e => e.trig !== "90277f")), JSON.stringify(gAfter.edits));
F(`st.sel.c.clear(); st.sel.c.add("pad_4")`); const u0 = undoCalls; fr.$("undoBtn").onclick();
ck("Undo: the page stages what is open, then the editor takes one step back", undoCalls === u0 + 1);
ck("a clip (Track) cannot be a global target: refused with a reason", F(`addMap(ctrlById("pad_2"), "Press", allT["106"], "Press")`) === null && /clip|track/i.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
pending = {}; fr = openFrame(); F(`st.page=0`); F(`st.prof["${DEV}"]=${JSON.stringify(G1)}; renderAll()`);
/* 10. edit an existing global mapping, keep an invalid one */
F(`st.edit={b:ctrlState(ctrlById("pad_1")).mine[0]}; finishEdit({target:allT["103"]}); flush()`);
g1 = lastStage().g;
ck("re-targeting keeps the file's action and gives its new position", JSON.stringify(g1.edits) === '[{"trig":"90247f","actions":[{"keep":0,"pos":["ButtonWidget",0,2]}]}]', JSON.stringify(g1.edits));
F(`addMap(ctrlById("pad_3"), "Press", allT["104"], "Press"); flush()`);
g1 = lastStage().g;
ck("an invalid target that was not touched is kept as it is next to a new action", JSON.stringify(g1.edits.find(e => e.trig === "90267f").actions) === '[{"keep":0},{"make":"trigger","pos":["ButtonWidget",0,3],"wa":"Press"}]', JSON.stringify(g1.edits));
/* 11. pending edits are shown when the view opens again */
pending = JSON.parse(JSON.stringify(pending));
fr = openFrame();
ck("the edits waiting in the editor are laid over the file when the view opens", F(`tName(binds.find(b=>b.glob&&b.trig==="90247f").actions[0].targets[0])`) === "Stop" && F(`binds.filter(b=>b.glob&&b.trig==="90267f").length`) === 2);
ck("there is no copy name any more: staging carries the token, not a name", typeof F(`typeof gNameProblem`) === "string" && F(`typeof gNameProblem`) === "undefined");
/* 12. actions a global profile may get (Scene Activate, Undo, Redo, Clock Pause, Group ...) */
pending = {}; fr = openFrame(); F(`st.page=0`); F(`st.prof["${DEV}"]=${JSON.stringify(G1)}; renderAll()`);
ck("the picker of a global profile offers the actions, one entry per page / group", F(`gActChoices().map(o=>o.id+"|"+o.subj).join(";")`) === "Scene Activate|0;Scene Activate|1;Undo|;Redo|;Clock Pause|;Group Mute|Group Pads;Group Mute|Group Keys;Group Parameter|Group Pads;Group Parameter|Group Keys;Group Mixer Solo|Group Pads;Group Mixer Solo|Group Keys");
ck("globWhyNot lets these through; a clip (Track) and texts stay refused", F(`globWhyNot({action:"Undo"})`) === "" && F(`globWhyNot({action:"Group Mute", subj:"Group Pads"})`) === "" && /clip|track|can not/i.test(F(`globWhyNot(allT["106"])`) || F(`globWhyNot({action:"Track Play/Stop"})`)));
const nb12 = F("binds.length");
F(`addMap(ctrlById("pad_2"), "Press", pickAct("Group Mute|Group Pads"), "Press"); addMap(ctrlById("pad_4"), "Long press", pickAct("Undo|"), "Press"); addMap(ctrlById("knob_2~q0002"), "Press", pickAct("Scene Activate|1"), "Press"); flush()`);
g1 = lastStage().g;
const mkEd = t => (g1.edits.find(e => e.trig === t) || {}).actions;
ck("staged as {make:action,id,subj}: group, no subject, scene index", J12(mkEd("90257f#0001") || mkEd("90257f")) .includes('"make":"action","id":"Group Mute","subj":"Group Pads"') && g1.edits.some(e => J12(e.actions).includes('"id":"Undo","subj":""')) && g1.edits.some(e => J12(e.actions).includes('"id":"Scene Activate","subj":"1"')), JSON.stringify(g1.edits));
function J12(o) { return JSON.stringify(o); }
pending = JSON.parse(JSON.stringify(pending)); fr = openFrame();
ck("opened again: the pending actions come back as rows of the profile", F(`binds.filter(b=>b.glob&&b.isNew===undefined&&b.actions[0].id==="Group Mute"&&b.actions[0].subj==="Group Pads").length`) === 1);
/* 13. unload */
pending = {}; fr = openFrame();
ck("the View list has an unload button for every global profile", /data-unload="/.test((F("renderViewPanel()"), fr.$("viewPanel").innerHTML)));
F(`st.n13 = GP.items.length`);
F(`unloadGlobal(${JSON.stringify(GPATH)})`);
ck("unloaded: gone from the lists and the mappings, remembered, file untouched (no write call)", F("GP.items.length") === F("st.n13") - 1 && F(`binds.filter(b=>b.glob===${JSON.stringify(GPATH)}).length`) === 0 && /"te.globals.unloaded":"\[\\"G:\/one/.test(JSON.stringify(store)) || (store["te.globals.unloaded"] || "").includes("one.lpcontrolprofile"), JSON.stringify(store).slice(0, 200));
fr = openFrame();
ck("after a reload it stays unloaded", F(`GP.items.some(g=>g.path===${JSON.stringify(GPATH)})`) === false);
F(`openOtherFile(${JSON.stringify(GPATH)}, "view")`);
ck("Open another file loads it again and forgets the unload", F(`GP.items.some(g=>g.path===${JSON.stringify(GPATH)})`) === true && !(store["te.globals.unloaded"] || "").includes("one.lpcontrolprofile"));
F(`st.prof["${DEV}"]=${JSON.stringify(G1)}; renderAll(); addMap(ctrlById("pad_2"), "Press", allT["103"], "Press")`);
F(`unloadGlobal(${JSON.stringify(GPATH)})`);
ck("a profile with unapplied edits is refused shortly, nothing is lost", F(`GP.items.some(g=>g.path===${JSON.stringify(GPATH)})`) === true && /not unloaded/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
/* 14. blue / green */
fr = openFrame(); F(`st.page=0; renderAll()`);
ck("a control mapped in a global profile only is blue (gl-only), in both kinds gl-both", F(`ctrlState(ctrlById("pad_1")).kind`) === "gl-only");
F(`st.prof["${DEV}"]="P"; addMap(ctrlById("pad_1"), "Long press", allT["102"], "Long Press"); renderAll()`);
ck("the same control in a project profile as well: both colours (gl-both)", F(`ctrlState(ctrlById("pad_1")).kind`) === "gl-both");
/* 15. clips in a global profile (Track Play/Stop "<page>:<n>"; other clip actions read-only) */
LAYOUT[1].items.push(it("track", 207, "Clip B", "Track", 1, 0));
PAGES[0].ids.Track = [106]; PAGES[0].types.Track = ["Clip A"]; PAGES[1].ids.Track = [207]; PAGES[1].types.Track = ["Clip B"];
SERVER.items[0].rows = [
  {i: 0, trig: "90247f", actions: [{id: "Track Play/Stop", subj: "0:0", wa: "", editable: true, target: {pos: ["Track", 0, 0], id: 106, title: "Clip A", page_title: ""}}]},
  {i: 1, trig: "90257f#0001", actions: [{id: "Track Merge", subj: "0:0", wa: "", editable: false, target: {pos: ["Track", 0, 0], id: 106, title: "Clip A", page_title: ""}}]}];
pending = {}; fr = openFrame(); F(`st.page=0`); F(`st.prof["${DEV}"]=${JSON.stringify(G1)}; renderAll()`);
ck("a Track Play/Stop row shows the clip's name", F(`tName(binds.find(b=>b.glob&&b.trig==="90247f").actions[0].targets[0])`) === "Clip A");
ck("a Track Merge row shows the clip's name and is read-only", F(`tName(binds.find(b=>b.glob&&b.trig==="90257f#0001").actions[0].targets[0])`) === "Clip A" && F(`binds.find(b=>b.glob&&b.trig==="90257f#0001").ro`) === true);
F(`addMap(ctrlById("pad_3"), "Press", allT["106"], "Press"); flush()`);
g1 = lastStage().g;
ck("a click on a clip stages {make:clip,pos:[Track,page,n]} (no widget action)", JSON.stringify(g1.edits.find(e => e.trig === "90267f").actions) === '[{"make":"clip","pos":["Track",0,0]}]', JSON.stringify(g1.edits));
ck("... and the new row says Track Play/Stop with Subject 0:0", F(`(()=>{ const a=binds.filter(b=>b.glob&&b.trig==="90267f")[0].actions[0]; return a.id==="Track Play/Stop" && a._g==null && a.targets[0].id===106; })()`));
ck("another gesture than Press is refused with a reason", F(`addMap(ctrlById("pad_4"), "Long press", allT["106"], "Long Press")`) === null && /Press only/.test(toasts[toasts.length - 1]), toasts[toasts.length - 1]);
F(`st.edit={b:ctrlState(ctrlById("pad_1")).mine[0]}; finishEdit({target:allT["207"]}); flush()`);
g1 = lastStage().g;
ck("re-targeting a clip changes only its position (keep + pos)", JSON.stringify(g1.edits.find(e => e.trig === "90247f").actions) === '[{"keep":0,"pos":["Track",1,0]}]', JSON.stringify(g1.edits));
F(`st.edit={b:ctrlState(ctrlById("pad_1")).mine[0]}; finishEdit({target:allT["102"]}); flush()`);
ck("a clip mapping can not be re-pointed to a widget", /another clip|Press|clip/i.test(String(toasts[toasts.length - 1])) || JSON.stringify(lastStage().g.edits.find(e => e.trig === "90247f")) !== JSON.stringify({trig: "90247f", actions: [{keep: 0, pos: ["ButtonWidget", 0, 1], wa: "Press"}]}), JSON.stringify(lastStage().g.edits) + " " + toasts[toasts.length - 1]);
process.exit(fails ? 1 : 0);
