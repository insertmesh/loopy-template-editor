/* ---- SW-10 / SW-11: the one list in which an action type is chosen: a type-to-filter box, the most used kinds on top, the rest in their groups.
   A <select> that picks an action type stays in the page (hidden choices, same handlers); opening it shows this list instead of the browser's.
   "+ Add action", "+ Add action to all N" and the first action of a new gesture ask here first: the action is made only after a choice. ---- */
const TE_TL_SEL = 'select[data-f="act"], select[data-mk], #frnabox select#frpr, select[data-frw="act2"], select[data-frf="act"], select[data-subj], select[data-ep], select[data-epp]';   // the last three: targets and parameters (target_lists_page.js)
const TE_TL_TOP = 8;
const TE_TL_FIXED = ["Play/Stop", "Record", "Mute", "Solo", "Color Play/Stop", "Clear Clip", "Trigger Widget", "Switch Page"];
let TE_TL = null;            // the open list: {anchor, sections, pick(value), close()}
let TE_NEW_KIND = null;      // the kind chosen for the action(s) being added right now

const teTlWord = s => String(s || "").toLowerCase().replace(/colour/g, "color");
const teTlName = s => String(s || "").replace(/\s*(·|⚠)[\s\S]*$/, "");      // the name without a note behind it
function teTlMatch(text, q){ const t = teTlWord(teTlName(text)); return teTlWord(q).split(/\s+/).filter(Boolean).every(w => t.indexOf(w) >= 0); }
function teTlCounts(){ // how often each kind is used in the open project
  const n = {}, one = a => { const r = resolveR(a); if (r){ const k = teTlWord(r.name); n[k] = (n[k] || 0) + 1; } };
  Object.keys(BYUID).concat(E.added.map(a => a.uid)).forEach(uid => {
    if (E.edits[uid] && E.edits[uid].deleted) return;
    (draftOf(uid) || []).forEach(b => (b.a || []).forEach(one));
  });
  (ACT.page || []).forEach(x => one(x.a));
  return n;
}
/* groups [{label, items:[{v, text}]}] -> the sections shown: entries that are not a kind ("Any") first, then the most used, then the groups without those */
function teTlSections(groups){
  const n = teTlCounts(), all = [].concat(...groups.map(g => g.items)), kinds = all.filter(x => x.v !== "");
  const byWord = new Map(); kinds.forEach(x => { if (!byWord.has(teTlWord(x.v))) byWord.set(teTlWord(x.v), x); });
  const used = [...byWord.keys()].filter(k => n[k]).sort((a, b) => n[b] - n[a]);
  const top = [...new Set(used.concat(TE_TL_FIXED.map(teTlWord).filter(k => byWord.has(k))))].slice(0, TE_TL_TOP).map(k => byWord.get(k));
  const out = [{label: "", items: all.filter(x => x.v === "")}, {label: "", items: top}]
    .concat(groups.map(g => ({label: g.label, items: g.items.filter(x => x.v !== "" && top.indexOf(x) < 0)})));
  return out.filter(s => s.items.length);
}
const teTlAllGroups = () => RGROUPS.map(g => ({label: g, items: RA.filter(x => x.group == g).map(x => ({v: x.name, text: x.name}))}));
function teTlSelectGroups(sel){ // the choices a <select> holds; "" entries only when they are a real choice ("Any")
  const groups = []; let last;
  [...(sel.options || [])].forEach(o => {
    if (o.disabled || o.value === "__mix" || (o.value === "" && teTlName(o.text) !== "Any")) return;
    const p = o.parentNode, label = p && p.tagName === "OPTGROUP" ? p.label : "";
    if (!groups.length || last !== label){ groups.push({label, items: []}); last = label; }
    groups[groups.length - 1].items.push({v: o.value, text: o.text});
  });
  return groups;
}

