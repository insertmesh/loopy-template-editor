"use strict";
/* v0.18 page checks (called by test_v018.py; node, the REAL generated page in a stubbed DOM, no server, no files).
   usage: node v018_harness.js <rendered page.html> <tests dir>
   TE-91: a staged page delete warns about GLOBAL controller profiles that name a page at or after the lowest deleted page (shared helper with the move warning).
   TE-92: a NEW Switch Control Profile action made in the action card gets every project profile in its List with its first target. */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const loadPage = makeLoader(pageFile);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const sorted = x => x.slice().sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
const tick = () => new Promise(r => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };

/* global profiles as /api/globals/all returns them: mappings by position (page index = target.pos[1]); "Scene Activate" names the page as its Subject */
const act = (id, subj, pos) => ({id, subj, wa: "Press", params: {}, editable: !!pos, target: pos ? {pos, id: null, title: "", page_title: ""} : null});
const prof = (name, rows, o) => Object.assign({ok: true, name, path: "G:/" + name + ".lpcontrolprofile", rows: rows.map((a, i) => ({i, trig: "9" + i, actions: [a]}))}, o || {});
const SERVER = [
  prof("Pad Two", [act("Trigger Widget", "LPButtonWidget:2:0", ["ButtonWidget", 2, 0])]),                    // names page index 2
  prof("Scene Six", [act("Scene Activate", "5", null)]),                                                      // Scene Activate "5" = page index 5
  prof("Page One", [act("Trigger Widget", "LPButtonWidget:0:0", ["ButtonWidget", 0, 0])]),                    // page index 0 only
  prof("Broken", [act("Trigger Widget", "LPButtonWidget:3:0", ["ButtonWidget", 3, 0])], {ok: false}),         // not read: never named
  prof("Unlinked", [act("Trigger Widget", "LPButtonWidget:3:0", ["ButtonWidget", 3, 0])]),                    // unlinked in the browser: never named
];
const fetchImpl = async () => ({json: async () => ({ok: true, items: SERVER})});
const load = () => loadPage({fetch: fetchImpl, storage: {"te.globals.unloaded": JSON.stringify(["G:/Unlinked.lpcontrolprofile"])}});

