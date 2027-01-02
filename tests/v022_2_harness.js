"use strict";
/* Page side of test_v022_2.py: the added right-click entries and the action cards that start collapsed.
   usage: node v022_2_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
/* a copy of the page that hands out the plugins view's root element, which the stub DOM otherwise can't reach */
const fs = require("fs"), copy = pageFile + ".stub.html";
fs.writeFileSync(copy, fs.readFileSync(pageFile, "utf8").replace('root.id = "plroot";', 'root.id = "plroot"; window.__plroot = root;'));
const g = makeLoader(copy)({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra === "string" ? extra : q(extra)).slice(0, 900)); }
const section = (name, fn) => { try { fn(); } catch (e) { ck(name + " ran to the end", false, String(e && e.stack).replace(/\n/g, " | ").slice(0, 700)); } };

R("mode='setup'");
R("var MENU = null; const _mxm = mxMenu; mxMenu = function(e, t, items){ MENU = items.filter(x => Array.isArray(x)); }");
R("var EV = {preventDefault(){}, stopPropagation(){}, clientX: 5, clientY: 5}");
const labels = () => J("MENU.map(x => x[0])");
const item = re => R(`MENU.find(x => ${re}.test(x[0]))`);
const state = () => R("JSON.stringify([E.mx, E.drafts, E.actions])");
const undoN = () => R("undoS.length");
const P = () => R("document.getElementById('pbody')");
const html = () => String(P()._h);
const fresh = () => { g.answer(); R("IU.S = null; IU.mute = false; E.drafts = {}; E.actions = {}; E.mx = undefined; mxE(); undoS = []; redoS = []; mxM = {kind: null, keys: []}; mxSel = null; mxSub = null"); };
/* does `menu` do what `tab` does? both from the same start; each exactly one undo step */
function same(label, open, re, tabAct){
  fresh(); open();
  const it = item(re); if (!it || typeof it[1] !== "function") return ck(label + ": in the menu", false, labels());
  const s0 = state(), n0 = undoN(); it[1](); g.answer(); const a = state(), ta = g.toast(), na = undoN() - n0;
  fresh(); open(); const n1 = undoN(); tabAct(); g.answer(); const b = state(), tb = g.toast(), nb = undoN() - n1;
  ck(label + ": same result and message as the tab, one undo step", a !== s0 && a === b && ta === tb && na === 1 && nb === 1, {na, nb, same: a === b, changed: a !== s0, ta, tb});
}

section("mixer", () => {
  const byKind = k => J(`allKeys(${q(k)})`);
  const multi = (kind, pick) => () => { R(`mxSetMulti(${q(pick)}); MENU = null; multiMenu(EV, ${q(pick[0])})`); };
  const btn = sel => () => P().querySelector(sel).onclick();
  const strips = byKind("strip").filter(k => !["Group", "MasterOutputChannel"].includes(J(`mo(pk_(${q(k)}).strip).t`))).slice(0, 2);
  same("several strips, Delete", multi("strip", strips), "/Delete 2 strip/", btn("#mmdel"));
  for (const [kind, re] of [["send", "/Delete 2 send/"], ["fx", "/Remove 2 from their strips/"], ["dest", "/Remove 2 link/"], ["src", "/Remove 2 link/"]]){
    const pick = byKind(kind).slice(0, 2);
    if (pick.length < 2){ console.log("SKIP fewer than two " + kind); continue; }
    same("several " + kind + ", " + re.slice(1, -1), multi(kind, pick), re, btn("#mmdel"));
  }
  fresh(); const fx = byKind("fx").filter(k => J(`!!mo(pk_(${q(k)}).id).on`)).slice(0, 2);
  if (fx.length === 2){
    const mm = m => () => P().querySelectorAll("[data-mm]").find(b => b.dataset.mm === m).onclick();
    same("several effects, Turn all off", multi("fx", fx), "/^Turn all off$/", mm("on0"));
    fresh(); multi("fx", fx)();
    ck("several effects: the menu has Turn all on too", !!item("/^Turn all on$/"), labels());
  }
  const midi = byKind("dest").find(k => /\|mididest/.test(k));
  if (!midi) console.log("SKIP no MIDI destination");
  else {
    const d = midi.split("|")[2], s = midi.split("|")[1];
    fresh(); R(`chipMenu(EV, ${q(midi)})`);
    const on = J(`mo(${q(d)}).enabled !== false`), word = on ? "Turn off" : "Turn on";
    ck("MIDI destination chip: menu has " + word, labels().includes(word), labels());
    same("MIDI destination chip, " + word, () => { R(`mxSelect(${q(s)}, {kind: "dest", id: ${q(d)}, strip: ${q(s)}}); chipMenu(EV, ${q(midi)})`); }, "/^Turn (on|off)$/",
      () => { const c = P().querySelector("#sden"); c.onchange({target: {checked: !on}}); });
  }
  const types = J("mxOrder().map(i => [i, mo(i).t])");
  const bad = types.filter(([i, t]) => { R(`MENU = null; mxM = {kind: null, keys: []}; stripMenu(EV, ${q(i)})`); return labels().includes("Rename…") === ["MasterOutputChannel", "GroupMIDISource"].includes(t); });
  ck("strip menu: Rename… on every strip that has a name field, not on Main output or MIDI color", !bad.length && types.length > 3, bad);
  const id = types.find(x => x[1] === "HardwareAudioSource")[0];
  fresh(); R(`mxSetMulti(${q(strips)}); stripMenu(EV, ${q(id)})`); item("/^Rename…$/")[1]();
  R("document.getElementById('mxname').select = () => {}"); g.timers.splice(0).forEach(f => f());
  ck("Rename… shows that strip's name field", R("mxSel") === id && html().includes('id="mxname"'));
});

