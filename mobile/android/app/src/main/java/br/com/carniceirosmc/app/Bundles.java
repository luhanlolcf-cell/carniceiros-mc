package br.com.carniceirosmc.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Pacotes de bundle do WebView: download, verificação, extração e escolha do que abrir no próximo boot.
 * O APK guarda em Preferences o pacote instalado (pending) e o último boot confirmado (confirmed).
 */
public final class Bundles {
    public static final String TAG = "CmcBundles";
    // Mesmas chaves que o plugin WebView do Capacitor usa para servir um diretório local.
    private static final String CAP_PREFS = "CapWebViewSettings";
    private static final String CAP_SERVER_PATH = "serverBasePath";
    private static final String STATE_PREFS = "CmcAppUpdater";
    private static final String KEY_PENDING = "pendingBuild";
    private static final String KEY_CONFIRMED = "confirmedBuild";
    private static final String KEY_PENDING_BOOTS = "pendingBoots";
    private static final int MAX_PENDING_BOOTS = 2;
    private static final long MAX_ZIP_BYTES = 25L * 1024 * 1024;
    private static final long MAX_UNZIP_BYTES = 80L * 1024 * 1024;
    private static final int MAX_ENTRIES = 2000;

    private Bundles() {}

    private static SharedPreferences state(Context context) {
        return context.getSharedPreferences(STATE_PREFS, Context.MODE_PRIVATE);
    }

    public static File root(Context context) {
        File dir = new File(context.getFilesDir(), "app-bundles");
        if (!dir.exists() && !dir.mkdirs()) Log.w(TAG, "não foi possível criar " + dir.getAbsolutePath());
        return dir;
    }

    public static File bundleDir(Context context, long build) {
        return new File(root(context), "b" + build);
    }

    public static long pendingBuild(Context context) { return state(context).getLong(KEY_PENDING, 0L); }

    public static long confirmedBuild(Context context) { return state(context).getLong(KEY_CONFIRMED, 0L); }

    public static void markPending(Context context, long build) {
        state(context).edit().putLong(KEY_PENDING, build).remove(KEY_PENDING_BOOTS).apply();
    }

    public static void confirmPending(Context context) {
        long pending = pendingBuild(context);
        if (pending <= 0) return;
        state(context).edit().putLong(KEY_CONFIRMED, pending).remove(KEY_PENDING).remove(KEY_PENDING_BOOTS).apply();
    }

    // Só o pacote confirmado fica no aparelho: os anteriores são apagados junto do temporário de download.
    public static void keepOnly(Context context, long build) {
        File[] dirs = root(context).listFiles();
        if (dirs == null) return;
        for (File dir : dirs) {
            if (dir.isDirectory() && !dir.getName().equals("b" + build)) deleteRecursive(dir);
            else if (dir.isFile()) deleteRecursive(dir);
        }
    }

    private static boolean hasIndexHtml(File dir) {
        return dir != null && new File(dir, "index.html").isFile();
    }

    /**
     * Escolhe o diretório servido antes de o Capacitor carregar a página.
     * Pacote novo precisa de um boot confirmado pela interface; sem confirmação por dois aberturas
     * seguidas (tela branca), o app volta para o último pacote bom ou para o bundle embutido no APK.
     */
    public static String resolveServerPath(Context context) {
        SharedPreferences prefs = state(context);
        long pending = prefs.getLong(KEY_PENDING, 0L);
        long confirmed = prefs.getLong(KEY_CONFIRMED, 0L);
        long target = confirmed;
        if (pending > 0 && pending != confirmed) {
            File dir = bundleDir(context, pending);
            int boots = prefs.getInt(KEY_PENDING_BOOTS, 0) + 1;
            if (!hasIndexHtml(dir)) {
                Log.w(TAG, "pacote " + pending + " sem index.html: descartado");
                deleteRecursive(dir);
                prefs.edit().remove(KEY_PENDING).remove(KEY_PENDING_BOOTS).apply();
            } else if (boots > MAX_PENDING_BOOTS) {
                Log.w(TAG, "pacote " + pending + " nunca confirmou: voltando para " + confirmed);
                prefs.edit().remove(KEY_PENDING).remove(KEY_PENDING_BOOTS).apply();
            } else {
                target = pending;
                prefs.edit().putInt(KEY_PENDING_BOOTS, boots).apply();
            }
        }
        File dir = target > 0 ? bundleDir(context, target) : null;
        if (!hasIndexHtml(dir)) {
            prefs.edit().remove(KEY_PENDING).remove(KEY_CONFIRMED).remove(KEY_PENDING_BOOTS).apply();
            return null;
        }
        return dir.getAbsolutePath();
    }

