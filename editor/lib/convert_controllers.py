"""Converter: the old controller pairs (<key>.json + <key>_view.json + photo in images\\) -> one <key>.tecontroller each.

Run (re-runnable; never changes or deletes an old file; overwrites the .tecontroller it writes):
    python -I -X utf8 convert_controllers.py <controllers folder> [<output folder>]
The old `layers` block (APC Shift / encoder sets) becomes two `banks` of the same structure the user-made ones have, with a trigger flag
`q` per state; everything else of both JSON files is carried over unchanged (checked by tests\\test_controller_files.py).
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import controller_files as CF  # noqa: E402

# the names Loopy gives the MIDI devices of the controllers that were built in before this format existed (old name table of the app)
LEGACY_MATCH = {"apc_key25_mk2": ["apc key 25"], "nanokontrol2": ["nanokontrol2"], "mpd232": ["mpd232"],
                "circuit_tracks": ["circuit tracks"], "haken_slim21": ["continuum"]}


def layers_to_banks(layers):
    """The old `layers` block -> two banks (a Shift bank with one Shift button, and a bank of encoder sets, named Set that only leaves its first set
    while that button is on). Each key carries `q`, the flag Loopy adds to the trigger (Shift: #0001; encoder set n: #000(2n))."""
    lk = layers["layerKey"]
    shift = {"name": "Shift", "kind": "shift", "ids": layers["shiftIds"],
             "keys": [{"label": "Normal"},
                      {"id": lk["id"], "label": lk["label"], "q": "0001", "unmapped": True, "names": dict(layers.get("shiftNames") or {})}]}
    sets = {"name": "Set", "kind": "bank", "requires": lk["id"], "ids": layers["setIds"], "keys": []}
    for i, s in enumerate(layers.get("setKeys") or []):
        sets["keys"].append({"id": s["id"], "label": s["label"], "setName": s.get("name", ""), "q": format(2 * (i + 1), "04x")})
    return [shift, sets]


def convert_one(ctl_path, view_path, images, match):
    ctl = json.loads(ctl_path.read_text(encoding="utf-8"))
    view, photos = None, {}
    if view_path is not None and view_path.is_file():
        view = json.loads(view_path.read_text(encoding="utf-8"))
        layers = view.pop("layers", None)
        if layers:
            if view.get("banks"):
                raise ValueError(ctl_path.name + ": has layers and banks both")
            view["banks"] = layers_to_banks(layers)
        img = view.get("img")
        if img:
            p = images / img
            if p.is_file():
                photos[img] = p.read_bytes()
    name = (view or {}).get("short") or ctl.get("device") or ctl_path.stem
    return CF.build(name, match, ctl, view, photos), name


def main(src, dst=None):
    src = Path(src)
    dst = Path(dst) if dst else src
    dst.mkdir(parents=True, exist_ok=True)
    done, skipped = [], []
    for ctl in sorted(src.glob("*.json")):
        if ctl.name.endswith("_view.json") or ".bak." in ctl.name:
            continue
        key = ctl.stem
        try:
            data = json.loads(ctl.read_text(encoding="utf-8"))
            if not isinstance(data, dict) or "controls" not in data:
                skipped.append((ctl.name, "not a controller file"))
                continue
            match = LEGACY_MATCH.get(key)
            if not match:
                nm = str(data.get("device") or key).lower().strip()
                match = [nm]
                skipped.append((ctl.name, "no known MIDI name: matched on its own name '%s' - check the match list in the new file" % nm))
            raw, name = convert_one(ctl, src / (key + "_view.json"), src / "images", match)
            (dst / (key + CF.EXT)).write_bytes(raw)
            done.append(key + CF.EXT)
        except (ValueError, OSError) as ex:
            skipped.append((ctl.name, str(ex)))
    return done, skipped


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: convert_controllers.py <controllers folder> [<output folder>]")
    d, s = main(*sys.argv[1:3])
    print("written:", ", ".join(d) or "nothing")
    for n, why in s:
        print("note:", n, "-", why)
