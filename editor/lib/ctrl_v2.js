"use strict";
/* ---- R6 Controllers v2 (iframe /ctrl2). Data + staging come from the editor page:
   window.parent.LP_CTRL (lib\ctrl_view.py build) and window.parent.CTRL_API (lib\ctrl_view.js).
   Mappings: Apply -> drafts (E.hwd) -> E.hw + Apply to draft (one button; there is no separate save). Nothing here writes a file,
   not even Done in Edit shapes: it stages the shapes as a pending change of the editor page (API.stageShapes -> E.ctrlShapes); the normal save writes
   them (payload "shapes" -> app\controllers\<device>_view.json).
   MIDI numbers: "Apply" stages them as pending changes of the editor page (API.stageNumbers -> E.ctrlNums); the normal
   The normal save writes them (payload "numbers" -> app\controllers\<device>.json + bank offsets). ---- */
const PW = window.parent, LP = PW.LP_CTRL || {}, API = PW.CTRL_API;
/* The parent page embedded views + pictures when it was loaded; saved shapes / numbers would be missing from that copy
   (they ARE on disk). So every time this view opens it asks the server for the current files (sync, once). */
(function freshFromDisk(){
  try {
    const names = Object.keys(Object.assign({}, LP.views||{}, LP.pictures||{}));
    if (!names.length) return;
    const x = new XMLHttpRequest();
    x.open("GET", "/ctrl2/data?t="+Date.now()+"&"+names.map(n=>"d="+encodeURIComponent(n)).join("&"), false);
    x.send();
    if (x.status!==200) return;
    const f = JSON.parse(x.responseText);
    LP.views = Object.assign(LP.views||{}, f.views||{}); LP.pictures = Object.assign(LP.pictures||{}, f.pictures||{});
  } catch(e){ /* old server without the route: keep the page-load copy */ }
})();
/* numbers on disk (the baseline of "changed"), then the editor page's pending number edits laid over them */
const FILE_NUM = {}, FILE_OFFS = {}, FILE_BANKS = {};
Object.keys(LP.pictures||{}).forEach(dv=>{ FILE_NUM[dv]={}; ((LP.pictures[dv]||{}).controls||[]).forEach(c=>{ FILE_NUM[dv][c.id]={type:c.kind,number:c.num,channel:c.ch}; }); });
Object.keys(LP.views||{}).forEach(dv=>{ FILE_OFFS[dv]=((LP.views[dv]||{}).banks||[]).map(b=>(b.keys||[]).map(k=>k.numOffset||0));
  FILE_BANKS[dv]=JSON.parse(JSON.stringify((LP.views[dv]||{}).banks||[])); });
(function overlayPending(){
  let pend={}; try { pend = (API && API.numbers && API.numbers()) || {}; } catch(e){}
  Object.keys(pend).forEach(dv=>{
    const d=pend[dv], pic=(LP.pictures||{})[dv];
    if (pic) Object.keys(d.c||{}).forEach(id=>{ const c=pic.controls.find(x=>x.id===id), e=d.c[id]; if (c){ c.kind=e.type; c.num=e.number; c.ch=e.channel; } });
    const v=(LP.views||{})[dv];
    if (v && d.offs) (v.banks||[]).forEach((b,bi)=>(b.keys||[]).forEach((k,ki)=>{ if (ki && d.offs[bi] && d.offs[bi][ki]!=null) k.numOffset=d.offs[bi][ki]; }));
    if (v && d.banks) v.banks=JSON.parse(JSON.stringify(d.banks));      // a pending change of the whole banks block (Shift / Bank buttons, own numbers) wins over offsets
  });
})();
const CM = {source: (PW.TE && PW.TE.file) || "", pages: LP.layout || [], files: LP.files || [], pictures: LP.pictures || {},
  pageLinks: LP.pageLinks || {}, views: LP.views || {}};
const IMG = "/ctrl2/img/";
const GEST = {"press":"Press","double-tap":"Double press","hold":"Long press","turn / range":"Turn"};
const GPREFIX = {"Press":"","Double press":"d:","Long press":"h:","Turn":""};
const KIND_ICON = {track:"◉",button:"▢",slider:"▮",steppeddial:"◔",dial:"◔",knob:"◔",buttongrid:"▦",xypad:"✛",clipslicer:"✂",text:"T",cell:"▫",slice:"▫"};
const KIND_NAME = {track:"Clip / track",button:"Button",slider:"Slider",steppeddial:"Stepped dial",dial:"Dial",knob:"Dial",buttongrid:"Button grid",xypad:"XY pad",clipslicer:"Clip slicer",text:"Text",cell:"Grid cell",slice:"Slice"};
const RANGE_W = new Set(["slider","steppeddial","dial","knob"]);
const NOTE = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const noteName = n=>NOTE[n%12]+(Math.floor(n/12)-1);
const kname = k=>KIND_NAME[String(k||"").toLowerCase()]||k||"widget";

/* a bank = {name, kind?: "shift"|"bank", requires?: <button id of another bank>, ids: pattern | members: [control ids], keys: [{id?, label, numOffset?, ch?, ownOnly?, own?: {control id: {type?, number?, channel?}}}]}.
   requires: the bank only leaves state 0 while that button is on. ownOnly (key 1 and up): the controls have ONLY their own numbers in that state;
   a control without an own number has no number yet (c.noNum): it is never mapped and never takes the normal set's number.
   Key 0 is the plain set (bank A / Normal): the controller's own numbers. A key's numOffset / ch change every control of the bank; an `own`
   message changes ONE control in ONE bank and wins over both. */
const reEsc = x=>String(x).replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
function mkBank(b){ return {name:b.name, kind:b.kind, requires:b.requires||"", ids:b.ids||"", members:Array.isArray(b.members)? b.members.slice() : null, keys:b.keys||[],
  re: Array.isArray(b.members)? new RegExp("^(?:"+b.members.map(reEsc).join("|")+")$") : new RegExp(b.ids)}; }
/* ---------- controllers: photo, shapes (percent of the photo), can't-map keys, layers (app\controllers\*_view.json) ---------- */
const DEVICES = Object.keys(CM.views).sort().map(key=>{
  const v = CM.views[key], L = v.layers;
  const layers = L ? {layerKey:L.layerKey, shiftNames:L.shiftNames||{}, setKeys:L.setKeys||[],
    shiftIds:(re=>id=>re.test(id))(new RegExp(L.shiftIds)), setIds:(re=>id=>re.test(id))(new RegExp(L.setIds))} : null;
  /* banks (MPD232): selector buttons that give the same shapes another set of controls; see controls() */
  const banks = (v.banks||[]).map(mkBank);
  return {key, short:v.short||key, banks, img:v.img, ar:(v.imgW||1)/(v.imgH||1), pxAr:(v.imgW||1)/(v.imgH||1), shapes0:v.shapes||{}, hidden0:Array.isArray(v.hidden)?v.hidden.filter(x=>typeof x==='string'):[], crop0:v.crop,
    nomap0:v.nomap||[], layers, parked:!!v.parked};
});
if (!DEVICES.length) DEVICES.push({key:"", short:"no controller", img:"", ar:1, pxAr:1, shapes0:{}, hidden0:[], nomap0:[], layers:null, banks:[], parked:true});

/* ---------- state ---------- */
/* the selected controls, in click order (a Set keeps insertion order). st.selHow remembers whether an id came in by a box select;
   it is emptied with the selection, so it can never describe an older selection. */
class CtrlSel extends Set { clear(){ super.clear(); st.selHow.clear(); } delete(i){ st.selHow.delete(i); return super.delete(i); } }
const st = {page:0, dev:0, prof:{}, profWhy:{}, sel:{c:new CtrlSel(),w:new Set()}, focus:null, tool:"select", mode:"", fit:false, draw:"",
  arm:null, pick:null, edit:null, auto:null, stack:false, crop:{}, shapes:{}, nomap:{}, changes:[], pageProf:{}, linksGone:false, newShape:0,
  layer:{}, kset:{}, bank:{}, groups:{w:[], c:{}}, shapesDirty:{},
  hidden:{}, shapeUndo:{}, selHow:new Map(), orderPicked:null, numPrev:null, profPrev:{}};
/* a shape saved earlier that belongs to no control / can't-map key / function key is a "new shape" waiting for its control */
DEVICES.forEach(d=>{
  const v=CM.views[d.key]; if (!v) return;
  const known=new Set(((CM.pictures[d.key]||{}).controls||[]).map(c=>c.id));
  (v.nomap||[]).forEach(n=>known.add(n.id)); (v.banks||[]).forEach(b=>(b.keys||[]).forEach(k=>{ if (k.id) known.add(k.id); }));
  if (v.layers){ known.add(v.layers.layerKey.id); (v.layers.setKeys||[]).forEach(k=>known.add(k.id)); }
  Object.keys(d.shapes0).forEach(id=>{ if (!known.has(id)) d.shapes0[id].custom=true; });
  d.known=known;
});
DEVICES.forEach(d=>{st.shapes[d.key]=JSON.parse(JSON.stringify(d.shapes0)); st.crop[d.key]=Object.assign({x:0,y:0,w:100,h:100}, d.crop0||{});
  st.nomap[d.key]=d.nomap0.slice(); st.hidden[d.key]=new Set(d.hidden0); st.shapeUndo[d.key]=[]; st.layer[d.key]="base"; st.bank[d.key]=(d.banks||[]).map(()=>0); st.groups.c[d.key]=[];});
/* the shapes the editor page already holds as a pending change are laid over the file's shapes (the file's own stay the baseline of Reset / Restore) */
(function overlayShapes(){
  let pend={}; try { pend=(API && API.shapes && API.shapes())||{}; } catch(e){}
  DEVICES.forEach(d=>{ const p=pend[d.key]; if (!p || !p.shapes) return;
    st.shapes[d.key]=JSON.parse(JSON.stringify(p.shapes)); Object.keys(st.shapes[d.key]).forEach(id=>{ if (d.known && !d.known.has(id)) st.shapes[d.key][id].custom=true; });
    if (p.crop) st.crop[d.key]=Object.assign({x:0,y:0,w:100,h:100}, p.crop); st.hidden[d.key]=new Set(p.hidden||[]); });
})();

