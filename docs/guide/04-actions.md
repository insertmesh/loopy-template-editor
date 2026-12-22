# 4. Actions

An action is what Loopy does when you touch a widget: play a clip, mute a colour, switch a page, send MIDI… This page shows how to see and change them.

[← Guide overview](README.md)

---

## Open the Actions tab

1. Switch to **✥ Setup** mode.
2. Click a widget.
3. Open the **Actions** tab on the right. (Or right-click the widget → **Edit actions…**, or **Edit actions →** on the Widget tab.)

![Actions tab of a widget without actions](../images/actions/actions-empty.png)

## Gestures and actions

Each widget reacts to **gestures**: Press, Release, Hold, Toggle, Double-Tap, a slider's Value… Each gesture runs a list of **actions**, top to bottom.

- The chips under **Gestures** are the gestures that already have actions. The small number is how many.
- **＋ gesture…** adds a gesture. The list first shows the gestures the Loopy manual names for this widget type. Gestures marked **⚠** are untested for this widget type, or the exact name Loopy writes is not known yet.
- **Remove gesture "…"** deletes the gesture with all its actions.

Typical gestures per widget:

| Widget | Gestures |
|---|---|
| Button, Text | Press, Release, Hold, Toggle, Double-Tap, Long Press, Two-Finger Tap, swipes |
| Slider, dial, rotary encoder | Value, Press, Release, Double-Tap, Two-Finger Tap |
| Stepped dial | Select (one per step), Press, Release, Double-Tap, Two-Finger Tap, Retrigger |
| Button grid, clip slicer | Press, Release, Hold, per cell |
| XY pad | X-Value, Y-Value, Press, Release, Hold |
| Clip | Press, Two-Finger Tap, Long Press, swipes; plus follow actions (Begin Record, Finish Record, Play, Stop…) |

## Add an action

1. Pick a gesture chip, or add one with **＋ gesture…**. A new gesture starts with one action.
2. **＋ Add action** adds another one at the end.
3. In the action card, choose the **action** (first drop-down).
4. Choose the **Target**, then the options.
5. Choose the **Timing**: **With last**, **After last** or **Next trigger**. (The **Timing** slider Loopy shows in the same window, "Immediate" by default, is a separate delay setting that the editor does not change.)

![An action card](../images/actions/action-card.png)

The card buttons: **↑ ↓** move the action (order matters), **⧉** duplicates it, **✕** removes it. **▾** folds the card (see below).

### Targets
The **Target** list shows only what fits the action, for example **Specific clip(s)**, **This clip**, **Specific colour**, **Effect**, **Bus**, **Widget**, **Page**, **Control profile(s)**. Pick the real object from the project in the next field:

![Target: a specific colour](../images/actions/target-colour.png)

- **Specific clip(s)** opens a clip picker (**Choose clips…**) with page tabs, **Select all** and **Select none**.
- **Effect parameter(s)**: type the parameter name or number the way Loopy stores it (for example `mix`).
- A target marked **⚠** is one whose file format the editor doesn't know yet. It asks for an iPad test first.

### Options
- Options with a field are written to the file. Choices are shown in words, sends by their name (**Send → MON A**).
- **Type** or **Action** of an action: every action with a mode shows its mode as words, taken from that action (for example a mute action: toggle, unmute, mute, or follows the button on/off; solo: toggle, solo, unsolo). The **Raw values in the file** rows show the same words. The file still gets the same number as before. A mode with no known words stays a number.
- **Action** of a mute action: **Toggle mute**, **Unmute**, **Mute**, or **Mute on/off** (follows the button; offered only for the gestures Toggle and Long Press, and marked with a warning sign if an action has it with another gesture, because Loopy ticks none of its three options then). Solo, play, record and on/off actions: toggle, the one, the other, or **follows the button**. A choice marked **(likely)** has not been seen in a real project for that kind of action yet: test it on the iPad.
- A field called **… (code)** or **… (number)** holds a number whose meaning is not known.
- **Only on the iPad:** lists settings Loopy has but the editor can't read yet. What the file holds stays as it is. If you really need one, look under **Raw values in the file** at the bottom of the card.
- Don't guess values you don't understand. Leave them as Loopy wrote them.

### Warning signs
- **⚠ Not in your file yet** — the action comes from the manual only. Test it on the iPad.
- **⚠ Not seen with this gesture on this widget type** — allowed, but never seen in a real file.
- **· untested here** after an action name in the list — same meaning.
- **⚠ Part of this target was deleted from the project** — pick a new target.

## Collapse actions, and what a collapsed action says

The **▾** at the left of an action card folds it to one line (**▸** unfolds it). Under the gesture's title, **Collapse all** and **Expand all** do it for the whole group. This is only what you see: it is no change, it is not in the Changes list and **Ctrl+Z** does not touch it.

A folded action tells you what it does without opening it: **what it does · target type target name(s) · the value that matters**, with the timing symbol in front (O = with last, ↩ = after last, → = next trigger). For example:

| Folded line | Means |
|---|---|
| `Mute · Bus MON A` | mute the bus MON A (also **Unmute**, **Toggle mute**, or **Mute on/off** = follows the button; the CSV names the direction too) |
| `Set Send → Audience · Colour ■ Pads · = 1 · ramp 4 beats` | set the colour Pads' send to Audience to 1 (■ = the colour's swatch) |
| `Adjust Send → MON A · Source Mic` | the control's own value sets that send |
| `On/off · Effect ParametricEq on Pads` | the effect ParametricEq on the strip Pads, follows the button |
| `Select Controller Profile · 01-Clips, 04-Drums` | switch to a control profile (the first), and switch off the others |
| `Send MIDI Message · MIDI Keyboard · CC 20 = 64 · ch 16` | MIDI message, decoded |
| `Play/Stop · Clips Pads (🎤), Keys (🎤) +3` | several targets: the first two, then **+N** |
| `Record · ⚠ missing clip #3807` | the target was deleted from the project (shown in orange) |

