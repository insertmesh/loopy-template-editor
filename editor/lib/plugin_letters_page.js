/* ---------- round 1, item 6: plugin letters and "where it sits" in every picker ----------
   ONE letter function for the whole page: fxLetter(id) (template, generalised in lib\make_page.py). It returns "" for a plugin that exists once and
   " A", " B", ... for separate copies of the same plugin (effects, AUv3 instruments, MIDI plugins), in id order; a shared use of one instance is one id,
   so it carries one letter. The letter is for DISPLAY only: stored ids, Subjects and file rows never change. The file itself stores no letter
   (checked: no key on Effect / PluginAudioSource / PluginMIDISource rows and none in the plugin state), so this is how the editor derives it. Here:
   plWhere(id) = where an effect sits (colour / bus / input / main output, pre- or post-fader, "shared by N"), and the pickers' target lists are
   refreshed with letters and places every time the mixer data changes (mxSyncTargets). */
const PL_OWNER = {Group: "Color", AudioBus: "Bus", MasterOutputChannel: "Main output", HardwareAudioSource: "Input", PluginAudioSource: "AUv3"};
function plOwnerLabel(s){ const o = mo(s); if (!o) return "?"; return (PL_OWNER[o.t] || o.t) + (o.t === "MasterOutputChannel" ? "" : ": " + mxName(s)); }
function plWhere(id){
  const o = mo(id); if (!o) return "";
  if (o.t === "Effect"){
    const ow = fxOwners(id); if (!ow.length) return "on no strip";
    return plOwnerLabel(ow[0][0]) + " (" + (ow[0][1] === "pre" ? "pre" : "post") + "-fader)" + (ow.length > 1 ? " · shared by " + ow.length : "");
  }
  if (o.t === "PluginAudioSource") return "AUv3 instrument";
  if (o.t === "PluginMIDISource") return "MIDI plugin";
  return "";
}
const PL_BASE = {};   // id -> the name the file gives a MIDI source (letters are added on top, never stored)
(function(){
  const _sync = mxSyncTargets;
  mxSyncTargets = function(){
    _sync.apply(this, arguments);
    (RT.effects || []).forEach(e=>{ e.owner = plWhere(e.id); });
    (RT.sources || []).forEach(x=>{ const o = mo(x.id); if (o && o.t === "PluginAudioSource"){ x.name = mxName(x.id) + fxLetter(x.id); ACT.names["#" + x.id] = "Source: " + x.name; } });
    (RT.midiSources || []).forEach(x=>{ const o = mo(x.id); if (!o || o.t !== "PluginMIDISource") return;
      if (!(x.id in PL_BASE)) PL_BASE[x.id] = {name: x.name, subj: ACT.names["#" + x.id]};
      const b = PL_BASE[x.id], L = fxLetter(x.id), now = o.name !== (MO[x.id] || {}).name ? o.name : b.name;   // swapped in the draft: the new plugin
      x.name = now + L;
      if (b.subj !== undefined) ACT.names["#" + x.id] = b.subj.endsWith(b.name) ? b.subj.slice(0, b.subj.length - b.name.length) + x.name : b.subj;
    });
  };
  // the Changes list names a new effect with its letter
  const _c = mxChanges;
  mxChanges = function(){
    const out = _c.apply(this, arguments), add = teMxAdd();
    out.forEach(r=>{ const o = r.cls === "new" && add[r.uid]; if (o && o.t === "Effect" && typeof r.t === "string" && r.t.indexOf("New effect " + o.name) === 0)
      r.t = r.t.replace("New effect " + o.name, "New effect " + o.name + fxLetter(r.uid)); });
    return out;
  };
})();
mxSyncTargets();
/* a copy of an instance whose plugin was swapped copies the plugin it has now: the writer reads the file's row of that plugin */
(function(){
  const _ap = mxAddPayload;
  mxAddPayload = function(){
    const A = _ap.apply(this, arguments);
    Object.entries(A.add || {}).forEach(([prov, o])=>{ const s = ((E.mx||{}).add||{})[prov] || {}, q = ((E.mx||{}).p||{})[s.copyOf];
      if (q && q.lib && (s.comp === undefined || s.comp === q.comp)){ o.lib = q.lib; delete o.copyOf; delete o.blobFrom; } });
    Object.values(A.add || {}).forEach(o=>["blobFrom", "copyOf"].forEach(k=>{ if (o[k] !== undefined && o[k] !== null) o[k] = teOrigin(o[k]); }));
    return A;
  };
})();