section("empty widget", () => {
  fresh(); R("tab = 'a'");
  const W = J(`(() => { const o = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => { if (it.kind == "button") o.push(it.uid); })); return o; })()`);
  const src = W.find(u => J(`draftOf(${q(u)}).length`) > 0), dst = W.find(u => u !== src);
  const open = () => R(`ACLIP = null; copyActions(itemByUid(${q(src)})); E.drafts[${q(dst)}] = []; sel = new Set([${q(dst)}]); cur = itemByUid(${q(dst)}).page; tab = 'a'; renderPanel()`);
  open();
  const name = J("ACLIP.from");
  ck("one widget without actions: the Actions tab has Paste \"name\" (add)", html().includes('id="mpaste"') && html().includes(" (add)</button>") && html().includes("Paste \""), html().slice(-300));
  R(`E.drafts[${q(dst)}] = []; renderPanel()`);
  const n0 = undoN(); P().querySelector("#mpaste").onclick();
  const a = state(), na = undoN() - n0;
  open(); const n1 = undoN(); R(`pasteActions([${q(dst)}], "add")`);
  ck("... it pastes like the right-click entry, one undo step", state() === a && na === 1 && undoN() - n1 === 1 && J(`draftOf(${q(dst)}).length`) > 0, [na, name]);
  R("ACLIP = null; renderPanel()");
  R(`E.drafts[${q(dst)}] = []; renderPanel()`);
  ck("... nothing copied: no paste button", !html().includes('id="mpaste"'));
});

