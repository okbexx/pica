package org.pica.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import com.journeyapps.barcodescanner.ScanOptions;
import java.util.Collections;

@CapacitorPlugin(name = "Pica")
public final class PicaPlugin extends Plugin {
    private SecureStore store;
    private boolean scanning;

    @Override public void load() { store = new SecureStore(getContext()); }

    @Override public Boolean shouldOverrideLoad(Uri url) {
        return !"https".equals(url.getScheme()) || !"localhost".equals(url.getAuthority()) ||
            !("/".equals(url.getPath()) || "/index.html".equals(url.getPath()));
    }

    @PluginMethod public void get(PluginCall call) {
        try {
            String value = store.get(call.getString("key"), call.getString("part"));
            call.resolve(new JSObject().put("value", value));
        } catch (Exception error) { call.reject("无法读取本机数据"); }
    }

    @PluginMethod public void set(PluginCall call) {
        try {
            store.set(call.getString("key"), call.getString("part"), call.getString("value"));
            call.resolve();
        } catch (Exception error) { call.reject("无法保存本机数据"); }
    }

    @PluginMethod public void remove(PluginCall call) {
        try {
            store.remove(call.getString("key"), call.getString("keep"));
            call.resolve();
        } catch (Exception error) { call.reject("无法清除本机数据"); }
    }

    @PluginMethod public void scan(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (scanning) { call.reject("请先完成当前扫码"); return; }
            scanning = true;
            new AlertDialog.Builder(getActivity())
                .setItems(new String[]{"扫描二维码", "从照片选择"}, (dialog, index) -> {
                    try {
                        if (index == 0) {
                            Intent capture = new ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                                .setPrompt("对准电脑上的二维码").setBeepEnabled(false).createScanIntent(getContext());
                            startActivityForResult(call, capture, "cameraResult");
                        } else {
                            PickVisualMediaRequest request = new PickVisualMediaRequest.Builder()
                                .setMediaType(PickVisualMedia.ImageOnly.INSTANCE).build();
                            startActivityForResult(call, new PickVisualMedia().createIntent(getContext(), request), "photoResult");
                        }
                    } catch (Exception error) {
                        scanning = false;
                        call.reject("无法打开扫码，请重试");
                    }
                })
                .setOnCancelListener(dialog -> { scanning = false; call.resolve(new JSObject()); })
                .show();
        });
    }

    @ActivityCallback private void cameraResult(PluginCall call, ActivityResult result) {
        scanning = false;
        if (call == null) return;
        Intent data = result.getData();
        if (data != null && data.getBooleanExtra("MISSING_CAMERA_PERMISSION", false)) {
            call.reject("请允许使用相机，或从照片选择二维码");
        } else {
            String value = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getStringExtra("SCAN_RESULT") : null;
            call.resolve(new JSObject().put("value", value));
        }
    }

    @ActivityCallback private void photoResult(PluginCall call, ActivityResult result) {
        scanning = false;
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        bridge.execute(() -> {
            try {
                var source = ImageDecoder.createSource(getContext().getContentResolver(), data.getData());
                Bitmap image = ImageDecoder.decodeBitmap(source, (decoder, info, ignored) -> {
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    int side = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                    decoder.setTargetSampleSize(Math.max(1, (side + 2047) / 2048));
                });
                int width = image.getWidth(), height = image.getHeight();
                int[] pixels = new int[width * height];
                image.getPixels(pixels, 0, width, 0, 0, width, height);
                image.recycle();
                var bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(width, height, pixels)));
                var qr = new QRCodeReader().decode(bitmap, Collections.singletonMap(DecodeHintType.TRY_HARDER, true));
                call.resolve(new JSObject().put("value", qr.getText()));
            } catch (Exception error) { call.reject("未识别到二维码，请选择清晰的图片"); }
        });
    }
}