    /** Chamado no onCreate da Activity, antes de super.onCreate: é assim que o bundle certo pinta de primeira. */
    public static void applyOnLaunch(Context context) {
        String path = resolveServerPath(context);
        SharedPreferences.Editor cap = context.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit();
        if (path == null) cap.remove(CAP_SERVER_PATH);
        else cap.putString(CAP_SERVER_PATH, path);
        cap.apply();
    }

    public static void setServerPathPref(Context context, String path) {
        SharedPreferences.Editor cap = context.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit();
        if (path == null) cap.remove(CAP_SERVER_PATH);
        else cap.putString(CAP_SERVER_PATH, path);
        cap.apply();
    }

    /** Baixa o zip, confere o SHA-256 e extrai em <files>/app-bundles/b<build>. Retorna o diretório pronto. */
    public static File install(Context context, String url, String expectedSha256, long build) throws Exception {
        File dir = bundleDir(context, build);
        File staging = new File(root(context), "tmp" + build);
        deleteRecursive(staging);
        if (!staging.mkdirs()) throw new IllegalStateException("unzip_dir_failed");
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        long total = 0L;
        java.net.HttpURLConnection connection = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(60000);
        connection.setRequestProperty("Accept", "application/zip");
        try {
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) throw new IllegalStateException("download_http_" + code);
            try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(new File(staging, "bundle.zip"))) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_ZIP_BYTES) throw new IllegalStateException("zip_too_large");
                    digest.update(buffer, 0, read);
                    out.write(buffer, 0, read);
                }
            }
        } finally {
            connection.disconnect();
        }
        if (!toHex(digest.digest()).equalsIgnoreCase(expectedSha256)) throw new IllegalStateException("checksum_mismatch");

        File zip = new File(staging, "bundle.zip");
        long extracted = 0L;
        int entries = 0;
        try (ZipInputStream zin = new ZipInputStream(new java.io.FileInputStream(zip))) {
            ZipEntry entry;
            while ((entry = zin.getNextEntry()) != null) {
                if (++entries > MAX_ENTRIES) throw new IllegalStateException("too_many_entries");
                File target = safeChild(staging, entry.getName());
                if (entry.isDirectory()) {
                    if (!target.isDirectory() && !target.mkdirs()) throw new IllegalStateException("unzip_dir_failed");
                    continue;
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IllegalStateException("unzip_dir_failed");
                try (FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = zin.read(buffer)) != -1) {
                        extracted += read;
                        if (extracted > MAX_UNZIP_BYTES) throw new IllegalStateException("unzip_too_large");
                        out.write(buffer, 0, read);
                    }
                }
            }
        }
        if (!hasIndexHtml(staging)) throw new IllegalStateException("bundle_sem_index");
        deleteRecursive(dir);
        if (!staging.renameTo(dir)) {
            deleteRecursive(staging);
            throw new IllegalStateException("bundle_rename_failed");
        }
        // O zip baixado não pode entrar no diretório servido: senão o bundle passa a carregar a si mesmo.
        deleteRecursive(new File(dir, "bundle.zip"));
        return dir;
    }

    // Rejeita travessia de caminho e nomes absolutos dentro do zip.
    private static File safeChild(File base, String name) {
        String clean = name.replace('\\', '/').replaceAll("/+", "/");
        if (clean.startsWith("/") || clean.contains("../") || clean.equals("..") || clean.contains(":")) {
            throw new IllegalStateException("bundle_path_rejected");
        }
        File target = new File(base, clean);
        String basePath = base.getAbsolutePath();
        String targetPath = target.getAbsolutePath();
        if (!targetPath.equals(basePath) && !targetPath.startsWith(basePath + File.separator)) {
            throw new IllegalStateException("bundle_path_rejected");
        }
        return target;
    }

    public static void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursive(child);
        if (!file.delete()) Log.w(TAG, "não conseguiu apagar " + file.getAbsolutePath());
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(java.util.Locale.ROOT, "%02x", b));
        return sb.toString();
    }
}
