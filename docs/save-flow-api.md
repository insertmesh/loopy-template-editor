# Save flow API (for the page)

Three ways to save, one write path (`lp_push05.push`). All POSTs need the header `X-TE: 1`, a `Host` of `127.0.0.1`/`localhost`, JSON body, and the current `loadId` of the open project. Code: `editor/lib/save_flow.py`, `editor/editor_server.py`.

| Mode | Endpoint | Archive copy | Open project afterwards |
|---|---|---|---|
| Save project | `POST /api/push` | the unedited file is **copied** to `<folder>\archive\` first | same file (same path) |
| Save new version | `POST /api/save_version` | the old file is **moved** to `<folder>\archive\` (the one archive copy) | the NEW file |
| Save as new project | `POST /api/save_as` (Windows dialog) | none | the new file |

Name preview for Save new version: `GET /api/save_version_preview`.

## Request payload (push, save_version, save_as)
Everything the old `buildPushPayload()` sent (`edits, actions, added, deleted, create, refs, mixer, hw, deletedScenes, deletedGroups, withClips, orphanClips, deletedClips`), plus `loadId`, plus these fields next to it. All new fields are optional.

| Field | Shape | Meaning |
|---|---|---|
| `savepoints` | `{keep: N, remove: count}` | Remove save points as part of the save (0 = remove all). `remove` must equal the count the confirmation named, else the **whole save stops** (`ok:false`, nothing written). No separate request is needed any more; the old way (a push with only `savepoints`) still works. |
| `changeLog` | `[{page, item, change}]` | The page's own change list; becomes the Page / Item / Change columns of the history CSV (strings; trimmed to 300/300/1000 characters; max 5000 rows). Without it the server's result `lines` are used. |
| `numbers` | as before | Controller MIDI numbers (unchanged). |
| `shapes` | `{device, shapes, crop?, hidden?}` **or** a list of those | Controller shapes, the same arguments as `/api/ctrl_shapes` (`ctrl_view.save_shapes`). One entry per controller. Written **after** the project save worked; each keeps its `.bak.tecontroller` behaviour. A bad entry (unknown device, bad number) is skipped and listed in `skipped` as `"controller shapes: <device>"`. |
| `globals` | `[{path, token, edits}]` | Pending global-profile edits (`edits` as in `docs/global-profiles.md`; `token` = `{size, sha256}` the editor got from `/api/globals/all`). Needs `token`; the same path twice is refused. **Before** the project write each profile is checked against its token and backed up into `archive\` beside it (date + time in the name, verified); any refusal (changed on disk, backup failed) stops the whole save with `ok:false, kept:true` and nothing is written. **After** the project save worked each profile is written to a temp name, read back and swapped in under its own name (folder stays folder, zip stays zip). One bad edit is skipped and listed (`"global profile: <name>: <trigger>"`); a profile with no usable edit, or one whose write/swap failed (profile unchanged, backup removed again), is listed as skipped. A failing project save writes no profile and removes the backups. Positions are checked against the project **as saved**. Works the same in `/api/push`, `/api/save_version` and `/api/save_as`. |
| `version` | - | **Gone.** The RELEASE-only archive version no longer exists; a page that still sends it is ignored. |

`numbers`, `shapes` and `globals` are never part of the `.lpproj`; they are written only if the project save did not raise. "Nothing to write" for the project does not stop them.

## Result (all three endpoints)
Success: `{"ok": true, ...}`. A stopped save: `{"ok": false, "error": "...", "reload": bool, "kept": true}`; nothing was written, the page keeps its pending edits (`reload: true` for a stale file / old page).

| Field | Meaning |
|---|---|
| `steps` | Plain-English list of what happened. |
| `lines` | Change lines (what the save wrote). |
| `skipped` | `[{what, why, kind}]` items that were left out. `kind`: `"error"`, `"dependent"`, `"gone"` (already gone, a note, not an error). Includes skipped numbers, shapes and global-profile items. |
| `warnings` | Overlap warnings. |
| `nothing` | `true`: the project file needed no change (not an error; `message` says so). For Save new version this is still `ok:true` and the new file exists as a copy. |
| `archive` / `backup` | Full path of the archive file made (push) or moved to (save_version); `""` if none. `backup` is the old name, same value. |
| `archiveNotes` | Notes about archive pruning, old-format files, an old folder that could not be deleted. |
| `notes` | Everything the page should show as a note: archive notes, history CSV notes (locked file...), version-text notes. Plain strings. |
| `kind` | Kind of the open project after the save: `"zip"`, `"fileszip"`, `"folder"`. A Files zip named `.lpproj` becomes `"zip"` after a save. |
| `loadId`, `nextId` | New load number and next free object id (not present when nothing was written). |
| `file`, `path`, `recent` | The open file after Save new version / Save as. |
| `history` | `{file, rows, notes}` the history CSV that was written to (`file` is its name), the number of rows, and notes. |
| `numbers`, `numbersError`, `shapes`, `globals` | Results of the controller numbers, shapes (`[{device,file,count,backup}]`) and global profiles (`[{path, lines}]`). |

### Example: Save project
```json
POST /api/push
{"loadId": 7, "edits": {"123": {"label": "Kick"}}, "actions": {}, "added": [], "deleted": [],
 "changeLog": [{"page": "Mixer", "item": "Kick", "change": "renamed from Snare"}],
 "shapes": {"device": "Akai MPD232", "shapes": {"pad_1": {"x": 10, "y": 10, "w": 5, "h": 5, "type": "button"}}}}
