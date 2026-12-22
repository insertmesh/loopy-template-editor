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
const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML, pl = () => els.frpl0.innerHTML;
const setup = (type, find, extra) => { R("frOpen(null)"); R(`FR.type=${q(type)}; FR.find=${q(find || "")}; FR.hw=false; FR.fpage=-1; FR.fcol=""; FR.fwk=""; FR.fnm="is"; FR.fnt=""; FR.fkind="all"; FR.scope="project"; FR.repl=""; FR.replT=false; FR.repOpen=false; FR.pmode="self"; FR.pmap={}; FR.mowner=""; FR.mskip=new Set(); FR.nmode="has"; ${extra || ""}; frRender(); ${find ? "frFind()" : "frDraw()"}`); };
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
    /* ===== 1. TE-104 a): the Replace: line with three choices, no hidden second step ===== */
    setup("plugin", LP.key);
    const html = prev() + pl();
    ck("1.1 as soon as Find lists a plugin, a Replace: line with three radio choices is above the list", /Replace:/.test(pl()) && /value="self"/.test(pl()) && /value="param"/.test(pl()) && /value="action"/.test(pl()) && prev().indexOf('id="frpl0"') >= 0 && prev().indexOf('id="frpl0"') < prev().indexOf('class="hint"'), pl().slice(0, 300));
    ck("1.2 the three choices are named the plugin itself / a parameter / a plugin action (UI, on/off)", />\s*the plugin itself</.test(pl()) && />\s*a parameter</.test(pl()) && />\s*a plugin action \(UI, on\/off\)</.test(pl()));
    ck("1.3 exactly one is selected at a time (radio, same name)", (pl().match(/name="frpmode"/g) || []).length === 3 && (pl().match(/name="frpmode" value="[a-z]+" checked/g) || []).length === 1);
    ck("1.4 no hidden second step: the Replace… button is not shown for a plugin and the panel under it is empty", /id="frrepl"[^>]*display:none/.test(mbox()) && R("frRepHTML()") === "");
    ck("1.5 no object numbers in the Replace: block, the list or the dialog", !NUM.test(visible(html)) && !NUM.test(visible(mbox())), html.match(/.{0,30}#\d{3,}.{0,20}/));
    ck("1.6 the block has a Replace and a Cancel button", /id="frgo"/.test(pl()) && /id="frcancel"/.test(pl()));
    ck("1.7 there is no \"leave as is\" anywhere in it", !/leave as is/i.test(pl() + prev()));
    setup("plugin", "@any");
    ck("1.8 with Any there is no Replace: block (Any is no one plugin)", pl() === "" && !/frpmode/.test(prev()));

    /* ===== 2. "a parameter": the table (TE-104 b, TE-106) ===== */
    setup("plugin", LP.key, 'FR.pmode="param"; frDraw()');
    const lines = J("frUsedParams()");
    ck("2.1 one table line per parameter used (capitals ignored): Cut-Off and the numbered one", lines.length === 2 && lines.some(l => l.name === "Filter 1.Cut-Off") && lines.some(l => l.name === "1"), lines);
    ck("2.2 a same-named parameter on the new plugin is filled in automatically (the plugin stays: its own name)", R(`frLineVal({k:"filter 1.cut-off"})`) === "Filter 1.Cut-Off");
    ck("2.3 the name match ignores capitals: a differently written old name still matches", R(`frLineVal({k:"FILTER 1.CUT-OFF".toLowerCase()})`) === "Filter 1.Cut-Off" && R(`frKnown(["5120"]).some(n=>n=="Gain")`));
    ck("2.4 a line with no same name is undecided and Replace can't run", R(`frLineVal({k:"1"})`) === "" && R("frPlOk()") === false && els.frgo.disabled === true);
    ck("2.5 a line offers the new plugin's known parameters, 'delete these actions' and (plugin stays) 'don't replace this one'", /delete these actions/.test(pl()) && /don't replace this one/.test(pl()) && /<option value="Gain"/.test(pl()));
    ck("2.6 no \"leave as is\" option", !/leave as is/i.test(pl()));
    const b2 = snapAll(), u2 = R("undoS.length");
    R(`FR.pmap={"1":"@del","filter 1.cut-off":"Filter 1.Q"}; frPlDraw()`);
    ck("2.7 with every line decided Replace is enabled", R("frPlOk()") === true && els.frgo.disabled === false);
    const nCut = count(s => /^#(5120|10082):Filter 1\.Cut-Off$/.test(s)), nOne = count(s => s === "#5120:1");
    R("frApply()");
    ck("2.8 the actions now point at the picked parameter (Cut-Off -> Q), same plugin", count(s => /^#(5120|10082):Filter 1\.Q$/.test(s)) === nCut && nCut > 0 && count(s => /Cut-Off/.test(s)) === 0, [nCut, count(s => /Q$/.test(s))]);
    ck("2.9 the actions of the line 'delete these actions' are gone", nOne > 0 && count(s => s === "#5120:1") === 0, nOne);
    ck("2.10 one Ctrl+Z undoes the whole replace", R("undoS.length") === u2 + 1 && (R("undo()"), snapAll() === b2));
    R("closeModal()");
    setup("plugin", LP.key, 'FR.pmode="param"; frDraw()');
    R(`FR.pmap={"1":"@skip"}; frPlDraw()`);
    const b3 = snapAll(); R("frApply()");
    ck("2.11 'don't replace this one' leaves that parameter's actions as they are", count(s => s === "#5120:1") === nOne && count(s => /Cut-Off/.test(s)) === nCut, [count(s => s === "#5120:1"), nOne]);
    R("undo()");
    /* the parameter of another plugin of the same group */
    setup("plugin", LP.key, `FR.pmode="param"; FR.repl="#${RV.ids[0]}"; FR.pmap={}; frDraw()`);
    ck("2.12 a parameter can be re-pointed to another plugin: the lines are matched against that plugin's parameters", R(`frLineVal({k:"filter 1.cut-off"})`) === "" && R("frPlOk()") === false && R(`frNewKnown().indexOf("Dry/Wet Mix")`) >= 0);
    R(`FR.pmap={"1":"@del","filter 1.cut-off":"Dry/Wet Mix"}; frPlDraw()`); R("frApply()");
    ck("2.13 the actions now name the other plugin and its parameter (by name in the list, no numbers shown)", count(s => s === "#" + RV.ids[0] + ":Dry/Wet Mix") === nCut && !NUM.test(visible(prev())), count(s => /Dry/.test(s)));
    R("undo()");
    ck("2.14 Cancel applies nothing and clears the table", (setup("plugin", LP.key, 'FR.pmode="param"; FR.pmap={"1":"@del"}; frPlDraw()'), R(`document.getElementById("frcancel").onclick()`), snapAll() === b3 && R("Object.keys(FR.pmap).length") === 0));
    /* a mixed-case token is one line */
    const w0 = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`);
    R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(w0)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: RA[0] ? fileId(RA[0]) : "x", subj:"#5120:FILTER 1.CUT-OFF", p:{}, t:""}); E.drafts[${q(w0)}] = L; })`);
    setup("plugin", LP.key, 'FR.pmode="param"; frDraw()');
    const l2 = J("frUsedParams()");
    ck("2.15 'Filter 1.Cut-Off' and 'FILTER 1.CUT-OFF' are one line (capitals ignored)", l2.length === 2 && l2.find(l => l.k === "filter 1.cut-off").n === nCut + 1, l2);
    R("undo()");

    /* ===== 3. "a plugin action": only general actions ===== */
    setup("plugin", LP.key, 'FR.pmode="action"; frDraw()');
    ck("3.1 LowPass has only parameter actions: nothing to re-point, Replace stays off", R("frBareRows().length") === 0 && R("frPlOk()") === false);
    setup("plugin", PE.key, `FR.pmode="action"; FR.repl="#${RV.ids[0]}"; frDraw()`);
    const nBare = count(s => /^#(3111|4853)$/.test(s)), b4 = snapAll();
    ck("3.2 ParametricEq has plain plugin actions; Replace is on once another plugin is picked, no numbers shown", R("frBareRows().length") > 0 && R("frPlOk()") === true && !NUM.test(visible(pl())));
    R("frApply()");
    ck("3.3 those actions now point at the other plugin of the group", count(s => s === "#" + RV.ids[0]) >= nBare && count(s => /^#3111$/.test(s)) === 0 && nBare > 0, count(s => s === "#" + RV.ids[0]));
    ck("3.4 one Ctrl+Z undoes it", (R("undo()"), snapAll() === b4));
    setup("plugin", PE.key, 'FR.pmode="action"; frDraw()');
    ck("3.5 without a picked plugin Replace is off", R("frPlOk()") === false);

    /* ===== 4. "the plugin itself": swap and merge ===== */
    setup("plugin", LP.key, 'FR.pmode="self"; frDraw()');
    const opts = J("frSwapOptions()").map(o => o[0]);
    ck("4.1 'the plugin itself' offers the other effects and, for a plugin with several instances, one shared instance", opts.indexOf(RV.key) >= 0 && opts.indexOf(PE.key) >= 0 && /value="@merge"/.test(pl()) && /one shared instance of LowPass/.test(pl()), [opts, pl().slice(0, 200)]);
    setup("plugin", RV.key, 'FR.pmode="self"; frDraw()');
    ck("4.2 a plugin with a single instance has no 'one shared instance'", !/value="@merge"/.test(pl()));
    /* swap LowPass -> Reverb: the table asks for the old parameters */
    setup("plugin", LP.key, `FR.pmode="self"; FR.repl=${q(RV.key)}; FR.pmap={}; frDraw()`);
    ck("4.3 swapping the plugin itself shows the same parameter table; undecided lines keep Replace off", R("frUsedParams().length") === 2 && R("frPlOk()") === false && /Filter 1\.Cut-Off/.test(pl()));
    R(`FR.pmap={"1":"@del","filter 1.cut-off":"Dry/Wet Mix"}; frPlDraw()`);
    const b5 = snapAll(), u5 = R("undoS.length");
    R("frApply()");
    ck("4.4 every LowPass instance is staged to take the new plugin (blobFrom), their ids stay", LP.ids.every(id => J(`mo(${q(id)}).blobFrom`) !== undefined && J(`mo(${q(id)}).blobFrom`) !== null), J("E.mx"));
    ck("4.5 the actions keep their plugin and get the new parameter name; the other line's actions are deleted", count(s => /^#(5120|10082):Dry\/Wet Mix$/.test(s)) === nCut && count(s => s === "#5120:1") === 0, count(s => /Dry/.test(s)));
    ck("4.6 one Ctrl+Z undoes the whole swap", R("undoS.length") === u5 + 1 && (R("undo()"), snapAll() === b5));
    R("closeModal()");
    /* merge */
    setup("plugin", PE.key, `FR.pmode="self"; FR.repl="@merge"; frDraw()`);
    ck("4.7 merge: an owner is asked for; Replace is off until one is picked", /Instance that stays/.test(pl()) && R("frPlOk()") === false);
    const keep = PE.ids[0], g1 = PE.ids[1], g2 = PE.ids[2];
    R(`FR.mowner=${q(keep)}; FR.mskip=new Set(${q(PE.ids.filter(i => ![keep, g1, g2].includes(i)))}); frPlDraw()`);
    ck("4.8 the merge list names the instances with their letters, no numbers", /ParametricEq A/.test(pl()) && /ParametricEq B/.test(pl()) && !NUM.test(visible(pl())), visible(pl()).slice(0, 300));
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
    for (const mo of ["self", "param", "action"]) for (const g of [LP, PE, RV]) { setup("plugin", g.key, `FR.pmode=${q(mo)}`); const v = visible(mbox()) + visible(prev()) + visible(pl()); if (NUM.test(v)) bad.push([mo, g.name, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
    ck("5.1 no object number in any state of the Replace: block", bad.length === 0, bad.slice(0, 3));
  }

  if (mode0 === "base") {
    const KV = grp("King of VHS"), PR = grp("Primer 2"), DC = grp("DrumComputer"), SC = grp("Scaler 3"), PU = grp("Pumphouse"), TU = grp("Turnado");
    /* ===== 6. instruments and MIDI plugins ===== */
    setup("plugin", KV.key, 'FR.pmode="self"; frDraw()');
    ck("6.1 an instrument has the Replace: line and 'the plugin itself' offers the other instruments only", /value="self"/.test(pl()) && J("frSwapOptions()").length === 4 && J("frSwapOptions()").every(o => /^inst:/.test(o[0])) && !/value="@merge"/.test(pl()), J("frSwapOptions()"));
    setup("plugin", KV.key, `FR.pmode="self"; FR.repl=${q(PR.key)}; frDraw()`);
    ck("6.2 with no action naming a parameter there is no table and Replace is on", R("frUsedParams().length") === 0 && R("frPlOk()") === true);
    setup("plugin", SC.key, 'FR.pmode="self"; frDraw()');
    ck("6.3 a MIDI plugin has the same line; with only one in the project there is nothing to swap to and no merge", /value="self"/.test(pl()) && J("frSwapOptions()").length === 0 && !/value="@merge"/.test(pl()));
    /* no known parameters (TE-105) */
    const w0 = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`), a0 = `RA[0] ? fileId(RA[0]) : "x"`;
    const stage = subj => R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(w0)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: ${a0}, subj:${q(subj)}, p:{}, t:""}); E.drafts[${q(w0)}] = L; })`);
    stage("#" + KV.ids[0] + ":Volume"); stage("#" + PU.ids[0] + ":Foo"); stage("#" + TU.ids[0] + ":Bogus");
    setup("plugin", KV.key, 'FR.pmode="param"; frDraw()');
    ck("6.4 an instrument's parameter is tagged 'parameter not known yet' and the only choices are delete / don't replace", /parameter not known yet/.test(pl()) && /delete these actions/.test(pl()) && R("frNewKnown().length") === 0 && R("frPlOk()") === false);
    setup("plugin", PU.key, 'FR.pmode="param"; frDraw()');
    ck("6.5 the same for an effect whose parameters the editor does not know (Pumphouse)", /parameter not known yet/.test(pl()));
    setup("plugin", TU.key, 'FR.pmode="param"; frDraw()');
    ck("6.6 a plugin with known parameters that has no such one says so differently: no 'not known yet' tag", !/parameter not known yet/.test(pl()) && R("frNewKnown().length") > 0 && R("frPlOk()") === false && /pick one/.test(pl()));
    R(`MO[${q(PU.ids[0])}].params = {"Foo": 0.5}`);
    setup("plugin", PU.key, 'FR.pmode="param"; frDraw()');
    ck("6.7 once the plugin's parameters become known the tag is gone by itself and the same name is filled in", !/parameter not known yet/.test(pl()) && R(`frLineVal({k:"foo"})`) === "Foo" && R("frPlOk()") === true);
    R(`MO[${q(PU.ids[0])}].params = {}`);
    setup("plugin", KV.key, 'FR.pmode="param"; FR.pmap={"volume":"@del"}; frPlDraw()');
    const b7 = snapAll(); R("frApply()");
    ck("6.8 delete these actions removes the action of an instrument parameter", count(s => s === "#" + KV.ids[0] + ":Volume") === 0 && snapAll() !== b7);
    R("undo()");
    /* instrument swap, staged */
    setup("plugin", KV.key, `FR.pmode="self"; FR.repl=${q(PR.key)}; frDraw()`);
    ck("6.9a the swap table asks about the instrument's old parameter first: Replace is off until it is decided", R("frPlOk()") === false && /parameter not known yet/.test(pl()));
    R(`FR.pmap={"volume":"@del"}; frPlDraw()`);
    const b8 = snapAll(), u8 = R("undoS.length"); R("frApply()");
    ck("6.9 with the old parameter set to delete, the instrument is staged to take the other one (blobFrom), one Ctrl+Z", String(J(`mo(${q(KV.ids[0])}).blobFrom || ""`)) == PR.ids[0] && R("undoS.length") === u8 + 1 && (R("undo()"), snapAll() === b8));
    R("closeModal()");
    ck("6.10 the page lets the instrument swap into the push payload", (R(`commit(()=>{ mxPut(${q(KV.ids[0])}, {blobFrom:${q(PR.ids[0])}}); })`), J(`buildPushPayload().mixer.p[${q(KV.ids[0])}].blobFrom`) == PR.ids[0]));
    R("undo()");
    /* merge only where the plugin has several instances; Turnado has one here */
    setup("plugin", TU.key, 'FR.pmode="self"; frDraw()');
    ck("6.11 a single-instance effect has no merge", !/value="@merge"/.test(pl()));
    const LPb = grp("LowPass");
    setup("plugin", LPb.key, 'FR.pmode="self"; frDraw()');
    ck("6.12 an effect with two instances offers the merge", /value="@merge"/.test(pl()));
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
    setup("plugin", J6.key, `FR.pmode="self"; FR.repl=${q(DC.key)}; frDraw()`); R("frApply()");
    setup("plugin", DC.key, `FR.pmode="self"; FR.repl=${q(KV.key)}; frDraw()`); R("frApply()");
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
