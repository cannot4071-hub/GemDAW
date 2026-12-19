/* Gem Beat - GemDAW native DSP (stereo insert, freestanding wasm32, no libc/libm).
 *
 * A live beat-synced time and volume mapping effect.
 * The input is written into a rolling buffer. Two envelope tables, each one bar (4 beats) wide, drive the output:
 *   TIME table    value = how many beats BEHIND real time the output reads (0 = live input, 8 = two bars back).
 *                 The slope is the playback speed: flat = normal speed, rising = slower / reverse, falling = faster.
 *   VOLUME table  value = level, 1 = full, 0 = silent.
 * The envelope phase follows the host beat position (set with sync()), so it stays locked to the song.
 * Reading further back than has been recorded yields silence, as the documentation of such tools warns.
 *
 * Parameters (set index):
 *   0 time mix 0..1        5 trigger sync, beats (0 = immediate, else wait for the next multiple)
 *   1 volume mix 0..1      6 position sync (0 = follow the host bar, 1 = restart the envelope when a slot is applied)
 *   2 attack ms 0..500     7 hold mode (0 off, 1 loop the last bar now, 2 capture the next bar, then loop it)
 *   3 release ms 0..1000   8 HQ resampling (cubic instead of linear)
 *   4 tension -1..1        9 click reduction (short crossfade at position jumps)
 *                          10 tempo in BPM
 * Exports: init(sr) set(i,v) apply() jump() process(n) l() r() tbl_t() tbl_v() queue(t,v) sync(beat)
 * tbl_t()/tbl_v() point at 1025-entry float tables that are applied by queue(t,v) (now or on the trigger boundary).
 */
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif

#define MAXN 512
#define CAP 786432            /* 16 s at 48 kHz, 8 s at 96 kHz: enough for 8 beats at 60 BPM and up */
#define TN 1025
#define NPAR 11
enum { P_TMIX, P_VMIX, P_ATT, P_REL, P_TNS, P_TRIG, P_POS, P_HOLD, P_HQ, P_CLK, P_BPM };

static float L[MAXN], R[MAXN], BL[CAP], BR[CAP];
static float AT[TN], AV[TN], PT[TN], PV[TN];     /* active and pending tables */
static float P[NPAR] = { 1.0f, 1.0f, 5.0f, 60.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.0f, 120.0f };
static float FS = 48000.0f;
static long long T = 0, T0 = 0, holdEnd = 0, holdLen = 0, capEnd = 0, lastK = -1;
static double beat = 0.0, phase0 = 0.0;
static int pendT = 0, pendV = 0, hmode = 0, hstate = 0, used = 0;   /* hstate: 0 off, 1 frozen, 2 armed, 3 capturing */
static float vs = 1.0f, dcx[2], dcy[2];
static double rpPrev = 0.0, rpRate = 1.0, xfPos = 0.0, xfRate = 1.0;
static int havePrev = 0, xfN = 0;

static float clampf(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }

static float fexp2(float x)
{
 union { float f; unsigned u; } b;
 float fl, f;
 if (x < -100.0f) return 0.0f;
 if (x > 100.0f) x = 100.0f;
 fl = __builtin_floorf(x);
 f = x - fl;
 b.u = (unsigned)((int)fl + 127) << 23;
 return b.f * (1.0f + f * (0.69314718f + f * (0.24022651f + f * 0.05550411f)));
}

static float flog2(float x)
{
 union { float f; unsigned u; } b;
 float e, m, z, z2;
 if (x <= 0.0f) return -100.0f;
 b.f = x;
 e = (float)((int)(b.u >> 23) - 127);
 b.u = (b.u & 0x7FFFFFu) | 0x3F800000u;
 m = b.f;                                   /* 1 <= m < 2 */
 if (m > 1.5f) { m *= 0.5f; e += 1.0f; }    /* 0.75 <= m < 1.5 keeps the series accurate */
 z = (m - 1.0f) / (m + 1.0f);
 z2 = z * z;
 return e + 2.88539008f * z * (1.0f + z2 * (0.33333333f + z2 * 0.2f));
}

static float fpow(float a, float b) { return a <= 0.0f ? 0.0f : fexp2(b * flog2(a)); }

