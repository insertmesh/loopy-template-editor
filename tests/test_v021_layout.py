r"""v0.21: no name list or field is squeezed to a few pixels. The real page in a headless browser (Edge or Chrome), at two window
sizes: the widget panel (one and several widgets), the mixer (strip, several strips, Master), Find & replace, the backup popup.
TE-185: at 1366 and 1600 px, every row and popup new or changed since v0.21 (action cards of every widget, expanded; several mixed
widgets; the sub-panels and several selected items of the mixer; the popups): no list or text field under 60 px, none cut off.
A last run squeezes the lists on purpose, to see that the check notices.
Run: py -3 -I -X utf8 test_v021_layout.py [project.lpproj]"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
BROWSERS = [shutil.which(n) for n in ("msedge", "chrome", "chromium", "google-chrome")] + [
    os.path.join(os.environ.get(v, ""), p) for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
    for p in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")]
BROWSER = next((b for b in BROWSERS if b and Path(b).is_file()), None)
if not SOURCE.exists() or not BROWSER:
    print("skipped: no project (samples not in repo) or no Edge / Chrome")
    sys.exit(0)

MEASURE = r"""
<script>
window.addEventListener("load", ()=>setTimeout(()=>{
  const bad = [], seen = {}, errors = [];
  const name = e=>(e.id ? "#" + e.id : e.className ? "." + String(e.className).split(" ")[0] : e.tagName.toLowerCase()) +
    Object.keys(e.dataset || {}).map(k=>"[" + k + "=" + e.dataset[k] + "]").join("") + " in " + ((e.closest("[id]") || {}).id || "page");
  const check = where=>{
    let n = 0;
    document.querySelectorAll("select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=color]):not([type=file]), .plist, .pitem").forEach(e=>{
      if (!e.getClientRects().length || getComputedStyle(e).visibility === "hidden") return;
      n++;
      const r = e.getBoundingClientRect(), list = e.classList.contains("plist");
      const small = list ? e.children.length && (e.clientHeight < Math.min(40, e.scrollHeight) || r.width < 80) : r.width < 30 || r.height < 14;
      if (small) bad.push(where + ": " + name(e) + " " + Math.round(r.width) + "x" + Math.round(r.height));
    });
    seen[where] = n;
  };
  const step = (where, fn)=>{ try { fn(); check(where); } catch (e) { errors.push(where + ": " + e); } };
  const buttons = BASE[0].filter(i=>i.kind === "button" && (ACT.byObj[String(i.id)] || []).length).map(i=>i.uid);
  const strip = t=>mxOrder().find(i=>mo(i).t === t);
  step("one widget", ()=>{ setMode("setup"); sel = new Set(buttons.slice(0, 1)); tab = "a"; renderPanel(); });
  step("several widgets", ()=>{ sel = new Set(buttons.slice(0, 3)); renderPanel(); });
  step("mixer input", ()=>mxSelect(strip("HardwareAudioSource")));
  step("mixer colour", ()=>mxSelect(mxColours()[0]));
  step("mixer master", ()=>mxSelect(MASTER));
  step("several strips", ()=>{ mxSetMulti(mxOrder().slice(0, 3).map(i=>"strip|" + i)); renderPanel(); });
  step("find and replace", ()=>{ mxToggle(false); sel = new Set(buttons.slice(0, 5)); frOpen(buttons.slice(0, 5)); });
  step("backup popup", ()=>{ closeModal(); teSvBkDialog({n: 3, at: Date.now(), E: {}}); });
  /* TE-185 */
  const wide = [], cut = [], done = {};
  const fields = "select, textarea, input[type=text], input[type=number], input:not([type])";
  const measure = where=>{
    document.querySelectorAll(fields).forEach(e=>{
      if (!e.getClientRects().length || getComputedStyle(e).visibility === "hidden") return;
      done[where] = (done[where] || 0) + 1;
      const r = e.getBoundingClientRect(), id = where + ": " + name(e) + " " + Math.round(r.width) + "px";
      if (r.width < 58) wide.push(id);
      let out = r.left < -1 || r.right > innerWidth + 1;
      for (let p = e.parentElement; p && !out; p = p.parentElement){
        if (getComputedStyle(p).overflowX === "visible") continue;
        const q = p.getBoundingClientRect(); out = r.left < q.left - 1 || r.right > q.left + p.clientLeft + p.clientWidth + 1;
      }
      if (out) cut.push(id);
    });
  };
  const wstep = (where, fn)=>{ try { fn(); measure(where); } catch (e) { errors.push(where + ": " + e); } };
  const widgets = []; D.pages.forEach((p, i)=>itemsOf(i).forEach(it=>{ if (it.kind !== "track") widgets.push(it); }));
  const withActs = widgets.filter(it=>draftOf(it.uid).some(b=>b.a.length));
  const show_ = uids=>{ cur = itemByUid(uids[0]).page; show(cur); sel = new Set(uids); tab = "a"; renderPanel(); };
  wstep("action cards, one widget", ()=>{ closeModal(); mxToggle(false); setMode("setup");
    withActs.forEach(it=>draftOf(it.uid).forEach(b=>{ selG = b.g; b.a.forEach((a, i)=>teColSet(it.uid, b.g, i, false)); show_([it.uid]); measure("action cards, one widget"); })); });
  const mixed = []; withActs.forEach(it=>{ if (!mixed.some(x=>x.kind === it.kind)) mixed.push(it); });
  withActs.filter(it=>!mixed.includes(it)).slice(0, 3).forEach(it=>mixed.push(it));
  wstep("several mixed widgets", ()=>{ const ids = mixed.map(it=>it.uid), gs = [...new Set(ids.flatMap(u=>draftOf(u).map(b=>b.g)))];
    gs.forEach(g=>{ ids.forEach(u=>(draftOf(u).find(b=>b.g === g) || {a: []}).a.forEach((a, i)=>teColSet(u, g, i, false))); mSelG = g; show_(ids); measure("several mixed widgets"); }); });
  wstep("empty widget with a copy", ()=>{ const e = widgets.find(it=>!draftOf(it.uid).length); if (e){ copyActions(withActs[0]); show_([e.uid]); } else show_([withActs[0].uid]); });
  const sub = kind=>{ const k = allKeys(kind)[0]; if (!k) return false; const p = pk_(k); mxM = {kind: null, keys: []}; mxSelect(p.strip, {kind, id: p.id, strip: p.strip, where: p.x}); return true; };
  ["send", "dest", "fx"].forEach(kind=>wstep("mixer " + kind + " panel", ()=>sub(kind)));
  ["send", "dest", "fx"].forEach(kind=>wstep("several " + kind, ()=>{ mxSetMulti(allKeys(kind).slice(0, 3)); }));
  wstep("mixer bus", ()=>{ mxM = {kind: null, keys: []}; mxSelect(mxBuses()[0]); });
  wstep("mixer instrument", ()=>{ const s = strip("PluginAudioSource"); if (s) mxSelect(s); });
  wstep("duplicate popup", ()=>teDuplicateAsk([strip("HardwareAudioSource")]));
  wstep("paste send order popup", ()=>{ closeModal(); const from = mxOrder().find(i=>(mo(i).sends || []).length); mxCopySendOrderClip(from); openPasteSendOrder(mxOrder().filter(i=>i !== from && mo(i).sends).slice(0, 3)); });
  wstep("delete color popup", ()=>{ closeModal(); teDeleteColour(mxColours()[0]); });
  const out = document.createElement("pre"); out.id = "layoutresult"; out.textContent = JSON.stringify({bad, seen, errors, wide, cut, done});
  document.body.appendChild(out);
}, 500));
</script>
"""


def measure(page, size, tmp):
    r = subprocess.run([BROWSER, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
                        f"--user-data-dir={tmp / 'profile'}", f"--window-size={size}", "--virtual-time-budget=20000", "--dump-dom", page.as_uri()],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
    m = re.search(r'<pre id="layoutresult">(.*?)</pre>', r.stdout, re.S)
    return json.loads(html.unescape(m.group(1))) if m else {"bad": [], "seen": {}, "errors": ["the page did not answer: " + r.stderr[-500:]]}


sys.path.insert(0, str(APP / "editor"))
sys.path.insert(0, str(APP / "editor" / "lib"))
import editor_server as es  # noqa: E402

failed = 0


def ck(label, cond, extra=""):
    global failed
    failed += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "  " + str(extra)[:900]), flush=True)


with tempfile.TemporaryDirectory(prefix="te_layout_", ignore_cleanup_errors=True) as tmp:
    tmp = Path(tmp)
    os.environ["TE_BACKUP_DIR"] = str(tmp / "backups")
    shutil.copy2(SOURCE, tmp / "Layout.lpproj")
    es.add_recent, es.load_recent = (lambda p: []), (lambda: [])
    es.STATE["path"] = (tmp / "Layout.lpproj").resolve()
    text = es.render_page().decode("utf-8")
    end = text.rfind("</body>")
    end = len(text) if end < 0 else end
    page = tmp / "page.html"
    page.write_text(text[:end] + MEASURE + text[end:], encoding="utf-8")
    for size in ("1600,900", "1366,768", "1100,650"):
        got = measure(page, size, tmp)
        ck(f"{size}: every step ran", not got["errors"] and len(got["seen"]) == 8 and all(got["seen"].values()), (got["errors"], got["seen"]))
        ck(f"{size}: no name list or field is squeezed", not got["bad"], got["bad"][:12])
        if size != "1100,650":
            ck(f"{size}: TE-185 every new or changed row and popup was measured", len(got.get("done", {})) >= 10, got.get("done"))
            ck(f"{size}: TE-185 no list or text field under 60 px", not got.get("wide", ["?"]), sorted(set(got.get("wide", [])))[:14])
            ck(f"{size}: TE-185 no list or text field is cut off", not got.get("cut", ["?"]), sorted(set(got.get("cut", [])))[:14])
    page.write_text(text[:end] + "<style>.plist{max-height:6px !important}.prow input{width:4px !important}</style>" + MEASURE + text[end:], encoding="utf-8")
    got = measure(page, "1600,900", tmp)
    ck("the check notices squeezed lists and fields", any(".plist" in b for b in got["bad"]) and any("#mx" in b for b in got["bad"]), got["bad"][:6])

print("%d failed" % failed)
sys.exit(1 if failed else 0)
