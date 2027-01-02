"use strict";
/* test_v022_5_find_replace.py: Find & replace, Type Target, on the real page.
   node <this> <page> <tests dir> pick|edit|readback <io.json> */
const fs = require("fs"), path = require("path");
const [pageFile, testDir, mode, io] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true, fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = s => pg.R(s), J = s => JSON.parse(R(`JSON.stringify(${s})`)), q = JSON.stringify;
let fails = 0;
const ck = (label, cond, extra) => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " " + JSON.stringify(extra === undefined ? "" : extra).slice(0, 900))); };
const skip = (label, why) => console.log("INFO skipped: " + label + ": " + why);
const done = () => { ck("no runtime errors", pg.errs.length === 0, pg.errs); process.exit(fails ? 1 : 0); };
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v == "object" ? Object.keys(v).sort().reduce((o, k) => (o[k] = canon(v[k]), o), {}) : v;
const eq = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
R("mode='setup'");
const hwOf = (key) => J(`(()=>{ const b = HW.find(b=>b.prof == ${q(key.prof)} && b.dev == ${q(key.dev)} && b.i == ${key.i}); return b ? b.acts.map(x=>({subj:x.subj, par:(x.params||{}).Parameter})) : null; })()`);

if (mode === "readback"){
  const X = JSON.parse(fs.readFileSync(io, "utf8"));
  const got = hwOf(X.key);
  ck("read back: the mapping with two targets has the new one and no send", !!got && got[0].subj === X.want && got[0].par === "", [got, X.want]);
  done();
}
if (mode === "pick"){   // what the python side writes into one controller mapping: an action on two audio sources with a send they share
  const pick = J(`(()=>{ const src = mxStrips("HardwareAudioSource").concat(mxStrips("PluginAudioSource")).map(String), has = (id, bus) => (teSendsOf(id) || []).findIndex(s => s && frSendBus(s) == bus);
    for (const a of src) for (let n = 1; n <= (teSendsOf(a) || []).length; n++){ const bus = teSendBusOf([a], n); if (!bus) continue;
      const b = src.find(x => x != a && teSendBusOf([x], n) == bus); if (!b) continue; const c = src.find(x => x != a && x != b); if (c) return {a:a, b:b, c:c, n:n, bus:bus}; }
    return null; })()`);
  const act = J(`(()=>{ const r = RA.find(x=>x.name == "Adjust Parameter (Audio Source)"); return {id:fileId(r), p:makeActionR(r).p}; })()`);
  const key = J(`(()=>{ const b = HW.find(b=>(b.acts||[]).length == 1); return b ? {prof:b.prof, dev:b.dev, i:b.i, trig:b.trig} : null; })()`);
  fs.writeFileSync(io, JSON.stringify({pick, act, key}));
  done();
}
const X = JSON.parse(fs.readFileSync(io, "utf8"));
const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button') o.push(it.uid); })); return o; })()`);
const put = (u, a) => R(`E.actions = E.actions || {}; E.actions[${q(u)}] = [{b:null, g:"Press", a:[${q(a)}]}]`);
const act = u => J(`(((draftOf(${q(u)})||[]).find(b=>b.g=="Press"))||{a:[]}).a[0] || null`);
const mk = (name, subj, p) => J(`(()=>{ const a = makeActionR(RA.find(x=>x.name == ${q(name)})); a.subj = ${q(subj)}; Object.assign(a.p, ${q(p || {})}); return a; })()`);
function find(us, set){
  R(`frOpen(${q(us)}); FR.scope="sel"; FR.uids=${q(us)}; FR.type="target"; FR.find=FR_ANY; FR.f={}; FR.aopt=""; FR.aval=""; FR.oval=null; FR.repl=""; frNewValue(); ${set || ""} frFind(); FR.tick = new Set(FR.rows.map((r,i)=>i)); FR.repOpen = true;`);
  return R("FR.rows.length");
}
const panel = () => R("frRepHTML()");
const offers = (html, id) => { const m = html.match(new RegExp('<select[^>]*id="' + id + '"[\\s\\S]*?</select>')); return m ? [...m[0].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map(x => [x[1], x[2]]) : []; };

/* 1. a plugin that is there more than once: every copy can be picked */
const groups = J(`rpGroups().named.map(g=>({name:g.name, ids:g.ids.map(String).filter(i=>RT.effects.some(e=>String(e.id)==i) && teParList(i).length)})).filter(g=>g.ids.length > 1)`);
if (groups.length){
  const [A, C] = groups[0].ids, pars = J(`teParList(${q(A)})`), name = J(`fxName(${q(A)})`), label = id => J(`fxName(${q(id)})+fxLetter(${q(id)})`);
  const par = pars.find(p => /dry.?wet/i.test(J(`teParName("#${A}", ${q(p)}) || ${q(p)}`))) || pars[0];
  for (const many of [1, 3]){
    const us = free.splice(0, many), a = mk("Adjust Effect Parameter", "#" + A + ":" + par);
    us.forEach(u => put(u, a));
    const tag = many == 1 ? "one action" : "many actions";
    const n = find(us, `FR.find="effect"; FR.f.tname={m:"is", t:${q(name)}};`);
    const o = offers(panel(), "frpr");
    ck(tag + ": each other copy is listed by its name, the one in use is not", n === many && o.some(x => x[0] === "#" + C && x[1] === label(C)) && !o.some(x => x[0] === "#" + A), [n, o.filter(x => x[0].startsWith("#")).slice(0, 8)]);
    const undo = R("undoS.length"), before = us.map(act);
    R(`FR.repl=${q("#" + C)}; frApply();`);
    ck(tag + ": the action points at the picked copy, the parameter stays", us.every(u => act(u).subj === "#" + C + ":" + par), [us.map(act), R("JSON.stringify(frPlan())").slice(0, 300)]);
    ck(tag + ": one undo step", R("undoS.length") === undo + 1, R("undoS.length") - undo);
    R("undo()");
    ck(tag + ": undo puts it back", eq(us.map(act), before), us.map(act));
  }
} else skip("several copies", "no plugin with two effects");

/* 2. one copy in the project, not on the strip */
const lone = J(`(()=>{ const G = rpGroups().named.map(g=>({key:g.key, ids:g.ids.map(String)})), all = RT.effects.map(e=>String(e.id));
  for (const g of G.filter(g=>g.ids.length == 1 && all.includes(g.ids[0]))) for (const e of all){ if (e == g.ids[0]) continue;
    const st = frOwners(e); if (st.length && st.every(frStripTakes) && !frOnStrips(st).includes(g.ids[0])) return {key:g.key, id:g.ids[0], old:e, strips:st}; }
  return null; })()`);
if (lone){
  for (const add of [false, true]){
    const u = free.shift(), tag = add ? "one copy, ticked" : "one copy, unticked", a = mk("Open Effect Interface", "#" + lone.old);
    put(u, a);
    find([u]);
    R(`FR.repl=${q("fx:" + lone.key)}; FR.addOk=${add};`);
    const chain = () => J(`${q(lone.strips)}.map(s=>(mo(s).pre||[]).concat(mo(s).post||[]).map(String))`), was = chain();
    ck(tag + ": the box to add it is shown", /id="fradd"/.test(panel()));
    ck(tag + ": can be replaced", R("frPlan().ok"), R("JSON.stringify(frPlan())"));
    R("frApply();");
    const now = chain(), got = act(u).subj;
    if (!add) ck(tag + ": points at that copy, no strip changes", got === "#" + lone.id && eq(now, was), [got, lone, now]);
    else ck(tag + ": the plugin is added to the strip and targeted", got !== "#" + lone.id && got !== a.subj && now.every((l, i) => l.length === was[i].length + 1 && l.includes(got.slice(1))), [got, was, now]);
    R("undo()");
  }
} else skip("one copy", "no plugin with one effect that another strip lacks");

/* 3. a deleted target: its send is not matched by the slot number */
const send = J(`(()=>{ for (const id of mxStrips("HardwareAudioSource").concat(mxStrips("PluginAudioSource")).map(String)) if (teSendBusOf([id], 2)) return {id:id}; return null; })()`);
if (send){
  const u = free.shift();
  put(u, mk("Adjust Parameter (Audio Source)", "#999999", {Parameter:"Send 2"}));
  find([u]);
  R(`FR.repl=${q("#" + send.id)};`);
  const s1 = offers(panel(), "frpr").some(x => x[0] === "#" + send.id);
  ck("deleted target: the send has to be picked", s1 && !R("frPlan().ok") && /pick a parameter/.test(R("JSON.stringify(frPlan())")), [s1, R("JSON.stringify(frPlan())")]);
  R(`FR.pmap = {"p|send 2":"Send 1"};`);
  ck("deleted target: the picked send is written", R("frPlan().ok") && J("frPlan().by[0].a.p.Parameter") === "Send 1", R("JSON.stringify(frPlan())"));
} else skip("deleted target", "no audio source with two sends");

/* 4. a controller profile: as "Switch to" on the card */
const profs = J("RT.profiles || []");
if (profs.length > 2){
  const u = free.shift(), a = mk("Select Controller Profile", profs[0], {List:[profs[0], profs[1]]});
  put(u, a); find([u]);
  R(`FR.repl=${q(profs[2])}; frApply();`);
  const want = J(`(()=>{ const a = ${q(a)}; teProfSet(a, {to:${q(profs[2])}}); return a; })()`);
  ck("profile: the list of profiles follows, as on the card", eq(act(u).p, want.p) && act(u).subj === want.subj, [act(u), want]);
} else skip("profile", "fewer than three profiles");

/* 5. the part of a Color */
const cols = J("RT.colors.map(c=>String(c.id))");
if (cols.length > 1){
  for (const [part, repl, want] of [["audio", "", "Group #" + cols[0] + ":AUDIO"], ["audio", "Group #" + cols[1], "Group #" + cols[1] + ":AUDIO"]]){
    const u = free.shift(); put(u, mk("Color Mute", "Group #" + cols[0])); find([u]);
    ck("Color part: the card's second list is offered", offers(panel(), "frpart").map(x => x[1]).join("|") === "- unchanged -|Audio + MIDI part|Audio part only", offers(panel(), "frpart"));
    R(`FR.repl=${q(repl)}; FR.part=${q(part)}; frApply();`);
    ck("Color part: " + (repl ? "with another Color" : "alone"), act(u).subj === want, [act(u).subj, want, R("JSON.stringify(frPlan())")]);
  }
} else skip("Color part", "fewer than two Colors");

/* 6. the fixed clips the card can set */
ck("Clip left / right / above / below are targets, named as on the card", eq(J(`frTargets().filter(x=>/^Track /.test(x.v)).map(x=>x.label)`), ["Clip left", "Clip right", "Clip above", "Clip below"]));

/* 7. Replace with… on a deleted strip: a mapping with two targets loses a send the new strip does not have */
if (X.pick && X.key){
  const {a, b, c, n, bus} = X.pick;
  const cur = hwOf(X.key);
  ck("the mapping with two targets was read", !!cur && cur[0].subj === "#" + a + ",#" + b && cur[0].par === "Send " + n, [cur, X.pick]);
  R(`(()=>{ const s = (teSendsOf(${q(c)}) || []).find(s => s && frSendBus(s) == ${q(bus)}); if (s) mxRemoveSend(${q(c)}, s); })(); teApplyAll({quiet:true}); IU.S=null`); pg.timers.splice(0).forEach(f => f());
  R(`mxDelete(${q(a)})`); pg.timers.splice(0).forEach(f => f());
  ck("deleting the strip asks first", !!J("!!IU.S"));
  R(`(()=>{ const S = IU.S; S.ch.mode="replace"; for (const th of S.things){ const K = iuKinds(S, th.key); if (!K.rows.length) continue; const c2 = S.ch.by[th.key] || (S.ch.by[th.key] = {repl:"", pmap:{}}); c2.repl = ${q("#" + c)};
      K.lines.forEach(L=>{ const k = iuKnown(S, c2.repl, L.src, L); if (k.length) c2.pmap[L.k] = k[0]; }); } IU.redraw(); })()`);
  const why = J("iuPlan(IU.S).why");
  ck("Replace with… can be filled in", why === "", why);
  R(`document.getElementById("iugo").onclick({target:{}, stopPropagation(){}}); teApplyAll({quiet:true})`); pg.timers.splice(0).forEach(f => f());
  fs.writeFileSync(io, JSON.stringify(Object.assign(X, {want: "#" + c + ",#" + b, payload: J("teBuildPayload()")})));
} else skip("mapping with two targets", "no two audio sources that share a send, or no mapping with one action");
done();
