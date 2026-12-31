"""Builds loopy_known.json: which actions and gestures files written by Loopy are known to hold. The page uses it together with
the open project, so an action is not called unknown only because a small project does not use it yet.

Run:  python make_known.py <project.lpproj> [more projects ...]     (writes loopy_known.json next to this script)

    actions    every action name seen in a file (on screen, in a controller profile, or marked as seen in actions_catalog.json)
    gestures   {widget type: [gesture spellings]}
    seen       {widget type: {gesture: [action names used on it]}}

Only Loopy's own words: no object numbers, no names, no titles, no device names. A word with a number or another unexpected
character in it stops the run.
"""
import collections, json, plistlib, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import lp_core  # noqa: E402
from make_actions_js import KIND  # noqa: E402

WORD = re.compile(r"[A-Za-z][A-Za-z/ -]*")


def word(s):
    if not WORD.fullmatch(s):
        raise SystemExit(f"not one of Loopy's words: {s!r}")
    return s


def collect(paths):
    catalog = json.loads((HERE / "actions_catalog.json").read_text(encoding="utf-8"))
    actions = {a["identifier_in_file"] for a in catalog["actions"] if a.get("seen_in_sample") and a.get("identifier_in_file")}
    seen = collections.defaultdict(lambda: collections.defaultdict(set))
    for path in paths:
        p = lp_core.read_project(Path(path))
        for b in p.profile.get("Bindings", []):
            who, _, gesture = b.get("Trigger", "").partition(":")
            names = {a["Identifier"] for a in b.get("Actions", []) if a.get("Identifier")}
            actions |= names
            typ = p.objs[int(who)][0] if who.isdigit() and int(who) in p.objs else "Track" if who == "AllTracks" else ""
            if typ in KIND and names:
                seen[KIND[typ]][gesture.split("#")[0]] |= names
        for data in p.hw.values():
            for b in plistlib.loads(data).get("Bindings", []):
                actions |= {a["Identifier"] for a in b.get("Actions", []) if a.get("Identifier")}
    return {"actions": sorted(map(word, actions)),
            "gestures": {k: sorted(map(word, g)) for k, g in sorted(seen.items())},
            "seen": {k: {g: sorted(a) for g, a in sorted(v.items())} for k, v in sorted(seen.items())}}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    data = collect(sys.argv[1:])
    (HERE / "loopy_known.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(data['actions'])} actions · " + " · ".join(f"{k}: {len(g)} gestures" for k, g in data["gestures"].items()))
