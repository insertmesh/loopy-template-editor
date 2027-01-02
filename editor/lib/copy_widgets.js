/* ---- 27_copy_widgets (2026-12-09, Samuel's design): Ctrl+C / Ctrl+V copy and paste WHOLE widgets ----
   Copy = the selection (one or several widgets / clips): look, size, options, labels, style AND all actions;
   a clip keeps its colour group. Controller mappings (hardware triggers in the controller profiles) are NOT copied.
   Paste = on the page that is open now (same or another page of this file), keeping the selection's relative
   layout, at the nearest free spot. If the whole block fits nowhere, nothing is pasted (no overlaps).
   Action targets that point at a widget / clip INSIDE the copied selection follow the copies (#src -> #new uid;
   the writer maps the uid to the real id when you save, G1). Targets outside the selection stay as they are.
   Actions land APPLIED (E.actions), not as drafts: the writer path is the same one an applied Duplicate draft
   uses (build_action copies the source action verbatim via a.src), so a paste pushes without an extra step.
   The action-only copy options (copy all actions / one gesture, smart paste) are right-click only now. */
let WCLIP = null;   // {page, box:[x,y,w,h], items:[{tok, it, acts}], nDraft}
function teWidgetTok(it){ return String(it.isNew ? it.uid : it.id); }
function teCopyWidgets(uids){
  uids = uids || [...sel];
  const items = uids.map(itemByUid).filter(it=>it && !it.deleted);
  if (!items.length) return toast("Nothing to copy", "Select one or more widgets first.");
  const x0 = Math.min(...items.map(i=>i.frame[0])), y0 = Math.min(...items.map(i=>i.frame[1]));
  const x1 = Math.max(...items.map(i=>i.frame[0]+i.frame[2])), y1 = Math.max(...items.map(i=>i.frame[1]+i.frame[3]));
  let nDraft = 0, nAct = 0;
  WCLIP = {page:cur, box:[x0, y0, x1-x0, y1-y0], items:items.map(it=>{
    if (E.drafts && E.drafts[it.uid]) nDraft++;
    const acts = clone(actsOf(it.uid)); nAct += acts.reduce((n,b)=>n+b.a.length, 0);
    const snap = clone(Object.assign({}, it, {gid: it.kind=="track" ? trackGid(it) : undefined, color: colorFor(it)}));
    return {tok: teWidgetTok(it), it: snap, acts};
  }), nDraft};
  const nc = items.filter(i=>i.kind=="track").length;
  toast("Copied "+items.length+" widget(s)",
    (nAct ? nAct+" action(s) come along. " : "")+(nc ? nc+" clip(s) keep their color group. " : "")+
    "Controller mappings are not copied. "+(nDraft ? "⚠ "+nDraft+" unapplied action draft(s) were NOT copied (apply them first). " : "")+
    "Open any page → Ctrl+V (or right-click → Paste widget(s)).");
}
// "#10561,#10562" / "#3111:gain": a target that names a copied item -> its copy ("Press#8" is a cell, not object 8)
const teRemapSubj = (subj, map)=>teTargetMap(subj, map);
// parameters can name targets too (Track Merge "Source Track": "#10610"): same remap, every string inside
function teRemapVals(v, map){
  if (typeof v=="string") return teTargetMap(v, map);
  if (Array.isArray(v)) return v.map(x=>teRemapVals(x, map));
  if (v && typeof v=="object"){ const o = {}; for (const k in v) o[k] = teRemapVals(v[k], map); return o; }
  return v;
}
// top-left corner for the whole block on the open page: `pref` first, then the nearest free 0.25 grid spot
function tePasteSpot(pref){
  const [bx,by,bw,bh] = WCLIP.box, [mx,my] = DIMS[cur];
  if (bw > mx+1e-6 || bh > my+1e-6) return null;
  const fits = (ox,oy)=> WCLIP.items.every(c=>{ const f = c.it.frame;
    return spotFree(Math.round((f[0]-bx+ox)*100)/100, Math.round((f[1]-by+oy)*100)/100, f[2], f[3], mx, my, c.it.kind); });
  const tries = [];
  if (pref) tries.push(pref);
  if (cur!==WCLIP.page) tries.push([bx,by]);
  tries.push([bx+bw,by],[bx,by+bh],[bx-bw,by],[bx,by-bh]);
  for (const [a,b] of tries) if (a>=0 && b>=0 && fits(a,b)) return [a,b];
  const [px,py] = pref || [bx,by], cand = [];
  for (let b=0; b+bh<=my+1e-6; b+=SNAP) for (let a=0; a+bw<=mx+1e-6; a+=SNAP) cand.push([a,b,Math.hypot(a-px,b-py)]);
  cand.sort((p,q)=>p[2]-q[2] || p[1]-q[1] || p[0]-q[0]);
  for (const [a,b] of cand) if (fits(a,b)) return [a,b];
  return null;
}
function tePasteWidgets(pref){
  if (!WCLIP) return toast("Nothing to paste", "Select widgets and press Ctrl+C (or right-click → Copy widget(s)) first.");
  if (typeof tePageDeleted=="function" && tePageDeleted(cur)) return toast("Not pasted", "This page is marked for deletion.");
  const [bx,by,bw,bh] = WCLIP.box, spot = tePasteSpot(pref);
  if (!spot) return toast("Doesn't fit — nothing pasted",
    `The copied block (${WCLIP.items.length} widget(s), ${fmt(bw)} × ${fmt(bh)} units) has no free spot on "${D.pages[cur].name}" without overlapping. Make room or paste on another page.`);
  const [ox,oy] = spot, map = {}, ns = new Set(); let nAct = 0, nClip = 0;
  commit(()=>{
    WCLIP.items.forEach(c=>{ map[c.tok] = "new"+(E.next++); });
    WCLIP.items.forEach(c=>{
      const it = c.it, nid = map[c.tok], [x,y,w,h] = it.frame, fr = [Math.round((x-bx+ox)*100)/100, Math.round((y-by+oy)*100)/100, w, h];
      const src = it.isNew ? it.from : it.id, isClip = it.kind=="track";
      const a = {uid:nid, page:cur, isNew:true, from: isClip ? null : (src===undefined ? null : src), kind:it.kind, label:it.label, color:it.color, frame:fr,
        options:it.options, titles:it.titles, count:it.count, index:it.index, style:it.style, value:it.value, on:false, toggle:it.toggle, feedback:it.feedback,
        group:it.group, content:"new, empty", filled:false, midiclip:it.midiclip, gestures:[], midi:[], flags:[],
        src:"copy of \""+(it.label||KINDNAME[it.kind]||"widget")+"\" from "+(D.pages[WCLIP.page]||{name:"?"}).name,
        notes:["Copy of "+teItemName(it)+" (Ctrl+C / Ctrl+V). Gets its real ID when you save. Actions came along; controller mappings did not."]};
      if (isClip){ a.gid = it.gid; a.loop = it.loop===undefined ? true : it.loop; a.pageUid = tePageUid(cur) || undefined; nClip++; }
      E.added.push(a); ns.add(nid);
      const L = (c.acts||[]).map(b=>{ const cb = clone(b);
        cb.a.forEach(x=>{ if (!x.src && b.b!==null && b.b!==undefined) x.src = [b.b, x.n===undefined ? null : x.n]; x.subj = teRemapSubj(x.subj, map);
          if (x.p) x.p = teRemapVals(x.p, map); if (x.x) x.x = teRemapVals(x.x, map); });
        cb.b = null; return cb; }).filter(b=>b.a.length);
      if (L.length){ E.actions[nid] = L; nAct += L.reduce((n,b)=>n+b.a.length, 0); }
    });
    sel = ns;
  });
  toast("Pasted "+ns.size+" widget(s) on "+D.pages[cur].name,
    "At x "+fmt(ox)+" y "+fmt(oy)+". "+(nAct ? nAct+" action(s) included (applied, go out with the next Save). " : "")+
    (nClip ? nClip+" clip(s) in their color group, empty (no audio). " : "")+"Controller mappings not copied. Ctrl+Z = undo");
}

