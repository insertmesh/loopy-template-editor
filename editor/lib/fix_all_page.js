/* ---- TE-118 "Fix all…": one popup for the three kinds of the Problems tab (ghost, no action, no on/off state), in the look of
   Find & replace. It shares that popup's target picker (frPickerHTML) and parameter table (frParamTableHTML, lib/find_replace_page.js).
   Nothing changes until Apply; Apply is ONE commit (one Ctrl+Z) of drafts / edits; Cancel changes nothing.
   Deleted objects have no name any more: they are "Deleted object 1, 2, …" (most actions first). No object numbers are shown. */

/* every (action, deleted object) pair of the project */
function ghostActs(){
  const out = [], map = allFlags();
  D.pages.forEach((p, i)=>itemsOf(i).forEach(it=>{
    const f = (map[it.uid] || []).find(x=>x.k == "ghost"); if (!f) return;
    const L = draftOf(it.uid);
    f.list.forEach(x=>{
      const a = L[x.bi].a[x.ai], parts = teTargets(a.subj).filter(t=>t.id);
      [...new Set(x.ids)].forEach(id=>{
        const T = parts.find(t=>t.id === id) || {raw:"", pre:"", par:""}, tok = T.raw.trim(), suf = T.pre === "#" && T.par.length > 1 ? T.par.slice(1).trim() : undefined;
        let par = null;                                                   // the parameter the action adjusts, when it stores one
        if (suf !== undefined) par = {name:suf, src:"subj"};
        else if (a.p && a.p.Parameter !== undefined && a.p.Parameter !== null && a.p.Parameter !== "" && parts.length == 1) par = {name:String(a.p.Parameter), src:"p"};
        out.push({key:it.uid + "|" + x.bi + "|" + x.ai + "|" + id, id:id, uid:it.uid, page:i, bi:x.bi, ai:x.ai, g:x.g, a:a, tok:tok, total:parts.length, par:par});
      });
    });
  }));
  return out;
}
// of = the target(s) whose parameter it is (an id, a target text or a list): a known name replaces the number or the plugin's own word
const fxParLabel = (n, of)=>{ const s = teSendOf(n); return s ? "Send " + s.n : teParName(of, n) || (/^\d+$/.test(String(n)) ? "Parameter " + n : String(n)); };
/* a parameter in words; a send by the name(s) of the bus its slot means on these targets (a deleted target: on any strip), never "Send N" */
function fxParamWord(name, subjs){
  const m = teSendOf(name); if (!m) return fxParLabel(name, subjs);
  let out = teSendNames({subj:(subjs || []).filter(Boolean).join(",")}, m.n);
  if (!out.length) out = teSendNames({subj:mxOrder().map(id=>"#" + id).join(",")}, m.n);
  return out.join(" / ") || "send without a bus";
}
function fxVerb(x){                                                       // what one action does to the deleted object, in a few words
  const n = aName(x.a);
  if (x.par && /Adjust|Parameter/i.test(n + " " + x.a.act)) return "adjust " + fxParamWord(x.par.name, [fxBase(x.tok)]);
  if (/^Open Effect/.test(x.a.act)) return "open the window";
  if (/^Enable\/Disable/.test(x.a.act)) return "turn it on / off";
  return teNoNum(n);
}
function fxText(x){ const it = itemByUid(x.uid); return gLabel(it, x.g) + " → " + teNoNum(aName(x.a)) + (x.par ? " · " + fxParamWord(x.par.name, [fxBase(x.tok)]) : ""); }
function ghostGroups(onlyPage){   // one group per deleted object; the numbering counts the whole project, so it does not change with the page
  const by = new Map();
  ghostActs().forEach(x=>{ if (!by.has(x.id)) by.set(x.id, []); by.get(x.id).push(x); });
  const G = [...by.entries()].sort((a, b)=>b[1].length - a[1].length).map(([id, acts], i)=>({id:id, n:i + 1, title:"Deleted object " + (i + 1), acts:acts}));
  G.forEach(g=>{ if (onlyPage) g.acts = g.acts.filter(x=>x.page === cur);
    const c = new Map(); g.acts.forEach(x=>{ const v = fxVerb(x); c.set(v, (c.get(v) || 0) + 1); x.text = fxText(x); });
    const L = [...c.entries()].sort((a, b)=>b[1] - a[1]);
    g.summary = L.slice(0, 4).map(([v, n])=>n + " " + v).join(", ") + (L.length > 4 ? ", …" : "");
    g.widgets = new Set(g.acts.map(x=>x.uid)).size; });
  return G.filter(g=>g.acts.length);
}