section("plugins view", () => {
  fresh(); R("__plroot.classList.contains = () => true; window.PLUGINS_TAB.open()");
  const chips = () => R("document.getElementById('plmain')").querySelectorAll("[data-chip]");
  const menu = c => { c.oncontextmenu({preventDefault(){}, clientX: 5, clientY: 5}); const els = R("document.getElementById('plctx')").querySelectorAll("[data-i]"), h = R("document.getElementById('plctx')")._h;
    const M = [...h.matchAll(/<div data-i="(\d+)"[^>]*>([^<]*)<\/div>/g)]; return {names: M.map(m => m[2]), run: n => els.find(e => e.dataset.i === M.find(m => m[2] === n)[1]).onclick()}; };
  const L = chips();
  if (!L.length) return console.log("SKIP no effect chips in the plugins view");
  const lists = L.map(c => c.dataset.chip.split("|"));
  const k2 = lists.findIndex(([f, s, k]) => J(`mo(${q(s)})[${q(k)}]`).indexOf(f) > 0);
  const [f, s, k] = lists[k2 < 0 ? 0 : k2];
  const key = [f, s, k].join("|"), chip = () => chips().find(c => c.dataset.chip === key);
  const on = J(`!!mo(${q(f)}).on`), word = on ? "Turn off" : "Turn on";
  let m = menu(chip());
  ck("plugins view, effect menu: " + word + ", ▲ Move up, ▼ Move down; no All entries for one", [word, "▲ Move up", "▼ Move down"].every(x => m.names.includes(x)) && !m.names.some(x => /^All |^Remove all/.test(x)), m.names);
  let n0 = undoN(); m.run(word);
  ck("plugins view: " + word + " switches the effect, one undo step", J(`!!mo(${q(f)}).on`) === !on && undoN() - n0 === 1);
  const a = R("JSON.stringify(E.mx.p)"); R("undo()"); R(`mxSet(${q(f)}, {on: ${!on}})`);
  ck("... the same as the switch in the Mixer tab", R("JSON.stringify(E.mx.p)") === a);
  if (k2 >= 0){
    fresh(); R("window.PLUGINS_TAB.render()"); n0 = undoN(); menu(chip()).run("▲ Move up");
    const got = R("JSON.stringify(E.mx.p)"), steps = undoN() - n0;
    fresh(); R(`mxMoveEffect(${q(s)}, ${q(k)}, ${q(f)}, -1)`);
    ck("plugins view: ▲ Move up = the mixer's Move up, one undo step", steps === 1 && got === R("JSON.stringify(E.mx.p)"), [got, R("JSON.stringify(E.mx.p)")]);
  } else console.log("SKIP no effect that can move up");
  for (const [entry, b] of [["All → pre-fader", "pre"], ["All → post-fader", "post"], ["Remove 2 from their strips", "remove"]]){
    const select = () => { fresh(); R("window.PLUGINS_TAB.V.ms = {kind: null, keys: []}; window.PLUGINS_TAB.V.sel = null; window.PLUGINS_TAB.render()");
      const C = chips().filter(c => b === "remove" || c.dataset.chip.split("|")[2] !== b).slice(0, 2);
      C.forEach(c => chips().find(x => x.dataset.chip === c.dataset.chip).onclick({ctrlKey: true}));
      return C.map(c => c.dataset.chip); };
    const picked = select();
    if (picked.length < 2){ console.log("SKIP fewer than two effects for " + entry); continue; }
    const mm = menu(chips().find(c => c.dataset.chip === picked[0]));
    if (!mm.names.includes(entry)){ ck("plugins view, several selected: " + entry, false, mm.names); continue; }
    let n = undoN(); mm.run(entry); const got = state(), t = g.toast(), steps = undoN() - n;
    select(); n = undoN(); R("document.getElementById('plside')").querySelectorAll("[data-b]").find(x => x.dataset.b === b).onclick();
    ck("plugins view, several selected: " + entry + " = the side panel button, one undo step", steps === 1 && undoN() - n === 1 && got === state() && t === g.toast(), [steps, t, g.toast()]);
  }
});

section("widget menu", () => {
  fresh();
  const added = []; R("document.getElementById('menu')").appendChild = d => { added.push(d); return d; };
  const W = J(`itemsOf(0).filter(it => it.kind == "button" && draftOf(it.uid).length).map(it => it.uid)`);
  R(`E.drafts[${q(W[0])}] = draftOf(${q(W[0])}).map(b => ({g: b.g, b: b.b, a: b.a.concat([defaultAction("button", "Press")])})); sel = new Set([${q(W[0])}]); cur = 0`);
  const texts = u => { added.length = 0; R(`openMenu(itemByUid(${q(u)}), EV)`); return added.map(d => d.textContent).filter(t => /^Apply/.test(String(t))); };
  const both = texts(W[0]);
  ck("both apply entries in one menu: Apply to draft (N) and Apply to draft: all (M)", both.length === 2 && /^Apply to draft \(1\)$/.test(both[0]) && /^Apply to draft: all \(\d+\)$/.test(both[1]), both);
  R(`sel = new Set([${q(W[1])}])`);
  const one = texts(W[1]);
  ck("only the all entry: Apply to draft (M)", one.length === 1 && /^Apply to draft \(\d+\)$/.test(one[0]), one);
  const bad = J(`(() => { const o = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => targetsOf(it).forEach(t => { if (/\\b(\\w+) \\1 ["']/i.test(t) || / on project\\b/.test(t) || /#\\d/.test(t)) o.push(t); }))); return o; })()`);
  ck("Copy target: no doubled word, no effect \"on project\", no object number", !bad.length, bad.slice(0, 4));
});

