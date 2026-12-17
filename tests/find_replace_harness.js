"use strict";
/* Find & replace checks for tests/test_find_replace.py (node, no browser, no files written).
   usage: node find_replace_harness.js <editor_core.template.html>
   The real functions are cut out of the generated page and run against small made-up data. */
const fs = require("fs");
const html = fs.readFileSync(process.argv[2], "utf8");
let fails = 0;
const ck = (l, c, x) => { console.log((c ? "PASS " : "FAIL ") + l + (c ? "" : "   " + JSON.stringify(x))); if (!c) fails++; };
function cut(name){
  const at = html.indexOf("\nfunction " + name + "("); if (at < 0) throw new Error("not in the page: " + name);
  const end = html.slice(at + 1).search(/\r?\n(function |const |let |var |\/\*)/);
  const one = html.slice(at + 1).split(/\r?\n/)[0];
  return /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : html.slice(at + 1, at + 1 + end);
}
const names = ["frKind", "frShown", "frMatch", "frSw", "frCell", "fxOwners", "mxOrderPayload"];
const MO = {
  "10": {t: "Group", name: "Pads", color: "#ff0000", pre: ["50"], post: ["51"]},
  "11": {t: "Group", name: "Keys", color: "#00ff00", pre: [], post: ["51"]},
  "20": {t: "HardwareAudioSource", name: "Mic", targets: ["11"], pre: ["52"], post: []},
  "30": {t: "AudioBus", name: "Room", pre: [], post: ["53"]}};
const MX = {order: ["10", "11", "20", "30"], objects: MO};
const E = {mx: {}};
const FR = {rows: [], fkind: "all", fpage: -1, find: "", repl: ""};
const OTYPE = {"50": "effect", "51": "effect", "52": "effect", "53": "effect", "54": "effect", "60": "clip", "61": "widget", "30": "bus", "62": "midisrc"};
const env = {FR_CONST: ["All Tracks"], MO, MX, E, FR, OTYPE, mo: id => MO[String(id)], mxOrder: () => MX.order, mxName: id => MO[String(id)].name,
  itemByUid: u => ({page: u === "p5" ? 5 : 0}), hwName: s => "N" + s, esc: s => String(s).replace(/</g, "&lt;")};
const api = new Function(...Object.keys(env), names.map(cut).join("\n") + "\nreturn {" + names.join(",") + "};")(...Object.values(env));
const cols = t => (api.frSw(t).match(/background:(#\w+)/g) || []).map(x => x.slice(11)).join(",");

[["#50", "effect"], ["#50:8", "effect"], ["#60", "clip"], ["Group #10", "colour"], ["#61", "widget"], ["#30", "bus"], ["#62", "midisrc"], ["All Tracks", "other"]]
  .forEach(([t, k]) => ck("kind of " + t + " = " + k, api.frKind(t) === k, api.frKind(t)));
FR.rows = [{uid: "a", tok: "#50"}, {uid: "b", tok: "#60"}, {uid: "p5", tok: "#61"}, {hw: true, tok: "#50"}];
[["all", -1, "0,1,2,3"], ["effect", -1, "0,3"], ["widget", 5, "2"], ["widget", 0, ""], ["clip", -1, "1"], ["all", 0, "0,1"]]
  .forEach(([k, p, w]) => { FR.fkind = k; FR.fpage = p; const g = api.frShown().map(x => x.i).join(","); ck("filter " + k + " / page " + p, g === w, g); });

ck("effect on one colour: that colour", cols("#50") === "#ff0000", cols("#50"));
ck("an effect parameter target shows the same colour", cols("#50:8") === "#ff0000");
ck("shared effect: one square per colour", cols("#51") === "#ff0000,#00ff00", cols("#51"));
ck("effect on an input: the colour the input plays into", cols("#52") === "#00ff00", cols("#52"));
ck("effect on a bus, or on no strip: no square", api.frSw("#53") === "" && api.frSw("#54") === "");
ck("other targets get no square", ["#60", "#61", "Group #10", "#30", "All Tracks", "", null].every(t => api.frSw(t) === ""));
FR.find = "#50"; FR.repl = "#52";
const c = api.frCell({old: "#50:8"});
ck("the row shows old and new effect, each with its own colour", /#ff0000.*N#50:8 → .*#00ff00.*N#52:8/.test(c), c);

ck("strip order: unchanged order is not sent", api.mxOrderPayload() === null);
E.mx = {order: ["11", "10", "20", "30"]};
ck("strip order: a new order is sent", JSON.stringify(api.mxOrderPayload()) === JSON.stringify(E.mx.order), api.mxOrderPayload());
E.mx = {order: ["11", "10"]};
ck("strip order: an incomplete list is not sent", api.mxOrderPayload() === null);
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
