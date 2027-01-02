"use strict";
/* Find & replace: every replace of every Type, driven through the popup's own selects, boxes and buttons. Called by test_v020_5_find.py
   (node, the REAL generated page in a stubbed DOM that reads the popup's markup).
   usage: node v020_5_find_harness.js <page.html> <tests dir> prepare|<scenario>|screen|dump <out dir> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, mode, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true, fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (typeof extra === "string" ? extra : JSON.stringify(extra === undefined ? null : extra)).slice(0, 600))); if (!cond) fails++; };
const info = t => console.log("INFO " + t);
const q = s => JSON.stringify(s);

/* ---- the popup, used the way a person uses it ---- */
const tree = el => (el._kids || []).reduce((l, k) => l.concat([k], tree(k)), []);
const all = () => tree(els.mbox);
const byId = id => all().find(e => e.id === id);
const need = id => { const e = byId(id); if (!e) throw new Error("not on screen: " + id); return e; };
const fire = (e, type) => { const f = e["on" + type]; if (f) f.call(e, {target: e, stopPropagation(){}, preventDefault(){}}); };
function pick(e, value){
  if (typeof e === "string") e = need(e);
  if (e.tag === "select"){ const o = e.options.find(x => x.value === value); if (!o || o.disabled) throw new Error("no such choice in " + (e.id || "a list") + ": " + value + " | " + e.options.map(x => x.value).join(", ")); }
  e.value = value; fire(e, "input"); fire(e, "change");
}
const filter = (k, v) => pick(all().find(e => e.tag === "select" && e.dataset.frf === k) || (() => { throw new Error("no filter " + k); })(), v);
// v0.20.008: a name is a mode ("is exactly" / "contains") plus a list or a text box; a parameter level appears once its target is picked
const nameFilter = (k, v) => { const m = all().find(x => x.tag === "select" && x.dataset.frm === k); if (!m) throw new Error("no name level " + k); pick(m, "has");
  const e = all().find(x => x.dataset.frt === k); if (!e) throw new Error("no name text " + k); pick(e, v); };
const exact = (k, v) => { const m = all().find(x => x.tag === "select" && x.dataset.frm === k); if (!m) throw new Error("no name level " + k); pick(m, "is");
  const n = J(`frSuggest(${q(k)})`).find(n => String(n).toLowerCase() === v.toLowerCase()) || v; pick(all().find(x => x.dataset.frw === k), n); };
const newName = v => { need("frnew"); R(`FR.repl=${q(v)}; frDraw()`); };
const click = id => fire(need(id), "click");
const radio = (name, value) => { const e = all().find(x => x.name === name && x.value === value); if (!e) throw new Error("no radio " + value); e.checked = true; fire(e, "change"); };
const tick = (i, on) => { const e = all().find(x => x.dataset.fr === String(i)); if (!e) throw new Error("row not drawn: " + i); e.checked = on; fire(e, "change"); };
const strip = h => String(h).replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const screen = () => [els.mbox].concat(all()).map(e => e._h || "").join(" ");
const list = () => String(els.frprev.innerHTML);
const heads = () => [...list().matchAll(/<th [^>]*>([^<]*)<\/th>/g)].map(m => m[1]).join("|");
const rows = () => [...list().matchAll(/<tr[^>]*><td[^>]*><input type="checkbox" data-fr="(\d+)"[^>]*><\/td>(.*?)<\/tr>/g)].map(m => [...m[2].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => strip(c[1])));
const open = (type, what) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); pick("frtype", type); if (what === undefined) return; if (type === "action") exact("act2", what); else pick("frwhat", what); };
const replacing = () => click("frrepl");

