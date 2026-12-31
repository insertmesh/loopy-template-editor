"use strict";
/* Page side of test_v021_4.py: send menus and buttons, letters after hardware inputs and plugin strips, "Selection type", no Tools entry for
   Find & replace, no scrolling on a click in the mixer, a strip selected by its controls, renaming plugin strips, monitoring.
   usage: node v021_4_harness.js <rendered page.html> <tests dir> <out dir> [readback]
   Writes <out>/<name>.json = {payload, ...} for the writer side. */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir, mode] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = makeLoader(pageFile);
const okFetch = async () => ({json: async () => ({ok: true})});
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
function page(){
  const g = load({dom: true, fetch: okFetch});
  g.R(`globalThis.T = {
    strips: t => mxOrder().filter(i => mo(i) && mo(i).t === t && !isDelMx(i)),
    sends: i => (mo(i).sends || []).map(s => [String(mo(s).bus), mo(s).amount || 0, mo(s).pos]),
    payload: () => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; }
  };
  globalThis.MENU = null;
  mxMenu = function(ev, title, items){ MENU = items.filter(x => Array.isArray(x)); };
  globalThis.EV = () => ({preventDefault(){}, stopPropagation(){}, clientX: 10, clientY: 10, button: 0});
  globalThis.item = label => (MENU || []).find(x => x[0] === label) || null;
  globalThis.mstate = label => { const x = item(label); return !x ? "none" : x[1] ? "on" : "off"; };`);
  return g;
}
function write(g, name, data){
  const r = g.J("T.payload()");
  ck(name + ": the safety net names nothing that would be left out", r.missed.length === 0, r.missed.join(" | "));
  fs.writeFileSync(path.join(outDir, name + ".json"), J(Object.assign({payload: r.P}, data)));
}

if (mode === "readback"){   // the saved file, opened again
  const g = page(), want = JSON.parse(fs.readFileSync(path.join(outDir, "readback.in"), "utf8"));
  const bad = want.filter(w => g.J(`mo(${J(w.id)}) ? [mxStored(${J(w.id)}), mxName(${J(w.id)})] : null`) === null || g.J(`mxStored(${J(w.id)})`) !== w.name);
  ck("reopened: renamed strips show their new name", want.length > 0 && !bad.length, J(bad));
  ck("reopened: the Name field holds the name without a letter", want.every(w => { const h = g.J(`(() => { mxSel = ${J(w.id)}; mxSub = null; const P = document.createElement("div"); renderMixPanel(P); return P.innerHTML; })()`); return h.includes('id="mxname" value="' + w.name + '"'); }));
  process.exit(0);
}

if (mode && mode.startsWith("mon")){   // monitoring, in three saves; each step starts from the file the one before saved
  const g = page(), ins = g.J(`T.strips("HardwareAudioSource").filter(i => MO[i])`);
  const set = (id, v) => g.R(`mxSet(${J(id)}, {monitor: ${v}})`);
  if (mode === "mon1"){ const two = ins.slice(0, 2); two.forEach(id => { if (!g.J(`!!mo(${J(id)}).monitor`)) set(id, true); }); set(two[0], false); set(two[1], false); write(g, "mon1", {ids: two}); }
  else {
    const two = JSON.parse(fs.readFileSync(path.join(outDir, "mon1.json"), "utf8")).ids;
    if (mode === "mon2"){
      set(two[0], true);
      const made = g.J(`mxAddStrip("HardwareAudioSource")`); set(made, true);
      const copy = g.J(`teDuplicate([${J(two[0])}], 1, false)`)[0];
      write(g, "mon2", {ids: two, news: [g.J(`mxStored(${J(made)})`), g.J(`mxStored(${J(copy)})`)]});
    } else { set(two[0], false); write(g, "mon3", {ids: two}); }
  }
  process.exit(0);
}