->
{"ok": true, "archive": "D:\\Rigs\\archive\\Rig_v0.52_TE_2026-12-14_101500.lpproj", "kind": "zip", "loadId": 8, "nextId": 9000,
 "lines": ["button \"Snare\" -> \"Kick\""], "skipped": [], "warnings": [],
 "history": {"file": "Rig_TE_history.csv", "rows": 1, "notes": []}, "shapes": [{"device": "Akai MPD232", "file": "mpd232.tecontroller", "count": 24, "backup": "mpd232.bak.tecontroller"}],
 "steps": ["Build check ...", "Archive: D:\\Rigs\\archive\\Rig_v0.52_TE_2026-12-14_101500.lpproj", "Replaced Rig_v0.52_TE.lpproj"]}
```

## Save new version
`GET /api/save_version_preview` (no body, no loadId):
```json
{"ok": true, "current": "Rig_v0.52_TE.lpproj", "name": "Rig_v0.53_TE.lpproj", "path": "D:\\Rigs\\Rig_v0.53_TE.lpproj",
 "version": "0.53", "oldVersion": "0.52", "hadVersion": true, "archiveDir": "D:\\Rigs\\archive",
 "historyCsv": "Rig_TE_history.csv", "kind": "zip", "textVersions": ["0.3"], "textCount": 1, "textWillChange": true, "loadId": 7}
```
`name` is what a save would use right now (the next **free** number; an existing file is never overwritten, so the number can move if a file appears meanwhile; the save recomputes it). `textWillChange` is true when the name had a version and exactly one version number is found in the template's short TextWidgets (`v0.3`, `Version 1.0`).
Rules for the name: `+0.01` on the version token in the file name (`v`/`V` and everything else kept), shown without a trailing zero (0.5 -> 0.51, 0.59 -> 0.6, 0.99 -> 1.0, 1.0 -> 1.01). No version in the name: `_v0.1` appended (`hadVersion: false`). `Lp8x5`, `C27`, dates and `v1.2.3` are not versions.

`POST /api/save_version` takes the normal payload (all fields above). Order: the new file is built, validated completely and put in place (never over an existing file); only then the old file is moved to `archive\`. Result adds:
```json
{"ok": true, "file": "Rig_v0.53_TE.lpproj", "path": "D:\\Rigs\\Rig_v0.53_TE.lpproj", "version": "0.53", "kind": "zip",
 "oldFile": {"path": "D:\\Rigs\\Rig_v0.52_TE.lpproj", "movedToArchive": true, "archive": "D:\\Rigs\\archive\\Rig_v0.52_TE_2026-12-14_101500.lpproj"},
 "versionNotes": ["Version text: 0.3 -> 0.53 in 1 text(s) (\"v0.3\" -> \"v0.53\")"],
 "message": "Saved as new version Rig_v0.53_TE.lpproj. The old file is in archive\\: Rig_v0.52_TE_2026-12-14_101500.lpproj",
 "loadId": 8, "nextId": 9000, "recent": ["..."], "history": {"file": "Rig_TE_history.csv", "rows": 2, "notes": []}}
