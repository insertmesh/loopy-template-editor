"use strict";
/* TE-115: Find & replace, type MIDI, lists every destination and source of the project (called by test_v020_2_midi.py; node, the REAL generated page).
   usage: node v020_2_midi_harness.js <rendered page.html> <tests dir> <mode> <data json> [out dir]
   list: the list, its hit counts against <data json> (counted from the files), the replace list, a swapped and a new plugin; then one Send MIDI
         action per kind of destination is pointed at it and the push payload is written. reopen: the saved file opened again. */
const path = require("path"), fs = require("fs");
const [pageFile, testsDir, mode, dataFile, outDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: [], rows: [], lines: [], skipped: [], warnings: []})})});
const R = pg.R, J = pg.J, els = pg.els;
const D = JSON.parse(fs.readFileSync(dataFile, "utf8"));
let fails = 0, nChecks = 0;
const ck = (label, cond, extra) => { nChecks++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra === undefined ? "" : JSON.stringify(extra).slice(0, 500)))); if (!cond) fails++; };
const q = s => JSON.stringify(s);
const setup = (find, extra) => { R("frOpen(null)"); R(`FR.type="midi"; FR.find=${q(find)}; FR.scope="project"; FR.repOpen=false; frBndReset(true); ${extra || ""}; frRender(); frFind()`); };
const list = () => J("frMidList(frMidRows()).map(e=>({key:e.key, name:e.name, grp:e.grp, subj:e.subj, why:e.why, devs:e.devs}))");
const FORMS = {"MIDI Colors": /^Group #\d+$/, "MIDI plugins": /^Plugin:#[^,]+,0,0$/, "Instruments": /^Plugin:#[^,]+,0,0$/, "Ports": /^Endpoint:[^:]*::.+$/, "Controllers": /^Endpoint:[^:]*::.+$/, "Other": /./};

try {
  ck("the page starts without errors", pg.errs.length === 0, pg.errs);
  R("mode='setup'");
  if (mode === "list") {
    setup("@any");
    const L = list(), what = J("frMidWhat()");
    ck("every MIDI Color, instrument and MIDI plugin of the file is listed", D.colours.every(c => L.some(e => e.grp === "MIDI Colors" && e.subj === "Group #" + c))
      && D.plugins.every(a => L.some(e => e.subj === "Plugin:#" + a + ",0,0")), {want: [D.colours, D.plugins], have: L.map(e => e.subj)});
    ck("every output port and every input of the file is listed", D.ports.every(s => L.some(e => e.subj === s)) && D.inputs.every(n => L.some(e => e.name === n || e.devs.includes(n))),
      {want: [D.ports, D.inputs], have: L.map(e => e.name)});
    ck("every destination an action sends to and every controller with a binding is listed", Object.keys(D.sends).every(s => L.some(e => e.subj === s))
      && Object.keys(D.recv).every(n => L.some(e => e.devs.includes(n))), {sends: D.sends, recv: D.recv, have: L.map(e => e.name)});
    ck("each entry says its hits in the list", what.length === L.length && what.every(w => /\(\d+\)$/.test(w[1])), what.slice(0, 5));
    const bad = [];
    L.forEach(e => { const want = (e.subj ? (D.sends[e.subj] || 0) : 0) + e.devs.reduce((n, d) => n + (D.recv[d] || 0), 0);
      setup(e.key); const got = J("FR.rows.length"), shown = +what.find(w => w[0] === e.key)[1].match(/\((\d+)\)$/)[1];
      if (got !== want || shown !== want) bad.push([e.name, want, got, shown]); });
    ck("the hit count of every entry equals a count made from the files (" + L.length + " entries)", bad.length === 0, bad);
    ck("an input without an output says why it cannot be sent to", L.filter(e => !e.subj).every(e => !!e.why), L.filter(e => !e.subj));
    setup("@any");
    const html = R("frMidDestHTML()");
    ck("the replace list offers each destination once and greys the rest", L.every(e => e.subj && !e.why ? html.includes('value="' + e.subj.replace(/&/g, "&amp;") + '"')
      : html.includes(" disabled>" + e.name.replace(/&/g, "&amp;") + " (")), html.slice(0, 600));
    const num = t => /#\d/.test(String(t).replace(/#[0-9A-Fa-f]{6}\b/g, ""));   // the value of a color without a name is not an object number
    ck("no object numbers in the visible names", L.every(e => !num(e.name)) && what.every(w => !num(w[1])), what);

    /* a plugin swapped in the draft shows its new name */
    for (const [t, grp] of [["PluginAudioSource", "Instruments"], ["PluginMIDISource", "MIDI plugins"]]) {
      const ids = J(`frStripIds(${q(t)}).filter(i=>mo(i).au)`);
      const listed = list();
      const a = ids.find(i => listed.some(e => e.grp === grp && e.subj === "Plugin:#" + R(`mo(${q(i)}).au`) + ",0,0"));
      const b = a && ids.find(i => R(`mxName(${q(i)})`) !== R(`mxName(${q(a)})`));
      if (!a || !b) continue;
      const au = R(`mo(${q(a)}).au`), newName = R(`mxName(${q(b)})`);
      R(`commit(()=>mxPut(${q(a)}, {blobFrom:${q(b)}}))`);
      const e = list().find(e => e.subj === "Plugin:#" + au + ",0,0");
      ck(grp + ": a plugin swapped in the draft shows its new name", !!e && e.name.indexOf(newName) === 0 && R(`frEpName(${q("Plugin:#" + au + ",0,0")})`).indexOf(newName) === 0, [e, newName]);
      R("undo()");
    }
    R(`commit(()=>mxNew({t:"PluginAudioSource", name:"Fresh Synth", au:"", dest:[]}))`);
    ck("an instrument added in the draft is listed and greyed until the project is saved", list().some(e => e.name === "Fresh Synth" && !e.subj && /save/.test(e.why)));
    R("undo()");

    /* replace: one Send MIDI action per kind of destination */
    let sends = J("frMidRows().filter(r=>r.dir=='send' && !r.hw).map(r=>({uid:r.uid, bi:r.bi, ai:r.ai, dest:r.dest}))");
    const targets = [];
    list().forEach(e => { if (e.subj && !e.why && !targets.some(x => x.grp === e.grp)) targets.push(e); });
    if (!sends.length) {   // a project without Send MIDI actions: stage some on its first button, as drafts
      R(`(()=>{ const u = frAllUids().find(u=>{ const it = itemByUid(u); return it && it.kind=="button"; }); const L = clone(draftOf(u) || []);
        L.push({g:"Press", b:0, a:Array.from({length:${targets.length}}, ()=>({act:"Send MIDI", subj:"", t:"Sequential", p:{Message:"b00140", "Message Is Custom":false}}))});
        E.drafts = E.drafts || {}; E.drafts[u] = L; })()`);
      sends = J("frMidRows().filter(r=>r.dir=='send' && !r.hw).map(r=>({uid:r.uid, bi:r.bi, ai:r.ai, dest:r.dest}))");
    }
    const done = [], taken = new Set();
    for (const t of targets) {
      setup("@any");
      const i = J("FR.rows.map((r,i)=>({i, ok:r.dir=='send' && !r.hw, dest:r.dest, uid:r.uid}))").find(x => x.ok && x.dest !== t.subj && !taken.has(x.i));
      if (!i) continue;
      taken.add(i.i);
      const row = J(`({uid:FR.rows[${i.i}].uid, bi:FR.rows[${i.i}].bi, ai:FR.rows[${i.i}].ai})`);
      R(`FR.tick=new Set([${i.i}]); FR.repOpen=true; FR.rdest=${q(t.subj)}; frRepFill(); frDraw(); frBndApply()`);
      const now = R(`draftOf(${q(row.uid)})[${row.bi}].a[${row.ai}].subj`);
      ck(t.grp + ": the replaced action holds the stored form Loopy writes (" + t.name + ")", now === t.subj && FORMS[t.grp].test(now), [now, t.subj]);
      done.push({grp: t.grp, name: t.name, subj: t.subj});
    }
    R("applyAllDrafts()");
    fs.writeFileSync(path.join(outDir, "payload.json"), JSON.stringify(J("buildPushPayload()")));
    fs.writeFileSync(path.join(outDir, "done.json"), JSON.stringify(done));
    ck("at least one destination was replaced", done.length > 0, targets);
  } else {
    const done = JSON.parse(fs.readFileSync(path.join(outDir, "done.json"), "utf8"));
    setup("@any");
    const L = list();
    ck("the reopened file has at least one action on each replaced destination", done.every(d => { setup("o:" + d.subj); return J("FR.rows.length") >= 1; }), done);
    ck("the reopened list names them the same", done.every(d => L.some(e => e.subj === d.subj && e.name === d.name)), [done, L.map(e => e.name)]);
  }
  ck("the page had no runtime errors", pg.errs.length === 0, pg.errs.slice(0, 3));
} catch (e) {
  console.log("harness crashed: " + (e && e.stack || e)); process.exit(1);
}
console.log(fails ? "FAILED " + fails + " of " + nChecks : "ALL PASS " + nChecks);
process.exit(fails ? 1 : 0);
