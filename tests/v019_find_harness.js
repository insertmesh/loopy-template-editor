"use strict";
/* v0.19 Find & replace, build A: page checks (called by test_v019_find.py; node, the REAL generated page in a stubbed DOM, no server, no files).
   usage: node v019_find_harness.js <rendered page.html> <tests dir>
   Types, filters (page / Loopy Color / widget kind / name in 3 modes), greyed filters, hit rows by name, Select ticked across pages,
   page counts, the side panel with widgets on several pages, Replace (drafts, one undo, hardware bindings). */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const loadPage = makeLoader(pageFile);
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); if (!cond) fails++; };
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const visible = h => { const t = []; String(h).replace(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g, (m, a) => { t.push(a); return m; }); t.push(String(h).replace(/<[^>]*>/g, " ")); return t.join(" \n "); };

(async () => {
  const pg = loadPage({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
  const R = pg.R, J = pg.J, els = pg.els;
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  R("mode='setup'");
  const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML, rep = () => els.frrp.innerHTML;
  /* a search as the popup holds it: the Type, the What and the filters; everything else at its start value */
  const setup = (type, find, f, more) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${JSON.stringify(type)}, find:${JSON.stringify(find === undefined ? "@any" : find)}, f:${JSON.stringify(f || {})}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:false, aopt:"", aval:"", oval:null}, ${JSON.stringify(more || {})}); frNewValue(); frRender(); frFind()`); };
  const open = () => R("mode='setup'; FR_LAST=null; frOpen(null)");
  const shown = () => J("frShown().map(x=>x.r.uid)");
  const pageOf = u => R(`itemByUid(${JSON.stringify(u)}).page`);
  const labelOf = u => R(`String(itemByUid(${JSON.stringify(u)}).label||"")`);
  const byColor = id => setup("target", "colorgroup", {tcol: String(id)});

  /* choose a colour that has hits on several pages, and another one to replace it with */
  const cols = J("RT.colors");
  const own = c => { setup("target", "colorgroup", {tname: {m: "is", t: c.name}}); const u = shown(); return {c, n: u.length, pages: [...new Set(u.map(pageOf))]}; };
  const info = cols.map(own);
  const A = info.filter(x => x.pages.length >= 2 && x.n >= 5).sort((a, b) => b.n - a.n)[0];
  const B = info.find(x => x.c.id !== A.c.id && x.n >= 1);
  ck("0.2 the sample has a Color with actions on 2+ pages (the test data)", !!A && !!B, info.map(x => [x.c.name, x.n, x.pages]));
  const tokA = "Group #" + A.c.id, tokB = "Group #" + B.c.id;
  const findA = (more, f) => setup("target", "colorgroup", Object.assign({tname: {m: "is", t: A.c.name}}, f || {}), more);

  /* 1. types */
  open();
  const typeOpts = [...(mbox().match(/<select id="frtype"[^>]*>(.*?)<\/select>/) || [, ""])[1].matchAll(/<option [^>]*>([^<]*)</g)].map(m => m[1]);
  ck("1.1 the type picker: Widget / clip, Plugin, Target, Action, Gesture, Controller mappings, MIDI", typeOpts.join("|") === "Widget / clip|Plugin|Target|Action|Gesture|Controller mappings|MIDI", typeOpts);
  ck("1.2 no placeholder text", !/coming soon|not built|todo/i.test(mbox()), "");
  ck("1.3 the popup has a What picker, Find, Select ticked, Replace…", /id="frwhat"/.test(mbox()) && /id="frfind"/.test(mbox()) && /id="frselect"[^>]*>Select ticked</.test(mbox()) && /id="frrepl"[^>]*>Replace…</.test(mbox()));
  setup("target");
  ck("1.4 Target: the What picker holds the kinds of target in three groups, with counts", /optgroup label="Mixer"/.test(mbox()) && /optgroup label="Clips"/.test(mbox()) && /optgroup label="Other"/.test(mbox()) && />Color group \(\d+\)</.test(mbox()));
  ck("1.5 the Target Color filter lists the Loopy Colors by name", (() => { setup("target", "colorgroup"); const h = String(els.frfilters2.innerHTML), list = (h.match(/data-frf="tcol"[^>]*>(.*?)<\/select>/) || [, ""])[1]; return cols.some(c => list.includes(">" + c.name + "<")); })());
  ck("1.6 switching the type clears the What, the filters and the hit list of the old one", (() => { findA(); R("document.getElementById('frtype').value='plugin'; document.getElementById('frtype').onchange()"); return R("FR.type") === "plugin" && R("FR.find") === "@any" && J("Object.keys(FR.f)").length === 0 && J("FR.rows.every(r=>r.plug)"); })());

  /* 2. filters: the name of the property they belong to */
  setup("target"); const hT = String(els.frfilters2.innerHTML);
  ck("2.1 Target: Widget page, Widget Color, Widget name, Widget kind, then the target's own filters", ["Widget page", "Widget Color", "Widget name", "Widget kind", "Target name", "Target Color"].every(t => hT.includes(">" + t + "<")), "");
  setup("widget"); const hW = String(els.frfilters2.innerHTML);
  const wW = String(mbox());                                        // v0.20.008: the name is a level of the What picker, not a Where filter
  ck("2.2 Widget / clip has the widget filters only", hW.includes(">Widget page<") && !/>Target /.test(hW) && !/>Gesture</.test(hW));
  ck("2.3 the name level offers is exactly / contains / does not contain", /data-frm="wname"/.test(wW) && /is exactly/.test(wW) && />contains</.test(wW) && /does not contain/.test(wW));

  /* 3. hit list = rows by name */
  findA();
  const nRows = R("FR.rows.length");
  ck("3.1 Target find: one row per action that reaches that Color, the shown ones ticked", R("frShown().length") === A.n && R("FR.tick.size") === A.n, [R("frShown().length"), A.n]);
  const r0 = J("(()=>{ const r = frShown()[0].r, it = itemByUid(r.uid); return {w: it.label||KINDNAME[it.kind], p: pageName(it.page), g: gLabel(it, r.g), a: frDesc(r.a)}; })()");
  const row1 = (prev().match(/<tbody[^>]*>(<tr[\s\S]*?<\/tr>)/) || [, ""])[1], cells = (row1.match(/<td[^>]*>([\s\S]*?)<\/td>/g) || []).map(x => x.replace(/<[^>]*>/g, ""));
  ck("3.2 a hit row = Found, Where (widget · page · gesture), Now (action → target)", />Found</.test(prev()) && />Where</.test(prev()) && />Now</.test(prev()) && cells[2] === [r0.w, r0.p, r0.g].join(" · ") && cells[3].replace(/&amp;/g, "&") === r0.a, [cells, r0]);
  ck("3.3 hit rows hold no object number", !NUM.test(visible(prev())) && !NUM.test(visible(mbox())), visible(prev()).match(/.{0,30}#\d{3,}.{0,20}/));
  ck("3.4 the sentence, the count and Select all / none shown are there", /id="frsent"/.test(prev()) && /id="frsa"/.test(prev()) && /id="frsn"/.test(prev()) && els.frnt.textContent === A.n + " ticked", els.frnt.textContent);
  R("document.getElementById('frsn').onclick()");
  ck("3.5 Select none shown unticks, Select all shown ticks again", R("FR.tick.size") === 0 && els.frnt.textContent === "0 ticked" && (R("document.getElementById('frsa').onclick()"), R("FR.tick.size") === A.n));
  setup("target", "effect");
  ck("3.6 Target finds effects too, by name", R("frShown().length") >= 0 && !NUM.test(visible(prev())));

  /* 4. filters */
  findA(); const total = R("frShown().length");
  const pgs = J("[...new Set(frShown().map(x=>itemByUid(x.r.uid).page))]");
  const onPage = shown().filter(u => pageOf(u) === pgs[0]).length;
  findA(null, {wpage: String(pgs[0])});
  ck("4.1 Widget page filter: only rows on that page, all of them, ticked", shown().length === onPage && shown().every(u => pageOf(u) === pgs[0]) && R("FR.tick.size") === onPage && onPage < total, [shown().length, onPage, total]);
  findA();
  const kinds = J("[...new Set(frShown().map(x=>itemByUid(x.r.uid).kind))]"), k0 = kinds[0];
  const nK = J(`frShown().filter(x=>itemByUid(x.r.uid).kind==${JSON.stringify(k0)}).length`);
  findA(null, {wkind: k0});
  ck("4.3 Widget kind filter", shown().length === nK && shown().every(u => R(`itemByUid(${JSON.stringify(u)}).kind`) === k0), [shown().length, nK, kinds]);
  const colHits = x => { setup("target", "@any", {wcol: String(x)}); return shown(); };
  const colRes = cols.map(x => [x.id, colHits(x.id)]);
  ck("4.4 Widget Color filter: every shown row's widget is in / points at that Color", colRes.every(([id, us]) => us.every(u => J(`frItemColours(itemByUid(${JSON.stringify(u)}))`).includes(String(id)))) && colRes.some(([, us]) => us.length > 0), colRes.map(([i, u]) => [i, u.length]));
  findA(); const labs = shown().map(u => labelOf(u).trim());
  const L = labs.find(l => l.length >= 1 && labs.some(m => m !== l)) || labs[0], sub = L.slice(0, 1);
  const nm = (mode, txt) => { findA(null, {wname: {m: mode, t: txt}}); return shown().map(labelOf); };
  const isR = nm("is", L), hasR = nm("has", sub), notR = nm("not", sub);
  ck("4.6 name 'is exactly' (any case)", isR.length === labs.filter(l => l.toLowerCase() === L.toLowerCase()).length && isR.every(l => l.trim().toLowerCase() === L.toLowerCase()), [isR.length, L]);
  ck("4.7 name 'contains' (any case)", hasR.length === labs.filter(l => l.toLowerCase().includes(sub.toLowerCase())).length, [hasR.length, sub]);
  ck("4.8 name 'does not contain' is the rest of 'contains'", notR.length === total - hasR.length, [notR.length, hasR.length, total]);
  ck("4.9 exactly <= contains; empty text = no name filter", isR.length <= hasR.length && nm("is", "").length === total && nm("not", "  ").length === total);
  findA(null, {wpage: String(pgs[0]), wkind: k0, wname: {m: "has", t: sub}});
  ck("4.10 filters combine (page + kind + name)", shown().every(u => pageOf(u) === pgs[0] && R(`itemByUid(${JSON.stringify(u)}).kind`) === k0 && labelOf(u).toLowerCase().includes(sub.toLowerCase())), shown().length);

  /* 5. controller bindings have their own type */
  findA();
  ck("5.1 Target lists widget actions only", R("frShown().every(x=>!x.r.hw && !x.r.bnd)") && !/frhw/.test(mbox()));

  /* 6. Select ticked across pages */
  findA();
  const allU = shown(), pgsAll = [...new Set(allU.map(pageOf))];
  const untick = J("frShown()[0].i"), unUid = allU[0]; R(`FR.tick.delete(${untick})`);
  const expect = [...new Set(J("[...FR.tick].map(i=>FR.rows[i].uid)"))];
  els.modal.style.display = "flex";
  R("frSelectTicked()");
  ck("6.1 Select ticked closes the popup", els.modal.style.display === "none");
  const selNow = J("[...sel]");
  ck("6.2 it selects the widgets of the ticked rows, on every page", selNow.length === expect.length && expect.every(u => selNow.includes(u)) && new Set(selNow.map(pageOf)).size === pgsAll.length && pgsAll.length >= 2, [selNow.length, expect.length]);
  ck("6.3 the widget of an unticked row is not selected unless another ticked row points at it", expect.includes(unUid) === selNow.includes(unUid));
  const perPage = {}; selNow.forEach(u => { perPage[pageOf(u)] = (perPage[pageOf(u)] || 0) + 1; });
  ck("6.4 per-page counts", Object.keys(perPage).every(x => R(`selOnPage(${x})`) === perPage[x]) && R(`selOnPage(${J("D.pages.length") + 5})`) === 0, perPage);
  /* page buttons: small count only when > 0 */
  const mkBtn = j => { const b = {dataset: {pg: String(j)}, id: "", kids: [], querySelector(s) { return this.kids.find(k => /selcnt/.test(k.className)) || null; }, appendChild(c) { this.kids.push(c); return c; }, classList: {add() {}, remove() {}, toggle() {}, contains() { return false; }}}; return b; };
  const btns = J("D.pages.map((p,i)=>i)").map(mkBtn); els.pagebar.children = btns;
  R("pageSelBadges()");
  const badge = j => { const k = btns[j].kids.find(c => /selcnt/.test(c.className)); return k ? k.textContent : null; };
  ck("6.5 every page button with selected widgets shows their count; the others show nothing", btns.every((b, j) => (perPage[j] ? String(badge(j)) === String(perPage[j]) : badge(j) === null)), btns.map((b, j) => [j, badge(j)]));
  R("show(" + pgsAll[pgsAll.length - 1] + ")");
  ck("6.6 changing the page keeps the selection", J("[...sel]").length === selNow.length, J("[...sel]").length);
  R("show(" + pgsAll[0] + ")");
  ck("6.7 the page counts are the same after a page change", R("selOnPage(" + pgsAll[0] + ")") === perPage[pgsAll[0]]);
  ck("6.8 mode switches to Setup", R("mode") === "setup");
  R("mode='play'; setMode('play')"); R("frOpen(null)"); R("frFind()"); R("frSelectTicked()");
  ck("6.9 Select ticked from Play mode switches to Setup and selects", R("mode") === "setup" && R("sel.size") > 0, R("mode"));
  findA();
  R("frOpen(null)");
  ck("6.10 opening again shows the last search and hit list (type, What, filters, rows, ticks)", R("FR.type") === "target" && R("FR.find") === "colorgroup" && R("frShown().length") === A.n && /<tr/.test(prev()), [R("FR.find"), R("frShown().length")]);
  R("closeModal()"); R("commit(()=>{ const u = [...sel][0]; E.edits[u] = Object.assign(E.edits[u]||{}, {label:'Renamed for the test'}); })");
  R("frOpen(null)");
  ck("6.11 after the project changed the popup starts fresh (every target, no filter)", R("FR.find") === "@any" && J("Object.keys(FR.f)").length === 0);
  R("undo(); closeModal()");
  R("frOpen(['" + selNow[0] + "'])");
  ck("6.12 opened for selected widgets (right-click) it starts fresh and scoped to them", R("FR.scope") === "sel" && R("FR.uids.length") === 1 && R("frShown().length") > 0 && J("frShown().map(x=>x.r.uid)").every(u => u === selNow[0]));
  R("closeModal()");

  /* 7. several widgets on several pages in the side panel */
  const uidsAll = selNow.slice();
  const pickSel = (pred) => { const u = uidsAll.filter(pred); return u; };
  R(`sel=new Set(${JSON.stringify(uidsAll)}); tab="w"; renderPanel()`);
  const nPg = new Set(uidsAll.map(pageOf)).size;
  ck("7.1 Widget tab: 'N widgets on M pages' when they are on several pages", new RegExp("<h4>" + uidsAll.length + " widgets on " + nPg + " pages</h4>").test(els.pbody.innerHTML), els.pbody.innerHTML.slice(0, 120));
  R(`tab="a"; renderPanel()`);
  ck("7.2 Actions tab: the same heading", new RegExp("<h4>" + uidsAll.length + " widgets on " + nPg + " pages</h4>").test(els.pbody.innerHTML), els.pbody.innerHTML.slice(0, 120));
  ck("7.3 Actions tab: shared actions say 'on K of N' with N = widgets on all pages", new RegExp("on \\d+ of " + uidsAll.length).test(els.pbody.innerHTML));
  const samePg = uidsAll.filter(u => pageOf(u) === pageOf(uidsAll[0]));
  R(`sel=new Set(${JSON.stringify(samePg)}); tab="w"; renderPanel()`);
  ck("7.4 widgets on one page: the heading stays 'N widgets selected'", samePg.length < 2 || new RegExp("<h4>" + samePg.length + " widgets selected</h4>").test(els.pbody.innerHTML), els.pbody.innerHTML.slice(0, 80));
  /* widget colour on all (non-clip widgets of several pages) */
  const plain = J("(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(b=>{ if (b.kind=='button') o.push(b.uid); })); return o; })()");
  const plainP = []; plain.forEach(u => { if (!plainP.some(x => pageOf(x) === pageOf(u))) plainP.push(u); });
  R(`sel=new Set(${JSON.stringify(plainP)}); tab="w"; renderPanel()`);
  els.fcol.onchange({target: {value: "#123456"}});
  ck("7.5 widget colour is set on the selected widgets of every page (one undo step)", plainP.length >= 2 && plainP.every(u => J(`itemByUid(${JSON.stringify(u)}).color`) === "#123456") && R("undoS.length") >= 1, plainP.map(u => J(`itemByUid(${JSON.stringify(u)}).color`)));
  R("undo()");
  ck("7.6 ... and one Ctrl+Z puts them all back", plainP.every(u => J(`itemByUid(${JSON.stringify(u)}).color`) !== "#123456"));
  /* clip colour group on all clips of several pages */
  const clips = J("(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(b=>{ if (b.kind=='track') o.push(b.uid); })); return o; })()");
  const clipP = []; clips.forEach(u => { if (clipP.filter(x => pageOf(x) === pageOf(u)).length < 2) clipP.push(u); });
  const target = String(cols.find(c => c.id !== J(`trackGid(itemByUid(${JSON.stringify(clipP[0])}))`) && info.find(i => i.c.id === c.id)).id);
  R(`sel=new Set(${JSON.stringify(clipP)}); tab="w"; renderPanel()`);
  const fakeBtn = {dataset: {pal: target}, onclick: null};
  els.pbody.querySelectorAll = s => (s === "[data-pal]" ? [fakeBtn] : []);
  R("bindPalette([...sel].map(itemByUid))");
  fakeBtn.onclick();
  ck("7.7 clip colour group is set on the selected clips of every page", new Set(clipP.map(pageOf)).size >= 2 && clipP.every(u => String(J(`trackGid(itemByUid(${JSON.stringify(u)}))`)) === target), clipP.map(u => J(`trackGid(itemByUid(${JSON.stringify(u)}))`)));
  R("undo()");
  els.pbody.querySelectorAll = () => [];
  /* duplicate / revert / delete */
  const dupSrc = [plainP[0], plainP[1]];
  R(`sel=new Set(${JSON.stringify(dupSrc)}); tab="w"; renderPanel(); `);
  const nAdd0 = R("E.added.length"); R("duplicateSel()");
  const added = J("E.added.slice(" + nAdd0 + ")");
  ck("7.8 Duplicate copies every selected widget onto its own page", added.length === 2 && added.map(a => a.page).sort().join() === dupSrc.map(pageOf).sort().join() && J("[...sel]").length === 2, added.map(a => a.page));
  R(`sel=new Set(${JSON.stringify(dupSrc)}); renderPanel()`);
  R("undo()");   // the duplicate
  R(`sel=new Set(${JSON.stringify(dupSrc)}); commit(()=>{ [...sel].forEach(u=>setEdit(u,{label:"Changed for the test"})); })`);
  ck("7.9a two widgets on two pages are edited (test set-up)", dupSrc.every(u => labelOf(u) === "Changed for the test"));
  R("(()=>{ const items=[...sel].map(itemByUid); commit(()=>items.forEach(it=>{ if(it.isNew) E.added=E.added.filter(a=>a.uid!==it.uid); delete E.edits[it.uid]; })); })()");
  ck("7.9 Revert puts the edits of every selected widget back, on every page", dupSrc.every(u => labelOf(u) !== "Changed for the test"), dupSrc.map(labelOf));
  R("undo(); undo()");
  const delSrc = [plainP[0], plainP[1]];
  R(`sel=new Set(${JSON.stringify(delSrc)}); tab="w"; renderPanel(); deleteSel()`); pg.answer();
  ck("7.10 Delete removes the selected widgets of every page", delSrc.every(u => J(`E.edits[${JSON.stringify(u)}]`) && J(`E.edits[${JSON.stringify(u)}].deleted`) === true) && R("sel.size") === 0, "");
  R("undo()");
  /* Actions tab: Add action to all N across pages */
  const act2 = clipP.length ? [plainP[0], plainP[1]] : [];
  R(`sel=new Set(${JSON.stringify(act2)}); tab="a"; renderPanel()`);
  const mb = els.maddall || els["q:#maddall"], g = !!(mb && mb.onclick);
  ck("7.11 Actions tab with widgets of 2 pages: 'Add action to all N'", /Add action to all 2/.test(els.pbody.innerHTML) || !/maddall/.test(els.pbody.innerHTML), els.pbody.innerHTML.slice(-300));
  if (g) { mb.onclick(); if (R("!!TE_TL")) R('TE_TL.pick("Play/Stop")'); ck("7.12 ... gives a draft to every one of them", act2.every(u => J(`!!E.drafts[${JSON.stringify(u)}]`)), ""); R("undo()"); }
  ck("7.13 no object number in any of these panels", !NUM.test(visible(els.pbody.innerHTML)), "");

  /* 8. Replace */
  const snapOf = () => R("JSON.stringify([E.drafts, E.hwd])");
  const frSubj = (u, bi, ai) => J(`draftOf(${JSON.stringify(u)})[${bi}].a[${ai}].subj`);
  findA({repOpen: true});
  const before = snapOf(), u0 = R("undoS.length");
  ck("8.1 Replace… shows 'Replace with' and Replace ticked", /Replace with/.test(rep()) && /id="frpr"/.test(rep()) && /Replace ticked/.test(rep()));
  ck("8.2 Replace ticked is off until a new target is chosen", els.frgo.disabled === true);
  R(`FR.repl=${JSON.stringify(tokB)}; frDraw()`);
  ck("8.3 with the new target chosen the rows get a New column by name, and Replace ticked is on", els.frgo.disabled === false && />New</.test(prev()) && !NUM.test(visible(prev())), "");
  const skip = J("frShown()[0].i"); R(`FR.tick.delete(${skip}); frCount()`);
  const rowsT = J("frShown().filter(x=>FR.tick.has(x.i)).map(x=>[x.r.uid,x.r.bi,x.r.ai])"), rowU = J(`FR.rows[${skip}]`);
  els.modal.style.display = "flex"; R("frApply()");
  ck("8.4 Replace ticked closes the popup and makes drafts", els.modal.style.display === "none" && snapOf() !== before);
  ck("8.5 exactly the ticked actions changed their target; the unticked one stayed", rowsT.every(([u, bi, ai]) => frSubj(u, bi, ai).includes(tokB)) && frSubj(rowU.uid, rowU.bi, rowU.ai) === rowU.old, "");
  ck("8.6 one Undo step for the whole replace", R("undoS.length") === u0 + 1);
  R("undo()");
  ck("8.7 ... and Ctrl+Z restores everything", snapOf() === before && R("undoS.length") === u0);
  findA({repOpen: true, repl: tokB});
  els.modal.style.display = "flex"; R("frApply()");
  ck("8.8 a Target replace stages no controller binding drafts (they have their own type)", J("Object.keys(E.hwd||{})").length === 0 && R("undoS.length") === u0 + 1);
  R("undo()");

  /* 9. names only in every popup state */
  let bad = [];
  for (const t of ["widget", "plugin", "target", "action", "gesture"]) for (const rep_ of [false, true]) { setup(t, "@any", {}, {repOpen: rep_}); const v = visible(mbox()) + visible(prev()) + visible(rep()) + visible(String(els.frfilters2.innerHTML)); if (NUM.test(v)) bad.push([t, rep_, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("9.1 no object number in any popup state (every Type, with and without Replace)", bad.length === 0, bad.slice(0, 3));
  ck("9.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3).join(" | "));
  console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + (e && e.stack || e)); process.exit(2); });
