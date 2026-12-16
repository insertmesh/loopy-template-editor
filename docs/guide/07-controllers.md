# 7. Controllers

See your MIDI controller next to the page, click any pad, button or knob to see what it does, and remap it. Also: Shift layer and knob banks, knob range and speed, which profile a page switches to, and how to add a controller the editor doesn't know yet.

[← Guide overview](README.md)

---

> **Two different things are called "controller" here**
> - A **Loopy profile** is a set of mappings **inside your project**: which control does what. Most of this page is about profiles.
> - A **controller definition** is what the **editor** knows about a device: a MIDI map `app\controllers\<name>.json` (what each control sends), plus a photo and clickable shapes in `<name>_view.json`. It belongs to the editor, not to a project. See [Controllers the editor knows](#controllers-the-editor-knows).

## Words used here

- **Controller profile:** a set of mappings in Loopy (which control does what). A project can hold several; the editor edits the ones **inside the project**.
- **Page link:** "when this page opens, switch to profile X". (The action **Switch Control Profile** on a widget is edited in the widget's actions: **Switch to** and **Switch off**, see the actions guide.)
- **Global profile:** a profile of the Loopy app, outside any project. Shown in this view together with the project profiles, in the **View profiles** and **Edit profile** lists (see [Global profiles in this view](#global-profiles-in-this-view)) and described in [Global profiles](08-global-profiles.md).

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

At the top: **page tabs** (🔗 = page has a profile link), **controller tabs** (APC Key 25 mk2, nanoKONTROL2, …), **View profiles** (which profiles you see) and **Edit profile** (the one profile you change). **⇄ Side by side / ⇅ Stacked** changes the layout.

![Top rows: page tabs, controller tabs, View profiles, Edit profile, page link](../images/controllers/top-rows.png)

Colours and marks on a control tell you: mapped to this page · mapped to a widget on another page (dashed, ↗) · invalid target (✕, the widget was deleted) · not mapped · mapped only in another profile (orange dotted) · can't be mapped (red hatch: the controller uses it itself). A small dot is a warning, for example the same control mapped twice.

## See what a control does

- **Hover** a control: its widget lights up on the page (and the other way round).
- **Click** a control: the panel shows what it sends (for example "Note C3"), then its mappings under **Press**, **Double press**, **Long press** (knobs and faders: **Turn**).
- **Click** a widget: the panel shows its actions and which controls drive it.

![A pad selected: its mappings in the panel](../images/controllers/control-selected.webp)

## Map or remap a control

You change only the **Edit profile**. The other profiles you tick in **View profiles** are drawn too; you can remove a mapping from them or move it to the edited profile (see below).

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

1. **Apply…** shows a summary; **Apply N** moves everything on this page (project profiles, global profiles, shapes, numbers, banks) into the Changes list. There is no separate Save mappings button.
2. **Save project** (or Save new version / Save as new project) writes them. Nothing is written before that.

**MIDI numbers, controller shapes and global profiles** join the same sequence. They are not part of the project: they are written to the editor's own controller files and apply to **all projects**. The Changes list and the save window mark them that way.

Closing the view, or switching to another page, with changes that are not applied asks first: **Apply and close**, **Discard**, or **Stay**.

## Profiles in this view

A **project profile** is saved in the project. A **global profile** belongs to the Loopy app, not to the project. It is active on **every page of every project**, so a control it uses can clash with your project profile. Both kinds work the same way here: map, remove, change, Automap and shift layers. How to get global profiles onto the PC: [Global profiles](08-global-profiles.md).

Two lists in the controller row:
- **View profiles** — tick every profile you want to see, project and global, grouped. The edited profile is always shown. A global profile is ticked at first (it is active on every page in Loopy). The ticks are kept in this browser (not in the project), so they stay after a reload. Each profile can show **N invalid** (the target is not in this project) and **N read-only** (actions the editor cannot change: Group Mute, Scene Activate, Undo, …; they are kept unchanged in the copy). **Open another file…** adds a global profile that is not in the folders searched (the editor looks next to the project file, in a `TEMPLATES` folder beside it, and one folder up).
- **Edit profile** — exactly one profile, project or global. Map, Automap and Remove change this one. Targets of a global profile are positions ("3rd button on page 2") that the editor reads against the open project, so you see the widget names.

**One profile on a control:** the photo shows its target as always. **Several profiles on a control:** no names are drawn. The control shows one **count badge** (the number of viewed profiles that map it). Click the control: the side panel lists every mapping with the profile name, the gesture and the target. Each has its own **✕ Remove**, and **⇥ Move to <edited profile>** for mappings that are not in the edited profile. Remove and Move work for any viewed profile. Move needs a mapping to a widget (or one cell) and the layer or knob bank must be shown; if it is not possible, the button is disabled and says why. The page side works the same way: a widget with several controllers shows a count badge, and its side panel lists them.

**Warnings.** If you map a control that another viewed profile already uses, one short warning names the profile and what it does there ("Both would run", or "another gesture" when the gesture differs). The mapping is still made. Automap, Remap and **Map N** give **one** combined warning, also shown in the preview before you confirm.

**New / Copy / Rename / Delete** apply to project profiles. For a global profile only **New** (a new project profile) is available. Copy, Rename and Delete are disabled with a reason, because a global profile is a file outside the project: a global profile is changed by saving, not copied here.

**Save a global profile.** Map, edit and remove exactly like a project profile, then **Apply… → Save project**. A global profile can only point at buttons, button grids, sliders, XY pads and clip slicers (not at clips or at actions); the view tells you when a pick is not possible. At every kind of save the editor first copies the current global profile into an `archive` folder beside it (date and time in the name), then writes the changed profile **under its own name**. If the backup fails or the profile changed on disk since it was read, the whole save is refused and your changes stay pending. You copy the changed profile to the iPad yourself (see [Global profiles](08-global-profiles.md#install-on-the-ipad)). Global profile edits apply to all projects.

## Shift layer and knob banks

How Loopy stores them (the same for every controller):
- A control pressed **while Shift is held** gets the suffix `#0001` on its trigger.
- A knob turned in **knob bank 1–4** gets the suffix `#0002`, `#0004`, `#0006` or `#0008`.

The editor has this wired for the **APC Key 25 mk2** as the worked example (banks VOL, SEND, PAN, DEVICE). For any other controller it is **untested**: a device may send other codes. To find out:
1. In Loopy, make a small test project and map **every Shift function and every bank function once**.
2. Export it and open it in the editor ([Export as CSV…](07-controllers.md#export-as-csv) or the [controller map strip](05-midi.md#controller-map-strip) shows the codes).

On the APC Key 25 mk2:
- Click the **Shift** key on the photo to switch between the **Normal** and **Shift** layer. In the Shift layer, pads, arrow keys and scene buttons get their own "Shift + …" mappings.
- In the Shift layer the four bank keys **VOL, SEND, PAN, DEVICE** appear. Click one to see and map what the 8 knobs do in that bank.
- On the iPad: hold Shift for Shift + pad; for the knobs, Shift + a bank key switches the bank.
- Not possible: Shift + hold or Shift + double press.

![Shift layer of the APC Key 25 mk2](../images/controllers/shift-layer.webp)

## Own Shift / Bank buttons and numbers per bank

Some controllers have a button that makes the same pads and knobs send **other MIDI numbers or channels** (a Shift button, bank A / B / C buttons). The editor can show such a **set** on the photo and let you map its controls separately. This works for any controller that has a photo. The sets are stored in the controller's `_view.json` file (the `banks` block), so they apply to **all projects**.

**It only works if the controller itself sends other numbers or channels in that mode.** If it sends the same ones, Loopy can't tell the two sets apart. Check this on the controller (its manual or a MIDI monitor) before you rely on a set. The editor does not write Loopy's `#0001` Shift suffix for these sets (that is known for the APC only; the APC keeps its own Shift layer).

**Make a Shift / Bank set.** Press **⇧ Shift / Bank** (top row of the photo). The side panel lists your sets (**Change / rename**, **Remove**) and **＋ New**. A new set is a short wizard, one thing at a time, with the step count at the top and **Back** / **Cancel**:
1. **Pick the buttons.** Click any number of buttons on the photo (click again to un-pick). A shape you drew in **✎ Edit shapes** works too.
2. **Name them.** Give each button a name, and the set a name.
3. **Shift or Bank.** **Shift**: a click turns it on or off. **Bank**: one of the buttons is always on (needs at least 2 buttons).
4. **Which controls change.** Click a control to add or take it away (Shift-click and a dragged box work too); the panel shows the count. Optionally choose **Only together with** another button of another set (for example a Shift button). Then **Done**.

Sets are independent: any number of sets, any number of buttons, and a control belongs to one set only.

**Use it.** With the **Select** tool, click a button on the photo: it switches its state (and selects it, if it is also a control). With the **Map** tool the click maps the button itself like any control. The photo shows the **name of the state that is on** and lights the active buttons. A button that is only allowed together with another one says "… must be on first" until that one is on; its choice is kept.

**No numbers yet.** A new state starts with **no numbers** for its controls (not the normal set's numbers). Such a control shows "No numbers yet": it does not count as mapped, can't be mapped, gives no warning, and Automap / Remap / Map skip it. Give the numbers by hand (see below) or with the multi editor; then it works like any control.

**Numbers of a set.** Three layers, the last one wins:
1. The controller's plain numbers (the first state, Normal or bank A).
2. The set's **shared offset** (and channel): the quick way, for example "+16 on every pad".
3. An **own message** for one control in one set: type, number and channel. Select the control while the set is shown; the panel **Own message in …** has the same fields as the normal MIDI message. **Apply own message** puts it into the changes. **Back to shared offset** removes it. In a state without shared numbers (the normal case for new sets) the own message is the only number; in an older state with a shared offset, a value that equals the shared one is not stored.

**Several controls at once.** Select several controls while a set is shown. In the multi editor choose **Change: own numbers in the shown set**. Type, channel and first number work as always (counting up or down, order, preview). **Back to shared offset** removes their own messages. The duplicate-number warning counts the own messages too.

**Change, rename, remove.** Select the button on the photo (or open **⇧ Shift / Bank buttons**) and use **Change / rename…** (group name, button names, which controls it switches) or **Remove set…**. **Before** a change that makes mappings stop matching a control (a removed set, a control that is no longer switched, a button that was a mapped control), the panel says how many mappings are affected and in which profile. They are **never deleted**: they stay in the profile and still run in Loopy, but the photo no longer shows them on a control. You confirm with **Apply anyway** or go **Back**. Own messages that go away with a removed state are named there too.

**Save.** Everything here is one pending change per controller, named **Controller Shift / Bank buttons and set numbers** in the Changes list. You can undo it, revert it, and **Apply** it as usual (the **Apply** button of this page counts it, with the other changes made here). Nothing is written before you save. The save dialog lists it under **Applies to all projects**. When you save, the view file is written and the old one is kept as `<name>_view.bak.json`.

**For file editors.** A bank looks like `{"name", "kind": "shift"|"bank", "requires": <button id of another set> (optional), "members": [control ids] (or "ids": "<pattern>"), "keys": [{"id": button id, "label", "numOffset", "ch", "ownOnly": true (optional), "own": {"<control id>": {"type", "number", "channel"}}}]}`. The first key is the plain set and has no `own` / `ownOnly`. A Shift set's first key has no `id` (Normal has no button) and it needs at least one more key. `ownOnly`: the state has only its own numbers (no shared offset). `requires`: the set only changes while that button is on. Files without the new fields work as before; the server checks the new fields when saving.
