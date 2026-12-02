package br.com.carniceirosmc.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.KeyStore;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Cofre do token de sessão do aparelho: chave no Android Keystore (nunca sai do hardware) e
 * texto cifrado em SharedPreferences. Sem dependência de biblioteca extra.
 */
@CapacitorPlugin(name = "DeviceVault")
public class DeviceVaultPlugin extends Plugin {
    private static final String PREFS = "CmcDeviceVault";
    private static final String KEY_TOKEN = "tokenCipher";
    private static final String KEY_ALIAS = "br.com.carniceirosmc.app.vault";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private SecretKey key() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        KeyStore.Entry existing = keyStore.getEntry(KEY_ALIAS, null);
        if (existing instanceof KeyStore.SecretKeyEntry) return ((KeyStore.SecretKeyEntry) existing).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    @PluginMethod
    public void load(PluginCall call) {
        JSObject out = new JSObject();
        out.put("token", null);
        String stored = getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getString(KEY_TOKEN, null);
        if (stored == null) { call.resolve(out); return; }
        try {
            byte[] blob = Base64.decode(stored, Base64.NO_WRAP);
            byte[] iv = new byte[12];
            System.arraycopy(blob, 0, iv, 0, 12);
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(blob, 12, blob.length - 12);
            out.put("token", new String(plain, java.nio.charset.StandardCharsets.UTF_8));
            call.resolve(out);
        } catch (Exception error) {
            // Chave perdida ou conteúdo corrompido: o cofre abre vazio e o usuário entra de novo.
            clearStored();
            call.resolve(out);
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        String token = call.getString("token", "");
        if (token.length() < 43 || token.length() > 128) { call.reject("vault_token_invalid"); return; }
        try {
            byte[] iv = new byte[12];
            new SecureRandom().nextBytes(iv);
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            byte[] cipherText = cipher.doFinal(token.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            byte[] blob = new byte[iv.length + cipherText.length];
            System.arraycopy(iv, 0, blob, 0, iv.length);
            System.arraycopy(cipherText, 0, blob, iv.length, cipherText.length);
            clearStored();
            getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit()
                .putString(KEY_TOKEN, Base64.encodeToString(blob, Base64.NO_WRAP)).apply();
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception error) {
            call.reject("vault_unavailable");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        clearStored();
        call.resolve(new JSObject().put("ok", true));
    }

    private void clearStored() {
        getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit().remove(KEY_TOKEN).apply();
    }
}
