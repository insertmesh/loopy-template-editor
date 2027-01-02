"use strict";
/* test_v022_4_send_target.py: a send action keeps its bus when its strip is changed, on the real page.
   node <this> <page> <tests dir> edit|readback <io.json> */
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

/* strips with known send orders: new sends to three new buses, put after whatever the strip already sends to */
const [X, Y, Z] = ["T-X", "T-Y", "T-Z"].map(n => R(`mxAddBus(${q(n)}, true)`));
const addSends = (id, buses) => R(`commit(()=>mxPut(${q(id)}, {sends:(mo(${q(id)}).sends||[]).concat(${q(buses)}.map(b=>mxNew({t:"AudioBusSend", bus:b, pos:3, amount:0})))}))`);
const colorIds = J(`mxOrder().filter(id=>mo(id).t=="Group" && /^\\d+$/.test(id)).map(String)`);
const clips = J(`(RT.clips||[]).map(c=>({id:String(c.id), strip:String(teSendStrips({subj:"#"+c.id})[0])})).filter(c=>c.strip!=c.id)`);
const withClips = [...new Set(clips.map(c => c.strip))].filter(id => colorIds.includes(id));
const order = withClips.concat(colorIds.filter(id => !withClips.includes(id)));
const [A, B, C] = order;
ck("the project has three colors", !!C, order);
addSends(A, [X, Y, Z]); addSends(B, [Z, Y, X]); addSends(C, [Y]);
const [IN1, IN2] = [0, 1].map(() => R(`mxAddStrip("HardwareAudioSource")`));
addSends(IN1, [X, Y]); addSends(IN2, [Y, X]);
const [B1, B2] = ["T-P", "T-Q"].map(n => R(`mxAddBus(${q(n)}, true)`));
addSends(B1, [X, Y]); addSends(B2, [Y, X]);

const slot = (id, bus) => J(`(mo(${q(id)}).sends||[]).findIndex(s=>s && mo(s).bus==${q(bus)})+1`);
const send = (id, bus) => "Send " + slot(id, bus);
const rowId = (id, bus) => R(`String((mo(${q(id)}).sends||[])[${slot(id, bus) - 1}])`);
ck("the two colors have the bus on different slots", slot(A, X) !== slot(B, X), [slot(A, X), slot(B, X)]);
const G = id => "Group #" + id;
const act = (kind, subj, par) => ({n: 0, act: kind, t: "Sequential", p: {Action: 1, Constant: 0.5, Parameter: par}});
const mk = (kind, subj, par) => Object.assign(act(kind, subj, par), {subj});
const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button') o.push(it.uid); })); return o; })()`);
const put = a => { const u = free.shift(); R(`E.actions = E.actions || {}; E.actions[${q(u)}] = [{b:null, g:"Press", a:[${q(a)}]}]; E.drafts && delete E.drafts[${q(u)}];`); return u; };
const rows = [];
const keepRow = (u, label) => { R(`Object.assign(E.actions, E.drafts || {}); E.drafts = {};`); rows.push(Object.assign({uid: u, label}, stored(acts(u)[0]))); };

/* the card's own handlers: a stand-in card that holds the one control that is used */
const fire = (u, attr, data, value, on) => R(`(()=>{ const el = {dataset:${q(data)}, value:${q(value || "")}, checked:${on !== false}};
  const card = {querySelectorAll: s => s == "[${attr}]" ? [el] : [], querySelector: () => null};
  const upd = fn => commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(u)})); fn(L.find(b=>b.g=="Press")); E.drafts[${q(u)}] = L; });
  teCardWire(card, {multi:false, acts:[draftOf(${q(u)})[0].a[0]], pickKey:"k", page:0, edit: fn=>upd(b=>fn(b.a[0])), target: v=>upd(b=>{ teSetSubj(b.a[0], v); })});
  (el.onchange || el.onclick)(el); })()`);
const pick = (u, v) => fire(u, "data-subj", {}, v);
const swatch = (u, id) => fire(u, "data-col", {col: id});
const group = us => `spGroups(${q(us)}.map(itemByUid), "Press")[0]`;
const multi = (us, attr, data, value) => R(`(()=>{ mSelG = "Press"; const el = {dataset:${q(data)}, value:${q(value || "")}};
  const card = {querySelectorAll: s => s == "[${attr}]" ? [el] : [], querySelector: s => s == "[${attr}]" ? el : null};
  teMultiWire(card, ${group(us)}); (el.onchange || el.onclick)(el); })()`);
