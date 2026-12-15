"use strict";
/* ---- R6 Controllers v2 (iframe /ctrl2). Data + staging come from the editor page:
   window.parent.LP_CTRL (lib\ctrl_view.py build) and window.parent.CTRL_API (lib\ctrl_view.js).
   Mappings: Save mappings -> drafts (E.hwd); Apply -> E.hw + Apply to draft. Nothing here writes a file,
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
const FILE_NUM = {}, FILE_OFFS = {};
Object.keys(LP.pictures||{}).forEach(dv=>{ FILE_NUM[dv]={}; ((LP.pictures[dv]||{}).controls||[]).forEach(c=>{ FILE_NUM[dv][c.id]={type:c.kind,number:c.num,channel:c.ch}; }); });
Object.keys(LP.views||{}).forEach(dv=>{ FILE_OFFS[dv]=((LP.views[dv]||{}).banks||[]).map(b=>(b.keys||[]).map(k=>k.numOffset||0)); });
(function overlayPending(){
  let pend={}; try { pend = (API && API.numbers && API.numbers()) || {}; } catch(e){}
  Object.keys(pend).forEach(dv=>{
    const d=pend[dv], pic=(LP.pictures||{})[dv];
    if (pic) Object.keys(d.c||{}).forEach(id=>{ const c=pic.controls.find(x=>x.id===id), e=d.c[id]; if (c){ c.kind=e.type; c.num=e.number; c.ch=e.channel; } });
    const v=(LP.views||{})[dv];
    if (v && d.offs) (v.banks||[]).forEach((b,bi)=>(b.keys||[]).forEach((k,ki)=>{ if (ki && d.offs[bi] && d.offs[bi][ki]!=null) k.numOffset=d.offs[bi][ki]; }));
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

/* ---------- controllers: photo, shapes (percent of the photo), can't-map keys, layers (app\controllers\*_view.json) ---------- */
const DEVICES = Object.keys(CM.views).sort().map(key=>{
  const v = CM.views[key], L = v.layers;
  const layers = L ? {layerKey:L.layerKey, shiftNames:L.shiftNames||{}, setKeys:L.setKeys||[],
    shiftIds:(re=>id=>re.test(id))(new RegExp(L.shiftIds)), setIds:(re=>id=>re.test(id))(new RegExp(L.setIds))} : null;
  /* banks (MPD232): selector buttons that give the same shapes another set of controls; see controls() */
  const banks = (v.banks||[]).map(b=>({name:b.name, keys:b.keys||[], re:new RegExp(b.ids)}));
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
  hidden:{}, shapeUndo:{}, selHow:new Map(), orderPicked:null, numPrev:null};
/* a shape saved earlier that belongs to no control / can't-map key / function key is a "new shape" waiting for its control */
DEVICES.forEach(d=>{
  const v=CM.views[d.key]; if (!v) return;
  const known=new Set(((CM.pictures[d.key]||{}).controls||[]).map(c=>c.id));
  (v.nomap||[]).forEach(n=>known.add(n.id)); (v.banks||[]).forEach(b=>(b.keys||[]).forEach(k=>known.add(k.id)));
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

const $ = id=>document.getElementById(id);
const esc = s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const dev = ()=>DEVICES[st.dev];
const page = ()=>CM.pages[st.page];
const profilesOf = key=>API? API.profileList().filter(p=>key in API.devicesOf(p.name)).map(p=>p.name) : [];
const curProf = ()=>st.prof[dev().key] ?? profilesOf(dev().key)[0] ?? "";
const pageName = sid=>{const p=CM.pages.find(p=>p.sid===sid); return p?"page "+p.n+" "+p.name:"a page that is no longer in the file";};
function toast(t){const e=$("toast"); e.textContent=t; e.style.display="block"; clearTimeout(toast.t); toast.t=setTimeout(()=>e.style.display="none",3600);}
const shapeId = id=>String(id).split("~")[0];

/* ---------- controls visible now (layer + encoder set) ---------- */
function setName(n){const L=dev().layers; return L? "set "+n+" ("+L.setKeys[n-1].name+")" : "";}
/* Banks: bank 0 (A) keeps the plain ids, so existing mappings stay on bank A. Other banks are separate controls on the same
   shape: id "pad_1~bB", shape "pad_1". They differ from bank A only by the MIDI number / channel the user gives them: a key may carry
   numOffset (added to the number of bank A; unknown number stays unknown) and ch. Without either, the copy matches no mapping. */
const bankKey = c=>{const d=dev(), i=(d.banks||[]).findIndex(b=>b.re.test(c.id)); return i<0? null : {b:d.banks[i], i, k:st.bank[d.key][i]};};
function withBanks(list){
  const d=dev(); if (!d.banks.length) return list;
  return list.map(c=>{
    const bk=bankKey(c); if (!bk) return c;
    const key=bk.b.keys[bk.k]||{}, name=bk.b.name+" "+(key.label||"");
    if (bk.k===0) return {...c, label:c.label+" · "+name};
    return {...c, id:c.id+"~b"+key.label, shape:c.id, bank:bk.k, label:c.label+" · "+name,
      num: c.num==null? null : c.num+(key.numOffset||0), ch: key.ch!=null? key.ch : c.ch};
  });
}
function controls(){
  const d=dev(), L=d.layers, base=withBanks((CM.pictures[d.key]||{controls:[]}).controls);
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
function fnKeys(){
  const d=dev(), L=d.layers; if (!L && !d.banks.length) return [];
  const lay=st.layer[d.key], out=[];
  d.banks.forEach((b,bi)=>b.keys.forEach((k,i)=>out.push({id:k.id, label:k.label, act:"bank", bi, n:i+1, on:st.bank[d.key][bi]===i, name:b.name})));
  if (!L) return out;
  out.push({id:L.layerKey.id, label:L.layerKey.label, act:"layer", on:lay==="shift"});
  if (lay==="shift") L.setKeys.forEach((s,i)=>out.push({id:s.id, label:s.label, act:"set", n:i+1, on:st.kset[d.key]===i+1, name:s.name}));
  return out;
}
const ctrlById = id=>controls().find(c=>c.id===id);
const fnById = id=>fnKeys().find(f=>f.id===id);

/* ---------- plain-language names ---------- */
function tLabel(T){ const n = T.label || "unnamed "+kname(T.parentKind||T.kind).toLowerCase(); return T.cell!=null? n+" · "+T.cellLabel : n; }
function tName(t){
  if (!t) return "invalid target";
  if (t.gone) return "invalid target (widget deleted)";
  let n = t.name || t.label || "unnamed "+kname(t.type).toLowerCase();
  if (t.cell!=null) n += " · "+((allT[t.id+"."+t.cell]||{}).cellLabel ?? "cell "+(t.cell+1));
  else if (cellsOf[t.id]) n += " (whole widget)";
  return n;
}
function msgText(c){
  if (c.type==="key") return "Keys (any note)";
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
  if (b.device!==dev().key || b.msg.type!==c.kind || b.msg.num!==c.num || b.msg.ch!==c.ch) return false;
  if ((b.layer||"")!==(c.layer||"")) return false;
  if (c.bit){const m=maskOf(b); return !m || !!(m&c.bit);}
  return true;
}
const ctrlBinds = c=>binds.filter(b=>matches(b,c));
const targetsOf = b=>b.actions.flatMap(a=>a.targets);
const keysOfT = t=>t.cell!=null? [t.id+"."+t.cell] : (cellsOf[t.id]||[String(t.id)]);
function ctrlState(c){
  const all = ctrlBinds(c), mine = all.filter(b=>b.prof===curProf());
  let s = "un";
  if (mine.length){
    const ts = mine.flatMap(targetsOf);
    if (ts.some(t=>t.gone)) s="gone";
    else if (!ts.length || ts.some(t=>t.page===page().sid || t.page==null)) s="map";
    else s="far";
  } else if (all.length) s="other";
  return {s, all, mine, warn: conflicts(mine)};
}
function conflicts(list){
  const seen={}, out=[];
  list.forEach(b=>{if(seen[b.trig]) out.push(trigText(b)+" is mapped twice in profile "+b.prof+". Loopy runs both actions."); seen[b.trig]=1;});
  return out;
}
const viewProf = devKey=>st.prof[devKey] ?? profilesOf(devKey)[0];
const widgetBinds = key=>{const T=allT[key]; return binds.filter(b=>targetsOf(b).some(t=>t.id===T.wid && (t.cell==null || t.cell===T.cell)));};
function widgetState(T){
  if (T.kind==="text") return {s:"text",all:[],mine:[],warn:[]};
  const all=widgetBinds(T.key), mine=all.filter(b=>b.prof===viewProf(b.device));
  return {s: mine.length?"map":(all.length?"other":"un"), all, mine, warn: conflicts(mine.filter(b=>b.device===dev().key))};
}
function ctrlLabel(b){
  const pic = CM.pictures[b.device]; const c = pic && pic.controls.find(c=>c.kind===b.msg.type && c.num===b.msg.num && c.ch===b.msg.ch);
  const m=maskOf(b);
  return (b.layer==="shift"?"Shift + ":"")+(c?c.label:"control")+(m?" · set "+maskText(m):"")+" · "+(GEST[b.msg.gesture]||b.msg.gesture);
}
function partnersOfCtrl(id){const c=ctrlById(id); const out=new Set(); if(c) ctrlState(c).mine.flatMap(targetsOf).filter(t=>!t.gone).forEach(t=>keysOfT(t).forEach(k=>out.add(k))); return out;}
function partnersOfWidget(key){const out=new Set(), T=allT[key]; if(!T) return out;
  controls().forEach(c=>{ if (ctrlState(c).mine.some(b=>targetsOf(b).some(t=>t.id===T.wid && (t.cell==null||t.cell===T.cell)))) out.add(c.id); }); return out;}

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
  DEVICES.forEach(d=>{ if (l && profilesOf(d.key).includes(l.prof)){st.prof[d.key]=l.prof; st.profWhy[d.key]="page link";} else if (st.profWhy[d.key]==="page link") st.profWhy[d.key]="kept (no link on this page)"; });
  return l;
}
const orphanLinks = ()=>st.linksGone? [] : Object.entries(BASE_LINKS).filter(([sid])=>!listed.has(sid));

/* ---------- top bars ---------- */
function canAuto(){return st.sel.c.size>0 && (st.sel.w.size>0 || [...st.sel.c].every(id=>{const c=ctrlById(id); return c&&(c.type==="knob"||c.type==="fader");}));}
function renderBars(){
  $("srcName").textContent = CM.source;
  $("pageTabs").innerHTML = CM.pages.map((p,i)=>{const l=pageLink(p.sid); return `<button class="${i===st.page?"on":""}" data-p="${i}" title="Page ${p.n}${l?" · switches to "+esc(l.prof):""}">${p.n} ${esc(p.name)}${l?" 🔗":""}</button>`;}).join("");
  $("devTabs").innerHTML = DEVICES.map((d,i)=>`<button class="${i===st.dev?"on":""}" data-d="${i}" ${d.parked?'title="Parked: not arrived yet"':""}>${esc(d.short)}${d.parked?" (parked)":""}</button>`).join("");
  const profs = profilesOf(dev().key);
  $("profSel").innerHTML = profs.length? profs.map(p=>`<option ${p===curProf()?"selected":""}>${esc(p)}</option>`).join("") : "<option>no profile for this controller in the file</option>";
  $("profSel").disabled = !profs.length;
  renderProfOps(profs.length ? curProf() : "");
  $("profWhy").textContent = st.profWhy[dev().key] ? "("+st.profWhy[dev().key]+")" : "";
  const l = pageLink(page().sid);
  $("pageProf").innerHTML = l
    ? `🔗 Page ${page().n} switches to <b>${esc(l.prof)}</b> ${l.from==="new"?'<span class="chip new">new</span>':'<span class="chip">from file</span>'} <button id="ppClear">unlink</button>`
    : `Page ${page().n} has no profile link – Loopy keeps the last profile. ${profs.length?`<button id="ppSet" class="primary">🔗 Link page ${page().n} ⇄ ${esc(curProf())}</button>`:""}`;
  const pend = st.changes.filter(c=>c.status!=="applied"), unsaved = st.changes.filter(c=>c.status==="new");
  $("chg").innerHTML = !st.changes.length? "no changes" : !pend.length? `${st.changes.length} applied (mockup)` : `${pend.length} pending change${pend.length===1?"":"s"} (${unsaved.length} unsaved)`;
  $("undoBtn").disabled = !pend.length && !canUndoShapes(); $("saveBtn").disabled = !unsaved.length; $("applyBtn").disabled = !pend.length;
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
  $("layerInfo").style.display = (L||DB.length)? "" : "none";
  if (!L && DB.length) $("layerInfo").innerHTML = DB.map((b,i)=>esc(b.name)+" <b>"+esc((b.keys[st.bank[dev().key][i]]||{}).label||"")+"</b>").join(" · ")+` <span class="hint">– click the bank buttons on the photo</span>`;
  if (L) $("layerInfo").innerHTML = `Layer <b>${st.layer[dev().key]==="shift"?"Shift":"Normal"}</b> · Encoders <b>${esc(setName(st.kset[dev().key]))}</b> <span class="hint">– click the teal function keys on the photo</span>`;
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
      ${wsvg(T)}<span class="cb" style="background:${esc(T.color||"#555")}"></span><span class="lb">${esc(lb)}</span><span class="k">${KIND_ICON[T.kind]||""}</span>${ws.warn.length?'<span class="dot"></span>':""}${autoW[T.key]?`<span class="badge">${autoW[T.key]}</span>`:""}${groupOf("w",T.key)?'<span class="gmark">⛓</span>':""}</div>`;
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
  controls().forEach(c=>{
    const cs=ctrlState(c), cls=["st-"+cs.s];
    let np=""; const bc=NP&&baseCtrl(c), pv=bc&&NP[bc.id];
    if (pv){ cls.push("hasnew"); const shown = pv.bad? "!" : String(pv.num+((c.num!=null&&bc.num!=null)? c.num-bc.num : 0));
      np=`<span class="newnum${pv.bad?" bad":""}" title="${esc(pv.bad? pv.bad : "new number after Apply")}">${esc(shown)}</span>`; }
    if (linked && linked.has(c.id)) cls.push("lnk");
    if (st.sel.c.has(c.id)) cls.push("msel");
    if (st.arm && ((st.arm.side==="c"&&st.arm.ids.has(c.id))||(st.arm.side==="w"&&st.arm.more.has(c.id)))) cls.push("armed");
    const t = cs.mine.length? shortTarget(cs.mine) : "";
    add(c.id, cls.join(" "), `<span class="tag">${esc(t)}</span>`+(cs.warn.length?'<span class="dot"></span>':"")+(autoC[c.id]?`<span class="badge">${autoC[c.id]}</span>`:"")+gm(c.id)+np, c.label+" – "+msgText(c), c.shape||c.id);
  });
  st.nomap[d.key].forEach(n=>add(n.id,"st-nomap"+(st.sel.c.has(n.id)?" msel":""),"",n.label+" – can't be mapped (click for why)",n.id));
  fnKeys().forEach(f=>add(f.id,"st-fn"+(f.on?" fnon":"")+(st.sel.c.has(f.id)?" msel":""),`<span class="fn">${esc(f.label)}</span>`,"Function key: "+(f.act==="bank"?"selects "+f.name.toLowerCase()+" "+f.label:f.act==="layer"?"switches to the Shift layer":"switches the 8 encoders to "+setName(f.n))+" – can't be mapped",f.id));
  Object.keys(S).filter(id=>S[id].custom).forEach(id=>add(id,"st-newshape"+(st.sel.c.has(id)?" msel":""),'<span class="tag">?</span>',"New shape – choose its control in the sidebar",id));
  if (st.mode==="edit" && st.fit) drawGroups(S);
  if (st.mode==="edit" && !st.fit && st.sel.c.size) drawTBox(S);
  { const nh=st.hidden[d.key].size, rb=$("restoreBtn"); rb.textContent="Restore deleted shapes ("+nh+")"; rb.disabled=!nh; }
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
function statusChip(b){const ch=st.changes.find(c=>c.b===b||c.nw===b); return ch? `<span class="chip ${ch.status}">${{new:"new, not saved",saved:"saved as draft",applied:"applied"}[ch.status]}</span>`+notWritten(b):notWritten(b);}
function actionCard(b, a, opts={}){
  const ts=a.targets||[], bi=binds.indexOf(b);
  if (st.edit && st.edit.b===b) return editCard(b,a);
  const tt = ts.length? ts.map(t=>t.gone? `<span class="bad">invalid target</span> <span class="m">the widget was deleted – remove or re-map this</span>`
      : `${esc(tName(t))} <span class="m">${t.type?esc(kname(t.type))+" · ":""}${t.page==null?"not on a page":esc(pageName(t.page))}</span>`).join("<br>")
    : '<span class="m">acts on the whole project (no widget)</span>';
  const words = API.words ? API.words(a) : "";   // the line a folded action shows in the Actions tab; the settings it covers get no raw chip
  const params = Object.entries(a.params||{}).filter(([k])=>k!=="Widget Action"&&k!=="Context"&&!(words&&/^(Type|Action|Parameter|Constant|List|Message|Ramp (Duration|Unit))$/.test(k))).map(([k,v])=>`<span class="chip">${esc(k)}: ${esc(typeof v==="object"?"…":v)}</span>`).join("");
  return `<div class="card ${ts.some(t=>t.gone)?"gone":""} ${b.isNew?"new":""}">
    <div class="acts">${opts.noEdit?"":`<button data-edit="${bi}" title="Edit this mapping">✎ Edit</button>`}<button class="danger" data-del="${bi}" title="Remove this mapping">✕</button></div>
    <div class="t" title="${esc(words?a.id+" "+JSON.stringify(a.params||{}):"")}">${words? esc(words) : esc(a.id)+(a.wa?` · ${esc(a.wa)}`:"")}</div>
    <div>${tt}</div>${params?`<div style="margin-top:3px">${params}</div>`:""}
    <div class="m">${esc(opts.from||"")} ${statusChip(b)}</div></div>`;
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
  return `<h3>Nothing selected</h3>
   <p class="hint"><b>Click</b> a control or widget (Shift adds, Alt = one item out of a group). <b>Drag on empty space</b> = box select. Each side keeps its own selection, so you can select on the page and then on the controller.<br><b>Right-click</b> = Group, Automap, Remap, Map to…, Remove, Transform.<br><b>Map</b> ⇄ tool: click one side, then the other.</p>
   <h4>Page ⇄ profile</h4>
   <p class="hint">Loopy stores this in the project's <i>Internal</i> profile: “when page X opens → Switch Control Profile Y”. The editor can write it (one iPad check after the first build).</p>
   ${ol.length?`<div class="note">The file has ${ol.length} old link${ol.length>1?"s":""} for pages that no longer exist: ${ol.map(([,p])=>esc(p)).join(", ")}. They do nothing. <button id="cleanLinks">Remove them</button></div>`:""}
   <h4>Saving</h4><p class="hint"><b>Save mappings</b> puts your changes into the editor as drafts (Changes tab). <b>Apply…</b> moves them into the Changes list (same as <b>Apply to draft</b> in the top row). Nothing is written until you save (<b>Save project</b>, <b>Save new version</b> or <b>Save as new project</b>).</p>`;
}
function renderSide(){
  const sd=$("side"), tot=st.sel.c.size+st.sel.w.size;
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
    if (st.nomap[dev().key].some(n=>n.id===id)) return renderNomapSide(id);
    if (fnById(id)) return renderFnSide(id);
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
  const stateTxt={map:"mapped (this page / action)",far:"mapped – the widget is on another page",gone:"mapped to an invalid target (deleted widget)",un:"not mapped in "+curProf(),other:"not mapped in "+curProf()+" – mapped in another profile"}[cs.s];
  let h=`<h3>${esc(c.label)}</h3>
   <div class="kv"><div>Sends</div><div>${esc(msgText(c))}</div><div>Kind</div><div>${esc(c.type)}</div><div>Profile</div><div>${esc(curProf())}</div><div>State</div><div>${esc(stateTxt)}</div>${groupOf("c",id)?`<div>Group</div><div>⛓ ${esc(groupOf("c",id).name)}</div>`:""}</div>`;
  h+=numberEditor(c);
  if (c.layer==="shift") h+=`<div class="note">Shift layer: Loopy stores this as the pad's trigger with the suffix #0001. It only fires while Shift is held on the controller.</div>`;
  cs.warn.forEach(w=>h+=`<div class="warnl">${esc(w)}</div>`);
  const gestures = isRange? ["Turn"] : ["Press","Double press","Long press"];
  gestures.forEach(g=>{
    const list = cs.mine.filter(b=>(GEST[b.msg.gesture]||b.msg.gesture)===g);
    h+=`<h4>${g}</h4>`;
    list.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:trigText(b)})));
    if(!list.length) h+=`<div class="hint">nothing</div>`;
    h+=`<button class="assign" data-assign="${g}">＋ Assign ${g.toLowerCase()} → widget or action</button>`;
  });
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
  const others = cs.all.filter(b=>b.prof!==curProf());
  if (others.length){
    h+=`<details><summary>Also used in ${new Set(others.map(b=>b.prof)).size} other profile(s) (${others.length} mappings) – orange dotted</summary>`;
    others.forEach(b=>b.actions.forEach(a=>h+=actionCard(b,a,{from:"profile "+b.prof+" · "+(GEST[b.msg.gesture]||b.msg.gesture),noEdit:1})));
    h+="</details>";
  }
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
  if (c.shape && c.shape!==c.id && !c.layer && !c.bit) h+=`<div class="hint">These fields change the plain control (bank A). This bank's own number is the plain number plus the offset below.</div>`;
  if (bk){
    h+=`<div class="hint" style="margin-top:6px">${esc(bk.name)}: number = plain number + offset (offset applies to every control of this bank)</div><table class="pairs">`
      +bk.keys.map((k,ki)=>`<tr><td>${esc(bk.name)} ${esc(k.label||"")}</td><td>${ki? `+ <input type="number" data-bk="${bi}:${ki}" min="-127" max="127" step="1" value="${k.numOffset||0}" style="width:56px">` : "plain"}</td><td>= <b data-bkres="${ki}"></b></td></tr>`).join("")+`</table>`;
  }
  h+=`<div id="numWarn"></div>`;
  if (st.numNote && st.numNote.id===b.id) h+=st.numNote.html;
  const fb=(FILE_NUM[dev().key]||{})[b.id], pend = fb && !(fb.type===b.kind && fb.number===b.num && fb.channel===b.ch);
  if (pend) h+=`<div class="note">Pending: the controller file still has ${esc(msgWords(fb.type,fb.number,fb.channel))}. It is written when you save in the editor (it applies to all projects).</div>`;
  h+=`<div class="row"><button class="primary" id="numApply">Apply</button><span class="hint">puts the change into the editor's changes · then Apply to draft and save · it applies to all projects (the controller file)</span></div></div>`;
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
function numEntries(over, offsOver, bankMine){
  const entries=[], d=dev();
  (CM.pictures[d.key]||{controls:[]}).controls.forEach(c=>{
    const o=over[c.id], own=!!o, kind=own?o.kind:c.kind, num=own?o.num:c.num, ch=own?o.ch:c.ch, bx=bankIdxOf(c.id);
    if (bx<0){ if (num!=null && ch!=null && kind) entries.push({id:c.id,label:c.label,kind,num,ch,mine:own}); return; }
    d.banks[bx].keys.forEach((k,ki)=>{
      const off = ki===0? 0 : (bx===bankMine && offsOver && (bx+":"+ki) in offsOver? offsOver[bx+":"+ki] : (k.numOffset||0));
      if (num==null || (ki && ch==null)) return;
      entries.push({id:c.id,label:c.label+(ki||d.banks[bx].keys.length>1?" · "+d.banks[bx].name+" "+(k.label||""):""),kind,num:num+off,ch:ki&&k.ch!=null?k.ch:ch,mine:own||(bx===bankMine)});});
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
  try { API.stageNumbers(d.key, stage, offsets, FILE_OFFS[d.key]||null); }
  catch(e){ return toast("Numbers NOT staged: "+e); }
  items.forEach(it=>{ it.b.kind=it.kind; it.b.num=it.num; it.b.ch=it.ch; });
  if (offsets) d.banks.forEach((b,bi)=>b.keys.forEach((k,ki)=>{ if (ki) k.numOffset=offsets[bi][ki]; }));
  st.numNote = noteText? {id:items.length===1?items[0].b.id:"*", html:noteText} : null;
  toast(items.length+" control"+(items.length===1?"":"s")+" changed in the editor's changes · Apply to draft, then save (applies to all projects)");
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
function multiTargets(order){   // plain controls of the selection (bank / layer copies edit their plain control), in the chosen order
  const seen=new Set(), out=[]; let skipped=0;
  [...st.sel.c].forEach(id=>{ const c=ctrlById(id); if (!c) return; const b=baseCtrl(c);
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
  const bankNote = (dev().banks.length && dev().banks.some((b,i)=>st.bank[dev().key][i]>0))? `<div class="hint">A bank other than A is shown: these fields change the plain control (bank A); the shown bank's number is the plain number plus its offset.</div>` : "";
  return `<h4>MIDI message of ${list.length} controls</h4><div class="numed" id="multiEd">
   <div class="hint">Empty field = keep what each control has.${skipped?" "+skipped+" keyboard key(s) skipped (no fixed number).":""}</div>
   <div class="row"><label>Order</label><select id="mnOrder">${ORDERS.map(([v,t])=>`<option value="${v}" ${sel(order,v)}>${t}</option>`).join("")}</select></div>
   <div class="hint" id="mnOrdHint"></div>
   <div class="row"><label>Type</label><select id="mnType"><option value="" ${sel(keep.type,"")}>keep</option><option value="note" ${sel(keep.type,"note")}>Note</option><option value="cc" ${sel(keep.type,"cc")}>CC</option></select></div>
   <div class="row"><label>Channel (1–16)</label><input type="number" id="mnCh" min="1" max="16" step="1" value="${esc(keep.ch)}" placeholder="keep"></div>
   <div class="row"><label>First number</label><input type="number" id="mnStart" min="0" max="127" step="1" value="${esc(keep.start)}" placeholder="keep"> <span class="hint" id="mnName"></span></div>
   <div class="row"><label>Then</label><select id="mnDir"><option value="up" ${sel(keep.dir,"up")}>count up (+) ↑</option><option value="down" ${sel(keep.dir,"down")}>count down (−) ↓</option></select> step <input type="number" id="mnStep" min="1" max="127" step="1" value="${esc(keep.step)}" style="width:52px"></div>
   ${bankNote}<div id="mnPrev"></div><div id="numWarn"></div>
   ${st.numNote && st.numNote.id==="*"? st.numNote.html : ""}
   <div class="row"><button class="primary" id="mnApply">Apply to ${list.length} controls</button><span class="hint">puts the change into the editor's changes · then Apply to draft and save (applies to all projects)</span></div></div>`;
}
function multiPreview(){
  if (!$("mnPrev")) return;
  const form=multiForm(); st.multi=form;
  const plan=multiPlan(form), n=plan.rows.length;
  if ($("mnOrdHint") && n) $("mnOrdHint").textContent = "Numbers go "+plan.rows[0].b.label+" first … "+plan.rows[n-1].b.label+" last"+(form.order==="click"?" (the order you selected them)":form.order==="pic"?" (left to right, top to bottom on the picture)":" (by control number)")+".";
  st.numPrev = plan.fill? {key:multiKeyOf(plan.rows.map(r=>r.b)), map:Object.fromEntries(plan.rows.map(r=>[r.b.id,{num:r.num,bad:r.bad}]))} : null;
  renderCtrl();                                                          // the new numbers on the picture
  $("mnName").textContent = (form.type||"note")==="note" && form.start!=="" && /^\d+$/.test(form.start) && +form.start<=127? "= "+noteName(+form.start) : "";
  const bads=plan.rows.filter(r=>r.bad);
  let h=`<table class="pairs">`+plan.rows.map(r=>{
    const was=r.b.num==null?"?":(r.b.kind==="cc"?"CC "+r.b.num:"Note "+r.b.num)+" ch"+(r.b.ch==null?"?":r.b.ch);
    const now=r.bad? `<span style="color:#ff8a8a">${esc(r.bad)}</span>` : (r.kind==="cc"?"CC "+r.num:"Note "+r.num+" ("+noteName(r.num)+")")+" ch"+r.ch;
    return `<tr><td>${esc(r.b.label)}</td><td>${esc(was)}</td><td>→ <b>${now}</b></td></tr>`;}).join("")+`</table>`;
  if (plan.error) h=`<div class="warnl">${esc(plan.error)}</div>`+h;
  if (bads.length) h=`<div class="warnl">${bads.length} control${bads.length===1?"":"s"} cannot be set (marked red). Lower / raise the first number or change direction. Nothing is changed until this is fixed.</div>`+h;
  $("mnPrev").innerHTML=h;
  const ok=!plan.error && !bads.length && !plan.nothing;
  $("mnApply").disabled=!ok;
  const over={}; plan.rows.forEach(r=>{ if(!r.bad) over[r.b.id]={kind:r.kind,num:r.num,ch:r.ch}; });
  $("numWarn").innerHTML = ok? dupLines(numEntries(over,null,-1)).join("") + oldMapNote(plan.rows.filter(r=>r.b.kind!==r.kind||r.b.num!==r.num||r.b.ch!==r.ch)) : "";
}
function applyMulti(){
  if (!API || !API.stageNumbers) return toast("This editor page cannot take number changes (reload the editor).");
  const plan=multiPlan(multiForm());
  if (plan.error) return toast(plan.error);
  if (plan.nothing) return toast("Set a type, a channel or a first number first.");
  const bad=plan.rows.find(r=>r.bad); if (bad) return toast(bad.b.label+": "+bad.bad+". Nothing changed.");
  st.multi=null; st.numPrev=null;                                         // applied: empty the fields, the numbers on the picture go
  stageNums(plan.rows.map(r=>({b:r.b,kind:r.kind,num:r.num,ch:r.ch})), null);
}
function renderNomapSide(id){
  const n=st.nomap[dev().key].find(n=>n.id===id);
  $("side").innerHTML=`<h3>${esc(n.label)}</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped. ${esc(n.why)}</div>`;
}
function renderFnSide(id){
  const f=fnById(id);
  if (f.act==="bank"){ $("side").innerHTML=`<h3>${esc(f.name)} ${esc(f.label)} – bank button</h3><div class="note" style="border-color:#7a2020;color:#ffc9c9">Can't be mapped: it sends no MIDI, it switches the controller itself.</div>
   <p>Selects <b>${esc(f.name.toLowerCase())} ${esc(f.label)}</b>. The same shapes on the photo then show that bank's own controls, each mapped separately. Bank A is the plain set; mappings made before banks existed are on bank A.</p>
   <div class="note">A bank copy is matched to a mapping by its MIDI number and channel. Bank copies share the shape, so they differ only by the note / CC (or channel) you assign them on the controller. Until those are known (MPD232 factory numbers are not documented), only bank A can match mappings.</div>`; return; }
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
   <div class="row"><button class="danger" id="nsDel" data-id="${id}">Delete shape</button></div>`;
}
function renderWidgetSide(key){
  const T=allT[key], ws=widgetState(T), sd=$("side");
  let h=`<h3>${esc(tLabel(T))}</h3><div class="kv"><div>Kind</div><div>${esc(kname(T.kind))}${T.cell!=null?" of "+esc(kname(T.parentKind)):""}</div><div>Page</div><div>${esc(T.page.n+" "+T.page.name)}</div>${groupOf("w",key)?`<div>Group</div><div>⛓ ${esc(groupOf("w",key).name)}</div>`:""}</div>`;
  if (T.cell!=null) h+=`<div class="note">Each ${T.kind==="slice"?"slice":"cell"} counts as its own target here. How Loopy stores a mapping to one cell is not known yet (your file only maps whole widgets) – probe.${T.kind==="slice"?" 8 slices = assumed.":""}</div>`;
  ws.warn.forEach(w=>h+=`<div class="warnl">${esc(w)}</div>`);
  h+=`<h4>On-screen actions</h4>`+((T.gestures||[]).length? T.gestures.map(g=>`<div class="card">${esc(g)}</div>`).join("") : '<div class="hint">none</div>');
  h+=`<h4>Controlled by (viewing profiles)</h4>`;
  ws.mine.forEach(b=>b.actions.filter(a=>a.targets.some(t=>t.id===T.wid)).forEach(a=>h+=actionCard(b,a,{from:b.device.replace(" Control","").replace(" SLIDER/KNOB","")+" · "+ctrlLabel(b)+" · "+b.prof})));
  if(!ws.mine.length) h+='<div class="hint">no control in the viewing profile</div>';
  h+=`<button class="assign" data-wassign="${esc(key)}">＋ Map a control to this ${T.cell!=null?"cell":"widget"}</button>`;
  const others=ws.all.filter(b=>!ws.mine.includes(b));
  if (others.length){h+=`<details><summary>Mapped in other profiles (${others.length}) – orange dotted</summary>`;
    others.forEach(b=>b.actions.filter(a=>a.targets.some(t=>t.id===T.wid)).forEach(a=>h+=actionCard(b,a,{from:"profile "+b.prof+" · "+ctrlLabel(b),noEdit:1})));
    h+="</details>";}
  h+=`<h4>Selection</h4>`+selActions();
  sd.innerHTML=h;
}
function hasMappings(){return [...st.sel.c].some(id=>{const c=ctrlById(id); return c&&ctrlState(c).mine.length;}) || [...st.sel.w].some(k=>allT[k]&&widgetState(allT[k]).mine.some(b=>b.device===dev().key));}
function renderMulti(){
  const cs=[...st.sel.c].map(id=>ctrlById(id)||{label:(fnById(id)||{}).label||id}), ws=[...st.sel.w].map(k=>allT[k]);
  let h=`<h3>${cs.length} control${cs.length===1?"":"s"} · ${ws.length} widget${ws.length===1?"":"s"} selected</h3>`;
  if (cs.length && ws.length) h+=`<p class="hint"><b>Automap</b> adds pairs in order (left→right, top→bottom) and keeps old mappings. <b>Remap</b> first removes every mapping of the selected items. Both show a numbered preview.</p>`;
  else if (cs.length) h+=`<p class="hint">Now select widgets on the page (click or drag a box) – this selection stays. Knobs/faders alone: Automap → the first unmapped dials/sliders on this page.</p>`;
  else h+=`<p class="hint">Now select controls on the controller (click or drag a box) – this selection stays.</p>`;
  if (!ws.length && !st.mode){ const me=multiEditor(); if (me){ h+=me; setTimeout(multiPreview,0); } }
  h+=selActions();
  if (cs.length) h+=`<h4>Controls</h4><div class="hint">${cs.map(c=>esc(c.label)).join(", ")}</div>`;
  if (ws.length) h+=`<h4>Widgets</h4><div class="hint">${ws.map(w=>esc(tLabel(w))).join(", ")}</div>`;
  $("side").innerHTML=h;
}
const order = arr=>arr.sort((a,b)=>Math.abs(a.y-b.y)>0.5? a.y-b.y : a.x-b.x);
const orderC = ids=>{const S=st.shapes[dev().key]; return order(ids.filter(id=>ctrlById(id)).map(id=>({x:1e9,y:1e9,...S[shapeId(id)],id}))).map(o=>o.id);};
const orderW = keys=>order(keys.map(k=>({id:k,x:allT[k].frame[0],y:allT[k].frame[1]}))).map(o=>o.id);
function buildAuto(mode){
  const cs=orderC([...st.sel.c]);
  const ws = st.sel.w.size? orderW([...st.sel.w]) : orderW(pageTargets(page()).filter(T=>RANGE_W.has(T.kind) && widgetState(T).s!=="map").map(T=>T.key));
  const n=Math.min(cs.length,ws.length);
  st.auto=[]; for(let i=0;i<n;i++) st.auto.push({c:cs[i],w:ws[i]});
  st.autoMode=mode; st.autoLeft={c:cs.length-n,w:ws.length-n,onlyC:!st.sel.w.size};
}
function renderAuto(){
  const L=st.autoLeft, re=st.autoMode==="remap";
  let h=`<h3>${re?"Remap":"Automap"} preview</h3><p class="hint">${st.auto.length} pair${st.auto.length===1?"":"s"} into profile <b>${esc(curProf())}</b>. Numbers are shown on both sides.</p>`;
  if (re){const n=removalSet().length; h+=`<div class="note">First removes ${n} existing mapping${n===1?"":"s"} of the selected items (this profile).</div>`;}
  if (!st.auto.length) h+=`<div class="note">${L.onlyC?"No unmapped dials or sliders on this page.":"Nothing to pair."}</div>`;
  h+=`<table class="pairs">`+st.auto.map((p,i)=>{const c=ctrlById(p.c), w=allT[p.w], mism=(c.type==="knob"||c.type==="fader")!==RANGE_W.has(w.kind);
    return `<tr><td class="n">${i+1}</td><td>${esc(c.label)}</td><td>→</td><td>${esc(tLabel(w))}${mism?' <span class="chip" style="background:#5a4210">knob ↔ button</span>':""}</td></tr>`;}).join("")+`</table>`;
  if (L.c) h+=`<div class="note">${L.c} control${L.c>1?"s":""} left over.</div>`;
  if (L.w) h+=`<div class="note">${L.w} widget${L.w>1?"s":""} left over.</div>`;
  if (!re) h+=`<p class="hint">Existing mappings are kept. If a control already does something with the same gesture, it gets a warning dot.</p>`;
  h+=`<div class="row"><button class="primary" id="autoOk" ${st.auto.length?"":"disabled"}>${re?"Remap":"Map"} ${st.auto.length}</button><button id="autoCancel">Cancel</button></div>`;
  $("side").innerHTML=h;
}
function removalSet(){
  const set=new Set();
  st.sel.c.forEach(id=>{const c=ctrlById(id); if(c) ctrlState(c).mine.forEach(b=>set.add(b));});
  st.sel.w.forEach(k=>{if(allT[k]) widgetState(allT[k]).mine.filter(b=>b.device===dev().key).forEach(b=>set.add(b));});
  return [...set];
}
function renderApply(){
  const pend=st.changes.filter(c=>c.status!=="applied");
  const byProf={}; pend.forEach(c=>{const k=c.kind==="pp"||c.kind==="ppclean"?"Internal (page links)":(c.b||c.nw||c.old).prof+" · "+(c.b||c.nw||c.old).device; (byProf[k]=byProf[k]||[]).push(c);});
  let h=`<h3>Apply</h3><p class="hint">${pend.length} change${pend.length===1?"":"s"}:</p>`;
  for (const k in byProf) h+=`<div class="card"><div class="t">${esc(k)}</div><div class="m">${byProf[k].map(chText).map(esc).join("<br>")}</div></div>`;
  h+=`${(()=>{const sk=[...touchedKeys(pend)].map(k=>({k,r:specsFor(k)})).filter(x=>x.r.bad); return sk.length?`<div class="note">${sk.length} trigger${sk.length===1?"":"s"} will <b>not</b> be written (format unknown):<br>${sk.map(x=>esc(x.r.rows[0]?ctrlLabel(x.r.rows[0]):x.k.split("\u0000")[3])+" – "+esc(x.r.bad)).join("<br>")}</div>`:"";})()}
   <div class="note">Apply moves the changes into the Changes list. They are written only when you save (Save project makes an archive copy of the project file first).</div>
   <div class="row"><button class="primary" id="applyOk">Apply ${pend.length}</button><button id="applyCancel">Cancel</button></div>`;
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
  const clip = T.kind==="track"? {Press:"Track Play/Stop","Long press":"Track Record/Stop","Double press":"Clear Track"}[gesture] : null;
  b.actions=[T.action? {id:T.action,wa:"",params:{},targets:[]} : clip? {id:clip,wa:"",params:{},targets:[{id:T.wid,cell:null,name:T.label,type:"Track",page:itemPage[T.wid],gone:false}]} :
    {id:"Trigger Widget",wa:T.cell!=null?"Press#"+T.cell:wa,params:{},targets:[{id:T.wid,cell:T.cell,name:T.label,type:T.parentKind||T.kind,page:itemPage[T.wid],gone:false}]}];
  return b;
}
const defGesture = c=>(c.type==="knob"||c.type==="fader")?"Turn":"Press";
const defWA = (g,T)=>g==="Turn"?"Value":g==="Long press"?"Long Press":g==="Double press"?"Double-Tap":"Press";
function addMap(c, gesture, T, wa, quiet){
  const b=newBinding(c,gesture,T,wa); binds.push(b); st.changes.push({kind:"add",b,status:"new"});
  if(!quiet) toast(`Mapped ${c.label} (${gesture.toLowerCase()}) → ${T.action||tLabel(T)}`);
  return b;
}
function removeMap(b,quiet){const i=binds.indexOf(b); if(i<0) return; binds.splice(i,1);
  const ai=st.changes.findIndex(c=>c.kind==="add"&&c.b===b&&c.status!=="applied");
  if (ai>=0) st.changes.splice(ai,1); else st.changes.push({kind:"del",b,idx:i,status:"new"});
  if(!quiet) toast("Mapping removed · Undo brings it back");}
function pairUp(A,B,sideA){   // A on sideA, B on the other side
  let pairs=[];
  if (A.length===1) pairs=B.map(b=>[A[0],b]); else if (B.length===1) pairs=A.map(a=>[a,B[0]]);
  else {const oa=sideA==="c"?orderC(A):orderW(A), ob=sideA==="c"?orderW(B):orderC(B); for(let i=0;i<Math.min(oa.length,ob.length);i++) pairs.push([oa[i],ob[i]]);}
  return pairs.map(([a,b])=>sideA==="c"?{c:a,w:b}:{c:b,w:a});
}
function commitMap(){
  const a=st.arm; if(!a) return;
  const pairs=pairUp([...a.ids],[...a.more],a.side).filter(p=>ctrlById(p.c)&&allT[p.w]);
  pairs.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); addMap(c,g,allT[p.w],defWA(g,allT[p.w]),pairs.length>1);});
  if (pairs.length>1) toast(`Mapped ${pairs.length} pairs`);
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
    const c=ctrlById(id); if (c){const ts=ctrlState(c).mine.flatMap(targetsOf).filter(x=>x.page);
      if (ts.length && !ts.some(x=>x.page===page().sid)){const i=CM.pages.findIndex(p=>p.sid===ts[0].page); if(i>=0){st.page=i; const l=applyPageLink(); toast("Target is on page "+CM.pages[i].n+" "+CM.pages[i].name+" – switched page"+(l?" (profile "+l.prof+")":""));}}}
  }
  renderAll();
}
function renderAll(){renderBars(); renderPage(); renderCtrl(); renderSide();}
function clearAll(){st.sel.c.clear(); st.sel.w.clear(); st.arm=null; st.pick=null; st.auto=null; st.edit=null; st.applyView=false;}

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
  const nums=[pc.num]; d.banks.forEach(b=>{ if (b.re.test(pc.id)) b.keys.forEach(k=>{ if (k.numOffset) nums.push(pc.num+k.numOffset); }); });
  return binds.filter(b=>b.device===d.key && b.msg.type===pc.kind && nums.includes(b.msg.num) && b.msg.ch===pc.ch).length;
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
  toast("Deleted "+ids.length+" shape"+(ids.length===1?"":"s")+" · Undo brings "+(ids.length===1?"it":"them")+" back"+(mapped.length?" · mappings kept":"")+(st.mode?" · Done puts it in the changes":" · Apply to draft, then save"));
  stageOutsideEdit(); renderAll();
}
function restoreShapes(){
  const d=dev(), H=st.hidden[d.key]; if (!H.size) return;
  const was=[...H]; H.clear(); st.shapeUndo[d.key].push({custom:{}, hidden:[], restored:was, at:st.changes.length}); st.shapesDirty[d.key]=true;
  toast("Restored "+was.length+" deleted shape"+(was.length===1?"":"s")+(st.mode?" · Done puts it in the changes":" · Apply to draft, then save")); stageOutsideEdit(); renderAll();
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

/* ---------- events ---------- */
let suppressClick=false, lastSide="c";
document.addEventListener("click", e=>{
  if (suppressClick){suppressClick=false; return;}
  if (!e.target.closest("#cmenu")) hideMenu();
  const t=e.target.closest("[data-p],[data-d],[data-w],[data-c],[data-assign],[data-wassign],[data-pickw],[data-picka],[data-edit],[data-del],[data-tool],[data-draw],[data-cm],#ppSet,#ppClear,#pickCancel,#cleanLinks,#autoOk,#autoCancel,#applyOk,#applyCancel,#edOk,#edCancel,#rgSet,#rgClr,#spSet,#edT,#nsUse,#nsNomap,#nsDel");
  if (!t) return;
  const sh=e.shiftKey||e.ctrlKey||e.metaKey;   // Shift or Ctrl / Cmd click adds / removes one control
  if (t.dataset.cm){if(!t.disabled) runCmd(t.dataset.cm,lastSide); return;}
  if (t.dataset.tool){st.tool=t.dataset.tool; st.arm=null; st.pick=null; if(st.mode) leaveEdit(); return renderAll();}
  if (t.dataset.draw){st.draw = st.draw===t.dataset.draw?"":t.dataset.draw; return renderAll();}
  if (t.dataset.p){st.page=+t.dataset.p; st.sel.w.clear(); st.auto=null; const l=applyPageLink(); if(l) toast("Page "+page().n+" → profile "+l.prof+" (page link)"); return renderAll();}
  if (t.dataset.d){stageDirty(true); st.dev=+t.dataset.d; clearAll(); return renderAll();}
  if (t.id==="ppSet"){const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=curProf(); st.changes.push({kind:"pp",sid,prev,status:"new"}); applyPageLink(); toast("Page "+page().n+" now switches to "+curProf()+" when it opens"); return renderAll();}
  if (t.id==="ppClear"){const sid=String(page().sid), prev=st.pageProf[sid]; linkTouched.add(sid); st.pageProf[sid]=null; st.changes.push({kind:"pp",sid,prev,status:"new"}); toast("Page "+page().n+" no longer switches the profile"); return renderAll();}
  if (t.id==="cleanLinks"){const removed=orphanLinks(); st.linksGone=true; st.changes.push({kind:"ppclean",removed,status:"new"}); toast("Old page links marked for removal"); return renderAll();}
  if (t.id==="pickCancel"){st.pick=null; return renderAll();}
  if (t.dataset.assign){st.pick={ctrl:ctrlById([...st.sel.c][0]),gesture:t.dataset.assign,q:""}; return renderAll();}
  if (t.dataset.wassign){st.pick={widget:t.dataset.wassign}; return renderAll();}
  if (t.dataset.del){removeMap(binds[+t.dataset.del]); return renderAll();}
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
    st.auto.forEach(p=>{const c=ctrlById(p.c), g=defGesture(c); addMap(c,g,allT[p.w],defWA(g,allT[p.w]),true);});
    toast((re?"Remap: "+nr+" removed, ":"Automap: ")+st.auto.length+" mapped · Undo steps back one by one"); st.auto=null; return renderAll();}
  if (t.id==="applyOk"){ doSave(); st.changes.forEach(c=>{if(c.status!=="applied") c.status="applied";}); st.applyView=false; API.applyAndPush(); return; }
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
    if (f){ if (f.act==="bank") st.bank[dev().key][f.bi]=f.n-1;
      else if (f.act==="layer") st.layer[dev().key]= st.layer[dev().key]==="shift"?"base":"shift"; else st.kset[dev().key]=f.n;
      st.sel.c.clear(); st.arm=null; st.sel.c.add(id); toast(f.act==="bank"? f.name+" "+f.label+": the shapes now show that bank's own controls" : f.act==="layer"? "Layer: "+(st.layer[dev().key]==="shift"?"Shift":"Normal") : "Encoders: "+setName(f.n)); return renderAll();}
    if (st.nomap[dev().key].some(n=>n.id===id)){ st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.pick && st.pick.widget){const c=ctrlById(id), g=$("gSel").value, T=allT[st.pick.widget]; if(c) addMap(c,g,T,defWA(g,T)); st.pick=null; return renderAll();}
    if (!ctrlById(id)){st.sel.c.clear(); st.sel.c.add(id); return renderAll();}
    if (st.arm || st.tool==="map") return mapClick("c",id,sh);
    return selectClick("c",id,sh,e.altKey);}
});
function mapClick(side,id,shift){
  const a=st.arm;
  if (!a || a.side===side){
    if (a && shift){a.ids.has(id)?a.ids.delete(id):a.ids.add(id);} else st.arm={side,ids:new Set([id]),more:new Set()};
    return renderAll();}
  if (shift){a.more.has(id)?a.more.delete(id):a.more.add(id); return renderAll();}
  a.more.add(id); commitMap();
}
function finishEdit({gesture,wa,target}){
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
  list.forEach(c=>[c.b,c.old,c.nw].forEach(b=>{if(b && b.trig!=null) ks.add(keyOf(b));}));
  return ks;
}
function specsFor(k){
  const rows=binds.filter(b=>keyOf(b)===k);
  return {rows, bad: rows.map(whyNotWritten).find(Boolean)||null, specs: rows.flatMap(b=>b.actions.map(specOf))};
}
function saveMappings(list){             // -> {n, skipped:[reason]}
  const out={n:0, skipped:[]};
  if (!API) return out;
  const groups={}, devOf={};
  list.forEach(c=>[c.b,c.old,c.nw].forEach(b=>{if(b) devOf[keyOf(b)]=b.device;}));
  touchedKeys(list).forEach(k=>{
    const [, prof, dv, trig]=k.split("\u0000"), r=specsFor(k);
    if (r.bad){ out.skipped.push(trig+": "+r.bad); return; }
    if (!dv || dv==="undefined") return;
    const g=prof+"\u0000"+devOf[k];
    (groups[g]=groups[g]||[]).push({dev:dv, trig, specs:r.specs});
  });
  Object.entries(groups).forEach(([pd, ch])=>{const [prof, device]=pd.split("\u0000"); API.stageFor(prof, device, ch); out.n+=ch.length;});
  return out;
}
function doSave(){
  const list=st.changes.filter(c=>c.status==="new"); if (!list.length) return {n:0, skipped:[]};
  const r=saveMappings(list); savePageLinks();
  list.forEach(c=>c.status="saved");
  toast(r.n+" trigger"+(r.n===1?"":"s")+" saved as drafts in the editor"+(r.skipped.length?" · "+r.skipped.length+" not written (format unknown)":"")+". Nothing is in the file yet.");
  return r;
}
function confirmLeave(){ stageDirty(true); const n=st.changes.filter(c=>c.status==="new").length, sh=Object.values(st.shapesDirty).some(Boolean);
  return (!n && !sh) || confirm((n? n+" mapping change"+(n===1?" is":"s are")+" not saved. ":"")+(sh?"Shape edits are not saved. ":"")+"Close anyway?"); }
function closeView(){ if (confirmLeave()) API.close(); }
document.addEventListener("keydown", e=>{
  if (e.key==="Escape"){hideMenu(); if (st.arm||st.pick||st.auto||st.draw||st.edit||st.applyView){st.arm=null; st.pick=null; st.auto=null; st.draw=""; st.edit=null; st.applyView=false;} else if (st.sel.c.size||st.sel.w.size) {st.sel.c.clear(); st.sel.w.clear();} else return closeView(); renderAll();}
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
const numEdited = e=>{ if (!e.target.closest(".numed")) return;
  if (e.target.id==="mnOrder") st.orderPicked=e.target.value;           /* his own choice: kept for this selection */
  if (e.target.closest("#multiEd")) multiPreview(); else numPreview(); };
$("side").addEventListener("input", numEdited);
$("side").addEventListener("change", numEdited);
$("side").addEventListener("click", e=>{ if (e.target.id==="numApply") applyNumbers(); else if (e.target.id==="mnApply") applyMulti(); });
$("promptCancel").onclick=()=>{st.arm=null; st.pick=null; renderAll();};
$("promptGo").onclick=()=>commitMap();
/* ---------- profile New / Copy / Rename / Delete (the parent's own functions, window.CTRL_API.profileOps) ----------
   They change the editor's drafts (Changes list, undo, save), then the page is reloaded from the editor so every
   list reads the new state. Unsaved mapping / shape edits of this view must be saved first (they would be lost by the reload). */
const PO = API && API.profileOps, pf = {what:null, name:""};
function renderProfOps(cur){
  const box=$("profOps"); if (!box) return;
  if (!PO){ box.style.display="none"; return; }
  const inf = cur? PO.info(cur) : null, none = !inf;
  $("pNew").disabled = false;
  $("pCopy").disabled = none || inf.source==null; $("pRen").disabled = none || inf.busy; $("pDel").disabled = none || inf.busy;
  $("pCopy").title = none? "Select a profile first" : inf.source==null? "A new empty profile has nothing to copy yet" : "Copy the selected profile as it is saved in the file";
  $("pRen").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Rename the selected profile";
  $("pDel").title = none? "Select a profile first" : inf.busy? "This profile has unsaved control changes: save or revert them first" : "Delete the selected profile";
}
function profFormOpen(what){
  stageDirty(true);
  if (st.changes.some(c=>c.status==="new") || Object.values(st.shapesDirty).some(Boolean)) return toast("Save mappings first (or undo them): changing profiles reloads this view.");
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
$("profSel").onchange=e=>{st.prof[dev().key]=e.target.value; st.profWhy[dev().key]="chosen by hand"; renderAll();};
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
$("saveBtn").onclick=()=>{doSave(); renderAll();};
$("applyBtn").onclick=()=>{clearAll(); st.applyView=true; renderAll();};
$("closeBtn").onclick=()=>closeView();
$("listBtn").onclick=()=>{ if (confirmLeave()) API.openList(curProf()); };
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
  if (!quiet) toast(n ? "Shapes of the "+d.short+" are in the editor's changes · Apply to draft, then save · they apply to all projects" : "The shapes of the "+d.short+" are the same as in the file: nothing to save");
}
(function(){ let n={}; try { n=(API && API.newItems && API.newItems())||{}; } catch(e){} const k=(n.widgets||0)+(n.pages||0);
  if (k) setTimeout(()=>toast(k+" new widget(s) / page(s) you made in this session have no id yet, so they are not in the lists here. Save first, then map them."), 400); })();
$("globLink").onclick=e=>{ e.preventDefault(); if (API && API.openGlobals) API.openGlobals(); };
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
renderAll();
