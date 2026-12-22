package com.mrgemstar.daw;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.widget.Toast;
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
    private final int[] s = new int[11]; // w,h,u,sx,sy,nch,steps,cur,playing,bpm10,sel
    private int pat;
    private JSONObject project;
    private volatile boolean playing;
    private Thread audio;
    private View view;

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        s[2] = Math.max(1, Math.round(getResources().getDisplayMetrics().density));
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
                ev[count++] = t;
                ev[count++] = i;
                ev[count++] = note.optInt(1);
                ev[count++] = Math.max(1, Math.min(512, note.optInt(2, 1)));
                ev[count++] = Math.max(1, Math.min(100, (int) (note.optDouble(3, .9) * 100)));
            }
        }
        nNotes(java.util.Arrays.copyOf(ev, count));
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
                    Math.max(min, 4096), AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE);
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

    private void tap(int id) throws JSONException {
        if (id == 100) { if (playing) halt(); else play(); }
        else if (id == 102) startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 2);
        else if (id == 103) startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, "project.json"), 3);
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
                JSONObject c = project.getJSONArray("ch").getJSONObject(id - 1000);
                if (wave(c) == 0) { // samples: tap the name to mute
                    c.put("mute", !c.optBoolean("mute"));
                    sync();
                } else { // synths: tap the name for the piano roll
                    s[10] = id - 1000;
                    s[3] = 0;
                    s[4] = Math.max(0, (93 - c.optInt("base", 60)) * 26 * s[2]);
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
        if (s[10] < 0) super.onBackPressed();
        else try { tap(107); } catch (JSONException ignored) { }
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
        private final int[] out = new int[6 * 4096];
        private float downX, downY, lastX, lastY;
        private boolean drag;

        Surface(Context c) { super(c); }

        @Override
        protected void onDraw(Canvas canvas) {
            s[0] = getWidth();
            s[1] = getHeight();
            canvas.drawColor(0xff1a2129);
            int n;
            synchronized (lock) { n = nBuild(s, out); }
            paint.setTextSize(11 * s[2]);
            for (int i = 0; i < n; i += 6) {
                int x = out[i], y = out[i + 1], w = out[i + 2], h = out[i + 3], id = out[i + 5];
                paint.setColor(out[i + 4]);
                canvas.drawRect(x, y, x + w, y + h, paint);
                if (id < 0) continue;
                String label;
                paint.setColor(0xffe8edf2);
                if (id >= 200) {
                    int m = id - 200;
                    label = new String[]{"C","C#","D","D#","E","F","F#","G","G#","A","A#","B"}[m % 12] + (m / 12 - 1);
                } else if (id >= 100) {
                    label = id == 100 ? "Play" : id == 101 ? "Stop" : id == 102 ? "Open" : id == 103 ? "Save"
                            : id == 107 ? "Drums" : id == 108 ? "Pat " + (pat + 1) : id == 104 ? "BPM −" : id == 105 ? "BPM +" : String.valueOf(s[9] / 10.0);
                } else {
                    JSONObject c = project.optJSONArray("ch").optJSONObject(id);
                    label = c.optString("name");
                    if (c.optBoolean("mute")) paint.setColor(0xff6c7b8a);
                }
                canvas.save();
                canvas.clipRect(x, y, x + w, y + h);
                canvas.drawText(label, x + 5 * s[2], y + h / 2f + 4 * s[2], paint);
                canvas.restore();
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            float x = e.getX(), y = e.getY();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = lastX = x;
                    downY = lastY = y;
                    drag = false;
                    break;
                case MotionEvent.ACTION_MOVE:
                    drag |= Math.hypot(x - downX, y - downY) > 8 * s[2];
                    if (drag) {
                        int maxX = Math.max(0, (66 + 24 * s[6]) * s[2] - getWidth());
                        int maxY = Math.max(0, (44 + 26 * (s[10] < 0 ? s[5] : 73)) * s[2] - getHeight());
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
