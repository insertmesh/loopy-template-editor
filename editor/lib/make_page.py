"""Makes page/editor_core.template.html from the approved mockup template (03_mockup v06.1) by exact text patches.
Every patch asserts that its target exists exactly once, so a changed template fails loudly.
Run: py -3.15 -I lib/make_page.py
"""
import os
import pathlib
import tempfile
import time

here = pathlib.Path(__file__).parent.parent / "page"
src = (here / "editor_v06_1.template.html").read_text(encoding="utf-8")
out = src


def rep(old, new, count=1):
    global out
    n = out.count(old)
    assert n == count, f"patch target found {n}x (expected {count}): {old[:90]!r}"
    out = out.replace(old, new)


def rep_line(startswith, new):
    """Replace the whole line whose stripped text starts with `startswith`."""
    global out
    lines = out.split("\n")
    hits = [i for i, l in enumerate(lines) if l.strip().startswith(startswith)]
    assert len(hits) == 1, f"line patch {startswith[:60]!r}: {len(hits)} hits"
    lines[hits[0]] = new
    out = "\n".join(lines)


# 1. project info from the server instead of baked constants
rep('const SNAP = 0.25, FILE = "LP8x5_v0.5_export.lpproj", NEXT_ID = 10534;',
    'const SNAP = 0.25, FILE = window.TE.file, NEXT_ID = window.TE.nextId;')
rep('<span class="chip" title="The .lpproj this session was opened from">LP8x5_v0.5_export.lpproj · build 725 <b>✓</b></span>',
    '<span class="chip" id="tefile" title="The .lpproj this session was opened from">…</span>')
rep('b.innerHTML = ICON[i]+"<i></i>";', 'b.innerHTML = (D.pages[i].icon||ICON[i]||(i+1))+"<i></i>";')
rep('<!--DATA-->', '<!--TE-->\n<!--DATA-->')

# 2. Push dialog = real
rep('function openApply(){', 'function openApply(){ const LE = layoutEdits(), NL = Object.keys(LE).length, SK = skippedInfo();')
rep_line('<div class="hint">${C.length} change(s) from this editor',
         '    <div class="hint"><b>${NL} layout edit(s) will be written</b> (position, size, label, color). ${C.length} change(s) in this session in total.</div>\n'
         '    ${SK.length?`<div class="warn">⚠ <b>Not written in this step</b> (they stay only in the editor and are lost on reload): ${SK.join(" · ")}. Actions come in step 05, bulk tools in 06.</div>`:""}')
rep_line('${(nNew||nDel)?`<div class="warn">', '')
rep_line('${ghosts?`<div class="warn">', '')
rep_line('<li><span class="ok">✓</span> <b>Build check:</b>',
         '      <li><span class="ok">${TE.buildOk?"✓":"✗"}</span> <b>Build check:</b> the file says Loopy Pro build ${TE.build}; only build 725 is supported. (Checked again at Push.)</li>')
rep_line('<li><span class="ok">✓</span> <b>Stale check:</b>',
         '      <li><span class="ok">✓</span> <b>Stale check:</b> at Push the file\'s save date (Info.plist, ${TE.date}), size and content must still be what this editor loaded → no iPad or other edits get lost.</li>')
rep_line('<li><span class="ok">✓</span> <b>Backup:</b>',
         '      <li><span class="ok">✓</span> <b>Backup:</b> <code>${TE.backupDir}\\\\${TE.stem}.${stamp}.lpproj</code> (a full copy, before anything is written)</li>')
rep_line('<li><b>Write</b> into <code>Project.sqlite</code>:',
         '      <li><b>Write</b> into <code>Project.sqlite</code>: ${NL} object(s) changed (position/size = <code>frame</code>, label = <code>title</code>, color = <code>color</code>), as byte-exact text edits into a temp file. Everything else (audio, plugin states, action plists) is copied byte for byte.</li>')
rep_line('${nAct?`<li><b>Write actions</b>', '')
rep_line('${mxPushInfo()}', '')
rep_line('<li><b>Validate:</b> SQLite integrity',
         '      <li><b>Validate</b> the temp file (zip intact, only <code>Project.sqlite</code> rewritten, SQLite integrity, only the edited objects differ, values read back) — only then it replaces the project file. If anything fails, the project stays untouched.</li>')
rep_line('<div class="mock">MOCKUP', '    <div class="hint">After the push: on the iPad, download the file first, then open it in Loopy Pro (opening straight from Google Drive fails).</div>')
rep('id="mgo" ${C.length?"":"disabled"}>Push (mock)</button>', 'id="mgo" ${NL?"":"disabled"}>Push ${NL} edit(s)</button>')
rep('document.getElementById("mgo").onclick = ()=>{ closeModal(); toast("Mockup: nothing written", "The real editor would now write "+C.length+" change(s) after the backup."); };',
    'document.getElementById("mgo").onclick = ()=>doPush(LE);')

# 3. new functions
rep('function closeModal(){ document.getElementById("modal").style.display="none"; }', r'''function closeModal(){ document.getElementById("modal").style.display="none"; }
/* ---- 04_editor_core: real Push ---- */
function layoutEdits(){ // existing widgets/clips (frame, label, colour) + existing page renames (Scene.title, 2026-11-21)
  const out = {};
  for (const uid in E.edits){ const b = BYUID[uid], e = E.edits[uid]; if (!b || e.deleted) continue;
    const o = {}; if (e.frame) o.frame = e.frame; if (e.label!==undefined) o.label = e.label; if (e.color && b.kind!="track") o.color = e.color;
    if (Object.keys(o).length) out[uid] = o; }
  // 2026-11-21: a page rename is staged as edits[sid] = {label}; sid is the Scene row id, so there is no BYUID item.
  for (const uid in E.edits){ const e = E.edits[uid];
    if (!e.deleted && e.label!==undefined && !BYUID[uid] && D.pages.some(p=>String(p.sid)===String(uid))) out[uid] = {label:e.label}; }
  return out;
}
function skippedInfo(){
  const s = [], nAdd = E.added.filter(a=>!(E.edits[a.uid]&&E.edits[a.uid].deleted)).length;
  const nDel = Object.values(E.edits).filter(e=>e.deleted).length, nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length;
  const nAct = Object.keys(E.actions||{}).length, nDr = draftCount(), nMx = changes().filter(c=>c.mx).length;
  if (nAdd) s.push(nAdd+" new widget(s)"); if (nDel) s.push(nDel+" deleted widget(s)"); if (nGid) s.push(nGid+" color-group move(s)");
  if (nAct) s.push(nAct+" widget(s) with edited actions"); if (nDr) s.push(nDr+" action draft(s)"); if (nMx) s.push(nMx+" mixer change(s)");
  return s;
}
async function doPush(LE){
  const B = document.getElementById("mbox");
  B.innerHTML = `<h2>Pushing…</h2><div class="hint">Build check, stale check, backup, write, validate. Big file (about 38 MB): a few seconds.</div>`;
  let r; try { const res = await fetch("/api/push", {method:"POST", headers:{"Content-Type":"application/json","X-TE":"1"}, body:JSON.stringify({edits:LE, loadId:TE.loadId})}); r = await res.json(); }
  catch(err){ r = {ok:false, error:"The editor server is not reachable: "+err}; }
  if (r.ok){
    B.innerHTML = `<h2>✓ Pushed</h2><ol>${r.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol><div class="hint">${r.lines.map(esc).join("<br>")}</div>
      <div class="hint">On the iPad: download the file first, then open it in Loopy Pro.</div>
      <div class="row"><button class="tb primary" id="mreload">Reload the editor from the new file</button></div>`;
    document.getElementById("mreload").onclick = ()=>location.reload();
  } else {
    B.innerHTML = `<h2>✗ Not pushed — nothing was written</h2><div class="warn">${esc(r.error)}</div>
      <div class="row"><button class="tb" id="mclose">Close</button>${r.reload?`<button class="tb primary" id="mreload">Reload the editor (your unpushed edits are lost)</button>`:""}</div>`;
    document.getElementById("mclose").onclick = closeModal;
    const mr = document.getElementById("mreload"); if (mr) mr.onclick = ()=>location.reload();
  }
}
(function(){ const c = document.getElementById("tefile"); if (c) c.innerHTML = esc(TE.file)+" · build "+esc(TE.build)+" <b>"+(TE.buildOk?"✓":TE.saves=="new"?"· saves as a new file":"<span style='color:var(--warn)'>· view only</span>")+"</b>"; })();''')

# ---- 05_actions patches
# a) the push body is the whole payload (edits/actions/added/deleted) + loadId
rep('body:JSON.stringify({edits:LE, loadId:TE.loadId})', 'body:JSON.stringify(Object.assign({}, LE, {loadId:TE.loadId}))')
# b) CSS: existing overlaps in the file get a red outline (setup mode)
rep('</style>', 'body.setup .w.ovl{outline:2px solid #ff3b3b;outline-offset:-2px}\n</style>')
# c) payload, push dialog, overlap rule, duplicate with draft actions, Add widget menu
rep('mxBind(); mxSyncTargets();\npageBar(); show(0);', r'''/* ---- 05_actions ---- */
function buildPushPayload(){ // exactly what POST /api/push gets (plus loadId, added in doPush)
  const edits = layoutEdits(), actions = {}, added = [], deleted = [];
  for (const uid in (E.actions||{})){ const it = itemByUid(uid); if (!it || (E.edits[uid]&&E.edits[uid].deleted)) continue;
    if (it.isNew && it.kind=="track") continue; // new clips are not written
    actions[uid] = clone(E.actions[uid]); }
  E.added.forEach(a=>{ const it = itemByUid(a.uid); if (!it || it.deleted || it.kind=="track") return;
    const o = {uid:a.uid, page:it.page, kind:it.kind, from:(a.from===undefined||a.from===null)?null:String(a.from), label:it.label||"", color:it.color||colorFor(it), frame:it.frame.slice()};
    ["options","titles","count","style"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });
    added.push(o); });
  for (const uid in E.edits){ const e = E.edits[uid], b = BYUID[uid]; if (e.deleted && b && b.kind!="track" && b.id!==undefined) deleted.push(uid); }
  return {edits, actions, added, deleted};
}
skippedInfo = function(){
  const s = [], nNC = E.added.filter(a=>a.kind=="track" && !(E.edits[a.uid]&&E.edits[a.uid].deleted)).length;
  const nDC = Object.keys(E.edits).filter(u=>E.edits[u].deleted && BYUID[u] && BYUID[u].kind=="track").length;
  const nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length, nDr = draftCount(), nMx = changes().filter(c=>c.mx).length;
  if (nNC) s.push(nNC+" new clip(s)"); if (nDC) s.push(nDC+" deleted clip(s)"); if (nGid) s.push(nGid+" color-group move(s)");
  if (nDr) s.push(nDr+" action draft(s)"); if (nMx) s.push(nMx+" mixer change(s)");
  return s;
};
openApply = function(){
  const P = buildPushPayload(), NL = Object.keys(P.edits).length, NA = Object.keys(P.actions).length, NN = P.added.length, ND = P.deleted.length, SK = skippedInfo();
  let nG = 0; for (const u in P.actions) nG += P.actions[u].length;
  let delActs = 0, delHw = 0; P.deleted.forEach(u=>{ const b = BYUID[u]; delActs += (b.gestures||[]).length; delHw += (b.midi||[]).length; });
  const N = NL+NA+NN+ND, C = changes(), nDr = draftCount();
  const now = new Date(), pad = n=>String(n).padStart(2,"0"), stamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const B = document.getElementById("mbox");
  B.innerHTML = `<h2>Push to project: ${FILE}</h2>
    ${nDr?`<div class="warn">✎ ${nDr} widget(s) still have an action <b>draft</b> that is not applied. Drafts are <b>not</b> pushed. <button class="tb tbs" id="mapall">Apply to draft</button></div>`:""}
    <div class="hint"><b>Will be written:</b> ${NL} layout edit(s) (position, size, label, color) · <b>${NA}</b> widget(s) with action changes (${nG} gesture(s)) · <b>${NN}</b> new widget(s) · <b>${ND}</b> deleted widget(s)${ND?` (also removes ${delActs} touch action(s) and ${delHw} hardware binding(s))`:""}. ${C.length} change(s) in this session in total.</div>
    ${SK.length?`<div class="warn">⚠ <b>Not written</b> (they stay only in the editor and are lost on reload): ${SK.join(" · ")}.</div>`:""}
    <ol>
      <li><span class="ok">${TE.buildOk?"✓":"✗"}</span> <b>Build check:</b> the file says Loopy Pro build ${TE.build}; only build 725 is supported. (Checked again at Push.)</li>
      <li><span class="ok">✓</span> <b>Stale check:</b> at Push the file's save date (Info.plist, ${TE.date}), size and content must still be what this editor loaded → no iPad or other edits get lost.</li>
      <li><span class="ok">✓</span> <b>Backup:</b> <code>${TE.backupDir}\\${TE.stem}.${stamp}.lpproj</code> (a full copy, before anything is written)</li>
      <li><b>Write</b> into <code>Project.sqlite</code> (layout, new / deleted widgets) and into the bindings file (touch / hardware actions). Everything else (audio, plugin states) is copied byte for byte.</li>
      <li><b>Validate</b> the temp file (zip intact, SQLite integrity, only the edited objects differ, values read back) — only then it replaces the project file. If anything fails, the project stays untouched.</li>
      <li><b>Summary</b> of what was written, then on the iPad: download the file first, then open it in Loopy Pro.</li>
    </ol>
    <div class="hint">After the push: on the iPad, download the file first, then open it in Loopy Pro (opening straight from Google Drive fails).</div>
    <div class="row"><button class="tb" id="mcopy">Copy change list</button><button class="tb" id="mclose">Close</button><button class="tb primary" id="mgo" ${N?"":"disabled"}>Push ${N} change(s)</button></div>`;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("mclose").onclick = closeModal;
  document.getElementById("mcopy").onclick = ()=>copyText(changeText());
  const ma = document.getElementById("mapall"); if (ma) ma.onclick = ()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } }); openApply(); };
  document.getElementById("mgo").onclick = ()=>doPush(Object.assign(buildPushPayload(), {ghosts: (B.querySelector('input[name=ghosts]:checked')||{}).value || "remove"}));
  if (ND) ghostPreview(B, P);
  const open = probTotal(); if (open) B.querySelector("ol").insertAdjacentHTML("beforebegin", `<div class="hint">ℹ ${open} problem(s) still open (Problems tab). Pushing with open problems is allowed.</div>`);
};

// D5 (Samuel 2026-11-18): actions on other widgets / hardware that point at a widget being deleted are listed; one choice for all
async function ghostPreview(B, P){
  const ol = B.querySelector("ol"); if (!ol) return;
  ol.insertAdjacentHTML("beforebegin", `<div class="hint" id="ghostbox">Checking which actions point at the widget(s) you delete…</div>`);
  const box = B.querySelector("#ghostbox");
  let r; try { const res = await fetch("/api/preview", {method:"POST", headers:{"Content-Type":"application/json","X-TE":"1"}, body:JSON.stringify(Object.assign({}, P, {loadId:TE.loadId}))}); r = await res.json(); }
  catch(err){ r = {ok:false, error:String(err)}; }
  if (!box.isConnected) return;
  if (!r.ok){ box.innerHTML = "⚠ Could not check: "+esc(r.error||"?")+" (Push still asks the server and refuses if something is wrong.)"; return; }
  const G = r.ghost_lines||[];
  if (!G.length){ box.innerHTML = "✓ No other actions point at the widget(s) you delete."; return; }
  box.className = "warn";
  box.innerHTML = `<b>${G.length} action(s) on other widgets / hardware point at the widget(s) you delete:</b>
    <div style="max-height:9em;overflow:auto;margin:4px 0;font-family:monospace;font-size:11px">${G.map(esc).join("<br>")}</div>
    <label><input type="radio" name="ghosts" value="remove" checked> Remove these actions</label><br>
    <label><input type="radio" name="ghosts" value="keep"> Keep them as ghosts pointing at nothing (what Loopy itself does; shown as ghost flags)</label>`;
}
/* overlap rule: frames intersect by more than 1e-6 in x and y; text widgets are ignored; clips count */
const OV_EPS = 1e-6;
const ovl = (a,b)=> a[0] < b[0]+b[2]-OV_EPS && a[0]+a[2] > b[0]+OV_EPS && a[1] < b[1]+b[3]-OV_EPS && a[1]+a[3] > b[1]+OV_EPS;
const ovSkip = it => it.kind=="text";
// frames = {uid: frame} the selection would get; start = {uid: frame} it had. Label of the first non-selected item it would NEWLY overlap, else null.
function ovBlocker(frames, start){
  const others = itemsOf(cur).filter(o=>!(o.uid in frames) && !ovSkip(o));
  for (const uid in frames){ const it = itemByUid(uid); if (!it || ovSkip(it)) continue;
    for (const o of others){ if (!ovl(frames[uid], o.frame)) continue;
      if (start && start[uid] && ovl(start[uid], o.frame)) continue; // already overlapping in the file: not a new overlap
      return o.label || KINDNAME[o.kind] || "a widget"; } }
  return null;
}
function spotFree(a,b,w,h,mx,my,kind,pg){
  if (!(a>=0 && b>=0 && a+w<=mx+1e-6 && b+h<=my+1e-6)) return false;
  if (kind=="text") return true;
  return !itemsOf(pg===undefined?cur:pg).some(o=>o.kind!="text" && ovl([a,b,w,h], o.frame));
}
freeSpot = function(x,y,w,h,mx,my,kind,pg){
  const free = (a,b)=>spotFree(a,b,w,h,mx,my,kind,pg);
  for (const [a,b] of [[x+w,y],[x,y+h],[x-w,y],[x,y-h]]) if (free(a,b)) return [a,b];
  for (let r=SNAP; r<=Math.max(mx,my); r+=SNAP)
    for (let a=x-r; a<=x+r+1e-6; a+=SNAP) for (const b of [y-r,y+r]) if (free(a,b)) return [a,b];
  return [x+SNAP,y+SNAP];
};
function markOverlaps(){
  const L = itemsOf(cur).filter(o=>!ovSkip(o)), bad = new Set();
  for (let i=0;i<L.length;i++) for (let j=i+1;j<L.length;j++) if (ovl(L[i].frame, L[j].frame)){ bad.add(L[i].uid); bad.add(L[j].uid); }
  bad.forEach(u=>{ if (ELS[u]) ELS[u].classList.add("ovl"); });
}
const _render05 = render; render = function(){ _render05(); markOverlaps(); };

startMove = function(e){
  const sx=e.clientX, sy=e.clientY, start={}, before=snap(); let moved=false, ldx=0, ldy=0, shown=null;
  sel.forEach(uid=>{ const it=itemByUid(uid); if(it) start[uid]=it.frame.slice(); });
  const framesAt = (dx,dy,free)=>{ const o={}; for (const uid in start){ const f=start[uid]; o[uid]=[Math.max(0,snapV(f[0]+dx,free)), Math.max(0,snapV(f[1]+dy,free)), f[2], f[3]]; } return o; };
  drag(ev=>{
    if (!moved && Math.hypot(ev.clientX-sx, ev.clientY-sy) < 4) return;
    moved = true;
    const dx=(ev.clientX-sx)/U, dy=(ev.clientY-sy)/U; let pick=null, blk0=null;
    [[dx,dy],[dx,ldy],[ldx,dy]].forEach(([ax,ay],i)=>{ if (pick) return; const fr=framesAt(ax,ay,ev.altKey), b=ovBlocker(fr,start); if (i==0) blk0=b; if (!b) pick=[ax,ay,fr]; });
    if (!pick || (blk0 && pick[0]===ldx && pick[1]===ldy)){ if (blk0 && blk0!==shown){ shown=blk0; toast("Stopped: would overlap "+blk0, ""); } if (!pick) return; }
    else if (!blk0) shown=null;
    ldx=pick[0]; ldy=pick[1];
    for (const uid in pick[2]){ const f=pick[2][uid]; setEdit(uid,{frame:f}); const el=ELS[uid]; if (el){ el.style.left=f[0]*U+GAP+"px"; el.style.top=f[1]*U+GAP+"px"; } }
    drawSel();
  }, ()=>{ if (moved){ undoS.push(before); redoS=[]; cleanEdits(); afterChange(); } });
};
startResize = function(e){
  const g = groupBox(); if (!g) return;
  const sx=e.clientX, sy=e.clientY, before=snap(), start={}; let moved=false, lw=g[2], lh=g[3], shown=null;
  sel.forEach(uid=>{ const it=itemByUid(uid); if(it) start[uid]=it.frame.slice(); });
  const framesFor = (nw,nh)=>{ const kx=nw/g[2], ky=nh/g[3], r2=v=>Math.round(v*100)/100, o={};
    for (const uid in start){ const [x,y,w,h]=start[uid]; o[uid]=[r2(g[0]+(x-g[0])*kx), r2(g[1]+(y-g[1])*ky), Math.max(0.01, r2(w*kx)), Math.max(0.01, r2(h*ky))]; } return o; };
  drag(ev=>{
    moved = true;
    const free = ev.altKey;
    let nw=Math.max(SNAP, snapV(g[2]+(ev.clientX-sx)/U, free)), nh=Math.max(SNAP, snapV(g[3]+(ev.clientY-sy)/U, free));
    if (ev.shiftKey){
      if (Math.abs(nw/g[2]-1) >= Math.abs(nh/g[3]-1)) nh = Math.round(g[3]*nw/g[2]*100)/100;
      else nw = Math.round(g[2]*nh/g[3]*100)/100;
    }
    let pick=null, blk0=null;
    [[nw,nh],[nw,lh],[lw,nh]].forEach(([aw,ah],i)=>{ if (pick) return; const fr=framesFor(aw,ah), b=ovBlocker(fr,start); if (i==0) blk0=b; if (!b) pick=[aw,ah,fr]; });
    if (!pick || (blk0 && pick[0]===lw && pick[1]===lh)){ if (blk0 && blk0!==shown){ shown=blk0; toast("Stopped: would overlap "+blk0, ""); } if (!pick) return; }
    else if (!blk0) shown=null;
    lw=pick[0]; lh=pick[1];
    for (const uid in pick[2]){ const f=pick[2][uid]; setEdit(uid,{frame:f});
      const el=ELS[uid]; if (el){ el.style.left=f[0]*U+GAP+"px"; el.style.top=f[1]*U+GAP+"px"; el.style.width=Math.max(4,f[2]*U-GAP*2)+"px"; el.style.height=Math.max(4,f[3]*U-GAP*2)+"px"; } }
    drawSel();
  }, ()=>{ if (moved){ undoS.push(before); redoS=[]; cleanEdits(); afterChange(); } });
};
nudge = function(dx,dy){
  if (!sel.size) return;
  const start={}; sel.forEach(uid=>{ const it=itemByUid(uid); if(it) start[uid]=it.frame.slice(); });
  const at = (ax,ay)=>{ const o={}; for (const uid in start){ const f=start[uid]; o[uid]=[Math.max(0,Math.round((f[0]+ax)*100)/100), Math.max(0,Math.round((f[1]+ay)*100)/100), f[2], f[3]]; } return o; };
  let pick=null, blk0=null;
  [[dx,dy],[dx,0],[0,dy]].forEach(([ax,ay],i)=>{ if (pick || (i>0 && !ax && !ay)) return; const fr=at(ax,ay), b=ovBlocker(fr,start); if (i==0) blk0=b; if (!b) pick=fr; });
  if (!pick){ toast("Stopped: would overlap "+blk0, ""); return; }
  commit(()=>{ for (const uid in pick) setEdit(uid,{frame:pick[uid]}); });
};

duplicateSel = function(){
  if (!sel.size) return;
  const ns = new Set(); let nDraft = 0;
  commit(()=>{ sel.forEach(uid=>{
    const it=itemByUid(uid), [x,y,w,h]=it.frame, nid="new"+(E.next++), [mx,my]=DIMS[it.page];   // v0.19 Find: each copy goes on its own page
    const [nx,ny] = freeSpot(x,y,w,h,mx,my,it.kind,it.page);
    const srcL = actsOf(uid).map(b=>{ const c=clone(b); c.a.forEach(a=>{ if (!a.src) a.src=[b.b, a.n===undefined?null:a.n]; }); c.b=null; return c; });
    const a = {uid:nid, page:it.page, isNew:true, from: it.isNew ? it.from : it.id, kind:it.kind, label:it.label, color:colorFor(it), frame:[nx,ny,w,h],
      options:it.options, titles:it.titles, count:it.count, index:it.index, style:it.style, value:it.value, on:false, toggle:it.toggle, feedback:it.feedback,
      group:it.group, content:"new, empty", filled:false, midiclip:it.midiclip, gestures:[], midi:[], flags:[],
      notes:["New widget, duplicate of "+teObjName(it.isNew?it.from:it.id)+". Gets its real ID at Push."+(srcL.length?" Actions copied as a draft.":"")]};
    E.added.push(a); ns.add(nid);
    if (srcL.length){ E.drafts = E.drafts||{}; E.drafts[nid] = srcL; nDraft++; }
  }); sel = ns; });
  if (nDraft) toast("Duplicated "+ns.size+" widget(s)", "Actions were copied as a draft ("+nDraft+"). Apply to draft puts them in Changes.");
};

/* Add widget: right-click on empty canvas in setup mode */
const ADDK = [{n:"Button",kind:"button",size:[1,1],x:{}}, {n:"Slider",kind:"slider",size:[0.5,2],x:{style:"fader"}}, {n:"Dial",kind:"slider",size:[1,1],x:{style:"dial"}},
  {n:"Stepped dial",kind:"steppeddial",size:[1,1],x:{count:8}}, {n:"Button grid",kind:"buttongrid",size:[1,1],x:{options:["1","2","3","4"]}},
  {n:"XY pad",kind:"xypad",size:[2,2],x:{}}, {n:"Text",kind:"text",size:[2,0.5],x:{}}];
function addWidget(d, ux, uy){
  const [mx,my] = DIMS[cur], [w,h] = d.size; let nx=0, ny=0, nid;
  commit(()=>{
    nid = "new"+(E.next++);
    const px = Math.min(Math.max(0, Math.floor(ux/SNAP)*SNAP), Math.max(0,mx-w)), py = Math.min(Math.max(0, Math.floor(uy/SNAP)*SNAP), Math.max(0,my-h));
    [nx,ny] = spotFree(px,py,w,h,mx,my,d.kind) ? [px,py] : freeSpot(px,py,w,h,mx,my,d.kind);
    E.added.push(Object.assign({uid:nid, page:cur, isNew:true, from:null, src:"new "+d.n.toLowerCase(), kind:d.kind, label:d.kind=="text"?"Text":"", color:"#888888", frame:[nx,ny,w,h],
      content:"new, empty", filled:false, gestures:[], midi:[], flags:[], notes:["New "+d.n.toLowerCase()+", added in the editor. Gets its real ID at Push."]}, clone(d.x)));
    sel = new Set([nid]);
  });
  toast("Added "+d.n, "At x "+fmt(nx)+" y "+fmt(ny)+" · Ctrl+Z = undo");
}
stageEl.addEventListener("contextmenu", e=>{
  if (mode!="setup" || e.target.closest(".w")) return;
  e.preventDefault(); const cr = document.getElementById("canvas").getBoundingClientRect(), M = document.getElementById("menu");
  const ux = (e.clientX-cr.left)/U, uy = (e.clientY-cr.top)/U;
  M.innerHTML = '<div class="h">Add widget ▸  (x '+fmt(Math.max(0,Math.floor(ux/SNAP)*SNAP))+' · y '+fmt(Math.max(0,Math.floor(uy/SNAP)*SNAP))+')</div>';
  ADDK.forEach(d=>{ const r=document.createElement("div"); r.textContent="   "+d.n; r.onclick=()=>{ hideMenu(); addWidget(d, ux, uy); }; M.appendChild(r); });
  M.style.display="block"; document.getElementById("tip").style.display="none";
  M.style.left=Math.min(e.clientX,innerWidth-M.offsetWidth-8)+"px"; M.style.top=Math.min(e.clientY,innerHeight-M.offsetHeight-8)+"px";
});

mxBind(); mxSyncTargets();
pageBar(); show(0);''')
# d) iPad test 05 (2026-11-18): clips have no Double-Tap gesture (Loopy ignores it) -> never offered / pasted on clips
rep('  return s;\n}\nfunction manualFor(it){',
    '  if (it.kind=="track") s.delete("Double-Tap"); // iPad test 05: clips have no Double-Tap gesture\n  return s;\n}\nfunction manualFor(it){')
rep('  return s;\n}\nfunction copyActions(it, g){',
    '  if (it.kind=="track") s.delete("Double-Tap"); // iPad test 05\n  return s;\n}\nfunction copyActions(it, g){')

# ---- 06_bulk patches
# Find & replace target (06.1). Samuel 2026-11-18, decisions D1-D4 (PROJECT.md).
# It writes NOTHING itself: a Replace rewrites action Subjects inside E.drafts (drafts -> Apply -> Push,
# the 05 path). Hardware (APC / nano) bindings are covered since 06.4: with the "include hardware bindings"
# tick the same dialog stages them as hardware drafts (E.hwd -> E.hw -> payload["hw"]). Parameters and the
# 219 object-less trigger rows stay out.
# Spec, matching rules and refusals: 06_bulk\BULK.md
# a) right-click menu of a widget / clip gets the entry (whole project, or the current multi-selection)
rep('    if (draftCount()) addItem(`Apply to draft (${draftCount()})`, applyAllDrafts); }',
    '    if (draftCount()) addItem(`Apply to draft (${draftCount()})`, applyAllDrafts);\n'
    '    addItem("Find & replace…", ()=>frOpen(frMenuScope(it))); }')
