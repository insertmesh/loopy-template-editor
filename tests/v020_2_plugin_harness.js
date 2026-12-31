"use strict";
/* v0.20 build 2, TE-104 (a plugin swap in the draft shows everywhere) and TE-114 (change / move a plugin action). Called by test_v020_2_plugin.py
   (node, the REAL generated page of Editor_Base in a stubbed DOM).
   usage: node v020_2_plugin_harness.js <rendered page.html> <tests dir> run <payload folder> | verify <name> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, mode_, arg] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const load = src => makeLoader(src)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const pg = load(pageFile), R = pg.R, J = pg.J, els = pg.els;
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (typeof extra === "string" ? extra : JSON.stringify(extra === undefined ? null : extra)).slice(0, 400))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const PROFILE = () => J("frAllUids().filter(u=>itemByUid(u)).reduce((o,u)=>{ const l=(draftOf(u)||[]).reduce((l,b)=>l.concat((b.a||[]).map(a=>[b.g,a.act,String(a.subj)])),[]); if(l.length) o[u]=l; return o; },{})");

if (mode_ === "verify"){   // what a saved file holds: per strip the effect names; every "#id" plugin target of an action must be an object of the file
  console.log(JSON.stringify({errs: pg.errs,
    strips: J("mxOrder().reduce((o,s)=>{ o[mxName(s)]=[(mo(s).pre||[]).map(fxName),(mo(s).post||[]).map(fxName)]; return o; },{})"),
    acts: J("frAllUids().filter(u=>itemByUid(u)).reduce((l,u)=>l.concat((draftOf(u)||[]).reduce((m,b)=>m.concat((b.a||[]).filter(a=>/Effect|Audio Unit|Audio Source/.test(a.act)).map(a=>{const t=String(a.subj).match(/^#(\\d+)/); const o=t&&mo(t[1]); return {act:a.act, type:(a.p||{}).Type===undefined?null:a.p.Type, plugin:o?o.name:null, strip:o&&o.t=='Effect'?fxOwners(t[1]).map(x=>mxName(x[0])):[]};})),[])),[])")}));
  process.exit(0);
}

const act = (name, subj, p) => ({act: name, subj: subj, p: p || {}, t: "Immediately"});
const [w1, w2, w3, w4] = J("frAllUids().filter(u=>['button','slider','track'].includes(itemByUid(u).kind)).slice(0,4)");
const put = (uid, list) => R(`E.drafts=E.drafts||{}; E.drafts[${q(uid)}]=${q([{b: null, g: "Press", a: list}])};`);
const acts = uid => J(`(draftOf(${q(uid)})||[]).reduce((l,b)=>l.concat(b.a),[])`);
const ofType = t => J(`mxOrder().filter(i=>mo(i).t===${q(t)}).map(i=>[i,mxName(i)])`);
const strip = name => J(`mxOrder().find(i=>mxName(i)===${q(name)})`);
const chain = name => J(`((mo(${q(strip(name))}).pre||[]).concat(mo(${q(strip(name))}).post||[]))`);
const names = name => J(`((mo(${q(strip(name))}).pre||[]).concat(mo(${q(strip(name))}).post||[])).map(fxName)`);
const fx = (stripName, plug) => J(`((mo(${q(strip(stripName))}).pre||[]).concat(mo(${q(strip(stripName))}).post||[])).find(f=>fxName(f)===${q(plug)})`);
// the scenarios use the strips and plugins of Editor_Base
if (!J("['Slim21','Rev'].every(n=>mxOrder().some(i=>mxName(i)===n))")){ console.log("SKIP"); process.exit(0); }
const eqRev = fx("Rev", "ParametricEq"), eqSlim = fx("Slim21", "ParametricEq"), lpRev = fx("Rev", "LowPass");
const [drum, vhs] = [ofType("PluginAudioSource").find(x => x[1] === "DrumComputer")[0], ofType("PluginAudioSource").find(x => x[1] === "King of VHS")[0]];
const base = () => { R("E=teBlankState(); E.next=1; undoS.length=0; redoS.length=0; afterChange()");
  put(w1, [act("Enable/Disable Effect", "#" + eqRev)]); put(w2, [act("Enable/Disable Effect", "#" + eqSlim, {Type: 1})]); };
/* a search with Replace open, as the popup holds it */
const open = (type, find, f, mode) => { R("mode='setup'; FR_LAST=null; frOpen(null)"); R(`Object.assign(FR, {type:${q(type)}, find:${q(find)}, f:${q(f || {})}, rows:[], scope:"project", uids:null, rmode2:"", repl:"", repOpen:true}); frNewValue(); frRender(); frFind()`);
  if (mode) R(`FR.rmode2=${q(mode)}; frDraw()`); };