/* ---- Copy color / Paste color (TE-161), right-click only. Its own clipboard: apart from Ctrl+C / Ctrl+V and from the action clipboard.
   widget -> widget: the widget color. clip -> clip: the Loopy Color. clip -> widget: the clip's visible color.
   widget -> clip: only a Loopy Color with exactly that color value, else the clip stays. ---- */
var CCLIP = null;   // {clip: copied from a clip, gid: its Loopy Color, color}
function teCopyColor(uid){
  const it = itemByUid(uid); if (!it) return;
  CCLIP = {clip: it.kind=="track", gid: it.kind=="track" ? trackGid(it) : null, color: colorFor(it).toLowerCase()};
  const pb = document.getElementById("cpaste"); if (pb) pb.disabled = false;
  toast("Color copied");
}
function tePasteColor(uids){
  if (!CCLIP) return;
  const live = mxColours().map(String), exact = live.find(id=>String((mo(id)||{}).color || "").toLowerCase() === CCLIP.color);
  const plan = [], miss = []; let same = 0;
  uids.forEach(uid=>{
    const it = itemByUid(uid); if (!it) return;
    if (it.kind != "track"){ if (colorFor(it).toLowerCase() === CCLIP.color) same++; else plan.push([uid, {color: CCLIP.color}]); return; }
    const own = trackGid(it);
    if (!CCLIP.clip && own && String((mo(own)||{}).color || "").toLowerCase() === CCLIP.color){ same++; return; }   // already a Color of that value
    const gid = CCLIP.clip && CCLIP.gid ? live.find(id=>id === String(CCLIP.gid)) : exact;
    if (!gid) miss.push(uid); else if (String(own) === gid) same++; else plan.push([uid, {gid, group: mxName(gid)}]);
  });
  if (plan.length) commit(()=>plan.forEach(([uid, patch])=>setEdit(uid, patch)));
  const left = same + miss.length;
  toast(`Color pasted: ${plan.length} changed, ${left} not changed`,
    (same ? `${same} already had it. ` : "") + (miss.length ? `${miss.length} clip(s): ${CCLIP.clip && CCLIP.gid ? "the copied Loopy Color was deleted" : "no Loopy Color has exactly this color"}. ` : "") + (plan.length ? "Ctrl+Z = undo." : ""));
}
/* the same two in the Widget tab. Copy takes one color: several widgets / clips must agree on it (a clip among them gives its Loopy Color) */
function teColorBtns(items){
  const one = new Set(items.map(i=>colorFor(i).toLowerCase())).size == 1 && new Set(items.filter(i=>i.kind=="track").map(i=>String(trackGid(i)))).size < 2;
  const src = items.find(i=>i.kind=="track") || items[0];
  return `<div class="acts"><button class="tb" id="ccopyc" data-uid="${src.uid}" ${one?"":"disabled"}>Copy color</button><button class="tb" id="cpaste" ${CCLIP?"":"disabled"}>Paste color</button></div>`;
}
function teColorBtnsBind(P){
  const c = P.querySelector("#ccopyc"), p = P.querySelector("#cpaste");
  if (c) c.onclick = ()=>teCopyColor(c.dataset.uid);
  if (p) p.onclick = ()=>{ tePasteColor([...sel]); drawSel(); renderPanel(); };
}
function teColorMenu(it, M){
  const add = (text, fn)=>{ const d = document.createElement("div"); d.textContent = text; if (fn) d.onclick = ()=>{ hideMenu(); fn(); }; else d.className = "off"; M.appendChild(d); };
  add("Copy color", ()=>teCopyColor(it.uid));
  add("Paste color", CCLIP ? ()=>{ if (!sel.has(it.uid)) sel = new Set([it.uid]); tePasteColor([...sel]); drawSel(); renderPanel(); } : null);
}
