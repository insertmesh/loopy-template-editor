"use strict";
/* Browser-free checks of the Changes list / draft / payload with moved GLOBAL mappings (TE-86; loader copied from v017_count_harness.js, used by test_v017_global_move.py; node, the REAL generated page in a stubbed DOM, no server,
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

const DEV = "Synth Pad", FILE = "dev.file", GA = "X:/a.lpcontrolprofile", GB = "X:/b.lpcontrolprofile.zip";
const K = (p, t) => ["set", p, FILE, t].join("\u0000");
/* one control "c1" (note 31 ch1 -> ch2) with a project mapping moved and global mappings moved in GA (and GB when two) */
function stage(R, withProject, globals){
  R(`commit(()=>{ E.ctrlNums = {${JSON.stringify(DEV)}: {c: {c1: {type: "note", number: 31, channel: 2, old: {type: "note", number: 31, channel: 1}, label: "Pad 1"}}}};
    E.hwd = E.hwd || {};
    ${withProject ? `const ctl = {id: "c1", label: "Pad 1"}, mk = (trig, from, label, kid) => ({set: true, prof: "P", dev: ${JSON.stringify(FILE)}, trig, device: ${JSON.stringify(DEV)}, actions: from == null ? [] : [{from, id: "Trigger Widget"}], label, act: "x", ctl, kid});
    E.hwd[${JSON.stringify(K("P", "n1"))}] = mk("n1", "o1", "moved from o1 to n1 · press", "P · press: A → B"); E.hwd[${JSON.stringify(K("P", "o1"))}] = mk("o1", null, "moved to n1");` : ""}
    E.ctrlGlobals = ${JSON.stringify(globals)}; })`);
}
const gEntry = (name, kids, extra) => ({token: {size: 1, sha256: "t"}, label: name, sum: "x",
  edits: [{trig: "g_new", actions: [{keep: 0, from: "g_old"}]}, {trig: "g_old", remove: true}].concat(extra || []),
  kids: kids ? {g_new: {ctl: {id: "c1", label: "Pad 1"}, device: DEV, line: name + " (global) · press: Trigger Widget (Press) → Rec", from: "g_old"}} : undefined});

