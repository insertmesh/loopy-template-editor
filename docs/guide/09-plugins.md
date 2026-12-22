# 9. Plugins

Add, copy, share, move and remove plugins: effects, AUv3 instruments and MIDI plugins. The editor copies each plugin's real saved state from its library, so the copies work in Loopy.

[← Guide overview](README.md)

---

## Open the Plugins view

Click **🔌 Plugins…** in the top bar. It has two tabs:

- **Chains:** every audio strip with its effects before (pre) and after (post) the fader.
- **Library:** every plugin the editor can add, and where the open project uses it.

**Close (Esc)** closes the view (the first Esc only clears a selection). **↶ Undo** or **Ctrl+Z** undoes the last step. Every change is listed in the **Changes** tab and written when you save.

## Chains

![Chains tab](../images/plugins/chains.webp)

- Each row is a strip: colours, inputs, instruments, buses, main output. The swatch shows its colour (instruments and inputs show the colour they play or record into).
- Each chip is one effect. **⛓N** means one **shared** instance on N strips: on/off and every setting apply on all of them; only the position is per strip.
- Dimmed chips are switched off.
- **MIDI plugins** (for example Scaler 3) are listed at the bottom, with what they drive.

### Change one effect
Click a chip. The panel on the right shows it, with buttons:

![An effect selected](../images/plugins/chip-selected.webp)

- **◀ Earlier / Later ▶** — move it inside its chain.
- **→ post-fader / → pre-fader** — move it to the other chain of the same strip.
- **Make independent here** — turn a shared use into its own copy (only for shared effects).
- **Remove from …** — take it off this strip.

Right-click a chip for the same moves plus quick selections:

![Right-click menu of an effect](../images/plugins/chip-menu.png)

### Change many at once
- **Ctrl+click** adds a chip to the selection, **Shift+click** selects a range.
- Or right-click a chip → **Select all … (any instance)**, **Select this instance everywhere**, **Select all shared instances**, **Select all pre-fader on …**.

With several chips selected, the panel offers **All → pre-fader**, **All → post-fader** and **Remove all**. Each button is one undo step.

## Library

![Library tab](../images/plugins/library.webp)

- Filters: **All**, **🎛 Effects**, **🎹 Instruments**, **🎼 MIDI plugins**, and a search box.
- **Used in this file** shows each instance and the strips it is on.
- A yellow bar warns when the project holds plugins the library doesn't know yet. **Capture from this file** adds them (see [Refresh](#refresh-the-library)).
- **Instruments in this file (copyable)** lists the project's AUv3 instruments. You can copy them even when they are not in the library.
- Select a plugin to change its **maker** (type the name, **Save maker**: it applies to every plugin with that code; empty = back to unknown) and to give it a **friendly name** (**Save name**; empty = the original name). The friendly name shows wherever the editor shows the plugin's name and is never written into the project file.

### Add an effect to one strip
1. Click the effect in the Library.
2. In the panel, choose how:
   - **New instance (default)** — an independent copy, with its own settings.
   - **Copy of an instance** — an independent copy of one that is already in the project (pick it).
   - **Share an instance** — the same instance on one more strip (pick it).
3. Pick the **Strip**, then **pre-fader** or **post-fader**, then the place in the chain (default: at the end).
4. Click **Add**.

![Adding an effect from the library](../images/plugins/library-add.webp)

A copy always starts from the plugin's **saved** state (for example a Loopy preset). Knob moves that were never saved in Loopy are not copied.

### Add an effect to many strips
1. On the **Chains** tab, right-click a strip name → **Select all colours** (or inputs, instruments, buses, every audio strip). Or Ctrl/Shift+click strip names.

   ![Select strips](../images/plugins/strip-menu.png)

2. The panel shows **N strip(s) selected**. Pick the **Plugin**, then:
   - **A new instance on each strip** (independent copies),
   - **ONE new shared instance on all**, or
   - **Share an existing instance**.
3. Choose **pre-fader / post-fader** and **at the start / at the end**.
4. Click **Add to N strip(s)**. Strips that already have it are skipped.

![Several strips selected](../images/plugins/batch-strips.webp)

## Instruments and MIDI plugins

- **AUv3 instrument:** select it (Library or "Instruments in this file"), choose **Plays into colour**, click **Add instrument**. You get a new instrument strip with its own copy of the plugin state.
- **MIDI plugin** (for example Scaler 3): choose what it **Drives** (an instrument or a colour), pick the target, click **Add MIDI plugin**. It can drive an instrument you just added.

> **Effects on a new instrument:** save once first. The new instrument gets its real ID at the save; after that you can add effects to it and save again.

## Copies or shared?

| | Independent copy | Shared instance (⛓N) |
|---|---|---|
| Settings | its own | the same on every strip |
| On / off | per strip | on all strips at once |
| Position (pre/post, order) | per strip | per strip |

## Refresh the library

**⟳ Refresh library…** reads a real Loopy export and adds every plugin or saved state the library doesn't know yet:

![Refresh library panel](../images/plugins/refresh-library.webp)

- **Capture from this file** reads the open project.
- **Pick an export…** reads another `.lpproj`.

It writes only the library files in the editor's `plugins` folder, never a project. Full steps: [Base templates](11-base-templates.md#refresh-the-plugin-library-from-a-real-export).

## Related

- Swap one plugin for another everywhere: [Find & replace, type Plugin](10-find-replace-and-bulk-tools.md#replace-for-plugin).
- Effect buttons in the layout, sends and routing: [Mixer](06-mixer.md).
- Technical notes: [plugin library format](../file-format/plugin-library.md), [presets](../file-format/presets.md).

Next: [Find & replace and bulk tools](10-find-replace-and-bulk-tools.md)
