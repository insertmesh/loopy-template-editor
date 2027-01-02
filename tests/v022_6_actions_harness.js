"use strict";
/* test_v022_6_actions.py: action options, fixed targets, sends that keep their bus (paste, another Color of a clip), on the real page.
   node <this> <page> <tests dir> edit|readback <io.json> */
const fs = require("fs"), path = require("path");
const [pageFile, testDir, mode, io] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true});
const R = s => pg.R(s), J = s => JSON.parse(R(`JSON.stringify(${s})`)), q = JSON.stringify;
let fails = 0;
const ck = (label, cond, extra) => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " " + JSON.stringify(extra === undefined ? "" : extra).slice(0, 900))); };
const acts = u => J(`((draftOf(${q(u)}).find(b=>b.g=="Press"))||{a:[]}).a`);
const done = () => { ck("no runtime errors", pg.errs.length === 0, pg.errs); process.exit(fails ? 1 : 0); };
const stored = a => ({subj: a.subj || "", p: a.p || {}});
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v == "object" ? Object.keys(v).sort().reduce((o, k) => (o[k] = canon(v[k]), o), {}) : v;
const eq = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

if (mode === "readback"){
  const X = JSON.parse(fs.readFileSync(io, "utf8"));
  X.rows.forEach(x => { const a = J(`actsOf(${q(x.uid)}).find(b=>b.g=="Press").a`); ck("read back: " + x.label, a.length === 1 && eq(stored(a[0]), {subj: x.subj, p: x.p}), [a.map(stored), x]); });
  done();
}
R("mode='setup'");
ck("send moves: follow the bus is the default", R("mxSendRule") === "B");

const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button' && it.id!=null) o.push(it.uid); })); return o; })()`);
const rows = [], file = [], touched = [];
const put = (a, uid) => { const u = uid || free.shift(); touched.push(u); R(`commit(()=>{ E.actions = E.actions || {}; E.actions[${q(u)}] = [{b:null, g:"Press", a:[${q(Object.assign({n: 0, t: "Sequential", p: {}}, a))}]}]; })`); return u; };
const keep = (u, label, want) => { R(`commit(()=>{ if (E.drafts[${q(u)}]){ E.actions[${q(u)}] = E.drafts[${q(u)}]; delete E.drafts[${q(u)}]; } })`); const s = stored(acts(u)[0]); rows.push(Object.assign({uid: u, label}, s)); file.push([u, label, s.subj, want || {}]); };

/* ---- options: the field of the card, written by the card's own writer ---- */
const name = n => J(`RA.find(r=>r.name==${q(n)})`);
const fields = u => J(`(()=>{ const a = draftOf(${q(u)})[0].a[0], f = teOptFields(a, resolveR(a), "Press"); return {labels: f.specs.map(s=>s.label), unknown: f.unknown, keys: f.specs.map(s=>s.ctl[0].key)}; })()`);
const write = (u, key, ty, value, on) => R(`commit(()=>{ const L = clone(draftOf(${q(u)})); teOptWrite(L[0].a[0], ${q(key)}, ${q(ty)}, {value:${q(value)}, checked:${!!on}}); E.drafts[${q(u)}] = L; })`);
const newAct = n => J(`(()=>{ const a = makeActionR(RA.find(r=>r.name==${q(n)})); a.p = {}; return a; })()`);
const P = u => acts(u)[0].p;

let u = put(newAct("Adjust Beats Per Bar"));
let f = fields(u);
ck("beats per bar: all three are editable", ["Action", "Value", "Update Tempo"].every(l => f.labels.includes(l)) && !f.unknown.length, f);
write(u, "Action", "j", "1"); write(u, "Constant", "int", "3"); write(u, "@def|Update Tempo|0", "b", "", true);
keep(u, "beats per bar", {Action: 1, Constant: 3, "Update Tempo": true});

u = put(newAct("Start New Project"));
f = fields(u);
ck("new project: no template path in the project = only on the iPad", f.unknown.includes("Template") || R("teTemplates().length") > 0, f);
write(u, "@def|Confirm|1", "b", "", false); ck("confirm off is stored", P(u).Confirm === false);
write(u, "@def|Confirm|1", "b", "", true); ck("confirm on = left out", !("Confirm" in P(u)), P(u));
write(u, "@def|Confirm|1", "b", "", false); write(u, "@def|Save First|0", "b", "", true);
keep(u, "new project", {Confirm: false, "Save First": true});
const tpl = "/private/var/mobile/Documents/Templates/My Template.lpproj";
R(`ACT.page.push({trigger:":x", a:{act:"New Project", p:{Template:${q(tpl)}}, subj:""}})`);
const u2 = put({act: "New Project", p: {Template: tpl}});
const u3 = put(newAct("Start New Project"));
f = J(`(()=>{ const a = draftOf(${q(u3)})[0].a[0]; return teOptFields(a, resolveR(a), "Press").specs.filter(s=>s.label=="Template").map(s=>s.ctl[0].opts.map(o=>o[1])); })()`);
ck("template: offered by file name once a project action uses the path", f.length === 1 && f[0].includes("My Template.lpproj"), f);
write(u3, "Template", "j", q(tpl)); keep(u3, "template", {Template: tpl}); keep(u2, "template kept", {Template: tpl});