/* ---- the project as words that stay the same after a save (a new effect gets a new number) ---- */
const DUMP = `(()=>{
  const chain = o=>(o.pre||[]).concat(o.post||[]).map(String);
  const norm = s=>String(s == null ? "" : s).replace(/#(\\d+|[A-Za-z]+\\d+)/g, (m, id)=>{ const o = mo(id);
    return o && o.t == "Effect" ? "#fx[" + fxName(id) + " on " + fxOwners(id).map(x=>mxName(x[0]) + " " + chain(mo(x[0])).indexOf(String(id))).join(" + ") + "]" : m; });
  const sorted = o=>o && typeof o == "object" && !Array.isArray(o) ? Object.keys(o).sort().reduce((n, k)=>(n[k] = sorted(o[k]), n), {}) : o;
  const w = {};
  frAllUids().forEach(u=>{ const it = itemByUid(u); if (!it || (E.edits[u] && E.edits[u].deleted)) return;
    w[u] = {kind:frKK(it), label:it.kind == "rotaryencoder" ? "" : frLab(it), frame:it.frame,
      acts:(draftOf(u)||[]).filter(b=>b.a.length).map(b=>[b.g, b.a.map(a=>[a.act, norm(a.subj), a.t, sorted(a.p||{}), sorted(a.x||null), a.o && Object.keys(a.o).length ? sorted(a.o) : null])])}; });
  const m = {};
  mxOrder().forEach(s=>{ const o = mo(s); m[s] = {name:mxName(s), fx:chain(o).map(fxName), sends:(o.sends||[]).map(x=>mxName(frSendBus(x)))}; });
  const h = {};
  HW.forEach(b=>{ h[[b.prof, b.dev, b.i].join(" / ")] = {trig:frBndCur(b), acts:(b.acts||[]).map(a=>[a.id, norm(hwCurSubj(b, a.j)), sorted(a.params||{})])}; });
  return {w:w, m:m, h:h};
})()`;
const dump = () => J(DUMP);
const diff = (a, b) => ["w", "m", "h"].reduce((o, k) => { o[k] = Object.keys(Object.assign({}, a[k], b[k])).filter(x => JSON.stringify(a[k][x]) !== JSON.stringify(b[k][x])); return o; }, {});
const acts = (d, uid) => [].concat(...d.w[uid].acts.map(b => b[1].map(a => ({g: b[0], act: a[0], subj: a[1], t: a[2], p: a[3]}))));
const NAMES = ["Test M", "Test N", "Test S", "Test E", "Test O"];

/* what the test works on, read from the prepared project */
const data = () => JSON.parse(fs.readFileSync(path.join(outDir, "data.json"), "utf8"));
const uidsNamed = n => J(`frAllUids().filter(u=>itemByUid(u) && frLab(itemByUid(u))===${q(n)})`);
const out = (name, before, after) => { R("teApplyAll({quiet:true})"); fs.writeFileSync(path.join(outDir, name + ".json"), JSON.stringify({payload: J("buildPushPayload()"), after: after, changed: diff(before, after)})); };
/* press "Replace ticked" and check that one Ctrl+Z takes all of it back */
function replaceNow(name){
  const before = dump(), n0 = J("undoS.length");
  const go = need("frgo"); ck(name + ": Replace ticked is on", go.disabled === false, strip(list()).slice(0, 500));
  fire(go, "click");
  const after = dump(), steps = J("undoS.length") - n0;
  R("undo()"); const back = dump(); R("redo()");
  ck(name + ": one undo step takes all of it back", steps === 1 && JSON.stringify(back) === JSON.stringify(before), [steps, diff(before, back)]);
  return [before, after];
}
const same = (a, b) => JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());

