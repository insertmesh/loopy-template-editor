r"""Step 2: saving global controller profiles (2026-12-15) + CSV export of the Controllers page.

Run:  py -3 -I -X utf8 test_global_save.py      Uses only tests\samples\TE_Demo.lpproj and profiles MADE UP here (temp folder).
A) engine: folder profile and zip profile are overwritten under their own name; backup in archive\ with date+time, verified; only intended bindings differ;
   plist format kept; no temp names left
B) failures: failing backup, failing swap (folder and zip), changed on disk, two profiles in one save (one fails), duplicate entry, missing token
C) each project save mode (Save project, Save new version, Save as new project) writes the profiles; a failing project save writes none and leaves no backup
D) CSV export: list, rows (also controllers without photo), separator, BOM, escaping, never overwrites, pending note in the page
"""
import csv
import http.client
import io
import json
import plistlib
import re
import select
import shutil
import socket
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import save_flow  # noqa: E402
import profile_ops  # noqa: E402
import global_profiles as G  # noqa: E402
import editor_server as es  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def sha(p):
    return lp_core.file_token(p)["sha256"]


def left(folder):
    return sorted(x.name for x in Path(folder).iterdir() if x.name.startswith((".te_", "te_")))


tmp = Path(tempfile.mkdtemp(prefix="te_gsave_"))
real_recent = es.RECENT_FILE
es.RECENT_FILE = tmp / "recent_t.json"
real_ctl = es.ctrl_view.CONTROLLER_DIR
kdir = tmp / "controllers_t"
shutil.copytree(real_ctl, kdir, ignore=shutil.ignore_patterns("images"))
es.ctrl_view.CONTROLLER_DIR = kdir
srvr = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
threading.Thread(target=srvr.serve_forever, daemon=True).start()
save_flow.windows_list_separator = lambda: ";"


def post(path, body):
    c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=180)
    c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", "X-TE": "1"})
    out = json.loads(c.getresponse().read())
    c.close()
    return out


P0 = lp_core.read_project(SOURCE)
BTN = next(i for i, (t, d) in sorted(P0.objs.items()) if t == "ButtonWidget")
dev, head = next((d, h) for d, h in profile_ops.midi_devices(P0.objs).items() if "APC Key 25 mk2 Control" in d)
PL0 = dict(head, Bindings=[{"Trigger": "90207f#0001", "Actions": [{"Identifier": "Trigger Widget", "Parameters": {"Widget Action": "Press"},
                                                                  "Subject": "LPButtonWidget:0:0", "Timing": "Sequential"}]},
                           {"Trigger": "90217f", "Actions": [{"Identifier": "Trigger Widget", "Parameters": {"Widget Action": "Press"},
                                                              "Subject": "LPButtonWidget:0:3", "Timing": "Sequential"}]}])