u = put(newAct("Load Project"));
f = fields(u);
ck("load project: new options editable, Project only on the iPad", ["Confirm", "Save first", "Crossfade (s)", "Start Clock", "Copy Levels", "Effect Tails"].every(l => f.labels.includes(l)) && f.unknown.join() === "Project", f);
write(u, "Crossfade", "n", "2"); ck("crossfade above 0: no Effect Tails", !fields(u).labels.includes("Effect Tails"));
write(u, "@def|Start Clock|0", "b", "", true); write(u, "@def|Copy Levels|0", "b", "", true); write(u, "@def|Confirm|1", "b", "", false); write(u, "@def|Save First|0", "b", "", true);
keep(u, "load project", {Crossfade: 2, "Start Clock": true, "Copy Levels": true, Confirm: false, "Save First": true});

u = put(newAct("Toggle Sequence"));
write(u, "@def|Remember Playback Position|1", "b", "", false);
keep(u, "toggle sequence", {"Remember Playback Position": false});

u = put(newAct("Copy Page"));
ck("copy page: only Current stays on the iPad", fields(u).unknown.join() === "Source: Current", fields(u));

/* ---- targets ---- */
const colors = J(`mxOrder().filter(id=>mo(id).t=="Group" && /^\\d+$/.test(id)).map(String)`);
const pickKind = (uid, kind) => R(`commit(()=>{ const L = clone(draftOf(${q(uid)})); const el = {dataset:{}, value:${q(kind)}}; const card = {querySelectorAll: s => s == "[data-tk]" ? [el] : []};
  teCardWire(card, {multi:false, acts:[L[0].a[0]], pickKey:"k", page:0, edit: fn=>fn(L[0].a[0]), target: ()=>{}}); el.onchange(); E.drafts[${q(uid)}] = L; })`);
const want = {clip_last_tapped: "Last Tapped", clip_selected: "Selected Track", clip_next_empty: "Next Empty Track", color_next_selected: "Group Next Selected", color_last_selected: "Group Last Selected",
  color_of_selected_clip: "Group Of Selected Track", color_of_last_tapped_clip: "Group Of Last Tapped Track"};
