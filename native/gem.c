/* GemDAW DSP plugins in C, built to WebAssembly (see build-gem.sh). One unit per module:
     GEM_UNIT 1  GEM60CHORUS        (BBD chorus engine, ported from GEM60CHORUS ChorusDSP.h)
     GEM_UNIT 2  Gemmie Compressor
     GEM_UNIT 3  Gem Quantisizer    (4-band equalizer)
     GEM_UNIT 4  GemVerb            (algorithmic reverb)
   Every module exports: init(sr) set(i,v) apply() process(n) l() r()  (+ resp(n) for the equalizer).
   l()/r() give the stereo in/out block buffers; process() works in place on n <= 512 frames. */
#include <math.h>
#include <stdint.h>
#include <string.h>

#ifndef GEM_UNIT
#error GEM_UNIT must be 1..4
#endif
#define BLK 512
#define TAU 6.28318530717958647692f
#if defined(__wasm__)
#define EXP(n) __attribute__((export_name(n)))
#else
#define EXP(n)
#endif

static float BL[BLK], BR[BLK], FS = 48000.0f;
EXP("l") float *gem_l(void) { return BL; }
EXP("r") float *gem_r(void) { return BR; }

#if GEM_UNIT == 1
/* ===================== GEM60CHORUS ===================== */
#define OS 8
#define FIFO 128
typedef struct { float rate, minMs, maxMs; } Mode;
static const Mode MODE[3] = { { 0.50f, 2.95f, 4.05f }, { 1.64f, 2.40f, 4.60f }, { 1.00f, 3.15f, 3.65f } };
#define WET_GAIN 1.0908f
#define SHELF_HZ 756.0f
#define SHELF_GAIN 1.2490f
#define TOP_HZ 12577.0f
#define TREBLE_HZ 9000.0f
#define POLE_HZ 4500.0f

static int finite_bits(float x) { uint32_t u; memcpy(&u, &x, sizeof u); return (u & 0x7f800000u) != 0x7f800000u; }
static float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static float fast_tanh(float x) { x = clampf(x, -3.0f, 3.0f); float x2 = x * x; return x * (27.0f + x2) / (27.0f + 9.0f * x2); }

typedef struct { float z[3], a; } LP3;
static void lp3_reset(LP3 *s) { s->z[0] = s->z[1] = s->z[2] = 0.0f; }
static void lp3_cut(LP3 *s, float fc, float fs) { float f = fminf(fc * 1.96f, 0.45f * fs); s->a = 1.0f - expf(-TAU * f / fs); }
static float lp3(LP3 *s, float x) { for (int k = 0; k < 3; k++) { s->z[k] += s->a * (x - s->z[k]); x = s->z[k]; } return x; }

typedef struct { float b0, b1, b2, a1, a2, z1, z2; } BQ;
static void bq_reset(BQ *b) { b->z1 = b->z2 = 0.0f; }
static void bq_lp(BQ *b, float fc, float fs, float q) {
  float w = TAU * fc / fs, cw = cosf(w), al = sinf(w) / (2.0f * q), a0 = 1.0f + al;
  b->b0 = (1.0f - cw) * 0.5f / a0; b->b1 = (1.0f - cw) / a0; b->b2 = b->b0; b->a1 = -2.0f * cw / a0; b->a2 = (1.0f - al) / a0;
}
static float bq(BQ *b, float x) { float y = b->b0 * x + b->z1; b->z1 = b->b1 * x - b->a1 * y + b->z2; b->z2 = b->b2 * x - b->a2 * y; return y; }

