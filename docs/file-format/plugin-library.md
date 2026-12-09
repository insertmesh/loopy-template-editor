# Base file, template folders and plugin library

This document describes the base `.lpproj` export the editor builds on, the folder and `_vN` backup rule for built templates, and the fixed plugin library. It also gives two recipes for building a new template from the base plus one library effect. Related docs: `docs/file-format/new-objects.md`, `docs/file-format/create-path.md`, `docs/file-format/presets.md`.

## 1. Base file

The base is a genuine Loopy Pro export, file `Editor_Base.lpproj` (in the template folder `Base`; the template folders are not included in the repo). It is the one file synced to the iPad.

- Size: 6,970,906 bytes. SHA-256: `FC5CE6360144F8143FCB0AD357336FACE74F2EFD85EED4267D8BF2C2830A6B61`.
- Loopy Pro build 725. It already contains the `Internal` control profile, so `lp_core.read_project()` opens it without a reader patch.
- 94 objects: 18 `Effect`, 3 `HardwareAudioSource`, 4 `CoreMIDISource`, 3 `AudioBus`, 8 `AudioBusSend`, 5 `Track`, 11 widgets.
- The zip has 14 entries. 9 are under `Resources/` (6 `.aiff`, 3 `.moduleState`).
- One page (`Scene` #7, 3 rows x 5 columns), 5 clips. `Project.effects` lists all 18 effects.
- `lp_core.read_project` and `build_layout` work on it.

The base import script (not included) verifies the base in place and seeds `Base\_backups\Editor_Base_v1.lpproj`. With a file path argument it verifies a new export first, then installs it over the base using the `_vN` rule (section 2). A rejected export never becomes the base.

```
make_import_base.py                       :: verify the base
make_import_base.py <new_export.lpproj>   :: import a new export
```

### 1.1 Widget types the editor does not know

`lp_core.build_layout` handles only the 7 types in `lp_core.WIDGET_TYPES`. Other widget types are skipped silently. In the base, the page has 11 widget refs but `build_layout` shows 9. A detector script (not included), `check_widget_types.py <file.lpproj>`, lists such types.

| id | real type name | key fields | frame | what it is |
|---:|---|---|---|---|
| 148 | `TutorialWidget` | `color`, `frame`, `text`, `title` | `[2, 1, 0, 0]` (zero size = the "i" icon) | The Tutorial/"i" info widget. `text` = `"This gets displayed when you press the icon\n"`, `title` = `"Note"`. |
| 139 | `RotaryEncoderWidget` | `color`, `frame` | `[2, 0, 0.5, 0.5]` | Rotary encoder. The mockup draws it as a Dial variant; the real file gives it its own type. |

Both are in `Scene.widgets`. Supporting them needs changes in `lp_core.WIDGET_TYPES`, `build_layout`, the editor renderer, widget creation and `lp_board`.

### 1.2 One-shot clips are `Track` rows, not widgets

Clips come in four variants. `type` is 0 for audio, 1 for MIDI. `loop` is true or false.

| id | variant | keys that matter |
|---:|---|---|
| 91, 8 | audio loop | `type: 0`, `loop: true` (#8 has no `type` key; Loopy's default applies) |
| 134 | audio one-shot | `type: 0`, `loop: false` |
| 130 | MIDI loop | `type: 1`, `loop: true` |
| 136 | MIDI one-shot | `type: 1`, `loop: false` |

`build_layout` exposes `midiclip` (`type == 1`) but not `loop`, so one-shot clips are not visible to the editor. Exposing them means adding `loop` to the clip data. No separate `OneShot*` widget type exists in this export; a one-shot widget beyond these clips would need a further export.

## 2. Template folders and the `_vN` backup rule

- Editor-built templates live in a template root folder, each in its own folder.
- Every template folder has a `_backups\` subfolder.
- Every new version is first saved into `_backups\` as `<stem>_vN.lpproj`. Then the original `<stem>.lpproj` is overwritten. Only that one file is synced to the iPad, so its path never moves.
- The rule is implemented once in the template store module (not included): `save_version(folder, stem, data)`.
  - It refuses to overwrite if the new content is identical. No version number is consumed.
  - It verifies the backup hash before replacing.
  - It writes `_v1` for a brand-new template.
  - `next_version` picks the next free N, so re-runs cannot clobber an older backup.

Folders in use: `Base\Editor_Base.lpproj` (the export), `FromBaseReverb\FromBaseReverb.lpproj` (recipe A result) and `FromBaseResource\FromBaseResource.lpproj` (recipe B result). Each has `_backups\..._vN.lpproj`.

## 3. Plugin library

The library file (`PLUGIN_LIBRARY.json`, format `loopy-fx-library/1`) is built from real exports by the library build script (not included). The editor reads it from `plugins/` in this repo, together with `library_meta.json` (maker and display names) and `plugin_states/` (the exact state bytes of plugins whose state lives in a separate file). Set `TE_PLUGIN_DIR` to use another folder.

- 18 plugins, captured from two build-725 exports: the base and the canonical T04 test project (not included). The base contributes 16 plugin identities. T04 adds 2 T04-only entries: built-in Reverb and BYOD's other saved state.
- Plus 1 MIDI plugin (Scaler 3), captured as a `PluginMIDISource` row.
- The 16 base plugins and the 2 T04-only entries (built-in `reverb` for recipe A, BYOD's other state `40f31b78…` for recipe B) are the full set. Six further T04-only keys are excluded (section 3.4).
- Friendly names and slots (section 3.2) come from a hand-edited names file, not from guesses.

### 3.1 Entry format

One entry per plugin identity, not per preset instance.

```json
{ "key": "reverb", "name": "Reverb", "state": "dictionaryRepresentation",
  "state_sha256": "71C386FA…", "needs_resource": false,
  "source": { "file": "T04", "object_id": 10198 },
  "row": { "enabled": false, "presentationType": 0, "dictionaryRepresentation": {"_type":"Data","_value":"..."},
           "hidden": false, "windowVisible": true } }
```

- `row` is the complete `Effect` object copied verbatim from the source file. It is never invented. It passes the `REQUIRED_KEYS` check for `Effect`.
- `state` is `dictionaryRepresentation` (self-contained base64 plist) or `resourcePath` (state lives in `Resources/<file>.moduleState`).
- `needs_resource: true` entries need recipe B (section 5). The state zip entry and its `Resources.plist` line must be added before the push, because the writer only rewrites `Project.sqlite`. Two library entries are in this category, both Chow Dqu0 states: `40f31b78…` (T04, recipe B's default) and `fed4dd5d…` (base, the Octavizer preset).
- `source` is the file label and object id the entry came from, so a blob can be re-checked or replaced.
- `name`, `identifier`, `instances` and `preset` are annotations from the names file. The editor uses only `key` and `row`. The annotations are for reading the list.

### 3.2 Friendly names

The library build script reads the hand-editable names file and writes these names into the library file. `row` is never changed. `slot` comes from the parent strip's key in the export (`preFaderEffects` or `postFaderEffects`). It is not part of the plugin identifier. Letters: same letter = same instance, different letter = a unique copy.

| Friendly name | Identifier (from the state blob) | Where it is used |
|---|---|---|
| LowPass | built-in `LowPass` | A: Rev bus / preFader (#59) · B: Mic input / preFader (#76) |
| ParametricEQ | built-in `ParametricEq` | A: Rev bus / preFader (#61) · B: Slim21 input / preFader (#78) |
| Pumphouse | `AudioUnit.AuDa:aufx:Pump` | Rev bus / preFader (#62) |
| ToneBridge | `AudioUnit.UGTB:aufx:fltr` | Guitar input / preFader (#63); plugin preset "Octalead 01" |
| BYOD | `AudioUnit.Chow:aufx:Dqu0` | Rev bus / postFader (#64); Loopy preset "Octavizer" (from moduleState key `Built-In User Preset`) |
| Tonewerk Distortion | `Bvlp:aufx:TwDs` | Rev bus / postFader (#65) |
| Tonewerk Chorus | `Bvlp:aufx:TwCh` | Rev bus / postFader (#66) |
| Chrome Glitch | `Bvlp:aufx:ChGl` | Rev bus / postFader (#67) |
| Tonewerk Reverb | `Bvlp:aufx:TwRe` | Rev bus / postFader (#69) |
| Tonewerk Delay | `Bvlp:aufx:TwDl` | Rev bus / postFader (#68) |
| Tonewerk Shimmer | `Bvlp:aufx:TwSh` | Rev bus / postFader (#70) |
| Magic Dice | `AudioUnit.B4by:aufx:D1ce` | Rev bus / postFader (#71) |
| Room Reverb | `AudioUnit.Edsp:aufx:Errp` | Rev bus / postFader (#74) |
| Turnado | `AudioUnit.Sbar:aufx:tufx` | Rev bus / postFader (#75) |
| Levlr | `AudioUnit.MU4S:aufx:LVLR` | Master / postFader (#72) |
| Roughhouse Rider | `AudioUnit.AuDa:aufx:RR30` | Master / postFader (#73) |
| Scaler 3 (MIDI, not FX) | `AudioUnit.ScMs:aumu:Scl3` | MIDI plugin #127 + `f0ef19d196cab419.moduleState` |

### 3.3 State notes

- LowPass A and B have different state blobs. The stored `row` is A (#59).
- ParametricEQ A and B share the same blob.
- ToneBridge's "Octalead 01" sits inside the plugin's own state, not in a Loopy field.
- Loopy's `Built-In User Preset` key is readable in many inline blobs (base #74 "Large (Vocal)", T04 #2796 "1-2 Delay") and in both BYOD moduleState files. Decoding is described in `docs/file-format/presets.md`.

### 3.4 Excluded keys

Six T04-only keys are listed in `DROP_KEYS` in the names file. The builder skips them, so the library file is regenerated from the real exports and never hand-edited. The excluded plugins are:

- Flux Mini 2 (`113e2fe8…`; unstable with many instances, Pumphouse is the sidechain effect instead)
- Tonewerk Reverb Music FX variant (`Bvlp:aumf:TwRv`)
- Chow Jdox
- NMAD ArCh, NMAD ArDl, NMAD Nclm

Their rows still exist in the T04 export if one is needed again.

### 3.5 Add or replace an effect

1. Add a new plugin: export a real `.lpproj` that uses it (iPad, Loopy, export). Add that file to `SOURCES` in the library build script, then re-run it. The builder deduplicates by plugin identity and prefers a self-contained state.
2. Replace an entry by hand: copy the whole `Effect` row from a real export into `row`. Set `name`, `state`, `state_sha256` and `source` to match. Never write a plugin state from scratch.
3. Use an entry in a build: pick a `key` whose plugin is not in the base. Compare by identity, not by state hash, because the same plugin with different settings has a different blob. Then follow recipe A or B. The same list can serve as a replacement source when retiring a plugin.

## 4. Recipe A: base plus one effect from the library

```
make_import_base.py        :: 1. verify the base (and _v1 backup)
make_plugin_library.py     :: 2. (re)build the library from real exports
make_from_base.py          :: 3. build + install the derived template
test_import_base.py        :: 4. verify everything, read-only
```

(All four scripts are part of the template build scripts, not included.)

Step 3 does, in order:

1. Reads the library file, picks key `reverb`, and refuses it if that plugin is already in the base (checked by decoded plugin identity). The base's 18 effects contain no Reverb, so it is accepted.
2. Byte-copies the base into a scratch file `FROM_BASE_REVERB.lpproj`. The base is never written. The scratch copy is recreated by each run.
3. Runs one `editor/lib/lp_push05.py` `push` with `create` = the library's verbatim `Effect` row (uid `lib_reverb`) and two `refs` appends: `Project.effects` and the master strip's `postFaderEffects`. The writer runs: build check, stale check (SHA-256), timestamped backup, write, validate, replace.
4. Installs the result with `save_version` into `FromBaseReverb\FromBaseReverb.lpproj` (plus `_backups\..._v1.lpproj`).

Result:

- 6,972,192 bytes, SHA-256 `C86AEA0E3E5890CA93A43A15A7C81DB3A43A88D91B53589120A23BB77EDD7CD7`.
- 95 objects (one more than the base). New effect #149 holds the library row byte-for-byte.
- Every pre-existing object row is unchanged. No dangling reference. Build 725.

The canonical files `Lp8x5_T04.lpproj` (`96487F54…`) and `Lp8x5_T05.lpproj` (`D65CFBCC…`) stay byte-unchanged. The recipe checks their full SHA-256 before and after.

## 5. Recipe B: an external-state (`resourcePath`) effect

```
make_from_base_resource.py [library_key]
```

The default key is `40f31b780e94f8bf_modulestate`, BYOD's other saved state (T04 #3594). It is absent from the base, which has the `fed4dd5d…` state.

Because the writer only rewrites `Project.sqlite`, the script first adds `Resources/40f31b780e94f8bf.moduleState` (the real bytes from T04) and its `Resources.plist` line to a scratch copy of the base. Then it runs the same single push as recipe A (`create` Effect plus two `refs`). It refuses a filename collision with different bytes rather than overwrite another plugin's state.

Result: `FromBaseResource\FromBaseResource.lpproj`.

- 7,938,620 bytes, SHA-256 starting `54E41744…`.
- 95 objects. New Effect #149 holds the library row verbatim. The real `.moduleState` entry and plist line are present. Build 725.
- Base, T04 and T05 stay byte-unchanged.
- The `_vN` rule applies: a re-run writes `FromBaseResource\_backups\FromBaseResource_v2.lpproj` next to `_v1`.

The only other `resourcePath` key in the library is `fed4dd5dcd548a72_modulestate` (Chow Dqu0). It is already in the base, so it cannot demonstrate "not in base". It is kept for replacements.

## 6. Known limits

- The editor does not yet handle `TutorialWidget` (#148) or `RotaryEncoderWidget` (#139). Support needs changes in `lp_core.WIDGET_TYPES`, `build_layout`, the editor renderer, widget creation and `lp_board`. The real rows are in the base.
- Clip data has no `loop` field, so one-shot clips are not visible to the editor.
- Recipe B's output (BYOD's other state on the master strip) is verified on the PC only. It has not been checked on the iPad.
