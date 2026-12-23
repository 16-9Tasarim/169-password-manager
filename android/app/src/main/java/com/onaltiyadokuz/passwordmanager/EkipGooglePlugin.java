package com.onaltiyadokuz.passwordmanager;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import org.json.JSONObject;

/**
 * Ekip Merkezi Google sign-in: serves one page on localhost (reachable from this phone only) for a single sign-in and
 * opens it in the browser. An answer counts only with the one-time state. The token is never logged or stored here.
 */
@CapacitorPlugin(name = "PM169EkipGoogle")
public class EkipGooglePlugin extends Plugin {

    private static final long WAIT_MS = 5 * 60 * 1000;
    private static final int MAX_BODY = 16 * 1024;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Attempt current;

    private static final class Attempt {
        PluginCall call;
        ServerSocket server;
        String state;
        String origin;
        boolean left;
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        main.post(() -> {
            finish(current, null, "google_cancelled");
            Attempt attempt = new Attempt();
            attempt.call = call;
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            attempt.state = Base64.encodeToString(random, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            try {
                attempt.server = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[] { 127, 0, 0, 1 }));
            } catch (IOException error) {
                call.reject("ekip_google_local");
                return;
            }
            attempt.origin = "http://localhost:" + attempt.server.getLocalPort();
            current = attempt;
            new Thread(() -> serve(attempt), "pm169-ekip-google").start();
            String page = attempt.origin + "/ekip-auth#state=" + attempt.state
                + "&lang=" + Uri.encode(call.getString("lang", "tr")) + "&email=" + Uri.encode(call.getString("email", ""));
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(page));
            // A browser tab on top of this app: closing it comes straight back here.
            Bundle tab = new Bundle();
            tab.putBinder("android.support.customtabs.extra.SESSION", null);
            open.putExtras(tab);
            try {
                getActivity().startActivity(open);
            } catch (ActivityNotFoundException error) {
                finish(attempt, null, "google_failed");
                return;
            }
            main.postDelayed(() -> finish(attempt, null, "google_timeout"), WAIT_MS);
        });
    }

    @Override
    protected void handleOnPause() {
        if (current != null) current.left = true;
    }

    @Override
    protected void handleOnResume() {
        Attempt attempt = current;
        // Back in the app without an answer: the page was closed.
        if (attempt != null && attempt.left) main.postDelayed(() -> finish(attempt, null, "google_cancelled"), 1500);
    }

    @Override
    protected void handleOnDestroy() {
        finish(current, null, "google_cancelled");
    }

    /** Main thread only; the first answer wins. */
    private void finish(Attempt attempt, String idToken, String error) {
        if (attempt == null || current != attempt) return;
        current = null;
        try {
            attempt.server.close();
        } catch (IOException ignored) {
            // Already closed.
        }
        if (idToken == null) {
            attempt.call.reject(error);
            return;
        }
        JSObject result = new JSObject();
        result.put("idToken", idToken);
        attempt.call.resolve(result);
        // Closes the browser tab above the app.
        Intent back = new Intent(getContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        getActivity().startActivity(back);
    }

    private void serve(Attempt attempt) {
        while (!attempt.server.isClosed()) {
            try {
                Socket socket = attempt.server.accept();
                // One thread each: browsers also open connections that stay silent.
                new Thread(() -> {
                    try (Socket open = socket) {
                        open.setSoTimeout(5000);
                        answer(attempt, open);
                    } catch (Exception ignored) {
                        // A broken request never ends the attempt.
                    }
                }).start();
            } catch (IOException closed) {
                return;
            }
        }
    }

    private void answer(Attempt attempt, Socket socket) throws Exception {
        InputStream in = socket.getInputStream();
        String first = line(in), host = "", origin = "", state = "";
        int length = 0;
        for (String row = line(in); !row.isEmpty(); row = line(in)) {
            int at = row.indexOf(':');
            if (at < 0) continue;
            String value = row.substring(at + 1).trim();
            switch (row.substring(0, at).toLowerCase(java.util.Locale.ROOT)) {
                case "host": host = value; break;
                case "origin": origin = value; break;
                case "x-state": state = value; break;
                case "content-length": length = Integer.parseInt(value); break;
                default: break;
            }
        }
        OutputStream out = socket.getOutputStream();
        if (!attempt.origin.equals("http://" + host)) {
            send(out, "403 Forbidden", "text/plain", new byte[0]);
        } else if (first.startsWith("GET /ekip-auth ")) {
            send(out, "200 OK", "text/html; charset=utf-8", ("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<link rel=\"icon\" href=\"data:,\"></head><body><script src=\"/ekip-auth.js\"></script></body></html>").getBytes(StandardCharsets.UTF_8));
        } else if (first.startsWith("GET /ekip-auth.js ")) {
            try (InputStream file = getContext().getAssets().open("public/ekip-auth.js")) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] part = new byte[16384];
                for (int n = file.read(part); n > 0; n = file.read(part)) all.write(part, 0, n);
                send(out, "200 OK", "text/javascript; charset=utf-8", all.toByteArray());
            }
        } else if (first.startsWith("POST /done ") && attempt.origin.equals(origin) && length > 0 && length <= MAX_BODY
            && MessageDigest.isEqual(state.getBytes(StandardCharsets.UTF_8), attempt.state.getBytes(StandardCharsets.UTF_8))) {
            byte[] body = new byte[length];
            for (int read = 0; read < length; ) {
                int n = in.read(body, read, length - read);
                if (n < 0) return;
                read += n;
            }
            String token = new JSONObject(new String(body, StandardCharsets.UTF_8)).optString("idToken");
            if (token.isEmpty()) {
                send(out, "400 Bad Request", "text/plain", new byte[0]);
                return;
            }
            send(out, "200 OK", "text/plain", new byte[0]);
            main.post(() -> finish(attempt, token, null));
        } else {
            send(out, "404 Not Found", "text/plain", new byte[0]);
        }
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder row = new StringBuilder();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c < 0 || row.length() > 8192) throw new IOException("bad request");
            if (c != '\r') row.append((char) c);
        }
        return row.toString();
    }

    private static void send(OutputStream out, String status, String type, byte[] body) throws IOException {
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
            + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }
}
