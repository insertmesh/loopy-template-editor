r"""v0.21: pending changes are never lost. Real servers on temp copies of the program and of a project, the real page in node:
the page a server serves stays the one it started with; reloads and a second tab do not make a page outdated, a changed file does;
the backup on disk brings everything back; one bad or deleted thing never stops a save; what is left out stays pending.
Run: py -3 -I -X utf8 test_v021_pending.py [project.lpproj]   (default: samples\TE_Demo.lpproj; many pages are opened, so a small project)"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import v021_servers  # noqa: E402

sys.exit(v021_servers.run("v021_pending_harness.js", ports=(8790, 8890), sample=True))
