# 1. Install and start

Get the editor running on your PC and open your first project.

[← Guide overview](README.md)

---

## What you need

- A **Windows PC** with **Python 3**. The editor uses only what comes with Python; there is nothing else to install.
- A **browser** (Edge, Chrome, Firefox…).
- A Loopy Pro project file (`.lpproj`) saved by **Loopy Pro 2.0.5 (build 725)**. Projects of [other versions](02-load-and-save.md#projects-of-another-loopy-version) open too, with limits.

The editor runs only on your own PC (`127.0.0.1`). Nothing is uploaded.

### Install Python (once)
1. Download Python 3 from python.org and run the installer.
2. Keep the option that installs the **py launcher**. The editor starts with the command `py`.

### Get the editor
Download or clone this repository. Everything you need is in the `app` folder.

## Start the editor

1. If your project sits in a cloud folder (Google Drive, iCloud Drive, Dropbox…), wait until the sync app shows it is up to date.
2. Double-click **`start_editor.bat`** in the `app` folder.
   - A black window opens. Leave it open while you work: it **is** the editor. Close it when you are done.
   - Your browser opens the start page.

![Start page of the editor](../images/start/start-page.png)

3. Click **Load…** and pick your `.lpproj` in the Windows file picker.
4. The editor opens the project. The top bar names the file and its build:

   ![File name and build in the top bar](../images/save/file-chip.png)

**Shortcut:** drag a `.lpproj` onto `start_editor.bat`. The editor then opens that file directly.

### Good to know
- The start page lists your **recent projects** (up to 8). Click one to open it without the file picker. In the editor the same list is under **Recent…** in the top bar.
- The editor uses port `8770`. If that port is busy, it takes the next free one (`8771`, …) and says so in the black window.
- If the browser did not open, open the address shown in the black window (for example `http://127.0.0.1:8770/`).

## A first look

The editor shows the project like Loopy's own setup mode: the page in the middle, details on the right, and a top bar with all tools. The top bar has two rows: row 1 has Setup / iPad preview, **Load…**, **Recent…**, the file name, the page and profile, and the status chips (shown only when there is something to say); row 2 has Undo, Redo, **Selection type**, **Widgets**, **Controllers…**, **Plugins…**, **🎚 Mixer**, **Find & replace** and a **Tools ▾** menu on the left, and Changes, Apply to draft, Discard not applied and the three save buttons on the right. **Tools ▾** holds Save points (N)…, Save as mockup and Export actions (CSV)…. A short tour:

| Area | Page in this guide |
|---|---|
| Load, Save, Save as new, Save points | [Load and save](02-load-and-save.md) |
| Move widgets, new pages, clips, widgets | [Pages and layout](03-pages-and-layout.md) |
| What a widget does when touched | [Actions](04-actions.md) |
| MIDI mappings of a widget | [MIDI](05-midi.md) |
| 🎚 Mixer | [Mixer](06-mixer.md) |
| Controllers… | [Controllers](07-controllers.md) |
| 🔌 Plugins… | [Plugins](09-plugins.md) |
| Find & replace (including swapping a plugin) | [Find & replace and bulk tools](10-find-replace-and-bulk-tools.md) |

Every change stays a draft in the browser until you save. Nothing in the file changes before that.

## For advanced users: command line
```
py -3 -I editor/editor_server.py [project.lpproj] [--port 8770] [--no-browser]
```
Run it inside the `app` folder.

Next: [Load and save](02-load-and-save.md)
