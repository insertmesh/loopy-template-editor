"use strict";
/* Page side of test_v022_3_options.py: every option of v022_3_options.json is chosen by its name and the stored value is read back.
   usage: node v022_3_options_harness.js <rendered page.html> <tests dir> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true});
const D = JSON.parse(fs.readFileSync(path.join(testsDir, "v022_3_options.json"), "utf8"));
let bad = 0;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + JSON.stringify(extra).slice(0, 900)); }
g.R(`globalThis.teTry = function(c){
  const [name, gest, option, shows, start, steps] = c, r = RA.find(x => x.name == name); if (!r) return {err: "no action " + name};
  const a = {act: fileId(r), rname: name, subj: "", t: "", p: clone(start), x: {}};
  if (option == "Name of the action") return {act: a.act};
  for (const [label, i, choice] of steps){
    const s = teOptFields(a, r, gest).specs.find(s => s.label === label); if (!s) return {err: "no field " + label};
    const ctl = s.ctl[i], html = teCtl(ctl), ty = (html.match(/data-ot="([^"]*)"/) || [])[1];
    let f = {value: choice};
    if (ty == "b"){ f = {checked: choice}; }
    else if (ctl.k == "sel"){ const o = ctl.opts.find(o => o[1] === choice); if (!o) return {err: label + " offers no " + choice + ": " + ctl.opts.map(o => o[1]).join("/")}; f = {value: o[0]}; }
    teOptWrite(a, ctl.key, ty, f);
  }
  return {p: a.p, x: a.x};
}`);
const near = (a, b) => typeof a == "number" && typeof b == "number" ? Math.abs(a - b) < 1e-6 : a && b && typeof a == "object" && typeof b == "object"
  ? Object.keys(a).length == Object.keys(b).length && Object.keys(a).every(k => near(a[k], b[k])) : a === b;
const groups = {};
D.cases.forEach(c => {
  const [name, , option, shows, , , p, x] = c, out = JSON.parse(g.R(`JSON.stringify(teTry(${JSON.stringify(c)}))`));
  let why = out.err || "";
  if (!why && option == "Name of the action" && out.act !== shows) why = "identifier " + out.act;
  if (!why && option != "Name of the action")
    [[p, out.p], [x, out.x]].forEach(([want, got]) => Object.keys(want).forEach(k => { if (want[k] === null ? k in got : !near(want[k], got[k])) why += k + " = " + JSON.stringify(got[k]) + " (want " + JSON.stringify(want[k]) + ") "; }));
  const G = groups[name] = groups[name] || []; if (why) G.push(option + " / " + shows + ": " + why);
});
for (const n in groups) ck(n + ": every option is offered and stores its value", !groups[n].length, groups[n].slice(0, 6));
for (const k in D.targets) ck("target " + k + " is stored as " + D.targets[k], g.R(`defaultSubj(${JSON.stringify(k)})`) === D.targets[k], g.R(`defaultSubj(${JSON.stringify(k)})`));
