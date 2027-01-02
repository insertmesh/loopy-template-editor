"use strict";
/* ---- R6 Controllers v2 (iframe /ctrl2). Data + staging come from the editor page:
   window.parent.LP_CTRL (lib\ctrl_view.py build) and window.parent.CTRL_API (lib\ctrl_view.js).
   Mappings: every change is staged at once as a draft (E.hwd) and counted by Apply to draft in the editor's top row. Nothing here writes a file,
   not even Done in Edit shapes: it stages the shapes as a pending change of the editor page (API.stageShapes -> E.ctrlShapes); the normal save writes
   them (payload "shapes" -> app\controllers\<device>_view.json).
   MIDI numbers: staged when you leave a field as pending changes of the editor page (API.stageNumbers -> E.ctrlNums); the normal
   The normal save writes them (payload "numbers" -> app\controllers\<device>.json + bank offsets). ---- */
const PW = window.parent, LP = PW.LP_CTRL || {}, API = PW.CTRL_API;
/* The parent page embedded views + pictures when it was loaded; saved shapes / numbers would be missing from that copy
   (they ARE on disk). So every time this view opens it asks the server for the current files (sync, once). */
(function freshFromDisk(){
  try {
    const names = LP.devNames || Object.keys(Object.assign({}, LP.views||{}, LP.pictures||{}));
    const x = new XMLHttpRequest();
    x.open("GET", "/ctrl2/data?t="+Date.now()+"&"+names.map(n=>"d="+encodeURIComponent(n)).join("&"), false);
    x.send();
    if (x.status!==200) return;
    const f = JSON.parse(x.responseText);
    if (f.menu){ LP.views = f.views||{}; LP.pictures = f.pictures||{}; LP.menu = f.menu; }
    else { LP.views = Object.assign(LP.views||{}, f.views||{}); LP.pictures = Object.assign(LP.pictures||{}, f.pictures||{}); }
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
const GEST = {"press":"Press","double-tap":"Double Tap","hold":"Long Press","turn / range":"Turn"};
const GPREFIX = {"Press":"","Double Tap":"d:","Long Press":"h:","Turn":""};
const KIND_ICON = {track:"◉",button:"▢",slider:"▮",steppeddial:"◔",dial:"◔",knob:"◔",buttongrid:"▦",xypad:"✛",clipslicer:"✂",text:"T",cell:"▫",slice:"▫"};
const KIND_NAME = {track:"Clip",button:"Button",slider:"Slider",steppeddial:"Stepped dial",dial:"Dial",knob:"Dial",buttongrid:"Button grid",xypad:"XY pad",clipslicer:"Clip slicer",text:"Text",tutorial:"Info",cell:"Grid cell",slice:"Slice"};
const RANGE_W = new Set(["slider","steppeddial","dial","knob"]);
const NOTE = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const noteName = n=>NOTE[n%12]+(Math.floor(n/12)-1);
const kindWord = k=>KIND_NAME[String(k||"").toLowerCase()]||k||"widget";
const kname = (k, id)=>{ const it = id != null && typeof itemById !== "undefined" ? itemById[id] : null;   // one clip: which of the four kinds
  return it && it.kind === "track" ? (it.midiclip ? "MIDI" : "Audio") + " " + (it.loop === false ? "one-shot" : "loop") : kindWord(k); };

/* a bank = {name, kind?: "shift"|"bank", requires?: <button id of another bank>, ids: pattern | members: [control ids], keys: [{id?, label, numOffset?, ch?, ownOnly?, own?: {control id: {type?, number?, channel?}}}]}.
   requires: the bank only leaves state 0 while that button is on. ownOnly (key 1 and up): the controls have ONLY their own numbers in that state;
   a control without an own number has no number yet (c.noNum): it is never mapped and never takes the normal set's number.
   Key 0 is the plain set (bank A / Normal): the controller's own numbers. A key's numOffset / ch change every control of the bank; an `own`
   message changes ONE control in ONE bank and wins over both. */
const reEsc = x=>String(x).replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
function mkBank(b){ return {name:b.name, kind:b.kind, requires:b.requires||"", ids:b.ids||"", members:Array.isArray(b.members)? b.members.slice() : null, keys:b.keys||[],
  re: Array.isArray(b.members)? new RegExp("^(?:"+b.members.map(reEsc).join("|")+")$") : new RegExp(b.ids)}; }
/* ---------- controllers: photo, shapes (percent of the photo), can't-map keys, Shift / Bank buttons (the controller files) ---------- */
const DEVICES = Object.keys(CM.views).sort().map(key=>{
  const v = CM.views[key];
  /* banks (MPD232): selector buttons that give the same shapes another set of controls; see controls() */
  const banks = (v.banks||[]).map(mkBank);
  return {key, ctl:v.ctl||key, short:v.short||key, banks, img:v.img, ar:(v.imgW||1)/(v.imgH||1), pxAr:(v.imgW||1)/(v.imgH||1), shapes0:v.shapes||{}, hidden0:Array.isArray(v.hidden)?v.hidden.filter(x=>typeof x==='string'):[], crop0:v.crop,
    nomap0:v.nomap||[]};
});
if (!DEVICES.length) DEVICES.push({key:"", short:"no controller", img:"", ar:1, pxAr:1, shapes0:{}, hidden0:[], nomap0:[], banks:[]});

/* ---------- state ---------- */
/* the selected controls, in click order (a Set keeps insertion order). st.selHow remembers whether an id came in by a box select;
   it is emptied with the selection, so it can never describe an older selection. */
class CtrlSel extends Set { clear(){ super.clear(); st.selHow.clear(); } delete(i){ st.selHow.delete(i); return super.delete(i); } }
const st = {page:0, dev:0, prof:{}, profWhy:{}, sel:{c:new CtrlSel(),w:new Set()}, focus:null, tool:"select", mode:"", fit:false, draw:"",
  arm:null, pick:null, edit:null, auto:null, stack:false, crop:{}, shapes:{}, nomap:{}, changes:[], pageProf:{}, linksGone:false, newShape:0,
  bank:{}, groups:{w:[], c:{}}, shapesDirty:{},
  sec:{}, hidden:{}, shapeUndo:{}, selHow:new Map(), orderPicked:null, numPrev:null, profPrev:{}};
/* a shape saved earlier that belongs to no control / can't-map key / function key is a "new shape" waiting for its control */
DEVICES.forEach(d=>{
  const v=CM.views[d.key]; if (!v) return;
  const known=new Set(((CM.pictures[d.key]||{}).controls||[]).map(c=>c.id));
  (v.nomap||[]).forEach(n=>known.add(n.id)); (v.banks||[]).forEach(b=>(b.keys||[]).forEach(k=>{ if (k.id) known.add(k.id); }));
  Object.keys(d.shapes0).forEach(id=>{ if (!known.has(id)) d.shapes0[id].custom=true; });
  d.known=known;
});
DEVICES.forEach(d=>{st.shapes[d.key]=JSON.parse(JSON.stringify(d.shapes0)); st.crop[d.key]=Object.assign({x:0,y:0,w:100,h:100}, d.crop0||{});
  st.nomap[d.key]=d.nomap0.slice(); st.hidden[d.key]=new Set(d.hidden0); st.shapeUndo[d.key]=[]; st.bank[d.key]=(d.banks||[]).map(()=>0); st.groups.c[d.key]=[];});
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
          const sp = e.specs[j], og = sp.from!=null? API.origActions(e.key.slice(4, e.key.lastIndexOf("\u0000")+1)+sp.from) : e.orig, o = sp.keep!=null? og[sp.keep] : null, cell = cellOfWa(a.wa);
          out.push({prof:p.name, device, dev:devFile, trig:e.trig, msg:e.msg||{}, key0:e.key, j,
            actions:[{id:a.id, wa:a.wa, subj:a.subj, params:(o&&o.params)||{}, range:(o&&o.range)||null, _spec:sp,
              targets:(a.targets||[]).map(t=>Object.assign({}, t, {cell: t.id!=null? cell : null}))}]});
        });
      });
    });
  });
  return out;
}
const binds = loadBinds();
/* the trigger flag (#0001, #0002 ...) Loopy adds for a state of a bank: it is data of the controller file (key.q), see withBanks() */
const qOf = c=>c.q||"";
const qBanksOf = key=>{ const d=DEVICES.find(x=>x.key===key); return d? d.banks.filter(b=>b.keys.some(k=>k.q)) : []; };
function qKeyOf(b){   // the bank key whose flag this mapping carries (none: null)
  const q=b.msg&&b.msg.q; if (!q) return null;
  for (const bk of qBanksOf(b.device)){ const ki=bk.keys.findIndex(k=>k.q===q); if (ki>=0 && !(bk.keys[0].q && b.msg.type!=="cc") && !(!bk.keys[0].q && b.msg.type==="cc")) return {b:bk, k:ki, key:bk.keys[ki]}; }
  return null;
}
DEVICES.forEach(d=>{ // start on the lowest set of a bank that is told apart by flags, as far as the file uses one
  d.banks.forEach((bk,bi)=>{ if (!bk.keys[0].q) return;
    const idx=binds.filter(b=>b.device===d.key && b.msg && b.msg.type==="cc").map(b=>bk.keys.findIndex(k=>k.q&&k.q===b.msg.q)).filter(i=>i>=0);
    st.bank[d.key][bi]= idx.length? Math.min(...idx) : 0; });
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
const GKIND = {ButtonWidget:"button", ButtonGridWidget:"button grid", SliderWidget:"slider", XYPadWidget:"XY pad", ClipSlicerWidget:"clip slicer", Track:"clip"};   // Track = a clip: a global profile names it "<page>:<n>" (Track Play/Stop)
const gWord = g => PW.teGWord? PW.teGWord(g) : String(g).replace(/^Hold(?=$|[#:])/, "Press/Release");   // shown words (the editor page's gWord); the file keeps its own
const GWA = {ButtonWidget:["Press","Release","Long Press","Hold","Double-Tap","Toggle"], SliderWidget:["Value"], XYPadWidget:["Y-Value"]};
/* actions a global profile may get besides widgets (form as in real files; lib\global_profiles.MAKE_ACTIONS): "none" = no subject, "group", "scene" = 0-based page index */
const G_ACTS = {"Scene Activate":"scene", "Undo":"none", "Redo":"none", "Clock Pause":"none", "Group Mute":"group", "Group Parameter":"group", "Group Mixer Solo":"group"};
const GP = {items:[], by:{}, posOf:{}, pages:[], bad:[], note:""};
const VW_KEY = "te.view.v1", XG_KEY = "te.globals.extra", UL_KEY = "te.globals.unloaded";
const lsGet = (k,d)=>{ try { const v=localStorage.getItem(k); return v==null? d : JSON.parse(v); } catch(e){ return d; } };
const lsSet = (k,v)=>{ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
const VW = (v=>v && typeof v==="object" && !Array.isArray(v)? v : {})(lsGet(VW_KEY, {}));
VW.g = (VW.g && typeof VW.g==="object")? VW.g : {}; VW.p = (VW.p && typeof VW.p==="object")? VW.p : {};
const gPosText = pos=>"page "+(pos[1]+1)+" · "+(GKIND[pos[0]]||pos[0])+" "+(pos[2]+1);
const gSubj = pos=>pos[0]==="Track"? pos[1]+":"+pos[2] : "LP"+String(pos[0]).replace(/Widget$/,"")+"Widget:"+pos[1]+":"+pos[2];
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
    r.actions.forEach(a=>L.push({id:a.id, subj:a.subj, wa:a.wa, ro:!a.editable, pr:/Mute$/.test(a.id)? (a.params||{}) : {}, j:L.length, pos:a.target? a.target.pos : null,
      wid:a.target? a.target.id : null, title:a.target? a.target.title : "", o:a.target? {pos:a.target.pos, wa:a.wa} : null})); });
  g.pending = pend[g.path] || null;
  const cur = new Map(); g.orig.forEach((L,t)=>cur.set(t, L.slice()));
  ((g.pending && g.pending.edits) || []).forEach(e=>{
    if (e.remove){ cur.delete(e.trig); return; }
    const old = g.orig.get(e.trig) || [];
    cur.set(e.trig, (e.actions||[]).map(s=>{
      if (s.keep!=null){ const a = Object.assign({}, s.from!=null? (g.orig.get(s.from) || [])[s.keep] : old[s.keep]); if (s.from!=null) a.from = s.from; if (s.pos){ a.pos=s.pos; a.wid=gWid(s.pos); a.subj=gSubj(s.pos); } if (s.wa) a.wa=s.wa; return a; }
      if (s.make==="clip") return {id:"Track Play/Stop", subj:gSubj(s.pos), wa:"", ro:false, j:null, pos:s.pos, wid:gWid(s.pos), title:"", o:null};
      if (s.make==="action") return {id:s.id, subj:s.subj||"", wa:"", ro:false, j:null, pos:null, wid:null, title:"", o:null};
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
    const unl = lsGet(UL_KEY, []) || [];
    ok.filter(g=>!unl.includes(g.path)).forEach(ingestGlobal);
    (lsGet(XG_KEY, []) || []).forEach(path=>{ if (typeof path!=="string" || GP.by[path] || unl.includes(path)) return; const x = gPost("read", {path}); if (x && x.ok) ingestGlobal(x); });   // files opened by hand earlier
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
  return {prof:GLOB_ICON+g.name, device:g.device, dev:"", glob:g.path, trig, msg, key0:null, j:null, ro:ga.ro,
    actions:[Object.assign({id:ga.id, wa:ga.wa, subj:ga.subj, params:ga.pr||{}, _g:ga, targets:gTargets(ga)}, ga.from!=null? {_from:ga.from} : {})]};
}
/* why a widget can not be the target of a global profile ("" = it can) */
function globWhyNot(T, gesture){
  if (T && T.action && G_ACTS[T.action]) return "";
  if (T && !T.action && T.kind==="track"){          // a clip: only Track Play/Stop (Press) can be made
    if (gesture && gesture!=="Press") return "A global profile can map a clip with Press only (Track Play/Stop).";
    return GP.posOf[T.wid]? "" : "This clip has no position a global profile can name (it is not on a page of the file yet).";
  }
  if (!T || T.action) return "A global profile can only point at widgets (button, button grid, slider, XY pad, clip slicer), not at actions.";
  if (!GKIND[T.type]) return "A global profile can not point at a "+kname(T.parentKind||T.kind).toLowerCase()+" (only buttons, button grids, sliders, XY pads, clip slicers and clips).";
  if (!GP.posOf[T.wid]) return "This widget has no position a global profile can name (it is not on a page of the file yet).";
  return "";
}
/* one action -> one writer spec: {keep[,pos,wa]} | {make:"trigger",pos,wa} | {bad:reason}  (lib\global_profiles.apply_edits) */
function globSpec(a){
  const g = a._g;
  if (g && g.ro) return {keep:g.j};
  if (G_ACTS[a.id] && (!g || g.j==null)) return {make:"action", id:a.id, subj:a.subj||""};
  if (a.id==="Track Play/Stop"){
    const tc = (a.targets||[])[0];
    let pc = null;
    if (tc && tc.id!=null && !tc.gone) pc = GP.posOf[tc.id] || null;
    else if (g && g.pos && tc) pc = g.pos;
    if (!pc || pc[0]!=="Track") return {bad: tc && tc.id!=null? "this is not a clip a global profile can name" : "no target"};
    if (g && g.j!=null && g.o){
      if (g.o.pos[0]!=="Track") return {bad:"A widget mapping can only point at another widget."};
      return JSON.stringify(pc)!==JSON.stringify(g.o.pos)? {keep:g.j, pos:pc} : {keep:g.j};
    }
    return {make:"clip", pos:pc};
  }
  if (a.id!=="Trigger Widget") return {bad:"“"+a.id+"” can not be made in a global profile"};
  if (g && g.j!=null && g.o && g.o.pos[0]==="Track") return {bad:"A clip mapping can only point at another clip."};
  const t = (a.targets||[])[0];
  let pos = null;
  if (t && t.id!=null && !t.gone) pos = GP.posOf[t.id] || null;
  else if (g && g.pos && t) pos = g.pos;                       // an invalid target that was not touched stays as it is
  if (!pos) return {bad: t && t.id!=null? "this widget has no position a global profile can name" : "no target"};
  const wa = t && t.cell!=null? "Press#"+t.cell : a.wa;
  const ok = (pos[0]==="ButtonGridWidget" || pos[0]==="ClipSlicerWidget")? /^Press#\d+$/.test(wa||"") : (GWA[pos[0]]||[]).includes(wa);
  if (!ok) return {bad:"“"+gWord(wa)+"” is not a widget action a controller sends to a "+(GKIND[pos[0]]||"widget")};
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
  for (const b of rows) for (const a of b.actions){ const s = globSpec(a); if (s.bad) return {bad:s.bad}; if (s.keep!=null && a._from!=null && a._from!==trig) s.from = a._from; specs.push(s); }   // v0.17: from = the trigger this action sat on in the file
  const same = specs.length===orig.length && specs.every((s,i)=>s.keep===i && s.pos==null && s.wa==null && s.from==null);
  return {edit: same? null : {trig, actions:specs}};
}
/* puts the edits of the touched triggers of one profile into the editor's pending changes (ONE undo step); the others stay as they are */
function stageGlobalFor(g, trigs, kidList){
  const res = {n:0, skipped:[]};
  const cur = (API.globals() || {})[g.path] || {}, map = {};
  (cur.edits || []).forEach(e=>{ map[e.trig] = e; });
  trigs.forEach(t=>{ const r = globEditFor(g, t); if (r.bad){ res.skipped.push(g.name+" "+t+": "+r.bad); return; } if (r.edit) map[t] = r.edit; else delete map[t]; res.n++; });
  const edits = Object.values(map);
  /* v0.17: the controls whose value moved these mappings (the Changes list folds the edits under them); only edits that still move something keep a note */
  const kids = Object.assign({}, cur.kids); (kidList||[]).forEach(k=>{ kids[k.to] = {ctl:k.ctl, device:k.device, line:k.line, from:k.from}; });
  Object.keys(kids).forEach(t=>{ if (!map[t] || !(map[t].actions||[]).some(s=>s.from!=null)) delete kids[t]; });
  const entry = {token: cur.token || g.token, edits, label:g.name, sum: edits.length+" mapping change(s) in "+g.name};
  if (Object.keys(kids).length) entry.kids = kids;
  API.stageGlobal(g.path, entry);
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
  const what = (a._g && a._g.ro) || (G_ACTS[a.id] && b.glob)? a.id+(a.subj? " ("+a.subj+")" : "") : targetsOf(b).length? tName(targetsOf(b)[0]) : a.id;
  return gs+" → "+what;
}
/* a control + gesture already mapped in another VIEWED profile while a global profile is involved (the active one or the other one): asked about, not warned about */
const GEST_NAME = g=>g;   // gesture names of the picker and of GEST are the same words
function clashRows(c, gesture){
  return viewUses(c).filter(b=>(isGlob(curProf()) || b.glob) && (GEST[b.msg.gesture]||b.msg.gesture)===gesture);
}
const warnUses = (c, gesture)=>{ const k=new Set(clashRows(c, gesture)); return viewUses(c).filter(b=>!k.has(b)); };
/* items = [{c, g}] about to be mapped. With a clash: one dialog for all, nothing is mapped before a choice; go() runs on "Keep both" / "Remove from other profile". Returns true when it asked. */
function askClash(items, go, skip){
  const rows = [...new Set(items.flatMap(it=>clashRows(it.c, it.g)))].filter(b=>!(skip||[]).includes(b));
  if (!rows.length) return false;
  const names = profNamesOf(rows);
  $("clashTxt").textContent = "Already mapped in profile "+names.join(", ");
  $("clashDlg").style.display = "flex";
  const shut = fn=>()=>{ $("clashDlg").style.display = "none"; if (fn) fn(); };
  $("clashKeep").onclick = shut(go);
  $("clashDel").onclick = shut(()=>{ rows.forEach(b=>removeMap(b, true)); go(); });
  $("clashNo").onclick = shut(null);
  return true;
}
function viewWarnLines(c, gesture){
  return warnUses(c, gesture).map(b=>{ const same = (GEST[b.msg.gesture]||b.msg.gesture)===gesture;
    return "Viewed profile “"+profName(b)+"” already uses "+c.label+": "+viewUseText(b)+(same? ". Both would run." : ". That is another gesture, so both can work.") });
}
/* the photo, the sidebar and the Automap preview: one combined warning for several controls */
function autoViewWarn(pairs){
  const cs = (pairs || st.auto || []).map(p=>ctrlById(p.c)).filter(Boolean), hit = cs.filter(c=>warnUses(c, defGesture(c)).length);
  if (!hit.length) return "";
  const names = [...new Set(hit.flatMap(c=>profNamesOf(warnUses(c, defGesture(c)))))];
  return hit.length+" of these "+cs.length+" control"+(cs.length===1?"":"s")+" ("+hit.slice(0,6).map(c=>c.label).join(", ")+(hit.length>6?", …":"")+") are also used by the viewed profile"+(names.length===1?"":"s")+" "+names.map(n=>"“"+n+"”").join(", ")+". The mapping is still made; both would run.";
}
function gBadCount(g){ return binds.filter(b=>b.glob===g.path && b.actions.some(a=>(a.targets||[]).some(t=>t.gone))).length; }
function gRoCount(g){ return binds.filter(b=>b.glob===g.path && b.ro).length; }
const viewedGlob = ()=>isGlob(curProf())? GPbyName(curProf(), dev().key) : null;
/* the View dropdown: project profiles, then global profiles (all of this controller), then "Open another file…" */
function renderViewPanel(){
  const k=dev().key, ed=curProf(), profs=profilesOf(k), gl=GP.items.filter(g=>g.device===k);
  const row = (name, label, extra, unl)=>{ const isEd=name===ed;
    return `<label class="${isEd?"ed":""}" title="${isEd?"The active profile is always shown":"Show this profile on the photo and the page"}"><input type="checkbox" data-vw="${esc(name)}" ${viewedHas(k,name)?"checked":""} ${isEd?"disabled":""}> ${esc(label)}${isEd?' <span class="chip new">active</span>':""}${extra||""}${unl? ` <button class="x" data-unload="${esc(unl)}" title="Unload">✕</button>` : ""}</label>`; };
  let h = `<h5>Project profiles</h5>` + (profs.length? profs.map(p=>row(p,p)).join("") : `<div class="hint">none for this controller</div>`);
  h += `<h5>Global profiles</h5>`;
  if (GP.note) h += `<div class="chip bad">${esc(GP.note)}</div>`;
  if (!gl.length) h += `<div class="hint">None found for this controller. Put the profile folder (*.lpcontrolprofile) next to the project file or into a TEMPLATES folder beside it, or open it below.</div>`;
  gl.forEach(g=>{ const nb=gBadCount(g), nr=gRoCount(g), pend=(API.globals()||{})[g.path];
    h += row(GLOB_ICON+g.name, GLOB_ICON+g.name,
      (nb?` <span class="chip bad" title="These mappings point at a page or widget that is not in this project.">${nb} invalid</span>`:"")
      +(nr?` <span class="chip" title="Actions the editor cannot change (Group Mute, Scene Activate, Undo, …). They stay as they are.">${nr} read-only</span>`:"")
      +(pend?` <span class="chip new" title="In the Changes list">edited</span>`:""), g.path); });
  if (GP.bad.length) h += `<div class="hint">${GP.bad.length} file${GP.bad.length===1?"":"s"} could not be read: ${esc(GP.bad.map(b=>b.name||b.path).join(", "))}</div>`;
  h += `<div class="vact"><button id="vwOpen" title="A global profile that is not in the folders searched">Open another file…</button></div>`;
  $("viewPanel").innerHTML = h; $("viewPanel").classList.toggle("on", !!st.vwOpen);
  const n = profs.concat(gl.map(g=>GLOB_ICON+g.name)).filter(x=>viewedHas(k,x)).length;
  $("viewBtn").textContent = "View profiles ("+n+") ▾";
}
function openOtherFile(raw, mode, pre){   // -> {error} or {} ; mode "edit" makes it the edited profile too; pre = a profile the server already read (file picker)
  const path = pre? pre.path : String(raw||"").trim().replace(/^"|"$/g,"");
  if (!path) return {error:"Give the path of a global profile."};
  lsSet(UL_KEY, (lsGet(UL_KEY, []) || []).filter(x=>x!==path));
  let g = GP.by[path];
  if (!g){
    const r = pre || gPost("read", {path});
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
/* unload: the profile leaves the lists (its file is not touched); "Open another file…" loads it again. Refused while it has changes. */
function unloadGlobal(path){
  const g = GP.by[path]; if (!g) return;
  flush();
  if (((API.globals()||{})[path]) || st.changes.some(c=>c.b && c.b.glob===path)) return toast("It has changes: not unloaded.");
  const L = (lsGet(UL_KEY, []) || []).filter(x=>x!==path); L.push(path); lsSet(UL_KEY, L);
  for (let i=binds.length-1;i>=0;i--) if (binds[i].glob===path) binds.splice(i,1);
  GP.items = GP.items.filter(x=>x!==g); delete GP.by[path];
  const nm = GLOB_ICON+g.name;
  Object.keys(st.prof).forEach(k=>{ if (st.prof[k]===nm) delete st.prof[k]; });
  st.sel.c.clear(); st.sel.w.clear(); st.arm=null; st.pick=null; st.auto=null; st.edit=null;
  renderAll();
}
function globSide(){   // the empty sidebar while a global profile is the edited one
  const g=viewedGlob(); if (!g) return "";
  const mine=binds.filter(b=>b.glob===g.path), pic=CM.pictures[dev().key], off=mine.filter(b=>!(pic&&pic.controls.some(c=>c.kind===b.msg.type&&c.num===b.msg.num&&c.ch===b.msg.ch)));
  let h=`<div class="gcopy"><b>Global profile “${esc(g.name)}”.</b> Active on every page of every project. Its targets are positions (“3rd button on page 2”), read against this project. Saving changes this profile itself; the old one is copied into <b>archive</b> beside it first. <span class="hint">You install the changed profile on the iPad yourself.</span>`
    +(gRoCount(g)? ` <span class="hint">${gRoCount(g)} action(s) of another kind (Group Mute, Scene Activate, Undo, …) are shown read-only and stay as they are.</span>` : "")+`</div>`;
  if (off.length) h+=`<h4>Bindings not found on the photo (${off.length})</h4><div class="hint">${off.slice(0,40).map(b=>esc(b.trig)+": "+esc(viewUseText(b))).join("<br>")}${off.length>40?"<br>…":""}</div>`;
  return h;
}

const $ = id=>document.getElementById(id);
const esc = s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const dev = ()=>DEVICES[st.dev];
/* one entry per controller: the MIDI ports of one controller (the same file) are one entry, its ports are picked beside it */
/* a port counts when the project or a global profile maps something on it; the port select shows only when two ports of one controller do */
const portUsed = d=>binds.some(b=>b.device===d.key) || GP.items.some(g=>g.device===d.key);
const devGroups = ()=>{ const gs=[]; DEVICES.forEach((d,i)=>{ let g=gs.find(x=>x.ctl===d.ctl); if (!g) gs.push(g={ctl:d.ctl, short:d.short, first:i}); else if (!portUsed(DEVICES[g.first]) && portUsed(d)) g.first=i; }); return gs; };
const page = ()=>CM.pages[st.page];
const profilesOf = key=>API? API.profileList().filter(p=>key in API.devicesOf(p.name)).map(p=>p.name) : [];
const curProf = ()=>st.prof[dev().key] ?? profilesOf(dev().key)[0] ?? "";
const pageName = sid=>{const p=CM.pages.find(p=>p.sid===sid); return p?"page "+p.n+" "+p.name:"a page that is no longer in the file";};
function toast(t,ms){if(!t) return; const e=$("toast"); e.textContent=t; e.style.display="block"; clearTimeout(toast.t); toast.t=setTimeout(()=>e.style.display="none",ms||3600);}
const shapeId = id=>String(id).split("~")[0];

/* ---------- controls visible now (layer + encoder set) ---------- */
/* Banks: bank 0 (A) keeps the plain ids, so existing mappings stay on bank A. Other banks are separate controls on the same
   shape: id "pad_1~bB", shape "pad_1". They differ from bank A only by the MIDI number / channel the user gives them: a key may carry
   numOffset (added to the number of bank A; unknown number stays unknown) and ch. Without either, the copy matches no mapping. */
/* the state of bank bi that is shown now: the chosen one, or 0 while the bank's "requires" button is off */
function effBank(d,bi,depth){ const b=d.banks[bi], k=st.bank[d.key][bi]||0; if (!b || !b.requires || !k || (depth||0)>6) return k; return keyOn(d,b.requires,(depth||0)+1)? k : 0; }
function keyOn(d,id,depth){   // is the button of some bank "on" (its state is the shown one; Normal does not count for a Shift button)
  for (let bi=0; bi<d.banks.length; bi++){ const ks=d.banks[bi].keys; for (let ki=0; ki<ks.length; ki++) if (ks[ki].id===id) return effBank(d,bi,depth)===ki; }
  return false;
}
/* the state of bank bi as the photo shows it: a button that has a second button on top of it (a secondary) shows its controls normal while that one is engaged */
function shownBank(d,bi){
  const k=effBank(d,bi); if (!k) return 0; const b=d.banks[bi];
  for (let j=0;j<d.banks.length;j++){ const o=d.banks[j]; if (j===bi || !o.requires || !b.keys.some(x=>x.id===o.requires)) continue;
    if (effBank(d,j) && (o.kind==="shift" || (st.sec[d.key]||{})[j])) return 0; }
  return k;
}
const bankKey = c=>{ const d=dev(), bs=d.banks||[]; let i=-1;
  for (let j=0;j<bs.length;j++) if (bs[j].re.test(c.id)){ if (i<0) i=j; if (shownBank(d,j)){ i=j; break; } }
  return i<0? null : {b:bs[i], i, k:shownBank(d,i)}; };
function withBanks(list){
  const d=dev(); if (!d.banks.length) return list;
  return list.map(c=>{
    const bk=bankKey(c); if (!bk) return c;
    if (bk.b.keys.some(k=>k.q)) return qCopy(c, bk);
    const key=bk.b.keys[bk.k]||{}, name=setDisp(bk.b,key);
    if (bk.k===0) return {...c, label:c.label+" · "+name};
    return bankCopy(c, bk.b, bk.i, bk.k);
  });
}
/* a bank whose states are told apart by the flag Loopy adds to the trigger (key.q): the control as it is in the shown state. No number changes. */
function qCopy(c, bk){
  const b=bk.b, key=b.keys[bk.k]||{}, flagged=!!key.q, base={...c, shape:c.id, bankIdx:bk.i, qk:bk.k, qAll:b.keys.map(k=>k.q).filter(Boolean), qAny:!!b.keys[0].q, q:key.q||""};
  if (!flagged) return {...base, shape:c.shape};
  const id=c.id+"~q"+key.q;
  if (!b.keys[0].q){ const nm=(key.names||{})[c.id]; return {...base, id, label:b.name+" + "+(nm||c.label), qPre:b.name+" held + "}; }
  const word=b.name.toLowerCase()+" "+(bk.k+1)+(key.setName? " ("+key.setName+")" : "");
  return {...base, id, label:c.label+" · "+word, qSuf:" · "+word+" (Loopy flag #"+key.q+")"};
}
/* the control c as it is while key k (k>0) of bank bi is on: shared offset / channel first, then the control's own message (wins) */
function bankCopy(c, b, bi, k){
  const key=b.keys[k]||{}, o=(key.own||{})[c.id]||null, name=setDisp(b,key);
  const hasOwnNum = !!(o&&o.number!=null), noNum = !!key.ownOnly && !hasOwnNum;
  return {...c, id:c.id+"~b"+key.label, shape:c.id, bank:k, bankIdx:bi, label:c.label+" · "+name, ownMsg:!!o, noNum,
    kind: o&&o.type? o.type : c.kind,
    num: hasOwnNum? o.number : (key.ownOnly || c.num==null? null : c.num+(key.numOffset||0)),
    ch: o&&o.channel!=null? o.channel : (key.ch!=null? key.ch : c.ch)};
}
/* buttons of the user's / the file's banks: they switch the controller, so they are not mappable controls on the photo */
const isKeyId = id=>dev().banks.some(b=>b.keys.some(k=>k.id===id));
/* a Shift / Bank button that is also a control with a MIDI number stays mappable (Map tool); one without a number (a shape of its own) is only a switch */
const keyIsCtrl = id=>{ if (dev().banks.some(b=>b.keys.some(k=>k.id===id && k.unmapped))) return false; const c=((CM.pictures[dev().key]||{controls:[]}).controls).find(x=>x.id===id); return !!c && c.num!=null; };
function controls(){
  const d=dev();
  return withBanks(((CM.pictures[d.key]||{controls:[]}).controls).filter(c=>!isKeyId(c.id) || keyIsCtrl(c.id)));
}
/* what a Shift / Bank button shows on the photo: its name; a lone switch (one Shift button, the APC Shift key) also shows the state that is on now */
const fnHtml = f=>`<span class="fn">${esc(f.label)}</span>`;
const fnTitle = f=>"Function key: "+(f.act==="bank"? "selects "+f.name.toLowerCase()+" "+f.label+(f.state? " (now: "+f.state+")" : "")+(f.req && !f.reqOn? " – only works while its other button is on" : "") : "");
/* the line above the photo: the names of the buttons that are on, default states not named; "Normal" when none */
const layerText = ()=>fnKeys().filter(k=>k.on && k.n>1).map(k=>k.shift||k.req2? k.label : k.name+" "+k.label).join(" · ") || (dev().banks.length? "Normal" : "");
function fnKeys(){
  const d=dev(); if (!d.banks.length) return [];
  const out=[];
  d.banks.forEach((b,bi)=>{ const cur=effBank(d,bi), nb=b.keys.filter(k=>k.id).length;
    b.keys.forEach((k,i)=>{ if (k.id && !(b.requires && b.keys.some(x=>x.q) && !keyOn(d,b.requires))) out.push({id:k.id, label:k.label, act:"bank", bi, n:i+1, on:cur===i && (b.kind==="shift"? i>0 : (!b.requires || !!(st.sec[d.key]||{})[bi])), name:b.name, req2:!!b.requires, shift:b.kind==="shift",
      state:(b.keys[cur]||{}).label||"", single:b.kind==="shift" && nb===1, req:b.requires||"", reqOn:!b.requires || keyOn(d,b.requires)}); }); });
  return out;
}
const ctrlById = id=>controls().find(c=>c.id===id);
const fnById = id=>fnKeys().find(f=>f.id===id);

/* ---------- plain-language names ---------- */
function tPlain(T){ const n = T.label || "unnamed "+kname(T.parentKind||T.kind, T.id).toLowerCase(); return T.cell!=null? n+" · "+T.cellLabel : n; }
function tColorName(T){
  const c = String(T.color||"").slice(0,7).toLowerCase(); if (!c) return "";
  try { const o = PW.mxStrips("Group").map(i=>PW.mo(i)).find(g=>String(g.color||"").slice(0,7).toLowerCase()===c); if (o && o.name && !o.noName) return o.name; } catch(e){}
  return PW.teColorWord? PW.teColorWord(c) : "";
}
function tLabel(T){   // widgets of one page that read the same get their color (and, if still the same, which one in reading order)
  const n = tPlain(T), twins = pageTargets(T.page).filter(x=>x.kind!=="text" && tPlain(x)===n);
  if (twins.length<2) return n;
  const col = tColorName(T), more = col? " ("+col+")" : "";
  if (col && twins.filter(x=>tColorName(x)===col).length===1) return n+more;
  const i = twins.slice().sort((a,b)=>a.frame[1]-b.frame[1] || a.frame[0]-b.frame[0]).findIndex(x=>x.key===T.key);
  return (PW.TE_ORD? PW.TE_ORD(i+1) : "#"+(i+1))+" "+n+more;
}
function tName(t){
  if (!t) return "invalid target";
  if (t.gone) return t.posText? "invalid target ("+t.posText+" is not in this project)" : "invalid target (widget deleted)";
  let n = t.name || t.label || "unnamed "+kname(t.type, t.id).toLowerCase();
  if (t.cell!=null) n += " · "+((allT[t.id+"."+t.cell]||{}).cellLabel ?? "cell "+(t.cell+1));
  else if (cellsOf[t.id]) n += " (whole widget)";
  return n;
}
function msgText(c){
  if (c.type==="key") return "Keys (any note)";
  if (c.noNum) return "No values yet";
  if (c.num==null) return (c.kind==="cc"?"CC":"Note")+" value not known yet";
  let s = c.kind==="cc"? "CC "+c.num : "Note "+noteName(c.num);
  if (c.ch!==1) s+=" · channel "+c.ch;
  if (c.qPre) s = c.qPre+s;
  if (c.qSuf) s += c.qSuf;
  return s;
}
function trigText(b){
  let s = b.trig.replace(/^[a-z]:/,"").replace(/#.*$/,"");
  const by = s.match(/../g)||[], st0=parseInt(by[0]||"0",16), num=parseInt(by[1]||"0",16), val=by[2]!=null?parseInt(by[2],16):null;
  const g = GEST[b.msg.gesture]||b.msg.gesture;
  const typ = (st0>>4)===0xB ? "CC "+num+(val!=null&&g!=="Turn"?", value "+val:"") : "Note On "+noteName(num)+(val!=null&&g!=="Turn"?", velocity "+val:"");
  const qk=qKeyOf(b), sh=qk && !qk.b.keys[0].q;
  return g+(g==="Turn"?" (whole range)":"")+": "+(sh? qk.b.name+" + ":"")+typ+((st0&15)?" · channel "+((st0&15)+1):"")+(qk && !sh? " · "+qk.b.name.toLowerCase()+" "+qk.key.label : "");
}

/* ---------- reading the file ---------- */
function matches(b,c){
  if (c.noNum) return false;                                 // a state without numbers matches nothing
  if (b.device!==dev().key || b.msg.type!==c.kind || b.msg.num!==c.num || b.msg.ch!==c.ch) return false;
  const bq=(b.msg&&b.msg.q)||"";
  if (c.qAll){ const known=c.qAll.includes(bq) && (b.msg.type==="cc")===c.qAny; if (c.qAny){ if (known && bq!==c.q) return false; } else if ((known? bq : "")!==c.q) return false; }
  else if (qKeyOf(b) && b.msg.type!=="cc") return false;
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
  return {s, all, mine, viewed, others, nProf:new Set(viewed.map(b=>b.prof)).size, warn: conflictsBy(viewed), kind: kindOf(viewed)};
}
const kindOf = list=>{ const g=list.some(b=>b.glob), p=list.some(b=>!b.glob); return g&&p? "gl-both" : g? "gl-only" : ""; };   // global only = blue, project only = green, both = green with a blue ring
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
  return {s: viewed.length?"map":(all.length?"other":"un"), all, mine, viewed, kind: kindOf(viewed), nProf:new Set(viewed.map(b=>b.device+"\u0000"+b.prof)).size, warn: conflictsBy(viewed.filter(b=>b.device===dev().key))};
}
function ctrlLabel(b){
  const pic = CM.pictures[b.device]; const c = pic && (pic.controls.find(c=>c.kind===b.msg.type && c.num===b.msg.num && c.ch===b.msg.ch) || bankCopyByMsg(b));
  const qk=qKeyOf(b), sh=qk && !qk.b.keys[0].q;
  return (sh? qk.b.name+" + ":"")+(c?c.label:"control")+(qk && !sh? " · "+qk.b.name.toLowerCase()+" "+qk.key.label : "")+" · "+(GEST[b.msg.gesture]||b.msg.gesture);
}
/* a mapping that sits on a message of a bank copy (offset or own number) of the open controller: that copy, for its name */
function bankCopyByMsg(b){
  const d=DEVICES.find(x=>x.key===b.device); if (!d || !d.banks.length) return null;
  for (const c of ((CM.pictures[d.key]||{controls:[]}).controls)){
    for (let bi=0; bi<d.banks.length; bi++){ const bk=d.banks[bi]; if (!bk.re.test(c.id)) continue;
      for (let k=1; k<bk.keys.length; k++){ const x=bankCopy(c,bk,bi,k); if (x.num!=null && x.kind===b.msg.type && x.num===b.msg.num && x.ch===b.msg.ch) return {...x, label:c.label+" · "+setDisp(bk,bk.keys[k])}; } }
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
const NONUM_MSG = "No values yet in this state: give the controls their values first (select them, then type the values on the right).";
const mapSel = ()=>[...st.sel.c].filter(id=>{ const c=ctrlById(id); return c && !c.noNum; });   // the selected controls that have numbers
function canAuto(){const ids=mapSel(); return ids.length>0 && (st.sel.w.size>0 || ids.every(id=>{const c=ctrlById(id); return c&&(c.type==="knob"||c.type==="fader");}));}
/* where the page is now: the editor keeps it, so closing and opening the page again (or Undo) comes back to the same place */
function lastState(){ return {page:st.page, dev:st.dev, profs:Object.assign({}, st.prof), c:[...st.sel.c], w:[...st.sel.w], mode:st.mode==="edit"?"edit":""}; }
function renderBars(){
  flush();
  try { PW.CTRL_LAST = lastState(); } catch(e){}
  $("srcName").textContent = CM.source;
  $("pageTabs").innerHTML = CM.pages.map((p,i)=>{const l=pageLink(p.sid); return `<button class="${i===st.page?"on":""}" data-p="${i}" title="Page ${p.n}${l?" · switches to "+esc(l.prof):""}">${p.n} ${esc(p.name)}${l?" 🔗":""}</button>`;}).join("");
  { const gs=devGroups(), cur=dev().ctl, ports=DEVICES.map((d,i)=>[d,i]).filter(x=>x[0].ctl===cur);
    $("devSel").innerHTML = gs.map(g=>`<option value="${g.ctl}" ${g.ctl===cur?"selected":""}>${esc(g.short)}</option>`).join("");
    const used=ports.filter(x=>portUsed(x[0]) || x[1]===st.dev);
    $("portSel").style.display = used.length>1? "" : "none";
    $("portSel").innerHTML = used.map(([d,i])=>`<option value="${i}" ${i===st.dev?"selected":""}>${esc(d.key)}</option>`).join("");
    $("ctlRem").disabled = !DEVICES[0] || !DEVICES[0].key; }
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
  const l = pageLink(page().sid);
  $("pageProf").innerHTML = onG? "A global profile is active: it applies on every page, so page links (they switch project profiles) do not apply." : l
    ? `🔗 Page ${page().n} switches to <b>${esc(l.prof)}</b> ${l.from==="new"?'<span class="chip new">new</span>':'<span class="chip">from file</span>'} <button id="ppClear">unlink</button>`
    : `Page ${page().n} has no profile link – Loopy keeps the last profile. ${profs.length?`<button id="ppSet" class="primary">🔗 Link page ${page().n} ⇄ ${esc(curProf())}</button>`:""}`;
  $("undoBtn").disabled = !(API && API.canUndo && API.canUndo());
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
  const DB=dev().banks;
  $("layerInfo").innerHTML = esc(layerText());
  { const li=$("layerInfo"); li.innerHTML = DB.length? '<span class="layer">'+li.innerHTML+'</span>' : ""; }   // the row is always there (empty), so the photo does not move when the first set is made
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
    const cls = ["w","st-"+ws.s, ws.kind, T.kind==="text"?"text":"", T.cell!=null?"cell":""];
    if (linked && linked.has(T.key)) cls.push("lnk");
    if (st.sel.w.has(T.key)) cls.push("msel");
    if (st.arm && ((st.arm.side==="w"&&st.arm.ids.has(T.key))||(st.arm.side==="c"&&st.arm.more.has(T.key)))) cls.push("armed");
    const lb = T.cell!=null? T.cellLabel : (T.label||"unnamed");
    html += `<div class="${cls.join(" ")}" data-w="${T.key}" style="left:${x*cell}px;top:${y*cell}px;width:${w*cell-2}px;height:${h*cell-2}px" title="${esc(tLabel(T))} · ${esc(kname(T.kind, T.id))}">
      ${wsvg(T)}<span class="cb" style="background:${esc(T.color||"#555")}"></span><span class="lb">${esc(lb)}</span><span class="k">${KIND_ICON[T.kind]||""}</span>${ws.warn.length?'<span class="dot"></span>':""}${ws.nProf>1?`<span class="mcount${ws.kind==="gl-both"?" both":""}" title="Mapped from ${ws.nProf} viewed profiles">${ws.nProf}</span>`:""}${autoW[T.key]?`<span class="badge">${autoW[T.key]}</span>`:""}${groupOf("w",T.key)?'<span class="gmark">⛓</span>':""}</div>`;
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
  if (d.upload || d.img) $("img").src = d.upload || (IMG+d.img); else $("img").removeAttribute("src");   // a controller without a photo: no request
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
  $("ctrlHint").innerHTML = st.mode==="crop"?"Drag a box over the part of the photo you want to keep."
    : st.mode==="edit"? (st.draw?"Drag on the photo to draw a "+st.draw+". Then choose in the sidebar which control it is."
        : st.fit?"Drag the 2 corner squares of a group. All shapes in that group follow."
        : "")
    : "";
  const add = (id,cls,html,title,sid)=>{const sh=S[sid]; if(!sh || isHidden(sid)) return; const e=document.createElement("div"); e.className="s "+shapeType(sid)+" "+cls; e.dataset.c=id;
    Object.assign(e.style,{left:sh.x+"%",top:sh.y+"%",width:sh.w+"%",height:sh.h+"%"}); e.innerHTML=html; e.title=title; inner.appendChild(e);};
  const gm = id=>groupOf("c",id)?'<span class="gmark">⛓</span>':"";
  const NP = activeNumPrev();
  const FK=new Map(fnKeys().map(f=>[f.id,f]));
  controls().forEach(c=>{
    const cs=ctrlState(c), cls=["st-"+cs.s, cs.kind], fk=FK.get(c.id);
    if (fk){ cls.push("fnb"); if (fk.on) cls.push("fnon"); }
    let np=""; const bc=NP&&baseCtrl(c), pv=NP&&(NP[c.id]&&NP[c.id].own? NP[c.id] : (bc&&NP[bc.id]&&!NP[bc.id].own? NP[bc.id] : null));
    if (pv){ cls.push("hasnew"); const shown = pv.bad? "!" : pv.own? String(pv.num) : String(pv.num+((c.num!=null&&bc.num!=null)? c.num-bc.num : 0));
      np=`<span class="newnum${pv.bad?" bad":""}" title="${esc(pv.bad? pv.bad : "new value")}">${esc(shown)}</span>`; }
    if (linked && linked.has(c.id)) cls.push("lnk");
    if (st.sel.c.has(c.id)) cls.push("msel");
    if (c.bank>0 || c.qk>0) cls.push("swc");
    if (st.arm && ((st.arm.side==="c"&&st.arm.ids.has(c.id))||(st.arm.side==="w"&&st.arm.more.has(c.id)))) cls.push("armed");
    /* one viewed profile maps it: its target is drawn. Several: no names on top of each other, one count badge (the list is in the side panel) */
    const multi = cs.nProf>1, t = !multi && cs.viewed.length? shortTarget(cs.viewed) : "";
    if (multi) cls.push("multi");
    const vl = cs.viewed.map(b=>"\n"+profName(b)+": "+viewUseText(b)).join("");
    add(c.id, cls.join(" "), (fk? fnHtml(fk) : "")+`<span class="tag">${esc(t)}</span>`+(cs.warn.length?'<span class="dot"></span>':"")+(autoC[c.id]?`<span class="badge">${autoC[c.id]}</span>`:"")+gm(c.id)+np+(multi?`<span class="mcount${cs.kind==="gl-both"?" both":""}" title="Mapped in ${cs.nProf} viewed profiles">${cs.nProf}</span>`:""),
      c.label+" – "+msgText(c)+vl+(fk? "\n"+fnTitle(fk) : ""), c.shape||c.id);
  });
  st.nomap[d.key].filter(n=>!isKeyId(n.id)).forEach(n=>add(n.id,"st-nomap"+(st.sel.c.has(n.id)?" msel":""),"",n.label+" – can't be mapped (click for why)",n.id));
  fnKeys().filter(f=>!FK.has(f.id) || !ctrlById(f.id)).forEach(f=>add(f.id,"st-fn"+(f.on?" fnon":"")+(st.sel.c.has(f.id)?" msel":""),fnHtml(f),fnTitle(f)+" – can't be mapped",f.id));
  Object.keys(S).filter(id=>S[id].custom).forEach(id=>add(id,"st-newshape"+(st.sel.c.has(id)?" msel":""),'<span class="tag">?</span>',"New shape – choose its control in the sidebar",id));
  if (st.mode==="edit" && st.fit) drawGroups(S);
  if (st.mode==="edit" && !st.fit && st.sel.c.size) drawTBox(S);
  { const nh=st.hidden[d.key].size, rb=$("restoreBtn"); rb.textContent="Restore deleted shapes ("+nh+")"; rb.disabled=!nh; }
  if (st.setEd) inner.querySelectorAll(".s").forEach(e=>{ const E=st.setEd, sid=shapeId(e.dataset.c);
    if ((E.p && E.p.id===sid) || (E.s && E.s.id===sid)) e.classList.add("setbtn");
    if (E.step===5 && st.sel.c.has(e.dataset.c)) e.classList.add("pick5"); });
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
      : `${esc(tName(t))} <span class="m">${t.type?esc(kname(t.type, t.id))+" · ":""}${t.page==null?"not on a page":esc(pageName(t.page))}</span>`).join("<br>")
    : (b.glob && G_ACTS[a.id] && !(a._g && a._g.ro)? '<span class="m">'+esc(a.subj||"")+'</span>' : b.glob? '<span class="m">'+esc(a.subj||"")+' · the editor cannot change this kind of action: it stays as it is</span>' : '<span class="m">acts on the whole project (no widget)</span>');
  const ro = !!(a._g && a._g.ro);
  const words = API.words ? API.words(a) : "";   // the line a folded action shows in the Actions tab; the settings it covers get no raw chip
  const params = Object.entries(a.params||{}).filter(([k])=>k!=="Widget Action"&&k!=="Context"&&!(words&&/^(Type|Action|Parameter|Constant|List|Message|Ramp (Duration|Unit))$/.test(k))).map(([k,v])=>`<span class="chip">${esc(k)}: ${esc(typeof v==="object"?"…":v)}</span>`).join("");
  const acts = (ro? '<span class="chip" title="The editor cannot change this kind of action. It can be removed.">read-only</span>' : (opts.noEdit?"":`<button data-edit="${bi}" title="Edit this mapping">✎ Edit</button>`))
    +(opts.move? moveBtn(b,bi) : "")+`<button class="danger" data-del="${bi}" title="Remove this mapping">✕ Remove</button>`;
  const below = !!(opts.move || ro);                  // narrow side panel: the buttons get their own line under the text
  return `<div class="card ${ts.some(t=>t.gone)?"gone":""} ${b.isNew?"new":""}">
    ${below? "" : `<div class="acts">${acts}</div>`}
    <div class="t" title="${esc(words?a.id+" "+JSON.stringify(a.params||{}):"")}">${words? esc(words) : esc(a.id)+(a.wa?` · ${esc(gWord(a.wa))}`:"")}</div>
    <div>${tt}</div>${params?`<div style="margin-top:3px">${params}</div>`:""}
    <div class="m">${esc(opts.from||"")} ${statusChip(b)}</div>${below? `<div class="acts below">${acts}</div>` : ""}</div>`;
}
/* Move: the same control, gesture and target in the edited profile; the mapping in the viewed profile goes. Nothing is changed in the other fields (range, speed). */
const editedName = ()=>isGlob(curProf())? curProf().slice(GLOB_ICON.length) : curProf();
function moveWhyNot(b){
  const cur=curProf(), a=b.actions[0], t=(a.targets||[])[0];
  if (b.prof===cur) return "It is already in the active profile.";
  if (b.ro || a.id!=="Trigger Widget" || !t || t.gone || t.id==null) return "Only a mapping to a widget can be moved.";
  if (b.device!==dev().key) return "Show that controller first.";
  if (!controls().some(c=>matches(b,c))) return "Show its layer or bank first.";
  const T=allT[t.cell!=null? t.id+"."+t.cell : String(t.id)];
  if (!T || (cellsOf[t.id] && t.cell==null)) return "Only a mapping to one widget or one cell can be moved.";
  if (isGlob(cur)){ const w=globWhyNot(T); if (w) return w; }
  return "";
}
const moveBtn = (b,bi)=>{ const why=moveWhyNot(b); return `<button data-move="${bi}" ${why?"disabled":""} title="${esc(why||"Move this mapping to the active profile")}">⇥ Move to ${esc(editedName())}</button>`; };
function moveMap(b){
  const why=moveWhyNot(b); if (why) return toast(why);
  const a=b.actions[0], t=a.targets[0], c=controls().find(x=>matches(b,x)), T=allT[t.cell!=null? t.id+"."+t.cell : String(t.id)];
  const go=()=>{
    const nb=addMap(c, GEST[b.msg.gesture]||"Press", T, a.wa, true); if (!nb) return;
    removeMap(b, true);
    toast("Moved from “"+profName(b)+"” to “"+profName(nb)+"” · Undo steps back one by one");
  };
  if (!askClash([{c, g:GEST[b.msg.gesture]||"Press"}], go, [b])) go();
}
function editCard(b,a){
  const range = b.msg.gesture==="turn / range";
  const gs = range? ["Turn"] : ["Press","Double Tap","Long Press"], cur=GEST[b.msg.gesture];
  const t=(a.targets||[])[0], wt=t? widgetType(t.id) : null;
  const was = t && t.cell!=null? [] : a.id!=="Trigger Widget"? [] : (WIDGET_WA[wt] || (range? ["Value"] : ["Press","Release","Long Press","Hold","Double-Tap","Toggle"]));
  return `<div class="card new"><div class="t">Edit mapping</div>
   <div class="row"><label>Gesture</label><select id="edG">${gs.map(g=>`<option ${g===cur?"selected":""}>${g}</option>`).join("")}</select></div>
   <div class="row"><label>Target</label><span>${t?esc(tName(t)):esc(a.id)}</span> <button id="edT">Change…</button></div>
   ${was.length?`<div class="row"><label>Widget action</label><select id="edW">${was.map(w=>`<option value="${esc(w)}" ${w===a.wa?"selected":""}>${esc(gWord(w))}</option>`).join("")}</select></div>`:""}
   <div class="row"><button class="primary" id="edOk">Done</button><button id="edCancel">Cancel</button></div></div>`;
}
function emptySide(){
  const ol = orphanLinks();
  return `<h3>Nothing selected</h3>${globSide()}
   ${ol.length?`<h4>Page ⇄ profile</h4>`:""}
   ${ol.length?`<div class="note">The file has ${ol.length} old link${ol.length>1?"s":""} for pages that no longer exist: ${ol.map(([,p])=>esc(p)).join(", ")}. They do nothing. <button id="cleanLinks">Remove them</button></div>`:""}`;
}
function renderSide(){
  const sd=$("side"), tot=st.sel.c.size+st.sel.w.size;
  if (st.setEd && !st.mode && !st.pick) return renderSetEditor();
  if (st.auto) return renderAuto();
  if (st.pick) return renderPick();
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
  const gestures = isRange? ["Turn"] : ["Press","Double Tap","Long Press"];
  gestures.forEach(g=>{
    const list = cs.mine.filter(b=>(GEST[b.msg.gesture]||b.msg.gesture)===g);
    h+=`<h4>${g}</h4>`;
    list.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:trigText(b)})));
    if(!list.length) h+=`<div class="hint">nothing</div>`;
    h+=`<button class="assign" data-assign="${g}">＋ Assign ${g.includes(" ")? g : g.toLowerCase()} → widget or action</button>`;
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
  h+=`<div class="kv"><div>Sends</div><div>${esc(msgText(c))}</div><div>Kind</div><div>${esc(c.type)}</div><div>Active profile</div><div>${esc(editedName())}</div><div>State</div><div>${esc(stateTxt)}</div>${groupOf("c",id)?`<div>Group</div><div>⛓ ${esc(groupOf("c",id).name)}</div>`:""}</div>`;
  h+=ownEditor(c);
  if (isRange){
    const pu = cs.mine.flatMap(b=>b.actions).some(a=>a.params && a.params["Pick Up"]);
    const rb = cs.mine.find(b=>b.dev && b.actions.some(a=>a.id==="Trigger Widget" && ["Value","Y-Value"].includes(a.wa) || a.range));
    const ra = rb && rb.actions.find(a=>a.range) || rb && rb.actions[0];
    const rg = (ra&&ra.range)||[0,1];
    const rel = rb && /^r:/.test(rb.trig), sp = rb && ra && ra.params && ra.params["Relative Control Speed"];
    h+=`<h4>Range settings</h4>`;
    if (rb) h+=`<div class="row"><label>Output min / max</label><input type="number" id="rgLo" data-b="${binds.indexOf(rb)}" min="0" max="99" step="1" value="${Math.round(rg[0]*100)}"> <input type="number" id="rgHi" data-b="${binds.indexOf(rb)}" min="1" max="100" step="1" value="${Math.round(rg[1]*100)}"> % <button id="rgClr" data-b="${binds.indexOf(rb)}" ${ra.range?"":"disabled"}>Reset</button></div>`;
    else h+=`<div class="row"><label>Output min / max</label><span class="hint">only for a knob that moves a slider</span></div>`;
    h+= rel? `<div class="row"><label>Speed</label><input type="number" id="spV" data-b="${binds.indexOf(rb)}" min="0.1" max="10" step="0.05" value="${sp!=null?sp:1}"> <span class="hint">relative knob · 1 = normal</span></div>`
            : `<div class="row"><label>Speed</label><span class="hint">only for a relative (endless) knob</span></div>`;
    h+=`<div class="row"><label>Pick up</label><input type="checkbox" ${pu?"checked":""} disabled> <span class="hint">${pu?"on in file":"off / not set"}</span></div>
     <div class="row"><label>Input start / end</label><input type="number" value="0" disabled> <input type="number" value="127" disabled></div>`;
  }
  h+=numberEditor(c);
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
   <div class="row"><label>Value (0–127)</label><input type="number" id="numNum" min="0" max="127" step="1" value="${b.num==null?"":b.num}"> <span class="hint" id="numName"></span></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="numCh" min="1" max="16" step="1" value="${b.ch==null?"":b.ch}"></div>`;
  if (c.shape && c.shape!==c.id && !c.qAll){ const sn=stateNames([c.id]); h+=`<div class="hint">${sn? `Changes “${esc(sn.plain)}”, not the shown “${esc(sn.shown)}” (its values are set above).` : "These fields change the plain control."}</div>`; }
  if (bk){
    h+=`<div class="hint" style="margin-top:6px">${esc(bk.name)}: value = plain value + offset (offset applies to every control of this bank)</div><table class="pairs">`
      +bk.keys.map((k,ki)=>`<tr><td>${esc(bk.name)} ${esc(k.label||"")}</td><td>${ki? (k.ownOnly? `<span class="hint">own values only</span>` : `+ <input type="number" data-bk="${bi}:${ki}" min="-127" max="127" step="1" value="${k.numOffset||0}" style="width:56px">`) : "plain"}</td><td>${ki&&k.ownOnly? "" : `= <b data-bkres="${ki}"></b>`}</td></tr>`).join("")+`</table>`;
  }
  h+=`<div id="numWarn"></div>`;
  if (st.numNote && st.numNote.id===b.id) h+=st.numNote.html;
  const fb=(FILE_NUM[dev().key]||{})[b.id], pend = fb && !(fb.type===b.kind && fb.number===b.num && fb.channel===b.ch);
  if (pend) h+=`<div class="note">Pending: the controller file still has ${esc(msgWords(fb.type,fb.number,fb.channel))}. It is written when you save in the editor.</div>`;
  h+=`</div>`;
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
const msgKey = (k,n,ch,q)=>k+" "+n+" ch"+ch+(q?" #"+q:"");
function msgWords(k,n,ch){ return (k==="cc"?"CC "+n:"Note "+noteName(n))+(ch!==1?" · channel "+ch:""); }
/* every plain control + its bank copies, with the draft values (over: id -> {kind,num,ch}) instead of the current ones.
   offsOver: {"bank:key": offset} of the bank being edited; bankMine: index of that bank (its controls count as "mine"), or -1 */
/* the flag Loopy adds to the trigger of a state (key.q) tells states that share a number apart: it belongs to the message, so two entries with a different flag never clash */
function qFlagOf(b,k,kind){ if (!b.keys.some(x=>x.q)) return ""; return (b.keys[0].q? kind==="cc" : kind!=="cc")? (k.q||"") : ""; }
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
      entries.push({id:c.id,q:qFlagOf(d.banks[bx],k,kd),label:c.label+(ki||d.banks[bx].keys.length>1?" · "+d.banks[bx].name+" "+(k.label||""):""),kind:kd,num:nu,ch:cc,mine:own||(isMine&&!ownOver)||mineOwn});});
  });
  return entries;
}
function dupLines(entries){
  const groups={}; entries.forEach(e=>{ const g=groups[msgKey(e.kind,e.num,e.ch,e.q)]=groups[msgKey(e.kind,e.num,e.ch,e.q)]||[]; const o=g.find(x=>x.id===e.id); if (o) o.mine=o.mine||e.mine; else g.push(Object.assign({},e)); });   // one control never clashes with itself
  return Object.values(groups).filter(g=>g.length>1 && g.some(e=>e.mine)).slice(0,6)
    .map(g=>`<div class="warnl">${esc(msgWords(g[0].kind,g[0].num,g[0].ch))} is used by ${g.length} controls: ${esc(g.slice(0,4).map(e=>e.label).join(", "))}${g.length>4?", …":""}. Loopy cannot tell them apart (warning only).</div>`);
}
function numPreview(final=true){      // final=false: while typing (name hint and result numbers only, no clash warning)
  const d=numDraft(); if (!d) return;
  $("numName").textContent = d.kind==="note" && d.num!=null && d.num<=127? "= "+noteName(d.num) : "";
  const bi=bankIdxOf(d.b.id);
  document.querySelectorAll(".numed [data-bkres]").forEach(e=>{
    const off=e.dataset.bkres==="0"? 0 : (d.offs[bi+":"+e.dataset.bkres]||0);
    e.textContent = d.num==null? "?" : (d.num+off>=0&&d.num+off<=127? String(d.num+off) : "out of range ("+(d.num+off)+")");});
  if (!final) return;
  const warn=dupLines(numEntries({[d.b.id]:{kind:d.kind,num:d.num,ch:d.ch}}, d.offs, bi));
  const same = d.kind===d.b.kind && d.num===d.b.num && d.ch===d.b.ch;
  $("numWarn").innerHTML = warn.join("");
}
/* ---------- build 6: mappings follow the control ----------
   When a control gets another type / number / channel (plain, a bank state, an own value), every mapping of this device in the open
   project's profiles that sat on its old message moves to the new one. All moves are computed from the old state, then applied
   (swaps and chains work). A target that is already mapped on another control is never overwritten: that mapping stays, with a note.
   v0.17 (TE-86): the mappings of the GLOBAL profiles of this controller move the same way (the same clash rules); they are staged as edits
   {trig: new, actions:[{keep:j, from:old trigger}]} + a remove at the old trigger, and noted as kids of the control (E.ctrlGlobals[path].kids). */
const sameQ = (a,b)=>(a||"")===(b||"");
function changedEntries(oldE, newE){      // -> [{from:{kind,num,ch,q}, to:{kind,num,ch,q}}] for every control state whose message differs
  const nm=new Map(newE.map(e=>[e.id+"|"+e.label,e])), out=[];
  oldE.forEach(o=>{ const n=nm.get(o.id+"|"+o.label); if (!n) return;
    if (o.kind!==n.kind || o.num!==n.num || o.ch!==n.ch || !sameQ(o.q,n.q)) out.push({from:{kind:o.kind,num:o.num,ch:o.ch,q:o.q||""}, to:{kind:n.kind,num:n.num,ch:n.ch,q:n.q||""}, id:o.id, label:o.label}); });
  return out;
}
function retrig(trig, to){                // the trigger text of the same gesture on another message (null = not readable)
  const m=/^((?:[hdr]:)?)([0-9a-f]{2})([0-9a-f]{2})((?:7f)?)(?:#[0-9a-f]+)?$/i.exec(trig||""); if (!m) return null;
  if (to.num==null || to.num<0 || to.num>127 || to.ch<1 || to.ch>16) return null;
  const hex=v=>v.toString(16).padStart(2,"0");
  return m[1]+hex((to.kind==="cc"?0xB0:0x90)+(to.ch-1))+hex(to.num)+m[4]+(to.q? "#"+to.q : "");
}
const mvKey = (b,t)=>b.glob? "glob\u0000"+b.glob+"\u0000"+t : keyOf({prof:b.prof, dev:b.dev, trig:t});
const MOVE_CTL = new Map();               // v0.17: key of a moved mapping (old and new trigger) -> the control whose value moved it (the Changes list folds the mapping under that control)
function moveMappings(changes){           // -> {moved, clash:[words of the values that were not free]}
  const out={moved:0, clash:[]}; if (!changes.length) return out;
  const mine=binds.filter(b=>b.device===dev().key && b.msg && (b.glob? GPI(b.glob) : b.dev)), groups=new Map(), gk=(b,t)=>b.glob? "glob\u0000"+b.glob+"\u0000"+t : b.prof+"\u0000"+b.dev+"\u0000"+t;
  mine.forEach(b=>{ const k=gk(b,b.trig); if (!groups.has(k)) groups.set(k,[]); groups.get(k).push(b); });
  let acc=[];
  changes.forEach(c=>mine.forEach(b=>{
    if (b.msg.type!==c.from.kind || b.msg.num!==c.from.num || b.msg.ch!==c.from.ch || !sameQ(b.msg.q,c.from.q)) return;
    const k=gk(b,b.trig); if (acc.some(x=>x.k===k)) return;
    const nt=retrig(b.trig, c.to); if (nt===b.trig) return;
    if (!nt || !(RE_NEW.test(nt) || (b.glob? GPI(b.glob).orig.has(nt) : FILE_TRIGS.has(b.dev+"\u0000"+nt)))){ out.clash.push(c.to); return; }
    acc.push({k, b, oldTrig:b.trig, newTrig:nt, to:c.to, ctl:{id:c.id, label:c.label}});
  }));
  for (let again=true; again;){ again=false;
    const moving=new Set(acc.map(x=>x.k)), landed=new Set();
    for (const x of acc){ const nk=gk(x.b,x.newTrig);
      if ((groups.has(nk) && !moving.has(nk)) || landed.has(nk)){ acc.splice(acc.indexOf(x),1); out.clash.push(x.to); again=true; break; }
      landed.add(nk); }
  }
  const list=[];
  acc.forEach(x=>groups.get(x.k).forEach(row=>{
    const nw=Object.assign({}, row, {trig:x.newTrig, msg:Object.assign({}, row.msg, {type:x.to.kind, num:x.to.num, ch:x.to.ch, q:x.to.q}),
      actions:row.actions.map(a=>Object.assign({}, a, {_from: a._from || (a._spec && a._spec.from) || x.oldTrig}))});
    const i=binds.indexOf(row); if (i<0) return;
    binds.splice(i,1,nw); list.push({kind:"edit", old:row, nw, idx:i, status:"new"}); }));
  if (list.length){
    acc.forEach(x=>MOVE_CTL.set(mvKey(x.b, x.oldTrig), x.ctl));
    acc.forEach(x=>MOVE_CTL.set(mvKey(x.b, x.newTrig), x.ctl));      // a key that is both left and filled belongs to the control that fills it
    try { saveMappings(list); } finally { MOVE_CTL.clear(); }
    out.moved=list.length; }
  return out;
}
function clashNote(res){
  const w=[...new Set(res.clash.map(t=>msgWords(t.kind,t.num,t.ch)))];
  return w.length? `<div class="note">${w.length===1? "A mapping stays" : "Mappings stay"} on the old value: ${esc(w.slice(0,4).join(", "))}${w.length>4?", …":""} ${w.length===1?"is":"are"} already mapped on another control.</div>` : "";
}
/* the one place a number edit leaves this view: it becomes a pending change of the editor page (nothing is written here) */
function stageNums(items, offsets){   // items: [{b: plain control, kind, num, ch}]
  const d=dev(), fn=FILE_NUM[d.key]||{};
  const stage=items.map(it=>({id:it.b.id,label:it.b.label,type:it.kind,number:it.num,channel:it.ch,old:fn[it.b.id]||null}));
  const over={}; items.forEach(it=>{ over[it.b.id]={kind:it.kind,num:it.num,ch:it.ch}; });
  let offsOver=null; if (offsets){ offsOver={}; offsets.forEach((row,bi)=>row.forEach((v,ki)=>{ offsOver[bi+":"+ki]=v; })); }
  const moves=changedEntries(numEntries({},null,-1), numEntries(over, offsOver, offsets? d.banks.map((x,i)=>i) : -1));
  let mv={moved:0, clash:[]};
  /* a device with banks stages its whole banks block (offsets, own numbers and Shift / Bank buttons are one pending change) */
  let nb=null;
  const pend=(API.numbers && API.numbers()[d.key]) || {}, strip=a=>a.map(b=>({...b, keys:b.keys.map(k=>{ const r={...k}; delete r.numOffset; return r; })})), struct=bankJson(d);
  const useBanks = !!pend.banks || JSON.stringify(strip(struct).map(b=>JSON.parse(teCanonJ(b))))!==JSON.stringify(strip(FILE_BANKS[d.key]||[]).map(b=>JSON.parse(teCanonJ(b))));
  if (offsets && d.banks.length && useBanks){ nb=struct; nb.forEach((b,bi)=>b.keys.forEach((k,ki)=>{ if (ki){ const v=offsets[bi][ki]; if (v!==0 || "numOffset" in k) k.numOffset=v; } })); }
  const go=()=>{ if (nb) API.stageNumbers(d.key, stage, null, null, nb, FILE_BANKS[d.key]||[]); else API.stageNumbers(d.key, stage, offsets, FILE_OFFS[d.key]||null); mv=moveMappings(moves); };   // the file and the mappings = ONE undo step
  try { if (API.batch) API.batch(go); else go(); }
  catch(e){ return toast("Values NOT staged: "+e); }
  const noteText=clashNote(mv);
  items.forEach(it=>{ it.b.kind=it.kind; it.b.num=it.num; it.b.ch=it.ch; });
  if (nb){ d.banks=nb.map(mkBank); st.bank[d.key]=d.banks.map((b,i)=>Math.min(st.bank[d.key][i]||0, b.keys.length-1)); }
  else if (offsets) d.banks.forEach((b,bi)=>b.keys.forEach((k,ki)=>{ if (ki) k.numOffset=offsets[bi][ki]; }));
  st.numNote = noteText? {id:items.length===1?items[0].b.id:"*", html:noteText} : null;
  toast(items.length+" control"+(items.length===1?"":"s")+" changed");
  renderAll();
}
function applyNumbers(d0){
  const d=d0||numDraft(); if (!d) return;
  if (!API || !API.stageNumbers) return toast("This editor page cannot take value changes (reload the editor).");
  if (d.kind!=="note" && d.kind!=="cc") return toast("Choose Note or CC first.");
  if (d.num==null || d.num>127) return toast("Value must be 0–127.");
  if (d.ch==null || d.ch<1 || d.ch>16) return toast("Channel must be 1–16.");
  const banks=dev().banks; let offsets=null;
  if (banks.length){
    offsets=banks.map((b,bi)=>b.keys.map((k,ki)=>ki===0? 0 : ((bi+":"+ki) in d.offs? d.offs[bi+":"+ki] : (k.numOffset||0))));
    if (offsets.some(row=>row.some(v=>!Number.isInteger(v)||v<-127||v>127))) return toast("Bank offsets must be whole values from -127 to 127.");
  }
  const same = d.kind===d.b.kind && d.num===d.b.num && d.ch===d.b.ch && (!offsets || banks.every((b,bi)=>b.keys.every((k,ki)=>ki===0 || offsets[bi][ki]===(k.numOffset||0))));
  if (same) return;                                                        // nothing differs from what the controller has: no change, no undo step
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
const ownCapable = ()=>[...st.sel.c].some(id=>{ const c=ctrlById(id); return c && c.bank && !c.qAll; });
/* the default follows the shown state: a state other than the normal one -> its own numbers (typing never changes the normal set by accident). The user's choice holds for this selection only. */
const selSig = ()=>[...st.sel.c].sort().join("|");
const curScope = ()=>{ const s=(st.multiScope && st.multiScopeSel===selSig())? st.multiScope : (ownCapable()? "own" : "plain"); return s==="own" && ownCapable()? "own" : "plain"; };
/* real names of the shown state and of the normal one, from the first bank copy in the selection: {bank, plain, shown} */
function stateNames(ids){ for (const id of (ids||[...st.sel.c])){ const c=ctrlById(id); if (c && c.bank && !c.qAll && c.bankIdx!=null){ const bk=dev().banks[c.bankIdx]; return {bank:bk.name, plain:bk.keys[0].label||"A", shown:bk.keys[c.bank].label||"?"}; } } return null; }
function multiTargets(order, scope){
  scope = scope || curScope();
  const seen=new Set(), out=[]; let skipped=0;
  [...st.sel.c].forEach(id=>{ const c=ctrlById(id); if (!c) return;
    if (scope==="own"){ if (!c.bank || c.qAll){ skipped++; return; } if (!seen.has(c.id)){ seen.add(c.id); out.push(c); } return; }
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
  if (fill && (!Number.isInteger(start) || start<0 || start>127)) error="First value must be a whole value from 0 to 127.";
  else if (chSet && (!Number.isInteger(ch) || ch<1 || ch>16)) error="Channel must be a whole value from 1 to 16.";
  list.forEach((b,i)=>{
    const kind = form.type || b.kind, num = fill? start+(down?-1:1)*step*i : b.num, c2 = chSet? ch : b.ch;
    let bad="";
    if (kind!=="note" && kind!=="cc") bad="choose Note or CC";
    else if (num==null) bad="no value (type a first value)";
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
  const scopeRow = canOwn? `<div class="row"><label>Change</label><select id="mnScope"><option value="own" ${scope==="own"?"selected":""}>values of “${esc(sn.shown)}”</option><option value="plain" ${scope==="plain"?"selected":""}>values of “${esc(sn.plain)}”</option></select></div>` : "";
  return `<h4>MIDI message of ${list.length} controls</h4><div class="numed" id="multiEd" data-mkey="${esc(selKey)}">
   <div class="hint">Empty field = keep what each control has.${skipped&&scope==="plain"?" "+skipped+" keyboard key(s) skipped (no fixed value).":""}</div>
   ${scopeRow}<div class="row"><label>Order</label><select id="mnOrder">${ORDERS.map(([v,t])=>`<option value="${v}" ${sel(order,v)}>${t}</option>`).join("")}</select></div>
   <div class="hint" id="mnOrdHint"></div>
   <div class="row"><label>Type</label><select id="mnType"><option value="" ${sel(keep.type,"")}>keep</option><option value="note" ${sel(keep.type,"note")}>Note</option><option value="cc" ${sel(keep.type,"cc")}>CC</option></select></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="mnCh" min="1" max="16" step="1" value="${esc(keep.ch)}" placeholder="keep"></div>
   <div class="row"><label>First value</label><input type="number" id="mnStart" min="0" max="127" step="1" value="${esc(keep.start)}" placeholder="keep"> <span class="hint" id="mnName"></span></div>
   <div class="row"><label>Then</label><select id="mnDir"><option value="up" ${sel(keep.dir,"up")}>count up (+) ↑</option><option value="down" ${sel(keep.dir,"down")}>count down (−) ↓</option></select> step <input type="number" id="mnStep" min="1" max="127" step="1" value="${esc(keep.step)}" style="width:52px"></div>
   ${bankNote}<div id="mnPrev"></div><div id="numWarn"></div>
   ${st.numNote && st.numNote.id==="*"? st.numNote.html : ""}
   <div class="row">${scope==="own"? `<button id="mnBack" title="Remove their own messages${ownOnly?"":": the set's shared offset applies again"}">${ownOnly?"Clear the values":"Back to shared offset"}</button>`:""}</div></div>`;
}
function multiPreview(final=true){      // final=false: while typing (the typed values are kept, nothing is checked or warned about)
  if (!$("mnPrev")) return;
  const form=multiForm(); st.multi=form;
  if (!final){ $("mnName").textContent = (form.type||"note")==="note" && form.start!=="" && /^\d+$/.test(form.start) && +form.start<=127? "= "+noteName(+form.start) : ""; return; }
  const plan=multiPlan(form), n=plan.rows.length;
  if ($("mnOrdHint") && n) $("mnOrdHint").textContent = "Values go "+plan.rows[0].b.label+" first … "+plan.rows[n-1].b.label+" last"+(form.order==="click"?" (the order you selected them)":form.order==="pic"?" (left to right, top to bottom on the picture)":" (by control number)")+".";
  st.numPrev = plan.fill? {key:multiKeyOf(plan.rows.map(r=>r.b)), map:Object.fromEntries(plan.rows.map(r=>[r.b.id,{num:r.num,bad:r.bad,own:curScope()==="own"}]))} : null;
  renderCtrl();                                                          // the new numbers on the picture
  $("mnName").textContent = (form.type||"note")==="note" && form.start!=="" && /^\d+$/.test(form.start) && +form.start<=127? "= "+noteName(+form.start) : "";
  const bads=plan.rows.filter(r=>r.bad);
  const blank = bads.length && !plan.fill && bads.every(r=>r.num==null);     // a new state: nothing typed yet is not a mistake
  let h=`<table class="pairs">`+plan.rows.map(r=>{
    const was=r.b.num==null?"no value yet":(r.b.kind==="cc"?"CC "+r.b.num:"Note "+r.b.num)+" ch"+(r.b.ch==null?"?":r.b.ch);
    const now=blank&&r.bad? "…" : r.bad? `<span style="color:#ff8a8a">${esc(r.bad)}</span>` : (r.kind==="cc"?"CC "+r.num:"Note "+r.num+" ("+noteName(r.num)+")")+" ch"+r.ch;
    return `<tr><td>${esc(r.b.label)}</td><td>${esc(was)}</td><td>→ <b>${now}</b></td></tr>`;}).join("")+`</table>`;
  if (plan.error) h=`<div class="warnl">${esc(plan.error)}</div>`+h;
  if (blank) h=`<div class="hint">No values yet: type the first value.</div>`+h;
  else if (bads.length) h=`<div class="warnl">${bads.length} control${bads.length===1?"":"s"} cannot be set (marked red). Lower / raise the first value or change direction. Nothing is changed until this is fixed.</div>`+h;
  $("mnPrev").innerHTML=h;
  const ok=!plan.error && !bads.length && !plan.nothing;
  const over={}; plan.rows.forEach(r=>{ if(!r.bad) over[curScope()==="own"? r.b.shape : r.b.id]={kind:r.kind,num:r.num,ch:r.ch}; });
  const own=curScope()==="own";
  $("numWarn").innerHTML = ok? (own? dupLines(numEntries({},null,[...new Set(plan.rows.map(r=>r.b.bankIdx))],over)) : dupLines(numEntries(over,null,-1))).join("") : "";
}
function applyMulti(back, form){
  if (!API || !API.stageNumbers) return toast("This editor page cannot take value changes (reload the editor).");
  if (back && curScope()==="own") return setOwnRows(multiTargets("pad").list.map(c=>({copy:c, back:true})));
  const plan=multiPlan(form||multiForm());
  if (plan.error) return toast(plan.error);
  if (plan.nothing) return;
  const bad=plan.rows.find(r=>r.bad); if (bad) return toast(bad.b.label+": "+bad.bad+". Nothing changed.");
  st.multi=null; st.numPrev=null;                                         // applied: empty the fields, the numbers on the picture go
  if (curScope()==="own") return setOwnRows(plan.rows.map(r=>({copy:r.b, kind:r.kind, num:r.num, ch:r.ch})));
  stageNums(plan.rows.map(r=>({b:r.b,kind:r.kind,num:r.num,ch:r.ch})), null);
}
function renderNomapSide(id){
  const n=st.nomap[dev().key].find(n=>n.id===id);
  $("side").innerHTML=`<h3>${esc(n.label)}</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped. ${esc(n.why)}</div>`;
}
function renderFnSide(id){
  const f=fnById(id);
  if (f.act==="bank"){ $("side").innerHTML=`<h3>${esc(f.name)} ${esc(f.label)} – bank button</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped: it sends no MIDI, it switches the controller itself.</div>`; return; }
}
function renderNewShapeSide(id){
  const opts = (CM.pictures[dev().key]||{controls:[]}).controls.map(c=>`<option value="${c.id}">${esc(c.label)} – ${esc(msgText(c))}</option>`).join("");
  $("side").innerHTML=`<h3>New shape</h3><p class="hint">Which control is under this shape?</p>
   <div class="row"><select id="nsSel" style="width:100%">${opts}</select></div>
   <div class="row"><button class="primary" id="nsUse" data-id="${id}">Use for this control</button></div>
   <h4>Or</h4><div class="row"><input id="nsLabel" placeholder="name, e.g. Octave −"><button id="nsNomap" data-id="${id}">Mark as can't-be-mapped</button></div>
   <div class="row"><button class="danger" id="nsDel" data-id="${id}">Delete shape</button></div>`;
}
function renderWidgetSide(key){
  const T=allT[key], ws=widgetState(T), sd=$("side");
  let h=`<h3>${esc(tLabel(T))}</h3><div class="kv"><div>Kind</div><div>${esc(kname(T.kind, T.id))}${T.cell!=null?" of "+esc(kname(T.parentKind)):""}</div><div>Page</div><div>${esc(T.page.n+" "+T.page.name)}</div>${groupOf("w",key)?`<div>Group</div><div>⛓ ${esc(groupOf("w",key).name)}</div>`:""}</div>`;
  ws.warn.forEach(w=>h+=`<div class="warnl">${esc(w)}</div>`);
  h+=`<h4>On-screen actions</h4>`+((T.gestures||[]).length? T.gestures.map(g=>`<div class="card">${esc(gWord(g))}</div>`).join("") : '<div class="hint">none</div>');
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
  let h=`<h3>${re?"Remap":"Automap"} preview</h3><p class="hint">${st.auto.length} pair${st.auto.length===1?"":"s"} into profile <b>${esc(curProf())}</b>. Values are shown on both sides.</p>`;
  if (re){const n=removalSet().length; h+=`<div class="note">First removes ${n} existing mapping${n===1?"":"s"} of the selected items (this profile).</div>`;}
  if (!st.auto.length) h+=`<div class="note">${L.onlyC?"No unmapped dials or sliders on this page.":"Nothing to pair."}</div>`;
  h+=`<table class="pairs">`+st.auto.map((p,i)=>{const c=ctrlById(p.c), w=allT[p.w], mism=(c.type==="knob"||c.type==="fader")!==RANGE_W.has(w.kind);
    return `<tr><td class="n">${i+1}</td><td>${esc(c.label)}</td><td>→</td><td>${esc(tLabel(w))}${mism?' <span class="chip" style="background:#5a4210">knob ↔ button</span>':""}${isGlob(curProf())&&globWhyNot(w)?' <span class="chip bad" title="'+esc(globWhyNot(w))+'">not possible in a global profile</span>':""}</td></tr>`;}).join("")+`</table>`;
  if (L.noNum) h+=`<div class="note">${L.noNum} control${L.noNum>1?"s":""} skipped: no values yet.</div>`;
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
function renderPick(){
  const pk=st.pick, sd=$("side");
  const head = pk.ctrl? `Assign <b>${esc(pk.gesture.includes(" ")? pk.gesture : pk.gesture.toLowerCase())}</b> of <b>${esc(pk.ctrl.label)}</b>` : pk.retarget? `New target for this mapping` : `Pick a control for <b>${esc(tLabel(allT[pk.widget]))}</b>`;
  let h=`<h3>Pick target</h3><p>${head} in profile <b>${esc(curProf())}</b>.</p>`;
  if (pk.ctrl||pk.retarget){
    h+=`<p class="hint">Click a widget on the page – or search:</p><input id="search" placeholder="widget, track, or action name…" value="${esc(pk.q||"")}"><div class="res" id="res"></div>`;
    if (pk.ctrl) h+=`<div class="row"><label>Widget action</label><select id="waSel">${(pk.ctrl.type==="knob"||pk.ctrl.type==="fader"?["Value"]:["Toggle","Press","Release","Long Press","Double-Tap"]).map(x=>`<option value="${x}">${gWord(x)}</option>`).join("")}</select></div>`;
  } else h+=`<p class="hint">Click a control on the controller photo.</p>
    <div class="row"><label>Gesture</label><select id="gSel"><option>Press</option><option>Double Tap</option><option>Long Press</option><option>Turn</option></select></div>`;
  h+=`<div class="row"><button id="pickCancel">Cancel</button></div>`;
  sd.innerHTML=h;
  if (pk.ctrl||pk.retarget){ const s=$("search"); s.oninput=()=>{pk.q=s.value; fillRes();}; fillRes(); s.focus(); }
}
function gActChoices(){
  const L = [];
  Object.keys(G_ACTS).forEach(id=>{
    const k = G_ACTS[id];
    if (k==="none") L.push({id, subj:"", label:id});
    else if (k==="scene") CM.pages.forEach((p,i)=>L.push({id, subj:String(i), label:id+" · page "+p.n+" "+p.name}));
    else (LP.groups||[]).forEach(nm=>L.push({id, subj:"Group "+nm, label:id+" · "+nm}));
  });
  return L;
}
const pickAct = s=>{ const i=s.indexOf("|"); return {action:s.slice(0,i), subj:s.slice(i+1)}; };
function fillRes(){
  const q=(st.pick.q||"").toLowerCase(), out=[], cur=page();
  const pool=[...pageTargets(cur), ...CM.pages.filter(p=>p!==cur).flatMap(pageTargets)].filter(T=>T.kind!=="text");
  pool.forEach(T=>{ if(!q || tLabel(T).toLowerCase().includes(q)) out.push(`<div data-pickw="${T.key}">${KIND_ICON[T.kind]||""} ${esc(tLabel(T))} <span class="hint">page ${T.page.n} ${esc(T.page.name)}</span></div>`);});
  if (isGlob(curProf()) && st.pick.ctrl) gActChoices().forEach(o=>{ if (!q || o.label.toLowerCase().includes(q)) out.push(`<div data-picka="${esc(o.id+"|"+o.subj)}">${esc(o.label)}</div>`); });
  $("res").innerHTML = out.slice(0,80).join("")||'<div class="hint">no match</div>';
}

/* ---------- making / changing mappings (mockup: only in memory) ---------- */
function newBinding(c, gesture, T, wa){
  const status=(c.kind==="cc"?0xB0:0x90)+(c.ch-1), hex=v=>v.toString(16).padStart(2,"0");
  const q=qOf(c), pre=GPREFIX[gesture]||(q&&c.kind==="cc"?"r:":"");
  const trig = pre+hex(status)+hex(c.num)+(pre||c.kind==="cc"?"":"7f")+(q?"#"+q:"");
  const msgG={Press:"press","Double Tap":"double-tap","Long Press":"hold",Turn:"turn / range"}[gesture];
  const prof=curProf(), b={prof,device:dev().key,dev:API? API.devicesOf(prof)[dev().key] : null,trig,isNew:true,msg:{type:c.kind,num:c.num,ch:c.ch,gesture:msgG,q}};
  if (isGlob(prof)){ const g0=GPbyName(prof, dev().key); b.glob=g0.path; b.dev=""; }
  const clip = T.kind==="track"? {Press:"Track Play/Stop","Long Press":"Track Record/Stop","Double Tap":"Clear Track"}[gesture] : null;
  b.actions=[T.action? {id:T.action,wa:"",subj:T.subj||"",params:{},targets:[]} : clip? {id:clip,wa:"",params:{},targets:[{id:T.wid,cell:null,name:T.label,type:"Track",page:itemPage[T.wid],gone:false}]} :
    {id:"Trigger Widget",wa:T.cell!=null?"Press#"+T.cell:wa,params:{},targets:[{id:T.wid,cell:T.cell,name:T.label,type:T.parentKind||T.kind,page:itemPage[T.wid],gone:false}]}];
  return b;
}
const defGesture = c=>(c.type==="knob"||c.type==="fader")?"Turn":"Press";
const defWA = (g,T)=>g==="Turn"?"Value":g==="Long Press"?"Long Press":g==="Double Tap"?"Double-Tap":"Press";
function addMap(c, gesture, T, wa, quiet){
  if (c.noNum){ if(!quiet) toast(NONUM_MSG, 7000); return null; }                 // never writes a binding with the normal set's number
  if (isGlob(curProf())){ const why=globWhyNot(T, gesture); if (why){ if(!quiet) toast(why, 7000); return null; } }
  const gw = quiet? [] : viewWarnLines(c, gesture);          // other viewed profiles that already use this control: warn, mapping stays allowed
  const b=newBinding(c,gesture,T,wa); binds.push(b); st.changes.push({kind:"add",b,status:"new"});
  if(!quiet) toast(`Mapped ${c.label} (${gesture.includes(" ")? gesture : gesture.toLowerCase()}) → ${T.action||tLabel(T)}`+(gw.length? " · WARNING: "+gw.join(" ") : ""), gw.length? 10000 : 0);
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
  const run=()=>{
    const aw = pairs.length>1? autoViewWarn(pairs) : "";
    pairs.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); addMap(c,g,allT[p.w],defWA(g,allT[p.w]),pairs.length>1);});
    if (pairs.length>1) toast(`Mapped ${pairs.length} pairs`+(aw? " · WARNING: "+aw : ""), aw? 10000 : 0);
    st.arm=null; renderAll();
  };
  if (!askClash(pairs.map(p=>({c:ctrlById(p.c), g:GEST_NAME(defGesture(ctrlById(p.c)))})), run)) run();
}

/* ---------- selection ---------- */
function selectClick(side,id,shift,alt){
  const ids = alt? [id] : (groupOf(side,id)? groupOf(side,id).ids.slice() : [id]);
  const set=st.sel[side];
  const addId=i=>{ if (!set.has(i)){ set.add(i); if (side==="c") st.selHow.set(i,"click"); } };   // a deselected id comes back LAST
  if (shift){ const allIn=ids.every(i=>set.has(i)); ids.forEach(i=>allIn?set.delete(i):addId(i)); }
  else { set.clear(); ids.forEach(addId); }
  st.auto=null; st.edit=null;
  renderAll();
}
function renderAll(){renderBars(); renderPage(); renderCtrl(); renderSide();}
function clearAll(){st.setEd=null; st.sel.c.clear(); st.sel.w.clear(); st.arm=null; st.pick=null; st.auto=null; st.edit=null;}

/* hover: partner on the other side gets brighter */
let hovEls=[];
document.addEventListener("mouseover", e=>{
  const el=e.target.closest(".s[data-c],.w[data-w]"); hovEls.forEach(x=>x.classList.remove("hov")); hovEls=[];
  if (!el || drag || window.teMqActive) return;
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
    if (!confirm(mapped.length+" of the "+ids.length+" selected shape"+(ids.length===1?"":"s")+" belong"+(ids.length===1&&mapped.length===1?"s":"")+" to controls that are mapped in this project ("+nm.slice(0,6).join(", ")+(nm.length>6?", …":"")+"; "+total+" mapping"+(total===1?"":"s")+").\n\nDeleting only hides the shape: the mappings and the MIDI values stay as they are. Delete anyway?")) return;
  }
  const snap={custom:{}, hidden:[]};
  ids.forEach(sid=>{ if (S[sid].custom){ snap.custom[sid]=S[sid]; delete S[sid]; } else { H.add(sid); snap.hidden.push(sid); } });
  snap.at=st.changes.length; st.shapeUndo[d.key].push(snap); st.sel.c.clear(); st.auto=null; st.shapesDirty[d.key]=true;
  toast("Deleted "+ids.length+" shape"+(ids.length===1?"":"s")+" · Undo brings "+(ids.length===1?"it":"them")+" back"+(mapped.length?" · mappings kept":"")+(st.mode?" · Done puts it in the changes":""));
  stageOutsideEdit(); renderAll();
}
function restoreShapes(){
  const d=dev(), H=st.hidden[d.key]; if (!H.size) return;
  const was=[...H]; H.clear(); st.shapeUndo[d.key].push({custom:{}, hidden:[], restored:was, at:st.changes.length}); st.shapesDirty[d.key]=true;
  toast("Restored "+was.length+" deleted shape"+(was.length===1?"":"s")+(st.mode?" · Done puts it in the changes":"")); stageOutsideEdit(); renderAll();
}
function stageOutsideEdit(){ if (!st.mode) stageDirty(true); }

const teCanonJ = x=>JSON.stringify(x, (k,v)=>{ if (v && typeof v==="object" && !Array.isArray(v)){ const o={}; Object.keys(v).sort().forEach(q=>{ o[q]=v[q]; }); return o; } return v; });
/* ---------- Own numbers per control per bank ---------- */
const sharedMsg = (b,key)=>({kind:b.kind, num:(key.ownOnly||b.num==null)?null:b.num+(key.numOffset||0), ch:key.ch!=null?key.ch:b.ch});
function bankJson(d){   // the live banks as the file form (the order of the fields stays name, kind, keys, ids/members)
  return d.banks.map(b=>{ const o={name:b.name}; if (b.kind) o.kind=b.kind; if (b.requires) o.requires=b.requires;
    o.keys=b.keys.map(k=>{ const r={}; if (k.id!=null) r.id=k.id; r.label=k.label; if (k.numOffset!=null) r.numOffset=k.numOffset; if (k.ch!=null) r.ch=k.ch; if (k.ownOnly) r.ownOnly=true;
      if (k.q) r.q=k.q; if (k.unmapped) r.unmapped=true; if (k.setName) r.setName=k.setName; if (k.names) r.names=JSON.parse(JSON.stringify(k.names));
      if (k.own && Object.keys(k.own).length) r.own=JSON.parse(JSON.stringify(k.own)); return r; });
    if (b.members) o.members=b.members.slice(); else o.ids=b.ids; return o; });
}
/* the one place a banks change leaves this view: a pending change of the editor page (nothing is written here) */
function commitBanks(nb, msg, bankState){
  const d=dev(); if (!API || !API.stageNumbers){ toast("This editor page cannot take value changes (reload the editor)."); return false; }
  try { API.stageNumbers(d.key, [], null, null, nb, FILE_BANKS[d.key]||[]); } catch(e){ toast("Banks NOT staged: "+e); return false; }
  d.banks=nb.map(mkBank);
  st.bank[d.key]=d.banks.map((b,i)=>Math.min((bankState||st.bank[d.key])[i]||0, b.keys.length-1));
  if (msg) toast(msg, 6500);
  return true;
}
function ownDraft(){
  const box=document.querySelector(".ownmsg"); if (!box) return null;
  const copy=ctrlById(box.dataset.cid); if (!copy || !copy.bank) return null;
  const num=$("ownNum").value.trim(), ch=$("ownCh").value.trim();
  return {copy, b:baseCtrl(copy), kind:$("ownType").value, num:/^\d+$/.test(num)?+num:null, ch:/^\d+$/.test(ch)?+ch:null};
}
function ownEditor(c){
  if (!c.bank || c.qAll || c.bankIdx==null) return "";
  const b=baseCtrl(c), bk=dev().banks[c.bankIdx], key=bk.keys[c.bank], o=(key.own||{})[b.id], sh=sharedMsg(b,key);
  const sw = sh.num==null? "value not known" : msgWords(sh.kind,sh.num,sh.ch);
  return `<h4>Own message in ${esc(bk.name)} ${esc(key.label||"")}</h4><div class="ownmsg" data-cid="${esc(c.id)}">
   <div class="hint">${key.ownOnly? (c.noNum? "No values yet in this state: type what the controller sends here. Until then this control is not mapped and not warned about." : "This state has its own values only; this control's value is set here.") : o? "This control has its own message in this set; it wins over the shared offset." : "Now the shared rule applies: plain value + the set's offset ("+esc(sw)+"). Change a field to give this control its own message in this set only."}</div>
   ${c.num!=null && c.kind===b.kind && c.num===b.num && c.ch===b.ch? `<div class="warnl">Same message as in the normal set (${esc(msgWords(c.kind,c.num,c.ch))}): Loopy can't tell the two apart, so a mapping here also runs in the normal set. Enter what the controller really sends in this set.</div>` : ""}
   <div class="row"><label>Type</label><select id="ownType"><option value="note" ${c.kind==="note"?"selected":""}>Note</option><option value="cc" ${c.kind==="cc"?"selected":""}>CC</option></select></div>
   <div class="row"><label>Value (0–127)</label><input type="number" id="ownNum" min="0" max="127" step="1" value="${c.num==null?"":c.num}"></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="ownCh" min="1" max="16" step="1" value="${c.ch==null?"":c.ch}"></div>
   <div id="ownWarn"></div>
   <div class="row"><button id="ownBack" ${o?"":"disabled"} title="Remove this control's own message: ${key.ownOnly?"it has no value again":"the set's shared offset applies again"}">${key.ownOnly?"Clear the values":"Back to shared offset"}</button></div>
   </div>`;
}
function ownPreview(final=true){
  const d=ownDraft(); if (!d || !final) return;
  const ok=d.num!=null&&d.num<=127&&d.ch!=null&&d.ch>=1&&d.ch<=16;
  $("ownWarn").innerHTML = ok? dupLines(numEntries({}, null, d.copy.bankIdx, {[d.b.id]:{kind:d.kind,num:d.num,ch:d.ch}})).join("") : "";
}
/* give copies (bank copies of controls) their own message; a field equal to the shared one is not stored. rows: [{copy, kind, num, ch}] */
function setOwnRows(rows){
  const d=dev(), nb=bankJson(d); let changed=0;
  const oldE=numEntries({},null,-1);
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
  if (!changed) return toast("Nothing changed: these controls already have these values.");
  let note="", okb=false;
  const bname=dev().banks[rows[0].copy.bankIdx].name;
  const go=()=>{ okb=commitBanks(nb, changed+" own message"+(changed===1?"":"s")+" in "+bname); if (okb) note=clashNote(moveMappings(changedEntries(oldE, numEntries({},null,-1)))); };
  if (API.batch) API.batch(go); else go();
  if (okb){ st.numNote = note? {id:rows.length===1?baseCtrl(rows[0].copy).id:"*", html:note} : null; st.numPrev=null; delete st.multi; renderAll(); }
}
function applyOwn(back, d0){
  const d=d0||ownDraft(); if (!d) return;
  if (back) return setOwnRows([{copy:d.copy, back:true}]);
  if (d.kind!=="note" && d.kind!=="cc") return toast("Choose Note or CC first.");
  if (d.num==null || d.num>127) return toast("Value must be 0–127.");
  if (d.ch==null || d.ch<1 || d.ch>16) return toast("Channel must be 1–16.");
  if (d.kind===d.copy.kind && d.num===d.copy.num && d.ch===d.copy.ch) return;     // same as it is now: nothing to change
  setOwnRows([{copy:d.copy, kind:d.kind, num:d.num, ch:d.ch}]);
}

/* ---------- Edit Shift/Bank Buttons: the side panel, steps 1-5 (the banks are staged by commitBanks) ---------- */
const picCtrls = ()=>(CM.pictures[dev().key]||{controls:[]}).controls;
const bankIdsOf = (d,b)=>((CM.pictures[d.key]||{controls:[]}).controls).filter(c=>b.re.test(c.id) && !d.banks.some(x=>x.keys.some(k=>k.id===c.id))).map(c=>c.id);
const plainIdsOfSel = ()=>{ const out=[], E=st.setEd||{}; st.sel.c.forEach(id=>{ const c=ctrlById(id), b=c&&baseCtrl(c); if (b && !out.includes(b.id) && !(E.p&&E.p.id===b.id) && !(E.s&&E.s.id===b.id)) out.push(b.id); }); return out; };
/* every button that switches something on its own (no other button needed), and the buttons on top of one */
/* disp = the name in a list: a Shift / secondary button by its name, a bank button with its bank ("Pad bank A") */
const setDisp = (b,k)=> b.kind==="shift" || b.requires? k.label : b.name+" "+k.label;
function setPrimaries(){ const out=[]; dev().banks.forEach((b,bi)=>{ if (!b.requires) b.keys.forEach((k,ki)=>{ if (k.id) out.push({id:k.id, bi, ki, name:k.label, disp:setDisp(b,k)}); }); }); return out; }
function setSecondaries(pid){ const out=[]; dev().banks.forEach((b,bi)=>{ if (b.requires===pid) b.keys.forEach((k,ki)=>{ if (k.id) out.push({id:k.id, bi, ki, name:k.label, disp:setDisp(b,k)}); }); }); return out; }
const setBtn = x=>({orig:true, id:x.id, bi:x.bi, ki:x.ki, name:String(x.name||x.disp||((dev().banks[x.bi]||{}).kind==="shift"? (dev().banks[x.bi]||{}).name : "")||x.id), disp:x.disp, fresh:false, ids:null});   // an existing button comes with its name, so Next works at once
function setOpen(){ st.sel.c.clear(); st.sel.w.clear(); st.arm=null; st.setEd={step:1, p:null, sec:null, s:null, stage:"p", err:""}; }
function setStage(who){   // step 5 for the primary or the secondary: its controls are selected already when it exists
  const e=st.setEd, x=e[who], d=dev(); e.step=5; e.stage=who; e.err=""; st.sel.c.clear();
  const ids= x.ids || (x.fresh? [] : bankIdsOf(d, d.banks[x.bi]));
  controls().forEach(c=>{ const b=baseCtrl(c); if (b && ids.includes(b.id)) st.sel.c.add(c.id); });
  renderAll();
}
function setPhoto(id, alt){
  const e=st.setEd, d=dev(), sid=shapeId(id);
  if (e.step===5){ if (ctrlById(id) && sid!==e.p.id && !(e.s && sid===e.s.id)) selectClick("c",id,true,alt); return; }
  if (e.step!==1 && e.step!==4) return;
  const first=e.step===1;
  const old= first? setPrimaries().find(x=>x.id===sid) : setSecondaries(e.p.id).find(x=>x.id===sid);
  if (old){ if (first){ e.p=setBtn(old); e.step=2; } else e.s=setBtn(old); e.err=""; return renderAll(); }
  if (!st.shapes[d.key][sid] || isHidden(sid) || isKeyId(sid) || d.banks.some(b=>b.re.test(sid)) || (!first && sid===e.p.id)) return;
  const nb={id:sid, fresh:true, name:"", ids:null};
  if (first){ e.p=nb; e.step=2; } else e.s=nb;
  e.err=""; renderAll();
}
function setNames(){ const e=st.setEd; if (!e) return; if ($("seName") && e.p && e.step===2) e.p.name=$("seName").value; if ($("seSName") && e.s) e.s.name=$("seSName").value; }
function setNext(){
  setNames(); const e=st.setEd, fail=m=>{ e.err=m; renderSide(); };
  if (e.step===2){ if (!String(e.p.name||"").trim() && e.p.orig) e.p.name=setBtn(setPrimaries().find(y=>y.id===e.p.id)||e.p).name; if (!String(e.p.name||"").trim()) return fail("Give it a name."); e.p.name=e.p.name.trim(); e.step=3; e.err=""; return renderSide(); }
  if (e.step===4){ if (!e.s) return fail("Click a button on the photo."); if (!String(e.s.name||"").trim() && e.s.orig) e.s.name=setBtn(setSecondaries(e.p.id).find(y=>y.id===e.s.id)||e.s).name; if (!String(e.s.name||"").trim()) return fail("Give it a name."); e.s.name=e.s.name.trim(); return setStage("s"); }
  if (e.step===5){
    const ids=plainIdsOfSel(); if (!ids.length) return fail("Select at least one control.");
    e[e.stage].ids=ids;
    return setFinish();
  }
}
/* all staged at once; mappings are never touched (they stay on their MIDI numbers) */
function setFinish(){
  const e=st.setEd, d=dev(), nb=bankJson(d), fail=m=>{ e.err=m; renderSide(); };
  const names=nb.map(b=>b.name.toLowerCase()), fresh=[];
  const take=(x, requires)=>{
    if (x.fresh){
      fresh.push(x.id);
      if (names.includes(x.name.toLowerCase())) return fail("“"+x.name+"” is already used.");
      const b={name:x.name, kind:"shift"}; if (requires) b.requires=requires;
      b.keys=[{label:"Normal"},{id:x.id, label:x.name, ownOnly:true}]; b.members=(x.ids||[]).slice(); nb.push(b); names.push(x.name.toLowerCase());
      const S=st.shapes[d.key][x.id]; if (S) S.custom=false;
    } else {
      const b=nb[x.bi]; b.keys[x.ki].label=x.name; if (x.ids){ delete b.ids; b.members=x.ids.slice(); }
      if (b.kind==="shift" && b.keys.length===2) b.name=x.name;
    }
    return true;
  };
  if (!take(e.p, "")) return;
  if (e.sec && e.s && !take(e.s, e.p.id)) return;
  /* a button that becomes a new Shift / Bank button no longer sends a message the page maps: its own mappings (every profile of the project, never a global profile) go in the same undo step */
  const gone=binds.filter(b=>!b.glob && b.device===d.key && fresh.some(id=>{ const c=picCtrls().find(x=>x.id===id); return c && c.num!=null && b.msg.type===c.kind && b.msg.num===c.num && b.msg.ch===c.ch; }));
  let ok=false;
  const run=()=>{ ok=commitBanks(nb, "Shift/Bank button"); if (ok && gone.length){ gone.forEach(b=>removeMap(b,true)); flush(); } };
  if (API && API.batch) API.batch(run); else run();
  st.setEd=null; st.sel.c.clear();
  if (ok) renderAll(); else renderSide();
}
/* Remove takes the function away; the mappings stay (Undo brings it back) */
function setRemove(id){
  const d=dev(), nb=bankJson(d), gone=new Set([id]);
  for (let again=true; again;){ again=false; nb.forEach(b=>{ if (b.requires && gone.has(b.requires)) b.keys.forEach(k=>{ if (k.id && !gone.has(k.id)){ gone.add(k.id); again=true; } }); }); }
  /* only the button goes: every other state keeps its numbers. The plain set (first key) stays as a state without a button; a bank that is left with no button and no flag is dropped */
  const out=[]; nb.forEach(b=>{ b.keys=b.keys.filter((k,i)=>{ if (!(k.id && gone.has(k.id))) return true; if (i===0){ delete k.id; return true; } return false; });
    if (b.requires && gone.has(b.requires)) delete b.requires;
    if (b.keys.some(k=>k.id||k.q)) out.push(b); });
  if (!commitBanks(out, "Removed", out.map(()=>0))) return;
  st.sec[d.key]={}; if (st.setEd && st.setEd.step===1) st.setEd.err=""; renderAll();
}
function renderSetEditor(){
  const e=st.setEd, sd=$("side"), err=e.err? `<div class="warnl">${esc(e.err)}</div>` : "";
  const list=(arr,fn)=>arr.map((x,i)=>`<div class="card" style="cursor:pointer" data-se="${fn}:${x.id}"><b>${esc(x.disp||x.name)}</b> <button class="danger" data-se="rm:${esc(x.id)}">Remove</button></div>`).join("");
  let h=`<h3>Shift/Bank Buttons</h3>`;
  if (e.step===1) h+=`<h4>1. Primary button</h4>`+list(setPrimaries(),"usep")+`<div class="hint">Pick a button from the list, or click a new one on the photo.</div>`;
  else if (e.step===2) h+=`<h4>2. Name</h4><div class="hint">Type the name this button shows, then press Next.</div><div class="row"><input id="seName" maxlength="20" value="${esc(e.p.name)}"></div>${err}<div class="row"><button class="primary" data-se="next">Next</button></div>`;
  else if (e.step===3) h+=`<h4>3. Secondary function</h4><div class="hint">Should a second button add another function while this one is on?</div><div class="row"><button data-se="yes">Yes</button><button data-se="no">No</button></div>`;
  else if (e.step===4){
    h+=`<h4>4. Secondary button</h4>`+list(setSecondaries(e.p.id),"uses")+`<div class="hint">Pick the second button from the list, or click a new one on the photo, then name it.</div>`;
    if (e.s) h+=`<div class="row"><input id="seSName" maxlength="20" value="${esc(e.s.name)}"></div>${err}<div class="row"><button class="primary" data-se="next">Next</button></div>`;
  } else {
    const n=plainIdsOfSel().length, who=e[e.stage];
    h+=`<h4>5. Active controls: ${esc(who.name)}</h4><div class="hint">Click the controls this button changes while it is on, then press Done.</div><div class="count"><b>${n}</b> selected</div>${err}<div class="row"><button class="primary" data-se="next">Done</button></div>`;
  }
  sd.innerHTML=h;
}
$("side").addEventListener("input", e=>{ if (st.setEd && (e.target.id==="seName"||e.target.id==="seSName")) setNames(); });
$("side").addEventListener("click", e=>{
  const t=e.target.closest("[data-se]"); if (!t || !st.setEd) return;
  const [a,x]=t.dataset.se.split(":"), E=st.setEd; setNames();
  if (a==="rm") return setRemove(x);
  if (a==="usep"){ const o=setPrimaries().find(y=>y.id===x); if (o){ E.p=setBtn(o); E.step=2; E.err=""; renderAll(); } return; }
  if (a==="uses"){ const o=setSecondaries(E.p.id).find(y=>y.id===x); if (o){ E.s=setBtn(o); E.err=""; renderAll(); } return; }
  if (a==="yes"){ E.sec=true; E.step=4; E.err=""; return renderAll(); }
  if (a==="no"){ E.sec=false; E.s=null; return setStage("p"); }
  if (a==="next") return setNext();
});
$("setsBtn").onclick=()=>{ if (st.setEd) st.setEd=null; else setOpen(); renderAll(); };

/* ---------- events ---------- */
let suppressClick=false, lastSide="c";
document.addEventListener("click", e=>{
  if (suppressClick){suppressClick=false; return;}
  if (!e.target.closest("#cmenu")) hideMenu();
  const t=e.target.closest("[data-p],[data-d],[data-w],[data-c],[data-assign],[data-wassign],[data-pickw],[data-picka],[data-edit],[data-del],[data-tool],[data-draw],[data-cm],#ppSet,#ppClear,#pickCancel,#cleanLinks,#autoOk,#autoCancel,#edOk,#edCancel,#rgClr,#edT,#nsUse,#nsNomap,#nsDel,[data-move]");
  if (!t) return;
  const sh=e.shiftKey||e.ctrlKey||e.metaKey;   // Shift or Ctrl / Cmd click adds / removes one control
  if (t.dataset.cm){if(!t.disabled) runCmd(t.dataset.cm,lastSide); return;}
  if (t.dataset.tool){st.tool=t.dataset.tool; st.arm=null; st.pick=null; if(st.mode) leaveEdit(); return renderAll();}
  if (t.dataset.draw){st.draw = st.draw===t.dataset.draw?"":t.dataset.draw; return renderAll();}
  if (t.dataset.p){st.page=+t.dataset.p; st.sel.w.clear(); st.auto=null; const l=applyPageLink(); if(l) toast("Page "+page().n+" → profile "+l.prof+" (page link)"); return renderAll();}
  if (t.id==="ppSet"){ if (isGlob(curProf())) return; const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=curProf(); st.changes.push({kind:"pp",sid,prev,status:"new"}); applyPageLink(); toast("Page "+page().n+" now switches to "+curProf()+" when it opens"); return renderAll();}
  if (t.id==="ppClear"){const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=null; st.changes.push({kind:"pp",sid,prev,status:"new"}); toast("Page "+page().n+" no longer switches the profile"); return renderAll();}
  if (t.id==="cleanLinks"){const removed=orphanLinks(); st.linksGone=true; st.changes.push({kind:"ppclean",removed,status:"new"}); toast("Old page links marked for removal"); return renderAll();}
  if (t.id==="pickCancel"){st.pick=null; return renderAll();}
  if (t.dataset.assign){st.pick={ctrl:ctrlById([...st.sel.c][0]),gesture:t.dataset.assign,q:""}; return renderAll();}
  if (t.dataset.wassign){st.pick={widget:t.dataset.wassign}; return renderAll();}
  if (t.dataset.del){removeMap(binds[+t.dataset.del]); return renderAll();}
  if (t.dataset.move){moveMap(binds[+t.dataset.move]); return renderAll();}
  if (t.dataset.edit){st.edit={b:binds[+t.dataset.edit]}; return renderSide();}
  if (t.id==="rgClr"){ rangeChange("rgClr", +t.dataset.b); return renderAll(); }
  if (t.id==="edCancel"){st.edit=null; return renderSide();}
  if (t.id==="edT"){st.pick={retarget:st.edit.b,q:""}; return renderAll();}
  if (t.id==="edOk"){finishEdit({gesture:$("edG").value, wa:$("edW")?$("edW").value:null}); return;}
  if (t.dataset.pickw||t.dataset.picka){const pk=st.pick;
    if (pk.retarget){st.pick=null; st.edit={b:pk.retarget}; finishEdit({target:allT[t.dataset.pickw]}); return;}
    const wa=$("waSel")?$("waSel").value:"Toggle";
    const T0 = t.dataset.pickw? allT[t.dataset.pickw] : pickAct(t.dataset.picka), go=()=>{ addMap(pk.ctrl, pk.gesture, T0, wa); st.pick=null; renderAll(); };
    if (askClash([{c:pk.ctrl, g:pk.gesture}], go)) return; return go();}
  if (t.id==="autoCancel"){st.auto=null; return renderAll();}
  if (t.id==="autoOk"){
    const re=st.autoMode==="remap";
    const run=()=>{ let nr=0;
    if (re){const rs=removalSet(); nr=rs.length; rs.forEach(b=>removeMap(b,true));}
    const aw=autoViewWarn(); let nOk=0;
    st.auto.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); if (addMap(c,g,allT[p.w],defWA(g,allT[p.w]),true)) nOk++;});
    toast((re?"Remap: "+nr+" removed, ":"Automap: ")+nOk+" mapped"+(nOk<st.auto.length? " ("+(st.auto.length-nOk)+" not possible in a global profile)" : "")+" · Undo steps back one by one"+(aw? " · WARNING: "+aw : ""), aw? 10000 : 0); st.auto=null; renderAll(); };
    const rs0 = re? removalSet() : [];
    if (askClash(st.auto.map(p=>({c:ctrlById(p.c), g:defGesture(ctrlById(p.c))})), run, rs0)) return; return run();}
  if (t.id==="nsUse"){const S=st.shapes[dev().key], id=t.dataset.id, cid=$("nsSel").value, sh=S[id]; S[cid]={...sh,custom:false,grp:(S[cid]||{}).grp}; delete S[id]; st.sel.c.clear(); toast("Shape now belongs to "+$("nsSel").selectedOptions[0].text.split(" – ")[0]); return renderAll();}
  if (t.id==="nsNomap"){const id=t.dataset.id, lab=$("nsLabel").value.trim()||"Device button"; st.nomap[dev().key].push({id,label:lab,why:"You marked it: the controller handles it itself (no MIDI to Loopy)."}); st.shapes[dev().key][id].custom=false; return renderAll();}
  if (t.id==="nsDel"){delete st.shapes[dev().key][t.dataset.id]; st.sel.c.clear(); return renderAll();}

  if (t.dataset.w){ const key=t.dataset.w; if (allT[key].kind==="text") return; lastSide="w";
    if (st.pick && st.pick.ctrl){const pk=st.pick, wa=$("waSel").value, go=()=>{ addMap(pk.ctrl,pk.gesture,allT[key],wa); st.pick=null; renderAll(); };
      if (askClash([{c:pk.ctrl, g:pk.gesture}], go)) return; return go();}
    if (st.pick && st.pick.retarget){const b=st.pick.retarget; st.pick=null; st.edit={b}; return finishEdit({target:allT[key]});}
    if (st.arm || st.tool==="map") return mapClick("w",key,sh);
    return selectClick("w",key,sh,e.altKey);}
  if (t.dataset.c){ const id=t.dataset.c; lastSide="c";
    if (st.mode) return;                                         // edit mode: pointer events
    const f=fnById(id);
    if (st.setEd) return setPhoto(id, e.altKey);
    if (f && !ctrlById(id)){ const msg=switchFn(f); st.sel.c.clear(); st.arm=null; st.sel.c.add(id); toast(msg); return renderAll();}
    if (f && st.tool!=="map" && !st.arm && !st.pick){ toast(switchFn(f)); }            // a button that is also a control: the click switches AND selects it
    if (st.nomap[dev().key].some(n=>n.id===id) && !isKeyId(id)){ st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.pick && st.pick.widget){const c=ctrlById(id), g=$("gSel").value, T=allT[st.pick.widget], go=()=>{ if(c) addMap(c,g,T,defWA(g,T)); st.pick=null; renderAll(); };
      if (c && askClash([{c, g}], go)) return; return go();}
    if (!ctrlById(id)){st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.arm || st.tool==="map") return mapClick("c",id,sh);
    return selectClick("c",id,sh,e.altKey);}
});
/* a click on a function key (Shift / Bank button, APC Shift layer, APC encoder set): switch its state. Returns the text for the toast. */
function switchFn(f){
  const d=dev(), K=d.key, sec=(st.sec[K]=st.sec[K]||{});
  if (f.act!=="bank") return "";
  if (!f.reqOn) return "";   // a secondary without its primary: nothing is switched
  const b=d.banks[f.bi], was=effBank(d,f.bi)===f.n-1;
  if (f.shift) st.bank[K][f.bi]= was? 0 : f.n-1;
  else if (b.requires){ if (was && sec[f.bi]){ sec[f.bi]=false; st.bank[K][f.bi]=0; } else { st.bank[K][f.bi]=f.n-1; sec[f.bi]=true; } }
  else st.bank[K][f.bi]=f.n-1;
  d.banks.forEach((o,j)=>{ if (j!==f.bi && o.requires && b.keys.some(x=>x.id===o.requires)){ if (o.kind==="shift") st.bank[K][j]=0; sec[j]=false; } });   // the buttons on top of this one start over
  const now=effBank(d,f.bi), engaged= f.shift? now>0 : b.requires? !!sec[f.bi] : now>0;
  if (engaged && b.requires) d.banks.forEach((o,j)=>{ if (j!==f.bi && o.requires===b.requires){ st.bank[K][j]=0; sec[j]=false; } });   // secondaries of one primary are exclusive, whatever bank they sit in or controls they switch
  if (engaged){   // another bank for the same controls replaces the current one
    const mine=bankIdsOf(d,b), rb=f.req? d.banks.findIndex(x=>x.keys.some(k=>k.id===f.req)) : -1;
    d.banks.forEach((o,j)=>{ if (j===f.bi || j===rb || o.requires && b.keys.some(x=>x.id===o.requires)) return;
      if (bankIdsOf(d,o).some(id=>mine.includes(id))){ st.bank[K][j]=0; sec[j]=false; } });
  }
  return "";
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
  if (target && isGlob(curProf())){ const why=globWhyNot(target, gesture); if (why){ st.edit=null; st.pick=null; toast(why, 7000); return renderAll(); } }
  const old=st.edit.b, i=binds.indexOf(old); if(i<0){st.edit=null; return renderAll();}
  const pic=CM.pictures[old.device], base=pic.controls.find(c=>c.kind===old.msg.type&&c.num===old.msg.num&&c.ch===old.msg.ch);
  const qk=qKeyOf(old), c={...base, q:qk? qk.key.q : ""};
  const a0=old.actions[0], t0=(a0.targets||[])[0];
  const g = gesture || GEST[old.msg.gesture];
  const tgt = target || (t0&&!t0.gone? allT[keysOfT(t0)[0]] : null);
  let nw;
  if (tgt) nw=newBinding(c,g,tgt,wa||(target?defWA(g,tgt):a0.wa)||defWA(g,tgt));
  else {nw=newBinding(c,g,{action:a0.id},""); nw.actions=old.actions;}
    nw.prof=old.prof; nw.dev=old.dev;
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
function specOf(a, trig){                       // one action -> one hw_set spec, or {bad: reason}
  const fr = sp=>{ const f=a._from!=null? a._from : sp.from; if (f==null || f===trig){ if (sp.from==null) return sp; const c=Object.assign({}, sp); delete c.from; return c; } return Object.assign({}, sp, {from:f}); };   // build 6: a moved mapping names the trigger it came from
  if (a._spec) return a._spec.keep!=null? fr(a._spec) : a._spec;            // untouched (from the file, or already staged)
  const t=(a.targets||[])[0];
  if (!t || t.id==null) return {bad:"no target"};
  if (a.id==="Trigger Widget"){
    const typ=widgetType(t.id), wa=t.cell!=null? "Press#"+t.cell : a.wa;
    if (CELL_TYPES.has(typ)) { if (t.cell==null) return {bad:"a "+typeName(typ)+" needs one cell"}; }
    else if (!(WIDGET_WA[typ]||[]).includes(wa)) return {bad:"“"+gWord(wa)+"” is not a widget action Loopy sends to a "+typeName(typ)};
    return a._keep!=null? fr({keep:a._keep, subj:"#"+t.id, wa}) : {make:"trigger", subj:"#"+t.id, wa};
  }
  if (MAKE_OF[a.id]) return a._keep!=null? fr({keep:a._keep, subj:"#"+t.id}) : {make:MAKE_OF[a.id], subj:"#"+t.id};
  return {bad:"“"+a.id+"” can not be made here yet"};
}
function whyNotWritten(b){               // null = writable; else a short reason
  if (b.glob){ const g=GPI(b.glob); if (!g.orig.has(b.trig) && !RE_NEW.test(b.trig)) return "a trigger form this editor may not create in a global profile";
    for (const a of b.actions){ const s=globSpec(a); if (s.bad) return s.bad; } return null; }
  if (!b.dev) return "this profile has no "+b.device+" file yet";
  const known = FILE_TRIGS.has(b.dev+"\u0000"+b.trig);
  if (!known && !RE_NEW.test(b.trig)) return "a trigger form this editor may not create yet";
  for (const a of b.actions){ const s=specOf(a, b.trig); if (s.bad) return s.bad; }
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
  return {rows, bad: rows.map(whyNotWritten).find(Boolean)||null, specs: rows.flatMap(b=>b.actions.map(a=>specOf(a, b.trig)))};
}
/* v0.17: the moved global mappings of one profile, each with the control that moved it and its line for the Changes list */
function globKids(path, list){
  const g=GPI(path), seen=new Set(), out=[];
  list.forEach(c=>{ const nw=c.nw; if (!nw || nw.glob!==path || seen.has(nw.trig)) return;
    const ctl=MOVE_CTL.get(mvKey(nw, nw.trig)), from=(nw.actions.find(a=>a._from!=null)||{})._from; if (!ctl || from==null || from===nw.trig) return;
    seen.add(nw.trig);
    const rows=binds.filter(b=>b.glob===path && b.trig===nw.trig);
    const sum=rows.flatMap(b=>b.actions).map(a=>a.id+(a.wa? " ("+gWord(a.wa)+")" : "")+" → "+((a.targets||[]).map(t=>t.name||t.posText||"").filter(Boolean).join(", ")||a.subj||"—")).join(" + ");
    out.push({to:nw.trig, from, ctl, device:nw.device, line:g.name+" (global) · "+gWord((API.parseTrig && API.parseTrig(nw.trig) || {}).gesture||"press")+": "+sum}); });
  return out;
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
    (groups[g]=groups[g]||[]).push(MOVE_CTL.has(k)? {dev:dv, trig, specs:r.specs, ctl:MOVE_CTL.get(k)} : {dev:dv, trig, specs:r.specs});
  });
  Object.entries(groups).forEach(([pd, ch])=>{const [prof, device]=pd.split("\u0000"); API.stageFor(prof, device, ch); out.n+=ch.length;});
  Object.entries(gt).forEach(([path, trigs])=>{ const r=stageGlobalFor(GPI(path), [...trigs], globKids(path, list)); out.n+=r.n; out.skipped.push(...r.skipped); });   // global profiles: edits for the NEW copy
  return out;
}
const shapesDirtyAny = ()=>Object.values(st.shapesDirty).some(Boolean);
/* Every change is staged at once (as one undo step of the editor); the top row's Apply to draft counts and applies them. */
function flush(){
  if (!API) return;
  const list=st.changes.filter(c=>c.status==="new"), dirty=shapesDirtyAny();
  if (!list.length && !dirty) { st.changes.length=0; return; }
  const run=()=>{
    if (list.length){ saveMappings(list); if (list.some(c=>c.kind==="pp"||c.kind==="ppclean")) savePageLinks(); }
    if (dirty) stageDirty(true);
  };
  if (API.batch) API.batch(run); else run();
  st.changes.length=0;
}
function closeView(){ flush(); API.close(); }
document.addEventListener("keydown", e=>{
  if (e.key==="Escape"){hideMenu(); if (st.arm||st.pick||st.auto||st.draw||st.edit||st.setEd){st.setEd=null; st.arm=null; st.pick=null; st.auto=null; st.draw=""; st.edit=null;} else if (st.tool==="map" && !st.mode) st.tool="select"; else if (st.sel.c.size||st.sel.w.size) {st.sel.c.clear(); st.sel.w.clear();} else return closeView(); renderAll();}
  if (e.key==="Enter" && st.arm && st.arm.more.size) commitMap();
  const tg=e.target||{}, typing = /^(TEXTAREA|SELECT)$/.test(tg.tagName||"") || (tg.tagName==="INPUT" && !/^(range|checkbox|radio|button|submit|file)$/i.test(tg.type||"text"));   // a slider or checkbox that still has the focus is not typing
  if ((e.ctrlKey||e.metaKey) && !typing && (st.mode==="edit" || e.key.toLowerCase()==="z")){
    const k=e.key.toLowerCase();
    if (k==="c"){ e.preventDefault(); copyShapes(); }
    else if (k==="v"){ e.preventDefault(); pasteShapes(); }
    else if (k==="z" && !e.shiftKey && API.canUndo && API.canUndo()){ e.preventDefault(); undoStep(); }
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
/* Range / speed of a knob's mapping: staged at once when the field is left (or Enter); "back to full range" is a button. */
function rangeChange(kind, bi){
  const b=binds[bi]; if(!b) return false;
  const a=b.actions.find(x=>x.range)||b.actions.find(x=>x.id==="Trigger Widget")||b.actions[0], sp=specOf(a, b.trig);
  if (sp.bad){toast("Can't change: "+sp.bad); return false;}
  const ns=Object.assign({}, sp);
  if (kind==="spSet"){const v=parseFloat(document.getElementById("spV").value); if(!(v>=0.1&&v<=10)){toast("Speed: 0.1 to 10"); return false;}
    if (v===((a.params||{})["Relative Control Speed"]!=null? a.params["Relative Control Speed"] : 1)) return false;
    ns.speed=v; a.params=Object.assign({}, a.params, {"Relative Control Speed":v});}
  else if (kind==="rgClr"){ns.range=null; a.range=null;}
  else {const lo=parseFloat(document.getElementById("rgLo").value)/100, hi=parseFloat(document.getElementById("rgHi").value)/100;
    if(!(lo>=0&&hi<=1&&lo<hi)){toast("Min must be below max (0–100 %)"); return false;}
    const r=[Math.round(lo*1e4)/1e4, Math.round(hi*1e4)/1e4], cur=a.range||[0,1];
    if (r[0]===cur[0] && r[1]===cur[1]) return false;
    ns.range=r; a.range=ns.range;}
  if (ns.keep==null && !ns.make) return false;
  a._spec=ns; st.changes.push({kind:"range",b,status:"new"}); return true;
}
/* The side panel has no Apply buttons: a value counts when its field is left (change event) or Enter is pressed. The values are read
   at that moment (so a later change of selection cannot move them to other controls), applied after the focus has moved on, and
   the focus and the scroll position of the panel are put back. */
function keepUi(job){
  const sd=$("side"), act=document.activeElement, foc=()=>[...sd.querySelectorAll("input,select,textarea,button")];
  const ui={top:sd.scrollTop, id:act&&act.id, idx:act&&sd.contains&&sd.contains(act)? foc().indexOf(act) : -1, ss:act&&act.selectionStart, se:act&&act.selectionEnd};
  job();
  sd.scrollTop=ui.top;
  const n=(ui.id&&document.getElementById(ui.id)) || (ui.idx>=0? foc()[ui.idx] : null);
  if (n && n.focus){ n.focus(); try{ if (ui.ss!=null && n.setSelectionRange && n.type==="text") n.setSelectionRange(ui.ss, ui.se); }catch(e){} }
}
function sideCommit(e){
  const t=e.target; if (!t || !t.closest || !t.id && !t.dataset) return;
  let job=null;
  if (t.closest("#multiEd")){
    if (!["mnType","mnCh","mnStart"].includes(t.id)) return;
    const box=t.closest("#multiEd"), form=multiForm(), key=box.dataset.mkey, scope=curScope();
    job=()=>{ if (multiKeyOf(multiTargets("pad").list)!==key || curScope()!==scope) return; applyMulti(false, form); };
  } else if (t.closest(".ownmsg")){
    const d=ownDraft(); if (!d) return;
    job=()=>{ if (ctrlById(d.copy.id)) applyOwn(false, d); };
  } else if (t.closest(".numed")){
    const d=numDraft(); if (!d) return;
    job=()=>applyNumbers(d);
  } else if (t.id==="rgLo"||t.id==="rgHi"||t.id==="spV"){
    const bi=+t.dataset.b, kind=t.id==="spV"? "spSet" : "rgSet";
    job=()=>{ if (rangeChange(kind, bi)) renderAll(); };
  }
  if (job) setTimeout(()=>keepUi(job), 0);
}
const numEdited = (e, final=true)=>{ if (e.target.id==="mnScope"){ st.multiScope=e.target.value; st.multiScopeSel=selSig(); delete st.multi; st.multiKey=null; st.numPrev=null; st.orderPicked=null; return renderAll(); }
  if (!e.target.closest(".numed")) return;
  if (e.target.id==="mnOrder") st.orderPicked=e.target.value;           /* his own choice: kept for this selection */
  if (e.target.closest("#multiEd")) multiPreview(final); else numPreview(final); };
/* A value box counts as finished on Enter / Tab / leaving the field: only then are clashes and old values checked (nothing flashes while typing).
   The little arrows of a number box (and the arrow keys) fire an input AND a change event at every step. Such a step is not "finished": the
   panel is not rebuilt under the pressed arrow (that lost the click); it is finished a moment after the last step, or at once on leave / Enter. */
let stepTimer=null, stepBox=null, pressed=false;
const isStep = e=>!!(e.target && e.target._stepped);
function finishChange(e){ numEdited(e, true); sideCommit(e); ownEdited(e, true); }
function flushStep(){
  clearTimeout(stepTimer); stepTimer=null;
  const t=stepBox; stepBox=null;
  if (t && t._stepped){ t._stepped=false; finishChange({target:t}); }
}
document.addEventListener("pointerdown", ()=>{ pressed=true; });
document.addEventListener("pointerup", ()=>{ pressed=false; });
function queueStep(t){
  if (stepBox && stepBox!==t) flushStep();
  stepBox=t; clearTimeout(stepTimer);
  const wait=()=>{ if (pressed){ stepTimer=setTimeout(wait, 150); return; } flushStep(); };
  stepTimer=setTimeout(wait, 600);
}
$("side").addEventListener("input", e=>{ if (e.target && e.target.type==="number") e.target._stepped = !e.inputType; });   // typing has an inputType; an arrow step has none
$("side").addEventListener("input", e=>{ numEdited(e, false); ownEdited(e, false); });
$("side").addEventListener("change", e=>{ if (isStep(e)) { queueStep(e.target); numEdited(e, false); ownEdited(e, false); } else finishChange(e); });
$("side").addEventListener("focusout", ()=>flushStep());
$("side").addEventListener("keydown", e=>{ if (e.key==="Enter") flushStep(); });
$("side").addEventListener("click", e=>{ if (e.target.id==="ownBack") applyOwn(true); else if (e.target.id==="mnBack") applyMulti(true); });
const ownEdited = (e, final=true)=>{ if (e.target.closest(".ownmsg")) ownPreview(final); };
$("promptCancel").onclick=()=>{ if (!st.arm && !st.pick && !st.mode) st.tool="select"; st.arm=null; st.pick=null; renderAll();};
$("promptGo").onclick=()=>commitMap();
/* ---------- profile New / Duplicate / Rename / Delete (the parent's own functions, window.CTRL_API.profileOps) ----------
   They change the editor's drafts (Changes list, undo, save), then the page is reloaded from the editor so every
   list reads the new state. Unsaved mapping / shape edits of this view must be saved first (they would be lost by the reload). */
const PO = API && API.profileOps, pf = {what:null, name:""};
function renderProfOps(cur){
  const box=$("profOps"); if (!box) return;
  if (!PO){ box.style.display="none"; return; }
  if (isGlob(cur)){   // a global profile is a file outside the project: only what the code can do safely is offered
    $("pNew").disabled = false; $("pNew").title="Make a new, empty project profile";
    ["pCopy","pRen","pDel"].forEach(id=>{ $(id).disabled=true; });
    $("pCopy").title="A global profile is duplicated by saving: type the name of the duplicate in the side panel.";
    $("pRen").title="A global profile cannot be renamed here: it is a file outside the project.";
    $("pDel").title="A global profile cannot be deleted here: it is a file outside the project.";
    return;
  }
  const inf = cur? PO.info(cur) : null, none = !inf;
  $("pNew").disabled = false; $("pNew").title="Make a new, empty controller profile (a draft until you save to the project file)";
  $("pCopy").disabled = none || inf.source==null; $("pRen").disabled = none || inf.busy; $("pDel").disabled = none || inf.busy;
  $("pCopy").title = none? "Select a profile first" : inf.source==null? "A new empty profile has nothing to duplicate yet" : "Duplicate the selected profile as it is saved in the file";
  $("pRen").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Rename the selected profile";
  $("pDel").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Delete the selected profile";
}
function profFormOpen(what){
  flush();
  const cur=curProf(), inf=cur? PO.info(cur) : null;
  if (what!=="new" && !inf) return toast("Select a profile first.");
  pf.what=what; pf.name=inf? inf.name : "";
  $("pfErr").textContent=""; $("profForm").style.display="flex"; $("pfDevs").innerHTML=""; $("pfName").style.display="";
  $("pfOk").className="primary";
  if (what==="delete"){ $("pfName").style.display="none"; $("pfOk").className="danger"; $("pfOk").textContent="Delete";
    $("pfLabel").textContent="Delete profile \u201C"+inf.name+"\u201D with all its mappings?"+(inf.refs&&inf.state!=="new"? " "+inf.refs+" page-switch action(s) in the project name it; they are removed or updated." : "")+" (A draft: you can undo it.)"; }
  else {
    $("pfOk").textContent = what==="new"? "Create" : what==="copy"? "Duplicate" : "Rename";
    $("pfLabel").textContent = what==="new"? "New empty profile, name:" : what==="copy"? "Name of the duplicate of \u201C"+inf.name+"\u201D:" : "New name for \u201C"+inf.name+"\u201D:";
    $("pfName").value = what==="copy"? (inf.name+" copy").slice(0,60) : what==="rename"? inf.name : "";
    if (what==="new") $("pfDevs").innerHTML = PO.devices().map(d=>`<label><input type="checkbox" data-nd="${esc(d.dev)}" ${CM.views[d.dev]?"checked":""}> ${esc(d.label)}</label>`).join("") || '<span class="hint">No MIDI controller is known in this project.</span>';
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
  const L=lastState(); if (name==null) delete L.profs[dev().key]; else L.profs[dev().key]=name;
  L.prof=name;
  API.reopen(L);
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
$("viewPanel").addEventListener("click", e=>{ const u=e.target.dataset && e.target.dataset.unload; if (u){ e.preventDefault(); e.stopPropagation(); return unloadGlobal(u); }
  if (e.target.id==="vwOpen"){ st.vwOpen=false; openFormShow("view"); renderAll(); } });
let ofMode="view";
function openFormShow(mode){ ofMode=mode; $("ofErr").textContent=""; $("openForm").style.display="flex"; $("ofPath").focus(); }
function openFormGo(){ const r=openOtherFile($("ofPath").value, ofMode); if (r.error){ $("ofErr").textContent=r.error; return; }
  $("openForm").style.display="none"; $("ofPath").value=""; toast("Opened global profile “"+r.g.name+"”"); renderAll(); }
async function pickPost(url, body){   // the server waits for a Windows file window: the page stays alive and shows Cancel; null = no answer
  const d=document.createElement("div"); d.className="dlg"; d.style.display="flex";
  d.innerHTML='<div class="box">A Windows file picker is opening.<div class="row"><button data-pickcancel>Cancel</button></div></div>';
  document.body.appendChild(d);
  const done = PW.tePickWatch? PW.tePickWatch(document) : ()=>{};
  try { const r=await fetch(url, {method:"POST", headers:{"X-TE":"1","Content-Type":"application/json"}, body:JSON.stringify(body||{})}); return r.ok? await r.json() : null; }
  catch(e){ return null; }
  finally { done(); d.remove(); }
}
async function openFormPick(op){ const x=await pickPost("/api/globals/"+op, {}); if (!x || x.cancelled) return; if (!x.ok){ $("ofErr").textContent=x.error||"The file could not be read."; return; }
  const r=openOtherFile("", ofMode, x); if (r.error){ $("ofErr").textContent=r.error; return; }
  $("openForm").style.display="none"; toast("Opened global profile “"+r.g.name+"”"); renderAll(); }
/* the controller list: the dropdown, Add… (a controller of the folder, or Browse… for a .tecontroller file) and Remove (off the list only) */
const ctlPost = (op, body)=>gPost(op, Object.assign({devices:LP.devNames||[]}, body||{}), "/api/controllers/"+op);
function ctlReload(){ stageDirty(true); API.reopen({page:st.page, dev:0, profs:{}, c:[], w:[], mode:""}); }
$("devSel").onchange = e=>{ const g=devGroups().find(x=>x.ctl===e.target.value); if (!g) return; stageDirty(true); st.dev = DEVICES[st.dev].ctl===g.ctl? st.dev : g.first; clearAll(); renderAll(); };
$("portSel").onchange = e=>{ stageDirty(true); st.dev=+e.target.value; clearAll(); renderAll(); };
$("ctlRem").onclick = ()=>{ const r=ctlPost("remove", {key:dev().ctl}); if (r && r.ok) ctlReload(); };
function ctlAddShow(ask){
  const m = ctlPost("menu"), av = (m && m.available) || [];
  $("ctlList").innerHTML = av.map(c=>`<button data-ctl="${esc(c.key)}">${esc(c.name)}</button>`).join("");
  $("ctlAsk").style.display = ask? "" : "none"; $("ctlAskTxt").textContent = ask || "";
  $("ctlErr").textContent = ""; $("ctlDlg").style.display = "flex";
}
$("ctlAdd").onclick = ()=>ctlAddShow("");
$("ctlNo").onclick = ()=>{ $("ctlDlg").style.display="none"; };
$("ctlList").addEventListener("click", e=>{ const k=e.target.dataset && e.target.dataset.ctl; if (!k) return; const r=ctlPost("add", {key:k}); if (r && r.ok){ $("ctlDlg").style.display="none"; ctlReload(); } else $("ctlErr").textContent=(r&&r.error)||""; });
$("ctlBrowse").onclick = async ()=>{ const r=await pickPost("/api/controllers/pick", {devices:LP.devNames||[]}); if (!r || r.cancelled) return; if (!r.ok){ $("ctlErr").textContent=r.error||""; return; }
  if (r.exists){ $("ctlAsk").style.display=""; $("ctlAskTxt").textContent="“"+r.name+"” is already in the controllers folder. Replace it?"; return; }
  const a=ctlPost("add", {}); if (a && a.ok){ $("ctlDlg").style.display="none"; ctlReload(); } else $("ctlErr").textContent=(a&&a.error)||""; };
$("ctlReplace").onclick = ()=>{ const a=ctlPost("add", {replace:true}); if (a && a.ok){ $("ctlDlg").style.display="none"; ctlReload(); } else $("ctlErr").textContent=(a&&a.error)||""; };
$("ctlKeep").onclick = ()=>{ $("ctlAsk").style.display="none"; };
$("ofBrowse").onclick=()=>openFormPick("pick"); $("ofFolder").onclick=()=>openFormPick("pickdir");
$("ofOk").onclick=openFormGo; $("ofNo").onclick=()=>{ $("openForm").style.display="none"; renderAll(); };
$("ofPath").addEventListener("keydown", e=>{ if (e.key==="Enter"){ e.preventDefault(); openFormGo(); } else if (e.key==="Escape"){ e.stopPropagation(); $("openForm").style.display="none"; } });
$("lblChk").onchange=()=>renderCtrl();
$("warnChk").onchange=()=>document.body.classList.toggle("nowarn", !$("warnChk").checked);
$("opa").oninput=()=>{$("img").style.opacity=$("opa").value/100;};
$("wsBtn").onclick=()=>{document.body.classList.add("wshapes"); $("wsBtn").classList.add("on"); $("bbBtn").classList.remove("on");};
$("bbBtn").onclick=()=>{document.body.classList.remove("wshapes"); $("bbBtn").classList.add("on"); $("wsBtn").classList.remove("on");};
$("layoutBtn").onclick=()=>{st.stack=!st.stack; $("pagePane").style.flexBasis="46%"; renderAll();};
function undoStep(){ flush(); if (API.canUndo && API.canUndo()) API.undo(); }   // the editor takes the step back; the page is rebuilt in the same place
$("undoBtn").onclick=undoStep;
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
  if (!quiet) toast(n ? "Shapes of the "+d.short+" changed" : "The shapes of the "+d.short+" are the same as in the file: nothing to save");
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

/* drag: splitter, marquee (lib\marquee_page.js: any empty space), shape move / scale, group corners, crop, draw */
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
  const mq = typeof teIsMarquee==="function" && teIsMarquee();   // "Marquee select": a drag from a shape, control or widget draws the marquee too
  if (inEdit && !mq && ev.target.closest(".s")){const id=ev.target.closest(".s").dataset.c, was=st.sel.c.has(id);
    if (!was){ if(!ev.shiftKey) st.sel.c.clear(); st.sel.c.add(id); st.selHow.set(id,"click"); }
    drag={k:"move",id,was,shift:ev.shiftKey,p0:pct(ev),ids:selShapeIds(),orig:JSON.parse(JSON.stringify(S)),moved:false};
    if (!was) renderAll();
    ev.preventDefault(); return;}
  if (st.mode==="crop" && ev.target.closest("#inner")){drag={k:"crop",p0:pct(ev)}; const r=document.createElement("div"); r.id="cropRect"; $("inner").appendChild(r); ev.preventDefault(); return;}
  const inPage=ev.target.closest("#pagePane"), inCtrl=ev.target.closest("#ctrlBox");
  if (st.mode!=="crop" && !st.draw && (inPage||inCtrl) && !ev.target.closest("input,select,textarea,.th,.h") && (mq || !ev.target.closest(".s,.w,button,label"))) ctrlMarquee(ev, !!inCtrl);
});
/* the marquee of controls / shapes (photo) or of widgets (page pane); the selection follows while dragging */
function ctrlMarquee(ev, inCtrl){
  if (typeof teMarquee!=="function" || teMqOnScrollbar(ev)) return;
  const side=inCtrl?"c":"w", set=st.sel[side], add=teMqAdd(ev), thing=ev.target.closest(".s,.w"), q=inCtrl?".s[data-c]":".w[data-w]";
  const base=[...set], how=new Map(st.selHow);
  teMarquee(ev, {box:$("marq"), scroll:[$(inCtrl?"ctrlPane":"pagePane")], prevent:!thing,
    move(r){
      set.clear(); if (add) base.forEach(id=>{ set.add(id); if (inCtrl && how.has(id)) st.selHow.set(id,how.get(id)); });
      const hit=e=>teMqHit(e,r);
      if (side==="w") document.querySelectorAll(q).forEach(e=>{const k=e.dataset.w; if(allT[k].kind!=="text"&&hit(e)) set.add(k);});
      else {   // boxed controls join the selection in picture order (left to right, top to bottom)
        const hits=[]; document.querySelectorAll(q).forEach(e=>{const id=e.dataset.c; if((st.mode==="edit"||ctrlById(id))&&hit(e)) hits.push(id);});
        pictureSort(hits).forEach(id=>{ if (!set.has(id)){ set.add(id); st.selHow.set(id,"box"); } }); }
      document.querySelectorAll(q).forEach(e=>e.classList.toggle("msel", set.has(inCtrl?e.dataset.c:e.dataset.w)));
    },
    end(){ st.auto=null; lastSide=side; renderAll(); },
    click(){
      if (!thing){ suppressClick=true; if(!add) set.clear(); st.auto=null; return renderAll(); }
      if (st.mode!=="edit" || !thing.dataset.c) return;   // a control or widget: its own click follows
      const id=thing.dataset.c; suppressClick=true;
      if (add && set.has(id)) set.delete(id); else { if(!add) set.clear(); if(!set.has(id)){ set.add(id); st.selHow.set(id,"click"); } }
      return renderAll();
    }});
}
document.addEventListener("pointermove", ev=>{
  if (!drag) return;
  if (drag.k==="split"){const w=$("work").getBoundingClientRect(); const f= st.stack? (ev.clientY-w.top)/w.height : (ev.clientX-w.left)/w.width;
    $("pagePane").style.flexBasis=Math.min(85,Math.max(15,f*100))+"%"; renderPage(); renderCtrl(); return;}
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
let R0=null;
try { const R = PW.CTRL_REOPEN; if (R){ PW.CTRL_REOPEN = null; R0 = R;   // coming back (profile change, Undo, or the page opened again): same page, controller, profiles
  if (R.page>=0 && R.page<CM.pages.length) st.page=R.page; if (R.dev>=0 && R.dev<DEVICES.length) st.dev=R.dev;
  if (R.devKey){ const di = DEVICES.findIndex(d=>d.key===R.devKey); if (di>=0) st.dev=di; } } } catch(e){}   // v0.19 build G (TE-97): the Changes list opens the page on a named controller
if (!R0){ const g=devGroups().find(x=>x.ctl===DEVICES[st.dev].ctl); if (g && !portUsed(DEVICES[st.dev]) && portUsed(DEVICES[g.first])) st.dev=g.first; }   // the port with mappings is the one shown first
applyPageLink();
try { if (R0 && R0.profs) Object.keys(R0.profs).forEach(k=>{ const v=R0.profs[k]; if (profilesOf(k).includes(v) || (isGlob(v) && GP.items.some(g=>g.device===k && GLOB_ICON+g.name===v))){ st.prof[k]=v; st.profWhy[k]="chosen by hand"; } });
  if (R0){ (R0.c||[]).forEach(id=>{ if (ctrlById(id)) st.sel.c.add(id); }); (R0.w||[]).forEach(k=>{ if (allT[k]) st.sel.w.add(k); }); if (R0.mode==="edit") st.mode="edit"; } } catch(e){}
/* ---------- Export mappings (CSV): the profiles in the FILES (project + global), one CSV next to the project file ---------- */
const csvPost = body=>gPost("", body, "/api/ctrl_csv");
function csvOpen(){
  const r = csvPost({op:"list"}), box = $("csvList");
  $("csvRes").textContent = "";
  if (!r || !r.ok){ box.innerHTML = ""; $("csvRes").textContent = (r && r.error) || "The editor server did not answer."; }
  else box.innerHTML = r.items.map(it=>`<label><input type="checkbox" data-csv="${esc(it.id)}" checked> ${esc(it.name)} <span class="hint">· ${it.kind==="global"?"global":"project"} · ${esc(it.controller)} · ${it.count} action${it.count===1?"":"s"}</span></label>`).join("") || '<div class="hint">No profiles found.</div>';
  const pend = API.pendingN? API.pendingN() : 0, appl = API.appliedN? API.appliedN() : 0;
  $("csvNote").textContent = pend? "You have changes that are not applied yet. They are not in the file, so they are not in the CSV." : (appl? "Applied changes are not saved to the project file yet: they are not in the CSV until you save." : "");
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
  if (r && r.ok){ $("csvDlg").style.display = "none"; toast("Written: "+r.file+" ("+r.rows+" rows, "+r.profiles+" profile"+(r.profiles===1?"":"s")+") next to the project file.", 7000); }
  else $("csvRes").textContent = (r && r.error) || "The editor server did not answer.";
};
renderAll();
