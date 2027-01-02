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
- on a second line, its gesture and the controller profile (to change them, use the Controllers view),
- **✕** to remove the mapping.

Useful switches:
- **Show all on page** lists every widget on the current page, not only the selection.
- One **controller** dropdown (the controllers that are loaded) chooses which controller's mappings show; **All controllers** shows every one. A controller that only appears in a mapping stays in the list.
- **Controllers…** opens the Controllers view to add or change mappings.

A widget without mappings shows **No mappings.**

## Remove a mapping

1. Click **✕** on its row. The removal is a **draft**.
2. Move it into the Changes list with **Apply to draft (N)** in the top row.
3. Save with **Save project** (or Save new version / Save as new project). Every other mapping stays exactly as it was.

## Change many mappings at once

- **Find & replace** with the type **Controller mappings** changes the MIDI channel, number or message kind of many controller mappings; the type **MIDI** changes the destination, channel or number of many Send MIDI actions: [Find & replace](10-find-replace-and-bulk-tools.md#controller-mappings-and-midi).
- **Export mappings (CSV)…** on the [Controllers](07-controllers.md#export-as-csv) page lists every mapping of the project and the global profiles in one spreadsheet file.

Next: [Mixer](06-mixer.md)
