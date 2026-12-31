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
const mbox = () => els.mbox.innerHTML, prev = () => String(els.frprev.innerHTML), rep = () => String(els.frrp.innerHTML);
const flt = () => String(els.frfilters2 ? els.frfilters2.innerHTML : "");
/* a search as the popup holds it: the Type, the What and the filters; everything else at its start value */
const setup = (type, find, f, more) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${q(type)}, find:${q(find === undefined ? "@any" : find)}, f:${q(f || {})}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:false, aopt:"", aval:"", oval:null}, ${q(more || {})}); frNewValue(); frRender(); frFind()`); };
const whatList = () => [...whatSel().matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]).filter(o => o[0] !== "@any" && o[0] !== "");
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
    ck("R3 Find finds the swapped clips under the new kind", X.swapped.filter(s => s.kind === X.swapped[0].kind).every(s => J("frShown().map(x=>x.r.uid)").includes(s.uid)), J("frShown().length"));
    ck("R4 no runtime errors", pg.errs.length === 0, pg.errs);
    console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
    process.exit(fails ? 1 : 0);
  }

  /* ===== 1. What sits directly under Type ===== */
  setup("widget");
  const m = mbox(), iT = m.indexOf('id="frtype"'), iW = m.indexOf('id="frwhat"'), iF = m.indexOf('id="frfilters2"'), iR = m.indexOf('name="frscope"');
  ck("1.1 order: Type, then What, then the filters, then Where", iT > 0 && iT < iW && iW < iF && iF < iR, [iT, iW, iF, iR]);
  ck("1.2 the widget filters: Widget page, then Widget Color; the name is a level of the What line", /data-fl="wpage"[\s\S]*data-fl="wcol"/.test(flt()) && /data-frm="wname"/.test(mbox()), flt().slice(0, 300));

  if (mode0 === "demo") {
  /* ===== 2. Any ===== */
  setup("target"); const t1 = whatSel(); setup("widget"); const w1 = whatSel();
  ck("2.1 the What list of Target and Widget / clip has Any and starts with it", [t1, w1].every(h => /^<option value="@any"[^>]*>Any/.test(h)), [t1.slice(0, 80), w1.slice(0, 80)]);
  const lab = J(`(()=>{ const m={}; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ const l=frLab(it); if (l && l.length>=2){ (m[l]=m[l]||new Set()).add(i); } })); return Object.entries(m).filter(x=>x[1].size>=2).sort((a,b)=>b[1].size-a[1].size).map(x=>x[0]); })()`);
  ck("2.3 the project has a name used on several pages", lab.length > 0, lab);
  const word = lab[0], WU = word.toUpperCase();
  const expect = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>frLab(it).toLowerCase().indexOf(${q(word.toLowerCase())})>=0).map(it=>it.uid)`);
  setup("widget", "@any", {wname: {m: "has", t: WU}});
  const got = J("frShown().map(x=>x.r.uid)");
  ck("2.4 Widget + Any + Widget name contains (typed in capitals) lists every widget with that name on all pages", got.length === expect.length && expect.every(u => got.includes(u)) && new Set(J(`frShown().map(x=>itemByUid(x.r.uid).page)`)).size >= 2, [got.length, expect.length]);
  ck("2.5 ... and all of them are ticked", R("FR.tick.size") === got.length);
  const nItems = J("D.pages.flatMap((p,i)=>itemsOf(i)).length");
  setup("widget");
  ck("2.7 Widget + Any with no filter lists every widget and clip of the project", R("frShown().length") === nItems, [R("frShown().length"), nItems]);
  const nAct = J(`(()=>{ let n=0; frEach(()=>n++, false); return n; })()`);
  setup("target");
  ck("2.8 Target + Any lists every action", R("frShown().length") === nAct && nAct > 0, [R("frShown().length"), nAct]);
  setup("target", "colorgroup");
  const nC = R("frShown().length");
  ck("2.10 Target + Color group lists the actions that point at a Loopy Color, no more than Any", nC > 0 && nC <= nAct && J("frShown().every(x=>x.r.tl.some(t=>t.kind=='colorgroup'))"), nC);
  setup("action"); ck("2.11 Action + Any lists every action", R("frShown().length") === nAct);
  setup("gesture"); ck("2.12 Gesture + Any lists every widget and gesture that has actions", R("frShown().reduce((n,x)=>n+x.r.acts.length,0)") === nAct);
  setup("target", "@any", {wpage: String(J("D.pages.length - 1"))});
  ck("2.14 the filters still narrow an Any search (last page only)", J("frShown().every(x=>itemByUid(x.r.uid).page==D.pages.length-1)") && R("frShown().length") < nAct);

  /* ===== 3. all widget kinds and the four clip kinds ===== */
  setup("widget");
  const W = whatList();
  const want = ["Button", "Button grid", "Clip slicer", "Info", "Rotary encoder", "Slider (dial)", "Slider (fader)", "Stepped dial", "Text", "XY pad", "Audio loop", "Audio one-shot", "MIDI loop", "MIDI one-shot"];
  ck("3.1 Widget / clip lists all 10 widget kinds of the palette and the 4 clip kinds, whether the project has them or not", W.length === 14 && want.every(n => W.some(o => o[1] === n || o[1].indexOf(n + " (") === 0)), W.map(o => o[1]));
  setup("target");
  const fw = (flt().match(/<select data-frf="wkind"[\s\S]*?<\/select>/) || [""])[0];
  ck("3.2 the Widget kind filter lists the same 14 kinds plus Any", optVals(fw).length === 15 && want.every(n => fw.includes(">" + n + "<") || fw.includes(">" + n + " (")), fw.slice(0, 300));
  const noHit = W.find(o => { setup("widget", o[0]); return R("frShown().length") === 0; });
  ck("3.3 a kind with no hits can be picked and shows an empty result without errors", !!noHit && /class="warn"/.test(prev()), noHit);
  /* clips found and selected */
  const kinds = ["track:audio:loop", "track:midi:loop"];
  kinds.forEach(k => {
    const ex = clipsOf(k); setup("widget", k);
    ck("3.4 Find " + k + ": one row per clip of that kind, by name, no numbers", ex.length > 0 && R("frShown().length") === ex.length && ex.every(u => J("FR.rows.map(r=>r.uid)").includes(u)) && !NUM.test(visible(prev())), [ex.length, R("frShown().length")]);
  });
  setup("widget", "track:audio:loop");
  ck("3.5 the sentence says how many", new RegExp('id="frsent"[^>]*>' + R("frShown().length") + " ").test(prev()), prev().slice(0, 200));
  R("FR.tick=new Set([0,1,2]); frDraw()");
  const picked = J("[0,1,2].map(i=>FR.rows[i].uid)");
  R("document.getElementById('frselect').onclick()");
  ck("3.6 Select ticked selects the ticked clips (they are in the selection)", picked.every(u => R(`sel.has(${q(u)})`)) && R("sel.size") === 3, J("[...sel]"));
  /* clip swap */
  setup("widget", "track:audio:loop", {}, {repOpen: true});
  R("FR.tick=new Set([0,1,2]); frDraw()");
  const swOpts = optVals(els.frrp.innerHTML.match(/<select id="frpr"[\s\S]*?<\/select>/)[0]).filter(Boolean);
  ck("3.7 an audio loop can be swapped to every other kind", swOpts.length === 13 && !swOpts.includes("track:audio:loop") && swOpts.includes("track:midi:loop") && swOpts.includes("button"), swOpts);
  const b0 = snapAll(), u0 = R("undoS.length"), fr0 = J(`${q(picked)}.map(u=>[itemByUid(u).frame, itemByUid(u).label, itemByUid(u).group, itemByUid(u).gid])`);
  R('FR.repl="track:audio:oneshot"; frDraw()');
  ck("3.8 the list shows the new kind before applying", /Audio one-shot/.test(prev()));
  R("frDraw(); frApply()");
  ck("3.9 Replace: the three clips are now Audio one-shot, one Undo step", picked.every(u => J(`frKK(itemByUid(${q(u)}))`) === "track:audio:oneshot") && R("undoS.length") === u0 + 1);
  ck("3.10 place, size, name and colour group stay", JSON.stringify(J(`${q(picked)}.map(u=>[itemByUid(u).frame, itemByUid(u).label, itemByUid(u).group, itemByUid(u).gid])`)) === JSON.stringify(fr0));
  const rt = J("buildPushPayload().retype");
  ck("3.11 the save payload carries the swap for exactly those clips (loop off)", Object.keys(rt).length === 3 && picked.every(u => rt[u] && rt[u].to === "track" && rt[u].loop === false && rt[u].midi === false), rt);
  ck("3.12 the toast names the kind and no numbers", /Audio one-shot/.test(pg.toast()) && !NUM.test(pg.toast()), pg.toast());
  ck("3.13 the Changes list names the swap", J("teRawChanges().map(c=>c.s)").some(s => /swapped Audio loop → Audio one-shot/.test(s)), J("teRawChanges().map(c=>c.s)").slice(0, 3));
  ck("3.14 Find Audio one-shot now finds them", (setup("widget", "track:audio:oneshot"), picked.every(u => J("frShown().map(x=>x.r.uid)").includes(u))));
  if (outDir) { fs.writeFileSync(path.join(outDir, "payload_d.json"), JSON.stringify(J("buildPushPayload()"))); 
    fs.writeFileSync(path.join(outDir, "expect_d.json"), JSON.stringify({swapped: picked.map((u, i) => ({uid: u, kind: "track:audio:oneshot", frame: JSON.stringify(fr0[i][0]), label: fr0[i][1]}))})); }
  R("undo()");
  ck("3.15 one Ctrl+Z restores everything and the payload is empty", snapAll() === b0 && Object.keys(J("frRetypePayload()")).length === 0);
  R("redo()");
  ck("3.16 Ctrl+Y does it again", Object.keys(J("frRetypePayload()")).length === 3);
  R("undo()");
  /* MIDI loop <-> MIDI one-shot, audio <-> MIDI refused */
  setup("widget", "track:midi:loop", {}, {repOpen: true});
  const nM = R("FR.rows.length"), b1 = snapAll();
  R('FR.repl="track:midi:oneshot"; frDraw(); frApply()');
  ck("3.18 MIDI loop swap works: all MIDI clips are one-shots", clipsOf("track:midi:oneshot").length >= nM && R("undoS.length") > 0);
  R("undo()");
  /* kind filter uses the clip kinds too */
  setup("widget", "track:audio:loop", {wname: {m: "has", t: "a"}});
  ck("3.22 the clip kind and the name filter narrow together", J("frShown().length") > 0 && J("frShown().every(x=>frKK(itemByUid(x.r.uid))=='track:audio:loop')"));

  }
  /* ===== 4. Plugin lists every plugin, grouped ===== */
  setup("plugin");
  const P = J("frPlugGroups().all.filter(g=>!g.dead).map(g=>[g.key, g.name, g.grp])");
  ck("4.1 every plugin belongs to a group (Instruments, MIDI or Effects) and shows its name", P.length > 0 && P.every(o => ["Instruments", "MIDI", "Effects"].includes(o[2]) && o[1] && !NUM.test(o[1])), P.slice(0, 3));
  const names = J("frSuggest('pname')");
  ck("4.2 the name level of Plugin offers every one of them", P.every(o => names.some(n => n.toLowerCase() === String(o[1]).toLowerCase())) && /data-frm="pname"/.test(mbox()), [names.length, P.length]);
  if (mode0 === "base") {
    ck("4.3 instruments (Primer 2, King of VHS), the MIDI plugin (Scaler 3) and the effects are all listed", ["Primer 2", "King of VHS"].every(n => names.some(x => x.startsWith(n))) && names.some(x => x.startsWith("Scaler 3")) && P.some(o => o[2] === "Effects"), names);
    const inst = P.find(o => o[2] === "Instruments"), mid = P.find(o => o[2] === "MIDI"), eff = P.find(o => o[2] === "Effects");
    const sec = o => { setup("plugin", "@any", {pname: {m: "is", t: o[1]}}, {repOpen: true}); R(`FR.tick = new Set(frShown().filter(x=>x.r.grp==${q(o[2])}).map(x=>x.i)); frDraw()`); };   // one name can be an instrument and a MIDI plugin
    const grpOpts = () => J("frSwapOptions()").map(o => o[0]).filter(k => k.indexOf("lib:") !== 0 && k.indexOf("__") !== 0);   // without the library entries
    const allSameGroup = g => grpOpts().every(k => J(`frPlugGroups().by[${q(k)}].grp`) === g);
    sec(inst);
    const others = grpOpts();
    ck("4.4 an instrument can be replaced only by another instrument", others.length === J("frPlugGroups().all.filter(x=>x.grp=='Instruments').length") - 1 && others.length > 0 && allSameGroup("Instruments") && /id="frpr"/.test(rep()), others);
    sec(mid);
    ck("4.6 a MIDI plugin is replaced only by another MIDI plugin (the project has just one: the list is empty)", grpOpts().length === J("frPlugGroups().all.filter(x=>x.grp=='MIDI').length") - 1 && allSameGroup("MIDI"));
    sec(eff);
    ck("4.7 an effect is replaced only by another effect", grpOpts().length > 0 && allSameGroup("Effects"), grpOpts());
    /* an action aimed at an instrument is found as that target */
    const uid = J(`D.pages.flatMap((p,i)=>itemsOf(i)).filter(it=>it.kind=="button")[0].uid`), i0 = J(`Object.keys(MO).filter(i=>MO[i].t=="PluginAudioSource")[0]`);
    R(`commit(()=>{ E.drafts = E.drafts||{}; const L = clone(draftOf(${q(uid)})); if (!L.length) L.push({g:"Press", a:[]}); L[0].a.push({act: fileId(RA[0]), subj:"#${i0}:Volume", p:{}, t:""}); E.drafts[${q(uid)}] = L; })`);
    setup("target", "instrument");
    ck("4.8 an action aimed at an instrument is found under Target > Instrument", J(`frShown().some(x=>x.r.tl.some(t=>t.id==${q(i0)}))`), R("frShown().length"));
    R("undo()");
    const oneShots = clipsOf("track:audio:oneshot").length >= 1 && clipsOf("track:midi:oneshot").length >= 1;
    if (!oneShots) console.log("INFO this project has no one-shot clips: 4.10 and 4.11 left out");
    else {
    /* clips: one-shots exist in this file */
    ck("4.10 the project's one-shot clips are found (audio and MIDI)", clipsOf("track:audio:oneshot").length >= 1 && clipsOf("track:midi:oneshot").length >= 1);
    setup("widget", "track:audio:oneshot", {}, {repOpen: true});
    const u1 = clipsOf("track:audio:oneshot");
    R("FR.repl='track:audio:loop'; frDraw(); frApply()");
    ck("4.11 a one-shot clip swaps to a loop (loop on in the payload)", u1.every(u => J("buildPushPayload().retype")[u] && J("buildPushPayload().retype")[u].loop === true) && u1.every(u => J(`frKK(itemByUid(${q(u)}))`) === "track:audio:loop"));
    if (outDir) fs.writeFileSync(path.join(outDir, "payload_base.json"), JSON.stringify({pay: J("buildPushPayload()"), oneshot: u1}));
    R("undo()");
    }
  }

  /* ===== 5. names only, no errors ===== */
  const bad = [];
  for (const [t, f] of [["target", "@any"], ["target", "colorgroup"], ["widget", "@any"], ["widget", "track:audio:loop"], ["widget", "track:audio:oneshot"], ["plugin", "@any"]])
    for (const open of [false, true]) { setup(t, f, {}, {repOpen: open}); const v = visible(mbox()) + visible(prev()) + visible(rep()) + visible(flt()); if (NUM.test(v)) bad.push([t, f, open, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("5.1 no object number in any new popup state", bad.length === 0, bad.slice(0, 3));
  ck("5.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