/* one v2 binding = one action of one trigger (a file binding with 2 actions becomes 2 rows; Save puts them back together in order) */
const cellOfWa = wa=>{const m=/^Press#(\d+)$/.exec(wa||""); return m? +m[1] : null;};
function loadBinds(){
  const out = [];
  if (!API) return out;
  API.profileList().forEach(p=>{
    Object.entries(API.devicesOf(p.name)).forEach(([device, devFile])=>{
      API.effective(p.name, devFile).forEach(e=>{
        e.actions.forEach((a,j)=>{
          const sp = e.specs[j], o = sp.keep!=null? e.orig[sp.keep] : null, cell = cellOfWa(a.wa);
          out.push({prof:p.name, device, dev:devFile, trig:e.trig, msg:e.msg||{}, layer:layerOf(e.msg), key0:e.key, j,
            actions:[{id:a.id, wa:a.wa, subj:a.subj, params:(o&&o.params)||{}, range:(o&&o.range)||null, _spec:sp,
              targets:(a.targets||[]).map(t=>Object.assign({}, t, {cell: t.id!=null? cell : null}))}]});
        });
      });
    });
  });
  return out;
}
const binds = loadBinds();
/* R7 (read from a real export): Shift held + pad/button = trigger suffix #0001; knob on encoder bank k = suffix #000(2k) (2,4,6,8 = VOL/SEND/PAN/DEVICE) */
function layerOf(msg){ return (msg && msg.type!=="cc" && msg.q==="0001")? "shift" : ""; }
const maskOf = b=>{ if (!b.msg || b.msg.type!=="cc") return 0; const v=parseInt(b.msg.q||"0",16); return (v>=2 && v<=8 && v%2===0)? 1<<(v/2-1) : 0; };
const qOf = c=>c.bit? (2*(Math.log2(c.bit)+1)).toString(16).padStart(4,"0") : (c.layer==="shift" && c.kind!=="cc")? "0001" : "";
DEVICES.forEach(d=>{ // start on the lowest encoder set the file uses
  if (!d.layers) return;
  const bits = binds.filter(b=>b.device===d.key).map(maskOf).filter(Boolean);
  let m=bits.reduce((a,b)=>a|b,0), n=1; while(m && !(m&1)){m>>=1; n++;} st.kset[d.key]= bits.length? n : 1;
});
const itemPage = {}; CM.pages.forEach(p=>p.items.forEach(it=>itemPage[it.id]=p.sid));
/* page targets: one per widget, or one per cell for button grids (one per option) and clip slicers (one per slice) */
const allT = {}, cellsOf = {};
CM.pages.forEach(p=>p.items.forEach(it=>{
  if (!it.frame) return;
  const base={wid:it.id, page:p, kind:it.kind, type:it.type, label:it.label, color:it.color, gestures:it.gestures, item:it};
  let titles=[];
  if (it.kind==="buttongrid" && (it.options||[]).length>1) titles=it.options;
  else if (it.kind==="clipslicer" && it.count>1) titles=Array.from({length:it.count},(_,i)=>String(i+1));
  if (titles.length){
    const [x,y,w,h]=it.frame, hor=w>=h, k=titles.length;
    cellsOf[it.id]=titles.map((tt,i)=>{const key=it.id+"."+i;
      allT[key]={...base,key,cell:i,cellLabel:tt,kind:it.kind==="clipslicer"?"slice":"cell",parentKind:it.kind,frame:hor?[x+w*i/k,y,w/k,h]:[x,y+h*i/k,w,h/k]}; return key;});
  } else allT[String(it.id)]={...base,key:String(it.id),cell:null,frame:it.frame};
}));
const pageTargets = p=>Object.values(allT).filter(T=>T.page===p);
const listed = new Set(CM.pages.map(p=>String(p.sid)));
const itemById = {}; CM.pages.forEach(p=>p.items.forEach(it=>{ itemById[it.id]=it; }));

/* ---------- global profiles + the profiles shown (build 3, step 1) ----------
   Loopy's global controller profiles live OUTSIDE the .lpproj (app-level, active on every page). Their actions name widgets by POSITION
   ("LPButtonWidget:0:2" = the 3rd button of the 1st page). /api/globals/all reads every profile found next to the project and resolves the
   positions against the open project. Here they become the same kind of binding rows as a project profile (b.glob = the profile's path), so
   the photo, the sidebar, Automap, undo, Apply and the Changes list work on them unchanged. What is written is the profile itself
   (lib\global_profiles.py: backup into archive\ first, then overwrite under its own name).
   Two choices per controller, one idea for project and global profiles alike:
   - EDIT profile (st.prof[device]): the ONE profile that Map, Automap, Remove and the number fields change. A global profile is edited like a project profile.
   - VIEW profiles (ticks): every ticked profile is drawn on the photo and the page. The edited profile is always viewed.
   Ticks are a local browser setting (VW). All global profiles of a controller start ticked (they are active on every page in Loopy). */
const GLOB_ICON = "\u{1F310} ";
const isGlob = n=>typeof n==="string" && n.startsWith(GLOB_ICON);
const GKIND = {ButtonWidget:"button", ButtonGridWidget:"button grid", SliderWidget:"slider", XYPadWidget:"XY pad", ClipSlicerWidget:"clip slicer"};
const GWA = {ButtonWidget:["Press","Release","Long Press","Hold","Double-Tap","Toggle"], SliderWidget:["Value"], XYPadWidget:["Y-Value"]};
const GP = {items:[], by:{}, posOf:{}, pages:[], bad:[], note:""};
const VW_KEY = "te.view.v1", XG_KEY = "te.globals.extra";
const lsGet = (k,d)=>{ try { const v=localStorage.getItem(k); return v==null? d : JSON.parse(v); } catch(e){ return d; } };
const lsSet = (k,v)=>{ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
const VW = (v=>v && typeof v==="object" && !Array.isArray(v)? v : {})(lsGet(VW_KEY, {}));
VW.g = (VW.g && typeof VW.g==="object")? VW.g : {}; VW.p = (VW.p && typeof VW.p==="object")? VW.p : {};
const gPosText = pos=>"page "+(pos[1]+1)+" · "+(GKIND[pos[0]]||pos[0])+" "+(pos[2]+1);
const gSubj = pos=>"LP"+String(pos[0]).replace(/Widget$/,"")+"Widget:"+pos[1]+":"+pos[2];
const gWid = pos=>{ const pg=GP.pages[pos[1]]; return pg && pg.ids && pg.ids[pos[0]] && pg.ids[pos[0]][pos[2]]!=null? pg.ids[pos[0]][pos[2]] : null; };
const GPI = path=>GP.by[path];
const GPbyName = (n,devKey)=>GP.items.find(g=>GLOB_ICON+g.name===n && (devKey==null || g.device===devKey));
function gPost(op, body, url){   // sync call of the editor server; null when it did not answer
  try {
    const x = new XMLHttpRequest();
    x.open("POST", url || "/api/globals/"+op, false); x.setRequestHeader("X-TE", "1"); x.setRequestHeader("Content-Type", "application/json"); x.send(JSON.stringify(body||{}));
    if (x.status!==200) return null;
    return JSON.parse(x.responseText);
  } catch(e){ return null; }
}
function ingestGlobal(g){   // one profile read by the server -> GP + binding rows
  if (GP.by[g.path]) return GP.by[g.path];
  if (!GP.pages.length && (g.pages||[]).length){
    GP.pages = g.pages; GP.pages.forEach(pg=>Object.keys(pg.ids||{}).forEach(t=>pg.ids[t].forEach((id,n)=>{ GP.posOf[id]=[t,pg.i,n]; })));
  }
  const pend = (API && API.globals && API.globals()) || {};
  g.key = g.name+"\u0000"+g.device; g.orig = new Map(); GP.by[g.path] = g; GP.items.push(g);
  g.rows.forEach(r=>{ const L = g.orig.get(r.trig) || []; g.orig.set(r.trig, L);
    r.actions.forEach(a=>L.push({id:a.id, subj:a.subj, wa:a.wa, ro:!a.editable, j:L.length, pos:a.target? a.target.pos : null,
      wid:a.target? a.target.id : null, title:a.target? a.target.title : "", o:a.target? {pos:a.target.pos, wa:a.wa} : null})); });
  g.pending = pend[g.path] || null;
  const cur = new Map(); g.orig.forEach((L,t)=>cur.set(t, L.slice()));
  ((g.pending && g.pending.edits) || []).forEach(e=>{
    if (e.remove){ cur.delete(e.trig); return; }
    const old = g.orig.get(e.trig) || [];
    cur.set(e.trig, (e.actions||[]).map(s=>{
      if (s.keep!=null){ const a = Object.assign({}, old[s.keep]); if (s.pos){ a.pos=s.pos; a.wid=gWid(s.pos); a.subj=gSubj(s.pos); } if (s.wa) a.wa=s.wa; return a; }
      return {id:"Trigger Widget", subj:gSubj(s.pos), wa:s.wa, ro:false, j:null, pos:s.pos, wid:gWid(s.pos), title:"", o:null};
    }));
  });
  cur.forEach((L,trig)=>L.forEach(ga=>binds.push(gBind(g, trig, ga))));
  return g;
}
(function loadGlobalProfiles(){
  if (!API || !API.stageGlobal || !API.globals) return;
  try {
    const r = gPost("all", {});
    if (!r || !r.ok) return;
    GP.bad = (r.items||[]).filter(i=>!i.ok);
    const ok = (r.items||[]).filter(i=>i.ok), first = ok.find(i=>(i.pages||[]).length);
    if (first){ GP.pages = first.pages; GP.pages.forEach(pg=>Object.keys(pg.ids||{}).forEach(t=>pg.ids[t].forEach((id,n)=>{ GP.posOf[id]=[t,pg.i,n]; }))); }
    ok.forEach(ingestGlobal);
    (lsGet(XG_KEY, []) || []).forEach(path=>{ if (typeof path!=="string" || GP.by[path]) return; const x = gPost("read", {path}); if (x && x.ok) ingestGlobal(x); });   // files opened by hand earlier
  } catch(e){ GP.note = "Global profiles could not be read ("+e+")."; }
})();
function gTargets(ga){
  if (!ga.pos) return [];
  if (ga.wid==null) return [{id:null, gone:true, posText:gPosText(ga.pos), name:"", type:"", page:null, cell:null}];
  const it = itemById[ga.wid], cell = cellOfWa(ga.wa), grid = it && (it.kind==="buttongrid" || it.kind==="clipslicer");
  return [{id:ga.wid, cell: grid? cell : null, name:(it && it.label) || ga.title || "", type: it? it.kind : (GKIND[ga.pos[0]]||""), page: it? itemPage[ga.wid] : null, gone:false}];
}
function gBind(g, trig, ga){
  const msg = (API.parseTrig && API.parseTrig(trig)) || {};
  return {prof:GLOB_ICON+g.name, device:g.device, dev:"", glob:g.path, trig, msg, layer:layerOf(msg), key0:null, j:null, ro:ga.ro,
    actions:[{id:ga.id, wa:ga.wa, subj:ga.subj, params:{}, _g:ga, targets:gTargets(ga)}]};
}
/* why a widget can not be the target of a global profile ("" = it can) */
function globWhyNot(T){
  if (!T || T.action) return "A global profile can only point at widgets (button, button grid, slider, XY pad, clip slicer), not at actions.";
  if (!GKIND[T.type]) return "A global profile can not point at a "+kname(T.parentKind||T.kind).toLowerCase()+" (only buttons, button grids, sliders, XY pads and clip slicers).";
  if (!GP.posOf[T.wid]) return "This widget has no position a global profile can name (it is not on a page of the file yet).";
  return "";
}
/* one action -> one writer spec: {keep[,pos,wa]} | {make:"trigger",pos,wa} | {bad:reason}  (lib\global_profiles.apply_edits) */
function globSpec(a){
  const g = a._g;
  if (g && g.ro) return {keep:g.j};
  if (a.id!=="Trigger Widget") return {bad:"“"+a.id+"” can not be made in a global profile"};
  const t = (a.targets||[])[0];
  let pos = null;
  if (t && t.id!=null && !t.gone) pos = GP.posOf[t.id] || null;
  else if (g && g.pos && t) pos = g.pos;                       // an invalid target that was not touched stays as it is
  if (!pos) return {bad: t && t.id!=null? "this widget has no position a global profile can name" : "no target"};
  const wa = t && t.cell!=null? "Press#"+t.cell : a.wa;
  const ok = (pos[0]==="ButtonGridWidget" || pos[0]==="ClipSlicerWidget")? /^Press#\d+$/.test(wa||"") : (GWA[pos[0]]||[]).includes(wa);
  if (!ok) return {bad:"“"+wa+"” is not a widget action a controller sends to a "+(GKIND[pos[0]]||"widget")};
  if (g && g.j!=null && g.o){
    const s = {keep:g.j};
    if (JSON.stringify(pos)!==JSON.stringify(g.o.pos)) s.pos = pos;
    if (wa!==g.o.wa) s.wa = wa;
    return s;
  }
  return {make:"trigger", pos, wa};
}
/* the edit one trigger needs, from the rows now in `binds`: {edit} (null = same as the file) or {bad} */
function globEditFor(g, trig){
  const rows = binds.filter(b=>b.glob===g.path && b.trig===trig), orig = g.orig.get(trig) || [];
  if (!rows.length) return {edit: orig.length? {trig, remove:true} : null};
  const specs = [];
  for (const b of rows) for (const a of b.actions){ const s = globSpec(a); if (s.bad) return {bad:s.bad}; specs.push(s); }
  const same = specs.length===orig.length && specs.every((s,i)=>s.keep===i && s.pos==null && s.wa==null);
  return {edit: same? null : {trig, actions:specs}};
}
/* puts the edits of the touched triggers of one profile into the editor's pending changes (ONE undo step); the others stay as they are */
function stageGlobalFor(g, trigs){
  const res = {n:0, skipped:[]};
  const cur = (API.globals() || {})[g.path] || {}, map = {};
  (cur.edits || []).forEach(e=>{ map[e.trig] = e; });
  trigs.forEach(t=>{ const r = globEditFor(g, t); if (r.bad){ res.skipped.push(g.name+" "+t+": "+r.bad); return; } if (r.edit) map[t] = r.edit; else delete map[t]; res.n++; });
  const edits = Object.values(map);
  API.stageGlobal(g.path, {token: cur.token || g.token, edits, label:g.name, sum: edits.length+" binding change(s) in "+g.name});
  return res;
}
/* ---- which profiles are shown ---- */
const pKey = (devKey,n)=>CM.source+"\u0000"+devKey+"\u0000"+n;
const editedOf = devKey=>st.prof[devKey] ?? profilesOf(devKey)[0] ?? "";
/* "<name>_edited", "<name>_edited2", "<name>_edited_2" ...: a profile made from another one. When both sit beside each other they map the
   same controls, so at first only the newest edited one is ticked (a false "2" badge on every control otherwise). The user can still tick the other. */
const RE_EDITED = /^(.*?)_edited(?:[ _-]?(\d+))?$/i;
function defaultGlobTick(g){
  const mine = RE_EDITED.exec(g.name), fam = GP.items.filter(x=>x.device===g.device);
  const baseOf = x=>{ const m = RE_EDITED.exec(x.name); return (m? m[1] : x.name).toLowerCase(); };
  const kin = fam.filter(x=>baseOf(x)===baseOf(g)), edited = kin.filter(x=>RE_EDITED.test(x.name));
  if (kin.length<2 || !edited.length) return true;                       // alone, or no edited one in the family: ticked as before
  if (!mine) return false;                                               // the original beside an edited copy
  const num = x=>{ const m = RE_EDITED.exec(x.name); return m && m[2]? +m[2] : 1; };
  return edited.every(x=>num(x)<=num(g));                                // the highest number wins (ties: all of them)
}
function viewTick(devKey, name){            // the saved tick of a profile (global profiles: the default unless the user ticked / unticked it)
  if (isGlob(name)){ const g=GPbyName(name, devKey); return !g? false : (g.key in VW.g? !!VW.g[g.key] : defaultGlobTick(g)); }
  return !!VW.p[pKey(devKey,name)];
}
const viewedHas = (devKey,name)=>name===editedOf(devKey) || viewTick(devKey,name);
const isViewed = b=>viewedHas(b.device, b.prof);
function setViewTick(devKey, name, on){
  if (isGlob(name)){ const g=GPbyName(name, devKey); if (g) VW.g[g.key]=!!on; } else VW.p[pKey(devKey,name)]=!!on;
  lsSet(VW_KEY, VW);
}
const profName = b=>b.glob && GPI(b.glob)? GPI(b.glob).name : b.prof;
const profNamesOf = list=>[...new Set(list.map(profName))];
/* other VIEWED profiles (not the edited one) that use a control (any gesture); layer (Shift) and knob bank are part of matches() */
function viewUses(c){ return ctrlBinds(c).filter(b=>isViewed(b) && b.prof!==curProf()); }
function viewUseText(b){
  const a = b.actions[0], gs = GEST[b.msg.gesture]||b.msg.gesture||"";
  const what = a._g && a._g.ro? a.id+(a.subj? " ("+a.subj+")" : "") : targetsOf(b).length? tName(targetsOf(b)[0]) : a.id;
  return gs+" → "+what;
}
function viewWarnLines(c, gesture){
  return viewUses(c).map(b=>{ const same = (GEST[b.msg.gesture]||b.msg.gesture)===gesture;
    return "Viewed profile “"+profName(b)+"” already uses "+c.label+": "+viewUseText(b)+(same? ". Both would run." : ". That is another gesture, so both can work.") });
}
/* the photo, the sidebar and the Automap preview: one combined warning for several controls */
function autoViewWarn(pairs){
  const cs = (pairs || st.auto || []).map(p=>ctrlById(p.c)).filter(Boolean), hit = cs.filter(c=>viewUses(c).length);
  if (!hit.length) return "";
  const names = [...new Set(hit.flatMap(c=>profNamesOf(viewUses(c))))];
  return hit.length+" of these "+cs.length+" control"+(cs.length===1?"":"s")+" ("+hit.slice(0,6).map(c=>c.label).join(", ")+(hit.length>6?", …":"")+") are also used by the viewed profile"+(names.length===1?"":"s")+" "+names.map(n=>"“"+n+"”").join(", ")+". The mapping is still made; both would run.";
}
function gBadCount(g){ return binds.filter(b=>b.glob===g.path && b.actions.some(a=>(a.targets||[]).some(t=>t.gone))).length; }
function gRoCount(g){ return binds.filter(b=>b.glob===g.path && b.ro).length; }
const viewedGlob = ()=>isGlob(curProf())? GPbyName(curProf(), dev().key) : null;
/* the View dropdown: project profiles, then global profiles (all of this controller), then "Open another file…" */
function renderViewPanel(){
  const k=dev().key, ed=curProf(), profs=profilesOf(k), gl=GP.items.filter(g=>g.device===k);
  const row = (name, label, extra)=>{ const isEd=name===ed;
    return `<label class="${isEd?"ed":""}" title="${isEd?"The edited profile is always shown":"Show this profile on the photo and the page"}"><input type="checkbox" data-vw="${esc(name)}" ${viewedHas(k,name)?"checked":""} ${isEd?"disabled":""}> ${esc(label)}${isEd?' <span class="chip new">edited</span>':""}${extra||""}</label>`; };
  let h = `<h5>Project profiles</h5>` + (profs.length? profs.map(p=>row(p,p)).join("") : `<div class="hint">none for this controller</div>`);
  h += `<h5>Global profiles</h5>`;
  if (GP.note) h += `<div class="chip bad">${esc(GP.note)}</div>`;
  if (!gl.length) h += `<div class="hint">None found for this controller. Put the profile folder (*.lpcontrolprofile) next to the project file or into a TEMPLATES folder beside it, or open it below.</div>`;
  gl.forEach(g=>{ const nb=gBadCount(g), nr=gRoCount(g), pend=(API.globals()||{})[g.path];
    h += row(GLOB_ICON+g.name, GLOB_ICON+g.name,
      (nb?` <span class="chip bad" title="These bindings point at a page or widget that is not in this project.">${nb} invalid</span>`:"")
      +(nr?` <span class="chip" title="Actions the editor cannot change (Group Mute, Scene Activate, Undo, …). They stay as they are.">${nr} read-only</span>`:"")
      +(pend?` <span class="chip new" title="In the Changes list">edited</span>`:"")); });
  if (GP.bad.length) h += `<div class="hint">${GP.bad.length} file${GP.bad.length===1?"":"s"} could not be read: ${esc(GP.bad.map(b=>b.name||b.path).join(", "))}</div>`;
  h += `<div class="vact"><button id="vwOpen" title="A global profile that is not in the folders searched">Open another file…</button></div>`;
  $("viewPanel").innerHTML = h; $("viewPanel").classList.toggle("on", !!st.vwOpen);
  const n = profs.concat(gl.map(g=>GLOB_ICON+g.name)).filter(x=>viewedHas(k,x)).length;
  $("viewBtn").textContent = "View profiles ("+n+") ▾";
}
function openOtherFile(raw, mode){   // -> {error} or {} ; mode "edit" makes it the edited profile too
  const path = String(raw||"").trim().replace(/^"|"$/g,"");
  if (!path) return {error:"Give the path of a global profile."};
  let g = GP.by[path];
  if (!g){
    const r = gPost("read", {path});
    if (!r || !r.ok) return {error:(r && r.error) || "The file could not be read."};
    g = ingestGlobal(r);
    const L = (lsGet(XG_KEY, []) || []).filter(x=>x!==path); L.push(path); lsSet(XG_KEY, L);
  }
  const di = DEVICES.findIndex(d=>d.key===g.device);
  if (di<0) return {error:"This profile is for “"+g.device+"”, which is not a controller of this project."};
  VW.g[g.key]=true; lsSet(VW_KEY, VW);
  if (di!==st.dev){ stageDirty(true); st.dev=di; clearAll(); }
  if (mode==="edit"){ st.prof[g.device]=GLOB_ICON+g.name; st.profWhy[g.device]="opened from a file"; }
  return {g};
}
function globSide(){   // the empty sidebar while a global profile is the edited one
  const g=viewedGlob(); if (!g) return "";
  const mine=binds.filter(b=>b.glob===g.path), pic=CM.pictures[dev().key], off=mine.filter(b=>!(pic&&pic.controls.some(c=>c.kind===b.msg.type&&c.num===b.msg.num&&c.ch===b.msg.ch)));
  let h=`<div class="gcopy"><b>Global profile “${esc(g.name)}”.</b> Active on every page of every project. Its targets are positions (“3rd button on page 2”), read against this project. Applying and saving changes this profile itself; the old one is copied into <b>archive</b> beside it first. <span class="hint">You install the changed profile on the iPad yourself.</span>`
    +(gRoCount(g)? ` <span class="hint">${gRoCount(g)} action(s) of another kind (Group Mute, Scene Activate, Undo, …) are shown read-only and stay as they are.</span>` : "")+`</div>`;
  if (off.length) h+=`<h4>Bindings not found on the photo (${off.length})</h4><div class="hint">${off.slice(0,40).map(b=>esc(b.trig)+": "+esc(viewUseText(b))).join("<br>")}${off.length>40?"<br>…":""}</div>`;
  return h;
}

const $ = id=>document.getElementById(id);
const esc = s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const dev = ()=>DEVICES[st.dev];
const page = ()=>CM.pages[st.page];
const profilesOf = key=>API? API.profileList().filter(p=>key in API.devicesOf(p.name)).map(p=>p.name) : [];
const curProf = ()=>st.prof[dev().key] ?? profilesOf(dev().key)[0] ?? "";
const pageName = sid=>{const p=CM.pages.find(p=>p.sid===sid); return p?"page "+p.n+" "+p.name:"a page that is no longer in the file";};
function toast(t,ms){const e=$("toast"); e.textContent=t; e.style.display="block"; clearTimeout(toast.t); toast.t=setTimeout(()=>e.style.display="none",ms||3600);}
const shapeId = id=>String(id).split("~")[0];

/* ---------- controls visible now (layer + encoder set) ---------- */
function setName(n){const L=dev().layers; return L? "set "+n+" ("+L.setKeys[n-1].name+")" : "";}
/* Banks: bank 0 (A) keeps the plain ids, so existing mappings stay on bank A. Other banks are separate controls on the same
   shape: id "pad_1~bB", shape "pad_1". They differ from bank A only by the MIDI number / channel the user gives them: a key may carry
   numOffset (added to the number of bank A; unknown number stays unknown) and ch. Without either, the copy matches no mapping. */
/* the state of bank bi that is shown now: the chosen one, or 0 while the bank's "requires" button is off */
function effBank(d,bi,depth){ const b=d.banks[bi], k=st.bank[d.key][bi]||0; if (!b || !b.requires || !k || (depth||0)>6) return k; return keyOn(d,b.requires,(depth||0)+1)? k : 0; }
function keyOn(d,id,depth){   // is the button of some bank "on" (its state is the shown one; Normal does not count for a Shift button)
  for (let bi=0; bi<d.banks.length; bi++){ const ks=d.banks[bi].keys; for (let ki=0; ki<ks.length; ki++) if (ks[ki].id===id) return effBank(d,bi,depth)===ki; }
  return false;
}
const bankKey = c=>{const d=dev(), i=(d.banks||[]).findIndex(b=>b.re.test(c.id)); return i<0? null : {b:d.banks[i], i, k:effBank(d,i)};};
function withBanks(list){
  const d=dev(); if (!d.banks.length) return list;
  return list.map(c=>{
    const bk=bankKey(c); if (!bk) return c;
    const key=bk.b.keys[bk.k]||{}, name=bk.b.name+" "+(key.label||"");
    if (bk.k===0) return {...c, label:c.label+" · "+name};
    return bankCopy(c, bk.b, bk.i, bk.k);
  });
}
/* the control c as it is while key k (k>0) of bank bi is on: shared offset / channel first, then the control's own message (wins) */
function bankCopy(c, b, bi, k){
  const key=b.keys[k]||{}, o=(key.own||{})[c.id]||null, name=b.name+" "+(key.label||"");
  const hasOwnNum = !!(o&&o.number!=null), noNum = !!key.ownOnly && !hasOwnNum;
  return {...c, id:c.id+"~b"+key.label, shape:c.id, bank:k, bankIdx:bi, label:c.label+" · "+name, ownMsg:!!o, noNum,
    kind: o&&o.type? o.type : c.kind,
    num: hasOwnNum? o.number : (key.ownOnly || c.num==null? null : c.num+(key.numOffset||0)),
    ch: o&&o.channel!=null? o.channel : (key.ch!=null? key.ch : c.ch)};
}
/* buttons of the user's / the file's banks: they switch the controller, so they are not mappable controls on the photo */
const isKeyId = id=>dev().banks.some(b=>b.keys.some(k=>k.id===id));
/* a Shift / Bank button that is also a control with a MIDI number stays mappable (Map tool); one without a number (a shape of its own) is only a switch */
const keyIsCtrl = id=>{ const c=((CM.pictures[dev().key]||{controls:[]}).controls).find(x=>x.id===id); return !!c && c.num!=null; };
function controls(){
  const d=dev(), L=d.layers, base=withBanks(((CM.pictures[d.key]||{controls:[]}).controls).filter(c=>!isKeyId(c.id) || keyIsCtrl(c.id)));
  if (!L) return base;
  const lay=st.layer[d.key], k=st.kset[d.key], out=[];
  base.forEach(c=>{
    if (c.id===L.layerKey.id) return;                                    // function key
    if (L.setIds(c.id)){ out.push({...c, id:c.id+"~k"+k, shape:c.id, bit:1<<(k-1), label:c.label+" · "+setName(k)}); return; }
    if (lay==="base") out.push(c);
    else if (L.shiftIds(c.id)) out.push({...c, id:c.id+"~s", shape:c.id, layer:"shift", label:"Shift + "+(L.shiftNames[c.id]||c.label)});
  });
  return out;
}
/* what a Shift / Bank button shows on the photo: its name; a lone switch (one Shift button, the APC Shift key) also shows the state that is on now */
const fnHtml = f=>`<span class="fn">${esc(f.label)}${f.single? `<i>${esc(f.state)}</i>` : ""}</span>`;
const fnTitle = f=>"Function key: "+(f.act==="bank"? "selects "+f.name.toLowerCase()+" "+f.label+(f.state? " (now: "+f.state+")" : "")+(f.req && !f.reqOn? " – only works while its other button is on" : "") : f.act==="layer"? "switches to the Shift layer (now: "+f.state+")" : "switches the 8 encoders to "+setName(f.n));
function fnKeys(){
  const d=dev(), L=d.layers; if (!L && !d.banks.length) return [];
  const lay=st.layer[d.key], out=[];
  d.banks.forEach((b,bi)=>{ const cur=effBank(d,bi), nb=b.keys.filter(k=>k.id).length;
    b.keys.forEach((k,i)=>{ if (k.id) out.push({id:k.id, label:k.label, act:"bank", bi, n:i+1, on:cur===i && (b.kind!=="shift" || i>0), name:b.name, shift:b.kind==="shift",
      state:(b.keys[cur]||{}).label||"", single:b.kind==="shift" && nb===1, req:b.requires||"", reqOn:!b.requires || keyOn(d,b.requires)}); }); });
  if (!L) return out;
  out.push({id:L.layerKey.id, label:L.layerKey.label, act:"layer", on:lay==="shift", state:lay==="shift"?"Shift":"Normal", single:true});
  if (lay==="shift") L.setKeys.forEach((s,i)=>out.push({id:s.id, label:s.label, act:"set", n:i+1, on:st.kset[d.key]===i+1, name:s.name}));
  return out;
}
const ctrlById = id=>controls().find(c=>c.id===id);
const fnById = id=>fnKeys().find(f=>f.id===id);

/* ---------- plain-language names ---------- */
function tLabel(T){ const n = T.label || "unnamed "+kname(T.parentKind||T.kind).toLowerCase(); return T.cell!=null? n+" · "+T.cellLabel : n; }
function tName(t){
  if (!t) return "invalid target";
  if (t.gone) return t.posText? "invalid target ("+t.posText+" is not in this project)" : "invalid target (widget deleted)";
  let n = t.name || t.label || "unnamed "+kname(t.type).toLowerCase();
  if (t.cell!=null) n += " · "+((allT[t.id+"."+t.cell]||{}).cellLabel ?? "cell "+(t.cell+1));
  else if (cellsOf[t.id]) n += " (whole widget)";
  return n;
}
function msgText(c){
  if (c.type==="key") return "Keys (any note)";
  if (c.noNum) return "No numbers yet";
  if (c.num==null) return (c.kind==="cc"?"CC":"Note")+" number not known yet";
  let s = c.kind==="cc"? "CC "+c.num : "Note "+noteName(c.num);
  if (c.ch!==1) s+=" · channel "+c.ch;
  if (c.layer==="shift") s = "Shift held + "+s+"";
  if (c.bit) s += " · "+setName(Math.log2(c.bit)+1)+" (Loopy flag #"+qOf(c)+")";
  return s;
}
function maskText(m){const L=DEVICES.find(d=>d.layers).layers, out=[]; for(let i=0;i<4;i++) if(m&(1<<i)) out.push(L.setKeys[i].label); return out.join("+");}
function trigText(b){
  let s = b.trig.replace(/^[a-z]:/,"").replace(/#.*$/,"");
  const by = s.match(/../g)||[], st0=parseInt(by[0]||"0",16), num=parseInt(by[1]||"0",16), val=by[2]!=null?parseInt(by[2],16):null;
  const g = GEST[b.msg.gesture]||b.msg.gesture;
  const typ = (st0>>4)===0xB ? "CC "+num+(val!=null&&g!=="Turn"?", value "+val:"") : "Note On "+noteName(num)+(val!=null&&g!=="Turn"?", velocity "+val:"");
  const m=maskOf(b);
  return g+(g==="Turn"?" (whole range)":"")+": "+(b.layer==="shift"?"Shift + ":"")+typ+((st0&15)?" · channel "+((st0&15)+1):"")+(m?" · encoder set "+maskText(m):"");
}

/* ---------- reading the file ---------- */
function matches(b,c){
  if (c.noNum) return false;                                 // a state without numbers matches nothing
  if (b.device!==dev().key || b.msg.type!==c.kind || b.msg.num!==c.num || b.msg.ch!==c.ch) return false;
  if ((b.layer||"")!==(c.layer||"")) return false;
  if (c.bit){const m=maskOf(b); return !m || !!(m&c.bit);}
  return true;
}
const ctrlBinds = c=>binds.filter(b=>matches(b,c) && (!b.glob || isViewed(b)));   // a global profile's rows count only while it is viewed (ticked or edited)
const targetsOf = b=>b.actions.flatMap(a=>a.targets);
const keysOfT = t=>t.cell!=null? [t.id+"."+t.cell] : (cellsOf[t.id]||[String(t.id)]);
/* mine = the edited profile's rows (what Map / Remove change); viewed = rows of every viewed profile (edited included); others = viewed, not edited;
   nProf = how many viewed profiles map this control (2 or more: the photo draws a count badge instead of a name) */
function ctrlState(c){
  if (c.noNum) return {s:"nonum", all:[], mine:[], viewed:[], others:[], nProf:0, warn:[]};   // no numbers yet: not mapped, no warning
  const all = ctrlBinds(c), cur = curProf(), mine = all.filter(b=>b.prof===cur), viewed = all.filter(isViewed), others = viewed.filter(b=>b.prof!==cur);
  let s = "un";
  if (viewed.length){
    const ts = viewed.flatMap(targetsOf);
    if (ts.some(t=>t.gone)) s="gone";
    else if (!ts.length || ts.some(t=>t.page===page().sid || t.page==null)) s="map";
    else s="far";
  } else if (all.length) s="other";
  return {s, all, mine, viewed, others, nProf:new Set(viewed.map(b=>b.prof)).size, warn: conflictsBy(viewed)};
}
function conflicts(list){
  const seen={}, out=[];
  list.forEach(b=>{if(seen[b.trig]) out.push(trigText(b)+" is mapped twice in profile "+profName(b)+". Loopy runs both actions."); seen[b.trig]=1;});
  return out;
}
const conflictsBy = list=>[...new Set(list.map(b=>b.prof))].flatMap(p=>conflicts(list.filter(b=>b.prof===p)));   // a trigger twice in ONE profile (not once in each)
const viewProf = devKey=>st.prof[devKey] ?? profilesOf(devKey)[0];
const widgetBinds = key=>{const T=allT[key]; return binds.filter(b=>(!b.glob || isViewed(b)) && targetsOf(b).some(t=>t.id===T.wid && (t.cell==null || t.cell===T.cell)));};
function widgetState(T){
  if (T.kind==="text") return {s:"text",all:[],mine:[],viewed:[],nProf:0,warn:[]};
  const all=widgetBinds(T.key), mine=all.filter(b=>b.prof===viewProf(b.device)), viewed=all.filter(isViewed);
  return {s: viewed.length?"map":(all.length?"other":"un"), all, mine, viewed, nProf:new Set(viewed.map(b=>b.device+"\u0000"+b.prof)).size, warn: conflictsBy(viewed.filter(b=>b.device===dev().key))};
}
function ctrlLabel(b){
  const pic = CM.pictures[b.device]; const c = pic && (pic.controls.find(c=>c.kind===b.msg.type && c.num===b.msg.num && c.ch===b.msg.ch) || bankCopyByMsg(b));
  const m=maskOf(b);
  return (b.layer==="shift"?"Shift + ":"")+(c?c.label:"control")+(m?" · set "+maskText(m):"")+" · "+(GEST[b.msg.gesture]||b.msg.gesture);
}
/* a mapping that sits on a message of a bank copy (offset or own number) of the open controller: that copy, for its name */
function bankCopyByMsg(b){
  const d=DEVICES.find(x=>x.key===b.device); if (!d || !d.banks.length) return null;
  for (const c of ((CM.pictures[d.key]||{controls:[]}).controls)){
    for (let bi=0; bi<d.banks.length; bi++){ const bk=d.banks[bi]; if (!bk.re.test(c.id)) continue;
      for (let k=1; k<bk.keys.length; k++){ const x=bankCopy(c,bk,bi,k); if (x.num!=null && x.kind===b.msg.type && x.num===b.msg.num && x.ch===b.msg.ch) return {...x, label:c.label+" · "+bk.name+" "+(bk.keys[k].label||"")}; } }
  }
  return null;
}
function partnersOfCtrl(id){const c=ctrlById(id); const out=new Set(); if(c) ctrlState(c).viewed.flatMap(targetsOf).filter(t=>!t.gone).forEach(t=>keysOfT(t).forEach(k=>out.add(k))); return out;}
function partnersOfWidget(key){const out=new Set(), T=allT[key]; if(!T) return out;
  controls().forEach(c=>{ if (ctrlState(c).viewed.some(b=>targetsOf(b).some(t=>t.id===T.wid && (t.cell==null||t.cell===T.cell)))) out.add(c.id); }); return out;}

/* ---------- groups ---------- */
const groupsOf = side=>side==="w"? st.groups.w : st.groups.c[dev().key];
const groupOf = (side,id)=>groupsOf(side).find(g=>g.ids.includes(id));
function makeGroups(){
  let n=0;
  ["c","w"].forEach(side=>{const ids=[...st.sel[side]]; if(ids.length<2) return;
    const gs=groupsOf(side); gs.forEach(g=>g.ids=g.ids.filter(i=>!ids.includes(i))); for(let i=gs.length-1;i>=0;i--) if(gs[i].ids.length<2) gs.splice(i,1);
    gs.push({name:(side==="c"?"Controls ":"Widgets ")+(gs.length+1), ids}); n++;});
  toast(n? "Grouped. Clicking any member now selects the whole group (Alt-click = one item)." : "Select 2 or more items on one side first.");
}
function ungroup(){
  let n=0; ["c","w"].forEach(side=>{const gs=groupsOf(side); for(let i=gs.length-1;i>=0;i--) if(gs[i].ids.some(id=>st.sel[side].has(id))){gs.splice(i,1); n++;}});
  toast(n? n+" group"+(n>1?"s":"")+" removed" : "No group in the selection");
}

/* ---------- page ⇄ profile ---------- */
/* page links: the file's, then what is staged in the editor (BASE), then this view's changes (st.pageProf: name, or null = unlink) */
const FILE_LINKS = Object.assign({}, CM.pageLinks||{});
const BASE_LINKS = (()=>{const b=Object.assign({}, FILE_LINKS), s=API? API.links() : {}; for (const k in s){ if (s[k]==null) delete b[k]; else b[k]=s[k]; } return b;})();
const linkTouched = new Set(), linkStaged = new Set();
function pageLink(sid){
  sid=String(sid);
  if (sid in st.pageProf) return st.pageProf[sid]==null? null : {prof:st.pageProf[sid], from:"new"};
  const f = BASE_LINKS[sid];
  return f? {prof:f, from: FILE_LINKS[sid]===f? "file" : "new"} : null;
}
function savePageLinks(){
  if (!API) return;
  const want = {};
  linkTouched.forEach(sid=>{ want[sid] = sid in st.pageProf? st.pageProf[sid] : (BASE_LINKS[sid]??null); });
  if (st.linksGone) Object.keys(BASE_LINKS).filter(sid=>!listed.has(sid)).forEach(sid=>{ want[sid]=null; });
  linkStaged.forEach(sid=>{ if (!(sid in want)) want[sid]=BASE_LINKS[sid]??null; });   // undone: back to what it was
  Object.keys(want).forEach(sid=>linkStaged.add(sid));
  const list = Object.entries(want).map(([scene, prof])=>({scene, prof, label: prof==null? pageName(+scene)+": link removed" : pageName(+scene)+" → profile "+prof}));
  API.stageLinks(list);
}
function applyPageLink(){
  const l = pageLink(page().sid);
  DEVICES.forEach(d=>{ if (isGlob(st.prof[d.key])) return;   // a shown global profile stays (page links are for project profiles)
  if (l && profilesOf(d.key).includes(l.prof)){st.prof[d.key]=l.prof; st.profWhy[d.key]="page link";} else if (st.profWhy[d.key]==="page link") st.profWhy[d.key]="kept (no link on this page)"; });
  return l;
}
const orphanLinks = ()=>st.linksGone? [] : Object.entries(BASE_LINKS).filter(([sid])=>!listed.has(sid));

/* ---------- top bars ---------- */
const NONUM_MSG = "No numbers yet in this state: give the controls their numbers first (select them, then type the numbers on the right).";
const mapSel = ()=>[...st.sel.c].filter(id=>{ const c=ctrlById(id); return c && !c.noNum; });   // the selected controls that have numbers
function canAuto(){const ids=mapSel(); return ids.length>0 && (st.sel.w.size>0 || ids.every(id=>{const c=ctrlById(id); return c&&(c.type==="knob"||c.type==="fader");}));}
function renderBars(){
  $("srcName").textContent = CM.source;
  $("pageTabs").innerHTML = CM.pages.map((p,i)=>{const l=pageLink(p.sid); return `<button class="${i===st.page?"on":""}" data-p="${i}" title="Page ${p.n}${l?" · switches to "+esc(l.prof):""}">${p.n} ${esc(p.name)}${l?" 🔗":""}</button>`;}).join("");
  $("devTabs").innerHTML = DEVICES.map((d,i)=>`<button class="${i===st.dev?"on":""}" data-d="${i}" ${d.parked?'title="Parked: not arrived yet"':""}>${esc(d.short)}${d.parked?" (parked)":""}</button>`).join("");
  const profs = profilesOf(dev().key), gl = GP.items.filter(g=>g.device===dev().key);
  const onG = isGlob(curProf());
  const opt = (v,t)=>`<option value="${esc(v)}" ${v===curProf()?"selected":""}>${esc(t)}</option>`;
  $("profSel").innerHTML = (profs.length? '<optgroup label="Project profiles">'+profs.map(p=>opt(p,p)).join("")+'</optgroup>' : "")
    + (gl.length? '<optgroup label="Global profiles">'+gl.map(g=>opt(GLOB_ICON+g.name, GLOB_ICON+g.name)).join("")+'</optgroup>' : "")
    + (!profs.length && !gl.length? "<option value=\"\">no profile for this controller</option>" : "")
    + (API && API.stageGlobal? '<option value="\u0001open">Open another file…</option>' : "");
  $("profSel").disabled = !profs.length && !gl.length && !(API && API.stageGlobal);
  renderProfOps(onG? curProf() : profs.length? curProf() : "");
  renderViewPanel();
  $("profWhy").textContent = st.profWhy[dev().key] ? "("+st.profWhy[dev().key]+")" : "";
  const l = pageLink(page().sid);
  $("pageProf").innerHTML = onG? "A global profile is edited: it is active on every page, so page links (they switch project profiles) do not apply." : l
    ? `🔗 Page ${page().n} switches to <b>${esc(l.prof)}</b> ${l.from==="new"?'<span class="chip new">new</span>':'<span class="chip">from file</span>'} <button id="ppClear">unlink</button>`
    : `Page ${page().n} has no profile link – Loopy keeps the last profile. ${profs.length?`<button id="ppSet" class="primary">🔗 Link page ${page().n} ⇄ ${esc(curProf())}</button>`:""}`;
  const pend = st.changes.filter(c=>c.status!=="applied");
  const nOut = outList().length, nAll = pend.length+nOut;
  $("chg").innerHTML = nAll? `${nAll} change${nAll===1?"":"s"} not applied yet` : !st.changes.length? (shapesDirtyAny()? "shape changes not applied yet" : "no changes") : `${st.changes.length} applied`;
  $("undoBtn").disabled = !pend.length && !canUndoShapes(); $("applyBtn").disabled = !pend.length && !shapesDirtyAny() && !nOut;
  $("layoutBtn").textContent = st.stack? "⇅ Stacked" : "⇄ Side by side";
  $("work").classList.toggle("stack", st.stack);
  document.body.classList.toggle("t-map", st.tool==="map"); document.body.classList.toggle("armed", !!st.arm);
  document.querySelectorAll("#toolBtns button").forEach(b=>b.classList.toggle("on",b.dataset.tool===st.tool));
  const pr=$("prompt"), a=st.arm;
  $("pagePane").classList.remove("waiting"); $("ctrlPane").classList.remove("waiting");
  if (a){
    pr.classList.add("on");
    const first = a.ids.size>1? a.ids.size+" "+(a.side==="c"?"controls":"widgets") : (a.side==="c"? (ctrlById([...a.ids][0])||{label:"?"}).label : tLabel(allT[[...a.ids][0]]));
    $("promptTxt").innerHTML=`→ Now click ${a.side==="c"? "a widget on the page" : "a control on the "+esc(dev().short)} for <u>${esc(first)}</u>`;
    $("promptSub").textContent= a.more.size? a.more.size+" picked · Shift-click adds more, then press Map" : "Shift-click to pick several, then press Map";
    $("promptGo").style.display= a.more.size?"":"none"; $("promptGo").textContent="Map "+a.more.size;
    $(a.side==="c"?"pagePane":"ctrlPane").classList.add("waiting");
  } else if (st.tool==="map" && !st.mode){
    pr.classList.add("on"); $("promptGo").style.display="none";
    $("promptTxt").textContent="Map: click a control or a widget to start."; $("promptSub").textContent="Then click its partner on the other side.";
  } else if (st.pick){
    pr.classList.add("on"); $("promptGo").style.display="none";
    $("promptTxt").textContent = st.pick.ctrl||st.pick.retarget? "→ Click a widget on the page (or search in the sidebar)" : "→ Click a control on the controller";
    $("promptSub").textContent = ""; $(st.pick.ctrl||st.pick.retarget?"pagePane":"ctrlPane").classList.add("waiting");
  } else pr.classList.remove("on");
  $("autoMapBtn").disabled = !canAuto(); $("autoMapBtn").classList.toggle("primary", canAuto());
  $("editBtn").classList.toggle("on", !!st.mode);
  $("fitBtn").classList.toggle("on", st.fit);
  $("cropBtn").classList.toggle("on", st.mode==="crop");
  document.querySelectorAll("[data-draw]").forEach(b=>b.classList.toggle("on",b.dataset.draw===st.draw));
  const L=dev().layers, DB=dev().banks;
  if (!L && DB.length) $("layerInfo").innerHTML = DB.map((b,i)=>esc(b.name)+" <b>"+esc((b.keys[effBank(dev(),i)]||{}).label||"")+"</b>").join(" · ")+` <span class="hint">– click the bank buttons on the photo</span>`;
  if (L && DB.length) $("layerInfo").innerHTML += " · "+DB.map((b,i)=>esc(b.name)+" <b>"+esc((b.keys[effBank(dev(),i)]||{}).label||"")+"</b>").join(" · ");
  if (L) $("layerInfo").innerHTML = `Layer <b>${st.layer[dev().key]==="shift"?"Shift":"Normal"}</b> · Encoders <b>${esc(setName(st.kset[dev().key]))}</b> <span class="hint">– click the teal function keys on the photo</span>`;
  { const li=$("layerInfo"); li.innerHTML = (L||DB.length)? '<span class="layer">'+li.innerHTML+'</span>' : ""; }   // the row is always there (empty), so the photo does not move when the first set is made
}

/* ---------- page panel ---------- */
function wsvg(T){
  const [,,w,h]=T.frame, k=T.kind, R='vector-effect="non-scaling-stroke"';
  if (k==="slider"){ const v=h>=w;
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${v?`<rect x="44" y="4" width="12" height="92" rx="5" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" ${R}/><rect x="18" y="52" width="64" height="14" rx="3" fill="currentColor" fill-opacity=".7"/>`
      :`<rect x="4" y="44" width="92" height="12" rx="5" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" ${R}/><rect x="56" y="18" width="12" height="64" rx="3" fill="currentColor" fill-opacity=".7"/>`}</svg>`;}
  if (k==="steppeddial"||k==="dial"||k==="knob")
    return `<svg viewBox="0 0 100 100"><circle cx="50" cy="52" r="38" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="3" ${R}/><line x1="50" y1="52" x2="72" y2="26" stroke="currentColor" stroke-width="3" ${R}/></svg>`;
  if (k==="xypad") return `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect x="2" y="2" width="96" height="96" rx="4" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="2" ${R}/><line x1="50" y1="4" x2="50" y2="96" stroke="currentColor" stroke-width="1" ${R}/><line x1="4" y1="50" x2="96" y2="50" stroke="currentColor" stroke-width="1" ${R}/><circle cx="62" cy="38" r="6" fill="currentColor"/></svg>`;
  if (k==="text") return "";
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect x="3" y="3" width="94" height="94" rx="${k==="track"?10:14}" fill="currentColor" fill-opacity="${k==="track"?.18:.25}" stroke="currentColor" stroke-width="2.5" ${R}/></svg>`;
}
function renderPage(){
  const p = page(), boxEl = $("pagePane");
  const availW = boxEl.clientWidth-28, availH = Math.max(160, boxEl.clientHeight-90);
  const cell = Math.max(14, Math.min(availW/p.cols, availH/p.rows));
  const el = $("page"); el.style.width=(cell*p.cols)+"px"; el.style.height=(cell*p.rows)+"px";
  const linked = st.sel.c.size===1 && !st.sel.w.size ? partnersOfCtrl([...st.sel.c][0]) : null;
  const autoW = {}; (st.auto||[]).forEach((pr,i)=>autoW[pr.w]=i+1);
  let html="", nMap=0, nUn=0;
  p.items.filter(it=>cellsOf[it.id]&&it.frame).forEach(it=>{const [x,y,w,h]=it.frame;
    html+=`<div class="wgrid" style="left:${x*cell-2}px;top:${y*cell-2}px;width:${w*cell+2}px;height:${h*cell+2}px"><span>${esc(it.label||"unnamed "+kname(it.kind).toLowerCase())}</span></div>`;});
  pageTargets(p).forEach(T=>{
    const ws = widgetState(T), [x,y,w,h]=T.frame;
    if (ws.s==="map") nMap++; else if (ws.s!=="text") nUn++;
    const cls = ["w","st-"+ws.s, T.kind==="text"?"text":"", T.cell!=null?"cell":""];
    if (linked && linked.has(T.key)) cls.push("lnk");
    if (st.sel.w.has(T.key)) cls.push("msel");
    if (st.arm && ((st.arm.side==="w"&&st.arm.ids.has(T.key))||(st.arm.side==="c"&&st.arm.more.has(T.key)))) cls.push("armed");
    const lb = T.cell!=null? T.cellLabel : (T.label||"unnamed");
    html += `<div class="${cls.join(" ")}" data-w="${T.key}" style="left:${x*cell}px;top:${y*cell}px;width:${w*cell-2}px;height:${h*cell-2}px" title="${esc(tLabel(T))} · ${esc(kname(T.kind))}">
      ${wsvg(T)}<span class="cb" style="background:${esc(T.color||"#555")}"></span><span class="lb">${esc(lb)}</span><span class="k">${KIND_ICON[T.kind]||""}</span>${ws.warn.length?'<span class="dot"></span>':""}${ws.nProf>1?`<span class="mcount" title="Mapped from ${ws.nProf} viewed profiles">${ws.nProf}</span>`:""}${autoW[T.key]?`<span class="badge">${autoW[T.key]}</span>`:""}${groupOf("w",T.key)?'<span class="gmark">⛓</span>':""}</div>`;
  });
  el.innerHTML = html;
  $("pageTitle").textContent = "Page "+p.n+" "+p.name;
  $("pageStats").textContent = `${nMap} mapped · ${nUn} not mapped (grid cells and slices count one each)`;
}

/* ---------- controller panel ---------- */
const isHidden = sid=>!!(st.hidden[dev().key] && st.hidden[dev().key].has(sid));   // deleted: kept in the view file under "hidden", the control stays
const shapeType = sid=>{const s=st.shapes[dev().key][sid]; return (s&&s.type)||"button";};
function renderCtrl(){
  const d = dev(), bx=$("ctrlBox"), inner=$("inner"), cr=st.crop[d.key];
  $("devTitle").textContent = d.short;
  $("img").src = d.upload || (IMG+d.img);
  $("img").style.opacity = $("opa").value/100;
  const pane=$("ctrlPane"); const availW=pane.clientWidth-28, availH=Math.max(140,pane.clientHeight-170);
  const ar = d.ar*(cr.w/cr.h);
  let W=availW, H=W/ar; if (H>availH){H=availH; W=H*ar;}
  bx.style.width=W+"px"; bx.style.height=H+"px";
  const fullW=W*100/cr.w, fullH=H*100/cr.h;
  inner.style.width=fullW+"px"; inner.style.height=fullH+"px";
  inner.style.left=(-cr.x/100*fullW)+"px"; inner.style.top=(-cr.y/100*fullH)+"px";
  inner.querySelectorAll(".s,.grp,.h,.body,.tbox,.th,#cropRect,#drawRect").forEach(e=>e.remove());
  const bd=document.createElement("div"); bd.className="body"; Object.assign(bd.style,{left:"0",top:"0",width:"100%",height:"100%"}); inner.appendChild(bd);
  const S = st.shapes[d.key];
  const linked = st.sel.w.size===1 && !st.sel.c.size ? partnersOfWidget([...st.sel.w][0]) : null;
  const autoC = {}; (st.auto||[]).forEach((pr,i)=>autoC[pr.c]=i+1);
  $("ctrlHint").innerHTML = d.parked? '<div class="note">MPD232 is parked until it arrives. Its 4 pad banks / 3 knob banks will use the same function-key system (BANK buttons).</div>'
    : st.mode==="crop"?"Drag a box over the part of the photo you want to keep."
    : st.mode==="edit"? (st.draw?"Drag on the photo to draw a "+st.draw+". Then choose in the sidebar which control it is."
        : st.fit?"Drag the 2 corner squares of a group. All shapes in that group follow."
        : "Click / Shift-click / drag a box to select shapes. Drag a selected shape to move all selected · drag the white squares to scale (buttons and faders: width and height separately; encoders stay circles). Delete key = delete the selected shapes (Undo / Restore bring them back).")
    : "Hover shows the partner. Click = select (Shift adds, Alt = one item of a group) · drag on empty space = box select · Delete = remove the shape (mappings stay) · right-click = actions.";
  const add = (id,cls,html,title,sid)=>{const sh=S[sid]; if(!sh || isHidden(sid)) return; const e=document.createElement("div"); e.className="s "+shapeType(sid)+" "+cls; e.dataset.c=id;
    Object.assign(e.style,{left:sh.x+"%",top:sh.y+"%",width:sh.w+"%",height:sh.h+"%"}); e.innerHTML=html; e.title=title; inner.appendChild(e);};
  const gm = id=>groupOf("c",id)?'<span class="gmark">⛓</span>':"";
  const NP = activeNumPrev();
  const FK=new Map(fnKeys().map(f=>[f.id,f]));
  controls().forEach(c=>{
    const cs=ctrlState(c), cls=["st-"+cs.s], fk=FK.get(c.id);
    if (fk){ cls.push("fnb"); if (fk.on) cls.push("fnon"); }
    let np=""; const bc=NP&&baseCtrl(c), pv=NP&&(NP[c.id]&&NP[c.id].own? NP[c.id] : (bc&&NP[bc.id]&&!NP[bc.id].own? NP[bc.id] : null));
    if (pv){ cls.push("hasnew"); const shown = pv.bad? "!" : pv.own? String(pv.num) : String(pv.num+((c.num!=null&&bc.num!=null)? c.num-bc.num : 0));
      np=`<span class="newnum${pv.bad?" bad":""}" title="${esc(pv.bad? pv.bad : "new number after Apply")}">${esc(shown)}</span>`; }
    if (linked && linked.has(c.id)) cls.push("lnk");
    if (st.sel.c.has(c.id)) cls.push("msel");
    if (st.arm && ((st.arm.side==="c"&&st.arm.ids.has(c.id))||(st.arm.side==="w"&&st.arm.more.has(c.id)))) cls.push("armed");
    /* one viewed profile maps it: its target is drawn. Several: no names on top of each other, one count badge (the list is in the side panel) */
    const multi = cs.nProf>1, t = !multi && cs.viewed.length? shortTarget(cs.viewed) : "";
    if (multi) cls.push("multi");
    const vl = cs.viewed.map(b=>"\n"+profName(b)+": "+viewUseText(b)).join("");
    add(c.id, cls.join(" "), (fk? fnHtml(fk) : "")+`<span class="tag">${esc(t)}</span>`+(cs.warn.length?'<span class="dot"></span>':"")+(autoC[c.id]?`<span class="badge">${autoC[c.id]}</span>`:"")+gm(c.id)+np+(multi?`<span class="mcount" title="Mapped in ${cs.nProf} viewed profiles">${cs.nProf}</span>`:""),
      c.label+" – "+msgText(c)+vl+(fk? "\n"+fnTitle(fk) : ""), c.shape||c.id);
  });
  st.nomap[d.key].filter(n=>!isKeyId(n.id)).forEach(n=>add(n.id,"st-nomap"+(st.sel.c.has(n.id)?" msel":""),"",n.label+" – can't be mapped (click for why)",n.id));
  fnKeys().filter(f=>!FK.has(f.id) || !ctrlById(f.id)).forEach(f=>add(f.id,"st-fn"+(f.on?" fnon":"")+(st.sel.c.has(f.id)?" msel":""),fnHtml(f),fnTitle(f)+" – can't be mapped",f.id));
  Object.keys(S).filter(id=>S[id].custom).forEach(id=>add(id,"st-newshape"+(st.sel.c.has(id)?" msel":""),'<span class="tag">?</span>',"New shape – choose its control in the sidebar",id));
  if (st.mode==="edit" && st.fit) drawGroups(S);
  if (st.mode==="edit" && !st.fit && st.sel.c.size) drawTBox(S);
  { const nh=st.hidden[d.key].size, rb=$("restoreBtn"); rb.textContent="Restore deleted shapes ("+nh+")"; rb.disabled=!nh; }
  if (st.setEd && st.setEd.btns) inner.querySelectorAll(".s").forEach(e=>{ const n=st.setEd.btns.indexOf(shapeId(e.dataset.c)); if (n>=0){ e.classList.add("setbtn"); e.dataset.n=n+1; } });
  document.body.classList.toggle("nolabels", !$("lblChk").checked);
  document.body.classList.toggle("nowarn", !$("warnChk").checked);
  document.body.classList.toggle("m-edit", !!st.mode);
  document.body.classList.toggle("m-crop", st.mode==="crop");
  document.body.classList.toggle("drawing", !!st.draw);
}
function shortTarget(list){
  const t = list.flatMap(targetsOf)[0];
  if (!t) return "⚙ "+list[0].actions[0].id;
  if (t.gone) return "✕ invalid";
  return (t.page===page().sid||t.page==null?"":"↗ ")+tName(t).replace(" (whole widget)","").slice(0,10);
}
function selShapeIds(){return [...new Set([...st.sel.c].map(shapeId))].filter(sid=>st.shapes[dev().key][sid] && !isHidden(sid));}
/* encoders are circles: width = height in photo pixels. Percent of the photo -> h% = w% * imgW / imgH. */
const pxAr = ()=>dev().pxAr||1;
function circle(o, cx, cy, wPct){ const w=Math.max(0.3,wPct), h=w*pxAr(); return {...o, x:cx-w/2, y:cy-h/2, w, h}; }
function squareUp(o){ const wpx=o.w, hpx=o.h/pxAr(), w=Math.max(wpx,hpx); return circle(o, o.x+o.w/2, o.y+o.h/2, w); }
/* scale one shape inside a box (b -> nb). Encoders: one factor (the larger one, or the dragged axis), around their own centre. */
function scaled(o, b, nb, axes){
  const sx=(nb.x2-nb.x1)/(b.x2-b.x1), sy=(nb.y2-nb.y1)/(b.y2-b.y1);
  const n={...o, x:nb.x1+(o.x-b.x1)*sx, y:nb.y1+(o.y-b.y1)*sy, w:o.w*sx, h:o.h*sy};
  if (o.type!=="encoder") return n;
  const f = axes==="x"? sx : axes==="y"? sy : Math.max(sx,sy);
  return circle(o, n.x+n.w/2, n.y+n.h/2, o.w*f);
}
function bboxOf(S,ids){const b={x1:1e9,y1:1e9,x2:-1e9,y2:-1e9}; ids.forEach(id=>{const s=S[id]; b.x1=Math.min(b.x1,s.x); b.y1=Math.min(b.y1,s.y); b.x2=Math.max(b.x2,s.x+s.w); b.y2=Math.max(b.y2,s.y+s.h);}); return b;}
function drawTBox(S){
  const ids=selShapeIds(); if(!ids.length) return; const b=bboxOf(S,ids), inner=$("inner");
  const t=document.createElement("div"); t.className="tbox"; Object.assign(t.style,{left:b.x1+"%",top:b.y1+"%",width:(b.x2-b.x1)+"%",height:(b.y2-b.y1)+"%"}); inner.appendChild(t);
  const xs={w:b.x1,c:(b.x1+b.x2)/2,e:b.x2}, ys={n:b.y1,m:(b.y1+b.y2)/2,s:b.y2};
  [["nw","w","n"],["n","c","n"],["ne","e","n"],["e","e","m"],["se","e","s"],["s","c","s"],["sw","w","s"],["w","w","m"]].forEach(([dir,hx,hy])=>{
    const h=document.createElement("div"); h.className="th"; h.dataset.th=dir; h.style.cursor=dir+"-resize";
    Object.assign(h.style,{left:`calc(${xs[hx]}% - 6px)`,top:`calc(${ys[hy]}% - 6px)`}); inner.appendChild(h);});
}
function groupBoxes(S){
  const G={}; const put=(k,id)=>{const s=S[id]; if(!s || isHidden(id)) return; const g=G[k]||(G[k]={x1:1e9,y1:1e9,x2:-1e9,y2:-1e9,ids:[]}); if(g.ids.includes(id)) return;
    g.x1=Math.min(g.x1,s.x); g.y1=Math.min(g.y1,s.y); g.x2=Math.max(g.x2,s.x+s.w); g.y2=Math.max(g.y2,s.y+s.h); g.ids.push(id);};
  for (const id in S) if (S[id].grp) put(S[id].grp,id);
  st.groups.c[dev().key].forEach(g=>g.ids.forEach(id=>put(g.name,shapeId(id))));
  return G;
}
function drawGroups(S){
  const G=groupBoxes(S), inner=$("inner");
  for (const k in G){const g=G[k];
    const b=document.createElement("div"); b.className="grp"; b.innerHTML=`<span>${esc(k)}</span>`; Object.assign(b.style,{left:g.x1+"%",top:g.y1+"%",width:(g.x2-g.x1)+"%",height:(g.y2-g.y1)+"%"}); inner.appendChild(b);
    [["a",g.x1,g.y1],["b",g.x2,g.y2]].forEach(([w,x,y])=>{const h=document.createElement("div"); h.className="h"; h.dataset.g=k; h.dataset.corner=w;
      Object.assign(h.style,{left:`calc(${x}% - 6px)`,top:`calc(${y}% - 6px)`}); inner.appendChild(h);});
  }
}

/* ---------- sidebar ---------- */
function statusChip(b){const ch=st.changes.find(c=>c.b===b||c.nw===b); return ch? `<span class="chip ${ch.status}">${{new:"not applied yet",saved:"not applied yet",applied:"applied"}[ch.status]}</span>`+notWritten(b):notWritten(b);}
function actionCard(b, a, opts={}){
  const ts=a.targets||[], bi=binds.indexOf(b);
  if (st.edit && st.edit.b===b) return editCard(b,a);
  const tt = ts.length? ts.map(t=>t.gone? `<span class="bad">invalid target</span> <span class="m">${t.posText? esc(t.posText)+" is not in this project – re-map or remove this" : "the widget was deleted – remove or re-map this"}</span>`
      : `${esc(tName(t))} <span class="m">${t.type?esc(kname(t.type))+" · ":""}${t.page==null?"not on a page":esc(pageName(t.page))}</span>`).join("<br>")
    : (b.glob? '<span class="m">'+esc(a.subj||"")+' · the editor cannot change this kind of action: it stays as it is</span>' : '<span class="m">acts on the whole project (no widget)</span>');
  const ro = !!(a._g && a._g.ro);
  const words = API.words ? API.words(a) : "";   // the line a folded action shows in the Actions tab; the settings it covers get no raw chip
  const params = Object.entries(a.params||{}).filter(([k])=>k!=="Widget Action"&&k!=="Context"&&!(words&&/^(Type|Action|Parameter|Constant|List|Message|Ramp (Duration|Unit))$/.test(k))).map(([k,v])=>`<span class="chip">${esc(k)}: ${esc(typeof v==="object"?"…":v)}</span>`).join("");
  const acts = (ro? '<span class="chip" title="The editor cannot change this kind of action. It can be removed.">read-only</span>' : (opts.noEdit?"":`<button data-edit="${bi}" title="Edit this mapping">✎ Edit</button>`))
    +(opts.move? moveBtn(b,bi) : "")+`<button class="danger" data-del="${bi}" title="Remove this mapping">✕ Remove</button>`;
  const below = !!(opts.move || ro);                  // narrow side panel: the buttons get their own line under the text
  return `<div class="card ${ts.some(t=>t.gone)?"gone":""} ${b.isNew?"new":""}">
    ${below? "" : `<div class="acts">${acts}</div>`}
    <div class="t" title="${esc(words?a.id+" "+JSON.stringify(a.params||{}):"")}">${words? esc(words) : esc(a.id)+(a.wa?` · ${esc(a.wa)}`:"")}</div>
    <div>${tt}</div>${params?`<div style="margin-top:3px">${params}</div>`:""}
    <div class="m">${esc(opts.from||"")} ${statusChip(b)}</div>${below? `<div class="acts below">${acts}</div>` : ""}</div>`;
}
/* Move: the same control, gesture and target in the edited profile; the mapping in the viewed profile goes. Nothing is changed in the other fields (range, speed). */
const editedName = ()=>isGlob(curProf())? curProf().slice(GLOB_ICON.length) : curProf();
function moveWhyNot(b){
  const cur=curProf(), a=b.actions[0], t=(a.targets||[])[0];
  if (b.prof===cur) return "It is already in the edited profile.";
  if (b.ro || a.id!=="Trigger Widget" || !t || t.gone || t.id==null) return "Only a mapping to a widget can be moved.";
  if (b.device!==dev().key) return "Show that controller first.";
  if (!controls().some(c=>matches(b,c))) return "Show its layer or bank first.";
  const T=allT[t.cell!=null? t.id+"."+t.cell : String(t.id)];
  if (!T || (cellsOf[t.id] && t.cell==null)) return "Only a mapping to one widget or one cell can be moved.";
  if (isGlob(cur)){ const w=globWhyNot(T); if (w) return w; }
  return "";
}
const moveBtn = (b,bi)=>{ const why=moveWhyNot(b); return `<button data-move="${bi}" ${why?"disabled":""} title="${esc(why||"Move this mapping to the edited profile")}">⇥ Move to ${esc(editedName())}</button>`; };
function moveMap(b){
  const why=moveWhyNot(b); if (why) return toast(why);
  const a=b.actions[0], t=a.targets[0], c=controls().find(x=>matches(b,x)), T=allT[t.cell!=null? t.id+"."+t.cell : String(t.id)];
  const nb=addMap(c, GEST[b.msg.gesture]||"Press", T, a.wa, true); if (!nb) return;
  removeMap(b, true);
  toast("Moved from “"+profName(b)+"” to “"+profName(nb)+"” · Undo steps back one by one");
}
function editCard(b,a){
  const range = b.msg.gesture==="turn / range";
  const gs = range? ["Turn"] : ["Press","Double press","Long press"], cur=GEST[b.msg.gesture];
  const t=(a.targets||[])[0], wt=t? widgetType(t.id) : null;
  const was = t && t.cell!=null? [] : a.id!=="Trigger Widget"? [] : (WIDGET_WA[wt] || (range? ["Value"] : ["Press","Release","Long Press","Hold","Double-Tap","Toggle"]));
  return `<div class="card new"><div class="t">Edit mapping</div>
   <div class="row"><label>Gesture</label><select id="edG">${gs.map(g=>`<option ${g===cur?"selected":""}>${g}</option>`).join("")}</select></div>
   <div class="row"><label>Target</label><span>${t?esc(tName(t)):esc(a.id)}</span> <button id="edT">Change…</button></div>
   ${was.length?`<div class="row"><label>Widget action</label><select id="edW">${was.map(w=>`<option ${w===a.wa?"selected":""}>${w}</option>`).join("")}</select></div>`:""}
   <div class="row"><button class="primary" id="edOk">Done</button><button id="edCancel">Cancel</button></div></div>`;
}
function emptySide(){
  const ol = orphanLinks();
  return `<h3>Nothing selected</h3>${globSide()}
   <p class="hint"><b>Click</b> a control or widget (Shift adds, Alt = one item out of a group). <b>Drag on empty space</b> = box select. Each side keeps its own selection, so you can select on the page and then on the controller.<br><b>Right-click</b> = Group, Automap, Remap, Map to…, Remove, Transform.<br><b>Map</b> ⇄ tool: click one side, then the other.</p>
   <h4>Page ⇄ profile</h4>
   <p class="hint">Loopy stores this in the project's <i>Internal</i> profile: “when page X opens → Switch Control Profile Y”. The editor can write it (one iPad check after the first build).</p>
   ${ol.length?`<div class="note">The file has ${ol.length} old link${ol.length>1?"s":""} for pages that no longer exist: ${ol.map(([,p])=>esc(p)).join(", ")}. They do nothing. <button id="cleanLinks">Remove them</button></div>`:""}
   <h4>Saving</h4><p class="hint"><b>Apply…</b> moves all changes of this page (mappings, shapes, numbers, banks, global profiles) into the editor's Changes list (same as <b>Apply to draft</b> in the top row). Nothing is written until you save (<b>Save project</b>, <b>Save new version</b> or <b>Save as new project</b>).</p>`;
}
function renderSide(){
  const sd=$("side"), tot=st.sel.c.size+st.sel.w.size;
  if (st.setEd && !st.mode && !st.pick) return renderSetEditor();
  if (st.auto) return renderAuto();
  if (st.pick) return renderPick();
  if (st.applyView) return renderApply();
  if (st.mode==="edit" && tot){
    const one=[...st.sel.c][0];
    if (tot===1 && st.shapes[dev().key][one] && st.shapes[dev().key][one].custom) return renderNewShapeSide(one);
    sd.innerHTML=`<h3>${st.sel.c.size} shape${st.sel.c.size===1?"":"s"} selected</h3><p class="hint">Drag a selected shape to move all of them. Drag the white squares to scale. Ellipses (encoders) can be stretched.</p>
     <div class="row"><label>Shape type</label><select id="shType"><option value="">–</option><option value="button">Button (rectangle)</option><option value="encoder">Encoder (ellipse)</option><option value="fader">Fader</option></select></div>
     <div class="acts2"><button data-cm="group">⛓ Group</button><button data-cm="ungroup">Ungroup</button></div>`;
    return;
  }
  if (tot===0){ sd.innerHTML = emptySide(); return; }
  if (tot===1){
    if (st.sel.w.size) return renderWidgetSide([...st.sel.w][0]);
    const id=[...st.sel.c][0];
    if (st.nomap[dev().key].some(n=>n.id===id) && !isKeyId(id)) return renderNomapSide(id);
    if (fnById(id) && !ctrlById(id)) return renderFnSide(id);
    if (st.shapes[dev().key][id] && st.shapes[dev().key][id].custom) return renderNewShapeSide(id);
    if (ctrlById(id)) return renderCtrlSide(id);
  }
  return renderMulti();
}
function selActions(){
  const anyGroup = ["c","w"].some(s=>[...st.sel[s]].some(id=>groupOf(s,id)));
  return `<div class="acts2">
   <button data-cm="auto" ${canAuto()?"":"disabled"} title="Map selected controls to selected widgets in order; keeps existing mappings">⚡ Automap</button>
   <button data-cm="remap" ${st.sel.c.size&&st.sel.w.size?"":"disabled"} title="First remove all mappings of the selected items, then map them to each other">↻ Remap</button>
   <button data-cm="mapto" title="Then click the partner on the other side">⇄ Map to…</button>
   <button data-cm="remove" class="danger" ${hasMappings()?"":"disabled"}>✕ Remove mappings</button>
   <button data-cm="group" ${st.sel.c.size>1||st.sel.w.size>1?"":"disabled"}>⛓ Group</button>
   <button data-cm="ungroup" ${anyGroup?"":"disabled"}>Ungroup</button>
   <button data-cm="transform" ${st.sel.c.size?"":"disabled"}>⤡ Transform shapes</button>
   <button data-cm="clear">Clear selection</button></div>`;
}
function renderCtrlSide(id){
  const c=ctrlById(id), cs=ctrlState(c), sd=$("side");
  const isRange = c.type==="knob"||c.type==="fader";
  const stateTxt={map:"mapped (this page / action)",far:"mapped – the widget is on another page",gone:"mapped to an invalid target (deleted widget)",un:"not mapped in "+editedName(),other:"not mapped in "+editedName()+" – mapped in another profile"}[cs.s];
  /* 1. the mappings come first, right under the heading: the edited profile per gesture, then every other viewed profile (the one place that says "also used elsewhere") */
  let h=`<h3>${esc(c.label)}</h3>`;
  const gestures = isRange? ["Turn"] : ["Press","Double press","Long press"];
  gestures.forEach(g=>{
    const list = cs.mine.filter(b=>(GEST[b.msg.gesture]||b.msg.gesture)===g);
    h+=`<h4>${g}</h4>`;
    list.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:trigText(b)})));
    if(!list.length) h+=`<div class="hint">nothing</div>`;
    h+=`<button class="assign" data-assign="${g}">＋ Assign ${g.toLowerCase()} → widget or action</button>`;
  });
  if (cs.others.length){
    h+=`<h4>Also mapped in other viewed profiles (${cs.others.length})</h4>`;
    cs.others.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:"profile "+profName(b)+" · "+(GEST[b.msg.gesture]||b.msg.gesture),noEdit:1,move:1})));
  }
  const far = cs.all.filter(b=>!isViewed(b));
  if (far.length){
    h+=`<details><summary>Also used in ${new Set(far.map(b=>b.prof)).size} other profile(s) (${far.length} mappings) – orange dotted. Tick the profile in View profiles to change it.</summary>`;
    far.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:"profile "+b.prof+" · "+(GEST[b.msg.gesture]||b.msg.gesture),noEdit:1})));
    h+="</details>";
  }
  cs.warn.forEach(w=>h+=`<div class="warnl">${esc(w)}</div>`);
  /* 2. facts about the control, its MIDI message, Shift / Bank */
  h+=`<div class="kv"><div>Sends</div><div>${esc(msgText(c))}</div><div>Kind</div><div>${esc(c.type)}</div><div>Edited profile</div><div>${esc(editedName())}</div><div>State</div><div>${esc(stateTxt)}</div>${groupOf("c",id)?`<div>Group</div><div>⛓ ${esc(groupOf("c",id).name)}</div>`:""}</div>`;
  h+=ownEditor(c);
  if (c.layer==="shift") h+=`<div class="note">Shift layer: Loopy stores this as the pad's trigger with the suffix #0001. It only fires while Shift is held on the controller.</div>`;
  if (isRange){
    const pu = cs.mine.flatMap(b=>b.actions).some(a=>a.params && a.params["Pick Up"]);
    const rb = cs.mine.find(b=>b.dev && b.actions.some(a=>a.id==="Trigger Widget" && ["Value","Y-Value"].includes(a.wa) || a.range));
    const ra = rb && rb.actions.find(a=>a.range) || rb && rb.actions[0];
    const rg = (ra&&ra.range)||[0,1];
    const rel = rb && /^r:/.test(rb.trig), sp = rb && ra && ra.params && ra.params["Relative Control Speed"];
    h+=`<h4>Range settings</h4>`;
    if (rb) h+=`<div class="row"><label>Output min / max</label><input type="number" id="rgLo" min="0" max="99" step="1" value="${Math.round(rg[0]*100)}"> <input type="number" id="rgHi" min="1" max="100" step="1" value="${Math.round(rg[1]*100)}"> % <button id="rgSet" data-b="${binds.indexOf(rb)}">Set</button> <button id="rgClr" data-b="${binds.indexOf(rb)}" ${ra.range?"":"disabled"}>Reset</button></div>`;
    else h+=`<div class="row"><label>Output min / max</label><span class="hint">only for a knob that moves a slider</span></div>`;
    h+= rel? `<div class="row"><label>Speed</label><input type="number" id="spV" min="0.1" max="10" step="0.05" value="${sp!=null?sp:1}"> <button id="spSet" data-b="${binds.indexOf(rb)}">Set</button> <span class="hint">relative knob · 1 = normal</span></div>`
            : `<div class="row"><label>Speed</label><span class="hint">only for a relative (endless) knob</span></div>`;
    h+=`<div class="row"><label>Pick up</label><input type="checkbox" ${pu?"checked":""} disabled> <span class="hint">${pu?"on in file":"off / not set"}</span></div>
     <div class="row"><label>Input start / end</label><input type="number" value="0" disabled> <input type="number" value="127" disabled></div>
     <div class="note">Output range and speed are written. Greyed out: Pick up and input range were not found in a real file (they probably only exist for absolute knobs).</div>`;
  }
  h+=numberEditor(c);
  h+=setLaunch();
  h+=`<h4>Selection</h4>`+selActions();
  if (cs.mine.length) h+=`<details><summary>Technical (raw trigger)</summary><div class="hint">${cs.mine.map(b=>esc(b.trig)).join("<br>")}</div></details>`;
  sd.innerHTML=h;
}
/* ---------- MIDI numbers: edit + save (controllers\\<device>.json message, bank offsets in <device>_view.json) ---------- */
const baseCtrl = c=>((CM.pictures[dev().key]||{controls:[]}).controls).find(x=>x.id===(c.shape||c.id));
const bankIdxOf = id=>dev().banks.findIndex(b=>b.re.test(id));
function numberEditor(c){
  const b=baseCtrl(c); if (!b) return "";
  const bi=bankIdxOf(b.id), bk=bi>=0? dev().banks[bi] : null;
  let h=`<h4>MIDI message</h4><div class="numed" data-nid="${esc(b.id)}">
   <div class="row"><label>Type</label><select id="numType">${b.kind==="note"||b.kind==="cc"?"":`<option value="" selected>– (not set)</option>`}<option value="note" ${b.kind==="note"?"selected":""}>Note</option><option value="cc" ${b.kind==="cc"?"selected":""}>CC</option></select></div>
   <div class="row"><label>Number (0–127)</label><input type="number" id="numNum" min="0" max="127" step="1" value="${b.num==null?"":b.num}"> <span class="hint" id="numName"></span></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="numCh" min="1" max="16" step="1" value="${b.ch==null?"":b.ch}"></div>`;
  if (c.shape && c.shape!==c.id && !c.layer && !c.bit){ const sn=stateNames([c.id]); h+=`<div class="hint">${sn? `Changes “${esc(sn.plain)}”, not the shown “${esc(sn.shown)}” (its numbers are set above).` : "These fields change the plain control."}</div>`; }
  if (bk){
    h+=`<div class="hint" style="margin-top:6px">${esc(bk.name)}: number = plain number + offset (offset applies to every control of this bank)</div><table class="pairs">`
      +bk.keys.map((k,ki)=>`<tr><td>${esc(bk.name)} ${esc(k.label||"")}</td><td>${ki? (k.ownOnly? `<span class="hint">own numbers only</span>` : `+ <input type="number" data-bk="${bi}:${ki}" min="-127" max="127" step="1" value="${k.numOffset||0}" style="width:56px">`) : "plain"}</td><td>${ki&&k.ownOnly? "" : `= <b data-bkres="${ki}"></b>`}</td></tr>`).join("")+`</table>`;
  }
  h+=`<div id="numWarn"></div>`;
  if (st.numNote && st.numNote.id===b.id) h+=st.numNote.html;
  const fb=(FILE_NUM[dev().key]||{})[b.id], pend = fb && !(fb.type===b.kind && fb.number===b.num && fb.channel===b.ch);
  if (pend) h+=`<div class="note">Pending: the controller file still has ${esc(msgWords(fb.type,fb.number,fb.channel))}. It is written when you save in the editor (it applies to all projects).</div>`;
  h+=`<div class="row"><button class="primary" id="numApply">Apply</button><span class="hint">puts the change into the editor's changes · then Apply and save · it applies to all projects (the controller file)</span></div></div>`;
  setTimeout(numPreview,0);
  return h;
}
function numDraft(){
  const box=document.querySelector(".numed"); if (!box) return null;
  const b=(CM.pictures[dev().key]||{controls:[]}).controls.find(x=>x.id===box.dataset.nid); if (!b) return null;
  const num=$("numNum").value.trim(), ch=$("numCh").value.trim(), kind=$("numType").value;
  const offs={}; box.querySelectorAll("[data-bk]").forEach(i=>{offs[i.dataset.bk]=i.value.trim()===""?0:Number(i.value);});
  return {b, kind, num:/^\d+$/.test(num)?+num:null, ch:/^\d+$/.test(ch)?+ch:null, offs};
}
const msgKey = (k,n,ch)=>k+" "+n+" ch"+ch;
function msgWords(k,n,ch){ return (k==="cc"?"CC "+n:"Note "+noteName(n))+(ch!==1?" · channel "+ch:""); }
/* every plain control + its bank copies, with the draft values (over: id -> {kind,num,ch}) instead of the current ones.
   offsOver: {"bank:key": offset} of the bank being edited; bankMine: index of that bank (its controls count as "mine"), or -1 */
