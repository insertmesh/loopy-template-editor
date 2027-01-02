"use strict";
/* test_v022_3_targets.py: the target and parameter fields of the action cards on the real page. node <this> <page> <tests dir> pick|readback <io.json> */
const fs = require("fs"), path = require("path");
const [pageFile, testDir, mode, io] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true});
const R = s => pg.R(s), J = s => JSON.parse(R(`JSON.stringify(${s})`)), q = JSON.stringify;
let fails = 0;
const ck = (label, cond, extra) => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " " + JSON.stringify(extra === undefined ? "" : extra).slice(0, 900))); };
const skip = (label, why) => console.log("     skipped " + label + ": " + why);
const acts = u => J(`((draftOf(${q(u)}).find(b=>b.g=="Press"))||{a:[]}).a`);
const done = () => { ck("no runtime errors", pg.errs.length === 0, pg.errs); process.exit(fails ? 1 : 0); };

if (mode === "readback"){
  const X = JSON.parse(fs.readFileSync(io, "utf8"));
  X.rows.forEach(x => ck("read back: " + x.label, acts(x.uid).length === 1 && acts(x.uid)[0].subj === x.subj, [acts(x.uid).map(a => a.subj), x.subj]));
  done();
}
R("mode='setup'");
const free = J(`(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(it=>{ if (it.kind=='button') o.push(it.uid); })); return o; })()`);
const rows = [];
const take = () => free.shift();
const put = (u, a) => R(`E.drafts = E.drafts || {}; E.drafts[${q(u)}] = [{b:null, g:"Press", a:[${q(a)}]}]`);
const actionFor = k => J(`(()=>{ const r = RA.find(x=>x.target_kinds.includes(${q(k)})); if (!r) return null; const a = makeActionR(r); a.subj = defaultSubj(${q(k)}); return a; })()`);
const html = (u) => R(`(()=>{ const it = itemByUid(${q(u)}), B = draftOf(${q(u)}).find(b=>b.g=="Press"), a = B.a[0]; return targetUI(it, B, a, 0, resolveR(a)); })()`);
const options = (h, attr) => { const m = h.match(new RegExp('<select ' + attr + '[^>]*>([\\s\\S]*?)</select>')); return m ? [...m[1].matchAll(/<option value="([^"]*)"/g)].map(x => x[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")) : []; };
/* what a choice in a field does: the card's own handler */
function pick(u, attr, value){
  R(`(()=>{ const uid = ${q(u)}, el = {dataset:{}, value:${q(value)}, attrs:{}}; const m = ${q(attr)}.match(/^data-(\\w+)(?:="(\\d+)")?$/); el.dataset[m[1]] = m[2] || "";
    const card = {querySelectorAll: s => s.split(",").includes("[data-" + m[1] + "]") ? [el] : [], querySelector: () => null};
    const acts = [draftOf(uid).find(b=>b.g=="Press").a[0]];
    const edit = fn => setDraft(uid, L => fn(L.find(b=>b.g=="Press").a[0]));
    teCardWire(card, {multi:false, acts, pickKey:"x", page:0, edit, target: v => edit(a => { a.subj = v; })});
    if (el.onchange) el.onchange(); else if (el.onclick) el.onclick(); })()`);
}
const keepRow = (u, label, subj) => rows.push({uid: u, label, subj});
const other = (u, attr) => { const a = acts(u)[0].subj.split(":")[0]; return options(html(u), attr).filter(v => v !== a).pop(); };

