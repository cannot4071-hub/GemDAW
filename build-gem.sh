#!/bin/sh
# Builds the C plugins to WebAssembly (needs clang, lld, wasi-libc, libclang-rt-dev-wasm32).
set -e
cd "$(dirname "$0")"
for u in "1 gem60chorus" "2 gemmie" "3 gemq" "4 gemverb"; do
  set -- $u
  clang --target=wasm32-wasi -O3 -fno-math-errno -std=c99 -Wall -DGEM_UNIT=$1 -nostartfiles -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 -o assets/$2.wasm native/gem.c -lm
done
clang --target=wasm32-wasi -O3 -fno-math-errno -std=c99 -Wall -nostartfiles -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 -o assets/gemdx10.wasm native/gem_dx10.c -lm

# GemBass (standalone monophonic instrument)
clang --target=wasm32-wasi -O3 -fno-math-errno -std=c99 -Wall -nostartfiles -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 -o assets/gembass.wasm native/gem_bass.c -lm

# Gem Blood Overdrive (standalone stereo insert)
clang --target=wasm32 -O3 -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -Wl,--initial-memory=131072 -Wl,--max-memory=16777216 -o assets/gemblood.wasm native/gem_blood.c

# GemDelay (standalone stereo insert)
clang --target=wasm32 -O3 -ffreestanding -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -o assets/gemdelay.wasm native/gem_delay.c

# Gem Beat (beat-synced stereo time/volume insert)
clang --target=wasm32 -O3 -ffreestanding -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -Wl,--initial-memory=8388608 -Wl,--max-memory=16777216 -Wl,-z,stack-size=65536 -o assets/gembeat.wasm native/gem_beat.c

# Sample DSP: WSOLA time-stretch, cubic resampling, and onset-based tempo detection
clang --target=wasm32-wasi -O3 -fno-math-errno -std=c99 -Wall -nostartfiles -Wl,--no-entry -Wl,--export-memory -Wl,--strip-all -Wl,-z,stack-size=131072 -o assets/sample_dsp.wasm native/sample_dsp.c -lm

# RC73 native MIDI editing helpers
clang --target=wasm32 -O3 -ffreestanding -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -Wl,--initial-memory=131072 -Wl,--max-memory=16777216 -o assets/gem_midi_math.wasm native/gem_midi_math.c

# Optional native WAV encoder fast path for encoders.js
clang --target=wasm32 -O3 -ffreestanding -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -Wl,--initial-memory=131072 -Wl,--max-memory=16777216 -o assets/wav_encoder.wasm native/wav_encoder.c -lm

# Block-based 24-bit PCM cache codec for cache.js
clang --target=wasm32 -O3 -ffreestanding -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export-memory -Wl,--initial-memory=131072 -Wl,--max-memory=16777216 -o assets/render_cache.wasm native/render_cache.c