# b) the dialog + matching + apply, and the three entry points
rep('mxBind(); mxSyncTargets();\npageBar(); show(0);', r'''mxBind(); mxSyncTargets();
pageBar(); show(0);

/* ---- 06_bulk: Find & replace target (on-screen actions only) ----
   A Replace never touches the file: it rewrites action Subjects in E.drafts (one commit = one Ctrl+Z),
   so the written result goes through the normal drafts -> Apply -> Push path. See 06_bulk\BULK.md.
   Matching: a Subject is a comma list of target tokens. "#4879" matches "#4879" and "#4879:<param>"
   (the suffix is kept, so an effect-parameter target follows its effect); "Group #31" likewise keeps
   ":AUDIO". "Endpoint:", "Plugin:" and the four constant subjects are compared as whole strings.
   Not included by default: hardware bindings (tick "include hardware bindings", 06.4); everything outside
   Subject; object-less trigger rows; the global control profiles. */
const FR_CONST = ["All Tracks", "Next Tapped", "Gesture Target", "Group Of Next Tapped Track", "Track Left", "Track Right", "Track Above", "Track Below",
  "Last Tapped", "Selected Track", "Next Empty Track", "Group Next Selected", "Group Last Selected", "Group Of Selected Track", "Group Of Last Tapped Track", "Previous Scene"];
const FR_CONSTWORD = {"Track Left":"Clip left", "Track Right":"Clip right", "Track Above":"Clip above", "Track Below":"Clip below"};   // as on the action card
let FR = null;
function frTargets(){
  const out = [], seen = new Set();
  const add = (g, v, label)=>{ v = String(v==null?"":v); if (!v || seen.has(v)) return; seen.add(v); out.push({g:g, v:v, label:label}); };
  FR_CONST.forEach(v=>add("Constants", v, FR_CONSTWORD[v] || teTargetWord(v)));
  (RT.colors||[]).forEach(c=>add("Constants", TE_EMPTY_IN+"Group #"+c.id, "Next empty clip (Color "+c.name+")"));
  (RT.colors||[]).forEach(c=>add("Colors", "Group #"+c.id, "Color "+c.name));
  (RT.clips||[]).forEach(c=>add("Clips", "#"+c.id, teObjName(c.id)));
  (RT.effects||[]).forEach(e=>add("Effects", "#"+e.id, e.owner+" -> "+e.name));
  (RT.buses||[]).forEach(b=>add("Buses", "#"+b.id, b.name));
  (RT.sources||[]).forEach(s=>add("Audio sources", "#"+s.id, s.kind+": "+s.name));
  (RT.pages||[]).forEach((p,j)=>add("Pages", "#"+p.id, pageName(j)));
  (RT.widgets||[]).forEach(w=>add("Widgets (Trigger Widget target)", "#"+w.id, teObjName(w.id)));
  (RT.playGroups||[]).forEach(v=>add("Play groups", v, v));
  (RT.midiOut||[]).forEach(m=>add("MIDI out", m.subj, m.name));
  (RT.profiles||[]).forEach(v=>add("Control profiles (by name)", v, v));
  return out;
}
function frMatch(subj, find){
  const s = String(subj==null?"":subj).trim(); if (!s || !find) return null;
  const whole = FR_CONST.indexOf(find)>=0 || find.indexOf("Endpoint:")==0 || find.indexOf("Plugin:")==0;
  if (whole) return s===find ? {token:s, suffix:"", whole:true} : null;
  const m = find.match(/^(#\d+|Group #\d+)(:.*)?$/);
  const parts = s.split(",").map(x=>x.trim()).filter(Boolean);
  for (let i=0;i<parts.length;i++){ const p = parts[i];
    if (m && !m[2]){ const re = new RegExp("^"+m[1].replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(:.*)?$"); const hit = p.match(re);
      if (hit) return {token:p, suffix:hit[1]||"", whole:false}; }
    else if (p===find) return {token:p, suffix:"", whole:false};
  }
  return null;
}
function frNewSubj(subj, find, repl){
  const hit = frMatch(subj, find); if (!hit) return null;
  if (hit.whole) return repl;
  return String(subj).split(",").map(x=>x.trim()).filter(Boolean).map(p=>p===hit.token ? repl+hit.suffix : p).join(",");
}
function frUids(){ return (FR && FR.scope=="sel" && FR.uids && FR.uids.length) ? FR.uids : Object.keys(BYUID).concat(E.added.map(a=>a.uid)); }
function frScan(){
  FR.rows = []; if (!FR.find) return;
  frUids().forEach(uid=>{ const it = itemByUid(uid); if (!it || (E.edits[uid] && E.edits[uid].deleted)) return;
    (draftOf(uid)||[]).forEach((b,bi)=>{ (b.a||[]).forEach((a,ai)=>{ if (!frMatch(a.subj, FR.find)) return;
      FR.rows.push({uid:uid, bi:bi, ai:ai, g:b.g, act:aName(a), old:String(a.subj==null?"":a.subj), draft:!!(E.drafts && E.drafts[uid])}); }); }); });
}
function frCount(){ const go = document.getElementById("frgo"), n = FR.tick.size;
  go.disabled = !n; go.textContent = "Replace "+n+" target"+(n==1?"":"s")+" (as drafts)"; }
function frDraw(){
  const box = document.getElementById("frprev"); if (!box) return;
  if (!FR.find || !FR.repl){ box.innerHTML = '<div class="hint">Pick the target to find and the target to put in its place.</div>'; FR.tick = new Set(); frCount(); return; }
  if (!FR.rows.length){ box.innerHTML = '<div class="warn">No action in '+(FR.scope=="sel"?"the selection":"this project")+' has this target.</div>'; FR.tick = new Set(); frCount(); return; }
  let h = '<div class="hint"><b>'+FR.rows.length+' action(s)</b> on <b>'+new Set(FR.rows.map(r=>r.uid)).size+' widget(s)</b> would change. Untick the ones you want to keep.</div>'
    + '<div style="max-height:32vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  FR.rows.forEach((r,i)=>{ const it = itemByUid(r.uid), w = it ? (it.label||KINDNAME[it.kind]||it.kind) : r.uid;
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i)?"checked":"")+'></td>'
      + '<td style="padding:3px">'+esc(w)+'</td><td style="padding:3px">'+esc(gLabel(it||{}, r.g))+'</td><td style="padding:3px">'+esc(r.act)+'</td>'
      + '<td style="padding:3px;color:#9cf">'+esc(r.old)+' -> '+esc(frNewSubj(r.old, FR.find, FR.repl)||r.old)+'</td>'
      + '<td style="padding:3px;color:var(--dim)">'+(r.draft?"draft":"applied")+'</td></tr>'; });
  h += '</table></div>';
  box.innerHTML = h;
  box.querySelectorAll("[data-fr]").forEach(c=>c.onchange=()=>{ const i = +c.dataset.fr; if (c.checked) FR.tick.add(i); else FR.tick.delete(i); frCount(); });
  frCount();
}
function frApply(){
  if (!FR || !FR.tick.size) return;
  const rows = FR.rows.filter((r,i)=>FR.tick.has(i)); if (!rows.length) return;
  const find = FR.find, repl = FR.repl, per = {};
  rows.forEach(r=>{ (per[r.uid] = per[r.uid]||[]).push(r); });
  commit(()=>{ E.drafts = E.drafts||{};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(r=>{ const B = L[r.bi]; if (!B || !B.a || !B.a[r.ai]) return;
        const ns = frNewSubj(B.a[r.ai].subj, find, repl); if (ns!==null) B.a[r.ai].subj = ns; });
      E.drafts[uid] = L; }); });
  const nW = Object.keys(per).length;
  toast("Replaced "+rows.length+" target(s) on "+nW+" widget(s)", "Saved as drafts. Apply them (Actions tab or \"Apply all drafts\"), then Push. Ctrl+Z = undo");
  closeModal();
}
function frOpen(uids){
  const idx = frTargets(), groups = [];
  idx.forEach(x=>{ if (groups.indexOf(x.g)<0) groups.push(x.g); });
  FR = {find:"", repl:"", scope:(uids && uids.length) ? "sel" : "project", uids:uids||null, rows:[], tick:new Set()};
  const opts = g => idx.filter(x=>x.g==g).map(x=>'<option value="'+esc(x.v)+'">'+esc(x.label)+'</option>').join("");
  const picker = id => '<select id="'+id+'" style="width:100%;background:#000;color:#ddd;border:1px solid #3a3a44;border-radius:5px;font-size:12px;padding:3px">'
    + '<option value="">- pick one from this project -</option>'
    + groups.map(g=>'<optgroup label="'+esc(g)+'">'+opts(g)+'</optgroup>').join("") + '</select>';
  const nSel = (uids && uids.length) || 0;
  document.getElementById("mbox").innerHTML = '<h2>Find &amp; replace target</h2>'
    + '<div class="hint">Changes the <b>target</b> of every action that has it. Nothing is written: the actions become <b>drafts</b> on each widget, you Apply them, then Push. One Ctrl+Z undoes the whole replace.</div>'
    + '<div class="k">Find target</div>' + picker("frpf") + '<input type="hidden" id="frf">'
    + '<div class="hint" id="frfn" style="font-size:11px"></div>'
    + '<div class="k">Replace with</div>' + picker("frpr") + '<input type="hidden" id="frr">'
    + '<div class="hint" id="frrn" style="font-size:11px"></div>'
    + '<div class="k">Where</div>'
    + '<label><input type="radio" name="frscope" value="project" '+(FR.scope=="project"?"checked":"")+'> whole project ('+Object.keys(BYUID).length+' widgets and clips loaded)</label><br>'
    + '<label style="'+(nSel?"":"opacity:.45")+'"><input type="radio" name="frscope" value="sel" '+(FR.scope=="sel"?"checked":"")+(nSel?"":" disabled")+'> only the '+nSel+' selected widget(s)</label><br>'
    + '<label style="opacity:.55" title="Needs 06.3: the editor cannot read or write APC / nano bindings yet"><input type="checkbox" disabled> include hardware bindings (APC / nano) - comes in 06.3</label>'
    + '<div id="frprev" style="margin-top:8px"></div>'
    + '<div class="row"><button class="tb" id="frclose">Close</button><button class="tb primary" id="frgo" disabled>Replace</button></div>';
  document.getElementById("modal").style.display = "flex";
  const F = document.getElementById("frf"), R = document.getElementById("frr");
  const retick = ()=>{ FR.rows = []; frScan(); FR.tick = new Set(FR.rows.map((r,i)=>i)); frDraw(); };
  const sync = ()=>{ FR.find = F.value.trim(); FR.repl = R.value.trim();
    document.getElementById("frfn").textContent = FR.find ? "find: "+nameOfV3(FR.find) : "";
    document.getElementById("frrn").textContent = FR.repl ? "replace with: "+nameOfV3(FR.repl) : "";
    retick(); };
  const pf = document.getElementById("frpf"), pr = document.getElementById("frpr");
  pf.onchange = ()=>{ if (pf.value){ F.value = pf.value; sync(); } };
  pr.onchange = ()=>{ if (pr.value){ R.value = pr.value; sync(); } };
  F.oninput = sync; R.oninput = sync;
  document.getElementById("mbox").querySelectorAll("[name=frscope]").forEach(r=>r.onchange=()=>{ FR.scope = r.value; retick(); });
  document.getElementById("frclose").onclick = closeModal;
  document.getElementById("frgo").onclick = frApply;
  sync();
}
function frMenuScope(it){ return (mode=="setup" && sel.size>1 && sel.has(it.uid)) ? [...sel].map(String) : null; }
/* entry point 1: the top bar button */
{ const t = document.getElementById("frtop"); if (t) t.onclick = ()=>frOpen(null); }   // TE-122: the same popup from the top bar, before Tools
/* Ctrl+H from anywhere (capture: never reaches the canvas shortcuts) */
addEventListener("keydown", e=>{
  if ((e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase()=="h"){
    e.preventDefault(); e.stopPropagation(); frOpen(null); }
}, true);
/* entry point 2: the Actions tab of a multi-selection */
const _frRenderMulti = renderMulti;
renderMulti = function(P, items){
  _frRenderMulti(P, items);
  const row = document.createElement("div"); row.className = "acts"; row.style.margin = "4px 0 8px";
  const b = document.createElement("button"); b.className = "tb";
  b.textContent = "Find & replace in these "+items.length+"…";
  b.title = "Find and replace on these widgets only (as drafts)";
  b.onclick = ()=>frOpen(items.map(i=>i.uid));
  row.appendChild(b);
  const anchor = P.querySelector(".k");
  if (anchor) P.insertBefore(row, anchor); else P.appendChild(row);
};''')

# ---- 06.2 patches
# Mixer writer, slice 1 (delete an effect slot) + slice 2 (add an effect object) + slice 3 (patch an
# object's contents) + slice 4 (rewrite the strip order). The page hands E.mx to the same Push (lp_push05):
# {del, add, refs, p, order}. A patch is only sent when every key of it is in the writer's whitelist;
# otherwise the whole object is left as "not written". A plugin swap is its own operation (blobFrom), never
# a raw dictionaryRepresentation patch. The order is sent only when it is a permutation of the strips
# the project has in the file, so the page never asks the writer to add or remove a strip through it.
# Spec: 06_bulk\BULK.md -> 06.2.
rep('function buildPushPayload(){ // exactly what POST /api/push gets (plus loadId, added in doPush)',
    r'''/* ---- 06.2: mixer part of the payload ----
   Slice 1 = deleted effects, slice 2 = new effects, slice 3 = patched objects (Effects and the object types
   in MX_PATCH_TYPES). E.mx.del holds {id:{restore}} for every deleted mixer object; E.mx.add holds a new
   object; E.mx.p holds field patches. The payload carries {del, add, refs, p}; order is not sent (the server
   refuses it) and skippedInfo() still lists everything else as "not written". A new effect is sent only when
   it sits in a strip's pre/post list as a plain append (mxNewRefs) and an existing instance of the same
   plugin is in the file to copy the plugin state from. A patch goes into the payload only when EVERY one of
   its keys is whitelisted for that object type - so one unsupported field never makes the Push fail, it just
   leaves that object unwritten. */
const MX_PATCH_TYPES = {   // must mirror lp_push05.MX_PATCH_TYPES
  Group:["gain","balance","muted","solo","name","pre","post"],
  AudioBus:["gain","balance","muted","solo","name","pre","post"],
  MasterOutputChannel:["gain","balance","muted","solo","pre","post","tracksGain"],
  HardwareAudioSource:["gain","balance","muted","solo","name","pre","post"],
  PluginAudioSource:["gain","balance","muted","solo","pre","post"],
  KeyboardMIDISource:["gain","muted","solo"],
  CoreMIDISource:["gain","muted","solo","name"],
  PluginMIDISource:["gain","muted","solo"],
  GroupMIDISource:["gain","muted","solo"],
  AudioBusSend:["amount","pos","bus"],
  Effect:["on","blobFrom","dropResource"]};
function mxBlobFrom(comp){ // first existing instance of that plugin that has stored plugin state
  const k = Object.keys(MO).find(i=>MO[i].t=="Effect" && MO[i].comp===comp && !MO[i].noinfo);
  return k===undefined ? null : k;
}
function mxNewRefs(){ // new effects that sit in a strip list as a plain append, + the strip patches they imply
  const x = E.mx||{}, refs = [], implied = {};
  for (const id in (x.add||{})){ const o = x.add[id]; if (!o || o.t!="Effect") continue;
    for (const s in (x.p||{})){ const p = x.p[s]; if (!p) continue;
      ["pre","post"].forEach(w=>{ const L = p[w]; if (!Array.isArray(L) || L.indexOf(id)<0) return;
        const base = (MO[s]||{})[w]||[];
        if (base.indexOf(id)>=0) return;                                        // not an insert
        if (JSON.stringify(base.concat([id])) !== JSON.stringify(L)) return;    // not a plain append: not written
        refs.push([s, w=="pre"?"preFaderEffects":"postFaderEffects", id]);
        (implied[s] = implied[s]||{})[w] = true; }); }
  }
  return {refs: refs, implied: implied};
}
function mxAddPayload(){ // {add, refs} for the new effects that can be written
  const x = E.mx||{}, R = mxNewRefs(), add = {}, ok = {};
  R.refs.forEach(r=>{ ok[r[2]] = true; });
  for (const id in (x.add||{})){ const o = x.add[id];
    if (!o || o.t!="Effect" || !ok[id]) continue;
    const src = o.copyOf || mxBlobFrom(o.comp);
    if (src===null || src===undefined) continue;      // no instance of that plugin in the file: not written
    add[id] = {t:"Effect", name:o.name||"", comp:o.comp||"", builtin:!!o.builtin, on:o.on!==false, blobFrom:String(src)};
  }
  const keep = R.refs.filter(r=>add[r[2]]);
  return {add: add, refs: keep, implied: R.implied};
}
function mxPatchPayload(id, A){ // the keys of this object's patch that go into `p`; null = an unsupported key is present
  const p = (E.mx&&E.mx.p&&E.mx.p[id])||{}, imp = (A&&A.implied&&A.implied[id])||{}, out = {};
  const t = (MO[id]||{}).t, ok = MX_PATCH_TYPES[t];
  if (!ok) return null;
  for (const k in p){ if (imp[k]) continue; if (ok.indexOf(k)<0) return null; out[k] = p[k]; }
  return out;
}
function mxOrderPayload(){ // slice 4: the strip order is sent only when it is a permutation of the file's own list
  if (!(E.mx&&E.mx.order)) return null;
  const stays = id=>!(typeof teDelWritten=="function" && teDelWritten(id));
  const o = E.mx.order.filter(id=>MO[id] && stays(id));               // a new strip is placed by the server, at the end of its section
  const base = MX.order.filter(stays);
  if (o.length !== base.length || !base.every(id=>o.indexOf(id)>=0)) return null;
  return o.some((id,i)=>base[i]!==id) ? o.slice() : null;
}
function mixerPayload(){
  const x = E.mx; if (!x) return null;
  const out = {}, del = {}, p = {}, A = mxAddPayload();
  for (const id in (x.del||{})){ const o = MO[id]; if (o && o.t=="Effect") del[id] = true; }
  for (const id in (x.p||{})){ const q = mxPatchPayload(id, A); if (q && Object.keys(q).length) p[id] = q; }
  if (Object.keys(del).length) out.del = del;
  if (Object.keys(A.add).length){ out.add = A.add; out.refs = A.refs; }
  if (Object.keys(p).length) out.p = p;
  const ord = mxOrderPayload(); if (ord) out.order = ord;
  return Object.keys(out).length ? out : null;
}
function mxWritten(c, MP, A){ // is this mixer change in the payload?
  if (!MP) return false;
  if (c.uid=="__order") return !!MP.order;
  if (c.cls=="del") return !!(MP.del && MP.del[c.uid]);
  if (c.cls=="new") return !!(MP.add && MP.add[c.uid]);
  const p = (E.mx&&E.mx.p&&E.mx.p[c.uid])||null;      // an "edit": written when the whole patch is representable
  if (!p) return false;
  return mxPatchPayload(c.uid, A) !== null;
}
function mxUnwritten(){
  const MP = mixerPayload(), A = mxAddPayload();
  return changes().filter(c=>c.mx && !mxWritten(c, MP, A)).length;
}
function buildPushPayload(){ // exactly what POST /api/push gets (plus loadId, added in doPush)''')
rep('  return {edits, actions, added, deleted};', '  return {edits, actions, added, deleted, mixer: mixerPayload()};')
rep('const nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length, nDr = draftCount(), nMx = changes().filter(c=>c.mx).length;',
    'const nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length, nDr = draftCount(), nMx = mxUnwritten();')
rep('  const N = NL+NA+NN+ND, C = changes(), nDr = draftCount();',
    '  const MP = mixerPayload(), NM = MP&&MP.del ? Object.keys(MP.del).length : 0, NP = MP&&MP.p ? Object.keys(MP.p).length : 0, NX = MP&&MP.add ? Object.keys(MP.add).length : 0, NO = MP&&MP.order ? 1 : 0, N = NL+NA+NN+ND+NM+NX+NP+NO, C = changes(), nDr = draftCount();')
rep('· <b>${ND}</b> deleted widget(s)${ND?` (also removes ${delActs} touch action(s) and ${delHw} hardware binding(s))`:""}. ${C.length} change(s) in this session in total.</div>',
    '· <b>${ND}</b> deleted widget(s)${ND?` (also removes ${delActs} touch action(s) and ${delHw} hardware binding(s))`:""}${NM?` · <b>${NM}</b> deleted mixer effect(s)`:""}${NX?` · <b>${NX}</b> new effect(s)`:""}${NP?` · <b>${NP}</b> patched mixer object(s)`:""}${NO?` · <b>strip order</b> rewritten`:""}. ${C.length} change(s) in this session in total.</div>\n'
    '    ${NX?`<div class="warn">⚠ ${NX} new effect(s): Loopy stores an effect\'s plugin identity and state in a <code>dictionaryRepresentation</code> (a base64 plist). The editor copies that blob from an existing instance of the same plugin in this file and sets on/off - it has no parameter values of its own, so the new slot may come up with the source instance\'s settings. Untested on the iPad <b>[U]</b>: check that Loopy makes a real second instance.</div>`:""}')
rep('      <li><b>Write</b> into <code>Project.sqlite</code> (layout, new / deleted widgets) and into the bindings file (touch / hardware actions). Everything else (audio, plugin states) is copied byte for byte.</li>',
    '      <li><b>Write</b> into <code>Project.sqlite</code> (layout, new / deleted widgets, deleted mixer effects) and into the bindings file (touch / hardware actions). Everything else (audio) is copied byte for byte.</li>\n'
    '      ${(NM||NX||NP||NO)?`<li><b>Write mixer</b> into <code>Project.sqlite</code>: ${NM?`${NM} deleted effect(s) removed from their strip\'s <code>preFaderEffects</code> / <code>postFaderEffects</code>, from <code>Project.effects</code> and from <code>objects</code>. `:""}${NX?`${NX} new effect(s) added as a copy of an existing instance\'s plugin state, appended at the end of the owner strip\'s slot list and to <code>Project.effects</code>, with <code>meta.sequence</code> raised to the new ID. `:""}${NP?`${NP} object(s) patched: a whitelisted field (<code>gain</code>, <code>balance</code>, <code>muted</code>, <code>solo</code>, <code>name</code>, a send\'s <code>amount</code> / <code>position</code> / <code>bus</code>, an effect\'s <code>enabled</code>), a whole effect slot list (move / remove / reorder an effect), or a <b>plugin swap</b> (<code>blobFrom</code>: the row keeps its ID and takes another instance\'s plugin state, so actions keep working). `:""}${NO?`Strip order: <code>Project.mixerChannelsOrder</code> is rewritten to the new order of the same strips (a permutation, never an add or remove). `:""}Strip order is only written as a rearrangement of the strips already in the file.</li>`:""}')
# c) a plugin swap is its own operation: label it in the Changes list and show the source plugin's name
rep('tracksGain:"clips gain"};', 'tracksGain:"clips gain"};\nMXKEY.blobFrom = "plugin";   // 06.2 slice 3: a plugin swap is its own operation, never a raw field patch')
rep('function mxVal(k, v){\n  if (k=="bus")', 'function mxVal(k, v){\n  if (k=="blobFrom") return esc(mxName(v));\n  if (k=="bus")')
# d) the effect sub-panel gets the swap control + a line saying what is staged
rep('''      <div class="prow"><span>On</span><input type="checkbox" id="sfxon" ${o.on?"checked":""}></div>''',
    '''      <div class="prow"><span>On</span><input type="checkbox" id="sfxon" ${o.on?"checked":""}></div>
      <div class="prow"><span>Plugin</span><select id="sfxswp" title="Swap the plugin in place: the effect keeps its ID, so every action and slot that points at it keeps working">${mxSwapOptions(s.id)}</select></div>
      ${mxSwapNote(s.id)}''')
rep('  on("#sfxun","onclick", ()=>mxUnshare(s.strip, s.where, s.id));',
    '''  on("#sfxswp","onchange", e=>{ const v = e.target.value; if (!v) return;
    mxSet(s.id, {blobFrom:v}, ["Plugin swap staged on "+teObjName(s.id), "When you save, this effect takes "+fxName(v)+"'s plugin state. Its ID stays, so actions keep working."]);
    renderPanel(); });
  on("#sfxun","onclick", ()=>mxUnshare(s.strip, s.where, s.id));''')
rep('function bindSubPanel(P){', r'''function mxSwapOptions(id){ // one entry per plugin that already has an instance in this file
  const cur = (MO[id]||{}).comp, seen = {}, out = ['<option value="">— keep the current plugin —</option>'];
  Object.keys(MO).filter(i=>MO[i].t=="Effect" && !MO[i].noinfo && i!=id)
    .sort((a,b)=>String(MO[a].name||"").localeCompare(String(MO[b].name||""))).forEach(i=>{
      const o = MO[i], key = o.comp||o.name; if (seen[key] || (o.comp!==cur && teArchived("fx", o.comp))) return; seen[key] = 1;
      out.push('<option value="'+i+'">'+esc(o.name)+(o.builtin?" (built-in)":"")+(o.comp===cur?" (current)":"")+'</option>'); });
  return out.join("");
}
function mxSwapNote(id){
  const b = ((E.mx||{}).p||{})[id]||{}; if (!b.blobFrom) return "";
  const src = b.blobFrom, s = MO[src];
  return '<div class="warn">⚠ Plugin swap staged: when you save, #'+id+' takes '+esc(s?fxName(src):"#"+src)+"'s plugin state"
    +(s && s.comp===(MO[id]||{}).comp ? ' (the same plugin - no visible change)' : '')+'. The ID stays #'+id+', so every action and slot that points at it keeps working.</div>';
}
function bindSubPanel(P){''')

# ---- 06.3 patches
# "Retire a plugin": replace every instance of one plugin with another plugin that already has an instance in
# this file, in place - each slot keeps its ID, so no action, send or slot has to be re-pointed. The tool only
# stages E.mx patches ({blobFrom}); the file changes at Push through the same writer (no second writer).
# It reports the parameter targets it finds and flags the suffixes the replacement does not list, but never
# rewrites them. Spec: 06_bulk\BULK.md -> 06.3.
rep('\n</script>\n</body>', r'''
/* ---- 06.3: Retire a plugin (bulk, in place) ----
   Read-only until the last step: "Stage" writes one E.mx patch per retired slot (blobFrom = an existing
   instance of the replacement), so the IDs never change and every action, slot and send keeps working.
   Nothing reaches the file until the normal Push. */
const RP_DEAD = "__dead__", RP_NONE = "__none__";
let RP = null;
function rpState(o){ // where an effect keeps its plugin state (see make_mixer_js.effect)
  if (o.missing) return "missing";
  if (o.unreadable) return "unreadable";
  if (o.external) return "external";
  if (o.noinfo) return "none";
  return "inline";
}
function rpTargets(id){ // on-screen actions that point at this effect: bare "#id" and "#id:<param>"
  const out = {bare:0, params:{}, total:0};
  const re = new RegExp("^#"+id+"(?::(.*))?$");
  Object.values(ACT.byObj).forEach(L=>L.forEach(b=>b.a.forEach(a=>{
    String(a.subj==null?"":a.subj).split(",").map(x=>x.trim()).filter(Boolean).forEach(tok=>{
      const m = tok.match(re); if (!m) return;
      out.total++;
      if (m[1]) out.params[m[1]] = (out.params[m[1]]||0)+1; else out.bare++; }); })));
  return out;
}
function rpGroups(){ // every plugin in the project, grouped by component description; dead = no usable state
  const by = {};
  Object.keys(MO).forEach(i=>{ const o = MO[i]; if (o.t!="Effect") return;
    const st = rpState(o), dead = (st=="missing" || st=="unreadable" || st=="none");
    const key = dead ? (st=="none" ? RP_NONE : RP_DEAD) : (o.comp || o.name || "?");
    const nm = dead ? (st=="missing" ? "state file missing" : st=="unreadable" ? "state file unreadable"
                                   : "no stored plugin state") : (o.name || key);
    const g = by[key] || (by[key] = {key:key, dead:dead, state:st, name:nm, builtin:false, ids:[], acts:0, inline:0, external:0});
    g.ids.push(i);
    if (st=="inline") g.inline++;
    if (st=="external") g.external++;
    if (!dead && o.builtin) g.builtin = true; });
  Object.keys(by).forEach(k=>{ by[k].acts = by[k].ids.reduce((n,id)=>n+rpTargets(id).total, 0); });
  const all = Object.keys(by).map(k=>by[k]);
  const named = all.filter(g=>!g.dead).sort((a,b)=>b.ids.length-a.ids.length || String(a.name).localeCompare(String(b.name)));
  const dead = all.filter(g=>g.dead).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return {by:by, named:named, dead:dead, all:all};
}
function rpNames(id){ return Object.keys((MO[id]||{}).params||{}); }
function rpSource(S){ // which instance's state is copied: only an instance with INLINE state can supply it
  const ok = S.ids.filter(id=>rpState(MO[id])=="inline");
  const on = ok.filter(id=>(MO[id]||{}).on!==false);
  return (RP && RP.src && ok.indexOf(RP.src)>=0) ? RP.src : (on[0] || ok[0] || S.ids[0]);
}
function rpMatch(suffix, names){ // how a target suffix relates to the replacement's parameter names
  if (names.indexOf(suffix)>=0) return {k:"exact", hit:suffix};
  const low = String(suffix).toLowerCase();
  const ci = names.find(n=>n.toLowerCase()===low); if (ci) return {k:"case", hit:ci};
  const pre = names.find(n=>n.toLowerCase().startsWith(low)); if (pre) return {k:"prefix", hit:pre};
  return {k:"none", hit:null};
}
function rpOption(g, sel){ return '<option value="'+esc(g.key)+'"'+(g.key==sel?" selected":"")+'>'+esc(g.name)
  +" — "+g.ids.length+" slot(s)"+(g.dead?"":" · "+(g.builtin?"built-in":"AUv3"))+" · "+g.acts+" on-screen action(s) target it</option>"; }
function rpFillRepl(){
  const sel = document.getElementById("rprepl"); if (!sel || !RP) return;
  const others = RP.list.named.filter(g=>g.key != RP.retire);
  const ok = others.filter(g=>g.inline > 0), no = others.filter(g=>g.inline === 0);
  sel.innerHTML = '<option value="">— pick the replacement —</option>'
    + (ok.length ? '<optgroup label="Plugins with inline state in this file">' + ok.map(g=>rpOption(g, RP.repl)).join("") + '</optgroup>' : '')
    + (no.length ? '<optgroup label="Cannot supply state (their state is in a resource file)">'
                 + no.map(g=>'<option value="" disabled>'+esc(g.name)+' — '+g.ids.length+' slot(s)</option>').join("") + '</optgroup>' : '')
    + (ok.length ? '' : '<option value="" disabled>no other plugin with inline state in this file</option>');
}
function rpDraw(){
  const box = document.getElementById("rpprev"), go = document.getElementById("rpgo");
  if (!box || !RP) return;
  const L = RP.list, R = L.by[RP.retire], S = L.by[RP.repl];
  rpBtn(R, S);
  if (!R){ box.innerHTML = '<div class="hint">Pick the plugin to retire.</div>'; return; }
  if (!S){ box.innerHTML = '<div class="hint"><b>'+R.ids.length+' slot(s)</b> use <b>'+esc(R.name)+'</b>. Pick the replacement above.</div>'; return; }
  const src = rpSource(S), names = rpNames(src), ext = R.ids.filter(id=>rpState(MO[id])=="external");
  const srcOpts = S.ids.filter(id=>rpState(MO[id])=="inline").map(id=>[id, fxName(id)+fxLetter(id)+" · "+(MO[id].on!==false?"on":"off")+" · "+plWhere(id)]);
  let h = '<div class="hint"><b>'+R.ids.length+' slot(s)</b> of '+esc(R.name)+' become '+esc(S.name)+'</div>'
    + '<div class="prow"><span>Plugin state from</span><select id="rpsrc" title="Which instance\'s plugin state is copied into every swapped slot">'
    + srcOpts.map(o=>'<option value="'+o[0]+'"'+(o[0]==src?" selected":"")+'>'+esc(o[1])+'</option>').join("")
    + '</select></div>';
  if (ext.length){
    h += '<div class="warn">⚠ <b>'+ext.length+' of these slot(s) keep their plugin state in a state file, not inline</b> ('
      + ext.slice(0,3).map(id=>esc(fxOwners(id).map(x=>mxName(x[0])).join(", ") || "on no strip")).join("; ") + (ext.length>3?" …":"") + '). '
      + 'The swap leaves that file unused:<br>'
      + '<label><input type="checkbox" id="rpdrop" '+(RP.drop?"checked":"")+'> also remove each slot\'s reference to its state file (the file itself stays in the .zip, just unused)</label></div>';
  }
  h += '<div style="max-height:24vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">'
    + '<tr style="color:var(--dim)"><td style="padding:3px">was</td><td style="padding:3px">strip (slot)</td><td style="padding:3px">effect</td></tr>';
  let orphan = 0;
  R.ids.forEach(id=>{ const ow = fxOwners(id);
    if (!ow.length) orphan++;
    const where = ow.length ? ow.map(x=>esc(mxName(x[0]))+" ("+x[1]+"-fader)").join(", ") : "⚠ on no strip";
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px;color:var(--dim)">'+esc(R.name)+'</td>'
      + '<td style="padding:3px">'+where+'</td><td style="padding:3px;color:#9cf">'+esc(S.name)+'</td></tr>'; });
  h += '</table></div>';
  let acts = 0, bare = 0; const suf = {};
  R.ids.forEach(id=>{ const t = rpTargets(id); acts += t.total; bare += t.bare;
    Object.keys(t.params).forEach(s=>suf[s]=(suf[s]||0)+t.params[s]); });
  h += '<div class="hint" style="margin-top:6px"><b>'+acts+' on-screen action(s)</b> point at these slots'
    + (bare? ' ('+bare+' of them without a parameter name)':"") + '</div>';
  const keys = Object.keys(suf);
  if (keys.length){
    const miss = keys.filter(s=>rpMatch(s, names).k=="none");
    h += '<div class="hint"><b>'+keys.length+' parameter target(s)</b> name a parameter (e.g. <code>:'+esc(keys[0])+'</code>). They are <b>not rewritten</b>; each name is checked against the '+names.length+' parameter name(s) the editor reads from the replacement\'s blob:</div>'
      + '<div style="max-height:15vh;overflow:auto;font-family:monospace;font-size:11px;margin:2px 0">'
      + keys.sort().map(s=>{ const m = rpMatch(s, names);
          const tag = m.k=="exact" ? '<span style="color:#6c6">the replacement has this name</span>'
            : m.k=="case" ? '<span style="color:#cc6">matches "'+esc(m.hit)+'" ignoring case</span>'
            : m.k=="prefix" ? '<span style="color:#cc6">matches "'+esc(m.hit)+'" (the suffix is a prefix of it)</span>'
            : '<span style="color:#f88">the replacement lists no such parameter</span>';
          return '<div>:'+esc(teParName(R.ids, s)||s)+' × '+suf[s]+' — '+tag+(/^\d+$/.test(s) ? ' <span style="color:var(--dim)">(a number, not a name — likely a parameter index)</span>' : "")+'</div>'; }).join("")
      + '</div>'
      + (miss.length ? '<div class="hint" style="font-size:11px"><b>'+miss.length+' not found: '+miss.map(esc).join(", ")+'.</b></div>' : "");
  } else h += '<div class="hint">No action uses a parameter suffix on these slots — nothing to flag.</div>';
  if (orphan) h += '<div class="warn">'+orphan+' of these slot(s) sit on no strip (orphans). They are swapped too.</div>';
  box.innerHTML = h;
  const sel = document.getElementById("rpsrc");
  if (sel) sel.onchange = e=>{ RP.src = e.target.value; rpDraw(); };
  const dd = document.getElementById("rpdrop");
  if (dd) dd.onchange = e=>{ RP.drop = e.target.checked; rpDraw(); };
}
function rpBtn(R, S){ // the Stage button is off until both steps are filled - and until the state-file tick is set
  const go = document.getElementById("rpgo"); if (!go || !RP) return;
  const need = R ? R.ids.some(id=>rpState(MO[id])=="external") : false;
  go.disabled = !(R && S) || (need && !RP.drop);
  go.textContent = (R && S) ? "Stage "+R.ids.length+" plugin swap(s)" : "Stage plugin swaps";
}
function rpStage(){
  const L = RP && RP.list, R = L && L.by[RP.retire], S = L && L.by[RP.repl];
  if (!R || !S || !R.ids.length) return;
  const src = rpSource(S), n = R.ids.length, ext = R.ids.filter(id=>rpState(MO[id])=="external");
  if (ext.length && !RP.drop) return;      // a slot with external state needs the explicit tick
  commit(()=>{ R.ids.forEach(id=>{ const o = {blobFrom:src}; if (rpState(MO[id])=="external") o.dropResource = true; mxPut(id, o); }); });
  toast("Staged "+n+" plugin swap(s)", "When you save, these "+n+" slot(s) take "+fxName(src)+"'s plugin state. Every ID stays, so all actions keep working."
    + (ext.length ? " "+ext.length+" of them also lose their reference to their state file (the file stays in the .zip)." : "") + " Ctrl+Z = undo");
  closeModal();
  openApply();
}
''' + '\n</script>\n</body>')

