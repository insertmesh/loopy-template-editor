"""15_plugin_browser: the plugin library as the editor sees it (read, capture, names / makers).

Files (folder = TE_PLUGIN_DIR, default app\\plugins):
  PLUGIN_LIBRARY.json           fixed library built by make_plugin_library.py from real exports (never edited here)
  PLUGIN_LIBRARY_CAPTURED.json  entries captured by the editor from a real file ("Capture from this file" /
                                "Refresh from a Loopy export"); rows copied verbatim, never invented
  plugin_states\\<key>.moduleState   the exact bytes of an external plugin state, copied at capture time
  library_meta.json             hand data: {"makers": {code: name}, "names": {key: friendly name}, "removed": [keys of fixed entries hidden by
                                "Remove from library"], "archived": ["type|identifier" of plugins in the Archive],
                                "params": {"type|identifier": [{"file": id in the file, "name": typed name or ""}]},
                                "start": {"type|identifier": 0 or 1}, "new": [keys captured and not saved once yet]}
  _removed\\<token>\\            what "Remove from library" took out (the entry record + its state file), kept so the removal can be undone

An entry: {key, name, type fx|inst|midi, identifier, code, maker, form inline|external|builtin, preset,
           row (verbatim object row), row_type, resource (bare file name or None), state_sha256, source}.
Rule (presets.md): a state is copied byte for byte. The editor never builds or patches a plugin state.
"""
import base64
import hashlib
import json
import os
import plistlib
import re
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).parent
DEFAULT_DIR = HERE.parent.parent / "plugins"
PROJECT_ROOT = HERE.parent.parent.parent  # folder above app\\; old absolute source paths are re-rooted here
ROW_TYPE = {"fx": "Effect", "inst": "PluginAudioSource", "midi": "PluginMIDISource"}
TYPE_OF_ROW = {v: k for k, v in ROW_TYPE.items()}


def lib_dir():
    return Path(os.environ.get("TE_PLUGIN_DIR") or DEFAULT_DIR)


def _sha(b):
    return hashlib.sha256(b).hexdigest().upper()


def slug(s):
    s = re.sub(r"[^A-Za-z0-9]+", "_", str(s)).strip("_").lower()
    return s or "unnamed"


def code_of(identifier):
    """Maker code from an AU identifier: 'AudioUnit.AuDa:aufx:Pump' -> 'AuDa', 'AkPr:aumu:vcrs' -> 'AkPr'."""
    s = str(identifier or "")
    if s.startswith("AudioUnit."):
        s = s[len("AudioUnit."):]
    if s.count(":") == 2:
        return s.split(":")[0]
    return ""