function numEntries(over, offsOver, bankMine, ownOver){
  const entries=[], d=dev();
  (CM.pictures[d.key]||{controls:[]}).controls.forEach(c=>{
    if (isKeyId(c.id) && c.num==null) return;                    // a Shift / Bank button without a MIDI number sends nothing the page maps
    const o=over[c.id], own=!!o, kind=own?o.kind:c.kind, num=own?o.num:c.num, ch=own?o.ch:c.ch, bx=bankIdxOf(c.id);
    if (bx<0){ if (num!=null && ch!=null && kind) entries.push({id:c.id,label:c.label,kind,num,ch,mine:own}); return; }
    d.banks[bx].keys.forEach((k,ki)=>{
      const isMine = Array.isArray(bankMine)? bankMine.includes(bx) : bx===bankMine;
      const off = ki===0? 0 : (isMine && offsOver && (bx+":"+ki) in offsOver? offsOver[bx+":"+ki] : (k.numOffset||0));
      let kd=kind, nu=num==null? null : num+off, cc=ki&&k.ch!=null?k.ch:ch, mineOwn=false;
      const ow = ki? (k.own||{})[c.id] : null;                   // an own message wins over the offset and the key's channel
      if (ki && k.ownOnly){ nu = ow&&ow.number!=null? ow.number : null; }      // only own numbers: no own number = no number yet (never the plain one)
      if (ow){ if (ow.type) kd=ow.type; if (ow.number!=null) nu=ow.number; if (ow.channel!=null) cc=ow.channel; }
      const dr = ki && ownOver && isMine && ki===effBank(d,bx)? ownOver[c.id] : null;   // the own message being typed for the shown key
      if (dr){ kd=dr.kind; nu=dr.num; cc=dr.ch; mineOwn=true; }
      if (nu==null || (ki && cc==null)) return;
      entries.push({id:c.id,label:c.label+(ki||d.banks[bx].keys.length>1?" · "+d.banks[bx].name+" "+(k.label||""):""),kind:kd,num:nu,ch:cc,mine:own||(isMine&&!ownOver)||mineOwn});});
  });
  return entries;
}
function dupLines(entries){
  const groups={}; entries.forEach(e=>(groups[msgKey(e.kind,e.num,e.ch)]=groups[msgKey(e.kind,e.num,e.ch)]||[]).push(e));
  return Object.values(groups).filter(g=>g.length>1 && g.some(e=>e.mine)).slice(0,6)
    .map(g=>`<div class="warnl">${esc(msgWords(g[0].kind,g[0].num,g[0].ch))} is used by ${g.length} controls: ${esc(g.slice(0,4).map(e=>e.label).join(", "))}${g.length>4?", …":""}. Loopy cannot tell them apart (warning only).</div>`);
}
function numPreview(){
  const d=numDraft(); if (!d) return;
  $("numName").textContent = d.kind==="note" && d.num!=null && d.num<=127? "= "+noteName(d.num) : "";
  const bi=bankIdxOf(d.b.id);
  document.querySelectorAll(".numed [data-bkres]").forEach(e=>{
    const off=e.dataset.bkres==="0"? 0 : (d.offs[bi+":"+e.dataset.bkres]||0);
    e.textContent = d.num==null? "?" : (d.num+off>=0&&d.num+off<=127? String(d.num+off) : "out of range ("+(d.num+off)+")");});
  const warn=dupLines(numEntries({[d.b.id]:{kind:d.kind,num:d.num,ch:d.ch}}, d.offs, bi));
  const same = d.kind===d.b.kind && d.num===d.b.num && d.ch===d.b.ch;
  $("numWarn").innerHTML = warn.join("")+(same? "" : oldMapNote([{b:d.b}]));
}
/* mappings in the open project that sit on a control's current number: they are not changed */
function oldMapNote(list){
  const n=list.reduce((a,it)=>a+(it.b.num==null?0:binds.filter(b=>b.device===dev().key && b.msg.type===it.b.kind && b.msg.num===it.b.num && b.msg.ch===it.b.ch).length),0);
  return n? `<div class="note">${n} mapping${n===1?"":"s"} in the open project use the old number${list.length>1?"s":""}${list.length===1?" ("+esc(msgWords(list[0].b.kind,list[0].b.num,list[0].b.ch))+")":""}. They are not changed and stay on the old number.</div>` : "";
}
/* the one place a number edit leaves this view: it becomes a pending change of the editor page (nothing is written here) */
function stageNums(items, offsets){   // items: [{b: plain control, kind, num, ch}]
  const d=dev(), fn=FILE_NUM[d.key]||{};
  const stage=items.map(it=>({id:it.b.id,label:it.b.label,type:it.kind,number:it.num,channel:it.ch,old:fn[it.b.id]||null}));
  const noteText=oldMapNote(items.filter(it=>it.b.kind!==it.kind||it.b.num!==it.num||it.b.ch!==it.ch));
  /* a device with banks stages its whole banks block (offsets, own numbers and Shift / Bank buttons are one pending change) */
  let nb=null;
  const pend=(API.numbers && API.numbers()[d.key]) || {}, strip=a=>a.map(b=>({...b, keys:b.keys.map(k=>{ const r={...k}; delete r.numOffset; return r; })})), struct=bankJson(d);
  const useBanks = !!pend.banks || JSON.stringify(strip(struct).map(b=>JSON.parse(teCanonJ(b))))!==JSON.stringify(strip(FILE_BANKS[d.key]||[]).map(b=>JSON.parse(teCanonJ(b))));
  if (offsets && d.banks.length && useBanks){ nb=struct; nb.forEach((b,bi)=>b.keys.forEach((k,ki)=>{ if (ki){ const v=offsets[bi][ki]; if (v!==0 || "numOffset" in k) k.numOffset=v; } })); }
  try { if (nb) API.stageNumbers(d.key, stage, null, null, nb, FILE_BANKS[d.key]||[]); else API.stageNumbers(d.key, stage, offsets, FILE_OFFS[d.key]||null); }
  catch(e){ return toast("Numbers NOT staged: "+e); }
  items.forEach(it=>{ it.b.kind=it.kind; it.b.num=it.num; it.b.ch=it.ch; });
  if (nb){ d.banks=nb.map(mkBank); st.bank[d.key]=d.banks.map((b,i)=>Math.min(st.bank[d.key][i]||0, b.keys.length-1)); }
  else if (offsets) d.banks.forEach((b,bi)=>b.keys.forEach((k,ki)=>{ if (ki) k.numOffset=offsets[bi][ki]; }));
  st.numNote = noteText? {id:items.length===1?items[0].b.id:"*", html:noteText} : null;
  toast(items.length+" control"+(items.length===1?"":"s")+" changed in the editor's changes · Apply, then save (applies to all projects)");
  renderAll();
}
function applyNumbers(){
  const d=numDraft(); if (!d) return;
  if (!API || !API.stageNumbers) return toast("This editor page cannot take number changes (reload the editor).");
  if (d.kind!=="note" && d.kind!=="cc") return toast("Choose Note or CC first.");
  if (d.num==null || d.num>127) return toast("Number must be 0–127.");
  if (d.ch==null || d.ch<1 || d.ch>16) return toast("Channel must be 1–16.");
  const banks=dev().banks; let offsets=null;
  if (banks.length){
    offsets=banks.map((b,bi)=>b.keys.map((k,ki)=>ki===0? 0 : ((bi+":"+ki) in d.offs? d.offs[bi+":"+ki] : (k.numOffset||0))));
    if (offsets.some(row=>row.some(v=>!Number.isInteger(v)||v<-127||v>127))) return toast("Bank offsets must be whole numbers from -127 to 127.");
  }
  stageNums([{b:d.b,kind:d.kind,num:d.num,ch:d.ch}], offsets);
}