(async () => {
  let pg = load(), R = pg.R, J = pg.J;
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const n = R("D.pages.length");
  ck("0.2 the project has at least 4 saved pages", n >= 4 && R("D.pages.every(p=>!p.isNew && p.sid!=null)"), String(n));
  const stageDel = (i) => { R(`commit(()=>{ const p = D.pages[${i}]; E.deletedScenes = (E.deletedScenes||[]).concat([{sid: String(p.sid), name: p.name, clips: 0, widgets: 0}]); })`); pg.answer(); R("teApplyAll({quiet: true})"); };
  const delRow = () => J("changes().filter(c=>String(c.uid).indexOf('__ds')===0).map(c=>c.s)").join(" || ");

  /* 1. deleting page index 1 (before the mapping on page index 2): warns and names the profile(s) */
  stageDel(1); R("changes()"); await flush();
  let s = delRow();
  ck("1.1 deleting a page before page index 2 puts a warning in the Changes row of the delete", /Global profile\(s\)/.test(s), s);
  ck("1.2 ... it names the profile that names page index 2 and the Scene Activate one at index 5", /Pad Two/.test(s) && /Scene Six/.test(s), s);
  ck("1.3 ... not the one on page index 0, not the unreadable one, not the unlinked one", !/Page One/.test(s) && !/Broken/.test(s) && !/Unlinked/.test(s), s);
  ck("1.4 ... same tone as the move warning: by page position, point at other pages (or at nothing), check on the Controllers page", /page position/.test(s) && /other pages/.test(s) && /nothing/.test(s) && /Controllers page/.test(s) && !/number/i.test(s), s);
  ck("1.5 ... nothing is rewritten: the save payload has no globals", !("globals" in J("buildPushPayload()")) || !(J("buildPushPayload().globals") || []).length);

  /* 2. deleting page index 2 itself warns too */
  pg = load(); R = pg.R; J = pg.J; stageDel(2); R("changes()"); await flush(); s = delRow();
  ck("2.1 deleting page index 2 (the page the mapping names) warns and names the profile", /Pad Two/.test(s), s);

  /* 3. deleting a page AFTER every mapping on a shown page: only Scene Activate 5 can still be hit */
  pg = load(); R = pg.R; J = pg.J; stageDel(3); R("changes()"); await flush(); s = delRow();
  ck("3.1 deleting page index 3: Pad Two (index 2) is not named, Scene Six (index 5) is", !/Pad Two/.test(s) && /Scene Six/.test(s), s);
  pg = load(); R = pg.R; J = pg.J; stageDel(n - 1); R("changes()"); await flush(); s = delRow();
  ck("3.2 deleting the LAST page: nothing names a page at or after it (here) -> no warning", n - 1 > 5 ? !/Global profile/.test(s) : true, s);

  /* 4. undo of the delete removes the warning; the delete box fills its own warning line */
  pg = load(); R = pg.R; J = pg.J; stageDel(1); R("changes()"); await flush();
  R(`teRemoveEntry(changes().find(c=>/Delete page/.test(c.t)), [])`); R("changes()"); await flush();
  ck("4.1 after Undo there is no delete row and no warning", delRow() === "" && R("TEPG.delHits.length") === 0, delRow());
  pg = load(); R = pg.R; J = pg.J;
  R("teDeletePage(1)"); await flush();
  const el = pg.doc.getElementById("dpglobal");
  ck("4.2 the delete box has a warning line that names the profiles once they are read", /Pad Two/.test(el.innerHTML) && /Controllers page/.test(el.innerHTML), el.innerHTML);
  ck("4.3 the delete box html carries that (hidden until filled) line", /id="dpglobal"/.test(pg.els.mbox ? pg.els.mbox.innerHTML : ""), "");
  pg = load(); R = pg.R; J = pg.J;
  R(`teDeletePage(${n - 1})`); await flush();
  ck("4.4 the delete box of the last page shows no warning", !/Pad Two|Scene Six/.test(pg.doc.getElementById("dpglobal").innerHTML), pg.doc.getElementById("dpglobal").innerHTML);

  /* 5. the move warning still works through the shared helper (and Scene Activate counts there too) */
  pg = load(); R = pg.R; J = pg.J;
  R("tePgMove(0, 1)"); await flush();
  ck("5.1 moving page 1 down still names the profile on page index 0 (and only those on pages that moved)", /Page One/.test(R("teGlobalMoveNote()")) && !/Pad Two/.test(R("teGlobalMoveNote()")) && !/Scene Six/.test(R("teGlobalMoveNote()")), R("teGlobalMoveNote()"));

  /* 6. TE-92: a new Switch Control Profile action made in the card */
  pg = load(); R = pg.R; J = pg.J;
  const profs = J("RT.profiles");
  ck("6.1 the project has at least 3 profiles", profs.length >= 3, JSON.stringify(profs));
  const mk = () => `(()=>{ const r = RA.find(x=>fileId(x)=="Switch Control Profile"); return makeActionR(r); })()`;
  let a;
  const sortedP = sorted(profs);
  a = J(mk());
  ck("6.2 a new Switch Control Profile action made in the card has a project profile as target and EVERY project profile in its List (sorted)", profs.includes(a.subj) && JSON.stringify(a.p.List) === JSON.stringify(sortedP) && a.p.Context === 1, JSON.stringify(a));
  a = J(`(()=>{ const a=${mk()}; teProfSet(a, {to: ${JSON.stringify(profs[0] === a.subj ? profs[1] : profs[0])}}); return a; })()`);
  ck("6.3 changing the target of the new action keeps the full List", JSON.stringify(a.p.List) === JSON.stringify(sortedP), JSON.stringify(a));
  a = J(`(()=>{ const a=${mk()}; a.p.List = [${JSON.stringify(profs[2])}, a.subj]; teProfSet(a, {to: ${JSON.stringify(profs[1])}}); return a; })()`);
  ck("6.4 a List ticked by hand on the new action is kept (target added), never refilled", JSON.stringify(a.p.List) === JSON.stringify(sorted([profs[2], profs[1]].filter((x, i, l) => l.indexOf(x) === i))) || a.p.List.includes(profs[2]) && a.p.List.length <= 3 && a.p.List.length < sortedP.length + 1, JSON.stringify(a.p.List));
  a = J(`(()=>{ const a={n:0, act:"Switch Control Profile", rname:"Select Controller Profile", subj:"", t:"Sequential", p:{Context:1}, o:{}}; teProfSet(a, {to: ${JSON.stringify(profs[1])}}); return a; })()`);
  ck("6.5 a new action that has no target yet gets the full List with its first target", JSON.stringify(a.p.List) === JSON.stringify(sortedP) && a.subj === profs[1], JSON.stringify(a));
  a = J(`(()=>{ const a=${mk()}; delete a.rname; delete a.p.List; teProfSet(a, {to: ${JSON.stringify(profs[1])}}); return a; })()`);
  ck("6.6 an action that is not new (no rname, as read from the file) is not filled in", !("List" in a.p), JSON.stringify(a));
  a = J(`(()=>{ const a={act:"Switch Control Profile", subj:${JSON.stringify(profs[0])}, t:"Sequential", p:{Context:1}}; teProfSet(a, {to: ${JSON.stringify(profs[1])}}); return a; })()`);
  ck("6.8 an action from the file with a target keeps having no List when the target changes", !("List" in a.p), JSON.stringify(a));
  console.log(fails ? "harness: " + fails + " failed" : "harness ok", total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + e.stack); process.exit(2); });
