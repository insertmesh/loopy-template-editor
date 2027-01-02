# 4. Actions

An action is what Loopy does when you touch a widget: play a clip, mute a color, switch a page, send MIDI… This page shows how to see and change them.

[← Guide overview](README.md)

---

## Open the Actions tab

1. Switch to **✥ Setup** mode.
2. Click a widget.
3. Open the **Actions** tab on the right. (Or right-click the widget → **Edit actions…**, or **Edit actions →** on the Widget tab.)

![Actions tab of a widget without actions](../images/actions/actions-empty.png)

## Gestures and actions

Each widget reacts to **gestures**: Press, Release, Press/Release, Toggle, Double Tap, a slider's Value… Each gesture runs a list of **actions**, top to bottom.

- The chips under **Gestures** are the gestures that already have actions. The small number is how many.
- **＋ gesture…** adds a gesture. The list first shows the gestures the Loopy manual names for this widget type.
- **Remove gesture "…"** deletes the gesture with all its actions.

Typical gestures per widget:

| Widget | Gestures |
|---|---|
| Button, Text | Press, Release, Press/Release, Toggle, Double Tap, Long Press, Two-Finger Tap, swipes |
| Slider, dial, rotary encoder | Value, Press, Release, Double Tap, Two-Finger Tap |
| Stepped dial | Select (one per step), Press, Release, Double Tap, Two-Finger Tap, Retrigger |
| Button grid, clip slicer | Press, Release, Press/Release, per cell |
| XY pad | X-Value, Y-Value, Press, Release, Press/Release |
| Clip | Press, Two-Finger Tap, Long Press, swipes; plus follow actions (Begin Record, Finish Record, Play, Stop…) |

## Add an action

1. Pick a gesture chip, or add one with **＋ gesture…**. A new gesture starts with one action, which opens unfolded.
2. **＋ Add action** adds another one at the end.
3. In the action card, choose the **action** (first drop-down).
4. Choose the **Target**, then the options.
5. Choose the **Timing**: **With last**, **After last** or **Next trigger**. (The **Timing** slider Loopy shows in the same window, "Immediate" by default, is a separate delay setting that the editor does not change.)

![An action card](../images/actions/action-card.png)

The card buttons: **↑ ↓** move the action (order matters), **⧉** duplicates it, **✕** removes it. **▾** folds the card (see below).

### Targets
The **Target** list shows only what fits the action, for example **Specific clip(s)**, **This clip**, **Specific color**, **Effect**, **Bus**, **Widget**, **Page**, **Control profile(s)**. Pick the real object from the project in the next field:

![Target: a specific color](../images/actions/target-colour.png)