/* ---- which new target fits which action ---- */
const FX_GROUPKINDS = {"Colors":["color_specific"], "Clips":["clip_specific"], "Effects":["effect", "effect_parameter"], "Buses":["bus"],
  "Audio sources":["audio_source", "audio_source_parameter"], "Pages":["page"], "Widgets (Trigger Widget target)":["widget"], "Play groups":["play_group"],
  "MIDI out":["midi_send_target"], "MIDI sources":["midi_source"], "Control profiles (by name)":["control_profile"]};
const teSourceKinds = (v, g)=>g == "MIDI sources" && (RT.midiSources || []).some(s=>"#" + s.id === v && s.kind == "Keyboard") ? ["midi_source", "midi_keyboard"] : (FX_GROUPKINDS[g] || []);
const fxExtraTargets = ()=>(RT.midiSources || []).map(s=>({g:"MIDI sources", v:"#" + s.id, label:s.name}));
function fxTarget(v){                                                     // the picked entry of the list, with the target kinds it can be
  const t = frTargets().concat(fxExtraTargets()).find(x=>x.v === v), e = frMidDests().find(x=>x.subj === v && !x.why);
  if (!t){ return e ? {v:v, label:e.name, g:"MIDI", kinds:["midi_send_target"]} : null; }
  if (e) return {v:v, label:teNoNum(t.label), g:t.g, kinds:(t.g == "Constants" ? [] : FX_GROUPKINDS[t.g] || []).concat("midi_send_target")};
  return {v:v, label:teNoNum(t.label), g:t.g, kinds: t.g == "Constants" ? teFixedKinds(v) : teSourceKinds(v, t.g)};
}
function fxAllowedKinds(a){                                               // null = an action the manual does not know: anything goes
  const r = resolveR(a); if (!r) return null;
  const k = [...new Set(RA.filter(x=>fileId(x) == fileId(r)).flatMap(x=>x.target_kinds))];
  return k.length ? k : null;
}
const fxBase = tok=>{ const s = String(tok == null ? "" : tok).trim(), m = s.match(/^(#\d+|Group #\d+):/); return m ? m[1] : s; };   // a target without its parameter / audio part
function fxFitFn(rows){   // rows [{a, total, old?, free?}] -> which picker values fit all of them: the same kind as the old target, or a kind the action takes
  const all = new Map(frTargets().concat(fxExtraTargets()).map(x=>[x.v, x.g]));
  const u = new Map();                                                    // rows that ask the same are checked once
  rows.forEach(x=>{ const al = x.free ? null : fxAllowedKinds(x.a), midi = !!al && al.join() == "midi_send_target";   // Send MIDI: any entry of the MIDI list, nothing else
    const r = midi ? {midi:true} : {og:x.old ? all.get(fxBase(x.old)) || "" : "", al:al, many:(x.total || 1) > 1}; u.set(JSON.stringify(r), r); });
  const R = [...u.values()], mid = new Set(R.some(x=>x.midi) ? frMidDests().filter(e=>e.subj && !e.why).map(e=>e.subj) : []);
  return v=>{ if (v === "@midi") return mid.size > 0;                     // the picker asks: show the grouped MIDI list?
    if (!all.has(v) && !mid.has(v)) return false; const g = all.get(v), kinds = g == "Constants" ? teFixedKinds(v) : teSourceKinds(v, g);
    return R.every(x=>{ if (x.midi) return mid.has(v);
      if (!all.has(v)) return false;
      if (x.og && g === x.og && (g != "Constants" || !x.al)) return true;   // a fixed target only where the action lists it
      if (x.many && !/^#\d+$/.test(v)) return false;
      return x.al ? kinds.some(k=>x.al.indexOf(k) >= 0) : !x.og; }); };
}
function fxSameParams(old, v, src){   // does the new target have the old one's parameter names (same kind of strip, or the same plugin)?
  if (old === v) return true;
  if (src == "p"){ const a = fxTarget(old), b = fxTarget(v); return !!a && !!b && a.g === b.g; }
  const a = String(old).match(/^#(\d+)$/), b = String(v).match(/^#(\d+)$/), x = a ? mo(a[1]) : null, y = b ? mo(b[1]) : null;
  return !!x && !!y && x.t === y.t && (x.t == "Effect" || x.t == "PluginAudioSource") && !!x.name && x.name === y.name;
}
function fxKnownParams(v, src, line){                                     // parameter names of the new target that the editor knows (line: its old targets)
  const out = [], seen = new Set(), put = n=>{ if (n !== "" && !seen.has(n.toLowerCase())){ seen.add(n.toLowerCase()); out.push(n); } };
  const m = String(v).match(/^#(\d+)$/), t = fxTarget(v); if (!t) return out;
  const own = m && mo(m[1]) ? teParList(m[1]) : [], noMix = own.length > 0 && !own.some(n=>n.toLowerCase() == "mix");   // "mix" only where the plugin has it
  const add = n=>{ const s = teSendOf(n); n = s ? "Send " + s.n : String(n); if (!(noMix && n.toLowerCase() == "mix")) put(n); };
  if (line && line.olds && line.olds.length && line.olds.every(x=>fxSameParams(x, v, src))) put(teSendOf(line.name) ? "Send " + teSendOf(line.name).n : String(line.name));   // the same plugin keeps a stored parameter
  if (src == "subj"){ if (m && mo(m[1])) (own.length ? own : rpNames(m[1])).forEach(add); }
  else {
    const g = t.g, base = g == "Audio sources" ? ["Gain", "Input Gain", "Balance"] : g == "Buses" ? ["Gain", "Balance"]
      : g == "Colors" ? ["Volume", "Balance", "Pitch", "Speed"] : (g == "Clips" || g == "Play groups" || g == "Constants") ? ["Volume", "Balance", "Pitch", "Speed", "Rate", "Overdub Feedback", "Input Gain"] : [];
    base.forEach(add);
    if (base.length) (RT.buses || []).forEach((b, i)=>add("Send " + (i + 1)));
  }
  frAllUids().forEach(uid=>{ if (!itemByUid(uid)) return; (draftOf(uid) || []).forEach(b=>b.a.forEach(a=>{       // names the project already uses on this target
    String(a.subj == null ? "" : a.subj).split(",").forEach(tok=>{ tok = tok.trim();
      if (src == "subj"){ if (tok.indexOf(v + ":") === 0 && tok.slice(v.length + 1) !== "AUDIO") add(tok.slice(v.length + 1)); }
      else if (tok === v && a.p && a.p.Parameter !== undefined && a.p.Parameter !== null) add(a.p.Parameter); }); })); });
  const st = teSendStrips({subj:v}).filter(id=>teSendsOf(id));          // a strip offers only the sends it has
  return st.length ? out.filter(n=>{ const x = n.match(/^Send (\d+)$/i); return !x || frSlotBuses([v], +x[1]).length; }) : out;
}

/* ---- the popup ---- */
let FX = null;
function fixAllOpen(kind, gid){
  FX = {kind:kind, gid:gid == null ? null : String(gid), only:probPageOnly, off:new Set(), mode: kind == "noaction" ? "del" : "", repl:"", pmap:{}};
  if (kind == "ghost" && FX.gid === null){ const G = ghostGroups(FX.only); if (G.length == 1) FX.gid = G[0].id; }
  const box = document.getElementById("mbox"); if (box && box.style) box.style.width = "min(860px,94vw)";
  fxDraw();
  document.getElementById("modal").style.display = "flex";
}
function fxGroups(){ const G = ghostGroups(FX.only); return FX.gid === null ? G : G.filter(g=>g.id === FX.gid); }
function fxList(){                                                        // the rows the popup works on, whatever is ticked
  if (FX.kind == "ghost") return [].concat(...fxGroups().map(g=>g.acts));
  return probEntries(FX.kind).map(([uid, f])=>({key:uid, uid:uid, f:f}));
}
function fxLines(rows){                                                   // the parameter table: one line per old parameter
  const m = new Map();
  rows.forEach(x=>{ if (!x.par) return; const k = x.par.src + "|" + x.par.name.toLowerCase();
    if (!m.has(k)) m.set(k, {k:k, name:x.par.name, src:x.par.src, n:0, olds:[]}); m.get(k).n++; const old = x.old || (x.tok ? fxBase(x.tok) : ""); if (old) m.get(k).olds.push(old); });
  return [...m.values()];
}
function fxLineVal(L){
  const m = teSendOf(L.name);   // a send whose old bus is not known (the strip is gone) is never matched by its slot number: pick it
  if (m && !FX.pmap[L.k] && teSendStrips({subj:FX.repl}).some(id=>teSendsOf(id)) && !teSendBusOf(teSendStrips({subj:(L.olds || []).join(",")}), m.n)) return "";
  return frMatchParam(L.name, fxKnownParams(FX.repl, L.src), FX.pmap[L.k], L.olds, FX.repl);
}
function fxPlan(){                                                        // {rows (ticked), ok, why, target, val(row)}
  const rows = fxList().filter(x=>!FX.off.has(x.key)), P = {rows:rows, ok:false, why:""};
  const no = w=>{ P.why = w; return P; };
  if (!FX.mode) return no("Pick what to do.");
  if (!rows.length) return no("Tick at least one row.");
  if (FX.mode == "replace"){
    const T = fxTarget(FX.repl); if (!T) return no("Pick a new target.");
    P.target = T;
    for (const x of rows){
      const al = fxAllowedKinds(x.a);
      if (al && !T.kinds.some(k=>al.indexOf(k) >= 0)) return no('"' + teNoNum(aName(x.a)) + '" cannot point at ' + T.label + ".");
      if (x.total > 1 && x.a.act != "Send MIDI" && !/^#\d+$/.test(FX.repl)) return no('"' + teNoNum(aName(x.a)) + '" has a list of targets: pick a single clip or item.');
    }
    const lines = fxLines(rows), vals = {};
    for (const L of lines){ vals[L.k] = fxLineVal(L); if (!vals[L.k]) return no('No parameter of the new target matches "' + fxParamWord(L.name, L.olds) + '": pick one in the table.'); }
    P.val = x=>x.par ? vals[x.par.src + "|" + x.par.name.toLowerCase()] : "";
  }
  P.ok = true; return P;
}
function fxNewSubj(x, a, v){                                              // the action's target with the dead one replaced (v = the matched parameter)
  const out = [];
  teTargets(a.subj).filter(t=>t.id).forEach(T=>{
    const t = T.raw.trim();
    let n = t;
    if (T.id === x.id){
      n = FX.repl;
      if (x.par && x.par.src == "subj") n += ":" + v;
      else if (/:AUDIO$/.test(t) && /^Group #/.test(n)) n += ":AUDIO";
    }
    if (out.indexOf(n) < 0) out.push(n); });
  return out.join(",");
}
function fxApplyGhost(P){
  const per = {}; P.rows.forEach(x=>{ (per[x.uid] = per[x.uid] || []).push(x); });
  let nGone = 0;
  commit(()=>{ E.drafts = E.drafts || {};
    Object.keys(per).forEach(uid=>{ const L = clone(draftOf(uid)), gone = new Set();
      per[uid].forEach(x=>{ const a = L[x.bi].a[x.ai]; if (gone.has(a)) return;
        if (FX.mode == "remove"){ if (!ghostStrip(a, [x.id])) gone.add(a); return; }
        const v = P.val(x); if (v === FR_DEL){ gone.add(a); return; }
        const was = teSendWas(a);
        a.subj = fxNewSubj(x, a, v);
        if (!(x.par && x.par.src == "p")) teSendFollow(a, was);          // one of several targets: the send stays on the others' bus
        else if (v.toLowerCase() != x.par.name.toLowerCase()) a.p = Object.assign({}, a.p, {Parameter:v}); });
      nGone += gone.size;
      L.forEach(b=>{ b.a = b.a.filter(a=>!gone.has(a)); });
      E.drafts[uid] = L.filter(b=>b.a.length); }); });
  const nW = Object.keys(per).length;
  toast(FX.mode == "remove" ? "Removed the deleted target from " + P.rows.length + " action(s)" : "Replaced the target of " + P.rows.length + " action(s)",
    nW + " widget(s)" + (nGone ? ", " + nGone + " action(s) removed" : "") + ". Saved as drafts. Ctrl+Z = undo");
}
function fxApply(){
  const P = fxPlan(); if (!P.ok) return;
  const uids = P.rows.map(x=>x.uid), mode = FX.mode;
  if (FX.kind == "ghost") fxApplyGhost(P);
  else if (mode == "fbon") feedbackOn(uids);
  else if (mode == "tog") makeToggle(uids);
  else if (mode == "del") deleteWidgets(uids);
  closeModal();
}
function fxNewText(x, P){                                                 // "old → new" of one row
  if (FX.kind == "ghost"){
    const old = "deleted object" + (x.par ? " · " + fxParamWord(x.par.name, [fxBase(x.tok)]) : "") + (x.total > 1 ? " (one of " + x.total + " targets)" : "");
    if (FX.mode == "remove") return [old, x.total > 1 ? "taken out of the list" : "action removed"];
    const T = fxTarget(FX.repl); if (FX.mode != "replace" || !T) return [old, ""];
    if (!x.par) return [old, T.label];
    const v = fxLineVal({k:x.par.src + "|" + x.par.name.toLowerCase(), name:x.par.name, src:x.par.src});
    return [old, v === FR_DEL ? "action removed" : T.label + " · " + (v ? fxParamWord(v, [FX.repl]) : "?")];
  }
  const it = itemByUid(x.uid);
  if (FX.kind == "noaction"){ const n = (it.midi || []).length;
    return [(KINDNAME[it.kind] || it.kind) + (n ? " · " + n + " controller mapping(s)" : ""), FX.mode == "del" ? (n ? "deleted, with its mapping(s)" : "deleted") : ""]; }
  const L = draftOf(x.uid), names = L.filter(b=>x.f.gs.indexOf(b.g) >= 0).map(b=>gLabel(it, b.g) + ": " + b.a.filter(a=>isMuteSolo(a) && !DYN.test(a.subj || "")).map(a=>teNoNum(aName(a))).join(", "));
  const old = names.join(" · ") + " · feedback off";
  if (FX.mode == "fbon") return [old, "feedback on"];
  if (FX.mode == "tog") return [old, "Toggle: " + names.map(n=>n.slice(n.indexOf(": ") + 2)).join(", ") + " · feedback on"];
  return [old, ""];
}
function fxDraw(){
  const rows = fxList(), P = fxPlan(), G = FX.kind == "ghost" ? fxGroups() : [], one = FX.kind == "ghost" && FX.gid !== null && G.length;
  const radio = (v, text, off, why)=>'<label style="' + (off ? "opacity:.45" : "") + '" title="' + esc(why || "") + '"><input type="radio" name="fxmode" value="' + v + '"' + (FX.mode == v ? " checked" : "") + (off ? " disabled" : "") + '> ' + text + '</label>';
  const title = "Fix all · " + FKNAME[FX.kind] + (one ? " · " + G[0].title : "");
  let h = "<h2>" + esc(title) + "</h2><div class='hint'>" + (one ? esc(G[0].summary) + " · " : "") + rows.length + (FX.kind == "ghost" ? " action(s) on " + new Set(rows.map(x=>x.uid)).size : "") + " widget(s)" + (FX.only ? " · only " + esc(pageName(cur)) : "") + "</div>"
    + '<div class="k">What to do</div><div class="row" style="justify-content:flex-start;gap:14px;flex-wrap:wrap">';
  if (FX.kind == "ghost") h += radio("replace", "Replace with…", !one, one ? "" : "Replace works on one deleted object at a time") + radio("remove", "Remove");
  else if (FX.kind == "nostate") h += radio("fbon", "Turn feedback on") + radio("tog", "Make it a Toggle");
  else h += radio("del", "Delete these widgets");
  h += "</div>";
  if (FX.kind == "ghost" && !one) h += "<div class='hint'>To replace a target, use the Fix all of that deleted object.</div>";
  if (FX.mode == "remove") h += "<div class='hint'>Removes the actions; the widgets stay. In a list of targets only the deleted one is taken out.</div>";
  if (FX.mode == "replace"){
    const fit = fxFitFn(P.rows);
    h += frPickerHTML("fxto", "targets", {any:false, cur:FX.repl, extra:fxExtraTargets(), fit:v=>v === FX.repl || fit(v)});
    const lines = fxLines(P.rows);
    if (lines.length && FX.repl) h += frParamTableHTML(lines, {known:L=>fxKnownParams(FX.repl, L.src), val:fxLineVal, label:(n, L, isNew)=>fxParamWord(n, isNew ? [FX.repl] : L.olds), skip:false});
  }
  h += '<div class="row" style="justify-content:flex-start;gap:6px;margin-top:8px"><button type="button" class="tb tbs" id="fxsa">Select all</button><button type="button" class="tb tbs" id="fxsn">Select none</button><span style="color:var(--dim)">' + P.rows.length + " ticked</span></div>"
    + '<div style="max-height:34vh;overflow:auto;border:1px solid #2a2a33;border-radius:6px"><table style="width:100%;border-collapse:collapse;font-size:11px">';
  const td = (x, st)=>'<td style="padding:3px' + (st || "") + '">' + x + '</td>';
  let last = null;
  rows.forEach((x, i)=>{ const it = itemByUid(x.uid), t = fxNewText(x, P);
    if (FX.kind == "ghost" && !one && x.id !== last){ last = x.id; const g = G.find(y=>y.id === x.id); h += '<tr><td colspan="5" style="padding:6px 3px 2px"><b>' + esc(g.title) + "</b> <span style='color:var(--dim)'>" + esc(g.summary) + "</span></td></tr>"; }
    h += '<tr style="border-bottom:1px solid #1c1c22"><td style="padding:3px"><input type="checkbox" data-fxr="' + i + '"' + (FX.off.has(x.key) ? "" : " checked") + "></td>"
      + td(esc(frLab(it) || KINDNAME[it.kind] || it.kind)) + td(esc(pageName(it.page))) + (FX.kind == "ghost" ? td(esc(gLabel(it, x.g) + " · " + teNoNum(aName(x.a)))) : "")
      + td(esc(t[0]) + (t[1] && !FX.off.has(x.key) ? ' <span style="color:#9cf">→ ' + esc(t[1]) + "</span>" : "")) + "</tr>"; });
  h += "</table></div>";
  if (!P.ok) h += '<div class="warn">' + esc(P.why) + "</div>";
  h += '<div class="row"><button class="tb" id="fxno">Cancel</button><button class="tb primary" id="fxgo"' + (P.ok ? "" : " disabled") + ">Apply</button></div>";
  const box = document.getElementById("mbox"), keep = box.scrollTop; box.innerHTML = h; box.scrollTop = keep;
  const $ = id=>document.getElementById(id);
  box.querySelectorAll("[name=fxmode]").forEach(r=>r.onchange = ()=>{ FX.mode = r.value; fxDraw(); });
  const to = $("fxto"); if (to && FX.mode == "replace"){ to.value = FX.repl; to.onchange = ()=>{ FX.repl = to.value; FX.pmap = {}; fxDraw(); }; }
  box.querySelectorAll("[data-frl]").forEach(c=>c.onchange = ()=>{ FX.pmap[c.dataset.frl] = c.value; fxDraw(); });
  box.querySelectorAll("[data-fxr]").forEach(c=>c.onchange = ()=>{ const x = rows[+c.dataset.fxr]; if (c.checked) FX.off.delete(x.key); else FX.off.add(x.key); fxDraw(); });
  $("fxsa").onclick = ()=>{ FX.off.clear(); fxDraw(); };
  $("fxsn").onclick = ()=>{ rows.forEach(x=>FX.off.add(x.key)); fxDraw(); };
  $("fxno").onclick = closeModal;
  $("fxgo").onclick = fxApply;
}
