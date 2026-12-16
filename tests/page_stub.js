"use strict";
/* Shared by the node harnesses of round 1: loads the REAL generated page into a stubbed DOM (no browser, no server).
   usage: const {makeLoader} = require("./page_stub.js"); const loadPage = makeLoader(pageFile); const g = loadPage(); g.R("js expr"), g.J("expr as json") */
const vm = require("vm"), fs = require("fs");
function makeLoader(pageFile){
function loadPage(opts){
  opts = opts || {};
  let html = fs.readFileSync(pageFile, "utf8");
  if (opts.kind) html = html.replace('"kind": "zip"', '"kind": "' + opts.kind + '"');
  const scripts = []; const re = /<script>([\s\S]*?)<\/script>/g; let m; while ((m = re.exec(html))) scripts.push(m[1]);
  const store = Object.assign({}, opts.storage || {}), fetchLog = [], toasts = [], timers = [], reloads = [];
  const ls = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }};
  const els = {};
  function mk(id){
    const o = {style: {setProperty(){}, removeProperty(){}}, dataset: {}, children: [], childNodes: [], classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
      id, _h: "", textContent: "", value: "", disabled: false, checked: false, clientWidth: 800, clientHeight: 600, options: [],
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
  const fetchImpl = opts.fetch || (async (url, o) => ({json: async () => ({ok: true})}));
  const ctx = vm.createContext(Object.assign(win, {document: doc, localStorage: ls, console, JSON, Math, Object, Array, Set, Map, String, Number, Date, RegExp, Error, Promise, Symbol, parseInt, parseFloat, isNaN, Intl,
    performance, setTimeout: (f, t) => { timers.push(f); return timers.length; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){},
    fetch: async (url, o) => { fetchLog.push({url, body: o && o.body ? JSON.parse(o.body) : null, method: (o && o.method) || "GET"}); return fetchImpl(url, o); },
    alert(){}, confirm: () => true, prompt: () => null, ResizeObserver: function(){ this.observe = () => {}; }, MutationObserver: function(){ this.observe = () => {}; }, Image: function(){}, Blob: function(){},
    URL: {createObjectURL(){ return ""; }}, CustomEvent: function(){}, Event: function(){}, FileReader: function(){}, BroadcastChannel: function(){ this.postMessage = () => {}; },
    TextEncoder, TextDecoder}));
  const errs = [];
  scripts.forEach((s, i) => { try { vm.runInContext(s, ctx, {filename: "script" + i}); } catch (e) { errs.push(i + ": " + e.message); } });
  const R = expr => vm.runInContext(expr, ctx);
  const J = expr => JSON.parse(vm.runInContext("JSON.stringify(" + expr + ")", ctx));
  return {ctx, R, J, store, fetchLog, timers, reloads, errs, els, doc, toast: () => R("document.getElementById('toast').innerHTML")};
}



  return loadPage;
}
module.exports = {makeLoader};