const S = {};
S.prepare = () => {
  const btn = J("frAllUids().filter(u=>itemByUid(u).kind=='button')").slice(0, 7);
  const cols = J("mxColours().map(c=>[String(c), (mo(c).sends||[]).filter(Boolean).length]).sort((a,b)=>b[1]-a[1]).map(x=>x[0])");
  if (btn.length < 7 || cols.length < 2){ info("skipped: the project has too few buttons or Colors"); return; }
  const [c1, c2] = cols;
  const buses = J(`(mo(${q(c1)}).sends||[]).map(s=>[frSendBus(s), mxName(frSendBus(s))])`);
  const eff = J("allFx().filter(f=>fxOwners(f).length==1 && frStripTakes(String(fxOwners(f)[0][0])))")[0];
  const midi = J("frMidDests().filter(e=>e.subj && !e.why).map(e=>e.subj)");
  const bus = J("mxOrder().find(i=>mo(i).t=='AudioBus')");
  const a = (act, subj, p) => ({act: act, subj: subj, p: p || {}, t: "Sequential"});
  const G = "Group #", cm = c => a("Group Mute", G + c, {Type: 3});
  const plan = [
    ["Test M", [["Toggle", [cm(c1)]], ["Long Press", [cm(c1)]]]],
    ["Test M", [["Toggle", [cm(c2)]], ["Long Press", [cm(c2)]]]],
    ["Test O", [["Toggle", [a("Group Solo", G + c1)]], ["Press", [a("Audio Bus Mute", "#" + bus, {Type: 1, "Ramp Duration": 1, "Ramp Unit": 1})]]]],
    ["Test S", [["Press", [a("Group Parameter", G + c1, {Parameter: "Send 1", Action: 1, Constant: 0.5})]]]],
    ["Test E", eff ? [["Press", [a("Enable/Disable Effect", "#" + eff, {Type: 1})]]] : []],
    ["Test O", [["Press", [a("Group Parameter", G + c1, {Parameter: "Volume", Action: 1, Constant: 0.5})]]]],
    ["Test O", midi.length ? [["Press", [a("Send MIDI", midi[0], {Message: "b6717f", "Message Is Custom": false})]]] : []]
  ];
  R(`commit(()=>{ E.drafts=E.drafts||{}; const P=${q(plan)}, U=${q(btn)}; P.forEach((x,i)=>{ setEdit(U[i], {label:x[0]}); E.drafts[U[i]] = x[1].map(b=>({b:null, g:b[0], a:b[1]})); }); })`);
  R("teApplyAll({quiet:true})");
  fs.writeFileSync(path.join(outDir, "data.json"), JSON.stringify({btn, c1, c2, buses, eff: eff || "", midi, bus}));
  fs.writeFileSync(path.join(outDir, "prepare.json"), JSON.stringify({payload: J("buildPushPayload()"), after: dump()}));
  ck("prepare: the test actions are in the page", uidsNamed("Test M").length === 2);
};

