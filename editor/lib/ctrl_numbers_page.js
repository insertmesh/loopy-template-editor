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
      if (!!ok.ownOnly != !!k.ownOnly) out.push("“"+b.name+"” "+k.label+": "+(k.ownOnly ? "own numbers only" : "uses the shared offset"));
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
function teNumRevert(uid){
  const s = String(uid).slice(4), i = s.indexOf("\u0000"), dev = s.slice(0, i), id = s.slice(i+1);
  commit(()=>{
    const d = (E.ctrlNums||{})[dev]; if (!d) return;
    if (id === "#offsets"){ delete d.offs; delete d.offsOld; } else if (id === "#banks"){ delete d.banks; delete d.banksOld; } else if (d.c) delete d.c[id];
    if (!Object.keys(d.c||{}).length && !d.offs && !d.banks) delete E.ctrlNums[dev];
    if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums;
  });
  toast("Number change reverted", "Ctrl+Z = undo");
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
      ids.forEach(id=>{ if (teCanon((a.c || {})[id]) !== teCanon((b.c || {})[id])) out.push("MIDI number · " + dev + " · " + (((b.c || {})[id] || (a.c || {})[id] || {}).label || id)); });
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
      out.push({uid:"__nm"+dev+"\u0000"+id, page:99, cls:"act", rev:"num", t:"Controller number · "+esc(dev)+" · "+esc(e.label||id),
        s:esc(teNumWords(e.old))+" → <b>"+esc(teNumWords(e))+"</b> · written to the controller file when you save"}); });
    if (d.offs) out.push({uid:"__nm"+dev+"\u0000#offsets", page:99, cls:"act", rev:"num", t:"Controller bank offsets · "+esc(dev),
      s:esc(JSON.stringify(d.offsOld))+" → <b>"+esc(JSON.stringify(d.offs))+"</b>"});
    if (d.banks) out.push({uid:"__nm"+dev+"\u0000#banks", page:99, cls:"act", rev:"num", t:"Controller Shift / Bank buttons and set numbers · "+esc(dev),
      s:esc(teBankWords(d.banksOld, d.banks))+" · written to the controller's view file when you save"});
  }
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
