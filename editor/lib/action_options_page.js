/* Action options in words (2026-12-14): the fields of an open action card, and the send / direction words of the folded line.
   Everything is read from and written to a.p (a.x for the value range), the parameters Loopy itself stores.
   Where the words come from:
     Action 1-5      set / nudge / toggle / save / restore; nothing stored = the control's own value is used (all Value / X / Y gestures)
     Type 0-3        0 (or nothing) toggle, 1 = the second word, 2 = the third, 3 = follows the button. Read from how real projects use it
                     (bus muted on Release = 1, unmuted on Press = 2, Hold / Toggle gestures = 3). A code that no project has shown yet
                     for that kind of action is marked "likely".
     Send N          slot N in the send list of the action's target (source, bus, colour)
   A field whose place in the file is not known is never offered for editing; it is named in one line below the fields. */
const TE_FOLLOW = "follows the button (on / off)";
const TE_DIR = { // catalog values[1] -> [verb for the folded line per code, codes seen in real projects]
  mute:   {w: ["Toggle mute", "Mute", "Unmute", "Mute on/off"], seen: [0, 1, 2, 3]},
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
function teOptSel(key, opts, cur){ // opts = [[json value or "" = nothing stored, label]]; a stored value that is not in the list is kept and shown
  const c = cur === undefined ? "" : JSON.stringify(cur); if (!opts.some(o => o[0] === c)) opts = [[c, c === "" ? "(nothing stored)" : "code " + c]].concat(opts);
  return `<select data-ow="${esc(key)}" data-ot="j">${opts.map(o => `<option value="${esc(o[0])}"${o[0] === c ? " selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;
}
function teOptNum(key, cur, ph, ty){ return `<input type="number" step="${ty == "int" ? "1" : "any"}" data-ow="${esc(key)}" data-ot="${ty || "n"}" value="${typeof cur == "number" && isFinite(cur) ? cur : ""}" placeholder="${esc(cur === null || cur === -Infinity ? "−∞ (silent)" : ph || "nothing stored")}">`; }
function teOptFields(a, r){ // -> {rows: [html], unknown: [names]}
  const p = a.p || {}, x = a.x || {}, rows = [], unknown = [], codes = {};
  const adj = teSIsAdjust(r) ? (typeof p.Action == "number" ? p.Action : 0) : null;   // 0 = the control's own value
  teOptPs(r).forEach(q => {
    const fk = String(q.file_key || ""), vals = q.values || [], tip = q.desc || q.name;
    if (r.name == "Send MIDI Message" && q.name == "Message") return;
    if (/^Type or Action/.test(fk)){ const d = teDirOf(a, r);
      if (!d.key){ unknown.push(q.name + " (" + vals.join(" / ") + "; nothing stored = " + vals[0] + ")"); return; }
      const seen = (d.d && d.d.seen) || [0], lik = c => seen.indexOf(c) < 0 && d.code !== c ? " (likely)" : "";
      rows.push(teOptRow(q.name, tip, teOptSel(d.key, [[p[d.key] === undefined ? "" : "0", vals[0]], ["1", vals[1] + lik(1)], ["2", vals[2] + lik(2)], ["3", TE_FOLLOW + lik(3)]], p[d.key]))); return; }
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
function teOptionsHtml(a, r){
  if (!r) return "";
  const f = teOptFields(a, r); if (!f.rows.length && !f.unknown.length) return "";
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
