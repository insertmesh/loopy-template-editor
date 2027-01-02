/* Action list: collapse / expand per action, smart one-line text on a collapsed action, and the per-group buttons
   (Collapse all / Expand all / Copy all / Paste all / Duplicate all / Remove all). 2026-12-14.
   View state (TE_COL) never touches the draft. The group buttons change the draft only through the page's own functions
   (setDraft = one undo step; Paste all goes through smartPaste = one undo step, with the same colour/bus remap as the right-click paste).
   Function declarations only (hoisted): the first render can run before this block is reached. */
/* Every action card starts collapsed. Kept per widget + gesture: which actions the user has EXPANDED, {sig, open}.
   open[i] = action i is expanded; sig = what those actions looked like, so that after undo / redo or a change made elsewhere
   each mark finds its action again (an action that can't be found again is collapsed). sig null = teColOp has just moved the marks. */
function teColStore(){ return window.TE_COL || (window.TE_COL = {}); }
function teColKey(uid, g){ return uid + "|" + g; }
function teColActs(uid, g){ const B = draftOf(uid).find(b => b.g === g); return B ? B.a : []; }
function teColFp(a){ return JSON.stringify([a.act, a.subj || "", a.t || "", a.p || {}, a.o && Object.keys(a.o).length ? a.o : 0, a.x || 0]); }
function teColEntry(uid, g, acts){ // the marks of this group, laid over the actions it has now
  const st = teColStore(), k = teColKey(uid, g), s = st[k]; if (!s) return null;
  const fp = acts.map(teColFp);
  if (s.sig === null){ if (s.open.length !== fp.length){ delete st[k]; return null; } s.sig = fp; return s; }
  if (s.sig.length === fp.length && fp.every((f, j) => f === s.sig[j])) return s;
  const open = fp.map(() => null), used = new Set(), take = (j, i) => { open[j] = s.open[i]; used.add(i); };
  fp.forEach((f, j) => { if (s.sig[j] === f) take(j, j); });
  fp.forEach((f, j) => { if (open[j] !== null) return; const i = s.sig.findIndex((x, n) => x === f && !used.has(n)); if (i >= 0) take(j, i); });
  if (fp.length === s.sig.length) fp.forEach((f, j) => { if (open[j] === null && !used.has(j)) take(j, j); });   // changed in place
  s.open = open.map(x => !!x); s.sig = fp;
  return s;
}
function teColTidy(uid, g){ const st = teColStore(), k = teColKey(uid, g); if (st[k] && !st[k].open.some(Boolean)) delete st[k]; }
function teIsCol(uid, g, i){ const s = teColEntry(uid, g, teColActs(uid, g)); return !(s && s.open[i]); }
function teColSet(uid, g, i, on){ // on = collapsed
  const acts = teColActs(uid, g); let s = teColEntry(uid, g, acts);
  if (!s){ if (on) return; s = teColStore()[teColKey(uid, g)] = {sig: acts.map(teColFp), open: acts.map(() => false)}; }
  s.open[i] = !on; teColTidy(uid, g);
}
function teColAll(uid, g, n, on){ // on = collapse all
  const st = teColStore(), k = teColKey(uid, g);
  if (on || !n){ delete st[k]; return; }
  st[k] = {sig: teColActs(uid, g).map(teColFp), open: Array(n).fill(true)};
}
function teColOp(uid, g, op, i, count, acts){ // the marks follow their action when it is moved, duplicated, deleted or others are pasted in
  const st = teColStore(), k = teColKey(uid, g);
  if (op == "reset"){ delete st[k]; return; }                 // these actions are new: all collapsed
  const s = acts ? teColEntry(uid, g, acts) : st[k]; if (!s) return;
  const o = s.open, swap = (x, y) => { const v = !!o[x]; o[x] = !!o[y]; o[y] = v; };
  if (op == "up" && i > 0) swap(i, i - 1);
  else if (op == "down" && i < o.length - 1) swap(i, i + 1);
  else if (op == "dup") o.splice(i + 1, 0, false);
  else if (op == "del") o.splice(i, 1);
  else if (op == "ins") o.splice(i, 0, ...Array(count).fill(false));   // count actions put in at position i
  else return;
  s.sig = null;
}
function teColAdd(uid, g, acts){ // the user adds an action below `acts`: it opens expanded
  const s = teColEntry(uid, g, acts) || {open: acts.map(() => false)};
  s.open.push(true); s.sig = null; teColStore()[teColKey(uid, g)] = s;
}
function teColShowGhosts(uid, g){ // something points at the actions with a deleted target: show them
  teColActs(uid, g).forEach((a, i) => { if (subjGhostIds(a.subj).length) teColSet(uid, g, i, false); });
}
// timing -> symbol + the words the user sees. Stored values: Simultaneous (= "With last"), Sequential (= "After last"), Next Trigger (= "Next trigger").
const TE_TIM = { "Simultaneous": ["O", "With last"], "Sequential": ["↩", "After last"], "Next Trigger": ["→", "Next trigger"] };
function teTimWord(t){ return TE_TIM[t] ? TE_TIM[t][1] : String(t == null ? "" : t); }
function teTimSym(a){
  const m = TE_TIM[a.t]; return `<span class="atim" title="${esc(m ? m[1] : "Timing: " + (a.t || "?"))}">${esc(m ? m[0] : "?")}</span>`;
}

