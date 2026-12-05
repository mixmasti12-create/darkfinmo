package com.darkfinmo.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.Collections;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "darkfinmo-entity-core-release-candidate.onrender.com";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String BRIDGE_NAME = "DarkFinMoNative";
    private static final Pattern REQUEST_ID_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{1,80}$");

    private FrameLayout root;
    private WebView webView;
    private DeviceCredentialStore credentialStore;
    private DeviceRunnerLoop deviceRunnerLoop;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.WHITE);
        int systemUiFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            systemUiFlags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        getWindow().getDecorView().setSystemUiVisibility(systemUiFlags);

        credentialStore = new DeviceCredentialStore(this);
        deviceRunnerLoop = new DeviceRunnerLoop(credentialStore, new DeviceRunnerLoop.Listener() {
            @Override
            public void onTaskClaimed(JSONObject task) {
                postRunnerEvent("darkfinmo:device-runner-task", task);
            }

            @Override
            public void onStatus(String status, boolean running) {
                try {
                    postRunnerEvent("darkfinmo:device-runner-status",
                            new JSONObject().put("status", status).put("runnerRunning", running));
                } catch (JSONException ignored) { }
            }
        });
        root = new FrameLayout(this);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            view.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);
        attachWebView();
    }

    private void attachWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        WebView.setWebContentsDebuggingEnabled(false);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri target = request.getUrl();
                if (isAppOrigin(target)) return false;
                openExternalHttps(target);
                return true;
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, android.net.http.SslError error) {
                handler.cancel();
                Toast.makeText(MainActivity.this, "Secure connection could not be verified.", Toast.LENGTH_LONG).show();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (view != webView) return true;
                recoverWebView();
                return true;
            }
        });

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                    webView,
                    BRIDGE_NAME,
                    Collections.singleton(APP_ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) ->
                            handleNativeMessage(message, sourceOrigin, isMainFrame, replyProxy)
            );
        }

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        webView.loadUrl(BuildConfig.ENTITY_CORE_URL);
    }

    private void recoverWebView() {
        if (root == null) return;
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        attachWebView();
    }

    private void handleNativeMessage(
            WebMessageCompat message,
            Uri sourceOrigin,
            boolean isMainFrame,
            JavaScriptReplyProxy replyProxy
    ) {
        if (!isMainFrame || !isAppOrigin(sourceOrigin) || message.getType() != WebMessageCompat.TYPE_STRING) {
            return;
        }

        String raw = message.getData();
        if (raw == null || raw.length() > 16_384) {
            replyProxy.postMessage(errorResponse("", "Request is invalid."));
            return;
        }

        String requestId = "";
        try {
            JSONObject request = new JSONObject(raw);
            requestId = request.optString("requestId", "");
            if (!REQUEST_ID_PATTERN.matcher(requestId).matches()) {
                replyProxy.postMessage(errorResponse("", "Request identifier is invalid."));
                return;
            }

            String type = request.optString("type", "");
            JSONObject payload = request.optJSONObject("payload");
            if (payload == null) payload = new JSONObject();

            JSONObject response = new JSONObject()
                    .put("requestId", requestId)
                    .put("ok", true);

            switch (type) {
                case "status.get":
                    String activeAccountId = payload.optString("accountId", "");
                    DeviceCredentialStore.Status status = credentialStore.getStatus(activeAccountId);
                    response.put("bridgeAvailable", true)
                            .put("sessionStored", status.hasSession)
                            .put("devicePaired", status.hasDevice)
                            .put("deviceOwnerMatches", status.deviceOwnerMatches)
                            .put("deviceId", status.deviceId == null ? JSONObject.NULL : status.deviceId)
                            .put("runnerRunning", deviceRunnerLoop != null && deviceRunnerLoop.isRunning())
                            .put("foregroundTaskExecutionEnabled", true)
                            .put("backgroundExecutionEnabled", false);
                    break;

                case "session.store":
                    credentialStore.storeSession(
                            payload.optString("accountId", ""),
                            payload.optString("accessToken", "")
                    );
                    response.put("sessionStored", true);
                    break;

                case "device.store":
                    credentialStore.storeDevicePairing(
                            payload.optString("accountId", ""),
                            payload.optString("deviceId", ""),
                            payload.optString("deviceToken", "")
                    );
                    response.put("devicePaired", true);
                    break;

                case "session.clear":
                case "credentials.clear":
                    if (deviceRunnerLoop != null) deviceRunnerLoop.stop();
                    credentialStore.clearAll();
                    response.put("credentialsCleared", true);
                    break;

                case "device.clear":
                    if (deviceRunnerLoop != null) deviceRunnerLoop.stop();
                    credentialStore.clearDevicePairing();
                    response.put("devicePaired", false);
                    break;

                case "runner.start":
                    String runnerAccountId = payload.optString("accountId", "");
                    DeviceCredentialStore.Status runnerStatus = credentialStore.getStatus(runnerAccountId);
                    if (!runnerStatus.hasSession || !runnerStatus.deviceOwnerMatches) {
                        throw new SecurityException("Refresh the signed-in account and confirm this device pairing before starting tasks.");
                    }
                    deviceRunnerLoop.start(runnerAccountId);
                    response.put("runnerRunning", true)
                            .put("backgroundExecutionEnabled", false)
                            .put("message", "Foreground task session started.");
                    break;

                case "runner.stop":
                    deviceRunnerLoop.stop();
                    response.put("runnerRunning", false)
                            .put("backgroundExecutionEnabled", false);
                    break;

                case "runner.complete":
                    String completedTaskId = payload.optString("taskId", "");
                    JSONObject taskResult = payload.optJSONObject("result");
                    if (taskResult == null || taskResult.length() == 0) {
                        replyProxy.postMessage(errorResponse(requestId, "The task result is invalid."));
                        return;
                    }
                    final String completeRequestId = requestId;
                    deviceRunnerLoop.completeTask(completedTaskId, taskResult, (success, messageText) ->
                            runOnUiThread(() -> {
                                try {
                                    replyProxy.postMessage(new JSONObject()
                                            .put("requestId", completeRequestId)
                                            .put("ok", success)
                                            .put("message", messageText)
                                            .put("runnerRunning", deviceRunnerLoop.isRunning())
                                            .toString());
                                } catch (JSONException ignored) {
                                    replyProxy.postMessage(errorResponse(completeRequestId, "The task completion response could not be created."));
                                }
                            }));
                    return;

                case "runner.fail":
                    String failedTaskId = payload.optString("taskId", "");
                    String failureCode = payload.optString("failureCode", "task_error");
                    final String failRequestId = requestId;
                    deviceRunnerLoop.failTask(failedTaskId, failureCode, (success, messageText) ->
                            runOnUiThread(() -> {
                                try {
                                    replyProxy.postMessage(new JSONObject()
                                            .put("requestId", failRequestId)
                                            .put("ok", success)
                                            .put("message", messageText)
                                            .put("runnerRunning", deviceRunnerLoop.isRunning())
                                            .toString());
                                } catch (JSONException ignored) {
                                    replyProxy.postMessage(errorResponse(failRequestId, "The task failure response could not be created."));
                                }
                            }));
                    return;

                default:
                    replyProxy.postMessage(errorResponse(requestId, "Native operation is not supported."));
                    return;
            }

            replyProxy.postMessage(response.toString());
        } catch (GeneralSecurityException | IOException | JSONException | IllegalArgumentException error) {
            replyProxy.postMessage(errorResponse(requestId, "The secure device operation could not be completed."));
        } catch (SecurityException error) {
            replyProxy.postMessage(errorResponse(requestId, "The device credential does not belong to this account."));
        }
    }

    private void postRunnerEvent(String eventName, JSONObject detail) {
        WebView current = webView;
        if (current == null || detail == null) return;
        String script = "window.dispatchEvent(new CustomEvent("
                + JSONObject.quote(eventName)
                + ", { detail: JSON.parse("
                + JSONObject.quote(detail.toString())
                + ") }));";
        runOnUiThread(() -> {
            if (webView == current) current.evaluateJavascript(script, null);
        });
    }

    private static String errorResponse(String requestId, String message) {
        try {
            return new JSONObject()
                    .put("requestId", requestId)
                    .put("ok", false)
                    .put("message", message)
                    .toString();
        } catch (JSONException ignored) {
            return "{\"requestId\":\"\",\"ok\":false}";
        }
    }

    private boolean isAppOrigin(Uri uri) {
        return uri != null
                && "https".equalsIgnoreCase(uri.getScheme())
                && APP_HOST.equalsIgnoreCase(uri.getHost())
                && uri.getPort() == -1
                && uri.getUserInfo() == null;
    }

    private void openExternalHttps(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
            Toast.makeText(this, "Only secure web links can be opened.", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            if (intent.resolveActivity(getPackageManager()) != null) {
                startActivity(intent);
            } else {
                Toast.makeText(this, "No browser is available for this link.", Toast.LENGTH_SHORT).show();
            }
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "The link could not be opened.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onPause() {
        if (deviceRunnerLoop != null) deviceRunnerLoop.stop();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (deviceRunnerLoop != null) deviceRunnerLoop.close();
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
