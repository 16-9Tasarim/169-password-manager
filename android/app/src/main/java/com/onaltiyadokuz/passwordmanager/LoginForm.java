package com.onaltiyadokuz.passwordmanager;

import android.app.assist.AssistStructure;
import android.os.Build;
import android.text.InputType;
import android.util.Pair;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillId;
import androidx.annotation.RequiresApi;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** The user name and password boxes of the screen another app shows. */
@RequiresApi(Build.VERSION_CODES.O)
final class LoginForm {

    /** Only a real browser may say which site it shows; any other app could simply lie about it. */
    private static final Set<String> BROWSERS = new HashSet<>(Arrays.asList(
        "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary", "org.mozilla.firefox", "org.mozilla.firefox_beta",
        "org.mozilla.fenix", "org.mozilla.focus", "com.microsoft.emmx", "com.microsoft.emmx.beta", "com.brave.browser", "com.brave.browser_beta",
        "com.opera.browser", "com.opera.mini.native", "com.opera.gx", "com.sec.android.app.sbrowser", "com.sec.android.app.sbrowser.beta",
        "com.vivaldi.browser", "com.duckduckgo.mobile.android", "com.yandex.browser", "com.huawei.browser", "com.mi.globalbrowser"));
    private static final Pattern USER = Pattern.compile("user|e-?mail|e-?posta|login|kullan[ıi]c[ıi]|hesap|account|telefon|phone", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern FRESH = Pattern.compile("\\bnew\\b|new.?pass|yeni", Pattern.CASE_INSENSITIVE);
    private static final Pattern PASS = Pattern.compile("pass(word)?|parola|[şs]ifre", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern CODE = Pattern.compile("otp|totp|2fa|one.?time|sms|do[ğg]rulama|verif", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final class Box {
        AutofillId id;
        String site = "";
        String text = "";
        String about = "";
        boolean pass;
        boolean fresh;
        boolean user;
        boolean focused;
    }

    private final List<Box> boxes = new ArrayList<>();
    String page = "";
    String owner = "";
    AutofillId user;
    final List<AutofillId> passwords = new ArrayList<>();
    String userText = "";
    String passText = "";

    static LoginForm read(AssistStructure structure) {
        LoginForm form = new LoginForm();
        form.owner = structure.getActivityComponent() == null ? "" : structure.getActivityComponent().getPackageName();
        for (int i = 0; i < structure.getWindowNodeCount(); i++) form.walk(structure.getWindowNodeAt(i).getRootViewNode(), "");
        form.pick();
        return form;
    }

    boolean empty() {
        return page.isEmpty() || (user == null && passwords.isEmpty());
    }

    private void walk(AssistStructure.ViewNode node, String site) {
        if (node.getWebDomain() != null && !node.getWebDomain().isEmpty()) site = AutofillStore.clean(node.getWebDomain());
        if (node.getAutofillId() != null && node.getAutofillType() == View.AUTOFILL_TYPE_TEXT && node.getVisibility() == View.VISIBLE) box(node, site);
        for (int i = 0; i < node.getChildCount(); i++) walk(node.getChildAt(i), site);
    }

    private void box(AssistStructure.ViewNode node, String site) {
        StringBuilder about = new StringBuilder();
        String htmlType = "";
        String tag = "";
        ViewStructure.HtmlInfo html = node.getHtmlInfo();
        if (html != null) {
            tag = html.getTag().toLowerCase(Locale.ROOT);
            if (html.getAttributes() != null) for (Pair<String, String> row : html.getAttributes()) {
                if (row.first == null || row.second == null) continue;
                if ("type".equals(row.first)) htmlType = row.second.toLowerCase(Locale.ROOT);
                if (Arrays.asList("name", "id", "autocomplete", "placeholder", "aria-label", "label").contains(row.first)) about.append(' ').append(row.second);
            }
        }
        String[] hints = node.getAutofillHints();
        if (hints != null) for (String hint : hints) about.append(' ').append(hint);
        if (node.getHint() != null) about.append(' ').append(node.getHint());
        if (node.getIdEntry() != null) about.append(' ').append(node.getIdEntry());
        int input = node.getInputType();
        int kind = input & (InputType.TYPE_MASK_CLASS | InputType.TYPE_MASK_VARIATION);
        boolean secret = "password".equals(htmlType)
            || kind == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD)
            || kind == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD)
            || kind == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) && PASS.matcher(about).find()
            || kind == (InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        Box box = new Box();
        box.id = node.getAutofillId();
        box.site = site;
        box.about = about.toString();
        box.focused = node.isFocused();
        if (node.getAutofillValue() != null && node.getAutofillValue().isText()) box.text = node.getAutofillValue().getTextValue().toString();
        else if (node.getText() != null) box.text = node.getText().toString();
        if (CODE.matcher(box.about).find()) return;
        box.pass = secret || hasHint(hints, "password") || hasHint(hints, "newPassword");
        box.fresh = box.pass && (hasHint(hints, "newPassword") || FRESH.matcher(box.about).find());
        boolean mail = kind == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS) || kind == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS);
        box.user = !box.pass && (mail || "email".equals(htmlType) || USER.matcher(box.about).find());
        if (box.pass || (input & InputType.TYPE_MASK_CLASS) != 0 || !tag.isEmpty()) boxes.add(box);
    }

    private static boolean hasHint(String[] hints, String want) {
        if (hints != null) for (String hint : hints) if (want.equalsIgnoreCase(hint)) return true;
        return false;
    }

    private void pick() {
        // One site at a time: a frame from another site never gets, or gives away, a password of this one.
        Box lead = null;
        for (Box box : boxes) if (box.focused && (box.pass || box.user)) lead = box;
        if (lead == null) for (Box box : boxes) if (box.pass && lead == null) lead = box;
        if (lead == null) for (Box box : boxes) if (box.user && lead == null) lead = box;
        if (lead == null) return;
        if (BROWSERS.contains(owner)) page = lead.site; else page = owner.isEmpty() ? "" : AutofillStore.APP + owner;
        List<Box> secrets = new ArrayList<>();
        Box before = null;
        Box named = null;
        for (Box box : boxes) {
            if (!box.site.equals(lead.site)) continue;
            if (box.pass) secrets.add(box);
            else if (box.user && named == null) named = box;
            else if (secrets.isEmpty() && !box.user) before = box;
        }
        Box who = named != null ? named : secrets.isEmpty() ? null : before;
        if (who != null) {
            user = who.id;
            userText = who.text;
        }
        for (Box box : secrets) passwords.add(box.id);
        passText = submitted(secrets);
    }

    /** Change-password screens show old, new and repeat boxes: take the new one, never the old one. */
    private static String submitted(List<Box> secrets) {
        List<Box> full = new ArrayList<>();
        for (Box box : secrets) if (!box.text.isEmpty()) full.add(box);
        if (full.isEmpty()) return "";
        for (Box box : full) if (box.fresh) return box.text;
        for (int i = 0; i < full.size(); i++) for (int j = i + 1; j < full.size(); j++) if (full.get(i).text.equals(full.get(j).text)) return full.get(i).text;
        return full.get(full.size() - 1).text;
    }
}