typedef struct {
  float fifo[FIFO]; int idx; float held, prevU, prevHost, clk, delaySm, delayMs;
  LP3 pre, post; BQ d1, d2; uint32_t seed;
} Voice;
static void v_reset(Voice *v) {
  memset(v->fifo, 0, sizeof v->fifo); v->idx = 0; v->held = v->prevU = v->prevHost = v->clk = 0.0f; v->delaySm = v->delayMs;
  lp3_reset(&v->pre); lp3_reset(&v->post); bq_reset(&v->d1); bq_reset(&v->d2);
}
static float v_noise(Voice *v) { uint32_t s = v->seed; s ^= s << 13; s ^= s >> 17; s ^= s << 5; v->seed = s; return (float)(int32_t)s * (1.0f / 2147483648.0f); }
static float v_proc(Voice *v, float x, float fi, float na) {
  v->delaySm += 0.05f * (v->delayMs - v->delaySm);
  float fclk = (float)FIFO / (fmaxf(0.5f, v->delaySm) * 0.001f), inc = fclk / fi, out = 0.0f;
  int addNoise = na > 1.0e-12f;
  for (int j = 0; j < OS; j++) {
    float t = (float)(j + 1) / (float)OS;
    float u = lp3(&v->pre, v->prevHost + (x - v->prevHost) * t);
    v->clk += inc;
    while (v->clk >= 1.0f) {
      v->clk -= 1.0f;
      float tau = clampf(1.0f - v->clk / inc, 0.0f, 1.0f);
      v->held = v->fifo[v->idx];
      v->fifo[v->idx] = v->prevU + (u - v->prevU) * tau;
      if (++v->idx >= FIFO) v->idx = 0;
    }
    v->prevU = u;
    float yIn = addNoise ? (v->held + na * v_noise(v)) : v->held;
    out = bq(&v->d2, bq(&v->d1, lp3(&v->post, yIn)));
  }
  v->prevHost = x;
  return out;
}

typedef struct { float cur, tgt, step; int cnt, n; } SV;
static void sv_init(SV *s, float fs, float secs, float v) { s->n = (int)(secs * fs); s->cur = s->tgt = v; s->cnt = 0; s->step = 0.0f; }
static void sv_set(SV *s, float t) { if (t == s->tgt) return; s->tgt = t; if (s->n <= 0) { s->cur = t; s->cnt = 0; } else { s->cnt = s->n; s->step = (t - s->cur) / (float)s->n; } }
static float sv_next(SV *s) { if (s->cnt > 0) { s->cnt--; s->cur = s->cnt ? s->cur + s->step : s->tgt; } return s->cur; }

static struct { float on, type, mix, noise, out, mono, speed; } PR = { 1, 0, 0.5f, 0, 0, 0, 1 };
static Voice V[2];
static BQ wetLp[2], topA[2], topB[2];
static SV wetEn, mixSm, outSm, monoSm;
static float shelfLp[2], shelfA, pole[2], poleB[2], poleA, poleBA, curShelf = 1, curGain = 1;
static float fi, modSmooth, phase, triS, triA = 0.01f, rate, centerMs, halfMs, tRate, tCenter, tHalf, noiseAmp;
static uint32_t ctr; static int bypassed;

