/* ---- v0.19 Find & replace (builds A + B): the popup with a type, filters, a hit list, "Select ticked" and "Replace…".
   Replaces frScan / frCount / frDraw / frApply / frOpen of the 06_bulk dialog (make_page.py cuts that part out and puts this file in its place).
   Kept from the old dialog (defined before this file): frTargets, frMatch, frNewSubj, frUids, frKind, frShown, frSw, frCell, frMenuScope, the entry points.
   Types: targets (any action target), colors (one Loopy Color), action (one action kind), gesture (one gesture), widget (one widget kind; Replace = swap
   the kind), names (text in a widget / clip name; Replace = new text), plugin (one plugin; Replace = point the actions at another plugin's slot, or swap
   the plugin itself = the old "Retire a plugin"). The filters are the same row for every type; one that cannot apply to the type is greyed out
   (disabled) and ignored. Find only LISTS; "Select ticked" selects the widgets of the ticked rows on every page; "Replace…" stages drafts / edits (one Ctrl+Z).
   Everything shown is by name, never by object number.  Name matching ignores capitals everywhere. */
const FR_TYPES = [["targets", "Targets"], ["colors", "Colors"], ["action", "Action"], ["gesture", "Gesture"], ["widget", "Widget"], ["names", "Names"], ["plugin", "Plugin"], ["bindings", "Controller bindings"], ["midi", "MIDI"]];
const FR_FILTERS = {targets: ["page", "color", "kind", "name"], colors: ["page", "kind", "name"], action: ["page", "color", "kind", "name"],
  gesture: ["page", "color", "kind", "name"], widget: ["page", "color", "name"], names: ["page", "color", "kind"], plugin: ["page", "color", "kind", "name"],
  bindings: [], midi: []};   // which filters apply to which type
const FR_WROWS = ["widget", "names"];                                  // types whose hits are widgets / clips (the others list actions)
const FR_NAMEMODES = [["is", "is exactly"], ["has", "contains"], ["not", "does not contain"]];
const FR_ANY = "@any";                                                // the "Any" entry of the What list: no restriction on that field
const FR_SWAPS = [["slider:fader", "Slider (fader)"], ["slider:dial", "Slider (dial)"], ["rotaryencoder", "Rotary encoder"]];   // the widget kinds a swap can start from / end at (only these: see lp_core.retype_raw)
const FR_CLIPS = [["track:audio:loop", "Audio loop"], ["track:audio:oneshot", "Audio one-shot"], ["track:midi:loop", "MIDI loop"], ["track:midi:oneshot", "MIDI one-shot"]];   // the four clip kinds of the palette; a swap keeps audio / MIDI and flips loop / one-shot (lp_core.retype_clip)
const FR_WIDGETS = [["button", "Button"], ["buttongrid", "Button grid"], ["clipslicer", "Clip slicer"], ["rotaryencoder", "Rotary encoder"], ["slider:dial", "Slider (dial)"],
  ["slider:fader", "Slider (fader)"], ["steppeddial", "Stepped dial"], ["text", "Text"], ["xypad", "XY pad"]];   // the 9 widget kinds the left palette offers
