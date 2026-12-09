# Creating new objects and projects in a Loopy Pro .lpproj

This page describes how the editor writes new content into a Loopy Pro `.lpproj`: a new project from scratch, new objects (pages, colours, clips, effects, widgets) in an existing project, and the deletion or move of colours. All content goes through one write path, `lp_push05.push`. The wrapper of a brand-new file is written by `lp_push05.create_project`. The per-key inventory of every object type is in `docs/file-format/new-objects.md` (section 2).

## 1. Write paths

**One write path for content.** Content objects go through `lp_push05.push` in `editor/lib/lp_push05.py`: build, stale check, backup, write, validate, replace. Nothing else writes files.

**Wrapper for a new file.** `lp_push05.create_project` is a second entry point in the same module. It reuses the same helpers (`lp_core.load_objects`, `lp_plist`, `_no_dangling`, and the same temp file, validate, replace shape). It has no stale check, because there is nothing to be stale against. If the output file exists, it backs it up first.

**Why the wrapper is synthesised.** Seeding a minimal existing file does not work: the Push can only delete widgets and Effects, so a seeded file would keep the objects of the seed. The wrapper itself is small:
- `Info.plist` has three keys (written with `plistlib`).
- The SQLite schema is four lines (`sqlite_master`).
- `lp_plist.dumps` writes a Loopy-style control profile from scratch (it reproduces all 8 profiles of the reference sample byte for byte).

**Minimal template.** A skeleton built with this path is 3,937 bytes, has 5 zip entries, 15 objects and `meta.sequence` 15. The editor server opens it (build 725; 5 widgets and the clip in `LP_DATA`, the colour and the effect in `LP_MIXER`). The output is not byte-reproducible: `Info.plist` carries the build `Date`, so size can move by one byte and the SHA-256 changes on every build.

## 2. Payload: `create` and `refs`

```json
{"create": [ {"type": "Group", "uid": "c1", "json": { …the row… }} ],
 "refs":   [ {"id": 1, "key": "groups", "op": "append", "ref": ["Group", "c1"]} ]}
```

**`create`**: one new row per entry.
- The id is `meta.sequence + 1`, and `meta.sequence` is raised. `meta` has exactly one row, and it always equals the highest id.
- `uid` is optional. It lets later entries (and action Subjects) name the new object.
- `type` must be in `lp_push05.CREATE_TYPES` (all 34 known types).
- The validity of the row is the caller's job, subject to the key check in section 6.

**`refs`**: one byte-exact reference edit.
- `id` is an object id or a uid.
- `key` is the field.
- `op` is `append`, `insert` (needs `index`), `remove`, or `set`. `set` writes a single ref and adds the key if it is missing.
- `ref` is `[type, id-or-uid]`. The type is checked against the real type of the target.
- Both list encodings are handled: a plain array and a `{"_type":"Set","_value":[…]}` wrapper. A single reference is also handled. Every other byte of the row stays.
- Several edits into the same list in one push are allowed and land in order (see section 5).

**uids inside a new object's json.** A ref may name a uid (`{"_type":"Track","_value":"t1"}`). After ids are assigned it is rewritten to the real id (type-checked), so a whole object graph can be created in one push.

**uids inside action Subjects.** A uid in an action Subject is mapped too (`#n1` becomes `#10534`). A Subject token that is not `#<digits>[:param]` is refused, because a leftover `#n1` is always a bug. Real Loopy ids are always integers.

**Invariant `_no_dangling`.** After a push that creates anything, no reference in the whole file may point at a missing object. (A real Loopy export has 0 dangling references out of 1,624 followed.)

**Report fields.** `new_object_ids` (uid to real id) and the create/ref lines in `lines`.

**Refusals.** Each of these leaves the file byte-unchanged: unknown type, missing json, duplicate uid, bad op, type mismatch, bad insert index, removing something absent, unknown key, unknown uid, and a Subject token that is not `#<digits>[:param]`.

