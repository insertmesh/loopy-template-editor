/* ===== 2026-12-14 save overhaul: page side (appended to the page by make_page.py) =====
   1. A save that works REBUILDS the page from the newly written file (page reload), so no pending entry can be sent twice
      (that was the "delete knobs, add knobs, overlap, can't save" bug: the page kept its pending list after a successful
      save and sent the already-written new widgets again).
   2. The result is a real dialog: what was written, what was NOT written (each item in plain English, with the reason),
      and warnings (overlaps). It is stored for the reload and can be opened again with "Last save".
   3. A stopped / failed save, a network error or a dead server never loses the pending list: it stays in the page and is
      auto-backed-up to browser storage (key te_autobackup_v1, separate from the manual session te_mock_v05_draft, tied to the
      project file path), also regularly while editing (debounced). Cleared after a successful save.
   4. Overlaps are shown (red outline + a counter in the top bar + a toast when you make one) and never block a drag,
      resize, nudge, paste or the save.
   5. Restore auto-backup / an old saved session drop entries that are already in the file or point at things that are gone.
   6. (draft flow, 2026-12-14) The save sequence itself (Apply to draft, the save windows) is in draft_flow_page.js; this file keeps the
      result dialog, the stop dialog, the auto-backup and the overlap marks. The backup holds E including its applied snapshot (E.ap). */
const TE_BK_KEY = "te_autobackup_v1", TE_BK_OLD = "te_autobackup_old_v1", TE_LAST_KEY = "te_last_save_v1";
const TE_BASE_PAGES = D.pages.length;
const teSv = {timer: null, undecided: false, err: null, ovLast: {}, pasteForced: false, busy: false,
  disk: Promise.resolve(), diskMine: false, failed: false, mem: null};
const TE_SESSION = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

(function(){   // look of the new pieces
  const st = document.createElement("style");
  st.textContent = ".w.ovl{outline:2px solid #ff3b3b;outline-offset:-2px}#teovl{display:none;border-color:#ff3b3b;color:#ffb0b0;cursor:pointer}" +
    "#modal .sk{border:1px solid #ff7a7a;color:#ffd0d0;border-radius:6px;padding:8px 10px;margin:10px 0}#modal .sk li{margin:4px 0}" +
    "#modal .sk .g{color:#b9b9c4}#modal .okb{border:1px solid #4caf50;color:#c8f0ca;border-radius:6px;padding:8px 10px;margin:10px 0}" +
    "#modal details{margin:6px 0}#modal details summary{cursor:pointer;color:#b9b9c4}";
  document.head.appendChild(st);
})();

/* ---------- storage ---------- */
function teSvStore(key){ try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (e) { return {}; } }
function teSvPut(key, m){ try { localStorage.setItem(key, JSON.stringify(m)); return true; } catch (e) { teSv.err = String(e); return false; } }
/* the same backup as a file on this PC (lib/disk_backup.py). Calls run one after the other, never block editing or saving;
   a failed write is said once, until one works again. */
function teBkFail(why){ if (!teSv.failed) toast("Backup not written", why); teSv.failed = true; }
function teDisk(op, extra){
  const body = Object.assign({op: op, path: TE.path}, extra || {});
  const call = teSv.disk.then(()=>fetch("/api/backup", {method: "POST", headers: {"Content-Type": "application/json", "X-TE": "1"}, body: JSON.stringify(body)}))
    .then(r=>r.json()).then(r=>{ if (!r || !r.ok) teBkFail((r && r.error) || "?"); else if (op === "put") teSv.failed = false; return r; })
    .catch(err=>{ teBkFail(String(err)); return {ok: false}; });
  teSv.disk = call;
  return call;
}
function teBkRecord(E0, n){
  const names = {};
  try { tePendingDiff().entries.concat(changes()).forEach(c=>{ names[String(c.uid)] = strip(c.t); }); } catch (err) {}
  return {at: Date.now(), n: n, fileDate: TE.date, file: TE.file, basePages: TE_BASE_PAGES, session: TE_SESSION, names: names, E: E0};
}
// tePendingN() (everything the file does not have yet: applied + not applied) lives in draft_flow_page.js

/* ---------- auto-backup (debounced; also forced right before a save and when a save fails) ---------- */
function teBkNow(force){
  if (teSv.busy || (teSv.undecided && !force)) return;   // busy: the page is about to reload after a save
  const m = teSvStore(TE_BK_KEY), n = tePendingN();
  if (n > 0){
    const rec = teBkRecord(E, n);
    m[TE.path] = rec; teSv.diskMine = true; teDisk("put", {record: rec});
  } else if (!teSv.undecided){ delete m[TE.path]; if (teSv.diskMine){ teSv.diskMine = false; teDisk("clear"); } }
  if (!teSvPut(TE_BK_KEY, m) && n > 0) teBkFail(teSv.err);
  teSvChips();
}
function teBkSoon(){
  clearTimeout(teSv.timer);
  teSv.timer = setTimeout(()=>{
    if (teSv.undecided && tePendingN() > 0){   // the user went on editing without deciding: the older backup is kept aside, not overwritten
      const m = teSvStore(TE_BK_KEY), o = teSvStore(TE_BK_OLD);
      if (m[TE.path]){ o[TE.path] = m[TE.path]; teSvPut(TE_BK_OLD, o); delete m[TE.path]; teSvPut(TE_BK_KEY, m); }
      teSv.undecided = false;
    }
    teBkNow(false);
  }, 1200);
}
function teBkClear(){
  [TE_BK_KEY, TE_BK_OLD].forEach(k=>{ const m = teSvStore(k); delete m[TE.path]; teSvPut(k, m); });
  clearTimeout(teSv.timer);
  teSv.undecided = false; teSv.mem = null; teSv.diskMine = false;
  return teDisk("clear");
}
const _teSvAfter = afterChange;
afterChange = function(){ _teSvAfter.apply(this, arguments); teBkSoon(); };
addEventListener("beforeunload", ()=>{ if (!teSv.busy) { try { teBkNow(false); } catch (e) {} } });

