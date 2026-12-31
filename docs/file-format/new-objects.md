# Creating new objects in a Loopy Pro .lpproj

This manual lists what a valid new object in a Loopy Pro `.lpproj` needs: the file wrapper, the keys and list entries for each of the 34 object types, the list and reference traps, and how ids work. All rules were measured on one sample project (987 objects, 34 types, Loopy Pro build 725). Loopy itself has not validated any hand-built object; see §8 for what that means.

---

## 1. The wrapper: what a `.lpproj` is, and what the Push can reach

A `.lpproj` is a zip with 47 entries in three groups:

| Entry | Size | What it holds | Can the Push write it? |
|---|---|---|---|
| `Project.sqlite` | 958,464 B | **all 987 objects** (`objects`: id, type, contents) + `meta` (one row: `sequence = 10533`) | **yes** (the only thing it rewrites, plus a controller profile) |
| `Control Profile.lpcontrolprofile/Internal.Internal.controllerprofile` | 704,462 B | the on-screen actions | yes |
| 7 more `Control Profiles/*.controllerprofile` | 1–53 KB each | APC / nano hardware bindings | yes (only for widget-delete clean-up) |
| `Info.plist` | 322 B | `Build` = "725", `Date`, `Version` = 0 | **no** |
| `Resources.plist` | 1,698 B | a **list of 26 resource file names** | **no** |
| `Thumbnail.jpg` | 93,600 B | the project's preview image | **no** |
| `Resources/` | 26 real + 9 `Cached/…` | 22 `.aiff`, 9 `.m4a` (audio), 4 `.moduleState` (plugin state) | **no** |

Consequences:
- A new object whose data lives **outside** `Project.sqlite` is out of reach today. An `AudioSegment` needs a new audio file in `Resources/` **and** an entry in `Resources.plist`. A `PluginAudioSource` / `PluginMIDISource` needs a `.moduleState` file. A `MIDISegment` looks self-contained (`midiData` is an inline `Data` blob, and 4 of its 5 `resourceId`s name no file at all). **[unknown]** whether a new one needs a resource entry.
- `AudioSegment.resourceId` is a file **stem without extension** (`C113C0F7-…`); the file is `<stem>.aiff` / `<stem>.m4a`. 22 of 22 AudioSegments resolve to exactly one file. The 9 `Resources/Cached/* #1.08677x.m4a` entries are Loopy's time-stretched renders and are **not** listed in `Resources.plist`.
- `Info.plist` has three keys. `Date` is what the editor's stale check compares. A hand-built file keeps Loopy's own `Date`. **[unknown]** whether Loopy cares that `Date` does not match its own clock.
- `Thumbnail.jpg` is a 93 KB JPEG. **[unknown]** whether a project without one is accepted (Loopy always writes one).

## 2. Per-type inventory (34 types)

`editor/lib/lp_push05.py` enforces this list. `REQUIRED_KEYS` mirrors the `always` column of the table below (34 of 34 types). `muted` / `solo` / `balance` are never required, and an `Effect`'s state accepts `dictionaryRepresentation` **or** `resourcePath`. `make_plan`, `create_project` and `validate` refuse a new row that is missing one of the required keys, name the keys, and write nothing (see `docs/file-format/create-path.md`).

`always` = present in **every** instance of that type in the sample project. This is the best available proxy for "required", with one caveat: **Loopy omits keys that equal a default**. For example, `muted` / `solo` / `balance` are absent on strips when false or zero. So "always present" is evidence, and "sometimes present" does **not** mean optional. Later projects (v0.20.007) showed four types with fewer keys, so `REQUIRED_KEYS` asks for less than the table there: a `Group` without `outputConfigurations`, `mutedBySolo`, `postFaderEffects`, `name`; an `AudioBus` without `outputConfigurations`, `mutedBySolo`, `postFaderEffects`; a `HardwareAudioSource` of only `sends`, `gain`, `hidden`, `enabled`; a `PluginAudioSource` without `monitorThroughTargets`, `monitor`, `inputMuted`, `mutedBySolo`.

Refs are written `{"_type":"X","_value":id}`. A **weak** ref adds `"_weak":true` and is the back-pointer of a parent/child pair (the parent holds the strong list).

