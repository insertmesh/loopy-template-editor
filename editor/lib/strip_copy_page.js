/* ---------- TE-163: duplicate, copy and paste whole mixer strips; paste effects and sends ----------
   A copy is a new strip in E.mx.add like any other new strip, with new effect, send and MIDI destination objects (lib/mixer_new_page.js sends it,
   the writer makes a strip of the file again from its own row). What is copied is a snapshot of the strip as the editor shows it, so it stays usable
   after the original is changed or deleted. Widget actions and controller bindings are not touched. One operation = one commit = one undo step. */
let teStripClip = null;   // [snapshot, ...] of the copied strips, in mixer order
let teCopyN = 0;
const teCopyable = id => { const o = mo(id); return !!o && TE_STRIP_KINDS.includes(o.t) && !isDelMx(id); };
const teTakesFx = id => teCopyable(id) && mo(id).t !== "PluginMIDISource";
const teCopyClone = o => JSON.parse(JSON.stringify(o));

function teSnapFx(fid){
  const f = mo(fid), data = teCopyClone(f);
  ["owners", "isNew", "id0", "lib", "copyOf", "blobFrom", "dropResource"].forEach(k=>delete data[k]);
  Object.assign(data, {t: "Effect", on: f.on !== false, hidden: mxHiddenOf(fid), frozen: true});
  if (MO[fid]){ const p = ((E.mx || {}).p || {})[fid] || {}; if (p.lib) data.lib = p.lib; else data.copyOf = String(p.blobFrom || fid); }
  else { const src = mxSrcOf(fid); if (src && src.lib) data.lib = src.lib; else if (src) data.copyOf = String(src.blobFrom); }
  return {id: fid, data};
}
function teSnapPart(id){   // a send or a MIDI destination
  const data = teCopyClone(mo(id)); delete data.isNew;
  if (MO[id]) data.dupOf = String(id);
  return {id, data};
}
function teSnapStrip(id){
  const o = mo(id), data = teCopyClone(o), there = x => !!mo(x) && !isDelMx(x);
  ["owners", "isNew", "id0", "blobFrom", "dropResource", "placeholder"].forEach(k=>delete data[k]);
  if (teMxAdd()[id] && teMxAdd()[id].placeholder) data.placeholder = true;
  if (MO[id]){   // a strip of the file: the copy is made from its row
    data.dupOf = String(id); delete data.lib; delete data.copyOf;
    const p = ((E.mx || {}).p || {})[id] || {}; if (p.lib) data.lib = p.lib; else if (p.blobFrom) data.copyOf = String(p.blobFrom);
  }
  data.name = mxStored(id); data.hidden = mxHiddenOf(id);
  return {data, au: o.au ? teAu(o.au) : "",
    pre: (o.pre || []).filter(there).map(teSnapFx), post: (o.post || []).filter(there).map(teSnapFx),
    sends: (o.sends || []).filter(there).map(teSnapPart), dest: (o.dest || []).filter(there).map(o.t === "PluginMIDISource" ? teSnapPart : x=>({id: x, keep: true}))};
}

/* The name of a copied bus: a letter, "Slim21" -> "Slim21 B", "Slim21 C" ... "Slim21 Z", "Slim21 AA". A letter (or number) at the
   end of a name counts as a copy's mark only when a strip with the name before it exists ("MON A" without a "MON" -> "MON A B"); two letters only
   when that base has reached Z. Hardware inputs and plugin strips never come here: Loopy stores the same name for every copy and adds the letters on screen (fxLetter). */
