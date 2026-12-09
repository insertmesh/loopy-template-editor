r"""Save-as-mockup (04_editor_core): writes the current template as a static HTML page
that the Idea Board can display — a "mockup" of the editor layout (`IDEA_BOARD.html` cards:
`file:` = the built template, `previewFile:` = browsable HTML).

The mockup format is the same pages -> items shape the editor page uses
(`lp_core.build_layout` output). The preview renderer below is a stripped-down copy of the
editor's own render()/build() (widget classes and CSS from editor_v06_1.template.html), so
what you see in the saved mockup matches what the editor shows. No server needed.

Called from editor_server.py POST /api/save_mockup.
Writes next to the project: <stem>.html (and returns the board-relative path + a file:// URL).
"""
import json
from datetime import datetime
from pathlib import Path

import lp_core  # editor_server adds the lib folder to sys.path

# Copied from editor_v06_1.template.html (widget look). box-sizing is essential: without it
# the .track padding-bottom:6% uses the canvas width and clips turn into tall ellipses.
PAGE_CSS = r""".w{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;font-size:var(--fs,13px);line-height:1.1;cursor:pointer;transition:transform .08s}
.btn{border:2px solid var(--c);border-radius:8px;background:color-mix(in srgb,var(--c) 14%,#000);color:#eee;padding:2px;overflow:hidden;word-break:break-word}
.btn.on{background:color-mix(in srgb,var(--c) 70%,#000);box-shadow:0 0 14px var(--c);color:#fff}
.grid{display:grid;gap:4px;align-items:stretch;justify-items:stretch}
.grid .cell{border:2px solid var(--c);border-radius:7px;background:color-mix(in srgb,var(--c) 14%,#000);display:flex;align-items:center;justify-content:center;font-size:var(--fs,12px)}
.grid .cell.on{background:color-mix(in srgb,var(--c) 70%,#000);box-shadow:0 0 10px var(--c)}
.track{border-radius:50%;border:3px solid var(--c);background:radial-gradient(circle,#0a0a0a 55%,#000);align-items:flex-end;color:#ddd}
.track .ring{position:absolute;inset:14%;border-radius:inherit;opacity:0}
.track.filled .ring{opacity:.35;background:repeating-conic-gradient(var(--c) 0 3deg,transparent 3deg 8deg)}
.track.stopped .ring{opacity:.6}
.track span{position:relative;z-index:1}
.fader{border:2px solid var(--c);border-radius:10px;background:#050505;overflow:hidden;align-items:flex-end}
.fader .fill{position:absolute;left:4px;right:4px;bottom:4px;border-radius:6px;background:var(--c)}
.fader.h .fill{top:4px;bottom:4px;left:4px;right:auto}
.fader span{position:relative;z-index:1;padding-bottom:4px;text-shadow:0 0 3px #000}
.fader.h span{padding:0;align-self:center}
.knob svg{position:absolute;inset:0;width:100%;height:100%}
.knob span{position:absolute;bottom:-2px;left:0;right:0;font-size:var(--fs,12px)}
.knob.stepped span{top:38%;bottom:auto;color:#fff;font-weight:600}
.knob .sv{position:absolute;bottom:-4px;left:0;right:0;font-style:normal;font-size:var(--fs,12px);color:#fff}
.xy{border:2px solid var(--c);border-radius:8px;background:repeating-linear-gradient(0deg,#0a0a0a 0 6px,#111 6px 7px);align-items:flex-end}
.xy .pt{position:absolute;width:18px;height:18px;margin:-9px;border-radius:50%;background:var(--c);box-shadow:0 0 12px var(--c)}
.text{color:#ddd;font-weight:600}
.slicer{border:2px solid #ddd;border-radius:10px;background:#050505;display:grid;grid-template-columns:repeat(2,1fr);grid-template-rows:repeat(8,1fr);gap:4px;padding:4px}
.slicer i{border:2px solid #555;border-radius:999px;background:#0a0a0a}
.tutorial{border:2px solid var(--c);border-radius:10px;background:#050505;display:flex;flex-direction:row;align-items:flex-start;gap:6px;padding:6px;text-align:left;overflow:hidden}
.tutorial .ti{flex:0 0 auto;width:1.6em;height:1.6em;line-height:1.5em;text-align:center;border:2px solid var(--c);border-radius:50%;background:color-mix(in srgb,var(--c) 22%,#000);font-weight:700;font-style:italic}
.tutorial .tt{flex:1;min-width:0;color:#ddd}
.tutorial .tt b{display:block;font-size:1.1em;color:#fff}
.tutorial .tt span{display:block;font-size:.9em;overflow:hidden}"""

