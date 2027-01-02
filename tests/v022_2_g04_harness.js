"use strict";
/* Page side of test_v022_2_g04_mixer.py (SW-02, SW-06, SW-07, SW-08). usage: node v022_2_g04_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
/* the stub's Plugins page never counts as open, so its render() is let through in a copy of the page */
const fs = require("fs"), openPage = pageFile + ".g04.html";
fs.writeFileSync(openPage, fs.readFileSync(pageFile, "utf8").replace('if (!root.classList.contains("on")) return;\n    root.querySelectorAll("[data-v]")', 'root.querySelectorAll("[data-v]")'));
const load = makeLoader(openPage);
const okFetch = async () => ({json: async () => ({ok: true})});
const J = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(extra).slice(0, 900)); }
const g = load({dom: true, fetch: okFetch});
g.R(`mxMenu = function(ev, title, items){ globalThis.LAST = {title, items}; };
  globalThis.EV = {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5};
  globalThis.labels = () => LAST.items.filter(Array.isArray).map(x => x[0]);
  globalThis.item = l => LAST.items.find(x => Array.isArray(x) && x[0] === l);
  setMode("setup"); tab = "m";`);
const state = () => g.R("JSON.stringify(E)");
const panel = () => g.R(`document.getElementById("pbody").innerHTML`);
const strips = g.J(`mxOrder().filter(i => ["HardwareAudioSource", "PluginAudioSource", "AudioBus"].includes(mo(i).t))`);

