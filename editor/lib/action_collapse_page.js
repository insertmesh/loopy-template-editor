/* Action list: collapse / expand per action, smart one-line text on a collapsed action, and the per-group buttons
   (Collapse all / Expand all / Copy all / Paste all / Duplicate all / Remove all). 2026-12-14.
   View state (TE_COL) never touches the draft. The group buttons change the draft only through the page's own functions
   (setDraft = one undo step; Paste all goes through smartPaste = one undo step, with the same colour/bus remap as the right-click paste).
   Function declarations only (hoisted): the first render can run before this block is reached. */
function teColStore(){ return window.TE_COL || (window.TE_COL = {}); }
function teColKey(uid, g){ return uid + "|" + g; }
function teIsCol(uid, g, i){ const s = teColStore()[teColKey(uid, g)]; return !!(s && s.has(i)); }
function teColSet(uid, g, i, on){ const st = teColStore(), k = teColKey(uid, g); let s = st[k]; if (!s) s = st[k] = new Set(); if (on) s.add(i); else s.delete(i); if (!s.size) delete st[k]; }
function teColAll(uid, g, n, on){ const st = teColStore(), k = teColKey(uid, g); if (!on){ delete st[k]; return; } const s = new Set(); for (let i = 0; i < n; i++) s.add(i); st[k] = s; }
function teColOp(uid, g, op, i, count){ // the collapsed marks follow their action when it is moved, duplicated, deleted or others are pasted in
  const st = teColStore(), k = teColKey(uid, g), s = st[k]; if (!s) return;
  const has = x => s.has(x), out = new Set();
  if (op == "up" && i > 0){ s.forEach(x => out.add(x == i ? i - 1 : x == i - 1 ? i : x)); }
  else if (op == "down"){ s.forEach(x => out.add(x == i ? i + 1 : x == i + 1 ? i : x)); }
  else if (op == "dup"){ s.forEach(x => { out.add(x > i ? x + 1 : x); }); if (has(i)) out.add(i + 1); }
  else if (op == "del"){ s.forEach(x => { if (x < i) out.add(x); else if (x > i) out.add(x - 1); }); }
  else if (op == "dupall"){ s.forEach(x => { out.add(x); out.add(x + i); }); }   // i = how many actions the group had: the copies below keep the marks
  else if (op == "ins"){ s.forEach(x => { out.add(x >= i ? x + count : x); }); }   // count actions put in at position i
  else return;
  if (out.size) st[k] = out; else delete st[k];
}
// timing -> symbol + the words the user sees. Stored values: Simultaneous (= "With last"), Sequential (= "After last"), Next Trigger (= "Next trigger").
const TE_TIM = { "Simultaneous": ["O", "With last"], "Sequential": ["↩", "After last"], "Next Trigger": ["→", "Next trigger"] };
function teTimWord(t){ return TE_TIM[t] ? TE_TIM[t][1] : String(t == null ? "" : t); }
function teTimSym(a){
  const m = TE_TIM[a.t]; return `<span class="atim" title="${esc(m ? m[1] : "Timing: " + (a.t || "?"))}">${esc(m ? m[0] : "?")}</span>`;
}

/* ---------------------------------------------------------------------------------------------------------------
   Smart text for a collapsed action:  <what it does> · <target type> <target name(s)> · <the value that matters>
   One rule for every action: the verb is Loopy's own action name (adjust-type actions say Set / Nudge / Toggle + the parameter),
   the target is looked up with the page's own lists (RT / OTYPE / colorById / pageName / ACT.names), the details come from the
   file keys the writer knows (value, ramp, list, MIDI message ...). Sends are shown by name and directions in words
   (teParamName / teDirOf, action_options_page.js); an int code whose meaning is not known stays a code.
   --------------------------------------------------------------------------------------------------------------- */
