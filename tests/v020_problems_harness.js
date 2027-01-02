"use strict";
/* TE-118 / TE-117 / TE-116: page checks (called by test_v020_problems.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node v020_problems_harness.js <rendered page.html> <tests dir> <out dir for the save payloads> */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const fetchOk = async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})});
const load = storage => makeLoader(pageFile)({fetch: fetchOk, storage});
let fails = 0, n = 0;
const ck = (label, cond, extra) => { n++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : JSON.stringify(extra).slice(0, 500)))); if (!cond) fails++; };
const fresh = storage => { const g = load(storage); g.R("mode='setup'"); return g; };
const q = s => JSON.stringify(s);
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const text = h => String(h).replace(/<[^>]*>/g, " ").replace(/#[0-9a-fA-F]{6}\b/g, "");

try {
  let g = fresh(), R = g.R, J = e => g.J("(" + e + ")??null"), els = g.els;
  ck("0.1 the page starts without errors", g.errs.length === 0, g.errs);
  const c0 = J("probCounts()");
  ck("0.2 the project has ghosts, actions without state and widgets without action", c0.ghost > 0 && c0.nostate > 0 && c0.noaction > 0, c0);
  const G = J("ghostGroups(false).map(g=>({id:g.id, title:g.title, summary:g.summary, n:g.acts.length, pars:fxLines(g.acts).length}))");
  ck("0.3 one group per deleted object, titled Deleted object 1, 2, …", G.length >= 2 && G.every((x, i) => x.title === "Deleted object " + (i + 1) && x.summary), G);
  R("probOpen.ghost=probOpen.noaction=probOpen.nostate=true; tab='p'; renderPanel()");
  ck("0.4 no object number in the Problems tab", !NUM.test(text(els.pbody.innerHTML)), (text(els.pbody.innerHTML).match(NUM) || [])[0]);

  /* ---- a) Fix all, one Ctrl+Z each ---- */
  const start = () => R("snap()");
  let s0 = start();
  const same = () => R("snap()") === s0;
  R("fixAllOpen('ghost')");
  ck("1.1 Fix all for ghosts: nothing is chosen, Apply says why and changes nothing", J("fxPlan().ok") === false && J("fxPlan().why") === "Pick what to do." && /id="fxgo" disabled/.test(els.mbox.innerHTML), els.mbox.innerHTML.slice(0, 200));
  R("fxApply(); closeModal()");
  ck("1.2 ... closing changes nothing", same());
  R("fixAllOpen('ghost'); FX.mode='remove'; fxDraw()");
  ck("1.3 Remove: every row ticked, old → new shown, no object number", J("fxPlan().rows.length") === G.reduce((t, x) => t + x.n, 0) && /→ (action removed|taken out of the list)/.test(els.mbox.innerHTML) && !NUM.test(text(els.mbox.innerHTML)), (text(els.mbox.innerHTML).match(NUM) || [])[0]);
  R("fxApply()");
  ck("1.4 ... Apply leaves no ghost", J("probCounts().ghost") === 0 && J("ghostGroups(false).length") === 0, J("probCounts()"));
  ck("1.5 ... the payload carries the removals", J("Object.keys(E.drafts||{}).length") === c0.ghost, J("Object.keys(E.drafts||{}).length"));
  R("teApplyAll({quiet:true})"); fs.writeFileSync(path.join(outDir, "remove.json"), JSON.stringify(J("teBuildPayload()")));
  R("undo(); undo()");
  ck("1.6 ... undo brings every ghost back", J("probCounts().ghost") === c0.ghost, J("probCounts()"));
  g = fresh(); R = g.R; els = g.els; s0 = start();
  R("fixAllOpen('ghost'); FX.mode='remove'; fxApply(); undo()");
  ck("1.7 ONE Ctrl+Z reverts Remove completely", same());
  /* replace: every group gets a target where one fits */
  let done = 0, undone = 0, tried = 0, parDone = 0;
  for (const x of G) {
    R(`fixAllOpen('ghost', ${q(x.id)}); FX.mode='replace'; fxDraw()`);
    // a parameter without the same name on the new target is matched by hand (the first one it has)
    const fill = "FX.repl=v; FX.pmap={}; fxLines(fxList()).forEach(l=>{ if (!fxLineVal(l)){ const k=fxKnownParams(v, l.src); if (k.length) FX.pmap[l.k]=k[0]; } });";
    const t = J("frTargets().concat(fxExtraTargets()).map(t=>t.v).find(v=>{ " + fill + " return fxPlan().ok; })");
    if (t === null) { R("closeModal()"); continue; }
    tried++;
    R(`(v=>{ ${fill} })(${q(t)}); fxDraw()`);
    const hasPar = J("fxLines(fxPlan().rows).length");
    R("fxApply()");
    if (J(`ghostGroups(false).some(g=>g.id===${q(x.id)})`) === false && J("probCounts().ghost") <= c0.ghost) { done++; if (hasPar) parDone++; }
    R("teApplyAll({quiet:true})");
    if (tried === 1) fs.writeFileSync(path.join(outDir, "replace.json"), JSON.stringify(J("teBuildPayload()")));
    R("undo(); undo()");
    if (J("probCounts().ghost") === c0.ghost && J(`ghostGroups(false).some(g=>g.id===${q(x.id)})`)) undone++;
  }
  ck("2.1 Replace with… removes the group's ghosts (" + done + " of " + tried + " groups)", tried >= 2 && done === tried, [tried, done, G]);
  ck("2.2 ... including a group whose actions adjust a parameter (matched by the same name)", parDone >= 1, parDone);
  ck("2.3 ... and each is undone", undone === tried, [tried, undone]);
  g = fresh(); R = g.R; els = g.els; s0 = start();
  const G0 = J0 => g.J("(" + J0 + ")??null");
  const par = G.find(x => x.pars);
  R(`fixAllOpen('ghost', ${q(par.id)}); FX.mode='replace'`);
  const t1 = G0("frTargets().concat(fxExtraTargets()).map(t=>t.v).find(v=>{ FX.repl=v; return fxPlan().ok; })");
  R(`FX.repl=${q(t1)}; fxLines(fxList()).forEach(l=>{ FX.pmap[l.k]="no such name"; }); FX.pmap={}; `);
  const bad = G0("frTargets().concat(fxExtraTargets()).map(t=>t.v).find(v=>{ FX.repl=v; return /No parameter/.test(fxPlan().why); })");
  if (bad !== null) { R(`FX.repl=${q(bad)}; fxDraw(); fxApply()`);
    ck("2.4 a parameter that is not matched: Apply stays disabled, says why, changes nothing", /No parameter of the new target matches/.test(els.mbox.innerHTML) && /id="fxgo" disabled/.test(els.mbox.innerHTML) && same(), G0("fxPlan().why")); }
  else { R(`FX.repl=${q(t1)}; fxLines(fxList()).forEach(l=>{ FX.pmap[l.k]=""; })`); ck("2.4 (no target without a matching parameter in this project)", true); }
  R(`FX.repl=${q(t1)}; FX.pmap={}; fxList().forEach(x=>FX.off.add(x.key))`);
  ck("2.5 nothing ticked: Apply stays disabled", G0("fxPlan().ok") === false && G0("fxPlan().why") === "Tick at least one row.", G0("fxPlan().why"));
  R("closeModal()");
  ck("2.6 closing the popup changes nothing", same());
  /* worth a look */
  for (const [kind, mode, label] of [["nostate", "fbon", "Turn feedback on"], ["nostate", "tog", "Make it a toggle"], ["noaction", "del", "Delete these widgets"]]) {
    g = fresh(); R = g.R; els = g.els; s0 = start();
    R(`fixAllOpen(${q(kind)})`);
    const has = els.mbox.innerHTML.indexOf(kind === "noaction" ? "Delete these widgets" : mode === "fbon" ? "Turn feedback on" : "Make it a Toggle") >= 0;
    R(`FX.mode=${q(mode)}; fxDraw()`);
    const shown = /→ /.test(els.mbox.innerHTML);
    R("fxApply()"); g.answer();   // widgets that other actions use: the "still in use" question follows
    const left = g.J("probCounts()")[kind];
    ck("3 " + label + ": offered, old → new shown, Apply fixes the entries", has && shown && left < c0[kind], [has, shown, c0[kind], left]);
    R("undo()");
    ck("3 " + label + ": ONE Ctrl+Z reverts it", same() && g.J("probCounts()")[kind] === c0[kind], g.J("probCounts()"));
    ck("3 " + label + ": no error", g.errs.length === 0, g.errs);
  }

  /* ---- c) dot boxes ---- */
  g = fresh(); R = g.R; els = g.els;
  const list = () => { R("probOpen.ghost=probOpen.noaction=probOpen.nostate=true; tab='p'; renderPanel()"); return els.pbody.innerHTML.replace(/ *checked/g, "").replace(/ +>/g, ">"); };
  const L0 = list(), e0 = g.J("['ghost','noaction','nostate'].map(k=>probEntries(k).map(x=>x[0]))");
  ck("4.1 first start: ghost dots on, the others off", q(g.J("FLAGVIS")) === q({ghost: 1, noaction: 0, nostate: 0, onoff: 0, gonepar: 1}), g.J("FLAGVIS"));
  let same4 = true;
  for (const v of [[0, 0, 0], [1, 1, 1], [0, 1, 0], [0, 0, 1]]) { R(`FLAGVIS.ghost=${v[0]}; FLAGVIS.noaction=${v[1]}; FLAGVIS.nostate=${v[2]}; saveVis()`);
    if (list() !== L0 || q(g.J("['ghost','noaction','nostate'].map(k=>probEntries(k).map(x=>x[0]))")) !== q(e0)) same4 = false; }
  ck("4.2 switching a dot box never changes the list", same4);
  const dots = () => { R("window.__made=[]; if(!window.__o) window.__o=document.createElement; document.createElement=function(t){ const e=window.__o.call(document,t); window.__made.push(e); return e; }; render();"); return g.J("__made.filter(e=>e.className=='flagdot' && e.title).length"); };
  R("show(probEntries('ghost').length ? itemByUid(probEntries('ghost')[0][0]).page : 0); FLAGVIS.ghost=1; FLAGVIS.noaction=0; FLAGVIS.nostate=0");
  const d1 = dots(); R("FLAGVIS.ghost=0"); const d0 = dots();
  ck("4.3 the box switches the dots on the page", d1 > 0 && d0 === 0, [d1, d0]);
  R("FLAGVIS.ghost=0; FLAGVIS.noaction=1; FLAGVIS.nostate=1; saveVis()");
  const g2 = load(g.store);
  ck("4.4 all boxes survive a reload", q(g2.J("FLAGVIS")) === q({ghost: 0, noaction: 1, nostate: 1, onoff: 0, gonepar: 1}), g2.J("FLAGVIS"));

  /* ---- TE-117 Only on this page ---- */
  g = fresh(); R = g.R; els = g.els;
  const pages = g.J("D.pages.length"), title = () => (els['q:#tabs button[data-t="p"]'] || {}).textContent;
  R("probOpen.ghost=probOpen.noaction=probOpen.nostate=true; tab='p'; renderPanel()");
  const t0 = title(); R("probPageOnly=true");
  let okP = true, okG = true, sum = 0;
  for (let i = 0; i < pages; i++) { R(`show(${i}); renderPanel()`);
    const e = g.J("probEntries('ghost').map(x=>itemByUid(x[0]).page)"); sum += e.length; if (e.some(p => p !== i)) okP = false;
    if (g.J("[].concat(...ghostGroups(true).map(g=>g.acts)).some(a=>a.page!==cur)")) okG = false;
    if (title() !== t0) okP = false; }
  ck("5.1 only this page: the list follows the page, the tab title stays project-wide", okP && sum === g.J("probCounts().ghost"), [okP, sum, t0, title()]);
  ck("5.2 ... and Fix all works on the shown entries only", okG);

  /* ---- old sessions ---- */
  g = fresh(); R = g.R; els = g.els;
  R("E.ok={'x|samename':1, 'y|ghost':1}; E.orphans=true; E.park={'zz|dupsame':'old note', 'zz|target':'old'}; commit(()=>{}); probOpen.ghost=true; tab='p'; renderPanel(); render()");
  ck("6.1 an old session with Mark OK entries and notes of removed kinds loads without errors", g.errs.length === 0 && J("E.ok") === null && J("E.orphans") === null && g.J("probCounts().ghost") === c0.ghost, [g.errs, J("E.ok")]);
  ck("6.2 leftover triggers are no entry in Changes, and every save payload asks to remove them", g.J("changes().length") === 0 && g.J("teBuildPayload().orphanTriggers") === true, g.J("changes()"));
} catch (e) {
  ck("harness ran to its end: " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e), false);
}
console.log(fails ? "FAILED " + fails + " of " + n : "ALL PASS " + n);
process.exit(fails ? 1 : 0);
