/* ---- build 5, point 10: page order. Right-click a page button -> Move up / Move down.
   A page keeps its place in D.pages (its number inside the editor never changes, so every reference to it stays right); only the ORDER of the
   page buttons is staged, in E.pageOrder = [page key, ...] (an existing page: its Scene id; a new page: its uid). Changes lists it ("Page order"),
   one Ctrl+Z undoes a move, and the save sends payload.pageOrder, which makes the writer reorder Project.scenes (only that list changes). ---- */
function tePgKey(p){ return String(p.isNew ? p.uid : p.sid); }
function tePgOrder(){      // D.pages indexes in the order the page buttons are shown
  const idx = D.pages.map((p, i)=>i), keys = E.pageOrder;
  if (!keys || !keys.length) return idx;
  const pos = new Map(keys.map((k, j)=>[String(k), j]));
  const at = i=>pos.has(tePgKey(D.pages[i])) ? pos.get(tePgKey(D.pages[i])) : 1e6 + i;
  return idx.slice().sort((a, b)=>at(a) - at(b));
}
function tePgMoved(){ return tePgOrder().some((i, j)=>i !== j); }
function tePgMove(i, d){
  const ord = tePgOrder(), j = ord.indexOf(i), k = j + d;
  if (j < 0 || k < 0 || k >= ord.length) return;
  commit(()=>{
    const o = tePgOrder(); const t = o[j]; o[j] = o[k]; o[k] = t;
    E.pageOrder = o.map(x=>tePgKey(D.pages[x]));
    if (!tePgMoved()) delete E.pageOrder;
  });
  if (typeof tePgProbe === "function") tePgProbe();
}
const _tePoMenu0 = tePageMenu;
tePageMenu = function(i, e){
  const p = D.pages[i]; if (!p) return;
  const _mx = mxMenu;
  mxMenu = function(ev, title, items){
    mxMenu = _mx;
    items = items.slice();
    const ord = tePgOrder(), j = ord.indexOf(i), at = items.findIndex(x=>x === "-");
    const mv = [["Move up", j > 0 ? ()=>tePgMove(i, -1) : null, j > 0 ? "" : "h"], ["Move down", j < ord.length - 1 ? ()=>tePgMove(i, 1) : null, j < ord.length - 1 ? "" : "h"]];
    items.splice(at < 0 ? items.length : at, 0, mv[0], mv[1]);
    return _mx(ev, title, items);
  };
  try { return _tePoMenu0(i, e); } finally { mxMenu = _mx; }
};
// global profiles name widgets by page POSITION: a profile read next to the project that targets a position whose page changes is named
const TEPG = {hits: [], delHits: [], delKey: null};
// the page positions (0-based, = index in Project.scenes) one action of a global profile names: a widget / clip position, or "Scene Activate" with the page as Subject
function teGlobalActPages(a){
  if (a && a.target && a.target.pos) return [a.target.pos[1]];
  if (a && a.id === "Scene Activate" && /^\d+$/.test(String(a.subj || ""))) return [Number(a.subj)];
  return [];
}
// ONE check for move and delete: the loaded, ok, not unlinked global profiles with a mapping on a page position for which test(pos) is true -> done(names)
function teGlobalPageHits(test, done){
  fetch("/api/globals/all", {method: "POST", headers: {"X-TE": "1", "Content-Type": "application/json"}, body: "{}"}).then(r=>r.json()).then(g=>{
    let unl = []; try { unl = JSON.parse(localStorage.getItem("te.globals.unloaded") || "[]") || []; } catch (err) {}
    done(((g && g.items) || []).filter(x=>x && x.ok !== false && !unl.includes(x.path)).filter(x=>(x.rows || []).some(r=>(r.actions || []).some(a=>teGlobalActPages(a).some(test)))).map(x=>x.name || x.path));
  }).catch(()=>{});
}
function tePgProbe(){
  if (!tePgMoved()){ TEPG.hits = []; return; }
  const ord = tePgOrder(), file = D.pages.map((p, i)=>i).filter(i=>!D.pages[i].isNew);
  const moved = new Set(); file.forEach((i, pos)=>{ if (ord.filter(x=>!D.pages[x].isNew)[pos] !== i) moved.add(pos); });
  teGlobalPageHits(pos=>moved.has(pos), names=>{ TEPG.hits = names; try { renderPanel(); } catch (err) {} });
}
function teGlobalMoveNote(){ return TEPG.hits.length ? "Global profile(s) " + TEPG.hits.join(", ") + " name widgets by page position and will point at other pages after this move. Check them on the Controllers page." : ""; }
// delete: every page after a deleted one moves up one place, the deleted page itself is gone
function tePgFilePos(i){ return D.pages.slice(0, i).filter(q=>!q.isNew).length; }
function teDelLowPos(extra){       // lowest file position among the staged deletes (+ the page index `extra` being asked about); null = none
  const ps = (E.deletedScenes || []).map(d=>D.pages.findIndex(q=>String(q.sid) === String(d.sid))).filter(j=>j >= 0);
  if (extra != null && extra >= 0) ps.push(extra);
  return ps.length ? Math.min.apply(null, ps.map(tePgFilePos)) : null;
}
function teGlobalDeleteNote(names){ return names && names.length ? "Global profile(s) " + names.join(", ") + " name widgets by page position and will point at other pages (or at nothing, for the deleted page) after this save. Check them on the Controllers page." : ""; }
function tePgDelProbe(){
  const low = teDelLowPos(), key = low == null ? "" : String(low);
  if (key === (TEPG.delKey || "")) return;
  TEPG.delKey = key; TEPG.delHits = [];
  if (low == null) return;
  teGlobalPageHits(pos=>pos >= low, names=>{ if ((TEPG.delKey || "") !== key) return; TEPG.delHits = names; try { renderPanel(); } catch (err) {} });
}
// the delete box: fills its warning line once the profiles are read (the page asked about counts together with the ones already staged)
function teGlobalDelBox(i){
  const low = teDelLowPos(i); if (low == null) return;
  teGlobalPageHits(pos=>pos >= low, names=>{
    const el = document.getElementById("dpglobal"), w = teGlobalDeleteNote(names);
    if (el && w){ el.innerHTML = "\u26A0 " + esc(w); el.style.display = ""; }
  });
}
const _tePoChanges0 = changes;
changes = function(){
  const out = _tePoChanges0();
  if (tePgMoved()){
    const names = tePgOrder().map(i=>D.pages[i].name).join(" | "), w = teGlobalMoveNote();
    out.unshift({uid: "__po", page: -1, cls: "edit", t: "Page order", s: esc(names) + (w ? " <i>" + esc(w) + "</i>" : "")});
  }
  tePgDelProbe();
  const dn = teGlobalDeleteNote(TEPG.delHits);
  if (dn){ const r = out.find(x=>String(x.uid).indexOf("__ds") === 0); if (r) r.s += " <i>" + esc(dn) + "</i>"; }
  return out;
};
const _tePoPayload0 = buildPushPayload;
buildPushPayload = function(){
  const P = _tePoPayload0.apply(this, arguments);
  if (tePgMoved()) P.pageOrder = tePgOrder().map(i=>{ const p = D.pages[i]; return p.isNew ? String(p.uid) : Number(p.sid); });
  return P;
};
// Undo, Redo, Cancel draft and Discard change the order too: the page buttons follow
const _tePoAfter0 = afterChange;
afterChange = function(){
  const shown = [...document.querySelectorAll("#pagebar button[data-pg]")].map(b=>+b.dataset.pg).join(",");
  if (shown && shown !== tePgOrder().join(",")) teRenderPageBar();
  _tePoAfter0.apply(this, arguments);
};
