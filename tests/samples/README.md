# Test samples

## TE_Demo.lpproj
A neutral Loopy Pro 2.0.5 (build 725) project for the tests and the user guide's screenshots. About 60 KB.

**What it holds**
- 7 pages (🎤 🎚️ 🎼 🎹 🥁 ⚙️ 🧩), 334 widgets (buttons, sliders, dials, button grids, a clip slicer, XY pads, text), 115 clips (empty: no audio).
- Mixer: 33 colours, 23 buses, 7 audio inputs. Only Loopy's built-in effects (ParametricEQ, LowPass, Reverb).
- Controller profiles: **01-Clips** (APC Key 25 mk2 + nanoKONTROL2), **03-Perform** (APC Key 25 mk2), **04-Drums** (APC Key 25 mk2). Pages 🎤 and 🎚️ switch to 01-Clips and 03-Perform.

**What it does not hold**
- No AUv3 effects, instruments or MIDI plugins, and no plugin state files.
- No recordings or other audio, no save points.
- No personal names.

Some dials and buttons have no action: they drove plugins that were removed.

**Used by:** `test_ctrl_v2.py`, `test_profiles.py`, `test_remap.py`, `test_page_delete.py`, `test_globals_add.py`, `test_save_overhaul.py` (its optional second argument is a larger real project, skipped when not given) (their default source; `test_globals_add.py` makes its scratch global profile from this file's APC device row). Each test works on a temporary copy, so this file is never changed. `test_save_points.py` builds a project with save points, made-up recordings and plugin states from this file while it runs, and `test_knob_range_speed.py` uses it as it is, so no other sample file is needed for them. A test that needs another project says so and is skipped without it.

**Made from** one of the author's test projects with the editor's own writer (save points removed, plugin effects deleted), then the plugin strips, the actions aimed at them and personal names removed, with every crash rule checked (0 dangling references, no empty `outputConfigurations` on buses or inputs, no `"amount":null`, one `TrackPlaybackSequenceTrack` per clip).
