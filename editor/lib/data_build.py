"""Builds the three data blobs the editor page embeds, straight from a .lpproj:
 LP_DATA (layout), LP_ACTIONS (actions + targets), LP_MIXER (mixer). Uses the mockup's tested builders
 (copied into this folder) with the project path switched; nothing is written next to the project."""
import importlib.util, json, os, sys, tempfile
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import lp_core, decode_actions  # noqa: E402


def _load(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def build_all(path):
    path = Path(path)
    p = lp_core.read_project(path)
    layout = "<script>window.LP_DATA = " + json.dumps(lp_core.build_layout(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"
    hw = "<script>window.LP_HW = " + json.dumps(lp_core.build_hw(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"
    tmpd = tempfile.mkdtemp(prefix="te_data_")
    try:
        csvp = os.path.join(tmpd, "actions.csv")
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()):
            decode_actions.main(p.zip, csvp)   # 23_save_points: p.zip = the readable zip (also for iPad packages)
        ma = _load("make_actions_js")
        ma.LPPROJ, ma.CSV, ma.OUT = str(p.zip), csvp, os.path.join(tmpd, "actions.js")
        ma.RESEARCH = str(HERE / "actions_catalog.json")
        with contextlib.redirect_stdout(io.StringIO()):
            ma.main()
        actions = Path(ma.OUT).read_text(encoding="utf-8").strip()
        mm = _load("make_mixer_js")
        mm.LPPROJ, mm.OUT = str(p.zip), os.path.join(tmpd, "mixer.js")
        with contextlib.redirect_stdout(io.StringIO()):
            mm.main()
        mixer = Path(mm.OUT).read_text(encoding="utf-8").strip()
    finally:
        import shutil
        shutil.rmtree(tmpd, ignore_errors=True)
    return p, layout, actions, mixer, hw