(async () => {
  let pg = loadPage(); let {R, J} = pg;
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const N = () => R("tePendingDiff().n"), CH = () => J("changes().map(c=>({t:c.t,s:c.s,kids:(c.kids||[]).map(k=>k.t),rev:c.rev}))");
  R("teUpdateTopDf()");

  /* 1. a control that moved a project mapping and the mappings of two global profiles: ONE change */
  stage(R, true, {[GA]: gEntry("Global One", true), [GB]: gEntry("Global Two", true)});
  ck("1.1 Apply to draft counts 1 change (the control), not 1 + 2 global profiles", N() === 1, String(N()));
  R("teApplyAll({quiet: true})");
  let c = CH();
  ck("1.2 the Changes list has ONE line, and no separate 'Global profile' line", c.length === 1 && !c.some(x => x.rev === "glb") && /Pad 1/.test(c[0].t), JSON.stringify(c));
  ck("1.3 the line says '3 mappings moved' (1 project + 2 global)", /3 mappings moved/.test(c[0].s) && !/removed, not moved/.test(c[0].s), c[0].s);
  ck("1.4 the folded lines: 'P · press: ...', 'Global One (global) · press: ...', 'Global Two (global) · press: ...'", c[0].kids.length === 3 && c[0].kids.some(k => /^P · press: A/.test(k)) && c[0].kids.some(k => /^Global One \(global\) · press: /.test(k)) && c[0].kids.some(k => /^Global Two \(global\) · press: /.test(k)), JSON.stringify(c[0].kids));
  ck("1.5 the header count (applied changes) is 1", R("teAppliedCount()") === 1);

  /* 2. the save payload */
  const P = J("buildPushPayload()");
  ck("2.1 the payload carries both global profiles with their edits and token, and no note field", Array.isArray(P.globals) && P.globals.length === 2 && P.globals.every(g => g.token && g.edits.length === 2 && !("kids" in g) && !("label" in g)), JSON.stringify(P.globals));
  ck("2.2 the global edits use the new 'from' form", P.globals[0].edits[0].actions[0].from === "g_old" && P.globals[0].edits[1].remove === true);
  ck("2.3 the project part of the payload is the same with or without the global notes (hw entries only, no ctl / kid fields)", Array.isArray(P.hw) && P.hw.length === 2 && P.hw.every(h => !("ctl" in h) && !("kid" in h)));
  const P2 = J("(()=>{ const s = E.ctrlGlobals; delete E.ctrlGlobals; const p = buildPushPayload(); E.ctrlGlobals = s; return p; })()");
  const same = o => { const x = JSON.parse(JSON.stringify(o)); delete x.globals; return JSON.stringify(x); };
  ck("2.4 everything but 'globals' in the payload is identical to a payload without global profiles", same(P) === same(P2));
  const log = J("teBuildPayload().changeLog");
  ck("2.5 the save's change log still lists each global profile on its own line ('applies to all projects')", log.filter(l => /Global profile/.test(l.item) && /applies to all projects/.test(l.change)).length === 2, JSON.stringify(log.map(l => l.item)));

  /* 3. an edit made by hand in the global view stays its own line; folded + hand edit in one profile: the profile line stays */
  pg = loadPage(); R = pg.R; J = pg.J; R("teUpdateTopDf()");
  stage(R, false, {[GA]: gEntry("Global One", false)});
  ck("3.1 a global edit with no control note (made in the Global profiles view) counts as its own change next to the control", N2(R) === 2, String(N2(R)));
  R("teApplyAll({quiet: true})");
  ck("3.2 ... it is listed as 'Global profile · Global One' (applies to all projects)", J("changes().map(c=>c.rev+'|'+c.t)").join().indexOf("glb|Global profile · Global One") >= 0, J("changes().map(c=>c.rev+'|'+c.t)").join());
  pg = loadPage(); R = pg.R; J = pg.J; R("teUpdateTopDf()");
  stage(R, false, {[GA]: gEntry("Global One", true, [{trig: "other", remove: true}])});
  R("teApplyAll({quiet: true})");
  c = J("changes().map(c=>({t:c.t,s:c.s,kids:(c.kids||[]).map(k=>k.t),rev:c.rev}))");
  ck("3.3 a profile with one moved mapping AND one other edit: the control line folds the moved mapping, the profile's own line stays for the other edit", c.length === 2 && c.some(x => x.rev === "glb") && c.some(x => x.rev === "num" && /1 mapping moved/.test(x.s) && x.kids.length === 1), JSON.stringify(c));

  /* 4. remove the control's line: its global edits go with it; Undo and Cancel draft */
  pg = loadPage(); R = pg.R; J = pg.J; R("teUpdateTopDf()");
  stage(R, true, {[GA]: gEntry("Global One", true), [GB]: gEntry("Global Two", true)});
  R("teApplyAll({quiet: true})");
  R(`teRemoveEntry(changes().find(c=>/Pad 1$/.test(c.t)), [])`);
  ck("4.1 removing the control's line takes the project AND the global mappings with it", R("changes().length") === 0 && !R("E.ctrlGlobals") && !R("E.ctrlNums") && J("Object.keys(E.hw||{})").length === 0, JSON.stringify(J("E.ctrlGlobals||null")));
  R("undo()");
  ck("4.2 one Undo brings the value and every mapping (project + global) back together", R("changes().length") === 1 && J("Object.keys(E.ctrlGlobals||{})").length === 2 && J("Object.keys(E.hw||{})").length === 2, R("changes().length"));
  /* cancel draft: stage after an apply */
  pg = loadPage(); R = pg.R; J = pg.J; R("teUpdateTopDf()");
  stage(R, true, {[GA]: gEntry("Global One", true)});
  ck("4.3 Cancel draft (not applied yet) removes the global edits together with the value", R("tePendingDiff().n") === 1, String(R("tePendingDiff().n")));
  R("teDiscardPending(true)");
  ck("4.4 ... nothing pending, no global profile left in the draft, no Changes line", R("tePendingDiff().n") === 0 && !R("E.ctrlGlobals") && R("changes().length") === 0 && !R("E.ctrlNums"));
  R("undo()");
  ck("4.5 ... and Undo brings the cancelled draft back as one step", R("tePendingDiff().n") === 1 && J("Object.keys(E.ctrlGlobals||{})").length === 1);

  /* 5. the save dialog and the save result say which profiles to import again */
  pg = loadPage(); R = pg.R; J = pg.J; R("teUpdateTopDf()");
  stage(R, true, {[GA]: gEntry("Global One", true)});
  R("teApplyAll({quiet: true})");
  const html = R("(()=>{ let out = ''; const o = teSvShow; teSvShow = h => { out = h; return {querySelector: () => ({insertAdjacentHTML(){}})}; }; try { teSaveOpen('project'); } catch (e) {} teSvShow = o; return out; })()");
  ck("5.1 the save window names the global profile that will change and says to import it into Loopy again", typeof html === "string" && /Global One/.test(html) && /import Global One into Loopy again/.test(html), String(html).slice(0, 300));
  R(`teSvFinish({ok: true, file: "p.lpproj", path: "C:/x/p.lpproj", globals: [{path: "C:/x/Global One.lpcontrolprofile", backup: "b"}, {path: "C:/x/Global Two.lpcontrolprofile.zip", backup: "b"}]}, {}, [])`);
  const saved = JSON.parse(pg.store["te_last_save_v1"] || "{}"), note = ((Object.values(saved)[0] || {}).globalsNote) || "";
  ck("5.2 after the save the result names each written profile: 'Import <name> into Loopy again.'", /Import Global One into Loopy again\./.test(note) && /Import Global Two into Loopy again\./.test(note), note);
  R(`teSvFinish({ok: true, file: "p.lpproj", path: "C:/x/p2.lpproj", nothing: false, globals: []}, {}, [])`);
  const note2 = ((JSON.parse(pg.store["te_last_save_v1"])["C:/x/p2.lpproj"] || {}).globalsNote) || "";
  ck("5.3 a save that wrote no global profile says nothing about importing", note2 === "", note2);

  console.log(fails ? "harness: " + fails + " failed" : "harness ok", total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + e.stack); process.exit(2); });
function N2(R){ return R("tePendingDiff().n"); }
