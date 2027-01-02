/* ---- Find & replace: the popup with a Type, filters, a result list, "Select ticked" and "Replace…".
   Takes the place of the 06_bulk dialog (make_page.py cuts that part out and puts this file in its place).
   Kept from the old dialog (defined before this file): frTargets, frMatch, frUids, frShown, frSw, frMenuScope, the entry points.
   Types: Widget / clip, Plugin, Target, Action, Gesture, Controller bindings, MIDI. Everything shown is by name, never by object number.
   Name matching ignores capitals everywhere. */

const FR_NAMEMODES = [["is", "is exactly"], ["has", "contains"], ["not", "does not contain"]];
const FR_ANY = "@any";                                                // the "Any" entry of the What list: no restriction on that field
const FR_SWAPS = [["slider:fader", "Slider (fader)"], ["slider:dial", "Slider (dial)"], ["rotaryencoder", "Rotary encoder"]];   // the widget kinds a swap can start from / end at (only these: see lp_core.retype_raw)
const FR_CLIPS = [["track:audio:loop", "Audio loop"], ["track:audio:oneshot", "Audio one-shot"], ["track:midi:loop", "MIDI loop"], ["track:midi:oneshot", "MIDI one-shot"]];   // the four clip kinds of the palette; a swap keeps audio / MIDI and flips loop / one-shot (lp_core.retype_clip)
const FR_WIDGETS = [["button", "Button"], ["buttongrid", "Button grid"], ["clipslicer", "Clip slicer"], ["tutorial", "Info"], ["rotaryencoder", "Rotary encoder"], ["slider:dial", "Slider (dial)"],
  ["slider:fader", "Slider (fader)"], ["steppeddial", "Stepped dial"], ["text", "Text"], ["xypad", "XY pad"]];   // the 10 widget kinds the left palette offers
let FR_LAST = null;                                                   // the last search (its state; FR.sig = the project state it was made on)
/* "Target strip": the kind of mixer strip an action reaches; an effect or a send counts for the strip it sits on */
const FR_STRIPS = [["color", "Color groups", ["Group", "GroupAudioSource", "GroupMIDIDestination"]], ["bus", "Buses", ["AudioBus", "MasterOutputChannel"]],
  ["input", "Inputs", ["HardwareAudioSource"]], ["source", "Sources", ["PluginAudioSource"]], ["midi", "MIDI tracks", ["KeyboardMIDISource", "CoreMIDISource", "PluginMIDISource", "GroupMIDISource"]]];
