# 11. Base templates

A **base template** is a real Loopy project that holds everything your templates should be able to use: inputs, outputs, buses, effects, instruments, controllers. You make it once in Loopy, bring it to the PC, and then build new templates from it in the editor.

[← Guide overview](README.md)

---

## Why a base from Loopy?

The editor never invents Loopy data. It can only copy what Loopy itself wrote: a plugin and its settings, a controller, a hardware input. So everything a template needs must exist once in a real Loopy file. That file is your base.

## 1. Build the base in Loopy (iPad)

Make a new project in Loopy Pro 2.0.5 and add, once each:

- your **hardware inputs** and **outputs**, and the **buses** you use (the editor can also add a new bus, and a new hardware input that is shaped like one of yours; if it is silent, tap it on the iPad and choose **Replace**: everything that targets it stays connected. A real input from your own interface is still best made in Loopy);
- **every effect plugin** you want to use later, on any strip (the editor can then copy it anywhere);
- **every AUv3 instrument** and **MIDI plugin** you want to use;
- **one mapping for each MIDI controller** you use, in this project, with the controller connected. Without one, the editor can't edit controllers for that device ([Controllers](07-controllers.md#first-time-no-controller-profile-yet));
- optional: one of each **widget type** you like (button, slider, dial, button grid, clip slicer, text, info "i", rotary encoder…).

Save the project in Loopy.

## 2. Bring it to the PC

Loopy saves a project on the iPad as a **package folder**.

1. Open the **Files** app and find the project.
2. Long-press it → **Compress**. Files makes a `.zip` next to it.
3. Copy the zip to a folder your PC can see (for example a cloud folder).

## 3. Open it in the editor

1. **Load…** the zip. It opens like any other project.
2. Click **Save as new project** and give it a name. The editor writes a normal `.lpproj`.
3. This `.lpproj` is your **base**. Don't edit it any more; make new templates from it.

## 4. Make a new template from the base

1. **Load…** the base.
2. Click **Save as new project** and give the new template its name. From now on you work on the new file; the base stays as it is.
3. Build the template: pages and widgets ([Pages and layout](03-pages-and-layout.md)), actions ([Actions](04-actions.md)), mixer and plugins ([Mixer](06-mixer.md), [Plugins](09-plugins.md)), controllers ([Controllers](07-controllers.md)).
4. **Apply to draft** and **Save project** as often as you like (each save keeps an archive copy of the file as it was).
5. Check it on the iPad ([Getting the file onto the iPad](12-ipad.md)).

**Variations:** to make a second version of a template (for example a smaller rig), load the finished template and use **Save as new project** again.

## 5. Finished templates: versions

Give each finished template a version in its file name (`Rig_v1.0.lpproj`) and, if you like, one short text widget with the version (`v1.0` or `Version 1.0`).

**Save new version** saves your changes as the next version (`Rig_v1.01.lpproj`), opens it, and moves the current file into the `archive\` folder. If the template has exactly one short version text, it is updated too. Every other save (**Save project**) keeps an archive copy of the file as it was. Details: [Load and save](02-load-and-save.md#save-new-version).

## Refresh the plugin library from a real export

The editor has a **plugin library**: every plugin it can add to a template, with a real saved state. It ships with a set of effects and one MIDI plugin. When you want a plugin it doesn't know yet:

1. In Loopy, add the plugin to any project (your base is a good place), set it up the way you want it to start, and save.
2. Bring the project to the PC (steps 2 and 3 above).
3. In the editor, open **🔌 Plugins…** → **⟳ Refresh library…**.
4. Click **Capture from this project** (the open project), or **Open exported project** to read another file.
5. The editor reports how many plugins are **new**, **already known** and **not copyable**. New ones can now be added anywhere ([Plugins](09-plugins.md)).

Refresh only reads the export and writes the library files in the editor's `plugins` folder. It never changes a project.

> **Tip:** if a plugin's saved state matters (a preset), capture it from a file where the plugin has exactly that state. Copies always start from the **saved** state, never from knobs you moved without saving.

Next: [Getting the file onto the iPad](12-ipad.md)
