"use strict";
/* Browser-free check of the "Switch Control Profile" fields (called by test_switch_profile.py; node, stubbed page, made-up profile names).
   usage: node switch_profile_harness.js <lib dir> <generated page template.html> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, pageFile] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const ctx = vm.createContext({console, JSON, Object, Array, Set, Math, String, Number});
vm.runInContext(`
const esc = s => String(s==null?"":s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function opt(v, label, cur){ return '<option value="'+esc(v)+'" '+(v==cur?"selected":"")+'>'+esc(label)+'</option>'; }
let RT = {profiles: ["01-Clips", "04-Synths", "FX-Pads", "PR Bass"]};
const teSIsAdjust = () => false;
let OTYPE = {}; const mo = () => null; const sendLabel = () => "";
`, ctx);
vm.runInContext("function commit(fn){ fn(); }", ctx);   // the page script defines it before this file
vm.runInContext(fs.readFileSync(path.join(libDir, "action_options_page.js"), "utf8"), ctx, {filename: "action_options_page.js"});
const F = e => vm.runInContext(e, ctx);
const act = (subj, p) => JSON.stringify({act: "Switch Control Profile", subj, t: "Sequential", p});
const run = (a, patch) => F(`(()=>{ const a=${a}; teProfSet(a, ${JSON.stringify(patch)}); return a; })()`);

/* reading */
let s = F(`teProfState(${act("04-Synths", {List: ["04-Synths", "PR Bass"]})})`);
ck("reads Subject = target and the List without the target = the ticked ones", s.to === "04-Synths" && s.has === true && s.off.join() === "PR Bass", JSON.stringify(s));
s = F(`teProfState(${act("04-Synths", {Context: 1})})`);
ck("an action without a List: has = false, nothing ticked", s.has === false && s.off.length === 0);
/* writing */
let a = run(act("04-Synths", {List: ["04-Synths", "PR Bass"], Context: 1, Action: 2}), {to: "01-Clips"});
ck("changing the target keeps the ticked ones and puts the new target into the List (sorted)", a.subj === "01-Clips" && a.p.List.join() === "01-Clips,PR Bass", JSON.stringify(a));
ck("... the old target is not in the List any more (it was only there as the target)", a.p.List.indexOf("04-Synths") < 0);
ck("... Context and Action stay as they were", a.p.Context === 1 && a.p.Action === 2 && Object.keys(a.p).join() === "List,Context,Action", Object.keys(a.p).join());
a = run(act("04-Synths", {List: ["04-Synths", "PR Bass"]}), {off: ["PR Bass", "FX-Pads"]});
ck("ticking another profile changes only the List; the target stays; sorted by name", a.subj === "04-Synths" && a.p.List.join() === "04-Synths,FX-Pads,PR Bass", JSON.stringify(a));
a = run(act("04-Synths", {List: ["04-Synths", "PR Bass"]}), {off: []});
ck("unticking everything leaves the target alone in the List", a.p.List.join() === "04-Synths" && a.subj === "04-Synths");
a = run(act("04-Synths", {Context: 1}), {to: "01-Clips"});
ck("an action without a List keeps having none when only the target changes", a.subj === "01-Clips" && !("List" in a.p) && a.p.Context === 1, JSON.stringify(a));
a = run(act("04-Synths", {Context: 1}), {off: []});
ck("... and none when nothing is ticked", !("List" in a.p));
a = run(act("04-Synths", {Context: 1}), {off: ["PR Bass"]});
ck("... until something is ticked: then List = ticked + target", a.p.List.join() === "04-Synths,PR Bass" && a.p.Context === 1, JSON.stringify(a));
a = run(act("04-Synths", {List: ["04-Synths", "FX-Pads"]}), {off: F(`teProfAll(${act("04-Synths", {List: ["04-Synths", "FX-Pads"]})})`)});
ck("Select all: every project profile (the target included once), sorted", a.p.List.join() === "01-Clips,04-Synths,FX-Pads,PR Bass", JSON.stringify(a.p));
a = run(act("04-Synths", {List: ["04-Synths", "FX-Pads"]}), {off: []});
ck("Select none: only the target", a.p.List.join() === "04-Synths");
a = run(act("04-Synths", {List: ["04-Synths", "Old name"]}), {to: "FX-Pads"});
ck("a name that is not in the project stays ticked when the target changes", a.p.List.join() === "FX-Pads,Old name", JSON.stringify(a.p));
a = run(act("", {}), {to: "01-Clips"});
ck("a new action: choosing a target does not invent a List", a.subj === "01-Clips" && !("List" in a.p));
/* the fields on the card */
let h = F(`teProfHtml(${act("04-Synths", {List: ["04-Synths", "PR Bass"]})}, "k1")`);
ck("Switch to: a dropdown with exactly the project profiles", (h.match(/<select data-pto>[\s\S]*?<\/select>/)[0].match(/<option /g) || []).length === 4 && /<option value="04-Synths" selected>/.test(h));
ck("Switch off: a dropdown with tick boxes for the other 3 profiles, Select all / Select none", (h.match(/data-poff="/g) || []).length === 3 && /data-poffall="1"/.test(h) && /data-poffall="0"/.test(h) && /<details class="pdrop"/.test(h));
ck("the target is in the list as 'stays on', ticked, not tickable", /<input type="checkbox" disabled checked>04-Synths<span>stays on<\/span>/.test(h), h);
ck("the ticked profile is checked, the others are not", /data-poff="PR Bass" checked/.test(h) && /data-poff="FX-Pads" >/.test(h));
ck("the closed list names what is ticked", /<summary>PR Bass<\/summary>/.test(h) && !/ open>/.test(h.replace(/data-pdet="k1"/, "")));
F(`teProfOpen["k1"] = true`); h = F(`teProfHtml(${act("04-Synths", {List: ["04-Synths", "PR Bass"]})}, "k1")`);
ck("a list that was open stays open after the card is drawn again", /data-pdet="k1" open>/.test(h));
h = F(`teProfHtml(${act("Gone", {List: ["Gone", "Old name"]})}, "k2")`);
ck("a target that is not in the project is kept and marked; a ticked name that is not in the project is shown", /<option value="Gone" selected>Gone \(not in project\)/.test(h) && /data-poffx="Old name"[^>]*checked>Old name<span>not in project/.test(h), h);
h = F(`teProfHtml(${act("", {})}, "k3")`);
ck("no target yet: the dropdown asks to choose", /<option value="" selected>– choose –/.test(h) && !/stays on/.test(h));
/* the old text box is gone for this action */
const r = {name: "Select Controller Profile", parameters: [{name: "Target", type: "target"}, {name: "List", type: "list", file_key: "List (profile names)"}, {name: "Context", type: "int", file_key: "Context"}]};
const f1 = F(`teOptFields(${act("04-Synths", {List: ["04-Synths"], Context: 1})}, ${JSON.stringify(r)})`);
ck("the options below the card do not repeat the List as a text box", !f1.rows.some(x => /textarea/.test(x)) && f1.unknown.indexOf("List") < 0, JSON.stringify(f1));
const f2 = F(`teOptFields({act: "Something Else", subj: "", t: "Sequential", p: {List: ["a"]}}, ${JSON.stringify(r)})`);
ck("other actions keep their List text box", f2.rows.some(x => /textarea/.test(x)));
/* the generated page is wired to these functions */
const page = fs.readFileSync(pageFile, "utf8");
ck("the page draws the card with teProfHtml and writes with teProfSet; the old tick list is gone", /teProfHtml\(a, pickKey, acts\)/.test(page) && /teProfSet\(a, \{to: f\.value\}\)/.test(page) && /data-poffall/.test(page) && !/data-prof/.test(page));
console.log(fails ? "HARNESS FAILED " + fails : "HARNESS OK");
process.exit(fails ? 1 : 0);
