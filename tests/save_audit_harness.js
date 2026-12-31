"use strict";
/* Browser-free checks of the save audit (called by tests/test_save_audit.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node save_audit_harness.js <rendered page.html> <unused> <out dir>
   Every kind of edit is made through the page's own functions, applied, and the payload is built from the applied state. The payloads are written
   to <out dir>\<name>.json; the python test pushes each one into a copy of the project and reads the file back. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [pageFile, , outDir] = process.argv.slice(2);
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
  /* TE-123: answer the "still in use" question with "Remove the actions" (if the last step asked one) */
  const answer = () => { timers.splice(0).forEach(f => f());
    if (R("typeof IU == 'object' && !!IU.S")) R("IU.S.ch.mode='remove'; IU.redraw(); if (document.getElementById('iugo').onclick) document.getElementById('iugo').onclick(); IU.S=null"); };
  return {ctx, R, J, store, fetchLog, timers, reloads, errs, els, doc, answer, toast: () => R("document.getElementById('toast').innerHTML")};
}


const q = s => JSON.stringify(s);
const ops = [];
const op = (name, fn, expectUnwritten) => ops.push({name, fn, expectUnwritten: !!expectUnwritten});
op("move", (R, p) => R(`commit(()=>setEdit(${q(p.w)}, {frame:[1,1,0.5,0.5]}))`));
op("rename", (R, p) => R(`commit(()=>setEdit(${q(p.w)}, {label:"AuditName"}))`));
op("delete widget", (R, p) => R(`commit(()=>setEdit(${q(p.w)}, {deleted:true}))`));
op("clip rename", (R, p) => R(`commit(()=>setEdit(${q(p.clip)}, {label:"ClipAudit"}))`));
op("clip delete", (R, p) => R(`commit(()=>setEdit(${q(p.clip)}, {deleted:true}))`));
op("clip colour (move to colour)", (R, p) => R(`commit(()=>setEdit(${q(p.clip)}, {gid:${q(p.g2)}, group:"x"}))`));
op("page rename", (R, p) => R(`commit(()=>{ const q=D.pages.find(x=>!x.isNew&&x.sid!=null); q.name="PgAudit"; setEdit(q.sid,{label:"PgAudit"}); })`));
op("new page", (R, p) => R(`teAddPage('blank')`));
op("new page (copy)", (R, p) => R(`teAddPage('copy',0)`));
op("new colour", (R, p) => R(`commit(()=>{ E.newColours.push({uid:"col1",name:"AuditCol",color:"#ff0000"}); })`));
op("new colour from the palette + / mixer", (R, p) => R(`mxAddColour("MxAudit","#abcdef",true)`));
op("new clip", (R, p) => R(`teAddClipOn(${q(p.g1)},0,true)`));
op("copy + paste", (R, p) => R(`teCopyWidgets([${q(p.w)}]); tePasteWidgets()`));
op("duplicate", (R, p) => R(`sel=new Set([${q(p.w)}]); duplicateSel()`));
op("mixer fader / mute / solo / balance / name", (R, p) => R(`mxSet(${q(p.g1)}, {gain:0.5, muted:true, solo:true, balance:0.3, name:"MxName"})`));
op("mixer colour of a colour group", (R, p) => R(`mxSet(${q(p.g1)}, {color:"#00ff00"})`));
op("mixer effect on/off", (R, p) => R(`mxSet(${q(p.fx)}, {on:false})`));
op("mixer remove effect", (R, p) => R(`(()=>{ const f=${q(p.fx)}; const [sid,where]=fxOwners(f)[0]; mxRemoveEffect(sid, where, f); })()`));
op("mixer strip order", (R, p) => R(`mxMove(${q(p.g1)}, 1)`));
op("delete colour (move clips)", (R, p) => R(`commit(()=>{ E.deletedGroups=[{id:${q(p.g1)},mode:"move",to:${q(p.g2)}}]; })`));
op("delete page", (R, p) => R(`commit(()=>{ const q=D.pages[D.pages.length-1]; const c=tePageCounts(D.pages.length-1); E.deletedScenes=[{sid:String(q.sid),name:q.name,clips:c.clips,widgets:c.widgets}]; })`));
op("action edit", (R, p) => R(`setDraft(${q(p.act)}, L=>{ L[0].a[0] = Object.assign({}, L[0].a[0], {zz_test: 1}); })`));
op("button feedback on", (R, p) => R(`feedbackOn([${q(p.btn)}])`));
op("[unwritable] Make Toggle on a button that has no mute / solo action to move", (R, p) => R(`makeToggle([${q(p.btn)}])`), true);
op("hardware target (MIDI tab)", (R, p) => R(`(()=>{ const b=HW.find(x=>(x.acts||[]).some(a=>/^#\\d+/.test(String(a.subj||"")))); const j=b.acts.find(a=>/^#\\d+/.test(String(a.subj||""))).j; const k=hwBaseKey(b)+"\\u0000"+j; commit(()=>{ E.hwd=E.hwd||{}; E.hwd[k]={prof:b.prof,dev:b.dev,i:b.i,j:j,subj:"#"+Object.keys(BYID)[3],device:b.device,trig:b.trig,act:"x"}; applyHwd(); }); })()`));
op("controller profile rename", (R, p) => R(`commit(()=>{ E.hw["prof\u0000a"]={pop:"rename",prof:HW[0].prof,to:"Renamed Prof",label:"rename"}; })`));
op("controller profile new (copy)", (R, p) => R(`commit(()=>{ E.hw["prof\u0000a"]={pop:"new",prof:"CopyProf",from:HW[0].prof,label:"new"}; })`));
op("controller profile delete", (R, p) => R(`commit(()=>{ E.hw["prof\u0000a"]={pop:"delete",prof:HW[0].prof,label:"delete"}; })`));
op("controller numbers", (R, p) => R(`teNumStage("APC Key 25 mk2 Control",[{id:"x1",type:"cc",number:5,channel:1,old:{type:"cc",number:4,channel:1},label:"x1"}],null,null)`));
op("controller shapes", (R, p) => R(`commit(()=>{ E.ctrlShapes={ "APC Key 25 mk2 Control":{shapes:{a:{x:1}},sum:"1 shape"} }; })`));
op("global profile edit", (R, p) => R(`commit(()=>{ E.ctrlGlobals={ "/x/p.lpcontrolprofile":{edits:[{trig:"90207f",set:true}],name:"New",label:"p",sum:"1 edit"} }; })`));
op("save points trim", (R, p) => R(`commit(()=>{ E.savePts={keep:0,remove:1,total:1}; })`));
// kinds the editor cannot write: they must be NAMED by the safety net (teCoverage)
op("[unwritable] Toggle checkbox alone", (R, p) => R(`setField(${q(p.btn)}, {toggle:true})`), true);
op("new bus", (R, p) => R(`mxAddBus("AuditBus",true)`));
op("[unwritable] colour of a clip (not possible in the page)", (R, p) => R(`commit(()=>setEdit(${q(p.clip)}, {color:"#123456"}))`), true);