static void update_control(void) {
  for (int c = 0; c < 2; c++) {
    float fclk = (float)FIFO / (fmaxf(0.5f, V[c].delayMs) * 0.001f);
    lp3_cut(&V[c].pre, clampf(0.38f * fclk, 3000.0f, 12000.0f), fi);
    lp3_cut(&V[c].post, clampf(0.28f * fclk, 2200.0f, 10000.0f), fi);
  }
  triA = 1.0f - expf(-TAU * fmaxf(rate, 0.1f) * 14.0f / FS);
}
static void reset_wet(void) {
  for (int c = 0; c < 2; c++) { v_reset(&V[c]); bq_reset(&wetLp[c]); bq_reset(&topA[c]); bq_reset(&topB[c]); shelfLp[c] = pole[c] = poleB[c] = 0.0f; }
}
EXP("init") void gem_init(float sr) {
  FS = sr; fi = sr * (float)OS;
  for (int c = 0; c < 2; c++) {
    V[c].delayMs = 3.0f; v_reset(&V[c]);
    bq_lp(&V[c].d1, 0.40f * FS, fi, 0.5412f); bq_lp(&V[c].d2, 0.40f * FS, fi, 1.3066f);
    bq_lp(&wetLp[c], fminf(TREBLE_HZ, 0.45f * FS), FS, 0.70710678f);
    bq_lp(&topA[c], fminf(TOP_HZ, 0.45f * FS), FS, 0.5412f); bq_lp(&topB[c], fminf(TOP_HZ, 0.45f * FS), FS, 1.3066f);
  }
  V[0].seed = 0x1234567u; V[1].seed = 0x9e3779b9u;
  modSmooth = 1.0f - expf(-1.0f / (0.12f * FS));
  sv_init(&wetEn, FS, 0.03f, 0.0f); sv_init(&mixSm, FS, 0.03f, 0.5f); sv_init(&outSm, FS, 0.03f, 1.0f); sv_init(&monoSm, FS, 0.03f, 0.0f);
  poleA = 1.0f - expf(-TAU * POLE_HZ / FS); shelfA = 1.0f - expf(-TAU * SHELF_HZ / FS); poleBA = 1.0f - expf(-TAU * 12500.0f / FS);
  rate = tRate = MODE[0].rate; centerMs = tCenter = 0.5f * (MODE[0].minMs + MODE[0].maxMs); halfMs = tHalf = 0.5f * (MODE[0].maxMs - MODE[0].minMs);
  phase = triS = 0.0f; ctr = 0; bypassed = 0;
  update_control();
}
EXP("jump") void gem_jump(void) {
  SV *a[4] = { &wetEn, &mixSm, &outSm, &monoSm };
  for (int i = 0; i < 4; i++) { a[i]->cur = a[i]->tgt; a[i]->cnt = 0; }
  rate = tRate; centerMs = tCenter; halfMs = tHalf;
  for (int c = 0; c < 2; c++) { V[c].delayMs = centerMs; v_reset(&V[c]); }
  update_control();
}
EXP("set") void gem_set(int i, float v) {
  switch (i) { case 0: PR.on = v; break; case 1: PR.type = v; break; case 2: PR.mix = v; break; case 3: PR.noise = v; break; case 4: PR.out = v; break; case 5: PR.mono = v; break; case 6: PR.speed = v; break; }
}
EXP("apply") void gem_apply(void) {
  sv_set(&wetEn, PR.on > 0.5f ? 1.0f : 0.0f); sv_set(&mixSm, PR.mix); sv_set(&outSm, powf(10.0f, PR.out / 20.0f)); sv_set(&monoSm, PR.mono > 0.5f ? 1.0f : 0.0f);
  int t = (int)PR.type; if (t < 0) t = 0; if (t > 2) t = 2;
  float sp = clampf(PR.speed, 0.5f, 2.0f);
  tRate = MODE[t].rate * sp; tCenter = 0.5f * (MODE[t].minMs + MODE[t].maxMs); tHalf = 0.5f * (MODE[t].maxMs - MODE[t].minMs);
  noiseAmp = PR.noise < 0.02f ? 0.0f : powf(10.0f, (-84.0f + 54.0f * PR.noise) / 20.0f);
}
static float onepole(int c, float x) { pole[c] += poleA * (x - pole[c]); poleB[c] += poleBA * (pole[c] - poleB[c]); return poleB[c]; }
static float voice_correct(int c, float x) { shelfLp[c] += shelfA * (x - shelfLp[c]); float y = shelfLp[c] + curShelf * (x - shelfLp[c]); return bq(&topB[c], bq(&topA[c], y)); }
EXP("process") void gem_process(int n) {
  if (wetEn.tgt == 0.0f && wetEn.cnt == 0) {
    if (!bypassed) { reset_wet(); bypassed = 1; }
    for (int i = 0; i < n; i++) { sv_next(&mixSm); sv_next(&monoSm); float og = sv_next(&outSm); BL[i] *= og; BR[i] *= og; }
    return;
  }
  bypassed = 0;
  for (int i = 0; i < n; i++) {
    rate += modSmooth * (tRate - rate); centerMs += modSmooth * (tCenter - centerMs); halfMs += modSmooth * (tHalf - halfMs);
    phase += rate / FS; if (phase >= 1.0f) phase -= 1.0f;
    float tri = 4.0f * fabsf(phase - 0.5f) - 1.0f;
    triS += triA * (tri - triS);
    V[0].delayMs = centerMs + halfMs * triS; V[1].delayMs = centerMs - halfMs * triS;
    if ((ctr++ & 31u) == 0) update_control();
    float dryL = BL[i], dryR = BR[i];
    if (!finite_bits(dryL)) dryL = 0.0f;
    if (!finite_bits(dryR)) dryR = 0.0f;
    float in = fast_tanh(0.5f * (dryL + dryR));
    float wlRaw = v_proc(&V[0], in, fi, noiseAmp), wrRaw = v_proc(&V[1], in, fi, noiseAmp);
    float wl = bq(&wetLp[0], onepole(0, wlRaw)), wr0 = bq(&wetLp[1], onepole(1, wrRaw));
    float ms = sv_next(&monoSm), mix = sv_next(&mixSm), amt = clampf((mix - 0.5f) * 2.0f, 0.0f, 1.0f);
    curShelf = 1.0f + amt * (SHELF_GAIN - 1.0f); curGain = 1.0070f + amt * (WET_GAIN - 1.0070f);
    float wl1 = voice_correct(0, wl), wr1 = voice_correct(1, wr0 + ms * (wl - wr0));
    float en = sv_next(&wetEn), og = sv_next(&outSm);
    float dryG = 1.0f + en * (fminf(1.0f, 2.0f * (1.0f - mix)) - 1.0f), wetG = en * fminf(1.0f, 2.0f * mix) * curGain;
    float oL = (dryL * dryG + wl1 * wetG) * og, oR = (dryR * dryG + wr1 * wetG) * og;
    if (!finite_bits(oL) || !finite_bits(oR)) { reset_wet(); oL = dryL * og; oR = dryR * og; }
    BL[i] = oL; BR[i] = oR;
  }
}