const teCopyMark = n => n <= 26 ? String.fromCharCode(64 + n) : String.fromCharCode(64 + Math.floor((n - 1) / 26)) + String.fromCharCode(65 + (n - 1) % 26);
function teCopyName(name, used){
  const low = s => String(s).toLowerCase();
  if (!used.has(low(name))){ used.add(low(name)); return name; }
  const m = String(name).match(/^(.*\S) ([a-z]{1,2}|\d+)$/i);
  const base = m && used.has(low(m[1])) && (/^\d+$/.test(m[2]) || m[2].length === 1 || used.has(low(m[1] + " Z"))) ? m[1] : String(name);
  let n = 2; while (used.has(low(base + " " + teCopyMark(n)))) n++;
  used.add(low(base + " " + teCopyMark(n))); return base + " " + teCopyMark(n);
}
const TE_PLUGIN_STRIPS = ["PluginAudioSource", "PluginMIDISource"];
const teUsedNames = () => new Set(mxOrder().map(id=>String(mxStored(id)).toLowerCase()));

const teNewFx = x => { const id = mxNew(teCopyClone(x.data)); E.mx.add[id].hidden = x.data.hidden; return id; };
const teSendBusThere = x => !!mo(x.data.bus) && !isDelMx(x.data.bus);
const teNewPart = x => mxNew(teCopyClone(x.data));
/* one new strip from a snapshot (inside a commit). aus: the plugin instance ids of this copy, so that an instrument and its MIDI strip stay one */
function teMakeStrip(snap, used, aus, share){
  const fx = x => share && mo(x.id) && !isDelMx(x.id) ? x.id : teNewFx(x);
  const data = teCopyClone(snap.data);
  if (data.t === "AudioBus") data.name = teCopyName(data.name, used);
  if (snap.au){ aus[snap.au] = aus[snap.au] || "new-" + Date.now() + "-" + (++teCopyN); data.au = aus[snap.au]; }
  data.pre = snap.pre.map(fx); data.post = snap.post.map(fx);
  data.sends = snap.sends.filter(teSendBusThere).map(teNewPart);
  if (snap.data.t === "PluginMIDISource") data.dest = snap.dest.map(teNewPart);
  const id = mxNew(data);
  E.mx.add[id].hidden = snap.data.hidden;   // mxNew starts new strips hidden; a copy is as the original
  return id;
}
function teAfterCopy(ids){ mxM = {kind: null, keys: []}; if (ids.length) mxSelect(ids[0]); }

function teDuplicate(ids, copies, share){
  const L = mxOrder().filter(id=>ids.map(String).includes(String(id)) && teCopyable(id)), snaps = L.map(teSnapStrip), made = [];
  if (!L.length) return made;
  commit(()=>{
    const used = teUsedNames(), aus = [], order = mxOrderEdit();
    L.forEach((orig, i)=>{ let after = orig;
      for (let k = 0; k < copies; k++){
        const id = teMakeStrip(snaps[i], used, aus[k] = aus[k] || {}, share);
        order.splice(order.indexOf(after) + 1, 0, id); after = id; made.push(id);
      } });
  });
  teAfterCopy(made);
  return made;
}
function teCopyStrips(ids){
  const L = mxOrder().filter(id=>ids.map(String).includes(String(id)) && teCopyable(id));
  if (L.length) teStripClip = L.map(teSnapStrip);
  if (L.length && tab === "m") renderPanel();   // "Paste strip" in the panel is possible now
  return L.length;
}
function tePasteStrips(){
  if (!teStripClip) return [];
  const made = [];
  commit(()=>{
    const used = teUsedNames(), aus = {}, order = mxOrderEdit();
    teStripClip.forEach(snap=>{
      const id = teMakeStrip(snap, used, aus, false), sec = MX.secOf[snap.data.t], last = order.map(secOf).lastIndexOf(sec);   // as "Add to the mixer" does
      if (last >= 0) order.splice(last + 1, 0, id);
      else { const si = MX.sections.findIndex(s=>s[0] === sec); const at = order.findIndex(x=>MX.sections.findIndex(s=>s[0] === secOf(x)) > si); order.splice(at < 0 ? order.length : at, 0, id); }
      made.push(id);
    });
  });
  teAfterCopy(made);
  return made;
}
const teCanPasteFx = ids => !!teStripClip && teStripClip.length === 1 && teStripClip[0].data.t !== "PluginMIDISource" && ids.some(teTakesFx);
function tePasteFx(ids){
  const L = ids.filter(teTakesFx); if (!teCanPasteFx(L)) return 0;
  const snap = teStripClip[0];
  commit(()=>L.forEach(t=>{
    // a send to a bus the strip already sends to stays the same send in its place (new level and position), so actions on it keep working;
    // new sends go to the end (the save only appends to a strip's sends)
    const had = (mo(t).sends || []).filter(x=>mo(x) && !isDelMx(x)), kept = new Set(), fresh = [];
    snap.sends.filter(x=>teSendBusThere(x) && String(x.data.bus) !== String(t)).forEach(x=>{
      const s = had.find(v=>!kept.has(v) && String(mo(v).bus) === String(x.data.bus)); if (s === undefined){ fresh.push(teNewPart(x)); return; }
      const o = mo(s), d = {}; kept.add(s);
      ["amount", "pos"].forEach(k=>{ if (o[k] !== x.data[k]) d[k] = x.data[k]; });
      if (Object.keys(d).length) mxPut(s, d);
    });
    const sends = had.filter(v=>kept.has(v)).concat(fresh);
    mxPut(t, {pre: snap.pre.map(teNewFx), post: snap.post.map(teNewFx), sends});
  }));
  return L.length;
}