/* 1: Replace "the action" */
function mixerSolo(name, gesture){
  const D = data(), M = uidsNamed("Test M");
  open("action", "Color Mute");
  nameFilter("wname", "test m");                                     // capitals don't count
  ck(name + ": the filter block stays after What changes", !!byId("frfilters2") && all().some(e => e.dataset.frm === "wname"));
  if (gesture) filter("ges", gesture);
  const n = gesture ? 2 : 4;
  ck(name + ": " + n + " rows", J("frShown().length") === n && J("FR.tick.size") === n, J("frShown().length"));
  ck(name + ": Found names the action only, Now holds the value", rows().every(r => r[0] === "Color Mute" && /^Mute on\/off → /.test(r[2])), rows());
  replacing();
  ck(name + ": one list, no 'what to replace' row", !all().some(e => e.name === "frrm") && !!byId("frpr"));
  const offered = need("frpr").options.map(o => o.value);
  ck(name + ": other actions of a Color are offered, not the same one, none of another target", ["Mixer Solo", "Color Solo", "Color Play/Stop"].every(x => offered.includes(x)) && !offered.includes("Color Mute") && !offered.includes("Mute/Unmute Bus"), offered);
  pick("frpr", "Mixer Solo");
  ck(name + ": the direction is offered with the words of the action card", all().some(e => e.tag === "select" && e.options.some(o => o.text === "Solo on/off")));
  ck(name + ": New names the new action", heads() === "|Found|Where|Now|New" && rows().every(r => (/Long Press$/.test(r[1]) ? /^Mixer Solo · toggle → / : /^Mixer Solo · Solo on\/off → /).test(r[3])), rows());   // "... on/off" does not exist on Long Press
  const [before, after] = replaceNow(name);
  const d = diff(before, after);
  ck(name + ": only the two widgets changed", same(d.w, M) && !d.m.length && !d.h.length, d);
  ck(name + ": only the ticked actions changed; target and timing stay", M.every(u => acts(after, u).every((x, i) => { const o = acts(before, u)[i];
    const hit = !gesture || o.g === gesture;
    return x.g === o.g && x.subj === o.subj && x.t === o.t && (hit ? x.act === "Group Mixer Solo" && (o.g === "Long Press" ? x.p.Type !== 3 : JSON.stringify(x.p) === '{"All Channels":false,"Type":3}') : JSON.stringify(x) === JSON.stringify(o)); })), M.map(u => acts(after, u)));
  out(name, before, after);
}
S.action = () => mixerSolo("action", "");
S.actiontoggle = () => mixerSolo("actiontoggle", "Toggle");
/* 1: "an option" */
S.option = () => {
  const M = uidsNamed("Test M");
  open("action", "Color Mute"); nameFilter("wname", "Test M"); filter("ges", "Long Press"); pick("frfo", "Timing"); replacing();
  for (const v of need("frov").options.map(o => o.value).filter(Boolean)){ pick("frov", v); if (need("frgo").disabled === false) break; }
  const [before, after] = replaceNow("option");
  ck("option: only the timing of the two ticked actions changed", same(diff(before, after).w, M) && M.every(u => acts(after, u).every((x, i) => { const o = acts(before, u)[i];
    return x.act === o.act && x.subj === o.subj && JSON.stringify(x.p) === JSON.stringify(o.p) && (o.g === "Long Press" ? x.t !== o.t : x.t === o.t); })), diff(before, after));
  out("option", before, after);
};
S.widgetkind = () => {
  open("widget");
  const kinds = need("frwhat").options.map(o => o.value).filter(k => k !== "@any" && J(`frItems().some(it=>frKK(it)===${q(k)})`));
  if (!kinds.length){ info("skipped: no widget or clip kind that can be swapped"); return; }
  pick("frwhat", kinds[0]);
  const uid = J("FR.rows[frShown()[0].i].uid");
  click("frsn"); tick(J("frShown()[0].i"), true); replacing();
  pick("frpr", need("frpr").options.filter(o => o.value)[0].value);
  const [before, after] = replaceNow("widgetkind");
  ck("widgetkind: only the one ticked widget changed its kind", same(diff(before, after).w, [uid]) && before.w[uid].kind !== after.w[uid].kind && JSON.stringify(before.w[uid].acts) === JSON.stringify(after.w[uid].acts), diff(before, after));
  out("widgetkind", before, after);
};
S.widgetname = () => {
  const M = uidsNamed("Test M");
  open("widget", "button"); exact("wname", "Test M"); replacing();
  newName("Test N");
  const [before, after] = replaceNow("widgetname");
  ck("widgetname: the two names changed, nothing else", same(diff(before, after).w, M) && M.every(u => after.w[u].label === "Test N" && JSON.stringify(before.w[u].acts) === JSON.stringify(after.w[u].acts)), diff(before, after));
  out("widgetname", before, after);
};
S.plugin = () => {
  open("plugin");
  for (const n of J(`frSuggest("pname")`)){
    open("plugin"); exact("pname", n); replacing();
    const e = byId("frpr"), v = e && e.options.map(o => o.value).find(x => x && x !== "@merge" && x.indexOf("lib:") !== 0);
    if (v){ pick("frpr", v);
      all().filter(x => x.dataset.frl !== undefined).map(x => x.dataset.frl).forEach(l => { const s = all().find(x => x.dataset.frl === l); if (s && !s.value) pick(s, "@del"); });
      if (need("frgo").disabled === false){
        const [before, after] = replaceNow("plugin");
        ck("plugin: the plugin itself changed", diff(before, after).m.length > 0, diff(before, after));
        out("plugin", before, after); return; } }
  }
  info("skipped: no plugin with another one of its kind");
};
S.target = () => {
  const D = data(), M = uidsNamed("Test M");
  open("target", "colorgroup"); nameFilter("wname", "Test M"); filter("tcol", D.c1);
  replacing(); pick("frpr", "Group #" + D.c2);
  const labels = need("frpr").options.map(o => o.text);
  ck("target: the picker says Color, never Colour", labels.some(t => /^Color /.test(t)) && !labels.some(t => /Colour/.test(t)), labels.filter(t => /olour/.test(t)));
  const [before, after] = replaceNow("target");
  ck("target: only the target of that widget changed", same(diff(before, after).w, [M[0]]) && acts(after, M[0]).every((x, i) => x.subj === "Group #" + D.c2 && x.act === acts(before, M[0])[i].act && JSON.stringify(x.p) === JSON.stringify(acts(before, M[0])[i].p)), diff(before, after));
  out("target", before, after);
};
S.send = () => {
  const D = data(), u = uidsNamed("Test S")[0];
  if (D.buses.length < 2){ info("skipped: the Color has less than two sends"); return; }
  open("target", "send"); nameFilter("wname", "Test S"); replacing();
  pick("frpr", "bus:" + D.buses[1][0]);
  const [before, after] = replaceNow("send");
  ck("send: the send goes to the other bus", same(diff(before, after).w, [u]) && acts(after, u)[0].p.Parameter === "Send 2" && acts(after, u)[0].subj === acts(before, u)[0].subj, acts(after, u));
  out("send", before, after);
};
S.parameter = () => {
  open("target", "colorgroup"); nameFilter("wname", "Test O"); exact("tname", J(`mxName(${q(data().c1)})`)); exact("par", "Volume"); replacing();
  pick("frpr", "Balance");
  const [before, after] = replaceNow("parameter"), d = diff(before, after);
  ck("parameter: one action, only its parameter", d.w.length === 1 && acts(after, d.w[0])[0].p.Parameter === "Balance" && acts(after, d.w[0])[0].p.Constant === 0.5, d);
  out("parameter", before, after);
};
S.change = () => {
  if (!data().eff){ info("skipped: no effect on a strip"); return; }
  const u = uidsNamed("Test E")[0];
  open("action"); nameFilter("wname", "Test E"); replacing();
  pick("frpr", need("frpr").options.map(o => o.value).find(v => /^Open Effect/.test(v)));
  const [before, after] = replaceNow("change");
  ck("change: the plugin action changed, same effect", same(diff(before, after).w, [u]) && acts(after, u)[0].act === "Open Effect" && acts(after, u)[0].subj === acts(before, u)[0].subj, acts(after, u));
  out("change", before, after);
};
S.move = () => {
  if (!data().eff){ info("skipped: no effect on a strip"); return; }
  const u = uidsNamed("Test E")[0];
  open("target", "effect"); nameFilter("wname", "Test E"); replacing();
  const e = need("frpr");
  ck("move: other effects can be picked", e.options.filter(o => o.value).length > 0, e.options);
  let found = false;
  for (const v of e.options.map(o => o.value).filter(Boolean)){ pick("frpr", v); if (byId("fradd")){ found = true; break; } }
  if (!found){ info("skipped: every effect is already on that strip"); return; }
  const oneCopy = J(`(()=>{ const C = frFxCand(); return !!C && !C.lib && C.ids.length == 1; })()`);   // one copy: unticked points at it
  ck("move: 'Add it to …?' is asked; only a plugin with several copies waits for it", need("frgo").disabled === !oneCopy && /Add it to /.test(screen()), [oneCopy, need("frgo").disabled]);
  const c = need("fradd"); c.checked = true; fire(c, "change");
  const [before, after] = replaceNow("move"), d = diff(before, after);
  ck("move: the action points at the added effect on the same strip", same(d.w, [u]) && d.m.length === 1 && after.m[d.m[0]].fx.length === before.m[d.m[0]].fx.length + 1 && acts(after, u)[0].subj !== acts(before, u)[0].subj, d);
  out("move", before, after);
};

