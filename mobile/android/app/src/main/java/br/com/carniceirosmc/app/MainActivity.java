package br.com.carniceirosmc.app;

import android.graphics.Color;
import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle savedInstanceState) {
        // Antes de super.onCreate: o Capacitor escolhe o diretório servido durante a criação da bridge.
        Bundles.applyOnLaunch(this);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(DeviceVaultPlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#020203"));
        getWindow().setNavigationBarColor(Color.parseColor("#020203"));
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }
}
