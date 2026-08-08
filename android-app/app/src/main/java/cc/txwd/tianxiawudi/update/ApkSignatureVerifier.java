package cc.txwd.tianxiawudi.update;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Set;

/** Verifies that an archive is a genuine, same-signer update for this installed application. */
final class ApkSignatureVerifier {
    private ApkSignatureVerifier() {
    }

    @SuppressWarnings("deprecation")
    static void verify(
            Context context,
            File apk,
            long expectedVersionCode
    ) throws UpdateException {
        PackageManager packageManager = context.getPackageManager();
        final PackageInfo installed;
        final PackageInfo candidate;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                installed = packageManager.getPackageInfo(
                        context.getPackageName(),
                        PackageManager.GET_SIGNING_CERTIFICATES
                );
                candidate = packageManager.getPackageArchiveInfo(
                        apk.getAbsolutePath(),
                        PackageManager.GET_SIGNING_CERTIFICATES
                );
            } else {
                installed = packageManager.getPackageInfo(
                        context.getPackageName(),
                        PackageManager.GET_SIGNATURES
                );
                candidate = packageManager.getPackageArchiveInfo(
                        apk.getAbsolutePath(),
                        PackageManager.GET_SIGNATURES
                );
            }
        } catch (PackageManager.NameNotFoundException error) {
            throw new UpdateException(
                    UpdateException.Code.PACKAGE_MISMATCH,
                    "无法读取当前应用包信息",
                    error
            );
        }
        if (candidate == null || candidate.packageName == null) {
            throw new UpdateException(
                    UpdateException.Code.PACKAGE_MISMATCH,
                    "下载文件不是有效的安卓安装包"
            );
        }
        if (!context.getPackageName().equals(candidate.packageName)) {
            throw new UpdateException(
                    UpdateException.Code.PACKAGE_MISMATCH,
                    "安装包名称与当前应用不一致"
            );
        }
        if (versionCode(candidate) != expectedVersionCode) {
            throw new UpdateException(
                    UpdateException.Code.VERSION_MISMATCH,
                    "安装包内部版本号与更新清单不一致"
            );
        }

        Set<String> installedSigners;
        Set<String> candidateSigners;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            installedSigners = Api28Impl.signerDigests(installed);
            candidateSigners = Api28Impl.signerDigests(candidate);
        } else {
            installedSigners = signatureDigests(installed.signatures);
            candidateSigners = signatureDigests(candidate.signatures);
        }
        if (installedSigners.isEmpty()
                || candidateSigners.isEmpty()
                || !installedSigners.equals(candidateSigners)) {
            throw new UpdateException(
                    UpdateException.Code.SIGNATURE_MISMATCH,
                    "安装包签名证书与当前应用不一致"
            );
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo packageInfo) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return packageInfo.getLongVersionCode();
        }
        return packageInfo.versionCode;
    }

    private static Set<String> signatureDigests(Signature[] signatures) throws UpdateException {
        Set<String> values = new HashSet<>();
        if (signatures == null) {
            return values;
        }
        final MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException impossible) {
            throw new UpdateException(
                    UpdateException.Code.SIGNATURE_MISMATCH,
                    "设备不支持签名证书校验",
                    impossible
            );
        }
        for (Signature signature : signatures) {
            if (signature == null) {
                continue;
            }
            digest.reset();
            values.add(toHex(digest.digest(signature.toByteArray())));
        }
        return values;
    }

    private static String toHex(byte[] bytes) {
        char[] output = new char[bytes.length * 2];
        char[] alphabet = "0123456789abcdef".toCharArray();
        for (int index = 0; index < bytes.length; index += 1) {
            int value = bytes[index] & 0xff;
            output[index * 2] = alphabet[value >>> 4];
            output[index * 2 + 1] = alphabet[value & 0x0f];
        }
        return new String(output);
    }

    /** Kept in a guarded class so API 26-27 never resolve the API 28 SigningInfo type. */
    @TargetApi(Build.VERSION_CODES.P)
    private static final class Api28Impl {
        private Api28Impl() {
        }

        static Set<String> signerDigests(PackageInfo packageInfo) throws UpdateException {
            if (packageInfo.signingInfo == null) {
                return new HashSet<>();
            }
            // The requested policy is intentionally strict: the APK's active signer set must be
            // identical to the installed app's active signer set. Certificate rotation is not
            // silently accepted unless this client policy is explicitly revised.
            return signatureDigests(
                    packageInfo.signingInfo.getApkContentsSigners()
            );
        }
    }
}
