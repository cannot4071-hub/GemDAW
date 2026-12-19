/* GemDAW sample DSP kernels.
 * CPU-heavy PCM operations are implemented here and called from JavaScript via WASM.
 * The browser still owns decoding, AudioBuffer creation, UI, and AudioContext scheduling.
 */
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <limits.h>

#define EXPORT(name) __attribute__((export_name(name)))
#define WS_N 2048
#define WS_H 1024
#define WS_D 4
#define WS_M (WS_N / WS_D)
#define PI_D 3.1415926535897932384626433832795

static float *ptrf(uint32_t p) { return (float *)(uintptr_t)p; }

EXPORT("alloc") uint32_t dsp_alloc(uint32_t bytes) {
  if (!bytes) bytes = 4;
  return (uint32_t)(uintptr_t)malloc((size_t)bytes);
}
EXPORT("free") void dsp_free(uint32_t p) {
  if (p) free((void *)(uintptr_t)p);
}

/* Planar PCM layout: channel 0 occupies [0,n), channel 1 [n,2n), etc. */
EXPORT("time_stretch") int dsp_time_stretch(uint32_t in_ptr, int n, int nc,
                                               float stretch, uint32_t out_ptr) {
  float *in = ptrf(in_ptr), *out = ptrf(out_ptr);
  int out_n, dn, frames, max_start, c_prev = 0;
  float *dec = NULL, *win = NULL, *weight = NULL;
  int i, ch, k;
  size_t total;
  if (!in || !out || n < 1 || nc < 1 || nc > 8 || !(stretch > 0.0f) ||
      !isfinite(stretch)) return -1;
  if ((double)n * (double)stretch > (double)INT_MAX - WS_N) return -1;
  out_n = (int)floor((double)n * stretch + 0.5);
  if (out_n < 1) out_n = 1;
  if ((size_t)n > SIZE_MAX / ((size_t)nc * sizeof(float))) return -1;
  dn = n / WS_D;
  frames = (out_n + WS_H - 1) / WS_H + 1;
  max_start = n - WS_N;
  if (max_start < 0) max_start = 0;

  dec = (float *)malloc((size_t)(dn > 0 ? dn : 1) * sizeof(float));
  win = (float *)malloc(WS_N * sizeof(float));
  weight = (float *)malloc((size_t)out_n * sizeof(float));
  if (!dec || !win || !weight) { free(dec); free(win); free(weight); return -1; }

  for (i = 0; i < WS_N; ++i)
    win[i] = (float)(0.5 - 0.5 * cos(2.0 * PI_D * i / WS_N));
  for (i = 0; i < dn; ++i) {
    double sum = 0.0;
    for (ch = 0; ch < nc; ++ch) {
      const float *a = in + (size_t)ch * (size_t)n;
      for (k = 0; k < WS_D; ++k) sum += a[i * WS_D + k];
    }
    dec[i] = (float)(sum / (double)(nc * WS_D));
  }
  total = (size_t)out_n * (size_t)nc;
  for (size_t z = 0; z < total; ++z) out[z] = 0.0f;
  for (i = 0; i < out_n; ++i) weight[i] = 0.0f;

  for (k = 0; k < frames; ++k) {
    int c = 0, o = k * WS_H;
    if (k > 0) {
      int nom = (int)floor((double)k * WS_H / stretch + 0.5);
      int ref = (c_prev + WS_H) / WS_D;
      int lo = nom - WS_N / 4, hi = nom + WS_N / 4;
      if (lo < 0) lo = 0;
      if (hi > max_start) hi = max_start;
      c = nom;
      if (c < 0) c = 0;
      if (c > max_start) c = max_start;
      if (ref + WS_M < dn && hi >= lo) {
        double best = -1.0e300;
        int p;
        for (p = lo; p <= hi; p += WS_D) {
          int q = p / WS_D, j;
          double dot = 0.0, energy = 1.0e-9;
          for (j = 0; j < WS_M; j += 2) {
            double y = dec[q + j];
            dot += (double)dec[ref + j] * y;
            energy += y * y;
          }
          {
            double score = dot / sqrt(energy);
            if (score > best) { best = score; c = p; }
          }
        }
      }
    }
    for (i = 0; i < WS_N && c + i < n && o + i < out_n; ++i) {
      float w = win[i];
      for (ch = 0; ch < nc; ++ch) {
        const float *a = in + (size_t)ch * (size_t)n;
        float *b = out + (size_t)ch * (size_t)out_n;
        b[o + i] += a[c + i] * w;
      }
      weight[o + i] += w;
    }
    c_prev = c;
  }
  for (ch = 0; ch < nc; ++ch) {
    float *b = out + (size_t)ch * (size_t)out_n;
    for (i = 0; i < out_n; ++i) b[i] = weight[i] > 1.0e-3f ? b[i] / weight[i] : 0.0f;
  }
  free(dec); free(win); free(weight);
  return out_n;
}

