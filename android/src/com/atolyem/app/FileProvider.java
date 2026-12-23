package com.atolyem.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;

/**
 * Saklanan bir dosyayı kullanıcının seçtiği başka bir uygulamaya açar (Aç, Paylaş) ve kameranın
 * çektiği fotoğrafı yazacağı yeri verir. İzin yalnızca o dosya ve o uygulama içindir.
 */
public final class FileProvider extends ContentProvider {
    static final String AUTHORITY = "com.atolyem.app.dosya";
    private static final String DATA = "veri", CAMERA = "kamera";

    static File cameraDir(Context c) { return new File(c.getCacheDir(), "kamera"); }

    /** rel: veri klasörüne göre yol, örneğin "dosyalar/12/şema.png". */
    static Uri forData(String rel) {
        Uri.Builder b = new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(DATA);
        for (String s : rel.split("/")) b.appendPath(s);
        return b.build();
    }

    static Uri forCamera(String name) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(CAMERA).appendPath(name).build();
    }

    private File file(Uri uri) throws FileNotFoundException {
        List<String> parts = uri.getPathSegments();
        if (parts.size() < 2) throw new FileNotFoundException("yok");
        File base = CAMERA.equals(parts.get(0)) ? cameraDir(getContext())
                : DATA.equals(parts.get(0)) ? new File(Core.dataDir(getContext()), "dosyalar") : null;
        if (base == null) throw new FileNotFoundException("yok");
        int from = 1;
        if (DATA.equals(parts.get(0))) {
            if (!"dosyalar".equals(parts.get(1))) throw new FileNotFoundException("yok");
            from = 2;
        }
        File f = base;
        for (int i = from; i < parts.size(); i++) f = new File(f, parts.get(i));
        try { // klasörün dışına çıkan yol kabul edilmez
            if (!f.getCanonicalPath().startsWith(base.getCanonicalPath() + File.separator)) throw new FileNotFoundException("yok");
        } catch (IOException e) {
            throw new FileNotFoundException("yok");
        }
        return f;
    }

    static String typeOf(String name) {
        int dot = name.lastIndexOf('.');
        String t = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase());
        return t == null ? "application/octet-stream" : t;
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) {
        String n = uri.getLastPathSegment();
        return n == null ? null : typeOf(n);
    }

    @Override public Cursor query(Uri uri, String[] projection, String sel, String[] args, String order) {
        File f;
        try { f = file(uri); } catch (FileNotFoundException e) { return null; }
        if (projection == null) projection = new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor c = new MatrixCursor(projection, 1);
        Object[] row = new Object[projection.length];
        for (int i = 0; i < projection.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(projection[i])) row[i] = f.getName();
            else if (OpenableColumns.SIZE.equals(projection[i])) row[i] = f.length();
        }
        c.addRow(row);
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int update(Uri uri, ContentValues v, String sel, String[] args) { return 0; }
    @Override public int delete(Uri uri, String sel, String[] args) { return 0; }
}
