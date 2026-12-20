"use strict";
/* Browser-free checks of the draft flow (copied loader of test_draft_flow.py harness, used by test_v017_count.py; node, the REAL generated page in a stubbed DOM, no server,
   no files written).  usage: node draft_flow_harness.js <rendered page.html> <out dir>
   The page is rendered by the test from a copy of the sample project (editor_server.render_page). The harness loads all its scripts into
   one vm context with a stub document, then drives the page's own functions (commit / setEdit / teApplyAll / teRemoveEntry / teSaveGo ...). */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [pageFile, outDir, tmpDir] = process.argv.slice(2);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };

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
      getBoundingClientRect(){ return {left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600}; }, focus(){}, blur(){}, click(){ if (this.onclick) this.onclick({target: this, stopPropagation(){}}); },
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

const norm = o => JSON.stringify(o, (k, v) => (v && typeof v == "object" && !Array.isArray(v)) ? Object.keys(v).sort().reduce((a, x) => { a[x] = v[x]; return a; }, {}) : v);
const DEV = "Synth Pad", FILE = "dev.file";
const mapping = (prof, trig, label, from, ctl, kid) => ({set: true, prof, dev: FILE, trig, device: DEV, actions: from == null ? [] : [{from, id: "Trigger Widget"}], label, act: "x", ctl, kid});
/* n controls "c1..cn", each with m mappings moved to a new trigger; every control changes channel 1 -> 2 */
function stageControls(R, n, m, opts){
  opts = opts || {};
  R(`commit(()=>{ E.ctrlNums = E.ctrlNums || {}; const d = E.ctrlNums[${JSON.stringify(DEV)}] = {c: {}};
    for (let i = 1; i <= ${n}; i++) d.c["c" + i] = {type: "note", number: 30 + i, channel: 2, old: {type: "note", number: 30 + i, channel: 1}, label: "Pad " + i};
    E.hwd = E.hwd || {};
    for (let i = 1; i <= ${n}; i++) for (let j = 1; j <= ${m}; j++){
      const oldT = "o" + i + "_" + j, newT = "n" + i + "_" + j, ctl = {id: "c" + i, label: "Pad " + i}, P = "Prof" + j;
      const mk = (trig, from, label, kid) => ({set: true, prof: P, dev: ${JSON.stringify(FILE)}, trig, device: ${JSON.stringify(DEV)}, actions: from == null ? [] : [{from, id: "Trigger Widget"}], label, act: "x", ctl, kid});
      E.hwd[["set", P, ${JSON.stringify(FILE)}, newT].join("\\u0000")] = mk(newT, oldT, "moved from " + oldT + " to " + newT + " · press", P + " · press: A" + j + " → B");
      ${opts.noSrc ? "" : `E.hwd[["set", P, ${JSON.stringify(FILE)}, oldT].join("\\u0000")] = mk(oldT, null, "moved to " + newT);`}
    } })`);
}

