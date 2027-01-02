r"""v0.22.002 top row: tooltip after 1 s, Zoom dropdown (the server's outer frame), Cancel for a Windows file window.
The Windows dialog is replaced by a stand-in that only waits: no window opens. The browser part needs Chrome (headless) and node.
Run: py -3 -I -X utf8 test_v022_2_g09_toprow.py [project.lpproj]   (TE_SHOTS=folder: one screenshot per zoom level)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(APP / "editor" / "lib"))
sys.path.insert(0, str(APP / "editor"))
import editor_server as es  # noqa: E402

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:600]))
    if not cond:
        fails.append(label)


def call(url, body=None, headers=None):
    r = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=dict(headers or {}, **({"X-TE": "1"} if body is not None else {})))
    with urllib.request.urlopen(r, timeout=30) as res:
        return res.read().decode("utf-8")


given = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT")
source = Path(given or HERE / "samples" / "TE_Demo.lpproj")
r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(APP / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
if not source.exists():
    print("skipped: no project")
    sys.exit(0)

with tempfile.TemporaryDirectory(prefix="te_g09_", ignore_cleanup_errors=True) as tmp:
    tmp = Path(tmp)
    proj = tmp / source.name
    shutil.copy2(source, proj)
    os.environ["TE_BACKUP_DIR"] = str(tmp / "backup")
    es.RECENT_FILE = tmp / "recent.json"
    es._DIALOG_CODE = "import time; time.sleep(60)"     # stand-in for the Windows dialog
    es.STATE["path"] = proj
    es.Handler.log_message = lambda *a: None
    srv = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d" % srv.server_address[1]

    ck("the browser's own request gets the zoom frame", '<iframe id="te">' in call(url + "/", headers={"Sec-Fetch-Dest": "document"}))
    ck("any other request gets the page itself", 'id="canvas"' in call(url + "/") and 'id="canvas"' in call(url + "/", headers={"Sec-Fetch-Dest": "iframe"}))
    for path in ("/api/load", "/api/globals/pick", "/api/globals/pickdir", "/api/controllers/pick", "/api/plugins/capture"):
        got = {}
        t = threading.Thread(target=lambda: got.update(json.loads(call(url + path, {}))))
        t.start()
        for _ in range(100):
            time.sleep(0.05)
            if es._PICK["procs"]:
                break
        t0 = time.time()
        call(url + "/api/pick_cancel", {})
        t.join(10)
        ck(path + ": cancel closes the waiting window and the request answers 'cancelled'", got.get("cancelled") is True and time.time() - t0 < 5 and not es._PICK["procs"], got)
    es._PICK_REQ.gen = es._PICK["gen"]
    es.cancel_picks()
    t0 = time.time()
    ck("a cancel that comes before the window is open: no window opens", es.native_pick("open") == "" and time.time() - t0 < 1)
    es._PICK_REQ.gen = es._PICK["gen"]
    es._DIALOG_CODE = "import sys; sys.stdout.write('X:/next.lpproj')"
    ck("the next file window works", es.native_pick("open") == "X:/next.lpproj")
    es._DIALOG_CODE = "import time; time.sleep(60)"
    ck("the start page has the Cancel button", "showPicking" in es.START_HTML and "/api/pick_cancel" in es.START_HTML)

    node = shutil.which("node")
    chrome = next((p for p in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") if Path(p).exists()), None)
    if not node or not chrome:
        print("skipped (browser part): no node or no Chrome")
    else:
        run = subprocess.run([node, str(HERE / "v022_2_g09_cdp.js"), chrome, url, str(tmp / "profile")] + ([os.environ["TE_SHOTS"]] if os.environ.get("TE_SHOTS") else []),
                             capture_output=True, text=True, encoding="utf-8", timeout=240)
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck(line[5:].split(" | ")[0], line.startswith("PASS "), line)
                n += 1
        ck("browser run finished", run.returncode == 0 and n > 20, (run.stderr or run.stdout)[-600:])
    es.cancel_picks()
    srv.shutdown()

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