A long line is cut with **…**; hover it for the whole text. A plugin parameter that shows as "parameter 9" has no name in the Loopy file.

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

Each button is **one** **Ctrl+Z** step. Copies are independent of the originals, so changing one never changes the other. In an empty group only **Paste all** is available. The old **Delete all actions** button under the group is gone: **Remove all** does it per gesture, and the multi-widget view keeps **Delete all actions on these N**.

## Draft → Apply to draft → Save

Action edits first sit in a **✎ Draft** for that widget (purple bar at the top). From there they follow the same sequence as every other edit:

1. **Apply** (in that bar) or **Apply to draft (N)** in the top row puts the draft into the **Changes** list. **Discard draft** drops it.
2. **Save project**, **Save new version** or **Save as new project** writes it.

Drafts that are still open when you save are applied by the save, and the save window lists them as "not applied yet".

## Copy and paste actions

Copying only actions is in the right-click menu (Ctrl+C / Ctrl+V copy whole widgets, see [Pages and layout](03-pages-and-layout.md#copy-and-paste-whole-widgets)).

1. Right-click one widget → **Copy all actions**, or **Copy only "…"** for one gesture.
2. Select one or more other widgets, right-click → **Paste actions from "…"** and choose:
   - **Add to existing actions**
   - **Replace the same gestures**
   - **Replace all actions**

![Paste menu](../images/actions/paste-menu.png)

**Smart paste:** if the copied actions point at things that belong to the source (its colour, bus or input), and you paste onto a widget that belongs elsewhere, a window offers to **remap** them to the new home. It can also create a missing effect or send. **Paste without remapping** keeps the targets as copied.

Pasted actions are drafts: apply them. Gestures the target widget doesn't have are skipped. One **Ctrl+Z** undoes the whole paste.

## Edit several widgets at once

Select several widgets (Shift+click or drag a box). The Actions tab then shows **N widgets selected** with:
- one **Gesture** picker for all of them,
- every action with its target and options; a field that differs shows **mixed (N)** and **— keep each —**,
- **＋ Add action to all N**, **Delete all actions on these N**, **Find & replace in these N…**, **Apply drafts → these N**.
- **Change kind for all…** on each shared action: every widget that has it gets the new kind (for example Mute → Mute/Unmute Bus). The list is the same as the single-widget action list. **Timing** is kept; the **target** is kept when the new kind can take it, otherwise it becomes the new kind's default; options the new kind does not have (and direction codes such as "Type", which mean something else in another kind) are dropped. The toast and the **Changes** list say what was kept and dropped, by name.
- **Move these actions to…** (under **Gesture**): moves every action of the chosen gesture to another gesture on all selected widgets (for example Press → Long Press). If a widget already has actions on the other gesture, the moved ones go after them. A widget that cannot have the other gesture is left alone; the list says **valid on N of M**. Cell gestures of a button grid (**Press · cell 1**) are not moved this way.

Both are drafts, work on widgets of all pages, and are one **Ctrl+Z** step each.

## Export all actions (CSV)

**Export actions (CSV)…** in the **Tools ▾** menu of the top bar writes every action of the open project file into a CSV file next to the project file (one row per action: page, widget, kind, gesture, action, target, timing). Same style as the controller export. It reads the saved file: edits that are not saved yet are not in it, and the message says so.

## Delete all actions

**Remove all** in a group empties that gesture; **Delete all actions on these N** (several widgets selected, or right-click → Delete all actions) empties every gesture of them. Both are drafts: apply to make them final, or **Ctrl+Z** to undo.

## Problems tab

The **Problems** tab lists only what is wrong in the file and what the editor can fix. Its count (the tab title, for example **Problems (3)**) counts only these:

![Problems tab](../images/actions/problems-tab.png)

| Kind | Meaning |
|---|---|
| ghost | an action points at something that was deleted |
| wrong target / label error | only for projects with the author's own notes |

Each problem has quick fixes (for example **Delete widget**, **Turn feedback on**). **Mark OK** hides a problem you accept; **💬 Park as comment** keeps a note. Marks and comments are editor notes, never written into the project. The tick boxes at the top switch the dots on the page on and off.

### Hints

These five are hints, not problems. They are not listed in the Problems tab and not counted in it:

| Hint | Meaning |
|---|---|
| no action | touching it does nothing |
| no on/off state | a mute/solo button can't show whether it is on |
| duplicate (same page) | same name and same actions twice on one page |
| same name (same page) | same name, different actions |
| copy on other pages | the same control on another page (often fine in a template) |

A hint is a flag on the page like a problem. Its tick box below the page starts **unticked** at every start of the editor (nothing about it is remembered); tick it to see the dots. Select a flagged widget: its sidebar has a **Hints (N)** section next to **Problems (N)** with the same quick fixes (**Add action… →**, **Make it a Toggle**, **Mark OK**, **Delete widget** and so on). The tooltip of a dot says **Problems:** or **Hints:** in front of the kinds.

**🧹 Leftover trigger IDs** lists actions of widgets that no longer exist. Tick **Remove them when you save** to clean them up at the next save. The save removes exactly the on-screen control profile bindings whose trigger ID is a number that is no object in the file, and nothing else. It tells you how many IDs and bindings it removed (in the **Notes** of the save window, before and after). An ID that some object in the file still points at could mean something else: it stays, and an amber warning names it.

Next: [MIDI](05-midi.md)
