# 10. Find & replace and bulk tools

Find and change many actions, widgets, names and plugins at once, and list every controller mapping.

[← Guide overview](README.md)

---

## Find & replace

Finds things in the project, lets you select the widgets that own them, and changes many of them at once. Example: every button that mutes the Color "Keys" should now mute "Pads".

Open it with **Find & replace** in the top bar, **Ctrl+H**, or right-click a widget → **Find & replace…** (then it looks only at that widget, or at all selected widgets when you right-click one of several). It is a window on top of the editor.

The window has three parts:

1. **Type** and **What**: the thing you look for.
2. **Where**: filters that say where to look.
3. **Replace with**: one list of the same kind of thing.

Pick the **Type** and the list appears right away. **What** goes deeper step by step. Stop where you want: **the step you picked last is what gets replaced**.

| Type | One row | What | Replace with |
|---|---|---|---|
| **Widget / clip** | one widget or clip | **Kind**, then **Name** | another kind; a new name once **Name** is picked |
| **Plugin** | one copy of a plugin; a shared copy is one row that names all its strips | **Plugin** | another plugin |
| **Target** | one action, found by what it points at | **Kind** (Color group, Send, Bus, Effect, Clip, …), **Name**, **Parameter** | another target, send or parameter |
| **Action** | one action, found by what it does | **Action**, **Parameter**, **Option**, **Value** | another action, parameter or value |
| **Gesture** | one gesture of one widget, with its actions | **Gesture** | another gesture |
| **Controller mappings** | one mapping of one controller | a controller | see **Controller mappings and MIDI** |
| **MIDI** | one action or mapping that sends or receives MIDI | a MIDI destination or source | see **Controller mappings and MIDI** |

A name step is **is exactly** (a list), **contains** or **does not contain** (a text box). A widget, target, plugin or parameter name starts on **contains**, an action or gesture on **is exactly**. Capitals never matter. A **Send** is one strip sending to one bus. It is named by the bus, never by its slot number.

### Where

Only the filters that fit the **Type** are shown: **Widget page**, **Widget Color**, **Widget name**, **Widget kind**, **Target kind**, **Target name**, **Target Color**, **Target strip**, **Parameter**, **Target page**, **Target clip kind**, **Action**, **Gesture**, **Sits on**, **Pre / post fader**. **whole project** or **only the N selected widget(s)** says where to look (not for **Plugin**, **Controller bindings** and **MIDI**). **Find** searches again and ticks every row.

### The result list

The line above the list says what was found. All rows start ticked.

- **Select all shown** / **Select none shown** tick or untick the rows you see.
- **Select ticked** selects the widgets that own the ticked rows, on every page, and closes the window (not for **Plugin**). Open it again and you see the last search, until the project changes.
- **Replace…** opens **Replace with** and adds the column **New**, with a line that says what becomes what. A row that would not change says why. With no row ticked, **Replace…** is greyed out (not for **Controller mappings** and **MIDI**, where you can choose the new values first). **Replace ticked** changes only the ticked rows, and one **Ctrl+Z** undoes it.

One replacement is used for everything you ticked. Changed actions are **drafts**: **Apply to draft (N)** puts them in the Changes list, **Save project** writes them.

### Widgets and clips

Every kind can become every other kind, clips too. The widget keeps its place, size and actions; each action stays on its gesture.

- A clip that becomes a widget loses its recording. The window shows how many.
- When a widget becomes a clip, or a clip a widget, actions of other widgets and controller mappings that point at it are removed.
- A widget that becomes a clip joins the Color group closest to its color.
- A rotary encoder and a clip slicer have no name.

**New name**: pick **Kind** and **Name** first. With **contains**, only the matched part is replaced; otherwise the whole name.

### Plugins

**Plugin**: tick copies of one plugin and pick the new one. **Project** lists plugins of the same group that are in the project, **Library** lists plugins from the plugin library. Each copy keeps its place in its strip. A **Library** instrument or MIDI plugin keeps the strip with its routing, effects and actions; only the plugin and its stored settings change.

**one shared instance of …** (effects with several copies): pick the **Instance that stays**. The other ticked copies are removed and everything that pointed at them points at the one that stays.

**Target**, kind **Effect**: each action goes to the new effect on its own strip. Effects that are not in the project are listed under **Library**. Where the effect is missing on a strip, tick **Add it to …?**. If a strip has two copies, pick one by its letter.

A parameter with the same name is filled in by itself. Otherwise pick one, or delete those actions. A parameter the editor does not know is tagged **parameter not known yet**.

### Gestures

Pick the new gesture. If a widget already has actions there, choose for all ticked rows: **Replace them**, **Add after them** or **Leave these widgets**.

### Common searches

**One send becomes another**

1. **Type** Target, **Kind** Send, **Name** `MON A`.
2. **Replace…**, pick the other bus under **Replace with**, **Send**, then **Replace ticked**.

**One strip's sends move to another strip**

1. **Type** Target, **Kind** Send, **Target strip** `Drums`.
2. **Replace…**, pick `Vox` under **Replace with**, **Target strip**, then **Replace ticked**. Each action then uses the send of `Vox` to the same bus.

The new strip is of the same kind: color to color, bus to bus, input or instrument to input or instrument. Pick in both lists to change the strip and the bus at once. An action stays as it is if the new strip has no send to that bus, or if it reaches the send through a clip.

**Long Press becomes Press**

