# Changelog
All notable changes to this project. Newest first.
Format: Keep a Changelog (keepachangelog.com). Versions: vX.YY, pushes between versions: vX.YY.nnn.

## [Unreleased]

## [v0.22] - 2026-12-31

### Added
- With several widgets selected, "＋ gesture…" adds a gesture to all of them at once.
- Pending changes are also backed up in a file on the PC, so they come back after the browser's storage was emptied, in another browser or on another port. Older states can be restored with "Restore auto-backup". A failed backup write is shown and never blocks editing or saving.
- Mixer: "Input gain" for hardware inputs and instruments.
- Mixer: copy one send, several sends or all sends of a strip and paste them onto one or several strips. "Copy all sends" and "Paste sends" are also in the menu of a send and of the Sends row, and the Mixer tab has "Copy sends" and "Paste sends" buttons.
- A "Selection type" button in the top bar switches between "Select" and "Marquee select", so that a selection box can also start on a widget.
- Every dB field has a slider below the number box, with a line at 0 dB; right-click the slider for "Reset to 0 dB".
- Mixer: a line marks 0 dB on the faders, and right-click on a fader offers "Reset to 0 dB".
- Problems tab: "on/off" actions on a gesture without on and off are listed.

### Changed
- Projects of other Loopy Pro versions that are built as expected can be overwritten with "Save project"; the old file goes to the archive folder first, as for Loopy Pro 2.0.5.
- All volume and gain fields are in dB from -60 to +24. -60 or lower is silent and shown as −∞; -inf can be typed. The fader now goes up to +24 dB.
- Balance in actions is shown as L100 … C … R100.
- "Mute on/off", "Solo on/off" and the other "on/off" choices are offered only for the gestures Toggle and Press/Release.
- The gesture "Hold" is now called "Press/Release", as in Loopy Pro. The project file is not changed by this.
- Copies of buses get a letter instead of a number. Copies of hardware inputs, instruments, MIDI plugins and effects keep their name.
- Hardware inputs show the letter Loopy Pro adds when several use the same input channels. Instruments and MIDI plugins are lettered when they use the same plugin, also when their names differ.
- "Find & replace" is no longer repeated in the Tools menu; it stays in the top bar.
- Mixer: a click on a fader, balance, mute, solo or another control of a strip also selects the strip.
- Mixer: selecting a strip no longer scrolls it to the middle. The mixer scrolls only to show a strip that is out of sight.
- The loop / one-shot icon of clips is smaller and sits in the lower left corner.
- A change that cannot be written no longer stops the save. Everything else is saved, and the change is named and stays in Changes.
- A change that no longer fits a file that changed in the meantime stays listed in Changes.

### Fixed
- A second tab or a reload no longer makes an open page impossible to save. A page is only refused when the file really changed.
- After an update of the editor, a server that is still running keeps working with the version it started with.
- Actions aimed at something new that was deleted again are handled like actions aimed at something deleted from the file.
- Mixer: the colour's volume and the clips gain are saved.
- Mixer: a renamed AUv3 instrument or MIDI plugin is saved.
- Mixer: monitoring that was switched on for a hardware input is also on in Loopy Pro.

## [v0.20] - 2026-12-31

### Added
- Mixer: duplicate, copy and paste whole strips (hardware inputs, AUv3 instruments, MIDI plugins, buses) with their effects and sends, also for several selected strips. Effects are own copies or shared with the original.
- Mixer: "Paste effects and sends" puts the effects and sends of a copied strip onto strips that already exist.
- Copy and Paste for a single action. Paste puts it right below the action you click.
- Copy color and Paste color in the right-click menu, also for several selected widgets and clips.
- Projects of other Loopy Pro versions (not only 2.0.5) open. The editor checks how the project is built. If it is as expected, you can edit it and save it into a new file; the file you opened is never changed or moved. If something is different, the project is view only.
- A click on the file name in the top bar shows what the check found in such a project. New things the editor does not know are listed and stay in the file exactly as they are.
- Problems tab with "Fix all" for ghost actions, widgets without an action and mute or solo buttons that never light up, plus "Only on this page".
- "Find & replace" button in the top bar.
- Find & replace: change one option of many actions at once, or replace the action itself. What gets lost is named in the list.
- Find & replace: every widget, clip and gesture kind can become every other kind. A clip that becomes a widget loses its recording. When a clip becomes a widget or the other way round, actions and controller mappings aimed at it are removed; the save window lists these changes.
- Find & replace: an instrument, MIDI plugin or effect can be replaced with one from the plugin library. The strip keeps its settings, and an effect keeps its place and its button on the page.
- Find & replace: actions that use a plugin can be moved to another plugin, which is added where it is missing.
- Find & replace: point controller bindings at a new target.
- Find & replace, type MIDI: all MIDI destinations and sources.
- Clips show an icon for loop or one-shot. MIDI clips have a dashed border, audio clips a solid one. The sidebar and the tooltip name the kind of clip.
- A zip with the project in one folder opens whatever the folder is called.