def _read_json(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(path, obj):
    """Write via a temp file. No copy of the previous file (Samuel 2026-12-08: no _backups; the library
    has no version, so it gets no archive copy either)."""
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


# ------------------------------------------------------------------ decoding a real row
def components(pl):
    c = (pl.get("Components") or [None])[0] if isinstance(pl, dict) else None
    return c if isinstance(c, dict) else None


def state_info(row, res_bytes=None):
    """(identifier, title, preset, form) for an Effect row. res_bytes = the bytes of its .moduleState (or None)."""
    dr = row.get("dictionaryRepresentation")
    pl = None
    form = "inline"
    if isinstance(dr, dict) and isinstance(dr.get("_value"), str):
        try:
            pl = plistlib.loads(base64.b64decode(dr["_value"]))
        except Exception:
            pl = None
    elif row.get("resourcePath"):
        form = "external"
        if res_bytes is not None:
            try:
                pl = plistlib.loads(res_bytes)
            except Exception:
                pl = None
    c = components(pl) or {}
    ident = c.get("Name") or ""
    st = c.get("State") or {}
    preset = st.get("Built-In User Preset") if isinstance(st, dict) else None
    cp = st.get("Current Preset") if isinstance(st, dict) else None
    if not preset and isinstance(cp, list) and len(cp) == 2 and isinstance(cp[1], str):
        preset = cp[1]
    if ident and not ident.startswith("AudioUnit.") and form == "inline":
        form = "builtin"
    return ident, (c.get("Title") or ident), (preset if isinstance(preset, str) else None), form


def _state_sha(row, res_bytes):
    dr = row.get("dictionaryRepresentation")
    if isinstance(dr, dict) and isinstance(dr.get("_value"), str):
        return _sha(base64.b64decode(dr["_value"]))
    st = row.get("state")
    if isinstance(st, dict) and isinstance(st.get("_value"), str):
        return _sha(base64.b64decode(st["_value"]))
    return _sha(res_bytes) if res_bytes is not None else None


# ------------------------------------------------------------------ reading a .lpproj (read-only)
def read_file(path):
    """{id: (type, dict)}, {resource name: bytes or None}. Never writes."""
    import lp_core   # 23_save_points: an iPad package folder / Files zip is read through its import zip
    if lp_core.source_kind(path) != "zip":
        path = lp_core.import_zip(path)
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        sb = z.read("Project.sqlite")
        fd, tmp = tempfile.mkstemp(suffix=".sqlite")
        with os.fdopen(fd, "wb") as f:
            f.write(sb)
        try:
            con = sqlite3.connect("file:" + tmp + "?mode=ro", uri=True)
            objs = {i: (t, json.loads(c)) for i, t, c in con.execute("select id, type, contents from objects")}
            con.close()
        finally:
            os.remove(tmp)
        res = {}
        for _, (t, d) in objs.items():
            rp = d.get("resourcePath") if isinstance(d, dict) else None
            if isinstance(rp, str) and rp:
                ent = "Resources/" + rp
                res[rp] = z.read(ent) if ent in names else None
    return objs, res


# ------------------------------------------------------------------ the library
def _local_path(p):
    """A source path recorded on another machine (E:\\...\\TEMPLATE_EDITOR\\x) -> this machine's copy."""
    p = Path(p)
    if p.exists():
        return p
    parts = p.parts
    if "TEMPLATE_EDITOR" in parts:
        rel = parts[parts.index("TEMPLATE_EDITOR") + 1:]
        q = PROJECT_ROOT.joinpath(*rel)
        if q.exists():
            return q
    return p


def _norm_fixed(e, kind, sources, meta):
    row = e["row"]
    res = row.get("resourcePath") if isinstance(row.get("resourcePath"), str) else None
    if kind == "fx":
        ident = e.get("identifier") or ""
        if ident.startswith("built-in "):
            ident = ident[len("built-in "):]
        form = "external" if e.get("needs_resource") else ("builtin" if not ident.startswith("AudioUnit.") else "inline")
        preset = e.get("preset") or e.get("plugin_preset")
        if not preset and form != "external":
            _, _, preset, _ = state_info(row)
    else:
        ident = row.get("moduleIdentifier") or e.get("identifier") or ""
        form = "external" if res else "inline"
        preset = None
    code = code_of(ident)
    src = e.get("source") or {}
    return {"key": e["key"], "name": meta.get("names", {}).get(e["key"]) or e.get("name") or ident, "orig": e.get("name") or ident,
            "type": kind, "identifier": ident, "code": code,
            "maker": "Loopy Pro" if form == "builtin" else meta.get("makers", {}).get(code, ""),
            "form": form, "preset": preset, "row": row, "row_type": ROW_TYPE[kind], "resource": res,
            "state_sha256": e.get("state_sha256"), "source": {"file": src.get("file"), "object_id": src.get("object_id"),
                                                              "path": sources.get(src.get("file"))},
            "captured": False}


def _visible_name(name):
    """SW-17: the name as shown, without the editor's internal sample codes ("(other saved state, T04)"). The files keep theirs."""
    if not isinstance(name, str):
        return name
    return re.sub(r"\((?:other|second) saved state(?:, T\d+)?\)", "(second state)", name)


def load():
    """The whole library (fixed + captured), normalized. Never writes."""
    d = lib_dir()
    meta = _read_json(d / "library_meta.json", {"makers": {}, "names": {}})
    meta.setdefault("makers", {})
    meta.setdefault("names", {})
    fixed = _read_json(d / "PLUGIN_LIBRARY.json", {"plugins": [], "midi_plugins": [], "sources": []})
    sources = {s.get("label"): s.get("path") for s in fixed.get("sources", [])}
    out = [_norm_fixed(e, "fx", sources, meta) for e in fixed.get("plugins", [])]
    out += [_norm_fixed(e, "midi", sources, meta) for e in fixed.get("midi_plugins", [])]
    gone = set(meta.get("removed") or [])   # fixed entries the user removed from the library (the fixed file itself is never edited)
    out = [e for e in out if e["key"] not in gone]
    cap = _read_json(d / "PLUGIN_LIBRARY_CAPTURED.json", {"entries": []})
    for e in cap.get("entries", []):
        x = dict(e)
        x["orig"] = x.get("name")
        x["name"] = meta["names"].get(x["key"]) or x.get("name")
        if x.get("form") != "builtin":
            x["maker"] = meta["makers"].get(x.get("code"), x.get("maker") or "")
        x["captured"] = True
        out.append(x)
    arch = {str(a).lower() for a in meta.get("archived") or []}
    for x in out:
        x["name"], x["orig"] = _visible_name(x.get("name")), _visible_name(x.get("orig"))
        x["archived"] = _plugin_id(x) in arch
    for x in out:   # an external state's hash = the hash of its .moduleState bytes (the builder hashed the file name)
        if x.get("resource") and not x["captured"]:
            b = state_bytes(x)
            x["state_sha256"] = _sha(b) if b is not None else None
    return {"entries": out, "meta": meta, "dir": str(d)}


def _plugin_id(e):
    """One plugin, whatever the saved state: type + identifier, capitals ignored."""
    return ("%s|%s" % (e.get("type"), e.get("identifier"))).lower()


def entry(lib, key):
    for e in lib["entries"]:
        if e["key"] == key:
            return e
    raise KeyError(key)


def state_bytes(e):
    """The exact .moduleState bytes of an external entry: plugin_states\\<key>.moduleState first, else the
    entry's source export (path re-rooted to this machine). None when it cannot be found."""
    if not e.get("resource"):
        return None
    f = lib_dir() / "plugin_states" / (e["key"] + ".moduleState")
    if f.exists():
        return f.read_bytes()
    sp = (e.get("source") or {}).get("path")
    if sp:
        p = _local_path(sp)
        if p.exists():
            with zipfile.ZipFile(p) as z:
                n = "Resources/" + e["resource"]
                if n in z.namelist():
                    return z.read(n)
    return None


# ------------------------------------------------------------------ the open project vs the library
def identify(objs, res):
    """Every plugin object of a file -> {id: {type, identifier, title, preset, form, sha, ok, why}}."""
    out = {}
    for oid, (t, d) in objs.items():
        if t == "Effect":
            rb = res.get(d.get("resourcePath")) if d.get("resourcePath") else None
            ident, title, preset, form = state_info(d, rb)
            ok, why = True, ""
            if d.get("resourcePath") and rb is None:
                ok, why = False, "its .moduleState file is not in the export"
            elif not ident:
                ok, why = False, "no plugin identity in its state"
            out[oid] = {"type": "fx", "identifier": ident, "title": title, "preset": preset, "form": form,
                        "sha": _state_sha(d, rb), "ok": ok, "why": why}
        elif t in ("PluginAudioSource", "PluginMIDISource"):
            rp = d.get("resourcePath")
            rb = res.get(rp) if rp else None
            ok, why = True, ""
            if rp and rb is None:
                ok, why = False, "its .moduleState file is not in the export"
            out[oid] = {"type": TYPE_OF_ROW[t], "identifier": d.get("moduleIdentifier") or "", "title": d.get("moduleName") or "",
                        "preset": None, "form": "external" if rp else "inline", "sha": _state_sha(d, rb), "ok": ok, "why": why}
    return out


def match(lib, info):
    """Library key for one identified object: the same state -> that key; the same plugin -> None + known."""
    same_plugin = [e for e in lib["entries"] if e["type"] == info["type"] and e["identifier"] == info["identifier"]]
    for e in same_plugin:
        if info["sha"] and e.get("state_sha256") and e["state_sha256"].upper() == info["sha"].upper():
            return e["key"], True
    return (None, bool(same_plugin))


def par_ids(e):
    """Every parameter id of a library entry's saved state; [] = the state does not list them."""
    import make_mixer_js   # the same reading of a saved state as for the objects of a file
    row = e.get("row") or {}
    try:
        raw = row.get("dictionaryRepresentation") or row.get("state")
        raw = base64.b64decode(raw["_value"]) if raw else state_bytes(e)
        if not raw:
            return []
        pl = plistlib.loads(raw)
        if e["type"] != "fx":
            return make_mixer_js.state_ids(pl)
        c = (pl.get("Components") or [{}])[0]
        par = c.get("Parameters")
        return [str(k) for k in par] if isinstance(par, dict) else make_mixer_js.state_ids(c.get("State"))
    except Exception:
        return []


def page_data(path):
    """window.LP_PLUGINS for the editor page: the library (without rows) + what the open file uses."""
    import make_mixer_js
    lib = load()
    objs, res = read_file(path)
    info = identify(objs, res)
    used = {}
    file_pars = {}   # plugin -> every parameter id its instances in the open file list
    for oid, x in info.items():
        key, known = match(lib, x)
        used[str(oid)] = {"key": key, "known": known, **{k: x[k] for k in ("type", "identifier", "title", "preset", "form", "ok", "why")}}
        t, d = objs[oid]
        seen = file_pars.setdefault(_plugin_id(x), {})
        seen.update(dict.fromkeys(make_mixer_js.param_ids(t, d, res)[1]))
    ents = []
    for e in lib["entries"]:
        x = {k: e.get(k) for k in ("key", "name", "orig", "type", "identifier", "code", "maker", "form", "preset", "captured", "archived")}
        x["source"] = (e.get("source") or {}).get("file") or "?"   # v0.19 TE-94: the file name, never the object number inside it
        x["stateOk"] = e["form"] != "external" or state_bytes(e) is not None
        x["pars"] = par_ids(e)
        x["inProject"] = _plugin_id(e) in file_pars
        x["filePars"] = list(file_pars.get(_plugin_id(e), ()))
        if e["type"] == "fx":   # the name Loopy stores in the state: what the effect is called once it is in a file
            x["title"] = state_info(e["row"], state_bytes(e))[1] or None
        ents.append(x)
    meta = lib["meta"]
    return {"entries": ents, "used": used, "makers": meta["makers"], "names": meta["names"], "dir": lib["dir"],
            "params": meta.get("params") or {}, "start": meta.get("start") or {}, "new": meta.get("new") or []}


# ------------------------------------------------------------------ capture (Q3: the open file may be a source)
def _readable(path):
    """The project, refused when it is built differently from what the editor can copy from."""
    import lp_core
    p = lp_core.read_project(Path(path))
    if p.saves == "none":
        raise lp_core.PushError(f"Capture refused: the file comes from Loopy Pro build {p.build} and is built differently ({'; '.join(p.check['failures'][:3])}).")
    return p


def unknown(path):
    """The plugins of a project the library has no entry for at all (not even another saved state), one per plugin:
    [{id, type, name}]. Writes nothing."""
    _readable(path)
    have = {_plugin_id(e) for e in load()["entries"]}
    objs, res = read_file(path)
    info = identify(objs, res)
    out = []
    for oid in sorted(info):
        x = info[oid]
        if x["ok"] and _plugin_id(x) not in have:
            have.add(_plugin_id(x))
            out.append({"id": oid, "type": x["type"], "name": x["title"] or x["identifier"]})
    return out


def capture(path, label=None, only=None):
    """Capture every plugin of a real project (build 725, or another build that passed the structure check) that the library does not hold yet (new plugin or new
    state of a known plugin). Rows are copied verbatim; external states are copied to plugin_states\\.
    only = one object id: nothing else of the file is captured. Every added entry is marked "new".
    Returns {added: [...], skipped: [...], same: n}."""
    p = _readable(path)
    lib = load()
    objs, res = read_file(path)
    info = identify(objs, res)
    d = lib_dir()
    capf = d / "PLUGIN_LIBRARY_CAPTURED.json"
    cap = _read_json(capf, {"format": "loopy-fx-library-captured/1", "entries": [], "sources": []})
    keys = {e["key"] for e in lib["entries"]} | set(lib["meta"].get("removed") or [])
    added, skipped, same = [], [], 0
    label = label or Path(path).stem
    for oid in sorted(info):
        if only is not None and oid != only:
            continue
        x = info[oid]
        t, row = objs[oid]
        if not x["ok"]:
            skipped.append({"id": oid, "type": x["type"], "name": x["title"] or x["identifier"], "why": x["why"]})
            continue
        key, known = match(lib, x)
        if key:
            same += 1
            continue
        if any(e.get("type") == x["type"] and e.get("identifier") == x["identifier"] and e.get("state_sha256") == x["sha"] for e in cap["entries"]):   # the same plugin can sit in a project as instrument AND as MIDI plugin: two entries
            same += 1
            continue
        base = slug(x["identifier"] or x["title"])
        k = base if base not in keys else base + "_" + (x["sha"] or "x")[:8].lower()
        n = 2
        while k in keys:
            k, n = base + "_%d" % n, n + 1
        keys.add(k)
        rp = row.get("resourcePath") if isinstance(row.get("resourcePath"), str) else None
        if rp:
            (d / "plugin_states").mkdir(exist_ok=True)
            (d / "plugin_states" / (k + ".moduleState")).write_bytes(res[rp])
        code = code_of(x["identifier"])
        e = {"key": k, "name": x["title"] or x["identifier"], "type": x["type"], "identifier": x["identifier"],
             "code": code, "maker": "Loopy Pro" if x["form"] == "builtin" else "", "form": x["form"], "preset": x["preset"],
             "row": row, "row_type": t, "resource": rp, "state_sha256": x["sha"],
             "resource_sha256": _sha(res[rp]) if rp else None,
             "source": {"file": label, "object_id": oid, "path": Path(path).name}, "new_state_of_known": known}
        cap["entries"].append(e)
        added.append({"key": k, "type": x["type"], "name": e["name"], "identifier": x["identifier"], "preset": x["preset"],
                      "newState": known})
    if added:
        cap["sources"] = [s for s in cap.get("sources", []) if s.get("path") != Path(path).name] + [
            {"label": label, "path": Path(path).name, "sha256": p.token["sha256"], "build": p.build,
             "captured": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}]
        _write_json(capf, cap)
        meta = _read_meta()
        meta["new"] = [k for k in meta.get("new") or [] if k not in {a["key"] for a in added}] + [a["key"] for a in added]
        _write_json(d / "library_meta.json", meta)
    return {"ok": True, "added": added, "skipped": skipped, "same": same}


def _read_meta():
    return _read_json(lib_dir() / "library_meta.json", {"makers": {}, "names": {}})


def save_entry(key, name, maker=None, start=0, params=()):
    """"Save to library": name, maker (None = not editable), parameter names and the first position. The names and the
    position belong to the plugin (all its saved states); the "new" mark of this entry goes away."""
    lib = load()
    try:
        e = entry(lib, key)
    except KeyError:
        raise ValueError("That plugin is not in the library (any more).")
    name = str(name or "").strip()
    pars = [{"file": str(p.get("file")), "name": str(p.get("name") or "").strip()} for p in params or []]
    maker = None if maker is None else str(maker).strip()
    if not name:
        raise ValueError("The name is empty.")
    if max([len(name), len(maker or "")] + [len(p["name"]) for p in pars]) > 80:
        raise ValueError("too long")
    meta = _read_meta()
    names = meta.setdefault("names", {})
    if name == e.get("orig"):
        names.pop(key, None)
    else:
        names[key] = name
    if maker is not None and e["form"] != "builtin" and e.get("code") and maker != (e.get("maker") or ""):
        makers = meta.setdefault("makers", {})
        if maker:
            makers[e["code"]] = maker
        else:
            makers.pop(e["code"], None)
    pid = _plugin_id(e)
    if pars:
        meta.setdefault("params", {})[pid] = pars
        meta.setdefault("start", {})[pid] = 1 if start == 1 else 0
    meta["new"] = [k for k in meta.get("new") or [] if k != key]
    _write_json(lib_dir() / "library_meta.json", meta)


def set_meta(kind, key, value):
    """kind 'makers' (key = maker code) or 'names' (key = library key). Empty value removes it."""
    if kind not in ("makers", "names"):
        raise ValueError("kind must be makers or names")
    value = (value or "").strip()
    if len(value) > 80:
        raise ValueError("too long")
    f = lib_dir() / "library_meta.json"
    meta = _read_json(f, {"makers": {}, "names": {}})
    meta.setdefault(kind, {})
    if value:
        meta[kind][str(key)] = value
    else:
        meta[kind].pop(str(key), None)
    _write_json(f, meta)
    return meta


def set_archived(keys, on):
    """Move the plugins of these entries into the Archive (on) or back. Per plugin: every saved state moves with it.
    Only the list meta["archived"] changes; entries and state files stay."""
    lib = load()
    try:
        es = [entry(lib, k) for k in keys or []]
    except KeyError:
        raise ValueError("That plugin is not in the library (any more).")
    if not es:
        raise ValueError("No plugin picked.")
    f = lib_dir() / "library_meta.json"
    meta = _read_json(f, {"makers": {}, "names": {}})
    ids = {_plugin_id(e) for e in es}
    meta["archived"] = sorted([a for a in meta.get("archived") or [] if str(a).lower() not in ids] + (list(ids) if on else []))
    _write_json(f, meta)
    return {"name": es[0].get("name") or es[0]["key"]}


# ------------------------------------------------------------------ remove from the library (with undo)
# The library belongs to the editor, not to a project: removing an entry never touches any .lpproj. The entry record and its own state
# file move to _removed\\<token>\\ (a captured entry) or its key goes on meta["removed"] (a fixed entry); restore_entry() puts it back.
TOKEN_RE = re.compile(r"^[0-9]{8}T[0-9]{6}_[a-z0-9_]{1,80}$")


def remove_entry(key):
    d = lib_dir()
    lib = load()
    try:
        e = entry(lib, key)
    except KeyError:
        raise ValueError("That plugin is not in the library (any more).")
    token = datetime.now().strftime("%Y%m%dT%H%M%S") + "_" + slug(key)[:80]
    trash = d / "_removed" / token
    trash.mkdir(parents=True, exist_ok=False)
    name = e.get("name") or key
    if e.get("captured"):
        capf = d / "PLUGIN_LIBRARY_CAPTURED.json"
        cap = _read_json(capf, {"entries": []})
        raw = [x for x in cap.get("entries", []) if x.get("key") == key]
        if not raw:
            shutil.rmtree(trash, ignore_errors=True)
            raise ValueError("That plugin is not in the library (any more).")
        _write_json(trash / "entry.json", {"from": "captured", "key": key, "name": name, "entry": raw[0],
                                           "index": cap["entries"].index(raw[0])})   # Undo puts it back in the same place
        sf = d / "plugin_states" / (key + ".moduleState")
        if sf.exists():
            shutil.copy2(sf, trash / "state.moduleState")
        cap["entries"] = [x for x in cap["entries"] if x.get("key") != key]
        _write_json(capf, cap)
        if sf.exists():
            sf.unlink()
        kind = "captured"
    else:
        mf = d / "library_meta.json"
        meta = _read_json(mf, {"makers": {}, "names": {}})
        meta.setdefault("removed", [])
        if key not in meta["removed"]:
            meta["removed"].append(key)
        _write_json(trash / "entry.json", {"from": "fixed", "key": key, "name": name})
        _write_json(mf, meta)
        kind = "fixed"
    return {"token": token, "key": key, "name": name, "kind": kind}


def remove_entries(keys):
    """Several at once; all of them must be there. Returns the removals in the order made (undo = the reverse order)."""
    lib = load()
    have = {e["key"] for e in lib["entries"]}
    if not keys or any(k not in have for k in keys):
        raise ValueError("That plugin is not in the library (any more).")
    return [remove_entry(k) for k in keys]


def discard_entry(key):
    """"Cancel" on a plugin just added: gone again, with no copy kept."""
    r = remove_entry(key)
    shutil.rmtree(lib_dir() / "_removed" / r["token"], ignore_errors=True)
    meta = _read_meta()
    meta["new"] = [k for k in meta.get("new") or [] if k != key]
    _write_json(lib_dir() / "library_meta.json", meta)


def restore_entry(token):
    d = lib_dir()
    if not TOKEN_RE.match(str(token or "")):
        raise ValueError("Unknown removal.")
    trash = d / "_removed" / token
    rec = _read_json(trash / "entry.json", None)
    if not rec:
        raise ValueError("That removal can't be undone any more (its saved copy is gone).")
    key = rec["key"]
    if rec["from"] == "captured":
        capf = d / "PLUGIN_LIBRARY_CAPTURED.json"
        cap = _read_json(capf, {"entries": []})
        if any(x.get("key") == key for x in cap.get("entries", [])) or any(e["key"] == key for e in load()["entries"]):
            raise ValueError("A plugin with the same key is in the library again, so this one was not put back.")
        sf, saved = d / "plugin_states" / (key + ".moduleState"), trash / "state.moduleState"
        if saved.exists():
            (d / "plugin_states").mkdir(exist_ok=True)
            shutil.copy2(saved, sf)
        L = cap.setdefault("entries", [])
        L.insert(rec.get("index", len(L)), rec["entry"])
        _write_json(capf, cap)
    else:
        mf = d / "library_meta.json"
        meta = _read_json(mf, {"makers": {}, "names": {}})
        meta["removed"] = [k for k in meta.get("removed", []) if k != key]
        _write_json(mf, meta)
    shutil.rmtree(trash, ignore_errors=True)
    return {"key": key, "name": rec.get("name") or key}
