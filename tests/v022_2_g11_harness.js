"use strict";
/* Page side of test_v022_2_g11_drafts_find.py: the two draft buttons' words and the start mode of the name fields in Find & replace.
   usage: node v022_2_g11_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true, fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = g.R, J = g.J, els = g.els, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + q(extra).slice(0, 900)); }
R("mode='setup'");

/* drafts */
R("teUpdateTopDf()");
ck("nothing waiting: the top button's tooltip is 'Nothing to discard'", R("document.getElementById('tecancel').title") === "Nothing to discard", R("document.getElementById('tecancel').title"));
R("commit(()=>{ E.newPages = E.newPages || []; teAddPage(); })");
R("teUpdateTopDf()");
ck("with edits waiting the tooltip says Discard", /^Discard the \d+ edit\(s\) that are not applied yet$/.test(R("document.getElementById('tecancel').title")), R("document.getElementById('tecancel').title"));
R("var P_ = document.createElement('div'); renderChanges(P_)");
const ch = R("P_.innerHTML");
ck("Changes tab: Discard not applied, Discard all, Copy list", />Discard not applied</.test(ch) && />Discard all</.test(ch) && />Copy list</.test(ch) && !/for Claude|Discard these/.test(ch), ch.slice(0, 600));

/* Find & replace */
const start = () => R("FR_LAST=null; frOpen(null)");
const set = (type, find) => R(`FR.type=${q(type)}; FR.find=${find === undefined ? "FR_ANY" : q(find)}; FR.f={}; FR.rows=[]; FR.tick=new Set(); frBndReset(true); frPrune(); frRender(); frFind()`);
const modes = () => J("(()=>{ const o = {}; ['wname','tname','par','apar','pname','act2','gsel'].forEach(k=>o[k] = frMode(k)); return o; })()");
start();
ck("names and parameters start on contains, action and gesture on is exactly", q(modes()) === q({wname: "has", tname: "has", par: "has", apar: "has", pname: "has", act2: "is", gsel: "is"}), modes());
const sel = (html, k) => { const m = html.match(new RegExp('<select data-frm="' + k + '"[^>]*>(.*?)</select>')); const s = m && m[1].match(/<option value="([^"]*)" selected/); return s ? s[1] : null; };
const shown = () => String(els.mbox.innerHTML) + String(els.frwhatbox.innerHTML) + String(els.frfilters2.innerHTML);
set("widget");
ck("Widget / clip: the Name field starts on contains and is a text box", sel(String(els.frwhatbox.innerHTML), "wname") === "has" && /data-frt="wname"/.test(String(els.frwhatbox.innerHTML)), String(els.frwhatbox.innerHTML).slice(0, 500));
set("plugin");
ck("Plugin: starts on contains", sel(String(els.frwhatbox.innerHTML), "pname") === "has", String(els.frwhatbox.innerHTML).slice(0, 500));
set("action");
ck("Action: the action list stays on is exactly", sel(String(els.frwhatbox.innerHTML), "act2") === "is", String(els.frwhatbox.innerHTML).slice(0, 500));
set("gesture");
ck("Gesture: the gesture list stays on is exactly", sel(String(els.frwhatbox.innerHTML), "gsel") === "is");
set("target");
ck("Target: the Where fields Widget name and Parameter start on contains", sel(String(els.frfilters2.innerHTML), "wname") === "has", String(els.frfilters2.innerHTML).slice(0, 600));
const name = J("frItems().map(frLab).filter(x=>x.length>3)[0]");
set("widget");
R(`frNF("wname").t = ${q(name.slice(1, 3).toUpperCase())}; frFind()`);
ck("a part of a widget name finds it", J("frShown().length") > 0 && J(`frShown().every(x=>frLab(itemByUid(x.r.uid)).toLowerCase().includes(${q(name.slice(1, 3).toLowerCase())}))`), [name, J("frShown().length")]);
R("frSetMode('wname', 'is')");
set("plugin"); set("widget");
ck("a mode the user picked stays after the Type changes", sel(String(els.frwhatbox.innerHTML), "wname") === "is");
ck("... the other fields keep their own start", R("frMode('tname')") === "has");
start(); R("FR_LAST=null; frOpen(null)");
ck("a fresh window starts on contains again", R("frMode('wname')") === "has");
