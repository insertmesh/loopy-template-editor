/* ---- TE-195: the target of an action and a plugin's parameter, each one field that opens the searchable list of type_list_page.js.
   The fields stay <select>s (same choices, same handlers, same "mixed" display on several widgets); only the list that opens is drawn here. ---- */
const TE_TG_SEL = "select[data-subj], select[data-ep], select[data-epp], select[data-tl]";   // data-tl: the fields of Find & replace and Fix all
function teTgSecs(){ return ["", "Bus", "Input", "Color", "Multiple places"]; }

/* ---- the parameters of a plugin ---- */
function teParNumOnly(id){ return /^(\d+|(?:[a-z]+_)*param(?:eter)?_?\d+)$/i.test(String(id)); }   // "17", "forward_param_17": a number, not a name
const teTgObj = x => typeof x == "object" ? x : mo(x);   // an object id, or {t, comp} for a plugin that is not in the project yet
function teParList(objId){   // every parameter id of the plugin an object is; [] = its list cannot be read
  const o = teTgObj(objId), L = o && o.comp ? (MX.pluginPars || {})[o.comp] || [] : [];
  return L.length || !o || !o.comp ? L : (teUserPars(o.comp) || {}).ids || [];   // not in the file: the list saved in the Plugins window
}
function teParReadable(objId, id){ return (teParKnown(objId) || {})[id] || (teParNumOnly(id) ? "" : String(id)); }   // Loopy's name, else the plugin's own word
function teParByName(objId, name){   // the id of the parameter of that name on this plugin, "" when it has none
  const want = String(name).toLowerCase(), list = teParList(objId);   // the plugin's own list; without one, Loopy's named parameters
  const hit = (list.length ? list : Object.keys(teParKnown(objId) || {})).find(id => teParReadable(objId, id).toLowerCase() == want);
  return hit !== undefined ? hit : "";
}
function teSamePlugin(x, y){ const a = teTgObj(x), b = teTgObj(y); return String(x) === String(y) || !!a && !!b && !!a.comp && a.comp === b.comp; }
function teKeepPar(oldId, par, newId){   // the parameter after the target went from one plugin to another; "" = the new one has no such parameter
  if (teSendOf(par)) return teSendTo("#" + oldId, par, "#" + newId);   // a send: the one to the same bus, never the same slot (also between two copies of a plugin)
  if (!par || par === "AUDIO" || teSamePlugin(oldId, newId)) return par || "";
  const name = teParReadable(oldId, par);
  return name ? teParByName(newId, name) : "";
}
/* what is stored on `obj` ("#id") when `value` was chosen in the parameter field of these actions; null = this one keeps its own */
function teParPick(acts, obj, value){
  const id = obj.slice(1), listed = teParList(id);
  const src = [].concat(...acts.map(a => String(a.subj || "").split(",").map(t => (t.match(/^#(\d+):/) || [])[1]).filter(Boolean))).find(x => teParList(x).includes(value));
  if (src === undefined || teSamePlugin(src, id)) return listed.length ? value : teParId(obj, value);
  const name = teParReadable(src, value);
  return (name && teParByName(id, name)) || null;
}
function teParOrder(items){   // items [{v, text}]: the readable names by alphabet, then the numbers by number
  const bare = x => /^Parameter \d+$/.test(x.text) || (x.text === x.v && teParNumOnly(x.v)), num = x => +(String(x.v).match(/\d+$/) || [0])[0];
  return items.slice().sort((a, b) => bare(a) - bare(b) || (bare(a) ? num(a) - num(b) : a.text.toLowerCase() < b.text.toLowerCase() ? -1 : a.text.toLowerCase() > b.text.toLowerCase() ? 1 : 0));
}

const teParAll = objId => { const L = teParList(objId); return L.length ? L : Object.keys(teParKnown(objId) || {}); };   // without a list: Loopy's named parameters

/* ---- the fields of the card ---- */
function teTgStored(values, s){   // a stored target that the list does not have stays, and is shown
  return values.indexOf(s) < 0 ? opt(s, s ? nameOfV3(s) : "none", s) : "";
}
function teParCtl(j, obj, par){
  const id = obj.slice(1), ids = teParList(id), text = v => teParName(obj, v) || v;
  if (!ids.length && !MO[id] && !teParKnown(obj)) return `<select data-epp="${j}" disabled>${opt(par, par ? text(par) : "none", par)}</select>`;   // nothing known about a plugin that is not in the project yet
  if (!ids.length) return `<input type="text" data-epp="${j}" value="${esc(text(par))}" title="Parameter name or number">`;
  const L = teParOrder(ids.map(v => ({v, text: text(v)})));
  return `<select data-epp="${j}">${ids.indexOf(par) < 0 ? opt(par, par ? text(par) : "none", par) : ""}${L.map(x => opt(x.v, x.text, par)).join("")}</select>`;
}
function teParRow(j, obj, par, list){   // list [["#id", name]]: the plugins that can be the target
  return `<div class="teprm"><div class="prow2"><select data-ep="${j}">${list.map(([v, l]) => opt(v, l, obj)).join("")}${teTgStored(list.map(x => x[0]), obj)}</select></div>`
    + `<div class="prow2"><span>Parameter</span>${teParCtl(j, obj, par)}<button class="tb tbs" data-epdel="${j}">✕</button></div></div>`;
}

/* ---- the entries of the list: title, color, strip / bus / input, plugin with its letter ---- */
function teTgPlace(s){ const o = mo(s); return {name: o.t == "MasterOutputChannel" ? "Main output" : mxName(s), color: mxColour(s)}; }
function teTgTitle(t){ return ({Group: "Color", GroupMIDISource: "Color", AudioBus: "Bus", HardwareAudioSource: "Input", PluginAudioSource: "Input",
  CoreMIDISource: "Input", KeyboardMIDISource: "Input"})[t] || ""; }
function teTgInfo(v, text){   // -> {sec, places: [{name, color}], name}
  let m = v.match(/^#(\w+)$/);
  if (m){
    const id = m[1], o = mo(id), w = (RT.widgets || []).find(x => String(x.id) == id);
    if (o && o.t == "Effect"){
      const at = [...new Set(fxOwners(id).map(x => x[0]))];
      return {sec: at.length > 1 ? "Multiple places" : at.length ? teTgTitle(mo(at[0]).t) : "", places: at.map(teTgPlace), name: text};
    }
    if (o && o.t == "PluginAudioSource"){
      const plugin = (typeof plFriendly == "function" && plFriendly(id)) || o.module || mxStored(id), own = mxStored(id) === plugin;
      return {sec: "Input", places: own ? [] : [teTgPlace(id)], name: plugin + fxLetter(id)};
    }
    if (o) return {sec: teTgTitle(o.t), places: [{name: "", color: mxColour(id)}], name: text};
    if (w) return {sec: "", places: [{name: pageName(w.page), color: null}], name: text};
    return {sec: "", places: [], name: text};
  }
  if ((m = v.match(/^Group #(\w+)$/))) return {sec: mo(m[1]) ? "Color" : "", places: [{name: "", color: mxColour(m[1])}], name: text};
  if ((m = v.match(/^Plugin:#([^,]+),/)) && mxStrips("PluginAudioSource").some(i => mo(i).au === m[1])) return {sec: "Input", places: [], name: text};
  return {sec: "", places: [], name: text};
}
function teTgValue(v, bareIds){   // the target a choice stands for, as a card stores it: "bus:12" (and "12" where the values are ids) is object 12
  return /^bus:\d+$/.test(v) ? "#" + v.slice(4) : bareIds && /^\d+$/.test(v) ? "#" + v : v;
}
function teTgSections(sel){   // the list of a target or parameter field, for teTlOpen
  const opts = [...sel.options].filter(o => o.value !== "__mix");
  if (sel.matches('select[data-epp], select[data-tl="par"]')){
    const own = o => /^(|@.*)$/.test(o.value), entry = o => ({v: o.value, text: o.text, off: o.disabled, find: o.text + " " + o.value});
    const epp = sel.matches("select[data-epp]");   // the other fields keep "pick one", "delete these actions" … on top
    return [{label: "", items: epp ? [] : opts.filter(own).map(entry)}, {label: "", items: teParOrder(opts.filter(o => epp ? o.value !== "" : !own(o)).map(entry))}].filter(s => s.items.length);
  }
  const groups = [];
  const items = opts.map(o => {
    const p = o.parentNode, grp = p && p.tagName === "OPTGROUP" ? p.label : "", v = teTgValue(o.value, sel.dataset.tl == "id");
    if (groups.indexOf(grp) < 0) groups.push(grp);
    let text = o.text;
    const id = sel.matches("select[data-tl]") ? (v.match(/^#(\w+)$/) || [])[1] : null, ob = id ? mo(id) : null;
    if (ob && ob.t == "Effect") text = fxName(id) + fxLetter(id) + (ob.on === false ? " (off)" : "");   // the strip stands in front of the name already
    const i = teTgInfo(v, text), sw = c => '<i class="tlsw"' + (c ? ' style="background:' + esc(c) + '"' : "") + '></i>';
    const places = i.places.length ? i.places : [{name: "", color: null}];
    return {v: o.value, text: o.text, grp, placed: i.places.some(p => p.name || p.color), sec: i.sec, off: o.disabled, find: [i.name, o.text, grp].concat(i.places.map(p => p.name)).join(" "),
      html: '<span class="tlps">' + places.map(p => '<span>' + sw(p.color) + esc(p.name) + '</span>').join("") + '</span><span class="tln">' + esc(i.name) + '</span>'};
  });
  if (sel.matches("select[data-tl]") && !items.some(x => x.placed)) items.forEach(x => delete x.html);   // no strip or color anywhere: plain names
  return [].concat(...groups.map(g => teTgSecs().map(s => ({label: g && s ? g + " · " + s : g || s, items: items.filter(x => x.grp === g && x.sec === s)})))).filter(s => s.items.length);
}
function teTgRefocus(sel){   // the card is drawn again after a choice: the focus goes back to the same field
  const card = sel.closest && sel.closest(".acard"), a = ["data-subj", "data-ep", "data-epp"].find(x => sel.hasAttribute && sel.hasAttribute(x));
  if (!card || !a) return () => {};
  const k = card.dataset.i !== undefined ? "i" : "g";
  const q = '#pbody .acard[data-' + k + '="' + card.dataset[k] + '"] select[' + a + '="' + sel.getAttribute(a) + '"]';
  return () => { const n = document.querySelector(q); if (n && n !== sel && n.focus) n.focus({preventScroll: true}); };
}
{ const st = document.createElement("style");
  st.textContent = "#teTypes .tli .tlps{display:flex;flex-wrap:wrap;column-gap:10px;flex:0 0 55%;min-width:0;overflow-wrap:anywhere}#teTypes .tli .tln{flex:1;min-width:0;overflow-wrap:anywhere}"
    + "#teTypes .tli.tlt{display:flex;gap:8px;align-items:center}#teTypes .tli.off{opacity:.45;cursor:default}"
    + "#teTypes .tlsw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}"
    + ".teprm{margin-bottom:6px}.teprm .prow2{grid-template-columns:1fr}.teprm .prow2 + .prow2{grid-template-columns:auto 1fr auto;align-items:center}.teprm select,.teprm input{min-width:0;width:100%}";
  document.head.appendChild(st); }
