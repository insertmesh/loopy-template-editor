"use strict";
/* v0.20.008 Find & replace: what every Type and filter finds, and what the replaces write. Driven through the popup's own selects, boxes and
   buttons (node, the REAL generated page in a stubbed DOM). Called by test_v020_8_find.py.
   usage: node v020_8_find_harness.js <page.html> <tests dir> counts|<scenario>|dump <out dir> */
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
const nameFilter = (k, v) => { const e = all().find(x => x.dataset.frt === k); if (!e) throw new Error("no name filter " + k); pick(e, v); };
const click = id => fire(need(id), "click");
const radio = (name, value) => { const e = all().find(x => x.name === name && x.value === value); if (!e) throw new Error("no radio " + value); e.checked = true; fire(e, "change"); };
const tick = (i, on) => { const e = all().find(x => x.dataset.fr === String(i)); if (!e) throw new Error("row not drawn: " + i); e.checked = on; fire(e, "change"); };
const strip = h => String(h).replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const screen = () => [els.mbox].concat(all()).map(e => e._h || "").join(" ");
const list = () => String(els.frprev.innerHTML);
const heads = () => [...list().matchAll(/<th [^>]*>([^<]*)<\/th>/g)].map(m => m[1]).join("|");
const rows = () => [...list().matchAll(/<tr[^>]*><td[^>]*><input type="checkbox" data-fr="(\d+)"[^>]*><\/td>(.*?)<\/tr>/g)].map(m => [...m[2].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => strip(c[1])));
const open = (type, what) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); pick("frtype", type); if (what !== undefined && what !== null) pick("frwhat", what); };
const replacing = () => click("frrepl");

/* ---- the project as words that stay the same after a save (a new effect gets a new number) ---- */
const DUMP = `(()=>{
  const chain = o=>(o.pre||[]).concat(o.post||[]).map(String);
  const norm = s=>String(s == null ? "" : s).replace(/#(\\d+|[A-Za-z]+\\d+)/g, (m, id)=>{ const o = mo(id);
    return o && o.t == "Effect" ? "#fx[" + o.comp + " on " + fxOwners(id).map(x=>mxName(x[0]) + " " + chain(mo(x[0])).indexOf(String(id))).join(" + ") + "]" : m; });
  const sorted = o=>o && typeof o == "object" && !Array.isArray(o) ? Object.keys(o).sort().reduce((n, k)=>(n[k] = sorted(o[k]), n), {}) : o;
  const w = {};
  frAllUids().forEach(u=>{ const it = itemByUid(u); if (!it || (E.edits[u] && E.edits[u].deleted)) return;
    w[u] = {kind:frKK(it), label:FR_NONAME.includes(it.kind) ? "" : frLab(it), frame:it.frame, color:it.kind == "track" ? String(trackGid(it) || "") : String(colorFor(it)).toLowerCase(),
      cells:it.kind == "buttongrid" ? it.options : it.kind == "steppeddial" ? it.count : null,
      acts:(draftOf(u)||[]).filter(b=>b.a.length).slice().sort((a, b)=>String(a.g) < String(b.g) ? -1 : 1).map(b=>[b.g, b.a.map(a=>[a.act, norm(a.subj), a.t, sorted(a.p||{}), sorted(a.x||null), a.o && Object.keys(a.o).length ? sorted(a.o) : null])])}; });
  const m = {};
  mxOrder().forEach(s=>{ const o = mo(s); m[s] = {name:mxName(s), fx:chain(o).map(f=>mo(f).comp), sends:(o.sends||[]).map(x=>mxName(frSendBus(x)))}; });
  const h = {};
  const seen = {};                                                  // by trigger, not by place: a removed binding moves the later ones up
  HW.forEach(b=>{ const k = [b.prof, b.dev, frBndCur(b)].join(" / "); seen[k] = (seen[k] || 0) + 1; const left = (b.acts||[]).filter(a=>{ const k = hwBaseKey(b) + "\\u0000" + a.j, e = (E.hwd||{})[k] || (E.hw||{})[k]; return !(e && e.del); });
    if (!left.length && (b.acts||[]).length){ seen[k]--; return; }      // every action of it is removed: the binding goes
    h[k + " / " + seen[k]] = {trig:frBndCur(b), acts:left.map(a=>[a.id, norm(hwCurSubj(b, a.j)), sorted(a.params||{})])}; });
  return {w:w, m:m, h:h};
})()`;
const dump = () => J(DUMP);
const diff = (a, b) => ["w", "m", "h"].reduce((o, k) => { o[k] = Object.keys(Object.assign({}, a[k], b[k])).filter(x => JSON.stringify(a[k][x]) !== JSON.stringify(b[k][x])); return o; }, {});
const acts = (d, uid) => [].concat(...d.w[uid].acts.map(b => b[1].map(a => ({g: b[0], act: a[0], subj: a[1], t: a[2], p: a[3]}))));