(async () => {
  let pg = loadPage();
  ck("0 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const res = {};
  for (const o of ops) {
    const g = loadPage(), R = g.R, J = g.J;
    const p = J(`(()=>{ const w=BASE[0].find(i=>i.kind=="button"&&i.id!==undefined&&!(ACT.byObj[String(i.id)]||[]).length); const act=BASE.flat().find(i=>i.kind=="button"&&(ACT.byObj[String(i.id)]||[]).length);
      const clip=BASE.flat().find(i=>i.kind=="track"); const gs=Object.keys(MO).filter(id=>MO[id].t=="Group"); const fx=Object.keys(MO).find(id=>MO[id].t=="Effect"&&fxOwners(id).length);
      return {w:w.uid, btn:w.uid, act:act.uid, clip:clip.uid, g1:gs[0], g2:gs[1], fx:fx}; })()`);
    let err = null;
    try { o.fn(R, p); g.answer(); R("teApplyAll({quiet:true})"); } catch (e) { err = String(e && e.message || e); }
    const P = err ? {} : J("teBuildPayload()"), cov = err ? [] : J("teCoverage().map(x=>x.what)"), n = err ? 0 : R("changes().length");
    const file = o.name.replace(/[^a-z0-9]+/gi, "_") + ".json";
    if (!err) fs.writeFileSync(path.join(outDir, file), JSON.stringify(P));
    res[o.name] = {file, n, cov};
    ck("A " + o.name + ": the page accepts it and lists it in Changes (" + n + ")" + (err ? " ERR " + err : ""), !err && n >= 1, err || "no entry in Changes");
    if (o.expectUnwritten) ck("B " + o.name + ": the safety net names it as NOT written", cov.length >= 1, JSON.stringify(cov));
    else ck("B " + o.name + ": every Changes entry reaches the payload (safety net lists nothing)", cov.length === 0, JSON.stringify(cov));
  }
  // surgical removal: removing the Feedback line keeps a move of the same button
  {
    const g = loadPage(), R = g.R, J = g.J;
    const b = J(`BASE[0].find(i=>i.kind=="button"&&i.id!==undefined).uid`);
    R(`commit(()=>{ setEdit(${q(b)}, {frame:[1,1,0.5,0.5]}); setEdit(${q(b)}, {feedback:true}); })`); R("teApplyAll({quiet:true})");
    const c = J(`changes().find(c=>c.fix=="onoff")`);
    R(`teRemoveEntry(changes().find(c=>c.fix=="onoff"))`);
    ck("C removing the Feedback line does not remove the move of the same button", R(`!!E.edits[${q(b)}].frame && E.edits[${q(b)}].feedback===undefined`) && !!c);
  }
  // the colour made with the palette +/mixer is the SAME object as "New colour"
  {
    const g = loadPage(), R = g.R;
    R(`mxAddColour("X","#112233",true)`);
    ck("D a colour made with the palette + button is a New colour (written as a Group row), not a mixer object the writer cannot create", R("E.newColours.length") === 1 && !Object.keys((R("E.mx")||{}).add||{}).length);
  }
  fs.writeFileSync(path.join(outDir, "_summary.json"), JSON.stringify(res));
  console.log("TOTAL " + total + " FAILED " + fails);
})();
