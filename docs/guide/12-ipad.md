# 12. Getting the file onto the iPad

Move a saved project from the PC to the iPad and open it in Loopy Pro. Then check that everything arrived.

[← Guide overview](README.md)

---

## Copy the file to the iPad

1. Save the project in the editor (see [Load and save](02-load-and-save.md)).
2. Put the `.lpproj` where the iPad can reach it, for example in a cloud folder (Google Drive, iCloud Drive, Dropbox) or with AirDrop.
3. On the iPad, open the **Files** app and go to that folder.

## Download first, then open

1. Tap the file **once** so it downloads. Wait until the cloud icon next to it is gone.
2. Then open the downloaded file with **Loopy Pro**.

> **Why?** Opening a file straight from inside a cloud provider folder, before it is downloaded, can fail with **"Not a valid project"**.

## Save points after the editor

In a file the editor wrote, Loopy shows no save points at first. Make **one save point by hand** in Loopy. After that it lists all the save points the file kept, plus the new one.

## Check the result

After a bigger change, go through this short list. Note each point as **OK** or **different + what you saw**. A screenshot helps.

1. **Opens:** Loopy opens the project with no build or version warning.
2. **Pages and widgets:** every page and widget is there, in the right place, with readable names. Overlapping widgets can't be played: note the page and the widget.
3. **New page with widgets:** a page you made in the editor carries the widgets you placed on it.
4. **Round trip:** a small change saved on the PC is still there after **Load…** on the PC and in the file on the iPad.
5. **Recording:** tap a clip (or REC) once, play into the input, stop, play back. It should record without Loopy asking for an input. If Loopy asks, note which input it offers.
6. **Effect buttons:** effects set to show a button in the layout show it below the layout; hidden ones don't.
7. **Mixer:** main output, the expected buses and the colours are there.
8. **Actions:** a button that should open an effect opens that effect's window.
9. **Controllers:** a control you remapped in the editor does the new thing on the iPad.

## Bringing a file back from the iPad

If you changed the project in Loopy and want to keep editing it on the PC:

1. Loopy saves the project on the iPad as a **package folder**. In the Files app, long-press it → **Compress**. This makes a `.zip`.
2. Copy the zip (or the folder) to a place your PC can see.
3. In the editor, **Load…** the zip. It opens read-only; **Save as .lpproj…** turns it into a normal project file. Details: [Load and save](02-load-and-save.md#projects-saved-on-the-ipad-read-only).

Next: [Troubleshooting and safety](13-troubleshooting.md)
