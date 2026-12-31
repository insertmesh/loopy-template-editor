"use strict";
/* v0.20 build 11 (called by test_v020_11_multi_edit.py; node, the REAL generated page in a stubbed DOM).
   usage: node v020_11_multi_harness.js <rendered page.html> <tests dir> <out dir> [readback]
   A several widgets selected: for every action kind x target kind the card has every control and choice of the one-widget card, and each
     control writes on every widget exactly what the one-widget card writes on it. B profile / clips / MIDI source / number / box / list.
   C Find & replace works on the selection. D copy one action, paste below (with the color / bus question). E Copy color / Paste color. */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, outDir, mode0] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J;
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)).slice(0, 600))); if (!cond) fails++; };
const skip = (label, why) => console.log("SKIP " + label + " : " + why);
const q = s => JSON.stringify(s);
const section = (name, fn) => { try { fn(); } catch (e) { ck(name + " ran to the end", false, String(e && (e.message + " @ " + String(e.stack).split("\n").filter(x => /^\s+at /.test(x)).slice(0, 6).join(" | ")) || e)); } };

/* ---- a small reading of the cards, so that the page's own handlers can be used ---- */
const plain = t => String(t).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attrsOf = t => { const a = {}; String(t).replace(/([^\s=\/"']+)(?:="([^"]*)")?/g, (m, k, v) => { a[k] = v === undefined ? "" : plain(v); }); return a; };
function parseEls(html){
  const out = [], re = /<(input|select|textarea|button|b|details)\b((?:\s+[^\s=>\/"']+(?:="[^"]*")?)*)\s*\/?>/g; let m;
  while ((m = re.exec(html))){
    const a = attrsOf(m[2]), data = Object.keys(a).filter(k => k.startsWith("data-")); if (!data.length) continue;
    const e = {tag: m[1], attrs: a, dataset: {}, checked: "checked" in a, disabled: "disabled" in a, value: a.value === undefined ? "" : a.value, indeterminate: false, options: []};
    data.forEach(k => { e.dataset[k.slice(5)] = a[k]; });
    e.key = data.filter(k => !/^data-(ty|ot|fk|mix)$/.test(k)).map(k => k + "=" + a[k]).join("|");
    const rest = html.slice(re.lastIndex);
    if (e.tag == "select"){
      e.options = [...rest.slice(0, rest.indexOf("</select>")).matchAll(/<option\b([^>]*)>([^<]*)/g)].map(x => { const o = attrsOf(x[1]); return {value: o.value === undefined ? plain(x[2]) : o.value, selected: "selected" in o, disabled: "disabled" in o}; });
      const s = e.options.find(o => o.selected) || e.options.find(o => !o.disabled); e.value = s ? s.value : "";
    }
    if (e.tag == "textarea") e.value = plain(rest.slice(0, rest.indexOf("</textarea>")));
    out.push(e);
  }
  return out;
}
function cardOf(seg){
  const els = parseEls(seg), head = attrsOf((seg.match(/^<div([^>]*)>/) || ["", ""])[1]);
  const match = s => String(s).split(",").map(x => x.trim().match(/^\[([^\]=]+)(?:="?([^"\]]*)"?)?\]$/)).filter(Boolean);
  const all = s => els.filter(e => match(s).some(w => w[1] in e.attrs && (w[2] === undefined || e.attrs[w[1]] === w[2])));
  return {html: seg, els, dataset: {i: head["data-i"], g: head["data-g"]}, querySelectorAll: all, querySelector: s => all(s)[0] || null, classList: {toggle(){}, add(){}, remove(){}, contains(){ return false; }}, insertAdjacentHTML(){}};
}
R("document.getElementById('pbody')");
const pbody = pg.els.pbody; let cards = [];
pbody.querySelectorAll = s => {
  const card = s == ".acard" || s == ".mcard" || s == ".acard[data-i]";
  if (pbody._cardsOf !== pbody._h){ pbody._cardsOf = pbody._h; cards = String(pbody._h).split(/(?=<div class="acard[ "])/).filter(x => x.startsWith('<div class="acard')).map(cardOf); }
  return card ? cards : [].concat(...cards.map(c => c.querySelectorAll(s)));
};
R("mode='setup'");

const st = o => JSON.stringify(o, (k, v) => v && typeof v == "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((n, x) => (n[x] = v[x], n), {}) : v);
const acts = (u, g) => J(`((draftOf(${q(u)}).find(b=>b.g==${q(g || "Press")}))||{a:[]}).a`);
const put = (u, list) => R(`E.drafts[${q(u)}] = ${list ? JSON.stringify([{b: null, g: "Press", a: list}]) : "[]"}`);
const reset = () => R("E.drafts={}; E.actions={}; E.edits={}; E.anote=undefined; undoS=[]; redoS=[]; spPend=null; openPick=null; pickPage=-1; FR=null; FR_LAST=null");
const open = uids => { pbody._cardsOf = null; cards = []; R(`sel = new Set(${q(uids)}); tab='a'; selG='Press'; mSelG='Press'; cur=itemByUid(${q(uids[0])}).page; renderPanel()`); return cards[0]; };
const html = () => String(pbody._h);
/* every widget that can hold actions, buttons first, spread over the pages */
const widgets = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind!='track' && it.kind!='text') o.push({u:it.uid, k:it.kind, p:i, id:String(it.id)}); })); return o; })()`);
const clips = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='track') o.push({u:it.uid, p:i, id:String(it.id)}); })); return o; })()`);
const buttons = widgets.filter(w => w.k == "button");
const w1 = buttons[0].u, w2 = (buttons.find(w => w.p != buttons[0].p) || buttons[1]).u;

