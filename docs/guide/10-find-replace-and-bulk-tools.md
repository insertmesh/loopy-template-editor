# 10. Find & replace and bulk tools

Change many actions at once, swap one plugin for another everywhere, and list every controller binding.

[← Guide overview](README.md)

---

## Find & replace a target

Changes the **target** of every action that uses it. Example: every button that mutes the colour "Keys" should now mute "Pads".

Open it with **Find & replace** in the top bar, **Ctrl+H**, or right-click a widget → **Find & replace a target…** (then it looks only at that widget, or at all selected widgets when you right-click one of several).

![Find & replace](../images/bulk/find-replace.png)

1. **Find target:** pick the old target from the list (colours, clips, effects, buses, inputs, pages, widgets…). The text box below shows how it is written in the file; you can also type it there.
2. **Replace with:** pick the new target.
3. **Where:** the **whole project**, or **only the N selected widget(s)** (when you selected widgets first).
4. Tick **include hardware bindings** to change controller mappings that use the same target too.
5. Check the preview list. Each row names the old and the new target in words (hover for the raw IDs).
   - **Show** filters the list: by kind of target (effects, widgets, clips, buses, inputs, MIDI sources, colours, other) and by **page**. **Clear filters** appears when the filters hide every row.
   - **Select all shown** / **Select none shown** tick or untick only the rows you see. The count says how many are ticked, and how many of those the filters hide.
   - Untick the rows you want to keep as they are.
6. Click **Replace N target(s) (as drafts)**.

The changed actions are now **drafts**. To finish: **Apply all drafts (N)** in the top bar, then **Save to project file…**. One **Ctrl+Z** undoes the whole replace.

It changes only the target. Options and timing stay as they are. Global controller profiles are not included (see [Global profiles](08-global-profiles.md)).

## Retire a plugin

Replaces **every instance** of one plugin with another plugin that is **already in this project**. Each slot keeps its ID, so all buttons, sends and controller mappings that point at those slots keep working.

![Retire a plugin](../images/bulk/retire-plugin.png)

1. Click **Retire a plugin…** in the top bar.
2. **1 · Plugin to retire:** pick the old plugin. The list says how many slots it has and how many on-screen actions use it.
3. **2 · Replacement:** pick the new plugin. It must already be in this project with its settings stored in the file.
4. If the replacement exists more than once, **Plugin state from** chooses whose settings are copied.
5. Read the table (which slot becomes what) and the notes. Actions that change a **named parameter** (for example `#74:mix`) are listed: check that the new plugin has a parameter with that name.
6. Click **Stage N plugin swap(s)**. The save window opens; nothing is written before you confirm there.

> If an old slot keeps its plugin settings in a separate file, you must tick **also remove each slot's reference to its state file** before you can stage. The file stays inside the project, unused.

The new plugin isn't in the project yet? Add it first with the [Plugins](09-plugins.md) view, save, then retire the old one.

## Hardware bindings

**Hardware bindings…** lists every controller binding stored in the project: one block per controller profile, with **control**, **action** and **does this now** (the target in plain words).

It is a read-only list. To change targets use **Find & replace a target…** (button at the bottom, or tick **include hardware bindings** above). To remap controls use the [Controllers](07-controllers.md) view.

## Other ways to change many things at once

- **Select several widgets** (Shift+click or drag a box) and edit their actions together: [Actions](04-actions.md#edit-several-widgets-at-once).
- **Copy and paste actions** with smart remapping: [Actions](04-actions.md#copy-and-paste-actions).
- **Add a plugin to many strips** in one step: [Plugins](09-plugins.md#add-an-effect-to-many-strips).
- **Problems tab** bulk fixes such as **Mark all OK** or **Delete all N**: [Actions](04-actions.md#problems-tab).

Next: [Base templates](11-base-templates.md)
