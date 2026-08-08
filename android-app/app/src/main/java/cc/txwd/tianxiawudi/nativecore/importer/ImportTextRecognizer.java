package cc.txwd.tianxiawudi.nativecore.importer;

import android.content.Context;
import android.net.Uri;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.IOException;

/**
 * Small, on-device-only OCR adapter for provider portal screenshots. It never
 * uploads an image, writes OCR text to disk, or logs configuration values.
 */
public final class ImportTextRecognizer {
    public interface Callback {
        void onSuccess(String text);

        void onFailure();
    }

    private static final int MAX_TEXT_CHARS = 24 * 1024;
    private final Context context;

    public ImportTextRecognizer(Context context) {
        this.context = context.getApplicationContext();
    }

    public void recognize(Uri source, Callback callback) {
        final InputImage image;
        try {
            image = InputImage.fromFilePath(context, source);
        } catch (IOException | RuntimeException error) {
            callback.onFailure();
            return;
        }

        TextRecognizer latin = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        TextRecognizer chinese = TextRecognition.getClient(
                new ChineseTextRecognizerOptions.Builder().build()
        );
        latin.process(image)
                .addOnSuccessListener(latinText -> chinese.process(image)
                        .addOnSuccessListener(chineseText -> {
                            latin.close();
                            chinese.close();
                            String text = combine(latinText, chineseText);
                            if (text.isEmpty()) {
                                callback.onFailure();
                            } else {
                                callback.onSuccess(text);
                            }
                        })
                        .addOnFailureListener(error -> {
                            latin.close();
                            chinese.close();
                            String text = limit(latinText.getText());
                            if (text.isEmpty()) {
                                callback.onFailure();
                            } else {
                                callback.onSuccess(text);
                            }
                        }))
                .addOnFailureListener(error -> {
                    latin.close();
                    chinese.process(image)
                            .addOnSuccessListener(chineseText -> {
                                chinese.close();
                                String text = limit(chineseText.getText());
                                if (text.isEmpty()) {
                                    callback.onFailure();
                                } else {
                                    callback.onSuccess(text);
                                }
                            })
                            .addOnFailureListener(ignored -> {
                                chinese.close();
                                callback.onFailure();
                            });
                });
    }

    private static String combine(Text latin, Text chinese) {
        String latinText = limit(latin.getText());
        String chineseText = limit(chinese.getText());
        if (latinText.isEmpty()) return chineseText;
        if (chineseText.isEmpty() || latinText.equals(chineseText)) return latinText;
        return limit(latinText + "\n" + chineseText);
    }

    private static String limit(String value) {
        if (value == null) return "";
        String cleaned = value.replace("\u0000", "").trim();
        return cleaned.length() > MAX_TEXT_CHARS
                ? cleaned.substring(0, MAX_TEXT_CHARS)
                : cleaned;
    }
}
