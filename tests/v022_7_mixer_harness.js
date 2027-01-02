"use strict";
/* Page side of test_v022_7_mixer.py: settings and sends of strips made in the same draft (color, bus, instrument from "Add to the mixer").
   node <this> <rendered page.html> <tests dir> <out dir>
   Writes <out>/<name>.json = {payload, want} for the Python side, which saves it with the real writer and reads it back. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
let g;
const R = s => g.R(s), Q = s => g.J(s);
function page(){
  g = load({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
  if (g.errs.length) ck("the page scripts run", false, g.errs.join(" | "));
  R(`globalThis.T = {ev: {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5},
    menu: fn => { const keep = mxMenu, f = mxMenuFilter; let items = null; mxMenu = (e, t, L) => { items = L; }; mxMenuFilter = () => {}; try { fn(); } finally { mxMenu = keep; mxMenuFilter = f; } return (items || []).filter(Array.isArray); },
    pick: (fn, label) => { const L = T.menu(fn).filter(x => x[0].trim() === label); if (!L.length || !L[0][1]) return "no entry: " + label; L[0][1](); return "ok"; },
    panel: id => { mxM = {kind: null, keys: []}; mxSel = id; mxSub = null; const P = document.createElement("div"); renderMixPanel(P); return P; },
    sub: (id, sid) => { mxM = {kind: null, keys: []}; mxSel = id; mxSub = {kind: "send", id: sid, strip: id}; const P = document.createElement("div"); renderMixPanel(P); return P; },
    multi: keys => { mxM = {kind: keys[0].split("|")[0], keys}; const P = document.createElement("div"); multiPanel(P); return P; },
    set: (P, q, v) => { const el = P.querySelector(q); el.onchange({target: {value: String(v), checked: !!v}}); },
    sk: id => "strip|" + id + "|" + id + "|",
    sends: id => (mo(id).sends || []).map(s => ({bus: mxName(mo(s).bus), amount: mo(s).amount || 0, pos: mo(s).pos}))};`);
}
const shown = id => Q(`(()=>{ const o = mo(${J(id)}); return {title: mo(${J(id)}).name, gain: o.gain, balance: o.balance || 0, muted: !!o.muted, solo: !!o.solo,
  volume: o.t === "Group" ? o.volume : null, monitor: o.t === "PluginAudioSource" ? !!o.monitor : null, sends: T.sends(${J(id)}), fx: (o.pre || []).length + (o.post || []).length}; })()`);
function write(name, ids){
  const r = Q(`(()=>{ const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), J({payload: r.P, want: {strips: ids.map(shown)}}));
}
const close = (a, b) => Math.abs(a - b) < 1e-6;
const newColour = name => String(R(`mxAddColour(${J(name)}, "#ff8800", true); String(E.newColours[E.newColours.length - 1].uid)`));
const newBus = name => String(R(`String(mxAddBus(${J(name)}, true))`));
function newInstrument(name){
  const inst = Q(`MX.auv3Instruments.filter(([c]) => !teArchived("inst", c))[0] || null`);
  if (!inst) return null;
  const had = Q(`Object.keys((E.mx || {}).add || {})`);
  const how = R(`T.pick(() => document.getElementById("mxadd").onclick(T.ev), ${J(inst[1])})`);
  const id = Q(`Object.keys((E.mx || {}).add || {})`).find(k => !had.includes(k));
  ck("\"Add to the mixer\" makes an instrument strip", how === "ok" && !!id, how);
  R(`T.set(T.panel(${J(id)}), "#mxname", ${J(name)})`);
  return id;
}
const MAKE = {color: newColour, bus: newBus, instrument: newInstrument};

function part(name, fn){ try { fn(); } catch (err) { ck(name + ": ran to its end", false, String(err && err.stack || err)); } }
for (const kind of ["color", "bus", "instrument"]) part(kind + ", one strip", () => {
  /* ---- one strip: side panel, then its right-click menus ---- */
  page();
  {
    const bus = newBus("Send target one"), bus2 = newBus("Send target two");
    const id = MAKE[kind]("Panel " + kind);
    if (!id){ console.log("SKIP no instrument in this project"); return; }
    const t = kind + ", side panel: ";
    R(`T.set(T.panel(${J(id)}), "#mxgain", "-6")`);
    R(`T.set(T.panel(${J(id)}), "#mxbal", -0.4)`);
    R(`T.set(T.panel(${J(id)}), "#mxmute", true)`);
    R(`T.set(T.panel(${J(id)}), "#mxsolo", true)`);
    let s = shown(id);
    ck(t + "gain, balance, mute and solo are shown", s.gain < 0.9 && close(s.balance, -0.4) && s.muted && s.solo, J(s));
    const html = R(`T.panel(${J(id)}).innerHTML`);
    ck(t + "the panel shows mute and solo ticked", /id="mxmute" checked/.test(html) && /id="mxsolo" checked/.test(html));
    if (kind === "color"){ R(`T.set(T.panel(${J(id)}), "#mxvol", "-3")`); ck(t + "color volume is shown", shown(id).volume < 0.9, J(shown(id))); }
    /* sends: add from the panel's "+ Add send", level and position in the send's own panel */
    R(`T.pick(() => T.panel(${J(id)}).querySelector("#mxsadd").onclick(T.ev), "Send target one")`);
    ck(t + "a send can be added", shown(id).sends.length === 1, J(shown(id)));
    const sid = String(Q(`(mo(${J(id)}).sends || [])[0] || null`));
    R(`T.set(T.sub(${J(id)}, ${J(sid)}), "#ssamt", 40)`);
    R(`T.set(T.sub(${J(id)}, ${J(sid)}), "#sspos", 1)`);
    s = shown(id);
    ck(t + "send level and position are shown", s.sends.length === 1 && close(s.sends[0].amount, 0.4) && s.sends[0].pos === 1, J(s.sends));
    /* right-click menus */
    const m = kind + ", right-click: ";
    R(`T.pick(() => addMenu(T.ev, ${J(id)}, "sends"), "Send target two")`);
    const sid2 = String(Q(`(mo(${J(id)}).sends || [])[1] || null`));
    ck(m + "a second send can be added", shown(id).sends.length === 2, J(shown(id)));
    R(`T.pick(() => sendMenu(T.ev, ${J(id)}, ${J(sid2)}), "Before fader")`);
    R(`mxSet(${J(sid2)}, {amount: 1})`);   // double-click on the dial: full / off
    s = shown(id);
    ck(m + "send position and on/off are shown", s.sends.length === 2 && s.sends[1].pos === 1 && s.sends[1].amount === 1, J(s.sends));
    R(`T.pick(() => faderMenu(T.ev, ${J(id)}), "Reset to 0 dB")`);
    ck(m + "Reset to 0 dB is shown", shown(id).gain === 1, J(shown(id)));
    R("undo()");
    ck(m + "undo brings the fader back", shown(id).gain < 0.9, J(shown(id)));
    R(`mxAddEffect(${J(id)}, "post", {builtin: "Reverb", name: "Reverb", label: "Reverb"})`);
    /* undo and the x of the Changes list */
    const before = shown(id);
    R(`T.set(T.panel(${J(id)}), "#mxmute", false)`); R("undo()");
    ck(kind + ": undo of mute", J(shown(id)) === J(before), J(shown(id)));
    R(`T.pick(() => sendMenu(T.ev, ${J(id)}, ${J(sid2)}), "🗑 Delete send")`);
    ck(kind + ": a send can be deleted again", shown(id).sends.length === 1, J(shown(id).sends));
    R("undo()");
    ck(kind + ": undo of the delete", J(shown(id)) === J(before), J(shown(id)));
    R(`T.pick(() => addMenu(T.ev, ${J(bus)}, "sends"), "Send target two")`);
    R(`T.pick(() => addMenu(T.ev, ${J(id)}, "sends"), "＋ New bus")`);
    const extra = String(Q(`(mo(${J(id)}).sends || [])[2] || null`));
    const entry = Q(`teEntries(E).find(c => String(c.uid) === ${J(extra)}) || null`);
    ck(kind + ": the new send has its own line in Changes", !!entry);
    if (entry){ R(`commit(() => teRemoveData(E, ${J(entry)}))`); ck(kind + ": removing that line takes the send off the strip", Q(`mo(${J(id)}).sends`).length === 2 && !Q(`mo(${J(id)}).sends`).includes(extra), J(Q(`mo(${J(id)}).sends`))); }
    write(kind + "_one", [id, bus]);
  }
});
for (const kind of ["color", "bus", "instrument"]) part(kind + ", several strips", () => {
  /* ---- several selected strips: the side panel and their right-click menu ---- */
  page();
  {
    newBus("Send target one");
    const ids = [MAKE[kind]("Multi A " + kind), MAKE[kind]("Multi B " + kind)];
    if (ids.some(i => !i)){ console.log("SKIP no instrument in this project"); return; }
    const K = J(ids) + ".map(T.sk)", t = kind + ", several: ";
    R(`T.set(T.multi(${K}), "#mmgain", "-9")`);
    R(`T.set(T.multi(${K}), "#mmbal", 0.3)`);
    R(`mxM = {kind: "strip", keys: ${K}}; T.pick(() => multiMenu(T.ev, T.sk(${J(ids[0])})), "Mute all")`);
    R(`${J(ids)}.forEach(i => T.set(T.panel(i), "#mxsolo", true))`);
    R(`mxM = {kind: "strip", keys: ${K}}; T.pick(() => multiMenu(T.ev, T.sk(${J(ids[0])})), "Solo off")`);
    ck(t + "gain, balance, mute and solo off are shown", ids.every(i => { const s = shown(i); return s.gain < 0.9 && close(s.balance, 0.3) && s.muted && !s.solo; }), J(ids.map(shown)));
    R(`${J(ids)}.forEach(i => T.set(T.panel(i), "#mxsolo", true))`);
    R(`T.pick(() => T.multi(${K}).querySelector("#mmsend").onclick(T.ev), "→ Send target one")`);
    ck(t + "a send is added to each", ids.every(i => shown(i).sends.length === 1), J(ids.map(shown)));
    const SK = J(ids) + `.map(i => "send|" + i + "|" + mo(i).sends[0] + "|")`;
    if (ids.every(i => shown(i).sends.length)){
      R(`T.set(T.multi(${SK}), "#mmamt", 25)`);
      R(`T.set(T.multi(${SK}), "#mmpos", 0)`);
    }
    ck(t + "send level and position are shown", ids.every(i => { const s = shown(i).sends[0]; return s && close(s.amount, 0.25) && s.pos === 0; }), J(ids.map(i => shown(i).sends)));
    write(kind + "_several", ids);
  }
});
/* ---- added and left as it is: the file holds what the page shows (the row an instrument is copied from has its own values) ---- */
part("untouched", () => {
  page();
  const ids = ["color", "bus", "instrument"].map(k => MAKE[k]("Plain " + k)).filter(Boolean);
  write("untouched", ids);
});
/* ---- a send from a new color to a bus of the file; a change made after "Apply to draft"; undo of the whole thing ---- */
part("color, applied", () => {
  page();
  const bus = Q(`mxBuses().filter(b => MO[b])[0] || null`);
  const id = newColour("Applied color");
  if (bus){ R(`mxAddSend(${J(id)}, ${J(String(bus))}, true)`); ck("color: a send to a bus of the file is shown", shown(id).sends.length === 1, J(shown(id))); }
  R("teApplyAll({quiet: true})");
  R(`T.set(T.panel(${J(id)}), "#mxgain", "-6")`);
  ck("color: a fader change after \"Apply to draft\" counts as not applied", R("tePendingDiff().n") > 0);
  R("teApplyAll({quiet: true})");
  ck("color: the applied state holds the fader change", close(Q(`(E.ap.newColours || []).find(c => c.uid == ${J(id)}).gain`), shown(id).gain));
  write("color_applied", [id]);
  R("while (undoS.length) undo()");
  ck("color: undo takes the change, the send and the color away again", !Q(`(E.newColours || []).length`), J(Q("E.newColours")));
});
