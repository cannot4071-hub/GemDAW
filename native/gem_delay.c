/* GemDelay — GemDAW native DSP (standalone stereo insert, freestanding wasm32, no libc/libm).
 *
 * Signal path (per side):
 *   input -> input pan / volume -> delay line -> echo out
 *   echo out -> feedback low-pass (CUT) -> feedback volume -> back into the delay line
 *   output = dry * DRY + echo
 *
 * Feedback modes:  0 Normal     each side feeds itself
 *                  1 Invert     as Normal, feedback polarity flipped every repeat
 *                  2 Ping-pong  input goes to the left line only, repeats bounce left -> right -> left ...
 *
 * Parameters (set index):
 *   0  input pan        -1 .. 1     (balance, applied to the delay input only)
 *   1  input volume     0 .. 1.25   (linear gain into the delay line, i.e. the echo level)
 *   2  feedback mode    0, 1, 2
 *   3  feedback volume  0 .. 1      (scaled by 0.97 inside, so repeats always die away)
 *   4  feedback cut     Hz          (low-pass in the feedback loop, >= ~0.4 * sample rate is bypassed)
 *   5  delay time       seconds     (JS works this out from BPM, TIME and OFS)
 *   6  dry volume       0 .. 1.25   (linear gain of the unprocessed signal)
 *
 * Exports: init(sr) set(i,v) apply() jump() process(n) l() r()   (process works in place on n <= 512 frames)
 */
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif

#define MAXN 512
#define CAP 480000            /* 5 s at 96 kHz per side */
#define MAXSEC 5.0f
#define NPAR 7

static float L[MAXN], R[MAXN], FS = 48000.0f;
static float BL[CAP], BR[CAP];   /* delay lines (zero at start; only the first N samples are ever touched) */
static int N = 240000, W = 0, used = 0;
static float P[NPAR] = { 0.0f, 1.0f, 0.0f, 0.5f, 12000.0f, 0.375f, 1.0f };
static float cur = 0.375f * 48000.0f;   /* smoothed delay length in samples */
static float tgt = 0.375f * 48000.0f;
static float fl = 0.0f, fr = 0.0f;      /* feedback low-pass states */

static float clampf(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }

static float tap(const float *b, float d)
{
 float p = (float)W - d;
 int i, j;
 float f;
 if (p < 0.0f) p += (float)N;
 i = (int)p;
 if (i >= N) i -= N;
 f = p - (float)i;
 j = i + 1;
 if (j >= N) j -= N;
 return b[i] + (b[j] - b[i]) * f;
}

EXPORT("l") float *gem_l(void) { return L; }
EXPORT("r") float *gem_r(void) { return R; }

EXPORT("init") void gem_init(float sr)
{
 int i;
 FS = sr > 1000.0f ? sr : 48000.0f;
 N = (int)(MAXSEC * FS);
 if (N > CAP) N = CAP;
 if (N < 4096) N = 4096;
 if (used) for (i = 0; i < CAP; i++) { BL[i] = 0.0f; BR[i] = 0.0f; }
 used = 0;
 W = 0;
 fl = fr = 0.0f;
 tgt = clampf(P[5] * FS, 1.0f, (float)(N - 2));
 cur = tgt;
}

EXPORT("set") void gem_set(int i, float v)
{
 if (i < 0 || i >= NPAR) return;
 if (v != v) return;   /* ignore NaN */
 P[i] = v;
}

EXPORT("apply") void gem_apply(void)
{
 tgt = clampf(P[5] * FS, 1.0f, (float)(N - 2));
}

EXPORT("jump") void gem_jump(void)
{
 gem_apply();
 cur = tgt;
}

EXPORT("process") void gem_process(int n)
{
 float pan = clampf(P[0], -1.0f, 1.0f);
 float gl = pan > 0.0f ? 1.0f - pan : 1.0f;
 float gr = pan < 0.0f ? 1.0f + pan : 1.0f;
 float vol = clampf(P[1], 0.0f, 2.0f);
 int mode = (int)(P[2] + 0.5f);
 float fb = clampf(P[3], 0.0f, 1.0f) * 0.97f;
 float dry = clampf(P[6], 0.0f, 2.0f);
 float hz = P[4];
 float a = 1.0f;
 float slew = 1.0f - 0.9993f;   /* about 45 ms to settle on a new delay time at 48 kHz */
 int i;

 if (hz < 0.4f * FS) {
  float x = 6.28318530718f * (hz > 20.0f ? hz : 20.0f) / FS;
  a = clampf(x / (1.0f + x), 0.00001f, 1.0f);
 }
 if (mode == 1) fb = -fb;
 if (n > MAXN) n = MAXN;
 used = 1;
 gem_apply();

 for (i = 0; i < n; i++) {
  float inL = L[i], inR = R[i];
  float oL, oR, wl, wr, m;

  cur += (tgt - cur) * slew;

  oL = tap(BL, cur);
  oR = tap(BR, cur);

  fl += a * (oL - fl);
  fr += a * (oR - fr);
  if (fl > -1.0e-20f && fl < 1.0e-20f) fl = 0.0f;
  if (fr > -1.0e-20f && fr < 1.0e-20f) fr = 0.0f;

  inL = inL * gl * vol;
  inR = inR * gr * vol;

  if (mode == 2) {
   m = (inL + inR) * 0.5f;
   wl = m + fb * fr;
   wr = fb * fl;
  } else {
   wl = inL + fb * fl;
   wr = inR + fb * fr;
  }
  BL[W] = clampf(wl, -8.0f, 8.0f);
  BR[W] = clampf(wr, -8.0f, 8.0f);
  if (++W >= N) W = 0;

  L[i] = L[i] * dry + oL;
  R[i] = R[i] * dry + oR;
 }
}
