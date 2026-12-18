/* GEMMIE DX10 - compact eight-voice two-operator FM synthesizer (Looproom 1.0.0.0-rc31).
 *
 * Clean-room design inspired by the *idea* of Fruity DX10. Every mapping below (ratios, curves, envelope
 * shapes) is this plugin's own design choice, not a claim about the original's undocumented behaviour.
 *
 * Voice model (per voice):   carrier   = sin(2*pi*cp + index * modulator)
 *                            modulator = sin(2*pi*mp)             mp advances at  note_freq * ratio
 *                            out       = amp_env * (carrier + THRU * mod_env * modulator)
 *   - index    = IDXMAX * WAV^1.5 * modulation envelope * velocity factor, then limited by a bandwidth rule
 *   - amp env  : linear attack -> exponential decay while held (DEC at max = hold) -> exponential release
 *   - mod env  : starts at INIT, glides to SUS with time TIME while held, falls to 0 with REL on release
 *   - vibrato  : one shared LFO moving the pitch of carrier and modulator together (ratio preserved)
 *
 * Anti-aliasing: the FM core runs at 2x the host rate, the mix is decimated with a 47-tap Kaiser FIR,
 * and the modulation index is limited per voice so that carrier + (index+1)*modulator stays below 1.2*fs
 * (partials beyond that would fold back into the audible band even with 2x oversampling).
 *
 * Click control: amplitude is one-pole smoothed after the envelope, voices that are stolen fade out in a few
 * milliseconds before the new note starts, retriggering a sounding note reuses its voice and keeps its phase,
 * and global controls (WAV, THRU, VIB, COARSE, mod COARSE/FINE) glide instead of jumping.
 *
 * Host interface (same shape as the other Gem modules, plus note events):
 *   init(sr)  set(i,v)  apply()  jump()  note_on(note,vel)  note_off(note)  all_off()  process(n)  l() r()
 * set(i,v) takes normalised 0..1 values (see the PARAMETER list). Output: n<=512 frames in l()/r().
 *
 * Build (wasm):  clang --target=wasm32-wasi -O3 -fno-math-errno -std=c99 -nostartfiles -Wl,--no-entry
 *                -Wl,--strip-all -Wl,-z,stack-size=65536 -o assets/gemdx10.wasm native/gem_dx10.c -lm
 */
#include <math.h>

#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif

#define NV    8          /* voices */
#define NP    15         /* parameters */
#define BLK   16         /* control-rate block (samples) */
#define MAXN  512        /* largest process() call */
#define NTAP  47         /* decimation FIR length */
#define RING  64         /* history ring (2x-rate samples), power of two >= NTAP */
#define TWOPI 6.28318530718f
#define IDXMAX 10.0f     /* modulation index (radians) at WAV=1, envelope=1, velocity=1 */
#define VGAIN 0.35f      /* per-voice output level */

/* ---- PARAMETER list: index -> meaning (all 0..1) ---------------------------------------------------- */
enum {
  P_WAV,      /*  0 WAV     tone brightness: scales the modulation index (0 = pure sine)           */
  P_COARSE,   /*  1 COARSE  octave shift, 5 steps: -2 -1 0 +1 +2 (0.5 = no shift)                 */
  P_LFORATE,  /*  2 LFO RATE vibrato rate 0.1 .. 12 Hz (exponential)                              */
  P_VIB,      /*  3 VIB     vibrato depth 0 .. +-100 cents (squared)                              */
  P_ATT,      /*  4 ATT     amplitude attack 2 ms .. 2 s                                          */
  P_DEC,      /*  5 DEC     amplitude decay time constant 30 ms .. 6 s; >=0.98 holds forever      */
  P_REL,      /*  6 REL     amplitude release time constant 4 ms .. 3 s                           */
  P_MCOARSE,  /*  7 COARSE  modulator ratio, 16 steps 0.25 .. 16                                  */
  P_MFINE,    /*  8 FINE    modulator ratio offset, +-7 semitones, cubic (fine near centre 0.5)   */
  P_VELSEN,   /*  9 VEL.SEN velocity -> modulation index (full) and amplitude (half)              */
  P_THRU,     /* 10 THRU    modulator level added to the output                                   */
  P_MINIT,    /* 11 INIT    modulation envelope start level                                       */
  P_MTIME,    /* 12 TIME    time constant INIT -> SUS, 10 ms .. 6 s                               */
  P_MSUS,     /* 13 SUS     modulation envelope sustain level                                     */
  P_MREL      /* 14 REL     modulation release time constant 10 ms .. 3 s                         */
};
static const float DEF[NP] = {.35f,.5f,.3f,0.f,0.f,.78f,.35f,.2f,.5f,.5f,0.f,.65f,.45f,.3f,.35f};
static const float RATIO[16] = {.25f,.5f,1.f,2.f,3.f,4.f,5.f,6.f,7.f,8.f,9.f,10.f,11.f,12.f,14.f,16.f};

