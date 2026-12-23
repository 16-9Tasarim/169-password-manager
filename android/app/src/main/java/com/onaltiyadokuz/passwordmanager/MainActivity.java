package com.onaltiyadokuz.passwordmanager;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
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
    }
}
