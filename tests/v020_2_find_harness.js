"use strict";
/* v0.20 build 2 Find & replace (called by test_v020_2_find.py; node, the REAL generated page of Editor_Base in a stubbed DOM).
   usage: node v020_2_find_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (typeof extra === "string" ? extra : JSON.stringify(extra || null)).slice(0, 300))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const opts = h => [...String(h).matchAll(/<option value="([^"]*)"/g)].map(m => m[1].replace(/^fx:/, ""));   // v0.20.008: effects are offered as "fx:<plugin>"

/* ---- the test data: actions on Editor_Base's own widgets ---- */
const act = (name, subj, par) => ({act: name, subj: subj, p: par === undefined ? {} : {Parameter: par}, t: "Immediately"});
const widgets = J("frAllUids().filter(u=>['button','slider'].includes(itemByUid(u).kind)).slice(0,3)");
const [w1, w2, w3] = widgets;
const put = (uid, list) => R(`E.drafts=E.drafts||{}; E.drafts[${q(uid)}]=${q(list)};`);
const acts = uid => J(`(draftOf(${q(uid)})||[]).reduce((l,b)=>l.concat(b.a.map(a=>[b.g,a.act,a.subj,(a.p||{}).Parameter===undefined?null:a.p.Parameter])),[])`);
const id = (list, name) => J(`${list}.find(x=>x.name===${q(name)}).id`);
const eqA = "#" + id("RT.effects", "ParametricEq A"), eqB = "#" + id("RT.effects", "ParametricEq B"), tone = "#" + id("RT.effects", "Tonebridge");
const synA = "#" + id("RT.sources", "DrumComputer"), synB = "#" + id("RT.sources", "King of VHS");
const [colA, colB] = J("RT.colors.map(c=>'Group #'+c.id)"), bus = "#" + J("RT.buses[0].id");
const reset = () => {
  R("E.drafts={}; E.edits={}; E.actions={};");
  put(w1, [{b: null, g: "Press", a: [act("Adjust Effect Parameter", eqA + ":Gain")]}]);
  put(w2, [{b: null, g: "Press", a: [act("Adjust Effect Parameter", eqA + ":Gain"), act("Audio Source Parameter", synA, "Send 1")]}]);
  put(w3, [{b: null, g: "Value", a: [act("Group Parameter", colA + ":AUDIO", "Volume")]}]);
};
/* a search as the popup holds it; `only` = a target string: just the rows that name it stay ticked */
const open = (type, find, extra, only) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${q(type)}, find:${q(find || "@any")}, f:{}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:true, aopt:"", aval:"", oval:null}); frNewValue(); frBndReset(true); frRender(); frFind(); ${extra || ""}`);
  if (only) R(`FR.tick = new Set(frShown().filter(x=>String(x.r.old).split(",").some(t=>t.indexOf(${q(only)})===0)).map(x=>x.i)); frDraw()`); };
const pick = v => R(`FR.repl=${q(v)}; FR.pmap={}; FR.addOk=true; frDraw()`);
// v0.20.008: a plugin replaces a plugin; each action goes to the copy on its own strip (added there when the box is ticked)
const fxKey = ref => J(`frPlugGroups().all.find(g=>g.ids.includes(${q(ref.slice(1))})).key`);
const isFxOf = (subj, ref, par) => R(`(m=>!!m && m[1]!==${q(ref.slice(1))} && m[2]===${q(par)} && !!mo(m[1]) && mo(m[1]).name===mo(${q(ref.slice(1))}).name)(${q(subj)}.match(/^#(\\w+):(.*)$/))`);
const panel = () => String(els.frrp.innerHTML);
const goOff = () => !/id="frgo"/.test(panel()) || els.frgo.disabled === true;
const prev = () => String(els.frprev.innerHTML), heads = () => [...prev().matchAll(/<th [^>]*>([^<]*)<\/th>/g)].map(m => m[1]);
const cells = () => { const r = prev().match(/<tbody[^>]*>(<tr[\s\S]*?<\/tr>)/); return r ? (r[1].match(/<td/g) || []).length : -1; };
const newCells = () => [...prev().matchAll(/<td data-frnew[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]).filter(Boolean);

try {
  ck("0 the page starts without errors and has the widgets", pg.errs.length === 0 && widgets.length === 3, pg.errs);
  R("mode='setup'"); reset();

  /* A: TE-126 */
  open("target", "effect", "", eqA);
  ck("A1 the What list keeps Any", /value="@any"/.test(els.mbox.innerHTML));
  ck("A2 Target effect: Replace with has no Any", opts(panel()).length > 1 && !opts(panel()).includes("@any"), opts(panel()));
  open("target", "colorgroup", "", colA);
  ck("A3 Target Color group: Replace with has no Any", opts(panel()).includes(colB) && !opts(panel()).includes("@any"), opts(panel()));
  open("target", "effect", "", eqA); pick("@any"); const before = R("JSON.stringify(E.drafts)"); R("frApply()");
  ck("A4 applying Any is refused", goOff() && R("JSON.stringify(E.drafts)") === before);

  /* TE-127 */
  open("target", "effect", "", eqA);
  const o = opts(panel()).filter(Boolean);
  const toneFx = "fx:" + fxKey(tone);
  ck("A5 an effect parameter action is offered effects only", o.includes(fxKey(tone)) && !o.includes(bus) && !o.includes(colA) && !o.includes(synA), o);
  pick(toneFx);
  ck("A8 an unmatched parameter keeps Replace off and says why", goOff() && /pick a parameter/.test(prev()) && /pick one/.test(panel()) && /data-frl="subj\|gain"/.test(panel()), panel());
  R(`FR.pmap={"subj|gain":"output_gain"}; frDraw()`);
  ck("A9 ... picking one turns it on", !goOff());
  R("frApply()");
  ck("A10 the picked parameter is written, on every ticked action", isFxOf(acts(w1)[0][2], tone, "output_gain") || /:output_gain$/.test(acts(w1)[0][2]) && /:output_gain$/.test(acts(w2)[0][2]) && acts(w2)[1][2] === synA, [acts(w1), acts(w2)]);
  R("undo()");
  ck("A11 one undo takes it back", acts(w1)[0][2] === eqA + ":Gain" && acts(w2)[0][2] === eqA + ":Gain", acts(w1));
  open("target", "effect", "", eqA); pick(toneFx); R(`FR.pmap={"subj|gain":FR_DEL}; frDraw(); frApply()`);
  ck("A12 'delete these actions' removes only those actions", acts(w1).length === 0 && acts(w2).length === 1 && acts(w2)[0][1] === "Audio Source Parameter", [acts(w1), acts(w2)]);
  reset(); open("target", "send", "", synA);   // its stored parameter is a send: the new target is another bus
  const sb = opts(panel()).filter(Boolean);
  ck("A13 a send is offered the other buses", sb.length > 0 && sb.every(v => /^bus:/.test(v)), sb);
  const gainRow = () => put(w2, [{b: null, g: "Press", a: [act("Audio Source Parameter", synA, "Gain")]}]);
  reset(); gainRow(); open("target", "instrument", "", synA);
  const s = opts(panel()).filter(Boolean);
  ck("A13b a source parameter action is offered sources only", s.includes(synB) && !s.includes(bus) && !s.includes(eqA), s);
  pick(synB); R("frApply()");
  ck("A14 a stored parameter goes over to the same kind of target", acts(w2)[0][2] === synB && acts(w2)[0][3] === "Gain", acts(w2));
  reset(); open("target", "colorgroup", "", colA); pick(colB); R("frApply()");
  ck("A15 a Color replace keeps the audio part and the parameter", acts(w3)[0][2] === colB + ":AUDIO" && acts(w3)[0][3] === "Volume", acts(w3));

  /* Fix all and the delete question use the same picker */
  reset(); put(w1, [{b: null, g: "Press", a: [act("Adjust Effect Parameter", "#99999:Gain")]}]);
  R(`probPageOnly=false; fixAllOpen("ghost", "99999"); FX.mode="replace"; fxDraw()`);
  const f = opts(els.mbox.innerHTML).filter(Boolean);
  ck("A16 Fix all offers only what fits, without Any", f.includes(eqB) && !f.includes(bus) && !f.includes("@any"), f);
  const fit = J(`(()=>{ const f = iuFit([{a:${q(act("Audio Source Parameter", synA, "Send 1"))}, t:{type:"subj", id:${q(synA.slice(1))}}}]); return [f(${q(synB)}), f(${q(bus)}), f("@any")]; })()`);
  ck("A17 the delete question offers only what fits", fit[0] === true && fit[1] === false && fit[2] === false, fit);

  /* TE-128: several widgets selected */
  reset();
  const group = () => `spGroups([${q(w1)},${q(w2)}].map(itemByUid), (mSelG="Press"))[0]`;
  ck("A18 the multi panel lists the effects for a parameter action", J(`spTargetChoices(${group()}).list.map(x=>x[0])`).includes(tone));
  R(`spSetTarget(${group()}, ${q(eqB)})`);
  ck("A19 the same parameter is kept on the new effect", acts(w1)[0][2] === eqB + ":Gain" && acts(w2)[0][2] === eqB + ":Gain", acts(w1));
  reset();
  const set = R(`spSetTarget(${group()}, ${q(tone)})`);
  ck("A20 an unknown parameter is asked for, nothing changes", set === false && acts(w1)[0][2] === eqA + ":Gain" && /data-mpar="gain"/.test(R(`spParAsk(${group()})`)));
  R(`spSetTarget(${group()}, ${q(tone)}, {gain:"output_gain"})`);
  ck("A21 ... and then written", acts(w1)[0][2] === tone + ":output_gain" && acts(w2)[0][2] === tone + ":output_gain" && R(`spParAsk(${group()})`) === "", acts(w1));
  /* B: headers, greyed Replace */
  const hidden = () => els.frrepl.style.display === "none" && els.frrp.style.display === "none";
  reset(); open("target", "effect", "FR.repOpen=false; frDraw()", eqA);
  ck("B1 the result list: a header per shown column (New once a target is picked)", heads().join("|") === "|Found|Where|Now" && cells() === heads().length && (R("FR.repOpen=true"), pick(toneFx), heads().join("|") === "|Found|Where|Now|New" && cells() === 5), [heads(), cells()]);
  ck("B2 the header stays while scrolling; no 'applied' tag", /position:sticky;top:0/.test(prev()) && !/>applied</.test(prev()));
  ck("B3 a replaceable value keeps Replace", !hidden() && /id="frpr"/.test(panel()));
  open("gesture");
  ck("B4 Gesture: another gesture is offered, Select ticked stays", !hidden() && /id="frpr"/.test(panel()) && /id="frselect"/.test(els.mbox.innerHTML), panel());
  open("widget", "@any", `FR.f={wname:{m:"not", t:"Te"}}; frFind()`);
  ck("B5 name 'does not contain': no rename offered", R("frLevel()") === "kind" && !/id="frnew"/.test(panel()));
  open("widget", "slider:fader", "FR.repOpen=false; frDraw()");
  ck("B6 widget rows: their headers", heads().join("|") === "|Found|Where|Now" && cells() === 4 && els.frrepl.style.display !== "none", [heads(), cells()]);
  open("target", "effect", "", eqA); R("frSelectTicked()");
  ck("B7 Select ticked closes the popup with the widgets selected", [w1, w2].every(u => J("[...sel]").includes(u)) && !J("[...sel]").includes(w3) && els.modal.style.display === "none", J("[...sel]"));

  /* TE-111 */
  reset(); open("target", "colorgroup", "", colA);
  const hex = J("RT.colors.map(c=>c.color)");
  ck("B8 a found Color has its square", prev().includes('background:' + hex[0]), prev().slice(-600));

  /* the strip an effect sits on */
  const shown = () => J("frShown().length");
  const filterOpts = k => opts((String(els.frfilters2.innerHTML).match(new RegExp('<select data-frf="' + k + '"[\\s\\S]*?</select>')) || [""])[0]);
  reset(); open("target", "effect");
  const all = shown(), strips = filterOpts("tstrip").filter(Boolean);
  ck("B9 Target strip lists only the strips the found effects sit on", strips.length >= 1 && strips.every(n => J("mxOrder().map(mxName)").includes(n)), strips);
  const per = strips.map(n => { R(`FR.f={tstrip:${q(n)}}; frFind()`); return [shown(), J(`frShown().every(x=>x.r.m.every(t=>t.strips.some(s=>mxName(s)==${q(n)})))`)]; });
  ck("B10 ... and filters by it", per.every(x => x[0] >= 1 && x[0] <= all && x[1]), [all, per]);

  /* TE-131 */
  reset(); open("target");
  ck("B15 Gesture offers Any and the gestures of the results", filterOpts("ges").slice().sort().join("|") === [""].concat(J("[...new Set(frShown().map(x=>gLabel(itemByUid(x.r.uid), String(x.r.g).split('#')[0])))]")).sort().join("|") && filterOpts("ges")[0] === "", filterOpts("ges"));
  const nPress = J("frShown().filter(x=>String(x.r.g).split('#')[0]=='Press').length");
  R(`FR.f={ges:"Press"}; frFind()`); ck("B16 ... and filters by it", shown() === nPress && nPress >= 3, [shown(), nPress]);
  R(`FR.f={ges:"Press", wpage:"0"}; frFind()`); ck("B17 ... together with the page filter", shown() <= nPress && J("frShown().every(x=>itemByUid(x.r.uid).page==0)"), shown());
  R(`FR.f={ges:"Press"}; frFind()`); const uids = [...new Set(J("frShown().map(x=>x.r.uid)"))];
  R("frSelectTicked()"); ck("B18 ... Select ticked takes the shown ones", J("[...sel]").sort().join() === uids.sort().join(), J("[...sel]"));
  open("gesture"); ck("B19 Type Gesture: the gesture is the What, not a filter", !/data-frf="ges"/.test(String(els.frfilters2.innerHTML)));

  /* TE-113 and the bindings headers: bindings made here */
  R(`HW.length=0; [["P one","b0100a",${q(colA)}],["P one","b0100b",${q(eqB)}],["P two","b0100c",${q(bus)}]].forEach((x,i)=>HW.push({prof:x[0], dev:"Test pad", device:"Test pad", i:i, trig:x[1], acts:[{id:"Group Parameter", j:0, subj:x[2], params:{}}]}))`);
  const bnd = () => open("bindings", "Test pad", "FR.repOpen=false; frDraw()");
  bnd();
  ck("B20 bindings: the same result list as the other types", heads().join("|") === "|Found|Where|Now" && cells() === 4 && /id="frsent"/.test(prev()), [heads(), cells()]);
  ck("B21 the Color a binding drives has its square", prev().includes('background:' + hex[0]));
  ck("B22 Profile offers Any and each profile", opts(els.mbox.innerHTML.split('id="frfpr"')[1].split("</select>")[0]).join("|") === "|P one|P two");
  R(`FR.bprof="P two"; frFind()`); ck("B23 ... and filters by it", shown() === 1);
  R(`FR.bprof=""; FR.fst="input"; frFind()`); ck("B24 Target strip filters bindings by where the effect sits", shown() === (R(`fxOwners(${q(eqB.slice(1))}).some(o=>mo(o[0]).t=="HardwareAudioSource")`) ? 1 : 0), shown());
  R(`FR.fst=""; frFind(); FR.repOpen=true; FR.rch="3"; frRepFill(); frDraw()`);
  ck("B25 with Replace open the New column is there", heads().join("|") === "|Found|Where|Now|New" && cells() === 5 && newCells().length === 3, [heads(), cells(), newCells()]);
  ck("B26 Controller bindings keep Replace", !hidden() && /id="frgo"/.test(panel()));
} catch (e) { console.log("FAIL harness ran to its end: " + e.stack); fails++; }
process.exit(fails ? 1 : 0);
