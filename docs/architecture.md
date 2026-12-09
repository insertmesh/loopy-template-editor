# Architecture

How the Template Editor is built: one local Python server (standard library only), one browser page, and one shared write path into the Loopy Pro `.lpproj` file. A `.lpproj` is a renamed ZIP that holds `Project.sqlite` plus plists; only Loopy Pro build **725** (2.0.5) is accepted.

Loopy on the iPad saves a project **in place as a package folder** (`X.lpproj/`), which iCloud for Windows shows as a 0-byte file. The editor also opens such a folder, or the zip the iOS Files app makes of it (top folder `X.lpproj/` + `__MACOSX/`, ignored). It reads them through a normal `.lpproj` zip built in `%TEMP%	e_import\` and never writes them: the first save is a Save as (see "iPad-saved projects").

## Folder layout

| Path | What it is |
|---|---|
| `start_editor.bat` | Starts the server. No argument: start page with `Load…` and recent files. Drag a `.lpproj` onto it: opens that file directly. |
| `editor/editor_server.py` | Local HTTP server (`http.server`), bound to `127.0.0.1` only. Port `8770`; if that is busy it takes the first free port (`8771`, …). |
| `editor/recent_projects.json` | Up to 8 absolute paths, newest first; missing files are dropped on read. Created on first use, personal, not in the repo. |
| `editor/lib/lp_core.py` | Reads a project into the page data (`LP_DATA`), layout build, hardware bindings (`build_hw` → `window.LP_HW`). |
| `editor/lib/lp_push05.py` | **The one write path** (Push): plan, create/refs, validation. |
| `editor/lib/lpproj_zip.py`, `lp_plist.py` | ZIP re-pack of the `.lpproj`; Loopy-style XML plist writer. |
| `editor/lib/save_points.py`, `save_points_ui.js` | Loopy save points: read, trim to the newest N / remove all, resources they need; the page's "Save points" dialog. |
| `editor/lib/data_build.py`, `decode_actions.py`, `make_actions_js.py`, `make_mixer_js.py` | Build the page data blobs: layout, actions, mixer, hardware. |
| `editor/lib/make_page.py` | Builds `editor/page/editor_core.template.html` from `editor/page/editor_v06_1.template.html` by exact text patches, on every server start. Never edit the generated page by hand. |
| `editor/lib/lp_board.py` | "Save as mockup": writes a static HTML preview of the project next to the `.lpproj`. |
| `editor/lib/ctrl_view.py`, `ctrl_v2.*`, `ctrl_view.*` | Controllers view: bindings per controller, decoded triggers, targets in plain words; serves the controller page and pictures. |
| `editor/lib/hw_set.py` | Remap: "this trigger now does exactly these actions" for one controller device file. |
| `editor/lib/profile_ops.py` | Create, copy, rename and delete controller profiles. |
| `editor/lib/actions_catalog.json`, `mio_css.css`, `mio_page_code.js` | Action/target catalog; MIDI tab styles and code patched into the page. |
| `editor/data/hand_notes.json` | Optional notes shown on widgets. |
| `controllers/` | Controller maps (`<device>.json`), layouts (`<device>_view.json`), pictures (`images/`), sources (`SOURCES.md`). |
| `plugins/` | Plugin library (`PLUGIN_LIBRARY.json`), maker and display names (`library_meta.json`), exact plugin states (`plugin_states/`). Captured plugins go to `PLUGIN_LIBRARY_CAPTURED.json`. |
| `tests/` | `test_ctrl_v2.py`, `test_remap.py`, `test_profiles.py`, `test_globals.py`, `test_plugins.py`, `test_r9.py`, `test_r10.py`, `test_save_points.py`. Run with `PYTHONIOENCODING=utf-8`. Inputs in `TEMPLATES\` (`SAVE_POINTS\` holds two Files-app zips of Loopy-saved projects). |

## Server endpoints
All write endpoints require the header `X-TE: 1`, a `Host` of `127.0.0.1` or `localhost`, and the current `loadId` of the open project.

| Endpoint | Does |
|---|---|
| `GET /` | Start page, or the editor page for the open project (page data is rebuilt on every load). |
| `/api/info` | State of the open project. |
| `/api/load` | Native Windows file picker (run in a `python -c` subprocess); `.lpproj` or a Files-app `.zip`. A file picked inside a package folder opens the folder. Unsupported build → `{ok:false, error}`, no switch. Cancel → `{ok:false, cancelled:true}`. |
| `/api/load_path` | Open a path from the recent-files list. |
| `/api/preview` | Dry run of a Push: what would be written. |
| `/api/push` | Write the staged changes (see "The write path"). |
| `/api/save_as` | Byte-copy the open file (for an iPad-saved source: its readable zip, after a stale check of the source) to a new path, then one Push into it. An existing target is refused. |
| `/api/save_mockup` | Write the static HTML preview (`lp_board.py`). |
| `/api/ctrl_shapes` | Save edited controller shapes into `controllers/<device>_view.json`. |
| `/ctrl2`, `/ctrl2/img/…` | Controllers view page and controller pictures. |

## The write path (Push)
Every save goes through `lp_push05.push`. Any failure leaves the project file untouched.
1. **Build check:** the file must be build `725`.
2. **Stale check:** `Info.plist` saved-date, size and SHA-256 must match what the page loaded. The hash decides, because cloud sync tools touch timestamps. A stale file is refused and the page offers **Reload**.
3. **Plan:** all edits are computed first. Refusals happen here, before any backup.
4. **Archive** (`lp_push05.make_backup`; Samuel, 2026-12-08: there is no `_backups\` folder any more, `archive\` replaces it):
   - a file in a `RELEASE\` folder (the templates): `archive\<name>_v<version>.lpproj`, **one copy per version** holding the newest state saved under it (the number moves only when that version is finished). A save under a version that is already archived replaces that copy; the result line says so. Keeps the 5 newest versions plus every x.0 (x ≥ 1) forever. The version is read from a short TextWidget title like `v0.3` / `Version 1.0`; with none, the page asks and sends `version`. A file just made by Save as gets no archive copy.
   - every other file: **no copy** (Samuel's choice). A failed check still changes nothing, because the Push writes a temp file, validates it, and only then replaces the project.
   - old `_backups\` folders from before this rule are left as they are; the editor no longer writes or deletes there.
5. **Write:** `Project.sqlite` (and changed plists) into a temp file via `lpproj_zip.repack`.
6. **Validate** the temp file: ZIP CRCs and entry order, SQLite `integrity_check`, ids, `meta`, only the intended bytes changed, every new object complete (`docs/file-format/new-objects.md` §2), no dangling references, kept save points complete and byte-identical, no `Resources/` file the project or a kept save point lists dropped. Profile checks read only the live profiles, never the old copies under `Save Points/`.
7. `os.replace` the temp file over the project.

After a successful Push the page adopts the new `loadId` / `nextId`, so a second Push works without reloading.

### Payload
`buildPushPayload()` sends `{edits, actions, added, deleted, create, refs, mixer, hw}`:
- `edits` — layout edits: `frame`, `title`, `color` on widgets; frame and label on clips (a clip colour is refused); page titles (`Scene.title`). `(no label)` writes an empty title.
- `actions`, `added`, `deleted` — widget actions; new and deleted widgets.
- `create`, `refs` — whole new objects (pages, colours, clips, widgets) and the reference lists that hold them. Row keys and the per-type recipe: `docs/file-format/create-path.md` §3. A widget placed on a page created in the same Push carries that page's `pageUid`.
- `mixer` — mixer patches, strip order, `deletedGroups` (colour delete, also sent as `mixer.deletedGroups`).
- `hw` — controller bindings and profiles (`hw_set.py`, `profile_ops.py`).
- `savepoints` — `{keep: N, remove: count}`: keep the newest N save points (0 = remove all). `remove` must equal the count the confirmation named, else nothing is written.
- `version` — the archive version for a RELEASE file without a version widget.

## Save points
Loopy keeps older states **inside** the file: `Save Points.plist` (array of `{Date, Identifier}`, oldest first; `<array/>` when empty) and per id `Save Points/<id>.savepoint` (a full `Project.sqlite`), `<id>.resources.plist` (the `Resources/` files that state uses), `<id>.Control Profile.lpcontrolprofile/…` and `<id>.Control Profiles/…`. `Resources/` files are shared, never copied.
- Every Push keeps them byte for byte (unchanged zip entries are copied as stored).
- The **Save points** dialog lists them (local date, size), trims to the newest N or removes all, after a confirmation naming the count and that Loopy can't undo it. A `Resources/` file goes only if a removed save point listed it and neither the project nor a kept save point does.
- Restoring a save point is done in Loopy.
- Loopy quirk (iPad check S23, 2026-12-08): in a file the editor wrote, Loopy lists no save points until you make one save point by hand. Then it shows all the kept ones plus the new one.

## iPad-saved projects
A package folder or Files-app zip opens **read-only** (`📱 iPad-saved, read-only` next to the file name). *Save* becomes *Save as .lpproj…*, prefilled with `<name>.lpproj` next to the source, or `<name>_TE.lpproj` when that name is taken (for example by the iCloud copy). After that the new file is edited as usual. `lp_push05.push` refuses a non-zip source.

## Layout rules
- **Grid:** frame values are in cell units and are snapped to multiples of 0.25 (`lp_push05.snap_frame`: nearest 0.25, half up, width/height at least 0.25, idempotent). Off-grid frames are the usual cause of gaps and overlaps.
- **Overlaps** make widgets unplayable on the iPad; avoid them. The editor does not yet prevent them.
- Clip sizes: a clip of 1.2 × 1.2 stays round. Button grids: 4 cells in 1.5 × 0.5 give one row; 6 cells in 0.75 × 1.5 give 2 columns × 3 rows.

## Editor features
- **Load / Save:** `Load…`, `Save to project file…` (overwrite with backup + stale check, full target path shown), `Save as new project…`. Recent files are shared by the start page and the `Recent…` menu.
- **Create:** ＋ page (Blank / Copy / Copy with clip content — clip objects only, never audio), ＋ colour (Loopy's "most distinct hue"), ＋ clip (`Track` + playback row; does not auto-record), object palette in Setup mode (4 clip variants, widgets incl. Tutorial "i" and Rotary encoder).
- **Widget types added beyond the mockup:** `TutorialWidget` (keys `text`, `frame`, `title`, `color`; an info widget, no "no action" flag) and `RotaryEncoderWidget` (keys `color`, `frame`; drawn as a knob).
- **Colour delete:** right-click a colour strip in the mixer → dialog with the clip count and **Delete all its clips too** or **Move its clips to another colour**. Delete removes the track/layer/playback rows and all references; move re-points the clips. Both remove the Group row and its entries in `Project.groups` and `mixerChannelsOrder`. Controller-profile targets that pointed at deleted rows are kept and counted.
- **Effect button visibility:** right-click an effect (or input/MIDI strip) → "Show / Hide button in layout", writing the `hidden` key. New effects default to hidden.
- **Hardware bindings:** controller profiles inside the project (`Control Profiles/*`) are read and editable. Global control profiles (app-level, outside the project) are read and edited on the `/globals` page and written as a NEW profile in Loopy's own package shape; see `global-profiles.md`.
- **Controllers view:** controller picture and page side by side; click a control to see and remap what it does; link pages to profiles; edit controller shapes.

## Known limits
- Widget notes exist only for the author's sample project.
- Tooltips are short; widget icons are derived from the title.
