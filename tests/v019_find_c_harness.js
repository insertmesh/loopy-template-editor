"use strict";
/* v0.19 Find & replace, build C: side panel with several widgets across pages (called by test_v019_find_c.py; node, the REAL generated page in a stubbed DOM).
   usage: node v019_find_c_harness.js <rendered page.html> <tests dir> [out dir]
   1 change the kind of a shared action for all  2 move one gesture's actions to another gesture  3 one value for all on the Widget tab
   mixed (N), drafts, one Undo step per action, names only. With an out dir it also writes payload_c.json (applied) for the writer test. */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, outDir, mode0] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 400)))); if (!cond) fails++; };
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const visible = h => { const t = []; String(h).replace(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g, (m, a) => { t.push(a); return m; }); t.push(String(h).replace(/<[^>]*>/g, " ")); return t.join(" \n "); };
const q = s => JSON.stringify(s);
const body = () => els.pbody.innerHTML;
const state = () => R("JSON.stringify([E.drafts, E.edits, E.actions, E.anote||null])");
const pick = (tabName, uids) => { R(`sel = new Set(${q(uids)}); tab=${q(tabName)}; mSelG=null; cur=itemByUid(${q(uids[0])}).page; renderPanel()`); return body(); };
/* items by kind, gesture and action name, as [uid, page] */
const find = (kind, g, act) => J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind==${q(kind)} && draftOf(it.uid).some(b=>b.g==${q(g)} && b.a.some(a=>aName(a)==${q(act)}))) o.push([it.uid,i]); })); return o; })()`);
const twoPages = (L, perPage) => { const by = {}; L.forEach(([u, p]) => { (by[p] = by[p] || []).push(u); }); const ps = Object.keys(by); return ps.length < 2 ? null : ps.slice(0, 2).flatMap(p => by[p].slice(0, perPage)); };
const group = (g, act) => `spGroups([...sel].map(itemByUid), ${q(g)}).find(x=>aName(x.hits[0].a)==${q(act)})`;

if (mode0 === "readback") {   // the page of the file the writer wrote: the same widgets show the changes
  try {
    const X = JSON.parse(fs.readFileSync(path.join(outDir, "expect_c.json"), "utf8"));
    R("mode='setup'");
    const TGT = X.target;
    ck("R1 Toggle Color Mute is now Color Solo on every widget of both pages (read back from the file)", X.cm.every(u => J(`draftOf(${q(u)}).find(b=>b.g=='Toggle').a.map(a=>aName(a))`).includes("Color Solo") && !J(`draftOf(${q(u)}).find(b=>b.g=='Toggle').a.map(a=>aName(a))`).includes("Color Mute")), X.cm);
    ck("R2 the moved actions are on the target gesture, Press is gone (read back)", X.pre.every(p => !J(`draftOf(${q(p.u)}).some(b=>b.g=='Press')`) && J(`(draftOf(${q(p.u)}).find(b=>b.g==${q(TGT)})||{a:[]}).a.length`) === p.n), X.pre);
    ck("R3 the new labels are in the file (read back)", X.three.every(u => R(`itemByUid(${q(u)}).label`) === "Same name"), X.three);
    ck("R4 nothing else on those widgets changed: positions are as before", X.three.every(u => J(`JSON.stringify(itemByUid(${q(u)}).frame)`) === X.frames[u]));
    ck("R5 no runtime errors", pg.errs.length === 0, pg.errs);
  } catch (e) { console.log("harness crashed: " + (e && e.stack || e)); process.exit(1); }
  process.exit(fails ? 1 : 0);
}
try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");

  /* ===== 1. change the kind of a shared action ===== */
  const cm = twoPages(find("button", "Toggle", "Color Mute"), 2);
  ck("1.0 the sample has Toggle Color Mute buttons on two pages", !!cm && cm.length >= 3, cm);
  let h = pick("a", cm);
  const pages1 = J(`[...sel].map(u=>itemByUid(u).page).filter((v,i,a)=>a.indexOf(v)==i).length`);
  ck("1.1 the panel says how many widgets on how many pages", /widgets on 2 pages/.test(h), h.slice(0, 120));
  ck("1.2 every shared action card offers 'Change kind for all' with the editor's own action list", /data-mk/.test(h) && /data-mk[\s\S]*<option value="Color Solo"/.test(h), h.slice(h.indexOf("data-mk"), h.indexOf("data-mk") + 300));
  const listed = (h.match(/<select data-mk[\s\S]*?<\/select>/) || [""])[0].match(/<option value="([^"]+)"/g) || [];
  const every = J("RA.map(x=>x.name)");
  ck("1.3 the kind list is exactly the single-widget 'add action' list (minus the current kind), nothing invented", listed.length === every.length - 1 && listed.every(s => every.includes(s.slice(15, -1))), [listed.length, every.length]);
  const before = state(), u0 = R("undoS.length");
  const nCM = J(`${group("Toggle", "Color Mute")}.hits.length`);
  const prevAct = J(`${group("Toggle", "Color Mute")}.hits.map(h=>({u:h.uid, t:h.a.t, s:h.a.subj, p:h.a.p}))`);
  R(`spChangeKind(${group("Toggle", "Color Mute")}, "Color Solo")`);
  ck("1.4 one Undo step for the whole change", R("undoS.length") === u0 + 1);
  const now = J(`sel.size && [...sel].map(u=>({u, g:(draftOf(u).find(b=>b.g=='Toggle')||{a:[]}).a.map(a=>aName(a))}))`);
  const changed = prevAct.map(x => now.find(n => n.u === x.u).g);
  ck("1.5 every widget that had Color Mute now has Color Solo in the same gesture (all pages)", changed.length === nCM && changed.every(g => g.includes("Color Solo") && !g.includes("Color Mute")), changed);
  ck("1.6 the change is a draft, not applied", prevAct.every(x => R(`!!E.drafts[${q(x.u)}] && !E.actions[${q(x.u)}]`)));
  ck("1.7 timing and target are kept", prevAct.every(x => J(`(draftOf(${q(x.u)}).find(b=>b.g=='Toggle').a.find(a=>aName(a)=='Color Solo'))`).t === x.t && J(`draftOf(${q(x.u)}).find(b=>b.g=='Toggle').a.find(a=>aName(a)=='Color Solo').subj`) === x.s));
  ck("1.8 the saved action name is the file name of the new kind", J(`draftOf(${q(cm[0])}).find(b=>b.g=='Toggle').a.find(a=>aName(a)=='Color Solo').act`) === J(`fileId(RA.find(x=>x.name=='Color Solo'))`));
  ck("1.9 a note names what changed, by action name", /"Color Mute" → "Color Solo"/.test(J(`E.anote[${q(cm[0])}]`).join(" ")) && !NUM.test(R(`JSON.stringify(E.anote)`)), J("E.anote"));
  ck("1.10 the toast says what was kept / dropped", /Timing kept/.test(pg.toast()) && !NUM.test(pg.toast()), pg.toast());
  R("undo()");
  ck("1.11 one Ctrl+Z restores everything", state() === before);
  /* kept vs dropped options and a target the new kind can't use */
  const au = twoPages(find("button", "Toggle", "Mute/Unmute Audio Source"), 2) || find("button", "Toggle", "Mute/Unmute Audio Source").map(x => x[0]);
  pick("a", au);
  const optsBefore = J(`${group("Toggle", "Mute/Unmute Audio Source")}.hits.map(h=>({u:h.uid, s:h.a.subj, keys:Object.keys(h.a.p||{})}))`);
  R(`spChangeKind(${group("Toggle", "Mute/Unmute Audio Source")}, "Mute/Unmute Bus")`);
  const aft = J(`${q(au)}.map(u=>draftOf(u).find(b=>b.g=='Toggle').a.find(a=>aName(a)=='Mute/Unmute Bus'))`);
  ck("1.12 a target the new kind can't use is reset to its default (not left invalid)", aft.every(a => a && a.subj && a.subj !== optsBefore[0].s) && /default/.test(pg.toast()), [aft[0] && aft[0].subj, optsBefore[0].s]);
  ck("1.13 an option the new kind does not have is dropped and named in the note", /Mute At Input/.test(J("E.anote[" + q(au[0]) + "]").join(" ")) && aft.every(a => !("Mute At Input" in (a.p || {}))), J("E.anote"));
  ck("1.14 an option both kinds have (Ramp) keeps its value", aft.every((a, i) => !optsBefore[i].keys.includes("Ramp Duration") || "Ramp Duration" in a.p));
  R("undo()");
  /* Applied: the Changes list names it */
  pick("a", cm);
  R(`spChangeKind(${group("Toggle", "Color Mute")}, "Color Solo")`);
  R("teApplyAll({quiet:true})");
  const chg = J("changes().map(c=>({t:c.t, s:c.s}))").filter(c => /Actions/.test(c.t));
  ck("1.15 after Apply, the Changes list names the old and new kind and what was dropped", chg.length >= nCM && chg.some(c => /Color Mute/.test(c.s) && /Color Solo/.test(c.s) && /dropped|kept/.test(c.s)) && chg.every(c => !NUM.test(c.t + c.s)), chg.slice(0, 2));
  if (outDir) fs.writeFileSync(path.join(outDir, "kind_cm.json"), JSON.stringify({uids: cm}));
  const payKind = J("teBuildPayload().actions");
  ck("1.16 the payload carries the new action for every widget on both pages", cm.every(u => Object.keys(payKind).some(k => JSON.stringify(payKind[k]).includes(J(`fileId(RA.find(x=>x.name=='Color Solo'))`)))) && Object.keys(payKind).length >= cm.length, Object.keys(payKind).length);
  R("undo()");  // the apply
  R("undo()");  // the change

  /* ===== 2. move the actions of one gesture to another ===== */
  const TG = J(`(()=>{ const c={}; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button'){ const L=draftOf(it.uid); if (L.some(b=>b.g=='Press')) L.forEach(b=>{ if (b.g!='Press' && spGOk(it,b.g)) c[b.g]=(c[b.g]||0)+1; }); } })); return Object.entries(c).sort((x,y)=>y[1]-x[1]).map(x=>x[0]); })()`)[0];
  const both = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button'){ const L=draftOf(it.uid); if (L.some(b=>b.g=='Press') && L.some(b=>b.g==${q(TG)})) o.push([it.uid,i]); } })); return o; })()`);
  const onlyP = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button'){ const L=draftOf(it.uid); if (L.some(b=>b.g=='Press') && !L.some(b=>b.g==${q(TG)})) o.push([it.uid,i]); } })); return o; })()`);
  ck("2.0 the sample has buttons with Press only and with Press + the target gesture, on several pages", both.length >= 1 && onlyP.length >= 2, [both.length, onlyP.length]);
  const mv = (both.slice(0, 1).concat(onlyP.filter(x => x[1] !== both[0][1]).slice(0, 2)).concat(onlyP.slice(0, 2))).map(x => x[0]).filter((v, i, a) => a.indexOf(v) === i);
  h = pick("a", mv);
  R(`mSelG='Press'; renderPanel()`); h = body();
  ck("2.1 the panel offers 'Move these actions to…' with gestures the widgets can have", /id="mmove"/.test(h) && h.includes('<option value="' + TG + '"') && !/<option value="Press"/.test((h.match(/<select id="mmove"[\s\S]*?<\/select>/) || [""])[0]), (h.match(/<select id="mmove"[\s\S]*?<\/select>/) || [""])[0].slice(0, 300));
  const pre = J(`${q(mv)}.map(u=>({u, press:(draftOf(u).find(b=>b.g=='Press')||{a:[]}).a.map(a=>a.act), lp:(draftOf(u).find(b=>b.g==${q(TG)})||{a:[]}).a.map(a=>a.act)}))`);
  const sb = state(), su = R("undoS.length");
  R(`spMoveGesture([...sel].map(itemByUid), ${q(TG)})`);
  ck("2.2 one Undo step for the whole move", R("undoS.length") === su + 1);
  const post = J(`${q(mv)}.map(u=>({u, press:(draftOf(u).find(b=>b.g=='Press')||{a:[]}).a.map(a=>a.act), lp:(draftOf(u).find(b=>b.g==${q(TG)})||{a:[]}).a.map(a=>a.act)}))`);
  ck("2.3 Press is empty on every selected widget (all pages), the actions are on the target gesture", post.every(p => p.press.length === 0) && post.every((p, i) => p.lp.length === pre[i].lp.length + pre[i].press.length), post);
  ck("2.4 where the target gesture already had actions, the moved ones come after them", post.every((p, i) => JSON.stringify(p.lp) === JSON.stringify(pre[i].lp.concat(pre[i].press))) && pre.some(p => p.lp.length && p.press.length));
  ck("2.5 it is a draft; the Press gesture is gone from the widget", mv.every(u => R(`!!E.drafts[${q(u)}] && !draftOf(${q(u)}).some(b=>b.g=='Press')`)));
  ck("2.6 the panel now shows the target gesture", R("mSelG") === TG);
  ck("2.7 toast names gestures and counts, no numbers", pg.toast().includes("Press → " + R(`gWord(${q(TG)})`)) && !NUM.test(pg.toast()), pg.toast());
  R("undo()");
  ck("2.8 one Ctrl+Z restores everything", state() === sb);
  /* a widget kind that can't have the gesture is left alone and counted (slider has no Long Press) */
  const dt = (k, g) => J(`(()=>{ let r=null; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if(!r && it.kind==${q(k)} && draftOf(it.uid).some(b=>b.g==${q(g)})) r=it.uid; })); return r; })()`);
  const bt = dt("button", "Double-Tap"), sl = dt("slider", "Double-Tap");
  ck("2.9 the sample has a button and a slider with Double-Tap actions", !!bt && !!sl);
  pick("a", [bt, sl]); R(`mSelG='Double-Tap'; renderPanel()`); h = body();
  const mvSel = (h.match(/<select id="mmove"[\s\S]*?<\/select>/) || [""])[0];
  ck("2.10 a gesture only some of the kinds have says so (Long Press: valid on 1 of 2)", /<option value="Long Press">Long Press · valid on 1 of 2/.test(mvSel), mvSel.slice(0, 400));
  const sb2 = state(), slDraft = J(`draftOf(${q(sl)})`);
  R(`spMoveGesture([...sel].map(itemByUid), 'Long Press')`);
  ck("2.11 the button moved, the slider is untouched and the toast says how many were left alone", J(`draftOf(${q(bt)}).some(b=>b.g=='Long Press') && !draftOf(${q(bt)}).some(b=>b.g=='Double-Tap')`) && JSON.stringify(J(`draftOf(${q(sl)})`)) === JSON.stringify(slDraft) && /1 widget\(s\) can't have Long Press/.test(pg.toast()), pg.toast());
  R("undo()"); ck("2.12 Ctrl+Z", state() === sb2);
  /* cell gestures are not moved */
  const gridUid = J(`(()=>{ let r=null; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if(!r && it.kind=='buttongrid' && draftOf(it.uid).some(b=>/#/.test(b.g))) r=it.uid; })); return r; })()`);
  if (gridUid) { pick("a", [gridUid, mv[0]]); R(`mSelG='Press#0'; renderPanel()`); ck("2.13 a button-grid cell gesture (Press#0) offers no move", !/id="mmove"/.test(body())); }

  /* ===== 3. Widget tab: one value for all ===== */
  const three = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>{ const L=itemsOf(i).filter(it=>it.kind=='button' && it.label); if (o.length<4 && L.length>=2 && (o.length==0||true)) o.push(...L.slice(0,2).map(it=>it.uid)); }); return o.slice(0,4); })()`);
  const pages3 = new Set(J(`${q(three)}.map(u=>itemByUid(u).page)`)).size;
  ck("3.0 the selection spans two pages or more", pages3 >= 2, pages3);
  h = pick("w", three);
  const labels = new Set(J(`${q(three)}.map(u=>itemByUid(u).label)`)).size;
  ck("3.1 Widget tab: head says N widgets on M pages", /widgets on \d+ pages/.test(h));
  ck("3.2 Label shows mixed (N) when the labels differ", labels > 1 ? new RegExp("Label[\\s\\S]{0,80}mixed \\(" + labels + "\\)").test(h) : true, h.slice(h.indexOf("Label") - 20, h.indexOf("Label") + 200));
  ck("3.3 X, Y, W, H are there with mixed (N) where they differ", /data-wf="x"/.test(h) && /data-wf="y"/.test(h) && /data-wf="w"/.test(h) && /data-wf="h"/.test(h) && /mixed \(\d+\)/.test((h.match(/<div class="xywh">[\s\S]*?<\/div><\/div>\s*<div class="k">/) || [h.slice(h.indexOf("xywh"), h.indexOf("xywh") + 900)])[0]));
  ck("3.4 the colour line shows mixed (N) when colours differ", J(`new Set(${q(three)}.map(u=>colorFor(itemByUid(u)).toLowerCase())).size`) > 1 ? /Widget color[\s\S]{0,200}mixed \(\d+\)/.test(h) : true);
  ck("3.5 no object numbers anywhere in the Widget panel", !NUM.test(visible(h)), visible(h).match(/.{0,30}#\d{3,}.{0,20}/));
  let sb3 = state(), su3 = R("undoS.length");
  R(`wSetField([...sel].map(itemByUid), 'label', 'Same name')`);
  ck("3.6 Label: every selected widget has it, on all pages, one Undo step", three.every(u => R(`itemByUid(${q(u)}).label`) === "Same name") && R("undoS.length") === su3 + 1);
  ck("3.7 the rename is listed as not applied yet, by widget name (no numbers)", J("tePendingDiff().items.map(i=>i.e.t+' '+strip(i.e.s))").filter(t => /Same name/.test(t)).length >= three.length && !NUM.test(R("JSON.stringify(tePendingDiff().items.map(i=>i.e.t+i.e.s))")));
  R("undo()"); ck("3.8 one Ctrl+Z restores", state() === sb3);
  pick("w", three); sb3 = state(); su3 = R("undoS.length");
  R(`wSetField([...sel].map(itemByUid), 'w', '2.5')`);
  ck("3.9 W set on all, X Y H untouched, one Undo step", three.every(u => R(`itemByUid(${q(u)}).frame[2]`) === 2.5) && R("undoS.length") === su3 + 1 && J(`${q(three)}.every(u=>itemByUid(u).frame[0]===BYUID[u].frame[0] && itemByUid(u).frame[3]===BYUID[u].frame[3])`));
  R("undo()");
  R(`wSetField([...sel].map(itemByUid), 'w', 'abc')`);
  ck("3.10 a non-number changes nothing and adds no Undo step", state() === sb3 && R("undoS.length") === su3);
  ck("3.11 W/H never go below 0.25, X/Y never below 0", (R(`wSetField([...sel].map(itemByUid),'h','0')`), three.every(u => R(`itemByUid(${q(u)}).frame[3]`) === 0.25)) && (R("undo()"), R(`wSetField([...sel].map(itemByUid),'x','-3')`), three.every(u => R(`itemByUid(${q(u)}).frame[0]`) === 0)));
  R("undo()");
  /* a field only some kinds have: rotary encoder has no label in the file */
  pick("w", three); R(`E.edits[${q(three[0])}] = Object.assign({}, E.edits[${q(three[0])}], {kind:'rotaryencoder', label:''})`); R("renderPanel()"); h = body();
  ck("3.12 a field only some kinds have says how many it applies to (Label: 3 of 4)", new RegExp("applies to " + (three.length - 1) + " of " + three.length).test(h), h.slice(h.indexOf("Label") - 10, h.indexOf("Label") + 160));
  R(`wSetField([...sel].map(itemByUid), 'label', 'Zed')`);
  ck("3.13 it is applied to those and not to the rotary encoder", three.slice(1).every(u => R(`itemByUid(${q(u)}).label`) === "Zed") && R(`itemByUid(${q(three[0])}).label`) === "");
  R("undo()"); R(`delete E.edits[${q(three[0])}]`);
  /* clips (kind track): Label = Clip name, colour is a colour group */
  const trk = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='track') o.push(it.uid); })); return o.slice(0,3); })()`);
  if (trk.length >= 2) { h = pick("w", trk); ck("3.14 clips: the field is 'Clip name' and the colour group is offered as before", /Clip name/.test(h) && /Color group/.test(h)); }

  /* ===== 4. the whole thing through the draft flow ===== */
  pick("a", cm); R(`spChangeKind(${group("Toggle", "Color Mute")}, "Color Solo")`);
  pick("a", mv); R(`mSelG='Press'; spMoveGesture([...sel].map(itemByUid), ${q(TG)})`);
  pick("w", three); R(`wSetField([...sel].map(itemByUid), 'label', 'Same name')`);
  const nD = R("Object.keys(E.drafts).length");
  ck("4.1 kind change + gesture move are drafts for their widgets, the label is an edit", nD >= cm.length, nD);
  R("teApplyAll({quiet:true})");
  const C = J("changes().map(c=>c.t+' :: '+c.s)");
  ck("4.2 the Changes list has the kind change, the gesture move and the new names, by name", C.some(c => /Color Solo/.test(c)) && C.some(c => c.includes(R(`gWord(${q(TG)})`))) && C.some(c => /Same name/.test(c)) && !C.some(c => NUM.test(c)), C.slice(0, 4));
  ck("4.3 the notes survive Apply (Changes list shows them)", C.some(c => /Color Mute.*Color Solo/.test(c)), C.slice(0, 3));
  const payload = J("teBuildPayload()");
  if (outDir) fs.writeFileSync(path.join(outDir, "payload_c.json"), JSON.stringify(payload));
  if (outDir) fs.writeFileSync(path.join(outDir, "expect_c.json"), JSON.stringify({cm, mv, three, soloAct: J("fileId(RA.find(x=>x.name=='Color Solo'))"), target: TG, frames: Object.fromEntries(three.map(u => [u, J(`JSON.stringify(itemByUid(${q(u)}).frame)`)])), pre: pre.map(p => ({u: p.u, n: p.press.length + p.lp.length}))}));
  ck("4.4 the payload has actions for every changed widget and the label edits", Object.keys(payload.actions).length >= cm.length && three.every(u => Object.keys(payload.edits).some(k => k === u || k === String(u))) || Object.keys(payload.edits).length >= three.length, [Object.keys(payload.actions).length, Object.keys(payload.edits).length]);
  ck("4.5 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log("INFO checks " + nChecks);
process.exit(fails ? 1 : 0);
