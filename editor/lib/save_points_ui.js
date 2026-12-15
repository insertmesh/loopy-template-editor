/* ---- 23_save_points: the save points list / trim / remove all ----
   TE.savePoints = [{id, date (UTC ISO), size, entries}] oldest first. Removing save points is a normal pending change now (E.savePts =
   {keep, remove, total}): it waits for "Apply to draft", is listed in Changes with the warning "Loopy can't undo this" and is done by the
   next save (Save project / Save new version / Save as new project). It never saves on its own.
   Every kind of project file (a normal .lpproj, a Files-app zip, a package folder) is saved like any other file now. */
function spFmtDate(iso){ if (!iso) return "(no date)"; const d = new Date(iso);
  return d.toLocaleString(undefined, {year:"numeric", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit"}); }
function spMB(n){ return (n/1048576).toFixed(1)+" MB"; }
// Save points dialog
function openSavePoints(){
  const B = document.getElementById("mbox"), S = TE.savePoints||[], n = S.length;
  const total = S.reduce((a,x)=>a+x.size, 0);
  const rows = S.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(spFmtDate(x.date))}</td><td style="text-align:right;padding-left:14px">${spMB(x.size)}</td></tr>`).reverse().join("");
  const staged = E.savePts;
  B.innerHTML = `<h2>Save points: ${n}</h2>
    <div class="hint">Loopy keeps older states inside the file; each one makes it bigger (${spMB(total)} in all, unpacked). Every save in this editor keeps them byte for byte.
    Newest first. Restoring one is done in Loopy. On the iPad, Loopy shows them after you make one save point by hand.</div>
    ${n?`<table class="sptab" style="margin:8px 0;border-collapse:collapse;font-size:13px"><tr><th>#</th><th style="text-align:left;padding:0 14px">Saved</th><th>Size</th></tr>${rows}</table>`:`<div class="hint" style="margin:10px 0">This file has no save points.</div>`}
    ${staged?`<div class="warn">Already in your changes: remove ${staged.remove} save point(s), keep the newest ${staged.keep}. Remove that entry in the Changes list first if you want something else.</div>`:""}
    ${n && !staged?`<div class="row" style="gap:8px;align-items:center">Keep the newest <input id="spkeep" type="number" min="0" max="${n}" value="${Math.max(0,n-1)}" style="width:56px">
      <button class="tb" id="sptrim">Trim…</button><button class="tb" id="spall">Remove all…</button></div>`:""}
    <div class="row"><button class="tb" id="spclose">Close</button></div>`;
  document.getElementById("modal").style.display = "flex";
  document.getElementById("spclose").onclick = closeModal;
  const t = document.getElementById("sptrim"); if (t) t.onclick = ()=>spConfirm(+document.getElementById("spkeep").value);
  const a = document.getElementById("spall"); if (a) a.onclick = ()=>spConfirm(0);
}
function spConfirm(keep){
  const S = TE.savePoints||[], n = S.length;
  if (!(keep >= 0 && keep <= n && Math.floor(keep) === keep)){ teError("Keep must be a whole number from 0 to "+n+"."); return; }
  const k = n - keep;
  if (!k){ toast("Nothing to remove", "The file keeps all "+n+" save point(s)."); return; }
  const B = document.getElementById("mbox"), gone = S.slice(0, k);
  B.innerHTML = `<h2>Remove ${k} save point${k>1?"s":""}?</h2>
    <div class="warn"><b>${k} of ${n}</b> save point${k>1?"s":""} will be removed from <code>${esc(TE.file)}</code>${keep?`, the newest ${keep} stay`:""}.
    <b>Loopy can't undo this</b>: the iPad can no longer go back to ${k>1?"these states":"this state"}. Save project and Save new version keep an archive copy of the old file; Save as new project leaves the old file as it is.</div>
    <div class="hint">Removed: ${gone.map(x=>esc(spFmtDate(x.date))).join(" · ")}<br>Audio and plugin files that only ${k>1?"these":"this"} save point${k>1?"s":""} used go too; anything the project or a kept save point uses stays.<br>
    Nothing happens now: this goes into your changes (Apply to draft, then save).</div>
    <div class="row"><button class="tb" id="spno">Cancel</button><button class="tb primary" id="spyes">Add to my changes</button></div>`;
  document.getElementById("spno").onclick = closeModal;
  document.getElementById("spyes").onclick = ()=>{
    commit(()=>{ E.savePts = {keep:keep, remove:k, total:n}; });
    closeModal(); toast("Save point removal added", k+" save point(s) · it is written when you save. Ctrl+Z = undo.");
  };
}
(function(){
  const sa = document.getElementById("btnsaveas"); if (!sa) return;
  const b = document.createElement("button");
  b.className = "tb"; b.id = "btnsp";
  b.textContent = "Save points (" + (TE.savePoints||[]).length + ")…";
  b.title = "Loopy's save points inside this file: list them, trim to the newest N, or remove all (template building)";
  b.onclick = openSavePoints;
  sa.insertAdjacentElement("afterend", b);
})();