/* ---------- 1: copy / paste sends in every menu and in the Mixer tab ---------- */
{
  const g = page();
  const src = g.J(`T.strips("HardwareAudioSource").concat(T.strips("PluginAudioSource"), T.strips("Group")).filter(i => MO[i] && teTakesSends(i)).sort((a, b) => mo(b).sends.length - mo(a).sends.length)[0] || null`);
  const n = src ? g.J(`teLiveSends(${J(src)}).length`) : 0;
  if (n < 1) console.log("SKIP no strip with a send");
  else {
    const sid = g.J(`teLiveSends(${J(src)})[0]`), other = g.J(`mxOrder().find(i => i !== ${J(src)} && MO[i] && teTakesSends(i) && !teLiveSends(i).length) || mxOrder().find(i => i !== ${J(src)} && MO[i] && teTakesSends(i))`);
    g.R(`sendMenu(EV(), ${J(src)}, ${J(sid)})`);
    ck("send menu: Copy send, Copy all sends, Paste sends", g.J(`[mstate("Copy send"), mstate("Copy all sends"), mstate("Paste sends")]`).join() === "on,on,off", g.J("MENU.map(x=>x[0])").join(" / "));
    g.R(`item("Copy all sends")[1]()`);
    ck("send menu: Copy all sends takes all sends of its strip", g.J("teSendClip.length") === n);
    g.R(`sendMenu(EV(), ${J(src)}, ${J(sid)})`);
    ck("send menu: Paste sends is possible once something is copied", g.J(`mstate("Paste sends")`) === "on");
    g.R(`mxM = {kind: "send", keys: [${J("send|" + src + "|" + sid + "|")}, "send|" + ${J(src)} + "|" + teLiveSends(${J(src)}).slice(-1)[0] + "|"]}; multiMenu(EV(), mxM.keys[0])`);
    ck("menu of several sends: Copy sends, Copy all sends, Paste sends", g.J(`[mstate("Copy sends"), mstate("Copy all sends"), mstate("Paste sends")]`).join() === "on,on,on", g.J("MENU.map(x=>x[0])").join(" / "));
    g.R("mxM = {kind: null, keys: []}");
    g.R(`addMenu(EV(), ${J(src)}, "sends")`);
    ck("menu of the Sends row: Copy all sends and Paste sends", g.J(`[mstate("Copy all sends"), mstate("Paste sends")]`).join() === "on,on", g.J("MENU.map(x=>x[0])").join(" / "));
    g.R(`addMenu(EV(), [${J(src)}, ${J(other)}], "sends")`);
    ck("menu of the Sends row, several strips: Paste sends only", g.J(`[mstate("Copy all sends"), mstate("Paste sends")]`).join() === "none,on");
    g.R(`stripMenu(EV(), ${J(src)})`);
    ck("strip menu: Copy all sends and Paste sends, as before", g.J(`[mstate("Copy all sends"), mstate("Paste sends")]`).join() === "on,on");
    /* the Mixer tab */
    const panel = expr => g.J(`(() => { ${expr}; const P = document.createElement("div"); renderMixPanel(P); globalThis.P = P;
      const b = a => P.querySelectorAll("[" + a + "]").map(x => ({label: P.innerHTML.includes(">Copy sends</button>"), disabled: x.disabled, list: x.dataset[a.slice(5)]}));
      return {copy: b("data-tesc"), paste: b("data-tesp"), html: P.innerHTML}; })()`);
    g.R("teSendClip = null");
    let p = panel(`mxM = {kind: null, keys: []}; mxSel = ${J(src)}; mxSub = null`);
    ck("Mixer tab, a strip: Copy sends and Paste sends, Paste greyed out with nothing copied", p.copy.length === 1 && p.paste.length === 1 && !p.copy[0].disabled && p.paste[0].disabled && p.html.includes(">Paste sends</button>"), J([p.copy, p.paste]));
    g.R(`P.querySelectorAll("[data-tesc]")[0].onclick()`);
    ck("Mixer tab, a strip: Copy sends copies all of its sends", g.J("teSendClip.length") === n);
    p = panel(`mxSel = ${J(src)}; mxSub = {kind: "send", id: ${J(sid)}, strip: ${J(src)}}`);
    ck("Mixer tab, a send: one pair of buttons, Copy sends takes that send", p.copy.length === 1 && p.paste.length === 1 && p.copy[0].list === sid, J([p.copy, p.paste]));
    g.R(`P.querySelectorAll("[data-tesc]")[0].onclick()`);
    ck("Mixer tab, a send: ... one send is copied", g.J("teSendClip.length") === 1);
    p = panel(`mxSub = null; mxM = {kind: "strip", keys: [${J("strip|" + src + "|" + src + "|")}, ${J("strip|" + other + "|" + other + "|")}]}`);
    ck("Mixer tab, several strips: only Paste sends is active", p.copy.length === 1 && p.copy[0].disabled && p.paste.length === 1 && !p.paste[0].disabled, J([p.copy, p.paste]));
    p = panel(`mxM = {kind: "send", keys: [${J("send|" + src + "|" + sid + "|")}]}`);
    ck("Mixer tab, several sends: Copy sends and Paste sends", p.copy.length === 1 && !p.copy[0].disabled && p.paste.length === 1 && !p.paste[0].disabled, J([p.copy, p.paste]));
    g.R("mxM = {kind: null, keys: []}; teSendClip = null");
  }
}