## 3. Recipe per object type

**Id rule.** Every new object takes `meta.sequence + 1`, and `meta.sequence` is raised to the new maximum. The ids the page uses internally (`MX.sequence + 1000 + nid`) never reach the file: the writer maps uid to real id for the action key, the Scene widget list, refs and Subjects.

| Type | Row keys | Cross-references (all through `refs`) |
|---|---|---|
| `Project` | `version`, `storedUserDefaults{}`, `activeControlProfileNames` Set, `mixerCollapsedGroups`, `mixerCollapsedSections`, `mixerScrollOffset`, `mixerVisibleCollapsedItems`, `lastConnectedAudioInterface`, `auxiliaryOutputBuses`, `scenes`, `groups`, `effects`, `audioBuses`, `audioSources`, `midiSources`, `mixerChannelsOrder`, `masterOutputChannel`, `clock`, `sequence`, `keyValueStore` | `currentScene` is omitted in a project with no page and set when the first page is created |
| `Clock` | `isDerivedFromInitialLoop`, `masterLength`, `beatsPerBar`, `loopRegionEnabled`, `tempo` | `Project.clock` |
| `Sequence` | `enabled`, `hasEnabledLoop`, `sequenceTracks` | `Project.sequence`; one `TrackPlaybackSequenceTrack` per clip |
| `MasterOutputChannel` | `preFaderEffects`, `tracksGain`, `postFaderEffects`, `gain` | `Project.masterOutputChannel` and `mixerChannelsOrder` |
| `Object` | `{}` (the key/value store; it holds per-action parameter values only) | `Project.keyValueStore` |
| `Scene` | `tracks`, `widgets`, `playGroups`, `title`, `rows`, `columns`, `orientation` | `Project.scenes`, `Project.currentScene` |
| `Group` | `name`, `color` (a `Color` ref), `speed`, `volume`, `rate`, `gain`, `inputGain`, `muted`, `solo`, `balance`, `mutedBySolo`, `outputConfigurations{}`, `tracks` (empty Set), `sends`, `preFaderEffects`, `postFaderEffects` | `Project.groups`, `Project.mixerChannelsOrder` (insert after the last colour) |
| `Track` | `speed`, `volume`, `rate`, `pitch`, `renderedPitch`, `renderedSpeed`, `gain`, `loop`, `type`, `title`, `layers: []`, `sends: []`, `frame` | `Scene.tracks` (array), `Group.tracks` (Set), `Sequence.sequenceTracks` (via its playback row) |
| `TrackPlaybackSequenceTrack` | `track` (a ref to the new clip), `segments: []` | `Sequence.sequenceTracks` |
| `Effect` | `hidden`, `enabled`, `windowVisible`, `presentationType`, `dictionaryRepresentation` (borrowed from a real Loopy instance) | `Project.effects`, a strip's `preFaderEffects` / `postFaderEffects` |
| the 7 widget types | the `added` path (frame / label / colour plus type-specific keys) | `Scene.widgets` (the Push appends them) |

Examples of what the generic path produces:
- A `Group` (a colour): the row with its 12 always-keys; `Project.groups` appended; `mixerChannelsOrder` inserted at the requested index; `meta.sequence` raised.
- A `Scene` (a page): `Project.scenes` appended; `Project.currentScene` set (a single ref; the key may be absent in a skeleton and `op:"set"` adds it).
- A `Track` (a clip): `layers: []` (no audio file needed), its playback row with the `track` ref resolved from the uid, plus `Scene.tracks` (array), `Group.tracks` (Set) and `Sequence.sequenceTracks`, all in one push.

## 4. Base project with audio I/O and MIDI

A base project can be built from the same skeleton plus the audio I/O and three MIDI devices lifted value for value from a real Loopy export (build 725). Every device name, channel string, bus and send is Loopy's own. Nothing is invented and nothing outside the copied set is referenced. It is built through the existing create path: `lp_push05.create_project` for the wrapper, then two `lp_push05.push` calls for the content.

