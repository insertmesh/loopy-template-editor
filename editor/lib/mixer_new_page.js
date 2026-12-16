/* ---------- round 1 (2026-12-15): new bus, hardware input placeholder and sends are WRITTEN ----------
   They are made in the mixer like before (E.mx.add, undoable, listed in Changes). Only the save part is new: a new bus / input / send becomes
   a create + refs entry of the same payload that new colours use (lp_push05 create / refs), so the writer's checks and the save's "skip only
   the bad item" logic apply. The page's provisional ids are numbers; in the payload they get a letter prefix ("mx" + id) so they can never be
   mistaken for a real object id, and every "#<provisional id>" inside an action Subject gets the same prefix (the writer turns it into the
   real id, the same way it does for a new widget). Nothing here changes how the mixer is edited. */
const TE_MX_UID = "mx";
const teMxUid = id => TE_MX_UID + id;
const TE_MX_KINDS = ["AudioBus", "HardwareAudioSource"];
function teMxAdd(){ return ((E.mx || {}).add) || {}; }
function teMxIsNewStrip(id){ const o = teMxAdd()[id]; return !!o && TE_MX_KINDS.includes(o.t) && !isDelMx(id); }
function teMxStripOk(id){   // an existing strip the writer can attach a send to, or a new bus / input
  if (teMxIsNewStrip(id)) return true;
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
  const L = mxOrder().concat(Object.keys(teMxAdd()).filter(k=>TE_MX_KINDS.includes(teMxAdd()[k].t)));
  for (const s of L){ if (isDelMx(s)) continue; const o = mo(s); if (o && (o.sends || []).includes(sid)) return s; }
  return null;
}
function teMxSendOk(sid){
  const o = teMxAdd()[sid]; if (!o || o.t !== "AudioBusSend" || isDelMx(sid)) return false;
  const own = teMxOwnerOf(sid); if (own === null || !teMxStripOk(own)) return false;
  if (!teMxBusOk(o.bus) || String(o.bus) === String(own)) return false;
  return true;
}
function teMxNewParts(){
  const add = teMxAdd(), out = {create: [], refs: [], ids: new Set(), sends: new Set()};
  const proj = Number(TE.projId);
  if (!Number.isInteger(proj)) return out;
  const bus = Object.keys(add).filter(id=>add[id].t === "AudioBus" && !isDelMx(id));
  const inp = Object.keys(add).filter(id=>add[id].t === "HardwareAudioSource" && !isDelMx(id));
  bus.forEach(id=>{
    const o = mo(id);
    const j = {title: String(o.name || "Bus"), gain: Number(o.gain), muted: !!o.muted, solo: !!o.solo, mutedBySolo: false,
      sends: [], preFaderEffects: [], postFaderEffects: []};
    out.create.push({type: "AudioBus", uid: teMxUid(id), like: "auto", json: j, soft: o.balance ? {balance: Number(o.balance)} : {}, drop: o.balance ? [] : ["balance"]});
    out.refs.push({id: proj, key: "audioBuses", op: "append", ref: ["AudioBus", teMxUid(id)]});
    out.refs.push({id: proj, key: "mixerChannelsOrder", op: "place", ref: ["AudioBus", teMxUid(id)]});
    out.ids.add(id);
  });
  inp.forEach(id=>{
    const o = mo(id), grp = L=>({_type: "Set", _value: (L || []).filter(g=>mo(g) && !isDelMx(g) && mo(g).t === "Group").map(g=>teMxRef("Group", g))});
    const j = {title: String(o.name || "Input"), gain: Number(o.gain), inputGain: o.inputGain == null ? 1 : Number(o.inputGain), muted: !!o.muted,
      inputMuted: false, mutedBySolo: false, targets: grp(o.targets), sends: [], preFaderEffects: [], postFaderEffects: []};
    const soft = {solo: !!o.solo, balance: Number(o.balance || 0), monitor: !!o.monitor, monitorThroughTargets: grp(o.monitorThrough),
      mixerMuteControlsInput: !!o.muteAtInput,
      outputBusDestinations: {_type: "Set", _value: (o.outputs || []).filter(t=>mo(t) && mo(t).t === "MasterOutputChannel").map(t=>({_type: "MasterOutputChannel", _value: Number(t)}))}};
    out.create.push({type: "HardwareAudioSource", uid: teMxUid(id), like: "auto", json: j, soft, placeholder: true});
    out.refs.push({id: proj, key: "audioSources", op: "append", ref: ["HardwareAudioSource", teMxUid(id)]});
    out.refs.push({id: proj, key: "mixerChannelsOrder", op: "place", ref: ["HardwareAudioSource", teMxUid(id)]});
    out.ids.add(id);
  });
  Object.keys(add).filter(id=>add[id].t === "AudioBusSend").forEach(sid=>{
    if (!teMxSendOk(sid)) return;
    const o = add[sid], own = teMxOwnerOf(sid), j = {bus: teMxRef("AudioBus", o.bus), position: Number(o.pos == null ? 3 : o.pos)};
    if (o.amount) j.amount = Number(o.amount);
    out.create.push({type: "AudioBusSend", uid: teMxUid(sid), json: j});
    out.refs.push({id: add[own] ? teMxUid(own) : Number(own), key: "sends", op: "append", ref: ["AudioBusSend", teMxUid(sid)]});
    out.sends.add(sid);
  });
  return out;
}
/* "#<provisional id>" -> "#mx<id>" in every text of a payload part (action Subjects, parameters, controller bindings) */
function teMxRewrite(v, ids){
  if (!ids.length) return v;
  if (typeof v === "string"){ let s = v; ids.forEach(id=>{ s = s.replace(new RegExp("#" + id + "(?![\\w])", "g"), "#" + teMxUid(id)); }); return s; }
  if (Array.isArray(v)) return v.map(x=>teMxRewrite(x, ids));
  if (v && typeof v === "object"){ const o = {}; Object.keys(v).forEach(k=>{ o[k] = teMxRewrite(v[k], ids); }); return o; }
  return v;
}
(function(){
  const _p = buildPushPayload;
  buildPushPayload = function(){
    const P = _p.apply(this, arguments);
    if (E.orphans) P.orphanTriggers = true;   // item 3: Problems tab, "Remove leftover trigger IDs"
    const N = teMxNewParts();
    if (N.ids.size || N.sends.size){
      const ids = [...N.ids];
      P.actions = teMxRewrite(P.actions, ids); P.hw = teMxRewrite(P.hw, ids);
      P.create = (P.create || []).concat(N.create); P.refs = (P.refs || []).concat(N.refs);
    }
    return P;
  };
  const _w = mxWritten;
  mxWritten = function(c, MP, A){
    if (c.cls === "new" && c.mx){ const o = teMxAdd()[c.uid]; if (o && (TE_MX_KINDS.includes(o.t) || o.t === "AudioBusSend")){ const N = teMxNewParts(); return N.ids.has(c.uid) || N.sends.has(c.uid); } }
    if (c.cls === "edit" && String(c.uid).indexOf("__") !== 0){   // the original gives up when the mixer part of the payload is empty; sends now travel in create / refs
      const p = (E.mx && E.mx.p && E.mx.p[c.uid]) || null;
      if (p && Array.isArray(p.sends) && teMxSendsAppendOnly(c.uid)) return mxPatchPayload(c.uid, A) !== null;
    }
    return _w.apply(this, arguments);
  };
  // an effect that sits ONLY on a brand-new bus / input has no slot list in the file to go into yet: it is not carried, so the safety net names it
  const _ap = mxAddPayload;
  mxAddPayload = function(){
    const A = _ap.apply(this, arguments);
    Object.keys(A.add || {}).forEach(id=>{ const o = A.add[id]; if (o && o.t === "Effect"){ const ow = fxOwners(id); if (ow.length && ow.every(([s])=>teMxIsNewStrip(s))) delete A.add[id]; } });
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
  if (L.length < base.length || !base.every((v, i)=>L[i] === v)) return false;
  return L.slice(base.length).every(sid=>teMxSendOk(sid));
}

/* Changes list: a new hardware input says what it is */
(function(){
  const _c = mxChanges;
  mxChanges = function(){
    const out = _c.apply(this, arguments), add = teMxAdd();
    out.forEach(r=>{ const o = r.cls === "new" && add[r.uid]; if (o && o.t === "HardwareAudioSource"){
      r.t = "New hardware input placeholder \"" + mxName(r.uid) + "\""; r.s = "written as a placeholder: on the iPad, tap it and choose Replace · position " + (mxOrder().indexOf(r.uid) + 1) + " in the mixer"; } });
    return out;
  };
})();
