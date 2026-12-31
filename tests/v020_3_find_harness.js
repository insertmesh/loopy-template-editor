"use strict";
/* Find & replace: Action "Option" / "Value" + new value, Controller bindings "New target", the shared Send MIDI target list.
   Called by test_v020_3_find.py (node, the REAL generated page in a stubbed DOM, demo project).
   usage: node v020_3_find_harness.js <rendered page.html> <tests dir> <mode: page|w|rb> <out dir> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, mode0, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : JSON.stringify(extra).slice(0, 500)))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const state = () => R("JSON.stringify([E.drafts, E.actions, E.hwd, E.hw, E.ctrlGlobals || null])");
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const text = h => String(h).replace(/<[^>]*>/g, " ");
const newCells = () => [...els.frprev.innerHTML.matchAll(/<td[^>]*data-frnew[^>]*>([\s\S]*?)<\/td>/g)].map(x=>text(x[1]).trim()).filter(Boolean);   // the filled cells of the New column
const openAction = () => R("frOpen(null); FR.type='action'; FR.find=FR_ANY; FR.fnm='is'; FR.fnt=''; FR.aopt=''; FR.aval=''; FR.oval=null; FR.rmode2='option'; FR.repOpen=true; frRender(); frFind()");
const why = () => J("(()=>{const p=frOptPlan(), w={}; Object.values(p.by).forEach(x=>{const k=x.why||'ok'; w[k]=(w[k]||0)+1}); return {n:p.n, w:w}})()");
const direct = expr => J(`(()=>{const m={}; frEach((u,it,bi,ai,b,a)=>{const v=${expr}; if(v!==undefined) m[v]=(m[v]||0)+1}, false); return m})()`);
const openBnd = () => { R("mode='setup'; frOpen(null); FR.type='bindings'; frBndReset(true); frRender(); frDraw()");
  const nano = J("frBndDevices()").find(d => /nano/i.test(d[1]))[0]; R(`FR.find=${q(nano)}; FR.repOpen=true; frRender(); frFind()`); };
const onlyFaders = () => R("FR.rows.forEach((r,i)=>{ if(r.act!='Group Parameter') FR.tick.delete(i); }); frDraw()");

try {
  ck("the page starts without errors", pg.errs.length === 0, pg.errs);
  if (mode0 === "page"){
    /* ---- 1. Action: Option / Value ---- */
    openAction();
    const labels = J("frOptLabels()");
    ck("options of the hits are offered", ["Parameter", "Timing"].every(l => labels.includes(l)), labels);
    const PAR = "(()=>{const r=resolveR(a), o=r && teOptPs(r).find(x=>/^Parameter/.test(x.file_key||'')); return o ? (a.p||{}).Parameter || o.values[0] : undefined})()";   // nothing stored = the first value
    for (const [label, expr] of [["Parameter", PAR], ["Timing", "teTimWord(a.t)"], ["Message type", "a.act=='Send MIDI' && !(a.p||{})['Message Is Custom'] && (a.p||{}).Message ? MIDI_T[midiDecode(a.p.Message).t] : undefined"]]){
      const want = direct(expr), got = {};
      J(`(FR.aopt=${q(label)}, frValues(${q(label)}))`).forEach(x => { got[x.id] = x.n; });
      const same = Object.keys(want).length && Object.keys(want).every(k => got[k] === want[k]) && Object.keys(got).length === Object.keys(want).length;
      ck("hit counts of " + label + " match a direct count", same, {want, got});
    }
    R("FR.aopt='Parameter'; FR.aval='v:Send 2'; frRender(); frFind()");
    const n2 = direct("(a.p||{}).Parameter")["Send 2"];
    ck("the Value filter lists only those hits", J("frShown().length") === n2, [J("frShown().length"), n2]);
    ck("a send is shown with its name", /Send 2 · \S/.test(J("frValues('Parameter')").find(x => x.id === "Send 2").text));
    const before = state();
    R("FR.oval='Send 1'; frDraw()");
    let w = why();
    ck("every hit can take a send all targets have", w.n === n2 && w.w.ok === n2, w);
    ck("rows show old and new", />Now</.test(els.frprev.innerHTML) && />New</.test(els.frprev.innerHTML) && /send to /i.test(text(els.frprev.innerHTML)) && newCells().length === n2, newCells().slice(0, 3));
    ck("no object numbers in the dialog", !NUM.test(text(els.frprev.innerHTML)));
    R("[...FR.tick].slice(0,3).forEach(i=>FR.tick.delete(i)); frDraw()");
    ck("unticked rows are left out", why().n === n2 - 3 && newCells().length === n2 - 3, [why().n, newCells().length]);
    R("frOptApply()");
    let m = direct("(a.p||{}).Parameter");
    ck("Replace changes the ticked rows only", m["Send 2"] === 3, m);
    R("undo()");
    ck("one undo brings it back", state() === before);
    openAction(); R("FR.aopt='Parameter'; FR.aval='v:Send 2'; frRender(); frFind(); FR.oval='Send 11'; frDraw()");
    w = why();
    ck("a send that a target does not have greys the row with the reason", Object.keys(w.w).some(k => /^no send 11 on /.test(k)) && /data-frno/.test(els.frprev.innerHTML), w);
    openAction(); R("FR.aopt='Parameter'; frRender(); frDraw(); FR.oval='Send 1'; frDraw()");
    ck("with an option picked only the actions that have it are listed", J("frShown().length") > 0 && J("frShown().every(x=>!!frFieldsOf(x.r)['Parameter'])") && !why().w["no such option"], why());
    /* every option with every value found: the plan and the control never fail */
    openAction();
    const bad = J("(()=>{const bad=[]; for (const L of frOptLabels()){ FR.aopt=L; FR.oval=null; try { frOptControl(L); for (const v of frValues(L).slice(0,3)){ FR.oval=v.id; const p=frOptPlan(); Object.values(p.by).forEach(x=>{ if (x.a && !x.neu && x.neu!=='') bad.push(L) }); } } catch(e){ bad.push(L+': '+e.message) } } FR.aopt=''; FR.oval=null; return bad})()");
    ck("every option of every found action kind works", bad.length === 0, bad.slice(0, 5));
    ck("each option has a control", J("frOptLabels().filter(l=>!/\\((code|number|raw)\\)$/.test(l)).every(L=>{FR.aopt=L; return /<(select|input|textarea|div)/.test(frOptControl(L))})"));

    /* ---- 2. Controller bindings: New target ---- */
    openBnd(); onlyFaders();
    const subj0 = J("frShown().filter(x=>FR.tick.has(x.i)).map(x=>x.r.subj)");
    ck("the fader bindings are listed one per action", subj0.length >= 8, subj0.length);
    R("FR.rtg='Group #2'; frDraw()");
    const plan = J("(()=>{const p=frBndPlan(); return {n:p.n, ok:p.ok, why:p.why}})()");
    ck("they can point at another Color", plan.ok && plan.n === subj0.filter(s => s !== "Group #2").length, plan);
    ck("old and new target are shown", />Now</.test(els.frprev.innerHTML) && />New</.test(els.frprev.innerHTML) && newCells().some(t => /Color /.test(t)) && /stays as it is/.test(els.frprev.innerHTML) && !/colour "/.test(els.frprev.innerHTML), newCells().slice(0, 4));
    ck("the parameter is matched once", /data-frl="p\|volume"/.test(els.frrtgbox.innerHTML), els.frrtgbox.innerHTML.slice(-300));
    const b0 = state();
    R("frBndApply()");
    ck("Replace stages one edit per changed action", J("Object.keys(E.hwd).length") === plan.n);
    R("undo()");
    ck("one undo brings the bindings back", state() === b0);
    openBnd(); R("FR.rows.forEach((r,i)=>{ if(r.act!='Track Play/Stop') FR.tick.delete(i); }); frDraw()");
    ck("clip actions are not offered a Color", J("frBndTickedOpen().length") === 0 || !J("frBndTgFit(frBndTickedOpen())('Group #2')"));

    /* ---- 3. Send MIDI target: one list ---- */
    R("frOpen(null)");
    const opts = h => [...h.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)].map(x => [x[1], /disabled/.test(x[2]), x[3]]).filter(x => x[0] !== "");
    const a = opts(R("frMidSelectHTML(frMidDests().find(e=>e.subj).subj)")), b = opts(R("frMidDestHTML()"));
    ck("the Actions tab and type MIDI list the same entries", a.length > 3 && JSON.stringify(a) === JSON.stringify(b), [a.length, b.length]);
    R("globalThis.__a=null; frEach((u,it,bi,ai,b,a)=>{ if(!__a && a.act=='Send MIDI') __a=a; }, false)");
    ck("a Send MIDI action is always shown with the MIDI target picker", J("kindOf({subj:'Group #2'}, resolveR(__a))") === "midi_send_target" && J("kindOf(__a, resolveR(__a))") === "midi_send_target");
    ck("a stored target that is not in the list stays", /<option value="Endpoint:zz::Gone" selected>/.test(R("frMidSelectHTML('Endpoint:zz::Gone')")));
    const fit = J("(()=>{const f=fxFitFn([{a:__a,total:1}]); const d=frMidDests().filter(e=>e.subj&&!e.why).map(e=>e.subj); return {all:d.every(f), clip:f('#'+RT.clips[0].id), midi:f('@midi')}})()");
    ck("target pickers take exactly the MIDI list for Send MIDI", fit.all && !fit.clip && fit.midi, fit);
    ck("the several-widgets panel uses the same list", J("spTargetChoices({hits:[{a:__a}]}).midi") === true);
  }
  if (mode0 === "w"){
    openBnd(); onlyFaders();
    const ex = J("frShown().filter(x=>FR.tick.has(x.i) && x.r.subj!='Group #2').map(x=>[x.r.prof,x.r.dev,x.r.i,x.r.j])");
    R("FR.rtg='Group #2'; frDraw(); frBndApply(); applyAllDrafts()");
    fs.writeFileSync(path.join(outDir, "payload.json"), JSON.stringify(J("buildPushPayload()")));
    fs.writeFileSync(path.join(outDir, "expect.json"), JSON.stringify(ex));
    ck("staged for saving", ex.length > 0);
  }
  if (mode0 === "rb"){
    openBnd();
    const s = J("FR.rows.filter(r=>r.act=='Group Parameter').map(r=>r.subj)");
    ck("the saved file shows the new targets", s.length >= 8 && s.every(x => x === "Group #2"), s);
  }
  /* the Changes list names controls and targets: no object numbers, no raw codes */
  {
    const n = J("HW.push({prof:'Test', dev:'d', device:'Test pad', i:0, trig:'b006', acts:[{j:0, id:'Group Parameter', subj:'', params:{}}]})") - 1;
    R(`(()=>{ const g = mxColours(), b = HW[${n}], k = hwBaseKey(b) + "\\u0000" + 0; b.acts[0].subj = "Group #" + g[0]; HWB[hwBaseKey(b)] = b;
      E.hw = E.hw || {}; E.hw[k] = {key:k, prof:b.prof, dev:b.dev, i:0, j:0, subj:"Group #" + g[1 % g.length], trig:b.trig, device:b.device, act:"Group Parameter", old:"Group #" + g[0]}; window.__k = k; })()`);
    const all = J("hwChanges().filter(c=>c.uid === '__hw' + window.__k)");
    ck("a changed controller binding is listed in words", J("mxColours().length") < 2 || (all.length === 1 && /CC 6 · channel 1/.test(all[0].t) && !/#\d|b006/.test(all[0].t + all[0].s)), all);
    R("delete E.hw[window.__k]; HW.pop()");
  }
} catch (e) { ck("harness ran", false, String(e && e.stack || e)); }
process.exit(fails ? 1 : 0);
