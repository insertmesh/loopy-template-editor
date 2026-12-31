/* ---- 15_plugin_browser: the Plugins tab (data: window.LP_PLUGINS from lib\plugin_lib.py page_data) ----
   Design: 03_mockup\editor_v08_2_plugins.html (approved 2026-12-07). Every change is a mixer draft in E.mx
   (the 06.2 store) made inside ONE commit() per user action = one undo step; a batch also records
   E.mx.batches[i] = {label, uids} so the Changes list shows it as one grouped row. The one save
   (lib\lp_push05.py) writes it. Nothing here writes a file; Refresh library writes only the library files in app\plugins\. */
(function(){
  let PL = window.LP_PLUGINS;
  const anchor = document.getElementById("apply");
  if (!PL || !anchor) return;
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const SL = k => k === "pre" ? "pre-fader" : "post-fader";
  const TYI = {fx: "🎛", inst: "🎹", midi: "🎼"}, TYN = {fx: "Effect", inst: "Instrument", midi: "MIDI plugin"};
  let V = {view: "chains", type: "all", q: "", sel: null, ms: {kind: null, keys: []}, add: {strip: null, slot: "post", pos: null, mode: "new", src: null},
           inst: {colour: null}, midi: {kind: "plugin", target: null}, batch: {key: null, mode: "copies", src: null, slot: "post", where: "end"}, msg: null};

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
    if (o.t === "Group") return `<span class="plsw" style="background:${h(o.color || "#888")}" title="Colour from the file: ${h(o.color || "")}"></span>`;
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
    const D = V.midi; if (!D.target) return say("Pick what it drives: an instrument or a colour.");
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
      if (ev.shiftKey && V.ms.keys.length){ const all = allChips().map(c => chipKey(...c)), a = all.indexOf(V.ms.keys[V.ms.keys.length - 1]), b = all.indexOf(key);
        all.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => { if (!V.ms.keys.includes(x)) V.ms.keys.push(x); }); }
      else V.ms.keys = V.ms.keys.includes(key) ? V.ms.keys.filter(x => x !== key) : V.ms.keys.concat([key]);
      V.sel = null;
    } else { V.ms = {kind: null, keys: []}; V.sel = {chip: key, fid: f, strip: s, slot: k}; }
    render();
  }
  function stripClick(ev, s){
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey){
      if (V.ms.kind !== "strips") V.ms = {kind: "strips", keys: []};
      if (ev.shiftKey && V.ms.keys.length){ const all = audioStrips(), a = all.indexOf(V.ms.keys[V.ms.keys.length - 1]), b = all.indexOf(s);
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
      ["—"], ["Remove from " + h(mxName(s)), () => doRemove(s, k, f)], ["Move to " + SL(k === "pre" ? "post" : "pre"), () => doFlip(s, k, f)],
      ow > 1 ? ["Make independent here", () => doUnshare(s, k, f)] : null].concat(eyeItem(chipKey(f, s, k), f)).filter(Boolean)); }
  function stripMenu(ev, s){ ev.preventDefault();
    ctx(ev, sname(s), [
      ["Select all colours", () => selStrips(o => o.t === "Group", "Colours")], ["Select all inputs", () => selStrips(o => o.t === "HardwareAudioSource", "Inputs")],
      ["Select all instruments", () => selStrips(o => o.t === "PluginAudioSource", "Instruments")], ["Select all buses", () => selStrips(o => o.t === "AudioBus", "Buses")],
      ["Select every audio strip", () => selStrips(() => true, "All strips")]].concat(eyeItem(null, s)).concat(sendMenuItems(s))); }
  function sendMenuItems(s){   // the sends of this strip; a selection of strips that holds it: paste onto all of them
    const several = V.ms.kind === "strips" && V.ms.keys.length > 1 && V.ms.keys.includes(s), L = teSendItems(several ? V.ms.keys : [s], several);
    return L.length ? [["—"]].concat(L.map(it => [it[0], it[1], it[2]])) : []; }
  function ctx(ev, title, items){ const c = $("plctx"); c.innerHTML = `<div class="h">${title}</div>` + items.map((it, i) => it[0] === "—" ? "<hr>" : `<div data-i="${i}"${it[2] === "off" ? ' class="off" style="opacity:.4"' : ""}>${it[0]}</div>`).join("");
    c.style.left = Math.min(ev.clientX, innerWidth - 280) + "px"; c.style.top = Math.min(ev.clientY, innerHeight - 40 - items.length * 26) + "px"; c.style.display = "block";
    c.querySelectorAll("[data-i]").forEach(d => d.onclick = () => { const f = items[+d.dataset.i][1]; if (!f) return; hideCtx(); f(); }); }
  function hideCtx(){ const c = $("plctx"); if (c) c.style.display = "none"; }

  /* ---------- batch operations: ONE commit + one grouped Changes row each ---------- */
  function batchRemove(){ const L = msFx(); if (!L.length) return;
    commit(() => { const u = []; L.forEach(([f, s, k]) => { if ((chainOf(s, k) || []).includes(f)){ removeAt(s, k, f); u.push(s, f); } }); batch("Remove " + L.length + " effect slot(s)", u); });
    V.ms = {kind: null, keys: []}; toast("Removed " + L.length + " effect slot(s)", "One undo step (Ctrl+Z)."); }
  function batchSlot(to){ const L = msFx().filter(c => c[2] !== to), go = L.filter(([f, s]) => chainOf(s, to) && !chainOf(s, to).includes(f));
    if (!go.length) return say("Nothing to move (already " + SL(to) + ").");
    commit(() => { const u = []; go.forEach(([f, s, k]) => { putList(s, k, chainOf(s, k).filter(x => x != f)); insertAt(s, to, f, null); u.push(s); }); batch("Move " + go.length + " effect(s) to " + SL(to), u); });
    V.ms = {kind: "fx", keys: go.map(([f, s]) => chipKey(f, s, to))}; toast("Moved " + go.length + " to " + SL(to), (L.length - go.length) ? (L.length - go.length) + " skipped (already there)" : "One undo step (Ctrl+Z)."); }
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

  /* ---------- capture / maker ---------- */
  async function api(path, body){ const r = await fetch(path, {method: "POST", headers: {"Content-Type": "application/json", "X-TE": "1"}, body: JSON.stringify(body || {})}); return r.json(); }
  async function capture(source){
    V.msg = "Reading…"; render();
    try { const r = await api("/api/plugins/capture", {source});
      if (r.cancelled){ V.msg = null; render(); return; }
      if (!r.ok){ V.msg = "⚠ " + (r.error || "failed"); render(); return; }
      if (r.plugins){ PL = r.plugins; window.LP_PLUGINS = PL; LIB = byKey(); }
      V.msg = `From ${h(r.source)}: ${(r.added || []).length} new in the library · ${r.same || 0} already known · ${(r.skipped || []).length} not copyable`
        + ((r.added || []).length ? "<br>New: " + r.added.map(a => h(a.name || a.key)).join(", ") : "")
        + ((r.skipped || []).length ? "<br>Not copyable: " + r.skipped.map(a => h(a.name) + " (" + h(a.why) + ")").join(", ") : "");
    } catch (e){ V.msg = "⚠ " + h(e.message); }
    render();
  }
  async function setMaker(code){ const v = ($("plmk") || {}).value || "";
    const r = await api("/api/plugins/meta", {kind: "makers", key: code, value: v.trim()});
    if (r.ok && r.plugins){ PL = r.plugins; window.LP_PLUGINS = PL; LIB = byKey(); } else say(r.error || "failed"); render(); }
  async function setName(key){ const v = ($("plnm") || {}).value || "";      // a friendly name shown by the editor only; empty = the original name; the project file is never changed
    const r = await api("/api/plugins/meta", {kind: "names", key, value: v.trim()});
    if (r.ok && r.plugins){ PL = r.plugins; window.LP_PLUGINS = PL; LIB = byKey(); } else say(r.error || "failed");
    render(); if (typeof renderPanel === "function") renderPanel(); if (typeof renderMixer === "function") renderMixer(); }
  window.plFriendly = fid => { const k = keyOf(fid); return (k && (PL.names || {})[k]) || ""; };

  /* ---------- rendering ---------- */
  const root = document.createElement("div"); root.id = "plroot";
  root.innerHTML = `<div class="plbar"><b>🔌 Plugins</b><span class="plseg"><button data-v="chains">Chains</button><button data-v="lib">Library</button></span>
    <span class="plhint">Click = select · Ctrl/Shift+click = multi-select · right-click = Select all …</span><span style="flex:1"></span>
    <button id="plcap" title="Add the plugins of a real Loopy export to the library. This happens at once (the library is not part of the project); only the library files in app\\plugins\\ are written.">⟳ Refresh library…</button>
    <button id="plundo" title="Ctrl+Z">↶ Undo</button><button id="plclose">Close (Esc)</button></div>
    <div class="plbody"><div id="plmain"></div><div id="plside"></div></div><div id="plctx"></div>`;
  document.body.appendChild(root);
  const $ = id => document.getElementById(id);
  root.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { V.view = b.dataset.v; render(); });
  $("plclose").onclick = () => closeBtn(); $("plundo").onclick = () => undo();
  $("plcap").onclick = () => { V.sel = {capture: true}; render(); };
  root.addEventListener("click", e => { if (!e.target.closest("#plctx")) hideCtx(); });
  function say(t){ toast(t, ""); }

  function render(){
    if (!root.classList.contains("on")) return;
    root.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === V.view));
    $("plmain").innerHTML = (PL.error ? `<div class="plwarn">Plugin library could not be read: ${h(PL.error)}</div>` : "") + (V.view === "lib" ? renderLib() : renderChains());
    $("plside").innerHTML = renderSide();
    wire();
  }
  function renderChains(){
    const rows = audioStrips().map(s => {
      const o = mo(s), nw = isNewStrip(s), selS = V.ms.kind === "strips" && V.ms.keys.includes(s);
      const slot = k => { const L = chainOf(s, k);
        if (!L) return `<span class="plnone">no ${SL(k)} list</span>`;
        return L.map(f => { const ow = fxOwners(f).length, key = chipKey(f, s, k), sel = (V.ms.kind === "fx" && V.ms.keys.includes(key)) || (V.sel && V.sel.chip === key);
          const st = mo(f) || {}, nwf = !isOrig(f);
          return `<span class="plchip${sel ? " sel" : ""}${ow > 1 ? " shared" : ""}${st.on === false ? " off" : ""}${nwf ? " new" : ""}" data-chip="${h(key)}" title="${h(fxName(f) + letter(f))} ${nwf ? "· new" : ""}${ow > 1 ? " · SHARED on " + ow + " strips: on/off + settings apply everywhere" : ""}">${h(fxName(f))}${h(letter(f))}${ow > 1 ? " ⛓" + ow : ""}</span>`; }).join("") || `<span class="plnone">—</span>`; };
      return `<div class="plrow${selS ? " sel" : ""}${V.sel && V.sel.strip == s && !V.sel.chip ? " cur" : ""}"><div class="plsn" data-strip="${h(s)}">${sname(s)}<small>${h(TNAME[o.t] || o.t)}${nw ? " · new" : ""}</small></div>
        <div class="plsl"><i>pre</i>${slot("pre")}</div><div class="plsl"><i>post</i>${slot("post")}</div></div>`; }).join("");
    const midi = mxOrder().filter(id => (mo(id) || {}).t === "PluginMIDISource").map(id => `<div class="plrow"><div class="plsn">🎼 ${h(mxName(id))}<small>MIDI plugin${isNewStrip(id) ? " · new" : ""}</small></div><div class="plsl" style="grid-column:span 2">→ ${(mo(id).dest || []).map(d => { const dd = mo(d) || {}; return dd.group ? sname(dd.group) : h(dd.targetName || mxName(dd.targetId) || "?"); }).join(", ") || "—"}</div></div>`).join("");
    return `<div class="plchains">${rows}${midi ? `<h4>MIDI plugins</h4>${midi}` : ""}</div>`;
  }
  function libRows(){
    const q = V.q.toLowerCase();
    return PL.entries.filter(e => (V.type === "all" || e.type === V.type) && (!q || (e.name + " " + makerOf(e) + " " + e.identifier).toLowerCase().includes(q)));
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
    const fileInst = Object.keys(MO).filter(id => MO[id].t === "PluginAudioSource");
    const rows = libRows().map(e => { const sel = V.sel && V.sel.key === e.key;
      return `<tr class="${sel ? "sel" : ""}" data-key="${h(e.key)}"><td>${TYI[e.type] || ""}</td><td><b>${h(e.name)}</b>${auType(e.identifier) ? ` <small class="mut" title="${h(e.identifier)}">${h(auType(e.identifier))}</small>` : ""}${e.preset ? ` <small>${h(e.preset)}</small>` : ""}${e.captured ? ` <small class="cap">captured</small>` : ""}</td>
        <td>${makerOf(e) ? h(makerOf(e)) : `<span class="mut">${h(e.code || "")} ?</span>`}</td><td><small>${h(e.form || "")}${e.stateOk ? "" : " ⚠ state file missing"}</small></td>
        <td>${usageCell(e)}</td></tr>`; }).join("");
    return `<div class="pltools"><span class="plseg">${["all", "fx", "inst", "midi"].map(t => `<button data-ty="${t}" class="${V.type === t ? "on" : ""}">${t === "all" ? "All" : TYI[t] + " " + TYN[t] + "s"}</button>`).join("")}</span>
      <input id="plq" placeholder="Search name / maker" value="${h(V.q)}"></div>
      <div class="note" id="pllibnote">The library belongs to the editor, not to this project. Refreshing it, naming a maker and removing an entry happen <b>at once</b> and are not part of Changes or the save. Nothing in the open project changes.</div>
      ${V.removed ? `<div class="plmsg">Removed <b>${h(V.removed.name)}</b> from the library. <button data-do="unremove">Undo</button></div>` : ""}
      ${unknown.length ? `<div class="plwarn">${unknown.length} plugin(s) in this file are not in the library (${unknown.map(u => h(u.title || u.identifier) + (u.type && u.type !== "fx" ? " as " + h(kindOf(u.type)) : "") + (u.count > 1 ? " \u00D7" + u.count : "")).join(", ")}). <button data-cap="open">Capture from this file</button></div>` : ""}
      <table class="pllib"><tr><th></th><th>Plugin</th><th>Maker</th><th>State</th><th>Used in this file (refs index)</th></tr>${rows}</table>
      ${(V.type === "all" || V.type === "inst") && fileInst.length ? `<h4>🎹 Instruments in this file (copyable)</h4><table class="pllib">${fileInst.map(id => `<tr class="${V.sel && V.sel.copyOf == id ? "sel" : ""}" data-inst="${h(id)}"><td>🎹</td><td><b>${h(MO[id].name)}</b></td><td colspan="3">${swatch(id)} ${(PL.used[id] || {}).key ? "in the library" : (PL.used[id] || {}).known ? "plugin is in the library (this instance has its own settings)" : `<span class="mut">not in the library yet: a copy of ${h(MO[id].name)} is still possible</span>`}</td></tr>`).join("")}</table>` : ""}`;
  }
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
    if (V.sel && V.sel.capture) return `<h3>⟳ Refresh library</h3><p class="note">Reads a real Loopy Pro export (build 725) and adds every plugin or saved state the library does not know yet. Rows are copied verbatim; state files go to the library's plugin_states folder. No .lpproj is written.</p>
      <button data-cap="open">Capture from this file (${h((window.TE || {}).file || "")})</button> <button data-cap="pick">Pick an export…</button>${V.msg ? `<div class="plmsg">${V.msg}</div>` : ""}<p class="note">Library folder: ${h(PL.dir)}</p>`;
    if (V.ms.kind === "fx" && V.ms.keys.length) return sideBatchFx();
    if (V.ms.kind === "strips" && V.ms.keys.length) return sideBatchStrips();
    if (V.sel && V.sel.chip) return sideChip();
    if (V.sel && (V.sel.key || V.sel.copyOf)) return sideEntry();
    if (V.sel && V.sel.strip) return `<h3>${sname(V.sel.strip)}</h3><p class="note">Pick a plugin in the Library to add it here, or click an effect to change it. Ctrl/Shift+click strips to add one plugin to many.</p>${visBtn(V.sel.strip)}<button data-go="lib">Open the Library →</button>`;
    return `<h3>Plugins</h3><p class="note"><b>Chains</b>: every audio strip with its pre- and post-fader effects. ⛓N = one shared instance on N strips (on/off and settings apply everywhere; only the slot is per strip).<br><b>Library</b>: every plugin the editor can add, and where the open file uses it.</p>`;
  }
  function sideChip(){ const {fid: f, strip: s, slot: k} = V.sel, ow = fxOwners(f), st = mo(f) || {}, key = keyOf(f);
    return `<h3>${h(fxName(f) + letter(f))}</h3><p class="note">${isOrig(f) ? "" : "new (gets its id when you save) · "}${key ? "library: " + h((LIB[key] || {}).name || key) : (PL.used[f] || {}).known ? "plugin is in the library (own settings)" : "not in the library"} · ${st.on === false ? "off" : "on"}</p>
      ${ow.length > 1 ? `<div class="plshared">⛓ Shared instance on ${ow.length} strips: ${ow.map(([x, w]) => sname(x) + " " + SL(w)).join(", ")}.<br>On/off and every parameter are the same everywhere. Only the slot (pre/post and position) is per strip.</div>` : ""}
      <div class="plbtns"><button data-op="left">◀ Earlier</button><button data-op="right">Later ▶</button><button data-op="flip">→ ${SL(k === "pre" ? "post" : "pre")}</button>
      ${ow.length > 1 ? `<button data-op="unshare">Make independent here</button>` : ""}<button data-op="remove" class="danger">Remove from ${h(mxName(s))}</button></div>${visBtn(f)}`; }
  // pending changes that still need this library entry (a new effect / instrument / MIDI plugin made from it): the removal is refused
  function libNeeded(key){
    const hit = X => Object.values((X && X.mx && X.mx.add) || {}).some(o => o && o.lib === key);
    return hit(E) || hit(E.ap || null);
  }
  const rmBtn = e => `<div class="plbtns"><button data-do="rmlib" class="danger" title="Takes the entry and its own state file out of the library. Undo puts both back. No project is changed.">Remove from library</button></div>`;
  async function removeLib(key){
    if (libNeeded(key)) return say("Not removed: a change you made (not saved yet) still uses " + ((LIB[key] || {}).name || key) + ". Remove that change first.");
    const r = await api("/api/plugins/remove", {key});
    if (!r.ok) return say(r.error || "failed");
    if (r.plugins){ PL = r.plugins; window.LP_PLUGINS = PL; LIB = byKey(); }
    V.removed = {token: r.token, name: r.name}; V.sel = null; render();
  }
  async function unremoveLib(){
    if (!V.removed) return;
    const r = await api("/api/plugins/restore", {token: V.removed.token});
    if (!r.ok) return say(r.error || "failed");
    if (r.plugins){ PL = r.plugins; window.LP_PLUGINS = PL; LIB = byKey(); }
    toast("Put back in the library", r.name); V.removed = null; render();
  }
  function sideEntry(){
    if (V.sel.copyOf) return `<h3>🎹 ${h(MO[V.sel.copyOf].name)}</h3><p class="note">Adds a new instrument strip: a copy of this instance with its own instance id and its own plugin state.</p>
      <label>Plays into colour <select id="plcol">${colourOpts(V.inst.colour)}</select></label><div class="plbtns"><button data-do="inst">Add instrument</button></div>`;
    const e = LIB[V.sel.key]; if (!e) return "";
    const mk = (e.form === "builtin" ? `<p class="note">Maker: ${h(makerOf(e))}</p>` : `<div class="pltool"><input id="plmk" value="${h(makerOf(e))}" placeholder="Maker for code ${h(e.code || "")}"><button data-do="maker">Save maker</button></div>`)
      + `<div class="pltool"><input id="plnm" value="${h(((PL.names || {})[e.key]) || "")}" placeholder="${h(e.orig || e.name)}"><button data-do="name">Save name</button></div>`;
    if (e.type === "inst") return `<h3>🎹 ${h(e.name)}</h3>${mk}<label>Plays into colour <select id="plcol">${colourOpts(V.inst.colour)}</select></label><div class="plbtns"><button data-do="instlib">Add instrument</button></div>${rmBtn(e)}`;
    if (e.type === "midi") return `<h3>🎼 ${h(e.name)}</h3>${mk}<label>Drives <select id="plmk2"><option value="plugin"${V.midi.kind === "plugin" ? " selected" : ""}>an instrument</option><option value="group"${V.midi.kind === "group" ? " selected" : ""}>a colour</option></select></label>
      <select id="plmt">${V.midi.kind === "group" ? colourOpts(V.midi.target) : `<option value="">— pick —</option>` + mxOrder().filter(id => (mo(id) || {}).t === "PluginAudioSource").map(id => `<option value="${h(id)}"${V.midi.target == id ? " selected" : ""}>${h(mxName(id))}${isNewStrip(id) ? " (new)" : ""}</option>`).join("")}</select>
      <div class="plbtns"><button data-do="midi">Add MIDI plugin</button></div>${rmBtn(e)}`;
    const A = V.add, inst = instancesOfKey(e.key);
    return `<h3>🎛 ${h(e.name)}</h3>${mk}${e.preset ? `<p class="note">Saved state: ${h(e.preset)}</p>` : ""}
      <div class="plmodes">${[["new", "New instance (default)"], ["copy", "Copy of an instance"], ["share", "Share an instance"]].map(([m, t]) => `<label><input type="radio" name="plm" value="${m}"${A.mode === m ? " checked" : ""}${m !== "new" && !inst.length ? " disabled" : ""}> ${t}</label>`).join("")}</div>
      ${A.mode !== "new" ? `<select id="plsrc"><option value="">— instance —</option>${inst.map(f => `<option value="${h(f)}"${A.src == f ? " selected" : ""}>${h(fxName(f) + letter(f))} on ${fxOwners(f).map(([s]) => h(mxName(s))).join(", ")}</option>`).join("")}</select>` : ""}
      ${A.mode === "share" ? `<div class="plshared">Shared: on/off and every parameter apply on all its strips; only the slot is per strip.</div>` : ""}
      <label>Strip <select id="plstrip">${stripOpts(A.strip)}</select></label>
      <span class="plseg">${["pre", "post"].map(k => `<button data-slot="${k}" class="${A.slot === k ? "on" : ""}"${A.strip && !chainOf(A.strip, k) ? " disabled" : ""}>${SL(k)}</button>`).join("")}</span>
      ${posPicker()}<div class="plbtns"><button data-do="fx" class="primary">Add</button></div>${rmBtn(e)}`;
  }
  function sideBatchFx(){ const L = msFx();
    return `<h3>${L.length} effect slot(s) selected</h3><div class="pllist">${L.map(([f, s, k]) => `<div>${h(fxName(f) + letter(f))} · ${sname(s)} · ${SL(k)}</div>`).join("")}</div>
      <div class="plbtns"><button data-b="pre">All → pre-fader</button><button data-b="post">All → post-fader</button><button data-b="remove" class="danger">Remove all</button><button data-b="clear">Clear selection</button></div>${visBatch()}<p class="note">Each button = one undo step and one grouped row in Changes.</p>`; }
  function sideBatchStrips(){ const B = V.batch, fx = PL.entries.filter(e => e.type === "fx"), inst = B.key ? instancesOfKey(B.key) : allFx();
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
    q("[data-key]", el => el.onclick = () => { V.sel = {key: el.dataset.key}; V.add.mode = "new"; V.add.src = null; V.add.pos = null; V.ms = {kind: null, keys: []}; render(); });
    q("[data-inst]", el => el.onclick = () => { V.sel = {copyOf: el.dataset.inst}; V.ms = {kind: null, keys: []}; render(); });
    q("[data-v]", el => { const f = el.onclick; el.onclick = () => { V.ms = {kind: null, keys: []}; f(); }; });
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
    on("plstrip", "onchange", e => { V.add.strip = e.target.value || null; V.add.pos = null; if (V.add.strip && !chainOf(V.add.strip, V.add.slot)) V.add.slot = V.add.slot === "pre" ? "post" : "pre"; render(); });
    on("plsrc", "onchange", e => { V.add.src = e.target.value || null; render(); });
    on("plcol", "onchange", e => { V.inst.colour = e.target.value || null; });
    on("plmk2", "onchange", e => { V.midi.kind = e.target.value; V.midi.target = null; render(); });
    on("plmt", "onchange", e => { V.midi.target = e.target.value || null; });
    on("plbk", "onchange", e => { V.batch.key = e.target.value || null; V.batch.src = null; render(); });
    on("plbsrc", "onchange", e => { V.batch.src = e.target.value || null; });
    q("[data-do]", el => el.onclick = () => { const d = el.dataset.do;
      if (d === "fx") doAddFx(); else if (d === "inst") doAddInst({copyOf: V.sel.copyOf}); else if (d === "instlib") doAddInst({lib: V.sel.key});
      else if (d === "midi") doAddMidi({lib: V.sel.key}); else if (d === "maker") setMaker((LIB[V.sel.key] || {}).code); else if (d === "name") setName(V.sel.key);
      else if (d === "rmlib") removeLib(V.sel.key); else if (d === "unremove") unremoveLib(); });
    q("[data-op]", el => el.onclick = () => { const {fid: f, strip: s, slot: k} = V.sel, d = el.dataset.op;
      if (d === "left") doMove(s, k, f, -1); else if (d === "right") doMove(s, k, f, 1); else if (d === "flip"){ doFlip(s, k, f); V.sel = null; render(); }
      else if (d === "unshare"){ doUnshare(s, k, f); V.sel = null; render(); } else if (d === "remove"){ doRemove(s, k, f); V.sel = null; render(); } });
    q("[data-b]", el => el.onclick = () => { const d = el.dataset.b;
      if (d === "remove") batchRemove(); else if (d === "pre" || d === "post") batchSlot(d); else if (d === "add") batchAdd(); else { V.ms = {kind: null, keys: []}; render(); } });
  }

  function close(){ root.classList.remove("on"); hideCtx(); }
  // build 7: Close / Esc go back to the page you came from (lib\page_nav.js); the page itself closes through close()
  function closeBtn(){ if (typeof teNavClose === "function") teNavClose("plugins"); else close(); }
  window.addEventListener("keydown", e => {
    if (!root.classList.contains("on")) return;
    e.stopImmediatePropagation();
    const k = e.key.toLowerCase(), typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "checkbox" && e.target.type !== "radio";
    if (e.key === "Escape"){ e.preventDefault(); if (V.ms.keys.length || V.sel){ V.ms = {kind: null, keys: []}; V.sel = null; render(); } else closeBtn(); }
    else if ((e.ctrlKey || e.metaKey) && !typing && (k === "z" || k === "y")){ e.preventDefault(); (k === "y" || e.shiftKey) ? redo() : undo(); }
  }, true);
  const _ac = afterChange;
  afterChange = function(){ _ac(); render(); };   // the editor's undo / redo / commit redraw this view too

  const btn = document.createElement("button"); btn.className = "tb"; btn.id = "plbtn";
  btn.textContent = "🔌 Plugins…"; btn.title = "Add, copy, share, move or remove plugins (effects, AUv3 instruments, MIDI plugins)";
  const openRaw = () => { root.classList.add("on"); render(); };
  btn.onclick = openRaw;
  const cvb = document.getElementById("cvbtn"), ldb = document.getElementById("btnload");
  if (cvb) cvb.insertAdjacentElement("afterend", btn); else (ldb || anchor).parentNode.insertBefore(btn, ldb || anchor);
  window.PLUGINS_TAB = {open: openRaw, close, isOpen: () => root.classList.contains("on"), V, render, keyOf, libNeeded, removeLib, unremoveLib};
})();