const name = (k, mode, text) => { const m = all().find(e => e.tag === "select" && e.dataset.frm === k); if (!m) throw new Error("no name level " + k); pick(m, mode);
  if (mode === "is") pick(all().find(e => e.dataset.frw === k), text); else nameFilter(k, text); };
const hits = () => J("frShown().length");
const exact = (k, text) => name(k, "is", J(`frSuggest(${q(k)})`).find(n => String(n).toLowerCase() === String(text).toLowerCase()) || text);
const optionNames = id => (byId(id) ? need(id).options.map(o => o.value).filter(Boolean) : []);
const groupsOf = id => J(`[...document.createElement("div").querySelectorAll("x")]`);
const change = e => { const c = typeof e === "string" ? need(e) : e; c.checked = true; fire(c, "change"); };
const tickOnly = uids => { click("frsn"); J("frShown().map(x=>[x.i, String(x.r.uid)])").filter(x => uids.includes(x[1])).forEach(x => R(`FR.tick.add(${x[0]})`)); R("frDraw()"); };
const tickedUids = () => J("[...new Set(frTicked().filter(x=>x.r.uid!=null).map(x=>String(x.r.uid)))]");
const S = {};
const cfg = () => JSON.parse(fs.readFileSync(path.join(outDir, "cfg.json"), "utf8"));   // what to work on, counted from the file by the Python side

/* (a) every Type and every filter: the number of hits, for the Python side to compare with the file */
S.counts = () => {
  const spec = JSON.parse(fs.readFileSync(path.join(outDir, "spec.json"), "utf8")), got = [];
  spec.forEach(c => {
    try {
      open(c.type, c.what);
      (c.steps || []).forEach(s => {
        if (s[0] === "where") filter(s[1], s[2]);
        else if (s[0] === "name") name(s[1], s[2], s[3]);
        else if (s[0] === "exact") exact(s[1], s[2]);
        else if (s[0] === "text") nameFilter(s[1], s[2]);
        else if (s[0] === "option") pick("frfo", s[1]);
      });
      got.push(hits());
    } catch (e) { got.push("error: " + e.message); }
  });
  fs.writeFileSync(path.join(outDir, "counts.json"), JSON.stringify(got));
};

/* (b) replaces: before / after, the payload, and which objects were ticked */
function finish(label, extra){
  const before = dump(), ticked = tickedUids();
  const go = need("frgo"); ck(label + ": Replace ticked is on", go.disabled === false, strip(list()).slice(0, 500));
  const n0 = J("undoS.length"); fire(go, "click");
  const after = dump(), steps = J("undoS.length") - n0;
  R("undo()"); const back = dump(); R("redo()");
  ck(label + ": one undo step takes all of it back", steps === 1 && JSON.stringify(back) === JSON.stringify(before), [steps, diff(before, back)]);
  R("teApplyAll({quiet:true})");
  const changes = J("changes().map(c=>String(c.t)+' | '+String(c.s))");
  ck(label + ": the Changes list names it", changes.length > 0);
  fs.writeFileSync(path.join(outDir, label + ".json"), JSON.stringify(Object.assign({payload: J("buildPushPayload()"), after: after, changed: diff(before, after), ticked: ticked, changes: changes}, extra || {})));
  return [before, after];
}
const newTexts = () => rows().map(r => r[3] || "");

