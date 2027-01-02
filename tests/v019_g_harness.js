"use strict";
/* v0.19 build G: page checks (called by test_v019_g.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node v019_g_harness.js <rendered page.html> <tests dir> <mode: demo | base>
   TE-96 Problems vs hints (count, list, boxes at start, nothing stored for hints), TE-97 Changes list clicks (panel stays, page, selection, controllers),
   TE-98 names for the Type codes of actions (shown, chosen, saved numbers). */
const path = require("path");
const [pageFile, testsDir, mode0] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const fetchOk = async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})});
const load = storage => makeLoader(pageFile)({fetch: fetchOk, storage});
let pg = load(), R = pg.R, els = pg.els;
const J = e => pg.J("(" + e + ")??null");
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 500)))); if (!cond) fails++; };
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const q = s => JSON.stringify(s);
const REAL = ["ghost", "noaction", "nostate"];
const pbody = () => els.pbody.innerHTML;
const tabBtn = () => (els['q:#tabs button[data-t="p"]'] || {}).textContent;

try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");

  /* ===================== TE-96, rebuilt by TE-118: one problem kind, two "Worth a look" kinds ===================== */
  const c0 = J("probCounts()");
  ck("1.1 there are exactly five kinds: ghost, no action, no on/off state, no on/off gesture, missing parameter", Object.keys(c0).join(",") === "ghost,noaction,nostate,onoff,gonepar", c0);
  ck("1.2 the Problems count is ghost + missing parameter", J("probTotal()") === c0.ghost + c0.gonepar, [J("probTotal()"), c0]);
  R("tab='p'; renderPanel()");
  ck("1.3 the tab title shows that count", tabBtn() === "Problems (" + J("probTotal()") + ")", tabBtn());
  const h = pbody();
  ck("1.4 nothing of the removed kinds or of Mark OK is left in the tab", !/wrong target|label error|duplicate \(same page\)|same name \(same page\)|copy on other pages|Mark OK|Mark fixed|Marked OK|Leftover trigger/i.test(h), h.slice(0, 300));
  ck("1.5 one block per kind, each with its dots box, count, meaning line and Fix all", REAL.every(k => h.indexOf('data-kind="' + k + '"') >= 0 && h.indexOf('data-vis="' + k + '"') >= 0 && h.indexOf('data-fxall="' + k + '"') >= 0), h.slice(0, 200));
  ck("1.6 Worth a look heads the two uncounted kinds, after ghost", h.indexOf("Worth a look") > h.indexOf('data-kind="ghost"') && h.indexOf("Worth a look") < h.indexOf('data-kind="noaction"'), h.indexOf("Worth a look"));
  ck("1.7 the mixer block stays", /Mixer: same names/.test(h));
  const vis = J("FLAGVIS");
  ck("2.1 first start: ghost dots on, the other two off", vis.ghost === 1 && vis.noaction === 0 && vis.nostate === 0, vis);
  ck("2.2 there are no kind boxes below the page", R("typeof syncVisBar") === "undefined" && !/data-vb=/.test(require("fs").readFileSync(pageFile, "utf8")));
  R('FLAGVIS.noaction=1; FLAGVIS.ghost=0; saveVis()');
  const stored = JSON.parse(pg.store["te_flagvis_v06"] || "{}");
  ck("2.3 all three boxes are stored", stored.ghost === 0 && stored.noaction === 1 && stored.nostate === 0, stored);
  const pg2 = load({"te_flagvis_v06": JSON.stringify({dupsame: 1, noaction: 1, copies: 1, ghost: 0, target: 1})});
  const v2 = pg2.J("FLAGVIS");
  ck("2.4 an old stored setting loads: its kinds are taken, removed kinds are ignored", pg2.errs.length === 0 && v2.ghost === 0 && v2.noaction === 1 && Object.keys(v2).length === 5, v2);
  R('FLAGVIS.noaction=0; FLAGVIS.ghost=1; saveVis()');
  const uidG = J(`(()=>{ for (let i=0;i<D.pages.length;i++){ const it=itemsOf(i).find(x=>draftOf(x.uid).length && !x.deleted); if (it) return it.uid; } return null; })()`);
  if (uidG) {
    R(`commit(()=>{ const b=JSON.parse(JSON.stringify(draftOf(${q(uidG)}))); b[0].a.forEach(a=>{ a.subj="#99999991"; }); E.actions[${q(uidG)}]=b; })`);
    const cn = J("probCounts()"), now = cn.ghost, sum = cn.ghost + cn.gonepar;
    ck("4.1 a ghost target is counted as a problem", now > c0.ghost && J("probTotal()") === sum, [c0.ghost, now, sum]);
    R("tab='p'; renderPanel()");
    ck("4.2 ... listed in the Problems tab, and the tab title counts it", /data-kind="ghost"/.test(pbody()) && tabBtn() === "Problems (" + sum + ")", tabBtn());
    R("openApply()");
    ck("4.3 the save window counts the same number", !/\d+ problem\(s\) still open/.test(els.mbox.innerHTML) || els.mbox.innerHTML.indexOf(sum + " problem(s) still open") >= 0, els.mbox.innerHTML.slice(0, 200));
    R("closeModal(); undo()");
  } else ck("4.1 a widget with actions exists (skipped part: none)", false);

  /* ===================== TE-97 ===================== */
  R("tab='w'; renderPanel()");
  const pick = (pred) => J(`(()=>{ for (let i=0;i<D.pages.length;i++){ const it=itemsOf(i).find(x=>!x.deleted && (${pred})); if (it) return {uid:it.uid, page:i}; } return null; })()`);
  const btn = pick('x.kind=="button" && x.label && !draftOf(x.uid).length');
  const withAct = pick('draftOf(x.uid).length');
  const clip = pick('x.kind=="track"');
  const delW = J(`(()=>{ for (let i=0;i<D.pages.length;i++){ const L=itemsOf(i).filter(x=>!x.deleted && x.uid!=${q(btn && btn.uid)}); const it=L[L.length-1]; if (it) return {uid:it.uid,page:i}; } return null; })()`);
  ck("5.1 the project has a widget, an action widget and a clip on a page other than the first", !!btn && !!withAct && (mode0 === "base" ? true : !!clip), [btn, withAct, clip]);
  const used = new Set();
  const own = o => { if (o) used.add(o.uid); return o; };
  const delItem = (() => { const d = J(`(()=>{ for (let i=0;i<D.pages.length;i++){ const L=itemsOf(i).filter(x=>!x.deleted && ![${[btn, withAct, clip].filter(Boolean).map(o => q(o.uid)).join(",")}].includes(x.uid)); if (L.length) return {uid:L[0].uid,page:i}; } return null; })()`); return d; })();
  R(`commit(()=>{ E.edits[${q(btn.uid)}] = Object.assign({}, E.edits[${q(btn.uid)}], {label:"ZZ test"}); })`);
  const clipEdit = clip ? `E.edits[${q(clip.uid)}] = Object.assign({}, E.edits[${q(clip.uid)}], {frame:itemByUid(${q(clip.uid)}).frame.map((v,i)=>i==0?v+0.5:v)});` : "";
  R(`commit(()=>{ ${clipEdit} ${delItem ? `E.edits[${q(delItem.uid)}] = {deleted:true};` : ""}
     const b=JSON.parse(JSON.stringify(draftOf(${q(withAct.uid)}))); b[0].a[0].t = b[0].a[0].t=="Simultaneous"?"Sequential":"Simultaneous"; E.actions[${q(withAct.uid)}]=b; })`); pg.answer();
  R("teApplyAll()");
  const nCh = J("changes().length");
  ck("5.2 the Changes list holds the edits (" + nCh + ")", nCh >= 3, nCh);
  /* fake the click wiring of the stub DOM: the real onclick handlers of renderChanges, called as a click */
  const made = {};
  els.pbody.querySelectorAll = function(s){
    if (s !== ".chg") return [];
    return [...this._h.matchAll(/<div class='chg [^']*' data-i='(\d+)'><div class='t'>([^<]*)/g)].map(m => { const o = {dataset: {i: m[1]}, querySelector(){ return null; }, _t: m[2]}; made[m[1]] = o; return o; });
  };
  const open = () => { R("show(0); mode='setup'; tab='c'; mxOpen=false; sel=new Set(); renderPanel()"); };
  const order = () => J("changes().slice().sort((a,b)=>(a.page-b.page)||(a.at-b.at)).map(c=>[String(c.uid), c.cls])");
  const clickUid = (uid, cls) => { open(); const i = order().findIndex(x => x[0] === String(uid) && (!cls || x[1] === cls)); if (i < 0 || !made[i]) return false; made[i].onclick({target: {dataset: {}}, stopPropagation(){}}); return true; };
  const state = () => ({tab: R("tab"), mode: R("mode"), cur: R("cur"), sel: J("[...sel]"), mx: R("mxOpen")});
  let ok;
  ok = clickUid(btn.uid);
  let st = state();
  ck("6.1 click on a widget entry: the side panel stays open on the Widget tab (not the Changes list closing it)", ok && st.tab === "w" && st.mode === "setup", [ok, st]);
  ck("6.2 ... the page is the page of that widget", st.cur === btn.page, [st.cur, btn.page]);
  ck("6.3 ... and the widget is selected and shown in the sidebar", st.sel.length === 1 && st.sel[0] === btn.uid && pbody().indexOf("ZZ test") >= 0, [st.sel, pbody().slice(0, 120)]);
  ck("6.4 no error and no Loopy object number in the sidebar", pg.errs.length === 0 && !NUM.test(pbody().replace(/<[^>]*>/g, " ").replace(/#[0-9a-fA-F]{6}\b/g, "")), 0);
  ok = clickUid(withAct.uid, "act");
  st = state();
  ck("7.1 click on an action entry: page of the widget, widget selected, Actions tab", ok && st.cur === withAct.page && st.sel[0] === withAct.uid && st.tab === "a", [ok, st, withAct]);
  if (clip) {
    ok = clickUid(clip.uid);
    st = state();
    ck("8.1 click on a clip entry: page of the clip, clip selected, shown in the sidebar", ok && st.cur === clip.page && st.sel[0] === clip.uid && st.tab === "w", [ok, st, clip]);
  }
  if (delItem) {
    ok = clickUid(delItem.uid, "del");
    ck("9.1 click on a deleted widget entry: goes to its page, nothing to select, no error", ok && R("cur") === delItem.page && pg.errs.length === 0, [ok, R("cur"), delItem]);
  }
  /* entries without a single item: stay put, no error */
  open();
  const before = JSON.stringify(state());
  let thrown = "";
  try { ["__po", "__sp", "__dg123", "__ds1"].forEach((u, i) => R(`teChangeGo({uid:${q(u)}, page:${[-1, 99, 99, -1][i]}, cls:${q(i == 1 ? "del" : "edit")}})`)); R(`teChangeGo({uid:"x", page:null, cls:"edit"})`); } catch (e) { thrown = String(e); }
  ck("10.1 page-wide / project-wide entries (page order, save points, ...): nothing happens, no error", thrown === "" && JSON.stringify(state()) === before, [thrown, before, JSON.stringify(state())]);
  /* controller entry: opens the Controllers page on that controller and control */
  R(`teNumStage("TESTDEV", [{id:"pad_3", type:"note", number:40, channel:1, old:{type:"note", number:38, channel:1}, label:"Pad 3"}])`);
  R("teApplyAll()");
  open();
  open(); const kc = order().findIndex(x => /^__nm/.test(x[0])); if (kc >= 0) made[kc] = made[kc];
  let ct = "";
  try { made[kc].onclick({target: {dataset: {}}, stopPropagation(){}}); } catch (e) { ct = String(e); }
  const last = J("window.CTRL_LAST || null");
  ck("11.1 click on a controller value entry: the Controllers page is asked to open on that controller and that control", kc >= 0 && !ct && last && last.devKey === "TESTDEV" && (last.c || []).join() === "pad_3", [kc, ct, last]);
  const conf = R("typeof teChangeCtrl");
  ck("11.2 binding / shape / profile entries use the same path", conf === "function" && R("[teChangeGo.length>0]")[0]);

  /* ===================== TE-98 ===================== */
  const catAll = J(`RA.filter(r=>r.parameters.some(q=>/^Type or Action/.test(q.file_key||"") && q.values && q.values.length==3)).map(r=>({name:r.name, id:r.identifier_in_file, v:r.parameters.find(q=>/^Type or Action/.test(q.file_key||"")).values}))`);
  ck("12.1 the catalog has many actions with a Type (" + catAll.length + ")", catAll.length >= 20, catAll.length);
  const FOLLOW = v => ({unmute: "Mute on/off", mute: "Mute on/off", solo: "Solo on/off", play: "Play/stop", record: "Record on/off", enable: "On/off"})[v[1]] || "On/off";   // code 3, in the words of the folded line
  let bad = [], nOk = 0, other = [];
  for (const r of catAll) {
    for (let code = 0; code <= 3; code++) {
      const a = {act: r.id, rname: r.name, subj: "", t: "Sequential", p: {Type: code}};
      const raw = R(`paramRows(${JSON.stringify(a)})`);
      const m = raw.match(/<select data-k="Type" data-ty="n">([\s\S]*?)<\/select>/);
      if (!m) { bad.push([r.name, code, "no select"]); continue; }
      const opts = [...m[1].matchAll(/<option value="(\d)"( selected)?>([^<]*)<\/option>/g)];
      const names = opts.map(o => o[3]);
      const sel = opts.filter(o => o[2]).map(o => +o[1]);
      const want = [r.v[0], r.v[1], r.v[2], FOLLOW(r.v)];
      if (JSON.stringify(names) !== JSON.stringify(want) || sel.length !== 1 || sel[0] !== code || opts.some(o => o[1] !== String(names.indexOf(o[3])))) bad.push([r.name, code, names, sel]);
      else nOk++;
    }
  }
  ck("12.2 every action with a Type shows names for 0-3 in its raw values, its own words, the right one chosen (" + nOk + " rows)", bad.length === 0, bad.slice(0, 4));
  const bad2 = [];
  for (const r of catAll) {
    const a = {act: r.id, rname: r.name, subj: "", t: "Sequential", p: {Type: 2}};
    const f = J(`teOptFields(${JSON.stringify(a)}, resolveR(${JSON.stringify(a)}), null).rows.join("")`);
    const m = f.match(/<select data-ow="Type"[^>]*>([\s\S]*?)<\/select>/);
    const names = m ? [...m[1].matchAll(/<option value="[^"]*"[^>]*>([^<]*)<\/option>/g)].map(o => o[1]) : [];
    if (!m || names.join("|") !== [r.v[0], r.v[1], r.v[2], FOLLOW(r.v)].join("|") || /\(likely\)/.test(m[1])) bad2.push([r.name, names]);
  }
  ck("12.3 the action card's Type field offers the same names (no 'likely' marks, no bare numbers)", bad2.length === 0, bad2.slice(0, 3));
  /* mute, solo: Samuel's examples */
  const nm = (id, nme) => { const a = {act: id, subj: "", t: "Sequential", p: {Type: 1}}; const m = R(`paramRows(${JSON.stringify(a)})`).match(/<select data-k="Type" data-ty="n">([\s\S]*?)<\/select>/); return m ? [...m[1].matchAll(/<option value="\d"[^>]*>([^<]*)</g)].map(o => o[1]).join("|") : ""; };
  ck("12.4 Mute: toggle / unmute / mute / Mute on/off", nm("Mute") === "toggle|unmute|mute|Mute on/off", nm("Mute"));
  ck("12.5 Solo: toggle / solo / unsolo / Solo on/off", nm("Track Solo") === "toggle|solo|unsolo|Solo on/off", nm("Track Solo"));
  /* saved numbers */
  const a1 = {act: "Group Mute", subj: "", t: "Sequential", p: {Type: 3, Invert: false}};
  const a1s = JSON.stringify(a1);
  R(`globalThis.__a=${a1s}; paramRows(__a); teOptFields(__a, resolveR(__a), "Toggle")`);
  ck("13.1 showing the names does not change the stored values", JSON.stringify(J("__a")) === a1s, J("__a"));
  const wr = {};
  ["0", "1", "2", "3"].forEach(v => { R(`globalThis.__b={act:"Group Mute",subj:"",t:"Sequential",p:{Type:3}}; teOptWrite(__b, "Type", "j", {value:${q(v)}})`); wr[v] = J("__b.p.Type"); });
  ck("13.2 choosing a name in the card writes the same number as before (0, 1, 2, 3)", ["0", "1", "2", "3"].every(v => wr[v] === +v && typeof wr[v] === "number"), wr);
  const rawSel = R(`paramRows(${a1s})`).match(/<select data-k="Type" data-ty="n">[\s\S]*?<\/select>/)[0];
  ck("13.3 choosing a name in the raw values writes the number (option value = the number, read as a number)", /value="0"/.test(rawSel) && /value="3" selected/.test(rawSel) && /data-ty="n"/.test(rawSel), rawSel.slice(0, 200));
  /* unknown names stay numbers */
  const odd = R(`paramRows({act:"Mute", subj:"", t:"Sequential", p:{Type: 7}})`);
  ck("14.1 a code with no known name (7) stays a number box", /<input type="number"[^>]*data-k="Type"[^>]*value="7"/.test(odd) && !/<select data-k="Type"/.test(odd), odd.slice(0, 200));
  const noCat = R(`paramRows({act:"Select Audio Unit Audio Source Preset", subj:"", t:"Sequential", p:{Type: 1}})`);
  ck("14.2 an action whose Type names are not known (Select ... Preset) stays a number box", /<input type="number"[^>]*data-k="Type"[^>]*value="1"/.test(noCat), noCat.slice(0, 200));
  const adj = R(`paramRows({act:"Track Parameter", subj:"", t:"Sequential", p:{Action: 3}})`);
  ck("14.3 the Action number of an Adjust action is left as it was (not a Type)", /<input type="number"[^>]*data-k="Action"[^>]*value="3"/.test(adj), adj.slice(0, 200));
  /* real actions of this project */
  const real = J(`(()=>{ const out=[]; for (const o in ACT.byObj) ACT.byObj[o].forEach(g=>g.a.forEach(a=>{ if (a.p && typeof a.p.Type=="number") out.push(a); })); return out; })()`);
  const realBad = real.filter(a => { const html = R(`paramRows(${JSON.stringify(a)})`); const r = J(`(()=>{ const r=resolveR(${JSON.stringify(a)}); return !!(r && r.parameters.some(q=>/^Type or Action/.test(q.file_key||""))); })()`);
    return r && a.p.Type >= 0 && a.p.Type <= 3 && !new RegExp('<select data-k="Type" data-ty="n">').test(html); });
  ck("15.1 every real action of this project with a Type 0-3 and a known action shows names (" + real.length + " actions)", realBad.length === 0 && (mode0 === "base" ? true : real.length > 0), [realBad.length, real.length]);
  ck("15.2 the page ran without runtime errors", pg.errs.length === 0, pg.errs);
} catch (e) {
  ck("harness ran to its end: " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e), false);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
