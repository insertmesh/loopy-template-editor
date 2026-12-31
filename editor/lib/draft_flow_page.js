/* ===== 2026-12-14 draft flow (page side, appended LAST to the page by make_page.py) =====
   ONE sequence on every page:  edit  ->  "Apply to draft"  ->  Changes list  ->  Save project / Save new version / Save as new project.

   State model
   - E is the WORKING state (what the page shows at once). E.ap is the APPLIED snapshot (a copy of E made by "Apply to draft"),
     E.apTs the time stamps of the applied entries ({entry key: ms}). Both live inside E, so undo / redo, the auto-backup and
     "Discard all" carry them without any extra code. No ap = nothing applied yet (the file's own state).
   - "Not applied yet" = the difference between the working state (drafts merged in) and E.ap, measured on the Changes entries
     (new / changed / gone), plus a payload comparison as a safety net for things that have no entry.
   - The Changes list = changes() of E.ap (this file replaces changes() with that). The save payload is built from E.ap.
     Every function that reads E (changes, buildPushPayload, mixerPayload ...) runs unchanged on E.ap through teWith().
   - Removing an entry removes it from E AND E.ap in one undo step, with the entries that depend on it (found by trying the removal
     on a copy first: what vanishes or changes there goes with it). */

/* ---------- helpers ---------- */
const teDf = {depth: 0, memo: null, ghosts: ""};
function teWith(X, fn){ const keep = E; teDf.depth++; E = X; try { return fn(); } finally { E = keep; teDf.depth--; } }
function teBlankState(){ return {edits: {}, added: [], next: (E && E.next) || 1, actions: {}, drafts: {}, hw: {}, hwd: {}, newPages: [], newColours: [], deletedGroups: []}; }
function teCloneState(X){ const o = JSON.parse(JSON.stringify(X)); delete o.ap; delete o.apTs; delete o.apOld; return o; }
function teAP(){ return E.ap || teBlankState(); }
// entries for the controller shapes / global profiles / save points waiting in E (numbers and mappings already have theirs)
const _teDfChanges0 = changes;
changes = function(){
  const out = _teDfChanges0.apply(this, arguments);
  Object.keys(E.ctrlShapes || {}).forEach(dev=>{ const s = E.ctrlShapes[dev];
    out.push({uid: "__sh" + dev, page: 99, cls: "act", rev: "shp", t: "Controller shapes · " + esc(dev), s: esc(s.sum || (Object.keys(s.shapes || {}).length + " shape(s)")) + " · written to the controller's own file when you save"}); });
  Object.keys(E.ctrlGlobals || {}).forEach(path=>{ const g = E.ctrlGlobals[path];
    if (out.globFolded && out.globFolded[path]) return;   // v0.17 (TE-86): every edit of this profile is a mapping that moved with a control: it is listed under that control
    out.push({uid: "__gl" + path, page: 99, cls: "act", rev: "glb", t: "Global profile · " + esc(g.label || path), s: esc(g.sum || ((g.edits || []).length + " edit(s)")) +
      " · changes this profile itself when you save; the old one is copied into archive first"}); });
  if (E.savePts) out.push({uid: "__sp", page: 99, cls: "del", rev: "sp", t: "Remove " + E.savePts.remove + " save point(s) from the file",
    s: "keeps the newest " + E.savePts.keep + " · <b>Loopy can't undo this</b>"});
  return out.sort((a, b)=>a.page - b.page);
};
const teRawChanges = changes;   // the whole chain of changes() wrappers, working on whatever E currently is
const teKey = c => String(c.cls) + "|" + String(c.rev || "") + "|" + String(c.uid) + "|" + strip(c.t);
const teTxt = c => strip(c.s || "") + (c.kids && c.kids.length ? "\n" + c.kids.map(k=>strip(k.t)).join("\n") : "");   // v0.17: the folded mappings count as part of the line
const teIsAll = c=>c.rev == "glb";   // only global profiles belong to the editor's files, not to one project
function teEntries(X){ return teWith(X, ()=>teRawChanges().map(c=>Object.assign({}, c, {key: teKey(c), all: !!c.all || teIsAll(c), grp: teGroupOf(c)}))); }
function teWorking(){   // the working state with every draft merged in (what an Apply would make of it)
  const W = teCloneState(E);
  teWith(W, ()=>{ W.actions = W.actions || {}; for (const u in (W.drafts || {})) W.actions[u] = W.drafts[u]; W.drafts = {}; applyHwd(); cleanEdits(); });
  return W;
}
function teGroupOf(c){
  if (c.grp) return c.grp;
  if (c.rev == "num" || c.rev == "shp" || c.rev == "glb" || c.rev == "hw") return "Controllers";
  if (c.rev == "sp") return "Save points";
  if (c.mx) return "Mixer";
  if (c.page == 99 || c.page < 0 || c.page == null) return "Project";
  return PAGE_NAME(c.page) || "Project";
}

/* ---------- changes(): the APPLIED entries, with their time stamps ---------- */
changes = function(){
  if (teDf.depth) return teRawChanges();
  const list = teWith(teAP(), ()=>teRawChanges());
  list.forEach(c=>{ c.key = teKey(c); c.at = (E.apTs || {})[c.key] || 0; c.all = c.all || teIsAll(c); c.grp = teGroupOf(c); });
  return list;
};
function teAppliedCount(){ return changes().length; }

/* ---------- not applied yet ---------- */
function tePendingDiff(){
  const sig = snap();
  if (teDf.memo && teDf.memo.sig === sig) return teDf.memo.val;
  const W = teWorking(), A = teAP(), we = teEntries(W), ae = teEntries(A), items = [];
  we.forEach(e=>{ const o = ae.find(a=>a.key === e.key);
    if (!o) items.push({kind: "new", e}); else if (teTxt(o) !== teTxt(e)) items.push({kind: "changed", e, was: o}); });
  ae.forEach(o=>{ if (!we.some(e=>e.key === o.key)) items.push({kind: "gone", e: o}); });
  if (!items.length){   // safety net: something that has no Changes entry but would still be written
    let a = "", b = "";
    try { a = JSON.stringify(teWith(A, ()=>buildPushPayload())); b = JSON.stringify(teWith(W, ()=>buildPushPayload())); } catch (err) { a = b = ""; }
    if (a !== b) items.push({kind: "other", e: {t: "Other edits", s: "Edits that have no line of their own yet", cls: "edit", page: 99, key: "other"}});
  }
  const val = {n: items.length, items, W, entries: we};
  teDf.memo = {sig, val};
  return val;
}
function tePendingN(){ try { return tePendingDiff().n + teAppliedCount(); } catch (err) { return 0; } }   // everything the file does not have yet (hoisted: the auto-backup code above runs at start-up)
function teNotAppliedN(){ try { return tePendingDiff().n; } catch (err) { return 0; } }

