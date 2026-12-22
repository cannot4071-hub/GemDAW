/* Compact, block-based PCM storage for the browser render cache. */
#include <stdint.h>

#define EXPORT(name) __attribute__((export_name(name)))
#define CACHE_FRAMES 2048

static float input[CACHE_FRAMES * 2];
static float output[CACHE_FRAMES * 2];
static uint8_t packed[CACHE_FRAMES * 6];

static int finite_float(float value) {
  union { float f; uint32_t u; } bits = { value };
  return (bits.u & 0x7f800000u) != 0x7f800000u;
}

static float abs_float(float value) {
  union { float f; uint32_t u; } bits = { value };
  bits.u &= 0x7fffffffu;
  return bits.f;
}

EXPORT("input") uint32_t cache_input(void) {
  return (uint32_t)(uintptr_t)input;
}

EXPORT("output") uint32_t cache_output(void) {
  return (uint32_t)(uintptr_t)output;
}

EXPORT("packed") uint32_t cache_packed(void) {
  return (uint32_t)(uintptr_t)packed;
}

EXPORT("measure") float cache_measure(int32_t frames) {
  if (frames < 0 || frames > CACHE_FRAMES) return -1.0f;
  float peak = 0.0f;
  for (int32_t i = 0; i < frames * 2; ++i) {
    float v = input[i];
    if (finite_float(v) && abs_float(v) > peak) peak = abs_float(v);
  }
  return peak;
}

EXPORT("encode") int32_t cache_encode(int32_t frames, float scale) {
  if (frames < 0 || frames > CACHE_FRAMES || !finite_float(scale) || scale < 0.0f)
    return 0;
  for (int32_t i = 0; i < frames * 2; ++i) {
    float v = finite_float(input[i]) ? input[i] : 0.0f;
    float q = scale > 0.0f ? v / scale : 0.0f;
    int32_t sample = (int32_t)(q >= 0.0f ? q + 0.5f : q - 0.5f);
    if (sample > 8388607) sample = 8388607;
    if (sample < -8388608) sample = -8388608;
    uint32_t bits = (uint32_t)sample;
    const int32_t at = i * 3;
    packed[at] = (uint8_t)bits;
    packed[at + 1] = (uint8_t)(bits >> 8);
    packed[at + 2] = (uint8_t)(bits >> 16);
  }
  return frames * 6;
}

EXPORT("decode") int32_t cache_decode(int32_t frames, float scale) {
  if (frames < 0 || frames > CACHE_FRAMES || !finite_float(scale) || scale < 0.0f)
    return 0;
  for (int32_t i = 0; i < frames * 2; ++i) {
    const int32_t at = i * 3;
    uint32_t bits = (uint32_t)packed[at] |
                    ((uint32_t)packed[at + 1] << 8) |
                    ((uint32_t)packed[at + 2] << 16);
    int32_t sample = (bits & 0x800000u) ? (int32_t)(bits | 0xff000000u)
                                        : (int32_t)bits;
    output[i] = (float)sample * scale;
  }
  return frames;
}
