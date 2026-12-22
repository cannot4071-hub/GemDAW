/*
 * GemDAW low-latency Android audio output.
 *
 * This is the Android/AAudio analogue of an ASIO output controller. The host
 * supplies a real-time-safe renderer; this module requests low-latency output
 * and falls back from exclusive to shared mode when the device cannot grant
 * exclusive access. It does not change system volume or safety processing.
 *
 * Build with the Android NDK and link against libaaudio (-laaudio).
 */
#include <aaudio/AAudio.h>
#include <stdint.h>
#include <string.h>

typedef int32_t (*GemAudioRender)(float *output, int32_t frames,
                                  int32_t channels, int32_t sample_rate,
                                  void *user_data);

typedef struct {
  GemAudioRender render;
  void *user_data;
  int32_t sample_rate;
  int32_t channels;
} GemAudioState;

static AAudioStream *stream;
static GemAudioState state;

static aaudio_data_callback_result_t audio_callback(
    AAudioStream *audio_stream, void *user_data, void *audio_data,
    int32_t num_frames) {
  GemAudioState *audio = (GemAudioState *)user_data;
  float *output = (float *)audio_data;
  const int32_t channels = AAudioStream_getChannelCount(audio_stream);
  const int32_t rate = AAudioStream_getSampleRate(audio_stream);

  if (!audio->render ||
      audio->render(output, num_frames, channels, rate, audio->user_data) < 0) {
    memset(output, 0, (size_t)num_frames * (size_t)channels * sizeof(float));
  }
  return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

static aaudio_error_t open_stream(aaudio_sharing_mode_t sharing_mode,
                                  GemAudioRender render, void *user_data) {
  AAudioStreamBuilder *builder = NULL;
  aaudio_result_t result = AAudio_createStreamBuilder(&builder);
  if (result != AAUDIO_OK) return result;

  state.render = render;
  state.user_data = user_data;
  AAudioStreamBuilder_setDirection(builder, AAUDIO_DIRECTION_OUTPUT);
  AAudioStreamBuilder_setSharingMode(builder, sharing_mode);
  AAudioStreamBuilder_setPerformanceMode(
      builder, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
  AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_FLOAT);
  AAudioStreamBuilder_setChannelCount(builder, AAUDIO_CHANNEL_STEREO);
  AAudioStreamBuilder_setUsage(builder, AAUDIO_USAGE_GAME);
  AAudioStreamBuilder_setContentType(builder, AAUDIO_CONTENT_TYPE_MUSIC);
  AAudioStreamBuilder_setDataCallback(builder, audio_callback, &state);

  result = AAudioStreamBuilder_openStream(builder, &stream);
  AAudioStreamBuilder_delete(builder);
  if (result == AAUDIO_OK) {
    state.sample_rate = AAudioStream_getSampleRate(stream);
    state.channels = AAudioStream_getChannelCount(stream);
    int32_t burst = AAudioStream_getFramesPerBurst(stream);
    if (burst > 0) AAudioStream_setBufferSizeInFrames(stream, burst * 2);
  }
  return result;
}

/* Returns 0 on success; callers should keep render real-time-safe. */
int gem_audio_start(GemAudioRender render, void *user_data) {
  if (stream || !render) return AAUDIO_ERROR_INVALID_STATE;

  aaudio_error_t result =
      open_stream(AAUDIO_SHARING_MODE_EXCLUSIVE, render, user_data);
  if (result != AAUDIO_OK) {
    result = open_stream(AAUDIO_SHARING_MODE_SHARED, render, user_data);
  }
  if (result != AAUDIO_OK) {
    state.render = NULL;
    state.user_data = NULL;
    return result;
  }

  result = AAudioStream_requestStart(stream);
  if (result != AAUDIO_OK) {
    AAudioStream_close(stream);
    stream = NULL;
    state.render = NULL;
    state.user_data = NULL;
  }
  return result;
}

void gem_audio_stop(void) {
  if (!stream) return;
  AAudioStream_requestStop(stream);
  AAudioStream_close(stream);
  stream = NULL;
  state.render = NULL;
  state.user_data = NULL;
}

int32_t gem_audio_sample_rate(void) {
  return stream ? AAudioStream_getSampleRate(stream) : 0;
}

int32_t gem_audio_frames_per_burst(void) {
  return stream ? AAudioStream_getFramesPerBurst(stream) : 0;
}

int32_t gem_audio_buffer_size_frames(void) {
  return stream ? AAudioStream_getBufferSizeInFrames(stream) : 0;
}
