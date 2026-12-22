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
void gem_blood_init(float); void gem_blood_set(int, float); void gem_blood_apply(void); void gem_blood_process(int);
float *gem_blood_l(void); float *gem_blood_r(void);

static GemInit const init[5] = { gem_init_1, gem_init_2, gem_init_3, gem_init_4, gem_blood_init };
static GemSet const set[5] = { gem_set_1, gem_set_2, gem_set_3, gem_set_4, gem_blood_set };
static GemApply const apply[5] = { gem_apply_1, gem_apply_2, gem_apply_3, gem_apply_4, gem_blood_apply };
static GemProcess const process[5] = { gem_process_1, gem_process_2, gem_process_3, gem_process_4, gem_blood_process };
static GemBuffer const left[5] = { gem_l_1, gem_l_2, gem_l_3, gem_l_4, gem_blood_l };
static GemBuffer const right[5] = { gem_r_1, gem_r_2, gem_r_3, gem_r_4, gem_blood_r };
static float soft_limit(float x) {
    float a = fabsf(x);
    if (a <= 0.9f) return x;
    return copysignf(0.9f + 0.1f * tanhf((a - 0.9f) * 10.0f), x);
}

#define JNI_METHOD(name) Java_com_mrgemstar_daw_Main_##name
#define JNI_EXPORT(ret, name) JNIEXPORT ret JNICALL JNI_METHOD(name)

JNI_EXPORT(void, nGemDspInit)(JNIEnv *env, jclass type, jint plugin, jfloat sample_rate) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 5 && isfinite(sample_rate) && sample_rate >= 8000.0f && sample_rate <= 192000.0f)
        init[plugin](sample_rate);
}

JNI_EXPORT(void, nGemDspSet)(JNIEnv *env, jclass type, jint plugin, jint parameter, jfloat value) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 5 && parameter >= 0
            && parameter < (plugin == 4 ? 6 : 13) && isfinite(value))
        set[plugin](parameter, value);
}

JNI_EXPORT(void, nGemDspApply)(JNIEnv *env, jclass type, jint plugin) {
    (void)env; (void)type;
    if (plugin >= 0 && plugin < 5) apply[plugin]();
}

JNI_EXPORT(void, nGemDspProcess)(JNIEnv *env, jclass type, jint plugin, jfloat wet,
                                 jshortArray pcm, jint count) {
    (void)type;
    if (plugin < 0 || plugin >= 5 || !pcm || !isfinite(wet)) return;
    jsize length = (*env)->GetArrayLength(env, pcm);
    if (count < 0 || count > 512 || count * 2 > length) return;
    if (count == 0) return;
    jshort samples[1024];
    (*env)->GetShortArrayRegion(env, pcm, 0, count * 2, samples);
    if ((*env)->ExceptionCheck(env)) return;
    float *l = left[plugin](), *r = right[plugin]();
    float mix = fmaxf(0.0f, fminf(1.0f, wet));
    for (int i = 0; i < count; i++) {
        l[i] = samples[2 * i] / 32768.0f;
        r[i] = samples[2 * i + 1] / 32768.0f;
    }
    process[plugin](count);
    if (mix == 0.0f) return;
    for (int i = 0; i < count; i++) {
        float dry_l = samples[2 * i] / 32768.0f;
        float dry_r = samples[2 * i + 1] / 32768.0f;
        float out_l = dry_l + (l[i] - dry_l) * mix;
        float out_r = dry_r + (r[i] - dry_r) * mix;
        if (!isfinite(out_l)) out_l = 0.0f;
        if (!isfinite(out_r)) out_r = 0.0f;
        out_l = soft_limit(out_l);
        out_r = soft_limit(out_r);
        samples[2 * i] = (jshort)lrintf(out_l * 32767.0f);
        samples[2 * i + 1] = (jshort)lrintf(out_r * 32767.0f);
    }
    (*env)->SetShortArrayRegion(env, pcm, 0, count * 2, samples);
}
