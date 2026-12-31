# 13. Troubleshooting and safety

How the editor protects your files, what it can't do, and what to do when something goes wrong.

[← Guide overview](README.md)

---

## Safety rules

- **Made for Loopy Pro 2.0.5 (build 725).** A project of another Loopy version is checked when you open it. If it is built as expected, it is only ever saved into a new file; if not, it is view only. The file you opened is never changed ([Load and save](02-load-and-save.md#projects-of-another-loopy-version)).
- **Nothing is written until you save.** Every change stays in the browser until **Apply to draft** and a save; an automatic backup keeps it through a reload or crash.
- **Every save is checked.** The editor writes a temporary file, checks it (zip intact, database intact, only the intended things changed, nothing points at a deleted object) and only then replaces your project. If any check fails, your file stays as it was.
- **No silent overwrite.** If the file changed since you loaded it, the save is refused. **Save project** asks "Do you want to overwrite the file…?" first. **Save as new project** never overwrites an existing file.
- **Archive copies:** every **Save project** first copies the current file into `archive\` next to it (`<name>_<date>_<time>`, the 5 newest are kept). **Save new version** moves the old file there. **Save as new project** makes no copy. The plugin library and the controller files are not part of any project: they are written at once or at the save, with `.bak` copies where noted.
- **Audio** is never changed: it is copied byte for byte.
- **Save points** that Loopy keeps inside the file stay exactly as they are, unless you trim them yourself.

## Common problems

| What you see | Why | What to do |
|---|---|---|
| **Save project** is off, the top bar says **saves as a new file** | The project comes from another Loopy version | Use **Save new version** or **Save as new project** |
| The top bar says **view only** | The project comes from another Loopy version and is built differently | Click the file name in the top bar to see what is different. You can look at the project, but not save it |
| A zip **holds 2 Loopy projects** (or more) | The editor can't know which one you mean | Unzip it and open one of them |
| Save stopped, **Reload** offered | The file changed after you loaded it (another program, a sync app, or the iPad) | Click **Reload**. Your pending changes were backed up automatically: click **Restore** when the editor offers them |
| Some items are listed under **NOT written** | The editor left out what it could not write safely (the reason is next to each item); everything else was written | Read the reason, fix the cause if it is yours, and redo that item. If the finished file failed its own check because of one item, only that item is left out |
| "Not a valid project" on the iPad | Opened from a cloud folder before it was downloaded | In the Files app, tap the file once to download it, then open it ([iPad page](12-ipad.md)) |
| A project from the iPad looks like a folder or an empty file | It is a package folder or Files-app zip that Loopy saved | Open it with **Load…** as it is; it saves like any other file ([Load and save](02-load-and-save.md#projects-saved-on-the-ipad)) |
| No save points in Loopy after the editor | Loopy quirk | Make one save point by hand in Loopy; then all kept ones show |
| **Controllers…** shows no controller to pick | Loopy has never seen the controller with this project | Connect the controller, open the project in Loopy, save, bring the file back ([Controllers](07-controllers.md#first-time-no-controller-profile-yet)) |
| A global profile now drives the wrong widget | Global profiles find widgets by position; a page or widget was added or deleted earlier in the order | Check the profile again on the [Global profiles](08-global-profiles.md) page |
| Two controls act at once | Two global profiles (or a global and a project profile) map the same control | Turn one profile off in Loopy while you test |
| Widgets can't be played on the iPad | They overlap | Move them apart; use **Snap to grid (G)** ([Pages and layout](03-pages-and-layout.md)) |

## Things the editor can't do (yet)

- **Audio:** it does not add, copy or record audio. "Copy with clip content" copies clips, not their audio.
- **Grid size:** it shows a page's grid but does not change it.
- **A controller Loopy has never seen in this project:** connect it and open the project in Loopy once, then the editor can make its first profile ([Controllers](07-controllers.md#first-time-no-controller-profile-yet)).
- **New plugins from nothing:** the editor only copies plugin data that Loopy itself wrote. A plugin that is not in the library needs a Loopy export that contains it ([Base templates](11-base-templates.md#refresh-the-plugin-library-from-a-real-export)).
- **Keep clips when deleting a page:** **Delete page** removes the page together with its clips. To keep the clips, delete the page in Loopy.
- **Import a global profile zip:** Loopy can't import a `.zip`; copy the `.lpcontrolprofile` folder instead ([Global profiles](08-global-profiles.md)).

## Things that are not known yet

Some Loopy settings have never been seen in a real export, so the editor shows them but can't promise what Loopy does with them. The Mixer tab lists them under **NOT KNOWN YET [U]** (for example the exact fader range and some built-in filters). Test such changes on the iPad before you rely on them.

## If something looks wrong after a save

1. On the PC: **Load…** the file again and check the change is there.
2. On the iPad: download the file again (an old copy may still be cached), then open it.
3. If the file itself is broken: go back to the archive copy (`archive\` next to the project).

## More technical detail

- [How the editor is built](../architecture.md)
- [The `.lpproj` file format](../file-format/)
