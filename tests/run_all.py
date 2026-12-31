r"""Runs every test_*.py in this folder, several at a time, one line per file.

Run:  py -3 -I -X utf8 run_all.py [--jobs N, default: one per processor, 4 to 8] [--timeout 900] [name ...]
      name = only the files whose name contains it. TE_BASE_PROJECT etc. are passed on to the tests.
Exit code 1 if any file fails.
A test says what it did not run in a line starting "skipped:" (from a page harness: "INFO skipped:"), one per group of checks, with the reason.
The last lines name every file that was skipped completely and every file that skipped a part.
"""
import argparse
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

HERE = Path(__file__).resolve().parent
# the longest files start first, so that none of them is left running alone at the end
SLOW = ("test_v020_7_any_project.py", "test_v021_pending.py", "test_v020_5_find.py", "test_v020_7_targets.py", "test_v020_8_find.py", "test_v020_8_retype.py",
        "test_v020_7_versions.py", "test_v020_8_find_demo.py", "test_save_flow.py", "test_v020_8_libswap.py", "test_v019.py",
        "test_te125.py", "test_save_audit.py", "test_v020_problems.py", "test_v020_delete_1.py", "test_v020_delete_2.py", "test_round1.py",
        "test_save_overhaul.py")


SKIPPED = re.compile(r"^\s*(?:INFO\s+)?skipped:\s*(.*)")


def kill_tree(p):
    """Ends the test and what it started (node, make_page), by process id."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        os.killpg(p.pid, 9)
    p.wait()


def run_one(path, limit):
    t0 = time.monotonic()
    # output goes to a file, not a pipe: a left-over child process can then never keep the runner waiting
    with tempfile.TemporaryFile() as log:
        p = subprocess.Popen([sys.executable, "-I", "-B", "-X", "utf8", str(HERE / "_run.py"), str(path)], cwd=str(HERE), stdin=subprocess.DEVNULL,
                             stdout=log, stderr=subprocess.STDOUT, start_new_session=os.name != "nt")
        try:
            code = p.wait(timeout=limit)
        except subprocess.TimeoutExpired:
            kill_tree(p)
            code = "timeout"
        log.seek(0)
        lines = [x.rstrip() for x in log.read().decode("utf-8", "replace").splitlines() if x.strip()]
    return path.name, code, time.monotonic() - t0, lines


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    ap.add_argument("--jobs", type=int, default=max(4, min(8, os.cpu_count() or 4)))
    ap.add_argument("--timeout", type=int, default=900, help="seconds for one file")
    a = ap.parse_args()
    files = [f for f in sorted(HERE.glob("test_*.py")) if not a.names or any(n in f.name for n in a.names)]
    files.sort(key=lambda f: SLOW.index(f.name) if f.name in SLOW else len(SLOW))
    if not files:
        print("no test file matches")
        return 1
    # make the page once before the tests start, so that they all find the same finished file
    gen = subprocess.run([sys.executable, "-I", "-B", str(HERE.parent / "editor" / "lib" / "make_page.py")],
                         capture_output=True, text=True, encoding="utf-8", errors="replace")
    if gen.returncode != 0:
        print("make_page.py failed:\n" + (gen.stderr or gen.stdout)[-1500:])
        return 1
    t0, failed, skipped, partly = time.monotonic(), [], {}, {}
    with ThreadPoolExecutor(max(1, a.jobs)) as pool:
        for done in as_completed([pool.submit(run_one, f, a.timeout) for f in files]):
            name, code, secs, lines = done.result()
            reasons = list(dict.fromkeys(m.group(1) for m in map(SKIPPED.match, lines) if m))
            skip = code == 0 and len(lines) == 1 and bool(reasons)
            state = "skip" if skip else "ok" if code == 0 else "FAIL"
            if reasons:
                (skipped if skip else partly)[name] = reasons
            print("%-4s %-32s %6.1fs  %s" % (state, name, secs, lines[-1][:120] if lines else ""), flush=True)
            if code != 0:
                failed.append(name)
                bad = [x for x in lines if " FAIL" in x or x.startswith("FAIL")][:8]
                for x in bad + ["..."] + lines[-12:] if bad else lines[-12:]:
                    print("       | " + x[:220])
                print("       | exit code: %s" % code, flush=True)
    print("\n%d files, %d failed, %d skipped, %d skipped a part, %.0fs" % (len(files), len(failed), len(skipped), len(partly), time.monotonic() - t0))
    for head, found in (("skipped completely", skipped), ("skipped a part", partly)):
        for name in sorted(found):
            for why in found[name]:
                print("%s: %s: %s" % (head, name, why))
    if failed:
        print("failed: " + ", ".join(sorted(failed)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
