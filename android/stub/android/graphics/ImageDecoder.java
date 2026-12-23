package android.graphics;

import android.content.ContentResolver;
import android.net.Uri;
import android.util.Size;
import java.io.IOException;

/** Yalnızca derleme için: API 28 sınıfının kullandığımız imzaları. APK'ya girmez. */
public final class ImageDecoder {
    public static final int ALLOCATOR_SOFTWARE = 1;
    public static class Source { }
    public static class ImageInfo { public Size getSize() { return null; } }
    public interface OnHeaderDecodedListener { void onHeaderDecoded(ImageDecoder decoder, ImageInfo info, Source source); }
    public static Source createSource(ContentResolver cr, Uri uri) { return null; }
    public static Bitmap decodeBitmap(Source src, OnHeaderDecodedListener l) throws IOException { return null; }
    public void setAllocator(int a) { }
    public void setTargetSampleSize(int n) { }
}
