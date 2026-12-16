"use strict";
/* The pure geometry of the iPad preview (editor\lib\ipad_preview_geometry.js). node ipad_preview_geometry_test.js */
const path = require("path");
const {TE_IPAD, tePreviewGeometry} = require(path.join(__dirname, "..", "editor", "lib", "ipad_preview_geometry.js"));
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const near = (a, b, e) => Math.abs(a - b) <= (e === undefined ? 1e-6 : e);
const W = TE_IPAD.w, H = TE_IPAD.h;

let g = tePreviewGeometry([[0, 0, 4, 2]], W, H);
ck("free area = x 3/784..753/784, y 47/588..505/588 of the screen", near(g.free.x, 3 / 784 * W) && near(g.free.w, 750 / 784 * W) && near(g.free.y, 47 / 588 * H) && near(g.free.h, 458 / 588 * H));
ck("a wide box is limited by the width: u = freeW / boxW", near(g.u, g.free.w / 4));
ck("... and centred top-bottom in the free area", near(g.offY + 0 * g.u, g.free.y + (g.free.h - 2 * g.u) / 2));
ck("... and left edge at the free area's left edge", near(g.offX, g.free.x));
g = tePreviewGeometry([[0, 0, 2, 4]], W, H);
ck("a tall box is limited by the height: u = freeH / boxH", near(g.u, g.free.h / 4));
ck("... and centred left-right", near(g.offX, g.free.x + (g.free.w - 2 * g.u) / 2) && near(g.offY, g.free.y));
g = tePreviewGeometry([[-3, -1, 2, 2], [5, 4, 3, 1]], W, H);
ck("negative coordinates count: the box runs from -3 to 8 and from -1 to 5", g.box.x === -3 && g.box.y === -1 && near(g.box.w, 11) && near(g.box.h, 6));
ck("a point of the box's left edge is drawn inside the free area, at its left or centred", g.offX + g.box.x * g.u >= g.free.x - 1e-6 && g.offX + (g.box.x + g.box.w) * g.u <= g.free.x + g.free.w + 1e-6);
g = tePreviewGeometry([[10, 10, 1, 1], [12, 11, 1, 1]], W, H);
ck("empty rows / columns outside the widgets are ignored: only the box of the frames counts", near(g.box.w, 3) && near(g.box.h, 2));
const sq = tePreviewGeometry([[0, 0, 1, 1]], W, H), sq2 = tePreviewGeometry([[0, 0, 1, 1]], W / 2, H / 2);
ck("the unit of the screen does not matter: half the screen = half the scale", near(sq.u, sq2.u * 2) && near(sq.offX, sq2.offX * 2));
const a = tePreviewGeometry([[0, 0, 3, 3], [3, 0, 3, 3]], W, H);
ck("the result is drawn inside the free area on both axes (two frames side by side)", a.offX >= a.free.x - 1e-6 && a.offX + 6 * a.u <= a.free.x + a.free.w + 1e-6 && a.offY >= a.free.y - 1e-6 && a.offY + 3 * a.u <= a.free.y + a.free.h + 1e-6);
for (const [label, frames] of [["no frames", []], ["not a list", null], ["undefined", undefined], ["frames of no size", [[1, 1, 0, 0]]], ["garbage frames", [[1, 2], "x", null, [NaN, 1, 1, 1]]]]) {
  let r = null, threw = false;
  try { r = tePreviewGeometry(frames, W, H); } catch (e) { threw = true; }
  ck("an empty page does not crash: " + label, !threw && r && r.empty === true && r.box === null && r.u === 0 && Number.isFinite(r.offX) && Number.isFinite(r.offY));
}
g = tePreviewGeometry([[0, 0, 13, 7]], 0, -5);
ck("a bad screen size falls back to the iPad's 2160 x 1620", near(g.free.w, 750 / 784 * 2160));
console.log("TOTAL " + total + " FAILED " + fails);
process.exit(fails ? 1 : 0);