/* a project without play groups: two stored names stand in, so the field is still picked, saved and read back */
R(`if (!RT.playGroups.length) RT.playGroups.push("Play Group #1", "Play Group #2")`);
/* 1. every target kind: what is picked is the target */
const KINDS = ["effect", "audio_source", "midi_source", "midi_send_target", "bus", "widget", "page", "play_group"];
KINDS.forEach(k => {
  const a = actionFor(k);
  if (!a || !a.subj){ skip(k, "no action or nothing of that kind in the project"); return; }
  const u = take(); put(u, a);
  const h = html(u), listed = options(h, "data-subj");
  let v = listed.filter(x => x !== a.subj).pop();
  if (k === "midi_send_target") v = J(`frMidDests().filter(e=>e.subj && !e.why).map(e=>e.subj)`).filter(x => x !== a.subj).pop();
  if (v === undefined){ skip(k, "only one target"); keepRow(u, k, a.subj); return; }
  pick(u, "data-subj", v);
  ck(k + ": the picked target is the action's target", acts(u)[0].subj === v, [acts(u)[0].subj, v]);
  ck(k + ": one field, no kind list when there is one kind", /<select data-tk style="display:none">/.test(h) || (h.match(/<select data-tk>([\s\S]*?)<\/select>/)[1].match(/<option/g) || []).length > 1, h.slice(0, 200));
  keepRow(u, k, v);
});
/* an audio input (hardware) as well as an instrument */
{ const inp = J(`RT.sources.filter(x=>!x.au).map(x=>"#"+x.id)`), a = actionFor("audio_source");
  if (a && inp.length){ const u = take(); put(u, a); pick(u, "data-subj", inp[inp.length - 1]); ck("audio input: the picked input is the target", acts(u)[0].subj === inp[inp.length - 1]); keepRow(u, "audio input", inp[inp.length - 1]); }
  else skip("audio input", "none"); }

/* 2. parameters above position 40 */
[["effect_parameter", "RT.effects"], ["audio_source_parameter", "RT.sources"]].forEach(([k, list]) => {
  const a = actionFor(k), id = J(`(${list}.find(x=>teParList(x.id).length > 41)||{}).id || null`);
  if (!a || !id){ skip(k, "no plugin with more than 40 parameters"); return; }
  const u = take(); put(u, Object.assign(a, {subj: "#" + id + ":"}));
  const L = options(html(u), 'data-epp="0"'), all = J(`teParList(${q(String(id))})`);
  ck(k + ": the list holds every parameter of the plugin", all.every(x => L.includes(x)) && L.length >= all.length, [L.length, all.length]);
  const v = all[all.length - 2];
  pick(u, 'data-epp="0"', v);
  ck(k + ": parameter number " + (all.length - 1) + " is stored", acts(u)[0].subj === "#" + id + ":" + v, [acts(u)[0].subj, v]);
  keepRow(u, k + " above 40", "#" + id + ":" + v);
});

/* 3. the order: readable names by alphabet, then numbers by number */
{ const o = J(`teParOrder(["10","forward_param_17","oscMix","2","Bass"].map(v=>({v, text:v}))).map(x=>x.v)`);
  ck("order: names by alphabet ignoring capitals, then numbers by number", JSON.stringify(o) === JSON.stringify(["Bass", "oscMix", "2", "10", "forward_param_17"]), o);
  const n = J(`teParOrder([{v:"1", text:"1"}, {v:"9", text:"Dry/Wet"}, {v:"8", text:"dictator"}]).map(x=>x.v)`);
  ck("order: a number with a confirmed name counts as a name", JSON.stringify(n) === JSON.stringify(["8", "9", "1"]), n); }

/* 4. titles, copies, shared plugins */
const info = id => J(`teTgInfo("#" + ${q(String(id))}, "x")`);
const titles = J(`teTgSecs().filter(Boolean)`);
ck("titles: Bus, Input, Color, Multiple places", JSON.stringify(titles) === JSON.stringify(["Bus", "Input", "Color", "Multiple places"]), titles);
{ const fx = J(`RT.effects.map(e=>({id:e.id, name:e.name, n:[...new Set(fxOwners(e.id).map(x=>x[0]))].length, t:(mo((fxOwners(e.id)[0]||[])[0])||{}).t, strips:[...new Set(fxOwners(e.id).map(x=>x[0]))].map(s=>mxName(s))}))`);
  const bad = fx.filter(e => info(e.id).sec !== (e.n > 1 ? "Multiple places" : ({Group: "Color", AudioBus: "Bus", HardwareAudioSource: "Input", PluginAudioSource: "Input"})[e.t] || ""));
  ck("titles: every effect stands under the kind of strip it sits on, or under Multiple places", !bad.length, bad.slice(0, 3));
  const multi = fx.filter(e => e.n > 1);
  ck("a plugin in several places is listed once, with all its places", multi.every(e => fx.filter(x => x.id === e.id).length === 1 && JSON.stringify(info(e.id).places.map(p => p.name)) === JSON.stringify(e.strips)), multi.slice(0, 2));
  if (!multi.length) skip("shared plugin", "none in the project");
  const names = fx.map(e => e.name);
  ck("two copies of a plugin have different names in the list", new Set(names).size === names.length, names.filter((n, i) => names.indexOf(n) !== i));
  const copy = fx.find(e => / B$/.test(e.name)), a = actionFor("effect");
  if (copy && a){ const u = take(); put(u, a); pick(u, "data-subj", "#" + copy.id); ck("the chosen copy is the one stored", acts(u)[0].subj === "#" + copy.id); keepRow(u, "the B copy", "#" + copy.id); }
  else skip("the B copy", "no second copy"); }