PAGE_JS = r"""
const DATA = /*PAGES*/;
let cur = -1;
function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function show(i){
  cur = i;
  const pg = DATA[i];
  document.getElementById("cname").textContent = pg.name;
  document.querySelector(".pprof").textContent = pg.profile || "—";
  [...document.getElementById("pb").children].forEach((b,j)=>b.classList.toggle("on",j===i));
  const st = document.getElementById("stage"), cv = document.getElementById("canvas");
  cv.innerHTML = "";
  const [mx,my] = [pg.w||16, pg.h||9];
  const pad = 16, W = st.clientWidth-pad*2, H = st.clientHeight-pad*2;
  const u = Math.min(W/mx,H/my), GAP = u*0.035;
  cv.style.left = pad+(W-mx*u)/2+"px"; cv.style.top = pad+"px";
  cv.style.width = mx*u+"px"; cv.style.height = my*u+"px";
  pg.items.forEach(it=>{
    const [x,y,w,h] = it.frame, el = document.createElement("div");
    el.className = "w";
    el.style.left = x*u+GAP+"px"; el.style.top = y*u+GAP+"px";
    const pw = Math.max(4,w*u-GAP*2), ph = Math.max(4,h*u-GAP*2);
    el.style.width = pw+"px"; el.style.height = ph+"px";
    el.style.setProperty("--c", it.color || "#888888");
    el.style.setProperty("--fs", Math.max(9,Math.min(15,Math.min(pw,ph)*0.22))+"px");
    el.title = [it.label, ...(it.gestures||[]), ...(it.notes||[])].filter(Boolean).join("\n");
    paint(el,it,pw,ph);
    if (Math.min(pw,ph) < 24){ el.style.padding="0"; el.style.borderWidth="1px"; el.style.gap="1px"; }
    cv.appendChild(el);
  });
}
function paint(el,it,pw,ph){
  const k = it.kind;
  if (k==="track"){
    el.classList.add("track");
    el.style.paddingBottom = Math.min(pw,ph)*0.06+"px";
    if (Math.min(pw,ph)<18) el.style.borderWidth = "2px";
    if (Math.abs(it.frame[2]-it.frame[3])>0.01){ el.style.borderRadius="12px"; el.style.justifyContent="flex-end"; el.style.paddingRight="10px"; }
    el.innerHTML = '<div class="ring"></div><span>'+esc(it.label)+'</span>';
    el.classList.add(it.filled ? "stopped" : "empty");
    if (it.filled) el.classList.add("filled");
    if (it.midiclip) el.style.borderStyle = "dashed";
    return;
  }
  if (k==="button"){ el.classList.add("btn"); el.innerHTML = '<span>'+esc(it.label)+'</span>'; if (it.on) el.classList.add("on"); return; }
  if (k==="buttongrid"){
    const opts = (it.options&&it.options.length)?it.options:[""];
    const n = opts.length;
    let cols = Math.max(1,Math.round(Math.sqrt(n*pw/ph))); while(cols>1 && n%cols && cols<n) cols++;
    cols = Math.min(cols,n);
    el.classList.add("grid");
    el.style.gridTemplateColumns = "repeat("+cols+",1fr)";
    el.style.gridTemplateRows = "repeat("+Math.ceil(n/cols)+",1fr)";
    opts.forEach((o,i)=>{ const c=document.createElement("div"); c.className="cell"; c.textContent=o;
      if ((it.index||0)===i) c.classList.add("on"); el.appendChild(c); });
    return;
  }
  if (k==="slider"||k==="steppeddial"||k==="rotaryencoder"){
    // RotaryEncoderWidget (real row #139) is drawn as a knob - same renderer as a Loopy dial.
    const ratio = pw/ph, isKnob = k==="rotaryencoder" || k==="steppeddial" || (it.style ? it.style==="dial" : (ratio>0.7&&ratio<1.45));
    const steps = k==="steppeddial" ? Math.max(2,it.count||8) : 0;
    const v = k==="steppeddial" ? ((it.index||0)/(steps-1)) : (it.value ?? 0.5);
    if (isKnob){
      el.classList.add("knob"); if (k==="steppeddial") el.classList.add("stepped");
      const a0=-225,a1=45,a=a0+(a1-a0)*v,r=40;
      const pt=d=>[50+r*Math.cos(d*Math.PI/180),50+r*Math.sin(d*Math.PI/180)];
      const arc=(s,e)=>{const p=pt(s),q=pt(e);return `M${p[0]},${p[1]} A${r},${r} 0 ${(e-s)>180?1:0} 1 ${q[0]},${q[1]}`;};
      el.innerHTML = `<svg viewBox="0 0 100 100"><path d="${arc(a0,a1)}" stroke="#222" stroke-width="12" fill="none" stroke-linecap="round"/>`+
        (v>0.005?`<path d="${arc(a0,a)}" stroke="var(--c)" stroke-width="12" fill="none" stroke-linecap="round"/>`:"")+
        `<path d="${arc(a0,a1)}" stroke="var(--c)" stroke-width="2" fill="none" opacity=".6"/></svg><span>${esc(it.label)}</span>`+
        (steps?`<em class="sv">${esc((it.titles||[])[Math.round(v*(steps-1))]||("preset "+Math.round(v*(steps-1)+1)))}</em>`:"");
    } else {
      const horiz = ratio>=1.45;
      el.classList.add("fader"); if (horiz) el.classList.add("h");
      el.innerHTML = `<div class="fill" style="${horiz?"width:calc("+v*100+"% - 8px)":"height:calc("+v*100+"% - 8px)"}"></div><span>${esc(it.label)}</span>`;
    }
    return;
  }
  if (k==="xypad"){
    el.classList.add("xy");
    el.innerHTML = '<div class="pt" style="left:50%;top:50%"></div><span>'+esc(it.label)+'</span>';
    return;
  }
  if (k==="clipslicer"){ el.classList.add("slicer"); for(let i=0;i<16;i++) el.appendChild(document.createElement("i")); return; }
  if (k==="tutorial"){
    el.classList.add("tutorial");
    el.innerHTML = '<div class="ti">i</div><div class="tt"><b>'+esc(it.label||"Note")+'</b><span>'+esc(it.text||"").replace(/\n/g,"<br>")+'</span></div>';
    return;
  }
  el.classList.add("text"); el.textContent = it.label;
}
function buildPageBar(){
  const pb = document.getElementById("pb");
  DATA.forEach((pg,i)=>{
    const b = document.createElement("button"); b.textContent = pg.icon || (i+1); b.title = pg.name || pg.icon || (i+1);
    b.onclick = ()=>show(i); pb.appendChild(b);
  });
  document.addEventListener("keydown", e=>{
    if (e.key==="ArrowRight") show((cur+1)%DATA.length);
    if (e.key==="ArrowLeft") show((cur-1+DATA.length)%DATA.length);
  });
  if (DATA.length) show(0);
}
document.addEventListener("DOMContentLoaded", buildPageBar);
"""


