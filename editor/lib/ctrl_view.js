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
  const FILE_PROFILES = [...new Set(C.files.map(f => f.prof))];
  let prof = FILE_PROFILES[0], device = null;   // the profile / device the staging functions work on (stageFor sets them for one call)

  /* ---------- names and states ---------- */
  const KIND = {ButtonWidget: "Button", SliderWidget: "Slider", ButtonGridWidget: "Button grid", ClipSlicerWidget: "Clip slicer",
    XYPadWidget: "XY pad", SteppedDialWidget: "Stepped dial", RotaryEncoderWidget: "Rotary", Track: "Clip"};
  const isOld = id => !!(PAGE[id] && !PAGE[id].listed);
  const pageName = p => p.listed ? "page " + p.n + " " + p.title : "removed page " + p.title;
  const targetState = t => t.gone ? "gone" : t.page == null ? "other" : isOld(t.page) ? "old" : "page";
  const RANK = {other: 1, page: 2, old: 3, gone: 4};
  const TAG = {gone: "DELETED", old: "OLD PAGE", page: "", other: ""};
  const targetName = t => t.gone ? "deleted object" : t.id == null ? t.name : (t.name || (KIND[t.type] || t.type) + " without name");
  const tgName = t => (t.type === "Track" ? "Clip " + (t.name ? "“" + t.name + "”" : "without name") + " (" + t.group + ")"
    : (KIND[t.type] || t.type) + (t.name ? " “" + t.name + "”" : " without name"));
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
      label: "new profile “" + name + "”" + (from ? " (duplicate of “" + from + "”)" : " (empty)")});
  }
  function renameProfile(p, to){
    if (p.state === "new") {
      const e = E.hw[popKey(p.name)];
      commit(() => { delete E.hw[popKey(p.name)]; E.hw[popKey(to)] = Object.assign({}, e, {prof: to,
        label: "new profile “" + to + "”" + (e.from ? " (duplicate of “" + e.from + "”)" : " (empty)")}); });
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
  function describe(spec, orig, k){
    if (spec.keep != null) {
      if (spec.from != null && k) orig = origActions(k.slice(0, k.lastIndexOf("\u0000") + 1) + spec.from);   // a mapping moved here: its action is on the other trigger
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
              draft: !!(E.hwd || {})["set\u0000" + o], actions: specs.map(s => describe(s, orig, o))};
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
      (a.targets.map(targetName).join(", ") || a.subj || "—")).join(" + ") : "mapping removed";
  }
  function makeEntry(dev, trig, specs){
    const k = setKey(prof, dev, trig), orig = origActions(k.slice(4));
    return {set: true, prof, dev, trig, device, actions: specs, act: "controller", subj: "",
            label: gWord((parseTrig(trig) || {}).gesture) + ": " + summary(specs.map(s => describe(s, orig, k.slice(4))))};
  }
  const isOriginal = (k, specs) => JSON.stringify(specs) === JSON.stringify(identity(origActions(k.slice(4)).length));
  const devicesOf = pr => { const m = {}, p = info(pr); ((p && p.devices) || []).forEach(d => m[deviceName(d)] = d); return m; };

  const btn = document.createElement("button"); btn.className = "tb"; btn.id = "cvbtn";
  btn.textContent = "Controllers…";
  btn.title = "See and change what every pad, button and knob does in each controller profile";
  const plb = document.getElementById("plbtn"), ldb = document.getElementById("btnload");   // top bar row 2: Undo, Redo, Controllers…, Plugins…, Load…
  const mxt = document.getElementById("temixtop"), at = plb || mxt || ldb || anchor; at.parentNode.insertBefore(btn, at);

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
            else { E.hwd[k] = makeEntry(c.dev, c.trig, c.specs); if (c.ctl) E.hwd[k].ctl = c.ctl; }   // v0.17: ctl = the control whose value moved this mapping
          });
          // build 6: a moved mapping says so in the Changes list (a move is never shown as a removed binding)
          const mw = t => { const m = parseTrig(t); return m ? (m.type === "cc" ? "CC " : m.type === "pc" ? "PC " : "Note ") + m.num + " · ch " + m.ch : t; };
          changes.forEach(c => {
            const f = (c.specs.find(s => s && s.from != null) || {}).from; if (f == null) return;
            const to = E.hwd[setKey(pr, c.dev, c.trig)], src = E.hwd[setKey(pr, c.dev, f)];
            if (to) { to.kid = pr + " · " + to.label; to.label = "moved from " + mw(f) + " to " + mw(c.trig) + " · " + to.label; }
            if (src && !src.actions.length) src.label = "moved to " + mw(c.trig);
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
    reopen(state){ window.CTRL_REOPEN = state || null; openV2(true); },
    // the page has no Apply of its own: its edits are staged at once and counted by the top row's Apply to draft
    batch(fn){ const n0 = undoS.length; try { fn(); } finally { if (undoS.length > n0 + 1) undoS.length = n0 + 1; } },   // several stagings = ONE undo step
    canUndo: () => undoS.length > v2floor,
    undo: () => undo(),
    pendingN: () => { try { return tePendingDiff().n; } catch (e) { return 0; } },
    appliedN: () => { try { return teAppliedCount(); } catch (e) { return 0; } },
    close: () => { if (typeof teNavClose === "function") teNavClose("ctrl"); else closeV2(); }   // build 7: back to the page you came from (lib\page_nav.js)
  };
  // the v2 view lives in an iframe over the whole editor; it is reloaded on every open, so it always starts from E
  const v2 = document.createElement("div"); v2.id = "cv2";
  v2.style.cssText = "display:none;position:fixed;inset:0;z-index:9000;background:#111";
  let v2floor = 0;   // the undo steps below this were made before the page opened: the page's Undo does not go back past them
  document.body.appendChild(v2);
  const outMark = f => { if (window.CTRL_API.outMark) window.CTRL_API.outMark(f); };   // set up by ctrl_numbers_page.js
  function closeV2(){ v2.style.display = "none"; v2.innerHTML = ""; outMark(false); }
  const fitV2 = () => { const t = document.getElementById("top"); v2.style.top = (t ? Math.ceil(t.getBoundingClientRect().bottom) : 0) + "px"; };   // the top row stays usable (Apply to draft)
  window.addEventListener("resize", () => { if (v2.style.display === "block") fitV2(); });
  function openV2(again){ outMark(!again); if (!again) v2floor = undoS.length; fitV2(); v2.innerHTML = '<iframe src="/ctrl2" style="border:0;width:100%;height:100%;display:block"></iframe>'; v2.style.display = "block"; }
  const openCtrl = () => { window.CTRL_REOPEN = window.CTRL_LAST || null; openV2(); };
  btn.onclick = openCtrl;
  // build 7: the page opens / closes through the one navigation function (lib\page_nav.js: teGo); these are the raw open / close it uses
  window.teCtrl = {isOpen: () => v2.style.display === "block", open: openCtrl,
    leave(){   // the keep path of the Close button: finish the typed value, stage what the page holds (flush), then close
      try { const w = v2.querySelector("iframe").contentWindow, a = w.document.activeElement; if (a && a !== w.document.body && a.blur) a.blur(); if (typeof w.flush === "function") w.flush(); } catch (e) {}
      closeV2(); }};
  // the editor's own Undo / Redo change what the page shows: the page is rebuilt from the editor's state, in the same place
  const _undo = undo, _redo = redo;
  const syncV2 = () => { if (v2.style.display === "block") { window.CTRL_REOPEN = window.CTRL_LAST || null; openV2(true); } };
  // the top row's Changes button, while the page is open: the page closes and the main page shows its Changes tab (staged edits stay)
  // (build 7: the Changes button closes the page through teGo, lib\page_nav.js)
  window.teSyncCtrl = syncV2;   // Cancel draft (draft_flow_page.js) redraws the open page too
  undo = function(){ const n = undoS.length; _undo.apply(this, arguments); if (undoS.length !== n) syncV2(); };
  redo = function(){ const n = redoS.length; _redo.apply(this, arguments); if (redoS.length !== n) syncV2(); };
  document.getElementById("undo").onclick = undo; document.getElementById("redo").onclick = redo;
  btn.title = "Controllers: the page and the controller photo side by side; map, remap and edit the controller shapes";
})();
