"use strict";
/* Browser-free checks for tests/test_action_groups.py (node, stubbed DOM, no server, nothing written).
   usage: node action_groups_harness.js <lib dir> <page template.html> <data.js: "window.LP_DATA = ...; window.LP_ACTIONS = ...;">
   The page's own functions (action names, target lookup, midiDecode, makeActionR, copyActions, spPasteCommit, the commit/undo core) are
   cut out of the generated page by marker and run here on the REAL data of the project, so the checks use the real code.
   Prints one JSON object on the last line: {lines, bad, errors, ops}. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, pageFile, dataFile] = process.argv.slice(2);
const page = fs.readFileSync(pageFile, "utf8"), data = fs.readFileSync(dataFile, "utf8"), lib = f => fs.readFileSync(path.join(libDir, f), "utf8");
const cut = (a, b) => { const i = page.indexOf(a), j = page.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error("marker not found: " + a + " / " + b); return page.slice(i, j); };

const ctx = vm.createContext({console, JSON, Object, Array, Set, Map, Math, String, Number, Promise, setTimeout: () => 0, clearTimeout: () => 0, window: {}});
vm.runInContext(data, ctx);                                    // window.LP_DATA, window.LP_ACTIONS (with -Infinity, like the real page)
vm.runInContext(`
const D = window.LP_DATA, ACT = window.LP_ACTIONS;
const esc = s => String(s??"").replace("(no label)","").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let nameOf; const isGhost = s => /⚠/.test(nameOf(s));
const KINDNAME = {button:"Button", track:"Clip", slider:"Slider", text:"Text", buttongrid:"Button grid", steppeddial:"Stepped dial", xypad:"XY pad", clipslicer:"Clip slicer"};
const clone = o=>JSON.parse(JSON.stringify(o));
`, ctx);
vm.runInContext(cut("const KNOWN = ACT.known", "let undoS"), ctx, {filename: "page:isTested"});
vm.runInContext(cut("const RS = ACT.research", "/* gestures: what this widget type offers") + "\nnameOf = nameOfV3;", ctx, {filename: "page:targets"});
vm.runInContext(cut("/* gestures: what this widget type offers", "// manual trigger name") , ctx, {filename: "page:gestures"});
vm.runInContext(cut("function fileGesture(t)", "function gestureOptions"), ctx, {filename: "page:fileGesture"});
vm.runInContext(cut("const MIDI_T", "function paramRows"), ctx, {filename: "page:midi"});
vm.runInContext(cut("function makeActionR(r)", "function renderPageActions"), ctx, {filename: "page:makeAction"});
vm.runInContext(cut("function gesturesFor(it)", "function copyActions(it, g)"), ctx, {filename: "page:gesturesFor"});
vm.runInContext(cut("function copyActions(it, g)", "function updateClipChip"), ctx, {filename: "page:copyActions"});
vm.runInContext(cut("// one commit = mixer objects + drafts on every widget", "// copy remembers the source widget's home"), ctx, {filename: "page:spPasteCommit"});
/* the small core of the page: edits / drafts / undo (same code as the page, cut by marker) */
vm.runInContext(`
let E = {edits:{}, actions:{}, drafts:{}, added:[]}, undoS = [], redoS = [], toasts = [];
const BASE = D.pages.map((p,i)=>p.items.map((it,j)=>Object.assign({}, it, {uid:String(it.id ?? ("p"+i+"_"+j)), page:i})));
const BYUID = {}; BASE.forEach(a=>a.forEach(it=>BYUID[it.uid]=it));
function baseActs(uid){ return (ACT.byObj[uid]||[]).map(b=>({b:b.b, g:b.g, a:b.a})); }
function actsOf(uid){ return (E.actions&&E.actions[uid]) || baseActs(uid); }
function draftOf(uid){ return (E.drafts&&E.drafts[uid]) || actsOf(uid); }
function itemByUid(uid){ return BYUID[uid] || null; }
const snap = ()=>JSON.stringify(E);
function cleanEdits(){}
function afterChange(){}
function commit(fn){ undoS.push(snap()); redoS=[]; fn(); cleanEdits(); afterChange(); }
function undo(){ if(!undoS.length) return; redoS.push(snap()); E=JSON.parse(undoS.pop()); afterChange(); }
function setDraft(uid, fn){ commit(()=>{ E.drafts=E.drafts||{}; const L=clone(draftOf(uid)); fn(L); E.drafts[uid]=L; }); }
function toast(t, body){ toasts.push(t + " | " + (body||"")); }
function updateClipChip(){}
let openPick = null;
function spGuessHome(it){ return {id:null, why:""}; }
let untestedG = [], ACLIP = null;
function smartPaste(uids, mode, clip){ clip = clip || ACLIP; return spPasteCommit(uids.map(u=>({uid:u, binds:clip.bindings})), mode, clip, [], {}); }  // what the page does when the copy has no home to remap
`, ctx);
vm.runInContext(`var SENDS = {};   // strip id -> names of its sends, set by the checks below
function mo(id){ return SENDS[id] ? {sends: SENDS[id].map((n, i) => id + "_" + i)} : null; }
function sendLabel(sid){ const i = sid.lastIndexOf("_"); return SENDS[sid.slice(0, i)][+sid.slice(i + 1)]; }`, ctx);
vm.runInContext(lib("action_options_page.js"), ctx, {filename: "action_options_page.js"});
vm.runInContext(lib("action_collapse_page.js"), ctx, {filename: "action_collapse_page.js"});
const F = e => vm.runInContext(e, ctx);
const clone = o => JSON.parse(JSON.stringify(o));

