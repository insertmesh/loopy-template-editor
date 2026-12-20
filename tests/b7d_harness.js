"use strict";
/* Browser-free checks for build 7, part D (called by tests/test_b7d_visibility.py and tests/test_b7d_nav.py).
   usage: node b7d_harness.js <vis|nav> <rendered page.html>
   The REAL generated page runs in a stubbed DOM (no browser, no server, no file written). The stub has a working classList and style so the
   page's own overlay / modal state can be read. Mixer, controller and plugins pages are the page's own code. */
const vm = require("vm"), fs = require("fs");
const [section, pageFile] = process.argv.slice(2);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };

function loadPage(opts){
  opts = opts || {};
  const html = fs.readFileSync(pageFile, "utf8");
  const scripts = []; const re = /<script>([\s\S]*?)<\/script>/g; let m; while ((m = re.exec(html))) scripts.push(m[1]);
  const store = {}, fetchLog = [], timers = [], reloads = [];
  const ls = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }};
  const els = {};
  function mk(id){
    const cls = new Set();
    const o = {style: {setProperty(){}, removeProperty(){}}, dataset: {}, children: [], childNodes: [], id, _h: "", textContent: "", value: "", disabled: false, checked: false,
      clientWidth: 800, clientHeight: 600, options: [], offsetWidth: 100, offsetHeight: 30,
      classList: {add(...a){ a.forEach(x => cls.add(x)); }, remove(...a){ a.forEach(x => cls.delete(x)); }, toggle(c, f){ const on = f === undefined ? !cls.has(c) : !!f; on ? cls.add(c) : cls.delete(c); return on; }, contains: c => cls.has(c)},
      set innerHTML(v){ this._h = String(v); }, get innerHTML(){ return this._h; },
      appendChild(c){ return c; }, prepend(){}, remove(){}, insertAdjacentHTML(){}, insertAdjacentElement(){}, append(){}, addEventListener(){}, removeEventListener(){},
      setAttribute(){}, getAttribute(){ return null; }, querySelector(s){ return els["q:" + s] || (els["q:" + s] = mk(null)); }, querySelectorAll(){ return []; },
      getBoundingClientRect(){ return {left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600}; }, focus(){}, blur(){}, scrollIntoView(){}, click(){ if (this.onclick) this.onclick({target: this, stopPropagation(){}}); },
      closest(){ return null; }, isConnected: true, get parentNode(){ return els.__parent || (els.__parent = mk("__parent")); }, insertBefore(c){ return c; }, nextSibling: null, previousSibling: null, firstChild: null, lastChild: null};
    return o;
  }
  const doc = {getElementById: id => els[id] || (els[id] = mk(id)), createElement: () => mk(null), body: mk("body"), head: mk("head"), documentElement: mk("html"),
    querySelector: s => els["q:" + s] || (els["q:" + s] = mk(null)), querySelectorAll: () => [], addEventListener(){}, removeEventListener(){}, createTextNode: () => ({}), activeElement: null, title: ""};
  const win = {addEventListener(){}, removeEventListener(){}, innerWidth: 1280, innerHeight: 800, localStorage: ls, location: {reload(){ reloads.push(1); }, href: "http://127.0.0.1/", search: ""},
    matchMedia: () => ({matches: false, addListener(){}}), requestAnimationFrame: f => 0, getComputedStyle: () => ({}), navigator: {clipboard: {writeText(){}}}};
  win.window = win; win.parent = win; win.top = win; win.document = doc; win.self = win;
  const fetchImpl = opts.fetch || (async () => ({json: async () => ({ok: true})}));
  const ctx = vm.createContext(Object.assign(win, {document: doc, localStorage: ls, console, JSON, Math, Object, Array, Set, Map, String, Number, Date, RegExp, Error, Promise, Symbol, parseInt, parseFloat, isNaN, Intl,
    performance, setTimeout: (f, t) => { timers.push(f); return timers.length; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){},
    fetch: async (url, o) => { fetchLog.push({url, body: o && o.body ? JSON.parse(o.body) : null}); return fetchImpl(url, o); },
    alert(){}, confirm: () => true, prompt: () => null, ResizeObserver: function(){ this.observe = () => {}; }, MutationObserver: function(){ this.observe = () => {}; }, Image: function(){}, Blob: function(){},
    URL: {createObjectURL(){ return ""; }}, CustomEvent: function(){}, Event: function(){}, FileReader: function(){}, BroadcastChannel: function(){ this.postMessage = () => {}; }, TextEncoder, TextDecoder}));
  const errs = [];
  scripts.forEach((s, i) => { try { vm.runInContext(s, ctx, {filename: "script" + i}); } catch (e) { errs.push(i + ": " + e.message); } });
  const R = expr => vm.runInContext(expr, ctx);
  const J = expr => JSON.parse(vm.runInContext("JSON.stringify(" + expr + ")", ctx));
  return {ctx, R, J, fetchLog, timers, reloads, errs, els, doc};
}

