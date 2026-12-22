package com.mrgemstar.daw;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.widget.Toast;
import android.widget.EditText;
import android.text.InputType;
import org.json.*;
import java.io.*;
import java.nio.*;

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
        setContentView(view);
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
            s[21] = to; sync();
        }
    }

    private void notebook() throws JSONException {
        JSONObject meta = project.optJSONObject("meta");
        if (meta == null) { meta = new JSONObject(); project.put("meta", meta); }
        final JSONObject targetMeta = meta;
        EditText input = new EditText(this); input.setMinLines(7); input.setGravity(android.view.Gravity.TOP);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setText(meta.optString("notes", ""));
        new AlertDialog.Builder(this).setTitle("Session notebook").setView(input)
                .setNegativeButton("Cancel", null).setPositiveButton("Save", (d, w) -> {
                    try { targetMeta.put("notes", input.getText().toString()); targetMeta.put("notesUpdated", System.currentTimeMillis()); }
                    catch (JSONException ignored) { }
                    view.invalidate();
                }).show();
    }

    private void addMarker() throws JSONException {
        JSONArray marks = project.optJSONArray("markers");
        if (marks == null) { marks = new JSONArray(); project.put("markers", marks); }
        JSONObject marker = new JSONObject().put("name", "Marker " + (marks.length() + 1))
                .put("step", Math.max(0, s[7]));
        marks.put(marker); toast("Marker added at step " + s[7]);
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
            else if (id == 145) s[15] = 3;
            else if (id == 146) s[15] = 7;
        }
        else if (id == 160) { s[15] = 0; startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 2); }
        else if (id == 161) { s[15] = 0; startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "song.GemDAW"), 3); }
        else if (id == 162) { s[15] = 7; toast("Song and audio export will be ported in the next native step."); }
        else if (id == 163) {
            s[15] = 0;
            new AlertDialog.Builder(this).setTitle("New project").setMessage("Replace the current project with a new empty session?")
                    .setNegativeButton("Cancel", null).setPositiveButton("Create", (d, w) -> {
                        try { halt(); load(fresh()); } catch (JSONException ignored) { }
                    }).show();
        }
        else if (id == 170) { s[16] = s[16] == 0 ? 1 : 0; saveUi(); }
        else if (id == 171) { s[17] = Math.max(75, s[17] - 5); saveUi(); }
        else if (id == 172) { s[17] = Math.min(150, s[17] + 5); saveUi(); }
        else if (id == 173) { s[18] = s[18] == 0 ? 1 : 0; saveUi(); toast(s[18] == 0 ? "Low latency · restart playback to apply" : "Power saving latency · restart playback to apply"); }
        else if (id == 174) { s[15] = 0; }
        else if (id == 180) { if (s[5] > 0) s[21] = (s[21] + 1) % s[5]; }
        else if (id == 181) { if (s[21] > 0) moveTrack(s[21], s[21] - 1); }
        else if (id == 182) { if (s[21] >= 0 && s[21] < s[5] - 1) moveTrack(s[21], s[21] + 1); }
        else if (id == 190) { addMarker(); }
        else if (id == 191) { s[15] = 0; notebook(); }
        else if (id == 192) { JSONObject m = project.optJSONObject("meta"); if (m != null) m.remove("notes"); toast("Notebook cleared"); }
        else if (id == 199) { s[15] = 0; }
        else if (id == 120) {
            JSONArray pats = project.optJSONArray("pats");
            if (pats != null && pats.length() > 0) { pat = (pat + 1) % pats.length(); s[20] = pat; sync(); }
        }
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
            } else {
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
                case 370: return "Open project…"; case 371: return "Save project…"; case 372: return "Export…"; case 373: return "New project…"; case 374: return "Project files remain local to this device.";
                case 380: return "OLED mode: " + (s[16] != 0 ? "On" : "Off"); case 381: return "Interface zoom −"; case 382: return "Interface zoom +"; case 383: return "Audio latency: " + (s[18] == 0 ? "Low" : "Power saving"); case 384: return "Close settings";
                case 390: return "it's all Mr Gem Star\nsource: trust me bro"; case 391: return "OK";
                case 600: { JSONObject c = project.optJSONArray("ch").optJSONObject(Math.max(0, Math.min(s[21], s[5]-1))); return "Selected: " + (c == null ? "none" : c.optString("name")) + " · next"; }
                case 601: return "Move selected track up"; case 602: return "Move selected track down";
                case 710: return "Add marker at playback cursor"; case 711: { JSONArray a = project.optJSONArray("markers"); return "Saved markers: " + (a == null ? 0 : a.length()); }
                case 720: return "Edit notebook"; case 721: return "Clear notebook";
                case 730: return "Export audio"; case 731: return "Audio export is part of a later native port step.";
                case 740: return "Start a new project? Current unsaved work is kept until confirmed."; case 741: return "Create new project"; case 742: return "Cancel";
                case 750: return "Song arrangement — native port next"; case 751: return "Mixer — native port next"; case 752: return "Browser — native port next"; case 753: return "Project files"; case 754: return "Settings"; case 755: return "Credits"; case 756: return "Session notebook"; case 757: return "Native workspace";
                default: return "";
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float scale = getResources().getDisplayMetrics().density * Math.max(75, s[17]) / 100f;
            s[0] = Math.max(1, (int)(getWidth() / scale));
            s[1] = Math.max(1, (int)(getHeight() / scale));
            canvas.drawColor(s[16] != 0 ? 0xff000000 : 0xff11171d);
            canvas.save(); canvas.scale(scale, scale);
            int n;
            synchronized (lock) { n = nBuild(s, out); }
            paint.setTextSize(11);
            for (int i = 0; i < n; i += 7) {
                int x = out[i], y = out[i + 1], w = out[i + 2], h = out[i + 3], id = out[i + 5], labelId = out[i + 6];
                paint.setColor(out[i + 4]);
                canvas.drawRect(x, y, x + w, y + h, paint);
                if (labelId < 0) continue;
                String label = uiLabel(labelId);
                paint.setTextSize(labelId >= 300 && labelId <= 308 ? 9 : 11);
                paint.setColor(0xffe8edf2);
                if (labelId >= 400 && labelId < 500 && s[10] < 0) {
                    int row = labelId - 400; JSONObject c = project.optJSONArray("ch").optJSONObject(row); if (c != null) label = c.optString("name");
                } else if (labelId >= 500 && labelId < 600) {
                    int m = labelId - 500; label = new String[]{"C","C#","D","D#","E","F","F#","G","G#","A","A#","B"}[m % 12] + (m / 12 - 1);
                }
                canvas.save(); canvas.clipRect(x, y, x + w, y + h);
                canvas.drawText(label, x + 5 * s[2], y + h / 2f + 4 * s[2], paint); canvas.restore();
            }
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
                    break;
                case MotionEvent.ACTION_MOVE:
                    drag |= Math.hypot(x - downX, y - downY) > 8 * s[2];
                    if (drag) {
                        int maxX = Math.max(0, 66 + 24 * s[6] - s[0]);
                        int maxY = Math.max(0, 68 + (s[12] != 0 ? 58 : 17) + 26 * (s[10] < 0 ? s[5] : 73) - s[1]);
                        s[3] = Math.max(0, Math.min(maxX, s[3] + (int) (lastX - x)));
                        s[4] = Math.max(0, Math.min(maxY, s[4] + (int) (lastY - y)));
                        invalidate();
                    }
                    lastX = x;
                    lastY = y;
                    break;
                case MotionEvent.ACTION_UP:
                    if (!drag) try {
                        tap(nHit(s, (int) x, (int) y));
                    } catch (JSONException ex) {
                        toast("Unsupported project data");
                    }
                    break;
            }
            return true;
        }
    }
}
