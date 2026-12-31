"use strict";
/* v0.19 page checks (called by test_v019.py; node, the REAL generated page in a stubbed DOM, no server, no files).
   usage: node v019_harness.js <rendered page.html> <tests dir>
   TE-94: the editor never SHOWS an object number (#244234 ...). Everything the main views produce is scanned for /#\d{3,}/ in the VISIBLE text:
   tags removed; title / placeholder / aria-label / alt kept; value= and data-* attributes (internal keys) ignored.
   Views: every widget and clip on every page (Widgets + Actions tabs), every Mixer object (plus its effects, sends), Controllers, Plugins,
   Find & replace (every target, every kind of find), Changes + Problems with staged edits, the save windows with a fake preview, toasts. */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const loadPage = makeLoader(pageFile);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const tick = () => new Promise(r => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 8; i++) await tick(); };

const PAT = /#\d{3,}(?![0-9a-fA-F])/;
function visible(h) {
  const t = [], s = String(h);
  s.replace(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g, (m, a) => { t.push(a); return m; });
  // a CSS colour value (#386ede) is not an object number: the two places that print one (widget colour hint, mixer colour hint)
  const noCss = s.replace(/(<span class="hint">)#[0-9a-fA-F]{6}(?=(<\/span>| · clips of this colour))/g, "$1");
  t.push(noCss.replace(/<[^>]*>/g, " "));
  return t.join(" \n ");
}
const fetchImpl = async (u) => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})});

