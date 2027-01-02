"use strict";
/* test_v022_3_replace.py: Find & replace on several widgets, the options of brief 3, and the folded action line, on the real page.
   node <this> <page> <tests dir> replace|readback <io.json> */
const fs = require("fs"), path = require("path");
const [pageFile, testDir, mode, io] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true});
const R = s => pg.R(s), J = s => JSON.parse(R(`JSON.stringify(${s})`)), q = JSON.stringify;
let fails = 0;
const ck = (label, cond, extra) => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " " + JSON.stringify(extra === undefined ? "" : extra).slice(0, 900))); };
const skip = (label, why) => console.log("     skipped " + label + ": " + why);
const acts = u => J(`((draftOf(${q(u)}).find(b=>b.g=="Press"))||{a:[]}).a`);
const done = () => { ck("no runtime errors", pg.errs.length === 0, pg.errs); process.exit(fails ? 1 : 0); };
const stored = a => ({subj: a.subj, t: a.t, p: a.p || {}, x: a.x || null});
const same = (a, b) => JSON.stringify(a, Object.keys(a || {}).sort()) === JSON.stringify(b, Object.keys(b || {}).sort());
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v == "object" ? Object.keys(v).sort().reduce((o, k) => (o[k] = canon(v[k]), o), {}) : v;
const eq = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

if (mode === "readback"){
  const X = JSON.parse(fs.readFileSync(io, "utf8"));
  X.rows.forEach(x => { const a = acts(x.uid); ck("read back: " + x.label, a.length === 1 && a[0].subj === x.subj && Object.keys(x.p).every(k => eq(a[0].p[k], x.p[k])) && ["Delay", "Time Quantum"].every(k => eq((a[0].x || {})[k], (x.x || {})[k])), [a.map(stored), x]); });
  done();
}
R("mode='setup'");
const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button') o.push(it.uid); })); return o; })()`);
const rows = [];
const three = () => [free.shift(), free.shift(), free.shift()];
const put = (u, a) => R(`E.actions = E.actions || {}; E.actions[${q(u)}] = [{b:null, g:"Press", a:[${q(a)}]}]`);
const keep = () => R(`Object.assign(E.actions, E.drafts || {}); E.drafts = {};`);
const keepRows = (us, label) => us.forEach((u, i) => { const a = acts(u)[0]; rows.push(Object.assign({uid: u, label: label + " (widget " + (i + 1) + ")"}, stored(a))); });
const mk = (kinds, subj) => J(`(()=>{ const r = RA.find(x=>${q(kinds)}.every(k=>x.target_kinds.includes(k))); if (!r) return null; const a = makeActionR(r); a.subj = ${q(subj)}; return a; })()`);
/* open Find & replace on these widgets; set = the state to search with; the rows of widget 1 and 3 are ticked */
function find(us, set){
  R(`frOpen(${q(us)}); FR.scope="sel"; FR.uids=${q(us)}; FR.type="target"; FR.find=FR_ANY; FR.f={}; FR.aopt=""; FR.aval=""; FR.oval=null; FR.repl=""; FR.pmap={}; FR.nset={}; ${set} frFind();
     FR.tick = new Set(FR.rows.map((r,i)=>[r,i]).filter(([r])=>[${q(us[0])}, ${q(us[2])}].includes(r.uid)).map(([,i])=>i)); FR.repOpen = true;`);
  return R("FR.rows.length");
}
/* the replace: widgets 1 and 3 become what `want` says of their old state, widget 2 stays */
function apply(us, label, set, want){
  const before = us.map(u => stored(acts(u)[0])), n = find(us, set.search);
  R(set.repl + " frApply();"); keep();
  const after = us.map(u => stored(acts(u)[0]));
  ck(label + ": the three widgets are listed", n === 3, n);
  ck(label + ": the ticked rows change", [0, 2].every(i => eq(after[i], want(before[i]))), [after, want(before[0]), R("JSON.stringify(frPlan())").slice(0, 400)]);
  ck(label + ": the row that is not ticked stays", eq(after[1], before[1]), [before[1], after[1]]);
  keepRows(us, label);
}

