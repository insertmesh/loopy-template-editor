# Loopy Template Editor

A small PC tool that opens a **Loopy Pro** project file (`.lpproj`, from the iPad live looper by A Tasty Pixel), shows it in the browser like Loopy's own setup mode, and writes your changes back into the file. The idea: edit widgets, actions, MIDI bindings and controller mappings on the PC instead of tapping through every change on the iPad.

Personal project, work in progress. Not made by or connected to A Tasty Pixel.

**User guide:** [docs/guide/](docs/guide/README.md) — step by step, with screenshots, one page per area of the editor.

## What it can do
- Open a `.lpproj` and show its pages, widgets, clips and mixer.
- Move and resize widgets; edit their actions; add, delete and duplicate widgets; create pages, clips and colours.
- Bulk tools: find & replace (targets, actions, widgets, names, plugins, swap a plugin), edit hardware (MIDI controller) bindings.
- Controllers view: see a MIDI controller next to the page, click a control to see what it does, remap it. Maps included: APC Key 25 mk2, MPD232, nanoKONTROL2, Circuit Tracks, Haken Slim21.
- Save back into the same file, or save as a new project.

## Safety
- Made for **Loopy Pro 2.0.5 (build 725)**. Projects of other versions open too: they are saved only into a new file when they are built as expected, otherwise they are view only.
- Every save checks that the file was not changed meanwhile (SHA-256), writes a temp file, validates it and only then replaces the project. Before a save replaces a file, the unedited file is copied to `archive/<name>_<date>.lpproj` next to it (any folder; the 5 newest per project are kept). *Save new version* moves the old file there instead.
- Still: keep your own copy of any project you care about.

## Requirements
- Windows PC with **Python 3** (standard library only, nothing to install).
- A browser. The editor runs only on `127.0.0.1` (your own PC).

## Start
1. Double-click `start_editor.bat`. The browser opens a start page.
2. Click `Load…` and pick a `.lpproj`.
3. Edit, then **Apply to draft** (top row), then `Save project`, `Save new version` or `Save as new project`.
4. Copy the file to the iPad, **download it there first**, then open it in Loopy Pro.

Details: [Install and start](docs/guide/01-install-and-start.md) · [Load and save](docs/guide/02-load-and-save.md) · [Getting the file onto the iPad](docs/guide/12-ipad.md).

Command line instead: `py -3 -I editor/editor_server.py [project.lpproj] [--port 8770] [--no-browser]`

## Folder layout
| Folder | What |
|---|---|
| `editor/` | The editor: `editor_server.py`, `lib/` (read/write core, page builder, Controllers view), `page/` (page source), `data/` (widget notes). |
| `controllers/` | MIDI controller maps and layouts, pictures in `images/`, sources in `SOURCES.md`. |
| `plugins/` | Plugin library for the Plugins tab: `PLUGIN_LIBRARY.json`, names in `library_meta.json`, exact plugin states in `plugin_states/`. |
| `tests/` | Tests for the write paths; `samples/` holds the neutral demo project they run on. |
| `docs/` | `guide/` (user guide, one page per area), `images/` (its screenshots), `architecture.md` (how it is built), `file-format/` (notes on the `.lpproj` format). |

## Tests
```
py -3 -X utf8 tests/test_ctrl_v2.py [your project.lpproj]
py -3 -X utf8 tests/test_remap.py [your project.lpproj]
py -3 -X utf8 tests/test_profiles.py [your project.lpproj]
py -3 -X utf8 tests/test_page_delete.py [your project.lpproj]
py -3 -X utf8 tests/test_globals_add.py [your project.lpproj]
```
They work on a temporary copy; your file is never written. Without an argument they use the neutral demo file `tests/samples/TE_Demo.lpproj` (what it holds: [tests/samples/README.md](tests/samples/README.md)). The other suites in `tests/` need the author's own project files, which are not in this repo; without them they print `skipped: samples not in repo` and exit 0.

## Notes
Controller pictures in `controllers/images/` are product photos of the devices, used only as the background of the controller layout.
