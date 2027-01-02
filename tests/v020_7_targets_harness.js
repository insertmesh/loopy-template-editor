"use strict";
/* What the page offers as targets, what its screens say, and the payloads of a few edits.
   Called by test_v020_7_targets.py (node, the REAL generated page in a stubbed DOM).
   usage: node v020_7_targets_harness.js <rendered page.html> <tests dir> <mode: lists|numbers|warn|mute|move|colour|rename> [json argument] -> one line "OUT <json>" */
const path = require("path");
const [pageFile, testsDir, mode, arg] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: []})})});
const R = pg.R, J = pg.J, els = pg.els, A = arg ? JSON.parse(arg) : null, q = s => JSON.stringify(s);
const out = o => console.log("OUT " + JSON.stringify(Object.assign({errs: pg.errs}, o)));
const vals = html => [...String(html).matchAll(/<option\b[^>]*value="([^"]*)"/g)].map(x => x[1]);

/* the words of a piece of html: its text and the attributes a person sees */
const words = h => String(h).replace(/<(style|script)\b[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, t => " " + [...t.matchAll(/\s(?:title|placeholder|label|aria-label)="([^"]*)"/g)].map(x => x[1]).join(" | ") + " ");
const plain = t => words(t).replace(/(?<![0-9a-f])#[0-9A-Fa-f]{6}\b/g, "(color value)");
const BAD = /(?:Colou?r|Bus|Group|ID|object) #\d+(?![0-9A-Fa-f])|(?<![0-9a-f]{4})(?<!&)#\d{2,}(?!\w)|#\d+:/;   // not: a color value (#888888), the flag of a MIDI trigger (b030#0006), a line break in a tooltip (&#10;)
const seen = {};
let nScreens = 0;
function look(where, html){ nScreens++; const t = plain(html), m = t.match(BAD); if (m && !(where in seen)) seen[where] = t.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\s+/g, " "); }

if (mode === "lists"){
  const order = J("mxOrder()"), of = t => order.filter(id => R(`mo(${q(id)}).t`) === t), T = ["Group", "HardwareAudioSource", "PluginAudioSource", "KeyboardMIDISource", "CoreMIDISource", "PluginMIDISource", "GroupMIDISource", "AudioBus", "MasterOutputChannel"];
  const ids = l => J(`(RT.${l}||[]).map(x=>String(x.id))`), tg = J("frTargets()");
  out({order, byType: Object.fromEntries(T.map(t => [t, of(t)])), master: R("MASTER"), names: J("Object.fromEntries(mxOrder().map(i=>[i,mxName(i)]))"),
    colors: ids("colors"), sources: ids("sources"), buses: ids("buses"), midiSources: ids("midiSources"),
    find: Object.fromEntries(["Colors", "Buses", "Audio sources"].map(g => [g, tg.filter(x => x.g === g).map(x => x.v)])), findLabels: tg.map(x => x.g + "|" + x.label),
    findColors: vals(R("frPickerHTML('x','colors')")).filter(Boolean),
    palette: J("paletteOrder()"), swatches: J("RT.colors").map(c => [c.name, c.color]), midiNames: J("RT.midiSources").map(x => x.name)});
}
if (mode === "numbers"){
  look("names", J("Object.values(ACT.names)").join(" | "));
  look("targets", J("frTargets().map(x=>x.label)").join(" | ")); look("midi targets", J("RT.midiOut.map(x=>x.name).concat(RT.midiSources.map(x=>x.name))").join(" | "));
  R("mxOpen=true; mxEmpty=true; mode='setup'"); R("renderMixer()"); look("mixer", els.mxstrips.innerHTML);
  J("Object.keys(MO)").forEach(id => look("name of a " + R(`MO[${q(id)}].t`), R(`teObjName(${q(id)})`)));
  J("mxOrder()").forEach(id => { R(`sel=new Set(); mxSel=${q(id)}; mxSub=null; tab='m'; renderPanel()`); look("mixer panel", els.pbody.innerHTML); });
  J("D.pages.map((p,i)=>i)").forEach(p => {
    R(`cur=${p}; mxSel=null; sel=new Set(); tab='w'; renderPanel()`); look("page panel", els.pbody.innerHTML);
    J(`itemsOf(${p}).map(i=>i.uid)`).forEach(u => ["w", "a", "i"].forEach(t => {
      const gs = t === "a" ? J(`draftOf(${q(u)}).map(b=>b.g)`) : [null];
      (gs.length ? gs : [null]).forEach(g => { R(`sel=new Set([${q(u)}]); selG=${q(g)}; tab=${q(t)}; renderPanel()`); look("panel " + t, els.pbody.innerHTML); }); }));
    R(`sel=new Set(itemsOf(${p}).map(i=>i.uid)); tab='w'; renderPanel()`); look("panel of several", els.pbody.innerHTML);
    R("tab='a'; renderPanel()"); look("actions of several", els.pbody.innerHTML);
  });
  R("sel=new Set(); tab='a'; renderPanel()"); look("page actions", els.pbody.innerHTML);
  R("tab='p'"); try { R("renderPanel()"); look("problems", els.pbody.innerHTML); } catch (e) { pg.errs.push("problems: " + e.message); }
  J("FR_TYPES.map(x=>x[0])").forEach(t => { try { R(`frOpen(null); FR.type=${q(t)}; FR.find=FR_ANY; FR.rows=[]; FR.repOpen=true; frRender(); frFind()`); } catch (e) { pg.errs.push("find " + t + ": " + e.message); }
    Object.keys(els).filter(k => /^(mbox|fr)/.test(k)).forEach(k => look("find & replace " + t + " " + k, els[k].innerHTML)); });
  Object.keys(els).forEach(k => look("element " + k, els[k].innerHTML));
  J("allFx()").slice(0, 2).forEach((id, i, l) => { if (l.length < 2) return;       // a plugin swap: its note, its toast, the row in Changes
    R(`mxSet(${q(id)}, {blobFrom:${q(l[1 - i])}}, ["Plugin swap staged on #${id}", ""])`); look("swap note", R(`mxSwapNote(${q(id)})`)); look("swap toast", pg.toast()); });
  J("D.pages.flatMap((p,i)=>itemsOf(i)).filter(i=>i.kind=='steppeddial')").slice(0, 1).forEach(i => R(`setField(${q(i.uid)}, {dial:{applyOnRelease:true}})`));
  look("changes", J("teEntries(E).map(c=>c.t+' '+c.s)").join(" | "));
  out({screens: nScreens, seen});
}
if (mode === "warn"){   // every action x every gesture the list offers x every widget type of the project
  const kinds = J("[...new Set(D.pages.flatMap((p,i)=>itemsOf(i)).map(i=>i.kind))]").filter(k => R(`!!GMAP[${q(k)}]`));
  const res = {pairs: 0, gestures: 0, options: {}, by: {}, kinds};
  kinds.forEach(k => {
    const it = `D.pages.flatMap((p,i)=>itemsOf(i)).find(i=>i.kind==${q(k)})`, html = R(`gestureOptions(${it}, [])`);
    [...html.matchAll(/<option value="([^"]*)">([^<]*)/g)].forEach(([, g, label]) => {
      const gg = g.replace(/&amp;/g, "&"); res.gestures++;
      res.options[k + ":" + gg.split("#")[0]] = /⚠|untested|unknown/i.test(label);
      const opts = [...R(`actOptions(${it}, ${q(gg)}, {act:'Track Play/Stop'})`).matchAll(/<option\b[^>]*>([^<]*)/g)].map(x => x[1]);
      const n = opts.filter(x => /⚠|untested|unknown/i.test(x)).length, b = res.by[k + ":" + gg.split("#")[0]] = res.by[k + ":" + gg.split("#")[0]] || [0, 0];
      res.pairs += opts.length; b[0] += opts.length; b[1] += n;
    });
  });
  const u = J("D.pages.flatMap((p,i)=>itemsOf(i)).filter(i=>GMAP[i.kind]).map(i=>[i.uid,i.kind])")[0];
  const card = (g, act) => R(`(()=>{const it=itemByUid(${q(u[0])}), a=${act}; return actionCard(it, {g:${q(g)}, a:[a]}, a, 0, 1)})()`), warns = h => /never seen|untested|spelling/i.test(h) || /class="acard[^"]*untested/.test(h);
  const some = "makeActionR(RA.find(r=>r.name=='Mute'))";
  const good = (Object.keys(res.options).find(x => x.startsWith(u[1] + ":") && !res.options[x]) || ":Press").split(":")[1];
  res.cardKnown = warns(card(good, some)); res.cardGesture = warns(card("Made Up Gesture", some));
  R("RA.push(Object.assign({}, RA[0], {name:'Made Up', identifier_in_file:'Made Up', target_kinds:['none'], parameters:[]}))"); res.cardAction = warns(card(good, "{n:0,act:'Made Up',rname:'Made Up',t:'Sequential',p:{},o:{},subj:''}"));
  out(res);
}
const payload = () => J("buildPushPayload()");
if (mode === "mute"){    // a Color Mute on the first widget, aimed at the color A.id with the swatch the panel shows
  const uid = R("D.pages.flatMap((p,i)=>itemsOf(i)).find(i=>['button','xypad','steppeddial'].includes(i.kind)).uid");
  R(`tab='a'; mode='setup'; sel=new Set([${q(uid)}])`);
  const g = "Double-Tap";   // known on all three
  R(`(()=>{ const a=makeActionR(RA.find(r=>fileId(r)=='Group Mute')); a.subj='Group #0'; setDraft(${q(uid)}, L=>{ let b=L.find(x=>x.g==${q(g)}); if(!b){ b={b:null,g:${q(g)},a:[]}; L.push(b); } b.a.push(a); }); selG=${q(g)}; renderPanel(); })()`);
  const sw = [...els.pbody.innerHTML.matchAll(/data-col="([^"]+)" title="([^"]*)"[^>]*style="background:([^"]+)"/g)].map(x => x.slice(1, 4));
  R(`(()=>{ setDraft(${q(uid)}, L=>{ const b=L.find(x=>x.g==${q(g)}); b.a[b.a.length-1].subj='Group #'+${q(A.id)}; }); applyAllDrafts(); })()`);
  out({uid, g, sw, payload: payload(), changes: J("teEntries(E).map(c=>c.t+' | '+c.s)")});
}
if (mode === "move"){    // A.steps = [[id, dir], ...]: strips moved left / right; A.del = a strip deleted in the same save; colour, bus, input = added, delColour = a color deleted, gain = a volume changed
  A.steps.forEach(([id, d]) => R(`mxMove(${q(id)}, ${d})`)); if (A.del) R(`mxDelete(${q(A.del)})`);
  if (A.bus) R("mxAddBus('Extra bus', true)"); if (A.input) R("mxAddStrip('HardwareAudioSource')");
  if (A.delColour) R(`commit(()=>{ E.deletedGroups=[{id:${q(A.delColour)}, mode:"delete"}]; })`); if (A.gain) R(`mxSet(${q(A.gain)}, {gain:0.5})`);
  if (A.colour) R("commit(()=>E.newColours.push({uid:'col1', name:'Extra', color:'#112233'}))");
  out({order: J("mxOrder()"), payload: payload(), row: J("teEntries(E).filter(c=>c.uid=='__order').length"), unwritten: J("teCoverage(E).map(x=>x.what)").length});
}
if (mode === "rename"){
  const ids = J("RT.colors.map(c=>c.id)"), name = i => R(`mxName(${q(i)})`), res = {before: ids.map(name)};
  R(`mxSet(${q(ids[0])}, {color:'#010203'})`); res.recolored = name(ids[0]);
  R(`mxSet(${q(ids[1])}, {color:'#010203'})`); res.same = [name(ids[0]), name(ids[1])];
  R(`mxSet(${q(ids[0])}, {name:'Pads'})`); res.named = [name(ids[0]), name(ids[1])];
  res.list = J("RT.colors.map(c=>c.name)");
  const n = J("E.added.length"); R(`teAddClipOn(${q(ids[1])}, 0)`); res.clip = R(`E.added[${n}].label`); R(`teAddClipOn(${q(ids[0])}, 0)`); res.clipNamed = R(`E.added[${n}+1].label`);
  R("undo()"); R("undo()"); R("undo()"); R("undo()"); R("undo()"); res.after = ids.map(name);
  out(res);
}
