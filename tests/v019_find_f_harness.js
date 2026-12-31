"use strict";
/* v0.19 Find & replace, build F: the types "Controller bindings" (TE-85) and "MIDI" (TE-103) (called by test_v019_find_f.py; node, the REAL generated page in a stubbed DOM).
   usage: node v019_find_f_harness.js <rendered page.html> <tests dir> <mode> [out dir]
   demo (TE_Demo: APC + nano bindings, Send MIDI actions): listing, filters, Shift range, replace, undo, cancel, MIDI type, no object numbers.
   base (Editor_Base: no bindings, no Send MIDI): the empty states.
   w1: stage a binding replace, apply the drafts, write the push payload (+ expect) to <out>; rb1: the saved file opened again. */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, mode0, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 400)))); if (!cond) fails++; };
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const visible = h => { const t = []; String(h).replace(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g, (m, a) => { t.push(a); return m; }); t.push(String(h).replace(/<[^>]*>/g, " ")); return t.join(" \n "); };
const q = s => JSON.stringify(s);
const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML;
const setup = (type, find, extra) => { R("frOpen(null)"); R(`FR.rows=[]; FR.type=${q(type)}; FR.find=${q(find || "")}; FR.fpage=-1; FR.fcol=""; FR.fwk=""; FR.fnm="is"; FR.fnt=""; FR.fkind="all"; FR.scope="project"; FR.repl=""; FR.repOpen=false; frBndReset(true); ${extra || ""}; frRender(); ${find ? "frFind()" : "frDraw()"}`); };
const snapAll = () => R("JSON.stringify([E.drafts, E.edits, E.hwd, E.hw, E.mx, E.actions])");
const rows = () => J("frShown().map(x=>x.r).map(r=>({n:r.ctl&&r.ctl.name, k:r.p&&r.p.kind, ch:r.p&&r.p.ch, num:r.p&&r.p.num, tg:(r.tgs||[]).map(t=>t.name), trig:r.trig}))");
const tickAll = () => R("frShown().forEach(x=>FR.tick.add(x.i)); frDraw()");
const emit = (name, expect) => {
  R("applyAllDrafts()");
  fs.writeFileSync(path.join(outDir, "payload_" + name + ".json"), JSON.stringify(J("buildPushPayload()")));
  fs.writeFileSync(path.join(outDir, "expect_" + name + ".json"), JSON.stringify(expect));
};

