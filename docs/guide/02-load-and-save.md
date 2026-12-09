# 2. Load and save

Open a project, save your changes back into it, or save them as a new project. Also: Loopy's save points, and projects saved on the iPad.

[← Guide overview](README.md)

---

## Open a project

- **Load…** (top bar or start page) opens the Windows file picker. Pick a `.lpproj`.
- **Recent…** (top bar) and the start page list the last 8 projects. Click one to open it without the picker.
- **Cancel** in the picker leaves everything as it was.

Only **Loopy Pro build 725** is accepted. A file from another build is refused, and the editor stays on the project you had open.

The top bar names the open file and its build:

![File name and build](../images/save/file-chip.png)

## Edit first, save later

Everything you change is a **draft** in the browser. You see every draft in the **Changes** tab on the right. Nothing in the file changes until you save.

- **↶** on a line undoes just that change. **Ctrl+Z** / **Ctrl+Y** undo and redo.
- **Discard all** drops every change.
- **Save session** / **Load session** park your unsaved changes in this browser (one slot) and bring them back later. They don't touch the project, and they are not Loopy's save points.

## Save to the same file

1. Click **Save to project file…** in the top bar.
2. A window shows what will happen:

   ![Save to project file](../images/save/save-dialog.png)

   - **Target:** the full path of the file that will be overwritten.
   - **Will be written:** how many layout edits, actions, new and deleted objects.
   - Open problems are listed, but they don't stop you.
3. Click **Push N change(s)** to write. **Close** writes nothing.
4. The result lists every check that passed:

   ![Result after saving](../images/save/save-result.png)

5. Click **Reload the editor from the new file** to go on working.

### What the editor checks on every save
1. **Build check:** the file is still build 725.
2. **Stale check:** the file is exactly the one the editor loaded. If someone (or a sync app) changed it meanwhile, the save is refused and the editor offers **Reload**. Reload, then make your change again.
3. **Archive copy** (only for templates in a `RELEASE` folder, see below).
4. **Write** into a temporary file.
5. **Validate** the temporary file. Only if every check passes does it replace your project. If anything fails, your project stays untouched.

## Save as a new project

Use this to keep the original and make a new file from it (for example a new template from a base).

1. Click **Save as new project…**.
2. A Windows save dialog opens. Type a **new** name.
3. The editor copies the open file to the new name and writes your changes into the copy, with the same checks as above.
4. From now on you work on the new file.

An existing file is never overwritten here: pick a name that does not exist yet.

## Templates in a RELEASE folder get an archive copy

For a file that sits in a folder named **`RELEASE`**, each save first keeps a copy in `archive\<name>_v<version>.lpproj`:

- **One copy per version.** Saving again under the same version replaces that copy.
- The editor keeps the **5 newest versions plus every x.0** (1.0, 2.0, …).
- The **version** comes from a short text widget in the project, for example `v0.3` or `Version 0.3` (a bare `0.3` is not read). Without one, the editor asks you for the version when you save.

Files outside a `RELEASE` folder get **no copy**. Keep your own copy of any project you care about.

## Save points

Loopy keeps older states of a project inside the file ("save points"). Each one makes the file bigger.

**Save points (N)…** in the top bar lists them, newest first, with date and size:

![Save points window](../images/save/save-points.png)

- **Keep only the newest N** or **remove them all**. The editor asks again and names the count first, because Loopy can't undo this.
- Every normal save keeps the save points exactly as they are.
- **Restoring** a save point is done in Loopy.

> **Loopy quirk:** in a file the editor wrote, Loopy shows no save points at first. Make one save point by hand in Loopy; then it lists all the kept ones plus the new one.

## Projects saved on the iPad (read-only)

When Loopy saves on the iPad, a project is a **package folder**, not a single file. On Windows it can look like a folder or an empty file. You can open:
- the package folder itself, or
- the **zip** the iPad Files app makes of it (long-press → **Compress**).

Such a project opens **read-only** (`📱 iPad-saved, read-only` next to the file name). The save button becomes **Save as .lpproj…** and writes a new normal `.lpproj` next to it (`<name>.lpproj`, or `<name>_TE.lpproj` if that name is taken). After that you edit the new file as usual.

## Save as mockup

**Save as mockup ↗** writes a static picture of the layout as `<project name>.html` next to the project. It is a preview only; the project file does not change.

Next: [Pages and layout](03-pages-and-layout.md)