# ---- 06.4 patches
# Hardware (APC / nano) controller bindings: readable + writable.
# Read : window.LP_HW, injected by the server from lp_core.build_hw - one record per binding of every
#        Control Profiles/* file (profile, device, raw trigger, and one entry per action).
# Write: a Find & replace target with the "include hardware bindings" tick stages each binding's Subject
#        change as a DRAFT (E.hwd); applying it (the normal Apply all drafts path) moves it to E.hw, which
#        buildPushPayload sends as "hw". The Push rewrites exactly that action's Subject and copies every
#        other binding back as its original text block. No second writer. Spec: 06_bulk\BULK.md -> 06.4.
rep('<!--DATA-->', '<!--HW-->\n<!--DATA-->')
rep('const D = window.LP_DATA;', 'const D = window.LP_DATA;\nconst HW = window.LP_HW || [];')
rep('  return {edits, actions, added, deleted, mixer: mixerPayload()};',
    '  return {edits, actions, added, deleted, mixer: mixerPayload(), hw: hwPayload()};')
rep('let E = {edits:{}, added:[], next:1, actions:{}, drafts:{}};',
    'let E = {edits:{}, added:[], next:1, actions:{}, drafts:{}, hw:{}, hwd:{}, midiBindings:{}, midiShowAll:false, midiDev:""};')
rep('E={edits:{},added:[],next:E.next,actions:{},drafts:{},mx:{p:{},add:{},del:{},order:null,nid:(E.mx||{}).nid||1}};',
    'E={edits:{},added:[],next:E.next,actions:{},drafts:{},hw:{},hwd:{},mx:{p:{},add:{},del:{},order:null,nid:(E.mx||{}).nid||1}};')
rep('const draftCount = ()=>Object.keys(E.drafts||{}).length;',
    'const hwDraftCount = ()=>Object.keys(E.hwd||{}).length;\n'
    'const draftCount = ()=>Object.keys(E.drafts||{}).length;\n'
    'function applyHwd(){ const d=E.hwd||{}; if(Object.keys(d).length){ E.hw=Object.assign({},E.hw||{},d); E.hwd={}; } }')
rep('function applyAllDrafts(){ const n=draftCount(); if(!n) return; commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } });',
    'function applyAllDrafts(){ const n=draftCount(), nh=hwDraftCount(); if(!n && !nh) return; commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } applyHwd(); });')
rep('const da=document.getElementById("dapall"); if (da) da.onclick=()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } }); toast("All drafts applied",""); };',
    'const dh = document.getElementById("dhwall"); if (dh) dh.onclick=()=>{ commit(applyHwd); toast("Hardware drafts applied",""); };\n'
    '  const da=document.getElementById("dapall"); if (da) da.onclick=()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } applyHwd(); }); toast("All drafts applied",""); };')
rep('const ma=document.getElementById("mapall"); if (ma) ma.onclick=()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } }); openApply(); };',
    'const ma=document.getElementById("mapall"); if (ma) ma.onclick=()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } applyHwd(); }); openApply(); };')
rep('const ma = document.getElementById("mapall"); if (ma) ma.onclick = ()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } }); openApply(); };',
    'const ma = document.getElementById("mapall"); if (ma) ma.onclick = ()=>{ commit(()=>{ for (const u in E.drafts){ E.actions[u]=E.drafts[u]; delete E.drafts[u]; } applyHwd(); }); openApply(); };')
rep('  out.push(...mxChanges());\n  return out.sort((a,b)=>a.page-b.page);',
    '  out.push(...mxChanges()); out.push(...hwChanges());\n  return out.sort((a,b)=>a.page-b.page);')
rep('  const DR = Object.keys(E.drafts||{});\n  if (DR.length)',
    '  const DR = Object.keys(E.drafts||{}), HR = Object.keys(E.hwd||{});\n'
    '  if (HR.length) h += `<div class="draftbar"><b>✎ Hardware binding drafts not applied (${HR.length})</b> — not pushed.`'
    '+`<div class="drow"><span>${HR.map(k=>esc(hwDraftName(k))).join(" · ")}</span><span><button class="tb tbs" id="dhwall">Apply all</button></span></div></div>`;\n'
    '  if (DR.length)')
rep('return c.rev=="mx" ? mxRevert(c.uid) : c.rev=="act"',
    'return c.rev=="hw" ? hwRevert(c.uid) : c.rev=="mx" ? mxRevert(c.uid) : c.rev=="act"')
# the Find & replace tick is enabled and wired
rep('    + \'<label style="opacity:.55" title="Needs 06.3: the editor cannot read or write APC / nano bindings yet"><input type="checkbox" disabled> include hardware bindings (APC / nano) - comes in 06.3</label>\'',
    '    + \'<label id="frhwl" title="Also replace the target inside APC / nano controller bindings (staged as hardware drafts)"><input type="checkbox" id="frhw"> include hardware bindings (APC / nano) - <span id="frhwn"></span></label>\'')
rep('  FR = {find:"", repl:"", scope:(uids && uids.length) ? "sel" : "project", uids:uids||null, rows:[], tick:new Set()};',
    '  FR = {find:"", repl:"", scope:(uids && uids.length) ? "sel" : "project", uids:uids||null, rows:[], tick:new Set(), hw:false};')
rep('  document.getElementById("frclose").onclick = closeModal;\n  document.getElementById("frgo").onclick = frApply;',
    '  document.getElementById("frclose").onclick = closeModal;\n'
    '  const hwT = document.getElementById("frhw"); if (hwT) hwT.onchange = ()=>{ FR.hw = hwT.checked; retick(); };\n'
    '  const hwN = document.getElementById("frhwn"); if (hwN) hwN.textContent = HW.length ? HW.length+" binding(s) in this project" : "none in this project";\n'
    '  document.getElementById("frgo").onclick = frApply;')
rep('''function frScan(){
  FR.rows = []; if (!FR.find) return;
  frUids().forEach(uid=>{ const it = itemByUid(uid); if (!it || (E.edits[uid] && E.edits[uid].deleted)) return;
    (draftOf(uid)||[]).forEach((b,bi)=>{ (b.a||[]).forEach((a,ai)=>{ if (!frMatch(a.subj, FR.find)) return;
      FR.rows.push({uid:uid, bi:bi, ai:ai, g:b.g, act:aName(a), old:String(a.subj==null?"":a.subj), draft:!!(E.drafts && E.drafts[uid])}); }); }); });
}''',
    '''function frScan(){
  FR.rows = []; if (!FR.find) return;
  frUids().forEach(uid=>{ const it = itemByUid(uid); if (!it || (E.edits[uid] && E.edits[uid].deleted)) return;
    (draftOf(uid)||[]).forEach((b,bi)=>{ (b.a||[]).forEach((a,ai)=>{ if (!frMatch(a.subj, FR.find)) return;
      FR.rows.push({uid:uid, bi:bi, ai:ai, g:b.g, act:aName(a), old:String(a.subj==null?"":a.subj), draft:!!(E.drafts && E.drafts[uid])}); }); }); });
  if (FR.hw) hwScanRows().forEach(r=>{ if (frMatch(r.old, FR.find)) FR.rows.push(r); });
}''')
rep('''  if (!FR.rows.length){ box.innerHTML = '<div class="warn">No action in '+(FR.scope=="sel"?"the selection":"this project")+' has this target.</div>'; FR.tick = new Set(); frCount(); return; }
  let h = '<div class="hint"><b>'+FR.rows.length+' action(s)</b> on <b>'+new Set(FR.rows.map(r=>r.uid)).size+' widget(s)</b> would change. Untick the ones you want to keep.</div>'
    + '<div style="max-height:32vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  FR.rows.forEach((r,i)=>{ const it = itemByUid(r.uid), w = it ? (it.label||KINDNAME[it.kind]||it.kind) : r.uid;
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i)?"checked":"")+'></td>'
      + '<td style="padding:3px">'+esc(w)+'</td><td style="padding:3px">'+esc(gLabel(it||{}, r.g))+'</td><td style="padding:3px">'+esc(r.act)+'</td>'
      + '<td style="padding:3px;color:#9cf">'+esc(r.old)+' -> '+esc(frNewSubj(r.old, FR.find, FR.repl)||r.old)+'</td>'
      + '<td style="padding:3px;color:var(--dim)">'+(r.draft?"draft":"applied")+'</td></tr>'; });''',
    '''  if (!FR.rows.length){ box.innerHTML = '<div class="warn">No action in '+(FR.scope=="sel"?"the selection":"this project")+' has this target'+(FR.hw?"":" (hardware bindings are not included)")+'.</div>'; FR.tick = new Set(); frCount(); return; }
  const nW = new Set(FR.rows.filter(r=>!r.hw).map(r=>r.uid)).size, nH = FR.rows.filter(r=>r.hw).length;
  let h = '<div class="hint"><b>'+FR.rows.length+' action(s)</b>'+(nW?' on <b>'+nW+' widget(s)</b>':'')+(nH?' and <b>'+nH+' hardware binding(s)</b>':'')+' would change. Untick the ones you want to keep.</div>'
    + '<div style="max-height:32vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  FR.rows.forEach((r,i)=>{ const it = r.hw ? null : itemByUid(r.uid), w = r.hw ? (r.device+' · '+r.prof+' · '+r.trig) : (it ? (it.label||KINDNAME[it.kind]||it.kind) : r.uid);
    const ges = r.hw ? "hardware binding" : gLabel(it||{}, r.g), st = r.hw ? "binding draft" : (r.draft?"draft":"applied");
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fr="'+i+'" '+(FR.tick.has(i)?"checked":"")+'></td>'
      + '<td style="padding:3px">'+esc(w)+'</td><td style="padding:3px">'+esc(ges)+'</td><td style="padding:3px">'+esc(r.act)+'</td>'
      + '<td style="padding:3px;color:#9cf">'+esc(r.old)+' -> '+esc(frNewSubj(r.old, FR.find, FR.repl)||r.old)+'</td>'
      + '<td style="padding:3px;color:var(--dim)">'+st+'</td></tr>'; });''')
rep('''function frApply(){
  if (!FR || !FR.tick.size) return;
  const rows = FR.rows.filter((r,i)=>FR.tick.has(i)); if (!rows.length) return;
  const find = FR.find, repl = FR.repl, per = {};
  rows.forEach(r=>{ (per[r.uid] = per[r.uid]||[]).push(r); });
  commit(()=>{ E.drafts = E.drafts||{};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(r=>{ const B = L[r.bi]; if (!B || !B.a || !B.a[r.ai]) return;
        const ns = frNewSubj(B.a[r.ai].subj, find, repl); if (ns!==null) B.a[r.ai].subj = ns; });
      E.drafts[uid] = L; }); });
  const nW = Object.keys(per).length;
  toast("Replaced "+rows.length+" target(s) on "+nW+" widget(s)", "Saved as drafts. Apply them (Actions tab or \\"Apply all drafts\\"), then Push. Ctrl+Z = undo");
  closeModal();
}''',
    '''function frApply(){
  if (!FR || !FR.tick.size) return;
  const rows = FR.rows.filter((r,i)=>FR.tick.has(i)); if (!rows.length) return;
  const find = FR.find, repl = FR.repl;
  const wrows = rows.filter(r=>!r.hw), hrows = rows.filter(r=>r.hw), per = {};
  wrows.forEach(r=>{ (per[r.uid] = per[r.uid]||[]).push(r); });
  const hEdits = hrows.map(r=>({key:r.key, prof:r.prof, dev:r.dev, i:r.i, j:r.j, subj:frNewSubj(r.old, find, repl),
    trig:r.trig, device:r.device, act:r.act, old:r.old}));
  commit(()=>{ E.drafts = E.drafts||{}; E.hwd = E.hwd||{};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid));
      per[uid].forEach(r=>{ const B = L[r.bi]; if (!B || !B.a || !B.a[r.ai]) return;
        const ns = frNewSubj(B.a[r.ai].subj, find, repl); if (ns!==null) B.a[r.ai].subj = ns; });
      E.drafts[uid] = L; });
    hEdits.forEach(e=>{ E.hwd[e.key] = e; }); });
  const nW = Object.keys(per).length, nH = hEdits.length;
  toast("Replaced "+rows.length+" target(s)"+(nW?" on "+nW+" widget(s)":"")+(nH?" and "+nH+" hardware binding(s)":""), "Saved as drafts. Apply them (Actions tab or \\"Apply all drafts\\"), then Push. Ctrl+Z = undo");
  closeModal();
}''')
# --- the hardware payload / list / revert + the read-only Hardware view
rep('\n</script>\n</body>', r'''
/* ---- 06.4: hardware (APC / nano) controller bindings ----
   Read: window.LP_HW (one record per binding of every Control Profiles/* file, from lp_core.build_hw).
   Write: a Find & replace Subject change is a DRAFT (E.hwd); "Apply all drafts" moves it to E.hw, which
   buildPushPayload sends as "hw". The writer rewrites exactly that action's Subject; every other binding
   is kept byte for byte. The Hardware view lists profile, device, trigger, action and Subject. */
const HWB = {};                       // "prof\0dev\0i" -> binding
HW.forEach(b=>{ HWB[b.prof+"\u0000"+b.dev+"\u0000"+b.i] = b; });
const BYID = {}; BASE.forEach(a=>a.forEach(it=>{ if (it.id!=null) BYID[String(it.id)] = it; }));
function hwTrig(t){                   // raw MIDI trigger -> readable
  const s = String(t==null?"":t); let m;
  if ((m=s.match(/^9[0-9a-f]([0-9a-f]{2})([0-9a-f]{2})$/))) return "note "+parseInt(m[1],16)+" (0x"+m[1]+")"+(m[2]!="7f"?" vel "+parseInt(m[2],16):"");
  if ((m=s.match(/^9[0-9a-f]([0-9a-f]{2})$/))) return "note "+parseInt(m[1],16)+" (0x"+m[1]+")";
  if ((m=s.match(/^8[0-9a-f]([0-9a-f]{2})/))) return "note "+parseInt(m[1],16)+" off";
  if ((m=s.match(/^b[0-9a-f]([0-9a-f]{2})([0-9a-f]{2})$/))) return "CC "+parseInt(m[1],16)+" (0x"+m[1]+")";
  return s;
}
function hwName(subj){                // a Subject as plain words (widget/clip/effect/colour/bus), resolved in this project
  const s = String(subj==null?"":subj); if (!s.trim()) return "(no target)";
  const one = tok=>{ tok = tok.trim(); if (!tok) return "";
    const m = tok.match(/^(#\d+)(:.*)?$/);
    if (m){ const id = m[1].slice(1), par = m[2]||"", o = MO[id];
      if (o){ const nm = o.t=="Group" ? "color \""+(o.name||"")+"\"" : o.t=="AudioBus" ? "bus \""+(o.title||o.name||"")+"\""
        : o.t=="Effect" ? "effect \""+(o.name||"")+"\"" : (TNAME[o.t]||o.t)+" \""+(o.name||o.title||"")+"\""; return nm+par; }
      const it = BYID[id];
      if (it){ const pg = (D.pages[it.page]||{}).name || ("page "+(it.page+1));
        return (it.kind=="track" ? "clip \""+(it.label||"")+"\" ("+(it.group||"")+", "+pg+")"
                                 : (KINDNAME[it.kind]||it.kind)+" \""+(it.label||"")+"\" ("+pg+")")+par; }
      return "an object that is not in this project"+par; }
    const g = tok.match(/^Group #(\d+)(:.*)?$/);
    if (g){ const o = MO[g[1]]; return (o&&o.name) ? "color \""+o.name+"\""+(g[2]||"") : "a deleted color"; }
    return tok; };
  return s.split(",").map(one).filter(Boolean).join(", ");
}
function hwBaseKey(b){ return b.prof+"\u0000"+b.dev+"\u0000"+b.i; }
function hwCurSubj(b, j){ const k = hwBaseKey(b)+"\u0000"+j, d = (E.hwd||{})[k], a = (E.hw||{})[k];
  return d ? d.subj : (a ? a.subj : (b.acts[j]||{}).subj); }
function hwScanRows(){                // one row per hardware action that has a Subject
  const out = [];
  HW.forEach(b=>{ (b.acts||[]).forEach(a=>{ const cur = hwCurSubj(b, a.j);
    if (cur==null || String(cur)==="") return;
    out.push({hw:true, key:hwBaseKey(b)+"\u0000"+a.j, prof:b.prof, dev:b.dev, device:b.device,
              i:b.i, j:a.j, trig:hwTrig(b.trig), act:a.id||"(action)", old:String(cur)}); }); });
  return out;
}
function hwPayload(){                 // applied hardware edits: 06.4 subject patches + the MIDI tab's gesture
                                      // changes, deletions ("del") and new bindings ("new")
  const out = [];
  for (const k in (E.hw||{})){ const e = E.hw[k], b = HWB[k.split("\u0000").slice(0,3).join("\u0000")];
    if (e.pop){ out.push({pop:e.pop, prof:e.prof, to:e.to, from:e.from, devices:e.devices}); continue; }
    if (e.link){ out.push({link:true, scene:e.scene, prof:e.prof}); continue; }
    if (e.set){ out.push({set:true, prof:e.prof, dev:e.dev, trig:e.trig, actions:e.actions}); continue; }
    if (e.new){ out.push({new:true, prof:e.prof, dev:e.dev, trig:e.trig, j:e.j||0, subj:e.subj, gest:e.gest, uid:e.uid}); continue; }
    if (e.del){ out.push({prof:e.prof, dev:e.dev, i:e.i, j:e.j, del:true}); continue; }
    if (e.gest){ out.push({prof:e.prof, dev:e.dev, i:e.i, j:e.j, subj:((b&&b.acts[e.j])||{}).subj, gest:e.gest}); continue; }
    if (!b) continue; if (e.par === undefined && String((b.acts[e.j]||{}).subj)===String(e.subj)) continue;
    out.push(Object.assign({prof:e.prof, dev:e.dev, i:e.i, j:e.j, subj:e.subj}, e.par !== undefined ? {par:e.par} : {})); }
  return out;
}
function hwDraftName(k){ const e = (E.hw||{})[k] || (E.hwd||{})[k]; return e ? (e.device+" · "+(e.trig||"")+" · "+e.act) : k; }
function hwCtlWords(e){               // a binding's control by its name on the controller picture, else its message in words
  const p = frTrigParse(e.trig || ""); return p ? frCtlOf({device:e.device}, p).name : String(e.trig || ""); }
function hwChanges(){                 // Changes tab: one line per hardware edit (06.4 or MIDI tab)
  const out = [];
  for (const k in (E.hw||{})){ const e = E.hw[k], b = HWB[k.split("\u0000").slice(0,3).join("\u0000")];
    if (e.pop){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Controller profile", s:esc(e.label)}); continue; }
    if (e.link){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Page ⇄ profile link", s:esc(e.label)}); continue; }
    if (e.set){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Controller · "+esc(e.device)+" · "+esc(e.prof)+" · "+esc(hwCtlWords(e)),
      s:esc(e.label)}); continue; }
    if (e.new){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Hardware · new · "+esc(hwCtlWords(e)),
      s:esc(hwName(e.subj))+" → "+esc(e.gest||"Press")}); continue; }
    if (!b) continue;
    if (e.del){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Hardware · "+esc(e.device)+" · "+esc(e.prof)+" · "+esc(hwCtlWords(e)),
      s:"mapping removed — "+esc(hwName(String(e.subj||"")))}); continue; }
    const old = (b.acts[e.j]||{}).subj;
    if (e.gest){ if (String(old)!==String(e.subj||"")) out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Hardware · "+esc(e.device)+" · "+esc(e.prof)+" · "+esc(hwCtlWords(e)),
      s:esc(String(e.gest))+" (was "+esc(old==null?"(none)":hwName(old))+")"}); continue; }
    if (String(old)===String(e.subj)) continue;
    out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Hardware · "+esc(e.device)+" · "+esc(e.prof)+" · "+esc(hwCtlWords(e)),
      s:esc(e.act||"")+"  "+esc(old==null?"(none)":hwName(old))+" → "+esc(hwName(e.subj))}); }
  return out;
}
function hwRevert(uid){ const k = String(uid).slice(4); commit(()=>{ const e = (E.hw||{})[k];
  if (e && e.pop && e.pop!=="delete"){ const pre = "set\u0000"+(e.to||e.prof)+"\u0000";   // control changes of a profile that goes away
    [E.hw||{}, E.hwd||{}].forEach(m=>Object.keys(m).forEach(x=>{ if (x.startsWith(pre)) delete m[x]; })); }
  delete (E.hw||{})[k]; delete (E.hwd||{})[k]; }); toast("Hardware change reverted","Ctrl+Z = undo"); }
''' + '\n</script>\n</body>')
# --- the Push dialog: count hardware writes and warn about unapplied hardware drafts
rep('  const MP = mixerPayload(), NM = MP&&MP.del ? Object.keys(MP.del).length : 0, NP = MP&&MP.p ? Object.keys(MP.p).length : 0, NX = MP&&MP.add ? Object.keys(MP.add).length : 0, NO = MP&&MP.order ? 1 : 0, N = NL+NA+NN+ND+NM+NX+NP+NO, C = changes(), nDr = draftCount();',
    '  const MP = mixerPayload(), NM = MP&&MP.del ? Object.keys(MP.del).length : 0, NP = MP&&MP.p ? Object.keys(MP.p).length : 0, NX = MP&&MP.add ? Object.keys(MP.add).length : 0, NO = MP&&MP.order ? 1 : 0, WHN = hwPayload().length, nHwD = hwDraftCount(), N = NL+NA+NN+ND+NM+NX+NP+NO+WHN, C = changes(), nDr = draftCount();')
rep('${nDr?`<div class="warn">✎ ${nDr} widget(s) still have an action <b>draft</b> that is not applied. Drafts are <b>not</b> pushed. <button class="tb tbs" id="mapall">Apply to draft</button></div>`:""}',
    '${nDr?`<div class="warn">✎ ${nDr} widget(s) still have an action <b>draft</b> that is not applied. Drafts are <b>not</b> pushed. <button class="tb tbs" id="mapall">Apply to draft</button></div>`:""}\n'
    '    ${nHwD?`<div class="warn">✎ ${nHwD} hardware (APC / nano) binding draft(s) not applied — not pushed. <button class="tb tbs" id="mapall">Apply to draft</button></div>`:""}', count=2)
rep('${NO?` · <b>strip order</b> rewritten`:""}. ${C.length} change(s) in this session in total.</div>',
    '${NO?` · <b>strip order</b> rewritten`:""}${WHN?` · <b>${WHN}</b> hardware binding(s)`:""}. ${C.length} change(s) in this session in total.</div>')
rep(' and into the bindings file (touch / hardware actions). Everything else (audio) is copied byte for byte.</li>',
    ' and into the bindings file (touch actions)${WHN?` plus <b>${WHN}</b> APC / nano hardware binding(s) in their controller profile, every other binding kept byte for byte`:""}. Everything else (audio) is copied byte for byte.</li>')

# ---- 07.0 patches: the change state model (A / B / C, Samuel 2026-11-18) ----------------------
# Why: the Changes list held *everything this session did*, while the Push button counted only
# *what the writer would take* - two different numbers, nothing on a row said which, the button was
# silently disabled when nothing was writable, and after a real push the list stayed full and a
# second push was refused as stale. Reproduced 2026-11-18 (see 06_bulk\BULK.md -> Change state model).
# A) every row says "✓ will be written" / "✗ not written", computed from the real payload, and
#    "new" (cyan) / "saved" (grey) against the last save point; the Push button is never silently
#    dead - it always names how many changes cannot be written and explains why when none can.
# B) "Save session" is also a save point: everything up to it turns grey.
# C) a successful push empties the list and resyncs loadId + nextId (the server now returns them),
#    so the next push works without reloading the page; a top-bar note marks data that is older.
# Implemented as overrides appended after every other patch, so nothing above has to change.
rep('<div id="tabs"><button data-t="w" class="on">Widget</button><button data-t="a">Actions</button><button data-t="m">Mixer</button><button data-t="c">Changes</button></div>',
    '<div id="tabs"><button data-t="w" class="on">Widget</button><button data-t="a">Actions</button><button data-t="i">MIDI</button><button data-t="m">Mixer</button><button data-t="c">Changes</button></div>')
rep('  if (tab=="m") return renderMixPanel(P);',
    '  if (tab=="i") return renderMidi(P);\n  if (tab=="m") return renderMixPanel(P);')
rep('</style>', (pathlib.Path(__file__).parent / 'mio_css.css').read_text(encoding='utf-8-sig') + '</style>')
MIDI_PAGE = (pathlib.Path(__file__).parent / 'mio_page_code.js').read_text(encoding='utf-8')
rep('\n</script>\n</body', MIDI_PAGE + '\n</script>\n</body')

# ---- 08_load_save patches: real Load / Save to file / Save as new project ------------------------
# After a Push the server bumps loadId (the file is the new truth). Adopt it, otherwise a following
# Save-as (or a second Push without reload) is refused as stale. The server already returns both.
rep('  if (r.ok){\n    B.innerHTML = `<h2>✓ Pushed</h2>',
    '  if (r.ok){\n    if (r.loadId) TE.loadId = r.loadId;\n    if (r.nextId) TE.nextId = r.nextId;\n'
    '    B.innerHTML = `<h2>✓ Pushed</h2>')
# The settled wording (Samuel, 2026-11-21) is Load… / Save to project file… / Save as new project… .
# "#apply" keeps its id and its openApply -> doPush flow (that IS the one write path); it is only
# relabelled, and native-dialog buttons are added around it. Load… and Save as… call small server
# endpoints; neither writes a .lpproj itself. Recent… opens a recent file without any dialog.
rep('    <button class="tb primary" id="apply" title="Write all applied changes into the .lpproj (backup first)">Push to project…</button>',
    '    <button class="tb" id="btnload" title="Open a Loopy project with a Windows file picker">Load…</button>\n'
    '    <select class="tb" id="recent" title="Recently opened projects (no file dialog)"><option value="">Recent…</option></select>\n'
    '    <button class="tb primary" id="apply" title="Save the applied changes into this project file (a timestamped backup is made first)">Save to project file…</button>\n'
    '    <button class="tb" id="btnsaveas" title="Create a new project file through a Windows save dialog, then write the pending changes into it with the same Push">Save as new project…</button>')
