# 6. Mixer

See and change Loopy's mixer: inputs, colors, buses, main output, faders, effects and sends.

[← Guide overview](README.md)

---

## Open the mixer

Click **🎚 Mixer** (top bar) or press **M**. The mixer fills the screen; the right panel stays. Close it with **✕ Close**, the same button, or **M** again.

![The mixer](../images/mixer/mixer-overview.webp)

The strips are grouped in sections, always in this order: **MIDI · MIDI Plugins · MIDI Colors · AUv3 Instruments · Hardware Inputs · Colors · Buses · Master**. Click a section title to fold it in or out.

Each audio strip has rows: **Sources**, **Pre-fader FX**, **Post-fader FX**, **Destinations**, **Sends**, then **Balance**, **Fader** and **M / S** (mute / solo). Click a row title to fold it.

Good to know:
- **Extended ▾ / Simple ▴** switches to a simple view with only levels, balance, mute and solo, like Loopy.
- **Show empty color channels:** Loopy hides colors without clips; tick this to see them too.
- **Every edit is instant** and listed in the **Changes** tab under 🎚 Mixer. **Ctrl+Z** undoes it. Nothing is written until you save.

## Faders, balance and sends

| Control | Drag | Double-click |
|---|---|---|
| Fader | up / down (hold **Shift** for fine steps) | back to 0 dB (also: right-click the fader, **Reset to 0 dB**; a line marks 0 dB) |
| Balance | left / right (**Shift** = fine) | centre |
| Send dial | up / down (**Shift** = fine) | switches between 0 % and 100 % |

For exact numbers, click the strip name: the **Mixer** tab on the right shows number fields for gain, balance, mute and solo. Gain and volume fields are in dB (-60 or lower = silent, **−∞**; at most +24), each with a slider below it; right-click the slider for **Reset to 0 dB**. Hardware and plugin inputs also have **Input gain** and **Monitor on**; these are saved with the project. (**Mute position = Input** is not saved yet.)

## Effects

![Right-click menu of an effect](../images/mixer/effect-menu.png)

- **Click** an effect to select it. **Double-click** turns it on or off (off effects look crossed out).
- **Drag** it to another strip's Pre-fader FX or Post-fader FX row to move it.
- **Hold Alt while you drop** to use the **same** effect in both places (one shared instance) instead of moving it.
- **Right-click** for: turn on/off, **Show / Hide button in layout**, move up or down, move to pre-/post-fader, **Make independent copy**, **Remove from this strip**, and "Select all…" helpers.

A link mark with a number (🔗N) means one effect is shared by N strips: on/off and every setting apply everywhere. Letters after a name (A, B…) tell instances apart.

**Letters after names.** Like Loopy, the editor shows a letter, **A, B, C…**, after names that belong together: separate copies of the same effect, AUv3 instruments or MIDI plugins made by the same plugin, and hardware inputs that use the same input channels (also when their names differ). One that is alone in its group has no letter. A shared use (one instance on several strips) is one copy, so it shows the same letter everywhere. The letters are the same in the mixer, the Chains view, the action target lists, the plugin parameter lists, Find & replace, the plugin swap windows, the controller mapping targets and the Changes list. In the pickers an effect also shows where it sits: the color, bus, input or main output, pre- or post-fader, and **shared by N** when several strips use it. The letters are only for display: the file and the action targets keep the stored ids. The file itself stores no letter, and the **Name** field shows the name as stored, without it. The editor letters them in the order they were created.

**A swapped plugin** (the **Plugin** list of an effect, or [Find & replace](10-find-replace-and-bulk-tools.md)) is shown under its new name everywhere as soon as it is swapped, before you save. **Ctrl+Z**, or removing its line in the Changes list, brings the old one back.

### Add an effect
Click **＋** at the end of a Pre-fader FX or Post-fader FX row:

![Add effect menu](../images/mixer/add-effect-menu.png)

Type in the **Filter…** box at the top to shorten the list. **Esc** closes it.

