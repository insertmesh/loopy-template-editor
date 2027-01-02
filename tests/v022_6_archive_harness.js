"use strict";
/* test_v022_6_archive.py: Pump (used), TwSh (not used), ParametricEq (built-in, used) and Prim (instrument, used) are in the Archive.
   node <this> <page> <tests dir> */
const path = require("path");
const [pageFile, testDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true});
const R = s => pg.R(s), J = s => pg.J(s);
const check = (name, ok, info) => console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + JSON.stringify(info === undefined ? "" : info).slice(0, 600)));
check("the page loads", !pg.errs.length, pg.errs);
R("mode='setup'");
const PUMP = "AudioUnit.AuDa:aufx:Pump", TWSH = "AudioUnit.Bvlp:aufx:TwSh", PRIM = "AudioUnit.AudG:aumu:Prim";
R("var MENUS = []; mxMenu = function(e, title, items){ MENUS = items.filter(Array.isArray).map(x => String(x[0]).trim()); }; mxMenuFilter = function(){};");
check("the one filter, capitals ignored", R(`teArchived("fx", "${PUMP.toUpperCase()}") && teArchived("Effect", "${PUMP}") && !teArchived("inst", "${PUMP}") && !teArchived("fx", "Reverb")`));

const pump = J(`allFx().filter(f => teArchivedId(f) && /Pump/.test(mo(f).comp))`);
check("the project uses the archived plugin", pump.length > 0);
const names = J(`${JSON.stringify(pump)}.map(f => fxName(f))`);
const eqs = J(`allFx().filter(f => mo(f).comp == "ParametricEq")`);
check("what is there keeps its name and parameters", names.every(Boolean) && eqs.length > 0 && R(`teArchivedId(${JSON.stringify(eqs[0])}) && teParAll(${JSON.stringify(eqs[0])}).length > 0`), names);
const other = R(`allFx().find(f => !mo(f).builtin && !teArchivedId(f) && MO[f] && !MO[f].noinfo)`);

/* Replace with… / the panel's Plugin list */
const swap = id => J(`[...mxSwapOptions(${JSON.stringify(id)}).matchAll(/value="([^"]+)"/g)].map(m => (MO[m[1]] || {}).comp)`);
const s1 = swap(other);
check("Replace with: no archived plugin", s1.length > 0 && !s1.some(c => /Pump|ParametricEq/.test(c)), s1);
check("Replace with on the archived plugin itself still offers its own state", swap(pump[0]).some(c => /Pump/.test(c)));

/* the Add menus */
const strip = R(`mxOrder().find(s => AUDIO_T.includes(mo(s).t) && Array.isArray(mo(s).post))`);
R(`addMenu({}, ${JSON.stringify(strip)}, "post")`);
const pumpName = R(`MX.auv3Effects.find(a => /Pump/.test(a.comp)).name`), eq = R(`MX.builtinEffects.find(b => b.name == "ParametricEq").label`);
let m = J("MENUS");
const fresh = m.slice(0, m.findIndex(x => /shared/.test(x)));
check("Add effect: no archived built-in, no archived AUv3", fresh.length > 2 && !fresh.includes(pumpName) && !fresh.includes(eq), fresh);
check("Add effect: the instance in the project can still be shared", m.slice(fresh.length).some(x => x.indexOf(pumpName) === 0), m.slice(fresh.length));
R(`addMenu({}, [${JSON.stringify(strip)}], "post")`);
m = J("MENUS");
const many = m.slice(0, m.findIndex(x => /Same shared/.test(x)));
check("Add effect on several strips: the same", many.length > 2 && !many.includes(pumpName) && !many.includes(eq), many);
const primName = R(`(MX.auv3Instruments.find(a => /Prim/.test(a[0])) || [])[1]`);
R(`document.getElementById("mxadd").onclick({})`);
m = J("MENUS");
if (m.length) check("Add to the mixer: no archived instrument", !!primName && !m.includes(primName), m);
else R(`renderMixer()`), R(`document.getElementById("mxadd").onclick({})`), m = J("MENUS"), check("Add to the mixer: no archived instrument", m.length > 0 && !m.includes(primName), m);

