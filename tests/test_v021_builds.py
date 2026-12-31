r"""v0.21: a project of a newer Loopy build that passes the structure check, with lp_core.OVERWRITE_NEWER_BUILDS off
(new files only) and on (as shipped: Save project overwrites it, the old file goes to the archive first).
Run: py -3 -I -X utf8 test_v021_builds.py [project.lpproj]"""
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import v021_servers  # noqa: E402


def newer(source, target):
    """A copy of the project that says it comes from another build."""
    with zipfile.ZipFile(source) as z, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as out:
        for i in z.infolist():
            data = z.read(i)
            if i.filename == "Info.plist":
                info = plistlib.loads(data)
                info["Build"] = "999"
                data = plistlib.dumps(info, fmt=plistlib.FMT_BINARY if data.startswith(b"bplist") else plistlib.FMT_XML)
            out.writestr(i, data)


if len(sys.argv) > 2 and sys.argv[1] == "--state":
    on = sys.argv[2] == "on"
    sys.argv = [sys.argv[0]] + sys.argv[3:]
    core = []

    def patch(app):
        f = app / "editor" / "lib" / "lp_core.py"
        text = f.read_text(encoding="utf-8")
        assert "OVERWRITE_NEWER_BUILDS = True\n" in text, "as shipped the switch is on"
        if not on:
            f.write_text(text.replace("OVERWRITE_NEWER_BUILDS = True\n", "OVERWRITE_NEWER_BUILDS = False\n"), encoding="utf-8")

    before = {}

    def after(tmp, src, project):
        archive = list((project.parent / "archive").rglob("*.lpproj")) if (project.parent / "archive").exists() else []
        if on:
            ok = len(archive) >= 1 and any(a.read_bytes() == src.read_bytes() for a in archive) and project.read_bytes() != src.read_bytes()
            return ("PASS " if ok else "FAIL ") + "switch on: the old file is in the archive, the project holds the change\n"
        ok = not archive and project.read_bytes() == src.read_bytes()
        return ("PASS " if ok else "FAIL ") + "switch off: the file is untouched\n"

    original = v021_servers.serve

    def serve(app, project, port, env):
        (project.parent.parent / "want.txt").write_text("all" if on else "new", encoding="utf-8")
        return original(app, project, port, env)

    v021_servers.serve = serve
    sys.exit(v021_servers.run("v021_build_harness.js", after=after, patch=patch))

src = v021_servers.source()
code = 0
with tempfile.TemporaryDirectory(prefix="te_builds_") as tmp:
    made = Path(tmp) / "Newer.lpproj"
    newer(src, made)
    for state in ("off", "on"):
        code |= subprocess.run([sys.executable, "-I", "-X", "utf8", __file__, "--state", state, str(made)]).returncode
sys.exit(code)
