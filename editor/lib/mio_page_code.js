
/* ---- v06.7/v06.8 patches: MIDI Mappings tab + controller map strip (coexist with 06.4) ----
   Design: 03_mockup/build/editor_v06_8.template.html (v06.8). The MIDI tab is the *editing surface*
   for hardware bindings, per widget; the controller map strip shows every binding per device with
   hover/click-to-pin. Edits stage in the 06.4 draft store (E.hwd); gesture changes, deletions and new
   bindings reach the file through the normal save (writer extensions in lp_push05.py).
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
  /* the controllers loaded in the editor (the same list as the Controllers page) + any device that only a binding names, so no mapping is out of reach */
  const loaded = (window.LP_CTRL && (window.LP_CTRL.devNames || Object.keys(window.LP_CTRL.views || {}))) || [];
  const devs = [...new Set(loaded.concat(HW.map(b=>b.device)).filter(Boolean))].sort();
  if (E.midiDev && !devs.includes(E.midiDev)) E.midiDev = "";
  const selDev = E.midiDev || "";
  let h = `<h4>MIDI Mappings</h4>
    <div class="sub">${showAll ? "All widgets on this page" : (items.length ? (items.length>1 ? items.length+" widgets" : (items[0].label||KINDNAME[items[0].kind])) : "Nothing selected")} · new rows are not written until you save</div>
    <div style="display:flex;gap:10px;align-items:center;margin:6px 0 10px;flex-wrap:wrap">
      <label><input type="checkbox" id="midi-showall" ${showAll?"checked":""}> Show all on page</label>
      <select id="midi-dev"><option value="">All controllers</option>${devs.map(d => `<option value="${esc(d)}"${d===selDev?" selected":""}>${esc(d)}</option>`).join("")}</select>
      <span style="margin-left:auto"><button class="tb tbs" id="midi-addbind" title="Bindings are added and changed in the Controllers view">Controllers…</button></span>
    </div>`;
  if (!list.length){ h += `<div class="hint">Nothing selected. Select a widget, or tick "Show all on page".</div>`; P.innerHTML = h; wireMidi(P); return; }
  list.forEach(it => {
    const binds = midiBindings(it.uid).filter(b => {
      if (!b.device) return true;
      return !selDev || b.device === selDev;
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
  const dv = P.querySelector("#midi-dev"); if (dv) dv.onchange = e => { E.midiDev = e.target.value; renderPanel(); };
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
