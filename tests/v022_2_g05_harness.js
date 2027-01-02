"use strict";
/* Page side of test_v022_2_g05_mute_position.py (mute position, monitor, input gain, hidden of inputs and instruments are saved).
   usage: node v022_2_g05_harness.js <rendered page.html> <tests dir> <scenario | read> <out.json> [names.json]
   A scenario does what the menu / tab do (mxSet, mxAddStrip, teDuplicate) and writes the payload Save would send plus what the page shows.
   "read" writes what a freshly loaded page shows. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, mode, outFile] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true});
g.R(`globalThis.T = {
  strips: t => mxOrder().filter(i => mo(i) && mo(i).t === t && !isDelMx(i)),
  view: i => { const o = mo(i); return {muteAtInput: !!o.muteAtInput, monitor: !!o.monitor, inputGain: o.inputGain == null ? 1 : o.inputGain, hidden: mxHiddenOf(i)}; },
  flip: i => { const v = T.view(i); mxSet(i, {muteAtInput: !v.muteAtInput}); mxSet(i, {monitor: !v.monitor}); mxSet(i, {inputGain: v.inputGain === 0.5 ? 2 : 0.5}); mxSet(i, {hidden: !v.hidden}); },
  inst: () => { const src = T.strips("PluginAudioSource").find(i => MO[i]); if (!src) return null;
    let id; commit(() => { id = mxNew(Object.assign(JSON.parse(JSON.stringify(MO[src])), {pre: [], post: [], sends: [], targets: [], copyOf: src, au: ""}));
      const L = mxOrderEdit(); L.push(id); }); return id; }
};`);
const ids = g.J(`[].concat(T.strips("HardwareAudioSource"), T.strips("PluginAudioSource")).filter(i => MO[i])`);
const nameOf = i => g.R(`mxStored(${JSON.stringify(i)})`);
const J = v => JSON.stringify(v);
if (mode === "read"){
  fs.writeFileSync(outFile, JSON.stringify(g.J(`Object.fromEntries([].concat(T.strips("HardwareAudioSource"), T.strips("PluginAudioSource")).map(i => [i, Object.assign(T.view(i), {name: mxStored(i)})]))`)));
  process.exit(0);
}
const made = {};   // unique name -> page id of a new strip
const add = (name, id) => { g.R(`mxSet(${J(id)}, {name: ${J(name)}})`); made[name] = id; };
if (mode === "existing"){ ids.forEach(i => g.R(`T.flip(${J(i)})`)); }
if (mode === "several"){   // several strips in one step (one undo step), then the save
  g.R(`(() => { const L = ${J(ids)}, was = L.map(i => !!mo(i).muteAtInput); commit(() => L.forEach((i, k) => mxPut(i, {muteAtInput: !was[k]}))); })()`);
}
if (mode === "new"){
  const a = g.R(`mxAddStrip("HardwareAudioSource")`); add("G05 input default", a);
  const b = g.R(`mxAddStrip("HardwareAudioSource")`); add("G05 input off", b); g.R(`T.flip(${J(b)})`);
  const c = g.R(`mxAddStrip("HardwareAudioSource")`); add("G05 input back", c); g.R(`T.flip(${J(c)}); T.flip(${J(c)})`);
  const d = g.R(`T.inst()`);
  if (d){ add("G05 inst untouched", d);
    const e = g.R(`T.inst()`); add("G05 inst changed", e); g.R(`T.flip(${J(e)})`);
    const f = g.R(`T.inst()`); add("G05 inst back", f); g.R(`T.flip(${J(f)}); T.flip(${J(f)})`); }
}
if (mode === "dup"){   // duplicates of strips of the file and of new ones
  const take = [g.J(`T.strips("HardwareAudioSource").find(i => MO[i]) || null`), g.J(`T.strips("PluginAudioSource").find(i => MO[i]) || null`)].filter(Boolean);
  const n = g.R(`mxAddStrip("HardwareAudioSource")`); add("G05 new source", n); g.R(`T.flip(${J(n)})`);
  const m = g.R(`T.inst()`); if (m){ add("G05 new inst source", m); g.R(`T.flip(${J(m)})`); }
  take.forEach((i, k) => { g.R(`T.flip(${J(i)})`); add("G05 dup changed " + k, g.J(`teDuplicate([${J(i)}], 1, false)`)[0]);
    const later = g.J(`teDuplicate([${J(i)}], 1, false)`)[0]; add("G05 dup then flipped " + k, later); g.R(`T.flip(${J(later)})`); });
  add("G05 dup of new", g.J(`teDuplicate([${J(n)}], 1, false)`)[0]);
  if (m) add("G05 dup of new inst", g.J(`teDuplicate([${J(m)}], 1, false)`)[0]);
}
const want = {old: {}, made: {}};
ids.forEach(i => { want.old[i] = g.J(`T.view(${J(i)})`); });
Object.entries(made).forEach(([n, i]) => { want.made[n] = g.J(`T.view(${J(i)})`); });
const r = g.J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
fs.writeFileSync(outFile, JSON.stringify({payload: r.P, missed: r.missed, want, errs: g.errs}));