/* ---------- drop what is already in the file / points at gone things (restoring an auto-backup or an old session) ---------- */
/* changes whose thing is not in the file any more are not thrown away: they move to X.unfit and stay listed in Changes */
function teSvUnfit(X, fileDiffers, names){
  const out = (X.unfit || []).slice();
  const put = (uid, data)=>{ if (!Object.keys(data).length) return;
    out.push({uid: uid, what: (names && names[uid]) || (names && names["__hw" + uid]) || "A change", data: data}); };
  const sid = u=>D.pages.some(p=>String(p.sid) === u), mine = u=>X.added.some(a=>a.uid === u);
  const gone = u=>/^\d+$/.test(u) && !rawOf(u) && !mine(u) && !sid(u) && !MO[u] && !ACT.byObj[u];
  new Set([].concat(Object.keys(X.edits), Object.keys(X.actions), Object.keys(X.drafts))).forEach(u=>{
    if (!gone(u)) return;
    if (X.edits[u] && X.edits[u].deleted && Object.keys(X.edits[u]).length === 1){ delete X.edits[u]; return; }   // deleted here and already gone there
    const d = {}; ["edits", "actions", "drafts"].forEach(k=>{ if (X[k][u] !== undefined){ d[k] = X[k][u]; delete X[k][u]; } }); put(u, d); });
  const mx = X.mx || {};
  Object.keys(mx.p || {}).forEach(id=>{ if (MO[id] || (mx.add || {})[id] || (X.newColours || []).some(c=>String(c.uid) === id)) return; put(id, {mx: mx.p[id]}); delete mx.p[id]; });
  Object.keys(mx.del || {}).forEach(id=>{ if (!MO[id]) delete mx.del[id]; });
  if (fileDiffers) ["hw", "hwd"].forEach(m=>Object.keys(X[m] || {}).forEach(k=>{ const e = X[m][k];
    if (!e || e.set || e.pop || e.link || e.new) return;
    const b = HWB[k.split("\u0000").slice(0, 3).join("\u0000")];
    if (b && (e.retrig || !e.trig || hwTrig(b.trig) === String(e.trig).replace(" · hold", " · Long Press").replace(" · double-tap", " · Double Tap"))) return;   // a change kept from an older editor has the old words
    put(k, {[m]: e}); delete X[m][k]; }));
  /* action blocks remember which binding of the file they came from: after a change of the file they are matched by their gesture */
  if (fileDiffers) ["actions", "drafts"].forEach(m=>Object.keys(X[m]).forEach(u=>{ const now = baseActs(u);
    (X[m][u] || []).forEach(bl=>{ const c = now.find(x=>x.g === bl.g); if (c) bl.b = c.b; else delete bl.b;
      (bl.a || []).forEach(a=>{ if (!c) delete a.src; }); }); }));
  if (out.length) X.unfit = out; else delete X.unfit;
}
function teSvSanitize(src, fileDiffers, names){
  const X = JSON.parse(JSON.stringify(src)), notes = [];
  X.edits = X.edits || {}; X.added = X.added || []; X.actions = X.actions || {}; X.drafts = X.drafts || {};
  teSvUnfit(X, fileDiffers, names);
  const sameFr = (a, b)=>JSON.stringify((a||[]).map(Number)) === JSON.stringify((b||[]).map(Number));
  const gonePg = new Set();
  // new pages that already exist in the file (an earlier save wrote them)
  X.newPages = (X.newPages || []).filter(pg=>{
    const ex = D.pages.find(p=>!p.isNew && p.name === pg.name && (p.cols||13) === (pg.cols||13) && (p.rows||7) === (pg.rows||7));
    if (ex){ notes.push('new page "' + pg.name + '" is already in the file: dropped'); gonePg.add(pg.uid); return false; }
    return true; });
  // new widgets / clips that were already written by an earlier save: same page, kind, label and place
  X.added = X.added.filter(a=>{
    if (a.pageUid && gonePg.has(a.pageUid)){ notes.push('new ' + a.kind + ' "' + (a.label||"") + '" belonged to a page that is already in the file: dropped'); return false; }
    const base = (BASE[a.page] || []);
    const dupe = !a.pageUid && base.find(b=>b.kind === a.kind && String(b.label||"") === String(a.label||"") && sameFr(b.frame, a.frame));
    if (dupe){ notes.push('new ' + a.kind + ' "' + (a.label||"") + '" is already in the file (same page, name and place): dropped'); return false; }
    if (fileDiffers && a.page >= TE_BASE_PAGES && !(X.newPages||[]).some(p=>p.uid === a.pageUid)){
      (X.unfit = X.unfit || []).push({uid: a.uid, what: 'new ' + a.kind + ' "' + (a.label||"") + '"', data: {added: a}}); return false; }
    return true; });
  if (X.ap && !teSv.inAp){ teSv.inAp = true; const SA = teSvSanitize(X.ap, fileDiffers, names); teSv.inAp = false; X.ap = SA.E; SA.notes.forEach(n=>notes.push("(applied) " + n)); }
  const live = new Set(X.added.map(a=>a.uid));
  for (const k of ["actions", "drafts", "edits"]) for (const u of Object.keys(X[k])){
    const isNewUid = /^(new|np|pg|col)/.test(u) && !BYUID[u];
    if (isNewUid && !live.has(u) && !(X.newPages||[]).some(p=>p.uid === u) && !(X.newColours||[]).some(c=>c.uid === u)){ delete X[k][u]; }
  }
  X.deletedGroups = (X.deletedGroups || []).filter(g=>{
    const id = (g && typeof g == "object") ? g.id : g;
    if (!(String(id) in MO)){ notes.push("delete a color: it is not in the file any more: dropped"); return false; }
    return true; });
  X.deletedScenes = (X.deletedScenes || []).filter(d=>{
    if (!D.pages.some(p=>String(p.sid) === String(d.sid))){ notes.push('delete page "' + d.name + '": it is not in the file any more: dropped'); return false; }
    return true; });
  return {E: X, notes: notes};
}
function teSvRehydratePages(X){   // a restored new page needs its (empty) page structure again
  (X.newPages || []).concat((X.ap && X.ap.newPages) || []).forEach(pg=>{
    if (D.pages.some(p=>p.uid === pg.uid)) return;
    const n = D.pages.length, cols = pg.cols || 13, rows = pg.rows || 7;
    D.pages.push({n: n+1, name: pg.name, icon: Array.from(pg.name).slice(0, 2).join("") || String(n+1), profile: "— (no profile switch: previous profile stays active)",
      cols: cols, rows: rows, items: [], isNew: true, uid: pg.uid, copiedFrom: null});
    BASE.push([]); DIMS.push([cols, rows]);
  });
}
function teSvPageNames(){   // an existing page's name follows its pending rename (or goes back to the file's name)
  D.pages.forEach(p=>{ if (p.isNew || p.sid == null) return;
    const e = E.edits[p.sid], nm = (e && e.label !== undefined) ? e.label : p.name0;
    if (nm !== undefined && nm !== p.name){ p.name = nm; p.icon = Array.from(nm).slice(0, 2).join("") || String(p.n); } });
}
function teSvApply(src, label, fileDiffers, keepAp, names, quiet){
  const S = teSvSanitize(src, fileDiffers, names);
  teSvRehydratePages(S.E);
  S.E.next = Math.max(S.E.next || 1, E.next || 1);
  const cnt = X=>Object.keys(X.edits || {}).length + Object.keys(X.actions || {}).length + Object.keys(X.drafts || {}).length;
  const before = cnt(S.E);
  if (keepAp && E.ap && !S.E.ap){ S.E.ap = E.ap; S.E.apTs = E.apTs; S.E.apOld = E.apOld; }   // an old session has no applied snapshot: keep the one we have
  commit(()=>{ E = S.E; });
  const lost = before - cnt(E);   // cleanEdits() dropped entries equal to the file or for things that are gone
  if (lost > 0) S.notes.push(lost + " edit / action entr" + (lost == 1 ? "y" : "ies") + " already equal the file or point at things that are gone: dropped");
  teSvPageNames();
  if (typeof teRenderPageBar == "function") teRenderPageBar();
  teSvChips();
  if (quiet) return S;
  if (S.notes.length) teSvInfoDialog(label + ": " + S.notes.length + " entr" + (S.notes.length == 1 ? "y was" : "ies were") + " dropped",
    "They are already in the file or point at things that are gone. Everything else was restored (Ctrl+Z undoes the restore).", S.notes);
  else toast(label, tePendingN() + " change(s) are back · Ctrl+Z = undo");
  return S;
}

