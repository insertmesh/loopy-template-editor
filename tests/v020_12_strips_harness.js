"use strict";
/* Page side of test_v020_12_strips.py (TE-163: duplicate / copy / paste strips; effects, sends and destinations of new strips in one save).
   usage: node v020_12_strips_harness.js <rendered page.html> <tests dir> <out dir>
   Each scenario starts from a fresh page, does what the menus do, and writes <out>/<name>.json = {payload, expect, ...}; the writer side saves it. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const okFetch = async () => ({json: async () => ({ok: true})});

function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
function page(storage){
  const g = load({dom: true, fetch: okFetch, storage});
  g.R(`globalThis.T = {
    strips: t => mxOrder().filter(i => mo(i) && mo(i).t === t && !isDelMx(i)),
    name: i => mxStored(i), low: i => mxStored(i).toLowerCase(),
    ordered: L => mxOrder().filter(i => L.includes(i)),
    n: i => ((mo(i).pre || []).length + (mo(i).post || []).length) * 100 + (mo(i).sends || []).length,
    most: (t, k) => T.strips(t).filter(i => MO[i]).sort((a, b) => T.n(b) - T.n(a)).slice(0, k),
    payload: () => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; },
    broken: P => { const uids = new Set((P.create || []).map(c => c.uid)), out = [];
      (P.create || []).forEach(c => Object.values(c.lists || {}).flat().forEach(x => { if (String(x).startsWith("mx") && !uids.has(x)) out.push(c.uid + " lists " + x); }));
      (P.refs || []).forEach(r => { if (String(r.ref[1]).startsWith("mx") && !uids.has(r.ref[1])) out.push("ref " + r.ref[1]); });
      return out; }
  };`);
  return g;
}
/* everything a scenario checks on the saved file: the new strips, in mixer order, each with the strip of the file it has to equal */
function write(g, name, data){
  const r = g.J("T.payload()");
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  ck(name + ": no reference in the payload points at something that is not sent", g.J(`T.broken(${JSON.stringify(r.P)})`).length === 0, g.J(`T.broken(${JSON.stringify(r.P)})`).join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), JSON.stringify(Object.assign({payload: r.P, order: g.J("mxOrder().map(i => [mo(i).t, mxStored(i)])")}, data)));
  return r.P;
}
const pairs = (g, orig, made) => made.map((m, i) => ({name: g.J(`mxStored(${JSON.stringify(m)})`), from: orig[Math.floor(i / (made.length / orig.length))]}));
const J = JSON.stringify;

