"use strict";
/* Page side of test_v021_db.py: silent, -59, 0 and +24 dB in every volume/gain field, through the functions the fields call, then saved.
   Writes want.json (what test_v021_db.py must find in the saved file). */
const fs = require("fs"), path = require("path");
const C = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const {makeLoader} = require(path.join(C.tests, "page_stub.js"));
let n = 0;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra == "string" ? extra : JSON.stringify(extra)).slice(0, 900)); }
async function page(){
  const html = await (await fetch(C.a + "/")).text(), file = path.join(C.out, "page" + (++n) + ".html");
  fs.writeFileSync(file, html);
  const g = makeLoader(file)({dom: true, fetch: (u, o)=>fetch(C.a + u, o)});
  if (g.errs.length) ck("the page runs without an error", false, g.errs);
  return g;
}
(async ()=>{
  const g = await page();
  ck("typed values", g.J(`JSON.stringify(["-inf", "−∞", "- inf", "-60", "-75", "-59", "0", "24", "30", "-5,5", "", "x"].map(s=>{ const v = teDbParse(s); return v === undefined ? "?" : v; }))`)
    === JSON.stringify([null, null, null, null, null, -59, 0, 24, 24, -5.5, "?", "?"]));
  ck("shown balance", g.J(`[-1, -0.5, 0, 0.3, 1].map(teBalText).join(" ")`) === "L100 L50 C R30 R100");
  ck("typed balance", g.J(`["L100", "c", "R30", "-50", "200", "q"].map(s=>{ const v = teBalParse(s); return v === undefined ? "?" : v; }).join(" ")`) === "-1 0 0.3 -0.5 1 ?");
  ck("an input gain that is not in the file counts as 0 dB", g.J(`mxVal("inputGain", null)`) === "0.0 dB");
  /* actions: one of each kind on one widget, every level, plus the second value of a toggle and balance */
  const plan = g.J(`(()=>{
    const kinds = [["Track Parameter", "Volume", "clip"], ["Group Parameter", "Volume", "colour"], ["Audio Source Parameter", "Gain", "input"],
      ["Audio Source Parameter", "Input Gain", "input"], ["Audio Bus Parameter", "Gain", "bus"], ["Master Volume", undefined, ""], ["Adjust Metronome Volume", undefined, ""]];
    const strip = t=>mxOrder().find(i=>mo(i).t === t);
    const clip = BASE.reduce((all, p)=>all.concat(p), []).find(i=>i.kind === "track" && i.id);
    const subj = {clip: clip ? "#" + clip.id : "", colour: "Group #" + mxColours()[0], input: "#" + strip("HardwareAudioSource"), bus: "#" + strip("AudioBus"), "": ""};
    return kinds.filter(k=>k[2] !== "clip" || clip).map(k=>({act: k[0], par: k[1], subj: subj[k[2]]}));
  })()`);
  const levels = [["-inf", null], ["-59", -59], ["0", 0], ["24", 24]];
  const uids = g.J(`BASE[0].filter(i=>i.kind === "button").slice(0, 4).map(i=>i.uid)`);
  const want = {actions: [], uids: g.J(`${JSON.stringify(uids)}.map(u=>itemByUid(u).id)`), mixer: {}};
  levels.forEach(([typed, val], i)=>{
    const acts = plan.map((k, j)=>({n: j + 1, act: k.act, subj: k.subj, t: "Sequential", p: Object.assign({Action: 1}, k.par ? {Parameter: k.par} : {})}));
    acts.push({n: acts.length + 1, act: "Audio Bus Parameter", subj: plan.find(k=>k.act === "Audio Bus Parameter").subj, t: "Sequential", p: {Action: 3, Parameter: "Gain", Constant: -6, "Constant Alternate": -6}});
    acts.push({n: acts.length + 1, act: "Audio Bus Parameter", subj: plan.find(k=>k.act === "Audio Bus Parameter").subj, t: "Sequential", p: {Action: 1, Parameter: "Balance"}});
    g.R(`(()=>{ const L = ${JSON.stringify(acts)};
      L.forEach(a=>{ if (a.p.Parameter === "Balance") teOptWrite(a, "Constant", "bal", {value: "L40"}); else {
        const kind = teValKind(a); teOptWrite(a, "Constant", kind, {value: "${typed}"});
        if (a.p.Action === 3) teOptWrite(a, "Constant Alternate", kind, {value: "${typed}"}); } });
      setDraft(${JSON.stringify(uids[i])}, D0=>{ D0.length = 0; D0.push({g: "Press", a: L}); }); })()`);
    want.actions.push({id: want.uids[i], level: val, plan: plan.length});
  });
  ck("Change by is a plain step", g.J(`(()=>{ const a = {act: "Audio Bus Parameter", p: {Action: 2}}; teOptWrite(a, "Constant", teValKind(a), {value: "-60"}); return a.p.Constant; })()`) === -60);
  ck("sends are not dB", g.J(`teValKind({act: "Audio Bus Parameter", p: {Action: 1, Parameter: "Send 2"}})`) === "n");
  ck("plugin parameters are not dB", g.J(`teValKind({act: "Adjust Effect Parameter", p: {Action: 1}})`) === "n");
  ck("the field shows silent as −∞", g.J(`teOptNum("Constant", null, "", "db")`).indexOf('value="−∞"') >= 0);
  ck("an emptied silent field keeps it", g.J(`(()=>{ const a = {p: {Constant: null}}; teOptWrite(a, "Constant", "db", {value: ""}); return "Constant" in a.p; })()`) === true);
  /* Find & replace takes the field of the action card */
  ck("Find & replace writes dB and balance", g.J(`(()=>{ const a = {act: "Audio Bus Parameter", subj: "", p: {Action: 1, Parameter: "Gain", Constant: -6}};
    const f = frSpecField(a, {label: "Value", ctl: [teNumC("Constant", -6, "", "db")]}); f.apply(a, "−∞");
    const b = {act: "Audio Bus Parameter", p: {Parameter: "Balance"}}; const h = frSpecField(b, {label: "Value", ctl: [teNumC("Constant", 0.5, "", "bal")]}); h.apply(b, "L20");
    return [a.p.Constant, h.text, b.p.Constant, f.same("-6"), frFieldCtl("x", f, f.id, [], "").indexOf('type="text"') >= 0]; })()`).join() === ",R50,-0.2,true,true");
  /* mixer: the fields' own handlers */
  g.R(`teApplyAll({quiet: true})`);
  const M = g.J(`(()=>{ const s = t=>mxOrder().filter(i=>mo(i).t === t);
    return {input: s("HardwareAudioSource")[0], input2: s("HardwareAudioSource")[1], bus: s("AudioBus")[0], bus2: s("AudioBus")[1], colour: mxColours()[0], master: MASTER}; })()`);
  const field = (strip, id, typed)=>g.R(`mxSub = null; mxM = {kind: null, keys: []}; mxSelect(${JSON.stringify(strip)}); renderPanel(); document.querySelector("#${id}").onchange({target: {value: ${JSON.stringify(typed)}}});`);
  field(M.input, "mxgain", "24"); field(M.input, "mxig", "-59"); field(M.input2, "mxig", "-inf"); field(M.bus, "mxgain", "-inf"); field(M.bus2, "mxgain", "0");
  field(M.colour, "mxvol", "24"); field(M.colour, "mxgain", "-59"); field(M.master, "mxtg", "-59");
  ck("fader top is +24 dB", g.J(`[posToGain(1), Math.round(gainToPos(dbToGain(24)) * 1000), posToGain(0), gainToPos(0)].join()`) === "15.8489,1000,0,0", g.J(`[posToGain(1), gainToPos(dbToGain(24))].join()`));
  want.mixer = {[M.input]: {gain: 15.8489, inputGain: 0.00112202}, [M.input2]: {inputGain: 0}, [M.bus]: {gain: 0}, [M.bus2]: {gain: 1},
    [M.colour]: {volume: 15.8489, gain: 0.00112202}, [M.master]: {tracksGain: 0.00112202}};
  g.R(`teApplyAll({quiet: true})`);
  await g.R(`doPush(teBuildPayload(), "project")`);
  const last = g.J("teSvStore(TE_LAST_KEY)[TE.path] || null");
  ck("saved, nothing left out", !!last && last.skipped.length === 0 && last.lines.length > 8, last ? [last.mode, last.nothing, last.skipped, last.lines, g.J("Object.keys((E.ap||{}).mx.p||{})")] : g.J(`document.getElementById("mbox").innerHTML`));
  const after = await page();
  const shown = after.J(`(()=>{ return ${JSON.stringify(uids)}.map(u=>u) })()`).length;
  const got = after.J(`${JSON.stringify(want.uids)}.map(id=>{ const r = BASE[0].find(i=>i.id === id); return (ACT.byObj[String(id)] || []).filter(b=>b.g === "Press").reduce((o, b)=>o.concat(b.a.map(a=>"Constant" in a.p ? (a.p.Constant === -Infinity ? null : a.p.Constant) : "none")), []); })`);
  ck("reopened: the actions show the values", shown === 4 && got.every((l, i)=>l.slice(0, want.actions[i].plan).every(v=>v === levels[i][1]) && l[l.length - 1] === -0.4), got);
  fs.writeFileSync(path.join(C.out, "want.json"), JSON.stringify(want));
  process.exit(0);
})().catch(e=>{ ck("the harness runs to its end", false, e.stack); process.exit(1); });