const frStripOf = t=>{ const s = FR_STRIPS.find(x=>x[2].indexOf(t) >= 0); return s ? s[0] : ""; };
function frStripList(){                                               // [[key, name]]: only the kinds the project has
  const have = new Set(mxOrder().map(id=>frStripOf(mo(id).t)));
  return FR_STRIPS.filter(x=>have.has(x[0])).map(x=>[x[0], x[1]]);
}
function frReach(subj){                                               // the strip kinds one target string reaches
  const s = String(subj == null ? "" : subj).trim(), out = new Set(), add = id=>{ const o = mo(id); if (!o) return false;
    if (o.t == "Effect") fxOwners(id).forEach(x=>out.add(frStripOf(mo(x[0]).t))); else out.add(frStripOf(o.t)); return true; };
  const pl = s.match(/^Plugin:#(\d+)/);
  if (pl) add(pl[1]);
  else if (!/^Endpoint:/.test(s)) s.split(",").forEach(t=>{ t = t.trim();
    if (/^Group #\d+/.test(t)) { out.add("color"); return; }
    const m = t.match(/^#(\d+)/); if (!m || add(m[1])) return;
    const it = itemByUid(m[1]) || BYID[m[1]]; if (it && it.kind == "track" && trackGid(it)) out.add("color"); });
  out.delete("");
  return out;
}
function frStripOk(r, st){
  if (r.bnd) return r.subs.some(s=>frReach(s).has(st));
  if (r.w) return (draftOf(r.uid) || []).some(b=>(b.a || []).some(a=>frReach(a.subj).has(st)));
  return frReach(r.old).has(st);
}
function frLab(it){ return String(it && it.label != null ? it.label : "").replace(/^\(no label\)$/, "").trim(); }   // a name; "(no label)" is the page's stand-in for an empty one
function frKK(it){                                                    // the widget / clip kind as the Widget type tells them apart
  if (it.kind == "track") return "track:" + (it.midiclip ? "midi" : "audio") + ":" + (it.loop === false ? "oneshot" : "loop");
  return it.kind == "slider" ? "slider:" + (it.style == "dial" ? "dial" : "fader") : it.kind; }
function frKW(kk){ const s = FR_SWAPS.find(x=>x[0] == kk) || FR_CLIPS.find(x=>x[0] == kk); return s ? s[1] : (KINDNAME[kk] || kk); }
function frKindOk(it, k){ return k === frKK(it) || k === it.kind; }  // a kind filter value: the exact kind, or (older callers) the plain item kind
function frItemColours(it){                                           // the Loopy Colors of a widget: a clip's own, else the ones its actions point at
  if (it.kind == "track"){ const g = trackGid(it); return g ? [String(g)] : []; }
  const out = [];
  (draftOf(it.uid) || []).forEach(b=>(b.a || []).forEach(a=>String(a.subj == null ? "" : a.subj).split(",").forEach(p=>{
    const m = p.trim().match(/^Group #(\d+)/); if (m && out.indexOf(m[1]) < 0) out.push(m[1]); })));
  return out;
}
function frWName(r, it){ return r.hw ? (r.device + " · " + r.prof + " · " + r.trig) : (it ? (frLab(it) || KINDNAME[it.kind] || it.kind) : "a deleted widget"); }
function frAllUids(){ return Object.keys(BYUID).concat(E.added.map(a=>a.uid)); }
function frEach(fn, all){                                             // fn(uid, it, bi, ai, block, action) for every action of the widgets in scope
  (all ? frAllUids() : frUids()).forEach(uid=>{ const it = itemByUid(uid); if (!it || (E.edits[uid] && E.edits[uid].deleted)) return;
    (draftOf(uid) || []).forEach((b, bi)=>(b.a || []).forEach((a, ai)=>fn(uid, it, bi, ai, b, a))); });
}
function frARow(uid, bi, ai, b, a){ return {uid:uid, bi:bi, ai:ai, g:b.g, act:aName(a), old:String(a.subj == null ? "" : a.subj), draft:!!(E.drafts && E.drafts[uid])}; }
function frItems(){                                                   // the widgets / clips in scope, as merged items (deleted ones left out)
  return frUids().map(uid=>itemByUid(uid)).filter(it=>it && !(E.edits[it.uid] && E.edits[it.uid].deleted));
}
function frWidgetKinds(){                                             // [[key, name]]: the 10 widget kinds of the palette and the 4 clip kinds, whether or not the project has them
  return FR_WIDGETS.concat(FR_CLIPS);
}
function frStripIds(t){                                               // the instrument / MIDI plugin strips of the project, new ones included
  return Object.keys(MO).concat(Object.keys(teMxAdd())).filter(i=>(mo(i) || {}).t == t && !isDelMx(i)).map(String);
}
function frPlugGroups(){                                              // every plugin of the project, by kind: Instruments (AUv3 instruments), MIDI (MIDI plugins), Effects (as the Plugin swap groups them)
  const by = {}, out = [];
  const L = rpGroups();
  L.named.concat(L.dead).forEach(g=>{ const x = {key:g.key, name:g.name, grp:"Effects", ids:g.ids.map(String), dead:!!g.dead, unit:"slot"}; by[x.key] = x; out.push(x); });
  const own = (t, pre, grp, keyOf)=>{ const m = {};
    frStripIds(t).forEach(i=>{ const o = mo(i), k = pre + keyOf(o), g = m[k] || (m[k] = {key:k, name:o.name || "?", grp:grp, ids:[], dead:false, unit:"instance"}); g.ids.push(i); });
    Object.keys(m).sort((a, b)=>String(m[a].name).toLowerCase() < String(m[b].name).toLowerCase() ? -1 : 1).forEach(k=>{ by[k] = m[k]; out.push(m[k]); }); };
  own("PluginAudioSource", "inst:", "Instruments", o=>o.comp || o.name || "?");
  own("PluginMIDISource", "midi:", "MIDI", o=>o.name || "?");
  return {by:by, all:out};
}
const FR_DEL = "@del", FR_SKIP = "@skip", FR_MERGE = "@merge";
function frTokOf(t){ const m = String(t).trim().match(/^#(\d+)(?::(.*))?$/); return m ? {id:m[1], p:m[2] == null ? null : m[2]} : null; }
function frParIds(id){ const L = teParAll(id); return L.length ? L : rpNames(id); }   // every parameter of a plugin, not only those with a stored value
function frKnown(ids){                                                // the parameters of these plugin instances, each once
  const out = new Map(); ids.forEach(id=>frParIds(id).forEach(n=>{ if (!out.has(n.toLowerCase())) out.set(n.toLowerCase(), n); })); return [...out.values()]; }
const frLibObj = C=>({t:C.grp == "Effects" ? "Effect" : C.grp == "MIDI" ? "PluginMIDISource" : "PluginAudioSource", comp:C.grp == "Effects" ? C.lib.identifier : String(C.lib.identifier).replace(/^AudioUnit\./, "")});
function frNewIds(){                                                  // the plugin the parameter names are matched against
  const g = frPG(); if (!g) return [];
  const S = FR.repl && FR.repl != FR_MERGE ? frSwapGroup(FR.repl) : null, src = S ? frSwapSrc() : null;
  return src !== null ? [src] : (S ? S.ids : []);
}
function frNewKnown(){
  const S = FR.repl && FR.repl != FR_MERGE ? frSwapGroup(FR.repl) : null, src = S && S.grp == "Effects" ? frSwapSrc() : null;
  if (S && S.lib) return teParAll(frLibObj(S));
  return src !== null ? frParIds(src) : frKnown(frNewIds());   // a swap: the parameters of the copied plugin
}
function frUsedParams(){                                              // [{k, name, n}]: the parameters named by the copies that change, one entry per name (capitals ignored)
  const g = frPG(), out = [], seen = {}; if (!g) return out;
  const ids = frPlugIds();
  frCollectAll(ids).forEach(r=>{
    String(r.old).split(",").forEach(t=>{ const x = frTokOf(t); if (!x || x.p == null || ids.indexOf(x.id) < 0) return;
      const k = x.p.toLowerCase(); if (!seen[k]){ seen[k] = {k:k, name:x.p, n:0, olds:[]}; out.push(seen[k]); } seen[k].n++; seen[k].olds.push("#" + x.id); }); });
  return out;
}
function frSlotBuses(subjs, n){                                       // the buses slot n sends to on these targets
  const out = []; teSendStrips({subj:(subjs || []).filter(Boolean).join(",")}).forEach(id=>{ const sd = (teSendsOf(id) || [])[n - 1], b = sd ? String(frSendBus(sd)) : ""; if (b && out.indexOf(b) < 0) out.push(b); });
  return out;
}
function frMatchParam(name, known, picked, olds, to){                 // what was picked, else the same name on the new target (capitals ignored), else ""; a send (olds, to given): the send to the same bus, never the same slot
  if (picked) return known.find(n=>n.toLowerCase() == String(picked).toLowerCase()) || picked;   // typed with other capitals: the known spelling
  const m = teSendOf(name), was = m && to ? frSlotBuses(olds, m.n) : [];
  const has = t=>teSendStrips({subj:t}).some(id=>teSendsOf(id));
  if (m && to && has(to) && !teSendBusOf(teSendStrips({subj:(olds || []).join(",")}), m.n)) return "";   // no known bus (the strip is gone): it has to be picked
  if (m && to && has((olds || []).filter(Boolean).join(",")) && has(to))
    return was.length != 1 ? "" : known.find(n=>{ const k = String(n).match(/^Send (\d+)$/i), b = k ? frSlotBuses([to], +k[1]) : []; return b.length == 1 && b[0] == was[0]; }) || "";
  // from one plugin to another: the rule of the action cards (teKeepPar): the same plugin keeps it, another one has it only by the same name
  const nid = to && typeof to == "object" ? to : (String(to || "").match(/^#(\d+)$/) || [])[1];
  const oids = (olds || []).map(t=>(String(t).match(/^#(\d+)/) || [])[1]).filter(x=>x && !STRIP_T.includes((mo(x) || {}).t) || ["PluginAudioSource", "PluginMIDISource"].includes((mo(x) || {}).t));
  if (!m && nid && oids.length && teParList(nid).length && (teParNumOnly(name) || oids.some(x=>teParList(x).includes(name)))){   // not a strip's own "Gain" …
    const kept = [...new Set(oids.map(x=>teKeepPar(x, name, nid).toLowerCase()))];
    return kept.length == 1 && kept[0] ? known.find(n=>n.toLowerCase() == kept[0]) || "" : "";
  }
  return known.find(n=>n.toLowerCase() == String(name).toLowerCase()) || "";
}
function frLineVal(L){                                                // the new parameter of one line (Plugin type)
  const S = FR.repl && FR.repl != FR_MERGE ? frSwapGroup(FR.repl) : null, src = S && !S.lib ? frSwapSrc() : null;
  const to = S && S.lib ? frLibObj(S) : src !== null ? "#" + src : "";
  return frMatchParam(L.name, frNewKnown(), (FR.pmap || {})[L.k], to ? L.olds : [], to);
}
function frParamTableHTML(lines, o){                                  // old -> new, one line per old parameter; also used by Fix all (lib/fix_all_page.js)
  let h = '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:4px">';
  lines.forEach(x=>{ const known = o.known(x), v = o.val(x);
    const opts = teParOrder(known.map(n=>({v:n, text:o.label(n, x, true)}))).map(p=>'<option value="'+esc(p.v)+'"'+(v == p.v ? " selected" : "")+'>'+esc(p.text)+'</option>').join("")
      + '<option value="'+FR_DEL+'"'+(v == FR_DEL ? " selected" : "")+'>delete these actions</option>'
      + (o.skip ? '<option value="'+FR_SKIP+'"'+(v == FR_SKIP ? " selected" : "")+'>don\'t replace this one</option>' : "");
    const tag = !known.length ? '<span style="color:#cc6">parameter not known yet</span>' : (!v ? '<span style="color:#f88">pick one</span>' : "");
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px">'+esc(o.label(x.name, x))+' <span style="color:var(--dim)">('+x.n+')</span></td><td>→</td>'
      + '<td style="padding:3px"><select data-tl="par" data-frl="'+esc(x.k)+'" style="min-width:0;max-width:100%"><option value="">- pick one -</option>'+opts+'</select> '+tag+'</td></tr>'; });
  return h + '</table>';
}
function frLinesOk(){ return frUsedParams().every(L=>!!frLineVal(L)); }
function frMergeIds(){ const g = frPG(); return g ? g.ids.filter(id=>id == FR.mowner || !FR.mskip || !FR.mskip.has(id)) : []; }
function frPlOk(){
  const g = frPG(); if (!g || !FR.repl) return false;
  if (FR.repl == FR_MERGE) return g.grp == "Effects" && !!g.key && g.ids.length > 1 && !!FR.mowner && frMergeIds().length > 1;
  const S = frSwapGroup(FR.repl);
  return !!S && (!!S.lib || frSwapSrc() !== null) && frPlugIds().length > 0 && frLinesOk();
}
function frOrig(id){                                                  // the instance in the file that carries the plugin this one has now (null: only in the library)
  if (MO[id]){ const p = ((E.mx||{}).p||{})[id]; return p && p.lib ? null : teOrigin(id); }
  const add = teMxAdd(); let o = add[id], n = 0;
  while (o && o.copyOf && n++ < 20){ if (MO[o.copyOf]) return frOrig(o.copyOf); o = add[o.copyOf]; }
  return null;
}
function frSrcIds(S){                                                 // the instances of a plugin group whose state can be copied by a swap
  const out = [...new Set((S.file ? S.ids : S.ids.map(frOrig)).filter(x=>x !== null && MO[x]))];   // a file group already names the originals
  return S.grp != "Effects" ? out : out.filter(id=>rpState(MO[id]) == "inline");
}
function frFileGroups(){                                              // the plugins the FILE holds, whatever the draft has swapped them to (same keys as frPlugGroups)
  const by = {};
  Object.keys(MO).forEach(i=>{ const o = MO[i]; if (isDelMx(i)) return;
    const k = o.t == "Effect" ? (o.comp || o.name || "?") : o.t == "PluginAudioSource" ? "inst:" + (o.comp || o.name || "?") : o.t == "PluginMIDISource" ? "midi:" + (o.name || "?") : null;
    if (k === null) return;
    const g = by[k] || (by[k] = {key:k, name:o.name || "?", grp:o.t == "Effect" ? "Effects" : o.t == "PluginAudioSource" ? "Instruments" : "MIDI", ids:[], unit:o.t == "Effect" ? "slot" : "instance", file:true});
    g.ids.push(String(i)); });
  return by;
}
function frSwapGroup(key){                                            // a plugin that can be swapped in: from the library, one in use, else one the draft swapped away
  if (String(key).indexOf("lib:") === 0){ const g = frPG(), x = g && frLibPlugins(g.grp).find(y=>y[0] == key);
    return x ? {key:key, name:x[1], grp:g.grp, ids:[], lib:x[2]} : null; }
  return frPlugGroups().by[key] || frFileGroups()[key] || null; }
function frSwapSrc(){                                                 // the instance whose plugin identity is copied
  const S = frSwapGroup(FR.repl); if (!S || S.lib) return null;
  const ok = frSrcIds(S); return ok.length ? (ok.find(id=>MO[id].on !== false) || ok[0]) : null;
}
function frSwapOptions(){                                             // the plugins of the same group that can take the place: the project's [[key, label]]
  const g = frPG(); if (!g) return [];
  return frPlugGroups().all.filter(x=>x.grp == g.grp && x.key !== g.key && !x.dead && frSrcIds(x).length && !teArchivedId(frSrcIds(x)[0]))
    .map(x=>[x.key, x.name + " (" + x.ids.length + " " + x.unit + (x.ids.length == 1 ? "" : "s") + ")"]);
}
function frInstLabel(id){ return fxName(id) + fxLetter(id) + (plWhere(id) ? " · " + plWhere(id) : ""); }
const FR_FAMILY = {Effects:"effect", Instruments:"audio_source", MIDI:"midi_source"};   // the catalog's target kind of each plugin group
const frOwners = id=>[...new Set(fxOwners(id).map(x=>String(x[0])))].sort();
const frOnStrips = (strips)=>[...new Set([].concat(...strips.map(s=>{ const o = mo(s) || {}; return (o.pre || []).concat(o.post || []).map(String); })))];
function frStripNames(L){ const n = L.map(mxName); return n.slice(0, 3).join(", ") + (n.length > 3 ? " +" + (n.length - 3) : ""); }
function frStripTakes(s){ const o = mo(s) || {}; return !isNewMx(s) && !!MX_PATCH_TYPES[o.t] && MX_PATCH_TYPES[o.t].indexOf("pre") >= 0; }
function frNewEffect(C){                                              // the row of a new instance of plugin group C (null: nothing to make it from)
  if (!C.lib && C.ids.some(teArchivedId)) return null;                   // in the Archive: no new instance of it
  if (C.lib) return {t:"Effect", name:C.name, comp:C.lib.identifier, builtin:C.lib.form == "builtin", on:true, params:{}, lib:C.lib.key};
  for (const id of C.ids){ const o = mo(id); if (mxBlobFrom(o.comp) !== null) return {t:"Effect", name:o.name, comp:o.comp, builtin:!!o.builtin, on:true, params:{}}; }
  for (const id of C.ids){ const a = teMxAdd()[id]; if (a && a.lib) return {t:"Effect", name:a.name, comp:a.comp, builtin:!!a.builtin, on:true, params:{}, lib:a.lib}; }
  return null;
}
function frCandState(C, locs){                                        // {state: "ok" | "add" | "no", why, addTo: [strips that get the plugin]}
  const miss = locs.filter(L=>!frOnStrips(L.strips).some(id=>C.ids.indexOf(id) >= 0));
  if (!miss.length) return {state:"ok", why:"", addTo:[], miss:[]};
  const addTo = [];
  miss.forEach(L=>L.strips.forEach(s=>{ if (addTo.indexOf(s) < 0) addTo.push(s); }));   // a shared effect: the new one is shared by the same strips
  const no = addTo.find(s=>!frStripTakes(s));
  if (no !== undefined) return {state:"no", why:"can't be added to " + mxName(no) + " before it is saved", addTo:addTo, miss:miss};
  if (!frNewEffect(C)) return {state:"no", why:"no copy to add from", addTo:addTo, miss:miss};
  if (!TE_WRITER_NEW_FX) return {state:"no", why:"not on " + frStripNames(addTo) + "; add it there and save first", addTo:addTo, miss:miss};
  return {state:"add", why:"", addTo:addTo, miss:miss};
}
function frRewrite(rows, mapTok){                                     // re-point / delete the plugin targets of these rows (widget actions -> drafts, hardware bindings -> hardware drafts); the caller is inside commit()
  const per = {}, hw = [];
  rows.forEach(r=>{ const toks = String(r.old).split(",").map(x=>x.trim()).filter(Boolean), out = []; let ch = false;
    toks.forEach(t=>{ const n = mapTok(t); if (n === undefined) out.push(t); else { ch = true; if (n !== null) out.push(n); } });
    if (!ch) return; r.nsubj = out.join(","); r.gone = !out.length;
    if (r.hw) hw.push(r); else (per[r.uid] = per[r.uid] || []).push(r); });
  E.drafts = E.drafts || {}; E.hwd = E.hwd || {};
  let nDel = 0;
  Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid)), gone = [];
    per[uid].forEach(r=>{ const B = L[r.bi]; if (!B || !B.a || !B.a[r.ai]) return; if (r.gone) gone.push([r.bi, r.ai]); else B.a[r.ai].subj = r.nsubj; });
    gone.sort((a, b)=>b[0] - a[0] || b[1] - a[1]).forEach(x=>{ L[x[0]].a.splice(x[1], 1); nDel++; });
    for (let b = L.length - 1; b >= 0; b--) if (!(L[b].a || []).length) L.splice(b, 1);
    E.drafts[uid] = L; });
  hw.forEach(r=>{ const e = {key:r.key, prof:r.prof, dev:r.dev, i:r.i, j:r.j, subj:r.gone ? r.old : r.nsubj, trig:r.trig, device:r.device, act:r.act, old:r.old};
    if (r.gone){ e.del = true; nDel++; } E.hwd[r.key] = e; });
  return {widgets:Object.keys(per).length, hw:hw.length, del:nDel};
}
function frDropAim(cut){                                             // as Save does: what OTHER objects and controller bindings aim at these is removed
  const groups = new Map();
  frCollectAll(cut).forEach(r=>{ const own = r.hw ? "" : String(itemByUid(r.uid).id), k = cut.indexOf(own) >= 0 ? own : "";
    if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const out = {del:0, hw:0};
  groups.forEach((rows, own)=>{ const res = frRewrite(rows, t=>{ const x = frTokOf(t); return x && x.id != own && cut.indexOf(x.id) >= 0 ? null : undefined; });
    out.del += res.del; out.hw += res.hw; });
  return out;
}
function frDropOrphan(fid){ if (fxOwners(fid).length) return; const x = mxE(); if (MO[fid]) x.del[fid] = true; else delete x.add[fid]; }
function frCollectAll(ids){                                           // every action and hardware binding of the project that targets one of these plugin ids (not limited by the Where / hardware choices)
  const rows = [], hit = s=>String(s == null ? "" : s).split(",").some(t=>{ const x = frTokOf(t); return x && ids.indexOf(x.id) >= 0; });
  frEach((uid, it, bi, ai, b, a)=>{ if (hit(a.subj)) rows.push(frARow(uid, bi, ai, b, a)); }, true);
  hwScanRows().forEach(r=>{ if (hit(r.old)) rows.push(r); });
  return rows;
}
function frApplyPlug(){
  const g = frPG(); if (!g || !frPlOk()) return;
  const T = {nSwap:0, r:null};
  if (FR.repl == FR_MERGE){
    const own = FR.mowner, gone = frMergeIds().filter(id=>id != own);
    commit(()=>{
      T.r = frRewrite(frCollectAll(gone), t=>{ const x = frTokOf(t); return x && gone.indexOf(x.id) >= 0 ? "#" + own + (x.p == null ? "" : ":" + x.p) : undefined; });
      mxOrder().forEach(sid=>{ ["pre", "post"].forEach(w=>{ const L = (mo(sid)[w] || []); if (!gone.some(id=>L.includes(id))) return;
        const out = []; L.forEach(f=>{ const n = gone.includes(f) ? own : f; if (!out.includes(n)) out.push(n); }); mxPut(sid, {[w]:out}); }); });
      gone.forEach(frDropOrphan); });
    toast("Merged " + gone.length + " instance(s) into " + fxName(own) + fxLetter(own), "Ctrl+Z = undo");
    closeModal(); return;
  }
  const S = frSwapGroup(FR.repl), ids = frPlugIds(), vals = {};
  frUsedParams().forEach(L=>{ vals[L.k] = frLineVal(L); });
  commit(()=>{
    T.r = frRewrite(frCollectAll(ids), t=>{ const x = frTokOf(t); if (!x || ids.indexOf(x.id) < 0) return undefined;
      const v = x.p == null ? "" : vals[x.p.toLowerCase()]; if (v == FR_DEL) return null;
      return !v || v == FR_SKIP ? undefined : "#" + x.id + ":" + v; });
    if (S.lib){ const e = S.lib; ids.forEach(id=>{ const patch = {name:g.grp == "Effects" ? e.title || S.name : e.orig || S.name, comp:g.grp == "Effects" ? e.identifier : String(e.identifier).replace(/^AudioUnit\./, ""), lib:e.key};
        if (g.grp == "Effects") Object.assign(patch, {params:{}, builtin:e.form == "builtin"}); else patch.module = patch.name;
        mxPut(id, patch); T.nSwap++; }); }
    else { const src = frSwapSrc(); ids.forEach(id=>{ const o = {blobFrom:src}; if (g.grp == "Effects" && MO[id] && rpState(MO[id]) == "external") o.dropResource = true; mxPut(id, o); T.nSwap++; }); } });
  toast("Replaced " + g.name + " by " + S.name + " (" + T.nSwap + " " + g.unit + (T.nSwap == 1 ? "" : "s") + ")", "Ctrl+Z = undo");
  closeModal();
}
function frNewLabel(l, ft, mode, repl){                               // the new name: "is exactly" = the whole name, "contains" = the matched part(s); new text exactly as typed
  if (mode == "is") return repl;
  return l.replace(new RegExp(ft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), ()=>repl);
}
function frFxCand(){                                                 // the effect picked under "Replace with": one of the project, or one of the library that the project lacks
  const m = String(FR.repl || "").match(/^fx:([\s\S]+)$/); if (!m) return null;
  if (m[1].indexOf("lib:") === 0){ const x = frLibPlugins("Effects").find(y=>y[0] == m[1]); return x ? {key:m[1], name:x[1], grp:"Effects", ids:[], lib:x[2]} : null; }
  return frPlugGroups().by[m[1]] || null;
}
const frFxKnown = (C, L)=>C.lib ? teParAll(frLibObj(C)) : fxKnownParams("#" + C.ids[0], L.src, L);
function frFxLines(){ const C = frFxCand(); if (!C) return [];
  return fxLines(frFitRows(frTicked().map(x=>x.r)).filter(x=>x.par && x.t.kind == "effect" && C.ids.map(String).indexOf(x.t.id) < 0)); }
function frFxVal(L){ const C = frFxCand(); return frMatchParam(L.name, frFxKnown(C, L), (FR.pmap || {})[L.k], L.olds, C.lib ? frLibObj(C) : "#" + C.ids[0]); }
function frFxPlan(){                                                  // every row goes to the picked effect on its own strip: {by, n, ok, locs: strips with two copies, addTo, olds}
  const C = frFxCand(), out = {by:{}, n:0, ok:false, locs:{}, addTo:[], olds:new Set()}; if (!C) return out;
  const ids = C.ids.map(String), vals = {}; let blocked = false;
  frFxLines().forEach(L=>{ vals[L.k] = frFxVal(L); });
  frTicked().forEach(({r, i})=>{
    const a = clone(r.a), toks = String(a.subj == null ? "" : a.subj).split(",").map(x=>x.trim()).filter(Boolean), add = [], words = [], olds = [];
    let why = "", hit = false;
    for (const t of r.m){
      if (t.kind != "effect") continue;
      hit = true; if (ids.indexOf(t.id) >= 0) continue;
      const st = frOwners(t.id); if (!st.length){ why = "on no strip"; break; }
      const v = t.par ? vals[t.psrc + "|" + t.par.toLowerCase()] : "", at = toks.indexOf(t.tok);
      if (v === FR_DEL){ if (at >= 0){ olds.push(t.name); toks.splice(at, 1); } continue; }   // nothing to point at: no plugin is added for it
      if (C.lib && t.par && !v){ why = "parameter not known yet"; break; }   // this action stays; the others go on
      const key = st.join("+"), have = frOnStrips(st).filter(id=>ids.indexOf(id) >= 0);
      let to = have[0];
      if (have.length > 1){ out.locs[key] = {key:key, strips:st, have:have}; to = (FR.pick || {})[key];
        if (have.indexOf(to) < 0){ why = "pick one"; blocked = true; break; } }
      else if (!have.length){
        const S = frCandState(C, [{strips:st, olds:[t.id]}]), one = !C.lib && ids.length == 1;   // one copy in the project: unticked = the action points at it, as the action card does
        if (S.state != "no") S.addTo.forEach(x=>{ if (out.addTo.indexOf(x) < 0) out.addTo.push(x); });
        if (one && !FR.addOk) to = ids[0];
        else if (S.state == "no"){ why = S.why; break; }
        else if (!FR.addOk){ why = "not on " + frStripNames(st); blocked = true; break; }
        else { to = "NEW" + key; add.push({key:key, strips:st, old:t.id}); } }
      if (t.par && !v){ why = "pick a parameter"; blocked = true; break; }
      if (at < 0) continue;
      olds.push(t.name);
      toks[at] = "#" + to + (t.psrc == "subj" ? ":" + v : t.tok.replace(/^#\w+/, ""));
      if (t.psrc == "p") a.p = Object.assign({}, a.p, {Parameter:v});
      words.push((mo(to) ? fxName(to) + fxLetter(to) : C.name) + (v ? " · " + frParWord(v, to) : "") + (mo(to) ? "" : " (added)"));
    }
    if (!why && !hit) why = "not an effect";
    if (!why && !olds.length) why = "stays as it is";
    if (why){ out.by[i] = {why:why}; return; }
    a.subj = [...new Set(toks)].join(",");
    olds.forEach(x=>out.olds.add(x));
    out.by[i] = {a:toks.length ? a : null, neu:toks.length ? frActWords(a) + " → " + words.join(", ") : "action removed", add:add};
    out.n++; });
  out.ok = out.n > 0 && !blocked;
  return out;
}
function frFxApply(){
  const C = frFxCand(), P = frFxPlan(); if (!P.ok) return;
  const per = {}; let n = 0, nGone = 0, nAdd = 0;
  frTicked().forEach(({r, i})=>{ const x = P.by[i]; if (x && !x.why){ (per[r.uid] = per[r.uid] || []).push({r:r, a:x.a, add:x.add}); n++; } });
  commit(()=>{ E.drafts = E.drafts || {};
    const made = {}, at = {};                                         // strip -> the effect it got, place -> the new id
    Object.keys(per).forEach(uid=>per[uid].forEach(x=>x.add.forEach(L=>{
      if (at[L.key]) return;
      const nid = L.strips.map(s=>made[s]).find(Boolean) || mxNew(frNewEffect(C));
      L.strips.forEach(s=>{ if (made[s]) return;
        const o = mo(s), w = (o.pre || []).map(String).indexOf(L.old) >= 0 ? "pre" : "post", list = (o[w] || []).slice();
        list.splice(Math.max(0, list.map(String).indexOf(L.old)), 0, nid);   // where the old effect sits in the chain
        mxPut(s, {[w]:list}); made[s] = nid; nAdd++; });
      at[L.key] = nid; })));
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid)), gone = [];
      per[uid].forEach(x=>{ if (x.a === null){ gone.push([x.r.bi, x.r.ai]); return; }
        x.add.forEach(A=>{ x.a.subj = String(x.a.subj).split(",").map(t=>t.indexOf("#NEW" + A.key) === 0 ? "#" + at[A.key] + t.slice(4 + A.key.length) : t).join(","); });
        L[x.r.bi].a[x.r.ai] = x.a; });
      gone.sort((a, b)=>b[0] - a[0] || b[1] - a[1]).forEach(g=>{ L[g[0]].a.splice(g[1], 1); nGone++; });
      E.drafts[uid] = L.filter(b=>b.a.length); }); });
  toast("Replaced " + n + " action(s) on " + Object.keys(per).length + " widget(s)", (nAdd ? "Added the plugin to " + nAdd + " strip(s). " : "") + (nGone ? nGone + " action(s) removed. " : "") + "Ctrl+Z = undo");
  closeModal();
}
function frEffectCopies(offered){                                    // [["#id", "Name A"]]: every single effect of a plugin that is there more than once
  const rows = frTicked().map(x=>x.r.m.filter(t=>t.kind == "effect")), same = id=>rows.every(l=>l.length && l.every(t=>t.id === id));   // picking it would change nothing
  return [].concat(...frPlugGroups().all.filter(g=>g.grp == "Effects" && !g.dead && g.ids.length > 1).map(g=>g.ids))
    .filter(id=>offered.has("#" + id) && !same(id)).map(id=>["#" + id, fxName(id) + fxLetter(id)])
    .sort((a, b)=>a[1].toLowerCase() < b[1].toLowerCase() ? -1 : 1);
}
function frPlainNames(sel){                                           // the picker list: effects once by name (and each copy when there are several); clips and widgets show their page only when the name is not unique
  const tg = [].concat(...frTicked().map(x=>x.r.m));
  const opts = list=>list.map(x=>'<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>').join("");
  const group = (label, list)=>list.length ? '<optgroup label="' + label + '">' + opts(list) + '</optgroup>' : "";
  const offered = new Set();                                          // the effects the list would offer one by one
  let out = sel.replace(/<optgroup label="([^"]*)">([\s\S]*?)<\/optgroup>/g, (all, label, body)=>{
    if (label == "Effects"){ (body.match(/value="[^"]*"/g) || []).forEach(v=>offered.add(v.slice(7, -1))); return ""; }
    if (label != "Clips" && label.indexOf("Widgets") !== 0) return all;
    const re = /(<option [^>]*>)([\s\S]*?)(<\/option>)/g, parts = t=>t.match(/^(.*?) &quot;(.*)&quot; on page &quot;(.*)&quot;$/), n = {};
    let m; while ((m = re.exec(body))){ const x = parts(m[2]); if (x) n[x[2].toLowerCase()] = (n[x[2].toLowerCase()] || 0) + 1; }
    return '<optgroup label="' + label + '">' + body.replace(re, (o, a, text, z)=>{ const x = parts(text);
      return x ? a + (n[x[2].toLowerCase()] == 1 ? x[2] : x[2] + " · " + (label == "Clips" ? "" : x[1] + " · ") + x[3]) + z : o; }) + '</optgroup>'; });
  if (tg.some(t=>t.kind == "effect")){                                // the effects first, in the groups of type Plugin: Project, then Library
    const only = new Set(tg.map(t=>t.kind == "effect" ? t.name.toLowerCase() : ""));
    const L = frPlugGroups().all.filter(x=>x.grp == "Effects" && !x.dead && !(only.size == 1 && only.has(String(x.name).toLowerCase())))
      .sort((a, b)=>a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
    const groups = group("Project", L.map(x=>["fx:" + x.key, x.name]).concat(frEffectCopies(offered))) + group("Library", frLibPlugins("Effects").map(x=>["fx:" + x[0], x[1]]));
    const at = out.indexOf("<optgroup"), end = at < 0 ? out.lastIndexOf("</select>") : at;
    out = out.slice(0, end) + groups + out.slice(end);
  }
  return out;
}
function frFxHTML(){                                                  // under the picked effect: which copy, the strips that lack it, the parameters
  const P = frFxPlan(), C = frFxCand(); let h = "";
  Object.values(P.locs).forEach(L=>{ h += '<div class="k">Which one on ' + esc(frStripNames(L.strips)) + '</div><select data-tl="id" data-frpick="' + L.key + '" style="' + FR_SELCSS + '"><option value="">- pick one -</option>'
    + L.have.map(id=>'<option value="' + id + '"' + ((FR.pick || {})[L.key] == id ? " selected" : "") + '>' + esc(frFileName(id)) + '</option>').join("") + '</select>'; });
  if (P.addTo.length) h += '<label style="display:block;margin-top:4px"><input type="checkbox" id="fradd"' + (FR.addOk ? " checked" : "") + '> Add it to ' + esc(mxName(P.addTo[0]))
    + (P.addTo.length > 1 ? " (and " + (P.addTo.length - 1) + " more)" : "") + '?</label>';
  const lines = frFxLines(), to = C.lib ? null : "#" + C.ids[0];
  if (lines.length) h += frParamTableHTML(lines, {known:L=>frFxKnown(C, L), val:frFxVal, label:(n, L, isNew)=>isNew && !to ? (teParKnown(frLibObj(C)) || {})[n] || fxParLabel(n) : fxParamWord(n, isNew ? [to] : L.olds), skip:false});
  return h;
}
const frHeadHTML = names=>'<thead><tr>' + names.map(n=>'<th style="position:sticky;top:0;z-index:1;background:#121218;border-bottom:1px solid #2a2a33;padding:3px;text-align:left;font-weight:600;color:var(--dim)">' + esc(n) + '</th>').join("") + '</tr></thead>';
function frSq(tok){                                                   // the colour square of a Loopy Color target, as in the mixer
  const m = String(tok == null ? "" : tok).trim().match(/^(?:Group )?#(\d+)/), c = m ? mxColour(m[1]) : null;
  return c ? '<i class="sq" style="background:' + esc(c) + '"></i> ' : "";
}
const frDot = tok=>frSw(tok) + frSq(tok);
const frNames = subj=>{ const l = String(subj == null ? "" : subj).split(",").map(x=>x.trim()).filter(Boolean);
  return l.length ? l.map(t=>frDot(t) + esc(hwName(t))).join(", ") : esc(hwName(subj)); };
const frOf = (n, all)=>n == all ? String(all) : n + " of " + all;          // hits the filters leave, of all hits
function frValueOptsHTML(){
  return '<option value="">any</option>' + (FR.aopt ? frValues(FR.aopt).map(x=>'<option value="v:' + esc(x.id) + '"' + (FR.aval === "v:" + x.id ? " selected" : "") + '>' + esc(x.text) + ' (' + x.n + ')</option>').join("") : "");
}
function frPickerHTML(id, type, o){                                    // o (Fix all): {any:false = no "Any" entry, extra: more [{g, v, label}]}
  const midi = type != "colors" && o && o.fit && o.fit("@midi") ? frMidDests() : null;   // the actions send MIDI: the grouped list of type MIDI
  const idx = (type == "colors" ? (RT.colors||[]).map(c=>({g:"Colors", v:"Group #"+c.id, label:c.name})) : frTargets().concat((o && o.extra) || [])).filter(x=>!o || !o.fit || o.fit(x.v))
    .filter(x=>!midi || (x.g != "MIDI out" && !midi.some(e=>e.subj === x.v)))
    .map(x=>x.g == "Colors" ? {g:"Colors", v:x.v, label:x.label.replace(/^Colou?r /, "Color ")} : x), groups = [];
  idx.forEach(x=>{ if (groups.indexOf(x.g)<0) groups.push(x.g); });
  const opts = g => idx.filter(x=>x.g==g).map(x=>'<option value="'+esc(x.v)+'">'+esc(x.label)+'</option>').join("");
  return '<select data-tl="tg" id="'+id+'" style="'+FR_SELCSS+'">'
    + '<option value="">- pick one from this project -</option>' + (o && o.any === false ? "" : FR_ANYOPT)
    + (type == "colors" ? opts("Colors") : groups.map(g=>'<optgroup label="'+esc(g)+'">'+opts(g)+'</optgroup>').join(""))
    + (midi ? frMidOptionsHTML(midi.filter(e=>e.why || !e.subj || o.fit(e.subj)), (o && o.cur) || "") : "") + '</select>';
}

/* ---- the popup: the Type says what one result row IS; every filter says whose property it is (FIND_REPLACE_TYPES.md, SPEC) ---- */
const FR_TYPES = [["widget", "Widget / clip"], ["plugin", "Plugin"], ["target", "Target"], ["action", "Action"], ["gesture", "Gesture"], ["bindings", "Controller mappings"], ["midi", "MIDI"]];
const FR_TKINDS = [["Mixer", [["colorgroup", "Color group"], ["send", "Send"], ["bus", "Bus"], ["input", "Input"], ["instrument", "Instrument"], ["effect", "Effect"], ["midiplugin", "MIDI plugin"]]],
  ["Clips", [["clip", "Clip"], ["clipplay", "Clip chosen while playing"], ["colorplay", "Color chosen while playing"], ["playgroup", "Play group"]]],
  ["Other", [["mididest", "MIDI destination"], ["widget", "Widget"], ["page", "Page"], ["profile", "Control profile"], ["project", "Project"], ["keyboard", "MIDI keyboard"], ["none", "No target"]]]];
const frTKindName = k=>{ for (const g of FR_TKINDS){ const x = g[1].find(y=>y[0] == k); if (x) return x[1]; } return k; };
const FR_PREPOST = [["pre", "pre-fader"], ["post", "post-fader"]];
function frFilterOn(f){ return false; }                               // frShown's old Page filter: every filter of these types is in frRowOk
const frColorWord = s=>String(s == null ? "" : s).replace(/Colour/g, "Color").replace(/colour/g, "color");
Object.keys(KLABEL).forEach(k=>{ KLABEL[k] = frColorWord(KLABEL[k]); });   // the target kinds of the action card read "Color" too
if (typeof spTargetChoices == "function"){ const _spTargetChoices = spTargetChoices;
  spTargetChoices = function(){ const o = _spTargetChoices.apply(this, arguments); o.list = o.list.map(x=>[x[0], String(x[1]).replace(/^Colou?r(?=[ :])/, "Color")]); return o; }; }

/* ---- what an action points at: one entry per target, with what the filters ask about ---- */
const frStripCols = id=>{ const o = mo(id); if (!o) return []; return o.t == "Group" ? [String(id)] : (o.targets || []).map(String).filter(g=>(mo(g) || {}).t == "Group"); };
function frSendSlot(id, n){ const o = mo(id), s = o && o.sends && o.sends[n - 1]; return s ? {bus:frSendBus(s), name:mxName(frSendBus(s))} : null; }
const frSendBus = sid=>String((mo(sid) || {}).bus);
function frParWord(n, of){ return fxParLabel(n, of); }
function frTargetsOf(a){
  const r = resolveR(a), subj = String(a.subj == null ? "" : a.subj).trim(), p = a.p || {}, k0 = kindOf(a, r);
  const stored = p.Parameter === undefined || p.Parameter === null ? "" : String(p.Parameter);
  const T = (kind, o)=>Object.assign({kind:kind, tok:"", id:"", name:"", label:"", cols:[], strips:[], par:"", psrc:"", page:null, ck:""}, o);
  const place = (k, tok)=>{
    const words = tok && tok[0] != "[" ? teTargetWord(tok) : frColorWord(KLABEL[k] || tok);
    const kind = /^play_group/.test(k) ? "playgroup" : /^clip_/.test(k) ? "clipplay" : /^color_/.test(k) ? "colorplay" : k == "project" ? "project" : k == "midi_keyboard" ? "keyboard" : "";
    return kind ? T(kind, {tok:tok, name:frColorWord(words), label:frColorWord(words)}) : null; };
  if (!subj) return [place(k0, "") || T("none", {label:"no target"})];
  if (/^(Endpoint|Plugin):/.test(subj)) return [T("mididest", {tok:subj, name:frEpName(subj), label:frEpName(subj)})];
  if (k0 == "control_profile") return [T("profile", {tok:subj, name:subj, label:subj})];
  const toks = subj.split(",").map(x=>x.trim()).filter(Boolean);
  return toks.map(tok=>{
    const m = tok.match(/^(?:Group )?#(\w+)(?::(.*))?$/);
    if (!m){
      const k = kindOf({act:a.act, rname:a.rname, p:p, subj:tok}, r);
      if (/^Play Group #/.test(tok)) return T("playgroup", {tok:tok, name:nameOfV3(tok), label:nameOfV3(tok)});
      return place(k, tok) || T(k == "control_profile" ? "profile" : "none", {tok:tok, name:tok, label:frColorWord(tok)});
    }
    const id = m[1], suf = m[2] === undefined || m[2] == "AUDIO" ? "" : m[2], o = mo(id), it = o ? null : (itemByUid(id) || BYID[id]);
    const par = suf || (toks.length == 1 ? stored : ""), psrc = suf ? "subj" : par ? "p" : "";
    const sm = teSendOf(par);
    const strip = o && STRIP_T.indexOf(o.t) >= 0 ? id : it && it.kind == "track" && trackGid(it) ? String(trackGid(it)) : "";
    if (sm && strip && a.act != "Send MIDI"){
      const s = frSendSlot(strip, sm.n), bus = s ? s.name : "(no send " + sm.n + ")";
      return T("send", {tok:tok, id:id, strip:strip, slot:sm.n, bus:s ? s.bus : "", psrc:psrc, name:bus, label:mxName(strip) + " send to " + bus, cols:frStripCols(strip), strips:[strip]});
    }
    const P = {tok:tok, id:id, par:par, psrc:psrc};
    const L = (name, extra)=>Object.assign(P, {name:name, label:name}, extra);
    if (o){
      if (a.act == "Send MIDI") return T("mididest", L(o.t == "Group" ? frColName(id) : mxName(id), {cols:o.t == "Group" ? [id] : []}));
      if (o.t == "Group") return T("colorgroup", L(mxName(id), {cols:[id]}));
      if (o.t == "AudioBus" || o.t == "MasterOutputChannel") return T("bus", L(mxName(id)));
      if (o.t == "HardwareAudioSource") return T("input", L(mxStored(id), {cols:frStripCols(id), label:mxName(id)}));
      if (o.t == "PluginAudioSource") return T("instrument", L(mxStored(id), {cols:frStripCols(id), label:mxName(id)}));
      if (o.t == "PluginMIDISource") return T("midiplugin", L(mxStored(id), {cols:frStripCols(id), label:mxName(id)}));
      if (o.t == "Effect"){ const own = [...new Set(fxOwners(id).map(x=>String(x[0])))];
        return T("effect", L(fxName(id), {label:fxName(id) + fxLetter(id), strips:own, cols:[...new Set([].concat(...own.map(frStripCols)))]})); }
      if (o.t == "KeyboardMIDISource") return T("keyboard", L(mxName(id)));
      return T("mididest", L(mxName(id), {cols:o.group ? [String(o.group)] : []}));
    }
    if (it){
      if (it.kind == "track"){ const n = frLab(it) || "clip without name", g = trackGid(it);
        return T("clip", L(n, {page:it.page, ck:frKK(it), cols:g ? [String(g)] : [], noName:!frLab(it)})); }
      return T("widget", L(frLab(it) || KINDNAME[it.kind] || it.kind, {page:it.page, noName:!frLab(it)}));
    }
    const j = (RT.pages || []).findIndex(x=>String(x.id) == id);
    if (j >= 0) return T("page", L(pageName(j)));
    const k = {clip_specific:"clip", effect:"effect", effect_parameter:"effect", bus:"bus", page:"page", widget:"widget", color_specific:"colorgroup", audio_source:"instrument", audio_source_parameter:"instrument", midi_source:"midiplugin"}[k0] || "none";
    return T(k, L("a deleted object"));
  });
}
function frTgLabel(t){ return t.label + (t.par && t.kind != "send" ? " · " + frParWord(t.par, t.id) : ""); }
function frTgList(l){ return l.slice(0, 3).map(frTgLabel).join(", ") + (l.length > 3 ? " +" + (l.length - 3) : ""); }
function frActWords(a){                                               // the action and its direction, without parameter and target
  const r = resolveR(a), x = r ? teDirOf(a, r) : null;
  let s = r ? r.name : a.act;
  if (x && x.vals && x.vals.length == 3){ const w = teTypeWords(x)[x.code == null ? 0 : x.code]; if (w !== undefined) s += " · " + w; }
  return frColorWord(s);
}
function frDirWord(a){                                                // the direction of an action as the card names it ("" = it has none)
  const r = resolveR(a), x = r ? teDirOf(a, r) : null;
  return x && x.vals && x.vals.length == 3 ? frColorWord(teTypeWords(x)[x.code == null ? 0 : x.code] || "") : "";
}
function frDesc(a){ return frActWords(a) + " → " + frTgList(frTargetsOf(a)); }

/* ---- name filters and the filter state ---- */
// a typed name or parameter starts on "contains", the fixed lists (action, gesture) on "is exactly"; a mode the user picked is kept (FR.md) while the window is open
const frMode = k=>(FR.md || {})[k] || (/^(wname|tname|par|apar|pname)$/.test(k) ? "has" : "is");
const frSetMode = (k, m)=>{ (FR.md = FR.md || {})[k] = m; frNF(k).m = m; };
const frNF = k=>FR.f[k] || (FR.f[k] = {m:frMode(k), t:""});
function frNameOk(values, k){
  const f = FR.f[k], t = f ? String(f.t).trim().toLowerCase() : ""; if (!t) return true;
  const l = values.map(v=>String(v).toLowerCase());
  l.slice().forEach(v=>{ if (v.includes("double tap")) l.push(v.replace("double tap", "double-tap")); });   // the file's spelling finds it too
  return f.m == "is" ? l.indexOf(t) >= 0 : f.m == "has" ? l.some(v=>v.indexOf(t) >= 0) : !l.some(v=>v.indexOf(t) >= 0);
}
function frApplies(){                                                 // the filter keys of this Type: the levels of the What line and the Where filters
  const T = FR.type, widget = ["wpage", "wcol", "wname"];
  if (T == "widget") return widget;
  if (T == "plugin") return ["pname", "sits", "prepost"];
  if (T == "target") return widget.concat("wkind", "tname", "tcol", "tstrip", "par", "tpage", "tclip", "act", "ges");
  if (T == "action") return widget.concat("wkind", "tkind", "tname", "tcol", "tstrip", "tpage", "tclip", "ges", "act2", "apar");
  if (T == "gesture") return widget.concat("wkind", "tkind", "tname", "tcol", "tstrip", "par", "tpage", "tclip", "act", "gsel");
  if (T == "bindings") return ["tname"];
  return [];
}
function frPrune(){ const keep = frApplies(); Object.keys(FR.f).forEach(k=>{ if (keep.indexOf(k) < 0) delete FR.f[k]; }); }
function frWidgetOk(uid){
  const f = FR.f, it = itemByUid(uid); if (!it) return false;
  if (f.wpage !== undefined && f.wpage !== "" && it.page !== +f.wpage) return false;
  if (f.wcol && frItemColours(it).indexOf(f.wcol) < 0) return false;
  if (f.wkind && !frKindOk(it, f.wkind)) return false;
  return frNameOk([frLab(it)], "wname");
}
function frTgOk(t){                                                   // one target passes ALL target filters
  const f = FR.f;
  if (FR.type == "target" && FR.find != FR_ANY && t.kind != FR.find) return false;
  if (f.tkind && t.kind != f.tkind) return false;
  if (!frNameOk(t.kind == "none" || t.noName ? [] : [t.name], "tname")) return false;   // a placeholder is no name
  if (f.tcol && t.cols.indexOf(f.tcol) < 0) return false;
  if (f.tstrip && !t.strips.some(s=>mxName(s).toLowerCase() == f.tstrip.toLowerCase())) return false;
  if (f.tpage !== undefined && f.tpage !== "" && t.page !== +f.tpage) return false;
  if (f.tclip && t.ck != f.tclip) return false;
  return frNameOk(t.par && t.kind != "send" ? [t.par, frParWord(t.par, t.id)] : [], "par");
}
function frRowOk(r){
  if (r.bnd || r.mid) return frBndOk(r);                              // Controller bindings / MIDI have their own filters
  const T = FR.type, f = FR.f;
  if (T == "plugin"){
    if (!frNameOk([r.name], "pname")) return false;
    if (f.sits && !r.strips.some(s=>mxName(s).toLowerCase() == f.sits.toLowerCase())) return false;
    return !f.prepost || r.pp.indexOf(f.prepost) >= 0;
  }
  if (!frWidgetOk(r.uid)) return false;
  if (T == "widget") return true;
  const actOk = a=>!f.act || frColorWord(aName(a)) === f.act;
  if (T == "gesture") return frNameOk([gWord(String(r.g).split("#")[0])], "gsel") && r.acts.some(x=>actOk(x.a) && x.tl.some(frTgOk));
  if (T == "target" && !actOk(r.a)) return false;
  if (T == "action" && !(frNameOk([frColorWord(aName(r.a))], "act2") && frNameOk(frParamWords(r), "apar"))) return false;
  if (f.ges && gWord(String(r.g).split("#")[0]) !== f.ges) return false;
  r.m = r.tl.filter(frTgOk);
  return r.m.length > 0 && frValOk(r);
}
function frRow(uid, bi, ai, b, a){ const r = frARow(uid, bi, ai, b, a); r.a = a; r.tl = frTargetsOf(a); r.tok = r.old; return r; }
function frAllRows(){ const out = []; frEach((uid, it, bi, ai, b, a)=>out.push(frRow(uid, bi, ai, b, a))); return out; }
function frPluginRows(){                                              // one row per copy (instance)
  const G = frPlugGroups(), out = [];
  G.all.forEach(g=>g.ids.forEach(id=>{
    const eff = g.grp == "Effects", ow = eff ? fxOwners(id) : [[id, ""]];
    out.push({plug:true, id:String(id), gkey:g.key, grp:g.grp, name:g.name, strips:[...new Set(ow.map(x=>String(x[0])))], pp:ow.map(x=>x[1]), ow:ow}); }));
  return out;
}
/* "only the selected widget(s)" for the types whose rows are not widgets' actions (TE-160): bindings aimed at them (cells / steps included),
   the MIDI messages in their actions, the plugins their actions point at. What cannot belong to a widget is not found then. */
const frSelOn = ()=>!!(FR && FR.scope == "sel" && FR.uids && FR.uids.length);
function frBndScoped(rows){                                           // controller bindings with a target that is one of the selected widgets / clips
  if (!frSelOn()) return rows;
  const ids = new Set(frItems().filter(it=>it.id !== undefined && it.id !== null).map(it=>String(it.id)));
  return rows.filter(r=>(r.subs || [r.subj]).some(s=>String(s).split(",").some(t=>{ const x = frTokOf(t); return x && ids.has(x.id); })));
}
function frPointed(){                                                 // the plugin instances the selected widgets' actions point at
  const out = new Set();
  frEach((uid, it, bi, ai, b, a)=>String(a.subj == null ? "" : a.subj).split(",").forEach(t=>{ const x = frTokOf(t), p = t.match(/^Plugin:#([^,]+)$/);
    if (x) out.add(x.id); else if (p){ const id = frPlugStrip(p[1]); if (id) out.add(String(id)); } }));
  return out;
}
function frScan(){
  FR.rows = []; if (!FR.find) return;
  const T = FR.type, any = FR.find == FR_ANY;
  if (T == "bindings"){ if (!any) frBndScoped(frBndRows(FR.find, {split:true, glob:true})).forEach(r=>FR.rows.push(r)); }
  else if (T == "midi"){ const rows = frMidRows().filter(r=>!frSelOn() || (!r.hw && r.dir == "send")), e = any ? null : frMidList(frMidRows(true)).find(x=>x.key === FR.find); rows.forEach(r=>{ if (any || (e && frMidHit(r, e))) FR.rows.push(r); }); }
  else if (T == "widget") frItems().forEach(it=>{ if (any || frKK(it) == FR.find) FR.rows.push({uid:it.uid, w:true, kk:frKK(it)}); });
  else if (T == "plugin"){ const pt = frSelOn() ? frPointed() : null; FR.rows = frPluginRows().filter(r=>(any || r.gkey === FR.find) && (!pt || pt.has(r.id))); }
  else if (T == "target") FR.rows = frAllRows().filter(r=>any || r.tl.some(t=>t.kind == FR.find));
  else if (T == "action") FR.rows = frAllRows().filter(r=>any || r.a.act === FR.find);
  else if (T == "gesture"){
    const by = new Map();
    frAllRows().forEach(x=>{ if (!any && String(x.g).split("#")[0] !== FR.find) return;
      const k = x.uid + "|" + x.g; if (!by.has(k)) by.set(k, {uid:x.uid, g:x.g, acts:[]}); by.get(k).acts.push(x); });
    FR.rows = [...by.values()];
  }
}
function frHitTargets(rows){                                          // the targets of rows that the other filters let through
  return [].concat(...rows.map(r=>r.acts ? [].concat(...r.acts.map(x=>x.tl.filter(frTgOk))) : (r.tl || []).filter(frTgOk)));
}
function frSuggest(k){                                                // the values a field offers: a What field depends only on the fields to its left, a Where filter on What and the filters before it
  const what = frWhatKeys(), where = FR_WHERE.filter(x=>what.indexOf(x) < 0);
  const drop = what.indexOf(k) >= 0 ? what.slice(what.indexOf(k)).concat(where) : where.slice(where.indexOf(k));
  return frWithout(drop, ()=>{
    const rows = frShown().map(x=>x.r), uniq = l=>{ const m = new Map(); l.forEach(v=>{ if (v !== "" && !m.has(String(v).toLowerCase())) m.set(String(v).toLowerCase(), v); }); return [...m.values()].sort((a, b)=>String(a).toLowerCase() < String(b).toLowerCase() ? -1 : 1); };
    if (k == "pname") return uniq(rows.map(r=>r.name));
    if (k == "sits") return uniq([].concat(...rows.map(r=>r.strips.map(mxName))));
    if (k == "wname") return uniq(rows.map(r=>frLab(itemByUid(r.uid))));
    if (k == "act2") return uniq(rows.map(r=>frColorWord(aName(r.a))));
    if (k == "apar") return uniq([].concat(...rows.map(frParamWords)));
    if (k == "act") return uniq([].concat(...rows.map(r=>r.acts ? r.acts.filter(x=>x.tl.some(frTgOk)).map(x=>frColorWord(aName(x.a))) : [frColorWord(aName(r.a))])));
    if (k == "gsel" || k == "ges") return uniq(rows.map(r=>gWord(String(r.g).split("#")[0])));
    const T = frHitTargets(rows);
    if (k == "tname") return uniq(T.filter(t=>t.kind != "none" && !t.noName).map(t=>t.name));
    if (k == "par") return uniq(T.filter(t=>t.par && t.kind != "send").map(t=>frParWord(t.par, t.id)));
    if (k == "tstrip") return uniq([].concat(...T.map(t=>t.strips.map(mxName))));
    if (k == "tkind") return [].concat(...FR_TKINDS.map(g=>g[1])).filter(x=>T.some(t=>t.kind == x[0]));
    if (k == "tcol") return (RT.colors || []).filter(c=>T.some(t=>t.cols.indexOf(String(c.id)) >= 0)).map(c=>[String(c.id), c.name]);
    if (k == "tpage") return (D.pages || []).map((p, j)=>[j, pageName(j)]).filter(p=>T.some(t=>t.page === p[0]));
    if (k == "tclip") return FR_CLIPS.filter(c=>T.some(t=>t.ck == c[0]));
    return [];
  });
}
function frFind(){ FR.rows = []; frScan(); frOptFix(); FR.sig = snap(); FR.tick = new Set(frShown().map(x=>x.i)); frDraw(); frRenderFilters(); }

/* ---- Replace ---- */
const frTicked = ()=>frShown().filter(x=>FR.tick.has(x.i));
function frTickedGroup(){                                             // the ticked plugin copies, if they are all of one group (Instruments, MIDI or Effects), else null
  if (!FR || FR.type != "plugin") return null;
  const L = frTicked(); if (!L.length) return null;
  const grp = L[0].r.grp; if (L.some(x=>x.r.grp !== grp)) return null;
  const keys = [...new Set(L.map(x=>x.r.gkey))];
  return {grp:grp, keys:keys, key:keys.length == 1 ? keys[0] : "", ids:L.map(x=>x.r.id), name:keys.length == 1 ? L[0].r.name : keys.length + " plugins", unit:grp == "Effects" ? "slot" : "instance"};
}
function frPG(){ return frTickedGroup(); }
/* ---- TE-137 / TE-153: what gets replaced = the last level of the What line that is not "Any" ---- */
const frPicked = k=>!!(FR.f[k] && String(FR.f[k].t).trim());
function frLevel(){
  const T = FR.type;
  if (T == "widget") return FR.find != FR_ANY && frPicked("wname") ? "name" : "kind";
  if (T == "plugin") return "plugin";
  if (T == "gesture") return "gesture";
  if (T == "target") return FR.find == "send" ? "send" : FR.find != FR_ANY && frPicked("tname") && frPicked("par") ? "param" : "target";
  if (T == "action") return FR.aopt ? "option" : frPicked("apar") ? "apar" : "action";
  return "";
}
function frParamField1(r){ const F = frFieldsOf(r); return F["Parameter"] || F["Plugin parameter"] || null; }   // the parameter an action stores, if it stores one
function frChoiceWord(a, c){ return /^Send \d+$/.test(c.id) ? teParamName(a, c.id) : c.text; }               // a send by its bus: "Send → MON A"
function frParamWords(r){                                             // the words of the parameter of one action ([] = it stores none)
  if (FR.type != "action") return [];
  const f = frParamField1(r); if (!f) return [];
  if (f.type == "par") return String(f.id).split(", ").map(n=>fxParLabel(n, f.of));
  if (f.type == "sel") return [gWord(frChoiceWord(frAct(r), {id:f.id, text:frClean(f.text)}))];
  return [];
}
const FR_WHERE = ["wpage", "wcol", "wname", "wkind", "tkind", "tname", "tcol", "tstrip", "par", "tpage", "tclip", "act", "ges", "sits", "prepost"];
function frWhatKeys(){                                                // the fields of the What line, left to right
  const T = FR.type;
  if (T == "widget") return ["wname"];
  if (T == "plugin") return ["pname"];
  if (T == "gesture") return ["gsel"];
  if (T == "action") return ["act2", "apar", "aopt", "aval"];
  if (T == "target") return FR.find != FR_ANY && FR.find != "none" ? ["tname", "par"] : [];
  return [];
}
function frWithout(keys, fn){                                         // run fn with these fields left open
  const keep = {}, o = FR.aopt, v = FR.aval;
  keys.forEach(k=>{ if (k == "aopt") FR.aopt = ""; else if (k == "aval") FR.aval = ""; else { keep[k] = FR.f[k]; delete FR.f[k]; } });
  try { return fn(); }
  finally { Object.keys(keep).forEach(k=>{ if (keep[k] !== undefined) FR.f[k] = keep[k]; }); FR.aopt = o; FR.aval = v; }
}
function frRowsAt(key){                                               // the hits of the What fields left of this one (Where filters do not narrow a What list)
  const what = frWhatKeys(), i = what.indexOf(key);
  return frWithout((i < 0 ? [] : what.slice(i)).concat(FR_WHERE.filter(x=>what.indexOf(x) < 0)), ()=>frShown().map(x=>x.r));
}
function frLibPlugins(grp){                                           // library plugins of a group that the project does not hold: [[key, label, entry]]
  const PL = window.LP_PLUGINS || {}, type = {Effects:"fx", Instruments:"inst", MIDI:"midi"}[grp];
  const norm = s=>String(s == null ? "" : s).replace(/^AudioUnit\./, "").replace(/^built-in /, "").toLowerCase();
  const have = new Set();
  frPlugGroups().all.filter(g=>g.grp == grp).forEach(g=>{ have.add(norm(g.name)); g.ids.forEach(id=>{ const o = mo(id); if (o && o.comp) have.add(norm(o.comp)); }); });
  const seen = new Set(), out = [];
  (PL.entries || []).forEach(e=>{ if (e.type != type || !e.stateOk || e.archived) return;
    const k = norm(e.identifier), name = (PL.names || {})[e.key] || e.name;
    if (have.has(k) || seen.has(k) || (grp == "MIDI" && have.has(norm(name)))) return;
    seen.add(k); out.push(["lib:" + e.key, name, e]); });
  return out.sort((a, b)=>a[1].toLowerCase() < b[1].toLowerCase() ? -1 : 1);
}
function frPlugIds(){                                                 // the ticked copies that would change (those already of the new plugin stay)
  const g = frPG(); if (!g) return [];
  return g.ids.filter(id=>(frTicked().find(x=>x.r.id == id) || {r:{}}).r.gkey !== FR.repl);
}
function frBusList(){                                                 // the buses a strip sends to: [[id, name]]
  const m = new Map(); mxOrder().forEach(id=>((mo(id) || {}).sends || []).forEach(s=>{ if (s) m.set(frSendBus(s), mxName(frSendBus(s))); }));
  return [...m.entries()].sort((a, b)=>String(a[1]).toLowerCase() < String(b[1]).toLowerCase() ? -1 : 1);
}
function frFitRows(rows){                                             // [{a, total, old, par}] as the pickers of the editor ask for
  const out = [];
  rows.forEach(r=>{ const toks = String(r.a.subj).split(",").filter(x=>x.trim());
    const whole = /^(Endpoint|Plugin):/.test(String(r.a.subj)) || (r.m.length == toks.length && r.m.every(t=>t.kind == "clip"));   // a whole list of clips can become one target, as on the card
    r.m.forEach(t=>{ if (t.kind == "send" || t.kind == "none") return;
      out.push({r:r, t:t, a:r.a, total:whole ? 1 : toks.length, old:fxBase(t.tok), par:t.par && t.kind != "profile" ? {name:t.par, src:t.psrc} : null}); }); });
  return out;
}
const frTgVal = L=>frMatchParam(L.name, fxKnownParams(FR.repl, L.src, L), (FR.pmap || {})[L.k], L.olds, FR.repl);
function frBusOf(){ const m = String(FR.repl || "").match(/^bus:(.+)$/); return m ? m[1] : ""; }
/* Kind Send: "Target strip" (FR.nstrip, the strip a send is on) next to the bus it goes to (FR.repl). A send only moves to a strip of its own kind. */
const frNewStrip = ()=>FR.type == "target" && frLevel() == "send" ? String(FR.nstrip || "") : "";
function frStripKind(id){ const t = (mo(id) || {}).t || ""; return t == "Group" ? "color" : t == "AudioBus" || t == "MasterOutputChannel" ? "bus" : t == "HardwareAudioSource" || t == "PluginAudioSource" ? "source" : t; }
const frSendFits = (t, to)=>t.strip == to || (t.id == t.strip && frStripKind(t.strip) == frStripKind(to));   // through a clip (t.id) a send stays on its strip
function frStripSelHTML(){                                            // the strips that have sends and fit a ticked send, in mixer order; the picked one stays listed
  const sends = [].concat(...frTicked().map(x=>x.r.m)).filter(t=>t.kind == "send");
  const ids = mxOrder().filter(id=>id == FR.nstrip || (((mo(id) || {}).sends || []).some(Boolean) && sends.some(t=>frSendFits(t, id))));
  const grp = (name, kind)=>{ const L = ids.filter(id=>frStripKind(id) == kind);
    return L.length ? '<optgroup label="' + name + '">' + L.map(id=>'<option value="' + esc(id) + '"' + (FR.nstrip == id ? " selected" : "") + '>' + esc(mxName(id)) + '</option>').join("") + '</optgroup>' : ""; };
  return '<select data-tl="tg" id="frst" style="' + FR_SELCSS + '"><option value="">- unchanged -</option>' + grp("Colors", "color") + grp("Buses", "bus") + grp("Audio sources", "source") + '</select>';
}
function frPlanSendStrip(r, a, toks, sends, ns, bus){                 // a new strip (and maybe a new bus): the send to the same bus there, never the same slot number
  if (!sends.length) return {why:"not a send"};
  let pslot = 0, shift = false, touched = false;
  for (const t of sends){
    const moves = ns != t.strip, want = bus || t.bus;
    let n = t.slot;
    if (moves || want != t.bus){
      if (!frSendFits(t, ns)) return {why:"can't point at it"};
      if (!want) return {why:"no send " + t.slot};
      const i = ((mo(ns) || {}).sends || []).findIndex(s=>s && frSendBus(s) == want);
      if (i < 0) return {why:"no send to " + mxName(want)};
      n = i + 1; touched = true;
      const group = (mo(ns) || {}).t == "Group", at = toks.indexOf(t.tok);
      const base = moves ? (group ? "Group #" : "#") + ns : t.tok.replace(/:.*$/, "");
      if (t.psrc == "subj") toks[at] = base + ":Send " + n;
      else { toks[at] = moves ? base + (group && /:AUDIO$/.test(t.tok) ? ":AUDIO" : "") : t.tok; a.p = Object.assign({}, a.p, {Parameter:"Send " + n}); }
    }
    if (t.psrc != "subj"){ if (pslot && pslot != n) return {why:"slots differ per strip"}; pslot = n; if (n != t.slot) shift = true; }
  }
  if (!touched) return {why:"stays as it is"};
  if (shift && r.tl.length > sends.length) return {why:"other targets share it"};
  const key = x=>x.replace(/(:Send \d+)#\d+$/, "$1");
  a.subj = toks.filter((x, i)=>toks.findIndex(y=>key(y) == key(x)) == i).join(",");
  return {a:a};
}
function frPlanTarget(r, fit, vals){                                  // {a: the new action | null = action removed} or {why}
  const repl = String(FR.repl || ""), bus = frBusOf(), a = clone(r.a);
  const toks = /^(Endpoint|Plugin):/.test(String(a.subj)) ? [String(a.subj)] : String(a.subj == null ? "" : a.subj).split(",").map(x=>x.trim()).filter(Boolean);
  const sends = r.m.filter(t=>t.kind == "send"), ns = frNewStrip();
  if (ns) return frPlanSendStrip(r, a, toks, sends, ns, bus);
  if (bus){
    if (!sends.length) return {why:"not a send"};
    let pslot = 0; const bn = (frBusList().find(x=>x[0] == bus) || [])[1];
    for (const t of sends){
      const o = mo(t.strip), i = ((o && o.sends) || []).findIndex(s=>s && frSendBus(s) == bus);
      if (i < 0) return {why:"no send to " + bn};
      const n = "Send " + (i + 1);
      if (t.psrc == "subj"){ const at = toks.indexOf(t.tok); toks[at] = fxBase(t.tok) + ":" + n; }
      else { if (pslot && pslot != i + 1) return {why:"slots differ per strip"}; pslot = i + 1; a.p = Object.assign({}, a.p, {Parameter:n}); }
    }
    if (pslot && r.tl.length > sends.length) return {why:"other targets share it"};
    a.subj = [...new Set(toks)].join(",");
  } else {
    const rows = frFitRows([r]); if (!rows.length) return {why:sends.length ? "pick a bus" : "has no target"};
    if (a.act == "Switch Control Profile" && (RT.profiles || []).indexOf(repl) >= 0){   // as "Switch to" on the card: the List and Context follow
      if (String(a.subj) === repl) return {why:"stays as it is"};
      if (!rows.every(fit)) return {why:"can't point at it"};
      teProfSet(a, {to:repl}); return {a:a};
    }
    for (const x of rows){
      if (x.old === repl) continue;
      if (!fit(x)) return {why:"can't point at it"};
      let v = "";
      if (x.par){ const k = x.par.src + "|" + x.par.name.toLowerCase(); v = vals[k] || ""; if (!v) return {why:"pick a parameter"}; if (v == FR_DEL) return {a:null}; }
      const at = toks.indexOf(x.t.tok); if (at < 0) continue;
      toks[at] = repl + (x.par && x.par.src == "subj" ? ":" + v : (/:AUDIO$/.test(x.t.tok) && /^Group #/.test(repl) ? ":AUDIO" : ""));
      if (x.par && x.par.src == "p" && v.toLowerCase() != x.par.name.toLowerCase()) a.p = Object.assign({}, a.p, {Parameter:v});
    }
    a.subj = [...new Set(toks)].join(",");
  }
  return JSON.stringify(a) === JSON.stringify(r.a) ? {why:"stays as it is"} : {a:a};
}
/* the part of a Color target, the card's second field: "" = unchanged */
const FR_PARTS = [["mix", "Audio + MIDI part"], ["audio", "Audio part only"]];
const frColorTok = /^(Group #\d+)(:AUDIO)?$/;
function frPartWanted(){ return FR.type == "target" && (frLevel() == "target" || frLevel() == "send") && frTicked().some(x=>x.r.m.some(t=>frColorTok.test(t.tok))); }
function frPartWord(){ return frPartWanted() ? (FR_PARTS.find(x=>x[0] == FR.part) || [])[1] || "" : ""; }
function frWithPart(r, x){                                            // {a} / {why} with the part set on the Color targets this row replaces
  if (x.why && x.why !== "stays as it is") return x;
  if (x.a === null) return x;
  const a = clone(x.a || r.a), hit = new Set(r.m.filter(t=>frColorTok.test(t.tok)).map(t=>t.tok)), repl = String(FR.repl || ""), ns = frNewStrip();
  a.subj = [...new Set(String(a.subj).split(",").map(t=>t.trim()).filter(Boolean).map(t=>{
    const m = t.match(frColorTok); if (!m) return t;
    const ours = [...hit].some(h=>h.match(frColorTok)[1] == m[1]) || m[1] === repl || m[1] === "Group #" + ns;
    return ours ? m[1] + (FR.part == "audio" ? ":AUDIO" : "") : t; }))].join(",");
  return JSON.stringify(a) === JSON.stringify(r.a) ? {why:"stays as it is"} : {a:a};
}
function frFileName(id){ return fxName(id) + fxLetter(id); }
const frParamKnownFor = x=>fxKnownParams(fxBase(x.t.tok), x.par.src, {name:x.par.name, olds:[fxBase(x.t.tok)]});
function frPlanParam1(r){                                             // Type Target, level Parameter: the same target, the one new parameter
  const a = clone(r.a), toks = String(a.subj).split(",").map(x=>x.trim()).filter(Boolean);
  const rows = frFitRows([r]).filter(x=>x.par); if (!rows.length) return {why:"no parameter"};
  for (const x of rows){
    const v = frParamKnownFor(x).find(n=>frParWord(n, x.t.id).toLowerCase() == String(FR.repl).toLowerCase());
    if (!v) return {why:"no " + FR.repl};
    if (x.par.src == "subj"){ const at = toks.indexOf(x.t.tok); if (at >= 0) toks[at] = fxBase(x.t.tok) + ":" + v; a.subj = [...new Set(toks)].join(","); }
    else a.p = Object.assign({}, a.p, {Parameter:v});
  }
  return JSON.stringify(a) === JSON.stringify(r.a) ? {why:"stays as it is"} : {a:a};
}
function frActParamChoices(rows){                                     // the parameters these actions can take, in words
  const out = [], add = w=>{ if (w && w.indexOf("⚠") < 0 && out.indexOf(w) < 0) out.push(w); };
  rows.forEach(r=>{ const f = frParamField1(r); if (!f) return;
    if (f.type == "sel") f.choices.forEach(c=>add(frChoiceWord(frAct(r), c)));
    else if (f.type == "par") (f.known || []).forEach(n=>add(fxParLabel(n, f.of))); });
  return out;
}
function frPlanActParam(r){                                           // Type Action, level Parameter
  const f = frParamField1(r), a = clone(frAct(r)); if (!f) return {why:"no parameter"};
  const want = String(FR.repl);
  if (frParamWords(r).join(", ") === want) return {why:"stays as it is"};
  if (f.type == "sel"){ const c = f.choices.filter(c=>frChoiceWord(a, c) === want).sort((x, y)=>(x.v === "") - (y.v === ""))[0]; if (!c) return {why:"no " + want}; f.apply(a, c.id); }
  else if (f.type == "par"){ const n = (f.known || []).find(n=>fxParLabel(n, f.of) === want); if (!n || f.why(n)) return {why:"no " + want}; f.apply(a, n); }
  else return {why:"no parameter"};
  return JSON.stringify(a) === JSON.stringify(frAct(r)) ? {why:"stays as it is"} : {a:a};
}
/* Type Gesture: all actions of the ticked rows move to the other gesture */
const FR_CONFLICT = [["replace", "Replace them"], ["add", "Add after them"], ["leave", "Leave these widgets"]];
function frGestureChoices(){
  const have = [], cur = new Set(frTicked().map(x=>String(x.r.g).split("#")[0]));
  frTicked().forEach(x=>{ const it = itemByUid(x.r.uid); if (it) manualFor(it).forEach(g=>{ const b = String(g).split("#")[0]; if (have.indexOf(b) < 0) have.push(b); }); });
  return have.filter(g=>!(cur.size == 1 && cur.has(g))).sort((a, b)=>gWord(a) < gWord(b) ? -1 : 1);
}
function frGesturePlan(){                                             // {by:{row: {neu, why, key, n}}, n, conflicts}
  const out = {by:{}, n:0, conflicts:0}, to = String(FR.repl || ""); if (!to) return out;
  frTicked().forEach(({r, i})=>{
    const it = itemByUid(r.uid), base = String(r.g).split("#")[0], cell = String(r.g).split("#")[1];
    if (base == to) return out.by[i] = {why:"stays as it is"};
    if (![...manualFor(it)].some(g=>String(g).split("#")[0] == to)) return out.by[i] = {why:frKW(frKK(it)) + ": no " + gWord(to)};
    let key = to;
    if (CELL_GESTURE[it.kind] == to){ if (cell === undefined) return out.by[i] = {why:"needs a cell"}; key = to + "#" + cell; }
    const odd = draftOf(r.uid).filter(b=>b.g === r.g).flatMap(b=>b.a).map(a=>teOnOffBad(a, key)).find(Boolean);   // "... on/off" needs a gesture with on and off
    if (odd) return out.by[i] = {why:"no " + frColorWord(odd) + " on " + gWord(to)};
    const has = draftOf(r.uid).filter(b=>b.g === key).reduce((n, b)=>n + b.a.length, 0);
    if (has) out.conflicts++;
    if (has && !FR.gmode) return out.by[i] = {why:"has " + gWord(to)};
    if (has && FR.gmode == "leave") return out.by[i] = {why:"left: has " + gWord(to)};
    out.by[i] = {neu:gLabel(it, key) + (has ? (FR.gmode == "replace" ? " · replaces " : " · after ") + has : ""), key:key};
    out.n++; });
  return out;
}
function frGestureApply(P){
  const per = {}; frTicked().forEach(({r, i})=>{ const x = P.by[i]; if (x && x.key) (per[r.uid] = per[r.uid] || []).push({from:r.g, to:x.key}); });
  commit(()=>{ E.drafts = E.drafts || {};
    Object.keys(per).forEach(uid=>{ let L = clone(draftOf(uid));
      const moved = per[uid].map(m=>({to:m.to, b:L.filter(b=>b.g === m.from)}));
      L = L.filter(b=>!per[uid].some(m=>m.from === b.g));
      if (FR.gmode == "replace") L = L.filter(b=>!per[uid].some(m=>m.to === b.g));
      moved.forEach(m=>m.b.forEach(b=>{ const t = L.find(y=>y.g === m.to); if (t) t.a = t.a.concat(b.a); else L.push(Object.assign({}, b, {g:m.to})); }));
      E.drafts[uid] = L; }); });
  toast("Moved the actions of " + P.n + " gesture(s)", Object.keys(per).length + " widget(s). Ctrl+Z = undo");
  closeModal();
}
const frLoses = (it, kk)=>it.kind == "track" && !!it.filled && !(kk.indexOf("track:") === 0 && (kk.split(":")[1] == "midi") === !!it.midiclip);   // the recording in a clip would be lost
function frLostCount(){ return FR.type == "widget" && frLevel() == "kind" && FR.repl ? frTicked().filter(x=>x.r.kk != FR.repl && frLoses(itemByUid(x.r.uid), FR.repl)).length : 0; }
function frPlan(){   // {by:{row index: {neu, why, a}}, n: ticked rows that change, ok, say: the second sentence, warn}
  const out = {by:{}, n:0, ok:false, say:"", warn:""};
  if (!FR || frIsBnd()) return out;
  const L = frTicked(), level = frLevel(), T = FR.type;
  const count = w=>out.n + " " + w + (out.n == 1 ? "" : "s");
  const olds = new Set();
  const put = (i, x)=>{ out.by[i] = x; if (!x.why && x.neu) out.n++; };
  const cap = s=>s ? s[0].toUpperCase() + s.slice(1) : s;
  const say = (things, neu, unit, pre)=>{ out.say = (olds.size > 1 ? olds.size + " different " + things + " become " : cap((pre || "") + [...olds][0]) + " becomes ") + neu + ", on " + count(unit); };
  const one = (s, many)=>s.size == 1 ? [...s][0] : s.size + " different " + many;
  if (T == "widget"){
    if (!FR.repl) return out;
    L.forEach(({r, i})=>{ const it = itemByUid(r.uid);
      if (level == "kind"){
        if (r.kk == FR.repl) return put(i, {why:"stays as it is"});
        if (/^track:/.test(FR.repl) && it.kind != "track" && !frClipGid(it)) return put(i, {why:"no Color"});
        olds.add(frKW(r.kk)); put(i, {neu:frKW(FR.repl) + (frLoses(it, FR.repl) ? " · recording lost" : "")});
      } else {
        if (FR_NONAME.includes(it.kind)) return put(i, {why:"has no name"});
        const l = frLab(it);
        const wn = FR.f.wname, nw = wn.m == "has" ? frNewLabel(l, String(wn.t).trim(), "has", FR.repl) : FR.repl;
        if (l === nw) return put(i, {why:"stays as it is"});
        olds.add('"' + l + '"'); put(i, {neu:nw, name:nw});
      } });
    out.ok = out.n > 0;
    if (out.n && level == "name" && FR.f.wname.m == "has") out.say = '"' + String(FR.f.wname.t).trim() + '" becomes "' + FR.repl + '", on ' + count("widget");
    else if (out.n) say(level == "kind" ? "kinds" : "names", level == "kind" ? frKW(FR.repl) : '"' + FR.repl + '"', "widget");
  } else if (T == "gesture"){
    const P = frGesturePlan(); out.by = P.by; out.n = P.n; out.conflicts = P.conflicts;
    out.ok = P.n > 0 && (!P.conflicts || !!FR.gmode);
    if (P.n){ L.forEach(({r, i})=>{ if (P.by[i] && P.by[i].key) olds.add(gWord(String(r.g).split("#")[0])); }); say("gestures", gWord(FR.repl), "gesture"); }
  } else if (T == "action" && level == "action"){
    const P = frActPlan(); out.by = P.by; out.n = P.n; out.ok = P.n > 0;
    if (out.n){ P.olds.forEach(x=>olds.add(x)); say("actions", P.name, "action"); }
  } else if (T == "action" && level == "apar"){
    if (!FR.repl) return out;
    L.forEach(({r, i})=>{ const x = frPlanActParam(r);
      if (x.why) return put(i, {why:x.why});
      olds.add(frParamWords(r).join(", ")); put(i, {neu:frDesc(x.a), a:x.a}); });
    out.ok = out.n > 0;
    if (out.n) say("parameters", FR.repl, "action", "");
  } else if (T == "action"){
    const P = frOptPlan(), news = new Set();
    const send = (r, t)=>{ const m = String(t).match(/^Send (\d+)/); if (!m) return t; const n = teSendNames(r.a, +m[1]); return n.length ? "send to " + n.join(" / ") : String(t).replace(/^(Send \d+)#\d+/, "$1"); };
    L.forEach(({r, i})=>{ const x = P.by[i]; if (!x) return; const neu = x.neu ? send(r, x.neu) : "";
      out.by[i] = {now:send(r, x.now), neu:x.why ? "" : neu, why:x.why.replace(/^(no send \d+ on [^,]+),.*/, "$1"), a:x.a};
      if (x.a){ out.n++; olds.add(send(r, x.now)); news.add(neu); } });
    out.ok = out.n > 0;
    if (out.n) out.say = FR.aopt + ": " + one(olds, "values") + (olds.size == 1 ? " becomes " : " become ") + one(news, "values") + ", on " + count("action");
  } else if (T == "target"){
    const ns = frNewStrip();
    const part = frPartWord();
    if ((!FR.repl && !ns && !part) || String(FR.repl || "").indexOf(FR_ANY) >= 0) return out;
    if (level == "target" && frFxCand()){
      const P = frFxPlan(); out.by = P.by; out.n = P.n; out.ok = P.ok;
      if (P.n) out.say = (P.olds.size > 1 ? P.olds.size + " different effects become " : [...P.olds][0] + " becomes ") + frFxCand().name + ", on " + count("action");
      return out;
    }
    let fit = null, vals = {};
    if (level != "param" && FR.repl && !frBusOf() && !ns){
      const F = frFitRows(L.map(x=>x.r)), seen = new Map();
      fit = x=>{ const k = JSON.stringify([fxAllowedKinds(x.a), x.old, x.total > 1]); if (!seen.has(k)) seen.set(k, fxFitFn([x])(FR.repl)); return seen.get(k); };
      fxLines(F.filter(x=>x.old !== FR.repl && x.par && fit(x))).forEach(l=>{ vals[l.k] = frTgVal(l); });
    }
    const news = new Set();
    L.forEach(({r, i})=>{ let x = level == "param" ? frPlanParam1(r) : FR.repl || ns ? frPlanTarget(r, fit, vals) : {why:"stays as it is"};
      if (part) x = frWithPart(r, x);
      if (x.why) return put(i, {why:x.why});
      const nt = x.a ? frTargetsOf(x.a) : [];
      const word = t=>level == "param" ? frParWord(t.par, t.id) : t.kind == "send" ? (ns ? t.label : t.name) : t.label;   // a new strip: the send by strip and bus
      const key = t=>ns && t.kind == "send" ? t.strip + "|" + t.bus : frTgLabel(t);   // two strips may have the same name
      const changed = l=>l.filter(t=>!r.tl.some(o=>key(o) == key(t)));
      r.m.filter(t=>level != "param" || (t.par && t.kind != "send")).forEach(t=>{ if (level == "param" || !x.a || !nt.some(n=>key(n) == key(t))) olds.add(word(t)); });
      if (x.a){ let L2 = changed(nt); if (ns && !L2.length) L2 = nt.filter(t=>t.strip == ns);   // the target was listed already
        L2.forEach(t=>news.add(word(t))); } else news.add("action removed");
      put(i, {neu:x.a ? frDesc(x.a) + (part ? " · " + part : "") : "action removed", a:x.a}); });
    out.ok = out.n > 0;
    if (out.n && !olds.size) out.say = part + ", on " + count("action");
    else if (out.n){ const things = level == "send" ? "sends" : level == "param" ? "parameters" : "targets";
      const neu = ns && news.size > 1 ? "sends on " + mxName(ns) : one(news, "targets");
      out.say = (olds.size > 1 ? olds.size + " different " + things + " become " : (ns ? "" : level == "send" ? "Send to " : level == "param" ? "Parameter " : "") + [...olds][0] + " becomes ") + neu + ", on " + count("action"); }
  } else if (T == "plugin"){
    const g = frPG();
    if (!g){ if (L.length) out.warn = "Tick one group"; return out; }
    if (!FR.repl) return out;
    const S = FR.repl != FR_MERGE ? frSwapGroup(FR.repl) : null, own = FR.repl == FR_MERGE ? FR.mowner : "";
    L.forEach(({r, i})=>{
      if (S){ if (r.gkey === FR.repl) return put(i, {why:"stays as it is"}); olds.add(r.name); return put(i, {neu:S.name}); }
      if (!own) return;
      if (r.id == own) return put(i, {why:"stays, shared"});
      if (FR.mskip && FR.mskip.has(r.id)) return put(i, {why:"not merged"});
      olds.add(frFileName(r.id)); put(i, {neu:frFileName(own)}); });
    out.ok = out.n > 0 && frPlOk();
    if (out.n) say("plugins", S ? S.name : "one shared " + frFileName(own), "slot");
  }
  return out;
}
function frHasRepl(){ return frIsBnd() || !!FR.rows.length; }
function frCanRepl(){ return frIsBnd() ? frBndPlan().ok : frPlan().ok; }
function frCount(){
  const go = document.getElementById("frgo"), n = FR.tick.size, cn = document.getElementById("frnt"), sb = document.getElementById("frselect");
  if (cn){ const shownI = new Set(frShown().map(x=>x.i)), hid = [...FR.tick].filter(i=>!shownI.has(i)).length; cn.textContent = n+" ticked"+(hid?" ("+hid+" of them hidden by the filters)":""); }
  if (go){ go.disabled = !n || !frCanRepl(); go.textContent = "Replace ticked"; }
  if (sb) sb.disabled = ![...FR.tick].some(i=>FR.rows[i] && !FR.rows[i].hw);
  const rb = document.getElementById("frrepl");
  if (rb) rb.disabled = !n && !frIsBnd() && !FR.repOpen;   // mappings / MIDI: the new values can be chosen before rows are ticked
}
function frNone(){
  if (FR.type == "bindings") return 'No mapping of this controller matches';
  if (FR.type == "midi") return 'No action in this project sends or receives MIDI like this';
  return 'Nothing found';
}

/* ---- the result list ---- */
function frSentence(n){                                               // what is found
  const f = FR.f, T = FR.type, any = FR.find == FR_ANY, q = k=>{ const x = f[k]; if (!x || !String(x.t).trim()) return ""; return (x.m == "is" ? "" : x.m == "has" ? "containing " : "not containing ") + '"' + String(x.t).trim() + '"'; };
  const pl = (w, many)=>n + " " + (n == 1 ? w : many || w + "s");
  const parts = [], exact = k=>frPicked(k) && f[k].m == "is" ? String(f[k].t).trim() : "";
  const whatName = T == "widget";
  if (f.wkind) parts.push("on " + frKW(f.wkind) + " widgets");
  if (q("wname") && !whatName) parts.push((f.wkind ? "named " : "on widgets ") + (f.wname.m == "is" ? (f.wkind ? "" : "named ") : "") + q("wname"));
  if (f.wcol) parts.push("on " + mxName(f.wcol) + " widgets");
  if (f.wpage !== undefined && f.wpage !== "") parts.push("on page " + pageName(+f.wpage));
  let head;
  const kindN = ()=>{ const w = frKW(FR.find), l = /^MIDI/.test(w) ? w : w.toLowerCase(); return n + " " + (n == 1 ? l : l.replace(/^(.*?)( \(.*\))?$/, "$1s$2")); };
  if (T == "widget") head = (any ? pl("widget and clip", "widgets and clips") : kindN()) + (whatName && q("wname") ? " named " + q("wname") : "");
  else if (T == "plugin"){ head = exact("pname") ? pl("copy", "copies") + " of the plugin " + exact("pname") : pl("plugin copy", "plugin copies") + (q("pname") ? " " + q("pname") : "");
    if (f.sits) head += " on " + f.sits; if (f.prepost) head += " " + f.prepost + "-fader"; return head; }
  else if (T == "target"){
    const tk = any ? "" : FR.find, nm = q("tname"), kind = tk ? frTKindName(tk) : "target";
    let o = "";
    if (tk == "send") o = nm ? "a send to bus " + nm : "a send";
    else if (tk && tk != "none"){ const k = tk == "midiplugin" || tk == "mididest" || tk == "keyboard" ? kind : tk == "colorgroup" ? "Color group" : kind.toLowerCase();
      o = (nm ? "the " + k + " " + nm : "a " + k).replace(/^a (?=[aeio])/i, "an "); }
    head = pl("action") + (tk == "none" ? " with no target" : o ? " that " + (n == 1 ? "controls " : "control ") + o : " with any target");
    if (q("par")) parts.push("with parameter " + q("par"));
  } else if (T == "action"){
    head = pl("action") + (exact("act2") ? " " + exact("act2") : q("act2") ? " " + q("act2") : "");
    if (q("apar")) parts.push("with parameter " + q("apar"));
    if (FR.aopt){ const v = FR.aval && frValues(FR.aopt).find(x=>"v:" + x.id === FR.aval); parts.push(v ? "with " + FR.aopt + " " + v.text : "with option " + FR.aopt); }
  } else head = pl("gesture") + (q("gsel") ? " " + q("gsel") : "");
  const what = frWhatKeys();
  if (f.tkind) parts.push("with target kind " + frTKindName(f.tkind));
  if (q("tname") && what.indexOf("tname") < 0) parts.push("with target name " + q("tname"));
  if (q("par") && what.indexOf("par") < 0 && T != "target") parts.push("with parameter " + q("par"));
  if (f.tcol) parts.push("with target Color " + mxName(f.tcol));
  if (f.tstrip) parts.push((FR.find == "send" ? "from " : "on ") + f.tstrip);
  if (f.tpage !== undefined && f.tpage !== "") parts.push("with a target on page " + pageName(+f.tpage));
  if (f.tclip) parts.push("with target clip kind " + frKW(f.tclip));
  if (f.act) parts.push("with action " + f.act);
  if (f.ges) parts.push("on the gesture " + f.ges);
  return [head].concat(parts).join(" ");
}
function frWhere(uid, g){ const it = itemByUid(uid); return [frWName({}, it), pageName(it.page), g === undefined ? "" : gLabel(it, g)].filter(Boolean).join(" · "); }
function frCells(r){                                                  // [found, where, now] of one row
  const T = FR.type;
  if (T == "widget"){ const it = itemByUid(r.uid); return [frWName(r, it), pageName(it.page), FR.repOpen && frLevel() == "name" ? (frLab(it) || "no name") : frKW(r.kk)]; }
  if (T == "plugin") return [frFileName(r.id), r.grp == "Effects" ? (r.ow.map(x=>mxName(x[0]) + " (" + x[1] + ")").join(", ") || "on no strip") : mxName(r.id), r.name];
  if (T == "gesture"){ const it = itemByUid(r.uid); return [gLabel(it, r.g), frWhere(r.uid), r.acts.map(x=>frDesc(x.a)).join("  |  ")]; }
  if (T == "target"){ const l = r.m.map(t=>t.kind == "send" ? "Send to " + t.name : t.kind == "none" ? "No target" : frTgLabel(t));
    return [[...new Set(l)].slice(0, 3).join(", ") + (new Set(l).size > 3 ? " +" + (new Set(l).size - 3) : ""), frWhere(r.uid, r.g), frDesc(r.a)]; }
  return [frColorWord(aName(r.a)), frWhere(r.uid, r.g), [frDirWord(r.a), frTgList(r.tl)].filter(Boolean).join(" → ")];
}
function frRowSq(r){                                                 // the Color square(s) of what a row found, as in the mixer
  if (FR.type == "plugin") return r.grp == "Effects" ? frSw("#" + r.id) : "";
  const t = FR.type == "target" && r.m && r.m[0]; return t && (t.kind == "colorgroup" || t.kind == "effect") ? frDot(t.tok) : "";
}
function frDraw(){
  const box = document.getElementById("frprev"); if (!box) return;
  const old = document.getElementById("frlist"), top = old && old.scrollTop || 0;
  if (!FR.find){ box.innerHTML = ""; FR.tick = new Set(); frRepFill(); frCount(); return; }
  if (!FR.rows.length){ box.innerHTML = '<div class="warn">'+frNone()+'.</div>'; FR.tick = new Set(); frRepFill(); frCount(); return; }
  if (frIsBnd()){ frRepFill(); frBndDraw(""); return; }
  const SH = frShown(), showNew = FR.repOpen && frHasRepl();
  frRepFill();                                                        // the panel first: it settles the picked mode and value
  const P = showNew ? frPlan() : null, opt = FR.type == "action" && !!FR.aopt, OP = opt && !showNew ? frOptPlan() : null;
  let h = '<div id="frsent" style="font-size:13px;font-weight:600">' + esc(frSentence(SH.length)) + '</div>'
    + (P && P.say ? '<div id="frsent2" style="font-size:13px;color:#9cf">' + esc(P.say) + '</div>' : "")
    + '<div class="row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:4px 0"><button type="button" class="tb tbs" id="frsa">Select all shown</button><button type="button" class="tb tbs" id="frsn">Select none shown</button>'
    + '<span id="frnt" style="color:var(--dim)"></span></div>';
  if (!SH.length) h += '<div class="warn" style="margin:4px 0">The filters hide all '+FR.rows.length+' hit(s). <button type="button" class="tb tbs" id="frclr">Clear filters</button></div>';
  h += '<div id="frlist" style="max-height:' + (FR.repOpen ? "22vh" : "36vh") + ';overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  const td = (x, st)=>'<td style="padding:3px'+(st||"")+'">'+x+'</td>';
  h += frHeadHTML(["", "Found", "Where", "Now"].concat(showNew ? ["New"] : []));
  const row = ({r, i})=>{
    const c = frCells(r), x = P && P.by[i], grey = x && x.why && FR.tick.has(i);
    let now = c[2]; if (opt){ const o = (x && x.now !== undefined) ? x : OP && OP.by[i]; if (o && o.now && o.now !== frDirWord(r.a)) now += " · " + FR.aopt + ": " + o.now; }
    return '<tr' + (grey ? ' data-frno' : '') + ' style="border-bottom:1px solid #1c1c22' + (grey ? ';opacity:.5' : '') + '"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i)?"checked":"")+'></td>'
      + td(frRowSq(r) + '<b>' + esc(c[0]) + '</b>') + td(esc(c[1])) + td(esc(now))
      + (showNew ? '<td data-frnew style="padding:3px;color:#9cf">' + esc(!x || !FR.tick.has(i) ? "" : x.why || x.neu || "") + '</td>' : "") + '</tr>'; };
  frList(box, h, SH, row, top);
  const $ = id=>document.getElementById(id), fc = $("frclr"), sa = $("frsa"), sn = $("frsn");
  if (fc) fc.onclick = ()=>{ FR.f = {}; FR.aval = ""; frRender(); frFind(); };
  if (sa) sa.onclick = ()=>{ frShown().forEach(x=>FR.tick.add(x.i)); frDraw(); };
  if (sn) sn.onclick = ()=>{ frShown().forEach(x=>FR.tick.delete(x.i)); frDraw(); };
  frCount();
}
const FR_CHUNK = 150;                                                 // rows drawn at once: the next ones follow while scrolling. Ticks, counts and Apply work on all hits
function frList(box, head, SH, row, top){                             // head = everything up to the column headers (the list box and its table are open)
  let n = Math.min(SH.length, top ? Math.max(FR_CHUNK, FR.drawn || 0) : FR_CHUNK);
  box.innerHTML = head + '<tbody id="frbody">' + SH.slice(0, n).map(row).join("") + '</tbody></table></div>';
  FR.drawn = n;
  const wire = ()=>box.querySelectorAll("[data-fr]").forEach(c=>c.onchange = ()=>{ const i = +c.dataset.fr; if (c.checked) FR.tick.add(i); else FR.tick.delete(i); frDraw(); });
  const l = document.getElementById("frlist");
  wire();
  if (!l) return;
  if (top) l.scrollTop = top;
  l.onscroll = ()=>{ if (n >= SH.length || l.scrollTop + l.clientHeight < l.scrollHeight - 300) return;
    const more = SH.slice(n, n + FR_CHUNK); n += more.length; FR.drawn = n;
    document.getElementById("frbody").insertAdjacentHTML("beforeend", more.map(row).join("")); wire(); };
}

/* ---- the Replace panel ---- */
const frSelH = (id, opts, cur, first, tl)=>'<select ' + (tl ? 'data-tl="' + tl + '" ' : "") + 'id="'+id+'" style="'+FR_SELCSS+'"><option value="">'+(first || "- pick one -")+'</option>'
  + opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur) == String(o[0]) ? " selected" : "")+'>'+esc(o[1])+'</option>').join("") + '</select>';
function frRepHTML(){
  const go = '<div class="row" style="margin-top:6px"><button class="tb primary" id="frgo" disabled>Replace ticked</button></div>';
  if (frIsBnd()) return frBndRepHTML(go);
  if (!frHasRepl()) return "";
  if (!frTicked().length) return go;
  const T = FR.type, level = frLevel(), K = '<div class="k">Replace with</div>';
  const none = why=>'<div class="warn">' + esc(why) + '</div>';
  let h = "";
  if (T == "action"){
    if (level == "action") return '<div id="frnabox"></div>' + go;
    if (level == "option") return K + '<div id="frovbox"></div>' + go;
    const opts = frActParamChoices(frTicked().map(x=>x.r)).filter(w=>frTicked().some(x=>frParamWords(x.r).join(", ") !== w));
    return K + (opts.length ? frSelH("frpr", opts.map(w=>[w, w]), FR.repl, null, "par") : none("no other parameter")) + go;
  }
  if (T == "gesture"){
    const L = frGestureChoices();
    h += K + (L.length ? frSelH("frpr", L.map(g=>[g, gWord(g)]), FR.repl) : none("no other gesture"));
    if (FR.repl && frGesturePlan().conflicts) h += '<div class="row" style="justify-content:flex-start;gap:12px;flex-wrap:wrap;margin:6px 0 0">'
      + FR_CONFLICT.map(m=>'<label><input type="radio" name="frgm" value="' + m[0] + '"' + (FR.gmode == m[0] ? " checked" : "") + '> ' + m[1] + '</label>').join("") + '</div>';
  } else if (T == "widget"){
    if (level == "kind"){
      const kks = new Set(frTicked().map(x=>x.r.kk)), to = frWidgetKinds().filter(x=>!(kks.size == 1 && kks.has(x[0])));
      h += K + frSelH("frpr", to, FR.repl);
      const n = frLostCount(); if (n) h += '<div class="warn" id="frlost" style="margin-top:4px">' + n + (n == 1 ? " recording" : " recordings") + ' lost</div>';
    } else h += K + '<input type="text" id="frnew" value="' + esc(FR.repl || "") + '" style="' + FR_SELCSS + '">';
  } else if (T == "plugin"){
    const g = frPG();
    if (!g) return none("Tick one group") + go;
    const own = frSwapOptions(), lib = frLibPlugins(g.grp);
    if (g.grp == "Effects" && g.key && g.ids.length > 1) own.unshift([FR_MERGE, "one shared instance of " + g.name]);
    const grp = (name, L)=>L.length ? '<optgroup label="' + name + '">' + L.map(o=>'<option value="' + esc(o[0]) + '"' + (FR.repl === o[0] ? " selected" : "") + '>' + esc(o[1]) + '</option>').join("") + '</optgroup>' : "";
    h += K + (own.length + lib.length ? '<select data-tl="tg" id="frpr" style="' + FR_SELCSS + '"><option value="">- pick one -</option>' + grp("Project", own) + grp("Library", lib) + '</select>' : none("no other plugin"));
    if (FR.repl == FR_MERGE){
      h += '<div class="k">Instance that stays</div>' + frSelH("frmo", g.ids.map(id=>[id, frInstLabel(id)]), FR.mowner, null, "id");
      if (FR.mowner) h += g.ids.filter(id=>id != FR.mowner).map(id=>'<label style="display:block"><input type="checkbox" data-frmc="'+id+'"'+(FR.mskip && FR.mskip.has(id) ? "" : " checked")+'> '+esc(frInstLabel(id))+'</label>').join("");
    } else if (FR.repl){ const L = frUsedParams(), known = frNewKnown(); if (L.length) h += frParamTableHTML(L, {known:()=>known, val:frLineVal, label:n=>n, skip:false}); }
  } else if (level == "send"){
    if (FR.nstrip && !mo(FR.nstrip)) FR.nstrip = "";
    h += K + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + frLevelBox("Target strip", frStripSelHTML())
      + frLevelBox("Send", frSelH("frpr", frBusList().map(b=>["bus:" + b[0], b[1]]), FR.repl, "- unchanged -", "tg")) + '</div>';
  } else if (level == "param"){
    const rows = frFitRows(frTicked().map(x=>x.r)).filter(x=>x.par), opts = [], cur = new Set(rows.map(x=>frParWord(x.par.name, x.t.id)));
    rows.forEach(x=>frParamKnownFor(x).forEach(n=>{ const w = frParWord(n, x.t.id); if (opts.indexOf(w) < 0 && !(cur.size == 1 && cur.has(w))) opts.push(w); }));
    h += K + (opts.length ? frSelH("frpr", opts.map(w=>[w, w]), FR.repl, null, "par") : none("no other parameter"));
  } else {
    const tg = [].concat(...frTicked().map(x=>x.r.m)), F = frFitRows(frTicked().map(x=>x.r)), reps = new Map();
    F.forEach(x=>{ const k = JSON.stringify([fxAllowedKinds(x.a), x.old, x.total > 1]); if (!reps.has(k)) reps.set(k, x); });
    const fits = [...reps.values()].map(x=>fxFitFn([x])), fit = v=>v === FR.repl || fits.some(f=>f(v));
    const buses = tg.some(t=>t.kind == "send") ? frBusList() : [];
    if (!F.length && !buses.length) return K + none("no target") + go;
    let sel = frPlainNames(frPickerHTML("frpr", "targets", {any:false, extra:fxExtraTargets(), fit:v=>F.length > 0 && fit(v)}).replace("- pick one from this project -", "- pick one -"));
    if (buses.length) sel = sel.replace("</option>", '</option><optgroup label="Send">' + buses.map(b=>'<option value="bus:'+esc(b[0])+'">'+esc(b[1])+'</option>').join("") + '</optgroup>');
    h += K + sel;
    if (frFxCand()) h += frFxHTML();
    else if (FR.repl && !frBusOf()){ const lines = fxLines(F.filter(x=>x.par && x.old !== FR.repl && fxFitFn([x])(FR.repl)));
      if (lines.length) h += frParamTableHTML(lines, {known:L=>fxKnownParams(FR.repl, L.src, L), val:frTgVal, label:(n, L, isNew)=>fxParamWord(n, isNew ? [FR.repl] : L.olds), skip:false}); }
  }
  if (frPartWanted()) h += frSelH("frpart", FR_PARTS, FR.part, "- unchanged -");
  return h + go;
}
function frNewValue(){ FR.part = ""; FR.nset = {}; FR.pmap = {}; FR.addOk = false; FR.pick = {}; FR.mowner = ""; FR.mskip = new Set(); FR.gmode = ""; FR.oval = null; FR.nstrip = ""; }
function frRepFill(){                                                 // (re)build the Replace panel and wire it
  const $ = id=>document.getElementById(id), P = $("frrp"), b = $("frrepl"), has = frHasRepl(); if (!P) return;
  if (b && b.style) b.style.display = has ? "" : "none";
  P.style.display = has && FR.repOpen ? "block" : "none";
  const top = P.scrollTop || 0;
  P.innerHTML = has && FR.repOpen ? frRepHTML() : "";
  if (top) P.scrollTop = top;
  const e = $("frpr"); if (e && FR.repl) e.value = FR.repl;
  if (e) e.onchange = ()=>{ const strip = frNewStrip(); FR.repl = e.value; frNewValue(); FR.nstrip = strip; frDraw(); };   // Kind Send: the two lists are picked apart
  const pt = $("frpart"); if (pt) pt.onchange = ()=>{ FR.part = pt.value; frDraw(); };
  const st = $("frst"); if (st) st.onchange = ()=>{ FR.nstrip = st.value; frDraw(); };
  P.querySelectorAll("[name=frgm]").forEach(r=>r.onchange = ()=>{ FR.gmode = r.value; frDraw(); });
  P.querySelectorAll("[data-frl]").forEach(c=>c.onchange = ()=>{ FR.pmap = FR.pmap || {}; FR.pmap[c.dataset.frl] = c.value; frDraw(); });
  P.querySelectorAll("[data-frpick]").forEach(c=>c.onchange = ()=>{ FR.pick = FR.pick || {}; FR.pick[c.dataset.frpick] = c.value; frDraw(); });
  P.querySelectorAll("[data-frmc]").forEach(c=>c.onchange = ()=>{ FR.mskip = FR.mskip || new Set(); if (c.checked) FR.mskip.delete(c.dataset.frmc); else FR.mskip.add(c.dataset.frmc); frDraw(); });
  const mo_ = $("frmo"); if (mo_) mo_.onchange = ()=>{ FR.mowner = mo_.value; FR.mskip = new Set(); frDraw(); };
  const ad = $("fradd"); if (ad) ad.onchange = ()=>{ FR.addOk = ad.checked; frDraw(); };
  const nw = $("frnew");
  if (nw) nw.oninput = ()=>{ FR.repl = nw.value; const at = nw.selectionStart; frDraw(); const n = $("frnew"); if (n && n !== nw){ n.focus(); n.setSelectionRange(at, at); } };
  if (FR.type == "action" && !frIsBnd() && FR.repOpen){ if (frLevel() == "action") frActFill(); else if (frLevel() == "option") frOptFill(); }
  const go = $("frgo"); if (go) go.onclick = frApply;
  frBndRepWire();
}
function frApply(){
  if (frIsBnd()) return frBndApply();
  if (!FR || !FR.tick.size) return;
  const P = frPlan(); if (!P.ok) return;
  const T = FR.type, level = frLevel();
  if (T == "plugin") return frApplyPlug();
  if (T == "gesture") return frGestureApply(P);
  if (T == "target" && level == "target" && frFxCand()) return frFxApply();
  if (T == "action" && level == "option") return frOptApply();
  if (T == "widget"){
    const rows = frTicked().filter(x=>P.by[x.i] && P.by[x.i].neu), repl = FR.repl;
    let nDel = 0, nHw = 0;
    commit(()=>{ const cut = [];                                      // saved widgets / clips that turn into the other sort
      rows.forEach(({r, i})=>{ if (!rawOf(r.uid)) return;
        if (level == "name") return setEdit(r.uid, {label:P.by[i].name});
        const was = itemByUid(r.uid); if (!was.isNew && (was.kind == "track") != (String(repl).indexOf("track:") === 0)) cut.push(String(was.id));
        E.edits[r.uid] = frSwapEdit(r.uid, repl); });
      if (cut.length){ const res = frDropAim(cut); nDel = res.del; nHw = res.hw; } });
    toast((level == "name" ? "Renamed " : "Changed ") + rows.length + " widget(s) / clip(s)" + (level == "name" ? "" : " to " + frKW(repl)),
      (nDel ? nDel + " action(s) removed. " : "") + "Ctrl+Z = undo");
    closeModal(); return;
  }
  const per = {}; let n = 0, nGone = 0;
  frTicked().forEach(({r, i})=>{ const x = P.by[i]; if (x && !x.why && x.a !== undefined){ (per[r.uid] = per[r.uid] || []).push({r:r, a:x.a}); n++; } });
  commit(()=>{ E.drafts = E.drafts || {};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid)), gone = [];
      per[uid].forEach(x=>{ if (x.a === null) gone.push([x.r.bi, x.r.ai]); else L[x.r.bi].a[x.r.ai] = x.a; });
      gone.sort((a, b)=>b[0] - a[0] || b[1] - a[1]).forEach(g=>{ L[g[0]].a.splice(g[1], 1); nGone++; });
      E.drafts[uid] = L.filter(b=>b.a.length); }); });
  toast("Replaced " + n + " action(s) on " + Object.keys(per).length + " widget(s)", (nGone ? nGone + " action(s) removed. " : "") + "Ctrl+Z = undo");
  closeModal();
}
function frSelectTicked(){                                            // select the widgets of the ticked rows, on every page, and close the popup
  const uids = []; FR.rows.forEach((r,i)=>{ if (FR.tick.has(i) && !r.hw && r.uid != null && uids.indexOf(String(r.uid)) < 0) uids.push(String(r.uid)); });
  if (!uids.length) return;
  FR.sig = snap(); FR_LAST = FR;
  closeModal();
  if (typeof mxOpen !== "undefined" && mxOpen) mxToggle(false);
  if (mode != "setup") setMode("setup");
  if (tab == "c" || tab == "m") tab = "w";
  sel = new Set(uids); drawSel(); renderPanel(); updateTop();
}
const FR_SELCSS = 'width:100%;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px';
const FR_ANYOPT = '<option value="' + FR_ANY + '">Any</option>';
/* ---- the filters and the whole popup ---- */
const FR_INCSS = 'min-width:0;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px';
function frOptions(opts, cur, first){
  return (first === null ? "" : '<option value="">' + first + '</option>') + opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur) == String(o[0]) ? " selected" : "")+'>'+esc(o[1])+'</option>').join("");
}
function frNameBox(k, names){                                         // is exactly / contains / does not contain + a text that suggests the names that occur
  const f = FR.f[k] || {m:frMode(k), t:""};
  return '<div style="display:flex;gap:3px;min-width:0"><select data-frm="'+k+'" style="'+FR_INCSS+';flex:0 0 auto">' + frOptions(FR_NAMEMODES, f.m, null) + '</select>'
    + '<input type="text" data-frt="'+k+'" id="frt_'+k+'" list="frdl_'+k+'" value="'+esc(f.t)+'" style="'+FR_INCSS+';flex:1;width:110px">'
    + '<datalist id="frdl_'+k+'">' + names.map(n=>'<option value="'+esc(n)+'">').join("") + '</datalist></div>';
}
function frFiltersHTML(){                                             // "Where": only filters that say where to look
  const keys = frApplies(), has = k=>keys.indexOf(k) >= 0, f = FR.f;
  const lab = (k, text, inner, w)=>'<div data-fl="'+k+'" style="display:flex;flex-direction:column;min-width:0;flex:0 1 '+(w || 130)+'px"><span class="k" style="margin:0;font-size:11px;color:var(--dim)">'+text+'</span>'+inner+'</div>';
  const sel = (k, opts, cur, first)=>{ const v = cur === undefined ? "" : cur; return '<select data-frf="'+k+'" style="'+FR_INCSS+';max-width:100%">' + frOptions(opts, v, first === undefined ? "Any" : first) + '</select>'; };
  const what = frWhatKeys(), at = k=>has(k) && what.indexOf(k) < 0;
  const list = (k, text, w)=>{ if (!at(k)) return ""; const L = frSuggest(k).map(x=>Array.isArray(x) ? x : [x, x]); if (f[k] !== undefined && f[k] !== "" && !L.some(x=>String(x[0]) == String(f[k]))) L.push([f[k], k == "tkind" ? frTKindName(f[k]) : f[k]]);
    return L.length ? lab(k, text, sel(k, L, f[k]), w) : ""; };
  const name = (k, text)=>{ if (!at(k)) return ""; const L = frSuggest(k); return L.length || (f[k] && f[k].t) ? lab(k, text, frNameBox(k, L), 240) : ""; };
  const pages = Array.from({length:(D.pages || []).length}, (_, j)=>[j, pageName(j)]);
  const colors = (RT.colors || []).map(c=>[String(c.id), c.name]);
  let w = "";
  if (at("wpage")) w += lab("wpage", "Widget page", sel("wpage", pages, f.wpage));
  if (at("wcol")) w += lab("wcol", "Widget Color", sel("wcol", colors, f.wcol));
  w += name("wname", "Widget name");
  if (at("wkind")) w += lab("wkind", "Widget kind", sel("wkind", frWidgetKinds(), f.wkind));
  w += list("tkind", "Target kind", 150) + name("tname", "Target name") + list("tcol", "Target Color");
  if (FR.type != "target" || FR.find == "send" || FR.find == "effect" || FR.find == FR_ANY) w += list("tstrip", "Target strip");
  w += name("par", "Parameter") + list("tpage", "Target page") + list("tclip", "Target clip kind", 150) + list("act", "Action", 210) + list("ges", "Gesture") + list("sits", "Sits on");
  if (at("prepost")) w += lab("prepost", "Pre / post fader", sel("prepost", FR_PREPOST, f.prepost));
  return w ? '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:6px"><b style="flex:0 0 52px;font-size:12px;padding-bottom:3px">Where</b>' + w + '</div>' : "";
}
function frKindOptions(cur, first, rows){                             // the 18 target kinds in 3 groups, with the number of actions; greyed when there is none
  const n = {};
  rows.forEach(r=>{ const tl = r.acts ? [].concat(...r.acts.map(x=>x.tl)) : (r.tl || []); new Set(tl.map(t=>t.kind)).forEach(k=>{ n[k] = (n[k] || 0) + 1; }); });
  return first + FR_TKINDS.map(g=>'<optgroup label="'+g[0]+'">' + g[1].map(x=>'<option value="'+x[0]+'"'+(cur == x[0] ? " selected" : "")+(n[x[0]] || cur == x[0] ? "" : " disabled")+'>'+x[1]+' ('+(n[x[0]] || 0)+')</option>').join("") + '</optgroup>').join("");
}
function frOptNames(){                                                // the options of the found actions: the card's fields, without the parameter and without unnamed codes
  const out = [];
  frRowsAt("aopt").forEach(r=>{ const F = frFieldsOf(r); Object.keys(F).forEach(l=>{ const f = F[l];
    if (l == "Parameter" || l == "Plugin parameter" || /\((code|number|raw)\)$/.test(l) || (f.type == "raw" && f.ty != "b" && !f.words)) return;
    if (out.indexOf(l) < 0 && (f.always || frStored(f))) out.push(l); }); });
  return out;
}
function frLevelBox(label, inner, w){ return '<div style="display:flex;flex-direction:column;min-width:0;flex:' + (w || "1 1 170px") + '"><span class="k" style="margin:0;font-size:11px;color:var(--dim)">' + label + '</span>' + inner + '</div>'; }
function frNameLevel(k, label){                                       // one name of the What line: is exactly (a list, first "Any") / contains / does not contain (a text)
  const f = FR.f[k] || {m:frMode(k), t:""}, names = frSuggest(k);
  const mode = '<select data-frm="' + k + '" style="' + FR_INCSS + ';flex:0 0 auto">' + frOptions(FR_NAMEMODES, f.m, null) + '</select>';
  let inner;
  if (f.m == "is"){ const L = names.slice(); if (f.t && !L.some(n=>String(n).toLowerCase() == String(f.t).toLowerCase())) L.push(f.t);
    inner = '<select ' + ({tname:'data-tl="tg" ', pname:'data-tl="tg" ', par:'data-tl="par" ', apar:'data-tl="par" '}[k] || "") + 'data-frw="' + k + '" id="frw_' + k + '" style="' + FR_INCSS + ';flex:1">' + frOptions(L.map(n=>[n, n]), f.t, "Any") + '</select>'; }
  else inner = '<input type="text" data-frt="' + k + '" id="frt_' + k + '" list="frdl_' + k + '" value="' + esc(f.t) + '" placeholder="Any" style="' + FR_INCSS + ';flex:1;width:90px">'
    + '<datalist id="frdl_' + k + '">' + names.map(n=>'<option value="' + esc(n) + '">').join("") + '</datalist>';
  return frLevelBox(label, '<div style="display:flex;gap:3px;min-width:0">' + mode + inner + '</div>', "1 1 320px");
}
function frWhatHTML(){
  const T = FR.type, sel = inner=>'<select id="frwhat" style="'+FR_SELCSS+'">' + inner + '</select>';
  if (T == "bindings") return frLevelBox("What", frListHTML("frwhat", frBndDevices(), false), "1");
  if (T == "midi"){
    const L = frMidWhat(), grps = []; L.forEach(o=>{ if (o[2] && grps.indexOf(o[2]) < 0) grps.push(o[2]); });
    const one = o=>'<option value="'+esc(o[0])+'">'+esc(o[1])+'</option>';
    return frLevelBox("What", sel(FR_ANYOPT + grps.map(g=>'<optgroup label="'+esc(g)+'">'+L.filter(o=>o[2] == g).map(one).join("")+'</optgroup>').join("")).replace("<select", '<select data-tl="tg"'), "1");
  }
  if (T == "plugin") return frNameLevel("pname", "Plugin");
  if (T == "gesture") return frNameLevel("gsel", "Gesture");
  if (T == "widget"){
    const n = {}; frItems().forEach(it=>{ const k = frKK(it); n[k] = (n[k] || 0) + 1; });
    let h = frLevelBox("Kind", sel(FR_ANYOPT + frWidgetKinds().map(o=>'<option value="' + o[0] + '"' + (n[o[0]] || FR.find == o[0] ? "" : " disabled") + '>' + esc(o[1]) + ' (' + (n[o[0]] || 0) + ')</option>').join("")), "0 1 200px");
    h += frNameLevel("wname", "Name");
    return h;
  }
  if (T == "target"){
    let h = frLevelBox("Kind", sel(frKindOptions(FR.find, FR_ANYOPT, frAllRows())), "0 1 200px");
    if (FR.find != FR_ANY && FR.find != "none"){ h += frNameLevel("tname", "Name");
      if (FR.find != "send" && frPicked("tname") && (frPicked("par") || frRowsAt("par").some(r=>r.tl.some(t=>t.par && t.kind == FR.find && frNameOk([t.name], "tname"))))) h += frNameLevel("par", "Parameter"); }
    return h;
  }
  let h = frNameLevel("act2", "Action");
  if (frPicked("apar") || frRowsAt("apar").some(r=>frParamWords(r).length)) h += frNameLevel("apar", "Parameter");
  const opts = frOptNames(); if (FR.aopt && opts.indexOf(FR.aopt) < 0) opts.push(FR.aopt);
  if (opts.length) h += frLevelBox("Option", '<select id="frfo" style="' + FR_INCSS + '">' + frOptions(opts.map(l=>[l, l]), FR.aopt, "Any") + '</select>', "0 1 190px");
  if (FR.aopt) h += frLevelBox("Value", '<select id="frfv" style="' + FR_INCSS + '">' + frValueOptsHTML().replace(">any<", ">Any<") + '</select>', "0 1 190px");
  return h;
}
const FR_DEEPER = {tname:["par"], act2:["apar"], apar:[]};
function frLevelChanged(k){                                           // a level of the What line changed: everything below it is open again
  if (k == "act2" || k == "tname") (FR_DEEPER[k] || []).forEach(x=>delete FR.f[x]);
  if (["act2", "apar"].indexOf(k) >= 0){ FR.aopt = ""; FR.aval = ""; }
  if (["act2", "apar", "tname", "par", "gsel", "pname"].indexOf(k) >= 0 || (k == "wname" && FR.type == "widget")){ FR.repl = ""; frNewValue(); }
}
function frListHTML(id, opts, any){                                  // a list of [value, label, group?]; entries with a group come under bold, unselectable group titles
  const one = o=>'<option value="'+esc(o[0])+'">'+esc(o[1])+'</option>', grps = [];
  opts.forEach(o=>{ if (o[2] && grps.indexOf(o[2]) < 0) grps.push(o[2]); });
  return '<select id="'+id+'" style="'+FR_SELCSS+'"><option value="">- pick one from this project -</option>' + (any ? FR_ANYOPT : "")
    + (grps.length ? grps.map(g=>'<optgroup label="'+esc(g)+'">'+opts.filter(o=>o[2] == g).map(one).join("")+'</optgroup>').join("") : opts.map(one).join("")) + '</select>'; }
function frRenderFilters(){                                           // the What line and the Where filters, rebuilt after every change (the focused text box keeps its caret)
  if (frIsBnd()) return;
  const box = document.getElementById("frfilters2"), what = document.getElementById("frwhatbox"); if (!box) return;
  const ae = document.activeElement, id = ae && ae.id && /^fr[tw]_/.test(ae.id) ? ae.id : "", at = id && /^frt_/.test(id) ? ae.selectionStart : 0;
  what.innerHTML = frWhatHTML();
  box.innerHTML = frFiltersHTML();
  const redo = ()=>{ FR.tick = new Set(frShown().map(x=>x.i)); frDraw(); };
  const all = [what, box], each = (s, fn)=>all.forEach(b=>b.querySelectorAll(s).forEach(fn));
  each("[data-frf]", c=>c.onchange = ()=>{ const k = c.dataset.frf; if (c.value === "") delete FR.f[k]; else FR.f[k] = c.value; frPrune(); redo(); frRenderFilters(); });
  each("[data-frm]", c=>c.onchange = ()=>{ const k = c.dataset.frm, f = frNF(k); frSetMode(k, c.value); if (f.m == "is" && !frSuggest(k).some(n=>String(n).toLowerCase() == String(f.t).toLowerCase())) f.t = ""; frLevelChanged(k); redo(); frRenderFilters(); });
  each("[data-frw]", c=>c.onchange = ()=>{ const k = c.dataset.frw; frNF(k).t = c.value; frLevelChanged(k); redo(); frRenderFilters(); });
  each("[data-frt]", c=>{ c.oninput = ()=>{ frNF(c.dataset.frt).t = c.value; frLevelChanged(c.dataset.frt); redo(); };
    c.onchange = ()=>{ frNF(c.dataset.frt).t = c.value; frLevelChanged(c.dataset.frt); redo(); setTimeout(frRenderFilters, 0); }; });
  const $ = x=>document.getElementById(x);
  const wh = $("frwhat"); if (wh){ wh.value = FR.find; wh.onchange = ()=>{ FR.find = wh.value; FR.repl = ""; frNewValue(); FR.aopt = ""; FR.aval = "";
    if (FR.type == "target"){ delete FR.f.tname; delete FR.f.par; delete FR.f.tstrip; } if (FR.type == "widget") delete FR.f.wname; frPrune(); frFind(); }; }
  const fo = $("frfo"); if (fo) fo.onchange = ()=>{ FR.aopt = fo.value; FR.aval = ""; FR.repl = ""; frNewValue(); redo(); frRenderFilters(); };
  const fv = $("frfv"); if (fv) fv.onchange = ()=>{ FR.aval = fv.value; FR.oval = null; redo(); };
  if (id){ const e = $(id); if (e && e.focus){ e.focus(); if (e.setSelectionRange && /^frt_/.test(id)) e.setSelectionRange(at, at); } }
}
function frRender(){                                                  // the whole popup, from the state in FR
  const nSel = (FR.uids && FR.uids.length) || 0;
  const fsel = (id, opts, cur, off)=>'<select id="'+id+'"'+(off?" disabled":"")+' style="'+FR_INCSS+';max-width:100%">'+frOptions(opts, cur, null)+'</select>';
  const top = (text, inner, w)=>'<div style="display:flex;flex-direction:column;min-width:0;flex:'+w+'"><span class="k" style="margin:0;font-size:11px;color:var(--dim)">'+text+'</span>'+inner+'</div>';
  const where = '<label><input type="radio" name="frscope" value="project" '+(FR.scope=="project"?"checked":"")+'> whole project</label>'
    + '<label style="'+(nSel?"":"opacity:.45")+'"><input type="radio" name="frscope" value="sel" '+(FR.scope=="sel"?"checked":"")+(nSel?"":" disabled")+'> only the '+nSel+' selected widget(s)</label>';
  document.getElementById("mbox").innerHTML = '<h2>Find &amp; replace</h2>'
    + '<div style="display:flex;gap:8px">' + top("Type", '<select id="frtype" style="'+FR_SELCSS+'">' + frOptions(FR_TYPES, FR.type, null) + '</select>', "0 0 150px")
    + '<div id="frwhatbox" style="display:flex;gap:8px;flex:1;min-width:0;flex-wrap:wrap">' + frWhatHTML() + '</div></div>'
    + (frIsBnd() ? frBndFilters(fsel) : '<div id="frfilters2"></div>')
    + '<div style="display:flex;gap:12px;align-items:center;margin-top:6px">' + where + '<button class="tb primary" id="frfind">Find</button></div>'
    + '<div id="frprev" style="margin-top:6px"></div>'
    + '<div class="row" style="margin-top:6px"><button class="tb" id="frclose">Close</button>' + (FR.type == "plugin" ? "" : '<button class="tb" id="frselect" title="Select the widgets of the ticked rows, on every page">Select ticked</button>')
    + '<button class="tb" id="frrepl">Replace…</button></div>'
    + '<div id="frrp" style="display:none;border-top:1px solid #2a2a33;margin-top:6px;padding-top:4px;max-height:22vh;overflow:auto"></div>';
  const $ = id=>document.getElementById(id);
  const wh = $("frwhat"); if (wh && FR.find) wh.value = FR.find;
  const reset = ()=>{ FR.repl = ""; frNewValue(); FR.aopt = ""; FR.aval = ""; FR.f = {}; };
  $("frtype").onchange = ()=>{ FR.type = $("frtype").value; FR.find = FR.type == "bindings" ? "" : FR_ANY; reset(); FR.rows = []; FR.tick = new Set(); frBndReset(true); frPrune(); frRender(); frFind(); };
  if (wh && (FR.type == "bindings" || FR.type == "midi")) wh.onchange = ()=>{ FR.find = wh.value; reset(); frPrune(); if (frIsBnd()) frBndReset(false); frRender(); frFind(); };
  frBndWire();
  frRenderFilters();
  if (frIsBnd()) document.getElementById("mbox").querySelectorAll("[data-frm],[data-frt]").forEach(c=>c.onchange = ()=>{ if (c.dataset.frm) frSetMode(c.dataset.frm, c.value); else frNF(c.dataset.frt).t = c.value; if (FR.find) frFind(); });
  $("frfind").onclick = frFind;
  const fs = FR.type == "plugin" ? null : $("frselect"); if (fs) fs.onclick = frSelectTicked;
  $("frrepl").onclick = ()=>{ FR.repOpen = !FR.repOpen; frDraw(); };
  document.getElementById("mbox").querySelectorAll("[name=frscope]").forEach(r=>r.onchange=()=>{ FR.scope = r.value; if (frIsBnd()){ FR.btg = ""; FR.bprof = ""; FR.bctl = new Set(); FR.blast = null; frRender(); } frFind(); });
  $("frclose").onclick = closeModal;
}
function frFindAll(){ frFind(); }
const frSelKey = L=>L.map(String).sort().join(",");
function frOpen(uids){                                                // every way in works on the current selection (uids: a given list, e.g. the right-clicked widget)
  const now = uids && uids.length ? uids.map(String) : [...sel].map(String), own = now.length ? now : null;
  const keep = !(uids && uids.length) && FR_LAST && FR_LAST.sig === snap();      // opened again with nothing changed in the project: show the last search
  const moved = keep && FR_LAST.selKey !== frSelKey(now);                        // ... but never with an old selection
  FR = keep ? FR_LAST : {type:"target", find:FR_ANY, f:{}, repl:"", scope:own ? "sel" : "project", uids:own, selKey:frSelKey(now), rows:[], tick:new Set(),
    fkind:"all", fpage:-1, fst:"", aopt:"", aval:"", oval:null, repOpen:false, sig:snap()};
  if (moved){ FR.uids = own; FR.scope = own ? "sel" : "project"; FR.selKey = frSelKey(now); FR.btg = ""; FR.bprof = ""; FR.bctl = new Set(); FR.blast = null; }
  FR_GLOB = null;
  if (!keep) frBndReset(true);
  FR_LAST = FR;
  const box = document.getElementById("mbox"); if (box && box.style){ box.style.width = "min(1100px,96vw)"; box.style.maxHeight = "calc(100vh - 62px)"; box.style.padding = "10px 16px"; }
  frRender();
  document.getElementById("modal").style.display = "flex";
  if (keep && !moved){ frRenderFilters(); frDraw(); } else frFindAll();
}
/* speed: what is computed from the whole project is kept for the length of one pass (a draw, a search, a filter rebuild), where the project can't change */
let FR_MEMO = null;
const frScoped = fn=>function(){ if (FR_MEMO) return fn.apply(this, arguments); FR_MEMO = new Map(); try { return fn.apply(this, arguments); } finally { FR_MEMO = null; } };
const frKept = (name, fn, key)=>function(){ if (!FR_MEMO) return fn.apply(this, arguments);
  const k = name + (key ? key.apply(null, arguments) : ""); if (!FR_MEMO.has(k)) FR_MEMO.set(k, fn.apply(this, arguments)); return FR_MEMO.get(k); };
frTargets = frKept("targets", frTargets);
frMidDests = frKept("middests", frMidDests);
fxTarget = frKept("target:", fxTarget, v=>v);
fxKnownParams = frKept("params:", fxKnownParams, (v, src, line)=>JSON.stringify([v, src, line && line.name, line && line.olds]));
rpGroups = frKept("rpgroups", rpGroups);                               // counts the actions of every plugin: far too slow to redo per parameter line
frPlugGroups = frKept("plugs", frPlugGroups);
frFileGroups = frKept("fileplugs", frFileGroups);
frDraw = frScoped(frDraw);
frFind = frScoped(frFind);
frRender = frScoped(frRender);
frRenderFilters = frScoped(frRenderFilters);
const _frCloseModal = closeModal;
closeModal = function(){ const b = document.getElementById("mbox"); if (b && b.style){ b.style.width = ""; b.style.maxHeight = ""; b.style.padding = ""; } return _frCloseModal.apply(this, arguments); };
/* ---- widget / clip kind swap. Every kind can become every other one, clips too. It lives in E.edits[uid] (kind / style, for a clip
   midiclip / loop / Color) until the save, where payload.retype = {id: spec} says what the row becomes. A widget that is still new is
   simply created as its new kind. Actions stay on their gesture. ---- */
const FR_NONAME = ["rotaryencoder", "clipslicer"];                   // the kinds that keep no name in the file
const FR_SWAPKEYS = ["kind", "style", "options", "titles", "count", "text", "midiclip", "loop", "filled", "content", "dial", "feedback", "toggle", "lab0"];
const frNewKeys = kind=>clone((ADDK.find(d=>d.kind == kind) || {}).x || {});   // what a brand-new widget of this kind gets
function frClipGid(it){                                               // the Color a widget gets when it becomes a clip: as a new clip on its page would
  if (E.clipColour && mo(E.clipColour) && !isDelMx(E.clipColour)) return E.clipColour;
  const t = itemsOf(it.page).find(x=>x.kind == "track" && trackGid(x));
  return (t && trackGid(t)) || paletteOrder()[0] || null;
}
function frSwapEdit(uid, kk){                                         // the whole edit of one widget / clip after "make it a kk"
  const b = rawOf(uid), cur = itemByUid(uid), e = Object.assign({}, E.edits[uid]);
  if (e.lab0 !== undefined) e.label = e.lab0;                         // it was a rotary encoder in the draft: the name comes back
  FR_SWAPKEYS.forEach(k=>{ delete e[k]; });
  const parts = kk.split(":"), toClip = parts[0] == "track";
  if (toClip !== (b.kind == "track")){ delete e.gid; delete e.group; delete e.color; }
  if (kk === frKK(b)) return e;                                       // back to what it was
  if (toClip){
    const midi = parts[1] == "midi";
    Object.assign(e, {kind:"track", style:null, midiclip:midi, loop:parts[2] == "loop"});
    if (b.kind != "track" || midi != !!b.midiclip) Object.assign(e, {filled:false, content:"new, empty"});
    if (cur.kind != "track" && b.kind != "track"){ const g = frClipGid(cur); e.gid = g; e.group = mxName(g); }
  } else {
    Object.assign(e, {kind:parts[0], style:parts[0] == "slider" ? parts[1] : null}, frNewKeys(parts[0]));
    if (parts[0] == "slider") e.style = parts[1];
  }
  if (FR_NONAME.includes(parts[0])){ e.lab0 = e.label !== undefined ? e.label : b.label; e.label = ""; }   // no name in the file
  else if (toClip && b.kind != "track" && !frLab(Object.assign({}, b, e))) { const g = e.gid !== undefined ? e.gid : frClipGid(cur); e.label = teNoName(g) ? "Clip" : mxName(g); }   // a clip without a name takes its Color's (a color word is no name)
  return e;
}
function frRetypeSpec(uid){                                           // what an object of the FILE becomes, else null: {to, style?, midi?, loop?, ...the new kind's keys}
  const b = BYUID[uid], e = E.edits[uid]; if (!b || !e || e.deleted) return null;
  const it = itemByUid(uid), kk = frKK(it); if (kk === frKK(b)) return null;
  let sp;
  if (it.kind == "track") sp = {to:"track", midi:!!it.midiclip, loop:it.loop !== false};
  else if (it.kind == "slider") sp = {to:"slider", style:kk.split(":")[1]};
  else sp = Object.assign({to:it.kind}, frNewKeys(it.kind));
  if (it.kind == "track" && b.kind != "track" && it.gid) sp.gid = String(it.gid);
  return sp;
}
function frCopyFrom(a, it){                                           // "from" of a new widget: null when its source in the file is of another kind
  if (a.from === undefined || a.from === null) return null;
  const s = BYID[a.from] || BYUID[a.from]; return s && s.kind !== it.kind ? null : String(a.from);
}
function frRetypePayload(){ const out = {}; for (const uid in E.edits){ const sp = frRetypeSpec(uid); if (sp) out[uid] = sp; } return out; }
function frSpecKind(sp){ return sp.to == "track" ? "track:" + (sp.midi ? "midi" : "audio") + ":" + (sp.loop ? "loop" : "oneshot") : sp.to == "slider" ? "slider:" + sp.style : sp.to; }
function frSwapWords(b, sp){ return "swapped " + frKW(frKK(b)) + " → " + frKW(frSpecKind(sp)); }   // for the Changes list

/* ---- build F: the types "Controller bindings" (TE-85) and "MIDI" (TE-103) ----
   Controller bindings: What = one controller; filters = its controls (tick list, Shift+click ticks a range), the target (Color / instrument / effect) and the message kind.
   MIDI: every action that sends MIDI (widgets, controller bindings) and every controller binding that receives it; What = Any, one destination or one source.
   Replace changes the channel, the number (set to / move by) and, for Controller bindings, the message kind of the ticked bindings; MIDI also swaps the destination
   of a Send MIDI action. A binding change is a staged hardware edit {retrig:true, ntrig} (E.hwd, then E.hw -> payload.hw): the writer (lp_push05) rewrites only
   that binding's Trigger and keeps its actions. One commit() = one Ctrl+Z. Nothing here shows an object number. */
const FR_BKINDS = [["cc", "CC"], ["note", "Note"], ["pc", "Program Change"]];
function frIsBnd(){ return !!FR && (FR.type == "bindings" || FR.type == "midi"); }
function frBkW(k){ const x = FR_BKINDS.find(y=>y[0] == k); return x ? x[1] : String(k || ""); }
function frBndReset(all){                                             // the state of the two types (all = also the Replace fields)
  FR.bctl = new Set(); FR.bprof = ""; FR.btg = ""; FR.bkind = ""; FR.blast = null; FR.mch = ""; FR.mkind = ""; FR.mnum = "";
  if (all){ FR.rch = ""; FR.rnum = ""; FR.rmode = "set"; FR.rkind = ""; FR.rdest = ""; FR.rtg = ""; FR.pmap = {}; }
}
function frTrigParse(t){                                              // raw trigger "[h:]<status><number>[<value>][#bank]" -> {pre, kind, off, ch, num, val, q}; null for other messages
  const m = String(t == null ? "" : t).match(/^([a-z]:)?([89abc])([0-9a-f])([0-9a-f]{2})([0-9a-f]{2})?(#[0-9a-f]+)?$/); if (!m) return null;
  return {pre:m[1] || "", kind:m[2] == "b" ? "cc" : m[2] == "c" ? "pc" : "note", off:m[2] == "8", ch:parseInt(m[3], 16) + 1, num:parseInt(m[4], 16), val:m[5] || "", q:m[6] || ""};
}
function frTrigBuild(p){
  const h2 = v=>Math.max(0, Math.min(127, v | 0)).toString(16).padStart(2, "0");
  const st = p.kind == "cc" ? "b" : p.kind == "pc" ? "c" : (p.off ? "8" : "9");
  return p.pre + st + (Math.max(1, Math.min(16, p.ch)) - 1).toString(16) + h2(p.num) + (p.kind == "pc" ? "" : p.val) + p.q;
}
function frMsgWords(p){ return frBkW(p.kind) + (p.kind == "note" && p.off ? " off" : "") + " " + p.num + " · channel " + p.ch + (p.q ? " · bank " + (parseInt(p.q.slice(1), 16) || p.q.slice(1)) : ""); }
function frBndKey(b){ return hwBaseKey(b) + "\u0000retrig"; }
function frBndCur(b){ const k = frBndKey(b), e = (E.hwd || {})[k] || (E.hw || {})[k]; return e ? e.ntrig : b.trig; }   // the binding's trigger as the project would have it now
function frCtlShort(device){ const v = ((window.LP_CTRL || {}).views || {})[device]; return (v && v.short) || device; }
function frCtlLabel(device){                                          // the controller's short name; the full device name when two listed controllers share one
  const devs = [...new Set(HW.map(b=>b.device))], s = frCtlShort(device);
  return devs.some(d=>d != device && frCtlShort(d) == s) ? device : s;
}
function frCtlOf(b, p){                                               // the control of the controller picture this binding belongs to, else its message in words
  const pic = ((window.LP_CTRL || {}).pictures || {})[b.device];
  const c = pic && (pic.controls || []).find(c=>c.kind === p.kind && c.num === p.num && c.ch === p.ch);
  if (c) return {key:"c:" + c.id, name:c.label || c.id, ord:(pic.controls || []).indexOf(c)};
  const w = frMsgWords(Object.assign({}, p, {q:""}));
  return {key:"m:" + w, name:w, ord:99999};
}
function frTgOf(tok){                                                 // what a binding drives: a Color, an instrument or an effect ({k, g, name}), else null
  tok = String(tok == null ? "" : tok).trim(); let m = tok.match(/^Group #(\d+)/);
  if (m) return {k:"c:" + m[1], g:"Colors", name:mxName(m[1])};
  m = tok.match(/^#(\d+)/); if (!m) return null;
  const id = m[1], o = mo(id);
  if (o){
    if (o.t == "Group") return {k:"c:" + id, g:"Colors", name:mxName(id)};
    if (o.t == "Effect") return {k:"x:" + id, g:"Effects", name:fxName(id) + fxLetter(id)};
    if (o.t == "PluginAudioSource") return {k:"i:" + id, g:"Instruments", name:o.name || "?"};
    return null;
  }
  const it = BYID[id]; if (!it) return null;
  const gid = it.kind == "track" ? trackGid(it) : frItemColours(it)[0];
  return gid && MO[gid] ? {k:"c:" + gid, g:"Colors", name:mxName(gid)} : null;
}
function frBndRows(dev, o){                                           // one row per controller binding (dev = one controller, "" = all); o.split = one row per action, o.glob = global profiles too
  const out = [], split = !!(o && o.split);
  const row = (b, p, t, subs, ids, extra)=>{
    const tgs = []; subs.forEach(sj=>sj.split(",").forEach(x=>{ const g = frTgOf(x); if (g && !tgs.some(y=>y.k == g.k)) tgs.push(g); }));
    return Object.assign({hw:true, bnd:true, b:b, prof:b.prof, dev:b.dev, device:b.device, i:b.i, p:p, trig:t, ctl:frCtlOf(b, p), tgs:tgs,
      subj:subs.filter(x=>x).join(", "), subs:subs, act:ids.join(", "), old:"", tok:""}, extra); };
  HW.forEach(b=>{ if (dev && b.device !== dev) return;
    const t = frBndCur(b), p = frTrigParse(t); if (!p) return;
    const subj = a=>String(hwCurSubj(b, a.j) == null ? "" : hwCurSubj(b, a.j));
    const gone = a=>{ const k = hwBaseKey(b) + "\u0000" + a.j, e = (E.hwd || {})[k] || (E.hw || {})[k]; return !!(e && e.del); };
    const acts = (b.acts || []).filter(a=>!gone(a));
    if (split) acts.forEach(a=>out.push(row(b, p, t, [subj(a)], a.id ? [a.id] : [], {key:hwBaseKey(b), j:a.j, params:a.params || {}})));
    else out.push(row(b, p, t, acts.map(subj), [...new Set(acts.map(a=>a.id).filter(Boolean))], {key:hwBaseKey(b)}));
  });
  if (o && o.glob) frGlobals().forEach(g=>{ if (dev && g.device !== dev) return;
    g.trigs().forEach((trig, i)=>{ const p = frTrigParse(trig); if (!p) return;
      const L = frGlobActs(g, trig), b = {prof:g.name + " (global)", dev:"", device:g.device, trig:trig, i:i};
      const mk = (acts, extra)=>row(b, p, trig, acts.map(x=>frGlobSubj(x)), [...new Set(acts.map(x=>x.id))], Object.assign({glob:g.path, key:"g\u0000" + g.path + "\u0000" + trig}, extra));
      if (split) L.forEach((x, n)=>out.push(mk([x], {j:n, gl:x, params:x.wa ? {"Widget Action":x.wa} : {}})));
      else if (L.length) out.push(mk(L, {}));
    });
  });
  return out;
}
function frBndGlob(){ return !!FR && FR.type == "bindings"; }
function frBndDevices(){                                              // the controllers that have bindings in this project (global profiles count for Controller bindings): [[device, name]]
  const seen = [], out = [], add = (device, trig)=>{ if (seen.indexOf(device) < 0 && frTrigParse(trig)){ seen.push(device); out.push([device, frCtlLabel(device)]); } };
  HW.forEach(b=>add(b.device, b.trig));
  if (frBndGlob()) frGlobals().forEach(g=>g.trigs().forEach(t=>add(g.device, t)));
  return out.sort((a, b)=>String(a[1]).toLowerCase() < String(b[1]).toLowerCase() ? -1 : 1);
}
/* global profiles (outside the .lpproj, actions name widgets by position): read like the Controllers page does, pending edits on top */
let FR_GLOB = null;
function frGlobals(){
  if (FR_GLOB) return FR_GLOB;
  const post = (op, body)=>{ try { const x = new XMLHttpRequest(); x.open("POST", "/api/globals/" + op, false); x.setRequestHeader("X-TE", "1"); x.setRequestHeader("Content-Type", "application/json");
    x.send(JSON.stringify(body)); return x.status === 200 ? JSON.parse(x.responseText) : null; } catch (e) { return null; } };
  const get = k=>{ try { return JSON.parse(localStorage.getItem(k) || "[]") || []; } catch (e) { return []; } };
  const all = post("all", {}), items = ((all && all.ok && all.items) || []).filter(g=>g.ok), unl = get("te.globals.unloaded");
  get("te.globals.extra").forEach(path=>{ if (unl.indexOf(path) < 0 && !items.some(g=>g.path === path)){ const g = post("read", {path:path}); if (g && g.ok) items.push(g); } });
  return FR_GLOB = items.filter(g=>unl.indexOf(g.path) < 0).map(frGlobWrap);
}
function frGlobWrap(g){
  const orig = new Map(); (g.rows || []).forEach(r=>{ const L = orig.get(r.trig) || []; orig.set(r.trig, L); r.actions.forEach(a=>L.push(a)); });
  const pend = ()=>(((E.ctrlGlobals || {})[g.path]) || {}).edits || [];
  return {path:g.path, name:g.name, device:g.device, token:g.token, pages:g.pages || [], orig:orig,
    trigs:()=>{ const out = new Set(orig.keys()); pend().forEach(e=>{ if (e.remove) out.delete(e.trig); else out.add(e.trig); }); return [...out]; }};
}
function frGlobActs(g, trig){                                         // the actions of one trigger as they would be saved: [{spec, id, subj, wa, pos, editable}]
  const orig = g.orig.get(trig) || [], e = ((((E.ctrlGlobals || {})[g.path]) || {}).edits || []).find(x=>x.trig === trig);
  const file = (a, spec)=>({spec:spec, id:a.id, subj:a.subj || "", wa:a.wa || "", pos:a.target ? a.target.pos : null, editable:!!a.editable});
  if (!e) return orig.map((a, j)=>file(a, {keep:j}));
  if (e.remove) return [];
  return (e.actions || []).map(s=>{
    if (s.keep != null){ const a = (s.from != null ? g.orig.get(s.from) || [] : orig)[s.keep] || {}, x = file(a, s); if (s.pos) x.pos = s.pos; if (s.wa) x.wa = s.wa; return x; }
    if (s.make == "action") return {spec:s, id:s.id, subj:s.subj || "", wa:"", pos:null, editable:false};
    return {spec:s, id:s.make == "clip" ? "Track Play/Stop" : "Trigger Widget", subj:"", wa:s.wa || "", pos:s.pos, editable:true}; });
}
function frGlobSubj(x){                                               // the target in the project's own words: "#id" of the widget at that position, a Color by name
  if (x.pos){ const pg = frGlobals().map(g=>g.pages).find(p=>p.length) || [], P = pg[x.pos[1]], id = P && P.ids && P.ids[x.pos[0]] && P.ids[x.pos[0]][x.pos[2]];
    return id != null ? "#" + id : "widget that is not there"; }
  const m = String(x.subj).match(/^Group (.+)$/);
  if (m){ const id = mxColours().find(i=>!teNoName(i) && mxName(i) === m[1]); if (id) return "Group #" + id; }
  return String(x.subj || "");
}
function frGlobPos(g, id){                                            // [type, page, n] of a widget / clip of the file, else null
  for (let i = 0; i < g.pages.length; i++){ const ids = g.pages[i].ids || {};
    for (const t in ids){ const n = ids[t].map(String).indexOf(String(id)); if (n >= 0) return [t, i, n]; } }
  return null;
}
function frBndCtls(){                                                 // the controls of the picked controller that have a binding: [{key, name}] in the controller's own order
  const m = {}; frBndScoped(frBndRows(FR.find, {glob:frBndGlob()})).forEach(r=>{ if (!m[r.ctl.key]) m[r.ctl.key] = r.ctl; });
  return Object.keys(m).map(k=>m[k]).sort((a, b)=>a.ord - b.ord || (String(a.name).toLowerCase() < String(b.name).toLowerCase() ? -1 : 1));
}
function frBndTargets(){                                              // [[key, name, group]] of what the picked controller's bindings drive
  const m = {}; frBndScoped(frBndRows(FR.find, {glob:frBndGlob()})).forEach(r=>r.tgs.forEach(t=>{ m[t.k] = t; }));
  const G = ["Colors", "Instruments", "Effects"];
  return Object.keys(m).map(k=>m[k]).sort((a, b)=>G.indexOf(a.g) - G.indexOf(b.g) || (String(a.name).toLowerCase() < String(b.name).toLowerCase() ? -1 : 1)).map(t=>[t.k, t.name, t.g]);
}
function frBndTickCtl(idx, on, shift){                                // tick / untick one control; with Shift the whole range from the last click
  const L = frBndCtls(); if (idx < 0 || idx >= L.length) return;
  const a = shift && FR.blast != null ? Math.min(FR.blast, idx) : idx, b = shift && FR.blast != null ? Math.max(FR.blast, idx) : idx;
  for (let i = a; i <= b; i++){ if (on) FR.bctl.add(L[i].key); else FR.bctl.delete(L[i].key); }
  FR.blast = idx;
  document.querySelectorAll("[data-frc]").forEach(c=>{ const x = L[+c.dataset.frc]; if (x) c.checked = FR.bctl.has(x.key); });
  if (FR.find) frFind();
}
/* MIDI: the send side (Send MIDI actions) and the receive side (controller bindings) */
/* MIDI destinations and sources (TE-115). What a Send MIDI action stores, as Loopy writes it: a port "Endpoint:<id>::<name>", a MIDI Color "Group #<id>",
   an AUv3 (instrument or MIDI plugin) "Plugin:#<audio unit id>,0,0". An input (controller, port without an output in the file, on-screen keyboard) has
   no such value: it is listed for finding and greyed for replacing. */
const FR_MIDGRPS = ["MIDI Colors", "MIDI plugins", "Instruments", "Ports", "Controllers", "Other"];
function frPlugStrip(au){                                             // the strip of an AUv3 by its audio unit id: the instrument first, else the MIDI plugin
  if (!au) return null;
  return frStripIds("PluginAudioSource").concat(frStripIds("PluginMIDISource")).find(i=>mo(i).au === au) || null;
}
function frColName(id){ return String(mxName(id)); }
function frEpName(subj){
  const s = String(subj), g = s.match(/^Group #(\d+)$/), p = s.match(/^Plugin:#([^,]+),0,0$/);
  if (g && mo(g[1])) return frColName(g[1]);
  const id = p ? frPlugStrip(p[1]) : null; if (id) return mxName(id);       // the draft's name, so a swapped plugin shows its new one
  const m = (RT.midiOut || []).find(x=>x.subj == subj); let n = m ? m.name : (ACT.names || {})[subj];
  if (!n){ const e = s.match(/^[A-Za-z]+:[^:]*::(.*)$/); n = e ? e[1] : (g ? "deleted Color" : p ? "plugin not in the project" : s); }
  return String(n).replace(/^MIDI out:\s*/, "");
}
function frMidColours(rows){                                          // the MIDI Colors: a MIDI source or destination, a MIDI clip, a Send MIDI action or a controller profile
  const ids = new Set(), add = i=>{ if (i != null && (mo(String(i)) || {}).t == "Group") ids.add(String(i)); };
  (RT.colors || []).forEach(c=>{ if (c.midi) add(c.id); });
  Object.keys(MO).concat(Object.keys(teMxAdd())).forEach(k=>{ const o = mo(k); if (o && !isDelMx(k) && (o.t == "GroupMIDISource" || o.t == "GroupMIDIDestination")) add(o.group); });
  frAllUids().forEach(u=>{ const it = itemByUid(u); if (it && it.kind == "track" && it.midiclip && !(E.edits[u] && E.edits[u].deleted)) add(trackGid(it)); });
  rows.forEach(r=>{ const m = String(r.dest || "").match(/^Group #(\d+)$/); if (m) add(m[1]); });
  HW.forEach(b=>{ const m = String(b.dev).match(/^Group#(\d+)\./); if (m) add(m[1]); });
  const gone = new Set((E.deletedGroups || []).map(x=>String((x && x.id) || x)));   // also a Color that has no mixer strip
  return [...ids].filter(i=>!gone.has(i) && !isDelMx(i));
}
function frMidList(rows){                                             // [{key, name, grp, subj, devs, why}]: every destination and source of the project; why = not a destination
  const out = [], used = new Set();                                   // used = controller names already in an entry
  const devs = [...new Set(HW.map(b=>b.device))];
  const add = (grp, name, subj, dv, why, id)=>{ const e = {grp:grp, name:name, subj:subj || null, devs:dv || [], why:why || ""};
    e.key = e.subj ? "o:" + e.subj : id ? "n:" + id : "s:" + (e.devs[0] || name); e.devs.forEach(d=>used.add(d)); out.push(e); return e; };
  const bySubj = s=>out.find(e=>e.subj === s);
  frMidColours(rows).forEach(id=>{ const dv = devs.filter(d=>HW.some(b=>b.device === d && String(b.dev).indexOf("Group#" + id + ".") === 0));
    add("MIDI Colors", frColName(id), isNewMx(id) ? null : "Group #" + id, dv, isNewMx(id) ? "new: save first" : "", isNewMx(id) ? id : ""); });
  [["PluginAudioSource", "Instruments"], ["PluginMIDISource", "MIDI plugins"]].forEach(([t, grp])=>{ frStripIds(t).forEach(i=>{ const au = mo(i).au || "";
    if (au && bySubj("Plugin:#" + au + ",0,0")) return;               // an instrument that is also a MIDI plugin is one destination
    const name = mxName(i);
    add(grp, name, au ? "Plugin:#" + au + ",0,0" : null, devs.filter(d=>d === name), au ? "" : "new: save first", au ? "" : i); }); });
  const port = (subj, name)=>{ if (!bySubj(subj)) add(devs.indexOf(name) >= 0 ? "Controllers" : "Ports", name, subj, devs.filter(d=>d === name)); };
  (RT.midiPorts || []).forEach(p=>port(p.subj, p.name));
  (RT.midiOut || []).map(m=>m.subj).concat(rows.filter(r=>r.dir == "send").map(r=>r.dest)).forEach(s=>{ if (/^Endpoint:/.test(s)) port(s, frEpName(s)); });
  frStripIds("CoreMIDISource").forEach(i=>{ const name = mxName(i), e = out.find(x=>(x.grp == "Ports" || x.grp == "Controllers") && x.name === name);
    if (e){ if (e.devs.indexOf(name) < 0) e.devs.push(name); return; }
    add(devs.indexOf(name) >= 0 ? "Controllers" : "Ports", name, null, [name], "input only, no output in this file"); });
  frStripIds("KeyboardMIDISource").forEach(i=>add("Controllers", mxName(i), null, [mxName(i)], "input only"));
  devs.forEach(d=>{ if (!used.has(d)) add("Controllers", frCtlLabel(d), null, [d], "input only, no output in this file"); });
  rows.forEach(r=>{ if (r.dir != "send" || !r.dest || bySubj(r.dest)) return;               // whatever else an action sends to
    const p = String(r.dest).match(/^Plugin:#([^,]+),/), gone = p && Object.keys(MO).some(k=>isDelMx(k) && MO[k].au === p[1]);
    add("Other", frEpName(r.dest), r.dest, [], gone ? "removed" : /^Group #/.test(r.dest) && !/:/.test(r.dest) ? "deleted Color" : ""); });
  return out.sort((a, b)=>FR_MIDGRPS.indexOf(a.grp) - FR_MIDGRPS.indexOf(b.grp) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
}
function frMidHit(r, e){ return r.dir == "send" ? !!e.subj && r.dest === e.subj : e.devs.indexOf(r.device) >= 0; }
function frMidMsg(params){                                            // {kind, ch, num, m} of a Send MIDI message, or null when it is a custom message
  const p = params || {}; if (p["Message Is Custom"] === true || !p.Message) return null;
  const m = midiDecode(String(p.Message));
  return {kind:m.t == 9 || m.t == 8 ? "note" : m.t == 11 ? "cc" : m.t == 12 ? "pc" : "", ch:m.ch, num:m.d1, m:m};
}
function frMidRows(all){                                              // all = the whole project whatever the popup's scope (the lists of destinations)
  const out = [];
  frEach((uid, it, bi, ai, b, a)=>{ if (a.act !== "Send MIDI") return;
    const r = frARow(uid, bi, ai, b, a); r.mid = true; r.dir = "send"; r.dest = r.old; r.msg = frMidMsg(a.p); r.tok = r.old; out.push(r); }, all);
  HW.forEach(b=>(b.acts || []).forEach(a=>{ if (a.id !== "Send MIDI") return;
    const cur = String(hwCurSubj(b, a.j) == null ? "" : hwCurSubj(b, a.j));
    out.push({hw:true, mid:true, dir:"send", fixed:true, key:hwBaseKey(b) + "\u0000" + a.j, prof:b.prof, dev:b.dev, device:b.device, i:b.i, j:a.j, trig:hwTrig(b.trig), act:"Send MIDI",
      old:cur, dest:cur, msg:frMidMsg(a.params), tok:cur, ctl:{name:frCtlLabel(b.device)}}); }));
  frBndRows("").forEach(r=>{ r.mid = true; r.dir = "recv"; out.push(r); });
  return out;
}
function frMidWhat(){                                                 // [[value, name (hits), group]]
  const every = frMidRows(true), rows = frSelOn() ? frMidRows().filter(r=>!r.hw && r.dir == "send") : every;
  return frMidList(every).map(e=>[e.key, e.name + " (" + rows.filter(r=>frMidHit(r, e)).length + ")", e.grp]);
}
function frMidInfo(r){ return r.dir == "recv" ? r.p : r.msg; }        // {kind, ch, num} of a row, or null (a custom message)
function frBndOk(r){                                                  // the filters of the two types
  if (r.mid){
    const ch = FR.mch ? +FR.mch : 0, kind = FR.mkind || "", nm = String(FR.mnum == null ? "" : FR.mnum).trim(), m = frMidInfo(r);
    if (!ch && !kind && nm === "") return true;
    if (!m) return false;
    return (!ch || m.ch === ch) && (!kind || m.kind === kind) && (nm === "" || m.num === parseInt(nm, 10));
  }
  if (FR.bctl && FR.bctl.size && !FR.bctl.has(r.ctl.key)) return false;
  if (FR.btg && !r.tgs.some(t=>t.k === FR.btg)) return false;
  if (FR.type == "bindings" && !frNameOk(r.tgs.map(t=>t.name), "tname")) return false;
  if (FR.bkind && r.p.kind !== FR.bkind) return false;
  if (FR.fst && !frStripOk(r, FR.fst)) return false;
  if (FR.bprof && r.prof !== FR.bprof) return false;
  return true;
}
/* the plan of a Replace: what every ticked row becomes, and whether it may run */
function frBndId(r){ return r.glob ? r.key : hwBaseKey(r.b); }         // one binding (several rows when it has several actions)
function frBndLocked(r){                                              // a binding another staged change already rewrites
  if (r.glob) return "";
  const all = Object.assign({}, E.hw || {}, E.hwd || {}), e = all["prof\u0000" + r.prof];
  if (e && (e.pop == "delete" || e.pop == "rename")) return "profile renamed or deleted: save first";
  return all["set\u0000" + r.prof + "\u0000" + r.dev + "\u0000" + r.b.trig] ? "changed on the Controllers page: save first" : "";
}
const FR_CLIPACTS = ["Track Play/Stop", "Track Record/Stop", "Clear Track", "Track Parameter", "Show Track Editor"];   // controller actions that need a clip
function frWaOk(kind, wa){                                            // does a controller send this widget action to this kind of widget
  if (kind == "button") return ["Press", "Release", "Long Press", "Hold", "Double-Tap", "Toggle"].indexOf(wa) >= 0;
  if (kind == "slider") return wa == "Value";
  if (kind == "xypad") return wa == "Y-Value";
  return (kind == "buttongrid" || kind == "clipslicer") && /^Press#\d+$/.test(wa);
}
const FR_GKINDS = {ButtonWidget:"button", SliderWidget:"slider", XYPadWidget:"xypad", ButtonGridWidget:"buttongrid", ClipSlicerWidget:"clipslicer"};
function frBndNoTarget(r){                                            // why this hit's target cannot change at all
  const l = frBndLocked(r); if (l) return l;
  if (r.glob) return r.gl && r.gl.editable ? "" : "global profile: this target stays";
  return r.subj ? "" : "has no target";
}
function frBndFits(r){                                                // value -> can this hit's action drive it
  if (r.glob){ const g = frGlobals().find(x=>x.path === r.glob);
    return v=>{ const m = String(v).match(/^#(\d+)$/), pos = m && g ? frGlobPos(g, m[1]) : null; if (!pos) return false;
      return r.act == "Track Play/Stop" ? pos[0] == "Track" : pos[0] != "Track" && frWaOk(FR_GKINDS[pos[0]], r.gl.wa); }; }
  const a = {act:r.act, p:r.params || {}, subj:r.subj};
  if (r.act == "Trigger Widget") return v=>{ const m = String(v).match(/^#(\d+)$/), it = m ? BYID[m[1]] : null;
    return !!it && frWaOk(it.kind, String((r.params || {})["Widget Action"] || "")); };
  if (FR_CLIPACTS.indexOf(r.act) >= 0) return v=>/^#\d+$/.test(v) && (RT.clips || []).some(c=>"#" + c.id === v);
  const toks = String(r.subj).split(",").filter(Boolean);
  return fxFitFn([{a:a, total:toks.length, old:fxBase(toks[0])}]);
}
function frBndTgFit(rows){                                            // the picker offers a target when at least one ticked hit can take it
  const fits = rows.map(r=>frBndFits(r));
  return v=>v === "@midi" ? rows.some(r=>r.act == "Send MIDI") : fits.some(f=>f(v));
}
function frBndTickedOpen(){ return frShown().filter(x=>FR.tick.has(x.i) && x.r.bnd && !frBndNoTarget(x.r)).map(x=>x.r); }
function frBndPars(r){                                                // the parameters one hit names: [{tok, name, src}]
  const toks = String(r.subj).split(",").map(x=>x.trim()).filter(Boolean), out = [];
  toks.forEach(t=>{ const m = t.match(/^#\d+:(.+)$/); if (m && m[1] !== "AUDIO") out.push({tok:t, name:m[1], src:"subj"}); });
  const p = (r.params || {}).Parameter;
  if (!out.length && toks.length == 1 && p !== undefined && p !== null && p !== "") out.push({tok:toks[0], name:String(p), src:"p"});
  return out;
}
function frBndLines(){                                                // the parameter table: one line per old parameter of the hits that can take the new target
  if (!FR.rtg) return [];
  const rows = [];
  frBndTickedOpen().filter(r=>frBndFits(r)(FR.rtg) && r.subj !== FR.rtg).forEach(r=>frBndPars(r).forEach(x=>rows.push({par:{name:x.name, src:x.src}, old:fxBase(x.tok)})));
  return fxLines(rows);
}
const frBndParVal = L=>frMatchParam(L.name, fxKnownParams(FR.rtg, L.src, L), (FR.pmap || {})[L.k], L.olds, FR.rtg);
function frBndNewTarget(r, lines){                                    // what New target does to one hit: {subj} / {del} / {skip: why} / {block: why}
  const v = FR.rtg, no = frBndNoTarget(r); if (no) return {skip:no};
  if (!frBndFits(r)(v)){ const T = fxTarget(v); return {skip:"can't point at " + (T ? T.label.replace(/^Colou?r /, "Color ") : "this target")}; }
  if (r.glob){ const g = frGlobals().find(x=>x.path === r.glob), pos = frGlobPos(g, v.slice(1)); return "#" + v.slice(1) === r.subj ? {skip:"stays as it is"} : {subj:v, pos:pos}; }
  const toks = String(r.subj).split(",").map(x=>x.trim()).filter(Boolean), pars = frBndPars(r), out = [];
  if (toks.length == 1 && fxBase(toks[0]) === v) return {skip:"stays as it is"};
  for (const t of toks){
    const x = pars.find(y=>y.tok === t);
    let n = v + (!x && /:AUDIO$/.test(t) && /^Group #/.test(v) ? ":AUDIO" : "");
    if (x){ const L = lines.find(l=>l.k === x.src + "|" + x.name.toLowerCase()), p = L ? frBndParVal(L) : "";
      if (!p) return {block:"pick a parameter"};
      if (p === FR_DEL){ if (toks.length == 1) return {del:true}; continue; }
      if (x.src == "subj") n = v + ":" + p;
      else if (p.toLowerCase() != x.name.toLowerCase()) return {skip:"its parameter can't change in a mapping"}; }
    if (out.indexOf(n) < 0) out.push(n);
  }
  if (!out.length) return {del:true};
  return out.join(",") === toks.join(",") ? {skip:"stays as it is"} : {subj:out.join(",")};
}
function frBndPlan(){
  const out = {by:{}, n:0, bad:0, clash:"", why:"", skipped:0, ok:false};
  if (!frIsBnd() || !FR.rows.length) return out;
  const isB = FR.type == "bindings", ch = FR.rch ? +FR.rch : 0, kind = isB ? (FR.rkind || "") : "", dest = !isB ? (FR.rdest || "") : "", tg = isB ? (FR.rtg || "") : "";
  const raw = String(FR.rnum == null ? "" : FR.rnum).trim(), nv = raw === "" || isNaN(parseInt(raw, 10)) ? null : parseInt(raw, 10), add = FR.rmode == "add";
  const msgAsked = !!(ch || kind || nv !== null), anyField = !!(msgAsked || dest || tg);
  const final = {};                                                   // file -> [trigger of every binding after the replace]
  const recv = [], seen = new Set(), shown = new Set(frShown().map(x=>x.i));   // only rows the filters let through are replaced
  const lines = tg ? frBndLines() : [];
  FR.rows.forEach((r, i)=>{ if (!FR.tick.has(i) || !shown.has(i)) return;
    if (r.bnd){                                                       // a controller binding (Controller bindings type, or the receive side of MIDI)
      const o = {kind:"bnd"};
      if (msgAsked){
        const np = Object.assign({}, r.p); let touched = false;
        if (ch && ch !== np.ch){ np.ch = ch; touched = true; }
        if (nv !== null){ const n = add ? np.num + nv : nv; if (n !== np.num){ np.num = n; touched = true; } }
        if (kind && kind !== np.kind){ np.kind = kind; np.off = false; touched = true; }
        const no = !touched ? "" : r.glob ? "global profile: its message stays" : frBndLocked(r)
          || (FR.rows.some((x, j)=>x.bnd && !(FR.tick.has(j) && shown.has(j)) && frBndId(x) === frBndId(r)) ? "tick all its actions to change the message" : "");
        if (no) o.msgWhy = no;
        else if (touched){
          if (np.num < 0 || np.num > 127){ out.bad++; out.by[i] = {bad:"out of range", msg:frMsgWords(r.p)}; return; }
          const nt = frTrigBuild(np);
          if (nt !== r.trig){ o.trig = nt; o.msg = frMsgWords(np); if (!seen.has(frBndId(r))){ seen.add(frBndId(r)); recv.push(r); } } }
      }
      if (tg){ const t = frBndNewTarget(r, lines);
        if (t.block) out.why = 'No parameter of the new target matches: pick one in the table.';
        if (t.skip || t.block) o.tgWhy = t.skip || t.block; else o.tg = t; }
      if (o.trig || o.tg){ out.by[i] = o; out.n++; } else if (o.msgWhy || o.tgWhy) out.by[i] = o;
    } else {                                                          // a Send MIDI action
      const e = {}; let touched = false;
      if (dest && dest !== r.dest){ e.dest = dest; touched = true; }
      if ((ch || nv !== null) && !r.fixed){
        if (!r.msg || !r.msg.kind){ out.skipped++; }
        else { const m = Object.assign({}, r.msg.m); let c2 = false;
          if (ch && ch !== m.ch){ m.ch = ch; c2 = true; }
          if (nv !== null){ const n = add ? m.d1 + nv : nv; if (n !== m.d1){ m.d1 = n; c2 = true; } }
          if (c2){ if (m.d1 < 0 || m.d1 > 127){ out.bad++; out.by[i] = {bad:"out of range", msg:""}; return; }
            e.m = m; e.msg = frMsgWords({kind:r.msg.kind, ch:m.ch, num:m.d1, q:"", off:m.t == 8}); touched = true; } }
      } else if ((ch || nv !== null) && r.fixed) out.skipped++;
      if (!touched) return;
      out.by[i] = Object.assign(e, {kind:"send"}); out.n++;
    }
  });
  if (recv.length){                                                   // two bindings of one controller file must not end up on the same message
    const files = {}; recv.forEach(r=>{ files[frBndFileKey(r)] = 1; });
    HW.forEach(b=>{ const f = b.prof + "\u0000" + b.dev; if (!files[f]) return;
      const t = frBndCur(b); (final[f] = final[f] || []).push(t); });
    recv.forEach(r=>{ const o = out.by[FR.rows.indexOf(r)], L = final[frBndFileKey(r)];
      L.splice(L.indexOf(r.trig), 1, o.trig); });                     // the binding's trigger now reads as its new one
    recv.forEach(r=>{ if (out.clash) return; const f = frBndFileKey(r), o = out.by[FR.rows.indexOf(r)];
      if (final[f].filter(t=>t === o.trig).length > 1) out.clash = frCtlLabel(r.device) + " · " + r.prof + ": " + o.msg; });
  }
  out.ok = anyField && out.n > 0 && !out.bad && !out.clash && !out.why;
  return out;
}
function frBndFileKey(r){ return r.prof + "\u0000" + r.dev; }
function frBndTgHTML(){                                               // New target + the parameter table
  const rows = frBndTickedOpen(), fit = frBndTgFit(rows);
  let h = '<div class="k">New target</div>' + frPickerHTML("frrtg", "targets", {any:false, extra:fxExtraTargets(), fit:v=>v === "@midi" ? fit(v) : v === FR.rtg || fit(v)})
    .replace("- pick one from this project -", "- unchanged -");
  const lines = frBndLines();
  if (lines.length) h += frParamTableHTML(lines, {known:L=>fxKnownParams(FR.rtg, L.src, L), val:frBndParVal, label:(n, L, isNew)=>fxParamWord(n, isNew ? [FR.rtg] : L.olds), skip:false});
  return h;
}
function frBndTgFill(){
  const box = document.getElementById("frrtgbox"); if (!box) return;
  box.innerHTML = frBndTgHTML();
  const e = document.getElementById("frrtg");
  if (e){ e.value = FR.rtg || ""; e.onchange = ()=>{ FR.rtg = e.value; FR.pmap = {}; frDraw(); }; }
  box.querySelectorAll("[data-frl]").forEach(c=>c.onchange = ()=>{ FR.pmap = FR.pmap || {}; FR.pmap[c.dataset.frl] = c.value; frDraw(); });
}
function frBndRepHTML(go){                                            // the Replace panel of the two types
  const sel = (id, opts, cur)=>'<select id="'+id+'" style="'+FR_SELCSS+'">'+opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur) == String(o[0]) ? " selected" : "")+'>'+esc(o[1])+'</option>').join("")+'</select>';
  const chs = [["", "- unchanged -"]].concat(Array.from({length:16}, (_, j)=>[String(j + 1), String(j + 1)]));
  let h = '<div class="k">MIDI channel</div>' + sel("frrch", chs, FR.rch)
    + '<div class="k">Number</div><div style="display:flex;gap:4px">' + sel("frrmode", [["set", "set to"], ["add", "move by"]], FR.rmode)
    + '<input type="number" id="frrnum" value="'+esc(FR.rnum || "")+'" style="'+FR_SELCSS+'"></div>';
  if (FR.type == "bindings") h += '<div class="k">Message kind</div>' + sel("frrkind", [["", "- unchanged -"]].concat(FR_BKINDS), FR.rkind) + '<div id="frrtgbox"></div>';
  else h += '<div class="k">Destination</div>' + frMidDestHTML();
  return h + go;
}
function frMidDests(){ return frMidList(frMidRows(true)); }               // every MIDI destination of the project: type MIDI, the Actions tab and the target pickers
function frMidOptionsHTML(L, cur){                                    // the grouped entries; one that cannot be sent to is greyed with the reason
  return FR_MIDGRPS.filter(g=>L.some(e=>e.grp == g)).map(g=>'<optgroup label="'+esc(g)+'">' + L.filter(e=>e.grp == g).map(e=>{
    const off = e.why || !e.subj, v = e.subj || e.key, on = e.subj && cur === e.subj ? " selected" : "";
    return '<option value="'+esc(v)+'"'+(off ? " disabled" : "")+on+'>'+esc(off ? e.name + " (" + (e.why || "no output") + ")" : e.name)+'</option>'; }).join("") + '</optgroup>').join("");
}
function frMidSelectHTML(cur){                                        // the Actions tab: a stored target that is not in the list stays visible, and selected
  const L = frMidDests(), s = String(cur == null ? "" : cur);
  return (L.some(e=>e.subj === s) ? "" : '<option value="'+esc(s)+'" selected>'+esc(s ? frEpName(s) : "- pick one -")+'</option>') + frMidOptionsHTML(L, s);
}
function frMidDestHTML(){                                            // type MIDI: the new destination
  return '<select data-tl="tg" id="frrdest" style="'+FR_SELCSS+'"><option value="">- unchanged -</option>' + frMidOptionsHTML(frMidDests(), FR.rdest) + '</select>';
}
function frBndRepWire(){
  if (!frIsBnd()) return;
  const $ = id=>document.getElementById(id);
  [["frrch", "rch"], ["frrmode", "rmode"], ["frrnum", "rnum"], ["frrkind", "rkind"], ["frrdest", "rdest"]].forEach(x=>{ const e = $(x[0]); if (e) e.onchange = e.oninput = ()=>{ FR[x[1]] = e.value; frDraw(); }; });
}
function frBndFilters(fsel){                                          // the filter block of the two types
  const lab = (t, inner)=>'<div style="display:flex;flex-direction:column;min-width:0"><span class="k" style="margin:0;font-size:11px;color:var(--dim)">'+t+'</span>'+inner+'</div>';
  const kinds = [["", "any"]].concat(FR_BKINDS);
  if (FR.type == "midi"){
    return '<div id="frfilters" style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;align-items:start">'
      + lab("Channel", fsel("frfmc", [["", "any"]].concat(Array.from({length:16}, (_, j)=>[String(j + 1), String(j + 1)])), FR.mch))
      + lab("Message kind", fsel("frfmk", kinds, FR.mkind))
      + lab("Number", '<input type="number" id="frfmn" value="'+esc(FR.mnum || "")+'" style="'+FR_INCSS+'">')
      + '<div style="opacity:.4">' + lab("Target strip", fsel("frfst", [["", "Any"]], "", true)) + '</div></div>';
  }
  const tg = frBndTargets(), grps = []; tg.forEach(t=>{ if (grps.indexOf(t[2]) < 0) grps.push(t[2]); });
  const tsel = '<select data-tl="tg" id="frfbt" style="'+FR_INCSS+';max-width:100%"><option value="">any</option>'
    + grps.map(g=>'<optgroup label="'+esc(g)+'">'+tg.filter(t=>t[2] == g).map(t=>'<option value="'+esc(t[0])+'"'+(FR.btg == t[0] ? " selected" : "")+'>'+esc(t[1])+'</option>').join("")+'</optgroup>').join("") + '</select>';
  const L = FR.find ? frBndCtls() : [];
  const profs = [...new Set((FR.find ? frBndScoped(frBndRows(FR.find, {glob:true})) : []).map(r=>r.prof))];
  return '<div id="frfilters" style="display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr 1.6fr;gap:8px;align-items:start">'
    + lab("Target (Color, instrument, effect)", tsel) + lab("Message kind", fsel("frfbk", kinds, FR.bkind))
    + lab("Target strip", fsel("frfst", [["", "Any"]].concat(frStripList()), FR.fst)) + lab("Profile", fsel("frfpr", [["", "Any"]].concat(profs.map(p=>[p, p])), FR.bprof)) + lab("Target name", frNameBox("tname", [...new Set(frBndTargets().map(t=>t[1]))])) + '</div>'
    + '<div class="row" style="justify-content:flex-start;gap:6px;margin-top:6px"><span class="k" style="margin:0;font-size:11px;color:var(--dim)">Controls</span>'
    + '<button type="button" class="tb tbs" id="frcall">Select all</button><button type="button" class="tb tbs" id="frcnone">Select none</button></div>'
    + '<div id="frbctl" style="max-height:110px;overflow:auto;border:1px solid #2a2a33;border-radius:6px;padding:3px;columns:2">'
    + L.map((c, i)=>'<label style="display:block;break-inside:avoid"><input type="checkbox" data-frc="'+i+'"'+(FR.bctl.has(c.key) ? " checked" : "")+'> '+esc(c.name)+'</label>').join("") + '</div>';
}
function frBndWire(){
  if (!frIsBnd()) return;
  const $ = id=>document.getElementById(id);
  [["frfbt", "btg"], ["frfst", "fst"], ["frfpr", "bprof"], ["frfbk", "bkind"], ["frfmc", "mch"], ["frfmk", "mkind"], ["frfmn", "mnum"]].forEach(x=>{ const e = $(x[0]); if (e) e.onchange = e.oninput = ()=>{ FR[x[1]] = e.value; if (FR.find) frFind(); }; });
  document.getElementById("mbox").querySelectorAll("[data-frc]").forEach(c=>{ c.onclick = ev=>frBndTickCtl(+c.dataset.frc, c.checked, !!(ev && ev.shiftKey)); });
  const all = $("frcall"), none = $("frcnone");
  if (all) all.onclick = ()=>{ frBndCtls().forEach(c=>FR.bctl.add(c.key)); frRender(); if (FR.find) frFind(); };
  if (none) none.onclick = ()=>{ FR.bctl = new Set(); FR.blast = null; frRender(); if (FR.find) frFind(); };
}
function frBndSay(plan){                                              // the second sentence: what becomes what, for how many ticked rows
  if (!FR.repOpen || !plan.n) return "";
  const isB = FR.type == "bindings", out = [];
  if (FR.rch) out.push("MIDI channel becomes " + FR.rch);
  if (String(FR.rnum || "").trim() !== "") out.push(FR.rmode == "add" ? "Number moves by " + FR.rnum : "Number becomes " + FR.rnum);
  if (isB && FR.rkind) out.push("Message kind becomes " + frBkW(FR.rkind));
  if (isB && FR.rtg){ const T = fxTarget(FR.rtg); out.push("Target becomes " + (T ? T.label : frEpName(FR.rtg))); }
  if (!isB && FR.rdest) out.push("Destination becomes " + frEpName(FR.rdest));
  return out.length ? out.join(", ") + ", on " + plan.n + (plan.n == 1 ? " row" : " rows") : "";
}
function frBndDraw(pl){                                               // the hit list of the two types, in the look of the other types
  const box = document.getElementById("frprev"), SH = frShown(), plan = frBndPlan(), isM = FR.type == "midi";
  const old = document.getElementById("frlist"), top = old && old.scrollTop || 0;
  const aB = FR.rows.filter(r=>r.bnd).length, sB = SH.filter(x=>x.r.bnd).length, nS = SH.length - sB;
  const uB = new Set(FR.rows.filter(r=>r.bnd).map(frBndId)).size, vB = new Set(SH.filter(x=>x.r.bnd).map(x=>frBndId(x.r))).size;
  const count = (n, all, w)=>frOf(n, all) + " " + w + (all == 1 ? "" : "s");
  const sent = isM ? count(nS, FR.rows.length - aB, "action") + " that " + (nS == 1 ? "sends" : "send") + " MIDI and " + count(vB, uB, "mapping") + " that " + (vB == 1 ? "receives" : "receive") + " it"
    : count(vB, uB, "controller mapping") + (aB > uB ? " with " + count(sB, aB, "action") : "");
  const say = frBndSay(plan);
  let h = pl + '<div id="frsent" style="font-size:13px;font-weight:600">' + esc(sent) + '</div>' + (say ? '<div id="frsent2" style="font-size:13px;color:#9cf">' + esc(say) + '</div>' : "")
    + '<div class="row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:4px 0"><button type="button" class="tb tbs" id="frsa">Select all shown</button><button type="button" class="tb tbs" id="frsn">Select none shown</button>'
    + '<span id="frnt" style="color:var(--dim)"></span></div>';
  if (!SH.length) h += '<div class="warn">The filters hide all '+FR.rows.length+' hit(s). <button type="button" class="tb tbs" id="frclr">Clear filters</button></div>';
  if (plan.clash) h += '<div class="warn">Two mappings would end up on the same message: ' + esc(plan.clash) + '</div>';
  else if (plan.why) h += '<div class="warn">' + esc(plan.why) + '</div>';
  else if (plan.bad) h += '<div class="warn">' + plan.bad + ' ticked row(s) would get a number outside 0 to 127</div>';
  h += '<div id="frlist" style="max-height:' + (FR.repOpen ? "22vh" : "36vh") + ';overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  const td = (x, st)=>'<td style="padding:3px'+(st || "")+'">'+x+'</td>';
  h += frHeadHTML(["", "Found", "Where", "Now"].concat(FR.repOpen ? ["New"] : []));
  const tgHTML = subj=>frNames(subj).replace(/colou?r (?="|&quot;)/g, "Color ");
  const row = ({r, i})=>{ const o = plan.by[i];
    let found, where, now, neu = [], red = false;
    if (r.bnd){ const msg = frMsgWords(r.p), tgt = tgHTML(r.subj) + (r.act ? ' <span style="color:var(--dim)">· ' + esc(r.act) + '</span>' : "");
      found = isM ? msg : r.ctl.name; where = isM ? frCtlLabel(r.device) + " · " + r.ctl.name + " · " + r.prof : r.prof;
      now = isM ? tgt : esc(msg) + " · " + tgt;
      if (o){ if (o.bad){ neu.push(esc(o.bad)); red = true; }
        if (o.msg) neu.push(esc(o.msg)); else if (o.msgWhy) neu.push(esc(o.msgWhy));
        if (o.tg) neu.push(o.tg.del ? "action removed" : tgHTML(o.tg.subj)); else if (o.tgWhy) neu.push(esc(o.tgWhy)); } }
    else { const it = r.hw ? null : itemByUid(r.uid), msg = r.msg && r.msg.kind ? frMsgWords({kind:r.msg.kind, ch:r.msg.ch, num:r.msg.num, q:"", off:false}) : "custom message";
      found = msg; where = r.hw ? frCtlLabel(r.device) + " · " + r.prof + " · mapping" : frWName(r, it) + (it ? " · " + pageName(it.page) : "");
      now = esc("to " + frEpName(r.dest)) + ' <span style="color:var(--dim)">· ' + esc(r.act) + '</span>';
      if (o){ if (o.bad){ neu.push(esc(o.bad)); red = true; } else neu.push(esc((o.msg || msg) + (o.dest ? " · to " + frEpName(o.dest) : ""))); } }
    const grey = FR.repOpen && o && !o.bad && !o.trig && !o.tg && (o.msgWhy || o.tgWhy);
    return '<tr' + (grey ? ' data-frno style="border-bottom:1px solid #1c1c22;opacity:.45"' : ' style="border-bottom:1px solid #1c1c22"') + '><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i) ? "checked" : "")+'></td>'
      + td('<b>' + esc(found) + '</b>') + td(esc(where)) + td(now)
      + (FR.repOpen ? '<td data-frnew style="padding:3px;color:' + (red ? "#f88" : "#9cf") + '">' + (FR.tick.has(i) ? neu.join(" · ") : "") + '</td>' : "") + '</tr>'; };
  frList(box, h, SH, row, top);
  const fc = document.getElementById("frclr");
  if (fc) fc.onclick = ()=>{ frBndReset(false); frRender(); frFind(); };
  const sa = document.getElementById("frsa"), sn = document.getElementById("frsn");
  if (sa) sa.onclick = ()=>{ frShown().forEach(x=>FR.tick.add(x.i)); frDraw(); };
  if (sn) sn.onclick = ()=>{ frShown().forEach(x=>FR.tick.delete(x.i)); frDraw(); };
  if (!isM) frBndTgFill();
  frCount();
}
function frBndStage(r, nt){                                           // stage (or take back) one binding's new trigger; the caller is inside commit()
  const b = r.b, k = frBndKey(b); E.hwd = E.hwd || {}; E.hw = E.hw || {};
  if (nt === b.trig){ delete E.hwd[k]; delete E.hw[k]; return; }
  const op = frTrigParse(b.trig), np = frTrigParse(nt), name = frCtlLabel(b.device) + " · " + r.prof + " · " + r.ctl.name;
  E.hwd[k] = {retrig:true, key:k, prof:b.prof, dev:b.dev, i:b.i, ntrig:nt, otrig:b.trig, dname:frCtlLabel(b.device), label:name + ": " + frMsgWords(op) + " → " + frMsgWords(np)};
}
function frGlobStage(rows){                                           // global profiles: the new positions go into the pending global edits (inside commit)
  const by = {}; rows.forEach(([r, o])=>{ const k = r.glob + "\u0000" + r.trig; (by[k] = by[k] || []).push([r, o]); });
  Object.keys(by).forEach(k=>{
    const path = by[k][0][0].glob, trig = by[k][0][0].trig, g = frGlobals().find(x=>x.path === path), orig = g.orig.get(trig) || [];
    const specs = frGlobActs(g, trig).map(x=>clone(x.spec));
    by[k].forEach(([r, o])=>{ const s = specs[r.j]; s.pos = o.tg.pos;
      if (s.keep != null && s.from == null && orig[s.keep] && orig[s.keep].target && JSON.stringify(orig[s.keep].target.pos) === JSON.stringify(o.tg.pos)) delete s.pos; });
    const cur = (E.ctrlGlobals || {})[path] || {}, edits = (cur.edits || []).filter(e=>e.trig !== trig);
    if (!(specs.length == orig.length && specs.every((s, n)=>s.keep === n && s.pos == null && s.wa == null && s.from == null))) edits.push({trig:trig, actions:specs});
    E.ctrlGlobals = E.ctrlGlobals || {};
    if (!edits.length) delete E.ctrlGlobals[path];
    else E.ctrlGlobals[path] = Object.assign({}, cur, {token:cur.token || g.token, edits:edits, label:g.name, sum:edits.length + " mapping change(s) in " + g.name});
    if (!Object.keys(E.ctrlGlobals).length) delete E.ctrlGlobals;
  });
}
function frBndTgStage(r, t){                                          // the new target of one binding action: a Subject edit (the writer changes nothing else)
  const k = r.key + "\u0000" + r.j, a = (r.b.acts || []).find(x=>x.j === r.j) || {};
  E.hwd = E.hwd || {}; E.hw = E.hw || {};
  if (!t.del && t.subj === String(a.subj)){ delete E.hwd[k]; delete E.hw[k]; return; }
  E.hwd[k] = {key:r.key, prof:r.prof, dev:r.dev, i:r.i, j:r.j, subj:t.del ? r.subj : t.subj, trig:hwTrig(r.b.trig), device:r.device, act:r.act, old:String(a.subj)};
  if (t.del) E.hwd[k].del = true;
}
function frBndApply(){
  const plan = frBndPlan(); if (!plan.ok) return;
  const rows = FR.rows.map((r, i)=>[r, i]).filter(x=>plan.by[x[1]] && !plan.by[x[1]].bad);
  const per = {}, msgs = new Set(), tgs = new Set(), glob = []; let nS = 0, nT = 0;
  commit(()=>{ E.drafts = E.drafts || {}; E.hwd = E.hwd || {};
    rows.forEach(([r, i])=>{ const o = plan.by[i];
      if (o.kind == "bnd"){
        if (o.tg){ nT++; tgs.add(frBndId(r)); if (r.glob) glob.push([r, o]); else frBndTgStage(r, o.tg); }
        if (o.trig && !msgs.has(frBndId(r))){ msgs.add(frBndId(r)); frBndStage(r, o.trig); }
        return; }
      nS++;
      if (r.hw){ if (o.dest){ const k = r.key; E.hwd[k] = {key:k, prof:r.prof, dev:r.dev, i:r.i, j:r.j, subj:o.dest, trig:r.trig, device:r.device, act:r.act, old:r.old}; } return; }
      (per[r.uid] = per[r.uid] || []).push([r, o]); });
    if (glob.length) frGlobStage(glob);
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(([r, o])=>{ const B = L[r.bi], a = B && B.a && B.a[r.ai]; if (!a) return;
        if (o.dest) a.subj = o.dest;
        if (o.m){ a.p = Object.assign({}, a.p || {}); a.p.Message = midiEncode(o.m); a.p["Message Is Custom"] = false;
          a.midi = [MIDI_T[o.m.t] || "?", String(o.m.ch), String(o.m.d1), o.m.d2 === null || o.m.t == 12 ? "" : String(o.m.d2)]; } });
      E.drafts[uid] = L; }); });
  if (window.teSyncCtrl && glob.length) window.teSyncCtrl();
  const parts = [], nB = new Set([...msgs, ...tgs]).size; if (nB) parts.push(nB + " controller mapping(s)"); if (nS) parts.push(nS + " Send MIDI action(s)");
  toast("Replaced " + parts.join(" and "), (msgs.size ? "Mappings on a new message keep their actions. " : "") + (nT ? "New target on " + nT + " action(s). " : "")
    + (plan.skipped ? plan.skipped + " custom message(s) kept their channel and number. " : "")
    + (glob.length ? "Global profile changes are in the Changes list; they are written when you save. " : "")
    + (nS || msgs.size || nT > glob.length ? "Saved as drafts. Use Apply to draft (top row), then save. " : "") + "Ctrl+Z = undo");
  closeModal();
}

/* ---- type Action: the filters "Option" and "Value", and a new value for the chosen option ----
   An option is one field of the action card (teOptFields, the same controls), a box of "Raw values in the file", a box of a Send MIDI message, the
   timing, the "Switch off" list of a profile switch, or the parameter of a plugin-parameter target. Values are compared by the words shown; each row
   writes its own stored form, so one choice serves several kinds of action. */
/* ---- type Action, Replace "the action": another action of the catalog that takes the same kind of target. Target and timing stay, so do the settings
   both actions have (same field of the action card; a direction by its place: toggle / first / second / on-off with the button). ---- */
const FR_NEW_P = {"Group Mixer Solo":{"All Channels":false}};          // what Loopy stores for an action that no field of the card shows
function frTokKind(a, r, tok){                                        // the catalog's target kind of one target
  const k = kindOf({act:a.act, rname:a.rname, p:a.p, subj:tok}, r), m = String(tok).match(/^#(\w+)(?::(.*))?$/);
  if (!m || (r && r.target_kinds.join() == "midi_send_target") || k == "midi_destination") return k;
  const o = mo(m[1]), own = m[2] !== undefined && m[2] !== "AUDIO" && !teSendOf(m[2]);   // "#id:name" = a parameter of the plugin
  if (o) return o.t == "Group" ? "color_specific" : o.t == "AudioBus" || o.t == "MasterOutputChannel" ? "bus" : o.t == "HardwareAudioSource" ? "audio_source"
    : o.t == "PluginAudioSource" ? (own ? "audio_source_parameter" : "audio_source") : o.t == "Effect" ? (own ? "effect_parameter" : "effect")
    : o.t == "KeyboardMIDISource" ? "midi_keyboard" : "midi_source";
  const it = itemByUid(m[1]) || BYID[m[1]];
  return it ? (it.kind == "track" ? "clip_specific" : "widget") : k;
}
function frRowKinds(a){
  const r = resolveR(a), s = String(a.subj == null ? "" : a.subj).trim();
  const toks = /^(Endpoint|Plugin):/.test(s) ? [s] : s.split(",").map(x=>x.trim()).filter(Boolean);
  return toks.length ? [...new Set(toks.map(t=>frTokKind(a, r, t)))] : [kindOf(a, r)];
}
function frFitsKinds(a){ const k = frRowKinds(a); return r2=>k.every(x=>r2.target_kinds.indexOf(x) >= 0); }
function frActAlts(rows){                                             // the actions at least one row can take, in the catalog's order; a row that can't says so in New
  const L = rows.map(frAct).filter(Boolean); if (!L.length) return [];
  const fits = L.map(frFitsKinds), names = new Set(L.map(aName));
  return RA.filter(r2=>fits.some(f=>f(r2)) && !(names.size == 1 && names.has(r2.name)));
}
function frNewFields(a, r2, g){ const out = {}; teOptFields(a, r2, g).specs.forEach(s=>{ out[s.label] = frSpecField(a, s); }); return out; }
function frNewAction(a, r2, g){                                       // {na, lost: [fields of the old action that the new one can't hold]}
  const r1 = resolveR(a), id = fileId(r2), lost = [];
  const na = Object.assign(clone(a), {rname:r2.name});
  if (r1 && fileId(r1) == id) return {na:na, lost:lost};
  const p1 = a.p || {}, p = {}, d1 = r1 ? teDirOf(a, r1) : null, d2 = teDirOf({act:id, p:{}}, r2), used = new Set(["Message Is Custom"]);
  const old = r1 ? teOptFields(a, r1, g).specs : [];
  const next = teOptFields({act:id, rname:r2.name, subj:a.subj, t:a.t, p:clone(p1), x:clone(a.x || {}), o:{}}, r2, g).specs;
  const keepX = new Set();                                            // which ranges of the old action the new one has
  if (d1 && d1.key){                                                  // the direction
    used.add(d1.key);
    const code = d1.code == null ? 0 : d1.code, key = d2 && (d2.key || "Type");
    const swap = d2 && d1.d && d2.d && [TE_DIR.mute, TE_DIR.unmute].indexOf(d1.d) >= 0 && [TE_DIR.mute, TE_DIR.unmute].indexOf(d2.d) >= 0 && d1.d !== d2.d;   // mute stays mute
    if (d2 && (code !== 3 || teFollows(g))){ if (d1.code != null) p[key] = swap ? ({1: 2, 2: 1})[d1.code] || d1.code : d1.code; }
    else if (code) lost.push(teTypeWords(d1)[code] || "Action");
  }
  if (teSIsAdjust(r1) && p1.Action !== undefined){ used.add("Action"); if (teSIsAdjust(r2)) p.Action = p1.Action; else if (p1.Action) lost.push("Action"); }
  old.forEach(s=>{
    const inX = k=>k == "Value Range" || k == "Range";   // c.raw: the stored key(s) behind a control with a way of writing of its own
    const keys = [].concat(...s.ctl.map(c=>c.k == "vr" ? "Value Range" : c.raw || c.key)).filter((k, i, l)=>l.indexOf(k) == i && !used.has(k) && (inX(k) ? !!(a.x && a.x[k]) : p1[k] !== undefined));
    if (!keys.length) return;
    const t = next.find(y=>y.label === s.label);
    keys.forEach(k=>{
      used.add(k);
      if (inX(k)){ if (t) keepX.add(k); else lost.push(s.label); return; }
      let ok = !!t && t.ctl.some(c=>[].concat(c.raw || c.key).indexOf(k) >= 0);
      if (ok && k == "Parameter"){ const q = teOptPs(r2).find(x=>/^Parameter/.test(x.file_key || "")), v = q && q.values || []; ok = v.indexOf(p1[k]) >= 0 || (v.indexOf("Send N") >= 0 && !!teSendOf(p1[k])); }
      if (ok) p[k] = clone(p1[k]); else if (p1[k] !== false) lost.push(s.label);
    });
  });
  const hidden = (r1 && FR_NEW_P[fileId(r1)]) || {};
  Object.keys(p1).forEach(k=>{ if (!used.has(k) && !(k in hidden) && p1[k] !== false) lost.push(k); });
  Object.assign(p, Object.assign({}, FR_NEW_P[id] || {}, p));
  (r2.parameters || []).forEach(q=>{ if (q.file_key == "Parameter" && q.values && q.values.length && !p.Parameter && q.values[0] != "Send N") p.Parameter = q.values[0]; });
  na.act = id; na.p = p;
  if (na.x){ ["Value Range", "Range"].forEach(k=>{ if (!keepX.has(k)) delete na.x[k]; }); if (!Object.keys(na.x).length) delete na.x; }   // delay and quantization belong to every action
  delete na.midi;
  if (na.o){ const names = new Set((r2.parameters || []).map(q=>q.name)); Object.keys(na.o).forEach(k=>{ if (!names.has(k)) delete na.o[k]; }); }
  teProfCtx(na);
  return {na:na, lost:[...new Set(lost)]};
}
const frActSame = (a, b)=>JSON.stringify([a.act, a.p || {}, a.x || null, a.o || {}]) === JSON.stringify([b.act, b.p || {}, b.x || null, b.o || {}]);
function frActPlan(){                                                 // {by: {row: {neu, why, a}}, n: ticked rows that change, name, olds}
  const L = frTicked(), alts = frActAlts(L.map(x=>x.r)), r2 = alts.find(x=>x.name === FR.repl) || null;
  const out = {by:{}, n:0, name:r2 ? frColorWord(r2.name) : "", olds:new Set()}, set = FR.nset || {};
  L.forEach(({r, i})=>{
    const a = frAct(r); if (!a) return;
    if (!r2){ const f = frFitsKinds(a); if (!RA.some(x=>x.name !== aName(a) && f(x))) out.by[i] = {why:"no other action"}; return; }
    if (!frFitsKinds(a)(r2)){ out.by[i] = {why:"wrong target"}; return; }
    const s = frNewAction(a, r2, r.g), na = s.na, extra = [];
    let why = "";
    Object.keys(frNewFields(na, r2, r.g)).concat(Object.keys(set)).filter((l, n, all)=>all.indexOf(l) == n && set[l] !== undefined).forEach(l=>{
      if (why) return;
      const f = frNewFields(na, r2, r.g)[l]; if (!f){ why = "no such option"; return; }
      why = f.why ? f.why(set[l]) : "";
      if (why || f.same(set[l])) return;
      f.apply(na, set[l]);
      const g = frNewFields(na, r2, r.g)[l];
      if (g && !(l == "Action" && frDirWord(na))) extra.push(l + ": " + g.text);
    });
    if (!why && frActSame(na, a)) why = "stays as it is";
    if (why){ out.by[i] = {why:why}; return; }
    out.by[i] = {a:na, neu:[frActWords(na) + " → " + frTgList(frTargetsOf(na))].concat(extra, s.lost.length ? ["loses " + frColorWord([...new Set(s.lost.map(x=>String(x).replace(/ \((code|number)\)$/, "")))].join(", "))] : []).join(" · ")};
    out.n++; out.olds.add(frColorWord(aName(a)));
  });
  return out;
}
function frActPanelRows(r2){ return frTicked().map(x=>({r:x.r, a:frAct(x.r)})).filter(x=>x.a && frFitsKinds(x.a)(r2)).map(x=>({g:x.r.g, na:frNewAction(x.a, r2, x.r.g).na})); }
function frActFields(r2){                                             // {label: [the field of every ticked row, as the new action would have it]}
  const out = {}, set = FR.nset || {};
  frActPanelRows(r2).forEach(x=>{
    const first = frNewFields(x.na, r2, x.g);                          // a value picked above can add or remove fields below it
    Object.keys(first).forEach(l=>{ if (set[l] !== undefined){ const f = frNewFields(x.na, r2, x.g)[l]; if (f && !(f.why && f.why(set[l])) && !f.same(set[l])) f.apply(x.na, set[l]); } });
    const F = frNewFields(x.na, r2, x.g);
    Object.keys(F).forEach(l=>{ (out[l] = out[l] || []).push(F[l]); });
  });
  return out;
}
function frActChoices(fs){                                            // the choices of one field over all rows
  const m = new Map();
  fs.forEach(f=>(f.choices || []).forEach(c=>{ let x = m.get(c.id); if (!x) m.set(c.id, x = {id:c.id, text:c.text, send:c.send, names:[], kept:true}); if (!c.kept) x.kept = false; (c.names || []).forEach(n=>{ if (x.names.indexOf(n) < 0) x.names.push(n); }); }));
  return [...m.values()];
}
function frActFill(){                                                 // (re)build "New action" with the fields of the picked action, and wire them
  const box = document.getElementById("frnabox"); if (!box) return;
  const alts = frActAlts(frTicked().map(x=>x.r)), r2 = alts.find(x=>x.name === FR.repl) || null, set = FR.nset = FR.nset || {};
  let h = '<div class="k">Replace with</div><select id="frpr" style="' + FR_SELCSS + '"><option value="">- pick one -</option>'
    + RGROUPS.map(g=>{ const L = alts.filter(x=>x.group == g); return L.length ? '<optgroup label="' + esc(frColorWord(g)) + '">' + L.map(x=>'<option value="' + esc(x.name) + '"' + (FR.repl === x.name ? " selected" : "") + '>' + esc(frColorWord(x.name)) + '</option>').join("") + '</optgroup>' : ""; }).join("") + '</select>';
  const fields = r2 ? frActFields(r2) : {}, labels = Object.keys(fields).filter(l=>!/\((code|number)\)$/.test(l));
  labels.forEach((l, n)=>{ const fs = fields[l], ids = [...new Set(fs.map(f=>f.id))], cur = set[l] !== undefined ? set[l] : ids.length == 1 ? ids[0] : null;
    h += '<div class="k">' + esc(frColorWord(l)) + '</div>' + frFieldCtl("frna" + n, fs[0], cur, frActChoices(fs).filter(c=>!c.kept || String(cur) === c.id), "- unchanged -"); });
  box.innerHTML = h;
  const $ = id=>document.getElementById(id), pr = $("frpr");
  if (pr){ pr.value = r2 ? r2.name : ""; pr.onchange = ()=>{ FR.repl = pr.value; frNewValue(); frDraw(); }; }
  labels.forEach((l, n)=>{ const e = $("frna" + n), u = $("frna" + n + "u"), f = fields[l][0]; if (!e) return;
    if (e.dataset && e.dataset.mixed) e.indeterminate = true;
    const read = ()=>{ const v = frFieldRead(e, f, u, set[l]); if (v === null) delete set[l]; else set[l] = v; frDraw(); };
    e.onchange = read;
    const num = f.type == "quant" && $("frna" + n + "n"); if (num) num.onchange = read;
    if (u) u.onchange = ()=>{ if (e.value !== "") read(); }; });
}
function frAct(r){ const L = draftOf(r.uid), B = L && L[r.bi]; return B && B.a && B.a[r.ai] || null; }
const frClean = l=>String(l).replace(/^⚠ /, "").replace(/ \(nothing stored\)$/, "");
const frNumText = v=>v === null || v === -Infinity ? "−∞" : String(Math.round(v * 10000) / 10000);
function frSendMissing(a, n){                                         // the target strips of an action that have no send slot n
  return teSendStrips(a).filter(id=>{ const o = mo(id); return o && STRIP_T.indexOf(o.t) >= 0 && !(o.sends || [])[n - 1]; }).map(id=>mxName(id));
}
const frRampText = (d, u)=>frNumText(+d) + (+u === 1 && u !== "" && u !== undefined ? (+d === 1 ? " beat" : " beats") : u !== "" && u !== undefined && +u === 0 ? (+d === 1 ? " second" : " seconds") : "");
const frListText = l=>!l.length ? "(empty)" : l.slice(0, 2).join(", ") + (l.length > 2 ? " +" + (l.length - 2) : "");
function frSpecField(a, s){                                           // one field of the action card
  const c = s.ctl[0], F = {label:s.label, ctl:c, same:v=>v === F.id};
  if (String(c.key).indexOf("@q|") === 0) return frQuantField(F, s);
  if (s.ctl.length == 2 && c.key == "Ramp Duration"){                 // Ramp: a time and its unit
    const d = c.cur, u = s.ctl[1].cur;
    Object.assign(F, {type:"ramp", unit:s.ctl[1], id:typeof d == "number" ? d + "|" + (u === undefined ? "" : u) : "",
      text:typeof d == "number" ? frRampText(d, u) : "none",
      apply:(x, v)=>{ const p = String(v).split("|"); teOptWrite(x, "Ramp Duration", "n", {value:p[0]});
        if (p[0] !== "" && p[1] !== undefined && p[1] !== "") teOptWrite(x, "Ramp Unit", "j", {value:p[1]}); }});
    return F; }
  if (s.ctl.length == 2 && c.k == "num" && s.ctl[1].k == "sel"){     // another length and its unit (delay, quantization of the action, count in)
    const uc = s.ctl[1], d = c.cur, units = uc.opts.map(o=>[String(JSON.parse(o[0])), o[1], o[0]]), cu = String(uc.cur);
    const unit = units.find(u=>u[0] === cu) || units[0];
    Object.assign(F, {type:"ramp", unit:uc, units:units, id:typeof d == "number" ? d + "|" + unit[0] : "", text:typeof d == "number" ? frNumText(d) + " " + unit[1] : "none",
      apply:(x, v)=>{ const p = String(v).split("|"), u = units.find(y=>y[0] === p[1]);
        teOptWrite(x, c.key, "n", {value:p[0]});
        if (p[0] !== "" && u) teOptWrite(x, uc.key, "j", {value:u[2]}); }});
    return F; }
  if (c.k == "sel"){
    const cv = c.cur === undefined ? "" : JSON.stringify(c.cur);
    const opts = c.opts.some(o=>o[0] === cv) ? c.opts : [[cv, cv === "" ? "(nothing stored)" : "code " + cv]].concat(c.opts);
    F.type = "sel"; F.choices = opts.map(o=>{ const real = o[0] === "" && c.def !== undefined ? c.def : o[0];
      let m = null; if (c.key == "Parameter" && real){ try { m = teSendOf(JSON.parse(real)); } catch (e) {} }
      return m ? {id:"Send " + m.n, text:"Send " + m.n, send:m.n, names:teSendNames(a, m.n), v:o[0], at:o[0]} : {id:frClean(o[1]), text:frClean(o[1]), v:o[0], at:o[0], kept:/^⚠ /.test(o[1])}; });
    const cur = F.choices.find(x=>x.at === cv);
    F.id = cur.id; F.text = frChoiceText(cur);
    F.why = v=>{ const m = teSendOf(v); if (c.key == "Parameter" && m){ const no = frSendMissing(a, m.n); if (no.length) return "no send " + m.n + " on " + no.join(", "); }
      return F.choices.some(x=>x.id === v) ? "" : "not a choice here"; };
    F.apply = (x, v)=>{ const n = F.choices.find(y=>y.id === v); teOptWrite(x, c.key, "j", {value:n.v}); };
    return F; }
  if (c.k == "bool"){ F.type = "bool"; F.id = c.cur === true ? "true" : "false"; F.text = c.cur === true ? "on" : "off";
    F.apply = (x, v)=>teOptWrite(x, c.key, "b", {checked:v === "true"}); return F; }
  if (c.k == "list"){ const l = c.cur || []; F.type = "list"; F.id = l.join("\n"); F.text = frListText(l);
    F.apply = (x, v)=>teOptWrite(x, c.key, "list", {value:v}); return F; }
  const cur = c.cur === undefined && c.def !== undefined ? c.def : c.cur;
  const V = TE_VAL[c.ty];
  if (V){ F.type = "num"; F.ty = c.ty; F.id = cur === undefined ? "" : V.text(cur); F.text = cur === undefined ? "nothing stored" : F.id;
    F.same = v=>F.id !== "" && V.parse(v) === V.parse(F.id);
    F.why = v=>V.parse(v) === undefined ? "not a value" : ""; }
  else {
    F.type = "num"; F.id = cur === undefined ? "" : String(cur); F.text = cur === undefined ? "nothing stored" : frNumText(cur);
    F.same = v=>F.id !== "" && +v === +F.id;
  }
  F.apply = (x, v)=>teOptWrite(x, c.key, c.k == "vr" ? "vr" : c.ty, {value:v});
  return F;
}
function frQuantField(F, s){                                         // a quantization: a choice, and for "Custom" the length in beats or bars; value "Custom|2|bars"
  const c = s.ctl[0], [, key, bars] = c.key.split("|"), inBars = bars == "1";
  const cv = c.cur === undefined ? "" : JSON.stringify(c.cur);
  const choices = c.opts.map(o=>({id:o[1], text:o[1], v:o[0]}));
  let cur = choices.find(x=>x.v === cv); if (!cur) choices.unshift(cur = {id:"code " + cv, text:"code " + cv, v:cv});
  const len = s.ctl.length == 3 ? {n:s.ctl[1].cur, unit:s.ctl[2].cur} : null, parts = v=>String(v).split("|");
  return Object.assign(F, {type:"quant", choices:choices, id:len ? "Custom|" + len.n + "|" + len.unit : cur.id, text:len ? (len.n + " " + len.unit).replace(/^1 (beat|bar)s$/, "1 $1") : cur.text,
    same:v=>{ const p = parts(v); return !len || p[0] != "Custom" ? v === F.id : p.length < 2 || teLenStore(+p[1], p[2], inBars) === teLenStore(len.n, len.unit, inBars); },
    why:v=>{ const p = parts(v); return !choices.some(x=>x.id === p[0]) ? "not a choice here" : p.length > 1 && !(Number(p[1]) > 0) ? "not a value" : ""; },
    apply:(x, v)=>{ const p = parts(v); teOptWrite(x, c.key, "j", {value:choices.find(y=>y.id === p[0]).v});
      if (p.length > 1) x.p[key] = teLenStore(+p[1], p[2], inBars); }});
}
function frRawField(a, k){                                            // a box of "Raw values in the file"
  const v = (a.p || {})[k], named = typeof v == "number" && teTypeRaw(a, k, v);
  const ty = typeof v == "boolean" ? "b" : typeof v == "number" ? "n" : typeof v == "string" ? "s" : "j";
  const F = {label:k, type:"raw", key:k, ty:ty, donor:true, id:ty == "j" ? JSON.stringify(v) : v === undefined ? "" : String(v), words:null};
  if (named){ const w = teTypeWords(teDirOf(a, resolveR(a))); F.words = w; }
  F.text = v === undefined ? "(default)" : F.words ? F.words[v] : ty == "b" ? (v ? "on" : "off") : frRawText(v, F.id);
  if (ty == "s" && frIsTargetText(v)){ F.type = "sel"; F.choices = frTargetChoices(v); F.text = frRawText(v, v);
    F.same = x=>x === v; F.why = x=>F.choices.some(c=>c.id === x) ? "" : "not a choice here"; F.apply = (y, x)=>teRawWrite(y, k, "s", {value:x}); F.donor = false; return F; }
  F.same = x=>ty == "n" ? F.id !== "" && +x === +F.id : x === F.id;
  F.why = x=>{ if (ty != "j") return ty == "n" && isNaN(parseFloat(x)) ? "not a number" : ""; try { JSON.parse(x); return ""; } catch (e) { return "not valid JSON"; } };
  F.apply = (y, x)=>teRawWrite(y, k, ty, {value:x, checked:x === "true"});
  return F;
}
const frIsTargetText = v=>/^#\d+$/.test(v) || v === "Gesture Target" || v === "Next Tapped";
function frTargetChoices(cur){                                        // a raw value that names a clip: picked by name
  const L = [["Gesture Target", "Gesture Target"], ["Next Tapped", "Next Tapped"]].concat((RT.clips || []).map(c=>["#" + c.id, nameOfV3("#" + c.id)]));
  if (!L.some(x=>x[0] === cur)) L.unshift([cur, nameOfV3(cur)]);
  return L.map(x=>({id:x[0], text:x[1]}));
}
function frRawText(v, id){                                            // a raw value as words: no object numbers, a settings object as "name value" pairs
  if (typeof v == "string") return /^#\d+$|^Group #/.test(v) ? nameOfV3(v) : v;
  if (v && typeof v == "object" && !Array.isArray(v)) return Object.keys(v).filter(k=>k != "type").map(k=>k + " " + v[k]).join(", ");
  return id;
}
function frMidFields(a){
  const p = a.p || {};
  if (p["Message Is Custom"] === true || !p.Message) return [];
  const m = midiDecode(p.Message), out = [];
  const num = (label, k, lo, hi)=>({label:label, type:"num", ctl:{k:"num", key:k, ty:"int", lo:lo, hi:hi}, id:String(m[k]), text:String(m[k]), same:v=>+v === m[k],
    why:v=>!/^\d+$/.test(String(v).trim()) || +v < lo || +v > hi ? "out of range" : "", apply:(x, v)=>teMidiSet(x, k, v)});
  out.push({label:"Message type", type:"sel", choices:Object.keys(MIDI_T).map(k=>({id:MIDI_T[k], text:MIDI_T[k], v:k})), id:MIDI_T[m.t] || "?", text:MIDI_T[m.t] || "?",
    same:v=>v === MIDI_T[m.t], why:v=>Object.values(MIDI_T).indexOf(v) < 0 ? "not a message type" : "", apply:(x, v)=>teMidiSet(x, "t", Object.keys(MIDI_T).find(k=>MIDI_T[k] === v))});
  out.push(num("Channel", "ch", 1, 16), num("Number", "d1", 0, 127));
  if (m.d2 !== null && m.t != 12) out.push(num("Value byte", "d2", 0, 127));
  return out;
}
function frParamField(a){                                             // the parameter part of a plugin-parameter target
  const toks = String(a.subj || "").split(",").map(t=>t.trim()).filter(Boolean).map(frTokOf);
  if (!toks.length || toks.some(t=>!t || t.p == null || t.p === "AUDIO")) return null;
  const names = [...new Set(toks.map(t=>t.p))], known = id=>fxKnownParams("#" + id, "subj", {name:"", olds:[]});
  const F = {label:"Plugin parameter", type:"par", id:names.join(", "), of:toks.map(t=>t.id), text:names.map(n=>fxParLabel(n, toks.map(t=>t.id))).join(", "), known:[...new Set([].concat(...toks.map(t=>known(t.id))))]};
  F.same = v=>v.toLowerCase() === F.id.toLowerCase();
  F.why = v=>{ for (const t of toks){ const k = known(t.id); if (k.length && !k.some(n=>n.toLowerCase() == v.toLowerCase())) return fxName(t.id) + fxLetter(t.id) + " has no parameter " + fxParLabel(v, t.id); } return ""; };
  F.apply = (x, v)=>{ x.subj = [...new Set(toks.map(t=>"#" + t.id + ":" + (known(t.id).find(n=>n.toLowerCase() == v.toLowerCase()) || v)))].join(","); };
  return F;
}
function frFieldsOf(r){                                               // {label: field} of one hit
  if (r.of) return r.of;
  const a = frAct(r), out = {}; if (!a) return r.of = out;
  const rr = resolveR(a), put = f=>{ let l = f.label; while (out[l]) l += " (raw)"; f.label = l; out[l] = f; };
  // delay, quantization of the action and count-in are offered also where nothing is stored yet (F.always)
  if (rr) teOptFields(a, rr, r.g).specs.forEach(s=>{ const f = frSpecField(a, s); if (/^@(aq|dl|ln)/.test(s.ctl[0].key || "")) f.always = true; f.donor = / Quantization \(number\)$|\(code\)$/.test(s.label); put(f); });
  if (a.act == "Send MIDI") frMidFields(a).forEach(put);
  if (a.act == "Switch Control Profile"){
    const off = teProfState(a).off.slice().sort(teProfCmp);
    put({label:"Switch off", type:"off", id:off.join("\n"), text:off.length ? off.join(", ") : "none",
      same:v=>v === off.join("\n"), apply:(x, v)=>teProfSet(x, {off:v ? v.split("\n").filter(n=>n !== String(x.subj || "")) : []})});
  }
  const k = kindOf(a, rr);
  if (k == "effect_parameter" || k == "audio_source_parameter"){ const f = frParamField(a); if (f) put(f); }
  const spec = new Set(); if (rr) teOptFields(a, rr, r.g).specs.forEach(s=>s.ctl.forEach(c=>spec.add(c.key)));
  teRawKeys(a, rr, r.g).filter(key=>!spec.has(key)).forEach(key=>put(frRawField(a, key)));
  const tm = (ACT.timings || []).concat(a.t && (ACT.timings || []).indexOf(a.t) < 0 ? [a.t] : []);
  put({label:"Timing", type:"sel", choices:tm.map(t=>({id:teTimWord(t), text:teTimWord(t), v:t})), id:teTimWord(a.t), text:teTimWord(a.t), same:v=>v === teTimWord(a.t),
    why:v=>tm.some(t=>teTimWord(t) === v) ? "" : "not a timing", apply:(x, v)=>{ x.t = tm.find(t=>teTimWord(t) === v); }});
  return r.of = out;
}
function frChoiceText(c){ return c.send ? c.text + (c.names.length ? " · " + c.names.join(" / ") : "") : c.text; }
function frOptLabels(){                                               // the options of the found hits, in the order of the action card
  const out = []; (FR.rows || []).forEach(r=>Object.keys(frFieldsOf(r)).forEach(l=>{ if (out.indexOf(l) < 0) out.push(l); })); return out;
}
function frOptRows(){                                                 // the hits the filters other than "Value" let through (none: all of them)
  const keep = FR.aval; FR.aval = "";
  const rows = frShown().map(x=>x.r); FR.aval = keep;
  return rows.length ? rows : FR.rows;
}
function frChoices(label){                                            // every choice of one option over all hits: [{id, text}] (a send: with every name the slot has)
  const m = new Map();
  frOptRows().forEach(r=>{ const f = frFieldsOf(r)[label]; if (!f) return;
    const add = c=>{ let x = m.get(c.id); if (!x) m.set(c.id, x = {id:c.id, text:c.text, send:c.send, names:[], kept:true}); if (!c.kept) x.kept = false; (c.names || []).forEach(n=>{ if (x.names.indexOf(n) < 0) x.names.push(n); }); };
    if (f.type == "sel" || f.type == "quant") f.choices.forEach(add);
    else if (f.words) f.words.forEach((w, i)=>add({id:String(i), text:w})); });
  return [...m.values()].sort((a, b)=>(a.send || 0) - (b.send || 0));
}
function frValues(label){                                             // [{id, text, n}]: the values found in the hits of the fields to the left
  const rows = frRowsAt("aval"), m = new Map(), ch = frChoices(label);
  rows.forEach(r=>{ const f = frFieldsOf(r)[label]; if (!f) return;
    let x = m.get(f.id); if (!x){ const c = ch.find(y=>y.id === f.id); m.set(f.id, x = {id:f.id, text:c ? frChoiceText(c) : f.text, n:0}); } x.n++; });
  return [...m.values()].sort((a, b)=>b.n - a.n || (a.text < b.text ? -1 : 1));
}
function frStored(f){ return !!f && (f.type == "ramp" ? String(f.id).split("|")[0] !== "" : f.id !== "" && f.text !== "none"); }   // the action holds a value here
function frValOk(r){ if (FR.type != "action" || !FR.aopt) return true; const f = frFieldsOf(r)[FR.aopt]; return !!f && (f.always || frStored(f)) && (!FR.aval || "v:" + f.id === FR.aval); }
function frOptFix(){                                                  // after a new search: drop an option / value the hits no longer have
  if (FR.type != "action") return;
  if (FR.aopt && frOptLabels().indexOf(FR.aopt) < 0){ FR.aopt = ""; FR.aval = ""; FR.oval = null; }
}
function frNoField(r, label){
  const a = frAct(r), rr = a && resolveR(a);
  if (a && teSIsAdjust(rr) && !(a.p || {}).Action && /^(Value|Change by|Ramp)$/.test(label)) return "uses the control's value";
  if (label == "Other value") return "has no second value";
  if (/^(Minimum|Maximum) Value$/.test(label)) return "full range (none stored)";
  if (a && a.act == "Send MIDI" && /^(Message type|Channel|Number|Value byte)$/.test(label)) return (a.p || {})["Message Is Custom"] === true ? "custom message" : "no value byte";
  return "no such option";
}
function frOptPlan(){                                                 // {by: {row: {now, neu, why, a}}, n: ticked rows that change}
  const out = {by:{}, n:0, skip:0};
  if (FR.type != "action" || !FR.aopt) return out;
  const L = FR.aopt, nv = FR.oval, ch = nv === null || nv === undefined ? [] : frChoices(L), main = frOptMain(L);
  frShown().forEach(({r, i})=>{ const f = frFieldsOf(r)[L], x = out.by[i] = {now:f ? f.text : "", neu:"", why:""};
    if (!f){ x.why = frNoField(r, L); }
    else if (nv === null || nv === undefined) return;
    else {
      x.why = main && frOptSig(f) !== frOptSig(main) ? "other value type" : f.why ? f.why(nv) : f.type == "sel" && !f.choices.some(c=>c.id === nv) ? "not offered" : "";
      if (!x.why && f.same(nv)) x.why = "stays as it is";
      if (!x.why){ const a = clone(frAct(r)); f.apply(a, nv);
        if (JSON.stringify(a) === JSON.stringify(frAct(r))) x.why = "stays as it is";
        else { x.a = a; const c = ch.find(y=>y.id === nv);
          x.neu = f.type == "quant" && nv.indexOf("|") > 0 ? nv.split("|").slice(1).join(" ").replace(/^1 (beat|bar)s$/, "1 $1") : f.type == "bool" ? (nv === "true" ? "on" : "off") : f.type == "ramp" ? (nv.split("|")[0] === "" ? "none" : f.units ? nv.split("|")[0] + " " + (f.units.find(u=>u[0] === nv.split("|")[1]) || f.units[0])[1] : frRampText(nv.split("|")[0], nv.split("|")[1]))
            : c ? frChoiceText(f.type == "sel" ? Object.assign({}, c, {names:(f.choices.find(y=>y.id === nv) || c).names || c.names}) : c) : f.type == "off" ? (nv ? nv.split("\n").join(", ") : "none")
            : f.type == "list" ? frListText(nv ? nv.split("\n") : []) : f.type == "par" ? fxParLabel(nv, f.of) : TE_VAL[f.ty] && TE_VAL[f.ty].parse(nv) !== undefined ? TE_VAL[f.ty].text(TE_VAL[f.ty].parse(nv)) : String(nv);
          if (FR.tick.has(i)) out.n++; } } }
    if (x.why && FR.tick.has(i) && nv !== null && nv !== undefined) out.skip++; });
  return out;
}
function frFieldCtl(id, f, cur, choices, first){                      // the control the action card uses for this field; cur = null: the rows differ
  const has = cur !== null && cur !== undefined;
  const sel = (opts)=>'<select id="' + id + '" style="' + FR_SELCSS + '"><option value="">' + first + '</option>'
    + opts.map(o=>'<option value="v:' + esc(o[0]) + '"' + (has && String(cur) === String(o[0]) ? " selected" : "") + '>' + esc(o[1]) + '</option>').join("") + '</select>';
  if (f.type == "quant"){ const p = has ? String(cur).split("|") : [""], custom = p[0] == "Custom";
    const h = '<select id="' + id + '"' + (custom ? ' data-custom="1"' : "") + ' style="' + FR_SELCSS + '"><option value="">' + first + '</option>'
      + choices.map(c=>'<option value="v:' + esc(c.id) + '"' + (has && p[0] === c.id ? " selected" : "") + '>' + esc(c.text) + '</option>').join("") + '</select>';
    return !custom ? h : '<span class="orow">' + h + teCtl(teNumC("v", p[1] === undefined ? 1 : p[1] === "" ? undefined : +p[1])).replace("<input", '<input id="' + id + 'n" style="' + FR_SELCSS + ';width:90px"')
      + teCtl(teSel("u", TE_UNITS, p[2] || "bars")).replace("<select", '<select id="' + id + 'u" style="' + FR_SELCSS + ';width:90px"') + '</span>'; }
  if (f.type == "sel" || (f.type == "raw" && f.words)){ const h = sel(choices.map(c=>[c.id, frChoiceText(c)]));
    return /parameter/i.test(f.label) ? h.replace("<select", '<select data-tl="par"') : h; }
  if (f.type == "bool" || (f.type == "raw" && f.ty == "b")) return teCtl({k:"bool", key:"v", cur:cur === "true"}).replace("<input", '<input id="' + id + '"' + (has ? "" : ' data-mixed="1"'));
  if (f.type == "ramp"){ const p = has && cur !== "" ? String(cur).split("|") : ["", f.units ? f.units[0][0] : "1"];
    const us = f.units ? teSel("u", f.units.map(u=>[JSON.stringify(u[0]), u[1]]), p[1]) : teSel("u", [["1", "beats"], ["0", "seconds"]], p[1] === "0" ? 0 : 1);
    return '<span class="orow">' + teCtl(teNumC("v", p[0] === "" ? undefined : +p[0], "none")).replace("<input", '<input id="' + id + '"')
      + teCtl(us).replace("<select", '<select id="' + id + 'u"') + '</span>'; }
  if (f.type == "list") return teCtl({k:"list", key:"List", cur:has && cur !== "" ? String(cur).split("\n") : []}).replace("<textarea", '<textarea id="' + id + '" style="width:100%"');
  const num = (f.type == "num" && !TE_VAL[f.ty]) || f.ty == "n";
  const box = '<input type="' + (num ? "number" : "text") + '" step="any" id="' + id + '" value="' + esc(has ? cur : "") + '" style="' + FR_SELCSS + '">';
  return f.ty == "db" ? teDbField(box) : box;
}
function frFieldRead(e, f, unit, prev){                               // the value a control holds now (null: nothing picked)
  if (f.type == "bool" || (f.type == "raw" && f.ty == "b" && !f.words)) return e.checked ? "true" : "false";
  if (f.type == "ramp") return e.value === "" && !prev ? null : e.value + "|" + String((unit || {}).value || "1").replace(/^"|"$/g, "");
  if (f.type == "quant"){ const v = e.value === "" ? null : e.value.slice(2);
    if (v !== "Custom") return v;
    if (!(e.dataset && e.dataset.custom)) return "Custom|1|bars";   // just picked: the length shows next, one bar first
    return "Custom|" + String(document.getElementById(e.id + "n").value).trim() + "|" + String((unit || {}).value || "bars").replace(/^"|"$/g, ""); }
  if (f.type == "sel" || f.words) return e.value === "" ? null : e.value.slice(2);
  if (f.type == "list") return String(e.value).split(/\r?\n/).map(s=>s.trim()).filter(Boolean).join("\n");
  return String(e.value).trim() === "" ? null : String(e.value).trim();
}
function frOptSig(f){ return f.type + "|" + (f.ty || "") + "|" + (f.words ? f.words.join(",") : ""); }
function frOptMain(label){                                            // the field whose control is shown: the most frequent kind of value among the ticked rows
  const m = new Map(); frTicked().forEach(x=>{ const f = frFieldsOf(x.r)[label]; if (!f) return; const k = frOptSig(f), e = m.get(k) || {f:f, n:0}; e.n++; m.set(k, e); });
  const l = [...m.values()].sort((a, b)=>b.n - a.n); return l.length ? l[0].f : null;
}
function frOptControl(label){                                         // the control for the new value of one option (the same control as the action card)
  const f = frOptMain(label); if (!f) return "";
  const rows = frTicked().map(x=>x.r).filter(r=>{ const g = frFieldsOf(r)[label]; return g && frOptSig(g) === frOptSig(f); });
  const v = FR.oval, has = v !== null && v !== undefined;
  const ids = [...new Set(rows.map(r=>frFieldsOf(r)[label].id))], cur = has ? v : ids.length == 1 ? ids[0] : null;
  if (f.type == "off"){ const on = has && v ? String(v).split("\n") : [], names = (RT.profiles || []).slice();
    return '<div class="plist short">' + names.map(n=>'<label class="pitem"><input type="checkbox" data-frof="' + esc(n) + '"' + (on.indexOf(n) >= 0 ? " checked" : "") + '>' + esc(n) + '</label>').join("") + '</div>'; }
  const picks = f.type == "sel" || f.type == "quant" || f.words, bool = f.type == "bool" || (f.type == "raw" && f.ty == "b" && !f.words);
  return frFieldCtl("frov", f, bool ? cur : has ? v : null, picks ? frChoices(label).filter(c=>!c.kept) : [], "- pick one -");
}
function frOptFill(){                                                 // (re)build the new value of the option and wire it
  const box = document.getElementById("frovbox"); if (!box) return;
  box.innerHTML = frOptControl(FR.aopt);
  const $ = id=>document.getElementById(id);
  const first = frOptMain(FR.aopt); if (!first) return;
  if (first.type == "off"){ box.querySelectorAll("[data-frof]").forEach(c=>c.onchange = ()=>{ FR.oval = [...box.querySelectorAll("[data-frof]")].filter(x=>x.checked).map(x=>x.dataset.frof).sort(teProfCmp).join("\n"); frDraw(); }); return; }
  const e = $("frov"); if (!e) return;
  if (e.dataset && e.dataset.mixed) e.indeterminate = true;
  const read = ()=>frFieldRead(e, first, $("frovu"), FR.oval);
  e.onchange = ()=>{ FR.oval = read(); frDraw(); };
  const u = $("frovu"); if (u) u.onchange = ()=>{ if (e.value !== "") FR.oval = read(); frDraw(); };
  const num = first.type == "quant" && $("frovn"); if (num) num.onchange = e.onchange;
}
function frOptApply(){
  const P = frOptPlan(); if (!P.n) return;
  const per = {}; frShown().forEach(({r, i})=>{ if (FR.tick.has(i) && P.by[i] && P.by[i].a) (per[r.uid] = per[r.uid] || []).push({r:r, a:P.by[i].a}); });
  const label = FR.aopt;
  commit(()=>{ E.drafts = E.drafts || {};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid)); per[uid].forEach(x=>{ L[x.r.bi].a[x.r.ai] = x.a; }); E.drafts[uid] = L; }); });
  toast("Set " + label + " on " + P.n + " action(s)", Object.keys(per).length + " widget(s)" + (P.skip ? ", " + P.skip + " left as they are" : "") + ". Saved as drafts. Ctrl+Z = undo");
  closeModal();
}
