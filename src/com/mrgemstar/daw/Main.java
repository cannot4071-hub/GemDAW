package com.mrgemstar.daw;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class Main extends Activity {
    private static final int REQUEST_MIC_PERMISSION = 1;
    private static final int REQUEST_OPEN_FILE = 2;
    private static final int REQUEST_SAVE_FILE = 3;

    private static final int WAV_HEADER_SIZE = 44;
    private static final int ENCODER_INPUT_BUFFER_SIZE = 1 << 15;
    private static final int FILE_COPY_BUFFER_SIZE = 1 << 16;

    private static final String CACHE_IMPORT = "import";
    private static final String CACHE_DECODED_WAV = "decoded.wav";
    private static final String CACHE_SAVE_OUT = "save_out";
    private static final String CACHE_ENCODER_INPUT = "enc_in";

    private static final String KEYBOARD_KEYS = ",./;[]=zsxdcvgbhnjmlqwertyuiop234567890";

    WebView w;
    ValueCallback<Uri[]> files;
    byte[] pending;
    PermissionRequest mic;
    boolean fromFile;
    volatile boolean kbWanted;

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && w != null) {
            w.requestFocus();
        }
    }

    @JavascriptInterface
    public void kbWant(boolean wanted) {
        kbWanted = wanted;
    }

    static String keyName(int keyCode) {
        if (keyCode >= 29 && keyCode <= 54) {
            return String.valueOf((char) ('a' + keyCode - 29));
        }
        if (keyCode >= 7 && keyCode <= 16) {
            return String.valueOf((char) ('0' + keyCode - 7));
        }

        switch (keyCode) {
            case 55:
                return ",";
            case 56:
                return ".";
            case 76:
                return "/";
            case 74:
                return ";";
            case 71:
                return "[";
            case 72:
                return "]";
            case 70:
                return "=";
            case 19:
                return "up";
            case 20:
                return "down";
            default:
                return null;
        }
    }

    // Hardware (OTG) keyboard: take the key before the WebView and hand it to the page as note on/off.
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (kbWanted && w != null
                && !event.isCtrlPressed()
                && !event.isAltPressed()
                && !event.isMetaPressed()) {
            String key = keyName(event.getKeyCode());
            if (key != null && (key.length() > 1 || KEYBOARD_KEYS.indexOf(key) >= 0)) {
                int action = event.getAction();
                if (action == KeyEvent.ACTION_DOWN || action == KeyEvent.ACTION_UP) {
                    if (event.getRepeatCount() == 0) {
                        final String javascript = "kbNative("
                                + (action == KeyEvent.ACTION_DOWN)
                                + ",'" + key + "')";
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                w.evaluateJavascript(javascript, null);
                            }
                        });
                    }
                    return true;
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);

        w = new WebView(this);
        setContentView(w);
        w.setFocusable(true);
        w.setFocusableInTouchMode(true);
        w.requestFocus();

        WebSettings settings = w.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setAllowFileAccess(false);

        w.addJavascriptInterface(this, "Android");
        w.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"app.local".equals(uri.getHost())) {
                    return null;
                }

                try {
                    String path = uri.getPath().substring(1);
                    if (path.equals(CACHE_DECODED_WAV)) {
                        return new WebResourceResponse(
                                "audio/wav", null, new FileInputStream(cache(path)));
                    }

                    String mimeType = path.endsWith(".wav") ? "audio/wav"
                            : path.endsWith(".js") ? "text/javascript"
                            : path.endsWith(".wasm") ? "application/wasm"
                            : "text/html";
                    return new WebResourceResponse(mimeType, "utf-8", getAssets().open(path));
                } catch (IOException exception) {
                    return null;
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });

        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (checkSelfPermission("android.permission.RECORD_AUDIO") == 0) {
                    request.grant(request.getResources());
                } else {
                    mic = request;
                    requestPermissions(
                            new String[]{"android.permission.RECORD_AUDIO"},
                            REQUEST_MIC_PERMISSION);
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (files != null) {
                    files.onReceiveValue(null);
                }
                files = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(
                                Intent.EXTRA_ALLOW_MULTIPLE,
                                params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(intent, REQUEST_OPEN_FILE);
                return true;
            }
        });

        w.loadUrl("https://app.local/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (mic == null) {
            return;
        }
        if (grantResults.length > 0 && grantResults[0] == 0) {
            mic.grant(mic.getResources());
        } else {
            mic.deny();
        }
        mic = null;
    }

    File cache(String name) {
        return new File(getCacheDir(), name);
    }

    // Imported files arrive in chunks, then get decoded to WAV by the phone's codecs.
    @JavascriptInterface
    public String angleInfo() {
        boolean enabled = false;
        boolean hasPermission = false;
        try {
            ContentResolver resolver = getContentResolver();
            String packages = Settings.Global.getString(
                    resolver, "angle_gl_driver_selection_pkgs");
            String values = Settings.Global.getString(
                    resolver, "angle_gl_driver_selection_values");

            if (packages != null && values != null) {
                String[] packageList = packages.split(",");
                String[] valueList = values.split(",");
                for (int i = 0; i < packageList.length && i < valueList.length; i++) {
                    if (packageList[i].trim().equals(getPackageName())
                            && valueList[i].trim().equals("angle")) {
                        enabled = true;
                    }
                }
            }

            hasPermission = checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        } catch (Exception ignored) {
            // Keep the bridge response available when the device does not expose these settings.
        }

        return "{\"on\":" + enabled
                + ",\"perm\":" + hasPermission
                + ",\"pkg\":\"" + getPackageName()
                + "\",\"sdk\":" + android.os.Build.VERSION.SDK_INT + "}";
    }

    @JavascriptInterface
    public String setAngle(boolean enabled) {
        try {
            ContentResolver resolver = getContentResolver();
            String packageName = getPackageName();
            String packages = Settings.Global.getString(
                    resolver, "angle_gl_driver_selection_pkgs");
            String values = Settings.Global.getString(
                    resolver, "angle_gl_driver_selection_values");

            java.util.ArrayList<String> packageList = new java.util.ArrayList<String>();
            java.util.ArrayList<String> valueList = new java.util.ArrayList<String>();
            if (packages != null && values != null) {
                String[] oldPackages = packages.split(",");
                String[] oldValues = values.split(",");
                for (int i = 0; i < oldPackages.length && i < oldValues.length; i++) {
                    String oldPackage = oldPackages[i].trim();
                    if (oldPackage.length() > 0 && !oldPackage.equals(packageName)) {
                        packageList.add(oldPackage);
                        valueList.add(oldValues[i].trim());
                    }
                }
            }

            if (enabled) {
                packageList.add(packageName);
                valueList.add("angle");
            }

            Settings.Global.putString(
                    resolver,
                    "angle_gl_driver_selection_pkgs",
                    android.text.TextUtils.join(",", packageList));
            Settings.Global.putString(
                    resolver,
                    "angle_gl_driver_selection_values",
                    android.text.TextUtils.join(",", valueList));
            return "ok";
        } catch (SecurityException exception) {
            return "noperm";
        } catch (Exception exception) {
            return "error";
        }
    }

    @JavascriptInterface
    public void restart() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = getPackageManager().getLaunchIntentForPackage(getPackageName());
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Finish the current task even if the launch intent cannot be resolved.
                }

                finishAffinity();
                new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                        new Runnable() {
                            @Override
                            public void run() {
                                android.os.Process.killProcess(android.os.Process.myPid());
                            }
                        },
                        300);
            }
        });
    }

    @JavascriptInterface
    public boolean put(String data, boolean first) {
        try (FileOutputStream output = new FileOutputStream(cache(CACHE_IMPORT), !first)) {
            output.write(Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (IOException exception) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean decode() {
        try {
            toWav(cache(CACHE_IMPORT).getPath(), cache(CACHE_DECODED_WAV));
            return true;
        } catch (Exception exception) {
            clean();
            return false;
        }
    }

    @JavascriptInterface
    public void clean() {
        cache(CACHE_IMPORT).delete();
        cache(CACHE_DECODED_WAV).delete();
    }

    static void toWav(String inputPath, File outputFile) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec decoder = null;

        try (RandomAccessFile output = new RandomAccessFile(outputFile, "rw")) {
            output.setLength(0);
            output.write(new byte[WAV_HEADER_SIZE]);
            extractor.setDataSource(inputPath);

            MediaFormat format = null;
            MediaFormat pcmFormat = null;
            String mimeType = null;
            for (int i = 0; i < extractor.getTrackCount() && format == null; i++) {
                MediaFormat trackFormat = extractor.getTrackFormat(i);
                String trackMimeType = trackFormat.getString(MediaFormat.KEY_MIME);
                if (trackMimeType.startsWith("audio/")) {
                    format = trackFormat;
                    mimeType = trackMimeType;
                    extractor.selectTrack(i);
                }
            }
            if (format == null) {
                throw new IOException("No audio track");
            }

            pcmFormat = format;
            if (mimeType.equals("audio/raw")) {
                ByteBuffer sampleBuffer = ByteBuffer.allocateDirect(1 << 20);
                int sampleSize;
                while ((sampleSize = extractor.readSampleData(sampleBuffer, 0)) >= 0) {
                    byte[] sample = new byte[sampleSize];
                    sampleBuffer.position(0);
                    sampleBuffer.get(sample);
                    output.write(sample);
                    sampleBuffer.clear();
                    extractor.advance();
                }
            } else {
                decoder = MediaCodec.createDecoderByType(mimeType);
                decoder.configure(format, null, null, 0);
                decoder.start();

                MediaCodec.BufferInfo bufferInfo = new MediaCodec.BufferInfo();
                boolean inputEnded = false;
                boolean outputEnded = false;
                int idleCount = 0;
                while (!outputEnded) {
                    if (!inputEnded) {
                        int inputIndex = decoder.dequeueInputBuffer(10000);
                        if (inputIndex >= 0) {
                            int sampleSize = extractor.readSampleData(
                                    decoder.getInputBuffer(inputIndex), 0);
                            if (sampleSize < 0) {
                                decoder.queueInputBuffer(
                                        inputIndex,
                                        0,
                                        0,
                                        0,
                                        MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inputEnded = true;
                            } else {
                                decoder.queueInputBuffer(
                                        inputIndex,
                                        0,
                                        sampleSize,
                                        extractor.getSampleTime(),
                                        0);
                                extractor.advance();
                            }
                        }
                    }

                    int outputIndex = decoder.dequeueOutputBuffer(bufferInfo, 10000);
                    if (outputIndex >= 0) {
                        idleCount = 0;
                        pcmFormat = decoder.getOutputFormat(outputIndex);
                        ByteBuffer decodedBuffer = decoder.getOutputBuffer(outputIndex);
                        decodedBuffer.limit(bufferInfo.offset + bufferInfo.size);
                        decodedBuffer.position(bufferInfo.offset);

                        byte[] decodedData = new byte[bufferInfo.size];
                        decodedBuffer.get(decodedData);
                        output.write(decodedData);
                        decoder.releaseOutputBuffer(outputIndex, false);
                        outputEnded = (bufferInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    } else if (++idleCount > 1000) {
                        throw new IOException("Decoder stalled");
                    }
                }
            }

            int dataSize = (int) (output.length() - WAV_HEADER_SIZE);
            if (dataSize <= 0) {
                throw new IOException("Empty");
            }

            int sampleRate = pcmFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            int channels = pcmFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            int encoding = pcmFormat.containsKey("pcm-encoding")
                    ? pcmFormat.getInteger("pcm-encoding") : 2;
            int bitsPerSample = encoding == 2 ? 16
                    : encoding == 3 ? 8
                    : encoding == 21 ? 24
                    : encoding == 4 || encoding == 22 ? 32
                    : 0;
            if (bitsPerSample == 0) {
                throw new IOException("Unknown PCM format");
            }

            ByteBuffer header = ByteBuffer.allocate(WAV_HEADER_SIZE)
                    .order(ByteOrder.LITTLE_ENDIAN);
            header.put("RIFF".getBytes())
                    .putInt(36 + dataSize)
                    .put("WAVEfmt ".getBytes())
                    .putInt(16)
                    .putShort((short) (encoding == 4 ? 3 : 1))
                    .putShort((short) channels)
                    .putInt(sampleRate)
                    .putInt(sampleRate * channels * bitsPerSample / 8)
                    .putShort((short) (channels * bitsPerSample / 8))
                    .putShort((short) bitsPerSample)
                    .put("data".getBytes())
                    .putInt(dataSize);
            output.seek(0);
            output.write(header.array());
        } finally {
            if (decoder != null) {
                decoder.release();
            }
            extractor.release();
        }
    }

    @JavascriptInterface
    public void save(final String name, String data) {
        fromFile = false;
        pending = Base64.decode(data, Base64.DEFAULT);
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, REQUEST_SAVE_FILE);
            }
        });
    }

    // Large exports arrive in chunks and are saved straight from the cache file.
    @JavascriptInterface
    public boolean sPut(String data, boolean first) {
        try (FileOutputStream output = new FileOutputStream(cache(CACHE_SAVE_OUT), !first)) {
            output.write(Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (Exception exception) {
            return false;
        }
    }

    @JavascriptInterface
    public void saveFile(final String name, final String mimeType) {
        fromFile = true;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mimeType)
                        .putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, REQUEST_SAVE_FILE);
            }
        });
    }

    // Native encoders for M4A (AAC) and OGG (Opus): 16-bit PCM in, finished file in the save cache.
    @JavascriptInterface
    public boolean ePut(String data, boolean first) {
        try (FileOutputStream output = new FileOutputStream(cache(CACHE_ENCODER_INPUT), !first)) {
            output.write(Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (Exception exception) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean canEnc(String format) {
        try {
            boolean isOgg = format.equals("ogg");
            if (isOgg && android.os.Build.VERSION.SDK_INT < 29) {
                return false;
            }

            String mimeType = isOgg ? "audio/opus" : "audio/mp4a-latm";
            for (MediaCodecInfo codecInfo : new MediaCodecList(
                    MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (codecInfo.isEncoder()) {
                    for (String supportedType : codecInfo.getSupportedTypes()) {
                        if (supportedType.equalsIgnoreCase(mimeType)) {
                            return true;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Codec discovery is optional; report unsupported when the platform query fails.
        }
        return false;
    }

    @JavascriptInterface
    public boolean encode(String format, int sampleRate, int channels, int bitRateKbps) {
        MediaCodec encoder = null;
        MediaMuxer muxer = null;
        FileInputStream input = null;
        boolean muxerStarted = false;
        int audioTrack = -1;
        File outputFile = cache(CACHE_SAVE_OUT);

        try {
            boolean isOgg = format.equals("ogg");
            String mimeType = isOgg ? "audio/opus" : "audio/mp4a-latm";
            MediaFormat encoderFormat = MediaFormat.createAudioFormat(
                    mimeType, sampleRate, channels);
            encoderFormat.setInteger(MediaFormat.KEY_BIT_RATE, bitRateKbps * 1000);
            encoderFormat.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1 << 16);
            if (!isOgg) {
                encoderFormat.setInteger(
                        MediaFormat.KEY_AAC_PROFILE,
                        MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            }

            encoder = MediaCodec.createEncoderByType(mimeType);
            encoder.configure(encoderFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            encoder.start();

            outputFile.delete();
            muxer = new MediaMuxer(outputFile.getPath(), isOgg ? 4 : 0);
            input = new FileInputStream(cache(CACHE_ENCODER_INPUT));

            byte[] inputBytes = new byte[ENCODER_INPUT_BUFFER_SIZE];
            MediaCodec.BufferInfo bufferInfo = new MediaCodec.BufferInfo();
            boolean inputEnded = false;
            boolean outputEnded = false;
            long inputPosition = 0;
            int idleCount = 0;
            int frameSize = 2 * channels;

            while (!outputEnded) {
                if (!inputEnded) {
                    int inputIndex = encoder.dequeueInputBuffer(10000);
                    if (inputIndex >= 0) {
                        ByteBuffer inputBuffer = encoder.getInputBuffer(inputIndex);
                        inputBuffer.clear();
                        int wanted = Math.min(inputBytes.length, inputBuffer.capacity());
                        wanted -= wanted % frameSize;

                        int bytesRead = 0;
                        int read;
                        while (bytesRead < wanted
                                && (read = input.read(inputBytes, bytesRead, wanted - bytesRead)) > 0) {
                            bytesRead += read;
                        }
                        bytesRead -= bytesRead % frameSize;
                        long presentationTimeUs = inputPosition / frameSize * 1000000L / sampleRate;

                        if (bytesRead <= 0) {
                            encoder.queueInputBuffer(
                                    inputIndex,
                                    0,
                                    0,
                                    presentationTimeUs,
                                    MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputEnded = true;
                        } else {
                            inputBuffer.put(inputBytes, 0, bytesRead);
                            encoder.queueInputBuffer(
                                    inputIndex, 0, bytesRead, presentationTimeUs, 0);
                            inputPosition += bytesRead;
                        }
                    }
                }

                int outputIndex = encoder.dequeueOutputBuffer(bufferInfo, 10000);
                if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    audioTrack = muxer.addTrack(encoder.getOutputFormat());
                    muxer.start();
                    muxerStarted = true;
                } else if (outputIndex >= 0) {
                    idleCount = 0;
                    ByteBuffer outputBuffer = encoder.getOutputBuffer(outputIndex);
                    if ((bufferInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                        bufferInfo.size = 0;
                    }
                    if (bufferInfo.size > 0 && muxerStarted) {
                        outputBuffer.position(bufferInfo.offset);
                        outputBuffer.limit(bufferInfo.offset + bufferInfo.size);
                        muxer.writeSampleData(audioTrack, outputBuffer, bufferInfo);
                    }
                    encoder.releaseOutputBuffer(outputIndex, false);
                    outputEnded = (bufferInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                } else if (inputEnded && ++idleCount > 3000) {
                    throw new IOException("Encoder stalled");
                }
            }
            return muxerStarted;
        } catch (Throwable exception) {
            outputFile.delete();
            return false;
        } finally {
            try {
                if (input != null) {
                    input.close();
                }
            } catch (Exception ignored) {
                // Best-effort cleanup.
            }
            try {
                if (encoder != null) {
                    encoder.stop();
                    encoder.release();
                }
            } catch (Exception ignored) {
                // The codec may already have stopped after an earlier failure.
            }
            try {
                if (muxer != null) {
                    if (muxerStarted) {
                        muxer.stop();
                    }
                    muxer.release();
                }
            } catch (Exception ignored) {
                // The muxer may not have reached its started state.
            }
            cache(CACHE_ENCODER_INPUT).delete();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        Uri uri = (resultCode == RESULT_OK && data != null) ? data.getData() : null;

        if (requestCode == REQUEST_OPEN_FILE && files != null) {
            Uri[] selectedFiles = uri == null ? null : new Uri[]{uri};
            if (resultCode == RESULT_OK && data != null && data.getClipData() != null) {
                ClipData clipData = data.getClipData();
                selectedFiles = new Uri[clipData.getItemCount()];
                for (int i = 0; i < selectedFiles.length; i++) {
                    selectedFiles[i] = clipData.getItemAt(i).getUri();
                }
            }
            files.onReceiveValue(selectedFiles);
            files = null;
        }

        if (requestCode == REQUEST_SAVE_FILE && fromFile) {
            fromFile = false;
            if (uri != null) {
                try {
                    InputStream input = new FileInputStream(cache(CACHE_SAVE_OUT));
                    OutputStream output = getContentResolver().openOutputStream(uri);
                    byte[] buffer = new byte[FILE_COPY_BUFFER_SIZE];
                    int bytesRead;
                    while ((bytesRead = input.read(buffer)) > 0) {
                        output.write(buffer, 0, bytesRead);
                    }
                    output.close();
                    input.close();
                    Toast.makeText(this, "Saved", 0).show();
                } catch (IOException exception) {
                    Toast.makeText(this, "Could not save. Try another folder.", 1).show();
                }
            }
            cache(CACHE_SAVE_OUT).delete();
        } else if (requestCode == REQUEST_SAVE_FILE && uri != null && pending != null) {
            try {
                OutputStream output = getContentResolver().openOutputStream(uri);
                output.write(pending);
                output.close();
                Toast.makeText(this, "Saved", 0).show();
            } catch (IOException exception) {
                Toast.makeText(this, "Could not save. Try another folder.", 1).show();
            }
            pending = null;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (w != null) {
            w.evaluateJavascript("stop()", null);
        }
    }
}
