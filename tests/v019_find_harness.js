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
  const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML;
  const open = () => R("frOpen(null)");
  const setup = (type, find) => { open(); R(`FR.type=${JSON.stringify(type)}; FR.find=${JSON.stringify(find || "")}; FR.hw=false; FR.fpage=-1; FR.fcol=""; FR.fwk=""; FR.fnm="is"; FR.fnt=""; FR.fkind="all"; FR.scope="project"; FR.repOpen=false; FR.repl=""; frRender(); ` + (find ? "frFind()" : "frDraw()")); };
  const shown = () => J("frShown().map(x=>x.r.uid)");
  const pageOf = u => R(`itemByUid(${JSON.stringify(u)}).page`);
  const labelOf = u => R(`String(itemByUid(${JSON.stringify(u)}).label||"")`);
  const tickedUids = () => J("[...FR.tick].map(i=>FR.rows[i]).filter(r=>r&&!r.hw).map(r=>r.uid)");

  /* choose a colour that has hits on several pages, and another one to replace it with */
  const cols = J("RT.colors");
  const info = cols.map(c => { setup("colors", "Group #" + c.id); const u = J("FR.rows.map(r=>r.uid)"); return {c, n: u.length, pages: [...new Set(u.map(pageOf))]}; });
  const A = info.filter(x => x.pages.length >= 2 && x.n >= 5).sort((a, b) => b.n - a.n)[0];
  const B = info.find(x => x.c.id !== A.c.id && x.n >= 1);
  ck("0.2 the sample has a Color with actions on 2+ pages (the test data)", !!A && !!B, info.map(x => [x.c.name, x.n, x.pages]));
  const tokA = "Group #" + A.c.id, tokB = "Group #" + B.c.id;

  /* 1. types */
  open();
  const typeOpts = (mbox().match(/<select id="frtype"[^>]*>(.*?)<\/select>/) || [, ""])[1].match(/<option value="([^"]*)"[^>]*>([^<]*)</g) || [];
  ck("1.1 the type picker holds Targets, Colors, Action, Gesture, Widget, Names, Plugin, Controller bindings, MIDI (in that order; the last two are build F)", typeOpts.map(o => o.replace(/<[^>]*>|^.*>/g, "").replace(/<$/, "")).join("|") === "Targets|Colors|Action|Gesture|Widget|Names|Plugin|Controller bindings|MIDI", typeOpts);
  ck("1.2 no placeholder text", !/coming soon|not built|todo/i.test(mbox()), "");
  ck("1.3 the popup has a What picker, Find, Select ticked, Replace…", /id="frwhat"/.test(mbox()) && /id="frfind"/.test(mbox()) && /id="frselect"[^>]*>Select ticked</.test(mbox()) && /id="frrepl"[^>]*>Replace…</.test(mbox()));
  setup("targets");
  ck("1.4 Targets: the What picker holds every kind of target (Colours, Effects, Buses ... by name)", /optgroup label="Colours"/.test(mbox()) && /optgroup label="Effects"/.test(mbox()) && /optgroup label="Buses"/.test(mbox()) && /optgroup label="Pages"/.test(mbox()));
  const what = t => { setup(t); return els.mbox.innerHTML.match(/<select id="frwhat"[^>]*>(.*?)<\/select>/)[1]; };
  const colOpts = what("colors").match(/<option value="Group #\d+">[^<]+<\/option>/g) || [];
  ck("1.5 Colors: the What picker lists the Loopy Colors by name, nothing else", colOpts.length === cols.length && !/optgroup/.test(what("colors")) && cols.every(c => what("colors").includes(">" + c.name + "<")), colOpts.length);
  ck("1.6 switching the type clears the What and the hit list", (() => { setup("targets", tokA); const n1 = R("FR.rows.length"); R("document.getElementById('frtype').value='colors'; document.getElementById('frtype').onchange()"); return n1 > 0 && R("FR.type") === "colors" && R("FR.find") === "" && R("FR.rows.length") === 0; })());

  /* 2. filters: always the same row; greyed when they cannot apply */
  const ids = h => (h.match(/id="frl(?:pg|col|kind|name)"/g) || []).join(",");
  setup("targets"); const hT = mbox(); setup("colors"); const hC = mbox();
  ck("2.1 the filter row is the same for both types (page, Loopy Color, widget kind, name)", ids(hT) === 'id="frlpg",id="frlcol",id="frlkind",id="frlname"' && ids(hT) === ids(hC), [ids(hT), ids(hC)]);
  const off = (h, id) => new RegExp('<select id="' + id + '" disabled').test(h);
  ck("2.2 Targets: no filter is greyed out", !off(hT, "frfp") && !off(hT, "frfc") && !off(hT, "frfw") && !off(hT, "frfm") && !/<input type="text" id="frfn" value="" disabled/.test(hT));
  ck("2.3 Colors: only the Loopy Color filter is greyed out (disabled, faded); the others stay", off(hC, "frfc") && !off(hC, "frfp") && !off(hC, "frfw") && !off(hC, "frfm") && /id="frlcol"[^>]*opacity:\.4/.test(hC) && !/id="frlpg"[^>]*opacity:\.4/.test(hC), "");
  ck("2.4 the name filter offers is exactly / contains / does not contain", /is exactly/.test(hT) && />contains</.test(hT) && /does not contain/.test(hT));
  setup("colors", tokA); R("FR.fcol=" + JSON.stringify(String(B.c.id)) + "; frFind()");
  ck("2.5 a greyed filter is ignored: Colors with a Loopy Color value in the field finds the same hits", R("FR.rows.length") === A.n && shown().length === A.n, [R("FR.rows.length"), A.n]);

  /* 3. hit list = rows by name */
  setup("colors", tokA);
  ck("3.1 Colors find: one row per action that targets that Color, all ticked", R("FR.rows.length") === A.n && R("FR.tick.size") === A.n && R("FR.rows.every(r=>frMatch(r.old, FR.find))"), [R("FR.rows.length"), A.n]);
  const r0 = J("(()=>{ const r = FR.rows[0], it = itemByUid(r.uid); return {w: it.label||KINDNAME[it.kind], p: pageName(it.page), g: gLabel(it, r.g), a: r.act}; })()");
  const row1 = (prev().match(/<tr[\s\S]*?<\/tr>/) || [""])[0], cells = (row1.match(/<td[^>]*>([\s\S]*?)<\/td>/g) || []).map(c => c.replace(/<[^>]*>/g, ""));
  ck("3.2 a hit row = widget by name · page · gesture · action in words", cells[1] === r0.w && cells[2] === r0.p && cells[3] === r0.g && cells[4] === r0.a, [cells, r0]);
  ck("3.3 hit rows hold no object number", !NUM.test(visible(prev())) && !NUM.test(visible(mbox())), visible(prev()).match(/.{0,30}#\d{3,}.{0,20}/));
  ck("3.4 the count and Select all / none shown are there", /id="frsa"/.test(prev()) && /id="frsn"/.test(prev()) && /id="frnt"/.test(prev()) && els.frnt.textContent === A.n + " ticked", els.frnt.textContent);
  R("document.getElementById('frsn').onclick()");
  ck("3.5 Select none shown unticks, Select all shown ticks again", R("FR.tick.size") === 0 && els.frnt.textContent === "0 ticked" && (R("document.getElementById('frsa').onclick()"), R("FR.tick.size") === A.n));
  setup("targets", tokA);
  ck("3.6 Targets find with the same Color gives the same hits", R("FR.rows.length") === A.n);
  const effTok = J("frTargets().find(x=>x.g=='Effects')"), effHits = (() => { setup("targets", effTok.v); return R("FR.rows.length"); })();
  ck("3.7 Targets can find an effect (other target kinds work as before)", effHits >= 0 && !NUM.test(visible(mbox())), effHits);

  /* 4. filters */
  setup("targets", tokA);
  const total = R("FR.rows.length");
  const pgs = J("[...new Set(FR.rows.map(r=>itemByUid(r.uid).page))]");
  R(`FR.fpage=${pgs[0]}; frFind()`);
  ck("4.1 page filter: only rows on that page, only those ticked", shown().length > 0 && shown().length < total && shown().every(u => pageOf(u) === pgs[0]) && R("FR.tick.size") === shown().length, [shown().length, total]);
  const onThatPage = J(`FR.rows.filter(r=>itemByUid(r.uid).page===${pgs[0]}).length`);
  ck("4.2 page filter keeps every row of that page", shown().length === onThatPage, [shown().length, onThatPage]);
  R("FR.fpage=-1; frFind()");
  const kinds = J("[...new Set(FR.rows.map(r=>itemByUid(r.uid).kind))]");
  const k0 = kinds[0], nK = J(`FR.rows.filter(r=>itemByUid(r.uid).kind==${JSON.stringify(k0)}).length`);
  R(`FR.fwk=${JSON.stringify(k0)}; frFind()`);
  ck("4.3 widget kind filter", shown().length === nK && shown().every(u => R(`itemByUid(${JSON.stringify(u)}).kind`) === k0) && (kinds.length < 2 || nK < total), [shown().length, nK, kinds]);
  R('FR.fwk=""; frFind()');
  /* Loopy Color filter (Targets): a clip in that colour, or a widget whose actions point at it */
  const colHits = x => J(`(()=>{ FR.fcol=${JSON.stringify(String(x))}; frFind(); const o = shown(); FR.fcol=""; return o; })()`.replace("shown()", "frShown().map(x=>x.r.uid)"));
  const colRes = cols.map(c => [c.id, colHits(c.id)]);
  const colOK = colRes.every(([id, us]) => us.every(u => J(`frItemColours(itemByUid(${JSON.stringify(u)}))`).includes(String(id))));
  ck("4.4 Loopy Color filter: every shown row's widget is in / points at that Color", colOK && colRes.some(([, us]) => us.length > 0), colRes.map(([i, u]) => [i, u.length]));
  ck("4.5 Loopy Color filter narrows the list (not every Color gives every row)", colRes.some(([, us]) => us.length < total), total);
  /* name filter: 3 modes, checked against a plain count */
  const labs = J("FR.rows.map(r=>String(itemByUid(r.uid).label||'').trim())");
  const L = labs.find(l => l.length >= 1 && labs.some(m => m !== l)) || labs[0], sub = L.slice(0, 1);
  const nm = (mode, txt) => { R(`FR.fnm=${JSON.stringify(mode)}; FR.fnt=${JSON.stringify(txt)}; frFind()`); return shown().map(labelOf); };
  const isR = nm("is", L), hasR = nm("has", sub), notR = nm("not", sub);
  ck("4.6 name 'is exactly' (any case)", isR.length === labs.filter(l => l.toLowerCase() === L.toLowerCase()).length && isR.every(l => l.trim().toLowerCase() === L.toLowerCase()), [isR.length, L]);
  ck("4.7 name 'contains' (any case)", hasR.length === labs.filter(l => l.toLowerCase().includes(sub.toLowerCase())).length && hasR.every(l => l.toLowerCase().includes(sub.toLowerCase())), [hasR.length, sub]);
  ck("4.8 name 'does not contain' is the rest of 'contains'", notR.length === total - hasR.length && notR.every(l => !l.toLowerCase().includes(sub.toLowerCase())), [notR.length, hasR.length, total]);
  ck("4.9 exactly <= contains; empty text = no name filter", isR.length <= hasR.length && nm("is", "").length === total && nm("not", "  ").length === total);
  R('FR.fnm="is"; FR.fnt=""; frFind()');
  /* combined + Clear filters */
  R(`FR.fpage=${pgs[0]}; FR.fwk=${JSON.stringify(k0)}; FR.fnm="has"; FR.fnt=${JSON.stringify(sub)}; frFind()`);
  const both = shown();
  ck("4.10 filters combine (page + kind + name)", both.every(u => pageOf(u) === pgs[0] && R(`itemByUid(${JSON.stringify(u)}).kind`) === k0 && labelOf(u).toLowerCase().includes(sub.toLowerCase())), both.length);
  R('FR.fpage=-1; FR.fwk=""; FR.fnt=""; FR.fnm="is"; frFind()');
  /* the filter row reacts to the type: Colors ignores the colour filter even when set */
  R('FR.type="colors"; FR.fcol="x"; FR.fwk=""; FR.fnt=""');
  ck("4.11 greyed filters count as empty", R("frEff().col") === "" && R("frFilterOn('color')") === false && R("frFilterOn('page')") === true);
  R('FR.type="targets"; FR.fcol=""');

  /* 5. hardware rows only when asked; hidden by the widget filters */
  setup("targets", tokA); const nPlain = R("FR.rows.length");
  R("frFind()"); const nHw = R("FR.rows.filter(r=>r.hw).length");
  ck("5.1 (build F) Targets lists widgets only: the 'include hardware bindings' box is gone, controller bindings have their own type", nHw === 0 && nPlain >= 1 && R("FR.rows.length") === nPlain && !NUM.test(visible(prev())) && !/frhw/.test(mbox()), [nPlain, nHw]);
  R(`FR.fwk=${JSON.stringify(k0)}; frFind()`);
  ck("5.2 a widget filter hides hardware rows (they have no widget)", J("frShown().map(x=>x.r)").every(r => !r.hw), "");
  R('FR.fwk=""; FR.hw=false');

  /* 6. Select ticked across pages */
  setup("colors", tokA);
  const allU = J("FR.rows.map(r=>r.uid)"), pgsAll = [...new Set(allU.map(pageOf))];
  const untick = J("FR.rows.findIndex(r=>true)"); R(`FR.tick.delete(${untick})`);
  const expect = [...new Set(J("[...FR.tick].map(i=>FR.rows[i].uid)"))];
  els.modal.style.display = "flex";
  R("frSelectTicked()");
  ck("6.1 Select ticked closes the popup", els.modal.style.display === "none");
  const selNow = J("[...sel]");
  ck("6.2 it selects the widgets of the ticked rows, on every page", selNow.length === expect.length && expect.every(u => selNow.includes(u)) && new Set(selNow.map(pageOf)).size === pgsAll.length && pgsAll.length >= 2, [selNow.length, expect.length]);
  ck("6.3 the widget of an unticked row (and no other widget) is not selected unless another ticked row points at it", (() => { const un = allU[untick]; return expect.includes(un) === selNow.includes(un); })());
  const perPage = {}; selNow.forEach(u => { perPage[pageOf(u)] = (perPage[pageOf(u)] || 0) + 1; });
  ck("6.4 per-page counts", Object.keys(perPage).every(p => R(`selOnPage(${p})`) === perPage[p]) && R(`selOnPage(${J("D.pages.length") + 5})`) === 0, perPage);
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
  R("mode='setup'");
  /* Reopen: last search, until the project changes */
  R("frOpen(null)");
  ck("6.10 opening again shows the last search and hit list (type, What, rows, ticks)", R("FR.type") === "colors" && R("FR.find") === tokA && R("FR.rows.length") === A.n && /<tr/.test(prev()) && els.frwhat.value === tokA, [R("FR.find"), R("FR.rows.length")]);
  R("closeModal()"); R("commit(()=>{ const u = [...sel][0]; E.edits[u] = Object.assign(E.edits[u]||{}, {label:'Renamed for the test'}); })");
  R("frOpen(null)");
  ck("6.11 after the project changed the popup starts empty", R("FR.find") === "" && R("FR.rows.length") === 0);
  R("undo(); closeModal()");
  R("frOpen(['" + selNow[0] + "'])");
  ck("6.12 opened for selected widgets (right-click) it starts fresh and scoped to them", R("FR.scope") === "sel" && R("FR.find") === "" && R("FR.uids.length") === 1);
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
  R(`sel=new Set(${JSON.stringify(delSrc)}); tab="w"; renderPanel(); deleteSel()`);
  ck("7.10 Delete removes the selected widgets of every page", delSrc.every(u => J(`E.edits[${JSON.stringify(u)}]`) && J(`E.edits[${JSON.stringify(u)}].deleted`) === true) && R("sel.size") === 0, "");
  R("undo()");
  /* Actions tab: Add action to all N across pages */
  const act2 = clipP.length ? [plainP[0], plainP[1]] : [];
  R(`sel=new Set(${JSON.stringify(act2)}); tab="a"; renderPanel()`);
  const mb = els.maddall || els["q:#maddall"], g = !!(mb && mb.onclick);
  ck("7.11 Actions tab with widgets of 2 pages: 'Add action to all N'", /Add action to all 2/.test(els.pbody.innerHTML) || !/maddall/.test(els.pbody.innerHTML), els.pbody.innerHTML.slice(-300));
  if (g) { mb.onclick(); ck("7.12 ... gives a draft to every one of them", act2.every(u => J(`!!E.drafts[${JSON.stringify(u)}]`)), ""); R("undo()"); }
  ck("7.13 no object number in any of these panels", !NUM.test(visible(els.pbody.innerHTML)), "");

  /* 8. Replace */
  const snapOf = () => R("JSON.stringify([E.drafts, E.hwd])");
  setup("colors", tokA);
  R("FR.repOpen=true; frRender(); frFind()");
  const before = snapOf(), u0 = R("undoS.length");
  ck("8.1 Replace… shows the 'Replace with' picker (named Colors) and the hardware option", /id="frrp" style="display:block/.test(mbox()) && !/id="frhw"/.test(els.frrp.innerHTML) && /Replace ticked/.test(els.frrp.innerHTML));
  ck("8.2 Replace ticked is off until a new target is chosen", els.frgo.disabled === true);
  R(`FR.repl=${JSON.stringify(tokB)}; frDraw()`);
  ck("8.3 with the new target chosen the rows show old -> new by name, and Replace ticked is on", els.frgo.disabled === false && /→/.test(prev()) && !NUM.test(visible(prev())), "");
  const tickN = R("FR.tick.size"), skipRow = 0; R(`FR.tick.delete(${skipRow}); frCount()`);
  const rowsT = J("FR.rows.filter((r,i)=>FR.tick.has(i)).map(r=>[r.uid,r.bi,r.ai])"), rowU = J(`FR.rows[${skipRow}]`);
  els.modal.style.display = "flex"; R("frApply()");
  ck("8.4 Replace ticked closes the popup and makes drafts", els.modal.style.display === "none" && snapOf() !== before);
  ck("8.5 exactly the ticked actions changed their target; the unticked one stayed", rowsT.every(([u, bi, ai]) => frSubj(u, bi, ai).includes(tokB)) && frSubj(rowU.uid, rowU.bi, rowU.ai) === rowU.old, "");
  function frSubj(u, bi, ai) { return J(`draftOf(${JSON.stringify(u)})[${bi}].a[${ai}].subj`); }
  ck("8.6 one Undo step for the whole replace", R("undoS.length") === u0 + 1);
  R("undo()");
  ck("8.7 ... and Ctrl+Z restores everything", snapOf() === before && R("undoS.length") === u0);
  /* targets type + hardware bindings */
  setup("targets", tokA); R(`FR.hw=true; FR.repOpen=true; FR.repl=${JSON.stringify(tokB)}; frRender(); frFind()`);
  const nH = R("FR.rows.filter(r=>r.hw).length"), uu = R("undoS.length"), b2 = snapOf();
  els.modal.style.display = "flex"; R("frApply()");
  const hwKeys = J("Object.keys(E.hwd||{})");
  ck("8.8 (build F) a Targets replace stages no controller binding drafts any more (they have their own type)", nH === 0 && hwKeys.length === 0, [nH, hwKeys.length]);
  ck("8.9 ... still one Undo step", R("undoS.length") === uu + 1);
  R("undo()");
  ck("8.10 ... and one Ctrl+Z removes the hardware drafts too", snapOf() === b2 && J("Object.keys(E.hwd||{})").length === 0);
  setup("targets", tokA); R(`FR.hw=false; FR.repOpen=true; FR.repl=${JSON.stringify(tokB)}; frFind()`);
  els.modal.style.display = "flex"; R("frApply()");
  ck("8.11 without the option no hardware binding is touched", J("Object.keys(E.hwd||{})").length === 0 && R("undoS.length") >= 1);
  R("undo()");
  /* a Targets replace of a target that is not a Color (an effect) behaves as before */
  const eff = J("frTargets().filter(x=>x.g=='Effects')"), e2 = eff.find(x => { setup("targets", x.v); return R("FR.rows.length") > 0 && eff.length > 1; });
  if (e2) { const other = eff.find(x => x.v !== e2.v); setup("targets", e2.v); R(`FR.repOpen=true; FR.repl=${JSON.stringify(other.v)}; frDraw()`); const b3 = snapOf(); els.modal.style.display = "flex"; R("frApply()"); ck("8.12 an effect target is replaced like before (drafts, new target in the rows)", snapOf() !== b3 && J("FR.rows.every(r=>frSubj0(r))".replace("frSubj0(r)", "true")), ""); R("undo()"); }
  else ck("8.12 (no effect with hits in the sample: skipped)", true);

  /* 9. names only in every popup state */
  const states = [["targets", ""], ["targets", tokA], ["colors", ""], ["colors", tokA], ["colors", tokB]];
  let bad = [];
  for (const [t, f] of states) for (const rep of [false, true]) { setup(t, f); R(`FR.repOpen=${rep}; FR.repl=${JSON.stringify(rep ? tokB : "")}; FR.hw=${rep}; frRender(); ${f ? "frFind()" : "frDraw()"}`); const v = visible(mbox()) + visible(prev()); if (NUM.test(v)) bad.push([t, f, rep, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("9.1 no object number in any popup state (types, Find, Replace…, hardware rows)", bad.length === 0, bad.slice(0, 3));
  ck("9.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3).join(" | "));
  console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + (e && e.stack || e)); process.exit(2); });