/* reopened: the page of the saved file shows the new strips with their effects and sends */
if (process.argv[5] === "readback"){
  const g = page(), want = JSON.parse(fs.readFileSync(path.join(outDir, "readback.json"), "utf8"));
  const bad = want.filter(w => !g.J(`mxOrder().some(i => mxStored(i) === ${JSON.stringify(w.name)} && (mo(i).pre || []).length + (mo(i).post || []).length === ${w.fx} && (mo(i).sends || []).length === ${w.sends})`));
  ck("reopened: the page shows every new strip with its effects and sends", want.length > 0 && bad.length === 0, JSON.stringify(bad));
  process.exit(0);
}
/* ---- 1: the inputs with the most effects and sends (Slim strips when the project has them), 4 copies each, own effects ---- */
function inputs(g){
  const slim = ["slimbass", "slimpads", "slimlead", "slimkeys"].map(n => g.J(`T.strips("HardwareAudioSource").find(i => T.low(i) === ${J(n)}) || null`)).filter(Boolean);
  return slim.length === 4 ? slim : g.J(`T.most("HardwareAudioSource", 4)`);
}
{
  const g = page(), orig = g.J(`T.ordered(${J(inputs(g))})`);
  if (!orig.length) console.log("SKIP no hardware input in this project");
  else {
    const before = g.R("JSON.stringify(E)"), made = g.J(`teDuplicate(${J(orig)}, 4, false)`);
    ck("inputs: 4 copies of each were made", made.length === orig.length * 4, made.length);
    const names = g.J(`${J(made)}.map(i => mxStored(i))`);
    ck("inputs: every copy keeps its original's stored name", orig.every((o, i) => names.slice(i * 4, i * 4 + 4).every(n => n === g.J(`mxStored(${J(o)})`))), names.join(", "));
    const shown = g.J("mxOrder().map(i => mxName(i).toLowerCase())"), mine = g.J(`${J(made)}.filter(i => teLetterGroup(i)).map(i => mxName(i).toLowerCase())`);   // inputs with stored channels are lettered
    ck("inputs: on screen no copy is named like another strip (capitals ignored)", mine.every(n => shown.filter(x => x === n).length === 1), mine.join(", "));
    ck("inputs: the copies stand right after their original, in number order", orig.every((o, i) => { const L = g.J("mxOrder()").map(String), at = L.indexOf(String(o)); return J(L.slice(at + 1, at + 5)) === J(made.slice(i * 4, i * 4 + 4)); }));
    ck("inputs: every copy has as many effects and sends as its original", made.every((m, i) => g.J(`T.n(${J(m)})`) === g.J(`T.n(${J(orig[Math.floor(i / 4)])})`)));
    const after = g.R("JSON.stringify(E)");
    g.R("undo()");
    ck("inputs: one Ctrl+Z takes all copies away", g.R("JSON.stringify(E)") === before && !(g.J("T.payload().P.create") || []).length);
    g.R("redo()");
    ck("inputs: redo brings them back", g.R("JSON.stringify(E)") === after);
    write(g, "inputs", {strips: pairs(g, orig, made), orig, copies: 4, share: false});

    g.R("teBkNow(true)");
    const g2 = page(Object.assign({}, g.store)); g2.timers.forEach(f => f());
    ck("inputs: after a reload from the session backup the new strips are there", g2.J("T.strips('HardwareAudioSource').length") === g.J("T.strips('HardwareAudioSource').length"), g2.J("T.strips('HardwareAudioSource').length"));
    ck("inputs: ... and the payload of the reloaded page is the same", J(g2.J("T.payload().P.create")) === J(g.J("T.payload().P.create")));
  }
}
/* ---- 2: with "Share effects with the original" ---- */
{
  const g = page(), orig = g.J(`T.most("HardwareAudioSource", 1)`);
  if (orig.length){
    const made = g.J(`teDuplicate(${J(orig)}, 2, true)`);
    ck("share: the copies hold the original's effect objects", made.every(m => J(g.J(`[mo(${J(m)}).pre, mo(${J(m)}).post]`)) === J(g.J(`[mo(${J(orig[0])}).pre, mo(${J(orig[0])}).post]`))));
    write(g, "share", {strips: pairs(g, orig, made), orig, copies: 2, share: true});
  }
}
/* ---- 3: instruments, MIDI plugins and buses, in one selection with kinds that are not covered ---- */
{
  const g = page();
  const orig = g.J(`[].concat(T.strips("PluginAudioSource").slice(0, 4), T.most("PluginMIDISource", 2),
    T.most("AudioBus", 2), T.strips("AudioBus").filter(i => (mo(i).sends || []).length).slice(0, 2)).filter((x, i, a) => a.indexOf(x) === i)`);
  const inOrder = g.J(`mxOrder().filter(i => ${J(orig)}.includes(i))`);
  const other = g.J(`mxOrder().filter(i => ["Group", "MasterOutputChannel", "KeyboardMIDISource", "CoreMIDISource", "GroupMIDISource"].includes(mo(i).t)).slice(0, 3)`);
  if (inOrder.length){
    const made = g.J(`teDuplicate(${J(inOrder.concat(other))}, 2, false)`);
    ck("plugins and buses: two copies of each covered strip, none of the others", made.length === inOrder.length * 2, made.length + " for " + inOrder.length);
    ck("plugins and buses: each copy is of the same kind", made.every((m, i) => g.J(`mo(${J(m)}).t`) === g.J(`mo(${J(inOrder[Math.floor(i / 2)])}).t`)));
    ck("plugins and buses: a copy shows its original's hidden state", made.every((m, i) => g.J(`mxHiddenOf(${J(m)}) === mxHiddenOf(${J(inOrder[Math.floor(i / 2)])})`)));
    write(g, "plugins", {strips: pairs(g, inOrder, made), orig: inOrder, copies: 2, share: false});
  } else console.log("SKIP no plugin strip or bus in this project");
}
/* ---- 4: edit, copy, delete the original, paste twice; a copy is renamed, deleted, duplicated before the save ---- */
{
  const g = page(), orig = g.J(`T.ordered(T.most("HardwareAudioSource", 2))`), bus = g.J(`T.strips("AudioBus")[0] || null`);
  if (orig.length){
    const a = orig[0];
    g.R(`commit(() => mxPut(${J(a)}, {gain: 0.5, balance: 0.25, muted: true}))`);
    const send = g.J(`(mo(${J(a)}).sends || [])[0] || null`);
    if (send) g.R(`commit(() => mxPut(${J(send)}, {amount: 0.375}))`);
    const fx = g.J(`(mo(${J(a)}).pre || []).concat(mo(${J(a)}).post || [])[0] || null`);
    if (fx) g.R(`commit(() => mxPut(${J(fx)}, {on: false}))`);
    g.R(`teCopyStrips(${J(orig)})`);
    const nSends = g.J(`${J(orig)}.map(i => T.n(i))`);
    const made = g.J("tePasteStrips()"), again = g.J("tePasteStrips()");
    ck("paste: one new strip per copied strip, every time", made.length === orig.length && again.length === orig.length);
    ck("paste: the new strips stand after the last input", (() => { const L = g.J(`T.strips("HardwareAudioSource")`); return J(L.slice(-again.length)) === J(again); })());
    ck("paste: an edit that was not saved yet is in the copy", g.J(`[mo(${J(made[0])}).gain, mo(${J(made[0])}).muted]`).join() === "0.5,true");
    ck("paste: effects and sends as copied", J(made.map(m => g.J(`T.n(${J(m)})`))) === J(nSends));
    g.R(`commit(() => mxPut(${J(again[0])}, {name: "Renamed Copy"}))`);
    const dup = g.J(`teDuplicate([${J(again[0])}], 1, false)`);
    ck("copy of a new strip: it is named after it", g.J(`mxStored(${J(dup[0])})`) === "Renamed Copy", g.J(`mxStored(${J(dup[0])})`));
    g.R(`mxDelete(${J(made[made.length - 1])})`);
    g.R(`teCopyStrips([${J(dup[0])}]); mxDelete(${J(dup[0])}); `);
    const late = g.J("tePasteStrips()");
    ck("copy, delete the copied strip, paste: a strip appears", late.length === 1 && !!g.J(`mo(${J(late[0])}) || null`));
    const keep = g.J(`T.strips("HardwareAudioSource").filter(i => !MO[i])`);
    write(g, "paste", {strips: keep.map(m => ({name: g.J(`mxStored(${J(m)})`), from: m === late[0] || g.J(`/^Renamed/.test(mxStored(${J(m)}))`) ? a : null})), orig,
      edited: {from: a, gain: 0.5, balance: 0.25, amount: send ? 0.375 : null}});
  }
}
/* ---- 5: paste effects and sends onto existing strips ---- */
{
  const g = page(), ins = g.J(`T.most("HardwareAudioSource", 9)`), buses = g.J(`T.most("AudioBus", 2)`);
  if (ins.length > 1){
    const src = ins[0], targets = [ins[ins.length - 1]].concat(buses.slice(0, 1));
    g.R(`teCopyStrips([${J(src)}, ${J(ins[1])}])`);
    ck("paste effects and sends: not offered for two copied strips", g.J(`teCanPasteFx(${J(targets)})`) === false);
    g.R(`teCopyStrips([${J(src)}])`);
    const keep = g.J(`${J(targets)}.map(i => [mxStored(i), mo(i).gain, mo(i).balance, mo(i).muted])`);
    const oldSends = g.J(`${J(targets)}.map(i => (mo(i).sends || []).map(x => [x, mo(x).bus]))`), want = g.J(`(mo(${J(src)}).sends || []).map(x => [mo(x).bus, mo(x).amount, mo(x).pos])`);
    const before = g.R("JSON.stringify(E)");
    ck("paste effects and sends: done on the selected strips", g.J(`tePasteFx(${J(targets)})`) === targets.length);
    g.answer();   // a widget used something that is replaced: the existing "in use" question, answered with "Remove the actions"
    targets.forEach((t, n) => {
      const now = g.J(`(mo(${J(t)}).sends || []).map(x => [x, mo(x).bus, mo(x).amount, mo(x).pos])`);
      ck("paste effects and sends: a send to a bus that is already there stays the same send", oldSends[n].every(([x, bus]) => !want.some(w => String(w[0]) === String(bus)) || now.some(q => String(q[0]) === String(x))));
      ck("paste effects and sends: buses, levels and positions as on the copied strip", J(now.map(q => J(q.slice(1))).sort()) === J(want.filter(w => String(w[0]) !== String(t)).map(w => J(w)).sort()));
    });
    const after = g.R("JSON.stringify(E)");
    g.R("undo()");
    ck("paste effects and sends: one Ctrl+Z undoes it", g.R("JSON.stringify(E.mx || null)") === JSON.stringify(JSON.parse(before).mx || null) || !(g.J("T.payload().P.create") || []).length);
    g.R("redo()");
    ck("paste effects and sends: redo brings it back", g.R("JSON.stringify(E)") === after);
    ck("paste effects and sends: everything else on the targets stays", J(g.J(`${J(targets)}.map(i => [mxStored(i), mo(i).gain, mo(i).balance, mo(i).muted])`)) === J(keep));
    write(g, "pastefx", {strips: [], fx: {from: src, to: targets}});
  }
}
/* ---- 6: effects and sends added by hand to a brand-new input, bus and instrument, a new MIDI plugin; then copies of them ---- */
{
  const g = page(), bus0 = g.J(`T.strips("AudioBus")[0] || null`);
  const srcFx = g.J(`T.strips("HardwareAudioSource").concat(T.strips("AudioBus")).flatMap(i => (mo(i).pre || []).concat(mo(i).post || []))[0] || null`);
  const inst = g.J(`T.strips("PluginAudioSource").find(i => MO[i]) || null`), midi = g.J(`T.strips("PluginMIDISource").find(i => MO[i]) || null`);
  if (srcFx){
    const inp = g.J(`mxAddStrip("HardwareAudioSource")`), bus = g.J(`mxAddBus("Fresh Bus", true)`);
    const own = () => g.J(`(() => { let id; commit(() => { const f = JSON.parse(JSON.stringify(mo(${J(srcFx)}))); delete f.isNew; delete f.owners; id = mxNew(Object.assign(f, {copyOf: ${J(srcFx)}})); }); return id; })()`);
    const hand = [inp, bus];
    if (inst) hand.push(g.J(`(() => { let id; commit(() => { id = mxNew(Object.assign(JSON.parse(JSON.stringify(MO[${J(inst)}])), {name: MO[${J(inst)}].name, pre: [], post: [], sends: [], targets: [], copyOf: ${J(inst)}, au: ""}));
      const L = mxOrderEdit(); L.splice(L.indexOf(${J(inst)}), 0, id); }); return id; })()`));
    const b = g.J("mxBuiltins()[0] || null");
    if (b) g.R(`mxAddEffect(${J(inp)}, "pre", ${J({builtin: b.name, name: b.name, label: b.label})}, true)`);
    hand.forEach(s => { const f = own(); g.R(`commit(() => mxPut(${J(s)}, {pre: [${J(f)}]}))`); g.R(`commit(() => mxPut(${J(s)}, {post: [${J(own())}]}))`); });
    hand.forEach(s => g.R(`mxAddSend(${J(s)}, ${J(bus0 && s !== bus ? bus0 : bus0)}, true)`));
    g.R(`mxAddSend(${J(inp)}, ${J(bus)}, true)`);
    if (midi) hand.push(g.J(`(() => { let id; commit(() => { const d = mxNew({t: "GroupMIDIDestination", group: mxColours()[0], target: "", ch: null, tch: null, enabled: true});
      id = mxNew({t: "PluginMIDISource", name: MO[${J(midi)}].name, gain: 1, muted: false, solo: false, dest: [d], au: "", copyOf: ${J(midi)}}); mxOrderEdit().push(id); }); return id; })()`));
    write(g, "byhand", {strips: [], hand: hand.map(h => ({name: g.J(`mxStored(${J(h)})`), t: g.J(`mo(${J(h)}).t`), fx: g.J(`(mo(${J(h)}).pre || []).length + (mo(${J(h)}).post || []).length`), sends: g.J(`(mo(${J(h)}).sends || []).length`)}))});
    const made = g.J(`teDuplicate(${J(hand)}, 1, false)`);
    ck("copies of new strips: one each", made.length === hand.length, made.length);
    write(g, "byhand2", {strips: [], hand: hand.concat(made).map(h => ({name: g.J(`mxStored(${J(h)})`), t: g.J(`mo(${J(h)}).t`), fx: g.J(`(mo(${J(h)}).pre || []).length + (mo(${J(h)}).post || []).length`), sends: g.J(`(mo(${J(h)}).sends || []).length`)}))});
  } else console.log("SKIP no effect on an input or bus in this project");
}
/* ---- 7: the menus and the window ---- */
{
  const g = page(), inp = g.J(`T.strips("HardwareAudioSource")[0] || null`), grp = g.J(`T.strips("Group")[0] || null`), midi = g.J(`T.strips("PluginMIDISource")[0] || null`);
  g.R(`globalThis.__m = null; const _x = mxMenu; mxMenu = function(e, t, items){ globalThis.__m = items; return _x.apply(this, arguments); };`);
  const ev = `{clientX: 10, clientY: 10, preventDefault(){}, stopPropagation(){}, target: document.getElementById("x")}`;
  const menu = id => { g.R(`stripMenu(${ev}, ${J(id)})`); return g.J(`__m.filter(Array.isArray).map(x => [x[0], x[2] !== "off"])`); };
  const get = (L, label) => L.find(x => x[0] === label);
  if (inp){
    let L = menu(inp);
    ck("strip menu: the four entries, paste greyed while nothing is copied", !!get(L, "Duplicate…")[1] && get(L, "Copy strip")[1] && get(L, "Paste strip")[1] === false && get(L, "Paste effects and sends")[1] === false, J(L));
    g.R(`teCopyStrips([${J(inp)}])`); L = menu(inp);
    ck("strip menu: paste entries usable after a copy", get(L, "Paste strip")[1] && get(L, "Paste effects and sends")[1], J(L));
    g.R(`document.getElementById("mxadd").onclick(${ev})`); L = g.J(`__m.filter(Array.isArray).map(x => [x[0], x[2] !== "off"])`);
    ck("Add to the mixer offers Paste strip", !!get(L, "Paste strip"), J(L));
    g.R(`teDuplicateAsk([${J(inp)}])`);
    const n0 = g.J(`T.strips("HardwareAudioSource").length`);
    ck("duplicate window: 1 copy, effects not shared", g.R(`document.getElementById("tedupn").value`) === "1" && g.R(`document.getElementById("tedupfx").checked`) === false);
    g.R(`document.getElementById("tedupn").value = "99"; document.getElementById("tedupgo").onclick()`);
    ck("duplicate window: at most 16 copies", g.J(`T.strips("HardwareAudioSource").length`) === n0 + 16, g.J(`T.strips("HardwareAudioSource").length`) - n0);
  }
  if (grp){ const L = menu(grp); ck("a colour strip: Duplicate and Copy greyed", get(L, "Duplicate…")[1] === false && get(L, "Copy strip")[1] === false, J(L)); }
  const two = g.J(`T.strips("HardwareAudioSource").slice(0, 2)`);
  if (two.length === 2 && grp){
    g.R(`teStripClip = null`);
    const multi = ids => { g.R(`mxM = {kind: "strip", keys: ${J(ids)}.map(i => "strip|" + i + "|" + i + "|")}; multiMenu(${ev}, mxM.keys[0])`); return g.J(`__m.filter(Array.isArray).map(x => [x[0], x[2] !== "off"])`); };
    let L = multi(two.concat([grp]));
    ck("several strips: Duplicate, Copy strips, greyed paste entries", !!get(L, "Duplicate…")[1] && get(L, "Copy strips")[1] && get(L, "Paste strip")[1] === false && get(L, "Paste effects and sends")[1] === false, J(L));
    g.R(`teCopyStrips(${J(two.concat([grp]))})`); L = multi(two);
    ck("several strips: Paste strips after copying two (the colour was skipped)", g.J("teStripClip.length") === 2 && !!get(L, "Paste strips") && get(L, "Paste effects and sends")[1] === false, J(L));
    const grps = g.J(`T.strips("Group").slice(0, 2)`);
    if (grps.length === 2){ L = multi(grps); ck("only colours selected: Duplicate and Copy greyed", get(L, "Duplicate…")[1] === false && get(L, "Copy strips")[1] === false, J(L)); }
  }
}
