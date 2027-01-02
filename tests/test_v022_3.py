r"""v0.22: the parts that were hard to read or hit. The real page from a real (temporary) editor server in a headless browser
(Edge or Chrome) at 1366 and 1600 px: names cut in the middle, sizes of small controls, where messages appear, the side tabs,
a new action scrolled into view and opened, the keyboard focus after a redraw, the add-effect filter, the Controllers view.
Run: py -3 -I -X utf8 test_v022_3.py [project.lpproj]"""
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
  const skip = label=>out.push([label, null, ""]);
  const sleep = ms=>new Promise(r=>setTimeout(r, ms));
  const step = async (name, fn)=>{ try { await fn(); } catch (e) { ck(name + " ran to the end", false, String(e && e.stack)); } };
  const $ = id=>document.getElementById(id), all = (s, r)=>[...(r || document).querySelectorAll(s)];
  const box = e=>e.getBoundingClientRect(), px = e=>parseFloat(getComputedStyle(e).fontSize), shown = e=>e.getClientRects().length > 0;
  const key = k=>document.dispatchEvent(new KeyboardEvent("keydown", {key: k, bubbles: true}));
  const press = ()=>document.dispatchEvent(new Event("pointerdown", {bubbles: true}));
  const wide = innerWidth >= 1500;
  const widgets = []; D.pages.forEach((p, i)=>itemsOf(i).forEach(it=>{ if (it.kind !== "track") widgets.push(it); }));
  const withActs = widgets.filter(it=>draftOf(it.uid).some(b=>b.a.length));
  const select = its=>{ cur = its[0].page; show(cur); sel = new Set(its.map(i=>i.uid)); tab = "a"; renderPanel(); };
  const inView = e=>{ const r = box(e), p = box($("pbody")); return r.top >= p.top - 1 && (r.bottom <= p.bottom + 1 || r.height > p.height); };
  setMode("setup"); await sleep(100);

  await step("widget panel", async ()=>{
    const it = withActs.find(i=>draftOf(i.uid).some(b=>b.a.length > 1)) || withActs[0];
    select([it]); selG = draftOf(it.uid)[0].g; renderPanel();
    all("[data-acall]", $("pbody")).find(b=>b.dataset.acall === "0")?.click();
    const small = all(".acard .ab button, .acard .acol, .acolbar .tbs", $("pbody")).filter(shown).filter(b=>box(b).height < 21.5 || box(b).width < 21.5);
    ck("action cards: header buttons are at least 22 px", !small.length, small.map(b=>[b.textContent, box(b).width, box(b).height]));
    const n = draftOf(it.uid).find(b=>b.g === selG).a.length;
    for (let i = 0; i < 3; i++) { $("pbody").querySelector("#adda").click(); TE_TL.pick("Play/Stop"); }
    const last = $("pbody").querySelector(`.acard[data-i="${n + 2}"]`);
    ck("Add action: the new card is in view and open", last && inView(last) && !last.classList.contains("collapsed"), last && [box(last).top, box(last).bottom, box($("pbody")).bottom]);
    /* a gesture added by hand */
    const add = $("pbody").querySelector("#addg"), g = [...add.options].map(o=>o.value).find(v=>v);
    add.value = g; add.onchange({target: add}); TE_TL.pick("Play/Stop");
    const card = $("pbody").querySelector('.acard[data-i="0"]');
    ck("＋ gesture…: its new action is open and in view", card && !card.classList.contains("collapsed") && inView(card), card && card.className);
    ck("＋ gesture…: the actions of the other gestures stay closed", draftOf(it.uid).filter(b=>b.g !== g).every(b=>b.a.every((a, i)=>teIsCol(it.uid, b.g, i) || b.g === draftOf(it.uid)[0].g)));
    /* keyboard focus */
    const field = ()=>$("pbody").querySelector('.acard[data-i="0"] select[data-f="t"]');
    const change = ()=>{ const f = field(); f.focus(); f.value = [...f.options].map(o=>o.value).find(v=>v !== f.value); f.onchange(); return f; };
    key("ArrowDown"); let old = change();
    ck("keyboard: the focus is back on the changed list", document.activeElement === field() && field() !== old, document.activeElement && document.activeElement.outerHTML.slice(0, 120));
    document.activeElement.blur(); press(); change();
    ck("mouse: the focus is not forced back", document.activeElement === document.body, document.activeElement && document.activeElement.tagName);
    const other = document.createElement("input"); document.body.appendChild(other); key("Tab"); other.focus(); renderPanel();
    ck("a field the user went to keeps the focus", document.activeElement === other); other.remove();
    const sc = $("pbody").scrollTop; key("ArrowDown"); change();
    ck("keyboard focus does not scroll the panel", Math.abs($("pbody").scrollTop - sc) < 2, [sc, $("pbody").scrollTop]);
  });

  await step("several widgets", async ()=>{
    const its = withActs.slice(1, 4);
    select(its);
    const add = $("pbody").querySelector("#maddg"), free = spGestureChoices(its).filter(e=>e.fit.some(it=>!draftOf(it.uid).some(x=>x.g === e.g)));
    const g = free.find(e=>e.fit.length === its.length) ? free.find(e=>e.fit.length === its.length).g : free[0].g;
    add.value = g; add.onchange(); TE_TL.pick("Play/Stop");
    const open = all(".mcard", $("pbody")).filter(c=>!c.classList.contains("collapsed"));
    ck("＋ gesture…, several widgets: the new action is open and in view", open.length >= 1 && inView(open[open.length - 1]), all(".mcard", $("pbody")).map(c=>c.className));
    const b = $("pbody").querySelector("#maddall"); b.click(); TE_TL.pick("Play/Stop");
    const o2 = all(".mcard:not(.collapsed)", $("pbody"));
    ck("Add action to all: the new card is in view", o2.length && inView(o2[o2.length - 1]));
  });

  await step("messages", async ()=>{
    select([withActs[0]]);
    toast("Actions copied", "A long message. ".repeat(30));
    const t = box($("toast")), bar = box($("bottom")), panel = box($("panel"));
    ck("message: at the bottom, above the bottom bar", t.bottom <= bar.top + 1 && t.top > innerHeight / 2, [t.top, t.bottom, bar.top]);
    ck("message: clear of the side panel", t.right <= panel.left + 1, [t.right, panel.left]);
    ck("message: centred, several lines, nothing cut off", Math.abs((t.left + t.right) / 2 - innerWidth / 2) < 2 && t.height > 40 && $("toast").scrollWidth <= $("toast").clientWidth + 1, [t.left, t.right, t.height]);
    $("toast").style.display = "none";
  });

  await step("tabs and palette", async ()=>{
    if (!wide){
      const tabs = all("#tabs button"), p = box($("panel"));
      ck("side tabs: all inside the panel, on one line", tabs.every(b=>box(b).right <= p.right + 1 && b.scrollWidth <= b.clientWidth + 1 && box(b).height < 45), tabs.map(b=>[b.textContent, box(b).right, box(b).height, p.right]));
    }
    const lab = all("#pal .palb span");
    ck("palette: names are 11 px and complete", lab.every(s=>px(s) >= 11 && s.scrollWidth <= s.clientWidth + 1), lab.map(s=>[s.textContent, px(s), s.scrollWidth, s.clientWidth]));
    ck("palette: the hint is in the tooltip of the entries", !document.querySelector(".palhint") && all("#pal .palb").every(b=>b.title.includes("Right-click = choose a variant.")));
  });

  await step("recent files", async ()=>{
    const o = [...$("recent").options].slice(1)[0];
    if (!o) return skip("recent files: none");
    ck("recent files: the file name comes first", o.textContent.startsWith(o.value.split(/[\\/]/).pop()), [o.textContent, o.value]);
  });

  await step("MIDI tab", async ()=>{
    const it = widgets.find(i=>(i.midi || []).some(s=>s.includes("[profile")));
    if (!it) return skip("MIDI tab: no mapped widget");
    select([it]); tab = "i"; renderPanel();
    const row = $("pbody").querySelector(".drow"), lines = all("span span", row);
    const prof = midiBindings(it.uid)[0].profile;
    ck("MIDI tab: two lines, the second names the profile", lines.length === 2 && lines[1].textContent.includes(prof) && box(lines[1]).top > box(lines[0]).top, row.textContent);
    ck("MIDI tab: nothing cut off", row.scrollWidth <= row.clientWidth + 1);
  });

  await step("mixer", async ()=>{
    sel = new Set(); tab = "m"; mxToggle(true); renderPanel(); await sleep(50);
    const names = all(".sth em.mid, .fx .mid").filter(shown);
    const lost = names.filter(n=>{ const t = n.querySelector(".nt"), r = box(n.closest(".sth, .fx")); return !!t.textContent && (box(t).right > r.right + 1 || box(t).width < 1); });
    ck("mixer: the end of a long strip / effect name is always there", names.length && !lost.length, lost.map(n=>n.textContent));
    const small = all(".snd .sno, .snd .sgrip, .vel, .fx").filter(shown).filter(e=>px(e) < 11);
    ck("mixer: send numbers, grips, velocity and effects are at least 11 px", !small.length, small.slice(0, 5).map(e=>[e.className, px(e)]));
    const btn = all("#mxstrips .cell .add, #mxstrips .fx .eye").filter(shown), tiny = btn.filter(b=>box(b).width < 19.5 || box(b).height < 19.5);
    ck("mixer: ＋ and eye buttons are at least 20 px", btn.length && !tiny.length, tiny.slice(0, 5).map(b=>[b.className, box(b).width, box(b).height]));
    const tall = all("#mxstrips .fx").filter(shown).filter(e=>box(e).height > 18);
    ck("mixer: effect chips are no taller than before", !tall.length, tall.slice(0, 3).map(e=>box(e).height));
    const s = mxOrder().find(i=>["HardwareAudioSource", "PluginAudioSource"].includes(mo(i).t));
    mxSet(s, {balance: -0.3799988329410553}); mxSelect(s);
    ck("mixer panel: balance with 2 decimals", $("mxbal").value === "-0.38", $("mxbal").value);
    const add = all('#mxstrips .cell .add[data-add="pre"]')[0];
    add.click();
    const f = $("menu").querySelector(".mfilter"), items = ()=>all("div:not(.h)", $("menu")).filter(d=>d.style.display !== "none");
    ck("add effect: the filter box has the focus", f && document.activeElement === f);
    const n = items().length; f.value = "lowp"; f.oninput();
    const left = items();
    ck("add effect: the filter narrows the list", left.length < n && left.every(d=>d.textContent.toLowerCase().includes("lowp")), [n, left.map(d=>d.textContent)]);
    f.value = ""; f.oninput();
    ck("add effect: an empty filter shows all again", items().length === n);
    f.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
    ck("add effect: Esc closes the list", $("menu").style.display === "none");
    mxToggle(false); tab = "a"; renderPanel();
  });

  await step("plugins", async ()=>{
    $("plbtn").click(); await sleep(100);
    const q = $("plq") || (all("button", $("plroot")).find(b=>/Library/.test(b.textContent))?.click(), $("plq"));
    if (!q) return skip("plugins: no library");
    const insts = ()=>all("tr[data-inst]", $("plroot")).length, before = insts();
    q.value = "zzzz-nothing"; q.oninput({target: q});
    ck("plugins: the search filters the instruments table too", before > 0 && insts() === 0, [before, insts()]);
    const q2 = $("plq"); q2.value = "lowp"; q2.oninput({target: q2});
    const rows = all("tr[data-key] td:nth-child(2)", $("plroot")).map(t=>t.textContent.trim());
    ck("plugins: rows of the same plugin can be told apart", new Set(rows).size === rows.length, rows);
    const q3 = $("plq"); q3.value = ""; q3.oninput({target: q3});
    $("plbtn").click();
  });

  await step("find and replace", async ()=>{
    mxToggle(false); setMode("setup");
    const its = withActs.slice(0, 5); sel = new Set(its.map(i=>i.uid)); frOpen(its.map(i=>i.uid));
    FR.type = "widget"; FR.find = FR_ANY; frRender(); frFind();
    FR.tick = new Set(); frDraw();
    ck("find: Replace… is greyed out with 0 ticked rows", FR.rows.length && $("frrepl").disabled, [FR.rows.length, $("frrepl").disabled]);
    FR.tick = new Set([0]); frDraw();
    ck("find: Replace… works with a ticked row", !$("frrepl").disabled);
    closeModal();
  });

  await step("controllers", async ()=>{
    teCtrl.open();
    let W, d;
    for (let i = 0; i < 60; i++){ await sleep(100); const f = all("iframe").pop(); W = f && f.contentWindow; d = W && W.document; if (d && d.querySelector("#page .w")) break; }
    const q = s=>d.querySelector(s), top = e=>Math.round(e.getBoundingClientRect().top);
    const esc_ = ()=>d.dispatchEvent(new W.KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
    const y = top(q("#page"));
    q('[data-tool="map"]').click();
    ck("Controllers: the banner does not move the page", top(q("#page")) === y && getComputedStyle(q("#prompt")).visibility === "visible", [y, top(q("#page"))]);
    esc_();
    ck("Controllers: Esc in Map goes back to Select only", teCtrl.isOpen() && q('[data-tool="select"]').classList.contains("on") && getComputedStyle(q("#prompt")).visibility === "hidden");
    q('[data-tool="map"]').click(); q("#promptCancel").click();
    ck("Controllers: the banner button does the same", q('[data-tool="select"]').classList.contains("on"));
    const c = q("#closeBtn").getBoundingClientRect(), e = q("#csvBtn").getBoundingClientRect();
    if (W.innerWidth < 1600){
      ck("Controllers, narrow: Close and Export at the top right", c.top < 40 && e.top < 40 && c.right > W.innerWidth - 30, [c.top, c.right, e.top, W.innerWidth]);
    }
    const p = q("#ctrlPane");
    ck("Controllers: the controller side has no horizontal scrollbar", p.scrollWidth <= p.clientWidth + 1, [p.scrollWidth, p.clientWidth]);
    const titles = all("#page .w", d).map(w=>w.title.split(" · ").slice(0, -1).join(" · "));
    const twice = titles.filter((t, i)=>titles.indexOf(t) !== i);
    ck("Controllers: widgets of one page have different names in messages", !twice.length, twice.slice(0, 6));
    teCtrl.open && q("#closeBtn").click();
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


tmp = Path(tempfile.mkdtemp(prefix="te_v022_3_"))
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