enum { S_OFF, S_ATT, S_DEC, S_REL, S_STEAL };   /* amplitude stages */

typedef struct {
  int st;            /* amplitude stage */
  int note;          /* MIDI note */
  int on;            /* key currently down */
  int pnote;         /* note waiting for this voice while it fades out (-1 = none) */
  float vel, pvel;
  float freq;        /* note frequency, Hz, before octave shift and vibrato */
  float amp, g;      /* envelope level and its smoothed version */
  float mod;         /* modulation envelope level */
  float vi, av;      /* velocity factors: index, amplitude */
  float pl, pr;      /* stereo gains */
  double cp, mp;     /* carrier / modulator phase, cycles */
  unsigned age;
} Voice;

static float sr = 48000.f, gs = .02f, kb = .02f, stealK = .99f, hlpK = .9993f;
static float P[NP];
static int dirty = 1;
static Voice V[NV];
static unsigned clk;

/* derived targets */
static float tWav, tThru, tVib, tOct, tRatio, lfoInc, attInc, decK, relK, mKT, mKR;
/* smoothed (what the audio actually uses) */
static float sWav, sThru, sVib, sOct, sRatio, pitchMul = 1.f;
static double lfoPh;

static float H[NTAP], ringL[RING], ringR[RING];
static unsigned rw;
static float dcxL, dcyL, dcxR, dcyR;
static int idle = 1000;
static float outL[MAXN], outR[MAXN];

EXPORT("l") float *dx_l(void) { return outL; }
EXPORT("r") float *dx_r(void) { return outR; }

/* sine of phase x (in cycles) - 9th order polynomial after folding to +-1/4 cycle, error < 1e-8 */
static inline float fsin(float x) {
  float y, y2;
  x -= floorf(x + .5f);
  if (x > .25f) x = .5f - x; else if (x < -.25f) x = -.5f - x;
  y = x * TWOPI; y2 = y * y;
  return y * (1.f + y2 * (-1.6666667e-1f + y2 * (8.3333333e-3f + y2 * (-1.9841270e-4f + y2 * 2.7557319e-6f))));
}
static inline float flush(float x) { return fabsf(x) < 1e-20f ? 0.f : x; }
static inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
/* gentle saturator, exactly +-1 at +-3 with matching slope (Pade tanh) */
static inline float softclip(float x) {
  x = clampf(x, -3.f, 3.f);
  return x * (27.f + x * x) / (27.f + 9.f * x * x);
}
static double bessel0(double x) {
  double s = 1, t = 1; int k;
  for (k = 1; k < 30; k++) { t *= (x / (2 * k)) * (x / (2 * k)); s += t; }
  return s;
}

static void derive(void) {
  float v, tau;
  tWav = powf(P[P_WAV], 1.5f);
  tThru = P[P_THRU];
  v = P[P_VIB]; tVib = v * v * .0595f;                         /* fractional pitch deviation (about 100 cents) */
  tOct = 12.f * (floorf(P[P_COARSE] * 4.f + .5f) - 2.f);
  v = 2.f * P[P_MFINE] - 1.f;
  tRatio = RATIO[(int)floorf(P[P_MCOARSE] * 15.f + .5f)] * exp2f(7.f * v * v * v / 12.f);
  lfoInc = .1f * powf(120.f, P[P_LFORATE]) / sr;
  attInc = 1.f / (.002f * powf(1000.f, P[P_ATT]) * sr);
  if (P[P_DEC] >= .98f) decK = 1.f;
  else { tau = .03f * powf(200.f, P[P_DEC] / .98f); decK = expf(-1.f / (tau * sr)); }
  tau = .004f * powf(750.f, P[P_REL]); relK = expf(-1.f / (tau * sr));
  tau = .01f * powf(600.f, P[P_MTIME]); mKT = 1.f - expf(-1.f / (tau * sr));
  tau = .01f * powf(300.f, P[P_MREL]);  mKR = 1.f - expf(-1.f / (tau * sr));
  dirty = 0;
}

