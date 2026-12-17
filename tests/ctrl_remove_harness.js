"use strict";
/* Point 8 (removing one Shift / Bank button never changes the numbers of any other state).
   usage: node ctrl_remove_harness.js <lib dir> <data.json {views, pictures}> <command json>
   command {dev, remove: <button id>}  -> the banks the page stages when that button is removed (the page's own Remove)
   command {dev, eval: [expressions]} -> their values (used to click Shift / secondary buttons and read the line above the photo)
   command {dev, enum: true, gone: [<button ids>]} -> every trigger the page writes for every control in every state, as lines;
        states whose key is one of the removed buttons (not the first key of a bank, the plain set) are left out.
   Output: JSON. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, dataFile, cmdJson] = process.argv.slice(2), CMD = JSON.parse(cmdJson);
const DATA = JSON.parse(fs.readFileSync(dataFile, "utf8"));
const parentWin = {};
const pctx = vm.createContext({window: parentWin, JSON, Object, Array, Set, Math, Number, String, console, document: {getElementById: () => null}});
const els = {}, docL = {};
const mk = id => ({id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [], className: "",
  classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(){}, appendChild(){}, remove(){}, setAttribute(){}, insertAdjacentHTML(){}, focus(){}, click(){},
  querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; },
  getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100});
const $ = id => els[id] || (els[id] = mk(id));
const doc = {getElementById: $, body: Object.assign(mk("body"), {}), createElement: () => mk(""), addEventListener(t, f){ (docL[t] = docL[t] || []).push(f); }, querySelector: () => null, querySelectorAll: () => []};
const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
const it = (kind, id, label, type, x, y) => ({kind, id, label, color: "#888", frame: [x, y, 1, 1], gestures: [], type});
parentWin.LP_CTRL = {views: DATA.views, pictures: DATA.pictures, files: [], pageLinks: {}, groups: [],
  layout: [{sid: 900, n: 1, name: "Page one", rows: 4, cols: 8, items: [it("button", 101, "Rec", "ButtonWidget", 0, 0)]}]};
const noop = () => {};
parentWin.CTRL_API = {profileList: () => [{name: "P"}], devicesOf: () => Object.fromEntries(Object.keys(DATA.views).map(k => [k, "dev.file"])), effective: () => [], links: () => ({}), stageLinks: noop, stageFor: noop,
  openList: noop, close: noop, shapes: () => ({}), openGlobals: noop, stageShapes: () => 1, words: () => "", globals: () => ({}), stageGlobal: () => 1,
  parseTrig: () => null, batch: f => f(), canUndo: () => false, undo: noop, pendingN: () => 0, appliedN: () => 0, numbers: () => ({})};
let STAGED = null;
parentWin.CTRL_API.stageNumbers = (k, c, a, b, nb) => { STAGED = JSON.parse(JSON.stringify(nb)); };
const xhr = class { open(){} setRequestHeader(){} send(){ this.status = 0; this.responseText = "{}"; } };
const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: () => 0, clearTimeout: noop,
  XMLHttpRequest: xhr, confirm: () => true, alert: noop, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: {getItem: () => null, setItem: noop}, Image: class {},
  URL: {createObjectURL: () => ""}, requestAnimationFrame: () => 0, navigator: {}, getComputedStyle: () => ({})});
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
const F = e => vm.runInContext(e, ctx);
const di = JSON.parse(F("JSON.stringify(DEVICES.map(d=>d.key))")).indexOf(CMD.dev);
if (di < 0) throw new Error("no such device " + CMD.dev);
F(`st.dev=${di}`);
if (CMD.eval){   // {dev, eval: [expressions]} -> the value of each, in order (clicks are switchFn(fnById(id)))
  const res = CMD.eval.map(e => { try { return F(e); } catch (x) { return "ERR " + x; } });
  process.stdout.write(JSON.stringify({res}));
} else if (CMD.remove){
  try { F(`setRemove(${JSON.stringify(CMD.remove)})`); } catch (e) { /* drawing the page is not needed here */ }
  process.stdout.write(JSON.stringify({banks: STAGED}));
} else {
  const T = '{kind:"button", wid:101, label:"Rec", parentKind:"button", cell:null}', G = ["Press", "Double press", "Long press", "Turn"], gone = new Set(CMD.gone || []), out = new Set();
  const banks = JSON.parse(F("JSON.stringify(dev().banks.map(b=>b.keys.map(k=>k.id||'')))"));
  const rec = (bi, vec) => {
    if (bi === banks.length){
      F(`st.bank[dev().key]=${JSON.stringify(vec)}`);
      const list = JSON.parse(F(`JSON.stringify(controls().map(c=>({id:c.id, shape:c.shape||c.id, trigs:${JSON.stringify(G)}.map(g=>{ if (c.noNum||c.num==null) return null; return newBinding(c, g, ${T}, "Press").trig; })})))`));
      list.forEach(c => c.trigs.forEach((t, gi) => { if (t) out.add([CMD.dev, c.shape, G[gi], t].join(" | ") + (c.id.includes("~b") ? "  [" + c.id.split("~b")[1] + "]" : "")); }));
      return;
    }
    for (let i = 0; i < banks[bi].length; i++){ if (i > 0 && gone.has(banks[bi][i])) continue; rec(bi + 1, vec.concat(i)); }
  };
  rec(0, []);
  process.stdout.write(JSON.stringify({lines: [...out].sort()}));
}