/* ---------- several controls at once: set type / channel for all, fill numbers in order ---------- */
/* natural order = by id: pad_2 before pad_10 (text part first, then the number), never the click order */
function naturalCmp(a,b){
  const pa=/^(.*?)(\d+)$/.exec(String(a)), pb=/^(.*?)(\d+)$/.exec(String(b));
  if (pa && pb){ if (pa[1]!==pb[1]) return pa[1]<pb[1]?-1:1; return (+pa[2])-(+pb[2]); }
  return String(a)<String(b)?-1:String(a)>String(b)?1:0;
}
/* ORDER of the numbers: "click" = the order the controls were selected (a box select adds its controls in picture order),
   "pic" = left to right, top to bottom on the photo, "pad" = by control number (pad_2 before pad_10). */
const ORDERS = [["click","Click order"],["pic","As on the picture"],["pad","Control number"]];
const selHowOf = id=>(st.selHow.get(id)||"click");
function defaultOrder(){ const ids=[...st.sel.c]; return ids.length && ids.every(id=>selHowOf(id)==="box")? "pic" : "click"; }
const curOrder = ()=>st.orderPicked || defaultOrder();
/* ids sorted left to right, top to bottom by the shapes' positions. Rows: a shape belongs to the row of the one above it when its centre
   is within half a (median) shape height, so slightly uneven shapes still count as one row. Ids without a shape come last. */
function pictureSort(ids){
  const S=st.shapes[dev().key], pos=[], none=[];
  ids.forEach(id=>{ const s=S[shapeId(id)]; if (s && Number.isFinite(s.x+s.y+s.w+s.h)) pos.push({id,cx:s.x+s.w/2,cy:s.y+s.h/2,h:s.h}); else none.push(id); });
  if (!pos.length) return none;
  const hs=pos.map(p=>p.h).sort((a,b)=>a-b), tol=0.5*hs[hs.length>>1], rows=[];
  pos.sort((a,b)=>a.cy-b.cy).forEach(p=>{
    const r=rows[rows.length-1];
    if (r && Math.abs(p.cy-r.cy)<=tol){ r.items.push(p); r.cy=r.items.reduce((a,q)=>a+q.cy,0)/r.items.length; } else rows.push({cy:p.cy,items:[p]}); });
  return rows.flatMap(r=>r.items.sort((a,b)=>a.cx-b.cx).map(p=>p.id)).concat(none);
}
/* scope "plain": plain controls of the selection (bank / layer copies edit their plain control); scope "own": the bank copies themselves
   (their own message in the shown set). The scope is the user's choice; "own" is only offered while the selection holds bank copies. */