| Type | n | Always present (must carry) | Object refs it holds | Attached to (what must be updated) |
|---|---|---|---|---|
| `Project` | 1 | `version`, `storedUserDefaults{}`, `activeControlProfileNames` **Set[str]**, `mixerCollapsedGroups` int, `mixerCollapsedSections` int, `mixerScrollOffset`, `mixerVisibleCollapsedItems` arr[str], `lastConnectedAudioInterface`, `auxiliaryOutputBuses` arr[empty] | `scenes`, `groups`, `effects`, `audioBuses`, `audioSources`, `midiSources`, `mixerChannelsOrder`, `masterOutputChannel`, `clock`, `sequence`, `currentScene`, `keyValueStore` (all single refs or plain arrays) | — (the root) |
| `Scene` | 7 | `tracks` arr, `widgets` arr, `title`, `rows`, `columns`, `playGroups` arr[empty], `orientation` | `tracks`→Track, `widgets`→the 7 widget types; optional `previouslyPlayingTracks` **Set** | `Project.scenes` (append); `Project.currentScene` for a first page |
| `Group` (a colour) | 14 | `speed`, `volume`, `outputConfigurations{}`, `tracks` **Set**, `mutedBySolo`, `postFaderEffects` arr, `sends` arr, `color`, `gain`, `inputGain`, `rate`, `name` | `tracks`→Track, `preFaderEffects`/`postFaderEffects`→Effect, `sends`→AudioBusSend, optional `previouslyPlayingTracks` **Set** | `Project.groups` (append), `Project.mixerChannelsOrder` (insert among the colours) |
| `Layer` | 23 | `volume`, `enabled`, `segments` arr, `balance`, `track` (**weak**) | `segments`→AudioSegment / MIDISegment, `track`→Track | `Track.layers` (append) |
| `Track` (a clip) | 94 | `volume`, `speed`, `layers` arr, `frame` Rect, `renderedPitch`, `gain`, `sends` arr, `loop`, `renderedSpeed`, `rate`, `pitch` | `layers`→Layer | `Scene.tracks` (append), `Group.tracks` (**Set**), **plus** a `TrackPlaybackSequenceTrack` in `Sequence.sequenceTracks` |
| `TrackPlaybackSequenceTrack` | 94 | `track`, `segments` arr | `track`→Track, `segments`→…Segment | `Sequence.sequenceTracks` (append) |
| `TrackPlaybackSequenceTrackSegment` | 1 | `start`, `duration` | — | `TrackPlaybackSequenceTrack.segments` |
| `AudioSegment` | 22 | 14 keys: `volume`, `balance`, `enabled`, `offset`, `duration`, `resourceId`, `resourceSubregion` TimeRange, `rampStart`/`rampEnd`, `precedingRampDuration`, `followingRampDuration`, `originalTempo`, `layer` (**weak**) | `layer`→Layer | `Layer.segments`; **needs an audio file** (§1) |
| `MIDISegment` | 5 | `volume`, `balance`, `enabled`, `offset`, `duration`, `originalLength`, `originalTempo`, `hasExternalResource`, `midiData` Data, `resourceSubregion` TimeRange, `layer` (**weak**) | `layer`→Layer | `Layer.segments` |
| `Sequence` | 1 | `enabled`, `hasEnabledLoop`, `sequenceTracks` arr | `sequenceTracks`→TrackPlaybackSequenceTrack | `Project.sequence` |
| `Clock` | 1 | `isDerivedFromInitialLoop`, `masterLength`, `beatsPerBar`, `loopRegionEnabled`, `tempo` | — | `Project.clock` |
| `ButtonWidget` | 171 | `frame` Rect, `title`, `state` int, `color` Color | — | `Scene.widgets` · **already creatable by the Push** |
| `SliderWidget` | 168 | `frame`, `type` int (1 = fader), `color`; `value`/`title` when non-default | — | `Scene.widgets` · already creatable |
| `SteppedDialWidget` | 34 | `frame`, `color`, `title`, `count` | — | `Scene.widgets` · already creatable |
| `ButtonGridWidget` | 15 | `frame`, `titles{}` (index→string), `count`, `color` | — | `Scene.widgets` · already creatable |
| `XYPadWidget` | 4 | `frame`, `title`, `color`, `xValue`, `yValue`, `state` | — | `Scene.widgets` · already creatable |
| `TextWidget` | 13 | `weight`, `color`, `frame`, `title`, `size`, `autoSizeToContent`, `anchorPosition` | `anchor`→a widget (**weak**) | `Scene.widgets` · already creatable |
| `ClipSlicerWidget` | 1 | `frame`, `count`, `color`, `radioStyle` | — | `Scene.widgets` · already creatable |
| `AudioBus` | 17 | `outputConfigurations{}`, `sends` arr, `title`, `gain`, `mutedBySolo`, `postFaderEffects` arr | `sends`→AudioBusSend, `pre`/`postFaderEffects`→Effect | `Project.audioBuses` (append), `Project.mixerChannelsOrder` |
| `MasterOutputChannel` | 1 | `preFaderEffects` arr, `tracksGain`, `postFaderEffects` arr, `gain` | effect lists | `Project.masterOutputChannel`, `mixerChannelsOrder` |
| `Effect` | 33 | `hidden`, `enabled`, `windowVisible`, `presentationType`; state = `dictionaryRepresentation` (31) **or** `resourcePath` (2) | — | `Project.effects` (append), a strip's `pre`/`postFaderEffects` |
| `AudioBusSend` | 207 | `bus`, `position` int 0–3; `amount` when non-zero | `bus`→AudioBus | a strip's `sends` (append) |
| `HardwareAudioSource` | 3 | 16 keys incl. `outputConfigurations{}`, `inputConfigurations{}`, `targets` **Set**, `sends` arr, `gain`, `muted`, `inputGain`, `hidden`, `mutedBySolo`, `mutedAutomatically`, `inputMuted`, `pre`/`postFaderEffects`, `title` | `targets`→Group, `sends`→AudioBusSend, effect lists | `Project.audioSources`, `mixerChannelsOrder` |
| `PluginAudioSource` | 4 | 15 keys incl. `moduleName`, `moduleIdentifier`, `moduleUID`, `audioUnitIdentifier`, `audioComponentDescription`, `targets` **Set**, `monitorThroughTargets` **Set**, `outputConfigurations{}`, `gain`, `muted`, `solo`, `monitor`, `inputMuted`, `mutedBySolo`, `sends`; state = `state` Data or `resourcePath` | `targets`/`monitorThroughTargets`→Group, optional `outputBusDestinations` **Set** | `Project.audioSources`, `mixerChannelsOrder` |
| `AudioBusAudioSource` | 1 | `sends` arr, `bus`, `monitor`, `targets` **Set**, `hidden`, `gain` | `bus`→AudioBus, `targets`→Group | `Project.audioSources` |
| `GroupAudioSource` | 13 | `group`, `targets` **Set**, `monitor`, `gain` (+ resample settings) | `group`→Group, `targets`→Group | `Project.audioSources` |
| `KeyboardMIDISource` | 3 | `hidden`, `gain`, `windowVisible`, `presentationType`, `muted`, `mutedBySolo`, `keyboardOffset`, `destinations` arr | `destinations`→…MIDIDestination | `Project.midiSources`, `mixerChannelsOrder` |
| `CoreMIDISource` | 4 | `hidden`, `gain`, `identifier`, `type`, `name`, `destinations` arr | `destinations`→AudioUnitMIDIDestination | `Project.midiSources`, `mixerChannelsOrder` |
| `PluginMIDISource` | 2 | `hidden`, `gain`, `muted`, `moduleName`, `moduleIdentifier`, `moduleUID`, `audioUnitIdentifier`, `audioComponentDescription`, `destinations` arr, state (`resourcePath`) | `destinations`→…MIDIDestination | `Project.midiSources`, `mixerChannelsOrder` |
| `GroupMIDISource` | 5 | `group`, `gain`, `muted`, `hidden`, `mutedBySolo`, `destinations` arr | `group`→Group, `destinations`→GroupMIDIDestination | `Project.midiSources`, `mixerChannelsOrder` |
| `GroupMIDIDestination` | 10 | `group`; `channel` / `targetChannel` when set | `group`→Group | a MIDI source's `destinations` |
| `AudioUnitMIDIDestination` | 9 | `targetIdentifier` str; `channel` / `targetChannel` / `enabled` when set | — (names an AU by its identifier string) | a MIDI source's `destinations` |
| `PluginMIDIDestination` | 5 | `targetIdentifier` str; `channel` when set | — | a MIDI source's `destinations` |
| `Object` (the key/value store) | 1 | 90 keys shaped `<ActionType>__<target>_<param>_0` (e.g. `Adjust_Effect_Parameter__4879_9_0`), values int/num or a `Value` blob | — | `Project.keyValueStore` (a single ref) |