/* ---------- 2: letters Loopy adds on screen ---------- */
{
  const g = page();
  const ins = g.J(`T.strips("HardwareAudioSource").filter(i => MO[i])`);
  if (!ins.length) console.log("SKIP no hardware input");
  else {
    const a = ins[0], cfg = {"Test device": "{6-7}"};
    g.R(`commit(() => mxPut(${J(a)}, {inputConf: ${J(cfg)}, name: "Same"}))`);
    ck("letters: an input alone on its channels has none", g.J(`mxName(${J(a)})`) === "Same", g.J(`mxName(${J(a)})`));
    const made = g.J(`teDuplicate([${J(a)}], 2, false)`);
    ck("letters: copies keep the stored name", made.every(m => g.J(`mxStored(${J(m)})`) === "Same"));
    ck("letters: the group is lettered A, B, C in order of creation", J([a].concat(made).map(i => g.J(`mxName(${J(i)})`))) === J(["Same A", "Same B", "Same C"]), J([a].concat(made).map(i => g.J(`mxName(${J(i)})`))));
    g.R(`commit(() => mxPut(${J(made[1])}, {name: "Other"}))`);
    ck("letters: a different name on the same channels is lettered too", g.J(`mxName(${J(made[1])})`) === "Other C", g.J(`mxName(${J(made[1])})`));
    g.R(`renderMixer()`);
    ck("letters: the mixer strip shows them", g.J(`document.getElementById("mxstrips").innerHTML`).includes("<em>Same B</em>"));
    ck("letters: menus, selection lists and action targets show them", g.J(`itemLabel(${J("strip|" + made[0] + "|" + made[0] + "|")})`).endsWith("Same B")
      && g.J(`(stripMenu(EV(), ${J(a)}), RT.sources.some(x => x.name === "Same A"))`) === true, g.J("RT.sources.map(x => x.name)").join(", "));
    const h = g.J(`(() => { mxSel = ${J(a)}; mxSub = null; const P = document.createElement("div"); renderMixPanel(P); return P.innerHTML; })()`);
    ck("letters: the panel title shows the letter, the Name field does not", h.includes('id="mxname" value="Same"') && h.includes("Same A</h4>"), h.slice(0, 300));
    g.R(`mxDelete(${J(made[0])}); mxDelete(${J(made[1])})`); g.answer();
    ck("letters: one left alone loses it", g.J(`mxName(${J(a)})`) === "Same", g.J(`mxName(${J(a)})`));
  }
  const inst = g.J(`T.strips("PluginAudioSource").filter(i => MO[i] && MO[i].comp)`);
  if (inst.length){
    const i = inst[0], made = g.J(`teDuplicate([${J(i)}], 1, false)`)[0];
    g.R(`commit(() => mxPut(${J(made)}, {name: "Own title"}))`);
    ck("letters: instruments of one plugin are lettered, also with different titles", / [A-Z]$/.test(g.J(`mxName(${J(i)})`)) && /^Own title [A-Z]$/.test(g.J(`mxName(${J(made)})`)), J([g.J(`mxName(${J(i)})`), g.J(`mxName(${J(made)})`)]));
    ck("letters: a renamed plugin strip stores the name without a letter", g.J(`mxStored(${J(made)})`) === "Own title");
  } else console.log("SKIP no instrument");
}
{
  const g = page();
  const ins = g.J(`T.strips("HardwareAudioSource").filter(i => MO[i])`);
  if (ins.length){
    // the channels of an input of the file are read-only in the editor: one that has stored channels is copied, else they are set on the file object
    const a = ins.find(i => g.J(`Object.keys(mo(${J(i)}).inCfg || {}).length > 0`)) || ins[0];
    g.R(`if (!Object.keys(mo(${J(a)}).inCfg || {}).length) MO[${J(a)}].inCfg = {"Test device": "{6-7}"}`);
    const made = g.J(`teDuplicate([${J(a)}], 2, false)`);
    write(g, "copies", {from: a, made: made.length, name: g.J(`mxStored(${J(a)})`)});
  }
}

