/* ---------- SW-06: "Replace with…" on an effect (mixer menu, several effects, Plugins view) ----------
   The choice is the one of the effect panel's "Plugin" list (mxSwapOptions), so both offer the same plugins; picking one is the same swap
   (a {blobFrom} patch: the effect keeps its id). One pick = one undo step, for one or several effects. */
const teUnesc = s => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const teFxIds = ids => [...new Set(ids.map(String))].filter(id => !!mo(id));
function teReplaceList(ids){   // [[source id, label], ...]
  const L = teFxIds(ids); if (!L.length) return [];
  const one = L.length === 1, out = [], re = /<option value="([^"]+)">([^<]*)<\/option>/g, html = mxSwapOptions(one ? L[0] : "");
  for (let m; (m = re.exec(html)); ){ const label = teUnesc(m[2]); out.push([m[1], one ? label : label.replace(" (current)", "")]); }
  return out;
}
function teReplaceFx(ids, src){
  const L = teFxIds(ids).filter(id => id !== String(src)); if (!L.length) return;
  commit(() => L.forEach(id => mxPut(id, {blobFrom: src})));
  if (L.length === 1) toast("Plugin swap staged on " + teObjName(L[0]), "When you save, this effect takes " + fxName(src) + "'s plugin state. Its ID stays, so actions keep working.");
  else toast("Plugin swap staged on " + L.length + " effects", "Ctrl+Z = undo");
  renderPanel();
}
function teReplaceMenu(e, ids){
  mxMenu(e, "Replace with", teReplaceList(ids).map(([src, label]) => [label, () => teReplaceFx(ids, src)]));
  mxMenuFilter();
}
const teReplaceItem = (e, ids) => teItem("Replace with…", teReplaceList(ids).length, () => teReplaceMenu(e, ids));
(function(){
  const _fm = fxMenu;
  fxMenu = function(e, strip, where, fid){
    const args = arguments;
    return teWithMenu(L => L.splice(1, 0, teReplaceItem(e, [fid])), () => _fm.apply(this, args));
  };
  const _mm = multiMenu;
  multiMenu = function(e, k){
    const args = arguments;
    if (mxM.kind !== "fx") return _mm.apply(this, args);
    const ids = mxM.keys.map(x => pk_(x).id);
    return teWithMenu(L => { const at = L.findIndex(x => Array.isArray(x) && x[0] === "Turn all off"); L.splice(at < 0 ? 0 : at + 1, 0, teReplaceItem(e, ids)); }, () => _mm.apply(this, args));
  };
})();

/* ---------- TE-189: actions that move a parameter the plugin does not have (after "Replace with…", or left so in the file) ----------
   Listed only when the plugin's parameter list is known (the file's saved states, loopy_params.json, the plugin library). A parameter the new
   plugin has under the same id is listed too when it is not the same name any more; that is remembered in the browser, as after a save the
   file no longer says which plugin the target was made for. */