if (mode0 === "readback") {
  section("read back", () => {
    const X = JSON.parse(fs.readFileSync(path.join(outDir, "expect.json"), "utf8"));
    X.rows.forEach(x => {
      const got = acts(x.uid)[0] || {};
      const have = x.field == "subj" ? got.subj : x.field.startsWith("p.") ? (got.p || {})[x.field.slice(2)] : got[x.field];
      ck("read back: " + x.label, st(have) === st(x.value), [have, x.value]);
    });
    (X.colors || []).forEach(x => ck("read back: " + x.label, x.clip ? R(`String(trackGid(itemByUid(${q(x.uid)})))`) === x.value : R(`colorFor(itemByUid(${q(x.uid)})).toLowerCase()`) === x.value, x));
    ck("read back: no runtime errors", pg.errs.length === 0, pg.errs);
  });
  process.exit(fails ? 1 : 0);
}
ck("0 the page starts without errors", pg.errs.length === 0, pg.errs);

/* ===== A. every action kind x target kind ===== */
const kinds = J("RA.map(r=>({name:r.name, tks:r.target_kinds.length?r.target_kinds:['none']}))");
const SKIPKEY = /^data-(ac|acopy|apaste|op)=|^data-f=act$|^data-(mk|mrm|madd|mt|mpar|mpset|mpno)\b/;
const labels = h => [...String(h).matchAll(/<label(?: [^>]*)?>([^<]+)<\/label>|<div class="prow"><span title="[^"]*">([^<]*)<\/span>/g)].map(m => (m[1] || m[2]).replace(/\s+/g, " ").trim()).filter(x => x && !/^Only this page/.test(x));
const make = (name, tk) => J(`(()=>{ const r=RA.find(x=>x.name==${q(name)}); const a=makeActionR(r); if (r.target_kinds.length) a.subj=defaultSubj(${q(tk)}); teProfCtx(a); return a; })()`);
/* the second widget's action: same kind, different values wherever the card offers a choice */
function variant(a, single){
  const b = JSON.parse(JSON.stringify(a));
  b.t = J("ACT.timings").find(t => t !== a.t) || a.t;
  Object.keys(b.p || {}).forEach(k => { if (typeof b.p[k] == "boolean") b.p[k] = !b.p[k]; else if (k == "Constant" && typeof b.p[k] == "number") b.p[k] += 2; });
  const sub = single.els.find(e => "data-subj" in e.attrs || "data-pto" in e.attrs);
  if (sub){ const o = sub.options.find(o => !o.disabled && o.value !== "" && o.value !== sub.value); if (o) b.subj = o.value; }
  const cl = single.els.filter(e => "data-clip" in e.attrs); if (cl.length > 1) b.subj = "#" + cl[1].dataset.clip;
  const col = single.els.filter(e => "data-col" in e.attrs); if (col.length > 1) b.subj = "Group #" + col[1].dataset.col;
  return b;
}
function newValue(e){
  if (e.tag == "button" || e.tag == "b") return {};
  if (e.attrs.type == "checkbox") return {checked: e.indeterminate || !e.checked};
  if (e.tag == "select"){ const L = e.options.filter(o => !o.disabled && o.value !== e.value && o.value !== "__mix"); return L.length ? {value: L[L.length - 1].value} : null; }
  if (e.tag == "textarea") return {value: "F:One\nU:Two"};
  if ("data-m" in e.attrs) return {value: e.dataset.m == "ch" ? "5" : "33"};
  if (e.attrs.type == "number") return {value: "3"};
  return {value: e.dataset.ty == "j" ? "[1]" : "Zed"};
}
const fire = (e, nv) => { Object.assign(e, nv); const f = e.tag == "button" || e.tag == "b" ? e.onclick : e.onchange; if (!f) return false; f.call(e); return true; };
const changed = (x, y) => { const out = []; new Set(Object.keys(x).concat(Object.keys(y))).forEach(k => { if (k == "p" || k == "x" || k == "o"){ const a = x[k] || {}, b = y[k] || {}; new Set(Object.keys(a).concat(Object.keys(b))).forEach(j => { if (st(a[j]) !== st(b[j])) out.push(k + "." + j); }); } else if (st(x[k]) !== st(y[k])) out.push(k); }); return out; };

section("A", () => {
  let nCases = 0, nControls = 0, nFired = 0, nAsk = 0; const missing = [], lost = [], wrong = [], unmixed = [], noHandler = [];
  const seenKinds = new Set();
  kinds.forEach(k => k.tks.forEach(tk => {
    reset();
    const a = make(k.name, tk), name = k.name + " [" + tk + "]";
    put(w1, [a]); const s0 = open([w1]); const b = variant(a, s0);
    put(w2, [b]);
    const one = u => open([u]);
    const s1 = one(w1), s2 = one(w2), m = open([w1, w2]), mhtml = html();
    if (!s1 || !s2 || !m){ missing.push(name + ": no card"); return; }
    nCases++; seenKinds.add(k.name);
    const norm = k => k.startsWith("data-pdet=") ? "data-pdet" : k;
    const have = new Map(m.els.map(e => [norm(e.key), e]));
    [s1, s2].forEach(s => s.els.filter(e => !SKIPKEY.test(e.key)).forEach(e => {
      const x = have.get(norm(e.key)); nControls++;
      if (!x){ missing.push(name + ": " + e.key); return; }
      e.options.forEach(o => { if (!x.options.some(p => p.value === o.value)) lost.push(name + ": " + e.key + " option " + o.value); });
    }));
    /* the action list: Change kind offers every other action */
    const actSel = s1.els.find(e => e.key == "data-f=act"), mk = m.els.find(e => "data-mk" in e.attrs);
    actSel.options.filter(o => o.value && o.value !== k.name).forEach(o => { if (!mk.options.some(p => p.value === o.value)) lost.push(name + ": action " + o.value); });
    const ml = new Set(labels(mhtml)); labels(s1.html).concat(labels(s2.html)).forEach(l => { if (!ml.has(l)) missing.push(name + ": label " + l); });
    /* values that differ are shown as such */
    s1.els.filter(e => !SKIPKEY.test(e.key) && !/^data-(pick|pp|ponly|pall|col|pdet|epdel|epadd|poffall)/.test(e.key)).forEach(e => {
      const f = s2.els.find(x => x.key === e.key), x = have.get(e.key); if (!f || !x) return;
      const differ = e.attrs.type == "checkbox" ? e.checked !== f.checked : e.value !== f.value; if (!differ) return;
      const ok = e.attrs.type == "checkbox" ? x.indeterminate === true && !x.checked : e.tag == "select" ? x.value === "__mix" : x.value === "" && /mixed/.test(x.attrs.placeholder || "");
      if (!ok) unmixed.push(name + ": " + e.key + " " + e.value + " / " + f.value + " shows " + x.value + " " + x.indeterminate);
    });
    /* each control writes on every widget what the one-widget card writes on it */
    const keys = [], seen = {};
    m.els.forEach(e => { if (SKIPKEY.test(e.key) || /^data-(pick|pp|ponly|pdet)/.test(e.key) || e.disabled) return;
      const fam = Object.keys(e.attrs).find(x => x.startsWith("data-") && !/^data-(ty|ot|fk|mix)$/.test(x));
      if (/^data-(clip|col|poff|poffx)$/.test(fam)){ seen[fam] = (seen[fam] || 0) + 1; if (seen[fam] > 2) return; }
      keys.push(e.key); });
    keys.forEach(key => {
      const start = () => { reset(); put(w1, [a]); put(w2, [b]); };
      start(); const mc = open([w1, w2]), e = mc.els.find(x => x.key === key); if (!e) return;
      const nv = newValue(e); if (!nv) return;
      const before = [acts(w1)[0], acts(w2)[0]], u0 = R("undoS.length");
      if (!fire(e, nv)){ noHandler.push(name + ": " + key); return; }
      nFired++;
      if (R("!!spPend")){ nAsk++; if (st([acts(w1)[0], acts(w2)[0]]) !== st(before)) wrong.push(name + ": " + key + " asked but changed"); return; }
      const got = [acts(w1)[0], acts(w2)[0]];
      if (R("undoS.length") - u0 > 1) wrong.push(name + ": " + key + " took more than one undo step");
      const want = [w1, w2].map((u, i) => { start(); const c = open([u]), x = c.els.find(y => y.key === key); if (!x || x.disabled) return null;
        const v = Object.assign({}, nv); fire(x, v); return acts(u)[0]; });
      const touched = new Set([].concat(...want.map((w, i) => w ? changed(before[i], w) : [])));
      [0, 1].forEach(i => {
        if (want[i]){ if (st(got[i]) !== st(want[i])) wrong.push(name + ": " + key + " widget " + (i + 1) + " differs in " + changed(want[i], got[i]).join(",")); }
        else if (changed(before[i], got[i]).some(f => !touched.has(f) && !/^(subj|p\.(Context|List|Message Is Custom))$|^midi$/.test(f))) wrong.push(name + ": " + key + " widget " + (i + 1) + " also changed " + changed(before[i], got[i]).join(","));
      });
    });
  }));
  console.log(`     ${nCases} action x target kind cases, ${seenKinds.size} actions, ${nControls} one-widget controls compared, ${nFired} controls used, ${nAsk} parameter questions`);
  ck("A1 every action the app offers was drawn in both panels", seenKinds.size === kinds.length && nCases >= kinds.length, [seenKinds.size, kinds.length]);
  ck("A2 every control and label of the one-widget card is in the several-widgets card", !missing.length, [missing.length].concat([...new Set(missing)].slice(0, 8)));
  ck("A3 every choice of the one-widget card is offered", !lost.length, [lost.length].concat(lost.slice(0, 8)));
  ck("A4 differing values show keep each / mixed / half-ticked", !unmixed.length, [unmixed.length].concat(unmixed.slice(0, 8)));
  ck("A5 every control of the several-widgets card has a handler", !noHandler.length, noHandler.slice(0, 8));
  ck("A6 each control sets on every widget what the one-widget card sets, nothing else, one undo step", !wrong.length && nFired > 500, [wrong.length, nFired].concat(wrong.slice(0, 8)));
});

/* ===== B. the reported case and the values that get saved ===== */
const expect = {rows: [], colors: []};
const five = widgets.filter(w => w.k != "buttongrid").sort((a, b) => (a.k == "slider" ? 0 : 1) - (b.k == "slider" ? 0 : 1)).slice(0, 5).map(w => w.u);
let free = widgets.map(w => w.u).filter(u => !five.includes(u));
const take = n => free.splice(0, n);
const done = (uids, field, label) => uids.forEach((u, i) => { const a = acts(u)[0]; expect.rows.push({uid: u, field, value: field == "subj" ? a.subj : field.startsWith("p.") ? a.p[field.slice(2)] : a[field], label: label + " (widget " + (i + 1) + ")"}); });
const keep = {};
const saveDrafts = () => Object.assign(keep, J("E.drafts"));
const card = uids => open(uids);
const el = (c, f) => c.els.find(f);
section("B", () => {
  reset();
  const profs = J("RT.profiles||[]");
  if (profs.length >= 2){
    const mk = to => Object.assign(make("Select Controller Profile" , "control_profile"), {subj: to, p: {List: [to], Context: 1}});
    const names = kinds.map(k => k.name), pn = names.includes("Select Controller Profile") ? "Select Controller Profile" : J(`RA.find(r=>r.target_kinds.includes('control_profile')).name`);
    const mkA = to => { const a = make(pn, "control_profile"); a.subj = to; a.p.List = [to]; a.p.Context = 1; return a; };
    five.forEach(u => put(u, [mkA(profs[0])]));
    let c = card(five);
    const to = el(c, e => "data-pto" in e.attrs);
    ck("B1 five widgets: the target list offers every profile of the project", to && profs.every(p => to.options.some(o => o.value === p)), [to && to.options.length, profs.length]);
    ck("B2 the switch-off list is a tick list with every profile, no raw text field", profs.every(p => p === profs[0] || el(c, e => e.dataset.poff === p)) && !/data-mv=|data-mf=/.test(html()) && !el(c, e => e.dataset.k === "List"));
    const u0 = R("undoS.length");
    fire(to, {value: profs[1]});
    ck("B3 switch to: set on all five, one undo step", five.every(u => acts(u)[0].subj === profs[1]) && R("undoS.length") === u0 + 1);
    c = card(five); const third = profs.find((p, i) => i > 1) || profs[0];
    put(five[0], [Object.assign(acts(five[0])[0], {p: {List: [profs[1], third].sort(), Context: 1}})]);
    put(five[1], [Object.assign(acts(five[1])[0], {p: {List: [profs[1]], Context: 1}})]);
    c = card(five); let box = el(c, e => e.dataset.poff === third);
    ck("B4 a profile switched off on only some widgets is half-ticked", box && box.indeterminate === true && !box.checked, box && [box.indeterminate, box.checked]);
    const others = () => five.map(u => (acts(u)[0].p.List || []).filter(x => x !== third));
    const was = others();
    fire(box, {checked: true});
    ck("B5 clicking it switches only that entry on for all", five.every(u => acts(u)[0].p.List.includes(third)) && st(others()) === st(was), others());
    c = card(five); box = el(c, e => e.dataset.poff === third);
    fire(box, {checked: false});
    ck("B6 ... and off for all, the other entries stay", five.every(u => !acts(u)[0].p.List.includes(third)) && st(others()) === st(was), others());
    c = card(five); fire(el(c, e => e.dataset.poff === third), {checked: true});
    done(five, "subj", "profile switch to"); done(five, "p.List", "profile switch off"); saveDrafts();
  } else skip("B1-B6 profiles", "the project has fewer than 2 controller profiles");

  reset();
  const ids = J("RT.clips.map(c=>String(c.id))");
  if (ids.length >= 3){
    const u = take(2), a = make("Play/Stop", "clip_specific"); a.subj = "#" + ids[0];
    put(u[0], [a]); put(u[1], [Object.assign({}, a, {subj: "#" + ids[1]})]);
    let c = card(u); fire(el(c, e => "data-pick" in e.attrs), {});
    c = cards[0]; let one = el(c, e => e.dataset.clip === ids[0]);
    ck("B7 clips: a clip ticked on one of two is half-ticked", one && one.indeterminate === true, one && one.indeterminate);
    fire(el(c, e => e.dataset.clip === ids[2]), {checked: true});
    ck("B8 ticking a third clip adds it to both, their own clips stay", st(u.map(x => acts(x)[0].subj)) === st(["#" + ids[0] + ",#" + ids[2], "#" + ids[1] + ",#" + ids[2]]), u.map(x => acts(x)[0].subj));
    done(u, "subj", "clips"); saveDrafts();
  } else skip("B7-B8 clips", "fewer than 3 clips");

  reset();
  const ms = J("RT.midiSources.map(x=>'#'+x.id)"), msKind = kinds.find(k => k.tks.includes("midi_source"));
  if (ms.length >= 2 && msKind){
    const u = take(2), a = make(msKind.name, "midi_source"); a.subj = ms[0];
    u.forEach(x => put(x, [a]));
    const c = card(u), s = el(c, e => "data-subj" in e.attrs);
    fire(s, {value: ms[1]});
    ck("B9 MIDI source set on both", u.every(x => acts(x)[0].subj === ms[1]));
    done(u, "subj", "MIDI source"); saveDrafts();
  } else skip("B9 MIDI source", "the project has " + ms.length + " MIDI source(s)");

  reset();
  { const u = take(2), col = J("RT.colors[0].id"), a = make("Color Adjust Parameter", "color_specific");
    a.subj = "Group #" + col; a.p = {Action: 1, Parameter: "Volume", Constant: -6};
    u.forEach(x => put(x, [a]));
    let c = card(u); fire(el(c, e => e.dataset.ow === "Constant"), {value: "-12"});
    ck("B10 a number is set on both", u.every(x => acts(x)[0].p.Constant === -12), u.map(x => acts(x)[0].p));
    c = card(u); const s = el(c, e => e.dataset.ow === "Action"); fire(s, {value: "2"});
    ck("B11 a list choice (enum) is set on both, the number stays", u.every(x => acts(x)[0].p.Action === 2 && acts(x)[0].p.Constant === -12), u.map(x => acts(x)[0].p));
    done(u, "p.Constant", "number"); done(u, "p.Action", "list choice"); saveDrafts(); }

  reset();
  { const found = J(`(()=>{ for (const r of RA){ const a=makeActionR(r); const s=teOptFields(a,r,"Press").specs; for (const x of s) for (const c of x.ctl) if (c.k=="bool" && r.target_kinds.length) return [r.name, c.key, r.target_kinds[0]]; } return null; })()`);
    if (found){ const u = take(2), a = make(found[0], found[2]); a.p = a.p || {}; a.p[found[1]] = false;
      u.forEach(x => put(x, [a]));
      const c = card(u), b = el(c, e => e.dataset.ow === found[1]);
      fire(b, {checked: true});
      ck("B12 a tick box (" + found[1] + " of " + found[0] + ") is set on both", u.every(x => acts(x)[0].p[found[1]] === true));
      done(u, "p." + found[1], "tick box"); saveDrafts();
    } else skip("B12 tick box", "no action with a tick box"); }

  reset();
  { /* kinds of target differ: the kind list offers all, picking one sets only those that had another */
    const col = J("RT.colors[0].id"), u = take(2), a = make("Play/Stop", "clip_specific");
    put(u[0], [a]); put(u[1], [Object.assign(make("Play/Stop", "clip_all"), {})]);
    const c = card(u), tk = el(c, e => "data-tk" in e.attrs);
    ck("B13 different target kinds: keep each, the values of these widgets are still offered", tk.value === "__mix" && !!el(c, e => "data-mt" in e.attrs), tk && tk.value);
    fire(tk, {value: "clip_specific"});
    ck("B14 picking a kind keeps the target of a widget that already had it", acts(u[0])[0].subj === a.subj && J(`teKindOfAct(${q(acts(u[1])[0])})`) === "clip_specific", u.map(x => acts(x)[0].subj)); }
  reset();
  { const u = take(2), a = make("Play/Stop", "clip_specific"); u.forEach(x => put(x, [a]));
    open(u);
    ck("B15 the card keeps Change kind, Move actions to, Remove from all, Find & replace in these", /data-mk/.test(html()) && /data-mrm/.test(html()) && /id="maddall"/.test(html()) && /id="mdelall"/.test(html()) && J("!!document.getElementById('pbody')")); }
});

/* ===== C. Find & replace works on the selection ===== */
section("C", () => {
  reset();
  const box = () => String(pg.els.mbox._h), five5 = five.slice(0, 5);
  const radios = () => (box().match(/<input type="radio" name="frscope"[^>]*>/g) || []);
  const setType = (t, find) => R(`FR.type=${q(t)}; FR.find=${find === undefined ? "FR_ANY" : q(find)}; FR.f={}; FR.rows=[]; FR.tick=new Set(); frBndReset(true); frPrune(); frRender(); frFind()`);
  R(`sel = new Set(${q(five5)})`); R("frOpen(null)");
  ck("C1 opened from the top bar / Ctrl+H with 5 selected: 'only the 5 selected' is available and chosen", R("FR.scope") === "sel" && R("FR.uids.length") === 5 && /only the 5 selected widget/.test(box()) && radios().length === 2 && /checked/.test(radios()[1]) && !/disabled/.test(radios()[1]), radios());
  setType("widget");
  ck("C2 the hits are the selected widgets only", R("FR.rows.length") === 5, R("FR.rows.length"));
  R("closeModal(); frOpen(null)");
  ck("C3 same selection, nothing changed: the last search is kept", R("FR.type") === "widget" && R("FR.scope") === "sel");
  R("FR.scope='project'; frFind(); closeModal(); frOpen(null)");
  ck("C4 ... also the whole project pick", R("FR.scope") === "project");
  R(`closeModal(); sel = new Set(${q(five5.slice(0, 2))}); frOpen(null)`);
  ck("C5 another selection: the scope uses the new one", R("FR.scope") === "sel" && st(J("FR.uids")) === st(five5.slice(0, 2).map(String)) && R("FR.rows.length") === 2, J("[FR.scope, FR.uids, FR.rows.length]"));
  R("closeModal(); sel = new Set(); frOpen(null)");
  ck("C6 nothing selected: whole project, 'only selected' is off, as before", R("FR.scope") === "project" && /disabled/.test(radios()[1]) && R("FR.rows.length") > 5, radios());

  /* plugin */
  reset();
  const fx = J("RT.effects.map(e=>String(e.id))");
  if (fx.length){
    const u = take(2); put(u[0], [Object.assign(make("Enable/Disable Effect", "effect"), {subj: "#" + fx[0]})]); put(u[1], []);
    R(`sel = new Set(${q(u)}); frOpen(null)`); setType("plugin");
    ck("C7 Plugin: 'only selected' is shown and finds the plugins their actions point at", radios().length === 2 && st(J("FR.rows.map(r=>r.id)")) === st([fx[0]]), J("FR.rows.map(r=>r.id)"));
    R("FR.scope='project'; frFind()");
    ck("C8 ... whole project finds them all", R("FR.rows.length") >= fx.length, [R("FR.rows.length"), fx.length]);
  } else skip("C7-C8 plugin", "no effect in the project");

  /* MIDI */
  reset();
  { const dest = J("(frMidDests().find(e=>e.subj&&!e.why)||{}).subj||null");
    if (dest){ const u = take(2), a = make("Send MIDI Message", "midi_send_target"); a.subj = dest; put(u[0], [a]); put(u[1], [a]);
      const other = take(1)[0]; put(other, [a]);
      R(`sel = new Set(${q(u)}); frOpen(null)`); setType("midi");
      ck("C9 MIDI: only the messages in the selected widgets' actions", radios().length === 2 && R("FR.rows.length") === 2 && J(`FR.rows.every(r=>!r.hw && ${q(u)}.includes(String(r.uid)))`), J("FR.rows.map(r=>[r.uid,r.dir])"));
      R("FR.rch='7'; FR.repOpen=true; frDraw(); FR.tick=new Set(FR.rows.map((r,i)=>i)); frBndApply()");
      ck("C10 ... and Replace changes only them", u.every(x => midiCh(x) === 7) && midiCh(other) !== 7, [u.map(midiCh), midiCh(other)]);
      R("FR=null");
      ck("C11 the destination list of the Actions tab is not narrowed by the popup", J("frMidDests().length") > 0);
    } else skip("C9-C11 MIDI", "no MIDI destination in the project"); }

  /* controller bindings */
  reset();
  { const hit = J(`(()=>{ const ids=new Map(); D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>ids.set(String(it.id), it.uid)));
      for (const b of HW) for (let n=0;n<(b.acts||[]).length;n++){ const m=String(hwCurSubj(b,b.acts[n].j)||"").match(/^#(\\d+)$/); if (m && ids.has(m[1])) return {dev:b.device, uid:ids.get(m[1]), id:m[1]}; } return null; })()`);
    if (hit){
      R(`sel = new Set(); frOpen(null)`); setType("bindings", hit.dev);
      const all = R("FR.rows.length");
      R(`closeModal(); sel = new Set([${q(hit.uid)}]); frOpen(null)`); setType("bindings", hit.dev);
      ck("C12 Controller bindings: only those aimed at the selected widget", radios().length === 2 && R("FR.scope") === "sel" && R("FR.rows.length") >= 1 && R("FR.rows.length") < all && J(`FR.rows.every(r=>r.subs.some(s=>s.split(',').some(t=>t.split(':')[0]=='#${hit.id}')))`), [R("FR.rows.length"), all, hit]);
    } else skip("C12 controller bindings", "no controller binding aims at a widget of the project"); }
});
function midiCh(u){ return J(`midiDecode(${q(acts(u)[0].p.Message)})`).ch; }

/* ===== D. copy one action, paste below ===== */
section("D", () => {
  reset();
  const u = take(2), col = J("RT.colors.map(c=>String(c.id))");
  const a = make("Color Mute", "color_specific"); a.subj = "Group #" + col[0]; const b = make("Play/Stop", "clip_all"), c2 = make("Play/Stop", "clip_this_gesture");
  put(u[0], [a]); put(u[1], [b, c2]);
  let c = open([u[0]]);
  const h = html();
  ck("D1 Copy and Paste stand next to Duplicate, Paste is greyed until something is copied", R("ACLIP") === null && /data-op="dup"[^>]*>⧉<\/button><button data-acopy="0"[^>]*>Copy<\/button><button data-apaste="0"[^>]*disabled>Paste<\/button>/.test(h), h.slice(h.indexOf('data-op="dup"'), h.indexOf('data-op="dup"') + 300));
  fire(el(c, e => "data-acopy" in e.attrs), {});
  ck("D2 Copy puts the one action on the action clipboard", J("ACLIP.bindings.length") === 1 && J("ACLIP.bindings[0].a.length") === 1);
  c = open([u[1]]);
  const u0 = R("undoS.length");
  fire(el(c, e => e.dataset.apaste === "0"), {});
  if (R("!!SP")){ R("spPasteCommit(SP.uids.map(x=>({uid:x, binds:SP.clip.bindings})), SP.mode, SP.clip, [], {}); SP=null"); }
  ck("D3 Paste on another widget: directly below the first action, one undo step", st(acts(u[1]).map(x => x.act)) === st([b.act, a.act, c2.act]) && R("undoS.length") === u0 + 1, acts(u[1]).map(x => x.act));
  R("undo()"); ck("D4 one Ctrl+Z takes it back", acts(u[1]).length === 2);
  /* the color / bus question of Paste all appears the same way: an action that follows the home of its widget */
  R("ACLIP = null");
  const home = J(`RT.colors.find(c=>(mo(c.id)||{}).sends&&mo(c.id).sends.length)`);
  if (home && col.length > 1){
    const s = make("Color Adjust Parameter", "color_specific"); s.subj = "Group #" + home.id; s.p = {Action: 1, Parameter: "Send 1", Constant: -6};
    put(u[0], [s]); c = open([u[0]]); fire(el(c, e => "data-acopy" in e.attrs), {});
    R(`ACLIP.home = ${q(String(home.id))}; spGuessHome = it=>({id:${q(col.find(x => x !== String(home.id)))}, why:'test'})`);
    open([u[1]]); c = cards[1]; fire(el(c, e => e.dataset.apaste === "1"), {});
    ck("D5 the paste question appears as for Paste all, without the mode choice", R("!!SP") && R("SP.clip.at") === 2 && /display:none">Mode:/.test(String(pg.els.spm._h)), String((pg.els.spm || {})._h).slice(0, 200));
    if (R("!!SP")){ R("spFinish()"); }
    ck("D6 ... and after it the action stands below the chosen one", acts(u[1]).length === 3 && acts(u[1])[2].act === s.act, acts(u[1]).map(x => x.act));
  } else skip("D5-D6 paste question", "no color with a send");
});

/* ===== E. Copy color / Paste color ===== */
section("E", () => {
  reset(); R("CCLIP = null");
  const menu = u => { const M = []; R("document.getElementById('menu')"); pg.els.menu.appendChild = d => { M.push(d); return d; }; R(`openMenu(itemByUid(${q(u)}), {preventDefault(){}, clientX:1, clientY:1})`); return M; };
  const item = (M, t) => M.find(d => d.textContent === t);
  const wc = u => R(`colorFor(itemByUid(${q(u)})).toLowerCase()`), gid = u => R(`String(trackGid(itemByUid(${q(u)})))`), gcol = g => R(`String(mo(${q(g)}).color).toLowerCase()`);
  const w = widgets.map(x => x.u);
  const a = w[0], b = w.find(u => wc(u) !== wc(a)), c = w.find(u => u !== b && wc(u) !== wc(a));
  let M = menu(a);
  ck("E1 the right-click menu has Copy color and a greyed Paste color", !!item(M, "Copy color") && !!item(M, "Paste color") && item(M, "Paste color").className === "off" && !item(M, "Paste color").onclick);
  item(M, "Copy color").onclick();
  const u0 = R("undoS.length");
  R(`sel = new Set(${q([b, c])})`); M = menu(b); item(M, "Paste color").onclick();
  ck("E2 widget to widgets: all selected get the color, one undo step", wc(b) === wc(a) && wc(c) === wc(a) && R("undoS.length") === u0 + 1 && /2 changed, 0 not changed/.test(pg.toast()), [wc(a), wc(b), wc(c), pg.toast()]);
  expect.colors.push({uid: b, value: wc(b), label: "widget color"}, {uid: c, value: wc(c), label: "widget color 2"});
  const edits = J("E.edits"); R("undo()");
  ck("E3 one Ctrl+Z takes it back", wc(b) !== wc(a) && wc(c) !== wc(a));
  R(`sel = new Set(${q([c])})`); M = menu(b); item(M, "Paste color").onclick();
  ck("E4 a widget outside the selection: only that one", wc(b) === wc(a) && wc(c) !== wc(a));
  R("undo()");
  if (!clips.length){ skip("E5-E9 clips", "no clip in the project"); return; }
  const k1 = clips[0].u, k2 = clips.find(k => gid(k.u) !== gid(k1) && gcol(gid(k.u)) !== gcol(gid(k1)));
  if (!k2){ skip("E5-E9 clips", "all clips have one color"); return; }
  M = menu(k1); item(M, "Copy color").onclick();
  R(`sel = new Set(${q([k2.u, b])})`); M = menu(k2.u); item(M, "Paste color").onclick();
  ck("E5 clip to clip: the Loopy Color; clip to widget: the clip's visible color", gid(k2.u) === gid(k1) && wc(b) === wc(k1), [gid(k1), gid(k2.u), wc(k1), wc(b)]);
  expect.colors[0].value = wc(b); expect.colors.push({uid: k2.u, clip: true, value: gid(k2.u), label: "clip Loopy Color"});
  Object.assign(edits, J("E.edits"));
  R("E.edits = {}; undoS=[]");
  /* widget -> clip */
  const target = gid(k2.u);
  R(`setEdit(${q(c)}, {color:${q(gcol(gid(k1)))}})`);
  M = menu(c); item(M, "Copy color").onclick(); R(`tePasteColor([${q(k2.u)}])`);
  ck("E6 widget to clip with a Loopy Color of exactly that value: that Color", gcol(gid(k2.u)) === gcol(gid(k1)) && gid(k2.u) !== target, [gid(k2.u), gcol(gid(k2.u))]);
  R("E.edits = {}; undoS=[]");
  R(`setEdit(${q(c)}, {color:'#010203'})`);
  M = menu(c); item(M, "Copy color").onclick();
  const n0 = R("undoS.length");
  R(`tePasteColor([${q(k2.u)}])`);
  ck("E7 no Loopy Color of that value: the clip stays, the toast says so, no undo step", gid(k2.u) === target && R("undoS.length") === n0 && /0 changed, 1 not changed/.test(pg.toast()) && /no Loopy Color/.test(pg.toast()), pg.toast());
  R(`tePasteColor([${q(k2.u)}, ${q(b)}])`);
  ck("E8 mixed selection: each by its rule, the toast counts both", wc(b) === "#010203" && gid(k2.u) === target && /1 changed, 1 not changed/.test(pg.toast()), pg.toast());
  ck("E9 the action clipboard and the widget clipboard are untouched", R("WCLIP") === null);
  R(`E.edits = ${q(edits)}`);
});

if (outDir){
  R("E.drafts = {}; E.actions = {}");
  R(`E.drafts = ${q(keep)}`); R("teApplyAll({quiet:true})");
  fs.writeFileSync(path.join(outDir, "payload.json"), JSON.stringify(J("teBuildPayload()")));
  fs.writeFileSync(path.join(outDir, "expect.json"), JSON.stringify(expect));
}
ck("Z no runtime errors", pg.errs.length === 0, pg.errs);
process.exit(fails ? 1 : 0);
