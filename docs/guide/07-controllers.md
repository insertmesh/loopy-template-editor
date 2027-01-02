# 7. Controllers

See your MIDI controller next to the page, click any pad, button or knob to see what it does, and remap it. Also: Shift layer and knob banks, knob range and speed, which profile a page switches to, and how to add a controller the editor doesn't know yet.

[← Guide overview](README.md)

---

> **Two different things are called "controller" here**
> - A **Loopy profile** is a set of mappings **inside your project**: which control does what. Most of this page is about profiles.
> - A **controller definition** is what the **editor** knows about a device: one file `app\controllers\<name>.tecontroller` (what each control sends, the MIDI device names it answers to, the photo and the clickable shapes). It belongs to the editor, not to a project. See [Controllers the editor knows](#controllers-the-editor-knows).

## Words used here

- **Controller profile:** a set of mappings in Loopy (which control does what). A project can hold several; the editor edits the ones **inside the project**.
- **Page link:** "when this page opens, switch to profile X". (The action **Switch Control Profile** on a widget is edited in the widget's actions: **Switch to** and **Switch off**, see the actions guide.)
- **Global profile:** a profile of the Loopy app, outside any project. Shown in this view together with the project profiles, in the **View profiles** and **Active profile** lists (see [Global profiles in this view](#global-profiles-in-this-view)) and described in [Global profiles](08-global-profiles.md).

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

At the top: **page tabs** (🔗 = page has a profile link), the **controller list** (APC Key 25 mk2, nanoKONTROL2, …) with **Add…** and **Remove**, **View profiles** (which profiles you see) and **Active profile** (the one profile you change). **⇄ Side by side / ⇅ Stacked** changes the layout.

![Top rows: page tabs, controller tabs, View profiles, Active profile, page link](../images/controllers/top-rows.png)

Colors and marks on a control tell you: mapped to this page · mapped to a widget on another page (dashed, ↗) · invalid target (✕, the widget was deleted) · not mapped · mapped only in another profile (orange dotted) · can't be mapped (red hatch: the controller uses it itself). A small dot is a warning, for example the same control mapped twice.

## See what a control does

- **Hover** a control: its widget lights up on the page (and the other way round).
- **Click** a control: the panel shows what it sends (for example "Note C3"), then its mappings under **Press**, **Double Tap**, **Long Press** (knobs and faders: **Turn**).
- **Click** a widget: the panel shows its actions and which controls drive it.

![A pad selected: its mappings in the panel](../images/controllers/control-selected.webp)

## Map or remap a control

You change only the **Active profile**. The other profiles you tick in **View profiles** are drawn too; you can remove a mapping from them or move it to the edited profile (see below).

**One control:**
1. Click the control.
2. In the panel, click **＋ Assign press → widget or action** (the text follows the gesture).
3. Click the widget on the page, or search for it in the panel.
4. Choose the **Widget action** (buttons: Press, Release, Long Press, Press/Release, Double Tap, Toggle; sliders and dials: Value).

**Map tool (faster for many):** choose **⇄ Map**, click a control, then its widget (or the other way round). Shift+click several, then press **Map N** (or Enter). **Esc** with nothing clicked yet goes back to **Select**.

**From a widget:** select it, click **＋ Map a control to this widget**, then click the control.

**Right-click** a control or widget for more:
- **⚡ Automap** — pairs the selected controls and widgets in order (left to right, top to bottom). A numbered preview shows first, then **Map N**.
- **↻ Remap** — first removes the old mappings of the selection, then pairs them.
- **⇄ Map to…**, **✕ Remove mappings**, **⛓ Group selected** (groups help Automap; they last for this session).

![Right-click menu of a control](../images/controllers/control-menu.png)

**Change** a mapping: **✎ Edit** on its card (gesture, target, widget action), then **Done**. **Remove** it: **✕** on the card. **↶ Undo** steps back.

Stepped dials and rotary dials are not offered as targets yet.

## Selecting in this view

- **Click** a control or widget; **Shift+click** adds more, **Alt+click** picks one item out of a group. **Drag on empty space** = box select.
- Page and controller keep their own selections, so you can select on the page and then on the controller.
- **Delete** removes the shape of the selected control from the photo; its mappings stay.
- **Right-click** = Group, Automap, Remap, Map to…, Remove, Transform.

Which profile a page switches to is stored in the project's *Internal* profile ("when page X opens, Switch Control Profile Y").

## Edit shapes

**✎ Edit shapes** fixes the photo and the clickable shapes. Click, Shift+click or drag a box to select shapes. Drag a selected shape to move all selected ones; drag the white squares to scale (buttons and faders: width and height separately; encoders stay circles). The **Delete** key deletes the selected shapes; **Undo** or **Restore deleted shapes** brings them back.

## Save your mappings

1. Every change on this page (mappings, page links, shapes, numbers, banks, global profiles) counts at once as a pending change of the editor: **Apply to draft (n)** in the top row counts it and moves it into the Changes list. The page stays open as it is. There is no Apply button on this page.
2. **Save project** (or Save new version / Save as new project) writes them. Nothing is written before that.

**MIDI numbers, controller shapes and global profiles** join the same sequence. They are not part of the project: they are written to the editor's own controller files and apply to **all projects**. The Changes list and the save window mark them that way.

Closing the view keeps unapplied changes pending in the editor. Opening it again returns to the same page, controller, active profile and viewed profiles. **Undo** on this page uses the editor's undo.

## Profiles in this view

A **project profile** is saved in the project. A **global profile** belongs to the Loopy app, not to the project. It is active on **every page of every project**, so a control it uses can clash with your project profile. Both kinds work the same way here: map, remove, change, Automap and shift layers. How to get global profiles onto the PC: [Global profiles](08-global-profiles.md).

Two lists in the controller row:
- **View profiles** — tick every profile you want to see, project and global, grouped. The edited profile is always shown. A global profile is ticked at first (it is active on every page in Loopy). The ticks are kept in this browser (not in the project), so they stay after a reload. Each profile can show **N invalid** (the target is not in this project) and **N read-only** (actions the editor cannot change: Group Mute, Scene Activate, Undo, …; they are kept unchanged). **Open another file…** adds a global profile that is not in the folders searched (the editor looks next to the project file, in a `TEMPLATES` folder beside it, and one folder up).
- **Active profile** — exactly one profile, project or global. Map, Automap and Remove change this one. Targets of a global profile are positions ("3rd button on page 2") that the editor reads against the open project, so you see the widget names.

**One profile on a control:** the photo shows its target as always. **Several profiles on a control:** no names are drawn. The control shows one **count badge** (the number of viewed profiles that map it). Click the control: the side panel lists every mapping with the profile name, the gesture and the target. Each has its own **✕ Remove**, and **⇥ Move to <edited profile>** for mappings that are not in the edited profile. Remove and Move work for any viewed profile. Move needs a mapping to a widget (or one cell) and the layer or knob bank must be shown; if it is not possible, the button is disabled and says why. The page side works the same way: a widget with several controllers shows a count badge, and its side panel lists them.

**Warnings.** If you map a control that another viewed profile already uses, one short warning names the profile and what it does there ("Both would run", or "another gesture" when the gesture differs). The mapping is still made. Automap, Remap and **Map N** give **one** combined warning, also shown in the preview before you confirm.

**New / Duplicate / Rename / Delete** apply to project profiles. For a global profile only **New** (a new project profile) is available. Duplicate, Rename and Delete are disabled with a reason, because a global profile is a file outside the project: a global profile is changed by saving, not copied here.

**Save a global profile.** Map, edit and remove exactly like a project profile, then **Apply to draft → Save project**. A global profile can only point at buttons, button grids, sliders, XY pads, clip slicers and clips (a clip with **Press** only; not at stepped dials or texts). Scene Activate, Undo, Redo, Clock Pause, Group Mute, Group Parameter and Group Mixer Solo can be picked too; the view tells you when a pick is not possible. At every kind of save the editor first copies the current global profile into an `archive` folder beside it (date and time in the name), then writes the changed profile **under its own name**. If the backup fails or the profile changed on disk since it was read, the whole save is refused and your changes stay pending. You copy the changed profile to the iPad yourself (see [Global profiles](08-global-profiles.md#install-on-the-ipad)). Global profile edits apply to all projects.

## Shift layer and knob banks

How Loopy stores them (the same for every controller):
- A control pressed **while Shift is held** gets the suffix `#0001` on its trigger.
- A knob turned in **knob bank 1–4** gets the suffix `#0002`, `#0004`, `#0006` or `#0008`.

The editor has this wired for the **APC Key 25 mk2** as the worked example (banks VOL, SEND, PAN, DEVICE). For any other controller it is **untested**: a device may send other codes. To find out:
1. In Loopy, make a small test project and map **every Shift function and every bank function once**.
2. Export it and open it in the editor ([Export mappings (CSV)…](07-controllers.md#export-as-csv) shows the codes).

On the APC Key 25 mk2:
- Click the **Shift** key on the photo: the 40 pads, arrow keys and scene buttons get their own "Shift + …" mappings.
- While Shift is on, the four keys **VOL, SEND, PAN, DEVICE** appear. Click one to see and map what the 8 knobs do in that bank; the pads go back to normal while it is on.
- On the iPad: hold Shift for Shift + pad; for the knobs, Shift + a bank key switches the bank.
- Not possible: Shift + Long Press or Shift + Double Tap.

![Shift layer of the APC Key 25 mk2](../images/controllers/shift-layer.webp)

## Own Shift / Bank buttons and numbers per bank

Some controllers have a button that makes the same pads and knobs send **other MIDI numbers or channels** (a Shift button, bank A / B / C buttons). The editor can show such a **set** on the photo and let you map its controls separately. This works for any controller that has a photo. The sets are stored in the controller's `.tecontroller` file (the `banks` block of its view), so they apply to **all projects**.

**It only works if the controller itself sends other numbers or channels in that mode.** If it sends the same ones, Loopy can't tell the two sets apart. Check this on the controller (its manual or a MIDI monitor) before you rely on a set.

**Edit Shift/Bank Buttons.** Press **Edit Shift/Bank Buttons** (top row of the photo). The side panel goes through these steps:
1. **Primary button.** One line on the panel says what to pick. The list shows the buttons that already switch something (**Remove** on each; click one to use it). Or click a free button on the photo for a new one.
2. **Name.** Type the name (empty for a new one).
3. **Secondary function.** **Yes** or **No**.
4. **Secondary button** (after Yes). The list shows the secondary buttons of this primary (use one, or **Remove**), or click a button on the photo for a new one and name it. A secondary only works while its primary is on.
5. **Active controls.** Click the buttons, knobs and faders that switch (Shift-click and a dragged box work too). Controls that already belong to the button are selected. This step comes once: with a secondary it is the controls of the secondary only (the primary's are not asked or changed); without one, the controls of the primary. **Done** closes the panel.

The panel asks for no MIDI numbers: type them as described below. Selected controls and the controls of an active button are drawn in one violet color.

**Use it.** With the **Select** tool, click a button on the photo: it switches only its own controls. Click a secondary while the primary is on: only the secondary's controls switch and the primary's go back to normal. Click an active button again: its controls are normal again. Another bank for the same controls replaces the current one. With the **Map** tool the click maps the button itself like any control. A secondary says "… must be on first" until its primary is on.

**Remove** takes the function away; the mappings stay in the profile (as when you delete a shape). Every other state keeps its numbers. The first key of a bank (the controller's plain set) stays as the normal state without a button. **Undo** brings it back. The line above the photo names the buttons that are on (default states are not named; "Normal" when none); the own color marks only the controls an active, non-default state switches.

**No values yet.** A new state starts with **no numbers** for its controls (not the normal set's numbers). Such a control shows "No values yet": it does not count as mapped, can't be mapped, gives no warning, and Automap / Remap / Map skip it. Give the numbers by hand (see below) or with the multi editor; then it works like any control.

**Numbers of a set.** Three layers, the last one wins:
1. The controller's plain numbers (the first state, Normal or bank A).
2. The set's **shared offset** (and channel): the quick way, for example "+16 on every pad".
3. An **own message** for one control in one set: type, number and channel. Select the control while the set is shown; the panel **Own message in …** has the same fields as the normal MIDI message. It is staged as soon as you leave the field (or press Enter). **Back to shared offset** removes it. In a state without shared numbers (the normal case for new sets) the own message is the only number; in an older state with a shared offset, a value that equals the shared one is not stored.

**Several controls at once.** Select several controls while a set is shown. In the multi editor choose **Change: own numbers in the shown set**. Type, channel and first number work as always (counting up or down, order, preview). **Back to shared offset** removes their own messages. The duplicate-number warning counts the own messages too.

**Save.** Everything here is one pending change per controller, named **Controller Shift / Bank buttons and set values** in the Changes list. You can undo it and revert it; **Apply to draft** (top row) counts it with the other changes. The panel has no Apply buttons of its own: a change is staged when you leave a field or press Enter. Nothing is written before you save. The save dialog lists it under **Applies to all projects**. When you save, the controller file is written and the old one is kept as `<name>.bak.tecontroller`.

**Mappings follow the control.** When you change the MIDI value of a control (its own value, a value range, a channel or a bank), the mappings of that control in the edited profile move to the new value in the same undo step. If the new value is already mapped to another control, that mapping is kept and the page says so. Mappings in global profiles do not move.

**For file editors.** A `.tecontroller` is a zip with `controller.json` (`{"format": "tecontroller", "version": 1, "name", "match": [lowercase parts of the MIDI device names it answers to], "controller": <what each control sends>, "view": <photo name, shapes, banks>}`) and the photo. A bank looks like `{"name", "kind": "shift"|"bank", "requires": <button id of its primary> (optional), "members": [control ids] (or "ids": "<pattern>"), "keys": [{"id": button id, "label", "numOffset", "ch", "ownOnly": true (optional), "own": {"<control id>": {"type", "number", "channel"}}}]}`. A Shift set's first key has no `id` (Normal has no button). `ownOnly`: the state has only its own numbers (no shared offset). Banks made earlier keep working. A key with `q` (for example `"0001"`) is told apart by the flag Loopy adds to the trigger.

## Controllers the editor knows

Each controller is one file `<name>.tecontroller` in `app\controllers`. The **controller list** at the top of the view shows one entry per controller (two MIDI ports of one controller are one entry). **Add…** lists the controllers in the folder that are not in the dropdown (also those without a photo, which then show without one) and has **Browse…** for a `.tecontroller` file, which is copied into the folder (an existing name asks before it is replaced). **Remove** takes it off the list only: the file and the mappings stay. The list is kept in `controllers.list.json` beside the files. A missing or broken file gives a short message. When a file is saved, the old one is kept as `<name>.bak.tecontroller`. Older `<name>.json` + `<name>_view.json` pairs are turned into these files with `python editor\lib\convert_controllers.py <controllers folder>`; the old files are not changed.
