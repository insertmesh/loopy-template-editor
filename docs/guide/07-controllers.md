# 7. Controllers

See your MIDI controller next to the page, click any pad, button or knob to see what it does, and remap it. Also: Shift layer and knob banks, knob range and speed, which profile a page switches to, and how to add a controller the editor doesn't know yet.

[← Guide overview](README.md)

---

> **Two different things are called "controller" here**
> - A **Loopy profile** is a set of mappings **inside your project**: which control does what. Most of this page is about profiles.
> - A **controller definition** is what the **editor** knows about a device: a MIDI map `app\controllers\<name>.json` (what each control sends), plus a photo and clickable shapes in `<name>_view.json`. It belongs to the editor, not to a project. See [Controllers the editor knows](#controllers-the-editor-knows).

## Words used here

- **Controller profile:** a set of mappings in Loopy (which control does what). A project can hold several; the editor edits the ones **inside the project**.
- **Page link:** "when this page opens, switch to profile X".
- **Global profile:** a profile of the Loopy app, outside any project. See [Global profiles](08-global-profiles.md).

## First time: no controller profile yet

When the project has no controller profile, **Controllers…** opens straight on the **Profiles** panel with the note "This project has no controller profiles yet".

1. Under **New empty profile**, type a name and tick your controller. The list shows every MIDI controller this project already knows (the ones Loopy lists as MIDI inputs of this project).
2. Click **Create**, then map **at least one control** before you save. An empty profile is not written.
3. **Apply to draft** (top row), then **Save project**.

The list says "No MIDI controller is known in this project"? Then Loopy has never seen the controller with this project:
1. Connect the controller to the iPad and open the project in Loopy Pro.
2. Save, bring the project to the PC ([Base templates](11-base-templates.md#2-bring-it-to-the-pc)) and open it in the editor again.

Do this once for every controller you use; the best place is your [base template](11-base-templates.md).

## Open the Controllers view

Click **Controllers…** in the top bar. The view shows:
- **left:** the page, drawn like the editor;
- **right:** a photo of the controller with a shape on every control;
- **far right:** details of what you clicked.

![Controllers view: page, controller photo, details panel](../images/controllers/overview.webp)

At the top: **page tabs** (🔗 = page has a profile link), **controller tabs** (APC Key 25 mk2, nanoKONTROL2, …) and **Viewing profile** (which profile you look at and edit). **⇄ Side by side / ⇅ Stacked** changes the layout.

![Top rows: page tabs, controller tabs, Viewing profile, page link](../images/controllers/top-rows.png)

Colours and marks on a control tell you: mapped to this page · mapped to a widget on another page (dashed, ↗) · invalid target (✕, the widget was deleted) · not mapped · mapped only in another profile (orange dotted) · can't be mapped (red hatch: the controller uses it itself). A small dot is a warning, for example the same control mapped twice.

## See what a control does

- **Hover** a control: its widget lights up on the page (and the other way round).
- **Click** a control: the panel shows what it sends (for example "Note C3"), then its mappings under **Press**, **Double press**, **Long press** (knobs and faders: **Turn**).
- **Click** a widget: the panel shows its actions and which controls drive it.

![A pad selected: its mappings in the panel](../images/controllers/control-selected.webp)

## Map or remap a control

You edit only the **Viewing profile**. Mappings in other profiles are shown, but read-only.

**One control:**
1. Click the control.
2. In the panel, click **＋ Assign press → widget or action** (the text follows the gesture).
3. Click the widget on the page, or search for it in the panel.
4. Choose the **Widget action** (buttons: Press, Release, Long Press, Hold, Double-Tap, Toggle; sliders and dials: Value).

**Map tool (faster for many):** choose **⇄ Map**, click a control, then its widget (or the other way round). Shift+click several, then press **Map N** (or Enter).

**From a widget:** select it, click **＋ Map a control to this widget**, then click the control.

**Right-click** a control or widget for more:
- **⚡ Automap** — pairs the selected controls and widgets in order (left to right, top to bottom). A numbered preview shows first, then **Map N**.
- **↻ Remap** — first removes the old mappings of the selection, then pairs them.
- **⇄ Map to…**, **✕ Remove mappings**, **⛓ Group selected** (groups help Automap; they last for this session).

![Right-click menu of a control](../images/controllers/control-menu.png)

**Change** a mapping: **✎ Edit** on its card (gesture, target, widget action), then **Done**. **Remove** it: **✕** on the card. **↶ Undo** steps back.

Stepped dials and rotary dials are not offered as targets yet.

## Save your mappings

1. **Save mappings** puts them into the editor as drafts.
2. **Apply…** shows a summary; **Apply N** moves them into the Changes list (the same as **Apply to draft** in the top row, which stays visible over this view).
3. **Save project** (or Save new version / Save as new project) writes them. Nothing is written before that.

**MIDI numbers, controller shapes and global profiles** join the same sequence. They are not part of the project: they are written to the editor's own controller files and apply to **all projects**. The Changes list and the save window mark them that way.

Closing the view with unsaved mappings asks first.

## Shift layer and knob banks

How Loopy stores them (the same for every controller):
- A control pressed **while Shift is held** gets the suffix `#0001` on its trigger.
- A knob turned in **knob bank 1–4** gets the suffix `#0002`, `#0004`, `#0006` or `#0008`.

The editor has this wired for the **APC Key 25 mk2** as the worked example (banks VOL, SEND, PAN, DEVICE). For any other controller it is **untested**: a device may send other codes. To find out:
1. In Loopy, make a small test project and map **every Shift function and every bank function once**.
2. Export it and open it in the editor ([Hardware bindings…](10-find-replace-and-bulk-tools.md#hardware-bindings) or the [controller map strip](05-midi.md#controller-map-strip) shows the codes).

On the APC Key 25 mk2:
- Click the **Shift** key on the photo to switch between the **Normal** and **Shift** layer. In the Shift layer, pads, arrow keys and scene buttons get their own "Shift + …" mappings.
- In the Shift layer the four bank keys **VOL, SEND, PAN, DEVICE** appear. Click one to see and map what the 8 knobs do in that bank.
- On the iPad: hold Shift for Shift + pad; for the knobs, Shift + a bank key switches the bank.
- Not possible: Shift + hold or Shift + double press.

![Shift layer of the APC Key 25 mk2](../images/controllers/shift-layer.webp)

## Range and speed of a knob

Select a knob or fader → **Range settings**:
- **Output min / max (%)** with **Set** / **Reset** — how far the slider it drives can move (for example 25–75 %).
- **Speed** with **Set** (0.1 to 10, 1 = normal) — only for endless (relative) knobs.
- **Pick up** and **Input start / end** are greyed out (never seen in a real Loopy file).

![A knob selected, with Range settings](../images/controllers/knob-selected.webp)

## Page links: switch profile when a page opens

Under the controller tabs you see either "🔗 Page N switches to **NAME**" with **unlink**, or "Page N has no profile link – Loopy keeps the last profile."

1. Click the page tab.
2. Choose the profile in **Viewing profile**.
3. Click **🔗 Link page N ⇄ PROFILE**.

**unlink** removes the link. Links to pages that no longer exist do nothing; **Remove them** cleans them up.

In the main editor the top bar shows the current page's link, for example `Page 1 · profile APC`, or **— (no profile switch: previous profile stays active)**.

## Profiles: new, copy, rename, delete

Open **List view / Profiles…** → **Profiles…**:
- **copy…** — copy a profile under a new name (as it is saved in the file).
- **rename…** — page links follow the new name.
- **delete…** — removes the profile with all its mappings; page links to it are removed. **keep it** undoes before you save.
- **New empty profile** — name it, tick the controllers (the ones this project knows, also without a profile yet), **Create**. Map at least one control before saving: an empty profile is not written.

![Profiles list with copy, rename, delete and New empty profile](../images/controllers/profiles.webp)

Names: up to 60 plain letters, digits, spaces and `_ . ( ) + & , -`; not "Internal" or "Global". A profile with unsaved mapping changes can't be copied, renamed or deleted: save first.

## Controllers the editor knows

| Controller | MIDI map | Photo | Clickable shapes |
|---|---|---|---|
| APC Key 25 mk2 | yes | yes | yes (with Shift layer and knob banks) |
| nanoKONTROL2 | yes | yes | yes |
| MPD232 | yes | yes | not drawn yet (marked "parked") |
| Circuit Tracks | yes | no | no |
| Haken Slim21 | yes | no | no |

- A controller **without** a photo has no tab in this view. Its mappings show as a list in **List view / Profiles…**.
- A controller **cannot** be created automatically from an image. That is not built.
- **Load image… (preview)** shows another photo for this session only. It stores nothing.

**✎ Edit shapes** lets you draw, move and resize the clickable shapes (▭ Button, ◯ Encoder, ▯ Fader), **Fit groups** and **Crop** the photo. **Done** puts the shapes into your changes (they apply to all projects); nothing is written yet. Leaving the page or switching the controller does the same. To delete shapes you don't need Edit shapes: select them and press **Delete**, or right-click → **Delete shape**. The control keeps its MIDI number and mappings, and **Restore deleted shapes** brings the shape back. When you save, the shape file is written and the old one is kept as `<name>_view.bak.json`.

## Add your own controller (manual steps for now)

This is file work, not a button in the editor. A coding agent can do steps 1–3 for you.

1. **MIDI map:** write `app\controllers\<name>.json`: what each control sends (note or CC number, channel). Take it from the manual or record it. A coding agent can write it from the maker's PDF. Use `nanokontrol2.json` as the model and list your sources like [`controllers/SOURCES.md`](../../controllers/SOURCES.md). Each control needs an `id` and a `draw` box; controls without `draw` are skipped.
2. **Tell the editor the device name:** add one line to `DEVICE_FILES` in `editor\lib\ctrl_view.py`: a part of the name Loopy gives the device (lower case) → `<name>`. Without it the editor never finds your files.
3. **Photo:** put a top-down photo in `app\controllers\images\`. Then create `app\controllers\<name>_view.json` that names it (model: `nanokontrol2_view.json`: `device`, `short`, `img`, `imgW`, `imgH`, empty `shapes`). For a Shift layer or knob banks, copy the `layers` block of `apc_key25_mk2_view.json` and change the ids.
4. **Make Loopy know the device:** in Loopy Pro, map one control of it in any profile of a project, export the project and open it in the editor. The editor can't add a device itself, because Loopy stores its own ID for each device.
5. **Draw the shapes:** open **Controllers…**, pick your controller's tab, **✎ Edit shapes**, draw a shape over a control, choose in the panel which control it is (**Use for this control**), repeat, then **Done**, **Apply to draft** and save. This needs the `_view.json` from step 3.

Step 5 works only after step 4: the view shows only controllers that the open project knows.

## Keys

- **Esc** steps back: closes a menu or tool, then clears the selection, then closes the view.
- **Enter** confirms **Map N**.
- Use the **↶ Undo** button in this view.

Next: [Global profiles](08-global-profiles.md)
