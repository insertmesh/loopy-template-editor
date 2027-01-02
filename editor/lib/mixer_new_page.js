/* ---------- round 1 (2026-12-15): new bus, hardware input placeholder and sends are WRITTEN ----------
   They are made in the mixer like before (E.mx.add, undoable, listed in Changes). Only the save part is new: a new bus / input / send becomes
   a create + refs entry of the same payload that new colours use (lp_push05 create / refs), so the writer's checks and the save's "skip only
   the bad item" logic apply. The page's provisional ids are numbers; in the payload they get a letter prefix ("mx" + id) so they can never be
   mistaken for a real object id, and every "#<provisional id>" inside an action Subject gets the same prefix (the writer turns it into the
   real id, the same way it does for a new widget). Nothing here changes how the mixer is edited. */
const TE_MX_UID = "mx";
const teMxUid = id => TE_MX_UID + id;
const TE_MX_KINDS = ["AudioBus", "HardwareAudioSource"];   // new ones are made through create; so is every copy of a strip of the file (dupOf, TE-163)
const TE_STRIP_KINDS = ["HardwareAudioSource", "PluginAudioSource", "PluginMIDISource", "AudioBus"];
function teMxAdd(){ return ((E.mx || {}).add) || {}; }
const teMxViaCreate = o => !!o && (TE_MX_KINDS.includes(o.t) || (!!o.dupOf && TE_STRIP_KINDS.includes(o.t)));
function teMxStripWritten(id){   // a new strip that the save makes (an instrument / MIDI plugin needs a plugin to be made from)
  const o = teMxAdd()[id]; if (!o || !TE_STRIP_KINDS.includes(o.t) || isDelMx(id)) return false;
  if (teMxViaCreate(o)) return true;
  if (o.t === "PluginAudioSource" ? !teInstSrc(o) : !o.lib && !o.copyOf) return false;
  if (o.t !== "PluginMIDISource") return true;
  const d = (o.dest || []).map(k=>teMxAdd()[k]).find(Boolean); return !!d && (!d.group || !!MO[d.group] || teMxNewColour(d.group));
}
/* what a new instrument is made from: the library entry or the strip it was given, else (added with "Add to the mixer", which names only the
   plugin) an instance of that plugin in the file whose state can be read */
function teInstSrc(o){
  if (o.lib || o.copyOf) return {lib: o.lib, copyOf: o.copyOf};
  const used = (window.LP_PLUGINS || {}).used || {};
  const src = o.comp && Object.keys(MO).find(id => MO[id].t === "PluginAudioSource" && MO[id].comp === o.comp && (used[id] || {}).ok !== false);
  return src ? {copyOf: src} : null;
}
function teInstFrom(obj){
  const s = teInstSrc(obj); if (!s || !s.copyOf) return;
  obj.copyOf = s.copyOf;
  ["monitor", "inputGain", "muteAtInput"].forEach(k => { if (MO[s.copyOf][k] !== undefined) obj[k] = MO[s.copyOf][k]; });
}
const teMxNewColour = id => (E.newColours || []).some(c=>String(c.uid) === String(id));
function teMxIsNewStrip(id){ return teMxStripWritten(id) && teMxAdd()[id].t !== "PluginMIDISource"; }   // one that takes effects and sends
function teMxFxOk(f){ return MO[f] ? !isDelMx(f) : !!teMxAdd()[f] && !!mxSrcOf(f); }
function teMxStripOk(id){   // an existing strip the writer can attach a send to, or a new bus / input
  if (teMxIsNewStrip(id) || teMxNewColour(id)) return !isDelMx(id);
  const o = MO[id]; return !!o && !isDelMx(id) && !!o.sends && ["Group", "AudioBus", "HardwareAudioSource", "PluginAudioSource"].includes(o.t);
}
function teMxBusOk(id){ if (teMxIsNewStrip(id)) return teMxAdd()[id].t === "AudioBus"; const o = MO[id]; return !!o && o.t === "AudioBus" && !isDelMx(id); }
function teMxRef(type, id){
  const add = teMxAdd();
  if (add[id]) return {_type: type, _value: teMxUid(id)};
  if ((E.newColours || []).some(c=>String(c.uid) === String(id))) return {_type: type, _value: String(id)};
  return {_type: type, _value: Number(id)};
}
function teMxOwnerOf(sid){   // the strip whose (current) sends list holds this send
  const L = mxOrder().concat(Object.keys(teMxAdd()).filter(k=>TE_STRIP_KINDS.includes(teMxAdd()[k].t)));
  for (const s of L){ if (isDelMx(s)) continue; const o = mo(s); if (o && (o.sends || []).includes(sid)) return s; }
  return null;
}
function teMxSendOk(sid, owner){   // owner: given by a caller that has looked it up already
  const o = teMxAdd()[sid]; if (!o || o.t !== "AudioBusSend" || isDelMx(sid)) return false;
  const own = typeof owner === "string" || owner === null ? owner : teMxOwnerOf(sid); if (own === null || !teMxStripOk(own)) return false;
  if (!teMxBusOk(o.bus) || String(o.bus) === String(own)) return false;
  return true;
}
/* the lists of a new strip as the editor shows them; the writer sets exactly these once everything has its id */
function teMxLists(id){
  const o = mo(id), out = {};
  ["pre", "post"].forEach(k=>{ const L = (o[k] || []).filter(teMxFxOk); if (L.length) out[k] = L; });
  const sends = (o.sends || []).filter(x=>teMxSendOk(x)).map(teMxUid); if (sends.length) out.sends = sends;
  return out;
}
/* what a new strip was given besides its lists. `base` = what it is made from: only what differs from it is sent, the destinations always
   (a destination that was deleted must not stay in the copied row) */