/* 1. every kind of target */
const ids = {
  "Color group": ["colorgroup", ["color_specific"], J(`RT.colors.map(c=>"Group #"+c.id)`)],
  "effect": ["effect", ["effect"], J(`RT.effects.map(e=>"#"+e.id)`)],
  "input": ["input", ["audio_source"], J(`mxStrips("HardwareAudioSource").map(i=>"#"+i)`)],
  "instrument": ["instrument", ["audio_source"], J(`mxStrips("PluginAudioSource").map(i=>"#"+i)`)],
  "bus": ["bus", ["bus"], J(`RT.buses.map(b=>"#"+b.id)`)],
  "page": ["page", ["page"], J(`RT.pages.map(p=>"#"+p.id)`)],
  "widget": ["widget", ["widget"], J(`RT.widgets.map(w=>"#"+w.id)`)],
  "clip": ["clip", ["clip_specific"], J(`RT.clips.map(c=>"#"+c.id)`)],
};
for (const [label, [find_, kinds, L]] of Object.entries(ids)){
  const a = L.length > 1 && mk(kinds, L[0]);
  if (!a){ skip(label, "fewer than two in the project"); continue; }
  const us = three(); us.forEach(u => put(u, a));
  apply(us, label, {search: `FR.find=${q(find_)};`, repl: `FR.repl=${q(L[1])};`}, b => Object.assign({}, b, {subj: L[1]}));
}

/* 2. parameters of plugins */
const plug = J(`RT.effects.map(e=>({id:e.id, comp:mo(e.id).comp, list:teParList(e.id)})).filter(x=>x.list.length)`);
const two = plug.find(x => new Set(x.list.map(p => R(`fxParLabel(${q(p)}, ${q("#" + x.id)})`))).size > 1);
if (two){
  const [p1, p2] = two.list, word = R(`fxParLabel(${q(p2)}, ${q("#" + two.id)})`), a = mk(["effect_parameter"], "#" + two.id + ":" + p1);
  const us = three(); us.forEach(u => put(u, a));
  apply(us, "parameter", {search: `FR.find="effect"; FR.f.tname={m:"is", t:R_name}; FR.f.par={m:"is", t:R_word};`
      .replace("R_name", q(R(`fxName(${q(two.id)})`))).replace("R_word", q(R(`fxParLabel(${q(p1)}, ${q("#" + two.id)})`))), repl: `FR.repl=${q(word)};`},
    b => Object.assign({}, b, {subj: "#" + two.id + ":" + p2}));
} else skip("parameter", "no plugin with two parameters");
/* another plugin: the parameter is kept by name only, never by its number; one picked in the table is written */
const other = two && plug.find(x => x.comp !== two.comp && x.id !== two.id);
if (other){
  const [p1] = two.list, a = mk(["effect_parameter"], "#" + two.id + ":" + p1);
  const us = three(); us.forEach(u => put(u, a));
  const kept = R(`teKeepPar(${q(two.id)}, ${q(p1)}, ${q(other.id)})`), to = kept || other.list[0];
  find(us, `FR.find="effect";`);
  const auto = R(`FR.repl=${q("#" + other.id)}; frTgVal(fxLines(frFitRows(frTicked().map(x=>x.r)).filter(x=>x.par))[0])`);
  ck("another plugin: the parameter is matched as in the cards", auto === kept, [auto, kept]);
  apply(us, "another plugin", {search: `FR.find="effect";`, repl: `FR.repl=${q("#" + other.id)}; FR.pmap={}; const L0 = fxLines(frFitRows(frTicked().map(x=>x.r)).filter(x=>x.par))[0]; FR.pmap[L0.k]=${q(to)};`},
    b => Object.assign({}, b, {subj: "#" + other.id + ":" + to}));
} else skip("another plugin", "no second plugin");
const long = plug.find(x => x.list.length > 40);
if (long) ck("Find & replace and Fix all offer every parameter, not the first 40", J(`fxKnownParams(${q("#" + long.id)}, "subj", {name:"", olds:[]})`).length >= long.list.length, long.list.length);
else skip("full parameter list", "no plugin with more than 40");

