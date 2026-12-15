# 5. MIDI

See which controller buttons, pads and knobs drive a widget, and remove a mapping. Adding and changing mappings happens in the [Controllers](07-controllers.md) view.

[← Guide overview](README.md)

---

## Before you start

The editor reads the **controller profiles inside the project**. A project without any controller profile gets its first one in the editor, as long as Loopy already knows the controller in this project. How to get there: [Controllers → First time](07-controllers.md#first-time-no-controller-profile-yet).

Loopy's **global** profiles (app-wide, outside the project) are not shown here. They have their own page: [Global profiles](08-global-profiles.md).

## The MIDI tab

1. Click a widget (Setup mode).
2. Open the **MIDI** tab on the right. Its title is **MIDI Mappings**.

![MIDI tab with one mapping of the selected pad](../images/midi/midi-tab.png)

For each selected widget it lists its controller mappings, one row each:
- the **control** (the physical pad, button or knob),
- its gesture (grey here: change it in the Controllers view),
- **✕** to remove the mapping.

Useful switches:
- **Show all on page** lists every widget on the current page, not only the selection.
- One tick box per **controller** filters the list.
- **Controllers…** opens the Controllers view to add or change mappings.

A widget without mappings shows **No MIDI bindings.**

## Remove a mapping

1. Click **✕** on its row. The removal is a **draft**.
2. Move it into the Changes list with **Apply to draft (N)** in the top row.
3. Save with **Save project** (or Save new version / Save as new project). Every other mapping stays exactly as it was.

## Controller map strip

Tick **Controller map** at the bottom of the editor. A strip opens with one box per controller. Each cell names the control in words (for example `note 32 (0x20)`, `note 25 (0x19) · Shift` or `CC 48 (0x30) · turn · VOLUME bank`) and the widget it drives; hover for the gesture. The strip scrolls when it is long.
- **Hover** a control: the widgets it drives on this page light up.
- **Click** a control: the highlight stays (click again to release it).

![Controller map strip: one column per controller](../images/midi/controller-map.webp)

## APC knob layers

**Show APC knob layer:** at the bottom right (**off · VOLUME · PAN · SEND · DEVICE · SHIFT**) highlights the widgets mapped in that layer of an APC Key 25 mk2: one of the four knob banks, or the Shift layer. The mapped widgets get a dashed white frame; everything else is dimmed. It only changes the view, not the file. These buttons are wired for the APC Key 25 mk2 only. How Loopy stores Shift and knob banks for any controller (and how to check yours): [Controllers → Shift layer and knob banks](07-controllers.md#shift-layer-and-knob-banks). When nothing on this page is mapped in that layer, everything is dimmed and a note next to the buttons says so.

![VOLUME layer: the knobs mapped in the VOLUME bank are framed](../images/midi/knob-layer.webp)

## Change many mappings at once

- **Find & replace** with **include hardware bindings** ticked changes a target in actions **and** in controller mappings: [Find & replace](10-find-replace-and-bulk-tools.md#find--replace-a-target).
- **Hardware bindings…** lists every mapping of the project: [Hardware bindings](10-find-replace-and-bulk-tools.md#hardware-bindings).

![Hardware bindings: every mapping, by profile](../images/midi/hardware-bindings.webp)

Next: [Mixer](06-mixer.md)