#elif GEM_UNIT == 2
/* ===================== Gemmie Compressor ===================== */
/* Stereo-linked peak detector, gain computer in dB with soft knee, attack/release smoothing of the gain reduction, make-up gain. */
static float THR = 0, RATIO = 4, ATT = 0.02f, REL = 0.3f, GAIN = 0, KNEE = 6, GR = 0;
/* Read-only gain-reduction telemetry for the live Gemmie dynamics scope. */
EXP("gr") float gem_gr(void) { return GR; }
EXP("init") void gem_init(float sr) { FS = sr; GR = 0.0f; }
EXP("set") void gem_set(int i, float v) { switch (i) { case 0: THR = v; break; case 1: RATIO = v; break; case 2: ATT = v; break; case 3: REL = v; break; case 4: GAIN = v; break; case 5: KNEE = v; break; } }
EXP("apply") void gem_apply(void) {}
EXP("process") void gem_process(int n) {
  float ca = expf(-1.0f / (fmaxf(1e-4f, ATT) * FS)), cr = expf(-1.0f / (fmaxf(1e-3f, REL) * FS)), mk = powf(10.0f, GAIN / 20.0f);
  float T = THR, R = fmaxf(1.0f, RATIO), K = KNEE;
  for (int k = 0; k < n; k++) {
    float m = fmaxf(fabsf(BL[k]), fabsf(BR[k]));
    float L = 20.0f * log10f(m + 1e-9f), d = L - T, y;
    if (2.0f * d < -K || (K == 0.0f && d <= 0.0f)) y = L;
    else if (2.0f * d > K || K == 0.0f) y = T + d / R;
    else { float e = d + K / 2.0f; y = L + (1.0f / R - 1.0f) * e * e / (2.0f * K); }
    float want = y - L, co = want < GR ? ca : cr;
    GR = co * GR + (1.0f - co) * want;
    float gl = powf(10.0f, GR / 20.0f) * mk;
    BL[k] *= gl; BR[k] *= gl;
  }
}

