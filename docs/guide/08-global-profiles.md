# 8. Global profiles

Edit Loopy's **global** controller profiles (the ones that belong to the app, not to a project) and install the result on the iPad.

[← Guide overview](README.md)

---

## Project profile or global profile?

| | Project profile | Global profile |
|---|---|---|
| Lives | inside the `.lpproj` | in Loopy's controller-profiles folder |
| Works in | this project | every project |
| Edited in | [Controllers](07-controllers.md) | the **View profiles** and **Active profile** lists of the [Controllers view](07-controllers.md#profiles-in-this-view) (photo, count badges, warnings), |
| Saved by | Save project (or Save new version / Save as new project) | the same save: the profile is changed itself, the old one is copied into `archive` first |

## What a global profile file looks like

A global profile is a **folder** named `<name>.lpcontrolprofile` with one file inside.
- On the iPad, iCloud Drive and Mac it shows as **one item** with no extension.
- On Windows and Google Drive it shows as a **folder**.
- Downloaded from iCloud it can arrive as `<name>.lpcontrolprofile.zip`. The editor reads both.
- **Loopy takes the profile's name from the folder name.**

## Get the profile onto the PC

On the iPad, open the **Files** app and find Loopy's controller-profiles folder (the one that holds your global profiles). Copy the profile into a folder your PC can see, ideally next to your project or in its `TEMPLATES` folder.

## In the Controllers view

Open **Controllers…**, pick the controller tab. **View profiles** lists the global profiles for that controller next to your project profiles. You can:
- tick it to see it on the photo with resolved names, missing targets marked **invalid** (the first time, if a profile and its `_edited` copy both exist, only the `_edited` one is ticked; the ticks are kept in this browser);
- choose it in **Active profile** and map it like a project profile: select controls and widgets, Map / Automap / Edit / Remove. A control already mapped in another viewed profile (same message and gesture) asks first: **Keep both**, **Remove from other profile** or **Cancel**. Global mappings are blue on the photo and the page, project mappings green. A control mapped in several viewed profiles shows a count badge, and its side panel lists each mapping with **Remove** and **Move to <edited profile>**;
- use **Open another file…** for a profile that is not in the folders searched: **Browse…** opens a file picker for a `.lpcontrolprofile.zip`, **Folder…** one for a `.lpcontrolprofile` folder. **✕** next to a global profile unloads it from the lists (the file is not touched; open it again to load it). A profile with changes is not unloaded.

The old **Global profiles** page is gone: everything it did is in the Controllers view.

## Add a mapping

Select a control on the photo, then use **Assign** in its side panel (a global profile needs an open project, so it can offer its pages and widgets). Only these control forms can be added, because they are the ones seen in files Loopy wrote: pad / key press, press while **Shift** is held, held, double-tap, a button sending CC, a knob turn, and a knob turn with the **VOLUME / SEND / PAN / DEVICE** bank on. A control that already has a mapping is changed in its row, not added twice.

Scene Activate, Undo, Redo, Clock Pause, Group Mute, Group Parameter and Group Mixer Solo can be created, in the form found in real files. Other actions already in a file are shown read-only and kept unchanged.

**Clips.** A global profile names a clip as `<page>:<n>` (both counted from 0; n is the clip's place in that page's clip list). With a global profile active, click a clip to map a control to it with **Press**: that writes a **Track Play/Stop** action for the clip. Changing the target of such a mapping changes only the clip it names; removing it removes the action. Any other clip action already in a file (for example Track Merge) is shown with the clip's name, read-only, and kept unchanged. A clip can be mapped only if its page and place exist in the open project. Stepped dials still cannot be mapped.

### Why targets can shift
A global profile can't name a widget by its ID. It says "the 3rd button on page 2" (counting from 0 in the file). So **adding or deleting a page, a widget or a clip earlier in the order changes what the profile points at.** After you change pages or widgets, open the global profile again and check it.

## Save: the profile keeps its own name

**Apply to draft** puts the change into the Changes list. At the save (**Save project**, **Save new version** or **Save as new project**, all the same):
1. The editor first copies the current global profile into an **`archive`** folder beside it. The copy has the date and time in its name, and the editor checks it.
2. Then it writes the changed profile **under its own name**. There are no `_edited` copies. A folder stays a folder, a `.zip` stays a `.zip`.
3. The result message names what was written and what was backed up.

Safety:
- The profile is written to a temporary name first and then swapped in, so a failure never leaves a broken or missing profile.
- If the backup fails, or the profile changed on disk after the editor read it, the **whole save is refused** and your changes stay pending.
- If the project save fails, no global profile is written.
- If the profile write fails after the project was saved, the message says so and the profile stays as it was.
- To go back, copy the file from `archive` back over the profile.

## Install on the iPad

1. On the iPad open **Files** and go to the folder with the profile. It shows as a folder.
2. Long-press it → **Copy**.
3. Open Loopy Pro's **controller-profiles folder** (where your other global profiles are) → **Paste**. It now looks like the others: one item, no extension.
4. Open Loopy Pro: the profile is listed under its name.

Good to know:
- **Don't copy a `.zip`** into that folder. Loopy can't import a zip.
- Copy the changed profile, not the archive copy.
- If two global profiles map the same controls, **both act**. Turn one off while you test.

More detail on the file format: [global-profiles.md](../global-profiles.md).

Next: [Plugins](09-plugins.md)