/* SW-02: Show / Hide: the message has only its title */
{
  const s = g.J(`mxOrder().find(i => ["HardwareAudioSource","PluginAudioSource"].includes(mo(i).t)) || null`);
  if (s === null) console.log("SKIP no input");
  else {
    g.R(`stripMenu(EV, ${J(s)}); LAST.items.find(x => Array.isArray(x) && / button in layout$/.test(x[0]))[1]()`);
    const t = g.R(`document.getElementById("toast").innerHTML`);
    ck("SW-02: the message of Show / Hide button in layout has only its title", /button for /.test(t) && !/hidden key|iPad/.test(t), t);
    g.R("undo()");
  }
}
/* SW-07: buttons of one strip and of several strips */
{
  const s = strips[0];
  g.R(`mxM = {kind: null, keys: []}; mxSelect(${J(s)}); renderPanel();`);
  let h = panel();
  ck("SW-07: one strip has Duplicate…, Copy strip, Paste strip, Paste effects and sends", [">Duplicate…<", ">Copy strip<", ">Paste strip<", ">Paste effects and sends<"].every(x => h.includes(x)), h.slice(-700));
  ck("SW-07: both paste buttons are greyed with nothing copied", /disabled>Paste strip</.test(h) && /disabled>Paste effects and sends</.test(h), h.slice(-700));
  g.R(`teCopyItems([${J(s)}], false)[1][1]()`);
  h = panel();
  ck("SW-07: after Copy strip the panel offers Paste strip", h.includes(">Paste strip<") && !/disabled>Paste strip</.test(h), h.slice(-700));
  const before = state(), n = g.J("mxOrder().length");
  g.R(`teCopyItems([${J(s)}], false)[2][1]()`);
  ck("SW-07: Paste strip adds a strip", g.J("mxOrder().length") > n);
  g.R("undo()");
  ck("SW-07: one Ctrl+Z takes it back", state() === before);
  g.R(`mxSetMulti(${J(strips.slice(0, 2).map(i => "strip|" + i + "|" + i + "|"))}); renderPanel();`);
  h = panel();
  ck("SW-07: several strips: Duplicate…, Copy strips, Paste strip, Paste effects and sends", [">Duplicate…<", ">Copy strips<", ">Paste strip<", ">Paste effects and sends<"].every(x => h.includes(x)), h.slice(-900));
/* SW-08 */
  g.R(`multiMenu(EV, mxM.keys[0])`);
  const L = g.J("labels()");
  ck("SW-08: the menu of several strips has Mute all, Unmute all, Solo off", ["Mute all", "Unmute all", "Solo off"].every(x => L.includes(x)), L.join(" | "));
  const b2 = state();
  g.R(`item("Mute all")[1]()`);
  ck("SW-08: Mute all mutes the selected strips", g.J(`mxMultiKeys().every(k => mo(pk_(k).strip).muted === true)`));
  g.R("undo()");
  ck("SW-08: one Ctrl+Z takes it back", state() === b2);
  g.R("mxSetMulti([])");
}
/* SW-06: Replace with… */
{
  const fx = g.J(`mxOrder().flatMap(s => ["pre","post"].flatMap(w => (mo(s)[w] || []).map(f => [s, w, f]))).filter(x => teReplaceList([x[2]]).length)`);
  if (!fx.length) console.log("SKIP no effect that can be replaced");
  else {
    const [s, w, f] = fx[0];
    g.R(`fxMenu(EV, ${J(s)}, ${J(w)}, ${J(f)})`);
    ck("SW-06: the effect menu has Replace with…", g.J(`!!item("Replace with…") && !!item("Replace with…")[1]`), g.J("labels()").join(" | "));
    const want = g.J(`[...mxSwapOptions(${J(f)}).matchAll(/<option value="([^"]+)">/g)].map(m => m[1])`);
    g.R(`item("Replace with…")[1]()`);
    ck("SW-06: it opens the plugins of the panel's Plugin list", g.J("LAST.title") === "Replace with" && g.J("LAST.items.length") === want.length, g.J("labels()").join(" | "));
    ck("SW-06: no escaped text in the labels", g.J("labels()").every(t => !/&(amp|lt|gt|quot);/.test(t)));
    const src = want[0], before = state();
    g.R("LAST.items[0][1]()");
    ck("SW-06: picking one stages the same swap as the panel", g.J(`((E.mx.p || {})[${J(f)}] || {}).blobFrom || (E.mx.add[${J(f)}] || {}).copyOf || null`) === src);
    g.R("undo()");
    ck("SW-06: one Ctrl+Z takes it back", state() === before);
    const two = [...new Map(fx.map(x => [x[2], x])).values()].slice(0, 2);
    if (two.length === 2){
      g.R(`mxSetMulti(${J(two.map(([s, w, f]) => "fx|" + s + "|" + f + "|" + w))}); renderPanel(); multiMenu(EV, mxM.keys[0])`);
      ck("SW-06: several effects: menu and panel have Replace with…", g.J(`!!item("Replace with…")`) && panel().includes(">Replace with…<"), g.J("labels()").join(" | "));
      g.R(`item("Replace with…")[1]()`);
      const pick = g.J(`teReplaceList(${J(two.map(x => x[2]))}).map(x => x[0]).findIndex(v => !${J(two.map(x => x[2]))}.includes(v))`);
      if (pick >= 0){
        const b3 = state(), v = g.J(`teReplaceList(${J(two.map(x => x[2]))})[${pick}][0]`);
        g.R(`LAST.items[${pick}][1]()`);
        ck("SW-06: several effects are swapped together", two.every(x => g.J(`((E.mx.p || {})[${J(x[2])}] || {}).blobFrom || null`) === v));
        g.R("undo()");
        ck("SW-06: ... and one Ctrl+Z takes all back", state() === b3);
      }
      g.R("mxSetMulti([])");
    } else console.log("SKIP only one effect that can be replaced");
    /* Plugins view: chip menu, side panel of one effect and of several */
    const el = id => `document.getElementById("${id}")`;
    g.R(`PLUGINS_TAB.V.view = "chains"; PLUGINS_TAB.render();`);
    const chips = `${el("plmain")}.querySelectorAll("[data-chip]")`;
    if (!g.J(`${chips}.length`)) console.log("SKIP no chip in the Plugins view");
    else {
      const id = g.R(`${chips}[0].dataset.chip.split("|")[0]`);
      g.R(`${chips}[0].oncontextmenu(EV)`);
      ck("SW-06: Plugins view: the chip menu has Replace with…", g.R(`${el("plctx")}.innerHTML`).includes(">Replace with…<"), g.R(`${el("plctx")}.innerHTML`));
      g.R(`${chips}[0].onclick(EV)`);
      const side = () => g.R(`${el("plside")}.innerHTML`);
      ck("SW-06: Plugins view: the panel of one effect has Replace with…", side().includes('data-op="replace"'), side());
      g.R(`LAST = null; ${el("plside")}.querySelectorAll("[data-op]").find(b => b.dataset.op === "replace").onclick(EV)`);
      ck("SW-06: ... and it opens the same list", g.J("!!LAST && LAST.title === 'Replace with'") && g.J("LAST.items.length") === g.J(`teReplaceList([${J(id)}]).length`));
      if (g.J(`${chips}.length`) > 1){
        g.R(`${chips}[1].onclick(Object.assign({ctrlKey: true}, EV))`);
        ck("SW-06: Plugins view: the panel of several effects has Replace with…", side().includes('data-b="replace"'), side());
        g.R(`LAST = null; ${el("plside")}.querySelectorAll("[data-b]").find(b => b.dataset.b === "replace").onclick(EV)`);
        ck("SW-06: ... and it opens the list", g.J("!!LAST && LAST.title === 'Replace with'"));
      }
    }
  }
}