# name the target file (full path) in the Save-to-project confirmation dialog
# (two copies exist: the original mock openApply is overridden by the 05/06 one, but both are relabelled)
rep('B.innerHTML = `<h2>Push to project: ${FILE}</h2>',
    'B.innerHTML = `<h2>Save to project file: ${FILE}</h2><div class="hint">Target: <code>${TE.path}</code> · a timestamped backup is made first.</div>', count=2)

LOAD_SAVE_JS = r'''
/* ---- 08_load_save: Load / Save to project file / Save as new project ---- */
// #apply was bound to the early mock openApply (line 1442), which the 05/06 patches later
// override with the real one. Rebind it, otherwise "Save to project file…" opens nothing.
document.getElementById("apply").onclick = openApply;
async function tePost(url, body){
  const res = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-TE":"1"},body:JSON.stringify(body||{})});
  return await res.json();
}
function teError(text){
  const B = document.getElementById("mbox");
  B.innerHTML = `<h2>Could not complete that action</h2><div class="warn">${esc(text)}</div>
    <div class="row"><button class="tb" id="te_close">Close</button></div>`;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("te_close").onclick = closeModal;
}
document.getElementById("btnload").onclick = async ()=>{
  const B = document.getElementById("mbox");
  B.innerHTML = `<h2>Load…</h2><div class="hint">A Windows file picker is opening. Choose a Loopy project (.lpproj).</div>
    <div class="row"><button class="tb" data-pickcancel>Cancel</button></div>`;
  document.getElementById("modal").style.display = "flex";
  const mine = B.querySelector && B.querySelector("[data-pickcancel]"), done = tePickWatch();
  let r; try { r = await tePost("/api/load", {}); } catch(e){ done(); teError("Editor server not reachable: "+e); return; }
  done();
  if (r.ok) location.reload();
  else if (r.cancelled){ if (!mine || mine.isConnected !== false) closeModal(); }
  else teError(r.error||"Could not load the project.");
};
document.getElementById("btnsaveas").onclick = async ()=>{
  let P; try { P = buildPushPayload(); } catch(e){ teError("Could not collect the pending edits: "+e); return; }
  P.loadId = TE.loadId; P.base = TE.base;
  toast("Save as new project", "A Windows save dialog is opening. The new file is made by the same Push: backup, stale check, write and validate.");
  let r; try { r = await tePost("/api/save_as", P); } catch(e){ teError("Editor server not reachable: "+e); return; }
  if (r.ok) location.reload();
  else if (r.cancelled) toast("Save as cancelled", "Nothing was written.");
  else teError(r.error||"Could not save the project.");
};
(function(){
  const s = document.getElementById("recent"); if (!s) return;
  (TE.recent||[]).forEach(p=>{ const o=document.createElement("option"), a=String(p).split(/[\\/]/), n=a.pop(); o.value=p; o.title=p;
    o.textContent = n + (a.length ? "  —  " + (a.length>2 ? "…\\" : "") + a.slice(-2).join("\\") : ""); s.appendChild(o); });
  s.onchange = async ()=>{
    if (!s.value) return;
    const chosen = s.value;
    let r; try { r = await tePost("/api/load_path", {path:chosen}); } catch(e){ teError("Editor server not reachable: "+e); return; }
    if (r.ok) location.reload(); else teError(r.error||"Could not open that file.");
  };
})();
'''
rep('\n</script>\n</body>', LOAD_SAVE_JS + '\n</script>\n</body')


# ---- 07.2 patches: New page / colour / clip / widget (approved design v06.9) -----------------------
# The writer (lp_push05) already creates Group / Scene / Track rows through the one Push. The page only
# has to (a) offer the four flows from 03_mockup/editor_v06_9.html and (b) emit create/refs with the
# byte-exact row keys of app/docs/file-format/create-path.md §3. TE.projId / TE.seqId are added by editor_server.py because
# refs owners must be real file ids - the writer cannot resolve a type name to an id.
# a) state: new pages and new colours live in E (undoable), alongside E.added (widgets and clips)
rep('let E = {edits:{}, added:[], next:1, actions:{}, drafts:{}, hw:{}, hwd:{}, midiBindings:{}, midiShowAll:false, midiDev:""};',
    'let E = {edits:{}, added:[], next:1, actions:{}, drafts:{}, hw:{}, hwd:{}, midiBindings:{}, midiShowAll:false, midiDev:"", '
    'newPages:[], newColours:[], pageMode:"blank", clipColour:null, palCursor:null};')
# b) palette strip (v06.5/v06.9 design): setup mode only, left of the canvas, not part of the canvas
rep('</style>', r'''#pal{position:absolute;left:0;top:0;bottom:0;width:88px;display:none;flex-direction:column;gap:2px;padding:8px 6px;overflow-y:auto;overflow-x:hidden;border-right:1px solid #1a1a20;background:#0b0b10;z-index:5}
body.setup #pal{display:flex}
.palg{margin:8px 0 2px;color:var(--dim);font-size:11px;text-transform:uppercase;letter-spacing:.08em;text-align:center}
.palg:first-child{margin-top:0}
.palb{display:flex;flex-direction:column;align-items:center;gap:1px;background:#15151b;border:1px solid #2a2a33;border-radius:6px;color:#ccc;cursor:pointer;padding:2px 1px;line-height:1.1}
.palb b{font-size:15px;font-weight:400;line-height:1}
.palb span{font-size:11px;color:#9a9aa6;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.palb:hover{border-color:#666;background:#1d1d26;color:#fff}
#pagebar button.teadd{font-size:15px;width:44px;height:44px;border-style:dashed;color:#9a9aa6}
#pagebar button.teadd:hover{color:#fff;border-color:#777}
</style>''')
rep('<div id="stage"><div id="canvas"></div>', '<div id="stage"><div id="pal"></div><div id="canvas"></div>')
rep('  const pad = 16, W = st.clientWidth - pad*2, H = st.clientHeight - pad*2;',
    '  const palW = (mode=="setup") ? 88 : 0;\n  const pad = 16, W = st.clientWidth - pad*2 - palW, H = st.clientHeight - pad*2;')
rep('  cv.style.left = pad + (W - mx*u)/2 + "px";', '  cv.style.left = pad + palW + (W - mx*u)/2 + "px";')
rep('["click","dblclick","pointerup"].forEach(t=>stageEl.addEventListener(t, e=>{ if(mode=="setup") e.stopPropagation(); }, true));',
    '["click","dblclick","pointerup"].forEach(t=>stageEl.addEventListener(t, e=>{ if(e.target.closest && e.target.closest("#pal")) return; if(mode=="setup") e.stopPropagation(); }, true));')
rep('  if (mode!="setup" || e.target.closest(".w")) return;',
    '  if (mode!="setup" || e.target.closest(".w") || e.target.closest("#pal")) return;')
# c) new colours must be visible to every existing mixer helper (mo / mxOrder / isNewMx / mxPut)
rep('function mo(id){ const x = E.mx||{}; const b = MO[id] || (x.add&&x.add[id]); if (!b) return null; const p = x.p&&x.p[id]; return p ? Object.assign({}, b, p) : b; }',
    '''function mo(id){ const x = E.mx||{}; const b = MO[id] || (x.add&&x.add[id]); if (b){ const p = x.p&&x.p[id]; return p ? Object.assign({}, b, p) : b; }
  const c = (E.newColours||[]).find(v=>v.uid==id); if (c) return Object.assign({t:"Group", gain:1, balance:0, muted:false, solo:false,
    pre:[], post:[], sends:[], tracks:[], volume:1, inputGain:1, settings:{}, outCfg:{}}, c);
  return null; }''')
rep('const isNewMx = id => !!(E.mx && E.mx.add && E.mx.add[id]);',
    'const isNewMx = id => !!(E.mx && E.mx.add && E.mx.add[id]) || !!(E.newColours||[]).find(c=>c.uid==id);')
rep('function mxOrder(){ const x = E.mx||{}; return (x.order || MX.order).filter(id=>!isDelMx(id) && mo(id)); }',
    '''function mxOrder(){ const x = E.mx||{}; const base = (x.order || MX.order).filter(id=>!isDelMx(id) && mo(id));
  const extra = (E.newColours||[]).map(c=>c.uid).filter(id=>!base.includes(id)); if (!extra.length) return base;
  const out = base.slice(); let at = -1; out.forEach((id,i)=>{ if ((mo(id)||{}).t=="Group") at=i; }); out.splice(at+1,0,...extra); return out; }''')
rep('function mxPut(id, patch){ const x = mxE(); if (x.add[id]) Object.assign(x.add[id], patch); else x.p[id] = Object.assign({}, x.p[id], patch); }',
    '''function mxPut(id, patch){ const c = (E.newColours||[]).find(v=>v.uid==id); if (c){ Object.assign(c, patch); return; }
  const x = mxE(); if (x.add[id]) Object.assign(x.add[id], patch); else x.p[id] = Object.assign({}, x.p[id], patch); }''')
# d) the Changes tab lists the three new object kinds (and the Push dialog counts them)
rep('function changes(){\n  const out = [];',
    '''function changes(){
  const out = [];
  (E.newPages||[]).forEach(pg=>out.push({uid:pg.uid, page:D.pages.findIndex(p=>p.uid===pg.uid), cls:"new",
    t:"New page \\""+pg.name+"\\"", s:"written when you save"}));
  (E.newColours||[]).forEach(c=>out.push({uid:c.uid, page:99, cls:"new",
    t:"New color \\""+c.name+"\\"", s:"written when you save"}));''')


# e) buildPushPayload: emit create + refs (CREATE.md §3 row keys, byte-exact), plus the existing keys.
rep('''function buildPushPayload(){ // exactly what POST /api/push gets (plus loadId, added in doPush)
  const edits = layoutEdits(), actions = {}, added = [], deleted = [];
  for (const uid in (E.actions||{})){ const it = itemByUid(uid); if (!it || (E.edits[uid]&&E.edits[uid].deleted)) continue;
    if (it.isNew && it.kind=="track") continue; // new clips are not written
    actions[uid] = clone(E.actions[uid]); }
  E.added.forEach(a=>{ const it = itemByUid(a.uid); if (!it || it.deleted || it.kind=="track") return;
    const o = {uid:a.uid, page:it.page, kind:it.kind, from:(a.from===undefined||a.from===null)?null:String(a.from), label:it.label||"", color:it.color||colorFor(it), frame:it.frame.slice()};
    ["options","titles","count","style"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });
    added.push(o); });
  for (const uid in E.edits){ const e = E.edits[uid], b = BYUID[uid]; if (e.deleted && b && b.kind!="track" && b.id!==undefined) deleted.push(uid); }
  return {edits, actions, added, deleted, mixer: mixerPayload(), hw: hwPayload()};
}''', r'''function buildPushPayload(){ // exactly what POST /api/push gets (plus loadId, added in doPush)
  const edits = layoutEdits(), actions = {}, added = [], deleted = [], create = [], refs = [];
  const proj = Number(TE.projId), seq = Number(TE.seqId);
  if (!Number.isInteger(proj) || !Number.isInteger(seq))
    throw new Error("This project has no Project / Sequence row to attach new objects to.");
  const sceneId = i => { const p = (ACT.targets&&ACT.targets.pages||[])[i]; return p ? Number(p.id) : null; };
  const colourId = gid => { const c = (E.newColours||[]).find(x=>x.uid==gid); return c ? c.uid : Number(gid); };
  const rgba = h => { const s = String(h||"#888888").replace("#",""), v = k=>parseInt(s.slice(k,k+2),16)/255; return [v(0),v(2),v(4),1]; };
  const pgUid = i => { const p = D.pages[i]; return (p && p.isNew && p.uid) ? p.uid : null; };
  // 1. new colours = Group rows (CREATE.md §3 Group keys)
  (E.newColours||[]).forEach(c=>create.push({type:"Group", uid:c.uid, json:{
    name:c.name, color:{_type:"Color",_value:rgba(c.color)},
    speed:1, volume:c.volume??1, rate:1, gain:c.gain??1, inputGain:1, muted:!!c.muted, solo:!!c.solo, balance:c.balance||0, mutedBySolo:false,
    tracks:{_type:"Set",_value:[]}, sends:[], preFaderEffects:[], postFaderEffects:[]}}));
  // 2. new pages = Scene rows (CREATE.md §3 Scene keys)
  (E.newPages||[]).forEach(pg=>create.push({type:"Scene", uid:pg.uid, json:{
    tracks:[], widgets:[], playGroups:[], title:pg.name, rows:pg.rows||7, columns:pg.cols||13, orientation:1}}));
  // 3. new clips = Track + its playback row + refs (CREATE.md §3 Track slice D)
  E.added.forEach(a=>{
    const it = itemByUid(a.uid); if (!it || it.deleted || it.kind!="track") return;
    const uid = a.uid, qu = uid+"q", cols = colourId(it.gid||a.gid);
    create.push({type:"Track", uid:uid, json:{
      speed:1, volume:1, rate:1, pitch:0, renderedPitch:0, renderedSpeed:1, gain:1,
      loop:it.loop===undefined?true:!!it.loop, type:it.midiclip?1:0, title:it.label||"Clip", layers:[], sends:[],
      frame:{_type:"Rect",_value:it.frame.slice()}}});
    create.push({type:"TrackPlaybackSequenceTrack", uid:qu, json:{track:{_type:"Track",_value:uid}, segments:[]}});
    const sceneRef = it.pageUid || pgUid(it.page) || sceneId(it.page);
    if (sceneRef===null || sceneRef===undefined) throw new Error("New clip "+uid+": no target page.");
    refs.push({id:sceneRef, key:"tracks", op:"append", ref:["Track",uid]});
    if (cols!==null && cols!==undefined && !Number.isNaN(cols)) refs.push({id:cols, key:"tracks", op:"append", ref:["Track",uid]});
    refs.push({id:seq, key:"sequenceTracks", op:"append", ref:["TrackPlaybackSequenceTrack",qu]});
  });
  // 4. the lists that hold the new colours / pages
  (E.newColours||[]).forEach(c=>{
    refs.push({id:proj, key:"groups", op:"append", ref:["Group",c.uid]});
    refs.push({id:proj, key:"mixerChannelsOrder", op:"place", ref:["Group",c.uid]});
  });
  (E.newPages||[]).forEach((pg,i)=>{
    refs.push({id:proj, key:"scenes", op:"append", ref:["Scene",pg.uid]});
    if (i===0) refs.push({id:proj, key:"currentScene", op:"set", ref:["Scene",pg.uid]});
  });
  // 5. the existing path: actions, widgets (with pageUid), deleted widgets
  for (const uid in (E.actions||{})){ const it = itemByUid(uid); if (!it || (E.edits[uid]&&E.edits[uid].deleted)) continue;
    if (it.isNew && it.kind=="track") continue;
    actions[uid] = clone(E.actions[uid]); }
  E.added.forEach(a=>{ const it = itemByUid(a.uid); if (!it || it.deleted || it.kind=="track") return;
    const o = {uid:a.uid, page:it.page, kind:it.kind, from:(a.from===undefined||a.from===null)?null:String(a.from), label:it.label||"", color:it.color||colorFor(it), frame:it.frame.slice()};
    ["options","titles","count","style"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });
    if (a.pageUid || it.pageUid) o.pageUid = String(a.pageUid||it.pageUid);        // 07.3: new page in this push
    else { const u = pgUid(it.page); if (u) o.pageUid = u; }
    added.push(o); });
  for (const uid in E.edits){ const e = E.edits[uid], b = BYUID[uid]; if (e.deleted && b && b.kind!="track" && b.id!==undefined) deleted.push(uid); }
  return {edits, actions, added, deleted, create, refs, mixer: mixerPayload(), hw: hwPayload()};
}''')
# f) skippedInfo: new clips are now WRITTEN, not skipped
rep('''skippedInfo = function(){
  const s = [], nNC = E.added.filter(a=>a.kind=="track" && !(E.edits[a.uid]&&E.edits[a.uid].deleted)).length;
  const nDC = Object.keys(E.edits).filter(u=>E.edits[u].deleted && BYUID[u] && BYUID[u].kind=="track").length;
  const nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length, nDr = draftCount(), nMx = mxUnwritten();
  if (nNC) s.push(nNC+" new clip(s)"); if (nDC) s.push(nDC+" deleted clip(s)"); if (nGid) s.push(nGid+" color-group move(s)");
  if (nDr) s.push(nDr+" action draft(s)"); if (nMx) s.push(nMx+" mixer change(s)");
  return s;
};''', '''skippedInfo = function(){
  const s = [], nDC = Object.keys(E.edits).filter(u=>E.edits[u].deleted && BYUID[u] && BYUID[u].kind=="track").length;
  const nGid = Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length, nDr = draftCount(), nMx = mxUnwritten();
  if (nDC) s.push(nDC+" deleted clip(s)"); if (nGid) s.push(nGid+" color-group move(s)");
  if (nDr) s.push(nDr+" action draft(s)"); if (nMx) s.push(nMx+" mixer change(s)");
  return s;
};''')
# g) Apply/Push dialog counts the pending new objects
rep('N = NL+NA+NN+ND+NM+NX+NP+NO+WHN, C = changes(), nDr = draftCount();',
    'NNEW = (E.newPages||[]).length+(E.newColours||[]).length'
    '+E.added.filter(a=>a.kind=="track"&&!(E.edits[a.uid]&&E.edits[a.uid].deleted)).length, '
    'N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW, C = changes(), nDr = draftCount();')
rep(':""}. ${C.length} change(s) in this session in total.</div>',
    ':""}${NNEW?` · <b>${NNEW}</b> new object(s) (page / color / clip)`:""}. ${C.length} change(s) in this session in total.</div>')
rep('<li><b>Write</b> into <code>Project.sqlite</code> (layout, new / deleted widgets, deleted mixer effects) and into the bindings file (touch actions)',
    '<li><b>Write</b> into <code>Project.sqlite</code> (layout, new / deleted widgets, new page / color / clip rows and their refs, deleted mixer effects) and into the bindings file (touch actions)')


# g2) the other two mixer "new colour" entry points, and the mixer's add-clip entry
rep('["-", ["● Color", ()=>mxAddColour()], ["🚌 Bus", ()=>mxAddBus()]]));',
    '["-", ["＋ New color…", ()=>newColourUI({})], ["＋ New bus", ()=>mxAddBus()]]));')
rep('P.querySelector("#pmxcol").onclick=()=>mxAddColour();',
    'P.querySelector("#pmxcol").onclick=()=>newColourUI({});')
rep('["＋ Add a clip of this color on "+D.pages[cur].name, ()=>mxAddClip(id)]',
    '["＋ Add a clip of this color on "+D.pages[cur].name, ()=>teAddClipOn(id,cur)]')

# h) the four create flows, ported from the approved 03_mockup/editor_v06_9.html (behaviour, not the file)
NEW_OBJECTS_JS = r'''
/* ---- 07.2: New page / colour / clip / widget (approved design v06.9) ---- */
const TE_PROJ = Number(TE.projId), TE_SEQ = Number(TE.seqId);
const PAGE_MODE_NAME = {blank:"Blank page", copy:"Copy of this page", content:"Copy + clip content"};
let _tePgN = 0, _teColN = 0;
const tePageUid = i => { const p = D.pages[i]; return (p && p.isNew && p.uid) ? p.uid : null; };

/* ---- New page: ＋ at the end of the page column; right-click = Blank / Copy / Copy with clip content ---- */
function teAddPage(mode, srcIdx){
  mode = mode || E.pageMode || "blank";
  const si = (srcIdx==null) ? cur : srcIdx, src = D.pages[si];
  const copyItems = (mode!="blank" && src) ? (src.items||[]) : [];
  commit(()=>{
    const n = D.pages.length, uid = "pg"+(++_tePgN), cols = src&&src.cols || 13, rows = src&&src.rows || 7;
    D.pages.push({n:n+1, name:"Page "+(n+1), icon:"P", profile:src?src.profile:"— (no profile switch: previous profile stays active)",
      cols:cols, rows:rows, items:[], isNew:true, uid:uid, copiedFrom:mode=="blank"?null:(src?src.name:null)});
    BASE.push([]); DIMS.push([cols,rows]);
    E.newPages.push({uid:uid, name:"Page "+(n+1), rows:rows, cols:cols});
    copyItems.forEach(it=>E.added.push(Object.assign({}, it, {
      uid:"np"+(E.next++), isNew:true, id:null, page:D.pages.length-1, from:it.id||null,
      src:"copy of \""+(it.label||"widget")+"\" on "+src.name, gestures:[], midi:[], flags:[],
      notes:["Copied from "+src.name+"; gets its real ID at Push."]})));
    E.pageMode = mode;
  });
  show(D.pages.length-1);
  const extra = mode=="blank" ? "Blank page" : PAGE_MODE_NAME[mode]+" — "+copyItems.length+" widget(s) copied";
  toast("New page \""+D.pages[D.pages.length-1].name+"\"", extra+" · written when you save");
}
function tePageModeMenu(e){ mxMenu(e, "New page — how?", [
  ["Blank page", ()=>{ E.pageMode="blank"; teAddPage("blank"); }],
  ["Duplicate this page", ()=>{ E.pageMode="copy"; teAddPage("copy"); }],
  ["Copy with clip content", ()=>{ E.pageMode="content"; teAddPage("content"); }],
  "-", ["Audio is not copied", null, "h"]
]); }
function tePageMenu(i, e){
  const p = D.pages[i]; if (!p) return;
  const items = [];
  // 2026-11-21: Rename works on existing pages too. A new page keeps its name in E.newPages (written via create);
  // an existing page stages edits[sid] = {label: newName} -> Scene.title, counted by the Push dialog through layoutEdits().
  items.push(["Rename…", ()=>{ const v=prompt("Page name", p.name); if (v && v.trim()) commit(()=>{
    const nm=v.trim(); p.name=nm; p.icon=Array.from(nm).slice(0,2).join("")||String(i+1);
    if (p.isNew){ const np=E.newPages.find(x=>x.uid===p.uid); if (np) np.name=nm; }
    else if (p.sid!=null) setEdit(p.sid, {label:nm}); }); }]);
  items.push(["Duplicate this page", ()=>teAddPage("copy", i)]);
  items.push("-", ["＋ New clip on this page", ()=>{ const gid=defaultClipColour();
    if (!gid) return newColourUI({alsoClip:true, quiet:true, afterCreate:id=>teAddClipOn(id, i)}); teAddClipOn(gid, i); }]);
  mxMenu(e, "Page \""+p.name+"\"", items);
}
function teRenderPageBar(){
  const pb = document.getElementById("pagebar"); if (!pb) return;
  pb.innerHTML = "";
  (typeof tePgOrder=="function" ? tePgOrder() : D.pages.map((p,i)=>i)).forEach(i=>{ const p = D.pages[i];
    const b = document.createElement("button"); b.innerHTML = (p.icon||ICON[i]||(i+1))+"<i></i>";
    b.title = p.name; b.dataset.pg = i; b.onclick = ()=>show(i);
    b.oncontextmenu = e=>{ e.preventDefault(); tePageMenu(i,e); }; pb.appendChild(b);
  });
  const add = document.createElement("button"); add.id = "pgadd"; add.className = "teadd"; add.textContent = "＋";
  add.title = "New page — click = "+PAGE_MODE_NAME[E.pageMode]+". Right-click = choose how.";
  add.onclick = ()=>teAddPage(E.pageMode); add.oncontextmenu = e=>{ e.preventDefault(); tePageModeMenu(e); }; pb.appendChild(add);
  const ca = document.createElement("button"); ca.id = "clipadd"; ca.className = "teadd"; ca.textContent = "◯＋";
  ca.title = "New clip — click = current color on this page, right-click = choose the color.";
  ca.onclick = ()=>teClipAdd(); ca.oncontextmenu = e=>{ e.preventDefault(); teClipMenu(e); }; pb.appendChild(ca);
  if (typeof clipAddUI=="function") clipAddUI();
}
const _teShow0 = show;
show = function(i){ teRenderPageBar(); _teShow0(i); };

/* ---- New colour: name required, Loopy's most distinct hue, "＋ New colour" in the mixer palette ---- */
function teNextColourName(){ const used = mxColours().map(c=>String(mo(c).name));
  let k = mxColours().length+1; while (used.indexOf("Color "+k)>=0 || used.indexOf("Colour "+k)>=0) k++; return "Color "+k; }
function newColourUI(opts){
  opts = opts || {};
  const sug = nextLoopyColour(), sys = teNextColourName();
  const NC = {color:sug, move:(opts.moveClips && opts.moveClips.length)?opts.moveClips:null, alsoClip:!!opts.alsoClip};
  const B = document.getElementById("mbox"); B.className = "box";
  const pal = paletteOrder().map(c=>{ const o=mo(c); return `<button class="psw" data-ncp="${esc(o.color)}" title="${esc(o.name)}"><i style="background:${o.color}"></i><span></span></button>`; }).join("");
  B.innerHTML = `<h2>🎨 New color</h2>
    <div class="hint">A color group is one mixer channel for its clips (fader, effects, sends). <b>Loopy names color groups descriptively</b> — give this one a real name (e.g. “Keys Lead”, “Drums”, “Vox”).</div>
    <div class="k">Name (required)</div>
    <input type="text" id="ncname" value="" placeholder="e.g. Keys Lead, Drums, Vox…" style="width:100%">
    <div id="ncwarn" class="frnarrow" style="display:none">⚠ A color needs a name.</div>
    <div class="k">Color (suggested by Loopy's “most distinct hue” rule)</div>
    <div class="colrow"><input type="color" id="nccol" value="${sug}"><span class="hint" id="nchex">${sug} · Loopy's most distinct hue for this project</span></div>
    <div class="k">Or pick from the palette (sorted by hue like Loopy)</div>
    <div class="sw big" id="ncpal">${pal}<button class="psw add" id="ncnewhue" title="Loopy's most distinct hue for this project"><i style="background:${sug};border:0"></i><span>auto</span></button></div>
    <div class="k">Also…</div>
    ${NC.move?`<label class="pitem" style="color:#ddd"><input type="checkbox" id="ncmove" checked> Put the ${NC.move.length} selected clip(s) into this new color</label>`:""}
    <label class="pitem" style="color:#ddd"><input type="checkbox" id="ncclip" ${NC.alsoClip?"checked":""}> ＋ Add a clip of this color on ${esc(D.pages[cur].name)}</label>
    <div class="row"><button class="tb" id="ncclose">Cancel</button><button class="tb primary" id="ncgo">Create color</button></div>`;
  document.getElementById("modal").style.display = "flex";
  const nameI = document.getElementById("ncname"), colI = document.getElementById("nccol");
  const refresh = ()=>{ NC.color = colI.value;
    document.getElementById("nchex").textContent = NC.color + (NC.color.toLowerCase()===sug.toLowerCase() ? " · Loopy's most distinct hue" : ""); };
  colI.oninput = refresh;
  B.querySelectorAll("[data-ncp]").forEach(b=>b.onclick=()=>{ colI.value=b.dataset.ncp; refresh(); });
  document.getElementById("ncnewhue").onclick = ()=>{ colI.value=sug; refresh(); };
  const mv = document.getElementById("ncmove"); if (mv) mv.onchange = ()=>{ NC.move = mv.checked ? (NC.move||[]) : []; };
  const cl = document.getElementById("ncclip"); if (cl) cl.onchange = ()=>{ NC.alsoClip = cl.checked; };
  document.getElementById("ncclose").onclick = closeModal;
  document.getElementById("ncgo").onclick = ()=>{
    const nm = nameI.value.trim();
    if (!nm){ const w=document.getElementById("ncwarn"); w.style.display=""; w.scrollIntoView({block:"nearest"}); nameI.focus(); return; }
    if (mxColours().some(c=>String(mo(c).name)===nm) && !confirm('A color named "'+nm+'" already exists. Create another?')) return;
    const uid = "col"+(++_teColN);
    commit(()=>E.newColours.push({uid:uid, name:nm, color:NC.color}));
    if (NC.move) commit(()=>NC.move.forEach(t=>setEdit(t.uid, {gid:uid, group:nm})));
    if (NC.alsoClip) teAddClipOn(uid, cur, true);
    closeModal(); if (opts.afterCreate) opts.afterCreate(uid);
    toast("New color "+nm, (NC.move?NC.move.length+" clip(s) moved into it. ":"")+(NC.alsoClip?"A clip was added on "+D.pages[cur].name+". ":"")+"Ctrl+Z = undo.");
  };
  setTimeout(()=>nameI.focus(), 30);
}

/* ---- New clip: ＋ in the page column, click = current colour, right-click = choose / new colour ---- */
function defaultClipColour(){ const t = itemsOf(cur).find(i=>i.kind=="track"); if (t && trackGid(t)) return trackGid(t);
  return paletteOrder()[0] || null; }
function teAddClipOn(gid, pi, quiet){
  pi = (pi==null) ? cur : pi; const g = mo(gid); if (!g) return null;
  const ex = tracksOfColour(gid)[0], [mx,my] = DIMS[pi]||[13,7], w = ex?ex.frame[2]:1, h = ex?ex.frame[3]:1;
  const near = itemsOf(pi).find(i=>i.kind=="track" && trackGid(i)==gid);
  const [nx,ny] = freeSpot(near?near.frame[0]:0, near?near.frame[1]:0, w, h, mx, my), nid = "new"+(E.next++);
  commit(()=>E.added.push({uid:nid, page:pi, isNew:true, from:null, src:"new clip of color "+g.name,
    kind:"track", label:g.name, group:g.name, gid:gid, color:g.color, frame:[nx,ny,w,h],
    content:"new, empty", filled:false, midiclip:false, loop:true, gestures:[], midi:[], flags:[],
    pageUid: tePageUid(pi) || undefined,
    notes:["New clip (track) of color "+g.name+", made in the editor. Gets its real ID at Push."]}));
  if (!quiet) toast("Clip added on "+D.pages[pi].name, "Color "+g.name+" · at x "+fmt(nx)+" y "+fmt(ny)+" · Ctrl+Z = undo");
  return nid;
}
function clipAddUI(){ const b = document.getElementById("clipadd"); if (!b) return;
  const gid = E.clipColour && mo(E.clipColour) ? E.clipColour : defaultClipColour(), g = gid && mo(gid);
  b.title = "New clip — click = a clip of "+(g?mxName(gid)+" (the current color)":"the current color")+". Right-click = choose the color.";
  if (g){ b.style.borderColor = mo(gid).color; b.style.color = mo(gid).color; }
  else { b.style.borderColor = "#444"; b.style.color = "#aaa"; }
}
function teClipMenu(e){
  const curg = E.clipColour && mo(E.clipColour) ? E.clipColour : defaultClipColour();
  const items = [["New clip — which color? (on "+D.pages[cur].name+")", null, "h"]];
  paletteOrder().forEach(c=>items.push([(c==curg?"✓ ":"　 ")+mxName(c), ()=>{ E.clipColour=c; teAddClipOn(c,cur); }]));
  items.push("-", ["＋ New color and clip…", ()=>newColourUI({alsoClip:true, quiet:true, afterCreate:id=>{ E.clipColour=id; teAddClipOn(id,cur,true); }})]);
  mxMenu(e, "New clip", items);
}
function teClipAdd(){ const gid = E.clipColour && mo(E.clipColour) ? E.clipColour : defaultClipColour();
  if (!gid) return toast("No color yet", "Create a color first: Mixer → ＋ New color… (or ＋ New color and clip).");
  E.clipColour = gid; teAddClipOn(gid, cur); }

/* ---- object palette (v06.5/v06.9 design, grounded in Loopy manual §10): clips + widgets ---- */
const PAL_GROUPS = [
  {g:"Clips", items:[
    {id:"clip-audio-loop", ic:"◯", t:"Loop", n:"Audio loop", clip:1, midi:0, loop:1, w:1, h:1},
    {id:"clip-audio-shot", ic:"▢", t:"1-shot", n:"Audio one-shot", clip:1, midi:0, loop:0, w:1, h:1},
    {id:"clip-midi-loop", ic:"◌", t:"MIDI loop", n:"MIDI loop", clip:1, midi:1, loop:1, w:1, h:1},
    {id:"clip-midi-shot", ic:"▫", t:"MIDI 1-sh", n:"MIDI one-shot", clip:1, midi:1, loop:0, w:1, h:1}
  ]},
  {g:"Widgets", items:[
    {id:"w-button", ic:"▣", t:"Button", n:"Button", kind:"button", w:1, h:1},
    {id:"w-slider", ic:"▭", t:"Fader", n:"Slider — horizontal or vertical, whichever way it is longer", kind:"slider", w:1, h:1, style:"fader"},
    {id:"w-dial", ic:"◐", t:"Dial", n:"Dial — right-click for Dial / Rotary encoder", kind:"slider", w:1, h:1, style:"dial",
      variants:[{n:"Dial", style:"dial"}, {n:"Rotary encoder", style:"dial", rotary:1}]},
    {id:"w-grid", ic:"▦", t:"Grid", n:"Clip slicer / Button grid / Radio buttons (right-click)", kind:"buttongrid", w:2, h:1,
      variants:[{n:"Clip slicer", kind:"clipslicer", w:2, h:2}, {n:"Button grid", kind:"buttongrid", w:2, h:1}, {n:"Radio buttons", kind:"buttongrid", w:2, h:1}]},
    {id:"w-xy", ic:"✛", t:"X-Y", n:"X-Y pad", kind:"xypad", w:2, h:2},
    {id:"w-stepped", ic:"◔", t:"Stepped", n:"Stepped dial", kind:"steppeddial", w:1, h:1},
    {id:"w-label", ic:"T", t:"Label", n:"Label", kind:"text", w:2, h:0.5}
  ]}
];
const PAL_ALL = PAL_GROUPS.reduce((a,g)=>a.concat(g.items), []);
function palSpot(w,h){
  const [mx,my] = DIMS[cur] || [1,1];
  const others = itemsOf(cur).filter(o=>o.kind!=="text").map(o=>o.frame);
  const free = (a,b)=>a>=0 && b>=0 && !others.some(([ox,oy,ow,oh])=>a<ox+ow-1e-6 && a+w>ox+1e-6 && b<oy+oh-1e-6 && b+h>oy+1e-6);
  const c = (E.palCursor && E.palCursor.page===cur) ? E.palCursor : {x:0, y:my, limit:Math.max(mx,w)};
  const limit = Math.max(c.limit||mx, w); let x=c.x, y=c.y;
  for (let g=0; g<600; g++){
    if (x+w > limit+1e-6){ x=0; y+=SNAP; }
    if (free(x,y)) return [x,y,x+w,y,limit];
    x+=SNAP;
  }
  return [0,y,w,y,limit];
}
function palMenu(spec, e){
  if (!spec.variants || spec.variants.length<2)
    return mxMenu(e, spec.n||spec.t, [["Click the entry to add it to the current page", null, "h"], [spec.n||spec.t, ()=>teAddPaletteObject(spec)]]);
  mxMenu(e, "Add "+spec.t+" — which kind?", spec.variants.map(v=>[v.n, ()=>teAddPaletteObject(spec, v)]));
}
function teAddPaletteObject(spec, variant){
  const s = Object.assign({}, spec, variant||{});
  if (mode!="setup") setMode("setup");
  const [nx,ny,cnx,cny,clim] = palSpot(s.w,s.h), nid = "new"+(E.next++);
  if (s.clip){
    const gid = (E.clipColour && mo(E.clipColour)) ? E.clipColour : defaultClipColour();
    if (!gid) return toast("No color yet", "Create a color first: Mixer → ＋ New color…");
    E.clipColour = gid; const g = mo(gid)||{}, kind = s.loop?"loop":"one-shot", aud = s.midi?"MIDI":"audio";
    commit(()=>{ E.added.push({uid:nid, page:cur, isNew:true, from:null, src:"new "+aud+" "+kind+" clip",
      kind:"track", label:g.name||"clip", group:g.name, gid:gid, color:g.color, frame:[nx,ny,s.w,s.h],
      content:aud+" "+kind+", empty", midiclip:!!s.midi, loop:!!s.loop, filled:false, gestures:[], midi:[], flags:[],
      pageUid: tePageUid(cur) || undefined,
      notes:["New "+aud+" "+kind+" clip of color "+(g.name||"?")+", made in the editor. Gets its real ID at Push."]});
      E.palCursor = {page:cur, x:cnx, y:cny, limit:clim}; });
    toast("New "+aud+" "+kind+" clip", "Color "+(g.name||"?")+" · x "+fmt(nx)+" y "+fmt(ny)+" · empty (its audio is never created)"+(tePageUid(cur)?" · ⚠ new page: clip is written in this same Push":""));
    return;
  }
  commit(()=>{ E.added.push({uid:nid, page:cur, isNew:true, from:null, src:"new "+(s.n||s.t),
    kind:s.kind, label:"", color:"#888888", frame:[nx,ny,s.w,s.h], content:"new, empty", filled:false,
    style:s.style, rotary:s.rotary, count:s.count, gestures:[], midi:[], flags:[], on:false,
    pageUid: tePageUid(cur) || undefined,
    notes:["New "+(s.n||s.t)+", made in the editor. Gets its real ID at Push."]});
    E.palCursor = {page:cur, x:cnx, y:cny, limit:clim}; });
  sel = new Set([nid]);
  toast("New "+(s.n||s.t), "x "+fmt(nx)+" y "+fmt(ny)+" · "+fmt(s.w)+"×"+fmt(s.h)+" · Ctrl+Z = undo");
}
function renderPalette(){
  const p = document.getElementById("pal"); if (!p) return;
  let h = "";
  PAL_GROUPS.forEach(gr=>{ h += '<div class="palg">'+esc(gr.g)+'</div>';
    gr.items.forEach(it=>{ h += '<button class="palb" data-pal="'+it.id+'" title="'+esc(it.n||it.t)+'&#10;Click = add to the current page.&#10;Right-click = choose a variant.&#10;Real IDs when you save."><b>'+esc(it.ic)+'</b><span>'+esc(it.t)+'</span></button>'; }); });
  p.innerHTML = h;
  p.onclick = ev=>{ const b=ev.target.closest("[data-pal]"); if (!b) return; const spec=PAL_ALL.find(x=>x.id===b.dataset.pal); if (spec) teAddPaletteObject(spec); };
  p.oncontextmenu = ev=>{ const b=ev.target.closest("[data-pal]"); if (!b) return; ev.preventDefault(); const spec=PAL_ALL.find(x=>x.id===b.dataset.pal); if (spec) palMenu(spec, ev); };
}

/* ---- the three mixer "new colour" entry points now open the naming dialog ---- */
bindPalette = function(tracks){ const P = document.getElementById("pbody"); if (!P || !P.querySelector(".pal")) return;
  P.querySelectorAll("[data-pal]").forEach(b=>b.onclick=()=>{ const gid=b.dataset.pal; palActive=gid;
    const move=tracks.filter(t=>trackGid(t)!=gid); if (move.length) commit(()=>move.forEach(t=>setEdit(t.uid,{gid,group:mxName(gid)}))); else renderPanel();
    if (move.length) toast(move.length+" clip(s) → color \""+mxName(gid)+"\"", "Ctrl+Z = undo"); });
  P.querySelector("#paladd").onclick = ()=>newColourUI({moveClips:tracks, afterCreate:id=>{ palActive=id; renderPanel(); }});
  P.querySelector("#palname").onchange = e=>{ const v=e.target.value.trim(); if (v) mxSet(palActive,{name:v}); };
  P.querySelector("#palcol").onchange = e=>mxSet(palActive,{color:e.target.value});
  P.querySelector("#fgrpmx").onclick = e=>{ e.preventDefault(); mxSelect(palActive); };
};
teRenderPageBar();
renderPalette();
clipAddUI();
'''
# the base template's final marker lost its ">" in an older patch; anchor on the short form
rep('\n</script>\n</body', NEW_OBJECTS_JS + '\n</script>\n</body')