/* ---------- 3: "Selection type" ---------- */
{
  const g = page();
  const html = fs.readFileSync(pageFile, "utf8");
  ck("Selection type: one button after Redo, two icons, its text", /id="redo"[^>]*>[^<]*<\/button><button class="tb" id="seltype">/.test(html) && (html.match(/class="sti/g) || []).length === 2 && html.includes("</span> Selection type</button>"));
  g.R(`setMode("setup"); globalThis.L = {}; addEventListener = (t, f) => { L[t] = f; }; removeEventListener = t => { delete L[t]; };
    globalThis.moves = 0; globalThis.resizes = 0; startMove = () => { moves++; }; startResize = () => { resizes++; };
    globalThis.widget = uid => ({closest: s => s === ".w" ? {_it: {uid}} : null});
    globalThis.handle = {closest: s => s === ".rh" || s === ".w" ? {} : null};
    globalThis.down = (target, mods) => stagePointerDown(Object.assign(EV(), {target}, mods || {}));
    globalThis.up = () => { const f = L.pointerup; if (f) f({clientX: 10, clientY: 10}); };`);
  const uids = g.J("itemsOf(cur).slice(0, 3).map(i => i.uid)");
  if (uids.length < 2) console.log("SKIP fewer than two widgets on the page");
  else {
    g.R(`sel = new Set(); down(widget(${J(uids[0])})); up()`);
    ck("Select: a press on a widget selects it and starts a move", g.J("[...sel]").join() === String(uids[0]) && g.J("moves") === 1);
    g.R("down(handle)");
    ck("Select: a press on a resize handle resizes", g.J("resizes") === 1);
    g.R("teSelType(true); moves = 0; resizes = 0; sel = new Set()");
    g.R(`down(widget(${J(uids[0])})); up()`);
    ck("Marquee select: a click without a drag still selects the widget, nothing moves", g.J("[...sel]").join() === String(uids[0]) && g.J("moves") === 0);
    g.R(`down(widget(${J(uids[1])}), {shiftKey: true}); up()`);
    ck("Marquee select: Shift+click adds it", g.J("sel.size") === 2);
    g.R(`down(widget(${J(uids[0])})); up()`);
    ck("Marquee select: a plain click on one of several selected widgets selects only that one", g.J("[...sel]").join() === String(uids[0]) && g.J("moves") === 0);
    g.R(`down(widget(${J(uids[1])}), {shiftKey: true}); up()`);
    g.R(`down(widget(${J(uids[1])}), {ctrlKey: true}); up()`);
    ck("Marquee select: Ctrl+click takes it away again", g.J("[...sel]").join() === String(uids[0]));
    g.R(`down(widget(${J(uids[1])})); L.pointermove({clientX: 400, clientY: 300})`);
    ck("Marquee select: a drag from a widget draws the marquee", g.J(`document.getElementById("marq").style.display`) === "block");
    g.R("up()");
    ck("Marquee select: ... and moves nothing", g.J("moves") === 0 && g.J("resizes") === 0 && !g.J("undoS.length"));
    g.R(`sel = new Set([${J(uids[0])}]); down(handle); L.pointermove({clientX: 400, clientY: 300}); up()`);
    ck("Marquee select: a drag from a resize handle draws the marquee too", g.J("resizes") === 0);
    g.R(`sel = new Set([${J(uids[0])}]); down(handle); up()`);
    ck("Marquee select: a click on a resize handle leaves the selection", g.J("[...sel]").join() === String(uids[0]));
    g.R(`teSelType(false); down(widget(${J(uids[0])})); up()`);
    ck("back to Select: a press on a widget starts a move again", g.J("moves") === 1);
  }
}

/* ---------- 4: Find & replace is not repeated in the Tools menu ---------- */
{
  const html = fs.readFileSync(pageFile, "utf8");
  ck("Find & replace: no Tools entry, the top bar button stays", !html.includes("frbtn") && html.includes('id="frtop"'));
}

/* ---------- 5 and 6: clicks in the mixer ---------- */
{
  const g = page();
  g.R(`mxToggle(true); globalThis.H = {}; globalThis.L = {}; const W = document.getElementById("mxstrips");
    W.addEventListener = (t, f) => { H[t] = f; }; mxBind(); addEventListener = (t, f) => { L[t] = f; }; removeEventListener = t => { delete L[t]; };
    globalThis.scrolled = 0; globalThis.pos = {left: 2000, right: 2100};
    const q = document.querySelector;
    document.querySelector = s => /^#mxstrips \\[data-strip=/.test(s) ? {getBoundingClientRect: () => pos, scrollIntoView: () => { scrolled++; }} : q(s);
    /* a clicked element: tags = the selectors it matches itself, inside the strip id */
    globalThis.at = (id, tags, data) => {
      const strip = {dataset: {strip: id}, tags: [".strip", "[data-strip]"]};
      const el = {dataset: data || {}, tags: tags, parentStrip: strip, querySelector: () => ({style: {}}), parentNode: {querySelector: () => ({})}};
      el.closest = sel => { const want = sel.split(",").map(x => x.trim()); return [el, strip].find(x => x.tags.some(t => want.includes(t))) || null; };
      return el;
    };
    globalThis.click = (target, mods) => H.click(Object.assign(EV(), {target}, mods || {}));`);
  const ids = g.J(`T.strips("HardwareAudioSource").concat(T.strips("AudioBus")).filter(i => MO[i])`);
  if (ids.length < 3) console.log("SKIP fewer than three audio strips");
  else {
    const [a, b, c] = ids;
    g.R(`click(at(${J(a)}, ["[data-strip]", ".sth", "[data-mi]"], {strip: ${J(a)}, mi: "strip|" + ${J(a)} + "|" + ${J(a)} + "|"}))`);
    ck("a click on a strip selects it and does not scroll", g.J("mxSel") === a && g.J("scrolled") === 0);
    g.R(`mxSelect(${J(b)})`);
    ck("selected from somewhere else and out of view: scrolled into view", g.J("scrolled") === 1);
    g.R(`pos = {left: 700, right: 900}; mxSelect(${J(c)})`);
    ck("selected from somewhere else, visible in part: the mixer stays where it is", g.J("scrolled") === 1);
    g.R(`pos = {left: 2000, right: 2100}`);
    const undo = () => g.J("undoS.length");
    let u = undo(), muted = g.J(`!!mo(${J(a)}).muted`);
    g.R(`click(at(${J(a)}, ["[data-mute]"], {mute: ${J(a)}}))`);
    ck("mute: switches and selects the strip, one undo step", g.J("mxSel") === a && g.J(`!!mo(${J(a)}).muted`) === !muted && undo() === u + 1);
    u = undo();
    g.R(`click(at(${J(b)}, ["[data-solo]"], {solo: ${J(b)}}))`);
    ck("solo: switches and selects the strip", g.J("mxSel") === b && undo() === u + 1);
    u = undo();
    g.R(`click(at(${J(c)}, [".fad", "[data-fad]"], {fad: ${J(c)}}))`);
    ck("a click on a fader selects the strip, no undo step", g.J("mxSel") === c && undo() === u);
    g.R(`click(at(${J(a)}, [".bal", "[data-bal]"], {bal: ${J(a)}}))`);
    ck("a click on the balance selects the strip", g.J("mxSel") === a && undo() === u);
    g.R(`(() => { const fd = at(${J(b)}, [".fad", "[data-fad]"], {fad: ${J(b)}}); fd.querySelector = s => s === ".track_" ? {getBoundingClientRect: () => ({height: 100})} : {style: {}};
      H.pointerdown(Object.assign(EV(), {target: fd})); L.pointermove({clientX: 10, clientY: 60}); L.pointerup({clientX: 10, clientY: 60}); })()`);
    ck("a fader drag still moves the fader, selects the strip and is one undo step", g.J("mxSel") === b && undo() === u + 1, J([g.J("mxSel"), undo() - u]));
    g.R(`mxSetMulti(["strip|" + ${J(a)} + "|" + ${J(a)} + "|", "strip|" + ${J(b)} + "|" + ${J(b)} + "|"])`);
    g.R(`click(at(${J(a)}, ["[data-mute]"], {mute: ${J(a)}}))`);
    ck("a control of a strip inside a multi-selection leaves the selection", g.J("mxM.keys.length") === 2);
    g.R(`click(at(${J(c)}, ["[data-strip]", ".sth", "[data-mi]"], {mi: "strip|" + ${J(c)} + "|" + ${J(c)} + "|"}), {ctrlKey: true})`);
    ck("Ctrl+click still selects several", g.J("mxM.keys.length") === 3);
    g.R(`click(at(${J(c)}, ["[data-solo]"], {solo: ${J(c)}})); mxM = {kind: null, keys: []}`);
    const withSend = g.J(`mxOrder().find(i => MO[i] && teLiveSends(i).length && i !== mxSel) || null`);
    if (withSend){
      const sid = g.J(`teLiveSends(${J(withSend)})[0]`);
      g.R(`click(at(${J(withSend)}, ["[data-send]", "[data-mi]"], {send: ${J(sid)}, s: ${J(withSend)}, mi: "send|x|x|"}))`);
      ck("a click on a send still selects the send", g.J("mxSub && mxSub.kind === 'send' && mxSub.id") === sid);
    }
  }
}

/* ---------- 7: renaming plugin strips ---------- */
{
  const g = page(), want = [];
  [["PluginAudioSource", "New instrument name"], ["PluginMIDISource", "New MIDI plugin name"], ["HardwareAudioSource", "New input name"], ["AudioBus", "New bus name"]].forEach(([t, name]) => {
    const id = g.J(`T.strips(${J(t)}).find(i => MO[i]) || null`);
    if (!id) return console.log("SKIP no " + t);
    g.R(`(() => { mxSel = ${J(id)}; mxSub = null; mxM = {kind: null, keys: []}; const P = document.createElement("div"); P.querySelector = s => (P[s] = P[s] || {}); renderMixPanel(P); P["#mxname"].onchange({target: {value: ${J(name)}}}); })()`);
    want.push({id, name, t});
  });
  write(g, "names", {want});
  const inst = g.J(`T.strips("PluginAudioSource").find(i => MO[i]) || null`);
  if (inst){
    const g2 = page(), sent = () => g2.J(`mxPatchPayload(${J(inst)}, null)`);
    g2.R(`mxSet(${J(inst)}, {name: "Swapped", module: "Swapped", comp: "x", lib: "test-entry"})`);
    ck("swap from the library alone: no title is written", !("name" in sent()), J(sent()));
    g2.R(`mxSet(${J(inst)}, {name: "Typed after the swap"})`);
    ck("renamed after a swap from the library: the typed title is written", sent().name === "Typed after the swap" && sent().lib === "test-entry", J(sent()));
  }
}

