package org.pica.companion;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override protected void onCreate(Bundle state) {
        registerPlugin(PicaPlugin.class);
        registerPlugin(UpdatePlugin.class);
        super.onCreate(state);
        EdgeToEdge.enable(this);
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, window) -> {
            Insets area = window.getInsets(WindowInsetsCompat.Type.systemBars() |
                WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(area.left, area.top, area.right, area.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