- **New built-in effect:** Loopy's own EQ, filters, reverb, dynamics. Items marked **⚠ file name unknown** were never seen in a real Loopy file: test them on the iPad first.
- **New AUv3 effect (seen in this project):** plugins already in the project.
- **Same instance as an existing effect (shared).**

> For AUv3 plugins the **[Plugins](09-plugins.md)** view is the safer way: it copies the plugin's real saved state from the library.

## Sends, destinations, sources

- **＋ in the Sends row:** send this strip to a bus, or **＋ New bus**.
- Right-click a send to rename it, move it to another slot, **Copy send** (or **Copy sends** for several selected), copy/paste the send order of a strip, set the **Send position**, or **🗑 Delete send**.
- **Copy all sends** and **Paste sends** are in the menu of a strip, of a send and of the Sends row. The **Mixer** tab has the same two as buttons, **Copy sends** (the selected sends, or all sends of the selected strip) and **Paste sends**. **Paste sends** (also with several strips selected) adds the copied sends, with level and position, after the ones a strip has. A send to a bus the strip already sends to takes the copied settings and stays where it is. A bus gets no send to itself. Effects stay as they are.
- **Copy effect** is in an effect's menu and in its panel in the **Mixer** tab (**Copy effects** for several selected effects). **Paste effect** is in the menu of an effect or of a strip (also of several), in the **+** and right-click menus of the pre-fader and post-fader effect rows, and as a button in the **Mixer** tab. Each paste makes a new, independent effect with the settings of the copied one, at the end of the row it was copied from, or of the row you paste it into. Nothing is replaced.
- **Send moves** (top bar of the mixer) decides what happens to actions when you reorder sends: **A · actions keep slot number** or **B · actions follow the bus**.
- **＋ in Destinations** picks where a strip plays to (main output, a color, a bus).
- **＋ in Sources** picks what a color records from (an input, or another color to resample).

## Strips

![Right-click menu of a strip](../images/mixer/strip-menu.png)

- **Select:** a click anywhere on a strip selects it, also on its fader, balance, mute, solo or another of its controls, which do their job as well. The mixer does not scroll on a click; a strip you jump to from somewhere else is scrolled into view when it is out of sight.
- **Reorder:** drag a strip name onto another strip in the same section, or use **◀ Move left / Move right ▶**.
- **Right-click a strip name** for: select, rename, move, add a clip (colors), show/hide its button (inputs, instruments), delete, copy/paste send order.
- **Main output** can't be deleted.

### Delete a strip or a send
Right-click → **Delete**. Save removes it from the project, together with its sends, the effects no other strip uses and every link to it.

- When a send is deleted (or the bus it goes to), the later sends of that strip move up one place. Actions on **Send N** are renumbered so they still reach the same bus. One **Ctrl+Z** undoes it all.
- Save refuses: the main output; the last bus, input, MIDI color, MIDI device or on-screen keyboard; and only one of an instrument and a MIDI strip that are the same plugin (delete both).

### Add a strip
**＋ Add ▾** at the top of the mixer:

![Add to the mixer](../images/mixer/add-menu.png)

- **🎤 Hardware input** (named "Input N"): see "New hardware input" below.
- **🎹 AUv3 instrument** — to get a working copy of an instrument, use the [Plugins](09-plugins.md) view instead.
- **🎛️ MIDI** devices and the on-screen keyboard.
- **＋ New color…** and **＋ New bus** (named "Bus N"). A new bus is written when you save: its name, fader, mute and solo are the ones you set, and it appears at the end of the Buses section. Sends you add to it (from a color, an input or another bus) are written in the same save. Effects on a brand-new bus or input are written in the same save.

### Copy strips
Right-click the name of a hardware input, AUv3 instrument, MIDI plugin or bus. With several strips selected, the entries work on all of them.