static float tens(float v, float t)
{
 if (t > 0.0f) return fpow(v, 1.0f + 3.0f * t);
 if (t < 0.0f) return 1.0f - fpow(1.0f - v, 1.0f - 3.0f * t);
 return v;
}

static float coef(float ms)          /* one-pole smoothing coefficient for a time constant in ms */
{
 float x = 1.0f / (ms * 0.001f * FS);
 return x / (1.0f + x);
}

static int ix(long long i)
{
 i %= CAP;
 if (i < 0) i += CAP;
 return (int)i;
}

static float rd(const float *b, double p)
{
 long long i = (long long)__builtin_floor(p), i1 = i + 1 > T ? T : i + 1;
 float f = (float)(p - (double)i), y0 = b[ix(i)], y1 = b[ix(i1)];
 if (P[P_HQ] > 0.5f) {
  long long i2 = i + 2 > T ? T : i + 2;
  float ym = b[ix(i - 1)], y2 = b[ix(i2)];
  float c1 = 0.5f * (y1 - ym), c2 = ym - 2.5f * y0 + 2.0f * y1 - 0.5f * y2, c3 = 0.5f * (y2 - ym) + 1.5f * (y0 - y1);
  return ((c3 * f + c2) * f + c1) * f + y0;
 }
 return y0 + (y1 - y0) * f;
}

/* Maps a wanted read position to a readable one. Returns 0 when that part of the past was never recorded. */
static int look(double p, double *q)
{
 if (hstate == 1) {                               /* frozen: the stored bar repeats forever */
  double s = (double)(holdEnd - holdLen), len = (double)holdLen, u = p - s;
  u -= __builtin_floor(u / len) * len;
  *q = s + u;
  return 1;
 } else {
  double lo = (double)T - (double)(CAP - 16), t0 = (double)T0;
  if (t0 > lo) lo = t0;
  if (p < lo) return 0;
  if (p > (double)T) p = (double)T;
  *q = p;
  return 1;
 }
}

static void swap_tables(void)
{
 int i;
 if (pendT) { for (i = 0; i < TN; i++) AT[i] = PT[i]; pendT = 0; }
 if (pendV) { for (i = 0; i < TN; i++) AV[i] = PV[i]; pendV = 0; }
 if (P[P_POS] > 0.5f) phase0 = beat;
}

EXPORT("l") float *gem_l(void) { return L; }
EXPORT("r") float *gem_r(void) { return R; }
EXPORT("tbl_t") float *gem_tbl_t(void) { return PT; }
EXPORT("tbl_v") float *gem_tbl_v(void) { return PV; }

EXPORT("init") void gem_init(float sr)
{
 int i;
 FS = sr > 1000.0f ? sr : 48000.0f;
 if (used) for (i = 0; i < CAP; i++) { BL[i] = 0.0f; BR[i] = 0.0f; }
 for (i = 0; i < TN; i++) { AT[i] = PT[i] = 0.0f; AV[i] = PV[i] = 1.0f; }
 used = 0; T = T0 = 0; holdEnd = holdLen = capEnd = 0; lastK = -1; beat = phase0 = 0.0;
 pendT = pendV = hmode = hstate = 0; vs = 1.0f; havePrev = 0; xfN = 0;
 dcx[0] = dcx[1] = dcy[0] = dcy[1] = 0.0f;
}

EXPORT("set") void gem_set(int i, float v)
{
 if (i < 0 || i >= NPAR) return;
 if (v != v) return;   /* ignore NaN */
 P[i] = v;
}

EXPORT("apply") void gem_apply(void) { }
EXPORT("jump") void gem_jump(void) { }

EXPORT("queue") void gem_queue(int t, int v)
{
 if (t) pendT = 1;
 if (v) pendV = 1;
 if (P[P_TRIG] <= 0.0001f) swap_tables();
}

EXPORT("sync") void gem_sync(double b)
{
 beat = b;
 phase0 = 0.0;
 lastK = -1;
}