/* gestures: Press -> Long Press with each of the three choices; a cell gesture */
function gesture(label, from, to, choice){
  open("gesture"); exact("gsel", from); replacing(); pick("frpr", to);
  const radios = all().filter(e => e.name === "frgm").map(e => e.value);
  if (choice){ ck(label + ": replace / add after / leave are offered", radios.join() === "replace,add,leave", radios); radio("frgm", choice); }
  const [before, after] = finish(label, {from: from, to: to});
  return [before, after];
}
S.gesturereplace = () => gesture("gesturereplace", "Press", "Long Press", "replace");
S.gestureadd = () => gesture("gestureadd", "Press", "Long Press", "add");
S.gestureleave = () => gesture("gestureleave", "Press", "Long Press", "leave");
S.gesturecell = () => {
  const cell = J("[...new Set(frAllUids().flatMap(u=>(draftOf(u)||[]).map(b=>b.g)).filter(g=>/#/.test(g)).map(g=>String(g)))]")[0];
  if (!cell){ info("skipped: gesturecell: no cell gesture"); return; }
  const base = cell.split("#")[0];
  open("gesture"); exact("gsel", base); replacing();
  const to = optionNames("frpr").includes("Long Press") ? "Long Press" : optionNames("frpr")[0];
  gesture("gesturecell", base, to, "add");
};
/* effects: one of the project, and one of the library that the project does not have */
function fxOpen(effect){ open("target", "effect"); exact("tname", effect); replacing(); }
const libValues = () => optionNames("frpr").filter(v => v.indexOf("fx:lib:") === 0);
const dropUnknown = () => all().filter(x => x.dataset.frl !== undefined).map(x => x.dataset.frl).forEach(l => { const s = all().find(x => x.dataset.frl === l); if (s && !s.value) pick(s, "@del"); });
const pickParams = () => all().filter(x => x.dataset.frl !== undefined).map(x => x.dataset.frl).forEach(l => { const s = all().find(x => x.dataset.frl === l);
  if (s && !s.value && s.options){ const o = s.options.map(o => o.value).filter(v => v && v !== "@del")[0]; if (o) pick(s, o); } });