const ownCapable = ()=>[...st.sel.c].some(id=>{ const c=ctrlById(id); return c && c.bank && !c.layer && !c.bit; });
/* the default follows the shown state: a state other than the normal one -> its own numbers (typing never changes the normal set by accident). The user's choice holds for this selection only. */
const selSig = ()=>[...st.sel.c].sort().join("|");
const curScope = ()=>{ const s=(st.multiScope && st.multiScopeSel===selSig())? st.multiScope : (ownCapable()? "own" : "plain"); return s==="own" && ownCapable()? "own" : "plain"; };
/* real names of the shown state and of the normal one, from the first bank copy in the selection: {bank, plain, shown} */
function stateNames(ids){ for (const id of (ids||[...st.sel.c])){ const c=ctrlById(id); if (c && c.bank && !c.layer && !c.bit && c.bankIdx!=null){ const bk=dev().banks[c.bankIdx]; return {bank:bk.name, plain:bk.keys[0].label||"A", shown:bk.keys[c.bank].label||"?"}; } } return null; }
function multiTargets(order, scope){
  scope = scope || curScope();
  const seen=new Set(), out=[]; let skipped=0;
  [...st.sel.c].forEach(id=>{ const c=ctrlById(id); if (!c) return;
    if (scope==="own"){ if (!c.bank || c.layer || c.bit){ skipped++; return; } if (!seen.has(c.id)){ seen.add(c.id); out.push(c); } return; }
    const b=baseCtrl(c);
    if (!b || seen.has(b.id)) return; seen.add(b.id);
    if (b.type==="key" || b.type==="keys"){ skipped++; return; } out.push(b); });
  order = order || curOrder();
  if (order==="pad") out.sort((x,y)=>naturalCmp(x.id,y.id));
  else if (order==="pic"){ const by=new Map(out.map(b=>[b.id,b])); return {list:pictureSort(out.map(b=>b.id)).map(id=>by.get(id)), skipped}; }
  return {list:out, skipped};     // click order = the order of the selection
}
const multiKeyOf = list=>dev().key+"|"+list.map(b=>b.id).sort(naturalCmp).join(",");
/* the new numbers shown on the picture while typing (only while the multi editor shows this very selection) */
function activeNumPrev(){
  const np=st.numPrev; if (!np || st.mode || st.sel.w.size) return null;
  const {list}=multiTargets("pad"); if (list.length<2) return null;
  return np.key===multiKeyOf(list)? np.map : null;
}
/* what would be written: {rows:[{b,kind,num,ch,bad}], error, nothing} from the form values */
function multiPlan(form){
  const {list}=multiTargets(form.order), rows=[];
  const fill = form.start!=="", start = fill? Number(form.start) : null, down = form.dir==="down", step = Math.max(1,Math.floor(Number(form.step)||1));
  const chSet = form.ch!=="", ch = chSet? Number(form.ch) : null;
  let error="";
  if (fill && (!Number.isInteger(start) || start<0 || start>127)) error="First number must be a whole number from 0 to 127.";
  else if (chSet && (!Number.isInteger(ch) || ch<1 || ch>16)) error="Channel must be a whole number from 1 to 16.";
  list.forEach((b,i)=>{
    const kind = form.type || b.kind, num = fill? start+(down?-1:1)*step*i : b.num, c2 = chSet? ch : b.ch;
    let bad="";
    if (kind!=="note" && kind!=="cc") bad="choose Note or CC";
    else if (num==null) bad="no number (type a first number)";
    else if (num>127) bad="would be "+num+" (over 127)";
    else if (num<0) bad="would be "+num+" (under 0)";
    else if (c2==null) bad="no channel (type one)";
    rows.push({b,kind,num,ch:c2,bad});
  });
  const nothing = !form.type && !fill && !chSet;
  return {rows, error, nothing, fill};
}
function multiForm(){
  return {type:($("mnType")||{}).value||"", ch:(($("mnCh")||{}).value||"").trim(), start:(($("mnStart")||{}).value||"").trim(),
          dir:($("mnDir")||{}).value||"up", step:(($("mnStep")||{}).value||"1").trim(), order:($("mnOrder")||{}).value||curOrder()};
}
function multiEditor(){
  const all=multiTargets("pad").list; if (all.length<2) return "";
  // typed values belong to ONE selection: another selection starts empty, so a second Apply can't renumber it by accident
  const selKey=multiKeyOf(all);
  if (st.multiKey!==selKey){ st.multi=null; st.multiKey=selKey; st.orderPicked=null; st.numPrev=null; }
  const order=curOrder(), {list,skipped}=multiTargets(order);
  const keep=st.multi||{type:"",ch:"",start:"",dir:"up",step:"1"};
  const sel=(v,x)=>v===x?"selected":"";
  const scope=curScope(), canOwn=ownCapable();
  const sn=stateNames();
  const ownOnly = scope==="own" && list.some(c=>{ const k=c.bankIdx!=null && (dev().banks[c.bankIdx]||{keys:[]}).keys[c.bank]; return k && k.ownOnly; });
  const bankNote = scope==="own"? `<div class="hint">Own message for each control in “${esc(sn.shown)}”. ${skipped? skipped+" control(s) without a copy here skipped." : ""}</div>`
    : sn? `<div class="hint">Changes “${esc(sn.plain)}”, not the shown “${esc(sn.shown)}”.</div>` : "";
  const scopeRow = canOwn? `<div class="row"><label>Change</label><select id="mnScope"><option value="own" ${scope==="own"?"selected":""}>numbers of “${esc(sn.shown)}”</option><option value="plain" ${scope==="plain"?"selected":""}>numbers of “${esc(sn.plain)}”</option></select></div>` : "";
  return `<h4>MIDI message of ${list.length} controls</h4><div class="numed" id="multiEd">
   <div class="hint">Empty field = keep what each control has.${skipped&&scope==="plain"?" "+skipped+" keyboard key(s) skipped (no fixed number).":""}</div>
   ${scopeRow}<div class="row"><label>Order</label><select id="mnOrder">${ORDERS.map(([v,t])=>`<option value="${v}" ${sel(order,v)}>${t}</option>`).join("")}</select></div>
   <div class="hint" id="mnOrdHint"></div>
   <div class="row"><label>Type</label><select id="mnType"><option value="" ${sel(keep.type,"")}>keep</option><option value="note" ${sel(keep.type,"note")}>Note</option><option value="cc" ${sel(keep.type,"cc")}>CC</option></select></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="mnCh" min="1" max="16" step="1" value="${esc(keep.ch)}" placeholder="keep"></div>
   <div class="row"><label>First number</label><input type="number" id="mnStart" min="0" max="127" step="1" value="${esc(keep.start)}" placeholder="keep"> <span class="hint" id="mnName"></span></div>
   <div class="row"><label>Then</label><select id="mnDir"><option value="up" ${sel(keep.dir,"up")}>count up (+) ↑</option><option value="down" ${sel(keep.dir,"down")}>count down (−) ↓</option></select> step <input type="number" id="mnStep" min="1" max="127" step="1" value="${esc(keep.step)}" style="width:52px"></div>
   ${bankNote}<div id="mnPrev"></div><div id="numWarn"></div>
   ${st.numNote && st.numNote.id==="*"? st.numNote.html : ""}
   <div class="row"><button class="primary" id="mnApply">Apply to ${list.length} controls</button>${scope==="own"? `<button id="mnBack" title="Remove their own messages${ownOnly?"":": the set's shared offset applies again"}">${ownOnly?"Clear the numbers":"Back to shared offset"}</button>`:""}<span class="hint">puts the change into the editor's changes · then Apply and save (applies to all projects)</span></div></div>`;
}
function multiPreview(){
  if (!$("mnPrev")) return;
  const form=multiForm(); st.multi=form;
  const plan=multiPlan(form), n=plan.rows.length;
  if ($("mnOrdHint") && n) $("mnOrdHint").textContent = "Numbers go "+plan.rows[0].b.label+" first … "+plan.rows[n-1].b.label+" last"+(form.order==="click"?" (the order you selected them)":form.order==="pic"?" (left to right, top to bottom on the picture)":" (by control number)")+".";
  st.numPrev = plan.fill? {key:multiKeyOf(plan.rows.map(r=>r.b)), map:Object.fromEntries(plan.rows.map(r=>[r.b.id,{num:r.num,bad:r.bad,own:curScope()==="own"}]))} : null;
  renderCtrl();                                                          // the new numbers on the picture
  $("mnName").textContent = (form.type||"note")==="note" && form.start!=="" && /^\d+$/.test(form.start) && +form.start<=127? "= "+noteName(+form.start) : "";
  const bads=plan.rows.filter(r=>r.bad);
  const blank = bads.length && !plan.fill && bads.every(r=>r.num==null);     // a new state: nothing typed yet is not a mistake
  let h=`<table class="pairs">`+plan.rows.map(r=>{
    const was=r.b.num==null?"no number yet":(r.b.kind==="cc"?"CC "+r.b.num:"Note "+r.b.num)+" ch"+(r.b.ch==null?"?":r.b.ch);
    const now=blank&&r.bad? "…" : r.bad? `<span style="color:#ff8a8a">${esc(r.bad)}</span>` : (r.kind==="cc"?"CC "+r.num:"Note "+r.num+" ("+noteName(r.num)+")")+" ch"+r.ch;
    return `<tr><td>${esc(r.b.label)}</td><td>${esc(was)}</td><td>→ <b>${now}</b></td></tr>`;}).join("")+`</table>`;
  if (plan.error) h=`<div class="warnl">${esc(plan.error)}</div>`+h;
  if (blank) h=`<div class="hint">No numbers yet: type the first number.</div>`+h;
  else if (bads.length) h=`<div class="warnl">${bads.length} control${bads.length===1?"":"s"} cannot be set (marked red). Lower / raise the first number or change direction. Nothing is changed until this is fixed.</div>`+h;
  $("mnPrev").innerHTML=h;
  const ok=!plan.error && !bads.length && !plan.nothing;
  $("mnApply").disabled=!ok;
  const over={}; plan.rows.forEach(r=>{ if(!r.bad) over[curScope()==="own"? r.b.shape : r.b.id]={kind:r.kind,num:r.num,ch:r.ch}; });
  const own=curScope()==="own";
  $("numWarn").innerHTML = ok? (own? dupLines(numEntries({},null,[...new Set(plan.rows.map(r=>r.b.bankIdx))],over)) : dupLines(numEntries(over,null,-1))).join("") + oldMapNote(plan.rows.filter(r=>r.b.kind!==r.kind||r.b.num!==r.num||r.b.ch!==r.ch)) : "";
}
function applyMulti(back){
  if (!API || !API.stageNumbers) return toast("This editor page cannot take number changes (reload the editor).");
  if (back && curScope()==="own") return setOwnRows(multiTargets("pad").list.map(c=>({copy:c, back:true})));
  const plan=multiPlan(multiForm());
  if (plan.error) return toast(plan.error);
  if (plan.nothing) return toast("Set a type, a channel or a first number first.");
  const bad=plan.rows.find(r=>r.bad); if (bad) return toast(bad.b.label+": "+bad.bad+". Nothing changed.");
  st.multi=null; st.numPrev=null;                                         // applied: empty the fields, the numbers on the picture go
  if (curScope()==="own") return setOwnRows(plan.rows.map(r=>({copy:r.b, kind:r.kind, num:r.num, ch:r.ch})));
  stageNums(plan.rows.map(r=>({b:r.b,kind:r.kind,num:r.num,ch:r.ch})), null);
}
const setLaunch = ()=>`<h4>Shift / Bank button</h4><div class="acts2"><button data-set="newsel" title="This button switches the controller to another set of MIDI numbers">⇧ Make this a Shift / Bank button…</button></div>`;
function renderNomapSide(id){
  const n=st.nomap[dev().key].find(n=>n.id===id);
  $("side").innerHTML=`<h3>${esc(n.label)}</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped. ${esc(n.why)}</div>`+setLaunch();
}
function renderFnSide(id){
  const f=fnById(id);
  if (f.act==="bank"){ $("side").innerHTML=`<h3>${esc(f.name)} ${esc(f.label)} – bank button</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped: it sends no MIDI, it switches the controller itself.</div>
   <p>Selects <b>${esc(f.name.toLowerCase())} ${esc(f.label)}</b>. The same shapes on the photo then show that bank's own controls, each mapped separately. Bank A is the plain set; mappings made before banks existed are on bank A.</p>
   <div class="note">A bank copy is matched to a mapping by its MIDI number and channel. Bank copies share the shape, so they differ by the offset of the set or by an own number / channel for one control (set it on the control while this set is shown).</div>
   <div class="note">${esc(SET_NOTE)}</div>
   <div class="acts2"><button data-set="edit:${f.bi}">Change / rename…</button>${f.n>1&&(!f.shift||dev().banks[f.bi].keys.length>2)? `<button class="danger" data-set="rmk:${f.n-1}:${f.bi}">Remove this button…</button>`:""}<button class="danger" data-set="rmg:${f.bi}">Remove set…</button></div>`; return; }
  $("side").innerHTML=`<h3>${esc(f.label)} – function key</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped: the controller uses it itself.</div>
   <p>${f.act==="layer"? "Switches the controller to its <b>Shift layer</b>: 40 more pads, the 4 arrow buttons under the grid and the 5 scene buttons get their own mappings. Click it on the photo to toggle." :
     `Switches the 8 encoders to <b>${esc(setName(f.n))}</b> (printed “${esc(f.name.toUpperCase())}” under the button). Click it on the photo.`}</p>
   ${f.act==="set"?`<div class="note">Read from your R7 export: each bank is a suffix on the knob trigger (VOL #0002, SEND #0004, PAN #0006, DEVICE #0008). Banks are not bit flags. Shift + knob does nothing extra.</div>`:
   `<div class="note">Shift only changes what the pads and scene buttons do while it is held; it also switches the knobs to the bank you pick (VOL, SEND, PAN, DEVICE). Shift + knob does nothing extra.</div>`}
   <p class="hint">Other controllers use the same system: e.g. the MPD232's BANK buttons (4 pad banks, 3 knob/fader banks).</p>`;
}
function renderNewShapeSide(id){
  const opts = (CM.pictures[dev().key]||{controls:[]}).controls.map(c=>`<option value="${c.id}">${esc(c.label)} – ${esc(msgText(c))}</option>`).join("");
  $("side").innerHTML=`<h3>New shape</h3><p class="hint">Which control is under this shape?</p>
   <div class="row"><select id="nsSel" style="width:100%">${opts}</select></div>
   <div class="row"><button class="primary" id="nsUse" data-id="${id}">Use for this control</button></div>
   <h4>Or</h4><div class="row"><input id="nsLabel" placeholder="name, e.g. Octave −"><button id="nsNomap" data-id="${id}">Mark as can't-be-mapped</button></div>
   <div class="row"><button class="danger" id="nsDel" data-id="${id}">Delete shape</button></div>`+setLaunch();
}
function renderWidgetSide(key){
  const T=allT[key], ws=widgetState(T), sd=$("side");
  let h=`<h3>${esc(tLabel(T))}</h3><div class="kv"><div>Kind</div><div>${esc(kname(T.kind))}${T.cell!=null?" of "+esc(kname(T.parentKind)):""}</div><div>Page</div><div>${esc(T.page.n+" "+T.page.name)}</div>${groupOf("w",key)?`<div>Group</div><div>⛓ ${esc(groupOf("w",key).name)}</div>`:""}</div>`;
  if (T.cell!=null) h+=`<div class="note">Each ${T.kind==="slice"?"slice":"cell"} counts as its own target here. How Loopy stores a mapping to one cell is not known yet (your file only maps whole widgets) – probe.${T.kind==="slice"?" 8 slices = assumed.":""}</div>`;
  ws.warn.forEach(w=>h+=`<div class="warnl">${esc(w)}</div>`);
  h+=`<h4>On-screen actions</h4>`+((T.gestures||[]).length? T.gestures.map(g=>`<div class="card">${esc(g)}</div>`).join("") : '<div class="hint">none</div>');
  h+=`<h4>Controlled by (viewed profiles)${ws.nProf>1?" – "+ws.nProf+" profiles":""}</h4>`;
  ws.viewed.forEach(b=>b.actions.filter(a=>a.targets.some(t=>t.id===T.wid)).forEach(a=>h+=actionCard(b,a,{from:b.device.replace(" Control","").replace(" SLIDER/KNOB","")+" · "+ctrlLabel(b)+" · "+profName(b),move:b.prof!==viewProf(b.device)})));
  if(!ws.viewed.length) h+='<div class="hint">no control in a viewed profile</div>';
  h+=`<button class="assign" data-wassign="${esc(key)}">＋ Map a control to this ${T.cell!=null?"cell":"widget"}</button>`;
  const others=ws.all.filter(b=>!ws.viewed.includes(b));
  if (others.length){h+=`<details><summary>Mapped in other profiles (${others.length}) – orange dotted</summary>`;
    others.forEach(b=>b.actions.filter(a=>a.targets.some(t=>t.id===T.wid)).forEach(a=>h+=actionCard(b,a,{from:"profile "+b.prof+" · "+ctrlLabel(b),noEdit:1})));
    h+="</details>";}
  h+=`<h4>Selection</h4>`+selActions();
  sd.innerHTML=h;
}
function hasMappings(){return [...st.sel.c].some(id=>{const c=ctrlById(id); return c&&ctrlState(c).mine.some(b=>!b.ro);}) || [...st.sel.w].some(k=>allT[k]&&widgetState(allT[k]).mine.some(b=>b.device===dev().key && !b.ro));}
function renderMulti(){
  const cs=[...st.sel.c].map(id=>ctrlById(id)||{label:(fnById(id)||{}).label||id}), ws=[...st.sel.w].map(k=>allT[k]);
  let h=`<h3>${cs.length} control${cs.length===1?"":"s"} · ${ws.length} widget${ws.length===1?"":"s"} selected</h3>`;
  if (cs.length && ws.length) h+=`<p class="hint"><b>Automap</b> adds pairs in order (left→right, top→bottom) and keeps old mappings. <b>Remap</b> first removes every mapping of the selected items. Both show a numbered preview.</p>`;
  else if (cs.length) h+=`<p class="hint">Now select widgets on the page (click or drag a box) – this selection stays. Knobs/faders alone: Automap → the first unmapped dials/sliders on this page.</p>`;
  else h+=`<p class="hint">Now select controls on the controller (click or drag a box) – this selection stays.</p>`;
  if (!ws.length && !st.mode){ const me=multiEditor(); if (me){ h+=me; setTimeout(multiPreview,0); } }
  { const gw=[...st.sel.c].map(id=>ctrlById(id)).filter(c=>c && viewUses(c).length); if (gw.length) h+=`<div class="note">${gw.length} of the selected controls are also used by a viewed profile (${esc([...new Set(gw.flatMap(c=>profNamesOf(viewUses(c))))].join(", "))}). Mapping is still allowed.</div>`; }
  h+=selActions();
  if (cs.length) h+=`<h4>Controls</h4><div class="hint">${cs.map(c=>esc(c.label)).join(", ")}</div>`;
  if (ws.length) h+=`<h4>Widgets</h4><div class="hint">${ws.map(w=>esc(tLabel(w))).join(", ")}</div>`;
  $("side").innerHTML=h;
}
const order = arr=>arr.sort((a,b)=>Math.abs(a.y-b.y)>0.5? a.y-b.y : a.x-b.x);
const orderC = ids=>{const S=st.shapes[dev().key]; return order(ids.filter(id=>ctrlById(id)).map(id=>({x:1e9,y:1e9,...S[shapeId(id)],id}))).map(o=>o.id);};
const orderW = keys=>order(keys.map(k=>({id:k,x:allT[k].frame[0],y:allT[k].frame[1]}))).map(o=>o.id);
function buildAuto(mode){
  const cs=orderC(mapSel()), noNum=st.sel.c.size-cs.length;
  const ws = st.sel.w.size? orderW([...st.sel.w]) : orderW(pageTargets(page()).filter(T=>RANGE_W.has(T.kind) && widgetState(T).s!=="map").map(T=>T.key));
  const n=Math.min(cs.length,ws.length);
  st.auto=[]; for(let i=0;i<n;i++) st.auto.push({c:cs[i],w:ws[i]});
  st.autoMode=mode; st.autoLeft={c:cs.length-n,w:ws.length-n,onlyC:!st.sel.w.size,noNum};
}
function renderAuto(){
  const L=st.autoLeft, re=st.autoMode==="remap";
  let h=`<h3>${re?"Remap":"Automap"} preview</h3><p class="hint">${st.auto.length} pair${st.auto.length===1?"":"s"} into profile <b>${esc(curProf())}</b>. Numbers are shown on both sides.</p>`;
  if (re){const n=removalSet().length; h+=`<div class="note">First removes ${n} existing mapping${n===1?"":"s"} of the selected items (this profile).</div>`;}
  if (!st.auto.length) h+=`<div class="note">${L.onlyC?"No unmapped dials or sliders on this page.":"Nothing to pair."}</div>`;
  h+=`<table class="pairs">`+st.auto.map((p,i)=>{const c=ctrlById(p.c), w=allT[p.w], mism=(c.type==="knob"||c.type==="fader")!==RANGE_W.has(w.kind);
    return `<tr><td class="n">${i+1}</td><td>${esc(c.label)}</td><td>→</td><td>${esc(tLabel(w))}${mism?' <span class="chip" style="background:#5a4210">knob ↔ button</span>':""}${isGlob(curProf())&&globWhyNot(w)?' <span class="chip bad" title="'+esc(globWhyNot(w))+'">not possible in a global profile</span>':""}</td></tr>`;}).join("")+`</table>`;
  if (L.noNum) h+=`<div class="note">${L.noNum} control${L.noNum>1?"s":""} skipped: no numbers yet.</div>`;
  if (L.c) h+=`<div class="note">${L.c} control${L.c>1?"s":""} left over.</div>`;
  if (L.w) h+=`<div class="note">${L.w} widget${L.w>1?"s":""} left over.</div>`;
  { const aw=autoViewWarn(); if (aw) h+=`<div class="note"><b>Warning:</b> ${esc(aw)}</div>`; }
  if (!re) h+=`<p class="hint">Existing mappings are kept. If a control already does something with the same gesture, it gets a warning dot.</p>`;
  h+=`<div class="row"><button class="primary" id="autoOk" ${st.auto.length?"":"disabled"}>${re?"Remap":"Map"} ${st.auto.length}</button><button id="autoCancel">Cancel</button></div>`;
  $("side").innerHTML=h;
}
function removalSet(){
  const set=new Set();
  st.sel.c.forEach(id=>{const c=ctrlById(id); if(c) ctrlState(c).mine.forEach(b=>set.add(b));});
  st.sel.w.forEach(k=>{if(allT[k]) widgetState(allT[k]).mine.filter(b=>b.device===dev().key).forEach(b=>set.add(b));});
  return [...set].filter(b=>!b.ro);      // a read-only action of a global profile is never removed here
}
function renderApply(){
  const pend=st.changes.filter(c=>c.status!=="applied"), out=outList(), nAll=pend.length+out.length;
  const byProf={}; pend.forEach(c=>{const k=c.kind==="pp"||c.kind==="ppclean"?"Internal (page links)":(c.b||c.nw||c.old).prof+" · "+(c.b||c.nw||c.old).device; (byProf[k]=byProf[k]||[]).push(c);});
  let h=`<h3>Apply</h3><p class="hint">${nAll} change${nAll===1?"":"s"}:</p>`;
  if (out.length) h+=`<div class="card"><div class="t">Numbers, Shift / Bank sets, shapes</div><div class="m">${out.map(esc).join("<br>")}</div></div>`;
  for (const k in byProf) h+=`<div class="card"><div class="t">${esc(k)}</div><div class="m">${byProf[k].map(chText).map(esc).join("<br>")}</div></div>`;
  h+=`${(()=>{const sk=[...touchedKeys(pend)].map(k=>({k,r:specsFor(k)})).filter(x=>x.r.bad); return sk.length?`<div class="note">${sk.length} trigger${sk.length===1?"":"s"} will <b>not</b> be written (format unknown):<br>${sk.map(x=>esc(x.r.rows[0]?ctrlLabel(x.r.rows[0]):x.k.split("\u0000")[3])+" – "+esc(x.r.bad)).join("<br>")}</div>`:"";})()}
   ${pend.some(c=>[c.b,c.nw,c.old].some(b=>b&&b.glob))?'<div class="note">A global profile is changed itself when you save (its old file is copied into an archive folder beside it first). It applies to all projects.</div>':""}
   <div class="note">Apply moves the changes into the Changes list. They are written only when you save.</div>
   <div class="row"><button class="primary" id="applyOk">Apply ${nAll}</button><button id="applyCancel">Cancel</button></div>`;
  $("side").innerHTML=h;
}
function chText(c){
  const tg=b=>targetsOf(b)[0]?tName(targetsOf(b)[0]):b.actions[0].id;
  if (c.kind==="pp") return "link "+pageName(+c.sid)+" ⇄ "+(st.pageProf[c.sid]??"(unlinked)");
  if (c.kind==="ppclean") return "remove "+c.removed.length+" old page links";
  if (c.kind==="add") return "add: "+ctrlLabel(c.b)+" → "+tg(c.b);
  if (c.kind==="del") return "remove: "+ctrlLabel(c.b)+" → "+tg(c.b);
  if (c.kind==="edit") return "edit: "+ctrlLabel(c.nw)+" → "+tg(c.nw);
  if (c.kind==="range") return "range / speed: "+ctrlLabel(c.b)+" → "+tg(c.b);
  return "";
}
function renderPick(){
  const pk=st.pick, sd=$("side");
  const head = pk.ctrl? `Assign <b>${esc(pk.gesture.toLowerCase())}</b> of <b>${esc(pk.ctrl.label)}</b>` : pk.retarget? `New target for this mapping` : `Pick a control for <b>${esc(tLabel(allT[pk.widget]))}</b>`;
  let h=`<h3>Pick target</h3><p>${head} in profile <b>${esc(curProf())}</b>.</p>`;
  if (pk.ctrl||pk.retarget){
    h+=`<p class="hint">Click a widget on the page – or search:</p><input id="search" placeholder="widget, track, or action name…" value="${esc(pk.q||"")}"><div class="res" id="res"></div>`;
    if (pk.ctrl) h+=`<div class="row"><label>Widget action</label><select id="waSel">${(pk.ctrl.type==="knob"||pk.ctrl.type==="fader"?["Value"]:["Toggle","Press","Release","Long Press","Double-Tap"]).map(x=>`<option>${x}</option>`).join("")}</select></div>`;
  } else h+=`<p class="hint">Click a control on the controller photo.</p>
    <div class="row"><label>Gesture</label><select id="gSel"><option>Press</option><option>Double press</option><option>Long press</option><option>Turn</option></select></div>`;
  h+=`<div class="row"><button id="pickCancel">Cancel</button></div>`;
  sd.innerHTML=h;
  if (pk.ctrl||pk.retarget){ const s=$("search"); s.oninput=()=>{pk.q=s.value; fillRes();}; fillRes(); s.focus(); }
}
function fillRes(){
  const q=(st.pick.q||"").toLowerCase(), out=[], cur=page();
  const pool=[...pageTargets(cur), ...CM.pages.filter(p=>p!==cur).flatMap(pageTargets)].filter(T=>T.kind!=="text");
  pool.forEach(T=>{ if(!q || tLabel(T).toLowerCase().includes(q)) out.push(`<div data-pickw="${T.key}">${KIND_ICON[T.kind]||""} ${esc(tLabel(T))} <span class="hint">page ${T.page.n} ${esc(T.page.name)}</span></div>`);});
  $("res").innerHTML = out.slice(0,80).join("")||'<div class="hint">no match</div>';
}

/* ---------- making / changing mappings (mockup: only in memory) ---------- */
function newBinding(c, gesture, T, wa){
  const status=(c.kind==="cc"?0xB0:0x90)+(c.ch-1), hex=v=>v.toString(16).padStart(2,"0");
  const q=qOf(c), pre=GPREFIX[gesture]||(q&&c.kind==="cc"?"r:":"");
  const trig = pre+hex(status)+hex(c.num)+(pre||c.kind==="cc"?"":"7f")+(q?"#"+q:"");
  const msgG={Press:"press","Double press":"double-tap","Long press":"hold",Turn:"turn / range"}[gesture];
  const prof=curProf(), b={prof,device:dev().key,dev:API? API.devicesOf(prof)[dev().key] : null,trig,isNew:true,layer:c.layer||"",msg:{type:c.kind,num:c.num,ch:c.ch,gesture:msgG,q}};
  if (isGlob(prof)){ const g0=GPbyName(prof, dev().key); b.glob=g0.path; b.dev=""; }
  const clip = T.kind==="track"? {Press:"Track Play/Stop","Long press":"Track Record/Stop","Double press":"Clear Track"}[gesture] : null;
  b.actions=[T.action? {id:T.action,wa:"",params:{},targets:[]} : clip? {id:clip,wa:"",params:{},targets:[{id:T.wid,cell:null,name:T.label,type:"Track",page:itemPage[T.wid],gone:false}]} :
    {id:"Trigger Widget",wa:T.cell!=null?"Press#"+T.cell:wa,params:{},targets:[{id:T.wid,cell:T.cell,name:T.label,type:T.parentKind||T.kind,page:itemPage[T.wid],gone:false}]}];
  return b;
}
const defGesture = c=>(c.type==="knob"||c.type==="fader")?"Turn":"Press";
const defWA = (g,T)=>g==="Turn"?"Value":g==="Long press"?"Long Press":g==="Double press"?"Double-Tap":"Press";
function addMap(c, gesture, T, wa, quiet){
  if (c.noNum){ if(!quiet) toast(NONUM_MSG, 7000); return null; }                 // never writes a binding with the normal set's number
  if (isGlob(curProf())){ const why=globWhyNot(T); if (why){ if(!quiet) toast(why, 7000); return null; } }
  const gw = quiet? [] : viewWarnLines(c, gesture);          // other viewed profiles that already use this control: warn, mapping stays allowed
  const b=newBinding(c,gesture,T,wa); binds.push(b); st.changes.push({kind:"add",b,status:"new"});
  if(!quiet) toast(`Mapped ${c.label} (${gesture.toLowerCase()}) → ${T.action||tLabel(T)}`+(gw.length? " · WARNING: "+gw.join(" ") : ""), gw.length? 10000 : 0);
  return b;
}
function removeMap(b,quiet){const i=binds.indexOf(b); if(i<0) return; binds.splice(i,1);
  const ai=st.changes.findIndex(c=>c.kind==="add"&&c.b===b&&c.status!=="applied");
  if (ai>=0){ const was=st.changes[ai].status; st.changes.splice(ai,1); if (was==="saved") saveMappings([{b}]); }   // a mapping that was already saved as a draft: the draft goes too
  else st.changes.push({kind:"del",b,idx:i,status:"new"});
  if(!quiet) toast("Mapping removed · Undo brings it back");}
function pairUp(A,B,sideA){   // A on sideA, B on the other side
  let pairs=[];
  if (A.length===1) pairs=B.map(b=>[A[0],b]); else if (B.length===1) pairs=A.map(a=>[a,B[0]]);
  else {const oa=sideA==="c"?orderC(A):orderW(A), ob=sideA==="c"?orderW(B):orderC(B); for(let i=0;i<Math.min(oa.length,ob.length);i++) pairs.push([oa[i],ob[i]]);}
  return pairs.map(([a,b])=>sideA==="c"?{c:a,w:b}:{c:b,w:a});
}
function commitMap(){
  const a=st.arm; if(!a) return;
  const pairs=pairUp([...a.ids],[...a.more],a.side).filter(p=>ctrlById(p.c)&&!ctrlById(p.c).noNum&&allT[p.w]);
  const aw = pairs.length>1? autoViewWarn(pairs) : "";
  pairs.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); addMap(c,g,allT[p.w],defWA(g,allT[p.w]),pairs.length>1);});
  if (pairs.length>1) toast(`Mapped ${pairs.length} pairs`+(aw? " · WARNING: "+aw : ""), aw? 10000 : 0);
  st.arm=null; renderAll();
}

/* ---------- selection ---------- */
function selectClick(side,id,shift,alt){
  const ids = alt? [id] : (groupOf(side,id)? groupOf(side,id).ids.slice() : [id]);
  const set=st.sel[side];
  const addId=i=>{ if (!set.has(i)){ set.add(i); if (side==="c") st.selHow.set(i,"click"); } };   // a deselected id comes back LAST
  if (shift){ const allIn=ids.every(i=>set.has(i)); ids.forEach(i=>allIn?set.delete(i):addId(i)); }
  else { set.clear(); ids.forEach(addId); }
  st.auto=null; st.edit=null; st.applyView=false;
  if (side==="c" && set.size===1 && !st.sel.w.size && !st.mode){       // jump to the target's page
    const c=ctrlById(id); if (c){const ts=ctrlState(c).viewed.flatMap(targetsOf).filter(x=>x.page);
      if (ts.length && !ts.some(x=>x.page===page().sid)){const i=CM.pages.findIndex(p=>p.sid===ts[0].page); if(i>=0){st.page=i; const l=applyPageLink(); toast("Target is on page "+CM.pages[i].n+" "+CM.pages[i].name+" – switched page"+(l?" (profile "+l.prof+")":""));}}}
  }
  renderAll();
}
function renderAll(){renderBars(); renderPage(); renderCtrl(); renderSide();}
function clearAll(){st.setEd=null; st.sel.c.clear(); st.sel.w.clear(); st.arm=null; st.pick=null; st.auto=null; st.edit=null; st.applyView=false;}

/* hover: partner on the other side gets brighter */
let hovEls=[];
document.addEventListener("mouseover", e=>{
  const el=e.target.closest(".s[data-c],.w[data-w]"); hovEls.forEach(x=>x.classList.remove("hov")); hovEls=[];
  if (!el || drag) return;
  const ids = el.dataset.c? partnersOfCtrl(el.dataset.c) : partnersOfWidget(el.dataset.w);
  const sel = el.dataset.c? (id=>`.w[data-w="${id}"]`) : (id=>`.s[data-c="${id}"]`);
  hovEls=[el,...[...ids].map(id=>document.querySelector(sel(id))).filter(Boolean)];
  hovEls.forEach(x=>x.classList.add("hov"));
});

/* ---------- context menu + action commands ---------- */
function showMenu(x,y){
  const m=$("cmenu"), tot=st.sel.c.size+st.sel.w.size, anyGroup=["c","w"].some(s=>[...st.sel[s]].some(id=>groupOf(s,id)));
  const it=(k,t,on)=>`<button data-cm="${k}" ${on?"":"disabled"}>${t}</button>`;
  m.innerHTML=`<div class="hint">${st.sel.c.size} control${st.sel.c.size===1?"":"s"} · ${st.sel.w.size} widget${st.sel.w.size===1?"":"s"}</div>`
    +it("group","⛓ Group selected",st.sel.c.size>1||st.sel.w.size>1)+it("ungroup","Ungroup selected",anyGroup)+"<hr>"
    +it("auto","⚡ Automap",canAuto())+it("remap","↻ Remap (remove, then map to each other)",st.sel.c.size&&st.sel.w.size)
    +it("mapto","⇄ Map to… (click other side)",tot>0)+it("remove","✕ Remove mappings",hasMappings())+"<hr>"
    +it("transform","⤡ Transform shapes (controller)",st.sel.c.size>0)+it("clear","Clear selection",tot>0)
    +(st.mode==="edit"? "<hr>"+it("copy","⧉ Copy shape (Ctrl+C)",selShapeIds().length>0)+it("paste","⎘ Paste shape (Ctrl+V)",!!st.clip) : "")
    +"<hr>"+it("delshape","🗑 Delete shape (Del)",selShapeIds().length>0)+it("restore","Restore deleted shapes ("+st.hidden[dev().key].size+")",st.hidden[dev().key].size>0);
  m.style.display="block"; const r=m.getBoundingClientRect();
  m.style.left=Math.min(x,innerWidth-r.width-6)+"px"; m.style.top=Math.min(y,innerHeight-r.height-6)+"px";
}
const hideMenu=()=>{$("cmenu").style.display="none";};
document.addEventListener("contextmenu", e=>{
  const el=e.target.closest(".s[data-c],.w[data-w]");
  if (!el && !e.target.closest("#pagePane,#ctrlBox")) return;
  e.preventDefault();
  if (el){const side=el.dataset.c?"c":"w", id=el.dataset.c||el.dataset.w; if(!st.sel[side].has(id)) selectClick(side,id,false,false);}
  showMenu(e.clientX,e.clientY);
});
function runCmd(k, lastSide){
  hideMenu();
  if (k==="group"){makeGroups(); return renderAll();}
  if (k==="ungroup"){ungroup(); return renderAll();}
  if (k==="auto"){buildAuto("auto"); return renderAll();}
  if (k==="remap"){buildAuto("remap"); return renderAll();}
  if (k==="remove"){const rs=removalSet(); rs.forEach(b=>removeMap(b,true)); toast(rs.length+" mapping"+(rs.length===1?"":"s")+" removed · Undo brings them back"); return renderAll();}
  if (k==="mapto"){const side = st.sel.c.size&&!st.sel.w.size?"c": st.sel.w.size&&!st.sel.c.size?"w": (lastSide||"c");
    st.arm={side, ids:new Set(st.sel[side]), more:new Set()}; return renderAll();}
  if (k==="transform"){st.mode="edit"; st.fit=false; st.draw=""; st.sel.w.clear(); toast("Edit shapes: drag to move, white squares to scale"); return renderAll();}
  if (k==="clear"){clearAll(); return renderAll();}
  if (k==="copy") return copyShapes();
  if (k==="paste") return pasteShapes();
  if (k==="delshape") return deleteSelectedShapes();
  if (k==="restore") return restoreShapes();
}
/* copy / paste of shapes (edit mode). A pasted shape is a NEW shape (custom, new unique id, a little to the lower right);
   choose its control in the sidebar afterwards, like any shape drawn by hand. */