/* ---- copy sends of a strip, paste them onto other strips (own clipboard; effects are never touched) ---- */
let teSendClip = null;   // [{bus name, snapshot}, ...] in the order of the source strip(s); one per bus
const teTakesSends = id => { const o = mo(id); return !!o && !isDelMx(id) && !!o.sends && o.t !== "MasterOutputChannel" && teMxStripOk(id); };
const teLiveSends = id => ((mo(id) || {}).sends || []).filter(x => !!mo(x) && !isDelMx(x));
function teCopySends(sids){
  const want = sids.map(String), seen = new Set(), out = [];
  mxOrder().forEach(s => teLiveSends(s).forEach(x => {
    const bus = String(mo(x).bus); if (!want.includes(String(x)) || seen.has(bus)) return;
    seen.add(bus); out.push({name: mxName(mo(x).bus), snap: teSnapPart(x)}); }));
  if (!out.length) return 0;
  teSendClip = out;
  toast(out.length === 1 ? "Send copied" : out.length + " sends copied", out.map(c => c.name + " " + pct(c.snap.data.amount)).join(", "));
  if (tab === "m") renderPanel();   // "Paste sends" in the panel is possible now
  return out.length;
}
/* added after the sends a strip has, in the copied order; a send to the same bus takes the copied settings and stays where it is */
function tePasteSends(ids){
  const L = ids.filter(teTakesSends); if (!teSendClip || !L.length) return 0;
  const skipped = [], plan = [];
  L.forEach(t => {
    const had = teLiveSends(t), put = [], fresh = [];
    teSendClip.forEach(c => {
      const d = c.snap.data, bus = String(d.bus);
      if (!teMxBusOk(d.bus)) return skipped.push(mxName(t) + " → " + c.name + " (bus deleted)");
      if (bus === String(t)) return skipped.push(mxName(t) + " → " + c.name + " (a bus cannot send to itself)");
      const s = had.find(v => String(mo(v).bus) === bus); if (s === undefined) return fresh.push(c.snap);
      const o = mo(s), ch = {};
      ["amount", "pos", "title"].forEach(k => { if (d[k] !== undefined && o[k] !== d[k]) ch[k] = d[k]; });
      if (Object.keys(ch).length) put.push([s, ch]);
    });
    if (put.length || fresh.length) plan.push({t, put, fresh});
  });
  if (plan.length) commit(() => plan.forEach(x => {
    x.put.forEach(([s, ch]) => mxPut(s, ch));
    if (x.fresh.length) mxPut(x.t, {sends: mo(x.t).sends.concat(x.fresh.map(teNewPart))});
  }));
  toast("Sends pasted on " + plan.length + " strip(s)", (skipped.length ? "Skipped: " + skipped.join(", ") + ". " : "") + (plan.length ? "Ctrl+Z = undo" : "Nothing changed."));
  return plan.length;
}
function teSendItems(ids, several){
  const L = ids.filter(teHasSendRow); if (!L.length) return [];
  return several ? [tePasteSendsItem(L)] : [teCopyAllItem(L[0]), tePasteSendsItem(L)];
}
const teHasSendRow = id => { const o = mo(id); return !!o && !!o.sends && o.t !== "MasterOutputChannel"; };
const teCanPasteSends = ids => !!teSendClip && ids.some(teTakesSends);
const teCopyAllItem = strip => teItem("Copy all sends", teLiveSends(strip).length, () => teCopySends(teLiveSends(strip)));
const tePasteSendsItem = ids => teItem("Paste sends", teCanPasteSends(ids), () => tePasteSends(ids));
/* the two buttons of the Mixer tab: sids = what "Copy sends" takes (none = greyed out), strips = where "Paste sends" puts them */
function teSendBtns(sids, strips){
  return `<button class="tb tbs" data-tesc="${sids.join(",")}" ${sids.length ? "" : "disabled"}>Copy sends</button><button class="tb tbs" data-tesp="${strips.join(",")}" ${teCanPasteSends(strips) ? "" : "disabled"}>Paste sends</button>`;
}
/* SW-07: the menu's strip entries as buttons of the Mixer tab (same labels, conditions and functions: teCopyItems) */
function teStripBtns(ids, several){
  return teCopyItems(ids, several).map((it, i)=>`<button class="tb tbs" data-testrip="${i}" data-ids="${ids.join(",")}" ${it[1] ? "" : "disabled"}>${it[0]}</button>`).join("");
}
function teStripBind(P){
  P.querySelectorAll("[data-testrip]").forEach(b => b.onclick = () => { const f = teCopyItems(b.dataset.ids.split(","), false)[+b.dataset.testrip][1]; if (f) f(); });
}
function teSendBind(P){
  teStripBind(P);
  teFxBind(P);
  P.querySelectorAll("[data-tesc]").forEach(b => b.onclick = () => teCopySends(b.dataset.tesc.split(",").filter(Boolean)));
  P.querySelectorAll("[data-tesp]").forEach(b => b.onclick = () => tePasteSends(b.dataset.tesp.split(",").filter(Boolean)));
}

