"use strict";
/* TE-125 page checks (called by test_te125.py; node, the REAL generated page in a stubbed DOM).
   usage: node te125_harness.js <tests dir> <job.json>   job = {mode:"open", pages:[...]} | {mode:"send", page, strip, out} */
const fs = require("fs"), path = require("path");
const [testsDir, jobFile] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const job = JSON.parse(fs.readFileSync(jobFile, "utf8"));
const fetchOk = async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})});
const fresh = file => { const g = makeLoader(file)({fetch: fetchOk, storage: {}}); g.R("mode='setup'"); return g; };
const out = {};

if (job.mode === "open"){
  out.pages = job.pages.map(file => { const g = fresh(file); return {counts: g.J("probCounts()"), ghosts: g.J("ghostGroups(false).reduce((n,x)=>n+x.acts.length,0)"), errs: g.errs.map(String)}; });
} else {
  for (const how of ["remove", "replace"]){
    const g = fresh(job.page), R = g.R, J = e => g.J("(" + e + ")??null"), s = JSON.stringify(String(job.strip));
    const run = () => g.timers.splice(0).forEach(f => f());
    const shown = () => J(`(()=>{ const L=[]; iuItems(it=>draftOf(it.uid).forEach(b=>b.a.forEach(a=>{ if (teTargetIds(a.subj).includes(${s})) L.push([String(it.id), a.subj, (a.p||{}).Parameter||""]); }))); return L; })()`);
    const r = out[how] = {before: shown()};
    const s0 = R("snap()");
    R(`mxRemoveSend(${s}, mo(${s}).sends[1])`); run();
    r.asked = J("!!IU.S"); if (!r.asked) break;
    if (how === "remove") R("IU.S.ch.mode='remove'; IU.redraw()");
    else R(`(()=>{ const S=IU.S; S.ch.mode="replace"; for (const th of S.things){ const K=iuKinds(S, th.key); if (!K.rows.length) continue;
      const c=S.ch.by[th.key]; K.lines.forEach(L=>{ c.pmap[L.k]=iuKnown(S, c.repl, L.src, L)[0]; }); r = iuKnown(S, c.repl, K.lines[0].src, K.lines[0]); } IU.redraw(); })()`);
    r.offered = J("(()=>{ const th=IU.S.things[0], c=IU.S.ch.by[th.key]; if (!c) return []; const L=iuKinds(IU.S, th.key).lines[0]; return iuKnown(IU.S, c.repl, L.src, L); })()");
    R("document.getElementById('iugo').onclick()"); run();
    r.after = shown();
    R("teApplyAll({quiet:true})");
    r.payload = J("teBuildPayload()");
    r.notWritten = J("teCoverage().map(x=>x.what+': '+x.why)");
    R("undo(); undo()");
    r.undone = R("snap()") === s0 && JSON.stringify(shown()) === JSON.stringify(r.before);
    r.errs = g.errs.map(String);
  }
}
fs.writeFileSync(job.out, JSON.stringify(out));
