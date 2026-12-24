package com.atolyem.app;

import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayDeque;
import java.util.TimeZone;

/**
 * Partpit'in çekirdeği (Go programı, libpartpit.so) ayrı bir süreç olarak çalışır: kayıtları tutar,
 * arayüzü yalnızca bu telefona açık yerel bir adresten sunar ve bilgisayarla eşitler.
 */
final class Core {
    interface Listener {
        void onReady(String url);
        void onFailed(String log);
        /** Çalışırken kapandı (Android arka planda sonlandırabilir). */
        void onStopped();
    }

    private static Core instance;

    static synchronized Core get(Context c) {
        if (instance == null) instance = new Core(c.getApplicationContext());
        return instance;
    }

    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Listener listener;
    private Process process;
    private String url;

    private Core(Context app) { this.app = app; }

    static File dataDir(Context c) { return new File(c.getFilesDir(), "Atolyem"); }

    synchronized void setListener(Listener l) { listener = l; }

    /** Yeni ekran eskisi kapanmadan açılmış olabilir: yalnızca kendi kaydını siler. */
    synchronized void dropListener(Listener l) { if (listener == l) listener = null; }

    synchronized boolean running() { return process != null && url != null; }

    /** Çalışıyorsa adresi hemen bildirir, değilse başlatır. */
    synchronized void start() {
        if (process != null) {
            if (url != null) notifyReady(url);
            return;
        }
        final File dir = dataDir(app), cache = app.getCacheDir();
        dir.mkdirs();
        ProcessBuilder b = new ProcessBuilder(
                new File(app.getApplicationInfo().nativeLibraryDir, "libpartpit.so").getPath(),
                "-sunucu", "-telefon", "-veri", dir.getPath(), "-ad", deviceName(), "-saat", TimeZone.getDefault().getID(), "-dil", Dil.code());
        b.directory(dir);
        b.environment().put("TMPDIR", cache.getPath());
        b.environment().put("HOME", dir.getPath());
        final Process p;
        try {
            p = b.start();
        } catch (IOException e) {
            notifyFailed(Dil.t("Çekirdek başlatılamadı: ", "The core couldn’t start: ") + e.getMessage());
            return;
        }
        process = p;
        url = null;
        final ArrayDeque<String> tail = new ArrayDeque<String>();
        final Thread errors = new Thread("partpit-log") {
            @Override public void run() {
                read(p.getErrorStream(), new Line() {
                    @Override public void on(String s) {
                        synchronized (tail) {
                            tail.add(s);
                            if (tail.size() > 60) tail.poll();
                        }
                    }
                });
            }
        };
        errors.start();
        new Thread("partpit-core") {
            @Override public void run() {
                read(p.getInputStream(), new Line() {
                    @Override public void on(String s) {
                        if (!s.startsWith("http://127.0.0.1:")) return;
                        synchronized (Core.this) {
                            if (process != p) return;
                            url = s.trim();
                            notifyReady(url);
                        }
                    }
                });
                int code = -1;
                try {
                    code = p.waitFor();
                    errors.join(500);
                } catch (InterruptedException ignored) { }
                synchronized (Core.this) {
                    if (process != p) return;
                    boolean was = url != null;
                    process = null;
                    url = null;
                    if (was) {
                        notifyStopped();
                    } else {
                        StringBuilder log = new StringBuilder(Dil.t("Çıkış kodu ", "Exit code ") + code + "\n");
                        synchronized (tail) { for (String s : tail) log.append(s).append('\n'); }
                        notifyFailed(log.toString());
                    }
                }
            }
        }.start();
    }

    private interface Line { void on(String s); }

    private static void read(InputStream in, Line line) {
        try {
            BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            for (String s; (s = r.readLine()) != null; ) line.on(s);
        } catch (IOException ignored) { }
    }

    private void notifyReady(final String u) {
        final Listener l = listener;
        if (l != null) main.post(new Runnable() { @Override public void run() { l.onReady(u); } });
    }

    private void notifyFailed(final String log) {
        final Listener l = listener;
        if (l != null) main.post(new Runnable() { @Override public void run() { l.onFailed(log); } });
    }

    private void notifyStopped() {
        final Listener l = listener;
        if (l != null) main.post(new Runnable() { @Override public void run() { l.onStopped(); } });
    }

    /** Bilgisayarda görünecek ad: kullanıcının telefona verdiği ad, yoksa modeli. */
    private String deviceName() {
        String n = null;
        try { n = Settings.Global.getString(app.getContentResolver(), "device_name"); } catch (RuntimeException ignored) { }
        if (n == null || n.trim().isEmpty()) {
            String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER, model = Build.MODEL == null ? Dil.t("Telefon", "Phone") : Build.MODEL;
            n = model.toLowerCase().startsWith(maker.toLowerCase()) ? model : maker + " " + model;
        }
        n = n.trim();
        return n.length() > 60 ? n.substring(0, 60) : n;
    }
}
