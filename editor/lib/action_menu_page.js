/* Copy / replace / delete actions from the Actions tab, and the right-click menu of a gesture (one widget: its chip; several
   widgets: the gesture list). Every entry calls what the buttons and the widget's right-click menu already call. */
function teOneRow(n){
  return `<div class="acts" style="margin-top:4px"><button class="tb" id="wcopyall">Copy all actions (${n} gesture${n==1?"":"s"})</button><button class="tb" id="wdelall">Remove all actions</button></div>`;
}
function teReplaceBtns(){
  return `<button class="tb" id="mpgest">Replace the same gestures</button><button class="tb" id="mpall">Replace all actions</button>`;
}
function teReplaceWire(P, items){
  const uids = items.map(i => i.uid);
  const g = P.querySelector("#mpgest"); if (g) g.onclick = () => pasteActions(uids, "gesture");
  const a = P.querySelector("#mpall"); if (a) a.onclick = () => pasteActions(uids, "all");
}
function teGestureRemove(uid, g){
  setDraft(uid, L2 => { const i = L2.findIndex(x => x.g === g); if (i >= 0) L2.splice(i, 1); }); toast("Gesture removed", "Ctrl+Z = undo");
}
function teGestureEntries(can, run){ // can / run: copy, paste, dup, rm, del
  return [["Copy all", "copy"], ["Paste all", "paste"], ["Duplicate all", "dup"], ["Remove all", "rm"], ["Remove gesture", "del"]]
    .map(([label, op]) => can[op] ? [label, run[op]] : [label, null, "off"]);
}
function teOneWire(P, it, L){
  const uid = it.uid;
  const c = P.querySelector("#wcopyall"); if (c) c.onclick = () => copyActions(it);
  const d = P.querySelector("#wdelall"); if (d) d.onclick = () => clearActions([uid]);
  P.querySelectorAll(".gchip").forEach(chip => chip.oncontextmenu = e => {
    const B = L[+chip.dataset.gi]; if (!B) return;
    const g = B.g, n = B.a.length;
    const go = op => () => { selG = g; openPick = null; renderPanel(); teGrpDo(P, uid, g, op); };
    mxMenu(e, gLabel(it, g), teGestureEntries(
      {copy: n > 0, paste: !teGrpClip(g).why, dup: n > 0, rm: n > 0, del: true},
      {copy: go("copy"), paste: go("paste"), dup: go("dup"), rm: go("rm"), del: () => teGestureRemove(uid, g)}));
  });
}
function teMultiGestureMenu(e, items, g){
  const acts = it => (draftOf(it.uid).find(b => b.g === g) || {a: []}).a;
  const have = items.filter(it => draftOf(it.uid).some(b => b.g === g)); if (!have.length) return;
  const n = have.reduce((s, it) => s + acts(it).length, 0), c = teGrpClip(g), lab = gLabel(have[0], g);
  // one clipboard: "Copy all" needs the same actions on every widget that has the gesture
  const same = new Set(have.map(it => JSON.stringify(acts(it).map(teColFp)))).size == 1;
  const each = fn => commit(() => { E.drafts = E.drafts || {}; have.forEach(it => { const L = clone(draftOf(it.uid)); fn(L); E.drafts[it.uid] = L; }); });
  const change = fn => each(L => { const b = L.find(x => x.g === g); if (b) fn(b); });
  const many = k => k + " action" + (k > 1 ? "s" : ""), on = " on " + have.length + " widget(s)";
  mxMenu(e, lab, teGestureEntries(
    {copy: n > 0 && same, paste: !c.why, dup: n > 0, rm: n > 0, del: true},
    {copy: () => teGrpDo(document.getElementById("pbody"), have[0].uid, g, "copy"),
     paste: () => smartPaste(items.map(it => it.uid), "add",
       Object.assign({}, ACLIP, {kind: have[0].kind, bindings: [{g: g, a: c.acts.map(a => teGrpCopyOf(a, null))}]})),
     dup: () => { change(b => b.a.push(...b.a.map(a => teGrpCopyOf(a, b.b)))); toast("Duplicated " + many(n) + on, "Ctrl+Z = undo"); },
     rm: () => { change(b => { b.a = []; }); toast("Removed " + many(n) + on, "Ctrl+Z = undo"); },
     del: () => { each(L => { const i = L.findIndex(x => x.g === g); if (i >= 0) L.splice(i, 1); }); toast("Gesture removed" + on, "Ctrl+Z = undo"); }}));
}
/* the several-widgets panel shows its paste buttons as soon as something is copied */
const _updateClipChipMenu = updateClipChip;
updateClipChip = function(){ _updateClipChipMenu(); const P = document.getElementById("pbody"); if (ACLIP && P && P.querySelector && P.querySelector("#mdelall")) renderPanel(); };