/* 4: Controller bindings and MIDI */
function openBindings(){
  open("bindings");
  const devs = need("frwhat").options.map(o => o.value).filter(Boolean);
  if (!devs.length) return null;
  const dev = devs.find(d => J(`frBndRows(${q(d)}, {split:true}).some(r=>r.act=='Group Parameter')`)) || devs[0];
  pick("frwhat", dev);
  return dev;
}
function bndScenario(name, set, check){
  if (!openBindings()){ info("skipped: no controller bindings"); return; }
  ck(name + ": same result list as the other types", /id="frsent"/.test(list()) && heads() === "|Found|Where|Now", heads());
  replacing();
  ck(name + ": New appears while Replace is open", heads() === "|Found|Where|Now|New", heads());
  if (!set()) return;
  const [before, after] = replaceNow(name), d = diff(before, after);
  ck(name + ": only bindings changed", !d.w.length && !d.m.length && d.h.length > 0 && check(before, after, d), d);
  out(name, before, after);
}
const trig = t => J(`frTrigParse(${q(t)})`);
const oneBinding = () => { click("frsn"); const i = J("(()=>{const n={}; FR.rows.forEach(r=>{const k=frBndId(r); n[k]=(n[k]||0)+1}); return frShown().filter(x=>n[frBndId(x.r)]==1 && !x.r.glob).map(x=>x.i)[0]})()"); tick(i, true); };
S.bndchannel = () => bndScenario("bndchannel", () => { oneBinding(); pick("frrch", "16"); return true; }, (b, a, d) => d.h.length === 1 && trig(a.h[d.h[0]].trig).ch === 16 && trig(a.h[d.h[0]].trig).num === trig(b.h[d.h[0]].trig).num);
S.bndnumber = () => bndScenario("bndnumber", () => { oneBinding(); pick("frrnum", "119"); return true; }, (b, a, d) => d.h.length === 1 && trig(a.h[d.h[0]].trig).num === 119 && JSON.stringify(a.h[d.h[0]].acts) === JSON.stringify(b.h[d.h[0]].acts));
S.bndkind = () => bndScenario("bndkind", () => { oneBinding(); const k = J("frShown().filter(x=>FR.tick.has(x.i))[0].r.p.kind"); pick("frrkind", k === "note" ? "cc" : "note"); return true; }, (b, a, d) => d.h.length === 1 && trig(a.h[d.h[0]].trig).kind !== trig(b.h[d.h[0]].trig).kind);
S.bndtarget = () => bndScenario("bndtarget", () => {
  const D = data();
  click("frsn");
  const i = J("frShown().filter(x=>x.r.act=='Group Parameter' && /^Group #/.test(x.r.subj)).map(x=>x.i)[0]");
  if (i === undefined || i === null){ info("skipped: no Color fader binding"); return false; }
  tick(i, true);
  const now = J(`FR.rows[${i}].subj`);
  pick("frrtg", "Group #" + (now === "Group #" + D.c2 ? D.c1 : D.c2));
  return true; }, (b, a, d) => d.h.length === 1 && a.h[d.h[0]].trig === b.h[d.h[0]].trig && JSON.stringify(a.h[d.h[0]].acts) !== JSON.stringify(b.h[d.h[0]].acts));
