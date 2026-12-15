# 8. Global profiles

Edit Loopy's **global** controller profiles (the ones that belong to the app, not to a project) and install the result on the iPad.

[← Guide overview](README.md)

---

## Project profile or global profile?

| | Project profile | Global profile |
|---|---|---|
| Lives | inside the `.lpproj` | in Loopy's controller-profiles folder |
| Works in | this project | every project |
| Edited in | [Controllers](07-controllers.md) | the **Global profiles** page (below) |
| Saved by | Save project (or Save new version / Save as new project) | the same save, as a **new profile folder** next to the original |

## What a global profile file looks like

A global profile is a **folder** named `<name>.lpcontrolprofile` with one file inside.
- On the iPad, iCloud Drive and Mac it shows as **one item** with no extension.
- On Windows and Google Drive it shows as a **folder**.
- Downloaded from iCloud it can arrive as `<name>.lpcontrolprofile.zip`. The editor reads both.
- **Loopy takes the profile's name from the folder name.**

## Get the profile onto the PC

On the iPad, open the **Files** app and find Loopy's controller-profiles folder (the one that holds your global profiles). Copy the profile into a folder your PC can see, ideally next to your project or in its `TEMPLATES` folder.

## Open the Global profiles page

1. Open a project in the editor (so the page can show page and widget names).
2. **Controllers…** → **🌐 Global profiles…**. A new browser tab opens.
3. The page lists the profiles it finds next to the open project, in a `TEMPLATES` folder beside it, and one folder up. Click **Open**.
4. Not listed? Type its full path into **Another file:** and click **Open**.

![Global profiles page with one profile found](../images/globals/globals-start.png)

## Read and edit

Each row is one mapping: **Control** (for example "Note C2 (36) ch1 · Shift held"), **Does**, **Target**, **Widget action**.

![A global profile opened: one row per mapping](../images/globals/globals-open.webp)

You can:
- **change the target:** pick the **page**, the widget **type** (Button, Button grid, Slider, XY pad, Clip slicer) and the **number**;
- **change the widget action** (buttons: Press, Release, Long Press, Hold, Double-Tap, Toggle; sliders: Value; XY pad: Y-Value; grids: `Press#0`, `Press#1`… for the cell);
- **Remove** a mapping (the row is struck through; **Undo** brings it back).

Other actions (Scene Activate, Undo, Group Mute…) are shown grey and can't be changed here.

## Add a mapping

Under the table, **Add a mapping** (needs an open project, so it can offer its pages and widgets):
1. **Control:** pick what the controller does — pad / key press, press while **Shift** is held, held, double-tap, a button sending CC, a knob turn, or a knob turn with the **VOLUME / SEND / PAN / DEVICE** bank on. Then the **number** (note or CC) and the **channel**. The line shows the result in words, for example "Note A1 (33) ch1 · Shift held". On the APC Key 25 mk2 the pads are notes 0–39 (top-left = 32) and the knobs CC 48–55.
2. **Target:** page, widget type, number (the list shows each widget's name), and the widget action.
3. Click **Add**. The new mapping appears as a green row marked *new*; **Undo** takes it out again.

A control that already has a mapping can't be added twice: change it in its row instead. Only these control forms can be added, because they are the ones seen in files Loopy wrote.

### Why targets can shift
A global profile can't name a widget by its ID. It says "the 3rd button on page 2" (counting from 0 in the file). So **adding or deleting a page or a widget earlier in the order changes what the profile points at.** After you change pages or widgets, open the global profile again and check it.

## Keep edited copy

1. Type a **New profile name** (default `<name>_edited`).
2. Click **Keep edited copy**. The edits go into the editor's changes (they apply to all projects). Nothing is written yet.
3. **Apply to draft** in the top row, then save. The save window lists the profile and says it applies to all projects.

The global profiles page opens over the Controllers page (from **🌐 Global profiles…**); the top row stays visible. If you reload, the editor's automatic backup brings the pending edits back; open the profile again and they are shown.

The original is **never changed**. At the save the editor writes a **new folder** `<new name>.lpcontrolprofile` next to the original. The name must be new: nothing is overwritten. You still load the new folder in Loopy yourself (see below).

## Install on the iPad

1. On the iPad open **Files** and go to the folder with the new profile. It shows as a folder.
2. Long-press it → **Copy**.
3. Open Loopy Pro's **controller-profiles folder** (where your other global profiles are) → **Paste**. It now looks like the others: one item, no extension.
4. Open Loopy Pro: the profile is listed under its new name.

Good to know:
- **Don't copy a `.zip`** into that folder. Loopy can't import a zip.
- Copy the **new** folder, not the original.
- If two global profiles map the same controls, **both act**. Turn one off while you test.

More detail on the file format: [global-profiles.md](../global-profiles.md).

Next: [Plugins](09-plugins.md)