```
- Any failure before the new file exists (stale file, build, validation, archive folder not creatable, a name taken in that instant) -> `ok:false`, old file untouched, no new file, no temp file.
- Only the move fails (file locked by a cloud sync): `ok:true`, the new file is kept and is the open project, `oldFile.movedToArchive:false`, `archive:""`, a note in `notes`, and `message` says the old file stays where it was.
- Version text: changed in the same write (it appears in `lines`); with no version text, several different ones, or a name that had no version, nothing is changed and `versionNotes` says why. If the same save already renames/deletes that text, the user's edit wins.
- The new file is always a normal `.lpproj` zip, also from a Files zip or a package folder.

## Save as new project
Unchanged: `POST /api/save_as` opens the Windows dialog, refuses an existing target, byte-copies the readable zip, then one push into it. No archive copy (`archive:""`), history goes to the **new** project's CSV with Action `Save as new project`. Result adds `file`, `path`, `kind`, `loadId`, `nextId`, `recent`. From a Files zip / package folder the new file is a normal `.lpproj`.

## History CSV
`<project>_history.csv` next to the project file; project = file stem without the version token (`Rig_v0.52_TE` -> `Rig_TE`). One row per change.

`Date, Time, Action, File, Version, Page, Item, Change, Archive copy`
- Date `YYYY-MM-DD`, Time `HH:MM:SS`; Action `Save project` | `Save new version` | `Save as new project`; File = the file written; Version = the version in its file name (else the template's version text); Archive copy = the archive file **name** (empty if none).
- Skipped items are rows too: Change starts with `Skipped:` (or `Skipped (already gone):`). Other parts of the save (numbers, shapes, global profiles, version text) get one row each.
- UTF-8 with BOM. New file: the Windows list separator (`HKCU\Control Panel\International\sList`, default `;`). Appending: the separator the file already uses. Cells starting with `= + - @` get a leading `'`.
- A locked or otherwise failing CSV never fails a save: the rows go to `<project>_history_pending.json` and are merged at the next save; `history.notes` and `notes` say so.

## Page data (`window.TE`)
New: `archiveDir`, `archiveAlways: true`, `saveVersion` (the preview object above, at page load), `historyCsv`, `saveAsName` (now for every kind). `kind` is unchanged. `archive` stays `false` on purpose (see below); `backupDir` is an old alias of `archiveDir`.

