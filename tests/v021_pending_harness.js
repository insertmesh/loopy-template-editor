"use strict";
/* Page side of test_v021_pending.py: the pending changes must survive everything.
   usage: node v021_pending_harness.js <config.json> ; config = {a, b (two running servers on copies of one project), template (that server's page file), tests, out}
   Every page is the real one, fetched from the running server, in a stub DOM; its fetch calls reach that server. */
const fs = require("fs"), path = require("path");
const C = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const {makeLoader} = require(path.join(C.tests, "page_stub.js"));
let n = 0;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra == "string" ? extra : JSON.stringify(extra)).slice(0, 900)); }

async function page(url, storage){
  const html = await (await fetch(url + "/")).text(), file = path.join(C.out, "page" + (++n) + ".html");
  fs.writeFileSync(file, html);
  const g = makeLoader(file)({dom: true, storage, fetch: (u, o)=>fetch(url + u, o)});
  if (g.errs.length) ck("page " + n + " runs without an error", false, g.errs);
  g.run = async ()=>{ g.timers.splice(0).forEach(f=>f()); await g.R("teSv.disk"); };
  await g.run();
  return g;
}
/* one change of every kind; `want` is remembered in the page's own state so that later pages can be asked about it */
function change(g){
  return g.J(`(()=>{
    const items = BASE[0].filter(i=>["button", "slider", "steppeddial"].includes(i.kind));
    const [a, b, c] = [items.find(i=>i.kind === "button"), items.filter(i=>i.kind === "button")[1], items.filter(i=>i.kind === "button")[2]];
    const input = mxOrder().find(i=>mo(i).t === "HardwareAudioSource"), before = mxOrder().slice();
    const [copy] = teDuplicate([input], 1, false);
    commit(()=>{ setEdit(a.uid, {label: "Zed"}); });
    setDraft(b.uid, L=>{ L.length = 0; L.push({g: "Press", a: [{n: 1, act: "Audio Source Mute", subj: "#" + copy, t: "Sequential", p: {Invert: true, "Mute At Input": true, Type: 3}}]}); });
    commit(()=>{ setEdit(c.uid, {deleted: true}); });
    mxAddColour("Teal Test", "#22aaaa", true);
    mxSet(input, {gain: 0.5});
    teApplyAll({quiet: true});
    return {a: a.uid, b: b.uid, c: c.uid, input: input, copy: mxStored(copy)};
  })()`);
}
/* what of it the page shows (pending changes and a saved file alike) */
function shows(g, W){
  return g.J(`(()=>{ const W = ${JSON.stringify(W)}, alive = u=>!!rawOf(u) && !(E.edits[u] && E.edits[u].deleted);
    // a copied input keeps the stored name of its original: the copy is the second strip of that name
    const strip = mxOrder().filter(i=>mo(i).t === "HardwareAudioSource" && mxStored(i) === W.copy && !isDelMx(i))[1];
    return {rename: alive(W.a) && itemByUid(W.a).label === "Zed",
      actions: alive(W.b) && draftOf(W.b).some(bl=>bl.a.some(x=>x.act === "Audio Source Mute" && strip !== undefined && teTargetIds(x.subj)[0] === String(strip))),
      deleted: !alive(W.c), colour: mxOrder().some(i=>mxName(i) === "Teal Test"), strip: strip !== undefined, gain: !!mo(W.input) && Math.abs(mo(W.input).gain - 0.5) < 1e-6}; })()`);
}
const all = o => Object.values(o).every(Boolean), none = o => Object.values(o).every(v=>!v);
const save = async (g, mode)=>{ await g.R(`doPush(teBuildPayload(), "${mode || "project"}")`); await g.R("teSv.disk"); g.timers.splice(0).forEach(f=>f()); await g.R("teSv.disk");
  return {saved: g.J(`document.getElementById("mbox").innerHTML`).indexOf("✓ Saved") >= 0, box: g.J(`document.getElementById("mbox").innerHTML`), last: g.J("teSvStore(TE_LAST_KEY)[TE.path] || null")}; };