function teDuplicateAsk(ids){
  const B = teSvShow('<h2>Duplicate</h2><div class="k">Copies</div><input type="number" id="tedupn" min="1" max="16" step="1" value="1">' +
    '<label class="pitem" style="color:#ddd"><input type="checkbox" id="tedupfx"> Share effects with the original</label>' +
    '<div class="row"><button class="tb" id="tedupno">Cancel</button><button class="tb primary" id="tedupgo">Duplicate</button></div>');
  document.getElementById("tedupn").value = "1"; document.getElementById("tedupfx").checked = false;
  document.getElementById("tedupno").onclick = closeModal;
  document.getElementById("tedupgo").onclick = ()=>{
    const n = Math.max(1, Math.min(16, Math.round(Number(document.getElementById("tedupn").value)) || 1)), share = !!document.getElementById("tedupfx").checked;
    closeModal(); teDuplicate(ids, n, share);
  };
  return B;
}

/* ---- TE-203: copy single effects, paste them onto strips (own clipboard). A paste is always a new, independent effect object with the copied
   settings and plugin state (teSnapFx, as for a copied strip), added at the end of a row; nothing that is there is replaced. ---- */
let teFxClip = null;   // [{row: "pre" | "post", snap}, ...] in mixer order; one per effect object
const teFxStrip = id => { const o = mo(id); return !!o && !isDelMx(id) && AUDIO_T.includes(o.t); };
const teSlot = (strip, id, where) => ({strip: String(strip), id: String(id), where});
function teCopyFx(slots){
  const order = mxOrder().map(String), seen = new Set(), out = [];
  const rowOf = s => { const o = mo(s.strip) || {}, w = (o[s.where] || []).includes(s.id) ? s.where : s.where === "pre" ? "post" : "pre"; return {w, i: (o[w] || []).indexOf(s.id)}; };
  slots.filter(s => !!mo(s.id)).map(s => { const r = rowOf(s); return {s, w: r.w, at: [order.indexOf(s.strip), r.w === "pre" ? 0 : 1, r.i]}; })
    .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2])
    .forEach(x => { if (seen.has(x.s.id)) return; seen.add(x.s.id); out.push({row: x.w, name: fxName(x.s.id) + fxLetter(x.s.id), snap: teSnapFx(x.s.id)}); });
  if (!out.length) return 0;
  teFxClip = out;
  toast(out.length === 1 ? "Effect copied" : out.length + " effects copied", out.map(c => c.name).join(", "));
  if (tab === "m") renderPanel();   // "Paste effect" in the panel is possible now
  return out.length;
}
/* row: "pre" / "post" = all into that row; none = each into the row it was copied from */
function tePasteCopiedFx(ids, row){
  const L = ids.filter(teFxStrip); if (!teFxClip || !L.length) return 0;
  commit(() => L.forEach(t => ["pre", "post"].forEach(w => {
    const add = teFxClip.filter(c => (row || c.row) === w).map(c => teNewFx(c.snap));
    if (add.length) mxPut(t, {[w]: (mo(t)[w] || []).concat(add)});
  })));
  toast((teFxClip.length > 1 ? "Effects" : "Effect") + " pasted on " + L.length + " strip(s)", "Ctrl+Z = undo");
  return L.length;
}
const tePasteFxWord = () => teFxClip && teFxClip.length > 1 ? "Paste effects" : "Paste effect";
const tePasteFxItem = (ids, row) => teItem(tePasteFxWord(), !!teFxClip && ids.some(teFxStrip), () => tePasteCopiedFx(ids, row));
const tePasteFxItems = ids => ids.some(teFxStrip) ? [tePasteFxItem(ids)] : [];
/* the buttons of the Mixer tab: slots = what "Copy effect" takes (none = no such button), strips = where "Paste effect" puts them */
function teFxBtns(slots, strips){
  const copy = slots.length ? `<button class="tb tbs" data-tecf="${slots.map(s => [s.strip, s.id, s.where].join("|")).join(",")}">${slots.length > 1 ? "Copy effects" : "Copy effect"}</button>` : "";
  return copy + `<button class="tb tbs" data-tepf="${strips.join(",")}" ${teFxClip && strips.some(teFxStrip) ? "" : "disabled"}>${tePasteFxWord()}</button>`;
}
function teFxBind(P){
  P.querySelectorAll("[data-tecf]").forEach(b => b.onclick = () => teCopyFx(b.dataset.tecf.split(",").map(x => teSlot(...x.split("|")))));
  P.querySelectorAll("[data-tepf]").forEach(b => b.onclick = () => tePasteCopiedFx(b.dataset.tepf.split(",").filter(Boolean)));
}

