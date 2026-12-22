/* Small native WAV encoder used as an optional fast path by encoders.js. */
#include <math.h>
#include <stdint.h>
#include <string.h>

#define EXPORT(name) __attribute__((export_name(name)))

static uint32_t rng_state = 0x12345678u;
static uint32_t heap_next = 4096u;

EXPORT("alloc") uint32_t wav_alloc(uint32_t bytes) {
  if (!bytes) bytes = 4;
  heap_next = (heap_next + 7u) & ~7u;
  uint32_t p = heap_next;
  uint32_t size = (bytes + 7u) & ~7u;
  if (p > 16777216u - size) return 0;
  uint32_t needed = p + size;
  uint32_t current = __builtin_wasm_memory_size(0) * 65536u;
  if (needed > current) {
    uint32_t pages = (needed - current + 65535u) / 65536u;
    if (__builtin_wasm_memory_grow(0, pages) == (uint32_t)-1) return 0;
  }
  heap_next = needed;
  return p;
}

EXPORT("free") void wav_free(uint32_t p) {
  (void)p;
}

static uint32_t next_u32(void) {
  rng_state ^= rng_state << 13;
  rng_state ^= rng_state >> 17;
  rng_state ^= rng_state << 5;
  return rng_state;
}

static void put32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

static void put16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

static float clamp_sample(float x) {
  if (!isfinite(x)) return 0.0f;
  return x < -1.0f ? -1.0f : (x > 1.0f ? 1.0f : x);
}

static int32_t round_i32(float x) {
  if (x >= 2147483647.0f) return 2147483647;
  if (x <= -2147483648.0f) return -2147483648;
  return (int32_t)(x >= 0.0f ? x + 0.5f : x - 0.5f);
}

EXPORT("wav_size") uint32_t wav_size(uint32_t frames, uint32_t channels,
                                     uint32_t bits, uint32_t floating) {
  if (!frames || !channels || channels > 8) return 0;
  uint32_t bytes = bits / 8;
  if ((bits != 8 && bits != 16 && bits != 24 && bits != 32) ||
      (floating && bits != 32 && bits != 64) ||
      frames > 0x1fffffffu / (channels * bytes)) return 0;
  uint32_t data = frames * channels * bytes;
  return (floating ? 58 : 44) + data;
}

EXPORT("wav_encode") uint32_t wav_encode(uint32_t interleaved_ptr,
                                         uint32_t frames,
                                         uint32_t channels,
                                         uint32_t sample_rate,
                                         uint32_t bits,
                                         uint32_t floating,
                                         uint32_t dither,
                                         uint32_t output_ptr) {
  const float *input = (const float *)(uintptr_t)interleaved_ptr;
  uint8_t *out = (uint8_t *)(uintptr_t)output_ptr;
  uint32_t size = wav_size(frames, channels, bits, floating);
  if (!input || !out || !size) return 0;

  uint32_t data_size = frames * channels * (bits / 8);
  uint32_t header = floating ? 58u : 44u;
  memset(out, 0, size);
  memcpy(out, "RIFF", 4);
  put32(out + 4, header - 8 + data_size);
  memcpy(out + 8, "WAVEfmt ", 8);

  if (floating) {
    put32(out + 16, 18);
    put16(out + 20, 3);
  } else {
    put32(out + 16, 16);
    put16(out + 20, 1);
  }
  put16(out + 22, (uint16_t)channels);
  put32(out + 24, sample_rate);
  uint32_t block_align = channels * (bits / 8);
  put32(out + 28, sample_rate * block_align);
  put16(out + 32, (uint16_t)block_align);
  put16(out + 34, (uint16_t)bits);

  uint32_t payload = header;
  if (floating) {
    put16(out + 36, 0);
    memcpy(out + 38, "fact", 4);
    put32(out + 42, 4);
    put32(out + 46, frames);
    memcpy(out + 50, "data", 4);
    put32(out + 54, data_size);
  } else {
    memcpy(out + 36, "data", 4);
    put32(out + 40, data_size);
  }
  if (floating) payload = 58;

  uint32_t max_int = 1u << (bits - 1);
  for (uint32_t i = 0, o = payload; i < frames * channels; ++i, o += bits / 8) {
    float x = clamp_sample(input[i]);
    if (floating) {
      if (bits == 32) memcpy(out + o, &x, 4);
      else { double d = x; memcpy(out + o, &d, 8); }
    } else if (bits == 8) {
      float v = x * (float)max_int;
      if (dither) v += ((next_u32() >> 8) / 16777216.0f) - ((next_u32() >> 8) / 16777216.0f);
      int32_t k = round_i32(v);
      if (k > 127) k = 127;
      if (k < -128) k = -128;
      out[o] = (uint8_t)(k + 128);
    } else if (bits == 16) {
      float v = x * (float)max_int;
      if (dither) v += ((next_u32() >> 8) / 16777216.0f) - ((next_u32() >> 8) / 16777216.0f);
      int32_t k = round_i32(v);
      if (k > 32767) k = 32767;
      if (k < -32768) k = -32768;
      put16(out + o, (uint16_t)(int16_t)k);
    } else if (bits == 24) {
      float v = x * (float)max_int;
      if (dither) v += ((next_u32() >> 8) / 16777216.0f) - ((next_u32() >> 8) / 16777216.0f);
      int32_t k = round_i32(v);
      if (k > 8388607) k = 8388607;
      if (k < -8388608) k = -8388608;
      uint32_t u = (uint32_t)k;
      out[o] = (uint8_t)u;
      out[o + 1] = (uint8_t)(u >> 8);
      out[o + 2] = (uint8_t)(u >> 16);
    } else {
      int32_t k = round_i32(x * 2147483647.0f);
      put32(out + o, (uint32_t)k);
    }
  }
  return size;
}