const find = key => open("plugin", "@any", {pname: {m: "is", t: J(`frPlugGroups().by[${q(key)}].name`)}});   // Plugin: the plugin itself, picked by name
const actions = (name, kind) => open("target", kind || "effect", {tname: {m: "is", t: name}});   // Target: the plugin the actions control becomes another
const fxPick = key => set(`FR.repl="fx:${key}"`);
const set = s => R(s + "; frDraw()");
const block = () => String((els.frrp || {}).innerHTML || "");
const strip_ = h => String(h).replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const preview = () => [...String(els.frprev.innerHTML).matchAll(/<tr style[^>]*><td[^>]*><input type="checkbox" data-fr="\d+"[^>]*><\/td>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => strip_(c[1])))
  .map(c => ({found: c[0], pg: c[1], old: c[2], neu: c[3] || ""}));
const can = () => R("frPlan().ok");
const go = () => R("frApply()");
const effName = id => J(`fxName(${q(id)})`);
const payload = name => { R("teApplyAll({quiet:true})"); fs.writeFileSync(path.join(arg, name + ".json"), R("JSON.stringify(buildPushPayload())")); };
const changesText = () => J("changes().map(c=>strip(c.t)+' | '+strip(c.s||''))");

try {
  ck("0 the page starts without errors and has the test data", pg.errs.length === 0 && !!eqRev && !!eqSlim && !!lpRev && !!drum && !!w4, pg.errs);
  R("mode='setup'");
  R("var frPlugins = ()=>frPlugGroups().all.filter(g=>!g.dead).map(g=>[g.key, g.name+' ('+g.ids.length+' '+g.unit+(g.ids.length==1?'':'s')+')'])");
  R("window.__save=0; const _oa=openApply; openApply=function(){ window.__save++; return _oa.apply(this,arguments); }");
  const eqKey = "ParametricEq", revKey = J("frPlugins().find(x=>x[1].indexOf('Room Reverb')===0)[0]");

  /* ---- TE-104: the swap is visible everywhere as soon as it is in the draft ---- */
  base(); find(eqKey); set(`FR.repl=${q(revKey)}`);
  const pv = preview();
  ck("A1 'the plugin itself' lists old -> new per copy of the plugin", pv.length >= 2 && pv.every(x => /ParametricEq/.test(x.old) && /Room Reverb/.test(x.neu)), pv);
  go();
  ck("A2 no save window opens", R("window.__save") === 0 && !/Save (project|new version)/.test(els.mbox.innerHTML + (R("document.getElementById('modal').style.display") === "flex" ? "Save project" : "")));
  const seen = () => ({mo: [effName(eqRev), effName(eqSlim)], rt: J(`RT.effects.filter(e=>[${q(eqRev)},${q(eqSlim)}].includes(e.id)).map(e=>e.name)`),
    target: J(`ACT.names['#'+${q(eqSlim)}]`), words: J(`hwName('#'+${q(eqSlim)})`), list: J("frPlugins().map(x=>x[1])"), mixer: (R("mxToggle(true); renderMixer()"), String(els.mxstrips.innerHTML))});
  let s = seen();
  ck("A3 mixer, target names and Find & replace lists show the new plugin before any apply",
    s.mo.every(n => n === "Room Reverb") && s.rt.every(n => /^Room Reverb [A-C]$/.test(n)) && /Room Reverb/.test(s.target) && /Room Reverb/.test(s.words)
    && !s.list.some(n => /^ParametricEq/.test(n)) && s.list.some(n => /^Room Reverb \(3 slots\)/.test(n)) && !/ParametricEq/.test(s.mixer) && /Room Reverb/.test(s.mixer), {mo: s.mo, rt: s.rt, target: s.target, list: s.list});
  R("teApplyAll({quiet:true})");
  ck("A4 Apply to draft keeps it, and Changes says old -> new", effName(eqSlim) === "Room Reverb" && changesText().some(t => /plugin: ParametricEq → Room Reverb/.test(t)), changesText());
  R("undo(); undo()");
  s = seen();
  ck("A5 Ctrl+Z brings the old plugin back everywhere", s.mo.every(n => n === "ParametricEq") && /ParametricEq/.test(s.target) && /ParametricEq/.test(s.mixer) && s.list.some(n => /^ParametricEq \(2 slots\)/.test(n)), s.mo);
  find(eqKey); set(`FR.repl=${q(revKey)}`); go(); R("teApplyAll({quiet:true})");
  R("changes().filter(c=>/plugin:/.test(c.s||'')).forEach(c=>teRemoveEntry(c, []))");
  ck("A6 removing the Changes entries brings the old plugin back", effName(eqRev) === "ParametricEq" && effName(eqSlim) === "ParametricEq" && /ParametricEq/.test(J(`ACT.names['#'+${q(eqSlim)}]`)), [effName(eqRev), effName(eqSlim)]);
  base(); find(eqKey); set(`FR.repl=${q(revKey)}`); go(); find(revKey); set(`FR.repl=${q(revKey)}`);
  R(`commit(()=>mxPut(${q(eqSlim)}, {blobFrom:${q(eqSlim)}}))`);
  ck("A7 giving an instance its own plugin back leaves no change on it", effName(eqSlim) === "ParametricEq" && !J("(E.mx||{}).p||{}")[eqSlim], J("(E.mx||{}).p||{}"));

  /* a new copy of the same plugin, not yet saved, is swapped too */
  base(); R(`commit(()=>{ const n = mxNew({t:'Effect', name:fxName(${q(eqRev)}), comp:mo(${q(eqRev)}).comp, builtin:true, on:true, params:{}, copyOf:${q(eqRev)}}); const s=${q(strip("Mic"))}; mxPut(s, {pre:(mo(s).pre||[]).concat([n])}); window.__n=n; })`);
  find(eqKey); set(`FR.repl=${q(revKey)}`); go();
  ck("A8 a new, unsaved copy takes the new plugin as well", effName(J("window.__n")) === "Room Reverb", names("Mic"));
  R(`commit(()=>mxPut(${q(eqRev)}, {blobFrom:${q(lpRev)}}))`);
  R(`commit(()=>{ const n = mxNew({t:'Effect', name:fxName(${q(eqRev)}), comp:mo(${q(eqRev)}).comp, builtin:true, on:true, params:{}, copyOf:${q(eqRev)}}); const s=${q(strip("Guitar"))}; mxPut(s, {pre:(mo(s).pre||[]).concat([n])}); window.__m=n; })`);
  ck("A9 a copy of a swapped plugin is written from the plugin it has now", J("mxAddPayload().add")[J("window.__m")].blobFrom === String(lpRev), J("mxAddPayload().add"));

  /* one shared instance */
  base(); const lpMic = fx("Mic", "LowPass"); find("LowPass"); set(`FR.repl="@merge"; FR.mowner=${q(lpRev)}; FR.mskip=new Set()`);
  ck("A10 'one shared instance' lists old -> new", preview().some(x => /LowPass/.test(x.old) && /Mic/.test(x.pg)), preview());
  go();
  ck("A11 the shared instance shows on every strip, without letters", J(`[fxName(${q(lpRev)})+fxLetter(${q(lpRev)})]`)[0] === "LowPass" && chain("Mic").includes(lpRev) && !chain("Mic").includes(lpMic));
  R("undo()"); ck("A12 one undo takes it back", chain("Mic").includes(lpMic));

  /* instrument */
  base(); put(w3, [act("Audio Source Mute", "#" + drum)]);
  const vhsKey = J("frPlugins().find(x=>x[1].indexOf('King of VHS')===0)[0]"), drumKey = J("frPlugins().find(x=>x[1].indexOf('DrumComputer')===0)[0]");
  find(drumKey); set(`FR.repl=${q(vhsKey)}`); go(); R("renderMixer()");
  ck("A13 a swapped instrument shows everywhere", J(`mxName(${q(drum)})`) === "King of VHS" && /King of VHS/.test(J(`ACT.names['#'+${q(drum)}]`)) && !/DrumComputer/.test(els.mxstrips.innerHTML)
    && /King of VHS [AB]/.test(J(`RT.sources.map(x=>x.name).join(',')`)) && !J("frPlugins().map(x=>x[1]).join(',')").includes("DrumComputer"), J(`[mxName(${q(drum)}), ACT.names['#'+${q(drum)}]]`));
  R(`window.__d=teDestName({target: MO[${q(drum)}].au, targetName: 'DrumComputer'})`);
  ck("A13b MIDI destinations that feed the swapped strip show the new name", J("window.__d") === "King of VHS", J("window.__d"));
  R("undo()"); ck("A14 one undo takes it back", J(`mxName(${q(drum)})`) === "DrumComputer" && /DrumComputer/.test(J(`ACT.names['#'+${q(drum)}]`)));

  /* MIDI plugin: the Base template has one, so a second one is put into the page's data */
  const sc = ofType("PluginMIDISource")[0];
  R(`MO['99800']=Object.assign(clone(MO[${q(sc[0])}]), {name:'Test Arp'}); commit(()=>mxPut(${q(sc[0])}, {blobFrom:'99800'}))`);
  ck("A15 a swapped MIDI plugin shows its new name in strips and target lists", J(`mxName(${q(sc[0])})`) === "Test Arp" && J(`RT.midiSources.find(x=>x.id===${q(sc[0])}).name`).includes("Test Arp"), J("RT.midiSources"));
  R("undo(); delete MO['99800']; afterChange()");
  ck("A16 one undo takes it back", J(`RT.midiSources.find(x=>x.id===${q(sc[0])}).name`).includes(sc[1]));

  /* ---- the plugin the actions control becomes another one (each on its own strip) ---- */
  const tbKey = J("frPlugins().find(x=>x[1].indexOf('Tonebridge')===0)[0]");
  const tickW1 = () => R(`FR.tick = new Set(FR.rows.map((r,i)=>i).filter(i=>FR.rows[i].uid===${q(w1)})); frDraw()`);
  base(); actions(eqKey); fxPick(tbKey);
  ck("B9 a plugin that sits on none of the strips can be picked: it asks to add it", /Add it to /.test(block()) && !can(), block().slice(-600));
  actions(eqKey); tickW1(); fxPick("LowPass");
  ck("B12 old -> new names the instance on the same strip", can() && preview().some(x => /LowPass/.test(x.neu) && /ParametricEq/.test(x.old)), preview());
  go();
  ck("B13 the action moves to the instance on its own strip; the unticked one stays", acts(w1)[0].subj === "#" + lpRev && acts(w2)[0].subj === "#" + eqSlim, [acts(w1), acts(w2)]);
  payload("move");
  base(); R(`commit(()=>{ const s=${q(strip("Rev"))}; const n=mxNew({t:'Effect', name:'LowPass', comp:'LowPass', builtin:true, on:true, params:{}, copyOf:${q(lpRev)}}); mxPut(s, {pre:(mo(s).pre||[]).concat([n])}); window.__lp=n; })`);
  actions(eqKey); tickW1(); fxPick("LowPass");
  ck("B14 two instances on one strip: pick one, by letter", !can() && /data-frpick/.test(block()) && /LowPass [A-C]<\/option>/.test(block()), block().slice(0, 900));
  R(`FR.pick={}; FR.pick[frOwners(${q(eqRev)}).join('+')]=window.__lp; frDraw()`);
  ck("B15 ... and the picked one gets the action", can() && (go(), acts(w1)[0].subj === "#" + J("window.__lp")), acts(w1));

  base(); actions(eqKey); fxPick("LowPass");
  ck("B16 the question names the strip, and Replace waits for the yes", !can() && /Add it to Slim21\?/.test(block()), block().slice(-900));
  set("FR.addOk=true"); const n0 = J("undoS.length"); go();
  const nu = chain("Slim21")[0];
  ck("B17 added at the old plugin's place and the actions moved", names("Slim21")[0] === "LowPass" && names("Slim21")[1] === "ParametricEq" && acts(w2)[0].subj === "#" + nu, [names("Slim21"), acts(w1), acts(w2), lpRev]);
  ck("B18 it is one undo step", J("undoS.length") === n0 + 1 && (R("undo()"), names("Slim21").join() === "ParametricEq" && acts(w2)[0].subj === "#" + eqSlim), names("Slim21"));
  /* a shared effect: the new one is shared by the same strips */
  base(); R(`commit(()=>{ const s=mxOrder().find(s=>s!==${q(strip("Slim21"))} && frStripTakes(s) && !frOnStrips([s]).some(i=>/LowPass|ParametricEq/.test(fxName(i)))); window.__s2=s; mxPut(s, {post:(mo(s).post||[]).concat([${q(eqSlim)}])}); })`);
  actions(eqKey); fxPick("LowPass");
  const own = J(`frOwners(${q(eqSlim)})`);
  ck("B18b shared: the question counts every strip of the shared plugin", own.length === 2 && / \(and 1 more\)\?/.test(block()), block().slice(-900));
  set("FR.addOk=true"); go(); const sh = acts(w2)[0].subj.slice(1);
  ck("B18c shared: one new instance sits on every strip, right before the old one", J(`frOwners(${q(sh)})`).join() === own.join()
    && own.every(o => J(`(mo(${q(o)}).pre||[]).concat(mo(${q(o)}).post||[]).map(String)`).join().includes(sh + "," + eqSlim)), [sh, J(`frOwners(${q(sh)})`), own]);
  payload("addshared");
  base(); actions(eqKey); fxPick("LowPass"); set("FR.addOk=true"); go(); payload("add");
  base(); put(w3, [act("Audio Source Mute", "#" + drum)]); actions("DrumComputer", "instrument"); set(`FR.repl="#${vhs}"`);
  ck("B19 instrument actions can move to another instrument", can() && preview().some(x => /King of VHS/.test(x.neu)), preview()); go();
  ck("B20 ... and do", acts(w3)[0].subj === "#" + vhs && acts(w3)[0].act === "Audio Source Mute", acts(w3));
  base(); find(eqKey); set(`FR.repl=${q(revKey)}`); go(); payload("swap");
} catch (e) { ck("the harness ran to its end", false, String(e) + " " + String(e && e.stack).split("\n").slice(0,6).join(" / ")); }
process.exit(fails ? 1 : 0);