/* ---------------------------------------------------------------------------------------------------------------
   Smart text for a collapsed action, in Loopy's word order:  <verb> <target> <parameter> <value>, <ramp> · <other settings>
     "Unmute DrumFX" · "Assign Turnado A: Dry/Wet to 0, over 2 beats" · "Assign Drums Audio Send Audience" · "Send C4 (Note 60) to Primer 2"
   One rule for every action: the verb is Loopy's own action name (adjust-type actions say Assign / Nudge / Toggle ...),
   the target is looked up with the page's own lists (RT / OTYPE / colorById / pageName / ACT.names), the details come from the
   file keys the writer knows (value, ramp, list, MIDI message ...). Where an effect sits is in the tooltip. Sends are shown by name and directions in words
   (teParamName / teDirOf, action_options_page.js); an int code whose meaning is not known stays a code.
   --------------------------------------------------------------------------------------------------------------- */
function teSN(v){ // a number as short text
  if (typeof v != "number" || v !== v) return "";
  if (v === Infinity) return "∞"; if (v === -Infinity) return "−∞";
  return String(Math.round(v * 1000) / 1000);
}
function teSOwner(o){ return String(o || "").replace(/^(Bus|Colou?r|Input|AUv3):\s*/, ""); }
function teSMiss(id, what){ return {t: "⚠ missing " + (what || "target") + "", ghost: true, id: String(id)}; }
function teSHint(k){ return ({clip_specific: "clip", page: "page", bus: "bus", effect: "effect", effect_parameter: "effect", audio_source: "source", audio_source_parameter: "source",
  midi_source: "MIDI source", widget: "widget", color_specific: "color"})[k] || "target"; }
