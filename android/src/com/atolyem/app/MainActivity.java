package com.atolyem.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Parcelable;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.SocketException;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Tek ekran: çekirdeği başlatır, arayüzünü WebView içinde gösterir, telefona ait işleri yapar. */
public final class MainActivity extends Activity implements Core.Listener {
    private static final String TAG = "Partpit";
    private static final int PICK = 1, SAVE = 2;
    private static final int MIN_WEBVIEW = 114; // arayüzün kullandığı en yeni özellik: popover
    private static final int LIGHT_NAV_FLAG = 0x10; // View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR (API 26)
    private static final int RW = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private FrameLayout root;
    private View splash;
    private WebView web;
    private Core core;
    private SharedPreferences prefs;
    private String origin = "";          // http://127.0.0.1:kapı
    private String place = "";           // "#/projeler/3": çekirdek yeniden başlarsa aynı sayfaya dönülür
    private boolean resumed, shown;
    private int restarts;
    private long startedAt;

    private ValueCallback<Uri[]> pick;   // dosya seçicinin sonucunu bekleyen arayüz
    private boolean pickImages;
    private File cameraFile;
    private String savePath;             // nereye kaydedileceği sorulan dosya
    private final List<Uri> sharedUris = new ArrayList<Uri>();
    private List<Uri> deliveredUris;     // arayüze bir kez bildirilir
    private String sharedText, sharedTitle;

    // ---------------------------------------------------------------- yaşam döngüsü

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("kabuk", MODE_PRIVATE);
        Dil.load(this);
        root = new FrameLayout(this);
        setContentView(root);
        splash = makeSplash();
        root.addView(splash);
        String top = prefs.getString("ust", null), bottom = prefs.getString("alt", null);
        if (top != null && bottom != null) paint(top, bottom);
        if (state != null) place = state.getString("yer", "");
        cleanCamera();

