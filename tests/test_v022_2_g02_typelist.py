r"""v0.22.002 g02 (SW-10, SW-11): the one list in which an action type is chosen (filter box, most used on top, keyboard) and "+ Add action"
asking for the type first. The real page from a temporary editor server in a headless browser at 1366 and 1600 px.
Run: py -3 -I -X utf8 test_v022_2_g02_typelist.py [project.lpproj]"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
LIB = APP / "editor" / "lib"
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
BROWSERS = [shutil.which(n) for n in ("msedge", "chrome", "chromium", "google-chrome")] + [
    os.path.join(os.environ.get(v, ""), p) for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
    for p in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")]
BROWSER = next((b for b in BROWSERS if b and Path(b).is_file()), None)
if not SOURCE.exists() or not BROWSER:
    print("skipped: no project (samples not in repo) or no Edge / Chrome")
    sys.exit(0)
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(APP / "editor"))
import editor_server as es  # noqa: E402

PAGE = r"""
<script>
window.addEventListener("load", ()=>setTimeout(async ()=>{
  const out = [], ck = (label, ok, extra)=>out.push([label, !!ok, ok ? "" : JSON.stringify(extra === undefined ? "" : extra).slice(0, 600)]);
  const sleep = ms=>new Promise(r=>setTimeout(r, ms));
  const step = async (name, fn)=>{ try { await fn(); } catch (e) { ck(name + " ran to the end", false, String(e && e.stack)); } };
  const $ = id=>document.getElementById(id), all = (s, r)=>[...(r || document).querySelectorAll(s)];
  const P = ()=>$("pbody"), list = ()=>$("teTypes"), inp = ()=>list().querySelector(".tlq");
  const shown = ()=>all(".tli", list()).filter(e=>e.getClientRects().length);
  const type = t=>{ inp().value = t; inp().oninput(); };
  const key = (k, el)=>(el || inp()).dispatchEvent(new KeyboardEvent("keydown", {key: k, bubbles: true, cancelable: true}));
  const down = el=>{ const e = new MouseEvent("mousedown", {bubbles: true, cancelable: true, button: 0}); el.dispatchEvent(e); return e; };
  const outside = ()=>document.body.dispatchEvent(new Event("pointerdown", {bubbles: true}));
  const inside = ()=>{ const r = list().getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; };
  const state = ()=>JSON.stringify([E.actions, E.drafts]);
  const widgets = []; D.pages.forEach((p, i)=>itemsOf(i).forEach(it=>{ if (it.kind !== "track") widgets.push(it); }));
  const withActs = widgets.filter(it=>draftOf(it.uid).some(b=>b.a.length));
  const select = its=>{ cur = its[0].page; show(cur); sel = new Set(its.map(i=>i.uid)); tab = "a"; renderPanel(); };
  const acts = it=>(draftOf(it.uid).find(b=>b.g === selG) || {a: []}).a;
  setMode("setup"); await sleep(100);
  const it = withActs[0];

  await step("add action", async ()=>{
    select([it]); selG = draftOf(it.uid)[0].g; renderPanel();
    const s0 = state(), n = acts(it).length;
    P().querySelector("#adda").click();
    ck("+ Add action opens the list, nothing is added yet", list() && state() === s0);
    ck("the filter box has the focus", document.activeElement === inp());
    ck("the list is inside the window", inside(), list().getBoundingClientRect());
    const counts = teTlCounts(), top = Math.max(...Object.values(counts));
    ck("the most used kind of the project is first", counts[teTlWord(shown()[0].dataset.v)] === top, [shown()[0].dataset.v, counts]);
    ck("every kind is listed once", shown().length === RA.length && new Set(shown().map(e=>e.dataset.v)).size === RA.length, [shown().length, RA.length]);
    ck("no usage counts on screen", shown().every(e=>e.textContent === e.dataset.v));
    key("Escape"); ck("Escape: closed, nothing added", !list() && state() === s0);
    P().querySelector("#adda").click(); outside(); ck("a click outside: closed, nothing added", !list() && state() === s0);
    P().querySelector("#adda").click(); type("MUT bus");
    ck("filter ignores capitals and finds parts of words", shown().length && shown().every(e=>/mut/i.test(e.textContent) && /bus/i.test(e.textContent)), shown().map(e=>e.textContent));
    type("lay"); const want = shown()[1].dataset.v; key("ArrowDown"); key("ArrowDown"); key("ArrowUp"); key("Enter");
    ck("arrows and Enter: that kind is added", !list() && acts(it).length === n + 1 && aName(acts(it)[n]) === want, [want, acts(it).map(aName)]);
    undo(); ck("Ctrl+Z takes it back", state() === s0);
  });

  await step("card type field", async ()=>{
    select([it]); selG = draftOf(it.uid)[0].g; renderPanel();
    const s = P().querySelector('select[data-f="act"]'), was = s.value, s0 = state();
    ck("the type field opens this list, not the browser's", down(s).defaultPrevented && !!list());
    key("Escape"); ck("Escape keeps the kind", !list() && state() === s0 && s.value === was);
    key("Enter", s); ck("Enter on the field opens it too", !!list());
    type("solo"); const want = shown()[0].dataset.v; shown()[0].click();
    ck("a click on an entry changes the kind", aName(acts(it)[0]) === want, [want, aName(acts(it)[0])]);
    undo(); ck("Ctrl+Z takes the change back", state() === s0);
  });

  await step("new gesture", async ()=>{
    select([it]);
    const add = P().querySelector("#addg"), g = [...add.options].map(o=>o.value).find(v=>v), s0 = state(), n = draftOf(it.uid).length;
    add.value = g; add.onchange({target: add}); key("Escape");
    ck("new gesture + Escape: no gesture, no action", state() === s0 && P().querySelector("#addg").value === "");
    const a2 = P().querySelector("#addg"); a2.value = g; a2.onchange({target: a2}); type("tap tempo"); key("Enter");
    const b = draftOf(it.uid).find(x=>x.g === g);
    ck("new gesture: added with the chosen kind", draftOf(it.uid).length === n + 1 && b && b.a.length === 1 && aName(b.a[0]) === "Tap Tempo", b && b.a.map(aName));
    undo(); ck("Ctrl+Z takes it back", state() === s0);
  });

  await step("several widgets", async ()=>{
    const its = withActs.slice(1, 4); select(its);
    const s0 = state(), add = P().querySelector("#maddg");
    const g = spGestureChoices(its).find(e=>e.fit.some(i=>!draftOf(i.uid).some(x=>x.g === e.g))).g;
    add.value = g; add.onchange(); key("Escape"); ck("several: new gesture + Escape adds nothing", state() === s0);
    const a2 = P().querySelector("#maddg"); a2.value = g; a2.onchange(); type("tap tempo"); key("Enter");
    ck("several: new gesture gets the chosen kind", its.some(i=>draftOf(i.uid).some(x=>x.g === g && x.a.some(a=>aName(a) === "Tap Tempo"))));
    undo();
    select(its);
    if (mSelG){
      P().querySelector("#maddall").click(); ck("Add action to all: asks first", list() && state() === s0);
      type("tap tempo"); key("Enter");
      ck("Add action to all: the chosen kind on each", its.every(i=>draftOf(i.uid).find(x=>x.g === mSelG).a.some(a=>aName(a) === "Tap Tempo")));
      undo(); ck("one Ctrl+Z takes it back", state() === s0);
    }
    select(its);
    const mk = P().querySelector("select[data-mk]");
    ck("Change kind for all: opens the same list", down(mk).defaultPrevented && !!list() && shown().length && inside());
    type("tap tempo"); key("Enter");
    ck("Change kind for all: changed", state() !== s0 && !list());
    undo();
  });

  await step("find and replace", async ()=>{
    sel = new Set(); frOpen(null); FR.type = "action"; FR.f = {act2: {m: "is", t: ""}}; frRender(); frFind();
    const f = document.querySelector('select[data-frw="act2"]');
    ck("Find & replace, Action is exactly: same list, above the window", down(f).defaultPrevented && !!list() && inside() && document.elementFromPoint(list().getBoundingClientRect().left + 20, list().getBoundingClientRect().top + 20).closest("#teTypes"));
    ck("... Any stays the first entry", shown()[0].textContent === "Any", shown().slice(0, 2).map(e=>e.textContent));
    (shown().find(e=>e.dataset.v === "Play/Stop") || shown()[1]).click();
    ck("... the choice filters", !!FR.f.act2.t, FR.f.act2);
    FR.tick = new Set(frShown().map(x=>x.i)); FR.repOpen = true; frDraw();
    const r = document.querySelector("#frnabox #frpr");
    if (r){ ck("Find & replace, Replace with: same list", down(r).defaultPrevented && !!list() && shown().every(e=>e.dataset.v !== "")); if (!shown().length){ ck("Replace with: choices", false, [r.options.length, [...r.options].slice(0, 6).map(o=>[o.value, o.text, o.disabled]), FR.rows.length, list() && list().innerHTML.slice(0, 300), FR.f.act2]); return; } const v = shown()[0].dataset.v; shown()[0].click(); ck("... the choice is taken", FR.repl === v, [FR.repl, v]); }
    else ck("Find & replace: Replace with is there", false, [FR.rows.length, FR.tick.size]);
    closeModal(); if (list()) outside();
  });

  const pre = document.createElement("pre"); pre.id = "zz"; pre.textContent = JSON.stringify(out); pre.style.display = "none"; top.document.body.appendChild(pre);
}, 300));
</script>
"""

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:700]))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_v022_g02_"))
real_recent, real_render, srv = es.RECENT_FILE, es.render_page, None
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    os.environ["TE_BACKUP_DIR"] = str(tmp / "backups")   # pending changes are also kept on the PC: not in the real folder
    proj = tmp / "project.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    es.add_recent(proj)

    def render(*a, **k):
        page = real_render(*a, **k).decode("utf-8")
        i = page.rfind("</body>")
        return (page[:i] + PAGE + page[i:]).encode("utf-8")

    es.render_page = render
    es.Handler.log_message = lambda *a: None
    srv = ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    for size in ("1390,868", "1624,992"):   # about 1366 x 768 and 1600 x 900 inside the window
        print("window", size)
        r = subprocess.run([BROWSER, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
                            "--user-data-dir=" + str(tmp / ("profile_" + size.split(",")[0])), "--window-size=" + size,
                            "--virtual-time-budget=60000", "--dump-dom", "http://127.0.0.1:%d/" % srv.server_address[1]],
                           capture_output=True, timeout=400)
        m = re.search(r'<pre id="zz"[^>]*>(.*?)</pre>', r.stdout.decode("utf-8", "replace"), re.S)
        ck("the page harness ran to its end", m, r.stderr[-600:])
        for label, ok, extra in (json.loads(html.unescape(m.group(1))) if m else []):
            if ok is None:
                print("  skipped: " + label)
            else:
                ck(label, ok, extra)
finally:
    if srv:
        srv.shutdown()
        srv.server_close()
    es.RECENT_FILE, es.render_page = real_recent, real_render
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
