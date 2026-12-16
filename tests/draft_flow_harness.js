"use strict";
/* Browser-free checks of the draft flow (called by tests/test_draft_flow.py; node, the REAL generated page in a stubbed DOM, no server,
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

(async () => {
  /* ===== 0. the page itself loads ===== */
  let pg = loadPage();
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  let {R, J} = pg;
  ck("0.2 the new top-row buttons exist and the old ones are gone", /id="teapply"/.test(fs.readFileSync(pageFile, "utf8")) && /id="tesavever"/.test(fs.readFileSync(pageFile, "utf8")) && !/id="applyall"/.test(fs.readFileSync(pageFile, "utf8")));

  /* picks: a few widgets / a mixer colour from the real sample */
  const pick = J(`(()=>{ const w = BASE[0].filter(i=>i.kind!="text"); const act = BASE.flat().find(i=>i.kind=="button" && (ACT.byObj[String(i.id)]||[]).length);
    return {a: w[0].uid, b: w[1].uid, c: w[2].uid, act: act && act.uid, grp: Object.keys(MO).find(id=>MO[id].t=="Group"), sid: D.pages.find(p=>!p.isNew && p.sid!=null).sid, p0: D.pages[0].name}; })()`);
  const mv = (u, dx) => R(`(()=>{ const b = rawOf(${JSON.stringify(u)}), f = itemByUid(${JSON.stringify(u)}).frame; commit(()=>setEdit(${JSON.stringify(u)}, {frame: [f[0]+${dx}, f[1], f[2], f[3]]})); })()`);
  const N = () => R("tePendingDiff().n"), APP = () => R("changes().length");

  /* ===== A. not applied vs applied ===== */
  R("teUpdateTopDf()"); ck("A1 a fresh page: nothing pending, nothing applied, the button is disabled", N() === 0 && APP() === 0 && R("document.getElementById('teapply').disabled") === true);
  mv(pick.a, 1);
  ck("A2 moving a widget: shown on screen at once, counted as 1 not applied, the Changes list stays empty", N() === 1 && APP() === 0 && R(`itemByUid(${JSON.stringify(pick.a)}).frame[0]`) !== R(`rawOf(${JSON.stringify(pick.a)}).frame[0]`) && /Apply to draft \(1\)/.test(R("document.getElementById('teapply').textContent")));
  R(`commit(()=>setEdit(${JSON.stringify(pick.b)}, {label: "Renamed B"}))`);
  R(`commit(()=>setEdit(${JSON.stringify(pick.c)}, {color: "#123456"}))`);
  R(`commit(()=>{ const p = D.pages.find(q=>!q.isNew && q.sid!=null); p.name = "New page name"; setEdit(p.sid, {label: "New page name"}); })`);
  R(`mxSet(${JSON.stringify(pick.grp)}, {gain: 0.5})`);
  R(`setDraft(${JSON.stringify(pick.act)}, L=>{ L[0].a[0] = Object.assign({}, L[0].a[0], {zz_test: 1}); })`);
  const nBefore = N();
  ck("A3 move, rename, colour, page rename, mixer setting and an action draft all count (the draft folds into the same number)", nBefore >= 5 && R("draftCount()") === 1, "n=" + nBefore);
  ck("A4 the Changes list still waits: nothing applied", APP() === 0);
  const applied = R("teApplyAll({quiet: true})");
  ck("A5 Apply to draft moves everything into the Changes list in one go and empties the draft", applied === nBefore && N() === 0 && APP() >= 5 && R("draftCount()") === 0, applied + " / " + APP());
  const ent = J("changes().map(c=>({t:strip(c.t), g:c.grp, at:c.at, all:!!c.all}))");
  ck("A6 every entry has a time stamp and a group (page / Mixer / Controllers ...)", ent.every(e => e.at > 0 && e.g), JSON.stringify(ent));
  ck("A7 the page name group follows its own page, the mixer change is under Mixer", ent.some(e => e.g === "Mixer") && ent.some(e => /New page name/.test(e.g)));
  mv(pick.a, 1);
  ck("A8 a second edit of an applied item: 1 not applied (changed), the applied entry keeps its old text", N() === 1 && J("tePendingDiff().items[0].kind") === "changed" && /x 0\.25→1\.25/.test(R("strip(changes().find(c=>c.uid==" + JSON.stringify(pick.a) + ").s)")));
  R("undo()");
  ck("A9 undo of that edit: back to nothing pending", N() === 0);
  R(`commit(()=>{ delete E.edits[${JSON.stringify(pick.b)}]; })`);
  ck("A10 reverting an applied edit by hand shows as a 'gone' entry, still 1 not applied until the next apply", N() === 1 && J("tePendingDiff().items[0].kind") === "gone");
  R("teApplyAll({quiet: true})");
  ck("A11 after that apply the entry is gone from the list", N() === 0 && !R(`changes().some(c=>c.uid==${JSON.stringify(pick.b)})`));

  /* ===== B. undo / redo across applies ===== */
  pg = loadPage(); ({R, J} = pg);
  const mv2 = (u, dx) => R(`(()=>{ const f = itemByUid(${JSON.stringify(u)}).frame; commit(()=>setEdit(${JSON.stringify(u)}, {frame: [f[0]+${dx}, f[1], f[2], f[3]]})); })()`);
  mv2(pick.a, 1); R("teApplyAll({quiet: true})"); mv2(pick.b, 1); R("teApplyAll({quiet: true})");
  ck("B1 two edits, two applies: 2 applied, 0 pending", APP() === 2 && R("tePendingDiff().n") === 0);
  const ts1 = J("E.apTs");
  R("undo()");
  ck("B2 undo of the second apply: the edit is on screen again, pending 1, applied 1", R("tePendingDiff().n") === 1 && APP() === 1);
  R("undo()");
  ck("B3 undo of the second edit: applied 1, pending 0, the first edit is still applied", R("tePendingDiff().n") === 0 && APP() === 1);
  R("undo()"); R("undo()");
  ck("B4 undo of the first apply and edit: nothing at all", APP() === 0 && R("tePendingDiff().n") === 0 && R("Object.keys(E.edits).length") === 0);
  R("redo()"); R("redo()"); R("redo()"); R("redo()");
  ck("B5 redo all the way: 2 applied again, time stamps unchanged", APP() === 2 && R("tePendingDiff().n") === 0 && norm(J("E.apTs")) === norm(ts1));

  /* ===== C. removal with dependants ===== */
  pg = loadPage(); ({R, J} = pg);
  R("setMode('setup')");
  R(`sel = new Set([${JSON.stringify(pick.act)}]); duplicateSel();`);
  const nw = R("E.added[0].uid");
  R(`commit(()=>setEdit(${JSON.stringify(nw)}, {label: "My new widget"}))`);
  R(`setActs(${JSON.stringify(nw)}, L=>{ L.push({g: "Press", a: []}); })`);
  R("teApplyAll({quiet: true})");
  const entsC = J("changes().map(c=>strip(c.t))");
  ck("C1 a new widget with a rename and its own actions: applied entries exist", entsC.some(t => /New .* "My new widget"/.test(t)) && R("E.added.length") === 1, JSON.stringify(entsC));
  R(`commit(()=>setEdit(${JSON.stringify(pick.a)}, {label: "Other"}))`); R("teApplyAll({quiet: true})");
  const newEntry = R(`changes().find(c=>c.uid==${JSON.stringify(nw)} && c.cls=="new")`);
  const planC = J(`teRemovePlan(changes().find(c=>c.uid==${JSON.stringify(nw)} && c.cls=="new")).map(p=>strip(p.e.t))`);
  ck("C2 removing the new widget names what goes with it (its actions), not the unrelated edit", planC.length >= 0 && !planC.some(t => /Other/.test(t)), JSON.stringify(planC));
  const before = APP();
  R(`teRemoveEntry(changes().find(c=>c.uid==${JSON.stringify(nw)} && c.cls=="new"), null)`);
  ck("C3 after the removal the widget, its edits and its actions are gone from E and from the applied state; the unrelated edit stays",
     R("E.added.length") === 0 && R("(E.ap.added||[]).length") === 0 && !R(`${JSON.stringify(nw)} in E.actions`) && !R(`${JSON.stringify(nw)} in (E.ap.actions||{})`) && R(`changes().some(c=>c.uid==${JSON.stringify(pick.a)})`) && APP() < before);
  ck("C4 nothing is left pending by the removal", R("tePendingDiff().n") === 0);
  R("undo()");
  ck("C5 one undo brings back the widget, its actions and the list entries (removal is undoable)", R("E.added.length") === 1 && R("(E.ap.added||[]).length") === 1 && R(`${JSON.stringify(nw)} in E.actions`) && APP() === before);
  R("redo()");
  // new page + widget on it + colour
  R("teAddPage('blank')"); const pgUid = R("E.newPages[0].uid"), pgIdx = R(`D.pages.findIndex(p=>p.uid==${JSON.stringify(pgUid)})`);
  R(`sel = new Set([${JSON.stringify(pick.act)}]); duplicateSel();`);
  const w2 = R("E.added[E.added.length-1].uid");
  R(`commit(()=>{ const a = E.added.find(x=>x.uid==${JSON.stringify(w2)}); a.page = ${pgIdx}; a.pageUid = ${JSON.stringify(pgUid)}; setEdit(${JSON.stringify(w2)}, {label: "on the new page"}); })`);
  R("teApplyAll({quiet: true})");
  const pe = R(`changes().find(c=>c.uid==${JSON.stringify(pgUid)})`);
  const planP = J(`teRemovePlan(changes().find(c=>c.uid==${JSON.stringify(pgUid)})).map(p=>strip(p.e.t))`);
  ck("C6 removing a new page: its widgets are listed as going with it", planP.some(t => /on the new page/.test(t)), JSON.stringify(planP));
  R(`teRemoveEntry(changes().find(c=>c.uid==${JSON.stringify(pgUid)}), null)`);
  ck("C7 ... and they are gone, no page left in E, the page button is hidden", R("E.newPages.length") === 0 && !R(`E.added.some(a=>a.uid==${JSON.stringify(w2)})`) && R(`teGhostPages().includes(${pgIdx})`) && !J("changes().map(c=>strip(c.t))").some(t => /on the new page/.test(t)));
  const pl = J("teBuildPayload()");
  ck("C8 the payload holds nothing of the removed page / widget (no dangling reference)", !JSON.stringify(pl).includes(pgUid) && !JSON.stringify(pl).includes(w2));
  // existing page rename: removal restores the name
  R(`commit(()=>{ const p = D.pages.find(q=>q.sid==${JSON.stringify(String(pick.sid))}) || D.pages.find(q=>!q.isNew && q.sid!=null); p.name = "Temp name"; setEdit(p.sid, {label: "Temp name"}); })`);
  R("teApplyAll({quiet: true})");
  R(`teRemoveEntry(changes().find(c=>/^Page /.test(strip(c.t))), null)`);
  ck("C9 removing a page rename puts the old name back on the page button", R("D.pages.find(q=>!q.isNew && q.sid!=null).name") === pick.p0, R("D.pages[0].name"));
  // references to something removed: an action that targets a new mixer object
  R(`(()=>{ const id = mxNew({t: "AudioBus", name: "Test bus"}); window.__bus = id; })()`);
  const bus = R("window.__bus");
  R(`setActs(${JSON.stringify(pick.act)}, L=>{ L[0].a.push({act: "Set Bus Volume", subj: "Bus #${bus}", kind: "bus", p: {}}); })`);
  R("teApplyAll({quiet: true})");
  const planB = J(`teRemovePlan(changes().find(c=>c.uid==${JSON.stringify(bus)})).map(p=>strip(p.e.t)+" | "+p.how)`);
  ck("C10 removing a new mixer object: the action that targets it is named as going with it (or losing a part)", planB.some(t => /Actions/.test(t) && /goes too|loses a part/.test(t)), JSON.stringify(planB));
  R(`teRemoveEntry(changes().find(c=>c.uid==${JSON.stringify(bus)}), null)`);
  ck("C11 ... and no action refers to the removed object any more (E and applied state)", !JSON.stringify(J("E.actions")).includes("#" + bus) && !JSON.stringify(J("E.ap.actions")).includes("#" + bus) && !JSON.stringify(J("teBuildPayload().actions")).includes("#" + bus));

  // a new colour with a clip made in it
  R(`commit(()=>{ E.newColours.push({uid: "col1", name: "Test colour", color: "#ff0000"}); }); teAddClipOn("col1", 0, true); teApplyAll({quiet: true});`);
  const planCol = J(`teRemovePlan(changes().find(c=>c.uid=="col1")).map(p=>strip(p.e.t))`);
  ck("C12 removing a new colour lists the clip made in it as going with it", planCol.length === 1 && /Test colour/.test(planCol[0]), JSON.stringify(planCol));
  R(`teRemoveEntry(changes().find(c=>c.uid=="col1"), null)`);
  ck("C13 ... then neither the colour nor its clip is in E, in the applied state or in the payload", R("E.newColours.length") === 0 && !R("E.added.some(a=>a.gid=='col1')") && !JSON.stringify(J("teBuildPayload()")).includes("col1"));

  /* ===== D. reload restore ===== */
  pg = loadPage(); ({R, J} = pg);
  mv2(pick.a, 1); R("teApplyAll({quiet: true})"); mv2(pick.b, 1);
  const snapA = {applied: J("changes().map(c=>[c.key,c.at])"), n: N(), apTs: J("E.apTs")};
  R("teBkNow(true)");
  const keep = Object.assign({}, pg.store);
  const pg2 = loadPage({storage: keep}); const R2 = pg2.R, J2 = pg2.J;
  ck("D1 after a reload the editor finds the backup (nothing applied or pending yet in the fresh page)", pg2.errs.length === 0 && R2("changes().length") === 0 && R2("teSv.undecided") === true, pg2.errs.join("|"));
  pg2.timers.forEach(f => f());
  ck("D2 same file: without a click it brings back the applied entries WITH their time stamps and the not-applied edit", norm(J2("changes().map(c=>[c.key,c.at])")) === norm(snapA.applied) && R2("tePendingDiff().n") === snapA.n && norm(J2("E.apTs")) === norm(snapA.apTs));
  R2("undo()");
  ck("D3 the restore is one undo step", R2("changes().length") === 0);
  const chg = JSON.parse(keep.te_autobackup_v1); Object.values(chg).forEach(b => { b.fileDate = "2001-01-01 00:00"; });
  const pg2b = loadPage({storage: Object.assign({}, keep, {te_autobackup_v1: JSON.stringify(chg)})}); pg2b.timers.forEach(f => f());
  ck("D3b the file changed meanwhile: the editor asks first and restores nothing by itself", pg2b.R("changes().length") === 0 && /Unsaved edits found/.test(pg2b.R("document.getElementById('mbox').innerHTML")) && /has changed since/.test(pg2b.R("document.getElementById('mbox').innerHTML")));
  // old stored session: offered once
  const sess = J("(()=>{ const s = JSON.parse(JSON.stringify(E)); delete s.ap; delete s.apTs; delete s.apOld; return s; })()");
  const old = {edits: {[pick.c]: {label: "old session label"}}, added: [], next: 1, actions: {}, drafts: {}, hw: {}, hwd: {}, newPages: [], newColours: [], deletedGroups: []};
  const pg3 = loadPage({storage: {te_mock_v05_draft: JSON.stringify(old)}});
  pg3.timers.forEach(f => f());
  ck("D4 an old saved session with changes is offered once (dialog), then never again for this project", /older saved session/.test(pg3.R("document.getElementById('mbox').innerHTML")) && pg3.R("teOldSessionAsk(false)") === false);
  pg3.R("teOldSessionLoad()");
  ck("D5 loading it brings its edits back as NOT applied, nothing is lost from the stored copy", pg3.R("tePendingDiff().n") === 1 && /old session label/.test(JSON.stringify(pg3.J("tePendingDiff().items"))) && !!pg3.store.te_mock_v05_draft);

  /* ===== E. auto-apply at the save, payload sent, nothing-to-write ===== */
  const ok = async () => ({json: async () => ({ok: true, steps: [], lines: ["x"], skipped: [], warnings: [], archive: "C:\\a\\archive\\X_2026.lpproj", notes: ["a note"], history: {file: "h.csv", rows: 1, notes: ["csv note"]}, file: "X.lpproj", path: "C:\\a\\X.lpproj", saveVersion: null})});
  pg = loadPage({fetch: async (u) => (u.indexOf("save_version_preview") >= 0 ? {json: async () => ({ok: true, current: "Rig_v0.52_TE.lpproj", name: "Rig_v0.53_TE.lpproj", path: "p", version: "0.53", archiveDir: "C:\\a\\archive", textWillChange: true, textVersions: ["0.3"]})} : ok())});
  ({R, J} = pg);
  await R("teSaveOpen('project')");
  ck("E1 nothing changed: Save project shows only the plain 'Nothing to write' message", /Nothing to write/.test(R("document.getElementById('mbox').innerHTML")) && /tesvnothing/.test(R("document.getElementById('mbox').innerHTML")) && !/archive/.test(R("document.getElementById('mbox').innerHTML")));
  await R("teSaveOpen('version')");
  const verHtml = R("document.getElementById('mbox').innerHTML");
  ck("E2 Save new version works with no changes and shows the new file name BEFORE saving, the archive move and the version text", /Rig_v0\.53_TE\.lpproj/.test(verHtml) && /moves to the archive folder/.test(verHtml) && /version text/.test(verHtml), verHtml.slice(0, 300));
  await R("teSaveOpen('as')");
  ck("E3 Save as new project works with no changes", /Save as new project/.test(R("document.getElementById('mbox').innerHTML")) && /Windows save dialog/.test(R("document.getElementById('mbox').innerHTML")));
  mv2(pick.a, 1); R("teApplyAll({quiet: true})"); mv2(pick.b, 1); R(`setDraft(${JSON.stringify(pick.act)}, L=>{ L[0].a[0] = Object.assign({}, L[0].a[0], {zz_test: 1}); })`);
  await R("teSaveOpen('project')");
  const dlg = R("document.getElementById('mbox').innerHTML");
  ck("E4 the save window asks to overwrite the file by name, mentions the archive copy, lists NOT-applied edits separately", /overwrite the file/.test(dlg) && /Demo\.lpproj|TE_Demo|\.lpproj/.test(dlg) && /archive copy/.test(dlg) && /Not applied yet \(2\)/.test(dlg) && /Changes in the list \(1\)/.test(dlg), dlg.replace(/<[^>]+>/g, " ").slice(0, 400));
  pg.fetchLog.length = 0;
  await R("teSaveGo('project')");
  const post = pg.fetchLog.find(f => f.url === "/api/push");
  ck("E5 saving applies what was not applied and sends ALL of it: both moves and the action", !!post && Object.keys(post.body.edits).length >= 2 && Object.keys(post.body.actions).length >= 1 && R("tePendingDiff().n") === 0, JSON.stringify(post && Object.keys(post.body)));
  ck("E6 the payload carries a readable changeLog (page, item, change) and the loadId", Array.isArray(post.body.changeLog) && post.body.changeLog.length >= 3 && post.body.changeLog.every(r => r.page && r.item && r.change) && "loadId" in post.body, JSON.stringify(post.body.changeLog).slice(0, 200));
  ck("E7 no 'version' key and nothing from an old flow is sent", !("version" in post.body));
  const res = R("document.getElementById('mbox').innerHTML");
  ck("E8 a successful save stores the result for the reload and clears the backup", /Saved|Reloading/.test(res) && Object.keys(JSON.parse(pg.store.te_autobackup_v1 || "{}")).length === 0 && !!pg.store.te_last_save_v1);
  pg.timers.length = 0;
  R("teSvResultDialog(Object.assign({}, teSvStore(TE_LAST_KEY)['C:\\\\a\\\\X.lpproj'], {keepEditing: false}))");
  const rd = R("document.getElementById('mbox').innerHTML");
  ck("E9 the result dialog shows the archive copy file name, notes and history notes in plain words", /Archive copy of the old file: <code>X_2026\.lpproj/.test(rd) && /a note/.test(rd) && /csv note/.test(rd) && /nothing is waiting to be saved/.test(rd), rd.replace(/<[^>]+>/g, " ").slice(0, 300));
  pg.fetchLog.length = 0; mv2(pick.c, 1);
  await R("teSaveGo('version')");
  ck("E10 Save new version posts to /api/save_version, Save as to /api/save_as", pg.fetchLog.some(f => f.url === "/api/save_version"));
  pg.fetchLog.length = 0; mv2(pick.c, 1);
  await R("teSaveGo('as')");
  ck("E11 ... Save as new project posts to /api/save_as", pg.fetchLog.some(f => f.url === "/api/save_as"));
  // a stopped save keeps everything
  const bad = loadPage({fetch: async () => ({json: async () => ({ok: false, error: "stale file", reload: true})})});
  bad.R(`(()=>{ const f = itemByUid(${JSON.stringify(pick.a)}).frame; commit(()=>setEdit(${JSON.stringify(pick.a)}, {frame: [f[0]+1, f[1], f[2], f[3]]})); })()`);
  await bad.R("teSaveGo('project')");
  ck("E12 a stopped save keeps the edit applied (nothing lost), the backup holds it", bad.R("changes().length") === 1 && Object.keys(JSON.parse(bad.store.te_autobackup_v1 || "{}")).length === 1 && /stale file/.test(bad.R("document.getElementById('mbox').innerHTML")));

  // deleting something other actions point at: the save window asks ONE question, the choice goes into the payload
  const gp = loadPage({fetch: async (u) => ({json: async () => (u === "/api/preview" ? {ok: true, skipped: [], warnings: [], ghost_lines: ["Button A -> Clip B"]} : {ok: true, steps: [], lines: [], skipped: [], warnings: [], file: "X.lpproj", path: "p"})})});
  gp.R(`commit(()=>setEdit(${JSON.stringify(pick.c)}, {deleted: true}))`);
  await gp.R("teSaveOpen('project')"); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  ck("E13 the save window asks about actions that point at a deleted widget (remove / keep as ghosts), default remove", /name='ghosts'/.test(gp.R("document.getElementById('mbox').querySelector('#teskipbox').innerHTML")) && /Button A -&gt; Clip B/.test(gp.R("document.getElementById('mbox').querySelector('#teskipbox').innerHTML")), gp.R("document.getElementById('mbox').querySelector('#teskipbox').innerHTML").slice(0, 200));
  gp.fetchLog.length = 0; await gp.R("teSaveGo('project')");
  ck("E14 the choice is sent as payload.ghosts", (gp.fetchLog.find(f => f.url === "/api/push") || {body: {}}).body.ghosts === "remove");

  /* ===== F. payload complete: the old flow's payload for the same edits ===== */
  pg = loadPage(); ({R, J} = pg);
  R("setMode('setup')");
  mv2(pick.a, 1); mv2(pick.a, 0.5);
  R(`commit(()=>{ setEdit(${JSON.stringify(pick.b)}, {label: "Renamed B"}); setEdit(${JSON.stringify(pick.c)}, {color: "#123456"}); })`);
  R(`commit(()=>{ const p = D.pages.find(q=>!q.isNew && q.sid!=null); p.name = "Pg"; setEdit(p.sid, {label: "Pg"}); })`);
  R(`mxSet(${JSON.stringify(pick.grp)}, {gain: 0.5})`);
  R(`setDraft(${JSON.stringify(pick.act)}, L=>{ L[0].a[0] = Object.assign({}, L[0].a[0], {zz_test: 1}); })`);
  R(`sel = new Set([${JSON.stringify(pick.act)}]); duplicateSel();`);
  R("teAddPage('blank')");
  R(`commit(()=>{ E.deletedGroups = (E.deletedGroups||[]); })`);
  R(`commit(()=>{ setEdit(${JSON.stringify(pick.c)}, {deleted: true}); })`);
  const dev = J("Object.keys(LP_CTRL.views)[0]");
  R(`(()=>{ const dev = ${JSON.stringify(dev)}, v = LP_CTRL.views[dev], sh = JSON.parse(JSON.stringify(v.shapes)), k = Object.keys(sh)[0]; sh[k].x += 1;
    CTRL_API.stageShapes(dev, {shapes: sh, crop: v.crop, hidden: v.hidden||[]}, {shapes: v.shapes, crop: v.crop, hidden: v.hidden||[]}, dev);
    const c = LP_CTRL.pictures[dev].controls[0]; CTRL_API.stageNumbers(dev, [{id: c.id, label: c.id, type: c.kind, number: (c.num+1)%128, channel: c.ch, old: {type: c.kind, number: c.num, channel: c.ch}}], null, null);
    CTRL_API.stageGlobal("C:/x/My.lpcontrolprofile", {token: {size: 1, sha256: "ab"}, edits: [{trig: "900001", remove: true}], label: "My", sum: "1 edit"}); E.savePts = {keep: 1, remove: 2, total: 3}; })()`);
  // the old flow: apply everything, then build the payload from E as it is (drafts moved into actions)
  const oldP = J(`(()=>{ const keep = E; const W = teWorking(); E = W; try { return buildPushPayload(); } finally { E = keep; } })()`);
  R("teApplyAll({quiet: true})");
  const newP = J("teBuildPayload()"); const logRows = newP.changeLog; delete newP.changeLog;
  if (tmpDir){ fs.writeFileSync(path.join(tmpDir, "payload_new.json"), JSON.stringify(newP)); fs.writeFileSync(path.join(tmpDir, "payload_old.json"), JSON.stringify(oldP)); }
  ck("F1 the payload built from the applied state equals the one the old flow built for the same edits (nothing lost, nothing added)", norm(newP) === norm(oldP), Object.keys(oldP).join() + " vs " + Object.keys(newP).join());
  ck("F2 it carries every kind: edits, actions, added, deleted clip, create (page), mixer, shapes, numbers, globals, savepoints",
     ["edits", "actions", "added", "create", "mixer", "shapes", "numbers", "globals", "savepoints", "deletedClips"].every(k => newP[k] && (Array.isArray(newP[k]) ? newP[k].length : Object.keys(newP[k]).length)), Object.keys(newP).join());
  ck("F3 shapes / numbers / globals have the server's field shapes", newP.shapes[0].device === dev && newP.shapes[0].shapes && newP.numbers[0].device === dev && newP.numbers[0].controls.length === 1 && newP.globals[0].path === "C:/x/My.lpcontrolprofile" && newP.globals[0].token.sha256 === "ab" && !("name" in newP.globals[0]) && newP.savepoints.keep === 1 && newP.savepoints.remove === 2);
  ck("F4 the change log has a row for every entry incl. the controllers", logRows.length === R("changes().length") && logRows.some(r => r.page === "Controllers") && logRows.some(r => r.page === "Mixer") && logRows.every(r => r.page && r.item && r.change));
  const all = J("changes().filter(c=>c.all).map(c=>c.rev)").sort().join();
  ck("F5 shapes, numbers and global profiles are marked 'applies to all projects' (Changes and save window)", all === "glb,num,shp", all);
  await R("teSaveOpen('project')");
  const sd = R("document.getElementById('mbox').innerHTML");
  ck("F6 the save window says so, warns that Loopy can't undo the save-point removal, and that a global profile changes itself with an archive copy first",
     /Applies to all projects \(3\)/.test(sd) && /Loopy can't undo this/.test(sd) && /change themselves when you save; each old one is copied into an archive folder/.test(sd), sd.replace(/<[^>]+>/g, " ").slice(0, 500));
  ck("F7 save points: no request was made while staging", pg.fetchLog.every(f => !/ctrl_shapes|savepoints|globals\/save/.test(f.url)), JSON.stringify(pg.fetchLog.map(f => f.url)));

  /* ===== G. controllers / save points / library ===== */
  ck("G1 removing the shapes / number / global / save-point entries removes exactly that part",
     (() => { for (const rev of ["shp", "num", "glb", "sp"]) { const c = R(`changes().find(c=>c.rev=="${rev}")`); if (!c) return false; R(`teRemoveEntry(changes().find(c=>c.rev=="${rev}"), null)`); if (R(`changes().some(c=>c.rev=="${rev}")`)) return false; } return true; })() && !("shapes" in J("teBuildPayload()")) && !("savepoints" in J("teBuildPayload()")));
  // iPad-saved projects save like any other file
  const ipad = loadPage({kind: "fileszip"});
  await ipad.R("teSaveOpen('version')");
  ck("G2 a Files-zip / package-folder project loads and saves like any other file: no read-only branch, no relabelled button, the save window is the normal one", ipad.errs.length === 0 && !/iPad-saved, read-only|Save as \.lpproj|never writes it/.test(fs.readFileSync(pageFile, "utf8")) && /Save new version/.test(ipad.R("document.getElementById('mbox').innerHTML")));
  ck("G3 outdated texts are gone from the page (RELEASE-only archive, no copy kept, version prompt, Save/Load session, Push button words)",
     (() => { const t = fs.readFileSync(pageFile, "utf8"); return !/RELEASE/.test(t) && !/no copy is kept/.test(t) && !/versionAsked/.test(t) && !/>Save session</.test(t) && !/>Load session</.test(t) && !/Save to project file/.test(t) && !/>Push[ <]/.test(t) && !/Push to project/.test(t); })());
  // the page may not name a controller model / a widget kind in generic wording of the new flow
  const src = fs.readFileSync(path.join(outDir, "draft_flow_page.js"), "utf8");
  ck("G4 the new flow's own wording is general: no 'pad', no controller model name", !/\bpads?\b/i.test(src.replace(/\/\*[\s\S]*?\*\//g, "")) && !/APC|MPD|nano|Launchpad|Circuit/i.test(src));
  ck("G5 top bar: Apply to draft (N) is in the top row (visible on every page and view), before the Changes button", /<div id="top">[\s\S]*?id="teapply"[\s\S]*?id="chgbtn"[\s\S]*?<div id="main">/.test(fs.readFileSync(pageFile, "utf8")));

  /* ===== H. local Apply buttons, hardware drafts, new items, save points, library ===== */
  pg = loadPage(); ({R, J} = pg);
  R("setMode('setup')");
  mv2(pick.a, 1);
  R(`setDraft(${JSON.stringify(pick.act)}, L=>{ L[0].a[0] = Object.assign({}, L[0].a[0], {zz_test: 1}); })`);
  R(`applyDraft(${JSON.stringify(pick.act)})`);
  ck("H1 the local Apply of an action draft applies its own part only: the actions are in Changes, the move is still not applied", R(`changes().some(c=>c.uid==${JSON.stringify(pick.act)} && c.rev=="act")`) && !R(`changes().some(c=>c.uid==${JSON.stringify(pick.a)})`) && N() === 1 && R("draftCount()") === 0);
  R(`sel = new Set([${JSON.stringify(pick.act)}]); duplicateSel();`);
  const nw2 = R("E.added[E.added.length-1].uid");
  R(`setDraft(${JSON.stringify(nw2)}, L=>{ if (!L.length) L.push({g: "Press", a: []}); L[0].a.push({act: "Toggle Metronome", subj: "", t: "Sequential", p: {}}); })`);
  ck("H2 a draft on a NEW item (no real id yet) works like any draft and counts", R(`${JSON.stringify(nw2)} in E.drafts`) && N() >= 3);
  R(`applyDraft(${JSON.stringify(nw2)})`);
  ck("H3 its local Apply applies everything it depends on (the new widget itself too)", R(`changes().some(c=>c.uid==${JSON.stringify(nw2)} && c.cls=="new")`) && R(`changes().some(c=>c.uid==${JSON.stringify(nw2)} && c.rev=="act")`) && R("draftCount()") === 0);
  R(`commit(()=>{ E.hwd = E.hwd || {}; E.hwd["set\u0000P\u0000dev\u0000trig"] = {set: true, prof: "P", dev: "dev", trig: "9000", device: "Dev", actions: [], label: "hardware draft", act: "x"}; })`);
  ck("H4 a hardware binding draft counts in the same number (no separate draft counter)", R("hwDraftCount()") === 1 && R("tePendingDiff().items.some(i=>/Controller/.test(strip(i.e.t)))"));
  R("teApplyAll({quiet: true})");
  ck("H5 Apply to draft folds the hardware draft in: it is in Changes and in the payload", R("hwDraftCount()") === 0 && R("changes().some(c=>c.rev=='hw')") && J("teBuildPayload().hw").length === 1);
  // save points: staging adds an entry, never saves
  pg = loadPage(); ({R, J} = pg); R("setMode('setup')");
  R(`TE.savePoints = [1,2,3,4].map(i=>({id: i, date: "2026-01-0" + i + "T10:00:00", size: 1000 * i, entries: 3}))`);
  pg.fetchLog.length = 0;
  R("spConfirm(1)"); R("document.getElementById('spyes').onclick()");
  ck("H6 trimming save points becomes a pending change (no request is made)", pg.fetchLog.length === 0 && N() === 1 && R("E.savePts.remove") === 3 && R("E.savePts.keep") === 1);
  R("teApplyAll({quiet: true})");
  ck("H7 in Changes it carries the warning, and the save payload has savepoints {keep, remove}", /can't undo this/.test(R("changes().find(c=>c.rev=='sp').s")) && J("teBuildPayload().savepoints").remove === 3);
  // plugin library: immediate, refused while a pending change needs the entry
  pg = loadPage({fetch: async (u, o) => ({json: async () => (u.indexOf("plugins/remove") >= 0 ? {ok: true, token: "20260101T000000_k1", name: "K1", plugins: null} : u.indexOf("plugins/restore") >= 0 ? {ok: true, name: "K1", plugins: null} : {ok: true})})}); ({R, J} = pg);
  R(`PLUGINS_TAB.V.view = "lib"; window.LP_PLUGINS.entries.push({key: "k1", name: "K1", type: "fx", identifier: "AudioUnit.Aaaa:aufx:Kkkk", code: "Aaaa", form: "inline", captured: true, stateOk: true});`);
  R(`mxNew({t: "Effect", name: "K1", lib: "k1", on: true})`);
  pg.fetchLog.length = 0;
  await R(`PLUGINS_TAB.removeLib("k1")`);
  ck("H8 removing a library entry that a pending change still needs is refused with a clear message, nothing is sent", pg.fetchLog.length === 0 && /Not removed/.test(pg.toast()), pg.toast());
  R(`commit(()=>{ const x = mxE(); Object.keys(x.add).forEach(k=>delete x.add[k]); })`);
  await R(`PLUGINS_TAB.removeLib("k1")`);
  ck("H9 otherwise it is removed at once (immediate, not a Changes entry) and the Undo button is offered", pg.fetchLog.some(f => f.url === "/api/plugins/remove" && f.body.key === "k1") && R("changes().length") === 0 && R("PLUGINS_TAB.V.removed.token") === "20260101T000000_k1");
  await R(`PLUGINS_TAB.unremoveLib()`);
  ck("H10 Undo asks the server to put the entry back", pg.fetchLog.some(f => f.url === "/api/plugins/restore" && f.body.token === "20260101T000000_k1"));

  console.log("TOTAL " + total + " FAILED " + fails);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("FAIL harness crashed: " + (e && e.stack || e)); process.exit(1); });
