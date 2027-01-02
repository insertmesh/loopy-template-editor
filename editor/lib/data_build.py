"""Builds the three data blobs the editor page embeds, straight from a .lpproj:
 LP_DATA (layout), LP_ACTIONS (actions + targets), LP_MIXER (mixer). Uses the mockup's tested builders
 (copied into this folder) with the project path switched; nothing is written next to the project."""
import json, os, sys, tempfile, types
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import lp_core, lp_names, decode_actions  # noqa: E402


# the two builders (a fresh module each time: they keep their paths in globals) and the data they read, as they were when the
# program started - never a newer file than the rest of the running code
_CODE = {n: compile((HERE / (n + ".py")).read_bytes(), str(HERE / (n + ".py")), "exec") for n in ("make_actions_js", "make_mixer_js")}
_CATALOG = json.loads((HERE / "actions_catalog.json").read_text(encoding="utf-8"))
_KNOWN = json.loads((HERE / "loopy_known.json").read_text(encoding="utf-8"))
# parameter names by the plugin's own identity (TE-194): written by hand, no project file holds them
_KNOWN["params"] = json.loads((HERE / "loopy_params.json").read_text(encoding="utf-8"))


def _load(name):
    m = types.ModuleType(name)
    m.__file__ = str(HERE / (name + ".py"))
    exec(_CODE[name], m.__dict__)
    return m


def _layout(p):
    """The layout; a clip in a color without a name shows the same text as the mixer and the target lists."""
    D = lp_core.build_layout(p)
    labels = lp_names.no_name_labels(p.objs)
    of = {t: labels[str(i)] for i, (typ, d) in p.objs.items() if typ == "Group" and str(i) in labels
          for t in lp_core.refs(d.get("tracks"))}
    for page in D["pages"]:
        for it in page["items"]:
            if it["kind"] == "track" and it["id"] in of:
                it["group"] = of[it["id"]]
    return D


def build_all(path):
    path = Path(path)
    p = lp_core.read_project(path)
    layout = "<script>window.LP_DATA = " + json.dumps(_layout(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"
    hw = "<script>window.LP_HW = " + json.dumps(lp_core.build_hw(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"
    tmpd = tempfile.mkdtemp(prefix="te_data_")
    try:
        csvp = os.path.join(tmpd, "actions.csv")
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()):
            decode_actions.main(p.zip, csvp)   # 23_save_points: p.zip = the readable zip (also for iPad packages)
        ma = _load("make_actions_js")
        ma.LPPROJ, ma.CSV, ma.OUT = str(p.zip), csvp, os.path.join(tmpd, "actions.js")
        ma.RESEARCH_DATA, ma.KNOWN_DATA = _CATALOG, _KNOWN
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