EXPORT("apply") void dx_apply(void) { derive(); }
EXPORT("jump") void dx_jump(void) {
  if (dirty) derive();
  sWav = tWav; sThru = tThru; sVib = tVib; sOct = tOct; sRatio = tRatio;
  pitchMul = exp2f(sOct / 12.f);
}

EXPORT("init") void dx_init(float rate) {
  int i, k; double M = (NTAP - 1) * .5, beta = 6.8, fc = .24, sum = 0, h[NTAP];
  sr = rate > 8000.f ? rate : 48000.f;
  gs = 1.f - expf(-1.f / (.0012f * sr));            /* amplitude smoothing, 1.2 ms */
  kb = 1.f - expf(-(float)BLK / (.02f * sr));       /* global-control glide, 20 ms */
  stealK = expf(-1.f / (.0015f * sr));              /* steal fade, 1.5 ms time constant */
  hlpK = expf(-TWOPI * 10.f / sr);                  /* DC blocker, 10 Hz */
  for (i = 0; i < NP; i++) P[i] = DEF[i];
  /* decimation low-pass: windowed sinc, cutoff 0.24 * (2*fs), Kaiser window, unity DC gain */
  for (k = 0; k < NTAP; k++) {
    double x = k - M, a = 2 * fc * x, s = x == 0 ? 2 * fc : sin(3.14159265358979 * a) / (3.14159265358979 * x);
    double r = x / M, w = bessel0(beta * sqrt(1 - r * r)) / bessel0(beta);
    h[k] = s * w; sum += h[k];
  }
  for (k = 0; k < NTAP; k++) H[k] = (float)(h[k] / sum);
  for (i = 0; i < NV; i++) { V[i].st = S_OFF; V[i].pnote = -1; V[i].g = V[i].amp = V[i].mod = 0.f; }
  for (i = 0; i < RING; i++) ringL[i] = ringR[i] = 0.f;
  rw = 0; lfoPh = 0; dcxL = dcyL = dcxR = dcyR = 0; idle = 1000; clk = 0;
  derive(); dx_jump();
}

EXPORT("set") void dx_set(int i, float v) {
  if (i < 0 || i >= NP || v != v) return;            /* ignore bad index and NaN */
  P[i] = clampf(v, 0.f, 1.f); dirty = 1;
}
EXPORT("get") float dx_get(int i) { return i >= 0 && i < NP ? P[i] : 0.f; }
EXPORT("nparams") int dx_nparams(void) { return NP; }
EXPORT("active") int dx_active(void) { int i, n = 0; for (i = 0; i < NV; i++) n += V[i].st != S_OFF; return n; }

/* ---- note handling ------------------------------------------------------------------------------- */
static void start(Voice *v, int note, float vel) {
  float sens = P[P_VELSEN], p = clampf((note - 60) / 48.f, -1.f, 1.f) * .35f, a = (p + 1.f) * .78539816f;
  v->st = S_ATT; v->note = note; v->on = 1; v->vel = vel; v->pnote = -1;
  v->freq = 440.f * exp2f((note - 69) / 12.f);
  v->amp = 0.f; v->g = 0.f; v->cp = v->mp = 0.0;                  /* fresh voice: starts silent, so phase reset is click-free */
  v->mod = P[P_MINIT];
  v->vi = 1.f - sens * (1.f - vel);
  v->av = 1.f - .5f * sens * (1.f - vel);
  v->pl = cosf(a) * 1.41421356f; v->pr = sinf(a) * 1.41421356f;
  v->age = ++clk;
}