# ---- D2 (2026-11-21): Tutorial widget, delete empty colours, visibility toggle, no level bars -------
# All page changes are patches here; page/editor_core.template.html is regenerated, never hand-edited.
# 1) level animation GONE (Samuel: "Levels can be dropped entirely"). Balance / fader / M+S stay.
rep('/* rows share the free height (weights); a collapsed row/Levels gives its space to the others */',
    '/* rows share the free height (weights); a collapsed row gives its space to the others */')
rep('.meter{width:5px;background:#111;border-radius:2px;position:relative;overflow:hidden}\n', '')
rep('.meter i{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(to top,#2adf4a 70%,#ffd21a 88%,#ff3b3b);transition:height .12s}\n', '')
rep('.r_lvlc{flex:0 0 14px !important;height:14px;cursor:pointer}\n', '')
rep('const lvlOff = ()=>!!mxRowColl.lvl && !mxSimple;\n', '')
rep('${lvlOff()?`<div class="rh_ r_lvlc coll" data-rowtog="lvl" title="Click: show balance, faders, mute/solo">▸ Levels</div>`:`<div class="rh_ r_bal" data-rowtog="lvl" title="Click: hide balance, faders and mute/solo">▾ Levels</div><div class="rh_ r_fad"></div><div class="rh_ r_ms"></div>`}',
    '<div class="rh_ r_bal">Balance</div><div class="rh_ r_fad">Fader</div><div class="rh_ r_ms">M/S</div>')
rep('  if (lvlOff()) return h + `<div class="cell r_lvlc coll" data-row="lvl" title="Levels hidden · click to show"></div></div>`;\n', '')
rep('<div class="meter"><i></i></div>', '')
rep('  setInterval(()=>{ if (!mxOpen) return; document.querySelectorAll("#mxstrips .strip").forEach(s=>{ const o=mo(s.dataset.strip), i=s.querySelector(".meter i"); if (!o||!i) return;\n'
    '    const lvl = (playing && !o.muted && o.gain>0) ? Math.min(1, gainToPos(o.gain)*(0.55+Math.random()*0.4)) : 0; i.style.height = lvl*100+"%"; }); }, 140);\n', '')

# 2) Tutorial ("i") widget: CSS, editor renderer, name, object palette + Add-widget menu, text in payload
TUTORIAL_CSS = r'''.tutorial{border:2px solid var(--c);border-radius:10px;background:#050505;display:flex;flex-direction:row;align-items:flex-start;gap:6px;padding:6px;text-align:left;overflow:hidden}
.tutorial .ti{flex:0 0 auto;width:1.6em;height:1.6em;line-height:1.5em;text-align:center;border:2px solid var(--c);border-radius:50%;background:color-mix(in srgb,var(--c) 22%,#000);font-weight:700;font-style:italic}
.tutorial .tt{flex:1;min-width:0;color:#ddd}
.tutorial .tt b{display:block;font-size:1.1em;color:#fff}
.tutorial .tt span{display:block;font-size:.9em;overflow:hidden}
'''
rep('.slicer i{border:2px solid #555;border-radius:999px;background:#0a0a0a}\n',
    '.slicer i{border:2px solid #555;border-radius:999px;background:#0a0a0a}\n' + TUTORIAL_CSS)
rep('text:"Text",track:"Track / clip"};', 'text:"Text",tutorial:"Info",track:"Track / clip"};')
rep('  el.classList.add("text"); el.textContent = it.label;\n}', r'''  if (k=="tutorial"){
    el.classList.add("tutorial");
    el.innerHTML = '<div class="ti">i</div><div class="tt"><b>'+esc(it.label||"Note")+'</b><span>'+esc(it.text||"").replace(/\n/g,"<br>")+'</span></div>';
    return;
  }
  el.classList.add("text"); el.textContent = it.label;
}''')
rep('{n:"Text",kind:"text",size:[2,0.5],x:{}}];',
    '{n:"Text",kind:"text",size:[2,0.5],x:{}}, {n:"Info",kind:"tutorial",size:[2,2],x:{text:"Notes"}}];')
rep('    {id:"w-label", ic:"T", t:"Label", n:"Label", kind:"text", w:2, h:0.5}',
    '    {id:"w-label", ic:"T", t:"Label", n:"Label", kind:"text", w:2, h:0.5},\n'
    '    {id:"w-tutorial", ic:"ⓘ", t:"Info", n:"Info — shows its text when tapped", kind:"tutorial", w:2, h:2, text:"Notes"}')
rep('style:s.style, rotary:s.rotary, count:s.count, gestures:[], midi:[], flags:[], on:false,',
    'style:s.style, rotary:s.rotary, count:s.count, text:s.text, gestures:[], midi:[], flags:[], on:false,')
rep('["options","titles","count","style"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });',
    '["options","titles","count","style","text"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });')

# 2b) RotaryEncoderWidget (2026-11-22, same route as the Tutorial widget): real row #139 in the base,
# keys color + frame. It is drawn as a knob - the renderer already used for a Loopy dial - so it needs
# no new CSS. Discovered here as WIDGET_TYPES["RotaryEncoderWidget"] = "rotaryencoder" (lp_core.py).
rep('if (k=="slider" || k=="steppeddial"){', 'if (k=="slider" || k=="steppeddial" || k=="rotaryencoder"){')
rep('const ratio = pw/ph, isKnob = k=="steppeddial" || (it.style ? it.style=="dial" : (ratio>0.7 && ratio<1.45));',
    'const ratio = pw/ph, isKnob = k=="rotaryencoder" || k=="steppeddial" || (it.style ? it.style=="dial" : (ratio>0.7 && ratio<1.45));')
rep('if (state[key]===undefined) state[key] = k=="steppeddial" ? (it.index||0)/(steps0-1) : (it.value ?? 0.5);',
    'if (state[key]===undefined) state[key] = k=="steppeddial" ? (it.index||0)/(steps0-1) : (k=="rotaryencoder" ? 0.5 : (it.value ?? 0.5));')
rep('text:"Text",tutorial:"Info",track:"Track / clip"};',
    'text:"Text",tutorial:"Info",rotaryencoder:"Rotary encoder",track:"Track / clip"};')
rep('{n:"Text",kind:"text",size:[2,0.5],x:{}}, {n:"Info",kind:"tutorial",size:[2,2],x:{text:"Notes"}}];',
    '{n:"Text",kind:"text",size:[2,0.5],x:{}}, {n:"Info",kind:"tutorial",size:[2,2],x:{text:"Notes"}}, '
    '{n:"Rotary encoder",kind:"rotaryencoder",size:[0.5,0.5],x:{}}];')
rep('    {id:"w-tutorial", ic:"ⓘ", t:"Info", n:"Info — shows its text when tapped", kind:"tutorial", w:2, h:2, text:"Notes"}',
    '    {id:"w-tutorial", ic:"ⓘ", t:"Info", n:"Info — shows its text when tapped", kind:"tutorial", w:2, h:2, text:"Notes"},\n'
    '    {id:"w-rotary", ic:"◎", t:"Rotary", n:"Rotary encoder — a knob (real Loopy widget type)", kind:"rotaryencoder", w:0.5, h:0.5}')

# 3) visibility: make_mixer_js omits `hidden` on Effect rows, so seed it from LP_DATA (read from the file)
rep('const MX = window.LP_MIXER, MO = MX.objects;', r'''const MX = window.LP_MIXER, MO = MX.objects;
/* 2026-11-21: `hidden` is exposed on input / MIDI strips by make_mixer_js but not on Effects. Seed it
   from the same .lpproj via window.LP_DATA.mixerHidden so the right-click toggle shows the real value. */
const MIXER_HIDDEN = (window.LP_DATA && window.LP_DATA.mixerHidden) || {};
Object.keys(MIXER_HIDDEN).forEach(i=>{ if (MO[i]) MO[i].hidden = MIXER_HIDDEN[i]; });''')
rep('  HardwareAudioSource:["gain","balance","muted","solo","name","pre","post"],',
    '  HardwareAudioSource:["gain","balance","muted","solo","name","pre","post","hidden","monitor","inputGain"],')
rep('  PluginAudioSource:["gain","balance","muted","solo","pre","post"],',
    '  PluginAudioSource:["gain","balance","muted","solo","pre","post","hidden","monitor"],')
rep('  KeyboardMIDISource:["gain","muted","solo"],', '  KeyboardMIDISource:["gain","muted","solo","hidden"],')
rep('  CoreMIDISource:["gain","muted","solo","name"],', '  CoreMIDISource:["gain","muted","solo","name","hidden"],')
rep('  PluginMIDISource:["gain","muted","solo"],', '  PluginMIDISource:["gain","muted","solo","hidden"],')
rep('  GroupMIDISource:["gain","muted","solo"],', '  GroupMIDISource:["gain","muted","solo","hidden"],')
rep('  Effect:["on","blobFrom","dropResource"]};', '  Effect:["on","hidden","blobFrom","dropResource"]};')
rep('  PluginAudioSource:["gain","balance","muted","solo","pre","post","hidden","monitor"],',
    '  PluginAudioSource:["gain","balance","muted","solo","pre","post","hidden","monitor","blobFrom"],')   # Find & replace: swap the instrument itself
rep('  PluginMIDISource:["gain","muted","solo","hidden"],', '  PluginMIDISource:["gain","muted","solo","hidden","blobFrom"],')
rep('MXKEY.blobFrom = "plugin";   // 06.2 slice 3: a plugin swap is its own operation, never a raw field patch',
    'MXKEY.blobFrom = "plugin";   // 06.2 slice 3: a plugin swap is its own operation, never a raw field patch\n'
    'MXKEY.hidden = "hidden";      // 2026-11-21: Show / Hide button in layout')
# Find & replace: a strip's plugin replaced by a library entry travels as {lib}; name / comp / module are only what the views read
rep('"pre","post","hidden","monitor","blobFrom"],', '"pre","post","hidden","monitor","blobFrom","lib","inputGain"],')
rep('  PluginMIDISource:["gain","muted","solo","hidden","blobFrom"],', '  PluginMIDISource:["gain","muted","solo","hidden","blobFrom","lib"],')
rep('  Effect:["on","hidden","blobFrom","dropResource"]};', '  Effect:["on","hidden","blobFrom","dropResource","lib"]};')
rep('for (const k in p){ if (imp[k]) continue; if (ok.indexOf(k)<0)', 'for (const k in p){ const own = k === "name" && p.module !== undefined && p.name !== p.module;   // renamed after a library swap: the typed title is written\n    if (imp[k] || (p.lib && !own && MX_LIB_VIEW.indexOf(k)>=0)) continue; if (ok.indexOf(k)<0)')
rep('function mxPatchPayload(id, A){', 'const MX_LIB_VIEW = ["name","comp","module","params","builtin"];\nfunction mxPatchPayload(id, A){')
rep('  if (k=="blobFrom") return esc(mxName(v));',
    '  if (k=="blobFrom") return esc(mxName(v));\n  if (k=="hidden") return v?"hidden":"shown";')
# a new effect row is invisible in Loopy's layout by default (all four create paths)
rep('builtin: !!spec.builtin, on:true, params:{}});', 'builtin: !!spec.builtin, hidden:true, on:true, params:{}});')
rep('builtin:f.builtin, on:f.on, params:Object.assign({}, f.params), copyOf:fid}',
    'builtin:f.builtin, hidden:true, on:f.on, params:Object.assign({}, f.params), copyOf:fid}')
rep('builtin:!!spec.builtin, on:true, params:{}});', 'builtin:!!spec.builtin, hidden:true, on:true, params:{}});')
rep('builtin:f.builtin, on:f.on, params:Object.assign({}, f.params), copyOf:p.id}',
    'builtin:f.builtin, hidden:true, on:f.on, params:Object.assign({}, f.params), copyOf:p.id}')

# 4) delete an empty colour / toggle visibility - mixer right-click entries
rep('  if (o.t=="Group") items.push(["＋ Add a clip of this color on "+D.pages[cur].name, ()=>teAddClipOn(id,cur)]);', r'''  if (o.t=="Group") items.push(["＋ Add a clip of this color on "+D.pages[cur].name, ()=>teAddClipOn(id,cur)]);
  if (o.t=="Group" && !isNewMx(id)) items.push(["🗑 Delete color…", ()=>teDeleteColour(id)]);
  if (["PluginAudioSource","HardwareAudioSource","KeyboardMIDISource","CoreMIDISource","PluginMIDISource","GroupMIDISource"].includes(o.t))
    items.push([(o.hidden?"Show":"Hide")+" button in layout",
      ()=>mxSet(id,{hidden:!o.hidden},[(o.hidden?"Show":"Hide")+" button for "+mxName(id)])]);''')
rep('mxMenu(e, fxName(fid)+fxLetter(fid)+" on "+mxName(strip), [[f.on?"Turn off":"Turn on", ()=>mxSet(fid,{on:!f.on})],', r'''mxMenu(e, fxName(fid)+fxLetter(fid)+" on "+mxName(strip), [[f.on?"Turn off":"Turn on", ()=>mxSet(fid,{on:!f.on})],
    [(f.hidden?"Show":"Hide")+" button in layout",
      ()=>mxSet(fid,{hidden:!f.hidden},[(f.hidden?"Show":"Hide")+" button for "+fxName(fid)])],''')

# state, Changes list, revert, payload and Apply/Push counters for deleted colours
rep('palCursor:null};', 'palCursor:null, deletedGroups:[]};')
rep('hwd:{},mx:{p:{},add:{},del:{},order:null,nid:(E.mx||{}).nid||1}};',
    'hwd:{},deletedGroups:[],mx:{p:{},add:{},del:{},order:null,nid:(E.mx||{}).nid||1}};')
rep('function changes(){\n  const out = [];\n  (E.newPages||[])', r'''function changes(){
  const out = [];
  (E.deletedGroups||[]).forEach(g=>{ const spec = (g && typeof g=="object") ? g : {mode:"empty"}, gid = spec.id;
    const nm = MO[gid] ? mxName(gid) : "?";
    const how = spec.mode=="delete" ? "delete all its clips too" : spec.mode=="move" ? "move its clips to "+(MO[spec.to] ? mxName(spec.to) : "another color") : "empty color";
    out.push({uid:"__dg"+gid, page:99, cls:"del", t:"Delete color \""+nm+"\"",
      s:how}); });
  (E.newPages||[])''')
rep('return c.rev=="hw" ? hwRevert(c.uid) : c.rev=="mx" ? mxRevert(c.uid) : c.rev=="act" ? commit(()=>{ delete E.actions[c.uid]; }) : revertUid(c.uid);',
    'return String(c.uid).indexOf("__dg")===0 ? commit(()=>{ const g=String(c.uid).slice(4); '
    'E.deletedGroups=(E.deletedGroups||[]).filter(x=>String((x&&x.id)||x)!==g); }) : c.rev=="hw" ? hwRevert(c.uid) : '
    'c.rev=="mx" ? mxRevert(c.uid) : c.rev=="act" ? commit(()=>{ delete E.actions[c.uid]; }) : revertUid(c.uid);')
rep('const base = (x.order || MX.order).filter(id=>!isDelMx(id) && mo(id));',
    'const base = (x.order || MX.order).filter(id=>!isDelMx(id) && mo(id) && '
    '!(E.deletedGroups||[]).map(x=>String((x&&x.id)||x)).includes(String(id)) && !teMidiPartGone(id));')
rep('function mxOrder(){', '''/* the MIDI part of a deleted color goes with it; when the clips move to a color without one, it moves along (Python: mx_delete.plan) */
function teMidiPartGone(id){
  const o = MO[id], g = o && o.t=="GroupMIDISource" && (E.deletedGroups||[]).find(x=>String((x&&x.id)||x)===String(o.group)); if (!g) return false;
  return g.mode!="move" || Object.keys(MO).some(k=>MO[k].t=="GroupMIDISource" && String(MO[k].group)===String(g.to));
}
function mxOrder(){''')
rep('  return {edits, actions, added, deleted, create, refs, mixer: mixerPayload(), hw: hwPayload()};', r'''  const MP0 = mixerPayload() || {}, DG = (E.deletedGroups||[]).map(x => (x && typeof x=="object") ? x : String(x));
  if (DG.length) MP0.deletedGroups = DG;   // transport alias: the server forwards the known mixer keys only
  return {edits, actions, added, deleted, create, refs, deletedGroups: DG,
          mixer: Object.keys(MP0).length ? MP0 : null, hw: hwPayload()};''')
rep('N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW, C = changes(), nDr = draftCount();',
    'NDG = (E.deletedGroups||[]).length, N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW+NDG, C = changes(), nDr = draftCount();')
rep('${NNEW?` · <b>${NNEW}</b> new object(s) (page / color / clip)`:""}. ${C.length} change(s) in this session in total.</div>',
    '${NNEW?` · <b>${NNEW}</b> new object(s) (page / color / clip)`:""}${NDG?` · <b>${NDG}</b> color(s) deleted`:""}. ${C.length} change(s) in this session in total.</div>')

DELETE_JS = r'''
/* ---- 2026-11-22: colour delete with confirmation from the mixer right-click ---- */
function teDeleteColour(id){
  const o = mo(id); if (!o || o.t!="Group" || isNewMx(id)) return;
  const clips = mxRefs(id).clips||0;
  const others = mxColours().filter(c=>String(c)!==String(id) && !isNewMx(c));
  const B = document.getElementById("mbox"); B.className = "box";
  B.innerHTML = `<h2>🗑 Delete color ${esc(mxName(id))}</h2>
    <div class="hint">This color holds <b>${clips}</b> clip(s). Choose what happens to them.</div>
    <label class="pitem" style="color:#ddd"><input type="radio" name="dcmode" value="delete" checked> Delete all its clips too
</label>
    <label class="pitem" style="color:#ddd"><input type="radio" name="dcmode" value="move" ${others.length?"":"disabled"}> Move its clips to another color</label>
    <div class="k">Destination color</div>
    <select id="dcto" style="width:100%">${others.map(c=>`<option value="${c}">${esc(mxName(c))}</option>`).join("") || '<option value="">(no other color)</option>'}</select>
    <div id="iubox"></div>
    <div class="row"><button class="tb" id="dccancel">Cancel</button><button class="tb primary" id="dcgo">Delete color</button></div>`;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("dccancel").onclick = closeModal;
  document.getElementById("dcgo").onclick = ()=>{
    const mode = (document.querySelector('input[name="dcmode"]:checked')||{}).value || "delete";
    if (mode=="move" && !others.length) return;
    const spec = {id:String(id), mode};
    if (mode=="move"){ spec.to = String(document.getElementById("dcto").value); if (!spec.to) return; }
    commit(()=>{ E.deletedGroups = (E.deletedGroups||[]).filter(x=>String((x&&x.id)||x)!==String(id)); E.deletedGroups.push(spec); });
    closeModal();
    toast("Color deleted: "+mxName(id), (mode=="move" ? "Its clips move" : clips+" clip(s) deleted")+" · Ctrl+Z = undo");
  };
  iuEmbed(document.getElementById("dcgo"), ()=>{   // TE-123: who still uses the colour (and, with "Delete", its clips)
    const mode = (document.querySelector('input[name="dcmode"]:checked')||{}).value || "delete", spec = {id:String(id), mode};
    if (mode=="move") spec.to = String(document.getElementById("dcto").value||"");
    E.deletedGroups = (E.deletedGroups||[]).concat([spec]);
  }, [...document.querySelectorAll('input[name="dcmode"]'), document.getElementById("dcto")], S=>{
    const mode = (document.querySelector('input[name="dcmode"]:checked')||{}).value, to = String((document.getElementById("dcto")||{}).value||""), k = "o:"+id;
    if (mode=="move" && to && !S.ch.by[k]) S.ch.by[k] = {repl:"Group #"+to, pmap:{}};
  });
}
'''
rep('\n</script>\n</body', DELETE_JS + '\n</script>\n</body')

# 18_action_fix (2026-11-23): labelled action options were stored only in a.o, which the writer never reads
# (lp_push05.build_action uses a.p / a.x) -> edits were silently lost. Now an option writes into a.p when its
# catalog file_key is ONE clean key and the type is bool/number (and matches the value already in the file).
# Every other option is shown locked (🔒) with a pointer to the raw panel, which writes a.p directly.
rep('    const fk = (p.file_key||"").split(/[ (]/)[0], fv = a.p && (p.name in a.p ? a.p[p.name] : (fk && fk in a.p ? a.p[fk] : undefined));',
    '    const fk = optKey(p.file_key), fv = a.p && (p.name in a.p ? a.p[p.name] : (fk && fk in a.p ? a.p[fk] : undefined));\n'
    '    const wk = optWriteKey(p, a, fk), lock = wk ? "" : ` disabled title="This field is not written to the file (its file key is unclear). Edit the value under \'Raw values in the file\' below."`;')
rep('data-o="${esc(p.name)}"', 'data-o="${esc(p.name)}" data-fk="${esc(wk)}"${lock}', count=4)
rep('return `<div class="prow"><span title="${esc(p.desc||p.name)}">${esc(p.name)}${p.file_key?"":" ⓘ"}</span>${inp}</div>`;',
    'return `<div class="prow"><span title="${esc(p.desc||p.name)}">${esc(p.name)}${p.file_key?"":" ⓘ"}${wk?"":" 🔒"}</span>${inp}</div>`;')
rep('function manualOptions(a, r){',
    'function optKey(s){ s = (s||"").trim(); if (!s || /[\\/+\\[]/.test(s)) return ""; const k = s.split(" (")[0].trim();\n'
    '  return /^[A-Za-z][A-Za-z0-9 ]*$/.test(k) ? k : ""; }\n'
    'function optWriteKey(p, a, fk){ if (!fk || !/^(bool|number)$/.test(p.type)) return "";\n'
    '  const cur = a.p && a.p[fk]; if (cur!==undefined && typeof cur !== (p.type=="bool" ? "boolean" : "number")) return "";\n'
    '  return fk; }\n'
    'function manualOptions(a, r){')
rep('on("[data-o]","onchange", f=>upd(b=>{ const a=b.a[i]; a.o=a.o||{}; a.o[f.dataset.o] = f.dataset.ty=="b" ? f.checked : f.dataset.ty=="n" ? parseFloat(f.value) : f.value; }));',
    'on("[data-o]","onchange", f=>upd(b=>{ const a=b.a[i]; a.o=a.o||{}; const val = f.dataset.ty=="b" ? f.checked : f.dataset.ty=="n" ? parseFloat(f.value) : f.value;\n'
    '      a.o[f.dataset.o] = val; if (f.dataset.fk && !(typeof val=="number" && isNaN(val))){ a.p = a.p||{}; a.p[f.dataset.fk] = val; } }));')

