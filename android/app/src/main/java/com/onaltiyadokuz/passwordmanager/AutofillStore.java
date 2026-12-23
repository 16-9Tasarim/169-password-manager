package com.onaltiyadokuz.passwordmanager;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.MGF1ParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Logins for other apps and sites; this phone only, never backed up.
 * Passwords are sealed to a "box" key. The box key itself opens only with a key that Android releases for one use after
 * a fingerprint / face check. The index (names, sites, user names; no passwords) and caught passwords use a second
 * Android key that never leaves the phone.
 */
final class AutofillStore {

    static final String APP = "androidapp://";
    private static final String LOCK = "pm169.autofill.lock";
    private static final String LOCAL = "pm169.autofill.local";
    private static final String DATA = "data|";
    private static final String INDEX = "index|";
    private static final String INBOX = "inbox|";
    private static final String CHOSEN = "chosen|";
    private static final OAEPParameterSpec OAEP = new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);

    static final class Login {
        final String account;
        final String id;
        final String name;
        final String user;
        final String pass;
        final List<String> hosts = new ArrayList<>();
        final int mark;

        Login(String account, JSONObject row) {
            this.account = account;
            id = row.optString("id");
            name = row.optString("name");
            user = row.optString("user");
            pass = row.optString("pass");
            mark = row.optInt("mark", -1);
            JSONArray list = row.optJSONArray("hosts");
            for (int i = 0; list != null && i < list.length(); i++) hosts.add(list.optString(i));
        }

        String key() {
            return account + "|" + id;
        }

        String label() {
            return !name.isEmpty() ? name : hosts.isEmpty() ? user : hosts.get(0);
        }

        /** v1.2.45: one style for every row: the account (user name) first, the record's name below it. */
        String title() {
            return !user.isEmpty() ? user : label();
        }

        String detail() {
            return !user.isEmpty() ? label() : "";
        }
    }

    /**
     * v1.2.45: two-step sign-in pages (Google, Microsoft…: user name first, password on the next page).
     * After a fingerprint-approved fill of only a user name, that one login's password waits in memory for at most
     * two minutes, for the same site only. Never written to disk. (Android does not say whether an offer was tapped,
     * so it is not dropped on the first offer: the page may ask again, e.g. after a wrong-account tap.)
     * Google's first page also carries a hidden password box, which some browsers report like a real one. Such a page
     * cannot be told from an ordinary one-step page, so there `ask` stays true: the account comes first on the next
     * page, but its password still needs a fingerprint.
     */
    static final class Pending {
        final String page;
        final Login login;
        final boolean ask;
        final long at;

        Pending(String page, Login login, boolean ask) {
            this.page = page;
            this.login = login;
            this.ask = ask;
            at = android.os.SystemClock.elapsedRealtime();
        }
    }

    private static Pending pending;
    static final long PENDING_MS = 120_000;

    static synchronized void remember(String page, Login login, boolean ask) {
        pending = page.isEmpty() || login.pass.isEmpty() ? null : new Pending(page, login, ask);
    }

    /** The waiting login for this page; null when none, too old, or another site. */
    static synchronized Pending pendingFor(String page) {
        Pending row = pending;
        if (row == null) return null;
        if (android.os.SystemClock.elapsedRealtime() - row.at > PENDING_MS) {
            pending = null;
            return null;
        }
        return sameSite(page, row.page) ? row : null;
    }

    static synchronized void forgetPending() {
        pending = null;
    }

    private final SharedPreferences prefs;

    AutofillStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences("pm169.autofill", Context.MODE_PRIVATE);
    }

    // ---- small helpers

    private static String b64(byte[] raw) {
        return Base64.encodeToString(raw, Base64.NO_WRAP);
    }

    private static byte[] raw(String text) {
        return Base64.decode(text, Base64.NO_WRAP);
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static String gcmSeal(java.security.Key key, byte[] plain, String bound) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD(bytes(bound));
        byte[] sealed = cipher.doFinal(plain);
        return b64(cipher.getIV()) + "." + b64(sealed);
    }

    private static byte[] gcmOpen(java.security.Key key, String iv, String sealed, String bound) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, raw(iv)));
        cipher.updateAAD(bytes(bound));
        return cipher.doFinal(raw(sealed));
    }

    private static String seal(PublicKey to, byte[] plain, String bound) throws Exception {
        byte[] once = new byte[32];
        new SecureRandom().nextBytes(once);
        Cipher wrap = Cipher.getInstance("RSA/ECB/OAEPPadding");
        wrap.init(Cipher.ENCRYPT_MODE, to, OAEP);
        return b64(wrap.doFinal(once)) + "." + gcmSeal(new SecretKeySpec(once, "AES"), plain, bound);
    }

    private static byte[] open(Cipher unwrap, String row, String bound) throws Exception {
        String[] parts = row.split("\\.");
        return gcmOpen(new SecretKeySpec(unwrap.doFinal(raw(parts[0])), "AES"), parts[1], parts[2], bound);
    }

    private static KeyStore keys() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }

    private static SecretKey local() throws Exception {
        java.security.Key known = keys().getKey(LOCAL, null);
        if (known instanceof SecretKey) return (SecretKey) known;
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        maker.init(new KeyGenParameterSpec.Builder(LOCAL, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return maker.generateKey();
    }

    private void putLocal(String name, String text) throws Exception {
        prefs.edit().putString(name, gcmSeal(local(), bytes(text), name)).apply();
    }

    private String getLocal(String name) throws Exception {
        String row = prefs.getString(name, "");
        if (row.isEmpty()) return "";
        String[] parts = row.split("\\.");
        return new String(gcmOpen(local(), parts[0], parts[1], name), StandardCharsets.UTF_8);
    }

    private List<String> names(String prefix) {
        List<String> found = new ArrayList<>();
        for (String name : prefs.getAll().keySet()) if (name.startsWith(prefix)) found.add(name);
        java.util.Collections.sort(found);
        return found;
    }

    // ---- matching (kept free of Android calls: unit tested)

    static String clean(String host) {
        String low = host == null ? "" : host.toLowerCase(Locale.ROOT);
        return low.startsWith("www.") ? low.substring(4) : low;
    }

    // v1.2.44: same site = same registrable domain (Sticky Password behaviour). Keep in step with src/client/siteMatch.ts.
    static final List<String> MULTI_SUFFIXES = java.util.Arrays.asList(
        "com.tr", "net.tr", "org.tr", "gov.tr", "edu.tr", "k12.tr", "bel.tr", "gen.tr", "av.tr", "dr.tr", "biz.tr", "info.tr",
        "web.tr", "name.tr", "tel.tr", "pol.tr", "tsk.tr", "kep.tr", "bbs.tr",
        "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "co.kr", "com.br", "com.cn", "co.in",
        "co.nz", "co.za", "com.mx", "com.ar",
        "github.io", "web.app", "firebaseapp.com", "appspot.com", "blogspot.com", "herokuapp.com", "vercel.app", "netlify.app",
        "pages.dev", "workers.dev", "wordpress.com", "wixsite.com", "azurewebsites.net", "cloudfront.net", "s3.amazonaws.com",
        "myshopify.com", "glitch.me", "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app");
    static final String[][] SITE_FAMILIES = {
        { "google.com", "gmail.com", "youtube.com", "google.com.tr" },
        { "microsoft.com", "live.com", "outlook.com", "hotmail.com", "office.com", "office365.com", "microsoftonline.com", "xbox.com", "skype.com", "msn.com", "bing.com" },
        { "apple.com", "icloud.com" },
        { "amazon.com", "amazon.com.tr", "amazon.de", "amazon.co.uk" },
        { "facebook.com", "messenger.com" },
    };

    /** accounts.google.com → google.com, giris.turkiye.gov.tr → turkiye.gov.tr; each github.io / web.app customer is its own site. */
    static String siteOf(String host) {
        String clean = clean(host == null ? "" : host.trim());
        if (clean.endsWith(".")) clean = clean.substring(0, clean.length() - 1);
        if (clean.isEmpty() || clean.startsWith(APP) || !clean.contains(".") || clean.matches("[\\d.]+") || clean.contains(":")) return clean;
        String[] labels = clean.split("\\.");
        return join(labels, Math.max(0, labels.length - suffixLength(labels) - 1));
    }

    /** How many labels at the end belong to a registry or a shared host, by the official list plus our own rows. */
    private static int suffixLength(String[] labels) {
        for (int from = 0; from < labels.length - 1; from++) {
            String tail = join(labels, from);
            if (PublicSuffixes.ALL.contains("!" + tail)) return labels.length - from - 1;
            if (PublicSuffixes.ALL.contains(tail) || MULTI_SUFFIXES.contains(tail) || PublicSuffixes.ALL.contains("*." + join(labels, from + 1))) return labels.length - from;
        }
        return 1;
    }

    /** com.tr, co.il, github.io: nobody's own site. */
    private static boolean isSuffix(String site) {
        String[] labels = site.split("\\.");
        return suffixLength(labels) >= labels.length;
    }

    private static String join(String[] labels, int from) {
        StringBuilder out = new StringBuilder();
        for (int i = from; i < labels.length; i++) out.append(i > from ? "." : "").append(labels[i]);
        return out.toString();
    }

    private static int family(String site) {
        for (int i = 0; i < SITE_FAMILIES.length; i++) for (String row : SITE_FAMILIES[i]) if (row.equals(site)) return i;
        return -1;
    }

    static boolean sameSite(String page, String saved) {
        String a = clean(page == null ? "" : page.trim());
        String b = clean(saved == null ? "" : saved.trim());
        if (a.isEmpty() || b.isEmpty()) return false;
        if (a.equals(b)) return true;
        if (a.startsWith(APP) || b.startsWith(APP)) return false;
        String siteA = siteOf(a);
        String siteB = siteOf(b);
        if (!siteA.contains(".") || !siteB.contains(".") || isSuffix(siteA) || isSuffix(siteB)) return false;
        if (siteA.equals(siteB)) return true;
        int fam = family(siteA);
        return fam >= 0 && fam == family(siteB);
    }

    /** The same site as a saved host (see sameSite). An app matches only its exact own name, never a site. */
    static boolean matches(String page, List<String> saved) {
        if (page.isEmpty()) return false;
        for (String host : saved) if (sameSite(page, host)) return true;
        return false;
    }

    // ---- vault copy

    /** A cipher that Android will only finish after a fingerprint / face check; null when nothing can be opened. */
    Cipher lockCipher() {
        try {
            PrivateKey lock = (PrivateKey) keys().getKey(LOCK, null);
            if (lock == null || prefs.getString("box", "").isEmpty()) return null;
            Cipher cipher = Cipher.getInstance("RSA/ECB/OAEPPadding");
            cipher.init(Cipher.DECRYPT_MODE, lock, OAEP);
            return cipher;
        } catch (Exception gone) {
            return null; // Also when a fingerprint was added or removed: the app writes a new copy at the next unlock.
        }
    }

    private PublicKey box() throws Exception {
        KeyFactory rsa = KeyFactory.getInstance("RSA");
        if (lockCipher() != null) return rsa.generatePublic(new X509EncodedKeySpec(raw(prefs.getString("boxPublic", ""))));
        SharedPreferences.Editor edit = prefs.edit();
        for (String name : names(DATA)) edit.remove(name);
        for (String name : names(INDEX)) edit.remove(name);
        edit.apply();
        KeyPairGenerator lock = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
        lock.initialize(new KeyGenParameterSpec.Builder(LOCK, KeyProperties.PURPOSE_DECRYPT)
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
            .setKeySize(2048)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true)
            .build());
        PublicKey lockPublic = rsa.generatePublic(new X509EncodedKeySpec(lock.generateKeyPair().getPublic().getEncoded()));
        KeyPairGenerator maker = KeyPairGenerator.getInstance("RSA");
        maker.initialize(2048);
        KeyPair pair = maker.generateKeyPair();
        prefs.edit()
            .putString("box", seal(lockPublic, pair.getPrivate().getEncoded(), "box"))
            .putString("boxPublic", b64(pair.getPublic().getEncoded()))
            .apply();
        return pair.getPublic();
    }

    private byte[] salt() throws Exception {
        String known = getLocal("salt");
        if (!known.isEmpty()) return raw(known);
        byte[] fresh = new byte[32];
        new SecureRandom().nextBytes(fresh);
        putLocal("salt", b64(fresh));
        return fresh;
    }

    /** 16 bits: enough to tell "same password", useless for guessing it. */
    static int mark(String user, String pass, byte[] salt) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(salt, "HmacSHA256"));
        byte[] out = mac.doFinal(bytes(user.toLowerCase(Locale.ROOT) + "\n" + pass));
        return (out[0] & 255) << 8 | (out[1] & 255);
    }

    synchronized void write(String account, JSONArray logins) throws Exception {
        PublicKey box = box();
        byte[] salt = salt();
        JSONArray index = new JSONArray();
        for (int i = 0; i < logins.length(); i++) {
            JSONObject row = logins.getJSONObject(i);
            index.put(new JSONObject()
                .put("id", row.optString("id"))
                .put("name", row.optString("name"))
                .put("user", row.optString("user"))
                .put("hosts", row.optJSONArray("hosts"))
                .put("mark", mark(row.optString("user"), row.optString("pass"), salt)));
        }
        prefs.edit().putString(DATA + account, seal(box, bytes(logins.toString()), DATA + account)).apply();
        putLocal(INDEX + account, index.toString());
    }

    private static void collect(List<Login> into, String account, String json) throws Exception {
        JSONArray rows = new JSONArray(json);
        for (int i = 0; i < rows.length(); i++) into.add(new Login(account, rows.getJSONObject(i)));
    }

    /** `approved`: the cipher from lockCipher() after the fingerprint / face check. */
    synchronized List<Login> read(Cipher approved) throws Exception {
        PrivateKey box = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(open(approved, prefs.getString("box", ""), "box")));
        List<Login> found = new ArrayList<>();
        for (String name : names(DATA)) {
            Cipher unwrap = Cipher.getInstance("RSA/ECB/OAEPPadding");
            unwrap.init(Cipher.DECRYPT_MODE, box, OAEP);
            collect(found, name.substring(DATA.length()), new String(open(unwrap, prefs.getString(name, ""), name), StandardCharsets.UTF_8));
        }
        return found;
    }

    synchronized List<Login> index() {
        List<Login> found = new ArrayList<>();
        for (String name : names(INDEX)) {
            try {
                collect(found, name.substring(INDEX.length()), getLocal(name));
            } catch (Exception ignored) {
                // An unreadable copy is written again at the next unlock.
            }
        }
        return found;
    }

    /** Apps say nothing about their site, so the user's own first choice for an app is remembered. */
    void choose(String page, Login login) {
        if (page.startsWith(APP)) prefs.edit().putString(CHOSEN + page, login.key()).apply();
    }

    boolean fits(String page, Login login) {
        return matches(page, login.hosts) || (page.startsWith(APP) && login.key().equals(prefs.getString(CHOSEN + page, "")));
    }

    synchronized void keepOnly(Set<String> known) {
        forgetPending();
        SharedPreferences.Editor edit = prefs.edit();
        for (String prefix : new String[] { DATA, INDEX }) {
            for (String name : names(prefix)) if (!known.contains(name.substring(prefix.length()))) edit.remove(name);
        }
        edit.apply();
    }

    // ---- caught passwords

    /** False when the vault already has exactly this password. */
    synchronized boolean caught(String page, String title, String user, String pass) throws Exception {
        byte[] salt = salt();
        Login target = null;
        for (Login login : index()) {
            if (!fits(page, login) || (!user.isEmpty() && !login.user.equalsIgnoreCase(user))) continue;
            if (login.mark == mark(login.user, pass, salt)) return false;
            // Without a user name several records may fit: let the app decide by site, never guess here.
            target = target == null || !user.isEmpty() ? login : null;
            if (target == null) break;
        }
        for (String name : names(INBOX)) {
            JSONObject old = new JSONObject(getLocal(name));
            if (page.equals(old.optString("host")) && user.equalsIgnoreCase(old.optString("user"))) prefs.edit().remove(name).apply();
        }
        JSONObject row = new JSONObject()
            .put("host", page)
            .put("title", title)
            .put("user", user)
            .put("pass", pass)
            .put("account", target == null ? "" : target.account)
            .put("item", target == null ? "" : target.id);
        putLocal(INBOX + String.format(Locale.ROOT, "%015d", System.currentTimeMillis()) + UUID.randomUUID(), row.toString());
        return true;
    }

    synchronized JSONArray waiting() throws Exception {
        JSONArray rows = new JSONArray();
        for (String name : names(INBOX)) rows.put(new JSONObject(getLocal(name)).put("id", name));
        return rows;
    }

    synchronized void drop(Set<String> ids) {
        SharedPreferences.Editor edit = prefs.edit();
        for (String id : new HashSet<>(ids)) if (id.startsWith(INBOX)) edit.remove(id);
        edit.apply();
    }

    synchronized void clear() {
        forgetPending();
        prefs.edit().clear().apply();
        try {
            KeyStore keys = keys();
            keys.deleteEntry(LOCK);
            keys.deleteEntry(LOCAL);
        } catch (Exception ignored) {
            // Nothing to delete.
        }
    }
}
