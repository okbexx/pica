package org.pica.companion;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.file.Files;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name = "PicaUpdates")
public final class UpdatePlugin extends Plugin {
    private record Release(int code, String name, String notes, URI url, String sha256) {}
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean installing = new AtomicBoolean();
    private Release available;
    private File verified;

    private static URI https(String address) throws IOException {
        URI uri = URI.create(address);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null || uri.getFragment() != null) {
            throw new IOException();
        }
        return uri;
    }

    private static void download(URI uri, OutputStream out, int limit) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) uri.toURL().openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(30_000);
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        try {
            if (connection.getResponseCode() != 200) throw new IOException();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[65536];
                int size;
                while ((size = in.read(buffer)) != -1) {
                    limit -= size;
                    if (limit < 0) throw new IOException();
                    out.write(buffer, 0, size);
                }
            }
        } finally { connection.disconnect(); }
    }

    private static Release latest() throws Exception {
        if (BuildConfig.UPDATE_URL.isEmpty()) return null;
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        download(https(BuildConfig.UPDATE_URL), body, 128 * 1024);
        JSONObject json = new JSONObject(new String(body.toByteArray(), UTF_8));
        if (!(json.get("versionCode") instanceof Integer code) || code < 1 ||
            !(json.get("versionName") instanceof String name) || name.trim().isEmpty() ||
            !(json.get("changelog") instanceof String notes) ||
            !(json.get("sha256") instanceof String sha256) || !sha256.matches("[a-f0-9]{64}")) throw new IOException();
        URI url = https(json.getString("apkUrl"));
        return code > BuildConfig.VERSION_CODE ? new Release(code, name, notes, url, sha256) : null;
    }

    @PluginMethod public void checkUpdate(PluginCall call) {
        worker.execute(() -> {
            available = null;
            try {
                available = latest();
                JSObject result = new JSObject();
                if (available != null) {
                    result.put("update", new JSObject().put("versionCode", available.code())
                        .put("versionName", available.name()).put("changelog", available.notes()));
                }
                call.resolve(result);
            } catch (Exception error) { call.reject("暂时无法检查更新"); }
        });
    }

    private boolean matches(File apk, Release release) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        try (var in = new DigestInputStream(Files.newInputStream(apk.toPath()), hash)) {
            byte[] buffer = new byte[65536];
            while (in.read(buffer) != -1) { /* 逐块核对已落盘的安装包 */ }
        }
        StringBuilder digest = new StringBuilder();
        for (byte b : hash.digest()) digest.append(String.format("%02x", b));
        if (!digest.toString().equals(release.sha256())) return false;

        PackageManager manager = getContext().getPackageManager();
        PackageInfo current = manager.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
        PackageInfo next = manager.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
        if (next == null || next.signingInfo == null || !current.packageName.equals(next.packageName) ||
            next.getLongVersionCode() <= current.getLongVersionCode() || next.getLongVersionCode() != release.code() ||
            !release.name().equals(next.versionName)) return false;
        var trusted = new HashSet<>(Arrays.asList(current.signingInfo.getApkContentsSigners()));
        return !trusted.isEmpty() && trusted.equals(new HashSet<>(Arrays.asList(next.signingInfo.getApkContentsSigners())));
    }

    @PluginMethod public void installUpdate(PluginCall call) {
        if (!installing.compareAndSet(false, true)) { call.reject("正在准备安装"); return; }
        worker.execute(() -> {
            Release release = available;
            if (release == null || call.getInt("versionCode", -1) != release.code()) {
                reject(call, "请重新检查更新");
                return;
            }
            File folder = new File(getContext().getCacheDir(), "updates");
            File apk = new File(folder, release.sha256() + ".apk");
            try {
                Files.createDirectories(folder.toPath());
                if (!apk.exists() || !matches(apk, release)) {
                    try (OutputStream out = Files.newOutputStream(apk.toPath())) {
                        download(release.url(), out, 256 * 1024 * 1024);
                    }
                    if (!matches(apk, release)) {
                        apk.delete();
                        reject(call, "安装包校验失败，已停止更新");
                        return;
                    }
                }
                getActivity().runOnUiThread(() -> {
                    verified = apk;
                    openInstaller(call, true);
                });
            } catch (Exception error) {
                apk.delete();
                reject(call, "无法下载或校验安装包，请重试");
            }
        });
    }

    private void reject(PluginCall call, String message) {
        installing.set(false);
        call.reject(message);
    }

    @ActivityCallback private void permissionResult(PluginCall call, ActivityResult result) {
        if (call != null) openInstaller(call, false);
    }

    private void openInstaller(PluginCall call, boolean request) {
        try {
            if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                if (request) {
                    Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                    startActivityForResult(call, settings, "permissionResult");
                } else reject(call, "未获得系统安装权限");
                return;
            }
            if (verified == null || !verified.isFile()) { reject(call, "请重新下载安装包"); return; }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".updates", verified);
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            installing.set(false);
            call.resolve();
        } catch (Exception error) { reject(call, "无法打开系统安装器"); }
    }

    @Override protected void handleOnDestroy() { worker.shutdownNow(); }
}
