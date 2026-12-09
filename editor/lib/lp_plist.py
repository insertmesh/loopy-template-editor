"""Loopy-style XML plist writer (05_actions).

Proven on the sample (2026-11-18): re-creates all 8 controller-profile files of LP8x5_v0.5_export.lpproj
byte for byte (tabs, alphabetical keys, <real>1</real>, <real>0.0</real>, %.17g reals, <dict/>, -infinity).
Untouched bindings are still copied as their original text blocks (split_bindings), so only the
bindings we change are produced by this writer.
"""
import math
import re
from xml.sax.saxutils import escape

HEAD = ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
        '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n')


def fmt_real(v):
    if math.isinf(v):
        return "+infinity" if v > 0 else "-infinity"
    if math.isnan(v):
        return "nan"
    if v == 0:
        return "0.0"
    return format(v, ".17g")


def ser(v, ind):
    t = "\t" * ind
    if isinstance(v, bool):
        return t + ("<true/>" if v else "<false/>")
    if isinstance(v, int):
        return t + f"<integer>{v}</integer>"
    if isinstance(v, float):
        return t + f"<real>{fmt_real(v)}</real>"
    if isinstance(v, str):
        return t + f"<string>{escape(v)}</string>"
    if isinstance(v, list):
        if not v:
            return t + "<array/>"
        return t + "<array>\n" + "\n".join(ser(x, ind + 1) for x in v) + "\n" + t + "</array>"
    if isinstance(v, dict):
        if not v:
            return t + "<dict/>"
        out = [t + "<dict>"]
        for k in sorted(v):
            out.append(t + "\t<key>" + escape(k) + "</key>")
            out.append(ser(v[k], ind + 1))
        out.append(t + "</dict>")
        return "\n".join(out)
    raise TypeError(f"cannot write {type(v).__name__} into a plist")


def dumps(pl):
    return HEAD + ser(pl, 0) + "\n</plist>\n"


BIND_HEAD = "<key>Bindings</key>\n\t<array>\n"
BIND_TAIL_RE = re.compile(r"\n\t</array>\n\t<key>Device</key>")


def split_bindings(raw):
    """raw text -> (prefix, [one text block per binding], suffix). None if the layout is unexpected."""
    i = raw.find(BIND_HEAD)
    m = BIND_TAIL_RE.search(raw)
    if i < 0 or not m or raw.count(BIND_HEAD) != 1:
        return None
    i += len(BIND_HEAD)
    body = raw[i:m.start()]
    blocks = re.split(r"(?<=\n\t\t</dict>)\n(?=\t\t<dict>\n)", body)
    return raw[:i], blocks, raw[m.start():]


def strict_equal(a, b):
    """Equal including types (True != 1, 1 != 1.0)."""
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(strict_equal(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(strict_equal(x, y) for x, y in zip(a, b))
    if isinstance(a, float) and math.isnan(a) and math.isnan(b):
        return True
    return a == b


def write_profile(raw, pl_old, new_bindings, keep):
    """Rebuild a profile's text. new_bindings = list of binding dicts; keep[i] = index into the old
    bindings whose text block is reused unchanged (or None = write with ser)."""
    parts = split_bindings(raw)
    if parts is None or len(parts[1]) != len(pl_old["Bindings"]):
        raise ValueError("bindings list layout not recognised")
    pre, blocks, post = parts
    if not new_bindings:
        pl = dict(pl_old)
        pl["Bindings"] = []
        return dumps(pl)
    out = [blocks[k] if k is not None else ser(b, 2) for b, k in zip(new_bindings, keep)]
    return pre + "\n".join(out) + post