/* ---------- dialogs ---------- */
function teSvShow(html){ const B = document.getElementById("mbox"); B.className = "box"; B.innerHTML = html; document.getElementById("modal").style.display = "flex"; return B; }
function teSvList(arr, cls){ return arr.length ? "<ul>" + arr.map(x=>"<li>" + x + "</li>").join("") + "</ul>" : ""; }
function teSvWhat(s){ return "<b>" + esc(s.what) + "</b> <span class='g'>— " + esc(s.why) + "</span>"; }
function teSvInfoDialog(title, text, lines){
  teSvShow("<h2>" + esc(title) + "</h2><div class='hint'>" + esc(text) + "</div>" + teSvList((lines||[]).map(esc)) +
    "<div class='row'><button class='tb primary' id='teinfoc'>OK</button></div>");
  document.getElementById("teinfoc").onclick = closeModal;
}
function teSvBkText(skipped){ return skipped.map(s=>"- " + s.what + ": " + s.why).join("\n"); }
function teSvBase(path){ return String(path || "").split(/[\\/]/).pop(); }
function teSvResultDialog(L){
  const sk = (L.skipped || []).concat(L.pageSkipped || []), warn = L.warnings || [], lines = L.lines || [];
  const gone = sk.filter(s=>s.kind == "gone"), real = sk.filter(s=>s.kind != "gone");
  const when = new Date(L.at).toLocaleTimeString(), arch = teSvBase(L.archive || L.backup);
  let h;
  if (L.nothing && L.extras){   // controller shapes / MIDI numbers / global profiles were written, the project itself had no change
    h = "<h2>✓ Saved</h2><div class='okb'>Written at " + esc(when) + ": <b>" + esc(L.extras) + "</b>" + (/global/.test(L.extras) ? " (applies to all projects)" : "") + ".<br>The project file had no other changes, so it was not touched.<br>Nothing is waiting to be saved.</div>";
  } else if (L.nothing && L.mode != "version" && L.mode != "as"){
    h = "<h2>Nothing to write</h2><div class='okb'>The changes already match the project file, so the file was not touched.</div>";
  } else {
    h = "<h2>✓ Saved " + esc(L.file || "") + "</h2><div class='okb'>" + (lines.length ? lines.length + " change(s) written" : "Written") + " at " + esc(when) + ".";
    if (L.mode == "version") h += "<br>The new version <b>" + esc(L.file || "") + "</b> is open now." + (L.keepsOld ? " The old file was not changed." : arch ? " The old file moved to the archive folder as <code>" + esc(arch) + "</code>." : " The old file could not be moved to the archive folder and stays where it was.");
    else if (L.mode == "as") h += "<br>The new project <b>" + esc(L.file || "") + "</b> is open now. The old file was not changed.";
    else h += arch ? "<br>Archive copy of the old file: <code>" + esc(arch) + "</code>." : "";
    h += "<br>The editor was reloaded from the saved file" + (L.kept ? "." : ", so nothing is waiting to be saved.") + "</div>";
  }
  if (real.length) h += "<div class='sk'><b>✗ NOT written (" + real.length + ")</b> — these were left out and stay in Changes; everything else was written:" +
    teSvList(real.map(teSvWhat)) + "</div>";
  if (gone.length) h += "<div class='hint'><b>Ignored, already gone (" + gone.length + "):</b>" + teSvList(gone.map(teSvWhat)) + "</div>";
  if (warn.length) h += "<div class='warn'><b>⚠ Warnings (" + warn.length + ")</b> — written anyway:" + teSvList(warn.map(esc)) + "</div>";
  const notes = (L.notes || []).concat((L.histNotes || []).filter(n=>!(L.notes || []).includes(n)));
  if (notes.length) h += "<div class='hint'><b>Notes</b>" + teSvList(notes.map(esc)) + "</div>";
  if (L.globalsNote) h += "<div class='warn'>" + esc(L.globalsNote) + "</div>";
  if (lines.length) h += "<details><summary>What was written (" + lines.length + ")</summary>" + teSvList(lines.map(esc)) + "</details>";
  if ((L.steps || []).length) h += "<details><summary>Steps</summary>" + teSvList(L.steps.map(esc)) + "</details>";
  h += "<div class='row'>" + (sk.length ? "<button class='tb' id='tesavecopy'>Copy the not-written list</button>" : "") +
       (L.nothing && L.keepEditing ? "<button class='tb' id='tesavekeep'>Keep editing</button><button class='tb primary' id='tesavereload'>Reload from the file</button>" : "<button class='tb primary' id='tesaveok'>Close</button>") + "</div>";
  teSvShow(h);
  const c = document.getElementById("tesavecopy"); if (c) c.onclick = ()=>copyText(teSvBkText(sk));
  const ok = document.getElementById("tesaveok"); if (ok) ok.onclick = closeModal;
  const kp = document.getElementById("tesavekeep"); if (kp) kp.onclick = closeModal;
  const rl = document.getElementById("tesavereload"); if (rl) rl.onclick = ()=>{ teSv.busy = true; location.reload(); };
}
function teSvStopDialog(title, text, r, canReload){
  const n = tePendingN();
  teSvShow("<h2>✗ " + esc(title) + "</h2><div class='warn'>" + esc(text) + "</div>" +
    "<div class='okb'>" + (n ? "<b>Your " + n + " pending change(s) are safe.</b> They are still in this page" : "Nothing was pending") +
    (n ? " and backed up (auto-backup). After a reload the editor offers them back; what no longer fits the file stays listed." : ".") + "</div>" +
    "<div class='row'><button class='tb' id='testopc'>Close</button>" + (canReload ? "<button class='tb primary' id='testopr'>Reload the editor</button>" : "") + "</div>");
  document.getElementById("testopc").onclick = closeModal;
  const rr = document.getElementById("testopr"); if (rr) rr.onclick = ()=>{ teSv.busy = true; location.reload(); };
}

