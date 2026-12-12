package org.pica.companion;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Objects;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

final class SecureStore {
    private static final String ALIAS = "pica.companion";
    private final File directory;
    private SecretKey secret;

    SecureStore(Context context) {
        directory = new File(context.getNoBackupFilesDir(), "companion");
    }

    private SecretKey key() throws Exception {
        if (secret != null) return secret;
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        secret = (SecretKey) keys.getKey(ALIAS, null);
        if (secret == null) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            secret = generator.generateKey();
        }
        return secret;
    }

    private String prefix(String key) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getBytes(UTF_8));
        return Base64.encodeToString(hash, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING) + ".";
    }

    private File file(String key, String part) throws Exception {
        if (!part.matches("index|[a-f0-9-]{36}\\.[0-9]+")) throw new IllegalArgumentException();
        return new File(directory, prefix(key) + part);
    }

    String get(String name, String part) throws Exception {
        File file = file(name, part);
        if (!file.exists()) return null;
        byte[] data = Files.readAllBytes(file.toPath());
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, 12));
        cipher.updateAAD(file.getName().getBytes(UTF_8));
        return new String(cipher.doFinal(data, 12, data.length - 12), UTF_8);
    }

    void set(String name, String part, String value) throws Exception {
        File file = file(name, part);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(file.getName().getBytes(UTF_8));
        byte[] encrypted = cipher.doFinal(value.getBytes(UTF_8));
        Files.createDirectories(directory.toPath());
        File pending = new File(directory, file.getName() + ".pending");
        try {
            try (FileOutputStream out = new FileOutputStream(pending)) {
                out.write(cipher.getIV());
                out.write(encrypted);
                out.getFD().sync();
            }
            Files.move(pending.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(pending.toPath());
        }
    }

    void remove(String name, String keep) throws Exception {
        if (!directory.exists()) return;
        String prefix = prefix(name);
        for (File file : Objects.requireNonNull(directory.listFiles())) {
            String id = file.getName();
            if (!id.startsWith(prefix)) continue;
            if (keep != null && (id.equals(prefix + "index") || id.startsWith(prefix + keep + "."))) continue;
            Files.deleteIfExists(file.toPath());
        }
    }
}
