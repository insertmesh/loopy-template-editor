"use strict";
/* Page side of test_v022_7_plugins.py: the Plugins window (New label, edit / cancel / save, Import parameters, Starts at, several
   selected, closable right side, New Plugin) and the saved names reaching the action card.
   usage: node v022_7_plugins_harness.js <rendered page.html> <tests dir> <library key> <object id of that effect> */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, key, oid] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const copy = pageFile + ".stub.html";
fs.writeFileSync(copy, fs.readFileSync(pageFile, "utf8").replace('root.id = "plroot";', 'root.id = "plroot"; window.__plroot = root;'));
let g, saved = null;
const answer = async (url, o) => ({json: async () => {
  const body = JSON.parse(o.body || "{}");
  if (url === "/api/plugins/save"){   // what the server hands back after saving
    saved = body; const PL = JSON.parse(g.R("JSON.stringify(window.LP_PLUGINS)")), e = PL.entries.find(x => x.key === body.key), pid = (e.type + "|" + e.identifier).toLowerCase();
    e.name = body.name; PL.params[pid] = body.params; PL.start[pid] = body.start; PL.new = PL.new.filter(k => k !== body.key);
    return {ok: true, plugins: PL};
  }
  if (url === "/api/plugins/capture" && body.list) return {ok: true, unknown: [{id: 7, type: "fx", name: "Not Known Yet"}]};
  return {ok: true};
}});
g = makeLoader(copy)({dom: true, fetch: answer});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + String(typeof extra === "string" ? extra : q(extra)).slice(0, 900)); }
const tick = () => new Promise(r => setImmediate(r));

(async () => {
  ck("the page loads", g.errs.length === 0, g.errs);
  R("mode='setup'; __plroot.classList.contains = () => true; window.PLUGINS_TAB.open()");
  const el = id => R(`document.getElementById('${id}')`), main = () => String(el("plmain")._h), side = () => String(el("plside")._h), V = "window.PLUGINS_TAB.V";
  const inSide = (sel, f) => el("plside").querySelectorAll(sel).find(f || (() => true));
  const press = d => inSide("[data-do]", b => b.dataset.do === d).onclick();
  const row = k => el("plmain").querySelectorAll("[data-key]").find(r => r.dataset.key === k);
  const type = (inp, v) => { inp.value = v; inp.oninput(); };

  R(`${V}.view = "lib"; window.PLUGINS_TAB.render()`);
  ck("nothing selected: the right side is hidden, no idle text", el("plbox").hidden === true && side() === "");
  ck("toolbar: New Plugin; the warning button reads Capture from this project", main().includes(">New Plugin</button>") && !main().includes("Capture from this file"));
  ck("a captured plugin shows New, nothing shows 'captured'", main().includes('<small class="cap">New</small>') && !main().includes(">captured<"));
  row(key).onclick({});
  ck("selected: 500 px panel with read-only Name, Type, Maker, Import parameters, Edit; no Save maker / Save name",
    el("plbox").hidden === false && el("plside").className === "wide" && /data-f="name" value="[^"]*" readonly/.test(side()) && side().includes(">Type</span>")
    && side().includes(">Import parameters</button>") && side().includes(">Edit</button>") && !/Save maker|Save name/.test(side()) && side().includes(">Remove from library</button>"), side().slice(0, 600));

  press("edit"); press("import");
  const n = J(`${V}.drafts[${q(key)}].params.length`), ids = J(`window.LP_PLUGINS.entries.find(e => e.key === ${q(key)}).filePars`);
  ck("Import parameters lists every parameter of the project", n > 0 && n === ids.length && side().includes("<th>Position</th><th>In the file</th><th>Name</th>"), [n, ids.length]);
  const start = s => inSide("[data-start]", b => b.dataset.start === s).onclick();
  start("0"); const at0 = side().includes("<tr><td>0</td>"); start("1");
  ck("Starts at 0 | 1 moves the positions", at0 && side().includes("<tr><td>1</td>") && !side().includes("<tr><td>0</td>"));
  type(inSide("[data-pn]"), "Typed Name");
  press("cancel");
  ck("Cancel drops the typed names and keeps New", !J(`!!${V}.drafts[${q(key)}]`) && !side().includes("Typed Name") && main().includes('<small class="cap">New</small>'));

  press("import");
  type(inSide("[data-pn]"), "Typed Name");
  R(`${V}.drafts[${q(key)}].params[0].file = ${V}.drafts[${q(key)}].params[0].file.toUpperCase()`);
  press("import");
  ck("importing again keeps typed names (capitals ignored)", J(`${V}.drafts[${q(key)}].params[0].name`) === "Typed Name");
  el("plx").onclick();
  ck("the ✕ closes the right side", el("plbox").hidden === true);
  row(key).onclick({});
  ck("... and the typed draft is there again", el("plside").className === "wide editing" && side().includes('value="Typed Name"'));
  type(inSide("[data-f]", i => i.dataset.f === "name"), "");
  ck("empty name: Save to library is disabled", J(`(window.PLUGINS_TAB.render(), 1)`) === 1 && /data-do="save" class="primary" disabled/.test(side()));
  type(inSide("[data-f]", i => i.dataset.f === "name"), "My Plugin");
  press("save"); await tick(); await tick();
  ck("Save sends name, start and the names", saved && saved.name === "My Plugin" && saved.start === 1 && saved.params[0].name === "Typed Name" && saved.params.length === n, saved);
  ck("... then New is gone and the panel is read only", !main().includes('<small class="cap">New</small>') && el("plside").className === "wide" && side().includes("Typed Name"));
  console.log("BODY " + q(saved));

  const par = saved.params[0].file;
  ck("the saved name reaches the action card", R(`teParName(${q(oid)}, ${q(par)})`) === "Typed Name" && R(`teParRow(0, "#${oid}", "", [["#${oid}", "x"]])`).includes(">Typed Name</option>"));
  ck("a parameter without a name shows its raw value", n < 2 || R(`teParName(${q(oid)}, ${q(saved.params[1].file)})`) !== "" || R(`teParCtl(0, "#${oid}", "")`).includes(">" + saved.params[1].file + "</option>"));
  R(`globalThis.NID = mxNew({t: "Effect", name: "Nothing", comp: "AudioUnit.None:aufx:None", on: true})`);
  ck("no known parameters (not in the project yet): the parameter list is greyed out", /<select data-epp="0" disabled>/.test(R(`teParCtl(0, "#" + NID, "")`)));

  const two = el("plmain").querySelectorAll("[data-key]").slice(0, 2).map(r => r.dataset.key);
  row(two[0]).onclick({}); row(two[1]).onclick({ctrlKey: true});
  ck("Ctrl+click: 2 plugins selected, Archive / Remove from library / Clear selection", side().includes("<h3>2 plugins selected</h3>") && side().includes(">Archive</button>")
    && side().includes(">Remove from library</button>") && side().includes(">Clear selection</button>"), side());
  press("clearms");
  ck("Clear selection hides the right side", el("plbox").hidden === true);

  el("plmain").querySelectorAll("[data-do]").find(b => b.dataset.do === "new").onclick();
  ck("New Plugin panel: Name and the two buttons, 380 px", side().includes("<h3>New Plugin</h3>") && el("plside").className === "" && side().includes("Open exported project"));
  press("newopen"); await tick(); await tick();
  ck("... then the pick list of unknown plugins", side().includes("Not Known Yet") && side().includes('data-take="0"'), side());
})().catch(e => ck("the harness ran", false, String(e.stack).replace(/\n/g, " | ")));
