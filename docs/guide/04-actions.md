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
5. Choose the **Timing**: **Sequential**, **Simultaneous** or **Next Trigger**.

![An action card](../images/actions/action-card.png)

The card buttons: **↑ ↓** move the action (order matters), **⧉** duplicates it, **✕** removes it.

### Targets
The **Target** list shows only what fits the action, for example **Specific clip(s)**, **This clip**, **Specific colour**, **Effect**, **Bus**, **Widget**, **Page**, **Control profile(s)**. Pick the real object from the project in the next field:

![Target: a specific colour](../images/actions/target-colour.png)

- **Specific clip(s)** opens a clip picker (**Choose clips…**) with page tabs, **Select all** and **Select none**.
- **Effect parameter(s)**: type the parameter name or number the way Loopy stores it (for example `mix`).
- A target marked **⚠** is one whose file format the editor doesn't know yet. It asks for an iPad test first.

### Options
- Options with a normal field are written to the file.
- Options with a **🔒** are shown but not written (their place in the file is unclear). If you really need one, edit it under **Raw values in the file** at the bottom of the card.
- Don't guess values you don't understand. Leave them as Loopy wrote them.

### Warning signs
- **⚠ Not in your file yet** — the action comes from the manual only. Test it on the iPad.
- **⚠ Not seen with this gesture on this widget type** — allowed, but never seen in a real file.
- **· untested here** after an action name in the list — same meaning.
- **⚠ Part of this target was deleted from the project** — pick a new target.

## Draft → Apply → Save

Action edits go through one extra step:

1. Every change is first a **✎ Draft** for that widget (purple bar at the top).
2. **Apply** makes it active in the editor. **Discard draft** drops it.
3. **Save to project file…** writes it.

Only applied actions are written. If drafts are left, the save window warns you and offers **Apply all drafts first**. The top bar also has **Apply all drafts (N)**.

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
- **＋ Add action to all N**, **Delete all actions on these N**, **Find & replace a target in these N…**, **Apply drafts → these N**.

## Delete all actions

**Delete all actions** (one widget) or **Delete all actions on these N** (several) empties them as a draft. Apply to make it final, or **Ctrl+Z** to undo.

## Problems tab

The **Problems** tab lists widgets that probably need a look, with a coloured dot on the page for each kind:

![Problems tab](../images/actions/problems-tab.png)

| Kind | Meaning |
|---|---|
| ghost | an action points at something that was deleted |
| no action | touching it does nothing |
| no on/off state | a mute/solo button can't show whether it is on |
| duplicate (same page) | same name and same actions twice on one page |
| same name (same page) | same name, different actions |
| copy on other pages | the same control on another page (often fine in a template) |
| wrong target / label error | only for projects with the author's own notes |

Each problem has quick fixes (for example **Add action… →**, **Delete widget**, **Turn feedback on**, **Make it a Toggle**). **Mark OK** hides a problem you accept; **💬 Park as comment** keeps a note. Marks and comments are editor notes, never written into the project. The tick boxes at the top switch the dots on and off.

**🧹 Leftover trigger IDs** lists actions of widgets that no longer exist. Tick **Remove them at Push** to clean them up at the next save.

Next: [MIDI](05-midi.md)