/* Find & replace */
const lib = J(`frLibPlugins("Effects").map(x => x[2].identifier)`);
check("Find & replace: library list without archived plugins", lib.length > 0 && !lib.includes(TWSH), lib);
const inst = J(`frLibPlugins("Instruments").map(x => x[2].identifier)`);
check("Find & replace: instruments from the library without archived ones", !inst.includes(PRIM), inst);
const grp = R(`frPlugGroups().all.find(g => g.grp == "Effects" && !/Pump|ParametricEq/.test(g.key) && !g.dead).key`);
const own = J(`(FR = Object.assign(FR || {}, {type:"plugin"}), frPG = (() => { const g = frPlugGroups().by[${JSON.stringify(grp)}]; return () => g; })(), frSwapOptions().map(x => x[0]))`);
check("Find & replace: no swap to an archived plugin of the project", own.length > 0 && !own.some(k => /Pump|ParametricEq/.test(k)), own);
check("Find & replace: no new instance is made from an archived plugin", R(`frNewEffect(frPlugGroups().all.find(g => /Pump/.test(g.key))) === null`)
  && R(`frNewEffect(frPlugGroups().by[${JSON.stringify(grp)}]) !== undefined`));
check("targets of the project stay in the pickers", R(`frPickerHTML("x", "targets", {any:false}).indexOf('#${pump[0]}') >= 0`));

/* the Plugins page */
const main = () => R(`document.getElementById("plmain").innerHTML`), side = () => R(`document.getElementById("plside").innerHTML`);
const show = view => (R(`PLUGINS_TAB.V.view = "${view}"; PLUGINS_TAB.V.sel = null; PLUGINS_TAB.render()`), main());
const keysIn = (html, attr) => [...html.matchAll(new RegExp(attr + '="([^"]*)"', "g"))].map(x => x[1]);
const idOf = k => R(`(LP_PLUGINS.entries.find(e => e.key === ${JSON.stringify(k)}) || {}).identifier`);
let html = show("lib");
const inLib = keysIn(html, "data-key").map(idOf);
check("Library tab: no archived plugin", inLib.length > 0 && ![PUMP, TWSH, PRIM, "ParametricEq"].some(i => inLib.includes(i)), inLib);
check("the project's archived instrument is not offered as a copy", !keysIn(html, "data-inst").some(i => R(`teArchivedId(${JSON.stringify(i)})`)));
html = show("arch");
const arch = keysIn(html, "data-unarch").map(idOf);
check("Archive tab: exactly the archived plugins, each entry with Put into library", [PUMP, TWSH, PRIM, "ParametricEq"].every(i => arch.includes(i))
  && arch.every(i => [PUMP, TWSH, PRIM, "ParametricEq"].includes(i)) && html.includes("Put into library"), arch);
check("the Chains tab still shows what the project uses", show("chains").includes(names[0].replace(/&/g, "&amp;")));
const strips = J(`mxOrder().filter(s => AUDIO_T.includes(mo(s).t)).slice(0, 2)`);
R(`PLUGINS_TAB.V.view = "chains"; PLUGINS_TAB.V.ms = {kind:"strips", keys:${JSON.stringify(strips)}}; PLUGINS_TAB.render()`);
const batch = keysIn(side().split('id="plbk"')[1].split("</select>")[0], "value").filter(Boolean).map(idOf);
check("batch list without archived plugins", batch.length > 0 && ![PUMP, TWSH, "ParametricEq"].some(i => batch.includes(i)), batch);
R(`PLUGINS_TAB.V.ms = {kind:null, keys:[]}; PLUGINS_TAB.V.view = "lib"`);
const key = R(`LP_PLUGINS.entries.find(e => !e.archived && e.type == "fx").key`);
R(`PLUGINS_TAB.V.sel = {key:${JSON.stringify(key)}}; PLUGINS_TAB.render()`);
check("a library entry has Archive next to Remove", /data-do="archive">Archive<\/button><button data-do="rmlib"/.test(side()));
R(`PLUGINS_TAB.setArchived(${JSON.stringify(key)}, true)`);
const sent = pg.fetchLog.filter(f => /plugins\/archive/.test(f.url)).pop();
check("the button asks the server", !!sent && sent.body.on === true && sent.body.keys[0] === key, sent);
