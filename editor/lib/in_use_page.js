/* ---- TE-123: ask before something that is still in use is deleted. No deletion leaves an action pointing at nothing.
   One hook on commit() covers every way to delete (button, menu, Delete key, multi selection): what was there before the step
   and is gone after it, and is still used by a widget action or a controller mapping, is asked about FIRST (the step is taken back
   until you answer). "Replace with…" and "Remove the actions" reuse the picker and the parameter table of Fix all; the deletion and
   the action changes are ONE undo step. Dialogs that already ask (delete page, delete colour) show the same section inside them.
   E.iu remembers what was changed for which deletion, so keeping the thing again (Changes ✕, ↶) also puts the actions back.
   Where Save refuses a deletion (teDelWhy, mixer_new_page.js) the action changes made for it are not written either.
   "Send N" on the sends after a deleted one is renumbered in the same step (teRnRest, mixer_new_page.js). */
const IU = {depth:0, pre:null, mute:false, kept:null};

/* ---- what exists ---- */
const iuGoneColours = ()=>new Map((E.deletedGroups || []).map(x=>[String((x && x.id) || x), (x && x.mode) || "delete"]));
function iuItems(fn){   // every widget and clip that is still there
  const col = iuGoneColours();
  D.pages.forEach((p, i)=>{
    if (tePageDeleted(i) || (p.isNew && !(E.newPages || []).some(n=>n.uid === p.uid))) return;
    itemsOf(i).forEach(it=>{
      if (E.edits[it.uid] && E.edits[it.uid].deleted) return;
      if (it.kind == "track" && col.get(String(trackGid(it))) == "delete") return;
      fn(it, i);
    });
  });
}
const iuProfiles = ()=>(window.CTRL_API && window.CTRL_API.profileList) ? window.CTRL_API.profileList() : [];
function iuAlive(){
  const A = new Map();
  iuItems(it=>A.set("o:" + (it.isNew ? it.uid : it.id), {t:"item", uid:it.uid}));
  D.pages.forEach((p, i)=>{ const sid = p.isNew ? p.uid : p.sid;
    if (sid == null || tePageDeleted(i) || (p.isNew && !(E.newPages || []).some(n=>n.uid === p.uid))) return;
    A.set("o:" + sid, {t:"page", name:p.name}); });
  mxOrder().forEach(s=>{ const o = mo(s); if (!o) return;
    A.set("o:" + s, {t:"strip", id:s});
    if (o.au && (o.t == "PluginAudioSource" || o.t == "PluginMIDISource")) A.set("au:" + String(o.au).replace(/^#/, ""), {t:"au", id:s});
    (o.sends || []).forEach((sd, k)=>A.set("send:" + s + ":" + sd, {t:"send", strip:String(s), sid:String(sd), slot:k + 1, bus:String((mo(sd) || {}).bus)})); });
  allFx().forEach(f=>A.set("o:" + f, {t:"fx", id:f}));
  iuProfiles().forEach(p=>A.set("prof:" + (p.source || p.name), {t:"prof", names:[p.name, p.source].filter(Boolean)}));
  return A;
}
function iuName(key, i){   // called while the thing is still there
  const id = key.slice(key.indexOf(":") + 1);
  if (i.t == "page") return 'page "' + i.name + '"';
  if (i.t == "prof") return 'profile "' + id + '"';
  if (i.t == "send") return "send to " + mxName(i.bus) + " on " + mxName(i.strip);
  if (i.t == "au") return "MIDI into " + mxName(i.id);
  if (i.t == "item"){ const it = itemByUid(i.uid); return it ? teItemName(it) : teObjName(id); }
  if (i.t == "fx") return "effect " + fxName(i.id) + fxLetter(i.id);
  const o = mo(i.id) || {};
  return (TNAME[o.t] || "item").toLowerCase() + ' "' + mxName(i.id) + '"';
}
/* a strip or send that exists in the file and that Save can't delete */
function iuUnwritten(key, i){
  if (i.t == "strip" || i.t == "au"){ const o = MO[i.id]; return !!o && o.t != "Effect" && isDelMx(i.id) && !!teDelWhy(i.id); }
  if (i.t == "send") return !!MO[i.sid] && !!MO[i.strip] && !iuGoneColours().has(i.strip) && !teSendWritten(i.strip, i.sid);
  return false;
}

/* ---- who uses it ---- */
function iuHits(a, dead){   // a = {act, subj, p}
  const hits = [], subj = String(a.subj == null ? "" : a.subj), ids = teTargetIds(subj);
  const parts = teTargets(subj).filter(t=>t.id);
  dead.forEach((d, key)=>{
    const id = key.slice(key.indexOf(":") + 1);
    if (d.t == "prof"){ if (d.names.indexOf(subj) >= 0 && /Switch Control Profile/.test(a.act || "")) hits.push({key:key, type:"whole"}); return; }
    if (d.t == "au"){ if (subj.indexOf("Plugin:#" + id + ",") === 0) hits.push({key:key, type:"whole"}); return; }
    if (d.t == "send"){
      if (ids.indexOf(d.strip) < 0) return;
      const own = parts.filter(t=>t.id == d.strip).map(t=>t.par.trim().match(/^:Send (\d+)(?:#\d+)?$/)).find(Boolean);
      const m = own || String((a.p && a.p.Parameter) || "").match(/^Send (\d+)(?:#\d+)?$/);
      if (!m || +m[1] != d.slot) return;
      if (!hits.some(h=>h.type == "send" && h.id == d.strip)) hits.push({key:key, type:"send", id:d.strip, par:{name:"Send " + m[1], src:own ? "subj" : "p"}});
      return;
    }
    if (ids.indexOf(id) >= 0){
      const tok = parts.find(t=>t.id === id), suf = tok.pre === "#" ? tok.par.slice(1).trim() : "";
      let par = null;
      if (suf && suf !== "AUDIO") par = {name:suf, src:"subj"};
      else if (a.p && a.p.Parameter !== undefined && a.p.Parameter !== null && a.p.Parameter !== "" && parts.length == 1) par = {name:String(a.p.Parameter), src:"p"};
      hits.push({key:key, type:"subj", id:id, par:par});
    }
    Object.keys(a.p || {}).forEach(k=>{ if (teTargetIds(a.p[k]).indexOf(id) >= 0) hits.push({key:key, type:"param", id:id, pkey:k}); });
  });
  return hits;
}
const iuHwEntry = k=>(E.hwd || {})[k] || (E.hw || {})[k] || null;
const iuSpecAct = (b, s)=>{ const o = (b && b.acts || []).find(x=>x.j === s.keep) || {};
  return {act: s.make ? s.make : o.id, subj: s.subj !== undefined ? s.subj : o.subj, p: o.params || {}}; };
function iuRows(dead){
  const w = [], h = [], page = [];
  iuItems(it=>{ const uid = it.uid, rows = [];
    (draftOf(uid) || []).forEach((b, bi)=>b.a.forEach((a, ai)=>{ const hits = iuHits(a, dead); if (hits.length) rows.push({bi:bi, ai:ai, hits:hits, a:a}); }));
    if (rows.length) w.push({uid:uid, rows:rows}); });
  const goneProf = [].concat(...[...dead.values()].filter(d=>d.t == "prof").map(d=>d.names));
  const sets = {};
  Object.keys(Object.assign({}, E.hw || {}, E.hwd || {})).forEach(k=>{ const e = iuHwEntry(k); if (e && e.set) sets[[e.prof, e.dev, e.trig].join("\u0000")] = k; });
  Object.keys(sets).forEach(t=>{ const k = sets[t], e = iuHwEntry(k); if (goneProf.indexOf(e.prof) >= 0) return;
    const b = HW.find(x=>x.prof === e.prof && x.dev === e.dev && x.trig === e.trig), rows = [];
    (e.actions || []).forEach((s, n)=>{ const a = iuSpecAct(b, s), hits = iuHits(a, dead); if (hits.length) rows.push({n:n, hits:hits, a:a}); });
    if (rows.length) h.push({k:k, set:true, rows:rows}); });
  HW.forEach(b=>{ if (goneProf.indexOf(b.prof) >= 0 || sets[[b.prof, b.dev, b.trig].join("\u0000")]) return;
    (b.acts || []).forEach(x=>{ const k = hwBaseKey(b) + "\u0000" + x.j, e = iuHwEntry(k); if (e && e.del) return;
      const a = {act:x.id, subj:hwCurSubj(b, x.j), p:x.params || {}}, hits = iuHits(a, dead);
      if (hits.length) h.push({k:k, set:false, base:{key:k, prof:b.prof, dev:b.dev, i:b.i, j:x.j, trig:hwTrig(b.trig), device:b.device, act:x.id || "(action)", old:String(a.subj)}, rows:[{hits:hits, a:a}]}); }); });
  (ACT.page || []).forEach(x=>{ const hits = iuHits(x.a, dead); if (hits.length) page.push({hits:hits}); });
  return {w:w, h:h, page:page};
}
/* what the step `mutate` would delete while it is still used: tried on a copy of the state */
function iuFind(beforeSnap, afterSnap){
  const keep = E;
  try {
    E = JSON.parse(beforeSnap); const B = iuAlive();
    E = JSON.parse(afterSnap); const A = iuAlive(), gone = [...B.keys()].filter(k=>!A.has(k));
    if (!gone.length) return null;
    const dead = new Map();
    gone.forEach(k=>{ const i = B.get(k); if (i.t != "send") return dead.set(k, i);
      if (A.has("o:" + i.strip)) dead.set(k, Object.assign({before:[...B.values()].filter(x=>x.t == "send" && x.strip == i.strip).length}, i)); });
    E = JSON.parse(beforeSnap); const basis = teSendsNow(); E = JSON.parse(afterSnap);
    const R = iuRows(dead);
    const used = new Set();
    R.w.forEach(x=>x.rows.forEach(r=>r.hits.forEach(t=>used.add(t.key))));
    R.h.forEach(x=>x.rows.forEach(r=>r.hits.forEach(t=>used.add(t.key))));
    R.page.forEach(r=>r.hits.forEach(t=>used.add(t.key)));
    if (!used.size) return null;
    const unwritten = [...dead.keys()].filter(k=>iuUnwritten(k, dead.get(k)));
    E = JSON.parse(beforeSnap);
    const things = [...used].map(k=>({key:k, info:dead.get(k), name:iuName(k, dead.get(k))}));
    const goneSlots = {};
    dead.forEach(d=>{ if (d.t == "send") (goneSlots[d.strip] = goneSlots[d.strip] || []).push(d.slot); });
    return {dead:[...dead.keys()], unwritten:unwritten, things:things, rows:R, ch:{mode:"", by:{}}, basis:basis, goneSlots:goneSlots};
  } finally { E = keep; }
}

/* ---- the change of one action ---- */
function iuFix(a, hits, ch){   // -> the new action, or null = the action goes
  if (!hits.length) return a;
  const out = Object.assign({}, a);
  if (ch.mode == "remove"){
    if (hits.some(t=>t.type != "subj" && t.type != "send")) return null;
    out.subj = teTargetWithout(a.subj, hits.map(t=>t.id));
    return out.subj ? out : null;
  }
  for (const t of hits){
    const c = ch.by[t.key]; if (!c) return null;
    if (t.type == "whole"){ out.subj = c.repl; continue; }
    if (t.type == "param"){ out.p = Object.assign({}, out.p, {[t.pkey]:c.repl}); continue; }
    const v = t.par ? c.vals[t.par.src + "|" + t.par.name.toLowerCase()] : "";
    if (v === FR_DEL) return null;
    const keepFx = FX; FX = {repl:c.repl};
    try { out.subj = fxNewSubj({id:t.id, par:t.type == "send" && t.par.src == "subj" ? {src:"subj"} : t.par}, out, v); } finally { FX = keepFx; }
    if (t.par && t.par.src == "p" && String(v).toLowerCase() != t.par.name.toLowerCase()) out.p = Object.assign({}, out.p, {Parameter:v});
  }
  if (!hits.some(t=>t.par && t.par.src == "p")) teSendFollow(out, teSendWas(a));   // one of several targets: the send stays on its bus
  return out;
}

/* ---- write / take back the changes of one record: `still` = the deleted keys that are still deleted ---- */
const iuSame = (a, b)=>JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
const iuCopy = v=>v === undefined ? undefined : clone(v);
function iuList(before, rows, still, ch){
  const L = clone(before), gone = new Set();
  rows.forEach(r=>{ const B = L[r.bi], a = B && B.a[r.ai]; if (!a) return;
    const n = iuFix(a, r.hits.filter(t=>still.has(t.key)), ch);
    if (!n) gone.add(a); else if (n !== a) Object.assign(a, n); });
  L.forEach(b=>{ b.a = b.a.filter(a=>!gone.has(a)); });
  return L.filter((b, i)=>b.a.length || !before[i].a.length);
}
function iuSet(obj, key, v){ if (v === undefined) delete obj[key]; else obj[key] = v; }
function iuHwValue(x, still, ch){   // -> the E.hwd entry of this mapping, or undefined = as before
  if (!x.rows.some(r=>r.hits.some(t=>still.has(t.key)))) return undefined;
  if (x.set){
    const e = clone(x.before), gone = new Set();
    x.rows.forEach(r=>{ const hits = r.hits.filter(t=>still.has(t.key)); if (!hits.length) return;
      const n = iuFix(r.a, hits, ch); if (!n) gone.add(r.n); else e.actions[r.n] = Object.assign({}, e.actions[r.n], {subj:n.subj}, iuPar(r.a, n, hits)); });
    e.actions = e.actions.filter((s, n)=>!gone.has(n)); return e;
  }
  const r = x.rows[0], n = iuFix(r.a, r.hits.filter(t=>still.has(t.key)), ch), b = x.base;
  const e = {key:b.key, prof:b.prof, dev:b.dev, i:b.i, j:b.j, subj:n ? n.subj : b.old, trig:b.trig, device:b.device, act:b.act, old:b.old};
  if (!n) e.del = true;
  else Object.assign(e, iuPar(r.a, n, r.hits));
  return e;
}
/* a mapping whose "Send N" was chosen anew carries it along (the writer keeps the file's parameter otherwise) */
function iuPar(a, n, hits){
  const par = (n.p || {}).Parameter, was = (a.p || {}).Parameter;
  if (n !== a && par === "" && teSendOf(was)) return {par:""};   // no send to that bus on the new target: emptied in the file too
  return n !== a && !!teSendOf(par) && (hits.some(t=>t.type == "send") || par !== was) ? {par:par} : {};
}
/* the parameters a new target offers, without the sends this step takes away */
function iuKnown(S, repl, src, L){
  const gone = (S.goneSlots || {})[teTargetIds(repl)[0]] || [];
  return fxKnownParams(repl, src, L).filter(n=>{ const x = teSendOf(n); return !x || gone.indexOf(x.n) < 0; });
}
/* what a record holds is counted as the sends were before its step (R.basis); what is written is counted as they are now */
const iuBlocks = (L, M)=>L === undefined ? undefined : teRnBlocks(clone(L), M);
const iuEntry = (e, M)=>e === undefined ? undefined : teRnHw(clone(e), M);
function iuWrite(R, keys, done){
  const still = new Set(keys), M = teRnMap(R.basis, teSendsNow());
  done = done || new Set(); done.add(R);
  E.drafts = E.drafts || {}; E.actions = E.actions || {}; E.hw = E.hw || {}; E.hwd = E.hwd || {};
  R.w.forEach(w=>{
    const raw = iuList(w.before, w.rows, still, R.ch), back = iuSame(raw, w.before), next = teRnBlocks(raw, M);
    const inD = E.drafts[w.uid] !== undefined && iuSame(E.drafts[w.uid], w.after), inA = E.actions[w.uid] !== undefined && iuSame(E.actions[w.uid], w.after);
    if (inA){ iuSet(E.actions, w.uid, back ? iuBlocks(w.bA, M) : clone(next)); done.add(E.actions[w.uid]); }
    if (inD){ iuSet(E.drafts, w.uid, back ? iuBlocks(w.bD, M) : clone(next)); done.add(E.drafts[w.uid]); }
    else if (!inA && iuSame(draftOf(w.uid), w.after)){ E.drafts[w.uid] = clone(next); done.add(E.drafts[w.uid]); }
    w.after = next;
  });
  R.h.forEach(x=>{
    const v = iuEntry(iuHwValue(x, still, R.ch), M);
    const inD = x.after !== undefined && iuSame(E.hwd[x.k], x.after), inA = x.after !== undefined && iuSame(E.hw[x.k], x.after);
    if (x.after === undefined){ if (v !== undefined){ E.hwd[x.k] = v; done.add(v); } }
    else {
      if (inA){ iuSet(E.hw, x.k, v === undefined ? iuEntry(x.bHw, M) : v); done.add(E.hw[x.k]); }
      if (inD){ iuSet(E.hwd, x.k, v === undefined ? iuEntry(x.bHwd, M) : v); done.add(E.hwd[x.k]); }
    }
    x.after = iuCopy(v);
  });
}
function iuApply(S){   // on the state that already has the deletion; the caller owns the undo step
  const R = {keys:S.dead, still:S.dead.slice(), unwritten:S.unwritten, ch:clone(S.ch), basis:S.basis,
    w:S.rows.w.map(x=>({uid:x.uid, rows:x.rows.map(r=>({bi:r.bi, ai:r.ai, hits:r.hits})), before:clone(draftOf(x.uid)), after:clone(draftOf(x.uid)),
      bD:iuCopy((E.drafts || {})[x.uid]), bA:iuCopy((E.actions || {})[x.uid])})),
    h:S.rows.h.map(x=>({k:x.k, set:x.set, base:x.base, rows:x.rows.map(r=>({n:r.n, hits:r.hits, a:{act:r.a.act, subj:r.a.subj, p:r.a.p}})),
      before:x.set ? clone(iuHwEntry(x.k)) : undefined, bHwd:iuCopy((E.hwd || {})[x.k]), bHw:iuCopy((E.hw || {})[x.k])}))};
  const done = new Set();
  iuWrite(R, R.keys, done);
  teRnRest(S.basis, teSendsNow(), done);
  (E.iu = E.iu || []).push(R);
}
function iuReconcile(done){   // a deleted thing that is back gets its actions back
  if (!E.iu || !E.iu.length) return false;
  const A = iuAlive(); let ch = false;
  E.iu.slice().reverse().forEach(R=>{ const still = R.still.filter(k=>!A.has(k)); if (still.length == R.still.length) return; iuWrite(R, still, done); R.still = still; ch = true; });
  if (ch) E.iu = E.iu.filter(R=>R.still.length);
  return ch;
}

/* ---- the question ---- */
function iuWhy(S){   // why Save refuses (the strip's own reason; a send is refused with its bus or strip)
  const out = [];
  S.unwritten.forEach(k=>{ const why = k.indexOf("o:") === 0 ? teDelWhy(k.slice(2)) : ""; if (why && out.indexOf(why) < 0) out.push(why); });
  return out.length ? " Reason: " + esc(out.join("; ")) + "." : "";
}
function iuOld(a, t){   // the old target (without parameter) one hit of an action stands for
  if (t.type == "param") return String((a.p || {})[t.pkey] || "");
  return fxBase(t.type == "whole" ? a.subj : String(a.subj).split(",").find(x=>teTargetIds(x).indexOf(t.id) >= 0) || a.subj);
}
function iuFit(rows){ return fxFitFn(rows.map(r=>({a:r.a, total:r.t.type == "subj" ? String(r.a.subj).split(",").filter(Boolean).length : 1,
  old:iuOld(r.a, r.t), free:r.t.type == "send" || r.t.type == "param"}))); }
function iuKinds(S, key){   // the rows of one thing, and its parameter lines
  const rows = [], lines = new Map();
  const add = (a, t)=>{ rows.push({a:a, t:t}); if (t.par){ const k = t.par.src + "|" + t.par.name.toLowerCase();
    if (!lines.has(k)) lines.set(k, {k:k, name:t.par.name, src:t.par.src, n:0, olds:[]}); lines.get(k).n++; lines.get(k).olds.push(iuOld(a, t)); } };
  [...S.rows.w, ...S.rows.h].forEach(x=>x.rows.forEach(r=>r.hits.forEach(t=>{ if (t.key === key) add(r.a, t); })));
  return {rows:rows, lines:[...lines.values()]};
}
function iuPlan(S){
  const ch = S.ch, no = why=>({ok:false, why:why});
  if (!ch.mode) return no("Pick what happens to the actions.");
  if (ch.mode != "replace") return {ok:true, why:""};
  for (const th of S.things){
    const K = iuKinds(S, th.key); if (!K.rows.length) continue;
    const c = ch.by[th.key] || (ch.by[th.key] = {repl:"", pmap:{}});
    const T = c.repl ? fxTarget(c.repl) : null; if (!T) return no("Pick a new target for " + th.name + ".");
    for (const r of K.rows){
      const al = r.t.type == "send" || r.t.type == "param" ? null : fxAllowedKinds(r.a);
      if (al && !T.kinds.some(k=>al.indexOf(k) >= 0)) return no('"' + teNoNum(aName(r.a)) + '" cannot point at ' + T.label + ".");
      if (String(r.a.subj).split(",").filter(Boolean).length > 1 && r.t.type == "subj" && !/^#[A-Za-z0-9_]+$/.test(c.repl)) return no("A list of targets needs a single clip or item.");
    }
    c.vals = {};
    for (const L of K.lines){ c.vals[L.k] = frMatchParam(L.name, iuKnown(S, c.repl, L.src, L), c.pmap[L.k], L.olds, c.repl);
      if (!c.vals[L.k]) return no('Pick a new parameter for "' + fxParamWord(L.name, L.olds) + '" (' + th.name + ")."); }
  }
  for (const x of S.rows.h){ if (!x.set) continue; for (const r of x.rows){ const n = iuFix(r.a, r.hits, ch);
    if (n && !/^#/.test(String(n.subj))) return no("A controller change that is not saved yet only takes a single item: save first, or remove."); } }
  return {ok:true, why:""};
}
function iuOptions(html, S){   // the picker without what is being deleted
  const gone = S.dead.map(k=>({t:k.slice(0, k.indexOf(":")), id:k.slice(k.indexOf(":") + 1)}));
  return html.replace(/<option value="([^"]*)"[^>]*>[^<]*<\/option>/g, (m, v)=>gone.some(g=>
    g.t == "o" ? teTargetIds(v).indexOf(g.id) >= 0 : g.t == "prof" ? v === esc(g.id) : g.t == "au" ? v.indexOf("Plugin:#" + g.id + ",") === 0 : false) ? "" : m);
}
function iuCount(S, key){
  const has = r=>r.hits.some(t=>!key || t.key === key);
  const nA = S.rows.w.reduce((n, x)=>n + x.rows.filter(has).length, 0), nW = S.rows.w.filter(x=>x.rows.some(has)).length;
  const nH = S.rows.h.filter(x=>x.rows.some(has)).length, nP = S.rows.page.filter(has).length, out = [];
  if (nA) out.push(nA + " action(s) on " + nW + " widget(s)");
  if (nH) out.push(nH + " controller mapping(s)");
  if (nP) out.push(nP + " project-wide action(s)");
  return out.join(", ");
}
function iuDraw(box, S, onState){
  const P = iuPlan(S), radio = (v, text)=>'<label><input type="radio" name="iumode" value="' + v + '"' + (S.ch.mode == v ? " checked" : "") + "> " + text + "</label>";
  let h = '<div class="warn"><b>Still in use:</b> ' + esc(iuCount(S)) + "<ul style='margin:4px 0 0 18px;padding:0'>" +
    S.things.slice(0, 12).map(t=>"<li>" + esc(t.name) + " <span style='color:var(--dim)'>" + esc(iuCount(S, t.key)) + "</span></li>").join("") +
    (S.things.length > 12 ? "<li>and " + (S.things.length - 12) + " more</li>" : "") + "</ul></div>" +
    '<div class="row" style="justify-content:flex-start;gap:14px;flex-wrap:wrap">' + radio("replace", "Replace with…") + radio("remove", "Remove the actions") + "</div>";
  if (S.ch.mode == "remove") h += "<div class='hint'>The widgets stay. In a list of targets only the deleted one is taken out.</div>";
  if (S.ch.mode == "replace"){
    h += "<div style='max-height:34vh;overflow:auto'>";
    S.things.forEach((th, n)=>{ const K = iuKinds(S, th.key); if (!K.rows.length) return;
      const c = S.ch.by[th.key];
      const fit = iuFit(K.rows);
      h += '<div class="k">' + esc(th.name) + "</div>" + iuOptions(frPickerHTML("iuto" + n, "targets", {any:false, extra:fxExtraTargets(), fit:v=>(!!c && v === c.repl) || fit(v)}), S);
      if (K.lines.length && c && c.repl) h += frParamTableHTML(K.lines.map(L=>Object.assign({}, L, {k:n + "~" + L.k})),
        {known:L=>iuKnown(S, c.repl, L.src, L), val:L=>frMatchParam(L.name, iuKnown(S, c.repl, L.src, L), c.pmap[L.k.slice(L.k.indexOf("~") + 1)], L.olds, c.repl),
         label:(n, L, isNew)=>fxParamWord(n, isNew ? [c.repl] : L.olds), skip:false});
    });
    h += "</div>";
    if (S.rows.page.length) h += "<div class='hint'>Project-wide actions can't be replaced here: they are removed when you save.</div>";
  }
  if (S.unwritten.length) h += "<div class='hint'>Save can't delete " + esc(S.things.filter(t=>S.unwritten.indexOf(t.key) >= 0).map(t=>t.name).join(", ") || "this") +
    " yet: it stays in the file, and so do its actions." + iuWhy(S) + "</div>";
  if (S.ch.mode && !P.ok) h += '<div class="warn">' + esc(P.why) + "</div>";
  box.innerHTML = h;
  const again = ()=>iuDraw(box, S, onState);
  box.querySelectorAll("[name=iumode]").forEach(r=>r.onchange = ()=>{ S.ch.mode = r.value; again(); });
  S.things.forEach((th, n)=>{ const el = S.ch.mode == "replace" ? document.getElementById("iuto" + n) : null; if (!el) return;
    const c = S.ch.by[th.key] || (S.ch.by[th.key] = {repl:"", pmap:{}});
    el.value = c.repl; el.onchange = ()=>{ c.repl = el.value; c.pmap = {}; again(); }; });
  box.querySelectorAll("[data-frl]").forEach(el=>el.onchange = ()=>{ const k = el.dataset.frl, i = k.indexOf("~");
    S.ch.by[S.things[+k.slice(0, i)].key].pmap[k.slice(i + 1)] = el.value; again(); });
  IU.redraw = again; IU.S = S;   // also the way tests answer
  onState(P.ok);
}
function iuPrefill(S){   // a removed send: the same strip is the natural new target (only the parameter is new)
  S.things.forEach(th=>{ if (th.info.t != "send") return; const K = iuKinds(S, th.key); if (!K.rows.length) return;
    const tok = String(K.rows[0].a.subj).split(",").find(t=>teTargetIds(t).indexOf(th.info.strip) >= 0) || "";
    S.ch.by[th.key] = {repl:tok.replace(/:Send \d+(#\d+)?$/, "").trim(), pmap:{}}; });
}
function iuAsk(beforeSnap, afterSnap, S){
  iuPrefill(S);
  const n = S.things.length, B = document.getElementById("mbox"); B.className = "box"; if (B.style) B.style.width = "min(860px,94vw)";
  B.innerHTML = "<h2>🗑 Delete " + esc(n == 1 ? S.things[0].name : n + " things") + "</h2><div id='iubox'></div>" +
    "<div class='row'><button class='tb' id='iuno'>Cancel</button><button class='tb primary' id='iugo' disabled>Delete</button></div>";
  document.getElementById("modal").style.display = "flex";
  const go = document.getElementById("iugo");
  document.getElementById("iuno").onclick = closeModal;
  go.onclick = ()=>{
    if (!iuPlan(S).ok) return;
    if (snap() !== beforeSnap){ closeModal(); return toast("Nothing deleted", "The project changed while the question was open. Delete again."); }
    closeModal();
    IU.depth++;
    try { commit(()=>{ E = JSON.parse(afterSnap); iuApply(S); }); } finally { IU.depth--; }
    const k = IU.kept || ["Deleted", ""];
    toast(k[0], (S.ch.mode == "remove" ? "Actions removed" : "Actions replaced") + " (" + iuCount(S) + "). Ctrl+Z = undo");
    if (window.teSyncCtrl) window.teSyncCtrl();
  };
  iuDraw(document.getElementById("iubox"), S, ok=>{ go.disabled = !ok; });
}
/* dialogs that already ask (delete page, delete colour): the same section inside them, answered with their own button */
function iuEmbed(go, mutate, watch, prefill){
  const box = document.getElementById("iubox"), run = go.onclick; let S = null, ch = {mode:"", by:{}};
  const draw = ()=>{
    const before = snap(), keep = E; let after;
    E = JSON.parse(before); try { mutate(); after = snap(); } finally { E = keep; }
    S = iuFind(before, after);
    if (!S){ box.innerHTML = ""; go.disabled = false; return; }
    S.ch = ch; if (prefill) prefill(S);
    iuDraw(box, S, ok=>{ go.disabled = !ok; });
  };
  go.onclick = e=>{
    if (S){ if (!iuPlan(S).ok) return; IU.pre = S.ch; }
    try { run.call(go, e); } finally { IU.pre = null; }
  };
  watch.forEach(el=>{ if (el) el.onchange = draw; });
  draw();
}

/* ---- the hooks ---- */
const _iuCommit = commit;
commit = function(fn){
  if (IU.depth || teDf.depth) return _iuCommit.apply(this, arguments);
  const before = snap(), redo = redoS.slice(), selB = [...sel], mxS = mxSel, mxB = mxSub, sendsB = teSendsNow();
  IU.depth++; IU.numbered = false;
  try { _iuCommit(fn); } finally { IU.depth--; }
  const after = snap();
  if (after === before) return;
  const S = iuFind(before, after);
  if (S && IU.pre){ S.ch = IU.pre; iuPlan(S); iuApply(S); cleanEdits(); afterChange(); return; }
  if (S){   // take the step back and ask
    E = JSON.parse(before); undoS.pop(); redoS = redo;
    sel.clear(); selB.forEach(u=>sel.add(u)); mxSel = mxS; mxSub = mxB;
    afterChange();
    IU.mute = true; IU.kept = null;
    setTimeout(()=>{ IU.mute = false; sel.clear(); selB.forEach(u=>sel.add(u)); iuAsk(before, after, S); if (window.teSyncCtrl) window.teSyncCtrl(); }, 0);
    return;
  }
  const done = new Set(), back = iuReconcile(done), moved = !IU.numbered && teRnRest(sendsB, teSendsNow(), done);
  if (back || moved){ cleanEdits(); afterChange(); }
};
const _iuToast = toast;
toast = function(t, body){ if (IU.mute){ IU.kept = [t, body]; return; } return _iuToast.apply(this, arguments); };
const _iuRemoveData = teRemoveData;
teRemoveData = function(X, c){
  const sendsB = teWith(X, ()=>teSendsNow()), r = _iuRemoveData.apply(this, arguments);
  IU.numbered = true;   // (the ✕ on a Changes entry: the commit around it must not count the sends a second time)
  teWith(X, ()=>{ const done = new Set(), back = iuReconcile(done), moved = teRnRest(sendsB, teSendsNow(), done); if (back || moved) cleanEdits(); });
  return r;
};
const _iuPayload = buildPushPayload;
buildPushPayload = function(){
  if (!(E.iu || []).some(R=>R.still.some(k=>R.unwritten.indexOf(k) >= 0))) return _iuPayload.apply(this, arguments);
  const keep = E, args = arguments;
  E = JSON.parse(JSON.stringify(keep));
  try { E.iu.forEach(R=>iuWrite(R, R.still.filter(k=>R.unwritten.indexOf(k) < 0))); cleanEdits(); return _iuPayload.apply(this, args); }
  finally { E = keep; }
};
/* one dialog for a colour, whichever way it is deleted: "Delete colour…" and the panel's Delete button */
const _iuMxDelete = mxDelete;
mxDelete = function(id){ const o = mo(id); return o && o.t == "Group" && !isNewMx(id) ? teDeleteColour(id) : _iuMxDelete.apply(this, arguments); };