const disk = async (url, p)=>(await (await fetch(url + "/api/backup", {method: "POST", headers: {"X-TE": "1"}, body: JSON.stringify(Object.assign({path: p.path}, p))})).json());

(async ()=>{
  const A = C.a, B = C.b;
  /* ---- backup on disk ---- */
  const g = await page(A), file = g.J("TE.path");
  const W = change(g);
  ck("every kind of change is pending", all(shows(g, W)), shows(g, W));
  const N = g.J("tePendingN()");
  await g.run();
  const cur = g.J("teSv.diskMine");
  ck("the backup was written to disk after the change", cur && fs.existsSync(C.backups), N);
  const g2 = await page(A);   // the browser storage is empty: a cleared browser, or another address
  ck("empty browser storage: all changes come back from disk", all(shows(g2, W)) && g2.J("tePendingN()") === N, [shows(g2, W), g2.J("tePendingN()"), N]);
  const g3 = await page(B);   // another server, another port, same project file
  ck("server on another port: all changes come back from disk", all(shows(g3, W)) && g3.J("tePendingN()") === N, [shows(g3, W), g3.J("tePendingN()"), N]);
  /* older states */
  g3.R(`commit(()=>{ delete E.ap.edits[${JSON.stringify(W.a)}]; delete E.edits[${JSON.stringify(W.a)}]; })`); await g3.run();
  const old = await disk(B, {op: "list", path: file});
  ck("older states are kept", old.ok && old.items.length >= 1, old);
  const full = old.items.find(x=>x.n === N);
  if (full){ await g3.R(`teSvOlderRestore(${JSON.stringify(full.id)})`); await g3.run(); }
  ck("an older state can be restored", !!full && all(shows(g3, W)), [old.items, shows(g3, W)]);
  const bad = await disk(B, {op: "get", path: file, id: "../current"});
  ck("a backup id is never a path", bad.ok === false, bad);
  /* a failed write is shown and blocks nothing */
  const gf = await page(A, {});
  gf.R(`fetch = async ()=>{ throw new Error("disk full"); }`);
  gf.R(`commit(()=>{ setEdit(${JSON.stringify(W.a)}, {label: "Other"}); })`); await gf.run();
  ck("a failed backup write is shown and the edit stays", gf.toast().indexOf("Backup not written") >= 0 && gf.J(`itemByUid(${JSON.stringify(W.a)}).label`) === "Other", gf.toast());

  /* ---- a page stays saveable: reloads, a second tab, a changed page file ---- */
  const t1 = await page(A), t2 = await page(A, {});
  await (await fetch(A + "/")).text(); await (await fetch(A + "/")).text(); await (await fetch(A + "/")).text();
  const tpl = fs.readFileSync(C.template);
  fs.writeFileSync(C.template, "<html>a newer page</html>");
  const served = await (await fetch(A + "/")).text();
  ck("page file changed after the start: the server still serves the page it started with", served.length > 100000 && served.indexOf("a newer page") < 0, served.slice(0, 200));
  const stale = await page(A, {});   // will try to save after t1 did
  let r = await save(t1);
  fs.writeFileSync(C.template, tpl);
  ck("after 3 more requests of /, a second tab and a changed page file the first page still saves", r.saved, r.box);
  let after = await page(A, {});
  ck("saved file holds every change, nothing is left pending", all(shows(after, W)) && after.J("tePendingN()") === 0, [shows(after, W), after.J("tePendingN()"), r.last, after.J("changes().map(c=>strip(c.t)+': '+strip(c.s))")]);
  /* the second tab must not overwrite what the first one saved; its changes are kept and carried over */
  stale.R(`commit(()=>{ setEdit(${JSON.stringify(W.a)}, {label: "From tab two"}); teApplyAll({quiet: true}); })`); await stale.run();
  r = await save(stale);
  ck("second tab after a save into the file: refused", !r.saved && r.box.indexOf("changed since this page") >= 0, r.box);
  const re = await page(A, stale.store);
  re.R(`const bk = teSvStore(TE_BK_KEY)[TE.path]; teSv.undecided = false; teSvApply(bk.E, "x", true, false, bk.names); teBkNow(true);`); await re.run();
  ck("after the reload the changes of the second tab are pending again", re.J(`itemByUid(${JSON.stringify(W.a)}).label`) === "From tab two" && re.J("tePendingN()") > 0);
  r = await save(re);
  after = await page(A, {});
  ck("... and save onto the changed file", r.saved && after.J(`itemByUid(${JSON.stringify(W.a)}).label`) === "From tab two" && after.J("tePendingN()") === 0, r.box);

  /* ---- the file changed and the target of a change is gone: it is named and stays listed ---- */
  const mine = await page(A, {}), other = await page(A, {});
  const gone = mine.J(`BASE[0].filter(i=>i.kind === "button").slice(-1)[0].uid`), still = mine.J(`BASE[0].filter(i=>i.kind === "button").slice(-2)[0].uid`);
  mine.R(`setEdit(${JSON.stringify(gone)}, {label: "Lost one"}); commit(()=>{ setEdit(${JSON.stringify(still)}, {label: "Kept one"}); }); teApplyAll({quiet: true});`); await mine.run();
  const mineStore = Object.assign({}, mine.store);
  other.R(`commit(()=>{ setEdit(${JSON.stringify(gone)}, {deleted: true}); });`); other.answer(); other.R("teApplyAll({quiet: true})");
  r = await save(other);
  ck("the other page deleted the widget and saved", r.saved, r.box);
  const back = await page(A, mineStore);
  back.R(`const bk2 = teSvStore(TE_BK_KEY)[TE.path]; teSv.undecided = false; if (bk2) teSvApply(bk2.E, "x", true, false, bk2.names);`); await back.run();
  const L = back.J("changes().map(c=>strip(c.t) + ' | ' + strip(c.s))");
  ck("what no longer fits is named and stays listed", L.some(x=>x.indexOf("no longer fits the file") >= 0), L);
  ck("... what still fits is pending", back.J(`itemByUid(${JSON.stringify(still)}).label`) === "Kept one");
  r = await save(back);
  after = await page(A, {});
  ck("... saving writes the rest, the unfit change stays listed", r.saved && after.J(`itemByUid(${JSON.stringify(still)}).label`) === "Kept one" &&
    after.J("changes().some(c=>c.rev === 'unfit')"), [r.box, after.J("changes().map(c=>c.t)")]);
  after.R(`teRemoveEntry(changes().find(c=>c.rev === 'unfit'), [])`); await after.run();
  ck("... and can be removed from the list", after.J("tePendingN()") === 0, after.J("changes().map(c=>c.t)"));

  /* ---- one bad item: the rest is saved, the bad one stays pending ---- */
  const s = await page(A, {});
  const [u1, u2] = s.J(`BASE[0].filter(i=>i.kind === "button").slice(0, 2).map(i=>i.uid)`);
  s.R(`commit(()=>{ setEdit(${JSON.stringify(u1)}, {color: "not a colour"}); setEdit(${JSON.stringify(u2)}, {label: "Good one"}); }); teApplyAll({quiet: true});`); await s.run();
  r = await save(s);
  ck("one bad edit: the save works and names it", r.saved && r.last && r.last.skipped.length === 1, r.last || r.box);
  const s2 = await page(A, s.store);
  ck("... the good edit is in the file, the bad one is still pending", s2.J(`itemByUid(${JSON.stringify(u2)}).label`) === "Good one" &&
    s2.J(`(E.edits[${JSON.stringify(u1)}] || {}).color`) === "not a colour" && s2.J("tePendingN()") === 1, s2.J("changes().map(c=>c.t)"));
  const s3 = await page(B, {});
  ck("... also after the browser storage is gone", s3.J(`(E.edits[${JSON.stringify(u1)}] || {}).color`) === "not a colour", s3.J("changes().map(c=>c.t)"));
  s3.R(`commit(()=>{ delete E.edits[${JSON.stringify(u1)}]; delete E.ap.edits[${JSON.stringify(u1)}]; })`); await s3.run();

  /* ---- deleting a NEW thing that actions point at is the same as deleting an existing one, and undo brings them back ---- */
  const kinds = {
    strip: `(()=>{ const [c] = teDuplicate([mxOrder().find(i=>mo(i).t === "HardwareAudioSource")], 1, false); return {id: c, subj: "#" + c, del: "mxDelete(ID)"}; })()`,
    colour: `(()=>{ const c = mxAddColour("Gone Colour", "#aa2222", true); return {id: c, subj: "Group #" + c, del: "teDeleteColour(ID)"}; })()`,
    widget: `(()=>{ addWidget(PAL_WIDGET, 0, 0); const a = E.added.slice(-1)[0]; return {id: a.uid, subj: "#" + a.uid, del: "commit(()=>{ setEdit(ID, {deleted: true}); })"}; })()`};
  for (const kind of ["strip", "widget"]){
    const d = await page(A, {});
    d.R(`var PAL_WIDGET = {n: "Button", kind: "button", size: [1, 1], x: {}};`);
    const x = d.J(kinds[kind]);
    const who = d.J(`BASE[0].filter(i=>i.kind === "button")[0].uid`);
    d.R(`setDraft(${JSON.stringify(who)}, L=>{ L.length = 0; L.push({g: "Press", a: [{n: 1, act: "Trigger Widget", subj: ${JSON.stringify(x.subj)}, t: "Sequential", p: {}}]}); });`);
    d.timers.splice(0);
    const had = d.J(`JSON.stringify(draftOf(${JSON.stringify(who)}))`);
    d.R(x.del.replace("ID", JSON.stringify(x.id))); d.timers.splice(0).forEach(f=>f());
    const asked = d.J("!!IU.S");
    ck("deleting a new " + kind + " that an action uses asks first", asked, d.J("E.added.map(a=>a.uid)"));
    if (asked){ d.R("IU.S.ch.mode = 'remove'; IU.redraw(); document.getElementById('iugo').onclick(); IU.S = null");
      ck("... the action goes with it", d.J(`draftOf(${JSON.stringify(who)}).every(b=>b.a.every(a=>a.subj !== ${JSON.stringify(x.subj)}))`));
      d.R("undo()");
      ck("... and undo brings both back", d.J(`JSON.stringify(draftOf(${JSON.stringify(who)}))`) === had, d.J(`draftOf(${JSON.stringify(who)})`)); }
  }

  /* ---- every kind of change × what can happen around it ---- */
  const project = file, original = path.join(C.out, "original.lpproj");
  const pristine = ()=>{ fs.copyFileSync(original, project); fs.rmSync(C.backups, {recursive: true, force: true}); };
  const btn = i=>`BASE[0].filter(w=>w.kind === "button")[${i}]`;
  const input = `mxOrder().find(i=>mo(i).t === "HardwareAudioSource")`;
  const bus = `mxOrder().filter(i=>mo(i).t === "AudioBus")[1]`;
  const del = w=>`commit(()=>{ setEdit(${w}.uid, {deleted: true}); })`;
  const K = [
    {name: "rename", make: `commit(()=>setEdit(${btn(0)}.uid, {label: "Matrix"}))`, shows: `${btn(0)}.label === "Matrix" || itemByUid(${btn(0)}.uid).label === "Matrix"`, remove: del(btn(0))},
    {name: "actions", make: `setDraft(${btn(1)}.uid, L=>{ L.length = 0; L.push({g: "Press", a: [{n: 1, act: "Clock Pause", subj: "", t: "Sequential", p: {}}]}); })`,
      shows: `draftOf(${btn(1)}.uid).some(b=>b.g === "Press" && b.a.some(a=>a.act === "Clock Pause"))`, remove: del(btn(1))},
    {name: "delete widget", make: del(btn(2)), shows: `!BASE[0].some(w=>w.id === WID) `, id: `${btn(2)}.id`, remove: del(btn(2))},
    {name: "new widget", make: `addWidget({n: "Text", kind: "text", size: [1, 0.5], x: {}}, 0, 0); commit(()=>setEdit(E.added.slice(-1)[0].uid, {label: "Matrix new"}))`,
      shows: `D.pages[0].items.concat(BASE[0], E.added).some(w=>w && (w.label === "Matrix new" || (itemByUid(w.uid) || {}).label === "Matrix new"))`},
    {name: "new colour", make: `mxAddColour("Matrix colour", "#123456", true)`, shows: `mxOrder().some(i=>mxName(i) === "Matrix colour")`},
    {name: "strip value", make: `mxSet(${bus}, {gain: 0.25})`, shows: `Math.abs(mo(${bus}).gain - 0.25) < 1e-6`, remove: `mxDelete(${bus})`},
    {name: "new strip", make: `teDuplicate([${input}], 1, false)`, shows: `mxOrder().filter(i=>mo(i).t === "HardwareAudioSource").length === COUNT + 1`,
      count: `mxOrder().filter(i=>mo(i).t === "HardwareAudioSource").length`, remove: `mxDelete(${input})`}];
  const flush = async g=>{ g.answer(); g.timers.splice(0).forEach(f=>f()); await g.R("teSv.disk"); };
  const restore = async g=>{ g.R(`(()=>{ const b = teSvStore(TE_BK_KEY)[TE.path]; if (b && tePendingN() === 0){ teSv.undecided = false; teSvApply(b.E, "x", b.fileDate !== TE.date, false, b.names); teBkNow(true); } })()`); await flush(g); };
  fs.copyFileSync(project, original);
  for (const k of K){
    for (const cond of ["page reloaded", "second tab", "newer page file on disk", "file changed on disk", "target deleted"]){
      if (cond === "target deleted" && !k.remove) continue;
      pristine();
      let g = await page(A, {});
      const WID = k.id ? g.J(k.id) : null, COUNT = k.count ? g.J(k.count) : 0;
      const shown = h=>h.J(`(()=>{ const WID = ${JSON.stringify(WID)}, COUNT = ${COUNT}; return ${k.shows}; })()`);
      g.R(k.make); await flush(g); g.R("teApplyAll({quiet: true})"); await flush(g);
      const label = k.name + " × " + cond;
      if (cond === "page reloaded"){ g = await page(A, g.store); g.timers.splice(0).forEach(f=>f()); await restore(g); }
      if (cond === "second tab") await page(A, {});
      if (cond === "newer page file on disk"){ fs.writeFileSync(C.template, "<html>a newer page</html>"); await (await fetch(A + "/")).text(); }
      if (cond === "file changed on disk" || cond === "target deleted"){
        const mineKept = Object.assign({}, g.store);
        fs.rmSync(C.backups, {recursive: true, force: true});
        const o = await page(A, {});
        o.R(cond === "target deleted" ? k.remove : `commit(()=>setEdit(${btn(5)}.uid, {label: "Elsewhere"}))`); await flush(o); o.R("teApplyAll({quiet: true})");
        const or = await save(o);
        const first = await save(g);
        ck(label + ": the old page does not overwrite", or.saved && !first.saved, [or.box.slice(0, 300), first.box.slice(0, 300)]);
        g = await page(A, mineKept); await restore(g);
      }
      const n = g.J("tePendingN()");
      const r = await save(g);
      if (cond === "newer page file on disk") fs.writeFileSync(C.template, tpl);
      const h = await page(A, {});
      if (cond === "target deleted"){
        const left = h.J("changes().map(c=>strip(c.t) + ' | ' + strip(c.s))");
        ck(label + ": the save is not stopped", r.saved || r.box.indexOf("Nothing to write") >= 0, r.box.slice(0, 500));
        ck(label + ": nothing vanishes unnamed", k.name === "delete widget" || n === 0 || (r.last && r.last.skipped.length) || h.J("(E.unfit || []).length") > 0 || r.box.indexOf("Nothing to write") >= 0 ||
          (r.last && /gone|deleted|not in/i.test(JSON.stringify(r.last))), [n, left, r.last]);
      } else ck(label + ": saved, the change is in the file", r.saved && shown(h) && h.J("tePendingN()") === 0, [r.box.slice(0, 400), h.J("changes().map(c=>c.t)")]);
    }
  }
  process.exit(0);
})().catch(e=>{ ck("the harness runs to its end", false, e.stack); process.exit(1); });
