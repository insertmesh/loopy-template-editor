"use strict";
/* Browser-free checks for tests/test_b11_part_e.py (node, stubbed page; made-up names).
   usage: node b11_part_e_harness.js <lib dir> <actions_catalog.json> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir, catFile] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const read = f => fs.readFileSync(path.join(libDir, f), "utf8");
const cat = JSON.parse(fs.readFileSync(catFile, "utf8")).actions;
const ctx = vm.createContext({window: {}, JSON, Object, Array, Set, Math, String, Number, console,
  esc: s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])),
  RT: {profiles: ["01-Clips", "04-Synths"], clips: [], colors: [], pages: [], buses: [], effects: [], sources: [], midiSources: [], widgets: [], midiOut: []},
  OTYPE: {}, mo: () => null, sendLabel: () => "", teSIsAdjust: () => false});
vm.runInContext("function commit(fn){ fn(); }", ctx);   // the page script defines it before this file
vm.runInContext(read("action_options_page.js"), ctx, {filename: "action_options_page.js"});
vm.runInContext(read("action_collapse_page.js"), ctx, {filename: "action_collapse_page.js"});
const F = e => vm.runInContext(e, ctx);
const mute = cat.find(x => x.name === "Mute");
F("var MUTE = " + JSON.stringify(mute));
const html = (type, g) => F(`teOptionsHtml({act:"Mute", subj:"#5", t:"Sequential", p:${JSON.stringify(type === null ? {} : {Type: type})}}, MUTE, ${JSON.stringify(g)})`);
const labels = h => [...h.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(m => m[2]);

/* 1 Context */
let a = F(`(()=>{ const a={act:"Switch Control Profile", subj:"01-Clips", t:"Sequential", p:{List:["01-Clips"]}}; teProfSet(a, {to:"04-Synths"}); return a; })()`);
ck("1a changing the target to a project profile writes Context 1 (other parameters stay)", a.subj === "04-Synths" && a.p.Context === 1 && a.p.List.join() === "04-Synths", JSON.stringify(a));
a = F(`(()=>{ const a={act:"Switch Control Profile", subj:"01-Clips", t:"Sequential", p:{Context:0}}; teProfSet(a, {off:["04-Synths"]}); return a; })()`);
ck("1b editing the switch-off list of a project-profile action also sets Context 1", a.p.Context === 1, JSON.stringify(a));
a = F(`(()=>{ const a={act:"Switch Control Profile", subj:"Some Global", t:"Sequential", p:{Context:0}}; teProfSet(a, {off:[]}); return a; })()`);
ck("1c a target that is not a project profile keeps its Context", a.p.Context === 0, JSON.stringify(a));
ck("1d the Context comment says what is written", /Context is 1 as soon as the target is a project profile/.test(read("action_options_page.js")));

/* 2 mute names */
let h = html(1, "Press");
ck("2a the option list reads toggle / unmute / mute (1 = unmute, 2 = mute) and Type 1 is the selected one", labels(h).slice(0, 3).join("|") === "toggle|unmute|mute" && /<option value="1" selected>unmute/.test(h), labels(h).join("|") + " " + h.slice(0, 300));
ck("2b the folded-line words: 0 Toggle mute, 1 Unmute, 2 Mute, 3 Mute on/off", [0, 1, 2, 3].map(c => F(`teDirWord(teDirOf({act:"Mute",p:{Type:${c}}}, MUTE))`)).join("|") === "Toggle mute|Unmute|Mute|Mute on/off");
ck("2c the catalog lists the values in the stored order", mute.parameters.some(q => JSON.stringify(q.values) === JSON.stringify(["toggle", "unmute", "mute"])));
ck("2d Type 3 is offered for Toggle and Press/Release only", labels(html(0, "Toggle")).some(x => /Mute on\/off/.test(x)) && labels(html(0, "Hold")).some(x => /Mute on\/off/.test(x))
   && ["Long Press", "Press", "Release"].every(g => !labels(html(0, g)).some(x => /Mute on\/off/.test(x))));
h = html(3, "Press");
ck("2e Type 3 stored with another gesture is kept, shown with the warning mark and the tooltip", labels(h).some(x => /^⚠ Mute on\/off/.test(x)) && /title="Loopy shows no option ticked for this gesture"/.test(h) && /<option value="3" selected>/.test(h), h.slice(0, 400));
h = html(3, "Toggle");
ck("2f Type 3 with Toggle has no warning", !/⚠/.test(h) && !/no option ticked/.test(h));
ck("2g a gesture with a suffix (Press#2) counts as Press", !labels(html(0, "Press#2")).some(x => /Mute on\/off/.test(x)));

/* 4 timing words */
ck("4a words: With last / After last / Next trigger", F(`[teTimWord("Simultaneous"), teTimWord("Sequential"), teTimWord("Next Trigger")].join("|")`) === "With last|After last|Next trigger");
ck("4b an unknown timing keeps its raw name", F(`teTimWord("Other")`) === "Other");
ck("4c the folded-line tooltip uses the words", /title="With last"/.test(F(`teTimSym({t:"Simultaneous"})`)) && /title="After last"/.test(F(`teTimSym({t:"Sequential"})`)) && /title="Next trigger"/.test(F(`teTimSym({t:"Next Trigger"})`)));
process.exit(fails ? 1 : 0);
