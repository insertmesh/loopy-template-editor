"use strict";
/* Page side of test_v021_builds.py: a project of another Loopy build, one edit, "Save project". */
const fs = require("fs"), path = require("path");
const C = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const {makeLoader} = require(path.join(C.tests, "page_stub.js"));
const ck = (label, cond, extra)=>{ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + JSON.stringify(extra).slice(0, 900)); };
(async ()=>{
  const file = path.join(C.out, "page.html");
  fs.writeFileSync(file, await (await fetch(C.a + "/")).text());
  const g = makeLoader(file)({dom: true, fetch: (u, o)=>fetch(C.a + u, o)});
  const want = fs.readFileSync(path.join(C.out, "want.txt"), "utf8");
  ck("what may be saved: " + want, g.J("TE.saves") === want && g.J("TE.buildOk") === (want === "all"), [g.J("TE.saves"), g.J("TE.buildOk")]);
  if (want === "all"){ g.R(`document.getElementById("tefile").onclick()`); ck("a click on the file name lists what the check found", g.J(`document.getElementById("mbox").innerHTML`).indexOf("Build check") >= 0); g.R("closeModal()"); }
  g.R(`commit(()=>{ setEdit(BASE[0].find(i=>i.kind === "button").uid, {label: "Newer"}); }); teApplyAll({quiet: true});`);
  await g.R(`doPush(teBuildPayload(), "project")`);
  const box = g.J(`document.getElementById("mbox").innerHTML`), saved = box.indexOf("✓ Saved") >= 0;
  ck(want === "all" ? "Save project overwrites it" : "Save project is refused", saved === (want === "all"), box);
  process.exit(0);
})().catch(e=>{ ck("the harness runs to its end", false, e.stack); process.exit(1); });
