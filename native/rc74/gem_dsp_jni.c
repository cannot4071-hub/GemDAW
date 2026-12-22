#include <jni.h>
#include <math.h>
#include <stddef.h>

typedef void (*GemInit)(float);
typedef void (*GemSet)(int, float);
typedef void (*GemApply)(void);
typedef void (*GemProcess)(int);
typedef float *(*GemBuffer)(void);

void gem_init_1(float); void gem_set_1(int, float); void gem_apply_1(void); void gem_process_1(int); float *gem_l_1(void); float *gem_r_1(void);
void gem_init_2(float); void gem_set_2(int, float); void gem_apply_2(void); void gem_process_2(int); float *gem_l_2(void); float *gem_r_2(void);
void gem_init_3(float); void gem_set_3(int, float); void gem_apply_3(void); void gem_process_3(int); float *gem_l_3(void); float *gem_r_3(void);
void gem_init_4(float); void gem_set_4(int, float); void gem_apply_4(void); void gem_process_4(int); float *gem_l_4(void); float *gem_r_4(void);

static GemInit const init[4] = { gem_init_1, gem_init_2, gem_init_3, gem_init_4 };
static GemSet const set[4] = { gem_set_1, gem_set_2, gem_set_3, gem_set_4 };
static GemApply const apply[4] = { gem_apply_1, gem_apply_2, gem_apply_3, gem_apply_4 };
static GemProcess const process[4] = { gem_process_1, gem_process_2, gem_process_3, gem_process_4 };
static GemBuffer const left[4] = { gem_l_1, gem_l_2, gem_l_3, gem_l_4 };
static GemBuffer const right[4] = { gem_r_1, gem_r_2, gem_r_3, gem_r_4 };

#define JNI_METHOD(name) Java_com_mrgemstar_daw_Main_##name
#define JNI_EXPORT(ret, name) JNIEXPORT ret JNICALL JNI_METHOD(name)

JNI_EXPORT(void, nGemDspInit)(JNIEnv *env, jclass type, jint plugin, jfloat sample_rate) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 4 && isfinite(sample_rate) && sample_rate >= 8000.0f && sample_rate <= 192000.0f)
        init[plugin](sample_rate);
}

JNI_EXPORT(void, nGemDspSet)(JNIEnv *env, jclass type, jint plugin, jint parameter, jfloat value) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 4 && parameter >= 0 && parameter < 13 && isfinite(value))
        set[plugin](parameter, value);
}

JNI_EXPORT(void, nGemDspApply)(JNIEnv *env, jclass type, jint plugin) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 4) apply[plugin]();
}

JNI_EXPORT(void, nGemDspProcess)(JNIEnv *env, jclass type, jint plugin, jfloat wet,
                                 jshortArray pcm, jint count) {
    (void)type;
    if (plugin < 0 || plugin >= 4 || !pcm || !isfinite(wet)) return;
    jsize length = (*env)->GetArrayLength(env, pcm);
    if (count < 0 || count > 512 || count > length) return;
    if (count == 0) return;
    jshort samples[512];
    (*env)->GetShortArrayRegion(env, pcm, 0, count, samples);
    if ((*env)->ExceptionCheck(env)) return;
    float *l = left[plugin](), *r = right[plugin]();
    float mix = fmaxf(0.0f, fminf(1.0f, wet));
    for (int i = 0; i < count; i++) l[i] = r[i] = samples[i] / 32768.0f;
    process[plugin](count);
    for (int i = 0; i < count; i++) {
        float dry = samples[i] / 32768.0f;
        float out = dry + (0.5f * (l[i] + r[i]) - dry) * mix;
        if (!isfinite(out)) out = 0.0f;
        out = fmaxf(-1.0f, fminf(1.0f, out));
        samples[i] = (jshort)lrintf(out * 32767.0f);
    }
    (*env)->SetShortArrayRegion(env, pcm, 0, count, samples);
}
