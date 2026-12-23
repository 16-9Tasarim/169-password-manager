package com.onaltiyadokuz.passwordmanager;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Fingerprint / face unlock. The secret is encrypted with a key that Android releases only for one approved use. */
@CapacitorPlugin(name = "PM169Biometry")
public class BiometryPlugin extends Plugin {

    interface Approved {
        void run(BiometricPrompt.AuthenticationResult result) throws Exception;
    }

    interface Refused {
        void run(String code);
    }

    static boolean available(Context context) {
        return BiometricManager.from(context).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    static boolean turkish() {
        return "tr".equals(Locale.getDefault().getLanguage());
    }

    /** Main thread only. */
    static void ask(FragmentActivity activity, String title, Cipher cipher, Approved approved, Refused refused) {
        BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                try {
                    approved.run(result);
                } catch (Exception error) {
                    refused.run("biometric_failed");
                }
            }

            @Override
            public void onAuthenticationError(int code, @NonNull CharSequence text) {
                refused.run(name(code));
            }
        });
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle("169 Password Manager")
            .setSubtitle(title)
            .setNegativeButtonText(turkish() ? "Vazgeç" : "Cancel")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .setConfirmationRequired(false)
            .build();
        prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
    }

    private static String name(int code) {
        switch (code) {
            case BiometricPrompt.ERROR_USER_CANCELED:
            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
            case BiometricPrompt.ERROR_CANCELED:
            case BiometricPrompt.ERROR_TIMEOUT:
                return "biometric_cancelled";
            case BiometricPrompt.ERROR_LOCKOUT:
            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                return "biometric_phone_lockout";
            case BiometricPrompt.ERROR_NO_BIOMETRICS:
            case BiometricPrompt.ERROR_HW_NOT_PRESENT:
            case BiometricPrompt.ERROR_HW_UNAVAILABLE:
            case BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL:
                return "biometric_phone_off";
            default:
                return "biometric_failed";
        }
    }

    private SharedPreferences store() {
        return getContext().getSharedPreferences("pm169.biometry", Context.MODE_PRIVATE);
    }

    private static String alias(String key) {
        return "pm169.bio." + key.toLowerCase(Locale.ROOT);
    }

    private static KeyStore keys() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }

    private void forget(String key) {
        store().edit().remove(alias(key)).apply();
        try {
            keys().deleteEntry(alias(key));
        } catch (Exception ignored) {
            // Nothing to delete.
        }
    }

    private void onMain(PluginCall call, Approval work) {
        getActivity().runOnUiThread(() -> {
            try {
                work.run();
            } catch (Exception error) {
                call.reject("biometric_failed");
            }
        });
    }

    private interface Approval {
        void run() throws Exception;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", available(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void save(PluginCall call) {
        String key = call.getString("key", "");
        String secret = call.getString("secret", "");
        if (key.isEmpty() || secret.isEmpty()) {
            call.reject("biometric_failed");
            return;
        }
        if (!available(getContext())) {
            call.reject("biometric_phone_off");
            return;
        }
        onMain(call, () -> {
            KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            maker.init(new KeyGenParameterSpec.Builder(alias(key), KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true)
                .build());
            // A new key makes the earlier copy useless, so drop that copy first.
            store().edit().remove(alias(key)).apply();
            SecretKey fresh = maker.generateKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, fresh);
            ask(getActivity(), call.getString("reason", ""), cipher, (result) -> {
                Cipher open = result.getCryptoObject().getCipher();
                byte[] sealed = open.doFinal(secret.getBytes(StandardCharsets.UTF_8));
                String row = Base64.encodeToString(open.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(sealed, Base64.NO_WRAP);
                store().edit().putString(alias(key), row).apply();
                call.resolve();
            }, (code) -> {
                forget(key);
                call.reject(code);
            });
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        String key = call.getString("key", "");
        String row = store().getString(alias(key), "");
        if (key.isEmpty() || row.isEmpty()) {
            call.reject("biometric_unenrolled");
            return;
        }
        if (!available(getContext())) {
            call.reject("biometric_phone_off");
            return;
        }
        onMain(call, () -> {
            String[] parts = row.split("\\.");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            try {
                java.security.Key saved = keys().getKey(alias(key), null);
                if (saved == null) throw new KeyPermanentlyInvalidatedException();
                cipher.init(Cipher.DECRYPT_MODE, saved, new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            } catch (KeyPermanentlyInvalidatedException error) {
                // A fingerprint was added or removed on the phone: the vault password is needed once.
                forget(key);
                call.reject("biometric_unenrolled");
                return;
            }
            ask(getActivity(), call.getString("reason", ""), cipher, (result) -> {
                byte[] secret = result.getCryptoObject().getCipher().doFinal(Base64.decode(parts[1], Base64.NO_WRAP));
                JSObject answer = new JSObject();
                answer.put("secret", new String(secret, StandardCharsets.UTF_8));
                call.resolve(answer);
            }, call::reject);
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        forget(call.getString("key", ""));
        call.resolve();
    }
}
