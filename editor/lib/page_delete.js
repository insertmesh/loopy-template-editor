/* ---- 24_ui_fixes (2026-12-08): Delete page from the page right-click menu ----
   Uses the iPad-proven writer path (R9/R10): payload deletedScenes [page ids] + withClips (+ orphanClips if ticked).
   A page is staged in E.deletedScenes = [{sid, name, clips, widgets, orphans?}] → Changes row (↶ = undo) → one save.
   The page stays in the page column (dimmed, red ✕) until you save, so page numbers in the session don't move. */
const ORPH = Number((window.TE||{}).orphanClips)||0;   // clips no page lists (server count) → optional orphanClips
function teOrphansStaged(){ return (E.deletedScenes||[]).some(x=>x.orphans); }
function teDelSids(){ return (E.deletedScenes||[]).map(x=>String(x.sid)); }
function tePageDeleted(i){ const p = D.pages[i]; return !!(p && p.sid!=null && teDelSids().includes(String(p.sid))); }
function tePageCounts(i){
  const base = (BASE[i]||[]).filter(b=>!(E.edits[b.uid]&&E.edits[b.uid].deleted));
  const clips = base.filter(b=>b.kind=="track").length;
  const fresh = E.added.filter(a=>a.page===i && !(E.edits[a.uid]&&E.edits[a.uid].deleted)).length;
  return {clips, widgets: base.length-clips, fresh};
}
function teDeletePage(i){
  const p = D.pages[i]; if (!p) return;
  if (p.isNew || p.sid==null) return toast("New page", "It is not in the file yet, so it needs no delete: remove it from the Changes list (✕) or press Ctrl+Z. Deleting a page works after the file was saved.");
  if (tePageDeleted(i)) return toast("Already staged", "\""+p.name+"\" is deleted at the next save. ↶ in Changes = keep it.");
  const left = D.pages.filter((q,j)=>!q.isNew && q.sid!=null && j!==i && !tePageDeleted(j)).length;
  const B = document.getElementById("mbox"); B.className = "box";
  const c = tePageCounts(i), close = `<button class="tb" id="dpcancel">Cancel</button>`;
  let body;
  if (!left) body = `<div class="warn">⚠ This is the last page in the file. A Loopy project needs at least one page, so it can't be deleted.</div>
    <div class="row">${close}</div>`;
  else if (c.fresh) body = `<div class="warn">⚠ This page has <b>${c.fresh}</b> new item(s) that are not saved yet. Delete them first, or save, then delete the page.</div>
    <div class="row">${close}</div>`;
  else body = `<div class="hint">Page <b>"${esc(p.name)}"</b> holds <b>${c.widgets}</b> widget(s) and <b>${c.clips}</b> clip(s).</div>
    <ul class="hint" style="margin:6px 0 6px 18px;padding:0">
      <li>Its widgets go with it (their touch actions, hardware bindings and text labels too).</li>
      ${c.clips?`<li><b>Its ${c.clips} clip(s) are deleted too</b>, with their recordings' playback rows and layers, and are taken out of their colours in the mixer.</li>`:""}
      <li>Controller-profile bindings that switch to this page are removed.</li></ul>
    ${c.clips?`<div class="hint" style="font-size:11px">To keep the clips, delete the page in Loopy instead.</div>`:""}
    ${(ORPH && !teOrphansStaged())?`<label class="pitem" style="color:#ddd"><input type="checkbox" id="dporph"> Also remove the <b>${ORPH}</b> clip(s) that sit on no page
      <span class="hint">— left-overs no page shows. If one of them is still used elsewhere, the save is refused and nothing is written.</span></label>`:""}
    <div class="warn" id="dpglobal" style="display:none"></div>
    <div id="iubox"></div>
    <div class="hint">Nothing is written now: the delete waits in Changes (↶ or Ctrl+Z = undo) until you save.</div>
    <div class="row">${close}<button class="tb primary" id="dpgo" style="background:#ff4a5a;border-color:#ff4a5a">${c.clips?`Delete the page and its ${c.clips} clip(s)`:"Delete the page"}</button></div>`;
  B.innerHTML = `<h2>🗑 Delete page "${esc(p.name)}"</h2>` + body;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("dpcancel").onclick = closeModal;
  const go = document.getElementById("dpgo"); if (!go) return;
  if (typeof teGlobalDelBox === "function") teGlobalDelBox(i);   // warning about global profiles (page_order.js); nothing is rewritten
  go.onclick = ()=>{
    const ob = document.getElementById("dporph"), orph = !!(ob && ob.checked && ORPH);
    commit(()=>{ E.deletedScenes = (E.deletedScenes||[]).filter(x=>String(x.sid)!==String(p.sid));
      const d = {sid:String(p.sid), name:p.name, clips:c.clips, widgets:c.widgets}; if (orph) d.orphans = ORPH;
      E.deletedScenes.push(d); });
    closeModal();
    const nxt = D.pages.findIndex((q,j)=>!tePageDeleted(j)); if (cur===i && nxt>=0) show(nxt);
    toast("Page staged for delete", "\""+p.name+"\" — "+c.widgets+" widget(s), "+c.clips+" clip(s); written when you save. Ctrl+Z = undo.");
  };
  if (typeof iuEmbed == "function") iuEmbed(go, ()=>{ E.deletedScenes = (E.deletedScenes||[]).concat([{sid:String(p.sid), name:p.name, clips:c.clips, widgets:c.widgets}]); }, []);   // TE-123: still in use? asked here, in the same dialog
}
// page menu entry
const _teDpMenu0 = tePageMenu;
tePageMenu = function(i, e){
  const p = D.pages[i]; if (!p) return;
  const _mx = mxMenu;
  mxMenu = function(ev, title, items){
    mxMenu = _mx;
    items = items.slice();
    if (tePageDeleted(i)) items.push("-", ["↶ Keep this page (undo the delete)", ()=>commit(()=>{
      E.deletedScenes = (E.deletedScenes||[]).filter(x=>String(x.sid)!==String(p.sid)); })]);
    else if (p.isNew || p.sid==null) items.push("-", ["🗑 Delete page — only after the new page was saved (until then: ✕ in the Changes list)", null, "h"]);
    else items.push("-", ["🗑 Delete page…", ()=>teDeletePage(i)]);
    return _mx(ev, title, items);
  };
  try { return _teDpMenu0(i, e); } finally { mxMenu = _mx; }
};
// Changes rows (their ↶ is wired in make_page.py: the "__ds" case of the Changes-tab click handler)
function teKeepPage(uid){ const s = String(uid).slice(4);
  commit(()=>{ E.deletedScenes = (E.deletedScenes||[]).filter(x=>String(x.sid)!==s); }); }
const _teDpChanges0 = changes;
changes = function(){
  const out = _teDpChanges0();
  (E.deletedScenes||[]).forEach(d=>out.unshift({uid:"__ds"+d.sid, page:D.pages.findIndex(q=>String(q.sid)===String(d.sid)), cls:"del",
    t:"Delete page \""+d.name+"\"",
    s:d.widgets+" widget(s)"+(d.clips?" + "+d.clips+" clip(s)":"")+" removed when you save, with the page's Project.scenes entry and page-switch bindings"+
      (d.orphans?"; also the "+d.orphans+" clip(s) on no page":"")}));
  return out;
};
// payload: deletedScenes + withClips; edits / actions on the deleted pages' objects are dropped (the writer deletes them)
const _teDpPayload0 = buildPushPayload;
buildPushPayload = function(){
  const P = _teDpPayload0.apply(this, arguments), DS = E.deletedScenes||[];
  if (!DS.length) return P;
  const gonePg = new Set(D.pages.map((q,j)=>tePageDeleted(j)?j:-1).filter(j=>j>=0));
  const goneUid = new Set(); gonePg.forEach(j=>(BASE[j]||[]).forEach(b=>goneUid.add(String(b.uid))));
  ["edits","actions"].forEach(k=>{ if (P[k]) for (const u of Object.keys(P[k])) if (goneUid.has(String(u))) delete P[k][u]; });
  if (P.deleted) P.deleted = P.deleted.filter(u=>!goneUid.has(String(u)));
  P.deletedScenes = DS.map(d=>Number(d.sid));
  if (DS.some(d=>d.clips)) P.withClips = true;
  if (DS.some(d=>d.orphans)) P.orphanClips = true;
  return P;
};
// look: dimmed page button with a red ✕, and a banner on the page itself
const _teDpRender0 = render;
render = function(){
  _teDpRender0.apply(this, arguments);
  const st = document.getElementById("stage"); let bn = document.getElementById("pgdelbanner");
  if (tePageDeleted(cur)){
    if (!bn){ bn = document.createElement("div"); bn.id = "pgdelbanner"; st.appendChild(bn); }
    bn.innerHTML = "🗑 This page is deleted at the next save. Right-click its page button → Keep this page, or ↶ in Changes.";
  } else if (bn) bn.remove();
  [...document.querySelectorAll("#pagebar button[data-pg]")].forEach(b=>b.classList.toggle("pgdel", tePageDeleted(+b.dataset.pg)));
};
