/* ---- v0.19 TE-94: names, never object numbers ----
   Loopy's object numbers (#10815 ...) are internal: the editor keeps them in data attributes, keys and payloads, but never in text a person reads.
   teObjName(id)  one thing as Loopy shows it on screen: button "M" on page "04-synths" · colour "Pads" · bus "A" · input "Mic" · effect "ParametricEq C" on colour "Pads" ...
                  Two things with the same name get a place in words ("2nd button "M" on page "04-synths""), never the number.
                  Unknown id (deleted, other file): "a deleted object". Accepts 123, "123", "#123", "Group #123", "#123:param".
   teItemName(it) the same for a widget / clip item object (works for items that are not saved yet).
   teNoNum(text)  display safety net: every "#123" / "Group #123" token left in a text is turned into its name. Use it on text built from file data (messages, notes, labels).
   teHasNum(text) true when a text still shows an object number (used by tests). */
const TE_ORD = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({1: "st", 2: "nd", 3: "rd"})[n % 10] || "th");
const TE_MXKIND = {Group: "colour", AudioBus: "bus", MasterOutputChannel: "main output", HardwareAudioSource: "input", PluginAudioSource: "AUv3 instrument", Effect: "effect",
  KeyboardMIDISource: "on-screen keyboard", CoreMIDISource: "MIDI device", PluginMIDISource: "AUv3 MIDI plugin", GroupMIDISource: "MIDI colour", AudioBusSend: "send",
  GroupMIDIDestination: "MIDI to colour", AudioUnitMIDIDestination: "MIDI to AUv3", PluginMIDIDestination: "MIDI to AUv3 plugin", GroupAudioSource: "colour to colour (resample)", AudioBusAudioSource: "bus source"};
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
    const kind = TE_MXKIND[o.t] || (TNAME[o.t] || "object").toLowerCase();
    if (o.t === "Effect") {
      const nm = fxName(s) + (typeof fxLetter === "function" ? fxLetter(s) : "");
      let on = ""; try { const ow = fxOwners(s); if (ow.length) { const q = mo(ow[0][0]); on = " on " + (TE_MXKIND[q.t] || "strip") + (q.t === "MasterOutputChannel" ? "" : ' "' + mxName(ow[0][0]) + '"'); } } catch (e) {}
      return teMxDup(s, nm) + kind + ' "' + nm + '"' + on;
    }
    const nm = mxName(s);
    return teMxDup(s, nm) + kind + ' "' + nm + '"';
  }
  /* things only the action lists know */
  if (typeof RT !== "undefined") {
    const f = (list, kind) => { const x = (list || []).find(q => String(q.id) === s); return x ? kind + ' "' + (x.name || "") + '"' : null; };
    const r = f(RT.colors, "colour") || f(RT.buses, "bus") || f(RT.effects, "effect") || f(RT.sources, "input") || f(RT.midiSources, "MIDI source") || f(RT.clips, "clip") || f(RT.widgets, "widget");
    if (r) return r;
  }
  return fallback || "a deleted object";
}
/* every "#123" left in a text becomes a name. "#123:param" keeps the parameter name; short tokens that are not objects ("#3") stay. */
function teNoNum(text){
  if (text == null) return text;
  return String(text).replace(/(?:Play )?Group #(\d+)(:AUDIO)?|#(\d{3,}|\d+(?=:[A-Za-z]))(:[^\s,;)\]]*)?/g, (m, g, aud, n, par) => {
    const id = g || n; if (!id) return m;
    const nm = teObjName(id, null);
    if (nm === null || (nm === "a deleted object" && !g && String(id).length < 3)) return m;
    const pp = par && par.length > 1 && !/^:\d+$/.test(par) ? " (" + par.slice(1) + ")" : "";
    return nm + pp + (aud ? " (audio part)" : "");
  });
}
function teHasNum(text){ return /#\d{3,}/.test(String(text == null ? "" : text)); }
