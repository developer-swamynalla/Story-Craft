package com.storycraft;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * Full screen like the native app: the app draws behind the status and navigation bars, and the bar sizes are
 * handed to the page as --safe-top / --safe-bottom (the page pads its top bar and bottom bar with them).
 * When the keyboard opens, the page is NOT resized (resizing the WebView makes Android re-draw the whole page, which
 * is what made the screen jerk). The keyboard height is handed to the page as --kb instead; the page's screens and
 * popups end above it, and only the box being typed in is scrolled into view if it would be hidden.
 */
public class MainActivity extends BridgeActivity {
    private int top, bottom, kb;
    private boolean keyboardUp;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleDrivePlugin.class);
        registerPlugin(SystemBarsPlugin.class);
        registerPlugin(DictationPlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);

        WebView web = getBridge().getWebView();
        // Smoother scrolling and swiping: keep off-screen parts drawn, no grey edge glow, no zoom.
        web.getSettings().setOffscreenPreRaster(true);
        web.getSettings().setSupportZoom(false);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        ViewCompat.setOnApplyWindowInsetsListener(web, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            boolean keyboard = insets.isVisible(WindowInsetsCompat.Type.ime());
            // Side bars (landscape) still pad the frame; that only changes on rotation. The bottom is never padded.
            View frame = (View) v.getParent();
            if (frame.getPaddingBottom() != 0 || frame.getPaddingLeft() != bars.left || frame.getPaddingRight() != bars.right)
                frame.setPadding(bars.left, 0, bars.right, 0);
            int newBottom = keyboard ? 0 : bars.bottom;
            int newKb = keyboard ? Math.max(0, ime.bottom) : 0;
            // Only tell the page when something really changed, so it reacts once per keyboard open or close.
            if (keyboard != keyboardUp || top != bars.top || bottom != newBottom || kb != newKb) {
                keyboardUp = keyboard; top = bars.top; bottom = newBottom; kb = newKb;
                push();
            }
            return WindowInsetsCompat.CONSUMED;
        });
        getBridge().addWebViewListener(new WebViewListener() {
            @Override public void onPageLoaded(WebView webView) { push(); }
        });
    }

    private void push() {
        WebView web = getBridge().getWebView();
        float d = getResources().getDisplayMetrics().density;
        long kbPx = Math.round(kb / d);
        String js = "(function(){var s=document.documentElement.style;"
            + "s.setProperty('--safe-top','" + Math.round(top / d) + "px');"
            + "s.setProperty('--safe-bottom','" + Math.round(bottom / d) + "px');"
            + "s.setProperty('--kb','" + kbPx + "px');"
            + "window.dispatchEvent(new CustomEvent('nativekeyboard',{detail:{up:" + keyboardUp + ",height:" + kbPx + "}}));})()";
        web.post(() -> web.evaluateJavascript(js, null));
    }
}
