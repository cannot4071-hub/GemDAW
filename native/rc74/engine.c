/* rc74 sequencer + sample mixer, and JNI glue. Java serializes all calls. */
#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#define NCH 64
#define NST 512
#define NV 64
typedef struct { int w,h,u,sx,sy,nch,steps,cur,playing,bpm10,sel,tab,top,bottom,velocity,popup,oled,zoom,scroll,swing,pat,track; } Ui;
int ui_build(const Ui*, const unsigned char*, int*, int);
int ui_hit(const Ui*, int, int);
static struct { float *d; int n; double rate; float vol; int wave; } ch[NCH];
static struct { int c; double pos, inc; float g; int age, len; } v[NV];
#define NEV 8192
static int ev[NEV*5], nev; /* step, channel, pitch, length, velocity 0..100 */
static unsigned char cells[73*NST];
static double left; static int step, shown, nv;
#define J(r,n) JNIEXPORT r JNICALL Java_com_mrgemstar_daw_Main_##n

J(void,nSample)(JNIEnv *e, jclass k, jint c, jfloatArray a, jint sr) {
    if (c < 0 || c >= NCH) return;
    for (int i = 0; i < NV; i++) if (v[i].c == c) v[i].g = 0;
    free(ch[c].d); ch[c].d = NULL; ch[c].n = 0;
    if (!a) return;
    int n = (*e)->GetArrayLength(e, a);
    if (!(ch[c].d = malloc(n * sizeof(float)))) return;
    (*e)->GetFloatArrayRegion(e, a, 0, n, ch[c].d);
    ch[c].n = n; ch[c].rate = sr / 44100.0;
}
J(void,nMix)(JNIEnv *e, jclass k, jint c, jfloat vol, jint wave) { if (c >= 0 && c < NCH) { ch[c].vol = vol; ch[c].wave = wave; } }
J(void,nNotes)(JNIEnv *e, jclass k, jintArray a) {
    int n = (*e)->GetArrayLength(e, a) / 5; nev = n > NEV ? NEV : n;
    (*e)->GetIntArrayRegion(e, a, 0, nev * 5, (jint*)ev);
}
J(void,nReset)(JNIEnv *e, jclass k) { step = shown = 0; left = 0; memset(v, 0, sizeof v); }
/* Renders mono 16-bit at 44100 Hz; returns the sounding step. */
J(jint,nRender)(JNIEnv *e, jclass k, jshortArray a, jint bpm10, jint swing, jint steps) {
    short out[512]; int n = (*e)->GetArrayLength(e, a); if (n > 512) n = 512;
    double sd = 44100.0 * 150.0 / bpm10;
    for (int i = 0; i < n; i++) {
        if (left <= 0) {
            if (step >= steps) step = 0;
            for (int i = 0; i < nev; i++) {
                int *q = ev + i*5, c = q[1];
                if (q[0] != step || (!ch[c].wave && !ch[c].d)) continue;
                v[nv].c = c; v[nv].pos = 0; v[nv].g = q[4] / 100.f; v[nv].age = 0; v[nv].len = (int)(q[3] * sd);
                v[nv].inc = ch[c].wave ? 440.0 * pow(2, (q[2] - 69) / 12.0) / 44100 : ch[c].rate;
                nv = (nv+1) % NV;
            }
            double sw = sd * swing / 100.0;
            left += sd + ((step & 1) ? -sw : sw);
            shown = step++;
        }
        left -= 1;
        float m = 0;
        for (int j = 0; j < NV; j++) {
            if (v[j].g <= 0) continue;
            int c = v[j].c;
            if (ch[c].wave) { /* 1 saw, 2 square, 3 triangle, 4 sine */
                float x = (float)(v[j].pos - floor(v[j].pos)), o;
                o = ch[c].wave == 1 ? 2*x - 1 : ch[c].wave == 2 ? (x < .5f ? 1 : -1)
                  : ch[c].wave == 3 ? 4*fabsf(x - .5f) - 1 : sinf(6.2831853f*x);
                float env = fminf(1, v[j].age / 220.f);
                int over = v[j].age - v[j].len;
                if (over > 0) env *= 1 - over / 2205.f;
                if (over >= 2205) { v[j].g = 0; continue; }
                m += o * env * v[j].g * ch[c].vol * .25f;
                v[j].age++;
            } else {
                int p = (int)v[j].pos;
                if (p + 1 >= ch[c].n) { v[j].g = 0; continue; }
                float f = (float)(v[j].pos - p);
                m += (ch[c].d[p] + (ch[c].d[p+1] - ch[c].d[p]) * f) * v[j].g * ch[c].vol;
            }
            v[j].pos += v[j].inc;
        }
        out[i] = (short)(fmaxf(-1, fminf(1, m)) * 32767);
    }
    (*e)->SetShortArrayRegion(e, a, 0, n, out);
    return shown;
}
J(jint,nBuild)(JNIEnv *e, jclass k, jintArray s, jintArray o) {
    Ui u; (*e)->GetIntArrayRegion(e, s, 0, 22, (jint*)&u);
    memset(cells, 0, sizeof cells);
    for (int i = 0; i < nev; i++) {
        int *q = ev + i*5;
        if (u.sel < 0) cells[q[1]*NST + q[0]] = 1;
        else if (q[1] == u.sel && q[2] >= 24 && q[2] <= 96)
            for (int t = q[0]; t < q[0] + q[3] && t < NST; t++) cells[(96 - q[2])*NST + t] = t == q[0] ? 1 : 2;
    }
    jint *p = (*e)->GetIntArrayElements(e, o, NULL);
    int n = ui_build(&u, cells, (int*)p, (*e)->GetArrayLength(e, o));
    (*e)->ReleaseIntArrayElements(e, o, p, 0);
    return n;
}
J(jint,nHit)(JNIEnv *e, jclass k, jintArray s, jint x, jint y) {
    Ui u; (*e)->GetIntArrayRegion(e, s, 0, 22, (jint*)&u);
    return ui_hit(&u, x, y);
}