const is = (label, u, subj, par) => { const a = acts(u)[0]; ck(label, a.subj === subj && a.p.Parameter === par && a.p.Constant === 0.5 && a.p.Action === 1, [stored(a), subj, par]); };
const page = fs.readFileSync(pageFile, "utf8");
ck("the card's target list goes through the helper", page.includes("target: v=>upd(b=>{ teSetSubj(b.a[i], v); })"));

/* color to color: the list and the swatch; one undo step */
let u = put(mk("Group Parameter", G(A), send(A, X)));
const before = stored(acts(u)[0]);
pick(u, G(B)); is("list: color to color keeps the bus", u, G(B), send(B, X));
R("undo()"); ck("one undo brings target and send back", eq(stored(acts(u)[0]), before), [stored(acts(u)[0]), before]);
swatch(u, B); is("swatch: color to color keeps the bus", u, G(B), send(B, X));
keepRow(u, "color");

u = put(mk("Group Parameter", G(A) + ":AUDIO", send(A, Z) + "#" + rowId(A, Z)));
swatch(u, B); is("audio part and a stored send row number: same bus, no row number of the old strip", u, G(B) + ":AUDIO", send(B, Z));
keepRow(u, "audio part");
u = put(mk("Group Parameter", G(A), send(A, X) + "#" + rowId(A, X)));
fire(u, "data-part", {}, ":AUDIO"); is("the same strip keeps its stored send as it is", u, G(A) + ":AUDIO", send(A, X) + "#" + rowId(A, X));

/* no send to that bus */
u = put(mk("Group Parameter", G(A), send(A, X)));
swatch(u, C); is("a strip without that bus: the send is empty", u, G(C), "");
ck("empty: the folded line says so, not Volume", J(`teActSum(${q(acts(u)[0])})`).includes("(no parameter)"), J(`teActSum(${q(acts(u)[0])})`));
const opts = J(`teOptFields(${q(acts(u)[0])}, resolveR(${q(acts(u)[0])}), "Press").rows.join("")`);
const list = (opts.match(/<select data-ow="Parameter"[\s\S]*?<\/select>/) || [""])[0];
ck("empty: the Parameter list shows none and offers the strip's sends", /<option value="&quot;&quot;" selected>none<\/option>/.test(list) && list.includes("Send " + slot(C, Y)), list);
ck("empty: listed under Problems like a missing plugin parameter", J(`(allFlags()[${q(u)}]||[]).some(f=>f.k=="ghost" && f.list.some(x=>x.nopar))`));
R(`commit(()=>{ E.drafts=E.drafts||{}; const L=clone(draftOf(${q(u)})); teOptWrite(L[0].a[0], "Parameter", "j", {value:${q(q("Send " + slot(C, Y)))}}); E.drafts[${q(u)}]=L; })`);
is("empty: picked again from the same list", u, G(C), send(C, Y));
R("undo()");
keepRow(u, "empty");

/* inputs and buses */
u = put(mk("Audio Source Parameter", "#" + IN1, send(IN1, X)));
pick(u, "#" + IN2); is("input to input keeps the bus", u, "#" + IN2, send(IN2, X));
u = put(mk("Audio Bus Parameter", "#" + B1, send(B1, Y)));
pick(u, "#" + B2); is("bus to bus keeps the bus", u, "#" + B2, send(B2, Y));

/* other parameters */
u = put(mk("Group Parameter", G(A), "Volume"));
swatch(u, C); is("Volume stays", u, G(C), "Volume");

/* several widgets: each keeps its own bus */
const trio = () => [X, Y, Z].map(b => put(mk("Group Parameter", G(A), send(A, b))));
[["set for all", us => multi(us, "data-mt", {}, G(B))], ["swatch", us => multi(us, "data-col", {col: B})], ["list", us => multi(us, "data-subj", {}, G(B))]].forEach(([name, run]) => {
  const us = trio(); run(us);
  [X, Y, Z].forEach((b, i) => is("several, " + name + ": action " + (i + 1) + " keeps its bus", us[i], G(B), send(B, b)));
  R("undo()"); ck("several, " + name + ": one undo", us.every(x => acts(x)[0].subj === G(A)), us.map(x => acts(x)[0].subj));
});
let us = trio(); multi(us, "data-col", {col: C});
ck("several, a strip with one of the buses: that one keeps it, the others are empty", eq(us.map(x => acts(x)[0].p.Parameter), ["", send(C, Y), ""]), us.map(x => acts(x)[0].p.Parameter));