1. **Type** Gesture, **Gesture** Long Press.
2. **Replace…**, **Replace with** Press.
3. Choose what happens to actions that are on Press already, then **Replace ticked**.

**Color Mute to Mixer Solo on buttons with a certain name**

1. **Type** Action, **Action** Color Mute.
2. **Widget name** is exactly `M`.
3. **Replace…**, **Replace with** Mixer Solo, then **Replace ticked**.

**Every Press on widgets whose name contains a word**

1. **Type** Gesture, **Gesture** Press.
2. **Widget name** contains `Drum`.
3. **Select ticked** to work on those widgets.

### Widgets selected on several pages

After **Select ticked** the selection stays when you switch pages. Each page button shows a small number: how many selected widgets are on that page. The side panel says **N widgets on M pages**. Widget color, clip color group, **Delete**, **Duplicate**, **Revert all** and the **Actions** tab (shared actions, **mixed (N)**, **Add action to all**) work on all selected widgets, on all pages. The Widget tab also sets **Label**, **X**, **Y**, **W**, **H** for all of them ([Pages and layout](03-pages-and-layout.md)), and the Actions tab can **Change kind for all…** and **Move these actions to…** another gesture ([Actions](04-actions.md#edit-several-widgets-at-once)). Moving, resizing and arrow-key nudging only move the selected widgets of the page you are looking at. Click a widget without Shift/Ctrl to select only that one; **Esc** or a click on empty space clears the selection.

## Controller mappings and MIDI

Both types are in the **Type** list of **Find & replace** (**Ctrl+H**, the widget right-click menu). They show their own filters instead of the widget filters and always search the whole project.

**Controller mappings.** **What** is one controller (the ones that have mappings in this project, by name). Filters: **Target strip**, **Target name**, **Profile** (**Any** or one controller profile), **Controls** (a tick list of that controller's controls by name; **Shift+click** ticks everything between two clicks; no tick means all controls), **Target (Color, instrument, effect)** (what the binding drives) and **Message kind** (CC, Note, Program Change). **Find** lists the matching bindings with a tick box each: control, where (the controller profile), message, target and action. A binding with several actions has one row per action. **Replace** changes, for the ticked bindings: **New target**, **MIDI channel**, **Number** (**set to** one number, or **move by** a positive or negative offset) and **Message kind**. An empty field stays unchanged. The binding keeps its actions. Channel, number and kind belong to the whole binding, so tick all its rows.

**New target** changes what the ticked mappings drive, for example from one Loopy Color to another. Only targets that fit the actions are offered; parameters are matched in a table, once per old parameter. Rows that cannot change are greyed with the reason. Bindings of global profiles are listed too (marked **global**); only **Trigger Widget** (another widget) and clip **Play/Stop** (another clip) can get a new target there, because the editor cannot write other changes into a global profile. Change those in Loopy. Numbers must stay between 0 and 127, and two bindings of one controller profile can never end on the same message: **Replace** stays off and the list says why. Bindings are not swapped between controllers.

**MIDI.** **What** is **Any** or one destination or source of the project, grouped as **MIDI Colors**, **MIDI plugins**, **Instruments**, **Ports** and **Controllers**. The number behind a name is its hit count; a name with 0 is in the project but no action or binding uses it. An instrument that is also a MIDI plugin is listed once, under **Instruments**. A source finds the controller bindings that listen to it, a destination the actions that send to it. In **Destination** (under **Replace…**), inputs are greyed: the file holds no output to send to (controllers, input ports, the on-screen keyboard). A plugin or MIDI Color added in the draft can be picked there after **Save project**. The list holds the actions that send MIDI (widgets, and controller bindings with a Send MIDI action) and the controller bindings that receive MIDI. Filters: **Channel**, **Message kind**, **Number**. **Replace** changes the **Destination**, **MIDI channel** and **Number** (set to / move by) of the ticked sending actions. For the receiving bindings only channel and number change (a binding cannot move to another controller). A custom message or a Send MIDI action on a controller mapping keeps its channel and number; only the destination changes. Replacing a plugin itself stays in **Plugin**; the mixer MIDI strip stays under **Target**.

Both are **drafts** like every other replace: **Apply to draft (N)** in the top row, then **Save project**. **Cancel** changes nothing, one **Ctrl+Z** undoes the whole replace, and the **Changes** list names it ("Note 32, channel 1 to channel 2" with the controller, profile and control). Whether the controller then answers on the new message can only be seen on the device.

## Controller mappings

To see every controller mapping use **Export mappings (CSV)…** on the [Controllers](07-controllers.md#export-as-csv) page. To change the channel, number or message kind of many mappings use **Find & replace…** with the type **Controller mappings** ([above](#controller-mappings-and-midi)). To remap controls use the [Controllers](07-controllers.md) view.

## Other ways to change many things at once

- **Select several widgets** (Shift+click or drag a box) and edit their actions together: [Actions](04-actions.md#edit-several-widgets-at-once).
- **Copy and paste actions** with smart remapping: [Actions](04-actions.md#copy-and-paste-actions).
- **Add a plugin to many strips** in one step: [Plugins](09-plugins.md#add-an-effect-to-many-strips).
- **Problems tab** (**Fix all…**) and the quick fixes of a widget: [Actions](04-actions.md#problems-tab). Bulk edits of many widgets at once are in the Find & replace page.

Next: [Base templates](11-base-templates.md)
