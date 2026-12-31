/* Action options in words (2026-12-14): the fields of an open action card, and the send / direction words of the folded line.
   Everything is read from and written to a.p (a.x for the value range), the parameters Loopy itself stores.
   Where the words come from:
     Action 1-5      set / nudge / toggle / save / restore; nothing stored = the control's own value is used (all Value / X / Y gestures)
     Type 0-3        0 (or nothing) toggle, 1 = the second word, 2 = the third, 3 = follows the button. Mute actions, measured on the iPad:
                     1 = UNMUTE, 2 = MUTE, 3 only with the gestures Toggle and Long Press (kept and marked when stored with another one).
                     For the other kinds the codes were read from how real projects use them. A code that no project has shown yet
                     for that kind of action is marked "likely".
     Send N          slot N in the send list of the action's target (source, bus, colour)
   A field whose place in the file is not known is never offered for editing; it is named in one line below the fields. */
const TE_DIR = { // catalog values[1] -> [verb for the folded line per code, codes seen in real projects]
  unmute: {w: ["Toggle mute", "Unmute", "Mute", "Mute on/off"], seen: [0, 1, 2, 3], follow: ["Toggle", "Long Press"]},   // measured on the iPad: 1 = UNMUTE, 2 = MUTE (the catalog lists the codes in this order); 3 = follows the button, real for these gestures only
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
  const key = "Type" in p || d || (c && c.params && "Type" in c.params) ? "Type" : "Action" in p ? "Action" : "";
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
function teDirWord(x){ // the folded line's verb ("Unmute"), or "" when the action keeps Loopy's own name
  if (!x || !x.d) return "";
  return x.d.w[x.code == null ? 0 : x.code] || "";
}

/* ---- sends by name ---- */
function teSendStrips(a){ // ids of the strips (source / bus / colour) an action works on
  return String(a.subj || "").split(",").map(s => (s.match(/^(?:Group )?#(\w+)/) || [])[1]).filter(Boolean).map(id => {
    if (OTYPE[id] != "clip") return id;
    const c = (RT.clips || []).find(x => String(x.id) == id), g = c && (RT.colors || []).find(x => x.name == c.color); return g ? String(g.id) : id; });   // a clip sends through its colour
}
function teSendsOf(id){ try { const o = mo(id); return o && o.sends ? o.sends : null; } catch (e) { return null; } }
function teSendNames(a, n){ // the different names slot N has on the target strips; [] = no strip has that slot or the target is open
  const out = [];
  teSendStrips(a).forEach(id => { const s = teSendsOf(id), sd = s && s[n - 1]; if (!sd) return;
    let nm = ""; try { nm = sendLabel(sd); } catch (e) {} if (nm && out.indexOf(nm) < 0) out.push(nm); });
  return out;
}
function teParamName(a, v){ // "Send 9" -> "Send → MON F"; every other parameter keeps its name
  const m = String(v).match(/^Send (\d+)$/); if (!m) return String(v);
  const nm = teSendNames(a, +m[1]);
  if (nm.length) return "Send → " + nm.slice(0, 3).join(" / ") + (nm.length > 3 ? " +" + (nm.length - 3) : "");
  return v + (teSendStrips(a).some(id => teSendsOf(id)) ? " (⚠ this target has no send " + m[1] + ")" : "");
}

/* ---- the fields ---- */
function teOptRow(label, tip, inp){ return `<div class="prow"><span title="${esc(tip || label)}">${esc(label)}</span>${inp}</div>`; }
function teOptSel(key, opts, cur, tip){ // opts = [[json value or "" = nothing stored, label]]; a stored value that is not in the list is kept and shown
  const c = cur === undefined ? "" : JSON.stringify(cur); if (!opts.some(o => o[0] === c)) opts = [[c, c === "" ? "(nothing stored)" : "code " + c]].concat(opts);
  return `<select data-ow="${esc(key)}" data-ot="j"${tip ? ` title="${esc(tip)}"` : ""}>${opts.map(o => `<option value="${esc(o[0])}"${o[0] === c ? " selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;
}
function teOptNum(key, cur, ph, ty){ return `<input type="number" step="${ty == "int" ? "1" : "any"}" data-ow="${esc(key)}" data-ot="${ty || "n"}" value="${typeof cur == "number" && isFinite(cur) ? cur : ""}" placeholder="${esc(cur === null || cur === -Infinity ? "−∞ (silent)" : ph || "nothing stored")}">`; }
/* one control of a field, as data: k = "sel" | "num" | "bool" | "list" | "vr". The Actions tab draws it with teCtl; Find & replace (type Action) reads the
   same specs, so a new value is entered with the same control. def = the value "nothing stored" stands for. */
const teSel = (key, opts, cur, tip, def)=>({k:"sel", key, opts, cur, tip, def});
const teNumC = (key, cur, ph, ty)=>({k:"num", key, cur, ph, ty:ty == "int" ? "int" : ty || "n"});
function teCtl(c){
  if (c.k == "sel") return teOptSel(c.key, c.opts, c.cur, c.tip);
  if (c.k == "num") return teOptNum(c.key, c.cur, c.ph, c.ty);
  if (c.k == "bool") return `<input type="checkbox" data-ow="${esc(c.key)}" data-ot="b"${c.cur === true ? " checked" : ""}>`;
  if (c.k == "vr") return `<input type="number" step="any" data-ow="${c.key}" data-ot="vr" value="${typeof c.cur == "number" ? c.cur : ""}">`;
  return `<textarea data-ow="${esc(c.key)}" data-ot="list" rows="${Math.min(8, Math.max(2, (c.cur || []).length))}" spellcheck="false">${esc((c.cur || []).join("\n"))}</textarea>`;
}
function teOptFields(a, r, g){ // -> {rows: [html], unknown: [names], known: keys of a.p whose value the fields show by name, specs: [{label, tip, ctl: [controls]}]}
  const p = a.p || {}, x = a.x || {}, rows = [], unknown = [], specs = [], known = new Set();
  const add = (label, tip, ...ctl)=>{ specs.push({label, tip, ctl});
    rows.push(teOptRow(label, tip, ctl.length > 1 ? `<span class="orow">${ctl.map(teCtl).join("")}</span>` : teCtl(ctl[0]))); };
  const named = (k, ok)=>{ if (k in p && ok) known.add(k); };
  if (a.act == "Switch Control Profile"){ named("List", true); named("Context", true); }   // the card's "Switch off" list
  const adj = teSIsAdjust(r) ? (typeof p.Action == "number" ? p.Action : 0) : null;   // 0 = the control's own value
  teOptPs(r).forEach(q => {
    const fk = String(q.file_key || ""), vals = q.values || [], tip = q.desc || q.name;
    if (r.name == "Send MIDI Message" && q.name == "Message") return;
    if (/^Type or Action/.test(fk)){ const d = teDirOf(a, r);
      if (!d.key){ unknown.push(q.name + " (" + vals.join(" / ") + "; nothing stored = " + vals[0] + ")"); return; }
      const tw = teTypeWords(d) || vals;
      const gb = g == null ? null : String(g).split("#")[0], fo = d.d && d.d.follow;
      const f3 = !fo || gb === null || fo.indexOf(gb) >= 0, bad3 = d.code === 3 && !f3;   // follows the button: offered for its gestures; stored with another one = kept and marked
      const o = [[p[d.key] === undefined ? "" : "0", tw[0]], ["1", tw[1]], ["2", tw[2]]];
      if (f3 || bad3) o.push(["3", (bad3 ? "⚠ " : "") + tw[3]]);
      named(d.key, [0, 1, 2, 3].indexOf(p[d.key]) >= 0);
      add(q.name, tip, teSel(d.key, o, p[d.key], bad3 ? "Loopy shows no option ticked for this gesture" : "", "0")); return; }
    if (/^Action \(int: 1=assign/.test(fk)){
      const w = {assign: "set to a value", nudge: "nudge (add / subtract)", toggle: "toggle", save: "save the current value", restore: "restore the saved value"}, n = ["assign", "nudge", "toggle", "save", "restore"];
      named("Action", Number.isInteger(p.Action) && p.Action >= 0 && p.Action <= vals.length);
      add("Action", tip, teSel("Action", [[p.Action === undefined ? "" : "0", "use the control's value"]].concat(vals.map(v => [String(n.indexOf(v) + 1), w[v] || v])), p.Action, "", "0")); return; }
    if (/^Constant/.test(fk)){
      ["Constant", "Constant Alternate"].forEach(k => named(k, typeof p[k] == "number"));
      if ([1, 2, 3].indexOf(adj) >= 0 || p.Constant !== undefined) add(adj == 2 ? "Change by" : "Value", tip, Object.assign(teNumC("Constant", p.Constant, adj == 3 ? "nothing stored" : "0 (nothing stored)"), {def:adj == 1 || adj == 2 ? 0 : undefined}));
      if (p["Constant Alternate"] !== undefined) add("Other value", "The second value of a toggle", teNumC("Constant Alternate", p["Constant Alternate"]));
      return; }
    if (/^Ramp Duration \+ Ramp Unit/.test(fk)){
      if (adj === 0 && p["Ramp Duration"] === undefined) return;   // the control's own value: no ramp
      named("Ramp Duration", typeof p["Ramp Duration"] == "number"); named("Ramp Unit", p["Ramp Unit"] === 0 || p["Ramp Unit"] === 1);
      add("Ramp", tip, teNumC("Ramp Duration", p["Ramp Duration"], "none"), teSel("Ramp Unit", (p["Ramp Unit"] === undefined ? [["", "–"]] : []).concat([["1", "beats"], ["0", "seconds"]]), p["Ramp Unit"])); return; }
    if (/^Value Range/.test(fk)){ const i = /Max/.test(q.name) ? 1 : 0, vr = x["Value Range"];
      if (Array.isArray(vr) && vr.length == 2) add(q.name, tip, {k:"vr", key:String(i), cur:vr[i]});
      return; }   // no range stored = the full range
    if (/^Parameter/.test(fk)){ const o = [], cur = p.Parameter, m = String(cur || "").match(/^Send (\d+)$/);
      let max = 0; teSendStrips(a).forEach(id => { const s = teSendsOf(id); if (s) max = Math.max(max, s.length); }); if (m) max = Math.max(max, +m[1]);
      named("Parameter", typeof cur == "string");
      if (cur === undefined) o.push(["", vals[0] + " (nothing stored)"]);
      vals.forEach(v => { if (v != "Send N"){ if (!(cur === undefined && v == vals[0])) o.push([JSON.stringify(v), v]); return; }
        for (let n = 1; n <= max; n++) o.push([JSON.stringify("Send " + n), teParamName(a, "Send " + n) + (teSendNames(a, n).length ? "  (slot " + n + ")" : "")]); });
      if (typeof cur == "string" && !o.some(z => z[0] === JSON.stringify(cur))) o.unshift([JSON.stringify(cur), cur]);
      add("Parameter", tip, teSel("Parameter", o, cur, "", JSON.stringify(vals[0]))); return; }
    if (/\(bool\)$/.test(fk) || fk == "Play Once"){ const k = fk.replace(/ \(bool\)$/, "");
      if (vals.length == 2){ named(k, typeof p[k] == "boolean"); add(q.name, tip, teSel(k, [[p[k] === undefined ? "" : "false", vals[0]], ["true", vals[1]]], p[k], "", "false")); return; } }
    if (/^Mode \(int; 2 = set value/.test(fk)){ named("Mode", [0, 1, 2].indexOf(p.Mode) >= 0); add(q.name, tip, teSel("Mode", [[p.Mode === undefined ? "" : "0", vals[0] + (p.Mode === undefined ? "" : " (likely)")], ["1", vals[1] + " (likely)"], ["2", vals[2]]], p.Mode, "", "0")); return; }
    if (/^Widget Action/.test(fk)){ const l = ["Value", "Press", "Release", "Double-Tap"], cur = p["Widget Action"];
      named("Widget Action", l.indexOf(cur) >= 0);
      add(q.name, tip, teSel("Widget Action", (cur === undefined ? [["", "(nothing stored)"]] : l.indexOf(cur) < 0 ? [[JSON.stringify(cur), cur]] : []).concat(l.map(v => [JSON.stringify(v), v])), cur)); return; }
    if (/^List/.test(fk) && a.act == "Switch Control Profile") return;   // the card has its own "Switch off" list
    if (/^List/.test(fk)){ const l = Array.isArray(p.List) && p.List.every(v => typeof v == "string") ? p.List : p.List === undefined ? [] : null;
      if (!l){ unknown.push(q.name); return; }
      named("List", true);
      add(q.name, "One name per line." + (/F:/.test(fk) ? " F: = factory preset, U: = your own preset." : ""), {k:"list", key:"List", cur:l}); return; }
    if (/Quantization \//.test(fk)){ const ks = Object.keys(p).filter(k => / Quantization$/.test(k) && typeof p[k] == "number");
      ks.forEach(k => add(k + " (number)", "Loopy's own number; −1 and −2 are special settings whose meaning is not known", teNumC(k, p[k]))); if (!ks.length) unknown.push(q.name); return; }
    if (fk == "Mode, Options"){ ["Mode", "Options"].forEach(k => add(k + " (code)", "Loopy's own number; its meaning is not known", teNumC(k, p[k], "", "int"))); return; }
    const k = q.name in p ? q.name : (fk && !/[\/+]/.test(fk) && /^[A-Za-z][A-Za-z0-9 ]*$/.test(fk.split(" (")[0].trim()) ? fk.split(" (")[0].trim() : "");
    if (!k){ unknown.push(q.name); return; }
    const v = p[k];
    named(k, q.type == "bool" ? typeof v == "boolean" : /^(number|int|time)$/.test(q.type) ? typeof v == "number" : q.type == "enum" && typeof v == "string");
    if (q.type == "bool" && (v === undefined || typeof v == "boolean")) add(q.name, tip, {k:"bool", key:k, cur:v});
    else if (/^(number|int|time)$/.test(q.type) && (v === undefined || v === null || typeof v == "number")) add(q.name, tip, teNumC(k, v, "", q.type == "int" ? "int" : "n"));
    else if (q.type == "enum" && (v === undefined || typeof v == "number")) add(q.name + " (code)", tip + ". Loopy's own number; which one is which is not known (" + vals.join(" / ") + ")", teNumC(k, v, "", "int"));
    else if (q.type == "enum" && typeof v == "string") add(q.name, tip, teSel(k, (vals.indexOf(v) < 0 ? [[JSON.stringify(v), v]] : []).concat(vals.map(z => [JSON.stringify(z), z])), v));
    else unknown.push(q.name);
  });
  return {rows, unknown: unknown.filter((v, i) => unknown.indexOf(v) == i), known, specs};
}
/* TE-120: what "Raw values in the file" lists: only the stored values that have no name in the fields above */
function teRawKeys(a, r, g){
  const known = r ? teOptFields(a, r, g).known : new Set();
  return Object.keys(a.p || {}).filter(k => !known.has(k) && !(a.act == "Send MIDI" && (k == "Message" || k == "Message Is Custom")));
}
function teOptionsHtml(a, r, g){
  if (!r) return "";
  const f = teOptFields(a, r, g); if (!f.rows.length && !f.unknown.length) return "";
  return `<div class="opts">` + f.rows.join("") + (f.unknown.length ? `<div class="hint ounk" title="Loopy has these settings, but where and how it stores them in the file is not known yet. What the file holds stays as it is.">Only on the iPad: ${esc(f.unknown.join(" · "))}</div>` : "") + `</div>`;
}
/* one field -> the draft action. -> false when nothing may be written (empty or unreadable number) */
function teOptWrite(a, key, ty, f){
  a.p = a.p || {};
  if (ty == "vr"){ const v = parseFloat(f.value), vr = (a.x || {})["Value Range"]; if (isNaN(v) || !Array.isArray(vr)) return false;
    a.x = Object.assign({}, a.x, {"Value Range": vr.map((o, i) => i == +key ? v : o)}); return true; }
  if (ty == "b"){ a.p[key] = !!f.checked; return true; }
  if (ty == "list"){ a.p[key] = String(f.value).split(/\r?\n/).map(s => s.trim()).filter(Boolean); return true; }
  if (ty == "j"){ if (f.value === "") delete a.p[key]; else a.p[key] = JSON.parse(f.value); return true; }
  if (String(f.value).trim() === ""){ if (a.p[key] === null || a.p[key] === -Infinity) return false; delete a.p[key]; return true; }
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
