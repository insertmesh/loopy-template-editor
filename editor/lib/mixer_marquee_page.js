/* ---- TE-186: marquee select of strips in the Mixer (lib\marquee_page.js); the selection is the multi-selection of mxMultiToggle ---- */
function teMxMarqueeDown(e){
  const W = document.getElementById("mxstrips"), t = e.target;
  if (e.button !== 0 || !t || !t.closest || teMqOnScrollbar(e) || t.closest("input,select,textarea")) return;
  const thing = t.closest("[data-mi],[data-fad],[data-bal],.sgrip,[draggable=true],button,[data-sectog],[data-rowtog],[data-pick],[data-dest]");
  if (thing && !teIsMarquee()) return;
  e.stopPropagation(); hideMenu();   // no fader / balance / send drag starts
  const add = teMqAdd(e), own = t.closest(".strip");
  let base = [];
  teMarquee(e, {scroll: [W],
    begin(){
      if (add){
        base = mxM.kind == "strip" ? mxM.keys.slice() : [];
        const c = base.length ? null : mxCurKey(); if (c && pk_(c).kind == "strip") base = [c];
      } else { mxSel = null; mxSub = null; }
    },
    move(r){
      const hits = [...W.querySelectorAll(".strip[data-strip]")].filter(el => teMqHit(el, r)).map(el => "strip|" + el.dataset.strip + "|" + el.dataset.strip + "|");
      const keys = [...new Set(base.concat(hits))];
      mxM = {kind: keys.length ? "strip" : null, keys};
      W.querySelectorAll(".msel").forEach(x => x.classList.remove("msel"));
      if (!add) W.querySelectorAll(".sel").forEach(x => x.classList.remove("sel"));
      W.querySelectorAll(".sth[data-mi]").forEach(x => x.classList.toggle("msel", mxIsSel(x.dataset.mi)));
    },
    end(){ mxSetMulti(mxM.keys); },
    // a press on a fader, balance or send knob without a drag picks its strip, as with "Select"
    click(){ if (own && !add && t.closest("[data-fad],[data-bal],[data-send]")) mxPickStrip(own.dataset.strip); }});
}
(function(){ const W = document.getElementById("mxstrips"); if (W) W.addEventListener("pointerdown", teMxMarqueeDown, true); })();
