package com.onaltiyadokuz.passwordmanager;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.OnBackPressedCallback;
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
    }
}