function addEffect(label, value, extra){
  pick("frpr", value); pickParams();
  if (!cfg().master && need("frgo").disabled === true && !byId("fradd")) dropUnknown();   // no parameter of the new effect is known for these actions: they are removed
  const oneCopy = J(`(()=>{ const C = frFxCand(); return !!C && !C.lib && C.ids.length == 1; })()`);   // one copy: unticked points at it
  ck(label + ": only a plugin with several copies (or a new one) waits for 'Add it to …?'", !byId("fradd") || oneCopy || need("frgo").disabled === true, strip(need("frrp")._h));
  if (byId("fradd")) change("fradd");
  if (!cfg().master && need("frgo").disabled === true){ dropUnknown(); if (byId("fradd")) change("fradd"); }
  return finish(label, extra);
}
S.fxadd = () => {
  const C = cfg(), F1 = C.fxadd;
  if (!F1.n){ info("skipped: fxadd: no action aims at an effect"); return; }
  fxOpen(F1.name);
  ck("fxadd: " + F1.n + " actions", hits() === F1.n, hits());
  const project = optionNames("frpr").filter(v => /^fx:(?!lib:)/.test(v)), text = v => need("frpr").options.find(o => o.value === v).text;
  let v = C.master ? project.find(v => /lowpass/i.test(text(v))) : null;
  if (!C.master){                                                    // another effect of the project that at least one strip has to get
    const other = project.filter(x => text(x).toLowerCase().indexOf(F1.name.toLowerCase()) < 0);
    v = other.find(x => { pick("frpr", x); pickParams(); return !!byId("fradd"); }) || other[0];
    fxOpen(F1.name);
  }
  if (!v){ info("skipped: fxadd: the project has no second effect to replace it with"); return; }
  const h = need("frrp")._h;
  ck("fxadd: Project and Library groups", /<optgroup label="Project">/.test(h) && /<optgroup label="Library">/.test(h), h.slice(0, 400));
  pick("frpr", v); pickParams();
  if (C.master) ck("fxadd: it is added to 2 strips", /Add it to [^<]+ \(and 1 more\)\?/.test(screen()), strip(screen()).slice(-600));
  else ck("fxadd: a strip without that effect is asked about", !byId("fradd") || /Add it to [^<]+\?/.test(screen()), strip(screen()).slice(-600));
  addEffect("fxadd", v);
};
S.fxlib = () => {
  const F2 = cfg().fxlib;
  if (!F2.n){ info("skipped: fxlib: no action aims at an effect"); return; }
  fxOpen(F2.name);
  ck("fxlib: " + F2.n + " actions", hits() === F2.n, hits());
  const libs = libValues();
  ck("fxlib: effects of the library the project lacks are offered", libs.length > 0, optionNames("frpr"));
  const none = J("frLibPlugins('Effects').map(x=>x[1].toLowerCase())").filter(n => J("frPlugGroups().all.filter(g=>g.grp=='Effects').map(g=>g.name.toLowerCase())").includes(n));
  ck("fxlib: none of them is already in the project", !none.length, none);
  if (!libs.length) return;
  let lib0 = libs[0];
  if (!cfg().master){                                                // a library effect whose parameters let "Replace ticked" go on
    const works = (x, drop) => { pick("frpr", x); pickParams(); if (drop) dropUnknown(); if (byId("fradd")) change("fradd"); return need("frgo").disabled === false; };
    lib0 = libs.find(x => works(x, false)) || libs.find(x => works(x, true)) || libs[0];    // best: one whose parameters are known, so that the effect is really added
    fxOpen(F2.name);
  }
  pick("frpr", lib0);
  const unknown = newTexts().filter(t => t === "parameter not known yet").length, lines = all().filter(x => x.dataset.frl !== undefined);
  info("fxlib: " + J(`frFxCand().name`) + ", " + unknown + " rows wait for a parameter, " + lines.length + " parameter lines");
  ck("fxlib: an unknown parameter says so and doesn't stop the other actions", !lines.length || /parameter not known yet/.test(screen()), strip(screen()).slice(-500));
  addEffect("fxlib", lib0, {lib: lib0.slice(3)});
};
S.plugin = () => {
  const P1 = cfg().plugin.name;
  if (!P1){ info("skipped: plugin: the project has no effect on a strip"); return; }
  open("plugin"); exact("pname", P1);
  replacing();
  const libs = optionNames("frpr").filter(v => v.indexOf("lib:") === 0);
  if (!libs.length){ info("skipped: plugin: nothing in the library"); return; }
  pick("frpr", libs[0]);
  all().filter(x => x.dataset.frl !== undefined).map(x => x.dataset.frl).forEach(l => { const s = all().find(x => x.dataset.frl === l); if (s && !s.value) pick(s, "@del"); });
  finish("plugin", {lib: libs[0], plugin: P1});
};
S.send = () => {
  open("target", "send");
  const names = J("frSuggest('tname')"), name0 = names.find(n => /mon/i.test(n)) || names[0];
  exact("tname", name0); replacing();
  for (const v of optionNames("frpr")){ pick("frpr", v); if (need("frgo").disabled === false) break; }
  finish("send");
};
S.option = () => {
  open("action"); exact("apar", "Input Gain"); pick("frfo", "Ramp");
  const n = cfg().option;
  ck("option: Input Gain > Ramp > Any finds " + n, n > 0 && hits() === n, hits());
  replacing();
  const vals = need("frov").tag === "select" ? need("frov").options.map(o => o.value).filter(Boolean) : ["2", "4"];
  for (const v of vals){ pick("frov", v); if (need("frgo").disabled === false) break; }
  finish("option");
};
S.rename = () => {
  open("widget"); name("wname", "has", "m");
  const n = cfg().rename;
  ck("rename: " + n + " names contain m", n > 0 && hits() === n, hits());
  open("widget", "button"); name("wname", "has", "m");
  replacing(); need("frnew"); R("FR.repl='N_'; frDraw()");
  finish("rename");
};
/* kind changes: one widget / clip of every other kind (with actions where there is one) becomes <kind> */
const sample = to => J(`(()=>{ const by={}; frItems().forEach(it=>{ const k=frKK(it); if (k==${q(to)}) return; const n=(draftOf(it.uid)||[]).length; if (!by[k] || (!by[k][1] && n)) by[k]=[String(it.uid), n]; }); return Object.values(by).map(x=>x[0]); })()`);
function kind(to){
  const label = "kind_" + to.replace(/:/g, "_");
  const uids = sample(to);
  open("widget"); replacing(); tickOnly(uids);
  pick("frpr", to);
  const lost = byId("frlost");
  const [before, after] = finish(label, {to: to});
  const d = diff(before, after), sorts = uids.filter(u => (before.w[u].kind.indexOf("track:") === 0) !== (to.indexOf("track:") === 0));
  const own = u => JSON.stringify(after.w[u].acts.map(b => [b[0], b[1].length])) === JSON.stringify(before.w[u].acts.map(b => [b[0], b[1].length]));
  ck(label + ": the ticked ones are that kind, their actions stay", uids.every(u => d.w.includes(u) && after.w[u].kind === to && own(u)) && !d.m.length, [uids, d.w, uids.map(u => after.w[u].kind)]);
  ck(label + ": others change only when something stops / starts being a clip", sorts.length > 0 || (d.w.length === uids.length && !d.h.length), [sorts, d.w, d.h.length]);
  /* the drawing, the side panel, copy and paste cope with the changed kind */
  const errs = J(`(()=>{ const out=[]; const u=${q(uids)}; try{ u.forEach(x=>{ sel=new Set([x]); tab="w"; const it=itemByUid(x); cur=it.page; render(); renderPanel(); tip(it,{clientX:0,clientY:0}); }); }catch(e){ out.push("draw: "+e.message); }
    try{ const n=E.added.length; u.forEach(x=>{ cur=itemByUid(x).page; sel=new Set([x]); teCopyWidgets([x]); tePasteWidgets(); }); const made=E.added.slice(n);
      made.forEach((a,i)=>{ const it=itemByUid(a.uid), src=itemByUid(u[i]); if (it && src && frKK(it)!==frKK(src)) out.push("copy kind "+frKK(it)+" of "+frKK(src)); if (it && it.kind=="track" && !trackGid(it)) out.push("copied clip without Color"); });
      const P=buildPushPayload(); (P.added||[]).forEach(a=>{ if (a.from && BYID[a.from] && BYID[a.from].kind!==a.kind) out.push("copy from another kind"); }); while (E.added.length>n) undo(); }catch(e){ out.push("copy: "+e.message); }
    sel=new Set(); return out; })()`);
  ck(label + ": drawing, panel, tooltip, copy / paste work", !errs.length, errs);
  R("E = JSON.parse(JSON.stringify(E)); afterChange()");
  ck(label + ": a restored draft holds the same", JSON.stringify(dump()) === JSON.stringify(after), diff(after, dump()));
}

