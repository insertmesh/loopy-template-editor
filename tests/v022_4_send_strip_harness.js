"use strict";
/* test_v022_4_send_strip.py: Find & replace, Type Target, Kind Send: "Target strip" (the strip a send is on) and "Send" (the bus), on the real page.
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
const stored = a => ({subj: a.subj, p: a.p || {}});
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v == "object" ? Object.keys(v).sort().reduce((o, k) => (o[k] = canon(v[k]), o), {}) : v;
const eq = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

if (mode === "readback"){
  const X = JSON.parse(fs.readFileSync(io, "utf8"));
  X.rows.forEach(x => { const a = acts(x.uid); ck("read back: " + x.label, a.length === 1 && eq(stored(a[0]), {subj: x.subj, p: x.p}), [a.map(stored), x]); });
  done();
}
R("mode='setup'");
/* the project's strips with their sends: [{id, t, buses: [bus id per slot]}] */
const S = J(`mxOrder().filter(id=>((mo(id)||{}).sends||[]).some(Boolean)).map(id=>({id:String(id), t:mo(id).t, buses:mo(id).sends.map(s=>s?frSendBus(s):"")}))`);
R(`frOpen(); FR.type="target"; FR.find="send"; FR.scope="project"; FR.f={}; frFind();`);
const found = J(`FR.rows.map(r=>({a:r.a, strip:r.m[0].strip}))`);
const of = (...t) => S.filter(s => t.includes(s.t));
const colors = of("Group"), busStrips = of("AudioBus", "MasterOutputChannel"), inputs = of("HardwareAudioSource"), instr = of("PluginAudioSource");
const slot = (s, bus) => s.buses.indexOf(bus) + 1;
const tok = s => (s.t == "Group" ? "Group #" : "#") + s.id;
/* two strips with a bus both send to; on different slots where the project has such a pair */
function pair(A, B){
  let any = null;
  for (const a of A) for (const b of B) for (const bus of a.buses){
    if (a.id == b.id || !bus || !b.buses.includes(bus)) continue;
    if (slot(a, bus) != slot(b, bus)) return {a, b, bus, differ: true};
    any = any || {a, b, bus, differ: false};
  }
  return any;
}
const template = s => { const f = found.find(x => (S.find(y => y.id == x.strip) || {}).t == s.t) || found[0]; return f.a; };
const send = (s, bus, over) => Object.assign(JSON.parse(q(template(s))), {subj: tok(s), p: Object.assign({}, template(s).p, {Parameter: "Send " + slot(s, bus)})}, over || {});
const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button') o.push(it.uid); })); return o; })()`);
const put = a => { const u = free.shift(); R(`E.actions = E.actions || {}; E.actions[${q(u)}] = [{b:null, g:"Press", a:[${q(a)}]}]; E.drafts && delete E.drafts[${q(u)}];`); return u; };
const rows = [];
const keep = () => R(`Object.assign(E.actions, E.drafts || {}); E.drafts = {};`);
const keepRow = (u, label) => rows.push(Object.assign({uid: u, label}, stored(acts(u)[0])));
function find(us, set){
  R(`frOpen(${q(us)}); FR.scope="sel"; FR.uids=${q(us)}; FR.type="target"; FR.find="send"; FR.f={}; FR.aopt=""; FR.aval=""; FR.repl=""; frNewValue(); ${set || ""} frFind();
     FR.tick = new Set(FR.rows.map((r,i)=>i)); FR.repOpen = true;`);
}
const choose = (strip, bus) => R(`FR.nstrip=${q(strip ? strip.id : "")}; FR.repl=${q(bus ? "bus:" + bus : "")};`);
const plan = () => J(`(()=>{ const P = frPlan(); return {ok:P.ok, n:P.n, say:P.say, by:FR.rows.map((r,i)=>(P.by[i]||{}).why || "")}; })()`);
const busName = b => R(`mxName(${q(b)})`), name = s => R(`mxName(${q(s.id)})`);
/* one action: pick, apply, compare with what is expected (a = the whole action before) */
function one(label, action, strip, bus, want){
  const u = put(action), before = acts(u)[0];
  find([u]); choose(strip, bus);
  const P = plan();
  ck(label + ": one row to change", R("FR.rows.length") === 1 && P.ok && P.n === 1, P);
  R("frApply()");
  const after = (acts(u) || [])[0], w = Object.assign({}, before, {subj: want.subj, p: Object.assign({}, before.p, want.p || {})});
  ck(label, eq(after, w), [stored(after), stored(w)]);
  R("undo()");
  ck(label + ": undo", eq(acts(u)[0], before), [stored(acts(u)[0]), stored(before)]);
  find([u]); choose(strip, bus); R("frApply()"); keep(); keepRow(u, label);
  return {u, P};
}
/* one action that has to stay, with this reason */
function stays(label, action, strip, bus, why){
  const u = put(action), before = acts(u)[0];
  find([u]); choose(strip, bus);
  const P = plan();
  ck(label + ": " + why, !P.ok && P.n === 0 && P.by.length === 1 && P.by[0] === why, P);
  R("frApply()");
  ck(label + ": nothing written", eq(acts(u)[0], before));
}