/* ---------- the save ---------- */
async function teSvPost(url, body){
  try {
    const res = await fetch(url, {method: "POST", headers: {"Content-Type": "application/json", "X-TE": "1"}, body: JSON.stringify(body || {})});
    return await res.json();
  } catch (err) {
    return {ok: false, net: true, kept: true, error: "The editor server is not reachable (" + err + "). Nothing was written. If the server was stopped, start it again, reload this page and restore the auto-backup."};
  }
}
function teSvUnwritten(X){   // applied things the save never carries (mixer, On/off switch, leftover IDs, ... any kind): found by teCoverage() in draft_flow_page.js, listed instead of counted silently
  try { return teCoverage(X); } catch (e) { return []; }
}
/* After a save that left items out: the part of the applied state X those items came from, as a state of its own. r.skipped[].items
   names them as save_resilient.item_ref does. Everything else is in the file now. */
function teLeftState(X, r, pageSkipped){
  const sk = (r.skipped || []).filter(s=>s.kind !== "gone"), copy = v=>JSON.parse(JSON.stringify(v));
  const mx = X.mx || {}, L = {edits: {}, added: [], next: X.next, actions: {}, drafts: {}, hw: {}, hwd: {}, newPages: [], newColours: [], deletedGroups: [],
    mx: {p: {}, add: {}, del: {}, order: null, nid: mx.nid || 1}};
  const edit = u=>{ if ((X.edits || {})[u]) L.edits[u] = copy(X.edits[u]); };
  const acts = u=>{ if ((X.actions || {})[u]) L.actions[u] = copy(X.actions[u]); if (X.anote && X.anote[u]){ L.anote = L.anote || {}; L.anote[u] = copy(X.anote[u]); } };
  const added = u=>{ const a = (X.added || []).find(v=>v.uid === u); if (a && !L.added.some(v=>v.uid === u)) L.added.push(copy(a)); edit(u); acts(u); };
  const mxAdd = id=>{ const o = (mx.add || {})[id]; if (!o || L.mx.add[id]) return; L.mx.add[id] = copy(o);
    ["sends", "pre", "post", "dest"].forEach(k=>(o[k] || []).forEach(x=>mxAdd(String(x))));
    Object.keys(mx.p || {}).forEach(s=>{ const l = (mx.p[s] || {}).sends; if (Array.isArray(l) && l.map(String).includes(String(id))){ L.mx.p[s] = L.mx.p[s] || {}; L.mx.p[s].sends = copy(l); } }); };
  const byId = k=>Object.keys(X.edits || {}).find(u=>u === k || (BYUID[u] && String(BYUID[u].id) === k)) || k;
  const colour = id=>{ const c = (X.newColours || []).find(v=>String(v.uid) === id); if (c){ L.newColours.push(copy(c)); ["pre", "post", "sends"].forEach(k=>(c[k] || []).forEach(x=>mxAdd(String(x)))); } };
  const sorted = v=>JSON.stringify(v, (k, x)=>x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, n)=>{ o[n] = x[n]; return o; }, {}) : x);
  sk.forEach(s=>(s.items || []).forEach(it=>{
    const kind = it[0], key = it[1];
    if (kind === "edits" || kind === "retype" || kind === "deleted" || kind === "deletedClips") edit(byId(key));
    else if (kind === "actions") acts(key);
    else if (kind === "added") added(key);
    else if (kind === "deletedScenes") (X.deletedScenes || []).filter(d=>String(d.sid) === key).forEach(d=>{ (L.deletedScenes = L.deletedScenes || []).push(copy(d)); });
    else if (kind === "deletedGroups") (X.deletedGroups || []).filter(g=>String((g && g.id) || g) === key).forEach(g=>L.deletedGroups.push(copy(g)));
    else if (kind === "create" || kind === "refs"){
      if (/^mx/.test(key)) mxAdd(key.slice(2));
      else if (/^col/.test(key)) colour(key);
      else if (/^pg/.test(key)) (X.newPages || []).filter(p=>p.uid === key).forEach(p=>{ if (!L.newPages.some(q=>q.uid === key)) L.newPages.push(copy(p)); });
      else if (/^new|^np/.test(key)) added(key.replace(/q$/, "")); }
    else if (kind === "mx_add") mxAdd(key);
    else if (kind === "mx_del"){ if ((mx.del || {})[key]) L.mx.del[key] = copy(mx.del[key]); }
    else if (kind === "mx_p"){ const p = (mx.p || {})[key]; if (!p) return;
      const names = it[2] === "lib" ? ["lib", "blobFrom", "dropResource", "name", "comp", "module", "params", "builtin"] : [it[2]];
      names.forEach(n=>{ if (p[n] === undefined) return; L.mx.p[key] = L.mx.p[key] || {}; L.mx.p[key][n] = copy(p[n]); if (n === "pre" || n === "post") p[n].forEach(x=>mxAdd(String(x))); }); }
    else if (kind === "mx_order") L.mx.order = copy(mx.order);
    else if (kind === "savepoints") L.savePts = X.savePts && copy(X.savePts);
    else if (kind === "hw"){ const want = sorted(key);
      Object.keys(X.hw || {}).forEach(k=>{ const Y = Object.assign({}, X, {hw: {[k]: X.hw[k]}});
        let sent = []; try { sent = teWith(Y, ()=>buildPushPayload()).hw || []; } catch (err) {}
        if (sent.some(v=>sorted(v) === want)) L.hw[k] = copy(X.hw[k]); }); }
  }));
  const entries = pageSkipped && pageSkipped.length ? teEntries(X) : [];   // what the editor itself could not send
  (pageSkipped || []).forEach(s=>{ const c = entries.find(e=>e.key === s.key); if (!c) return; const u = String(c.uid);
    if (c.mx){ if ((mx.p || {})[u]) L.mx.p[u] = copy(mx.p[u]); mxAdd(u); } else { added(u); edit(u); acts(u); } });
  if (sk.some(s=>/^controller number/.test(s.what)) && X.ctrlNums) L.ctrlNums = copy(X.ctrlNums);
  if (sk.some(s=>/^controller shapes/.test(s.what)) && X.ctrlShapes) L.ctrlShapes = copy(X.ctrlShapes);
  if (sk.some(s=>/^global profile/.test(s.what)) && X.ctrlGlobals) L.ctrlGlobals = copy(X.ctrlGlobals);
  if (X.unfit) L.unfit = copy(X.unfit);
  /* what was written now has its number in the file: what stays pending names that number */
  const map = {};
  [r.new_ids, r.new_object_ids, r.new_mixer_ids].forEach(m=>Object.keys(m || {}).forEach(k=>{ map[k] = String(m[k]); if (/^mx/.test(k)) map[k.slice(2)] = String(m[k]); }));
  Object.keys(L.mx.add).forEach(k=>delete map[k]); L.added.forEach(a=>delete map[a.uid]);
  const ren = v=>{ if (typeof v === "string") return map[v] || teTargetMap(v, map);
    if (Array.isArray(v)) return v.map(ren);
    if (v && typeof v === "object"){ const o = {}; Object.keys(v).forEach(k=>{ o[k] = ren(v[k]); }); return o; }
    return v; };
  L.actions = ren(L.actions); L.hw = ren(L.hw); L.mx.p = ren(L.mx.p); L.mx.add = ren(L.mx.add);
  L.added.forEach(a=>{ if (a.pageUid && map[a.pageUid]) delete a.pageUid; if (a.gid !== undefined && map[a.gid]) a.gid = map[a.gid]; });
  const any = ["edits", "actions", "hw"].some(k=>Object.keys(L[k]).length) || L.added.length || L.newPages.length || L.newColours.length || L.deletedGroups.length ||
    Object.keys(L.mx.p).length || Object.keys(L.mx.add).length || Object.keys(L.mx.del).length || L.mx.order ||
    ["deletedScenes", "savePts", "ctrlNums", "ctrlShapes", "ctrlGlobals", "unfit"].some(k=>L[k]);
  return any ? L : null;
}
function teSvFinish(r, fullPayload, pageSkipped){
  const mode = r.mode || "project", hist = r.history || {};
  const L = {at: Date.now(), mode: mode, file: r.file || TE.file, ok: true, nothing: !!r.nothing, message: r.message || "", skipped: r.skipped || [], warnings: r.warnings || [],
             lines: r.lines || [], steps: r.steps || [], archive: r.archive || r.backup || "", keepsOld: !!r.keepsOld, notes: r.notes || [], histNotes: hist.notes || [], pageSkipped: pageSkipped || [], shown: false,
             globalsNote: (r.globals && r.globals.length) ? "Global profiles are saved under their own name; the old version is in the folder archive beside it. Copy the changed profiles to the iPad yourself and load them in Loopy. " +
               r.globals.map(d=>"Import " + String(d.path || "").split(/[\\/]/).pop().replace(/\.lpcontrolprofile(\.zip)?$/, "") + " into Loopy again.").join(" ") : ""};
  const ex = [];   // what this save wrote outside the project file
  if (r.shapes && r.shapes.length) ex.push("controller shapes");
  if (r.numbers && r.numbers.controls) ex.push("MIDI values");
  if (r.globals && r.globals.length) ex.push("global profiles");
  L.extras = ex.join(", ");
  if (r.nothing && mode == "project" && !L.extras){
    L.keepEditing = tePendingN() > 0 || L.skipped.length > 0;
    const m = teSvStore(TE_LAST_KEY); m[TE.path] = Object.assign({}, L, {shown: true}); teSvPut(TE_LAST_KEY, m); teSvChips();
    teSvResultDialog(L);
    return;
  }
  const newPath = r.path || TE.path;
  if (fullPayload){   // what was written is not pending any more; what was left out stays
    let left = null; try { left = teLeftState(teAP(), r, pageSkipped); } catch (err) { console.warn("left-over changes:", err); left = teCloneState(teAP()); }
    teBkClear(); if (newPath != TE.path){ const k = TE.path; TE.path = newPath; teBkClear(); TE.path = k; }
    if (left){
      L.kept = true;
      left.ap = teCloneState(left);
      const rec = teBkRecord(left, (r.skipped || []).length + (pageSkipped || []).length);
      rec.leftover = true; rec.file = r.file || TE.file; delete rec.fileDate; delete rec.basePages;
      const b = teSvStore(TE_BK_KEY); b[newPath] = rec; if (!teSvPut(TE_BK_KEY, b)) teBkFail(teSv.err);
      teDisk("put", {path: newPath, record: rec});
    }
  }
  const m = teSvStore(TE_LAST_KEY); m[newPath] = L; teSvPut(TE_LAST_KEY, m);
  teSv.busy = true;
  teSvShow("<h2>✓ Saved</h2><div class='okb'>Written. Reloading the editor from the saved file…</div>");
  setTimeout(()=>teSv.disk.then(()=>location.reload(), ()=>location.reload()), 350);
}
doPush = async function(LE, mode){
  mode = mode || "project";
  const url = {project: "/api/push", version: "/api/save_version", as: "/api/save_as"}[mode];
  teSvShow("<h2>Saving…</h2><div class='hint'>Build check, stale check, write, validate. Your changes stay in this page (and in the auto-backup) until the save has worked.</div>" +
    (mode == "as" ? "<div class='row'><button class='tb' data-pickcancel>Cancel</button></div>" : ""));
  teBkNow(true);
  const pageSkipped = teSvUnwritten();
  const done = mode == "as" && typeof tePickWatch == "function" ? tePickWatch() : ()=>{};
  const r = await teSvPost(url, Object.assign({}, LE, {loadId: TE.loadId, base: TE.base}));
  done();
  if (r.ok) return teSvFinish(Object.assign({}, r, {mode: mode}), true, pageSkipped);
  if (r.cancelled){ closeModal(); return toast("Save as cancelled", "Nothing was written."); }
  teBkNow(true);
  teSvStopDialog(r.net ? "Not saved — the server did not answer" : "Not saved — the whole save was stopped, nothing was written", r.error || "?", r, !!(r.reload || r.net));
};
function teSvNothingBox(){   // nothing changed (applied or not): one plain sentence instead of the save checklist
  if (tePendingDiff().entries.length) return false;
  teSvShow('<h2>Nothing to write</h2><div class="hint" id="tesvnothing">You have made no changes since this file was opened or last saved. <b>' + esc(TE.file || "The project file") +
    '</b> stays as it is.</div><div class="row"><button class="tb primary" id="mclose">OK</button></div>');
  document.getElementById("mclose").onclick = closeModal;
  return true;
}
async function teSvPreviewBox(box, P){   // what the writer will skip / warn about, asked in advance
  box.innerHTML = "Checking what can be written…";
  const r = await teSvPost("/api/preview", Object.assign({}, P, {loadId: TE.loadId, base: TE.base}));
  if (!box.isConnected) return;
  if (!r.ok){ box.innerHTML = "⚠ Could not check in advance: " + esc(r.error || "?") + " (the save asks the server again)."; return; }
  const real = (r.skipped || []).filter(s=>s.kind != "gone"), gone = (r.skipped || []).filter(s=>s.kind == "gone"), warn = r.warnings || [];
  let h = "";
  if (real.length) h += "<div class='warn' style='border-color:#ff7a7a;color:#ffd0d0'><b>✗ " + real.length + " item(s) will be skipped</b> — everything else is still written:" + teSvList(real.map(teSvWhat)) + "</div>";
  if (gone.length) h += "<div class='hint'><b>Ignored, already gone (" + gone.length + "):</b>" + teSvList(gone.map(teSvWhat)) + "</div>";
  if (warn.length) h += "<div class='warn'><b>⚠ " + warn.length + " warning(s)</b> — written anyway:" + teSvList(warn.map(esc)) + "</div>";
  if ((r.notes || []).length) h += "<div class='hint'><b>Notes</b>" + teSvList(r.notes.map(esc)) + "</div>";
  const G = r.ghost_lines || [];   // TE-123 safety net: actions that still point at something this save deletes are removed
  if (G.length) h += "<div class='warn'><b>" + G.length + " action(s) still point at something you delete. They are removed:</b>" +
    "<div style='max-height:9em;overflow:auto;margin:4px 0;font-size:11px'>" + G.map(x=>esc(teNoNum(x))).join("<br>") + "</div></div>";
  box.className = ""; box.innerHTML = h || "✓ Everything can be written.";
}

