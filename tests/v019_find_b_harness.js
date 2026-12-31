"use strict";
/* v0.19 Find & replace, build B: page checks (called by test_v019_find_b.py; node, the REAL generated page in a stubbed DOM, no server, no files).
   usage: node v019_find_b_harness.js <rendered page.html> <tests dir>
   Types Action / Gesture / Widget / clip / Plugin: What lists, hit rows by name, Select ticked, Replace
   (drafts or edits, one Undo), case-blind names, widget swap payload, names, "the plugin itself" (old Retire), Tools entry gone. */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 300)))); if (!cond) fails++; };
const NUM = /#\d{3,}(?![0-9a-fA-F])/;
const visible = h => { const t = []; String(h).replace(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g, (m, a) => { t.push(a); return m; }); t.push(String(h).replace(/<[^>]*>/g, " ")); return t.join(" \n "); };

try {
  ck("0.1 the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");
  const mbox = () => els.mbox.innerHTML + " " + String(els.frfilters2 ? els.frfilters2.innerHTML : ""), prev = () => String(els.frprev.innerHTML), rep = () => String(els.frrp.innerHTML);
  const setup = (type, find, f, more) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${JSON.stringify(type)}, find:${JSON.stringify(find === undefined ? "@any" : find)}, f:${JSON.stringify(f || {})}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:false, aopt:"", aval:"", oval:null}, ${JSON.stringify(more || {})}); frNewValue(); frRender(); frFind()`); };
  const snapAll = () => R("JSON.stringify([E.drafts, E.edits, E.hwd])");
  const KEY = {action: "act2", gesture: "gsel", plugin: "pname"};   // v0.20.008: these are levels of the What picker, by name
  const whatList = t => { setup(t); if (KEY[t]) return J(`frSuggest("${KEY[t]}")`).map(n => [n, n]);
    return [...String(els.mbox.innerHTML.match(/<select id="frwhat"[^>]*>(.*?)<\/select>/)[1]).matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]).filter(o => o[0] !== "@any" && o[0] !== ""); };
  const named = (t, n, more) => setup(t, "@any", {[KEY[t]]: {m: "is", t: n}}, more);
  const nShown = () => R("frShown().length");

  /* 1. the type list and the What lists */
  setup("target");
  const typeOpts = (els.mbox.innerHTML.match(/<select id="frtype"[^>]*>(.*?)<\/select>/) || [, ""])[1].match(/<option value="([^"]*)"/g) || [];
  ck("1.1 types: Widget / clip, Plugin, Target, Action, Gesture, Controller bindings, MIDI", typeOpts.map(s => s.slice(15, -1)).join(",") === "widget,plugin,target,action,gesture,bindings,midi", typeOpts);
  const A = whatList("action"), G = whatList("gesture"), W = whatList("widget"), P = whatList("plugin");
  ck("1.2 Action lists action kinds used in the project, by name", A.length > 3 && A.every(o => o[1] && !NUM.test(o[1])), A.slice(0, 3));
  ck("1.3 Gesture lists gestures used in the project (Press, Hold ...)", G.some(o => o[1] == "Press") && G.every(o => !NUM.test(o[1])), G);
  ck("1.4 Widget / clip lists widget kinds; sliders are split into fader and dial", ["Slider (fader)", "Slider (dial)", "Button"].every(n => W.some(o => o[1].indexOf(n + " (") === 0 || o[1] == n)), W);
  ck("1.5 Plugin lists the plugins of the project by name", P.length >= 1 && P.every(o => o[1] && !NUM.test(o[1])), P);

  /* 3. Action */
  const aKind = A.find(o => { named("action", o[0]); return nShown() > 1; });
  named("action", aKind[0]);
  const nA = nShown();
  ck("3.1 Action: one row per action of that kind, all ticked", nA > 1 && R("FR.tick.size") === nA);
  ck("3.2 hit rows show names and no object numbers", !NUM.test(visible(prev())) && !NUM.test(visible(mbox())));
  ck("3.3 a picked action is replaced by another action", R("frLevel()") === "action" && R("frHasRepl()") === true);
  R("document.getElementById('frselect').onclick()");
  ck("3.4 Select ticked closes the popup", els.modal.style.display === "none");

  /* 4. Gesture */
  named("gesture", "Press", {repOpen: true});
  ck("4.1 Gesture: one row per widget and gesture, replaced by another gesture", nShown() > 0 && R("frHasRepl()") === true && /id="frpr"/.test(rep()));

  /* 5. Widget swap */
  setup("widget", "slider:fader", {}, {repOpen: true});
  const nF = nShown();
  ck("5.1 Widget / clip: one row per widget of the kind, rows by name/page/kind", nF >= 1 && /Slider \(fader\)/.test(prev()) && !NUM.test(visible(prev())));
  const swOpts = (rep().match(/<option value="([^"]*)"/g) || []).map(s => s.slice(15, -1));
  ck("5.2 the swap list offers every other kind, clips too", ["slider:dial", "rotaryencoder", "button", "buttongrid", "steppeddial", "xypad", "clipslicer", "text", "track:audio:loop", "track:midi:oneshot"].every(k => swOpts.includes(k)) && !swOpts.includes("slider:fader"), swOpts);
  setup("widget", "button", {}, {repOpen: true});
  ck("5.3 a Button can become any other kind", ["slider:fader", "xypad", "track:audio:loop"].every(k => rep().includes('<option value="' + k + '"')) && !rep().includes('<option value="button"'));
  setup("widget", "slider:fader", {}, {repOpen: true});
  const base = snapAll(), u0 = R("undoS.length");
  R(`FR.repl="slider:dial"; frDraw(); frApply()`);
  ck("5.4 Replace ticked: every ticked fader is now a dial, one Undo step", J("Object.keys(E.edits).filter(u=>E.edits[u].kind=='slider'&&E.edits[u].style=='dial')").length === nF && R("undoS.length") === u0 + 1);
  ck("5.5 the save payload carries the swap (retype) for exactly those widgets", Object.keys(J("buildPushPayload().retype")).length === nF, J("buildPushPayload().retype"));
  R("undo()");
  ck("5.6 one Ctrl+Z restores everything and the payload is empty", snapAll() === base && Object.keys(J("frRetypePayload()")).length === 0);
  setup("widget", "slider:fader", {}, {repOpen: true}); R(`FR.repl="rotaryencoder"; frDraw(); frApply()`);
  const uid0 = J("Object.keys(E.edits)")[0];
  ck("5.7 swap to rotary encoder: label cleared (no name in the file), old name stashed", R(`itemByUid(${JSON.stringify(uid0)}).kind`) === "rotaryencoder" && R(`E.edits[${JSON.stringify(uid0)}].lab0 !== undefined`));
  R("undo()");

  /* 6. names (Widget / clip: the Widget name filter and Replace "name"), case-blind */
  const L = J("frAllUids().map(u=>itemByUid(u)).filter(it=>it&&it.kind!='rotaryencoder'&&frLab(it).length>=3&&/[a-z]/i.test(frLab(it))).map(it=>frLab(it))[0]"), word = L.slice(0, 3);
  const byName = (m, t, more) => setup("widget", "@any", {wname: {m: m, t: t}}, more);
  byName("has", word.toUpperCase()); const nU = nShown();
  byName("has", word.toLowerCase()); const nL = nShown();
  ck("6.1 name matching ignores capitals (upper and lower give the same hits)", nU >= 1 && nU === nL, [nU, nL]);
  ck("6.2 the rows show name, page, kind; no numbers", /<tr/.test(prev()) && !NUM.test(visible(prev())));
  byName("is", L.toUpperCase());
  ck("6.3 'is exactly' finds the whole name only (case-blind)", nShown() >= 1 && J("frShown().every(x=>frLab(itemByUid(x.r.uid)).toLowerCase()===" + JSON.stringify(L.toLowerCase()) + ")"));
  const asName = {repOpen: true};                                       // a new name is typed once a kind is picked as What
  const byKind = (m, t) => setup("widget", "button", {wname: {m: m, t: t}}, asName);
  const Lb = J("frAllUids().map(u=>itemByUid(u)).filter(it=>it&&it.kind=='button'&&frLab(it).length>=3&&/[a-z]/i.test(frLab(it))).map(it=>frLab(it))[0]"), wordB = Lb.slice(0, 3);
  byKind("has", wordB.toUpperCase());
  const bN = snapAll(), uN = R("undoS.length"), first = J("frShown()[0].r.uid");
  R("FR.repl='Zq'; frDraw(); frApply()");
  ck("6.4 contains-replace: the matched part is replaced by the new text exactly as typed", R(`itemByUid(${JSON.stringify(first)}).label`).includes("Zq") && R("undoS.length") === uN + 1);
  R("undo()");
  ck("6.5 one Undo restores the names", snapAll() === bN);
  byKind("is", Lb);
  const f2 = J("frShown()[0].r.uid"); R("FR.repl='Whole'; frDraw(); frApply()");
  ck("6.6 'is exactly' replace writes the whole new name", R(`itemByUid(${JSON.stringify(f2)}).label`) === "Whole"); R("undo()");
  byName("is", "zzzz-not-there"); ck("6.7 no hits: empty list, no crash", nShown() === 0);

  /* 7. Plugin: the plugin itself; Target: an effect as target */
  setup("plugin", "@any", {}, {repOpen: true});
  ck("7.1 Plugin: one row per copy of a plugin, names only", nShown() > 0 && J("frShown().every(x=>x.r.plug)") && !NUM.test(visible(prev())) && !NUM.test(visible(mbox())));
  const pl = P.find(o => { named("plugin", o[0], {repOpen: true}); return nShown() > 0 && /id="frpr"/.test(rep()); });
  ck("7.5 'the plugin itself' shows its pick list and the Replace button inside the popup", !!pl && /id="frpr"/.test(rep()) && /id="frgo"/.test(rep()) && !NUM.test(visible(rep())), P);
  setup("target", "effect", {}, {repOpen: true});
  if (nShown() > 0){
    ck("7.2 Target effect: replaced by another effect", R("frLevel()") === "target" && /id="frpr"/.test(rep()) && /value="fx:/.test(rep()), rep().slice(0, 300));
  }
  ck("7.6 the Tools entry 'Retire a plugin…' and its old dialog are gone", R("typeof rpOpen") === "undefined" && !/rpbtn/.test(require("fs").readFileSync(pageFile, "utf8")));

  /* 8. every popup state: names only */
  const bad = [];
  for (const [t, f] of [["action", "@any"], ["gesture", "@any"], ["widget", "slider:fader"], ["widget", "@any"], ["plugin", "@any"], ["target", "effect"]])
    for (const open of [false, true]) { setup(t, f, {}, {repOpen: open}); const v = visible(mbox()) + visible(prev()) + visible(rep()); if (NUM.test(v)) bad.push([t, open, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("8.1 no object number in any popup state", bad.length === 0, bad.slice(0, 3));
  ck("8.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
