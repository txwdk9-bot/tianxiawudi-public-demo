package cc.txwd.tianxiawudi.nativecore.crypto;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Encrypted storage for proxy endpoints and credentials.
 *
 * <p>The AES key is generated inside Android Keystore and is not exportable. The encrypted
 * preferences file is excluded from Android cloud backup because restored ciphertext cannot be
 * decrypted with a different device key. This store intentionally does not log plaintext,
 * ciphertext, profile JSON, usernames, or passwords.</p>
 */
public final class SecureConfigStore {
    public static final String PREFERENCES_NAME = "secure_proxy_config";

    private static final String KEY_ALIAS = "cc.txwd.tianxiawudi.proxy_config.v1";
    private static final String KEY_STORE = "AndroidKeyStore";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final String PROFILE_PREFIX = "profile.";
    private static final String ACTIVE_PROFILE = "active_profile";
    private static final String VALUE_VERSION = "v1";
    private static final int GCM_TAG_BITS = 128;

    private final SharedPreferences preferences;
    private final Object lock = new Object();

    public SecureConfigStore(Context context) {
        preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE);
    }

    public void saveProfile(ProxyProfile profile) throws SecureConfigException {
        String storageKey = PROFILE_PREFIX + profile.getId();
        try {
            String plaintext = profile.toJson().toString();
            String encrypted = encrypt(storageKey, plaintext);
            synchronized (lock) {
                if (!preferences.edit().putString(storageKey, encrypted).commit()) {
                    throw new SecureConfigException("Unable to persist encrypted proxy profile");
                }
            }
        } catch (JSONException | GeneralSecurityException error) {
            throw new SecureConfigException("Unable to encrypt proxy profile", error);
        }
    }

    public ProxyProfile loadProfile(String profileId) throws SecureConfigException {
        String storageKey = PROFILE_PREFIX + profileId;
        String encrypted;
        synchronized (lock) {
            encrypted = preferences.getString(storageKey, null);
        }
        if (encrypted == null) {
            return null;
        }
        try {
            return ProxyProfile.fromJson(new JSONObject(decrypt(storageKey, encrypted)));
        } catch (GeneralSecurityException | JSONException | IllegalArgumentException error) {
            throw new SecureConfigException(
                    "Encrypted proxy profile is invalid or cannot be decrypted",
                    error
            );
        }
    }

    public List<String> listProfileIds() {
        List<String> ids = new ArrayList<>();
        synchronized (lock) {
            for (Map.Entry<String, ?> entry : preferences.getAll().entrySet()) {
                String key = entry.getKey();
                if (key.startsWith(PROFILE_PREFIX)) {
                    ids.add(key.substring(PROFILE_PREFIX.length()));
                }
            }
        }
        Collections.sort(ids);
        return Collections.unmodifiableList(ids);
    }

    public void deleteProfile(String profileId) throws SecureConfigException {
        String storageKey = PROFILE_PREFIX + profileId;
        synchronized (lock) {
            SharedPreferences.Editor editor = preferences.edit().remove(storageKey);
            try {
                String activeId = loadActiveProfileIdLocked();
                if (profileId.equals(activeId)) {
                    editor.remove(ACTIVE_PROFILE);
                }
            } catch (GeneralSecurityException error) {
                throw new SecureConfigException("Unable to inspect active proxy profile", error);
            }
            if (!editor.commit()) {
                throw new SecureConfigException("Unable to delete encrypted proxy profile");
            }
        }
    }

    public void setActiveProfileId(String profileId) throws SecureConfigException {
        String storageKey = PROFILE_PREFIX + profileId;
        synchronized (lock) {
            if (!preferences.contains(storageKey)) {
                throw new SecureConfigException("Active proxy profile does not exist");
            }
            try {
                String encrypted = encrypt(ACTIVE_PROFILE, profileId);
                if (!preferences.edit().putString(ACTIVE_PROFILE, encrypted).commit()) {
                    throw new SecureConfigException("Unable to persist active proxy profile");
                }
            } catch (GeneralSecurityException error) {
                throw new SecureConfigException("Unable to encrypt active proxy profile", error);
            }
        }
    }

    public String loadActiveProfileId() throws SecureConfigException {
        synchronized (lock) {
            try {
                return loadActiveProfileIdLocked();
            } catch (GeneralSecurityException error) {
                throw new SecureConfigException(
                        "Unable to decrypt active proxy profile",
                        error
                );
            }
        }
    }

    public ProxyProfile loadActiveProfile() throws SecureConfigException {
        String profileId = loadActiveProfileId();
        return profileId.isEmpty() ? null : loadProfile(profileId);
    }

    private String loadActiveProfileIdLocked() throws GeneralSecurityException {
        String encrypted = preferences.getString(ACTIVE_PROFILE, null);
        return encrypted == null ? "" : decrypt(ACTIVE_PROFILE, encrypted);
    }

    private String encrypt(String storageKey, String plaintext)
            throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        cipher.updateAAD(storageKey.getBytes(StandardCharsets.UTF_8));
        byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return VALUE_VERSION
                + ":"
                + Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                + ":"
                + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
    }

    private String decrypt(String storageKey, String encoded)
            throws GeneralSecurityException {
        String[] parts = encoded.split(":", 3);
        if (parts.length != 3 || !VALUE_VERSION.equals(parts[0])) {
            throw new GeneralSecurityException("Unsupported encrypted value version");
        }
        byte[] iv;
        byte[] ciphertext;
        try {
            iv = Base64.decode(parts[1], Base64.NO_WRAP);
            ciphertext = Base64.decode(parts[2], Base64.NO_WRAP);
        } catch (IllegalArgumentException error) {
            throw new GeneralSecurityException("Encrypted value is malformed", error);
        }
        if (iv.length != 12) {
            throw new GeneralSecurityException("Encrypted value has an invalid IV");
        }

        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(
                Cipher.DECRYPT_MODE,
                getOrCreateKey(),
                new GCMParameterSpec(GCM_TAG_BITS, iv)
        );
        cipher.updateAAD(storageKey.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
    }

    private SecretKey getOrCreateKey() throws GeneralSecurityException {
        KeyStore keyStore = KeyStore.getInstance(KEY_STORE);
        try {
            keyStore.load(null);
        } catch (IOException error) {
            throw new GeneralSecurityException("Unable to open Android Keystore", error);
        }
        if (keyStore.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
            if (!(entry instanceof KeyStore.SecretKeyEntry)) {
                throw new GeneralSecurityException("Unexpected Android Keystore entry type");
            }
            return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
        }

        KeyGenerator generator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                KEY_STORE
        );
        generator.init(
                new KeyGenParameterSpec.Builder(
                        KEY_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
                )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .setRandomizedEncryptionRequired(true)
                        .build()
        );
        return generator.generateKey();
    }
}
