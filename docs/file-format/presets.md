# Plugin and effect presets in a `.lpproj`

A `.lpproj` is a ZIP. An Effect object stores its plugin state, including the preset, in one of two places: inline in the `Project.sqlite` row, or in an external `Resources/*.moduleState` entry. Loopy's own built-in effects use the inline location with a different content shape. This page describes each location, the keys that carry the preset name, and the rule for copying an Effect without losing its preset.

All values below were decoded from real files, not inferred from filenames.

## Reading the data

1. Open the `.lpproj` as a ZIP.
2. Copy `Project.sqlite` to a temp file and read the `objects` table (`id`, `type`, `contents` JSON) read-only.
3. Base64-decode `dictionaryRepresentation._value` and parse it with `plistlib.loads`.
4. Parse each `Resources/*.moduleState` entry with `plistlib.loads`.

## Inline `dictionaryRepresentation`

The key lives in the `objects.contents` JSON of the Effect row. Its value is a wrapper dict `{"_type": "Data", "_value": "<base64>"}`. `_value` decodes to a plist with the top-level keys `Name` (always `''` in the examples) and `Components`. The other row keys stay ordinary JSON fields.

Example: Effect id 62, Pumphouse (type `Effect`).

- Row keys: `dictionaryRepresentation`, `enabled`, `hidden`, `presentationType`, `windowVisible`.
- `Components[0].Name` = `'AudioUnit.AuDa:aufx:Pump'`
- `Components[0].Title` = `'Pumphouse'`
- `Components[0].Identifier` = `'816947312-8D00A168-49F8-46ED-B31C-768F4F599429'`
- `Components[0].State.AU Preset` = `0`
- There is no preset-name key. The only preset-like key is `AU Preset`.

Inline examples that carry a preset name in `Components[0].State["Built-In User Preset"]`:

| Effect | Plugin name | Preset name |
|---|---|---|
| Room Reverb (id 74) | `AudioUnit.Edsp:aufx:Errp` | `'Large (Vocal)'` |
| NA Analog Rack Delay (id 2796) | `AudioUnit.NmAd:aufx:ArDl` | `'1-2 Delay'` |
| id 5618 | | `'Medium (Drum)'` |
| id 5621 | | `'PingyPong'` |
| id 6634 | | `'Test'` |

ToneBridge (id 63) keeps its own preset at `Components[0].State.AU State.serialized_preset.song.name` = `'Octalead 01'`. That is a plugin field inside the blob, not the Loopy `Built-In User Preset` key.

The key path `Components[0].State["Built-In User Preset"]` is the same in inline blobs and in `.moduleState` files. It sits next to `Window Presentation`, `Window Visible` and `AU Preset`.

## External `Resources/*.moduleState`

The state is a ZIP entry `Resources/<filename>`. The filename is also listed in `Resources.plist`, a plist array of bare filenames (a sample base project has 9 entries, a larger one has 26). The Effect row has no `dictionaryRepresentation`. It has `resourcePath`, which is the bare filename, not a path.

Example: Effect id 64, BYOD.

- Row keys: `enabled`, `hidden`, `presentationType`, `resourcePath`, `windowVisible`. No blob.
- `resourcePath` = `'fed4dd5dcd548a72.moduleState'`, which is ZIP entry `Resources/fed4dd5dcd548a72.moduleState` (38,185 bytes, listed in `Resources.plist`).
- Decoded top-level keys: `['Components', 'Name']`.
- `Components[0].Name` = `'AudioUnit.Chow:aufx:Dqu0'`
- `Components[0].Title` = `'BYOD'`
- `Components[0].Identifier` = `'816947386-6C1C10D5-2632-49A9-80EF-AA993C24075C'`
- `Components[0].State["Built-In User Preset"]` = `'Octavizer'`
- `Components[0].State["AU Preset"]` = `0`

Other instances:

- Effect id 3594, `resourcePath` = `'40f31b780e94f8bf.moduleState'` (24,993 bytes). Same plugin and the same `Built-In User Preset` = `'Octavizer'`. It has a different `Identifier` (`'814212196-F3FEB201-00DB-46AB-A287-CDA0F42A0598'`) and different `AU State` bytes. The two BYOD files are not byte-identical.
- Effect id 4848, Flux Mini 2, `resourcePath` = `'113e2fe8e1414749.moduleState'`: `Built-In User Preset` = `'SidechainMidi4'`.

Not every `.moduleState` belongs to an Effect. `Resources/f0ef19d196cab419.moduleState` (Scaler 3, library object 127, a `PluginMIDISource`) and `Resources/d1719a8433cc7384.moduleState` have the top-level keys `AU Preset`, `AU State`, `Keyboard *`, `Window Presentation` and `Window Visible`. They have no `Components` and no plugin identity. Preset-name extraction from `Components[0].State` applies only to Effect-shaped resources.

## Built-in presets (Loopy's own effects)

Built-in effects use the same inline container. The plist has no AudioUnit identity: no `Identifier`, no `Title`, no `AU State`. `Components[0]` has only `Name`, `Parameters` and `State`.

