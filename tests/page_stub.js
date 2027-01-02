"use strict";
/* Shared by the node harnesses of round 1: loads the REAL generated page into a stubbed DOM (no browser, no server).
   usage: const {makeLoader} = require("./page_stub.js"); const loadPage = makeLoader(pageFile); const g = loadPage(); g.R("js expr"), g.J("expr as json") */
const vm = require("vm"), fs = require("fs");
function makeLoader(pageFile){
const compiled = [];   // each script of the page is compiled once per process, however often the page is loaded afresh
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
    if (opts.dom) readMarkup(o);
    return o;
  }
  /* opts.dom: what a script writes as innerHTML becomes elements (with id, name, value, checked, disabled, data-*, a select's choices), so a test can use
     the real controls of a popup: element._kids, querySelectorAll("[data-x]") / "[name=x]" (also several, comma separated) */
  function readMarkup(o){
    const plain = t => String(t).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const attrs = t => { const a = {}; String(t).replace(/([^\s=\/"']+)(?:=(?:"([^"]*)"|'([^']*)'))?/g, (m, k, v, w) => { v = v === undefined ? w : v; a[k] = v === undefined ? "" : plain(v); }); return a; };
    function parse(html){
      const out = [], re = /<(input|select|textarea|button|div|span|label|table|tbody|tr|td|b|details)\b((?:\s+[^\s=>\/"']+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*\/?>/g; let m;
      while ((m = re.exec(html))){
        const a = attrs(m[2]), keys = Object.keys(a);
        if (!keys.some(k => k == "id" || k == "name" || k.startsWith("data-"))) continue;
        const e = mk(a.id || null), tag = m[1], rest = html.slice(re.lastIndex);
        Object.assign(e, {tag: tag, attrs: a, name: a.name, type: a.type, disabled: "disabled" in a, checked: "checked" in a, value: a.value === undefined ? "" : a.value});
        keys.filter(k => k.startsWith("data-")).forEach(k => { e.dataset[k.slice(5)] = a[k]; });
        if (tag == "select") choices(e, rest.slice(0, rest.indexOf("</select>")));
        if (tag == "textarea") e.value = plain(rest.slice(0, rest.indexOf("</textarea>")));
        if (a.id) els[a.id] = e;
        out.push(e);
      }
      return out;
    }
    function choices(e, html){
      e.options = [...html.matchAll(/<option\b([^>]*)>([^<]*)/g)].map(x => { const a = attrs(x[1]), text = plain(x[2]); return {value: a.value === undefined ? text : a.value, text: text, disabled: "disabled" in a, selected: "selected" in a}; });
      const sel = e.options.find(x => x.selected) || e.options.find(x => !x.disabled); e.value = sel ? sel.value : "";
    }
    const under = e => (e._kids || []).reduce((l, k) => l.concat([k], under(k)), []);
    Object.defineProperty(o, "innerHTML", {get(){ return this._h; }, set(v){ this._h = String(v); if (this.tag == "select") choices(this, this._h); else this._kids = parse(this._h); }, configurable: true});
    o.querySelectorAll = sel => { const want = String(sel).split(",").map(x => x.trim().match(/^\[([^\]=]+)(?:="?([^"\]]*)"?)?\]$/)).filter(Boolean);
      return under(o).filter(e => want.some(w => w[1] in e.attrs && (w[2] === undefined || e.attrs[w[1]] === w[2]))); };
  }
  const doc = {getElementById: id => els[id] || (els[id] = mk(id)), createElement: () => mk(null), body: mk("body"), head: mk("head"), documentElement: mk("html"),
    querySelector: s => els["q:" + s] || (els["q:" + s] = mk(null)), querySelectorAll: () => [], addEventListener(){}, removeEventListener(){}, createTextNode: () => ({}), activeElement: null, title: ""};
  const win = {addEventListener(){}, removeEventListener(){}, innerWidth: 1280, innerHeight: 800, localStorage: ls, location: {reload(){ reloads.push(1); }, href: "http://127.0.0.1/", search: ""},
    matchMedia: () => ({matches: false, addListener(){}}), requestAnimationFrame: f => 0, getComputedStyle: () => ({}), navigator: {clipboard: {writeText(){}}}};
  win.window = win; win.parent = win; win.top = win; win.document = doc; win.self = win;
  const fetchImpl = opts.fetch || (async (url, o) => ({json: async () => ({ok: true})}));
  /* a context whose global is a plain object of V8 (Node 22.18 / 23 and up): the page's look-ups of its own globals are about 100 times faster there than
     through a contextified sandbox object, and the harnesses spend most of their time in exactly that. Same page, same globals. */
  const plain = vm.constants && vm.constants.DONT_CONTEXTIFY;
  const ctx = vm.createContext(plain || {});
  Object.assign(ctx, win, {document: doc, localStorage: ls, console, JSON, Math, Object, Array, Set, Map, String, Number, Date, RegExp, Error, Promise, Symbol, parseInt, parseFloat, isNaN, Intl,
    performance, setTimeout: (f, t) => { timers.push(f); return timers.length; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){},
    fetch: async (url, o) => { fetchLog.push({url, body: o && o.body ? JSON.parse(o.body) : null, method: (o && o.method) || "GET"}); return fetchImpl(url, o); },
    alert(){}, confirm: () => true, prompt: () => null, ResizeObserver: function(){ this.observe = () => {}; }, MutationObserver: function(){ this.observe = () => {}; }, Image: function(){}, Blob: function(){},
    URL: {createObjectURL(){ return ""; }}, CustomEvent: function(){}, Event: function(){}, FileReader: function(){}, BroadcastChannel: function(){ this.postMessage = () => {}; },
    TextEncoder, TextDecoder});
  ctx.window = ctx.parent = ctx.top = ctx.self = ctx;
  const errs = [];
  scripts.forEach((s, i) => { try { (compiled[i] && compiled[i].s === s ? compiled[i] : (compiled[i] = {s: s, c: new vm.Script(s, {filename: "script" + i})})).c.runInContext(ctx); } catch (e) { errs.push(i + ": " + e.message); } });
  const R = expr => vm.runInContext(expr, ctx);
  const J = expr => JSON.parse(vm.runInContext("JSON.stringify(" + expr + ")", ctx));
  /* TE-123: answer the "still in use" question with "Remove the actions" (if the last step asked one) */
  const answer = () => { timers.splice(0).forEach(f => f());
    if (R("typeof IU == 'object' && !!IU.S")) R("IU.S.ch.mode='remove'; IU.redraw(); if (document.getElementById('iugo').onclick) document.getElementById('iugo').onclick(); IU.S=null"); };
  return {ctx, R, J, store, fetchLog, timers, reloads, errs, els, doc, answer, toast: () => R("document.getElementById('toast').innerHTML")};
}



  return loadPage;
}
module.exports = {makeLoader};