**Result.** 5,372 bytes, 5 zip entries (`Project.sqlite`, the Internal control profile, `Info.plist`, `Resources.plist`, `Thumbnail.jpg`; no `Resources/` folder, no hardware profile), 82 objects, `meta.sequence` 82.

**Id layout.** Skeletons 1-5, inputs 6-8, buses 9-19, sends 20-73, MIDI sources 74-76, destination 77, page 78, colour 79, clip 80, playback row 81, widget 82.

**Copied set**

| Lifted | Count | Detail |
|---|---:|---|
| `HardwareAudioSource` | 3 | Mic, Slim21 and Guitar, each with its `inputConfigurations` and `outputConfigurations`. Both the AMS-44 names and the built-in / `#2 channel` / `Headphones` names live in the same dicts, so one template covers iPad-only and AMS-44 |
| `AudioBusSend` of the three inputs | 30 | Guitar 11, Slim21 11, Mic 8. Kept with `position` and `amount`; a source copied without its sends is silent |
| `AudioBus` | 11 | Alive, Blive, Clive, Dlive, Elive, Flive, DrumFX, SynthFX, VocFX, Headphone, Audience. This is exactly the closure of the sources' sends (11 of the export's 17 buses) |
| `AudioBusSend` of those buses | 24 | Source to bus to bus is complete. Headphone (`{2-3}`, `{0-0}`) and Audience (`{0-1}`, `{1-1}`) are the two output buses and keep their real channel mapping, which is how the chain reaches the device (`MasterOutputChannel` has no `outputConfigurations`) |
| `CoreMIDISource` | 3 | APC Key 25 mk2 Keys (`identifier 896ba1e3`), nanoKONTROL2 SLIDER/KNOB (`97a805a7`), APC Key 25 mk2 Control (`6f481131`) |
| `AudioUnitMIDIDestination` | 1 | The one destination APC Keys points at (`targetIdentifier 816459842-…`); copied because leaving the reference dangling would be a bug |

**Not copied:** the Continuum row, all `KeyboardMIDISource` / `GroupMIDISource` / `PluginMIDISource`, every `PluginAudioSource` (a plugin source needs a `Resources/*.moduleState` the writer cannot add), the export's other 6 buses, its 14 colours, and all 33 `Effect`s.

**References pointing outside the copied set are removed**, and the build prints each one (26 lines):
- 18 `postFaderEffects` on the copied buses and 4 `preFaderEffects` on the inputs (Mic and Slim21 ParametricEq, Guitar ParametricEq and Tonebridge) are emptied.
- Slim21 `targets` and Mic/Slim21 `monitorThroughTargets` become an empty `Set`.
- Slim21 `outputBusDestinations` is retargeted from the export's master to this file's `MasterOutputChannel` #4. This is the only reference that is re-pointed rather than dropped.
- Consequence: the inputs lose their input effects and the buses lose their FX chains.

**Usable part.** One page "BASE" (7 x 13), one colour "Clips", one clip "Clip 1" with `layers: []` and its `TrackPlaybackSequenceTrack`, and one button "REC" whose Press runs `Track Record/Stop` on the clip. The action identifier comes from `editor/lib/actions_catalog.json`. 49 of the 55 real `Track Record/Stop` actions in the reference export carry an empty `Parameters` dict, so no parameter is guessed.

**`Project.mixerChannelsOrder`.** 19 refs in the reference export's section order: `CoreMIDISource` x3, `HardwareAudioSource` x3, `Group` x1, `AudioBus` x11, `MasterOutputChannel` x1 (last). Each section keeps the export's relative order. The skeleton is written with an empty `mixerChannelsOrder` so it can be filled in that order.

**Recipe, key by key**

