# 10. Find & replace and bulk tools

Find and change many actions, widgets, names and plugins at once, and list every controller binding.

[← Guide overview](README.md)

---

## Find & replace

Finds things in the project, lets you select the widgets that own them, and changes many of them at once. Example: every button that mutes the colour "Keys" should now mute "Pads".

Open it with **Find & replace** in the **Tools ▾** menu, **Ctrl+H**, or right-click a widget → **Find & replace…** (then it looks only at that widget, or at all selected widgets when you right-click one of several). It is a window on top of the editor.

**Type** at the top, and directly under it **What** (then the filter row, then **Where**):

| Type | What you pick | Hits (one row each) | Replace… |
|---|---|---|---|
| **Targets** | any action target: colours, clips, effects, buses, inputs, pages, widgets… | every action with that target | the new target |
| **Colors** | one Loopy Color | every action that points at it | the new target |
| **Action** | an action kind used in the project (for example Mute) | every action of that kind | none (use **Select ticked**) |
| **Gesture** | a gesture used in the project (for example Press) | every action on that gesture | none (use **Select ticked**) |
| **Widget** | a widget kind: all 9 of the palette (Button, Button grid, Clip slicer, Rotary encoder, Slider (dial), Slider (fader), Stepped dial, Text, XY pad) and the 4 clip kinds (Audio loop, Audio one-shot, MIDI loop, MIDI one-shot), even if the project has none of them | every widget or clip of that kind | swap the widget kind, or swap a clip between loop and one-shot |
| **Names** | a text, with **is exactly / contains / does not contain** | every widget or clip whose name matches | the new text |
| **Plugin** | any plugin of the project, listed under the group titles **Instruments**, **MIDI** and **Effects** | every action that targets one of its slots | the plugin itself, a parameter, or a plugin action (see **Replace for Plugin**) |
| **Controller bindings** | one controller that has bindings in the project (by name) | the bindings of that controller (control, message, target, action) | MIDI channel, number and message kind (see **Controller bindings and MIDI**) |
| **MIDI** | **Any**, one MIDI destination or one controller (source) | every action that sends MIDI and every controller binding that receives it | destination, channel and number (see **Controller bindings and MIDI**) |

**Filters** are always in the same row: **Page**, **Loopy Color**, **Widget kind**, **Name** (is exactly / contains / does not contain, plus a text box). A filter that cannot apply to the chosen type is greyed out and ignored (**Widget** greys **Widget kind**, **Names** greys **Name**, **Colors** greys **Loopy Color**). Name matching never cares about capitals: "Mute" and "mute" are the same everywhere. Filters work on the widget that owns the action. For **Loopy Color**: a clip counts by its own colour, any other widget by the colours its actions point at. Changing a filter updates the list.

**What**: the thing to find. Its first entry is **Any** (not for **Names**): no restriction on that field. Example: **Widget** + **Any** + Name **contains** "fixed" lists every widget and clip with "fixed" in its name on all pages, capitals ignored. **Any** has no Replace; the Replace part says so. **Where**: the **whole project**, or **only the N selected widget(s)**. Click **Find**.

Action rows show **widget name · page · gesture · action in words**. Widget and Names rows show **name · page · kind**. All rows start ticked. Nothing in the list shows object numbers.

- **Show** (Targets, Colors, Action, Gesture) filters the list by kind of target. **Select all shown** / **Select none shown** tick or untick only the rows you see. The count says how many are ticked. Untick the rows you want to leave alone.
- **Select ticked** selects the widgets that own the ticked rows, on every page, and closes the window. Open it again and you see the last search and list, until the project changes.
- **Replace…** opens the replace part. The rows now show old → new. Click **Replace ticked**. Every replace is one **Ctrl+Z**.

### Replace for Targets, Colors and Plugin (point at another plugin)

Pick the **new target** (a named list). **Targets**, **Colors** and **Plugin** search widgets only; controller mappings have their own types, **Controller bindings** and **MIDI**. The changed actions are **drafts**. To finish: **Apply to draft (N)** in the top row, then **Save project**. It changes only the target. Options and timing stay as they are. Global controller profiles are not included (see [Global profiles](08-global-profiles.md)).