function midiScenario(name, set, check){
  const D = data(), u = D.btn[6];
  if (!D.midi.length){ info("skipped: no MIDI destination"); return; }
  open("midi");
  pick("frfmc", "7"); pick("frfmn", "113");
  ck(name + ": the Send MIDI action is found by channel and number", J("frShown().filter(x=>x.r.dir=='send').length") === 1 && heads() === "|Found|Where|Now" && rows().some(r => r[0] === "CC 113 · channel 7"), rows().slice(0, 3));
  click("frsn"); tick(J("frShown().filter(x=>x.r.dir=='send')[0].i"), true);
  replacing();
  if (!set()) return;
  const [before, after] = replaceNow(name);
  ck(name + ": only that action changed", same(diff(before, after).w, [u]) && !diff(before, after).h.length && check(acts(before, u)[0], acts(after, u)[0]), diff(before, after));
  out(name, before, after);
}
S.midichannel = () => midiScenario("midichannel", () => { pick("frrch", "3"); return true; }, (b, a) => a.p.Message === "b2717f" && a.subj === b.subj);
S.midinumber = () => midiScenario("midinumber", () => { pick("frrnum", "101"); return true; }, (b, a) => a.p.Message === "b6657f" && a.subj === b.subj);
S.mididest = () => midiScenario("mididest", () => { if (data().midi.length < 2){ info("skipped: one MIDI destination only"); return false; } pick("frrdest", data().midi[1]); return true; }, (b, a) => a.subj === data().midi[1] && a.p.Message === b.p.Message);