| Type | Row | Parent list edits |
|---|---|---|
| `HardwareAudioSource` | The export's row verbatim; `sends` re-pointed at the new `AudioBusSend` rows (by uid inside the row's json; `_resolve_uid_refs` maps it after the ids are assigned); effect and colour refs emptied; `outputBusDestinations` set to `MasterOutputChannel` #4 | `Project.audioSources` (insert 0..2), `mixerChannelsOrder` |
| `AudioBus` | The export's row verbatim; `sends` re-pointed by uid; `pre`/`postFaderEffects` emptied | `Project.audioBuses`, `mixerChannelsOrder` |
| `AudioBusSend` | The export's row verbatim (`position`, `amount` kept); `bus` re-pointed by uid | none (only reached from a source or bus `sends` list) |
| `CoreMIDISource` | The export's row verbatim; `destinations` re-pointed by uid | `Project.midiSources`, `mixerChannelsOrder` |
| `AudioUnitMIDIDestination` | Verbatim | none |
| `Scene` / `Group` / `Track` / `TrackPlaybackSequenceTrack` | The rows from section 3 (names BASE / Clips / Clip 1) | `Project.scenes`, `Project.currentScene` (`set`), `Project.groups`, `Scene.tracks`, `Group.tracks` (a Set), `Sequence.sequenceTracks` |
| the widget | The `added` path (frame / label / colour) plus one action | `Scene.widgets` (the Push appends it) |

`Project.lastConnectedAudioInterface` is set to the export's own `"Built-In Microphone:Wired Headphones"` instead of `""`. It names the iPad-only fallback.

**Real base file and plugin library.** For new builds, a real Loopy export is preferred over this synthesised base: build 725, 18 Effects, real I/O and MIDI, 11 widgets including the two unknown types `TutorialWidget` #148 and `RotaryEncoderWidget` #139, and all four audio/MIDI x loop/one-shot clip variants. A fixed plugin library (24 plugins captured verbatim from two real exports) lets a build add an effect that is not in the base. The format, the backup rule and the verified recipe are in `docs/file-format/plugin-library.md`.

## 5. Creating a page and its widgets in one push

**`added[]` keys.** `added[]` entries keep every existing key and gain one optional key:

| field | meaning |
|---|---|
| `pageUid` (string) | The `uid` of a `Scene` entry in the same `create` list. The writer resolves it to the new `Scene`'s real id, as uids are resolved inside `refs` and inside action Subjects. |
| `page` (int) | A 0-based index into the file's scene list, for a page that already exists. |
| `page` (string) | Also accepted as a uid, so `page` alone can carry a new-page reference. |

**Resolution order, per entry:** `pageUid` (if a non-empty string), otherwise `page` as a non-empty string (a uid), otherwise `page` as an integer index. When `pageUid` is given, `page` is ignored. A brand-new page has no index yet, so a stale or out-of-range `page` next to a valid `pageUid` is harmless.

**Id order.** Widgets take `meta.sequence + 1…` first, then the `create` entries. A new `Scene`'s id is therefore higher than the ids of its widgets. Example from one push on a file with `meta.sequence` 10533: 4 widgets get ids 10534-10537, 3 `Scene` rows get 10538-10540, and `meta.sequence` ends at 10540.

**Page side.** In `editor/lib/make_page.py`, `buildPushPayload` forwards a `pageUid` from the added entry or the item (`if (a.pageUid || it.pageUid) o.pageUid = …`). The page does not set `pageUid` yet; it is proven at the writer level only.

**Refusals** (each leaves the file byte-unchanged):
- the page uid was never created in this payload (unknown uid);
- the uid names a non-`Scene` (for example a `Group`);
- the uid names a widget;
- the uid belongs to a page created in an earlier push (a uid only ever names something created in the same payload);
- a bad page index with no uid;
- a `refs` entry whose `ref` uid names a missing object;
- a `refs` entry whose owner does not exist.

