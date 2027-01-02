"use strict";
/* test_v022_5_audit.py: for every action of the project, every target and parameter the action card's lists offer is also reachable in
   Find & replace, with the same action as the result. The card is the real one (actionCard + teCardWire), the results are frPlan's.
   node <this> <page> <tests dir> [report.json] */
const fs = require("fs"), path = require("path");
const [pageFile, testDir, report] = process.argv.slice(2);
const {makeLoader} = require(path.join(testDir, "page_stub.js"));
const pg = makeLoader(pageFile)({dom: true});
const R = s => pg.R(s);
R("mode='setup'");
/* nothing is saved while the lists are tried: what does not change with the one scratch action is built once, not once for every choice */
R(`["frTargets","fxExtraTargets","frMidDests","rpGroups","frPlugGroups","frFileGroups","frLibPlugins","fxKnownParams","frBusList"].forEach(n => { const f = globalThis[n], c = new Map();
  globalThis[n] = function(...x){ const k = JSON.stringify(x); if (!c.has(k)) c.set(k, f.apply(this, x)); const v = c.get(k); return Array.isArray(v) ? v.slice() : v; }; });`);
R(`
const AU = {};
AU.norm = a => { const c = v => Array.isArray(v) ? v.map(c) : v && typeof v == "object" ? Object.keys(v).sort().reduce((o, k) => (o[k] = c(v[k]), o), {}) : v;
  const p = Object.assign({}, a.p); if (Array.isArray(p.List)) p.List = p.List.slice().sort();
  return JSON.stringify([a.act, String(a.subj == null ? "" : a.subj), c(p), c(a.x || {})]); };
AU.toks = a => String(a.subj || "").split(",").map(t => t.trim()).filter(Boolean);
AU.pars = a => [...new Set(AU.toks(a).map(t => (t.match(/^#\\d+:(.+)$/) || [])[1]).filter(x => x && x !== "AUDIO").concat(a.p && a.p.Parameter ? [String(a.p.Parameter)] : []))];
AU.uid = (()=>{ let u = null; D.pages.forEach((p, i) => itemsOf(i).forEach(it => { if (!u && it.kind == "button") u = it.uid; })); return u; })();
AU.put = a => { E.actions = E.actions || {}; E.drafts = {}; E.actions[AU.uid] = [{b:null, g:"Press", a:[clone(a)]}]; };
/* another plugin without this parameter: the card leaves it empty and its parameter list is used next (here: the first entry) */
AU.fill = a => { a.subj = AU.toks(a).map(t => { const m = t.match(/^#(\\d+):$/); if (!m) return t; const L = teParOrder((teParList(m[1]).length ? teParList(m[1]) : fxKnownParams("#" + m[1], "subj", {name:"", olds:[]})).map(v => ({v, text:teParName("#" + m[1], v) || v}))); return L.length ? t + L[0].v : t; }).join(","); };
/* ---- the card: its lists and what choosing an entry does ---- */
AU.card = a0 => {
  const it = itemByUid(AU.uid), el = document.createElement("div"); let cur = clone(a0), B = {b:null, g:"Press", a:[cur]};
  AU.put(a0); el.innerHTML = actionCard(it, B, cur, 0, 1);
  teCardWire(el, {multi:false, acts:[a0], pickKey:it.uid + "|Press|0", page:it.page, edit: fn => fn(cur, B), target: v => { teSetSubj(cur, v); teProfCtx(cur); }, act: ()=>{}});
  const out = [], kids = el.querySelectorAll("[data-subj],[data-tk],[data-ep],[data-epp],[data-col],[data-part],[data-pto],[data-ow],[data-clip],[data-poff]");
  const run = (list, e, set) => { cur = clone(a0); B = {b:null, g:"Press", a:[cur]}; set(); const f = e.onchange || e.onclick; if (!f) return; f({stopPropagation(){}, target:e});
    if (list == "plugin") AU.fill(cur);
    if (AU.norm(cur) !== AU.norm(a0)) out.push({list:list, a:clone(cur)}); };
  kids.forEach(e => {
    const d = e.attrs;
    if ("data-col" in d) return run("color", e, ()=>{});
    if ("data-clip" in d || "data-poff" in d) return;
    const list = "data-subj" in d ? "target" : "data-tk" in d ? "kind" : "data-ep" in d ? "plugin" : "data-epp" in d ? "plugin parameter" : "data-part" in d ? "part" : "data-pto" in d ? "profile" : d["data-ow"] == "Parameter" ? "parameter" : "";
    if (!list || (list == "kind" && /display:none/.test(d.style || ""))) return;
    (e.options || []).forEach(o => { if (!o.disabled && o.value !== "" && o.value !== e.value) run(list, e, ()=>{ e.value = o.value; }); });
  });
  const clips = AU.toks(a0).filter(t => /^#\\d+$/.test(t)), boxes = kids.filter(e => "data-clip" in e.attrs);
  if (boxes.length && clips.length == 1) boxes.forEach(e => { if ("#" + e.dataset.clip === clips[0]) return;   // one clip instead of the one: tick it, untick the old one
    cur = clone(a0); B = {b:null, g:"Press", a:[cur]}; e.checked = true; e.onchange(); const o = boxes.find(x => "#" + x.dataset.clip === clips[0]); if (!o) return; o.checked = false; o.onchange(); out.push({list:"clip", a:clone(cur)}); });
  if (boxes.length && clips.length != 1) out.push({list:"clip", a:null});
  if (kids.some(e => "data-poff" in e.attrs)){ const a = clone(a0), s = teProfState(a), n = (RT.profiles || []).find(x => x !== s.to);
    if (n){ teProfSet(a, {off: s.off.indexOf(n) >= 0 ? s.off.filter(x => x !== n) : s.off.concat([n])}); out.push({list:"switch off", a:a}); } }
  return out;
};
/* ---- Find & replace: one search, opened once ---- */
AU.open = (a0, set) => { AU.put(a0); frOpen([AU.uid]); FR.scope = "sel"; FR.uids = [AU.uid]; Object.assign(FR, {type:set.type, find:set.find, f:set.f || {}, aopt:"", aval:"", oval:null, repl:""}); frNewValue();
  frFind(); FR.repOpen = true; FR.tick = new Set(FR.rows.map((r, i) => i)); if (!FR.rows.length || !frShown().length) return null;
  const box = document.createElement("div"); box.innerHTML = frRepHTML(); return {f:FR.f, type:FR.type, find:FR.find, sel:AU.sels(box), rows:FR.rows, tick:FR.tick}; };
AU.sels = box => { const o = {}; box.querySelectorAll("[id],[data-frl]").forEach(e => { if (e.tag == "select") o[e.dataset.frl !== undefined ? "par:" + e.dataset.frl : e.attrs.id] = (e.options || []).filter(x => !x.disabled).map(x => x.value); }); return o; };
AU.result = () => { const P = frPlan(); const x = P.by[0]; return P.ok && x && !x.why && x.a ? x.a : null; };
AU.try = (a1, vals) => { frNewValue(); FR.repl = vals.repl || ""; FR.part = vals.part || ""; FR.nstrip = vals.nstrip || ""; FR.addOk = false;
  const pars = AU.pars(a1), box = document.createElement("div");
  let lines = {};
  if (vals.table && pars.length){ box.innerHTML = frRepHTML(); const s = AU.sels(box); Object.keys(s).filter(k => k.startsWith("par:")).forEach(k => { lines[k.slice(4)] = s[k]; }); }
  const keys = Object.keys(lines), go = (i) => { if (i == keys.length){ const a = AU.result(); return !!a && AU.norm(a) === AU.norm(a1); }
    const k = keys[i]; FR.pmap = FR.pmap || {}; delete FR.pmap[k]; if (go(i + 1)) return true;
    return pars.some(p => { const v = lines[k].find(x => x.toLowerCase() == p.toLowerCase()); if (!v) return false; FR.pmap[k] = v; return go(i + 1); }); };
  return go(0); };
/* every way through the window that could give a1 from a0 */
AU.reach = (a0, a1, cache) => {
  const open = (key, set) => { if (!(key in cache)) cache[key] = AU.open(a0, set); const s = cache[key];
    if (s){ AU.put(a0); Object.assign(FR, {type:s.type, find:s.find, f:s.f, rows:s.rows, tick:s.tick, scope:"sel", uids:[AU.uid], aopt:"", aval:"", oval:null, repOpen:true}); } return s; };
  const row = frRow(AU.uid, 0, 0, {g:"Press"}, clone(a0)), tl = row.tl, t1 = AU.toks(a1), t0 = AU.toks(a0);
  const moved = tl.filter(t => t.tok && t1.indexOf(t.tok) < 0), news = t1.filter(t => t0.indexOf(t) < 0);
  const onlyPar = tl.length == 1 && news.length > 0 && news.every(n => t0.some(o => fxBase(o) == fxBase(n))) && !/:AUDIO$/.test(t0.concat(t1).join(""));   // the same target, another parameter
  const filters = onlyPar ? [] : [{}];
  if (tl.length > 1) moved.forEach(t => { if (t.name) filters.push({tname:{m:"is", t:t.name}}); if (t.name && t.par) filters.push({tname:{m:"is", t:t.name}, par:{m:"is", t:frParWord(t.par, t.id)}}); });
  const wanted = [...new Set([].concat(news.map(fxBase), tl.length > 1 || t1.length > 1 ? t1.map(fxBase) : [], [String(a1.subj)]))];
  for (let n = 0; n < filters.length; n++){                                           // Type Target, a new target
    const s = open("T" + JSON.stringify(filters[n]), {type:"target", find:"@any", f:clone(filters[n])}); if (!s) continue;
    const prs = (s.sel.frpr || []), parts = s.sel.frpart ? ["", "mix", "audio"] : [""];
    const cand = wanted.filter(v => prs.indexOf(v) >= 0);
    const ids = news.map(x => (x.match(/^#(\\d+)/) || [])[1]).filter(Boolean), groups = frPlugGroups().by;
    cand.push(...prs.filter(v => v.startsWith("fx:") && groups[v.slice(3)] && groups[v.slice(3)].ids.some(id => ids.indexOf(id) >= 0)));
    cand.push(...prs.filter(v => v.startsWith("bus:")));
    for (const v of cand) for (const part of parts) if (AU.try(a1, {repl:v, part:part, table:true})) return "Target";
    if (parts.length > 1) for (const part of parts.slice(1)) if (AU.try(a1, {part:part})) return "Target part";
  }
  const done = new Set();
  for (const t of tl){                                                                // Type Target on a send or a parameter
    if (t.kind == "send"){
      const s = open("S" + t.tok, {type:"target", find:"send", f:tl.length > 1 ? {tname:{m:"is", t:t.name}} : {}}); if (!s) continue;
      for (const st of [""].concat(s.sel.frst || [])) for (const b of [""].concat(s.sel.frpr || [])) for (const part of (s.sel.frpart ? ["", "mix", "audio"] : [""]))
        if ((st || b || part) && AU.try(a1, {repl:b, nstrip:st, part:part})) return "Send";
    } else if (t.par && !t.noName && t.name){
      const s = open("P" + t.tok, {type:"target", find:t.kind, f:{tname:{m:"is", t:t.name}, par:{m:"is", t:frParWord(t.par, t.id)}}}); if (!s) continue;
      const want = AU.pars(a1).map(p => frParWord(p, t.id));
      for (const w of (s.sel.frpr || [])) if (want.indexOf(w) >= 0 && AU.try(a1, {repl:w})) return "Parameter";
    }
  }
  FR.type = "action"; const words = (()=>{ AU.put(a0); const s = AU.open(a0, {type:"action", find:a0.act}); if (!s) return ""; return frParamWords(s.rows[0]).join(", "); })();   // Type Action on the parameter
  if (words){
    const s = open("A", {type:"action", find:a0.act, f:{apar:{m:"is", t:words}}});
    if (s) for (const w of (s.sel.frpr || [])) if (AU.try(a1, {repl:w})) return "Action";
  }
  return "";
};
`);
/* what is known not to work (each with a proposal in the build report): [name, test(list, a0, a1)] */
R(`
AU.known = [
  ["card gives no target for this kind", (l, a0, a1) => l == "kind" && !String(a1.subj || "")],
  ["another plugin of which no parameter is known: the card leaves it to be typed", (l, a0, a1) => l == "plugin" && AU.toks(a1).some(t => /^#\\d+:$/.test(t))],
  ["a send the target does not have (the card marks it with a warning sign)", (l, a0, a1) => { const m = teSendOf((a1.p || {}).Parameter); return l == "parameter" && !!m && !teSendNames(a1, m.n).length; }],
  ["two rows of one action end up as the same target and parameter: Find & replace lists it once", (l, a0, a1) => (l == "plugin parameter" || l == "plugin") && new Set(AU.toks(a1)).size < AU.toks(a1).length],
  ["the new strip has no send to that bus: the card empties the send", (l, a0, a1) => !!teSendOf((a0.p || {}).Parameter) && !!a1.p && a1.p.Parameter === ""],
  ["a send of a Color moved to a Color chosen while playing", (l, a0, a1) => l == "kind" && !!teSendOf((a0.p || {}).Parameter) && /^Group (Of|Next|Last)/.test(a1.subj)],
  ["several clips in one action", (l, a0, a1) => l == "clip" && !a1],
  ["Switch off of a profile action", l => l == "switch off"]
];
`);
const acts = JSON.parse(R(`(()=>{ const m = new Map(); frEach((u, it, bi, ai, b, a) => { const k = JSON.stringify([a.rname || (resolveR(a) || {}).name || a.act, a.subj, (a.p || {}).Parameter, (a.p || {}).List]); if (!m.has(k)) m.set(k, a); }, true); return JSON.stringify([...m.values()]); })()`));
const total = {}, gaps = {}, ways = {}; let tried = 0;
const t0 = Date.now(), seen = new Set();
acts.forEach((a, n) => {
  R(`AU.a0 = ${JSON.stringify(a)}; AU.cache = {}; AU.list = AU.card(AU.a0);`);
  const len = R("AU.list.length");
  for (let i = 0; i < len; i++){
    const r = R(`(()=>{ const c = AU.list[${i}]; total = 0; const known = AU.known.find(k => k[1](c.list, AU.a0, c.a || {}) && (c.a || c.list == "clip"));
      if (known) return ["known", c.list, known[0], c.a && c.a.subj]; const w = AU.reach(AU.a0, c.a, AU.cache);
      return w ? ["ok", c.list, w] : ["GAP", c.list, (resolveR(AU.a0) || {}).name, AU.a0.subj, (AU.a0.p || {}).Parameter, "->", c.a.subj, (c.a.p || {}).Parameter]; })()`);
    tried++;
    total[r[1]] = (total[r[1]] || 0) + 1;
    if (r[0] == "ok") ways[r[2]] = (ways[r[2]] || 0) + 1;
    else { const k = r[0] == "known" ? "known: " + r[2] : "GAP: " + r[1] + " of " + r[2]; const g = gaps[k] || (gaps[k] = {n:0, ex:[]}); g.n++; if (g.ex.length < 4) g.ex.push([a.subj, (a.p || {}).Parameter, r.slice(3)]); }
  }
});
console.log("     " + acts.length + " different actions, " + tried + " card choices, " + Math.round((Date.now() - t0) / 1000) + " s");
console.log("     choices per list " + JSON.stringify(total));
console.log("     reached through " + JSON.stringify(ways));
Object.keys(gaps).sort().forEach(k => console.log("     " + k + " (" + gaps[k].n + ") " + JSON.stringify(gaps[k].ex).slice(0, 600)));
if (report) fs.writeFileSync(report, JSON.stringify({acts: acts.length, tried, total, ways, gaps}, null, 1));
let fails = 0;
const ck = (label, cond, extra) => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " " + JSON.stringify(extra === undefined ? "" : extra).slice(0, 900))); };
ck("the card lists of every action were read", tried > 0);
ck("no unlisted gap", !Object.keys(gaps).some(k => k.startsWith("GAP")), Object.keys(gaps).filter(k => k.startsWith("GAP")));
ck("no runtime errors", pg.errs.length === 0, pg.errs);
process.exit(fails ? 1 : 0);