(async () => {
  let pg = loadPage(); const {R, J} = pg;
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const N = () => R("tePendingDiff().n"), CH = () => J("changes().map(c=>({t:c.t,s:c.s,kids:c.kids||null,rev:c.rev}))");
  R("teUpdateTopDf()");
  const rowsHw = () => CH().filter(c => c.rev === "hw").length;

  /* 1. four controls x three mappings: 4 changes, not 4 + 24 */
  stageControls(R, 4, 3);
  ck("1.1 4 controls with 3 moved mappings each: Apply to draft counts 4", N() === 4, String(N()));
  ck("1.2 the draft holds 24 mapping entries (storage unchanged: remove old key + add new key)", J("Object.keys(E.hwd).length") === 24);
  {
    R("teApplyAll({quiet: true})");
    const c = CH();
    ck("1.3 after Apply: the Changes list has 4 lines, one per control, and no separate mapping lines", c.length === 4 && rowsHw() === 0, JSON.stringify(c.map(x => x.rev)));
    ck("1.4 each line names the control, old and new value and '3 mappings moved'", c.every(x => /Pad \d/.test(x.t) && /Note 3\d · ch 1/.test(x.s) && /ch 2/.test(x.s) && /3 mappings moved/.test(x.s)), JSON.stringify(c[0]));
    ck("1.5 each control holds 3 folded kid lines, one per moved mapping, 'profile · press: ... → ...'", c.every(x => x.kids && x.kids.length === 3 && x.kids.every(k => /Prof\d · press: A\d → B/.test(k.t))), JSON.stringify(c[0].kids));
    ck("1.6 the draft was moved to the applied state (24 entries in E.hw)", J("Object.keys(E.hw).length") === 24 && J("Object.keys(E.hwd).length") === 0);
    ck("1.7 the page header count (applied changes) is 4", R("teAppliedCount()") === 4);
  }

  /* 2. the payload and the change log of a save are the same as without folding (log has one line per key) */
  R("teFoldOff = 1"); const raw = J("changes().filter(c=>c.rev=='hw').length"); R("teFoldOff = 0");
  ck("2.1 with folding switched off the raw list still has all 24 mapping lines (the history log is built that way)", raw === 24, String(raw));
  const P = J("buildPushPayload()");
  ck("2.2 the push payload has one hw entry per stored mapping (24) and none of the new fields", Array.isArray(P.hw) && P.hw.length === 24 && P.hw.every(h => !("ctl" in h) && !("kid" in h)), P.hw && JSON.stringify(P.hw[0]));
  const log = J("teBuildPayload().changeLog");
  ck("2.3 the save's change log keeps one line per key (24 mapping lines + 4 values)", log.length === 28, String(log.length));

  /* 3. removing one control line takes its folded mappings with it, undo brings everything back */
  R(`teRemoveEntry(changes().find(c=>/Pad 1$/.test(c.t)), [])`);
  ck("3.1 removing the 'Pad 1' line leaves 3 lines and 18 mapping entries (its 6 entries go with it)", R("changes().length") === 3 && J("Object.keys(E.hw).length") === 18, R("changes().length") + "/" + J("Object.keys(E.hw).length"));

  /* 4. Undo / Cancel draft treat one staging as one step */
  pg = loadPage(); const R2 = pg.R, J2 = pg.J; R2("teUpdateTopDf()");
  const u0 = R2("undoS.length");
  R2("commit(()=>{})");
  stageControls(R2, 3, 2);
  ck("4.1 the staging of 3 controls x 2 mappings counts 3", R2("tePendingDiff().n") === 3, String(R2("tePendingDiff().n")));
  R2("undo()");
  ck("4.2 one undo step puts both the values and the mappings back (nothing counted)", R2("tePendingDiff().n") === 0 && J2("Object.keys(E.hwd||{}).length") === 0 && J2("E.ctrlNums||null") === null, String(R2("tePendingDiff().n")));

  /* 5. unpaired cases: a chain (control B takes the key control A gave up): nothing is hidden */
  pg = loadPage(); const R3 = pg.R, J3 = pg.J;
  R3(`commit(()=>{ E.ctrlNums = {${JSON.stringify(DEV)}: {c: {
      a: {type: "note", number: 11, channel: 1, old: {type: "note", number: 10, channel: 1}, label: "Pad A"},
      b: {type: "note", number: 12, channel: 1, old: {type: "note", number: 11, channel: 1}, label: "Pad B"}}}};
    const mk = (trig, from, label, ctl, kid) => ({set: true, prof: "P", dev: ${JSON.stringify(FILE)}, trig, device: ${JSON.stringify(DEV)}, actions: from == null ? [] : [{from, id: "Trigger Widget"}], label, act: "x", ctl, kid});
    const K = t => ["set", "P", ${JSON.stringify(FILE)}, t].join("\\u0000");
    E.hwd = {};
    E.hwd[K("k11")] = mk("k11", "k10", "moved from k10 to k11", {id: "a", label: "Pad A"}, "P · press: One → X");   // a: 10 -> 11 (key 11 was b's, now a's)
    E.hwd[K("k12")] = mk("k12", "k11", "moved from k11 to k12", {id: "b", label: "Pad B"}, "P · press: Two → Y");   // b: 11 -> 12
    E.hwd[K("k10")] = mk("k10", null, "moved to k11", {id: "a", label: "Pad A"});                                       // k10 emptied (paired)
    E.hwd[K("k9")] = mk("k9", null, "moved to k99", {id: "b", label: "Pad B"});                                         // emptied, nothing landed from it: unpaired
  })`);
  R3("teApplyAll({quiet: true})");
  const c5 = J3("changes().map(c=>({t:c.t,s:c.s,kids:(c.kids||[]).map(k=>k.t)}))");
  ck("5.1 a chain still counts one line per control (2)", c5.length === 2, JSON.stringify(c5));
  const a = c5.find(x => /Pad A/.test(x.t)), b = c5.find(x => /Pad B/.test(x.t));
  ck("5.2 control A lists its moved mapping", a && a.kids.length === 1 && /One → X/.test(a.kids[0]));
  ck("5.3 control B lists its moved mapping AND the unpaired removal explicitly", b && b.kids.length === 2 && b.kids.some(k => /Two → Y/.test(k)) && b.kids.some(k => /binding removed, and no mapping moved/.test(k)) && /1 binding removed, not moved/.test(b.s), JSON.stringify(b));
  ck("5.4 the paired source half (k10 emptied, k10 -> k11 landed) is not listed twice", a.kids.every(k => !/binding removed/.test(k)));

  /* 6. a mapping without a control tag is not folded; it stays its own line */
  pg = loadPage(); const R4 = pg.R, J4 = pg.J;
  R4(`commit(()=>{ E.hw = {}; E.hwd = {}; E.hwd[["set","P","d.file","t1"].join("\\u0000")] = {set: true, prof: "P", dev: "d.file", trig: "t1", device: "X", actions: [{id: "Trigger Widget"}], label: "plain edit", act: "x"}; })`);
  R4("teApplyAll({quiet: true})");
  ck("6.1 an ordinary mapping edit stays one line of its own with no folded kids", J4("changes().length") === 1 && J4("changes()[0].kids||null") === null);

  console.log(fails ? "harness: " + fails + " failed" : "harness ok", total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + e.stack); process.exit(2); });