Object.keys(want).forEach(k => {
  const uid = put({act: "Mute"}); pickKind(uid, k);
  const a = acts(uid)[0];
  ck("target " + k + ": set, shown and found again", a.subj === want[k] && R(`(()=>{ const a = draftOf(${q(uid)})[0].a[0]; return kindOf(a, resolveR(a)); })()`) === k, a);
  ck("Find & replace lists " + k, J(`frTargets().some(x=>x.v==${q(want[k])})`));
  keep(uid, "target " + k);
});
u = put({act: "Mute", subj: "Next Empty Track"});
const inColor = "Next Empty Track In Group Group #" + colors[0];
R(`commit(()=>{ E.drafts[${q(u)}] = clone(draftOf(${q(u)})); E.drafts[${q(u)}][0].a[0].subj = ${q(inColor)}; })`);
ck("next empty clip of one color: its own kind, shown by the color's name", R(`(()=>{ const a = draftOf(${q(u)})[0].a[0]; return kindOf(a, resolveR(a)); })()`) === "clip_next_empty" && /^Next empty clip \(Color /.test(R(`nameOfV3(${q(inColor)})`)) && J(`teTargetIds(${q(inColor)})`).join() === colors[0]);
keep(u, "next empty in color");
const prev = put({act: "Scene Copy", subj: "#" + R("RT.pages[0].id")}); pickKind(prev, "page_previous"); keep(prev, "copy page: previous page");
ck("copy page: previous page", acts(prev)[0].subj === "Previous Scene" && R(`nameOfV3("Previous Scene")`) === "Previous page", acts(prev));
const fit = (act, v) => R(`fxFitFn([{a:{act:${q(act)}, subj:"Gesture Target"}, total:1, old:"Gesture Target"}])(${q(v)})`);
ck("a target is offered only where the action lists it", fit("Mute", "Last Tapped") && !fit("Mute", "Previous Scene") && fit("Mute", "Next Empty Track"), [fit("Mute", "Last Tapped"), fit("Mute", "Previous Scene")]);

/* ---- sends ---- */
const [X, Y] = ["T-X", "T-Y"].map(n => R(`mxAddBus(${q(n)}, true)`));
const addSends = (id, buses) => R(`commit(()=>mxPut(${q(id)}, {sends:(mo(${q(id)}).sends||[]).concat(${q(buses)}.map(b=>mxNew({t:"AudioBusSend", bus:b, pos:3, amount:0})))}))`);
const clips = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='track' && it.id!=null && teClipColour(it.uid)) o.push({uid:it.uid, g:teClipColour(it.uid)}); })); return o; })()`);
const A = clips[0].g, ofA = clips.filter(c => c.g === A);
const [B, C] = colors.filter(c => c !== A);
ck("the project has three colors and two clips of one", !!C && ofA.length >= 2, [colors, ofA.length]);
addSends(A, [X, Y]); addSends(B, [Y, X]); addSends(C, [Y]);
const slot = (id, bus) => J(`(mo(${q(id)}).sends||[]).findIndex(s=>s && mo(s).bus==${q(bus)})+1`);
const send = (id, bus) => "Send " + slot(id, bus);
const mk = (subj, par) => ({act: "Track Parameter", subj, p: {Action: 1, Constant: 0.5, Parameter: par}});
const par = uid => acts(uid)[0].p.Parameter;
const [c1, c2] = ofA;

/* another Color: actions on and aimed at the clip */
put(mk("Gesture Target", send(A, X)), c1.uid);
const aim = put(mk("#" + c1.uid, send(A, X)));
const both = put(mk("#" + c1.uid + ",#" + c2.uid, send(A, X)));
const other = put(mk("Group #" + A, send(A, X)));
const color = (uids, gid) => R(`commit(()=>${q(uids)}.forEach(u=>setEdit(u, {gid:${q(gid)}, group:mxName(${q(gid)})})))`);
color([c1.uid, c2.uid], B);
ck("several clips at once: the action on the clip keeps its bus", par(c1.uid) === send(B, X), [par(c1.uid), send(B, X)]);
ck("the action aimed at it too", par(aim) === send(B, X) && par(both) === send(B, X), [par(aim), par(both)]);
ck("an action on the Color itself stays", par(other) === send(A, X), par(other));
R("undo()"); ck("one undo brings colors and sends back", par(c1.uid) === send(A, X) && par(aim) === send(A, X));
color([c1.uid, c2.uid], C);
ck("no send to the bus there: no parameter chosen", par(c1.uid) === "" && par(aim) === "", [par(c1.uid), par(aim)]);
R("undo()");
R(`CCLIP = {clip:true, gid:${q(B)}, color:String(mo(${q(B)}).color).toLowerCase()}; tePasteColor([${q(c1.uid)}, ${q(c2.uid)}]);`);
ck("Paste color: the sends keep their bus", par(c1.uid) === send(B, X) && par(both) === send(B, X), [par(c1.uid), par(both)]);

/* paste: actions of a clip of one Color onto a clip of another */
const c3 = clips.find(c => c.g !== A && c.g !== B) || clips.find(c => c.uid !== c1.uid && c.uid !== c2.uid);
color([c3.uid], A);
put(mk("Gesture Target", "Volume"), c3.uid);
R(`copyActions(itemByUid(${q(c1.uid)}))`);
R(`smartPaste([${q(c3.uid)}], "all")`);
const pasted = () => J(`draftOf(${q(c3.uid)}).find(b=>b.g=="Press").a`);
ck("paste onto a clip of another Color keeps the bus", pasted()[0].p.Parameter === send(A, X), [pasted(), send(A, X)]);
keep(c3.uid, "pasted on another color", {Parameter: send(A, X)});
keep(c1.uid, "clip with another color", {Parameter: send(B, X)});
keep(aim, "aimed at the clip", {Parameter: send(B, X)});

/* a deleted Color whose clips move */
const c4 = clips.find(c => ![c1.uid, c2.uid, c3.uid].includes(c.uid) && c.g !== B);
if (c4){
  color([c4.uid], A); put(mk("Gesture Target", send(A, Y)), c4.uid);
  const a4 = put(mk("#" + c4.uid, send(A, Y)));
  R(`IU.depth++; commit(()=>{ E.deletedGroups = [{id:${q(A)}, mode:"move", to:${q(B)}}]; }); IU.depth--;`);   // as confirmed in its dialog
  ck("deleted color, clips moved: the sends keep their bus", par(a4) === send(B, Y), [par(a4), send(B, Y)]);
  R("undo()");
} else ck("a fourth clip for the deleted color", false, clips.length);

const res = J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
ck("nothing the save can't write", !res.missed.length, res.missed);
fs.writeFileSync(io, JSON.stringify({rows, file, touched, payload: res.P}));
done();