/* ---------- Changes panel: Restore auto-backup button (the Changes tab itself is drawn by draft_flow_page.js) ---------- */
function teSvBkButton(P){
  const bar = P.querySelector(".acts"); if (!bar) return;
  const ob = teSvStore(TE_BK_KEY)[TE.path] || teSvStore(TE_BK_OLD)[TE.path];
  if ((ob && ob.E) || (TE.saves != "none" && (TE.diskOlder || teSv.diskMine))){ const b = document.createElement("button"); b.className = "tb"; b.textContent = "Restore auto-backup"; b.title = "Unsaved edits kept automatically";
    b.onclick = ()=>teSvBkDialog(teSvStore(TE_BK_KEY)[TE.path] || teSvStore(TE_BK_OLD)[TE.path]); bar.appendChild(b); }
}
function teSvOlder(){   // the older states kept on this PC
  teDisk("list").then(r=>{
    const box = document.getElementById("teolder"); if (!box || !r.ok || !(r.items || []).length) return;
    box.innerHTML = "<div class='k'>Older</div>" + r.items.map(x=>"<div class='row' style='justify-content:space-between;margin:3px 0'><span>" + esc(new Date(x.at).toLocaleString()) +
      " · " + esc(String(x.n)) + " change(s)</span><button class='tb tbs' data-teold='" + esc(x.id) + "'>Restore</button></div>").join("");
    box.querySelectorAll("[data-teold]").forEach(el=>el.onclick = ()=>teSvOlderRestore(el.dataset.teold));
  });
}
function teSvOlderRestore(id){
  return teDisk("get", {id: id}).then(r=>{ if (!r.ok || !r.record) return; const b = r.record;
    closeModal(); teSv.undecided = false;
    teSvApply(b.E, "Auto-backup restored", b.fileDate !== TE.date, false, b.names); teBkNow(true); });
}
function teSvBkDialog(b){
  if (!b || !b.E){
    teSvShow("<h2>Auto-backup</h2><div id='teolder' style='max-height:40vh;overflow:auto'></div><div class='row'><button class='tb' id='tebkno'>Close</button></div>");
    document.getElementById("tebkno").onclick = closeModal;
    return teSvOlder();
  }
  const when = new Date(b.at).toLocaleString(), differs = b.fileDate && TE.date && b.fileDate !== TE.date;
  teSvShow("<h2>Unsaved edits found</h2><div class='okb'>There is an automatic backup of <b>" + (b.n || "?") + " change(s)</b> for <code>" + esc(b.file || TE.file) +
    "</code>, kept at " + esc(when) + ". They were not saved into the project file." + (differs ? " The project file has changed since (it was saved " + esc(TE.date) + ")." : "") +
    "</div><div class='hint'>Restoring puts them back as they were: what you had applied stays applied, the rest is not applied yet. Entries already in the file are dropped; what no longer fits the file stays listed in Changes. Ctrl+Z undoes the restore.</div>" +
    "<div id='teolder' style='max-height:30vh;overflow:auto'></div><div class='row'><button class='tb' id='tebkno'>Decide later</button><button class='tb' id='tebkdel'>Discard the backup</button><button class='tb primary' id='tebkyes'>Restore</button></div>");
  document.getElementById("tebkno").onclick = closeModal;
  document.getElementById("tebkdel").onclick = ()=>{ teBkClear(); closeModal(); teSvChips(); toast("Backup discarded", ""); };
  document.getElementById("tebkyes").onclick = ()=>{ closeModal(); teSv.undecided = false; teSvApply(b.E, "Auto-backup restored", !!differs || (b.basePages !== undefined && b.basePages !== TE_BASE_PAGES), false, b.names); teBkNow(true); };
  teSvOlder();
}