**`refs` append rule.** Each `refs` edit is applied to the running raw of its owner, so N appends into one list accumulate. The writer records the expected whole-list state per `(object, key)` after each edit and validates against that. The read-back check does not require an `append` to be the last element of the list. Several appends into one list in one push land in order (for example 3 appends into `Project.scenes`). Every refusal that matters is raised while planning, so a refusal writes nothing: unknown type, bad op, type mismatch, missing key, bad insert index, removing something absent, owner or target that does not exist.

`op:"insert"` with a running index (0, 1, 2 …) builds a list in order as well and passes the same check.

## 6. Semantic validation of new rows

A `create` row (and a `create_project` skeleton row) is checked against the per-type inventory in `docs/file-format/new-objects.md` section 2 before anything is written. If the row does not carry every key in that type's "Always present" column, the Push is refused and the missing keys are named.

**Where the check runs** (all in `editor/lib/lp_push05.py`):

| Place | What it does |
|---|---|
| `make_plan()`, the `create` loop | Refuses with `create:` + the type + every missing key. Runs before the backup step, so a refusal writes nothing at all (not even a backup). |
| `create_project()`, the spec loop | The same check for a skeleton row (`create_project: the #<id> '<type>' row is missing …`), raised before the temp file is created, so no file appears. |
| `validate()`, after the read-back | The same check re-run on the written bytes of every new row (`new #<id> (<type>) is missing …`). This also covers the `added[]` widget path and the mixer's added Effect rows, not only `create`. |

`push`, the editor server and the Sheet route all go through these functions, so nothing bypasses the check. `preview()` calls `make_plan`, so the dialog preview refuses the same payload.

**The table.** `lp_push05.REQUIRED_KEYS` has 34 entries, one per `CREATE_TYPES` type, transcribed from the "Always present (must carry)" column of `new-objects.md` section 2. The check is key presence only. It does not judge values, types, or which list encoding a key uses.

**Reading rules**
1. Default-omitted keys are never required. Loopy omits `muted`, `solo` and `balance` when they are at their default, so those three names are absent from the whole table, even where section 2 lists them (`balance` on `Layer` / `AudioSegment` / `MIDISegment`; `muted` / `solo` on `PluginAudioSource`, `KeyboardMIDISource`, `GroupMIDISource`; `muted` on `HardwareAudioSource`). Only keys named in section 2 are required; none is invented.
2. The `Effect` state is a disjunction: `dictionaryRepresentation` (31) or `resourcePath` (2). The table requires one of the two, and the refusal names both: `missing 'dictionaryRepresentation' or 'resourcePath'`.

**Per-type notes**
- `Object` (the key/value store): its entry is empty on purpose. Its keys are data-dependent (`<ActionType>__<target>_<param>_0`, for example `Adjust_Effect_Parameter__4879_9_0`) and belong to one project's own actions. A row that is an empty store passes.
- `GroupAudioSource`: required keys are `group`, `targets`, `monitor`, `gain`. A real export also shows `hidden` and `sends` in all 6 instances, but these are not required, so a row missing `hidden` is accepted.
- `Project`: required keys are its nine scalar keys. The refs it holds are not required, and `currentScene` is legitimately absent in a project with no page.

**Refusal messages.** Each refusal leaves the file byte-identical, with no new backup.

```
create: the new 'Group' row is missing 'color', 'outputConfigurations', 'tracks' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Scene' row is missing 'orientation', 'playGroups' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Track' row is missing 'frame', 'layers' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Effect' row is missing 'windowVisible' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Effect' row is missing 'dictionaryRepresentation' or 'resourcePath' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'AudioBus' row is missing 'sends', 'title' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'ButtonWidget' row is missing 'color', 'state' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Clock' row is missing 'tempo' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'MasterOutputChannel' row is missing 'gain' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'SteppedDialWidget' row is missing 'count' (see docs/file-format/new-objects.md §2). Nothing written.
create: the new 'Project' row is missing 'mixerCollapsedGroups' (see docs/file-format/new-objects.md §2). Nothing written.
create_project: the #1 'Clock' row is missing 'beatsPerBar' (see docs/file-format/new-objects.md §2). Nothing written.
no key inventory for the type 'Frobnicator' (docs/file-format/new-objects.md §2). Nothing written.        <- a type not in the table fails closed
```

