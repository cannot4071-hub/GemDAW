/* rc74 sequencer + sample mixer and JNI glue. Java serializes native calls with lock. */
#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <limits.h>
#include <stdint.h>
#define NCH 64
#define NST 512
#define NV 64
#define NEV 8192
typedef struct { int w,h,u,sx,sy,nch,steps,cur,playing,bpm10,sel,tab,top,bottom,velocity,popup,oled,zoom,scroll,swing,pat,track; } Ui;
_Static_assert(sizeof(Ui) == 22 * sizeof(int), "Ui JNI layout must remain 22 int32 fields");
int ui_build(const Ui*, const unsigned char*, int*, int);
int ui_hit(const Ui*, int, int);
static struct {
    float *d;
    int n;
    double rate;
    float vol, pan, cutoff, filter, alpha;
    float pan_l, pan_r;
    int wave;
} ch[NCH];
static struct { int c; double pos, inc; float g; int age, len; } v[NV];
static int ev[NEV*5], nev;
static unsigned char cells[73*NST];
static double left; static int step, shown, nv;
#define J(r,n) JNIEXPORT r JNICALL Java_com_mrgemstar_daw_Main_##n
static float limit(float x) {
    float a = fabsf(x);
    if (a <= 0.9f) return x;
    return copysignf(0.9f + 0.1f * tanhf((a - 0.9f) * 10.0f), x);
}

