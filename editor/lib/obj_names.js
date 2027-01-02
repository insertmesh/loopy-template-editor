/* ---- v0.19 TE-94: names, never object numbers ----
   Loopy's object numbers (#10815 ...) are internal: the editor keeps them in data attributes, keys and payloads, but never in text a person reads.
   teObjName(id)  one thing as Loopy shows it on screen: button "M" on page "04-synths" · colour "Pads" · bus "A" · input "Mic" · effect "ParametricEq C" on colour "Pads" ...
                  Two things with the same name get a place in words ("2nd button "M" on page "04-synths""), never the number.
                  Unknown id (deleted, other file): "a deleted object". Accepts 123, "123", "#123", "Group #123", "#123:param".
   teItemName(it) the same for a widget / clip item object (works for items that are not saved yet).
   teNoNum(text)  display safety net: every "#123" / "Group #123" token left in a text is turned into its name. Use it on text built from file data (messages, notes, labels).
   teHasNum(text) true when a text still shows an object number (used by tests). */
function TE_ORD(n){ return n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({1: "st", 2: "nd", 3: "rd"})[n % 10] || "th"); }
function teMxKind(t){ return ({Group: "color", AudioBus: "bus", MasterOutputChannel: "main output", HardwareAudioSource: "input", PluginAudioSource: "AUv3 instrument", Effect: "effect",
  KeyboardMIDISource: "on-screen keyboard", CoreMIDISource: "MIDI device", PluginMIDISource: "AUv3 MIDI plugin", GroupMIDISource: "MIDI color", AudioBusSend: "send",
  GroupMIDIDestination: "MIDI to color", AudioUnitMIDIDestination: "MIDI to AUv3", PluginMIDIDestination: "MIDI to AUv3 plugin", GroupAudioSource: "color to color (resample)", AudioBusAudioSource: "bus source"})[t]; }   // functions, not constants: names are already asked for while the page loads
