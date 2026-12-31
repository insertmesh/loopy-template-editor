"""Shared by the v0.21 tests: temp copies of the program and of a project, real editor servers on them, and the page harness in node."""
import json
import os
import random
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent


def source(sample=False):
    """The project to test on (argument, TE_BASE_PROJECT or the sample; sample=True: the small sample unless an argument names one,
    for tests that open many pages). Skips the whole test with the reason when there is none."""
    given = sys.argv[1] if len(sys.argv) > 1 else None if sample else os.environ.get("TE_BASE_PROJECT")
    p = Path(given or HERE / "samples" / "TE_Demo.lpproj")
    if not p.exists() or not shutil.which("node"):
        print("skipped: no project (samples not in repo) or no node")
        sys.exit(0)
    return p


def free_port(start):
    """A free port from a random place above `start`: tests run side by side and must never share a server."""
    first = start + random.randrange(1000, 30000)
    for port in range(first, first + 200):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                pass
    raise SystemExit("no free port")


def serve(app, project, port, env):
    p = subprocess.Popen([sys.executable, "-I", "-B", "-X", "utf8", str(app / "editor" / "editor_server.py"), str(project), "--port", str(port), "--no-browser"],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True, encoding="utf-8")
    for line in p.stdout:
        if line.startswith("Editor: "):
            threading.Thread(target=p.stdout.read, daemon=True).start()
            return p, line.split()[1].rstrip("/")
    raise SystemExit("the server did not start")


def run(harness, ports=(8790,), after=None, patch=None, sample=False):
    """Start the servers and run tests/<harness> with a config file. after(tmp, project) -> extra lines, run while tmp still exists.
    patch(app) changes the temp copy of the program before the start. -> exit code."""
    src = source(sample)
    with tempfile.TemporaryDirectory(prefix="te_v021_") as tmp:
        tmp = Path(tmp)
        app = tmp / "app"
        for part in ("editor", "plugins", "controllers"):
            if (APP / part).exists():
                shutil.copytree(APP / part, app / part, ignore=shutil.ignore_patterns("__pycache__", "recent_projects.json"))
        if patch:
            patch(app)
        project = tmp / "work" / "Test.lpproj"
        project.parent.mkdir()
        shutil.copy2(src, project)
        env = dict(os.environ, TE_BACKUP_DIR=str(tmp / "backups"), LOCALAPPDATA=str(tmp / "local"))
        servers, extra = [], ""
        try:
            for start in ports:
                servers.append(serve(app, project, free_port(start), env))
            cfg = tmp / "cfg.json"
            cfg.write_text(json.dumps({"a": servers[0][1], "b": servers[-1][1], "tests": str(HERE), "out": str(tmp), "backups": str(tmp / "backups"),
                                       "template": str(app / "editor" / "page" / "editor_core.template.html")}), encoding="utf-8")
            r = subprocess.run([shutil.which("node"), str(HERE / harness), str(cfg)], capture_output=True, text=True, encoding="utf-8", timeout=600)
            if after and r.returncode == 0:
                extra = after(tmp, src, project)
        finally:
            for p, _ in servers:
                p.kill()
                p.wait()
    out = r.stdout + extra
    print(out)
    if r.stderr:
        print(r.stderr[-3000:])
    passed, failed = ("\n" + out).count("\nPASS "), ("\n" + out).count("\nFAIL ")
    print("%d checks, %d failed" % (passed + failed, failed))
    return 1 if failed or r.returncode or not passed else 0
