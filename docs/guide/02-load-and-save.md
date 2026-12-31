# 2. Load and save

Open a project, save your changes back into it, or save them as a new project. Also: Loopy's save points, and projects saved on the iPad.

[← Guide overview](README.md)

---

## Open a project

- **Load…** (top bar or start page) opens the Windows file picker. Pick a `.lpproj`.
- **Recent…** (top bar) and the start page list the last 8 projects. Click one to open it without the picker.
- **Cancel** in the picker leaves everything as it was.

The editor was made for projects of **Loopy Pro 2.0.5 (build 725)**. Projects of other Loopy versions open too, see [below](#projects-of-another-loopy-version).

The top bar names the open file and its build:

![File name and build](../images/save/file-chip.png)

### Projects of another Loopy version

When you open a project that is not from build 725, the editor compares how it is built with what it knows. The top bar shows the result next to the build. Click it to see what the editor found.

| Top bar | What it means | What you can do |
|---|---|---|
| **build 725 ✓** | Loopy Pro 2.0.5 | Everything |
| **build … · saves as a new file** | Built as expected. New things the editor does not know (object types, settings, actions) are listed; they stay in the file exactly as they are | Edit everything, then **Save new version** or **Save as new project**. **Save project** is off |
| **build … · view only** | Something the editor needs is missing or built differently | Look at it. Nothing can be saved |

- The file you opened is never changed, moved or put into the archive folder.
- The new file is still a project of that Loopy version, so the next save makes a new file again (`Rig_v0.51`, `Rig_v0.52` …). Delete the ones you don't need yourself.
- If a change would damage something the editor does not know, that change is left out and listed, or the save stops.

## Edit, apply, save: one sequence on every page

Every page and view works the same way:

**edit → Apply to draft → Changes list → Save project / Save new version / Save as new project**

1. **Edit** anything: move or resize a widget, rename a page, change an action, a colour or a mixer setting, a controller shape or a MIDI number. You see the edit on screen at once.
2. **Apply to draft (N)** in the top row moves everything you did since the last apply into the **Changes** list. N is the number of edits that are not applied yet. The button is in the top row on every page and view (layout, mixer, plugins, controllers, find & replace). The small **Apply** buttons inside a panel (for example on an action draft) do the same for their own part.
3. The **Changes** tab (on the right) lists what is applied, grouped by page, with the time of the apply. Global profiles are marked **applies to all projects**: they are written to their own files, not to your project. Controller shapes and MIDI values are also written to the editor's controller files, not to your project.
4. **Save** the project (see below). Edits that are not applied yet are applied automatically at a save, and the save window lists them separately, so nothing is saved unseen and nothing is left out.

**Cancel draft** (next to Apply to draft, active at the same time) drops everything that is not applied yet, on every page (an open Controllers page is redrawn); **Ctrl+Z** brings it back.

Undo and redo (**Ctrl+Z** / **Ctrl+Y**) work across applies. **Discard all** drops every change.

### Jumping to a change
Click a line in the Changes list: the right panel stays open, the editor goes to the page of the changed widget, clip or control, selects it and shows it in the sidebar for editing. A controller change (a MIDI number, a shape, a bank set, a hardware control) opens the Controllers page on that device and control. A deleted widget opens its page. A mixer change selects its strip. Lines that belong to no single item (page order, a page rename, save points) do nothing when clicked. Lines that hold folded mappings open and close when clicked.

### Removing a change
The **✕** on a line in the Changes list removes that change. If later changes depend on it (for example a page you made and then renamed, or a widget that got actions), the editor first lists which changes go with it. **Ctrl+Z** brings everything back.

### If the page closes or crashes
The editor keeps your working edits, the applied changes and their times in this browser, per project file (an automatic backup). After a reload or crash they come back by themselves. Only when the project file has changed in the meantime does the editor ask first (**Restore** / **Discard**). After a successful save everything starts clean from the saved file.

A session saved with the old **Save session** button is offered once for the project you open (**Load it** / **Not now** / **Delete it**). If you say "Not now" it stays in this browser and the Changes tab shows **Old saved session…**.

### Things that have no real id until the save
New pages, colours, clips, widgets and plugins get their real id when you save. Edits on them (rename, move, actions, colour) work like any other edit. One thing needs a save first: mapping a controller to a new widget or page. The editor says so at that place.

## Save project

1. Click **Save project** in the top row.
2. The window asks **Do you want to overwrite the file "<name>"?** and says that an **archive copy** of the current file is made first (in the `archive\` folder next to it).
3. It lists the applied changes, then the edits that are **not applied yet** (they are applied now), the things that apply to all projects, and anything the save will skip or warn about. A red box **cannot be written by this save** names changes that are in the Changes list but that the editor has no way to write yet (for example the Toggle checkbox on its own). In the Changes list such a line also says **NOT written by Save**. The file keeps what it has for those; everything else is written.
4. **Save project** writes. **Cancel** writes nothing.
5. The editor reloads itself from the new file, so nothing that was already written can be sent a second time. A result window shows, in plain words:
   - what was written and the **archive copy** that was made,
   - **NOT written:** every item the editor had to leave out and why. One bad item never stops the others. A small grey list names things that were already gone,
   - the same **NOT written** list also names the changes the editor could not write at all, and controller numbers, shapes or global profiles that could not be written after the project was saved (the project itself is saved in that case),
   - **Warnings** (amber; written anyway): for example overlapping widgets, a copy of a widget that no longer exists (made as a plain new widget). A new hardware input is only an information line, not a warning. The same warnings are shown in the save window before you save,
   - **Notes** (archive clean-up, history file notes). **Last save** in the top row shows the result again.

If nothing at all has changed, **Save project** only says "Nothing to write".

### What the editor checks on every save
1. **Build check:** the file is build 725, or a project of another Loopy version that is built as expected and is saved into a new file.
2. **Stale check:** the file is exactly the one the editor loaded. If someone (or a sync app) changed it meanwhile, the whole save is stopped and the editor offers **Reload**. Your changes stay in the page and in the automatic browser backup.
3. **Archive copy** of the current file.
4. **Write** into a temporary file.
5. **Validate** the temporary file. Only if every check passes does it replace your project. If anything fails, your project stays untouched.

**What stops a whole save** (nothing is written, your changes stay): the file changed on disk since you loaded it, a project of another Loopy version that is view only (or that would be overwritten), and the checks that protect the file itself (a new row that would miss keys Loopy needs, a plugin state that cannot be copied, a page's widget list in an unknown layout, deleting the last page, a colour that is still used, an empty new controller profile, and the final validation of the finished file). Everything else only costs the one item.

### The archive folder
Every save of a project makes one copy of the unedited file in `archive\` next to it, named `<name>_<date>_<time>`. The editor keeps the 5 newest per project (versions of one project share the 5). Older `<name>_vX.Y` files in that folder are never deleted automatically.

## Save new version

**Save new version** saves your changes into a **new file** with the next version number and moves the current file into the archive folder. The window shows the new file name **before** you save (for example `Rig_v0.52.lpproj` becomes `Rig_v0.53.lpproj`; a name without a version gets `_v0.1`) and says that the new file opens in the editor and the current file moves to `archive\`. If the template has exactly one short version text (`v0.3`, `Version 1.0`), the save changes it to the new version too. It works without changes as well (the new file is then a copy). A project of [another Loopy version](#projects-of-another-loopy-version) stays where it is instead of moving to `archive\`.

## Save as new project

Use this to keep the original and make a new file from it (for example a new template from a base).

1. Click **Save as new project**.
2. The window explains what happens. A Windows save dialog opens: type a **new** name.
3. The editor copies the open file to the new name and writes your changes into the copy, with the same checks as above. The old file stays as it is and gets no archive copy.
4. From now on you work on the new file.

An existing file is never overwritten here: pick a name that does not exist yet.

### History file
Every save adds one row per change to `<project>_history.csv` next to the project file (date, time, action, file, version, page, item, change, archive copy). If that file is open in another program, the rows wait and are added at the next save; the result window says so.

## Save points

Loopy keeps older states of a project inside the file ("save points"). Each one makes the file bigger.

**Save points (N)…** (in the **Tools ▾** menu of the top bar) lists them, newest first, with date and size:

![Save points window](../images/save/save-points.png)

- **Keep only the newest N** or **remove them all**. The editor names the count and says that Loopy can't undo this, then adds the removal to your **Changes** list. It is done by the next save (with a warning in the save window); nothing is saved on its own.
- Every other save keeps the save points exactly as they are.
- **Restoring** a save point is done in Loopy.

> **Loopy quirk:** in a file the editor wrote, Loopy shows no save points at first. Make one save point by hand in Loopy; then it lists all the kept ones plus the new one.

## Projects saved on the iPad

When Loopy saves on the iPad, a project is a **package folder**, not a single file. On Windows it can look like a folder or an empty file. You can open:
- the package folder itself, or
- the **zip** the iPad Files app makes of it (long-press → **Compress**), or any other zip with the project in one folder. The folder can have any name. A zip with two or more projects in it is refused: unzip it first.

They save like any other file. **Save project** replaces a Files zip named `.lpproj` with a normal `.lpproj` (Loopy opens those), keeps the packaging of a `.zip`, and replaces a package folder as a whole. The archive copy keeps the source's own form. **Save new version** and **Save as new project** always write a normal `.lpproj`.

## Save as mockup

**Save as mockup ↗** (in the **Tools ▾** menu) writes a static picture of the layout as `<project name>.html` next to the project. It is a preview only; the project file does not change.

Next: [Pages and layout](03-pages-and-layout.md)
