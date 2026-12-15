/* ---- 21_controller_remap R2 + R3: the Controllers view (data: window.LP_CTRL from lib\ctrl_view.py) ----
   Changes are DRAFTS in E.hwd (the 06.4 store): "set" entries = "this trigger now does exactly this".
   Apply -> E.hw -> the one save (lib\hw_set.py). Nothing here writes a file. */
(function(){
  const C = window.LP_CTRL;
  const anchor = document.getElementById("apply");
  if (!C || !anchor) return;
  const h = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const PAGE = {}; C.pages.forEach(p => PAGE[p.id] = p);
  const TG = {}; C.targets.forEach(t => TG[t.id] = t);
  const ORIG = {}; C.bindings.forEach(b => (ORIG[b.prof + "\u0000" + b.dev + "\u0000" + b.trig] = ORIG[b.prof + "\u0000" + b.dev + "\u0000" + b.trig] || []).push(b));
  const oldKey = "te.ctrl.oldpages." + ((window.TE && window.TE.stem) || "");
  let oldPages = new Set();
  try { oldPages = new Set(JSON.parse(localStorage.getItem(oldKey) || "[]")); } catch (e) {}
  const FILE_PROFILES = [...new Set(C.files.map(f => f.prof))];
  let prof = FILE_PROFILES[0], device = null, picked = null;   // picked = control id, or "t#<trigger>" for a list row
  let managing = null;  // the Profiles panel: {ask: null | {what: "copy"|"rename"|"delete", name}, error}
  let pick = null;      // target picker: {gesture, trig, replace: spec index | null, specs, search, page}
  let moving = null;    // bulk "move old targets" preview: {rows: [...]}

  /* ---------- names and states ---------- */
  const KIND = {ButtonWidget: "Button", SliderWidget: "Slider", ButtonGridWidget: "Button grid", ClipSlicerWidget: "Clip slicer",
    XYPadWidget: "XY pad", SteppedDialWidget: "Stepped dial", RotaryEncoderWidget: "Rotary", Track: "Clip"};
  const isOld = id => oldPages.has(id) || (PAGE[id] && !PAGE[id].listed);
  const pageName = p => p.listed ? "page " + p.n + " " + p.title : "removed page " + p.title;
  const targetState = t => t.gone ? "gone" : t.page == null ? "other" : isOld(t.page) ? "old" : "page";
  const RANK = {other: 1, page: 2, old: 3, gone: 4};
  const TAG = {gone: "DELETED", old: "OLD PAGE", page: "", other: ""};
  const targetName = t => t.gone ? "deleted object #" + t.id : t.id == null ? t.name : (t.name || (KIND[t.type] || t.type) + " #" + t.id);
  const tgName = t => (t.type === "Track" ? "Clip " + (t.name ? "“" + t.name + "”" : "#" + t.id) + " (" + t.group + ")"
    : (KIND[t.type] || t.type) + (t.name ? " “" + t.name + "”" : " #" + t.id));
  const cellText = (t, wa) => { const m = /^Press#(\d+)$/.exec(wa || ""); if (!m || !t) return wa || "";
    return "cell " + (+m[1] + 1) + (t.cells[+m[1]] ? " “" + t.cells[+m[1]] + "”" : ""); };
  function resolve(subj){
    const m = /^#(\d+)(?::(.*))?$/.exec(subj || ""), t = m && TG[+m[1]];
    return t ? [{id: t.id, name: t.name, type: t.type, page: t.pageId, gone: false, param: m[2] || ""}] : null;
  }

  /* ---------- profiles: the file's own + staged create / rename / delete (E.hw "prof" entries) ---------- */
  const popKey = name => "prof\u0000" + name;
  const pops = () => Object.keys(E.hw || {}).filter(k => k.startsWith("prof\u0000")).map(k => E.hw[k]);
  function profileList(){                 // [{name, source (name in the file, or null), state, devices}]
    const ops = pops(), out = [];
    FILE_PROFILES.forEach(n => {
      const op = ops.find(o => o.prof === n && o.pop !== "new");
      if (op && op.pop === "delete") return;
      out.push({name: op ? op.to : n, source: n, state: op ? "renamed" : "", devices: null});
    });
    ops.filter(o => o.pop === "new").forEach(o => out.push({name: o.prof, source: o.from, state: "new", devices: o.devices}));
    out.forEach(p => { if (p.source != null) p.devices = C.files.filter(f => f.prof === p.source).map(f => f.dev); });
    return out;
  }
  const info = name => profileList().find(p => p.name === name);
  const sourceOf = name => { const p = info(name); return p ? p.source : name; };
  const MIDI_DEVS = C.midiDevices || [];  // 25_fixes: MIDI devices the project knows that no profile names yet
  const deviceName = dev => (C.files.find(f => f.dev === dev) || MIDI_DEVS.find(m => m.dev === dev) || {device: dev}).device;
  const hasEdits = name => Object.keys(Object.assign({}, E.hw || {}, E.hwd || {})).some(k => k.startsWith("set\u0000" + name + "\u0000"));
  function nameProblem(name, own){        // the same rules lib\profile_ops.py enforces at the save
    if (!/^[A-Za-z0-9][A-Za-z0-9 _.()+&,-]{0,59}$/.test(name) || /[ .]$/.test(name))
      return "Use 1–60 letters, digits, spaces or _ . ( ) + & , -  (not ending in a space or dot).";
    const low = name.toLowerCase();
    const taken = FILE_PROFILES.concat(profileList().map(p => p.name)).filter(n => n !== own).map(n => n.toLowerCase());
    return low === "internal" || low === "global" || taken.includes(low) ? "That name is already used or reserved." : "";
  }
  function setPop(key, entry){            // one undo step
    commit(() => { E.hw = E.hw || {}; delete E.hw[key]; if (entry) E.hw[popKey(entry.prof)] =
      Object.assign({device: "", act: "profile", subj: ""}, entry); });
  }
  function createProfile(name, from, devices){
    setPop(popKey(name), {pop: "new", prof: name, from, devices,
      label: "new profile “" + name + "”" + (from ? " (copy of “" + from + "”)" : " (empty)")});
  }
  function renameProfile(p, to){
    if (p.state === "new") {
      const e = E.hw[popKey(p.name)];
      commit(() => { delete E.hw[popKey(p.name)]; E.hw[popKey(to)] = Object.assign({}, e, {prof: to,
        label: "new profile “" + to + "”" + (e.from ? " (copy of “" + e.from + "”)" : " (empty)")}); });
    } else setPop(popKey(p.source), to === p.source ? null
      : {pop: "rename", prof: p.source, to, label: "rename profile “" + p.source + "” to “" + to + "”"});
  }
  function deleteProfile(p){
    if (p.state === "new") setPop(popKey(p.name), null);
    else setPop(popKey(p.source), {pop: "delete", prof: p.source, label: "delete profile “" + p.source + "”"});
  }
  // The one place that carries out Copy / Rename / Delete / New, for the list view (Profiles panel) AND the Controllers page
  // (window.CTRL_API.profileOps). Returns {error} (nothing changed) or {}. Each is one undo step and lands as a draft.
  function doProfileOp(what, p, value){
    const name = (value || "").trim();
    if (what === "delete") { deleteProfile(p); if (prof === p.name) prof = (profileList()[0] || {}).name; return {}; }
    if (what === "rename" && name === p.name) return {};
    let error = nameProblem(name, what === "rename" ? (name === p.source ? p.source : "") : "");
    if (what === "rename" && name === p.source) error = "";
    if (error) return {error};
    if (what === "copy") createProfile(name, p.source, null);
    else { renameProfile(p, name); if (prof === p.name) prof = name; }
    return {};
  }
  function doProfileNew(name, devices){
    const error = nameProblem(name, "") || (devices.length ? "" : "Tick at least one device.");
    if (error) return {error};
    createProfile(name, null, devices); return {};
  }

  /* ---------- the file's bindings + what is staged on top ---------- */
  const setKey = (pr, dev, trig) => "set\u0000" + pr + "\u0000" + dev + "\u0000" + trig;
  const staged = k => (E.hwd || {})[k] || (E.hw || {})[k] || null;
  const origActions = k => {              // k = "<profile as shown>\0dev\0trig"
    const cut = k.indexOf("\u0000"), source = sourceOf(k.slice(0, cut));
    return (ORIG[source + k.slice(cut)] || []).reduce((all, b) => all.concat(b.actions), []);
  };
  const identity = n => Array.from({length: n}, (_, j) => ({keep: j}));
  const MAKE = {trigger: "Trigger Widget", clip_play: "Track Play/Stop", clip_record: "Track Record/Stop", clip_clear: "Clear Track"};
  function describe(spec, orig){
    if (spec.keep != null) {
      const a = orig[spec.keep];
      return {id: a.id, subj: spec.subj != null ? spec.subj : a.subj, wa: spec.wa != null ? spec.wa : a.wa,
              targets: spec.subj != null ? (resolve(spec.subj) || a.targets) : a.targets};
    }
    return {id: MAKE[spec.make], subj: spec.subj, wa: spec.wa || "", targets: resolve(spec.subj) || []};
  }
  function parseTrig(t){
    const m = /^(?:([a-z]):)?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?(?:#([0-9a-f]+))?$/i.exec(t);
    if (!m) return null;
    const st = parseInt(m[2], 16), type = (st & 0xF0) === 0xB0 ? "cc" : (st & 0xF0) === 0xC0 ? "pc" : "note";
    const g = {h: "hold", d: "double-tap", r: "turn / range"}[m[1] || ""] || (type === "cc" && !m[4] ? "turn / range" : "press");
    return {type, num: parseInt(m[3], 16), ch: (st & 0x0F) + 1, gesture: g, q: m[5] || ""};
  }
  function effective(pr, dev){            // every control binding of one device in one profile, staged changes included
    const keys = [], seen = new Set();
    const source = sourceOf(pr);
    C.bindings.forEach(b => { if (b.prof === source && b.dev === dev) { const k = setKey(pr, dev, b.trig).slice(4); if (!seen.has(k)) { seen.add(k); keys.push([k, b]); } } });
    const stagedKeys = Object.keys(Object.assign({}, E.hw || {}, E.hwd || {})).filter(k => k.startsWith("set\u0000" + pr + "\u0000" + dev + "\u0000"));
    stagedKeys.forEach(k => { const o = k.slice(4); if (!seen.has(o)) { seen.add(o); const e = staged(k); keys.push([o, {prof: pr, dev, trig: e.trig, msg: parseTrig(e.trig)}]); } });
    return keys.map(([o, b]) => {
      const orig = origActions(o), e = staged("set\u0000" + o), specs = e ? e.actions : identity(orig.length);
      return {key: "set\u0000" + o, trig: b.trig, msg: b.msg, orig, specs, changed: !!e,
              draft: !!(E.hwd || {})["set\u0000" + o], actions: specs.map(s => describe(s, orig))};
    });
  }
  function stateOf(list){
    let s = "other";
    list.forEach(b => b.actions.forEach(a => a.targets.forEach(t => { const x = targetState(t); if (RANK[x] > RANK[s]) s = x; })));
    return s;
  }
  const matches = (c, m) => m && c.num != null && m.type === c.kind && m.num === c.num && (c.ch == null || m.ch === c.ch);

  function summary(actions){
    return actions.length ? actions.map(a => a.id + (a.wa ? " (" + cellText(TG[(a.targets[0] || {}).id], a.wa) + ")" : "") + " → " +
      (a.targets.map(targetName).join(", ") || a.subj || "—")).join(" + ") : "binding removed";
  }
  function makeEntry(dev, trig, specs){
    const k = setKey(prof, dev, trig), orig = origActions(k.slice(4));
    return {set: true, prof, dev, trig, device, actions: specs, act: "controller", subj: "",
            label: (parseTrig(trig) || {}).gesture + ": " + summary(specs.map(s => describe(s, orig)))};
  }
  const isOriginal = (k, specs) => JSON.stringify(specs) === JSON.stringify(identity(origActions(k.slice(4)).length));
  function stage(changes){                // [{dev, trig, specs}] as ONE undo step
    commit(() => {
      E.hwd = E.hwd || {}; E.hw = E.hw || {};
      changes.forEach(c => {
        const k = setKey(prof, c.dev, c.trig);
        if (isOriginal(k, c.specs)) { delete E.hwd[k]; delete E.hw[k]; }
        else E.hwd[k] = makeEntry(c.dev, c.trig, c.specs);
      });
    });
    render();
  }
  function unstage(k){ commit(() => { delete (E.hwd || {})[k]; delete (E.hw || {})[k]; }); render(); }

  /* ---------- what a control can do ---------- */
  const isTurn = c => c.type === "knob" || c.type === "fader" || c.type === "pedal";
  const hx = n => n.toString(16).padStart(2, "0");
  function gesturesFor(c){
    if (!c || c.num == null || (c.kind !== "note" && c.kind !== "cc")) return [];
    if (isTurn(c)) return c.kind === "cc" ? ["turn / range"] : [];
    return c.kind === "note" ? ["press", "hold", "double-tap"] : ["press"];
  }
  // the trigger to use for a gesture: the one this control already has here, else a form seen in the file
  function triggerFor(c, gesture, list, dev){
    const have = list.filter(b => b.msg && b.msg.gesture === gesture);
    const status = hx((c.kind === "note" ? 0x90 : 0xB0) + (c.ch || 1) - 1), body = status + hx(c.num);
    if (have.length) { const full = have.find(b => b.trig === body + "7f"); return {trig: (full || have[0]).trig, note: ""}; }
    if (gesture === "press") return {trig: body + "7f", note: ""};
    if (gesture === "hold") return {trig: "h:" + body, note: ""};
    if (gesture === "double-tap") return {trig: "d:" + body, note: ""};
    const seen = {};
    C.bindings.forEach(b => { if (b.dev === dev && b.msg && b.msg.gesture === gesture && matches(c, b.msg)) seen[b.trig] = (seen[b.trig] || 0) + 1; });
    const best = Object.keys(seen).sort((x, y) => seen[y] - seen[x])[0];
    return best ? {trig: best, note: "Uses the same trigger text (" + best + ") as this knob in another profile. Check it on the iPad."}
      : {trig: body, note: "This knob has no binding anywhere in the file. The plain trigger form is used; check it on the iPad."};
  }
  const WA = {ButtonWidget: ["Press", "Release", "Long Press", "Double-Tap", "Hold"], SliderWidget: ["Value"], XYPadWidget: ["Y-Value"]};
  const waList = t => t.type === "ButtonGridWidget" || t.type === "ClipSlicerWidget" ? t.cells.map((_, n) => "Press#" + n) : (WA[t.type] || []);
  function defaultWa(t, gesture, current){
    const all = waList(t);
    if (current && all.includes(current)) return current;
    const want = gesture === "hold" ? ["Long Press", "Hold"] : gesture === "double-tap" ? ["Double-Tap"] : ["Press", "Release", "Long Press"];
    return want.find(w => all.includes(w) && t.gestures.includes(w)) || want.find(w => all.includes(w)) || all[0];
  }
  const WIDGETS_FOR_PRESS = ["ButtonWidget", "ButtonGridWidget", "ClipSlicerWidget"], WIDGETS_FOR_TURN = ["SliderWidget", "XYPadWidget"];
  const CLIP_IDS = ["Track Play/Stop", "Track Record/Stop", "Clear Track", "Track Parameter", "Show Track Editor"];
  // which targets the picker offers; null = this action cannot be re-pointed here
  function allowedTargets(){
    if (pick.replace == null) {
      return C.targets.filter(t => pick.gesture === "turn / range" ? WIDGETS_FOR_TURN.includes(t.type)
        : WIDGETS_FOR_PRESS.includes(t.type) || t.type === "Track");
    }
    const a = pick.action;
    if (a.id === "Trigger Widget") {
      const now = (a.targets[0] || {}).type || "";
      const was = now && !/Widget$/.test(now) ? now + "Widget" : now;          // file bindings carry short type names
      const group = pick.gesture === "turn / range" ? WIDGETS_FOR_TURN : WIDGETS_FOR_PRESS;
      return C.targets.filter(t => group.includes(t.type) || t.type === was);
    }
    return CLIP_IDS.includes(a.id) ? C.targets.filter(t => t.type === "Track") : null;
  }
  const canRetarget = a => /^#\d+(:[^,]*)?$/.test(a.subj || "") && (a.id === "Trigger Widget" || CLIP_IDS.includes(a.id));

  /* ---------- panels ---------- */
  function targetHtml(t){
    const s = targetState(t), pg = t.page == null ? null : PAGE[t.page];
    return `<div><b>${h(targetName(t))}</b>${t.param ? ` <span class="cvdim">· ${h(t.param)}</span>` : ""}
      <span class="cvdim">${t.id == null ? "" : h(t.type) + " #" + t.id}${pg ? " · " + h(pageName(pg)) : t.id != null && !t.gone ? " · not placed on a page" : ""}</span>
      ${TAG[s] ? `<span class="cvtag st-${s}">${TAG[s]}</span>` : ""}
      ${pg && pg.listed && TG[t.id] ? `<button type="button" class="cvmini" data-show="${t.id}">show on page</button>` : ""}</div>`;
  }
  function bindingHtml(b){
    const m = b.msg;
    return `<div class="cvitem"><div><b>${h(m ? m.gesture : "unknown trigger")}</b>
      <span class="cvdim">${m ? h(m.type.toUpperCase() + " " + m.num + " · channel " + m.ch) + " · " : ""}${h(b.trig)}</span>
      ${b.changed ? `<span class="cvtag cvchg">${b.draft ? "✎ draft" : "✓ applied, not saved"}</span>` : ""}</div>
      ${b.actions.length ? b.actions.map((a, n) => `<div style="margin-top:6px">${h(a.id)}${a.wa ? ` <span class="cvdim">· ${h(cellText(TG[(a.targets[0] || {}).id], a.wa))}</span>` : ""}
        ${a.targets.map(targetHtml).join("")}
        ${canRetarget(a) ? `<button type="button" class="cvmini" data-re="${h(b.trig)}" data-n="${n}">change target</button>` : ""}
        ${b.actions.length > 1 ? `<button type="button" class="cvmini" data-delact="${h(b.trig)}" data-n="${n}">remove this action</button>` : ""}</div>`).join("")
        : `<div class="cvdim">This binding will be removed.</div>`}
      <div style="margin-top:8px">${b.actions.length ? `<button type="button" class="cvmini" data-del="${h(b.trig)}">remove binding</button>` : ""}
        ${b.changed ? `<button type="button" class="cvmini" data-undo="${h(b.trig)}">revert to file</button>` : ""}</div></div>`;
  }
  function pickerHtml(){
    return `<h3>${pick.replace == null ? "Assign " + h(pick.gesture) : "Change target"} <button type="button" class="cvmini" id="cvback">cancel</button></h3>
      ${pick.replace == null && pick.replaces ? `<div class="cvwarn">Replaces what ${h(pick.gesture)} does now.</div>` : ""}
      ${pick.note ? `<div class="cvwarn">${h(pick.note)}</div>` : ""}
      <input id="cvsearch" placeholder="Search name, type or colour group" value="${h(pick.search)}">
      <select id="cvpage"><option value="">All current pages</option>${C.pages.filter(p => p.listed && !isOld(p.id)).map(p =>
        `<option value="${p.id}"${String(p.id) === pick.page ? " selected" : ""}>${p.n} ${h(p.title)}</option>`).join("")}</select>
      <div id="cvlist"></div>`;
  }
  function pickerRows(){
    const q = pick.search.trim().toLowerCase();
    const list = allowedTargets().filter(t => !isOld(t.pageId) && (!pick.page || String(t.pageId) === pick.page)
      && (!q || (tgName(t) + " " + t.group + " " + t.pos).toLowerCase().includes(q)));
    const cur = pick.action ? pick.action.wa : "";
    return `<div class="cvdim">${list.length} target(s)${list.length > 80 ? ", showing the first 80. Type to narrow down." : ""}</div>` + list.slice(0, 80).map(t => {
      let choose = "";
      if (t.type === "Track" && pick.replace == null) {
        const dflt = pick.gesture === "hold" ? "clip_record" : pick.gesture === "double-tap" ? "clip_clear" : "clip_play";
        choose = `<select data-how>${[["clip_play", "play / stop"], ["clip_record", "record / stop"], ["clip_clear", "clear"]]
          .concat(pick.allThree ? [["clip_all", "all three (replaces press, hold and double-tap)"]] : [])
          .map(o => `<option value="${o[0]}"${o[0] === dflt ? " selected" : ""}>${o[1]}</option>`).join("")}</select>`;
      } else if (t.type !== "Track" && (pick.replace == null || pick.action.id === "Trigger Widget") && waList(t).length) {
        const d = defaultWa(t, pick.gesture, cur), all = waList(t);
        choose = all.length > 1 ? `<select data-how>${all.map(w => `<option value="${h(w)}"${w === d ? " selected" : ""}>${h(cellText(t, w))}</option>`).join("")}</select>`
          : `<input type="hidden" data-how value="${h(all[0])}">`;
      }
      const p = PAGE[t.pageId];
      return `<div class="cvitem cvrow" data-t="${t.id}"><b>${h(tgName(t))}</b><div class="cvdim">page ${p.n} ${h(p.title)} · ${h(t.pos)}</div>
        ${choose} <button type="button" class="cvmini" data-use="${t.id}">use</button></div>`;
    }).join("");
  }
  function applyPick(id, how){
    const t = TG[id], subj = "#" + id;
    if (pick.replace != null) {
      const specs = pick.specs.map(s => Object.assign({}, s)), s = specs[pick.replace];
      const param = (/^#\d+(:.*)$/.exec(pick.action.subj) || [])[1] || "";
      const newSubj = subj + (pick.action.id === "Trigger Widget" ? "" : param);
      if (s.keep != null) { s.subj = newSubj; delete s.wa; if (how && how !== pick.origWa(s.keep)) s.wa = how; }
      else { s.subj = newSubj; if (s.make === "trigger") s.wa = how; }
      const c = {dev: pick.dev, trig: pick.trig, specs}; pick = null; stage([c]); return;
    }
    let changes;
    if (how === "clip_all") changes = [["press", "clip_play"], ["hold", "clip_record"], ["double-tap", "clip_clear"]]
      .map(x => ({dev: pick.dev, trig: pick.triggers[x[0]], specs: [{make: x[1], subj}]}));
    else changes = [{dev: pick.dev, trig: pick.trig, specs: [t.type === "Track" ? {make: how, subj} : {make: "trigger", subj, wa: how}]}];
    pick = null; stage(changes);
  }

  /* ---------- bulk: move old targets to a match on a current page ---------- */
  function moveRows(list){
    const rows = []; let none = 0;
    list.forEach(b => b.actions.forEach((a, n) => {
      const t = a.targets[0];
      if (a.targets.length !== 1 || !t || t.gone || t.page == null || !isOld(t.page) || !canRetarget(a) || b.specs[n].keep == null) return;
      const cell = /^Press#(\d+)$/.exec(a.wa || "");
      const cands = (C.twins[t.id] || []).filter(c => TG[c.id] && !isOld(TG[c.id].pageId) && (!cell || +cell[1] < TG[c.id].cells.length));
      if (!cands.length) { none++; return; }
      const exact = cands.filter(c => c.why === "same on-screen actions");
      rows.push({trig: b.trig, n, a, t, cands, choice: (exact[0] || cands[0]).id, tick: exact.length === 1});
    }));
    return {rows, none};
  }
  function moveHtml(){
    const nTick = moving.rows.filter(r => r.tick).length;
    return `<h3>Move old targets to current pages <button type="button" class="cvmini" id="cvback">cancel</button></h3>
      <div class="cvdim">Only suggestions. Ticked ones had exactly one match with the same on-screen actions; matches by name alone start unticked. ${moving.none} old target(s) in this profile have no match and are not listed.</div>
      <div style="margin:8px 0"><button type="button" class="tb primary" id="cvmovego" ${nTick ? "" : "disabled"}>Make ${nTick} draft change(s)</button></div>
      <table><tr><th></th><th>Control</th><th>Now (old)</th><th>Move to</th></tr>${moving.rows.map((r, i) => {
        const m = parseTrig(r.trig) || {};
        return `<tr><td><input type="checkbox" data-mt="${i}"${r.tick ? " checked" : ""}></td>
          <td>${h(m.gesture + " " + m.type + " " + m.num)}</td><td>${h(targetName(r.t))}<div class="cvdim">${h(pageName(PAGE[r.t.page]))}</div></td>
          <td><select data-mc="${i}">${r.cands.map(c => { const x = TG[c.id], p = PAGE[x.pageId];
            return `<option value="${c.id}"${c.id === r.choice ? " selected" : ""}>${h(tgName(x))} · page ${p.n} · ${h(x.pos)} · ${h(c.why)}</option>`; }).join("")}</select></td></tr>`;
      }).join("")}</table>`;
  }
  function moveGo(){
    const by = {};
    const list = effective(prof, moving.dev);
    moving.rows.filter(r => r.tick).forEach(r => {
      const b = list.find(x => x.trig === r.trig);
      const specs = by[r.trig] || (by[r.trig] = b.specs.map(s => Object.assign({}, s)));
      specs[r.n].subj = "#" + r.choice + ((/^#\d+(:.*)$/.exec(r.a.subj) || [])[1] || "");
    });
    const dev = moving.dev; moving = null;
    stage(Object.keys(by).map(trig => ({dev, trig, specs: by[trig]})));
  }

  /* ---------- the view ---------- */
  const root = document.createElement("div"); root.id = "cv"; document.body.appendChild(root);
  const devicesOf = pr => { const m = {}, p = info(pr); ((p && p.devices) || []).forEach(d => m[deviceName(d)] = d); return m; };

  /* ---------- the Profiles panel ---------- */
  function profilesHtml(){
    const list = profileList(), ask = managing.ask;
    const deleted = pops().filter(o => o.pop === "delete");
    const devs = [...new Set(C.files.map(f => f.dev).concat(MIDI_DEVS.map(m => m.dev)))];
    const rows = list.map((p, i) => {
      const refs = p.state !== "new" ? (C.switchRefs[p.source] || 0) : 0, busy = hasEdits(p.name);
      let form = "";
      if (ask && ask.name === p.name) {
        if (ask.what === "delete") form = `<div class="cvwarn" style="margin-top:6px">Delete “${h(p.name)}” with all its bindings?
            ${refs && p.state !== "new" ? ` ${refs} page-switch action(s) in the project name it; they are removed or updated.` : ""}</div>
          <button type="button" class="cvmini" data-ok>delete it</button> <button type="button" class="cvmini" data-no>cancel</button>`;
        else form = `<div style="margin-top:6px"><label>${ask.what === "copy" ? "Name of the copy" : "New name"}
            <input id="cvname" value="${h(ask.value)}" maxlength="60"></label>
          <button type="button" class="cvmini" data-ok>${ask.what}</button> <button type="button" class="cvmini" data-no>cancel</button></div>`;
        if (managing.error) form += `<div class="cvwarn">${h(managing.error)}</div>`;
      }
      return `<tr><td><b>${h(p.name)}</b>${p.state ? ` <span class="cvtag cvchg">${p.state}, not saved</span>` : ""}
          ${p.state === "renamed" ? `<div class="cvdim">was “${h(p.source)}”</div>` : ""}</td>
        <td>${p.devices.map(d => h(deviceName(d))).join("<br>")}</td><td>${refs || "—"}</td>
        <td><button type="button" class="cvmini" data-open="${i}">edit controls</button>
          <button type="button" class="cvmini" data-ask="copy" data-i="${i}"${busy || p.source == null ? " disabled" : ""}>copy…</button>
          <button type="button" class="cvmini" data-ask="rename" data-i="${i}"${busy ? " disabled" : ""}>rename…</button>
          <button type="button" class="cvmini" data-ask="delete" data-i="${i}"${busy ? " disabled" : ""}>delete…</button>
          ${busy ? `<div class="cvdim">Has unsaved control changes: save or revert them first.</div>` : ""}${form}</td></tr>`;
    }).join("");
    const none = !list.length;
    return `<h3>Profiles ${none ? "" : `<button type="button" class="cvmini" id="cvback">back to the controller</button>`}</h3>
      ${none ? `<div class="cvwarn">This project has no controller profiles yet. Make the first one under “New empty profile”${devs.length ? "" : " (first connect a controller in Loopy, see below)"}.</div>` : ""}
      <div class="cvdim">A copy takes the profile as it is saved in the file. Loopy decides which profile a page uses (its own setting).</div>
      <table style="margin-top:8px"><tr><th>Profile</th><th>Devices</th><th>Page-switch actions</th><th></th></tr>${rows}</table>
      ${deleted.length ? `<div class="cvwarn" style="margin-top:8px">Will be deleted at the save: ${deleted.map(o =>
        `${h(o.prof)} <button type="button" class="cvmini" data-restore="${h(o.prof)}">keep it</button>`).join(" ")}</div>` : ""}
      <h3 style="margin-top:18px">New empty profile</h3>
      <div class="cvitem"><label>Name <input id="cvnew" maxlength="60" value="${h(managing.newName || "")}"></label>
        <div style="margin:6px 0">${devs.length ? "" : `<span class="cvdim">No MIDI controller is known in this project.</span>`}${devs.map(d => `<label style="margin-right:12px"><input type="checkbox" data-nd="${h(d)}"
          ${/APC/.test(d) ? "checked" : ""}> ${h(deviceName(d))}</label>`).join("")}</div>
        <button type="button" class="tb tbs" id="cvcreate">Create</button>
        ${managing.newError ? `<div class="cvwarn">${h(managing.newError)}</div>` : ""}
        <div class="cvdim" style="margin-top:6px">Assign at least one control before saving: an empty profile is not written.</div></div>
      <h3 style="margin-top:18px">Adding a controller that is not listed</h3>
      <ol class="cvdim"><li>Connect it to the iPad.</li><li>In Loopy Pro, bind any one of its controls, in any profile of this project.</li>
        <li>Export the project and open that file here. The controller then appears in the device list.</li></ol>
      <div class="cvdim">The editor cannot add it alone, because the file stores an id for each controller that only Loopy knows. A picture is shown for the APC Key 25 and nanoKONTROL2 (also MPD232, Circuit Tracks and Continuum data files, untested); other devices are shown as a list.</div>`;
  }
  function wireProfiles(){
    const $ = s => root.querySelector(s), $$ = s => root.querySelectorAll(s), list = profileList();
    if ($("#cvback")) $("#cvback").onclick = () => { managing = null; render(); };
    $$("[data-open]").forEach(x => x.onclick = () => { prof = list[+x.dataset.open].name; managing = null; picked = null; render(); });
    $$("[data-ask]").forEach(x => x.onclick = () => {
      const p = list[+x.dataset.i], what = x.dataset.ask;
      managing.ask = {what, name: p.name, value: what === "copy" ? (p.name + " copy").slice(0, 60) : p.name};
      managing.error = ""; render();
    });
    $$("[data-restore]").forEach(x => x.onclick = () => { setPop(popKey(x.dataset.restore), null); render(); });
    if ($("[data-no]")) $("[data-no]").onclick = () => { managing.ask = null; managing.error = ""; render(); };
    if ($("#cvname")) { $("#cvname").oninput = e => managing.ask.value = e.target.value; $("#cvname").focus(); }
    if ($("[data-ok]")) $("[data-ok]").onclick = () => {
      const ask = managing.ask, p = list.find(x => x.name === ask.name), name = (ask.value || "").trim();
      const res = doProfileOp(ask.what, p, name);
      if (res.error) { managing.error = res.error; render(); return; }
      managing.ask = null; managing.error = ""; render();
    };
    $("#cvnew").oninput = e => managing.newName = e.target.value;
    $("#cvcreate").onclick = () => {
      const name = $("#cvnew").value.trim(), devices = [...$$("[data-nd]")].filter(x => x.checked).map(x => x.dataset.nd);
      managing.newError = doProfileNew(name, devices).error || "";
      if (managing.newError) { render(); return; }
      prof = name; device = null; picked = null; managing = null; render();
    };
  }

  function render(){
    const names = profileList().map(p => p.name);
    if (!names.includes(prof)) { prof = names[0]; picked = null; pick = null; moving = null; }
    if (!names.length && !managing) managing = {ask: null};   // 25_fixes: no profile yet: the Profiles panel is the start
    const devMap = devicesOf(prof), devices = Object.keys(devMap).sort();
    if (!devices.includes(device)) { device = devices.find(d => C.pictures[d]) || devices[0]; picked = null; pick = null; moving = null; }
    const dev = devMap[device], all = dev ? effective(prof, dev) : [], pic = C.pictures[device];
    const used = new Set(), byControl = {};
    if (pic) pic.controls.forEach(c => {
      const list = all.filter(b => matches(c, b.msg));
      if (list.length) { byControl[c.id] = list; list.forEach(b => used.add(b)); }
    });
    const rest = all.filter(b => !used.has(b));
    const counts = {page: 0, other: 0, old: 0, gone: 0};
    all.filter(b => b.actions.length).forEach(b => counts[stateOf([b])]++);
    const nDraft = Object.keys(E.hwd || {}).length, nApplied = Object.keys(E.hw || {}).length;

    let draw = `<div class="cvwarn">No controller picture for this device yet. All its bindings are listed below.</div>`;
    if (pic) {
      const W = pic.draw.w, H = pic.draw.h;
      draw = `<div class="cvdraw" style="aspect-ratio:${W}/${H}">` + pic.controls.map(c => {
        const list = byControl[c.id], live = list ? list.filter(b => b.actions.length) : [], s = live.length ? stateOf(live) : "";
        const d = c.draw, changed = list && list.some(b => b.changed);
        const first = (live.find(b => b.msg && b.msg.gesture === "press") || live[0]);
        const text = first ? (first.actions[0].targets.length ? targetName(first.actions[0].targets[0]) : first.actions[0].id) : "";
        return `<button type="button" class="cvc ${c.type === "knob" ? "knob" : ""} ${s ? "st-" + s : ""} ${changed ? "chg" : ""} ${picked === c.id ? "sel" : ""}"
          data-c="${h(c.id)}" title="${h(c.label)} — right-click to assign" style="left:${d.x / W * 100}%;top:${d.y / H * 100}%;width:${d.w / W * 100}%;height:${d.h / H * 100}%">
          ${changed ? "<b>✎</b>" : TAG[s] ? `<b>${s === "gone" ? "DEL" : "OLD"}</b>` : ""}<span>${h(text)}</span></button>`;
      }).join("") + `</div>`;
    }
    const table = rest.length ? `<h3>${pic ? "Bindings that are not on the picture" : "Bindings"} (${rest.length})</h3>
      <table><tr><th>Trigger</th><th>Action</th><th>Target</th></tr>` + rest.map(b =>
        `<tr data-b="${h(b.trig)}"><td>${b.changed ? "✎ " : ""}${h(b.msg ? b.msg.gesture + " " + b.msg.type + " " + b.msg.num + " ch" + b.msg.ch : b.trig)}</td>
        <td>${h(b.actions.map(a => a.id).join(", ") || "binding removed")}</td><td>${b.actions.map(a => a.targets.map(targetHtml).join("")).join("")}</td></tr>`).join("") + `</table>` : "";

    let side = `<div class="cvdim">Click a control to see and change what it does. Right-click a control to assign it straight away.</div>`;
    if (pick) side = pickerHtml();
    else if (picked != null) {
      const isRow = String(picked).startsWith("t#");
      const list = isRow ? all.filter(b => "t#" + b.trig === picked) : (byControl[picked] || []);
      const ctl = !isRow && pic ? pic.controls.find(c => c.id === picked) : null;
      const gest = gesturesFor(ctl);
      side = `<h3>${h(ctl ? ctl.label : "Binding")}</h3>`
        + (gest.length ? `<div style="margin-bottom:10px">Assign: ${gest.map(g => `<button type="button" class="tb tbs" data-assign="${h(g)}">${h(g)}…</button>`).join(" ")}</div>` : "")
        + (list.length ? list.map(bindingHtml).join("") : `<div class="cvdim">Not bound in this profile.</div>`);
    }
    const mv = dev ? moveRows(all) : {rows: [], none: 0};

    const oldMain = root.querySelector(".cvmain"), top = oldMain ? oldMain.scrollTop : 0;
    const oldSide = root.querySelector(".cvside"), sideTop = oldSide ? oldSide.scrollTop : 0;
    root.innerHTML = `<div class="cvbar"><h2>Controllers</h2>
        <label>Profile <select id="cvprof">${names.map(p => `<option${p === prof ? " selected" : ""}>${h(p)}</option>`).join("")}</select></label>
        <button class="tb" id="cvprofiles">Profiles…</button>
        <label>Device <select id="cvdev">${devices.map(d => `<option${d === device ? " selected" : ""}>${h(d)}</option>`).join("")}</select></label>
        <button class="tb" id="cvmove" ${mv.rows.length ? "" : "disabled"}>Move old targets… (${mv.rows.length})</button>
        <span class="cvdim">Profiles saved only in the Loopy app (Global) are not in this file.</span>
        <span style="margin-left:auto"></span>
        ${nDraft ? `<button class="tb" id="cvapply">Apply ${nDraft} draft(s)</button>` : ""}
        ${nApplied && !nDraft ? `<button class="tb primary" id="cvsave">Save project</button>` : ""}
        <button class="tb" id="cvclose">Close (Esc)</button></div>
      <div class="cvpages"><span>Tick your old pages:</span>${C.pages.filter(p => p.listed).map(p =>
        `<label class="${oldPages.has(p.id) ? "old" : ""}"><input type="checkbox" data-pg="${p.id}"${oldPages.has(p.id) ? " checked" : ""}> ${p.n} ${h(p.title)}</label>`).join("")}
        ${C.pages.some(p => !p.listed) ? `<span class="cvdim">Pages no longer in the page list (${C.pages.filter(p => !p.listed).map(p => h(p.title)).join(" ")}) always count as old.</span>` : ""}</div>
      <div class="cvbody"><div class="cvmain">${managing ? profilesHtml() : moving ? moveHtml() : `
        <div class="cvlegend"><i class="st-page">on a page: ${counts.page}</i><i class="st-old">old page: ${counts.old}</i>
          <i class="st-gone">deleted target: ${counts.gone}</i><i class="st-other">no page (colour, bus, effect…): ${counts.other}</i></div>
        ${draw + table}`}</div>
      ${moving || managing ? "" : `<div class="cvside">${side}</div>`}</div>`;
    root.querySelector(".cvmain").scrollTop = top;
    if (!moving && !managing) root.querySelector(".cvside").scrollTop = pick ? 0 : sideTop;
    wire(all, pic, byControl, dev, mv);
  }

  function startAssign(ctl, gesture, list, dev){
    const t = triggerFor(ctl, gesture, list, dev), triggers = {};
    gesturesFor(ctl).forEach(g => triggers[g] = triggerFor(ctl, g, list, dev).trig);
    const existing = effective(prof, dev).find(b => b.trig === t.trig);
    pick = {gesture, trig: t.trig, dev, note: t.note, replace: null, replaces: !!(existing && existing.actions.length),
            triggers, allThree: gesturesFor(ctl).length === 3 && gesture === "press", search: "", page: ""};
    render();
  }
  function wire(all, pic, byControl, dev, mv){
    const $ = s => root.querySelector(s), $$ = s => root.querySelectorAll(s);
    const bind = trig => all.find(b => b.trig === trig);
    $("#cvclose").onclick = close;
    $("#cvprofiles").onclick = () => { managing = {ask: null}; pick = null; moving = null; render(); };
    $("#cvprof").onchange = e => { prof = e.target.value; picked = null; pick = null; moving = null; managing = null; render(); };
    $("#cvdev").onchange = e => { device = e.target.value; picked = null; pick = null; moving = null; render(); };
    $("#cvmove").onclick = () => { moving = Object.assign({dev}, mv); pick = null; managing = null; render(); };
    if ($("#cvapply")) $("#cvapply").onclick = () => { commit(applyHwd); render(); };
    if ($("#cvsave")) $("#cvsave").onclick = () => { close(); openApply(); };
    $$("[data-pg]").forEach(x => x.onchange = () => {
      const id = +x.dataset.pg; x.checked ? oldPages.add(id) : oldPages.delete(id);
      try { localStorage.setItem(oldKey, JSON.stringify([...oldPages])); } catch (e) {}
      moving = null; render();
    });
    if (managing) { wireProfiles(); return; }
    if (moving) {
      $("#cvback").onclick = () => { moving = null; render(); };
      $("#cvmovego").onclick = moveGo;
      $$("[data-mt]").forEach(x => x.onchange = () => { moving.rows[+x.dataset.mt].tick = x.checked; render(); });
      $$("[data-mc]").forEach(x => x.onchange = () => { const r = moving.rows[+x.dataset.mc]; r.choice = +x.value; r.tick = true; render(); });
      return;
    }
    $$("[data-c]").forEach(x => {
      x.onclick = () => { picked = x.dataset.c; pick = null; render(); };
      x.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        const ctl = pic.controls.find(c => c.id === x.dataset.c), g = gesturesFor(ctl)[0];
        picked = ctl.id; pick = null;
        if (g) startAssign(ctl, g, byControl[ctl.id] || [], dev); else render();
      };
    });
    $$("tr[data-b]").forEach(x => x.onclick = e => { if (!e.target.closest("[data-show]")) { picked = "t#" + x.dataset.b; pick = null; render(); } });
    $$("[data-show]").forEach(x => x.onclick = e => {
      e.stopPropagation();
      const it = BYID[String(x.dataset.show)];
      if (!it) { toast("Not on a page in the editor", "#" + x.dataset.show); return; }
      close(); cur = it.page; sel.clear(); sel.add(it.uid); afterChange();
    });
    $$("[data-assign]").forEach(x => x.onclick = () => {
      const ctl = pic.controls.find(c => c.id === picked);
      startAssign(ctl, x.dataset.assign, byControl[picked] || [], dev);
    });
    $$("[data-del]").forEach(x => x.onclick = () => stage([{dev, trig: x.dataset.del, specs: []}]));
    $$("[data-delact]").forEach(x => x.onclick = () => stage([{dev, trig: x.dataset.delact,
      specs: bind(x.dataset.delact).specs.filter((_, n) => n !== +x.dataset.n)}]));
    $$("[data-undo]").forEach(x => x.onclick = () => unstage(setKey(prof, dev, x.dataset.undo)));
    $$("[data-re]").forEach(x => x.onclick = () => {
      const b = bind(x.dataset.re), n = +x.dataset.n;
      pick = {gesture: (b.msg || {}).gesture, trig: b.trig, dev, replace: n, action: b.actions[n], specs: b.specs,
              origWa: j => b.orig[j].wa, search: "", page: ""};
      render();
    });
    if (pick) {
      const list = $("#cvlist");
      const fill = () => {
        list.innerHTML = pickerRows();
        list.querySelectorAll("[data-use]").forEach(u => u.onclick = () => {
          const how = u.closest(".cvrow").querySelector("[data-how]");
          applyPick(+u.dataset.use, how ? how.value : "");
        });
      };
      fill();
      $("#cvback").onclick = () => { pick = null; render(); };
      $("#cvsearch").oninput = e => { pick.search = e.target.value; fill(); };
      $("#cvpage").onchange = e => { pick.page = e.target.value; fill(); };
      $("#cvsearch").focus();
    }
  }

  function close(){ root.classList.remove("on"); pick = null; moving = null; managing = null; }
  // while the view is open the editor's keyboard shortcuts must not fire behind it; undo / redo still work here
  window.addEventListener("keydown", e => {
    if (!root.classList.contains("on")) return;
    e.stopImmediatePropagation();
    const k = e.key.toLowerCase(), typing = e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "checkbox";
    if (e.key === "Escape") { e.preventDefault(); if (pick || moving || managing) { pick = null; moving = null; managing = null; render(); } else close(); }
    else if ((e.ctrlKey || e.metaKey) && !typing && (k === "z" || k === "y")) {
      e.preventDefault(); (k === "y" || e.shiftKey) ? redo() : undo(); pick = null; moving = null; render();
    }
  }, true);

  const btn = document.createElement("button"); btn.className = "tb"; btn.id = "cvbtn";
  btn.textContent = "Controllers…";
  btn.title = "See and change what every pad, button and knob does in each controller profile";
  // 25_fixes: never greyed out: a project without profiles opens on the Profiles panel to make its first one
  if (!FILE_PROFILES.length) btn.title = "This project has no controller profiles yet: open to make the first one";
  btn.onclick = () => { root.classList.add("on"); render(); };
  anchor.parentNode.insertBefore(btn, anchor);

  /* ---------- R6: the bridge the Controllers v2 view (iframe /ctrl2) uses. Same drafts, same rules. ---------- */
  window.CTRL_API = {
    profileList, effective, describe, parseTrig, setKey, deviceName,
    devicesOf: pr => devicesOf(pr),
    // an action in words, as in the Actions tab ("Set Send → MON A · Source Mic · = 1"); "" = not readable, the caller shows the stored names
    words(a){ if (!a || !a.id || !a.params || !Object.keys(a.params).some(k => /^(Type|Action|Parameter|Constant|List|Message)$/.test(k))) return "";
      try { const p = Object.assign({}, a.params); if (a.wa && !("Widget Action" in p)) p["Widget Action"] = a.wa; return teActSum({n: 1, act: a.id, subj: a.subj || "", t: "Sequential", p}); } catch (e) { return ""; } },
    origActions: k => origActions(k),
    // changes: [{dev (file name), trig, specs}] -> E.hwd as ONE undo step; does not redraw the list view
    stageFor(pr, deviceLabel, changes){
      const sp = prof, sd = device;
      prof = pr; device = deviceLabel;
      try {
        commit(() => {
          E.hwd = E.hwd || {}; E.hw = E.hw || {};
          changes.forEach(c => {
            const k = setKey(pr, c.dev, c.trig);
            if (isOriginal(k, c.specs)) { delete E.hwd[k]; delete E.hw[k]; }
            else E.hwd[k] = makeEntry(c.dev, c.trig, c.specs);
          });
        });
      } finally { prof = sp; device = sd; }
    },
    // R6 page links: {scene: prof | null} staged in E.hw / E.hwd under "link\0<scene>"
    links(){ const out = {}; Object.keys(Object.assign({}, E.hw || {}, E.hwd || {})).forEach(k => {
      if (k.startsWith("link\u0000")) { const e = (E.hwd && k in E.hwd) ? E.hwd[k] : E.hw[k]; if (!e) return; out[e.scene] = e.prof; } }); return out; },
    // list: [{scene, prof (null = no link), label}] as ONE undo step; equal to the file = draft removed
    stageLinks(list){
      if (!list.length) return;
      commit(() => {
        E.hwd = E.hwd || {}; E.hw = E.hw || {};
        list.forEach(l => {
          const k = "link\u0000" + l.scene, f = (C.pageLinks || {})[l.scene];
          if ((l.prof || null) === (f || null)) { delete E.hwd[k]; delete E.hw[k]; }
          else E.hwd[k] = {link: true, scene: String(l.scene), prof: l.prof || null, device: "Internal", trig: "Select Scene:" + l.scene,
                           act: "page link", subj: "", label: l.label};
        });
      });
    },
    // Controllers page: New / Copy / Rename / Delete profile. Same functions as the list view, same drafts.
    profileOps: {
      info(name){ const p = info(name); if (!p) return null;
        return {name: p.name, source: p.source, state: p.state, busy: hasEdits(p.name), refs: p.state !== "new" ? (C.switchRefs[p.source] || 0) : 0}; },
      devices(){ return [...new Set(C.files.map(f => f.dev).concat(MIDI_DEVS.map(m => m.dev)))].map(d => ({dev: d, label: deviceName(d)})); },
      run: (what, name, value) => { const p = info(name); return p ? doProfileOp(what, p, value) : {error: "No profile selected."}; },
      create: (name, devices) => doProfileNew((name || "").trim(), devices || [])
    },
    // reload the Controllers page from the editor's state (after a profile change); `state` = {page, dev, prof} to come back to
    reopen(state){ window.CTRL_REOPEN = state || null; openV2(); },
    openList(pr){ closeV2(); if (pr) prof = pr; root.classList.add("on"); render(); },
    applyAndPush(){ closeV2(); commit(() => applyHwd()); teApplyAll(); },   // same sequence as every page: Apply to draft, then save from the top row
    close: () => closeV2()
  };
  // the v2 view lives in an iframe over the whole editor; it is reloaded on every open, so it always starts from E
  const v2 = document.createElement("div"); v2.id = "cv2";
  v2.style.cssText = "display:none;position:fixed;inset:0;z-index:9000;background:#111";
  document.body.appendChild(v2);
  function closeV2(){ v2.style.display = "none"; v2.innerHTML = ""; }
  function openV2(){ v2.innerHTML = '<iframe src="/ctrl2" style="border:0;width:100%;height:100%;display:block"></iframe>'; v2.style.display = "block"; }
  btn.onclick = () => openV2();
  btn.title = "Controllers: the page and the controller photo side by side; map, remap and edit the controller shapes";
})();
