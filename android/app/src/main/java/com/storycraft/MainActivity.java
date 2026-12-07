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
 * When the keyboard is open the page is shortened to sit above it.
 */
public class MainActivity extends BridgeActivity {
    private int top, bottom;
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
            // Shrink the page's frame (not just the WebView's padding, which the page ignores) so it ends at the
            // top of the keyboard; the page then scrolls the box being typed in into view.
            // Only act when something really changed, so the page is resized once per keyboard open or close.
            View frame = (View) v.getParent();
            int padBottom = keyboard ? ime.bottom : 0;
            if (frame.getPaddingBottom() != padBottom || frame.getPaddingLeft() != bars.left || frame.getPaddingRight() != bars.right)
                frame.setPadding(bars.left, 0, bars.right, padBottom);
            int newBottom = keyboard ? 0 : bars.bottom;
            if (keyboard != keyboardUp || top != bars.top || bottom != newBottom) {
                keyboardUp = keyboard; top = bars.top; bottom = newBottom;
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
        String js = "document.documentElement.style.setProperty('--safe-top','" + Math.round(top / d) + "px');"
            + "document.documentElement.style.setProperty('--safe-bottom','" + Math.round(bottom / d) + "px');"
            + "window.dispatchEvent(new CustomEvent('nativekeyboard',{detail:" + keyboardUp + "}));";
        web.post(() -> web.evaluateJavascript(js, null));
    }
}
