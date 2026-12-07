package com.storycraft;

import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Phone-side controls the native Story Craft had: bar icon colours that follow the theme, full screen while
 * writing, keeping the screen on, and the launcher icon that follows the colour palette.
 */
@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {
    private static final String[] PALETTES = { "EMERALD", "GOLD", "SAPPHIRE", "RUBY", "VIOLET", "SLATE" };
    private String wantedIcon = null;

    private WindowInsetsControllerCompat controller() {
        return WindowCompat.getInsetsController(getActivity().getWindow(), getActivity().getWindow().getDecorView());
    }

    @PluginMethod
    public void setStyle(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            controller().setAppearanceLightStatusBars(!dark);
            controller().setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }

    @PluginMethod
    public void immersive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            WindowInsetsControllerCompat c = controller();
            if (on) {
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsetsCompat.Type.systemBars());
            } else c.show(WindowInsetsCompat.Type.systemBars());
            call.resolve();
        });
    }

    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /** Remembers the palette; the icon is switched when the user leaves the app, as in the native app. */
    @PluginMethod
    public void setIcon(PluginCall call) {
        wantedIcon = call.getString("palette", "EMERALD");
        call.resolve();
    }

    private static String alias(String p) {
        return "com.cinemastudio.app.Launcher" + p.charAt(0) + p.substring(1).toLowerCase();
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        String want = wantedIcon;
        if (want == null) return;
        PackageManager pm = getContext().getPackageManager();
        try {
            for (String p : PALETTES) {
                ComponentName cn = new ComponentName(getContext(), alias(p));
                int state = p.equals(want) ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
                int now = pm.getComponentEnabledSetting(cn);
                boolean enabledNow = now == PackageManager.COMPONENT_ENABLED_STATE_ENABLED || (now == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && p.equals("EMERALD"));
                if (enabledNow != p.equals(want)) pm.setComponentEnabledSetting(cn, state, PackageManager.DONT_KILL_APP);
            }
        } catch (Exception ignored) { }
    }
}
