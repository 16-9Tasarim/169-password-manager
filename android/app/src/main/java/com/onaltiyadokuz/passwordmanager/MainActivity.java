package com.onaltiyadokuz.passwordmanager;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(EkipGooglePlugin.class);
        registerPlugin(BiometryPlugin.class);
        registerPlugin(AutofillPlugin.class);
        super.onCreate(savedInstanceState);
        // The vault's own boxes (master password!) are never offered to any autofill service.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getBridge().getWebView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
        // Hide vault contents in the "recent apps" list.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false);
        }
        // v1.2.64: back presses the close button of the window on top (add / edit windows save on that).
        // Only when nothing is open does it leave, and then the app stays in the background as before.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript("Boolean(window.pm169Back && window.pm169Back())", (handled) -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });
        followKeyboard();
    }

    /**
     * v1.2.68: the keyboard plugin measures the keyboard only when it slides in or out. Keyboards also grow while open
     * (the row with suggested words), and then they covered the lowest lines of the page. After every layout the page is
     * made to end exactly where the keyboard starts.
     */
    private void followKeyboard() {
        final View root = getWindow().getDecorView();
        final ViewGroup content = findViewById(android.R.id.content);
        final View page = content.getChildAt(0);
        final View web = getBridge().getWebView();
        final int[] at = new int[2];
        root.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(root);
            if (insets == null) return;
            ViewGroup.LayoutParams size = page.getLayoutParams();
            if (!insets.isVisible(WindowInsetsCompat.Type.ime())) {
                if (size.height > 0) { size.height = ViewGroup.LayoutParams.MATCH_PARENT; page.requestLayout(); }
                return;
            }
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            if (keyboard <= 0) return;
            web.getLocationInWindow(at);
            int over = at[1] + web.getHeight() - (root.getHeight() - keyboard);
            int wanted = page.getHeight() - over;
            if (Math.abs(over) < 2 || wanted < 200 || wanted == size.height) return;
            size.height = wanted;
            page.requestLayout();
        });
    }
}
