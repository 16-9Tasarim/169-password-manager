package com.onaltiyadokuz.passwordmanager;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.autofill.AutofillManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Hands the open vault's logins to the autofill service and brings back passwords it caught. Never logs contents. */
@CapacitorPlugin(name = "PM169Autofill")
public class AutofillPlugin extends Plugin {

    private AutofillStore store;

    @Override
    public void load() {
        store = new AutofillStore(getContext());
    }

    private AutofillManager manager() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? getActivity().getSystemService(AutofillManager.class) : null;
    }

    @PluginMethod
    public void state(PluginCall call) {
        AutofillManager manager = manager();
        boolean supported = manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.isAutofillSupported();
        JSObject result = new JSObject();
        result.put("supported", supported);
        result.put("enabled", supported && manager.hasEnabledAutofillServices());
        result.put("biometry", BiometryPlugin.available(getContext()));
        result.put("saves", supported);
        result.put("chrome", supported ? chrome() : "");
        call.resolve(result);
    }

    @PluginMethod
    public void sync(PluginCall call) {
        try {
            JSArray known = call.getArray("known");
            if (known != null) store.keepOnly(new HashSet<>(known.<String>toList()));
            JSONArray accounts = call.getArray("accounts", new JSArray());
            for (int i = 0; i < accounts.length(); i++) {
                JSONObject account = accounts.getJSONObject(i);
                store.write(account.getString("id"), account.getJSONArray("logins"));
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("autofill_failed");
        }
    }

    @PluginMethod
    public void waiting(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("items", store.waiting());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("autofill_failed");
        }
    }

    @PluginMethod
    public void drop(PluginCall call) {
        try {
            List<String> ids = call.getArray("ids", new JSArray()).toList();
            store.drop(new HashSet<>(ids));
            call.resolve();
        } catch (Exception error) {
            call.reject("autofill_failed");
        }
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.reject("autofill_settings");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve();
        } catch (Exception error) {
            call.reject("autofill_settings");
        }
    }

    /** Chrome fills from another app only after its own switch is on: "on", "off", or "" when Chrome does not say. */
    private String chrome() {
        Uri uri = Uri.parse("content://com.android.chrome.AutofillThirdPartyModeContentProvider/autofill_third_party_mode");
        try (Cursor row = getContext().getContentResolver().query(uri, new String[] { "autofill_third_party_state" }, null, null, null)) {
            if (row == null || !row.moveToFirst()) return "";
            return row.getInt(row.getColumnIndexOrThrow("autofill_third_party_state")) == 1 ? "on" : "off";
        } catch (Exception error) {
            return "";
        }
    }

    @PluginMethod
    public void openChrome(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_APPLICATION_PREFERENCES)
                .addCategory(Intent.CATEGORY_DEFAULT)
                .addCategory(Intent.CATEGORY_APP_BROWSER)
                .addCategory(Intent.CATEGORY_PREFERENCE)
                .setPackage("com.android.chrome"));
            call.resolve();
        } catch (Exception error) {
            call.reject("autofill_settings");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        store.clear();
        call.resolve();
    }
}
