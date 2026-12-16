/* iPad preview geometry (round 1, item 7): ONE small pure function. No DOM, no page state: it is loaded into the page and tested on its own
   (tests\ipad_preview_geometry_test.js, run by tests\test_round1.py).
   Model, measured on 7 iPad screenshots (accurate to about 1 %): take the bounding box of the frames of ALL widgets and clips on the page (text widgets
   count, negative coordinates count; empty rows / columns outside the box are ignored); scale evenly with u = min(freeW / boxW, freeH / boxH); centre the
   box in the free area, both ways. The free area is a fraction of the screen (the top toolbar, the page icons on the right and the plugin rows + bottom
   toolbar take the rest). */
const TE_IPAD = {w: 2160, h: 1620, free: {x0: 3 / 784, x1: 753 / 784, y0: 47 / 588, y1: 505 / 588}};
/* frames: [[x, y, w, h], ...] in page units. screenW / screenH: the screen in any unit (default the iPad's 2160 x 1620).
   -> {free: {x, y, w, h}, empty, box: {x, y, w, h} | null, u, offX, offY}
   a page point (px, py) is drawn at (offX + px * u, offY + py * u), in the unit of screenW / screenH. An empty page (no frame, or frames with no size)
   gives empty: true, box: null, u: 0 and the offsets at the centre of the free area; it never throws. */
function tePreviewGeometry(frames, screenW, screenH, freeFrac){
  const F = freeFrac || TE_IPAD.free, W = screenW > 0 ? screenW : TE_IPAD.w, H = screenH > 0 ? screenH : TE_IPAD.h;
  const free = {x: F.x0 * W, y: F.y0 * H, w: (F.x1 - F.x0) * W, h: (F.y1 - F.y0) * H};
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  (Array.isArray(frames) ? frames : []).forEach(f=>{
    if (!Array.isArray(f) || f.length < 4) return;
    const x = +f[0], y = +f[1], w = +f[2], h = +f[3];
    if (![x, y, w, h].every(Number.isFinite)) return;
    x0 = Math.min(x0, x, x + w); y0 = Math.min(y0, y, y + h); x1 = Math.max(x1, x, x + w); y1 = Math.max(y1, y, y + h);
  });
  const bw = x1 - x0, bh = y1 - y0;
  if (!(bw > 0) || !(bh > 0)) return {free, empty: true, box: null, u: 0, offX: free.x + free.w / 2, offY: free.y + free.h / 2};
  const u = Math.min(free.w / bw, free.h / bh);
  return {free, empty: false, box: {x: x0, y: y0, w: bw, h: bh}, u,
    offX: free.x + (free.w - bw * u) / 2 - x0 * u, offY: free.y + (free.h - bh * u) / 2 - y0 * u};
}
if (typeof module !== "undefined" && module.exports) module.exports = {TE_IPAD, tePreviewGeometry};
