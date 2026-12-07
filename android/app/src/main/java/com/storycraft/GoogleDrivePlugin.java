package com.storycraft;

import android.app.Activity;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Google sign-in for Drive sync, done the same way as the native Story Craft app: Android's own Google
 * authorization screen, limited to the app's hidden Drive folder (drive.appdata). It uses the Android OAuth
 * client already registered for package com.storycraft and the release key.
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {
    private static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        launcher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> {
            PluginCall call = pending; pending = null;
            if (call == null) return;
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getContext()).getAuthorizationResultFromIntent(res.getData());
                if (r.getAccessToken() != null) resolveToken(call, r.getAccessToken());
                else call.reject("Google didn't give access to Drive.");
            } catch (ApiException e) {
                if (res.getResultCode() != Activity.RESULT_OK && (e.getStatusCode() == CommonStatusCodes.CANCELED)) call.reject("Sign-in was cancelled.");
                else call.reject(problem(e));
            } catch (Exception e) {
                call.reject(res.getResultCode() != Activity.RESULT_OK ? "Sign-in was cancelled." : "Couldn't sign in to Google.");
            }
        });
    }

    private AuthorizationRequest request() {
        return AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
    }

    private static void resolveToken(PluginCall call, String token) {
        JSObject o = new JSObject(); o.put("token", token); call.resolve(o);
    }

    static String problem(Exception e) {
        int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
        if (code == CommonStatusCodes.DEVELOPER_ERROR) return "Google sign-in isn't set up for this app yet. Follow the Google Drive sync setup guide (one time).";
        if (code == CommonStatusCodes.NETWORK_ERROR) return "No internet connection. Try again when you're online.";
        if (code == CommonStatusCodes.CANCELED) return "Sign-in was cancelled.";
        return "Couldn't sign in to Google (code " + (code < 0 ? "?" : code) + ").";
    }

    /** interactive = true shows Google's screen when needed; false only returns a token Google gives without asking. */
    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        Identity.getAuthorizationClient(getContext()).authorize(request())
            .addOnSuccessListener(r -> {
                if (!r.hasResolution()) { resolveToken(call, r.getAccessToken()); return; }
                if (!interactive || r.getPendingIntent() == null) { JSObject o = new JSObject(); o.put("needsSignIn", true); call.resolve(o); return; }
                pending = call;
                launcher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener(e -> {
                int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
                if (code == CommonStatusCodes.NETWORK_ERROR) { call.reject("offline"); return; }
                if (!interactive) { JSObject o = new JSObject(); o.put("needsSignIn", true); call.resolve(o); return; }
                call.reject(problem(e));
            });
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        String t = call.getString("token");
        if (t == null) { call.resolve(); return; }
        Identity.getAuthorizationClient(getContext()).clearToken(ClearTokenRequest.builder().setToken(t).build())
            .addOnCompleteListener(x -> call.resolve());
    }
}