static int pick_voice(void) {
  int i, best = -1; float bs = 1e9f;
  for (i = 0; i < NV; i++) if (V[i].st == S_OFF) return i;        /* 1. a free voice */
  for (i = 0; i < NV; i++) {                                      /* 2. quietest releasing voice */
    if (V[i].st == S_REL && V[i].g < bs) { bs = V[i].g; best = i; }
  }
  if (best >= 0) return best;
  {                                                               /* 3. oldest sounding key, then oldest fading voice */
    unsigned ba = 0xffffffffu;
    for (i = 0; i < NV; i++) if (V[i].st != S_STEAL && V[i].age < ba) { ba = V[i].age; best = i; }
    if (best >= 0) return best;
    for (i = 0; i < NV; i++) if (V[i].age < ba) { ba = V[i].age; best = i; }
  }
  return best;
}

void dx_note_off(int note);
EXPORT("note_on") void dx_note_on(int note, float vel) {
  int i, k;
  if (note < 0 || note > 127 || vel != vel) return;
  if (vel <= 0.f) { dx_note_off(note); return; }            /* MIDI convention: velocity 0 = note off */
  vel = clampf(vel, 0.f, 1.f);
  if (dirty) derive();
  for (i = 0; i < NV; i++)                                        /* repeated note: reuse its voice, keep phase and level */
    if (V[i].note == note && (V[i].st == S_ATT || V[i].st == S_DEC || V[i].st == S_REL)) {
      Voice *v = &V[i], t;
      t = *v; start(v, note, vel); v->amp = t.amp; v->g = t.g; v->cp = t.cp; v->mp = t.mp;
      v->st = S_ATT; return;
    }
  k = pick_voice();
  if (V[k].st == S_OFF) { start(&V[k], note, vel); return; }
  V[k].on = 0; V[k].pnote = note; V[k].pvel = vel; V[k].st = S_STEAL; V[k].age = ++clk;  /* fade out, then start */
}
EXPORT("note_off") void dx_note_off(int note) {
  int i;
  for (i = 0; i < NV; i++) {
    Voice *v = &V[i];
    if (v->st == S_STEAL && v->pnote == note) v->pnote = -1;
    else if (v->note == note && v->on && (v->st == S_ATT || v->st == S_DEC)) { v->on = 0; v->st = S_REL; }
  }
}
EXPORT("all_off") void dx_all_off(void) {
  int i;
  for (i = 0; i < NV; i++) {
    V[i].pnote = -1; V[i].on = 0;
    if (V[i].st == S_ATT || V[i].st == S_DEC) V[i].st = S_REL;
  }
}