section("collapsed actions", () => {
  fresh(); R("window.TE_COL = {}; tab = 'a'");
  const W = J(`(() => { const o = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => { if (it.kind == "button") o.push(it.uid); })); return o; })()`);
  const [u, v, w] = W;
  const A = (act, t) => R(`(() => { const a = makeActionR(RA.find(r => r.name == ${q(act)}) || RA[${t}]); a.t = "Sequential"; return JSON.stringify(a); })()`);
  const three = () => "[" + [0, 1, 2].map(i => A("", i)).join() + "]";
  const give = x => R(`E.drafts[${q(x)}] = [{b: null, g: "Press", a: ${three()}}]`);
  [u, v, w].forEach(give);
  const open = (...uids) => R(`sel = new Set(${q(uids)}); tab = 'a'; selG = 'Press'; mSelG = 'Press'; cur = itemByUid(${q(uids[0])}).page; renderPanel()`);
  const cards = () => [...html().matchAll(/<div class="(acard[^"]*)"/g)].map(m => /\bcollapsed\b/.test(m[1]) ? 0 : 1).join("");
  const el = () => P();
  /* the card buttons, with the page's own handlers */
  el().querySelectorAll = s => { if (s !== ".acard") return []; const n = cards().length; if (el()._of === html()) return el()._cards; el()._of = html();
    el()._cards = [...Array(n)].map((_, i) => { const ops = ["up", "down", "dup", "del"].map(op => ({dataset: {op}}));
      return {dataset: {i: String(i)}, ops, querySelectorAll: x => x === "[data-op]" ? ops : [], querySelector: () => null, classList: {add(){}, remove(){}, toggle(){}, contains: () => false}, insertAdjacentHTML(){}}; });
    return el()._cards; };
  const op = (i, name) => el()._cards[i].ops.find(o => o.dataset.op === name).onclick();
  open(u);
  ck("one widget: every action starts collapsed", cards() === "000", cards());
  const n0 = undoN(), c0 = J("changes().length"), s0 = state();
  R(`teColSet(${q(u)}, "Press", 1, false)`); open(v);
  ck("another widget: collapsed", cards() === "000", cards());
  open(u);
  ck("back again: the expanded one stays expanded", cards() === "010", cards());
  ck("expanding is view state only: no undo step, nothing in Changes, no draft", undoN() === n0 && J("changes().length") === c0 && state() === s0);
  op(1, "up"); ck("move up: the mark goes with the action", cards() === "100", cards());
  R("undo()"); ck("undo: the mark is back on the same action", cards() === "010", cards());
  R("redo()"); ck("redo: and follows again", cards() === "100", cards());
  op(0, "down"); op(1, "dup"); ck("duplicate: the copy starts collapsed", cards() === "0100", cards());
  R("undo()"); ck("undo of duplicate: still the same card", cards() === "010", cards());
  op(0, "del"); ck("delete an action above: the mark moves up", cards() === "10", cards());
  R("undo()"); ck("undo of delete: the same card, the one that came back is collapsed", cards() === "010", cards());
  op(1, "del"); R("undo()"); ck("delete the expanded one and undo: no other card opens", !/1.*1|^1|1$/.test(cards()), cards());
  R(`teColSet(${q(u)}, "Press", 1, false)`); renderAgain();
  function renderAgain(){ R("renderPanel()"); }
  P().querySelector("#adda").onclick(); R('TE_TL.pick("Play/Stop")');
  ck("＋ Add action: the new one opens expanded", cards() === "0101", cards());
  R("undo()"); R("redo()"); ck("undo + redo of adding: nothing else opens", /^010[01]$/.test(cards()), cards());
  R(`teColAll(${q(u)}, "Press", 4, false); renderPanel()`); ck("Expand all", cards() === "1111", cards());
  R(`teColAll(${q(u)}, "Press", 4, true); renderPanel()`); ck("Collapse all", cards() === "0000", cards());
  R(`teColSet(${q(u)}, "Press", 0, false); copyActions(itemByUid(${q(v)}), "Press"); teActPaste(${q(u)}, "Press", 0)`);
  ck("paste below an action: the pasted ones start collapsed, the mark stays", cards() === "1000000", cards());
  R(`teColAll(${q(u)}, "Press", 7, false); pasteActions([${q(u)}], "gesture"); renderPanel()`);
  ck("paste that replaces the actions: all collapsed", cards() === "000", cards());
  R(`E.actions[${q(u)}] = E.drafts[${q(u)}]; delete E.drafts[${q(u)}]; teColSet(${q(u)}, "Press", 2, false); E.drafts[${q(u)}] = E.actions[${q(u)}]; applyDraft(${q(u)}); renderPanel()`);
  ck("after Apply: the same card is expanded", cards() === "001", cards());
  const free = J(`gestureList(itemByUid(${q(v)}), draftOf(${q(v)}))[0].opts[0].g`);
  R(`teColSet(${q(v)}, ${q(free)}, 0, false); renderPanel()`); open(v);
  P().querySelector("#addg").onchange({target: {value: free}}); R('TE_TL.pick("Play/Stop")');
  ck("a gesture added with ＋ gesture…: its action opens expanded", cards() === "1", cards());
  /* several widgets */
  R("window.TE_COL = {}; E.drafts = {}; E.actions = {}"); [u, v].forEach(give); open(u, v);
  ck("several widgets: every shared card starts collapsed, with its arrow and one line", cards() === "000" && (html().match(/data-ac title="Expand this action"/g) || []).length === 3 && (html().match(/class="asum"/g) || []).length === 3, cards());
  R(`var CARD = (() => { const c = new Set(["collapsed"]), b = {}; return {b, classList: {contains: x => c.has(x), toggle(x, on){ on ? c.add(x) : c.delete(x); }}, querySelector: () => b}; })();
     teMultiColWire(CARD, spGroups([...sel].map(itemByUid), "Press")[1]); CARD.b.onclick({stopPropagation(){}}); renderPanel()`);
  ck("the arrow expands that shared card, and it stays so", cards() === "010", cards());
  open(u); ck("... also in the one-widget view of a widget that has it", cards() === "010", cards());
  R(`window.TE_COL = {}`); open(u, v); P().querySelector("#maddall").onclick(); R('TE_TL.pick("Play/Stop")');
  ck("＋ Add action to all: the new card opens expanded", cards() === "0001", cards());
  R(`E.drafts[${q(w)}] = [{b: null, g: "Press", a: [makeActionR(RA[0])]}]; E.drafts[${q(w)}][0].a[0].subj = "#99999999"; window.TE_COL = {}; goWidget(${q(w)}, "a", "Press")`);
  ck("pointed at a deleted target (Problems): that card opens", cards() === "1", cards());
  /* every action of the manual x every target kind it takes: one readable line */
  const odd = J(`(() => { const o = []; RA.forEach(r => (r.target_kinds.length ? r.target_kinds : ["none"]).forEach(k => { const a = makeActionR(r); a.subj = defaultSubj(k) || "";
      [a, Object.assign({}, a, {p: {}}), k === "control_profile" ? a : Object.assign({}, a, {subj: "#99999999"})].forEach(x => { const t = teActSum(x); if (!t.trim() || /undefined|NaN|\\[object|#\\d/.test(t)) o.push(r.name + " / " + k + ": " + t); }); })); return [RA.length, o]; })()`);
  ck("every action type and target has a readable one-line summary (" + odd[0] + " types)", odd[0] > 50 && !odd[1].length, odd[1].slice(0, 6));
});
ck("no runtime errors", g.errs.length === 0, g.errs);
