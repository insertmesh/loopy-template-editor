/* Page side of test_v020_7_any_project.py: node v020_7_any_project_harness.js <page.html> <out.json> <cell number> [work|work]
   Writes {errs, view, work}: what the page shows of this project, and one save payload per piece of work. Objects are always chosen by
   place or name, never by number, so the same script does the same thing in a renumbered copy. */
"use strict";
const fs = require("fs"), path = require("path");
const {makeLoader} = require(path.join(__dirname, "page_stub.js"));
const [pageFile, outFile, CELL, only] = process.argv.slice(2), load = makeLoader(pageFile), q = s => JSON.stringify(s);
const BUILD_IN = `mode='setup';
  var all = () => D.pages.flatMap((p, i) => itemsOf(i)), W = k => all().filter(i => i.kind == k);
  var act = (name, subj, p) => Object.assign(makeActionR(RA.find(r => r.name == name)), {subj: subj}, p ? {p: p} : {});
  var put = (u, g, a) => setDraft(u, L => { let b = L.find(x => x.g == g); if (!b) L.push(b = {b: null, g: g, a: []}); b.a.push(a); });
  var fxs = () => [...new Set(mxOrder().flatMap(s => (mo(s).pre || []).concat(mo(s).post || [])))];`;
function fresh(){
  const g = load({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
  g.run = () => { for (let i = 0; i < 5 && g.timers.length; i++) g.timers.splice(0).forEach(f => { try { f(); } catch (e) { g.errs.push("timer: " + e.message); } }); };
  g.j = e => g.J("((" + e + ") ?? null)");
  g.R(BUILD_IN);
  return g;
}
const setup = (g, kind, name, rep) => g.R(`FR_LAST = null; frOpen(null); Object.assign(FR, {rows: [], type: "target", find: ${q(kind)}, f: ${name == null ? "{}" : `{tname: {m: "is", t: ${q(name)}}}`},
  scope: "project", uids: null, rmode2: "", repl: "", repOpen: ${!!rep}, aopt: "", aval: "", oval: null}); frNewValue(); frRender(); frFind()`);
const foundNames = g => g.j("[...new Set(FR.rows.filter(r => !r.hw).flatMap(r => (r.m || []).map(t => t.name)))]").filter(Boolean);
const NONE = Symbol("none");

/* ---- what the page shows ---- */
function view(){
  const g = fresh(), o = {};
  o.strips = g.j("mxOrder().map(i => [mo(i).t, mxName(i)])");
  o.targets = g.j("frTargets().map(t => [t.g, t.label])");
  o.actions = g.j("all().map(it => draftOf(it.uid).map(b => [b.g, b.a.map(a => { const x = teSumInfo(a); return [a.act, x.text, x.full, x.ghost, isTested(it.kind, b.g, a.act)]; })]))");
  o.pageActions = g.j("ACT.page.map(x => [x.type, teActSum(x.a)])");
  o.problems = g.j("[probCounts(), ghostGroups(false).map(x => [x.title, x.acts.length])]");
  o.find = ["colorgroup", "send", "bus", "input", "instrument", "effect", "midiplugin", "clip", "page", "widget"].map(k => {
    setup(g, k); const n = g.j("frShown().length"), names = foundNames(g).slice(0, 4);
    return [k, n, names.map(x => { setup(g, k, x); return [x, g.j("frShown().length")]; })]; });
  o.rule = g.j(`["#12", "#12:Dry/Wet Mix", "Group #12", "Group #12:AUDIO", "#1,#2,", "#new3", "#5:Attack, fast,#6", "#144:#X", "Press#2", "Play Group #1", "Plugin:#816949413-A1E6,0,0",
    "Endpoint:#4", "90247f#0001", "All Tracks", "Send 2", "Press #2", ""].map(s => [s, teTargetIds(s)])`);
  o.dead1 = g.j("subjGhostIds('#1')");
  o.midi = g.j("mxOrder().filter(i => MIDI_T_.includes(mo(i).t)).flatMap(i => mo(i).dest.map(d => (destsOf(i).find(x => x.id == d) || {}).label || String(d)))");
  o.builtin = g.j("mxBuiltins().map(b => b.name)");
  { const h = fresh(); h.R("mxAddEffect(mxOrder()[0], 'pre', {builtin: 'HighPass', label: 'x'}, true); mxAddEffect(mxColours()[0], 'pre', {builtin: 'HighPass', label: 'x'}, true); teApplyAll({quiet: true})");
    o.unwritten = h.j("teCoverage(E).map(x => x.what)"); }
  { const h = fresh(); h.R("mxAddBus('Test bus', true); var nb = mxOrder().find(i => isNewMx(i)); mxAddEffect(nb, 'post', {builtin: 'Reverb', label: 'x'}, true); if (fxs().length > 1) mxAddEffect(nb, 'post', {share: fxs()[0]}, true); teApplyAll({quiet: true})");
    o.onNewBus = h.j("teCoverage(E).map(x => x.what)"); }
  o.ids = g.j("mxOrder()");                        // (numbers: for the test only, not compared)
  o.uses = {};                                    // the delete window: how often each strip is still used, by the strip's place
  g.j("mxOrder()").forEach((id, n) => {
    g.R(`IU.S = null; mxDelete(${q(id)})`); g.run();
    if (g.R("!!IU.S")){ o.uses[n] = g.j("IU.S.things.map(t => iuCount(IU.S, t.key)).sort()"); g.R("closeModal(); IU.S = null"); }
    else if (g.R(`isDelMx(${q(id)})`)) g.R("undo()"); });
  o.errs = g.errs;
  return o;
}

/* ---- work: each step starts from the saved project; NONE = this project has nothing to do it with ---- */
function answer(g, go){                          // the "Still in use" window: Remove, then its button
  g.run();
  if (g.R("!!IU.S")) g.R("IU.S.ch.mode = 'remove'; IU.redraw()"); else if (!go) return;
  g.R(`document.getElementById(${q(go || "iugo")}).onclick({target: {}, stopPropagation(){}})`); g.run();
}
const action = (name, subj, p) => g => {
  const s = g.j(subj); if (!s) return NONE;
  let u = g.j("(W('button')[0] || W('buttongrid')[0] || {}).uid");
  if (!u) u = g.made; if (!u){ g.R("cur = 0; addWidget(ADDK[0], 0, 0)"); u = g.made = g.j("[...sel][0]"); }
  g.R(`put(${q(u)}, 'Double-Tap', act(${q(name)}, ${q(s)}, ${q(p || null)}))`);
};
const replace = (kind, list) => g => {
  setup(g, kind); const L = g.j(list + ".slice(0, 5)");
  for (const n of foundNames(g).slice(0, 5)){
    setup(g, kind, n, true); const olds = g.j("frShown().map(x => x.r.old)");
    for (const v of L.slice().reverse()){
      if (olds.includes(v)) continue;
      g.R(`FR.repl = ${q(v)}; frDraw()`); if (g.j("frPlan().ok")){ g.R("frApply()"); return; } } }
  return NONE;
};
const last = (list, pre) => `(L => L.length && ${q(pre || "#")} + L[L.length - 1].id)(${list})`;
const need = (g, e) => { const v = g.j(e); return v && v.length ? v : null; };
const TARGETS = {
  "clip": action("Play/Stop", last("RT.clips")), "color": action("Color Mute", last("RT.colors", "Group #")),
  "several clips": action("Play/Stop", "RT.clips.length > 2 && RT.clips.slice(0, 3).map(c => '#' + c.id).join(',')"),
  "bus": action("Mute/Unmute Bus", last("RT.buses")), "effect": action("Enable/Disable Effect", "fxs().length && '#' + fxs().pop()"),
  "plugin parameter": action("Adjust Effect Parameter", "fxs().length && '#' + fxs()[0] + ':mix'"),
  "input": action("Mute/Unmute Audio Source", last("RT.sources.filter(s => !s.au)")),
  "instrument": action("Mute/Unmute Audio Source", last("RT.sources.filter(s => s.au)")),
  "page": action("Switch Page", last("RT.pages")), "widget": action("Trigger Widget", "(L => L.length && '#' + L.pop().id)(all().filter(i => i.kind != 'track' && i.id))", {"Widget Action": "Press"}),
  "MIDI output": action("Send MIDI Message", "(L => L.length && L[0])(RT.midiOut.map(x => x.subj).filter(s => /^Endpoint/.test(s)).sort())")
};
const WORK = {
  "add an action with every kind of target": g => { const n = Object.keys(TARGETS).filter(k => TARGETS[k](g) !== NONE); g.did = n; if (!n.length) return NONE; },
  "replace a color": replace("colorgroup", "RT.colors.map(c => 'Group #' + c.id)"), "replace a clip": replace("clip", "RT.clips.map(c => '#' + c.id)"),
  "replace a bus": replace("bus", "RT.buses.map(c => '#' + c.id)"), "replace an effect": replace("effect", "RT.effects.map(c => '#' + c.id)"),
  "add widgets": g => { g.R("cur = 0; ADDK.forEach(d => addWidget(d, 0, 0))"); },
  "move widgets": g => { const u = need(g, "all().filter(i => i.kind != 'track').slice(0, 3).map(i => i.uid)"); if (!u) return NONE;
    g.R(`commit(() => ${q(u)}.forEach(u => { const f = itemByUid(u).frame.slice(); f[0] += 0.25; setEdit(u, {frame: f, label: 'Moved'}); }))`); },
  "delete widgets": g => { const u = need(g, "all().filter(i => i.kind != 'track').slice(0, 2).map(i => i.uid)"); if (!u) return NONE; g.R(`sel = new Set(${q(u)}); deleteSel()`); answer(g); },
  "delete clips": g => { const u = need(g, "all().filter(i => i.kind == 'track').slice(0, 2).map(i => i.uid)"); if (!u) return NONE; g.R(`sel = new Set(${q(u)}); deleteSel()`); answer(g); },
  "add a color and a clip": g => { g.R("var c1 = mxAddColour('Test color', '#112233', true); cur = 0; teAddClipOn(c1, 0)"); },
  "add a bus": g => { g.R("mxAddBus('Test bus', true)"); },
  "add an input": g => { g.R("mxAddStrip('HardwareAudioSource')"); },
  "add an effect": g => { const s = need(g, "mxOrder().filter(i => ['Group', 'MasterOutputChannel'].includes(mo(i).t))"); if (!s) return NONE; g.R(`mxAddEffect(${q(s[0])}, 'pre', {builtin: 'LowPass', label: 'Low-pass'}, true)`); },
  "add a page": g => { g.R("teAddPage()"); },
  "copy widgets to a page": g => { const u = need(g, "itemsOf(0).filter(i => i.frame[0] < 4 && i.frame[1] < 4).slice(0, 6).map(i => i.uid)"), n = g.j("D.pages.length"); if (!u || n < 2) return NONE;
    g.R(`cur = 0; sel = new Set(${q(u)}); teCopyWidgets([...sel])`); for (let p = 1; p < n && !g.j("E.added.length"); p++) g.R(`cur = ${p}; tePasteWidgets()`); if (!g.j("E.added.length")) return NONE; },
  "reorder strips": g => { const c = g.j("mxColours()"), b = g.j("mxBuses()"); if (c.length < 2) return NONE;
    g.R(`mxMove(${q(c[0])}, 1); mxMove(${q(c[c.length - 1])}, -1)`); if (b.length > 1) g.R(`mxMove(${q(b[0])}, 1)`); },
  "delete a color": g => { const c = g.j("mxColours()"); if (c.length < 2) return NONE; g.R(`document.querySelector('input[name="dcmode"]:checked').value = 'delete'; teDeleteColour(${q(c[0])})`); answer(g, "dcgo"); },
  "delete a bus": g => { const b = g.j("mxBuses()"); if (b.length < 2) return NONE; g.R(`mxDelete(${q(b[0])})`); answer(g); },
  "delete an input": g => { const b = g.j("mxStrips(['HardwareAudioSource'])"); if (b.length < 2) return NONE; g.R(`mxDelete(${q(b[0])})`); answer(g); },
  "change strips": g => { g.R("mxOrder().filter(i => /^(Group|AudioBus|HardwareAudioSource)$/.test(mo(i).t)).forEach(i => mxSet(i, {gain: 0.5, muted: true}))"); },
  "copy a clip and a button that presses a cell": g => { const u = need(g, "itemsOf(0).filter(i => i.kind == 'track').slice(0, 2).map(i => i.uid)"), b = g.j("(W('button')[0] || {}).uid"); if (!u || !b) return NONE;
    g.R(`put(${q(b)}, 'Double-Tap', act('Trigger Widget', '#' + itemByUid(${q(b)}).id, {'Widget Action': 'Press#${CELL}'})); teApplyAll({quiet: true}); sel = new Set(${q(u.concat(b))}); teCopyWidgets([...sel])`);
    for (let p = 0; p < g.j("D.pages.length") && !g.j("E.added.length"); p++) g.R(`cur = ${p}; tePasteWidgets()`); if (!g.j("E.added.length")) return NONE; },
};
const work = {};
for (const k in WORK){
  if (only && !only.split("|").includes(k)) continue;
  const g = fresh();
  try {
    if (WORK[k](g) === NONE){ work[k] = {none: true}; continue; }
    g.R("teApplyAll({quiet: true})");
    work[k] = {did: g.did, pay: g.j("teBuildPayload()"), left: g.j("teCoverage(E).map(x => [x.what, x.why])"), errs: g.errs,
               newFx: g.j("Object.values((E.mx || {}).add || {}).filter(o => o && o.t == 'Effect').length")};
  } catch (e) { work[k] = {err: e.message + " " + String(e.stack).split("\n")[1], errs: g.errs}; }
}
fs.writeFileSync(outFile, JSON.stringify({view: only ? null : view(), work}));
