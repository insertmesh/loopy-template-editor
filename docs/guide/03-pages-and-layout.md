# 3. Pages and layout

Move and resize widgets, add new pages, clips and widgets. Everything you do here is a draft until you save (see [Load and save](02-load-and-save.md)).

[← Guide overview](README.md)

---

## Setup and iPad preview

The editor opens in **Setup**: the page is open for editing. The switch in the top bar has two parts: **✥ Setup** and **▭ iPad preview**.

![Setup / iPad preview switch in the top bar](../images/layout/mode-switch.png)

**iPad preview** is a read-only view of the current page as Loopy shows it on an iPad. The iPad screen (4:3) is drawn with its zones as plain grey areas: the top toolbar, the page icons on the right, and the plugin rows with the bottom toolbar. In that last zone, every hardware input, instrument, effect and MIDI plugin that is shown (not hidden) gets one small box with its name; with none shown the zone only carries its label. The page sits inside it with the normal widget drawing.

- The preview works like Loopy's own screen: it takes the box around **all** widgets and clips of the page (text widgets and widgets with negative positions count too), ignores empty rows and columns outside that box, scales it evenly to fit the free area and centres it. A page with nothing on it shows an empty screen.
- You can switch pages in the preview. You cannot edit, drag, snap or use the clip and widget strip there: switch back to **Setup** for that (right-click a widget → **Edit in Setup mode** does it for you). Edits that are not applied yet and edits that are applied are both shown.
- It is only a view. It does not change the project and adds no layout rule.
- The note under the screen says it: **Approximate: 4:3 iPad with the plugin rows visible**. The measurements come from 7 iPad screenshots and are accurate to about 1 %. How exactly your iPad shows a page can differ a little (for example when the plugin rows are hidden): compare with the page on the iPad.

On a screen narrower than about 2500 px the top bar uses two rows. The save buttons are then at the start of the second row:

![The top bar on a 1920 px screen](../images/layout/top-bar.png)

In Setup the screen has four parts:

![The editor in Setup mode with one widget selected](../images/layout/setup-selected.webp)

- **Left strip:** clips and widgets you can add.
- **Middle:** the page, like Loopy's own setup mode. The grey lines are the page grid.
- **Right panel:** details of what you selected (tabs Widget, Actions, MIDI, Mixer, Problems, Changes).
- **Right edge:** the page column (one round button per page).

## Select widgets

- **Click** a widget to select it. The right panel shows its name, color, position and size.
- **Shift+click** or **Ctrl+click** adds more widgets to the selection.
- **Drag a box** on empty space to select everything inside it.
- **Selection type** (top bar, next to Redo) switches between **Select** and **Marquee select**. With **Marquee select** on, a drag draws the box also when it starts on a widget or on a resize corner, so nothing moves; a click without a drag still selects. Shift and Ctrl work as usual.

## Move and resize

- **Drag** a widget to move it. It snaps to steps of 0.25 grid units. Hold **Alt** to move it freely.
- **Drag the white corner** (bottom right of the selection) to resize. Hold **Shift** to keep the proportions; round clips stay round.
- **Arrow keys** nudge the selection.
- **Several widgets:** drag the white corner of the dashed box to resize them as one group. The box snaps to 0.25 (**Alt** = free) and everything inside scales evenly.
- **Exact numbers:** type them into **X**, **Y**, **W**, **H** in the Widget tab. They are in grid units.
- **Snap to grid (G)** moves every edge of the selection to the nearest 0.25.

The label above the selection (for example `x 2 · y 1.25 · 0.5 × 1`) shows the position and size while you work.

### Stepped dial
With one stepped dial selected, the Widget tab shows the heading **Stepped dial settings** directly under the label, with its three settings (the values in the file, or the defaults for a new dial): **Perform actions on change**, **Apply on release** and **Title size**. Changing them is an edit like any other (Apply to draft, then save).

### Several widgets
With several widgets selected (also on different pages), the Widget tab sets one value for all of them: **Label** (**Clip name** for clips), **X**, **Y**, **W**, **H**, the widget **color** and, for clips, the **color group**. A field where they differ shows **mixed (N)**, with N the number of different values; type a value to set it on all of them. A field that only some of them have (a rotary encoder has no name in the file, a clip has a color group instead of a widget color) says **applies to N of M** and changes only those. **Copy color** and **Paste color** (also in the right-click menu) carry one color to other widgets and clips; **Copy color** is greyed while the selected ones differ. Each change is one **Ctrl+Z** step.

### About the grid
When nothing is selected, the Widget tab names the page and its grid, for example `grid 5 × 3 units`. The editor shows the page grid; it does not change it.

## Copy, paste, duplicate, delete, undo

| Do this | Shortcut |
|---|---|
| Copy the selection (whole widgets) | **Ctrl+C** |
| Paste it on the open page | **Ctrl+V** |
| Duplicate the selection (same page) | **Ctrl+D** |
| Delete the selection | **Del** |
| Undo / redo | **Ctrl+Z** / **Ctrl+Y** |

