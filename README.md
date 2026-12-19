# GemDAW

> **Project history**:
> This project was originally called Looproom.

## Where we stand.
- AI is how this project is made, use it, don't use it, doesn't matter.
- Has no 'AI Agent' inside.

A free DAW-like application for Android.

GemDAW is an Android DAW-like app for creating beats, arranging patterns, and creating sounds with built-in instruments and effects.

> **Status**: Release candidate. Some features and layouts may change.

> **Latest release**: 1.0.0.0-rc71

> **Project version**: 1.0.0.0-rc73

## Features

### Make beats (Beat tab)
- Every new project gets 11 drums.
- With alternate variants for some samples.
- Crop samples to fit your beat.
- Automatically trim leading and trailing silence from built-in and imported samples.
- Use the pattern ruler to set a playback start point or drag a loop range (with Loop enabled).
> Samples are automatically trimmed, fully silent files are unchanged.

### Piano roll (Notes tab)
- Play notes using the on-screen piano keys.
- Copy, cut, and paste notes.
- Select, move, and stretch notes.
- Use the pattern ruler to set a playback start point or drag a loop range (with Loop enabled).
- Supports external keyboards connected through USB OTG.
> A keyboard is recommended for playing notes. Not compulsary, the app still works.

### Song arrangement (Song tab)
- Arrange patterns in a grid, each pattern gets its own track. (Can be muted/unmuted.)
- Use the **Hand** button from the bottom dock to move around the layout.
- Optional Song mousepad to move (toggle in settings), can be repositioned with its handle in the corner, resets to the default position when switching between portrait/landscape.
> The layout may change in future releases.

### Mixing (Mix tab)
- Adjust track volumes in a mixer inspired by real-world mixing desks, adjusted to your fingers.
- View live audio feedback beside track volume.
- Use built-in mixing/mastering effects, including GemDelay and Gem Beat.
- Gem Beat applies editable, beat-synced time and volume curves to a channel.
- Insert order per track: EQ → Chorus → Blood Overdrive → GemDelay → Gem Beat → Reverb → Compressor → fader.
> The layout is planned to be changed in future releases.

### Samples and plugins (Browser tab)
- Add built-in samples through the browser.
- Add built-in plugins from the browser's bottom dock.
> We can't use Windows/Linux/macOS plugins, make an issue on which plugin you want cloned.

### Projects and MIDI (File tab)
- Import and export GemDAW projects from the **File** menu.
- Export songs/patterns as .mp3, .wav, .m4a, .flac and .ogg
- Import MIDI files.
> Exporting MIDI files is planned.

### Additional settings (Settings tab)
- OLED mode: pure #000000 surfaces with the normal colours, and lighter grid lines so the piano roll stays readable.
- Replace **Hand** button on Song tab with a mousepad-like square.
- Offers using ANGLE as the main OpenGL driver. (App restart required.)
> **WARNING**: USING ANGLE IS ***EXPERIMENTAL*** TERRITORY, LIKE WALKING ON THIN ICE, IT MAY AFFECT HOW THE APP BEHAVES, IT MAY PERFORM WELL ON SOME DEVICES BUT MOST DON'T ENDORSE IT WELL.

### Credits (a tab)
- Click it for funnies.

### Extra support
- Supports decimal BPM values. (Most DAWs don't.)
- Supports keyboards connected thru OTG connections.

## RC73 workflow improvements

- Project Hub for session naming, tempo, arrangement length and project notes.
- Recovery snapshots that can include embedded audio when the browser storage budget allows; IndexedDB autosave remains the primary save path.
- Named project checkpoints and mixer scenes for safer revisions and mix recall.
- Layered recording sets for grouping separate passes, auditioning takes and choosing an active lane without replacing earlier recordings.
- Track manager with instrument creation, duplication, grouping and track reordering that preserves MIDI channel assignments.
- Arrangement markers, a searchable command palette, a consolidated Tools panel, keyboard shortcut guide and contextual workflow notes.
- MIDI humanization, strength-based quantization, legato cleanup and scale correction.
- Native C/WASM audio analysis for peak, RMS, true peak, stereo correlation and non-destructive silence trimming.
- Media analysis, effect presets, export profiles, project health checks, accessibility options and focus workspace.
- Browser search, sample favourites and recently previewed items.

## Included plugins

### Mixing and mastering
- **GemDelay** — Tempo-synced stereo delay with normal, invert and ping-pong feedback.
- **Gem Beat** — Beat-synced time and volume mapping with editable curves, preset slots, trigger/position sync, hold capture, and high-quality resampling.
- **GemVerb** — Smart reverb.
- **GEM60CHORUS** — Remade JUNO 60 CHORUS, based on documentation, no reverse engineering required.
- **Gem Blood Overdrive** — Real-time audio distortion.
- **Gem Quantisizer** — Real-time audio equalizer.
- **Gemmie Compressor** — Real-time compressor/limiter.

### Instruments
- **GEM-X1987** — DX7 implementation with `.syx` file import support.
- **GEMMIE DX10** — Reimplementation of Paul Kellett’s DX10 synth.
- **Gemmie Slap M1** — Slap bass instrument.
- **GemBass** — Three-oscillator monophonic bass synth with a resonant filter, pluck envelope and three-band tone controls.
- **GEM SF PLAYER** — Plays SoundFont 2 files.
- **3x-Gem** — Three-oscillator synth, best used with chorus.

## Installation

Download the latest APK from the [Releases](https://github.com/cannot4071-hub/GemDAW/releases) page and install it on your Android device.
> GemDAW is still in release candidacy, a pre-alpha stage, please report issues and feature requests.

---

What does GemDAW offer?
I don’t know either, let’s find out together. Yeah?