/* ---------- Apply to draft ---------- */
function teRestamp(){   // new / changed applied entries get "now", unchanged ones keep their time, vanished ones are forgotten
  const now = Date.now(), old = E.apTs || {}, ts = {};
  teEntries(teAP()).forEach(c=>{ const k = c.key, was = (E.apOld || {})[k];
    ts[k] = (old[k] && was === teTxt(c)) ? old[k] : now; });
  E.apTs = ts;
  const memo = {}; teEntries(teAP()).forEach(c=>{ memo[c.key] = teTxt(c); }); E.apOld = memo;
}
function teApplyAll(opts){
  opts = opts || {};
  const d = tePendingDiff();
  if (!d.n){ if (!opts.quiet) toast("Nothing to apply", "Everything you did is already in the Changes list."); return 0; }
  commit(()=>{
    E.actions = E.actions || {};
    for (const u in (E.drafts || {})) E.actions[u] = E.drafts[u];
    E.drafts = {}; applyHwd(); cleanEdits();
    E.ap = teCloneState(E);
    teRestamp();
  });
  if (!opts.quiet) toast("Applied to draft", d.n + " edit(s) are now in the Changes list. Nothing is written until you save.");
  return d.n;
}
// a local Apply button (action draft, hardware drafts): applies its own part; a part that depends on something new applies everything
function teApplyPart(kind, uid){
  const known = teWith(teAP(), ()=>!!rawOf(uid));
  if (kind == "actions" && !known) return teApplyAll({quiet: true});
  if (!E.ap) E.ap = teBlankState();
  if (kind == "actions"){ if (uid in E.actions) E.ap.actions[uid] = JSON.parse(JSON.stringify(E.actions[uid])); else delete E.ap.actions[uid];
    if (E.anote && E.anote[uid]){ E.ap.anote = E.ap.anote || {}; E.ap.anote[uid] = JSON.parse(JSON.stringify(E.anote[uid])); } else if (E.ap.anote) delete E.ap.anote[uid]; }   // v0.19 build C: the notes of a kind change / gesture move
  else if (kind == "hw"){ E.ap.hw = JSON.parse(JSON.stringify(E.hw || {})); }
  teWith(E.ap, ()=>cleanEdits());
  teRestamp();
  return 1;
}
applyDraft = function(uid){
  if (!E.drafts[uid]) return;
  commit(()=>{ E.actions[uid] = E.drafts[uid]; delete E.drafts[uid]; cleanEdits(); teApplyPart("actions", uid); });
  toast("Applied to draft", "This widget's actions are in the Changes list now. Nothing is written until you save.");
};
applyAllDrafts = function(){
  const n = draftCount(), nh = hwDraftCount(); if (!n && !nh) return;
  commit(()=>{ for (const u in E.drafts){ E.actions[u] = E.drafts[u]; delete E.drafts[u]; } applyHwd(); cleanEdits();
    Object.keys(E.actions).forEach(u=>teApplyPart("actions", u)); teApplyPart("hw"); });
  toast("Applied to draft", (n + nh) + " draft(s) are in the Changes list now.");
};

/* ---------- discard the not-applied edits (back to the applied state) ---------- */
function teDiscardPending(quiet){
  commit(()=>{ const keep = {ap: E.ap, apTs: E.apTs, apOld: E.apOld, next: E.next};
    const A = teCloneState(teAP()); Object.keys(E).forEach(k=>delete E[k]); Object.assign(E, A); E.next = Math.max(keep.next || 1, A.next || 1);
    E.drafts = {}; E.hwd = {}; if (keep.ap){ E.ap = keep.ap; E.apTs = keep.apTs; E.apOld = keep.apOld; } });
  if (typeof window.teSyncCtrl == "function") window.teSyncCtrl();
  if (quiet !== true) toast("Not-applied edits discarded", "Ctrl+Z = undo");
}

/* ---------- ghost pages (a page that exists only in D.pages after an undo / removal) ---------- */
function teGhostPages(){ return D.pages.map((p, i)=>(p.isNew && !(E.newPages || []).some(n=>n.uid === p.uid)) ? i : -1).filter(i=>i >= 0); }
function teGhostSync(force){
  const g = teGhostPages(), sig = g.join(",");
  if (sig === teDf.ghosts && !force) return;
  teDf.ghosts = sig;
  if (typeof teRenderPageBar == "function") teRenderPageBar();
  if (g.includes(cur)){ const first = D.pages.findIndex((p, i)=>!g.includes(i)); if (first >= 0) show(first); }
}
const _teDfRenderBar = teRenderPageBar;
teRenderPageBar = function(){
  _teDfRenderBar.apply(this, arguments);
  const g = teGhostPages(); document.querySelectorAll("#pagebar button[data-pg]").forEach(b=>{ b.style.display = g.includes(+b.dataset.pg) ? "none" : ""; });
};

/* ---------- removal of an entry (with what depends on it) ---------- */
const teIdsOf = X=>teWith(X, ()=>new Set([].concat((E.added || []).map(a=>String(a.uid)), (E.newPages || []).map(p=>String(p.uid)), (E.newColours || []).map(c=>String(c.uid)),
  Object.keys((E.mx || {}).add || {}).map(String))));
