"use strict";
/* Page side of test_v022_3_save.py: writes the payload Save would send.
   usage: node v022_3_save_harness.js <rendered page.html> <tests dir> <delay | mk | send | del> <out.json>
   mk   : on a strip with two sends, two buttons get an action that names a send with its id (for a project that has none)
   del  : on such a strip, the first send is deleted
   delay: the first action of every widget gets a delay, everything else of its actions is handed back as it is
   send : on one strip whose actions name a send with its id ("Send N#id"), two sends swap places */
const fs = require("fs"), path = require("path");
const [pageFile, testsDir, mode, outFile] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true});
const out = {errs: g.errs};
if (mode == "delay"){
  out.edited = g.J(`(() => { const done = [];
    E.actions = E.actions || {};
    D.pages.forEach((p, i) => itemsOf(i).forEach(it => { const L = clone(draftOf(it.uid)); const b = L.find(b => b.a.length); if (!b || done.length >= 60) return;
      b.a[0].x = Object.assign({}, b.a[0].x, {Delay: 3, "Delay Unit": 0}); delete b.a[0].x["Time Quantum"]; delete b.a[0].x["Time Quantum Flags"]; E.actions[it.uid] = L; done.push(it.uid); }));
    return done; })()`);
  /* opening a card and reading its fields changes nothing */
  out.touched = g.J(`(() => { const bad = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => draftOf(it.uid).forEach(b => b.a.forEach(a => {
    const r = resolveR(a); if (!r) return; const was = JSON.stringify(a); teOptFields(a, r, b.g); teAsumHtml && 0; if (JSON.stringify(a) !== was) bad.push(a.act); })))); return bad; })()`);
} else if (mode == "mk"){
  out.made = g.J(`(() => {
    const named = D.pages.some((p, i) => itemsOf(i).some(it => draftOf(it.uid).some(b => b.a.some(a => { const s = a.p && teSendOf(a.p.Parameter); return s && s.id; }))));
    if (named) return null;
    const has = t => mxOrder().find(id => mo(id).t == t && (mo(id).sends || []).filter(Boolean).length > 1);
    const strip = has("HardwareAudioSource") || has("PluginAudioSource") || has("Group"); if (!strip) return null;   // a source first: a color's sends are not deleted
    const group = mo(strip).t == "Group", r = RA.find(x => fileId(x) == (group ? "Group Parameter" : "Audio Source Parameter"));
    const free = []; D.pages.forEach((p, i) => itemsOf(i).forEach(it => { if (it.kind == "button" && !draftOf(it.uid).length) free.push(it.uid); }));
    E.actions = E.actions || {};
    [1, 2].forEach((n, i) => { const a = makeActionR(r); a.subj = (group ? "Group #" : "#") + strip; a.p.Parameter = "Send " + n + "#" + mo(strip).sends[n - 1]; a.p.Action = 1; a.p.Constant = -6;
      E.actions[free[i]] = [{b:null, g:"Press", a:[a]}]; });
    return {strip}; })()`);
} else if (mode == "del"){
  out.removed = g.J(`(() => { const hit = [];
    D.pages.forEach((p, i) => itemsOf(i).forEach(it => draftOf(it.uid).forEach(b => b.a.forEach(a => { const s = a.p && teSendOf(a.p.Parameter); if (s && s.id && s.n > 1) hit.push({subj: a.subj}); }))));
    for (const h of hit){ const strip = teTargets(h.subj).map(t => t.id).find(id => mo(id) && (mo(id).sends || []).length > 1); if (strip){ IU.pre = {mode: "remove", by: {}}; mxRemoveSend(strip, mo(strip).sends[0]); IU.pre = null; return {strip: strip}; } }   // IU.pre: the in-use question is answered "remove the actions"
    return null; })()`);
} else {
  out.moved = g.J(`(() => { const hit = [];
    D.pages.forEach((p, i) => itemsOf(i).forEach(it => draftOf(it.uid).forEach(b => b.a.forEach(a => { const s = a.p && teSendOf(a.p.Parameter); if (s && s.id) hit.push({subj: a.subj, n: s.n}); }))));
    for (const h of hit){ const strip = teTargets(h.subj).map(t => t.id).find(id => mo(id) && (mo(id).sends || []).length > 1); if (!strip) continue;
      const L = mo(strip).sends.slice(), i = h.n - 1, j = i > 0 ? i - 1 : 1; if (!L[i] || !L[j]) continue;
      mxSendRule = "B"; mxMoveSend(strip, L[i], L[j]); return {strip: strip, from: h.n, to: j + 1}; }
    return null; })()`);
}
const r = g.J(`(() => { const P = teBuildPayload(E); return {P, missed: teCoverage(E).map(x => x.what + ": " + x.why)}; })()`);
fs.writeFileSync(outFile, JSON.stringify(Object.assign(out, {payload: r.P, missed: r.missed})));