/* ---- audio --------------------------------------------------------------------------------------- */
static void block(int off, int m) {
  float bc[NV], bm[NV], imax[NV], mf[NV], vibMax, inv2sr = .5f / sr, nyq = .45f * sr;
  int i, s, k;
  /* glide global controls toward their targets */
  sWav += (tWav - sWav) * kb; sThru += (tThru - sThru) * kb; sVib += (tVib - sVib) * kb;
  sOct += (tOct - sOct) * kb; sRatio += (tRatio - sRatio) * kb;
  if (fabsf(tOct - sOct) < 1e-3f) sOct = tOct;
  pitchMul = exp2f(sOct / 12.f);
  vibMax = 1.f + sVib;
  for (i = 0; i < NV; i++) {                                      /* per-voice values that only change slowly */
    float fc, fm;
    if (V[i].st == S_OFF) continue;
    fc = clampf(V[i].freq * pitchMul, 1.f, nyq / vibMax);          /* carrier never passes 0.45*fs, vibrato included */
    fm = fc * sRatio;
    bc[i] = fc * inv2sr; bm[i] = fm * inv2sr;                      /* phase step per 2x-rate sample */
    {
      float fcv = fc * vibMax, fmv = fm * vibMax;
      imax[i] = (1.2f * sr - fcv) / fmv - 1.f; if (imax[i] < 0.f) imax[i] = 0.f;
      mf[i] = clampf((.95f * sr - fmv) / (.25f * sr), 0.f, 1.f);  /* fade modulator out when it nears the 2x Nyquist */
    }
  }
  for (s = 0; s < m; s++) {
    float l0 = 0, l1 = 0, r0 = 0, r1 = 0, vm, yl, yr;
    lfoPh += lfoInc; if (lfoPh >= 1.0) lfoPh -= 1.0;
    vm = 1.f + sVib * fsin((float)lfoPh);
    for (i = 0; i < NV; i++) {
      Voice *v = &V[i];
      float tgt, kk, idx, th, a, ic, im, mo, c0, c1;
      if (v->st == S_OFF) continue;
      switch (v->st) {                                            /* amplitude envelope */
        case S_ATT: v->amp += attInc; if (v->amp >= 1.f) { v->amp = 1.f; v->st = S_DEC; } break;
        case S_DEC: v->amp *= decK; break;
        case S_REL: v->amp *= relK; break;
        default:    v->amp *= stealK; break;
      }
      v->amp = flush(v->amp);
      v->g += (v->amp - v->g) * gs; v->g = flush(v->g);
      if (v->st == S_STEAL && v->g < .002f) {                     /* faded out: hand the voice to the waiting note */
        if (v->pnote >= 0) { start(v, v->pnote, v->pvel); continue; }
        v->st = S_OFF; v->amp = v->g = v->mod = 0.f; continue;
      }
      if ((v->st == S_REL || v->st == S_DEC) && v->amp < 1e-4f) { /* inaudible (-80 dB): free the voice */
        v->st = S_OFF; v->amp = v->g = v->mod = 0.f; continue;
      }
      if (v->st == S_ATT || v->st == S_DEC) { tgt = P[P_MSUS]; kk = mKT; } else { tgt = 0.f; kk = mKR; }
      v->mod += (tgt - v->mod) * kk; if (tgt == 0.f && v->mod < 1e-6f) v->mod = 0.f;
      idx = IDXMAX * sWav * v->mod * v->vi;
      if (idx > imax[i]) idx = imax[i];
      idx *= mf[i] * (1.f / TWOPI);                               /* radians -> cycles, faded near the limit */
      th = sThru * mf[i] * v->mod * .6f;
      a = v->g * v->av * VGAIN;
      ic = bc[i] * vm; im = bm[i] * vm;
      mo = fsin((float)v->mp);
      c0 = fsin((float)v->cp + idx * mo) + th * mo;
      v->cp += ic; v->mp += im;
      mo = fsin((float)v->mp);
      c1 = fsin((float)v->cp + idx * mo) + th * mo;
      v->cp += ic; v->mp += im;
      if (v->cp >= 1.0) v->cp -= 1.0;
      if (v->mp >= 1.0) { v->mp -= floor(v->mp); }
      c0 *= a; c1 *= a;
      l0 += c0 * v->pl; l1 += c1 * v->pl; r0 += c0 * v->pr; r1 += c1 * v->pr;
    }
    /* decimate the 2x-rate mix */
    ringL[rw & (RING - 1)] = l0; ringR[rw & (RING - 1)] = r0; rw++;
    ringL[rw & (RING - 1)] = l1; ringR[rw & (RING - 1)] = r1;
    yl = yr = 0.f;
    for (k = 0; k < NTAP; k++) { yl += H[k] * ringL[(rw - k) & (RING - 1)]; yr += H[k] * ringR[(rw - k) & (RING - 1)]; }
    yl = softclip(yl); yr = softclip(yr);
    { float o = yl - dcxL + hlpK * dcyL; dcxL = yl; dcyL = flush(o); outL[off + s] = o; }
    { float o = yr - dcxR + hlpK * dcyR; dcxR = yr; dcyR = flush(o); outR[off + s] = o; }
  }
}

EXPORT("process") void dx_process(int n) {
  int done = 0, i;
  if (n > MAXN) n = MAXN;
  if (n < 1) return;
  if (dirty) derive();
  if (dx_active() == 0 && idle > 2 * NTAP) {                       /* nothing sounding and history already silent */
    for (i = 0; i < n; i++) outL[i] = outR[i] = 0.f;
    dcxL = dcyL = dcxR = dcyR = 0.f;
    return;
  }
  while (done < n) { int m = n - done; if (m > BLK) m = BLK; block(done, m); done += m; }
  idle = dx_active() ? 0 : idle + n;
}