### Changed
- Find & replace is redesigned: Type says what is found, **What** goes deeper step by step (for example Action, Parameter, Option, Value), **Where** holds the filters, and **Replace with** is one list of the same kind as the last step. All Types except controller bindings and MIDI share one result list with Found, Where, Now and New.
- Several selected widgets offer the same choices as one widget: every profile, target and option, with "mixed" where the values differ.
- Deleting something that actions still use asks first.
- Save now really deletes buses, inputs, AUv3 instruments, MIDI strips and sends; actions on "Send N" move up with their bus.
- Refused with a reason: deleting the main output, the last bus, input, MIDI color, MIDI device or on-screen keyboard, and one half of an instrument plus MIDI strip pair.
- Every color, input, instrument, MIDI source and bus is offered as a target. Send MIDI targets are picked from the same grouped list everywhere.
- Colors without a name show a color word, for example "Light green". Buses and play groups without a name are shown as "Bus without name" and "Play group without name".
- The action Type that follows the button is named after the action, for example Mute on/off or Solo on/off.
- The widget with the circled "i" is called **Info** everywhere.
- "Color" instead of "Colour" in the target lists.
- Warnings on actions and gestures appear only for spellings never seen in a Loopy file.
- Clicking a removed controller mapping in Changes selects the control.
- A zip with several projects in it is refused with a message that says so.
- The page title is "Loopy Pro Template Editor".

### Fixed
- Deleting an object no longer removes actions and controller mappings that only share its number, for example an action that presses cell 3 of a grid or dial.
- Copying a clip together with a button that presses a cell no longer changes which cell is pressed.
- Moving a strip is saved correctly when the stored mixer order was incomplete or missing.
- Effects on a brand-new input, bus or instrument are written in the same save.
- The first bus, the first hardware input and a built-in effect of a new kind can be created.
- An AUv3 instrument that Loopy stored without output settings can be copied and saved.
- Something new in the mixer that can't be saved is always named in the save window.
- Deleting a color also deletes its MIDI part and its resample row. A color can also be deleted in a project whose mixer order was never stored.
- Something without a name that is turned into a clip stays without a name.
- A name search no longer finds clips and widgets without a name.
- A MIDI destination without a color shows "MIDI color" instead of "(deleted object)". MIDI destinations that are a MIDI device show its name.
- Actions aimed at a deleted input with the number 1 are listed in Problems.
- The tooltip of a widget names the cell an action presses.
- Changing an effect for several widgets keeps the parameter.
- A swapped plugin shows everywhere at once.
- Leftover triggers are removed on every save.
- Long Find & replace lists stay quick.

## [v0.19] - 2026-12-22

### Added
- Find & replace offers "Any" in What, so you can search all kinds at once.
- Find & replace types for controller bindings and MIDI.
- When replacing a plugin, you can point an unknown parameter at another known one.

### Changed
- The editor shows names instead of internal object numbers everywhere.
- New Find & replace window with targets, colours, filters and a hit list across all pages.
- In Find & replace, What sits directly under Type.
- The Find & replace Plugin type lists instruments, MIDI plugins and effects under group titles.
- Warnings about unknown plugin parameters are tagged and disappear once the parameters are known.
- Problems lists only issues the editor can fix in the file. Other checks became hints that start unticked.
- Clicking an entry in Changes jumps to that item and keeps the panel open.
- Action Type values show names (for example Mute: toggle, unmute, mute) instead of numbers.

## [v0.18] - 2026-12-21

### Added
- Deleting a page warns when global profiles point to it.

### Changed
- New Switch Control Profile actions and page links switch off all other project profiles.