function teSObj(id, hint){ // one "#id" -> {t, ty, ghost?}; hint = the target kind's word, used when the object is gone
  const by = (arr) => (arr || []).find(x => String(x.id) == String(id)), ty = OTYPE[id];
  if (ty == "clip"){ const c = by(RT.clips); return c ? {t: c.name + " (" + pageName(c.page) + ")", ty} : teSMiss(id, "clip"); }
  if (ty == "page"){ const j = RT.pages.findIndex(x => String(x.id) == String(id)); return j >= 0 ? {t: pageName(j), ty} : teSMiss(id, "page"); }
  if (ty == "bus"){ const b = by(RT.buses); return b ? {t: b.name, ty} : teSMiss(id, "bus"); }
  if (ty == "effect"){ const e = by(RT.effects); return e ? {t: e.name + (e.on ? "" : " (off)"), ty, tip: e.owner ? "on " + teSOwner(e.owner) : ""} : teSMiss(id, "effect"); }
  if (ty == "source"){ const s = by(RT.sources); return s ? {t: s.name, ty} : teSMiss(id, "source"); }
  if (ty == "midisrc"){ const s = by(RT.midiSources); return s ? {t: s.name, ty} : teSMiss(id, "MIDI source"); }
  if (ty == "widget"){ const w = by(RT.widgets); return w ? {t: w.name + " (" + pageName(w.page) + ")", ty} : teSMiss(id, "widget"); }
  if (!/^\d+$/.test(String(id)) && typeof itemByUid == "function"){ const it = itemByUid(id); if (it) return {t: (it.label || "new " + (KINDNAME[it.kind] || it.kind || "widget")).toString(), ty: "widget"}; }
  const nm = (ACT.names || {})["#" + id];
  if (nm && !/⚠/.test(nm)) return {t: nm, ty: "other"};
  return teSMiss(id, hint || "target");
}
function teSOne(part, hint){ // one piece of a subject
  let m;
  if ((m = part.match(/^Group #(\w+)(:AUDIO)?$/))){ const c = colorById(m[1]);
    return c ? {t: c.name + (m[2] ? " Audio" : ""), ty: "colour", col: c.color} : teSMiss(m[1], "color"); }
  if ((m = part.match(/^#(\w+):(.*)$/))){ const o = teSObj(m[1], hint), p = m[2];
    const word = p === "" ? "(no parameter)" : teSendOf(p) ? teParamName({subj: "#" + m[1]}, p).replace("→ ", "") : teParName(m[1], p) || (/^\d+$/.test(p) ? "parameter " + p : p);
    const e = (RT.effects || []).find(x => String(x.id) == m[1]);   // a plugin parameter reads "Plugin: Parameter"
    const t = e && !o.ghost && o.t.indexOf(e.name) == 0 ? e.name + ": " + word + o.t.slice(e.name.length) : o.t + ": " + word;
    return Object.assign({}, o, {t: t}); }
  if ((m = part.match(/^#(\w+)$/))) return teSObj(m[1], hint);
  if (/^Play Group #/.test(part)) return {t: nameOfV3(part).replace(/^Play group /, ""), ty: "playgroup"};
  if (/^(Endpoint|Plugin):/.test(part)){ const o = (RT.midiOut || []).find(x => x.subj == part), nm = (ACT.names || {})[part];
    return o ? {t: o.name.replace(/^MIDI out:\s*/, ""), ty: "midiout"} : nm && !/^(Endpoint|Plugin):/.test(nm) ? {t: nm, ty: "midiout"} : {t: "⚠ MIDI target not found", ghost: true, ty: "midiout"}; }
  return {t: part, ty: "plain"};
}
const TE_FIXED_LABEL = {clip_left: "Clip left", clip_right: "Clip right", clip_above: "Clip above", clip_below: "Clip below", clip_all: "All clips", clip_this_gesture: "This clip", clip_next_tapped: "Next tapped clip", color_of_next_tapped_clip: "Color of next tapped clip"};
function teSFixed(s, k){ // "Next Tapped" / "Gesture Target" ... -> short label, or ""
  if (!s) return "";
  if (s.startsWith("[")) return KLABEL[s.slice(1, s.indexOf("]"))] || s;
  if (s.startsWith(TE_EMPTY_IN) || s === "Next Scene") return nameOfV3(s);
  const key = Object.keys(FIXED).find(x => FIXED[x] === s);
  return key ? (TE_FIXED_LABEL[key] || KLABEL[key] || s) : "";
}
function teSTargets(a, r, k, p){ // -> [{t, ty, col?, ghost?, fixed?}]
  const s = String(a.subj || "");
  if (k == "none") return [];
  if (s.startsWith("[")) return [{t: KLABEL[k] || s, ty: "fixed", fixed: true}];
  if (s.startsWith(TE_EMPTY_IN)) return [{t: nameOfV3(s), ty: "fixed", fixed: true}];
  if (s && Object.values(FIXED).indexOf(s) >= 0) return [{t: TE_FIXED_LABEL[k] || KLABEL[k] || s, ty: "fixed", fixed: true}];
  if (k == "control_profile" && s && !Number((p && p.Action) || 0)) return [{t: s, ty: "profile"}];   // enable exclusively: List = the profiles it switches off
  if (k == "control_profile"){ const seen = {}, out = [];
    [s].concat([].concat((p && p.List) || [])).forEach(x => { x = String(x == null ? "" : x); if (x && !seen[x]){ seen[x] = 1; out.push({t: x, ty: "profile"}); } });
    return out; }
  if (!s) return [];
  const parts = s.split(",").filter(Boolean);
  const hint = teSHint(k);
  if (parts.length && parts.every(x => /^(#|Group #|Play Group #)/.test(x))){
    const out = parts.map(x => teSOne(x, hint)), gh = out.filter(x => x.ghost), ok = out.filter(x => !x.ghost);
    if (gh.length > 1) ok.push({t: "⚠ " + gh.length + " " + hint + "s missing", ghost: true, ty: "missing", ids: gh.map(x => x.id)});
    else ok.push(...gh);
    return ok;
  }
  return [teSOne(s, hint)];
}
function teSNeeds(k){ return ["clip_specific", "color_specific", "play_group", "effect", "effect_parameter", "audio_source", "audio_source_parameter", "midi_source", "midi_send_target", "bus", "widget", "page", "control_profile"].indexOf(k) >= 0; }
function teSIsAdjust(r){ return !!(r && (r.parameters || []).some(q => q.name == "Action" && q.values && q.values.indexOf("assign") >= 0)); }
function teSVerb(a, r, k, p){ // -> {verb, par}: what it does, and the parameter it does it to ("" = none, or the target names it)
  const base = (r ? r.name : (a.act || "Action")).replace(/\s*\([^)]*\)\s*$/, "").trim();
  const dir = teDirWord(teDirOf(a, r)); if (dir) return {verb: (/^Mixer /.test(base) ? "Mixer: " : "") + dir, par: ""};
  const codes = {0: "Adjust", 1: "Assign", 2: "Nudge", 3: "Toggle", 4: "Save", 5: "Restore"}, ac = p.Action === undefined ? 0 : p.Action;
  if (teSIsAdjust(r) && codes[ac]){
    const pq = (r.parameters || []).find(q => /^Parameter/.test(q.file_key || ""));
    let what = p.Parameter === "" ? "(no parameter)" : typeof p.Parameter == "string" ? teParamName(a, p.Parameter) : pq && pq.values ? pq.values[0] : "";
    const pk = k == "effect_parameter" || k == "audio_source_parameter";
    if (!what && !/Parameter$/.test(base)) what = base.replace(/^Adjust\s+/i, "");
    else if (!what && !pk) what = "parameter";
    return {verb: codes[ac], par: what.replace("→ ", "")};
  }
  return {verb: base, par: ""};
}
const TE_NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function teSMidi(p){ // -> {msg, tip} of a stored MIDI message, or null: "C4 (Note 60)"; velocity and channel are in the tooltip
  const hex = p.Message; if (typeof hex != "string" || !/^[0-9a-fA-F]{4,6}$/.test(hex)) return null;
  if (p["Message Is Custom"] === true) return {msg: "custom message " + hex, tip: ""};
  const m = midiDecode(hex), ch = "ch " + m.ch;
  if (m.t == 8 || m.t == 9) return {msg: TE_NOTES[m.d1 % 12] + (Math.floor(m.d1 / 12) - 1) + " (Note " + (m.t == 8 ? "off " : "") + m.d1 + ")", tip: (m.d2 !== null ? "velocity " + m.d2 + " · " : "") + ch};
  const nm = {11: "CC", 12: "Program change", 14: "Pitch bend"}[m.t] || (MIDI_T[m.t] || "MIDI");
  return {msg: nm + " " + m.d1 + (m.d2 !== null && m.t != 12 ? " = " + m.d2 : ""), tip: ch};
}
function teSDetails(a, r, k, p){ // -> {val: the value ("to 0"), ramp: "over 2 beats", det: [the other settings]}
  const d = []; let val = "", ramp = "";
  const code = teSIsAdjust(r) ? p.Action : null;
  const vk = teValKind(a), num = x => typeof x == "number" || (vk == "db" && x === null), say = x => TE_VAL[vk] ? TE_VAL[vk].text(x) : teSN(x);
  if (num(p.Constant)){
    const v = say(p.Constant), alt = num(p["Constant Alternate"]) ? say(p["Constant Alternate"]) : "";
    if (v) val = code == 2 ? "by " + v : "to " + v + (code == 3 && alt ? " / " + alt : "");
  } else if (p.Constant === null) val = "to −∞";
  else if ((code == 1 || code == 2) && p.Constant === undefined) val = code == 2 ? "by 0" : "to 0";   // Loopy stores no value for 0
  else if (typeof p.Value == "number" && teSN(p.Value) !== "" && !(a.act == "Set Master Length" && p.Mode === 4)) val = "to " + teSN(p.Value);
  const x = a.x || {};
  if (x["Time Quantum Flags"] === 1 && x["Time Quantum"]) d.push("quantized " + teSN(x["Time Quantum"].value) + " " + String(x["Time Quantum"].unit || "").toLowerCase());
  else if (typeof x.Delay == "number" && x.Delay > 0) d.push("delay " + teSN(x.Delay) + (x["Delay Unit"] === 1 ? " s" : " beats"));
  ((r && r.parameters) || []).forEach(q => { const u = q.ui; if (!u || u.ui != "codes" || (u.only && u.only.in.indexOf(p[u.only.key] === undefined ? null : p[u.only.key]) < 0)) return;
    const v = p[u.key]; if (v === undefined || v === u.def_) return; const hit = u.codes.find(c => c[0] === v); if (hit && a.act != "Set Master Length") d.push(hit[1]); });
  const vr = x["Value Range"]; if (Array.isArray(vr) && vr.length == 2 && vr.every(v => typeof v == "number")) d.push("range " + teSN(vr[0]) + " to " + teSN(vr[1]));
  const dr = teDirOf(a, r); if (dr && !dr.d && dr.code) d.push((teTypeWords(dr) || dr.vals)[dr.code] || "code " + dr.code);
  if (typeof p.Position == "number" && teSN(p.Position) !== "") d.push("at " + teSN(p.Position));
  if (typeof p["Widget Action"] == "string" && p["Widget Action"]) d.push(gWord(p["Widget Action"]));
  if (typeof p["Source Track"] == "string" && p["Source Track"]){ const o = teSFixed(p["Source Track"]) || teSOne(p["Source Track"], "clip").t; d.push("from " + o); }
  ["Project", "Template"].forEach(key => { if (typeof p[key] == "string" && p[key]) d.push(key.toLowerCase() + " " + p[key]); });
  if (Array.isArray(p.List) && k != "control_profile" && p.List.length){
    const nm = p.List.map(x => String(x).replace(/^[FU]:/, "")), more = nm.length > 2 ? " +" + (nm.length - 2) : "";
    d.push((nm.length > 1 ? "presets " : "preset ") + nm.slice(0, 2).join(", ") + more);
  }
  if (typeof p["Ramp Duration"] == "number" && p["Ramp Duration"] > 0)
    ramp = "over " + teSN(p["Ramp Duration"]) + (p["Ramp Unit"] === 1 ? (p["Ramp Duration"] === 1 ? " beat" : " beats") : p["Ramp Unit"] === 0 ? " s" : "");
  if (p.Invert === true) d.push("inverted");
  const onoff = (key, v) => key + (v === true ? " on" : v === false ? " off" : ": " + (typeof v == "number" ? teSN(v) : v));   // settings whose name says more than the action's name
  const scal = v => typeof v == "boolean" || (typeof v == "number" && teSN(v) !== "") || (typeof v == "string" && v !== "");
  if (a.act == "Assign Clip Settings"){ const ks = Object.keys(p).filter(x => scal(p[x])); ks.slice(0, 3).forEach(x => d.push(onoff(x, p[x]))); if (ks.length > 3) d.push("+" + (ks.length - 3)); }
  else if (a.act == "Toggle Metronome") ["Sound", "Flash"].forEach(x => { if (typeof p[x] == "boolean") d.push(onoff(x, p[x])); });
  else if (a.act == "Clear Track" && p["Preserve Clock"] === true) d.push("Preserve Clock on");
  else if (a.act == "Set Master Length" && typeof p.Mode == "number"){ const w = {2: "set value", 4: "halve"}[p.Mode] || "code " + p.Mode; val = val ? w + " " + val : w; }
  if (p["All Channels"] === true) d.push("all channels");
  if (p["Save As New"] === true) d.push("as new");
  return {val, ramp, det: d};
}
// the line from its parts; a target that starts with the verb's last word does not repeat it ("Switch Page 2")
function teSLine(i, tg){
  let verb = i.head;
  const last = verb.split(" ").pop().toLowerCase();
  if (tg && verb.indexOf(" ") > 0 && String(tg).split(" ")[0].toLowerCase() === last) verb = verb.slice(0, -last.length - 1);
  return [verb, i.msg, tg && i.msg ? "to " + tg : tg, i.par, i.val].filter(Boolean).join(" ") + (i.ramp ? ", " + i.ramp : "") + (i.det.length ? " · " + i.det.join(" · ") : "");
}
// -> {head: the verb, msg, par, val, ramp, det, items:[{t, col?, ghost?}], shown, more, ghost, kind, tgText, tgFull, text (short), full (tooltip)}
function teSumInfo(a){
  const r = resolveR(a) || null, k = kindOf(a, r), p = a.p || {};
  const v = teSVerb(a, r, k, p), items = teSTargets(a, r, k, p), d = teSDetails(a, r, k, p), mid = teSMidi(p);
  const shown = items.slice(0, 2), more = Math.max(0, items.length - 2), ghost = items.some(x => x.ghost);
  const mk = (list, extra) => list.map(x => x.t).join(", ") + (extra || "");
  const tgText = items.length ? mk(shown, more ? " +" + more : "") : (teSNeeds(k) ? "⚠ no target chosen yet" : "");
  const tgFull = items.length ? mk(items.slice(0, 30), items.length > 30 ? " +" + (items.length - 30) : "") : tgText;
  const i = {head: mid && a.act == "Send MIDI" ? "Send" : v.verb, msg: mid ? mid.msg : "", par: v.par, val: d.val, ramp: d.ramp, det: d.det, items, shown, more, ghost, kind: k, tgText, tgFull};
  const tips = items.map(x => x.tip).filter((x, n, all) => x && all.indexOf(x) == n).concat(mid && mid.tip ? [mid.tip] : []);
  i.text = teSLine(i, tgText);
  i.full = teSLine(i, tgFull) + (tips.length ? "  [" + tips.join(" · ") + "]" : "") + (ghost ? "  — a target was deleted from the project" : "");
  return i;
}
function teActSum(a){ try { return teSumInfo(a).text; } catch (e) { return aName(a); } }
function teAsumHtml(a){ // the one-line summary of a collapsed action (colour swatch for colours, tooltip = full text)
  let i; try { i = teSumInfo(a); } catch (e) { const t = aName(a); return `<span class="asum" title="${esc(t)}">${esc(t)}</span>`; }
  const sw = x => x.col ? `<i class="sq" style="background:${esc(x.col)}"></i>` : "";
  let h = esc(teSLine(i, i.tgText));
  if (i.items.some(x => x.col)){   // the same line, with the color swatches before the color names
    let at = 0;
    i.shown.forEach(x => { const t = esc(x.t), n = x.col ? h.indexOf(t, at) : -1; if (n < 0) return; h = h.slice(0, n) + sw(x) + h.slice(n); at = n + sw(x).length + t.length; });
  }
  return `<span class="asum${i.ghost ? " asumg" : ""}" title="${esc(i.full)}">${h}</span>`;
}

/* ---------------------------------------------------------------------------------------------------------------
   Group buttons
   --------------------------------------------------------------------------------------------------------------- */
// what "Paste all" would add into group g of this widget: {acts, from} or {why} (why = the reason it is disabled)
function teGrpClip(g){
  const c = typeof ACLIP != "undefined" ? ACLIP : null;
  if (!c) return {why: "Nothing copied yet. Use Copy all on an action group (or right-click a widget → Copy actions)."};
  const bs = c.bindings || [];
  const src = bs.find(b => b.g === g) || (bs.length == 1 ? bs[0] : null);
  if (!src) return {why: bs.length ? "The copied actions belong to " + bs.length + " gestures (" + bs.map(b => gWord(b.g)).join(", ") + ") and none of them is \"" + gWord(g) + "\". Copy all on one group copies one gesture's actions; right-click → Paste actions pastes a whole copy." : "The copy holds no actions."};
  if (!src.a || !src.a.length) return {why: "The copied group has no actions."};
  return {acts: src.a, from: c.from, g: src.g};
}
function teGrpCopyOf(a, bIdx){ // an independent deep copy; remembers the saved action it came from so the writer can reuse that action's file data
  const c = JSON.parse(JSON.stringify(a));
  if (!c.src && bIdx != null && typeof c.n == "number" && c.n >= 1) c.src = [bIdx, c.n];
  return c;
}
function teGrpPasteInfo(g){
  const c = teGrpClip(g);
  if (c.why) return {ok: false, tip: c.why};
  return {ok: true, tip: "Add the " + c.acts.length + " copied action" + (c.acts.length > 1 ? "s" : "") + " (from \"" + c.from + "\"" + (c.g !== g ? ", gesture " + c.g : "") + ") to the end of this group. Color/bus remapping like the right-click paste."};
}
function teColBar(uid, g, n){
  const pi = teGrpPasteInfo(g), E0 = n < 1;
  const b = (attr, label, tip, dis) => `<button class="tb tbs" ${attr} title="${esc(tip)}"${dis ? " disabled" : ""}>${label}</button>`;
  return `<div class="acolbar"><span class="acg">` +
    b('data-acall="1"', "Collapse all", n < 2 ? "Needs two or more actions" : "Collapse every action of this group", n < 2) +
    b('data-acall="0"', "Expand all", n < 2 ? "Needs two or more actions" : "Expand every action of this group", n < 2) + `</span><span class="acg">` +
    b('data-agrp="copy"', "Copy all", E0 ? "This group has no actions to copy" : "Copy every action of this group, with all settings", E0) +
    b('data-agrp="paste"', "Paste all", pi.tip, !pi.ok) +
    b('data-agrp="dup"', "Duplicate all", E0 ? "This group has no actions to duplicate" : "Add a copy of every action below the group, in the same order", E0) +
    b('data-agrp="rm"', "Remove all", E0 ? "This group has no actions" : "Remove every action of this group (Ctrl+Z brings them back in one step; the gesture stays)", E0) + `</span></div>`;
}
function teGrpRefresh(P, g){ // the Paste all button follows the clipboard without a re-render
  const pi = teGrpPasteInfo(g), bt = P.querySelector('[data-agrp="paste"]');
  if (bt){ bt.disabled = !pi.ok; bt.title = pi.tip; }
  P.querySelectorAll("[data-apaste]").forEach(b => { b.disabled = !pi.ok; b.title = pi.ok ? "Paste below this action" : pi.tip; });
}
function teGrpDo(P, uid, g, op){
  const it = itemByUid(uid); if (!it) return;
  const B = draftOf(uid).find(b => b.g === g); if (!B) return;
  const lab = gLabel(it, g), n = B.a.length;
  if (op == "copy"){
    if (!n) return;
    copyActions(it, g);                       // the page's own copy: sets ACLIP (+ the widget's home for the colour/bus remap)
    if (typeof ACLIP != "undefined" && ACLIP) ACLIP.bindings.forEach(x => x.a.forEach(a => { if (!a.src && B.b != null && typeof a.n == "number" && a.n >= 1) a.src = [B.b, a.n]; }));
    toast("Copied " + n + " action" + (n > 1 ? "s" : ""), "Group \"" + lab + "\" of \"" + (it.label || "(no label)") + "\". Paste all adds them to any group, also on another widget or page.");
    teGrpRefresh(P, g); return;
  }
  if (op == "paste"){
    const c = teGrpClip(g); if (c.why) return toast("Can't paste here", c.why);
    const clip = Object.assign({}, ACLIP, {kind: it.kind, bindings: [{g: g, a: c.acts.map(a => teGrpCopyOf(a, null))}]});
    smartPaste([uid], "add", clip);          // one undo step; asks about remapping only when the copy came from another colour/bus
    return;
  }
  if (op == "dup"){
    if (!n) return;
    setDraft(uid, L2 => { const b = L2.find(x => x.g === g); if (!b) return; const add = b.a.map(a => teGrpCopyOf(a, b.b)); b.a.push(...add); });
    toast("Duplicated " + n + " action" + (n > 1 ? "s" : ""), "Copies added below the group \"" + lab + "\". Ctrl+Z = undo.");
    return;
  }
  if (op == "rm"){
    if (!n) return;
    setDraft(uid, L2 => { const b = L2.find(x => x.g === g); if (b) b.a = []; });
    toast("Removed " + n + " action" + (n > 1 ? "s" : ""), "Group \"" + lab + "\" is empty now (the gesture stays). Ctrl+Z = undo.");
  }
}
/* ---- one action: Copy puts it on the same clipboard as Copy all, Paste puts the clipboard's actions right below ---- */
function teActPasteBtn(g, i){
  const pi = teGrpPasteInfo(g);
  return `<button data-apaste="${i}" title="${esc(pi.ok ? "Paste below this action" : pi.tip)}"${pi.ok ? "" : " disabled"}>Paste</button>`;
}
function teActCopy(P, uid, g, i){
  const it = itemByUid(uid), B = it && draftOf(uid).find(b => b.g === g); if (!B || !B.a[i]) return;
  copyActions(it, g);                       // the page's own copy (with the widget's home for the color / bus remap), then cut down to this one action
  ACLIP.bindings = [{g: g, a: [teGrpCopyOf(B.a[i], B.b)]}];
  updateClipChip(); teGrpRefresh(P, g);
  toast("Action copied", "\"" + aName(B.a[i]) + "\" from \"" + (it.label || "(no label)") + "\".");
}
function teActPaste(uid, g, i){
  const it = itemByUid(uid), c = teGrpClip(g); if (!it) return;
  if (c.why) return toast("Can't paste here", c.why);
  openPick = null;
  smartPaste([uid], "add", Object.assign({}, ACLIP, {kind: it.kind, bindings: [{g: g, a: c.acts.map(a => teGrpCopyOf(a, null))}], at: i + 1}));
}
function teColWire(P, uid, B){
  P.querySelectorAll("[data-acopy]").forEach(b => b.onclick = () => teActCopy(P, uid, B.g, +b.dataset.acopy));
  P.querySelectorAll("[data-apaste]").forEach(b => b.onclick = () => teActPaste(uid, B.g, +b.dataset.apaste));
  const n = B.a.length;
  const apply = card => card.classList.toggle("collapsed", teIsCol(uid, B.g, +card.dataset.i));
  P.querySelectorAll(".acard[data-i]").forEach(card => {
    const b = card.querySelector("[data-ac]"); if (!b) return;
    const sync = () => { const c = card.classList.contains("collapsed"); b.textContent = c ? "▸" : "▾"; b.title = c ? "Expand this action" : "Collapse this action"; };
    apply(card); sync();
    b.onclick = e => { e.stopPropagation(); const i = +card.dataset.i, on = !teIsCol(uid, B.g, i); teColSet(uid, B.g, i, on); apply(card); sync(); };
  });
  P.querySelectorAll("[data-acall]").forEach(b => b.onclick = () => {
    teColAll(uid, B.g, n, b.dataset.acall == "1");
    P.querySelectorAll(".acard[data-i]").forEach(card => { apply(card); const bb = card.querySelector("[data-ac]"); if (bb){ const c = card.classList.contains("collapsed"); bb.textContent = c ? "▸" : "▾"; bb.title = c ? "Expand this action" : "Collapse this action"; } });
  });
  P.querySelectorAll("[data-agrp]").forEach(b => b.onclick = () => teGrpDo(P, uid, B.g, b.dataset.agrp));
}