/* ---------- top bar chips: auto-backup, last save, overlaps ---------- */
function teSvChips(){
  const bk = document.getElementById("tebkbtn"), sv = document.getElementById("tesavebtn");
  const hasBk = TE.saves != "none" && !!((teSvStore(TE_BK_KEY)[TE.path] || teSvStore(TE_BK_OLD)[TE.path]) && (teSv.undecided || teSvStore(TE_BK_OLD)[TE.path]));
  if (bk) bk.style.display = hasBk ? "" : "none";
  if (sv) sv.style.display = teSvStore(TE_LAST_KEY)[TE.path] ? "" : "none";
}
function teSvPairs(pg){
  const L = itemsOf(pg).filter(o=>!ovSkip(o)), out = [];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (ovl(L[i].frame, L[j].frame)) out.push([L[i], L[j]]);
  return out;
}
const teSvNm = it=>(it.label || KINDNAME[it.kind] || "widget");
function teSvOverlapBadge(){
  const b = document.getElementById("teovl"); if (!b) return;
  const P = teSvPairs(cur), n = P.length, last = teSv.ovLast[cur];
  b.style.display = n ? "" : "none";
  b.textContent = "⚠ " + n + " overlap" + (n == 1 ? "" : "s");
  b.title = P.slice(0, 12).map(p=>teSvNm(p[0]) + " ↔ " + teSvNm(p[1])).join("\n") + "\n\nOverlaps are allowed: they are marked red, written anyway and listed as a warning.";
  if (last !== undefined && n > last){ const p = P[P.length - 1]; toast("Overlap: " + teSvNm(p[0]) + " and " + teSvNm(p[1]), "Allowed — marked red. It is written anyway; fix it when you like."); }
  teSv.ovLast[cur] = n;
}
const _teSvMark = markOverlaps;
markOverlaps = function(){ _teSvMark.apply(this, arguments); teSvOverlapBadge(); };
// a drag, resize or nudge never stops at another widget any more (it used to: "Stopped: would overlap …")
ovBlocker = function(){ return null; };
// paste: free space when there is some, otherwise over other widgets (marked) instead of refusing
const _teSvSpot = tePasteSpot;
tePasteSpot = function(pref){
  const s = _teSvSpot(pref); if (s) return s;
  teSv.pasteForced = true;
  const [bx, by, bw, bh] = WCLIP.box, [mx, my] = DIMS[cur], px = pref ? pref[0] : bx, py = pref ? pref[1] : by;
  return [Math.max(0, Math.min(px, Math.max(0, mx - bw))), Math.max(0, Math.min(py, Math.max(0, my - bh)))];
};
const _teSvPaste = tePasteWidgets;
tePasteWidgets = function(pref){
  teSv.pasteForced = false; _teSvPaste.apply(this, arguments);
  if (teSv.pasteForced) setTimeout(()=>toast("Pasted over other widgets", "There was no free spot. The overlaps are marked red; they are written anyway and listed as a warning."), 60);
};
(function(){   // the backup on this PC is used when the browser has none, or an older one
  const d = TE.diskBackup; if (!d || !d.E || TE.saves == "none") return;
  const m = teSvStore(TE_BK_KEY), l = m[TE.path];
  if (l && l.E && l.at >= d.at) return;
  m[TE.path] = d; if (!teSvPut(TE_BK_KEY, m)) teSv.mem = d;
})();
(function(){   // startup: result of the last save, then an auto-backup left by a stopped save / closed tab
  const m = teSvStore(TE_LAST_KEY), L = m[TE.path];
  const bk = TE.saves == "none" ? null : teSv.mem || teSvStore(TE_BK_KEY)[TE.path];   // view-only: nothing to restore into
  if (bk && bk.E && tePendingN() == 0) teSv.undecided = true;
  if (teSv.undecided && bk.leftover) setTimeout(()=>{   // what the last save left out: pending again, by itself
    if (tePendingN() > 0) return;
    teSv.undecided = false; teSvApply(bk.E, "", true, false, bk.names, true); teBkNow(true); teSvChips();
    if (L && !L.shown){ L.shown = true; m[TE.path] = L; teSvPut(TE_LAST_KEY, m); teSvResultDialog(L); } }, 50);
  else if (L && !L.shown){ L.shown = true; m[TE.path] = L; teSvPut(TE_LAST_KEY, m); setTimeout(()=>teSvResultDialog(L), 50); }
  else if (teSv.undecided && bk.fileDate && TE.date && bk.fileDate === TE.date) setTimeout(()=>{   // same file as before: the edits come back by themselves
    if (!teSv.undecided || tePendingN() > 0) return;
    teSv.undecided = false; teSvApply(bk.E, "Your unsaved edits are back", bk.basePages !== undefined && bk.basePages !== TE_BASE_PAGES, false, bk.names); teBkNow(true); teSvChips(); }, 50);
  else if (teSv.undecided) setTimeout(()=>teSvBkDialog(bk), 50);   // the file changed meanwhile: ask
  teSvChips();
  const sb = document.getElementById("tesavebtn"); if (sb) sb.onclick = ()=>{ const x = teSvStore(TE_LAST_KEY)[TE.path]; if (x) teSvResultDialog(Object.assign({}, x, {keepEditing: false})); };
  const kb = document.getElementById("tebkbtn"); if (kb) kb.onclick = ()=>teSvBkDialog(teSvStore(TE_BK_KEY)[TE.path] || teSvStore(TE_BK_OLD)[TE.path]);
  const ob = document.getElementById("teovl"); if (ob) ob.onclick = ()=>toast("Overlaps on this page", ob.title.split("\n\n")[0] || "");
  teSvOverlapBadge();
})();