/* what only the screen shows: items 1, 3, 5, 6, 7 and the long lists */
S.screen = () => {
  const D = data();
  /* mixed rows: only what every ticked row can take */
  open("action"); nameFilter("wname", "Test M"); replacing();
  ck("mixed: same target kind, the common actions are offered", need("frpr").options.some(o => o.value === "Mixer Solo"));
  open("action"); nameFilter("wname", "Test O"); replacing();
  ck("mixed: Replace is off until something is picked", need("frgo").disabled === true && rows().every(r => r[3] === "" || r[3] === "no other action"), rows());
  pick("frpr", "Mute/Unmute Bus");
  ck("mixed: a row that can't take the picked action says why", rows().some(r => r[0] === "Send MIDI Message" && r[3] !== "" && !/^Mute\/Unmute Bus/.test(r[3])), rows());
  open("action", "Mute/Unmute Bus"); nameFilter("wname", "Test O"); replacing(); pick("frpr", "Solo Bus");
  ck("what gets lost is named in New", rows().every(r => /^Solo Bus · .*loses Ramp/.test(r[3])), rows());
  /* a direction with the button that the new action has no place for on that gesture */
  open("action", "Color Solo"); nameFilter("wname", "Test O"); replacing(); pick("frpr", "Color Mute");
  ck("the new action's direction can be picked, in the card's words", all().some(e => e.tag === "select" && e.options.some(o => o.text === "Mute on/off")) && !/follows the button/.test(screen()));
  /* 3: one name for code 3 */
  const words = J("['Group Mute','Group Solo','Group Play/Stop','Track Record/Stop','Enable/Disable Effect'].map(f=>{const r=RA.find(x=>fileId(x)==f); return teTypeWords(teDirOf({act:f,p:{}}, r))[3]})");
  ck("code 3 has the words of the folded line", JSON.stringify(words) === JSON.stringify(["Mute on/off", "Solo on/off", "Play/stop", "Record on/off", "On/off"]), words);
  const card = J("teOptionsHtml({act:'Group Mute',subj:'Group #1',p:{Type:3}}, RA.find(x=>x.name=='Color Mute'), 'Toggle') + teTypeRaw({act:'Group Mute',p:{Type:3}}, 'Type', 3)");
  ck("action card and raw values use them", /Mute on\/off/.test(card) && !/follows the button/.test(card));
  /* 5 */
  const picker = J("frPickerHTML('x','targets',{}) + Object.values(KLABEL).join(' ') + RT.effects.map(e=>e.owner).join(' ')");
  const bad = picker.match(/label="Colour|>Colour[ :]|\bon [Cc]olour\b|Colour (of|chosen)/);   // the editor's own words only: names in the project may hold anything
  ck("target pickers say Color", !bad, bad && picker.slice(bad.index, bad.index + 80));
  /* 8: long lists are drawn in parts, ticks and counts cover all hits */
  open("action"); replacing();
  const n = J("frShown().length"), drawn = rows().length;
  ck("all hits are ticked and counted, the rows are drawn in parts", J("FR.tick.size") === n && drawn === Math.min(n, J("FR_CHUNK")) && new RegExp("\\b" + n + " actions").test(strip(list())), [n, drawn]);
  let t = Date.now(); filter("ges", "Press"); const t1 = Date.now() - t;
  t = Date.now(); filter("ges", ""); const t2 = Date.now() - t;
  info(n + " actions: filter change " + t1 + " / " + t2 + " ms");
  ck("a filter change stays quick", Math.max(t1, t2) < 3000, [t1, t2]);
  /* 6: Fix all and the delete window name a send by its bus */
  const bus1 = D.buses.length ? D.buses[0][1] : "";
  if (bus1){
    const u = D.btn[3];
    R(`commit(()=>{ E.drafts=E.drafts||{}; E.drafts[${q(u)}]=[{b:null,g:'Press',a:[{act:'Group Parameter',subj:'Group #999999',p:{Parameter:'Send 1',Action:1,Constant:0.5},t:'Sequential'},{act:'Group Parameter',subj:'#999998:Send 1',p:{Action:1},t:'Sequential'}]}]; })`);
    R("probPageOnly=false; fixAllOpen('ghost')");
    const G = J("ghostGroups(false).map(g=>g.id)");
    for (const id of G.filter(x => /^99999/.test(x))){
      R(`fixAllOpen('ghost', ${q(id)})`);
      radio("fxmode", "replace"); pick("fxto", "Group #" + D.c1);
      const h = strip(screen());
      ck("Fix all shows the bus, never 'Send N'", !/\bSend \d/.test(h) && h.includes(bus1), h.slice(0, 600));
    }
    R("closeModal(); undo()");
    /* delete the bus the action sends to */
    R(`commit(()=>mxDelete(${q(D.buses[0][0])}))`);
    pg.timers.splice(0).forEach(f => f());
    if (byId("iubox")){
      radio("iumode", "replace");
      const to = all().find(e => /^iuto/.test(e.id || ""));
      const v = to.options.map(o => o.value).find(x => x === "Group #" + D.c1); if (v) pick(to, v);
      const h = strip(screen());
      ck("the delete window shows the bus, never 'Send N'", !/\bSend \d/.test(h), h.slice(0, 800));
    } else info("skipped: the delete window did not ask");
    const bad = J(`(()=>{ const T = mxOrder().filter(i=>teSendsOf(i) && teSendsOf(i).length).map(i=>(frTargets().find(t=>t.v == "Group #" + i) || {v:"#" + i}).v), out = []; let n = 0;
      T.forEach(x=>T.forEach(y=>{ const k = fxKnownParams(y, "p"); for (let i = 1; i < 16; i++){ const was = frSlotBuses([x], i), v = frMatchParam("Send " + i, k, "", [x], y), m = v.match(/^Send (\\d+)$/), now = m ? frSlotBuses([y], +m[1]) : []; n++;
        const can = was.length && Array.from({length:15}, (_, j)=>frSlotBuses([y], j + 1)[0]).indexOf(was[0]) >= 0; if (can ? now[0] !== was[0] : v !== "") out.push([x, y, i, v]); } })); return {n:n, bad:out}; })()`);
    ck("a replaced strip: every send goes to the same bus, or asks (" + bad.n + " cases)", bad.n > 100 && !bad.bad.length, bad.bad.slice(0, 5));
  }
};

S.dump = () => console.log("DUMP " + JSON.stringify({errs: pg.errs, d: dump(), ghosts: J("frAllUids().filter(u=>itemByUid(u)).reduce((n,u)=>n+((allFlags()[u]||[]).filter(f=>f.k=='ghost').length),0)")}));

try {
  if (mode !== "dump") ck(mode + ": the page starts without errors", pg.errs.length === 0, pg.errs);
  S[mode]();
} catch (e) { ck(mode + ": the harness ran to its end", false, String(e && e.stack || e).split("\n").slice(0, 5).join(" / ")); }
process.exit(fails ? 1 : 0);