const C = pair(colors, colors), B = pair(busStrips, busStrips), IN = pair(inputs, instr), NI = pair(instr, inputs);
ck("the project has sends on colors", !!C && found.length > 0, S.length);
ck("color pair with another slot order", C && C.differ, C);
if (C){
  const r = one("color, strip only", send(C.a, C.bus), C.b, "", {subj: tok(C.b), p: {Parameter: "Send " + slot(C.b, C.bus)}});
  ck("sentence for a new strip", r.P.say === `${name(C.a)} send to ${busName(C.bus)} becomes ${name(C.b)} send to ${busName(C.bus)}, on 1 action`, r.P.say);
  const other = C.a.buses.find(b => b && b != C.bus && C.b.buses.includes(b));
  one("bus only", send(C.a, C.bus), null, other, {subj: tok(C.a), p: {Parameter: "Send " + slot(C.a, other)}});
  one("strip and bus", send(C.a, C.bus), C.b, other, {subj: tok(C.b), p: {Parameter: "Send " + slot(C.b, other)}});
  stays("strip it is on already", send(C.a, C.bus), C.a, "", "stays as it is");
  stays("both lists unchanged", send(C.a, C.bus), null, "", "");
  ck("both unchanged: Replace ticked is off", R(`frCanRepl()`) === false);
  /* ":AUDIO" stays on a color */
  one("color token with :AUDIO", send(C.a, C.bus, {subj: tok(C.a) + ":AUDIO"}), C.b, "", {subj: tok(C.b) + ":AUDIO", p: {Parameter: "Send " + slot(C.b, C.bus)}});
  /* a slot the strip does not have */
  const gone = send(C.a, C.bus); gone.p.Parameter = "Send 40";
  stays("send slot that is gone, strip only", gone, C.b, "", "no send 40");
  one("send slot that is gone, strip and bus", gone, C.b, C.bus, {subj: tok(C.b), p: {Parameter: "Send " + slot(C.b, C.bus)}});
  /* missing bus */
  let M = null;
  for (const a of colors) for (const b of colors) for (const bus of a.buses) if (!M && bus && a.id != b.id && !b.buses.includes(bus)) M = {a, b, bus};
  if (M) stays("new strip without that bus", send(M.a, M.bus), M.b, "", "no send to " + busName(M.bus)); else skip("missing bus", "every color has every bus");
  /* other kind */
  const o = busStrips.find(s => s.buses.includes(C.bus)) || busStrips[0];
  if (o) stays("color to bus", send(C.a, C.bus), o, "", "can't point at it"); else skip("other kind", "no bus with sends");

  /* several targets: each with its own send; only the ticked strip's send moves */
  const third = colors.find(s => s.id != C.a.id && s.id != C.b.id && s.buses.includes(C.bus));
  const part = s => tok(s) + ":Send " + slot(s, C.bus);
  if (third){
    const u = put(send(C.a, C.bus, {subj: part(C.a) + "," + part(third), p: {}}));
    find([u], `FR.f.tstrip=${q(name(C.a))};`); choose(C.b, ""); R("frApply()"); keep();
    ck("several targets: the matching send moves", acts(u)[0].subj === part(C.b) + "," + part(third), stored(acts(u)[0]));
    keepRow(u, "several targets");
  } else skip("several targets", "no third color");
  { const u = put(send(C.a, C.bus, {subj: part(C.a) + "," + part(C.b), p: {}}));
    find([u], `FR.f.tstrip=${q(name(C.a))};`); choose(C.b, "");
    const P = plan(); R("frApply()"); keep();
    ck("duplicate targets are removed", P.n === 1 && acts(u)[0].subj === part(C.b) && P.say.includes(name(C.b)), [stored(acts(u)[0]), P]);
    keepRow(u, "duplicate targets"); }

  /* a send reached through a clip */
  const clip = J(`(RT.clips||[]).map(c=>({id:String(c.id), strip:teSendStrips({subj:"#"+c.id})[0]})).find(c=>c.strip!=c.id && (teSendsOf(c.strip)||[]).some(Boolean)) || null`);
  if (clip){
    const cs = S.find(s => s.id == clip.strip), to = colors.find(s => s.id != cs.id && s.buses.includes(cs.buses.find(Boolean)));
    const bus = cs.buses.find(Boolean), bus2 = cs.buses.find(b => b && b != bus);
    const a = send(cs, bus, {subj: "#" + clip.id});
    stays("through a clip, strip only", a, to, "", "can't point at it");
    stays("through a clip, strip and bus", a, to, bus2, "can't point at it");
    one("through a clip, bus only", a, null, bus2, {subj: "#" + clip.id, p: {Parameter: "Send " + slot(cs, bus2)}});
    one("through a clip, its own color and another bus", a, cs, bus2, {subj: "#" + clip.id, p: {Parameter: "Send " + slot(cs, bus2)}});
  } else skip("clip target", "no clip with a color");
}
if (B) one("bus strip to bus strip", send(B.a, B.bus), B.b, "", {subj: tok(B.b), p: {Parameter: "Send " + slot(B.b, B.bus)}}); else skip("bus", "no two buses with sends");
if (IN) one("input to instrument", send(IN.a, IN.bus), IN.b, "", {subj: tok(IN.b), p: {Parameter: "Send " + slot(IN.b, IN.bus)}}); else skip("input to instrument", "no pair");
if (NI) one("instrument to input", send(NI.a, NI.bus), NI.b, "", {subj: tok(NI.b), p: {Parameter: "Send " + slot(NI.b, NI.bus)}}); else skip("instrument to input", "no pair");
ck("input and instrument with another slot order", !!(IN && IN.differ) || !!(NI && NI.differ), [IN, NI]);

