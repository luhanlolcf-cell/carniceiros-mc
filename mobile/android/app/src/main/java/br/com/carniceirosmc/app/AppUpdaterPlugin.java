package br.com.carniceirosmc.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private void onMain(Runnable action) {
        android.app.Activity activity = getBridge() == null ? null : getBridge().getActivity();
        if (activity != null) activity.runOnUiThread(action);
        else action.run();
    }

    @PluginMethod
    public void state(PluginCall call) {
        JSObject out = new JSObject();
        out.put("pending", Bundles.pendingBuild(getContext()));
        out.put("confirmed", Bundles.confirmedBuild(getContext()));
        out.put("serverPath", getBridge().getServerBasePath());
        call.resolve(out);
    }

    // Baixa e prepara o pacote; a troca de diretório só acontece em apply(), para a UI avisar antes.
    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url", "");
        final String sha256 = call.getString("sha256", "");
        final long build = call.getLong("build", 0L);
        if (!url.startsWith("https://")) { call.reject("bundle_url_invalid"); return; }
        if (sha256.length() != 64 || build <= 0) { call.reject("bundle_args_invalid"); return; }
        if (build == Bundles.confirmedBuild(getContext())) { call.resolve(new JSObject().put("ok", true).put("skipped", true)); return; }
        final java.util.concurrent.ExecutorService executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        executor.execute(() -> {
            try {
                File dir = Bundles.install(getContext(), url, sha256.toLowerCase(), build);
                Bundles.markPending(getContext(), build);
                Bundles.setServerPathPref(getContext(), dir.getAbsolutePath());
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("build", build);
                out.put("path", dir.getAbsolutePath());
                onMain(() -> call.resolve(out));
            } catch (Exception error) {
                String code = error.getMessage() == null ? "bundle_install_failed" : error.getMessage();
                onMain(() -> call.reject(code));
            } finally {
                executor.shutdown();
            }
        });
    }

    @PluginMethod
    public void apply(PluginCall call) {
        long pending = Bundles.pendingBuild(getContext());
        long confirmed = Bundles.confirmedBuild(getContext());
        File dir = Bundles.bundleDir(getContext(), pending > 0 ? pending : confirmed);
        if ((pending <= 0 && confirmed <= 0) || !new File(dir, "index.html").isFile()) {
            call.reject("bundle_not_installed");
            return;
        }
        Bundles.setServerPathPref(getContext(), dir.getAbsolutePath());
        onMain(() -> getBridge().setServerBasePath(dir.getAbsolutePath()));
        call.resolve(new JSObject().put("ok", true).put("reloading", true));
    }

    // A interface confirma que o pacote novo abriu: ele vira o padrão e os antigos saem do aparelho.
    @PluginMethod
    public void confirm(PluginCall call) {
        Bundles.confirmPending(getContext());
        long confirmed = Bundles.confirmedBuild(getContext());
        if (confirmed > 0) Bundles.keepOnly(getContext(), confirmed);
        call.resolve(new JSObject().put("ok", true).put("confirmed", confirmed));
    }
}
