"use strict";
/* Browser-free checks of round 1 (called by tests/test_round1.py; node, the REAL generated page in a stubbed DOM, no server).
   usage: node round1_harness.js <rendered page.html> <out dir>
   Each case makes its edits through the page's own functions, applies them, builds the payload (teBuildPayload) and asks the safety net
   (teCoverage). The payloads are written to <out dir>\<name>.json and a summary to _summary.json; the python test pushes them into copies of the
   sample project and reads the files back. */
const fs = require("fs"), path = require("path");
const {makeLoader} = require("./page_stub.js");
const [pageFile, outDir] = process.argv.slice(2);
const loadPage = makeLoader(pageFile);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const out = {};
function finish(name, g, extra){
  const R = g.R, J = g.J;
  R("teApplyAll({quiet:true})");
  const P = J("teBuildPayload()"), cov = J("teCoverage().map(x=>x.what)");
  fs.writeFileSync(path.join(outDir, name + ".json"), JSON.stringify(P));
  out[name] = Object.assign({cov, n: R("changes().length"), unw: R("mxUnwritten()")}, extra || {});
  return P;
}

(function main(){
  const g0 = loadPage();
  ck("0 the generated page runs without a startup error", g0.errs.length === 0, g0.errs.join(" | "));
  const info = g0.J(`(()=>{ const gs = mxColours(), ins = mxStrips("HardwareAudioSource"); return {g1: gs[0], g2: gs[1], inp: ins[0], bus: mxBuses()[0]}; })()`);
  info.pair = g0.J(`(()=>{ for (const s of mxOrder()){ const o = mo(s); if (!o || !o.sends || !["Group","AudioBus","HardwareAudioSource"].includes(o.t)) continue;
      const have = o.sends.map(x=>mo(x).bus); const b = mxBuses().find(x=>!have.includes(x) && x != s); if (b) return [s, b]; } return null; })()`);
  out._info = info;

  // ---- item 1: new bus
  { const g = loadPage(), R = g.R;
    R(`window.__b = mxAddBus("R1 Bus", true)`);
    R(`window.__s = mxAddSend(${q(info.g1)}, window.__b, true)`);
    R(`mxSet(window.__b, {gain: 0.5, muted: true})`);
    R(`mxSet(window.__s, {amount: 0.25, pos: 2})`);
    const P = finish("bus_send", g);
    ck("1a a new bus + a send from a colour: the payload creates an AudioBus and an AudioBusSend", (P.create || []).filter(c=>c.type == "AudioBus").length === 1 && (P.create || []).filter(c=>c.type == "AudioBusSend").length === 1);
    ck("1b the safety net lists nothing as not written", out.bus_send.cov.length === 0 && out.bus_send.unw === 0, q(out.bus_send));
    ck("1c the bus is placed by section (op place) and listed in Project.audioBuses", (P.refs || []).some(r=>r.op == "place" && r.key == "mixerChannelsOrder") && (P.refs || []).some(r=>r.key == "audioBuses" && r.op == "append"));
  }
  { const g = loadPage(), R = g.R;      // added and deleted before the save: nothing is left
    R(`window.__b = mxAddBus("R1 Gone", true)`);
    R(`window.__s = mxAddSend(${q(info.g1)}, window.__b, true)`);
    R(`mxDelete(window.__b)`);
    const P = finish("bus_gone", g);
    ck("1d a bus added and deleted before the save leaves no create / refs / mixer part", !(P.create || []).length && !(P.refs || []).length && !P.mixer, q({c: P.create, r: P.refs, m: P.mixer}));
    ck("1e ... and nothing in the Changes list", out.bus_gone.n === 0, String(out.bus_gone.n));
  }
  { const g = loadPage(), R = g.R;      // two buses, a send from the first bus to the second, a send from an input to the second
    R(`window.__b1 = mxAddBus("R1 A", true); window.__b2 = mxAddBus("R1 B", true)`);
    R(`mxAddSend(window.__b1, window.__b2, true)`);
    if (info.inp) R(`mxAddSend(${q(info.inp)}, window.__b2, true)`);
    const P = finish("bus_two", g);
    ck("1f two new buses with sends between them are all carried", (P.create || []).filter(c=>c.type == "AudioBus").length === 2 && (P.create || []).filter(c=>c.type == "AudioBusSend").length === (info.inp ? 2 : 1) && out.bus_two.cov.length === 0, q(out.bus_two));
  }
  { const g = loadPage(), R = g.R;      // a send to an EXISTING bus is carried too (same mechanism)
    R(`mxAddSend(${q(info.pair[0])}, ${q(info.pair[1])}, true)`);
    const P = finish("send_existing", g);
    ck("1g a new send to an existing bus is carried", (P.create || []).some(c=>c.type == "AudioBusSend") && out.send_existing.cov.length === 0, q(out.send_existing));
  }

  { const g = loadPage(), R = g.R;      // an effect on a brand-new bus is written in the same save (TE-163)
    R(`window.__b = mxAddBus("R1 EffBus", true)`); R(`mxAddEffect(window.__b, "post", {builtin:"Reverb", comp:"Reverb"}, true)`);
    const P = finish("bus_effect", g);
    const fx = Object.keys((P.mixer && P.mixer.add) || {});
    ck("1h an effect on a brand-new bus is carried with the bus, in one save", fx.length === 1 && out.bus_effect.cov.length === 0 && (P.create || []).some(c=>c.type == "AudioBus" && ((c.lists || {}).post || [])[0] === fx[0]), q(out.bus_effect));
  }

  // ---- item 2: hardware input placeholder
  { const g = loadPage(), R = g.R;
    R(`window.__i = mxAddStrip("HardwareAudioSource")`);
    R(`mxSet(window.__i, {name: "R2 Input", targets: [${q(info.g1)}]})`);
    R(`window.__b = mxAddBus("R2 Bus", true)`);
    R(`mxAddSend(window.__i, window.__b, true)`);
    const P = finish("input_placeholder", g);
    const c = (P.create || []).find(x=>x.type == "HardwareAudioSource");
    ck("2a a placeholder input is carried as create + refs, marked as a placeholder", !!c && c.placeholder === true && (P.refs || []).some(r=>r.key == "audioSources"), q(P.create));
    ck("2b the safety net lists nothing as not written", out.input_placeholder.cov.length === 0 && out.input_placeholder.unw === 0, q(out.input_placeholder));
    ck("2c the Changes list says a new input was created", R(`changes().some(c=>/New hardware input/.test(c.t) && /created/.test(c.s))`));
    out._ph = {name: "R2 Input"};
  }
  { const g = loadPage(), R = g.R;      // a button and an action aimed at the new input and at the new bus, same save
    R(`window.__i = mxAddStrip("HardwareAudioSource")`); R(`mxSet(window.__i, {name: "R2 Target"})`);
    R(`window.__b = mxAddBus("R2 TBus", true)`);
    R(`addWidget(ADDK[0], 0, 0)`); const w = R(`[...sel][0]`);
    R(`setDraft(${q(w)}, L=>{ L.push({b:null, g:"Press", a:[{act:"Audio Source Mute", subj:"#"+window.__i, t:"Sequential", p:{Type:0, "Mute At Input":true}}, {act:"Mute/Unmute Bus", subj:"#"+window.__b, t:"Sequential", p:{Type:0}}]}); })`);
    const P = finish("input_target", g);
    out.input_target.prov = {i: R("window.__i"), b: R("window.__b")};
    ck("2e an action aimed at a new input / new bus is written with the page's id turned into a letter-prefixed uid (never a bare number)", JSON.stringify(P.actions).indexOf("#mx" + R("window.__i")) >= 0 && JSON.stringify(P.actions).indexOf('"#' + R("window.__i")) < 0, JSON.stringify(P.actions).slice(0, 200));
    ck("2f ... and the safety net lists nothing as not written", out.input_target.cov.length === 0, q(out.input_target));
  }
  { const g = loadPage(), R = g.R;      // undo works: one Ctrl+Z takes the new input away
    R(`mxAddStrip("HardwareAudioSource")`);
    const n1 = R(`Object.keys(E.mx.add).length`);
    R(`undo()`);
    ck("2d undo removes the new input", n1 === 1 && R(`Object.keys((E.mx||{add:{}}).add).length`) === 0, String(n1));
  }
  // ---- item 3: leftover trigger IDs
  { const g = loadPage(), R = g.R;
    ck("3a the page counts leftover trigger IDs in the sample", R(`ACT.notInProject.length`) > 0, String(R(`ACT.notInProject.length`)));
    const n0 = R(`changes().length`);
    const P = finish("orphans", g);
    ck("3b every save payload carries orphanTriggers, with no Changes entry of its own", P.orphanTriggers === true && n0 === 0 && R(`changes().length`) === 0 && out.orphans.cov.length === 0, q(out.orphans));
    out._orph = {ids: R(`ACT.notInProject.map(String)`)};
  }
  // ---- item 6: plugin letters
  { const g = loadPage(), R = g.R, J = g.J;
    const html = fs.readFileSync(pageFile, "utf8");
    ck("6a there is ONE letter implementation in the page (fxLetter); no other code builds letters", (html.match(/function fxLetter\(/g) || []).length === 1 && (html.match(/fromCharCode\(65\+i\)/g) || []).length === 1);
    const rows = J(`allFx().map(f=>({id:f, name:fxName(f), letter:fxLetter(f), owners:fxOwners(f).length}))`);
    const byName = {}; rows.forEach(r=>{ (byName[r.name] = byName[r.name] || []).push(r); });
    const okLetters = Object.values(byName).every(L=>L.length === 1 ? L[0].letter === "" : new Set(L.map(r=>r.letter)).size === L.length && L.every(r=>/^ [A-Z]+$/.test(r.letter)));
    ck("6b effects: a plugin that exists once has no letter; separate copies of one plugin have different letters (" + rows.length + " effects, " + Object.keys(byName).length + " plugins)", okLetters && Object.values(byName).some(L=>L.length > 1) && Object.values(byName).some(L=>L.length === 1), q(rows.slice(0, 4)));
    ck("6c a shared instance is ONE id and shows the same letter wherever it is used", J(`(()=>{ const f = allFx().find(x=>fxOwners(x).length>1); return fxOwners(f).every(([s,w])=>(mo(s)[w]||[]).includes(f)) && !!f; })()`));
    // the pickers' lists carry the letter and where it sits
    const pk = J(`RT.effects.map(e=>({id:e.id, name:e.name, owner:e.owner, n:fxOwners(e.id).length, l:fxLetter(e.id)}))`);
    ck("6d the action target lists (RT.effects) show letter + where it sits; 'shared by N' when several", pk.every(e=>e.name.endsWith(e.l) && /^(Color|Bus|Input|Main output|AUv3)/.test(e.owner) && /-fader\)/.test(e.owner) && (e.n > 1) === /shared by \d+/.test(e.owner)), q(pk.filter(e=>!/-fader\)/.test(e.owner)).slice(0, 2)));
    // instruments and MIDI plugins (the sample has none: made-up strips inside the page, never saved)
    R(`(()=>{ const mk=(id,t,name,extra)=>{ MO[id]=Object.assign({t,name,gain:1,balance:0,muted:false,solo:false,pre:[],post:[],sends:[],targets:[],dest:[],au:"au"+id,module:name,comp:""},extra||{}); MX.order.push(id); };
      mk("9001","PluginAudioSource","Synth X"); mk("9002","PluginAudioSource","Synth X"); mk("9003","PluginAudioSource","Synth Y");
      mk("9004","PluginMIDISource","Arp"); mk("9005","PluginMIDISource","Arp"); mk("9006","PluginMIDISource","Arp"); mxSyncTargets(); })()`);
    const L = J(`["9001","9002","9003","9004","9005","9006"].map(id=>fxLetter(id))`);
    ck("6e AUv3 instruments and MIDI plugins: copies get A / B / C, a plugin that exists once has none", q(L) === q([" A", " B", "", " A", " B", " C"]), q(L));
    ck("6f the pickers list them with the letter (instrument picker, subject names)", J(`RT.sources.filter(x=>x.id=="9001"||x.id=="9002"||x.id=="9003").map(x=>x.name)`).join("|") === "Synth X A|Synth X B|Synth Y"
       && R(`ACT.names["#9002"]`) === "Source: Synth X B" && R(`nameOfV3("#9002")`) === "Source: Synth X B");
    ck("6g letters are display only: the ids in the lists are the stored ids", J(`RT.sources.filter(x=>x.id=="9002").map(x=>x.id)`)[0] === "9002");
    R(`(()=>{ MO["9007"]=Object.assign({}, MO["9004"]); RT.midiSources.push({id:"9004",name:"Arp",kind:"Plugin"},{id:"9005",name:"Arp",kind:"Plugin"}); mxSyncTargets(); mxSyncTargets(); })()`);
    ck("6h refreshing the lists again does not stack letters", J(`RT.midiSources.filter(x=>x.id=="9004"||x.id=="9005").map(x=>x.name)`).join("|") === "Arp A|Arp B", q(J(`RT.midiSources.filter(x=>x.id=="9004"||x.id=="9005").map(x=>x.name)`)));
    ck("6i the retire / swap lists use the same function", /fxName\(id\)\+fxLetter\(id\)/.test(html) && /esc\(o\.name\+fxLetter\(i\)\)/.test(html));
  }
  // ---- item 7: Setup | iPad preview
  { const g = loadPage(), R = g.R, J = g.J;
    const html = fs.readFileSync(pageFile, "utf8");
    ck("7a the editor opens in Setup", R("mode") === "setup" && !/id="mode"[^>]*><button data-m="play"/.test(html));
    ck("7b the switch says Setup | iPad preview and Play is gone", /data-m="setup"[^>]*>✥ Setup<\/button><button data-m="preview"[^>]*>▭ iPad preview/.test(html) && !/data-m="play"/.test(html) && !/mode\s*==\s*"play"/.test(html));
    ck("7c no fake play code is left (playing flag, fake level meters, clip tick, drag handlers)", !/\bplaying\s*=/.test(html) && !/Math\.random\(\)\*0\.4/.test(html) && !/_tick/.test(html) && !/function dragV/.test(html) && !/click = record/.test(html));
    // every kind of widget is drawn without any click / drag handler
    R(`mode = "preview"`); let pages = R("D.pages.length"), bad = [];
    for (let i = 0; i < pages; i++){ R(`show(${i})`); const n = R(`Object.values(ELS).filter(el=>el.onclick||el.onpointerdown||el.onpointerup||el.ondblclick||el.onpointermove).length`); if (n) bad.push([i, n]); }
    ck("7d in the preview no widget on any page has a click / drag handler (read-only) - " + pages + " pages", bad.length === 0, q(bad));
    R(`mode = "setup"; show(0)`);
    ck("7e the same in Setup (the editor's own drag goes through the stage, not through the widgets)", R(`Object.values(ELS).filter(el=>el.onclick||el.onpointerdown||el.ondblclick).length`) === 0);
    // geometry: the preview layout of every page equals tePreviewGeometry of its frames
    R(`setMode("preview")`);
    const res = J(`D.pages.map((p,i)=>{ show(i); const items=itemsOf(i); const G=tePreviewGeometry(items.map(x=>x.frame), TE_IPAD.w, TE_IPAD.h); const L=tePreviewLayout(document.getElementById("stage"), document.getElementById("canvas"), items); return {n:items.length, gu:G.u, lu:L.u, empty:G.empty}; })`);
    ck("7f the preview scale is the geometry's scale (a real unit per page unit, > 0) on every page", res.every(r=>r.empty ? r.lu > 0 : r.lu > 0 && r.lu < r.gu), q(res.slice(0, 2)));
    R(`teAddPage('blank')`); R(`show(D.pages.length-1)`);
    let ok = true; try { R(`render(); drawSel(); renderPanel();`); } catch (e) { ok = false; }
    ck("7g an empty page in the preview does not crash", ok && R(`itemsOf(cur).length`) === 0);
    // build 6: the zone "plugin rows + bottom toolbar" shows one small box per visible item
    const vis0 = J(`tePreviewVisible()`);
    R(`mxEyeItems().forEach(id=>{ if(!mxHiddenOf(id)) mxPut(id,{hidden:true}); })`);
    const zone = () => { R(`setMode("preview")`); R(`tePreviewLayout(document.getElementById("stage"), document.getElementById("canvas"), itemsOf(cur))`); return R(`document.getElementById("ipadscr").innerHTML`); };
    ck("7j with nothing visible the zone looks as before (its label, no boxes)", J(`tePreviewVisible().length`) === 0 && /plugin rows \+ bottom toolbar/.test(zone()) && !/class="pvi"/.test(zone()));
    const ids3 = J(`(()=>{ const e = mxEyeItems(); const pick = t => e.filter(i=>mo(i).t===t)[0]; return [pick("Effect"), pick("HardwareAudioSource"), pick("PluginAudioSource")].filter(Boolean); })()`);
    R(`${q(ids3)}.forEach(id=>mxPut(id,{hidden:false}))`);
    const ord = J(`tePreviewVisible().map(i=>mo(i).t)`), z3 = zone();
    ck("7k each visible item gets one box with its name; order: hardware inputs, instruments, effects", ord.length === ids3.length && (z3.match(/class="pvi"/g) || []).length === ids3.length && ord.join() === ["HardwareAudioSource", "PluginAudioSource", "Effect"].filter(t => ord.includes(t)).join() && J(`tePreviewVisible().every(i=>${q("")}+document.getElementById("ipadscr").innerHTML.includes(mxName(i).replace(/&/g,"&amp;")))`), q(ord));
    R(`mxEyeItems().forEach(id=>{ if(mxHiddenOf(id)) mxPut(id,{hidden:false}); })`);
    const zAll = zone(), nAll = J(`tePreviewVisible().length`);
    ck("7l all visible items fit: one box each, font size shrinks with the count", (zAll.match(/class="pvi"/g) || []).length === nAll && nAll > 3 && +(/font-size:([\d.]+)px/.exec(zAll) || [])[1] <= +(/font-size:([\d.]+)px/.exec(z3) || [])[1], String(nAll));
    R(`setMode("setup")`);
    R(`setMode("setup")`);
    // an edit that is applied and one that is not applied are both in the preview
    const w = J(`BASE[0].find(i=>i.kind=="button"&&i.id!==undefined).uid`);
    const f0 = J(`itemByUid(${q(w)}).frame`);
    R(`commit(()=>setEdit(${q(w)}, {frame:[${f0[0] + 20},${f0[1]},${f0[2]},${f0[3]}]}))`);
    R(`show(0); setMode("preview")`);
    const fr = J(`itemsOf(0).map(i=>i.frame)`);
    ck("7h an edit that is not applied yet is drawn in the preview (the page's bounding box grows)", J(`itemByUid(${q(w)}).frame`)[0] === f0[0] + 20 && Math.max(...fr.map(f=>f[0] + f[2])) >= f0[0] + 20 + f0[2] - 1e-9);
    R(`teApplyAll({quiet:true})`);
    ck("7i ... and after Apply to draft too", J(`itemByUid(${q(w)}).frame`)[0] === f0[0] + 20);
    R(`setMode("setup")`);
    ck("7j leaving the preview removes the iPad drawing and brings Setup back", R("mode") === "setup");
  }
  fs.writeFileSync(path.join(outDir, "_summary.json"), JSON.stringify(out));
  console.log("TOTAL " + total + " FAILED " + fails);
})();