/* several rows at once, every bus of one color: each keeps its bus */
if (C){
  const shared = C.a.buses.filter(b => b && C.b.buses.includes(b));
  const us = shared.map(b => put(send(C.a, b)));
  find(us); choose(C.b, ""); const P = plan(); R("frApply()"); keep();
  ck("one color, every bus: all move and keep their bus", P.n === shared.length && us.every((u, i) => acts(u)[0].subj === tok(C.b) && acts(u)[0].p.Parameter === "Send " + slot(C.b, shared[i])), [P, us.map(u => stored(acts(u)[0]))]);
  ck("sentence for many buses", P.say === `${shared.length} different sends become sends on ${name(C.b)}, on ${shared.length} actions`, P.say);
  us.forEach((u, i) => keepRow(u, "every bus " + i));

  /* the panel */
  const u = put(send(C.a, C.bus)); find([u]);
  const html = R("frRepHTML()"), list = (html.match(/<select data-tl="tg" id="frst"[\s\S]*?<\/select>/) || [""])[0];
  const offered = [...list.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  ck("panel: two lists, both unchanged, and the Color's part below them", html.includes(">Target strip</span>") && html.includes(">Send</span>") && /id="frpart"/.test(html) && (html.match(/- unchanged -/g) || []).length === 3, html.slice(0, 300));
  ck("Target strip: the color strips with sends, in mixer order, each once", eq(offered, colors.map(s => s.id)), [offered, colors.map(s => s.id)]);
  choose(C.b, ""); R(`frDraw(); frRepFill();`);
  ck("a fresh value clears both lists", R(`(frNewValue(), FR.nstrip)`) === "");
  choose(C.b, "");
  ck("Kind Any does not use the strip", R(`(()=>{ FR.find=FR_ANY; frFind(); FR.tick=new Set(FR.rows.map((r,i)=>i)); FR.repl=""; FR.nstrip=${q(C.b.id)}; return frPlan().ok; })()`) === false);
}

const res = J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
fs.writeFileSync(io, JSON.stringify({rows, payload: res.P}));
done();
