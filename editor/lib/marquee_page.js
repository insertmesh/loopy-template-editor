/* ---- TE-186: ONE marquee for every view (widget page, Mixer, Plugins, Controllers). Used by the editor page and, inlined, by the
   Controllers frame (lib\ctrl_view.py). All pointer-to-position math is in teMqBetween / teMqDraw / teMqUnits. ---- */
var teMqActive = false;
/* the top row's "Selection type" button (in the Controllers frame: the editor page's) */
function teIsMarquee(){
  try { if (window.parent && window.parent !== window && window.parent.teIsMarquee) return window.parent.teIsMarquee(); } catch (e) {}
  return typeof teMarqueeMode !== "undefined" && teMarqueeMode;
}
const teMqAdd = e => !!(e.shiftKey || e.ctrlKey || e.metaKey);
/* the rectangle between two pointer positions; draw it; the same rectangle in grid units of an element */
const teMqBetween = (ax, ay, bx, by) => ({x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by)});
function teMqDraw(M, r){ Object.assign(M.style, {display: "block", position: "fixed", left: r.x1 + "px", top: r.y1 + "px", width: r.x2 - r.x1 + "px", height: r.y2 - r.y1 + "px"}); }
function teMqUnits(r, el, unit){ const o = el.getBoundingClientRect(); return {x1: (r.x1 - o.left) / unit, y1: (r.y1 - o.top) / unit, x2: (r.x2 - o.left) / unit, y2: (r.y2 - o.top) / unit}; }
function teMqHit(el, r){ const b = el.getBoundingClientRect(); return b.left < r.x2 && b.right > r.x1 && b.top < r.y2 && b.bottom > r.y1; }
function teMqOnScrollbar(e){
  const t = e.target;
  return !!t && t.clientWidth > 0 && ((e.offsetX >= t.clientWidth && t.scrollHeight > t.clientHeight) || (e.offsetY >= t.clientHeight && t.scrollWidth > t.clientWidth));
}
let teMqOwn = null;
function teMqOwnBox(){
  if (!teMqOwn){ teMqOwn = document.createElement("div"); teMqOwn.id = "temarq";
    teMqOwn.style.cssText = "display:none;border:1px dashed var(--acc);background:#2ff0d815;pointer-events:none;z-index:9500"; document.body.appendChild(teMqOwn); }
  return teMqOwn;
}
/* a press (the caller's pointerdown event) that may become a marquee. o: box (the dashed rectangle; else an own one), scroll (elements that scroll
   when the pointer is at their edge), now (start at the press, without the 4 px), prevent, begin(), move(rect), end() after a drag, click() without one */
function teMarquee(e, o){
  const M = o.box || teMqOwnBox(), sx = e.clientX, sy = e.clientY, sc = (o.scroll || []).filter(Boolean), at = sc.map(s => [s.scrollLeft || 0, s.scrollTop || 0]);
  let started = false, far = false, x = sx, y = sy, timer = null;
  if (o.prevent) e.preventDefault();
  const draw = () => {   // the start point stays on the content, also when it scrolls
    let dx = 0, dy = 0; sc.forEach((s, i) => { dx += (s.scrollLeft || 0) - at[i][0]; dy += (s.scrollTop || 0) - at[i][1]; });
    const r = teMqBetween(sx - dx, sy - dy, x, y); teMqDraw(M, r); o.move(r);
  };
  const edge = () => {
    if (!far) return;
    sc.forEach(s => { const b = s.getBoundingClientRect(), x0 = s.scrollLeft, y0 = s.scrollTop;
      s.scrollLeft += x > b.right - 24 ? 14 : x < b.left + 24 ? -14 : 0;
      s.scrollTop += y > b.bottom - 24 ? 14 : y < b.top + 24 ? -14 : 0;
      if (s.scrollLeft !== x0 || s.scrollTop !== y0) draw(); });
  };
  const block = ev => { ev.preventDefault(); ev.stopPropagation(); };
  const mv = ev => {
    x = ev.clientX; y = ev.clientY;
    if (!far && Math.hypot(x - sx, y - sy) >= 4){ far = true; teMqActive = true; if (sc.length && typeof setInterval === "function") timer = setInterval(edge, 30); }
    if (!started){ if (!far) return; started = true; if (o.begin) o.begin(); }
    draw();
  };
  const wheel = () => { if (started) draw(); };
  const up = () => {
    removeEventListener("pointermove", mv, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", up, true);
    removeEventListener("dragstart", block, true); removeEventListener("selectstart", block, true); removeEventListener("scroll", wheel, true);
    if (timer !== null) clearInterval(timer);
    teMqActive = false; M.style.display = "none";
    if (!started){ if (o.click) o.click(); return; }
    if (far){   // the click that follows a drag is not a click
      const eat = ev => { ev.preventDefault(); ev.stopPropagation(); removeEventListener("click", eat, true); };
      addEventListener("click", eat, true); setTimeout(() => removeEventListener("click", eat, true), 0);
    }
    if (o.end) o.end();
  };
  addEventListener("pointermove", mv, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  addEventListener("dragstart", block, true); addEventListener("selectstart", block, true); addEventListener("scroll", wheel, true);
  if (o.now){ started = true; if (o.begin) o.begin(); }
}