# 21_controller_remap R2: read-only Controllers view, kept in its own files (lib\ctrl_view.*)
_lib = pathlib.Path(__file__).parent
rep('</style>', (_lib / 'ctrl_view.css').read_text(encoding='utf-8') + '</style>')
rep('\n</script>\n</body', '\n' + (_lib / 'obj_names.js').read_text(encoding='utf-8') + '\n</script>\n</body')   # v0.19 TE-94: teObjName / teNoNum (names, never object numbers)
rep('\n</script>\n</body', '\n' + (_lib / 'ctrl_view.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# 15_plugin_browser: the Plugins tab (lib\plugins_tab.*) + the mixer payload it needs:
# new effects travel INSIDE the strip slot-list patches (insert anywhere, shared, make independent),
# a library entry is {lib}, a copy {blobFrom}; an existing effect left on no strip is deleted (del);
# new AUv3 instrument / MIDI plugin strips go in `add`; a batch = one grouped Changes row.
rep('function mxNewRefs(){ // new effects that sit in a strip list as a plain append, + the strip patches they imply',
    'function mxNewRefs(){ return {refs:[], implied:{}}; } // 15_plugin_browser: new effects travel inside the slot-list patches\n'
    'function mxNewRefsOld(){ // (06.2 slice 2, no longer used) new effects as plain appends')
rep('''function mxAddPayload(){ // {add, refs} for the new effects that can be written''',
    '''function mxSrcOf(id){ // where a new effect's row comes from: {lib} | {blobFrom} | null (not writable)
  const x = E.mx||{}; let o = x.add&&x.add[id], n = 0;
  while (o && !o.lib && o.copyOf && x.add[o.copyOf] && n++<20) o = x.add[o.copyOf];   // a copy of a new one = the same source
  if (!o) return null;
  if (o.lib) return {lib:o.lib};
  const src = o.copyOf || mxBlobFrom(o.comp);
  if (src!==null && src!==undefined) return {blobFrom:String(src)};
  const key = mxLibKey(o.comp); return key ? {lib:key} : null;
}
function mxLibKey(comp){ // the plugin library's entry of this effect (a row Loopy wrote), or null
  const e = ((window.LP_PLUGINS||{}).entries||[]).find(e=>e.type=="fx" && e.stateOk && String(e.identifier||"").replace(/^built-in /,"")===comp); return e ? e.key : null;
}
// the built-in effects that can be written: the project has one, or the plugin library does
const mxBuiltins = ()=>MX.builtinEffects.filter(b=>!teArchived("fx", b.name) && (mxBlobFrom(b.name)!==null || mxLibKey(b.name)));
function mxAddPayload(){ // 15_plugin_browser: {add} = new effects that sit in a strip list + new instrument / MIDI plugin strips
  const x = E.mx||{}, add = {}, live = new Set(allFx());
  for (const id in (x.add||{})){ const o = x.add[id]; if (!o) continue;
    if (o.t=="Effect"){ if (!live.has(id)) continue; const s = mxSrcOf(id); if (!s) continue;
      add[id] = Object.assign({t:"Effect", on:o.on!==false}, o.hidden===false ? {hidden:false} : {}, s); }
    else if (o.t=="PluginAudioSource" && teInstSrc(o) && !isDelMx(id))
      add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, targets:(o.targets||[]).filter(g=>MO[g])};
    else if (o.t=="PluginMIDISource" && (o.lib || o.copyOf) && !isDelMx(id)){
      const d = (o.dest||[]).map(k=>x.add[k]).find(Boolean); if (!d) continue;
      if (d.group && !MO[d.group]) continue;
      add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, dest: d.group ? {kind:"group", target:d.group} : {kind:"plugin", target:d.targetId}}; }
  }
  return {add: add, refs: [], implied: {}};
}
function mxAddPayloadOld(){ // (06.2 slice 2, no longer used)''')
rep('''  for (const id in (x.del||{})){ const o = MO[id]; if (o && o.t=="Effect") del[id] = true; }
  for (const id in (x.p||{})){ const q = mxPatchPayload(id, A); if (q && Object.keys(q).length) p[id] = q; }''',
    '''  for (const id in (x.del||{})){ if (x.del[id] && teDelWritten(id)) del[id] = true; }   // TE-125: effects, strips
  teDelSends().forEach(sid=>{ del[sid] = true; });
  const live = new Set(allFx());   // 15_plugin_browser: an existing effect that is on no strip any more is deleted
  for (const id in MO) if (MO[id].t=="Effect" && (MO[id].owners||[]).length && !live.has(id)) del[id] = true;
  for (const id in (x.p||{})){ if (del[id]) continue; const q = mxPatchPayload(id, A); if (!q || !Object.keys(q).length) continue;
    ["pre","post"].forEach(w=>{ if (Array.isArray(q[w])) q[w] = q[w].filter(f=>MO[f] || A.add[f]); });   // a new effect that cannot be written stays out
    p[id] = q; }''')
rep('''  if (Object.keys(A.add).length){ out.add = A.add; out.refs = A.refs; }''',
    '''  if (Object.keys(A.add).length){ out.add = A.add; }''')
rep('''  if (c.uid=="__order") return !!MP.order;''',
    '''  if (c.uid=="__order") return !!MP.order;
  if (String(c.uid).indexOf("__b")===0) return (c.inner||[]).every(r=>mxWritten(r, MP, A));   // a grouped batch row
  if (c.cls=="new" && MP.add){ const o = ((E.mx||{}).add||{})[c.uid];   // a new MIDI plugin's destination is written with its strip
    if (o && String(o.t).endsWith("MIDIDestination")) return Object.keys(MP.add).some(k=>(((E.mx.add[k]||{}).dest)||[]).includes(c.uid)); }''')
rep('''    if (moved.length) out.push({uid:"__order", page:99, cls:"edit", rev:"mx", mx:true, t:"Strip order", s:"changed in "+[...new Set(moved.map(secOf))].map(k=>MXSEC[k]).join(", ")+" ("+moved.length+" strip(s) at a new place)"}); }
  return out;
}''',
    '''    if (moved.length) out.push({uid:"__order", page:99, cls:"edit", rev:"mx", mx:true, t:"Strip order", s:"changed in "+[...new Set(moved.map(secOf))].map(k=>MXSEC[k]).join(", ")+" ("+moved.length+" strip(s) at a new place)"}); }
  // 15_plugin_browser: the rows a Plugins-tab batch touched are shown as ONE grouped row (latest batch wins)
  const B = x.batches||[], taken = {}; B.forEach((b,bi)=>{ if (b) b.uids.forEach(u=>{ taken[u] = bi; }); });
  if (!Object.keys(taken).length) return out;
  const grp = {}, rest = [];
  out.forEach(r=>{ const bi = taken[r.uid]; if (bi===undefined) rest.push(r); else (grp[bi] = grp[bi]||[]).push(r); });
  Object.keys(grp).forEach(bi=>{ const rs = grp[bi];
    rest.push({uid:"__b"+bi, page:99, cls: rs.some(r=>r.cls=="new") ? "new" : rs.every(r=>r.cls=="del") ? "del" : "edit", rev:"mx", mx:true, strip:rs[0].strip, inner:rs,
      t:"🔌 "+esc(B[bi].label)+" ("+rs.length+" row"+(rs.length>1?"s":"")+")", s:rs.map(r=>r.t+(r.s?": "+r.s:"")).join(" · ")}); });
  return rest;
}''')
rep('''function mxRevert(uid){
  commit(()=>{ const x = mxE();''',
    '''function mxRevert(uid){
  if (String(uid).indexOf("__b")===0){ const bi = +String(uid).slice(3), b = ((E.mx||{}).batches||[])[bi]; if (!b) return;   // 15: a whole batch, one undo step
    commit(()=>{ b.uids.forEach(u=>mxRevertIn(u)); E.mx.batches[bi] = null; }); toast("Batch reverted", "Ctrl+Z = undo"); return; }
  commit(()=>mxRevertIn(uid));
  toast("Mixer change reverted", "Ctrl+Z = undo");
}
function mxRevertIn(uid){ { const x = mxE();''')
rep('''    delete x.p[uid]; });
  toast("Mixer change reverted", "Ctrl+Z = undo");
}''', '''    delete x.p[uid]; }
}''')
# TE-148: the Add menus offer no plugin that is in the Archive (teArchived, lib/plugins_tab.js)
rep('MX.auv3Effects.forEach(a=>items.push(["   "+a.name, ()=>go({', 'MX.auv3Effects.filter(a=>!teArchived("fx", a.comp)).forEach(a=>items.push(["   "+a.name, ()=>go({')
rep('MX.auv3Effects.forEach(a=>items.push(["   "+a.name, ()=>mxAddEffect(', 'MX.auv3Effects.filter(a=>!teArchived("fx", a.comp)).forEach(a=>items.push(["   "+a.name, ()=>mxAddEffect(')
rep('MX.auv3Instruments.map(([comp,name])', 'MX.auv3Instruments.filter(([comp])=>!teArchived("inst", comp)).map(([comp,name])')
rep('</style>', (_lib / 'plugins_tab.css').read_text(encoding='utf-8') + '</style>')
rep('\n</script>\n</body', '\n' + (_lib / 'plugins_tab.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- 23_save_points: iPad-saved projects (read-only, Save = Save as), save points dialog, archive version ----
rep(r'<b>Backup:</b> <code>${TE.backupDir}\\${TE.stem}.${stamp}.lpproj</code> (a full copy, before anything is written)',
    r'<b>Archive:</b> ${teBackupText(stamp)}', count=2)
# Samuel 2026-12-08: no _backups folder any more; only RELEASE templates get an archive copy
rep('(a timestamped backup is made first)', '(templates in RELEASE are archived first; other files get no copy)')
rep('<code>${TE.path}</code> · a timestamped backup is made first.</div>',
    '<code>${TE.path}</code> · ${TE.archive ? "archived first (one copy per version)" : "no copy is kept: only templates in a RELEASE folder are archived"}.</div>', count=2)
rep('\n</script>\n</body', '\n' + (_lib / 'save_points_ui.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- 24_ui_fixes: top bar wraps (every control reachable at 1366-1920 px) ----
rep('</style>', (_lib / 'topbar.css').read_text(encoding='utf-8-sig') +
    # TE-122: with Find & replace in the bar it still has to fit a 1366 px window: tighter spacing below 1500 px
    '@media (max-width:1680px){ #tbr2 .tbg{gap:6px} #tbr2 #tbr{column-gap:12px} #tbr2 .tb{padding-left:8px;padding-right:8px} }\n' + '</style>')

# ---- 24_ui_fixes: Delete page (page right-click → confirmation → Changes → one Push with deletedScenes / withClips) ----
rep('return String(c.uid).indexOf("__dg")===0 ? commit(',
    'return String(c.uid).indexOf("__ds")===0 ? teKeepPage(c.uid) : String(c.uid).indexOf("__dg")===0 ? commit(')
rep('NDG = (E.deletedGroups||[]).length, N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW+NDG,',
    'NDG = (E.deletedGroups||[]).length, NDS = (E.deletedScenes||[]).length, N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW+NDG+NDS,')
rep('${NDG?` · <b>${NDG}</b> color(s) deleted`:""}. ${C.length} change(s)',
    '${NDG?` · <b>${NDG}</b> color(s) deleted`:""}${NDS?` · <b>${NDS}</b> page(s) deleted`:""}. ${C.length} change(s)')
rep('</style>', '#pagebar button.pgdel{opacity:.45;outline:2px dashed #ff4a5a;outline-offset:-2px}\n'
    '#pagebar button.pgdel::after{content:"✕";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#ff4a5a;font-size:30px;font-weight:700}\n'
    '#pgdelbanner{position:absolute;left:50%;top:6px;transform:translateX(-50%);z-index:20;background:#3a0d12;border:1px solid #ff4a5a;'
    'color:#ffd0d4;border-radius:6px;padding:5px 12px;font-size:13px;pointer-events:none;white-space:nowrap}\n</style>')
rep('\n</script>\n</body', '\n' + (_lib / 'page_delete.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('\n</script>\n</body', '\n' + (_lib / 'page_order.js').read_text(encoding='utf-8') + '\n</script>\n</body')   # build 5 (10): page order

# ---- 27_copy_widgets (Samuel 2026-12-09): Ctrl+C / Ctrl+V = copy / paste WHOLE widgets (actions + clip colour group,
# no controller mappings), also as right-click items; the action-only copy options are right-click only now.
rep('\n</script>\n</body', '\n' + (_lib / 'copy_widgets.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('  if (ctl && k=="c" && sel.size==1){ e.preventDefault(); return copyActions(itemByUid([...sel][0])); }\n'
    '  if (ctl && k=="v" && sel.size && ACLIP){ e.preventDefault(); return pasteActions([...sel],"add"); }',
    '  if (ctl && k=="c" && sel.size){ e.preventDefault(); return teCopyWidgets(); }   // 27_copy_widgets: whole widgets\n'
    '  if (ctl && k=="v" && WCLIP){ e.preventDefault(); return tePasteWidgets(); }')
rep('''    [["Duplicate   Ctrl+D",()=>{ if(!sel.has(it.uid)) sel=new Set([it.uid]); duplicateSel(); }],''',
    '''    [["Copy widget"+((sel.has(it.uid)&&sel.size>1)?"s ("+sel.size+")":"")+"   Ctrl+C",()=>{ if(!sel.has(it.uid)) sel=new Set([it.uid]); teCopyWidgets(); }],
     [WCLIP?"Paste widget(s) ("+WCLIP.items.length+")   Ctrl+V":"Paste widget(s)   Ctrl+V  (copy some first)",()=>tePasteWidgets()],
     ["Duplicate   Ctrl+D",()=>{ if(!sel.has(it.uid)) sel=new Set([it.uid]); duplicateSel(); }],''')
rep('addItem(`Copy all actions (${L.length} gesture${L.length==1?"":"s"})   Ctrl+C`,', 'addItem(`Copy all actions (${L.length} gesture${L.length==1?"":"s"})`,')
rep('addItem("   Add to existing actions   Ctrl+V",', 'addItem("   Add to existing actions",')
rep('Select widgets → right-click → Paste actions (or Ctrl+V).', 'Select widgets → right-click → Paste actions.')
rep('title="Actions on the clipboard. Right-click widgets → Paste actions (Ctrl+V)"', 'title="Actions on the clipboard. Right-click widgets → Paste actions (right-click only; Ctrl+V pastes whole widgets)"')
rep('Ctrl+D duplicate · Ctrl+C / Ctrl+V copy / smart-paste actions ·',
    'Ctrl+D duplicate · Ctrl+C / Ctrl+V copy / paste whole widgets (with actions, also onto another page) · right-click = copy / paste only actions ·')
# a copied clip keeps its actions: new clips' actions are written now (writer: wid_of accepts a created Track's uid)
rep('    if (it.isNew && it.kind=="track") continue;\n    actions[uid] = clone(E.actions[uid]); }',
    '    actions[uid] = clone(E.actions[uid]); }   // 27_copy_widgets: a new clip\'s actions are written too')
# right-click on empty canvas: paste at that spot (nearest free spot if taken)
rep('''  ADDK.forEach(d=>{ const r=document.createElement("div"); r.textContent="   "+d.n; r.onclick=()=>{ hideMenu(); addWidget(d, ux, uy); }; M.appendChild(r); });''',
    '''  ADDK.forEach(d=>{ const r=document.createElement("div"); r.textContent="   "+d.n; r.onclick=()=>{ hideMenu(); addWidget(d, ux, uy); }; M.appendChild(r); });
  if (WCLIP){ const r=document.createElement("div"); r.textContent="Paste "+WCLIP.items.length+" widget(s) here   Ctrl+V";
    r.onclick=()=>{ hideMenu(); tePasteWidgets([Math.max(0,Math.floor(ux/SNAP)*SNAP), Math.max(0,Math.floor(uy/SNAP)*SNAP)]); }; M.appendChild(document.createElement("hr")); M.appendChild(r); }''')

# ---- 25_fixes: texts that were not true ----
# (3) "Save session" stores the session in this browser only (localStorage), never a draft file
rep('toast("Draft saved","In this browser only (mockup). The real editor saves a draft file next to the project.");',
    'toast("Session saved","In this browser only, not in the project file. Load session brings it back in this browser.");')
# (4) the save button is called "Save to project file…" since 23_save_points; old wording left in the draft bar / toasts
rep('Push to project… writes it to the file.', 'Save to project file… writes it to the file.')
rep('Push to project… writes them to the file.', 'Save to project file… writes them to the file.')
rep('it reaches the file only with <i>Push to project…</i>', 'it reaches the file only with <i>Save to project file…</i>')

# ---- 25_fixes (6): 06.7 Find & replace usability, REBUILT. The 06.7 page patches (BULK.md -> 06.7) were lost
# before the 2026-11-29 archive (no surviving copy); rebuilt from that spec and 06_bulk\headless_06.js, which
# tests frKind / frShown against this page. Show filters (Target kind, Page), Clear filters, Select all / none
# shown, live "N ticked", name-first preview (raw ids in the tooltip), right-click on ONE widget scopes to it.
# The effect colour swatches (frSw) were added back 2026-12-17.
rep('function frNewSubj(subj, find, repl){', r"""/* 06.7 (rebuilt 25_fixes): the Show filters */
function frKind(tok){                 // classifies by the page's own OTYPE (id -> broad type; "color" = colour)
  const s = String(tok==null?"":tok).trim();
  if (/^Group #\d+/.test(s)) return "colour";
  const m = s.match(/^#(\d+)/); if (!m) return "other";
  const t = OTYPE[m[1]]=="color" ? "colour" : OTYPE[m[1]];
  return ["effect","clip","source","widget","bus","midisrc","colour"].indexOf(t)>=0 ? t : "other";
}
function frShown(){                   // [{r, i}] of the rows the filters let through; a hardware row has no page
  return FR.rows.map((r,i)=>({r:r, i:i})).filter(x=>{ const r = x.r;
    if (typeof frRowOk=="function" && !frRowOk(r)) return false;     // v0.19 Find: colour / widget kind / name filters (lib/find_replace_page.js)
    if (FR.fkind && FR.fkind!="all" && frKind(r.tok)!=FR.fkind) return false;
    if (FR.fpage!=null && FR.fpage>=0){ if (r.hw) return false; const it = itemByUid(r.uid); if (!it || it.page!==FR.fpage) return false; }
    return true; });
}
const FR_KINDS = [["all","all targets"],["effect","only effects"],["widget","only widgets"],["clip","only clips"],["bus","only buses"],
  ["source","only audio inputs / sources"],["midisrc","only MIDI sources"],["colour","only colors"],["other","other targets"]];
function frNewSubj(subj, find, repl){""")
rep('  if (FR.hw) hwScanRows().forEach(r=>{ if (frMatch(r.old, FR.find)) FR.rows.push(r); });\n}',
    '  if (FR.hw) hwScanRows().forEach(r=>{ if (frMatch(r.old, FR.find)) FR.rows.push(r); });\n'
    '  FR.rows.forEach(r=>{ const h = frMatch(r.old, FR.find); r.tok = h ? h.token : r.old; });   // 06.7: the Show filter classifies by this target\n}')
rep('''function frCount(){ const go = document.getElementById("frgo"), n = FR.tick.size;''',
    '''function frCount(){ const go = document.getElementById("frgo"), n = FR.tick.size, cn = document.getElementById("frnt");
  if (cn){ const hid = [...FR.tick].filter(i=>!frShown().some(x=>x.i===i)).length; cn.textContent = n+" ticked"+(hid?" ("+hid+" of them hidden by the filters)":""); }''')
rep('''  FR.rows.forEach((r,i)=>{ const it = r.hw ? null : itemByUid(r.uid), w = r.hw''',
    '''  const SH = frShown(), npg = (D.pages||[]).length;
  h += '<div class="row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:4px 0">Show <select id="frfk">'
    + FR_KINDS.map(k=>'<option value="'+k[0]+'"'+(FR.fkind==k[0]?" selected":"")+'>'+k[1]+'</option>').join("") + '</select>'
    + '<select id="frfp"><option value="-1">all pages</option>' + Array.from({length:npg},(_,j)=>'<option value="'+j+'"'+(FR.fpage===j?" selected":"")+'>'+esc(pageName(j))+'</option>').join("") + '</select>'
    + '<button type="button" class="tb tbs" id="frsa">Select all shown</button><button type="button" class="tb tbs" id="frsn">Select none shown</button>'
    + '<span id="frnt" style="color:var(--dim)"></span></div>';
  if (!SH.length) h += '<div class="warn">The filters hide all '+FR.rows.length+' action(s). <button type="button" class="tb tbs" id="frclr">Clear filters</button></div>';
  SH.forEach(({r, i})=>{ const it = r.hw ? null : itemByUid(r.uid), w = r.hw''')
rep('''      + '<td style="padding:3px;color:#9cf">'+esc(r.old)+' -> '+esc(frNewSubj(r.old, FR.find, FR.repl)||r.old)+'</td>\'''',
    '''      + '<td style="padding:3px;color:#9cf" title="'+esc(hwName(r.old)+' -> '+hwName(frNewSubj(r.old, FR.find, FR.repl)||r.old))+'">'+frCell(r)+'</td>\'''')
rep('function frNewSubj(subj, find, repl){', r"""function frSw(tok){                  // an effect target: one small square per colour group it sits on (an input / instrument shows the colours it plays into)
  const m = String(tok==null?"":tok).trim().match(/^#(\d+)/); if (!m || frKind(tok)!="effect") return "";
  const ids = [];
  fxOwners(m[1]).forEach(x=>{ const o = mo(x[0]); if (!o) return; (o.t=="Group" ? [x[0]] : (o.targets||[])).forEach(g=>{ const c = mo(g); if (c && c.t=="Group" && !ids.includes(String(g))) ids.push(String(g)); }); });
  return ids.map(g=>'<i class="sq" style="background:'+esc(mo(g).color||"#888")+'" title="'+esc(mxName(g))+'"></i>').join("")+(ids.length?" ":"");
}
function frCell(r){                  // 06.7 name-first: the changed target by name; other targets in the same action only counted
  const h = frMatch(r.old, FR.find); if (!h) return frSw(r.old)+esc(hwName(r.old));
  const nt = h.whole ? FR.repl : FR.repl + h.suffix, more = String(r.old).split(",").filter(x=>x.trim()).length - 1;
  return frSw(h.token)+esc(hwName(h.token))+' → '+frSw(nt)+esc(hwName(nt))+(more>0 ? ' <span style="color:var(--dim)">(+'+more+' other target'+(more==1?'':'s')+' in this action)</span>' : '');
}
function frNewSubj(subj, find, repl){""")
rep('''  box.querySelectorAll("[data-fr]").forEach(c=>c.onchange=''',
    '''  const fk = document.getElementById("frfk"), fp = document.getElementById("frfp"), fc = document.getElementById("frclr");
  if (fk) fk.onchange = ()=>{ FR.fkind = fk.value; frDraw(); };
  if (fp) fp.onchange = ()=>{ FR.fpage = +fp.value; frDraw(); };
  if (fc) fc.onclick = ()=>{ FR.fkind = "all"; FR.fpage = -1; frDraw(); };
  const sa = document.getElementById("frsa"), sn = document.getElementById("frsn");
  if (sa) sa.onclick = ()=>{ frShown().forEach(x=>FR.tick.add(x.i)); frDraw(); };
  if (sn) sn.onclick = ()=>{ frShown().forEach(x=>FR.tick.delete(x.i)); frDraw(); };
  box.querySelectorAll("[data-fr]").forEach(c=>c.onchange=''')
rep('tick:new Set(), hw:false};', 'tick:new Set(), hw:false, fkind:"all", fpage:-1};')
rep('function frMenuScope(it){ return (mode=="setup" && sel.size>1 && sel.has(it.uid)) ? [...sel].map(String) : null; }',
    'function frMenuScope(it){ if (mode=="setup" && sel.size>1 && sel.has(it.uid)) return [...sel].map(String); return it && it.uid!=null ? [String(it.uid)] : null; }  // 06.7: one widget -> that widget')

# ---- 25_fixes (7a) page bar (right icon column): in Play mode the hidden side panel left the bar in the panel's
# 0 px grid column, and at ~950 px height its centred icons spilled over the top bar.
rep('</style>', '#pagebar{grid-column:3;justify-content:safe center;overflow-y:auto;overflow-x:hidden;gap:clamp(6px,2.2vh,26px);padding:4px 0}\n</style>')
# ---- 25_fixes (7b) Shift / encoder-bank / hold / turn triggers read as words too ("CC 48 · VOLUME bank", "note 25 · Shift")
rep('function hwTrig(t){                   // raw MIDI trigger -> readable',
    r"""function hwTrig(t){                   // 25_fixes: prefix h:/d:/r: and suffix #0001 (Shift) / #0002..8 (encoder bank) in words
  const s = String(t==null?"":t), m = s.match(/^(?:([a-z]):)?([0-9a-f]+)(?:#([0-9a-f]{4}))?$/i);
  if (!m || (!m[1] && !m[3])) return hwTrigBase(s);
  const tags = [], pre = {h:"Long Press", d:"Double Tap", r:"turn"}[m[1]], q = m[3];
  if (pre) tags.push(pre);
  if (q === "0001") tags.push("Shift");
  else if (/^000[2468]$/.test(q||"")) tags.push(["VOLUME","SEND","PAN","DEVICE"][parseInt(q,16)/2-1]+" bank");
  else if (q) tags.push("#"+q);
  const cc = m[2].match(/^b[0-9a-f]([0-9a-f]{2})$/i);   // a knob without a value byte ("b030")
  return (cc ? "CC "+parseInt(cc[1],16)+" (0x"+cc[1]+")" : hwTrigBase(m[2])) + " · " + tags.join(" · ");
}
function hwTrigBase(t){                 // raw MIDI trigger -> readable""")

# ---- 2026-12-09 (master, Samuel live): deleted clips are written (payload deletedClips), no longer skipped
rep('if (e.deleted && b && b.kind!="track" && b.id!==undefined) deleted.push(uid); }',
    'if (e.deleted && b && b.kind!="track" && b.id!==undefined) deleted.push(uid); }\n'
    '  const deletedClips = []; for (const uid in E.edits){ const e = E.edits[uid], b = BYUID[uid]; if (e.deleted && b && b.kind=="track" && b.id!==undefined) deletedClips.push(String(b.id)); }')
rep('return {edits, actions, added, deleted, create, refs, deletedGroups: DG,',
    'return {edits, actions, added, deleted, deletedClips, create, refs, deletedGroups: DG,')
rep('N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW+NDG+NDS', 'N = NL+NA+NN+ND+NM+NX+NP+NO+WHN+NNEW+NDG+NDS+(P.deletedClips||[]).length')
rep('if (nDC) s.push(nDC+" deleted clip(s)");', '')
# ---- 2026-12-09 (master, Samuel live): a clip's colour change is written (Group.tracks remove + append), no longer skipped
rep('if (e.deleted && b && b.kind=="track" && b.id!==undefined) deletedClips.push(String(b.id)); }',
    'if (e.deleted && b && b.kind=="track" && b.id!==undefined) deletedClips.push(String(b.id)); }\n'
    '  for (const uid in E.edits){ const e = E.edits[uid], b = BYUID[uid]; if (!b || b.kind!="track" || b.id===undefined || e.deleted || e.gid===undefined) continue;\n'
    '    const from = Number(BASE_GID[b.group]), to = colourId(e.gid); if (!from || to===from) continue;\n'
    '    refs.push({id:from, key:"tracks", op:"remove", ref:["Track", Number(b.id)]}); refs.push({id:to, key:"tracks", op:"append", ref:["Track", Number(b.id)]}); }')
rep('if (nGid) s.push(nGid+" color-group move(s)");', '', count=2)
rep('NDS+(P.deletedClips||[]).length', 'NDS+(P.deletedClips||[]).length+Object.values(E.edits).filter(e=>e.gid!==undefined&&!e.deleted).length')

# ---- Controllers numbers (Samuel 2026-12-14): MIDI number edits from the Controllers view are pending changes (E.ctrlNums),
# listed in Changes, kept by Save / Load session, undo and Discard all, sent as payload "numbers" with the normal save.
rep('c.rev=="hw" ? hwRevert(c.uid) : c.rev=="mx" ?', 'c.rev=="num" ? teNumRevert(c.uid) : c.rev=="hw" ? hwRevert(c.uid) : c.rev=="mx" ?')
rep('\n</script>\n</body', '\n' + (_lib / 'ctrl_numbers_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# 2026-12-14 audit: renaming an EXISTING page staged edits[sid] = {label}, but cleanEdits() threw it away at once (no widget
# with that uid), so a page rename was never written and never listed. Keep an edit whose uid is an existing page's row id.
rep('if (!b){ delete E.edits[uid]; continue; }',
    'if (!b){ if (!(typeof D!="undefined" && D.pages.some(p=>!p.isNew && p.sid!=null && String(p.sid)===String(uid)))) delete E.edits[uid]; continue; }')

# ---- 2026-12-14 save overhaul (page side): result dialog with "not written" list, auto-backup, non-blocking overlaps,
# rebuilt-from-file after a save (lib/save_overhaul_page.js, appended last so it wraps everything above)
rep('<button class="tb" id="chgbtn">Changes<span class="n" id="chgn">0</span></button>',
    '<button class="tb" id="chgbtn">Changes<span class="n" id="chgn">0</span></button>'
    '<button class="tb" id="teovl" title="Overlapping widgets on this page">⚠ 0 overlaps</button>'
    '<button class="tb" id="tebkbtn" style="display:none;border-color:var(--warn);color:var(--warn)" title="Unsaved edits were kept automatically in this browser">Restore auto-backup</button>'
    '<button class="tb" id="tesavebtn" style="display:none" title="The result of the last save: what was written and what was not">Last save</button>')
rep('\n</script>\n</body', '\n' + (_lib / 'save_overhaul_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- 2026-12-14 action list: collapse / expand per action + Collapse all / Expand all (lib/action_collapse_page.js + .css).
# View state only (TE_COL): never a draft change, never in Changes / undo.
rep('<div class="ah"><b>${i+1}</b><select data-f="act">${actOptions(it,B.g,a)}</select>',
    '<div class="ah"><button class="tb tbs acol" data-ac title="Collapse this action">▾</button><b>${i+1}</b>${teTimSym(a)}${teAsumHtml(a)}<select data-f="act">${actOptions(it,B.g,a)}</select>')
rep('return `<div class="acard ${isGhost(a.subj)?"ghost":""}" data-i="${i}">',
    'return `<div class="acard ${isGhost(a.subj)?"ghost":""}${teIsCol(it.uid,B.g,i)?" collapsed":""}" data-i="${i}">')
rep('h += `<div class="k">${esc(gLabel(it,B.g))} → runs these actions</div>` + B.a.map(',
    'h += `<div class="k">${esc(gLabel(it,B.g))} → runs these actions</div>` + teColBar(it.uid,B.g,B.a.length) + B.a.map(')
rep('  if (!B) return;\n  P.querySelector("#adda")', '  if (!B) return;\n  teColWire(P, uid, B);\n  P.querySelector("#adda")')
rep('if (op=="del") a.splice(i,1); openPick=null; }));', 'if (op=="del") a.splice(i,1); teColOp(uid,B.g,op,i); openPick=null; }));')
# 2026-12-14 (group buttons): "Delete all actions" below the group is gone; Remove all in the group bar (action_collapse_page.js) replaces it.
rep('<button class="tb" id="delg">Remove gesture "${esc(gLabel(it,B.g))}"</button><button class="tb" id="delall">Remove all actions</button></div>`;',
    '<button class="tb" id="delg">Remove gesture "${esc(gLabel(it,B.g))}"</button></div>`;')
rep('  P.querySelector("#delall").onclick = ()=>clearActions([uid]);\n', '')
rep('</style>', (_lib / 'action_collapse.css').read_text(encoding='utf-8') + '</style>')
# 2026-12-14: the option fields in words (send names, directions, ramps ...) replace the old locked fields
rep('${midi}${manualOptions(a,r)}', '${midi}${teOptionsHtml(a,r,B.g)}')
rep('    on("[data-k]","onchange", f=>upd(b=>{ const a=b.a[i], k=f.dataset.k, ty=f.dataset.ty;',
    '    on("[data-ow]","onchange", f=>upd(b=>{ teOptWrite(b.a[i], f.dataset.ow, f.dataset.ot, f); }));\n'
    '    on("[data-k]","onchange", f=>upd(b=>{ const a=b.a[i], k=f.dataset.k, ty=f.dataset.ty;')
rep('\n</script>\n</body', '\n' + (_lib / 'action_options_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('\n</script>\n</body', '\n' + (_lib / 'action_collapse_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- 2026-12-14 draft flow: ONE sequence on every page (edit -> Apply to draft -> Changes -> Save project / Save new version / Save as new project).
# Top row: one central "Apply to draft (N)" button on every view; the three save buttons; no Save session / Load session; no "Apply all drafts" button.
rep('<button class="tb" id="applyall" style="display:none;border-color:var(--act);color:var(--act)" title="Make every action draft active in the editor">Apply all drafts</button>',
    '<button class="tb" id="teapply" disabled title="Move the edits you made since the last apply into the Changes list">Apply to draft (0)</button>'
    '<button class="tb" id="tecancel" disabled title="Nothing to discard">Discard not applied</button>')
rep('<button class="tb primary" id="apply" title="Save the applied changes into this project file (templates in RELEASE are archived first; other files get no copy)">Save to project file…</button>',
    '<button class="tb primary" id="apply" title="Overwrite this project file. An archive copy of the current file is made first.">Save project</button>'
    '<button class="tb" id="tesavever" title="Save as the next version: the new file opens, the current file moves to the archive folder">Save new version</button>')
rep('<button class="tb" id="btnsaveas" title="Create a new project file through a Windows save dialog, then write the pending changes into it with the same Push">Save as new project…</button>',
    '<button class="tb" id="btnsaveas" title="Save as a new project file: a Windows dialog asks for the name and place">Save as new project</button>')
rep('const AA=document.getElementById("applyall"); AA.style.display = draftCount() ? "" : "none"; AA.textContent = "Apply all drafts ("+draftCount()+")"; N.classList.toggle("hot", n>0||draftCount()>0);', 'N.classList.toggle("hot", n>0);')
rep('N.textContent = n + (draftCount()?" · "+draftCount()+" draft":"");', 'N.textContent = n;')
rep('document.getElementById("applyall").onclick = applyAllDrafts;\n', '')
rep('function teDeleteColour(id){\n  const o = mo(id); if (!o || o.t!="Group" || isNewMx(id)) return;',
    'function teDeleteColour(id){\n  const o = mo(id); if (!o || o.t!="Group") return;\n  if (isNewMx(id)){ toast("New color", "It is not in the file yet, so it needs no delete: remove it with ✕ in the Changes list (or Ctrl+Z). Deleting a color works after the file was saved."); return; }')
def cut_between(start, end, repl):
    """Replace the text from `start` up to (not including) `end`; both must exist exactly once, in that order."""
    global out
    assert out.count(start) == 1, f"cut start {start[:60]!r} found {out.count(start)}x"
    a = out.index(start); b = out.index(end, a)
    out = out[:a] + repl + out[b:]
rep('  closeModal();\n  openApply();\n}', '  closeModal();\n}')
cut_between('async function ghostPreview(B, P){', '/* overlap rule: frames intersect', '\n')
# the old save dialogs (Push wording, RELEASE-only archive, "no copy is kept", version prompts) are gone; lib/draft_flow_page.js has the new ones
cut_between('function openApply(){ const LE = layoutEdits()', 'function layoutEdits(){', 'function openApply(){ /* the save windows are in lib/draft_flow_page.js */ }\n')
cut_between('async function doPush(LE){', '(function(){ const c = document.getElementById("tefile");', 'async function doPush(LE){ /* replaced in lib/save_overhaul_page.js */ }\nfunction closeModal(){ document.getElementById("modal").style.display="none"; }\n')
cut_between('const _openApplyV05 = openApply;', '/* tab button, click on a dot', '\n')
cut_between('openApply = function(){\n  const P = buildPushPayload(), NL', '// D5 (Samuel 2026-11-18)', '\n')

_a = out.index('function renderChanges(P){'); _b = out.index('const strip = s=>String(s).replace(/<[^>]+>/g,"");', _a)
out = out[:_a] + 'function renderChanges(P){ /* drawn by lib/draft_flow_page.js */ }\n' + out[_b:]
rep('\n</script>\n</body', '\n' + (_lib / 'draft_flow_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
# v0.20.007 (TE-143): a project of another Loopy build is never moved or overwritten; Save new version leaves the current file alone
rep('"”</b> moves to the archive folder <code>" + esc(pv.archiveDir || "") + "</code> and is not changed.</div>" +',
    '"”</b> " + (pv.keepsOld ? "is not changed.</div>" : "moves to the archive folder <code>" + esc(pv.archiveDir || "") + "</code> and is not changed.</div>") +')

# ---- wording sweep: the page says "save" (never "Push") and does not mention the old save buttons / flows
import re as _re
for _a, _b in [("at the next Push", "at the next save"), ("at Push", "when you save"), ("then Push", "then save"), ("Push to project", "Save project"),
               ("Save to project file…", "Save project"), ("the normal Push", "the normal save"), ("the existing Push path", "the normal save"), ("the one Push", "the one save"),
               ("this same Push", "this same save"), ("same Push", "same save"), ("until Push", "until you save"), ("Push still asks", "The save still asks"),
               ("Push report", "save report"), ("a Push", "a save"), ("Load / Save to project file / Save as new project", "Load / Save project / Save as new project"), ("ID at Apply", "ID when you save"), ("ID at Save", "ID when you save"), ("ID at save", "ID when you save")]:
    out = out.replace(_a, _b)
out = _re.sub(r"(?<![A-Za-z_])Push(?![A-Za-z_(])", "Save", out)
for _a, _b in [("edits are instant · Ctrl+Z", "edits show at once · Apply to draft (top row) puts them in Changes · Ctrl+Z"),
               ('"At Apply this also removes "', '"When you save this also removes "'),
               ("Apply to make it active (Changes tab → Apply all drafts), or Discard / Ctrl+Z to undo.", "Apply to draft (top row) puts it in the Changes list; Discard not applied or Ctrl+Z undoes it."),
               ("Apply the drafts to make them active (Changes tab → Apply all drafts).", "Apply to draft (top row) puts them in the Changes list."),
               ('Apply them (Actions tab or \\"Apply all drafts\\"), then save.', 'Use Apply to draft (top row), then save.'),
               ("addItem(`Apply to draft (${draftCount()})`, applyAllDrafts);", "addItem(`Apply to draft${dsel.length ? \": all\" : \"\"} (${teNotAppliedN()})`, ()=>teApplyAll());")]:
    assert out.count(_a) >= 1, _a[:50]
    out = out.replace(_a, _b)
out = out.replace("Apply makes it active in the editor; it reaches the file only with <i>Save project</i>", "Apply puts it in the Changes list; it reaches the file when you save")
out = out.replace("Save session / Load session and Discard all", "the auto-backup and Discard all").replace("undo/redo, Save session and Discard all", "undo/redo, the auto-backup and Discard all").replace("(undo, Save session cover them)", "(undo and the auto-backup cover them)")


# ---- 2026-12-15 save audit (page side): every accepted edit reaches the payload, or it is listed as "not written" (teCoverage, draft_flow_page.js)
# the button feedback switch (Problems tab -> Feedback / Toggle) is written as feedbackMode 1 (lp_core.edit_object)
rep('if (e.color && b.kind!="track") o.color = e.color;', 'if (e.color && b.kind!="track") o.color = e.color; if ("feedback" in e && b.kind!="track") o.feedback = !!e.feedback;')
# the On/off line is two lines: Feedback (written: feedbackMode) and the Toggle switch (only a Toggle gesture with actions is written, through the action lists)
rep("""    if ("feedback" in e) parts.push("feedback "+(e.feedback?"on":"off")); if ("toggle" in e) parts.push("toggle "+(e.toggle?"on":"off"));
    if (parts.length) out.push({uid, page:b.page, cls:"fix", fix:"onoff", t:`On/off · ${KINDNAME[b.kind]||b.kind} "${b.label||""}" #${b.id}`, s:parts.join(" · ")+" <i>[U]</i>"}); }""",
"""    if ("feedback" in e) out.push({uid, page:b.page, cls:"fix", fix:"onoff", t:`Feedback · ${teItemName(b)}`, s:"feedback "+(e.feedback?"on":"off")});
    if ("toggle" in e){ const has = (E.actions[uid] || baseActs(uid) || []).some(g=>g.g=="Toggle" && (g.a||[]).length);
      if (!!e.toggle !== has) out.push({uid, page:b.page, cls:"fix", fix:"toggle", t:`Toggle switch · ${teItemName(b)}`, s:"toggle "+(e.toggle?"on":"off")}); } }""")
# the colour of an existing colour group is a writable mixer field now (lp_push05.MX_PATCH_TYPES, Group.color)
rep('Group:["gain","balance","muted","solo","name","pre","post"],', 'Group:["gain","balance","muted","solo","name","pre","post","color","volume"],')
# a colour made with the palette's + button or the mixer is a NEW COLOUR like the one from "New colour...": a Group row the save writes
cut_between('function mxAddColour(name, color, quiet){', 'function mxAddBus(name, quiet){', """function mxAddColour(name, color, quiet){   // 2026-12-15: the same thing as "New colour...": E.newColours (written as a Group row), not a mixer object the writer cannot create
  const used = mxColours().map(c=>mo(c).name), n = mxColours().length+1;
  name = name || (()=>{ let k=n; while (used.includes("Color "+k) || used.includes("Colour "+k)) k++; return "Color "+k; })();
  color = color || nextLoopyColour();
  const id = "col"+(++_teColN);
  commit(()=>{ E.newColours.push({uid:id, name:name, color:color}); });
  if (!quiet){ mxSelect(id); toast("New color "+name, "Edit its name and color in the panel (Mixer tab). Ctrl+Z = undo."); }
  return id;
}
""")

# ---- round 1, item 2: the mixer's "Hardware input" entry makes a PLACEHOLDER input (written; on the iPad: tap it, choose Replace)
# (the menu entry keeps its plain name "🎤 Hardware input")
rep('Object.assign(base, {t, name:"Input "+(mxStrips(t).length+1), inputGain:1,', 'Object.assign(base, {t, name:"Input "+(mxStrips(t).length+1), placeholder:true, inputGain:1,')
# an instrument from "Add to the mixer" shows the values of the instance it is copied from
rep('commit(()=>{ id = mxNew(obj); const L = mxOrderEdit(), sec = MX.secOf[t]', 'if (t=="PluginAudioSource") teInstFrom(obj);\n  commit(()=>{ id = mxNew(obj); const L = mxOrderEdit(), sec = MX.secOf[t]')
# (the "Added ..." toast stays as it was before)
rep('    if (o.t=="PluginAudioSource") h += `<div class="k">AUv3</div>',
    '    if (o.placeholder) h += `<div class="hint">New input. If it is silent, replace it on the iPad: everything that targets it stays connected.</div>`;\n    if (o.t=="PluginAudioSource") h += `<div class="k">AUv3</div>')

# ---- round 1, item 7: Setup | iPad preview instead of Play (lib/ipad_preview_geometry.js + lib/ipad_preview_page.js)
rep('<div class="seg" id="mode"><button data-m="play" class="on">▶ Play</button><button data-m="setup">✥ Setup</button></div>',
    '<div class="seg" id="mode"><button data-m="setup" class="on" title="Edit the page">✥ Setup</button><button data-m="preview" title="Read-only view of this page as Loopy shows it on an iPad (approximate)">▭ iPad preview</button></div>')
rep('let cur = 0, playing = false, t0 = performance.now(), mode = "play", tab = "w";', 'let cur = 0, mode = "setup", tab = "w";')
rep('  mode = m; document.body.classList.toggle("setup", m=="setup");', '  mode = m; document.body.classList.toggle("setup", m=="setup"); document.body.classList.toggle("preview", m=="preview");')
rep('  if (m=="play") sel.clear();', '  if (m!="setup") sel.clear();')
# the fake play behaviour is removed: clips do not record / play / stop, buttons do not toggle, faders and pads do not move, nothing is animated
cut_between('    let last = 0, sx=0, sy=0;\n', '    return;\n  }\n  if (k=="button"){', '')
cut_between('    const isToggle = it.toggle || it.feedback || it.label=="🔔";\n', '    return;\n  }\n  if (k=="buttongrid"){', '')
rep('      c.onclick = ()=>{ state[key]=i; [...el.querySelectorAll(".cell")].forEach((x,j)=>x.classList.toggle("on",j==i)); pressAnim(c); };\n', '')
rep('      draw(); dragV(el, key, draw, steps);', '      draw();')
rep('      draw(); dragV(el, key, draw, 0, horiz);', '      draw();')
cut_between('    el.onpointerdown = e=>{ el.setPointerCapture(e.pointerId); const mv=ev=>{const r=el.getBoundingClientRect();', '    return;\n  }\n  if (k=="clipslicer"){', '')
rep('const s=document.createElement("i"); s.onclick=()=>{s.classList.add("on");setTimeout(()=>s.classList.remove("on"),250);}; el.appendChild(s);', 'const s=document.createElement("i"); el.appendChild(s);')
cut_between('function dragV(el, key, draw, steps, horiz){', '/* ---------- setup mode: select, move, resize, marquee', '')
rep('(function loop(){ document.querySelectorAll("#canvas .w").forEach(el=>el._tick&&el._tick()); requestAnimationFrame(loop); })();\n', '')
rep('  if (it.kind=="track" && mode=="play") h += `<div class="k">Mockup</div>click = record → play → stop · double-click = clear · drag = swipe · Alt+click = two-finger tap`;\n', '')
# the page's place in the preview
rep('  const u = Math.min(W/mx, H/my); U = u; GAP = u*0.035;\n  cv.style.left = pad + palW + (W - mx*u)/2 + "px"; cv.style.top = pad + "px";\n  cv.style.width = mx*u+"px"; cv.style.height = my*u+"px"; cv.style.setProperty("--u", u+"px");',
    '  const PV = (mode=="preview") ? tePreviewLayout(st, cv, itemsOf(cur)) : (tePreviewOff(), null);   // round 1: iPad preview\n'
    '  const u = PV ? PV.u : Math.min(W/mx, H/my); U = u; GAP = u*0.035;\n'
    '  cv.style.left = (PV ? PV.left : pad + palW + (W - mx*u)/2) + "px"; cv.style.top = (PV ? PV.top : pad) + "px";\n'
    '  cv.style.width = (PV ? PV.w : mx*u)+"px"; cv.style.height = (PV ? PV.h : my*u)+"px"; cv.style.setProperty("--u", u+"px");')
rep('\n</script>\n</body', '\n' + (_lib / 'ipad_preview_geometry.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('\n</script>\n</body', '\n' + (_lib / 'ipad_preview_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- round 1, item 6: ONE letter function (fxLetter) for effects, AUv3 instruments and MIDI plugins + "where it sits" in the pickers (lib/plugin_letters_page.js)
rep('''function fxLetter(fid){ const f=mo(fid); if(!f) return ""; const sameName = allFx().filter(x=>fxName(x)==f.name).sort((a,b)=>+a-+b); return sameName.length>1 ? " "+String.fromCharCode(65+sameName.indexOf(fid)) : ""; }''',
    '''function teLetterGroup(id){   // the strips Loopy letters together: hardware inputs on the same channels, plugin strips of the same plugin component ("" = never lettered)
  const o = mo(id); if (!o) return "";
  if (o.t=="HardwareAudioSource"){ const c = ("inputConf" in o) ? o.inputConf : o.inCfg, k = Object.keys(c || {}).sort(); return k.length ? JSON.stringify(k.map(d=>[d, c[d]])) : ""; }
  if (o.t=="PluginAudioSource" || o.t=="PluginMIDISource") return o.comp ? "c:"+o.comp : "n:"+mxStored(id);
  return ""; }
function fxLetter(fid){   // " A" / " B" ...: the letter Loopy adds on screen. Effects: separate copies of the same plugin, a shared use is one id = one letter. Strips: see teLetterGroup. A single one has none. Display only.
  const f = mo(fid); if (!f) return "";
  const g = f.t=="Effect" ? "" : teLetterGroup(fid);
  const peers = f.t=="Effect" ? allFx().filter(x=>fxName(x)==f.name) : g ? mxStrips(f.t).filter(x=>teLetterGroup(x)===g) : [];
  if (peers.length<2) return "";
  const i = peers.slice().sort((a,b)=>+a-+b).indexOf(fid); if (i<0) return "";
  return " " + (i<26 ? String.fromCharCode(65+i) : String.fromCharCode(64+Math.floor(i/26)) + String.fromCharCode(65+i%26)); }''')
# retire / swap dialogs: letter and place of every instance
rep("""out.push('<option value="'+i+'">'+esc(o.name)+(o.builtin?" (built-in)":"")+(o.comp===cur?" (current)":"")+'</option>'); });""",
    """out.push('<option value="'+i+'">'+esc(o.name+fxLetter(i))+(o.builtin?" (built-in)":"")+(o.comp===cur?" (current)":"")+' · '+esc(plWhere(i))+'</option>'); });""")
rep('\n</script>\n</body', '\n' + (_lib / 'plugin_letters_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- build 5 (13): a friendly plugin name (library_meta "names") shows wherever the editor shows an effect's name; the project file keeps its own name
rep('const fxName = fid => { const f=mo(fid); return f ? f.name : "(deleted effect)"; };',
    'const fxName = fid => { const f=mo(fid); return f ? ((typeof plFriendly=="function" && plFriendly(fid)) || f.name) : "(deleted effect)"; };')
rep('const peers = f.t=="Effect" ? allFx().filter(x=>fxName(x)==f.name)', 'const peers = f.t=="Effect" ? allFx().filter(x=>fxName(x)==fxName(fid))')
rep('<select data-newfx>${[...new Set(allFx().map(fxName))].sort().map(n=>`<option ${n==nm?"selected":""}>${esc(n)}</option>`).join("")}</select>',
    '<select data-newfx>${[...new Map(allFx().filter(id=>!teArchivedId(id)).map(id=>[mo(id).name, fxName(id)])).entries()].sort((a,b)=>a[1]<b[1]?-1:a[1]>b[1]?1:0).map(([raw,fr])=>`<option value="${esc(raw)}"${fr==nm?" selected":""}>${esc(fr)}</option>`).join("")}</select>')

# ---- build 5 (11): stepped dial settings (Perform actions on change / Apply on release / Title size), written through edit["flags"]
rep('if ("feedback" in e && b.kind!="track") o.feedback = !!e.feedback;', 'if ("feedback" in e && b.kind!="track") o.feedback = !!e.feedback; if (e.dial && b.kind=="steppeddial") o.flags = e.dial;')
rep("""cleanEdits = function(){ for (const uid in E.edits){ const b = rawOf(uid), e = E.edits[uid]; if (!b) continue;""",
"""cleanEdits = function(){ for (const uid in E.edits){ const b = rawOf(uid), e = E.edits[uid]; if (!b) continue;
    if (e.dial){ if (b.kind!="steppeddial") delete e.dial; else { for (const k in e.dial) if (!b.isNew && e.dial[k]===(b.dial||{})[k]) delete e.dial[k]; if (!Object.keys(e.dial).length) delete e.dial; } }""")
rep("""    if ("feedback" in e) out.push({uid, page:b.page, cls:"fix", fix:"onoff", t:`Feedback ·""",
"""    if (e.dial) out.push({uid, page:b.page, cls:"fix", fix:"dial", t:`Stepped dial · "${b.label||""}"`, s:Object.keys(e.dial).map(k=>({performActionsOnChange:"perform actions on change",applyOnRelease:"apply on release",titleSize:"title size"}[k]||k)+" "+(typeof e.dial[k]=="boolean"?(e.dial[k]?"on":"off"):e.dial[k])).join(" · ")});
    if ("feedback" in e) out.push({uid, page:b.page, cls:"fix", fix:"onoff", t:`Feedback ·""")
rep("""  if (it.kind=="button"){ const fb = !!it.feedback, tg = !!it.toggle;""",
"""  if (it.kind=="steppeddial"){ const k = P.querySelector("#flab"), dv = Object.assign({}, it.dial||{}, (E.edits[it.uid]||{}).dial||{});
    if (k){ k.insertAdjacentHTML("afterend", `<div class="k">Stepped dial settings</div><div class="hint"><label><input type="checkbox" id="dpa" ${dv.performActionsOnChange?"checked":""}> Perform actions on change</label><br><label><input type="checkbox" id="dar" ${dv.applyOnRelease?"checked":""}> Apply on release</label><br><label>Title size <input type="number" id="dts" min="1" max="99" step="1" style="width:56px" value="${dv.titleSize===undefined?"":dv.titleSize}"></label></div>`);
      const setDial = patch => setField(it.uid, {dial:Object.assign({}, (E.edits[it.uid]||{}).dial||{}, patch)});
      P.querySelector("#dpa").onchange = e=>setDial({performActionsOnChange:e.target.checked}); P.querySelector("#dar").onchange = e=>setDial({applyOnRelease:e.target.checked});
      P.querySelector("#dts").onchange = e=>{ const n = parseInt(e.target.value, 10); if (n>0) setDial({titleSize:n}); }; } }
  if (it.kind=="button"){ const fb = !!it.feedback, tg = !!it.toggle;""")


# ---- build 6 (3): a NEW stepped dial carries its settings in the payload too (written by new_widget_json)
rep('["options","titles","count","style","text"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });', '["options","titles","count","style","text","dial"].forEach(k=>{ if (it[k]!==undefined && it[k]!==null) o[k]=it[k]; });')

# ---- build 6 (7): "Visibility" button in the mixer sidebar (shown / hidden; the eye icons and the right-click menu stay as they are)
rep("""  if (o.t!="MasterOutputChannel" && o.t!="GroupMIDISource") h += `<div class="k">Name</div><input type="text" id="mxname" value="${esc(o.name)}">`;""",
    """  if (o.t!="MasterOutputChannel" && o.t!="GroupMIDISource") h += `<div class="k">Name</div><input type="text" id="mxname" value="${esc(o.name)}">`;
  if (MX_EYE_KINDS.includes(o.t)) h += `<div class="k">Visibility</div><button class="tb" id="mxvis">${mxHiddenOf(id) ? "Hidden" : "Shown"}</button>`;""")
rep("""  on("#mxname","onchange", e=>mxSet(id,{name:e.target.value}));""",
    """  on("#mxname","onchange", e=>mxSet(id,{name:e.target.value}));
  on("#mxvis","onclick", ()=>mxEyeToggle(id));""")

# ---- build 7 (visibility): an effect picked in the mixer has the Visibility button too; several selected items get ONE Show all / Hide all
# (the mixer's own Ctrl/Shift+click multi-select, one undo step); the right-click menu of a multi-selection has Show / Hide
rep("""      <div class="prow"><span>On</span><input type="checkbox" id="sfxon" ${o.on?"checked":""}></div>""",
    """      <div class="prow"><span>On</span><input type="checkbox" id="sfxon" ${o.on?"checked":""}></div>
      ${MX_EYE_KINDS.includes(o.t) ? `<div class="prow"><span>Visibility</span><button class="tb tbs" id="sfxvis">${mxHiddenOf(s.id) ? "Hidden" : "Shown"}</button></div>` : ""}""")
rep("""  on("#sfxon","onchange", e=>mxSet(s.id,{on:e.target.checked}));""",
    """  on("#sfxon","onchange", e=>mxSet(s.id,{on:e.target.checked}));
  on("#sfxvis","onclick", ()=>mxEyeToggle(s.id));""")
rep("""  h += `<div class="acts"><button class="tb" id="mmclr">Clear selection</button></div>`;""",
    """  const eyeIds = mxKeyEyeIds(K);
  if (eyeIds.length) h += `<div class="k">Visibility</div><div class="acts" style="margin-top:0"><button class="tb tbs" id="mmvis">${mxEyeBatchLabel(eyeIds)}</button></div>`;
  h += `<div class="acts"><button class="tb" id="mmclr">Clear selection</button></div>`;""")
rep("""  on("#mmclr","onclick", ()=>mxSetMulti([]));""",
    """  on("#mmclr","onclick", ()=>mxSetMulti([]));
  on("#mmvis","onclick", ()=>mxEyeBatchToggle(eyeIds));""")
rep("""["Remove this one from the selection", ()=>mxMultiToggle(k)],""",
    """...mxEyeMenuItems(mxKeyEyeIds(mxM.keys)), ["Remove this one from the selection", ()=>mxMultiToggle(k)],""")

# ---- round 1 (2026-12-15): new bus / hardware input placeholder / sends are written (lib/mixer_new_page.js)
rep('\n</script>\n</body', '\n' + (_lib / 'mixer_new_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- build 5 (Part D): show / hide icons. The eye state, Hide all and "every new item starts hidden" live in lib/visibility_page.js
rep('function mxNew(obj){ const x = mxE();', 'function mxNew(obj){ if (["HardwareAudioSource","PluginAudioSource","Effect","PluginMIDISource"].includes(obj.t)) obj = Object.assign({}, obj, {hidden:true}); const x = mxE();')
rep('title="Solo">S</button></div>`;', 'title="Solo">S</button>${mxEyeHTML(id)}</div>`;')
rep('${tip}"><span class="mid">', '${tip}">${mxEyeHTML(f)}<span class="mid">')
rep('    const m = t.closest("[data-mute]"); if (m){', '    const ey = t.closest("[data-eye]"); if (ey){ e.stopPropagation(); return mxEyeToggle(ey.dataset.eye); }\n    const m = t.closest("[data-mute]"); if (m){')
rep('    const fx = e.target.closest("[data-fx]"); if (fx){ const f=fx.dataset.fx; return mxSet(f, {on:!mo(f).on}', '    if (e.target.closest("[data-eye]")) return;\n    const fx = e.target.closest("[data-fx]"); if (fx){ const f=fx.dataset.fx; return mxSet(f, {on:!mo(f).on}')
rep('<button class="tb tbs" id="mxadd">＋ Add ▾</button>', '<button class="tb tbs" id="mxadd">＋ Add ▾</button><button class="tb tbs" id="mxhideall">Hide all</button>')
# the right-click entries show (and toggle) the same state as the eye
rep('(o.hidden?"Show":"Hide")+" button in layout",\n      ()=>mxSet(id,{hidden:!o.hidden},[(o.hidden?"Show":"Hide")+',
    '(mxHiddenOf(id)?"Show":"Hide")+" button in layout",\n      ()=>mxSet(id,{hidden:!mxHiddenOf(id)},[(mxHiddenOf(id)?"Show":"Hide")+')
rep('[(f.hidden?"Show":"Hide")+" button in layout",\n      ()=>mxSet(fid,{hidden:!f.hidden},[(f.hidden?"Show":"Hide")+',
    '[(mxHiddenOf(fid)?"Show":"Hide")+" button in layout",\n      ()=>mxSet(fid,{hidden:!mxHiddenOf(fid)},[(mxHiddenOf(fid)?"Show":"Hide")+')
# the payload carries the state of every new item of the four kinds
rep('add[id] = Object.assign({t:"Effect", on:o.on!==false}, o.hidden===false ? {hidden:false} : {}, s); }', 'add[id] = Object.assign({t:"Effect", on:o.on!==false, hidden:o.hidden!==false}, s); }')
rep('add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, targets:(o.targets||[]).filter(g=>MO[g])};', 'add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, hidden:o.hidden!==false, targets:(o.targets||[]).filter(g=>MO[g])};')
rep('add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, dest: d.group', 'add[id] = {t:o.t, lib:o.lib, copyOf:o.copyOf, hidden:o.hidden!==false, dest: d.group')
rep('\n</script>\n</body', '\n' + (_lib / 'fix_all_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')   # TE-118: the Fix all popup of the Problems tab
rep('  const rawN = Object.keys(a.p||{}).filter(k=>!(a.act=="Send MIDI"&&(k=="Message"||k=="Message Is Custom"))).length;\n',
    '  const rawKeys = teRawKeys(a, r, B.g), rawN = rawKeys.length;   // TE-120: only values without a name\n')
rep('${paramRows(a)}</details>', '${paramRows(a, rawKeys)}</details>')
rep('function paramRows(a){\n  return Object.entries(a.p||{}).filter(([k])=>!(a.act=="Send MIDI" && (k=="Message"||k=="Message Is Custom"))).map(([k,v])=>{',
    'function paramRows(a, keys){\n  return Object.entries(a.p||{}).filter(([k])=>keys ? keys.indexOf(k)>=0 : !(a.act=="Send MIDI" && (k=="Message"||k=="Message Is Custom"))).map(([k,v])=>{')
rep('\n</script>\n</body', '\n' + (_lib / 'in_use_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')   # TE-123: ask before deleting something still in use
rep('\n</script>\n</body', '\n' + (_lib / 'visibility_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
# ---- build 7 (step 2): ONE navigation function for the top-bar buttons (lib/page_nav.js); must come after every page / overlay file
rep('\n</script>\n</body', '\n' + (_lib / 'page_nav.js').read_text(encoding='utf-8') + '\n</script>\n</body')
# ---- v0.17 (TE-80): Widgets and the top-bar Mixer buttons (lib/topbar_pages.js), after page_nav.js
rep('\n</script>\n</body', '\n' + (_lib / 'topbar_pages.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- build 5 (Part C, PL-18): the top bar is two rows. The groups are built here, from the finished bar, so every id and handler stays.
import re as _re
_a = out.index('<div id="top">'); _b = out.index('\n  </div>\n  <div id="main">', _a)
_blk = out[_a + len('<div id="top">'):_b]
_parts = {}
def _take(key, pat):
    global _blk
    m = _re.search(pat, _blk, _re.S)
    assert m and key not in _parts, "top bar: " + key
    _parts[key] = m.group(0); _blk = _blk[:m.start()] + _blk[m.end():]
_take("brand", r'<div class="brand">.*?</div>')
_take("mode", r'<div class="seg" id="mode">.*?</button></div>')
_take("where", r'<div id="where">.*?</span></div>')
_take("tefile", r'<span class="chip" id="tefile"[^>]*>.*?</span>')
_take("clipchip", r'<span class="chip" id="clipchip"[^>]*></span>')
_take("recent", r'<select class="tb" id="recent".*?</select>')
for _i in ("undo", "redo", "teapply", "tecancel", "chgbtn", "teovl", "tebkbtn", "tesavebtn", "csvact", "btnload", "apply", "tesavever", "btnsaveas", "board"):
    _take(_i, r'<button [^>]*id="' + _i + r'"[^>]*>.*?</button>')
assert not _blk.strip(), "top bar: leftover " + _blk.strip()[:80]
_p = _parts
_new = ('\n    <div id="tbr1">' + _p["brand"] + _p["mode"] + _p["btnload"] + _p["recent"] + _p["tefile"] + _p["where"] + _p["clipchip"] + _p["teovl"] + _p["tebkbtn"] + _p["tesavebtn"] + '</div>'
        '\n    <div id="tbr2"><div class="tbg" id="tbl">' + _p["undo"] + _p["redo"] +
    '<button class="tb" id="seltype"><span class="sti on" data-st="select" title="Select"><svg viewBox="0 0 16 16"><path d="M4 1.5v11l2.8-2.6 1.7 4 2-.9-1.7-3.9h3.8z" fill="currentColor"/></svg></span>'
    '<span class="sti" data-st="marquee" title="Marquee select"><svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.6 2"/></svg></span> Selection type</button>'
    '<button class="tb" id="tewidgets" title="Widget page">Widgets</button><button class="tb" id="temixtop" title="Mixer">\U0001F39A Mixer</button>' +
        '<button class="tb" id="frtop" title="Find and replace targets, plugins, names, MIDI and controller mappings (Ctrl+H)">Find &amp; replace</button>' +
        '<div id="tools"><button class="tb" id="toolsbtn">Tools \u25be</button><div id="toolsmenu">' + _p["board"].replace('id="board"', 'id="board" data-rank="30"') + _p["csvact"].replace('id="csvact"', 'id="csvact" data-rank="40"') + '</div></div></div>'
        '<div class="tbg" id="tbr"><div class="tbg">' + _p["chgbtn"] + _p["teapply"] + _p["tecancel"] + '</div><div class="tbg" id="tbsave">' + _p["apply"] + _p["tesavever"] + _p["btnsaveas"] + '</div></div></div>\n  ')
out = out[:_a + len('<div id="top">')] + _new + out[_b:]
rep('\n  <div id="main">', '\n  <script>\n' + (_lib / 'topbar_tools.js').read_text(encoding='utf-8') + '\n  </script>\n  <div id="main">')

# ---- v0.19 Find & replace, build B: a widget kind swap lives in E.edits[uid] as kind / style (lib/find_replace_page.js: frRetypeSpec / frRetypePayload).
# cleanEdits drops it when it equals the file, layoutEdits leaves a rotary encoder's label out (it has none in the file), changes() lists it, the payload carries "retype".
rep('    if (e.dial){ if (b.kind!="steppeddial") delete e.dial;',
    '    if (e.kind!==undefined && e.kind===b.kind && (e.style==null || e.style===b.style || (e.kind=="slider" && !b.style && e.style=="fader"))){ delete e.kind; delete e.style; delete e.lab0; }\n'
    '    if (e.kind===undefined && e.lab0!==undefined) delete e.lab0;\n'
    '    if (e.loop!==undefined && (e.loop!==false)===(b.loop!==false)) delete e.loop;\n'
    '    if (e.dial){ if (b.kind!="steppeddial") delete e.dial;')
rep('if (e.label!==undefined) o.label = e.label; if (e.color && b.kind!="track")', 'if (e.label!==undefined && (frRetypeSpec(uid)||{}).to!="rotaryencoder") o.label = e.label; if (e.color && b.kind!="track")')
rep('    if (e.label!==undefined) parts.push(`renamed "${b.label||""}" → "${e.label}"`);',
    '    { const sp = frRetypeSpec(uid); if (sp) parts.push(frSwapWords(b, sp)); }\n'
    '    if (e.label!==undefined) parts.push(`renamed "${b.label||""}" → "${e.label}"`);')
rep('return {edits, actions, added, deleted, deletedClips, create, refs, deletedGroups: DG,', 'return {edits, actions, added, deleted, deletedClips, create, refs, deletedGroups: DG, retype: frRetypePayload(),')
# v0.20.008: every widget / clip kind can become every other one. What follows the kind of an object follows the kind it has NOW.
rep('    if (e.dial){ if (b.kind!="steppeddial") delete e.dial;', '    if (e.dial){ if ((e.kind||b.kind)!="steppeddial") delete e.dial;')
rep('if (e.gid!==undefined) parts.push(`moved to color', 'if (e.gid!==undefined && b.kind=="track") parts.push(`moved to color')
rep('function build(el, it, key, pw, ph){\n  const k = it.kind;',
    'const stateKind = {};\nfunction build(el, it, key, pw, ph){\n  const k = it.kind;\n  if (stateKind[key] && stateKind[key]!==k) delete state[key];   // the play state of the old kind means nothing to the new one\n  stateKind[key] = k;')
# a copy of a widget / clip that changed its kind is made new: the file's row it came from is of the old kind
rep('kind:it.kind, from:(a.from===undefined||a.from===null)?null:String(a.from), label', 'kind:it.kind, from:frCopyFrom(a, it), label')
rep('      group:it.group, content:"new, empty", filled:false, midiclip:it.midiclip, gestures:[], midi:[], flags:[],\n      notes:["New widget, duplicate of ',
    '      group:it.group, gid:it.kind=="track" ? trackGid(it) : undefined, loop:it.loop, content:"new, empty", filled:false, midiclip:it.midiclip, gestures:[], midi:[], flags:[],\n      notes:["New widget, duplicate of ', 2)
rep('(frRetypeSpec(uid)||{}).to!="rotaryencoder") o.label = e.label; if (e.color && b.kind!="track")', '!FR_NONAME.includes((frRetypeSpec(uid)||{}).to)) o.label = e.label; if (e.color && itemByUid(uid).kind!="track")')
rep('if ("feedback" in e && b.kind!="track") o.feedback = !!e.feedback; if (e.dial && b.kind=="steppeddial")', 'if ("feedback" in e && itemByUid(uid).kind!="track") o.feedback = !!e.feedback; if (e.dial && itemByUid(uid).kind=="steppeddial")')
# the plugin swap inside the popup: no instruction text
rep("""if (!R){ box.innerHTML = '<div class="hint">Pick the plugin to retire.</div>'; return; }""", """if (!R){ box.innerHTML = ''; return; }""")
rep("""use <b>'+esc(R.name)+'</b>. Pick the replacement above.</div>'; return; }""", """use <b>'+esc(R.name)+'</b></div>'; return; }""")

# ---- v0.19 build F: Find & replace types "Controller bindings" and "MIDI": a binding's new message is a staged hardware edit {retrig, ntrig}
rep('    if (FR.fpage!=null && FR.fpage>=0){ if (r.hw) return false;', '    if (FR.fpage!=null && FR.fpage>=0 && (typeof frFilterOn!="function" || frFilterOn("page"))){ if (r.hw) return false;')
rep('    if (e.pop){ out.push({pop:e.pop, prof:e.prof, to:e.to, from:e.from, devices:e.devices}); continue; }',
    '    if (e.retrig){ if (b && e.ntrig!==b.trig) out.push({retrig:true, prof:e.prof, dev:e.dev, i:e.i, trig:e.ntrig}); continue; }\n'
    '    if (e.pop){ out.push({pop:e.pop, prof:e.prof, to:e.to, from:e.from, devices:e.devices}); continue; }')
rep('    if (e.pop){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Controller profile", s:esc(e.label)}); continue; }',
    '    if (e.retrig){ if (b && e.ntrig!==b.trig) out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Controller \u00b7 "+esc(e.dname)+" \u00b7 "+esc(e.prof), s:esc(e.label)}); continue; }\n'
    '    if (e.pop){ out.push({uid:"__hw"+k, page:99, cls:"act", rev:"hw", t:"Controller profile", s:esc(e.label)}); continue; }')
rep('function hwDraftName(k){ const e = (E.hw||{})[k] || (E.hwd||{})[k]; return e ?',
    'function hwDraftName(k){ const e = (E.hw||{})[k] || (E.hwd||{})[k]; return e && e.retrig ? e.label : e ?')

# ---- v0.19 Find & replace, build A: the new popup (type, filters, hit list, Select ticked, Replace...) takes the place of frScan..frOpen
_fa = out.index("function frScan(){"); _fb = out.index("function frMenuScope(")
assert out.count("function frScan(){") == 1 and out.count("function frMenuScope(") == 1 and _fa < _fb, "find & replace: the old dialog was not found"
out = out[:_fa] + (_lib / 'find_replace_page.js').read_text(encoding='utf-8') + "\n" + out[_fb:]
# ---- TE-132: a Send MIDI target is picked from the same grouped list as type MIDI in Find & replace (frMidDests), everywhere
rep('  if (/^Play Group #/.test(s)) return "play_group";', '  if (tk.length == 1 && tk[0] == "midi_send_target") return "midi_send_target";   // a Color as MIDI target is a MIDI Color\n  if (/^Play Group #/.test(s)) return "play_group";')
rep('h += `<select data-subj>${RT.midiOut.map(x=>opt(x.subj, x.name, s)).join("")}${RT.midiOut.some(x=>x.subj==s)?"":opt(s,nameOfV3(s),s)}</select>`;', 'h += `<select data-subj>${frMidSelectHTML(s)}</select>`;')
rep('midi_send_target: RT.midiOut[0] && RT.midiOut[0].subj,', 'midi_send_target: (RT.midiOut[0] && RT.midiOut[0].subj) || (frMidDests().find(e=>e.subj && !e.why) || {}).subj,')
rep('  return {vals, list};\n}\nfunction renderMulti', '  return {vals, list, midi: k=="midi_send_target"};\n}\nfunction renderMulti')
rep('${tc.list.length?`<optgroup label="All">${tc.list.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join("")}</optgroup>`:""}</select>',
    '${tc.midi?frMidOptionsHTML(frMidDests(), ""):tc.list.length?`<optgroup label="All">${tc.list.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join("")}</optgroup>`:""}</select>')
# ---- TE-104: a plugin swap in the draft IS the new plugin in every view. mo() is what every view reads, so the identity is laid over it there;
# MO stays the file as it is (the Changes list's "old" side and the writer's source rows).
rep("function mo(id){ const x = E.mx||{};", r"""function teModName(o, id){ const u = ((window.LP_PLUGINS || {}).used || {})[id]; return o.module || (u && u.title) || ""; }
function teOrigin(id){ const p = ((E.mx||{}).p||{})[id]; return p && p.blobFrom ? String(p.blobFrom) : String(id); }   // the instance in the file whose plugin this one has
function teSwapped(o, src){   // o (a copy of an instance) takes the plugin of the file's instance src
  const s = MO[src]; if (!s) return o;
  if (o.t == "Effect"){ ["name", "comp", "builtin", "params", "noinfo"].forEach(k=>{ o[k] = s[k]; }); o.external = o.missing = o.unreadable = false; return o; }
  const old = teModName(o, o.id0), now = teModName(s, src) || s.name;
  if (!o.name || !old || o.name === old) o.name = now;   // a name typed by hand stays (the file keeps it too)
  o.module = s.module; o.comp = s.comp; return o; }
function mo(id){ const x = E.mx||{};""")
rep("if (b){ const p = x.p&&x.p[id]; return p ? Object.assign({}, b, p) : b; }",
    "if (b){ const p = x.p&&x.p[id]; if (!p) return b; const o = Object.assign({}, b, p); if (p.blobFrom){ o.id0 = String(id); teSwapped(o, p.blobFrom); delete o.id0; } if (p.lib && o.t=='Effect') o.external = o.missing = o.unreadable = o.noinfo = false; return o; }")
rep("const x = mxE(); if (x.add[id]) Object.assign(x.add[id], patch); else x.p[id] = Object.assign({}, x.p[id], patch); }",
    """const x = mxE(); const a = x.add[id];
  if (a){ if (patch.blobFrom && MO[patch.blobFrom]){ const src = String(patch.blobFrom); a.id0 = id; teSwapped(a, src); delete a.id0; a.copyOf = src; delete a.lib; }
    else Object.assign(a, patch); return; }
  const q = x.p[id] = Object.assign({}, x.p[id], patch);
  if (patch.lib){ delete q.blobFrom; delete q.dropResource; }                                          // one source at a time
  else if (patch.blobFrom && q.lib) ["lib","name","comp","module","params","builtin"].forEach(k=>delete q[k]);
  if (patch.blobFrom && String(patch.blobFrom) === String(id)){ delete x.p[id].blobFrom; delete x.p[id].dropResource; if (!Object.keys(x.p[id]).length) delete x.p[id]; } }""")
rep('function rpNames(id){ return Object.keys((MO[id]||{}).params||{}); }', 'function rpNames(id){ return Object.keys((mo(id)||{}).params||{}); }')
rep("""  Object.keys(MO).forEach(i=>{ const o = MO[i]; if (o.t!="Effect") return;
    const st = rpState(o),""", """  Object.keys(MO).concat(allFx().filter(f=>!MO[f])).forEach(i=>{ const o = mo(i) || MO[i]; if (o.t!="Effect") return;
    const st = rpState(o),""")
rep('function rpState(o){ // where an effect keeps its plugin state (see make_mixer_js.effect)', 'function rpState(o){ // where an effect keeps its plugin state (see make_mixer_js.effect)\n  if (!o) return "none";')
rep('const m = tok.match(/^(#\\d+)(:.*)?$/);\n    if (m){ const id = m[1].slice(1), par = m[2]||"", o = MO[id];',
    'const m = tok.match(/^(#\\d+)(:.*)?$/);\n    if (m){ const id = m[1].slice(1), par = m[2]||"", o = mo(id);')
# the Changes list: old plugin -> new plugin (the old side is the file's)
rep('const parts = Object.keys(p).map(k=>`${MXKEY[k]||k}: ${mxVal(k,b[k])} → ${mxVal(k,p[k])}`);',
    'const parts = Object.keys(p).filter(k=>k!="dropResource" && !(p.lib && ["name","comp","module","params","builtin"].includes(k))).map(k=>k=="lib"\n'
    '      ? `plugin: ${esc(b.t=="Effect" ? b.name : teModName(b, id) || b.name)} → ${esc(p.name || p.lib)}`\n'
    '      : k=="blobFrom"\n'
    '      ? `plugin: ${esc(b.t=="Effect" ? b.name : teModName(b, id) || b.name)} → ${esc(b.t=="Effect" ? MO[p[k]].name : teModName(MO[p[k]], p[k]) || MO[p[k]].name)}`\n'
    '      : `${MXKEY[k]||k}: ${mxVal(k,b[k])} → ${mxVal(k,p[k])}`);')
rep('t = `Effect ${b.name}${fxLetter(id)}', 't = `Effect ${mo(id).name}${fxLetter(id)}')
# the mixer's own "Plugin" list: only instances that still have their file plugin can be the source
rep('Object.keys(MO).filter(i=>MO[i].t=="Effect" && !MO[i].noinfo && i!=id)', 'Object.keys(MO).filter(i=>MO[i].t=="Effect" && !MO[i].noinfo && i!=id && teOrigin(i)==i)')
rep('const cur = (MO[id]||{}).comp, seen', 'const cur = (mo(id)||{}).comp, seen')
# MIDI destinations store the target plugin's name: follow a swap of that strip (the target itself stays)
rep("function teOrigin(id){", """function teDestName(o){ if (o.t=="CoreMIDIDestination") return o.name; if (o.t=="GroupMIDIDestination" && !o.group) return "MIDI color"; const a = mxStrips("PluginAudioSource").find(i=>mo(i).au === o.target); if (a && fxLetter(a)) return mxName(a); const s = Object.keys(MO).find(i=>MO[i].au === o.target && teOrigin(i) !== i); return s ? mxName(s) : o.targetName || mxAuName(o.target); }
function teOrigin(id){""")
rep('"AUv3 "+(dd.targetName||mxAuName(dd.target))', '(dd.t=="CoreMIDIDestination" ? "" : "AUv3 ")+teDestName(dd)')
rep('"AUv3 "+(o.targetName||mxAuName(o.target))', '(o.t=="CoreMIDIDestination" ? "" : "AUv3 ")+teDestName(o)')
rep('${o.group?mxName(o.group):o.targetName}', '${o.group?mxName(o.group):teDestName(o)}')
rep('${b.group?mxName(b.group):b.targetName}', '${b.group?mxName(b.group):teDestName(b)}')
# the Plugins page: library entry / "what the file uses" of the plugin an instance has now
rep("return (PL.used[o.copyOf] || {}).key || null; }", "return (PL.used[teOrigin(o.copyOf)] || {}).key || null; }")
rep("return (PL.used[fid] || {}).key || null;\n  }", "return (PL.used[teOrigin(fid)] || {}).key || null;\n  }")
rep("else return PL.used[o.copyOf] || null; }", "else return PL.used[teOrigin(o.copyOf)] || null; }")
rep("return PL.used[id] || null;\n  }", "return PL.used[teOrigin(id)] || null;\n  }")
rep("(PL.used[f] || {}).known", "(PL.used[teOrigin(f)] || {}).known")
rep("JSON.parse(JSON.stringify(MO[src.copyOf]))", "JSON.parse(JSON.stringify(mo(src.copyOf)))")
rep("const name = src.copyOf ? MO[src.copyOf].name : (LIB[src.lib] || {}).name;\n    commit", "const name = src.copyOf ? mo(src.copyOf).name : (LIB[src.lib] || {}).name;\n    commit", count=2)
rep("h(MO[V.sel.copyOf].name)", "h(mo(V.sel.copyOf).name)")
# TE-114: an action may only be pointed at a NEW effect when the writer turns its temporary id into the real one
rep("const FR_FAMILY = ", "const TE_WRITER_NEW_FX = %s;\nconst FR_FAMILY = " % ("true" if "TE_NEW_FX_IN_ACTIONS" in (_lib / "lp_push05.py").read_text(encoding="utf-8") else "false"))


# TE-151: a MIDI destination that stores no color is "MIDI color", not a deleted object
rep('label:(dd.t=="GroupMIDIDestination" ? mxName(dd.group) : ', 'label:(dd.t=="GroupMIDIDestination" ? (dd.group ? mxName(dd.group) : teDestName(dd)) : ')
rep('o.t=="GroupMIDIDestination"?"color "+mxName(o.group):', 'o.t=="GroupMIDIDestination"?(o.group ? "color "+mxName(o.group) : teDestName(o)):')
# TE-110: the kind of one clip is said by teKindName ("Audio loop" ...) wherever one widget's / clip's kind is printed
out, n_kind = _re.subn(r"""KINDNAME\[(itemByUid\(u\)|items\[0\]|[A-Za-z_.]+)\.kind\](?:\s*\|\|\s*(?:\1\.kind\b|"widget"|'widget'))*""", r"teKindName(\1)", out)
assert n_kind >= 15, n_kind


def write_page(path, text):
    """Never leaves a half-written page: written to a temporary file next to it, then swapped in at once.
    Unchanged content is not written at all (the server and many tests run this while others read the page)."""
    data = text.replace("\n", os.linesep).encode("utf-8")   # the same bytes write_text made
    same = lambda: path.is_file() and path.read_bytes() == data
    if same():
        return
    fd, tmp = tempfile.mkstemp(prefix=".page_", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        for attempt in range(50):
            try:
                os.replace(tmp, path)
                return
            except PermissionError:          # Windows: not allowed while somebody has the page open for reading
                if same():                   # another process already swapped in the same page
                    return
                if attempt == 49:
                    raise
                time.sleep(0.02)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


# ---- TE-157: where the page showed a kind's internal id, the Info widget shows its name
rep('track:"Track / clip"};', 'track:"Track / clip"};\nconst teRawKind = k=>k=="tutorial" ? KINDNAME.tutorial : k;')
rep('track:"Track / clip"};', 'track:"Clip"};')   # SW-28: the kind of several clips is shown as "Clip"
rep(':esc(it.kind)}</div>`;', ':esc(teRawKind(it.kind))}</div>`;')
rep('${esc(it.kind)}</span>', '${esc(teRawKind(it.kind))}</span>')
rep('it.label||it.kind}: ${b.g}', 'it.label||teRawKind(it.kind)}: ${gWord(b.g)}', 2)
rep('(it.label||it.kind) : u;', '(it.label||teRawKind(it.kind)) : u;')
rep("'new ' + a.kind + ' \"'", "'new ' + teRawKind(a.kind) + ' \"'", 3)

# ---- v0.20 build 11: TE-158 (copy / paste one action), TE-159 (several widgets get the one-widget choices), TE-161 (Copy / Paste color)
def between(a, b, new):
    """Replace from `a` (included) up to `b` (excluded)."""
    global out
    assert out.count(a) == 1 and out.count(b) == 1 and out.index(a) < out.index(b), f"block not found: {a[:60]!r} .. {b[:60]!r}"
    out = out[:out.index(a)] + new + out[out.index(b):]


# targetUI takes the actions of every selected widget: tick lists show on / half / off over all of them
rep('function targetUI(it, B, a, i, r){', 'function targetUI(it, B, a, i, r, acts){\n  acts = acts || [a];')
rep("""    h += `<div class="tsum">${ids.length? esc(nameOfV3(s)) :""", """    const allIds = acts.map(x=>teClipIds(x.subj)), nS = new Set(acts.map(x=>x.subj||"")).size, nOn = id=>allIds.filter(l=>l.includes(String(id))).length;
    h += `<div class="tsum">${nS>1 ? '<span class="mixed">mixed ('+nS+')</span>' : ids.length? esc(nameOfV3(s)) :""")
rep('on = listed.filter(c=>ids.includes(c.id)).length;', 'on = listed.filter(c=>nOn(c.id)==acts.length).length, any = listed.filter(c=>nOn(c.id)>0).length;')
rep('data-pall="0" ${on?"":"disabled"}', 'data-pall="0" ${any?"":"disabled"}')
rep('data-clip="${c.id}" ${ids.includes(c.id)?"checked":""}', 'data-clip="${c.id}" ${teTick(nOn(c.id), acts.length)}')
rep('${ids.length} chosen · Select all', '${nS>1?"mixed":ids.length} chosen · Select all')
rep('class="${c.id==cid?"on":""}" style="background:${c.color}"><em>', 'class="${acts.every(x=>(String(x.subj||"").match(/^Group #(\\d+)(:AUDIO)?$/)||[])[1]==c.id)?"on":""}" style="background:${c.color}"><em>')
rep('h += teProfHtml(a, pickKey);', 'h += teProfHtml(a, pickKey, acts);')
rep('if (isGhost(s)) h += `<div class="ghostl">', 'if (acts.some(x=>isGhost(x.subj||""))) h += `<div class="ghostl">')
# the one-widget card: MIDI message, timing and the handlers are the shared ones (lib/card_shared_page.js)
between('  let midi = "";\n  if (a.act=="Send MIDI")', '  const rawKeys = teRawKeys(a, r, B.g)', '  const midi = teMidiHtml(a);\n')
between('    <label>Timing</label><select data-f="t">', '  </div>`;\n}\nfunction makeActionR', '    ${teTimingHtml(a)}\n')
rep('<button data-op="dup" title="Duplicate this action">⧉</button>', '<button data-op="dup" title="Duplicate this action">⧉</button><button data-acopy="${i}" title="Copy this action">Copy</button>${teActPasteBtn(B.g, i)}')
between('    on("[data-f]","onchange", f=>upd(b=>{ const a=b.a[i], k=f.dataset.f;', '  });\n}\n\nnameOf = nameOfV3;', """    teCardWire(card, {multi:false, acts:[A()], pickKey, page:it.page, edit: fn=>upd(b=>fn(b.a[i])), target: v=>upd(b=>{ teSetSubj(b.a[i], v); }),
      act: name=>upd(b=>{ const r=RA.find(x=>x.name==name); if(!r) return; const na=makeActionR(r); na.t=b.a[i].t; b.a[i]=na; openPick=null; })});
""")
# the several-widgets card
between('  groups.forEach((grp, gi)=>{\n    const k = grp.hits.length', '  h += `<div class="acts" style="margin-top:6px"><button class="tb" id="maddall">', '  groups.forEach((grp, gi)=>{ h += teMultiCard(grp, gi, items); });\n')
between('    const t = card.querySelector("[data-mt]")', '    const rm = card.querySelector("[data-mrm]")', '    teMultiWire(card, grp);\n')
# paste below one action: the same paste (and its color / bus question), put at a position
rep('  commit(()=>{ E.drafts = E.drafts||{};\n    if (opt.work)', '  if (clip.at !== undefined) mode = "add";\n  commit(()=>{ E.drafts = E.drafts||{};\n    if (opt.work)')
rep('if (ex && mode=="add") ex.a.push(...clone(b.a)); else if (ex)', 'if (ex && clip.at !== undefined){ teColOp(uid, b.g, "ins", clip.at, b.a.length, ex.a); ex.a.splice(clip.at, 0, ...clone(b.a)); } else if (ex && mode=="add") ex.a.push(...clone(b.a)); else if (teColOp(uid, b.g, "reset"), ex)')
rep('<div class="sprow">Mode: ', '<div class="sprow"${SP.clip.at!==undefined?\' style="display:none"\':""}>Mode: ')
# Copy color / Paste color in the right-click menu (lib/copy_widgets.js)
rep('d.onclick=()=>{hideMenu();f();};M.appendChild(d);});\n  } else {', 'd.onclick=()=>{hideMenu();f();};M.appendChild(d);});\n    teColorMenu(it, M);\n  } else {')
rep('\n</script>\n</body', '\n' + (_lib / 'card_shared_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
# Copy / replace / delete actions in the Actions tab and the gesture right-click menus (lib/action_menu_page.js)
rep('(add)</button>`:""}</div>`;\n  const addg', '(add)</button>${teReplaceBtns()}`:""}</div>`;\n  const addg')
rep('const mp = P.querySelector("#mpaste"); if (mp) mp.onclick = ()=>pasteActions(items.map(i=>i.uid),"add");\n',
    'const mp = P.querySelector("#mpaste"); if (mp) mp.onclick = ()=>pasteActions(items.map(i=>i.uid),"add");\n  teReplaceWire(P, items);\n')
rep('const mg = P.querySelector("#mgest"); if (mg) mg.onchange = ()=>{ mSelG = mg.value; renderPanel(); };',
    'const mg = P.querySelector("#mgest"); if (mg){ mg.onchange = ()=>{ mSelG = mg.value; renderPanel(); }; mg.oncontextmenu = e=>teMultiGestureMenu(e, items, mg.value); }')
rep('<button class="tb" id="delg">Remove gesture "${esc(gLabel(it,B.g))}"</button></div>`;', '<button class="tb" id="delg">Remove gesture "${esc(gLabel(it,B.g))}"</button></div>` + teOneRow(L.length);')
rep('  teColWire(P, uid, B);\n', '  teColWire(P, uid, B);\n  teOneWire(P, it, L);\n')
rep('P.querySelector("#delg").onclick = ()=>{ setDraft(uid, L2=>{ const i=L2.findIndex(x=>x.g===selG); if(i>=0) L2.splice(i,1); }); toast("Gesture removed","Ctrl+Z = undo"); };',
    'P.querySelector("#delg").onclick = ()=>teGestureRemove(uid, selG);')
rep('\n</script>\n</body', '\n' + (_lib / 'action_menu_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- TE-176: an AUv3 instrument / MIDI plugin strip that was renamed is written (lp_push05.MX_PATCH_TYPES)
rep('  PluginAudioSource:["gain",', '  PluginAudioSource:["name","gain",')
rep('  PluginMIDISource:["gain",', '  PluginMIDISource:["name","gain",')

# ---- TE-163: duplicate / copy / paste whole mixer strips (lib/strip_copy_page.js; last: it wraps the finished menus)
rep('\n</script>\n</body', '\n' + (_lib / 'strip_copy_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('\n</script>\n</body', '\n' + (_lib / 'replace_fx_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')   # SW-06: after strip_copy_page (uses teWithMenu)

# ---- SW-10 / SW-11: the filterable action type list; "+ Add action" asks for the kind first (lib/type_list_page.js; last: it wraps renderActions)
rep('\n</script>\n</body', '\n' + (_lib / 'type_list_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- TE-186: one marquee for every view (lib/marquee_page.js) + the Mixer's use of it
rep('\n</script>\n</body', '\n' + (_lib / 'marquee_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')
rep('\n</script>\n</body', '\n' + (_lib / 'mixer_marquee_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- v0.22.002 top row (lib/toprow_page.js): tooltip delay, Zoom, cancel for a Windows file window
rep('\n</script>\n</body', '\n' + (_lib / 'toprow_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- TE-195: target and parameter fields with their own entries in the searchable list (lib/target_lists_page.js)
rep('\n</script>\n</body', '\n' + (_lib / 'target_lists_page.js').read_text(encoding='utf-8') + '\n</script>\n</body')

# ---- TE-205: no change row for something that is gone (lib/mixer_new_page.js teMxGone)
rep('for (const id in x.p){ if (isDelMx(id) || !MO[id]) continue;', 'for (const id in x.p){ if (isDelMx(id) || !MO[id] || teMxGone(id)) continue;')

# ---- TE-189: Problems entries for parameters a plugin does not have (lib/replace_fx_page.js)
rep('const probTotal = ()=>probCounts().ghost;', 'const probTotal = ()=>probCounts().ghost + (probCounts().gonepar || 0) + teGoneOther().length;')
rep('h += sec("ghost") + `<div class="k">Worth a look</div>`', 'h += sec("ghost") + sec("gonepar") + `<div class="k">Worth a look</div>`')
rep('${k=="onoff" ? "" : `<button class="tb tbs" data-fxall=', '${k=="onoff" || k=="gonepar" ? "" : `<button class="tb tbs" data-fxall=')
rep('· ${L.length} widget(s)${extra}</div>', '· ${L.length} widget(s)${k=="gonepar" ? teGoneCount() : extra}</div>')
rep('} else if (op) body = L.map(([u,f])=>row(u, esc(k=="nostate"', '} else if (k=="gonepar"){ if (op) body = L.map(([u,f])=>row(u, teGoneText(itemByUid(u), f))).join("") + teGoneRows(); }\n    else if (op) body = L.map(([u,f])=>row(u, esc(k=="nostate"')
rep('  if (k=="noaction"){ d = "Touching it', '  if (k=="gonepar"){ d = teGoneText(it, f); b = `<button class="tb tbs" data-fx="ghostpick" data-g="${esc(f.list[0].g)}">Pick a new target →</button>`; }\n  if (k=="noaction"){ d = "Touching it')
rep('// binding\n  const only = P.querySelector("#ponly");', '// binding\n  teGoneBind(P);\n  const only = P.querySelector("#ponly");')

write_page(here / "editor_core.template.html", out)
print("ok", len(out))
