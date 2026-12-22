"use strict";
/* v0.19 Find & replace, build D: page checks (called by test_v019_find_d.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node v019_find_d_harness.js <rendered page.html> <tests dir> <mode: demo | base | readback> [out dir]
   demo: What under Type, "Any", all 9 widget kinds + 4 clip kinds, clip swap (select, swap, Ctrl+Z, payload), names only.
   base (a project with one-shot clips, instruments and a MIDI plugin): plugin groups, one-shot clips found and swapped, replace per group.
   readback: the page of a project the writer changed; the swapped clips show their new kind. */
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
const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML + " " + els.frpl0.innerHTML;
const setup = (type, find, extra) => { R("frOpen(null)"); R(`FR.type=${q(type)}; FR.find=${q(find || "")}; FR.hw=false; FR.fpage=-1; FR.fcol=""; FR.fwk=""; FR.fnm="is"; FR.fnt=""; FR.fkind="all"; FR.scope="project"; FR.repl=""; FR.replT=false; FR.repOpen=false; FR.pway="target"; FR.nmode="has"; ${extra || ""}; frRender(); ${find ? "frFind()" : "frDraw()"}`); };
const snapAll = () => R("JSON.stringify([E.drafts, E.edits, E.hwd])");
const whatSel = () => (mbox().match(/<select id="frwhat"[^>]*>([\s\S]*?)<\/select>/) || [, ""])[1];
const optVals = h => (String(h).match(/<option value="([^"]*)"/g) || []).map(s => s.slice(15, -1));
const clipsOf = k => J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="track" && frKK(it)==${q(k)}).map(it=>it.uid)`);

try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");

  if (mode0 === "readback") {
    const X = JSON.parse(fs.readFileSync(path.join(outDir, "expect_d.json"), "utf8"));
    X.swapped.forEach(s => {
      ck("R1 a swapped clip shows its new kind after reopening: " + s.kind, J(`frKK(itemByUid(${q(s.uid)}))`) === s.kind, J(`frKK(itemByUid(${q(s.uid)}))`));
      ck("R2 its place, size and name are as before", J(`JSON.stringify(itemByUid(${q(s.uid)}).frame)`) === s.frame && R(`itemByUid(${q(s.uid)}).label`) === s.label);
    });
    setup("widget", X.swapped[0].kind);
    ck("R3 Find finds the swapped clips under the new kind", X.swapped.filter(s => s.kind === X.swapped[0].kind).every(s => J("FR.rows.map(r=>r.uid)").includes(s.uid)), J("FR.rows.length"));
    ck("R4 no runtime errors", pg.errs.length === 0, pg.errs);
    console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
    process.exit(fails ? 1 : 0);
  }

  /* ===== 1. TE-99: What sits directly under Type ===== */
  setup("targets");
  const m = mbox(), iT = m.indexOf('id="frtype"'), iW = m.indexOf('id="frwhat"'), iF = m.indexOf('id="frfilters"'), iR = m.indexOf('name="frscope"');
  ck("1.1 order: Type, then What, then the filter row, then Where", iT > 0 && iT < iW && iW < iF && iF < iR, [iT, iW, iF, iR]);
  ck("1.2 the filter row still has Page, Loopy Color, Widget kind, Name in that order", /id="frlpg"[\s\S]*id="frlcol"[\s\S]*id="frlkind"[\s\S]*id="frlname"/.test(m));

  if (mode0 === "demo") {
  /* ===== 2. TE-100: Any ===== */
  const anyOk = [];
  for (const t of ["targets", "colors", "action", "gesture", "widget", "plugin"]) { setup(t); const v = optVals(whatSel()); if (!(v[0] === "" && v[1] === "@any" && /<option value="@any">Any<\/option>/.test(whatSel()))) anyOk.push([t, v.slice(0, 3)]); }
  ck("2.1 every What list has Any as its first entry (after the empty pick) for Targets, Colors, Action, Gesture, Widget, Plugin", anyOk.length === 0, anyOk);
  setup("names");
  ck("2.2 Names has no Any (its What is a text, not a list)", !/value="@any"/.test(mbox()));
  /* Widget + Any + Name contains: every widget (and clip) with that name on all pages, capitals ignored */
  const lab = J(`(()=>{ const m={}; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ const l=frLab(it); if (l && l.length>=2){ (m[l]=m[l]||new Set()).add(i); } })); return Object.entries(m).filter(x=>x[1].size>=2).sort((a,b)=>b[1].size-a[1].size).map(x=>x[0]); })()`);
  ck("2.3 the project has a name used on several pages", lab.length > 0, lab);
  const word = lab[0], WU = word.toUpperCase();
  const expect = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>frLab(it).toLowerCase().indexOf(${q(word.toLowerCase())})>=0).map(it=>it.uid)`);
  setup("widget", "@any", `FR.fnm="has"; FR.fnt=${q(WU)}`);
  const got = J("frShown().map(x=>x.r.uid)");
  ck("2.4 Widget + Any + Name contains (typed in capitals) lists every widget with that name on all pages", got.length === expect.length && expect.every(u => got.includes(u)) && new Set(J(`frShown().map(x=>itemByUid(x.r.uid).page)`)).size >= 2, [got.length, expect.length]);
  ck("2.5 ... and all of them are ticked", R("FR.tick.size") === got.length);
  setup("widget", "@any", 'FR.repOpen=true; frRepFill()');
  ck("2.6 Widget + Any: Replace is off and says so in the Replace panel", R("frCanRepl()") === false && /no swap is possible for Any/.test(els.frrp.innerHTML) && /<select id="frpr" disabled/.test(els.frrp.innerHTML));
  const nItems = J("D.pages.flatMap((p,i)=>itemsOf(i)).length");
  ck("2.7 Widget + Any with no filter lists every widget and clip of the project", R("FR.rows.length") === nItems, [R("FR.rows.length"), nItems]);
  const nAct = J(`(()=>{ let n=0; frEach((u,it,bi,ai,b,a)=>{ if (String(a.subj==null?"":a.subj).split(",").some(x=>x.trim())) n++; }, false); return n; })()`);
  setup("targets", "@any", 'FR.repOpen=true; frRepFill()');
  ck("2.8 Targets + Any lists every action that has a target", R("FR.rows.length") === nAct && nAct > 0, [R("FR.rows.length"), nAct]);
  ck("2.9 Targets + Any: Replace is off", R("frCanRepl()") === false && /no replace is possible for Any/.test(els.frrp.innerHTML));
  setup("colors", "@any");
  const nC = R("FR.rows.length");
  ck("2.10 Colors + Any lists the actions that point at a Loopy Color, no more than Targets + Any", nC > 0 && nC <= nAct && J("FR.rows.every(r=>/^Group #/.test(r.tok))"), nC);
  setup("action", "@any"); ck("2.11 Action + Any lists every action", R("FR.rows.length") === J(`(()=>{ let n=0; frEach(()=>n++, false); return n; })()`) && R("FR.rows.length") > 0);
  setup("gesture", "@any"); ck("2.12 Gesture + Any lists every action", R("FR.rows.length") === J(`(()=>{ let n=0; frEach(()=>n++, false); return n; })()`));
  setup("plugin", "@any", 'FR.repOpen=true; frRepFill()');
  ck("2.13 Plugin + Any lists the actions that target any plugin; Replace is off", R("FR.rows.length") > 0 && R("frCanRepl()") === false && /no replace is possible for Any/.test(els.frrp.innerHTML), R("FR.rows.length"));
  setup("targets", "@any", "FR.fcol=''; FR.fpage=" + J("D.pages.length - 1"));
  ck("2.14 the filters still narrow an Any search (last page only)", J("frShown().every(x=>itemByUid(x.r.uid).page==D.pages.length-1)") && J("frShown().length") < R("FR.rows.length"));
  const bef = snapAll();
  setup("targets", "@any", 'FR.repOpen=true; FR.repl="Next Tapped"; frRepFill(); frDraw()');
  R("frApply()");
  ck("2.15 a Replace with Any does nothing even if forced", snapAll() === bef);

  /* ===== 3. TE-101: all widget kinds and the four clip kinds ===== */
  setup("widget");
  const W = J("frWhatOptions()");
  const want = ["Button", "Button grid", "Clip slicer", "Rotary encoder", "Slider (dial)", "Slider (fader)", "Stepped dial", "Text", "XY pad", "Audio loop", "Audio one-shot", "MIDI loop", "MIDI one-shot"];
  ck("3.1 Type Widget lists all 9 widget kinds of the palette and the 4 clip kinds, whether the project has them or not", W.length === 13 && want.every(n => W.some(o => o[1] === n)), W.map(o => o[1]));
  const fw = (mbox().match(/<select id="frfw"[\s\S]*?<\/select>/) || [""])[0];
  ck("3.2 the Widget kind filter lists the same 13 kinds plus any", optVals(fw).length === 14 && want.every(n => fw.includes(">" + n + "<")), fw.slice(0, 300));
  const noHit = W.find(o => { setup("widget", o[0]); return R("FR.rows.length") === 0; });
  ck("3.3 a kind with no hits can be picked and shows an empty result without errors", !!noHit && /No widget of this kind/.test(prev()), noHit);
  /* clips found and selected */
  const kinds = ["track:audio:loop", "track:midi:loop"];
  kinds.forEach(k => {
    const ex = clipsOf(k); setup("widget", k);
    ck("3.4 Find " + k + ": one row per clip of that kind, by name, no numbers", ex.length > 0 && R("FR.rows.length") === ex.length && ex.every(u => J("FR.rows.map(r=>r.uid)").includes(u)) && !NUM.test(visible(prev())), [ex.length, R("FR.rows.length")]);
  });
  setup("widget", "track:audio:loop");
  ck("3.5 the list says how many clips", /clip\(s\)/.test(prev()));
  R("FR.tick=new Set([0,1,2]); frDraw()");
  const picked = J("[0,1,2].map(i=>FR.rows[i].uid)");
  R("document.getElementById('frselect').onclick()");
  ck("3.6 Select ticked selects the ticked clips (they are in the selection)", picked.every(u => R(`sel.has(${q(u)})`)) && R("sel.size") === 3, J("[...sel]"));
  /* clip swap */
  setup("widget", "track:audio:loop");
  R("FR.tick=new Set([0,1,2]); FR.repOpen=true; frRepFill(); frDraw()");
  const swOpts = optVals(els.frrp.innerHTML.match(/<select id="frpr"[\s\S]*?<\/select>/)[0]).filter(Boolean);
  ck("3.7 an audio loop can only be swapped to an audio one-shot (never MIDI)", swOpts.join() === "track:audio:oneshot", swOpts);
  const b0 = snapAll(), u0 = R("undoS.length"), fr0 = J(`${q(picked)}.map(u=>[itemByUid(u).frame, itemByUid(u).label, itemByUid(u).group, itemByUid(u).gid])`);
  R('FR.repl="track:audio:oneshot"; frDraw()');
  ck("3.8 the list shows the new kind before applying", /Audio one-shot/.test(prev()));
  R("frApply()");
  ck("3.9 Replace: the three clips are now Audio one-shot, one Undo step", picked.every(u => J(`frKK(itemByUid(${q(u)}))`) === "track:audio:oneshot") && R("undoS.length") === u0 + 1);
  ck("3.10 place, size, name and colour group stay", JSON.stringify(J(`${q(picked)}.map(u=>[itemByUid(u).frame, itemByUid(u).label, itemByUid(u).group, itemByUid(u).gid])`)) === JSON.stringify(fr0));
  const rt = J("buildPushPayload().retype");
  ck("3.11 the save payload carries the swap for exactly those clips (loop off)", Object.keys(rt).length === 3 && picked.every(u => rt[u] && rt[u].to === "track" && rt[u].loop === false), rt);
  ck("3.12 the toast names the kind and no numbers", /Audio one-shot/.test(pg.toast()) && !NUM.test(pg.toast()), pg.toast());
  ck("3.13 the Changes list names the swap", J("teRawChanges().map(c=>c.s)").some(s => /swapped Audio loop → Audio one-shot/.test(s)), J("teRawChanges().map(c=>c.s)").slice(0, 3));
  ck("3.14 Find Audio one-shot now finds them", (setup("widget", "track:audio:oneshot"), picked.every(u => J("FR.rows.map(r=>r.uid)").includes(u))));
  if (outDir) { fs.writeFileSync(path.join(outDir, "payload_d.json"), JSON.stringify(J("buildPushPayload()"))); 
    fs.writeFileSync(path.join(outDir, "expect_d.json"), JSON.stringify({swapped: picked.map((u, i) => ({uid: u, kind: "track:audio:oneshot", frame: JSON.stringify(fr0[i][0]), label: fr0[i][1]}))})); }
  R("undo()");
  ck("3.15 one Ctrl+Z restores everything and the payload is empty", snapAll() === b0 && Object.keys(J("frRetypePayload()")).length === 0);
  R("redo()");
  ck("3.16 Ctrl+Y does it again", Object.keys(J("frRetypePayload()")).length === 3);
  R("undo()");
  /* MIDI loop <-> MIDI one-shot, audio <-> MIDI refused */
  setup("widget", "track:midi:loop", "FR.repOpen=true; frRepFill()");
  ck("3.17 a MIDI loop is swapped only to a MIDI one-shot", optVals(els.frrp.innerHTML.match(/<select id="frpr"[\s\S]*?<\/select>/)[0]).filter(Boolean).join() === "track:midi:oneshot");
  const nM = R("FR.rows.length"), b1 = snapAll();
  R('FR.repl="track:midi:oneshot"; frApply()');
  ck("3.18 MIDI loop swap works: all MIDI clips are one-shots", clipsOf("track:midi:oneshot").length >= nM && R("undoS.length") > 0);
  R("undo()");
  setup("widget", "track:audio:loop", 'FR.repOpen=true; FR.repl="track:midi:loop"; frRepFill()');
  R("frApply()");
  ck("3.19 audio to MIDI is refused: nothing changes", snapAll() === b1 && /not possible/.test(pg.toast()), pg.toast());
  setup("widget", "button", "FR.repOpen=true; frRepFill()");
  ck("3.20 widget swaps from build B are unchanged (a Button still has none)", /no swap is possible for this kind/.test(els.frrp.innerHTML));
  setup("widget", "slider:fader", "FR.repOpen=true; frRepFill()");
  ck("3.21 a fader still swaps to dial and rotary encoder", optVals(els.frrp.innerHTML.match(/<select id="frpr"[\s\S]*?<\/select>/)[0]).filter(Boolean).join() === "slider:dial,rotaryencoder");
  /* kind filter uses the clip kinds too */
  setup("names", "a", 'FR.nmode="has"; FR.fwk="track:audio:loop"; frFind()');
  ck("3.22 the Widget kind filter narrows a search to one clip kind", J("frShown().length") > 0 && J("frShown().every(x=>frKK(itemByUid(x.r.uid))=='track:audio:loop')"));

  }
  /* ===== 4. TE-102: Plugin lists every plugin, grouped ===== */
  setup("plugin");
  const P = J("frWhatOptions()");
  const grps = [...new Set(P.map(o => o[2]))];
  ck("4.1 every plugin entry belongs to a group (Instruments, MIDI or Effects) and shows its name", P.length > 0 && P.every(o => ["Instruments", "MIDI", "Effects"].includes(o[2]) && o[1] && !NUM.test(o[1])), P.slice(0, 3));
  const labels = (whatSel().match(/<optgroup label="([^"]*)"/g) || []).map(s => s.slice(17, -1));
  ck("4.2 the group titles are unselectable <optgroup> titles in the order Instruments, MIDI, Effects (only the groups the project has)", labels.join() === ["Instruments", "MIDI", "Effects"].filter(g => grps.includes(g)).join() && labels.length === grps.length, [labels, grps]);
  if (mode0 === "base") {
    const names = P.map(o => o[1]);
    ck("4.3 instruments (Primer 2, King of VHS), the MIDI plugin (Scaler 3) and the effects are all listed", ["Primer 2", "King of VHS"].every(n => names.some(x => x.startsWith(n))) && names.some(x => x.startsWith("Scaler 3")) && P.some(o => o[2] === "Effects") && grps.length === 3, names);
    const inst = P.find(o => o[2] === "Instruments"), mid = P.find(o => o[2] === "MIDI"), eff = P.find(o => o[2] === "Effects");
    const sec = (o, f) => { setup("plugin", o[0], 'FR.pmode="self"; ' + (f || "")); return els.frprev.innerHTML + els.frpl0.innerHTML; };
    const grpOpts = () => J("frSwapOptions()").map(o => o[0]);
    const allSameGroup = g => grpOpts().every(k => J(`frPlugGroups().by[${q(k)}].grp`) === g);
    let h = sec(inst);
    const others = grpOpts();
    const instIds = J(`Object.keys(MO).filter(i=>MO[i].t=="PluginAudioSource")`);
    ck("4.4 an instrument can be replaced only by another instrument", others.length === J("frPlugGroups().all.filter(x=>x.grp=='Instruments').length") - 1 && others.length > 0 && allSameGroup("Instruments"), others);
    ck("4.5 an instrument can now be swapped itself too (build E): the radio is not greyed and only other instruments are offered", !/value="self"[^>]*disabled/.test(h) && J("frSwapOptions().length") === J("frPlugGroups().all.filter(x=>x.grp=='Instruments').length") - 1, J("frSwapOptions()"));
    h = sec(mid);
    ck("4.6 a MIDI plugin is replaced only by another MIDI plugin (the project has just one: the list is empty)", grpOpts().length === J("frPlugGroups().all.filter(x=>x.grp=='MIDI').length") - 1 && allSameGroup("MIDI"));
    h = sec(eff);
    ck("4.7 an effect has all three ways and its parameter targets can go to another effect", /value="action"/.test(h) && /value="param"/.test(h) && !/value="self"[^>]*disabled/.test(h) && grpOpts().length > 0 && allSameGroup("Effects"));
    /* replace works for an instrument: stage a draft action that targets it, then find and replace */
    const uid = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`), i0 = instIds[0], i1 = instIds[1];
    R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(uid)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: RA[0] ? fileId(RA[0]) : "x", subj:"#${i0}:Volume", p:{}, t:""}); E.drafts[${q(uid)}] = L; })`);
    const ip = J("frPlugins()").find(o => o[2] === "Instruments" && J(`frPlugGroups().by[${q(o[0])}].ids`).includes(i0));
    setup("plugin", ip[0], `FR.pmode="param"; FR.repl="#${i1}"; frDraw()`);
    ck("4.8 an action aimed at an instrument is found under its plugin", R("FR.rows.length") >= 1 && J("FR.rows.some(r=>r.tok.indexOf('#" + i0 + "')==0)"), R("FR.rows.length"));
    const d0 = snapAll(); R(`FR.pmap={volume:"@del"}; frApply()`);
    ck("4.9 an instrument has no known parameters: its action can only be deleted (build E), one Undo step", J(`!draftOf(${q(uid)}).some(b=>b.a.some(a=>String(a.subj).indexOf("#${i0}")==0))`) && snapAll() !== d0);
    R("undo()");
    /* clips: one-shots exist in this file */
    ck("4.10 the project's one-shot clips are found (audio and MIDI)", clipsOf("track:audio:oneshot").length >= 1 && clipsOf("track:midi:oneshot").length >= 1);
    setup("widget", "track:audio:oneshot", 'FR.repOpen=true; FR.repl="track:audio:loop"; frRepFill(); frDraw()');
    const u1 = clipsOf("track:audio:oneshot");
    R("frApply()");
    ck("4.11 a one-shot clip swaps to a loop (loop on in the payload)", u1.every(u => J("buildPushPayload().retype")[u] && J("buildPushPayload().retype")[u].loop === true) && u1.every(u => J(`frKK(itemByUid(${q(u)}))`) === "track:audio:loop"));
    if (outDir) fs.writeFileSync(path.join(outDir, "payload_base.json"), JSON.stringify({pay: J("buildPushPayload()"), oneshot: u1}));
    R("undo()");
  }

  /* ===== 5. names only, no errors ===== */
  const bad = [];
  for (const [t, f] of [["targets", "@any"], ["colors", "@any"], ["widget", "@any"], ["widget", "track:audio:loop"], ["widget", "track:audio:oneshot"], ["plugin", "@any"], ["plugin", ""]])
    for (const rep of [false, true]) { setup(t, f, `FR.repOpen=${rep}; frRepFill()`); const v = visible(mbox()) + visible(prev()) + visible(els.frrp.innerHTML); if (NUM.test(v)) bad.push([t, f, rep, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("5.1 no object number in any new popup state", bad.length === 0, bad.slice(0, 3));
  ck("5.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
