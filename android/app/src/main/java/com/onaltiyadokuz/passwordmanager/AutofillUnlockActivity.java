package com.onaltiyadokuz.passwordmanager;

import android.app.AlertDialog;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.service.autofill.Dataset;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.ListView;
import android.widget.TextView;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.crypto.Cipher;

/** Fingerprint / face check before a login is filled; with no login picked yet, a searchable list after the check. */
@RequiresApi(Build.VERSION_CODES.O)
public class AutofillUnlockActivity extends AppCompatActivity {

    private final boolean tr = BiometryPlugin.turkish();
    private final List<AutofillStore.Login> shown = new ArrayList<>();
    private List<AutofillStore.Login> all = new ArrayList<>();
    private AutofillStore store;
    private String page = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        setResult(RESULT_CANCELED);
        store = new AutofillStore(this);
        page = getIntent().getStringExtra("page") == null ? "" : getIntent().getStringExtra("page");
        String key = getIntent().getStringExtra("key");
        Cipher cipher = BiometryPlugin.available(this) ? store.lockCipher() : null;
        if (cipher == null) {
            tell(tr ? "Önce 169 PM'i aç ve kasanın kilidini bir kez aç." : "Open 169 PM first and unlock your vault once.");
            return;
        }
        BiometryPlugin.ask(this, tr ? "Şifreni doldurmak için" : "To fill your password", cipher, (result) -> {
            all = store.read(result.getCryptoObject().getCipher());
            all.sort((a, b) -> a.label().compareToIgnoreCase(b.label()));
            if (key == null || key.isEmpty()) {
                list();
                return;
            }
            for (AutofillStore.Login login : all) {
                if (login.key().equals(key)) {
                    fill(login);
                    return;
                }
            }
            finish();
        }, (code) -> finish());
    }

    private void tell(String text) {
        new AlertDialog.Builder(this).setTitle("169 Password Manager").setMessage(text)
            .setPositiveButton(tr ? "Tamam" : "OK", null).setOnDismissListener((dialog) -> finish()).show();
    }

    private void list() {
        if (all.isEmpty()) {
            tell(tr ? "Burada doldurulacak kayıt yok." : "There is nothing to fill yet.");
            return;
        }
        setContentView(R.layout.autofill_pick);
        // Stay clear of the status bar, the camera hole, the bottom bar and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.autofill_root), (root, all) -> {
            Insets free = all.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            root.setPadding(free.left, free.top, free.right, free.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(findViewById(R.id.autofill_root));
        ListView view = findViewById(R.id.autofill_list);
        BaseAdapter rows = new BaseAdapter() {
            @Override
            public int getCount() {
                return shown.size();
            }

            @Override
            public Object getItem(int at) {
                return shown.get(at);
            }

            @Override
            public long getItemId(int at) {
                return at;
            }

            @Override
            public View getView(int at, View old, ViewGroup parent) {
                View row = old != null ? old : getLayoutInflater().inflate(R.layout.autofill_row, parent, false);
                AutofillStore.Login login = shown.get(at);
                ((TextView) row.findViewById(R.id.autofill_title)).setText(login.title());
                ((TextView) row.findViewById(R.id.autofill_detail)).setText(login.detail());
                return row;
            }
        };
        filter("");
        view.setAdapter(rows);
        view.setOnItemClickListener((parent, row, at, id) -> pick(shown.get(at)));
        EditText search = findViewById(R.id.autofill_search);
        search.setHint(tr ? "Ara" : "Search");
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence text, int start, int count, int after) {}

            @Override
            public void onTextChanged(CharSequence text, int start, int before, int count) {
                filter(text.toString());
                rows.notifyDataSetChanged();
            }

            @Override
            public void afterTextChanged(Editable text) {}
        });
    }

    private void filter(String text) {
        String word = text.toLowerCase(Locale.getDefault()).trim();
        shown.clear();
        for (int pass = 0; pass < 2; pass++) {
            for (AutofillStore.Login login : all) {
                boolean hit = word.isEmpty() || (login.label() + " " + login.user + " " + login.hosts).toLowerCase(Locale.getDefault()).contains(word);
                if (hit && store.fits(page, login) == (pass == 0)) shown.add(login);
            }
        }
    }

    private void pick(AutofillStore.Login login) {
        if (store.fits(page, login)) {
            fill(login);
            return;
        }
        // Filling a record in a place it was not saved for is how phishing works: ask first.
        boolean app = page.startsWith(AutofillStore.APP);
        String place = app ? page.substring(AutofillStore.APP.length()) : page;
        new AlertDialog.Builder(this).setTitle(place)
            .setMessage(app
                ? (tr ? "Bu kayıt bu uygulamaya doldurulsun mu? Seçimin bu uygulama için hatırlanır." : "Fill this login in this app? Your choice is remembered for this app.")
                : (tr ? "Bu kayıt bu site için kaydedilmemiş. Yine de doldurulsun mu?" : "This login was not saved for this site. Fill it anyway?"))
            .setNegativeButton(tr ? "Vazgeç" : "Cancel", null)
            .setPositiveButton(tr ? "Doldur" : "Fill", (dialog, which) -> {
                store.choose(page, login);
                fill(login);
            }).show();
    }

    @SuppressWarnings("deprecation")
    private void fill(AutofillStore.Login login) {
        Dataset.Builder data = new Dataset.Builder(VaultAutofillService.row(getPackageName(), login.title(), login.detail()));
        AutofillId user = getIntent().getParcelableExtra("user");
        ArrayList<AutofillId> passwords = getIntent().getParcelableArrayListExtra("passwords");
        if (user != null) data.setValue(user, AutofillValue.forText(login.user));
        // Several password boxes mean "change password": only the first one is the present password.
        if (passwords != null && !passwords.isEmpty()) data.setValue(passwords.get(0), AutofillValue.forText(login.pass));
        // A page with a user name box may be followed by a password page (two-step sign-in): that one gets this same account.
        if (user != null) AutofillStore.remember(page, login, passwords != null && !passwords.isEmpty()); else AutofillStore.forgetPending();
        setResult(RESULT_OK, new Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, data.build()));
        finish();
    }
}
