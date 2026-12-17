/* build 5, Part D: show / hide icons (key "hidden") for hardware inputs, AUv3 instruments, effects and MIDI plugins.
   The key is Loopy's per-item "button shown in the layout" flag. It is NOT moduleButtonAccessoryShown and NOT windowVisible. */
const MX_EYE_KINDS = ["HardwareAudioSource", "PluginAudioSource", "Effect", "PluginMIDISource"];
/* the state the editor shows: an existing row = its file value (a row without the key counts as shown, as the reader reports it);
   a NEW row is written hidden unless it was turned on */
function mxHiddenOf(id){ const o = mo(id); if (!o) return false; return isNewMx(id) ? o.hidden !== false : !!o.hidden; }
function mxEyeHTML(id){
  const o = mo(id); if (!o || !MX_EYE_KINDS.includes(o.t)) return "";
  const hid = mxHiddenOf(id);
  const svg = hid
    ? `<svg viewBox="0 0 16 16" width="13" height="13"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.6"/></svg>`
    : `<svg viewBox="0 0 16 16" width="13" height="13"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>`;
  return `<button class="eye ${hid ? "off" : "on"}" data-eye="${id}" title="${hid ? "Hidden on the iPad pages" : "Shown on the iPad pages"}">${svg}</button>`;
}
function mxEyeToggle(id){ mxSet(id, {hidden: !mxHiddenOf(id)}); }
/* every item of the four kinds that exists now: strips AND effects, also those on collapsed rows / sections */
function mxEyeItems(){
  const out = [];
  mxStrips().forEach(id => { if (MX_EYE_KINDS.includes(mo(id).t) && !isDelMx(id)) out.push(id); });
  allFx().forEach(id => { const o = mo(id); if (o && o.t === "Effect" && !isDelMx(id)) out.push(id); });
  return out;
}
function mxHideAll(){
  const ids = mxEyeItems().filter(id => !mxHiddenOf(id));
  if (ids.length) commit(() => ids.forEach(id => mxPut(id, {hidden: true})));
}
function mxHideAllSync(){ const b = document.getElementById("mxhideall"); if (b) b.disabled = !mxEyeItems().some(id => !mxHiddenOf(id)); }
(function(){
  const st = document.createElement("style");
  st.textContent = ".eye{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:16px;padding:0;margin:0 2px 0 0;background:none;border:1px solid transparent;border-radius:4px;cursor:pointer;vertical-align:middle}" +
    ".eye.on{color:var(--acc)}.eye.off{color:#6a6a74;opacity:.8}.eye:hover{border-color:#777}.r_ms .eye{width:20px;height:auto;align-self:stretch;margin:0}.fx .eye{width:13px;height:12px;margin:0 1px 0 0}.fx .eye svg{width:11px;height:11px}";
  document.head.appendChild(st);
  const _r = renderMixer;
  renderMixer = function(){ const r = _r.apply(this, arguments); mxHideAllSync(); return r; };
  const b = document.getElementById("mxhideall"); if (b) b.onclick = mxHideAll;
})();
