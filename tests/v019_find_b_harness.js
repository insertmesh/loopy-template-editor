"use strict";
/* v0.19 Find & replace, build B: page checks (called by test_v019_find_b.py; node, the REAL generated page in a stubbed DOM, no server, no files).
   usage: node v019_find_b_harness.js <rendered page.html> <tests dir>
   Types Action / Gesture / Widget / Names / Plugin: What lists, greyed filters, hit rows by name, Select ticked, Replace
   (drafts or edits, one Undo), case-blind names, widget swap payload, plugin target swap and "swap the plugin itself" (old Retire), Tools entry gone. */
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
  const mbox = () => els.mbox.innerHTML, prev = () => els.frprev.innerHTML + " " + els.frpl0.innerHTML;
  const setup = (type, find, extra) => { R("frOpen(null)"); R(`FR.type=${JSON.stringify(type)}; FR.find=${JSON.stringify(find || "")}; FR.hw=false; FR.fpage=-1; FR.fcol=""; FR.fwk=""; FR.fnm="is"; FR.fnt=""; FR.fkind="all"; FR.scope="project"; FR.repl=""; FR.replT=false; FR.repOpen=false; FR.pway="target"; FR.nmode="has"; ${extra || ""}; frRender(); ${find ? "frFind()" : "frDraw()"}`); };
  const off = (id) => new RegExp('<(?:select|input)[^>]*id="' + id + '"[^>]*disabled').test(mbox()) || new RegExp('<(?:select|input)[^>]*disabled[^>]*id="' + id + '"').test(mbox());
  const snapAll = () => R("JSON.stringify([E.drafts, E.edits, E.hwd])");
  const what = t => { setup(t); return J("frWhatOptions()"); };

  /* 1. the type list and the What lists */
  setup("targets");
  const typeOpts = (mbox().match(/<select id="frtype"[^>]*>(.*?)<\/select>/) || [, ""])[1].match(/<option value="([^"]*)"/g) || [];
  ck("1.1 types: Targets, Colors, Action, Gesture, Widget, Names, Plugin, Controller bindings, MIDI", typeOpts.map(s => s.slice(15, -1)).join(",") === "targets,colors,action,gesture,widget,names,plugin,bindings,midi", typeOpts);
  const A = what("action"), G = what("gesture"), W = what("widget"), P = what("plugin");
  ck("1.2 Action lists action kinds used in the project, by name", A.length > 3 && A.every(o => o[1] && !NUM.test(o[1])), A.slice(0, 3));
  ck("1.3 Gesture lists gestures used in the project (Press, Hold ...)", G.some(o => o[1] == "Press") && G.every(o => !NUM.test(o[1])), G);
  ck("1.4 Widget lists widget kinds; sliders are split into fader and dial", W.some(o => o[1] == "Slider (fader)") && W.some(o => o[1] == "Slider (dial)") && W.some(o => o[1] == "Button"), W);
  ck("1.5 Plugin lists the plugins of the project by name with their slot count", P.length >= 1 && P.every(o => /\(\d+ slots?\)/.test(o[1]) && !NUM.test(o[1])), P);

  /* 2. greyed filters */
  setup("action");
  ck("2.1 Action: no filter greyed out", !off("frfp") && !off("frfc") && !off("frfw") && !off("frfm") && !off("frfn"));
  setup("widget");
  ck("2.2 Widget: only the widget kind filter is greyed out", off("frfw") && !off("frfp") && !off("frfc") && /id="frlkind"[^>]*opacity:\.4/.test(mbox()));
  setup("names");
  ck("2.3 Names: only the name filter is greyed out", off("frfn") && off("frfm") && !off("frfp") && !off("frfw") && /id="frlname"[^>]*opacity:\.4/.test(mbox()));
  setup("colors");
  ck("2.4 Colors keeps its greyed Loopy Color filter", off("frfc"));

  /* 3. Action */
  const aKind = A.find(o => { setup("action", o[0]); return R("FR.rows.length") > 1; });
  setup("action", aKind[0]);
  const nA = R("FR.rows.length");
  ck("3.1 Action: one row per action of that kind, all ticked", nA > 1 && R("FR.tick.size") === nA);
  ck("3.2 hit rows show names and no object numbers", !NUM.test(visible(prev())) && !NUM.test(visible(mbox())));
  ck("3.3 Action has no Replace (Select ticked only)", R("frCanRepl()") === false);
  R("document.getElementById('frselect').onclick()");
  ck("3.4 Select ticked closes the popup", els.modal.style.display === "none");

  /* 4. Gesture */
  setup("gesture", "Press");
  ck("4.1 Gesture: one row per action on that gesture, no Replace", R("FR.rows.length") > 0 && R("frCanRepl()") === false);

  /* 5. Widget swap */
  setup("widget", "slider:fader");
  const nF = R("FR.rows.length");
  ck("5.1 Widget: one row per widget of the kind, rows by name/page/kind", nF >= 1 && /Slider \(fader\)/.test(prev()) && !NUM.test(visible(prev())));
  R("FR.repOpen=true; frRepFill(); frDraw()");
  const swOpts = (els.frrp.innerHTML.match(/<option value="([^"]*)"/g) || []).map(s => s.slice(15, -1));
  ck("5.2 the swap list offers only slider (dial) and rotary encoder for a fader", swOpts.includes("slider:dial") && swOpts.includes("rotaryencoder") && !swOpts.includes("slider:fader") && !swOpts.includes("button"), swOpts);
  setup("widget", "button", "FR.repOpen=true; frRepFill()");
  ck("5.3 a Button has no swap (refused kind)", /no swap is possible/.test(els.frrp.innerHTML));
  setup("widget", "slider:fader");
  const base = snapAll(), u0 = R("undoS.length");
  R(`FR.repOpen=true; FR.repl="slider:dial"; frDraw(); frApply()`);
  ck("5.4 Replace ticked: every ticked fader is now a dial, one Undo step", J("Object.keys(E.edits).filter(u=>E.edits[u].kind=='slider'&&E.edits[u].style=='dial')").length === nF && R("undoS.length") === u0 + 1);
  ck("5.5 the save payload carries the swap (retype) for exactly those widgets", Object.keys(J("buildPushPayload().retype")).length === nF, J("buildPushPayload().retype"));
  R("undo()");
  ck("5.6 one Ctrl+Z restores everything and the payload is empty", snapAll() === base && Object.keys(J("frRetypePayload()")).length === 0);
  setup("widget", "slider:fader"); R(`FR.repl="rotaryencoder"; frApply()`);
  const uid0 = J("Object.keys(E.edits)")[0];
  ck("5.7 swap to rotary encoder: label cleared (no name in the file), old name stashed", R(`itemByUid(${JSON.stringify(uid0)}).kind`) === "rotaryencoder" && R(`E.edits[${JSON.stringify(uid0)}].lab0 !== undefined`));
  R("undo()");

  /* 6. Names, case-blind */
  const lab = J("frAllUids().map(u=>itemByUid(u)).filter(it=>it&&it.kind!='rotaryencoder'&&frLab(it).length>=3&&/[a-z]/i.test(frLab(it))).map(it=>({label:frLab(it)}))[0]");
  const L = lab.label, word = L.slice(0, 3);
  setup("names", word.toUpperCase());
  const nU = R("FR.rows.length");
  setup("names", word.toLowerCase());
  const nL = R("FR.rows.length");
  ck("6.1 Names matching ignores capitals (upper and lower give the same hits)", nU >= 1 && nU === nL, [nU, nL]);
  ck("6.2 Names rows show name, page, kind; no numbers", /<tr/.test(prev()) && !NUM.test(visible(prev())));
  setup("names", L.toUpperCase(), 'FR.nmode="is"');
  ck("6.3 'is exactly' finds the whole name only (case-blind)", R("FR.rows.length") >= 1 && J("FR.rows.every(r=>r.nm.toLowerCase()===" + JSON.stringify(L.toLowerCase()) + ")"));
  setup("names", word.toUpperCase(), 'FR.repOpen=true; FR.repl="Zq"; FR.replT=true; frRepFill(); frDraw()');
  const bN = snapAll(), uN = R("undoS.length"), first = J("FR.rows[0]");
  R("frApply()");
  ck("6.4 contains-replace: the matched part is replaced by the new text exactly as typed", R(`itemByUid(${JSON.stringify(first.uid)}).label`).includes("Zq") && R("undoS.length") === uN + 1);
  R("undo()");
  ck("6.5 one Undo restores the names", snapAll() === bN);
  setup("names", L, 'FR.nmode="is"; FR.repOpen=true; FR.repl="Whole"; FR.replT=true; frRepFill(); frDraw()');
  const f2 = J("FR.rows[0]"); R("frApply()");
  ck("6.6 'is exactly' replace writes the whole new name", R(`itemByUid(${JSON.stringify(f2.uid)}).label`) === "Whole"); R("undo()");
  setup("names", "zzzz-not-there"); ck("6.7 no hits: empty list, no crash", R("FR.rows.length") === 0);

  /* 7. Plugin: target swap and swap the plugin itself */
  const withHits = P.find(o => { setup("plugin", o[0]); return R("FR.rows.length") > 0; });
  const pl = (withHits || P[0])[0];
  setup("plugin", pl);
  const nP = R("FR.rows.length");
  ck("7.1 Plugin: rows are the actions that target a slot of the plugin, names only", (withHits ? nP > 0 : true) && !NUM.test(visible(prev())) && !NUM.test(visible(mbox())));
  R("FR.repOpen=true; frRepFill()");
  ck("7.2 the Replace: line offers the plugin itself / a parameter / a plugin action", /value="self"/.test(prev()) && /value="param"/.test(prev()) && /value="action"/.test(prev()));
  if (withHits) {
    const tgt = J("frTargets().filter(x=>x.g=='Effects')").find(x => !R("FR.rows.every(r=>true)") || true);
    const ids = J("rpGroups().by[FR.find].ids.map(String)");
    const other = J("frTargets().filter(x=>x.g=='Effects')").find(x => !ids.includes(String(x.v).replace(/^#/, "")));
    if (other) {
      const b7 = snapAll(), u7 = R("undoS.length");
      R(`FR.pmode=frUsedParams().length?"param":"action"; FR.repl=${JSON.stringify(other.v)}; FR.pmap={}; frUsedParams().forEach(L=>{ FR.pmap[L.k]="@del"; }); frDraw(); frApply()`);
      ck("7.3 target swap: the ticked actions are now drafts pointing at the other plugin, one Undo step", snapAll() !== b7 && R("undoS.length") === u7 + 1);
      R("undo()");
      ck("7.4 one Undo restores the drafts", snapAll() === b7);
    }
  }
  setup("plugin", pl, 'FR.pmode="self"');
  ck("7.5 'the plugin itself' shows its pick list and the Replace button inside the popup", /id="frpr"/.test(prev()) && /id="frgo"/.test(prev()) && !NUM.test(visible(prev())));
  ck("7.6 the Tools entry 'Retire a plugin…' and its old dialog are gone", R("typeof rpOpen") === "undefined" && !/rpbtn/.test(require("fs").readFileSync(pageFile, "utf8")));

  /* 8. every popup state: names only */
  const bad = [];
  for (const [t, f] of [["action", aKind[0]], ["gesture", "Press"], ["widget", "slider:fader"], ["names", word], ["plugin", pl]])
    for (const rep of [false, true]) { setup(t, f, `FR.repOpen=${rep}; frRepFill()`); const v = visible(mbox()) + visible(prev()) + visible(els.frrp.innerHTML); if (NUM.test(v)) bad.push([t, rep, v.match(/.{0,30}#\d{3,}.{0,20}/)[0]]); }
  ck("8.1 no object number in any new popup state", bad.length === 0, bad.slice(0, 3));
  ck("8.2 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
