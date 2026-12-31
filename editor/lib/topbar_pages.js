/* ---- v0.17 (TE-80): the top-bar "Widgets" and "Mixer" buttons. Both go through teGo (lib\page_nav.js), so they work from every page.
   Widgets = the same as "✥ Setup" (and it also closes the Mixer panel, so the widget page is what you see).
   Mixer (#temixtop) = open / close the mixer (the bottom Mixer button is gone; key M does the same). Opened from the Controllers or Plugins page it leaves that page the way its own Close does
   and remembers it: Close (✕ Close, the Mixer button again, Esc) goes back to that page. Key M stays as it was.
   Pressed look (the editor's own active style, class "on"): exactly one of Widgets / Controllers / Plugins / Mixer while its page is shown; none on iPad preview and Changes. */
const teMx = {back: null};
(function(){
  const _tg = mxToggle;
  mxToggle = function(on){
    const was = mxOpen;
    _tg.apply(this, arguments);
    if (!mxOpen) teMx.back = null;
    teMxSync();
    return was;
  };
  const _ut = updateTop;
  updateTop = function(){ _ut.apply(this, arguments); teMxSync(); };
  function teMxSync(){
    const t = document.getElementById("temixtop"); if (!t) return;
    t.textContent = "\u{1F39A} Mixer";
    const cur = teNavCur(), ov = teNavOverlay(cur);
    const want = ov ? cur : mxOpen ? "mixer" : cur === "setup" ? "widgets" : "";
    [["widgets", "tewidgets"], ["ctrl", "cvbtn"], ["plugins", "plbtn"], ["mixer", "temixtop"]].forEach(([k, id]) => {
      const e = document.getElementById(id); if (e) e.classList.toggle("on", k === want);
    });
  }
  window.teMxSync = teMxSync;
  function teMixerClose(){
    const back = teMx.back;
    mxToggle(false);
    if (back) teGo(back, {closing: true});
  }
  function teMixerTop(){
    const from = teNavCur();
    if (teNavOverlay(from)) {   // the page on top is Controllers / Plugins: leave it (nothing dropped), show the Mixer, remember the page
      teGo(teNavBase());
      teMx.back = from;
      if (!mxOpen) mxToggle(true);
      teMxSync();
      return;
    }
    if (mxOpen) teMixerClose(); else mxToggle(true);
  }
  function teWidgetsTop(){
    teGo("setup");
    if (mxOpen) mxToggle(false);
    if (tab == "m" || tab == "c") { tab = "w"; renderPanel(); }
  }
  window.teMixerClose = teMixerClose;
  const w = document.getElementById("tewidgets"); if (w) w.onclick = teWidgetsTop;
  const m = document.getElementById("temixtop"); if (m) m.onclick = teMixerTop;
  const x = document.getElementById("mxclose"); if (x) x.onclick = teMixerClose;
  document.addEventListener("keydown", ev => {
    if (ev.key != "Escape" || !mxOpen || !teMx.back || ev.defaultPrevented) return;
    if (teNavOverlay(teNavCur())) return;
    const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || "")) return;
    const md = document.getElementById("modal"); if (md && md.style.display === "flex") return;
    if (typeof mxM !== "undefined" && mxM.keys.length) return;
    ev.preventDefault(); teMixerClose();
  });
  const wrap = f => function(){ const r = f.apply(this, arguments); teMxSync(); if (r && r.then) r.then(teMxSync); return r; };
  setMode = wrap(setMode); renderPanel = wrap(renderPanel); teGo = wrap(teGo);
  ["cv2", "plroot"].forEach(id => { const e = document.getElementById(id); if (e && window.MutationObserver) new MutationObserver(teMxSync).observe(e, {attributes: true, attributeFilter: ["style", "class"]}); });
  teMxSync();
})();
/* ---- v0.20.007 (TE-143): a project of another Loopy version. TE.saves: "all" = every save (another build: only the list of the check is added); "new" = every save makes a new file;
   "none" = view only. The server refuses the same things by itself (lp_core.may_save). A click on the file name lists what the check found. */
(function(){
  if (!TE.saves || (TE.saves == "all" && !TE.check)) return;
  const $ = id => document.getElementById(id), view = TE.saves == "none", K = TE.check || {}, bad = K.failures || [], extra = K.unknown || [];
  const off = (id, title) => { const b = $(id); if (b){ b.disabled = true; b.title = title; } };
  if (TE.saves != "all") off("apply", view ? "View only" : "Not for this Loopy version: use Save new version or Save as new project");
  if (view) ["tesavever", "btnsaveas", "board"].forEach(id => off(id, "View only"));
  else if (TE.saves == "new" && $("tesavever")) $("tesavever").title = "Save as the next version: the new file opens, the current file is not changed";
  const chip = $("tefile");
  if (chip){
    chip.style.cursor = "pointer"; chip.title = "Build check";
    chip.onclick = () => {
      const part = (t, L) => L.length ? "<h3>" + t + " (" + L.length + ")</h3>" + teSvList(L.map(esc)) : "";
      teSvShow("<h2>Build check: Loopy Pro build " + esc(TE.build) + "</h2><div style='max-height:60vh;overflow:auto'>" + part("Different", bad) + part("New, kept as it is", extra) +
        (bad.length || extra.length ? "" : "<div class='okb'>✓</div>") + "</div><div class='row'><button class='tb primary' id='tebcok'>OK</button></div>");
      $("tebcok").onclick = closeModal;
    };
  }
  if (view){   // every edit goes through commit(), a drag through cleanEdits(): nothing is changed, the page is drawn again as it was
    commit = function(){ afterChange(); toast("View only", ""); };
    cleanEdits = function(){ if (undoS.length){ E = JSON.parse(undoS.pop()); toast("View only", ""); } };
  }
})();