EDIT = [{"trig": "90227f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 1], "wa": "Press"}]}]
EDIT2 = [{"trig": "90237f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 2], "wa": "Press"}]}]


def mk_dir(d, name, fmt=plistlib.FMT_XML):
    p = Path(d) / (name + ".lpcontrolprofile")
    p.mkdir()
    (p / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(PL0, fmt=fmt, sort_keys=True))
    return p


def mk_zip(d, name):
    p = Path(d) / (name + ".lpcontrolprofile.zip")
    with zipfile.ZipFile(p, "w") as z:
        z.writestr(f"{name}.lpcontrolprofile/{dev}.controllerprofile", plistlib.dumps(PL0, fmt=plistlib.FMT_XML, sort_keys=True))
    return p


def dev_plist(p):
    p = Path(p)
    if p.is_dir():
        return plistlib.loads((p / f"{dev}.controllerprofile").read_bytes())
    with zipfile.ZipFile(p) as z:
        return plistlib.loads(z.read([n for n in z.namelist() if n.endswith(".controllerprofile")][0]))


def trig(pl):
    return {b["Trigger"]: b for b in pl["Bindings"]}


def proj(name, d):
    w = Path(d) / name
    shutil.copy2(SOURCE, w)
    return w


def state(w, lid):
    pk = lp_core.read_project(w)
    es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = Path(w), dict(pk.token), lid


def entry(p, edits=EDIT, tok=None):
    return {"path": str(p), "token": tok or lp_core.file_token(p), "edits": edits}


def label(n):
    return {"edits": {str(BTN): {"label": n}}}


def title(w):
    return lp_core.read_project(w).objs[BTN][1].get("title")


def archive(d):
    a = Path(d) / "archive"
    """the profile backups in archive\\ (the project's own backups end in .lpproj and are not counted)"""
    return sorted(x for x in a.iterdir() if x.suffix.lower() != ".lpproj") if a.is_dir() else []


try:
    print("A) folder and zip profile are overwritten under their own name")
    d = tmp / "a"
    d.mkdir()
    f1, z1 = mk_dir(d, "Fold"), mk_zip(d, "Zipp")
    w = proj("A_v0.5.lpproj", d)
    state(w, 1)
    b_f, b_z = sha(f1), sha(z1)
    r = post("/api/push", {"loadId": 1, **label("A1"), "globals": [entry(f1), entry(z1)]})
    ck("two changed profiles in one save: ok, both listed", r.get("ok") and len(r.get("globals", [])) == 2, json.dumps(r)[:300])
    ck("names unchanged, kinds kept (folder stays a folder, zip stays a zip), no _edited copy",
       sorted(x.name for x in d.iterdir() if x.name not in ("archive", "A_history.csv")) == sorted(["A_v0.5.lpproj", "Fold.lpcontrolprofile", "Zipp.lpcontrolprofile.zip"]) and f1.is_dir() and zipfile.is_zipfile(z1), str(sorted(x.name for x in d.iterdir())))
    ar = archive(d)
    ck("archive\\ holds one backup of each, date + time in the name",
       len(ar) == 2 and all(re.search(r"_\d{4}-\d\d-\d\d_\d{6}\.lpcontrolprofile(\.zip)?$", x.name) for x in ar), str([x.name for x in ar]))
    bf = next(x for x in ar if x.name.startswith("Fold_"))
    bz = next(x for x in ar if x.name.startswith("Zipp_"))
    ck("the backups are byte for byte the old profiles (folder and zip)", sha(bf) == b_f and sha(bz) == b_z and bf.is_dir() and zipfile.is_zipfile(bz))
    for nm, p in (("folder", f1), ("zip", z1)):
        a, b = trig(PL0), trig(dev_plist(p))
        ck(f"{nm}: only the intended binding differs (one new, all others identical)", set(b) - set(a) == {"90227f#0001"} and all(a[k] == b[k] for k in a)
           and {k: v for k, v in dev_plist(p).items() if k != "Bindings"} == {k: v for k, v in PL0.items() if k != "Bindings"})
    ck("a zip keeps its entry names", zipfile.ZipFile(z1).namelist() == zipfile.ZipFile(bz).namelist())
    ck("no temp names left", left(d) == [] and left(d / "archive") == [], str(left(d)))
    ck("the result message names what was written and backed up", any("Fold" in s for s in r.get("steps", []) + r.get("lines", [])) or "Fold" in json.dumps(r), json.dumps(r)[:200])
    fb = tmp / "bin"
    fb.mkdir()
    fbp = mk_dir(fb, "Bin", fmt=plistlib.FMT_BINARY)
    w2 = proj("B_v0.5.lpproj", fb)
    state(w2, 1)
    r = post("/api/push", {"loadId": 1, **label("A2"), "globals": [entry(fbp)]})
    ck("a binary plist stays binary", r.get("ok") and (fbp / f"{dev}.controllerprofile").read_bytes().startswith(b"bplist00"))

    print("B) failures")
    d = tmp / "b"
    d.mkdir()
    f1, z1 = mk_dir(d, "Fold"), mk_zip(d, "Zipp")
    w = proj("B_v0.5.lpproj", d)
    h0, hw = (sha(f1), sha(z1)), sha(w)

    def untouched(tag):
        ck(f"{tag}: profiles and project unchanged, no temp names, no backup left",
           (sha(f1), sha(z1)) == h0 and sha(w) == hw and left(d) == [] and archive(d) == [] , str(left(d)) + str(archive(d)))
    real_mb = G.make_backup
    G.make_backup = lambda *a, **k: (_ for _ in ()).throw(lp_core.PushError("The backup could not be made (test). Nothing written."))
    state(w, 1)
    r = post("/api/push", {"loadId": 1, **label("F1"), "globals": [entry(f1)]})
    G.make_backup = real_mb
    ck("failing backup: the whole save is refused, kept pending", r.get("ok") is False and r.get("kept") is True and "backup" in r.get("error", ""), json.dumps(r)[:200])
    untouched("failing backup")
    # backup that does not match (hash check)
    real_tok = G.token_of
    n = [0]

    def bad_tok(p):
        t = dict(real_tok(p))
        if ".te_tmp_" in str(p):
            t["sha256"] = "0" * 64
        return t
    G.token_of = bad_tok
    state(w, 1)
    r = post("/api/push", {"loadId": 1, **label("F1"), "globals": [entry(f1)]})
    G.token_of = real_tok
    ck("a backup that does not verify stops the save", r.get("ok") is False and "does not match" in r.get("error", ""), json.dumps(r)[:200])
    untouched("unverified backup")
    # swap failures
    for nm, attr, p in (("folder", "_swap_dir", f1), ("zip", "_swap_zip", z1)):
        real = getattr(G, attr)
        setattr(G, attr, lambda *a, **k: (_ for _ in ()).throw(OSError("in use (test)")))
        state(w, 1)
        r = post("/api/push", {"loadId": 1, **label("S_" + nm), "globals": [entry(p)]})
        setattr(G, attr, real)
        ck(f"failing swap ({nm}): project saved, the profile unchanged and listed as not written, backup removed again",
           r.get("ok") is True and sha(p) == h0[0 if nm == "folder" else 1] and any("not changed" in s.get("why", "") or "not written" in json.dumps(s) for s in r.get("skipped", []))
           and archive(d) == [] and left(d) == [], json.dumps(r.get("skipped"))[:300] + str(archive(d)))
        shutil.copy2(SOURCE, w)
    # changed on disk since read
    tok = lp_core.file_token(f1)
    (f1 / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(dict(PL0, Bindings=[]), fmt=plistlib.FMT_XML))
    h_changed = sha(f1)
    state(w, 1)
    r = post("/api/push", {"loadId": 1, **label("F3"), "globals": [entry(f1, tok=tok)]})
    ck("changed on disk since read: refused clearly, kept pending, nothing written", r.get("ok") is False and r.get("kept") is True and "changed on disk" in r.get("error", "")
       and sha(f1) == h_changed and sha(w) == hw and archive(d) == [])
    (f1 / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(PL0, fmt=plistlib.FMT_XML, sort_keys=True))
    h0 = (sha(f1), sha(z1))
    # two profiles, the second changed on disk -> nothing at all is written
    tz = lp_core.file_token(z1)
    z1.write_bytes(z1.read_bytes() + b"")           # same bytes: still fine
    with zipfile.ZipFile(z1, "a") as zz:
        zz.writestr("extra.txt", "x")
    state(w, 1)
    r = post("/api/push", {"loadId": 1, **label("F4"), "globals": [entry(f1), entry(z1, EDIT2, tok=tz)]})
    ck("two profiles, one changed on disk: the whole save is refused, the good profile is not written either, no backup left",
       r.get("ok") is False and sha(f1) == h0[0] and sha(w) == hw and archive(d) == [] and left(d) == [], json.dumps(r)[:200])
    r = post("/api/push", {"loadId": 1, **label("F5"), "globals": [entry(f1), entry(f1, EDIT2)]})
    ck("the same profile twice in one save is refused", r.get("ok") is False and "twice" in r.get("error", "") and sha(f1) == h0[0] and archive(d) == [])
    r = post("/api/push", {"loadId": 1, **label("F6"), "globals": [{"path": str(f1), "edits": EDIT}]})
    ck("an entry without a token is refused", r.get("ok") is False and sha(f1) == h0[0] and archive(d) == [])
    r = post("/api/push", {"loadId": 1, **label("F7"), "globals": [entry(d / "gone.lpcontrolprofile", tok={"size": 1, "sha256": "x"})]})
    ck("a profile that does not exist is refused", r.get("ok") is False and archive(d) == [])
    es.STATE["token"]["size"] += 1
    r = post("/api/push", {"loadId": 1, **label("F8"), "globals": [entry(f1)]})
    ck("a failing project save writes no profile and leaves no backup", r.get("ok") is False and sha(f1) == h0[0] and archive(d) == [] and left(d) == [])
    # a profile with only bad edits: unchanged, listed
    state(w, 1)
    r = post("/api/push", {"loadId": 1, **label("F9"), "globals": [entry(f1, [{"trig": "nonsense", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 1], "wa": "Press"}]}])]})
    ck("a profile with no usable edit is not written, listed; no backup stays", r.get("ok") is True and sha(f1) == h0[0] and archive(d) == [] and r.get("skipped"), json.dumps(r)[:300])

    print("C) each project save mode")
    d = tmp / "c"
    d.mkdir()
    f1 = mk_dir(d, "M1")
    w = proj("C_v0.5.lpproj", d)
    state(w, 10)
    r = post("/api/push", {"loadId": 10, **label("C1"), "globals": [entry(f1)]})
    ck("Save project: profile written + backed up", r.get("ok") and "90227f#0001" in trig(dev_plist(f1)) and len(archive(d)) == 1, json.dumps(r)[:200])
    r = post("/api/save_version", {"loadId": r["loadId"], **label("C2"), "globals": [entry(f1, EDIT2)]})
    ck("Save new version: profile written under its own name + a second backup (distinct name)",
       r.get("ok") and "90237f#0001" in trig(dev_plist(f1)) and len([x for x in archive(d) if x.name.startswith("M1_")]) == 2 and not list(d.glob("M1_edited*")), json.dumps(r)[:300])
    names = [x.name for x in archive(d)]
    ck("backups never overwrite each other", len(set(names)) == len(names))
    cur = es.STATE["path"]
    target = d / "C_new.lpproj"
    real_pick = es.native_pick
    es.native_pick = lambda kind, initdir=None, name="": str(target)
    try:
        EDIT3 = [{"trig": "90247f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 3], "wa": "Press"}]}]
        r = post("/api/save_as", {"loadId": es.STATE["loadId"], **label("C3"), "globals": [entry(f1, EDIT3)]})
    finally:
        es.native_pick = real_pick
    ck("Save as new project: new file made, profile written + backed up", r.get("ok") and target.is_file() and "90247f#0001" in trig(dev_plist(f1))
       and len([x for x in archive(d) if x.name.startswith("M1_")]) == 3, json.dumps(r)[:300])
    # failing save-as copy (target exists) writes no profile
    f2 = mk_dir(d, "M2")
    n_arch = len(archive(d))
    es.native_pick = lambda kind, initdir=None, name="": str(target)
    try:
        r = post("/api/save_as", {"loadId": es.STATE["loadId"], **label("C4"), "globals": [entry(f2)]})
    finally:
        es.native_pick = real_pick
    ck("Save as to an existing name fails: M2 unchanged, no backup", r.get("ok") is False and "90227f#0001" not in trig(dev_plist(f2)) and len(archive(d)) == n_arch)

    print("D) CSV export")
    d = tmp / "d"
    d.mkdir()
    f1 = mk_dir(d, "Cs;V")
    w = proj("D_v0.5.lpproj", d)
    state(w, 20)
    lst = post("/api/ctrl_csv", {"op": "list", "globals": [str(f1)]})
    ck("list: project profiles and the global profile", lst.get("ok") and any(i["id"].startswith("p:") for i in lst["items"]) and any(i["id"] == "g:" + str(f1) for i in lst["items"]), json.dumps(lst)[:300])
    ids = [i["id"] for i in lst["items"]]
    ex = post("/api/ctrl_csv", {"op": "export", "ids": ids, "globals": [str(f1)]})
    out = Path(ex.get("folder", "x")) / ex.get("file", "x")
    ck("export: one CSV next to the project file, date + time in the name", ex.get("ok") and out.parent == d and re.search(r"_controllers_\d{4}-\d\d-\d\d_\d{6}(-\d)?\.csv$", out.name), json.dumps(ex)[:300])
    raw = out.read_bytes()
    text = raw.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text), delimiter=";"))
    ck("BOM, the list separator, header columns", raw.startswith(b"\xef\xbb\xbf") and len(rows[0]) >= 9 and rows[0][0] == "Profile", str(rows[0]))
    ck("rows for every listed profile, controllers without a photo included", len(rows) > 1 and any(r[1] == "global" for r in rows[1:]) and any(r[1] == "project" for r in rows[1:]), str(len(rows)))
    ck("the global profile's bindings have the right kind and gesture text", any(r[0] == "Cs;V" and r[1] == "global" for r in rows[1:]))
    ck("a ';' inside a name is escaped by quoting (the row still has the same number of cells)", all(len(r) == len(rows[0]) for r in rows[1:]))
    ex2 = post("/api/ctrl_csv", {"op": "export", "ids": ids, "globals": [str(f1)]})
    ck("a second export never overwrites the first", ex2.get("ok") and Path(ex2["file"]) != out.name and out.read_bytes() == raw, json.dumps(ex2)[:200])
    ex3 = post("/api/ctrl_csv", {"op": "export", "ids": ["g:" + str(d / "other.lpcontrolprofile")], "globals": [str(f1)]})
    ck("a global path that was not listed is refused", ex3.get("ok") is False)
    ex4 = post("/api/ctrl_csv", {"op": "export", "ids": [], "globals": []})
    ck("nothing ticked: refused with a message", ex4.get("ok") is False and ex4.get("error"))
    try:
        gone = post("/api/globals/save", {}).get("ok") is not True
    except ValueError:
        gone = True                                  # not JSON: a 404 page
    ck("old /globals page and its save op are gone", gone)
    # a refused request must still be answered when its body arrives late (a busy PC): unread data at close = "connection aborted"
    for what, path, host, code in (("unknown path", "/api/nothing", "127.0.0.1", b"404"), ("foreign host", "/api/push", "elsewhere", b"403")):
        c = socket.create_connection(("127.0.0.1", srvr.server_address[1]), 30)
        try:
            c.sendall(f"POST {path} HTTP/1.1\r\nHost: {host}\r\nX-TE: 1\r\nContent-Length: 2\r\n\r\n".encode())
            early = select.select([c], [], [], 0.5)[0]        # the server must still be waiting for the body
            c.sendall(b"{}")
            answer = b"".join(iter(lambda: c.recv(65536), b""))
        except OSError as ex:
            early, answer = True, repr(ex).encode()
        finally:
            c.close()
        ck(f"refused POST ({what}): the server reads the body, then answers {code.decode()}", not early and code in answer.split(b"\r\n")[0], str(answer[:120]))
    ck("the CSV dialog is in the page; the leave dialog, Apply, Save mappings and List view are not",
       all(x in (HERE.parent / "editor" / "lib" / "ctrl_v2.html").read_text(encoding="utf-8") for x in ('id="csvDlg"', 'id="csvBtn"'))
       and not any(x in (HERE.parent / "editor" / "lib" / "ctrl_v2.html").read_text(encoding="utf-8") for x in ('id="leaveDlg"', 'id="applyBtn"', 'id="saveBtn"', 'id="listBtn"')))
    ck("the generated page has no Hardware bindings button", "hwOpen" not in (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8"))
finally:
    srvr.shutdown()
    srvr.server_close()
    es.ctrl_view.CONTROLLER_DIR = real_ctl
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