### Traps

1. **Two list encodings for the same key name.** `tracks` is a **`{"_type":"Set","_value":[…]}`** on `Group` (14) but a **plain array** on `Scene` (7). Same for `previouslyPlayingTracks` (Set), `targets` / `monitorThroughTargets` / `outputBusDestinations` (Set) versus `preFaderEffects` / `postFaderEffects` / `sends` / `widgets` / `layers` / `segments` / `destinations` / `sequenceTracks` / `playGroups` (plain arrays). A writer must know which container it is editing. A generic "append a ref to a list" helper has to handle both.
2. **`_type` does not imply "reference".** `Rect`, `Color`, `Data`, `Value`, `TimeRange`, `Set`, `LPBeatQuantization`, `LPBasicBeatQuantization` are **value types**. Their `_value` can itself be a list of numbers (`frame`, `color`). A naive "every `{_type,_value}` is a ref" scanner invents edges, for example `SliderWidget.frame → Track`, which is nonsense: the frame is `[x,y,w,h]`.
3. **Weak refs mark the child→parent direction** (`Layer.track`, `AudioSegment.layer`, `MIDISegment.layer`, `TextWidget.anchor`). The strong list is on the parent (`Track.layers`, `Layer.segments`, `Scene.widgets`).

## 3. Ids, `meta.sequence`, and the page's provisional ids