const TE_SET_KEYS = ["gain", "balance", "muted", "solo", "hidden", "monitor", "inputGain", "muteAtInput"];
/* Mute position is a writable field of an existing input / instrument */
["HardwareAudioSource", "PluginAudioSource"].forEach(t=>MX_PATCH_TYPES[t].push("muteAtInput"));
/* a new instrument keeps its source row's values, except for those changed on the new strip itself (own_<key>) */
const TE_OWN_KEYS = ["monitor", "inputGain", "muteAtInput"];
(function(){
  const _put = mxPut;
  mxPut = function(id, patch){ _put.apply(this, arguments); const a = teMxAdd()[id]; if (a) TE_OWN_KEYS.forEach(k=>{ if (k in patch) a["own_" + k] = true; }); };
})();
function teMxSet(o, base){
  const set = {}, live = L => (L || []).filter(x => teMxNewColour(x) || (!!mo(x) && !isDelMx(x)));
  if (o.name && o.name !== base.name) set.name = String(o.name);
  TE_SET_KEYS.forEach(k=>{ if (o[k] !== undefined && o[k] !== null && !!base && o[k] !== base[k]) set[k] = o[k]; });
  if ("inputConf" in o) set.inputConf = o.inputConf;
  if (o.mutedAuto !== undefined) set.mutedAuto = o.mutedAuto;
  if (o.t === "HardwareAudioSource" || o.t === "PluginAudioSource")
    ["targets", "monitorThrough", "outputs"].forEach(k=>{ set[k] = live(o[k]).map(x => teMxNewColour(x) ? String(x) : teMxViaCreate(teMxAdd()[x]) ? teMxUid(x) : Number(x)); });
  if (o.t === "AudioBus") set.dest = live(o.dest).map(x => teMxViaCreate(teMxAdd()[x]) ? teMxUid(x) : Number(x));
  return set;
}
const TE_PROJECT_LIST = {AudioBus: "audioBuses", HardwareAudioSource: "audioSources", PluginAudioSource: "audioSources", PluginMIDISource: "midiSources"};
function teMxNewParts(){
  const add = teMxAdd(), out = {create: [], refs: [], ids: new Set(), sends: new Set(), dests: new Set()};
  const proj = Number(TE.projId);
  if (!Number.isInteger(proj)) return out;
  const strips = Object.keys(add).filter(id=>!isDelMx(id) && teMxViaCreate(add[id]));
  const placed = id => {
    const t = add[id].t;
    out.refs.push({id: proj, key: TE_PROJECT_LIST[t], op: "append", ref: [t, teMxUid(id)]});
    out.refs.push({id: proj, key: "mixerChannelsOrder", op: "place", ref: [t, teMxUid(id)]});
    out.ids.add(id);
  };
  const lists = (entry, id) => { const L = teMxLists(id); if (Object.keys(L).length) entry.lists = L; return entry; };
  strips.filter(id=>add[id].t === "AudioBus" && !add[id].dupOf).forEach(id=>{
    const o = mo(id);
    const j = {title: String(o.name || "Bus"), gain: Number(o.gain), muted: !!o.muted, solo: !!o.solo, mutedBySolo: false,
      sends: [], preFaderEffects: [], postFaderEffects: []};
    const soft = o.balance ? {balance: Number(o.balance)} : {};
    const dest = (o.dest || []).filter(t=>mo(t) && !isDelMx(t) && !add[t]);
    if (dest.length) soft.outputBusDestinations = {_type: "Set", _value: dest.map(t=>({_type: mo(t).t, _value: Number(t)}))};
    out.create.push(lists({type: "AudioBus", uid: teMxUid(id), like: "auto", json: j, soft, drop: o.balance ? [] : ["balance"]}, id));
    placed(id);
  });
  strips.filter(id=>add[id].t === "HardwareAudioSource" && !add[id].dupOf).forEach(id=>{
    const o = mo(id), grp = L=>({_type: "Set", _value: (L || []).filter(g=>mo(g) && !isDelMx(g) && mo(g).t === "Group").map(g=>teMxRef("Group", g))});
    const j = {title: String(o.name || "Input"), gain: Number(o.gain), inputGain: o.inputGain == null ? 1 : Number(o.inputGain), muted: !!o.muted,
      inputMuted: false, mutedBySolo: false, hidden: o.hidden !== false, targets: grp(o.targets), sends: [], preFaderEffects: [], postFaderEffects: []};
    const soft = {solo: !!o.solo, balance: Number(o.balance || 0), monitor: !!o.monitor, monitorThroughTargets: grp(o.monitorThrough),
      mixerMuteControlsInput: !!o.muteAtInput,
      outputBusDestinations: {_type: "Set", _value: (o.outputs || []).filter(t=>mo(t) && mo(t).t === "MasterOutputChannel").map(t=>({_type: "MasterOutputChannel", _value: Number(t)}))}};
    out.create.push(lists({type: "HardwareAudioSource", uid: teMxUid(id), like: "auto", json: j, soft, placeholder: true}, id));
    placed(id);
  });
  strips.filter(id=>add[id].dupOf).forEach(id=>{   // TE-163: a copy of a strip of the file is that row again, with the editor's values
    const o = mo(id), from = {from: Number(o.dupOf)};
    if (o.lib) from.lib = o.lib; else if (o.copyOf) from.blobFrom = Number(o.copyOf);   // its plugin was swapped
    const entry = lists({type: o.t, uid: teMxUid(id), copy: from, json: {title: String(o.name)}, set: teMxSet(o, MO[o.dupOf] || {})}, id);
    if (o.au !== undefined && (o.t === "PluginAudioSource" || o.t === "PluginMIDISource")) entry.au = String(o.au);
    if (o.t === "PluginMIDISource"){
      const dest = [];
      (o.dest || []).forEach(d=>{
        const x = add[d]; if (!x || isDelMx(d)) return;
        const e = {type: x.t, uid: teMxUid(d)};
        if (x.dupOf){ e.copy = {from: Number(x.dupOf)}; e.json = {}; }
        else if (x.t === "GroupMIDIDestination" && x.group){ e.json = {group: teMxRef("Group", x.group)}; }
        else if (x.target){ e.type = x.t === "PluginMIDIDestination" ? x.t : "AudioUnitMIDIDestination"; e.json = {targetIdentifier: String(x.target)}; }
        else return;
        out.create.push(e); out.dests.add(d); dest.push(teMxUid(d));
      });
      if (dest.length) entry.lists = Object.assign(entry.lists || {}, {dest});
    }
    out.create.push(entry);
    placed(id);
  });
  const owners = new Map();   // send -> its strip
  mxOrder().concat(Object.keys(add).filter(k=>TE_STRIP_KINDS.includes(add[k].t))).forEach(s=>{ if (isDelMx(s)) return; const o = mo(s); (o && o.sends || []).forEach(x=>{ if (!owners.has(x)) owners.set(x, s); }); });
  Object.keys(add).filter(id=>add[id].t === "AudioBusSend").forEach(sid=>{
    if (!teMxSendOk(sid, owners.has(sid) ? owners.get(sid) : null)) return;
    const o = add[sid], own = owners.get(sid), j = {bus: teMxRef("AudioBus", o.bus), position: Number(o.pos == null ? 3 : o.pos)};
    if (o.amount) j.amount = Number(o.amount);
    const entry = {type: "AudioBusSend", uid: teMxUid(sid), json: j};
    if (o.dupOf){ entry.copy = {from: Number(o.dupOf)}; if (!o.amount) j.amount = 0; }
    out.create.push(entry);
    if (!add[own] && !teMxNewColour(own)) out.refs.push({id: Number(own), key: "sends", op: "append", ref: ["AudioBusSend", teMxUid(sid)]});   // a new strip or color: its lists hold it
    out.sends.add(sid);
  });
  return out;
}
/* where the editor shows the new strips, when that is not where the save would put them anyway (the end of their section) */
function teMxSequence(){
  const add = teMxAdd(), isStrip = id => teMxStripWritten(id);
  if (!(E.mx || {}).order || !Object.keys(add).some(isStrip)) return null;
  const now = mxOrder().filter(id=>!teMxNewColour(id) && (!add[id] || isStrip(id)));
  const rank = id => MX.sections.findIndex(x=>x[0] === secOf(id));
  const usual = now.filter(id=>!add[id]).concat(Object.keys(add).filter(isStrip)).map((id, i)=>[id, i]).sort((a, b)=>rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x=>x[0]);
  const same = MX.sections.every(([sec])=>JSON.stringify(now.filter(id=>secOf(id) === sec)) === JSON.stringify(usual.filter(id=>secOf(id) === sec)));
  if (same) return null;
  return now.map(id=>!add[id] ? Number(id) : teMxViaCreate(add[id]) ? teMxUid(id) : String(id));
}
/* "#<provisional id>" -> "#mx<id>" in every target of a payload part (action Subjects, parameters, controller bindings) */
function teMxRewrite(v, ids){
  if (!ids.length) return v;
  if (typeof v === "string"){ const map = {}; ids.forEach(id=>{ map[id] = teMxUid(id); }); return teTargetMap(v, map); }
  if (Array.isArray(v)) return v.map(x=>teMxRewrite(x, ids));
  if (v && typeof v === "object"){ const o = {}; Object.keys(v).forEach(k=>{ o[k] = teMxRewrite(v[k], ids); }); return o; }
  return v;
}
(function(){
  const _p = buildPushPayload;
  buildPushPayload = function(){
    const P = _p.apply(this, arguments);
    P.orphanTriggers = true;   // TE-116: every save removes on-screen triggers of widgets that no longer exist (not a change of its own)
    (P.create || []).forEach(c=>{ if (c.type !== "Group" || !teMxNewColour(c.uid)) return;   // TE-204: the effects and sends of a new color
      const L = teMxLists(c.uid); if (Object.keys(L).length) c.lists = L; });
    const N = teMxNewParts();
    if (N.create.length || N.refs.length){
      const ids = [...N.ids];
      P.actions = teMxRewrite(P.actions, ids); P.hw = teMxRewrite(P.hw, ids);
      P.create = (P.create || []).concat(N.create); P.refs = (P.refs || []).concat(N.refs);
    }
    // a new mixer thing that was deleted again keeps its page id in actions that still name it: marked as a new one, so that the
    // writer treats it like every other deleted target (it is never written as the number of some object of the file)
    const first = (MX.sequence || 10533) + 1000, gone = new Set();
    const look = v=>{ if (typeof v === "string") teTargetIds(v).forEach(i=>{ if (/^\d+$/.test(i) && +i >= first && !MO[i] && !teMxAdd()[i]) gone.add(i); });
      else if (v && typeof v === "object") Object.values(v).forEach(look); };
    look(P.actions); look(P.hw);
    if (gone.size){ P.actions = teMxRewrite(P.actions, [...gone]); P.hw = teMxRewrite(P.hw, [...gone]); }
    const seq = teMxSequence();
    if (seq) P.mixer = Object.assign({}, P.mixer || {}, {sequence: seq});
    return P;
  };
  const _w = mxWritten;
  mxWritten = function(c, MP, A){
    if (c.cls === "new" && c.mx){ const o = teMxAdd()[c.uid];
      if (o && (teMxViaCreate(o) || o.t === "AudioBusSend" || o.t.endsWith("MIDIDestination"))){ const N = teMxNewParts(); if (N.ids.has(c.uid) || N.sends.has(c.uid) || N.dests.has(c.uid)) return true; if (!o.t.endsWith("MIDIDestination")) return false; } }
    if (c.cls === "edit" && String(c.uid).indexOf("__") !== 0){   // the original gives up when the mixer part of the payload is empty; sends now travel in create / refs
      const p = (E.mx && E.mx.p && E.mx.p[c.uid]) || null;
      if (p && Array.isArray(p.sends) && teMxSendsAppendOnly(c.uid)) return mxPatchPayload(c.uid, A) !== null;
    }
    return _w.apply(this, arguments);
  };
  // TE-163: new instrument / MIDI plugin strips take their effects, sends and values along; copies of strips go through create instead
  const _ap = mxAddPayload;
  mxAddPayload = function(){
    const A = _ap.apply(this, arguments), add = teMxAdd();
    Object.keys(A.add || {}).forEach(id=>{
      const o = A.add[id], s = add[id] || {};
      if (o.t === "Effect"){
        if (s.frozen) A.add[id] = Object.assign({t: "Effect", on: s.on !== false, hidden: s.hidden !== false}, s.lib ? {lib: s.lib} : {blobFrom: String(s.copyOf)});   // a copy keeps the plugin it was copied with
        const ow = fxOwners(id); if (ow.length && ow.every(([x])=>add[x] && !teMxStripWritten(x))) delete A.add[id];   // only on a strip that is not made
        return;
      }
      if (teMxViaCreate(s)){ delete A.add[id]; return; }
      if (o.t === "PluginAudioSource" && !o.lib && !o.copyOf) o.copyOf = teInstSrc(s).copyOf;
      o.targets = o.targets && (s.targets || []).filter(g=>(!!MO[g] && !isDelMx(g)) || teMxNewColour(g));
      if (o.dest && o.dest.kind === "group") o.dest.target = String(o.dest.target);
      const set = teMxSet(mo(id), {name: teMxPlainName(s), muted: false, solo: false}); ["targets", "monitorThrough", "outputs", "hidden"].forEach(k=>delete set[k]);
      TE_OWN_KEYS.forEach(k=>{ if (!s["own_" + k]) delete set[k]; });
      if (Object.keys(set).length) o.set = set;
      const L = teMxLists(id); if (Object.keys(L).length) o.lists = L;
    });
    Object.keys(add).forEach(id=>{ const s = add[id];   // a new MIDI plugin that drives a colour made in this same save
      if (s.t === "PluginMIDISource" && !A.add[id] && !teMxViaCreate(s) && teMxStripWritten(id)){
        const d = (s.dest || []).map(k=>add[k]).find(Boolean);
        if (d && d.group) A.add[id] = {t: s.t, lib: s.lib, copyOf: s.copyOf, hidden: s.hidden !== false, dest: {kind: "group", target: String(d.group)}}; } });
    return A;
  };
  // a strip's own change entry: the sends it got are written (append only); everything else is judged as before
  const _pp = mxPatchPayload;
  mxPatchPayload = function(id, A){
    const p = (E.mx && E.mx.p && E.mx.p[id]) || null;
    if (p && Array.isArray(p.sends) && teMxSendsAppendOnly(id)){
      const A2 = Object.assign({}, A || {}); A2.implied = Object.assign({}, (A && A.implied) || {}); A2.implied[id] = Object.assign({}, A2.implied[id] || {}, {sends: true});
      return _pp.call(this, id, A2);
    }
    return _pp.apply(this, arguments);
  };
})();
function teMxSendsAppendOnly(id){
  const base = (MO[id] || {}).sends || [], L = ((E.mx || {}).p[id] || {}).sends || [];
  const gone = teDelSends(), left = base.filter(v=>!gone.has(v));   // TE-125: a send Save deletes may be missing
  if (L.length < left.length || !left.every((v, i)=>L[i] === v)) return false;
  return L.slice(left.length).every(sid=>teMxSendOk(sid));
}

