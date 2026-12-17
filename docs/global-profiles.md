# Global controller profiles

Loopy Pro has two kinds of controller profiles:
- **project profiles** live inside the `.lpproj` (`Control Profiles/<name>.lpcontrolprofile/…`). The editor edits them through the normal Save-to-project path.
- **global profiles** belong to the app, not to a project. They sit in Loopy Pro's controller-profiles folder.

## Format
A global profile is a **package**: a folder named `<name>.lpcontrolprofile` that holds one file, `<device>.controllerprofile`. That file is an XML plist with Bindings, Device, Device Name and Type.
- **iPad, iCloud Drive and Mac** show the package as one file of type LPCONTROLPROFILE, without the extension. Its size there is the size of the file inside.
- **Windows and Google Drive** show the same item as a plain folder, extension included.
- **Downloading from iCloud** turns the package into a `<name>.lpcontrolprofile.zip`. Inside is one folder holding the device file. The editor reads both the folder and that zip.
- **Loopy takes the profile name from the folder name.** The plist holds no name.
- A global profile names a clip by position too: `Subject` = `<page>:<n>` (both from 0, n = the clip's place in that page's `Scene.tracks` list). `Track Play/Stop` is made as `{"Identifier":"Track Play/Stop","Parameters":{},"Subject":"<page>:<n>","Timing":"Sequential"}` and retargeted by changing only `Subject`; other clip actions (`Track Merge` ...) are shown and kept byte for byte.
- A global profile names widgets by position: `LP<Type>Widget:<page>:<n>` is the n-th widget of that type in the page's widget list. Both numbers start at 0, and pages count in the project's page order. This was checked against a user's exported global profiles: on the APC, A#1 + Shift points to the first button of page 1 and C2 + Shift to the third; on the nanoKONTROL, faders 1–8 point to the eight group faders on page 2, in order. Adding or deleting a page or widget earlier in the order shifts a global profile's targets.
- Triggers work as in project profiles. Shift is `#0001`; encoder banks are `#0002/4/6/8`.

## Editing in the editor
Open **Controllers…**, tick the global profile in **View profiles** and choose it in **Active profile**. You map it like a project profile (Map, Automap, Edit, Remove). New triggers are limited to the forms seen in Loopy's own files (`hw_set.RE_NEW_TRIGGER`). Scene Activate, Undo, Redo, Clock Pause, Group Mute, Group Parameter and Group Mixer Solo can be created in exactly the form found in real files; other actions already in a file are shown read-only and kept unchanged.

Every edit counts at once as a pending change (**Apply to draft** in the top row moves it into the Changes list; the edits apply to all projects, nothing is written yet). A save (Save project, Save new version or Save as new project, all the same) then writes them:
1. Before the project is written, each changed profile is checked (it must be unchanged on disk since the editor read it) and copied into an `archive` folder beside it, with date and time in the name. The copy is verified. If this fails, the whole save is refused and the edits stay pending.
2. The project is written. If that fails, no profile is written and the backups are removed again.
3. Each profile is written to a temporary name, read back, and swapped in **under its own name** (no `_edited` copy). A folder stays a folder, a `.zip` stays a `.zip`. If this fails the profile stays as it was and the result says so.

## Installing on the iPad (tested 2026-12-06)
1. The editor's folder is in Google Drive (for example `TEMPLATES\My APC.lpcontrolprofile`).
2. On the iPad: open **Files → Google Drive → …**. The profile shows there as a folder. Long-press it, then tap **Copy**.
3. Open Loopy Pro's controller-profiles folder (the one that holds your other global profiles), then **Paste**. The profile now looks like the others: one item with no extension.
4. Open Loopy Pro. The profile is listed under its name.
5. If two global profiles map the same controls, both act. Turn one off when you test.

Don't copy a `.zip` into that folder. Loopy doesn't recognise it.