- LowPass (id 59): `Components[0].Name` = `'LowPass'`. `State` = `{'Filters': [{'Cut-Off': 2900.0, 'Roll-off': 12.0, 'Filter Class': 'LPLowPassBiquadFilter', ...}], 'Gain': 1.0}`. `Parameters` = `{'Filter 1.Cut-Off': 2900.0, 'Filter 1.Q': 0.707, 'Filter 1.Roll-off': 12.0, 'Gain': 0.0}`. No preset-name key.
- ParametricEq (id 61): `Name` = `'ParametricEq'`, `State` = `{'Filters': [], 'Gain': 1.0}`. No preset-name key.
- Reverb (id 10198, library key `reverb`): `Name` = `'Reverb'`, `State["Current Preset"]` = `[0, 'Medium Hall']`. This is a factory-preset selection and uses a different key from `Built-In User Preset`.

For a built-in effect the "preset" is either the current parameter values or a `Current Preset` pair. There is no separate file.

## Copy rule

Apply this when an Effect is added or duplicated.

1. Inline (`dictionaryRepresentation` present): copy the whole `dictionaryRepresentation` field verbatim, both `_type: "Data"` and the full `_value` string. Copy the other Effect-row fields with it: `enabled`, `hidden`, `presentationType`, `windowVisible`, and any `windowFrame`, `panelSize` or `moduleButtonAccessoryShown`. Do not rebuild or patch the plist. A byte-different blob is a different preset. A duplicate gets a new object id and the identical blob, except its instance id (see the exception below).
2. External (`resourcePath` present, no blob): copy three things verbatim.
   - (a) The `resourcePath` string in the Effect row (a bare filename).
   - (b) The exact bytes of `Resources/<resourcePath>` from the source `.lpproj`.
   - (c) That filename's entry in `Resources.plist`.

   Copying only the row leaves a dangling reference. Copying the file without the `Resources.plist` entry leaves it undeclared.

   A **new instance** (a copy next to the original, not a move to another file) gets its **own** file under a fresh name: 16 random lowercase hex digits + `.moduleState`. Loopy's own names are random, not a hash of the content. Its bytes are the source's, except the instance id (exception below). Each name gets its `Resources.plist` line.

### Exception: a new AUv3 instance gets a fresh instance id (iPad-proven 2026-12-07, P15)

Every AUv3 effect's state, inline blob or `.moduleState` file, holds exactly one plugin **instance id** at `Components/0/Identifier`: `<seconds since 2001-01-01>-<UPPERCASE UUID>`, e.g. `816947636-0CEFD0C3-E453-401D-BF26-E91E34BD6D41`. Loopy treats every Effect row whose state holds the same id as **one shared instance**: the same letter in the mixer, and every change applies to all of them. So a byte-identical copy is not an independent copy.

- A new AUv3 instance gets a **fresh** `Components/0/Identifier` of the **same length**. It is swapped in place in the binary plist, so offsets stay valid, and **every other byte stays as it was**. Then the inline blob is base64-encoded again.
- Built-in effects (LowPass, ParametricEQ, Reverb …) have no such id, so they are copied unchanged and are still independent.
- Sharing one instance on several strips stays what it was: the **same Effect row** referenced from several strip lists, not a second row.
- Evidence: `04_editor_core\IPAD_TEST_P15.md`. A4/A8 failed with verbatim copies (same letter, linked); recheck R1–R4 passed with fresh ids. Code: `lp_push05._fresh_state` / `_fresh_inline` (also used by the 06.2 plugin swap). The save refuses two Effect rows with one instance id.

### Failure cases

- Missing resource: the row points at a file that is not in the ZIP, so the plugin identity and preset cannot be read. In a test, removing `Resources/40f31b780e94f8bf.moduleState` made the loader read id 3594 as `external:true, missing:true` with no name. The other 32 effects read unchanged. The behaviour of the Loopy app on iPad with a missing resource was not verified.
- Inline over external: switching an external slot to inline state without removing `resourcePath` overwrites a working plugin. Use the explicit `dropResource` flag. The ZIP then keeps the now-unreferenced file.

### Build script coverage

The template build scripts (not included in this repo) cover both forms.

- Inline form: the script deep-copies the library row into the `create` payload. It then verifies that the new row equals the library row and that every other row is unchanged. It needs no resource.
- External form: the script reads `resourcePath` from the library row and the real bytes from the source file. It adds `Resources/<name>` and the `Resources.plist` entry to the scratch copy before the push. It refuses a filename clash with different bytes. It pushes the row verbatim, then verifies the ZIP bytes and the plist entry.

Known gap: neither script duplicates an Effect that is already inside a file. They only add library rows. The editor's Plugins tab (`15_plugin_browser`, `lp_push05.py`) implements the duplicate case, including the instance-id exception, and is iPad-tested (P15).

See also `docs/file-format/plugin-library.md` and `docs/file-format/new-objects.md`.