function teTlOpen(anchor, groups, done, cancel, first, ready){   // ready: sections that are shown as they are, [{label, items: [{v, text, html, find, off}]}]
  if (TE_TL) TE_TL.close();
  const sections = ready || teTlSections(groups), cur = anchor && anchor.tagName === "SELECT" ? anchor.value : null;
  const box = document.createElement("div"); box.id = "teTypes";
  box.innerHTML = '<input type="text" class="tlq" placeholder="Filter…" autocomplete="off" spellcheck="false"><div class="tll">'
    + sections.map((s, i) => '<div class="tls">' + (s.label ? '<div class="tlh">' + esc(s.label) + '</div>' : i ? '<hr>' : '')
      + s.items.map(x => '<div class="tli' + (x.v === cur ? " cur" : "") + (x.html ? " tlt" : "") + (x.off ? " off" : "") + '" data-v="' + esc(x.v) + '"'
        + (x.find !== undefined ? ' data-find="' + esc(x.find) + '"' : "") + '>' + (x.html || esc(x.text)) + '</div>').join("") + '</div>').join("") + '</div>';
  document.body.appendChild(box);
  const inp = box.querySelector(".tlq"), items = [...box.querySelectorAll(".tli")], secs = [...box.querySelectorAll(".tls")];
  let hi = null;
  const shown = () => items.filter(e => e.style.display !== "none" && !/\boff\b/.test(e.className));
  const mark = (e, scroll) => { if (hi) hi.classList.remove("hi"); hi = e || null; if (hi){ hi.classList.add("hi"); if (scroll) hi.scrollIntoView({block: "nearest"}); } };
  const close = () => { if (TE_TL !== me) return; TE_TL = null; box.remove(); };
  const back = () => { if (anchor && anchor.isConnected && anchor.focus) anchor.focus({preventScroll: true}); };
  const me = TE_TL = {anchor, sections, close,
    pick: v => { close(); back(); done(v); },
    cancel: () => { close(); back(); if (cancel) cancel(); }};
  inp.oninput = () => {
    const words = teTlWord(inp.value).split(/\s+/).filter(Boolean);
    items.forEach(e => { const f = e.dataset.find, ok = f !== undefined ? words.every(w => teTlWord(f).indexOf(w) >= 0) : teTlMatch(e.textContent, inp.value); e.style.display = ok ? "" : "none"; });
    secs.forEach(s => { s.style.display = [...s.querySelectorAll(".tli")].some(e => e.style.display !== "none") ? "" : "none"; });
    mark(shown()[0], false);
    box.querySelector(".tll").scrollTop = 0;   // from the top: the title of the first entry stays in sight
  };
  inp.onkeydown = e => {
    e.stopPropagation();
    const L = shown(), i = L.indexOf(hi), step = {ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10}[e.key];
    if (step){ e.preventDefault(); if (L.length) mark(L[Math.max(0, Math.min(L.length - 1, i + step))], true); }
    else if (e.key === "Enter"){ e.preventDefault(); if (hi && i >= 0) me.pick(hi.dataset.v); }
    else if (e.key === "Escape"){ e.preventDefault(); me.cancel(); }
    else if (e.key === "Tab"){ e.preventDefault(); me.cancel(); }
  };
  items.forEach(e => { if (/\boff\b/.test(e.className)) return; e.onclick = () => me.pick(e.dataset.v); e.onmousemove = () => { if (hi !== e) mark(e, false); }; });
  /* placed at the control, kept inside the window */
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : {left: 8, top: 8, bottom: 8, width: 0};
  const w = Math.min(Math.max(r.width || 0, 300), innerWidth - 16), below = innerHeight - r.bottom - 10, above = r.top - 10;
  const up = below < 280 && above > below, h = Math.max(160, Math.min(440, up ? above : below));
  box.style.width = w + "px"; box.style.maxHeight = h + "px";
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
  if (up) box.style.bottom = Math.max(8, innerHeight - r.top + 2) + "px";
  else box.style.top = Math.max(8, Math.min(r.bottom + 2, innerHeight - h - 8)) + "px";
  if (first){ inp.value = first; inp.oninput(); } else mark(items.find(e => e.dataset.v === cur) || items[0], true);
  inp.focus({preventScroll: true});
}

