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
const TE_FOLLOW = "follows the button (on / off)";
const TE_DIR = { // catalog values[1] -> [verb for the folded line per code, codes seen in real projects]
  unmute: {w: ["Toggle mute", "Unmute", "Mute", "Mute on/off"], seen: [0, 1, 2, 3], follow: ["Toggle", "Long Press"]},   // measured on the iPad: 1 = UNMUTE, 2 = MUTE (the catalog lists the codes in this order); 3 = follows the button, real for these gestures only
  solo:   {w: ["Toggle solo", "Solo", "Unsolo", "Solo on/off"], seen: [0]},
  play:   {w: ["Toggle play/stop", "Play", "Stop", "Play/stop"], seen: [0, 1, 2, 3]},
  record: {w: ["Toggle record", "Record", "Stop recording", "Record on/off"], seen: [0, 1]},
  enable: {w: ["Toggle on/off", "Switch on", "Switch off", "On/off"], seen: [0, 3]}
};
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
function teTypeWords(x){ return x && x.vals && x.vals.length == 3 ? [x.vals[0], x.vals[1], x.vals[2], TE_FOLLOW] : null; }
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
function teOptFields(a, r, g){ // -> {rows: [html], unknown: [names]}
  const p = a.p || {}, x = a.x || {}, rows = [], unknown = [], codes = {};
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
      rows.push(teOptRow(q.name, tip, teOptSel(d.key, o, p[d.key], bad3 ? "Loopy shows no option ticked for this gesture" : ""))); return; }
    if (/^Action \(int: 1=assign/.test(fk)){
      const w = {assign: "set to a value", nudge: "nudge (add / subtract)", toggle: "toggle", save: "save the current value", restore: "restore the saved value"}, n = ["assign", "nudge", "toggle", "save", "restore"];
      rows.push(teOptRow("Action", tip, teOptSel("Action", [[p.Action === undefined ? "" : "0", "use the control's value"]].concat(vals.map(v => [String(n.indexOf(v) + 1), w[v] || v])), p.Action))); return; }
    if (/^Constant/.test(fk)){
      if ([1, 2, 3].indexOf(adj) >= 0 || p.Constant !== undefined) rows.push(teOptRow(adj == 2 ? "Change by" : "Value", tip, teOptNum("Constant", p.Constant, adj == 3 ? "nothing stored" : "0 (nothing stored)")));
      if (p["Constant Alternate"] !== undefined) rows.push(teOptRow("Other value", "The second value of a toggle", teOptNum("Constant Alternate", p["Constant Alternate"])));
      return; }
    if (/^Ramp Duration \+ Ramp Unit/.test(fk)){
      if (adj === 0 && p["Ramp Duration"] === undefined) return;   // the control's own value: no ramp
      rows.push(teOptRow("Ramp", tip, `<span class="orow">${teOptNum("Ramp Duration", p["Ramp Duration"], "none")}${teOptSel("Ramp Unit", (p["Ramp Unit"] === undefined ? [["", "–"]] : []).concat([["1", "beats"], ["0", "seconds"]]), p["Ramp Unit"])}</span>`)); return; }
    if (/^Value Range/.test(fk)){ const i = /Max/.test(q.name) ? 1 : 0, vr = x["Value Range"];
      if (Array.isArray(vr) && vr.length == 2) rows.push(teOptRow(q.name, tip, `<input type="number" step="any" data-ow="${i}" data-ot="vr" value="${typeof vr[i] == "number" ? vr[i] : ""}">`));
      return; }   // no range stored = the full range
    if (/^Parameter/.test(fk)){ const o = [], cur = p.Parameter, m = String(cur || "").match(/^Send (\d+)$/);
      let max = 0; teSendStrips(a).forEach(id => { const s = teSendsOf(id); if (s) max = Math.max(max, s.length); }); if (m) max = Math.max(max, +m[1]);
      if (cur === undefined) o.push(["", vals[0] + " (nothing stored)"]);
      vals.forEach(v => { if (v != "Send N"){ if (!(cur === undefined && v == vals[0])) o.push([JSON.stringify(v), v]); return; }
        for (let n = 1; n <= max; n++) o.push([JSON.stringify("Send " + n), teParamName(a, "Send " + n) + (teSendNames(a, n).length ? "  (slot " + n + ")" : "")]); });
      if (typeof cur == "string" && !o.some(z => z[0] === JSON.stringify(cur))) o.unshift([JSON.stringify(cur), cur]);
      rows.push(teOptRow("Parameter", tip, teOptSel("Parameter", o, cur))); return; }
    if (/\(bool\)$/.test(fk) || fk == "Play Once"){ const k = fk.replace(/ \(bool\)$/, "");
      if (vals.length == 2){ rows.push(teOptRow(q.name, tip, teOptSel(k, [[p[k] === undefined ? "" : "false", vals[0]], ["true", vals[1]]], p[k]))); return; } }
    if (/^Mode \(int; 2 = set value/.test(fk)){ rows.push(teOptRow(q.name, tip, teOptSel("Mode", [[p.Mode === undefined ? "" : "0", vals[0] + (p.Mode === undefined ? "" : " (likely)")], ["1", vals[1] + " (likely)"], ["2", vals[2]]], p.Mode))); return; }
    if (/^Widget Action/.test(fk)){ const l = ["Value", "Press", "Release", "Double-Tap"], cur = p["Widget Action"];
      rows.push(teOptRow(q.name, tip, teOptSel("Widget Action", (cur === undefined ? [["", "(nothing stored)"]] : l.indexOf(cur) < 0 ? [[JSON.stringify(cur), cur]] : []).concat(l.map(v => [JSON.stringify(v), v])), cur))); return; }
    if (/^List/.test(fk) && a.act == "Switch Control Profile") return;   // the card has its own "Switch off" list
    if (/^List/.test(fk)){ const l = Array.isArray(p.List) && p.List.every(v => typeof v == "string") ? p.List : p.List === undefined ? [] : null;
      if (!l){ unknown.push(q.name); return; }
      rows.push(teOptRow(q.name, "One name per line." + (/F:/.test(fk) ? " F: = factory preset, U: = your own preset." : ""), `<textarea data-ow="List" data-ot="list" rows="${Math.min(8, Math.max(2, l.length))}" spellcheck="false">${esc(l.join("\n"))}</textarea>`)); return; }
    if (/Quantization \//.test(fk)){ const ks = Object.keys(p).filter(k => / Quantization$/.test(k) && typeof p[k] == "number");
      ks.forEach(k => rows.push(teOptRow(k + " (number)", "Loopy's own number; −1 and −2 are special settings whose meaning is not known", teOptNum(k, p[k])))); if (!ks.length) unknown.push(q.name); return; }
    if (fk == "Mode, Options"){ ["Mode", "Options"].forEach(k => rows.push(teOptRow(k + " (code)", "Loopy's own number; its meaning is not known", teOptNum(k, p[k], "", "int")))); return; }
    const k = q.name in p ? q.name : (fk && !/[\/+]/.test(fk) && /^[A-Za-z][A-Za-z0-9 ]*$/.test(fk.split(" (")[0].trim()) ? fk.split(" (")[0].trim() : "");
    if (!k){ unknown.push(q.name); return; }
    const v = p[k];
    if (q.type == "bool" && (v === undefined || typeof v == "boolean")) rows.push(teOptRow(q.name, tip, `<input type="checkbox" data-ow="${esc(k)}" data-ot="b"${v === true ? " checked" : ""}>`));
    else if (/^(number|int|time)$/.test(q.type) && (v === undefined || v === null || typeof v == "number")) rows.push(teOptRow(q.name, tip, teOptNum(k, v, "", q.type == "int" ? "int" : "n")));
    else if (q.type == "enum" && (v === undefined || typeof v == "number")) rows.push(teOptRow(q.name + " (code)", tip + ". Loopy's own number; which one is which is not known (" + vals.join(" / ") + ")", teOptNum(k, v, "", "int")));
    else if (q.type == "enum" && typeof v == "string") rows.push(teOptRow(q.name, tip, teOptSel(k, (vals.indexOf(v) < 0 ? [[JSON.stringify(v), v]] : []).concat(vals.map(z => [JSON.stringify(z), z])), v)));
    else unknown.push(q.name);
  });
  return {rows, unknown: unknown.filter((v, i) => unknown.indexOf(v) == i)};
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
function teProfHtml(a, key){
  const s = teProfState(a), proj = (RT.profiles || []).slice(), extra = s.off.filter(n => proj.indexOf(n) < 0);
  const opts = (s.to ? "" : `<option value="" selected>– choose –</option>`) + (!s.to || proj.indexOf(s.to) >= 0 ? "" : opt(s.to, s.to + " (not in project)", s.to)) + proj.map(n => opt(n, n, s.to)).join("");
  const row = (n, on, att, note) => `<label class="pitem"><input type="checkbox" ${att} ${on ? "checked" : ""}>${esc(n)}${note ? `<span>${esc(note)}</span>` : ""}</label>`;
  const rows = proj.map(n => n === s.to ? row(n, true, "disabled", "stays on") : row(n, s.off.indexOf(n) >= 0, `data-poff="${esc(n)}"`)).join("")
    + extra.map(n => row(n, true, `data-poffx="${esc(n)}"`, "not in project")).join("");
  const sum = s.off.length ? (s.off.length <= 2 ? s.off.join(", ") : s.off.length + " profiles") : "none";
  return `<label>Switch to</label><select data-pto>${opts}</select><label>Switch off</label><details class="pdrop" data-pdet="${esc(key)}"${teProfOpen[key] ? " open" : ""}><summary>${esc(sum)}</summary>`
    + `<div class="pbtns"><button class="tb tbs" data-poffall="1">Select all</button> <button class="tb tbs" data-poffall="0">Select none</button></div><div class="plist short">${rows}</div></details>`;
}