### Replace for Widget (swap the widget kind)

Pick the new kind. The widget keeps its place, size, colour and actions. The change is written when you save, as one more line in the Changes list. Only these swaps are offered, because they are the only ones whose settings are known:

- **Slider (fader)** and **Slider (dial)** into each other.
- **Slider (fader)** or **Slider (dial)** into **Rotary encoder**. **A rotary encoder has no name in the file, so the name is not kept.**
- **Rotary encoder** into **Slider (fader)** or **Slider (dial)**. The name starts empty.

**Clips** swap between **Audio loop** and **Audio one-shot**, and between **MIDI loop** and **MIDI one-shot**. Audio into MIDI (or back) is refused. The clip keeps its place, size, colour, name and actions; one Ctrl+Z undoes the swap, and it is written when you save like the other swaps.

Button, Button grid, Stepped dial, XY pad, Clip slicer, Text and the Tutorial (i) cannot be swapped: they have other gestures and other settings that cannot be carried over.

### Replace for Names

Type the **new text**. **is exactly** replaces the whole name. **contains** replaces the part that matched (every place it appears in the name, whatever its capitals); the new text is written exactly as you typed it. **does not contain** has no Replace. Widgets and clips both count. Rotary encoders are left out because they have no name.

### Replace for Plugin

**Plugin** lists every plugin of the project in three groups: **Instruments**, **MIDI** (MIDI plugins) and **Effects**. As soon as Find shows the list, a **Replace:** line with three choices appears above it. Pick one; its details show right below. There is no **Replace…** button for plugins and no second step to open.

- **the plugin itself**: replaces **every instance** of the plugin with another plugin of the **same group** that is **already in this project** (Instruments with Instruments, MIDI with MIDI, Effects with Effects). Each slot keeps its place, so buttons, sends and controller mappings that point at it keep working. The new plugin must have its settings stored in the file. If an old slot keeps its settings in a separate state file, the reference is dropped (the file stays in the project, unused). For Effects there is a second entry, **one shared instance of ...** (see below).
- **a parameter**: the plugin stays. Only the actions, widgets and controller bindings that target the ticked parameter(s) are re-pointed, to a parameter of the same plugin or of another plugin of the same group (for example Reverb "Dry Mix" to Room Reverb "Dry Mix").
- **a plugin action (UI, on/off)**: only the general plugin actions (Toggle UI, Enable / Disable and so on, the ones with no parameter) are re-pointed to another plugin of the same group.

**Parameter table** (for **the plugin itself** and **a parameter**): one line per parameter that is used anywhere (widgets, actions, controller bindings): old parameter, then new parameter. A parameter with the same name on the new plugin is filled in by itself (capitals do not matter). Otherwise pick one of the new plugin's known parameters, or **delete these actions**. With **a parameter** each line also offers **don't replace this one**. There is no "leave as is": a broken target is never kept. **Replace** stays off while a line is undecided. **Cancel** applies nothing. The whole replace is one **Ctrl+Z**.

If the new plugin has no parameters known to the editor (instruments and MIDI plugins never have any; some effects have not been read yet), the lines are tagged **parameter not known yet** and the only choices are **delete these actions** (or Cancel). The tag goes away by itself once the editor knows the plugin's parameters. A plugin whose parameters are known but which has no such parameter is not tagged: you pick another parameter or delete.

**one shared instance of ... (Effects with several instances)**: makes the instances one. Pick the instance that stays (for example **Turnado A**) in **Instance that stays**. The others you leave ticked (for example B and C) are removed: every action, widget and controller binding that pointed at them now points at the one that stays, and they are taken out of every strip's effect list. The remaining instances are lettered again the way Loopy does it: the letters are not stored, they follow the order of the instances, so a **Turnado D** becomes **Turnado B**. Untick an instance to leave it alone. This is not available for Instruments and MIDI plugins (each is its own strip). Going back (making a new, separate copy again) is not part of this yet.

Steps:

1. **Type** Plugin, **What** the plugin, **Find**.
2. Pick one of the three **Replace:** choices and fill in what it shows (new plugin, owner, table lines).
3. Click **Replace**. The changed actions are **drafts** (and plugin swaps are staged): finish with **Apply to draft (N)** in the top row, then **Save project**. For a swap or a merge the save window opens; nothing is written before you confirm there.

The new plugin isn't in the project yet? Add it first with the [Plugins](09-plugins.md) view, save, then swap the old one.

### Widgets selected on several pages

After **Select ticked** the selection stays when you switch pages. Each page button shows a small number: how many selected widgets are on that page. The side panel says **N widgets on M pages**. Widget colour, clip colour group, **Delete**, **Duplicate**, **Revert all** and the **Actions** tab (shared actions, **mixed (N)**, **Add action to all**) work on all selected widgets, on all pages. The Widget tab also sets **Label**, **X**, **Y**, **W**, **H** for all of them ([Pages and layout](03-pages-and-layout.md)), and the Actions tab can **Change kind for all…** and **Move these actions to…** another gesture ([Actions](04-actions.md#edit-several-widgets-at-once)). Moving, resizing and arrow-key nudging only move the selected widgets of the page you are looking at. Click a widget without Shift/Ctrl to select only that one; **Esc** or a click on empty space clears the selection.

## Controller bindings and MIDI

Both types are in the **Type** list of **Find & replace** (**Ctrl+H**, the **Tools** menu, the widget right-click menu). They show their own filters instead of the widget filters, and there is no **Where**.

**Controller bindings.** **What** is one controller (the ones that have bindings in this project, by name). Filters: **Controls** (a tick list of that controller's controls by name; **Shift+click** ticks everything between two clicks; no tick means all controls), **Target (Color, instrument, effect)** (what the binding drives) and **Message kind** (CC, Note, Program Change). **Find** lists the matching bindings with a tick box each: control, where (the controller profile), message, target and action. **Replace** changes, for the ticked bindings: **MIDI channel**, **Number** (**set to** one number, or **move by** a positive or negative offset) and **Message kind**. An empty field stays unchanged. The binding keeps its actions; only the message it listens for changes. Numbers must stay between 0 and 127, and two bindings of one controller profile can never end on the same message: **Replace** stays off and the list says why. Bindings are not swapped between controllers.

**MIDI.** **What** is **Any**, one destination (a MIDI output actions send to) or one source (a controller). The list holds the actions that send MIDI (widgets, and controller bindings with a Send MIDI action) and the controller bindings that receive MIDI. Filters: **Channel**, **Message kind**, **Number**. **Replace** changes the **Destination**, **MIDI channel** and **Number** (set to / move by) of the ticked sending actions. For the receiving bindings only channel and number change (a binding cannot move to another controller). A custom message or a Send MIDI action on a controller binding keeps its channel and number; only the destination changes. MIDI plugins stay in **Plugin**; the mixer MIDI strip stays under **Targets**.

Both are **drafts** like every other replace: **Apply to draft (N)** in the top row, then **Save project**. **Cancel** changes nothing, one **Ctrl+Z** undoes the whole replace, and the **Changes** list names it ("Note 32, channel 1 to channel 2" with the controller, profile and control). Whether the controller then answers on the new message can only be seen on the device.

## Controller mappings

The old **Hardware bindings…** list is gone. To see every controller binding use **Export as CSV…** on the [Controllers](07-controllers.md#export-as-csv) page. To change the channel, number or message kind of many bindings use **Find & replace…** with the type **Controller bindings** ([below](#controller-bindings-and-midi)). To remap controls use the [Controllers](07-controllers.md) view.

## Other ways to change many things at once

- **Select several widgets** (Shift+click or drag a box) and edit their actions together: [Actions](04-actions.md#edit-several-widgets-at-once).
- **Copy and paste actions** with smart remapping: [Actions](04-actions.md#copy-and-paste-actions).
- **Add a plugin to many strips** in one step: [Plugins](09-plugins.md#add-an-effect-to-many-strips).
- **Problems tab** and the **Hints** of a widget: [Actions](04-actions.md#problems-tab). Bulk edits of many widgets at once are in the Find & replace page.

Next: [Base templates](11-base-templates.md)