/* ---- the menu entries ---- */
const tePasteWord = () => teStripClip && teStripClip.length > 1 ? "Paste strips" : "Paste strip";
const teItem = (label, on, fn) => [label, on ? fn : null, on ? "" : "off"];
function teCopyItems(ids, several){
  const L = ids.filter(teCopyable);
  return [teItem("Duplicate…", L.length, ()=>teDuplicateAsk(L)),
    teItem(several ? "Copy strips" : "Copy strip", L.length, ()=>teCopyStrips(L)),
    teItem(tePasteWord(), !!teStripClip, ()=>tePasteStrips()),
    teItem("Paste effects and sends", teCanPasteFx(ids), ()=>tePasteFx(ids))];
}
function teWithMenu(change, run){   // the menu that `run` opens gets its items changed
  const _m = mxMenu;
  mxMenu = function(ev, title, items){ mxMenu = _m; const L = items.slice(); change(L); return _m.call(this, ev, title, L); };
  try { return run(); } finally { mxMenu = _m; }
}
(function(){
  const _sm = stripMenu;
  stripMenu = function(e, id){
    const args = arguments;
    return teWithMenu(L=>{ const at = L.findIndex(x=>Array.isArray(x) && x[0] === "Copy ID");
      L.splice(at > 0 ? at - 1 : L.length, 0, "-", ...teCopyItems([id], false), ...tePasteFxItems([id]), ...teSendItems([id], false)); }, ()=>_sm.apply(this, args));
  };
  const _mm = multiMenu;
  multiMenu = function(e, k){
    const args = arguments;
    if (mxM.kind === "send"){
      const sids = mxM.keys.map(x=>pk_(x).id), on = [...new Set(mxM.keys.map(x=>pk_(x).strip))];
      return teWithMenu(L=>{ const at = L.indexOf("-"); L.splice(at < 0 ? L.length : at, 0, "-", teItem("Copy sends", true, ()=>teCopySends(sids)), teCopyAllItem(pk_(k).strip), tePasteSendsItem(on)); }, ()=>_mm.apply(this, args));
    }
    if (mxM.kind === "fx"){
      const slots = mxM.keys.map(x=>teSlot(pk_(x).strip, pk_(x).id, pk_(x).x)), on = [...new Set(slots.map(s=>s.strip))];
      return teWithMenu(L=>{ const at = L.findIndex(x=>Array.isArray(x) && x[0] === "Turn all off"); L.splice(at < 0 ? 0 : at + 1, 0, teItem("Copy effects", true, ()=>teCopyFx(slots)), ...tePasteFxItems(on)); }, ()=>_mm.apply(this, args));
    }
    if (mxM.kind !== "strip") return _mm.apply(this, args);
    const ids = mxM.keys.map(x=>pk_(x).strip);
    return teWithMenu(L=>{ const at = L.indexOf("-"); L.splice(at < 0 ? L.length : at, 0, "-", ...teCopyItems(ids, true), ...tePasteFxItems(ids), ...teSendItems(ids, true)); }, ()=>_mm.apply(this, args));
  };
  const _snd = sendMenu;
  sendMenu = function(e, strip, sid){
    const args = arguments;
    return teWithMenu(L=>{ const at = L.findIndex(x=>Array.isArray(x) && String(x[0]).includes("Copy send order"));
      L.splice(at < 0 ? L.length : at, 0, teItem("Copy send", true, ()=>teCopySends([sid])), teCopyAllItem(strip), tePasteSendsItem([strip])); }, ()=>_snd.apply(this, args));
  };
  const _fm = fxMenu;
  fxMenu = function(e, strip, where, fid){
    const args = arguments;
    return teWithMenu(L=>{ const at = L.indexOf("-"); L.splice(at < 0 ? L.length : at, 0, teItem("Copy effect", true, ()=>teCopyFx([teSlot(strip, fid, where)])), ...tePasteFxItems([strip])); }, ()=>_fm.apply(this, args));
  };
  const _am = addMenu;   // the menu of a Sends or effect row ("+" or right-click); several strips: theirs
  addMenu = function(e, id, k){
    const args = arguments;
    // an effect row: on top, as the lists of effects are long
    if (k === "pre" || k === "post") return teWithMenu(L=>L.unshift(tePasteFxItem(Array.isArray(id) ? id : [id], k), "-"), ()=>_am.apply(this, args));
    if (k !== "sends") return _am.apply(this, args);
    const several = Array.isArray(id), items = teSendItems(several ? id : [id], several);
    if (!items.length) return _am.apply(this, args);
    return teWithMenu(L=>L.push("-", ...items), ()=>_am.apply(this, args));
  };
  const b = document.getElementById("mxadd"), _add = b && b.onclick;
  if (_add) b.onclick = function(e){ const args = arguments;
    return teWithMenu(L=>L.push(teItem(tePasteWord(), !!teStripClip, ()=>tePasteStrips())), ()=>_add.apply(this, args)); };
})();
