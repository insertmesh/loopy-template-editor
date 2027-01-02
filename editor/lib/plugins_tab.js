/* ---- 15_plugin_browser: the Plugins tab (data: window.LP_PLUGINS from lib\plugin_lib.py page_data) ----
   Design: 03_mockup\editor_v08_2_plugins.html (approved 2026-12-07). Every change is a mixer draft in E.mx
   (the 06.2 store) made inside ONE commit() per user action = one undo step; a batch also records
   E.mx.batches[i] = {label, uids} so the Changes list shows it as one grouped row. The one save
   (lib\lp_push05.py) writes it. Nothing here writes a file; Refresh library writes only the library files in app\plugins\. */
/* TE-148: a plugin in the Archive stays known (names, parameters, what the project uses) but is not offered for a new instance.
   The one filter for every place that offers plugins. t = "fx" / "inst" / "midi" or the object type; capitals ignored. */
function teArchived(t, ident){
  const norm = s => String(s == null ? "" : s).replace(/^AudioUnit\./i, "").replace(/^built-in /i, "").toLowerCase(), n = norm(ident);
  const type = {Effect:"fx", PluginAudioSource:"inst", PluginMIDISource:"midi"}[t] || t;
  return !!n && ((window.LP_PLUGINS || {}).entries || []).some(e => e.archived && e.type === type && norm(e.identifier) === n);
}
function teArchivedId(id){   // the same for one instance in the project
  const o = mo(id) || MO[id]; if (!o) return false;
  const u = ((window.LP_PLUGINS || {}).used || {})[o.copyOf || o.dupOf || id];
  return teArchived(o.t, o.comp || (u && u.identifier));
}
(function(){
  let PL = window.LP_PLUGINS;
  const anchor = document.getElementById("apply");
  if (!PL || !anchor) return;
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const SL = k => k === "pre" ? "pre-fader" : "post-fader";
  const TYI = {fx: "🎛", inst: "🎹", midi: "🎼"}, TYN = {fx: "Effect", inst: "Instrument", midi: "MIDI plugin"};
  let V = {view: "chains", type: "all", q: "", qc: "", sel: null, ms: {kind: null, keys: []}, add: {strip: null, slot: "post", pos: null, mode: "new", src: null},
           inst: {colour: null}, midi: {kind: "plugin", target: null}, batch: {key: null, mode: "copies", src: null, slot: "post", where: "end"}, msg: null,
           neu: null, drafts: {}, fresh: {}, show: null};   // neu = the New Plugin panel; drafts = typed, not saved, by library key

  /* ---------- data helpers ---------- */
  const byKey = () => { const m = {}; PL.entries.forEach(e => m[e.key] = e); return m; };
  let LIB = byKey();
  const makerOf = e => (PL.makers || {})[e.code] || e.maker || "";
  function keyOf(fid){                       // library key of an effect instance (existing or new)
    const x = (E.mx || {}).add || {};
    let o = x[fid], n = 0;
    while (o && o.copyOf && n++ < 20){ if (o.lib) break; if (x[o.copyOf]) o = x[o.copyOf]; else return (PL.used[o.copyOf] || {}).key || null; }
    if (o && o.dupOf && !o.lib && !o.copyOf) return (PL.used[o.dupOf] || {}).key || null;   // a copy of a strip of the file
    if (o) return o.lib || null;
    const q = ((E.mx || {}).p || {})[fid]; if (q && q.lib) return q.lib;   // replaced by a library plugin, not saved yet
    return (PL.used[fid] || {}).key || null;
  }
  const audioStrips = () => mxOrder().filter(id => { const o = mo(id); return o && AUDIO_T.includes(o.t); });
  const isNewStrip = id => !!(((E.mx || {}).add || {})[id]);
  function swatch(id){
    const o = mo(id); if (!o) return "";
    if (o.t === "Group") return `<span class="plsw" style="background:${h(o.color || "#888")}" title="Color from the file: ${h(o.color || "")}"></span>`;
    const cols = (o.targets || []).map(g => mo(g)).filter(g => g && g.t === "Group");
    if (cols.length) return cols.map(g => `<span class="plsw" style="background:${h(g.color || "#888")}" title="Plays into ${h(mxName((o.targets||[])[cols.indexOf(g)]))}"></span>`).join("");
    return `<span class="plsw none" title="${h(TNAME[o.t] || o.t)}"></span>`;
  }
  const sname = id => swatch(id) + h(mxName(id));
  function instancesOfKey(key){ return allFx().filter(f => keyOf(f) === key); }
  /* ---------- what the open file uses, per library entry (any plugin, any place) ----------
     Every plugin instance sits in allFx() (effects on any strip: inputs, colours, buses, instruments, master) or is an
     instrument / MIDI-plugin strip in mxOrder(). A library entry is one saved state of one plugin, so the same plugin can have
     several entries. Usage is therefore reported in three levels: this very entry (same state), the same plugin (type + AU
     identifier) with other settings, and the same-named plugin as another AU type (aufx effect / aumu instrument / aumi MIDI). */
  const pluginIds = () => allFx().concat(mxOrder().filter(id => ["PluginAudioSource", "PluginMIDISource"].includes((mo(id) || {}).t)));
  function identOf(id){                       // {type, identifier} of one instance, following copies back to their source
    const x = (E.mx || {}).add || {}; let o = x[id], n = 0;
    while (o && !o.lib && o.copyOf && n++ < 20){ if (x[o.copyOf]) o = x[o.copyOf]; else return PL.used[o.copyOf] || null; }
    if (o && o.dupOf && !o.lib && !o.copyOf) return PL.used[o.dupOf] || null;
    if (o) return o.lib && LIB[o.lib] ? LIB[o.lib] : null;
    const q = ((E.mx || {}).p || {})[id]; if (q && q.lib && LIB[q.lib]) return LIB[q.lib];
    return PL.used[id] || null;
  }
  const auType = ident => { const p = String(ident || "").replace(/^AudioUnit\./, "").split(":"); return p.length === 3 ? p[1] : ""; };
  const auCore = ident => { const p = String(ident || "").replace(/^AudioUnit\./, "").split(":"); return p.length === 3 ? p[0] + ":" + p[2] : String(ident || ""); };
  function refOf(f){ const o = mo(f) || {};
    if (o.t === "PluginAudioSource") return `<span class="plref">${sname(f)}</span>`;
    if (o.t === "PluginMIDISource") return `<span class="plref">🎼 ${h(mxName(f))}</span>`;
    return `<span class="plref">${h(fxName(f) + letter(f))}: ${fxOwners(f).map(([s]) => sname(s)).join(" ")}</span>`; }
  function usageOf(e){
    const all = pluginIds().map(f => ({f, id: identOf(f), key: keyOf(f)})).filter(x => x.id);
    const exact = all.filter(x => x.key === e.key);
    const same = all.filter(x => x.key !== e.key && x.id.type === e.type && x.id.identifier === e.identifier);
    const other = all.filter(x => !(x.id.type === e.type && x.id.identifier === e.identifier) && auCore(x.id.identifier) === auCore(e.identifier) && auCore(e.identifier).includes(":"));
    return {exact: exact.map(x => x.f), same: same.map(x => x.f), other: other.map(x => x)}; }
  const kindOf = t => TYN[t] || t;
  function usageCell(e){ const u = usageOf(e);
    if (u.exact.length) return u.exact.map(refOf).join(" ");
    const lines = [];
    if (u.same.length) lines.push(`<span class="mut">used with other settings:</span> ${u.same.map(refOf).join(" ")}`);
    if (u.other.length){ const kinds = [...new Set(u.other.map(x => kindOf(x.id.type) + " (" + (auType(x.id.identifier) || "built-in") + ")"))];
      lines.push(`<span class="mut">not used as ${h(kindOf(e.type))}${auType(e.identifier) ? " (" + h(auType(e.identifier)) + ")" : ""}; used as ${h(kinds.join(", "))}:</span> ${u.other.map(x => refOf(x.f)).join(" ")}`); }
    return lines.length ? lines.join("<br>") : `<span class="mut">not used</span>`; }
  function letter(fid){ return fxLetter(fid); }
  function chainOf(id, slot){ const o = mo(id); return o && Array.isArray(o[slot]) ? o[slot] : null; }
  const isOrig = fid => !!MO[fid];

  /* ---------- raw edits (always called inside ONE commit) ---------- */
  function putList(strip, slot, L){ mxPut(strip, {[slot]: L}); }
  function newFxFromKey(key){ const e = LIB[key];
    return mxNew({t: "Effect", name: e ? e.name : key, label: "", comp: e ? (e.identifier || e.name) : key, builtin: !!(e && e.form === "builtin"), hidden: true, on: true, params: {}, lib: key}); }
  function newFxCopy(src){ const f = mo(src) || {};
    return mxNew({t: "Effect", name: f.name, comp: f.comp, builtin: f.builtin, hidden: true, on: f.on !== false, params: Object.assign({}, f.params || {}), copyOf: src}); }
  function insertAt(strip, slot, fid, pos){ const L = (chainOf(strip, slot) || []).slice(); const i = pos == null ? L.length : Math.max(0, Math.min(pos, L.length)); L.splice(i, 0, fid); putList(strip, slot, L); }
  function dropIfOrphan(fid){
    if (fxOwners(fid).length) return;
    const x = mxE();
    if (isOrig(fid)) x.del[fid] = true;          // the row goes too (the writer refuses dead rows)
    else delete x.add[fid];
  }
  function removeAt(strip, slot, fid){ putList(strip, slot, chainOf(strip, slot).filter(f => f != fid)); dropIfOrphan(fid); }
  function batch(label, uids){ const x = mxE(); x.batches = x.batches || []; x.batches.push({label, uids: [...new Set(uids.map(String))]}); }

  /* ---------- user operations (one commit each) ---------- */
  function doAddFx(){
    const A = V.add, s = A.strip, key = V.sel && V.sel.key;
    if (!s || !chainOf(s, A.slot)) return say("Pick a strip and a slot first.");
    let fid, txt;
    if (A.mode === "share"){
      if (!A.src) return say("Pick the instance to share.");
      if ((chainOf(s, A.slot) || []).includes(A.src)) return say(fxName(A.src) + letter(A.src) + " is already in that list.");
      commit(() => { insertAt(s, A.slot, A.src, A.pos); }); fid = A.src; txt = "Shared " + fxName(fid) + letter(fid);
    } else if (A.mode === "copy"){
      if (!A.src) return say("Pick the instance to copy.");
      commit(() => { fid = newFxCopy(A.src); insertAt(s, A.slot, fid, A.pos); }); txt = "Independent copy of " + fxName(A.src) + letter(A.src);
    } else {
      commit(() => { fid = newFxFromKey(key); insertAt(s, A.slot, fid, A.pos); }); txt = "New " + fxName(fid);
    }
    toast(txt + " → " + mxName(s) + " (" + SL(A.slot) + ")", A.mode === "share" ? "Shared: on/off and every setting are the same on every strip; only the slot is per strip." : "Ctrl+Z = undo");
  }
  function doRemove(strip, slot, fid){
    const left = fxOwners(fid).length - 1;
    commit(() => removeAt(strip, slot, fid));
    toast("Removed " + fxName(fid) + " from " + mxName(strip), left > 0 ? "Still on " + left + " other strip(s) (shared instance)." : (isOrig(fid) ? "No strip uses it any more: its row is deleted when you save." : "Ctrl+Z = undo"));
  }
  function doMove(strip, slot, fid, d){ const L = chainOf(strip, slot).slice(), i = L.indexOf(fid), j = i + d; if (j < 0 || j >= L.length) return;
    commit(() => { L.splice(i, 1); L.splice(j, 0, fid); putList(strip, slot, L); }); }
  function doFlip(strip, slot, fid){ const to = slot === "pre" ? "post" : "pre";
    if ((chainOf(strip, to) || []).includes(fid)) return say(fxName(fid) + " is already " + SL(to) + " on " + mxName(strip) + ".");
    commit(() => { putList(strip, slot, chainOf(strip, slot).filter(f => f != fid)); insertAt(strip, to, fid, null); });
    toast(fxName(fid) + letter(fid) + " → " + SL(to) + " on " + mxName(strip), "Only this strip's slot changes; the instance is the same."); }
  function doUnshare(strip, slot, fid){ let nid;
    commit(() => { nid = newFxCopy(fid); putList(strip, slot, chainOf(strip, slot).map(f => f == fid ? nid : f)); });
    toast("Independent copy on " + mxName(strip), "Its own instance with a copy of the settings (and of its state file, if it has one)."); }
  function doAddInst(src){ // src = {lib} | {copyOf}
    const g = V.inst.colour; let id;
    const base = src.copyOf ? JSON.parse(JSON.stringify(MO[src.copyOf])) : {t: "PluginAudioSource", gain: 1, balance: 0, muted: false, solo: false, sends: [], inputGain: null, monitor: false, monitorThrough: [], outputs: [], inCfg: {}, muteAtInput: false, hidden: false, au: ""};
    const name = src.copyOf ? MO[src.copyOf].name : (LIB[src.lib] || {}).name;
    commit(() => {
      id = mxNew(Object.assign(base, {t: "PluginAudioSource", name, pre: [], post: [], sends: [], targets: g ? [g] : [], lib: src.lib, copyOf: src.copyOf, au: ""}));
      placeStrip(id, "PluginAudioSource");
    });
    toast("New instrument " + name + (g ? " → " + mxName(g) : ""), "A new AUv3 instance with its own id and its own copy of the plugin state.");
  }
  function doAddMidi(src){
    const D = V.midi; if (!D.target) return say("Pick what it drives: an instrument or a color.");
    let id; const name = src.copyOf ? MO[src.copyOf].name : (LIB[src.lib] || {}).name;
    commit(() => {
      const d = D.kind === "group" ? mxNew({t: "GroupMIDIDestination", group: D.target, target: "", ch: null, tch: null, enabled: true})
        : mxNew({t: "PluginMIDIDestination", group: null, targetId: D.target, target: (mo(D.target) || {}).au || "", targetName: mxStored(D.target), ch: null, tch: null, enabled: true});
      id = mxNew({t: "PluginMIDISource", name, gain: 1, muted: false, solo: false, dest: [d], hidden: false, au: "", lib: src.lib, copyOf: src.copyOf});
      placeStrip(id, "PluginMIDISource");
    });
    toast("New MIDI plugin " + name + " → " + mxName(D.target), "");
  }
  function placeStrip(id, t){ const L = mxOrderEdit(); let at = -1; L.forEach((x, i) => { if ((mo(x) || {}).t === t) at = i; });
    if (at < 0) L.forEach((x, i) => { if (MIDI_T_.includes((mo(x) || {}).t) && t === "PluginAudioSource") at = i; });
    L.splice(at + 1, 0, id); }

  /* ---------- multi-select (v04 mixer pattern): Ctrl = toggle, Shift = range, right-click = Select all … ---------- */
  const chipKey = (f, s, k) => f + "|" + s + "|" + k;
  function allChips(){ const o = []; audioStrips().forEach(s => ["pre", "post"].forEach(k => (chainOf(s, k) || []).forEach(f => o.push([f, s, k])))); return o; }
  function msFx(){ const live = new Set(allChips().map(c => chipKey(...c))); return V.ms.kind === "fx" ? V.ms.keys.filter(k => live.has(k)).map(k => k.split("|")) : []; }
  function chipClick(ev, f, s, k){
    const key = chipKey(f, s, k);
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey){
      if (V.ms.kind !== "fx"){ V.ms = {kind: "fx", keys: V.sel && V.sel.chip ? [V.sel.chip] : []}; }
      if (ev.shiftKey && V.ms.keys.length){ const vis = new Set(shownStrips()), all = allChips().filter(c => vis.has(c[1])).map(c => chipKey(...c)), a = all.indexOf(V.ms.keys[V.ms.keys.length - 1]), b = all.indexOf(key);
        all.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => { if (!V.ms.keys.includes(x)) V.ms.keys.push(x); }); }
      else V.ms.keys = V.ms.keys.includes(key) ? V.ms.keys.filter(x => x !== key) : V.ms.keys.concat([key]);
      V.sel = null;
    } else { V.ms = {kind: null, keys: []}; V.sel = {chip: key, fid: f, strip: s, slot: k}; }
    render();
  }
  function stripClick(ev, s){
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey){
      if (V.ms.kind !== "strips") V.ms = {kind: "strips", keys: []};
      if (ev.shiftKey && V.ms.keys.length){ const all = shownStrips(), a = all.indexOf(V.ms.keys[V.ms.keys.length - 1]), b = all.indexOf(s);
        all.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => { if (!V.ms.keys.includes(x)) V.ms.keys.push(x); }); }
      else V.ms.keys = V.ms.keys.includes(s) ? V.ms.keys.filter(x => x !== s) : V.ms.keys.concat([s]);
      V.sel = null;
    } else { V.ms = {kind: null, keys: []}; V.add.strip = s; V.add.slot = chainOf(s, "post") ? "post" : "pre"; V.add.pos = null; V.sel = {strip: s}; }
    render();
  }
  function selChips(pred, label){ V.ms = {kind: "fx", keys: allChips().filter(pred).map(c => chipKey(...c))}; V.sel = null; hideCtx(); render(); toast(label + ": " + V.ms.keys.length + " selected", ""); }
  function selStrips(pred, label){ V.ms = {kind: "strips", keys: audioStrips().filter(s => pred(mo(s), s))}; V.sel = null; hideCtx(); render(); toast(label + ": " + V.ms.keys.length + " selected", ""); }
  // build 7: right-click Show / Hide. On an item that is part of the multi-selection it applies to all selected ones.
  function eyeItem(ckey, id){
    const inMs = V.ms.kind === "fx" ? !!ckey && V.ms.keys.includes(ckey) : V.ms.kind === "strips" && !ckey && V.ms.keys.includes(id);
    const m = mxEyeMenuItems(inMs && V.ms.keys.length > 1 ? msEyeIds() : [id]);
    return m.length ? [["—"], m[0]] : [];
  }
  function chipMenu(ev, f, s, k){ ev.preventDefault(); const key = keyOf(f), nm = fxName(f) + letter(f), ow = fxOwners(f).length;
    ctx(ev, h(nm), [
      ["Select all " + h(fxName(f)) + " (any instance)", () => selChips(c => keyOf(c[0]) === key && key, "All " + fxName(f))],
      ["Select this instance everywhere" + (ow > 1 ? " (" + ow + ")" : ""), () => selChips(c => c[0] == f, nm)],
      ["Select all shared instances", () => selChips(c => fxOwners(c[0]).length > 1, "Shared")],
      ["Select all " + SL(k) + " on " + h(mxName(s)), () => selChips(c => c[1] == s && c[2] === k, mxName(s))],
      ["—"], [mo(f).on ? "Turn off" : "Turn on", () => mxSet(f, {on: !mo(f).on})], ["Replace with…", () => teReplaceMenu(ev, V.ms.kind === "fx" && V.ms.keys.length > 1 && V.ms.keys.includes(chipKey(f, s, k)) ? msFx().map(c => c[0]) : [f])], ["▲ Move up", () => doMove(s, k, f, -1)], ["▼ Move down", () => doMove(s, k, f, 1)],
      ["Remove from " + h(mxName(s)), () => doRemove(s, k, f)], ["Move to " + SL(k === "pre" ? "post" : "pre"), () => doFlip(s, k, f)],
      ow > 1 ? ["Make independent copy", () => doUnshare(s, k, f)] : null].concat(eyeItem(chipKey(f, s, k), f)).concat(batchItems(chipKey(f, s, k))).filter(Boolean)); }
  function batchItems(key){   // right-click on one of several selected effects: the side panel's buttons for all of them
    return V.ms.kind === "fx" && V.ms.keys.length > 1 && V.ms.keys.includes(key)
      ? [["—"], ["All → pre-fader", () => batchSlot("pre")], ["All → post-fader", () => batchSlot("post")], ["Remove " + V.ms.keys.length + " from their strips", () => batchRemove()]] : []; }
  function stripMenu(ev, s){ ev.preventDefault();
    ctx(ev, sname(s), [
      ["Select all colors", () => selStrips(o => o.t === "Group", "Colors")], ["Select all inputs", () => selStrips(o => o.t === "HardwareAudioSource", "Inputs")],
      ["Select all instruments", () => selStrips(o => o.t === "PluginAudioSource", "Instruments")], ["Select all buses", () => selStrips(o => o.t === "AudioBus", "Buses")],
      ["Select every audio strip", () => selStrips(() => true, "All strips")]].concat(eyeItem(null, s)).concat(sendMenuItems(s))); }
  function sendMenuItems(s){   // the sends of this strip; a selection of strips that holds it: paste onto all of them
    const several = V.ms.kind === "strips" && V.ms.keys.length > 1 && V.ms.keys.includes(s), L = teSendItems(several ? V.ms.keys : [s], several);
    return L.length ? [["—"]].concat(L.map(it => [it[0], it[1], it[2]])) : []; }
  function ctx(ev, title, items){ const c = $("plctx"); c.innerHTML = `<div class="h">${title}</div>` + items.map((it, i) => it[0] === "—" ? "<hr>" : `<div data-i="${i}"${it[2] === "off" ? ' class="off" style="opacity:.4"' : ""}>${it[0]}</div>`).join("");
    c.style.left = Math.min(ev.clientX, innerWidth - 280) + "px"; c.style.top = Math.min(ev.clientY, innerHeight - 40 - items.length * 26) + "px"; c.style.display = "block";
    c.querySelectorAll("[data-i]").forEach(d => d.onclick = () => { const f = items[+d.dataset.i][1]; if (!f) return; hideCtx(); f(); }); }
  function hideCtx(){ const c = $("plctx"); if (c) c.style.display = "none"; }

  /* ---------- marquee over the chains (lib\marquee_page.js): effects, or strip names; one kind at a time as with Ctrl/Shift+click ---------- */
  function libMarquee(ev){   // Library and Archive: the rows of the plugin table; the drag may start on a row
    const t = ev.target;
    if (ev.button !== 0 || !t || !t.closest || teMqOnScrollbar(ev) || t.closest("input,select,textarea,button,label,a")) return;
    const M = $("plmain"), base = teMqAdd(ev) ? nowKeys() : [];
    let keys = base;
    hideCtx();
    teMarquee(ev, {scroll: [M],
      move(r){
        const rows = [...M.querySelectorAll("tr[data-key]")];
        keys = [...new Set(base.concat(rows.filter(el => teMqHit(el, r)).map(el => el.dataset.key)))];
        rows.forEach(el => el.classList.toggle("sel", keys.includes(el.dataset.key)));
      },
      end(){ setMany(keys); render(); }});
  }
  function marqueeDown(ev){
    if (V.view !== "chains") return libMarquee(ev);
    const t = ev.target;
    if (ev.button !== 0 || !t || !t.closest || teMqOnScrollbar(ev) || t.closest("input,select,textarea")) return;
    const thing = t.closest("[data-chip],[data-strip],button,label,a");
    if (thing && !teIsMarquee()) return;
    const add = teMqAdd(ev), M = $("plmain"), kindOn = t.closest("[data-chip]") ? "fx" : t.closest("[data-strip]") ? "strips" : null;
    let kind = null, fixed = false, base = [];
    hideCtx();
    teMarquee(ev, {scroll: [M],
      begin(){
        kind = kindOn;
        if (add){
          base = V.ms.keys.length ? V.ms.keys.slice() : V.sel && V.sel.chip ? [V.sel.chip] : V.sel && V.sel.strip ? [V.sel.strip] : [];
          if (base.length){ kind = V.ms.keys.length ? V.ms.kind : V.sel.chip ? "fx" : "strips"; fixed = true; }
        }
      },
      move(r){
        const chips = [...M.querySelectorAll("[data-chip]")], strips = [...M.querySelectorAll("[data-strip]")];
        const hit = {fx: chips.filter(el => teMqHit(el, r)).map(el => el.dataset.chip), strips: strips.filter(el => teMqHit(el, r)).map(el => el.dataset.strip)};
        if (!fixed && (!kind || !hit[kind].length)) kind = hit.fx.length ? "fx" : hit.strips.length ? "strips" : kind;
        const keys = [...new Set(base.concat(kind ? hit[kind] : []))];
        V.ms = {kind: keys.length ? kind : null, keys}; V.sel = null;
        chips.forEach(el => el.classList.toggle("sel", V.ms.kind === "fx" && keys.includes(el.dataset.chip)));
        strips.forEach(el => { const row = el.closest(".plrow"); row.classList.remove("cur"); row.classList.toggle("sel", V.ms.kind === "strips" && keys.includes(el.dataset.strip)); });
      },
      end: render});
  }
  /* ---------- batch operations: ONE commit + one grouped Changes row each ---------- */
  function batchRemove(){ const L = msFx(); if (!L.length) return;
    commit(() => { const u = []; L.forEach(([f, s, k]) => { if ((chainOf(s, k) || []).includes(f)){ removeAt(s, k, f); u.push(s, f); } }); batch("Remove " + L.length + " effect slot(s)", u); });
    V.ms = {kind: null, keys: []}; toast("Removed " + L.length + " effect slot(s)", "Ctrl+Z = undo"); }
  function batchSlot(to){ const L = msFx().filter(c => c[2] !== to), go = L.filter(([f, s]) => chainOf(s, to) && !chainOf(s, to).includes(f));
    if (!go.length) return say("Nothing to move (already " + SL(to) + ").");
    commit(() => { const u = []; go.forEach(([f, s, k]) => { putList(s, k, chainOf(s, k).filter(x => x != f)); insertAt(s, to, f, null); u.push(s); }); batch("Move " + go.length + " effect(s) to " + SL(to), u); });
    V.ms = {kind: "fx", keys: go.map(([f, s]) => chipKey(f, s, to))}; toast("Moved " + go.length + " to " + SL(to), (L.length - go.length) ? (L.length - go.length) + " skipped (already there)" : "Ctrl+Z = undo"); }
  function batchAdd(){ const B = V.batch, ids = V.ms.keys.filter(s => chainOf(s, B.slot));
    if (!B.key && B.mode !== "share") return say("Pick a plugin.");
    if (B.mode === "share" && !B.src) return say("Pick the instance to share.");
    if (!ids.length) return say("None of the selected strips has a " + SL(B.slot) + " list.");
    const at = s => B.where === "start" ? 0 : null; let shared = null;
    commit(() => { const u = [];
      if (B.mode === "one") shared = newFxFromKey(B.key);
      ids.forEach(s => { const f = B.mode === "copies" ? newFxFromKey(B.key) : B.mode === "one" ? shared : B.src;
        if ((chainOf(s, B.slot) || []).includes(f)) return; insertAt(s, B.slot, f, at(s)); u.push(s, f); });
      batch((B.mode === "copies" ? "Add " + (LIB[B.key] || {}).name + " to " : B.mode === "one" ? "One shared " + (LIB[B.key] || {}).name + " on " : "Share " + fxName(B.src) + letter(B.src) + " to ") + ids.length + " strip(s)", u); });
    toast("Added to " + ids.length + " strip(s)", B.mode === "copies" ? "Each strip has its own instance." : "One instance on all of them: on/off and settings apply everywhere."); }

  /* ---------- capture ---------- */
  async function api(path, body){ const r = await fetch(path, {method: "POST", headers: {"Content-Type": "application/json", "X-TE": "1"}, body: JSON.stringify(body || {})}); return r.json(); }
  const setPL = p => { if (p){ PL = p; window.LP_PLUGINS = PL; LIB = byKey(); } };
  const redrawPage = () => { render(); if (typeof renderPanel === "function") renderPanel(); if (typeof renderMixer === "function") renderMixer(); };   // names show everywhere at once
  const PICKING = "A Windows file picker is opening. <button data-pickcancel>Cancel</button>";
  async function captureCall(body){   // the answer, or null = cancelled; throws with the server's words
    const done = body.source === "pick" && typeof tePickWatch === "function" ? tePickWatch() : () => {};
    let r; try { r = await api("/api/plugins/capture", body); } finally { done(); }
    if (r.cancelled) return null;
    if (!r.ok) throw new Error(r.error || "failed");
    return r;
  }
  async function capture(source){
    V.msg = source === "pick" ? PICKING : "Reading…"; render();
    try { const r = await captureCall({source});
      if (!r){ V.msg = null; render(); return; }
      setPL(r.plugins);
      V.msg = `From ${h(r.source)}: ${(r.added || []).length} new in the library · ${r.same || 0} already known · ${(r.skipped || []).length} not copyable`
        + ((r.added || []).length ? "<br>New: " + r.added.map(a => h(a.name || a.key)).join(", ") : "")
        + ((r.skipped || []).length ? "<br>Not copyable: " + r.skipped.map(a => h(a.name) + " (" + h(a.why) + ")").join(", ") : "");
      if ((r.added || []).length){ V.view = "lib"; V.type = "all"; V.q = ""; V.show = r.added[0].key; }
    } catch (e){ V.msg = "⚠ " + h(e.message); }
    render();
  }

  /* ---------- New Plugin ---------- */
  async function newList(source){
    const n = V.neu; n.from = source === "open" ? "this" : "export"; n.found = null; n.msg = source === "pick" ? PICKING : "Reading…"; render();
    try { const r = await captureCall({source, list: true});
      n.msg = null; if (r) n.found = r.unknown || []; else n.from = "";
    } catch (e){ n.msg = "⚠ " + h(e.message); }
    render();
  }
  async function take(i){   // add the picked plugin and open it for editing, parameters already imported
    const n = V.neu, u = n && n.found && n.found[i]; if (!u) return;
    try { const r = await captureCall({source: n.from === "this" ? "open" : "picked", take: u.id});
      setPL(r.plugins);
      const key = ((r.added || [])[0] || {}).key, e = key && LIB[key];
      if (!e){ n.found = n.found.filter(x => x !== u); render(); return; }
      const d = draftOf(e); importParams(d, e); if (n.name.trim()) d.name = n.name.trim();
      V.drafts[key] = d; V.fresh[key] = 1;
      closeSide(); V.sel = {key}; V.view = "lib"; V.type = "all"; V.q = ""; V.show = key;
    } catch (e){ n.msg = "⚠ " + h(e.message); }
    render();
  }

  /* ---------- names and parameters of a library plugin ---------- */
  const pidOf = e => (e.type + "|" + e.identifier).toLowerCase();
  const shippedOf = e => ((typeof KNOWN !== "undefined" && KNOWN.params) || {})[String(e.identifier).replace(/^(built-in |AudioUnit\.)/, "")] || {};
  const isNewEntry = e => (PL.new || []).includes(e.key);
  function savedOf(e){
    const L = (PL.params || {})[pidOf(e)] || [], ship = shippedOf(e);
    if (!L.length && Object.keys(ship).length){   // names the editor knows already are shown without an import
      const d = {start: 1, params: []}; importParams(d, (e.filePars || []).length || (e.pars || []).length ? e : {identifier: e.identifier, pars: Object.keys(ship)}); return d; }
    return {start: (PL.start || {})[pidOf(e)] === 0 ? 0 : 1, params: L.map(p => ({file: p.file, name: p.name || ship[p.file] || ""}))};
  }
  function draftOf(e){ return Object.assign({name: e.name, maker: makerOf(e)}, savedOf(e)); }
  function importParams(d, e){   // every parameter the project's instances list; names already there stay (capitals ignored)
    const ids = e.filePars && e.filePars.length ? e.filePars : e.pars || [];
    if (!ids.length) return;
    const old = {}, ship = shippedOf(e); d.params.forEach(p => { old[p.file.toLowerCase()] = p.name; });
    if (!d.params.length) d.start = ids.every(x => /^\d+$/.test(x)) && ids.some(x => +x === 0) ? 0 : 1;
    d.params = ids.map(id => ({file: id, name: old[id.toLowerCase()] || ship[id] || ""}));
  }
  async function saveEntry(key){
    const e = LIB[key], d = V.drafts[key]; if (!e || !d || !d.name.trim()) return;
    const ship = shippedOf(e), body = {key, name: d.name.trim(), start: d.start,
      params: d.params.map(p => { const nm = p.name.trim(); return {file: p.file, name: nm === ship[p.file] ? "" : nm}; })};   // a shipped name is not stored as a typed one
    if (e.form !== "builtin") body.maker = d.maker.trim();
    const r = await api("/api/plugins/save", body);
    if (!r.ok) return say(r.error || "failed");
    setPL(r.plugins); delete V.drafts[key]; delete V.fresh[key]; redrawPage();
  }
  async function cancelEdit(key){   // a plugin just added by New Plugin is removed again
    if (V.fresh[key]){
      if (libNeeded(key)) return say("Not removed: a change you made (not saved yet) still uses " + ((LIB[key] || {}).name || key) + ". Remove that change first.");
      const r = await api("/api/plugins/remove", {key, discard: true});
      if (!r.ok) return say(r.error || "failed");
      setPL(r.plugins); delete V.fresh[key]; closeSide();
    }
    delete V.drafts[key]; render();
  }
  window.plFriendly = fid => { const k = keyOf(fid); return (k && (PL.names || {})[k]) || ""; };

  /* ---------- selection ---------- */
  function closeSide(){ V.neu = null; V.sel = null; V.msg = null; V.ms = {kind: null, keys: []}; }   // typed drafts stay
  const msKeys = () => V.ms.kind === "lib" ? V.ms.keys.filter(k => LIB[k] && !!LIB[k].archived === (V.view === "arch")) : [];
  const nowKeys = () => msKeys().length ? msKeys() : V.sel && V.sel.key ? [V.sel.key] : [];
  function pickOne(key){ closeSide(); V.sel = {key}; V.add.mode = "new"; V.add.src = null; V.add.pos = null; }
  function setMany(keys){ keys = [...new Set(keys)]; if (keys.length === 1) return pickOne(keys[0]); closeSide(); if (keys.length) V.ms = {kind: "lib", keys}; }
  function rowClick(ev, key){
    if (ev && ev.target && ev.target.closest && ev.target.closest("button")) return;
    if (ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)){
      const now = nowKeys(), all = libRows().map(e => e.key);
      if (ev.shiftKey && now.length){ const a = all.indexOf(now[now.length - 1]), b = all.indexOf(key); setMany(now.concat(all.slice(Math.min(a, b), Math.max(a, b) + 1))); }
      else setMany(now.includes(key) ? now.filter(x => x !== key) : now.concat([key]));
    } else pickOne(key);
    render();
  }

  /* ---------- rendering ---------- */
  const root = document.createElement("div"); root.id = "plroot";
  root.innerHTML = `<div class="plbar"><b>🔌 Plugins</b><span class="plseg"><button data-v="chains">Chains</button><button data-v="lib">Library</button><button data-v="arch">Archive</button></span>
    <span class="plhint">Click = select · Ctrl/Shift+click = multi-select · right-click = Select all …</span><span style="flex:1"></span>
    <button id="plcap" title="Add the plugins of a real Loopy export to the library. This happens at once (the library is not part of the project); only the library files in app\\plugins\\ are written.">⟳ Refresh library…</button>
    <button id="plundo" title="Ctrl+Z">↶ Undo</button><button id="plclose">Close (Esc)</button></div>
    <div class="plbody"><div id="plmain"></div><div id="plbox"><button id="plx" title="Close">✕</button><div id="plside"></div></div></div><div id="plctx"></div>`;
  document.body.appendChild(root);
  const $ = id => document.getElementById(id);
  root.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { V.view = b.dataset.v; closeSide(); render(); });
  { const M = $("plmain"); if (M && M.addEventListener) M.addEventListener("pointerdown", marqueeDown); }
  $("plclose").onclick = () => closeBtn(); $("plundo").onclick = () => undo();
  $("plcap").onclick = () => { closeSide(); V.sel = {capture: true}; render(); };
  $("plx").onclick = () => { closeSide(); render(); };
  root.addEventListener("click", e => { if (!e.target.closest("#plctx")) hideCtx(); });
  function say(t){ toast(t, ""); }

  function render(){
    if (!root.classList.contains("on")) return;
    root.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === V.view));
    const main = $("plmain"), side = $("plside"), y = main.scrollTop, sy = side.scrollTop, pars = side.querySelector(".pars"), py = pars ? pars.scrollTop : 0;
    main.innerHTML = (PL.error ? `<div class="plwarn">Plugin library could not be read: ${h(PL.error)}</div>` : "") + (V.view === "lib" ? renderLib() : V.view === "arch" ? renderArch() : renderChains());
    const html = renderSide();
    side.className = V.sel && V.sel.key && LIB[V.sel.key] && !V.neu && !msKeys().length ? (V.drafts[V.sel.key] ? "wide editing" : "wide") : "";
    side.innerHTML = html;
    $("plbox").hidden = !html;
    wire();
    main.scrollTop = y; side.scrollTop = sy; const p2 = side.querySelector(".pars"); if (p2) p2.scrollTop = py;
    if (V.show){ const row = main.querySelector(`[data-key="${V.show}"]`); if (row && row.scrollIntoView) row.scrollIntoView({block: "nearest"}); V.show = null; }
  }
  // SW-18: the Chains search: a strip stays when its own name or one of its plugins (name / maker) holds the text
  const chainHit = (...t) => !V.qc || t.join("\u0000").toLowerCase().includes(V.qc.toLowerCase());
  const plugText = f => { const e = LIB[keyOf(f)] || identOf(f) || {}; return [fxName(f) + letter(f), (mo(f) || {}).name, e.name, makerOf(e)].join("\u0000"); };
  const shownStrips = () => audioStrips().filter(s => chainHit(mxName(s), ...["pre", "post"].flatMap(k => (chainOf(s, k) || []).map(plugText))));
  function renderChains(){
    const rows = shownStrips().map(s => {
      const o = mo(s), nw = isNewStrip(s), selS = V.ms.kind === "strips" && V.ms.keys.includes(s);
      const slot = k => { const L = chainOf(s, k);
        if (!L) return `<span class="plnone">no ${SL(k)} list</span>`;
        return L.map(f => { const ow = fxOwners(f).length, key = chipKey(f, s, k), sel = (V.ms.kind === "fx" && V.ms.keys.includes(key)) || (V.sel && V.sel.chip === key);
          const st = mo(f) || {}, nwf = !isOrig(f);
          return `<span class="plchip${sel ? " sel" : ""}${ow > 1 ? " shared" : ""}${st.on === false ? " off" : ""}${nwf ? " new" : ""}" data-chip="${h(key)}" title="${h(fxName(f) + letter(f))} ${nwf ? "· new" : ""}${ow > 1 ? " · SHARED on " + ow + " strips: on/off + settings apply everywhere" : ""}">${h(fxName(f))}${h(letter(f))}${ow > 1 ? " ⛓" + ow : ""}</span>`; }).join("") || `<span class="plnone">—</span>`; };
      return `<div class="plrow${selS ? " sel" : ""}${V.sel && V.sel.strip == s && !V.sel.chip ? " cur" : ""}"><div class="plsn" data-strip="${h(s)}">${sname(s)}<small>${h(TNAME[o.t] || o.t)}${nw ? " · new" : ""}</small></div>
        <div class="plsl"><i>pre</i>${slot("pre")}</div><div class="plsl"><i>post</i>${slot("post")}</div></div>`; }).join("");
    const midi = mxOrder().filter(id => (mo(id) || {}).t === "PluginMIDISource" && chainHit(mxName(id), (LIB[keyOf(id)] || identOf(id) || {}).name, makerOf(LIB[keyOf(id)] || identOf(id) || {}))).map(id => `<div class="plrow"><div class="plsn">🎼 ${h(mxName(id))}<small>MIDI plugin${isNewStrip(id) ? " · new" : ""}</small></div><div class="plsl" style="grid-column:span 2">→ ${(mo(id).dest || []).map(d => { const dd = mo(d) || {}; return dd.group ? sname(dd.group) : h(dd.targetName || mxName(dd.targetId) || "?"); }).join(", ") || "—"}</div></div>`).join("");
    return `<div class="pltools"><input id="plqc" placeholder="Search name / maker" value="${h(V.qc)}"></div><div class="plchains">${rows}${midi ? `<h4>MIDI plugins</h4>${midi}` : ""}</div>`;
  }
  function libRows(){
    const q = V.q.toLowerCase();
    return PL.entries.filter(e => !!e.archived === (V.view === "arch") && (V.type === "all" || e.type === V.type) && (!q || (e.name + " " + makerOf(e) + " " + e.identifier).toLowerCase().includes(q)));
  }
  // A plugin counts as "not in the library" only when the library has no entry for its real identity (type + AU identifier).
  // `known` (set by plugin_lib.match) is true for the same plugin with other settings; the instance id (#1234) never matters.
  // Several instances of one unknown plugin are listed once with their count. (Tested by tests/test_quick_fixes.py.)
  function plMissing(used, inFile){
    const g = new Map();
    Object.entries(used || {}).forEach(([id, u]) => {
      if (u.key || u.known || (inFile && !inFile(id))) return;
      const k = (u.type || "") + "|" + (u.identifier || u.title || id), e = g.get(k);
      if (e) e.count++; else g.set(k, {type: u.type, identifier: u.identifier, title: u.title, count: 1});
    });
    return [...g.values()];
  }
  function renderLib(){
    const unknown = plMissing(PL.used, id => !!MO[id]);   // one entry per plugin (type + identifier), not per instance
    const q = V.q.toLowerCase();
    const fileInst = Object.keys(MO).filter(id => { if (MO[id].t !== "PluginAudioSource" || teArchivedId(id)) return false; const u = PL.used[id] || {}, e = u.key && LIB[u.key] || u;
      return !q || [MO[id].name, mxName(id), makerOf(e), e.identifier].join(" ").toLowerCase().includes(q); });
    // rows that read the same are told apart by the letters of the instances that use them
    const shown = e => [e.type, e.name, makerOf(e), auType(e.identifier), e.preset || ""].join("\u0000"), twins = {};
    PL.entries.forEach(e => { twins[shown(e)] = (twins[shown(e)] || 0) + 1; });
    const which = e => twins[shown(e)] > 1 ? [...new Set(usageOf(e).exact.map(f => letter(f).trim()).filter(Boolean))].join(", ") : "";
    const rows = libRows().map(e => { const sel = !V.neu && (V.sel && V.sel.key === e.key || msKeys().includes(e.key));
      return `<tr class="${sel ? "sel" : ""}" data-key="${h(e.key)}"><td>${TYI[e.type] || ""}</td><td><b>${h(e.name)}${which(e) ? " " + h(which(e)) : ""}</b>${auType(e.identifier) ? ` <small class="mut" title="${h(e.identifier)}">${h(auType(e.identifier))}</small>` : ""}${e.preset ? ` <small>${h(e.preset)}</small>` : ""}${isNewEntry(e) ? ` <small class="cap">New</small>` : ""}${e.stateOk ? "" : ` <small>⚠ state file missing</small>`}</td>
        <td>${makerOf(e) ? h(makerOf(e)) : `<span class="mut">${h(e.code || "")} ?</span>`}</td>
        <td>${usageCell(e)}</td></tr>`; }).join("");
    return `<div class="pltools">${typeBtns()}
      <input id="plq" placeholder="Search name / maker" value="${h(V.q)}"><button data-do="new">New Plugin</button></div>
      ${V.removed ? `<div class="plmsg">Removed <b>${h(V.removed.name)}</b> from the library. <button data-do="unremove">Undo</button></div>` : ""}
      ${unknown.length ? `<div class="plwarn">${unknown.length} plugin(s) in this file are not in the library (${unknown.map(u => h(u.title || u.identifier) + (u.type && u.type !== "fx" ? " as " + h(kindOf(u.type)) : "") + (u.count > 1 ? " \u00D7" + u.count : "")).join(", ")}). <button data-cap="open">Capture from this project</button></div>` : ""}
      <table class="pllib"><tr><th></th><th>Plugin</th><th>Maker</th><th>Used in this file</th></tr>${rows}</table>
      ${(V.type === "all" || V.type === "inst") && fileInst.length ? `<h4>🎹 Instruments in this file (copyable)</h4><table class="pllib">${fileInst.map(id => `<tr class="${V.sel && V.sel.copyOf == id ? "sel" : ""}" data-inst="${h(id)}"><td>🎹</td><td><b>${h(MO[id].name)}</b></td><td colspan="2">${swatch(id)} ${(PL.used[id] || {}).key ? "in the library" : (PL.used[id] || {}).known ? "plugin is in the library (this instance has its own settings)" : `<span class="mut">not in the library yet: a copy of ${h(MO[id].name)} is still possible</span>`}</td></tr>`).join("")}</table>` : ""}`;
  }
  function renderArch(){
    const rows = libRows().map(e => `<tr class="${V.sel && V.sel.key === e.key || msKeys().includes(e.key) ? "sel" : ""}" data-key="${h(e.key)}"><td>${TYI[e.type] || ""}</td><td><b>${h(e.name)}</b>${auType(e.identifier) ? ` <small class="mut" title="${h(e.identifier)}">${h(auType(e.identifier))}</small>` : ""}${e.preset ? ` <small>${h(e.preset)}</small>` : ""}${isNewEntry(e) ? ` <small class="cap">New</small>` : ""}</td>
        <td>${makerOf(e) ? h(makerOf(e)) : `<span class="mut">${h(e.code || "")} ?</span>`}</td><td>${usageCell(e)}</td><td><button data-unarch="${h(e.key)}">Put into library</button></td></tr>`).join("");
    return `<div class="pltools">${typeBtns()}<input id="plq" placeholder="Search name / maker" value="${h(V.q)}"></div>
      ${V.removed ? `<div class="plmsg">Removed <b>${h(V.removed.name)}</b> from the library. <button data-do="unremove">Undo</button></div>` : ""}
      <table class="pllib"><tr><th></th><th>Plugin</th><th>Maker</th><th>Used in this file</th><th></th></tr>${rows}</table>`;
  }
  const typeBtns = () => `<span class="plseg">${["all", "fx", "inst", "midi"].map(t => `<button data-ty="${t}" class="${V.type === t ? "on" : ""}">${t === "all" ? "All" : TYI[t] + " " + TYN[t] + "s"}</button>`).join("")}</span>`;
  async function setArchived(key, on){
    const r = await api("/api/plugins/archive", {keys: [].concat(key), on});
    if (!r.ok) return say(r.error || "failed");
    setPL(r.plugins);
    closeSide(); V.add.src = null; if (V.batch.key && (LIB[V.batch.key] || {}).archived) V.batch.key = null;
    redrawPage(); }
  const stripOpts = (cur, filt) => `<option value="">— pick —</option>` + audioStrips().filter(s => (!filt || filt(s))).map(s => `<option value="${h(s)}"${cur == s ? " selected" : ""}>${h(mxName(s))} (${h(TNAME[mo(s).t] || mo(s).t)})</option>`).join("");
  const colourOpts = cur => `<option value="">— none —</option>` + mxOrder().filter(id => (mo(id) || {}).t === "Group" && MO[id]).map(id => `<option value="${h(id)}"${cur == id ? " selected" : ""}>${h(mxName(id))} ${h(mo(id).color || "")}</option>`).join("");
  function posPicker(){ const A = V.add, L = A.strip ? chainOf(A.strip, A.slot) : null; if (!L) return "";
    const slotBtn = i => `<span class="plins${(A.pos == null ? L.length : A.pos) === i ? " on" : ""}" data-pos="${i}" title="Insert here">＋</span>`;
    return `<div class="plpos">${L.map((f, i) => slotBtn(i) + `<span class="plchip mini">${h(fxName(f) + letter(f))}</span>`).join("") + slotBtn(L.length)}</div>`; }
  // build 6: Visibility of the selected strip / effect (the same state as the eye icons: mxHiddenOf / mxEyeToggle)
  const visBtn = id => { const o = mo(id); return o && MX_EYE_KINDS.includes(o.t) ? `<div class="k">Visibility</div><div class="plbtns"><button data-vis="${h(id)}">${mxHiddenOf(id) ? "Hidden" : "Shown"}</button></div>` : ""; };
  // build 7: Show / Hide for the whole selection (chips = effects, strips = inputs / instruments); the same state and one undo step
  const msEyeIds = () => V.ms.kind === "fx" ? msFx().map(c => c[0]) : V.ms.kind === "strips" ? V.ms.keys : [];
  const visBatch = () => { const L = mxEyeIds(msEyeIds()); return L.length ? `<div class="k">Visibility</div><div class="plbtns"><button data-bvis="1">${h(mxEyeBatchLabel(L))}</button></div>` : ""; };
  function renderSide(){
    if (V.sel && V.sel.capture) return `<h3>⟳ Refresh library</h3><p class="note">Reads a real Loopy Pro export and adds every plugin or saved state the library does not know yet. Rows are copied verbatim; state files go to the library's plugin_states folder. No .lpproj is written.</p>
      <button data-cap="open">Capture from this project</button> <button data-cap="pick">Open exported project</button>${V.msg ? `<div class="plmsg">${V.msg}</div>` : ""}<p class="note">Library folder: ${h(PL.dir)}</p>`;
    if (V.neu) return sideNew();
    if (msKeys().length) return sideBatchLib();
    if (V.ms.kind === "fx" && V.ms.keys.length) return sideBatchFx();
    if (V.ms.kind === "strips" && V.ms.keys.length) return sideBatchStrips();
    if (V.sel && V.sel.chip) return sideChip();
    if (V.sel && (V.sel.key || V.sel.copyOf)) return sideEntry();
    if (V.sel && V.sel.strip) return `<h3>${sname(V.sel.strip)}</h3><p class="note">Pick a plugin in the Library to add it here, or click an effect to change it. Ctrl/Shift+click strips to add one plugin to many.</p>${visBtn(V.sel.strip)}<button data-go="lib">Open the Library →</button>`;
    return "";
  }
  function sideNew(){ const n = V.neu, none = !plMissing(PL.used, id => !!MO[id]).length;
    return `<h3>New Plugin</h3><div class="form"><span>Name</span><input data-f="name" value="${h(n.name)}"></div>
      <div class="plbtns"><button data-do="newcap" class="${n.from === "this" ? "on" : ""}"${none ? " disabled" : ""}>Capture from this project</button><button data-do="newopen" class="${n.from === "export" ? "on" : ""}">Open exported project</button></div>
      ${n.msg ? `<div class="plmsg">${n.msg}</div>` : ""}${(n.found || []).map((u, i) => `<button class="plpick" data-take="${i}">${TYI[u.type]} ${h(u.name)}<small>${TYN[u.type]}</small></button>`).join("")}
      <div class="plbtns" style="margin-top:16px"><button data-do="cancelnew">Cancel</button></div>`; }
  function sideBatchLib(){ const L = msKeys();
    return `<h3>${L.length} plugins selected</h3><div class="pllist">${L.map(k => `<div>${TYI[LIB[k].type]} ${h(LIB[k].name)}</div>`).join("")}</div>
      <div class="plbtns">${V.view === "arch" ? `<button data-do="unarch">Put into library</button>` : `<button data-do="archive">Archive</button>`}<button data-do="rmlib" class="danger">Remove from library</button><button data-do="clearms">Clear selection</button></div>`; }
  const fields = (e, d, ro) => `<div class="form"><span>Name</span><input data-f="name" value="${h(d.name)}"${ro ? " readonly" : ""}><span>Type</span><span>${TYI[e.type] || ""} ${h(kindOf(e.type))}</span><span>Maker</span><input data-f="maker" value="${h(d.maker)}"${ro || e.form === "builtin" ? " readonly" : ""}></div>`;
  function parTable(d, edit){
    return `<div class="pars${edit ? " edit" : ""}"><table><tr><th>Position</th><th>In the file</th><th>Name</th></tr>${d.params.map((p, i) =>
      `<tr><td>${d.start + i}</td><td>${h(p.file)}</td><td>${edit ? `<input data-pn="${i}" value="${h(p.name)}">` : h(p.name)}</td></tr>`).join("")}</table></div>`; }
  const importBtn = e => `<button data-do="import"${e.inProject ? "" : " disabled"}>Import parameters</button>`;
  function sideEdit(e, d){
    return `<h3>${TYI[e.type] || ""} ${h(e.name)}</h3>${fields(e, d, false)}<div class="plbtns" style="margin:0 0 8px">${importBtn(e)}</div>
      ${d.params.length ? `<div class="startat">Starts at <span class="plseg">${[0, 1].map(n => `<button data-start="${n}" class="${d.start === n ? "on" : ""}">${n}</button>`).join("")}</span></div>${parTable(d, true)}` : `<div style="flex:1"></div>`}
      <div class="plbtns"><button data-do="save" class="primary"${d.name.trim() ? "" : " disabled"}>Save to library</button><button data-do="cancel">Cancel</button></div>`; }
  function sideChip(){ const {fid: f, strip: s, slot: k} = V.sel, ow = fxOwners(f), st = mo(f) || {}, key = keyOf(f);
    return `<h3>${h(fxName(f) + letter(f))}</h3><p class="note">${isOrig(f) ? "" : "new (gets its id when you save) · "}${key ? "library: " + h((LIB[key] || {}).name || key) : (PL.used[f] || {}).known ? "plugin is in the library (own settings)" : "not in the library"} · ${st.on === false ? "off" : "on"}</p>
      ${ow.length > 1 ? `<div class="plshared">⛓ Shared instance on ${ow.length} strips: ${ow.map(([x, w]) => sname(x) + " " + SL(w)).join(", ")}.<br>On/off and every parameter are the same everywhere. Only the slot (pre/post and position) is per strip.</div>` : ""}
      <div class="plbtns"><button data-op="left">▲ Move up</button><button data-op="right">▼ Move down</button><button data-op="flip">Move to ${SL(k === "pre" ? "post" : "pre")}</button><button data-op="replace">Replace with…</button>
      ${ow.length > 1 ? `<button data-op="unshare">Make independent copy</button>` : ""}<button data-op="remove" class="danger">Remove from ${h(mxName(s))}</button></div>${visBtn(f)}`; }
  // pending changes that still need this library entry (a new effect / instrument / MIDI plugin made from it): the removal is refused
  function libNeeded(key){
    const hit = X => Object.values((X && X.mx && X.mx.add) || {}).some(o => o && o.lib === key);
    return hit(E) || hit(E.ap || null);
  }
  const rmBtn = e => `<div class="plbtns">${e.archived ? `<button data-do="unarch">Put into library</button>` : `<button data-do="archive">Archive</button>`}<button data-do="rmlib" class="danger" title="Takes the entry and its own state file out of the library. Undo puts both back. No project is changed.">Remove from library</button></div>`;
  async function removeLib(keys){   // one key, or a list (one Undo for all)
    const L = [].concat(keys), used = L.find(libNeeded);
    if (used !== undefined) return say("Not removed: a change you made (not saved yet) still uses " + ((LIB[used] || {}).name || used) + ". Remove that change first.");
    const r = await api("/api/plugins/remove", L.length > 1 ? {keys: L} : {key: L[0]});
    if (!r.ok) return say(r.error || "failed");
    setPL(r.plugins);
    V.removed = {token: r.token, tokens: r.tokens, name: r.name}; closeSide(); render();
  }
  async function unremoveLib(){
    if (!V.removed) return;
    const r = await api("/api/plugins/restore", V.removed.tokens ? {tokens: V.removed.tokens} : {token: V.removed.token});
    if (!r.ok) return say(r.error || "failed");
    setPL(r.plugins);
    toast("Put back in the library", r.name); V.removed = null; render();
  }
  function sideEntry(){
    if (V.sel.copyOf) return `<h3>🎹 ${h(MO[V.sel.copyOf].name)}</h3><p class="note">Adds a new instrument strip: a copy of this instance with its own instance id and its own plugin state.</p>
      <label>Plays into color <select id="plcol">${colourOpts(V.inst.colour)}</select></label><div class="plbtns"><button data-do="inst">Add instrument</button></div>`;
    const e = LIB[V.sel.key]; if (!e) return "";
    if (V.drafts[e.key]) return sideEdit(e, V.drafts[e.key]);
    const d = draftOf(e), head = `<h3>${TYI[e.type] || ""} ${h(e.name)}</h3>${fields(e, d, true)}<div class="plbtns">${importBtn(e)}<button data-do="edit">Edit</button></div>
      ${d.params.length ? parTable(d, false) : ""}<hr>${e.preset ? `<p class="note">Saved state: ${h(e.preset)}</p>` : ""}`;
    if (e.archived) return head + rmBtn(e);   // an archived plugin is not offered for a new instance
    if (e.type === "inst") return `${head}<label>Plays into color <select id="plcol">${colourOpts(V.inst.colour)}</select></label><div class="plbtns"><button data-do="instlib">Add instrument</button></div>${rmBtn(e)}`;
    if (e.type === "midi") return `${head}<label>Drives <select id="plmk2"><option value="plugin"${V.midi.kind === "plugin" ? " selected" : ""}>an instrument</option><option value="group"${V.midi.kind === "group" ? " selected" : ""}>a color</option></select></label>
      <select id="plmt">${V.midi.kind === "group" ? colourOpts(V.midi.target) : `<option value="">— pick —</option>` + mxOrder().filter(id => (mo(id) || {}).t === "PluginAudioSource").map(id => `<option value="${h(id)}"${V.midi.target == id ? " selected" : ""}>${h(mxName(id))}${isNewStrip(id) ? " (new)" : ""}</option>`).join("")}</select>
      <div class="plbtns"><button data-do="midi">Add MIDI plugin</button></div>${rmBtn(e)}`;
    const A = V.add, inst = instancesOfKey(e.key);
    return `${head}
      <div class="plmodes">${[["new", "New instance (default)"], ["copy", "Copy of an instance"], ["share", "Share an instance"]].map(([m, t]) => `<label><input type="radio" name="plm" value="${m}"${A.mode === m ? " checked" : ""}${m !== "new" && !inst.length ? " disabled" : ""}> ${t}</label>`).join("")}</div>
      ${A.mode !== "new" ? `<select id="plsrc"><option value="">— instance —</option>${inst.map(f => `<option value="${h(f)}"${A.src == f ? " selected" : ""}>${h(fxName(f) + letter(f))} on ${fxOwners(f).map(([s]) => h(mxName(s))).join(", ")}</option>`).join("")}</select>` : ""}
      ${A.mode === "share" ? `<div class="plshared">Shared: on/off and every parameter apply on all its strips; only the slot is per strip.</div>` : ""}
      <label>Strip <select id="plstrip">${stripOpts(A.strip)}</select></label>
      <span class="plseg">${["pre", "post"].map(k => `<button data-slot="${k}" class="${A.slot === k ? "on" : ""}"${A.strip && !chainOf(A.strip, k) ? " disabled" : ""}>${SL(k)}</button>`).join("")}</span>
      ${posPicker()}<div class="plbtns"><button data-do="fx" class="primary">Add</button></div>${rmBtn(e)}`;
  }
  function sideBatchFx(){ const L = msFx();
    return `<h3>${L.length} effect slot(s) selected</h3><div class="pllist">${L.map(([f, s, k]) => `<div>${h(fxName(f) + letter(f))} · ${sname(s)} · ${SL(k)}</div>`).join("")}</div>
      <div class="plbtns"><button data-b="pre">All → pre-fader</button><button data-b="post">All → post-fader</button><button data-b="replace">Replace with…</button><button data-b="remove" class="danger">Remove ${L.length} from their strips</button><button data-b="clear">Clear selection</button></div>${visBatch()}<p class="note">Each button = one undo step and one grouped row in Changes.</p>`; }
  function sideBatchStrips(){ const B = V.batch, fx = PL.entries.filter(e => e.type === "fx" && !e.archived), inst = B.key ? instancesOfKey(B.key) : allFx();
    return `<h3>${V.ms.keys.length} strip(s) selected</h3><div class="pllist">${V.ms.keys.map(s => `<div>${sname(s)}</div>`).join("")}</div>
      <label>Plugin <select id="plbk"><option value="">— pick —</option>${fx.map(e => `<option value="${h(e.key)}"${B.key === e.key ? " selected" : ""}>${h(e.name)}${e.preset ? " · " + h(e.preset) : ""}</option>`).join("")}</select></label>
      <div class="plmodes">${[["copies", "A new instance on each strip"], ["one", "ONE new shared instance on all"], ["share", "Share an existing instance"]].map(([m, t]) => `<label><input type="radio" name="plbm" value="${m}"${B.mode === m ? " checked" : ""}> ${t}</label>`).join("")}</div>
      ${B.mode === "share" ? `<select id="plbsrc"><option value="">— instance —</option>${inst.map(f => `<option value="${h(f)}"${B.src == f ? " selected" : ""}>${h(fxName(f) + letter(f))}</option>`).join("")}</select>` : ""}
      <span class="plseg">${["pre", "post"].map(k => `<button data-bslot="${k}" class="${B.slot === k ? "on" : ""}">${SL(k)}</button>`).join("")}</span>
      <span class="plseg">${["start", "end"].map(k => `<button data-bw="${k}" class="${B.where === k ? "on" : ""}">at the ${k}</button>`).join("")}</span>
      <div class="plbtns"><button data-b="add" class="primary">Add to ${V.ms.keys.length} strip(s)</button><button data-b="clear">Clear selection</button></div>${visBatch()}`; }

  function wire(){
    const q = (sel, f) => root.querySelectorAll(sel).forEach(f);
    q("[data-chip]", el => { const [f, s, k] = el.dataset.chip.split("|"); el.onclick = ev => chipClick(ev, f, s, k); el.oncontextmenu = ev => chipMenu(ev, f, s, k); });
    q("[data-vis]", el => el.onclick = () => { mxEyeToggle(el.dataset.vis); render(); });
    q("[data-bvis]", el => el.onclick = () => { mxEyeBatchToggle(msEyeIds()); render(); });
    q("[data-strip]", el => { el.onclick = ev => stripClick(ev, el.dataset.strip); el.oncontextmenu = ev => stripMenu(ev, el.dataset.strip); });
    q("[data-key]", el => el.onclick = ev => rowClick(ev, el.dataset.key));
    q("[data-inst]", el => el.onclick = () => { closeSide(); V.sel = {copyOf: el.dataset.inst}; render(); });
    q("[data-take]", el => el.onclick = () => take(+el.dataset.take));
    q("[data-start]", el => el.onclick = () => { V.drafts[V.sel.key].start = +el.dataset.start; render(); });
    q("[data-f]", el => el.oninput = () => { const d = V.neu || (V.sel && V.drafts[V.sel.key]); if (!d) return; d[el.dataset.f] = el.value;
      const b = !V.neu && root.querySelector('[data-do="save"]'); if (b) b.disabled = !d.name.trim(); });
    q("[data-pn]", el => el.oninput = () => { V.drafts[V.sel.key].params[+el.dataset.pn].name = el.value; });
    q("[data-unarch]", el => el.onclick = () => setArchived(el.dataset.unarch, false));
    q("[data-ty]", el => el.onclick = () => { V.type = el.dataset.ty; render(); });
    q("[data-cap]", el => el.onclick = () => { V.sel = {capture: true}; capture(el.dataset.cap); });
    q("[data-go]", el => el.onclick = () => { V.view = el.dataset.go; V.type = "fx"; render(); });
    q("[data-pos]", el => el.onclick = () => { V.add.pos = +el.dataset.pos; render(); });
    q("[data-slot]", el => el.onclick = () => { V.add.slot = el.dataset.slot; V.add.pos = null; render(); });
    q("[data-bslot]", el => el.onclick = () => { V.batch.slot = el.dataset.bslot; render(); });
    q("[data-bw]", el => el.onclick = () => { V.batch.where = el.dataset.bw; render(); });
    q("input[name=plm]", el => el.onchange = () => { V.add.mode = el.value; V.add.src = null; render(); });
    q("input[name=plbm]", el => el.onchange = () => { V.batch.mode = el.value; V.batch.src = null; render(); });
    const on = (id, ev, f) => { const el = $(id); if (el) el[ev] = f; };
    on("plq", "oninput", e => { V.q = e.target.value; const c = e.target.selectionStart; render(); const n = $("plq"); n.focus(); n.setSelectionRange(c, c); });
    on("plqc", "oninput", e => { V.qc = e.target.value; const c = e.target.selectionStart; render(); const n = $("plqc"); n.focus(); n.setSelectionRange(c, c); });
    on("plstrip", "onchange", e => { V.add.strip = e.target.value || null; V.add.pos = null; if (V.add.strip && !chainOf(V.add.strip, V.add.slot)) V.add.slot = V.add.slot === "pre" ? "post" : "pre"; render(); });
    on("plsrc", "onchange", e => { V.add.src = e.target.value || null; render(); });
    on("plcol", "onchange", e => { V.inst.colour = e.target.value || null; });
    on("plmk2", "onchange", e => { V.midi.kind = e.target.value; V.midi.target = null; render(); });
    on("plmt", "onchange", e => { V.midi.target = e.target.value || null; });
    on("plbk", "onchange", e => { V.batch.key = e.target.value || null; V.batch.src = null; render(); });
    on("plbsrc", "onchange", e => { V.batch.src = e.target.value || null; });
    q("[data-do]", el => el.onclick = () => { const d = el.dataset.do, key = V.sel && V.sel.key, many = msKeys();
      if (d === "fx") doAddFx(); else if (d === "inst") doAddInst({copyOf: V.sel.copyOf}); else if (d === "instlib") doAddInst({lib: V.sel.key});
      else if (d === "midi") doAddMidi({lib: V.sel.key});
      else if (d === "archive" || d === "unarch") setArchived(many.length ? many : key, d === "archive"); else if (d === "rmlib") removeLib(many.length ? many : key); else if (d === "unremove") unremoveLib();
      else if (d === "new"){ closeSide(); V.neu = {name: "", found: null, from: "", msg: null}; render(); }
      else if (d === "cancelnew" || d === "clearms"){ closeSide(); render(); }
      else if (d === "newcap") newList("open"); else if (d === "newopen") newList("pick");
      else if (d === "edit"){ V.drafts[key] = draftOf(LIB[key]); render(); }
      else if (d === "import"){ const x = V.drafts[key] || draftOf(LIB[key]); importParams(x, LIB[key]); V.drafts[key] = x; render(); }
      else if (d === "save") saveEntry(key); else if (d === "cancel") cancelEdit(key); });
    q("[data-op]", el => el.onclick = ev => { const {fid: f, strip: s, slot: k} = V.sel, d = el.dataset.op;
      if (d === "replace") return teReplaceMenu(ev, [f]);
      if (d === "left") doMove(s, k, f, -1); else if (d === "right") doMove(s, k, f, 1); else if (d === "flip"){ doFlip(s, k, f); V.sel = null; render(); }
      else if (d === "unshare"){ doUnshare(s, k, f); V.sel = null; render(); } else if (d === "remove"){ doRemove(s, k, f); V.sel = null; render(); } });
    q("[data-b]", el => el.onclick = ev => { const d = el.dataset.b;
      if (d === "replace") return teReplaceMenu(ev, msFx().map(c => c[0]));
      if (d === "remove") batchRemove(); else if (d === "pre" || d === "post") batchSlot(d); else if (d === "add") batchAdd(); else { V.ms = {kind: null, keys: []}; render(); } });
  }

  function close(){ root.classList.remove("on"); hideCtx(); }
  // build 7: Close / Esc go back to the page you came from (lib\page_nav.js); the page itself closes through close()
  function closeBtn(){ if (typeof teNavClose === "function") teNavClose("plugins"); else close(); }
  window.addEventListener("keydown", e => {
    if (!root.classList.contains("on")) return;
    const md = document.getElementById("modal"); if (md && md.style.display === "flex") return;   // a window of the top row lies over this page: its keys are its own
    e.stopImmediatePropagation();
    const k = e.key.toLowerCase(), typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "checkbox" && e.target.type !== "radio";
    if (e.key === "Escape"){ e.preventDefault(); if (V.ms.keys.length || V.sel || V.neu){ closeSide(); render(); } else closeBtn(); }
    else if ((e.ctrlKey || e.metaKey) && !typing && (k === "z" || k === "y")){ e.preventDefault(); (k === "y" || e.shiftKey) ? redo() : undo(); }
  }, true);
  const _ac = afterChange;
  afterChange = function(){ _ac(); render(); };   // the editor's undo / redo / commit redraw this view too

  const btn = document.createElement("button"); btn.className = "tb"; btn.id = "plbtn";
  btn.textContent = "🔌 Plugins…"; btn.title = "Add, copy, share, move or remove plugins (effects, AUv3 instruments, MIDI plugins)";
  const fit = () => { const t = document.getElementById("top"); root.style.top = (t ? Math.ceil(t.getBoundingClientRect().bottom) : 0) + "px"; };   // the top row stays usable
  window.addEventListener("resize", () => { if (root.classList.contains("on")) fit(); });
  const openRaw = () => { root.classList.add("on"); fit(); render(); };
  btn.onclick = openRaw;
  const cvb = document.getElementById("cvbtn"), ldb = document.getElementById("btnload");
  if (cvb) cvb.insertAdjacentElement("afterend", btn); else (ldb || anchor).parentNode.insertBefore(btn, ldb || anchor);
  window.PLUGINS_TAB = {open: openRaw, close, isOpen: () => root.classList.contains("on"), V, render, keyOf, libNeeded, removeLib, unremoveLib, setArchived};
})();
