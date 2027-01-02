"use strict";
/* Page side of test_v021_5.py: "＋ gesture…" with several widgets selected.
   usage: node v021_5_harness.js <rendered page.html> <tests dir> <out dir> [readback]
   Writes <out>/add.json = {payload, want} for the writer side. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir, mode] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra === "string" ? extra : q(extra)).slice(0, 900)); }
const bindings = u => J(`draftOf(${q(u)}).map(b => ({g: b.g, a: b.a.map(a => [a.act, a.subj || ""])}))`);

if (mode === "readback"){   // the saved file, opened again
  const want = JSON.parse(fs.readFileSync(path.join(outDir, "readback.in"), "utf8"));
  const bad = want.filter(w => q(bindings(w.u)) !== q(w.b));
  ck("saved file: every widget holds the gestures it had after adding, the new one included", want.length > 5 && !bad.length, bad.map(w => [w.u, w.b, bindings(w.u)]));
  process.exit(0);
}

R("mode='setup'");
const widgets = J(`(() => { const o = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => o.push({u: it.uid, k: it.kind, cells: cellNames(it).length}))); return o; })()`);
const used = new Set();
const take = (kind, n, test) => { const l = widgets.filter(w => w.k === kind && !used.has(w.u) && (!test || test(w))).slice(0, n); l.forEach(w => used.add(w.u)); return l.map(w => w.u); };
const html = () => String(g.els.pbody._h);
const open = uids => R(`sel = new Set(${q(uids)}); tab = 'a'; mSelG = null; cur = itemByUid(${q(uids[0])}).page; renderPanel()`);
const empty = uids => R(`${q(uids)}.forEach(u => { E.drafts[u] = []; })`);
const list = () => { const h = html(), i = h.indexOf('<select id="maddg">'); if (i < 0) return null;
  const seg = h.slice(i, h.indexOf("</select>", i)), o = {};
  let group = ""; for (const m of seg.matchAll(/<optgroup label="([^"]*)">|<option value="([^"]+)">([^<]*)<\/option>/g)){ if (m[1] !== undefined) group = m[1]; else o[m[2]] = {group, text: m[3]}; }
  return o; };
const pick = v => { const s = g.els["q:#maddg"]; s.value = v; s.onchange(); if (R("!!TE_TL")) R('TE_TL.pick("Play/Stop")'); };   // SW-11: then the action type
const added = (u, gs) => J(`(() => { const b = draftOf(${q(u)}).find(b => b.g === ${q(gs)}); return !!b && b.a.length === 1 && b.a[0].act === makeActionR(RA.find(x => x.name === "Play/Stop")).act; })()`);
const single = u => J(`(() => { const it = itemByUid(${q(u)}); return gestureList(it, []).flatMap(x => x.opts.map(o => [o.g, x.label])); })()`);
const final = new Set();
const keep = uids => uids.forEach(u => final.add(u));

/* one type */
{
  const u = take("button", 3); empty(u); R(`E.drafts[${q(u[0])}] = [{b: null, g: "Press", a: [defaultAction("button", "Press")]}]`);
  open(u);
  const L = list(), S = single(u[0]);
  ck("same type: the list is there, next to the gesture picker", !!L && /class="mgrow"><select id="mgest">[\s\S]*?<\/select><select id="maddg"><option value="">＋ gesture…</.test(html()));
  ck("same type: the choices and groups of one widget of that type", q(Object.keys(L).map(k => [k, L[k].group]).sort()) === q(S.slice().sort()), [Object.keys(L).length, S.length]);
  ck("same type: no counts from the file and no 'valid on'", !Object.values(L).some(o => /in your file|valid on/.test(o.text)), Object.values(L).map(o => o.text).filter(t => /file|valid/.test(t)).slice(0, 5));
  const n = R("undoS.length"), before = u.map(bindings);
  pick("Release");
  ck("same type: every widget gets the gesture with the chosen action type", u.every(x => added(x, "Release")));
  ck("same type: what was there stays", q(bindings(u[0])[0]) === q(before[0][0]));
  ck("same type: the gesture is the selected one and its shared card shows", R("mSelG") === "Release" && /<option value="Release" selected>[^<]*on 3 of 3/.test(html()) && /class="acard mcard"/.test(html()));
  ck("same type: exactly one undo step", R("undoS.length") === n + 1);
  ck("same type: the toast counts them", /Release added to 3 widget\(s\)/.test(g.toast()) && !/left alone/.test(g.toast()), g.toast());
  ck("same type: a gesture all of them have is not offered again", !("Release" in list()) && "Press" in list());
  R("undo()");
  ck("same type: one Ctrl+Z takes it off all of them", q(u.map(bindings)) === q(before), u.map(bindings));
  R("redo()"); keep(u);
}
/* some already have it */
{
  const u = take("button", 3); empty(u);
  R(`E.drafts[${q(u[1])}] = [{b: null, g: "Press", a: [makeActionR(RA.find(r => r.name != defaultAction("button", "Press").act)), defaultAction("button", "Press")]}]`);
  open(u); const theirs = bindings(u[1]);
  pick("Press");
  ck("some have it: the others get it", added(u[0], "Press") && added(u[2], "Press"));
  ck("some have it: theirs is left completely alone", q(bindings(u[1])) === q(theirs), bindings(u[1]));
  ck("some have it: the toast says how many and why", /Press added to 2 widget\(s\)/.test(g.toast()) && /1 widget\(s\) already had Press and were left alone/.test(g.toast()), g.toast());
  keep(u);
}
/* none has any actions; mixed types */
{
  const u = take("button", 1).concat(take("slider", 1)); empty(u);
  open(u);
  const L = list();
  ck("no actions at all: the list is offered, without a gesture picker", !!L && !html().includes('id="mgest"') && /None of these widgets has actions yet/.test(html()));
  const all = new Set(single(u[0]).concat(single(u[1])).map(x => x[0]));
  ck("mixed types: every gesture that fits at least one", q(Object.keys(L).sort()) === q([...all].sort()));
  const one = Object.keys(L).filter(k => !u.every(x => single(x).some(s => s[0] === k)));
  ck("mixed types: ' · valid on N of M' exactly on those that fit only some", Object.keys(L).every(k => / · valid on 1 of 2$/.test(L[k].text) === one.includes(k)), one);
  const n = R("undoS.length");
  pick("Press");
  const can = u.filter(x => single(x).some(s => s[0] === "Press"));
  ck("no actions at all: Press is on every widget that can have it, in one undo step", can.length > 0 && can.every(x => added(x, "Press")) && R("undoS.length") === n + 1, can);
  ck("no actions at all: the gesture is selected afterwards", R("mSelG") === "Press" && html().includes('class="acard mcard"'));
  keep(u);
}
/* cell gestures */
{
  const big = take("buttongrid", 1, w => w.cells >= 3), small = big.length ? take("buttongrid", 1, w => w.cells < J(`cellNames(itemByUid(${q(big[0])})).length`)) : [], b = take("button", 1);
  if (!big.length || !small.length) console.log("SKIP no two button grids with different cell counts");
  else {
    const u = small.concat(big, b); empty(u); open(u);
    const L = list(), keys = Object.keys(L), cells = keys.filter(k => /^Press#/.test(k));
    ck("cells: all cells of the bigger grid, in order, side by side", q(cells) === q(cells.map((_, i) => "Press#" + i)) && keys.indexOf(cells[cells.length - 1]) - keys.indexOf(cells[0]) === cells.length - 1, keys.slice(0, 12));
    ck("cells: a cell both grids have says 2 of 3, a cell only the bigger one has 1 of 3", / · valid on 2 of 3$/.test(L["Press#0"].text) && / · valid on 1 of 3$/.test(L["Press#2"].text), [L["Press#0"], L["Press#2"]]);
    pick("Press#2");
    ck("cells: only the grid with that cell gets it", added(big[0], "Press#2") && !bindings(small[0]).length && !bindings(b[0]).length);
    ck("cells: the toast names the cell and why the others were left alone", /cell 3[^<]*added to 1 widget\(s\)/.test(g.toast()) && /2 widget\(s\) can't have/.test(g.toast()), g.toast());
    ck("cells: the gesture picker names it as a cell", /<option value="Press#2" selected>Press · cell 3[^<]*on 1 of 3/.test(html()));
    keep(u);
  }
}
if (outDir){
  const want = [...final].map(u => ({u, b: bindings(u)}));
  R("teApplyAll({quiet:true})");
  const r = J(`(() => { const P = teBuildPayload(); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
  ck("the safety net names nothing that would be left out", !r.missed.length, r.missed);
  fs.writeFileSync(path.join(outDir, "add.json"), q({payload: r.P, want}));
}
ck("no runtime errors", g.errs.length === 0, g.errs);