/* a clip sends through its color */
const ca = clips.find(c => c.strip === A), ca2 = clips.find(c => c.strip === A && ca && c.id !== ca.id), cb = clips.find(c => c.strip === B);
if (ca && cb){
  u = put(mk("Track Parameter", "#" + ca.id, send(A, X)));
  if (ca2){ fire(u, "data-clip", {clip: ca2.id}); is("a second clip of the same color: nothing changes", u, "#" + ca.id + ",#" + ca2.id, send(A, X)); R("undo()"); }
  fire(u, "data-clip", {clip: cb.id}); is("a second clip whose color has the bus on another slot: empty", u, "#" + ca.id + ",#" + cb.id, "");
  u = put(mk("Track Parameter", "#" + ca.id + ",#" + cb.id, send(A, X)));
  fire(u, "data-clip", {clip: cb.id}, "", false); is("taking a target away changes nothing", u, "#" + ca.id, send(A, X));
  u = put(mk("Track Parameter", "#" + ca.id, send(A, X)));
  pick(u, "#" + cb.id); is("clip to clip of another color keeps the bus", u, "#" + cb.id, send(B, X));
} else skip("clip target", "no clips in two of the colors");

/* a target kind change, and "Change kind" of several widgets */
u = put(mk("Group Parameter", G(A), send(A, X)));
R(`commit(()=>{ E.drafts=E.drafts||{}; const L=clone(draftOf(${q(u)})); const a=L[0].a[0], was=teSendWas(a); a.subj="All Tracks"; teSendFollow(a, was); E.drafts[${q(u)}]=L; })`);
is("a target without a fixed strip keeps the number", u, "All Tracks", send(A, X));

/* a plugin-style row that stores the send in the target */
ck("send in the target, other strip", R(`teKeepPar(${q(A)}, ${q(send(A, X))}, ${q(B)})`) === send(B, X));
ck("send in the target, strip without the bus", R(`teKeepPar(${q(A)}, ${q(send(A, X))}, ${q(C)})`) === "");

/* paste onto a widget of another color (smart paste) */
const remap = (a, rule) => J(`(()=>{ mxSendRule=${q(rule)}; const r = spRemapAction(${q(a)}, ${q(A)}, ${q(B)}, {}); mxSendRule="A"; return r.a; })()`);
ck("paste, follow the bus: color", eq(stored(remap(mk("Group Parameter", G(A), send(A, X)), "B")), stored(mk("Group Parameter", G(B), send(B, X)))));
ck("paste, keep slot numbers: as chosen", remap(mk("Group Parameter", G(A), send(A, X)), "A").p.Parameter === send(A, X));
ck("paste, follow the bus: send in the target", remap(mk("Audio Bus Parameter", "#" + A + ":" + send(A, X), "x"), "B").subj === "#" + B + ":" + send(B, X));
if (ca){ const r = remap(mk("Track Parameter", "#" + ca.id, send(A, X)), "B");
  ck("paste, follow the bus: a clip", r.subj === "#" + ca.id || r.p.Parameter === send(B, X), stored(r)); }

/* Fix all: a strip that is gone has no known bus, so the send is picked, never matched by its number */
const val = (olds, repl, name) => R(`(()=>{ FX = {repl:${q(repl)}, pmap:{}}; const v = fxLineVal({k:"p|x", name:${q(name)}, src:"p", olds:${q(olds)}}); FX = null; return v; })()`);
ck("Fix all: old strip unknown: nothing is chosen", val(["#999999"], "#" + B, send(A, X)) === "", val(["#999999"], "#" + B, send(A, X)));
ck("Fix all: old strip known: the same bus", val(["#" + IN1], "#" + IN2, send(IN1, X)) === send(IN2, X), [val(["#" + IN1], "#" + IN2, send(IN1, X)), send(IN2, X)]);

/* "Replace with…": one of several targets is replaced */
const iu = (a, dead, repl) => J(`iuFix(${q(a)}, [{key:"o:${dead}", type:"subj", id:${q(dead)}, par:null}], {mode:"replace", by:{"o:${dead}":{repl:${q(repl)}, vals:{}}}})`);
ck("Replace with: one of two targets, the send stays on its bus", iu(mk("Audio Source Parameter", "#" + IN1 + ",#" + A, send(IN1, X)), A, "#" + IN1).p.Parameter === send(IN1, X));
ck("Replace with: one of two targets, slots differ: empty", iu(mk("Audio Source Parameter", "#" + IN1 + ",#999999", send(IN1, X)), "999999", "#" + IN2).p.Parameter === "");

const res = J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
ck("nothing the save can't write", !res.missed.length, res.missed);
fs.writeFileSync(io, JSON.stringify({rows, payload: res.P}));
done();