/* 3. no invented "mix" or "0" */
const noMix = plug.find(x => !x.list.some(p => p.toLowerCase() == "mix") && !J(`frAllUids().some(u=>(draftOf(u)||[]).some(b=>b.a.some(a=>String(a.subj).includes(${q("#" + x.id + ":mix")}))))`));
if (noMix) ck("'mix' is not offered where the plugin has no such parameter", !J(`fxKnownParams(${q("#" + noMix.id)}, "subj", {name:"", olds:[]})`).some(p => p.toLowerCase() == "mix") && !J(`teParList(${q(noMix.id)})`).includes("mix"));
const fresh = J(`(()=>{ const a = makeActionR(RA.find(x=>x.target_kinds.includes("effect_parameter"))); return a; })()`);
ck("a new parameter action starts without a parameter", /^#\w+:$/.test(fresh.subj.split(",")[0]) && /:$/.test(J(`defaultSubj("effect_parameter")`)), fresh.subj);
{ const u = free.shift(); put(u, fresh);
  ck("it is listed under Problems", J(`(allFlags()[${q(u)}]||[]).some(f=>f.k=="ghost" && f.list.some(x=>x.nopar))`)); R(`delete E.actions[${q(u)}]`); }

/* 4. options: nothing stored yet, custom quantization */
{ const a = mk(["clip_specific"], J(`"#"+RT.clips[0].id`));
  delete a.x;
  const us = three(); us.forEach(u => put(u, a));
  const act = `FR.type="action"; FR.find=FR_ANY;`;
  find(us, act);
  const labels = J("frOptNames()");
  ck("Delay and quantization are offered when none is stored", labels.includes("Delay") && labels.includes("Quantization of the action"), labels);
  apply(us, "delay", {search: act + ` FR.aopt="Delay";`, repl: `FR.oval="3|0";`}, b => Object.assign({}, b, {x: Object.assign({}, b.x, {Delay: 3, "Delay Unit": 0})})); }
{ const r = J(`(()=>{ for (const r of RA){ const f = teOptFields(makeActionR(r), r, "Press"); const s = f.specs.find(s=>String(s.ctl[0].key).indexOf("@q|")==0 && s.ctl[0].opts.some(o=>o[1]=="Custom")); if (s && r.target_kinds.includes("clip_specific")) return {name:r.name, label:s.label, key:s.ctl[0].key.split("|")[1], bars:s.ctl[0].key.split("|")[2]}; } return null; })()`);
  if (r){
    const a = J(`(()=>{ const a = makeActionR(RA.find(x=>x.name==${q(r.name)})); a.subj = "#"+RT.clips[0].id; return a; })()`);
    const us = three(); us.forEach(u => put(u, a));
    const want = r.bars == "1" ? 3 : 3 * J("teBpb()");
    apply(us, "custom quantization", {search: `FR.type="action"; FR.find=FR_ANY; FR.aopt=${q(r.label)};`, repl: `FR.oval="Custom|3|bars";`}, b => Object.assign({}, b, {p: Object.assign({}, b.p, {[r.key]: want})}));
  } else skip("custom quantization", "no such option"); }

/* 5. Select Controller Profile: "Context" is no box, only a raw value */
{ const c = J(`(()=>{ const r = RA.find(x=>fileId(x)=="Switch Control Profile"), a = makeActionR(r); a.p.Context = 1; return {labels: teOptFields(a, r, "Press").specs.map(s=>s.label), raw: teRawKeys(a, r, "Press")}; })()`);
  ck("Context has no box and is listed with the raw values", !c.labels.includes("Context") && c.raw.includes("Context"), c); }

/* 6. the folded line */
const line = a => R(`teActSum(${q(a)})`);
const dry = plug.find(x => x.list.length);
if (dry){
  const a = mk(["effect_parameter"], "#" + dry.id + ":" + dry.list[0]); a.p.Action = 1; a.p.Constant = 0; a.p["Ramp Duration"] = 2; a.p["Ramp Unit"] = 1; delete a.x;
  const want = "Assign " + R(`RT.effects.find(e=>e.id==${q(dry.id)}).name`) + ": " + R(`teParName(${q(dry.id)}, ${q(dry.list[0])}) || ${q(/^\d+$/.test(dry.list[0]) ? "parameter " + dry.list[0] : dry.list[0])}`) + " to 0, over 2 beats";
  ck("folded line: verb, target, value, ramp", line(a).replace(" (off)", "") === want, [line(a), want]);
}
{ const e = J(`RT.effects.find(e=>e.owner) || null`);
  if (e){ const a = mk(["effect"], "#" + e.id), h = R(`teAsumHtml(${q(a)})`), tip = (h.match(/title="([^"]*)"/) || [])[1] || "";
    ck("folded line: where the effect sits is in the tooltip only", / \[on /.test(tip) && !line(a).includes(" on "), [line(a), tip]); } }
{ const c = J("RT.colors[0]"), a = mk(["color_specific"], "Group #" + c.id); const t = line(a);
  ck("folded line: no word 'Color' before the color", t.includes(" " + c.name) && !t.includes("Color " + c.name) && !t.includes(" · " + c.name), t);
  ck("folded line: the swatch stays", R(`teAsumHtml(${q(a)})`).includes('<i class="sq"')); }
{ const a = J(`(()=>{ const a = makeActionR(RA.find(x=>fileId(x)=="Send MIDI")); a.p.Message = "903c7f"; a.p["Message Is Custom"] = false; a.subj = (frMidDests().find(e=>e.subj && !e.why)||{}).subj || ""; return a; })()`);
  ck("folded line: a MIDI message in words", line(a).indexOf("Send C4 (Note 60)") === 0, line(a)); }

const res = J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
fs.writeFileSync(io, JSON.stringify({rows, payload: res.P}));
done();