/* 5. a stored target or parameter the editor does not know stays */
{ const a = actionFor("effect_parameter"), b = actionFor("bus");
  if (a){ const u = take(), id = a.subj.split(":")[0]; put(u, Object.assign(a, {subj: id + ":zz_unknown"}));
    const h = html(u);
    ck("an unknown parameter is selected in the field and kept", h.includes('<option value="zz_unknown" selected>zz_unknown') && acts(u)[0].subj === id + ":zz_unknown", h.slice(0, 600));
    keepRow(u, "unknown parameter", id + ":zz_unknown"); }
  if (b){ const u = take(); put(u, Object.assign(b, {subj: "#999999"})); ck("a target that is not in the project is selected in the field", /<option value="#999999" selected>/.test(html(u)) && acts(u)[0].subj === "#999999"); R(`delete E.drafts[${q(u)}]`); } }

/* 6. switching the target */
{ const a = actionFor("effect_parameter");
  const F = J(`(()=>{ const L = RT.effects.map(e=>({id:String(e.id), comp:mo(e.id).comp, ids:teParList(e.id)})).filter(e=>e.ids.length);
    let same=null, named=null, none=null;
    for (const x of L) for (const y of L){ if (x.id===y.id) continue;
      if (x.comp===y.comp){ if (!same) same=[x.id, y.id, x.ids[0]]; continue; }
      for (const p of x.ids){ const n = teParReadable(x.id, p); if (!n) continue; const hit = teParByName(y.id, n);
        if (hit && !named && hit !== p) named=[x.id, y.id, p, hit]; if (!hit && !none) none=[x.id, y.id, p]; }
    }
    return {same, named, none}; })()`);
  const go = (label, c, want) => { if (!a || !c){ skip(label, "no such pair of plugins"); return; }
    const u = take(); put(u, Object.assign({}, a, {subj: "#" + c[0] + ":" + c[2]})); pick(u, 'data-ep="0"', "#" + c[1]);
    ck(label, acts(u)[0].subj === "#" + c[1] + ":" + want, [acts(u)[0].subj, c]); keepRow(u, label, "#" + c[1] + ":" + want); };
  go("switch to a copy of the same plugin: the parameter stays", F.same, F.same && F.same[2]);
  go("switch to another plugin with a parameter of the same name: that parameter", F.named, F.named && F.named[3]);
  go("switch to a plugin without that parameter: empty", F.none, "");
  /* several widgets: the same, one undo step */
  if (a && F.none){ const u = take(), v = take(); [u, v].forEach(x => put(x, Object.assign({}, a, {subj: "#" + F.none[0] + ":" + F.none[2]})));
    R(`mSelG = "Press"; spSetTarget(spGroups([itemByUid(${q(u)}), itemByUid(${q(v)})], "Press")[0], ${q("#" + F.none[1])})`);
    ck("several widgets: the target is set on all, the parameter is empty", [u, v].every(x => acts(x)[0].subj === "#" + F.none[1] + ":"), [acts(u), acts(v)]);
    [u, v].forEach(x => keepRow(x, "several widgets, empty parameter", "#" + F.none[1] + ":")); } }

/* 7. drawing every card changes nothing */
{ const before = J(`Object.keys(BYUID).map(u=>JSON.stringify(draftOf(u)))`);
  R(`Object.keys(BYUID).forEach(u=>(draftOf(u)||[]).forEach(b=>b.a.forEach((a,i)=>targetUI(itemByUid(u), b, a, i, resolveR(a)))))`);
  ck("drawing the field of every action changes no action", JSON.stringify(before) === JSON.stringify(J(`Object.keys(BYUID).map(u=>JSON.stringify(draftOf(u)))`))); }

R("E.actions = {}; teApplyAll({quiet:true})");
fs.writeFileSync(io, JSON.stringify({rows, payload: J("teBuildPayload()")}));
done();
