"use strict";
/* TE-123 page checks (called by v020_delete_common.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node v020_delete_harness.js <rendered page.html> <tests dir> <out dir for the save payloads> <targets.json> <part 1|2> */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, outDir, targetsFile, part] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const T = JSON.parse(fs.readFileSync(targetsFile, "utf8"));
for (const k of ["fx1","fx1strip","fx2","fx2strip","fx3","fx3strip","otherstrip","bus","bus2","inp","inp2","inp3","sendstrip"]) T[k] = JSON.stringify(String(T[k]));   // mixer ids are text in the page
const fetchOk = async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})});
const load = makeLoader(pageFile);
let fails = 0, n = 0;
const ck = (label, cond, extra) => { n++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : JSON.stringify(extra).slice(0, 600)))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const text = h => String(h).replace(/<option[^>]*>/g, " ").replace(/<[^>]*>/g, " ").replace(/#[0-9a-fA-F]{6}\b/g, "");

/* a fresh page with its helpers */
function fresh(){
  const g = load({fetch: fetchOk, storage: {}});
  g.R("mode='setup'");
  g.R(`var tu = id=>{ for (let i=0;i<D.pages.length;i++){ const it = itemsOf(i).find(x=>String(x.id)===String(id)); if (it) return it; } return null; };
    var tpage = sid=>D.pages.findIndex(p=>String(p.sid)===String(sid));
    var users = ()=>{ const out={w:{}, h:{}}; iuItems(it=>{ out.w[it.uid]=draftOf(it.uid).map(b=>b.a.map(a=>[a.act,a.subj,(a.p||{}).Parameter||""])); });
      hwScanRows().forEach(r=>{ const k=r.key, e=iuHwEntry(k); out.h[k]= e&&e.del ? null : (e? e.subj : r.old); }); return JSON.stringify(out); };
    var auto = ()=>{ const S = IU.S; S.ch.mode="replace";
      /* nothing changes while targets are tried out: build the target lists once, not once for every option tried */
      const keep={}; ["frTargets","fxExtraTargets","frMidDests"].forEach(n=>{ const f=globalThis[n]; let c; keep[n]=f; globalThis[n]=()=>c||(c=f()); });
      for (const th of S.things){ const K = iuKinds(S, th.key); if (!K.rows.length) continue;
        const c = S.ch.by[th.key] || (S.ch.by[th.key] = {repl:"", pmap:{}});
        const opts = [c.repl].concat(frTargets().concat(fxExtraTargets()).map(x=>x.v)).filter(Boolean)
          .filter(v=>iuOptions('<option value="'+esc(v)+'">x</option>', S));
        for (const v of opts){ c.repl=v; c.pmap={}; K.lines.forEach(L=>{ const k=iuKnown(S, v, L.src, L); if (k.length && !frMatchParam(L.name,k,"")) c.pmap[L.k]=k[0]; });
          const P = iuPlan({things:[th], rows:S.rows, ch:S.ch}); if (P.ok) break; c.repl=""; } }
      Object.assign(globalThis, keep);
      IU.redraw(); const P = iuPlan(S); return P.ok ? "" : P.why; };`);
  g.run = () => { g.timers.splice(0).forEach(f => f()); };
  g.open = () => !!g.J("!!IU.S");
  return g;
}

/* one way to delete: {name, setup (js, before), del (js), go: id of the confirm button, gone: js -> true when it is deleted} */
function scenario(s){
  const tag = s.name;
  for (const how of ["cancel", "remove", "replace"]){
    const g = fresh(), R = g.R, J = e => g.J(e), els = g.els;
    if (s.setup) R(s.setup);
    R("teApplyAll({quiet:true}); IU.S=null"); g.run();
    const s0 = R("snap()"), u0 = R("users()"), undo0 = R("undoS.length");
    R(s.del); g.run();
    const go = () => R(`document.getElementById(${q(s.go || "iugo")}).onclick({target:{}, stopPropagation(){}})`);
    if (how === "cancel"){
      ck(tag + ": asks before deleting, with counts and both choices", g.open() && /Still in use:/.test(els.iubox.innerHTML) && /(action\(s\) on \d+ widget|controller mapping)/.test(els.iubox.innerHTML)
        && />|value="replace"/.test(els.iubox.innerHTML) && /Replace with…/.test(els.iubox.innerHTML) && /Remove the actions/.test(els.iubox.innerHTML), [g.errs, g.open()]);
      if (!g.open()) return;
      const shown = text(els.iubox.innerHTML) + " " + text(s.go ? "" : els.mbox.innerHTML);
      ck(tag + ": names, no object numbers", !NUM.test(shown), (shown.match(NUM) || [])[0]);
      ck(tag + ": nothing is changed while it asks", R("snap()") === s0 && R("undoS.length") === undo0);
      go(); g.run();
      ck(tag + ": the button does nothing before a choice", R("snap()") === s0);
      R("closeModal()");
      ck(tag + ": Cancel changes nothing", R("snap()") === s0 && R("undoS.length") === undo0);
      continue;
    }
    if (!g.open()) return;
    if (how === "remove") R("IU.S.ch.mode='remove'; IU.redraw()");
    else { const why = R("auto()"); ck(tag + ": Replace with… can be filled in", why === "", why); if (why) continue; }
    go(); g.run();
    const gone = J(s.gone), dead = J(`(()=>{ const R = E.iu && E.iu[E.iu.length-1]; if (!R) return ["no record"]; const d = new Map(R.keys.map(k=>[k, null])); const A = iuAlive(); return R.keys.filter(k=>A.has(k)); })()`);
    const left = J(`(()=>{ const out=[]; const R0 = E.iu[E.iu.length-1]; const keys = R0.keys.filter(k=>k.indexOf("o:")===0).map(k=>k.slice(2));
      iuItems(it=>draftOf(it.uid).forEach(b=>b.a.forEach(a=>{ if (teTargetIds(a.subj).some(i=>keys.includes(i))) out.push(it.label+" "+a.subj); })));
      hwScanRows().forEach(r=>{ const e = iuHwEntry(r.key); if (e && e.del) return; const s = e ? e.subj : r.old; if (teTargetIds(s).some(i=>keys.includes(i))) out.push(r.prof+" "+s); });
      return out; })()`);
    ck(tag + ": " + how + " deletes it and no action or mapping points at it", gone && left.length === 0 && dead.length === 0, [gone, left, dead, g.errs]);
    ck(tag + ": " + how + " is one undo step", R("undoS.length") === undo0 + 1, R("undoS.length") - undo0);
    R("teApplyAll({quiet:true})");
    const payload = J("teBuildPayload()");
    fs.writeFileSync(path.join(outDir, s.file + "_" + how + ".json"), JSON.stringify(payload));
    if (s.unwritten) ck(tag + ": the save carries none of its action changes (it can't delete this yet)", !JSON.stringify(payload.actions || {}).length || Object.keys(payload.actions || {}).length === 0, Object.keys(payload.actions || {}));
    R("undo(); undo()");
    ck(tag + ": " + how + " + Ctrl+Z brings back the thing and its actions", R("users()") === u0 && !J(s.gone));
    /* keeping it again from the Changes list */
    R("redo(); redo()");
    R(`(()=>{ for (let i=0;i<9;i++){ const c = changes().find(x=>${s.entry}); if (!c) break; teRemoveEntry(c, []); } })()`); g.run();
    ck(tag + ": " + how + ", then ✕ on its Changes entry: the thing and its actions are back", !J(s.gone) && R("users()") === u0, [J(s.gone), J(`changes().map(x=>x.t)`)]);
  }
}

const item = id => `!tu(${q(id)}) || !!(E.edits[tu(${q(id)}).uid]||{}).deleted`;
const goneItem = id => `(()=>{ let found=false; iuItems(it=>{ if (String(it.id)===${q(String(id))}) found=true; }); return !found; })()`;
const select = ids => `sel.clear(); ${ids.map(i => `sel.add(tu(${q(i)}).uid);`).join("")}`;
const colourRadio = (mode, to) => `document.querySelector('input[name="dcmode"]:checked').value=${q(mode)}; ${to ? `document.getElementById("dcto").value=${q(to)};` : ""}`;

try {
  const S = [
    {name: "widget (Delete key / button / menu)", file: "widget", setup: `show(0); ${select([T.w1])}`, del: "deleteSel()", gone: goneItem(T.w1), entry: "x.cls=='del'"},
    {name: "several widgets", file: "widgets", setup: `show(0); ${select([T.w1, T.w2, T.w3])}`, del: "deleteSel()", gone: goneItem(T.w2), entry: "x.cls=='del'"},
    {name: "widgets via Fix all / Delete widget", file: "widgetfix", del: `deleteWidgets([tu(${q(T.w1)}).uid])`, gone: goneItem(T.w1), entry: "x.cls=='del'"},
    {name: "clip", file: "clip", setup: `show(tu(${q(T.c1)}).page); ${select([T.c1])}`, del: "deleteSel()", gone: goneItem(T.c1), entry: "x.cls=='del'"},
    {name: "clip in a list of targets", file: "cliplist", setup: `show(tu(${q(T.c2)}).page); ${select([T.c2])}`, del: "deleteSel()", gone: goneItem(T.c2), entry: "x.cls=='del'"},
    {name: "page (its own dialog)", file: "page", del: `teDeletePage(tpage(${q(T.page)}))`, go: "dpgo", gone: `tePageDeleted(tpage(${q(T.page)}))`, entry: "String(x.uid).indexOf('__ds')===0"},
    {name: "colour with its clips (its own dialog)", file: "colourdel", del: `${colourRadio("delete")} teDeleteColour(${q(T.gdel)}) || teDeleteColour(Number(${q(T.gdel)}))`, go: "dcgo",
      gone: `iuGoneColours().has(${q(String(T.gdel))})`, entry: "String(x.uid).indexOf('__dg')===0"},
    {name: "colour, clips moved (its own dialog, panel Delete)", file: "colourmove", del: `${colourRadio("move", String(T.gto))} mxDelete(Number(${q(T.gmove)}))`, go: "dcgo",
      gone: `iuGoneColours().has(${q(String(T.gmove))})`, entry: "String(x.uid).indexOf('__dg')===0"},
    {name: "effect removed from its strip", file: "fx", del: `mxRemoveEffect(${T.fx1strip}, (mo(${T.fx1strip}).pre||[]).includes(${T.fx1})?'pre':'post', ${T.fx1})`, gone: `!allFx().includes(${T.fx1})`, entry: "x.mx"},
    {name: "several effects from their strips", file: "fxmulti", del: `commit(()=>[[${T.fx2strip},${T.fx2}],[${T.fx3strip},${T.fx3}]].forEach(([s,f])=>["pre","post"].forEach(w=>{ if ((mo(s)[w]||[]).includes(f)) mxPut(s, {[w]:mo(s)[w].filter(x=>x!=f)}); })))`,
      gone: `!allFx().includes(${T.fx2}) && !allFx().includes(${T.fx3})`, entry: "x.mx"},
    {name: "bus", file: "bus", mixer: true, del: `mxDelete(${T.bus})`, gone: `isDelMx(${T.bus})`, entry: "x.mx && x.cls=='del'"},
    {name: "hardware input", file: "input", mixer: true, del: `mxDelete(${T.inp})`, gone: `isDelMx(${T.inp})`, entry: "x.mx && x.cls=='del'"},
    {name: "several strips", file: "strips", mixer: true, del: `commit(()=>[${T.inp2},${T.inp3},${T.bus2}].forEach(mxDelCore))`, gone: `isDelMx(${T.inp2}) && isDelMx(${T.bus2})`, entry: "x.mx && x.cls=='del'"},
    {name: "send", file: "send", mixer: true, del: `mxRemoveSend(${T.sendstrip}, mo(${T.sendstrip}).sends[0])`, gone: `mo(${T.sendstrip}).sends.length < MO[${T.sendstrip}].sends.length`, entry: "x.mx"},
    {name: "controller profile", file: "profile", del: `window.CTRL_API.profileOps.run("delete", ${q(T.profile)})`, gone: `!window.CTRL_API.profileList().some(p=>p.name===${q(T.profile)})`, entry: "x.rev=='hw' && /profile/.test(x.t)"},
  ];
  for (const s of (part === "1" ? S.slice(0, 8) : S.slice(8))){
    try { scenario(s); } catch (e) { ck(s.name + ": runs", false, String(e && e.stack || e)); }
  }

  if (part === "2"){
    /* keeping ONE of several deleted widgets gives back its actions only */
    {
      const g = fresh(), R = g.R, J = e => g.J(e);
      R(`show(0); ${select([T.w1, T.w2])}; IU.S=null`); const u1 = R(`tu(${q(T.w1)}).uid`), u0 = R("users()");
      R("deleteSel()"); g.run(); R("IU.S.ch.mode='remove'; IU.redraw()"); R("document.getElementById('iugo').onclick()"); g.run(); R("teApplyAll({quiet:true})");
      R(`teRemoveEntry(changes().find(x=>x.cls=='del' && String(x.uid)===${q(String(u1))}), [])`);
      const refs = J(`[${q(T.w1)}, ${q(T.w2)}].map(id=>{ let n=0; iuItems(it=>draftOf(it.uid).forEach(b=>b.a.forEach(a=>{ if (teTargetIds(a.subj).includes(id+'')) n++; }))); hwScanRows().forEach(r=>{ const e=iuHwEntry(r.key); if (!(e&&e.del) && teTargetIds(e?e.subj:r.old).includes(id+'')) n++; }); return n; })`);
      ck("keep one of two deleted widgets: its actions and mappings are back, the other's stay removed", refs[0] > 0 && refs[1] === 0, refs);
    }

    /* ---- nothing in use = deleted at once; shared effect ---- */
    let g = fresh(), R = g.R, J = e => g.J(e);
    R("IU.S=null");
    const free = J(`(()=>{ const used = new Set(); iuItems(it=>draftOf(it.uid).forEach(b=>b.a.forEach(a=>teTargetIds(a.subj).forEach(i=>used.add(i))))); hwScanRows().forEach(r=>teTargetIds(r.old).forEach(i=>used.add(i)));
      const w = []; iuItems(it=>{ if (!it.isNew && it.kind!="track" && !used.has(String(it.id))) w.push(String(it.id)); }); return w.slice(0,1); })()`);
    R(`show(tu(${q(free[0])}).page); sel.clear(); sel.add(tu(${q(free[0])}).uid); deleteSel()`); g.run();
    ck("free widget: deleted at once, no dialog", !g.open() && J(goneItem(free[0])));
    R(`mxDropEffect(${T.fx1strip}, (mo(${T.fx1strip}).pre||[]).includes(${T.fx1})?'pre':'post', ${T.fx1}, ${T.otherstrip}, 'pre', true)`); g.run();
    ck("shared effect set up", J(`fxOwners(${T.fx1}).length`) === 2);
    R(`IU.S=null; mxRemoveEffect(${T.fx1strip}, (mo(${T.fx1strip}).pre||[]).includes(${T.fx1})?'pre':'post', ${T.fx1})`); g.run();
    ck("shared effect: removed from one strip, still on another: no dialog", !g.open() && J(`fxOwners(${T.fx1}).length`) === 1);
    R(`IU.S=null; mxRemoveEffect(${T.otherstrip}, 'pre', ${T.fx1})`); g.run();
    ck("shared effect: its last place: asks", g.open() && J(`fxOwners(${T.fx1}).length`) === 1);
    R("closeModal(); IU.S=null");
    R(`var nb = null; commit(()=>{ nb = mxNew({t:"AudioBus", name:"tmp", pre:[], post:[], sends:[], gain:1}); })`);
    R(`IU.S=null; mxDelete(nb)`); g.run();
    ck("a new unused bus: deleted at once", !g.open());
    ck("page errors", g.errs.length === 0, g.errs);
  }
} catch (e) { ck("harness runs", false, String(e && e.stack || e)); }
console.log(n + " page checks, " + fails + " failed");
process.exit(fails ? 1 : 0);
