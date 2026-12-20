"use strict";
/* v0.17 TE-80: top-bar order, Widgets and top-bar Mixer buttons. Loader copied from b7d_harness.js; used by test_v017_topbar.py.
   usage: node v017_topbar_harness.js <unused> <rendered page.html> */
const vm = require("vm"), fs = require("fs");
const [section, pageFile] = process.argv.slice(2);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };

function loadPage(opts){
  opts = opts || {};
  const html = fs.readFileSync(pageFile, "utf8");
  const scripts = []; const re = /<script>([\s\S]*?)<\/script>/g; let m; while ((m = re.exec(html))) scripts.push(m[1]);
  const store = {}, fetchLog = [], timers = [], reloads = [];
  const ls = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }};
  const els = {};
  function mk(id){
    const cls = new Set();
    const o = {style: {setProperty(){}, removeProperty(){}}, dataset: {}, children: [], childNodes: [], id, _h: "", textContent: "", value: "", disabled: false, checked: false,
      clientWidth: 800, clientHeight: 600, options: [], offsetWidth: 100, offsetHeight: 30,
      classList: {add(...a){ a.forEach(x => cls.add(x)); }, remove(...a){ a.forEach(x => cls.delete(x)); }, toggle(c, f){ const on = f === undefined ? !cls.has(c) : !!f; on ? cls.add(c) : cls.delete(c); return on; }, contains: c => cls.has(c)},
      set innerHTML(v){ this._h = String(v); }, get innerHTML(){ return this._h; },
      appendChild(c){ return c; }, prepend(){}, remove(){}, insertAdjacentHTML(){}, insertAdjacentElement(){}, append(){}, addEventListener(){}, removeEventListener(){},
      setAttribute(){}, getAttribute(){ return null; }, querySelector(s){ return els["q:" + s] || (els["q:" + s] = mk(null)); }, querySelectorAll(){ return []; },
      getBoundingClientRect(){ return {left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600}; }, focus(){}, blur(){}, scrollIntoView(){}, click(){ if (this.onclick) this.onclick({target: this, stopPropagation(){}}); },
      closest(){ return null; }, isConnected: true, get parentNode(){ return els.__parent || (els.__parent = mk("__parent")); }, insertBefore(c){ return c; }, nextSibling: null, previousSibling: null, firstChild: null, lastChild: null};
    return o;
  }
  const doc = {getElementById: id => els[id] || (els[id] = mk(id)), createElement: () => mk(null), body: mk("body"), head: mk("head"), documentElement: mk("html"),
    querySelector: s => els["q:" + s] || (els["q:" + s] = mk(null)), querySelectorAll: () => [], addEventListener(){}, removeEventListener(){}, createTextNode: () => ({}), activeElement: null, title: ""};
  const win = {addEventListener(){}, removeEventListener(){}, innerWidth: 1280, innerHeight: 800, localStorage: ls, location: {reload(){ reloads.push(1); }, href: "http://127.0.0.1/", search: ""},
    matchMedia: () => ({matches: false, addListener(){}}), requestAnimationFrame: f => 0, getComputedStyle: () => ({}), navigator: {clipboard: {writeText(){}}}};
  win.window = win; win.parent = win; win.top = win; win.document = doc; win.self = win;
  const fetchImpl = opts.fetch || (async () => ({json: async () => ({ok: true})}));
  const ctx = vm.createContext(Object.assign(win, {document: doc, localStorage: ls, console, JSON, Math, Object, Array, Set, Map, String, Number, Date, RegExp, Error, Promise, Symbol, parseInt, parseFloat, isNaN, Intl,
    performance, setTimeout: (f, t) => { timers.push(f); return timers.length; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){},
    fetch: async (url, o) => { fetchLog.push({url, body: o && o.body ? JSON.parse(o.body) : null}); return fetchImpl(url, o); },
    alert(){}, confirm: () => true, prompt: () => null, ResizeObserver: function(){ this.observe = () => {}; }, MutationObserver: function(){ this.observe = () => {}; }, Image: function(){}, Blob: function(){},
    URL: {createObjectURL(){ return ""; }}, CustomEvent: function(){}, Event: function(){}, FileReader: function(){}, BroadcastChannel: function(){ this.postMessage = () => {}; }, TextEncoder, TextDecoder}));
  const errs = [];
  scripts.forEach((s, i) => { try { vm.runInContext(s, ctx, {filename: "script" + i}); } catch (e) { errs.push(i + ": " + e.message); } });
  const R = expr => vm.runInContext(expr, ctx);
  const J = expr => JSON.parse(vm.runInContext("JSON.stringify(" + expr + ")", ctx));
  return {ctx, R, J, fetchLog, timers, reloads, errs, els, doc};
}