/* a <select> of action types: the choice is put into it and its own change handler runs */
function teTlForSelect(sel, first){
  const own = sel.matches(TE_TG_SEL);   // a target or parameter field: its own entries, and the focus stays on it
  teTlOpen(sel, own ? [] : teTlSelectGroups(sel), v => { if (sel.value === v) return; const again = own ? teTgRefocus(sel) : null;
    sel.value = v; sel.dispatchEvent(new Event("change", {bubbles: true})); if (again){ again(); setTimeout(again, 0); } }, null, first, own ? teTgSections(sel) : undefined);
}
const teTlTarget = e => { const s = e.target && e.target.closest ? e.target.closest("select") : null; return s && !s.disabled && s.matches(TE_TL_SEL) ? s : null; };
document.addEventListener("pointerdown", e => { if (TE_TL && !(e.target.closest && e.target.closest("#teTypes"))) TE_TL.close(); }, true);
document.addEventListener("mousedown", e => { const s = e.button ? null : teTlTarget(e); if (!s) return; e.preventDefault(); teTlForSelect(s); }, true);
document.addEventListener("keydown", e => {
  const s = teTlTarget(e); if (!s || e.ctrlKey || e.metaKey) return;
  const letter = e.key.length === 1 && e.key !== " " && !e.altKey;
  if (!letter && ["Enter", " ", "ArrowDown", "ArrowUp", "F4"].indexOf(e.key) < 0) return;
  e.preventDefault(); e.stopPropagation(); teTlForSelect(s, letter ? e.key : "");
}, true);

/* SW-11: ask for the kind first; run() then adds with the chosen kind */
const _teTlDefaultAction = defaultAction;
defaultAction = function(kind, g){ const r = TE_NEW_KIND && RA.find(x => x.name === TE_NEW_KIND); return r ? makeActionR(r) : _teTlDefaultAction(kind, g); };
function teTlAsk(anchor, run, cancel){
  teTlOpen(anchor, teTlAllGroups(), v => { TE_NEW_KIND = v; try { run(); } finally { TE_NEW_KIND = null; } }, cancel);
}
function teTlWrap(P){
  const wrap = (q, ev, make) => { const el = P.querySelector(q), orig = el && el[ev]; if (!orig || orig.teTl) return; const f = make(el, orig); f.teTl = true; el[ev] = f; };
  ["#adda", "#maddall"].forEach(q => wrap(q, "onclick", (el, orig) => () => { if (q === "#maddall" && !mSelG) return; teTlAsk(el, () => orig.call(el)); }));
  ["#addg", "#maddg"].forEach(q => wrap(q, "onchange", (el, orig) => e => {
    const g = (e && e.target ? e.target : el).value; if (!g) return;
    teTlAsk(el, () => { el.value = g; orig.call(el, {target: {value: g}}); }, () => { el.value = ""; });
  }));
}
const _teTlRenderActions = renderActions;
renderActions = function(P){ if (TE_TL) TE_TL.close(); _teTlRenderActions(P); teTlWrap(P); };
{ const st = document.createElement("style");
  st.textContent = "#teTypes{position:fixed;z-index:9660;display:flex;flex-direction:column;box-sizing:border-box;background:#1a1a22;border:1px solid #555;border-radius:8px;padding:4px;box-shadow:0 8px 24px #000;font-size:13px}"
    + "#teTypes .tlq{box-sizing:border-box;width:100%;background:#000;border:1px solid #555;border-radius:5px;color:#fff;padding:5px 8px;font:inherit;flex:none}"
    + "#teTypes .tll{overflow:auto;min-height:0;margin-top:3px}#teTypes .tlh{padding:6px 10px 2px;color:var(--dim);font-size:11px}#teTypes hr{border:0;border-top:1px solid #333;margin:4px 0}"
    + "#teTypes .tli{padding:4px 10px;border-radius:5px;cursor:pointer}#teTypes .tli.cur{font-weight:700}#teTypes .tli.hi{background:var(--acc);color:#000}";
  document.head.appendChild(st); }