- `meta` has **one** row: `sequence = 10533`, which equals the **highest object id** in the file. New objects take `sequence + 1`, and `sequence` must be raised. The Push already does this for widgets and Effects.
- The editor page's own ids (`MX.sequence + 1000 + nid` → 11533, 11534 …) **never reach the file**. The writer maps a uid to a real id for the action **key** and for the Scene widget list (`uid2id`, `mx_added`), and returns `new_ids` / `new_mixer_ids`. They are safe as page-side keys. Never persist them: 11533+ is a real id range a project can reach after about 1000 more objects.
- **Gap G1: uids in action Subjects are not mapped.** `Trigger Widget` with `subj: "#n1"` is written verbatim as `#n1`, a ghost target pointing at nothing. The action *key* (the widget whose gesture it is) is mapped, and so is the Scene list; Subjects are not. **Workaround:** two pushes. The first creates the widget and returns its real id. The second adds the action that names it. The fixture build script (not included) works this way.

## 4. What a new object needs: the recipe

1. the **row**: the "always" keys, with every ref resolved to a real id, and the right list encoding;
2. the **parent list** edit (`Scene.widgets` / `Scene.tracks` / `Group.tracks` / `Sequence.sequenceTracks` / `Layer.segments` / a source's destinations / a strip's sends / pre-post lists);
3. for the 12 types listed in `Project`, the **Project list** edit **and** the position in `Project.mixerChannelsOrder` (53 entries: midi sources → midi plugins → midi colours → AUv3 instruments → hardware inputs → colours → buses → master; the 14 colours appear there in the same order as `Project.groups`);
4. `meta.sequence` raised to the new maximum.

Evidence that a new object does **not** need: a `GroupAudioSource` per colour (13 of 14 colours have one), a `previouslyPlayingTracks` entry, a `mixerCollapsed*` change, or a key/value-store entry (all 90 store keys are per-action parameter values, not per-object data).

## 5. Creating a `Group` (a colour)

