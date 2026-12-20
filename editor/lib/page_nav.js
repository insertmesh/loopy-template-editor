/* ---- build 7: ONE navigation function for the top bar (Setup, iPad preview, Controllers..., Plugins..., Changes) ----
   Pages: "setup", "preview", "changes" (the Changes tab of the side panel), "ctrl" (Controllers page, overlay #cv2), "plugins" (Plugins page, overlay #plroot).
   The Mixer is a panel and not a page: its open / closed state (mxOpen) is never touched here; the two overlays cover it and it is back when they close.
   teGo(page): every top-bar button calls it. It leaves the page you are on the way that page's own Close button does (nothing is dropped:
   the Controllers page stages what it holds, the Plugins page keeps its drafts in E.mx), then opens the page you asked for.
   Clicking the button of the page you are already on does nothing. teNavClose(page) = the Close button / Esc of an overlay: back to the page you came from. */
const teNav = {saving: 0, waiters: [], back: {}, prevTab: null};
function teNavOverlay(p){ return p === "ctrl" || p === "plugins"; }
function teNavBase(){ return mode == "preview" ? "preview" : tab == "c" ? "changes" : "setup"; }   // the page underneath the overlays (they never change mode / tab)
function teNavCur(){
  if (window.teCtrl && teCtrl.isOpen()) return "ctrl";
  if (window.PLUGINS_TAB && PLUGINS_TAB.isOpen()) return "plugins";
  return teNavBase();
}
/* a value still being typed in a field is finished as if Enter was pressed: the field loses the focus, so its own change handler runs */
function teNavFinishTyping(){
  const a = document.activeElement;
  if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || "") && !(a.closest && a.closest("#modal")) && a.blur) a.blur();
}
/* an open pop-up (#modal) closes as Cancel: the Cancel / No / Close button of the dialog if it has one, else closeModal() */
function teNavCancelModal(){
  const m = document.getElementById("modal");
  if (!m || m.style.display !== "flex") return;
  const box = document.getElementById("mbox"), bs = box && box.querySelectorAll ? [...box.querySelectorAll("button[id]")] : [];
  const c = bs.find(b => /(cancel|no|close)$/i.test(b.id) && !b.disabled);
  if (c) { try { c.click(); } catch (e) {} }
  if (m.style.display === "flex") closeModal();
}
function teNavLeave(from, to){
  if (from === "ctrl") teCtrl.leave();
  else if (from === "plugins") PLUGINS_TAB.close();
}
function teNavOpen(to, from, closing){
  if (to === "ctrl") { teNav.back.ctrl = !closing && teNavOverlay(from) ? from : null; teCtrl.open(); return; }
  if (to === "plugins") { teNav.back.plugins = !closing && teNavOverlay(from) ? from : null; PLUGINS_TAB.open(); return; }
  if (to === "changes") {
    if (mode != "setup") setMode("setup");
    if (tab != "c") { teNav.prevTab = tab; tab = "c"; }
    renderPanel(); return;
  }
  // setup / preview: leave the Changes tab for the tab that was open before it
  const wasChanges = tab == "c";
  if (wasChanges) tab = teNav.prevTab && teNav.prevTab != "c" ? teNav.prevTab : "w";
  if (mode != to) setMode(to); else if (wasChanges) renderPanel();
}
function teGo(to, opt){
  opt = opt || {};
  if (teNav.saving) return new Promise(res => teNav.waiters.push(res)).then(() => teGo(to, opt));   // a running save finishes first
  const from = teNavCur();
  if (from === to) return;
  teNavFinishTyping();
  teNavCancelModal();
  teNavLeave(from, to);
  teNavOpen(to, from, !!opt.closing);
}
function teNavClose(overlay){
  if (teNavCur() !== overlay) return;
  teGo(teNav.back[overlay] || teNavBase(), {closing: true});
}
(function(){
  const _dp = doPush;
  doPush = async function(){
    teNav.saving++;
    try { return await _dp.apply(this, arguments); }
    finally { if (--teNav.saving === 0) teNav.waiters.splice(0).forEach(f => f()); }
  };
  document.querySelectorAll("#mode button").forEach(b => b.onclick = () => teGo(b.dataset.m));
  const chg = document.getElementById("chgbtn"); if (chg) chg.onclick = () => teGo("changes");
  const cv = document.getElementById("cvbtn"); if (cv) cv.onclick = () => teGo("ctrl");
  const pl = document.getElementById("plbtn"); if (pl) pl.onclick = () => teGo("plugins");
})();
