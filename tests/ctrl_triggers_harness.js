"use strict";
/* Prints every trigger the Controllers page would write, for every control of every controller in every state, for the four gestures.
   usage: node ctrl_triggers_harness.js <lib dir> <data.json {views, pictures}> <old|new>
   old = the page before the layers block became banks (states: layer x encoder set x banks); new = every combination of bank states.
   Output: one sorted line per  device | shape | gesture | trigger  (a shape that is shown in two states with the same trigger counts once). */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, dataFile, mode] = process.argv.slice(2);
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
const xhr = class { open(){} setRequestHeader(){} send(){ this.status = 0; this.responseText = "{}"; } };
const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: () => 0, clearTimeout: noop,
  XMLHttpRequest: xhr, confirm: () => true, alert: noop, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: {getItem: () => null, setItem: noop}, Image: class {},
  URL: {createObjectURL: () => ""}, requestAnimationFrame: () => 0, navigator: {}, getComputedStyle: () => ({})});
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
const F = e => vm.runInContext(e, ctx);
const out = new Set();
const n = F("DEVICES.length");
const T = '{kind:"button", wid:101, label:"Rec", parentKind:"button", cell:null}';
for (let di = 0; di < n; di++){
  F(`st.dev=${di}`);
  const key = F("dev().key");
  const emit = () => {
    const list = JSON.parse(F(`JSON.stringify(controls().map(c=>({id:c.id, shape:c.shape||c.id, noNum:!!c.noNum, trigs:["Press","Double press","Long press","Turn"].map(g=>{ if (c.noNum||c.num==null) return null; return newBinding(c, g, ${T}, "Press").trig; })})))`));
    list.forEach(c => c.trigs.forEach((t, gi) => { if (t) out.add([key, c.shape, ["Press", "Double press", "Long press", "Turn"][gi], t].join(" | ") + (c.id.includes("~b") ? "  [" + c.id.split("~b")[1] + "]" : "")); }));
  };
  if (mode === "old"){
    const ks = F(`dev().layers? dev().layers.setKeys.length : 0`);
    const nb = F("dev().banks.length"), sizes = JSON.parse(F("JSON.stringify(dev().banks.map(b=>b.keys.length))"));
    const rec = (bi, vec) => {
      if (bi === nb){
        F(`st.bank[dev().key]=${JSON.stringify(vec)}`);
        if (!ks) return emit();
        ["base", "shift"].forEach(l => { for (let k = 1; k <= ks; k++){ F(`st.layer[dev().key]=${JSON.stringify(l)}; st.kset[dev().key]=${k}`); emit(); } });
        return;
      }
      for (let i = 0; i < sizes[bi]; i++) rec(bi + 1, vec.concat(i));
    };
    rec(0, []);
  } else {
    const nb = F("dev().banks.length"), sizes = JSON.parse(F("JSON.stringify(dev().banks.map(b=>b.keys.length))"));
    const rec = (bi, vec) => {
      if (bi === nb){ F(`st.bank[dev().key]=${JSON.stringify(vec)}`); return emit(); }
      for (let i = 0; i < sizes[bi]; i++) rec(bi + 1, vec.concat(i));
    };
    rec(0, []);
  }
}
const lines = [...out].sort();
process.stdout.write(JSON.stringify({n: lines.length, lines}));
