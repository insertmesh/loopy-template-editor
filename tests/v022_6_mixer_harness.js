"use strict";
/* Page side of test_v022_6_mixer.py: effects on new strips, effects removed after a change, parameter problems after a plugin swap.
   node <this> <rendered page.html> <tests dir> <out dir> [reload <state.json>]
   Writes <out>/<name>.json = {payload, want} for the Python side, which saves it with the real writer and reads it back. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir, mode, stateFile] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
let g;
const R = s => g.R(s), Q = s => g.J(s);
function page(storage){
  g = load({dom: true, storage: storage || {}, fetch: async () => ({json: async () => ({ok: true})})});
  if (g.errs.length) ck("the page scripts run", false, g.errs.join(" | "));
  R(`globalThis.T = {ev: {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5},
    menu: fn => { const keep = mxMenu; let items = null; mxMenu = (e, t, L) => { items = L; }; try { fn(); } finally { mxMenu = keep; } return (items || []).filter(Array.isArray); },
    pick: (fn, label) => { const L = T.menu(fn).filter(x => x[0] === label); if (L.length !== 1) return "entries: " + L.length; if (!L[0][1]) return "off"; L[0][1](); return "ok"; },
    audio: () => mxOrder().map(String).filter(i => AUDIO_T.includes(mo(i).t) && !isDelMx(i)),
    rows: s => (mo(s).pre || []).concat(mo(s).post || []).map(String),
    withFx: () => T.audio().filter(s => MO[s] && T.rows(s).length),
    offAll: f => fxOwners(f).forEach(([s, w]) => mxRemoveEffect(s, w, f))};`);
}
function write(name, want){
  const r = Q(`(()=>{ const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), J({payload: r.P, want, storage: g.store}));
}
const gone = () => Q(`Object.values(allFlags()).flat().filter(f => f.k === "gonepar").flatMap(f => f.list.map(x => x.word))`);

if (mode === "reload"){   // the saved file, opened again: the problems are still listed
  const S = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  page(S.storage);
  const now = gone();
  S.want.listed.forEach(w => ck("after save and reload still listed: " + w.par, now.some(x => x.endsWith("· " + w.par)), J(now)));
  ck("after save and reload the tab counts them", R("probTotal()") >= S.want.listed.length, R("probTotal()"));
  process.exit(0);
}

/* ---- TE-204: effects on strips made in this draft ---- */
page();
if (!Q("T.withFx()").length){ console.log("SKIP no effect in this project"); }
else {
  const src = Q(`(()=>{ const s = T.withFx()[0]; const w = (mo(s).pre || []).length ? "pre" : "post"; return {s, w, f: String(mo(s)[w][0])}; })()`);
  const col = String(R(`mxAddColour("New col", "#ff8800", true); String(E.newColours[E.newColours.length - 1].uid)`));
  const bus = String(R(`String(mxAddBus("New bus", true))`));
  R(`mxAddEffect(${J(col)}, "post", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);
  ck("a new color takes an added effect", Q(`T.rows(${J(col)})`).length === 1, J(Q(`T.rows(${J(col)})`)));
  ck("copy an effect", R(`T.pick(() => fxMenu(T.ev, ${J(src.s)}, ${J(src.w)}, ${J(src.f)}), "Copy effect")`) === "ok");
  ck("the new color's strip menu offers Paste effect", R(`T.pick(() => stripMenu(T.ev, ${J(col)}), "Paste effect")`) === "ok");
  ck("the new color's effect row menu offers Paste effect", R(`T.pick(() => addMenu(T.ev, ${J(col)}, "pre"), "Paste effect")`) === "ok");
  R(`mxAddEffect(${J(col)}, "post", {share: ${J(src.f)}})`);
  R(`T.pick(() => stripMenu(T.ev, ${J(bus)}), "Paste effect")`);
  ck("the new color has all four effects", Q(`T.rows(${J(col)})`).length === 4, J(Q(`T.rows(${J(col)})`)));
  const n = Q(`T.rows(${J(col)})`).length, before = R("JSON.stringify(E)");
  R(`mxAddEffect(${J(col)}, "post", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);
  R(`mxRevert(T.rows(${J(col)}).slice(-1)[0])`);
  ck("taking a new effect's change back removes it from the new color", Q(`T.rows(${J(col)})`).length === n, J(Q(`T.rows(${J(col)})`)));
  const strips = [{title: "New col", n: 4}, {title: "New bus", n: 1}];
  const inp = String(R(`String(mxAddStrip("HardwareAudioSource"))`));
  R(`mxSet(${J(inp)}, {name: "New in"}); mxAddEffect(${J(inp)}, "pre", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);
  strips.push({title: "New in", n: 1});
  const inst = Q(`mxOrder().filter(s => MO[s] && mo(s).t === "PluginAudioSource")[0] || null`);
  if (inst){
    const dup = String(R(`String(teDuplicate([${J(String(inst))}], 1, false)[0])`)), had = Q(`T.rows(${J(dup)})`).length;
    R(`mxSet(${J(dup)}, {name: "New inst"}); mxAddEffect(${J(dup)}, "post", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);
    strips.push({title: "New inst", n: had + 1});
  }
  write("newstrips", {strips, gone: []});
}

/* ---- TE-205: changed, then removed from every strip ---- */
page();
{
  const fx = Q(`(()=>{ const seen = new Set(); return T.withFx().flatMap(T.rows).filter(f => MO[f] && !seen.has(f) && seen.add(f)); })()`);
  if (fx.length){
    const clean = R("JSON.stringify(E)"), used = [];
    const a = fx[0], b = fx[1], c = fx[2];
    R(`mxSet(${J(a)}, {on: !mo(${J(a)}).on})`); const toggled = R("JSON.stringify(E)");
    R(`T.offAll(${J(a)})`); g.answer(); used.push(a);
    ck("switched, then removed: it is on no strip and has no change row of its own", !Q(`fxOwners(${J(a)})`).length && !Q(`teRawChanges().map(c => String(c.uid))`).includes(a));
    R("undo()");
    ck("undo brings the effect back", Q(`fxOwners(${J(a)})`).length > 0);
    R(`T.offAll(${J(a)})`); g.answer();
    if (b){   // swapped, then removed
      const other = Q(`mxSwapOptions(${J(b)}).match(/value="([^"]+)"/g).map(x => x.slice(7, -1)).filter(x => x && x !== ${J(b)})[0] || null`);
      if (other){ R(`teReplaceFx([${J(b)}], ${J(other)})`); R(`T.offAll(${J(b)})`); g.answer(); used.push(b); }
    }
    if (c){   // moved (other row), then removed
      R(`(()=>{ const [s, w] = fxOwners(${J(c)})[0], to = w === "pre" ? "post" : "pre"; mxDropEffect(s, w, ${J(c)}, s, to, false); })()`);
      R(`T.offAll(${J(c)})`); g.answer(); used.push(c);
    }
    R(`mxAddEffect(T.withFx()[0] || T.audio()[0], "post", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);   // new, switched, removed
    R(`(()=>{ const f = Object.keys(E.mx.add).slice(-1)[0]; mxSet(f, {on: false}); T.offAll(f); })()`); g.answer();
    write("removed", {strips: [], gone: used});
  }
}
/* a send: level changed, then deleted */
page();
{
  const S = Q(`T.audio().filter(s => MO[s] && (mo(s).sends || []).length && mo(s).t !== "MasterOutputChannel").map(s => ({s, id: String(mo(s).sends[mo(s).sends.length - 1])}))[0] || null`);
  if (S){
    R(`mxSet(${J(S.id)}, {amount: 0.33}); mxRemoveSend(${J(S.s)}, ${J(S.id)})`);
    g.answer();
    write("send", {strips: [], gone: [S.id]});
  }
}

/* ---- TE-189: a swap leaves actions on parameters the new plugin does not have ---- */
page();
{
  const pick = Q(`(()=>{ for (let i = 0; i < D.pages.length; i++) for (const it of itemsOf(i)) for (const b of draftOf(it.uid)) for (const a of b.a){
    const m = String(a.subj || "").match(/^#(\\d+):([^,]+)$/); if (!m || teSendOf(m[2])) continue;
    const o = mo(m[1]); if (!o || o.t !== "Effect" || !teCompPars(o.comp).has(m[2])) continue;
    const src = Object.keys(MO).find(k => MO[k].t === "Effect" && !MO[k].noinfo && MO[k].comp !== o.comp && teCompPars(MO[k].comp).size && !teCompPars(MO[k].comp).has(m[2]));
    if (src) return {id: m[1], par: m[2], src, uid: it.uid};
  } return null; })()`);
  if (!pick) console.log("SKIP no action on an effect parameter in this project");
  else {
    const was = gone().length;
    ck("before the swap this target is not listed", !(Q(`teGonePars({subj: "#" + ${J(pick.id)} + ":" + ${J(pick.par)}}, "")`)).length);
    R(`teReplaceFx([${J(pick.id)}], ${J(pick.src)})`);
    const now = gone(), name = Q(`teGonePars({subj: "#" + ${J(pick.id)} + ":" + ${J(pick.par)}}, "").map(x => x.word.split(" · ").slice(-1)[0])`)[0];
    ck("after the swap the action is listed under Problems", now.length > was && !!name, J(now));
    ck("the widget has the problem with a way to jump to it", R(`problemsSection(itemByUid(${J(pick.uid)}))`).includes("ghostpick"));
    const tab = R(`(()=>{ const P = document.createElement("div"); probOpen.gonepar = true; renderProblems(P); return P.innerHTML; })()`);
    ck("the Problems tab lists it, with a link to the widget", tab.includes("Missing parameter") && tab.includes('data-fgo="' + pick.uid + '"'));
    const other = R(`(()=>{ const a = {act: "x", subj: "#" + ${J(pick.id)} + ":no-such-parameter"}; return teGonePars(a, "").length; })()`);
    ck("a parameter neither has is listed", other === 1);
    write("swap", {strips: [], gone: [], listed: [{par: name}]});
    R("undo()");
    ck("undo: the swap and its problem are gone", gone().length === was);
  }
}
/* parameters that share an id but not a name, and plugins nobody knows */
page();
{
  const r = Q(`(()=>{ const ids = Object.keys(MO).filter(k => MO[k].t === "Effect"), a = ids[0]; if (!a) return null;
    const comp = MO[a].comp; MX.pluginPars["Test:aufx:Othr"] = ["1", "mix"]; MX.pluginPars[comp] = (MX.pluginPars[comp] || []).concat(["1", "mix"]); teParCache.src = null;
    MO["9999901"] = Object.assign({}, MO[a], {comp: "Test:aufx:Othr"}); mxPut(a, {blobFrom: "9999901"});
    const out = {num: teGonePars({subj: "#" + a + ":1"}, "#" + a + ":1").length, same: teGonePars({subj: "#" + a + ":mix"}, "#" + a + ":mix").length};
    MO["9999901"].comp = "Nobody:aufx:Knws"; out.unknown = teGonePars({subj: "#" + a + ":zzz"}, "").length; delete MO["9999901"]; return out; })()`);
  if (r){
    ck("same number, name not known to be the same: listed", r.num === 1, J(r));
    ck("same name on both: not listed", r.same === 0, J(r));
    ck("a plugin with unknown parameters gives no entry", r.unknown === 0, J(r));
  }
}
