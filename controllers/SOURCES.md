# Controller map sources

Made 2026-11-24 by step `20_controller_maps`. One JSON per device in this folder. Confidence per device is in each file under `confidence`.

## S1 - Akai APC Key 25 mk2 Communications Protocol v1.1 (official PDF)
- Location: https://cdn.inmusicbrands.com/akai/attachments/APC%20Key%2025%20mk2%20-%20Communication%20Protocol%20-%20v1.1.pdf
- Used for: pad note numbers 0-39, button note numbers 0x40-47 / 0x51-56 / 0x5B / 0x5D, LED behaviour by status byte, 128-colour velocity table, single-LED values
- How I read it: full text extracted with pdftotext and read

## S2 - Samuel's own Pass11 project file: tests\Lp8x5_Test_LABPass11.lpproj, Control Profiles (APC + nanoKONTROL2) and Project.sqlite
- Location: Loopy Pro test project Lp8x5_Test_LABPass11.lpproj (author's own file, not published)
- Used for: knob CC48-55, what each control does in the template
- How I read it: copied to a scratch folder, decoded with a script; read-only

## S3 - Korg nanoKONTROL2 default CC-mode map
- Location: Korg nanoKONTROL2 MIDI implementation TXT on korg.com (not opened); numbers from my memory + confirmed partly by S2
- Used for: knobs CC16-23, transport CC41-45, marker CC60-62
- How I read it: NOT opened

## S4 - Akai MPD232 User Guide (v1.x English section of MPD232_me.pdf)
- Location: https://www.la-bs.com/Objets/MPD232_me.pdf
- Used for: control counts, banks, what each control type can send, channels, LED colours
- How I read it: English pages read

## S5 - Spectrasonics Omnisphere 3 Hardware Guide: MPD232 page
- Location: https://support.spectrasonics.net/manual/Omnisphere3HW/3/en/topic/setting-up-the-mpd232
- Used for: partial hint of Preset 1 CC numbers (secondary source)
- How I read it: search snippet only

## S6 - IDEA_02_MPD232_M1.md and mockups (Samuel's earlier layout idea)
- Location: IDEA_02_MPD232_M1.md (author's own layout notes, not published)
- Used for: planned use per bank
- How I read it: first ~60 lines

## S7 - Novation Circuit Tracks Programmer's Reference Guide v3 (official)
- Location: https://fael-downloads-prod.focusrite.com/customer/prod/downloads/circuit_tracks_programmer_s_reference_guide_v3.pdf
- Used for: channels, drum notes, drum CCs, macro CCs, project control, patch/project select
- How I read it: pp.1-13 extracted and read

## S8 - Novation Circuit Tracks user guide / appendix
- Location: https://userguides.novationmusic.com/hc/en-gb/articles/25494477003154-Circuit-Tracks-appendix
- Used for: pointer only
- How I read it: search snippet only

## S9 - CONTINUUM_MIDI.md (Samuel's Slim21 file; cites Haken Continuum Fingerboard User Guide §14.3, §15.1)
- Location: CONTINUUM_MIDI.md (author's own Slim21 notes, not published)
- Used for: macros CC12-17, rounding CC25, FX CC24, presets
- How I read it: via summary only

## Confidence per device

- **Akai APC Key 25 mk2**: high for pads/buttons/LEDs (Akai PDF + Pass11 file agree); medium for Stop-All LED; low for Shift, keybed, sustain
- **Korg nanoKONTROL2**: high: faders CC0-7, S CC32-39, M CC48-55, R CC64-71, TRACK ◄/► CC58/59, CYCLE CC46 are confirmed by the Pass11 profile; knobs CC16-23 and PLAY/STOP/REW/FF/REC/MARKER are the Korg defaults from memory and not confirmed by a document I could open (medium-high)
- **Haken Continuum Slim21**: high (copied from Samuel's own CONTINUUM_MIDI.md, which cites Haken user guide §14.3, §15.1). Firmware version not checked. I read that file only through a summary, so re-check numbers there before building.
- **Akai MPD232**: STRUCTURE high (official user guide); FACTORY NUMBERS NOT FOUND. The per-preset note/CC table lives in Akai "MPD232 Preset Documentation" which I could not download. Everything else here is what each control CAN send.
- **Novation Circuit Tracks**: high for everything cited from the official Programmer's Reference Guide v3 (PDF text extracted, page numbers noted); gaps listed below