## How the page uses this (done 2026-12-14)
- **One sequence:** edit -> *Apply to draft* -> Changes list -> *Save project* / *Save new version* / *Save as new project* (`docs/architecture.md`, "The edit sequence"). The payload is built from the **applied** state; edits not applied yet are applied automatically at the save and listed in the save window first.
- **Save project** asks "Do you want to overwrite the file ...?" and says the archive copy is made first; **Save new version** calls `GET /api/save_version_preview` before saving and shows `name`, the archive move and `textWillChange`; **Save as new project** opens the Windows dialog (`/api/save_as`). Save project with nothing at all changed shows only "Nothing to write"; the other two still work without changes.
- `changeLog` is sent with every save (`page` = page name / Mixer / Controllers / Project / Save points, `item`, `change`).
- `numbers`, `shapes`, `globals` and `savepoints` come from entries in the Changes list (controller numbers, shapes, global profiles, save-point removal); only the global profiles are marked "applies to all projects" and none of them is written before the save. The page no longer calls `/api/ctrl_shapes` or a save-points-only push; `/api/globals/save` and the `/globals` page no longer exist.
- The result dialog shows `archive` (file name), `notes`, `history.notes`, `skipped`, `warnings`, and a line for global profiles (overwritten under their own name, the old one is in `archive`; copy them to the iPad yourself). `kind` is adopted by the reload (the page re-reads `window.TE`).
- iPad-saved projects (`kind: "fileszip" | "folder"`) save like any other file: no read-only branch, no relabelled button. `TE.archive` is not read any more; `TE.archiveAlways` and `TE.archiveDir` are the page's source. The version prompt and the RELEASE-only archive text are gone.
- Plugin library: `POST /api/plugins/remove {key}` -> `{ok, token, name, plugins}` and `POST /api/plugins/restore {token}` -> `{ok, name, plugins}`. A captured entry and its own state file move to `<library>\_removed\<token>\`; a fixed entry is hidden through `library_meta.json` `removed`. Immediate, not part of any save; no project changes. The page refuses to remove an entry that a pending change still uses.

## Round 1 additions (2026-12-15)
- **`orphanTriggers: true`** (payload, sent by the page with every save): remove the on-screen (Internal) profile's bindings whose trigger id is a number that is no object. An id that an object still points at stays. A note says how many were removed. This alone is no change: with nothing else to write nothing is written, except into a new file (Save as / Save new version). Ghost actions are not touched by it.
- **`create` entry with `like`:** `{type, uid, like: "auto" | <id>, json: {...always set}, soft: {...set only if the copied row has that key}, drop: [...], placeholder?: true}`. The new row starts as a copy of a row Loopy wrote (same type, listed in a Project list, complete for its type; "auto" = the most common key set of the project's own rows). Used for a new bus (`AudioBus`) and a hardware input placeholder (`HardwareAudioSource`; `placeholder: true` adds a plain note (not a warning) to the result). A project with no row of that type to copy skips the item with a plain message.
- **`refs` op `place`** (only on `Project.mixerChannelsOrder`): the strip goes to the end of its own section (Keyboard / Core MIDI, MIDI colours, MIDI plugins, AUv3 instruments, hardware inputs, colours, buses, main output), whatever else is added in the same save. A project without a stored order gets none: the entry is left out.
- A new bus, input and their sends use `uid`s that start with `mx` (the page's provisional id with a letter prefix). `#mx<id>` inside an action Subject or a controller binding is turned into the real id, like any new widget.
- **`create` entry with `copy`** (duplicate / paste of a mixer strip): `{type, uid, copy: {from: <id>, lib?, blobFrom?}, json, set, au?, lists}`. The new row is the source row byte for byte (keys the editor does not know stay), its effect / send / destination lists emptied; `set` holds the editor's values that differ (and the destinations). A plugin strip gets its own instance id and state file; entries with the same `au` share the id (an instrument and its MIDI strip). Sends and MIDI destinations are copied the same way (`json` = the fields that change).
- **`lists`** (`{pre, post, sends, dest}`) on a `create` entry or a `mixer.add` strip: exactly these objects, set after every new object has its id. So a new bus, input, instrument or MIDI plugin is saved with its effects and sends in one save. `mixer.add` strips may also carry `set`.
- **`mixer.sequence`** (only when a new strip does not stand at the end of its section): the strips as the mixer shows them; each new strip is moved behind its predecessor in `Project.mixerChannelsOrder`.
- A non-clip in `deletedClips` is skipped and named; it stays untouched (it was a whole-save stop).
- A Scene that `Project.scenes` does not list is searched when a widget is deleted: the widget is cut from that page's list too, nothing else on it changes.