/* one save with several swaps: Button -> Slider, MIDI loop -> Audio loop, a filled clip -> Button, a Button -> Audio loop */
S.kindmix = () => {
  const pickOne = test => J(`(()=>{ const all=frItems().filter(it=>!it.isNew); const it=all.find(it=>${test}); return it ? String(it.uid) : ""; })()`);
  const btn = pickOne('it.kind=="button" && (draftOf(it.uid)||[]).length'), btn2 = J(`String(frItems().filter(it=>!it.isNew && it.kind=="button" && String(it.uid)!=${q(btn)})[0].uid)`);
  const midi = pickOne('frKK(it)=="track:midi:loop"');
  let filled = pickOne('it.kind=="track" && it.filled');
  if (!filled && !cfg().master){
    filled = pickOne('frKK(it)=="track:audio:loop"');
    info("skipped: kindmix, a clip with a recording to Button: the project has no recording and the editor cannot make one; an empty audio clip was used");
  }
  const before = dump(), steps = [[btn, "slider:fader"], [midi, "track:audio:loop"], [filled, "button"], [btn2, "track:audio:loop"]];
  ck("kindmix: the project has all four", steps.every(s => s[0]), steps);
  let changes = [];
  steps.forEach(([uid, to]) => { if (!uid) return; open("widget"); replacing(); tickOnly([uid]); pick("frpr", to); fire(need("frgo"), "click"); });
  R("teApplyAll({quiet:true})");
  changes = J("changes().map(c=>String(c.t)+' | '+String(c.s))");
  const after = dump();
  ck("kindmix: each is the new kind", steps.every(([u, to]) => after.w[u] && after.w[u].kind === to), steps.map(([u]) => after.w[u] && after.w[u].kind));
  const P = J("buildPushPayload()");
  ck("kindmix: the payload carries midi / loop / style / gid", Object.values(P.retype || {}).length === 4 && P.retype[String(J(`itemByUid(${q(btn)}).id`))].style === "fader" && String(P.retype[String(J(`itemByUid(${q(btn2)}).id`))].gid || "") !== "", P.retype);
  fs.writeFileSync(path.join(outDir, "kindmix.json"), JSON.stringify({payload: P, after: after, changed: diff(before, after), ticked: steps.map(s => s[0]), changes: changes}));
};
/* library swap (test_v020_8_libswap.py): "libswap|<plugin name>|<library key>|<label>" = Type Plugin, all copies, a library plugin */
S.libswap = (pname, key, label) => {
  open("plugin"); exact("pname", pname); replacing();
  ck(label + ": the library offers it", optionNames("frpr").includes("lib:" + key), optionNames("frpr"));
  pick("frpr", "lib:" + key); pickParams();
  all().filter(x => x.dataset.frl !== undefined).map(x => x.dataset.frl).forEach(l => { const s = all().find(x => x.dataset.frl === l); if (s && !s.value) pick(s, "@del"); });
  const names = ()=>J("allFx().map(f=>[String(f), fxName(f) + fxLetter(f)]).sort()");
  finish(label);
  fs.writeFileSync(path.join(outDir, label + ".names.json"), JSON.stringify(names()));
};
S.dump = () => { let ghosts = -1; try { ghosts = J("ghostGroups(false).length"); } catch (e) {} console.log("DUMP " + JSON.stringify({names: J("allFx().map(f=>[String(f), fxName(f) + fxLetter(f)]).sort()"), errs: pg.errs, d: dump(), ghosts: ghosts})); };

try {
  if (pg.errs.length) throw new Error("page errors: " + pg.errs.join("; "));
  const part = mode.split("|"); if (mode.indexOf("kind_") === 0) kind(mode.slice(5)); else S[part[0]](...part.slice(1));
} catch (e) { ck(mode + ": the harness ran to its end", false, String(e.stack || e)); }
process.exit(fails ? 1 : 0);
