"use strict";
/* Page side of test_v021_2.py: copy / paste of sends, names of copied strips, "... on/off" only on Toggle and Hold, the dB control, the clip icon.
   usage: node v021_2_harness.js <rendered page.html> <tests dir> <out dir> [readback]
   Writes <out>/<name>.json = {payload, ...} for the writer side. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir, mode] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const okFetch = async () => ({json: async () => ({ok: true})});
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
function page(storage){
  const g = load({dom: true, fetch: okFetch, storage});
  g.R(`globalThis.T = {
    strips: t => mxOrder().filter(i => mo(i) && mo(i).t === t && !isDelMx(i)),
    sends: i => (mo(i).sends || []).map(s => [String(mo(s).bus), mo(s).amount || 0, mo(s).pos]),
    fx: i => JSON.stringify([mo(i).pre, mo(i).post, (mo(i).pre || []).concat(mo(i).post || []).map(f => mo(f))]),
    payload: () => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; }
  };`);
  return g;
}
function write(g, name, data){
  const r = g.J("T.payload()");
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), J(Object.assign({payload: r.P}, data)));
}

if (mode === "readback"){   // the saved file, opened again
  const g = page(), want = JSON.parse(fs.readFileSync(path.join(outDir, "readback.in"), "utf8"));
  const bad = want.filter(w => !g.J(`mxOrder().some(i => mo(i).t === ${J(w.t)} && mxStored(i) === ${J(w.name)} && Math.abs((mo(i).${w.key} ?? 1) - ${w.value}) < 1e-4)`));
  ck("reopened: the page shows the saved dB values", want.length > 0 && !bad.length, J(bad));
  process.exit(0);
}

/* ---- names ---- */
{
  const g = page();
  const run = (used, name) => g.J(`(() => { const u = new Set(${J(used.map(x => x.toLowerCase()))}); return teCopyName(${J(name)}, u); })()`);
  const is = (used, name, want) => ck("name: copy of '" + name + "' among [" + used.slice(0, 4).join(", ") + (used.length > 4 ? " ..." : "") + "] -> " + want, run(used, name) === want, run(used, name));
  is(["Slim21"], "Slim21", "Slim21 B");
  is(["Slim21", "Slim21 B"], "Slim21", "Slim21 C");
  is(["Slim21", "Slim21 B"], "Slim21 B", "Slim21 C");
  is(["slim21", "SLIM21 b"], "Slim21 b", "Slim21 C");
  is(["MON A"], "MON A", "MON A B");
  is(["MON A", "MON A B"], "MON A B", "MON A C");
  is(["MON", "MON A"], "MON A", "MON B");
  is(["MON", "MON A", "MON B"], "MON A", "MON C");
  is(["Amp DI", "Amp"], "Amp DI", "Amp DI B");
  is(["Slim21", "Slim21 2"], "Slim21 2", "Slim21 B");
  is(["Bus 2"], "Bus 2", "Bus 2 B");
  is([], "Slim21 B", "Slim21 B");
  const upToZ = ["X"].concat("BCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(c => "X " + c));
  is(upToZ, "X", "X AA");
  is(upToZ.concat("X AA"), "X AA", "X AB");
}

/* ---- copies of strips: inputs and buses get a letter, plugin strips keep their name ---- */
{
  const g = page();
  const pick = t => g.J(`T.strips(${J(t)}).find(i => MO[i]) || null`);
  const orig = ["HardwareAudioSource", "PluginAudioSource", "PluginMIDISource", "AudioBus"].map(pick).filter(Boolean);
  const titled = g.J(`T.strips("PluginAudioSource").find(i => MO[i] && MO[i].module && MO[i].name !== MO[i].module) || null`);   // one with its own title
  if (titled && !orig.includes(titled)) orig.push(titled); else if (!titled) console.log("SKIP no instrument with its own title");
  const inOrder = g.J(`mxOrder().filter(i => ${J(orig)}.includes(i))`);
  const made = g.J(`teDuplicate(${J(inOrder)}, 2, false)`);
  ck("copies were made", made.length === inOrder.length * 2);
  made.forEach((m, k) => {
    const o = inOrder[Math.floor(k / 2)], t = g.J(`mo(${J(o)}).t`), name = g.J(`mxStored(${J(m)})`), was = g.J(`mxStored(${J(o)})`);
    if (t !== "AudioBus"){
      ck("copy of " + t + " '" + was + "' keeps the name exactly", name === was, name);
      const L = g.J(`[${J(o)}, ${J(m)}].map(i => fxLetter(i))`);
      if (t.startsWith("Plugin") || g.J(`teLetterGroup(${J(o)})`)) ck("... and the letters tell it apart on screen", L[0] && L[1] && L[0] !== L[1] && g.J(`itemLabel("strip|" + ${J(m)} + "|" + ${J(m)} + "|")`).endsWith(was + L[1]), J([L, was]));
    } else ck("copy of " + t + " '" + was + "' gets a letter", new RegExp(" [BCD]$").test(name), name);
  });
  const all = g.J(`T.strips("AudioBus").map(i => mxName(i).toLowerCase())`);
  ck("no bus name is used twice", new Set(all).size === all.length, all.join(", "));
  write(g, "names", {orig: inOrder, made: made.map((m, k) => ({name: g.J(`mxStored(${J(m)})`), t: g.J(`mo(${J(m)}).t`), from: inOrder[Math.floor(k / 2)]}))});
}

/* ---- sends ---- */
{
  const g = page();
  const src = g.J(`T.strips("HardwareAudioSource").concat(T.strips("PluginAudioSource")).filter(i => MO[i]).sort((a, b) => mo(b).sends.length - mo(a).sends.length)[0] || null`);
  const n = src ? g.J(`mo(${J(src)}).sends.length`) : 0;
  if (n < 2) console.log("SKIP no strip with two sends");
  else {
    g.R(`commit(() => { mxPut(mo(${J(src)}).sends[0], {amount: 0.25, pos: 1}); mxPut(mo(${J(src)}).sends[1], {amount: 0.75}); })`);
    const sent = g.J(`T.sends(${J(src)})`), buses = sent.map(x => x[0]);
    ck("nothing copied yet: Paste sends does nothing", g.J(`tePasteSends([${J(src)}])`) === 0);
    g.R(`teCopyStrips([${J(src)}])`);
    const strips = g.R("JSON.stringify(teStripClip)");
    ck("Copy all sends takes every send", g.J(`teCopySends(teLiveSends(${J(src)}))`) === n);
    ck("the strip clipboard is not touched", g.R("JSON.stringify(teStripClip)") === strips);
    g.R(`teCopyStrips([${J(src)}])`);
    ck("copying a strip leaves the send clipboard", g.J("teSendClip.length") === n);
    const others = g.J(`mxOrder().filter(i => i !== ${J(src)} && MO[i] && teTakesSends(i))`);
    const bare = others.find(i => !g.J(`mo(${J(i)}).sends.length`)) || others.find(i => g.J(`!mo(${J(i)}).sends.some(s => ${J(buses)}.includes(String(mo(s).bus)))`));
    const same = others.find(i => i !== bare && g.J(`mo(${J(i)}).sends.some(s => ${J(buses)}.includes(String(mo(s).bus)))`));
    const self = g.J(`T.strips("AudioBus").find(i => ${J(buses)}.includes(String(i))) || null`);
    const color = g.J(`T.strips("Group").find(i => MO[i] && teTakesSends(i) && i !== ${J(bare)} && i !== ${J(same)}) || null`);
    const targets = [...new Set([bare, same, self, color].filter(Boolean))];
    ck("targets of several kinds found", targets.length >= 2, J(targets));
    const before = g.R("JSON.stringify(E)"), had = targets.map(t => g.J(`T.sends(${J(t)})`)), ids = targets.map(t => g.J(`mo(${J(t)}).sends`)), fx = targets.map(t => g.J(`T.fx(${J(t)})`));
    ck("Paste sends on several strips", g.J(`tePasteSends(${J(targets)})`) > 0);
    targets.forEach((t, k) => {
      const want = buses.filter(b => b !== String(t)), now = g.J(`T.sends(${J(t)})`), nowIds = g.J(`mo(${J(t)}).sends`), label = g.J(`mo(${J(t)}).t`) + " '" + g.J(`mxName(${J(t)})`) + "': ";
      ck(label + "the sends it had stay in their places", J(nowIds.slice(0, ids[k].length)) === J(ids[k]), J([ids[k], nowIds]));
      const fresh = want.filter(b => !had[k].some(x => x[0] === b));
      ck(label + "new sends follow in the copied order, one per bus", J(now.slice(had[k].length).map(x => x[0])) === J(fresh), J([now, fresh]));
      ck(label + "every copied send has the copied level and position", want.every(b => { const c = sent.find(x => x[0] === b), h = now.find(x => x[0] === b); return h && h[1] === c[1] && h[2] === c[2]; }), J([sent, now]));
      ck(label + "no send to itself", !now.some(x => x[0] === String(t)));
      ck(label + "effects untouched", g.J(`T.fx(${J(t)})`) === fx[k]);
    });
    if (self) ck("the message names the skipped send", /cannot send to itself/.test(g.toast()), g.toast());
    const after = g.R("JSON.stringify(E)");
    g.R("undo()");
    ck("one Ctrl+Z takes the whole paste back", g.R("JSON.stringify(E)") === before);
    g.R("redo()");
    ck("redo brings it back", g.R("JSON.stringify(E)") === after);
    ck("the Changes tab lists them", g.J("tePendingDiff().items.filter(x => /send/i.test(x.e.t)).length") > 0, JSON.stringify(g.J("tePendingDiff().items.map(x => x.e.t)")));
    g.R("teBkNow(true)");
    const g2 = page(Object.assign({}, g.store)); g2.timers.forEach(f => f());
    ck("the pasted sends survive a reload", J(targets.map(t => g2.J(`(mo(${J(t)}).sends || []).map(s => [String(mo(s).bus), mo(s).amount || 0, mo(s).pos])`))) === J(targets.map(t => g.J(`T.sends(${J(t)})`))));
    write(g, "sends", {targets, src, sent});
    ck("pasting again changes nothing", g.J(`tePasteSends(${J(targets)})`) === 0 && g.R("JSON.stringify(E)") === after);
    /* one send and several selected sends */
    const two = g.J(`mo(${J(src)}).sends.slice(0, 2)`);
    g.R(`teCopySends([${J(two[1])}])`);
    ck("Copy send takes that one", g.J("teSendClip.map(c => c.snap.id)").join() === two[1]);
    g.R(`teCopySends(${J([two[1], two[0]])})`);
    ck("Copy sends keeps the order of the strip", g.J("teSendClip.map(c => c.snap.id)").join() === two.join());
    /* a bus deleted in the draft */
    const fresh = g.J(`mxAddStrip ? T.strips("HardwareAudioSource").find(i => MO[i] && i !== ${J(src)}) : null`);
    g.R(`mxDelete(${J(buses[0])})`); g.answer();
    if (g.J(`isDelMx(${J(buses[0])})`)){
      g.R(`teSendClip = null; teCopySends([${J(two[1])}]); teSendClip.unshift({name: "Gone", snap: {id: "0", data: {t: "AudioBusSend", bus: ${J(buses[0])}, amount: 0.5, pos: 3}}})`);
      g.R(`tePasteSends([${J(fresh)}])`);
      ck("a send to a deleted bus is skipped and named", /Gone \(bus deleted\)/.test(g.toast()) && !g.J(`T.sends(${J(fresh)})`).some(x => x[0] === String(buses[0])), g.toast());
    } else console.log("SKIP the bus could not be deleted");
  }
}

/* ---- "... on/off" only for gestures with an on and an off ---- */
{
  const g = page();
  const acts = g.J(`(() => { const out = []; RA.forEach(r => { const d = teDirOf({act: fileId(r), p: {}}, r); if (d && d.vals.length == 3 && !out.some(x => x.w === teTypeWords(d)[3])) out.push({name: r.name, id: fileId(r), w: teTypeWords(d)[3]}); }); return out; })()`);
  ck("actions of the kind on/off found", acts.length >= 4, J(acts.map(a => a.w)));
  const gestures = ["Toggle", "Hold", "Hold#3", "Press", "Release", "Long Press", "Double-Tap", "Two-Finger Tap", "Swipe Up", "Value"];
  const offers = (a, gest, p) => g.J(`(() => { const r = RA.find(x => x.name === ${J(a.name)}); const d = teDirOf({act: ${J(a.id)}, p: {}}, r); const f = teOptFields({act: ${J(a.id)}, rname: r.name, subj: "", p: ${J(p)}, x: {}, o: {}}, r, ${J(gest)});
      const s = f.specs.find(s => s.ctl[0].key === d.key || s.ctl[0].key === "Type"); return s ? s.ctl[0].opts.map(o => o.join("=")) : null; })()`);
  acts.forEach(a => {
    const bad = gestures.filter(x => { const L = offers(a, x, {}); return !L || L.some(o => o.startsWith("3=")) !== /^(Toggle|Hold)/.test(x); });
    ck("'" + a.w + "' is offered for Toggle and Press/Release only; the toggle word everywhere", !bad.length && gestures.every(x => offers(a, x, {}).length >= 3), J(bad));
    const L = offers(a, "Long Press", {Type: 3});
    ck("'" + a.w + "' stored on Long Press is still shown", !!L && L.some(o => o.startsWith("3=⚠")), J(L));
  });
  /* the Problems tab */
  const uid = g.J(`(() => { for (let i = 0; i < D.pages.length; i++) for (const it of itemsOf(i)) if (it.kind === "button" && !allFlags()[it.uid]) return it.uid; return null; })()`);
  const mute = acts.find(a => a.w === "Mute on/off");
  const target = g.J(`"#" + T.strips("HardwareAudioSource")[0]`);
  const act = {act: mute.id, rname: mute.name, subj: target, t: "Simultaneous", p: {Type: 3}, x: {}, o: {}};
  const count = () => g.J(`probCounts().onoff`);
  const n0 = count(), title = g.J("probTotal()");
  g.R(`commit(() => { E.drafts = E.drafts || {}; E.drafts[${J(uid)}] = [{b: null, g: "Long Press", a: [${J(act)}]}, {b: null, g: "Toggle", a: [${J(act)}]}]; })`);
  ck("Problems: the action on Long Press is listed, the one on Toggle not", count() === n0 + 1 && g.J(`allFlags()[${J(uid)}].find(f => f.k === "onoff").list.map(x => x.g)`).join() === "Long Press", count());
  ck("Problems: the action itself is not changed", g.J(`draftOf(${J(uid)})[0].a[0].p.Type`) === 3);
  g.R("probOpen.onoff = true; tab = 'p'; renderPanel()");
  const html = g.els.pbody.innerHTML, sec = html.slice(html.indexOf('data-kind="onoff"'), html.indexOf("Mixer: same names"));
  ck("Problems tab: its own block with widget, gesture and word, no Fix all", /No on\/off gesture/.test(sec) && /Long Press · Mute on\/off/.test(sec) && !/data-fxall="onoff"/.test(sec), sec.slice(0, 500));
  ck("it is not counted as an open problem", g.J("probTotal()") === title);
  /* Find & replace: another action, the gesture */
  const play = acts.find(a => a.w === "Play/stop");
  const na = gest => g.J(`(() => { const r = RA.find(x => x.name === ${J(play.name)}); const s = frNewAction(${J(act)}, r, ${J(gest)}); return [s.na.p.Type === 3, s.lost]; })()`);
  ck("replace the action: on/off is kept on Hold", na("Hold")[0] === true, J(na("Hold")));
  ck("replace the action: on/off is named as lost on Long Press", na("Long Press")[0] === false && na("Long Press")[1].includes("Mute on/off"), J(na("Long Press")));
  const plan = (from, to) => g.J(`(() => { E.drafts[${J(uid)}] = [{b: null, g: ${J(from)}, a: [${J(act)}]}];
        FR = {repl: ${J(to)}, gmode: ""};
      const run = new Function("frTicked", "manualFor", "return (" + frGesturePlan.toString() + ")")(() => [{r: {uid: ${J(uid)}, g: ${J(from)}}, i: 0}], () => ["Toggle", "Hold", "Long Press", "Double-Tap"]);
      const p = run(); FR = null; return p; })()`);
  ck("replace the gesture: to Double-Tap the row stays, with the reason", plan("Toggle", "Double-Tap").n === 0 && plan("Toggle", "Double-Tap").by[0].why === "no Mute on/off on Double-Tap", J(plan("Toggle", "Double-Tap")));
  ck("replace the gesture: to Hold it moves", plan("Toggle", "Hold").n === 1, J(plan("Toggle", "Hold")));
  /* the file says "Hold", every text on screen says "Press/Release" as in Loopy */
  ck("gesture words: Hold is shown as Press/Release, nothing else changes", g.J(`["Hold", "Hold#3", "Hold: Mute", "Long Press", "Release", "Toggle"].map(gWord)`).join("|") === "Press/Release|Press/Release#3|Press/Release: Mute|Long Press|Release|Toggle");
  ck("the label of a stored Hold is Press/Release", g.J(`gLabel(itemByUid(${J(uid)}), "Hold")`) === "Press/Release");
  ck("the gesture list: label Press/Release, value Hold", /<option value="Hold">Press\/Release/.test(g.J(`gestureOptions(itemByUid(${J(uid)}), [])`)) && !/>Hold/.test(g.J(`gestureOptions(itemByUid(${J(uid)}), [])`)));
  ck("moving actions: note and message use the word", !/\$\{(from|to)\}/.test(g.J("spMoveGesture.toString()")) && /gWord\(from\)/.test(g.J("spMoveGesture.toString()")));
  ck("Find & replace: the reason uses the word, the row gets the stored name", plan("Toggle", "Hold").by[0].neu.startsWith("Press/Release") && plan("Toggle", "Hold").by[0].key === "Hold", J(plan("Toggle", "Hold")));
}

/* ---- the dB control ---- */
{
  const g = page();
  const field = v => g.J(`teDbField('<input type="text" id="q" value="${v}">')`);
  ck("box, range text and slider", /<i>−60 … \+24 dB<\/i>/.test(field("0")) && /type="range" min="-60" max="24" step="0.1" value="0"/.test(field("0")));
  ck("silent sits at the left end", /value="-60"><\/span>/.test(field("−∞")) && !/dbs empty/.test(field("−∞")));
  ck("an empty box leaves the slider empty", /dbs empty/.test(field("")));
  g.R(`globalThis.P = (text, pos) => { const seen = []; return {seen, box: {value: text, dispatchEvent(){ seen.push(this.value); }}, bar: {classList: {toggle(){}, remove(){}}}, range: {value: String(pos)}}; };`);
  const slide = pos => g.J(`(() => { const p = P("", ${pos}); teDbSlide(p); return [p.box.value, teDbParse(p.box.value)]; })()`);
  ck("the slider lands on 0 dB close to the line", slide(1.2)[0] === "0" && slide(-1.4)[0] === "0" && slide(2)[0] === "2", J([slide(1.2), slide(-1.4)]));
  ck("left end = silent, right end = +24", slide(-60)[0] === "−∞" && slide(24)[0] === "24" && slide(-7.5)[0] === "-7.5", J([slide(-60), slide(24)]));
  ck("Reset to 0 dB writes once, and nothing when it is 0 already", g.J(`(() => { const p = P("-12", -12); teDbSet(p, "0"); teDbSet(p, "0"); return p.seen; })()`).join() === "0");
  /* every dB field of the mixer is that control */
  const strips = ["HardwareAudioSource", "PluginAudioSource", "Group", "AudioBus", "MasterOutputChannel"];
  strips.forEach(t => {
    const id = g.J(`T.strips(${J(t)})[0] || null`); if (!id) return;
    g.R(`setMode("setup"); tab = "m"; mxSel = ${J(id)}; mxSub = null; mxM = {kind: null, keys: []}; renderMixPanel(document.getElementById("pbody"))`);
    const html = g.els.pbody.innerHTML, ids = [...html.matchAll(/<input type="text" id="(mx(?:gain|ig|tg|vol))"/g)].map(x => x[1]);
    ck(t + " panel: every dB box has its slider", ids.length >= 1 && (html.match(/class="dbf"/g) || []).length === ids.length, ids.join());
  });
  /* values from box and slider, mixer and action, into the file */
  const inputs = g.J(`T.strips("HardwareAudioSource").filter(i => MO[i])`).slice(0, 4);
  const values = [["24", 24], ["0", 0], ["-60", -60], ["-7.5", -7.5]];
  const want = [];
  inputs.forEach((id, k) => {
    const [text] = values[k], gain = g.J(`gainRead(${J(text)})`);
    g.R(`commit(() => mxPut(${J(id)}, {gain: ${gain}}))`);
    want.push({t: "HardwareAudioSource", name: g.J(`mxStored(${J(id)})`), id, key: "gain", value: gain});
  });
  const uid = g.J(`(() => { for (let i = 0; i < D.pages.length; i++) for (const it of itemsOf(i)) if (it.kind === "button" && draftOf(it.uid).some(b => b.a.length && b.b !== null)) return it.uid; return null; })()`);
  const t = g.J(`"#" + T.strips("HardwareAudioSource")[0]`);
  g.R(`commit(() => { E.drafts = E.drafts || {}; const L = clone(draftOf(${J(uid)}));
    [24, 0, -60, -7.5].forEach(v => { const a = {act: "Audio Source Parameter", rname: (RA.find(r => fileId(r) === "Audio Source Parameter") || {}).name, subj: ${J(t)}, t: "Simultaneous", p: {Action: 1}, x: {}, o: {}};
      const p = P("", v); teDbSlide(p); teOptWrite(a, "Constant", "db", {value: p.box.value}); L[0].a.push(a); });
    E.drafts[${J(uid)}] = L; }); teApplyAll({quiet: true})`);
  write(g, "db", {want, uid, constants: [24, 0, null, -7.5]});
}

/* ---- the clip icon ---- */
{
  const g = page();
  const svg = (w, h) => g.J(`teClipIcon({loop: true}, ${w}, ${h})`);
  const size = s => Number(s.match(/width="(\d+)"/)[1]);
  ck("the icon is small and stays readable", [[20, 20], [60, 60], [120, 60], [300, 300]].every(([w, h]) => size(svg(w, h)) >= 10 && size(svg(w, h)) <= 16));
  const place = (name) => g.J(`(() => { const cls = new Set(); const ic = {classList: {add: c => cls.add(c), remove: c => cls.delete(c)},
      getBoundingClientRect: () => cls.has("right") ? {left: 85, right: 99, top: 85, bottom: 99} : {left: 1, right: 15, top: 85, bottom: 99}};
      const sp = {offsetWidth: 1, getBoundingClientRect: () => (${J(name)})}; teClipIconPlace({querySelector: s => s === ".ci" ? ic : sp}); return cls.has("right"); })()`);
  ck("name clear of the lower left corner: the icon stays there", place({left: 30, right: 70, top: 80, bottom: 95}) === false);
  ck("name in the lower left corner: the icon goes right", place({left: 5, right: 60, top: 80, bottom: 95}) === true);
  ck("name over both: the corner it covers less", place({left: 5, right: 88, top: 80, bottom: 95}) === true && place({left: 8, right: 99, top: 80, bottom: 95}) === false);
}
