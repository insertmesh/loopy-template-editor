/* ---- top row (v0.22.002): tooltip delay, the Zoom dropdown, cancel for a Windows file window ---- */
const TE_TIP_MS = 1000;
(function(){   // the tooltip box only after TE_TIP_MS of resting on a widget; leaving or pressing takes it away at once
  const T = document.getElementById("tip"); if (!T) return;
  const show = tip;
  let p = null, timer = 0, down = false;
  const stop = ()=>{ clearTimeout(timer); timer = 0; };
  const hide = ()=>{ stop(); T.style.display = "none"; };
  const arm = ()=>{ stop(); timer = setTimeout(()=>{ timer = 0;
    if (!p || down || (p.el && p.el.isConnected === false)) return;
    const M = document.getElementById("menu"); if (M && M.style.display === "block") return;
    show(p.it, {clientX: p.x, clientY: p.y}); }, TE_TIP_MS); };
  tip = function(it, e){ p = {it: it, el: e && e.currentTarget, x: e.clientX, y: e.clientY}; T.style.display = "none"; arm(); };
  const inside = t => !!(p && p.el && t && p.el.contains(t));
  document.addEventListener("pointermove", e=>{
    if (down && !e.buttons) down = false;
    if (!inside(e.target) || T.style.display === "block") return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 3){ p.x = e.clientX; p.y = e.clientY; arm(); }   // still moving: not resting yet
  }, true);
  document.addEventListener("pointerout", e=>{ if (inside(e.target) && !inside(e.relatedTarget)){ hide(); p = null; } }, true);
  document.addEventListener("pointerdown", ()=>{ down = true; hide(); }, true);
  document.addEventListener("pointercancel", ()=>{ down = false; }, true);
  document.addEventListener("pointerup", e=>{ down = false; const x = e.clientX, y = e.clientY;
    setTimeout(()=>{ const t = document.elementFromPoint && document.elementFromPoint(x, y), el = t && t.closest && t.closest(".w");   // a click may have drawn the page again
      if (el && el._it){ p = {it: el._it, el: el, x: x, y: y}; arm(); } else p = null; }, 0);
  }, true);
})();
(function(){   // Zoom: the page runs in a frame of the server's outer page, which scales it (all positions inside stay as with browser zoom)
  let P = null; try { P = window.parent !== window && window.parent.teZoomSet ? window.parent : null; } catch (e) {}
  const at = document.getElementById("tbr1"); if (!P || !at) return;
  const l = document.createElement("label"); l.id = "tezoom"; l.style.cssText = "display:flex;align-items:center;gap:5px;font-size:12px";
  l.innerHTML = 'Zoom <select class="tb" id="zoomsel">' + P.TE_ZOOMS.map(v=>'<option value="' + v + '">' + v + ' %</option>').join("") + '</select>';
  at.appendChild(l);
  const s = l.querySelector("select"); s.value = String(P.teZoomGet());
  s.onchange = ()=>{ P.teZoomSet(+s.value); s.blur(); };
})();
/* A request is waiting for a Windows file window and doc shows a [data-pickcancel] button. The window is closed by that button, and also when
   the message is gone some other way (Esc, another dialog), so a file can't be chosen later by surprise. Returns the function to call on the answer. */
function tePickWatch(doc){
  doc = doc || document;
  const btn = ()=>doc.querySelectorAll && [...doc.querySelectorAll("[data-pickcancel]")].find(b=>b.getClientRects().length);   // a closed dialog keeps its old button, hidden
  if (!btn()) return ()=>{};
  let timer = 0;
  const stop = ()=>{ clearInterval(timer); doc.removeEventListener("click", onClick, true); };
  const cancel = ()=>{ stop(); fetch("/api/pick_cancel", {method: "POST", headers: {"X-TE": "1"}}).catch(()=>{}); };
  const onClick = e=>{ if (e.target.closest && e.target.closest("[data-pickcancel]")){ const b = btn(); if (b) b.disabled = true; cancel(); } };
  doc.addEventListener("click", onClick, true);
  timer = setInterval(()=>{ if (!btn()) cancel(); }, 200);
  return stop;
}
