/* Action options in words (2026-12-14): the fields of an open action card, and the send / direction words of the folded line.
   Everything is read from and written to a.p (a.x for the value range), the parameters Loopy itself stores.
   Where the words come from:
     Action 1-5      set / nudge / toggle / save / restore; nothing stored = the control's own value is used (all Value / X / Y gestures)
     Type 0-3        0 (or nothing) toggle, 1 = the second word, 2 = the third, 3 = follows the button. Mute actions, measured on the iPad:
                     1 = UNMUTE, 2 = MUTE. 3, for every kind of action, only with the gestures of TE_FOLLOW (kept and marked when stored with another one).
                     For the other kinds the codes were read from how real projects use them. A code that no project has shown yet
                     for that kind of action is marked "likely".
     Send N          slot N in the send list of the action's target (source, bus, colour); also stored as "Send N#<id of the send>"
     Mute on buses and audio sources: 1 = MUTE, 2 = unmute (the other way round than clips and colors)
   A field whose place in the file is not known is never offered for editing; it is named in one line below the fields. */
const TE_FOLLOW = ["Toggle", "Hold"];   // the gestures with an on and an off ("Hold" in the file = Press/Release in Loopy): "... on/off" (code 3) is offered for these only
const TE_DIR = { // catalog values[1] -> [verb for the folded line per code, codes seen in real projects]
  unmute: {w: ["Toggle mute", "Unmute", "Mute", "Mute on/off"], seen: [0, 1, 2, 3]},   // measured on the iPad: 1 = UNMUTE, 2 = MUTE (the catalog lists the codes in this order)
  mute:   {w: ["Toggle mute", "Mute", "Unmute", "Mute on/off"], seen: [0, 1, 2, 3]},   // buses and audio sources
  solo:   {w: ["Toggle solo", "Solo", "Unsolo", "Solo on/off"], seen: [0]},
  play:   {w: ["Toggle play/stop", "Play", "Stop", "Play/stop"], seen: [0, 1, 2, 3]},
  record: {w: ["Toggle record", "Record", "Stop recording", "Record on/off"], seen: [0, 1]},
  enable: {w: ["Toggle on/off", "Switch on", "Switch off", "On/off"], seen: [0, 3]}
};
const teFollowWord = vals => (TE_DIR[vals[1]] || {w:[]}).w[3] || "On/off";   // code 3 = on / off with the button: the one name every place shows
function teOptPs(r){ return ((r && r.parameters) || []).filter(q => q.type != "target" && !/^Target$/i.test(q.name)); }
function teDirOf(a, r){ // {key, vals, d, code} when the action has a direction stored as "Type", else null
  const q = teOptPs(r).find(x => /^Type or Action/.test(x.file_key || "") && x.values && x.values.length == 3); if (!q) return null;
  const p = a.p || {}, c = ((typeof ACT != "undefined" && ACT.catalog) || {})[a.act], d = TE_DIR[q.values[1]] || null;
  const key = "Type" in p || !("Action" in p) ? "Type" : "Action";
  return {key, vals: q.values, d, code: key && typeof p[key] == "number" ? p[key] : null, q};
}
/* v0.19 build G (TE-98): the names of the "Type" codes, per action. Every action whose catalog entry has a "Type or Action" parameter has its own three words
   (catalog values: Mute toggle / unmute / mute, Solo toggle / solo / unsolo, Play/Stop toggle / play / stop, Record, Enable/Disable Effect, the Open ... interface
   actions, Toggle Metronome ...); code 0 = the first word (also when nothing is stored), 1 = the second, 2 = the third, 3 = follows the button.
   Codes outside 0-3 and actions without such a parameter in the catalog keep their number. The stored numbers are never changed by showing names. */
