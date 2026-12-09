/* ---- 23_save_points: iPad-saved projects, save points list / trim / remove all, archive version ---- */
// TE.kind: "zip" (a normal .lpproj), "fileszip" (Files-app zip of an iPad-saved project) or "folder"
// (a Loopy package folder). The editor never writes the last two: Save goes to a new .lpproj (Save as).
// TE.savePoints = [{id, date (UTC ISO), size, entries}] oldest first. TE.archive / TE.version: RELEASE files
// are backed up as archive\<name>_v<version>.lpproj; the version comes from the Settings-page text widget.
function spFmtDate(iso){ if (!iso) return "(no date)"; const d = new Date(iso);
  return d.toLocaleString(undefined, {year:"numeric", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit"}); }
function spStamp(){ const d = new Date(), z = n=>String(n).padStart(2,"0");   // local time, like the server's backup name
  return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate())+"_"+z(d.getHours())+z(d.getMinutes())+z(d.getSeconds()); }
function spMB(n){ return (n/1048576).toFixed(1)+" MB"; }
function spPending(){ try { return (typeof changes==="function") ? changes().length : 0; } catch(e){ return 0; } }
function teBackupText(stamp){   // HTML for the "Archive:" line of the save dialogs (Samuel 2026-12-08: no _backups any more)
  if (!TE.archive) return "none: only templates in a RELEASE folder get an archive copy";
  const v = TE.version || TE.versionAsked;
  return "<code>"+esc(TE.path.replace(/[\\/][^\\/]*$/, "")+"\\archive\\"+TE.stem+"_v"+(v||"?")+".lpproj")+
    "</code> (one copy per version, the newest state; keeps the 5 newest + every x.0)";
}
// iPad-saved source: "Save to project file…" becomes Save as (a new normal .lpproj next to it)
(function(){
  if (TE.kind === "zip") return;
  const a = document.getElementById("apply");
  a.textContent = "Save as .lpproj…";
  a.title = "This project was saved by Loopy on the iPad (" + (TE.kind==="folder" ? "package folder" : "Files-app zip") +
    "). The editor never writes it: Save makes a new normal .lpproj, suggested: " + (TE.saveAsName||"");
  a.onclick = ()=>document.getElementById("btnsaveas").onclick();
  const c = document.getElementById("tefile");
  if (c) c.innerHTML += ' · <span title="Opened read-only. Save writes a new .lpproj; the source stays as it is.">📱 iPad-saved, read-only</span>';
})();
// RELEASE templates: ask for the version once when no version widget is found
(function(){
  const a = document.getElementById("apply"); if (!TE.archive || TE.kind !== "zip") return;
  const open0 = a.onclick;
  a.onclick = ()=>{
    if (!TE.version && !TE.versionAsked){
      const v = prompt("This template is archived as archive\\"+TE.stem+"_v<version>.lpproj before it is overwritten.\n"+
        "No version text widget (like 'v0.3') was found on its pages.\nVersion of the file as it is now (before this save):", "");
      if (v === null) return;
      if (!/^\s*v?\d+\.\d+\s*$/i.test(v)){ teError("A version looks like 0.3 or 1.0. Nothing was saved."); return; }
      TE.versionAsked = v.trim().replace(/^v/i, "");
    }
    open0();
  };
  const doPush0 = doPush;
  doPush = function(LE){ return doPush0(TE.versionAsked ? Object.assign({}, LE, {version: TE.versionAsked}) : LE); };
})();
// Save points dialog
function openSavePoints(){
  const B = document.getElementById("mbox"), S = TE.savePoints||[], n = S.length;
  const total = S.reduce((a,x)=>a+x.size, 0);
  const rows = S.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(spFmtDate(x.date))}</td><td style="text-align:right;padding-left:14px">${spMB(x.size)}</td></tr>`).reverse().join("");
  const ro = TE.kind !== "zip";
  B.innerHTML = `<h2>Save points: ${n}</h2>
    <div class="hint">Loopy keeps older states inside the file; each one makes it bigger (${spMB(total)} in all, unpacked). Every save in this editor keeps them byte for byte.
    Newest first. Restoring one is done in Loopy. On the iPad, Loopy shows them after you make one save point by hand.</div>
    ${n?`<table class="sptab" style="margin:8px 0;border-collapse:collapse;font-size:13px"><tr><th>#</th><th style="text-align:left;padding:0 14px">Saved</th><th>Size</th></tr>${rows}</table>`:`<div class="hint" style="margin:10px 0">This file has no save points.</div>`}
    ${ro?`<div class="warn">This is an iPad-saved project (read-only). Save it as a .lpproj first, then trim there.</div>`:""}
    ${n && !ro?`<div class="row" style="gap:8px;align-items:center">Keep the newest <input id="spkeep" type="number" min="0" max="${n}" value="${Math.max(0,n-1)}" style="width:56px">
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
  const P = spPending();
  if (P){ teError("You have "+P+" pending change(s). Save or undo them first: removing save points is its own save, and the editor reloads afterwards."); return; }
  const B = document.getElementById("mbox"), gone = S.slice(0, k);
  B.innerHTML = `<h2>Remove ${k} save point${k>1?"s":""}?</h2>
    <div class="warn"><b>${k} of ${n}</b> save point${k>1?"s":""} will be removed from <code>${esc(TE.file)}</code>${keep?`, the newest ${keep} stay`:""}.
    This <b>can't be undone in Loopy</b>: the iPad can no longer go back to ${k>1?"these states":"this state"}. ${TE.archive ? "Only the archive copy made now still holds "+(k>1?"them":"it")+"." : "<b>No copy is kept</b>: only templates in a RELEASE folder are archived."}</div>
    <div class="hint">Removed: ${gone.map(x=>esc(spFmtDate(x.date))).join(" · ")}<br>Audio and plugin files that only ${k>1?"these":"this"} save point${k>1?"s":""} used go too; anything the project or a kept save point uses stays.<br>
    Archive: ${teBackupText(spStamp())}</div>
    <div class="row"><button class="tb" id="spno">Cancel</button><button class="tb primary" id="spyes">Remove ${k} save point${k>1?"s":""}</button></div>`;
  document.getElementById("spno").onclick = closeModal;
  document.getElementById("spyes").onclick = ()=>{
    if (TE.archive && !TE.version && !TE.versionAsked){
      const v = prompt("Version of the file as it is now (for archive\\), e.g. 0.3:", "");
      if (v === null || !/^\s*v?\d+\.\d+\s*$/i.test(v)){ teError("A version looks like 0.3 or 1.0. Nothing was saved."); return; }
      TE.versionAsked = v.trim().replace(/^v/i, "");
    }
    doPush({savepoints:{keep:keep, remove:k}});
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