const PAGES = ["setup", "preview", "changes", "ctrl", "plugins"];
async function topbar(){
  const pg = loadPage(), {R} = pg;
  ck("T0 the page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const click = id => pg.els[id].click();
  const cur = () => R("teNavCur()");
  const start = p => { R("mxToggle(false)"); R("teGo('setup')"); R("teCtrl.isOpen() && teCtrl.leave()"); R("PLUGINS_TAB.isOpen() && PLUGINS_TAB.close()"); if (p !== "setup") R(`teGo(${JSON.stringify(p)})`); };
  ck("T1 both new buttons are wired", typeof pg.els["tewidgets"].onclick === "function" && typeof pg.els["temixtop"].onclick === "function");
  for (const mixOpen of [false, true]) for (const from of PAGES) {
    start(from); R(`mxToggle(${mixOpen})`);
    R("E.hwd = {}; commit(()=>{ E.hwd[\"set\\u0000P\\u0000D\\u0000kept\"] = {set:true, prof:\"P\", dev:\"D\", trig:\"kept\", actions:[], act:\"controller\", subj:\"\", label:\"staged\"}; })");
    click("tewidgets");
    ck(`T2 Widgets from ${from} [mixer ${mixOpen ? "open" : "closed"}] lands on the widget page, mixer closed, staged controller change kept`,
      cur() === "setup" && R("mode") === "setup" && R("mxOpen") === false && R(`Object.keys(E.hwd).includes("set\\u0000P\\u0000D\\u0000kept")`), `cur=${cur()} mx=${R("mxOpen")}`);
    start(from); R(`mxToggle(${mixOpen})`);
    R("E.hwd = {}; commit(()=>{ E.hwd[\"set\\u0000P\\u0000D\\u0000kept\"] = {set:true, prof:\"P\", dev:\"D\", trig:\"kept\", actions:[], act:\"controller\", subj:\"\", label:\"staged\"}; })");
    const overlay = from === "ctrl" || from === "plugins";
    click("temixtop");
    const kept = R(`Object.keys(E.hwd).includes("set\\u0000P\\u0000D\\u0000kept")`);
    const wantOpen = overlay ? true : !mixOpen;
    ck(`T3 top-bar Mixer from ${from} [mixer ${mixOpen ? "open" : "closed"}]: mixer ${wantOpen ? "open" : "closed"}, no overlay on top, staged change kept`,
      R("mxOpen") === wantOpen && !R("teCtrl.isOpen()") && !R("PLUGINS_TAB.isOpen()") && kept, `mx=${R("mxOpen")}`);
    if (R("mxOpen")) {
      click("mxclose");
      ck(`T4 Close (mixer opened from ${from}) goes back to ${overlay ? from : "the same page"}`, R("mxOpen") === false && (overlay ? cur() === from : cur() === (from === "setup" || from === "preview" || from === "changes" ? from : cur())), cur());
    }
  }
  start("ctrl"); click("temixtop"); click("temixtop");
  ck("T5 the Mixer button again closes the mixer and returns to the page it came from", R("mxOpen") === false && cur() === "ctrl");
  ck("T6 Esc is handled for a mixer opened from a page", /ev\.key != "Escape" \|\| !mxOpen \|\| !teMx\.back/.test(fs.readFileSync(pageFile, "utf8")));
  const src = fs.readFileSync(pageFile, "utf8");
  ck("T7 the bottom Mixer button is gone", !/id="mxbtn"/.test(src) && !/getElementById\("mxbtn"\)/.test(src));
  // pressed state (Widgets / Mixer here; Controllers / Plugins buttons are created by their pages and are checked in the browser)
  const on = id => pg.els[id].classList.contains("on");
  const lab = () => pg.els["temixtop"].textContent;
  for (const from of PAGES) for (const mixOpen of [false, true]) {
    start(from); R(`mxToggle(${mixOpen})`);
    const w = from === "setup" && !mixOpen, m = mixOpen && !(from === "ctrl" || from === "plugins");
    ck(`T10 pressed from ${from} [mixer ${mixOpen ? "open" : "closed"}]: Widgets ${w ? "on" : "off"}, Mixer ${m ? "on" : "off"}, label stays`, on("tewidgets") === w && on("temixtop") === m && /Mixer$/.test(lab()) && !/Close/.test(lab()), `w=${on("tewidgets")} m=${on("temixtop")} ${lab()}`);
  }
  start("setup"); R("mxToggle(true)"); R("setMode('preview')");
  ck("T11 mixer open then iPad preview: Widgets off, Mixer still pressed only while it is shown", on("tewidgets") === false);
  start("setup"); click("temixtop"); ck("T12 click Mixer: pressed, label unchanged", on("temixtop") && lab().endsWith("Mixer") && !/Close/.test(lab()));
  click("mxclose"); ck("T13 mixer Close: Mixer off, Widgets on", !on("temixtop") && on("tewidgets"));
  R("mxToggle(true)"); ck("T14 key-M path (mxToggle): Mixer on, Widgets off", on("temixtop") && !on("tewidgets")); R("mxToggle(false)");
  click("tewidgets"); ck("T15 Widgets pressed on the widget page", on("tewidgets") && !on("temixtop"));
  ck("T8 the top-bar buttons have unique ids", (src.match(/id="tewidgets"/g) || []).length === 1 && (src.match(/id="temixtop"/g) || []).length === 1);
  ck("T9 Widgets goes through teGo", /w\.onclick = teWidgetsTop/.test(src) && /teGo\("setup"\)/.test(src.slice(src.indexOf("function teWidgetsTop"))));
}

(async () => {
  try { await topbar(); } catch (e) { console.log("harness crashed: " + (e && e.stack || e)); fails++; }
  console.log("\n" + total + " checks, " + fails + " failed");
  process.exit(fails ? 1 : 0);
})();
