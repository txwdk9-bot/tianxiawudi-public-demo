package cc.txwd.tianxiawudi.nativecore.importer;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.multi.GenericMultipleBarcodeReader;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local-only QR recognition for the offline bootstrap screen. */
public final class QrCodeRecognizer {
    public interface Callback {
        void onSuccess(String value);
        void onFailure(String message);
    }

    private static final int MAX_PIXELS = 12_000_000;
    private static final int MAX_VALUE_LENGTH = 8_192;
    private final Context context;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public QrCodeRecognizer(Context context) {
        this.context = context.getApplicationContext();
    }

    public void recognize(Uri source, Callback callback) {
        executor.execute(() -> {
            try {
                Bitmap bitmap = decodeBitmap(source);
                if (bitmap == null) throw new IllegalArgumentException("无法读取这张图片");
                String value = decodeBest(bitmap);
                bitmap.recycle();
                if (value.isEmpty()) {
                    fail(callback, "没有识别到可导入的节点二维码");
                } else {
                    context.getMainExecutor().execute(() -> callback.onSuccess(value));
                }
            } catch (Exception error) {
                fail(callback, "没有识别到可导入的节点二维码");
            } finally {
                executor.shutdown();
            }
        });
    }

    private Bitmap decodeBitmap(Uri source) throws Exception {
        Bitmap decoded;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            decoded = ImageDecoder.decodeBitmap(
                    ImageDecoder.createSource(context.getContentResolver(), source),
                    (decoder, info, ignored) -> {
                        int width = info.getSize().getWidth();
                        int height = info.getSize().getHeight();
                        long pixels = (long) width * height;
                        if (pixels > MAX_PIXELS) {
                            double scale = Math.sqrt(MAX_PIXELS / (double) pixels);
                            decoder.setTargetSize(
                                    Math.max(1, (int) (width * scale)),
                                    Math.max(1, (int) (height * scale))
                            );
                        }
                        decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    }
            );
        } else {
            decoded = MediaStore.Images.Media.getBitmap(context.getContentResolver(), source);
        }
        if (decoded.getConfig() == Bitmap.Config.ARGB_8888) return decoded;
        Bitmap copy = decoded.copy(Bitmap.Config.ARGB_8888, false);
        decoded.recycle();
        return copy;
    }

    private String decodeBest(Bitmap bitmap) throws Exception {
        int width = bitmap.getWidth();
        int height = bitmap.getHeight();
        int[] pixels = new int[width * height];
        bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
        LuminanceSource source = new RGBLuminanceSource(width, height, pixels);
        BinaryBitmap binary = new BinaryBitmap(new HybridBinarizer(source));
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, Collections.singletonList(BarcodeFormat.QR_CODE));
        Result[] results;
        try {
            MultiFormatReader reader = new MultiFormatReader();
            reader.setHints(hints);
            results = new GenericMultipleBarcodeReader(reader).decodeMultiple(binary, hints);
        } catch (Exception ignored) {
            MultiFormatReader reader = new MultiFormatReader();
            reader.setHints(hints);
            results = new Result[]{reader.decodeWithState(binary)};
        }
        String fallback = "";
        for (Result result : results) {
            String candidate = sanitize(result == null ? "" : result.getText());
            if (candidate.isEmpty()) continue;
            String lower = candidate.toLowerCase(Locale.US);
            if (lower.startsWith("vless://")
                    || lower.startsWith("socks5://")
                    || lower.startsWith("socks5h://")
                    || lower.startsWith("http://")
                    || lower.startsWith("https://")) {
                return candidate;
            }
            if (fallback.isEmpty()) fallback = candidate;
        }
        return fallback;
    }

    private static String sanitize(String value) {
        String trimmed = value == null ? "" : value.trim();
        if (trimmed.length() > MAX_VALUE_LENGTH || trimmed.indexOf('\u0000') >= 0) return "";
        return trimmed;
    }

    private void fail(Callback callback, String message) {
        context.getMainExecutor().execute(() -> callback.onFailure(message));
    }
}