- **Specific clip(s)** opens a clip picker (**Choose clips…**) with page tabs, **Select all** and **Select none**.
- **MIDI target** (Send MIDI): the same grouped list as **MIDI** in [Find & replace](10-find-replace-and-bulk-tools.md#controller-mappings-and-midi) (MIDI Colors, MIDI plugins, Instruments, Ports, Controllers). Entries with no output are greyed with the reason.
- **Plugins** (effects and instruments): type in the box to search the list. Entries are sorted under **Bus**, **Input**, **Color** and **Multiple places** and show the plugin's letter and where it sits.
- **Parameter**: every parameter of the plugin that is in the project file, named ones first, then the others by number. If you change the target, the parameter stays only if the new plugin has it.
- A target that shows **Not built yet** can't be set in the editor.

### Options
- Options with a field are written to the file. Choices are shown in words, sends by their name (**Send → MON A**).
- **Type** or **Action** of an action: every action with a mode shows its mode as words, taken from that action (for example a mute action: toggle, unmute, mute, or Mute on/off; solo: toggle, solo, unsolo). The file still gets the same number as before. A mode with no known words stays a number.
- **Action** of a mute action: **Toggle mute**, **Unmute**, **Mute**, or **Mute on/off** (like every other on/off choice below, offered only for the gestures Toggle and Press/Release; an action that already has it with another gesture keeps it, is marked with a warning sign and is listed in the Problems tab). Solo, play, record and on/off actions: toggle, the one, the other, or the on/off of that action (**Solo on/off**, **Play/stop**, **Record on/off**, **On/off**).
- A field called **… (code)** or **… (number)** holds a number whose meaning is not known.
- **Only on the iPad:** lists settings Loopy has but the editor can't read yet. What the file holds stays as it is. If you really need one, look under **Raw values in the file** at the bottom of the card. That line is there only when a stored value has no name in the fields above, and lists only those values.
- Don't guess values you don't understand. Leave them as Loopy wrote them.

### Warning signs
- **⚠ Part of this target was deleted from the project** — pick a new target.

## Collapse actions, and what a collapsed action says

Every action card starts folded to one line. The **▸** at its left unfolds it (**▾** folds it again); with several widgets selected the shared cards work the same way, and "mixed" in the line means the widgets differ. An action you add with **＋ Add action** or **＋ gesture…** opens unfolded, and a card you unfold stays so while the page is open. Duplicated and pasted actions start folded. Under the gesture's title, **Collapse all** and **Expand all** do it for the whole group. This is only what you see: it is no change, it is not in the Changes list and **Ctrl+Z** does not touch it.

A folded action tells you what it does without opening it: **what it does, target, value**, with the timing symbol in front (O = with last, ↩ = after last, → = next trigger). Hover it to see where a plugin sits. For example:

| Folded line | Means |
|---|---|
| `Mute MON A` | mute the bus MON A (also **Unmute**, **Toggle mute**, or **Mute on/off**; the CSV names the direction too) |
| `Assign Pads Send Audience to 1, over 4 beats` | set the color Pads' send to Audience to 1 within 4 beats |
| `Assign Turnado A: Dry/Wet to 0, over 2 beats` | set the parameter Dry/Wet of the plugin Turnado A |
| `Adjust Mic Send MON A` | the control's own value sets that send |
| `On/off ParametricEq A` | switch the effect on or off |
| `Select Controller Profile 01-Clips` | switch to this control profile, and switch off the ones ticked under **Switch off** |
| `Send CC 20 = 64 to MIDI Keyboard` | MIDI message, decoded; the channel is in the tooltip |
| `Play/Stop Pads (🎤), Keys (🎤) +3` | several targets: the first two, then **+N** |
| `Record ⚠ missing clip` | the target was deleted from the project (shown in orange) |

A long line is cut with **…**; hover it for the whole text. A plugin parameter that shows as "parameter 9" has no known name yet.

## Switch control profile

The action **Select Controller Profile** (Loopy's own name: Switch Control Profile) has two fields:

- **Switch to**: a dropdown with one project profile. This is the profile that turns on.
- **Switch off**: a dropdown with a tick box for every project profile, and **Select all / Select none**. The profile you switch to is in the list as **stays on** and cannot be ticked. A name that is in the action but not in the project is shown as **not in project**.

Changing one field never changes the other. The file's own list holds the profiles of the set with the target in it; the editor writes it that way (ticked profiles plus the target, sorted by name). An action that had no list keeps none until you tick something. The other settings of the action are not touched. Renaming or deleting a profile (Controllers page) still updates both fields.

## Buttons for a whole group

Under **… → runs these actions**, next to Collapse all / Expand all:

| Button | What it does |
|---|---|
| **Copy all** | copies every action of this group, with all settings (the same clipboard as the right-click copy; the grey 📋 chip shows it) |
| **Paste all** | adds the copied actions at the end of this group, also on another widget, another gesture or another page. Off, with the reason in its tooltip, when nothing is copied or the copy holds several gestures and none is this one. The smart-paste window (remap) opens when it applies |
| **Duplicate all** | adds a copy of every action below the group, in the same order |
| **Remove all** | empties the group. The gesture stays (**Remove gesture** removes that too) |

Each button is **one** **Ctrl+Z** step. Copies are independent of the originals, so changing one never changes the other. In an empty group only **Paste all** is available.

Right-click a gesture (with several widgets: the **Gesture** list) for **Copy all**, **Paste all**, **Duplicate all**, **Remove all** and **Remove gesture**. With several widgets, **Copy all** works when they all have the same actions on that gesture.

## Volume, gain and balance values

Volume and gain values are in dB, from -60 to +24. -60 or lower is silent and shown as **−∞** (you can type `-inf`); a higher value than 24 becomes 24. A **Change by** value is a plain step in dB. Every dB field has a slider below it with a line at 0 dB; right-click the slider for **Reset to 0 dB**. Balance is shown as **L100 … C … R100** (type `L40`, `C` or `R40`).

## Draft → Apply to draft → Save

Action edits first sit in a **✎ Draft** for that widget (purple bar at the top). From there they follow the same sequence as every other edit:

1. **Apply to draft** (in that bar) or **Apply to draft (N)** in the top row puts the draft into the **Changes** list. **Discard draft** drops it.
2. **Save project**, **Save new version** or **Save as new project** writes it.

Drafts that are still open when you save are applied by the save, and the save window lists them as "not applied yet".

## Copy and paste actions

Copying all actions of a widget is in the right-click menu and, for one widget, in the Actions tab (**Copy all actions**; Ctrl+C / Ctrl+V copy whole widgets, see [Pages and layout](03-pages-and-layout.md#copy-and-paste-whole-widgets)). A widget without actions also has a **Paste "…" (add)** button in the Actions tab.

1. Right-click one widget → **Copy all actions**, or **Copy only "…"** for one gesture.
2. Select one or more other widgets, right-click → **Paste actions from "…"** (several widgets: also the buttons in the Actions tab) and choose:
   - **Add to existing actions**
   - **Replace the same gestures**
   - **Replace all actions**

![Paste menu](../images/actions/paste-menu.png)

**Smart paste:** if the copied actions point at things that belong to the source (its color, bus or input), and you paste onto a widget that belongs elsewhere, a window offers to **remap** them to the new home. It can also create a missing effect or send. **Paste without remapping** keeps the targets as copied.

Pasted actions are drafts: apply them. Gestures the target widget doesn't have are skipped. One **Ctrl+Z** undoes the whole paste.

## Edit several widgets at once

Select several widgets (Shift+click or drag a box). The Actions tab then shows **N widgets selected** with:
- one **Gesture** picker for all of them,
- **＋ gesture…** next to it: adds the chosen gesture, with its default action, to every selected widget that can have it and does not have it yet; a gesture that fits only some of them says **valid on N of M**,
- every action with its target and options; a field that differs shows **mixed (N)** and **— keep each —**,
- **＋ Add action to all N**, **Remove all actions on these N**, **Find & replace in these N…**, **Apply to draft (N)**.
- **Change kind for all…** on each shared action: every widget that has it gets the new kind (for example Mute → Mute/Unmute Bus). The list is the same as the single-widget action list. **Timing** is kept; the **target** is kept when the new kind can take it, otherwise it becomes the new kind's default; options the new kind does not have (and direction codes such as "Type", which mean something else in another kind) are dropped. The toast and the **Changes** list say what was kept and dropped, by name.
- **Move these actions to…** (under **Gesture**): moves every action of the chosen gesture to another gesture on all selected widgets (for example Press → Long Press). If a widget already has actions on the other gesture, the moved ones go after them. A widget that cannot have the other gesture is left alone; the list says **valid on N of M**. Cell gestures of a button grid (**Press · cell 1**) are not moved this way.

Both are drafts, work on widgets of all pages, and are one **Ctrl+Z** step each.

## Export all actions (CSV)

**Export actions (CSV)…** in the **Tools ▾** menu of the top bar writes every action of the open project file into a CSV file next to the project file (one row per action: page, widget, kind, gesture, action, target, timing). Same style as the controller export. It reads the saved file: edits that are not saved yet are not in it, and the message says so.

## Remove all actions

**Remove all** in a group empties that gesture; **Remove all actions** (one widget), **Remove all actions on these N** (several widgets selected), or right-click → Remove all actions, empties every gesture of them. Both are drafts: apply to make them final, or **Ctrl+Z** to undo.

## Problems tab

The **Problems** tab lists four kinds of entries. Only **ghost** is a problem: its count is the number in the tab title, for example **Problems (3)**. The others sit under **Worth a look** and are not counted anywhere.

![Problems tab](../images/actions/problems-tab.png)

| Kind | Meaning | Fix all… offers |
|---|---|---|
| ghost | an action points at something that was deleted | **Replace with…** or **Remove** |
| no action (Worth a look) | touching the widget does nothing | **Delete these widgets** |
| no on/off state (Worth a look) | a mute/solo button cannot show whether it is on | **Turn feedback on** or **Make it a Toggle** |
| no on/off gesture (Worth a look) | an "on/off" action (**Mute on/off**, **Solo on/off**…) sits on a gesture other than Toggle or Press/Release | nothing: change the action or the gesture yourself |

Each kind is a block that folds open and shut, with its count, one line on what it means, a **dots** box and, except for no on/off gesture, **Fix all…**.

- The **dots** box switches that kind's dots on the page. It never changes the list. The boxes are remembered; at first, ghost is on and the others are off.
- **Only on this page** (top of the tab) lists only the entries of the page you are looking at, and follows when you change pages. The count in the tab title stays the whole project's.
- Selecting a flagged widget shows the same entries with quick fixes in its sidebar. **💬 Park as comment** keeps a note (an editor note, never written into the project).

### Fix all…

One popup for all three kinds. It lists every row with a tick box (all ticked) and shows **old → new** before anything changes. **Apply** makes drafts in one step, so one **Ctrl+Z** takes all of it back; closing the popup changes nothing.

- Ghosts are grouped by deleted object (**Deleted object 1, 2, …**; their names are no longer in the file). Each group has its own **Fix all…**.
- **Replace with…** picks a new target from this project (one deleted object at a time). If the actions adjust parameters, there is one line per old parameter to match to a parameter of the new target; equal names are filled in. While one is unmatched, **Apply** stays off and says why.
- **Remove** removes the actions; the widgets stay. In a list of targets only the deleted one is taken out.

### Deleting something that is in use

Deleting a clip, widget, page, color, strip, effect, send or controller profile that actions or controller mappings still use opens one question first, with the counts: **Replace with…**, **Remove the actions** or **Cancel** (both choices work like in Fix all). A list of targets only loses the deleted one. The delete and what happens to its actions are one **Ctrl+Z**. Nothing in use: it is deleted at once. Windows that ask something anyway (delete a color, delete a page) include this question. An effect or instrument used by several strips counts as deleted when its last place goes. Global profiles are never rewritten.

Save deletes strips and sends from the project ([Mixer](06-mixer.md#delete-a-strip-or-a-send)). Where it can't, the window says so with the reason, and those actions stay as they are in the file.

### Leftover triggers

Actions of widgets that no longer exist stay behind in the on-screen control profile. Every save removes them (the **Notes** of the save window say how many). They are not listed and on their own do not count as a change: a save with nothing else leaves the file as it is. One that something in the file still points at stays. Ghosts that were in the file before are never removed by a save. A save that deletes something does not leave new ones: it removes those targets and says so in the result window.

Next: [MIDI](05-midi.md)