/* the name a new plugin strip has when nobody renamed it (the save writes a name only when it is another one) */
function teMxPlainName(s){
  if (s.lib){ const e = ((window.LP_PLUGINS || {}).entries || []).find(e=>e.key === s.lib); return e ? e.name : s.name; }
  const from = s.t === "PluginAudioSource" ? (teInstSrc(s) || {}).copyOf : s.copyOf, src = from && (MO[from] || teMxAdd()[from]); return src ? src.name : s.name;
}

/* TE-204: a new effect or send that is taken back also leaves the rows of a new color */
(function(){
  const _r = mxRevertIn;
  mxRevertIn = function(uid){
    const fresh = !!teMxAdd()[uid];
    const out = _r.apply(this, arguments);
    if (fresh) (E.newColours || []).forEach(c=>["pre", "post", "sends"].forEach(k=>{ if (c[k]) c[k] = c[k].filter(i=>String(i) !== String(uid)); }));
    return out;
  };
})();

/* TE-205: an effect that is on no strip any more, or a send Save deletes, is gone: earlier changes to it are dropped */
function teMxGone(id){
  const o = MO[id]; if (!o) return false;
  if (o.t === "Effect") return !!(o.owners || []).length && !fxOwners(id).length;
  return o.t === "AudioBusSend" && teDelSends().has(id);
}

