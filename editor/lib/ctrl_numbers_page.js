/* ---- Controllers: MIDI number edits as PENDING CHANGES of the editor page (appended to the page by make_page.py) ----
   E.ctrlNums = { "<device name>": { c: { "<control id>": {type, number, channel, old:{type,number,channel}, label} },
                                      offs: [[numOffset per key] per bank] | absent, offsOld: same shape,
                                      banks: the whole "banks" block of <device>_view.json (Shift / Bank buttons, own numbers) | absent, banksOld: the file's block } }
   Nothing here writes a file. The Controllers view (iframe) stages with window.CTRL_API.stageNumbers(); the normal
   "the normal save" sends payload.numbers; the server writes app\controllers\*.json only after the project save
   succeeded. The numbers are part of E, so undo / redo, the auto-backup and Discard all cover them. */
function teNumDevs(){ return E.ctrlNums || {}; }
function teNumCount(){ let n = 0; const D0 = teNumDevs(); for (const d in D0){ n += Object.keys(D0[d].c||{}).length + (D0[d].offs ? 1 : 0) + (D0[d].banks ? 1 : 0); } return n; }
function teCanon(x){ return JSON.stringify(x, function(k, v){ if (v && typeof v == "object" && !Array.isArray(v)){ const o = {}; Object.keys(v).sort().forEach(q=>{ o[q] = v[q]; }); return o; } return v; }); }
// the banks block in words: what the Changes list says about it (old / new = arrays of banks)
function teBankWords(oldB, newB){
  oldB = oldB || []; newB = newB || [];
  const out = [], by = a=>{ const m = {}; a.forEach(b=>{ m[b.name] = b; }); return m; }, O = by(oldB), N = by(newB);
  const memberCount = b=>b.members ? b.members.length+" controls" : "controls matching "+b.ids;
  newB.forEach(b=>{
    const o = O[b.name], kind = b.kind=="shift" ? "Shift button" : "Bank";
    if (!o){ const nOwn = b.keys.reduce((n, k)=>n+Object.keys(k.own||{}).length, 0);
      out.push("new "+kind+" set “"+b.name+"” ("+b.keys.map(k=>k.label).join(" / ")+"; "+memberCount(b)+(nOwn ? "; "+nOwn+" own message"+(nOwn==1 ? "" : "s") : "")+")"); return; }
    if ((o.kind||"") != (b.kind||"")) out.push("“"+b.name+"”: kind changed");
    const ol = o.keys.map(k=>k.id||k.label).join(","), nl = b.keys.map(k=>k.id||k.label).join(",");
    if (ol != nl) out.push("“"+b.name+"”: buttons "+o.keys.map(k=>k.label).join("/")+" → "+b.keys.map(k=>k.label).join("/"));
    else if (o.keys.map(k=>k.label).join() != b.keys.map(k=>k.label).join()) out.push("“"+b.name+"”: buttons renamed");
    if ((o.requires||"") != (b.requires||"")) out.push("“"+b.name+"”: "+(b.requires ? "only changes together with another button" : "changes always now"));
    if (teCanon(o.members||o.ids) != teCanon(b.members||b.ids)) out.push("“"+b.name+"”: the controls it switches changed ("+memberCount(o)+" → "+memberCount(b)+")");
    b.keys.forEach((k, i)=>{ const ok = o.keys[i]; if (!ok) return;
      if (!!ok.ownOnly != !!k.ownOnly) out.push("“"+b.name+"” "+k.label+": "+(k.ownOnly ? "own values only" : "uses the shared offset"));
      if ((ok.numOffset||0) != (k.numOffset||0) || (ok.ch||0) != (k.ch||0)) out.push("“"+b.name+"” "+k.label+": shared offset / channel changed");
      const a = Object.keys(ok.own||{}), z = Object.keys(k.own||{}), all = {}; a.concat(z).forEach(x=>{ all[x] = 1; });
      const ch = Object.keys(all).filter(x=>teCanon((ok.own||{})[x]) != teCanon((k.own||{})[x]));
      if (ch.length) out.push("“"+b.name+"” "+k.label+": own message for "+ch.slice(0, 4).join(", ")+(ch.length>4 ? " … ("+ch.length+")" : ""));
    });
  });
  oldB.forEach(b=>{ if (!N[b.name]) out.push("set “"+b.name+"” removed"); });
  return out.length ? out.join("; ") : "changed";
}
function teNumSame(a, b){ return !!a && !!b && a.type===b.type && a.number===b.number && a.channel===b.channel; }
function teNumOffsSame(a, b){ return JSON.stringify(a) === JSON.stringify(b); }
function teNumWords(m){ return m ? (m.type=="cc" ? "CC "+m.number : "Note "+m.number)+" · ch "+m.channel : "?"; }
// items: [{id, label, type, number, channel, old:{type,number,channel}}]; offs / offsOld: bank offsets (or null = untouched)
function teNumStage(device, items, offs, offsOld, banks, banksOld){
  commit(()=>{
    E.ctrlNums = E.ctrlNums || {};
    const d = E.ctrlNums[device] = E.ctrlNums[device] || {c:{}};
    d.c = d.c || {};
    items.forEach(it=>{
      const m = {type:it.type, number:it.number, channel:it.channel};
      if (teNumSame(m, it.old)) delete d.c[it.id];
      else d.c[it.id] = Object.assign({}, m, {old:it.old, label:it.label||it.id});
    });
    if (offs){
      if (teNumOffsSame(offs, offsOld)){ delete d.offs; delete d.offsOld; }
      else { d.offs = offs; d.offsOld = offsOld; }
    }
    if (banks !== undefined && banks !== null){
      if (teCanon(banks) === teCanon(banksOld)){ delete d.banks; delete d.banksOld; }
      else { d.banks = JSON.parse(JSON.stringify(banks)); d.banksOld = JSON.parse(JSON.stringify(banksOld || [])); delete d.offs; delete d.offsOld; }   // the whole block already holds the offsets
    }
    if (!Object.keys(d.c).length && !d.offs && !d.banks) delete E.ctrlNums[device];
    if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums;
  });
}
/* v0.17: a mapping that moved because its control got another value / channel is folded UNDER that control in the Changes list (one change per control).
   The mapping's entry in E.hw / E.hwd keeps {ctl: {id, label}} (set when the Controllers page moved it); the entry stays what the save writes, only the list folds it. */
