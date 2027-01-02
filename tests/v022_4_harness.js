"use strict";
/* Page side of test_v022_4.py: pending changes an older version saved with the spelling "colour" still load.
   usage: node v022_4_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + q(extra).slice(0, 900)); }
R("mode='setup'");
const n0 = J("mxColours().length"), old = "Colour " + (n0 + 2);
const empty = R("JSON.stringify(E)");
R(`mxAddColour(null, null, true)`);
const gid = J("E.newColours[E.newColours.length-1].uid");
ck("a new color without a typed name is called Color N", J("E.newColours[E.newColours.length-1].name") === "Color " + (n0 + 1), J("E.newColours"));
R(`E.newColours[E.newColours.length-1].name = ${q(old)}; teAddClipOn(${q(gid)}, cur, true)`);
R(`(function(){ const a = E.added[E.added.length-1]; a.src = "new clip of colour ${old}"; a.notes = ["New clip (track) of colour ${old}, made in the editor."]; })()`);
const saved = R("JSON.stringify(E)");
R(`E = JSON.parse(${q(empty)})`);
R(`teSvApply(JSON.parse(${q(saved)}), "t", () => false, false, undefined, true)`);
ck("the pending color comes back with its old-spelled name", J("E.newColours.map(c=>c.name)").includes(old), J("E.newColours"));
ck("the pending clip of that color comes back", J(`E.added.some(a => String(a.gid) === String(${q(gid)}))`), J("E.added"));
ck("the Changes list builds with it", R("JSON.stringify(_changesV05())").includes(old), R("JSON.stringify(_changesV05())").slice(0, 600));
R(`mxAddColour(null, null, true)`);
ck("the next color does not reuse the number of an old-spelled one", J("E.newColours[E.newColours.length-1].name") === "Color " + (n0 + 3), J("E.newColours.map(c=>c.name)"));