/* ====================================================== visibility ====================================================== */
async function vis(){
  const pg = loadPage(), {R, J} = pg;
  ck("V0 the page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  R("mxToggle(true)");
  // picks: effects (distinct instances) and eye-kind strips from the real sample
  const P = J(`(()=>{ const fx = [...new Set(allFx())].filter(f=>mo(f).t=="Effect"); const st = mxStrips().filter(s=>MX_EYE_KINDS.includes(mo(s).t) && mo(s).t!="Effect");
    const own = f => fxOwners(f)[0]; return {fx: fx.slice(0,4), st: st.slice(0,3), own: fx.slice(0,4).map(own), colour: mxStrips().find(s=>!MX_EYE_KINDS.includes(mo(s).t))}; })()`);
  ck("V1 the sample has effects and eye-kind strips to test with", P.fx.length >= 3 && P.st.length >= 2, JSON.stringify(P));
  const H = ids => ids.map(id => R(`mxHiddenOf(${JSON.stringify(id)})`));
  const U = () => R("undoS.length");

  /* --- an effect picked in the mixer shows the Visibility button, same state as the eye --- */
  const f0 = P.fx[0], s0 = P.own[0][0], w0 = P.own[0][1];
  const sub = () => R(`subPanel({kind:"fx", id:${JSON.stringify(f0)}, where:${JSON.stringify(w0)}, strip:${JSON.stringify(s0)}})`);
  ck("V2 the effect's side panel has a Visibility button with the state of the eye", /id="sfxvis"/.test(sub()) && sub().includes(R(`mxHiddenOf(${JSON.stringify(f0)})`) ? ">Hidden<" : ">Shown<"));
  const u0 = U(), h0 = R(`mxHiddenOf(${JSON.stringify(f0)})`);
  R(`mxEyeToggle(${JSON.stringify(f0)})`);
  ck("V3 the button's action (the eye's toggle) flips the state in ONE undo step and the panel shows the new state", R(`mxHiddenOf(${JSON.stringify(f0)})`) === !h0 && U() === u0 + 1 && sub().includes(h0 ? ">Shown<" : ">Hidden<"));
  R("undo()");
  ck("V4 undo puts it back", R(`mxHiddenOf(${JSON.stringify(f0)})`) === h0 && U() === u0);
  ck("V5 the strip's own Visibility button is still there (build 6)", /id="mxvis"/.test(fs.readFileSync(pageFile, "utf8")) && R(`MX_EYE_KINDS.includes(mo(${JSON.stringify(P.st[0])}).t)`));

  /* --- several selected items: ONE button, one undo step --- */
  const fxIds = P.fx.slice(0, 3), strIds = P.st.slice(0, 2);
  R(`mxSet(${JSON.stringify(fxIds[0])}, {hidden:true})`); R(`mxSet(${JSON.stringify(fxIds[1])}, {hidden:false})`);   // mixed state
  const keysFx = fxIds.map((f, i) => `fx|${P.own[i][0]}|${f}|${P.own[i][1]}`), keysSt = strIds.map(s => `strip|${s}|${s}|`);
  const panel = () => { const p = {innerHTML: "", querySelector(){ return null; }, querySelectorAll(){ return []; }}; R("(P=>multiPanel(P))").call(null, p); return p.innerHTML; };
  R(`mxSetMulti(${JSON.stringify(keysFx)})`);
  const hh = panel();
  ck("V6 a selection of effects has ONE visibility button (mixed state: 'Show all')", /id="mmvis">Show all</.test(hh) && (hh.match(/id="mmvis"/g) || []).length === 1, hh.slice(-300));
  let u1 = U();
  R(`mxEyeBatchToggle(mxKeyEyeIds(mxM.keys))`);
  ck("V7 one click shows all of them, in ONE undo step", H(fxIds).every(x => x === false) && U() === u1 + 1, JSON.stringify(H(fxIds)) + " " + (U() - u1));
  ck("V8 now all are shown: the button says 'Hide all'", /id="mmvis">Hide all</.test(panel()));
  u1 = U(); R(`mxEyeBatchToggle(mxKeyEyeIds(mxM.keys))`);
  ck("V9 the next click hides all of them (one undo step)", H(fxIds).every(x => x === true) && U() === u1 + 1);
  R("undo()");
  ck("V10 one undo puts the whole batch back (all shown again)", H(fxIds).every(x => x === false));
  R("undo()"); R("undo()"); R("undo()");
  R(`mxSetMulti(${JSON.stringify(keysSt)})`);
  const sp = panel();
  ck("V11 a selection of strips has the same button", /id="mmvis">(Show|Hide) all</.test(sp));
  u1 = U(); const before = H(strIds); R(`mxEyeBatchToggle(mxKeyEyeIds(mxM.keys))`);
  ck("V12 strips: all set to the same state in one undo step", new Set(H(strIds)).size === 1 && U() === u1 + 1, JSON.stringify(before) + " -> " + JSON.stringify(H(strIds)));
  R("undo()");
  ck("V13 undo restores each strip's own state", JSON.stringify(H(strIds)) === JSON.stringify(before));
  R(`mxSetMulti(${JSON.stringify([`strip|${P.colour}|${P.colour}|`])})`);
  ck("V14 a selection with nothing that can be shown / hidden (a colour) has no button", !/id="mmvis"/.test(panel()));
  R("mxSetMulti([])");

  /* --- right-click --- */
  R(`window.__menu = null; mxMenu = (e, title, items) => { window.__menu = {title, items: items.map(i => Array.isArray(i) ? i[0] : i)}; }`);
  const lab = () => (J("window.__menu") || {items: []}).items.filter(x => typeof x === "string");
  R(`mxSet(${JSON.stringify(fxIds[0])}, {hidden:true})`);
  R(`fxMenu({preventDefault(){}}, ${JSON.stringify(P.own[0][0])}, ${JSON.stringify(P.own[0][1])}, ${JSON.stringify(fxIds[0])})`);
  ck("V15 right-click on an effect in the mixer has Show / Hide button in layout", lab().some(t => /^Show button in layout/.test(t)), JSON.stringify(lab()));
  R(`mxSetMulti(${JSON.stringify(keysFx)})`);
  R(`multiMenu({preventDefault(){}}, ${JSON.stringify(keysFx[0])})`);
  ck("V16 right-click on a multi-selection has the item and says how many it applies to", lab().some(t => /^(Show|Hide) \(3 selected\)/.test(t)), JSON.stringify(lab()));
  const lbl = lab().find(t => /selected\)/.test(t)); u1 = U();
  R(`window.__menu = null; mxMenu = (e, title, items) => { const it = items.find(i => Array.isArray(i) && /selected\\)/.test(i[0])); it[1](); }; multiMenu({preventDefault(){}}, ${JSON.stringify(keysFx[0])})`);
  ck("V17 choosing it changes all selected effects in ONE undo step", H(fxIds).every(x => x === H(fxIds)[0]) && U() === u1 + 1, lbl + " " + JSON.stringify(H(fxIds)));
  R("mxSetMulti([])");
  R(`mxMenu = (e, title, items) => { window.__menu = {title, items: items.map(i => Array.isArray(i) ? i[0] : i)}; }`);
  R(`stripMenu({preventDefault(){}}, ${JSON.stringify(P.st[0])})`);
  ck("V18 right-click on an input / instrument strip has the item", lab().some(t => /button in layout/.test(t)), JSON.stringify(lab()));

  /* --- Plugins page: batch button + right-click item --- */
  ck("V19 the Plugins page object exists", R("typeof PLUGINS_TAB") === "object");
  R("PLUGINS_TAB.open()");
  const chips = J("PLUGINS_TAB.V && 1"); void chips;
  const chipKeys = fxIds.map((f, i) => `${f}|${P.own[i][0]}|${P.own[i][1]}`);
  R(`PLUGINS_TAB.V.ms = {kind:"fx", keys:${JSON.stringify(chipKeys)}}; PLUGINS_TAB.V.sel = null; PLUGINS_TAB.render()`);
  const side = pg.els["plside"].innerHTML;
  ck("V20 several effects selected in Plugins-Chains: ONE Show all / Hide all button", (side.match(/data-bvis/g) || []).length === 1 && /Show all|Hide all/.test(side), side.slice(-300));
  R(`PLUGINS_TAB.V.ms = {kind:"strips", keys:${JSON.stringify(P.st)}}; PLUGINS_TAB.render()`);
  ck("V21 several strips selected in Plugins-Chains: the same button", /data-bvis/.test(pg.els["plside"].innerHTML));
  R(`PLUGINS_TAB.V.ms = {kind:null, keys:[]}; PLUGINS_TAB.V.sel = {strip: ${JSON.stringify(P.st[0])}}; PLUGINS_TAB.render()`);
  ck("V22 one selected strip keeps its single Visibility button (build 6)", /data-vis=/.test(pg.els["plside"].innerHTML) && !/data-bvis/.test(pg.els["plside"].innerHTML));
  const src = fs.readFileSync(pageFile, "utf8");
  ck("V23 Plugins-Chains right-click menus (effect chip and strip) carry the Show / Hide item", /\.concat\(eyeItem\(chipKey\(f, s, k\), f\)\)/.test(src) && /\.concat\(eyeItem\(null, s\)\)/.test(src));
}

