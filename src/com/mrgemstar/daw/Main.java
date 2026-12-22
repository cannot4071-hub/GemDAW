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
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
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
    static native void nChannel(int c, float pan, float cut);
    static native void nNotes(int[] events);
    static native void nReset();
    static native int nRender(short[] out, int bpm10, int swing, int steps);
    static native int nBuild(int[] state, int[] out);
    static native int nHit(int[] state, int x, int y);
    static native void nGemDspInit(int plugin, float sampleRate);
    static native void nGemDspSet(int plugin, int parameter, float value);
    static native void nGemDspApply(int plugin);
    static native void nGemDspProcess(int plugin, float wet, short[] pcm, int count);

    private static final String[] KIT = {"Kick", "NGGYUSnare", "DanceClap", "HiHatClosed", "HiHatOpen",
            "Rimmshot", "Sidestick", "Cowbell", "Tambourine", "Cabasa", "Snap"};
    private static final String[] GEM_DSP_KEYS = {"chorus", "compressor", "eq", "reverb", "blood"};
    private static final String[] GEM_DSP_NAMES = {"GEM60 Chorus", "Gemmie Compressor", "Gem Quantisizer",
            "GemVerb", "Gem Blood Overdrive"};
    private static final int[] GEM_DSP_ORDER = {4, 1, 0, 2, 3};
    private static final String[][] GEM_DSP_PARAMETERS = {
            {"On", "Mode", "Mix", "Noise", "Output dB", "Mono", "Speed"},
            {"Threshold dB", "Ratio", "Attack s", "Release s", "Gain dB", "Knee dB"},
            {"Low Hz", "Low dB", "Low Q", "Low-mid Hz", "Low-mid dB", "Low-mid Q",
                    "High-mid Hz", "High-mid dB", "High-mid Q", "High Hz", "High dB", "High Q", "Bypass"},
            {"Decay s", "Damping", "Pre-delay s", "Low cut Hz", "High cut Hz"},
            {"Pre Band", "Color", "Pre Amp", "x100", "Post Filter", "Post Gain"}
    };
    private static final float[][] GEM_DSP_DEFAULTS = {
            {1, 0, .5f, 0, 0, 0, 1},
            {0, 4, .02f, .3f, 0, 6},
            {100, 0, .7f, 400, 0, 1, 2500, 0, 1, 8000, 0, .7f, 0},
            {1.6f, .5f, 0, 160, 7500},
            {.18f, .5f, .22f, 0, .72f, .72f}
    };
    private static final float[][] GEM_DSP_MIN = {
            {0, 0, 0, 0, -24, 0, .5f},
            {-60, 1, .001f, .01f, -24, 0},
            {10, -24, .05f, 10, -24, .05f, 10, -24, .05f, 10, -24, .05f, 0},
            {.2f, 0, 0, 20, 1000},
            {0, 0, 0, 0, 0, 0}
    };
    private static final float[][] GEM_DSP_MAX = {
            {1, 2, 1, 1, 12, 1, 2},
            {0, 20, 1, 3, 24, 24},
            {20000, 24, 20, 20000, 24, 20, 20000, 24, 20, 20000, 24, 20, 1},
            {5, 1, .2f, 1500, 20000},
            {1, 1, 1, 1, 1, 1}
    };

    private final Object lock = new Object();
    private final int[] s = new int[22]; // geometry, sequencer and native menu state
    private int pat;
    private JSONObject project;
    private volatile boolean playing;
    private volatile boolean exporting;
    private Thread audio;
    private View view;
    private FrameLayout content;
    private long lastTap;
    private boolean songMode;
    private boolean loopEnabled;
    private boolean keyboardInputEnabled = true;
    private boolean keyboardRecordEnabled;
    private int keyboardOctave;
    private final Map<Integer, KeyboardNote> keyboardNotes = new HashMap<>();
    private final boolean[] gemDspEnabled = new boolean[GEM_DSP_KEYS.length];
    private final float[] gemDspWet = {.5f, 1f, 1f, .3f, 1f};
    private int songPosition;
    private double songFramesRemaining;
    private int songWindowStart;
    private int songWindowEnd;
    private volatile boolean metronome;
    private volatile boolean countInEnabled;
    private int countInStepsRemaining;
    private double countInFramesRemaining;
    private int metronomeSamples;
    private int metronomePhase;
    private int metronomeFrequency;
    private int lastRenderedStep = -1;
    private final ArrayDeque<String> undoStack = new ArrayDeque<>();
    private final ArrayDeque<String> redoStack = new ArrayDeque<>();
    private MediaPlayer previewPlayer;

    private static final class KeyboardNote {
        final JSONArray note;
        final int start, length;
        KeyboardNote(JSONArray note, int start, int length) {
            this.note = note; this.start = start; this.length = length;
        }
    }

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        s[2] = 1;
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        s[11] = 0; s[12] = prefs.getInt("top", 1); s[13] = prefs.getInt("bottom", 1);
        s[14] = prefs.getInt("velocity", 1); s[16] = prefs.getInt("oled", 0); s[21] = 0;
        s[17] = prefs.getInt("zoom", 100); s[18] = prefs.getInt("latency", 0);
        songMode = prefs.getBoolean("song", false);
        loopEnabled = prefs.getBoolean("loop", false);
        keyboardInputEnabled = prefs.getBoolean("keyboardInput", true);
        keyboardRecordEnabled = prefs.getBoolean("keyboardRecord", false);
        metronome = prefs.getBoolean("metronome", false);
        countInEnabled = prefs.getBoolean("countIn", false);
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
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        view.requestFocus();
        try {
            File f = new File(getFilesDir(), "rc74.json");
            load(f.exists() ? new JSONObject(text(new FileInputStream(f))) : fresh());
        } catch (Exception e) {
            toast("Could not restore project");
            try { load(fresh()); } catch (Exception x) { throw new RuntimeException(x); }
        }
    }

    private boolean keyboardCanCapture() {
        if (!keyboardInputEnabled || s[11] != 1 || s[15] != 0) return false;
        View focused = getCurrentFocus();
        return !(focused instanceof EditText);
    }

    private static int keyboardNoteOffset(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_Z: return 0;
            case KeyEvent.KEYCODE_S: return 1;
            case KeyEvent.KEYCODE_X: return 2;
            case KeyEvent.KEYCODE_D: return 3;
            case KeyEvent.KEYCODE_C: return 4;
            case KeyEvent.KEYCODE_V: return 5;
            case KeyEvent.KEYCODE_G: return 6;
            case KeyEvent.KEYCODE_B: return 7;
            case KeyEvent.KEYCODE_H: return 8;
            case KeyEvent.KEYCODE_N: return 9;
            case KeyEvent.KEYCODE_J: return 10;
            case KeyEvent.KEYCODE_M: return 11;
            case KeyEvent.KEYCODE_COMMA: return 12;
            case KeyEvent.KEYCODE_L: return 13;
            case KeyEvent.KEYCODE_PERIOD: return 14;
            case KeyEvent.KEYCODE_SEMICOLON: return 15;
            case KeyEvent.KEYCODE_SLASH: return 16;
            case KeyEvent.KEYCODE_Q: return 12;
            case KeyEvent.KEYCODE_2: return 13;
            case KeyEvent.KEYCODE_W: return 14;
            case KeyEvent.KEYCODE_3: return 15;
            case KeyEvent.KEYCODE_E: return 16;
            case KeyEvent.KEYCODE_R: return 17;
            case KeyEvent.KEYCODE_5: return 18;
            case KeyEvent.KEYCODE_T: return 19;
            case KeyEvent.KEYCODE_6: return 20;
            case KeyEvent.KEYCODE_Y: return 21;
            case KeyEvent.KEYCODE_7: return 22;
            case KeyEvent.KEYCODE_U: return 23;
            case KeyEvent.KEYCODE_I: return 24;
            case KeyEvent.KEYCODE_9: return 25;
            case KeyEvent.KEYCODE_O: return 26;
            case KeyEvent.KEYCODE_0: return 27;
            case KeyEvent.KEYCODE_P: return 28;
            case KeyEvent.KEYCODE_LEFT_BRACKET: return 29;
            case KeyEvent.KEYCODE_EQUALS: return 30;
            case KeyEvent.KEYCODE_RIGHT_BRACKET: return 31;
            default: return -1;
        }
    }

    private int keyboardPatternStep(int length) {
        int position = Math.max(0, s[7]);
        if (songMode) {
            JSONArray clips = project.optJSONArray("clips");
            String target = "p" + pat;
            for (int i = 0; clips != null && i < clips.length(); i++) {
                JSONObject clip = clips.optJSONObject(i);
                if (clip == null || !target.equals(clip.optString("t"))) continue;
                int start = Math.max(0, clip.optInt("s", 0));
                int end = start + Math.max(0, clip.optInt("l", 0));
                if (position >= start && position < end) return (position - start) % length;
            }
            return 0;
        }
        return position % length;
    }

    private boolean startKeyboardNote(int keyCode, int offset) {
        if (!keyboardCanCapture()) return false;
        JSONArray patterns = project.optJSONArray("pats");
        JSONArray channels = project.optJSONArray("ch");
        JSONArray kinds = project.optJSONArray("pk");
        int track = s[10];
        if (patterns == null || pat < 0 || pat >= patterns.length()
                || kinds == null || !"k".equals(kinds.optString(pat, "d"))
                || channels == null || track < 0 || track >= channels.length()) return false;
        JSONObject channel = channels.optJSONObject(track);
        JSONObject pattern = patterns.optJSONObject(pat);
        if (channel == null || pattern == null || wave(channel) == 0) return false;
        JSONArray lengths = project.optJSONArray("lens");
        int length = lengths == null ? 16 : Math.max(1, Math.min(512, lengths.optInt(pat, 16)));
        int pitch = channel.optInt("base", 0) + keyboardOctave * 12 + offset + project.optInt("kt", 0);
        if (pitch < 0 || pitch > 127) return true;
        int step = keyboardPatternStep(length);
        try {
            checkpoint();
            JSONArray notes = pattern.optJSONArray(String.valueOf(track));
            if (notes == null) { notes = new JSONArray(); pattern.put(String.valueOf(track), notes); }
            JSONArray note = new JSONArray().put(step).put(pitch).put(1).put(.9);
            notes.put(note);
            keyboardNotes.put(keyCode, new KeyboardNote(note, step, length));
            sync();
            view.invalidate();
            return true;
        } catch (JSONException e) {
            toast("Could not enter keyboard note: " + e.getMessage());
            return true;
        }
    }

    private void finishKeyboardNote(int keyCode) {
        KeyboardNote held = keyboardNotes.remove(keyCode);
        if (held == null) return;
        if (keyboardRecordEnabled && playing) {
            int current = keyboardPatternStep(held.length);
            int duration = (current - held.start + held.length) % held.length;
            try { held.note.put(2, Math.max(1, duration)); }
            catch (JSONException e) { toast("Could not finish recorded note: " + e.getMessage()); }
            sync();
            view.invalidate();
        }
    }

    private void releaseKeyboardNotes() {
        if (keyboardNotes.isEmpty()) return;
        Integer[] keys = keyboardNotes.keySet().toArray(new Integer[0]);
        for (int key : keys) finishKeyboardNote(key);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        if (event.getAction() == KeyEvent.ACTION_UP && keyboardNotes.containsKey(keyCode)) {
            finishKeyboardNote(keyCode);
            return true;
        }
        if (!keyboardCanCapture() || event.isCtrlPressed() || event.isAltPressed()
                || event.isMetaPressed()) return super.dispatchKeyEvent(event);
        if (keyCode == KeyEvent.KEYCODE_DPAD_UP || keyCode == KeyEvent.KEYCODE_DPAD_DOWN) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                keyboardOctave = Math.max(-4, Math.min(5,
                        keyboardOctave + (keyCode == KeyEvent.KEYCODE_DPAD_UP ? 1 : -1)));
                toast("Keyboard octave " + (keyboardOctave >= 0 ? "+" : "") + keyboardOctave);
                view.invalidate();
            }
            return true;
        }
        int offset = keyboardNoteOffset(keyCode);
        if (offset < 0) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() > 0 || keyboardNotes.containsKey(keyCode)) return true;
            return startKeyboardNote(keyCode, offset) || super.dispatchKeyEvent(event);
        }
        return super.dispatchKeyEvent(event);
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
                if (c != null && ("sample".equals(c.optString("type")) || "audio".equals(c.optString("type")))) {
                    if (c.optString("data").startsWith("data:")) loadSampleData(i, c.optString("data"));
                    else if ("sample".equals(c.optString("type"))) sample(i, c.optString("file"));
                }
            }
            sync();
            nReset();
            loadGemDsp();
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
                nChannel(i, (float) (c.optDouble("pan", 0)
                        * c.optDouble("panAmt", 100) / 100), (float) c.optDouble("cut", 1));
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

    private JSONObject gemDspState(int plugin) throws JSONException {
        JSONObject root = project.optJSONObject("gemDsp");
        if (root == null) { root = new JSONObject(); project.put("gemDsp", root); }
        JSONObject state = root.optJSONObject(GEM_DSP_KEYS[plugin]);
        if (state == null) {
            state = new JSONObject().put("on", false).put("wet", gemDspWet[plugin]);
            JSONArray params = new JSONArray();
            for (float value : GEM_DSP_DEFAULTS[plugin]) params.put(value);
            state.put("params", params);
            root.put(GEM_DSP_KEYS[plugin], state);
        }
        JSONArray params = state.optJSONArray("params");
        if (params == null) params = new JSONArray();
        while (params.length() < GEM_DSP_DEFAULTS[plugin].length)
            params.put(GEM_DSP_DEFAULTS[plugin][params.length()]);
        state.put("params", params);
        return state;
    }

    private boolean validGemDspValue(int plugin, int parameter, float value) {
        return plugin >= 0 && plugin < GEM_DSP_KEYS.length
                && parameter >= 0 && parameter < GEM_DSP_DEFAULTS[plugin].length
                && Float.isFinite(value)
                && value >= GEM_DSP_MIN[plugin][parameter]
                && value <= GEM_DSP_MAX[plugin][parameter];
    }

    private void configureGemDsp(int plugin) throws JSONException {
        JSONObject state = gemDspState(plugin);
        JSONArray params = state.getJSONArray("params");
        for (int i = 0; i < GEM_DSP_DEFAULTS[plugin].length; i++) {
            float value = (float) params.optDouble(i, GEM_DSP_DEFAULTS[plugin][i]);
            if (!validGemDspValue(plugin, i, value)) {
                toast("Invalid saved " + GEM_DSP_NAMES[plugin] + " parameter; using its default");
                value = GEM_DSP_DEFAULTS[plugin][i];
                params.put(i, value);
            }
            nGemDspSet(plugin, i, value);
        }
        nGemDspApply(plugin);
        gemDspEnabled[plugin] = state.optBoolean("on", false);
        gemDspWet[plugin] = (float) Math.max(0, Math.min(1, state.optDouble("wet", gemDspWet[plugin])));
    }

    private void loadGemDsp() {
        try {
            for (int plugin = 0; plugin < GEM_DSP_KEYS.length; plugin++) {
                nGemDspInit(plugin, 44100);
                configureGemDsp(plugin);
            }
        } catch (JSONException e) {
            toast("Could not load Gem-DSP settings: " + e.getMessage());
        }
    }

    private void processGemDsp(short[] pcm, int count) {
        for (int plugin : GEM_DSP_ORDER)
            if (gemDspEnabled[plugin]) nGemDspProcess(plugin, gemDspWet[plugin], pcm, count);
    }

    private void showGemDspMenu() {
        String[] options = new String[GEM_DSP_NAMES.length];
        for (int i = 0; i < options.length; i++)
            options[i] = (gemDspEnabled[i] ? "On · " : "Off · ") + GEM_DSP_NAMES[i];
        new AlertDialog.Builder(this).setTitle("Gem-DSP")
                .setItems(options, (dialog, which) -> editGemDspPlugin(which)).show();
    }

    private void editGemDspPlugin(int plugin) {
        final JSONObject state;
        try {
            state = gemDspState(plugin);
        } catch (JSONException e) {
            toast("Could not open Gem-DSP settings: " + e.getMessage());
            return;
        }
        JSONArray saved = state.optJSONArray("params");
        CheckBox enabled = new CheckBox(this);
        enabled.setText("Enabled");
        enabled.setTextColor(0xffe8edf2);
        enabled.setChecked(state.optBoolean("on", false));
        EditText wet = new EditText(this);
        wet.setSingleLine(true);
        wet.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        wet.setHint("Wet mix (0–1)");
        wet.setText(String.format(java.util.Locale.US, "%.2f",
                Math.max(0, Math.min(1, state.optDouble("wet", gemDspWet[plugin])))));
        EditText[] fields = new EditText[GEM_DSP_PARAMETERS[plugin].length];
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int padding = (int) (16 * getResources().getDisplayMetrics().density);
        form.setPadding(padding, 0, padding, 0);
        form.addView(enabled);
        form.addView(wet);
        for (int i = 0; i < fields.length; i++) {
            TextView label = new TextView(this);
            label.setText(GEM_DSP_PARAMETERS[plugin][i]);
            label.setTextColor(0xffe8edf2);
            form.addView(label);
            EditText field = new EditText(this);
            field.setSingleLine(true);
            field.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL
                    | InputType.TYPE_NUMBER_FLAG_SIGNED);
            field.setText(String.format(java.util.Locale.US, "%s",
                    saved == null ? GEM_DSP_DEFAULTS[plugin][i]
                            : (float) saved.optDouble(i, GEM_DSP_DEFAULTS[plugin][i])));
            fields[i] = field;
            form.addView(field);
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(form);
        new AlertDialog.Builder(this).setTitle(GEM_DSP_NAMES[plugin]).setView(scroll)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Apply", (dialog, which) -> {
                    try {
                        float mix = Float.parseFloat(wet.getText().toString().trim());
                        if (!Float.isFinite(mix) || mix < 0 || mix > 1)
                            throw new IllegalArgumentException("Wet mix must be between 0 and 1");
                        float[] values = new float[fields.length];
                        for (int i = 0; i < fields.length; i++) {
                            values[i] = Float.parseFloat(fields[i].getText().toString().trim());
                            if (!validGemDspValue(plugin, i, values[i]))
                                throw new IllegalArgumentException(GEM_DSP_PARAMETERS[plugin][i]
                                        + " is outside its supported range");
                        }
                        checkpoint();
                        JSONArray params = new JSONArray();
                        for (float value : values) params.put(value);
                        state.put("on", enabled.isChecked()).put("wet", mix).put("params", params);
                        synchronized (lock) {
                            configureGemDsp(plugin);
                        }
                        view.invalidate();
                    } catch (IllegalArgumentException e) {
                        toast("Invalid Gem-DSP setting: " + e.getMessage());
                    } catch (JSONException e) {
                        toast("Could not apply Gem-DSP settings: " + e.getMessage());
                    }
                }).show();
    }

    private static int wave(JSONObject c) {
        String t = c.optString("type");
        return t.equals("sample") || t.equals("audio") ? 0 : t.equals("square") ? 2
                : t.equals("triangle") ? 3 : t.equals("sine") ? 4 : 1;
    }

    private void sample(int i, String name) {
        try (InputStream in = getAssets().open("samples/" + name + ".wav")) {
            PcmData pcm = parseWav(bytes(in));
            nSample(i, pcm.samples, pcm.sampleRate);
        } catch (Exception e) {
            toast("Missing or unreadable sample: " + name);
        }
    }

    private static final class PcmData {
        final float[] samples;
        final int sampleRate;
        PcmData(float[] samples, int sampleRate) { this.samples = samples; this.sampleRate = sampleRate; }
    }

    private static PcmData parseWav(byte[] data) throws IOException {
        if (data.length < 44 || data.length > 64 * 1024 * 1024) throw new IOException("Unsupported WAV size");
        ByteBuffer b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        if (b.getInt(0) != 0x46464952 || b.getInt(8) != 0x45564157) throw new IOException("Not a RIFF WAV file");
        int format = 0, channels = 0, rate = 0, bits = 0, offset = -1, size = 0;
        for (int p = 12; p + 8 <= b.limit();) {
            int id = b.getInt(p), chunkSize = b.getInt(p + 4), body = p + 8;
            if (chunkSize < 0 || chunkSize > b.limit() - body) throw new IOException("Invalid WAV chunk");
            if (id == 0x20746d66 && chunkSize >= 16) {
                format = b.getShort(body) & 0xffff;
                channels = b.getShort(body + 2) & 0xffff;
                rate = b.getInt(body + 4);
                bits = b.getShort(body + 14) & 0xffff;
                if (format == 0xfffe && chunkSize >= 40) format = b.getShort(body + 24) & 0xffff;
            } else if (id == 0x61746164) { offset = body; size = chunkSize; }
            p = body + chunkSize + (chunkSize & 1);
        }
        if (offset < 0 || channels < 1 || channels > 8 || rate < 8000 || rate > 192000
                || !((format == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32))
                || (format == 3 && bits == 32))) throw new IOException("Unsupported WAV encoding");
        int bytesPerSample = bits / 8, frames = size / (bytesPerSample * channels);
        if (frames < 1) throw new IOException("WAV contains no audio");
        float[] mono = new float[frames];
        for (int frame = 0; frame < frames; frame++) {
            double sum = 0;
            for (int channel = 0; channel < channels; channel++) {
                int at = offset + (frame * channels + channel) * bytesPerSample;
                float value;
                if (format == 3) value = b.getFloat(at);
                else if (bits == 8) value = ((b.get(at) & 255) - 128) / 128f;
                else if (bits == 16) value = b.getShort(at) / 32768f;
                else if (bits == 24) {
                    int sample = (b.get(at) & 255) | ((b.get(at + 1) & 255) << 8) | (b.get(at + 2) << 16);
                    value = sample / 8388608f;
                } else value = b.getInt(at) / 2147483648f;
                sum += Float.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
            }
            mono[frame] = (float) (sum / channels);
        }
        return new PcmData(mono, rate);
    }

    private void loadSampleData(int index, String dataUrl) {
        try {
            int comma = dataUrl.indexOf(',');
            if (comma < 0 || dataUrl.length() > 90 * 1024 * 1024) throw new IOException("Invalid embedded audio");
            byte[] data = Base64.getDecoder().decode(dataUrl.substring(comma + 1));
            PcmData pcm = parseWav(data);
            nSample(index, pcm.samples, pcm.sampleRate);
        } catch (Exception e) {
            toast("Could not load embedded audio: " + e.getMessage());
        }
    }

    private void play() {
        if (exporting) { toast("Wait for the current export to finish"); return; }
        if (songMode && (project.optJSONArray("clips") == null || project.optJSONArray("clips").length() == 0)) {
            toast("Add a pattern clip in Song before starting Song mode");
            return;
        }
        playing = true;
        s[8] = 1;
        songPosition = songMode ? Math.max(0, s[7]) : 0;
        if (songMode && loopEnabled && songPosition >= loopEndStep()) songPosition = loopStartStep();
        s[7] = songPosition;
        if (songMode && songPosition >= songEndPosition()) {
            playing = false;
            s[8] = 0;
            toast("Song playhead is beyond the arrangement");
            return;
        }
        songFramesRemaining = 0;
        countInStepsRemaining = countInEnabled ? 16 : 0;
        countInFramesRemaining = 0;
        metronomeSamples = 0;
        lastRenderedStep = -1;
        synchronized (lock) {
            sync();
            nReset();
            if (countInStepsRemaining > 0) nNotes(new int[0]);
            else if (songMode && !prepareSongWindow(songPosition)) {
                playing = false;
                s[8] = 0;
                return;
            }
        }
        audio = new Thread(() -> {
            int min = AudioTrack.getMinBufferSize(44100, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT);
            AudioTrack t = new AudioTrack(
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build(),
                    new AudioFormat.Builder().setSampleRate(44100).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build(),
                    Math.max(min, s[18] == 0 ? 4096 : 8192), AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE);
            short[] buffer = new short[1024];
            t.play();
            while (playing) {
                short[] output = buffer;
                int count = buffer.length;
                synchronized (lock) {
                    if (countInStepsRemaining > 0) {
                        if (countInFramesRemaining <= 0) {
                            int countInPosition = 16 - countInStepsRemaining;
                            countInFramesRemaining = 44100.0 * 150.0 / Math.max(400, s[9])
                                    * (countInPosition % 2 == 0 ? 1 + s[19] / 100.0 : 1 - s[19] / 100.0);
                            if (countInPosition % 4 == 0) triggerMetronome(countInPosition);
                        }
                        count = Math.max(1, Math.min(buffer.length / 2, (int) Math.ceil(countInFramesRemaining)));
                        if (count != buffer.length / 2) output = new short[count * 2];
                        nRender(output, s[9], 0, 1);
                        countInFramesRemaining -= count;
                        if (countInFramesRemaining <= 0) countInStepsRemaining--;
                        if (countInStepsRemaining == 0) {
                            nReset();
                            sync();
                            if (songMode && !prepareSongWindow(songPosition)) {
                                playing = false;
                                s[8] = 0;
                            }
                            lastRenderedStep = -1;
                        }
                    } else if (songMode) {
                        if (songFramesRemaining <= 0) {
                            int next = songWindowEnd;
                            int end = songEndPosition();
                            if (loopEnabled && next >= loopEndStep()) {
                                next = loopStartStep();
                                lastRenderedStep = -1;
                            } else if (next >= end) {
                                playing = false;
                                s[8] = 0;
                            }
                            if (playing) {
                                songPosition = next;
                                if (!prepareSongWindow(songPosition)) {
                                    playing = false;
                                    s[8] = 0;
                                }
                            }
                        }
                        if (playing) {
                            count = Math.max(1, Math.min(buffer.length / 2, (int) Math.ceil(songFramesRemaining)));
                            if (count != buffer.length / 2) output = new short[count * 2];
                            int localStep = nRender(output, s[9], s[19], songWindowEnd - songWindowStart);
                            songPosition = Math.min(songWindowEnd, songWindowStart + localStep);
                            s[7] = songPosition;
                            if (localStep != lastRenderedStep) {
                                lastRenderedStep = localStep;
                                if (songPosition % 4 == 0) triggerMetronome(songPosition);
                            }
                            songFramesRemaining -= count;
                            if (songFramesRemaining <= 0) { songPosition = songWindowEnd; s[7] = songPosition; }
                        }
                    } else {
                        s[7] = nRender(output, s[9], s[19], s[6]);
                        if (s[7] != lastRenderedStep) {
                            lastRenderedStep = s[7];
                            if (s[7] % 4 == 0) triggerMetronome(s[7]);
                        }
                    }
                }
                synchronized (lock) { processGemDsp(output, count); }
                if (!playing) break;
                mixMetronome(output, count);
                t.write(output, 0, count * 2);
                view.postInvalidate();
            }
            t.release();
            if (!playing) runOnUiThread(() -> { s[8] = 0; view.invalidate(); });
        });
        audio.start();
    }

    private void triggerMetronome(int position) {
        if (!metronome && countInStepsRemaining <= 0) return;
        metronomeFrequency = position % 16 == 0 ? 1760 : 1175;
        metronomeSamples = 2205;
        metronomePhase = 0;
    }

    private void mixMetronome(short[] output, int count) {
        for (int i = 0; i < count && metronomeSamples > 0; i++) {
            double envelope = metronomeSamples / 2205.0;
            double wave = Math.sin(2 * Math.PI * metronomeFrequency * metronomePhase / 44100.0);
            int click = (int) (wave * envelope * 4200);
            output[2 * i] = (short) Math.max(Short.MIN_VALUE,
                    Math.min(Short.MAX_VALUE, output[2 * i] + click));
            output[2 * i + 1] = (short) Math.max(Short.MIN_VALUE,
                    Math.min(Short.MAX_VALUE, output[2 * i + 1] + click));
            metronomePhase++;
            metronomeSamples--;
        }
    }

    private void halt() {
        playing = false;
        s[8] = 0;
        if (audio != null) try { audio.join(); } catch (InterruptedException ignored) { }
        audio = null;
        songFramesRemaining = 0;
        view.invalidate();
    }

    private void saveUi() {
        getPreferences(MODE_PRIVATE).edit().putInt("top", s[12]).putInt("bottom", s[13])
                .putInt("velocity", s[14]).putInt("oled", s[16]).putInt("zoom", s[17])
                .putInt("latency", s[18]).putBoolean("song", songMode).putBoolean("loop", loopEnabled)
                .putBoolean("metronome", metronome).putBoolean("countIn", countInEnabled)
                .putBoolean("keyboardInput", keyboardInputEnabled)
                .putBoolean("keyboardRecord", keyboardRecordEnabled).apply();
    }

    private void checkpoint() {
        if (project == null) return;
        String snapshot = project.toString();
        if (!undoStack.isEmpty() && undoStack.peekLast().equals(snapshot)) return;
        undoStack.addLast(snapshot);
        while (undoStack.size() > 30) undoStack.removeFirst();
        redoStack.clear();
    }

    private void restoreSnapshot(ArrayDeque<String> source, ArrayDeque<String> destination) {
        if (source.isEmpty()) { toast("Nothing to undo"); return; }
        try {
            destination.addLast(project.toString());
            while (destination.size() > 30) destination.removeFirst();
            halt();
            JSONObject snapshot = new JSONObject(source.removeLast());
            int previousTab = s[11], previousTrack = s[21], previousPattern = pat;
            int previousNoteTrack = s[10];
            load(snapshot);
            s[11] = previousTab;
            s[21] = Math.max(0, Math.min(previousTrack, Math.max(0, s[5] - 1)));
            JSONArray patterns = project.optJSONArray("pats");
            pat = patterns == null || patterns.length() == 0 ? 0 : Math.min(previousPattern, patterns.length() - 1);
            s[20] = pat;
            s[10] = previousNoteTrack >= 0 && previousNoteTrack < s[5]
                    && wave(project.optJSONArray("ch").optJSONObject(previousNoteTrack)) != 0
                    ? previousNoteTrack : -1;
            sync();
            view.invalidate();
        } catch (Exception e) {
            toast("Could not restore edit: " + e.getMessage());
        }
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
                .setItems(types, (d, which) -> addBuiltInInstrument(types[which])).show();
    }

    private void addBuiltInInstrument(String name) {
        String wave = name.toLowerCase(java.util.Locale.US);
        if (!wave.equals("sawtooth") && !wave.equals("square") && !wave.equals("triangle") && !wave.equals("sine")) {
            toast("Unsupported built-in instrument");
            return;
        }
        try {
            synchronized (lock) {
                JSONArray ch = project.getJSONArray("ch");
                if (ch.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
                ch.put(new JSONObject().put("name", name).put("type", wave)
                        .put("base", 60).put("vol", .5).put("gain", 1)
                        .put("mute", false).put("solo", false));
                s[5] = ch.length();
                s[21] = ch.length() - 1;
                sync();
            }
            view.invalidate();
            toast("Added " + name);
        } catch (Exception e) { toast("Could not add instrument: " + e.getMessage()); }
    }

    private void addBuiltInSample(String name) {
        try {
            synchronized (lock) {
                JSONArray ch = project.getJSONArray("ch");
                if (ch.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
                for (int i = 0; i < ch.length(); i++) {
                    JSONObject channel = ch.optJSONObject(i);
                    if (channel != null && name.equals(channel.optString("file"))) {
                        toast(name + " is already on the rack");
                        return;
                    }
                }
                ch.put(new JSONObject().put("name", name).put("type", "sample").put("file", name)
                        .put("id", "kit:" + name).put("vol", .8).put("gain", 1).put("mute", false).put("solo", false));
                s[5] = ch.length(); s[21] = ch.length() - 1;
                sample(s[21], name);
                sync();
            }
            view.invalidate();
            toast("Added " + name);
        } catch (Exception e) { toast("Could not add sample: " + e.getMessage()); }
    }

    private void previewSample(String name) {
        try {
            if (previewPlayer != null) { previewPlayer.release(); previewPlayer = null; }
            MediaPlayer player = new MediaPlayer();
            try (android.content.res.AssetFileDescriptor afd = getAssets().openFd("samples/" + name + ".wav")) {
                player.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            }
            player.setOnPreparedListener(MediaPlayer::start);
            player.setOnCompletionListener(mp -> {
                mp.release();
                if (previewPlayer == mp) previewPlayer = null;
            });
            player.setOnErrorListener((mp, what, extra) -> {
                mp.release();
                if (previewPlayer == mp) previewPlayer = null;
                runOnUiThread(() -> toast("Could not preview " + name));
                return true;
            });
            previewPlayer = player;
            player.prepareAsync();
        } catch (Exception e) { toast("Could not preview " + name + ": " + e.getMessage()); }
    }

    private void importSongWav(Uri uri) {
        try {
            byte[] data;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) throw new IOException("Could not read the selected file");
                data = bytes(in, 16 * 1024 * 1024);
            }
            PcmData pcm = parseWav(data);
            JSONArray channels = project.getJSONArray("ch");
            if (channels.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
            String name = "Audio " + (channels.length() + 1);
            String id = "audio-" + System.currentTimeMillis();
            double duration = pcm.samples.length / (double) pcm.sampleRate;
            int bars = Math.max(1, (int) Math.ceil(duration * Math.max(40, s[9] / 10.0) / 240.0));
            synchronized (lock) {
                channels.put(new JSONObject().put("name", name).put("type", "audio").put("id", id)
                        .put("data", "data:audio/wav;base64," + Base64.getEncoder().encodeToString(data))
                        .put("vol", .8).put("gain", 1).put("mute", false).put("solo", false)
                        .put("bars", bars));
                int channelIndex = channels.length() - 1;
                s[5] = channels.length();
                s[21] = channelIndex;
                nSample(channelIndex, pcm.samples, pcm.sampleRate);
                JSONArray clips = project.optJSONArray("clips");
                if (clips == null) { clips = new JSONArray(); project.put("clips", clips); }
                int start = Math.max(0, songMode ? s[7] : 0);
                clips.put(new JSONObject().put("t", id).put("s", start).put("l", bars * 16));
                project.put("bars", Math.max(project.optInt("bars", 16), (start + bars * 16 + 15) / 16));
                sync();
            }
            s[11] = 2;
            view.invalidate();
            toast("Imported " + name + " into Song");
        } catch (Exception e) { toast("Could not import WAV: " + e.getMessage()); }
    }

    private void chooseBrowserWav() {
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("audio/wav");
        pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/wav", "audio/x-wav", "audio/vnd.wave"});
        pick.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        startActivityForResult(pick, 7);
    }

    private void importBrowserWav(Uri uri) {
        try {
            byte[] data;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) throw new IOException("Could not read the selected file");
                data = bytes(in, 16 * 1024 * 1024);
            }
            PcmData pcm = parseWav(data);
            JSONArray channels = project.getJSONArray("ch");
            if (channels.length() >= 64) { toast("The native mixer supports up to 64 tracks"); return; }
            String name = "Imported sample " + (channels.length() + 1);
            synchronized (lock) {
                channels.put(new JSONObject().put("name", name).put("type", "sample")
                        .put("id", "sample-" + System.currentTimeMillis())
                        .put("data", "data:audio/wav;base64," + Base64.getEncoder().encodeToString(data))
                        .put("vol", .8).put("gain", 1).put("mute", false).put("solo", false));
                int channelIndex = channels.length() - 1;
                s[5] = channels.length();
                s[21] = channelIndex;
                nSample(channelIndex, pcm.samples, pcm.sampleRate);
                sync();
            }
            view.invalidate();
            toast("Imported " + name);
        } catch (Exception e) { toast("Could not import sample: " + e.getMessage()); }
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
        new AlertDialog.Builder(this).setTitle("Export WAV")
                .setItems(new String[]{"Song arrangement", "Current pattern"}, (dialog, which) -> {
                    if (which == 0) chooseWavExportFile(true);
                    else chooseWavExportFile(false);
                }).show();
    }

    private void chooseWavExportFile(boolean song) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("audio/wav")
                .putExtra(Intent.EXTRA_TITLE, song ? "song.wav" : "pattern-" + (pat + 1) + ".wav");
        startActivityForResult(create, song ? 8 : 5);
    }

    private static void writeLe(OutputStream out, long value, int bytes) throws IOException {
        for (int i = 0; i < bytes; i++) out.write((int) (value >>> (8 * i)) & 255);
    }

    private static void writeWavHeader(OutputStream out, long frames) throws IOException {
        long dataSize = frames * 4;
        out.write(new byte[]{'R','I','F','F'});
        writeLe(out, 36 + dataSize, 4);
        out.write(new byte[]{'W','A','V','E','f','m','t',' '});
        writeLe(out, 16, 4);
        writeLe(out, 1, 2);
        writeLe(out, 2, 2);
        writeLe(out, 44100, 4);
        writeLe(out, 176400, 4);
        writeLe(out, 4, 2);
        writeLe(out, 16, 2);
        out.write(new byte[]{'d','a','t','a'});
        writeLe(out, dataSize, 4);
    }

    private void exportPatternWav(Uri uri) {
        if (exporting) { toast("An export is already running"); return; }
        exporting = true;
        halt();
        final int steps = Math.max(1, Math.min(512, s[6]));
        final int bpm10 = s[9];
        final int swing = s[19];
        double samplesPerStep = 44100.0 * 150.0 / bpm10;
        double swingAdjustment = steps % 2 == 0 ? 0 : samplesPerStep * swing / 100.0;
        final long frames = (long) Math.ceil(steps * samplesPerStep + swingAdjustment);
        if (frames > (0xffffffffL - 36) / 4) {
            toast("Pattern is too long for a standard WAV file");
            return;
        }
        new Thread(() -> {
            try (OutputStream raw = getContentResolver().openOutputStream(uri, "wt")) {
                if (raw == null) throw new IOException("Could not open the selected file");
                BufferedOutputStream out = new BufferedOutputStream(raw);
                writeWavHeader(out, frames);
                short[] pcm = new short[1024];
                byte[] pcmBytes = new byte[pcm.length * 2];
                synchronized (lock) { sync(); nReset(); }
                long remaining = frames;
                while (remaining > 0) {
                    int count = (int) Math.min(pcm.length / 2, remaining);
                    short[] output = count == pcm.length / 2 ? pcm : new short[count * 2];
                    synchronized (lock) { nRender(output, bpm10, swing, steps); processGemDsp(output, count); }
                    for (int i = 0; i < count * 2; i++) {
                        pcmBytes[i * 2] = (byte) output[i];
                        pcmBytes[i * 2 + 1] = (byte) (output[i] >>> 8);
                    }
                    out.write(pcmBytes, 0, count * 4);
                    remaining -= count;
                }
                out.flush();
                runOnUiThread(() -> toast("WAV pattern export saved"));
            } catch (Exception e) {
                runOnUiThread(() -> toast("WAV export failed: " + e.getMessage()));
            } finally {
                synchronized (lock) { nReset(); }
                exporting = false;
                runOnUiThread(() -> view.invalidate());
            }
        }, "GemDAW-WAV-export").start();
    }

    private static double songStepDuration(int step, int bpm10, int swing) {
        return 44100.0 * 150.0 / bpm10
                * (step % 2 == 0 ? 1 + swing / 100.0 : 1 - swing / 100.0);
    }

    private static long songWindowFrames(int start, int end, int bpm10, int swing) {
        double duration = 0;
        for (int step = 0; step < end - start; step++) duration += songStepDuration(step, bpm10, swing);
        return (long) Math.ceil(duration);
    }

    private int[] songWindowEvents(int start, int end) throws IOException {
        ArrayList<Integer> events = new ArrayList<>();
        JSONArray clips = project.optJSONArray("clips");
        JSONArray patterns = project.optJSONArray("pats");
        JSONArray channels = project.optJSONArray("ch");
        JSONObject mutedPatterns = project.optJSONObject("pm");
        for (int ci = 0; clips != null && ci < clips.length(); ci++) {
            JSONObject clip = clips.optJSONObject(ci);
            if (clip == null) continue;
            int clipStart = Math.max(0, clip.optInt("s", 0));
            int clipLength = Math.max(0, clip.optInt("l", 0));
            int first = Math.max(start, clipStart);
            int last = (int) Math.min(end, (long) clipStart + clipLength);
            if (first >= last) continue;
            String target = clip.optString("t", "");
            if (target.startsWith("p")) {
                int patternIndex;
                try { patternIndex = Integer.parseInt(target.substring(1)); }
                catch (NumberFormatException ignored) { continue; }
                if (mutedPatterns != null && mutedPatterns.optBoolean(target)) continue;
                JSONObject pattern = patterns == null ? null : patterns.optJSONObject(patternIndex);
                if (pattern == null) continue;
                JSONArray lengths = project.optJSONArray("lens");
                int patternLength = lengths == null ? 16 : Math.max(1, Math.min(512, lengths.optInt(patternIndex, 16)));
                for (int position = first; position < last; position++) {
                    int patternStep = (position - clipStart) % patternLength;
                    for (int channel = 0; channels != null && channel < Math.min(64, channels.length()); channel++) {
                        JSONArray notes = pattern.optJSONArray(String.valueOf(channel));
                        for (int ni = 0; notes != null && ni < notes.length(); ni++) {
                            JSONArray note = notes.optJSONArray(ni);
                            if (note == null || note.optInt(0, -1) != patternStep) continue;
                            if (events.size() >= 8192 * 5) throw new IOException("Song exceeds the native event limit");
                            events.add(position - start);
                            events.add(channel);
                            events.add(Math.max(0, Math.min(127, note.optInt(1, 60))));
                            events.add(Math.max(1, Math.min(512, note.optInt(2, 1))));
                            events.add(Math.max(1, Math.min(100, (int) (note.optDouble(3, .9) * 100))));
                        }
                    }
                }
            } else if (clipStart >= start && clipStart < end) {
                for (int channel = 0; channels != null && channel < Math.min(64, channels.length()); channel++) {
                    JSONObject instrument = channels.optJSONObject(channel);
                    if (instrument == null || !"audio".equals(instrument.optString("type"))
                            || !target.equals(instrument.optString("id"))) continue;
                    if (events.size() >= 8192 * 5) throw new IOException("Song exceeds the native event limit");
                    events.add(clipStart - start);
                    events.add(channel);
                    events.add(Math.max(0, Math.min(127, instrument.optInt("base", 60))));
                    events.add(Math.max(1, Math.min(512, clipLength)));
                    events.add(90);
                    break;
                }
            }
        }
        int[] result = new int[events.size()];
        for (int i = 0; i < events.size(); i++) result[i] = events.get(i);
        return result;
    }

    private int songEndPosition() {
        long end = Math.max(16, project.optInt("bars", 16)) * 16L;
        JSONArray clips = project.optJSONArray("clips");
        for (int i = 0; clips != null && i < clips.length(); i++) {
            JSONObject clip = clips.optJSONObject(i);
            if (clip == null) continue;
            end = Math.max(end, (long) Math.max(0, clip.optInt("s", 0))
                    + Math.max(0, clip.optInt("l", 0)));
        }
        return (int) Math.min(8192, end);
    }

    private int loopStartStep() {
        return (int) Math.max(0, Math.min(8191, (long) project.optInt("loopA", 0) * 16));
    }

    private int loopEndStep() {
        int start = loopStartStep();
        long end = (long) project.optInt("loopB", 4) * 16;
        return (int) Math.max(start + 1L, Math.min(8192, end));
    }

    private boolean prepareSongWindow(int start) {
        int end = Math.min(songEndPosition(), start + 512);
        if (loopEnabled) end = Math.min(end, loopEndStep());
        if (start < 0 || end <= start) return false;
        try {
            nNotes(songWindowEvents(start, end));
            songWindowStart = start;
            songWindowEnd = end;
            songFramesRemaining = songWindowFrames(start, end, s[9], s[19]);
            return songFramesRemaining > 0;
        } catch (IOException e) {
            runOnUiThread(() -> toast("Could not schedule Song playback: " + e.getMessage()));
            return false;
        }
    }

    private static void writePcm16(OutputStream out, short[] pcm, byte[] bytes, int count) throws IOException {
        for (int i = 0; i < count * 2; i++) {
            bytes[i * 2] = (byte) pcm[i];
            bytes[i * 2 + 1] = (byte) (pcm[i] >>> 8);
        }
        out.write(bytes, 0, count * 4);
    }

    private void exportSongWav(Uri uri) {
        JSONArray clips = project.optJSONArray("clips");
        long lastClipStep = 0;
        for (int i = 0; clips != null && i < clips.length(); i++) {
            JSONObject clip = clips.optJSONObject(i);
            if (clip == null) continue;
            long end = Math.max(0, clip.optInt("s", 0)) + (long) Math.max(0, clip.optInt("l", 0));
            lastClipStep = Math.max(lastClipStep, end);
        }
        if (lastClipStep <= 0) { toast("Add something to the Song tab before exporting"); return; }
        final int endStep = (int) Math.min(8192, ((lastClipStep + 15) / 16) * 16);
        if (exporting) { toast("An export is already running"); return; }
        final int lastStep = endStep, bpm10 = s[9], swing = s[19];
        boolean hasDx10 = false;
        JSONArray channels = project.optJSONArray("ch");
        for (int i = 0; channels != null && i < channels.length(); i++) {
            JSONObject channel = channels.optJSONObject(i);
            if (channel != null && "dx10".equals(channel.optString("type"))) { hasDx10 = true; break; }
        }
        final long tailFrames = hasDx10 ? 6L * 44100 : 2L * 44100;
        long frames = tailFrames;
        for (int start = 0; start < lastStep; start += 512) {
            frames += songWindowFrames(start, Math.min(lastStep, start + 512), bpm10, swing);
            if (frames > (0xffffffffL - 36) / 4) {
                toast("Song is too long for a standard WAV file");
                return;
            }
        }
        final long totalFrames = frames;
        exporting = true;
        halt();
        new Thread(() -> {
            try (OutputStream raw = getContentResolver().openOutputStream(uri, "wt")) {
                if (raw == null) throw new IOException("Could not open the selected file");
                BufferedOutputStream out = new BufferedOutputStream(raw);
                writeWavHeader(out, totalFrames);
                short[] pcm = new short[1024];
                byte[] pcmBytes = new byte[pcm.length * 2];
                synchronized (lock) { sync(); nReset(); }
                for (int start = 0; start < lastStep; start += 512) {
                    int end = Math.min(lastStep, start + 512);
                    int steps = end - start;
                    synchronized (lock) { nNotes(songWindowEvents(start, end)); }
                    long remaining = songWindowFrames(start, end, bpm10, swing);
                    while (remaining > 0) {
                        int count = (int) Math.min(pcm.length / 2, remaining);
                        short[] output = count == pcm.length / 2 ? pcm : new short[count * 2];
                        synchronized (lock) { nRender(output, bpm10, swing, steps); processGemDsp(output, count); }
                        writePcm16(out, output, pcmBytes, count);
                        remaining -= count;
                    }
                }
                synchronized (lock) { nNotes(new int[0]); }
                long tail = tailFrames;
                while (tail > 0) {
                    int count = (int) Math.min(pcm.length / 2, tail);
                    short[] output = count == pcm.length / 2 ? pcm : new short[count * 2];
                    synchronized (lock) { nRender(output, bpm10, 0, 512); processGemDsp(output, count); }
                    writePcm16(out, output, pcmBytes, count);
                    tail -= count;
                }
                out.flush();
                runOnUiThread(() -> toast("WAV Song export saved"));
            } catch (Exception e) {
                runOnUiThread(() -> toast("WAV Song export failed: " + e.getMessage()));
            } finally {
                synchronized (lock) { nReset(); sync(); }
                exporting = false;
                runOnUiThread(() -> view.invalidate());
            }
        }, "GemDAW-Song-WAV-export").start();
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
        if (id != 100 && (id < 200 || id > 208) && id != 221 && id != 222) checkpoint();
        if (id == 100) { if (playing) halt(); else play(); }
        else if (id == 220) {
            if (playing) halt();
            songMode = !songMode;
            s[7] = songMode ? songPosition : 0;
            saveUi();
            view.invalidate();
            toast(songMode ? "Song mode" : "Pattern mode");
        }
        else if (id == 221) restoreSnapshot(undoStack, redoStack);
        else if (id == 222) restoreSnapshot(redoStack, undoStack);
        else if (id == 223) { metronome = !metronome; saveUi(); view.invalidate(); }
        else if (id == 224) { countInEnabled = !countInEnabled; saveUi(); view.invalidate(); }
        else if (id == 225) {
            loopEnabled = !loopEnabled;
            if (loopEnabled && project.optInt("loopB", 0) <= project.optInt("loopA", 0)) {
                project.put("loopA", 0); project.put("loopB", Math.min(4, Math.max(4, project.optInt("bars", 16))));
            }
            saveUi(); view.invalidate();
        }
        else if (id == 226) {
            s[16] = s[16] == 0 ? 1 : 0;
            saveUi(); view.invalidate();
        }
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
        else if (id == 122) {
            EditText swing = new EditText(this);
            swing.setInputType(InputType.TYPE_CLASS_NUMBER);
            swing.setText(String.valueOf(s[19]));
            new AlertDialog.Builder(this).setTitle("Swing (0–60%)").setView(swing)
                    .setNegativeButton("Cancel", null).setPositiveButton("Set", (d, w) -> {
                        try {
                            int value = Integer.parseInt(swing.getText().toString().trim());
                            if (value < 0 || value > 60) throw new NumberFormatException();
                            s[19] = value;
                            project.put("swing", value);
                            view.invalidate();
                        } catch (NumberFormatException e) {
                            toast("Enter a whole-number swing value from 0 to 60");
                        } catch (JSONException e) {
                            toast("Could not save swing: " + e.getMessage());
                        }
                    }).show();
        }
        else if (id == 227) {
            keyboardInputEnabled = !keyboardInputEnabled;
            if (!keyboardInputEnabled) releaseKeyboardNotes();
            saveUi(); view.invalidate();
        }
        else if (id == 228) {
            keyboardRecordEnabled = !keyboardRecordEnabled;
            saveUi(); view.invalidate();
        }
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
        super.onActivityResult(request, result, data);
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
            } else if (request == 8) {
                exportSongWav(uri);
            } else if (request == 6) {
                importSongWav(uri);
            } else if (request == 7) {
                importBrowserWav(uri);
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
        releaseKeyboardNotes();
        super.onPause();
        halt();
        if (previewPlayer != null) {
            previewPlayer.release();
            previewPlayer = null;
        }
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

    private static byte[] bytes(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[65536];
        for (int count; (count = in.read(buffer)) > 0; ) {
            if (out.size() > maxBytes - count) throw new IOException("WAV exceeds the 16 MB import limit");
            out.write(buffer, 0, count);
        }
        return out.toByteArray();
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
        private JSONObject songDragClip;
        private float pageDownX, pageDownY;
        private float pageLastX, pageLastY;
        private int songTool;
        private int songSnap = 16;
        private float songZoom = 1f;
        private int pageTouchMode;
        private int songDragLane;
        private int songOriginalStart;
        private int songOriginalLength;
        private String songOriginalTarget;
        private int browserFilter;
        private String browserQuery = "";
        private String[] browserSamples;
        private final Set<String> browserFavorites = new HashSet<>();
        private final LinkedHashSet<String> browserRecent = new LinkedHashSet<>();
        private boolean pageDragging;
        private int rollTool;
        private float rollZoom = 1f, rollScrollX, rollScrollY;
        private float rollToolbarScroll;
        private float rollTop, rollGridTop, rollGridHeight, rollBottom, rollLeft, rollStepWidth, rollRowHeight;
        private float mixScrollX;
        private float mixDownScrollX;
        private int mixTouchIndex = -1;
        private JSONArray rollDragNote;
        private int rollDragMode, rollDragStep, rollDragPitch, rollDragLength;
        private int rollToolbarItem = -1, rollClipboardStart;
        private float rollDownX, rollDownY, rollLastX, rollLastY;
        private boolean rollSelectBox;
        private boolean rollToolbarMoved;
        private final ArrayList<JSONArray> rollDragGroup = new ArrayList<>();
        private final IdentityHashMap<JSONArray, int[]> rollOriginalGroup = new IdentityHashMap<>();
        private boolean rollCheckpointed;
        private final Set<JSONArray> rollSelection = Collections.newSetFromMap(new IdentityHashMap<>());
        private final ArrayList<float[]> rollClipboard = new ArrayList<>();

        Surface(Context c) {
            super(c);
            int snap = Main.this.getPreferences(MODE_PRIVATE).getInt("songSnap", 16);
            songSnap = snap == 16 || snap == 8 || snap == 4 || snap == 1 ? snap : 16;
            android.content.SharedPreferences prefs = Main.this.getPreferences(MODE_PRIVATE);
            Set<String> favorites = prefs.getStringSet("browserFavorites", null);
            if (favorites != null) browserFavorites.addAll(favorites);
            try {
                JSONArray recent = new JSONArray(prefs.getString("browserRecent", "[]"));
                for (int i = 0; i < recent.length() && browserRecent.size() < 30; i++) {
                    String name = recent.optString(i);
                    if (!name.isEmpty()) browserRecent.add(name);
                }
            } catch (JSONException e) { toast("Could not restore Browser history: " + e.getMessage()); }
        }

        private void loadBrowserSamples() {
            if (browserSamples != null) return;
            try {
                ArrayList<String> files = new ArrayList<>();
                String[] assets = getAssets().list("samples");
                if (assets != null) for (String file : assets)
                    if (file.toLowerCase(java.util.Locale.US).endsWith(".wav"))
                        files.add(file.substring(0, file.length() - 4));
                Collections.sort(files, String.CASE_INSENSITIVE_ORDER);
                browserSamples = files.toArray(new String[0]);
            } catch (IOException e) {
                browserSamples = new String[0];
                toast("Could not list built-in samples: " + e.getMessage());
            }
        }

        private String[] visibleBrowserSamples() {
            loadBrowserSamples();
            if (browserFilter == 2) return new String[0];
            ArrayList<String> visible = new ArrayList<>();
            Iterable<String> names = browserFilter == 4 ? browserRecent : Arrays.asList(browserSamples);
            for (String name : names) {
                if (browserFilter == 4 && !Arrays.asList(browserSamples).contains(name)) continue;
                if (browserFilter == 3 && !browserFavorites.contains(name)) continue;
                if (!browserQuery.isEmpty() && !name.toLowerCase(java.util.Locale.US).contains(browserQuery)) continue;
                visible.add(name);
            }
            return visible.toArray(new String[0]);
        }

        private String[] visibleBrowserInstruments() {
            if (browserFilter == 1 || browserFilter == 3 || browserFilter == 4) return new String[0];
            String[] all = {"Sine", "Sawtooth", "Square", "Triangle"};
            if (browserQuery.isEmpty()) return all;
            ArrayList<String> visible = new ArrayList<>();
            for (String name : all)
                if (name.toLowerCase(java.util.Locale.US).contains(browserQuery)) visible.add(name);
            return visible.toArray(new String[0]);
        }

        private void rememberBrowserSample(String name) {
            browserRecent.remove(name);
            browserRecent.add(name);
            while (browserRecent.size() > 30) browserRecent.remove(browserRecent.iterator().next());
            saveBrowserState();
        }

        private void toggleBrowserFavorite(String name) {
            if (!browserFavorites.add(name)) browserFavorites.remove(name);
            saveBrowserState();
            invalidate();
        }

        private void saveBrowserState() {
            Main.this.getPreferences(MODE_PRIVATE).edit()
                    .putStringSet("browserFavorites", new HashSet<>(browserFavorites))
                    .putString("browserRecent", new JSONArray(browserRecent).toString()).apply();
        }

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
                        case 750: return "Song arrangement"; case 751: return "Track mixer"; case 752: return "Built-in samples and instruments"; case 753: return "Project files"; case 754: return "Settings"; case 755: return "Credits"; case 756: return "Session notebook"; case 757: return "Native workspace";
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
                    songMode ? "Song mode" : "Pattern mode", "BPM",
                    String.format(java.util.Locale.US, "%.1f", s[9] / 10.0),
                    "Tap", "Swing", String.valueOf(s[19]),
                    "Pat " + (pat + 1), "Len", String.valueOf(s[6]),
                    "Undo", "Redo", metronome ? "Metro on" : "Metro", countInEnabled ? "Count-in on" : "Count-in",
                    loopEnabled ? "Loop on" : "Loop", "Track", "Unsolo", "Viz",
                    "Keys", keyboardInputEnabled ? "On" : "Off",
                    "OTG Rec", keyboardRecordEnabled ? "On" : "Off"
            };
        }

        private int transportType(int item) {
            if (item == 1) return 2;
            if (item == 3 || item == 6 || item == 9 || item == 19 || item == 21) return 0;
            if (item == 4 || item == 7 || item == 10 || item == 20 || item == 22) return 3;
            if (item == 8) return 4;
            return 1;
        }

        private int transportAction(int item) {
            switch (item) {
                case 0: return 100;
                case 2: return 220;
                case 4: return 123;
                case 5: return 121;
                case 7: return 122;
                case 8: return 120;
                case 10: return 124;
                case 11: return 221;
                case 12: return 222;
                case 13: return 223;
                case 14: return 224;
                case 15: return 225;
                case 16: return 180;
                case 17: return 198;
                case 18: return 226;
                case 20: return 227;
                case 22: return 228;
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

        private float pageTop() { return 68 + (s[12] != 0 ? 58 : 24) + 10; }
        private float pageBottom() { return s[1] - (s[13] != 0 ? 66 : 24) - 6; }

        private void pageButton(Canvas canvas, String text, float x, float y, float width, boolean active) {
            paint.setColor(active ? 0xffffb238 : 0xff2c3948);
            canvas.drawRoundRect(x, y, x + width, y + 26, 3, 3, paint);
            paint.setColor(active ? 0xff12171c : 0xffe8edf2);
            paint.setTextSize(10);
            canvas.drawText(text, x + (width - paint.measureText(text)) / 2, y + 17, paint);
        }

        private JSONArray projectClips() throws JSONException {
            JSONArray clips = project.optJSONArray("clips");
            if (clips == null) { clips = new JSONArray(); project.put("clips", clips); }
            return clips;
        }

        private int songLaneAt(float y) {
            float first = pageTop() + 63 + 25;
            int lane = (int) Math.floor((y - first + s[4]) / 38f);
            return lane >= 0 && lane < songLaneCount() ? lane : -1;
        }

        private int songStepAt(float x) {
            float step = (x - 112 + s[3]) * 16f / (52f * songZoom);
            return Math.max(0, Math.min(8191, Math.round(step / songSnap) * songSnap));
        }

        private JSONObject songClipAt(float x, float y) {
            int lane = songLaneAt(y);
            if (lane < 0 || x < 112) return null;
            String target = songLaneTarget(lane);
            float step = (x - 112 + s[3]) * 16f / (52f * songZoom);
            JSONArray clips = project.optJSONArray("clips");
            for (int i = clips == null ? -1 : clips.length() - 1; i >= 0; i--) {
                JSONObject clip = clips.optJSONObject(i);
                if (clip != null && target.equals(clip.optString("t"))
                        && step >= clip.optInt("s") && step < clip.optInt("s") + clip.optInt("l")) return clip;
            }
            return null;
        }

        private void placeSongClip(JSONObject clip) throws JSONException {
            int start = Math.max(0, clip.optInt("s"));
            int end = start + Math.max(1, clip.optInt("l"));
            String target = clip.optString("t");
            JSONArray original = projectClips(), next = new JSONArray();
            for (int i = 0; i < original.length(); i++) {
                JSONObject other = original.optJSONObject(i);
                if (other == null || other == clip || !target.equals(other.optString("t"))
                        || other.optInt("s") >= end || other.optInt("s") + other.optInt("l") <= start) {
                    if (other != null) next.put(other);
                    continue;
                }
                int oldStart = other.optInt("s"), oldEnd = oldStart + other.optInt("l");
                if (oldStart < start) {
                    other.put("l", start - oldStart);
                    next.put(other);
                }
                if (oldEnd > end) {
                    next.put(new JSONObject().put("t", target).put("s", end).put("l", oldEnd - end));
                }
            }
            next.put(clip);
            project.put("clips", next);
            project.put("bars", Math.max(project.optInt("bars", 16), (end + 15) / 16));
        }

        private void addSongClip(int lane, int start, int length) {
            try {
                String target = lane >= 0 ? songLaneTarget(lane) : "p" + Math.max(0, Math.min(pat,
                        project.optJSONArray("pats") == null ? 0 : project.optJSONArray("pats").length() - 1));
                if (target.isEmpty() || !target.startsWith("p")) { toast("Choose a pattern lane to add a pattern clip"); return; }
                JSONObject clip = new JSONObject().put("t", target).put("s", Math.max(0, start))
                        .put("l", Math.max(songSnap, length));
                placeSongClip(clip);
                songDragClip = clip;
                view.invalidate();
            } catch (JSONException e) { toast("Could not add arrangement clip: " + e.getMessage()); }
        }

        private void duplicateSongClip() {
            if (songDragClip == null) { toast("Select an arrangement clip first"); return; }
            try {
                JSONObject copy = new JSONObject(songDragClip.toString());
                copy.put("s", songDragClip.optInt("s") + songDragClip.optInt("l"));
                placeSongClip(copy); songDragClip = copy; view.invalidate();
            } catch (JSONException e) { toast("Could not duplicate clip: " + e.getMessage()); }
        }

        private void deleteSongClip() {
            if (songDragClip == null) { toast("Select an arrangement clip first"); return; }
            removeSongClip(songDragClip);
        }

        private void removeSongClip(JSONObject target) {
            if (target == null) return;
            JSONArray clips = project.optJSONArray("clips"), next = new JSONArray();
            for (int i = 0; clips != null && i < clips.length(); i++) {
                JSONObject clip = clips.optJSONObject(i);
                if (clip != null && clip != target) next.put(clip);
            }
            try { project.put("clips", next); } catch (JSONException e) { toast("Could not delete clip: " + e.getMessage()); }
            if (songDragClip == target) songDragClip = null;
            view.invalidate();
        }

        private void splitSongClip(int at) {
            if (songDragClip == null) return;
            int start = songDragClip.optInt("s"), end = start + songDragClip.optInt("l");
            if (at <= start || at >= end) { toast("Put the song cursor inside the selected clip to split it"); return; }
            try {
                songDragClip.put("l", at - start);
                JSONObject right = new JSONObject(songDragClip.toString()).put("s", at).put("l", end - at);
                projectClips().put(right); songDragClip = right; view.invalidate();
            } catch (JSONException e) { toast("Could not split clip: " + e.getMessage()); }
        }

        private void chooseSongWav() {
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("audio/wav");
            pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/wav", "audio/x-wav", "audio/vnd.wave"});
            pick.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
            startActivityForResult(pick, 6);
        }

        private String patternName(int index) {
            JSONArray names = project.optJSONArray("names");
            if (names != null && !names.optString(index).isEmpty()) return names.optString(index);
            return "Pattern " + (index + 1);
        }

        private int songBars() {
            int bars = Math.max(4, Math.min(512, project.optInt("bars", 16)));
            JSONArray clips = project.optJSONArray("clips");
            for (int i = 0; clips != null && i < clips.length(); i++) {
                JSONObject clip = clips.optJSONObject(i);
                if (clip != null) bars = Math.max(bars, Math.min(512, (clip.optInt("s") + clip.optInt("l") + 15) / 16));
            }
            return bars;
        }

        private int songLaneCount() {
            int count = project.optJSONArray("pats") == null ? 0 : project.optJSONArray("pats").length();
            JSONArray channels = project.optJSONArray("ch");
            for (int i = 0; channels != null && i < channels.length(); i++)
                if ("audio".equals(channels.optJSONObject(i).optString("type"))) count++;
            return count;
        }

        private String songLaneTarget(int lane) {
            JSONArray patterns = project.optJSONArray("pats");
            if (patterns != null && lane < patterns.length()) return "p" + lane;
            int audioIndex = lane - (patterns == null ? 0 : patterns.length());
            JSONArray channels = project.optJSONArray("ch");
            for (int i = 0; channels != null && i < channels.length(); i++) {
                JSONObject channel = channels.optJSONObject(i);
                if (!"audio".equals(channel.optString("type"))) continue;
                if (audioIndex-- == 0) return channel.optString("id");
            }
            return "";
        }

        private String songLaneName(int lane) {
            String target = songLaneTarget(lane);
            if (target.startsWith("p")) {
                try { return patternName(Integer.parseInt(target.substring(1))); }
                catch (NumberFormatException ignored) { return target; }
            }
            JSONArray channels = project.optJSONArray("ch");
            for (int i = 0; channels != null && i < channels.length(); i++) {
                JSONObject channel = channels.optJSONObject(i);
                if (channel != null && target.equals(channel.optString("id"))) return channel.optString("name", "Audio");
            }
            return "Audio";
        }

        private void drawSongPage(Canvas canvas) {
            final float top = pageTop(), left = 112, barWidth = 52 * songZoom, rowHeight = 38, rulerHeight = 25;
            String[] tools = {"Edit", "Draw", "Erase", "Split", "Hand", "− Zoom", "+ Zoom"};
            float buttonWidth = Math.max(24, Math.min(58, (s[0] - 40) / 7f));
            float gap = 4, bx = 8;
            for (int i = 0; i < tools.length; i++) {
                pageButton(canvas, tools[i], bx, top, buttonWidth,
                        i == songTool || (i == 5 && songZoom <= .46f) || (i == 6 && songZoom >= 2.99f));
                bx += buttonWidth + gap;
            }
            String snapLabel = songSnap == 16 ? "Bar" : songSnap == 8 ? "1/2" : songSnap == 4 ? "Beat" : "1/16";
            String[] actions = {"Add clip", "Duplicate", "Delete", "Loop", "Snap " + snapLabel, "Import WAV"};
            buttonWidth = Math.max(24, Math.min(58, (s[0] - 36) / 6f));
            bx = 8;
            for (int i = 0; i < actions.length; i++) {
                pageButton(canvas, actions[i], bx, top + 31, buttonWidth, i == 3 && loopEnabled);
                bx += buttonWidth + gap;
            }
            float rulerY = top + 63, lanesY = rulerY + rulerHeight;
            paint.setColor(0xff12171c);
            canvas.drawRect(0, rulerY, s[0], lanesY + Math.max(0, songLaneCount() * rowHeight - s[4]), paint);
            canvas.drawRect(0, rulerY, left, pageBottom(), paint);
            paint.setColor(0xff9aa9b8); paint.setTextSize(10);
            canvas.drawText("TRACK", 10, rulerY + 16, paint);
            int bars = songBars();
            for (int bar = 0; bar < bars; bar++) {
                float x = left + bar * barWidth - s[3];
                if (x + barWidth < left || x > s[0]) continue;
                paint.setColor(bar % 4 == 0 ? 0xff44566b : 0xff2c3948);
                canvas.drawRect(x, rulerY, x + 1, pageBottom(), paint);
                if (x >= left && x < s[0]) {
                    paint.setColor(0xff9aa9b8);
                    canvas.drawText(String.valueOf(bar + 1), x + 4, rulerY + 16, paint);
                }
            }
            JSONArray markers = project.optJSONArray("markers");
            for (int i = 0; markers != null && i < markers.length(); i++) {
                JSONObject marker = markers.optJSONObject(i);
                if (marker == null) continue;
                float x = left + marker.optInt("step") * barWidth / 16f - s[3];
                paint.setColor(0xffffb238); canvas.drawRect(x, rulerY, x + 2, pageBottom(), paint);
                if (x + 4 < s[0]) { paint.setTextSize(9); canvas.drawText(marker.optString("name", "Marker"), x + 3, rulerY - 2, paint); }
            }
            for (int lane = 0; lane < songLaneCount(); lane++) {
                float y = lanesY + lane * rowHeight - s[4];
                if (y + rowHeight < lanesY || y > pageBottom()) continue;
                paint.setColor(lane % 2 == 0 ? 0xff222c37 : 0xff1e2630);
                canvas.drawRect(0, y, s[0], y + rowHeight, paint);
                paint.setColor(0xff2c3948); canvas.drawRect(0, y + rowHeight - 1, s[0], y + rowHeight, paint);
                paint.setColor(0xffe8edf2); paint.setTextSize(10);
                String name = songLaneName(lane);
                canvas.save(); canvas.clipRect(6, y, left - 12, y + rowHeight);
                canvas.drawText(name, 8, y + 17, paint);
                canvas.restore();
                paint.setColor(0xff8a96a2); canvas.drawText(lane < (project.optJSONArray("pats") == null ? 0 : project.optJSONArray("pats").length()) ? "Pattern" : "Audio", 8, y + 31, paint);
            }
            if (loopEnabled) {
                int loopStart = Math.max(0, project.optInt("loopA", 0));
                int loopEnd = Math.max(loopStart + 1, project.optInt("loopB", 4));
                float loopX = left + loopStart * barWidth - s[3];
                float loopEndX = left + loopEnd * barWidth - s[3];
                paint.setColor(0x30ffb238);
                canvas.drawRect(loopX, rulerY, loopEndX, pageBottom(), paint);
            }
            canvas.save();
            canvas.clipRect(left, lanesY, s[0], pageBottom());
            int firstStep = Math.max(0, (int) (s[3] * 16f / barWidth) - 1);
            int lastStep = Math.min(bars * 16, (int) ((s[3] + s[0] - left) * 16f / barWidth) + 2);
            for (int step = firstStep; step <= lastStep; step++) {
                float x = left + step * barWidth / 16f - s[3];
                paint.setColor(step % 16 == 0 ? 0xff44566b : step % 4 == 0 ? 0xff303c49 : 0xff242e38);
                canvas.drawRect(x, lanesY, x + 1, pageBottom(), paint);
            }
            canvas.restore();
            JSONArray clips = project.optJSONArray("clips");
            for (int i = 0; clips != null && i < clips.length(); i++) {
                JSONObject clip = clips.optJSONObject(i);
                if (clip == null) continue;
                String target = clip.optString("t");
                int lane = -1;
                for (int j = 0; j < songLaneCount(); j++) if (target.equals(songLaneTarget(j))) { lane = j; break; }
                if (lane < 0) continue;
                float x = left + clip.optInt("s") * barWidth / 16f - s[3];
                float y = lanesY + lane * rowHeight - s[4] + 3;
                float width = Math.max(8, clip.optInt("l") * barWidth / 16f);
                if (x + width < left || x > s[0] || y + rowHeight < lanesY || y > pageBottom()) continue;
                paint.setColor(clip == songDragClip ? 0xffffb238 : lane % 2 == 0 ? 0xff62a8ff : 0xff7ad97a);
                canvas.drawRoundRect(x, y, x + width, y + rowHeight - 3, 3, 3, paint);
                paint.setColor(0xff12171c); paint.setTextSize(9);
                canvas.save(); canvas.clipRect(x + 4, y, x + width - 2, y + rowHeight - 3);
                canvas.drawText(target.startsWith("p") ? patternName(lane) : songLaneName(lane), x + 5, y + 14, paint);
                canvas.restore();
            }
            int cursor = playing && songMode ? songPosition : Math.max(0, s[7]);
            float head = left + cursor * barWidth / 16f - s[3];
            paint.setColor(0xffff6b5e); canvas.drawRect(head, rulerY, head + 2, pageBottom(), paint);
        }

        private void drawMixPage(Canvas canvas) {
            float top = pageTop() + 2, bottom = pageBottom();
            JSONArray channels = project.optJSONArray("ch");
            int count = 1 + (channels == null ? 0 : channels.length());
            float stripWidth = 112, stride = 118;
            mixScrollX = Math.max(0, Math.min(Math.max(0, count * stride + 2 - s[0]), mixScrollX));
            canvas.save();
            canvas.clipRect(0, top, s[0], bottom);
            for (int index = 0; index < count; index++) {
                boolean master = index == 0;
                JSONObject channel = master ? null : channels.optJSONObject(index - 1);
                if (!master && channel == null) continue;
                float x = 8 + index * stride - mixScrollX;
                if (x + stripWidth < 0 || x > s[0]) continue;
                int color = master ? 0xffffb238 : mixTrackColor(index - 1);
                paint.setColor(0xff12171c);
                canvas.drawRect(x, top, x + stripWidth, bottom, paint);
                paint.setColor(color);
                canvas.drawRect(x, top, x + stripWidth, top + 3, paint);
                if (!master && index - 1 == s[21]) {
                    canvas.drawRect(x, top + 3, x + 1, bottom, paint);
                    canvas.drawRect(x + stripWidth - 1, top + 3, x + stripWidth, bottom, paint);
                }
                paint.setColor(0xffe8edf2); paint.setTextSize(12);
                canvas.save();
                canvas.clipRect(x + 6, top + 5, x + stripWidth - 6, top + 24);
                canvas.drawText(master ? "Master" : channel.optString("name", "Track " + index),
                        x + 7, top + 19, paint);
                canvas.restore();
                if (master) {
                    pageButton(canvas, "BO", x + 6, top + 28, 44, gemDspEnabled[4]);
                    pageButton(canvas, "Cp", x + 58, top + 28, 48, gemDspEnabled[1]);
                } else {
                    drawMixToggle(canvas, x + 6, top + 28, "M", channel.optBoolean("mute"));
                    drawMixToggle(canvas, x + 43, top + 28, "S", channel.optBoolean("solo"));
                }
                float faderTop = top + 62, faderBottom = Math.min(bottom - 38, faderTop + 140);
                float faderHeight = Math.max(1, faderBottom - faderTop);
                float value = (float) (master ? project.optDouble("master", 1)
                        : channel.optDouble("vol", .8));
                float maximum = master ? 2 : 4;
                value = Math.max(0, Math.min(maximum, value));
                float fillTop = faderBottom - faderHeight * value / maximum;
                paint.setColor(0xff0e1318);
                canvas.drawRoundRect(x + 34, faderTop, x + 42, faderBottom, 4, 4, paint);
                paint.setColor(color);
                canvas.drawRoundRect(x + 34, fillTop, x + 42, faderBottom, 4, 4, paint);
                paint.setColor(0xff2c3948);
                canvas.drawRoundRect(x + 26, fillTop - 5, x + 50, fillTop + 5, 3, 3, paint);
                paint.setColor(0xff0e1318);
                canvas.drawRect(x + 84, faderTop, x + 90, faderBottom, paint);
                paint.setColor(0xff7ad97a);
                canvas.drawRect(x + 84, fillTop, x + 90, faderBottom, paint);
                paint.setColor(0xff8b9bab); paint.setTextSize(10);
                canvas.drawText("Vol", x + 8, faderTop + 8, paint);
                canvas.drawText(String.format(java.util.Locale.US, "%.0f%%",
                        value * 100), x + 54, faderTop + 8, paint);
                if (!master) {
                    float controlsTop = top + 220;
                    drawMixSlider(canvas, x + 4, controlsTop, "Pan amount",
                            (float) channel.optDouble("panAmt", 100), 0, 100, color);
                    drawMixSlider(canvas, x + 4, controlsTop + 28, "L / R",
                            (float) channel.optDouble("pan", 0), -1, 1, color);
                    drawMixSlider(canvas, x + 4, controlsTop + 56, "Cut",
                            (float) channel.optDouble("cut", 1), 0, 1, color);
                }
                if (!master && channel.optBoolean("solo")) {
                    paint.setColor(0xffffb238);
                    canvas.drawRect(x + 2, top + 3, x + 4, bottom, paint);
                }
            }
            canvas.restore();
        }

        private void drawMixSlider(Canvas canvas, float x, float y, String label,
                                   float value, float minimum, float maximum, int color) {
            float normalized = Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
            paint.setColor(0xff8b9bab); paint.setTextSize(9);
            String shown = label.equals("Pan amount") ? String.format(java.util.Locale.US,
                    "%.0f%%", value) : label.equals("L / R") ? String.format(java.util.Locale.US,
                    "%s %.0f%%", value < 0 ? "L" : "R", Math.abs(value) * 100)
                    : String.format(java.util.Locale.US, "%.0f%%", value * 100);
            canvas.drawText(label + " · " + shown, x + 4, y + 9, paint);
            float left = x + 4, right = x + 104, railY = y + 17;
            paint.setColor(0xff0e1318);
            canvas.drawRoundRect(left, railY - 2, right, railY + 2, 2, 2, paint);
            paint.setColor(color);
            float knob = left + (right - left) * normalized;
            canvas.drawRoundRect(left, railY - 1, knob, railY + 1, 1, 1, paint);
            canvas.drawCircle(knob, railY, 4, paint);
        }

        private void drawMixToggle(Canvas canvas, float x, float y, String label, boolean on) {
            paint.setColor(on ? 0xffffb238 : 0xff2c3948);
            canvas.drawRoundRect(x, y, x + 30, y + 22, 3, 3, paint);
            paint.setColor(on ? 0xff12171c : 0xffe8edf2);
            paint.setTextSize(10); canvas.drawText(label, x + 11, y + 15, paint);
        }

        private int mixTrackColor(int track) {
            return new int[]{0xffff6b5e, 0xffffb238, 0xffe9e05a, 0xff7ad97a,
                    0xff4fd1c5, 0xff62a8ff, 0xffb48cff, 0xffff7ec0}[Math.floorMod(track, 8)];
        }

        private void drawBrowserPage(Canvas canvas) {
            float top = pageTop(), bottom = pageBottom();
            String[] filters = {"All", "Samples", "Instr", "Favs", "Recent", "Search"};
            float filterWidth = Math.max(28, (s[0] - 28) / 6f);
            float x = 8;
            for (int i = 0; i < filters.length; i++) {
                pageButton(canvas, filters[i], x, top, filterWidth, i < 5 && browserFilter == i);
                x += filterWidth + 4;
            }
            float actionWidth = Math.max(56, (s[0] - 20) / 2f);
            pageButton(canvas, "Import WAV", 8, top + 30, actionWidth, false);
            pageButton(canvas, "+ Instrument", 12 + actionWidth, top + 30, actionWidth, false);
            float y = top + 62 - s[4];
            for (String name : visibleBrowserSamples()) {
                if (y + 34 < top + 60) { y += 35; continue; }
                if (y > bottom) break;
                paint.setColor(0xff1e2630); canvas.drawRoundRect(8, y, s[0] - 8, y + 32, 3, 3, paint);
                paint.setColor(0xffe8edf2); paint.setTextSize(10);
                canvas.save(); canvas.clipRect(14, y, s[0] - 132, y + 32);
                canvas.drawText(name, 14, y + 20, paint); canvas.restore();
                pageButton(canvas, browserFavorites.contains(name) ? "★" : "☆", s[0] - 124, y + 3, 28, false);
                pageButton(canvas, "Prev", s[0] - 88, y + 3, 36, false);
                pageButton(canvas, "Add", s[0] - 48, y + 3, 40, false);
                y += 35;
            }
            String[] instruments = visibleBrowserInstruments();
            if (instruments.length > 0) {
                if (y + 34 >= top + 60 && y < bottom) {
                    paint.setColor(0xff9aa9b8); paint.setTextSize(10);
                    canvas.drawText("Built-in instruments", 10, y + 14, paint);
                    y += 19;
                    float bw = Math.max(56, (s[0] - 24) / 2f);
                    for (int i = 0; i < instruments.length; i++)
                        pageButton(canvas, instruments[i], 8 + (i % 2) * (bw + 4),
                                y + (i / 2) * 30, bw, false);
                }
            }
        }

        private boolean nativePianoRollVisible() {
            JSONArray kinds = project.optJSONArray("pk");
            JSONArray channels = project.optJSONArray("ch");
            return s[11] == 1 && kinds != null && "k".equals(kinds.optString(pat, "d"))
                    && channels != null && s[10] >= 0 && s[10] < channels.length();
        }

        private int pianoRollPitchAt(float y) {
            int row = (int) Math.floor((y - rollGridTop + rollScrollY) / rollRowHeight);
            return 108 - row;
        }

        private int pianoRollStepAt(float x) {
            return (int) Math.floor((x - rollLeft - 56 + rollScrollX) / rollStepWidth);
        }

        private JSONArray pianoRollNotes(int track) {
            JSONObject pattern = project.optJSONArray("pats").optJSONObject(pat);
            return pattern == null ? null : pattern.optJSONArray(String.valueOf(track));
        }

        private JSONArray pianoRollNoteAt(int step, int pitch) {
            JSONArray notes = pianoRollNotes(s[10]);
            for (int i = notes == null ? -1 : notes.length() - 1; i >= 0; i--) {
                JSONArray note = notes.optJSONArray(i);
                if (note != null && note.optInt(1, -1) == pitch
                        && step >= note.optInt(0, -1)
                        && step < note.optInt(0, -1) + Math.max(1, note.optInt(2, 1)))
                    return note;
            }
            return null;
        }

        private float rollStepWidth() { return Math.max(11f, 28f * rollZoom); }
        private float rollRowHeight() { return Math.max(10f, 14f * (.75f + .25f * rollZoom)); }

        private String[] pianoRollTools() {
            return new String[]{"Draw", "Drag", "Erase", "Select", "+", "−",
                    "Oct−", "Oct+", "Copy", "Cut", "Paste", "Track", "Scale",
                    "Key", "Root", "MIDI"};
        }

        private float[] pianoRollToolWidths() {
            return new float[]{40, 40, 44, 48, 28, 28, 38, 38, 36, 32, 40, 40, 42, 34, 38, 36};
        }

        private float pianoRollToolbarWidth() {
            float width = 0;
            for (float item : pianoRollToolWidths()) width += item + 3;
            return width;
        }

        private float pianoRollToolbarScale() {
            float[] widths = pianoRollToolWidths();
            return Math.min(1f, Math.max(.55f, (s[0] - 12 - widths.length * 3f)
                    / (pianoRollToolbarWidth() - widths.length * 3f)));
        }

        private float pianoRollToolbarContentWidth(float shrink) {
            int count = pianoRollToolWidths().length;
            return (pianoRollToolbarWidth() - count * 3f) * shrink + count * 3f;
        }

        private int[] pianoRollScale(String name) {
            switch (name) {
                case "Major": return new int[]{0, 2, 4, 5, 7, 9, 11};
                case "Minor": return new int[]{0, 2, 3, 5, 7, 8, 10};
                case "Dorian": return new int[]{0, 2, 3, 5, 7, 9, 10};
                case "Mixolydian": return new int[]{0, 2, 4, 5, 7, 9, 10};
                case "Harm minor": return new int[]{0, 2, 3, 5, 7, 8, 11};
                case "Pent major": return new int[]{0, 2, 4, 7, 9};
                case "Pent minor": return new int[]{0, 3, 5, 7, 10};
                case "Blues": return new int[]{0, 3, 5, 6, 7, 10};
                default: return null;
            }
        }

        private boolean containsScale(int[] scale, int pitchClass) {
            for (int pitch : scale) if (pitch == pitchClass) return true;
            return false;
        }

        private void drawPianoRollToolbar(Canvas canvas) {
            float y = rollTop + 3;
            String[] tools = pianoRollTools();
            float[] widths = pianoRollToolWidths();
            float shrink = pianoRollToolbarScale();
            rollToolbarScroll = Math.max(0, Math.min(
                    Math.max(0, pianoRollToolbarContentWidth(shrink) - s[0] + 10), rollToolbarScroll));
            float x = 5 - rollToolbarScroll;
            canvas.save();
            canvas.clipRect(4, y, s[0] - 4, y + 24);
            for (int i = 0; i < tools.length; i++) {
                float width = widths[i] * shrink;
                paint.setColor(i < 4 && i == rollTool ? 0xffffb238 : 0xff2c3948);
                canvas.drawRoundRect(x, y, x + width, y + 24, 3, 3, paint);
                paint.setColor(i < 4 && i == rollTool ? 0xff12171c : 0xffe8edf2);
                paint.setTextSize(10);
                canvas.drawText(tools[i], x + (width - paint.measureText(tools[i])) / 2,
                        y + 16, paint);
                x += width + 3;
            }
            canvas.restore();
        }

        private void drawPianoRoll(Canvas canvas) {
            if (!nativePianoRollVisible()) return;
            float top = 68 + (s[12] != 0 ? 58 : 24);
            float bottom = s[1] - (s[13] != 0 ? 66 : 24);
            rollTop = top;
            rollBottom = bottom;
            rollStepWidth = rollStepWidth();
            rollRowHeight = rollRowHeight();
            rollLeft = 56;
            float gridTop = top + 60;
            float velocityHeight = 42;
            float maxRollHeight = Math.max(1, bottom - gridTop - velocityHeight - 8);
            float gridHeight = Math.max(Math.min(110, maxRollHeight),
                    Math.min(s[1] * .30f, maxRollHeight));
            rollGridHeight = gridHeight;
            float visibleWidth = Math.max(1, s[0] - rollLeft - 56 - 4);
            int length = Math.max(1, Math.min(512, s[6]));
            float fullWidth = length * rollStepWidth;
            float fullHeight = 97 * rollRowHeight;
            int[] scale = pianoRollScale(project.optString("st", "Off"));
            int scaleRoot = Math.floorMod(project.optInt("sr", 0), 12);
            rollGridTop = gridTop + 18;
            rollScrollX = Math.max(0, Math.min(Math.max(0, fullWidth - visibleWidth), rollScrollX));
            rollScrollY = Math.max(0, Math.min(Math.max(0, fullHeight - gridHeight), rollScrollY));

            paint.setColor(s[16] != 0 ? 0xff000000 : 0xff1a2129);
            canvas.drawRect(0, top, s[0], bottom, paint);
            drawPianoRollToolbar(canvas);

            float rulerBottom = rollGridTop;
            paint.setColor(0xff171e26);
            canvas.drawRect(0, gridTop, s[0], rulerBottom, paint);
            canvas.save();
            canvas.clipRect(rollLeft, gridTop, s[0], rulerBottom);
            for (int step = 0; step <= length; step++) {
                float x = rollLeft + step * rollStepWidth - rollScrollX;
                paint.setColor(step % 16 == 0 ? 0xff63778d : 0xff344252);
                canvas.drawRect(x, gridTop, x + 1, rulerBottom, paint);
                if (step < length && step % 16 == 0) {
                    paint.setColor(0xff9aabba);
                    paint.setTextSize(9);
                    canvas.drawText("Bar " + (step / 16 + 1), x + 4, gridTop + 11, paint);
                }
            }
            canvas.restore();

            paint.setColor(0xff0e1318);
            canvas.drawRoundRect(4, rollGridTop, 50, rollGridTop + gridHeight, 6, 6, paint);
            paint.setColor(0xff1d2630);
            canvas.drawRoundRect(rollLeft, rollGridTop, s[0] - 4,
                    rollGridTop + gridHeight, 4, 4, paint);
            canvas.save();
            canvas.clipRect(rollLeft, rollGridTop, s[0] - 4, rollGridTop + gridHeight);
            paint.setColor(0xff12171c);
            canvas.drawRect(rollLeft, rollGridTop, rollLeft + 56,
                    rollGridTop + gridHeight, paint);
            JSONArray channels = project.optJSONArray("ch");
            for (int row = 0; row < 97; row++) {
                int pitch = 108 - row;
                float y = rollGridTop + row * rollRowHeight - rollScrollY;
                if (y + rollRowHeight < rollGridTop || y > rollGridTop + gridHeight) continue;
                int semitone = Math.floorMod(pitch, 12);
                boolean black = semitone == 1 || semitone == 3 || semitone == 6
                        || semitone == 8 || semitone == 10;
                paint.setColor(black ? 0xff222222 : 0xffe8edf2);
                canvas.drawRect(rollLeft, y, rollLeft + (black ? 42 : 55),
                        y + rollRowHeight - 1, paint);
                paint.setColor(black ? 0xff454545 : 0xff9aa7b4);
                canvas.drawRect(rollLeft, y + rollRowHeight - 1,
                        rollLeft + (black ? 42 : 55), y + rollRowHeight, paint);
                boolean inScale = scale == null || containsScale(scale,
                        Math.floorMod(pitch - scaleRoot, 12));
                paint.setColor(scale == null ? (black ? 0xff141a21 : 0xff0e1318)
                        : !inScale ? 0xff0a0d11 : Math.floorMod(pitch - scaleRoot, 12) == 0
                        ? 0xff2a3d30 : 0xff17261f);
                canvas.drawRect(rollLeft + 56, y, s[0] - 4, y + rollRowHeight, paint);
                paint.setColor(semitone == 0 ? 0xff3a4858 : 0xff1b242d);
                canvas.drawRect(rollLeft + 56, y + rollRowHeight - 1,
                        s[0] - 4, y + rollRowHeight, paint);
                if (semitone == 0) {
                    paint.setColor(black ? 0xffe8edf2 : 0xff123044);
                    paint.setTextSize(9);
                    canvas.drawText("C" + (pitch / 12 - 1), rollLeft + 4,
                            y + rollRowHeight - 3, paint);
                }
            }
            for (int step = 0; step < length; step++) {
                float x = rollLeft + 56 + step * rollStepWidth - rollScrollX;
                paint.setColor(step % 16 == 0 ? 0x44ffffff
                        : step % 4 == 0 ? 0x22ffffff : 0x0dffffff);
                canvas.drawRect(x, rollGridTop, x + 1, rollGridTop + gridHeight, paint);
            }
            if (channels != null) {
                for (int track = 0; track < channels.length(); track++) {
                    if (track == s[10]) continue;
                    JSONObject channel = channels.optJSONObject(track);
                    if (channel == null || wave(channel) == 0) continue;
                    drawPianoRollNotes(canvas, pianoRollNotes(track), track,
                            rollLeft + 56, rollGridTop, gridHeight, length, false);
                }
            }
            drawPianoRollNotes(canvas, pianoRollNotes(s[10]), s[10],
                    rollLeft + 56, rollGridTop, gridHeight, length, true);
            if (rollDragMode == 4 && rollSelectBox) {
                paint.setColor(0x33ff6b5e);
                canvas.drawRect(Math.min(rollDownX, rollLastX), Math.min(rollDownY, rollLastY),
                        Math.max(rollDownX, rollLastX), Math.max(rollDownY, rollLastY), paint);
                paint.setColor(0xffff6b5e);
                paint.setStyle(Paint.Style.STROKE);
                canvas.drawRect(Math.min(rollDownX, rollLastX), Math.min(rollDownY, rollLastY),
                        Math.max(rollDownX, rollLastX), Math.max(rollDownY, rollLastY), paint);
                paint.setStyle(Paint.Style.FILL);
            }
            int cursor = Math.max(0, s[7]);
            if (playing && cursor < length) {
                float x = rollLeft + 56 + cursor * rollStepWidth - rollScrollX;
                paint.setColor(0xffffffff);
                canvas.drawRect(x, rollGridTop, x + 2, rollGridTop + gridHeight, paint);
            }
            canvas.restore();

            float thumbHeight = Math.max(30, gridHeight * gridHeight / fullHeight);
            float thumbY = rollGridTop + (gridHeight - thumbHeight)
                    * (fullHeight <= gridHeight ? 0 : rollScrollY / (fullHeight - gridHeight));
            paint.setColor(0xff5d7288);
            canvas.drawRoundRect(8, thumbY, 46, thumbY + thumbHeight, 5, 5, paint);

            float velocityY = rollGridTop + rollGridHeight + 5;
            float velocityBottom = Math.min(bottom - 2, velocityY + velocityHeight);
            paint.setColor(s[16] != 0 ? 0xff000000 : 0xff12171c);
            canvas.drawRect(4, velocityY, s[0] - 4, velocityBottom, paint);
            paint.setColor(0xff8b9bab);
            paint.setTextSize(10);
            canvas.drawText("Vel", 8, velocityY + 13, paint);
            JSONArray notes = pianoRollNotes(s[10]);
            float[] velocity = new float[length];
            for (int i = 0; notes != null && i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                int step = note == null ? -1 : note.optInt(0, -1);
                if (step >= 0 && step < length)
                    velocity[step] = Math.max(velocity[step], (float) note.optDouble(3, .9));
            }
            canvas.save();
            canvas.clipRect(rollLeft + 56, velocityY, s[0] - 4, velocityBottom);
            for (int step = 0; step < length; step++) {
                float x = rollLeft + 56 + step * rollStepWidth - rollScrollX;
                if (x + rollStepWidth < rollLeft + 56 || x > s[0] - 4) continue;
                float value = velocity[step];
                paint.setColor(0xff0e1318);
                canvas.drawRect(x, velocityY + 19, x + Math.max(2, rollStepWidth - 2),
                        velocityBottom - 2, paint);
                if (value > 0) {
                    paint.setColor(0xffffb238);
                    canvas.drawRect(x + 1, velocityBottom - 2
                                    - (velocityBottom - velocityY - 22) * value,
                            x + Math.max(2, rollStepWidth - 2), velocityBottom - 2, paint);
                }
            }
            canvas.restore();
        }

        private void drawPianoRollNotes(Canvas canvas, JSONArray notes, int track, float left,
                                         float top, float height, int length, boolean current) {
            if (notes == null) return;
            int color = new int[]{0xffff6b5e, 0xffffb238, 0xffe9e05a, 0xff7ad97a,
                    0xff4fd1c5, 0xff62a8ff, 0xffb48cff, 0xffff7ec0}[Math.floorMod(track, 8)];
            for (int i = 0; i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                if (note == null) continue;
                int step = note.optInt(0, -1), pitch = note.optInt(1, -1);
                int noteLength = Math.max(1, note.optInt(2, 1));
                if (step < 0 || step >= length || pitch < 12 || pitch > 108) continue;
                float x = left + step * rollStepWidth - rollScrollX;
                float y = top + (108 - pitch) * rollRowHeight - rollScrollY;
                if (x + noteLength * rollStepWidth < left || x > s[0] - 4
                        || y + rollRowHeight < top || y > top + height) continue;
                paint.setColor(current && rollSelection.contains(note) ? 0xffff3b30 : color);
                paint.setAlpha(current ? Math.max(96, Math.min(255,
                        (int) (128 + 127 * note.optDouble(3, .9)))) : 52);
                canvas.drawRoundRect(x, y, x + Math.max(4, noteLength * rollStepWidth - 1),
                        y + rollRowHeight - 1, 3, 3, paint);
                if (current) {
                    paint.setColor(0x66000000);
                    canvas.drawRect(Math.max(x, x + noteLength * rollStepWidth - 14),
                            y, x + noteLength * rollStepWidth, y + rollRowHeight - 1, paint);
                    if (rollSelection.contains(note)) {
                        paint.setColor(0xffffeeee);
                        canvas.drawRect(x, y, x + 1, y + rollRowHeight - 1, paint);
                    }
                }
                paint.setAlpha(255);
            }
        }

        private JSONArray ensurePianoRollNotes() throws JSONException {
            JSONObject pattern = project.getJSONArray("pats").optJSONObject(pat);
            if (pattern == null) {
                pattern = new JSONObject();
                project.getJSONArray("pats").put(pat, pattern);
            }
            JSONArray notes = pattern.optJSONArray(String.valueOf(s[10]));
            if (notes == null) {
                notes = new JSONArray();
                pattern.put(String.valueOf(s[10]), notes);
            }
            return notes;
        }

        private void pianoRollCheckpoint() {
            if (rollCheckpointed) return;
            checkpoint();
            rollCheckpointed = true;
        }

        private void erasePianoRollAt(int step, int pitch) {
            JSONArray notes = pianoRollNotes(s[10]);
            if (notes == null) return;
            boolean changed = false;
            JSONArray next = new JSONArray();
            for (int i = 0; i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                boolean hit = note != null && note.optInt(1, -1) == pitch
                        && step >= note.optInt(0, -1)
                        && step < note.optInt(0, -1) + Math.max(1, note.optInt(2, 1));
                if (hit) {
                    if (!changed) pianoRollCheckpoint();
                    rollSelection.remove(note);
                    changed = true;
                } else if (note != null) next.put(note);
            }
            if (!changed) return;
            try {
                project.getJSONArray("pats").getJSONObject(pat).put(String.valueOf(s[10]), next);
                sync();
                invalidate();
            } catch (JSONException e) {
                toast("Could not erase piano-roll note: " + e.getMessage());
            }
        }

        private void setPianoRollVelocity(float x, float y) {
            int step = pianoRollStepAt(x);
            if (step < 0 || step >= s[6]) return;
            JSONArray notes = pianoRollNotes(s[10]);
            float value = Math.max(0, Math.min(1,
                    1 - (y - (rollGridTop + rollGridHeight + 5)) / 42f));
            boolean changed = false;
            for (int i = 0; notes != null && i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                if (note != null && note.optInt(0, -1) == step) {
                    if (!changed) pianoRollCheckpoint();
                    try { note.put(3, value); changed = true; }
                    catch (JSONException e) { toast("Could not set note velocity: " + e.getMessage()); return; }
                }
            }
            if (!changed) {
                try {
                    pianoRollCheckpoint();
                    JSONObject channel = project.getJSONArray("ch").getJSONObject(s[10]);
                    ensurePianoRollNotes().put(new JSONArray().put(step)
                            .put(channel.optInt("base", 60)).put(1).put(value));
                    changed = true;
                } catch (JSONException e) {
                    toast("Could not add velocity note: " + e.getMessage());
                }
            }
            if (changed) { sync(); invalidate(); }
        }

        private void copyPianoRollNotes(boolean cut) {
            JSONArray notes = pianoRollNotes(s[10]);
            if (cut && rollSelection.isEmpty()) {
                toast("Select notes to cut");
                return;
            }
            ArrayList<JSONArray> targets = new ArrayList<>();
            for (int i = 0; notes != null && i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                if (note != null && (rollSelection.isEmpty() || rollSelection.contains(note)))
                    targets.add(note);
            }
            if (targets.isEmpty()) {
                toast(cut ? "Select notes to cut" : "There are no notes to copy");
                return;
            }
            rollClipboard.clear();
            rollClipboardStart = Integer.MAX_VALUE;
            for (JSONArray note : targets)
                rollClipboardStart = Math.min(rollClipboardStart, note.optInt(0, 0));
            for (JSONArray note : targets)
                rollClipboard.add(new float[]{note.optInt(0) - rollClipboardStart,
                        note.optInt(1), Math.max(1, note.optInt(2, 1)),
                        (float) note.optDouble(3, .9)});
            if (!cut) {
                toast("Notes copied");
                return;
            }
            try {
                pianoRollCheckpoint();
                JSONArray remaining = new JSONArray();
                for (int i = 0; i < notes.length(); i++) {
                    JSONArray note = notes.optJSONArray(i);
                    if (note != null && !rollSelection.contains(note)) remaining.put(note);
                }
                project.getJSONArray("pats").getJSONObject(pat)
                        .put(String.valueOf(s[10]), remaining);
                rollSelection.clear();
                sync();
                invalidate();
                toast("Notes cut");
            } catch (JSONException e) {
                toast("Could not cut piano-roll notes: " + e.getMessage());
            }
        }

        private void choosePianoRollTrack() {
            JSONArray channels = project.optJSONArray("ch");
            ArrayList<Integer> tracks = new ArrayList<>();
            ArrayList<String> names = new ArrayList<>();
            for (int i = 0; channels != null && i < channels.length(); i++) {
                JSONObject channel = channels.optJSONObject(i);
                if (channel != null && wave(channel) != 0) {
                    tracks.add(i);
                    names.add(channel.optString("name", "Track " + (i + 1)));
                }
            }
            if (tracks.isEmpty()) { toast("Add an instrument track from Browser first"); return; }
            String[] options = names.toArray(new String[0]);
            new AlertDialog.Builder(Main.this).setTitle("Piano Roll track").setItems(options, (d, which) -> {
                s[10] = tracks.get(which);
                s[21] = s[10];
                rollSelection.clear();
                scrollPianoRollToKeyboardOctave();
                sync();
                invalidate();
            }).show();
        }

        private void scrollPianoRollToKeyboardOctave() {
            JSONObject channel = project.optJSONArray("ch").optJSONObject(s[10]);
            int pitch = (channel == null ? 60 : channel.optInt("base", 60))
                    + 12 * keyboardOctave + 12 + project.optInt("kt", 0);
            float center = (108 - Math.max(12, Math.min(108, pitch))) * rollRowHeight;
            rollScrollY = Math.max(0, center - rollGridHeight / 2);
        }

        private void choosePianoRollScale() {
            String[] scales = {"Off", "Major", "Minor", "Dorian", "Mixolydian",
                    "Harm minor", "Pent major", "Pent minor", "Blues"};
            new AlertDialog.Builder(Main.this).setTitle("Piano Roll scale")
                    .setSingleChoiceItems(scales, Math.max(0, Arrays.asList(scales)
                            .indexOf(project.optString("st", "Off"))), (dialog, which) -> {
                        try {
                            checkpoint();
                            project.put("st", scales[which]);
                            dialog.dismiss();
                            invalidate();
                        } catch (JSONException e) {
                            toast("Could not save Piano Roll scale: " + e.getMessage());
                        }
                    }).setNegativeButton("Cancel", null).show();
        }

        private void choosePianoRollKey() {
            String[] keys = {"C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"};
            int current = Math.floorMod(project.optInt("kt", 0), keys.length);
            new AlertDialog.Builder(Main.this).setTitle("Keyboard pitch")
                    .setSingleChoiceItems(keys, current, (dialog, which) -> {
                        try {
                            checkpoint();
                            project.put("kt", which);
                            dialog.dismiss();
                            scrollPianoRollToKeyboardOctave();
                            invalidate();
                        } catch (JSONException e) {
                            toast("Could not save keyboard pitch: " + e.getMessage());
                        }
                    }).setNegativeButton("Cancel", null).show();
        }

        private void choosePianoRollRoot() {
            String[] keys = {"C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"};
            int current = Math.floorMod(project.optInt("sr", 0), keys.length);
            new AlertDialog.Builder(Main.this).setTitle("Scale root")
                    .setSingleChoiceItems(keys, current, (dialog, which) -> {
                        try {
                            checkpoint();
                            project.put("sr", which);
                            dialog.dismiss();
                            invalidate();
                        } catch (JSONException e) {
                            toast("Could not save scale root: " + e.getMessage());
                        }
                    }).setNegativeButton("Cancel", null).show();
        }

        private void pastePianoRollNotes() {
            if (rollClipboard.isEmpty()) { toast("Copy notes before pasting"); return; }
            JSONArray notes = pianoRollNotes(s[10]);
            int start = rollClipboardStart;
            if (!rollSelection.isEmpty()) {
                start = 0;
                for (JSONArray note : rollSelection)
                    start = Math.max(start, note.optInt(0) + Math.max(1, note.optInt(2, 1)));
            }
            Set<String> occupied = new HashSet<>();
            for (int i = 0; notes != null && i < notes.length(); i++) {
                JSONArray note = notes.optJSONArray(i);
                if (note != null) occupied.add(note.optInt(0) + ":" + note.optInt(1));
            }
            ArrayList<JSONArray> added = new ArrayList<>();
            for (float[] source : rollClipboard) {
                int step = start + (int) source[0], pitch = (int) source[1];
                if (step < 0 || step >= 512 || pitch < 0 || pitch > 127
                        || occupied.contains(step + ":" + pitch)) continue;
                added.add(new JSONArray().put(step).put(pitch)
                        .put(Math.max(1, (int) source[2])).put(source[3]));
            }
            if (added.isEmpty()) {
                toast("No room to paste those notes");
                return;
            }
            try {
                pianoRollCheckpoint();
                notes = ensurePianoRollNotes();
                rollSelection.clear();
                int end = 0;
                for (JSONArray note : added) {
                    notes.put(note);
                    rollSelection.add(note);
                    end = Math.max(end, note.optInt(0) + note.optInt(2, 1));
                }
                JSONArray lengths = project.optJSONArray("lens");
                if (lengths == null) {
                    lengths = new JSONArray();
                    project.put("lens", lengths);
                }
                while (lengths.length() < project.getJSONArray("pats").length())
                    lengths.put(16);
                if (end > s[6]) lengths.put(pat, Math.min(512, ((end + 3) / 4) * 4));
                sync();
                invalidate();
                toast("Notes pasted");
            } catch (JSONException e) {
                toast("Could not paste piano-roll notes: " + e.getMessage());
            }
        }

        private boolean onPianoRollTouch(MotionEvent event, float x, float y) {
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                rollDownX = rollLastX = x;
                rollDownY = rollLastY = y;
                rollCheckpointed = false;
                rollToolbarMoved = false;
                rollDragNote = null;
                rollDragMode = 0;
                if (y < rollTop + 29) {
                    float cursor = 5 - rollToolbarScroll;
                    float[] widths = pianoRollToolWidths();
                    float shrink = pianoRollToolbarScale();
                    for (int i = 0; i < widths.length; i++) {
                        float width = widths[i] * shrink;
                        if (x >= cursor && x < cursor + width) {
                            rollDragMode = 8 + i;
                            rollToolbarItem = i;
                            return true;
                        }
                        cursor += width + 3;
                    }
                    rollDragMode = 24;
                    return true;
                }
                float gridBottom = rollGridTop + rollGridHeight;
                if (y >= rollGridTop && y < gridBottom) {
                    if (x < rollLeft - 4) {
                        float max = Math.max(0, 97 * rollRowHeight - (gridBottom - rollGridTop));
                        rollScrollY = max * Math.max(0, Math.min(1,
                                (y - rollGridTop) / Math.max(1, gridBottom - rollGridTop)));
                        rollDragMode = 5;
                        invalidate();
                        return true;
                    }
                    if (x < rollLeft + 56) {
                        rollDragMode = 7;
                        return true;
                    }
                    int step = pianoRollStepAt(x);
                    int pitch = pianoRollPitchAt(y);
                    if (step < 0 || step >= s[6] || pitch < 12 || pitch > 108) return true;
                    if (rollTool == 2) {
                        erasePianoRollAt(step, pitch);
                        rollDragMode = 6;
                        return true;
                    }
                    rollDragNote = pianoRollNoteAt(step, pitch);
                    if (rollTool == 3) {
                        if (rollDragNote != null) {
                            if (!rollSelection.add(rollDragNote)) rollSelection.remove(rollDragNote);
                        } else {
                            rollSelection.clear();
                            rollSelectBox = true;
                            rollDragMode = 4;
                        }
                        invalidate();
                        return true;
                    }
                    if (rollDragNote == null) {
                        if (rollTool != 0) { rollDragMode = 5; return true; }
                        try {
                            pianoRollCheckpoint();
                            rollDragNote = new JSONArray().put(step).put(pitch).put(1).put(.9);
                            ensurePianoRollNotes().put(rollDragNote);
                            rollSelection.clear();
                            rollSelection.add(rollDragNote);
                            rollDragGroup.clear();
                            rollDragGroup.add(rollDragNote);
                            rollOriginalGroup.clear();
                            rollOriginalGroup.put(rollDragNote, new int[]{step, pitch, 1});
                            rollDragMode = 3;
                            rollDragStep = step;
                            rollDragPitch = pitch;
                            rollDragLength = 1;
                        } catch (JSONException e) {
                            toast("Could not draw piano-roll note: " + e.getMessage());
                        }
                    } else {
                        pianoRollCheckpoint();
                        rollDragStep = rollDragNote.optInt(0);
                        rollDragPitch = rollDragNote.optInt(1);
                        rollDragLength = Math.max(1, rollDragNote.optInt(2, 1));
                        float noteEnd = rollLeft + 56
                                + (rollDragStep + rollDragLength) * rollStepWidth - rollScrollX;
                        rollDragMode = x >= noteEnd - 14 ? 2 : 1;
                        if (!rollSelection.contains(rollDragNote)) {
                            rollSelection.clear();
                            rollSelection.add(rollDragNote);
                        }
                        rollDragGroup.clear();
                        rollOriginalGroup.clear();
                        rollDragGroup.addAll(rollSelection);
                        for (JSONArray selected : rollDragGroup)
                            rollOriginalGroup.put(selected, new int[]{selected.optInt(0),
                                    selected.optInt(1), Math.max(1, selected.optInt(2, 1))});
                    }
                    return true;
                }
                if (y >= gridBottom + 3) {
                    setPianoRollVelocity(x, y);
                    rollDragMode = 9;
                    return true;
                }
                rollDragMode = 5;
                return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                float dx = x - rollLastX, dy = y - rollLastY;
                if (rollDragMode >= 8 && rollDragMode <= 23) {
                    if (Math.abs(x - rollDownX) > 8) rollToolbarMoved = true;
                    if (rollToolbarMoved) {
                        float shrink = pianoRollToolbarScale();
                        rollToolbarScroll = Math.max(0, Math.min(
                                Math.max(0, pianoRollToolbarContentWidth(shrink) - s[0] + 10),
                                rollToolbarScroll - dx));
                    }
                } else if (rollDragMode == 24) {
                    float shrink = pianoRollToolbarScale();
                    rollToolbarScroll = Math.max(0, Math.min(
                            Math.max(0, pianoRollToolbarContentWidth(shrink) - s[0] + 10),
                            rollToolbarScroll - dx));
                    rollToolbarMoved = true;
                } else if (rollDragMode == 5) {
                    float fullWidth = s[6] * rollStepWidth;
                    float fullHeight = 97 * rollRowHeight;
                    float visibleWidth = Math.max(1, s[0] - rollLeft - 56 - 4);
                    float visibleHeight = Math.max(1, rollBottom - rollGridTop - 50);
                    rollScrollX = Math.max(0, Math.min(Math.max(0, fullWidth - visibleWidth),
                            rollScrollX - dx));
                    rollScrollY = Math.max(0, Math.min(Math.max(0, fullHeight - visibleHeight),
                            rollScrollY - dy));
                } else if (rollDragMode == 6) {
                    erasePianoRollAt(pianoRollStepAt(x), pianoRollPitchAt(y));
                } else if (rollDragMode == 3 || rollDragMode == 2) {
                    int delta = pianoRollStepAt(x) - pianoRollStepAt(rollDownX);
                    for (JSONArray note : rollDragGroup) {
                        int[] original = rollOriginalGroup.get(note);
                        if (original == null) continue;
                        int maxLength = Math.max(1, s[6] - original[0]);
                        int length = Math.max(1, Math.min(maxLength, original[2] + delta));
                        try { note.put(2, length); }
                        catch (JSONException e) { toast("Could not resize note: " + e.getMessage()); }
                    }
                } else if (rollDragMode == 1 && rollDragNote != null) {
                    int stepDelta = pianoRollStepAt(x) - pianoRollStepAt(rollDownX);
                    int pitchDelta = pianoRollPitchAt(y) - pianoRollPitchAt(rollDownY);
                    int minStep = Integer.MIN_VALUE, maxEnd = 0;
                    int minPitch = Integer.MIN_VALUE, maxPitch = Integer.MAX_VALUE;
                    for (int[] original : rollOriginalGroup.values()) {
                        minStep = Math.max(minStep, -original[0]);
                        maxEnd = Math.max(maxEnd, original[0] + original[2]);
                        minPitch = Math.max(minPitch, 12 - original[1]);
                        maxPitch = Math.min(maxPitch, 108 - original[1]);
                    }
                    stepDelta = Math.max(minStep, Math.min(s[6] - maxEnd, stepDelta));
                    pitchDelta = Math.max(minPitch, Math.min(maxPitch, pitchDelta));
                    for (JSONArray note : rollDragGroup) {
                        int[] original = rollOriginalGroup.get(note);
                        if (original == null) continue;
                        try { note.put(0, original[0] + stepDelta).put(1, original[1] + pitchDelta); }
                        catch (JSONException e) { toast("Could not move note: " + e.getMessage()); }
                    }
                } else if (rollDragMode == 4) {
                    rollSelectBox = true;
                } else if (rollDragMode == 9) {
                    setPianoRollVelocity(x, y);
                }
                rollLastX = x;
                rollLastY = y;
                invalidate();
                return true;
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                rollLastX = x;
                rollLastY = y;
                if (action == MotionEvent.ACTION_UP && rollDragMode >= 8
                        && rollDragMode <= 23 && !rollToolbarMoved) {
                    int item = rollToolbarItem;
                    if (item < 4) rollTool = item;
                    else if (item == 4) rollZoom = Math.min(3f, rollZoom * 1.25f);
                    else if (item == 5) rollZoom = Math.max(.4f, rollZoom * .8f);
                    else if (item == 6 || item == 7) keyboardOctave = Math.max(-4, Math.min(5,
                            keyboardOctave + (item == 6 ? -1 : 1)));
                    else if (item == 8) copyPianoRollNotes(false);
                    else if (item == 9) copyPianoRollNotes(true);
                    else if (item == 10) pastePianoRollNotes();
                    else if (item == 11) choosePianoRollTrack();
                    else if (item == 12) choosePianoRollScale();
                    else if (item == 13) choosePianoRollKey();
                    else if (item == 14) choosePianoRollRoot();
                    else if (item == 15) chooseMidiFile();
                    if (item == 6 || item == 7) scrollPianoRollToKeyboardOctave();
                } else if (rollDragMode == 4 && rollSelectBox) {
                    float left = Math.min(rollDownX, x), right = Math.max(rollDownX, x);
                    float top = Math.min(rollDownY, y), bottom = Math.max(rollDownY, y);
                    JSONArray notes = pianoRollNotes(s[10]);
                    for (int i = 0; notes != null && i < notes.length(); i++) {
                        JSONArray note = notes.optJSONArray(i);
                        if (note == null) continue;
                        float nx = rollLeft + 56 + note.optInt(0) * rollStepWidth - rollScrollX;
                        float ny = rollGridTop + (108 - note.optInt(1)) * rollRowHeight - rollScrollY;
                        if (nx < right && nx + Math.max(4, note.optInt(2, 1) * rollStepWidth - 1) > left
                                && ny < bottom && ny + rollRowHeight > top) rollSelection.add(note);
                    }
                }
                if ((rollDragMode == 1 || rollDragMode == 2 || rollDragMode == 3)
                        && rollDragNote != null) {
                    try {
                        for (JSONArray note : rollDragGroup) {
                            int maxLength = Math.max(1, s[6] - note.optInt(0));
                            note.put(2, Math.max(1, Math.min(maxLength, note.optInt(2, 1))));
                        }
                        sync();
                    } catch (JSONException e) { toast("Could not finish piano-roll edit: " + e.getMessage()); }
                }
                rollDragNote = null;
                rollDragGroup.clear();
                rollOriginalGroup.clear();
                rollDragMode = 0;
                rollSelectBox = false;
                invalidate();
                return true;
            }
            return true;
        }

        private void drawNativePage(Canvas canvas) {
            if (s[11] < 2 || s[11] > 4) return;
            float top = 68 + (s[12] != 0 ? 58 : 24), bottom = s[1] - (s[13] != 0 ? 66 : 24);
            paint.setColor(s[16] != 0 ? 0xff000000 : 0xff1a2129);
            canvas.drawRect(0, top, s[0], bottom, paint);
            if (s[11] == 2) drawSongPage(canvas);
            else if (s[11] == 3) drawMixPage(canvas);
            else drawBrowserPage(canvas);
        }

        private boolean onNativePageTouch(MotionEvent event, float x, float y) {
            if (s[11] == 2) return onSongTouch(event, x, y);
            if (s[11] == 3) return onMixTouch(event, x, y);
            if (s[11] == 4) return onBrowserTouch(event, x, y);
            return false;
        }

        private boolean onSongTouch(MotionEvent event, float x, float y) {
            float top = pageTop(), rulerY = top + 63, lanesY = rulerY + 25;
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                checkpoint();
                pageDownX = pageLastX = x; pageDownY = pageLastY = y;
                pageDragging = false; pageTouchMode = 0;
                if (y < top + 60) { pageTouchMode = 6; return true; }
                if (songTool == 4 && y >= rulerY) { pageTouchMode = 5; return true; }
                if (y >= rulerY && y < lanesY) { pageTouchMode = 10; return true; }
                if (y >= lanesY && y < pageBottom()) {
                    int lane = songLaneAt(y);
                    JSONObject clip = songClipAt(x, y);
                    songDragLane = lane;
                    if (clip != null) {
                        songDragClip = clip;
                        songOriginalStart = clip.optInt("s");
                        songOriginalLength = Math.max(1, clip.optInt("l"));
                        songOriginalTarget = clip.optString("t");
                        float startX = 112 + songOriginalStart * 52f * songZoom / 16f - s[3];
                        float endX = startX + songOriginalLength * 52f * songZoom / 16f;
                        pageTouchMode = songTool == 2 ? 11 : x - startX < 7 ? 2 : endX - x < 7 ? 3 : 1;
                        return true;
                    }
                    if (songTool == 1 && lane >= 0 && songLaneTarget(lane).startsWith("p")) {
                        addSongClip(lane, songStepAt(x), songSnap);
                        pageTouchMode = 4;
                    } else if (songTool == 2) {
                        songDragClip = null;
                        pageTouchMode = 11;
                    } else {
                        songDragClip = null;
                        pageTouchMode = 5;
                    }
                    return true;
                }
                pageTouchMode = 5;
                return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                float dx = x - pageDownX, dy = y - pageDownY;
                if (!pageDragging && Math.hypot(dx, dy) > 8) {
                    pageDragging = true;
                    if (pageTouchMode == 1 && songTool == 0) pageTouchMode = 7;
                    else if (pageTouchMode == 2 && songTool == 0) pageTouchMode = 8;
                    else if (pageTouchMode == 10 && loopEnabled) pageTouchMode = 9;
                    else if (pageTouchMode != 4 && pageTouchMode != 11) pageTouchMode = 5;
                }
                if (!pageDragging) return true;
                try {
                    if (pageTouchMode == 11) {
                        JSONObject erase = songClipAt(x, y);
                        if (erase != null) { songDragClip = erase; removeSongClip(erase); }
                    } else if (pageTouchMode == 5) {
                        s[3] = Math.max(0, Math.min(Math.round(songBars() * 52 * songZoom),
                                s[3] + Math.round(pageLastX - x)));
                        s[4] = Math.max(0, Math.min(Math.max(0, Math.round(songLaneCount() * 38 - (pageBottom() - lanesY))),
                                s[4] + Math.round(pageLastY - y)));
                    } else if (pageTouchMode == 7 || pageTouchMode == 8 || pageTouchMode == 4) {
                        if (songDragClip != null) {
                            int delta = Math.round((x - pageDownX) * 16f / (52f * songZoom) / songSnap) * songSnap;
                            if (pageTouchMode == 8) {
                                int start = Math.max(0, songOriginalStart + delta);
                                songDragClip.put("s", start);
                                songDragClip.put("l", Math.max(songSnap, songOriginalStart + songOriginalLength - start));
                            } else if (pageTouchMode == 4) {
                                int start = songDragClip.optInt("s");
                                songDragClip.put("l", Math.max(songSnap, songStepAt(x) - start + songSnap));
                            } else {
                                songDragClip.put("s", Math.max(0, songOriginalStart + delta));
                                int targetLane = songLaneAt(y);
                                if (targetLane >= 0) {
                                    String target = songLaneTarget(targetLane);
                                    if (target.startsWith("p") == songOriginalTarget.startsWith("p")) songDragClip.put("t", target);
                                }
                            }
                        }
                    } else if (pageTouchMode == 9) {
                        int first = Math.min(songStepAt(pageDownX), songStepAt(x)) / 16;
                        int last = Math.max(songStepAt(pageDownX), songStepAt(x)) / 16 + 1;
                        project.put("loopA", Math.max(0, first)); project.put("loopB", Math.max(first + 1, last));
                    }
                } catch (JSONException e) { toast("Could not edit Song: " + e.getMessage()); }
                pageLastX = x; pageLastY = y;
                invalidate();
                return true;
            }
            if (action == MotionEvent.ACTION_UP) {
                try {
                    if (pageTouchMode == 6 && !pageDragging) songToolbarTap(x, y, top);
                    else if (pageTouchMode == 10 && !pageDragging) {
                        s[7] = songStepAt(x);
                        if (playing && songMode) { halt(); play(); }
                    } else if (pageTouchMode == 10 && pageDragging && loopEnabled) {
                        saveUi();
                    } else if (pageTouchMode == 1 && !pageDragging) {
                        if (songTool == 2) deleteSongClip();
                        else if (songTool == 3) splitSongClip(songStepAt(x));
                    } else if ((pageTouchMode == 2 || pageTouchMode == 3) && !pageDragging) {
                        if (songTool == 2) deleteSongClip();
                        else if (songTool == 3) splitSongClip(songStepAt(x));
                    } else if (pageTouchMode == 11 && !pageDragging && songDragClip != null) {
                        deleteSongClip();
                    }
                    if (songDragClip != null && pageDragging && pageTouchMode != 5) {
                        placeSongClip(songDragClip);
                        view.invalidate();
                    }
                } catch (JSONException e) { toast("Could not edit Song: " + e.getMessage()); }
                pageTouchMode = 0; pageDragging = false;
                return true;
            }
            return true;
        }

        private void songToolbarTap(float x, float y, float top) {
            if (y < top + 29) {
                float width = Math.max(24, Math.min(58, (s[0] - 40) / 7f));
                int item = (int) ((x - 8) / (width + 4));
                if (item < 0 || item >= 7) return;
                if (item < 5) songTool = item;
                else if (item == 5) songZoom = Math.max(.45f, songZoom / 1.25f);
                else songZoom = Math.min(3f, songZoom * 1.25f);
            } else {
                float width = Math.max(24, Math.min(58, (s[0] - 36) / 6f));
                int item = (int) ((x - 8) / (width + 4));
                if (item < 0 || item >= 6) return;
                JSONArray patterns = project.optJSONArray("pats");
                int lane = patterns == null ? -1 : Math.max(0, Math.min(pat, patterns.length() - 1));
                int at = Math.max(0, s[7]);
                if (item == 0) addSongClip(lane, at, songSnap);
                else if (item == 1) duplicateSongClip();
                else if (item == 2) deleteSongClip();
                else if (item == 3) {
                    loopEnabled = !loopEnabled;
                    try {
                        if (loopEnabled && project.optInt("loopB", 0) <= project.optInt("loopA", 0)) {
                            project.put("loopA", 0); project.put("loopB", Math.min(4, songBars()));
                        }
                    } catch (JSONException e) { toast("Could not set loop region"); }
                    saveUi();
                } else if (item == 4) {
                    songSnap = songSnap == 16 ? 8 : songSnap == 8 ? 4 : songSnap == 4 ? 1 : 16;
                    Main.this.getPreferences(MODE_PRIVATE).edit().putInt("songSnap", songSnap).apply();
                }
                else if (item == 5) chooseSongWav();
            }
            invalidate();
        }

        private void updateMixValue(float y, int index) {
            float top = pageTop() + 2;
            float faderTop = top + 62;
            float faderBottom = Math.min(pageBottom() - 38, faderTop + 140);
            float range = Math.max(1, faderBottom - faderTop);
            JSONArray channels = project.optJSONArray("ch");
            try {
                double value = Math.max(0, Math.min(1, (faderBottom - y) / range));
                if (index == 0) {
                    value *= 2;
                    project.put("master", value); sync(); invalidate(); return;
                }
                int track = index - 1;
                if (channels == null || track < 0 || track >= channels.length()) return;
                JSONObject channel = channels.optJSONObject(track);
                if (channel == null) return;
                channel.put("vol", value * 4);
                s[21] = track; sync(); invalidate();
            } catch (JSONException e) { toast("Could not update mixer value: " + e.getMessage()); }
        }

        private boolean onMixTouch(MotionEvent event, float x, float y) {
            int action = event.getActionMasked();
            float top = pageTop() + 2;
            if (action == MotionEvent.ACTION_DOWN) {
                pageDownX = pageLastX = x; pageDownY = pageLastY = y;
                mixDownScrollX = mixScrollX;
                pageDragging = false;
                mixTouchIndex = (int) Math.floor((x + mixScrollX - 8) / 118f);
                JSONArray channels = project.optJSONArray("ch");
                int count = 1 + (channels == null ? 0 : channels.length());
                if (mixTouchIndex < 0 || mixTouchIndex >= count) {
                    pageTouchMode = 0;
                    return true;
                }
                float stripX = 8 + mixTouchIndex * 118 - mixScrollX;
                if (x < stripX || x > stripX + 112) {
                    pageTouchMode = 0;
                    return true;
                }
                boolean master = mixTouchIndex == 0;
                if (master && y >= top + 5 && y < top + 24) pageTouchMode = 8;
                else if (y >= top + 28 && y < top + 50 && master
                        && ((x >= stripX + 6 && x < stripX + 50)
                        || (x >= stripX + 58 && x <= stripX + 106))) pageTouchMode = 3;
                else if (y >= top + 28 && y < top + 50 && !master
                        && (x >= stripX + 6 && x < stripX + 36
                        || x >= stripX + 43 && x < stripX + 73)) pageTouchMode = 2;
                else if (!master && y >= top + 220 && y < top + 248) pageTouchMode = 5;
                else if (!master && y >= top + 248 && y < top + 276) pageTouchMode = 6;
                else if (!master && y >= top + 276 && y < top + 304) pageTouchMode = 7;
                else if (y >= top + 62 && y <= Math.min(pageBottom() - 38, top + 202))
                    pageTouchMode = 1;
                else pageTouchMode = 4;
                if (pageTouchMode != 0) checkpoint();
                return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                if (!pageDragging && Math.hypot(x - pageDownX, y - pageDownY) > 8) pageDragging = true;
                if (pageDragging && pageTouchMode == 0) {
                    int count = 1 + (project.optJSONArray("ch") == null ? 0 : project.optJSONArray("ch").length());
                    mixScrollX = Math.max(0, Math.min(Math.max(0, count * 118 + 2 - s[0]),
                            mixDownScrollX + pageDownX - x));
                } else if (pageTouchMode == 1) updateMixValue(y, mixTouchIndex);
                else if (pageTouchMode >= 5 && pageTouchMode <= 7)
                    updateMixStripValue(x, mixTouchIndex, pageTouchMode);
                pageLastY = y; invalidate(); return true;
            }
            if (action == MotionEvent.ACTION_UP) {
                if (!pageDragging) {
                    JSONArray channels = project.optJSONArray("ch");
                    float stripX = 8 + mixTouchIndex * 118 - mixScrollX;
                    if (pageTouchMode == 8 && mixTouchIndex == 0) showGemDspMenu();
                    else if (pageTouchMode == 3 && mixTouchIndex == 0)
                        editGemDspPlugin(x < stripX + 50 ? 4 : 1);
                    else if (pageTouchMode == 1) updateMixValue(y, mixTouchIndex);
                    else if (pageTouchMode >= 5 && pageTouchMode <= 7)
                        updateMixStripValue(x, mixTouchIndex, pageTouchMode);
                    else if (mixTouchIndex > 0 && channels != null
                            && mixTouchIndex - 1 < channels.length()) {
                        JSONObject channel = channels.optJSONObject(mixTouchIndex - 1);
                        if (channel != null) try {
                            if (pageTouchMode == 2 && y >= top + 28 && y < top + 50) {
                                if (x >= stripX + 6 && x < stripX + 36)
                                    channel.put("mute", !channel.optBoolean("mute"));
                                else if (x >= stripX + 43 && x < stripX + 73)
                                    channel.put("solo", !channel.optBoolean("solo"));
                            }
                            s[21] = mixTouchIndex - 1;
                            sync();
                        } catch (JSONException e) { toast("Could not update track: " + e.getMessage()); }
                    }
                }
                pageTouchMode = 0; pageDragging = false; mixTouchIndex = -1;
                invalidate(); return true;
            }
            return true;
        }

        private void updateMixStripValue(float x, int stripIndex, int mode) {
            JSONArray channels = project.optJSONArray("ch");
            int track = stripIndex - 1;
            if (channels == null || track < 0 || track >= channels.length()) return;
            JSONObject channel = channels.optJSONObject(track);
            if (channel == null) return;
            float stripX = 8 + stripIndex * 118 - mixScrollX;
            float value = Math.max(0, Math.min(1, (x - (stripX + 8)) / 96f));
            try {
                if (mode == 5) channel.put("panAmt", Math.round(value * 100));
                else if (mode == 6) channel.put("pan", value * 2 - 1);
                else channel.put("cut", value);
                s[21] = track;
                sync();
                invalidate();
            } catch (JSONException e) {
                toast("Could not update mixer control: " + e.getMessage());
            }
        }

        private void searchBrowser() {
            EditText input = new EditText(Main.this);
            input.setSingleLine(true); input.setText(browserQuery);
            new AlertDialog.Builder(Main.this).setTitle("Search samples and instruments").setView(input)
                    .setNegativeButton("Cancel", null).setPositiveButton("Search", (dialog, which) -> {
                        browserQuery = input.getText().toString().trim().toLowerCase(java.util.Locale.US);
                        s[4] = 0; invalidate();
                    }).show();
        }

        private boolean onBrowserTouch(MotionEvent event, float x, float y) {
            int action = event.getActionMasked();
            float top = pageTop();
            if (action == MotionEvent.ACTION_DOWN) {
                checkpoint();
                pageDownX = pageLastX = x; pageDownY = pageLastY = y;
                pageDragging = false; return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                if (!pageDragging && Math.hypot(x - pageDownX, y - pageDownY) > 8) pageDragging = true;
                if (pageDragging) s[4] = Math.max(0, s[4] + Math.round(pageLastY - y));
                pageLastY = y; invalidate(); return true;
            }
            if (action == MotionEvent.ACTION_UP) {
                if (!pageDragging && y >= top && y < top + 29) {
                    float buttonWidth = Math.max(28, (s[0] - 28) / 6f);
                    int item = (int) ((x - 8) / (buttonWidth + 4));
                    if (item >= 0 && item < 5) browserFilter = item;
                    else if (item == 5) searchBrowser();
                    s[4] = 0;
                } else if (!pageDragging && y >= top + 30 && y < top + 58) {
                    if (x < s[0] / 2f) chooseBrowserWav();
                    else browseInstruments();
                } else if (!pageDragging && y >= top + 62) {
                    String name = browserSampleAt(y, top);
                    if (name != null) {
                        if (x >= s[0] - 124 && x < s[0] - 96) toggleBrowserFavorite(name);
                        else if (x >= s[0] - 88 && x < s[0] - 48) {
                            rememberBrowserSample(name);
                            previewSample(name);
                        } else if (x >= s[0] - 48) addBuiltInSample(name);
                    } else if (visibleBrowserInstruments().length > 0 && y >= browserInstrumentStartY(top)) {
                        addBrowserInstrumentAt(x, y, top);
                    }
                }
                pageDragging = false; invalidate(); return true;
            }
            return true;
        }

        private String browserSampleAt(float y, float top) {
            String[] names = visibleBrowserSamples();
            float rowY = top + 62 - s[4];
            for (String name : names) {
                if (y >= rowY && y < rowY + 35) return name;
                rowY += 35;
            }
            return null;
        }

        private float browserInstrumentStartY(float top) {
            return top + 62 - s[4] + visibleBrowserSamples().length * 35 + 19;
        }

        private void addBrowserInstrumentAt(float x, float y, float top) {
            float start = browserInstrumentStartY(top);
            int row = (int) ((y - start) / 30f);
            int column = x < s[0] / 2f ? 0 : 1;
            String[] instruments = visibleBrowserInstruments();
            int index = row * 2 + column;
            if (row >= 0 && row < 2 && index >= 0 && index < instruments.length)
                addBuiltInInstrument(instruments[index]);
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
            drawPianoRoll(canvas);
            drawNativePage(canvas);
            drawTransportBar(canvas);
            drawTabStrip(canvas);
            canvas.restore();
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            if (exporting) return true;
            float scale = getResources().getDisplayMetrics().density * Math.max(75, s[17]) / 100f;
            float x = e.getX() / scale, y = e.getY() / scale;
            if (s[15] == 0 && nativePianoRollVisible()
                    && y >= rollTop && y <= rollBottom)
                return onPianoRollTouch(e, x, y);
            if (s[15] == 0 && s[11] >= 2 && s[11] <= 4 && y >= pageTop() && y <= pageBottom())
                return onNativePageTouch(e, x, y);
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
