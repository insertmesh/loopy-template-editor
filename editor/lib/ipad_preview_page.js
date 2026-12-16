/* ---------- round 1, item 7: Setup | iPad preview ----------
   The Play / Setup switch of the first mockup is gone (clicking a clip only faked record / play / stop, and the level meters were animated). The editor opens
   in Setup. "iPad preview" is a READ-ONLY view of the current page as Loopy shows it on an iPad: the iPad screen (4:3) is drawn with its zones as plain
   grey areas, and the page inside it with the normal widget drawing. The size and place of the page come from tePreviewGeometry (ipad_preview_geometry.js).
   Page switching works; editing, dragging, the palette and snapping do not (they need Setup). Applied and not-applied edits are shown, because the page is
   drawn from the same items as in Setup. It is a view only: no project setting, no layout rule. */
const TE_PV_NOTE = "Approximate: 4:3 iPad with the plugin rows visible";
function tePreviewOff(){ const s = document.getElementById("ipadscr"); if (s && s.remove) s.remove(); }
function tePreviewLayout(st, cv, items){
  const pad = 16, noteH = 24, W = Math.max(60, st.clientWidth - pad * 2), H = Math.max(60, st.clientHeight - pad * 2 - noteH), ratio = TE_IPAD.w / TE_IPAD.h;
  const dw = Math.max(60, Math.min(W, H * ratio)), dh = dw / ratio, left = pad + (W - dw) / 2, top = pad + (H - dh) / 2, k = dw / TE_IPAD.w;
  const G = tePreviewGeometry(items.map(i=>i.frame), TE_IPAD.w, TE_IPAD.h);
  let scr = document.getElementById("ipadscr");
  if (!scr){ scr = document.createElement("div"); scr.id = "ipadscr"; st.insertBefore(scr, cv); }
  const F = TE_IPAD.free, pc = v=>(v * 100).toFixed(3) + "%";
  scr.style.left = left + "px"; scr.style.top = top + "px"; scr.style.width = dw + "px"; scr.style.height = dh + "px";
  scr.innerHTML = '<div class="pvz" style="left:0;top:0;width:100%;height:' + pc(F.y0) + '"><span>top toolbar</span></div>' +
    '<div class="pvz" style="left:' + pc(F.x1) + ';top:' + pc(F.y0) + ';width:' + pc(1 - F.x1) + ';height:' + pc(F.y1 - F.y0) + '"><span class="v">page icons</span></div>' +
    '<div class="pvz" style="left:0;top:' + pc(F.y1) + ';width:100%;height:' + pc(1 - F.y1) + '"><span>plugin rows + bottom toolbar</span></div>' +
    '<div class="pvz" style="left:0;top:' + pc(F.y0) + ';width:' + pc(F.x0) + ';height:' + pc(F.y1 - F.y0) + '"></div>' +
    '<div class="pvf" style="left:' + pc(F.x0) + ';top:' + pc(F.y0) + ';width:' + pc(F.x1 - F.x0) + ';height:' + pc(F.y1 - F.y0) + '"></div>' +
    '<div class="pvn">' + TE_PV_NOTE + '</div>';
  return {u: G.empty ? k * 60 : G.u * k, left: left + G.offX * k, top: top + G.offY * k, w: G.empty ? 0 : G.box.w * G.u * k, h: G.empty ? 0 : G.box.h * G.u * k, empty: G.empty};
}
(function(){
  const s = document.createElement("style");
  s.textContent = "#ipadscr{position:absolute;pointer-events:none;border:3px solid #4a4a54;border-radius:16px;background:#15151a;overflow:visible}" +
    "#ipadscr .pvz{position:absolute;background:#2b2b31;display:flex;align-items:center;justify-content:center;color:#6d6d78;font-size:11px;overflow:hidden}" +
    "#ipadscr .pvz span.v{writing-mode:vertical-rl}#ipadscr .pvf{position:absolute;background:#0b0b0f;border:1px dashed #33333c}" +
    "#ipadscr .pvn{position:absolute;left:0;right:0;top:100%;margin-top:6px;text-align:center;color:#8a8a96;font-size:11px}" +
    "body.preview #canvas .w{cursor:default}";
  document.head.appendChild(s);
})();
setMode("setup");