        int v = webViewVersion();
        if (v < MIN_WEBVIEW) {
            showUpdate(v);
            return;
        }
        if (state == null) takeShare(getIntent()); // yeniden oluşturulan ekranda aynı paylaşım ikinci kez sorulmasın
        core = Core.get(this);
        core.setListener(this);
        begin();
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (core == null) return;
        if (!core.running()) begin();
        else js("dispatchEvent(new Event('focus'))");
    }

    @Override protected void onPause() {
        resumed = false;
        js("dispatchEvent(new Event('kapaniyor'))"); // yazılmakta olan not kaydedilsin
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        rememberPlace();
        out.putString("yer", place);
    }

    @Override protected void onDestroy() {
        if (core != null) core.dropListener(this);
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        takeShare(i);
        if (shown) deliverShare();
    }

    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        js("window.temaDegisti && temaDegisti()");
    }

    @Override public void onBackPressed() {
        if (web == null || !shown) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("window.geri ? geri() : false", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    // ---------------------------------------------------------------- çekirdek

    private void begin() {
        startedAt = SystemClock.elapsedRealtime();
        core.start();
    }

    @Override public void onReady(String url) {
        origin = url.substring(0, url.indexOf('/', 8));
        if (web == null) makeWeb();
        web.clearCache(true); // adres her açılışta değişir, eski kopyalar birikmesin
        web.loadUrl(url + place);
    }

    @Override public void onStopped() {
        rememberPlace();
        shown = false;
        if (SystemClock.elapsedRealtime() - startedAt > 60000) restarts = 0;
        if (++restarts > 4) showProblem(Dil.t("Partpit art arda kapandı", "Partpit keeps closing"), Dil.t("Telefonu yeniden başlatıp dene. Kayıtların duruyor.", "Restart the phone and try again. Your records are safe."));
        else if (resumed) begin(); // değilse uygulamaya dönülünce başlar
    }

    @Override public void onFailed(String log) {
        Log.e(TAG, log);
        showProblem(Dil.t("Partpit açılamadı", "Partpit couldn’t start"), log);
    }

    private void rememberPlace() {
        String u = web == null ? null : web.getUrl();
        int i = u == null ? -1 : u.indexOf('#');
        if (i >= 0) place = u.substring(i);
    }

    // ---------------------------------------------------------------- WebView

    private void makeWeb() {
        web = new WebView(this);
        web.setVisibility(View.INVISIBLE);
        web.setVerticalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setGeolocationEnabled(false);
        web.addJavascriptInterface(new Bridge(), "PartpitAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String agent, String disposition, String type, long length) {
                if (url.startsWith(origin + "/")) askSave(url.substring(origin.length()), android.webkit.URLUtil.guessFileName(url, disposition, type));
            }
        });
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private void js(String code) {
        if (web != null && shown) web.evaluateJavascript(code, null);
    }

    /** Arayüz çizildi: açılış simgesi kalkar. */
    private void reveal() {
        if (shown || web == null) return;
        shown = true;
        web.setVisibility(View.VISIBLE);
        splash.setVisibility(View.GONE);
        web.requestFocus();
        deliverShare();
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
            if (url.startsWith(origin + "/")) return false;
            openWeb(url);
            return true;
        }

        @Override public void onPageFinished(WebView v, String url) {
            v.postDelayed(new Runnable() { @Override public void run() { reveal(); } }, 2500); // arayüz haber vermezse de göster
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String u = r.getUrl().toString(), head = origin + "/paylasilan/";
            if (!u.startsWith(head)) return null;
            try {
                Uri uri;
                synchronized (sharedUris) { uri = sharedUris.get(Integer.parseInt(u.substring(head.length()))); }
                return new WebResourceResponse(typeOf(uri), null, getContentResolver().openInputStream(uri));
            } catch (Exception e) { // paylaşan uygulama izni geri almış ya da dosya silinmiş olabilir
                Log.w(TAG, "paylaşılan dosya okunamadı", e);
                return new WebResourceResponse("text/plain", "utf-8", 404, "yok", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
        }

        /** API 26: görüntüleme süreci bellek için sonlandırılırsa uygulama çökmesin, sayfa yeniden açılsın. */
        @SuppressWarnings("unused")
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
            if (v != web) return true;
            rememberPlace();
            root.removeView(web);
            web.destroy();
            web = null;
            shown = false;
            splash.setVisibility(View.VISIBLE);
            if (pick != null) pick = null;
            begin();
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onConsoleMessage(ConsoleMessage m) {
            if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.w(TAG, m.message() + " @" + m.lineNumber());
            return true;
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (pick != null) pick.onReceiveValue(null);
            pick = cb;
            cameraFile = null;
            String[] types = p.getAcceptTypes();
            pickImages = types != null && types.length > 0;
            if (pickImages) for (String t : types) if (!t.startsWith("image/")) pickImages = false;
            try {
                Intent i;
                if (p.isCaptureEnabled()) {
                    i = cameraIntent();
                } else {
                    i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(pickImages ? "image/*" : "*/*");
                    boolean many = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                    if (many) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    if (many && getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) // dosya eklerken kamera da seçenek olsun
                        i = Intent.createChooser(i, "Dosya ekle").putExtra(Intent.EXTRA_INITIAL_INTENTS, new Parcelable[] { cameraIntent() });
                }
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                pick = null;
                cb.onReceiveValue(null);
                say(p.isCaptureEnabled() ? Dil.t("Kamera uygulaması bulunamadı.", "No camera app found.") : Dil.t("Dosya seçici bulunamadı.", "No file picker found."), true);
            }
            return true;
        }
    }

    // ---------------------------------------------------------------- arayüzün çağırdığı işler (arka plan iş parçacığında gelir)

    public final class Bridge {
        @JavascriptInterface public void dosyaAc(int id, String name, String type) { handOver(id, name, type, false); }
        @JavascriptInterface public void dosyaPaylas(int id, String name, String type) { handOver(id, name, type, true); }

        @JavascriptInterface public void adresAc(final String url) {
            runOnUiThread(new Runnable() { @Override public void run() { openWeb(url); } });
        }

        @JavascriptInterface public void indir(final String path, final String name, String type) {
            if (!path.startsWith("/api/")) return;
            runOnUiThread(new Runnable() { @Override public void run() { askSave(path, name); } });
        }

        @JavascriptInterface public void cerceve(final String top, final String bottom, final boolean base) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    paint(top, bottom);
                    if (base) prefs.edit().putString("ust", top).putString("alt", bottom).apply();
                    reveal();
                }
            });
        }

        /** Arayüzde seçilen dil; bu kabuğun kendi uyarıları da ona uyar. */
        @JavascriptInterface public void dil(String code) { Dil.set(MainActivity.this, code); }

        @JavascriptInterface public boolean koyu() {
            return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        }

        @JavascriptInterface public void ekranAcik(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /** Telefonun yerel ağ adresleri; mobil veri ve VPN arayüzleri sayılmaz. */
        @JavascriptInterface public String adresler() {
            JSONArray out = new JSONArray();
            try {
                for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!n.isUp() || n.isLoopback() || n.getName().matches("(rmnet|ccmni|pdp|clat|v4-|tun|ppp|dummy).*")) continue;
                    for (InetAddress a : Collections.list(n.getInetAddresses()))
                        if (a instanceof Inet4Address && a.isSiteLocalAddress()) out.put(a.getHostAddress());
                }
            } catch (SocketException e) { Log.w(TAG, e); }
            return out.toString();
        }
    }

    private void openWeb(String url) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            say(Dil.t("Bu adresi açacak bir tarayıcı bulunamadı.", "No browser found to open this link."), true);
        }
    }

    private HttpURLConnection request(String path) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(origin + path).openConnection(Proxy.NO_PROXY);
        c.setRequestProperty("Cookie", CookieManager.getInstance().getCookie(origin));
        c.setConnectTimeout(5000);
        return c;
    }

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        if (in != null) pump(in, b);
        return b.toByteArray();
    }

    private static void pump(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[1 << 16];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
    }

    /** Saklanan dosyayı başka uygulamada açar ya da paylaşır. */
    private void handOver(final int id, final String name, final String type, final boolean share) {
        new Thread() {
            @Override public void run() {
                try {
                    HttpURLConnection c = request("/api/files/" + id + "/path");
                    int code = c.getResponseCode();
                    JSONObject j = new JSONObject(new String(all(code < 400 ? c.getInputStream() : c.getErrorStream()), "UTF-8"));
                    if (code != 200) {
                        say(j.optString("error", Dil.t("Dosya açılamadı.", "Couldn’t open the file.")), true);
                        return;
                    }
                    final Uri uri = FileProvider.forData(j.getString("path"));
                    String t = type.split(";")[0].trim();
                    if (t.isEmpty() || t.equals("application/octet-stream")) t = FileProvider.typeOf(name);
                    final Intent i;
                    if (share) {
                        Intent send = new Intent(Intent.ACTION_SEND).setType(t).putExtra(Intent.EXTRA_STREAM, uri);
                        send.setClipData(ClipData.newRawUri(name, uri));
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        i = Intent.createChooser(send, name);
                    } else {
                        i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, t).addFlags(RW);
                    }
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            try {
                                startActivity(i);
                            } catch (ActivityNotFoundException e) {
                                say(Dil.t("Bu dosyayı açabilen bir uygulama yok. “Paylaş” ile başka bir uygulamaya gönderebilirsin.", "No app can open this file. You can send it to another app with “Share”."), true);
                            } catch (SecurityException e) {
                                say(Dil.t("Dosya bu uygulamayla açılamadı.", "The file couldn’t be opened with that app."), true);
                            }
                        }
                    });
                } catch (IOException e) {
                    say(Dil.t("Dosya açılamadı.", "Couldn’t open the file."), true);
                } catch (JSONException e) {
                    say(Dil.t("Dosya açılamadı.", "Couldn’t open the file."), true);
                }
            }
        }.start();
    }

    // ---------------------------------------------------------------- kaydetme

    private void askSave(String path, String name) {
        // Tür uzantıdan alınır; başka tür verilirse Android dosya adına ikinci bir uzantı ekler.
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(FileProvider.typeOf(name)).putExtra(Intent.EXTRA_TITLE, name);
        savePath = path;
        try {
            startActivityForResult(i, SAVE);
        } catch (ActivityNotFoundException e) {
            savePath = null;
            say(Dil.t("Bu telefonda dosya kaydetme ekranı açılamadı.", "Couldn’t open the save screen on this phone."), true);
        }
    }

    private void saveTo(final String path, final Uri target) {
        new Thread() {
            @Override public void run() {
                boolean ok = false;
                try {
                    HttpURLConnection c = request(path);
                    if (c.getResponseCode() != 200) throw new IOException("yanıt " + c.getResponseCode());
                    InputStream in = c.getInputStream();
                    OutputStream out = openFresh(target);
                    if (out == null) throw new IOException("yazılamıyor");
                    try { pump(in, out); } finally { out.close(); in.close(); }
                    ok = true;
                } catch (IOException e) {
                    Log.w(TAG, "kaydedilemedi", e);
                } catch (SecurityException e) {
                    Log.w(TAG, "kaydedilemedi", e);
                }
                if (ok) {
                    String n = nameOf(target);
                    say(String.format(Dil.t("%s kaydedildi.", "%s saved."), n == null ? Dil.t("Dosya", "File") : n), false);
                    return;
                }
                try { DocumentsContract.deleteDocument(getContentResolver(), target); } catch (Exception ignored) { } // yarım dosya kalmasın
                say(Dil.t("Dosya kaydedilemedi. Yer olduğundan emin olup yeniden dene.", "Couldn’t save the file. Make sure there is enough space and try again."), true);
            }
        }.start();
    }

    /** Var olan bir dosyanın üstüne yazılıyorsa eski içeriğin sonu kalmasın; bunu bilmeyen sağlayıcıda sıradan yazma. */
    private OutputStream openFresh(Uri target) throws IOException {
        try {
            return getContentResolver().openOutputStream(target, "wt");
        } catch (IOException e) {
            return getContentResolver().openOutputStream(target, "w");
        } catch (IllegalArgumentException e) {
            return getContentResolver().openOutputStream(target, "w");
        } catch (UnsupportedOperationException e) {
            return getContentResolver().openOutputStream(target, "w");
        }
    }

    // ---------------------------------------------------------------- dosya seçme ve kamera

    private Intent cameraIntent() {
        File dir = FileProvider.cameraDir(this);
        dir.mkdirs();
        cameraFile = new File(dir, "foto-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".jpg");
        Uri uri = FileProvider.forCamera(cameraFile.getName());
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri);
        i.setClipData(ClipData.newRawUri("", uri));
        i.addFlags(RW);
        for (ResolveInfo r : getPackageManager().queryIntentActivities(i, PackageManager.MATCH_DEFAULT_ONLY)) grantUriPermission(r.activityInfo.packageName, uri, RW);
        return i;
    }

    private void cleanCamera() {
        File[] old = FileProvider.cameraDir(this).listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 3600000) f.delete();
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SAVE) {
            String path = savePath;
            savePath = null;
            if (result != RESULT_OK || data == null || data.getData() == null) return;
            if (path == null) say(Dil.t("Kaydetme yarıda kaldı, yeniden dene.", "Saving was interrupted, try again."), true);
            else saveTo(path, data.getData());
            return;
        }
        if (request != PICK || pick == null) return;
        final ValueCallback<Uri[]> cb = pick;
        pick = null;
        final List<Uri> out = new ArrayList<Uri>();
        if (result == RESULT_OK) {
            ClipData clip = data == null ? null : data.getClipData();
            if (cameraFile != null && cameraFile.length() > 0) out.add(FileProvider.forCamera(cameraFile.getName()));
            else if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) { if (clip.getItemAt(i).getUri() != null) out.add(clip.getItemAt(i).getUri()); }
            else if (data != null && data.getData() != null) out.add(data.getData());
        }
        if (out.size() == 1 && pickImages && android.os.Build.VERSION.SDK_INT >= 28 && typeOf(out.get(0)).matches("image/hei[cf].*")) {
            new Thread() { // tarayıcı bileşeni HEIC açamaz: fotoğraf JPEG'e çevrilir
                @Override public void run() {
                    final Uri jpeg = heicToJpeg(out.get(0));
                    runOnUiThread(new Runnable() { @Override public void run() { cb.onReceiveValue(new Uri[] { jpeg }); } });
                }
            }.start();
            return;
        }
        cb.onReceiveValue(out.isEmpty() ? null : out.toArray(new Uri[0]));
    }

    private Uri heicToJpeg(Uri in) {
        try {
            android.graphics.Bitmap b = android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(getContentResolver(), in), new android.graphics.ImageDecoder.OnHeaderDecodedListener() {
                @Override public void onHeaderDecoded(android.graphics.ImageDecoder d, android.graphics.ImageDecoder.ImageInfo info, android.graphics.ImageDecoder.Source s) {
                    d.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE);
                    int big = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                    if (big > 3000) d.setTargetSampleSize(big / 1500);
                }
            });
            File dir = FileProvider.cameraDir(this);
            dir.mkdirs();
            File f = File.createTempFile("foto-", ".jpg", dir);
            OutputStream out = new java.io.FileOutputStream(f);
            try { b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, out); } finally { out.close(); }
            return FileProvider.forCamera(f.getName());
        } catch (Exception e) {
            Log.w(TAG, "HEIC çevrilemedi", e);
            return in;
        }
    }

    private String typeOf(Uri u) {
        String t = null;
        try { t = getContentResolver().getType(u); } catch (RuntimeException ignored) { }
        String n = u.getLastPathSegment();
        return t != null ? t : n == null ? "application/octet-stream" : FileProvider.typeOf(n);
    }

    private String nameOf(Uri u) {
        try {
            Cursor c = getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null) try { if (c.moveToFirst() && c.getString(0) != null) return c.getString(0); } finally { c.close(); }
        } catch (RuntimeException ignored) { }
        String n = u.getLastPathSegment();
        return n == null ? null : n.substring(n.lastIndexOf('/') + 1);
    }

    // ---------------------------------------------------------------- başka uygulamadan paylaşılanlar

    private void takeShare(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String a = i.getAction();
        List<Uri> uris = new ArrayList<Uri>();
        if (Intent.ACTION_SEND.equals(a)) {
            Parcelable p = i.getParcelableExtra(Intent.EXTRA_STREAM);
            if (p instanceof Uri) uris.add((Uri) p);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Parcelable> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) for (Parcelable p : l) if (p instanceof Uri) uris.add((Uri) p);
        } else return;
        List<Uri> safe = new ArrayList<Uri>();
        for (Uri u : uris) if ("content".equals(u.getScheme()) && !FileProvider.AUTHORITY.equals(u.getAuthority())) safe.add(u);
        synchronized (sharedUris) {
            sharedUris.clear();
            sharedUris.addAll(safe);
        }
        CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        sharedText = safe.isEmpty() && text != null ? text.toString() : null;
        sharedTitle = i.getStringExtra(Intent.EXTRA_SUBJECT);
        if (sharedTitle == null) sharedTitle = i.getStringExtra(Intent.EXTRA_TITLE);
        setIntent(new Intent(Intent.ACTION_MAIN)); // ekran döndürülünce yeniden sorulmasın
    }

    private void deliverShare() {
        if (sharedText != null) {
            js("paylasilanMetin(" + JSONObject.quote(sharedText) + "," + JSONObject.quote(sharedTitle == null ? "" : sharedTitle) + ")");
            sharedText = null;
            return;
        }
        List<Uri> l;
        synchronized (sharedUris) { l = new ArrayList<Uri>(sharedUris); }
        if (l.isEmpty() || l.equals(deliveredUris)) return;
        deliveredUris = l;
        JSONArray out = new JSONArray();
        try {
            for (int i = 0; i < l.size(); i++) {
                String n = nameOf(l.get(i));
                out.put(new JSONObject().put("url", "/paylasilan/" + i).put("name", n == null ? "dosya" : n).put("type", typeOf(l.get(i))));
            }
        } catch (JSONException e) { return; }
        js("paylasilan(" + out + ")");
    }

    // ---------------------------------------------------------------- görünüm

    /** Durum ve gezinme çubukları arayüzle aynı renkte olur, simgeleri okunur kalır. */
    private void paint(String top, String bottom) {
        int t, b;
        try {
            t = Color.parseColor(top);
            b = Color.parseColor(bottom);
        } catch (IllegalArgumentException e) { return; }
        Window w = getWindow();
        w.setStatusBarColor(t);
        w.setNavigationBarColor(b);
        if (!shown) w.setBackgroundDrawable(new ColorDrawable(t));
        View d = w.getDecorView();
        int f = d.getSystemUiVisibility() & ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | LIGHT_NAV_FLAG);
        if (light(t)) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (light(b)) f |= LIGHT_NAV_FLAG;
        d.setSystemUiVisibility(f);
    }

    private static boolean light(int c) { return Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114 > 140000; }

    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    private View makeSplash() {
        ImageView v = new ImageView(this);
        v.setImageResource(R.drawable.mark);
        v.setLayoutParams(new FrameLayout.LayoutParams(dp(96), dp(96), Gravity.CENTER));
        return v;
    }

    /** Arayüzün bildirimiyle söyler. Her iş parçacığından çağrılabilir. */
    private void say(final String text, final boolean error) {
        runOnUiThread(new Runnable() { @Override public void run() { js("window.bildir && bildir(" + JSONObject.quote(text) + "," + error + ")"); } });
    }

    private int webViewVersion() {
        try {
            Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(WebSettings.getDefaultUserAgent(this));
            return m.find() ? Integer.parseInt(m.group(1)) : MIN_WEBVIEW;
        } catch (RuntimeException e) { // bileşen yok ya da o an güncelleniyor
            return 0;
        }
    }

    private void showUpdate(int version) {
        showMessage(Dil.t("Android System WebView güncel değil", "Android System WebView is out of date"),
                (version == 0 ? Dil.t("Partpit’in ekranını gösteren Android bileşeni bulunamadı.", "The Android component that shows Partpit’s screen was not found.")
                        : String.format(Dil.t("Telefondaki sürüm %d, en az %d gerekiyor.", "Your phone has version %d, at least %d is needed."), version, MIN_WEBVIEW)) + " "
                + Dil.t("Play Store’dan güncelle, sonra Partpit’i yeniden aç.", "Update it from the Play Store, then open Partpit again."), Dil.t("Play Store’u aç", "Open Play Store"), new View.OnClickListener() {
            @Override public void onClick(View v) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
                } catch (ActivityNotFoundException e) {
                    openWeb("https://play.google.com/store/apps/details?id=com.google.android.webview");
                }
            }
        });
    }

    private void showProblem(String title, final String detail) {
        showMessage(title, detail, Dil.t("Yeniden dene", "Try again"), new View.OnClickListener() {
            @Override public void onClick(View v) {
                restarts = 0;
                recreate();
            }
        });
    }

    private void showMessage(String title, final String detail, String action, View.OnClickListener run) {
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        shown = false;
        root.removeAllViews();
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        paint(dark ? "#0f141d" : "#f3f5f9", dark ? "#0f141d" : "#f3f5f9");
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(48), dp(24), dp(24));
        TextView h = new TextView(this), t = new TextView(this);
        h.setText(title);
        h.setTextSize(22);
        h.setTextColor(dark ? 0xffe8ecf4 : 0xff172033);
        t.setText(detail);
        t.setTextSize(16);
        t.setTextIsSelectable(true);
        t.setTextColor(dark ? 0xffb0bacb : 0xff445067);
        t.setPadding(0, dp(12), 0, dp(20));
        Button go = new Button(this), share = new Button(this);
        go.setText(action);
        go.setAllCaps(false);
        go.setOnClickListener(run);
        share.setText(Dil.t("Ayrıntıyı paylaş", "Share details"));
        share.setAllCaps(false);
        share.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Partpit Android 1.4.0, Android "
                        + android.os.Build.VERSION.RELEASE + ", " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n" + detail), null));
            }
        });
        box.addView(h);
        box.addView(t);
        box.addView(go);
        box.addView(share);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        root.addView(s, new FrameLayout.LayoutParams(-1, -1));
    }
}
