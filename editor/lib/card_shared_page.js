/* v0.20 build 11 (TE-158, TE-159): the parts of an action card that the one-widget panel and the several-widgets panel share.
   The one-widget card draws one action; the several-widgets card draws the SAME functions for every widget's action and lays the results over each other:
   a control whose value differs shows "keep each" / "mixed" (a box that is on for only some is half-ticked), and a change runs the same handler on every
   action of the group, so only what was changed is written. */
function teMidiHtml(a){
  if (a.act != "Send MIDI") return "";
  a.p = a.p || {}; if (!a.p.Message) a.p.Message = "b00000";
  const m = midiDecode(a.p.Message);
  return `<label>MIDI message</label><div class="midi">
      <select data-m="t">${Object.entries(MIDI_T).map(([k,v])=>`<option value="${k}" ${k==m.t?"selected":""}>${v}</option>`).join("")}</select>
      <input type="number" min="1" max="16" data-m="ch" value="${m.ch}" title="Channel 1–16">
      <input type="number" min="0" max="127" data-m="d1" value="${m.d1}" title="Note / CC / program number">
      ${m.d2===null||m.t==12 ? `<input type="text" disabled value="—" title="No value byte in this message; Loopy probably fills it in">` : `<input type="number" min="0" max="127" data-m="d2" value="${m.d2}" title="Velocity / value">`}</div>
      <div class="hint" style="font-size:11px">type · channel · number · value — raw: <span data-raw>${esc(a.p.Message||"")}</span></div>`;
}
function teTimingHtml(a){ return `<label>Timing</label><select data-f="t">${ACT.timings.map(t=>`<option value="${esc(t)}" ${t==a.t?"selected":""}>${esc(teTimWord(t))}</option>`).join("")}</select>`; }
const teClipIds = s => String(s || "").split(",").filter(x => /^#\d+$/.test(x)).map(x => x.slice(1));

/* ---- lay the same controls of several actions over each other ---- */
const TE_CTL_RE = /<select\b[^>]*>[\s\S]*?<\/select>|<textarea\b[^>]*>[\s\S]*?<\/textarea>|<input\b[^>]*>/g;
function teCtlInfo(s){ // {tag, key, state, options} of one control; null = not a control that holds a value of its own (tick lists are handled where they are drawn)
  const tag = s.match(/^<(\w+)/)[1], open = s.match(/^<[^>]*>/)[0];
  const attrs = [...open.matchAll(/\s(data-[\w-]+)(?:="([^"]*)")?/g)].filter(x => !/^data-(ty|ot|fk|mix)$/.test(x[1]));
  if (!attrs.length || /^data-(clip|poff|poffx)$/.test(attrs[0][1])) return null;
  const key = attrs.map(x => x[1] + "=" + (x[2] || "")).join("|");
  if (tag == "select"){
    const options = [...s.matchAll(/<option\b([^>]*)>[\s\S]*?<\/option>/g)].map(x => ({html: x[0], value: (x[1].match(/\svalue="([^"]*)"/) || [])[1] || "", sel: /\sselected\b/.test(x[1].replace(/"[^"]*"/g, ""))}));
    return {tag, key, options, state: (options.find(o => o.sel) || {value: ""}).value};
  }
  if (tag == "textarea") return {tag, key, state: s.slice(open.length, -"</textarea>".length)};
  if (/\stype="checkbox"/.test(open)) return {tag: "check", key, state: /\schecked\b/.test(open.replace(/"[^"]*"/g, ""))};
  return {tag, key, state: (open.match(/\svalue="([^"]*)"/) || [])[1] || ""};
}
function teMixHtml(base, each){ // base = the markup to show, each = the same part drawn from every single action
  const maps = each.map(h => { const m = new Map(); (h.match(TE_CTL_RE) || []).forEach(s => { const c = teCtlInfo(s); if (c) m.set(c.key, c); }); return m; });
  return base.replace(TE_CTL_RE, s => {
    const c = teCtlInfo(s); if (!c) return s;
    const states = new Set(maps.map(m => m.has(c.key) ? m.get(c.key).state : "\u0001none")), n = states.size, mixed = n > 1;
    let open = s.match(/^<[^>]*>/)[0];
    if (c.tag == "select"){
      const have = new Set(c.options.map(o => o.value)); let more = "";
      maps.forEach(m => ((m.get(c.key) || {}).options || []).forEach(o => { if (!have.has(o.value)){ have.add(o.value); more += o.html.replace(/ selected\b(?=[^<]*>)/, ""); } }));
      let body = s.slice(open.length, -"</select>".length);
      if (mixed) body = `<option value="__mix" selected disabled>— keep each — · mixed (${n})</option>` + body.replace(/<option\b[^>]*>/g, o => o.replace(/ selected(?=[\s>])/g, ""));
      return open + body + more + "</select>";
    }
    if (!mixed) return s;
    if (c.tag == "check") return s.replace(/ checked(?=[\s>])/g, "").replace(/^<input/, `<input data-mix="1" title="mixed (${n})"`);
    open = open.replace(/\splaceholder="[^"]*"/, "");
    if (c.tag == "textarea") return open.replace(/^<textarea/, `<textarea placeholder="mixed (${n})"`) + "</textarea>";
    return open.replace(/\svalue="[^"]*"/, ' value=""').replace(/^<input/, `<input placeholder="mixed (${n})"`);
  });
}

/* ---- the several-widgets card ---- */
function teMultiVit(grp){ const pgs = [...new Set(grp.hits.map(h => h.it.page))]; return {uid: "multi", page: pgs.length == 1 ? pgs[0] : cur}; }
function teMultiKey(grp){ return `multi|${mSelG}|${grp.key}`; }
const teKindOfAct = a => kindOf(a, resolveR(a));
function teMultiTarget(grp){
  const vit = teMultiVit(grp), B = {g: mSelG}, acts = grp.hits.map(h => h.a), vals = [...new Set(acts.map(a => a.subj || ""))];
  const draw = (a, list) => targetUI(vit, B, a, grp.key, resolveR(a), list);
  const rows = a => String(a.subj || "").split(",").filter(Boolean).length;
  const oneKind = new Set(acts.map(teKindOfAct)).size == 1;
  const base = oneKind ? acts.reduce((x, y) => rows(y) > rows(x) ? y : x) : acts[0];
  let h = draw(base, oneKind ? acts : [base]), each = acts.map(a => draw(a, [a]));
  if (!oneKind) h = h.slice(0, h.indexOf("</select>") + 9).replace(' style="display:none"', "");   // the lists below depend on the target kind: pick one for all first
  h = teMixHtml(h, each);
  if (vals.length > 1) h += `<div class="mixed">mixed (${vals.length} values): ${esc(vals.map(v => grp.hits.filter(x => (x.a.subj || "") == v).map(x => SP_LBL(x.it)).join("+") + ": " + nameOfV3(v)).join(" · "))}</div>`
    + `<select data-mt data-tl="tg"><option value="">set for all…</option><optgroup label="Values on these widgets">${vals.map(v => `<option value="${esc(v)}">${esc(nameOfV3(v))}</option>`).join("")}</optgroup></select>`;
  return h;
}
function teMultiMidi(grp){
  if (!grp.hits.every(h => h.a.act == "Send MIDI")) return "";
  const copy = a => Object.assign({}, a, {p: Object.assign({}, a.p)}), acts = grp.hits.map(h => copy(h.a));
  const base = acts.reduce((x, y) => String((y.p || {}).Message || "").length > String((x.p || {}).Message || "").length ? y : x);
  const each = acts.map(teMidiHtml), raws = new Set(acts.map(a => a.p.Message));
  let h = teMixHtml(teMidiHtml(copy(base)), each);
  if (raws.size > 1) h = h.replace(/<span data-raw>[^<]*<\/span>/, `<span class="mixed">mixed (${raws.size})</span>`);
  return h;
}
function teMultiOptions(grp){
  const acts = grp.hits.map(h => h.a), subj = [...new Set([].concat(...acts.map(a => String(a.subj || "").split(",").filter(Boolean))))].join(",");
  const fields = a => { const r = resolveR(a); return r ? teOptFields(a, r, mSelG) : {rows: [], specs: [], unknown: []}; };
  const own = acts.map(fields), wide = acts.map(a => fields(Object.assign({}, a, {subj})));   // wide: every target's sends are offered
  const labels = [], tmpl = {};
  const most = {};   // the row with the most controls is drawn (a custom quantization has its length and unit)
  wide.forEach(f => f.specs.forEach((s, j) => { if (!(s.label in tmpl)) labels.push(s.label); if (!(s.ctl.length <= most[s.label])){ most[s.label] = s.ctl.length; tmpl[s.label] = f.rows[j]; } }));
  const rowOf = (f, l) => { const j = f.specs.findIndex(s => s.label == l); return j < 0 ? "" : f.rows[j]; };
  let h = labels.map(l => teMixHtml(tmpl[l], own.map(f => rowOf(f, l)))).join("");
  // "... on/off" stored on a gesture without on and off: shown when every action holds it, never offered to the others
  if (!acts.every(a => teOnOffBad(a, mSelG))) h = h.replace(/<option value="3"[^>]*>⚠[^<]*<\/option>/g, "");
  const unk = [...new Set([].concat(...own.map(f => f.unknown)))];
  return h || unk.length ? `<div class="opts">` + h + (unk.length ? `<div class="hint ounk">Only on the iPad: ${esc(unk.join(" · "))}</div>` : "") + `</div>` : "";
}
function teMultiRaw(grp){
  const acts = grp.hits.map(h => h.a), keys = [...new Set([].concat(...acts.map(a => teRawKeys(a, resolveR(a), mSelG))))];
  if (!keys.length) return "";
  const rows = keys.map(k => { const each = acts.map(a => a.p && k in a.p ? paramRows(a, [k]) : ""); return teMixHtml(each.find(x => x), each); }).join("");
  return `<details class="raw"><summary>Raw values in the file (${keys.length})</summary>${rows}</details>`;
}
function teMultiCard(grp, gi, items){
  const m = items.length, k = grp.hits.length, have = new Set(grp.hits.map(x => x.uid)), others = items.filter(it => !have.has(it.uid)), rep = grp.hits[0].a;
  const tim = grp.hits.map(h => teTimingHtml(h.a));
  const col = !grp.hits.some(h => !teIsCol(h.uid, mSelG, h.i));
  return `<div class="acard mcard${col?" collapsed":""}" data-g="${gi}"><div class="ah"><button class="tb tbs acol" data-ac title="${col?"Expand this action":"Collapse this action"}">${col?"▸":"▾"}</button>${teMultiSum(grp)}<b>${esc(aName(rep))}${grp.n>1?" ("+grp.n+")":""}</b><span class="${k==m?"spok":"spw"}" style="margin-left:auto">on ${k} of ${m}</span></div>
      <select data-mk title="Change the kind of this action on every widget that has it (target and timing are kept where the new kind has them)"><option value="">Change kind${k>1?" for all "+k:""}…</option>${spKindOptions(rep)}</select>
      ${k<m?`<div class="spg">has it: ${esc(grp.hits.map(x=>SP_LBL(x.it)).join(", "))}</div>`:""}
      ${teMultiTarget(grp)}${teMultiMidi(grp)}${teMultiOptions(grp)}${teMultiRaw(grp)}${teMixHtml(tim[0], tim)}
      <div class="acts" style="margin-top:6px"><button class="tb" data-mrm>Remove from ${k==1?esc(grp.hits[0].it.label||"this widget"):"all "+k}</button>${others.length?`<button class="tb" data-madd>Add to the other ${others.length}</button>`:""}</div></div>`;
}
function teMultiSum(grp){ // the one line of a collapsed shared card; what differs between the widgets says "mixed"
  const I = grp.hits.map(h => { try { return teSumInfo(h.a); } catch (e) { return {head: aName(h.a), tgText: "", det: [], full: aName(h.a), items: []}; } });
  if (I.every(i => i.full === I[0].full)) return teAsumHtml(grp.hits[0].a);
  const one = f => I.every(i => f(i) === f(I[0])) ? f(I[0]) : "mixed";
  const [head, msg, par, val, ramp] = ["head", "msg", "par", "val", "ramp"].map(k => one(i => i[k] || "")), det = one(i => i.det.join(" · "));
  const t = teSLine({head, msg, par, val, ramp, det: det ? [det] : []}, one(i => i.tgText));
  return `<span class="asum" title="${esc(grp.hits.map((h, j) => SP_LBL(h.it) + ": " + I[j].full).join("\n"))}">${esc(t)}</span>`;
}
function teMultiColWire(card, grp){ // the arrow of a shared card: expands / collapses the action on every widget that has it
  const b = card.querySelector("[data-ac]"); if (!b) return;
  b.onclick = e => { e.stopPropagation(); const col = !card.classList.contains("collapsed");
    grp.hits.forEach(h => teColSet(h.uid, mSelG, h.i, col));
    card.classList.toggle("collapsed", col); b.textContent = col ? "▸" : "▾"; b.title = col ? "Expand this action" : "Collapse this action"; };
}
function teMultiWire(card, grp){
  const t = card.querySelector("[data-mt]"); if (t) t.onchange = ()=>{ if (t.value) spSetTarget(grp, t.value); };
  const vit = teMultiVit(grp);
  teCardWire(card, {multi: true, acts: grp.hits.map(h => h.a), pickKey: teMultiKey(grp), page: vit.page, edit: fn => spEditGroup(grp, fn), target: v => spSetTarget(grp, v)});
}

/* ---- the handlers of a card. C = {multi, acts, pickKey, page, edit(fn(action)) = one undo step, target(subject), act(name)} ---- */
function teCardWire(card, C){
  const edit0 = C.edit;   // every change of a target made here takes the send along (TE-197)
  C = Object.assign({}, C, {edit: fn => edit0((a, B) => { const was = teSendWas(a); fn(a, B); teSendFollow(a, was); })});
  const on = (s, ev, fn)=>card.querySelectorAll(s).forEach(el=>el[ev] = ()=>fn(el));
  card.querySelectorAll("[data-mix]").forEach(el => { el.indeterminate = true; });
  const listed = ()=>RT.clips.filter(c=>pickPage<0||c.page==pickPage);
  const rowsOf = a => String(a.subj||"").split(",").filter(Boolean).map(x=>x.split(":"));
  const epEdit = fn => C.edit(a=>{ const rows = rowsOf(a), was = JSON.stringify(rows); fn(rows, a); if (JSON.stringify(rows) !== was) a.subj = rows.map(([o,p])=>o+":"+(p||"")).join(","); });
  const setClips = fn => C.edit(a=>{ const ids = String(a.subj||"").split(",").filter(x=>/^#\d+$/.test(x)), next = fn(ids); if (next.join(",") !== ids.join(",")) a.subj = next.join(","); });
  on("[data-f]","onchange", f=>{ const k = f.dataset.f; if (k=="act") return C.act(f.value); C.edit(a=>{ a[k] = f.value; }); });
  on("[data-tk]","onchange", f=>{ openPick = f.value=="clip_specific" ? C.pickKey : null; pickPage = -1;
    C.edit(a=>{ if (C.multi && teKindOfAct(a)===f.value) return; a.subj = defaultSubj(f.value); teProfCtx(a); }); });
  on("[data-subj]","onchange", f=>C.target(f.value));
  on("[data-pick]","onclick", ()=>{ openPick = openPick==C.pickKey ? null : C.pickKey; renderPanel(); });
  on("[data-pp]","onclick", bt=>{ pickPage = +bt.dataset.pp; renderPanel(); });
  on("[data-ponly]","onchange", cb=>{ pickPage = cb.checked ? C.page : -1; renderPanel(); });
  on("[data-pall]","onclick", bt=>{ const L = listed().map(c=>"#"+c.id), all = bt.dataset.pall=="1", every = pickPage<0;
    setClips(ids=>all ? [...new Set([...ids, ...L])] : every ? [] : ids.filter(x=>!L.includes(x))); });
  on("[data-clip]","onchange", cb=>{ const v = "#"+cb.dataset.clip; setClips(ids=>ids.includes(v)===cb.checked ? ids : cb.checked ? ids.concat([v]) : ids.filter(x=>x!=v)); });
  on("[data-col]","onclick", el=>C.edit(a=>{ const part = ((a.subj||"").match(/:AUDIO$/)||[""])[0]; a.subj = "Group #"+el.dataset.col+part; }));
  on("[data-part]","onchange", f=>C.edit(a=>{ a.subj = (a.subj||"").replace(/:AUDIO$/,"") + f.value; }));
  on("[data-ep]","onchange", f=>{ const j = +f.dataset.ep;
    epEdit(rows=>{ const r = rows[j]; if (!r || r[0] === f.value) return; r[1] = teKeepPar(r[0].slice(1), r[1] || "", f.value.slice(1)); r[0] = f.value; }); });
  on("[data-epp]","onchange", f=>epEdit(rows=>{ const r = rows[+f.dataset.epp]; if (!r) return; const v = teParPick(C.acts, r[0], f.value); if (v !== null) r[1] = v; }));
  on("[data-epdel]","onclick", bt=>epEdit(rows=>{ rows.splice(+bt.dataset.epdel,1); }));
  on("[data-epadd]","onclick", ()=>epEdit((rows, a)=>{ rows.push((defaultSubj(teKindOfAct(a))||"#0:").split(":")); }));
  on("[data-pto]","onchange", f=>C.edit(a=>{ if (String(a.subj||"") !== f.value) teProfSet(a, {to: f.value}); }));
  on("[data-poff],[data-poffx]","onchange", cb=>{ const name = cb.dataset.poff !== undefined ? cb.dataset.poff : cb.dataset.poffx;   // only this entry, per action
    C.edit(a=>{ const s = teProfState(a), has = s.off.indexOf(name) >= 0; if (cb.checked ? has || s.to === name : !has) return;
      teProfSet(a, {off: cb.checked ? s.off.concat([name]) : s.off.filter(x=>x!==name)}); }); });
  on("[data-poffall]","onclick", bt=>C.edit(a=>{ teProfSet(a, {off: bt.dataset.poffall=="1" ? teProfAll(a) : []}); }));
  on("[data-pdet]","ontoggle", d=>{ teProfOpen[d.dataset.pdet] = d.open; });
  on("[data-o]","onchange", f=>C.edit(a=>{ a.o=a.o||{}; const val = f.dataset.ty=="b" ? f.checked : f.dataset.ty=="n" ? parseFloat(f.value) : f.value;
    a.o[f.dataset.o] = val; if (f.dataset.fk && !(typeof val=="number" && isNaN(val))){ a.p = a.p||{}; a.p[f.dataset.fk] = val; } }));
  on("[data-ow]","onchange", f=>C.edit(a=>{ teOptWrite(a, f.dataset.ow, f.dataset.ot, f); }));
  on("[data-k]","onchange", f=>{ let bad = false; C.edit(a=>{ if (!teRawWrite(a, f.dataset.k, f.dataset.ty, f)) bad = true; }); if (bad) toast("Not valid JSON", f.dataset.k+" kept its old value"); });
  on("[data-m]","onchange", f=>C.edit(a=>{ if (a.act!="Send MIDI") return; const was = (a.p||{}).Message || "b00000", m = midiDecode(was); m[f.dataset.m] = parseInt(f.value)||0;
    if (C.multi && midiEncode(m) === was) return; teMidiSet(a, f.dataset.m, f.value); }));
}
/* the "Paste" buttons follow the clipboard without a re-render */
const _updateClipChipB11 = updateClipChip;
updateClipChip = function(){ _updateClipChipB11(); const P = document.getElementById("pbody"); if (P && P.querySelector) teGrpRefresh(P, selG); };