def mockup_item(it):
    """Editor layout item -> mockup page item (same shape as the mockup HTML files)."""
    o = {
        "kind": it.get("kind") or "text",
        "label": it.get("label") or "",
        "frame": list(it.get("frame") or [0, 0, 1, 1]),
        "color": it.get("color") or "#888888",
        "gestures": list(it.get("gestures") or []),
        "flags": list(it.get("flags") or []),
        "notes": list(it.get("notes") or []),
    }
    k = o["kind"]
    if k in ("slider", "steppeddial", "buttongrid", "xypad"):
        o["style"] = it.get("style") or ("dial" if k == "slider" else "fader")
        o["value"] = it.get("value", 0)
    if k == "button":
        o["on"] = bool(it.get("on"))
    if k == "steppeddial":
        o["titles"] = list(it.get("titles") or [])
        o["count"] = it.get("count", len(o["titles"]))
        o["index"] = it.get("index", 0)
    if k == "buttongrid":
        o["options"] = list(it.get("options") or [])
    if k == "tutorial":
        o["text"] = it.get("text") or ""
    if k == "track":
        o["filled"] = bool(it.get("filled"))
        o["midiclip"] = bool(it.get("midiclip"))
        o["group"] = it.get("group", "")
    return o


def mockup_page(pg):
    """Editor layout page -> mockup page (same shape as the mockup HTML files)."""
    name = pg.get("name") or pg.get("icon") or "Page"
    return {
        "icon": pg.get("icon") or (name[:2].strip() or str(pg.get("n", 1))),
        "name": name,
        "profile": pg.get("profile", ""),
        "w": pg.get("w") or pg.get("cols") or 16,
        "h": pg.get("h") or pg.get("rows") or 9,
        "items": [mockup_item(it) for it in pg.get("items", [])],
        "hw": [],
        "hwNote": "",
    }