- **Duplicate…** asks for the number of copies and places them right after the original. A copied bus gets a letter in its name ("Rev B", "Rev C"); a copied hardware input, instrument, MIDI plugin or effect keeps its name, and the letters the editor and Loopy show tell the copies apart.
- **Copy strip** and **Paste strip** do the same in two steps. **Paste strip** is also in **＋ Add ▾**.
- **Paste effects and sends** replaces the effects and sends of the strips you paste on. A send to a bus the strip already sends to stays the same send, so actions on it keep working. If something else uses an effect or send that goes, the editor asks first.

A copy has the same input, colors, level, effects and sends as the original. Its effects are its own; tick **Share effects with the original** if one effect should serve both. Widget actions and controller mappings stay on the original.

### New hardware input
**＋ Add ▾ → 🎤 Hardware input** makes a new audio input. It is written like the inputs that are already in the project (it copies the shape and the input-channel setting of one of them), with the name, level, mute and colors you chose. You can use it as the target of widgets, actions and sends like any other input.

If the new input is silent, tap it on the iPad and choose **Replace**: everything that targets it stays connected.

The save window, the changes list and the input's tooltip show this as a plain information line, not a warning.

## Colors

A color (color group) is one mixer channel for its clips.

### New color
**＋ New color…** in the Mixer tab or in ＋ Add, or **＋ New color and clip…** under the new-clip button all open this window:

![New color window](../images/mixer/new-colour.png)

1. Give the color a real **name** (required), for example "Keys" or "Drums".
2. Keep Loopy's suggested color, or pick one from the palette.
3. Tick **＋ Add a clip of this color on …** if you want a clip right away.
4. Click **Create color**.

### Rename or recolor
Click the color's strip name. In the **Mixer** tab, change the **Name** field and the color.

### Delete a color
Right-click the color strip → **🗑 Delete color…**:

![Delete color window](../images/mixer/delete-colour.png)

- **Delete all its clips too**, or
- **Move its clips to another color** (pick the destination).

**Cancel** writes nothing. **Delete color** stages the delete in your changes; it is written when you save.

> If actions or controller mappings still use the color or its clips, the same window also asks **Replace with…** or **Remove the actions** ([Actions](04-actions.md#deleting-something-that-is-in-use)).

## Select several

**Ctrl+click** or **Shift+click** selects several strips, effects or sends of one kind. Right-click a selected item to edit them together. The menu also has **Delete N strip(s)** or **Delete N send(s)**; for effects **Turn all on**, **Turn all off** and **Remove N from their strips**; for destinations and sources **Remove N link(s)**. A MIDI destination has **Turn off** / **Turn on** in its right-click menu. The **Select all …** items at the end of each right-click menu do the same in one click.

## Show / hide on the iPad pages

Every hardware input, AUv3 instrument, effect and MIDI plugin has an **eye** button (next to M and S on a strip, in front of the name on an effect). Open eye = shown on the iPad pages, crossed eye = hidden; the tooltip says which. A click is one undo step and appears in **Changes** (key `hidden`). The right-click entry shows the same state.

- **Everything new starts hidden**: a new effect, instrument, MIDI plugin or input, also a copy or duplicate. Turn its eye on before the first save if you want it shown. A plugin swap keeps the old item's state.
- **Hide all** (mixer bar) hides every shown item of these four kinds in one undo step, including effects on folded rows. It is greyed out when nothing is shown. Existing items never change by themselves.
- **Visibility** button: the side panel of a hardware input, instrument, effect or MIDI plugin (in the Mixer tab and in the Plugins Chains view) has a **Visibility** button. It says **Shown** or **Hidden** and switches the same state as the eye.
- A row whose file has no `hidden` key is shown as **shown**. Hiding it writes an explicit `hidden: true` and the save checks it by reading it back. What Loopy itself does with a missing key has not been checked.

## Not known yet

Some values have never been checked against Loopy: the exact fader range (shown −60 … +24 dB), the send position numbers, whether new effects need a full plugin state, and what Loopy does with clips of a deleted color. Check such changes on the iPad.

Next: [Controllers](07-controllers.md)
