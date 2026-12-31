# Architecture

How the Template Editor is built: one local Python server (standard library only), one browser page, and one shared write path into the Loopy Pro `.lpproj` file. A `.lpproj` is a renamed ZIP that holds `Project.sqlite` plus plists; the editor is made for Loopy Pro build **725** (2.0.5); a project of another build is checked first (`structure_check.py`).

Loopy on the iPad saves a project **in place as a package folder** (`X.lpproj/`), which iCloud for Windows shows as a 0-byte file. The editor also opens such a folder, or the zip the iOS Files app makes of it (top folder `X.lpproj/` + `__MACOSX/`, ignored). It reads them through a normal `.lpproj` zip built in `%TEMP%\te_import\` and saves them in place (see "iPad-saved projects").

## Folder layout

| Path | What it is |
|---|---|
| `start_editor.bat` | Starts the server. No argument: start page with `Load…` and recent files. Drag a `.lpproj` onto it: opens that file directly. |
| `editor/editor_server.py` | Local HTTP server (`http.server`), bound to `127.0.0.1` only. Port `8770`; if that is busy it takes the first free port (`8771`, …). |
| `editor/recent_projects.json` | Up to 8 absolute paths, newest first; missing files are dropped on read. Created on first use, personal, not in the repo. |
| `editor/lib/lp_core.py` | Reads a project into the page data (`LP_DATA`), layout build, hardware bindings (`build_hw` → `window.LP_HW`). |
| `editor/lib/save_flow.py` | The save flow (2026-12-14): archive copy / move and pruning, next version name, version text, in-place write for the three file kinds, history CSV. API for the page: `docs/save-flow-api.md`. |
| `editor/lib/lp_push05.py` | **The one write path** (Push): plan, create/refs, validation. |
| `editor/lib/lp_targets.py` | The one rule for object numbers in the texts of an action (`#12`, `Group #12:AUDIO`, lists; `Press#2` is a cell). The page has the same rule: `teTargets()` in the base template. |
| `editor/lib/lpproj_zip.py`, `lp_plist.py` | ZIP re-pack of the `.lpproj`; Loopy-style XML plist writer. |
| `editor/lib/save_points.py`, `save_points_ui.js` | Loopy save points: read, trim to the newest N / remove all, resources they need; the page's "Save points" dialog (removal is an entry in Changes, not a save of its own). |
| `editor/lib/draft_flow_page.js`, `save_overhaul_page.js` | The page's edit sequence (Apply to draft, Changes list, removal with dependants, the three save windows, controller shapes / global profiles / save points as entries) and the result / stop dialogs, auto-backup and overlap marks. See "The edit sequence" below. |
| `editor/lib/data_build.py`, `decode_actions.py`, `make_actions_js.py`, `make_mixer_js.py` | Build the page data blobs: layout, actions, mixer, hardware. |
| `editor/lib/make_page.py` | Builds `editor/page/editor_core.template.html` from `editor/page/editor_v06_1.template.html` by exact text patches, on every server start. Never edit the generated page by hand. |
| `editor/lib/lp_board.py` | "Save as mockup": writes a static HTML preview of the project next to the `.lpproj`. |
| `editor/lib/ctrl_view.py`, `ctrl_v2.*`, `ctrl_view.*` | Controllers view: bindings per controller, decoded triggers, targets in plain words; serves the controller page and pictures. |
| `editor/lib/hw_set.py` | Remap: "this trigger now does exactly these actions" for one controller device file. |
| `editor/lib/profile_ops.py` | Create, copy, rename and delete controller profiles. |
| `editor/lib/actions_catalog.json`, `mio_css.css`, `mio_page_code.js` | Action/target catalog; MIDI tab styles and code patched into the page. |
| `editor/data/hand_notes.json` | Not read any more (its notes belonged to removed flags). |
| `controllers/` | One file per controller (`<name>.tecontroller`: MIDI map, layout, photo), the list of shown controllers (`controllers.list.json`), sources (`SOURCES.md`). |
| `plugins/` | Plugin library (`PLUGIN_LIBRARY.json`), maker and display names (`library_meta.json`), exact plugin states (`plugin_states/`). Captured plugins go to `PLUGIN_LIBRARY_CAPTURED.json`. |
| `tests/` | Run all with `py -3 -I -X utf8 tests/run_all.py` (4 files at a time, one line per file, exit code 1 on a failure; `TE_BASE_PROJECT` names the second test project). `test_save_flow.py` (save flow, runs on `samples/TE_Demo.lpproj`), `test_draft_flow.py` (the page's edit sequence: the real generated page in node with a stubbed DOM, payload equality with the old flow, plugin library removal), `test_ctrl_v2.py`, `test_remap.py`, `test_profiles.py`, `test_global_save.py`, `test_plugins.py`, `test_knob_range_speed.py`, `test_save_points.py` (builds its own project with save points and recordings from `samples/TE_Demo.lpproj`). Run with `PYTHONIOENCODING=utf-8`. |

## The edit sequence (page side)
One sequence on every page and view: **edit → Apply to draft → Changes list → Save project / Save new version / Save as new project.** The code is `editor/lib/draft_flow_page.js` (appended last to the generated page, so it wraps everything above it) and `save_overhaul_page.js`.

**State.** The page has one working state `E` (widget edits, new objects, action drafts, mixer, hardware drafts, controller numbers / shapes / global profiles, save-point removal, ...) with `commit()` / undo / redo. Next to it, inside `E`, sit `E.ap`, the **applied snapshot** (a copy of `E` made by Apply to draft) and `E.apTs`, the time stamps of the applied entries. Because they live inside `E`, undo / redo, "Discard all" and the auto-backup carry them without extra code.
- **Not applied yet** = the difference between the working state (action and hardware drafts merged in) and `E.ap`, measured on the Changes entries (new / changed / gone), with a payload comparison as a safety net for edits that have no entry. N on the button is that number. Every kind of edit counts without touching its edit point.
- **The Changes list** is `changes()` of `E.ap`. `teWith(state, fn)` runs any function that reads `E` (changes, `buildPushPayload`, the mixer payload) on another state; that is how `E.ap` is read without a second copy of the code. Entries get a key (`class|rev|uid|title`) and a time (the apply that made or changed them).
- **The payload** is built from `E.ap` (`teBuildPayload()`), plus `changeLog` (`[{page, item, change}]` for the history CSV). A save first applies whatever is not applied yet (`teApplyAll`), so the save window lists those edits separately and nothing is saved unseen.
- **Removing an entry** (✕): the removal is first tried on a copy of the applied state; what vanishes or changes there is shown as "goes with it" (new page -> its widgets, a new widget -> its actions, a new mixer object -> the actions that target it). Confirmed, it runs on `E` and `E.ap` in one undo step, followed by the usual clean-up (`cleanEdits`) and a scan that drops actions / hardware bindings that name something that no longer exists.
- **Local Apply buttons** (an action draft, hardware drafts) apply their own part to `E.ap`; a part that depends on something new applies everything.
- **Reload safety.** The existing auto-backup (key `te_autobackup_v1`, per project path) stores `E`, so the working edits, the applied changes and their times come back after a reload or crash. A successful save clears it and the page reloads from the written file. A session saved by the old "Save session" button (`te_mock_v05_draft`) is offered once per project path and stays in the browser until the user deletes it.
- **Top row.** `#top` stays above every full-screen view (Controllers, Plugins) and above the modal backdrop; those views start below it (`--tetop`), so "Apply to draft (N)" and the save buttons are on every view.

**Controllers page (a shared state, not a copy).** The Controllers view (`/ctrl2`) is an iframe of the editor page and reaches its parent through `window.CTRL_API`; there is no separate global-profiles page any more (removed 2026-12-15). All pending controller state therefore lives in the parent's `E`: mappings in `E.hwd` / `E.hw`, MIDI numbers in `E.ctrlNums`, shapes in `E.ctrlShapes` (`CTRL_API.stageShapes`), global profile edits in `E.ctrlGlobals` (`CTRL_API.stageGlobal`). The iframes read it when they open (overlays) and write it through the API, so it is shared in both directions, shows up in Changes and the save window (only global profiles say "applies to all projects"), and survives a reload with the auto-backup. They go to the server in the save payload (`numbers`, `shapes`, `globals`) and are written after the project save worked.

**Not part of the sequence.** The plugin library belongs to the editor, not to a project: refreshing it, naming a maker and "Remove from library" act at once (the last one with an Undo button, and refused while a pending change still uses the entry).

## Server endpoints
All write endpoints require the header `X-TE: 1`, a `Host` of `127.0.0.1` or `localhost`, and the current `loadId` of the open project.

| Endpoint | Does |
|---|---|
| `GET /` | Start page, or the editor page for the open project (page data is rebuilt on every load). |
| `/api/info` | State of the open project. |
| `/api/load` | Native Windows file picker (run in a `python -c` subprocess); `.lpproj` or a Files-app `.zip`. A file picked inside a package folder opens the folder. Unsupported build → `{ok:false, error}`, no switch. Cancel → `{ok:false, cancelled:true}`. |
| `/api/load_path` | Open a path from the recent-files list. |
| `/api/preview` | Dry run of a save: what would be written, what would be skipped, warnings. |
| `/api/push` | **Save project.** Write the staged changes into the open file (see "The write path"); the unedited file is archived first. |
| `/api/save_version` | **Save new version.** Write the staged changes into a NEW file with the next version number, then move the old file into `archive\`. |
| `GET /api/save_version_preview` | The name Save new version would use, before saving (nothing written). |
| `/api/save_as` | **Save as new project.** Byte-copy the open file (for an iPad-saved source: its readable zip, after a stale check of the source) to a new path, then one write into it. An existing target is refused. No archive copy. |
| `/api/save_mockup` | Write the static HTML preview (`lp_board.py`). |
| `/api/ctrl_shapes` | Writes controller shapes into `controllers/<name>.tecontroller`. The page no longer calls it: shapes travel in the save payload (`shapes`). |
| `/api/globals/list`, `/all`, `/read` | Global profiles (list, read all with a `token` for the stale check, read one). Nothing is written here: edits travel in the save payload (`globals`), see `save-flow-api.md`. |
| `/api/ctrl_csv` | Export as CSV (ops `list` and `export`): one CSV next to the project file with the mappings of the ticked profiles. |
| `/api/plugins/capture`, `/meta` | Plugin library: add plugins from a real export, set a maker / name. Immediate (the library is the editor's, not the project's). |
| `/api/plugins/remove`, `/restore` | "Remove from library" and its undo. A captured entry and its own state file move to `plugins\_removed\<token>\`; a fixed entry is only hidden (`library_meta.json` `removed`). No project is touched. |
| `/ctrl2`, `/ctrl2/img/…` | Controllers view page and controller pictures. |

## The write path
Every save goes through `lp_push05.push`. Any failure leaves the project file untouched.
1. **Build check:** a project of another build than `725` must pass `structure_check.py` (`OVERWRITE_NEWER_BUILDS` in `lp_core.py` set to `False` limits it to new files); otherwise the save is refused.
2. **Stale check:** `Info.plist` saved-date, size and SHA-256 must match what the page loaded. The hash decides, because cloud sync tools touch timestamps. A stale file is refused and the page offers **Reload**.
3. **Plan:** all edits are computed first. Refusals happen here, before any backup.
4. **Archive** (`save_flow.archive_copy`; rule of 2026-12-14, replaces the RELEASE-only rule): before a Save project replaces a file, **every** project in **any** folder gets one copy of the unedited file in `<its folder>\archive\<stem>_<YYYY-MM-DD_HHMMSS><suffix>` (a package folder is archived as a folder, a Files zip as a zip). The copy is verified by SHA-256 against what the save read; if it cannot be made the save stops before writing. A name clash in the same second gets `-2`, `-3`; nothing is overwritten. Dates appear only in these names. It is made only when there is something valid to write (no copy for "nothing to write", and none is left behind when validation or the final replace fails).
   - **Keep 5 per project** (after a successful save): project = the stem without its version token and without the date, so all versions of one project share the 5 and similarly named projects are not counted. The oldest are judged by the date **in the name**. Only names in the dated format are pruned; older archive files `<name>_vX.Y.lpproj` are never deleted automatically (the result notes how many there are).
   - **Save new version** makes no extra copy: the old file is **moved** into `archive\` under the same name format.
   - **Save as new project** makes no archive copy.
   - old `_backups\` folders are left as they are.
5. **Write:** `Project.sqlite` (and changed plists) into a temp file via `lpproj_zip.repack`.
6. **Validate** the temp file: ZIP CRCs and entry order, SQLite `integrity_check`, ids, `meta`, only the intended bytes changed, every new object complete (`docs/file-format/new-objects.md` §2), no dangling references, kept save points complete and byte-identical, no `Resources/` file the project or a kept save point lists dropped. Profile checks read only the live profiles, never the old copies under `Save Points/`.
7. Put the validated temp file in place (`save_flow.commit_over`): `os.replace` for a normal zip or a Files zip named `.lpproj`; a Files zip named `.zip` is re-packed with the same top folder `X.lpproj/` and read back; a package folder is replaced by building the complete new folder next to it, verifying it, then swapping by rename (old -> hidden temp name, new -> real name, old restored if a step fails).

After a successful save the page reloads from the written file (new `loadId` / `nextId`, nothing pending, so nothing can be sent twice).

### Payload
`buildPushPayload()` (run on the applied state, see below) sends `{edits, actions, added, deleted, create, refs, mixer, hw}`:
- `edits` — layout edits: `frame`, `title`, `color` on widgets; frame and label on clips (a clip colour is refused); page titles (`Scene.title`). `(no label)` writes an empty title.
- `actions`, `added`, `deleted` — widget actions; new and deleted widgets.
- `create`, `refs` — whole new objects (pages, colours, clips, widgets) and the reference lists that hold them. Row keys and the per-type recipe: `docs/file-format/create-path.md` §3. A widget placed on a page created in the same Push carries that page's `pageUid`.
- `mixer` — mixer patches, strip order, `deletedGroups` (colour delete, also sent as `mixer.deletedGroups`).
- `hw` — controller bindings and profiles (`hw_set.py`, `profile_ops.py`).
- `savepoints` — `{keep: N, remove: count}`: keep the newest N save points (0 = remove all). `remove` must equal the count the confirmation named, else nothing is written.
- `savepoints` also works inside any normal save (Save project, Save new version, Save as): the confirmation count must still match, else the whole save stops.
- `changeLog` — `[{page, item, change}]`, the page's own change list for the history CSV (not part of the write).
- `numbers`, `shapes`, `globals` — controller MIDI numbers, controller shapes and global-profile edits; written only after the project save worked, each with its own skip list (see `docs/save-flow-api.md`).
- `version` is no longer used (the RELEASE-only archive version is gone); a page that still sends it is ignored.

## Save points
Loopy keeps older states **inside** the file: `Save Points.plist` (array of `{Date, Identifier}`, oldest first; `<array/>` when empty) and per id `Save Points/<id>.savepoint` (a full `Project.sqlite`), `<id>.resources.plist` (the `Resources/` files that state uses), `<id>.Control Profile.lpcontrolprofile/…` and `<id>.Control Profiles/…`. `Resources/` files are shared, never copied.
- Every Push keeps them byte for byte (unchanged zip entries are copied as stored).
- The **Save points** dialog lists them (local date, size), trims to the newest N or removes all, after a confirmation naming the count and that Loopy can't undo it. A `Resources/` file goes only if a removed save point listed it and neither the project nor a kept save point does.
- Restoring a save point is done in Loopy.
- Loopy quirk (iPad check S23, 2026-12-08): in a file the editor wrote, Loopy lists no save points until you make one save point by hand. Then it shows all the kept ones plus the new one.

## iPad-saved projects
A package folder or Files-app zip is saved like any other file (2026-12-14):
- a Files zip named `.lpproj` is overwritten with a normal `.lpproj` zip (Loopy opens those); a Files zip named `.zip` keeps its packaging (top folder `X.lpproj/`, `__MACOSX` junk is not written back); a package folder `X.lpproj/` is replaced as a whole (build, verify, swap by rename, rollback).
- The archive copy keeps the source's own form. Save new version and Save as always write a normal `.lpproj`; for a Files zip or a folder the new name comes from the file's stem (`X.zip` / `X.lpproj/` -> `X_v0.1.lpproj`).
- Unchanged content stays byte-identical; the stale check covers all three kinds (`lp_core.file_token`).
- A 0-byte `.lpproj` is an iCloud placeholder of a package folder: the content is not on this PC, it cannot be opened, and the message says to Compress it in the iPad Files app.

## History CSV
One `<project>_history.csv` per project (project = stem without version) next to the project file, one row per change for Save project, Save new version and Save as (the latter in the new project's CSV). Columns: Date, Time, Action, File, Version, Page, Item, Change, Archive copy. UTF-8 with BOM, the Windows list separator for a new file (`sList`, default `;`), the file's own separator when appending, formula-looking cells prefixed with `'`. A locked CSV never fails a save: the rows wait in `<project>_history_pending.json` and are merged at the next save.

## Layout rules
- **Grid:** frame values are in cell units and are snapped to multiples of 0.25 (`lp_push05.snap_frame`: nearest 0.25, half up, width/height at least 0.25, idempotent). Off-grid frames are the usual cause of gaps and overlaps.
- **Overlaps** make widgets unplayable on the iPad. The editor marks them (red) while you edit and the save lists them as warnings, but never refuses to write them (Loopy opens them fine). What is deleted in the same save never counts.
- **One bad item never stops a save** (`lib/save_resilient.py`): the payload is split into items, planned, and the failing ones are found by bisection and left out; each plan is built from scratch, so a skipped item leaves nothing behind. Only a `HardStop` (file could be damaged), a stale file or a failed final validation stops the whole save.
- Clip sizes: a clip of 1.2 × 1.2 stays round. Button grids: 4 cells in 1.5 × 0.5 give one row; 6 cells in 0.75 × 1.5 give 2 columns × 3 rows.

## Editor features
- **Load / Save:** `Load…`, `Save project` (asks "Do you want to overwrite the file…", archive copy + stale check), `Save new version` (new file name shown before saving; the current file moves to `archive\`), `Save as new project` (Windows dialog). Recent files are shared by the start page and the `Recent…` menu. There is no Save session / Load session any more.
- **Create:** ＋ page (Blank / Copy / Copy with clip content — clip objects only, never audio), ＋ colour (Loopy's "most distinct hue"), ＋ clip (`Track` + playback row; does not auto-record), object palette in Setup mode (4 clip variants, widgets incl. Tutorial "i" and Rotary encoder).
- **Widget types added beyond the mockup:** `TutorialWidget` (keys `text`, `frame`, `title`, `color`; an info widget, no "no action" flag) and `RotaryEncoderWidget` (keys `color`, `frame`; drawn as a knob).
- **Colour delete:** right-click a colour strip in the mixer → dialog with the clip count and **Delete all its clips too** or **Move its clips to another colour**. Delete removes the track/layer/playback rows and all references; move re-points the clips. Both remove the Group row and its entries in `Project.groups` and `mixerChannelsOrder`. Controller-profile targets that pointed at deleted rows are kept and counted.
- **Effect button visibility:** right-click an effect (or input/MIDI strip) → "Show / Hide button in layout", writing the `hidden` key. New effects default to hidden.
- **Hardware bindings:** controller profiles inside the project (`Control Profiles/*`) are read and editable. Global control profiles (app-level, outside the project) are read and edited in the Controllers view and, at a save, changed under their own name after a backup in `archive\` (`editor/lib/global_profiles.py`: `prepare` before the project write, `commit` after it); see `global-profiles.md`. The old list page and the main-menu Hardware bindings list are gone; Find & replace stays.
- **Controllers view:** controller picture and page side by side; click a control to see and remap what it does; link pages to profiles; edit controller shapes.

## Known limits
- Widget notes exist only for the author's sample project.
- Tooltips are short; widget icons are derived from the title.