Missing keys are listed alphabetically (the table itself keeps the section 2 column order). One bad row stops the whole payload: a complete `Scene` next to an incomplete `Group` is not written either.

**Coverage.** `REQUIRED_KEYS` covers all 34 `CREATE_TYPES`. 0 of 987 rows of a real Loopy export are refused (no type's required set exceeds what every real instance carries). 0 default-omitted keys are in the table. Renaming an existing row is still allowed, and a plain-array `tracks` (the other encoding) is accepted.

## 7. Colour delete and move

The top-level `deletedGroups` key (also sent as `mixer.deletedGroups`, the transport alias the server allow-list forwards) is a list. Each entry is one of:

- `"<Group id>"` or `<Group id>`: the empty-colour-only path. Any clip, source target, MIDI destination, send/effect link or action Subject is named in the refusal and blocks the Push.
- `{"id": "<Group id>", "mode": "delete"}`: delete the colour and all its clips.
- `{"id": "<Group id>", "mode": "move", "to": "<Group id>"}`: move its clips to another colour. `to` must be a different Group that survives this Push.

Everything is computed in one `make_plan` before the backup, so a refusal leaves the file byte-unchanged and creates no backup. In the one Push:

- **delete:** every clip's `Track` + `Layer` + `AudioSegment`/`MIDISegment` + `TrackPlaybackSequenceTrack` (and its segments) row is removed. Refs to those rows are dropped from `Scene.tracks`, `Sequence.sequenceTracks` and anywhere else in SQLite. Refs to the old Group in source `targets`, `monitorThroughTargets`, `destinations` and `group` are cleared.
- **move:** the clips stay. Their refs are appended to the destination Group's `tracks` (a `{"_type":"Set",…}` wrapper), and every Group ref to the old Group is re-pointed to `to`.
- **both:** the old Group row and its `Project.groups` / `mixerChannelsOrder` refs are removed. `_no_dangling` over all SQLite objects must pass. Control-profile action Subjects aimed at the deleted rows are kept and counted in the report line `Profile orphan count: N action Subject(s) still point at deleted clip/colour objects …`.

**Refusals:** a non-Group id; a Group also in the widget `deleted` list; a colour delete combined with a `mixer.order` strip-order rewrite; a duplicate Group; a bad mode; a missing, invalid or deleted `to`; and the non-empty dependents of the empty-colour-only path. The right-click dialog stages nothing on Cancel, so no Push, backup or file change happens.

## 8. Rotary encoder widget

`added` can create `{"kind": "rotaryencoder", "page": 0, "frame": [x,y,w,h], "color": "#rrggbb"}`. The real `RotaryEncoderWidget` row (#139 in the real base) carries only `color` and `frame`. It renders as a knob in the editor canvas and the board preview.

## 9. Not yet supported

- **Audio content.** An `AudioSegment` needs a file in `Resources/<stem>.aiff|.m4a` and an entry in `Resources.plist`. `PluginAudioSource` / `PluginMIDISource` need a `Resources/<file>.moduleState`. The Push rewrites only `Project.sqlite`, so this needs a wrapper writer that can add zip entries and knows how `Resources.plist` is ordered. `MIDISegment` may be self-contained (`midiData` inline; 4 of 5 in the reference export name no file), which is unverified.
- **Interface and MIDI setup.** `HardwareAudioSource`, `CoreMIDISource`, `PluginAudioSource`, `GroupAudioSource`, `AudioBusAudioSource`, `AudioBus`, `AudioBusSend` and the MIDI destinations can be created by the generic path (they are plain rows), but their values are device-specific. `outputConfigurations` / `inputConfigurations` are keyed by audio-interface channel names that only exist on the device. A template with no interface is what the editor can write without device knowledge; anything else needs Loopy's own naming.
- **Semantic completeness beyond key presence.** `_no_dangling` covers reference structures, and section 6 covers key presence. Neither checks values or encodings, and a sentinel row that is complete in one list encoding but wrong in the other is accepted. Catching that would need a writer-level type check.

## 10. Known limits and unverified Loopy behaviour

Nothing written by this path has been confirmed as accepted by Loopy itself. The following are not verified:

1. **Wrapper acceptance.** The wrapper is hand-made: `Info.plist` (3 keys), a 4-line SQLite schema, an empty `Resources.plist`, a 1x1 `Thumbnail.jpg`, and a profile written by `lp_plist.dumps`. Any of these could be rejected by Loopy.
2. **Zip writer.** The wrapper entries are written by Python's `zipfile`. Content pushes repack the file through `lpproj_zip`, so a created file is partly Loopy-style and partly Python-style.
3. **Re-save behaviour.** Whether Loopy re-saves a file the editor wrote, and what it normalises. Compare size or hash, never a date.
4. **Empty `tracks` Set on a colour.** No colour in the reference export has one. The mechanism creates it empty first, then adds the clip.
5. **A clip with no layers.** 83 of the reference export's 94 tracks have `layers: []`, so it is well attested, but a clip that never had a layer may differ. Likewise a `TrackPlaybackSequenceTrack` with no segments is well attested (93 of 94).
6. **Minimal `Project` defaults.** `storedUserDefaults: {}`, `activeControlProfileNames` as an empty Set, `mixerChannelsOrder` as `[master, colour]`, `outputConfigurations: {}` on a colour, `auxiliaryOutputBuses: []`. Loopy may expect real defaults.
7. **Borrowed effect state.** The `Effect` plugin state is copied from a real built-in ParametricEq instance (956 base64 chars). A plugin blob cannot be invented; a new plugin identity needs the plugin library (`docs/file-format/plugin-library.md`).
8. **No `Resources/` folder and no hardware profiles** in synthesised files.
9. **Hidden inputs.** The three inputs and three MIDI sources are `hidden: true` in the reference export and stay that way (copied verbatim), so they may not appear as mixer strips until unhidden in Loopy.
10. **Recording source.** Which input a new clip records from is Loopy's own default; no `Track` or `Group` row in the reference export stores a recording source. Behaviour with the AMS-44 connected versus disconnected is unverified.
11. **Emptied keys.** Whether empty `targets` / `monitorThroughTargets` Sets, empty `pre`/`postFaderEffects` lists, and missing input effects are harmless.
12. **`identifier` matching.** Whether `identifier` values are matched by id or by name. The values are device-specific.
13. **`mixerChannelsOrder`.** Whether it is load-bearing or display-only, and whether Loopy repairs a different order. The reference export groups its 53 strips by section.
14. **`AudioUnitMIDIDestination` `816459842-…`.** It may name a plugin that a new project does not contain; whether Loopy ignores it or shows a dead destination is unknown.
15. **Clip completeness.** A clip carries only its always-keys (no `duration`, `reverse`, …).
16. **Colour `outputConfigurations`.** Whether a colour needs an entry; the skeleton value is `{}`.
17. **Required keys.** Which section 2 keys Loopy actually requires. "Always present" in section 2 is evidence, not proof.
18. **`balance`.** `Layer` / `AudioSegment` / `MIDISegment` `balance` is present in every instance of the reference export but is not required by the check. If Loopy needs it, the check will not catch its absence.
19. **Page-side `pageUid`.** Forwarding from the served page is not exercised in a browser.
20. **Appends into other lists.** Appends into lists other than `Project.scenes` use the same code path (`_list_edit` on the running raw) and are not separately tested.