var teFoldOff = 0;   // 1 while the change log of a save is built: the history file keeps its lines per key as before
function teNumOwner(D0, e){   // the Changes entry a moved mapping is folded under: a control id, "#banks" / "#offsets", or null (shown as its own line)
  if (!e || !e.set || !e.ctl) return null;
  const d = D0[e.device]; if (!d) return null;
  if (d.c && d.c[e.ctl.id]) return e.ctl.id;
  return d.banks ? "#banks" : d.offs ? "#offsets" : null;
}
function teGlobOwner(D0, k){   // the same for a moved GLOBAL mapping: k = {ctl, device} (E.ctrlGlobals[path].kids[trigger])
  return teNumOwner(D0, {set: true, ctl: k.ctl, device: k.device});
}
function teGlobKidsValid(g){   // [[trigger, kid]] of the notes that still describe an edit that moves an action from another trigger
  return Object.keys((g && g.kids) || {}).filter(t=>(g.edits || []).some(e=>e.trig === t && (e.actions || []).some(s=>s && s.from != null))).map(t=>[t, g.kids[t]]);
}
function teNumDropKids(dev, id){   // the moved mappings folded under this entry go with it
  const D0 = teNumDevs();
  [E.hw || {}, E.hwd || {}].forEach(m=>Object.keys(m).forEach(k=>{ const e = m[k]; if (e && e.device === dev && teNumOwner(D0, e) === id) delete m[k]; }));
  // v0.17 (TE-86): and the global-profile edits that this control's move made (the edit at the new trigger and the remove at the old one)
  const G = E.ctrlGlobals || {};
  Object.keys(G).forEach(path=>{ const g = G[path], gone = new Set();
    teGlobKidsValid(g).forEach(([t, k])=>{ if (k.device === dev && teGlobOwner(D0, k) === id){ gone.add(t); if (k.from != null) gone.add("-" + k.from); delete g.kids[t]; } });
    if (!gone.size) return;
    g.edits = (g.edits || []).filter(e=>!(gone.has(e.trig) || (e.remove && gone.has("-" + e.trig))));
    if (g.kids && !Object.keys(g.kids).length) delete g.kids;
    g.sum = g.edits.length + " binding change(s) in " + (g.label || path);
    if (!g.edits.length) delete G[path];
  });
  if (E.ctrlGlobals && !Object.keys(E.ctrlGlobals).length) delete E.ctrlGlobals;
}
function teFoldMoves(out, D0){
  const HW = E.hw || {}, mine = [], fromSet = new Set(), byUid = {};
  out.forEach(c=>{ if (c.rev == "num") byUid[c.uid] = c; });
  out.forEach((c, i)=>{ if (c.rev != "hw") return;
    const e = HW[String(c.uid).slice(4)], own = teNumOwner(D0, e); if (!own) return;
    const o = byUid["__nm" + e.device + "\u0000" + own]; if (!o) return;
    mine.push({i, e, o, own});
    (e.actions || []).forEach(s=>{ if (s && s.from != null) fromSet.add(e.prof + "\u0000" + e.dev + "\u0000" + s.from); }); });
  const gmine = [], gcover = {};   // v0.17: moved global mappings; gcover[path] = every edit of that profile is folded (its own "Global profile" line is then not listed)
  Object.keys(E.ctrlGlobals || {}).forEach(path=>{ const g = E.ctrlGlobals[path], ok = teGlobKidsValid(g), owned = new Set();
    ok.forEach(([t, k])=>{ const own = teGlobOwner(D0, k), o = own && byUid["__nm" + k.device + "\u0000" + own]; if (!o) return; gmine.push({o, own, k}); owned.add(t); owned.add("-" + k.from); });
    if (owned.size && (g.edits || []).every(e=>owned.has(e.trig) || (e.remove && owned.has("-" + e.trig)))) gcover[path] = 1; });
  out.globFolded = gcover;
  if (!mine.length && !gmine.length) return;
  const gone = new Set(), n = new Map();
  mine.forEach(m=>{ const e = m.e, o = m.o, pre = (m.own.charAt(0) == "#" && e.ctl.label) ? e.ctl.label + ": " : "";
    let line = null;
    if ((e.actions || []).length) line = esc(pre + (e.kid || (e.prof + " · " + e.label)));
    else if (!fromSet.has(e.prof + "\u0000" + e.dev + "\u0000" + e.trig)) line = esc(pre + e.prof + " · " + e.trig + " — binding removed, and no mapping moved to another trigger");   // nothing took it over: shown, never hidden
    gone.add(m.i);
    if (line === null) return;   // its mapping is listed with the trigger it moved to
    o.kids = o.kids || []; o.kids.push({t: line, moved: (e.actions || []).length > 0});
    n.set(o, 1); });
  gmine.forEach(m=>{ const o = m.o, pre = (m.own.charAt(0) == "#" && m.k.ctl.label) ? m.k.ctl.label + ": " : "";
    o.kids = o.kids || []; o.kids.push({t: esc(pre + m.k.line), moved: true}); n.set(o, 1); });
  n.forEach((_, o)=>{ o.kids.sort((a, b)=>a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
    const mv = o.kids.filter(k=>k.moved).length, lost = o.kids.length - mv;
    o.s += (mv ? " · " + mv + " mapping" + (mv == 1 ? "" : "s") + " moved" : "") + (lost ? " · " + lost + " binding" + (lost == 1 ? "" : "s") + " removed, not moved" : ""); });
  for (let i = out.length - 1; i >= 0; i--) if (gone.has(i)) out.splice(i, 1);
}
function teNumRevert(uid){
  const s = String(uid).slice(4), i = s.indexOf("\u0000"), dev = s.slice(0, i), id = s.slice(i+1);
  commit(()=>{
    const d = (E.ctrlNums||{})[dev]; if (!d) return;
    teNumDropKids(dev, id);
    if (id === "#offsets"){ delete d.offs; delete d.offsOld; } else if (id === "#banks"){ delete d.banks; delete d.banksOld; } else if (d.c) delete d.c[id];
    if (!Object.keys(d.c||{}).length && !d.offs && !d.banks) delete E.ctrlNums[dev];
    if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums;
  });
  toast("Value change reverted", "Ctrl+Z = undo");
}
// the Controllers view reads / writes the pending numbers through the same API object as the mappings
(function(){
  const A = window.CTRL_API; if (!A) return;
  A.numbers = ()=>JSON.parse(JSON.stringify(E.ctrlNums||{}));
  A.stageNumbers = (device, items, offs, offsOld, banks, banksOld)=>teNumStage(device, items, offs, offsOld, banks, banksOld);
  // numbers, Shift / Bank sets and shapes are staged in E at once. outMark(true) remembers E when the Controllers page opens (false = forget it,
  // a reload of the page keeps it); outList() = what is new since then, in words; outDiscard() puts the old state back as ONE undo step
  let outM = null;
  A.outMark = fresh=>{ if (fresh === false) outM = null; else if (fresh || !outM) outM = JSON.stringify({n: E.ctrlNums || {}, s: E.ctrlShapes || {}}); };
  A.outList = ()=>{
    if (!outM) return [];
    const M = JSON.parse(outM), cur = {n: E.ctrlNums || {}, s: E.ctrlShapes || {}}, out = [];
    new Set(Object.keys(M.n).concat(Object.keys(cur.n))).forEach(dev=>{
      const a = M.n[dev] || {c: {}}, b = cur.n[dev] || {c: {}}, ids = new Set(Object.keys(a.c || {}).concat(Object.keys(b.c || {})));
      ids.forEach(id=>{ if (teCanon((a.c || {})[id]) !== teCanon((b.c || {})[id])) out.push("MIDI value · " + dev + " · " + (((b.c || {})[id] || (a.c || {})[id] || {}).label || id)); });
      if (teCanon(a.offs) !== teCanon(b.offs)) out.push("Bank offsets · " + dev);
      if (teCanon(a.banks) !== teCanon(b.banks)) out.push("Shift / Bank sets · " + dev + " · " + (b.banks ? teBankWords(b.banksOld, b.banks) : "changes undone"));
    });
    new Set(Object.keys(M.s).concat(Object.keys(cur.s))).forEach(dev=>{ if (teCanon(M.s[dev]) !== teCanon(cur.s[dev])) out.push("Shapes · " + dev); });
    return out;
  };
  A.outDiscard = ()=>{
    if (!outM) return 0; const n = A.outList().length; if (!n) return 0;
    commit(()=>{ const M = JSON.parse(outM);
      if (Object.keys(M.n).length) E.ctrlNums = M.n; else delete E.ctrlNums;
      if (Object.keys(M.s).length) E.ctrlShapes = M.s; else delete E.ctrlShapes; });
    toast("Changes of this page discarded", "Ctrl+Z = undo");
    return n;
  };
})();
// Changes list: one row per control + one per device's bank offsets
const _teNumChanges0 = changes;
changes = function(){
  const out = _teNumChanges0();
  const D0 = teNumDevs();
  for (const dev in D0){
    const d = D0[dev];
    Object.keys(d.c||{}).forEach(id=>{ const e = d.c[id];
      out.push({uid:"__nm"+dev+"\u0000"+id, page:99, cls:"act", rev:"num", t:"Controller value · "+esc(dev)+" · "+esc(e.label||id),
        s:esc(teNumWords(e.old))+" → <b>"+esc(teNumWords(e))+"</b> · written to the controller file when you save"}); });
    if (d.offs) out.push({uid:"__nm"+dev+"\u0000#offsets", page:99, cls:"act", rev:"num", t:"Controller bank offsets · "+esc(dev),
      s:esc(JSON.stringify(d.offsOld))+" → <b>"+esc(JSON.stringify(d.offs))+"</b>"});
    if (d.banks) out.push({uid:"__nm"+dev+"\u0000#banks", page:99, cls:"act", rev:"num", t:"Controller Shift / Bank buttons and set values · "+esc(dev),
      s:esc(teBankWords(d.banksOld, d.banks))+" · written to the controller's view file when you save"});
  }
  if (!teFoldOff && Object.keys(D0).length) teFoldMoves(out, D0);
  return out;
};
// payload: numbers = [{device, controls:[{id,type,number,channel}], offsets, banks}]
const _teNumPayload0 = buildPushPayload;
buildPushPayload = function(){
  const P = _teNumPayload0.apply(this, arguments), D0 = teNumDevs(), list = [];
  for (const dev in D0){
    const d = D0[dev], controls = Object.keys(d.c||{}).map(id=>({id, type:d.c[id].type, number:d.c[id].number, channel:d.c[id].channel}));
    if (controls.length || d.offs || d.banks) list.push({device:dev, controls, offsets:d.offs||null, banks:d.banks||null});
  }
  if (list.length) P.numbers = list;
  return P;
};
