
/* ---- v06.7/v06.8 patches: MIDI Mappings tab + controller map strip (coexist with 06.4) ----
   Design: 03_mockup/build/editor_v06_8.template.html (v06.8). The MIDI tab is the *editing surface*
   for hardware bindings, per widget; the controller map strip shows every binding per device with
   hover/click-to-pin. Edits stage in the 06.4 draft store (E.hwd); gesture changes, deletions and new
   bindings reach the file through the existing Push path (writer extensions in lp_push05.py).
   Nothing here is a second writer. Spec: D2 in PROJECT.md. */
const GEST_NAMES = ["Press","Toggle","Value","Hold","Double-Tap","Release","Long Press","Y-Value",
  "Clear Track","Clock Pause","Scene Activate","Show Track Editor","Track Merge","Track Parameter",
  "Track Play/Stop","Track Record/Stop","Trigger Widget"];
function parseBind(s){                 // real-editor string (lp_core): "<devname> <trig> → <Identifier>   [profile <prof>]"
  let profile = null, t = String(s||"").trim();
  const mb = t.match(/\[profile\s+([^\]]+)\]\s*$/);
  if (mb){ profile = mb[1].trim(); t = t.slice(0, mb.index).trim(); }
  const mg = t.match(/\s*→\s*(.+)$/);
  const gest = mg ? mg[1].trim() : null;
  if (mg) t = t.slice(0, mg.index).trim();
  t = t.trim();
  let key = null, j = null, device = null, subj = null;
  if (profile && gest){
    for (const b of HW){
      if (b.prof !== profile) continue;
      const act = (b.acts||[]).find(a => a.id === gest && b.trig && t.indexOf(b.trig) >= 0);
      if (act){ key = b.prof+"\u0000"+b.dev+"\u0000"+b.i; j = act.j; device = b.device; subj = act.subj; break; }
    }
  }
  return {key, j, gest, profile, ctrl: t, device, subj};
}
function midiBindings(uid){
  const it = itemByUid(uid); if (!it) return [];
  if (!E.midiBindings) E.midiBindings = {};
  if (!E.midiBindings[uid]){
    E.midiBindings[uid] = (it.midi||[]).map(s => { const b = parseBind(s);
      return {key: b.key, j: b.j, ctrl: b.ctrl, gest: b.gest, profile: b.profile, device: b.device, subj: b.subj, raw: s}; });
  }
  return E.midiBindings[uid];
}
function renderMidi(P){
  const items = [...sel].map(itemByUid).filter(Boolean);
  const showAll = (E.midiShowAll === true);
  const list = showAll ? itemsOf(cur) : (items.length ? items : []);
  const ctrls = E.midiCtrls || (E.midiCtrls = {});
  const devs = [...new Set(HW.map(b=>b.device))].sort();
  for (const d of devs) if (!(d in ctrls)) ctrls[d] = true;
  let h = `<h4>MIDI Mappings</h4>
    <div class="sub">${showAll ? "All widgets on this page" : (items.length ? (items.length>1 ? items.length+" widgets" : (items[0].label||KINDNAME[items[0].kind])) : "Nothing selected")} · new rows are not written until Push</div>
    <div style="display:flex;gap:10px;align-items:center;margin:6px 0 10px;flex-wrap:wrap">
      <label><input type="checkbox" id="midi-showall" ${showAll?"checked":""}> Show all on page</label>
      ${devs.map(d => `<label><input type="checkbox" class="midi-ctrl" data-dev="${esc(d)}" ${ctrls[d]?"checked":""}> ${esc(d)}</label>`).join("")}
      <span style="margin-left:auto"><button class="tb tbs" id="midi-addbind" title="Bindings are added and changed in the Controllers view">Controllers…</button></span>
    </div>`;
  if (E.hwBindMode){
    h += `<div class="draftbar"><b>Bind mode.</b> Click a control in the Controller map strip below to bind it to ${items.length===1?(items[0].label||KINDNAME[items[0].kind]):"the selected widget"}. Press Esc to cancel.</div>`;
  }
  if (!list.length){ h += `<div class="hint">Nothing selected. Select a widget, or tick "Show all on page".</div>`; P.innerHTML = h; wireMidi(P); return; }
  list.forEach(it => {
    const binds = midiBindings(it.uid).filter(b => {
      if (!b.device) return true;
      const on = ctrls[b.device];
      return on === undefined || on;
    });
    h += `<div class="pa" style="margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
        <b style="color:#ddd">${esc(it.label||KINDNAME[it.kind])}</b><span style="color:var(--dim);font-size:11px">#${it.id} · ${esc(it.kind)}</span>
      </div>`;
    if (!binds.length){
      h += `<div class="hint" style="margin:2px 0 6px">No MIDI bindings${devs.length?" (shown for the selected controllers)":""}.</div>`;
    } else binds.forEach((b, i) => {
      const gOpts = [...new Set([b.gest||"Press", ...GEST_NAMES])].map(g => `<option value="${esc(g)}"${g===b.gest?" selected":""}>${esc(g)}</option>`).join("");
      h += `<div class="drow" style="margin:3px 0" data-uid="${it.uid}" data-idx="${i}">
        <span style="font-size:12px;color:#ddd;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(b.raw||b.ctrl)}">${esc(b.ctrl||"?")}</span>
        <select data-gest disabled title="Change bindings in the Controllers view" style="width:92px;font-size:11px">${gOpts}</select>
        <button class="tb tbs" data-del title="Remove this binding">✕</button>
      </div>`;
    });
    h += `</div>`;
  });
  P.innerHTML = h;
  wireMidi(P);
}
function wireMidi(P){
  const sa = P.querySelector("#midi-showall"); if (sa) sa.onchange = e => { E.midiShowAll = e.target.checked; renderPanel(); };
  P.querySelectorAll(".midi-ctrl").forEach(c => c.onchange = e => { E.midiCtrls[c.dataset.dev] = e.target.checked; renderPanel(); });
  const addBtn = P.querySelector("#midi-addbind"); if (addBtn) addBtn.onclick = () => { const b = document.getElementById("cvbtn"); if (b) b.click(); };
  P.querySelectorAll("[data-uid]").forEach(row => {
    const uid = +row.dataset.uid, idx = +row.dataset.idx, b = midiBindings(uid)[idx] || {};
    const gs = row.querySelector("[data-gest]");
    if (gs){
      gs.onchange = () => {
        if (b.key != null && b.j != null && !b.new){
          E.hwd = E.hwd||{}; const k = b.key;
          E.hwd[k+"\u0000"+b.j] = {key: k, prof: b.profile, dev: HWB[k]?HWB[k].dev:null, i: HWB[k]?HWB[k].i:null, j: b.j,
            subj: String(b.subj==null?"":b.subj), gest: gs.value, ctrl: b.ctrl, device: b.device};
        }
        renderPanel();
      };
    }
    const del = row.querySelector("[data-del]");
    if (del) del.onclick = () => {
      if (b.key != null && b.j != null && !b.new){
        E.hwd = E.hwd||{}; const k = b.key;
        E.hwd[k+"\u0000"+b.j] = {key: k, prof: b.profile, dev: HWB[k]?HWB[k].dev:null, i: HWB[k]?HWB[k].i:null, j: b.j,
          subj: String(b.subj==null?"":b.subj), del: true, device: b.device};
      }
      midiBindings(uid).splice(idx,1); renderPanel();
    };
  });
}
document.addEventListener("keydown", e => { if (e.key==="Escape" && E.hwBindMode){ E.hwBindMode = false; renderPanel(); } });
let hwPin = null;
function hwEntries(){
  const m = {};
  itemsOf(cur).forEach(it => { (it.midi||[]).forEach(s => { const b = parseBind(s);
    if (b.key){ (m[b.key] = m[b.key]||[]).push({label: b.ctrl, color: it.color||"#888", uid: it.uid, key: b.key, gest: b.gest, profile: b.profile, raw: b.raw}); } }); });
  return m;
}
function cellHW(m, k){
  // 25_fixes: name the control ("note 32", "CC 48") and the widget(s) it drives, not the raw "<device> 90207f" string
  const es = m[k] || [], b = HWB[k] || {};
  const ctrl = b.trig ? hwTrig(b.trig) : ((es[0] && es[0].label) || k);
  const who = [...new Set(es.map(e => { const it = e.uid!=null ? itemByUid(e.uid) : null; return it ? (it.label || KINDNAME[it.kind] || "") : ""; }).filter(Boolean))].join(" / ");
  const tip = es.map(e => (e.gest||"") + (e.label ? "  ·  " + e.label : "")).join("\n");
  return `<div class="hc" style="--c:${es[0]?.color || "#666"}" data-k="${esc(k)}" title="${esc(tip)}"><span><b>${esc(ctrl)}</b>${who ? "<br>" + esc(who.slice(0,48)) : ""}</span></div>`;
}
function renderHW(){
  const box = document.getElementById("hw"); if (!box) return;
  const m = hwEntries();
  const byDev = {}; Object.keys(m).forEach(k => { const dn = (HWB[k]&&HWB[k].device)||"?"; (byDev[dn] = byDev[dn]||[]).push(k); });
  Object.keys(E.hwd||{}).concat(Object.keys(E.hw||{})).forEach(k => {
    const e = (E.hwd||{})[k] || (E.hw||{})[k];
    if (e && e.new && !m[k]){
      (m[k] = [{label: e.ctrl || (HWB[k]&&HWB[k].trig) || k, color:"#666", uid: e.uid, key: k, new: true}]);
      const dn = (HWB[k]&&HWB[k].device) || e.device || "?"; (byDev[dn] = byDev[dn]||[]).push(k);
    }
  });
  let h = "";
  Object.keys(byDev).sort().forEach(dn => {
    h += `<div class="hwbox"><h4>${esc(dn)} <small>${byDev[dn].length} binding(s)</small></h4><div class="hg">`;
    byDev[dn].forEach(k => h += cellHW(m, k));
    h += `</div><div class="hwnote">Hover a cell to see which widgets it drives on this page; click to pin.</div></div>`;
  });
  const others = [];
  itemsOf(cur).forEach(it => (it.midi||[]).forEach(s => { const b = parseBind(s); if (!b.key) others.push({label: it.label||"(no label)", raw: s}); }));
  if (others.length){
    h += `<div class="hwbox" style="max-width:420px"><h4>Other bindings <small>· on this project, no device key</small></h4><ul class="other">` +
      others.map(o => `<li><b>${esc(o.label)}</b>: ${esc(o.raw)}</li>`).join("") + `</ul></div>`;
  }
  box.innerHTML = h;
  box.querySelectorAll(".hc[data-k]").forEach(c => {
    const hl = () => { document.body.classList.toggle("dim", true);
      document.querySelectorAll("#canvas .w").forEach(el => el.classList.toggle("layerhit",
        (m[c.dataset.k]||[]).map(e=>e.uid).filter(Boolean).includes(el._it && el._it.uid))); };
    c.onpointerenter = hl;
    c.onpointerleave = () => { if (!hwPin){ markLayer(); } };
    c.onclick = () => {
      if (E.hwBindMode){
        const selItems = [...sel].map(itemByUid).filter(Boolean);
        if (!selItems.length){ toast("No widget selected", "Select a widget first, then click a hardware control to bind it."); return; }
        const target = selItems[0], b = HWB[c.dataset.k]||{};
        const bs = midiBindings(target.uid);
        bs.push({key: c.dataset.k, j: 0, gest: "Press", profile: b.prof||null, device: c.dataset.k,
                 ctrl: (m[c.dataset.k]||[{label:""}])[0].label||c.dataset.k, subj: "#"+target.uid, raw: c.dataset.k+" → Press", new: true, uid: target.uid});
        E.hwBindMode = false;
        toast("Bound", (m[c.dataset.k]||[{label:""}])[0].label+" → "+(target.label||KINDNAME[target.kind])+" (Press). Edit the gesture in the MIDI tab.");
        renderPanel(); renderHW();
        return;
      }
      hwPin = (hwPin === c.dataset.k) ? null : c.dataset.k;
      renderHW();
      if (hwPin){ hl(); document.querySelectorAll("#canvas .w").forEach(el => el.classList.toggle("layerhit",
        (m[hwPin]||[]).map(e=>e.uid).filter(Boolean).includes(el._it && el._it.uid))); }
      else markLayer();
    };
  });
}
document.getElementById("showhw").onchange = e => { document.body.classList.toggle("showhw", e.target.checked); if (e.target.checked) renderHW(); };