J(void,nSample)(JNIEnv *e, jclass k, jint c, jfloatArray a, jint sr) {
    (void)k;
    if (c < 0 || c >= NCH) return;
    jsize n = a ? (*e)->GetArrayLength(e, a) : 0;
    if (n < 0 || (size_t)n > SIZE_MAX / sizeof(float)) return;
    float *next = NULL;
    if (n > 0) {
        next = (float*)malloc((size_t)n * sizeof(float));
        if (!next) return;
        (*e)->GetFloatArrayRegion(e, a, 0, n, next);
        if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionClear(e); free(next); return; }
    }
    free(ch[c].d); ch[c].d = next; ch[c].n = n;
    ch[c].rate = sr > 0 ? (double)sr / 44100.0 : 1.0;
    for (int i = 0; i < NV; i++) if (v[i].c == c) v[i].g = 0;
}
J(void,nMix)(JNIEnv *e, jclass k, jint c, jfloat vol, jint wave) {
    (void)e; (void)k;
    if (c >= 0 && c < NCH) { ch[c].vol = isfinite(vol) ? fmaxf(0.f, fminf(4.f, vol)) : 0.f; ch[c].wave = wave >= 0 && wave <= 4 ? wave : 0; }
}
J(void,nChannel)(JNIEnv *e, jclass k, jint c, jfloat pan, jfloat cut) {
    (void)e; (void)k;
    if (c < 0 || c >= NCH) return;
    pan = isfinite(pan) ? fmaxf(-1.f, fminf(1.f, pan)) : 0.f;
    cut = isfinite(cut) ? fmaxf(0.f, fminf(1.f, cut)) : 1.f;
    ch[c].pan = pan;
    float angle = (pan + 1.f) * 0.7853981633974483f;
    ch[c].pan_l = cosf(angle);
    ch[c].pan_r = sinf(angle);
    ch[c].cutoff = 80.f * powf(225.f, cut);
    ch[c].alpha = 1.f - expf(-6.283185307179586f * ch[c].cutoff / 44100.f);
}
J(void,nNotes)(JNIEnv *e, jclass k, jintArray a) {
    (void)k;
    if (!a) { nev = 0; return; }
    jsize count = (*e)->GetArrayLength(e, a);
    if (count < 0 || count % 5 != 0) { nev = 0; return; }
    int n = count / 5; if (n > NEV) n = NEV;
    jint tmp[NEV * 5];
    (*e)->GetIntArrayRegion(e, a, 0, n * 5, tmp);
    if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionClear(e); return; }
    int used = 0;
    for (int i = 0; i < n; i++) {
        int *q = tmp + i * 5;
        if (q[0] < 0 || q[0] >= NST || q[1] < 0 || q[1] >= NCH || q[2] < 0 || q[2] > 127 || q[3] < 1 || q[3] > NST || q[4] < 0 || q[4] > 100) continue;
        memcpy(ev + used * 5, q, 5 * sizeof(int)); used++;
    }
    nev = used;
}
J(void,nReset)(JNIEnv *e, jclass k) {
    (void)e; (void)k;
    step = shown = nv = 0; left = 0;
    memset(v, 0, sizeof v);
    for (int i = 0; i < NCH; i++) ch[i].filter = 0.f;
}
J(jint,nRender)(JNIEnv *e, jclass k, jshortArray a, jint bpm10, jint swing, jint steps) {
    (void)k;
    if (!a) return 0;
    jsize length = (*e)->GetArrayLength(e, a);
    if (length < 2) return shown;
    jsize n = length / 2; if (n > 512) n = 512;
    if (bpm10 < 400 || bpm10 > 2400) bpm10 = 1200;
    if (steps < 1 || steps > NST) steps = 16;
    if (swing < 0) swing = 0; if (swing > 100) swing = 100;
    short out[1024]; double sd = 44100.0 * 150.0 / (double)bpm10;
    for (int i = 0; i < n; i++) {
        float track[NCH] = {0};
        if (left <= 0) {
            if (step >= steps) step = 0;
            for (int j = 0; j < nev; j++) {
                int *q = ev + j * 5, c = q[1];
                if (q[0] != step || c < 0 || c >= NCH || (!ch[c].wave && !ch[c].d)) continue;
                int slot = nv; nv = (nv + 1) % NV;
                v[slot].c = c; v[slot].pos = 0; v[slot].g = q[4] / 100.f; v[slot].age = 0;
                v[slot].len = (int)fmin((double)INT_MAX, q[3] * sd);
                v[slot].inc = ch[c].wave ? 440.0 * pow(2.0, (q[2] - 69) / 12.0) / 44100.0 : ch[c].rate;
            }
            double sw = sd * swing / 100.0; left += sd + ((step & 1) ? -sw : sw); shown = step++;
        }
        left -= 1;
        for (int j = 0; j < NV; j++) {
            if (v[j].g <= 0) continue;
            int c = v[j].c; if (c < 0 || c >= NCH) { v[j].g = 0; continue; }
            if (ch[c].wave) {
                float x = (float)(v[j].pos - floor(v[j].pos)), o;
                o = ch[c].wave == 1 ? 2*x-1 : ch[c].wave == 2 ? (x<.5f?1:-1) : ch[c].wave == 3 ? 4*fabsf(x-.5f)-1 : sinf(6.2831853f*x);
                float env = fminf(1.f, v[j].age / 220.f); int over = v[j].age - v[j].len;
                if (over > 0) env *= fmaxf(0.f, 1.f - over / 2205.f);
                if (over >= 2205) { v[j].g = 0; continue; }
                track[c] += o * env * v[j].g * .25f; v[j].age++;
            } else {
                int p = (int)v[j].pos;
                if (!ch[c].d || p < 0 || p + 1 >= ch[c].n) { v[j].g = 0; continue; }
                float f = (float)(v[j].pos - p);
                track[c] += (ch[c].d[p] + (ch[c].d[p+1] - ch[c].d[p]) * f) * v[j].g;
            }
            v[j].pos += v[j].inc;
        }
        float ml = 0.f, mr = 0.f;
        for (int c = 0; c < NCH; c++) {
            if (track[c] == 0.f && ch[c].filter == 0.f) continue;
            ch[c].filter += ch[c].alpha * (track[c] - ch[c].filter);
            float sample = ch[c].filter * ch[c].vol;
            ml += sample * ch[c].pan_l;
            mr += sample * ch[c].pan_r;
        }
        out[2 * i] = (short)(limit(ml) * 32767.f);
        out[2 * i + 1] = (short)(limit(mr) * 32767.f);
    }
    (*e)->SetShortArrayRegion(e, a, 0, n * 2, out); return shown;
}
J(jint,nBuild)(JNIEnv *e, jclass k, jintArray s, jintArray o) {
    (void)k;
    if (!s || !o || (*e)->GetArrayLength(e, s) < 22) return 0;
    Ui u; (*e)->GetIntArrayRegion(e, s, 0, 22, (jint*)&u);
    if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionClear(e); return 0; }
    memset(cells, 0, sizeof cells);
    for (int i = 0; i < nev; i++) {
        int *q = ev + i*5;
        if (q[0] < 0 || q[0] >= NST || q[1] < 0 || q[1] >= NCH) continue;
        if (u.sel < 0) cells[q[1]*NST + q[0]] = 1;
        else if (q[1] == u.sel && q[2] >= 24 && q[2] <= 96)
            for (int t=q[0]; t<q[0]+q[3] && t<NST; t++) cells[(96-q[2])*NST+t] = t==q[0]?1:2;
    }
    jsize cap = (*e)->GetArrayLength(e, o); if (cap <= 0) return 0;
    jint *p = (*e)->GetIntArrayElements(e, o, NULL); if (!p) return 0;
    int n = ui_build(&u, cells, (int*)p, cap);
    (*e)->ReleaseIntArrayElements(e, o, p, 0); return n;
}
J(jint,nHit)(JNIEnv *e, jclass k, jintArray s, jint x, jint y) {
    (void)k; if (!s || (*e)->GetArrayLength(e, s) < 22) return -1;
    Ui u; (*e)->GetIntArrayRegion(e, s, 0, 22, (jint*)&u);
    if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionClear(e); return -1; }
    return ui_hit(&u, x, y);
}