var TE_PAR_MEMO = "te_swapped_pars";
function teComp(c){ return String(c || "").replace(/^built-in /, "").replace(/^AudioUnit\./, ""); }
var teParCache = {src: null, by: {}};
function teCompPars(comp){
  const src = window.LP_PLUGINS || {}; if (teParCache.src !== src) teParCache = {src, by: {}};
  const k = teComp(comp); if (!k) return new Set();
  return teParCache.by[k] || (teParCache.by[k] = new Set([].concat(
    ...Object.keys(MX.pluginPars || {}).filter(c => teComp(c) === k).map(c => MX.pluginPars[c]),
    Object.keys((KNOWN.params || {})[k] || {}),
    (teUserPars(k) || {}).ids || [],
    ...(src.entries || []).filter(e => teComp(e.identifier) === k).map(e => e.pars || [])).map(String)));
}
function teParMemo(key, set){
  let m = {}; try { m = JSON.parse(localStorage.getItem(TE_PAR_MEMO) || "{}") || {}; } catch (e) {}
  if (set && !m[key]){ m[key] = 1; try { localStorage.setItem(TE_PAR_MEMO, JSON.stringify(m)); } catch (e) {} }
  return !!m[key];
}
/* the targets of one action that the plugin cannot take: [{id, par, word}]. fileSubj = the targets the file has for the same place */
function teGonePars(a, fileSubj){
  const out = [], was = new Set(teTargets(String(fileSubj || "")).map(t => t.id + t.par));
  teTargets(String(a.subj == null ? "" : a.subj)).forEach(t => {
    const par = t.par.slice(1); if (t.pre !== "#" || !par || par === "AUDIO" || teSendOf(par)) return;
    const o = mo(t.id); if (!o || isDelMx(t.id) || !["Effect", "PluginAudioSource", "PluginMIDISource"].includes(o.t)) return;
    const has = teCompPars(o.comp); if (!has.size) return;
    const old = (MO[t.id] || {}).comp, swapped = !!old && teComp(old) !== teComp(o.comp), key = [t.id, par, teComp(o.comp)].join("|");
    let bad = !has.has(par);
    if (!bad && swapped && was.has(t.id + t.par)){
      const x = teParReadable({comp: old}, par).toLowerCase(), y = teParReadable(o, par).toLowerCase();
      bad = !x || x !== y; if (bad) teParMemo(key, true);
    } else if (!bad && !swapped) bad = teParMemo(key);
    if (!bad) return;
    const name = (swapped && teParName({comp: old}, par)) || teParName(o, par) || (teParNumOnly(par) ? "Parameter " + par : par);
    out.push({id: t.id, par, word: (o.t === "Effect" ? fxName(t.id) + fxLetter(t.id) : mxName(t.id)) + " · " + name});
  });
  return out;
}
function teGoneWords(a, L){ return teNoNum(aName(a)) + " · " + L.map(x => x.word).join(", "); }
function teGoneText(it, f){ return f.list.map(x => esc(gLabel(it, x.g) + " → " + x.word)).join(" · "); }
(function(){
  FK.push("gonepar"); FKSHORT.gonepar = "missing parameter"; FKNAME.gonepar = "Missing parameter"; FKDESC.gonepar = "";
  FLAGC.gonepar = "var(--ghost)"; FLAGT.gonepar = "MISSING PARAMETER"; FLAGVIS.gonepar = 1;
  try { const s = JSON.parse(localStorage.getItem("te_flagvis_v06") || "null"); if (s && "gonepar" in s) FLAGVIS.gonepar = s.gonepar ? 1 : 0; } catch (e) {}
  const _all = allFlags;
  allFlags = function(){
    const map = _all();
    if (!map.teParDone){
      Object.defineProperty(map, "teParDone", {value: true});
      D.pages.forEach((p, i) => itemsOf(i).forEach(it => {
        const list = [], file = baseActs(it.uid);
        draftOf(it.uid).forEach(b => b.a.forEach(a => {
          const L = teGonePars(a, [].concat(...file.filter(x => x.g === b.g).map(x => x.a.map(y => y.subj))).join(","));
          if (L.length) list.push({g: b.g, word: teGoneWords(a, L)});
        }));
        if (!list.length) return;
        (map[it.uid] = map[it.uid] || []).push({k: "gonepar", list});
        map[it.uid].sort((x, y) => FK.indexOf(x.k) - FK.indexOf(y.k));
      }));
    }
    return map;
  };
})();
/* the same for controller mappings and project-wide actions: [{text, hw}] (hw = {device, prof, trig}, none = project-wide) */
var teGoneMemo = {key: null, list: []}, teGoneReady = false;
function teGoneOther(){
  if (!teGoneReady) return [];   // the page draws once before this script part has run
  const key = snap(); if (teGoneMemo.key === key) return teGoneMemo.list;
  const out = [], add = (a, file, where, hw) => { const L = teGonePars(a, file); if (L.length) out.push({text: where + " · " + teGoneWords(a, L), hw}); };
  HW.forEach(b => b.acts.forEach(x => add({act: x.act, subj: hwCurSubj(b, x.j), p: x.params || {}}, x.subj,
    (b.device || b.dev) + " · " + b.prof, {device: b.device, prof: b.prof, trig: b.trig})));
  Object.values(E.hw || {}).forEach(e => { if (!e || !e.set) return; (e.actions || []).forEach(x => add({act: x.act, subj: x.subj, p: {}}, "",
    (e.device || "") + " · " + (e.prof || ""), {device: e.device, prof: e.prof, trig: e.trig})); });
  (ACT.page || []).forEach(x => add(x.a, x.a.subj, "Project-wide", null));
  teGoneMemo = {key, list: out}; return out;
}
function teGoneCount(){ return teGoneOther().length ? " · " + teGoneOther().length + " other" : ""; }
function teGoneRows(){ return teGoneOther().map((x, i) => `<div class="prow"><a href="#" data-tegone="${i}">${esc(x.text)}</a><span></span><span></span></div>`).join(""); }
function teGoneGo(x){
  if (!x.hw){ if (mxOpen) mxToggle(false); if (mode != "setup") setMode("setup"); sel = new Set(); tab = "w"; drawSel(); renderPanel(); return; }
  window.CTRL_LAST = Object.assign({}, window.CTRL_LAST || {}, {devKey: x.hw.device, profs: x.hw.prof ? {[x.hw.device]: x.hw.prof} : undefined, c: []});
  if (typeof teGo == "function") teGo("ctrl");
  const fr = x.hw.trig && typeof document.querySelector == "function" ? document.querySelector("#cv2 iframe") : null;
  if (fr) fr.addEventListener("load", () => { try { fr.contentWindow.eval("(" + teCtrlSelect + ")(" + JSON.stringify(x.hw) + ")"); } catch (e) { console.warn("select control:", e); } }, {once: true});
}
function teGoneBind(P){
  P.querySelectorAll("[data-tegone]").forEach(a => a.onclick = e => { e.preventDefault(); teGoneGo(teGoneOther()[+a.dataset.tegone]); });
}
teGoneReady = true;
if (probTotal()) renderPanel();