function frSwapTo(kk){                                                // the kinds a widget / clip of kind kk can be swapped to (never across audio / MIDI)
  if (FR_SWAPS.some(x=>x[0] == kk)) return FR_SWAPS.filter(x=>x[0] != kk);
  const m = String(kk).match(/^track:(audio|midi):(loop|oneshot)$/);
  return m ? FR_CLIPS.filter(x=>x[0] != kk && x[0].split(":")[1] == m[1]) : [];
}
let FR_LAST = null;                                                   // the last search (its state; FR.sig = the project state it was made on)
function frFilterOn(f){ return (FR_FILTERS[FR && FR.type] || FR_FILTERS.targets).indexOf(f) >= 0; }
function frEff(){                                                     // the filter values that count (a greyed filter counts as empty)
  return {col: frFilterOn("color") ? String(FR.fcol || "") : "", kind: frFilterOn("kind") ? String(FR.fwk || "") : "",
    nt: frFilterOn("name") ? String(FR.fnt || "").trim() : "", nm: FR.fnm || "is"};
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
function frRowOk(r){                                                  // colour / widget kind / name filters (the page filter is in frShown)
  if (r.bnd || r.mid) return frBndOk(r);                              // build F: Controller bindings / MIDI have their own filters
  const e = frEff(); if (!e.col && !e.kind && !e.nt) return true;
  if (r.hw) return false;                                             // a hardware binding has no widget
  const it = itemByUid(r.uid); if (!it) return false;
  if (e.kind && !frKindOk(it, e.kind)) return false;
  if (e.col && frItemColours(it).indexOf(e.col) < 0) return false;
  if (e.nt){ const l = frLab(it).toLowerCase(), has = l.indexOf(e.nt.toLowerCase()) >= 0;
    if (e.nm == "is" ? l !== e.nt.toLowerCase() : e.nm == "has" ? !has : has) return false; }
  return true;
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
function frWidgetKinds(){                                             // [[key, name]]: the 9 widget kinds of the palette and the 4 clip kinds, whether or not the project has them
  return FR_WIDGETS.concat(FR_CLIPS);
}
function frActionKinds(){ const m = {}; frEach((uid, it, bi, ai, b, a)=>{ if (a.act && !m[a.act]) m[a.act] = aName(a); }, true);
  return Object.keys(m).map(k=>[k, m[k]]).sort((a, b)=>String(a[1]).toLowerCase() < String(b[1]).toLowerCase() ? -1 : 1); }
function frGestureKinds(){ const m = {}; frEach((uid, it, bi, ai, b)=>{ const g = String(b.g).split("#")[0]; if (g) m[g] = 1; }, true);
  return Object.keys(m).sort().map(g=>[g, g]); }
function frPlugGroups(){                                              // every plugin of the project, by kind: Instruments (AUv3 instruments), MIDI (MIDI plugins), Effects (as the Plugin swap groups them)
  const by = {}, out = [];
  const L = rpGroups();
  L.named.concat(L.dead).forEach(g=>{ const x = {key:g.key, name:g.name, grp:"Effects", ids:g.ids.map(String), dead:!!g.dead, unit:"slot"}; by[x.key] = x; out.push(x); });
  const own = (t, pre, grp, keyOf)=>{ const m = {};
    Object.keys(MO).forEach(i=>{ const o = MO[i]; if (o.t != t) return; const k = pre + keyOf(o), g = m[k] || (m[k] = {key:k, name:o.name || "?", grp:grp, ids:[], dead:false, unit:"instance"}); g.ids.push(String(i)); });
    Object.keys(m).sort((a, b)=>String(m[a].name).toLowerCase() < String(m[b].name).toLowerCase() ? -1 : 1).forEach(k=>{ by[k] = m[k]; out.push(m[k]); }); };
  own("PluginAudioSource", "inst:", "Instruments", o=>o.comp || o.name || "?");
  own("PluginMIDISource", "midi:", "MIDI", o=>o.name || "?");
  return {by:by, all:out};
}
function frPlugins(){                                                 // [[key, label, group]] in the order Instruments, MIDI, Effects
  const L = frPlugGroups().all;
  return ["Instruments", "MIDI", "Effects"].flatMap(grp=>L.filter(g=>g.grp == grp).map(g=>[g.key, g.name + (g.dead ? "" : " (" + g.ids.length + " " + g.unit + (g.ids.length == 1 ? "" : "s") + ")"), grp]));
}
function frPlugGrp(){ const g = frPlugGroups().by[FR.find]; return g ? g.grp : ""; }   // the kind of the picked plugin ("" = none / Any)
function frSelf(){ return FR.type == "plugin" && frPMode() == "self" && !!frPG(); }   // Replace: "the plugin itself"
function frPlugOthers(){                                              // the targets "point the actions at" can offer: the other plugins of the same kind only
  const g = frPlugGroups().by[FR.find]; if (!g) return [];
  if (g.grp == "Effects") return frTargets().filter(x=>x.g == "Effects" && g.ids.indexOf(String(x.v).replace(/^#/, "")) < 0).map(x=>[x.v, x.label]);
  const rows = []; Object.keys(MO).forEach(i=>{ const o = MO[i]; if (o.t == (g.grp == "MIDI" ? "PluginMIDISource" : "PluginAudioSource") && g.ids.indexOf(String(i)) < 0) rows.push(o.name || "?"); });
  const seen = {}, tot = {}; rows.forEach(n=>{ tot[n] = (tot[n] || 0) + 1; });
  const out = []; Object.keys(MO).forEach(i=>{ const o = MO[i]; if (o.t == (g.grp == "MIDI" ? "PluginMIDISource" : "PluginAudioSource") && g.ids.indexOf(String(i)) < 0){
    const n = o.name || "?"; seen[n] = (seen[n] || 0) + 1; out.push(["#" + i, tot[n] > 1 ? n + " (" + seen[n] + ")" : n]); } });
  return out;
}

/* ---- build E: Replace for the Plugin type. One line "Replace:" with three choices (the plugin itself / a parameter / a plugin action), the details of the
   chosen one right below the hit list, no second step. "the plugin itself" swaps the plugin in place (Effects, Instruments, MIDI) or merges several instances
   of an effect into one shared instance; "the plugin itself" and "a parameter" have a parameter table (old -> new, one line per parameter used). ---- */
const FR_PMODES = [["self", "the plugin itself"], ["param", "a parameter"], ["action", "a plugin action (UI, on/off)"]];
const FR_DEL = "@del", FR_SKIP = "@skip", FR_MERGE = "@merge";
function frPMode(){ return FR && FR.pmode || "self"; }
function frPG(){ return FR && FR.type == "plugin" && FR.find && FR.find != FR_ANY ? (frPlugGroups().by[FR.find] || null) : null; }
function frTokOf(t){ const m = String(t).trim().match(/^#(\d+)(?::(.*))?$/); return m ? {id:m[1], p:m[2] == null ? null : m[2]} : null; }
function frKnown(ids){                                                // the parameter names the editor knows for these plugin instances (only effects have any)
  const out = []; ids.forEach(id=>{ if ((MO[id] || {}).t == "Effect") rpNames(id).forEach(n=>{ if (!out.some(x=>x.toLowerCase() == n.toLowerCase())) out.push(n); }); }); return out; }
function frNewIds(){                                                  // the plugin the parameter names are matched against
  const g = frPG(); if (!g) return [];
  if (frPMode() == "self"){ const S = FR.repl && FR.repl != FR_MERGE ? frPlugGroups().by[FR.repl] : null; return S ? S.ids : []; }
  return FR.repl ? [String(FR.repl).replace(/^#/, "")] : g.ids;
}
function frNewKnown(){ return frKnown(frNewIds()); }
function frUsedParams(){                                              // [{k, name, n}]: the parameters named by the ticked rows, one entry per name (capitals ignored)
  const g = frPG(), out = [], seen = {}; if (!g) return out;
  frPlRows().forEach(r=>{
    String(r.old).split(",").forEach(t=>{ const x = frTokOf(t); if (!x || x.p == null || g.ids.indexOf(x.id) < 0) return;
      const k = x.p.toLowerCase(); if (!seen[k]){ seen[k] = {k:k, name:x.p, n:0}; out.push(seen[k]); } seen[k].n++; }); });
  return out;
}
function frLineVal(L){                                                // the new parameter of one line: what was picked, else the same name on the new plugin (capitals ignored)
  const v = (FR.pmap || {})[L.k]; if (v) return v;
  const hit = frNewKnown().find(n=>n.toLowerCase() == L.k); return hit || "";
}
function frLinesOk(){ const m = frPMode(); if (m == "action") return true; return frUsedParams().every(L=>!!frLineVal(L)); }
function frMergeIds(){ const g = frPG(); return g ? g.ids.filter(id=>id == FR.mowner || !FR.mskip || !FR.mskip.has(id)) : []; }
function frPlOk(){
  const g = frPG(); if (!g) return false;
  const m = frPMode();
  if (m == "self"){ if (!FR.repl) return false;
    if (FR.repl == FR_MERGE) return g.grp == "Effects" && g.ids.length > 1 && !!FR.mowner && frMergeIds().length > 1;
    return frSwapSrc() !== null && frLinesOk(); }
  if (!FR.tick.size && !frPlRows().length) return false;
  if (m == "param") return frUsedParams().length > 0 && frLinesOk();
  return !!FR.repl && frBareRows().length > 0;
}
function frPlRows(){                                                  // the rows a plugin replace works on: the ticked actions, and every controller binding that targets the plugin (not listed, still re-pointed)
  const g = frPG(); if (!g) return [];
  const hit = s=>String(s == null ? "" : s).split(",").some(t=>{ const x = frTokOf(t); return x && g.ids.indexOf(x.id) >= 0; });
  return FR.rows.filter((r, i)=>FR.tick.has(i)).concat(hwScanRows().filter(r=>hit(r.old)));
}
function frBareRows(){ const g = frPG(); if (!g) return [];
  return frPlRows().filter(r=>String(r.old).split(",").some(t=>{ const x = frTokOf(t); return x && x.p == null && g.ids.indexOf(x.id) >= 0; })); }
function frSwapSrc(){                                                 // the instance whose plugin identity is copied (effects: one with inline state)
  const S = frPlugGroups().by[FR.repl]; if (!S || !S.ids.length) return null;
  if (S.grp != "Effects") return S.ids[0];
  const ok = S.ids.filter(id=>rpState(MO[id]) == "inline"); return ok.length ? (ok.find(id=>MO[id].on !== false) || ok[0]) : null;
}
function frSwapOptions(){                                             // the other plugins of the same group that can replace this one: [[key, label]]
  const g = frPG(); if (!g) return [];
  return frPlugGroups().all.filter(x=>x.grp == g.grp && x.key != g.key && !x.dead && (g.grp != "Effects" || x.ids.some(id=>rpState(MO[id]) == "inline")))
    .map(x=>[x.key, x.name + " (" + x.ids.length + " " + x.unit + (x.ids.length == 1 ? "" : "s") + ")"]);
}
function frInstLabel(id){ return fxName(id) + fxLetter(id) + (plWhere(id) ? " · " + plWhere(id) : ""); }
function frPlHTML(){                                                  // the Replace: line and the details of the chosen one
  const g = frPG(); if (!g) return "";
  const m = frPMode(), sel = (cur, opts, id, first)=>'<select id="'+id+'" style="'+FR_SELCSS+'"><option value="">'+first+'</option>'
    + opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur) == String(o[0]) ? " selected" : "")+'>'+esc(o[1])+'</option>').join("") + '</select>';
  let h = '<div id="frpl" style="border:1px solid #2a2a33;border-radius:6px;padding:6px;margin:6px 0"><div class="row" style="justify-content:flex-start;gap:12px;flex-wrap:wrap"><b>Replace:</b>'
    + FR_PMODES.map(o=>'<label><input type="radio" name="frpmode" value="'+o[0]+'"'+(m == o[0] ? " checked" : "")+'> '+o[1]+'</label>').join("") + '</div>';
  if (m == "self"){
    const opts = frSwapOptions(); if (g.grp == "Effects" && g.ids.length > 1) opts.unshift([FR_MERGE, "one shared instance of " + g.name]);
    h += '<div class="k">Replace with</div>' + sel(FR.repl, opts, "frpr", "- pick one from this project -");
    if (FR.repl == FR_MERGE){
      const own = FR.mowner || ""; h += '<div class="k">Instance that stays (the others become this one)</div>'
        + sel(own, g.ids.map(id=>[id, frInstLabel(id)]), "frmo", "- pick one -");
      if (own) h += '<div class="k">Merged into it</div>' + g.ids.filter(id=>id != own).map(id=>'<label style="display:block"><input type="checkbox" data-frmc="'+id+'"'
        + (FR.mskip && FR.mskip.has(id) ? "" : " checked")+'> '+esc(frInstLabel(id))+'</label>').join("");
    }
  } else if (m == "param"){
    h += '<div class="k">Parameters of</div>' + sel(FR.repl, frPlugOthers(), "frpr", "this plugin (" + esc(g.name) + ")");
  } else {
    h += '<div class="k">Point the plugin actions at</div>' + sel(FR.repl, frPlugOthers(), "frpr", "- pick one from this project -")
      + '<div class="hint">' + frBareRows().length + ' ticked action(s) are plugin actions without a parameter.</div>';
  }
  if (m != "action" && !(m == "self" && (!FR.repl || FR.repl == FR_MERGE))){
    const L = frUsedParams(), known = frNewKnown();
    if (!L.length) h += '<div class="hint">No ticked action names a parameter.</div>';
    else {
      h += '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:4px">';
      L.forEach(x=>{ const v = frLineVal(x), none = !known.length;
        const opts = known.map(n=>'<option value="'+esc(n)+'"'+(v == n ? " selected" : "")+'>'+esc(n)+'</option>').join("")
          + '<option value="'+FR_DEL+'"'+(v == FR_DEL ? " selected" : "")+'>delete these actions</option>'
          + (m == "param" ? '<option value="'+FR_SKIP+'"'+(v == FR_SKIP ? " selected" : "")+'>don\'t replace this one</option>' : "");
        const tag = none ? '<span style="color:#cc6">parameter not known yet</span>' : (!v ? '<span style="color:#f88">pick one</span>' : "");
        h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px">'+esc(x.name)+' <span style="color:var(--dim)">('+x.n+')</span></td><td>→</td>'
          + '<td style="padding:3px"><select data-frl="'+esc(x.k)+'" style="min-width:0;max-width:100%"><option value="">- pick one -</option>'+opts+'</select> '+tag+'</td></tr>'; });
      h += '</table>';
    }
  }
  return h + '<div class="row"><button class="tb primary" id="frgo" disabled>Replace</button><button class="tb" id="frcancel">Cancel</button></div></div>';
}
function frPlDraw(){                                                  // (re)build the Replace: block inside the hit list area and wire it
  const box = document.getElementById("frpl0"); if (!box) return;
  box.innerHTML = frPlHTML();
  if (!box.innerHTML) return;                                         // not a plugin search: leave the shared Replace button alone
  const $ = id=>document.getElementById(id);
  box.querySelectorAll("[name=frpmode]").forEach(r=>r.onchange = ()=>{ FR.pmode = r.value; FR.repl = ""; FR.pmap = {}; frPlDraw(); });
  const pr = $("frpr"); if (pr) pr.onchange = ()=>{ FR.repl = pr.value; FR.pmap = {}; frPlDraw(); };
  const mo_ = $("frmo"); if (mo_) mo_.onchange = ()=>{ FR.mowner = mo_.value; FR.mskip = new Set(); frPlDraw(); };
  box.querySelectorAll("[data-frmc]").forEach(c=>c.onchange = ()=>{ FR.mskip = FR.mskip || new Set(); if (c.checked) FR.mskip.delete(c.dataset.frmc); else FR.mskip.add(c.dataset.frmc); frPlDraw(); });
  box.querySelectorAll("[data-frl]").forEach(c=>c.onchange = ()=>{ FR.pmap = FR.pmap || {}; FR.pmap[c.dataset.frl] = c.value; frPlDraw(); });
  const go = $("frgo"); if (go){ go.disabled = !frPlOk(); go.onclick = frApply; }
  const cn = $("frcancel"); if (cn) cn.onclick = ()=>{ FR.repl = ""; FR.pmap = {}; FR.mowner = ""; FR.mskip = new Set(); frPlDraw(); };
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
function frDropOrphan(fid){ if (fxOwners(fid).length) return; const x = mxE(); if (MO[fid]) x.del[fid] = true; else delete x.add[fid]; }
function frCollectAll(ids){                                           // every action and hardware binding of the project that targets one of these plugin ids (not limited by the Where / hardware choices)
  const rows = [], hit = s=>String(s == null ? "" : s).split(",").some(t=>{ const x = frTokOf(t); return x && ids.indexOf(x.id) >= 0; });
  frEach((uid, it, bi, ai, b, a)=>{ if (hit(a.subj)) rows.push(frARow(uid, bi, ai, b, a)); }, true);
  hwScanRows().forEach(r=>{ if (hit(r.old)) rows.push(r); });
  return rows;
}
function frApplyPlug(){
  const g = frPG(); if (!g || !frPlOk()) return;
  const m = frPMode(), ids = g.ids, T = {nSwap:0, r:null, msg:""};
  const rowsT = frPlRows();
  if (m == "self" && FR.repl == FR_MERGE){
    const own = FR.mowner, gone = frMergeIds().filter(id=>id != own);
    commit(()=>{
      T.r = frRewrite(frCollectAll(gone), t=>{ const x = frTokOf(t); return x && gone.indexOf(x.id) >= 0 ? "#" + own + (x.p == null ? "" : ":" + x.p) : undefined; });
      mxOrder().forEach(sid=>{ ["pre", "post"].forEach(w=>{ const L = (mo(sid)[w] || []); if (!gone.some(id=>L.includes(id))) return;
        const out = []; L.forEach(f=>{ const n = gone.includes(f) ? own : f; if (!out.includes(n)) out.push(n); }); mxPut(sid, {[w]:out}); }); });
      gone.forEach(frDropOrphan); });
    toast("Merged " + gone.length + " instance(s) of " + g.name + " into " + fxName(own) + fxLetter(own),
      "They now share one instance. Their actions and bindings point at it. The remaining instances are lettered again. One Ctrl+Z undoes it.");
    closeModal(); return;
  }
  let map = null, what = "";
  const lineNew = x=>frLineVal({k:String(x.p).toLowerCase()});
  if (m == "action"){ const to = FR.repl;
    map = t=>{ const x = frTokOf(t); return x && x.p == null && ids.indexOf(x.id) >= 0 ? to : undefined; }; what = "plugin action(s)"; }
  else {
    const to = m == "param" && FR.repl ? String(FR.repl).replace(/^#/, "") : null;
    map = t=>{ const x = frTokOf(t); if (!x || x.p == null || ids.indexOf(x.id) < 0) return undefined;
      const v = lineNew(x); if (!v || v == FR_SKIP) return undefined; if (v == FR_DEL) return null;
      return "#" + (to || x.id) + ":" + v; };
    what = "parameter target(s)";
  }
  commit(()=>{
    if (m == "self"){ const S = frPlugGroups().by[FR.repl], src = frSwapSrc();
      ids.forEach(id=>{ const o = {blobFrom:src}; if (g.grp == "Effects" && rpState(MO[id]) == "external") o.dropResource = true; mxPut(id, o); T.nSwap++; }); }
    T.r = frRewrite(rowsT, map); });
  const r = T.r;
  toast(m == "self" ? "Replaced " + g.name + " by " + frPlugGroups().by[FR.repl].name + " (" + T.nSwap + " " + g.unit + (T.nSwap == 1 ? "" : "s") + ")" : "Replaced " + (r.widgets + r.hw) + " " + what,
    (r.widgets || r.hw ? "Actions: " + r.widgets + " widget(s) and " + r.hw + " hardware binding(s) changed" + (r.del ? ", " + r.del + " deleted" : "") + ". Saved as drafts. Apply them, then Push. " : "")
    + "One Ctrl+Z undoes it.");
  closeModal();
  if (m == "self") openApply();
}
function frWhatOptions(){
  return FR.type == "action" ? frActionKinds() : FR.type == "gesture" ? frGestureKinds() : FR.type == "widget" ? frWidgetKinds() : FR.type == "plugin" ? frPlugins()
    : FR.type == "bindings" ? frBndDevices() : FR.type == "midi" ? frMidWhat() : [];
}
function frNewLabel(l, ft, mode, repl){                               // the new name: "is exactly" = the whole name, "contains" = the matched part(s); new text exactly as typed
  if (mode == "is") return repl;
  return l.replace(new RegExp(ft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), ()=>repl);
}
function frScan(){
  FR.rows = []; if (!FR.find) return;
  const T = FR.type;
  const any = FR.find == FR_ANY;
  if (T == "bindings"){ if (!any) frBndRows(FR.find).forEach(r=>FR.rows.push(r)); }
  else if (T == "midi"){ frMidRows().forEach(r=>{ if (any || frMidSide(r)) FR.rows.push(r); }); }
  else if (T == "widget"){
    frItems().forEach(it=>{ if (any || frKK(it) == FR.find) FR.rows.push({uid:it.uid, w:true, kk:frKK(it)}); });
  } else if (T == "names"){
    const ft = String(FR.find).trim(), lo = ft.toLowerCase(), mode = FR.nmode || "has";
    if (ft) frItems().forEach(it=>{ if (it.kind == "rotaryencoder") return;      // a rotary encoder has no name in the file
      const l = frLab(it), ll = l.toLowerCase(), has = ll.indexOf(lo) >= 0;
      if (mode == "is" ? ll === lo : mode == "has" ? has : !has) FR.rows.push({uid:it.uid, w:true, kk:frKK(it), nm:l}); });
  } else if (T == "plugin"){
    const PG = frPlugGroups(), g = PG.by[FR.find], ids = any ? [].concat(...PG.all.map(x=>x.ids)) : (g ? g.ids.map(String) : []);
    const hit = subj=>{ const parts = String(subj == null ? "" : subj).split(",").map(x=>x.trim()).filter(Boolean);
      for (let i = 0; i < parts.length; i++){ const m = parts[i].match(/^#(\d+)(:.*)?$/); if (m && ids.indexOf(m[1]) >= 0) return {tok:parts[i], find:"#" + m[1]}; } return null; };
    frEach((uid, it, bi, ai, b, a)=>{ const h = hit(a.subj); if (h){ const r = frARow(uid, bi, ai, b, a); r.tok = h.tok; r.find = h.find; FR.rows.push(r); } });
  } else if (T == "action" || T == "gesture"){
    frEach((uid, it, bi, ai, b, a)=>{ if (any || (T == "action" ? a.act === FR.find : String(b.g).split("#")[0] === FR.find)){ const r = frARow(uid, bi, ai, b, a); r.tok = r.old; FR.rows.push(r); } });
  } else if (any){                                                    // Targets / Colors, Any: every action with a target (a Color: one that points at a Loopy Color)
    const want = s=>{ const parts = String(s == null ? "" : s).split(",").map(x=>x.trim()).filter(Boolean);
      return T == "colors" ? parts.find(x=>/^Group #\d+/.test(x)) : parts[0]; };
    frEach((uid, it, bi, ai, b, a)=>{ const t = want(a.subj); if (t){ const r = frARow(uid, bi, ai, b, a); r.tok = t; FR.rows.push(r); } });
  } else {
    frEach((uid, it, bi, ai, b, a)=>{ if (frMatch(a.subj, FR.find)) FR.rows.push(frARow(uid, bi, ai, b, a)); });
    FR.rows.forEach(r=>{ const h = frMatch(r.old, FR.find); r.tok = h ? h.token : r.old; });
  }
}
function frFind(){ FR.rows = []; frScan(); FR.sig = snap(); FR.tick = new Set(frShown().map(x=>x.i)); frDraw(); }   // Find: scan, tick every row the filters let through
function frCanRepl(){                                                 // is the Replace button allowed (its text / pick is filled in)
  if (frIsBnd()) return frBndPlan().ok;
  if (FR.type == "action" || FR.type == "gesture") return false;
  if (FR.find == FR_ANY) return false;                                // "Any" is no one thing to replace
  if (FR.type == "plugin") return frPlOk();
  if (FR.type == "names") return (FR.nmode || "has") != "not" && !!FR.replT;
  if (FR.type == "plugin") return frPlOk();
  return !!FR.repl;
}
function frCount(){
  const go = document.getElementById("frgo"), n = FR.tick.size, cn = document.getElementById("frnt"), sb = document.getElementById("frselect");
  if (cn){ const hid = [...FR.tick].filter(i=>!frShown().some(x=>x.i===i)).length; cn.textContent = n+" ticked"+(hid?" ("+hid+" of them hidden by the filters)":""); }
  if (go && FR.type != "plugin"){ go.disabled = !n || !frCanRepl(); go.textContent = "Replace ticked"; }
  if (sb) sb.disabled = ![...FR.tick].some(i=>FR.rows[i] && !FR.rows[i].hw);
}
function frNone(){                                                    // the sentence shown when a search finds nothing
  const w = FR.scope == "sel" ? "the selection" : "this project";
  return FR.type == "colors" ? 'No action in '+w+' has this Color'
    : FR.type == "targets" ? 'No action in '+w+' has this target'
    : FR.type == "bindings" ? 'No binding of this controller matches'
    : FR.type == "midi" ? 'No action in this project sends or receives MIDI like this'
    : FR.type == "action" ? 'No action of this kind in '+w
    : FR.type == "gesture" ? 'No action on this gesture in '+w
    : FR.type == "widget" ? 'No widget of this kind in '+w
    : FR.type == "names" ? 'No widget or clip in '+w+' has a matching name'
    : 'No action in '+w+' targets this plugin';
}
function frCellR(r){                                                  // the changed target by name (with the new one when a Replace is open)
  const f = r.find || FR.find, h = frMatch(r.old, f); if (!h) return frSw(r.old)+esc(hwName(r.old));
  const nt = h.whole ? FR.repl : FR.repl + h.suffix, more = String(r.old).split(",").filter(x=>x.trim()).length - 1;
  return frSw(h.token)+esc(hwName(h.token))+' → '+frSw(nt)+esc(hwName(nt))+(more>0 ? ' <span style="color:var(--dim)">(+'+more+' other target'+(more==1?'':'s')+' in this action)</span>' : '');
}
function frTargetLike(){ return FR.type == "targets" || FR.type == "colors"; }
function frDraw(){
  const box = document.getElementById("frprev"); if (!box) return;
  const z0 = document.getElementById("frpl0"); if (z0) z0.innerHTML = "";
  if (!FR.find){ box.innerHTML = ""; FR.tick = new Set(); frCount(); return; }
  const pl = frPG() ? '<div id="frpl0"></div>' : "";                  // Plugin: the Replace: block above the list
  if (!FR.rows.length){ box.innerHTML = pl + '<div class="warn">'+frNone()+'.</div>'; FR.tick = new Set(); frCount(); frPlDraw(); return; }
  if (frIsBnd()){ frBndDraw(pl); return; }
  const SH = frShown(), W = FR_WROWS.indexOf(FR.type) >= 0, showNew = FR.repOpen && frCanRepl() && (W || frTargetLike());
  const nW = new Set(FR.rows.map(r=>r.uid)).size;
  const nClip = W ? FR.rows.filter(r=>String(r.kk).indexOf("track") == 0).length : 0;
  const showK = !W && FR.type != "plugin";
  let h = pl + '<div class="hint">' + (W ? '<b>'+(FR.rows.length-nClip)+' widget(s)</b>'+(nClip?' and <b>'+nClip+' clip(s)</b>':'')
      : '<b>'+FR.rows.length+' action(s)</b>'+(nW?' on <b>'+nW+' widget(s)</b>':'')) + '</div>'
    + '<div class="row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:4px 0">'
    + (showK ? 'Show <select id="frfk">' + FR_KINDS.map(k=>'<option value="'+k[0]+'"'+(FR.fkind==k[0]?" selected":"")+'>'+k[1]+'</option>').join("") + '</select>' : '')
    + '<button type="button" class="tb tbs" id="frsa">Select all shown</button><button type="button" class="tb tbs" id="frsn">Select none shown</button>'
    + '<span id="frnt" style="color:var(--dim)"></span></div>';
  if (!SH.length) h += '<div class="warn">The filters hide all '+FR.rows.length+' hit(s). <button type="button" class="tb tbs" id="frclr">Clear filters</button></div>';
  h += '<div style="max-height:32vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  const td = (x, st)=>'<td style="padding:3px'+(st||"")+'">'+x+'</td>';
  SH.forEach(({r, i})=>{ const it = itemByUid(r.uid), pg = !it ? "" : pageName(it.page);
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i)?"checked":"")+'></td>';
    if (W){
      const nw = !showNew ? "" : FR.type == "widget" ? frKW(FR.repl) : frNewLabel(r.nm, String(FR.find).trim(), FR.nmode || "has", FR.repl);
      h += td(esc(frWName(r, it))) + td(esc(pg)) + td(esc(frKW(r.kk))) + (showNew ? td('→ ' + esc(nw || "(no name)"), ";color:#9cf") : '');
    } else {
      const st = r.draft ? "draft" : "applied", ges = gLabel(it||{}, r.g);
      h += td(esc(frWName(r, it))) + td(esc(pg)) + td(esc(ges)) + td(esc(r.act))
        + (showNew ? '<td style="padding:3px;color:#9cf" title="'+esc(hwName(r.old)+' -> '+hwName(frNewSubj(r.old, r.find||FR.find, FR.repl)||r.old))+'">'+frCellR(r)+'</td>' : '')
        + td(st, ";color:var(--dim)");
    }
    h += '</tr>'; });
  h += '</table></div>';
  box.innerHTML = h;
  const fk = document.getElementById("frfk"), fc = document.getElementById("frclr");
  if (fk) fk.onchange = ()=>{ FR.fkind = fk.value; frDraw(); };
  if (fc) fc.onclick = ()=>{ FR.fkind = "all"; FR.fpage = -1; FR.fcol = ""; FR.fwk = ""; FR.fnt = ""; FR.fnm = "is"; frRender(); frFind(); };
  const sa = document.getElementById("frsa"), sn = document.getElementById("frsn");
  if (sa) sa.onclick = ()=>{ frShown().forEach(x=>FR.tick.add(x.i)); frDraw(); };
  if (sn) sn.onclick = ()=>{ frShown().forEach(x=>FR.tick.delete(x.i)); frDraw(); };
  box.querySelectorAll("[data-fr]").forEach(c=>c.onchange=()=>{ const i = +c.dataset.fr; if (c.checked) FR.tick.add(i); else FR.tick.delete(i); frCount(); frPlDraw(); });
  frCount(); frPlDraw();
}
function frApply(){
  if (FR && FR.type == "plugin") return frApplyPlug();
  if (frIsBnd()) return frBndApply();
  if (!FR || !FR.tick.size || !frCanRepl()) return;
  const rows = FR.rows.filter((r,i)=>FR.tick.has(i)); if (!rows.length) return;
  const repl = FR.repl, T = FR.type;
  if (T == "widget" && String(repl).indexOf("track:") == 0){          // swap a clip between loop and one-shot: a loop edit, written by the same retype step
    if (!frSwapTo(FR.find).some(x=>x[0] == repl)) return toast("That swap is not possible", "A clip stays audio or MIDI; only loop and one-shot swap.");
    const loop = repl.split(":")[2] == "loop";
    commit(()=>{ rows.forEach(r=>{ if (itemByUid(r.uid)) setEdit(r.uid, {loop:loop}); }); });
    toast("Swapped "+new Set(rows.map(r=>r.uid)).size+" clip(s) to "+frKW(repl), "Position, size, name, colour and actions stay. One Ctrl+Z undoes it.");
    closeModal(); return;
  }
  if (T == "widget"){                                                 // swap the widget kind: kind / style edits, written by the writer's retype step
    if (!frSwapTo(FR.find).some(x=>x[0] == repl)) return toast("That swap is not possible", "");
    const parts = repl.split(":"), kind = parts[0], style = parts[1] || null;
    commit(()=>{ rows.forEach(r=>{ const b = rawOf(r.uid), cur = itemByUid(r.uid), e = E.edits[r.uid] || {};
      if (!b || !cur) return;
      const o = {kind:kind, style:kind == "slider" ? style : null};
      if (kind == "rotaryencoder"){ if (cur.kind != "rotaryencoder") o.lab0 = (e.lab0 !== undefined) ? e.lab0 : cur.label; o.label = ""; }   // a rotary encoder has no name in the file
      else if (cur.kind == "rotaryencoder"){ o.label = (e.lab0 !== undefined) ? e.lab0 : ""; o.lab0 = undefined; }
      setEdit(r.uid, o); }); });
    const nW = new Set(rows.map(r=>r.uid)).size;
    toast("Swapped "+nW+" widget(s) to "+frKW(repl), kind == "rotaryencoder" ? "A rotary encoder has no name in the file, so the names are not kept. Position, size, colour and actions stay. One Ctrl+Z undoes it."
      : "Position, size, name, colour and actions stay. One Ctrl+Z undoes it.");
    closeModal(); return;
  }
  if (T == "names"){
    const ft = String(FR.find).trim(), mode = FR.nmode || "has";
    commit(()=>{ rows.forEach(r=>{ const it = itemByUid(r.uid); if (!it) return; setEdit(r.uid, {label:frNewLabel(frLab(it), ft, mode, repl)}); }); });
    toast("Renamed "+rows.length+" widget(s) / clip(s)", "Position, size, colour and actions stay. One Ctrl+Z undoes it.");
    closeModal(); return;
  }
  const find = FR.find;
  const per = {};
  rows.forEach(r=>{ (per[r.uid] = per[r.uid]||[]).push(r); });
  commit(()=>{ E.drafts = E.drafts||{};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(r=>{ const B = L[r.bi]; if (!B || !B.a || !B.a[r.ai]) return;
        const ns = frNewSubj(B.a[r.ai].subj, r.find||find, repl); if (ns!==null) B.a[r.ai].subj = ns; });
      E.drafts[uid] = L; }); });
  const nW = Object.keys(per).length;
  toast("Replaced "+rows.length+" target(s)"+(nW?" on "+nW+" widget(s)":""), "Saved as drafts. Apply them (Actions tab or \"Apply all drafts\"), then Push. One Ctrl+Z undoes it.");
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
function frPickerHTML(id, type){
  const idx = type == "colors" ? (RT.colors||[]).map(c=>({g:"Colors", v:"Group #"+c.id, label:c.name})) : frTargets(), groups = [];
  idx.forEach(x=>{ if (groups.indexOf(x.g)<0) groups.push(x.g); });
  const opts = g => idx.filter(x=>x.g==g).map(x=>'<option value="'+esc(x.v)+'">'+esc(x.label)+'</option>').join("");
  return '<select id="'+id+'" style="'+FR_SELCSS+'">'
    + '<option value="">- pick one from this project -</option>' + FR_ANYOPT
    + (type == "colors" ? opts("Colors") : groups.map(g=>'<optgroup label="'+esc(g)+'">'+opts(g)+'</optgroup>').join("")) + '</select>';
}
function frListHTML(id, opts, any){                                  // a list of [value, label, group?]; entries with a group come under bold, unselectable group titles
  const one = o=>'<option value="'+esc(o[0])+'">'+esc(o[1])+'</option>', grps = [];
  opts.forEach(o=>{ if (o[2] && grps.indexOf(o[2]) < 0) grps.push(o[2]); });
  return '<select id="'+id+'" style="'+FR_SELCSS+'"><option value="">- pick one from this project -</option>' + (any ? FR_ANYOPT : "")
    + (grps.length ? grps.map(g=>'<optgroup label="'+esc(g)+'">'+opts.filter(o=>o[2] == g).map(one).join("")+'</optgroup>').join("") : opts.map(one).join("")) + '</select>'; }
function frWhatHTML(){                                                // the "What" row: a picker, or (Names) a mode and a text
  if (FR.type == "names")
    return '<div style="display:flex;gap:4px"><select id="frnmode" style="max-width:40%">' + FR_NAMEMODES.map(o=>'<option value="'+o[0]+'"'+((FR.nmode||"has")==o[0]?" selected":"")+'>'+o[1]+'</option>').join("") + '</select>'
      + '<input type="text" id="frntext" value="'+esc(FR.find||"")+'" style="flex:1;min-width:0;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px"></div>';
  return (FR.type == "targets" || FR.type == "colors") ? frPickerHTML("frwhat", FR.type) : frListHTML("frwhat", frWhatOptions(), FR.type != "bindings");
}
function frRepHTML(){                                                 // the inside of the Replace panel, by type
  const go = '<div class="row"><button class="tb primary" id="frgo" disabled>Replace ticked</button></div>';
  const T = FR.type;
  if (frIsBnd()) return frBndRepHTML(go);
  if (T == "action" || T == "gesture") return "";
  if (FR.find == FR_ANY) return '<div class="k">' + (T == "widget" ? "Swap to" : "Replace with") + '</div><select id="frpr" disabled style="'+FR_SELCSS+'"><option>' + (T == "widget" ? "no swap is possible for Any" : "no replace is possible for Any") + '</option></select>' + go;
  if (T == "widget"){
    const sw = FR.find ? frSwapTo(FR.find) : [];
    return '<div class="k">Swap to</div>' + (FR.find && !sw.length ? '<select id="frpr" disabled style="'+FR_SELCSS+'"><option>no swap is possible for this kind</option></select>' : frListHTML("frpr", sw)) + go;
  }
  if (T == "names")
    return '<div class="k">New text</div><input type="text" id="frnew" value="'+esc(FR.repl||"")+'" style="'+FR_SELCSS+'"'+((FR.nmode||"has")=="not"?" disabled":"")+'>' + go;
  if (T == "plugin") return "";                                        // the Replace: block sits above the hit list (frPlDraw)
  return '<div class="k">Replace with</div>' + frPickerHTML("frpr", T) + go;
}
function frRepFill(){                                                 // (re)build the Replace panel and wire it
  const $ = id=>document.getElementById(id), P = $("frrp"); if (!P) return;
  P.style.display = FR.repOpen ? "block" : "none";
  P.innerHTML = frRepHTML();
  const setSel = (id, v)=>{ const e = $(id); if (e && v) e.value = v; };
  setSel("frpr", FR.repl);
  const pr = $("frpr"); if (pr) pr.onchange = ()=>{ FR.repl = pr.value; frDraw(); };
  const nw = $("frnew"); if (nw) nw.oninput = ()=>{ FR.repl = nw.value; FR.replT = true; frDraw(); };
  const go = $("frgo"); if (go) go.onclick = frApply;
  frBndRepWire();
}
function frRender(){                                                  // the whole popup, from the state in FR
  const nSel = (FR.uids && FR.uids.length) || 0, npg = (D.pages||[]).length;
  const fsel = (id, opts, cur, off)=>'<select id="'+id+'"'+(off?" disabled":"")+' style="min-width:0;max-width:100%">'+opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur)==String(o[0])?" selected":"")+'>'+esc(o[1])+'</option>').join("")+'</select>';
  const lab = (f, id, text, inner)=>'<div id="'+id+'" data-fl="'+f+'" style="display:flex;flex-direction:column;gap:2px;min-width:0'+(frFilterOn(f)?"":";opacity:.4")+'"><span class="k" style="margin:0">'+text+'</span>'+inner+'</div>';
  const off = f=>!frFilterOn(f);
  document.getElementById("mbox").innerHTML = '<h2>Find &amp; replace</h2>'
    + '<div class="k">Type</div>' + fsel("frtype", FR_TYPES, FR.type)
    + '<div class="k">What</div><div id="frwhatbox">' + frWhatHTML() + '</div>'
    + '<div class="k">Filters</div>' + (frIsBnd() ? frBndFilters(fsel) : '<div id="frfilters" style="display:grid;grid-template-columns:1fr 1fr 1fr 1.6fr;gap:8px;align-items:start">'
    + lab("page", "frlpg", "Page", fsel("frfp", [[-1,"all pages"]].concat(Array.from({length:npg},(_,j)=>[j, pageName(j)])), FR.fpage, off("page")))
    + lab("color", "frlcol", "Loopy Color", fsel("frfc", [["","any"]].concat((RT.colors||[]).map(c=>[String(c.id), c.name])), FR.fcol, off("color")))
    + lab("kind", "frlkind", "Widget kind", fsel("frfw", [["","any"]].concat(frWidgetKinds()), FR.fwk, off("kind")))
    + lab("name", "frlname", "Name", '<div style="display:flex;gap:4px;min-width:0">' + fsel("frfm", FR_NAMEMODES, FR.fnm, off("name"))
        + '<input type="text" id="frfn" value="'+esc(FR.fnt||"")+'"'+(off("name")?" disabled":"")+' style="min-width:0;flex:1;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px"></div>')
    + '</div>')
    + (FR.type == "bindings" ? "" : '<div class="k">Where</div>'
    + '<label><input type="radio" name="frscope" value="project" '+(FR.scope=="project"?"checked":"")+'> whole project ('+Object.keys(BYUID).length+' widgets and clips loaded)</label><br>'
    + '<label style="'+(nSel?"":"opacity:.45")+'"><input type="radio" name="frscope" value="sel" '+(FR.scope=="sel"?"checked":"")+(nSel?"":" disabled")+'> only the '+nSel+' selected widget(s)</label>')
    + '<div class="row" style="justify-content:flex-start"><button class="tb primary" id="frfind">Find</button></div>'
    + '<div id="frprev" style="margin-top:8px"></div>'
    + '<div class="row"><button class="tb" id="frclose">Close</button><button class="tb" id="frselect" title="Select the widgets of the ticked rows, on every page">Select ticked</button><button class="tb" id="frrepl"'
    + ((FR.type == "action" || FR.type == "gesture") ? ' disabled title="Action and Gesture only find; use Select ticked"' : FR.type == "plugin" ? ' style="display:none"' : '') + '>Replace…</button></div>'
    + '<div id="frrp" style="display:'+(FR.repOpen?"block":"none")+';border-top:1px solid #2a2a33;margin-top:8px;padding-top:6px"></div>';
  const $ = id=>document.getElementById(id);
  const setSel = (id, v)=>{ const e = $(id); if (e && v) e.value = v; };
  setSel("frwhat", FR.find);
  $("frtype").onchange = ()=>{ FR.type = $("frtype").value; FR.find = ""; FR.repl = ""; FR.replT = false; FR.rows = []; FR.tick = new Set(); FR.fkind = "all"; FR.pmode = "self"; FR.pmap = {}; FR.mowner = ""; FR.mskip = new Set(); frBndReset(true);
    FR.repOpen = FR.repOpen && !(FR.type == "action" || FR.type == "gesture"); frRender(); frDraw(); };
  const filt = (id, key, num)=>{ const e = $(id); if (e) e.onchange = e.oninput = ()=>{ FR[key] = num ? +e.value : e.value; if (FR.find) frFind(); }; };
  filt("frfp", "fpage", true); filt("frfc", "fcol"); filt("frfw", "fwk"); filt("frfm", "fnm"); filt("frfn", "fnt");
  frBndWire();
  const wh = $("frwhat"); if (wh) wh.onchange = ()=>{ FR.find = wh.value; FR.repl = ""; FR.replT = false; FR.pmap = {}; FR.mowner = ""; FR.mskip = new Set();
    if (frIsBnd()){ frBndReset(false); frRender(); frFind(); } else { frRepFill(); frFind(); } };
  const nm = $("frnmode"); if (nm) nm.onchange = ()=>{ FR.nmode = nm.value; frRepFill(); if (FR.find) frFind(); else frDraw(); };
  const nt = $("frntext"); if (nt) nt.oninput = ()=>{ FR.find = nt.value; frFind(); };
  $("frfind").onclick = frFind;
  $("frselect").onclick = frSelectTicked;
  $("frrepl").onclick = ()=>{ FR.repOpen = !FR.repOpen; $("frrp").style.display = FR.repOpen ? "block" : "none"; frDraw(); };
  document.getElementById("mbox").querySelectorAll("[name=frscope]").forEach(r=>r.onchange=()=>{ FR.scope = r.value; if (FR.find) frFind(); });
  $("frclose").onclick = closeModal;
  frRepFill();
}
function frOpen(uids){
  const keep = !(uids && uids.length) && FR_LAST && FR_LAST.sig === snap();      // opened again with nothing changed in the project: show the last search
  FR = keep ? FR_LAST : {type:"targets", find:"", repl:"", replT:false, nmode:"has", pway:"target", scope:(uids && uids.length) ? "sel" : "project", uids:uids||null, rows:[], tick:new Set(),
    fkind:"all", fpage:-1, fcol:"", fwk:"", fnm:"is", fnt:"", repOpen:false, sig:snap()};
  if (!keep) frBndReset(true);
  FR_LAST = FR;
  const box = document.getElementById("mbox"); if (box && box.style) box.style.width = "min(860px,94vw)";
  frRender();
  document.getElementById("modal").style.display = "flex";
  frDraw();
}
const _frCloseModal = closeModal;
closeModal = function(){ const b = document.getElementById("mbox"); if (b && b.style) b.style.width = ""; return _frCloseModal.apply(this, arguments); };
/* ---- widget kind swap: E.edits[uid].kind / .style -> payload.retype (the writer rebuilds the row from the new kind's keys; lp_core.retype_raw) ---- */
function frRetypeSpec(uid){                                           // {to, style?} when the widget's kind or slider style now differs from the file, else null; a clip: {to:"track", loop}
  const b = BYUID[uid], e = E.edits[uid];
  if (b && e && !e.deleted && b.kind == "track"){ if (e.loop === undefined || e.loop === null) return null; const lp = e.loop !== false; return lp === (b.loop !== false) ? null : {to:"track", loop:lp}; }
  if (!b || !e || e.deleted || e.kind === undefined || e.kind === null) return null;
  const st = e.kind == "slider" ? (e.style || b.style || "fader") : null;
  if (e.kind === b.kind && (e.kind != "slider" || st === (b.style || "fader"))) return null;
  return e.kind == "slider" ? {to:"slider", style:st} : {to:e.kind};
}
function frRetypePayload(){ const out = {}; for (const uid in E.edits){ const sp = frRetypeSpec(uid); if (sp) out[uid] = sp; } return out; }
function frSwapWords(b, sp){                                         // "swapped Audio loop → Audio one-shot" for the Changes list
  if (sp.to == "track") return "swapped " + frKW(frKK(b)) + " → " + frKW(frKK(Object.assign({}, b, {loop:sp.loop})));
  return "swapped " + frKW(b.kind == "slider" ? frKK(b) : b.kind) + " → " + frKW(sp.to == "slider" ? "slider:" + sp.style : sp.to);
}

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
  FR.bctl = new Set(); FR.btg = ""; FR.bkind = ""; FR.blast = null; FR.mch = ""; FR.mkind = ""; FR.mnum = "";
  if (all){ FR.rch = ""; FR.rnum = ""; FR.rmode = "set"; FR.rkind = ""; FR.rdest = ""; }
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
  const id = m[1], o = MO[id];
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
function frBndRows(dev){                                              // one row per controller binding (dev = one controller, "" = all)
  const out = [];
  HW.forEach(b=>{ if (dev && b.device !== dev) return;
    const t = frBndCur(b), p = frTrigParse(t); if (!p) return;
    const subs = (b.acts || []).map(a=>String(hwCurSubj(b, a.j) == null ? "" : hwCurSubj(b, a.j)));
    const tgs = []; subs.forEach(sj=>sj.split(",").forEach(x=>{ const g = frTgOf(x); if (g && !tgs.some(y=>y.k == g.k)) tgs.push(g); }));
    const ids = []; (b.acts || []).forEach(a=>{ if (a.id && ids.indexOf(a.id) < 0) ids.push(a.id); });
    out.push({hw:true, bnd:true, key:hwBaseKey(b), b:b, prof:b.prof, dev:b.dev, device:b.device, i:b.i, p:p, trig:t, ctl:frCtlOf(b, p), tgs:tgs,
      subj:subs.filter(x=>x).join(", "), act:ids.join(", "), old:"", tok:""}); });
  return out;
}
function frBndDevices(){                                              // the controllers that have bindings in this project: [[device, name]]
  const seen = [], out = []; HW.forEach(b=>{ if (seen.indexOf(b.device) < 0 && frTrigParse(b.trig)){ seen.push(b.device); out.push([b.device, frCtlLabel(b.device)]); } });
  return out.sort((a, b)=>String(a[1]).toLowerCase() < String(b[1]).toLowerCase() ? -1 : 1);
}
function frBndCtls(){                                                 // the controls of the picked controller that have a binding: [{key, name}] in the controller's own order
  const m = {}; frBndRows(FR.find).forEach(r=>{ if (!m[r.ctl.key]) m[r.ctl.key] = r.ctl; });
  return Object.keys(m).map(k=>m[k]).sort((a, b)=>a.ord - b.ord || (String(a.name).toLowerCase() < String(b.name).toLowerCase() ? -1 : 1));
}
function frBndTargets(){                                              // [[key, name, group]] of what the picked controller's bindings drive
  const m = {}; frBndRows(FR.find).forEach(r=>r.tgs.forEach(t=>{ m[t.k] = t; }));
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
function frEpName(subj){
  const m = (RT.midiOut || []).find(x=>x.subj == subj); let n = m ? m.name : (ACT.names || {})[subj];
  if (!n){ const s = String(subj).match(/^[A-Za-z]+:[^:]*::(.*)$/); n = s ? s[1] : String(subj); }
  return String(n).replace(/^MIDI out:\s*/, "");
}
function frMidMsg(params){                                            // {kind, ch, num, m} of a Send MIDI message, or null when it is a custom message
  const p = params || {}; if (p["Message Is Custom"] === true || !p.Message) return null;
  const m = midiDecode(String(p.Message));
  return {kind:m.t == 9 || m.t == 8 ? "note" : m.t == 11 ? "cc" : m.t == 12 ? "pc" : "", ch:m.ch, num:m.d1, m:m};
}
function frMidRows(){
  const out = [];
  frEach((uid, it, bi, ai, b, a)=>{ if (a.act !== "Send MIDI") return;
    const r = frARow(uid, bi, ai, b, a); r.mid = true; r.dir = "send"; r.dest = r.old; r.msg = frMidMsg(a.p); r.tok = r.old; out.push(r); });
  HW.forEach(b=>(b.acts || []).forEach(a=>{ if (a.id !== "Send MIDI") return;
    const cur = String(hwCurSubj(b, a.j) == null ? "" : hwCurSubj(b, a.j));
    out.push({hw:true, mid:true, dir:"send", fixed:true, key:hwBaseKey(b) + "\u0000" + a.j, prof:b.prof, dev:b.dev, device:b.device, i:b.i, j:a.j, trig:hwTrig(b.trig), act:"Send MIDI",
      old:cur, dest:cur, msg:frMidMsg(a.params), tok:cur, ctl:{name:frCtlLabel(b.device)}}); }));
  frBndRows("").forEach(r=>{ r.mid = true; r.dir = "recv"; out.push(r); });
  return out;
}
function frMidWhat(){                                                 // [[value, name, group]]: the destinations the actions send to, the controllers that send in
  const out = [], seen = {};
  frMidRows().forEach(r=>{ if (r.dir == "send" && r.dest && !seen["o:" + r.dest]){ seen["o:" + r.dest] = 1; out.push(["o:" + r.dest, frEpName(r.dest), "Destinations (send)"]); } });
  const dv = frBndDevices().map(d=>["s:" + d[0], d[1], "Sources (receive)"]);
  return out.sort((a, b)=>String(a[1]).toLowerCase() < String(b[1]).toLowerCase() ? -1 : 1).concat(dv);
}
function frMidSide(r){
  if (FR.find.indexOf("o:") == 0) return r.dir == "send" && r.dest == FR.find.slice(2);
  if (FR.find.indexOf("s:") == 0) return r.dir == "recv" && r.device == FR.find.slice(2);
  return false;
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
  if (FR.bkind && r.p.kind !== FR.bkind) return false;
  return true;
}
/* the plan of a Replace: what every ticked row becomes, and whether it may run */
function frBndPlan(){
  const out = {by:{}, n:0, bad:0, clash:"", skipped:0, ok:false};
  if (!frIsBnd() || !FR.rows.length) return out;
  const isB = FR.type == "bindings", ch = FR.rch ? +FR.rch : 0, kind = isB ? (FR.rkind || "") : "", dest = !isB ? (FR.rdest || "") : "";
  const raw = String(FR.rnum == null ? "" : FR.rnum).trim(), nv = raw === "" || isNaN(parseInt(raw, 10)) ? null : parseInt(raw, 10), add = FR.rmode == "add";
  const anyField = !!(ch || kind || dest || nv !== null);
  const final = {};                                                   // file -> [trigger of every binding after the replace]
  const recv = [], shown = new Set(frShown().map(x=>x.i));            // only rows the filters let through are replaced
  FR.rows.forEach((r, i)=>{ if (!FR.tick.has(i) || !shown.has(i)) return;
    if (r.bnd){                                                       // a controller binding (Controller bindings type, or the receive side of MIDI)
      const np = Object.assign({}, r.p); let touched = false;
      if (ch && ch !== np.ch){ np.ch = ch; touched = true; }
      if (nv !== null){ const n = add ? np.num + nv : nv; if (n !== np.num){ np.num = n; touched = true; } }
      if (kind && kind !== np.kind){ np.kind = kind; np.off = false; touched = true; }
      if (!touched) return;
      if (np.num < 0 || np.num > 127){ out.bad++; out.by[i] = {bad:"out of range", msg:frMsgWords(r.p)}; return; }
      const nt = frTrigBuild(np);
      if (nt === r.trig) return;
      out.by[i] = {trig:nt, msg:frMsgWords(np), kind:"bnd"}; recv.push(r); out.n++;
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
    FR.rows.forEach((r, i)=>{ const o = out.by[i]; if (!o || o.kind != "bnd") return; const f = frBndFileKey(r), L = final[f];
      L.splice(L.indexOf(r.trig), 1, o.trig); });                     // the row's trigger now reads as its new one
    recv.forEach(r=>{ if (out.clash) return; const f = frBndFileKey(r), o = out.by[FR.rows.indexOf(r)];
      if (final[f].filter(t=>t === o.trig).length > 1) out.clash = frCtlLabel(r.device) + " · " + r.prof + ": " + o.msg; });
  }
  out.ok = anyField && out.n > 0 && !out.bad && !out.clash;
  return out;
}
function frBndFileKey(r){ return r.prof + "\u0000" + r.dev; }
function frBndRepHTML(go){                                            // the Replace panel of the two types
  const sel = (id, opts, cur)=>'<select id="'+id+'" style="'+FR_SELCSS+'">'+opts.map(o=>'<option value="'+esc(o[0])+'"'+(String(cur) == String(o[0]) ? " selected" : "")+'>'+esc(o[1])+'</option>').join("")+'</select>';
  const chs = [["", "- unchanged -"]].concat(Array.from({length:16}, (_, j)=>[String(j + 1), String(j + 1)]));
  let h = '<div class="k">MIDI channel</div>' + sel("frrch", chs, FR.rch)
    + '<div class="k">Number</div><div style="display:flex;gap:4px">' + sel("frrmode", [["set", "set to"], ["add", "move by"]], FR.rmode)
    + '<input type="number" id="frrnum" value="'+esc(FR.rnum || "")+'" style="'+FR_SELCSS+'"></div>';
  if (FR.type == "bindings") h += '<div class="k">Message kind</div>' + sel("frrkind", [["", "- unchanged -"]].concat(FR_BKINDS), FR.rkind);
  else h += '<div class="k">Destination</div>' + sel("frrdest", [["", "- unchanged -"]].concat((RT.midiOut || []).map(m=>[m.subj, frEpName(m.subj)])), FR.rdest);
  return h + go;
}
function frBndRepWire(){
  if (!frIsBnd()) return;
  const $ = id=>document.getElementById(id);
  [["frrch", "rch"], ["frrmode", "rmode"], ["frrnum", "rnum"], ["frrkind", "rkind"], ["frrdest", "rdest"]].forEach(x=>{ const e = $(x[0]); if (e) e.onchange = e.oninput = ()=>{ FR[x[1]] = e.value; frDraw(); }; });
}
function frBndFilters(fsel){                                          // the filter block of the two types
  const lab = (t, inner)=>'<div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="k" style="margin:0">'+t+'</span>'+inner+'</div>';
  const kinds = [["", "any"]].concat(FR_BKINDS);
  if (FR.type == "midi"){
    return '<div id="frfilters" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;align-items:start">'
      + lab("Channel", fsel("frfmc", [["", "any"]].concat(Array.from({length:16}, (_, j)=>[String(j + 1), String(j + 1)])), FR.mch))
      + lab("Message kind", fsel("frfmk", kinds, FR.mkind))
      + lab("Number", '<input type="number" id="frfmn" value="'+esc(FR.mnum || "")+'" style="min-width:0;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px">') + '</div>';
  }
  const tg = frBndTargets(), grps = []; tg.forEach(t=>{ if (grps.indexOf(t[2]) < 0) grps.push(t[2]); });
  const tsel = '<select id="frfbt" style="min-width:0;max-width:100%"><option value="">any</option>'
    + grps.map(g=>'<optgroup label="'+esc(g)+'">'+tg.filter(t=>t[2] == g).map(t=>'<option value="'+esc(t[0])+'"'+(FR.btg == t[0] ? " selected" : "")+'>'+esc(t[1])+'</option>').join("")+'</optgroup>').join("") + '</select>';
  const L = FR.find ? frBndCtls() : [];
  return '<div id="frfilters" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:start">'
    + lab("Target (Color, instrument, effect)", tsel) + lab("Message kind", fsel("frfbk", kinds, FR.bkind)) + '</div>'
    + '<div class="row" style="justify-content:flex-start;gap:6px;margin-top:6px"><span class="k" style="margin:0">Controls</span>'
    + '<button type="button" class="tb tbs" id="frcall">Tick all</button><button type="button" class="tb tbs" id="frcnone">Clear</button></div>'
    + '<div id="frbctl" style="max-height:110px;overflow:auto;border:1px solid #2a2a33;border-radius:6px;padding:3px;columns:2">'
    + L.map((c, i)=>'<label style="display:block;break-inside:avoid"><input type="checkbox" data-frc="'+i+'"'+(FR.bctl.has(c.key) ? " checked" : "")+'> '+esc(c.name)+'</label>').join("") + '</div>';
}
function frBndWire(){
  if (!frIsBnd()) return;
  const $ = id=>document.getElementById(id);
  [["frfbt", "btg"], ["frfbk", "bkind"], ["frfmc", "mch"], ["frfmk", "mkind"], ["frfmn", "mnum"]].forEach(x=>{ const e = $(x[0]); if (e) e.onchange = e.oninput = ()=>{ FR[x[1]] = e.value; if (FR.find) frFind(); }; });
  document.getElementById("mbox").querySelectorAll("[data-frc]").forEach(c=>{ c.onclick = ev=>frBndTickCtl(+c.dataset.frc, c.checked, !!(ev && ev.shiftKey)); });
  const all = $("frcall"), none = $("frcnone");
  if (all) all.onclick = ()=>{ frBndCtls().forEach(c=>FR.bctl.add(c.key)); frRender(); if (FR.find) frFind(); };
  if (none) none.onclick = ()=>{ FR.bctl = new Set(); FR.blast = null; frRender(); if (FR.find) frFind(); };
}
function frBndDraw(pl){                                               // the hit list of the two types
  const box = document.getElementById("frprev"), SH = frShown(), plan = frBndPlan(), isM = FR.type == "midi";
  const nB = FR.rows.filter(r=>r.bnd).length, nS = FR.rows.length - nB;
  const td = (x, st)=>'<td style="padding:3px'+(st || "")+'">'+x+'</td>';
  let h = pl + '<div class="hint">' + (isM ? '<b>' + nS + ' action(s)</b> that send MIDI and <b>' + nB + ' binding(s)</b> that receive it' : '<b>' + nB + ' binding(s)</b>') + '</div>'
    + '<div class="row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:4px 0"><button type="button" class="tb tbs" id="frsa">Select all shown</button><button type="button" class="tb tbs" id="frsn">Select none shown</button>'
    + '<span id="frnt" style="color:var(--dim)"></span></div>';
  if (!SH.length) h += '<div class="warn">The filters hide all '+FR.rows.length+' hit(s). <button type="button" class="tb tbs" id="frclr">Clear filters</button></div>';
  if (plan.clash) h += '<div class="warn">Two bindings would end up on the same message: ' + esc(plan.clash) + '</div>';
  else if (plan.bad) h += '<div class="warn">' + plan.bad + ' ticked row(s) would get a number outside 0 to 127</div>';
  h += '<div style="max-height:32vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  SH.forEach(({r, i})=>{ const o = plan.by[i], show = FR.repOpen && o;
    let name, where, msg, tgt, act, nw = "";
    if (r.bnd){ name = (isM ? frCtlLabel(r.device) + " · " : "") + r.ctl.name; where = r.prof; msg = frMsgWords(r.p); tgt = hwName(r.subj); act = r.act;
      if (show) nw = o.bad ? o.bad : o.msg; }
    else { const it = r.hw ? null : itemByUid(r.uid); name = r.hw ? frCtlLabel(r.device) + " · " + r.prof : frWName(r, it); where = r.hw ? "binding" : (it ? pageName(it.page) : ""); msg = r.msg && r.msg.kind ? frMsgWords({kind:r.msg.kind, ch:r.msg.ch, num:r.msg.num, q:"", off:false}) : "custom message";
      tgt = "to " + frEpName(r.dest); act = r.act; if (show) nw = (o.msg || msg) + (o.dest ? " · to " + frEpName(o.dest) : ""); }
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i) ? "checked" : "")+'></td>'
      + td(esc(name)) + td(esc(where)) + td(esc(msg)) + (show ? td('→ ' + esc(nw), o.bad ? ";color:#f88" : ";color:#9cf") : td("")) + td(esc(tgt)) + td(esc(act), ";color:var(--dim)") + '</tr>'; });
  h += '</table></div>';
  box.innerHTML = h;
  const fc = document.getElementById("frclr");
  if (fc) fc.onclick = ()=>{ frBndReset(false); frRender(); frFind(); };
  const sa = document.getElementById("frsa"), sn = document.getElementById("frsn");
  if (sa) sa.onclick = ()=>{ frShown().forEach(x=>FR.tick.add(x.i)); frDraw(); };
  if (sn) sn.onclick = ()=>{ frShown().forEach(x=>FR.tick.delete(x.i)); frDraw(); };
  box.querySelectorAll("[data-fr]").forEach(c=>c.onchange = ()=>{ const i = +c.dataset.fr; if (c.checked) FR.tick.add(i); else FR.tick.delete(i); frDraw(); });
  frCount();
}
function frBndStage(r, nt){                                           // stage (or take back) one binding's new trigger; the caller is inside commit()
  const b = r.b, k = frBndKey(b); E.hwd = E.hwd || {}; E.hw = E.hw || {};
  if (nt === b.trig){ delete E.hwd[k]; delete E.hw[k]; return; }
  const op = frTrigParse(b.trig), np = frTrigParse(nt), name = frCtlLabel(b.device) + " · " + r.prof + " · " + r.ctl.name;
  E.hwd[k] = {retrig:true, key:k, prof:b.prof, dev:b.dev, i:b.i, ntrig:nt, otrig:b.trig, dname:frCtlLabel(b.device), label:name + ": " + frMsgWords(op) + " → " + frMsgWords(np)};
}
function frBndApply(){
  const plan = frBndPlan(); if (!plan.ok) return;
  const rows = FR.rows.map((r, i)=>[r, i]).filter(x=>plan.by[x[1]] && !plan.by[x[1]].bad);
  const per = {}; let nB = 0, nS = 0;
  commit(()=>{ E.drafts = E.drafts || {}; E.hwd = E.hwd || {};
    rows.forEach(([r, i])=>{ const o = plan.by[i];
      if (o.kind == "bnd"){ frBndStage(r, o.trig); nB++; return; }
      nS++;
      if (r.hw){ if (o.dest){ const k = r.key; E.hwd[k] = {key:k, prof:r.prof, dev:r.dev, i:r.i, j:r.j, subj:o.dest, trig:r.trig, device:r.device, act:r.act, old:r.old}; } return; }
      (per[r.uid] = per[r.uid] || []).push([r, o]); });
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(([r, o])=>{ const B = L[r.bi], a = B && B.a && B.a[r.ai]; if (!a) return;
        if (o.dest) a.subj = o.dest;
        if (o.m){ a.p = Object.assign({}, a.p || {}); a.p.Message = midiEncode(o.m); a.p["Message Is Custom"] = false;
          a.midi = [MIDI_T[o.m.t] || "?", String(o.m.ch), String(o.m.d1), o.m.d2 === null || o.m.t == 12 ? "" : String(o.m.d2)]; } });
      E.drafts[uid] = L; }); });
  const parts = []; if (nB) parts.push(nB + " controller binding(s)"); if (nS) parts.push(nS + " Send MIDI action(s)");
  toast("Replaced " + parts.join(" and "), (nB ? "The bindings keep their actions; only their message changes. " : "") + (plan.skipped ? plan.skipped + " custom message(s) kept their channel and number. " : "")
    + "Saved as drafts. Apply them (\"Apply all drafts\"), then save. One Ctrl+Z undoes it.");
  closeModal();
}