/* ====================================================== navigation ====================================================== */
const PAGES = ["setup", "preview", "changes", "ctrl", "plugins"];
async function nav(){
  const pg = loadPage(), {R, J} = pg;
  ck("N0 the page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  ck("N1 the one navigation function exists, with the real Controllers and Plugins pages behind it", R("typeof teGo") === "function" && R("typeof teCtrl") === "object" && R("typeof PLUGINS_TAB") === "object");
  const src = fs.readFileSync(pageFile, "utf8");
  ck("N2 every top-bar button goes through teGo", /querySelectorAll\("#mode button"\)\.forEach\(b => b\.onclick = \(\) => teGo\(b\.dataset\.m\)\)/.test(src) && /chg\.onclick = \(\) => teGo\("changes"\)/.test(src) && /cv\.onclick = \(\) => teGo\("ctrl"\)/.test(src) && /pl\.onclick = \(\) => teGo\("plugins"\)/.test(src));
  ck("N3 Load... and Recent... are not touched by the navigation code", !/btnload|"recent"/.test(src.slice(src.indexOf("const teNav ="), src.indexOf("const teNav =") + 4500)));
  // the controller page's iframe: a fake whose flush() stages a change the way the real page does (E.hwd through the page's own commit)
  let flushed = 0, blurred = 0;
  const fakeFrame = {contentWindow: {document: {activeElement: {tagName: "INPUT", blur(){ blurred++; }}, body: {}},
    flush(){ flushed++; R(`commit(()=>{ E.hwd = E.hwd || {}; E.hwd["set\\u0000P\\u0000D\\u0000staged"] = {set:true, prof:"P", dev:"D", trig:"staged", actions:[], act:"controller", subj:"", label:"staged by the page"}; })`); }}};
  pg.els["q:iframe"] = fakeFrame;
  const cur = () => R("teNavCur()");
  const start = async p => { R("teGo('setup')"); R("teCtrl.isOpen() && teCtrl.leave()"); R("PLUGINS_TAB.isOpen() && PLUGINS_TAB.close()"); if (p !== "setup") R(`teGo(${JSON.stringify(p)})`); };
  ck("N4 a fresh page is on Setup", cur() === "setup");

  /* --- the matrix: from every page to every page, with a staged controller change kept and the Mixer state untouched --- */
  for (const mixOpen of [true, false]) {
    R(`mxToggle(${mixOpen})`);
    for (const from of PAGES) for (const to of PAGES) {
      R("E.hwd = {}; E.hw = {}; undoS.length = 0;");
      await start(from);
      if (cur() !== from) { ck(`N5 [${from} -> ${to}] could not start on ${from}`, false, cur()); continue; }
      R(`commit(()=>{ E.hwd["set\\u0000P\\u0000D\\u0000before"] = {set:true, prof:"P", dev:"D", trig:"before", actions:[], act:"controller", subj:"", label:"staged"}; })`);
      const f0 = flushed;
      R(`teGo(${JSON.stringify(to)})`);
      const okKeep = R(`Object.keys(E.hwd).includes("set\\u0000P\\u0000D\\u0000before")`) && R("tePendingDiff().n") >= 1;
      const okMix = R("mxOpen") === mixOpen && R("document.body.classList.contains('mixon')") === mixOpen;
      const okFlush = (from === "ctrl" && to !== "ctrl") ? flushed === f0 + 1 : flushed === f0;
      ck(`N5 ${from} -> ${to} [mixer ${mixOpen ? "open" : "closed"}]: lands on ${to}, staged controller change kept and counted, mixer state unchanged, page's own keep path used only when leaving the controller page`,
        cur() === to && okKeep && okMix && okFlush, `cur=${cur()} keep=${okKeep} mix=${okMix} flush=${okFlush}`);
      // exactly one page is showing
      const open = [R("teCtrl.isOpen()"), R("PLUGINS_TAB.isOpen()")].filter(Boolean).length;
      ck(`N6 ${from} -> ${to}: never two overlays at once; the overlays are closed when a main page was asked for`, open <= 1 && (PAGES.indexOf(to) < 3 ? open === 0 : open === 1));
      if (from === to) ck(`N7 ${from}: clicking the page you are on keeps you there (nothing closed or reopened)`, flushed === f0 && cur() === from);
    }
  }
  R("mxToggle(false)");

  /* --- Changes tab goes back to the tab that was open --- */
  R("teGo('setup'); tab = 'm'"); R("teGo('changes')");
  ck("N8 Changes opens the Changes tab", R("tab") === "c");
  R("teGo('setup')");
  ck("N9 Setup leaves the Changes tab for the tab that was open before", R("tab") === "m" && cur() === "setup" && R("mode") === "setup");
  R("teGo('changes'); teGo('preview')");
  ck("N10 iPad preview from Changes: preview mode, Changes tab left", R("mode") === "preview" && R("tab") === "m");
  R("teGo('changes')");
  ck("N11 Changes from the iPad preview: Setup mode with the Changes tab", R("mode") === "setup" && R("tab") === "c");
  R("teGo('setup')");

  /* --- Close (Esc) goes back to the page you came from --- */
  for (const base of ["setup", "preview", "changes"]) for (const ov of ["ctrl", "plugins"]) {
    await start(base); R(`teGo(${JSON.stringify(ov)})`); R(`teNavClose(${JSON.stringify(ov)})`);
    ck(`N12 Close on ${ov} opened from ${base}: back on ${base}`, cur() === base, cur());
  }
  await start("changes"); R("teGo('plugins'); teGo('ctrl')");
  ck("N13 Plugins -> Controllers: the controller page remembers it came from Plugins", J("teNav.back.ctrl") === "plugins");
  R("teNavClose('ctrl')");
  ck("N14 Close on the Controllers page goes back to Plugins", cur() === "plugins");
  R("teNavClose('plugins')");
  ck("N15 Close on Plugins then goes to the page underneath (Changes)", cur() === "changes");
  await start("setup"); R("teGo('ctrl'); teGo('preview')");
  ck("N16 Controllers -> iPad preview closes the Controllers page", cur() === "preview" && !R("teCtrl.isOpen()"));

  /* --- a value still being typed is finished (focus leaves the field -> its own change handler) --- */
  await start("setup"); blurred = 0;
  const inp = {tagName: "INPUT", blur(){ blurred++; }, closest: () => null};
  pg.doc.activeElement = inp; R("teGo('preview')");
  ck("N17 a main-page field being typed in loses the focus before the switch", blurred === 1 && cur() === "preview");
  const modalInp = {tagName: "INPUT", blur(){ blurred++; }, closest: s => s === "#modal" ? {} : null};
  pg.doc.activeElement = modalInp; blurred = 0; R("teGo('setup')");
  ck("N18 a field inside a pop-up is not 'finished' (the pop-up is cancelled instead)", blurred === 0);
  pg.doc.activeElement = null;
  await start("ctrl"); blurred = 0; R("teGo('plugins')");
  ck("N19 leaving the Controllers page also finishes the value typed in its field", blurred === 1);

  /* --- pop-ups close as Cancel --- */
  await start("setup");
  R("document.getElementById('modal').style.display = 'flex'");
  let cancelled = 0; const cbtn = {id: "tesvno", disabled: false, click(){ cancelled++; R("closeModal()"); }};
  pg.doc.getElementById("mbox").querySelectorAll = () => [{id: "tesvgo", disabled: false, click(){ cancelled += 100; }}, cbtn];
  R("teGo('preview')");
  ck("N20 an open pop-up is closed through its Cancel button first, then the page switches", cancelled === 1 && R("document.getElementById('modal').style.display") === "none" && cur() === "preview", cancelled + "");
  R("document.getElementById('modal').style.display = 'flex'"); pg.doc.getElementById("mbox").querySelectorAll = () => [];
  R("teGo('changes')");
  ck("N21 a pop-up without a Cancel button is closed with closeModal()", R("document.getElementById('modal').style.display") === "none" && cur() === "changes");

  /* --- a running save finishes first --- */
  let release; const gate = new Promise(res => { release = res; });
  const pg2 = loadPage({fetch: async () => { await gate; return {json: async () => ({ok: false, error: "stopped for the test"})}; }});
  const R2 = pg2.R;
  R2("teGo('setup')");
  const saveP = R2("(()=>{ window.__sv = doPush({}, 'project'); return 1; })()"); void saveP;
  const waiting = R2("teNav.saving");
  const pend = R2("(()=>{ window.__go = teGo('preview'); return window.__go instanceof Promise; })()");
  ck("N22 while a save is running the switch does not happen yet", waiting === 1 && pend === true && R2("mode") === "setup");
  release();
  await R2("window.__sv"); await R2("window.__go");
  ck("N23 when the save has finished, the switch happens", R2("mode") === "preview" && R2("teNav.saving") === 0 && R2("teNavCur()") === "preview");
}

(async () => {
  try {
    if (section === "vis") await vis(); else await nav();
  } catch (e) { console.log("harness crashed: " + (e && e.stack || e)); fails++; }
  console.log("\n" + total + " checks, " + fails + " failed");
  process.exit(fails ? 1 : 0);
})();
