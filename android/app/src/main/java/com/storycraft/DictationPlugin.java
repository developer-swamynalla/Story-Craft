package com.storycraft;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * Voice to text with the phone's own speech service inside the app (as in Story Craft 2.4.0's VoiceAndroid.kt),
 * improved: it keeps listening through pauses until Stop is tapped (or 8 quiet seconds after the last words),
 * asks the service for punctuated, best-quality text, gives 10 seconds to start speaking, retries quietly after
 * the speech service's first-request hiccups, and offers Google's own speech screen as a second route.
 *
 * Events to the page: "state" {listening, partial, level}, "result" {text}, "problem" {problem}.
 */
@CapacitorPlugin(name = "Dictation", permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) })
public class DictationPlugin extends Plugin {
    private static final long LISTEN_WINDOW_MS = 10_000L;
    private static final long QUIET_AFTER_WORDS_MS = 8_000L;
    private static final int MAX_RETRIES = 3;

    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private String language = "en-IN";
    private int session = 0;
    private long startedAt = 0;
    private int retries = 0;
    private boolean stopRequested = false;
    private boolean listening = false;
    private boolean heardWords = false;
    private long lastHeardAt = 0;
    private String partial = "";
    private float level = 0f;

    // ---------- page calls ----------

    @PluginMethod
    public void start(PluginCall call) {
        language = call.getString("language", "en-IN");
        call.resolve();
        main.post(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { problem("NO_SERVICE"); return; }
            if (getPermissionState("microphone") != PermissionState.GRANTED) { requestPermissionForAlias("microphone", call, "onMic"); return; }
            listen();
        });
    }

    @PermissionCallback
    private void onMic(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) { main.post(this::listen); return; }
        Activity a = getActivity();
        boolean canAskAgain = a != null && a.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO);
        problem(canAskAgain ? "MIC_DENIED" : "MIC_BLOCKED");
    }

    @PluginMethod
    public void micGranted(PluginCall call) {
        JSObject o = new JSObject(); o.put("granted", getPermissionState("microphone") == PermissionState.GRANTED); call.resolve(o);
    }

    @PluginMethod
    public void requestMic(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) { JSObject o = new JSObject(); o.put("granted", true); call.resolve(o); return; }
        requestPermissionForAlias("microphone", call, "onRequestMic");
    }

    @PermissionCallback
    private void onRequestMic(PluginCall call) {
        JSObject o = new JSObject(); o.put("granted", getPermissionState("microphone") == PermissionState.GRANTED); call.resolve(o);
    }

    /** Finish now and keep what was heard. */
    @PluginMethod
    public void stop(PluginCall call) {
        // Stop at once: hand over the words heard so far and end the session, rather than waiting for the speech
        // service to wrap up (which can take seconds and made the Stop button feel broken).
        main.post(() -> {
            if (!listening) { state(); return; }
            String p = partial;
            stopRequested = true;
            session++;
            main.removeCallbacksAndMessages(null);
            if (recognizer != null) try { recognizer.cancel(); } catch (Exception ignored) { }
            if (p != null && !p.trim().isEmpty()) result(p.trim());
            finish(null);
        });
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(this::cancelNow);
        call.resolve();
    }

    /** Google's own speech screen, as a second route when the in-app one can't reach the service. */
    @PluginMethod
    public void useSystemScreen(PluginCall call) {
        try {
            Intent i = intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak now");
            startActivityForResult(call, i, "onSystemScreen");
        } catch (ActivityNotFoundException e) { problem("NO_SERVICE"); call.resolve(); }
    }

    @ActivityCallback
    private void onSystemScreen(PluginCall call, ActivityResult r) {
        if (r.getResultCode() == Activity.RESULT_OK && r.getData() != null) {
            ArrayList<String> list = r.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (list != null && !list.isEmpty() && !list.get(0).trim().isEmpty()) result(list.get(0).trim());
        }
        if (call != null) call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void openSpeechHelp(PluginCall call) {
        Intent launch = getContext().getPackageManager().getLaunchIntentForPackage("com.google.android.googlequicksearchbox");
        if (launch == null) launch = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.googlequicksearchbox"));
        try { getContext().startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (ActivityNotFoundException ignored) { }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() { cancelNow(); if (recognizer != null) { recognizer.destroy(); recognizer = null; } }

    @Override
    protected void handleOnPause() { if (listening) cancelNow(); }

    // ---------- listening ----------

    private Intent intent(String action) {
        Intent i = new Intent(action);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
        i.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false); // the online service is the most accurate
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            // Punctuation and capitals from the speech service, tuned for accuracy rather than speed.
            i.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
            i.putExtra(RecognizerIntent.EXTRA_MASK_OFFENSIVE_WORDS, false);
        }
        return i;
    }

    private void cancelNow() {
        session++;
        main.removeCallbacksAndMessages(null);
        if (recognizer != null) try { recognizer.cancel(); } catch (Exception ignored) { }
        listening = false; partial = ""; level = 0f;
        state();
    }

    /** Starts a new listening session (a fresh recogniser, so a language change always takes effect). */
    private void listen() {
        cancelNow();
        startedAt = SystemClock.elapsedRealtime();
        retries = 0;
        heardWords = false;
        lastHeardAt = startedAt;
        stopRequested = false;
        listening = true;
        attempt();
    }

    private void attempt() {
        final int id = ++session;
        if (recognizer != null) { recognizer.destroy(); recognizer = null; }
        SpeechRecognizer r;
        try { r = SpeechRecognizer.createSpeechRecognizer(getContext()); } catch (Exception e) { r = null; }
        if (r == null) { listening = false; state(); problem("NO_SERVICE"); return; }
        recognizer = r;
        r.setRecognitionListener(new Listener(id));
        listening = true;
        state();
        Intent i = intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 15_000L);
        r.startListening(i);
    }

    /** Still inside the time allowed: 10 s to start speaking, then 8 quiet seconds after the last words. */
    private boolean keepGoing() {
        if (stopRequested) return false;
        long now = SystemClock.elapsedRealtime();
        return heardWords ? now - lastHeardAt < QUIET_AFTER_WORDS_MS : now - startedAt < LISTEN_WINDOW_MS;
    }

    /** Words for one stretch of speech arrived: hand them over and listen on for the next sentence. */
    private void heard(int id, String text) {
        result(text.trim());
        heardWords = true; lastHeardAt = SystemClock.elapsedRealtime(); retries = 0;
        partial = ""; level = 0f;
        if (stopRequested) { finish(null); return; }
        state();
        again(id, 60);
    }

    private void again(int id, long delayMs) {
        main.postDelayed(() -> { if (id == session && listening) { if (stopRequested) finish(null); else attempt(); } }, delayMs);
    }

    private void finish(String problem) {
        listening = false; level = 0f; partial = "";
        state();
        if (problem != null) problem(problem);
    }

    private void state() {
        JSObject o = new JSObject();
        o.put("listening", listening); o.put("partial", partial); o.put("level", level);
        notifyListeners("state", o);
    }
    private void result(String text) { JSObject o = new JSObject(); o.put("text", text); notifyListeners("result", o); }
    private void problem(String p) { JSObject o = new JSObject(); o.put("problem", p); notifyListeners("problem", o); }

    private static String first(Bundle b) {
        if (b == null) return null;
        ArrayList<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (l == null || l.isEmpty() || l.get(0) == null || l.get(0).trim().isEmpty()) return null;
        return l.get(0);
    }

    private class Listener implements RecognitionListener {
        private final int id;
        Listener(int id) { this.id = id; }
        private boolean current() { return id == session; }
        private long lastLevel = 0;

        @Override public void onReadyForSpeech(Bundle params) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float rmsdB) {
            if (!current()) return;
            level = Math.max(0f, Math.min(1f, (rmsdB + 2f) / 12f));
            long now = SystemClock.elapsedRealtime();
            if (now - lastLevel > 80) { lastLevel = now; state(); }
        }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { if (current()) { level = 0f; state(); } }
        @Override public void onEvent(int eventType, Bundle params) { }

        @Override public void onPartialResults(Bundle results) {
            if (!current()) return;
            String t = first(results);
            if (t != null) { partial = t; lastHeardAt = SystemClock.elapsedRealtime(); state(); }
        }

        @Override public void onResults(Bundle results) {
            if (!current()) return;
            String t = first(results);
            String text = t != null ? t : partial;
            if (!text.trim().isEmpty()) { heard(id, text); return; }
            if (keepGoing()) { again(id, 100); return; }
            finish(heardWords || stopRequested ? null : "NOTHING_HEARD");
        }

        @Override public void onError(int error) {
            if (!current()) return;
            String heard = partial;
            if (!heard.trim().isEmpty()) { heard(id, heard); return; }
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                    // Keep listening until the full window has passed, so there is time to start speaking.
                    if (keepGoing()) again(id, 100); else finish(heardWords || stopRequested ? null : "NOTHING_HEARD");
                    break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: finish("MIC_DENIED"); break;
                case SpeechRecognizer.ERROR_AUDIO: finish("AUDIO"); break;
                case SpeechRecognizer.ERROR_CLIENT:
                    if (stopRequested) finish(null); else if (retries++ < MAX_RETRIES) again(id, 300); else finish(null);
                    break;
                default:
                    // Network, server, busy or language errors: the speech service often fails the first request
                    // right after a language change, so retry quietly with a fresh recogniser first.
                    if (retries++ < MAX_RETRIES) again(id, 400L * retries);
                    else if (heardWords) finish(null);
                    else finish(error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == 10 ? "BUSY" : "LANGUAGE");
            }
        }
    }
}
