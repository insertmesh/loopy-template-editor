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
  data.name = mxName(id); data.hidden = mxHiddenOf(id);
  return {data, au: o.au ? teAu(o.au) : "",
    pre: (o.pre || []).filter(there).map(teSnapFx), post: (o.post || []).filter(there).map(teSnapFx),
    sends: (o.sends || []).filter(there).map(teSnapPart), dest: (o.dest || []).filter(there).map(o.t === "PluginMIDISource" ? teSnapPart : x=>({id: x, keep: true}))};
}

/* "SlimBass" -> "SlimBass 2", "SlimBass 3" ...; the number of "SlimBass 2" is not doubled; a plugin's own name ("Primer 2") is not a number */
function teCopyName(name, module, used){
  const low = s => String(s).toLowerCase();
  if (!used.has(low(name))){ used.add(low(name)); return name; }
  const m = String(name).match(/^(.*\S) (\d+)$/), base = m && low(name) !== low(module || "") ? m[1] : String(name);
  let n = 2; while (used.has(low(base + " " + n))) n++;
  used.add(low(base + " " + n)); return base + " " + n;
}
const teUsedNames = () => new Set(mxOrder().map(id=>String(mxName(id)).toLowerCase()));

const teNewFx = x => { const id = mxNew(teCopyClone(x.data)); E.mx.add[id].hidden = x.data.hidden; return id; };
const teSendBusThere = x => !!mo(x.data.bus) && !isDelMx(x.data.bus);
const teNewPart = x => mxNew(teCopyClone(x.data));
/* one new strip from a snapshot (inside a commit). aus: the plugin instance ids of this copy, so that an instrument and its MIDI strip stay one */
function teMakeStrip(snap, used, aus, share){
  const fx = x => share && mo(x.id) && !isDelMx(x.id) ? x.id : teNewFx(x);
  const data = teCopyClone(snap.data);
  data.name = teCopyName(data.name, data.module, used);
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
    return teWithMenu(L=>{ const at = L.findIndex(x=>Array.isArray(x) && x[0] === "Copy name + ID (for Claude)");
      L.splice(at > 0 ? at - 1 : L.length, 0, "-", ...teCopyItems([id], false)); }, ()=>_sm.apply(this, args));
  };
  const _mm = multiMenu;
  multiMenu = function(e, k){
    const args = arguments;
    if (mxM.kind !== "strip") return _mm.apply(this, args);
    const ids = mxM.keys.map(x=>pk_(x).strip);
    return teWithMenu(L=>{ const at = L.indexOf("-"); L.splice(at < 0 ? L.length : at, 0, "-", ...teCopyItems(ids, true)); }, ()=>_mm.apply(this, args));
  };
  const b = document.getElementById("mxadd"), _add = b && b.onclick;
  if (_add) b.onclick = function(e){ const args = arguments;
    return teWithMenu(L=>L.push(teItem(tePasteWord(), !!teStripClip, ()=>tePasteStrips())), ()=>_add.apply(this, args)); };
})();