EXPORT("process") void gem_process(int n)
{
 float tm = clampf(P[P_TMIX], 0.0f, 1.0f), vm = clampf(P[P_VMIX], 0.0f, 1.0f), tns = clampf(P[P_TNS], -1.0f, 1.0f);
 float bpm = clampf(P[P_BPM], 20.0f, 300.0f), trig = P[P_TRIG], att = P[P_ATT], rel = P[P_REL];
 float ca = att < 0.05f ? 1.0f : coef(att), cr = rel < 0.05f ? 1.0f : coef(rel);
 double spb = (double)FS * 60.0 / (double)bpm, bps = (double)bpm / (60.0 * (double)FS);
 int hm = (int)(P[P_HOLD] + 0.5f), click = P[P_CLK] > 0.5f, i;

 if (n > MAXN) n = MAXN;
 used = 1;
 if (hm != hmode) {
  hmode = hm;
  if (hm == 1) {
   long long len = (long long)(spb * 4.0), avail = T - T0;
   if (len > avail) len = avail;
   if (len >= 64) { holdEnd = T; holdLen = len; hstate = 1; }
  } else if (hm == 2) {
   if (hstate != 1) hstate = 2;
  } else {
   if (hstate == 1) T0 = T;          /* the gap that was not recorded while frozen is not readable */
   hstate = 0;
  }
 }

 for (i = 0; i < n; i++) {
  float inL = L[i], inR = R[i], oL, oR, wL, wR, yt, yv, g, fr, yl, yr;
  double x, fx, q, q2;
  int k;

  if (hstate != 1) { BL[ix(T)] = inL; BR[ix(T)] = inR; }
  beat += bps;

  if (trig > 0.0001f) {                        /* trigger sync: slots change on a beat boundary */
   long long kk = (long long)__builtin_floor(beat / (double)trig);
   if (kk != lastK) { lastK = kk; if (pendT || pendV) swap_tables(); }
  }
  if (hstate == 2) {                           /* armed: start capturing at the next bar line */
   if ((long long)__builtin_floor(beat / 4.0) != (long long)__builtin_floor((beat - bps) / 4.0)) { hstate = 3; capEnd = T + (long long)(spb * 4.0); }
  } else if (hstate == 3 && T >= capEnd) {
   holdLen = (long long)(spb * 4.0); holdEnd = T + 1; hstate = 1;
  }

  x = beat - phase0;
  x -= __builtin_floor(x / 4.0) * 4.0;         /* position inside the 4-beat bar */
  fx = x * (double)(TN - 1) / 4.0;
  k = (int)fx; fr = (float)(fx - (double)k);
  if (k >= TN - 1) { k = TN - 2; fr = 1.0f; }
  yt = AT[k] + (AT[k + 1] - AT[k]) * fr;
  yv = AV[k] + (AV[k + 1] - AV[k]) * fr;

  if (look((double)T - (double)yt * spb, &q)) {
   oL = rd(BL, q); oR = rd(BR, q);
   if (click) {
    if (havePrev) {
     double e = rpPrev + rpRate, dq = q - e;
     if (dq > 2.0 || dq < -2.0) { xfPos = e; xfRate = rpRate; xfN = 64; }   /* jump: fade out the old trajectory */
     else rpRate = q - rpPrev;
    } else rpRate = 1.0;
    rpPrev = q; havePrev = 1;
   }
  } else { oL = 0.0f; oR = 0.0f; havePrev = 0; }
  if (xfN > 0) {
   if (look(xfPos, &q2)) { float w = (float)xfN * (1.0f / 64.0f); oL = oL * (1.0f - w) + rd(BL, q2) * w; oR = oR * (1.0f - w) + rd(BR, q2) * w; }
   xfPos += xfRate; xfN--;
  }

  wL = inL + (oL - inL) * tm;
  wR = inR + (oR - inR) * tm;
  g = tens(clampf(yv, 0.0f, 1.0f), tns);
  vs += (g - vs) * (g > vs ? ca : cr);
  g = (1.0f - vm) + vm * vs;
  wL *= g; wR *= g;

  yl = wL - dcx[0] + 0.9995f * dcy[0]; dcx[0] = wL; dcy[0] = yl;      /* DC-offset removal */
  yr = wR - dcx[1] + 0.9995f * dcy[1]; dcx[1] = wR; dcy[1] = yr;
  if (dcy[0] > -1.0e-20f && dcy[0] < 1.0e-20f) dcy[0] = 0.0f;
  if (dcy[1] > -1.0e-20f && dcy[1] < 1.0e-20f) dcy[1] = 0.0f;
  L[i] = yl; R[i] = yr;
  T++;
 }
}
