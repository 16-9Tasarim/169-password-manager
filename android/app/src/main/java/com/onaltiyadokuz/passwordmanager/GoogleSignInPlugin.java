package com.onaltiyadokuz.passwordmanager;

import android.os.CancellationSignal;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.Logger;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Google sign-in with the phone's own account sheet. The token is never logged or stored here. */
@CapacitorPlugin(name = "PM169GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId");
        if (clientId == null || clientId.isEmpty()) {
            call.reject("google_failed");
            return;
        }
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build())
            .build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(),
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    try {
                        Credential credential = response.getCredential();
                        if (credential instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                            JSObject result = new JSObject();
                            result.put("idToken", GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken());
                            call.resolve(result);
                            return;
                        }
                    } catch (Exception ignored) {
                        // Falls through to the plain failure below.
                    }
                    call.reject("google_failed");
                }

                @Override
                public void onError(@NonNull GetCredentialException error) {
                    // v1.2.45: the exception class in [..] so the app can show the real reason (a setup problem such as a
                    // missing SHA-1 is told apart from the user cancelling). Google may report a setup problem as a
                    // "cancellation" too: then only the number at the start of its message ("[16] …") tells the difference.
                    java.util.regex.Matcher found = java.util.regex.Pattern.compile("^\\s*\\[?(\\d{1,6})\\b").matcher(String.valueOf(error.getMessage()));
                    String number = found.find() ? " " + found.group(1) : "";
                    String why = " [" + error.getClass().getSimpleName() + number + "]";
                    Logger.warn("PM169GoogleSignIn", error.getType() + why);
                    call.reject((error instanceof GetCredentialCancellationException ? "google_cancelled" : "google_failed") + why);
                }
            }
        );
    }
}