function teSN(v){ // a number as short text
  if (typeof v != "number" || v !== v) return "";
  if (v === Infinity) return "∞"; if (v === -Infinity) return "−∞";
  return String(Math.round(v * 1000) / 1000);
}
function teSNorm(s){ return String(s).toLowerCase().replace(/colour/g, "color"); }
function teSOwner(o){ return String(o || "").replace(/^(Bus|Colou?r|Input|AUv3):\s*/, ""); }
function teSMiss(id, what){ return {t: "⚠ missing " + (what || "target") + "", ghost: true, id: String(id)}; }
function teSHint(k){ return ({clip_specific: "clip", page: "page", bus: "bus", effect: "effect", effect_parameter: "effect", audio_source: "source", audio_source_parameter: "source",
  midi_source: "MIDI source", widget: "widget", color_specific: "colour"})[k] || "target"; }
function teSObj(id, hint){ // one "#id" -> {t, ty, ghost?}; hint = the target kind's word, used when the object is gone
  const by = (arr) => (arr || []).find(x => String(x.id) == String(id)), ty = OTYPE[id];
  if (ty == "clip"){ const c = by(RT.clips); return c ? {t: c.name + " (" + pageName(c.page) + ")", ty} : teSMiss(id, "clip"); }
  if (ty == "page"){ const j = RT.pages.findIndex(x => String(x.id) == String(id)); return j >= 0 ? {t: pageName(j), ty} : teSMiss(id, "page"); }
  if (ty == "bus"){ const b = by(RT.buses); return b ? {t: b.name, ty} : teSMiss(id, "bus"); }
  if (ty == "effect"){ const e = by(RT.effects); return e ? {t: e.name + (e.owner ? " on " + teSOwner(e.owner) : "") + (e.on ? "" : " (off)"), ty, tip: e.owner} : teSMiss(id, "effect"); }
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
    return c ? {t: c.name + (m[2] ? " (audio part)" : ""), ty: "colour", col: c.color} : teSMiss(m[1], "colour"); }
  if ((m = part.match(/^#(\w+):(.*)$/))){ const o = teSObj(m[1], hint), p = m[2];
    return Object.assign({}, o, {t: o.t + " → " + (p === "" ? "(no parameter)" : /^\d+$/.test(p) ? "parameter " + p : p)}); }
  if ((m = part.match(/^#(\w+)$/))) return teSObj(m[1], hint);
  if (/^Play Group #/.test(part)) return {t: nameOfV3(part).replace(/^Play group /, ""), ty: "playgroup"};
  if (/^(Endpoint|Plugin):/.test(part)){ const o = (RT.midiOut || []).find(x => x.subj == part), nm = (ACT.names || {})[part];
    return o ? {t: o.name.replace(/^MIDI out:\s*/, ""), ty: "midiout"} : nm && !/^(Endpoint|Plugin):/.test(nm) ? {t: nm, ty: "midiout"} : {t: "⚠ MIDI target not found", ghost: true, ty: "midiout"}; }
  return {t: part, ty: "plain"};
}
const TE_FIXED_LABEL = {clip_all: "All clips", clip_this_gesture: "This clip", clip_next_tapped: "Next tapped clip", color_of_next_tapped_clip: "Colour of next tapped clip"};
function teSFixed(s, k){ // "Next Tapped" / "Gesture Target" ... -> short label, or ""
  if (!s) return "";
  if (s.startsWith("[")) return KLABEL[s.slice(1, s.indexOf("]"))] || s;
  const key = Object.keys(FIXED).find(x => FIXED[x] === s);
  return key ? (TE_FIXED_LABEL[key] || KLABEL[key] || s) : "";
}
function teSTargets(a, r, k, p){ // -> [{t, ty, col?, ghost?, fixed?}]
  const s = String(a.subj || "");
  if (k == "none") return [];
  if (s.startsWith("[")) return [{t: KLABEL[k] || s, ty: "fixed", fixed: true}];
  if (s && Object.values(FIXED).indexOf(s) >= 0) return [{t: TE_FIXED_LABEL[k] || KLABEL[k] || s, ty: "fixed", fixed: true}];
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
function teSNoun(items, k){
  const f = items[0]; if (!f || f.fixed) return "";
  const n = items.length > 1;
  const m = {clip: n ? "Clips" : "Clip", page: "Page", bus: "Bus", effect: "Effect", source: "Source", midisrc: "MIDI source", widget: "Widget", colour: "Colour",
    playgroup: "Play group", profile: n ? "Profiles" : "Profile", midiout: ""};
  if (f.ty in m) return m[f.ty];
  return ({project: "Project", midi_destination: "MIDI destination", midi_keyboard: "MIDI keyboard"})[k] || "";
}
function teSNeeds(k){ return ["clip_specific", "color_specific", "play_group", "effect", "effect_parameter", "audio_source", "audio_source_parameter", "midi_source", "midi_send_target", "bus", "widget", "page", "control_profile"].indexOf(k) >= 0; }
function teSIsAdjust(r){ return !!(r && (r.parameters || []).some(q => q.name == "Action" && q.values && q.values.indexOf("assign") >= 0)); }
function teSVerb(a, r, k, p){
  const base = (r ? r.name : (a.act || "Action")).replace(/\s*\([^)]*\)\s*$/, "").trim();
  const dir = teDirWord(teDirOf(a, r)); if (dir) return (/^Mixer /.test(base) ? "Mixer: " : "") + dir;
  const codes = {0: "Adjust", 1: "Set", 2: "Nudge", 3: "Toggle", 4: "Save", 5: "Restore"}, ac = p.Action === undefined ? 0 : p.Action;
  if (teSIsAdjust(r) && codes[ac]){
    const pq = (r.parameters || []).find(q => /^Parameter/.test(q.file_key || ""));
    let what = typeof p.Parameter == "string" ? teParamName(a, p.Parameter) : pq && pq.values ? pq.values[0] : "";
    const pk = k == "effect_parameter" || k == "audio_source_parameter";
    if (!what && !/Parameter$/.test(base)) what = base.replace(/^Adjust\s+/i, "");
    else if (!what && !pk) what = "parameter";
    return codes[ac] + (what ? " " + what : "");
  }
  return base;
}
function teSMidi(p){
  const hex = p.Message; if (typeof hex != "string" || !/^[0-9a-fA-F]{4,6}$/.test(hex)) return "";
  if (p["Message Is Custom"] === true) return "custom message " + hex;
  const m = midiDecode(hex), nm = {8: "Note off", 9: "Note on", 11: "CC", 12: "Program change", 14: "Pitch bend"}[m.t] || (MIDI_T[m.t] || "MIDI");
  return nm + " " + m.d1 + (m.d2 !== null && m.t != 12 ? " = " + m.d2 : "") + " · ch " + m.ch;
}
function teSDetails(a, r, k, p){
  const d = [], code = teSIsAdjust(r) ? p.Action : null;
  const vk = teValKind(a), num = x => typeof x == "number" || (vk == "db" && x === null), say = x => TE_VAL[vk] ? TE_VAL[vk].text(x) : teSN(x);
  if (num(p.Constant)){
    const v = say(p.Constant), alt = num(p["Constant Alternate"]) ? say(p["Constant Alternate"]) : "";
    if (v) d.push(code == 2 ? "by " + v : code == 3 ? (alt ? v + " / " + alt : v) : "= " + v);
  } else if (p.Constant === null) d.push("= −∞");
  else if ((code == 1 || code == 2) && p.Constant === undefined) d.push(code == 2 ? "by 0" : "= 0");   // Loopy stores no value for 0
  else if (typeof p.Value == "number" && teSN(p.Value) !== "") d.push("= " + teSN(p.Value));
  const vr = (a.x || {})["Value Range"]; if (Array.isArray(vr) && vr.length == 2 && vr.every(v => typeof v == "number")) d.push("range " + teSN(vr[0]) + " to " + teSN(vr[1]));
  const dr = teDirOf(a, r); if (dr && !dr.d && dr.code) d.push((teTypeWords(dr) || dr.vals)[dr.code] || "code " + dr.code);
  if (typeof p.Position == "number" && teSN(p.Position) !== "") d.push("at " + teSN(p.Position));
  if (typeof p["Widget Action"] == "string" && p["Widget Action"]) d.push(gWord(p["Widget Action"]));
  const mid = teSMidi(p); if (mid) d.push(mid);
  if (typeof p["Source Track"] == "string" && p["Source Track"]){ const o = teSFixed(p["Source Track"]) || teSOne(p["Source Track"], "clip").t; d.push("from " + o); }
  ["Project", "Template"].forEach(key => { if (typeof p[key] == "string" && p[key]) d.push(key.toLowerCase() + " " + p[key]); });
  if (Array.isArray(p.List) && k != "control_profile" && p.List.length){
    const nm = p.List.map(x => String(x).replace(/^[FU]:/, "")), more = nm.length > 2 ? " +" + (nm.length - 2) : "";
    d.push((nm.length > 1 ? "presets " : "preset ") + nm.slice(0, 2).join(", ") + more);
  }
  if (typeof p["Ramp Duration"] == "number" && p["Ramp Duration"] > 0)
    d.push("ramp " + teSN(p["Ramp Duration"]) + (p["Ramp Unit"] === 1 ? " beats" : p["Ramp Unit"] === 0 ? " s" : ""));
  if (p.Invert === true) d.push("inverted");
  if (p["All Channels"] === true) d.push("all channels");
  if (p["Save As New"] === true) d.push("as new");
  return d;
}
// -> {head, nounText, items:[{t, col?, ghost?}], shown, more, det, ghost, text (short), full (tooltip)}
function teSumInfo(a){
  const r = resolveR(a) || null, k = kindOf(a, r), p = a.p || {};
  const head = teSVerb(a, r, k, p), items = teSTargets(a, r, k, p), det = teSDetails(a, r, k, p);
  let noun = teSNoun(items, k);
  if (noun && teSNorm(head).indexOf(teSNorm(noun).replace(/s$/, "")) >= 0) noun = "";
  const shown = items.slice(0, 2), more = Math.max(0, items.length - 2), ghost = items.some(x => x.ghost);
  const mk = (list, extra) => (noun ? noun + " " : "") + list.map(x => x.t).join(", ") + (extra || "");
  let tgText = items.length ? mk(shown, more ? " +" + more : "") : (teSNeeds(k) ? "⚠ no target chosen yet" : "");
  let tgFull = items.length ? mk(items.slice(0, 30), items.length > 30 ? " +" + (items.length - 30) : "") : tgText;
  const tail = det.length ? " · " + det.join(" · ") : "";
  const tipOwner = items.filter(x => x.tip).map(x => x.tip)[0];
  return {head, noun, items, shown, more, det, ghost, kind: k, tgText, tgFull,
    text: head + (tgText ? " · " + tgText : "") + tail,
    full: head + (tgFull ? " · " + tgFull : "") + tail + (tipOwner ? "  [" + tipOwner + "]" : "") + (ghost ? "  — a target was deleted from the project" : "")};
}
function teActSum(a){ try { return teSumInfo(a).text; } catch (e) { return aName(a); } }
function teAsumHtml(a){ // the one-line summary of a collapsed action (colour swatch for colours, tooltip = full text)
  let i; try { i = teSumInfo(a); } catch (e) { const t = aName(a); return `<span class="asum" title="${esc(t)}">${esc(t)}</span>`; }
  const sw = x => x.col ? `<i class="sq" style="background:${esc(x.col)}"></i>` : "";
  let h = esc(i.head);
  if (i.tgText){
    h += " · ";
    if (i.items.length){ h += (i.noun ? esc(i.noun) + " " : "") + i.shown.map(x => sw(x) + esc(x.t)).join(", ") + (i.more ? " +" + i.more : ""); }
    else h += esc(i.tgText);
  }
  if (i.det.length) h += " · " + esc(i.det.join(" · "));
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
  return {ok: true, tip: "Add the " + c.acts.length + " copied action" + (c.acts.length > 1 ? "s" : "") + " (from \"" + c.from + "\"" + (c.g !== g ? ", gesture " + c.g : "") + ") to the end of this group. Colour/bus remapping like the right-click paste."};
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
    teColOp(uid, g, "dupall", n);
    toast("Duplicated " + n + " action" + (n > 1 ? "s" : ""), "Copies added below the group \"" + lab + "\". Ctrl+Z = undo.");
    return;
  }
  if (op == "rm"){
    if (!n) return;
    setDraft(uid, L2 => { const b = L2.find(x => x.g === g); if (b) b.a = []; });
    teColAll(uid, g, 0, false);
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
  const n = B.a.length, st = teColStore(), k = teColKey(uid, B.g), s = st[k];
  if (s){ [...s].forEach(x => { if (x >= n) s.delete(x); }); if (!s.size) delete st[k]; }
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