function teKindLow(k){ const n = (typeof KINDNAME !== "undefined" && KINDNAME[k]) || k || "widget"; return k === "track" ? "clip" : /^[A-Z]{2,}/.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1); }
function teItemName(it){
  if (!it) return "a deleted widget";
  const page = typeof pageName === "function" && it.page != null ? pageName(it.page) : "";
  const lab = String(it.label == null ? "" : it.label).trim();
  const kind = teKindLow(it.kind);
  let base = lab ? kind + ' "' + lab + '"' : kind + " without name";
  if (page) base += ' on page "' + page + '"';
  /* same kind + name + page twice: say which one in words (position in the page's list) */
  if (it.page != null && typeof itemsOf === "function") {
    try {
      const same = itemsOf(it.page).filter(x => x.kind === it.kind && String(x.label == null ? "" : x.label).trim() === lab);
      if (same.length > 1) { const i = same.findIndex(x => x.uid === it.uid); if (i >= 0) base = TE_ORD(i + 1) + " " + base; }
    } catch (e) {}
  }
  return base;
}
function teMxDup(id, label){   // "2nd " when another mixer object of the same kind has the same name
  try {
    const o = mo(id), nameOf2 = x => (mo(x).t === "Effect" ? fxName(x) + fxLetter(x) : mxName(x));
    const all = mxOrder().concat(typeof allFx === "function" ? allFx() : []).filter((x, i, a) => a.indexOf(x) === i);
    const same = all.filter(x => { const p = mo(x); return p && p.t === o.t && nameOf2(x) === label; });
    if (same.length > 1) { const i = same.findIndex(x => String(x) === String(id)); return i >= 0 ? TE_ORD(i + 1) + " " : ""; }
  } catch (e) {}
  return "";
}
function teObjName(id, fallback){
  let s = String(id == null ? "" : id).trim();
  s = s.replace(/^(?:Play )?Group #/, "").replace(/^#/, "");
  const par = s.indexOf(":"); if (par >= 0) s = s.slice(0, par);
  if (!/^\d+$/.test(s)) return s || fallback || "a deleted object";
  /* widget / clip */
  let it = (typeof BYUID !== "undefined" && BYUID[s]) || (typeof E !== "undefined" && (E.added || []).find(a => String(a.id) === s || String(a.uid) === s)) || null;
  if (!it && typeof BASE !== "undefined") { for (const pg of BASE) { it = pg.find(b => String(b.id) === s); if (it) break; } }
  if (it) return teItemName(typeof itemByUid === "function" ? (itemByUid(it.uid) || it) : it);
  /* page */
  const pi = typeof RT !== "undefined" && RT.pages ? RT.pages.findIndex(p => String(p.id) === s) : -1;
  if (pi >= 0) return 'page "' + pageName(pi) + '"';
  /* mixer object: colour, bus, input, instrument, effect, main output ... */
  let o = null; try { o = typeof mo === "function" ? mo(s) : null; } catch (e) {}
  if (o) {
    if (o.t === "MasterOutputChannel") return "main output";
    const kind = teMxKind(o.t) || (TNAME[o.t] || "object").toLowerCase();
    if (o.t === "Effect") {
      const nm = fxName(s) + (typeof fxLetter === "function" ? fxLetter(s) : "");
      let on = ""; try { const ow = fxOwners(s); if (ow.length) { const q = mo(ow[0][0]); on = " on " + (teMxKind(q.t) || "strip") + (q.t === "MasterOutputChannel" ? "" : ' "' + mxName(ow[0][0]) + '"'); } } catch (e) {}
      return teMxDup(s, nm) + kind + ' "' + nm + '"' + on;
    }
    const nm = mxName(s);
    if (teNoName(s)) return "color " + nm;   // the word says what it looks like; it is not a stored name
    return teMxDup(s, nm) + kind + ' "' + nm + '"';
  }
  /* things only the action lists know */
  if (typeof RT !== "undefined") {
    const f = (list, kind) => { const x = (list || []).find(q => String(q.id) === s); return x ? kind + ' "' + (x.name || "") + '"' : null; };
    const r = f(RT.colors, "color") || f(RT.buses, "bus") || f(RT.effects, "effect") || f(RT.sources, "input") || f(RT.midiSources, "MIDI source") || f(RT.clips, "clip") || f(RT.widgets, "widget");
    if (r) return r;
  }
  return fallback || "a deleted object";
}
/* every "#123" left in a text becomes a name. "#123:param" keeps the parameter name; short tokens that are not objects ("#3") stay. */
function teNoNum(text){
  if (text == null) return text;
  return String(text).replace(/(?:Play )?Group #(\d+)(:AUDIO)?|(?<!\w)#(\d{3,}|\d+(?=:[A-Za-z]))(:[^\s,;)\]]*)?/g, (m, g, aud, n, par, at, all) => {
    const id = g || n; if (!id) return m;
    if (/^Play/.test(m)) return (ACT.names || {})[m] || "Play group without name";
    const nm = teObjName(id, null);
    if (nm === null || (nm === "a deleted object" && !g && String(id).length < 3)) return m;
    const known = par && par.length > 1 && typeof teParName == "function" ? teParName(id, par.slice(1)) : "";
    const pp = par && par.length > 1 && (known || !/^:\d+$/.test(par)) ? " (" + (known || par.slice(1)) + ")" : "";
    return nm + pp + (aud ? " (audio part)" : "");
  }).replace(/\bColou?r (?=color )/g, "");
}
function teHasNum(text){ return /#\d{3,}/.test(String(text == null ? "" : text)); }
/* ---- color words: a color without a name shows a plain word computed from its value ("Green", "Green (2nd)"). Display only, never a
   stored name. Same rule as lp_names.color_word / color_labels (Python; tests/test_v020_9_names.py compares the two). ---- */
function teColorWord(value){
  const m = String(value == null ? "" : value).match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); if (!m) return "Grey";
  const [r, g, b] = [1, 2, 3].map(i => parseInt(m[i], 16)), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, light = (hi + lo) / 510;
  if (light <= 0.08) return "Black";
  if (light >= 0.94) return "White";
  if (d < 30 || d / (255 - Math.abs(hi + lo - 255)) < 0.15){
    if (light >= 0.84) return "White";
    if (light <= 0.12) return "Black";
    return light < 0.35 ? "Dark grey" : light > 0.68 ? "Light grey" : "Grey";
  }
  let h = hi === r ? 60 * ((g - b) / d) : hi === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  const dark = light < 0.32; let pale = light >= 0.68, word;
  if (h < 12 || h >= 335) return dark ? "Dark red" : pale ? "Pink" : "Red";
  if (h < 22) return dark ? "Brown" : pale ? "Light orange" : "Red orange";
  if (h < 44) return dark ? "Brown" : pale ? "Light orange" : "Orange";
  if (h < 68){ if (dark) return "Olive"; word = "yellow"; }
  else if (h < 100) word = "lime";
  else if (h < 155) word = "green";
  else if (h < 188) word = "turquoise";
  else if (h < 255){ word = "blue"; pale = pale || h < 208; }
  else if (h < 290) word = "purple";
  else word = "pink";
  return dark ? "Dark " + word : pale ? "Light " + word : word[0].toUpperCase() + word.slice(1);
}
function teColorLabels(rows){   // [[id, name or "", "#RRGGBB"]] of every color -> {id: word} of those without a name
  const taken = new Set(rows.filter(r => r[1]).map(r => String(r[1]).trim().toLowerCase())), out = {};
  rows.slice().sort((a, b) => (+a[0] || 0) - (+b[0] || 0)).forEach(([id, name, value]) => {
    if (name) return;
    const word = teColorWord(value); let n = 1, text = word;
    while (taken.has(text.toLowerCase())) text = word + " (" + TE_ORD(++n) + ")";
    taken.add(text.toLowerCase()); out[String(id)] = text;
  });
  return out;
}
/* true: this color has no name of its own (none in the file, none typed in the draft) */
function teNoName(id){ return !!(typeof MO !== "undefined" && MO[id] && MO[id].noName && MO[id].t === "Group" && !(((E.mx || {}).p || {})[id] || {}).name); }
/* the words come from the file (lp_names.no_name_labels); here they follow a new color value or a new name in the draft */
(function(){
  const _mo = mo, NN = Object.keys(MO).filter(id => MO[id].noName && MO[id].t === "Group");
  if (!NN.length) return;
  const GR = Object.keys(MO).filter(id => MO[id].t === "Group");
  let key = null, words = {};
  const text = g => {
    const rows = GR.map(i => [i, teNoName(i) ? "" : _mo(i).name, String(_mo(i).color || "").toUpperCase()])
      .concat((E.newColours || []).map(c => [c.uid, c.name, c.color]))
      .concat(Object.values((E.mx || {}).add || {}).filter(o => o.t === "Group").map(o => [0, o.name, o.color]));
    const k = JSON.stringify(rows); if (k !== key){ key = k; words = teColorLabels(rows); }
    return words[g];
  };
  mo = function(id){
    const o = _mo(id);
    if (!o || !o.noName) return o;
    const P = (E.mx || {}).p || {}, added = (E.newColours || []).length || Object.keys((E.mx || {}).add || {}).length;
    if (!added && !GR.some(i => P[i] && (P[i].color || P[i].name))) return o;
    const g = o.t === "Group" ? String(id) : String(o.group);
    if (!MO[g]) return o;
    const nm = teNoName(g) ? text(g) : _mo(g).name;
    return nm === o.name ? o : Object.assign({}, o, {name: nm});
  };
})();
/* texts written with the number of the thing they are about: its name instead (short numbers such as #57 included, which teNoNum leaves alone) */
(function(){
  if (typeof mxSwapNote === "function") { const _n = mxSwapNote; mxSwapNote = function(id){
    return _n.apply(this, arguments).replace("The ID stays #" + id + ",", "The ID stays,").replace(/(swap staged: when you save, |takes )#(\d+)/g, (m, a, i) => a + esc(teObjName(i))); }; }
  if (typeof toast === "function") { const _t = toast; toast = function(t, body){ return _t.call(this, String(t == null ? "" : t).replace(/(swap staged on )#(\d+)/, (m, a, i) => a + teObjName(i)), body); }; }
  if (typeof changes === "function") { const _c = changes; changes = function(){ return _c.apply(this, arguments).map(c => c.fix === "dial" && / #\d+$/.test(c.t) ? Object.assign({}, c, {t: c.t.replace(/ #\d+$/, "")}) : c); }; }
})();
