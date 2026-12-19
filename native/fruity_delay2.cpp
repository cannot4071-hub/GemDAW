#include <cmath>
#include <cstdint>

namespace {
constexpr int kMaxFrames = 768000; // 8 seconds at 96 kHz per channel.
alignas(16) float delayL[kMaxFrames];
alignas(16) float delayR[kMaxFrames];
alignas(16) float inL[512];
alignas(16) float inR[512];
alignas(16) float outL[512];
alignas(16) float outR[512];
int writePos = 0;
int sampleRateHz = 48000;
float delaySeconds = 0.375f;
float feedback = 0.35f;
float cutoffHz = 18000.0f;
float inputPan = 0.0f;
float inputVolume = 1.0f;
float mode = 0.0f;
float stereoOffset = 0.0f;
float dryVolume = 1.0f;
float wetVolume = 1.0f;
float lpL = 0.0f, lpR = 0.0f;
float alpha = 1.0f;

inline float clampf(float x, float lo, float hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}
inline int wrapIndex(int x) {
    if (x < 0) x += kMaxFrames;
    if (x >= kMaxFrames) x -= kMaxFrames;
    return x;
}
inline float readDelay(const float* buffer, int delaySamples) {
    return buffer[wrapIndex(writePos - delaySamples)];
}
}

extern "C" {
__attribute__((visibility("default"))) float* l() { return inL; }
__attribute__((visibility("default"))) float* r() { return inR; }

__attribute__((visibility("default"))) void init(int sr) {
    sampleRateHz = sr < 8000 ? 48000 : (sr > 96000 ? 96000 : sr);
    for (int i = 0; i < kMaxFrames; ++i) delayL[i] = delayR[i] = 0.0f;
    writePos = 0;
    lpL = lpR = 0.0f;
    const float fc = clampf(cutoffHz, 20.0f, sampleRateHz * 0.49f);
    alpha = 1.0f - std::exp(-6.28318530718f * fc / sampleRateHz);
}

__attribute__((visibility("default"))) void set(int index, float value) {
    switch (index) {
        case 0: delaySeconds = clampf(value, 0.005f, 8.0f); break;
        case 1: feedback = clampf(value, 0.0f, 0.985f); break;
        case 2: cutoffHz = clampf(value, 20.0f, 20000.0f); break;
        case 3: inputPan = clampf(value, -1.0f, 1.0f); break;
        case 4: inputVolume = clampf(value, 0.0f, 2.0f); break;
        case 5: mode = clampf(value, 0.0f, 2.0f); break;
        case 6: stereoOffset = clampf(value, -0.08f, 0.08f); break;
        case 7: dryVolume = clampf(value, 0.0f, 2.0f); break;
        case 8: wetVolume = clampf(value, 0.0f, 2.0f); break;
        default: break;
    }
}
__attribute__((visibility("default"))) void apply() {
    const float fc = clampf(cutoffHz, 20.0f, sampleRateHz * 0.49f);
    alpha = 1.0f - std::exp(-6.28318530718f * fc / sampleRateHz);
}
__attribute__((visibility("default"))) void jump() {
    for (int i = 0; i < kMaxFrames; ++i) delayL[i] = delayR[i] = 0.0f;
    writePos = 0;
    lpL = lpR = 0.0f;
}
__attribute__((visibility("default"))) void process(int frames) {
    if (frames < 0) return;
    if (frames > 512) frames = 512;
    const float p = (inputPan + 1.0f) * 0.78539816339f;
    const float panL = 1.41421356237f * std::cos(p);
    const float panR = 1.41421356237f * std::sin(p);
    int baseDelay = static_cast<int>(delaySeconds * sampleRateHz);
    if (baseDelay < 1) baseDelay = 1;
    if (baseDelay > kMaxFrames - 2) baseDelay = kMaxFrames - 2;
    const int offset = static_cast<int>(stereoOffset * sampleRateHz);
    int leftDelay = baseDelay + (offset < 0 ? -offset : 0);
    int rightDelay = baseDelay + (offset > 0 ? offset : 0);
    if (leftDelay > kMaxFrames - 2) leftDelay = kMaxFrames - 2;
    if (rightDelay > kMaxFrames - 2) rightDelay = kMaxFrames - 2;

    for (int i = 0; i < frames; ++i) {
        const float dryL = inL[i];
        const float dryR = inR[i];
        const float delayedL = readDelay(delayL, leftDelay);
        const float delayedR = readDelay(delayR, rightDelay);

        lpL += alpha * (delayedL - lpL);
        lpR += alpha * (delayedR - lpR);

        const float inputL = dryL * inputVolume * panL;
        const float inputR = dryR * inputVolume * panR;
        if (mode < 0.5f) {
            delayL[writePos] = inputL + lpL * feedback;
            delayR[writePos] = inputR + lpR * feedback;
        } else if (mode < 1.5f) {
            // INVERT: swap the incoming stereo image once; subsequent repeats
            // retain that swapped image instead of alternating sides.
            delayL[writePos] = inputR + lpL * feedback;
            delayR[writePos] = inputL + lpR * feedback;
        } else {
            // P.PONG: cross-feed every repeat so echoes alternate L/R.
            delayL[writePos] = inputL + lpR * feedback;
            delayR[writePos] = inputR + lpL * feedback;
        }

        inL[i] = dryL * dryVolume + delayedL * wetVolume;
        inR[i] = dryR * dryVolume + delayedR * wetVolume;
        if (++writePos >= kMaxFrames) writePos = 0;
    }
}
__attribute__((visibility("default"))) void setInput(const float* left, const float* right, int frames) {
    if (frames > 512) frames = 512;
    for (int i = 0; i < frames; ++i) {
        inL[i] = left ? left[i] : 0.0f;
        inR[i] = right ? right[i] : inL[i];
    }
}
}
