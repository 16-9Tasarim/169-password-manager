package com.onaltiyadokuz.passwordmanager;

import android.app.PendingIntent;
import android.app.assist.AssistStructure;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Process;
import android.service.autofill.AutofillService;
import android.service.autofill.Dataset;
import android.service.autofill.FillCallback;
import android.service.autofill.FillContext;
import android.service.autofill.FillRequest;
import android.service.autofill.FillResponse;
import android.service.autofill.SaveCallback;
import android.service.autofill.SaveInfo;
import android.service.autofill.SaveRequest;
import android.view.autofill.AutofillId;
import android.widget.RemoteViews;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** Offers saved logins in other apps and sites and catches changed passwords. No password leaves here before a fingerprint / face check. */
@RequiresApi(Build.VERSION_CODES.O)
public class VaultAutofillService extends AutofillService {

    private static final AtomicInteger NEXT = new AtomicInteger(1);

    @Override
    public void onFillRequest(@NonNull FillRequest request, @NonNull CancellationSignal signal, @NonNull FillCallback callback) {
        try {
            List<FillContext> contexts = request.getFillContexts();
            AssistStructure structure = contexts.get(contexts.size() - 1).getStructure();
            LoginForm form = LoginForm.read(structure);
            if (form.empty() || offLimits(form.owner)) {
                callback.onSuccess(null);
                return;
            }
            boolean tr = BiometryPlugin.turkish();
            AutofillStore store = new AutofillStore(this);
            List<AutofillStore.Login> index = store.index();
            ArrayList<AutofillId> passwords = new ArrayList<>(form.passwords);
            FillResponse.Builder response = new FillResponse.Builder();
            int shown = 0;
            // Second page of a two-step sign-in: the account just chosen on the first page, filled at once.
            AutofillStore.Pending pending = passwords.isEmpty() ? null : AutofillStore.pendingFor(form.page);
            AutofillStore.Login waiting = pending == null ? null : pending.login;
            String chosen = tr ? "Az önce seçtiğin hesap" : "The account you just chose";
            if (waiting != null && pending.ask) {
                response.addDataset(offer(form, passwords, waiting.title(), chosen, waiting.key()));
                shown++;
            } else if (waiting != null) {
                Dataset.Builder now = new Dataset.Builder(row(getPackageName(), waiting.title(), chosen));
                if (form.user != null) now.setValue(form.user, android.view.autofill.AutofillValue.forText(waiting.user));
                now.setValue(passwords.get(0), android.view.autofill.AutofillValue.forText(waiting.pass));
                response.addDataset(now.build());
                shown++;
            }
            // The page already names an account (typed, or carried over from the page before): that one goes first.
            if (!form.userText.isEmpty()) index.sort((a, b) -> Boolean.compare(b.user.equalsIgnoreCase(form.userText), a.user.equalsIgnoreCase(form.userText)));
            for (AutofillStore.Login login : index) {
                if (shown >= 5 || !store.fits(form.page, login)) continue;
                if (waiting != null && waiting.key().equals(login.key())) continue;
                response.addDataset(offer(form, passwords, login.title(), login.detail(), login.key()));
                shown++;
            }
            response.addDataset(offer(form, passwords, "169 Password Manager", tr ? "Kasada ara…" : "Search the vault…", ""));
            if (!form.passwords.isEmpty()) {
                SaveInfo.Builder save = new SaveInfo.Builder(SaveInfo.SAVE_DATA_TYPE_PASSWORD | SaveInfo.SAVE_DATA_TYPE_USERNAME, new AutofillId[] { form.passwords.get(form.passwords.size() - 1) });
                List<AutofillId> rest = new ArrayList<>(form.passwords.subList(0, form.passwords.size() - 1));
                if (form.user != null) rest.add(form.user);
                if (!rest.isEmpty()) save.setOptionalIds(rest.toArray(new AutofillId[0]));
                save.setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE);
                response.setSaveInfo(save.build());
            }
            callback.onSuccess(response.build());
        } catch (Exception error) {
            callback.onSuccess(null);
        }
    }

    /** The vault itself and the phone's own screens: the phone's lock code must never be offered for saving. */
    private boolean offLimits(String owner) {
        if (owner.isEmpty() || getPackageName().equals(owner) || "android".equals(owner)) return true;
        if ("com.android.settings".equals(owner) || "com.android.systemui".equals(owner)) return true;
        try {
            return getPackageManager().getApplicationInfo(owner, 0).uid % 100000 == Process.SYSTEM_UID;
        } catch (Exception hidden) {
            return false;
        }
    }

    private Dataset offer(LoginForm form, ArrayList<AutofillId> passwords, String title, String detail, String key) {
        RemoteViews row = row(getPackageName(), title, detail);
        Intent intent = new Intent(this, AutofillUnlockActivity.class)
            .putExtra("page", form.page)
            .putExtra("key", key)
            .putExtra("user", form.user)
            .putParcelableArrayListExtra("passwords", passwords);
        int flags = PendingIntent.FLAG_CANCEL_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        IntentSender sender = PendingIntent.getActivity(this, NEXT.getAndIncrement(), intent, flags).getIntentSender();
        Dataset.Builder data = new Dataset.Builder(row).setAuthentication(sender);
        if (form.user != null) data.setValue(form.user, null);
        for (AutofillId id : passwords) data.setValue(id, null);
        return data.build();
    }

    static RemoteViews row(String owner, String title, String detail) {
        RemoteViews row = new RemoteViews(owner, R.layout.autofill_row);
        row.setTextViewText(R.id.autofill_title, title);
        row.setTextViewText(R.id.autofill_detail, detail);
        return row;
    }

    @Override
    public void onSaveRequest(@NonNull SaveRequest request, @NonNull SaveCallback callback) {
        boolean tr = BiometryPlugin.turkish();
        try {
            String page = "";
            String user = "";
            String pass = "";
            for (FillContext context : request.getFillContexts()) {
                LoginForm form = LoginForm.read(context.getStructure());
                if (form.empty() || offLimits(form.owner)) continue;
                if (!page.isEmpty() && !page.equals(form.page)) {
                    user = "";
                    pass = "";
                }
                page = form.page;
                if (!form.userText.isEmpty()) user = form.userText;
                if (!form.passText.isEmpty()) pass = form.passText;
            }
            if (!page.isEmpty() && !pass.isEmpty() && new AutofillStore(this).caught(page, title(page), user, pass)) {
                Toast.makeText(this, tr ? "Alındı. Kaydın tamamlanması için 169 PM'i aç." : "Caught. Open 169 PM to finish saving.", Toast.LENGTH_LONG).show();
            }
            callback.onSuccess();
        } catch (Exception error) {
            callback.onFailure(tr ? "Şifre 169 PM'e kaydedilemedi." : "The password could not be saved to 169 PM.");
        }
    }

    private String title(String page) {
        if (!page.startsWith(AutofillStore.APP)) return page;
        String owner = page.substring(AutofillStore.APP.length());
        try {
            return getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(owner, 0)).toString();
        } catch (Exception hidden) {
            return owner;
        }
    }
}