EXPORT("resample") int dsp_resample(uint32_t in_ptr, int n, int nc,
                                      float ratio, uint32_t out_ptr) {
  float *in = ptrf(in_ptr), *out = ptrf(out_ptr);
  int out_n, ch, i;
  if (!in || !out || n < 1 || nc < 1 || nc > 8 || !(ratio > 0.0f) ||
      !isfinite(ratio)) return -1;
  out_n = (int)floor((double)n / ratio);
  if (out_n < 1) out_n = 1;
  for (ch = 0; ch < nc; ++ch) {
    const float *a = in + (size_t)ch * (size_t)n;
    float *b = out + (size_t)ch * (size_t)out_n;
    for (i = 0; i < out_n; ++i) {
      double x = (double)i * ratio;
      int k = (int)floor(x);
      double f = x - k;
      int i0 = k > 0 ? k - 1 : 0;
      int i1 = k < n ? k : n - 1;
      int i2 = k + 1 < n ? k + 1 : n - 1;
      int i3 = k + 2 < n ? k + 2 : n - 1;
      double p0 = a[i0], p1 = a[i1], p2 = a[i2], p3 = a[i3];
      b[i] = (float)(p1 + 0.5 * f * (p2 - p0 + f * (2.0 * p0 - 5.0 * p1 +
              4.0 * p2 - p3 + f * (3.0 * (p1 - p2) + p3 - p0))));
    }
  }
  return out_n;
}

static double autocorr(const float *on, int n, double lag) {
  int l = (int)floor(lag), i;
  double fr = lag - l, sum = 0.0;
  if (l < 0 || l + 1 >= n) return 0.0;
  for (i = 0; i + l + 1 < n; ++i)
    sum += (double)on[i] * (on[i + l] * (1.0 - fr) + on[i + l + 1] * fr);
  return sum / (n - l);
}