function teTypeWords(x){ return x && x.vals && x.vals.length == 3 ? [x.vals[0], x.vals[1], x.vals[2], teFollowWord(x.vals)] : null; }
function teTypeRaw(a, k, v){ // the raw-values row for the key k of action a: a select with the names, or "" when k holds no named code (the row keeps its number box)
  if (k != "Type" && k != "Action") return "";
  const r = typeof resolveR == "function" ? resolveR(a) : null, x = r ? teDirOf(a, r) : null, w = teTypeWords(x);
  if (!w || x.key != k || typeof v != "number" || v < 0 || v > 3 || Math.floor(v) !== v) return "";
  return `<select data-k="${esc(k)}" data-ty="n">${w.map((n, i) => `<option value="${i}"${i === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
}
const teFollows = g => g == null || TE_FOLLOW.indexOf(String(g).split("#")[0]) >= 0;
function teOnOffBad(a, g){ // the word ("Mute on/off") of an action that follows the button on a gesture without an on and an off, else ""
  if (teFollows(g)) return "";
  const r = resolveR(a), x = r ? teDirOf(a, r) : null;
  return x && x.code === 3 && x.vals && x.vals.length == 3 ? teTypeWords(x)[3] : "";
}
/* Problems tab: those actions of the project are listed (no automatic fix). Added to the flags of the page, once per computed map */
(function(){
  if (typeof allFlags != "function") return;
  const _all = allFlags;
  allFlags = function(){
    const map = _all();
    if (!map.teOnOffDone){
      Object.defineProperty(map, "teOnOffDone", {value:true});
      D.pages.forEach((p, i)=>itemsOf(i).forEach(it=>{
        const list = [];
        draftOf(it.uid).forEach(b=>b.a.forEach(a=>{ const w = teOnOffBad(a, b.g); if (w) list.push({g:b.g, word:w, act:a.act}); }));
        if (!list.length) return;
        (map[it.uid] = map[it.uid] || []).push({k:"onoff", list});
        map[it.uid].sort((x, y)=>FK.indexOf(x.k) - FK.indexOf(y.k));
      }));
    }
    return map;
  };
})();
function teDirWord(x){ // the folded line's verb ("Unmute"), or "" when the action keeps Loopy's own name
  if (!x || !x.d) return "";
  return x.d.w[x.code == null ? 0 : x.code] || "";
}

/* ---- sends by name ---- */
function teSendStrips(a){ // ids of the strips (source / bus / colour) an action works on
  return String(a.subj || "").split(",").map(s => (s.match(/^(?:Next Empty Track In Group )?(?:Group )?#(\w+)/) || [])[1]).filter(Boolean)
    .map(id => teClipColour(id) || id);   // a clip sends through its color
}
function teClipColour(id){ // the Color a clip has now (edits, and a deleted Color whose clips move), "" = not a clip
  if (typeof itemByUid != "function" || typeof trackGid != "function") return "";   // a harness without widgets
  const it = itemByUid(String(id)); if (!it || it.kind != "track") return "";
  let g = String(trackGid(it) || "");
  const d = (E.deletedGroups || []).find(x => x && x.mode == "move" && String(x.id) == g);
  return d ? String(d.to) : g;
}
function teSendsOf(id){ try { const o = mo(id); return o && o.sends ? o.sends : null; } catch (e) { return null; } }
function teSendOf(v){ // a stored send "Send N" / "Send N#<id>" -> {n: the slot, id: "" or the send's id}, else null
  const m = String(v == null ? "" : v).match(/^Send (\d+)(?:#(\d+))?$/); return m ? {n:+m[1], id:m[2] || ""} : null;
}
/* ---- TE-197: a send stays on its bus when the strip of its action changes (strips have their sends in different orders) ---- */
function teSendBusOf(strips, n){ // the one bus slot n sends to on these strips; "" = not known, or it differs between them
  const out = new Set(); strips.forEach(id => { const s = teSendsOf(id); if (s) out.add(s[n - 1] && mo(s[n - 1]) ? frSendBus(s[n - 1]) : ""); });
  return out.size == 1 ? [...out][0] : "";
}
function teSendSlot(strips, bus){ // the slot that sends to `bus` on every one of these strips; 0 = one has no such send, or the slots differ
  let n = 0;
  for (const id of strips){ const i = (teSendsOf(id) || []).findIndex(s => s && mo(s) && frSendBus(s) == bus); if (i < 0 || (n && n != i + 1)) return 0; n = i + 1; }
  return n;
}
function teSendMove(par, from, to){ // the send `par` of the strips `from` on the strips `to`: the one to the same bus, "" = none there
  const m = teSendOf(par); if (!m) return par;
  if (to.every(id => from.indexOf(id) >= 0)) return par;
  const bus = teSendBusOf(from, m.n); if (!bus) return par;   // the bus is not known: nothing to follow
  const n = teSendSlot(to, bus);
  return n ? "Send " + n : "";
}
/* TE-198 / TE-199: an action whose strips changed without its target being picked (pasted elsewhere, its clip got another Color):
   the send in the Parameter, or behind the target ("#12:Send 1"), goes to the same bus. from(id) / to(id) = the strip of a target before and after. */
function teSendKeep(a, from, to){ // -> true when something was changed
  if (a.act == "Send MIDI") return false;
  let ch = false;
  const par = a.p && a.p.Parameter;
  if (teSendOf(par)){
    const v = teSendMove(par, from, to);
    if (v !== par){ a.p = Object.assign({}, a.p, {Parameter: v}); ch = true; }
  }
  const T = teTargets(a.subj);
  if (T.some(t => t.id && teSendOf(t.par.slice(1)))){
    const s = T.map(t => { const p = t.par.slice(1); if (!t.id || !teSendOf(p)) return t.raw;
      const v = teSendMove(p, from, to); if (v !== p) ch = true; return t.pre + t.id + ":" + v; }).join(",");
    if (ch) a.subj = s;
  }
  return ch;
}
function teSendPasted(a, fromGid, uid){ // a copied action about "This clip", put on another clip: its send keeps the bus (rule B)
  if (a.subj !== "Gesture Target" || mxSendRule != "B") return a;
  const to = teClipColour(uid);
  if (fromGid && to && fromGid !== to) teSendKeep(a, [String(fromGid)], [to]);
  return a;
}
const teClipUids = () => Object.keys(BYUID).concat((E.added || []).map(a => a.uid));
function teClipColours(){ const m = {}; teClipUids().forEach(u => { const g = teClipColour(u); if (g) m[u] = g; }); return m; }
/* inside one commit, after the change: sends of the actions on and aimed at a clip that got another Color keep their bus.
   `S` = the edits before; an action list the change itself rewrote is left as it is. */
function teSendRecolour(was, S){
  const now = teClipColours(), changed = {};
  Object.keys(now).forEach(u => { if (was[u] && was[u] !== now[u]) changed[u] = was[u]; });
  if (!Object.keys(changed).length) return;
  const fix = (L, uid) => { let ch = false; L.forEach(b => b.a.forEach(a => {
    const ids = a.subj === "Gesture Target" ? (now[uid] ? [String(uid)] : []) : teTargetIds(a.subj);
    if (!ids.some(id => changed[id])) return;
    const from = ids.map(id => changed[id] || teClipColour(id) || id), to = ids.map(id => teClipColour(id) || id);
    if (teSendKeep(a, from, to)) ch = true;
  })); return ch; };
  const asBefore = (k, u) => JSON.stringify((S[k] || {})[u]) === JSON.stringify((E[k] || {})[u]);
  teClipUids().forEach(uid => {
    if (asBefore("actions", uid)){ const L = clone(actsOf(uid)); if (fix(L, uid)){ E.actions = E.actions || {}; E.actions[uid] = L; } }
    if (E.drafts && E.drafts[uid] && asBefore("drafts", uid)){ const L = clone(E.drafts[uid]); if (fix(L, uid)) E.drafts[uid] = L; }
  });
}
{ const plain = commit;
  commit = function(fn){
    return plain(() => {
      const was = teClipColours(); fn();
      if (undoS.length) teSendRecolour(was, JSON.parse(undoS[undoS.length - 1]));
    });
  }; }
function teSendTo(was, par, now){ // the send `par` of the targets `was` after they became `now`: the send to the same bus there, "" = none (pick again)
  const m = teSendOf(par); if (!m) return par;
  const a = teSendStrips({subj: was}), b = teSendStrips({subj: now});
  if (b.every(id => a.indexOf(id) >= 0)) return par;   // no strip is new: the same ones, fewer, or a target without a fixed strip
  const bus = teSendBusOf(a, m.n), n = bus ? teSendSlot(b, bus) : 0;
  return n ? "Send " + n : "";
}
const teSendWas = a => ({subj: a.subj, par: a.p ? a.p.Parameter : undefined});   // taken before the target of an action is changed
function teSendFollow(a, was){ // after it: the send in the Parameter follows. A Parameter that was changed itself stays.
  if (a.act == "Send MIDI" || !a.p || !teSendOf(was.par) || a.p.Parameter !== was.par) return a;
  const v = teSendTo(was.subj, was.par, a.subj); if (v !== was.par) a.p = Object.assign({}, a.p, {Parameter: v});
  return a;
}
function teSetSubj(a, subj){ const was = teSendWas(a); a.subj = subj; return teSendFollow(a, was); }

/* ---- parameter names (lib/loopy_known.json "params": by the plugin's own identity, never by its display name) ---- */
const teOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const teObjId = t => (String(t).match(/^(?:Group )?#?(\w+)/) || [])[1];
let teUserCache = {src: null, by: {}};
function teUserPars(comp){ // what was saved in the Plugins window for a plugin: {ids: [...], names: {id: typed name}}, or null; capitals of the plugin ignored
  const src = (window.LP_PLUGINS || {}).params; if (!src || !comp) return null;
  const norm = s => String(s).toLowerCase().replace(/^(audiounit\.|built-in )/, "");
  if (teUserCache.src !== src){ teUserCache = {src, by: {}};
    Object.keys(src).forEach(pid => { const u = teUserCache.by[norm(pid.slice(pid.indexOf("|") + 1))] ||= {ids: [], names: {}};
      src[pid].forEach(p => { if (u.ids.indexOf(p.file) < 0) u.ids.push(p.file); if (p.name) u.names[p.file] = p.name; }); }); }
  return teUserCache.by[norm(comp)] || null;
}
function teParKnown(id){ // {parameter id: name} of the plugin an object is (an id, or {comp} for one not in the project), or null; typed names win
  const o = id && typeof id == "object" ? id : id && typeof mo == "function" ? mo(id) : null; if (!o || !o.comp) return null;
  const ship = ((typeof KNOWN != "undefined" && KNOWN.params) || {})[String(o.comp).replace(/^AudioUnit\./, "")] || null, mine = teUserPars(o.comp);
  return mine && Object.keys(mine.names).length ? Object.assign({}, ship, mine.names) : ship;
}
function teParName(ids, p){ // ids = an object, a target text or a list of them -> the parameter's name, "" when it is not known
  const list = Array.isArray(ids) ? ids : typeof ids == "string" ? ids.split(",") : [];
  for (const t of list){ const m = teParKnown(teObjId(t)); if (m && teOwn(m, String(p))) return m[String(p)]; }
  return "";
}
function teParId(obj, text){ // what was typed into a parameter box -> the stored parameter id
  const m = teParKnown(teObjId(obj)); if (!m || teOwn(m, text)) return text;
  const k = Object.keys(m).find(k => m[k].toLowerCase() == String(text).trim().toLowerCase()); return k === undefined ? text : k;
}
function teSendNames(a, n){ // the different names slot N has on the target strips; [] = no strip has that slot or the target is open
  const out = [];
  teSendStrips(a).forEach(id => { const s = teSendsOf(id), sd = s && s[n - 1]; if (!sd) return;
    let nm = ""; try { nm = sendLabel(sd); } catch (e) {} if (nm && out.indexOf(nm) < 0) out.push(nm); });
  return out;
}
function teParamName(a, v){ // "Send 9" -> "Send → MON F"; every other parameter keeps its name
  const m = teSendOf(v); if (!m) return String(v);
  const nm = teSendNames(a, m.n);
  if (nm.length) return "Send → " + nm.slice(0, 3).join(" / ") + (nm.length > 3 ? " +" + (nm.length - 3) : "");
  return "Send " + m.n + (teSendStrips(a).some(id => teSendsOf(id)) ? " (⚠ this target has no send " + m.n + ")" : "");
}

/* ---- volume / gain in dB (−60 … +24; −60 or lower is silent, stored as −Infinity: null in the page) and balance as L100 … C … R100 ----
   "Change by" of a volume is a plain step in dB. Sends, plugin parameters and a control's range are not touched. */
const TE_DB_ACTS = ["Track Parameter", "Group Parameter", "Audio Source Parameter", "Audio Bus Parameter"];
function teValKind(a){ // the value of an action: "db" | "bal" | "n" (anything else)
  const p = a.p || {}, v = p.Parameter;
  const own = a.act == "Master Volume" || a.act == "Adjust Metronome Volume", named = TE_DB_ACTS.indexOf(a.act) >= 0;
  if (named && v === "Balance") return "bal";
  return (own || (named && [undefined, "Volume", "Gain", "Input Gain"].indexOf(v) >= 0)) && p.Action !== 2 ? "db" : "n";
}
function teDbText(v){ return v === null || v <= -60 ? "−∞" : String(Math.round(v * 100) / 100); }
function teDbParse(s){ // -> number, null = silent, undefined = not a value
  s = String(s).trim().replace(/−/g, "-").replace(",", ".");
  if (/^-\s*(inf(inity)?|∞)$/i.test(s)) return null;
  const v = s === "" ? NaN : Number(s);
  return !isFinite(v) ? undefined : v <= -60 ? null : Math.min(24, v);
}
function teBalText(v){ return !v || Math.abs(v) < 0.005 ? "C" : (v < 0 ? "L" : "R") + Math.round(Math.abs(v) * 100); }
function teBalParse(s){ // "L40" / "C" / "R100" (or -100 … 100) -> -1 … 1
  s = String(s).trim().replace(/−/g, "-").replace(",", ".");
  if (/^c$/i.test(s)) return 0;
  const m = s.match(/^([lr])\s*(\d+(\.\d+)?)$/i), v = m ? (m[1].toLowerCase() == "l" ? -1 : 1) * +m[2] : s === "" ? NaN : Number(s);
  return isFinite(v) ? Math.max(-100, Math.min(100, v)) / 100 || 0 : undefined;
}
const TE_VAL = {db: {text: teDbText, parse: teDbParse}, bal: {text: teBalText, parse: teBalParse}};

/* ---- every dB field: the type-in box with its range, and a slider below it (TE-166) ----
   The box stays the control the page reads and writes. The slider only fills the box: live while dragging, and on release it fires the box's own
   "change", so one drag is one change (one undo step) and nothing is rebuilt in between. An empty box stays empty until something is typed or the
   slider is moved. */
const TE_DB_MIN = -60, TE_DB_MAX = 24, TE_DB_SNAP = 1.5;
function teDbField(input){ // input = the markup of the type-in box
  const m = input.match(/\svalue="([^"]*)"/), v = m && m[1] !== "" ? teDbParse(m[1]) : undefined;
  return `<span class="dbf"><span class="dbb">${input}<i>−60 … +24 dB</i></span><span class="dbs${v === undefined ? " empty" : ""}"><b></b>`
    + `<input type="range" min="${TE_DB_MIN}" max="${TE_DB_MAX}" step="0.1" value="${v === undefined || v === null ? TE_DB_MIN : v}"></span></span>`;
}
const teDbSnap = v => Math.abs(v) <= TE_DB_SNAP ? 0 : v;   // easy to land on the 0 dB line
function teDbParts(el){ const f = el && el.closest && el.closest(".dbf"); return f ? {box: f.querySelector(".dbb input"), bar: f.querySelector(".dbs"), range: f.querySelector(".dbs input")} : null; }
function teDbShow(p){ // the slider follows its box
  const v = p.box.value === "" ? undefined : teDbParse(p.box.value);
  p.bar.classList.toggle("empty", v === undefined);
  p.range.value = String(v === undefined || v === null ? TE_DB_MIN : v);
}
function teDbSlide(p){ const v = teDbSnap(Number(p.range.value)); p.range.value = String(v); p.box.value = teDbText(v); p.bar.classList.remove("empty"); }
function teDbSet(p, text){ if (p.box.value === text) return; p.box.value = text; teDbShow(p); p.box.dispatchEvent(new Event("change", {bubbles: true})); }
(function(){
  if (typeof document != "object" || !document.addEventListener) return;
  const slider = t => t && t.type === "range" && t.closest && !!t.closest(".dbs");
  document.addEventListener("input", e => { const p = teDbParts(e.target); if (!p) return; if (slider(e.target)){ e.stopPropagation(); teDbSlide(p); } else teDbShow(p); }, true);
  document.addEventListener("change", e => {
    const p = teDbParts(e.target); if (!p) return;
    if (slider(e.target)){ e.stopPropagation(); teDbSlide(p); p.box.dispatchEvent(new Event("change", {bubbles: true})); return; }
    const v = teDbParse(p.box.value); if (v !== undefined) p.box.value = teDbText(v);   // above +24 becomes 24, -inf is shown as −∞
    teDbShow(p);
  }, true);
  document.addEventListener("contextmenu", e => {
    if (!slider(e.target)) return;
    const p = teDbParts(e.target); e.stopPropagation();
    mxMenu(e, "", [["Reset to 0 dB", () => teDbSet(p, "0")]]);
  }, true);
  if (typeof MutationObserver === "function" && document.body)   // a box filled after it was drawn (several widgets, "mixed")
    new MutationObserver(() => document.querySelectorAll(".dbf").forEach(f => { const p = teDbParts(f); if (document.activeElement !== p.range) teDbShow(p); }))
      .observe(document.body, {childList: true, subtree: true});
})();

/* ---- v0.22.003 (TE-190): options with a stored form of their own. q.ui (actions_catalog.json) says which control; a key that starts with "@" is
   written by teUiWrite. The field names are Loopy's; nothing is written until the user changes a control. ---- */
const TE_STORED_ONLY = ["Slot", "MonitorThrough", "Takeover"];   // Loopy has no such option: never offered or shown, the stored value stays
const TE_CONT = /^(Value|X-Value|Y-Value|Stepped Value)(#|$)/;   // gestures that hand a running value to the action
const TE_QLABEL = {"Play Quantization": "Loop Play Quantization", "Stop Quantization": "Loop Stop Quantization", "One Shot Quantization": "One-Shot Quantization"};
const TE_UNITS = [['"beats"', "beats"], ['"bars"', "bars"]];
const teBpb = () => ((typeof ACT != "undefined" && ACT.targets) || {}).beatsPerBar || 4;
const teNum6 = v => Math.round(v * 1e6) / 1e6;
function teLen(v, inBars){ // a stored length -> {n, unit} as shown: whole bars as bars. inBars = the file counts bars (Load Project)
  const beats = inBars ? v * teBpb() : v, whole = beats > 0 && teNum6(beats / teBpb()) % 1 === 0;
  return whole ? {n: inBars ? v : beats / teBpb(), unit: "bars"} : {n: beats, unit: "beats"};
}
const teLenStore = (n, unit, inBars) => inBars ? (unit == "bars" ? n : n / teBpb()) : (unit == "bars" ? n * teBpb() : n);
function teRange(a, key){ const v = (a.x || {})[key]; return Array.isArray(v) && v.length == 2 ? v : null; }
function teUiField(a, q, g, adj, add, named, unknown){
  const u = q.ui, p = a.p || {};
  if (u.only && u.only.in.indexOf(p[u.only.key] === undefined ? null : p[u.only.key]) < 0) return;
  const tip = q.desc || q.name, label = u.label || q.name;
  if (u.ui == "ipad"){ unknown.push(u.say || q.name); return; }
  if (u.ui == "def"){   // on / off with a default: only the other state is stored
    const cur = p[u.key];
    if (cur !== undefined && typeof cur != "boolean"){ unknown.push(q.name); return; }
    named(u.key, true);
    add(label, tip, {k:"bool", key:"@def|" + u.key + "|" + (u.on ? 1 : 0), raw:u.key, cur:cur === undefined ? !!u.on : cur}); return; }
  if (u.ui == "template"){   // only paths this project already uses, by file name
    const cur = p[u.key], paths = teTemplates(cur);
    if (!paths.length){ unknown.push(q.name); return; }
    named(u.key, typeof cur == "string");
    add(label, tip, teSel(u.key, [["", "(nothing stored)"]].concat(paths.map(v => [JSON.stringify(v), v.split("/").pop()])), cur)); return; }
  if (u.ui == "codes"){
    const cur = p[u.key] === undefined ? u.def_ : p[u.key], o = u.codes.map(([v, w]) => [v === null ? "" : JSON.stringify(v), w]);
    if (a.act == "MIDI Destination Toggle" && u.key == "Type" && (cur === 3 || (g != null && teFollows(g)))) o.push(["3", "On/off"]);
    named(u.key, o.some(z => z[0] === JSON.stringify(cur)));
    add(label, tip, teSel(u.key, o, cur, "", u.def_ !== undefined ? JSON.stringify(u.def_) : undefined)); return; }
  if (u.ui == "bool"){
    const cur = p[u.key];
    if (cur !== undefined && typeof cur != "boolean"){ unknown.push(q.name); return; }
    named(u.key, true);
    add(label, tip, {k:"bool", key:u.key, cur:cur === undefined ? !!u.on : cur}); return; }
  if (u.ui == "sub"){
    const o = p[u.key];
    named(u.key, !!o && typeof o == "object" && Object.keys(o).every(k => k == u.sub));
    add(label, tip, {k:"bool", key:"@sub|" + u.key + "|" + u.sub, raw:u.key, cur:!!(o && o[u.sub] === true)}); return; }
  if (u.ui == "bit"){
    const v = p[u.key]; named(u.key, Number.isInteger(v));
    const set = !!((v || 0) & u.bit);
    add(label, tip, {k:"bool", key:"@bit|" + u.key + "|" + u.bit + "|" + (u.inv ? 1 : 0), raw:u.key, cur:u.inv ? !set : set}); return; }
  if (u.ui == "bitsel"){
    const v = p[u.key]; named(u.key, Number.isInteger(v));
    const o = u.codes.map(([c, w]) => [JSON.stringify(c), w]);
    add(label, tip, Object.assign(teSel("@mask|" + u.key + "|" + u.mask, o, v === undefined ? undefined : v & u.mask, ""), {raw:u.key})); return; }
  if (u.ui == "bits"){
    const v = p[u.key]; named(u.key, Number.isInteger(v));
    u.bits.forEach(([b, w]) => add(w, tip, {k:"bool", key:"@bits|" + u.key + "|" + b, raw:u.key, cur:!!((v || 0) & b)})); return; }
  if (u.ui == "num"){
    const v = p[u.key];
    if (v !== undefined && typeof v != "number"){ unknown.push(q.name); return; }
    named(u.key, true);
    add(label + (u.unit ? " (" + u.unit + ")" : ""), tip, teNumC(u.key, v, "", u.int ? "int" : "n")); return; }
  if (u.ui == "pct"){
    const v = p[u.key];
    if (v !== undefined && typeof v != "number"){ unknown.push(q.name); return; }
    named(u.key, true);
    add(label + " (%)", tip, Object.assign(teNumC("@pct|" + u.key, v === undefined ? undefined : teNum6(v * 100)), {raw:u.key})); return; }
  if (u.ui == "quant"){
    const inBars = !!u.bars, choices = u.choices || ["None", "Master", "Loop", "Custom"], codes = {None: 0, Master: -1, Loop: -2};
    u.keys.forEach(k => {
      const v = p[k], custom = typeof v == "number" && v > 0, lab = u.keys.length > 1 ? TE_QLABEL[k] || k : label;
      const o = [["", u.none || "Default"]].concat(choices.map(c => [c == "Custom" ? '"c"' : String(codes[c]), c]));
      named(k, custom || (typeof v == "number" && choices.some(c => codes[c] === v)));
      const ctl = [Object.assign(teSel("@q|" + k + "|" + (inBars ? 1 : 0), o, custom ? "c" : v, "", '""'), {raw:k})];
      if (custom){ const l = teLen(v, inBars);
        ctl.push(Object.assign(teNumC("@qlen|" + k + "|" + (inBars ? 1 : 0), l.n), {raw:k}), Object.assign(teSel("@qunit|" + k + "|" + (inBars ? 1 : 0), TE_UNITS, l.unit), {raw:k})); }
      add(lab, tip, ...ctl); });
    return; }
  if (u.ui == "len"){
    const v = p[u.key], d = p[u.dur], dk = d && typeof d.value == "number" ? {n: d.value, unit: d.kind == "Bars" ? "bars" : "beats"} : null;
    const l = dk || (typeof v == "number" ? teLen(v) : null);
    named(u.key, typeof v == "number"); named(u.dur, !!dk && (d.kind == "Bars" || d.kind == "Beats"));
    const key = "|" + u.key + "|" + u.dur;
    add(label, tip, Object.assign(teNumC("@ln" + key, l ? l.n : undefined), {raw:u.key}), Object.assign(teSel("@lu" + key, TE_UNITS, l ? l.unit : "bars"), {raw:u.dur})); return; }
  if (u.ui == "src"){
    const cur = p[u.key], o = [["", "(nothing stored)"]].concat((RT.clips || []).map(c => [JSON.stringify("#" + c.id), c.name + " (" + pageName(c.page) + ")"]));
    if (cur !== undefined && !o.some(z => z[0] === JSON.stringify(cur))) o.push([JSON.stringify(cur), teSFixed(String(cur)) || nameOfV3(String(cur))]);
    named(u.key, typeof cur == "string");
    add(label, tip, teSel(u.key, o, cur)); return; }
  if (u.ui == "fade"){
    const i = p["Fade In Units"], o = p["Fade Out Units"], def = (i === undefined || i === 0) && (o === undefined || o === 0);
    if (def){ named("Fade In Units", true); named("Fade Out Units", true); }
    const opts = [['"d"', "Use Default Setting"]]; if (!def) opts.unshift(['"c"', "own length"]);
    add(label, tip, Object.assign(teSel("@fade", opts, def ? "d" : "c"), {raw:["Fade In Units", "Fade Out Units"]})); return; }
  if (u.ui == "range" || u.ui == "crange"){
    const key = u.ui == "range" ? "Value Range" : "Range", v = teRange(a, key);
    if (!v && !(g != null && TE_CONT.test(String(g)) && !adj)) return;   // not stored and no running value to map: the full range
    if (u.ui == "range") add(label, tip, {k:"vr", key:String(u.i), cur:v ? v[u.i] : undefined});
    else add(label + " (%)", tip, Object.assign(teNumC("@cr|" + u.i, v ? teNum6(v[u.i] * 100) : undefined, u.i ? "100" : "0"), {raw:"Range"}));
    return; }
  unknown.push(q.name);
}
function teTemplates(cur){ // the template paths of the project's "Start New Project" actions
  const out = [], put = a => { const v = a && a.p && a.p.Template; if (typeof v == "string" && v && out.indexOf(v) < 0) out.push(v); };
  Object.values(ACT.byObj || {}).forEach(L => L.forEach(b => b.a.forEach(put)));
  (ACT.page || []).forEach(x => put(x.a));
  put({p: {Template: cur}});
  return out.sort();
}
/* delay and quantization belong to every action; they sit next to its parameters (a.x) */
function teTimeFields(a, add){
  const x = a.x || {}, tq = x["Time Quantum Flags"] === 1 && x["Time Quantum"] ? x["Time Quantum"] : null;
  add("Quantization of the action", "", teNumC("@aq", tq ? tq.value : undefined, "none"), teSel("@aqu", TE_UNITS, tq && tq.unit == "Beats" ? "beats" : "bars"));
  if (!tq) add("Delay", "", teNumC("@dl", typeof x.Delay == "number" ? x.Delay : undefined, "none"), teSel("@dlu", [["0", "beats"], ["1", "seconds"]], x["Delay Unit"] === 1 ? 1 : 0));
}
/* a control with an "@" key -> the draft action. -> false when nothing may be written */
function teUiWrite(a, key, f){
  const [kind, k, k2, k3] = key.split("|"), p = a.p = a.p || {};
  const text = String(f.value === undefined ? "" : f.value).trim(), num = text === "" ? NaN : Number(text.replace(",", "."));
  const val = () => { try { return JSON.parse(f.value); } catch (e) { return undefined; } };
  const setX = (patch, drop) => { const x = Object.assign({}, a.x, patch); (drop || []).forEach(n => delete x[n]); a.x = x; return true; };
  if (kind == "@def"){ const on = k2 == "1"; if (!!f.checked === on) delete p[k]; else p[k] = !on; return true; }
  if (kind == "@sub"){ p[k] = Object.assign({}, p[k], {[k2]: !!f.checked}); return true; }
  if (kind == "@bit"){ const on = k3 == "1" ? !f.checked : !!f.checked; p[k] = on ? (p[k] || 0) | +k2 : (p[k] || 0) & ~+k2; return true; }
  if (kind == "@mask"){ const v = val(); if (typeof v != "number") return false; p[k] = ((p[k] || 0) & ~+k2) | v; return true; }
  if (kind == "@bits"){ p[k] = f.checked ? (p[k] || 0) | +k2 : (p[k] || 0) & ~+k2; return true; }
  if (kind == "@pct"){ if (text === ""){ delete p[k]; return true; } if (isNaN(num)) return false; p[k] = teNum6(num / 100); return true; }
  if (kind == "@q"){ const v = f.value === "" ? "" : val(), inBars = k2 == "1";
    if (v === "" ) delete p[k]; else if (v === "c"){ if (!(p[k] > 0)) p[k] = teLenStore(1, "bars", inBars); } else if (typeof v == "number") p[k] = v; else return false;
    return true; }
  if (kind == "@qlen"){ const inBars = k2 == "1"; if (!(num > 0) || !(p[k] > 0)) return false; p[k] = teLenStore(num, teLen(p[k], inBars).unit, inBars); return true; }
  if (kind == "@qunit"){ const inBars = k2 == "1", v = val(); if (!(p[k] > 0) || (v != "bars" && v != "beats")) return false; p[k] = teLenStore(teLen(p[k], inBars).n, v, inBars); return true; }
  if (kind == "@ln" || kind == "@lu"){
    const d = p[k2], cur = d && typeof d.value == "number" ? {n: d.value, unit: d.kind == "Bars" ? "bars" : "beats"} : typeof p[k] == "number" ? teLen(p[k]) : {n: NaN, unit: "bars"};
    if (kind == "@ln" && text === ""){ delete p[k]; delete p[k2]; return true; }
    const n = kind == "@ln" ? num : cur.n, unit = kind == "@lu" ? val() : cur.unit;
    if (!(n >= 0) || (unit != "bars" && unit != "beats")) return false;
    p[k] = teLenStore(n, unit); p[k2] = {kind: unit == "bars" ? "Bars" : "Beats", value: n}; return true; }
  if (kind == "@fade"){ if (val() !== "d") return false; p["Fade In Units"] = 0; p["Fade Out Units"] = 0; return true; }
  if (kind == "@cr"){ const v = (teRange(a, "Range") || [0, 1]).slice(), i = +k;
    if (text !== "" && isNaN(num)) return false; v[i] = text === "" ? i : Math.max(0, Math.min(1, teNum6(num / 100))); return setX({Range: v}); }
  const x = a.x || {}, quant = x["Time Quantum Flags"] === 1 ? x["Time Quantum"] : null;
  if (kind == "@aq" || kind == "@aqu"){
    const unit = kind == "@aqu" ? (val() == "beats" ? "Beats" : "Bars") : quant ? quant.unit : "Bars", n = kind == "@aq" ? num : quant ? quant.value : NaN;
    if (kind == "@aq" && text === "") return quant ? setX({}, ["Time Quantum Flags", "Time Quantum", "Delay", "Delay Unit"]) : false;
    if (!(n > 0)) return false;
    return setX({"Time Quantum Flags": 1, "Time Quantum": {unit: unit, value: n}, Delay: unit == "Bars" ? n * teBpb() : n}, ["Delay Unit"]); }
  if (kind == "@dl"){
    if (text === "") return setX({}, ["Delay", "Delay Unit", "Time Quantum"]);
    if (!(num >= 0)) return false;
    return setX({Delay: num, "Delay Unit": x["Delay Unit"] === 1 ? 1 : 0}, ["Time Quantum"]); }
  if (kind == "@dlu"){ if (typeof x.Delay != "number") return false; return setX({"Delay Unit": val() === 1 ? 1 : 0}, ["Time Quantum"]); }
  return false;
}

/* ---- the fields ---- */
function teOptRow(label, tip, inp){ return `<div class="prow"><span title="${esc(tip || label)}">${esc(label)}</span>${inp}</div>`; }
function teOptSel(key, opts, cur, tip){ // opts = [[json value or "" = nothing stored, label]]; a stored value that is not in the list is kept and shown
  const c = cur === undefined ? "" : JSON.stringify(cur); if (!opts.some(o => o[0] === c)) opts = [[c, c === "" ? "(nothing stored)" : "code " + c]].concat(opts);
  return `<select data-ow="${esc(key)}" data-ot="j"${tip ? ` title="${esc(tip)}"` : ""}>${opts.map(o => `<option value="${esc(o[0])}"${o[0] === c ? " selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;
}
function teOptNum(key, cur, ph, ty){
  if (TE_VAL[ty]){ const has = typeof cur == "number" || cur === null;
    const box = `<input type="text" data-ow="${esc(key)}" data-ot="${ty}" value="${has ? esc(TE_VAL[ty].text(cur)) : ""}" placeholder="${esc(has ? "" : ph || "nothing stored")}">`;
    return ty == "db" ? teDbField(box) : box; }
  return `<input type="number" step="${ty == "int" ? "1" : "any"}" data-ow="${esc(key)}" data-ot="${ty || "n"}" value="${typeof cur == "number" && isFinite(cur) ? cur : ""}" placeholder="${esc(cur === null || cur === -Infinity ? "−∞ (silent)" : ph || "nothing stored")}">`; }
/* one control of a field, as data: k = "sel" | "num" | "bool" | "list" | "vr". The Actions tab draws it with teCtl; Find & replace (type Action) reads the
   same specs, so a new value is entered with the same control. def = the value "nothing stored" stands for. */
const teSel = (key, opts, cur, tip, def)=>({k:"sel", key, opts, cur, tip, def});
const teNumC = (key, cur, ph, ty)=>({k:"num", key, cur, ph, ty:ty || "n"});
function teCtl(c){
  if (c.k == "sel") return teOptSel(c.key, c.opts, c.cur, c.tip);
  if (c.k == "num") return teOptNum(c.key, c.cur, c.ph, c.ty);
  if (c.k == "bool") return `<input type="checkbox" data-ow="${esc(c.key)}" data-ot="b"${c.cur === true ? " checked" : ""}>`;
  if (c.k == "vr") return `<input type="number" step="any" data-ow="${c.key}" data-ot="vr" value="${typeof c.cur == "number" ? c.cur : ""}" placeholder="${+c.key}">`;
  return `<textarea data-ow="${esc(c.key)}" data-ot="list" rows="${Math.min(8, Math.max(2, (c.cur || []).length))}" spellcheck="false">${esc((c.cur || []).join("\n"))}</textarea>`;
}
function teOptFields(a, r, g){ // -> {rows: [html], unknown: [names], known: keys of a.p whose value the fields show by name, specs: [{label, tip, ctl: [controls]}]}
  const p = a.p || {}, x = a.x || {}, rows = [], unknown = [], specs = [], known = new Set();
  const add = (label, tip, ...ctl)=>{ specs.push({label, tip, ctl});
    rows.push(teOptRow(label, tip, ctl.length > 1 ? `<span class="orow">${ctl.map(teCtl).join("")}</span>` : teCtl(ctl[0]))); };
  const named = (k, ok)=>{ if (k in p && ok) known.add(k); };
  TE_STORED_ONLY.forEach(k => named(k, true));
  if (a.act == "Switch Control Profile") named("List", true);   // the card's "Switch off" list
  const adj = teSIsAdjust(r) ? (typeof p.Action == "number" ? p.Action : 0) : null;   // 0 = the control's own value
  teOptPs(r).forEach(q => {
    const fk = String(q.file_key || ""), vals = q.values || [], tip = q.desc || q.name;
    if (r.name == "Send MIDI Message" && q.name == "Message") return;
    if (a.act == "Switch Control Profile" && q.name == "Context") return;   // a code of unknown meaning: listed under the raw values only
    if (q.ui){ teUiField(a, q, g, adj, add, named, unknown); return; }
    if (a.act == "Set Master Length" && q.name == "Value" && p.Mode === 4){ named("Value", true); return; }   // halve: the value belongs to it
    if (/^Type or Action/.test(fk)){ const d = teDirOf(a, r);
      if (!d.key){ unknown.push(q.name + " (" + vals.join(" / ") + "; nothing stored = " + vals[0] + ")"); return; }
      const tw = teTypeWords(d) || vals;
      const f3 = teFollows(g), bad3 = d.code === 3 && !f3;   // follows the button: offered for its gestures; stored with another one = kept and marked
      const o = [["0", tw[0]], ["1", tw[1]], ["2", tw[2]]];
      if (f3 || bad3) o.push(["3", (bad3 ? "⚠ " : "") + tw[3]]);
      named(d.key, [0, 1, 2, 3].indexOf(p[d.key]) >= 0);
      add(q.name, tip, teSel(d.key, o, p[d.key] === undefined ? 0 : p[d.key], bad3 ? "Loopy shows no option ticked for this gesture" : "", "0")); return; }
    if (/^Action \(int: 1=assign/.test(fk)){
      const w = {assign: "Assign", nudge: "Nudge", toggle: "Toggle", save: "Save", restore: "Restore"}, n = ["assign", "nudge", "toggle", "save", "restore"], menu = ["assign", "toggle", "nudge", "save", "restore"];
      named("Action", Number.isInteger(p.Action) && p.Action >= 0 && p.Action <= vals.length);
      add("Action", tip, teSel("Action", [[p.Action === undefined ? "" : "0", "use the control's value"]].concat(menu.filter(v => vals.indexOf(v) >= 0).map(v => [String(n.indexOf(v) + 1), w[v]])), p.Action, "", "0")); return; }
    if (/^Constant/.test(fk)){
      const vk = teValKind(a);
      ["Constant", "Constant Alternate"].forEach(k => named(k, typeof p[k] == "number" || (vk == "db" && p[k] === null)));
      if ([1, 2, 3].indexOf(adj) >= 0 || p.Constant !== undefined) add(adj == 2 ? "Change by" : "Value", tip, Object.assign(teNumC("Constant", p.Constant, adj == 3 ? "nothing stored" : vk == "bal" ? "C (nothing stored)" : "0 (nothing stored)", vk), {def:adj == 1 || adj == 2 ? 0 : undefined}));
      if (p["Constant Alternate"] !== undefined) add("Other value", "The second value of a toggle", teNumC("Constant Alternate", p["Constant Alternate"], "", vk));
      return; }
    if (/^Ramp Duration \+ Ramp Unit/.test(fk)){
      if (adj === 0 && p["Ramp Duration"] === undefined) return;   // the control's own value: no ramp
      named("Ramp Duration", typeof p["Ramp Duration"] == "number"); named("Ramp Unit", p["Ramp Unit"] === 0 || p["Ramp Unit"] === 1);
      add("Ramp", tip, teNumC("Ramp Duration", p["Ramp Duration"], "none"), teSel("Ramp Unit", (p["Ramp Unit"] === undefined ? [["", "–"]] : []).concat([["1", "beats"], ["0", "seconds"]]), p["Ramp Unit"])); return; }
    if (/^Value Range/.test(fk)){ const i = /Max/.test(q.name) ? 1 : 0, vr = x["Value Range"];
      if (Array.isArray(vr) && vr.length == 2) add(q.name, tip, {k:"vr", key:String(i), cur:vr[i]});
      return; }   // no range stored = the full range
    if (/^Parameter/.test(fk)){ const o = [], cur = p.Parameter, m = teSendOf(cur);
      let max = 0; teSendStrips(a).forEach(id => { const s = teSendsOf(id); if (s) max = Math.max(max, s.length); }); if (m) max = Math.max(max, m.n);
      named("Parameter", typeof cur == "string");
      if (cur === undefined) o.push(["", vals[0] + " (nothing stored)"]);
      vals.forEach(v => { if (v != "Send N"){ if (!(cur === undefined && v == vals[0])) o.push([JSON.stringify(v), v]); return; }
        for (let n = 1; n <= max; n++) o.push([JSON.stringify(m && m.n == n ? cur : "Send " + n), teParamName(a, "Send " + n) + (teSendNames(a, n).length ? "  (slot " + n + ")" : "")]); });
      if (typeof cur == "string" && !o.some(z => z[0] === JSON.stringify(cur))) o.unshift([JSON.stringify(cur), cur || "none"]);
      add("Parameter", tip, teSel("Parameter", o, cur, "", JSON.stringify(vals[0]))); return; }
    if (/\(bool\)$/.test(fk) || fk == "Play Once"){ const k = fk.replace(/ \(bool\)$/, "");
      if (vals.length == 2){ named(k, typeof p[k] == "boolean"); add(q.name, tip, teSel(k, [["false", vals[0]], ["true", vals[1]]], p[k] === undefined ? false : p[k], "", "false")); return; } }
    if (/^Mode \(int; 2 = set value/.test(fk)){ named("Mode", [0, 1, 2].indexOf(p.Mode) >= 0); add(q.name, tip, teSel("Mode", [[p.Mode === undefined ? "" : "0", vals[0]], ["1", vals[1]], ["2", vals[2]]], p.Mode, "", "0")); return; }
    if (/^Widget Action/.test(fk)){ const l = ["Value", "Press", "Release", "Double-Tap"], cur = p["Widget Action"];
      named("Widget Action", l.indexOf(cur) >= 0);
      add(q.name, tip, teSel("Widget Action", (cur === undefined ? [["", "(nothing stored)"]] : l.indexOf(cur) < 0 ? [[JSON.stringify(cur), gWord(cur)]] : []).concat(l.map(v => [JSON.stringify(v), v == "Value" ? "Value Change" : gWord(v)])), cur)); return; }
    if (/^List/.test(fk) && a.act == "Switch Control Profile") return;   // the card has its own "Switch off" list
    if (/^List/.test(fk)){ const l = Array.isArray(p.List) && p.List.every(v => typeof v == "string") ? p.List : p.List === undefined ? [] : null;
      if (!l){ unknown.push(q.name); return; }
      named("List", true);
      add(q.name, "One name per line." + (/F:/.test(fk) ? " F: = factory preset, U: = your own preset." : ""), {k:"list", key:"List", cur:l}); return; }
    if (/Quantization \//.test(fk)){ const ks = Object.keys(p).filter(k => / Quantization$/.test(k) && typeof p[k] == "number");
      ks.forEach(k => add(k + " (number)", "", teNumC(k, p[k]))); if (!ks.length) unknown.push(q.name); return; }
    if (fk == "Mode, Options"){ ["Mode", "Options"].forEach(k => add(k + " (code)", "", teNumC(k, p[k], "", "int"))); return; }
    const k = q.name in p ? q.name : (fk && !/[\/+]/.test(fk) && /^[A-Za-z][A-Za-z0-9 ]*$/.test(fk.split(" (")[0].trim()) ? fk.split(" (")[0].trim() : "");
    if (!k){ unknown.push(q.name); return; }
    const v = p[k];
    named(k, q.type == "bool" ? typeof v == "boolean" : /^(number|int|time)$/.test(q.type) ? typeof v == "number" : q.type == "enum" && typeof v == "string");
    if (q.type == "bool" && (v === undefined || typeof v == "boolean")) add(q.name, tip, {k:"bool", key:k, cur:v});
    else if (/^(number|int|time)$/.test(q.type) && (v === undefined || v === null || typeof v == "number")) add(q.name, tip, teNumC(k, v, "", q.type == "int" ? "int" : "n"));
    else if (q.type == "enum" && (v === undefined || typeof v == "number")) add(q.name + " (code)", tip, teNumC(k, v, "", "int"));
    else if (q.type == "enum" && typeof v == "string") add(q.name, tip, teSel(k, (vals.indexOf(v) < 0 ? [[JSON.stringify(v), v]] : []).concat(vals.map(z => [JSON.stringify(z), z])), v));
    else unknown.push(q.name);
  });
  teTimeFields(a, add);
  return {rows, unknown: unknown.filter((v, i) => unknown.indexOf(v) == i), known, specs};
}
/* TE-120: what "Raw values in the file" lists: only the stored values that have no name in the fields above */
function teRawKeys(a, r, g){
  const known = r ? teOptFields(a, r, g).known : new Set();
  return Object.keys(a.p || {}).filter(k => !known.has(k) && TE_STORED_ONLY.indexOf(k) < 0 && !(a.act == "Send MIDI" && (k == "Message" || k == "Message Is Custom")));
}
function teOptionsHtml(a, r, g){
  if (!r) return "";
  const f = teOptFields(a, r, g); if (!f.rows.length && !f.unknown.length) return "";
  return `<div class="opts">` + f.rows.join("") + (f.unknown.length ? `<div class="hint ounk">Only on the iPad: ${esc(f.unknown.join(" · "))}</div>` : "") + `</div>`;
}
/* one field -> the draft action. -> false when nothing may be written (empty or unreadable number) */
function teOptWrite(a, key, ty, f){
  a.p = a.p || {};
  if (key.charAt(0) == "@") return teUiWrite(a, key, f);
  if (ty == "vr"){ const v = String(f.value).trim() === "" ? +key : parseFloat(f.value); if (isNaN(v)) return false;   // an emptied end = the full range
    const vr = teRange(a, "Value Range") || [0, 1];
    a.x = Object.assign({}, a.x, {"Value Range": vr.map((o, i) => i == +key ? v : o)}); return true; }
  if (ty == "b"){ a.p[key] = !!f.checked; return true; }
  if (ty == "list"){ a.p[key] = String(f.value).split(/\r?\n/).map(s => s.trim()).filter(Boolean); return true; }
  if (ty == "j"){ if (f.value === "") delete a.p[key]; else a.p[key] = JSON.parse(f.value);
    if (a.act == "Set Master Length" && key == "Mode" && a.p.Mode === 4) a.p.Value = 0.5;   // halve
    return true; }
  if (String(f.value).trim() === ""){ if (a.p[key] === null || a.p[key] === -Infinity) return false; delete a.p[key]; return true; }
  if (TE_VAL[ty]){ const t = TE_VAL[ty].parse(f.value); if (t === undefined) return false; a.p[key] = t; return true; }
  const v = ty == "int" ? parseInt(f.value, 10) : parseFloat(f.value); if (isNaN(v)) return false;
  a.p[key] = v; if (key == "Ramp Duration" && a.p["Ramp Unit"] === undefined) a.p["Ramp Unit"] = 1;   // a new ramp counts in beats, as shown after the edit
  return true;
}

/* one "Raw values in the file" box, and one box of a Send MIDI message -> the action (the Actions tab and Find & replace write the same way) */
function teRawWrite(a, k, ty, f){ // false = the text is not valid JSON: nothing written
  a.p = a.p || {};
  if (ty == "b") a.p[k] = !!f.checked; else if (ty == "n") a.p[k] = parseFloat(f.value) || 0; else if (ty == "s") a.p[k] = f.value;
  else { try { a.p[k] = JSON.parse(f.value); } catch (err) { return false; } }
  return true;
}
function teMidiSet(a, k, v){
  const m = midiDecode((a.p || {}).Message || "b00000"); m[k] = parseInt(v) || 0;
  a.p = a.p || {}; a.p.Message = midiEncode(m); a.p["Message Is Custom"] = false;
  a.midi = [MIDI_T[m.t] || "?", String(m.ch), String(m.d1), m.d2 === null || m.t == 12 ? "" : String(m.d2)];
}

/* ---- Switch Control Profile (2026-12-16): "Switch to" = Subject (one project profile), "Switch off" = Parameters.List ----
   Loopy's own files: Subject = the target, List = the profiles of the set, the target normally in it too. So List = the ticked profiles + the target,
   sorted by name. Changing one field never changes the other (the ticked profiles stay when the target changes). An action without a List gets none
   until something is ticked. Action and the timing are never touched. Context is 1 as soon as the target is a project profile (as Loopy writes it;
   without it Loopy reads the target as a global profile); an action nobody edits keeps what it has. */
const teProfOpen = {};   // which "Switch off" lists are open (the card is drawn again after every change)
const teProfCmp = (x, y) => x < y ? -1 : x > y ? 1 : 0;
function teProfState(a){
  const p = a.p || {}, to = String(a.subj || ""), has = Array.isArray(p.List), l = has ? p.List.filter(x => typeof x == "string") : [];
  return {to, has, off: l.filter(n => n !== to)};   // ticked = the List without the target
}
function teProfAll(a){ const s = teProfState(a); return (RT.profiles || []).concat(s.off.filter(n => (RT.profiles || []).indexOf(n) < 0)); }   // Select all: every project profile (names not in the project stay as they are)
function teProfCtx(a){ if (a && a.act == "Switch Control Profile" && (RT.profiles || []).indexOf(String(a.subj || "")) >= 0){ a.p = a.p || {}; a.p.Context = 1; } }
// v0.18: a NEW action (made in the action card) with a project profile as target lists every project profile in its List (target included, sorted);
// actions read from the file and lists ticked by hand are never filled in
function teProfFill(a){
  if (a && a.act == "Switch Control Profile" && (RT.profiles || []).indexOf(String(a.subj || "")) >= 0 && !(a.p && Array.isArray(a.p.List))){ a.p = a.p || {}; a.p.List = (RT.profiles || []).slice().sort(teProfCmp); }
}
function teProfSet(a, patch){
  const s = teProfState(a), to = "to" in patch ? String(patch.to || "") : s.to, off = "off" in patch ? patch.off : s.off;
  // v0.18: an action made in this card (it carries rname; actions read from the file do not) that gets its FIRST target and has no List yet starts with every
  // project profile in the List; later changes, ticks by hand and actions from the file are never filled in
  const fresh = !!(a && a.rname && !s.has && !s.to && "to" in patch && !("off" in patch) && to && (RT.profiles || []).indexOf(to) >= 0);
  // a target change on a List that holds EVERY project profile keeps it that way (the old target stays ticked); any other List behaves as before
  const allOn = !fresh && s.has && s.to && "to" in patch && !("off" in patch) && (RT.profiles || []).length > 0 && (RT.profiles || []).every(n => n === s.to || s.off.indexOf(n) >= 0);
  const offAll = fresh || allOn ? (RT.profiles || []).filter(n => n !== to) : off;
  a.subj = to; a.p = a.p || {};
  if (offAll.length || s.has || fresh){ const set = new Set(offAll.filter(n => n !== to)); if (to) set.add(to); a.p.List = [...set].sort(teProfCmp); }
  teProfCtx(a);
}
const teTick = (n, total) => n && n == total ? "checked" : n ? 'data-mix="1"' : "";   // on for all / for some (half-ticked) / for none
function teProfHtml(a, key, acts){ // acts = the actions of every selected widget (default: just this one): a box is on, half-ticked or off over all of them
  const s = teProfState(a), all = (acts || [a]).map(teProfState), proj = (RT.profiles || []).slice(), extra = [...new Set([].concat(...all.map(x => x.off)))].filter(n => proj.indexOf(n) < 0);
  const count = n => all.filter(x => x.to === n || x.off.indexOf(n) >= 0).length;
  const opts = (s.to ? "" : `<option value="" selected>– choose –</option>`) + (!s.to || proj.indexOf(s.to) >= 0 ? "" : opt(s.to, s.to + " (not in project)", s.to)) + proj.map(n => opt(n, n, s.to)).join("");
  const row = (n, tick, att, note) => `<label class="pitem"><input type="checkbox" ${att} ${tick}>${esc(n)}${note ? `<span>${esc(note)}</span>` : ""}</label>`;
  const rows = proj.map(n => all.every(x => x.to === n) ? row(n, "checked", "disabled", "stays on") : row(n, teTick(count(n), all.length), `data-poff="${esc(n)}"`)).join("")
    + extra.map(n => row(n, teTick(count(n), all.length), `data-poffx="${esc(n)}"`, "not in project")).join("");
  const sets = new Set(all.map(x => JSON.stringify(x.off)));
  const sum = sets.size > 1 ? "mixed (" + sets.size + ")" : s.off.length ? (s.off.length <= 2 ? s.off.join(", ") : s.off.length + " profiles") : "none";
  return `<label>Switch to</label><select data-pto>${opts}</select><label>Switch off</label><details class="pdrop" data-pdet="${esc(key)}"${teProfOpen[key] ? " open" : ""}><summary>${esc(sum)}</summary>`
    + `<div class="pbtns"><button class="tb tbs" data-poffall="1">Select all</button> <button class="tb tbs" data-poffall="0">Select none</button></div><div class="plist short">${rows}</div></details>`;
}
