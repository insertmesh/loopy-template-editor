/* ---- Controllers: MIDI number edits as PENDING CHANGES of the editor page (appended to the page by make_page.py) ----
   E.ctrlNums = { "<device name>": { c: { "<control id>": {type, number, channel, old:{type,number,channel}, label} },
                                      offs: [[numOffset per key] per bank] | absent, offsOld: same shape } }
   Nothing here writes a file. The Controllers view (iframe) stages with window.CTRL_API.stageNumbers(); the normal
   "the normal save" sends payload.numbers; the server writes app\controllers\*.json only after the project save
   succeeded. The numbers are part of E, so undo / redo, the auto-backup and Discard all cover them. */
function teNumDevs(){ return E.ctrlNums || {}; }
function teNumCount(){ let n = 0; const D0 = teNumDevs(); for (const d in D0){ n += Object.keys(D0[d].c||{}).length + (D0[d].offs ? 1 : 0); } return n; }
function teNumSame(a, b){ return !!a && !!b && a.type===b.type && a.number===b.number && a.channel===b.channel; }
function teNumOffsSame(a, b){ return JSON.stringify(a) === JSON.stringify(b); }
function teNumWords(m){ return m ? (m.type=="cc" ? "CC "+m.number : "Note "+m.number)+" · ch "+m.channel : "?"; }
// items: [{id, label, type, number, channel, old:{type,number,channel}}]; offs / offsOld: bank offsets (or null = untouched)
function teNumStage(device, items, offs, offsOld){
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
    if (!Object.keys(d.c).length && !d.offs) delete E.ctrlNums[device];
    if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums;
  });
}
function teNumRevert(uid){
  const s = String(uid).slice(4), i = s.indexOf("\u0000"), dev = s.slice(0, i), id = s.slice(i+1);
  commit(()=>{
    const d = (E.ctrlNums||{})[dev]; if (!d) return;
    if (id === "#offsets"){ delete d.offs; delete d.offsOld; } else if (d.c) delete d.c[id];
    if (!Object.keys(d.c||{}).length && !d.offs) delete E.ctrlNums[dev];
    if (!Object.keys(E.ctrlNums).length) delete E.ctrlNums;
  });
  toast("Number change reverted", "Ctrl+Z = undo");
}
// the Controllers view reads / writes the pending numbers through the same API object as the mappings
(function(){
  const A = window.CTRL_API; if (!A) return;
  A.numbers = ()=>JSON.parse(JSON.stringify(E.ctrlNums||{}));
  A.stageNumbers = (device, items, offs, offsOld)=>teNumStage(device, items, offs, offsOld);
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
  }
  return out;
};
// payload: numbers = [{device, controls:[{id,type,number,channel}], offsets}]
const _teNumPayload0 = buildPushPayload;
buildPushPayload = function(){
  const P = _teNumPayload0.apply(this, arguments), D0 = teNumDevs(), list = [];
  for (const dev in D0){
    const d = D0[dev], controls = Object.keys(d.c||{}).map(id=>({id, type:d.c[id].type, number:d.c[id].number, channel:d.c[id].channel}));
    if (controls.length || d.offs) list.push({device:dev, controls, offsets:d.offs||null});
  }
  if (list.length) P.numbers = list;
  return P;
};