function copyShapes(){
  const S=st.shapes[dev().key], ids=selShapeIds();
  if (!ids.length) return toast("Select a shape first, then copy.");
  st.clip={n:0, shapes:ids.map(id=>{const o=S[id]; return {x:o.x,y:o.y,w:o.w,h:o.h,type:o.type||"button"};})};
  toast("Copied "+ids.length+" shape"+(ids.length===1?"":"s")+" · Ctrl+V pastes");
}
function pasteShapes(){
  if (!st.clip || !st.clip.shapes.length) return toast("Nothing copied yet.");
  const S=st.shapes[dev().key], n=++st.clip.n, off=2*n, made=[];
  st.clip.shapes.forEach(o=>{
    let id; do { id="shape_"+(++st.newShape); } while (id in S);
    S[id]={x:o.x+off,y:o.y+off,w:o.w,h:o.h,type:o.type,custom:true}; made.push(id);});
  st.sel.c.clear(); made.forEach(id=>st.sel.c.add(id)); st.sel.w.clear(); st.shapesDirty[dev().key]=true;
  toast("Pasted "+made.length+" shape"+(made.length===1?"":"s")+" · drag to place, then pick its control in the sidebar");
  renderAll();
}

/* Delete shapes: Edit shapes mode, or directly in the normal mode (Delete key / right-click on a selected control; then it is staged at once). A shape of a real control is HIDDEN, not removed: the control keeps its MIDI numbers and
   mappings, the shape stays in the view file's "shapes" and its id goes into "hidden" (Restore brings it back). A shape that belongs to
   no control (drawn / pasted by hand) is removed outright. Undo steps back one delete / restore at a time. */
function mappedCount(sid){   // mappings in the open project on the control under this shape (all banks / layers / encoder sets)
  const d=dev(), pc=((CM.pictures[d.key]||{controls:[]}).controls).find(c=>c.id===sid); if (!pc || pc.num==null) return 0;
  const msgs=[pc.kind+"|"+pc.num+"|"+pc.ch]; d.banks.forEach((b,bi)=>{ if (b.re.test(pc.id)) b.keys.forEach((k,ki)=>{ if (ki){ const x=bankCopy(pc,b,bi,ki); if (x.num!=null) msgs.push(x.kind+"|"+x.num+"|"+x.ch); } }); });
  return binds.filter(b=>!b.glob && b.device===d.key && msgs.includes(b.msg.type+"|"+b.msg.num+"|"+b.msg.ch)).length;
}
function deleteSelectedShapes(){
    const d=dev(), S=st.shapes[d.key], H=st.hidden[d.key], ids=selShapeIds();
  if (!ids.length) return toast("Select a shape first, then press Delete.");
  const mapped=ids.map(sid=>({sid,n:mappedCount(sid)})).filter(x=>x.n>0);
  if (mapped.length){
    const total=mapped.reduce((a,x)=>a+x.n,0), nm=mapped.map(x=>(((CM.pictures[d.key]||{controls:[]}).controls).find(c=>c.id===x.sid)||{label:x.sid}).label);
    if (!confirm(mapped.length+" of the "+ids.length+" selected shape"+(ids.length===1?"":"s")+" belong"+(ids.length===1&&mapped.length===1?"s":"")+" to controls that are mapped in this project ("+nm.slice(0,6).join(", ")+(nm.length>6?", …":"")+"; "+total+" mapping"+(total===1?"":"s")+").\n\nDeleting only hides the shape: the mappings and the MIDI numbers stay as they are. Delete anyway?")) return;
  }
  const snap={custom:{}, hidden:[]};
  ids.forEach(sid=>{ if (S[sid].custom){ snap.custom[sid]=S[sid]; delete S[sid]; } else { H.add(sid); snap.hidden.push(sid); } });
  snap.at=st.changes.length; st.shapeUndo[d.key].push(snap); st.sel.c.clear(); st.auto=null; st.shapesDirty[d.key]=true;
  toast("Deleted "+ids.length+" shape"+(ids.length===1?"":"s")+" · Undo brings "+(ids.length===1?"it":"them")+" back"+(mapped.length?" · mappings kept":"")+(st.mode?" · Done puts it in the changes":" · Apply, then save"));
  stageOutsideEdit(); renderAll();
}
function restoreShapes(){
  const d=dev(), H=st.hidden[d.key]; if (!H.size) return;
  const was=[...H]; H.clear(); st.shapeUndo[d.key].push({custom:{}, hidden:[], restored:was, at:st.changes.length}); st.shapesDirty[d.key]=true;
  toast("Restored "+was.length+" deleted shape"+(was.length===1?"":"s")+(st.mode?" · Done puts it in the changes":" · Apply, then save")); stageOutsideEdit(); renderAll();
}
function canUndoShapes(){   // in Edit shapes: any shape step; outside: only when no mapping change came after it (Undo always takes back the newest step)
  const U=st.shapeUndo[dev().key], last=U[U.length-1]; if (!last) return false;
  return !!st.mode || (last.at||0) >= st.changes.length;
}
function stageOutsideEdit(){ if (!st.mode) stageDirty(true); }
function undoShapes(){   // -> true when a shape delete / restore was undone
  const d=dev(), U=st.shapeUndo[d.key]; if (!canUndoShapes()) return false;
  const snap=U.pop(), S=st.shapes[d.key], H=st.hidden[d.key];
  Object.assign(S, snap.custom); snap.hidden.forEach(sid=>H.delete(sid)); (snap.restored||[]).forEach(sid=>H.add(sid));
  st.shapesDirty[d.key]=true; st.sel.c.clear(); toast("Undone: "+(snap.restored?"shape restore":"shape delete")); stageOutsideEdit(); renderAll(); return true;
}