def board_rel(out):
    """Path of the mockup relative to the folder that holds IDEA_BOARD.html (the board root)."""
    root = next((p for p in [out.parent] + list(out.parents) if (p / "IDEA_BOARD.html").is_file()), out.parent)
    try:
        return out.relative_to(root).as_posix()
    except ValueError:
        return out.name


def write_board_mockup(lpproj):
    """Write the board preview HTML next to the project: <stem>.html.
    Returns (board_relative_path, file:// url)."""
    p = lp_core.read_project(Path(lpproj))
    layout = lp_core.build_layout(p)
    pages = [mockup_page(pg) for pg in layout.get("pages", [])]
    out = Path(lpproj).parent / (Path(lpproj).stem + ".html")
    head = (
        '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        f'<title>Preview · {esc(out.stem)}</title>\n<style>\n'
        '*{box-sizing:border-box}\n'
        'html,body{margin:0;height:100%;background:#090912;color:#e8eaee;'
        'font:11px/1.4 "Segoe UI",system-ui,sans-serif;overflow:hidden;user-select:none}\n'
        '#app{display:grid;grid-template-columns:minmax(0,1fr) 64px;'
        'grid-template-rows:auto minmax(0,1fr);height:100%}\n'
        '#hb{grid-column:1 / -1;display:flex;align-items:center;gap:10px;padding:8px 14px;'
        'background:#0a0a0f;border-bottom:1px solid #222;font-size:13px}\n'
        '#hb .pprof{color:#888}\n#hb .src{color:#666;margin-left:auto}\n'
        '#stage{grid-column:1;grid-row:2;position:relative;min-height:0;overflow:hidden}\n'
        '#canvas{position:absolute}\n'
        '#pb{grid-column:2;grid-row:2;display:flex;flex-direction:column;align-items:center;'
        'gap:10px;padding:10px 0;background:#0d0d13;border-left:1px solid #1a1a22;overflow-y:auto}\n'
        '#pb button{font-size:22px;background:none;border:2px solid transparent;border-radius:50%;'
        'width:48px;height:48px;cursor:pointer;filter:grayscale(.7) brightness(.7)}\n'
        '#pb button.on{border-color:#fff;filter:none}\n'
        + PAGE_CSS +
        '\n</style>\n</head>\n<body>\n<div id="app">\n'
        '<div id="hb"><b id="cname"></b> <span class="pprof">—</span>'
        f'<span class="src">mockup: <code>{esc(str(out.resolve()))}</code> · '
        f'template: <code>{esc(str(p.path.resolve()))}</code> · '
        f'Template Editor · {datetime.now():%Y-%m-%d}</span></div>\n'
        '<div id="stage"><div id="canvas"></div></div>\n'
        '<div id="pb"></div>\n</div>\n<script>\n'
    )
    js = PAGE_JS.replace("/*PAGES*/", json.dumps(pages, ensure_ascii=False))
    out.write_text(head + js + "\n</script>\n</body>\n</html>\n", encoding="utf-8")
    return board_rel(out), out.resolve().as_uri()


def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