/* result[0] = BPM, result[1] = bars. Returns 1 on success, 0 when no tempo is found. */
EXPORT("detect_bpm") int dsp_detect_bpm(uint32_t in_ptr, int n, int nc,
                                          float sr, uint32_t result_ptr) {
  const int hop = 512, win = 1024;
  float *in = ptrf(in_ptr), *result = ptrf(result_ptr);
  float *env = NULL, *on = NULL;
  int nf, f, c, i;
  double mean = 0.0, sum_on = 0.0, best = 0.0, best_score = -1.0;
  double fps, duration, bpm, bars, snapped;
  if (!in || !result || n < 1 || nc < 1 || nc > 8 || !(sr > 0.0f)) return 0;
  if (n < win) return 0;
  nf = (n - win) / hop;
  if (nf < sr / hop * 1.5f || nf < 2) return 0;
  env = (float *)malloc((size_t)nf * sizeof(float));
  on = (float *)malloc((size_t)nf * sizeof(float));
  if (!env || !on) { free(env); free(on); return 0; }

  for (f = 0; f < nf; ++f) {
    double energy = 0.0;
    int offset = f * hop;
    for (i = 0; i < win; i += 2) {
      double v = 0.0;
      for (c = 0; c < nc; ++c) v += in[(size_t)c * (size_t)n + (size_t)offset + (size_t)i];
      v /= nc;
      energy += v * v;
    }
    env[f] = (float)sqrt(energy / (win / 2));
  }
  on[0] = 0.0f;
  for (f = 1; f < nf; ++f) {
    double d = (double)env[f] - env[f - 1];
    on[f] = d > 0.0 ? (float)d : 0.0f;
    mean += on[f];
  }
  mean /= nf;
  for (f = 0; f < nf; ++f) {
    on[f] = (float)fmax(0.0, (double)on[f] - mean);
    sum_on += on[f];
  }
  if (sum_on < 1.0e-9) { free(env); free(on); return 0; }

  fps = (double)sr / hop;
  for (i = 0; i <= 560; ++i) {
    double b = 60.0 + i * 0.25;
    double lag = 60.0 * fps / b;
    double prior = exp(-0.5 * pow(log(b / 120.0) / log(2.0) / 0.9, 2.0));
    double score = (autocorr(on, nf, lag) + 0.5 * autocorr(on, nf, 2.0 * lag) +
                    0.25 * autocorr(on, nf, 4.0 * lag) +
                    0.3 * autocorr(on, nf, lag / 2.0)) * prior;
    if (score > best_score) { best_score = score; best = b; }
  }
  bpm = best;
  duration = (double)n / sr;
  bars = floor(duration * bpm / 240.0 + 0.5);
  if (bars < 1.0) bars = 1.0;
  snapped = bars * 240.0 / duration;
  if (fabs(snapped / bpm - 1.0) < 0.03) bpm = snapped;
  bars = floor(duration * bpm / 240.0 + 0.5);
  if (bars < 1.0) bars = 1.0;
  result[0] = (float)(floor(bpm * 100.0 + 0.5) / 100.0);
  result[1] = (float)bars;
  free(env); free(on);
  return 1;
}


/* ---- GemTrim: detect and remove leading/trailing digital silence -------------------------------
 * Planar PCM input. A frame is considered active when any channel exceeds -60 dBFS after
 * per-channel DC removal. Small margins preserve the leading transient and natural release.
 * out_ptr points to two int32 values: [first_frame, end_frame), end exclusive.
 * Returns 1 when active audio was found; 0 leaves fully-silent/invalid clips unchanged.
 */
#define GEMTRIM_THRESHOLD 0.001f
#define GEMTRIM_PRE_SECONDS 0.0005
#define GEMTRIM_POST_SECONDS 0.003

EXPORT("trim_bounds") int dsp_trim_bounds(uint32_t in_ptr, int n, int nc,
                                           float sr, uint32_t out_ptr) {
  const float *in = ptrf(in_ptr);
  int32_t *bounds = (int32_t *)(uintptr_t)out_ptr;
  double dc[8] = {0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0};
  int first = n, last = -1, ch, i, pre, post;

  if (!in || !bounds || n < 1 || nc < 1 || nc > 8 ||
      !isfinite(sr) || sr < 1000.0f || sr > 768000.0f) return 0;

  for (ch = 0; ch < nc; ++ch) {
    const float *channel = in + (size_t)ch * (size_t)n;
    double sum = 0.0;
    int count = 0;
    for (i = 0; i < n; ++i) {
      if (isfinite(channel[i])) {
        sum += (double)channel[i];
        ++count;
      }
    }
    dc[ch] = count ? sum / (double)count : 0.0;
  }

  for (i = 0; i < n; ++i) {
    int active = 0;
    for (ch = 0; ch < nc; ++ch) {
      const float sample = in[(size_t)ch * (size_t)n + (size_t)i];
      if (isfinite(sample) && fabsf((float)((double)sample - dc[ch])) > GEMTRIM_THRESHOLD) {
        active = 1;
        break;
      }
    }
    if (active) {
      if (first == n) first = i;
      last = i;
    }
  }

  /* Fully silent clips are deliberately preserved rather than becoming zero-length buffers. */
  if (last < first) return 0;

  pre = (int)(sr * GEMTRIM_PRE_SECONDS);
  post = (int)(sr * GEMTRIM_POST_SECONDS);
  first = first > pre ? first - pre : 0;
  last = (last + 1 > n - post) ? n : last + 1 + post;

  bounds[0] = (int32_t)first;
  bounds[1] = (int32_t)last;
  return 1;
}