What the writer needs to create one, key by key:
1. **the row**: the 12 always-keys of a `Group`: `name` (str), `color` (a `Color` ref, `_value` = 4 numbers 0–1), `speed`, `volume`, `rate`, `gain`, `inputGain`, `mutedBySolo`, `outputConfigurations` (a dict, device-name → routing string; copy from an existing Group), `tracks` (**`{"_type":"Set","_value":[]}`**), `sends` (`[]`), `postFaderEffects` (`[]`), plus `muted`/`solo`/`balance`/`preFaderEffects` if the defaults are not wanted;
2. **`Project.groups`**: append the new ref (the array's order matches the colours' order in the mixer);
3. **`Project.mixerChannelsOrder`**: insert the ref after the last existing `Group` ref (in Loopy's own layout all 14 colours sit together, in `Project.groups` order);
4. **`meta.sequence`**: raise to the new id;
5. nothing else appears to be required: 13 of the 14 colours have a `GroupAudioSource` and one does not, so a resample source is optional; the key/value store holds per-action values only; `mixerCollapsedGroups` (int) and `mixerVisibleCollapsedItems` (list of strings) are UI state.

**Unknown / guessed:**
- whether Loopy accepts a colour whose `tracks` **Set is empty**. No colour in the sample project has an empty one, so the sample data cannot confirm it;
- whether a colour needs a matching `GroupAudioSource` (the sample suggests not);
- whether `Project.storedUserDefaults` or `activeControlProfileNames` care;
- whether a `Thumbnail.jpg` refresh or an `Info.plist` `Date` change is needed for creates. For edits it is not: the Push never touches either, and edited files open fine.

> **Update 2026-12-15 (round 1):** the writer now also creates an `AudioBus` (+ `Project.audioBuses` + `Project.mixerChannelsOrder`), an `AudioBusSend` (+ the owner's `sends`) and a new `HardwareAudioSource` (+ `Project.audioSources` + `Project.mixerChannelsOrder`), as a copy of a row Loopy wrote in the same project (see `docs/save-flow-api.md`, "Round 1 additions"). A bus needs no `AudioBusAudioSource`: in the two sample projects 1 of 17 listed buses has one. Not confirmed on the iPad yet. The section below is the older state.

## 6. What the Push can and cannot write

The Push can create exactly two types: widgets (7 kinds) and `Effect` rows. It can also rename a colour (`{"mixer":{"p":{"<id>":{"name":"…"}}}}`).

**Not reachable today:** a new `Group` (colour), a new `Scene` (page), a `Track` (clip), any audio (`Resources/` + `Resources.plist`), a new `AudioBus` / `MasterOutputChannel` / `AudioBusSend`, a new audio or MIDI source, a `PluginAudioSource` with its own state file, and a new `Effect` *with a plugin state of its own* (only a copy of an existing instance's blob).

The writer refuses these requests and writes nothing:

| Request | Result |
|---|---|
| `{"mixer":{"add":{"11534":{"t":"Group","name":"FIX-COL"}}}}` | refused: *"mixer: a new 'Group' object is not written yet (this slice adds effects only). Nothing written."* |
| `{"deleted":["7245"]}` (delete a colour) | refused: *"#7245 is not a widget in this file (clips can't be deleted in this step)"* |
| `{"mixer":{"p":{"7245":{"tracks":[]}}}}` | refused: *"mixer: #7245 (Group): 'tracks' is not a writable field here (writable: balance, gain, muted, name, post, pre, solo)."* |
| `{"mixer":{"p":{"7245":{"name":"RENAMED-COL"}}}}` | written (renaming a colour is in the whitelist) |

**Proposed payload extension for a create-object writer (not built):**
- `objects: [{type, json, uid?}]`: insert rows, resolve refs, raise `meta.sequence`;
- `lists: [{id, key, op:"append"|"remove", ref:[type,id], index?}]`: covers every parent list above and both list encodings;
- `projectLists: [{key, op, ref}]`: for the `Project` arrays;
- a **uid→id mapping applied to action Subjects** (gap G1).

Validation would have to add: no ref to a missing id anywhere (not just effects), a widget in exactly one Scene, a Track in exactly one Group **Set**, no duplicate ids, and `sequence >= max(id)`.

## 7. Test fixture built from existing capabilities

A fixture project can be built with no new writer capability. It uses only delete widgets, add widgets, write widget actions and patch an effect (blob swap), through the real Push. The build script is not included. It takes two pushes because of gap G1.

- **Push 1:** deletes all 32 widgets of page 6 (the setup page: 22 stepped dials + 10 attached text labels; 148 bindings / 149 actions go with them, and 0 actions on other widgets point at them). It adds 7 widgets with unique labels and their actions, and swaps two effect slots: `#4879` Turnado → ParametricEq (from `#4853`), and `#3594` BYOD → LowPass (from `#10082`, with `dropResource:true`).
- **Push 2:** adds `BTN-TRIG`'s action, because it names another new widget (gap G1): `Trigger Widget #10534`.

Expected result in the written file:
- objects: 987 → 962 (7 created, 32 deleted); `sequence` 10533 → 10540; new ids 10534–10540;
- page 6 (Scene `#2827`) holds exactly the 7 fixture widgets; the 32 old widgets, their 10 attached labels and their bindings are gone from `objects`, from `Scene.widgets` and from the profile (1196 → 1056 bindings); no action still points at a deleted widget;
- only three rows change (`#2827` the page, `#4879` and `#3594` the swaps), and only `Project.sqlite` and the Internal profile differ among the 47 zip entries; `integrity_check` is ok; the project re-opens as build 725.

| Widget | id | Gesture → action |
|---|---|---|
| `BTN-OPEN` | 10534 | Press → Open Effect `#4879` |
| `BTN-PARAM` | 10535 | Press → Adjust Effect Parameter `#4879:8` |
| `SLD-BOTH` | 10536 | Value → Adjust Effect Parameter `#4879:8` · Double-Tap → Open Effect `#4879` |
| `DIAL-PRESET` | 10537 | Stepped Value → Select Effect Preset `#4879` |
| `PAD-XY` | 10538 | Y-Value → Adjust Effect Parameter `#4879:8` · Hold → `#4879:9` |
| `BTN-TRIG` | 10539 | Press → Trigger Widget `#10534` |
| `BTN-BYOD` | 10540 | Press → Open Effect `#3594` |

Notes on the changed effects:
- `#4879` becomes a ParametricEq (its row changes only in its `dictionaryRepresentation` value).
- `#3594` becomes a LowPass and no longer references `Resources/40f31b780e94f8bf.moduleState`; the file stays in the zip, unreferenced.
- Actions targeting `#4879`: 45 → 49 (3 templates deleted with page 6, 7 added). Targeting `#3594`: 11 → 10 (2 deleted, 1 added).
- `DIAL-PRESET` still carries a Turnado preset list in its action parameters while the effect is now a ParametricEq. This is an expected parameter/preset mismatch, not a bug.

Manual check of the fixture in Loopy: open it and press `BTN-OPEN` (page 6): the Equalizer must open. Press `BTN-BYOD`: the low-pass must open. Press `BTN-TRIG`: it must behave like `BTN-OPEN`. Then re-save, and check that the editor still reads the re-saved file.

## 8. Trust: what a hand-built file can and cannot be trusted for

- A file built this way is a **valid zip with a valid SQLite** (`integrity_check` ok, same 47 entries in the same order, only the intended rows rewritten). It is **not** "a project Loopy made". Every rule in §2 is a *reading of one file produced by one build* (2.0.5 / 725). A hand-built object is a **hypothesis** about the format, and Loopy's reader is the only judge.
- The fixture (§7) **can** be trusted for testing the **behaviour** of things the editor already writes (widgets, their actions, an effect blob swap). Everything around the change is Loopy's own data, and the widgets it adds are built from key sets Loopy itself wrote.
- It **cannot** be trusted to show that a *new type* (colour, page, clip) is accepted. A failure there would be ambiguous: the new object, or Loopy's expectations?
- A **Loopy-made minimal project** is a better reference: about 5 minutes in Loopy (one page, 2 clips in 2 colours, 1 bus with a send, 1 effect, 1 MIDI device, 3–4 widgets with distinct gestures, then export). It is true by construction and answers "what does a valid X look like" for later questions, including the wrapper (thumbnail, `Resources.plist`, `Info.plist`) that a hand-built file can never author. Without it, every failure stays ambiguous, and the first genuinely new type cannot be validated at all without Loopy having written one first. Obtain it before building a create-object writer.

## 9. Open questions

1. Does Loopy accept a colour with an empty `tracks` Set? (no example in the sample project)
2. Does Loopy need `Thumbnail.jpg` / `Info.plist` `Date` touched after a create? (Edits do not need it; unknown for creates.)
3. Can a `MIDISegment` be created with inline `midiData` and no resource file? (4 of 5 have no file)
4. Is `Project.mixerChannelsOrder` order load-bearing, or is it display order only? (the sample is perfectly grouped)
5. Must a new `Track` get a `TrackPlaybackSequenceTrack` immediately, or only when it has content? (94 of 94 have one; 93 have no segments)
6. Does a new widget need a key/value-store entry when it carries an `Adjust … Parameter` action? (the store holds one key per such action; unknown whether Loopy creates it lazily)
