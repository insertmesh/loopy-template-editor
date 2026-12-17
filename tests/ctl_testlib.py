"""Helpers for tests that look into the controller files (.tecontroller) of a (copied) controllers folder."""
import hashlib, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "editor" / "lib"))
import controller_files as CF  # noqa: E402


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def hashes(folder):
    return {f.name: sha(f) for f in Path(folder).glob("*" + CF.EXT)}


def read(folder, key):
    """parsed entry of <key>.tecontroller: {name, match, ctl, view, photos}"""
    return CF.parse((Path(folder) / (key + CF.EXT)).read_bytes(), key)


def ctl(folder, key):
    return read(folder, key)["ctl"]


def view(folder, key):
    return read(folder, key)["view"]


def dpath(device):
    """file of the controller that answers to a MIDI device name (in the folder ctrl_view uses right now)"""
    import ctrl_view
    return Path(ctrl_view._entry(device)["path"])


def dview(device):
    return CF.parse(dpath(device).read_bytes())["view"]


def dctl(device):
    return CF.parse(dpath(device).read_bytes())["ctl"]
