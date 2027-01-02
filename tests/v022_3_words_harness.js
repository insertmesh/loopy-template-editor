"use strict";
/* Page side of test_v022_3_words.py: parameter names, mute words, send names, actions without a target.
   usage: node v022_3_words_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true});
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + JSON.stringify(extra).slice(0, 900)); }
/* mute words per kind: stored code 1 */
const word = (name, code) => g.R(`(() => { const r = RA.find(x => x.name == ${JSON.stringify(name)}), d = teDirOf({act: fileId(r), rname: r.name, p: {Type: ${code}}}, r); return d.d.w[d.code] + " / " + d.vals[d.code]; })()`);
for (const [name, one, two] of [["Mute", "Unmute / unmute", "Mute / mute"], ["Color Mute", "Unmute / unmute", "Mute / mute"],
                                ["Mute/Unmute Audio Source", "Mute / mute", "Unmute / unmute"], ["Mute/Unmute Bus", "Mute / mute", "Unmute / unmute"]])
  ck(name + ": stored 1 and 2 are named as Loopy shows them", word(name, 1) === one && word(name, 2) === two, [word(name, 1), word(name, 2)]);
/* parameter names by the plugin's identity */
const known = g.R(`Object.keys(KNOWN.params || {}).length`);
ck("the page holds the parameter names", known >= 10, known);
g.R(`mo = (orig => id => id == "900001" ? {comp: "AudioUnit.Sbar:aufx:tufx"} : id == "900002" ? {comp: "Reverb"} : id == "900003" ? {comp: "AudioUnit.xxxx:aufx:Reverb", name: "Reverb"} : orig(id))(mo)`);
ck("Turnado 8 and 9", g.R(`teParName("#900001", "8") + "," + teParName("#900001", "9")`) === "Dictator,Dry/Wet");
ck("a name is matched by the plugin, not by a common word", g.R(`teParName("#900002", "Dry/Wet Mix") + "," + teParName("#900003", "Dry/Wet Mix")`) === "Dry/Wet,");
ck("an unknown parameter keeps its number", g.R(`fxParLabel("999", "#900001")`) === "Parameter 999");
ck("a typed name is stored as the parameter's number", g.R(`teParId("#900001", "dictator") + "," + teParId("#900001", "8") + "," + teParId("#900001", "other")`) === "8,8,other");
/* sends */
ck("Send N#id is read as slot N", g.R(`JSON.stringify(teSendOf("Send 3#82"))`) === '{"n":3,"id":"82"}');
ck("the id is never shown", !/#/.test(g.R(`fxParLabel("Send 3#82") + fxParamWord("Send 3#82", [])`)));
/* actions without a target */
const no = (name, subj) => g.R(`(() => { const r = RA.find(x => x.name == ${JSON.stringify(name)}); return teNoTarget({act: fileId(r), rname: r.name, subj: ${JSON.stringify(subj)}, p: {}}); })()`);
ck("a target action without a target counts", ["Play/Stop", "Play Group Play/Stop", "Mute/Unmute Bus", "Trigger Widget"].every(n => no(n, "")));
ck("actions that may go without a Subject do not count", ["Undo", "Set Master Length", "Switch Page", "Load Project", "Select Controller Profile", "Send MIDI Message"].every(n => !no(n, "")));
ck("with a target nothing counts", !no("Play/Stop", "#1"));
g.R(`(() => { const it = itemsOf(cur).find(i => i.kind == "button"); E.actions = {[it.uid]: [{b: null, g: "Press", a: [{act: "Track Play/Stop", rname: "Play Group Play/Stop", subj: "", t: "", p: {}}]}]}; globalThis.teTU = it.uid; FLAGMEMO = {key: null, map: null}; })()`);
const f = g.J(`(allFlags()[teTU] || []).filter(f => f.k == "ghost")`);
ck("it is listed under Problems", f.length === 1 && f[0].list.length === 1, f);
const row = g.R(`problemRow(itemByUid(teTU), (allFlags()[teTU]).find(f => f.k == "ghost"))`);
ck("the row says it has no target, by the action's name", /without a target/.test(row) && /Play Group Play\/Stop/.test(row) && !/Remove deleted targets/.test(row), row);
