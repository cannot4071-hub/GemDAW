package com.mrgemstar.daw;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.*;
import android.widget.Toast;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.text.InputType;
import org.json.*;
import java.io.*;
import java.nio.*;
import java.util.*;

/** rc74: native shell, no WebView. The project stays as the original JSON so unknown fields survive. */
public class Main extends Activity {
    static { System.loadLibrary("rc74"); }
    static native void nSample(int c, float[] d, int sr);
    static native void nMix(int c, float vol, int wave);
    static native void nNotes(int[] events);
    static native void nReset();
    static native int nRender(short[] out, int bpm10, int swing, int steps);
    static native int nBuild(int[] state, int[] out);
    static native int nHit(int[] state, int x, int y);

    private static final String[] KIT = {"Kick", "NGGYUSnare", "DanceClap", "HiHatClosed", "HiHatOpen",
            "Rimmshot", "Sidestick", "Cowbell", "Tambourine", "Cabasa", "Snap"};

    private final Object lock = new Object();
    private final int[] s = new int[22]; // geometry, sequencer and native menu state
    private int pat;
    private JSONObject project;
    private volatile boolean playing;
    private Thread audio;
    private View view;
    private FrameLayout content;
    private long lastTap;

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        s[2] = 1;
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        s[11] = 0; s[12] = prefs.getInt("top", 1); s[13] = prefs.getInt("bottom", 1);
        s[14] = prefs.getInt("velocity", 1); s[16] = prefs.getInt("oled", 0); s[21] = 0;
        s[17] = prefs.getInt("zoom", 100); s[18] = prefs.getInt("latency", 0);
        view = new Surface(this);
        content = new FrameLayout(this);
        content.setBackgroundColor(0xff0d1319);
        content.addView(view, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.setOnApplyWindowInsetsListener((container, insets) -> {
            int top, right, bottom, left;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(
                        android.view.WindowInsets.Type.systemBars()
                                | android.view.WindowInsets.Type.displayCutout());
                top = safe.top; right = safe.right; bottom = safe.bottom; left = safe.left;
            } else {
                top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight();
                bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft();
            }
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) view.getLayoutParams();
            if (lp.leftMargin != left || lp.topMargin != top
                    || lp.rightMargin != right || lp.bottomMargin != bottom) {
                lp.setMargins(left, top, right, bottom);
                view.setLayoutParams(lp);
            }
            return insets;
        });
        getWindow().setStatusBarColor(0xff0d1319);
        getWindow().setNavigationBarColor(0xff0d1319);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
        setContentView(content);
        content.requestApplyInsets();
        try {
            File f = new File(getFilesDir(), "rc74.json");
            load(f.exists() ? new JSONObject(text(new FileInputStream(f))) : fresh());
        } catch (Exception e) {
            toast("Could not restore project");
            try { load(fresh()); } catch (Exception x) { throw new RuntimeException(x); }
        }
    }

    private static JSONObject fresh() throws JSONException {
        JSONArray ch = new JSONArray();
        for (String k : KIT) ch.put(new JSONObject().put("name", k).put("type", "sample").put("file", k)
                .put("vol", .8).put("gain", 1).put("mute", false).put("solo", false));
        String[][] synths = {{"Bass", "sawtooth", "36"}, {"Lead", "square", "60"}, {"Keys", "triangle", "60"}, {"Pad", "sine", "48"}};
        for (String[] k : synths) ch.put(new JSONObject().put("name", k[0]).put("type", k[1])
                .put("base", Integer.parseInt(k[2])).put("vol", .5).put("gain", 1));
        return new JSONObject().put("bpm", 120).put("swing", 0).put("steps", 16).put("master", 1)
                .put("ch", ch).put("pats", new JSONArray().put(new JSONObject()));
    }

    private void load(JSONObject p) throws JSONException {
        JSONArray ch = p.getJSONArray("ch");
        for (int i = 0; i < ch.length(); i++) ch.getJSONObject(i);
        if (p.optJSONArray("pats") == null) p.put("pats", new JSONArray().put(new JSONObject()));
        if (p.getJSONArray("pats").optJSONObject(0) == null) p.getJSONArray("pats").put(0, new JSONObject());
        synchronized (lock) {
            project = p;
            pat = 0;
            s[10] = -1;
            s[3] = s[4] = 0;
            s[5] = Math.min(64, ch.length());
            s[21] = Math.max(0, Math.min(s[21], Math.max(0, s[5] - 1)));
            s[9] = (int) Math.round(Math.max(40, Math.min(240, p.optDouble("bpm", 120))) * 10);
            s[19] = p.optInt("swing", 0); s[20] = pat;
            for (int i = 0; i < 64; i++) {
                nSample(i, null, 0);
                JSONObject c = ch.optJSONObject(i);
                if (c != null && "sample".equals(c.optString("type"))) sample(i, c.optString("file"));
            }
            sync();
            nReset();
        }
        view.invalidate();
    }

    private JSONArray notes(int row) {
        return project.optJSONArray("pats").optJSONObject(pat).optJSONArray(String.valueOf(row));
    }

    /** Pushes volumes and the current pattern into the engine. */
    private void sync() {
        synchronized (lock) {
            JSONArray ch = project.optJSONArray("ch");
            boolean solo = false;
            for (int i = 0; i < s[5]; i++) solo |= ch.optJSONObject(i).optBoolean("solo");
            JSONArray lens = project.optJSONArray("lens");
            int len = lens == null ? 16 : lens.optInt(pat, 16);
            s[6] = len > 0 && len <= 512 ? len : 16;
            int[] ev = new int[8192 * 5];
            int count = 0;
            for (int i = 0; i < s[5]; i++) {
                JSONObject c = ch.optJSONObject(i);
                boolean quiet = c.optBoolean("mute") || (solo && !c.optBoolean("solo"));
                nMix(i, quiet ? 0 : (float) (c.optDouble("vol", .8) * c.optDouble("gain", 1) * project.optDouble("master", 1)), wave(c));
                JSONArray n = notes(i);
                if (n == null) continue;
                for (int k = 0; k < n.length(); k++) {
                    JSONArray note = n.optJSONArray(k);
                    if (note == null) continue;
                    int t = note.optInt(0, -1);
                    if (t < 0 || t >= s[6] || count >= ev.length) continue;
                    ev[count++] = t; ev[count++] = i; ev[count++] = note.optInt(1);
                    ev[count++] = Math.max(1, Math.min(512, note.optInt(2, 1)));
                    ev[count++] = Math.max(1, Math.min(100, (int) (note.optDouble(3, .9) * 100)));
                }
            }
            nNotes(java.util.Arrays.copyOf(ev, count));
        }
    }

    private static int wave(JSONObject c) {
        String t = c.optString("type");
        return t.equals("sample") || t.equals("audio") ? 0 : t.equals("square") ? 2
                : t.equals("triangle") ? 3 : t.equals("sine") ? 4 : 1;
    }

    private void sample(int i, String name) {
        try (InputStream in = getAssets().open("samples/" + name + ".wav")) {
            ByteBuffer b = ByteBuffer.wrap(bytes(in)).order(ByteOrder.LITTLE_ENDIAN);
            int format = 1, chans = 1, rate = 44100, bits = 16, p = 12;
            while (p + 8 <= b.limit()) {
                int id = b.getInt(p), size = b.getInt(p + 4);
                p += 8;
                if (id == 0x20746d66) { // "fmt "
                    format = b.getShort(p) & 0xffff;
                    chans = b.getShort(p + 2);
                    rate = b.getInt(p + 4);
                    bits = b.getShort(p + 14);
                    if (format == 0xfffe) format = b.getShort(p + 24);
                } else if (id == 0x61746164) { // "data"
                    int w = bits / 8;
                    float[] d = new float[Math.min(size, b.limit() - p) / (w * chans)];
                    for (int f = 0; f < d.length; f++) {
                        for (int c = 0; c < chans; c++) {
                            int o = p + (f * chans + c) * w;
                            float x = format == 3 ? b.getFloat(o)
                                    : bits == 8 ? ((b.get(o) & 255) - 128) / 128f
                                    : bits == 16 ? b.getShort(o) / 32768f
                                    : bits == 24 ? ((b.get(o) & 255) << 8 | (b.get(o + 1) & 255) << 16 | b.get(o + 2) << 24) / 2147483648f
                                    : b.getInt(o) / 2147483648f;
                            d[f] += x / chans;
                        }
                    }
                    nSample(i, d, rate);
                    return;
                }
                p += size + (size & 1);
            }
        } catch (Exception e) {
            toast("Missing or unreadable sample: " + name);
        }
    }

    private void play() {
        playing = true;
        s[8] = 1;
        synchronized (lock) { nReset(); }
        audio = new Thread(() -> {
            int min = AudioTrack.getMinBufferSize(44100, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            AudioTrack t = new AudioTrack(
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build(),
                    new AudioFormat.Builder().setSampleRate(44100).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build(),
                    Math.max(min, s[18] == 0 ? 4096 : 8192), AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE);
            short[] buf = new short[512];
            t.play();
            while (playing) {
                synchronized (lock) {
                    s[7] = nRender(buf, s[9], project.optInt("swing"), s[6]);
                }
                t.write(buf, 0, buf.length);
                view.postInvalidate();
            }
            t.release();
        });
        audio.start();
    }

    private void halt() {
        playing = false;
        s[8] = 0;
        if (audio != null) try { audio.join(); } catch (InterruptedException ignored) { }
        audio = null;
        view.invalidate();
    }

    private void saveUi() {
        getPreferences(MODE_PRIVATE).edit().putInt("top", s[12]).putInt("bottom", s[13])
                .putInt("velocity", s[14]).putInt("oled", s[16]).putInt("zoom", s[17])
                .putInt("latency", s[18]).apply();
    }

    private void moveTrack(int from, int to) throws JSONException {
        synchronized (lock) {
            JSONArray ch = project.getJSONArray("ch");
            if (from < 0 || to < 0 || from >= ch.length() || to >= ch.length() || from == to) return;
            int selectedNoteTrack = s[10];
            JSONObject moved = ch.getJSONObject(from);
            ch.remove(from); ch.put(to, moved);
            JSONArray pats = project.getJSONArray("pats");
            for (int p = 0; p < pats.length(); p++) {
                JSONObject pattern = pats.optJSONObject(p); if (pattern == null) continue;
                JSONObject reordered = new JSONObject();
                for (int i = 0; i < ch.length(); i++) {
                    int old = i;
                    if (from < to) { if (i >= from && i < to) old = i + 1; else if (i == to) old = from; }
                    else { if (i > to && i <= from) old = i - 1; else if (i == to) old = from; }
                    if (pattern.has(String.valueOf(old))) reordered.put(String.valueOf(i), pattern.get(String.valueOf(old)));
                }
                pats.put(p, reordered);
            }
            if (selectedNoteTrack == from) s[10] = to;
            else if (from < to && selectedNoteTrack > from && selectedNoteTrack <= to) s[10]--;
            else if (from > to && selectedNoteTrack >= to && selectedNoteTrack < from) s[10]++;
            s[21] = to; sync();
        }
    }

    private void renameTrack() throws JSONException {
        JSONArray ch = project.getJSONArray("ch");
        int index = Math.max(0, Math.min(s[21], ch.length() - 1));
        JSONObject channel = ch.optJSONObject(index);
        if (channel == null) return;
        EditText name = new EditText(this);
        name.setSingleLine(true);
        name.setText(channel.optString("name", "Track " + (index + 1)));
        new AlertDialog.Builder(this).setTitle("Rename track").setView(name)
                .setNegativeButton("Cancel", null).setPositiveButton("Save", (d, w) -> {
                    String value = name.getText().toString().trim();
                    if (!value.isEmpty()) try { channel.put("name", value); view.invalidate(); }
                    catch (JSONException ignored) { }
                }).show();
    }

    private void duplicateTrack() throws JSONException {
        JSONArray ch = project.getJSONArray("ch");
        int from = Math.max(0, Math.min(s[21], ch.length() - 1));
        if (ch.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
        JSONObject source = ch.optJSONObject(from);
        if (source == null || "sample".equals(source.optString("type")) || "audio".equals(source.optString("type"))) {
            toast("Duplicate is available for instrument tracks"); return;
        }
        JSONObject duplicate = new JSONObject(source.toString());
        duplicate.put("name", source.optString("name", "Track") + " copy");
        ch.put(duplicate);
        int target = ch.length() - 1;
        JSONArray pats = project.getJSONArray("pats");
        for (int i = 0; i < pats.length(); i++) {
            JSONObject pattern = pats.optJSONObject(i);
            if (pattern != null && pattern.has(String.valueOf(from)))
                pattern.put(String.valueOf(target), new JSONArray(pattern.getJSONArray(String.valueOf(from)).toString()));
        }
        s[5] = Math.min(64, ch.length()); s[21] = target;
        if (s[11] == 1) s[10] = target;
        sync(); view.invalidate(); toast("Instrument track duplicated");
    }

    private void toggleTrackMute() throws JSONException {
        JSONArray ch = project.getJSONArray("ch");
        int index = Math.max(0, Math.min(s[21], ch.length() - 1));
        JSONObject channel = ch.optJSONObject(index);
        if (channel == null) return;
        boolean muted = !channel.optBoolean("mute", false);
        channel.put("mute", muted); sync(); view.invalidate();
        toast((muted ? "Muted " : "Unmuted ") + channel.optString("name", "track"));
    }

    private void browseSamples() {
        try {
            if (s[5] >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
            ArrayList<String> files = new ArrayList<>();
            String[] assets = getAssets().list("samples");
            if (assets == null) { toast("No built-in sample folder is available"); return; }
            for (String file : assets) {
                if (file != null && file.toLowerCase(java.util.Locale.US).endsWith(".wav"))
                    files.add(file.substring(0, file.length() - 4));
            }
            Collections.sort(files, String.CASE_INSENSITIVE_ORDER);
            if (files.isEmpty()) { toast("No built-in WAV samples are available"); return; }
            String[] names = files.toArray(new String[0]);
            new AlertDialog.Builder(this).setTitle("Add built-in sample")
                    .setItems(names, (d, which) -> {
                        try {
                            synchronized (lock) {
                                JSONArray ch = project.getJSONArray("ch");
                                if (ch.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
                                String name = names[which];
                                ch.put(new JSONObject().put("name", name).put("type", "sample")
                                        .put("file", name).put("vol", .8).put("gain", 1)
                                        .put("mute", false).put("solo", false));
                                s[5] = ch.length();
                                s[21] = ch.length() - 1;
                                sample(s[21], name);
                                sync();
                            }
                            view.invalidate();
                            toast("Added " + names[which]);
                        } catch (Exception e) { toast("Could not add sample: " + e.getMessage()); }
                    }).show();
        } catch (IOException e) {
            toast("Could not open built-in samples: " + e.getMessage());
        }
    }

    private void browseInstruments() {
        if (s[5] >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
        String[] types = {"Sawtooth", "Square", "Triangle", "Sine"};
        new AlertDialog.Builder(this).setTitle("Add built-in instrument")
                .setItems(types, (d, which) -> {
                    try {
                        synchronized (lock) {
                            JSONArray ch = project.getJSONArray("ch");
                            if (ch.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
                            String[] waves = {"sawtooth", "square", "triangle", "sine"};
                            ch.put(new JSONObject().put("name", types[which]).put("type", waves[which])
                                    .put("base", 60).put("vol", .5).put("gain", 1)
                                    .put("mute", false).put("solo", false));
                            s[5] = ch.length();
                            s[21] = ch.length() - 1;
                            sync();
                        }
                        view.invalidate();
                        toast("Added " + types[which]);
                    } catch (Exception e) { toast("Could not add instrument: " + e.getMessage()); }
                }).show();
    }

    private void adjustTrackVolume(int direction) throws JSONException {
        JSONArray ch = project.getJSONArray("ch");
        if (ch.length() == 0) return;
        int index = Math.max(0, Math.min(s[21], ch.length() - 1));
        JSONObject channel = ch.optJSONObject(index);
        if (channel == null) return;
        double volume = Math.max(0, Math.min(4, channel.optDouble("vol", .8) + direction * .1));
        channel.put("vol", Math.round(volume * 100.0) / 100.0);
        sync();
        view.invalidate();
    }

    private void setPatternLength() {
        EditText length = new EditText(this);
        length.setInputType(InputType.TYPE_CLASS_NUMBER);
        length.setText(String.valueOf(s[6]));
        new AlertDialog.Builder(this).setTitle("Pattern length (1–512 steps)").setView(length)
                .setNegativeButton("Cancel", null).setPositiveButton("Set", (d, w) -> {
                    try {
                        int value = Integer.parseInt(length.getText().toString());
                        value = Math.max(1, Math.min(512, value));
                        JSONArray lens = project.optJSONArray("lens");
                        if (lens == null) { lens = new JSONArray(); project.put("lens", lens); }
                        while (lens.length() < project.getJSONArray("pats").length()) lens.put(16);
                        lens.put(pat, value);
                        sync();
                        view.invalidate();
                    } catch (Exception e) { toast("Enter a pattern length from 1 to 512"); }
                }).show();
    }

    private void chooseWavExport() {
        s[15] = 0;
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("audio/wav")
                .putExtra(Intent.EXTRA_TITLE, "pattern-" + (pat + 1) + ".wav");
        startActivityForResult(create, 5);
    }

    private static void writeLe(OutputStream out, long value, int bytes) throws IOException {
        for (int i = 0; i < bytes; i++) out.write((int) (value >>> (8 * i)) & 255);
    }

    private static void writeWavHeader(OutputStream out, long frames) throws IOException {
        long dataSize = frames * 2;
        out.write(new byte[]{'R','I','F','F'});
        writeLe(out, 36 + dataSize, 4);
        out.write(new byte[]{'W','A','V','E','f','m','t',' '});
        writeLe(out, 16, 4);
        writeLe(out, 1, 2);
        writeLe(out, 1, 2);
        writeLe(out, 44100, 4);
        writeLe(out, 88200, 4);
        writeLe(out, 2, 2);
        writeLe(out, 16, 2);
        out.write(new byte[]{'d','a','t','a'});
        writeLe(out, dataSize, 4);
    }

    private void exportPatternWav(Uri uri) {
        halt();
        final int steps = Math.max(1, Math.min(512, s[6]));
        final int bpm10 = s[9];
        final int swing = s[19];
        double samplesPerStep = 44100.0 * 150.0 / bpm10;
        double swingAdjustment = steps % 2 == 0 ? 0 : samplesPerStep * swing / 100.0;
        final long frames = (long) Math.ceil(steps * samplesPerStep + swingAdjustment);
        new Thread(() -> {
            try (OutputStream raw = getContentResolver().openOutputStream(uri, "wt")) {
                if (raw == null) throw new IOException("Could not open the selected file");
                BufferedOutputStream out = new BufferedOutputStream(raw);
                writeWavHeader(out, frames);
                short[] pcm = new short[512];
                byte[] pcmBytes = new byte[pcm.length * 2];
                synchronized (lock) { sync(); nReset(); }
                long remaining = frames;
                while (remaining > 0) {
                    int count = (int) Math.min(pcm.length, remaining);
                    synchronized (lock) { nRender(pcm, bpm10, swing, steps); }
                    for (int i = 0; i < count; i++) {
                        pcmBytes[i * 2] = (byte) pcm[i];
                        pcmBytes[i * 2 + 1] = (byte) (pcm[i] >>> 8);
                    }
                    out.write(pcmBytes, 0, count * 2);
                    remaining -= count;
                }
                out.flush();
                runOnUiThread(() -> toast("WAV pattern export saved"));
            } catch (Exception e) {
                runOnUiThread(() -> toast("WAV export failed: " + e.getMessage()));
            } finally {
                synchronized (lock) { nReset(); }
            }
        }, "GemDAW-WAV-export").start();
    }

    private void notebook() throws JSONException {
        JSONObject meta = project.optJSONObject("meta");
        if (meta == null) { meta = new JSONObject(); project.put("meta", meta); }
        final JSONObject targetMeta = meta;
        EditText input = new EditText(this); input.setMinLines(7); input.setGravity(android.view.Gravity.TOP);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setText(meta.optString("notes", ""));
        new AlertDialog.Builder(this).setTitle("Session notebook").setView(input)
                .setNeutralButton("Copy", (d, w) -> {
                    String notes = input.getText().toString();
                    ClipboardManager clipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (clipboard != null) clipboard.setPrimaryClip(ClipData.newPlainText("GemDAW session notes", notes));
                    toast("Notebook copied");
                })
                .setNegativeButton("Clear", (d, w) -> new AlertDialog.Builder(this)
                        .setTitle("Clear notebook?").setMessage("This removes the notes stored in this project.")
                        .setNegativeButton("Cancel", null).setPositiveButton("Clear", (cd, cw) -> {
                            targetMeta.remove("notes"); targetMeta.remove("notesUpdated"); view.invalidate(); toast("Notebook cleared");
                        }).show())
                .setPositiveButton("Save", (d, w) -> {
                    try { targetMeta.put("notes", input.getText().toString()); targetMeta.put("notesUpdated", System.currentTimeMillis()); }
                    catch (JSONException ignored) { }
                    view.invalidate(); toast("Notebook saved");
                }).show();
    }

    private JSONArray markerList() throws JSONException {
        JSONArray markers = project.optJSONArray("markers");
        if (markers == null) { markers = new JSONArray(); project.put("markers", markers); }
        return markers;
    }

    private void sortMarkers() throws JSONException {
        JSONArray markers = markerList();
        ArrayList<JSONObject> ordered = new ArrayList<>();
        for (int i = 0; i < markers.length(); i++) {
            JSONObject marker = markers.optJSONObject(i); if (marker != null) ordered.add(marker);
        }
        Collections.sort(ordered, (a, b) -> Integer.compare(a.optInt("step"), b.optInt("step")));
        JSONArray sorted = new JSONArray(); for (JSONObject marker : ordered) sorted.put(marker);
        project.put("markers", sorted);
    }

    private void addMarkerAt(int step) throws JSONException {
        JSONArray marks = markerList();
        EditText name = new EditText(this); name.setSingleLine(true);
        name.setText(step == 0 ? "Intro" : "Marker " + (marks.length() + 1));
        new AlertDialog.Builder(this).setTitle("Add arrangement marker").setMessage("Bar " + (step / 16 + 1) + " · beat " + (step % 16 / 4 + 1))
                .setView(name).setNegativeButton("Cancel", null).setPositiveButton("Add", (d, w) -> {
                    String value = name.getText().toString().trim();
                    if (value.isEmpty()) value = "Marker " + (marks.length() + 1);
                    try {
                        marks.put(new JSONObject().put("name", value).put("step", Math.max(0, step)).put("id", "m" + System.currentTimeMillis()));
                        sortMarkers(); view.invalidate(); toast("Marker added");
                    } catch (JSONException ignored) { toast("Could not add marker"); }
                }).show();
    }

    private void manageMarkers() throws JSONException {
        JSONArray marks = markerList();
        if (marks.length() == 0) { toast("No arrangement markers yet"); return; }
        String[] entries = new String[marks.length()];
        for (int i = 0; i < marks.length(); i++) {
            JSONObject marker = marks.optJSONObject(i);
            int step = marker == null ? 0 : Math.max(0, marker.optInt("step"));
            entries[i] = (marker == null ? "Marker" : marker.optString("name", "Marker"))
                    + "  ·  Bar " + (step / 16 + 1) + " beat " + (step % 16 / 4 + 1);
        }
        new AlertDialog.Builder(this).setTitle("Arrangement markers").setItems(entries, (d, index) -> {
            JSONObject marker = marks.optJSONObject(index); if (marker == null) return;
            new AlertDialog.Builder(this).setTitle(marker.optString("name", "Marker"))
                    .setItems(new String[]{"Rename", "Delete"}, (od, choice) -> {
                        if (choice == 0) {
                            EditText name = new EditText(this); name.setSingleLine(true); name.setText(marker.optString("name", "Marker"));
                            new AlertDialog.Builder(this).setTitle("Rename marker").setView(name)
                                    .setNegativeButton("Cancel", null).setPositiveButton("Save", (rd, rw) -> {
                                        String value = name.getText().toString().trim();
                                        if (!value.isEmpty()) try { marker.put("name", value); sortMarkers(); view.invalidate(); }
                                        catch (JSONException ignored) { }
                                    }).show();
                        } else new AlertDialog.Builder(this).setTitle("Delete marker?")
                                .setNegativeButton("Cancel", null).setPositiveButton("Delete", (rd, rw) -> {
                                    try { markerList().remove(index); view.invalidate(); toast("Marker deleted"); }
                                    catch (JSONException ignored) { }
                                }).show();
                    }).show();
        }).show();
    }

    private static final class MidiNote {
        final int step, pitch, length, velocity;
        MidiNote(int step, int pitch, int length, int velocity) {
            this.step = step; this.pitch = pitch; this.length = length; this.velocity = velocity;
        }
    }
    private static final class MidiOpenNote {
        final int tick, velocity;
        MidiOpenNote(int tick, int velocity) { this.tick = tick; this.velocity = velocity; }
    }
    private static int midiU16(byte[] data, int at) throws IOException {
        if (at < 0 || at + 2 > data.length) throw new IOException("Truncated MIDI header");
        return ((data[at] & 255) << 8) | (data[at + 1] & 255);
    }
    private static long midiU32(byte[] data, int at) throws IOException {
        if (at < 0 || at + 4 > data.length) throw new IOException("Truncated MIDI chunk");
        return ((long)(data[at] & 255) << 24) | ((long)(data[at + 1] & 255) << 16)
                | ((long)(data[at + 2] & 255) << 8) | (long)(data[at + 3] & 255);
    }
    private static int midiVlq(byte[] data, int[] cursor, int end) throws IOException {
        int value = 0;
        for (int i = 0; i < 4; i++) {
            if (cursor[0] >= end) throw new IOException("Truncated MIDI variable integer");
            int b = data[cursor[0]++] & 255;
            value = (value << 7) | (b & 127);
            if ((b & 128) == 0) return value;
        }
        throw new IOException("Invalid MIDI variable integer");
    }
    private static List<MidiNote> parseMidi(byte[] data) throws IOException {
        if (data == null || data.length < 14 || data.length > 25 * 1024 * 1024
                || data[0] != 'M' || data[1] != 'T' || data[2] != 'h' || data[3] != 'd')
            throw new IOException("Not a standard MIDI file");
        long headerLength = midiU32(data, 4);
        if (headerLength < 6 || headerLength > data.length - 8) throw new IOException("Invalid MIDI header");
        int format = midiU16(data, 8), trackCount = midiU16(data, 10), division = midiU16(data, 12);
        if (format > 1 || trackCount < 1) throw new IOException("Only MIDI formats 0 and 1 are supported");
        if (division == 0 || (division & 0x8000) != 0) throw new IOException("SMPTE MIDI timing is not supported");
        int at = 8 + (int)headerLength;
        ArrayList<MidiNote> notes = new ArrayList<>();
        for (int track = 0; track < trackCount && at + 8 <= data.length; track++) {
            if (data[at] != 'M' || data[at + 1] != 'T' || data[at + 2] != 'r' || data[at + 3] != 'k')
                throw new IOException("Missing MIDI track chunk");
            long chunkLength = midiU32(data, at + 4);
            at += 8;
            if (chunkLength > data.length - at) throw new IOException("Truncated MIDI track");
            int end = at + (int)chunkLength;
            int[] cursor = {at};
            int tick = 0, runningStatus = 0;
            HashMap<Integer, ArrayDeque<MidiOpenNote>> opened = new HashMap<>();
            while (cursor[0] < end) {
                tick += midiVlq(data, cursor, end);
                if (cursor[0] >= end) break;
                int status = data[cursor[0]] & 255;
                if (status >= 128) { runningStatus = status; cursor[0]++; }
                else if (runningStatus != 0) status = runningStatus;
                else throw new IOException("MIDI running status without a status byte");
                if (status == 0xff) {
                    if (cursor[0] >= end) throw new IOException("Truncated MIDI meta event");
                    cursor[0]++;
                    int length = midiVlq(data, cursor, end);
                    if (length > end - cursor[0]) throw new IOException("Truncated MIDI meta payload");
                    cursor[0] += length; runningStatus = 0;
                    continue;
                }
                if (status == 0xf0 || status == 0xf7) {
                    int length = midiVlq(data, cursor, end);
                    if (length > end - cursor[0]) throw new IOException("Truncated MIDI system-exclusive event");
                    cursor[0] += length; runningStatus = 0;
                    continue;
                }
                if (status >= 0xf0) throw new IOException("Unsupported MIDI system event");
                int kind = status >> 4, channel = status & 15;
                int needed = (kind == 0xc || kind == 0xd) ? 1 : 2;
                if (cursor[0] + needed > end) throw new IOException("Truncated MIDI channel event");
                int pitch = data[cursor[0]++] & 127;
                int velocity = needed == 2 ? data[cursor[0]++] & 127 : 0;
                if (kind == 0x9 && velocity > 0) {
                    opened.computeIfAbsent(channel * 128 + pitch, key -> new ArrayDeque<>()).addLast(new MidiOpenNote(tick, velocity));
                } else if (kind == 0x8 || (kind == 0x9 && velocity == 0)) {
                    ArrayDeque<MidiOpenNote> queue = opened.get(channel * 128 + pitch);
                    MidiOpenNote start = queue == null ? null : queue.pollFirst();
                    if (queue != null && queue.isEmpty()) opened.remove(channel * 128 + pitch);
                    if (start != null && tick > start.tick) {
                        double ticksPerStep = division / 4.0;
                        int step = (int)Math.round(start.tick / ticksPerStep);
                        int finish = (int)Math.round(tick / ticksPerStep);
                        int length = Math.max(1, finish - step);
                        if (step < 512) notes.add(new MidiNote(step, pitch, Math.min(length, 512 - step), start.velocity));
                    }
                }
            }
            at = end;
        }
        Collections.sort(notes, (a, b) -> a.step == b.step ? Integer.compare(a.pitch, b.pitch) : Integer.compare(a.step, b.step));
        return notes;
    }

    private void chooseMidiFile() {
        if (s[11] != 1 || s[10] < 0 || s[10] >= s[5]) {
            toast("Open Notes and select an instrument track before importing MIDI"); return;
        }
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/midi", "audio/x-midi", "application/x-midi", "application/octet-stream"});
        pick.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        startActivityForResult(pick, 4);
    }

    private void finishMidiImport(Uri uri) throws Exception {
        if (s[11] != 1 || s[10] < 0 || s[10] >= s[5]) {
            toast("Select an instrument track in Notes before importing MIDI"); return;
        }
        byte[] bytes;
        try (InputStream in = getContentResolver().openInputStream(uri)) { bytes = bytes(in); }
        final List<MidiNote> parsed = parseMidi(bytes);
        if (parsed.isEmpty()) { toast("The MIDI file contains no complete note events"); return; }
        int track = s[10];
        JSONArray patterns = project.getJSONArray("pats");
        JSONObject currentPattern = patterns.optJSONObject(pat);
        if (currentPattern == null) { currentPattern = new JSONObject(); patterns.put(pat, currentPattern); }
        JSONArray current = currentPattern.optJSONArray(String.valueOf(track));
        if (current != null && current.length() > 0) {
            new AlertDialog.Builder(this).setTitle("Import MIDI")
                    .setMessage("Import " + parsed.size() + " notes into " + project.getJSONArray("ch").getJSONObject(track).optString("name") + "?\n\nReplace existing notes or add on top?")
                    .setNegativeButton("Cancel", null)
                    .setNeutralButton("Add on top", (d, w) -> applyMidiNotes(parsed, track, false))
                    .setPositiveButton("Replace", (d, w) -> applyMidiNotes(parsed, track, true)).show();
        } else applyMidiNotes(parsed, track, true);
    }

    private void applyMidiNotes(List<MidiNote> parsed, int track, boolean replace) {
        try {
            JSONArray patterns = project.getJSONArray("pats");
            JSONObject pattern = patterns.optJSONObject(pat);
            if (pattern == null) { pattern = new JSONObject(); patterns.put(pat, pattern); }
            JSONArray old = pattern.optJSONArray(String.valueOf(track));
            JSONArray out = new JSONArray();
            HashSet<String> seen = new HashSet<>();
            if (!replace && old != null) for (int i = 0; i < old.length(); i++) {
                JSONArray note = old.optJSONArray(i); if (note == null || note.length() < 3) continue;
                out.put(note); seen.add(note.optInt(0) + ":" + note.optInt(1));
            }
            int maxEnd = 16, added = 0;
            for (MidiNote note : parsed) {
                String key = note.step + ":" + note.pitch;
                maxEnd = Math.max(maxEnd, Math.min(512, note.step + note.length));
                if (!seen.add(key)) continue;
                out.put(new JSONArray().put(note.step).put(note.pitch).put(note.length).put(note.velocity / 127.0));
                added++;
            }
            pattern.put(String.valueOf(track), out);
            JSONArray lens = project.optJSONArray("lens");
            if (lens == null) { lens = new JSONArray(); project.put("lens", lens); }
            while (lens.length() < project.getJSONArray("pats").length()) lens.put(16);
            int needed = Math.min(512, Math.max(16, ((maxEnd + 15) / 16) * 16));
            int existingLength = Math.max(16, Math.min(512, lens.optInt(pat, 16)));
            lens.put(pat, Math.max(existingLength, needed));
            sync(); view.invalidate();
            toast("Imported " + added + " MIDI notes into " + project.getJSONArray("ch").getJSONObject(track).optString("name"));
        } catch (Exception e) { toast("Could not apply MIDI notes: " + e.getMessage()); }
    }

    private void tap(int id) throws JSONException {
        if (id == 100) { if (playing) halt(); else play(); }
        else if (id >= 200 && id <= 208) {
            s[11] = id - 200; s[15] = 0; s[3] = s[4] = 0;
            if (s[11] == 1) {
                if (s[10] < 0 || s[10] >= s[5] || wave(project.getJSONArray("ch").optJSONObject(s[10])) == 0) {
                    s[10] = -1;
                    for (int i = 0; i < s[5]; i++) if (wave(project.getJSONArray("ch").optJSONObject(i)) != 0) { s[10] = i; break; }
                }
                if (s[10] >= 0) s[21] = s[10];
            } else s[10] = -1;
        }
        else if (id == 130) { s[12] = s[12] == 0 ? 1 : 0; saveUi(); }
        else if (id == 131) { s[13] = s[13] == 0 ? 1 : 0; saveUi(); }
        else if (id >= 140 && id <= 147) {
            if (id == 147) s[12] = 0;
            else if (id == 140) s[15] = 1;
            else if (id == 141) s[15] = 2;
            else if (id == 142) s[15] = 4;
            else if (id == 143) s[15] = 5;
            else if (id == 144) s[15] = 6;
            else if (id == 145) s[15] = 7;
            else if (id == 146) s[15] = 3;
        }
        else if (id == 160) { s[15] = 0; startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 2); }
        else if (id == 161) { s[15] = 0; startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "song.GemDAW"), 3); }
        else if (id == 162 || id == 730) { chooseWavExport(); }
        else if (id == 163) {
            s[15] = 0;
            new AlertDialog.Builder(this).setTitle("New project").setMessage("Replace the current project with a new empty session?")
                    .setNegativeButton("Cancel", null).setPositiveButton("Create", (d, w) -> {
                        try { halt(); load(fresh()); } catch (JSONException ignored) { }
                    }).show();
        }
        else if (id == 164) { s[15] = 0; chooseMidiFile(); }
        else if (id == 170) { s[16] = s[16] == 0 ? 1 : 0; saveUi(); }
        else if (id == 171) { s[17] = Math.max(75, s[17] - 5); saveUi(); }
        else if (id == 172) { s[17] = Math.min(150, s[17] + 5); saveUi(); }
        else if (id == 173) { s[18] = s[18] == 0 ? 1 : 0; saveUi(); toast(s[18] == 0 ? "Low latency · restart playback to apply" : "Power saving latency · restart playback to apply"); }
        else if (id == 174) { s[15] = 0; }
        else if (id == 180) {
            if (s[5] > 0) {
                int start = Math.max(0, Math.min(s[21], s[5] - 1));
                for (int n = 1; n <= s[5]; n++) {
                    int candidate = (start + n) % s[5];
                    if (s[11] != 1 || wave(project.getJSONArray("ch").optJSONObject(candidate)) != 0) {
                        s[21] = candidate; if (s[11] == 1) s[10] = candidate; break;
                    }
                }
            }
        }
        else if (id == 181) { if (s[21] > 0) moveTrack(s[21], s[21] - 1); }
        else if (id == 182) { if (s[21] >= 0 && s[21] < s[5] - 1) moveTrack(s[21], s[21] + 1); }
        else if (id == 183) { s[15] = 0; renameTrack(); }
        else if (id == 184) { s[15] = 0; duplicateTrack(); }
        else if (id == 185) { s[15] = 0; toggleTrackMute(); }
        else if (id == 186 || id == 187) {
            if (s[5] > 0) s[21] = (s[21] + (id == 186 ? s[5] - 1 : 1)) % s[5];
        }
        else if (id == 188) { adjustTrackVolume(-1); }
        else if (id == 189) { adjustTrackVolume(1); }
        else if (id == 195) { toggleTrackMute(); }
        else if (id == 196) { browseSamples(); }
        else if (id == 197) { browseInstruments(); }
        else if (id == 198) {
            JSONArray ch = project.getJSONArray("ch");
            for (int i = 0; i < ch.length(); i++) ch.getJSONObject(i).put("solo", false);
            sync();
        }
        else if (id >= 2000 && id < 2064) {
            int index = id - 2000;
            JSONArray ch = project.getJSONArray("ch");
            JSONObject channel = ch.optJSONObject(index);
            if (channel != null) { channel.put("mute", !channel.optBoolean("mute")); sync(); }
        }
        else if (id >= 3000 && id < 3064) {
            s[21] = id - 3000;
            s[15] = 4;
        }
        else if (id == 190) { s[15] = 0; addMarkerAt(Math.max(0, s[7])); }
        else if (id == 193) { s[15] = 0; addMarkerAt(0); }
        else if (id == 194) { s[15] = 0; manageMarkers(); }
        else if (id == 191) { s[15] = 0; notebook(); }
        else if (id == 192) {
            s[15] = 0;
            new AlertDialog.Builder(this).setTitle("Clear notebook?").setMessage("This removes the notes stored in this project.")
                    .setNegativeButton("Cancel", null).setPositiveButton("Clear", (d, w) -> {
                        JSONObject m = project.optJSONObject("meta"); if (m != null) { m.remove("notes"); m.remove("notesUpdated"); }
                        view.invalidate(); toast("Notebook cleared");
                    }).show();
        }
        else if (id == 199) { s[15] = 0; }
        else if (id == 120) {
            JSONArray pats = project.optJSONArray("pats");
            if (pats != null && pats.length() > 0) { pat = (pat + 1) % pats.length(); s[20] = pat; sync(); }
        }
        else if (id == 124) { setPatternLength(); }
        else if (id == 121) { long now = System.currentTimeMillis(); if (lastTap > 0 && now-lastTap < 2000) s[9] = Math.max(400, Math.min(2400, (int)(600000/(now-lastTap)))); lastTap=now; project.put("bpm",s[9]/10.0); }
        else if (id == 123) {
            EditText bpm = new EditText(this); bpm.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL); bpm.setText(String.format(java.util.Locale.US, "%.1f", s[9] / 10.0));
            new AlertDialog.Builder(this).setTitle("Tempo (40–240 BPM)").setView(bpm).setNegativeButton("Cancel", null)
                    .setPositiveButton("Set", (d, w) -> { try { double v = Double.parseDouble(bpm.getText().toString()); s[9] = (int)Math.round(Math.max(40, Math.min(240, v))*10); project.put("bpm", s[9]/10.0); view.invalidate(); } catch (Exception ignored) { toast("Enter a valid tempo"); } }).show();
        }
        else if (id == 122) { s[19] = (s[19] + 1) % 51; project.put("swing",s[19]); }
        else if (id >= 150 && id <= 157) {
            JSONArray pats = project.getJSONArray("pats"); JSONObject current = pats.optJSONObject(pat);
            if (id == 150 || id == 151) {
                pats.put(id == 150 ? new JSONObject() : new JSONObject(current == null ? "{}" : current.toString()));
                JSONArray lens = project.optJSONArray("lens"); if (lens == null) { lens = new JSONArray(); project.put("lens", lens); for (int i=0;i<pats.length()-1;i++) lens.put(16); }
                lens.put(id == 151 && lens.length()>pat ? lens.optInt(pat,16) : 16);
                JSONArray kinds = project.optJSONArray("pk"); if (kinds == null) { kinds = new JSONArray(); project.put("pk", kinds); for (int i=0;i<pats.length()-1;i++) kinds.put("d"); }
                kinds.put(id == 151 && kinds.length()>pat ? kinds.optString(pat,"d") : (s[11]==1?"k":"d"));
                pat = pats.length()-1; s[20]=pat;
            }
            else if (id == 152 && pats.length()>1) {
                pats.remove(pat); JSONArray lens=project.optJSONArray("lens"), kinds=project.optJSONArray("pk"), names=project.optJSONArray("names");
                if(lens!=null&&pat<lens.length())lens.remove(pat); if(kinds!=null&&pat<kinds.length())kinds.remove(pat); if(names!=null&&pat<names.length())names.remove(pat);
                pat=Math.max(0,pat-1); s[20]=pat;
            }
            else if (id >= 153 && id <= 155) { int every = id==153?4:id==154?2:1; if (s[21]>=0 && s[21]<s[5]) { JSONObject c=pats.optJSONObject(pat); JSONArray a=c.optJSONArray(String.valueOf(s[21])); if(a==null)a=new JSONArray(); for(int k=0;k<s[6];k+=every){ boolean found=false; for(int q=0;q<a.length();q++)if(a.optJSONArray(q)!=null&&a.optJSONArray(q).optInt(0)==k)found=true; if(!found)a.put(new JSONArray().put(k).put(60).put(1).put(.8)); } c.put(String.valueOf(s[21]),a); } }
            else if (id == 156 && current != null) current.remove(String.valueOf(Math.max(0,s[21])));
            else if (id == 157) { s[14]=s[14]==0?1:0; saveUi(); }
            sync();
        }
        else synchronized (lock) {
            if (id == 104 || id == 105) {
                s[9] = Math.max(400, Math.min(2400, s[9] + (id == 104 ? -10 : 10)));
                project.put("bpm", s[9] / 10.0);
            } else if (id == 107) {
                s[10] = -1;
                s[3] = s[4] = 0;
            } else if (id == 108) {
                JSONArray pats = project.getJSONArray("pats");
                JSONObject cur = pats.optJSONObject(pat);
                pat = pat < 63 && (pat + 1 < pats.length() || cur.length() > 0) ? pat + 1 : 0;
                if (pats.optJSONObject(pat) == null) pats.put(pat, new JSONObject());
                s[3] = 0;
                sync();
            } else if (id >= 100000) {
                int line = (id - 100000) / 512, step = (id - 100000) % 512;
                int row = s[10] < 0 ? line : s[10];
                JSONObject c = project.getJSONArray("ch").getJSONObject(row);
                int pitch = s[10] < 0 ? c.optInt("base") : 96 - line;
                JSONArray old = notes(row), next = new JSONArray();
                boolean had = false;
                for (int k = 0; old != null && k < old.length(); k++) {
                    JSONArray note = old.getJSONArray(k);
                    if (note.optInt(0) == step && (s[10] < 0 || note.optInt(1) == pitch)) had = true;
                    else next.put(note);
                }
                if (!had) next.put(new JSONArray().put(step).put(pitch).put(1).put(.9));
                project.getJSONArray("pats").getJSONObject(pat).put(String.valueOf(row), next);
                sync();
            } else if (id >= 1000 && id - 1000 < s[5]) {
                if (s[11] == 0) s[21] = id - 1000;
                else if (s[10] < 0) {
                    JSONObject c = project.getJSONArray("ch").getJSONObject(id - 1000);
                    if (wave(c) == 0) { c.put("mute", !c.optBoolean("mute")); sync(); }
                    else { s[10] = id - 1000; s[3] = 0; s[4] = Math.max(0, (93 - c.optInt("base", 60)) * 26); }
                }
            }
        }
        view.invalidate();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) return;
        try {
            if (request == 2) {
                JSONObject p = new JSONObject(text(getContentResolver().openInputStream(uri)));
                halt();
                load(p);
            } else if (request == 4) {
                finishMidiImport(uri);
            } else if (request == 5) {
                exportPatternWav(uri);
            } else if (request == 3) {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    out.write(project.toString().getBytes("UTF-8"));
                }
                toast("Saved");
            }
        } catch (Exception e) {
            toast("File error: " + e.getMessage());
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        halt();
        try (OutputStream out = openFileOutput("rc74.tmp", MODE_PRIVATE)) {
            out.write(project.toString().getBytes("UTF-8"));
            out.close();
            if (!new File(getFilesDir(), "rc74.tmp").renameTo(new File(getFilesDir(), "rc74.json")))
                toast("Autosave failed");
        } catch (IOException e) {
            toast("Autosave failed");
        }
    }

    @Override
    public void onBackPressed() {
        if (s[15] != 0) { s[15] = 0; view.invalidate(); }
        else if (s[10] >= 0) { s[10] = -1; view.invalidate(); }
        else super.onBackPressed();
    }

    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    private static byte[] bytes(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
        return o.toByteArray();
    }

    private static String text(InputStream in) throws IOException {
        try (InputStream i = in) { return new String(bytes(i), "UTF-8"); }
    }

    private class Surface extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int[] out = new int[7 * 4096];
        private float downX, downY, lastX, lastY;
        private boolean drag;
        private boolean navGesture;
        private float navScroll;
        private boolean toolbarGesture;
        private float toolbarScroll;

        Surface(Context c) { super(c); }

        private String uiLabel(int id) {
            switch (id) {
                case 100: return playing ? "Stop" : "Play";
                case 300: return "Beat"; case 301: return "Notes"; case 302: return "Song"; case 303: return "Mix"; case 304: return "Browser"; case 305: return "File"; case 306: return "Settings"; case 307: return "Credits"; case 308: return "Notebook";
                case 320: return String.format(java.util.Locale.US, "%03d:%02d:%d", 0, 0, s[7]%4);
                case 321: return "Pat " + (pat + 1); case 322: return "BPM"; case 323: return String.format(java.util.Locale.US,"%.1f",s[9]/10.0); case 324: return "Tap"; case 325: return "Swing " + s[19];
                case 330: return "Top menu"; case 331: return "Bottom menu"; case 332: return "DRAG / TOGGLE"; case 333: return "Velocity";
                case 340: return "File"; case 341: return "Settings"; case 342: return "Track manager"; case 343: return "Markers"; case 344: return "Notebook"; case 345: return "Credits"; case 346: return "Export"; case 347: return "Close";
                case 350: return "New pattern"; case 351: return "Clone"; case 352: return "Delete"; case 353: return "Fill 1/4"; case 354: return "Fill 1/8"; case 355: return "Fill 1/16"; case 356: return "Clear"; case 357: return "Velocity";
                case 360: return "File"; case 361: return "Settings"; case 362: return "Credits"; case 363: return "Track manager"; case 364: return "Arrangement markers"; case 365: return "Session notebook"; case 366: return "Export"; case 367: return "New project"; case 369: return "Close";
                case 370: return "Open project…"; case 371: return "Save project…"; case 372: return "Export…"; case 373: return "New project…"; case 374: return "Project files remain local to this device."; case 375: return "Import MIDI into selected Notes track…";
                case 380: return "OLED mode: " + (s[16] != 0 ? "On" : "Off"); case 381: return "Interface zoom −"; case 382: return "Interface zoom +"; case 383: return "Audio latency: " + (s[18] == 0 ? "Low" : "Power saving"); case 384: return "Close settings";
                case 390: return "it's all Mr Gem Star\nsource: trust me bro"; case 391: return "OK";
                case 600: { JSONObject c = project.optJSONArray("ch").optJSONObject(Math.max(0, Math.min(s[21], s[5]-1))); return c == null ? "No selected track" : "Selected: " + c.optString("name") + " · Vol " + String.format(java.util.Locale.US, "%.1f", c.optDouble("vol", .8)); }
                case 601: return "Move selected track up"; case 602: return "Move selected track down";
                case 603: return "Rename selected track"; case 604: return "Duplicate selected instrument"; case 605: { JSONObject c = project.optJSONArray("ch").optJSONObject(Math.max(0, Math.min(s[21], s[5]-1))); return c != null && c.optBoolean("mute") ? "Unmute selected track" : "Mute selected track"; }
                case 710: return "Add marker at playback cursor"; case 711: { JSONArray a = project.optJSONArray("markers"); return "Saved markers: " + (a == null ? 0 : a.length()); } case 712: return "Add marker at bar 1"; case 713: return "Manage, rename or delete markers";
                case 720: return "Edit notebook"; case 721: return "Clear notebook";
                case 730: return "Export audio";                 case 731: return "Export the current pattern as a 44.1 kHz mono WAV file.";
                case 740: return "Start a new project? Current unsaved work is kept until confirmed."; case 741: return "Create new project"; case 742: return "Cancel";
                        case 750: return "Song arrangement — not yet available in the native build"; case 751: return "Track mixer"; case 752: return "Built-in samples and instruments"; case 753: return "Project files"; case 754: return "Settings"; case 755: return "Credits"; case 756: return "Session notebook"; case 757: return "Native workspace";
                        case 758: return "Add sample track"; case 759: return "Add synth track";
                        case 606: return "Volume −"; case 607: return "Volume +";
                        case 608: return "Previous track"; case 609: return "Next track";
                default: if (id >= 3900 && id < 3964) return "⚙";
                    return "";
            }
        }

        private String[] tabNames() {
            return new String[]{"Beat", "Notes", "Song", "Mix", "Browser", "File", "Settings", "Credits", "Notebook"};
        }

        private float tabStripWidth() {
            paint.setTextSize(11);
            float width = 10;
            for (String name : tabNames()) width += paint.measureText(name) + 18;
            return width;
        }

        private int tabAt(float x) {
            float cursor = 5 - navScroll;
            paint.setTextSize(11);
            String[] names = tabNames();
            for (int i = 0; i < names.length; i++) {
                float width = paint.measureText(names[i]) + 14;
                if (x >= cursor && x < cursor + width) return i;
                cursor += width + 4;
            }
            return -1;
        }

        private String[] transportLabels() {
            return new String[]{
                    playing ? "Stop" : "Play",
                    String.format(java.util.Locale.US, "%03d:%d:%d", s[7] / 16 + 1,
                            (s[7] % 16) / 4 + 1, s[7] % 4 + 1),
                    "Pattern mode", "BPM",
                    String.format(java.util.Locale.US, "%.1f", s[9] / 10.0),
                    "Tap", "Swing", String.valueOf(s[19]),
                    "Pat " + (pat + 1), "Len", String.valueOf(s[6]),
                    "Undo", "Redo", "Metro", "Count-in", "Loop", "Track", "Unsolo", "Viz"
            };
        }

        private int transportType(int item) {
            if (item == 1) return 2;
            if (item == 3 || item == 6 || item == 9) return 0;
            if (item == 4 || item == 7 || item == 10) return 3;
            if (item == 8) return 4;
            return 1;
        }

        private int transportAction(int item) {
            switch (item) {
                case 0: return 100;
                case 4: return 123;
                case 5: return 121;
                case 7: return 122;
                case 8: return 120;
                case 10: return 124;
                case 16: return 180;
                case 17: return 198;
                default: return -1;
            }
        }

        private float transportItemWidth(int item, String text) {
            paint.setTextSize(11);
            switch (transportType(item)) {
                case 2: return 80;
                case 3: return item == 10 ? 56 : 52;
                case 4: return Math.max(54, paint.measureText(text) + 14);
                default:
                    return paint.measureText(text) + (transportType(item) == 1 ? 14 : 0);
            }
        }

        private float transportStripWidth() {
            String[] labels = transportLabels();
            float width = 10;
            for (int i = 0; i < labels.length; i++) width += transportItemWidth(i, labels[i]) + (i == 0 ? 0 : 4);
            return width;
        }

        private int transportAt(float x) {
            String[] labels = transportLabels();
            float cursor = 5 - toolbarScroll;
            for (int i = 0; i < labels.length; i++) {
                float width = transportItemWidth(i, labels[i]);
                if (x >= cursor && x < cursor + width) return transportAction(i);
                cursor += width + 4;
            }
            return -1;
        }

        private void drawTransportBar(Canvas canvas) {
            String[] labels = transportLabels();
            toolbarScroll = Math.max(0, Math.min(Math.max(0, transportStripWidth() - s[0]), toolbarScroll));
            canvas.save();
            canvas.clipRect(0, 0, s[0], 34);
            paint.setColor(0xff12171c);
            canvas.drawRect(0, 0, s[0], 34, paint);
            paint.setColor(0xff2c3948);
            canvas.drawRect(0, 33, s[0], 34, paint);
            float x = 5 - toolbarScroll;
            paint.setTextSize(11);
            for (int i = 0; i < labels.length; i++) {
                int type = transportType(i);
                float width = transportItemWidth(i, labels[i]);
                if (type == 1 || type == 3 || type == 4) {
                    paint.setColor(transportAction(i) < 0 ? 0xff202a34 : 0xff2c3948);
                    canvas.drawRoundRect(x, 5, x + width, 29, 3, 3, paint);
                }
                paint.setTypeface(i == 1 ? Typeface.MONOSPACE : Typeface.DEFAULT);
                paint.setColor(transportAction(i) < 0 ? 0xff8a96a2 : type == 2 ? 0xffffb238 : 0xffe8edf2);
                float textX = type == 0 ? x : x + (width - paint.measureText(labels[i])) / 2;
                canvas.drawText(labels[i], textX, 21, paint);
                x += width + 4;
            }
            paint.setTypeface(Typeface.DEFAULT);
            canvas.restore();
        }

        private void drawTabStrip(Canvas canvas) {
            navScroll = Math.max(0, Math.min(Math.max(0, tabStripWidth() - s[0]), navScroll));
            canvas.save();
            canvas.clipRect(0, 34, s[0], 68);
            paint.setColor(0xff12171c);
            canvas.drawRect(0, 34, s[0], 68, paint);
            paint.setColor(0xff2c3948);
            canvas.drawRect(0, 67, s[0], 68, paint);
            paint.setTextSize(11);
            String[] names = tabNames();
            float x = 5 - navScroll;
            for (int i = 0; i < names.length; i++) {
                float width = paint.measureText(names[i]) + 14;
                paint.setColor(s[11] == i ? 0xffffb238 : 0xff2c3948);
                canvas.drawRoundRect(x, 39, x + width, 63, 3, 3, paint);
                paint.setColor(s[11] == i ? 0xff12171c : 0xffe8edf2);
                canvas.drawText(names[i], x + (width - paint.measureText(names[i])) / 2,
                        55, paint);
                x += width + 4;
            }
            canvas.restore();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float scale = getResources().getDisplayMetrics().density * Math.max(75, s[17]) / 100f;
            s[0] = Math.max(1, (int)(getWidth() / scale));
            s[1] = Math.max(1, (int)(getHeight() / scale));
            canvas.drawColor(s[16] != 0 ? 0xff000000 : 0xff1a2129);
            canvas.save(); canvas.scale(scale, scale);
            int n;
            synchronized (lock) { n = nBuild(s, out); }
            paint.setTextSize(11);
            for (int i = 0; i < n; i += 7) {
                int x = out[i], y = out[i + 1], w = out[i + 2], h = out[i + 3], id = out[i + 5], labelId = out[i + 6];
                int fill = out[i + 4];
                paint.setColor(fill);
                if (id >= 0) canvas.drawRoundRect(x, y, x + w, y + h, 3 * s[2], 3 * s[2], paint);
                else canvas.drawRect(x, y, x + w, y + h, paint);
                if (id >= 2000 && id < 2064) {
                    int row = id - 2000;
                    JSONObject channel = project.optJSONArray("ch").optJSONObject(row);
                    paint.setColor(channel != null && !channel.optBoolean("mute")
                            ? 0xff7ad97a : 0xff3a4858);
                    canvas.drawCircle(x + w / 2f, y + h / 2f, 4 * s[2], paint);
                }
                if (labelId < 0) continue;
                String label = uiLabel(labelId);
                paint.setTextSize(11);
                paint.setColor(id >= 0 && fill == 0xffffb238 ? 0xff12171c : 0xffe8edf2);
                if (labelId >= 500 && labelId < 600 && fill == 0xffe8edf2) paint.setColor(0xff123044);
                if (labelId >= 400 && labelId < 500 && s[10] < 0) {
                    int row = labelId - 400; JSONObject c = project.optJSONArray("ch").optJSONObject(row); if (c != null) label = c.optString("name");
                } else if (labelId >= 500 && labelId < 600) {
                    int m = labelId - 500; label = new String[]{"C","C#","D","D#","E","F","F#","G","G#","A","A#","B"}[m % 12] + (m / 12 - 1);
                } else if (labelId >= 3900 && labelId < 3964) {
                    label = "⚙";
                }
                canvas.save(); canvas.clipRect(x, y, x + w, y + h);
                float textX = x + 5 * s[2];
                if (labelId >= 400 && labelId < 500) textX = x + 8 * s[2];
                else if (labelId >= 500 && labelId < 600) textX = x + 3 * s[2];
                else if (id >= 0) textX = x + (w - paint.measureText(label)) / 2f;
                canvas.drawText(label, textX, y + h / 2f + 4 * s[2], paint); canvas.restore();
            }
            drawTransportBar(canvas);
            drawTabStrip(canvas);
            canvas.restore();
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            float scale = getResources().getDisplayMetrics().density * Math.max(75, s[17]) / 100f;
            float x = e.getX() / scale, y = e.getY() / scale;
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = lastX = x;
                    downY = lastY = y;
                    drag = false;
                    toolbarGesture = y >= 0 && y < 34;
                    navGesture = y >= 34 && y < 68;
                    break;
                case MotionEvent.ACTION_MOVE:
                    drag |= Math.hypot(x - downX, y - downY) > 8 * s[2];
                    if (drag) {
                        if (toolbarGesture) {
                            toolbarScroll = Math.max(0, Math.min(Math.max(0, transportStripWidth() - s[0]), toolbarScroll + lastX - x));
                        } else if (navGesture) {
                            navScroll = Math.max(0, Math.min(Math.max(0, tabStripWidth() - s[0]), navScroll + lastX - x));
                        } else {
                            int gridLeft = s[11] == 0 ? 119 : 46;
                            int rowHeight = s[11] == 0 ? 28 : 21;
                            int rows = s[10] < 0 ? s[5] : 73;
                            int maxX = Math.max(0, gridLeft + 24 * s[6] - s[0]);
                            int topDrawer = s[12] != 0 ? 58 : 24;
                            int bottomDrawer = s[13] != 0 ? 66 : 24;
                            int maxY = Math.max(0, 68 + topDrawer + rowHeight * rows + bottomDrawer - s[1]);
                            s[3] = Math.max(0, Math.min(maxX, s[3] + (int) (lastX - x)));
                            s[4] = Math.max(0, Math.min(maxY, s[4] + (int) (lastY - y)));
                        }
                        invalidate();
                    }
                    lastX = x;
                    lastY = y;
                    break;
                case MotionEvent.ACTION_UP:
                    if (!drag) try {
                        if (toolbarGesture) {
                            int action = transportAt(x);
                            if (action >= 0) tap(action);
                        } else if (navGesture) {
                            int tab = tabAt(x);
                            if (tab >= 0) tap(200 + tab);
                        } else tap(nHit(s, (int) x, (int) y));
                    } catch (JSONException ex) {
                        toast("Unsupported project data");
                    }
                    break;
            }
            return true;
        }
    }
}
