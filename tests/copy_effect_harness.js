"use strict";
/* Page side of test_copy_effect.py: "Copy effect" / "Paste effect" through the menus and the Mixer tab's buttons of the real page.
   node copy_effect_harness.js <rendered page.html> <tests dir> <out dir>
   Each scenario starts from a fresh page and writes <out>/<name>.json = {payload, want}; the Python side saves it and compares the rows. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
let g;
function page(){
  g = load({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
  g.R(`globalThis.T = {items: null,
    menu: fn => { const keep = mxMenu; T.items = null; mxMenu = (e, t, L) => { T.items = L; }; try { fn(); } finally { mxMenu = keep; } return (T.items || []).filter(Array.isArray); },
    pick: (fn, label) => { const L = T.menu(fn).filter(x => x[0] === label); if (L.length !== 1) return "entries: " + L.length; if (!L[0][1]) return "off"; L[0][1](); return "ok"; },
    labels: fn => T.menu(fn).map(x => x[0] + (x[1] ? "" : " (off)")).filter(x => /^(Copy|Paste) effects?( [(]off[)])?$/.test(x)),
    ev: {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5},
    audio: () => mxOrder().map(String).filter(i => AUDIO_T.includes(mo(i).t) && !isDelMx(i)),
    row: (s, w) => (mo(s)[w] || []).map(String),
    withFx: () => T.audio().filter(s => MO[s] && T.row(s, "pre").concat(T.row(s, "post")).length),
    slots: s => ["pre", "post"].flatMap(w => T.row(s, w).map(f => ({s, w, f}))),
    key: x => "fx|" + x.s + "|" + x.f + "|" + x.w
  };`);
}
const R = s => g.R(s), Q = s => g.J(s);
const row = (s, w) => Q(`T.row(${J(s)}, ${J(w)})`);
const fxMenuOf = x => `fxMenu(T.ev, ${J(x.s)}, ${J(x.w)}, ${J(x.f)})`;
const stripMenuOf = s => `stripMenu(T.ev, ${J(s)})`;
const addMenuOf = (s, w) => `addMenu(T.ev, ${J(s)}, ${J(w)})`;
const pick = (menu, label) => R(`T.pick(() => ${menu}, ${J(label)})`);
const labels = menu => Q(`T.labels(() => ${menu})`);
const select = slots => R(`mxM = {kind: "fx", keys: ${J(slots)}.map(T.key)}; mxSub = null;`);
const multiOf = x => `multiMenu(T.ev, T.key(${J(x)}))`;
const ref = (s, w) => { const n = R(`(E.mx && E.mx.add && E.mx.add[${J(s)}]) ? mxStored(${J(s)}) : ""`); return n ? {name: n, row: w} : {id: s, row: w}; };
function write(name, want, also){
  const r = Q(`(()=>{ const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), J({payload: r.P, want, also: also || []}));
}

page();
const S = Q("T.withFx()");
if (!S.length){ console.log("SKIP no effect in this project"); process.exit(0); }
/* ---- 1: one effect, from its own menu, onto a strip without it ---- */
{
  const src = Q(`T.slots(${J(S[0])})`)[0], bus = Q(`T.audio().filter(s => MO[s] && mo(s).t === "AudioBus" && s !== ${J(src.s)})[0] || T.audio().filter(s => MO[s] && s !== ${J(src.s)})[0]`);
  ck("nothing copied: the strip menu shows Paste effect switched off", J(labels(stripMenuOf(bus))) === J(["Paste effect (off)"]), labels(stripMenuOf(bus)));
  ck("nothing copied: the effect row's menu shows it switched off", J(labels(addMenuOf(bus, "post"))) === J(["Paste effect (off)"]), labels(addMenuOf(bus, "post")));
  ck("nothing copied: the effect's menu has Copy effect and a switched off Paste effect", J(labels(fxMenuOf(src))) === J(["Copy effect", "Paste effect (off)"]), labels(fxMenuOf(src)));
  const midi = Q(`mxOrder().filter(s => mo(s).t === "PluginMIDISource")[0] || null`);
  const before = R("JSON.stringify(E)"), own = [row(bus, "pre"), row(bus, "post")], was = row(src.s, src.w);
  ck("copy from the effect's menu", pick(fxMenuOf(src), "Copy effect") === "ok");
  ck("copying changes nothing", R("JSON.stringify(E)") === before);
  if (midi) ck("a strip that takes no effects has no such entry", labels(stripMenuOf(midi)).length === 0, labels(stripMenuOf(midi)));
  ck("paste from the strip menu", pick(stripMenuOf(bus), "Paste effect") === "ok");
  const now = row(bus, src.w), other = src.w === "pre" ? "post" : "pre";
  ck("the new effect stands at the end of the row it was copied from", now.length === own[src.w === "pre" ? 0 : 1].length + 1 && J(now.slice(0, -1)) === J(own[src.w === "pre" ? 0 : 1]) && J(row(bus, other)) === J(own[src.w === "pre" ? 1 : 0]), now);
  ck("it is a new effect object, the source row is as before", now[now.length - 1] !== src.f && J(row(src.s, src.w)) === J(was));
  const after = R("JSON.stringify(E)");
  R("undo()"); ck("one Ctrl+Z takes the pasted effect away", R("JSON.stringify(E)") === before);
  R("redo()"); ck("redo brings it back", R("JSON.stringify(E)") === after);
  write("one", [Object.assign(ref(bus, src.w), {like: [{fx: src.f}]})]);
}
/* ---- 2: every effect of the file at once (selection), onto two strips: own rows, own copies ---- */
{
  page();
  const all = Q(`(()=>{ const seen = new Set(); return T.withFx().flatMap(T.slots).filter(x => MO[x.f] && !seen.has(x.f) && seen.add(x.f)); })()`);
  const targets = Q(`[T.audio().filter(s => MO[s] && mo(s).t === "Group")[0], T.audio().filter(s => MO[s] && mo(s).t === "AudioBus")[0], T.audio().filter(s => MO[s])[0]].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 2)`);
  select(all.slice().reverse());
  if (all.length > 1) ck("several effects: Copy effects in the selection's menu", pick(multiOf(all[0]), "Copy effects") === "ok");
  else ck("one effect selected: copy", pick(fxMenuOf(all[0]), "Copy effect") === "ok");
  const word = all.length > 1 ? "Paste effects" : "Paste effect";
  R(`mxM = {kind: "strip", keys: ${J(targets)}.map(s => "strip|" + s + "|" + s + "|")}`);
  const own = targets.map(s => [row(s, "pre"), row(s, "post")]);
  ck("several strips: paste from their menu", pick(`multiMenu(T.ev, mxM.keys[0])`, word) === "ok");
  const made = targets.flatMap((s, i) => ["pre", "post"].flatMap((w, k) => row(s, w).slice(own[i][k].length)));
  ck("several strips: each got its own copy of every effect", made.length === all.length * targets.length && new Set(made).size === made.length, made.length + " for " + all.length + " x " + targets.length);
  write("all", targets.flatMap(s => ["pre", "post"].map(w => Object.assign(ref(s, w), {like: all.filter(x => x.w === w).map(x => ({fx: x.f}))}))));
}
/* ---- 3: into a row directly, one strip and several; Mixer tab buttons ---- */
{
  page();
  const slots = Q("T.withFx().flatMap(T.slots)");
  const a = slots.find(x => x.w === "pre") || slots[0], b = slots.find(x => x.w === "post" && x.f !== a.f) || slots.find(x => x.f !== a.f) || a;
  const order = Q(`${J([a, b])}.map((x, i) => ({x, i, at: mxOrder().map(String).indexOf(x.s) * 1000 + (x.w === "pre" ? 0 : 500) + T.row(x.s, x.w).indexOf(x.f)})).sort((p, q) => p.at - q.at).map(p => p.x)`).filter((x, i, L) => L.findIndex(y => y.f === x.f) === i);
  select([b, a]);
  const P = g.doc.getElementById("panel");
  R(`multiPanel(document.getElementById("panel"))`);
  const copy = P.querySelectorAll("[data-tecf]")[0], paste = P.querySelectorAll("[data-tepf]")[0];
  ck("selection panel: Copy effects and a switched off Paste effect", !!copy && !!paste && paste.disabled, [!!copy, !!paste]);
  copy.onclick();
  const targets = Q(`T.audio().filter(s => MO[s]).slice(-3)`);
  const own = targets.map(s => [row(s, "pre"), row(s, "post")]);
  ck("pre row menu of one strip: pastes into that row", pick(addMenuOf(targets[0], "pre"), order.length > 1 ? "Paste effects" : "Paste effect") === "ok");
  ck("post row menu of several strips: pastes into that row", pick(`addMenu(T.ev, ${J(targets.slice(1))}, "post")`, order.length > 1 ? "Paste effects" : "Paste effect") === "ok");
  ck("all of them are in the row that was clicked", row(targets[0], "pre").length === own[0][0].length + order.length && J(row(targets[0], "post")) === J(own[0][1])
    && targets.slice(1).every((s, i) => row(s, "post").length === own[i + 1][1].length + order.length && J(row(s, "pre")) === J(own[i + 1][0])));
  const like = order.map(x => ({fx: x.f}));
  const want = [Object.assign(ref(targets[0], "pre"), {like})].concat(targets.slice(1).map(s => Object.assign(ref(s, "post"), {like})));
  write("rows", want);
}
/* ---- 4: effects made in this draft, copied again from the copy; a new bus as target; the sidebar's strip and effect panel ---- */
{
  page();
  const A = Q(`T.audio().filter(s => MO[s] && mo(s).t === "AudioBus")[0] || T.audio().filter(s => MO[s])[0]`);
  const builtin = Q(`mxBuiltins()[0] || null`), auv3 = Q(`MX.auv3Effects[0] || null`), made = [];
  if (builtin) made.push(R(`mxAddEffect(${J(A)}, "pre", {builtin: ${J(builtin.name)}, label: ${J(builtin.label)}}, true)`));
  if (auv3) made.push(R(`mxAddEffect(${J(A)}, "pre", {name: ${J(auv3.name)}, comp: ${J(auv3.comp)}}, true)`));
  if (made.length){
    const slots = made.map(f => ({s: A, w: "pre", f}));
    select(slots);
    if (made.length > 1) ck("draft effects: Copy effects", pick(multiOf(slots[0]), "Copy effects") === "ok");
    else ck("draft effect: Copy effect", pick(fxMenuOf(slots[0]), "Copy effect") === "ok");
    R("mxM = {kind: null, keys: []}");
    const bus = R(`mxAddBus("Copy Target", true)`);
    const P = g.doc.getElementById("panel");
    R(`mxSel = ${J(bus)}; mxSub = null; renderMixPanel(document.getElementById("panel"))`);
    const btn = P.querySelectorAll("[data-tepf]");
    ck("strip panel: one Paste button, switched on", btn.length === 1 && !btn[0].disabled, btn.length);
    if (btn.length) btn[0].onclick();
    ck("draft effects: on the new bus", row(bus, "pre").length === made.length && !row(bus, "pre").some(f => made.includes(f)), row(bus, "pre"));
    /* the copy of a copy, through the effect panel */
    const first = row(bus, "pre")[0];
    R(`mxSel = ${J(bus)}; mxSub = {kind: "fx", id: ${J(first)}, where: "pre", strip: ${J(bus)}}; renderMixPanel(document.getElementById("panel"))`);
    const c = P.querySelectorAll("[data-tecf]"), p = P.querySelectorAll("[data-tepf]");
    ck("effect panel: one Copy effect and one Paste button", c.length === 1 && p.length === 1, [c.length, p.length]);
    if (c.length) c[0].onclick();
    R(`mxSub = {kind: "fx", id: ${J(first)}, where: "pre", strip: ${J(bus)}}; renderMixPanel(document.getElementById("panel"))`);
    const p2 = P.querySelectorAll("[data-tepf]")[0];
    if (p2) p2.onclick();
    ck("effect panel: its Paste button adds to the same strip and row", row(bus, "pre").length === made.length + 1, row(bus, "pre"));
    const like = made.map((f, i) => ({at: Object.assign(ref(A, "pre"), {pos: i - made.length})}));
    write("draft", [Object.assign(ref(bus, "pre"), {like: like.concat([like[0]])})], [A]);
  } else console.log("SKIP no effect can be added in this project");
}
/* ---- 5: the copied effect is changed, or deleted, before the paste: it comes as it was copied ---- */
{
  page();
  const src = Q("T.withFx().flatMap(T.slots)")[0], owners = Q(`fxOwners(${J(src.f)})`).map(([s]) => String(s));
  const bus = Q(`T.audio().filter(s => MO[s] && !${J(owners)}.includes(s))[0]`);
  pick(fxMenuOf(src), "Copy effect");
  R(`mxSet(${J(src.f)}, {on: !mo(${J(src.f)}).on})`);
  ck("paste after switching the copied one", pick(addMenuOf(bus, src.w), "Paste effect") === "ok");
  write("changed", [Object.assign(ref(bus, src.w), {like: [{fx: src.f}]})]);
}
{
  page();
  const src = Q("T.withFx().flatMap(T.slots)")[0], owners = Q(`fxOwners(${J(src.f)})`).map(([s, w]) => ({s: String(s), w}));
  const bus = Q(`T.audio().filter(s => MO[s] && !${J(owners.map(o => o.s))}.includes(s))[0]`);
  pick(fxMenuOf(src), "Copy effect");
  owners.forEach(o => { R(`mxRemoveEffect(${J(o.s)}, ${J(o.w)}, ${J(src.f)})`); g.answer(); });   // "still in use": remove the actions
  ck("the copied effect is on no strip any more", Q(`fxOwners(${J(src.f)})`).length === 0);
  ck("paste after deleting it", pick(addMenuOf(bus, src.w), "Paste effect") === "ok");
  write("deleted", [Object.assign(ref(bus, src.w), {like: [{fx: src.f}]})]);
}
/* ---- 6: a color made in this draft takes effects like any other (TE-204) ---- */
{
  page();
  pick(fxMenuOf(Q("T.withFx().flatMap(T.slots)")[0]), "Copy effect");
  const c = R(`mxAddColour(null, null, true)`);
  ck("a color made in this draft offers Paste effect", J(labels(stripMenuOf(String(c)))) === J(["Paste effect"]), labels(stripMenuOf(String(c))));
}