Right-click a widget for the same commands (**Copy widget(s)**, **Paste widget(s)**), plus the commands that copy and paste **only actions** (see [Actions](04-actions.md#copy-and-paste-actions)). Right-click on empty space → **Paste N widget(s) here** pastes at that spot.

### Copy and paste whole widgets
- **Ctrl+C** copies the selected widgets: look, size, options, labels and **all their actions**. A clip keeps its **color group**.
- **Controller mappings are not copied** (APC / nano buttons stay on the original widget).
- Open any page of the same file and press **Ctrl+V**. The copies keep their layout and land at the nearest free spot. If the block fits nowhere on that page, nothing is pasted and the editor says so.
- An action that points at another widget or clip **inside the copied selection** points at the copy after pasting. Targets outside the selection stay as they are.
- Pasted widgets are edits like any other: **Apply to draft** puts them in the Changes list, and they are written by the next save. Unapplied drafts of the source are not copied.
- Clips are pasted empty (no audio). One **Ctrl+Z** undoes the whole paste.

![Right-click menu of a widget](../images/layout/widget-menu.png)

## Add a widget

Two ways:

1. **Left strip:** click an entry to add it to the current page at the first free spot. Right-click an entry to choose a variant first.
2. **Right-click on empty space** on the page → **Add widget**. The widget goes exactly where you clicked.

| Left strip | Right-click menu |
|---|---|
| ![Clips and widgets strip](../images/layout/palette.png) | ![Add widget menu](../images/layout/canvas-menu.png) |

The left strip is only there in Setup mode. New widgets get their real Loopy ID when you save.

## Pages

The page column sits on the right edge. Each round button is one page. Under the pages are two buttons: **＋** (new page) and the dashed **◯＋** (new clip).

![Page column](../images/layout/page-column.png)

### Make a new page
- **Click ＋** to add a page in the current mode (the tooltip says which).
- **Right-click ＋** to choose:
  - **Blank page**
  - **Duplicate this page** (all its widgets)
  - **Copy with clip content** (also copies the clips; the audio itself is not copied)

![New page menu](../images/layout/new-page-menu.png)

### Rename, duplicate or delete a page
Right-click a page button:

![Page menu](../images/layout/page-menu.png)

- **Rename…** asks for the new name.
- **Duplicate this page** makes a copy of it.
- **Move up** / **Move down** change the order of the page buttons (greyed at the ends). It works for saved and new pages, shows as **Page order** in the Changes list and one **Ctrl+Z** undoes it. The save reorders only the page list of the project. Global controller profiles name widgets by page *position*, so after a move check them on the Controllers page (the Changes entry names the ones that are affected).
- **＋ New clip on this page** adds a clip there.
- **🗑 Delete page…** deletes the page (see below).

### Delete a page
1. Right-click the page button → **🗑 Delete page…**.
2. The window names the page and counts its widgets and clips:

   ![Delete page confirmation](../images/layout/delete-page.png)

3. Click **Delete the page** (or **Delete the page and its N clip(s)** when it holds clips). **Cancel** writes nothing.

If the file has clips that sit on no page (left-overs Loopy doesn't show anywhere), the window also offers **Also remove the N clip(s) that sit on no page**. Tick it to clean them out in the same save. If one of them is still used somewhere, the save is refused and nothing is written.

What goes with the page:
- its widgets, with their touch actions, controller mappings and attached text labels;
- its clips (they are also taken out of their colors in the mixer);
- controller-profile mappings that switch to this page.

Until you save, the page stays in the page column, dimmed with a red ✕, and a red note sits on the page. To keep it after all: click **✕** on its line in the **Changes** tab, press **Ctrl+Z**, or right-click the page button → **Keep this page**.

The editor refuses to delete:
- **the last page** (a Loopy project needs at least one page);
- **a page with new items that are not saved yet** (delete them first, or save first);
- **a page you added in this session** (save it first, or press Ctrl+Z).

> **Keep the clips but lose the page?** Delete the page in Loopy instead.

## Clips and colors

In Loopy every clip belongs to a **color** (a color group in the mixer).

- **Click ◯＋** to add a clip in the current color.
- **Right-click ◯＋** to choose the color, or **＋ New color and clip…** to make a new color and a clip in it at the same time.

![New clip menu](../images/layout/clip-menu.png)

A new clip does not start recording by itself. More about colors (new, rename, delete) is in [Mixer](06-mixer.md).

## Check your changes, then save

Every change waits in the **Changes** tab until you save. Each line has a **✕** button to undo just that change. Click a line to jump to that widget, clip or control (see [Load and save](02-load-and-save.md#jumping-to-a-change)).

![Changes tab with a moved widget and a new page](../images/layout/changes-tab.png)

When you are happy, click **Apply to draft** and then **Save project** in the top row. How saving works: [Load and save](02-load-and-save.md).