function teDropRefs(X, ids){   // actions / hardware bindings that point at something that is gone
  if (!ids.length) return;
  // a target names it, or (new3, np4: ids that are no plain number) it stands in a text by itself
  const own = ids.filter(s=>!/^\d+$/.test(s)), re = own.length ? new RegExp("(^|[^0-9A-Za-z_])(?:" + own.map(s=>s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![0-9A-Za-z_])") : null;
  const hit = v=>typeof v == "string" ? (re && re.test(v)) || teTargetIds(v).some(i=>ids.includes(i)) : !!v && typeof v == "object" && Object.values(v).some(hit);
  teWith(X, ()=>{
    for (const u of Object.keys(E.actions || {})) (E.actions[u] || []).forEach(b=>{ b.a = (b.a || []).filter(a=>!hit(a.subj) && !hit(a.p)); });
    for (const m of [E.hw || {}, E.hwd || {}, E.drafts || {}]){
      for (const k of Object.keys(m)){ const v = m[k];
        if (Array.isArray(v)) v.forEach(b=>{ if (b && Array.isArray(b.a)) b.a = b.a.filter(a=>!hit(a.subj) && !hit(a.p)); });
        else if (hit(v)) delete m[k]; } }
  });
}
function teRemoveData(X, c){
  const before = teIdsOf(X);
  teWith(X, ()=>{
    const uid = String(c.uid);
    if (uid.indexOf("__dg") === 0){ const id = uid.slice(4); E.deletedGroups = (E.deletedGroups || []).filter(x=>String((x && x.id) || x) !== id); }
    else if (uid === "__po"){ delete E.pageOrder; }
    else if (uid.indexOf("__ds") === 0){ const s = uid.slice(4); E.deletedScenes = (E.deletedScenes || []).filter(x=>String(x.sid) !== s); }
    else if (c.rev == "num"){ const s = uid.slice(4), i = s.indexOf("\u0000"), dev = s.slice(0, i), id = s.slice(i + 1), d = (E.ctrlNums || {})[dev];
      if (d){ teNumDropKids(dev, id); if (id === "#offsets"){ delete d.offs; delete d.offsOld; } else if (id === "#banks"){ delete d.banks; delete d.banksOld; } else if (d.c) delete d.c[id];
        if (!Object.keys(d.c || {}).length && !d.offs && !d.banks) delete E.ctrlNums[dev]; if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums; } }
    else if (c.rev == "shp"){ if (E.ctrlShapes){ delete E.ctrlShapes[uid.slice(4)]; if (!Object.keys(E.ctrlShapes).length) delete E.ctrlShapes; } }
    else if (c.rev == "glb"){ if (E.ctrlGlobals){ delete E.ctrlGlobals[uid.slice(4)]; if (!Object.keys(E.ctrlGlobals).length) delete E.ctrlGlobals; } }
    else if (c.rev == "sp"){ delete E.savePts; }
    else if (c.rev == "unfit"){ E.unfit = (E.unfit || []).filter(x=>"__uf" + x.uid !== uid); if (!E.unfit.length) delete E.unfit; }
    else if (c.rev == "hw"){ const k = uid.slice(4), e = (E.hw || {})[k];
      if (e && e.pop && e.pop !== "delete"){ const pre = "set\u0000" + (e.to || e.prof) + "\u0000"; [E.hw || {}, E.hwd || {}].forEach(m=>Object.keys(m).forEach(x=>{ if (x.startsWith(pre)) delete m[x]; })); }
      delete (E.hw || {})[k]; delete (E.hwd || {})[k]; }
    else if (c.rev == "mx"){
      if (uid.indexOf("__b") === 0){ const bi = +uid.slice(3), b = ((E.mx || {}).batches || [])[bi]; if (b){ b.uids.forEach(u=>mxRevertIn(u)); E.mx.batches[bi] = null; } }
      else mxRevertIn(uid); }
    else if (c.rev == "act"){ delete E.actions[uid]; }
    else if (c.cls == "fix"){   // 2026-12-15: an "On/off" or "leftover trigger IDs" entry removes only its own switch, never the move / rename of the same widget
      { const x = E.edits[uid]; if (x){ if (c.fix == "toggle") delete x.toggle; else if (c.fix == "dial") delete x.dial; else delete x.feedback; if (!Object.keys(x).length) delete E.edits[uid]; } } }
    else if ((E.newPages || []).some(p=>p.uid === uid)){
      const idx = D.pages.findIndex(p=>p.uid === uid);
      E.newPages = E.newPages.filter(p=>p.uid !== uid);
      E.added = (E.added || []).filter(a=>a.pageUid !== uid && !(idx >= 0 && a.page === idx));
      Object.keys(E.edits).forEach(u=>{ if (!rawOf(u) && !D.pages.some(p=>String(p.sid) === u)) delete E.edits[u]; }); }
    else if ((E.newColours || []).some(p=>p.uid === uid)){
      E.newColours = E.newColours.filter(p=>p.uid !== uid);
      E.added = (E.added || []).filter(a=>String(a.gid) !== uid);
      Object.keys(E.edits).forEach(u=>{ const e = E.edits[u]; if (e && String(e.gid) === uid){ delete e.gid; delete e.group; } });
      if (E.clipColour === uid) E.clipColour = null;
      const x = E.mx; if (x){ [x.p || {}, x.add || {}].forEach(m=>Object.keys(m).forEach(s=>{ ["pre", "post", "sends", "dest", "targets", "monitorThrough"].forEach(k=>{ if (Array.isArray(m[s][k])) m[s][k] = m[s][k].filter(i=>String(i) !== uid); }); })); } }
    else { const r = rawOf(uid);
      if (r && r.isNew){ E.added = E.added.filter(a=>a.uid !== uid); delete E.actions[uid]; delete E.drafts[uid]; }
      delete E.edits[uid]; }
    cleanEdits();
  });
  const after = teIdsOf(X), gone = [...before].filter(i=>!after.has(i));
  teDropRefs(X, gone);
  teWith(X, ()=>cleanEdits());
}
function teRemovePlan(c){   // what goes with this entry: tried on a copy of the applied state
  const A = teCloneState(teAP()), before = teEntries(A);
  teRemoveData(A, c);
  const after = teEntries(A), me = teKey(c), out = [];
  before.forEach(e=>{ if (e.key === me) return; const o = after.find(a=>a.key === e.key);
    if (!o) out.push({e, how: "goes too"}); else if (teTxt(o) !== teTxt(e)) out.push({e, how: "loses a part (" + teTxt(o).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").slice(0, 80) + ")"}); });
  return out;
}
/* ---------- the safety net: every applied Changes entry must reach the save payload (2026-12-15) ----------
   Not a list of known kinds: each entry is taken out of a COPY of the applied state (the same removal the x button does) and the
   payload is built again. If the payload does not change, the entry is not carried by the save: it would be shown in the Changes
   list, counted, and never written. teCoverage() names every such entry, so the save window lists it BEFORE the save and the
   result lists it AFTER (a new kind of edit is caught without anyone remembering to add it to a list). */
let teCovSent = null;   // lib/mixer_new_page.js: the new mixer things the payload of a state holds (no need to take each of them away to find out)
function teCoverage(X){   // X = the state to check (default: the applied state, what a save writes); the result is remembered until the next edit
  const sig = X ? null : snap();
  if (sig && teDf.cov && teDf.cov.sig === sig) return teDf.cov.val;
  const out = [], A = X || teAP();
  let base;
  try { base = JSON.stringify(teWith(A, ()=>buildPushPayload())); } catch (err) { return out; }
  let sent = null; try { sent = teCovSent && teWith(A, teCovSent); } catch (err) { sent = null; }
  teEntries(A).forEach(c=>{
    if (c.rev === "unfit" || (sent && c.mx && c.cls === "new" && sent.has(String(c.uid)))) return;
    try {
      const Y = teCloneState(A);
      teRemoveData(Y, c);
      if (JSON.stringify(teWith(Y, ()=>buildPushPayload())) !== base) return;
    } catch (err) { return; }
    out.push({what: strip(c.t), kind: "error", key: c.key,
      why: c.fix == "toggle" ? "the Toggle checkbox alone cannot be written: a toggle is a Toggle action list (use Make it a Toggle (Problems tab, Worth a look), or add the actions); the button stays as it is"
         : c.mx ? "the editor cannot write this kind of mixer change yet"
         : "the editor has no way to write this kind of change yet; the file keeps what it has"});
  });
  if (sig) teDf.cov = {sig, val: out};
  return out;
}
function teRemoveEntry(c, plan){
  commit(()=>{ teRemoveData(E, c); if (E.ap) teRemoveData(E.ap, c); cleanEdits(); teRestamp(); });
  teGhostSync(true);
  toast("Removed from the Changes list", (plan && plan.length ? (1 + plan.length) + " entries" : "1 entry") + " · Ctrl+Z = undo");
}
function teRemoveAsk(c){
  const plan = teRemovePlan(c);
  if (!plan.length) return teRemoveEntry(c, plan);
  teSvShow("<h2>Remove this change?</h2><div class='hint'><b>" + esc(strip(c.t)) + "</b></div>" +
    "<div class='warn'>Later changes depend on it, so " + plan.length + " other " + (plan.length == 1 ? "entry" : "entries") + " would be removed or cut down with it:" +
    "<ul>" + plan.map(p=>"<li>" + esc(strip(p.e.t)) + " <span class='g'>— " + esc(p.how) + "</span></li>").join("") + "</ul></div>" +
    "<div class='hint'>Ctrl+Z brings everything back.</div>" +
    "<div class='row'><button class='tb' id='terno'>Cancel</button><button class='tb primary' id='teryes'>Remove all " + (1 + plan.length) + "</button></div>");
  document.getElementById("terno").onclick = closeModal;
  document.getElementById("teryes").onclick = ()=>{ closeModal(); teRemoveEntry(c, plan); };
}

/* ---------- Changes tab ---------- */
function teTime(ms){ if (!ms) return ""; const d = new Date(ms), z = n=>String(n).padStart(2, "0"); return z(d.getHours()) + ":" + z(d.getMinutes()); }
const teKindWord = {new: "new", changed: "changed", gone: "no longer", other: "other"};
/* v0.19 build G (TE-97): a click on a Changes entry keeps the side panel and goes to the changed item: its page, selected, shown in the sidebar.
   (Before, this function was named teGo like the top bar's navigation function (page_nav.js), which replaced it: a click then ran the navigation with an entry and closed the panel.) */
/* TE-119: a mapping entry also selects its control, as a click on the photo would. This function runs INSIDE the Controllers page (its own names).
   p = {device, trig (as the file writes it), prof} or {glob: path, trig} */
function teCtrlSelect(p){
  const g = p.glob ? GP.items.find(x => x.path === p.glob) : null, device = g ? g.device : p.device;
  const di = DEVICES.findIndex(x => x.key === device); if (di < 0) return;
  const msg = API.parseTrig(p.trig); if (!msg) return;
  st.dev = di; const d = dev(), K = d.key;
  const prof = g ? GLOB_ICON + g.name : p.prof;
  if (prof && (g || profilesOf(K).includes(prof))){ st.prof[K] = prof; st.profWhy[K] = "chosen by hand"; }
  const find = () => controls().find(c => matches({device: K, msg}, c));
  /* the layer: the one shown now first, else the state with the fewest buttons on that shows the control */
  const bank0 = st.bank[K].slice(), sec0 = Object.assign({}, st.sec[K] || {});
  let states = [[]];
  d.banks.forEach(b => { states = states.reduce((all, s) => all.concat(b.keys.map((k, i) => s.concat(i))), []); });
  states.sort((a, b) => a.filter(Boolean).length - b.filter(Boolean).length);
  let c = find();
  for (let n = 0; !c && n < states.length; n++){
    st.bank[K] = states[n].slice(); st.sec[K] = {};
    d.banks.forEach((b, i) => { if (b.requires && states[n][i]) st.sec[K][i] = true; });
    c = find();
  }
  if (!c){ st.bank[K] = bank0; st.sec[K] = sec0; renderAll(); return; }
  st.sel.w.clear(); st.sel.c.clear(); lastSide = "c";
  selectClick("c", c.id, false, false);
  const el = [...document.querySelectorAll(".s[data-c]")].find(e => e.dataset.c === c.id);
  if (el && el.scrollIntoView) el.scrollIntoView({block: "center", inline: "nearest"});
}
function teCtrlPickOf(c){ // the mapping a Changes entry is about, or null
  const uid = String(c.uid);
  if (c.rev == "glb"){ const g = (E.ctrlGlobals || {})[uid.slice(4)] || (E.ap && E.ap.ctrlGlobals || {})[uid.slice(4)], L = (g && g.edits) || [];
    const e = L.find(x => x.remove) || L[0]; return e ? {glob: uid.slice(4), trig: e.trig} : null; }
  if (c.rev != "hw") return null;
  const k = uid.slice(4), e = (E.hw || {})[k] || (E.ap && E.ap.hw || {})[k]; if (!e || e.pop || e.link) return null;
  const b = typeof HWB == "object" ? HWB[k.split("\u0000").slice(0, 3).join("\u0000")] : null;
  const trig = e.ntrig || (e.set || e.new ? e.trig : b && b.trig), device = e.device || (b && b.device);
  return trig && device ? {device, prof: e.prof || null, trig} : null;
}
function teChangeCtrl(c){   // entries about a controller: open the Controllers page on that controller (and the control, when the entry names one)
  const uid = String(c.uid), st = {};
  let dev = null, ctl = null, prof = null;
  if (c.rev == "num"){ const s = uid.slice(4), i = s.indexOf("\u0000"); dev = s.slice(0, i); const id = s.slice(i + 1); if (id.charAt(0) != "#") ctl = id; }
  else if (c.rev == "shp") dev = uid.slice(4);
  else if (c.rev == "hw"){ const e = (E.hw || {})[uid.slice(4)] || (E.ap && E.ap.hw || {})[uid.slice(4)]; if (e){ dev = e.device || null; prof = e.prof || null;
    const own = e.ctl && e.ctl.id != null ? String(e.ctl.id) : null; if (own) ctl = own; } }
  else if (c.rev == "glb"){ const g = (E.ctrlGlobals || {})[uid.slice(4)], k = g && g.kids ? Object.values(g.kids)[0] : null; if (k) dev = k.device || null; }
  if (dev) st.devKey = dev;
  if (dev && prof) st.profs = {[dev]: prof};
  if (ctl) st.c = [ctl];
  window.CTRL_LAST = Object.assign({}, window.CTRL_LAST || {}, {devKey: null, profs: undefined, c: []}, st);
  if (typeof teGo == "function") teGo("ctrl");
  const pick = teCtrlPickOf(c), fr = pick && typeof document.querySelector == "function" ? document.querySelector("#cv2 iframe") : null;
  if (fr) fr.addEventListener("load", ()=>{ try { fr.contentWindow.eval("(" + teCtrlSelect + ")(" + JSON.stringify(pick) + ")"); } catch (e) { console.warn("select control:", e); } }, {once: true});
}
function teChangeGo(c, ev){
  if (c.rev == "num" || c.rev == "shp" || c.rev == "glb" || c.rev == "hw") return teChangeCtrl(c);
  if (c.mx){ if (c.strip) mxSelect(c.strip); else if (!mxOpen) mxToggle(true); return; }
  const it = typeof itemByUid == "function" ? itemByUid(String(c.uid)) : null;
  if (it && c.cls != "del" && it.page != null && it.page >= 0 && it.page <= 98 && D.pages[it.page]) return goWidget(it.uid, c.cls == "act" ? "a" : "w");
  if (it && c.cls == "del" && it.page != null && it.page >= 0 && it.page <= 98 && D.pages[it.page]){   // a deleted widget: its page, nothing to select
    if (mode != "setup") setMode("setup");
    if (mxOpen) mxToggle(false);
    if (it.page !== cur) show(it.page);
  }
  // anything else (page order, a page rename or delete, save points ...) has no single item: the list stays as it is
}
renderChanges = function(P){
  const C = changes(), d = tePendingDiff(), nw = new Set(teCoverage().map(x=>x.key));
  let h = "<div class='acts' style='margin:0 0 10px'><button class='tb primary' id='teapp2'" + (d.n ? "" : " disabled") + ">Apply to draft (" + d.n + ")</button>" +
    "<button class='tb' id='ccopy'>Copy list (for Claude)</button><button class='tb' id='cclear'" + ((C.length || d.n) ? "" : " disabled") + ">Discard all</button></div>";
  if (d.n){
    h += "<div class='draftbar'><b>✎ Not applied yet (" + d.n + ")</b> — these are on screen but not in the Changes list. <b>Apply to draft</b> moves them there; a save applies them too." +
      d.items.map(it=>"<div class='drow'><span>" + esc(teKindWord[it.kind]) + ": " + esc(strip(it.e.t)) + "</span></div>").join("") +
      "<div class='acts' style='margin-top:4px'><button class='tb tbs' id='tediscp'>Discard these edits</button></div></div>";
  }
  if (!C.length) h += "<div class='hint'>" + (d.n ? "The Changes list is empty until you apply." : "No changes yet. Everything stays in this page until you save; the project file is untouched.") + "</div>";
  let g = null;
  C.sort((a, b)=>(a.page - b.page) || (a.at - b.at)).forEach((c, i)=>{
    if (c.grp !== g){ g = c.grp; h += "<div class='pg'>" + esc(g) + "</div>"; }
    const kids = c.kids && c.kids.length;
    h += "<div class='chg " + c.cls + (kids ? " hask" : "") + "' data-i='" + i + "'><div class='t'>" + (c.cls == "del" ? "🗑 " : c.cls == "new" ? "＋ " : c.cls == "act" ? "⚡ " : "✎ ") + esc(strip(c.t)) +
      (c.at ? " <span class='g' style='float:right;margin-right:34px'>" + esc(teTime(c.at)) + "</span>" : "") + "</div><div class='s'>" + c.s +
      (kids ? " <span class='g kt'>▸</span>" : "") + (c.all ? " <b class='allp'>· applies to all projects</b>" : "") + (nw.has(c.key) ? " <b style='color:#ff8a8a'>· NOT written by Save (the editor cannot write this yet)</b>" : "") + "</div>" +
      (kids ? "<div class='kids' style='display:none'>" + c.kids.map(k=>"<div class='kid'>" + k.t + "</div>").join("") + "</div>" : "") + "<button class='tb r' data-r='" + i + "' title='Remove this change (undo with Ctrl+Z)'>✕</button></div>"; });
  P.innerHTML = h;
  P.querySelectorAll(".chg").forEach(el=>el.onclick = e=>{
    const c = C[+el.dataset.i]; if (!c) return;
    if (e.target.dataset && e.target.dataset.r !== undefined){ e.stopPropagation(); return teRemoveAsk(c); }
    if (c.kids && c.kids.length){ const k = el.querySelector(".kids"), open = k.style.display == "none"; k.style.display = open ? "" : "none"; const t = el.querySelector(".kt"); if (t) t.textContent = open ? "▾" : "▸"; return; }   // a line with folded mappings opens / closes them
    teChangeGo(c, e);
  });
  const set = (id, fn)=>{ const b = P.querySelector("#" + id) || document.getElementById(id); if (b) b.onclick = fn; };
  set("teapp2", ()=>teApplyAll());
  set("ccopy", ()=>copyText(changeText()));
  set("tediscp", teDiscardPending);
  if (typeof teSvBkButton == "function") teSvBkButton(P);
  try { if (localStorage.getItem("te_mock_v05_draft")){ const bar = P.querySelector(".acts"), b = document.createElement("button"); b.className = "tb"; b.textContent = "Old saved session…";
    b.title = "A session saved with the old Save session button is still in this browser"; b.onclick = ()=>teOldSessionAsk(true); bar.appendChild(b); } } catch (err) {}
  set("cclear", ()=>{ commit(()=>{ E = {edits: {}, added: [], next: E.next, actions: {}, drafts: {}, hw: {}, hwd: {}, deletedGroups: [], newPages: [], newColours: [], mx: {p: {}, add: {}, del: {}, order: null, nid: (E.mx || {}).nid || 1}}; }); toast("All changes discarded", "Ctrl+Z = undo"); });
};
changeText = function(){
  const C = changes(); if (!C.length) return "Template Editor: no applied changes.";
  return ["Template Editor · " + FILE + " · " + C.length + " change(s)"].concat(C.map(c=>"- " + teTime(c.at) + " " + c.grp + " · " + strip(c.t) + ": " + strip(c.s) + (c.all ? " (applies to all projects)" : "") + (c.kids && c.kids.length ? c.kids.map(k=>"\n    · " + strip(k.t)).join("") : ""))).join("\n");
};

/* ---------- top bar ---------- */
function teUpdateTopDf(){
  const d = tePendingDiff(), b = document.getElementById("teapply"); if (!b) return;
  b.textContent = "Apply to draft (" + d.n + ")"; b.disabled = !d.n; b.classList.toggle("hot", d.n > 0);
  const cb = document.getElementById("tecancel"); if (cb){ cb.disabled = !d.n; cb.title = d.n ? "Drop the " + d.n + " edit(s) that are not applied yet" : "Nothing to cancel"; }
  b.title = d.n ? "Move the " + d.n + " edit(s) you made since the last apply into the Changes list" : "Nothing to apply: everything you did is already in the Changes list";
  const dirty = new Set(d.entries.map(c=>c.page)), pb = document.getElementById("pagebar");
  if (pb) [...pb.children].forEach((x, k)=>{ const j = x.dataset.pg === undefined ? k : +x.dataset.pg; x.classList.toggle("dirty", dirty.has(j)); }); const mb = document.getElementById("temixtop"); if (mb) mb.classList.toggle("dirty", dirty.has(99));
  const N = document.getElementById("chgn"); if (N){ N.textContent = String(teAppliedCount()); N.classList.toggle("hot", teAppliedCount() > 0 || d.n > 0); }
}
const _teDfTop = updateTop;
updateTop = function(){ _teDfTop.apply(this, arguments); teUpdateTopDf(); };
const _teDfAfter = afterChange;
afterChange = function(){ teDf.memo = null; teDf.cov = null; _teDfAfter.apply(this, arguments); teGhostSync(); };
(function(){
  const b = document.getElementById("teapply"); if (b) b.onclick = ()=>teApplyAll();
  const cb = document.getElementById("tecancel"); if (cb) cb.onclick = ()=>{ if (tePendingDiff().n) teDiscardPending(true); };
  const st = document.createElement("style");
  st.textContent = "#teapply{border-color:var(--act);color:var(--act)}#teapply.hot{background:var(--act);color:#000;font-weight:600}#teapply:disabled,#tecancel:disabled{opacity:.45;cursor:default}" +
    ".chg .allp{color:#ffcf7a}.chg .tb.r{font-size:12px}.chg.hask{cursor:pointer}.chg .kids{margin:5px 0 0 12px;padding-left:8px;border-left:2px solid #444;font-size:12px}.chg .kid{padding:1px 0}";
  document.head.appendChild(st);
})();

/* ---------- the payload: built from the APPLIED state, plus the change log for the history CSV ---------- */
function teBuildPayload(state){
  const X = state || teAP();
  return teWith(X, ()=>{
    const P = buildPushPayload(); let log; teFoldOff = 1; try { log = teRawChanges(); } finally { teFoldOff = 0; }   // the history file keeps one line per key, folded or not
    P.changeLog = log.map(c=>({page: teGroupOf(c), item: strip(c.t), change: strip(c.s) + (c.rev == "glb" ? " (applies to all projects)" : "")}));
    return P;
  });
}
// controller shapes / global profiles / save points join the payload the same way the numbers do
(function(){
  const _p = buildPushPayload;
  buildPushPayload = function(){
    const P = _p.apply(this, arguments);
    const sh = Object.keys(E.ctrlShapes || {}).map(dev=>{ const s = E.ctrlShapes[dev], o = {device: dev, shapes: s.shapes}; if (s.crop) o.crop = s.crop; if (s.hidden) o.hidden = s.hidden; return o; });
    if (sh.length) P.shapes = sh;
    const gl = Object.keys(E.ctrlGlobals || {}).map(path=>{ const g = E.ctrlGlobals[path], o = {path, edits: g.edits}; if (g.token) o.token = g.token; return o; });
    if (gl.length) P.globals = gl;
    if (E.savePts) P.savepoints = {keep: E.savePts.keep, remove: E.savePts.remove};
    return P;
  };
})();

/* ---------- the three saves: one window before, the same write path after ---------- */
const TE_SAVE_MODES = {
  project: {title: "Save project", btn: "Save project"},
  version: {title: "Save new version", btn: "Save new version"},
  as: {title: "Save as new project", btn: "Save as new project"}
};
function tePlain(s){ return strip(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"); }   // a Changes row is HTML: back to text before it is escaped again
function teEntryLine(c){ return "<li><b>" + esc(tePlain(c.t)) + "</b> <span class='g'>— " + esc(tePlain(c.s).slice(0, 160)) + (c.all ? " · applies to all projects" : "") + "</span></li>"; }
async function teSaveOpen(mode){
  const M = TE_SAVE_MODES[mode], d = tePendingDiff(), we = d.entries;
  if (mode == "project" && teSvNothingBox()) return;
  let pv = null;
  if (mode == "version"){
    try { pv = await (await fetch("/api/save_version_preview")).json(); } catch (err) { pv = {ok: false, error: String(err)}; }
    if (!pv.ok){ return teSvStopDialog("Cannot make a new version", pv.error || "The editor server did not answer.", {}, false); }
  }
  const pend = d.items.filter(i=>i.kind == "new" || i.kind == "changed"), gone = d.items.filter(i=>i.kind == "gone" || i.kind == "other");
  const pendKeys = new Set(pend.map(i=>i.e.key));
  const appliedNow = we.filter(c=>!pendKeys.has(c.key));
  const allP = we.filter(c=>c.all), sp = teWith(d.W, ()=>E.savePts), hasGlobals = we.some(c=>c.rev == "glb");
  let h = "<h2>" + M.title + "</h2>";
  if (mode == "project"){
    h += "<div class='hint'>Do you want to overwrite the file <b>“" + esc(TE.file) + "”</b>?<br>An archive copy of the current file is made first, in <code>" + esc(TE.archiveDir || "archive") + "</code>.</div>";
  } else if (mode == "version"){
    h += "<div class='hint'>The new file will be called <b>" + esc(pv.name) + "</b> in the same folder.<br>It opens in the editor. The current file <b>“" + esc(pv.current || TE.file) +
      "”</b> moves to the archive folder <code>" + esc(pv.archiveDir || "") + "</code> and is not changed.</div>" +
      (pv.textWillChange ? "<div class='hint'>The version text in the template changes from " + esc((pv.textVersions || [""])[0]) + " to " + esc(pv.version) + ".</div>" : "");
  } else {
    h += "<div class='hint'>A Windows save dialog opens next, so you choose the name and place. The new project opens in the editor. The current file <b>“" + esc(TE.file) + "”</b> is not changed.</div>";
  }
  if (sp) h += "<div class='warn'><b>This removes " + sp.remove + " save point(s) from the file.</b> Loopy can't undo this: the iPad can no longer go back to " + (sp.remove == 1 ? "that state" : "those states") + ".</div>";
  if (allP.length) h += "<div class='warn'><b>Applies to all projects (" + allP.length + "):</b> global profiles are written to their own files, not to the project." +
    "<ul>" + allP.map(teEntryLine).join("") + "</ul>" + (hasGlobals ? "Global profiles change themselves when you save; each old one is copied into an archive folder beside it first. You still copy them to the iPad yourself." : "") + "</div>";
  const gW = teWith(d.W, ()=>E.ctrlGlobals) || {}, gMoved = Object.keys(gW).filter(p=>!allP.some(c=>c.uid == "__gl" + p));   // v0.17: global mappings that moved with a control sit under that control's line
  if (gMoved.length) h += "<div class='warn'><b>Applies to all projects (" + gMoved.length + "):</b> the global profile" + (gMoved.length == 1 ? "" : "s") + " <b>" + gMoved.map(p=>esc(gW[p].label || p)).join("</b>, <b>") +
    "</b> change" + (gMoved.length == 1 ? "s" : "") + " with the controls above (their mappings move to the new value); each old one is copied into an archive folder beside it first. After the save: " +
    gMoved.map(p=>"import " + esc(gW[p].label || p) + " into Loopy again").join("; ") + ".</div>";
  if (pend.length) h += "<div class='sk' style='border-color:var(--act);color:#ffe9b0'><b>Not applied yet (" + pend.length + ")</b> — you have not used “Apply to draft” for these. They are applied now and saved too:<ul>" +
    pend.map(i=>teEntryLine(i.e)).join("") + "</ul></div>";
  if (gone.length) h += "<div class='hint'><b>Undone since the last apply (" + gone.length + ")</b> — these are not saved:<ul>" + gone.map(i=>"<li>" + esc(strip(i.e.t)) + "</li>").join("") + "</ul></div>";
  const uw = teSvUnwritten(d.W);   // the page-side safety net: entries the payload does not carry, named BEFORE the save
  if (uw.length) h += "<div class='warn' style='border-color:#ff7a7a;color:#ffd0d0'><b>✗ " + uw.length + " change(s) cannot be written by this save</b> — the file keeps what it has for these; everything else is written:" +
    teSvList(uw.map(teSvWhat)) + "</div>";
  const rest = appliedNow.filter(c=>!c.all);
  h += "<details" + (pend.length ? "" : " open") + "><summary>Changes in the list (" + rest.length + ")</summary><ul>" + (rest.length ? rest.map(teEntryLine).join("") : "<li>none</li>") + "</ul></details>";
  h += "<div class='hint' id='teskipbox'></div>";
  h += "<div class='row'><button class='tb' id='tesvno'>Cancel</button><button class='tb primary' id='tesvgo'>" + M.btn + "</button></div>";
  const B = teSvShow(h);
  document.getElementById("tesvno").onclick = closeModal;
  document.getElementById("tesvgo").onclick = ()=>teSaveGo(mode);
  const open = typeof probTotal == "function" ? probTotal() : 0;
  if (open) B.querySelector("#teskipbox").insertAdjacentHTML("beforebegin", "<div class='hint'>ℹ " + open + " problem(s) still open (Problems tab). Saving with open problems is allowed.</div>");
  let P0; try { P0 = teBuildPayload(d.W); } catch (err) { P0 = null; document.getElementById("teskipbox").innerHTML = "⚠ " + esc(String(err)); }
  if (P0 && mode != "as") teSvPreviewBox(B.querySelector("#teskipbox"), P0); else if (P0) document.getElementById("teskipbox").remove();
}
async function teSaveGo(mode){
  teApplyAll({quiet: true});   // anything not applied yet is applied now, so the payload below has everything
  let P; try { P = teBuildPayload(); } catch (err) { return teSvStopDialog("Could not collect the changes", String(err), {}, false); }
  return doPush(P, mode);
}
openApply = function(){ return teSaveOpen("project"); };
(function(){   // the buttons of the top row
  const a = document.getElementById("apply"), v = document.getElementById("tesavever"), s = document.getElementById("btnsaveas");
  if (a) a.onclick = ()=>teSaveOpen("project");
  if (v) v.onclick = ()=>teSaveOpen("version");
  if (s) s.onclick = ()=>teSaveOpen("as");
})();

/* ---------- an old saved session ("Save session" of earlier versions): offered once, never dropped silently ---------- */
function teOldSessionAsk(force){
  let raw = null; try { raw = localStorage.getItem("te_mock_v05_draft"); } catch (err) {}
  if (!raw) return false;
  const seen = teSvStore("te_old_session_offered_v1"); if (seen[TE.path] && !force) return false;
  let X; try { X = JSON.parse(raw); } catch (err) { return false; }
  const n = Object.keys(X.edits || {}).length + (X.added || []).length + Object.keys(X.actions || {}).length + Object.keys(X.drafts || {}).length +
    Object.keys(X.hw || {}).length + Object.keys(X.hwd || {}).length + (X.newPages || []).length + (X.newColours || []).length + (X.deletedGroups || []).length;
  if (!n) return false;
  seen[TE.path] = Date.now(); teSvPut("te_old_session_offered_v1", seen);
  teSvShow("<h2>An older saved session was found</h2><div class='okb'>This browser holds a session saved with the old “Save session” button (about " + n + " edit(s)). " +
    "It is not tied to a file, so it may not fit <b>" + esc(TE.file) + "</b>.</div><div class='hint'>Load it to get its edits back as edits that are not applied yet. Entries that are already in the file or point at things that are gone are dropped and listed. " +
    "The editor asks about it only once per project. If you say “Not now”, it stays in this browser and the Changes tab keeps a button “Old saved session…”.</div>" +
    "<div class='row'><button class='tb' id='teosno'>Not now</button><button class='tb' id='teosdel'>Delete it</button><button class='tb primary' id='teosyes'>Load it</button></div>");
  document.getElementById("teosno").onclick = closeModal;
  document.getElementById("teosdel").onclick = ()=>{ try { localStorage.removeItem("te_mock_v05_draft"); } catch (err) {} closeModal(); toast("Old session deleted", ""); };
  document.getElementById("teosyes").onclick = ()=>{ closeModal(); teOldSessionLoad(); };
  return true;
}
const teOldSessionOffer = ()=>teOldSessionAsk(false);
function teOldSessionLoad(){
  let X; try { X = JSON.parse(localStorage.getItem("te_mock_v05_draft") || "null"); } catch (err) { return toast("The old session is damaged", String(err)); }
  if (!X) return toast("No old session found", "");
  delete X.ap; delete X.apTs; delete X.apOld;
  teSvApply(X, "Old session loaded", true, true);
}

/* ---------- the Controllers page (an iframe of this page) shares its pending edits through window.CTRL_API ----------
   The pending state is E.ctrlNums (MIDI numbers), E.ctrlShapes (shapes), E.ctrlGlobals (global profiles) and the mapping drafts E.hwd / E.hw.
   They live in THIS page's E, so undo, the auto-backup (and with it a reload or a crash), "Apply to draft", the Changes list and the save
   cover them without any copy of the state in the iframe. The iframes read the state when they open (overlay) and write it with these calls. */
function teShapesSummary(cur, base){
  const a = cur.shapes || {}, b = base.shapes || {}, ids = Object.keys(a), bi = Object.keys(b);
  const added = ids.filter(i=>!(i in b)).length, removed = bi.filter(i=>!(i in a)).length;
  const moved = ids.filter(i=>(i in b) && JSON.stringify(a[i]) !== JSON.stringify(b[i])).length, parts = [];
  if (added) parts.push(added + " added"); if (removed) parts.push(removed + " removed"); if (moved) parts.push(moved + " changed");
  if (JSON.stringify(cur.crop || {}) !== JSON.stringify(base.crop || {})) parts.push("crop changed");
  if (JSON.stringify((cur.hidden || []).slice().sort()) !== JSON.stringify((base.hidden || []).slice().sort())) parts.push("hidden shapes changed");
  return parts.length ? parts.join(", ") : "shapes changed";
}
function teShapesStage(device, cur, base, label){
  const same = JSON.stringify(cur.shapes) === JSON.stringify(base.shapes) && JSON.stringify(cur.crop || {}) === JSON.stringify(base.crop || {}) &&
    JSON.stringify((cur.hidden || []).slice().sort()) === JSON.stringify((base.hidden || []).slice().sort());
  commit(()=>{
    if (same){ if (E.ctrlShapes){ delete E.ctrlShapes[device]; if (!Object.keys(E.ctrlShapes).length) delete E.ctrlShapes; } }
    else { E.ctrlShapes = E.ctrlShapes || {}; E.ctrlShapes[device] = {shapes: JSON.parse(JSON.stringify(cur.shapes)), crop: cur.crop ? Object.assign({}, cur.crop) : undefined,
      hidden: (cur.hidden || []).slice(), sum: teShapesSummary(cur, base) + " · " + (label || device), label: label || device}; }
  });
  return same ? 0 : 1;
}
function teGlobalStage(path, g){   // g = {name, edits:[...], label, sum}; no edits = nothing pending for that profile
  commit(()=>{
    if (!g || !(g.edits || []).length){ if (E.ctrlGlobals){ delete E.ctrlGlobals[path]; if (!Object.keys(E.ctrlGlobals).length) delete E.ctrlGlobals; } }
    else { E.ctrlGlobals = E.ctrlGlobals || {}; E.ctrlGlobals[path] = JSON.parse(JSON.stringify(g)); }
  });
  return g && (g.edits || []).length ? 1 : 0;
}
(function(){
  const A = window.CTRL_API; if (!A) return;
  A.shapes = ()=>JSON.parse(JSON.stringify(E.ctrlShapes || {}));
  A.stageShapes = (device, cur, base, label)=>teShapesStage(device, cur, base, label);
  A.globals = ()=>JSON.parse(JSON.stringify(E.ctrlGlobals || {}));
  A.stageGlobal = (path, g)=>teGlobalStage(path, g);
  A.newItems = ()=>({widgets: (E.added || []).length, pages: (E.newPages || []).length});   // things made in this session that have no real id until the save
})();

// startup: after the last-save result / the auto-backup question (those come first), an old saved session is offered once
setTimeout(()=>{ const m = document.getElementById("modal"); if (m && m.style.display === "flex") return; teOldSessionOffer(); }, 200);
teUpdateTopDf();   // the button starts with the right text and state

/* ---------- the top row stays visible and usable on every page and view ----------
   The full-screen views (Controllers, Hardware bindings, Plugins, Global profiles) start BELOW the top row, so "Apply to draft (N)" and the
   three save buttons are always there. --tetop follows the real height of the top row (it wraps to two rows on a narrow screen). */
(function(){
  const st = document.createElement("style");
  st.textContent = "#top{position:relative;z-index:9600}#plroot,#cv,#cv2{top:var(--tetop,52px)!important}#modal{top:var(--tetop,52px)!important;z-index:9500}#toast{z-index:9700}#top #recent{width:140px;max-width:140px}";
  document.head.appendChild(st);
  const top = document.getElementById("top");
  const fit = ()=>{ try { const h = top && top.offsetHeight; if (h) document.documentElement.style.setProperty("--tetop", h + "px"); } catch (err) {} };
  fit(); addEventListener("resize", fit);
  if (typeof ResizeObserver != "undefined" && top) new ResizeObserver(fit).observe(top);
  const _f = afterChange; afterChange = function(){ _f.apply(this, arguments); fit(); };
})();