/* ---------- audit 2026-12-14: renaming an EXISTING page was thrown away by cleanEdits and never listed or written ---------- */
D.pages.forEach(p=>{ if (p.name0 === undefined) p.name0 = p.name; });
const _teSvChanges = changes;
changes = function(){
  const out = _teSvChanges.apply(this, arguments);
  (E.unfit || []).forEach(u=>out.push({uid: "__uf" + u.uid, page: 99, cls: "del", rev: "unfit", t: esc(u.what), s: "no longer fits the file"}));
  D.pages.forEach((p, i)=>{ if (p.isNew || p.sid == null) return; const e = E.edits[p.sid];
    if (e && e.label !== undefined && e.label !== p.name0)
      out.push({uid: String(p.sid), page: i, cls: "edit", t: 'Page "' + (p.name0 || "") + '"', s: 'renamed → "' + esc(e.label) + '" · written when you save'}); });
  return out.sort((a, b)=>a.page - b.page);
};
const _teSvRevertUid = revertUid;
revertUid = function(uid){
  const p = D.pages.find(q=>!q.isNew && q.sid != null && String(q.sid) === String(uid));
  if (p){ p.name = p.name0; p.icon = Array.from(p.name0).slice(0, 2).join("") || String(p.n); if (typeof teRenderPageBar == "function") teRenderPageBar(); }
  return _teSvRevertUid.apply(this, arguments);
};