#elif GEM_UNIT == 3
/* ===================== Gem Quantisizer ===================== */
/* Four bands: low shelf, two peaking bells, high shelf (RBJ biquads). Params: f,g,q per band (i = 3*band + 0..2), 12 = bypass. */
typedef struct { double b0, b1, b2, a1, a2; int on; } Co;
static Co CO[4]; static double ZS[2][4][2];
static float PF[4] = { 100, 400, 2500, 8000 }, PG[4] = { 0, 0, 0, 0 }, PQ[4] = { 0.7f, 1, 1, 0.7f }; static int OFF = 0;
static void calc(int k) {
  Co *c = &CO[k]; double g = PG[k]; c->on = fabs(g) > 1e-4; if (!c->on) return;
  double f = PF[k]; if (f < 10.0) f = 10.0; if (f > 0.49 * FS) f = 0.49 * FS;
  double q = PQ[k] < 0.05f ? 0.05 : PQ[k], A = pow(10.0, g / 40.0), w0 = 6.283185307179586 * f / FS, cw = cos(w0), sw = sin(w0);
  double b0, b1, b2, a0, a1, a2;
  if (k == 1 || k == 2) { double al = sw / (2.0 * q); b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; }
  else {
    double sq = 2.0 * sqrt(A) * (sw / 2.0 * sqrt(2.0));
    if (k == 0) { b0 = A * ((A + 1) - (A - 1) * cw + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - sq); a0 = (A + 1) + (A - 1) * cw + sq; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - sq; }
    else { b0 = A * ((A + 1) + (A - 1) * cw + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - sq); a0 = (A + 1) - (A - 1) * cw + sq; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - sq; }
  }
  c->b0 = b0 / a0; c->b1 = b1 / a0; c->b2 = b2 / a0; c->a1 = a1 / a0; c->a2 = a2 / a0;
}
EXP("init") void gem_init(float sr) { FS = sr; memset(ZS, 0, sizeof ZS); for (int k = 0; k < 4; k++) calc(k); }
EXP("set") void gem_set(int i, float v) { if (i == 12) { OFF = v > 0.5f; return; } int k = i / 3; if (k > 3) return; switch (i % 3) { case 0: PF[k] = v; break; case 1: PG[k] = v; break; case 2: PQ[k] = v; break; } }
EXP("apply") void gem_apply(void) { for (int k = 0; k < 4; k++) calc(k); }
EXP("process") void gem_process(int n) {
  if (OFF) return;
  float *ch[2] = { BL, BR };
  for (int c = 0; c < 2; c++) for (int k = 0; k < 4; k++) {
    if (!CO[k].on) continue;
    const Co *o = &CO[k]; double z1 = ZS[c][k][0], z2 = ZS[c][k][1]; float *p = ch[c];
    for (int i = 0; i < n; i++) { double x = p[i], y = o->b0 * x + z1; z1 = o->b1 * x - o->a1 * y + z2; z2 = o->b2 * x - o->a2 * y; p[i] = (float)y; }
    ZS[c][k][0] = z1; ZS[c][k][1] = z2;
  }
}
/* frequency response in dB: BL[i] = Hz in, BR[i] = dB out */
EXP("resp") void gem_resp(int n) {
  for (int i = 0; i < n; i++) {
    double w = 6.283185307179586 * BL[i] / FS, c1 = cos(w), s1 = sin(w), c2 = cos(2 * w), s2 = sin(2 * w), db = 0.0;
    if (!OFF) for (int k = 0; k < 4; k++) {
      if (!CO[k].on) continue; const Co *o = &CO[k];
      double nr = o->b0 + o->b1 * c1 + o->b2 * c2, ni = -(o->b1 * s1 + o->b2 * s2), dr = 1 + o->a1 * c1 + o->a2 * c2, di = -(o->a1 * s1 + o->a2 * s2);
      db += 10.0 * log10((nr * nr + ni * ni) / (dr * dr + di * di + 1e-30) + 1e-30);
    }
    BR[i] = (float)db;
  }
}

#elif GEM_UNIT == 4
/* ===================== GemVerb ===================== */
/* Stereo algorithmic reverb: pre-delay, 8 damped feedback combs + 4 allpasses per side. Output is 100% wet (the channel's Rv send sets the level).
   Params: 0 decay (RT60, s), 1 damping (0..1), 2 pre-delay (s), 3 low cut (Hz), 4 high cut (Hz). */