const teCanonJ = x=>JSON.stringify(x, (k,v)=>{ if (v && typeof v==="object" && !Array.isArray(v)){ const o={}; Object.keys(v).sort().forEach(q=>{ o[q]=v[q]; }); return o; } return v; });
/* ---------- Own numbers per control per bank ---------- */
const sharedMsg = (b,key)=>({kind:b.kind, num:(key.ownOnly||b.num==null)?null:b.num+(key.numOffset||0), ch:key.ch!=null?key.ch:b.ch});
function bankJson(d){   // the live banks as the file form (the order of the fields stays name, kind, keys, ids/members)
  return d.banks.map(b=>{ const o={name:b.name}; if (b.kind) o.kind=b.kind; if (b.requires) o.requires=b.requires;
    o.keys=b.keys.map(k=>{ const r={}; if (k.id!=null) r.id=k.id; r.label=k.label; if (k.numOffset!=null) r.numOffset=k.numOffset; if (k.ch!=null) r.ch=k.ch; if (k.ownOnly) r.ownOnly=true;
      if (k.own && Object.keys(k.own).length) r.own=JSON.parse(JSON.stringify(k.own)); return r; });
    if (b.members) o.members=b.members.slice(); else o.ids=b.ids; return o; });
}
/* the one place a banks change leaves this view: a pending change of the editor page (nothing is written here) */
function commitBanks(nb, msg, bankState){
  const d=dev(); if (!API || !API.stageNumbers){ toast("This editor page cannot take number changes (reload the editor)."); return false; }
  try { API.stageNumbers(d.key, [], null, null, nb, FILE_BANKS[d.key]||[]); } catch(e){ toast("Banks NOT staged: "+e); return false; }
  d.banks=nb.map(mkBank);
  st.bank[d.key]=d.banks.map((b,i)=>Math.min((bankState||st.bank[d.key])[i]||0, b.keys.length-1));
  if (msg) toast(msg+" · it is in the editor's changes: Apply, then save (applies to all projects)", 6500);
  return true;
}
function ownDraft(){
  const box=document.querySelector(".ownmsg"); if (!box) return null;
  const copy=ctrlById(box.dataset.cid); if (!copy || !copy.bank) return null;
  const num=$("ownNum").value.trim(), ch=$("ownCh").value.trim();
  return {copy, b:baseCtrl(copy), kind:$("ownType").value, num:/^\d+$/.test(num)?+num:null, ch:/^\d+$/.test(ch)?+ch:null};
}
function ownEditor(c){
  if (!c.bank || c.layer || c.bit || c.bankIdx==null) return "";
  const b=baseCtrl(c), bk=dev().banks[c.bankIdx], key=bk.keys[c.bank], o=(key.own||{})[b.id], sh=sharedMsg(b,key);
  const sw = sh.num==null? "number not known" : msgWords(sh.kind,sh.num,sh.ch);
  return `<h4>Own message in ${esc(bk.name)} ${esc(key.label||"")}</h4><div class="ownmsg" data-cid="${esc(c.id)}">
   <div class="hint">${key.ownOnly? (c.noNum? "No numbers yet in this state: type what the controller sends here. Until then this control is not mapped and not warned about." : "This state has its own numbers only; this control's number is set here.") : o? "This control has its own message in this set; it wins over the shared offset." : "Now the shared rule applies: plain number + the set's offset ("+esc(sw)+"). Change a field to give this control its own message in this set only."}</div>
   ${c.num!=null && c.kind===b.kind && c.num===b.num && c.ch===b.ch? `<div class="warnl">Same message as in the normal set (${esc(msgWords(c.kind,c.num,c.ch))}): Loopy can't tell the two apart, so a mapping here also runs in the normal set. Enter what the controller really sends in this set.</div>` : ""}
   <div class="row"><label>Type</label><select id="ownType"><option value="note" ${c.kind==="note"?"selected":""}>Note</option><option value="cc" ${c.kind==="cc"?"selected":""}>CC</option></select></div>
   <div class="row"><label>Number (0–127)</label><input type="number" id="ownNum" min="0" max="127" step="1" value="${c.num==null?"":c.num}"></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="ownCh" min="1" max="16" step="1" value="${c.ch==null?"":c.ch}"></div>
   <div id="ownWarn"></div>
   <div class="row"><button class="primary" id="ownApply">Apply own message</button><button id="ownBack" ${o?"":"disabled"} title="Remove this control's own message: ${key.ownOnly?"it has no number again":"the set's shared offset applies again"}">${key.ownOnly?"Clear the numbers":"Back to shared offset"}</button></div>
   <div class="hint">Goes into the editor's changes · then Apply and save · it applies to all projects (the controller's view file)</div></div>`;
}
function ownPreview(){
  const d=ownDraft(); if (!d) return;
  const ok=d.num!=null&&d.num<=127&&d.ch!=null&&d.ch>=1&&d.ch<=16;
  $("ownWarn").innerHTML = ok? dupLines(numEntries({}, null, d.copy.bankIdx, {[d.b.id]:{kind:d.kind,num:d.num,ch:d.ch}})).join("") : "";
}
/* give copies (bank copies of controls) their own message; a field equal to the shared one is not stored. rows: [{copy, kind, num, ch}] */
function setOwnRows(rows){
  const d=dev(), nb=bankJson(d); let changed=0;
  rows.forEach(r=>{
    const b=baseCtrl(r.copy), key=nb[r.copy.bankIdx].keys[r.copy.bank], sh=sharedMsg(b,key), o={};
    if (r.back){ if (key.own && key.own[b.id]){ delete key.own[b.id]; changed++; } }
    else {
      if (r.kind!==sh.kind) o.type=r.kind;
      if (r.num!==sh.num) o.number=r.num;
      if (r.ch!==sh.ch) o.channel=r.ch;
      const old=(key.own||{})[b.id];
      if (Object.keys(o).length){ key.own=key.own||{}; if (JSON.stringify(old)!==JSON.stringify(o)){ key.own[b.id]=o; changed++; } }
      else if (old){ delete key.own[b.id]; changed++; }
    }
    if (key.own && !Object.keys(key.own).length) delete key.own;
  });
  if (!changed) return toast("Nothing changed: these controls already have these numbers.");
  const note=oldMapNote(rows.filter(r=>!r.back && (r.copy.kind!==r.kind||r.copy.num!==r.num||r.copy.ch!==r.ch)).map(r=>({b:r.copy})));
  if (commitBanks(nb, changed+" own message"+(changed===1?"":"s")+" in "+dev().banks[rows[0].copy.bankIdx].name)){ st.numNote = note? {id:rows.length===1?baseCtrl(rows[0].copy).id:"*", html:note} : null; st.numPrev=null; delete st.multi; renderAll(); }
}
function applyOwn(back){
  const d=ownDraft(); if (!d) return;
  if (back) return setOwnRows([{copy:d.copy, back:true}]);
  if (d.kind!=="note" && d.kind!=="cc") return toast("Choose Note or CC first.");
  if (d.num==null || d.num>127) return toast("Number must be 0–127.");
  if (d.ch==null || d.ch<1 || d.ch>16) return toast("Channel must be 1–16.");
  setOwnRows([{copy:d.copy, kind:d.kind, num:d.num, ch:d.ch}]);
}

/* ---------- Shift / Bank buttons: a set = the same shapes, another set of MIDI numbers (view file "banks") ---------- */
const SET_NOTE = "This works only if the controller itself sends other MIDI numbers or channels in that mode. If it sends the same ones, Loopy can't tell the two sets apart.";
const bankHasId = (b,id)=>b.re.test(id);
const plainIdsOfSel = ()=>{ const out=[]; st.sel.c.forEach(id=>{ const c=ctrlById(id), b=c&&baseCtrl(c); if (b && !out.includes(b.id)) out.push(b.id); }); return out; };
const btnLabel = id=>{ const n=st.nomap[dev().key].find(x=>x.id===id); return n? n.label : ctrlLabelOf(id); };
const ctrlLabelOf = id=>{ const b=((CM.pictures[dev().key]||{controls:[]}).controls).find(x=>x.id===id); return b? b.label : id; };
/* every message the controls can send in any state of a banks block (plain, every key of the bank that holds the control), as "kind|num|ch" */
function msgSet(bj){
  const out=new Set(), keyIds=new Set(); bj.forEach(b=>b.keys.forEach(k=>{ if (k.id) keyIds.add(k.id); }));
  const res=bj.map(b=>b.members? {has:id=>b.members.includes(id)} : {has:(re=>id=>re.test(id))(new RegExp(b.ids))});
  ((CM.pictures[dev().key]||{controls:[]}).controls).forEach(c=>{
    if (c.num==null) return;
    out.add(c.kind+"|"+c.num+"|"+c.ch);
    bj.forEach((b,bi)=>{ if (!res[bi].has(c.id)) return;
      b.keys.forEach((k,ki)=>{ if (!ki) return; const o=(k.own||{})[c.id]||{};
        const kind=o.type||c.kind, num=o.number!=null? o.number : (k.ownOnly? null : c.num+(k.numOffset||0)), ch=o.channel!=null? o.channel : (k.ch!=null? k.ch : c.ch);
        if (num!=null) out.add(kind+"|"+num+"|"+ch); }); });
  });
  return out;
}
/* mappings (any profile, global profiles included) of this controller that sit on a message the old banks give and the new banks do not */
function orphanBinds(oldJ, newJ){
  const a=msgSet(oldJ), b=msgSet(newJ), d=dev().key;
  return binds.filter(x=>x.device===d && x.msg && x.msg.num!=null && a.has(x.msg.type+"|"+x.msg.num+"|"+x.msg.ch) && !b.has(x.msg.type+"|"+x.msg.num+"|"+x.msg.ch));
}
const countOwn = bj=>bj.reduce((n,b)=>n+b.keys.reduce((m,k)=>m+Object.keys(k.own||{}).length,0),0);
function setSummary(b){ return b.keys.map(k=>k.label).join(" / "); }
function setListHtml(){
  const d=dev(); if (!d.banks.length) return `<div class="hint">No Shift / Bank buttons on this controller yet.</div>`;
  return d.banks.map((b,bi)=>`<div class="card"><b>${esc(b.name)}</b> <span class="hint">${b.kind==="shift"?"Shift ("+(b.keys.length-1)+" button"+(b.keys.length===2?"":"s")+")":"Bank ("+b.keys.length+" button"+(b.keys.length===1?"":"s")+")"} · ${esc(setSummary(b))}${b.requires? " · only with "+esc(btnLabel(b.requires)) : ""} · switches ${b.members? b.members.length : ((CM.pictures[d.key]||{controls:[]}).controls.filter(c=>b.re.test(c.id)).length)} controls</span>
    <div class="acts2"><button data-set="edit:${bi}">Change / rename…</button><button class="danger" data-set="rmg:${bi}">Remove set…</button></div></div>`).join("");
}
function setsSummary(){
  return `<h4>Shift / Bank buttons</h4>${dev().banks.length? setListHtml() : `<div class="hint">A button that switches the controller to another set of MIDI numbers (a Shift button, bank A/B/C buttons).</div>`}
   <div class="acts2"><button data-set="new">＋ New</button></div>`;
}
/* the setup wizard: 1 pick the buttons on the photo, 2 name them, 3 Shift or Bank, 4 which controls change (and "only together with"). Nothing is staged before Done. */
function startSetNew(withSel){
  const d=dev(), picks=[];
  (withSel? [...st.sel.c] : []).forEach(id=>{ const sid=shapeId(id); if (st.shapes[d.key][sid] && !isHidden(sid) && !isKeyId(sid) && !d.banks.some(b=>b.re.test(sid)) && !picks.includes(sid)) picks.push(sid); });
  st.setEd={mode:"new", step:1, btns:picks, names:{}, group:"", kind:"", req:"", err:""}; st.sel.c.clear(); st.sel.w.clear(); st.arm=null; renderAll();
}
function wizPick(id){
  const e=st.setEd, d=dev(), sid=shapeId(id);
  if (!st.shapes[d.key][sid] || isHidden(sid)) return;
  if (isKeyId(sid)) return toast("That already is a Shift / Bank button. Use Change / rename in the list.");
  const sw=d.banks.find(b=>b.re.test(sid)); if (sw) return toast("That control is switched by the set “"+sw.name+"”; it can't be a switch as well.");
  const k=e.btns.indexOf(sid); if (k>=0) e.btns.splice(k,1); else e.btns.push(sid);
  e.err=""; renderAll();
}
function startSetEdit(bi){
  const b=dev().banks[bi]; if (!b) return;
  const now=((CM.pictures[dev().key]||{controls:[]}).controls).filter(c=>b.re.test(c.id) && !isKeyId(c.id)).map(c=>c.id);
  st.sel.c.clear(); st.sel.w.clear(); controls().forEach(c=>{ const x=baseCtrl(c); if (x && now.includes(x.id)) st.sel.c.add(c.id); });   // the copies shown now (another set may be on)
  st.setEd={mode:"edit", bi, group:b.name, labels:b.keys.map(k=>k.label), req:b.requires||"", orig:now.slice(), err:""}; renderAll();
}
function startSetRemove(bi, ki){ st.setEd={mode:"remove", bi, ki:ki==null?null:ki, err:""}; renderAll(); }
function setEdTitle(){ const e=st.setEd; return e.mode==="new"? "New Shift / Bank set" : e.mode==="edit"? "Change a Shift / Bank set" : e.mode==="remove"? "Remove" : "Shift / Bank buttons"; }
function renderSetEditor(){
  const e=st.setEd, d=dev(), sd=$("side");
  let h=`<h3>${esc(setEdTitle())}</h3>`;
  if (e.review){
    h+=`<div class="note" style="border-color:#7a5a10;color:#ffe2a0"><b>Check before this is applied</b></div>`+e.review.lines.map(l=>`<div class="warnl" style="color:#ffe2a0"><span>${l}</span></div>`).join("")
      +`<div class="row"><button class="primary" data-set="ok">${esc(e.review.ok||"Apply anyway")}</button><button data-set="back">Back</button><button data-set="cancel">Cancel</button></div>`;
    sd.innerHTML=h; return;
  }
  if (e.mode==="list"){
    h+=setListHtml()+`<div class="acts2"><button data-set="new">＋ New</button></div><p class="hint">${esc(SET_NOTE)}</p><div class="row"><button data-set="cancel">Close</button></div>`;
    sd.innerHTML=h; return;
  }
  if (e.mode==="remove"){
    const b=d.banks[e.bi]; if (!b){ st.setEd=null; return renderSide(); }
    const one = e.ki!=null;
    h+=`<p>${one? "Remove the button <b>"+esc(b.keys[e.ki].label)+"</b> from <b>"+esc(b.name)+"</b>." : "Remove the whole set <b>"+esc(b.name)+"</b> ("+esc(setSummary(b))+")."}</p>
     <p class="hint">The set's own MIDI numbers and offsets are removed. Mappings in your profiles are never deleted: the next screen says which of them stop matching a control on the photo.</p>
     ${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}<div class="row"><button class="primary" data-set="rmgo">Continue</button><button data-set="cancel">Cancel</button></div>`;
    sd.innerHTML=h; return;
  }
  if (e.mode==="new") return renderWizard();
  const bk=d.banks[e.bi], members=plainIdsOfSel();
  h+=`<div class="row"><label>Group</label><input id="seGroup" maxlength="40" value="${esc(e.group)}"></div>`
   + bk.keys.map((k,ki)=>`<div class="row"><label>${k.id?"Button":"State"} ${ki+1}</label><input data-sklab="${ki}" maxlength="20" value="${esc(e.labels[ki])}">${k.id? ` <span class="hint">${esc(k.id)}</span>${ki>0&&(bk.kind!=="shift"||bk.keys.length>2)? ` <button data-set="rmk:${ki}">Remove this button…</button>`:""}` : ` <span class="hint">no button: the controller's normal state</span>`}</div>`).join("");
  h+=`<h4>Controls it switches</h4><div class="hint">Select them on the photo (click, Shift-click, or drag a box). Now: <b>${members.length}</b> selected${members.length? ": "+esc(members.slice(0,8).map(ctrlLabelOf).join(", "))+(members.length>8?", …":"") : ""}.</div>`;
  h+=reqSelect(e.req, e.bi);
  h+=`<p class="note">${esc(SET_NOTE)}</p>${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}
   <div class="row"><button class="primary" data-set="save">Apply change</button><button data-set="cancel">Cancel</button></div>`;
  sd.innerHTML=h;
}
/* "Only together with": the buttons of the OTHER sets this set may depend on (never a set that depends on this one) */
function reqOptions(selfIdx){
  const d=dev(), out=[];
  const dependsOnSelf = bj=>{ const seen=new Set(); let cur=bj; while (cur && cur.requires && !seen.has(cur.name)){ seen.add(cur.name); const o=d.banks.findIndex(b=>b.keys.some(k=>k.id===cur.requires)); if (o===selfIdx) return true; cur=o<0? null : d.banks[o]; } return false; };
  d.banks.forEach((b,bi)=>{ if (bi===selfIdx || (selfIdx!=null && selfIdx>=0 && dependsOnSelf(b))) return; b.keys.forEach(k=>{ if (k.id) out.push({id:k.id, text:b.name+" · "+k.label}); }); });
  return out;
}
function reqSelect(cur, selfIdx){
  const opts=reqOptions(selfIdx==null? -1 : selfIdx); if (!opts.length) return "";
  return `<h4>Only together with</h4><div class="row"><select id="seReq"><option value="">– no, always –</option>${opts.map(o=>`<option value="${esc(o.id)}" ${o.id===cur?"selected":""}>${esc(o.text)}</option>`).join("")}</select></div>
   <div class="hint">The set only changes while that button is on (for example Shift).</div>`;
}
const wizBtnName = (e,id)=>e.names[id]!=null? e.names[id] : btnLabel(id);
function renderWizard(){
  const e=st.setEd, sd=$("side"), n=e.btns.length;
  const nav=(back,next,nextText)=>`<div class="row">${back? `<button data-set="wback">Back</button>`:""}<button class="primary" data-set="wnext" ${next?"":"disabled"}>${esc(nextText||"Next")}</button><button data-set="cancel">Cancel</button></div>`;
  let h=`<h3>New Shift / Bank set</h3><div class="hint">Step ${e.step} of 4</div>`;
  if (e.step===1){
    h+=`<p><b>Click the buttons</b> on the photo that switch something. Click again to take one away.</p>
     <div class="count"><b>${n}</b> button${n===1?"":"s"} picked${n? ": "+esc(e.btns.map(id=>btnLabel(id)).join(", ")) : ""}</div>${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}`+nav(false,n>0);
  } else if (e.step===2){
    h+=`<p><b>Name</b> each button.</p>`+e.btns.map((id,i)=>`<div class="row"><label>${i+1}</label><input data-wn="${esc(id)}" maxlength="20" value="${esc(wizBtnName(e,id))}"></div>`).join("")
     +`<div class="row"><label>Set</label><input id="wgName" maxlength="40" value="${esc(e.group||wizGroupDefault(e))}"></div><div class="hint">The last field is the name of the whole set.</div>${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}`+nav(true,true);
  } else if (e.step===3){
    const kind=e.kind||(n>1?"bank":"shift");
    h+=`<p><b>What does a click do?</b></p>
     <div class="row"><label><input type="radio" name="seKind" value="shift" ${kind==="shift"?"checked":""}> <b>Shift</b>: a click turns it on or off</label></div>
     <div class="row"><label><input type="radio" name="seKind" value="bank" ${kind==="bank"?"checked":""}> <b>Bank</b>: one of the buttons is always on</label></div>${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}`+nav(true,true);
  } else {
    const members=plainIdsOfSel().filter(id=>!e.btns.includes(id));
    h+=`<p><b>Select the controls</b> these buttons change (click to add or take away, or drag a box on the photo).</p>
     <div class="count"><b>${members.length}</b> control${members.length===1?"":"s"} selected${members.length? ": "+esc(members.slice(0,6).map(ctrlLabelOf).join(", "))+(members.length>6?", …":"") : ""}</div>`
     +reqSelect(e.req, null)+`<p class="hint">${esc(SET_NOTE)}</p>${e.err? `<div class="warnl">${esc(e.err)}</div>`:""}`+nav(true,members.length>0,"Done");
  }
  sd.innerHTML=h;
}
const wizGroupDefault = e=>e.btns.length===1? wizBtnName(e,e.btns[0]) : "Set "+(dev().banks.length+1);
function setSync(){   // text boxes -> state (no re-render, so typing keeps its focus)
  const e=st.setEd; if (!e) return;
  if (e.mode==="new"){
    document.querySelectorAll("[data-wn]").forEach(i=>{ e.names[i.dataset.wn]=i.value; });
    if ($("wgName")) e.group=$("wgName").value;
    if ($("seReq")) e.req=$("seReq").value;
    return;
  }
  if ($("seGroup")) e.group=$("seGroup").value;
  if ($("seReq")) e.req=$("seReq").value;
  document.querySelectorAll("[data-sklab]").forEach(i=>{ e.labels[+i.dataset.sklab]=i.value; });
}
/* what a new banks block does to the mappings of the open project: shown before it is applied; nothing is dropped silently */
function reviewLines(oldJ, newJ, extra){
  const lines=(extra||[]).slice(), orph=orphanBinds(oldJ,newJ);
  if (orph.length){
    const by={}; orph.forEach(b=>{ const k=(b.glob? "global profile ":"profile ")+b.prof; by[k]=(by[k]||0)+1; });
    lines.push("<b>"+orph.length+" mapping"+(orph.length===1?"":"s")+"</b> sit on MIDI numbers that no control on the photo has any more ("+esc(Object.entries(by).map(([k,n])=>k+": "+n).join(", "))+"). They are <b>not deleted</b>: they stay in the profile and still run in Loopy, but the photo will not show them on a control (they can still be removed from the list view). To keep them visible, cancel and keep the set.");
  }
  const lost=countOwn(oldJ)-countOwn(newJ);
  if (lost>0) lines.push(lost+" own number"+(lost===1?"":"s")+" of controls in the removed state"+(lost===1?"":"s")+" will be removed from the controller file.");
  return lines;
}
function finishSet(nb, msg, extra){
  const oldJ=bankJson(dev()), lines=reviewLines(oldJ, nb, extra);
  if (lines.length && !(st.setEd && st.setEd.reviewed)){ st.setEd.review={lines, nb, msg}; st.setEd.reviewed=true; return renderSide(); }
  const ok=commitBanks(nb, msg); st.setEd=null; if (ok){ st.sel.c.clear(); renderAll(); } else renderSide();
}
function wizNext(){
  setSync(); const e=st.setEd, d=dev(), n=e.btns.length;
  const fail=m=>{ e.err=m; renderSide(); };
  e.err="";
  if (e.step===1){ if (!n) return fail("Click at least one button on the photo."); e.step=2; return renderAll(); }
  if (e.step===2){
    const names=e.btns.map(id=>wizBtnName(e,id).trim());
    if (names.some(x=>!x)) return fail("Every button needs a name.");
    if (new Set(names.map(x=>x.toLowerCase())).size!==names.length) return fail("Two buttons have the same name.");
    if (names.some(x=>x.toLowerCase()==="normal")) return fail("“Normal” is taken: it is the state with no button on.");
    const g=(e.group||wizGroupDefault(e)).trim();
    if (!g || g.length>40) return fail("Give the set a name (up to 40 characters).");
    if (d.banks.some(b=>b.name.toLowerCase()===g.toLowerCase())) return fail("A set called “"+g+"” exists already.");
    e.names=Object.fromEntries(e.btns.map((id,i)=>[id,names[i]])); e.group=g; e.step=3; return renderAll();
  }
  if (e.step===3){ if (!e.kind) e.kind=n>1?"bank":"shift"; if (e.kind==="bank" && n<2) return fail("A Bank needs 2 or more buttons: with one button choose Shift."); e.step=4; return renderAll(); }
  return setCreate();
}
function wizBack(){ setSync(); const e=st.setEd; if (e.step>1){ e.step--; e.err=""; } renderAll(); }
function setCreate(){
  setSync(); const e=st.setEd, d=dev(), fail=m=>{ e.err=m; renderSide(); };
  const kind=e.kind||(e.btns.length>1?"bank":"shift"), group=e.group;
  const nb=bankJson(d), members=plainIdsOfSel().filter(id=>!e.btns.includes(id));
  if (!e.btns.length) return fail("Pick at least one button first.");
  if (!members.length) return fail("Select the controls it changes on the photo first.");
  if (nb.some(b=>b.name.toLowerCase()===group.toLowerCase())) return fail("A set called “"+group+"” exists already.");
  const clash=members.map(id=>nb.find(b=>b.members? b.members.includes(id) : new RegExp(b.ids).test(id))).find(Boolean);
  if (clash) return fail("A selected control already belongs to the set “"+clash.name+"”. A control can be switched by one set only.");
  const btnKeys=e.btns.map((id,i)=>{ const k={id, label:e.names[id]}; if (kind==="shift" || i>0) k.ownOnly=true; return k; });   // every new state starts with no numbers
  const nbk={name:group, kind, keys: kind==="shift"? [{label:"Normal"}].concat(btnKeys) : btnKeys, members};
  if (e.req) nbk.requires=e.req;
  nb.push(nbk);
  e.btns.forEach(id=>{ const S=st.shapes[d.key][id]; if (S) S.custom=false; });   // a drawn shape that is now a switch is not "new" any more
  e.reviewed=false;
  finishSet(nb, (kind==="shift"?"Shift set “":"Bank set “")+group+"” made", [], e.btns.length+" button"+(e.btns.length===1?"":"s"));
}
function setSave(){
  setSync(); const e=st.setEd, d=dev(), b0=d.banks[e.bi], fail=m=>{ e.err=m; renderSide(); };
  if (!b0) { st.setEd=null; return renderSide(); }
  const group=(e.group||"").trim();
  if (!group || group.length>40) return fail("Give the group a name (up to 40 characters).");
  if (e.labels.some(l=>!(l||"").trim())) return fail("Every button needs a name.");
  const nb=bankJson(d), b=nb[e.bi];
  if (nb.some((x,i)=>i!==e.bi && x.name.toLowerCase()===group.toLowerCase())) return fail("Another set is called “"+group+"”.");
  b.name=group; b.keys.forEach((k,i)=>{ k.label=e.labels[i].trim(); });
  if (e.req) b.requires=e.req; else delete b.requires;
  const members=plainIdsOfSel(), orig=e.orig, same=members.length===orig.length && members.every(x=>orig.includes(x));
  const extra=[];
  if (!same){
    if (!members.length) return fail("Select the controls it switches (or use Remove set).");
    const clash=members.map(id=>nb.find((x,i)=>i!==e.bi && (x.members? x.members.includes(id) : new RegExp(x.ids).test(id)))).find(Boolean);
    if (clash) return fail("A selected control already belongs to the set “"+clash.name+"”.");
    delete b.ids; b.members=members;
    const gone=orig.filter(x=>!members.includes(x));
    b.keys.forEach(k=>{ if (k.own) gone.forEach(id=>{ delete k.own[id]; }); if (k.own && !Object.keys(k.own).length) delete k.own; });
    if (gone.length) extra.push(gone.length+" control"+(gone.length===1?"":"s")+" ("+esc(gone.slice(0,5).map(ctrlLabelOf).join(", "))+") will no longer be switched: they keep only the plain numbers.");
  }
  e.reviewed=false;
  finishSet(nb, "Set “"+group+"” changed", extra);
}
function setRemoveGo(){
  const e=st.setEd, d=dev(), b0=d.banks[e.bi]; if (!b0){ st.setEd=null; return renderSide(); }
  const nb=bankJson(d), extra=[], state=st.bank[d.key].slice();
  const gone=new Set();
  if (e.ki!=null && nb[e.bi].keys.length>(nb[e.bi].kind==="shift"?2:1) && e.ki>0){
    const k=nb[e.bi].keys.splice(e.ki,1)[0]; if (state[e.bi]===e.ki) state[e.bi]=0; else if (state[e.bi]>e.ki) state[e.bi]--;
    if (k.id) gone.add(k.id);
    extra.push("The button “"+esc(k.label)+"” stops switching; its state is removed.");
  } else {
    const nbtn=nb[e.bi].keys.filter(k=>k.id).length;
    nb[e.bi].keys.forEach(k=>{ if (k.id) gone.add(k.id); });
    nb.splice(e.bi,1); state.splice(e.bi,1);
    extra.push("The set “"+esc(b0.name)+"” is removed. Its button"+(nbtn===1?" is":"s are")+" an ordinary shape on the photo again (one that sends MIDI is mappable again).");
  }
  nb.forEach(b=>{ if (b.requires && gone.has(b.requires)){ extra.push("The set “"+esc(b.name)+"” was only changing together with a removed button; it now always changes."); delete b.requires; } });
  e.reviewed=false; e.pendingState=state;
  const oldJ=bankJson(d), lines=reviewLines(oldJ, nb, extra);
  st.setEd.review={lines, nb, msg:"Set removed", state}; st.setEd.reviewed=true; renderSide();
}
function setReviewOk(){
  const e=st.setEd, r=e.review; if (!r) return;
  const ok=commitBanks(r.nb, r.msg, r.state); st.setEd=null; st.sel.c.clear(); if (ok) renderAll(); else renderSide();
}
$("side").addEventListener("click", e=>{
  const t=e.target.closest("[data-set]"); if (!t || t.disabled) return;
  const [a,x,y]=String(t.dataset.set).split(":");
  if (a==="new" || a==="newsel"){ if (st.setEd && st.setEd.mode==="list") st.setEd=null; return startSetNew(a==="newsel"); }
  if (a==="edit") return startSetEdit(+x);
  if (a==="rmg") return startSetRemove(+x, null);
  if (a==="rmk"){ if (st.setEd) setSync(); return startSetRemove(y!=null? +y : st.setEd.bi, +x); }
  if (a==="rmgo") return setRemoveGo();
  if (a==="wnext") return wizNext();
  if (a==="wback") return wizBack();
  if (a==="create") return setCreate();
  if (a==="save") return setSave();
  if (a==="ok") return setReviewOk();
  if (a==="back"){ if (st.setEd){ st.setEd.review=null; st.setEd.reviewed=false; } return renderSide(); }
  if (a==="cancel"){ st.setEd=null; return renderAll(); }
});
$("side").addEventListener("input", e=>{ if (st.setEd && e.target.closest("#side") && (e.target.id==="wgName"||e.target.id==="seGroup"||e.target.dataset.sklab!=null||e.target.dataset.wn!=null)) setSync(); });
$("side").addEventListener("change", e=>{ if (e.target.name==="seKind" && st.setEd){ setSync(); st.setEd.kind=e.target.value; renderSide(); } else if (e.target.id==="seReq" && st.setEd) setSync(); });
function renderSideKeepFocus(el){   // the "becomes another state of group X" line depends on the group name
  const id=el.id, pos=el.selectionStart; renderSide(); const n=$(id); if (n){ n.focus(); try { n.setSelectionRange(pos,pos); } catch(x){} }
}
$("setsBtn").onclick=()=>{ st.setEd = st.setEd? null : {mode:"list", err:""}; renderAll(); };

/* ---------- events ---------- */
let suppressClick=false, lastSide="c";
document.addEventListener("click", e=>{
  if (suppressClick){suppressClick=false; return;}
  if (!e.target.closest("#cmenu")) hideMenu();
  const t=e.target.closest("[data-p],[data-d],[data-w],[data-c],[data-assign],[data-wassign],[data-pickw],[data-picka],[data-edit],[data-del],[data-tool],[data-draw],[data-cm],#ppSet,#ppClear,#pickCancel,#cleanLinks,#autoOk,#autoCancel,#applyOk,#applyCancel,#edOk,#edCancel,#rgSet,#rgClr,#spSet,#edT,#nsUse,#nsNomap,#nsDel,[data-move]");
  if (!t) return;
  const sh=e.shiftKey||e.ctrlKey||e.metaKey;   // Shift or Ctrl / Cmd click adds / removes one control
  if (t.dataset.cm){if(!t.disabled) runCmd(t.dataset.cm,lastSide); return;}
  if (t.dataset.tool){st.tool=t.dataset.tool; st.arm=null; st.pick=null; if(st.mode) leaveEdit(); return renderAll();}
  if (t.dataset.draw){st.draw = st.draw===t.dataset.draw?"":t.dataset.draw; return renderAll();}
  if (t.dataset.p){st.page=+t.dataset.p; st.sel.w.clear(); st.auto=null; const l=applyPageLink(); if(l) toast("Page "+page().n+" → profile "+l.prof+" (page link)"); return renderAll();}
  if (t.dataset.d){stageDirty(true); st.dev=+t.dataset.d; clearAll(); return renderAll();}
  if (t.id==="ppSet"){ if (isGlob(curProf())) return; const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=curProf(); st.changes.push({kind:"pp",sid,prev,status:"new"}); applyPageLink(); toast("Page "+page().n+" now switches to "+curProf()+" when it opens"); return renderAll();}
  if (t.id==="ppClear"){const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=null; st.changes.push({kind:"pp",sid,prev,status:"new"}); toast("Page "+page().n+" no longer switches the profile"); return renderAll();}
  if (t.id==="cleanLinks"){const removed=orphanLinks(); st.linksGone=true; st.changes.push({kind:"ppclean",removed,status:"new"}); toast("Old page links marked for removal"); return renderAll();}
  if (t.id==="pickCancel"){st.pick=null; return renderAll();}
  if (t.dataset.assign){st.pick={ctrl:ctrlById([...st.sel.c][0]),gesture:t.dataset.assign,q:""}; return renderAll();}
  if (t.dataset.wassign){st.pick={widget:t.dataset.wassign}; return renderAll();}
  if (t.dataset.del){removeMap(binds[+t.dataset.del]); return renderAll();}
  if (t.dataset.move){moveMap(binds[+t.dataset.move]); return renderAll();}
  if (t.dataset.edit){st.edit={b:binds[+t.dataset.edit]}; return renderSide();}
  if (t.id==="rgSet"||t.id==="rgClr"||t.id==="spSet"){
    const b=binds[+t.dataset.b]; if(!b) return;
    const a=b.actions.find(x=>x.range)||b.actions.find(x=>x.id==="Trigger Widget")||b.actions[0], sp=specOf(a);
    if (sp.bad){toast("Can't change: "+sp.bad); return;}
    const ns=Object.assign({}, sp);
    if (t.id==="spSet"){const v=parseFloat(document.getElementById("spV").value); if(!(v>=0.1&&v<=10)){toast("Speed: 0.1 to 10"); return;} ns.speed=v; a.params=Object.assign({}, a.params, {"Relative Control Speed":v});}
    else if (t.id==="rgClr"){ns.range=null; a.range=null;}
    else {const lo=parseFloat(document.getElementById("rgLo").value)/100, hi=parseFloat(document.getElementById("rgHi").value)/100;
      if(!(lo>=0&&hi<=1&&lo<hi)){toast("Min must be below max (0–100 %)"); return;} ns.range=[Math.round(lo*1e4)/1e4, Math.round(hi*1e4)/1e4]; a.range=ns.range;}
    if (ns.keep==null && !ns.make) return;
    a._spec=ns; st.changes.push({kind:"range",b,status:"new"}); toast("Range / speed changed (not saved yet)"); return renderAll();
  }
  if (t.id==="edCancel"){st.edit=null; return renderSide();}
  if (t.id==="edT"){st.pick={retarget:st.edit.b,q:""}; return renderAll();}
  if (t.id==="edOk"){finishEdit({gesture:$("edG").value, wa:$("edW")?$("edW").value:null}); return;}
  if (t.dataset.pickw||t.dataset.picka){const pk=st.pick;
    if (pk.retarget){st.pick=null; st.edit={b:pk.retarget}; finishEdit({target:allT[t.dataset.pickw]}); return;}
    const wa=$("waSel")?$("waSel").value:"Toggle";
    addMap(pk.ctrl, pk.gesture, t.dataset.pickw? allT[t.dataset.pickw] : {action:t.dataset.picka}, wa); st.pick=null; return renderAll();}
  if (t.id==="autoCancel"){st.auto=null; return renderAll();}
  if (t.id==="autoOk"){
    const re=st.autoMode==="remap"; let nr=0;
    if (re){const rs=removalSet(); nr=rs.length; rs.forEach(b=>removeMap(b,true));}
    const aw=autoViewWarn(); let nOk=0;
    st.auto.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); if (addMap(c,g,allT[p.w],defWA(g,allT[p.w]),true)) nOk++;});
    toast((re?"Remap: "+nr+" removed, ":"Automap: ")+nOk+" mapped"+(nOk<st.auto.length? " ("+(st.auto.length-nOk)+" not possible in a global profile)" : "")+" · Undo steps back one by one"+(aw? " · WARNING: "+aw : ""), aw? 10000 : 0); st.auto=null; return renderAll();}
  if (t.id==="applyOk"){ applyNow(); return; }
  if (t.id==="applyCancel"){st.applyView=false; return renderAll();}
  if (t.id==="nsUse"){const S=st.shapes[dev().key], id=t.dataset.id, cid=$("nsSel").value, sh=S[id]; S[cid]={...sh,custom:false,grp:(S[cid]||{}).grp}; delete S[id]; st.sel.c.clear(); toast("Shape now belongs to "+$("nsSel").selectedOptions[0].text.split(" – ")[0]); return renderAll();}
  if (t.id==="nsNomap"){const id=t.dataset.id, lab=$("nsLabel").value.trim()||"Device button"; st.nomap[dev().key].push({id,label:lab,why:"You marked it: the controller handles it itself (no MIDI to Loopy)."}); st.shapes[dev().key][id].custom=false; return renderAll();}
  if (t.id==="nsDel"){delete st.shapes[dev().key][t.dataset.id]; st.sel.c.clear(); return renderAll();}

  if (t.dataset.w){ const key=t.dataset.w; if (allT[key].kind==="text") return; lastSide="w";
    if (st.pick && st.pick.ctrl){const pk=st.pick; addMap(pk.ctrl,pk.gesture,allT[key],$("waSel").value); st.pick=null; return renderAll();}
    if (st.pick && st.pick.retarget){const b=st.pick.retarget; st.pick=null; st.edit={b}; return finishEdit({target:allT[key]});}
    if (st.arm || st.tool==="map") return mapClick("w",key,sh);
    return selectClick("w",key,sh,e.altKey);}
  if (t.dataset.c){ const id=t.dataset.c; lastSide="c";
    if (st.mode) return;                                         // edit mode: pointer events
    const f=fnById(id);
    if (st.setEd && st.setEd.mode==="new" && st.setEd.step===1) return wizPick(id);   // wizard step 1: every click picks / un-picks a button
    if (f && st.setEd){ toast("Finish or cancel the Shift / Bank setup first (right side)."); return; }
    if (st.setEd && st.setEd.mode==="new" && st.setEd.step===4 && ctrlById(id)) return selectClick("c",id,true,e.altKey);   // wizard step 4: a plain click adds / takes away a control (like Shift-click)
    if (f && !ctrlById(id)){ const msg=switchFn(f); st.sel.c.clear(); st.arm=null; st.sel.c.add(id); toast(msg); return renderAll();}
    if (f && st.tool!=="map" && !st.arm && !st.pick){ toast(switchFn(f)); }            // a button that is also a control: the click switches AND selects it
    if (st.nomap[dev().key].some(n=>n.id===id) && !isKeyId(id)){ st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.pick && st.pick.widget){const c=ctrlById(id), g=$("gSel").value, T=allT[st.pick.widget]; if(c) addMap(c,g,T,defWA(g,T)); st.pick=null; return renderAll();}
    if (!ctrlById(id)){st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.arm || st.tool==="map") return mapClick("c",id,sh);
    return selectClick("c",id,sh,e.altKey);}
});
/* a click on a function key (Shift / Bank button, APC Shift layer, APC encoder set): switch its state. Returns the text for the toast. */
function switchFn(f){
  const d=dev(), K=d.key;
  if (f.act==="bank"){
    if (!f.reqOn){ const rk=fnById(f.req); return (rk? rk.label : "The other button")+" must be on first: "+f.name+" only changes while it is on."; }
    const cur=effBank(d,f.bi); st.bank[K][f.bi]= (f.shift && cur===f.n-1)? 0 : f.n-1;
    const bk=d.banks[f.bi], now=effBank(d,f.bi);
    return (f.shift && now===0)? f.name+": back to the normal set" : f.name+": "+((bk.keys[now]||{}).label||f.label)+" – the shapes now show that set's own controls";
  }
  if (f.act==="layer"){ st.layer[K]= st.layer[K]==="shift"?"base":"shift"; return "Layer: "+(st.layer[K]==="shift"?"Shift":"Normal"); }
  st.kset[K]=f.n; return "Encoders: "+setName(f.n);
}
function mapClick(side,id,shift){
  if (side==="c" && (ctrlById(id)||{}).noNum){ toast(NONUM_MSG, 7000); return; }
  const a=st.arm;
  if (!a || a.side===side){
    if (a && shift){a.ids.has(id)?a.ids.delete(id):a.ids.add(id);} else st.arm={side,ids:new Set([id]),more:new Set()};
    return renderAll();}
  if (shift){a.more.has(id)?a.more.delete(id):a.more.add(id); return renderAll();}
  a.more.add(id); commitMap();
}
function finishEdit({gesture,wa,target}){
  if (target && isGlob(curProf())){ const why=globWhyNot(target); if (why){ st.edit=null; st.pick=null; toast(why, 7000); return renderAll(); } }
  const old=st.edit.b, i=binds.indexOf(old); if(i<0){st.edit=null; return renderAll();}
  const pic=CM.pictures[old.device], base=pic.controls.find(c=>c.kind===old.msg.type&&c.num===old.msg.num&&c.ch===old.msg.ch);
  const m=maskOf(old), c={...base, layer:old.layer||"", bit:m||0};
  const a0=old.actions[0], t0=(a0.targets||[])[0];
  const g = gesture || GEST[old.msg.gesture];
  const tgt = target || (t0&&!t0.gone? allT[keysOfT(t0)[0]] : null);
  let nw;
  if (tgt) nw=newBinding(c,g,tgt,wa||(target?defWA(g,tgt):a0.wa)||defWA(g,tgt));
  else {nw=newBinding(c,g,{action:a0.id},""); nw.actions=old.actions;}
    nw.prof=old.prof; nw.dev=old.dev; nw.layer=old.layer||"";
  if (old.glob){ nw.glob=old.glob; nw.dev=""; nw.ro=old.ro;       // a global profile's row: keep its link to the file's action (only while the trigger is the same)
    const g0=a0._g;
    if (g0 && !g0.ro){ const g1 = nw.trig===old.trig? g0 : Object.assign({}, g0, {j:null, o:null}); nw.actions=nw.actions.map((x,i)=>i===0? Object.assign({}, x, {_g:g1}) : x); } }
  if (nw.trig===old.trig && a0._spec && a0._spec.keep!=null && nw.actions[0]!==a0 && nw.actions[0].id===a0.id) {
    nw.actions[0]._keep=a0._spec.keep; nw.actions[0].params=a0.params; }
  binds.splice(i,1,nw); st.changes.push({kind:"edit",old,nw,idx:i,status:"new"}); st.edit=null;
  toast("Mapping changed"); renderAll();
}
/* ---------- R6 writing: v2 rows -> hw_set specs per (profile, device file, trigger) -> drafts in the editor ----------
   Mirrors lib\hw_set.py: what it would refuse is marked here and left out ("format unknown – not written"). */
const MAKE_OF = {"Track Play/Stop":"clip_play","Track Record/Stop":"clip_record","Clear Track":"clip_clear"};
const WIDGET_WA = {ButtonWidget:["Press","Release","Long Press","Hold","Double-Tap","Toggle"], SliderWidget:["Value"], XYPadWidget:["Y-Value"]};
const CELL_TYPES = new Set(["ButtonGridWidget","ClipSlicerWidget"]);
const RE_NEW = /^(?:9[0-9a-f][0-7][0-9a-f]7f(?:#0001)?|(?:[hd]:)?9[0-9a-f][0-7][0-9a-f]|b[0-9a-f][0-7][0-9a-f](?:7f)?|(?:r:)?b[0-9a-f][0-7][0-9a-f]#000[2468])$/;
const FILE_TRIGS = new Set((LP.bindings||[]).map(b=>b.dev+"\u0000"+b.trig));     // every trigger the file holds, per device file
const keyOf = b=>"set\u0000"+b.prof+"\u0000"+b.dev+"\u0000"+b.trig;
const widgetType = id=>{for (const p of CM.pages) for (const it of p.items) if (it.id===id) return it.type; return null;};
const typeName = typ=>kname(String(typ||"").replace("Widget","").toLowerCase());
function specOf(a){                       // one action -> one hw_set spec, or {bad: reason}
  if (a._spec) return a._spec;            // untouched (from the file, or already staged)
  const t=(a.targets||[])[0];
  if (!t || t.id==null) return {bad:"no target"};
  if (a.id==="Trigger Widget"){
    const typ=widgetType(t.id), wa=t.cell!=null? "Press#"+t.cell : a.wa;
    if (CELL_TYPES.has(typ)) { if (t.cell==null) return {bad:"a "+typeName(typ)+" needs one cell"}; }
    else if (!(WIDGET_WA[typ]||[]).includes(wa)) return {bad:"“"+wa+"” is not a widget action Loopy sends to a "+typeName(typ)};
    return a._keep!=null? {keep:a._keep, subj:"#"+t.id, wa} : {make:"trigger", subj:"#"+t.id, wa};
  }
  if (MAKE_OF[a.id]) return a._keep!=null? {keep:a._keep, subj:"#"+t.id} : {make:MAKE_OF[a.id], subj:"#"+t.id};
  return {bad:"“"+a.id+"” can not be made here yet"};
}
function whyNotWritten(b){               // null = writable; else a short reason
  if (b.glob){ const g=GPI(b.glob); if (!g.orig.has(b.trig) && !RE_NEW.test(b.trig)) return "a trigger form this editor may not create in a global profile";
    for (const a of b.actions){ const s=globSpec(a); if (s.bad) return s.bad; } return null; }
  if (!b.dev) return "this profile has no "+b.device+" file yet";
  const known = FILE_TRIGS.has(b.dev+"\u0000"+b.trig);
  if (!known && !RE_NEW.test(b.trig)) return "a trigger form this editor may not create yet";
  for (const a of b.actions){ const s=specOf(a); if (s.bad) return s.bad; }
  return null;
}
const notWritten = b=>{const w=whyNotWritten(b); return w? `<span class="chip bad" title="${esc(w)}">format unknown – not written</span>` : "";};
/* the keys changed since the view opened, and their full new spec lists (rows of one key, in order) */
function touchedKeys(list){
  const ks=new Set();
  list.forEach(c=>[c.b,c.old,c.nw].forEach(b=>{if(b && b.trig!=null && !b.glob) ks.add(keyOf(b));}));
  return ks;
}
function specsFor(k){
  const rows=binds.filter(b=>keyOf(b)===k);
  return {rows, bad: rows.map(whyNotWritten).find(Boolean)||null, specs: rows.flatMap(b=>b.actions.map(specOf))};
}
function saveMappings(list){             // -> {n, skipped:[reason]}
  const out={n:0, skipped:[]};
  if (!API) return out;
  const groups={}, devOf={}, gt={};
  list.forEach(c=>[c.b,c.old,c.nw].forEach(b=>{ if(!b) return; if (b.glob){ (gt[b.glob]=gt[b.glob]||new Set()).add(b.trig); return; } devOf[keyOf(b)]=b.device; }));
  touchedKeys(list).forEach(k=>{
    const [, prof, dv, trig]=k.split("\u0000"), r=specsFor(k);
    if (r.bad){ out.skipped.push(trig+": "+r.bad); return; }
    if (!dv || dv==="undefined") return;
    const g=prof+"\u0000"+devOf[k];
    (groups[g]=groups[g]||[]).push({dev:dv, trig, specs:r.specs});
  });
  Object.entries(groups).forEach(([pd, ch])=>{const [prof, device]=pd.split("\u0000"); API.stageFor(prof, device, ch); out.n+=ch.length;});
  Object.entries(gt).forEach(([path, trigs])=>{ const r=stageGlobalFor(GPI(path), [...trigs]); out.n+=r.n; out.skipped.push(...r.skipped); });   // global profiles: edits for the NEW copy
  return out;
}
function doSave(){
  const list=st.changes.filter(c=>c.status==="new"); if (!list.length) return {n:0, skipped:[]};
  const r=saveMappings(list); savePageLinks();
  list.forEach(c=>c.status="saved");
  toast(r.n+" trigger"+(r.n===1?"":"s")+" applied"+(r.skipped.length?" · "+r.skipped.length+" will not be written (format unknown)":"")+". Nothing is in the file until you save.");
  return r;
}
const shapesDirtyAny = ()=>Object.values(st.shapesDirty).some(Boolean);
function outList(){ try { return (API && API.outList && API.outList()) || []; } catch(e){ return []; } }   // numbers, Shift / Bank sets and shapes already staged in the editor since this page opened
const leaveCount = ()=>st.changes.filter(c=>c.status!=="applied").length;
function applyNow(){      // the one Apply: mappings -> drafts, shapes -> staged, then into the Changes list (closes this page)
  doSave(); stageDirty(true);
  st.changes.forEach(c=>{if(c.status!=="applied") c.status="applied";}); st.applyView=false;
  API.applyAndPush();
}
/* Close / leaving the page with something not applied: ask. Nothing is lost silently. */
function closeView(){
  const n=leaveCount(), sh=shapesDirtyAny(), o=outList().length;
  if (!n && !sh && !o) return API.close();
  $("leaveTxt").textContent=(n? n+" mapping change"+(n===1?" is":"s are")+" not applied yet. ":"")+(sh? "Shape changes are not applied yet. ":"")+(o? o+" number / Shift / Bank / shape change"+(o===1?" is":"s are")+" not applied yet. ":"")+"Apply them to the editor's Changes list, or throw them away?";
  $("leaveDlg").style.display="flex";
}
document.addEventListener("keydown", e=>{
  if (e.key==="Escape"){hideMenu(); if (st.arm||st.pick||st.auto||st.draw||st.edit||st.applyView||st.setEd){st.setEd=null; st.arm=null; st.pick=null; st.auto=null; st.draw=""; st.edit=null; st.applyView=false;} else if (st.sel.c.size||st.sel.w.size) {st.sel.c.clear(); st.sel.w.clear();} else return closeView(); renderAll();}
  if (e.key==="Enter" && st.arm && st.arm.more.size) commitMap();
  const tg=e.target||{}, typing = /^(TEXTAREA|SELECT)$/.test(tg.tagName||"") || (tg.tagName==="INPUT" && !/^(range|checkbox|radio|button|submit|file)$/i.test(tg.type||"text"));   // a slider or checkbox that still has the focus is not typing
  if ((e.ctrlKey||e.metaKey) && !typing && (st.mode==="edit" || e.key.toLowerCase()==="z")){
    const k=e.key.toLowerCase();
    if (k==="c"){ e.preventDefault(); copyShapes(); }
    else if (k==="v"){ e.preventDefault(); pasteShapes(); }
    else if (k==="z" && !e.shiftKey && canUndoShapes()){ e.preventDefault(); undoShapes(); }
  }
  /* Delete removes the selected shapes in every mode (Backspace only in Edit shapes), never while typing or while a mapping is being picked */
  if ((e.key==="Delete"||e.key==="Backspace") && !typing && !e.ctrlKey && !e.metaKey && !e.altKey){
    if (st.mode==="edit"){ e.preventDefault(); e.stopPropagation(); deleteSelectedShapes(); }
    else if (e.key==="Delete" && st.sel.c.size && !st.arm && !st.pick && !st.auto){ e.preventDefault(); e.stopPropagation(); deleteSelectedShapes(); }
    else if (e.key==="Backspace") e.preventDefault();       // no "back" navigation by accident
  }
});
document.addEventListener("change", e=>{
  if (e.target.dataset.hide) document.body.classList.toggle(e.target.dataset.hide, !e.target.checked);
  if (e.target.id==="shType" && e.target.value){const S=st.shapes[dev().key]; selShapeIds().forEach(sid=>{S[sid].type=e.target.value; if (S[sid].type==="encoder") S[sid]=squareUp(S[sid]);}); st.shapesDirty[dev().key]=true; renderCtrl();}
});
const numEdited = e=>{ if (e.target.id==="mnScope"){ st.multiScope=e.target.value; st.multiScopeSel=selSig(); delete st.multi; st.multiKey=null; st.numPrev=null; st.orderPicked=null; return renderAll(); }
  if (!e.target.closest(".numed")) return;
  if (e.target.id==="mnOrder") st.orderPicked=e.target.value;           /* his own choice: kept for this selection */
  if (e.target.closest("#multiEd")) multiPreview(); else numPreview(); };
$("side").addEventListener("input", numEdited);
$("side").addEventListener("change", numEdited);
$("side").addEventListener("click", e=>{ if (e.target.id==="numApply") applyNumbers(); else if (e.target.id==="mnApply") applyMulti(); else if (e.target.id==="ownApply") applyOwn(false); else if (e.target.id==="ownBack") applyOwn(true); else if (e.target.id==="mnBack") applyMulti(true); });
const ownEdited = e=>{ if (e.target.closest(".ownmsg")) ownPreview(); };
$("side").addEventListener("input", ownEdited); $("side").addEventListener("change", ownEdited);
$("promptCancel").onclick=()=>{st.arm=null; st.pick=null; renderAll();};
$("promptGo").onclick=()=>commitMap();
/* ---------- profile New / Copy / Rename / Delete (the parent's own functions, window.CTRL_API.profileOps) ----------
   They change the editor's drafts (Changes list, undo, save), then the page is reloaded from the editor so every
   list reads the new state. Unsaved mapping / shape edits of this view must be saved first (they would be lost by the reload). */
const PO = API && API.profileOps, pf = {what:null, name:""};
function renderProfOps(cur){
  const box=$("profOps"); if (!box) return;
  if (!PO){ box.style.display="none"; return; }
  if (isGlob(cur)){   // a global profile is a file outside the project: only what the code can do safely is offered
    $("pNew").disabled = false; $("pNew").title="Make a new, empty project profile";
    ["pCopy","pRen","pDel"].forEach(id=>{ $(id).disabled=true; });
    $("pCopy").title="A global profile is copied by saving: type the name of the copy in the side panel.";
    $("pRen").title="A global profile cannot be renamed here: it is a file outside the project.";
    $("pDel").title="A global profile cannot be deleted here: it is a file outside the project.";
    return;
  }
  const inf = cur? PO.info(cur) : null, none = !inf;
  $("pNew").disabled = false; $("pNew").title="Make a new, empty controller profile (a draft until you save to the project file)";
  $("pCopy").disabled = none || inf.source==null; $("pRen").disabled = none || inf.busy; $("pDel").disabled = none || inf.busy;
  $("pCopy").title = none? "Select a profile first" : inf.source==null? "A new empty profile has nothing to copy yet" : "Copy the selected profile as it is saved in the file";
  $("pRen").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Rename the selected profile";
  $("pDel").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Delete the selected profile";
}
function profFormOpen(what){
  stageDirty(true);
  if (st.changes.some(c=>c.status==="new") || Object.values(st.shapesDirty).some(Boolean)) return toast("Apply your changes first (or undo them): changing profiles reloads this view.");
  const cur=curProf(), inf=cur? PO.info(cur) : null;
  if (what!=="new" && !inf) return toast("Select a profile first.");
  pf.what=what; pf.name=inf? inf.name : "";
  $("pfErr").textContent=""; $("profForm").style.display="flex"; $("pfDevs").innerHTML=""; $("pfName").style.display="";
  $("pfOk").className="primary";
  if (what==="delete"){ $("pfName").style.display="none"; $("pfOk").className="danger"; $("pfOk").textContent="Delete";
    $("pfLabel").textContent="Delete profile \u201C"+inf.name+"\u201D with all its bindings?"+(inf.refs&&inf.state!=="new"? " "+inf.refs+" page-switch action(s) in the project name it; they are removed or updated." : "")+" (A draft: you can undo it.)"; }
  else {
    $("pfOk").textContent = what==="new"? "Create" : what==="copy"? "Copy" : "Rename";
    $("pfLabel").textContent = what==="new"? "New empty profile, name:" : what==="copy"? "Name of the copy of \u201C"+inf.name+"\u201D:" : "New name for \u201C"+inf.name+"\u201D:";
    $("pfName").value = what==="copy"? (inf.name+" copy").slice(0,60) : what==="rename"? inf.name : "";
    if (what==="new") $("pfDevs").innerHTML = PO.devices().map(d=>`<label><input type="checkbox" data-nd="${esc(d.dev)}" ${/APC/.test(d.dev)?"checked":""}> ${esc(d.label)}</label>`).join("") || '<span class="hint">No MIDI controller is known in this project.</span>';
    $("pfName").focus(); $("pfName").select();
  }
}
function profFormClose(){ $("profForm").style.display="none"; pf.what=null; }
function profFormGo(){
  const what=pf.what; if (!what) return;
  let res;
  if (what==="new") res = PO.create($("pfName").value, [...document.querySelectorAll("#pfDevs [data-nd]")].filter(x=>x.checked).map(x=>x.dataset.nd));
  else res = PO.run(what, pf.name, $("pfName").value);
  if (res.error){ $("pfErr").textContent=res.error; return; }
  const name = what==="delete"? null : $("pfName").value.trim() || pf.name;
  API.reopen({page:st.page, dev:st.dev, prof:name});
}
$("pNew").onclick=()=>profFormOpen("new"); $("pCopy").onclick=()=>profFormOpen("copy");
$("pRen").onclick=()=>profFormOpen("rename"); $("pDel").onclick=()=>profFormOpen("delete");
$("pfNo").onclick=profFormClose; $("pfOk").onclick=profFormGo;
$("pfName").addEventListener("keydown", e=>{ if (e.key==="Enter"){ e.preventDefault(); profFormGo(); } else if (e.key==="Escape"){ e.stopPropagation(); profFormClose(); } });
$("profSel").onchange=e=>{
  const v=e.target.value; if (!v) return;
  if (v==="\u0001open"){ openFormShow("edit"); return renderAll(); }
  st.prof[dev().key]=v; st.profWhy[dev().key]="chosen by hand"; st.arm=null; st.pick=null; st.auto=null; st.edit=null; renderAll();};
/* View dropdown + "Open another file…" */
$("viewBtn").onclick=e=>{ e.stopPropagation(); st.vwOpen=!st.vwOpen; renderViewPanel(); };
document.addEventListener("click", e=>{ if (st.vwOpen && !e.target.closest("#viewDD")){ st.vwOpen=false; renderViewPanel(); } });
$("viewPanel").addEventListener("change", e=>{ const n=e.target.dataset && e.target.dataset.vw; if (n==null) return; setViewTick(dev().key, n, e.target.checked); st.arm=null; st.auto=null; renderAll(); });
$("viewPanel").addEventListener("click", e=>{ if (e.target.id==="vwOpen"){ st.vwOpen=false; openFormShow("view"); renderAll(); } });
let ofMode="view";
function openFormShow(mode){ ofMode=mode; $("ofErr").textContent=""; $("openForm").style.display="flex"; $("ofPath").focus(); }
function openFormGo(){ const r=openOtherFile($("ofPath").value, ofMode); if (r.error){ $("ofErr").textContent=r.error; return; }
  $("openForm").style.display="none"; $("ofPath").value=""; toast("Opened global profile “"+r.g.name+"”"); renderAll(); }
$("ofOk").onclick=openFormGo; $("ofNo").onclick=()=>{ $("openForm").style.display="none"; renderAll(); };
$("ofPath").addEventListener("keydown", e=>{ if (e.key==="Enter"){ e.preventDefault(); openFormGo(); } else if (e.key==="Escape"){ e.stopPropagation(); $("openForm").style.display="none"; } });
$("lblChk").onchange=()=>renderCtrl();
$("warnChk").onchange=()=>document.body.classList.toggle("nowarn", !$("warnChk").checked);
$("opa").oninput=()=>{$("img").style.opacity=$("opa").value/100;};
$("wsBtn").onclick=()=>{document.body.classList.add("wshapes"); $("wsBtn").classList.add("on"); $("bbBtn").classList.remove("on");};
$("bbBtn").onclick=()=>{document.body.classList.remove("wshapes"); $("bbBtn").classList.add("on"); $("wsBtn").classList.remove("on");};
$("layoutBtn").onclick=()=>{st.stack=!st.stack; $("pagePane").style.flexBasis="46%"; renderAll();};
$("undoBtn").onclick=()=>{
  if (undoShapes()) return;
  let k=st.changes.length-1; while(k>=0&&st.changes[k].status==="applied") k--; if(k<0) return;
  const c=st.changes.splice(k,1)[0];
  if (c.kind==="add") binds.splice(binds.indexOf(c.b),1);
  else if (c.kind==="del") binds.splice(Math.min(c.idx,binds.length),0,c.b);
  else if (c.kind==="edit") binds.splice(binds.indexOf(c.nw),1,c.old);
  else if (c.kind==="pp") { if (c.prev===undefined) delete st.pageProf[c.sid]; else st.pageProf[c.sid]=c.prev; }
  else if (c.kind==="ppclean") st.linksGone=false;
  if (c.status==="saved") { saveMappings([c]); savePageLinks(); }   // the drafts follow the undo
  toast("Undone: "+chText(c)); renderAll();};
$("applyBtn").onclick=()=>{ if (!leaveCount() && !outList().length) return applyNow(); clearAll(); st.applyView=true; renderAll(); };
$("leaveApply").onclick=()=>{ $("leaveDlg").style.display="none"; applyNow(); };
$("leaveDiscard").onclick=()=>{ $("leaveDlg").style.display="none"; try { API.outDiscard && API.outDiscard(); } catch(e){} API.close(); };
$("leaveStay").onclick=()=>{ $("leaveDlg").style.display="none"; };
$("closeBtn").onclick=()=>closeView();
$("autoMapBtn").onclick=()=>{buildAuto("auto"); renderAll();};
/* every way out of Edit shapes (Done, the button itself, Select / Map, another controller, Close) puts the edited shapes into the changes */
function leaveEdit(){ st.mode=""; st.draw=""; st.fit=false; stageDirty(); }
$("editBtn").onclick=()=>{ if (st.mode) leaveEdit(); else st.mode="edit"; st.draw=""; st.fit=false; st.arm=null; st.pick=null; st.sel.w.clear(); renderAll();};
const normShapes = S=>{ const out={}; for (const id in S){ const o=S[id]; out[id]={x:o.x,y:o.y,w:o.w,h:o.h,type:o.type||"button"}; if (o.grp) out[id].grp=o.grp; if (o.label) out[id].label=o.label; } return out; };
function stageDirty(quiet){   // stages every controller whose shapes were edited
  DEVICES.forEach(d=>{ if (st.shapesDirty[d.key]) saveShapes(d, quiet); });
}
function saveShapes(d, quiet){   // stages the shapes as a pending change of the editor page; nothing is written here
  d = d || dev(); const out=normShapes(st.shapes[d.key]);
  if (!API || !API.stageShapes) return toast("This editor page cannot take shape changes (reload the editor).");
  const cur={shapes:out, crop:st.crop[d.key], hidden:[...st.hidden[d.key]].filter(id=>id in out)};
  const base={shapes:normShapes(d.shapes0), crop:Object.assign({x:0,y:0,w:100,h:100}, d.crop0||{}), hidden:[...d.hidden0].filter(id=>id in d.shapes0)};
  let n; try { n=API.stageShapes(d.key, cur, base, d.short); } catch(e){ return toast("Shapes were NOT kept: "+e); }
  st.shapesDirty[d.key]=false;
  if (!quiet) toast(n ? "Shapes of the "+d.short+" are in the editor's changes · Apply, then save · they apply to all projects" : "The shapes of the "+d.short+" are the same as in the file: nothing to save");
}
(function(){ let n={}; try { n=(API && API.newItems && API.newItems())||{}; } catch(e){} const k=(n.widgets||0)+(n.pages||0);
  if (k) setTimeout(()=>toast(k+" new widget(s) / page(s) you made in this session have no id yet, so they are not in the lists here. Save first, then map them."), 400); })();
$("editDone").onclick=()=>{ leaveEdit(); renderAll(); };
$("fitBtn").onclick=()=>{st.fit=!st.fit; st.draw=""; renderAll();};
$("cropBtn").onclick=()=>{st.mode = st.mode==="crop"?"edit":"crop"; if (st.mode==="crop") st.crop[dev().key]={x:0,y:0,w:100,h:100}; renderAll();};
$("restoreBtn").onclick=()=>restoreShapes();
$("autoBtn").onclick=()=>{st.shapes[dev().key]=JSON.parse(JSON.stringify(dev().shapes0)); st.hidden[dev().key]=new Set(dev().hidden0); st.shapeUndo[dev().key]=[]; st.shapesDirty[dev().key]=false; saveShapes(); renderAll();};
$("upBtn").onclick=()=>$("upFile").click();
$("upFile").onchange=e=>{const f=e.target.files[0]; if(!f) return; const u=URL.createObjectURL(f); const im=new Image(); im.onload=()=>{dev().upload=u; dev().ar=im.width/im.height; st.crop[dev().key]={x:0,y:0,w:100,h:100}; renderCtrl(); toast("Image loaded. Use Crop, then Fit groups.");}; im.src=u;};

/* drag: splitter, marquee (any empty space), shape move / scale, group corners, crop, draw */
let drag=null;
const pct=(ev)=>{const r=$("inner").getBoundingClientRect(); return {x:(ev.clientX-r.left)/r.width*100, y:(ev.clientY-r.top)/r.height*100};};
document.addEventListener("pointerdown", ev=>{
  if (ev.button!==0) return;
  if (!ev.target.closest("#cmenu")) hideMenu();
  if (ev.target.id==="split"){drag={k:"split"}; ev.preventDefault(); return;}
  const S=st.shapes[dev().key], inEdit = st.mode==="edit";
  if (inEdit && st.fit && ev.target.classList.contains("h")){drag={k:"grp",g:ev.target.dataset.g,corner:ev.target.dataset.corner,box:groupBoxes(S)[ev.target.dataset.g],orig:JSON.parse(JSON.stringify(S))}; ev.preventDefault(); return;}
  if (inEdit && ev.target.classList.contains("th")){const ids=selShapeIds(); drag={k:"scale",dir:ev.target.dataset.th,ids,b:bboxOf(S,ids),orig:JSON.parse(JSON.stringify(S))}; ev.preventDefault(); return;}
  if (inEdit && st.draw && ev.target.closest("#inner")){drag={k:"draw",p0:pct(ev)}; const r=document.createElement("div"); r.id="drawRect"; if(st.draw==="encoder") r.style.borderRadius="50%"; $("inner").appendChild(r); ev.preventDefault(); return;}
  if (inEdit && ev.target.closest(".s")){const id=ev.target.closest(".s").dataset.c, was=st.sel.c.has(id);
    if (!was){ if(!ev.shiftKey) st.sel.c.clear(); st.sel.c.add(id); st.selHow.set(id,"click"); }
    drag={k:"move",id,was,shift:ev.shiftKey,p0:pct(ev),ids:selShapeIds(),orig:JSON.parse(JSON.stringify(S)),moved:false};
    if (!was) renderAll();
    ev.preventDefault(); return;}
  if (st.mode==="crop" && ev.target.closest("#inner")){drag={k:"crop",p0:pct(ev)}; const r=document.createElement("div"); r.id="cropRect"; $("inner").appendChild(r); ev.preventDefault(); return;}
  const inPage=ev.target.closest("#pagePane"), inCtrl=ev.target.closest("#ctrlBox");
  if (st.mode!=="crop" && !st.draw && (inPage||inCtrl) && !ev.target.closest(".s,.w,button,input,select,label,.th,.h")){
    drag={k:"marq",side:inCtrl?"c":"w",x0:ev.clientX,y0:ev.clientY,add:ev.shiftKey||ev.ctrlKey||ev.metaKey,moved:false}; ev.preventDefault();}
});
document.addEventListener("pointermove", ev=>{
  if (!drag) return;
  if (drag.k==="split"){const w=$("work").getBoundingClientRect(); const f= st.stack? (ev.clientY-w.top)/w.height : (ev.clientX-w.left)/w.width;
    $("pagePane").style.flexBasis=Math.min(85,Math.max(15,f*100))+"%"; renderPage(); renderCtrl(); return;}
  if (drag.k==="marq"){const m=$("marq"), x=Math.min(ev.clientX,drag.x0), y=Math.min(ev.clientY,drag.y0), w=Math.abs(ev.clientX-drag.x0), h=Math.abs(ev.clientY-drag.y0);
    if (w+h>6) drag.moved=true; if(!drag.moved) return; Object.assign(m.style,{display:"block",left:x+"px",top:y+"px",width:w+"px",height:h+"px"}); drag.r={x1:x,y1:y,x2:x+w,y2:y+h}; return;}
  const p=pct(ev), S=st.shapes[dev().key];
  if (drag.k==="move"){const dx=p.x-drag.p0.x, dy=p.y-drag.p0.y; if(Math.abs(dx)+Math.abs(dy)>0.3) drag.moved=true; if(!drag.moved) return;
    drag.ids.forEach(sid=>{const o=drag.orig[sid]; S[sid]={...o,x:o.x+dx,y:o.y+dy};}); st.shapesDirty[dev().key]=true; renderCtrl(); return;}
  if (drag.k==="scale"){const b=drag.b, d=drag.dir, nb={...b};
    if (d.includes("w")) nb.x1=Math.min(p.x,b.x2-0.5); if (d.includes("e")) nb.x2=Math.max(p.x,b.x1+0.5);
    if (d.includes("n")) nb.y1=Math.min(p.y,b.y2-0.5); if (d.includes("s")) nb.y2=Math.max(p.y,b.y1+0.5);
    const axes=/[ew]/.test(d)&&/[ns]/.test(d)? "xy" : /[ew]/.test(d)? "x" : "y";
    drag.ids.forEach(sid=>{S[sid]=scaled(drag.orig[sid], b, nb, axes);}); st.shapesDirty[dev().key]=true; renderCtrl(); return;}
  if (drag.k==="grp"){const b=drag.box; let nb={...b};
    if (drag.corner==="a"){nb.x1=Math.min(p.x,b.x2-1); nb.y1=Math.min(p.y,b.y2-1);} else {nb.x2=Math.max(p.x,b.x1+1); nb.y2=Math.max(p.y,b.y1+1);}
    b.ids.forEach(id=>{S[id]=scaled(drag.orig[id], b, nb, "xy");}); st.shapesDirty[dev().key]=true;
    renderCtrl(); return;}
  if (drag.k==="crop"||drag.k==="draw"){const r=$(drag.k==="crop"?"cropRect":"drawRect"); if(!r) return; const x=Math.min(p.x,drag.p0.x), y=Math.min(p.y,drag.p0.y);
    drag.r={x,y,w:Math.abs(p.x-drag.p0.x),h:Math.abs(p.y-drag.p0.y)};
    Object.assign(r.style,{left:x+"%",top:y+"%",width:drag.r.w+"%",height:drag.r.h+"%"});}
});
document.addEventListener("pointerup", ev=>{
  const d=drag; drag=null; if(!d) return;
  if (d.k==="marq"){$("marq").style.display="none"; suppressClick=true;
    const set=st.sel[d.side];
    if (!d.moved){ if(!d.add) set.clear(); st.auto=null; return renderAll(); }
    if (!d.add) set.clear();
    const hit=e=>{const r=e.getBoundingClientRect(); return r.left<d.r.x2&&r.right>d.r.x1&&r.top<d.r.y2&&r.bottom>d.r.y1;};
    if (d.side==="w") document.querySelectorAll(".w[data-w]").forEach(e=>{const k=e.dataset.w; if(allT[k].kind!=="text"&&hit(e)) set.add(k);});
    else {   // boxed controls join the selection in picture order (left to right, top to bottom)
      const hits=[]; document.querySelectorAll(".s[data-c]").forEach(e=>{const id=e.dataset.c; if((st.mode==="edit"||ctrlById(id))&&hit(e)) hits.push(id);});
      pictureSort(hits).forEach(id=>{ if (!set.has(id)){ set.add(id); st.selHow.set(id,"box"); } }); }
    st.auto=null; lastSide=d.side; return renderAll();}
  if (d.k==="move"){suppressClick=true;
    if (!d.moved && d.was && d.shift){st.sel.c.delete(d.id);}
    else if (!d.moved && d.was && !d.shift){st.sel.c.clear(); st.sel.c.add(d.id);}
    return renderAll();}
  if (d.k==="scale"||d.k==="grp"){suppressClick=true; return renderAll();}
  if (d.k==="draw" && d.r && d.r.w>0.8 && d.r.h>0.8){suppressClick=true; let id; do { id="shape_"+(++st.newShape); } while (id in st.shapes[dev().key]); const r=d.r;
    let o={x:r.x,y:r.y,w:r.w,h:r.h,type:st.draw,custom:true}; if (st.draw==="encoder") o=squareUp(o);
    st.shapes[dev().key][id]=o; st.shapesDirty[dev().key]=true; st.sel.c.clear(); st.sel.c.add(id); st.draw=""; return renderAll();}
  if (d.k==="draw"){const r=$("drawRect"); r&&r.remove(); return;}
  if (d.k==="crop" && d.r && d.r.w>3 && d.r.h>3){
    st.crop[dev().key]={x:Math.max(0,d.r.x),y:Math.max(0,d.r.y),w:Math.min(100,d.r.w),h:Math.min(100,d.r.h)}; st.mode="edit"; st.shapesDirty[dev().key]=true; toast("Cropped. Shapes keep their place on the photo.");
    return renderAll();}
  if (d.k==="crop"){const r=$("cropRect"); r&&r.remove();}
});
window.addEventListener("resize", ()=>{renderPage(); renderCtrl();});
try { const R = PW.CTRL_REOPEN; if (R){ PW.CTRL_REOPEN = null; PW.CTRL_REOPEN_PROF = R.prof || null;   // coming back from a profile change: same page, controller and profile
  if (R.page>=0 && R.page<CM.pages.length) st.page=R.page; if (R.dev>=0 && R.dev<DEVICES.length) st.dev=R.dev; } } catch(e){}
applyPageLink();
try { const R2 = PW.CTRL_REOPEN_PROF; if (R2 && profilesOf(dev().key).includes(R2)){ st.prof[dev().key]=R2; st.profWhy[dev().key]="chosen by hand"; } PW.CTRL_REOPEN_PROF = null; } catch(e){}
/* ---------- Export as CSV: the profiles in the FILES (project + global), one CSV next to the project file ---------- */
const csvPost = body=>gPost("", body, "/api/ctrl_csv");
function csvOpen(){
  const r = csvPost({op:"list"}), box = $("csvList");
  $("csvRes").textContent = "";
  if (!r || !r.ok){ box.innerHTML = ""; $("csvRes").textContent = (r && r.error) || "The editor server did not answer."; }
  else box.innerHTML = r.items.map(it=>`<label><input type="checkbox" data-csv="${esc(it.id)}" checked> ${esc(it.name)} <span class="hint">· ${it.kind==="global"?"global":"project"} · ${esc(it.controller)} · ${it.count} action${it.count===1?"":"s"}</span></label>`).join("") || '<div class="hint">No profiles found.</div>';
  const pend = leaveCount() + (shapesDirtyAny()?1:0) + outList().length;
  $("csvNote").textContent = pend? "You have changes that are not applied yet. They are not in the file, so they are not in the CSV." : (st.changes.length? "Applied changes are not saved to the project file yet: they are not in the CSV until you save." : "");
  $("csvDlg").style.display = "flex";
}
const csvTicks = on=>document.querySelectorAll("#csvList [data-csv]").forEach(i=>{ i.checked = on; });
$("csvBtn").onclick = csvOpen;
$("csvAll").onclick = ()=>csvTicks(true);
$("csvNone").onclick = ()=>csvTicks(false);
$("csvNo").onclick = ()=>{ $("csvDlg").style.display = "none"; };
$("csvGo").onclick = ()=>{
  const ids = [...document.querySelectorAll("#csvList [data-csv]")].filter(i=>i.checked).map(i=>i.dataset.csv);
  if (!ids.length){ $("csvRes").textContent = "Tick at least one profile."; return; }
  const r = csvPost({op:"export", ids});
  $("csvRes").textContent = r && r.ok ? "Written: "+r.file+" ("+r.rows+" rows, "+r.profiles+" profile"+(r.profiles===1?"":"s")+") next to the project file." : ((r && r.error) || "The editor server did not answer.");
};
renderAll();