/* Changes list: a new hardware input says what it is */
(function(){
  const _c = mxChanges;
  mxChanges = function(){
    const out = _c.apply(this, arguments), add = teMxAdd();
    out.forEach(r=>{ const o = r.cls === "new" && add[r.uid]; if (o && o.t === "HardwareAudioSource" && !o.dupOf){
      r.t = "New hardware input \"" + mxName(r.uid) + "\""; r.s = "created · position " + (mxOrder().indexOf(r.uid) + 1) + " in the mixer"; } });
    return out;
  };
})();

/* ---------- TE-125: Save really deletes buses, inputs, instruments, MIDI strips and sends ----------
   The writer is lib/mx_delete.py. Here: which deletions are refused (same list and words as why_blocked there), what goes into
   the payload, and "Send N": when a send goes (or comes back) the actions on the later sends of that strip are renumbered in the
   same undo step, so they still reach the same bus. */
const TE_DEL_KINDS = ["AudioBus", "HardwareAudioSource", "PluginAudioSource", "PluginMIDISource", "GroupMIDISource", "CoreMIDISource", "KeyboardMIDISource"];
const TE_DEL_REQUIRED = {AudioBus: "bus", HardwareAudioSource: "input", GroupMIDISource: "MIDI color", CoreMIDISource: "MIDI device", KeyboardMIDISource: "on-screen keyboard"};
const TE_DEL_PLUGIN = ["PluginAudioSource", "PluginMIDISource"];
const teAu = v => String(v == null ? "" : v).replace(/^#/, "");
function teDelWhy(id){   // "" = Save can delete it
  const o = MO[id]; if (!o) return "";
  if (o.t === "MasterOutputChannel") return "the main output cannot be deleted";
  if (o.t !== "Effect" && !TE_DEL_KINDS.includes(o.t)) return "this kind of mixer item cannot be deleted on its own";
  if (TE_DEL_REQUIRED[o.t] && MX.order.some(i => String(i) === String(id)) &&
      !MX.order.some(i => (MO[i] || {}).t === o.t && !isDelMx(i) && String(i) !== String(id)) &&
      !Object.keys(teMxAdd()).some(i => teMxAdd()[i].t === o.t && !isDelMx(i)))
    return "it is the last " + TE_DEL_REQUIRED[o.t] + " in the project";
  if (TE_DEL_PLUGIN.includes(o.t) && o.au){
    const i = MX.order.find(i => String(i) !== String(id) && !isDelMx(i) && TE_DEL_PLUGIN.includes((MO[i] || {}).t) && teAu(MO[i].au) === teAu(o.au));
    if (i !== undefined) return "it is one plugin with the " + (MO[i].t === "PluginMIDISource" ? "MIDI strip" : "instrument") + ' "' + mxName(i) + '": delete both';
  }
  return "";
}
const teDelWritten = id => !!MO[id] && isDelMx(id) && !teDelWhy(id);
function teDelSends(){   // the file's sends Save deletes: taken off a strip (or their bus is deleted) and held by no other strip
  const out = new Set(), strips = MX.order.filter(s => MO[s] && MO[s].sends && !isDelMx(s));
  strips.forEach(s => { const now = (mo(s) || {}).sends || [];
    MO[s].sends.forEach(sid => { if (!MO[sid] || now.includes(sid)) return;
      const bus = MO[sid].bus; if (isDelMx(bus) && teDelWhy(bus)) return;
      if (!strips.some(t => ((mo(t) || {}).sends || []).includes(sid))) out.add(sid); }); });
  return out;
}
const teSendWritten = (strip, sid) => teDelSends().has(sid) || teDelWritten(strip) || (!!MO[sid] && teDelWritten(MO[sid].bus));
function teDelAus(){ return new Set(Object.keys((E.mx || {}).del || {}).filter(id => teDelWritten(id) && TE_DEL_PLUGIN.includes(MO[id].t) && MO[id].au).map(id => teAu(MO[id].au))); }

/* a strip's change that is nothing but what a deletion takes off it (it is written with the deletion) */
function teDelOnly(id){
  const p = ((E.mx || {}).p || {})[id], base = MO[id];
  if (!p || !base) return false;
  const sends = teDelSends(), aus = teDelAus(), goes = v => sends.has(v) || teDelWritten(v) || (!!MO[v] && aus.has(teAu(MO[v].target)));
  return Object.keys(p).every(k => Array.isArray(p[k]) && Array.isArray(base[k]) && JSON.stringify(base[k].filter(v => !goes(v))) === JSON.stringify(p[k]));
}

(function(){
  teCovSent = function(){ const N = teMxNewParts(), A = mxAddPayload().add || {}; return new Set([...N.ids, ...N.sends, ...N.dests, ...Object.keys(A)].map(String)); };
  const _cov = teCoverage;
  teCoverage = function(X){
    const list = _cov.apply(this, arguments);
    return teWith(X || teAP(), () => {
      const out = list.filter(x => !teDelOnly(String(x.key).split("|")[2])), MP = mixerPayload(), A = mxAddPayload(), sent = teCovSent();
      // a new mixer thing the payload does not hold is always named, also when its strip's list changed along with it
      teEntries(E).filter(c => c.mx && c.cls === "new" && !out.some(x => x.key === c.key) && !sent.has(String(c.uid)) && !mxWritten(c, MP || {}, A))
        .forEach(c => out.push({what: strip(c.t), kind: "error", key: c.key, why: "the editor cannot write this kind of mixer change yet"}));
      // what a new strip was given and the save leaves out: effects on a new bus or input, a new instrument's way into a new color
      return out;
    });
  };
  const _core = mxDelCore;   // deleting a plugin strip also takes the MIDI routes that play it
  mxDelCore = function(id){
    const o = mo(id), au = o && TE_DEL_PLUGIN.includes(o.t) ? teAu(o.au) : "";
    _core.apply(this, arguments);
    if (!au) return;
    const x = mxE(), rec = x.del && x.del[id];
    mxOrder().forEach(s => { const L = (mo(s) || {}).dest || [], keep = L.filter(d => teAu((mo(d) || {}).target) !== au);
      if (keep.length === L.length) return;
      if (rec) L.forEach((v, i) => { if (!keep.includes(v)) rec.restore.push([s, "dest", v, i]); });
      mxPut(s, {dest: keep}); });
  };
  const _pp = mxPatchPayload;   // a list that only lost what Save deletes anyway has nothing of its own to write
  mxPatchPayload = function(id, A){
    const p = (E.mx && E.mx.p && E.mx.p[id]) || null, base = MO[id];
    if (!p || !base) return _pp.apply(this, arguments);
    const sends = teDelSends(), aus = teDelAus(), imp = {};
    const goes = v => sends.has(v) || teDelWritten(v) || (!!MO[v] && aus.has(teAu(MO[v].target)));
    ["sends", "targets", "monitorThrough", "dest", "outputs"].forEach(k => {
      if (!Array.isArray(p[k]) || !Array.isArray(base[k]) || !base[k].some(goes)) return;
      const left = base[k].filter(v => !goes(v));
      if (JSON.stringify(left) === JSON.stringify(p[k])) imp[k] = true;
    });
    if (!Object.keys(imp).length) return _pp.apply(this, arguments);
    const A2 = Object.assign({}, A || {}); A2.implied = Object.assign({}, (A && A.implied) || {}); A2.implied[id] = Object.assign({}, A2.implied[id] || {}, imp);
    return _pp.call(this, id, A2);
  };
  const _c = mxChanges;   // a deletion Save refuses says so, with the reason
  mxChanges = function(){
    const out = _c.apply(this, arguments);
    out.forEach(r => { const why = r.cls === "del" && MO[r.uid] && teDelWhy(r.uid); if (why) r.s = "not saved: " + why; });
    return out;
  };
})();

/* ---------- "Send N" numbering ---------- */
function teSendsNow(){
  const out = {};
  mxOrder().forEach(s => { const L = (mo(s) || {}).sends; if (L) out[s] = L.slice(); });
  return out;
}
function teRnMap(from, to){   // {strip: {old number: new number}} for the strips whose sends were taken away or came back
  const M = {};
  Object.keys(from || {}).forEach(s => {
    const a = from[s], b = (to || {})[s];
    if (!b || (a.length === b.length && a.every(v => b.includes(v)))) return;
    const m = {};
    a.forEach((sid, i) => { const j = b.indexOf(sid); if (j >= 0 && j !== i) m[i + 1] = j + 1; });
    if (Object.keys(m).length) M[s] = m;
  });
  return M;
}
/* the file's own sends and what is left of them: how file numbering (unchanged widgets, controller mappings) turns into today's */
function teFileMap(){
  const from = {}, to = {};
  mxOrder().forEach(s => { const b = (MO[s] || {}).sends; if (!b) return; const now = (mo(s) || {}).sends || []; from[s] = b; to[s] = b.filter(x => now.includes(x)); });
  return teRnMap(from, to);
}
function teRnAct(a, M){   // -> [a] as it is, or the renumbered copy (two or more when its targets need different numbers)
  const par = a.p ? teSendOf(a.p.Parameter) : null;   // "Send N#id": the row keeps its id when its slot moves up
  const toks = String(a.subj == null ? "" : a.subj).split(",").map(t => t.trim()).filter(Boolean), groups = new Map();
  let changed = false;
  toks.forEach(tok => {
    const m = tok.match(/^((?:Group )?#([A-Za-z0-9_]+))(?::(.*))?$/), map = m && M[m[2]];
    let key = "", t = tok;
    if (map){
      const suf = teSendOf(m[3]);
      if (suf){ if (map[suf.n]){ t = m[1] + ":Send " + map[suf.n] + (suf.id ? "#" + suf.id : ""); changed = true; } }
      else if (par && map[par.n]){ key = "Send " + map[par.n] + (par.id ? "#" + par.id : ""); changed = true; }
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  if (!changed) return [a];
  return [...groups].map(([key, list]) => { const b = Object.assign({}, a, {subj: list.join(",")});
    if (key) b.p = Object.assign({}, a.p, {Parameter: key}); return b; });
}
function teRnBlocks(L, M){
  let changed = false;
  const out = (L || []).map(b => { const acts = [];
    (b.a || []).forEach(a => { const r = teRnAct(a, M); if (r.length !== 1 || r[0] !== a) changed = true; acts.push(...r); });
    return Object.assign({}, b, {a: acts}); });
  return changed ? out : L;
}
function teRnHw(e, M){   // a staged controller edit
  if (!e) return e;
  const one = s => { const r = teRnAct({subj: s.subj, p: s.par ? {Parameter: s.par} : {}}, M)[0], o = {};
    if (r.subj !== String(s.subj) && s.subj !== undefined) o.subj = r.subj;
    if (s.par && r.p.Parameter !== s.par) o.par = r.p.Parameter;
    return Object.keys(o).length ? Object.assign({}, s, o) : s; };
  if (e.set){ const L = (e.actions || []).map(one); return L.some((x, i) => x !== e.actions[i]) ? Object.assign({}, e, {actions: L}) : e; }
  return one(e);
}
/* everything the state holds, except what was just written in the new numbering (`done`). True = something changed. */
function teRnRest(from, to, done){
  const M = teRnMap(from, to);
  if (!Object.keys(M).length) return false;
  done = done || new Set();
  const F = teFileMap();
  let ch = false;
  E.drafts = E.drafts || {}; E.actions = E.actions || {};
  mxAllUids().forEach(uid => {
    if (E.drafts[uid] && !done.has(E.drafts[uid])){ const n = teRnBlocks(E.drafts[uid], M); if (n !== E.drafts[uid]){ E.drafts[uid] = n; ch = true; } }
    if (E.actions[uid] && done.has(E.actions[uid])) return;
    if (!rawOf(uid)) return;
    const L = actsOf(uid), n = teRnBlocks(L, E.actions[uid] ? M : F); if (n !== L){ E.actions[uid] = clone(n); ch = true; }   // untouched = still counted as in the file
  });
  [E.hw, E.hwd].forEach(map => Object.keys(map || {}).forEach(k => { if (done.has(map[k])) return; const n = teRnHw(map[k], M); if (n !== map[k]){ map[k] = n; ch = true; } }));
  (E.iu || []).forEach(R => { if (done.has(R)) return;
    R.w.forEach(w => { w.after = teRnBlocks(w.after, M); });
    R.h.forEach(x => { x.after = teRnHw(x.after, M); }); });
  return ch;
}
/* the file's own controller mappings and project-wide actions are not part of E: what is shown of them follows the sends too */
function teRnView(){
  const M = teFileMap();
  HW.forEach(b => (b.acts || []).forEach(x => {
    if (x._p0 === undefined) x._p0 = x.params || null;
    const k = hwBaseKey(b) + "\u0000" + x.j, e = (E.hwd || {})[k] || (E.hw || {})[k];
    let p = x._p0;
    if (e && e.par !== undefined) p = Object.assign({}, p, {Parameter: e.par});
    else if (p) p = teRnAct({subj: x.subj, p: p}, M)[0].p;
    if (p) x.params = p;
  }));
  (ACT.page || []).forEach(x => { if (!x._a0) x._a0 = x.a; x.a = teRnAct(x._a0, M)[0]; });
}
(function(){
  const _after = afterChange;
  afterChange = function(){ teRnView(); return _after.apply(this, arguments); };
  const _part = teApplyPart;   // renumbered actions belong to the send deletion: they are applied together or not at all
  teApplyPart = function(kind, uid){
    const now = JSON.stringify(teSendsNow()), was = teWith(teAP(), () => JSON.stringify(teSendsNow()));
    return now !== was ? teApplyAll({quiet: true}) : _part.apply(this, arguments);
  };
})();

/* ---------- v0.20 TE-142: strips the saved mixer order does not name ----------
   MX.order = every strip of the project (lp_names.strip_order), also when the file names only some of them or has no order. The completed order
   is only shown: it reaches the file, whole, when the user moves a strip (mixer.order of the payload). */
(function(){
  const _o = mxOrder;   // an order kept in a draft from before may lack strips
  mxOrder = function(){
    const L = _o.apply(this, arguments), x = (E.mx || {}).order; if (!x) return L;
    const has = new Set(x), miss = MX.order.filter(id => !has.has(id)); if (!miss.length) return L;
    const cols = (E.deletedGroups || []).map(c => String((c && c.id) || c));
    return L.concat(miss.filter(id => !L.includes(id) && !isDelMx(id) && mo(id) && !cols.includes(String(id)) && !teMidiPartGone(id)));
  };
  /* a new clip gets its color's name as title; a color without a name gives it none of its own */
  const unnamed = a => { const c = a && a.kind === "track" && a.gid != null && mo(a.gid); if (c && teNoName(a.gid) && a.label === c.name){ a.label = "Clip"; return true; } return false; };
  const wrap = f => function(){ const n = E.added.length, r = f.apply(this, arguments); if (E.added.slice(n).filter(unnamed).length) render(); return r; };
  teAddClipOn = wrap(teAddClipOn); teAddPaletteObject = wrap(teAddPaletteObject); mxAddClip = wrap(mxAddClip);
  const _t = frTargets;   // the words of the play groups
  frTargets = function(){ return _t.apply(this, arguments).map(x => x.g === "Play groups" ? Object.assign({}, x, {label: nameOfV3(x.v)}) : x); };
})();