try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");
  ck("0.2 the two new types are in the Type list under their names", J("FR_TYPES.map(t=>t[1])").includes("Controller bindings") && J("FR_TYPES.map(t=>t[1])").includes("MIDI"));
  ck("0.3 the old 'include hardware bindings' box is gone from the Replace panel code", !/frhw/.test(R("frRepHTML.toString()")) && !/include hardware bindings/i.test(R("frRepHTML.toString()")));
  ck("0.4 the Tools entry text is generic (no 'one target')", !/Find every action that uses one target/.test(fs.readFileSync(pageFile, "utf8")));

  if (mode0 === "demo") {
    /* ===== 1. Controller bindings ===== */
    const devs = J("frBndDevices()");
    ck("1.1 What lists the controllers that have bindings, by name (APC, nano)", devs.length === 2 && devs.some(d => /APC/.test(d[1])) && devs.some(d => /nano/i.test(d[1])), devs);
    ck("1.2 the controller list has no Any", devs.every(d => d[0] !== "@any" && d[0] !== ""));
    const apc = devs.find(d => /APC/.test(d[1]))[0], nano = devs.find(d => /nano/i.test(d[1]))[0];
    setup("bindings", apc);
    const all = rows();
    ck("2.1 Find lists the controller's bindings (102 for the APC in the demo)", all.length === 102, all.length);
    ck("2.2 every row has a control name, not a number alone", all.every(r => r.n && /[A-Za-z]/.test(r.n)), all.filter(r => !r.n).slice(0, 2));
    ck("2.3 no object numbers anywhere in the dialog", !NUM.test(visible(mbox())) && !NUM.test(visible(prev())), (visible(prev()).match(/.{0,30}#\d{3,}.{0,20}/) || [])[0]);
    ck("2.4 the widget filters are not shown for this type; the Where choice is (TE-160), with 'only selected' off when nothing is selected", !/id="frfp"/.test(mbox()) && /value="sel"[^>]* disabled>/.test(mbox()) && /id="frbctl"/.test(mbox()));
    ck("2.5 the list shows the control, the message, the target and the action", /Pad row/.test(prev()) && /Note 3\d · channel 1/.test(prev()) && /Track Play\/Stop/.test(prev()));
    /* Shift+click range */
    const nCtl = J("frBndCtls().length");
    R("frBndTickCtl(2,true,false)"); R("frBndTickCtl(5,true,true)");
    ck("3.1 a click and a Shift+click tick the whole range (4 controls)", J("FR.bctl.size") === 4 && nCtl >= 6, [J("FR.bctl.size"), nCtl]);
    const keys4 = J("frBndCtls().slice(2,6).map(c=>c.key)");
    ck("3.2 the list now shows only bindings of those controls", rows().length === 4 && J("frShown().every(x=>FR.bctl.has(x.r.ctl.key))") && J("[...new Set(frShown().map(x=>x.r.ctl.key))].every(k=>" + q(keys4) + ".includes(k))"));
    R("frBndTickCtl(4,false,false)");
    ck("3.3 unticking one removes just that control", J("FR.bctl.size") === 3 && !J("frShown().some(x=>x.r.ctl.key==" + q(keys4[2]) + ")"));
    R("FR.bctl=new Set(); frFind()");
    ck("3.4 no control ticked means all controls", rows().length === 102);
    /* target filter */
    const tgs = J("frBndTargets()");
    ck("4.1 the target filter offers Colors by name (grouped)", tgs.length > 0 && tgs.every(t => t[1] && !NUM.test(t[1])) && tgs.some(t => t[2] === "Colors"), tgs.slice(0, 3));
    const t0 = tgs[0];
    R(`FR.btg=${q(t0[0])}; frFind()`);
    ck("4.2 filtering by one target keeps only bindings that drive it", rows().length > 0 && rows().length < 102 && rows().every(r => r.tg.includes(t0[1])), [rows().length, t0]);
    R(`FR.btg=${q(t0[0].toUpperCase())}; frFind()`);
    R(`FR.btg=""; frFind()`);
    /* kind filter */
    R(`FR.bkind="cc"; frFind()`);
    ck("5.1 message kind CC on the APC keeps only its CC bindings (the knobs), no note", rows().length > 0 && rows().length < 102 && rows().every(r => r.k === "cc"), rows().length);
    setup("bindings", nano, 'FR.bkind="cc"');
    const nn = rows();
    ck("5.2 the nano's bindings are CC, and the filter for Note finds none", new Set(J("frShown().map(x=>x.r.key)")).size === 27 && nn.length === 28 && nn.every(r => r.k === "cc"), nn.length);   // one binding has two actions = two rows
    R(`FR.bkind="note"; frFind()`); ck("5.3 Note on the nano finds none and the list says the filters hide them", rows().length === 0 && /filters hide all/.test(prev()), prev().slice(0, 200));

    /* ===== 6. Replace ===== */
    setup("bindings", apc); tickAll();
    const sA = snapAll(), u0 = R("undoS.length");
    R(`FR.repOpen=true; FR.rch="3"; frRepFill(); frDraw()`);
    ck("6.1 with a channel set Replace can run, and the list shows the new message", J("frBndPlan().ok") === true && /data-frnew[^>]*>Note \d+ · channel 3/.test(prev()), J("frBndPlan().n"));
    R("frBndApply()");
    ck("6.2 102 bindings staged as drafts, the actions of those bindings are untouched", Object.keys(J("E.hwd")).length === 102 && J("Object.values(E.hwd).every(e=>e.retrig&&frTrigParse(e.ntrig).ch===3&&frTrigParse(e.ntrig).num===frTrigParse(e.otrig).num)"), Object.keys(J("E.hwd")).length);
    ck("6.3 one Ctrl+Z undoes the whole replace", R("undoS.length") === u0 + 1 && (R("undo()"), snapAll() === sA));
    setup("bindings", apc); tickAll();
    R(`FR.repOpen=true; FR.rch="3"; frRepFill(); frDraw(); closeModal()`);
    ck("6.4 Cancel (closing the dialog) stages nothing", snapAll() === sA && R("undoS.length") === u0);
    /* offset and absolute number */
    setup("bindings", apc); R("FR.tick=new Set([0,1]); FR.repOpen=true; FR.rmode='add'; FR.rnum='90'; frRepFill(); frDraw()");
    const o0 = rows();
    const pl = J("frBndPlan()");
    ck("7.1 'move by' adds to the note number (kept in the list column)", pl.ok && pl.by[0].msg.includes("Note " + (o0[0].num + 90)), pl.by[0]);
    R("FR.rnum='100'; frDraw()");
    ck("7.2 a number past 127 blocks Replace and says so", J("frBndPlan().ok") === false && J("frBndPlan().bad") === 2 && /outside 0 to 127/.test(prev()) && els.frgo.disabled === true);
    R("FR.rmode='set'; FR.rnum='120'; frDraw()");
    ck("7.3 'set to' gives both bindings the same number, which is a clash and blocks Replace", J("frBndPlan().ok") === false && /same message/.test(prev()), J("frBndPlan().clash"));
    R("FR.tick.delete(1); frDraw()");
    ck("7.4 one binding on the number 5 is fine", J("frBndPlan().ok") === true);
    R("FR.rnum='5'; FR.rkind='cc'; frDraw()");
    ck("7.5 a message kind change builds a CC trigger", /data-frnew[^>]*>CC 5 · channel 1/.test(prev()) && J("frBndPlan().by[0].trig").startsWith("b0"), J("frBndPlan().by[0]"));
    R("frBndApply()");
    const sT = J("E.hwd[Object.keys(E.hwd)[0]]");
    ck("7.6 the staged entry names the change in plain words", /→ CC 5 · channel 1/.test(sT.label) && !NUM.test(sT.label), sT.label);
    R("applyAllDrafts()");
    const hc = J("hwChanges().map(c=>c.t+' | '+c.s)");
    ck("7.7 the Changes list names the replace by controller, profile, control and old/new message", hc.length === 1 && /APC/.test(hc[0]) && /Note \d+ · channel 1 → CC 5 · channel 1/.test(hc[0]), hc);
    ck("7.8 the push payload carries one retrig entry that keeps the actions", J("hwPayload().filter(e=>e.retrig).length") === 1);
    R("undo()");
    ck("7.9 one Ctrl+Z takes back the whole applied replace", Object.keys(J("E.hw||{}")).length === 0);
    /* a re-triggered binding is shown at its new place in the next search */
    setup("bindings", apc); R("FR.tick=new Set([0]); FR.repOpen=true; FR.rch='4'; frRepFill(); frDraw(); frBndApply()");
    setup("bindings", apc);
    ck("7.10 the next search lists the staged binding with its new channel", rows().some(r => r.ch === 4) && rows().length === 102);
    R("undo()");
    /* Plugin type: no hardware list any more */
    const PE = J("frPlugGroups().all").find(g => /ParametricEq/.test(g.name));
    setup("plugin", PE.key);
    ck("8.1 the Plugin type lists widgets only (no hardware rows)", J("FR.rows.every(r=>!r.hw)"));
    setup("targets", "@any");
    ck("8.2 Targets with Any lists widgets only and has no bindings box", J("FR.rows.every(r=>!r.hw)") && !/frhw/.test(mbox()));

    /* ===== 9. MIDI ===== */
    setup("midi", "@any");
    const mw = J("frMidWhat()");
    ck("9.1 What offers each destination and each source by name", mw.some(m => m[2] === "Ports" && /MIDI Keyboard/.test(m[1])) && mw.some(m => m[2] === "Controllers" && /APC/.test(m[1])), mw);
    const nSend = J("FR.rows.filter(r=>r.dir=='send').length"), nRecv = J("FR.rows.filter(r=>r.dir=='recv').length");
    ck("9.2 Any lists the sending actions (246) and the receiving bindings (129)", nSend === 246 && nRecv === 129, [nSend, nRecv]);
    ck("9.3 no object numbers in the list", !NUM.test(visible(prev())) && !NUM.test(visible(mbox())));
    const dest = mw.find(m => /MIDI Keyboard/.test(m[1]));
    setup("midi", dest[0]);
    ck("9.4 picking the destination lists only the actions that send to it", J("FR.rows.length") === 246 && J("FR.rows.every(r=>r.dir=='send')"), J("FR.rows.length"));
    setup("midi", mw.find(m => m[0].indexOf("s:") === 0 && /nano/i.test(m[1]))[0]);
    ck("9.5 picking a source lists the bindings of that controller", J("FR.rows.length") === 27 && J("FR.rows.every(r=>r.dir=='recv')"));
    setup("midi", "@any", 'FR.mkind="cc"');
    ck("9.6 filter message kind CC: only CC messages", J("frShown().every(x=>(x.r.dir=='send'?x.r.msg.kind:x.r.p.kind)=='cc')") && J("frShown().length") > 0);
    const ccCh = J("frShown().find(x=>x.r.dir=='send').r.msg.ch"), ccNum = J("frShown().find(x=>x.r.dir=='send').r.msg.num");
    setup("midi", dest[0], `FR.mch=${ccCh}; FR.mkind="cc"; FR.mnum=${ccNum}`);
    ck("9.7 channel + kind + number narrow the list to that exact message", J("frShown().length") > 0 && J(`frShown().every(x=>x.r.msg.ch==${ccCh}&&x.r.msg.num==${ccNum}&&x.r.msg.kind=='cc')`));
    /* replace: channel and number on send rows */
    const sM = snapAll(), uM = R("undoS.length");
    setup("midi", dest[0], 'FR.mkind="cc"'); tickAll();
    const before = J("FR.rows.map(r=>r.msg.ch)");
    R("FR.repOpen=true; FR.rch='16'; frRepFill(); frDraw()");
    ck("10.1 the list shows the new channel for the ticked actions", J("frBndPlan().ok") === true && /data-frnew[^>]*>CC \d+ · channel 16/.test(prev()));
    R("frBndApply()");
    ck("10.2 the actions are drafts with the new message (channel 16) and the same destination", J("frShown().every(x=>{ const r=x.r, a=draftOf(r.uid)[r.bi].a[r.ai]; return midiDecode(a.p.Message).ch===16 && a.subj==r.dest; })"));
    ck("10.3 one Ctrl+Z undoes it", R("undoS.length") === uM + 1 && (R("undo()"), snapAll() === sM));
    setup("midi", dest[0], 'FR.mkind="cc"'); tickAll();
    R("FR.repOpen=true; FR.rch='16'; frRepFill(); frDraw(); closeModal()");
    ck("10.4 Cancel changes nothing", snapAll() === sM);
    /* number offset on notes */
    setup("midi", dest[0], 'FR.mkind="note"');
    if (J("frShown().length") > 0) { tickAll(); R("FR.repOpen=true; FR.rmode='add'; FR.rnum='1'; frRepFill(); frDraw(); frBndApply()");
      ck("10.5 note numbers moved by 1 on the ticked actions", J("frShown().every(x=>midiDecode(draftOf(x.r.uid)[x.r.bi].a[x.r.ai].p.Message).d1===x.r.msg.num+1)")); R("undo()"); }
    else ck("10.5 (no Note messages in the demo)", true);
    /* destination change, needs a second endpoint */
    const eps = J("(RT.midiOut||[]).map(m=>m.subj)");
    ck("10.6 the Replace panel offers the destinations by name", (R("FR.type='midi'; frBndRepHTML('')") + "").includes("Destination") && !NUM.test(visible(R("frBndRepHTML('')"))));
    ck("10.7 a MIDI list row shows who sends (page) and 'to <destination>'", (setup("midi", dest[0]), /to MIDI Keyboard/.test(prev())));
    /* hardware send rows exist? */
    ck("10.8 receive rows ignore a destination change", (setup("midi", "@any"), R("FR.rows.forEach((r,i)=>{ if(r.dir=='recv') FR.tick.add(i); }); FR.repOpen=true; FR.rdest="+q(eps[0] || "")+"; frRepFill(); frDraw(); 1"), J("frBndPlan().n") === 0));
    R("closeModal()");
    ck("11.1 the Tools entry text is generic", /Find and replace targets, plugins/.test(fs.readFileSync(pageFile, "utf8")));
  }

  if (mode0 === "base") {
    setup("bindings", "");
    ck("B.1 no bindings in this project: the Controller bindings type opens with an empty controller list and no error", J("frBndDevices()").length === 0 && pg.errs.length === 0);
    setup("midi", "@any");
    ck("B.2 MIDI with Any in a project with no Send MIDI actions and no bindings lists nothing and says so in words", J("FR.rows.length") === 0 && /No action in this project sends or receives MIDI/.test(prev()), prev().slice(0, 200));
    ck("B.3 What lists the project's destinations and sources, each with 0 hits", J("frMidWhat()").length > 0 && J("frMidWhat()").every(m => / \(0\)$/.test(m[1])));
    R("closeModal()");
    setup("plugin", J("frPlugGroups().all")[0] ? J("frPlugGroups().all")[0].key : "@any");
    ck("B.4 the Plugin type still works here", pg.errs.length === 0);
    ck("B.5 no object numbers in the dialog", !NUM.test(visible(mbox())));
  }

  /* ===== writer scenario: stage binding changes, apply the drafts, write the payload ===== */
  if (mode0 === "w1") {
    const devs = J("frBndDevices()"), apc = devs.find(d => /APC/.test(d[1]))[0];
    setup("bindings", apc); R("FR.tick=new Set([0,1,2]); FR.repOpen=true; FR.rch='5'; FR.rkind=''; frRepFill(); frDraw(); frBndApply()");
    const ex = J("Object.values(E.hwd).map(e=>({prof:e.prof, dev:e.dev, i:e.i, ntrig:e.ntrig, otrig:e.otrig}))");
    ck("W.1 three bindings staged", ex.length === 3 && ex.every(e => e.ntrig[1] === "4"), ex);
    emit("w1", {ex, n: J("HW.length"), acts: J("HW.reduce((n,b)=>n+b.acts.length,0)")});
    ck("W.2 the payload has three retrig entries", J("buildPushPayload().hw.filter(e=>e.retrig).length") === 3);
  }
  if (mode0 === "rb1") {
    const X = JSON.parse(fs.readFileSync(path.join(outDir, "expect_w1.json"), "utf8"));
    ck("R.1 the saved file has the new triggers (channel 5)", X.ex.every(e => J(`HW.some(b=>b.prof==${q(e.prof)}&&b.dev==${q(e.dev)}&&b.i==${e.i}&&b.trig==${q(e.ntrig)})`)), X.ex);
    ck("R.2 the old triggers are gone and the number of bindings and actions is unchanged", X.ex.every(e => !J(`HW.some(b=>b.prof==${q(e.prof)}&&b.dev==${q(e.dev)}&&b.trig==${q(e.otrig)})`)) && J("HW.length") === X.n && J("HW.reduce((n,b)=>n+b.acts.length,0)") === X.acts);
    ck("R.3 nothing is left staged", Object.keys(J("E.hw||{}")).length === 0 && Object.keys(J("E.hwd||{}")).length === 0);
    const apc = J("frBndDevices()").find(d => /APC/.test(d[1]))[0];
    setup("bindings", apc);
    ck("R.4 the list shows the bindings on channel 5", rows().filter(r => r.ch === 5).length === 3);
  }
  ck("9.9 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
