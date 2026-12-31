"use strict";
/* v0.19 Find & replace, build E: page checks for the plugin replace (called by test_v019_find_e.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node v019_find_e_harness.js <rendered page.html> <tests dir> <mode> [out dir]
   demo (TE_Demo: LowPass x2 with parameter actions, ParametricEq x12 with plain actions, Reverb): the Replace: line, the parameter table, merge, action mode, undo.
   base (Editor_Base: instruments, MIDI plugin, effects without known parameters): instrument swap, no known parameters, MIDI.
   w1 / w2 / w3: stage a real replace, apply the drafts and write the push payload to <out>/payload_<mode>.json (+ expect_<mode>.json); rb1 / rb2 / rb3: the saved file opened again. */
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
const mbox = () => els.mbox.innerHTML, prev = () => String(els.frprev.innerHTML), rep = () => String(els.frrp.innerHTML);
/* a search with Replace open; `extra` fills in the Replace fields as the panel's own controls would, then the popup is drawn again */
const setup0 = (type, find, extra) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${q(type)}, find:${q(find || "@any")}, f:{}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:true}); frNewValue(); frRender(); frFind()`); R(`${extra || ""}; frDraw()`); };
const setup = (type, find, extra) => {                      // extra: page code, or the filters / What levels as an object. v0.20.008: Type Plugin picks by name
  if (extra && typeof extra === "object") return setup0(type, find, `FR.f=${q(extra)}; frFind()`);
  if (type !== "plugin" || !find || find === "@any") return setup0(type, find, extra);
  const g = J(`(x=>x && {name:x.name, grp:x.grp})(frPlugGroups().by[${q(find)}])`);   // one name can be in two groups: only the group's rows stay ticked
  setup0("plugin", "@any", `FR.f={pname:{m:"is", t:${q(g.name)}}}; frFind(); FR.tick=new Set(frShown().filter(x=>x.r.grp==${q(g.grp)}).map(x=>x.i))`);
  if (extra) R(`${extra}; frDraw()`);
};
/* Type Target, narrowed to one effect by its name; repl = another effect of the project */
const target = (name, repl, extra) => { setup("target", "effect", {tname: {m: "is", t: name}}, {repOpen: true}); R(`${repl ? "FR.repl=" + q("fx:" + repl) + "; FR.addOk=true; " : ""}${extra || ""} frDraw()`); };
const lineKey = name => J("frFxLines()").find(l => l.name.toLowerCase() === name.toLowerCase()).k;
const pickParam = (name, v) => R(`FR.pmap[${q(lineKey(name))}]=${q(v)}; frDraw()`);
const on = () => /id="frgo"/.test(rep()) && els.frgo.disabled === false;
const redraw = () => R("frDraw()");
const snapAll = () => R("JSON.stringify([E.drafts, E.edits, E.hwd, E.mx])");
const grp = name => J("frPlugGroups().all").find(g => g.name === name);
const tokens = uid => J(`draftOf(${q(uid)}).flatMap(b=>b.a.map(a=>String(a.subj==null?"":a.subj)))`);
const allSubj = () => J(`(()=>{ const o=[]; frEach((u,it,bi,ai,b,a)=>o.push(String(a.subj==null?"":a.subj)), true); return o; })()`);
const count = pred => allSubj().filter(pred).length;
const lettersOf = name => J(`allFx().filter(f=>MO[f].name==${q(name)}).sort((a,b)=>+a-+b).map(f=>fxLetter(f).trim())`);

try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");

  if (mode0 === "demo") {
    const LP = grp("LowPass"), PE = grp("ParametricEq"), RV = grp("Reverb");
    /* ===== 1. Plugin: the plugin itself; the parameter and action replaces are under Target ===== */
    setup("plugin", LP.key);
    ck("1.1 Plugin offers one replace, the plugin itself: a pick list and Replace ticked, no mode to choose", /id="frpr"/.test(rep()) && /id="frgo"/.test(rep()) && !/name="frrm"/.test(rep()), rep().slice(0, 300));
    ck("1.5 no object numbers in the list or the dialog", !NUM.test(visible(prev() + rep())) && !NUM.test(visible(mbox())), visible(prev() + rep()).match(/.{0,30}#\d{3,}.{0,20}/));
    ck("1.7 there is no \"leave as is\" anywhere in it", !/leave as is/i.test(rep() + prev()));
    setup("plugin", "@any");
    ck("1.8 with every plugin ticked (all effects) one replacement is offered for all of them, no shared instance", /id="frpr"/.test(rep()) && !/value="@merge"/.test(rep()), rep().slice(0, 300));
    /* ===== 2. LowPass becomes another effect: the parameter table ===== */
    target("LowPass", RV.key);
    const lines = J("frFxLines()");
    ck("2.1 one table line per parameter used (capitals ignored): Cut-Off and the numbered one", lines.length === 2 && lines.some(l => l.name === "Filter 1.Cut-Off") && lines.some(l => l.name === "1"), lines);
    ck("2.4 with nothing picked Replace can't run", on() === false);
    ck("2.5 a line offers the new effect's known parameters and 'delete these actions'", /delete these actions/.test(rep()) && /<option value="Dry\/Wet Mix"/.test(rep()), rep().slice(0, 600));
    ck("2.6 no \"leave as is\" option", !/leave as is/i.test(rep()));
    const b2 = snapAll(), u2 = R("undoS.length");
    const nCut = count(s => /^#(5120|10082):Filter 1\.Cut-Off$/.test(s)), nOne = count(s => s === "#5120:1");
    pickParam("1", "@del"); pickParam("Filter 1.Cut-Off", "Dry/Wet Mix");
    ck("2.7 with every line decided Replace is enabled", on(), rep().slice(0, 600));
    R("frApply()");
    ck("2.8 the actions now name the other effect and its parameter", nCut > 0 && count(s => /Cut-Off/.test(s)) === 0 && count(s => /:Dry\/Wet Mix$/.test(s)) >= nCut && !NUM.test(visible(prev())), [nCut, count(s => /Dry/.test(s))]);
    ck("2.9 the actions of the line 'delete these actions' are gone", nOne > 0 && count(s => s === "#5120:1") === 0, nOne);
    ck("2.10 one Ctrl+Z undoes the whole replace", R("undoS.length") === u2 + 1 && (R("undo()"), snapAll() === b2));
    R("closeModal()");
    ck("2.2 the name match ignores capitals", R('frMatchParam("filter 1.cut-off", ["Filter 1.Cut-Off"])') === "Filter 1.Cut-Off" && R(`frKnown(["5120"]).some(n=>n=="Gain")`));
    /* a mixed-case token is one line */
    const w0 = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`);
    R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(w0)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: "Group Parameter", subj:"#5120:FILTER 1.CUT-OFF", p:{}, t:""}); E.drafts[${q(w0)}] = L; })`);
    target("LowPass", RV.key);
    const l2 = J("frFxLines()");
    ck("2.15 'Filter 1.Cut-Off' and 'FILTER 1.CUT-OFF' are one line (capitals ignored)", l2.length === 2 && l2.find(l => l.name.toLowerCase() === "filter 1.cut-off").n === nCut + 1, l2);
    R("undo()");
    /* one parameter becomes another */
    setup("target", "effect", {tname: {m: "is", t: "LowPass"}, par: {m: "is", t: "Filter 1.Cut-Off"}}, {repOpen: true});
    ck("2.16 with a parameter picked as What, Replace with offers other parameters", R("frLevel()") === "param" && /<option value="Gain"|<option value="Filter 1\.Q"/.test(rep()), rep().slice(0, 400));
    const b3 = snapAll(); R(`FR.repl="Filter 1.Q"; frDraw(); frApply()`);
    ck("2.17 the parameter is replaced, one Ctrl+Z undoes it", count(s => /Cut-Off/.test(s)) === 0 && count(s => /Filter 1\.Q$/.test(s)) >= nCut && (R("undo()"), snapAll() === b3), count(s => /Cut-Off/.test(s)));

    /* ===== 4. "the plugin itself": swap and merge ===== */
    setup("plugin", LP.key);
    const opts = J("frSwapOptions()").map(o => o[0]);
    ck("4.1 'the plugin itself' offers the other effects and, for a plugin with several instances, one shared instance", opts.indexOf(RV.key) >= 0 && opts.indexOf(PE.key) >= 0 && /value="@merge"/.test(rep()) && /one shared instance of LowPass/.test(rep()), [opts, rep().slice(0, 200)]);
    setup("plugin", RV.key, 'FR.pmode="self"; frDraw()');
    ck("4.2 a plugin with a single instance has no 'one shared instance'", !/value="@merge"/.test(rep()));
    /* swap LowPass -> Reverb: the table asks for the old parameters */
    setup("plugin", LP.key, `FR.pmode="self"; FR.repl=${q(RV.key)}; FR.pmap={}; frDraw()`);
    ck("4.3 swapping the plugin itself shows the same parameter table; undecided lines keep Replace off", R("frUsedParams().length") === 2 && R("frPlOk()") === false && /Filter 1\.Cut-Off/.test(rep()));
    R(`FR.pmap={"1":"@del","filter 1.cut-off":"Dry/Wet Mix"}; frDraw()`);
    const b5 = snapAll(), u5 = R("undoS.length");
    R("frApply()");
    ck("4.4 every LowPass instance is staged to take the new plugin (blobFrom), their ids stay", LP.ids.every(id => J(`mo(${q(id)}).blobFrom`) !== undefined && J(`mo(${q(id)}).blobFrom`) !== null), J("E.mx"));
    ck("4.5 the actions keep their plugin and get the new parameter name; the other line's actions are deleted", count(s => /^#(5120|10082):Dry\/Wet Mix$/.test(s)) === nCut && count(s => s === "#5120:1") === 0, count(s => /Dry/.test(s)));
    ck("4.6 one Ctrl+Z undoes the whole swap", R("undoS.length") === u5 + 1 && (R("undo()"), snapAll() === b5));
    R("closeModal()");
    /* merge */
    setup("plugin", PE.key, `FR.pmode="self"; FR.repl="@merge"; frDraw()`);
    ck("4.7 merge: an owner is asked for; Replace is off until one is picked", /Instance that stays/.test(rep()) && R("frPlOk()") === false);
    const keep = PE.ids[0], g1 = PE.ids[1], g2 = PE.ids[2];
    R(`FR.mowner=${q(keep)}; FR.mskip=new Set(${q(PE.ids.filter(i => ![keep, g1, g2].includes(i)))}); frDraw()`);
    ck("4.8 the merge list names the instances with their letters, no numbers", /ParametricEq A/.test(rep()) && /ParametricEq B/.test(rep()) && !NUM.test(visible(rep())), visible(rep()).slice(0, 300));
    const before = lettersOf("ParametricEq"), nPE = before.length, ownersBefore = J(`fxOwners(${q(keep)}).length`);
    const refs = count(s => new RegExp("^#(" + g1 + "|" + g2 + ")(:|$)").test(s)), b6 = snapAll(), u6 = R("undoS.length");
    R("frApply()");
    const after = lettersOf("ParametricEq");
    ck("4.9 the merged instances are gone from every strip and deleted; the owner sits in their strips", J(`allFx().includes(${q(g1)})`) === false && J(`allFx().includes(${q(g2)})`) === false && J(`fxOwners(${q(keep)}).length`) > ownersBefore && J(`E.mx.del[${q(g1)}]`) === true);
    ck("4.10 every action pointed at them now points at the owner", count(s => new RegExp("^#(" + g1 + "|" + g2 + ")(:|$)").test(s)) === 0 && count(s => new RegExp("^#" + keep + "(:|$)").test(s)) >= refs && refs > 0, refs);
    ck("4.11 the remaining instances are lettered again from A without a gap (what was D becomes B)", nPE - 2 === after.length && after.join("") === "ABCDEFGHIJKL".slice(0, after.length), [before.join(""), after.join("")]);
    ck("4.12 one Ctrl+Z undoes the whole merge", R("undoS.length") === u6 + 1 && (R("undo()"), snapAll() === b6 && lettersOf("ParametricEq").length === nPE));
    R("closeModal()");
    /* a merge also re-points hardware bindings, and a deleted hardware action is a delete */
    const hwr = J("hwScanRows().slice(0,2)");
    if (hwr.length) {
      R(`commit(()=>{ frRewrite(hwScanRows().slice(0,1), t=>"#99999991"); frRewrite(hwScanRows().slice(1,2), t=>null); })`);
      ck("4.13 a hardware binding is re-pointed (hardware draft) or deleted (del) the same way", R(`E.hwd[${q(hwr[0].key)}].subj`) === "#99999991" && R(`E.hwd[${q(hwr[1].key)}].del`) === true);
      R("undo()");
    } else ck("4.13 (no hardware bindings in this project)", true);

    /* ===== 5. no numbers anywhere ===== */
    const bad = [];
    for (const g of [LP, PE, RV]) { setup("plugin", g.key); const v = visible(mbox()) + visible(prev()) + visible(rep()); if (NUM.test(v)) bad.push(["plugin", g.name, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]);
      for (const r of ["", g === RV ? LP.key : RV.key]) { target(g.name, r); const w = visible(mbox()) + visible(prev()) + visible(rep()); if (NUM.test(w)) bad.push(["target", g.name, w.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); } }
    ck("5.1 no object number in any state of the popup", bad.length === 0, bad.slice(0, 3));
  }

  if (mode0 === "base") {
    const KV = grp("King of VHS"), PR = grp("Primer 2"), SC = grp("Scaler 3"), PU = grp("Pumphouse"), TU = grp("Turnado");
    /* ===== 6. instruments and MIDI plugins ===== */
    setup("plugin", KV.key);
    ck("6.1 an instrument can be swapped, for the other instruments only", /id="frpr"/.test(rep()) && J("frSwapOptions()").length === J("frPlugGroups().all.filter(g=>g.grp=='Instruments' && !g.dead && frSrcIds(g).length).length") - 1 && J("frSwapOptions()").every(o => /^inst:/.test(o[0])) && !/value="@merge"/.test(rep()), J("frSwapOptions()"));
    setup("plugin", KV.key, `FR.repl=${q(PR.key)}`);
    ck("6.2 with no action naming a parameter there is no table and Replace is on", R("frUsedParams().length") === 0 && on());
    setup("plugin", SC.key);
    ck("6.3 a MIDI plugin with nothing to swap to: nothing to pick, Replace off", J("frSwapOptions()").length === J("frPlugGroups().all.filter(g=>g.grp=='MIDI' && !g.dead && frSrcIds(g).length).length") - 1 && !on());
    /* no known parameters */
    const w0 = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`);
    const stage = subj => R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(w0)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: fileId(RA[0]), subj:${q(subj)}, p:{}, t:""}); E.drafts[${q(w0)}] = L; })`);
    stage("#" + KV.ids[0] + ":Volume"); stage("#" + PU.ids[0] + ":Foo"); stage("#" + TU.ids[0] + ":Bogus");
    /* instrument swap, staged */
    setup("plugin", KV.key, `FR.repl=${q(PR.key)}`);
    ck("6.9a the swap table asks about the instrument's old parameter first: Replace is off until it is decided", !on() && /parameter not known yet/.test(rep()));
    R(`FR.pmap={"volume":"@del"}; frDraw()`);
    const b8 = snapAll(), u8 = R("undoS.length"); R("frApply()");
    ck("6.9 with the old parameter set to delete, the instrument is staged to take the other one (blobFrom), one Ctrl+Z", String(J(`mo(${q(KV.ids[0])}).blobFrom || ""`)) == PR.ids[0] && R("undoS.length") === u8 + 1 && (R("undo()"), snapAll() === b8));
    R("closeModal()");
    ck("6.10 the page lets the instrument swap into the push payload", (R(`commit(()=>{ mxPut(${q(KV.ids[0])}, {blobFrom:${q(PR.ids[0])}}); })`), J(`buildPushPayload().mixer.p[${q(KV.ids[0])}].blobFrom`) == PR.ids[0]));
    R("undo()");
    /* merge only where the plugin has several instances; Turnado has one here */
    setup("plugin", TU.key);
    ck("6.11 a single-instance effect has no merge", !/value="@merge"/.test(rep()));
    const LPb = grp("LowPass");
    setup("plugin", LPb.key);
    ck("6.12 an effect with two instances offers the merge", /value="@merge"/.test(rep()));
  }

  /* ===== writer scenarios: stage in the page, apply the drafts, write the payload ===== */
  const emit = (name, expect) => {
    R("applyAllDrafts()");
    fs.writeFileSync(path.join(outDir, "payload_" + name + ".json"), JSON.stringify(J("buildPushPayload()")));
    fs.writeFileSync(path.join(outDir, "expect_" + name + ".json"), JSON.stringify(expect));
  };
  if (mode0 === "w1") {   // merge three ParametricEq instances + a hardware-free project
    const PE = grp("ParametricEq"), keep = PE.ids[0], gone = [PE.ids[1], PE.ids[2]];
    setup("plugin", PE.key, `FR.pmode="self"; FR.repl="@merge"; FR.mowner=${q(keep)}; FR.mskip=new Set(${q(PE.ids.filter(i => ![keep, ...gone].includes(i)))}); frDraw()`);
    const n0 = lettersOf("ParametricEq").length;
    const nGoneRefs = count(s => new RegExp("^#(" + gone.join("|") + ")(:|$)").test(s)), nKeep0 = count(s => new RegExp("^#" + keep + "(:|$)").test(s));
    const ownersGone = gone.map(g => J(`fxOwners(${q(g)}).map(x=>x[0]+":"+x[1])`));
    R("frApply()");
    emit("w1", {name: "ParametricEq", keep: keep, gone: gone, n0: n0, nGoneRefs: nGoneRefs, nKeep0: nKeep0, ownersGone: ownersGone, letters: lettersOf("ParametricEq")});
  }
  if (mode0 === "w2") {   // LowPass -> Reverb with a parameter table
    const LP = grp("LowPass"), RV = grp("Reverb");
    setup("plugin", LP.key, `FR.pmode="self"; FR.repl=${q(RV.key)}; FR.pmap={"1":"@del","filter 1.cut-off":"Dry/Wet Mix"}; frDraw()`);
    const nCut = count(s => /^#(5120|10082):Filter 1\.Cut-Off$/.test(s));
    R("frApply()");
    emit("w2", {ids: LP.ids, nCut: nCut, newName: "Reverb", src: RV.ids[0]});
  }
  if (mode0 === "w3") {   // two instrument swaps, one with state in a resource file on either side
    const KV = grp("King of VHS"), PR = grp("Primer 2"), J6 = grp("J6 Synth One"), DC = grp("DrumComputer");
    setup("plugin", KV.key, `FR.pmode="self"; FR.repl=${q(PR.key)}; frDraw()`); R("frApply()");
    // DrumComputer first: a swap takes every instance that has the plugin now, and a plugin swapped away stays on offer (its state is in the file)
    setup("plugin", DC.key, `FR.pmode="self"; FR.repl=${q(KV.key)}; frDraw()`); R("frApply()");
    setup("plugin", J6.key, `FR.pmode="self"; FR.repl=${q(DC.key)}; frDraw()`); R("frApply()");
    emit("w3", {swaps: [[KV.ids[0], PR.ids[0]], [J6.ids[0], DC.ids[0]], [DC.ids[0], KV.ids[0]]]});
  }
  if (mode0 === "ipad") {   // 4 LowPass instances: merge A+B+C into A (D becomes B), then swap the Reverb for a ParametricEq
    const LP = grp("LowPass"), RV = grp("Reverb"), PE = grp("ParametricEq");
    const ids4 = LP.ids.slice().sort((a, b) => +a - +b), keep = ids4[0];
    setup("plugin", LP.key, `FR.pmode="self"; FR.repl="@merge"; FR.mowner=${q(keep)}; FR.mskip=new Set(${q([ids4[3]])}); frDraw()`);
    const lettersBefore = lettersOf("LowPass");
    R("frApply()");
    const lettersAfter = lettersOf("LowPass");
    ck("I1 four LowPass A B C D: after the merge two are left, lettered A and B", lettersBefore.join("") === "ABCD" && lettersAfter.join("") === "AB", [lettersBefore, lettersAfter]);
    setup("plugin", RV.key, `FR.pmode="self"; FR.repl=${q(PE.key)}; frDraw()`);
    R("frApply()");
    emit("ipad", {gone: ids4.slice(1, 3), keep: keep, last: ids4[3], rv: RV.ids, pe: PE.ids[0]});
  }
  /* ===== the saved file opened again ===== */
  if (mode0.startsWith("rb")) {
    const X = JSON.parse(fs.readFileSync(path.join(outDir, "expect_w" + mode0.slice(2) + ".json"), "utf8"));
    if (mode0 === "rb1") {
      ck("R1 the merged instances are not in the file any more", X.gone.every(g => !J(`!!MO[${q(g)}]`)), X.gone);
      ck("R2 the owner is in the strips the merged ones were in", X.ownersGone.every(ow => ow.every(o => J(`fxOwners(${q(X.keep)}).map(x=>x[0]+":"+x[1])`).includes(o))), J(`fxOwners(${q(X.keep)})`));
      ck("R3 every action that named a merged instance now names the owner", count(s => new RegExp("^#(" + X.gone.join("|") + ")(:|$)").test(s)) === 0 && count(s => new RegExp("^#" + X.keep + "(:|$)").test(s)) === X.nKeep0 + X.nGoneRefs, [X.nKeep0, X.nGoneRefs]);
      const L = lettersOf("ParametricEq");
      ck("R4 the remaining ParametricEq instances are lettered from A without a gap", L.length === X.n0 - 2 && L.join("") === "ABCDEFGHIJKL".slice(0, L.length), L);
    }
    if (mode0 === "rb2") {
      ck("R1 the LowPass slots are now Reverb (same ids)", X.ids.every(id => J(`MO[${q(id)}].name`) === "Reverb"), X.ids.map(id => J(`MO[${q(id)}].name`)));
      ck("R2 their old Cut-Off actions name Dry/Wet Mix, the numbered ones are gone", count(s => /^#(5120|10082):Dry\/Wet Mix$/.test(s)) === X.nCut && count(s => /^#(5120|10082):1$/.test(s)) === 0);
      ck("R3 the new plugin's parameters are now known", J(`rpNames(${q(X.ids[0])}).includes("Dry/Wet Mix")`) === true);
    }
    if (mode0 === "rb3") {
      ck("R1 the instruments read back with the new identities (names)", J(`MO[${q(X.swaps[0][0])}].name`) === "Primer 2" && J(`MO[${q(X.swaps[1][0])}].name`) === "DrumComputer" && J(`MO[${q(X.swaps[2][0])}].name`) === "King of VHS", X.swaps.map(s => J(`MO[${q(s[0])}].name`)));
    }
    ck("R5 no runtime errors", pg.errs.length === 0, pg.errs);
  }
  ck("9.1 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
