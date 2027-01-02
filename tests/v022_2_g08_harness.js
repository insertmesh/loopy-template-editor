"use strict";
/* Controllers view (lib\ctrl_v2.js) in a stubbed "iframe": one button grid, one clip slicer, one button. Prints JSON: the mappings the page makes.
   usage: node v022_2_g08_harness.js <lib dir> <gesture word for double tap> <gesture word for long press> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, DT, LP] = process.argv.slice(2);
const tpl = path.join(libDir, "..", "page", "editor_v06_1.template.html");
const words = fs.readFileSync(tpl, "utf8").match(/^const TE_GSHOWN = .*\r?\n[\s\S]*?^const gWord = .*$/m);   // the editor page's own gWord
const DEV = "Test Pad", shape = x => ({x, y: 5, w: 8, h: 10, type: "button"});
const VIEWS = {[DEV]: {short: "Test pad", img: "x.png", imgW: 1000, imgH: 500, crop: {x: 0, y: 0, w: 100, h: 100}, shapes: {pad_1: shape(5), pad_2: shape(15)}, nomap: [], banks: []}};
const PICS = {[DEV]: {controls: [{id: "pad_1", label: "Pad 1", kind: "note", num: 36, ch: 1, type: "button"}, {id: "pad_2", label: "Pad 2", kind: "note", num: 37, ch: 1, type: "button"}]}};
const it = (kind, id, type, x, extra) => Object.assign({kind, id, label: kind, color: "#888", frame: [x, 0, 1, 1], gestures: [], type}, extra);
const LAYOUT = [{sid: 900, n: 1, name: "P", rows: 4, cols: 8, items: [it("buttongrid", 101, "ButtonGridWidget", 0, {options: ["a", "b", "c"]}),
  it("clipslicer", 102, "ClipSlicerWidget", 1, {count: 8}), it("button", 103, "ButtonWidget", 2, {gestures: ["Double-Tap"]})]}];
const els = {}, made = [];
const mk = id => ({id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [], className: "",
  classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(){}, appendChild(){}, remove(){}, setAttribute(){}, insertAdjacentHTML(){}, focus(){}, click(){},
  querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; },
  getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100});
const $ = id => els[id] || (els[id] = mk(id));
const doc = {getElementById: $, body: mk("body"), createElement: () => { const e = mk(""); made.push(e); return e; }, addEventListener(){}, querySelector: () => null, querySelectorAll: () => []};
const parentWin = {LP_CTRL: {views: VIEWS, pictures: PICS, layout: LAYOUT, files: [], pageLinks: {}, groups: []}};
parentWin.CTRL_API = {profileList: () => [{name: "P"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: () => [], links: () => ({}), stageLinks(){}, canUndo: () => false, undo(){}, batch: f => f(), stageFor(){},
  close(){}, shapes: () => ({}), words: () => "", parseTrig: () => null};
if (words) parentWin.teGWord = vm.runInNewContext(words[0].replace(/\r/g, "") + "\ngWord");
const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, console, setTimeout: () => 0, clearTimeout(){}, XMLHttpRequest: class { open(){} setRequestHeader(){} send(){ this.status = 0; } },
  confirm: () => true, alert(){}, localStorage: {getItem: () => null, setItem(){}}, Image: class {}, URL: {createObjectURL: () => ""}, requestAnimationFrame: () => 0, navigator: {}, getComputedStyle: () => ({})});
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
const F = e => vm.runInContext(e, ctx);
const out = {};
const make = (name, key, gesture, wa) => { out[name] = JSON.parse(F(`(()=>{ const b=newBinding(ctrlById("pad_1"), ${JSON.stringify(gesture)}, allT[${JSON.stringify(key)}], ${JSON.stringify(wa)} || defWA(${JSON.stringify(gesture)}, allT[${JSON.stringify(key)}]));
  return JSON.stringify({trig: b.trig, gesture: b.msg.gesture, spec: specOf(b.actions[0], b.trig), why: whyNotWritten(b)}); })()`)); };
make("cell", "101.2", "Press", "");
make("slice", "102.7", "Press", "");
make("double", "103", DT, "");
make("long", "103", LP, "");
F(`renderCtrlSide("pad_1")`); const side1 = $("side").innerHTML;
F(`renderWidgetSide("101.2")`); const side2 = $("side").innerHTML;
const side3 = (F(`renderWidgetSide("103")`), $("side").innerHTML);
F(`renderAll()`);
out.sideButton = side3;
out.text = side1 + side2 + side3 + $("devSel").innerHTML + $("ctrlHint").innerHTML;
console.log(JSON.stringify(out));
