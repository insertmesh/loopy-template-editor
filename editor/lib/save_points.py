"""23_save_points: Loopy save points inside a .lpproj — list them, trim them, protect their resources.

Format (Loopy Pro 2.0.5, read from JAM_BASE_2026-11-24 and Samuel's Lp8x5_Test_R10, 2026-12-08):
- `Save Points.plist`: an array of {Date, Identifier}, oldest first (`<array/>` when there are none).
- per Identifier, entries under `Save Points/`:
    `<id>.savepoint`                      a full Project.sqlite copy
    `<id>.resources.plist`                the `Resources/` file names that state uses
    `<id>.Control Profile.lpcontrolprofile/…`, `<id>.Control Profiles/…`   copies of the controller profiles
- `Resources/` files are shared by the project and every save point, never copied.

Rules:
- A normal Push never touches `Save Points/` or `Save Points.plist` (repack copies them byte for byte).
- Trimming keeps the newest N save points; N = 0 removes them all (template building). This cannot be
  undone in Loopy, so the page asks first, naming the count.
- A `Resources/` file is removed only if a removed save point listed it and nothing that stays uses it.
  "Uses" = listed in `Resources.plist` / a kept `<id>.resources.plist`, OR named in the project's
  `Project.sqlite` or a kept `<id>.savepoint`: clip audio is referenced there as `"resourceId":"<UUID>"`
  (no extension), and Loopy's `Resources.plist` does not always list it (R10, 2026-12-08).
"""
import plistlib
import re

LIST = "Save Points.plist"
PREFIX = "Save Points/"


def is_save_point_entry(name):
    return name.startswith(PREFIX) or name == LIST


def point_id(name):
    """The save-point id an entry belongs to, or None."""
    if not name.startswith(PREFIX):
        return None
    m = re.match(r"([0-9A-Fa-f-]{36})\.", name[len(PREFIX):])
    return m.group(1) if m else None


def resource_names(data):
    """A Resources.plist / <id>.resources.plist as a set of bare file names (empty if unreadable)."""
    try:
        v = plistlib.loads(data)
    except Exception:
        return set()
    return {str(x) for x in v} if isinstance(v, list) else set()


def read(names, get):
    """[{id, date, entries, size, resources}] oldest first. `get(name)` returns an entry's bytes,
    `names` is the list of entry names with their uncompressed sizes as a dict or list."""
    if LIST not in names:
        return []
    try:
        lst = plistlib.loads(get(LIST))
    except Exception:
        return []
    sizes = names if isinstance(names, dict) else {}
    out = []
    for d in lst if isinstance(lst, list) else []:
        pid = str(d.get("Identifier", ""))
        ents = [n for n in names if point_id(n) == pid]
        rp = f"{PREFIX}{pid}.resources.plist"
        out.append({"id": pid, "date": d.get("Date"), "entries": ents,
                    "size": sum(sizes.get(n, 0) for n in ents),
                    "resources": resource_names(get(rp)) if rp in names else set()})
    out.sort(key=lambda x: (x["date"] is None, x["date"]))
    return out


def summary(names, get):
    """What the page shows: [{id, date (ISO, UTC), size, entries}] oldest first."""
    return [{"id": x["id"], "date": x["date"].strftime("%Y-%m-%dT%H:%M:%SZ") if x["date"] else "",
             "size": x["size"], "entries": len(x["entries"])} for x in read(names, get)]


def list_without(text, drop_ids):
    """Save Points.plist with the given ids removed, keeping every other byte as Loopy wrote it."""
    drop_ids = set(drop_ids)
    blocks = list(re.finditer(rb"[ \t]*<dict>.*?</dict>\r?\n", text, re.S))
    out, pos = b"", 0
    for m in blocks:
        ident = re.search(rb"<key>Identifier</key>\s*<string>([^<]*)</string>", m.group(0))
        if ident and ident.group(1).decode() in drop_ids:
            out += text[pos:m.start()]
            pos = m.end()
    out += text[pos:]
    kept = [d for d in plistlib.loads(text) if str(d.get("Identifier")) not in drop_ids]
    if not kept:   # Loopy writes an empty list as <array/>
        out = re.sub(rb"<array>\s*</array>", b"<array/>", out)
    if plistlib.loads(out) != kept:
        raise ValueError("Save Points.plist edit did not read back")
    return out


def named_in(res_files, db):
    """The resource file names whose name or stem (name without extension) occurs in a database's bytes."""
    out = set()
    for r in res_files:
        stem = r.rsplit(".", 1)[0] if "." in r else r
        if r.encode("utf-8") in db or (len(stem) >= 8 and stem.encode("utf-8") in db):
            out.add(r)
    return out


def in_use(names, get, keep_ids, project_resources):
    """Every Resources/ file name the project or a kept save point uses (lists or names in its database)."""
    files = {n[len("Resources/"):] for n in names if n.startswith("Resources/")}
    need = set(project_resources)
    if "Project.sqlite" in names:
        need |= named_in(files, get("Project.sqlite"))
    for x in read(names, get):
        if x["id"] in keep_ids:
            need |= x["resources"]
            sp_db = f"{PREFIX}{x['id']}.savepoint"
            if sp_db in names:
                need |= named_in(files, get(sp_db))
    return need


def plan_trim(names, get, keep, project_resources):
    """What a trim to the newest `keep` save points removes.
    Returns (drop_ids, drop_entries, new_list_bytes, drop_resources, lines)."""
    pts = read(names, get)
    if keep < 0:
        raise ValueError("keep must be 0 or more")
    drop = pts[:max(0, len(pts) - keep)]
    if not drop:
        return [], set(), None, set(), []
    kept = pts[len(drop):]
    drop_ids = [x["id"] for x in drop]
    drop_entries = {n for x in drop for n in x["entries"]}
    needed = in_use(names, get, {x["id"] for x in kept}, project_resources)
    listed_by_dropped = set().union(*(x["resources"] for x in drop))
    drop_res = {"Resources/" + r for r in listed_by_dropped - needed if "Resources/" + r in names}
    new_list = list_without(get(LIST), drop_ids)
    lines = [f"Save points: {len(drop)} removed (oldest first), {len(kept)} kept"
             + (f"; {len(drop_res)} Resources/ file(s) only they used removed" if drop_res else "")]
    return drop_ids, drop_entries, new_list, drop_res, lines


def protected_resources(names, get, include_project=True):
    """Resources/ file names that any save point uses (lists or names in its database), plus the project's own
    Resources.plist entries with include_project. An audio strip removes clip audio from the project but must
    keep what a save point still uses."""
    out = resource_names(get("Resources.plist")) if include_project and "Resources.plist" in names else set()
    files = {n[len("Resources/"):] for n in names if n.startswith("Resources/")}
    for x in read(names, get):
        out |= x["resources"]
        sp_db = f"{PREFIX}{x['id']}.savepoint"
        if sp_db in names:
            out |= named_in(files, get(sp_db))
    return out