(async () => {
  const pg = loadPage({fetch: fetchImpl});
  const R = pg.R, J = pg.J;
  ck("0.1 the generated page runs without a startup error", pg.errs.length === 0, pg.errs.join(" | "));
  const hits = new Map(), where = {n: 0};
  const scan = (label) => {
    where.n++;
    for (const [k, e] of Object.entries(pg.els)) for (const v of [e.innerHTML, e.textContent]) {
      // no "#123" in the raw text = none in the visible text either (tags become spaces): skips the slow search, same result
      if (!v || !/#\d{3}/.test(v)) continue;
      const t = visible(v), re = /.{0,40}#\d{3,}(?![0-9a-fA-F]).{0,25}/g; let m;
      if (!/#\d{3,}(?![0-9a-fA-F])/.test(t)) continue;                 // the same number without its context: none = the slow search finds none
      while ((m = re.exec(t))) { const key = label.split(" ")[0] + "|" + k + "|" + m[0].replace(/\d{3,}/g, "N").replace(/[A-Za-z\u0080-\uffff]+/g, "w").replace(/\s+/g, " "); if (!hits.has(key)) hits.set(key, label + " [" + k + "] " + JSON.stringify(m[0])); }
    }
  };
  const errs = [];
  const go = (label, code) => { try { R(code); } catch (e) { errs.push(label + ": " + String(e.message).slice(0, 120)); } scan(label); };
  const goA = async (label, code) => { try { await R(code); } catch (e) { errs.push(label + ": " + String(e.message).slice(0, 120)); } await flush(); scan(label); };

  /* 1. the helper itself */
  ck("1.1 teObjName exists", R("typeof teObjName") === "function" && R("typeof teItemName") === "function" && R("typeof teNoNum") === "function");
  const first = J("(()=>{ const o=[]; D.pages.forEach((p,i)=>itemsOf(i).forEach(b=>o.push([i,b.uid,b.id,b.kind,b.label]))); return o; })()");
  ck("1.2 the sample project has widgets and clips", first.length > 100, String(first.length));
  const some = first.find(x => x[3] !== "track" && x[4]);
  const nm = R("teObjName(" + JSON.stringify(some[2]) + ")");
  ck("1.3 teObjName of a named widget gives kind, name and page, no number", /\"/.test(nm) && /page/.test(nm) && !PAT.test(nm), nm);
  ck("1.4 teObjName of an unknown number gives a words fallback", !/\d/.test(R("teObjName('99999999')")), R("teObjName('99999999')"));
  ck("1.5 teNoNum turns a number inside a text into a name", !PAT.test(R("teNoNum('Group #" + R("RT.colors[0].id") + " and #" + some[2] + "')")), R("teNoNum('Group #" + R("RT.colors[0].id") + " and #" + some[2] + "')"));

  /* 2. main views: every widget / clip, Widgets + Actions tabs */
  go("start", "render(); renderPanel()");
  for (const [pi, uid] of first) for (const t of ["w", "a"]) go("item-" + t, `show(${pi}); sel.clear(); sel.add(${JSON.stringify(uid)}); tab="${t}"; renderPanel()`);
  go("multi", `show(0); sel.clear(); ${JSON.stringify(first.filter(x => x[0] == 0).slice(0, 5).map(x => x[1]))}.forEach(u=>sel.add(u)); tab="w"; renderPanel()`);
  go("pages", "D.pages.forEach((p,i)=>{ show(i); render(); }); renderPanel()");

  /* 3. Mixer: open, every object selected, effects / sends / destinations */
  go("mixer", "mxToggle(true); renderMixer()");
  const mx = J("Object.keys(MO)");
  for (const id of mx) go("mixer-obj", `mxSelect(${JSON.stringify(id)}); renderPanel(); renderMixer()`);
  const subs = J("(()=>{ const o=[]; Object.keys(MO).forEach(id=>{ const m=MO[id]; (m.fx||m.effects||[]).forEach(f=>o.push(['fx',String(f&&f.id!=null?f.id:f),id])); (m.sends||[]).forEach(s=>o.push(['send',String(s&&s.id!=null?s.id:s),id])); }); return o; })()");
  for (const [kind, sid, strip] of subs) go("mixer-sub", `mxSelect(${JSON.stringify(strip)}, {kind:${JSON.stringify(kind)}, id:${JSON.stringify(sid)}, where:"post", strip:${JSON.stringify(strip)}}); renderPanel(); renderMixer()`);
  ck("3.1 the mixer scan covered objects and sub-selections", mx.length > 10, String(mx.length) + "/" + subs.length);

  /* 4. Controllers, Plugins, Setup, Preview pages */
  await goA("ctrl", "teGo('ctrl')");
  await goA("ctrl-open", "teCtrl.open && teCtrl.open()");
  await goA("plugins", "teGo('plugins')");
  await goA("plugins-open", "PLUGINS_TAB && PLUGINS_TAB.open && PLUGINS_TAB.open()");
  await goA("preview", "teGo('preview')");
  await goA("setup", "teGo('setup')");

  /* 5. Find & replace: every target as the find, the first as the replacement */
  const frt = J("frTargets()");
  ck("5.1 the Find & replace target list has names only", frt.every(x => !PAT.test(x.label) && !PAT.test(x.g)), JSON.stringify(frt.filter(x => PAT.test(x.label) || PAT.test(x.g)).slice(0, 3)));
  go("fr-open", "frOpen(null)");
  const rep = frt.find(x => /^#\d+$/.test(x.v)) || frt[0];
  let n = 0;
  for (const t of frt) { if (n++ > 400) break; go("fr", `FR.find=${JSON.stringify(t.v)}; FR.repl=${JSON.stringify(rep.v)}; frScan(); FR.tick=new Set(FR.rows.map((r,i)=>i)); frDraw()`);
    if (R("FR.rows.length") && n % 7 == 0) { go("fr-hw", "FR.hw=true; frScan(); frDraw(); FR.hw=false"); } }
  for (const k of ["effect", "widget", "clip", "bus", "source", "midisrc", "colour", "other"]) go("fr-filter", `FR.fkind=${JSON.stringify(k)}; frDraw()`);
  /* 5b. v0.19 Find popup: both types, the filters, the Replace pane and the hardware rows, the hit list, Select ticked */
  const colsF = J("RT.colors");
  for (const type of ["targets", "colors"]) for (const c of colsF.slice(0, 6)) for (const rp of [false, true]) {
    go("fr-v19", `frOpen(null); FR.type=${JSON.stringify(type)}; FR.find="Group #"+${JSON.stringify(c.id)}; FR.repOpen=${rp}; FR.repl=${rp ? JSON.stringify("Group #" + colsF[colsF.length - 1].id) : '""'}; FR.hw=${rp}; frRender(); frFind(); frDraw()`);
  }
  for (const f of ['FR.fpage=1', 'FR.fwk="button"', 'FR.fnm="has"; FR.fnt="a"', 'FR.fnm="not"; FR.fnt="a"', 'FR.fnm="is"; FR.fnt="Kick"', 'FR.fcol=String(RT.colors[0].id)'])
    go("fr-v19-filter", `frOpen(null); FR.type="targets"; FR.find="Group #"+RT.colors[0].id; ${f}; frRender(); frFind(); frDraw()`);
  go("fr-v19-select", `frOpen(null); FR.type="colors"; FR.find="Group #"+RT.colors[0].id; frRender(); frFind(); frSelectTicked(); renderPanel(); pageSelBadges(); tab="a"; renderPanel()`);
  go("fr-v19-reopen", "frOpen(null)");
  go("fr-close", "closeModal && closeModal()");

  /* 6. Changes + Problems with staged edits; toasts */
  const it0 = first.find(x => x[3] === "button" || x[3] === "slider") || first[1];
  go("edit1", `const it = itemByUid(${JSON.stringify(it0[1])}); commit(()=>{ E.edits[${JSON.stringify(it0[1])}] = Object.assign(E.edits[${JSON.stringify(it0[1])}]||{}, {label:"Renamed", feedback:true, toggle:true}); })`);
  go("edit2", `commit(()=>{ const u=${JSON.stringify(first[2][1])}; E.edits[u] = Object.assign(E.edits[u]||{}, {deleted:true}); })`);
  await goA("changes", "teGo('changes')");
  go("changes-fn", "changes()");
  go("problems", `show(0); sel.clear(); sel.add(${JSON.stringify(first[3][1])}); tab="p"; renderPanel()`);
  go("toast", "toast('Test', 'Some hint')");
  /* the save windows: a fake preview full of the texts the server sends back (already turned into names by the server) */
  await goA("save-project", "teSaveOpen('project')");
  await goA("save-version", "teSaveOpen('version')");
  await goA("save-as", "teSaveOpen('as')");
  scan("save");

  const sc = J("Array.from(new Set(" + JSON.stringify([...hits.values()].slice(0, 40)) + "))");
  for (const h of sc) console.log("HIT " + h);
  ck("9.1 no object number (#123...) in any visible text of " + where.n + " views", hits.size === 0, hits.size + " distinct hits");
  ck("9.2 no script errors while rendering the views", errs.length === 0, errs.slice(0, 5).join(" | "));
  ck("9.3 the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3).join(" | "));
  console.log(fails ? "FAILED " + fails + " of " + total : "ALL PASS " + total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("harness crashed: " + (e && e.stack || e)); process.exit(2); });
