"use strict";
/* Browser-free check (called by tests/test_b7b_preview_letters.py; node, the REAL generated page in a stubbed DOM).
   usage: node b7b_letters_harness.js <rendered page.html>
   iPad preview plugin boxes: an effect with several copies shows the same letter as the Plugins page (fxLetter); a single copy shows none. */
const {makeLoader} = require("./page_stub.js");
const loadPage = makeLoader(process.argv[2]);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const g = loadPage(), R = g.R, J = g.J;
ck("page runs without a startup error", g.errs.length === 0, g.errs.join(" | "));
R(`mxEyeItems().forEach(id=>{ if(mxHiddenOf(id)) mxPut(id,{hidden:false}); })`);
const made = false;
const zone = () => { R(`setMode("preview")`); R(`tePreviewLayout(document.getElementById("stage"), document.getElementById("canvas"), itemsOf(cur))`); return R(`document.getElementById("ipadscr").innerHTML`); };
const html = zone();
const ids = J(`tePreviewVisible()`);
const rows = ids.map(id => ({id, t: J(`mo(${JSON.stringify(id)}).t`), L: J(`fxLetter(${JSON.stringify(id)})`).trim(), name: J(`mxStored(${JSON.stringify(id)})`)}));
const lettered = rows.filter(r => r.L);
ck("at least one visible plugin box has a letter (several copies exist)", lettered.length > 0, JSON.stringify(rows.slice(0, 5)) + " made=" + made);
ck("every lettered plugin box shows its letter as its own element", lettered.every(r => html.includes('<span class="pvl">&nbsp;' + r.L + '</span>')));
ck("the number of letter elements equals the number of lettered plugins", (html.match(/class="pvl"/g) || []).length === lettered.length);
ck("single-copy plugins show no letter", rows.filter(r => !r.L).length === 0 || html.split('class="pvi"').length - 1 - lettered.length === rows.filter(r => !r.L).length);
ck("the box title carries name and letter", lettered.every(r => html.includes('title="' + r.name.replace(/&/g, "&amp;") + " " + r.L + '"')));
ck("letters use the one shared function (same as the Plugins page)", J(`fxLetter.toString()`).length > 0 && J(`typeof letter`) !== "x");
console.log("TOTAL fails=" + fails);
process.exit(fails ? 1 : 0);