## [v0.17] - 2026-12-20

### Added
- Visibility setting for inputs, instruments, effects and MIDI plugins, also for several at once.

### Changed
- Clicking another page or Changes from the Controllers, Plugins or Mixer page switches to it directly.
- Clearer MIDI value warnings. The wrong "applies to all projects" note is gone.
- Widgets, Controller, Plugins and Mixer are main page buttons in the top row, with Load and Recent back in it.

### Fixed
- No false wrong-target warning when hovering colour group clips.
- The arrows in MIDI value boxes change the value on a single click.
- No false duplicate-message warnings after changing channel or note/CC of several controls.
- Changing several controls counts each control once in Apply to draft.
- Global profile mappings move with a control when its MIDI channel or value changes.

## [v0.16] - 2026-12-20

### Added
- Cancel draft button.
- Stepped dial options: perform actions on change, apply on release, title size.
- Export all actions of a project as a CSV spreadsheet.
- Copy letters are shown for instruments and MIDI plugins too.

### Changed
- Changes on the Controllers page go straight into the draft.

### Fixed
- Changing the MIDI channel of several controls keeps their mappings.
- Cancel draft undoes the draft's changes.
- The Actions Sheet button exports the actions.

## [v0.15] - 2026-12-20

### Added
- Give plugins a friendly name and correct a wrong maker.
- Move pages up or down from the right-click menu.

### Changed
- Clearer warning for placeholder inputs. Replacing an input keeps everything that targets it.
- Choose the displayed controller from a dropdown.
- Top bar tools are grouped.
- Reusing a Shift or secondary button fills in its name.

### Fixed
- The Device button on the APC photo no longer switches page.
- A button that becomes a Shift button loses its old mapping.
- Only one secondary button can be active at a time.

### Removed
- Obsolete bottom row with the APC knob layer and Controller map checkbox.

## [v0.14] - 2026-12-16

### Added
- Edit a control's MIDI note or CC value and channel directly on the Controllers page.
- Add your own Shift and bank buttons to any controller.
- Browse button for loading global profiles.
- Shift mappings can be removed from any controller profile.
- Open a global profile from any folder in the Controllers view.

### Changed
- Mappings of global profiles are shown in blue.
- Reworked Controllers top row with a controller dropdown and global profile loading.
- Global profiles are part of the Controllers page instead of a hidden link.

## [v0.11] - 2026-12-16

### Added
- Create new buses in the mixer.
- Create hardware inputs as placeholders to replace on the iPad.
- Leftover trigger entries are removed on save.

### Changed
- The editor opens in Setup. Play is replaced by a view-only iPad preview.

### Fixed
- Widgets also listed on a hidden page can be deleted.

### Removed
- Old unused pages and their leftover mappings can be cleaned up.

## Earlier changes without a recorded version - up to 2026-12-20

### Added
- Copy and paste for controller shapes (Ctrl+C / Ctrl+V and right-click menu).
- Plugin library tab to add plugins freely.
- Collapse all / Expand all for actions, with a short summary and timing symbol per collapsed action.
- Number pads in the order you select them.
- Copy all, Paste all, Duplicate all and Remove all for action groups.
- Delete any controller shape with the Delete key.
- Delete a controller shape from its right-click menu.
- Change controller mappings and profiles in the editor.
- Change action order and start timing (with last, after last, next trigger).

### Changed
- Widgets can no longer be moved into overlaps while editing.
- Controller profile New / Rename / Copy / Delete are visible buttons.
- Collapsed actions show what they affect, for example the bus or colour name.
- Done in shape editing adds the shape to the drafts. The extra Keep changes button is gone.
- Global profiles are listed next to project profiles and can be shown as an overlay.

### Fixed
- New controller shapes stay saved after leaving and reopening the controller.
- The plugin library no longer lists copies of library plugins as missing.
- Deleting and re-adding controls no longer causes a false overlap warning on save.
- After saving, old changes are no longer sent a second time.
- A stopped save keeps your pending edits, with an automatic backup in the browser.
- Plugins that are used in the project are no longer shown as unused.
- The DrumComputer MIDI plugin can be added to the library.
- A deleted shape goes straight to Changes.
- Sends show their real names in collapsed actions.
- Mute actions made by the editor use the correct mute options.
- Switch profile actions target project profiles correctly.