#define NC 8
#define NA 4
#define CMAX 4096
#define AMAX 1536
#define PMAX 20000
static const int CBASE[NC] = { 1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617 }, ABASE[NA] = { 556, 441, 341, 225 };
static float cb[2][NC][CMAX], ap[2][NA][AMAX], pd[PMAX], ds[2][NC], cg[NC];
static int clen[2][NC], alen[2][NA], cpos[2][NC], apos[2][NA], pw, plen;
static float DECAY = 1.6f, DAMP = 0.5f, PRE = 0.0f, dmp = 0.4f, norm = 0.2f;
/* Smoother, room-like voicing: 2 input-diffusion allpasses, wet low-cut + high-cut, shorter effective decay, lower level */
#define IMAX 512
static float ia[2][2][IMAX], hpS[2][2], lpS[2][2], hpK = 0.02f, lpK = 0.6f, LOCUT = 160.0f, HICUT = 7500.0f;
static int ilen[2][2], ipos[2][2];
static const int IBASE[2] = { 142, 107 };
EXP("init") void gem_init(float sr) {
  FS = sr; float sc = sr / 44100.0f; if (sc > 2.17f) sc = 2.17f;
  for (int c = 0; c < 2; c++) {
    for (int i = 0; i < NC; i++) { int L = (int)((float)(CBASE[i] + 23 * c) * sc + 0.5f); if (L > CMAX) L = CMAX; clen[c][i] = L; cpos[c][i] = 0; ds[c][i] = 0.0f; }
    for (int i = 0; i < NA; i++) { int L = (int)((float)(ABASE[i] + 11 * c) * sc + 0.5f); if (L > AMAX) L = AMAX; alen[c][i] = L; apos[c][i] = 0; }
  }
  for (int c = 0; c < 2; c++) for (int i = 0; i < 2; i++) { int L = (int)((float)(IBASE[i] + 7 * c) * sc + 0.5f); if (L > IMAX) L = IMAX; ilen[c][i] = L; ipos[c][i] = 0; }
  memset(ia, 0, sizeof ia); memset(hpS, 0, sizeof hpS); memset(lpS, 0, sizeof lpS);
  memset(cb, 0, sizeof cb); memset(ap, 0, sizeof ap); memset(pd, 0, sizeof pd); pw = 0; plen = 0;
}
EXP("set") void gem_set(int i, float v) { switch (i) { case 0: DECAY = v; break; case 1: DAMP = v; break; case 2: PRE = v; break; case 3: LOCUT = v; break; case 4: HICUT = v; break; } }
EXP("apply") void gem_apply(void) {
  float t = DECAY < 0.2f ? 0.2f : DECAY > 5.0f ? 5.0f : DECAY, acc = 0.0f; t = 0.3f + 0.55f * t;
  for (int i = 0; i < NC; i++) { cg[i] = powf(10.0f, -3.0f * (float)clen[0][i] / (FS * t)); acc += 1.0f / (1.0f - cg[i] * cg[i]); }
  norm = 0.21f / sqrtf(2.0f * acc);
  dmp = (DAMP < 0.0f ? 0.0f : DAMP > 1.0f ? 1.0f : DAMP) * 0.8f;
  { float lo = LOCUT < 20.0f ? 20.0f : LOCUT > 1500.0f ? 1500.0f : LOCUT, hi = HICUT < 1000.0f ? 1000.0f : HICUT > 20000.0f ? 20000.0f : HICUT;
    if (hi > 0.45f * FS) hi = 0.45f * FS;
    hpK = 1.0f - expf(-6.2831853f * lo / FS); lpK = 1.0f - expf(-6.2831853f * hi / FS); }
  float p = PRE < 0.0f ? 0.0f : PRE > 0.2f ? 0.2f : PRE; plen = (int)(p * FS); if (plen > PMAX - 1) plen = PMAX - 1;
}
EXP("process") void gem_process(int n) {
  for (int k = 0; k < n; k++) {
    float x = 0.5f * (BL[k] + BR[k]);
    pd[pw] = x; int rp = pw - plen; if (rp < 0) rp += PMAX; x = pd[rp]; if (++pw >= PMAX) pw = 0;
    float o[2];
    for (int c = 0; c < 2; c++) {
      float sum = 0.0f, xi = x;
      for (int i = 0; i < 2; i++) {
        float *b = ia[c][i]; int p = ipos[c][i]; float bo = b[p], out = -xi + bo;
        b[p] = xi + bo * 0.6f; if (fabsf(b[p]) < 1e-20f) b[p] = 0.0f; if (++ipos[c][i] >= ilen[c][i]) ipos[c][i] = 0; xi = out;
      }
      for (int i = 0; i < NC; i++) {
        float *b = cb[c][i]; int p = cpos[c][i]; float y = b[p];
        float s = y * (1.0f - dmp) + ds[c][i] * dmp; if (fabsf(s) < 1e-20f) s = 0.0f; ds[c][i] = s;
        b[p] = xi + s * cg[i]; if (++cpos[c][i] >= clen[c][i]) cpos[c][i] = 0; sum += y;
      }
      for (int i = 0; i < NA; i++) {
        float *b = ap[c][i]; int p = apos[c][i]; float bo = b[p], out = -sum + bo;
        b[p] = sum + bo * 0.5f; if (fabsf(b[p]) < 1e-20f) b[p] = 0.0f; if (++apos[c][i] >= alen[c][i]) apos[c][i] = 0; sum = out;
      }
      sum *= norm;
      lpS[c][0] += lpK * (sum - lpS[c][0]); lpS[c][1] += lpK * (lpS[c][0] - lpS[c][1]);   /* high cut, 12 dB/oct */
      hpS[c][0] += hpK * (lpS[c][1] - hpS[c][0]); hpS[c][1] += hpK * (hpS[c][0] - hpS[c][1]); /* low cut, 12 dB/oct */
      if (fabsf(lpS[c][0]) < 1e-20f) lpS[c][0] = 0.0f; if (fabsf(lpS[c][1]) < 1e-20f) lpS[c][1] = 0.0f;
      if (fabsf(hpS[c][0]) < 1e-20f) hpS[c][0] = 0.0f; if (fabsf(hpS[c][1]) < 1e-20f) hpS[c][1] = 0.0f;
      o[c] = lpS[c][1] - hpS[c][1];
    }
    BL[k] = o[0]; BR[k] = o[1];
  }
}
#endif
