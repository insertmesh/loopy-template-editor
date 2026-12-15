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
- A global profile names widgets by position: `LP<Type>Widget:<page>:<n>` is the n-th widget of that type in the page's widget list. Both numbers start at 0, and pages count in the project's page order. This was checked against a user's exported global profiles: on the APC, A#1 + Shift points to the first button of page 1 and C2 + Shift to the third; on the nanoKONTROL, faders 1–8 point to the eight group faders on page 2, in order. Adding or deleting a page or widget earlier in the order shifts a global profile's targets.
- Triggers work as in project profiles. Shift is `#0001`; encoder banks are `#0002/4/6/8`.

## Editing in the editor
Open **Controllers → 🌐 Global profiles…** (page `/globals`, opened over the Controllers page; the editor's top row stays visible). It lists the global profiles (folders or `.zip`) next to the open project and in `TEMPLATES`, or you can give a path. You can change a target or widget action, remove a mapping, or add one (**Add a mapping** under the table: control form + note/CC number + channel, then page, widget type, number and widget action). New triggers are limited to the forms seen in Loopy's own files (`hw_set.RE_NEW_TRIGGER`). Actions such as Scene Activate, Undo and Group Mute are shown read-only.

**Keep edited copy** puts the edits into the editor's changes (they apply to all projects; nothing is written yet). **Apply to draft**, then a save (Save project, Save new version or Save as new project) writes them. It never touches the original: it writes a **new package folder** `<new name>.lpcontrolprofile` next to the original. The default name is `<name>_edited`. If that name already exists, nothing is written.

## Installing on the iPad (tested 2026-12-06)
1. The editor's folder is in Google Drive (for example `TEMPLATES\My APC_edited.lpcontrolprofile`).
2. On the iPad: open **Files → Google Drive → …**. The profile shows there as a folder. Long-press it, then tap **Copy**.
3. Open Loopy Pro's controller-profiles folder (the one that holds your other global profiles), then **Paste**. The profile now looks like the others: one item with no extension.
4. Open Loopy Pro. The profile is listed under its new name.
5. If two global profiles map the same controls, both act. Turn one off when you test.

Don't copy a `.zip` into that folder. Loopy doesn't recognise it.