const out = {lines: {}, bad: [], errors: [], ops: {}};
const badRe = /undefined|\[object|\bNaN\b|\bnull\b|[{}]|":/;
const add = (key, a) => { try { const t = F("teActSum")(a), h = F("teAsumHtml")(a);
    out.lines[key] = t; if (badRe.test(t) || badRe.test(h.replace(/style="[^"]*"/g, "").replace(/<[^>]*>/g, ""))) out.bad.push([key, t]); } catch (e) { out.errors.push(key + ": " + e.message); } };
/* every action in the project: all widgets, all gestures, the project-wide ones */
const seen = {};
const ACT = F("ACT");
for (const uid in ACT.byObj) ACT.byObj[uid].forEach(b => b.a.forEach(a => { const key = a.act + " | " + F("kindOf")(a, F("resolveR")(a)); add("file: " + key + " #" + (seen[key] = (seen[key] || 0) + 1), a); }));
ACT.page.forEach(x => add("page: " + x.a.act + " | " + x.trigger, x.a));
/* every action of the catalogue x every target kind it takes (fresh actions as the editor makes them) */
F("RA").forEach(r => { const a0 = F("makeActionR")(r);
  r.target_kinds.forEach(k => { const a = Object.assign({}, a0, {subj: F("defaultSubj")(k)}); add("catalogue: " + r.name + " [" + k + "]", a); }); });
/* a few made-up actions for the cases the project does not have: missing targets, several targets, no target, odd values */
const mk = (act, subj, p) => ({n: 1, act, subj, t: "Sequential", p: p || {}});
const R = F("RT");
const cl = R.clips.slice(0, 5).map(c => "#" + c.id).join(",");
add("made-up: Track Play/Stop 5 clips", mk("Track Play/Stop", cl));
add("made-up: Track Play/Stop 1 deleted clip", mk("Track Play/Stop", "#99999991"));
add("made-up: Track Play/Stop 3 deleted clips", mk("Track Play/Stop", "#99999991,#99999992,#99999993"));
add("made-up: Track Play/Stop 1 live + 2 deleted", mk("Track Play/Stop", R.clips[0] ? "#" + R.clips[0].id + ",#99999991,#99999992" : "#99999991"));
add("made-up: Group Mute deleted colour", mk("Group Mute", "Group #99999994"));
add("made-up: Group Parameter colour, Volume = -6", mk("Group Parameter", "Group #" + R.colors[0].id, {Action: 1, Parameter: "Volume", Constant: -6}));
add("made-up: Group Parameter nudge", mk("Group Parameter", "Group #" + R.colors[0].id, {Action: 2, Parameter: "Balance", Constant: 0.25}));
add("made-up: Group Parameter -Infinity", mk("Group Parameter", "Group #" + R.colors[0].id, {Action: 1, Parameter: "Volume", Constant: -Infinity}));
add("made-up: Group Parameter null value (a value JSON could not carry)", mk("Group Parameter", "Group #" + R.colors[0].id, {Action: 1, Parameter: "Volume", Constant: null}));
add("made-up: Audio Bus Mute deleted bus", mk("Audio Bus Mute", "#99999995"));
add("made-up: Enable/Disable Effect deleted effect", mk("Enable/Disable Effect", "#99999996"));
add("made-up: Adjust Effect Parameter 2 effects", mk("Adjust Effect Parameter", R.effects.slice(0, 2).map(e => "#" + e.id + ":mix").join(","), {Action: 1, Constant: 0.5}));
add("made-up: Adjust Effect Parameter deleted effect", mk("Adjust Effect Parameter", "#99999996:mix", {Action: 1, Constant: 0.5}));
add("made-up: Send MIDI Message to a MIDI target that is gone", mk("Send MIDI", "Endpoint:00000000::Gone", {Message: "bf0a40"}));
add("made-up: Send MIDI Message custom hex", mk("Send MIDI", R.midiOut[0] ? R.midiOut[0].subj : "", {Message: "9f3c7f", "Message Is Custom": true}));
add("made-up: Send MIDI Message program change", mk("Send MIDI", R.midiOut[0] ? R.midiOut[0].subj : "", {Message: "cf45"}));
add("made-up: Switch Control Profile 3 profiles", mk("Switch Control Profile", "A-One", {List: ["A-One", "B-Two", "C-Three"]}));
add("made-up: Switch Page to a deleted page", mk("Scene Activate", "#99999997"));
add("made-up: Trigger Widget on a deleted widget", mk("Trigger Widget", "#99999998", {"Widget Action": "Press"}));
add("made-up: unknown action name", mk("Some Future Action", "#99999999", {Foo: 1}));
add("made-up: no subject on an action that needs one", mk("Track Play/Stop", ""));
add("made-up: Track Merge, source is a deleted clip", mk("Track Merge", "Gesture Target", {Mode: 2, "Source Track": "#99999991"}));
add("made-up: Set Master Length 4", mk("Set Master Length", "", {Mode: 2, Value: 4}));
add("made-up: Adjust Tempo assign 120", mk("Set Tempo", "", {Action: 1, Constant: 120}));
add("made-up: Select preset list", mk("Select Effect Preset", R.effects[0] ? "#" + R.effects[0].id : "", {List: ["F:Warm", "U:Mine", "F:Bright"]}));
add("made-up: very long clip list", mk("Track Play/Stop", R.clips.map(c => "#" + c.id).join(",")));

/* ---------- directions, send names and option fields ---------- */
{ const c0 = String(R.colors[0].id), c1 = R.colors[1] ? String(R.colors[1].id) : null;
  F("SENDS")[c0] = ["Phones", "Hall", "Out A"]; if (c1) F("SENDS")[c1] = ["Phones", "Other"];
  const sum = a => F("teActSum")(a), opt = a => F("teOptFields")(a, F("resolveR")(a)), X = out.opt = {};
  const gp = (n, ids) => mk("Group Parameter", (ids || [c0]).map(i => "Group #" + i).join(","), {Parameter: "Send " + n});
  X.mute = [undefined, 1, 2, 3].map(t => sum(mk("Group Mute", "Group #" + c0, t === undefined ? {} : {Type: t})));
  X.send = sum(gp(3)); X.sendGone = sum(gp(9)); X.sendTwo = c1 ? sum(gp(2, [c0, c1])) : "Hall / Other";
  X.save = sum(mk("Group Parameter", "Group #" + c0, {Action: 4, Parameter: "Volume"})); X.restore = sum(mk("Group Parameter", "Group #" + c0, {Action: 5, Parameter: "Volume"}));
  X.sendField = opt(gp(3)).rows.join(""); X.muteField = opt(mk("Group Mute", "Group #" + c0, {Type: 2})).rows.join("");
  const w = (a, k, t, v) => { const ok = F("teOptWrite")(a, k, t, {value: v, checked: v === true}); return {ok, p: a.p, x: a.x}; };
  X.w = {set: w(mk("a", "", {Type: 1}), "Type", "j", "2"), del: w(mk("a", "", {Type: 1}), "Type", "j", ""), str: w(mk("a", "", {}), "Parameter", "j", '"Send 4"'),
    inf: w(mk("a", "", {Constant: null}), "Constant", "n", ""), num: w(mk("a", "", {Constant: null}), "Constant", "n", "0.5"), bad: w(mk("a", "", {Constant: 1}), "Constant", "n", "abc"),
    ramp: w(mk("a", "", {}), "Ramp Duration", "n", "2"), list: w(mk("a", "", {List: ["x"]}), "List", "list", "F:One\n\nU:Two "), range: w(Object.assign(mk("a", "", {}), {x: {"Value Range": [0, 1]}}), "1", "vr", "0.8")};
  X.err = []; const walk = a => { const r = F("resolveR")(a); try { const h = F("teOptionsHtml")(a, r); if (/undefined|\[object|NaN/.test(h)) X.err.push(a.act + ": odd text"); } catch (e) { X.err.push(a.act + ": " + e.message); } };
  for (const uid in ACT.byObj) ACT.byObj[uid].forEach(b => b.a.forEach(walk)); F("RA").forEach(r => walk(F("makeActionR")(r))); F("SENDS = {}"); }
/* ---------- group buttons, run with the page's real code on the real data ---------- */
const O = out.ops;
const ids = Object.keys(ACT.byObj).filter(u => F("itemByUid")(u));
const groups = [];
ids.forEach(u => F("draftOf")(u).forEach(b => { if (b.a.length >= 2) groups.push([u, b.g, b.a.length, b.b]); }));
// the first group that holds an action with -Infinity (the value JSON cannot carry), else the first group with 2+ actions
const hasInf = (u, g) => F("draftOf")(u).find(b => b.g === g).a.some(a => Object.values(a.p || {}).some(v => v === -Infinity));
const gi = groups.find(x => hasInf(x[0], x[1])) || groups[0], gp = groups.find(x => x[0] !== gi[0] && !hasInf(x[0], x[1])) || groups.find(x => x[0] !== gi[0]);
O.groups = groups.length; O.src = {uid: gi[0], g: gi[1], n: gi[2], hasInf: hasInf(gi[0], gi[1])}; O.dst = {uid: gp[0], g: gp[1], n: gp[2]};
const stubP = {querySelector: () => null, querySelectorAll: () => []};
F("var __P = " + JSON.stringify({}) + ";");
ctx.__stub = stubP;
const grp = (uid, g) => F("draftOf")(uid).find(b => b.g === g);
const snapOf = (uid) => JSON.stringify(F("draftOf")(uid));
const run = (uid, g, op) => F(`teGrpDo(__stub, ${JSON.stringify(uid)}, ${JSON.stringify(g)}, ${JSON.stringify(op)})`);
const undoN = () => F("undoS.length");

// Duplicate all
{ const [u, g] = gi, before = clone(grp(u, g).a), u0 = undoN(); run(u, g, "dup"); const a = grp(u, g).a;
  O.dup = {before: before.length, after: a.length, undoSteps: undoN() - u0, order: before.every((x, i) => x.act === a[i + before.length].act && x.subj === a[i + before.length].subj && x.t === a[i + before.length].t),
    firstKept: JSON.stringify(a.slice(0, before.length).map(x => x.act + x.subj)) === JSON.stringify(before.map(x => x.act + x.subj)), independent: a[0] !== a[before.length] && a[0].p !== a[before.length].p, marks: F("teColStore")()[u + "|" + g] ? 1 : 0,
    withSrc: a.slice(before.length).filter(x => Array.isArray(x.src)).length, draft: a};
  F("undo()"); O.dup.afterUndo = grp(u, g).a.length; }
// Copy all, then Paste all into another widget's group (different gesture) and into the same group
{ const [u, g] = gi, [u2, g2] = [gp[0], gp[1]]; const n0 = grp(u2, g2).a.length, c0 = clone(grp(u, g).a);
  run(u, g, "copy"); const clip = F("ACLIP");
  O.copy = {bindings: clip.bindings.length, g: clip.bindings[0].g, n: clip.bindings[0].a.length, independent: clip.bindings[0].a[0] !== grp(u, g).a[0], from: clip.from, withSrc: clip.bindings[0].a.filter(x => Array.isArray(x.src)).length};
  const info = F(`teGrpPasteInfo(${JSON.stringify(g2)})`); O.pasteInfo = {ok: info.ok, tip: info.tip};
  const u0 = undoN(); run(u2, g2, "paste"); const a2 = grp(u2, g2).a;
  O.paste = {before: n0, after: a2.length, undoSteps: undoN() - u0, appended: c0.every((x, i) => x.act === a2[n0 + i].act && x.subj === a2[n0 + i].subj), independent: a2[n0] !== clip.bindings[0].a[0] && a2[n0].p !== clip.bindings[0].a[0].p, draft: a2, uid: u2, g: g2,
    sourceUntouched: JSON.stringify(grp(u, g).a) === JSON.stringify(c0)};
  F("undo()"); O.paste.afterUndo = grp(u2, g2).a.length;
  // second paste of the same clipboard: appends again, still independent
  run(u2, g2, "paste"); run(u2, g2, "paste"); O.paste.twice = grp(u2, g2).a.length; F("undo()"); F("undo()");
  // the clipboard is shared with the page's own copy (whole widget copy: gestures of several kinds)
  const all = F("draftOf")(u); F(`copyActions(itemByUid(${JSON.stringify(u)}))`); const whole = F("ACLIP");
  const wi = F(`teGrpPasteInfo("__no_such_gesture__")`);
  O.wholeCopy = {bindings: whole.bindings.length, tipFor: wi.ok, tip: wi.tip, sameGesture: F(`teGrpPasteInfo(${JSON.stringify(g)})`).ok};
  // nothing copied: Paste all is disabled and says why
  F("ACLIP = null"); const none = F(`teGrpPasteInfo("Press")`); O.nothing = {ok: none.ok, tip: none.tip};
  const barNone = F(`teColBar(${JSON.stringify(u)}, ${JSON.stringify(g)}, 3)`); O.barNone = barNone;
  const barEmpty = F(`teColBar(${JSON.stringify(u)}, ${JSON.stringify(g)}, 0)`); O.barEmpty = barEmpty; }
// Remove all
{ const [u, g] = gi, n0 = grp(u, g).a.length, u0 = undoN(), blocks0 = F("draftOf")(u).length; run(u, g, "rm");
  O.rm = {before: n0, after: grp(u, g).a.length, gestureStays: F("draftOf")(u).length === blocks0, undoSteps: undoN() - u0, marks: Object.keys(F("teColStore")()).filter(k => k === u + "|" + g).length};
  F("undo()"); O.rm.afterUndo = grp(u, g).a.length; }
// the payload the page would send for the group ops (a draft applied = E.actions) is produced by the real commit core: hand the final drafts back
{ const [u, g] = gi; run(u, g, "dup"); O.payload = {uid: u, list: F("draftOf")(u)};
  F("undo()");
  const [u2, g2] = [gp[0], gp[1]]; run(gi[0], gi[1], "copy"); run(u2, g2, "paste"); O.payload2 = {uid: u2, list: F("draftOf")(u2)}; F("undo()");
  run(gi[0], gi[1], "rm"); O.payload3 = {uid: gi[0], g: gi[1], list: F("draftOf")(gi[0])}; F("undo()"); }
// the bar: disabled states
{ const bar = F("teColBar"), u = gi[0], g = gi[1];
  const dis = html => [...html.matchAll(/<button[^>]*data-(acall|agrp)="(\w+)"[^>]*?( disabled)?>/g)].map(m => m[1] + ":" + m[2] + (m[3] ? ":off" : ":on"));
  O.barStates = {n0: dis(bar(u, g, 0)), n1: dis(bar(u, g, 1)), n3: dis(bar(u, g, 3))};
  F("ACLIP = null"); O.barStatesNoClip = {n3: dis(bar(u, g, 3)), n0: dis(bar(u, g, 0))}; }
/* ---------- one action: Copy / Paste next to Duplicate (TE-158) ---------- */
{ const [u, g] = gi, [u2, g2] = [gp[0], gp[1]], P1 = O.one = {};
  ctx.__stub = {querySelector: () => null, querySelectorAll: () => []};
  F("ACLIP = null"); const off = F(`teActPasteBtn(${JSON.stringify(g)}, 0)`); P1.off = off;
  const s0 = clone(grp(u, g).a), d0 = clone(grp(u2, g2).a), k = s0.length - 1;
  const uc = undoN(); F(`teActCopy(__stub, ${JSON.stringify(u)}, ${JSON.stringify(g)}, ${k})`); const clip = F("ACLIP");
  P1.copy = {bindings: clip.bindings.length, n: clip.bindings[0].a.length, same: clip.bindings[0].a[0].act === s0[k].act && clip.bindings[0].a[0].subj === s0[k].subj, independent: clip.bindings[0].a[0] !== grp(u, g).a[k], src: Array.isArray(clip.bindings[0].a[0].src), noUndo: undoN() === uc};
  P1.on = F(`teActPasteBtn(${JSON.stringify(g2)}, 0)`);
  F(`teColSet(${JSON.stringify(u2)}, ${JSON.stringify(g2)}, 1, false)`);   // the 2nd action is expanded: its mark has to follow it
  const u0 = undoN(); F(`teActPaste(${JSON.stringify(u2)}, ${JSON.stringify(g2)}, 0)`); const a = grp(u2, g2).a;
  const key = x => JSON.stringify([x.act, x.subj, x.t]);
  P1.paste = {uid: u2, g: g2, below: a.length === d0.length + 1 && key(a[0]) === key(d0[0]) && key(a[1]) === key(s0[k]) && d0.slice(1).every((x, i) => key(a[i + 2]) === key(x)), steps: undoN() - u0,
    marks: grp(u2, g2).a.map((x, i) => i).filter(i => !F("teIsCol")(u2, g2, i)), sourceUntouched: JSON.stringify(grp(u, g).a) === JSON.stringify(s0), draft: a, list: clone(F("draftOf")(u2))};
  F("undo()"); P1.paste.afterUndo = grp(u2, g2).a.length === d0.length;
  F("teColStore()")[u2 + "|" + g2] = undefined;
  // Paste all takes the single action too: at the end, and into an emptied group
  run(u2, g2, "paste"); P1.pasteAll = grp(u2, g2).a.length === d0.length + 1 && key(grp(u2, g2).a[d0.length]) === key(s0[k]); F("undo()");
  run(u2, g2, "rm"); run(u2, g2, "paste"); P1.intoEmpty = grp(u2, g2).a.length === 1 && key(grp(u2, g2).a[0]) === key(s0[k]); F("undo()"); F("undo()");
  // a whole group on the clipboard goes below the action as a block
  run(u, g, "copy"); F(`teActPaste(${JSON.stringify(u2)}, ${JSON.stringify(g2)}, 0)`); const b = grp(u2, g2).a;
  P1.block = b.length === d0.length + s0.length && s0.every((x, i) => key(b[1 + i]) === key(x)); F("undo()"); }
out.toasts = F("toasts");
// -Infinity survives the page-side deep copy? (it does not: that is why the writer takes it back from the saved action)
out.cloneInf = JSON.stringify(JSON.parse(JSON.stringify({x: -Infinity})));
console.log(JSON.stringify(out, (k, v) => v === -Infinity ? "-Infinity" : v));