/* ---------- page buttons show the page's current name (B1-4, 2026-12-14) ----------
   An emoji or a very short name is shown large; a longer name is shown in full, small, on up to three lines. Redrawn after every
   edit, undo, revert and restore, not only when the page is changed. */
function tePageLabels(){
  teSvPageNames();
  D.pages.forEach(p=>{ if (!p.isNew) return; const n = (E.newPages || []).find(x=>x.uid === p.uid); if (n) p.name = n.name; });
  document.querySelectorAll("#pagebar button[data-pg]").forEach(b=>{
    const p = D.pages[+b.dataset.pg]; if (!p) return;
    const nm = String(p.name || +b.dataset.pg + 1).trim(), emoji = /\p{Extended_Pictographic}/u.test(nm);
    const n = typeof Intl !== "undefined" && Intl.Segmenter ? [...new Intl.Segmenter().segment(nm)].length : Array.from(nm).length;
    let l = b.querySelector("span.pglab");
    if (!l){ [...b.childNodes].forEach(x=>{ if (x.nodeType === 3) x.remove(); }); l = document.createElement("span"); l.className = "pglab"; b.prepend(l); }
    l.textContent = nm; l.classList.toggle("txt", n > 2); l.classList.toggle("two", n === 2 && emoji); b.title = p.name;
  });
  const h = document.getElementById("pname"); if (h && D.pages[cur]) h.textContent = D.pages[cur].name;
}
(function(){
  const st = document.createElement("style");
  st.textContent = "#pagebar button{color:#fff;padding:0} .pglab.txt{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font:600 11px/1.15 'Segoe UI',system-ui,sans-serif;overflow-wrap:anywhere;max-width:46px;margin:auto;text-align:center} .pglab.two{font-size:19px}";
  document.head.appendChild(st);
  const ac = afterChange; afterChange = function(){ ac.apply(this, arguments); tePageLabels(); };
  const rb = teRenderPageBar; teRenderPageBar = function(){ rb.apply(this, arguments); tePageLabels(); };
  tePageLabels();
})();
