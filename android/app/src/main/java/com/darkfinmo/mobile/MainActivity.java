package com.darkfinmo.mobile;

import android.app.Activity;
import android.app.AlertDialog;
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

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "darkfinmo-entity-core-release-candidate.onrender.com";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String BRIDGE_NAME = "DarkFinMoNative";
    private static final String LOCAL_AGENT_OS_ORIGIN = "http://127.0.0.1:4317";
    private static final int LOCAL_AGENT_REQUEST_LIMIT = 16_384;
    private static final int LOCAL_AGENT_RESPONSE_LIMIT = 65_536;
    private static final Pattern REQUEST_ID_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{1,80}$");
    private static final Pattern LOCAL_AGENT_ID_PATTERN = Pattern.compile("^[a-z][a-z0-9_-]{1,79}$");

    private FrameLayout root;
    private WebView webView;
    private DeviceCredentialStore credentialStore;
    private DeviceRunnerLoop deviceRunnerLoop;
    private final ExecutorService localAgentExecutor = Executors.newSingleThreadExecutor();
    private volatile HttpURLConnection activeLocalAgentConnection;
    private final Set<String> pendingNodeMissionApprovals = ConcurrentHashMap.newKeySet();
    private final Set<String> pendingNodeTaskApprovals = ConcurrentHashMap.newKeySet();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int appSurface = Color.rgb(8, 13, 43);
        getWindow().setStatusBarColor(appSurface);
        getWindow().setNavigationBarColor(appSurface);
        getWindow().getDecorView().setSystemUiVisibility(0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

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
        webView.setBackgroundColor(Color.rgb(8, 13, 43));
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

                case "local-agent.status": {
                    String localAccountId = payload.optString("accountId", "");
                    if (!credentialStore.hasLocalAgentPairing(localAccountId)) {
                        response.put("localAgentPaired", false).put("connected", false);
                        break;
                    }
                    dispatchLocalAgentRequest(
                            requestId, localAccountId, "/models/status", "GET", null, replyProxy
                    );
                    return;
                }

                case "local-agent.pair": {
                    String localAccountId = payload.optString("accountId", "");
                    String bearerToken = payload.optString("bearerToken", "");
                    dispatchLocalAgentPairing(requestId, localAccountId, bearerToken, replyProxy);
                    return;
                }

                case "local-agent.request": {
                    String localAccountId = payload.optString("accountId", "");
                    String localPath = payload.optString("path", "");
                    String localMethod = payload.optString("method", "GET");
                    JSONObject localBody = payload.optJSONObject("body");
                    dispatchLocalAgentRequest(
                            requestId, localAccountId, localPath, localMethod, localBody, replyProxy
                    );
                    return;
                }

                case "local-agent.create-handoff-mission": {
                    dispatchNodeAgentHandoffMission(
                            requestId,
                            payload.optString("accountId", ""),
                            payload.optString("sourceEntityTaskId", ""),
                            payload.optString("sourceCoordinationMessageId", ""),
                            payload.optString("sourceDispatchReceiptId", ""),
                            payload.optString("sourceMessageStatus", ""),
                            payload.optLong("expiresAtEpochMs", 0L),
                            payload.optString("objective", ""),
                            payload.optString("subject", ""),
                            replyProxy
                    );
                    return;
                }

                case "local-agent.dispatch-handoff-task": {
                    dispatchNodeAgentHandoffTask(
                            requestId,
                            payload.optString("accountId", ""),
                            payload.optString("missionId", ""),
                            payload.optString("sourceEntityTaskId", ""),
                            payload.optString("sourceCoordinationMessageId", ""),
                            payload.optString("sourceDispatchReceiptId", ""),
                            payload.optString("agentId", ""),
                            payload.optString("query", ""),
                            payload.optString("targetTaskId", ""),
                            payload.optJSONObject("calculation"),
                            payload.has("sourceCandidate"),
                            payload.optJSONObject("sourceCandidate"),
                            payload.optString("observation", ""),
                            payload.optString("subject", ""),
                            replyProxy
                    );
                    return;
                }

                case "local-agent.clear":
                    credentialStore.clearLocalAgentPairing(payload.optString("accountId", ""));
                    response.put("localAgentPaired", false);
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

    private void dispatchLocalAgentPairing(
            String requestId,
            String accountId,
            String bearerToken,
            JavaScriptReplyProxy replyProxy
    ) {
        if (accountId == null || !accountId.matches("^[0-9a-fA-F-]{36}$")
                || bearerToken == null || !bearerToken.matches("^[0-9a-f]{64}$")) {
            replyProxy.postMessage(errorResponse(requestId, "Local Agent OS pairing input is invalid."));
            return;
        }
        localAgentExecutor.execute(() -> {
            try {
                JSONObject status = requestLocalAgentOs("/models/status", "GET", null, bearerToken);
                credentialStore.storeLocalAgentPairing(accountId, bearerToken);
                JSONObject response = new JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("localAgentPaired", true)
                        .put("result", status);
                postLocalAgentReply(replyProxy, response);
            } catch (Exception error) {
                try { credentialStore.clearLocalAgentPairing(); } catch (Exception ignored) { }
                postLocalAgentReply(replyProxy, errorResponseObject(
                        requestId, "Local Agent OS pairing failed. Check that Termux is running on this phone and the token is correct."
                ));
            }
        });
    }


    /**
     * Creates or recovers one finance-only Node Agent OS mission for an Entity Core handoff.
     * This native-only path is not exposed through local-agent.request: the bearer remains in
     * Android Keystore and a native confirmation dialog is required before a new mission POST.
     */
    private void dispatchNodeAgentHandoffMission(
            String requestId,
            String accountId,
            String sourceEntityTaskId,
            String sourceCoordinationMessageId,
            String sourceDispatchReceiptId,
            String sourceMessageStatus,
            long expiresAtEpochMs,
            String objective,
            String subject,
            JavaScriptReplyProxy replyProxy
    ) {
        if (!("pending".equals(sourceMessageStatus) || "read".equals(sourceMessageStatus)
                || "completed".equals(sourceMessageStatus))
                || expiresAtEpochMs <= 0L
                || accountId == null || !accountId.matches("(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
                || sourceEntityTaskId == null || !sourceEntityTaskId.matches("^[A-Za-z0-9_-]{1,180}$")
                || sourceCoordinationMessageId == null || !sourceCoordinationMessageId.matches("^[A-Za-z0-9_-]{1,180}$")
                || sourceDispatchReceiptId == null
                || !sourceDispatchReceiptId.equals("dispatch_receipt_" + sourceCoordinationMessageId)
                || objective == null || objective.trim().isEmpty() || objective.length() > 500
                || objective.contains("\n") || objective.contains("\r")
                || subject == null || subject.trim().isEmpty() || subject.length() > 160
                || subject.contains("\n") || subject.contains("\r")) {
            replyProxy.postMessage(errorResponse(requestId, "The Node Agent OS handoff references or objective are invalid."));
            return;
        }
        String approvalKey = accountId + ":" + sourceCoordinationMessageId;
        if (!pendingNodeMissionApprovals.add(approvalKey)) {
            replyProxy.postMessage(errorResponse(requestId, "A native confirmation is already open for this handoff."));
            return;
        }
        localAgentExecutor.execute(() -> {
            try {
                String bearerToken = credentialStore.getLocalAgentToken(accountId);
                if (bearerToken == null) {
                    throw new SecurityException("Pair the Termux Agent OS companion to the currently signed-in account first.");
                }
                JSONObject lookup = requestLocalAgentOs(
                        "/missions/by-source-message/" + sourceCoordinationMessageId, "GET", null, bearerToken);
                JSONObject existingMission = lookup.optJSONObject("mission");
                if (existingMission != null && !isExactNodeHandoffMission(
                        existingMission, sourceEntityTaskId, sourceCoordinationMessageId,
                        sourceDispatchReceiptId, objective)) {
                    throw new SecurityException("A Node mission with this source message exists but its origin or objective does not match.");
                }
                if (existingMission == null && "completed".equals(sourceMessageStatus)) {
                    throw new SecurityException("The coordination message is completed but its Node mission is missing; manual recovery is required.");
                }
                if (existingMission == null && expiresAtEpochMs <= System.currentTimeMillis()) {
                    throw new SecurityException("The Entity Core handoff expired before a Node mission was created.");
                }
                runOnUiThread(() -> showNodeAgentMissionApprovalDialog(
                        requestId, approvalKey, accountId, sourceEntityTaskId,
                        sourceCoordinationMessageId, sourceDispatchReceiptId,
                        sourceMessageStatus, expiresAtEpochMs,
                        objective, subject, existingMission, replyProxy));
            } catch (Exception error) {
                pendingNodeMissionApprovals.remove(approvalKey);
                postLocalAgentReply(replyProxy, errorResponseObject(
                        requestId, "Node Agent OS is unavailable or the existing handoff origin does not match. No mission was created."));
            }
        });
    }

    private void showNodeAgentMissionApprovalDialog(
            String requestId,
            String approvalKey,
            String accountId,
            String sourceEntityTaskId,
            String sourceCoordinationMessageId,
            String sourceDispatchReceiptId,
            String sourceMessageStatus,
            long expiresAtEpochMs,
            String objective,
            String subject,
            JSONObject previouslyFoundMission,
            JavaScriptReplyProxy replyProxy
    ) {
        if (webView == null || webView.getUrl() == null || !isAppOrigin(Uri.parse(webView.getUrl()))) {
            pendingNodeMissionApprovals.remove(approvalKey);
            postLocalAgentReply(replyProxy, errorResponseObject(requestId, "Return to the trusted DarkFinMo page before confirming this Node handoff."));
            return;
        }
        String existingMissionId = previouslyFoundMission == null
                ? "" : previouslyFoundMission.optString("missionId", "");
        String statusText = previouslyFoundMission == null
                ? "This will create one queued, finance-only Node Agent OS mission."
                : "A matching Node Agent OS mission already exists. This confirmation will reuse it; no duplicate will be created.";
        String dialogMessage = "Entity Core request:\n" + subject
                + "\n\nMission objective:\n" + objective
                + "\n\nSource Entity Core task: " + sourceEntityTaskId
                + "\nSource coordination message: " + sourceCoordinationMessageId
                + (existingMissionId.isEmpty() ? "" : "\nExisting Node mission: " + existingMissionId)
                + "\n\n" + statusText
                + "\n\nNo specialist tasks will be created or executed. No trade, deployment or external financial action will occur.";
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(previouslyFoundMission == null ? "Create Node Agent OS mission?" : "Confirm existing Node mission")
                .setMessage(dialogMessage)
                .setNegativeButton("Cancel", (ignored, which) -> {
                    pendingNodeMissionApprovals.remove(approvalKey);
                    postLocalAgentReply(replyProxy, nodeMissionApprovalResponse(
                            requestId, false, true, null, sourceEntityTaskId,
                            sourceCoordinationMessageId, sourceDispatchReceiptId));
                })
                .setPositiveButton(previouslyFoundMission == null ? "Create mission" : "Use existing mission",
                        (ignored, which) -> {
                            // The dialog callback runs on Android's UI thread; inspect WebView
                            // origin here rather than from the background network executor.
                            if (webView == null || webView.getUrl() == null
                                    || !isAppOrigin(Uri.parse(webView.getUrl()))) {
                                pendingNodeMissionApprovals.remove(approvalKey);
                                postLocalAgentReply(replyProxy, errorResponseObject(
                                        requestId, "The trusted DarkFinMo page is no longer active."));
                                return;
                            }
                            localAgentExecutor.execute(() -> {
                            try {
                                String bearerToken = credentialStore.getLocalAgentToken(accountId);
                                if (bearerToken == null) {
                                    throw new SecurityException("The Node Agent OS pairing no longer belongs to the signed-in account.");
                                }
                                // Re-read after the human decision. A concurrent/retried request
                                // must reuse the exact source-linked mission rather than duplicate it.
                                JSONObject lookup = requestLocalAgentOs(
                                        "/missions/by-source-message/" + sourceCoordinationMessageId,
                                        "GET", null, bearerToken);
                                JSONObject mission = lookup.optJSONObject("mission");
                                boolean reused = mission != null;
                                if (mission == null && "completed".equals(sourceMessageStatus)) {
                                    throw new SecurityException("The coordination message is completed but its Node mission is missing; manual recovery is required.");
                                }
                                if (mission == null && System.currentTimeMillis() >= expiresAtEpochMs) {
                                    throw new SecurityException("The Entity Core handoff expired before a Node mission was created.");
                                }
                                if (mission != null) {
                                    if (!isExactNodeHandoffMission(mission, sourceEntityTaskId,
                                            sourceCoordinationMessageId, sourceDispatchReceiptId, objective)) {
                                        throw new SecurityException("The existing Node mission does not match the confirmed Entity Core handoff.");
                                    }
                                } else {
                                    JSONObject body = new JSONObject()
                                            .put("createdByAgentId", "commander")
                                            .put("objective", objective)
                                            .put("priority", 3)
                                            .put("scope", "finance_only")
                                            .put("targetRuntime", "node-agent-os")
                                            .put("sourceEntityTaskId", sourceEntityTaskId)
                                            .put("sourceCoordinationMessageId", sourceCoordinationMessageId)
                                            .put("sourceDispatchReceiptId", sourceDispatchReceiptId);
                                    mission = requestLocalAgentOs("/missions", "POST", body, bearerToken);
                                    if (!isExactNodeHandoffMission(mission, sourceEntityTaskId,
                                            sourceCoordinationMessageId, sourceDispatchReceiptId, objective)) {
                                        throw new IOException("Node Agent OS created a mission with unexpected origin metadata.");
                                    }
                                }
                                postLocalAgentReply(replyProxy, nodeMissionApprovalResponse(
                                        requestId, true, false, mission.optString("missionId", ""),
                                        sourceEntityTaskId, sourceCoordinationMessageId,
                                        sourceDispatchReceiptId, reused));
                            } catch (Exception error) {
                                postLocalAgentReply(replyProxy, errorResponseObject(
                                        requestId, "Node mission creation could not be confirmed. The source handoff remains available for recovery."));
                            } finally {
                                pendingNodeMissionApprovals.remove(approvalKey);
                            }
                            });
                        })
                .setOnCancelListener(ignored -> {
                    pendingNodeMissionApprovals.remove(approvalKey);
                    postLocalAgentReply(replyProxy, nodeMissionApprovalResponse(
                            requestId, false, true, null, sourceEntityTaskId,
                            sourceCoordinationMessageId, sourceDispatchReceiptId));
                })
                .setCancelable(true)
                .create();
        dialog.show();
    }

    private static boolean isExactNodeHandoffMission(
            JSONObject mission,
            String sourceEntityTaskId,
            String sourceCoordinationMessageId,
            String sourceDispatchReceiptId,
            String objective
    ) {
        String missionId = mission == null ? "" : mission.optString("missionId", "");
        return mission != null
                && missionId.matches("^[A-Za-z0-9_-]{1,180}$")
                && "finance_only".equals(mission.optString("scope", ""))
                && "commander".equals(mission.optString("createdByAgentId", ""))
                && "node-agent-os".equals(mission.optString("targetRuntime", ""))
                && objective.equals(mission.optString("objective", ""))
                && sourceEntityTaskId.equals(mission.optString("sourceEntityTaskId", ""))
                && sourceCoordinationMessageId.equals(mission.optString("sourceCoordinationMessageId", ""))
                && sourceDispatchReceiptId.equals(mission.optString("sourceDispatchReceiptId", ""));
    }

    private static JSONObject nodeMissionApprovalResponse(
            String requestId,
            boolean approved,
            boolean cancelled,
            String missionId,
            String sourceEntityTaskId,
            String sourceCoordinationMessageId,
            String sourceDispatchReceiptId
    ) {
        return nodeMissionApprovalResponse(requestId, approved, cancelled, missionId,
                sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId, false);
    }

    private static JSONObject nodeMissionApprovalResponse(
            String requestId,
            boolean approved,
            boolean cancelled,
            String missionId,
            String sourceEntityTaskId,
            String sourceCoordinationMessageId,
            String sourceDispatchReceiptId,
            boolean reused
    ) {
        try {
            JSONObject result = new JSONObject()
                    .put("approved", approved)
                    .put("cancelled", cancelled)
                    .put("missionId", missionId == null ? JSONObject.NULL : missionId)
                    .put("reused", reused)
                    .put("targetRuntime", "node-agent-os")
                    .put("sourceEntityTaskId", sourceEntityTaskId)
                    .put("sourceCoordinationMessageId", sourceCoordinationMessageId)
                    .put("sourceDispatchReceiptId", sourceDispatchReceiptId);
            return new JSONObject().put("requestId", requestId).put("ok", true).put("result", result);
        } catch (JSONException error) {
            return errorResponseObject(requestId, "The Node handoff confirmation response could not be created.");
        }
    }

    private void dispatchNodeAgentHandoffTask(
            String requestId, String accountId, String missionId,
            String sourceEntityTaskId, String sourceCoordinationMessageId, String sourceDispatchReceiptId,
            String agentId, String query, String targetTaskId, JSONObject calculation,
            boolean sourceCandidateProvided, JSONObject sourceCandidate, String observation,
            String subject, JavaScriptReplyProxy replyProxy
    ) {
        boolean dataScout = "data-scout".equals(agentId);
        boolean quantStrategist = "quant-strategist".equals(agentId);
        boolean riskAuditor = "risk-auditor".equals(agentId);
        boolean uxIntelligence = "ux-intelligence".equals(agentId);
        String safeQuery = query == null ? "" : query.trim();
        String safeTarget = targetTaskId == null ? "" : targetTaskId.trim();
        String safeObservation = observation == null ? "" : observation.trim();
        boolean validUxObservation = uxIntelligence && safeObservation.length() >= 20
                && safeObservation.length() <= 5000
                && !safeObservation.matches("(?s).*[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f].*")
                && !Pattern.compile("(?i)\\b(?:password|passcode|api[\\s_-]?key|secret|bearer token|access token|private key|recovery phrase)\\b").matcher(safeObservation).find()
                && !Pattern.compile("(?i)\\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}\\b").matcher(safeObservation).find()
                && !Pattern.compile("\\b(?:\\+?\\d[\\d ()-]{8,}\\d)\\b").matcher(safeObservation).find();
        String calculationToolId = calculation == null ? "" : calculation.optString("toolId", "");
        JSONObject calculationInput = calculation == null ? null : calculation.optJSONObject("toolInput");
        boolean validQuantCalculation = quantStrategist && calculation != null
                && ("quant.decimal.calculate".equals(calculationToolId)
                    || "quant.scenario.create".equals(calculationToolId))
                && calculationInput != null && calculation.length() <= 2
                && calculation.toString().length() <= 4096;
        boolean validSourceCandidateReference = sourceCandidate != null
                && sourceCandidate.length() == 2
                && sourceCandidate.optString("candidateId", "").matches("^claim_[a-f0-9]{20}$")
                && sourceCandidate.optString("sourceFactId", "").matches("^[A-Za-z0-9_-]{1,100}$");
        boolean validSourceBoundScenario = "quant.scenario.create".equals(calculationToolId)
                && calculationInput != null && calculationInput.length() == 3
                && calculationInput.has("bullChangePercent")
                && calculationInput.has("baseChangePercent")
                && calculationInput.has("stressChangePercent")
                && !calculationInput.has("baseValue");
        if (accountId == null || !accountId.matches("(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
                || missionId == null || !missionId.matches("^[A-Za-z0-9_-]{1,180}$")
                || sourceEntityTaskId == null || !sourceEntityTaskId.matches("^[A-Za-z0-9_-]{1,180}$")
                || sourceCoordinationMessageId == null || !sourceCoordinationMessageId.matches("^[A-Za-z0-9_-]{1,180}$")
                || sourceDispatchReceiptId == null || !sourceDispatchReceiptId.equals("dispatch_receipt_" + sourceCoordinationMessageId)
                || (!dataScout && !quantStrategist && !riskAuditor && !uxIntelligence)
                || (dataScout && (safeQuery.isEmpty() || safeQuery.length() > 240
                    || safeQuery.matches(".*[\\u0000-\\u001f\\u007f].*") || !safeTarget.isEmpty() || calculation != null || !safeObservation.isEmpty()))
                || (quantStrategist && (!safeTarget.matches("^[A-Za-z0-9_-]{1,180}$")
                    || !safeQuery.isEmpty() || !validQuantCalculation || !safeObservation.isEmpty()
                    || (sourceCandidateProvided && (!validSourceCandidateReference || !validSourceBoundScenario))))
                || (sourceCandidateProvided != (sourceCandidate != null))
                || (!quantStrategist && sourceCandidateProvided)
                || (riskAuditor && (!safeTarget.matches("^[A-Za-z0-9_-]{1,180}$")
                    || !safeQuery.isEmpty() || calculation != null || !safeObservation.isEmpty()))
                || (uxIntelligence && (!validUxObservation || !safeQuery.isEmpty() || !safeTarget.isEmpty() || calculation != null))
                || subject == null || subject.trim().isEmpty() || subject.length() > 160
                || subject.matches(".*[\\u0000-\\u001f\\u007f].*")) {
            replyProxy.postMessage(errorResponse(requestId, "The Node specialist task request is invalid or exceeds its limits."));
            return;
        }
        String approvalKey = accountId + ":" + sourceCoordinationMessageId + ":" + agentId + ":" + safeTarget
                + (sourceCandidateProvided ? ":" + sourceCandidate.optString("candidateId", "") : "");
        if (!pendingNodeTaskApprovals.add(approvalKey)) {
            replyProxy.postMessage(errorResponse(requestId, "A native approval for this Node specialist task is already open."));
            return;
        }
        localAgentExecutor.execute(() -> {
            try {
                String token = credentialStore.getLocalAgentToken(accountId);
                if (token == null) throw new SecurityException("Pair the Node Agent OS companion to this signed-in account first.");
                JSONObject snapshot = requestLocalAgentOs("/missions/" + missionId + "/handoff", "GET", null, token);
                JSONObject mission = snapshot.optJSONObject("mission");
                if (!isExactNodeHandoffOrigin(mission, missionId, sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId)) {
                    throw new SecurityException("The Node mission does not match the exact accepted Entity Core source tuple.");
                }
                if (riskAuditor && !isNodeRiskTargetReady(mission, safeTarget)) {
                    throw new SecurityException("Risk Auditor may review only an exact completed, unverified Data Scout, Quant Strategist or UX Intelligence task in this mission.");
                }
                if (quantStrategist && !isNodeQuantSourceReady(mission, safeTarget)) {
                    throw new SecurityException("Quant Strategist requires the exact Data Scout task to pass Risk Auditor verification first.");
                }
                JSONObject sourceCandidateDetails = null;
                if (sourceCandidateProvided) {
                    sourceCandidateDetails = findNodeQuantSourceCandidate(mission, safeTarget, sourceCandidate);
                    if (sourceCandidateDetails == null) {
                        throw new SecurityException("The selected Quant source candidate is no longer present in the exact Risk-reviewed mission snapshot.");
                    }
                }
                JSONObject existingTask = uxIntelligence ? null
                        : findNodeHandoffTask(mission, agentId, safeTarget,
                            sourceCandidateProvided ? sourceCandidate.optString("candidateId", "") : "");
                JSONObject approvedCandidateDetails = sourceCandidateDetails;
                runOnUiThread(() -> showNodeHandoffTaskApprovalDialog(
                        requestId, approvalKey, accountId, missionId, sourceEntityTaskId,
                        sourceCoordinationMessageId, sourceDispatchReceiptId, agentId,
                        safeQuery, safeTarget, calculation, sourceCandidateProvided, sourceCandidate,
                        approvedCandidateDetails, safeObservation, subject, existingTask, replyProxy));
            } catch (Exception error) {
                pendingNodeTaskApprovals.remove(approvalKey);
                postLocalAgentReply(replyProxy, errorResponseObject(
                        requestId, "Node task preparation failed. No specialist task was executed."));
            }
        });
    }

    private void showNodeHandoffTaskApprovalDialog(
            String requestId, String approvalKey, String accountId, String missionId,
            String sourceEntityTaskId, String sourceCoordinationMessageId, String sourceDispatchReceiptId,
            String agentId, String query, String targetTaskId, JSONObject calculation,
            boolean sourceCandidateProvided, JSONObject sourceCandidate, JSONObject sourceCandidateDetails,
            String observation, String subject, JSONObject existingTask, JavaScriptReplyProxy replyProxy
    ) {
        if (webView == null || webView.getUrl() == null || !isAppOrigin(Uri.parse(webView.getUrl()))) {
            pendingNodeTaskApprovals.remove(approvalKey);
            postLocalAgentReply(replyProxy, errorResponseObject(requestId, "Return to the trusted DarkFinMo page before approving Node specialist work."));
            return;
        }
        boolean dataScout = "data-scout".equals(agentId);
        boolean riskAuditor = "risk-auditor".equals(agentId);
        boolean quantStrategist = "quant-strategist".equals(agentId);
        boolean uxIntelligence = "ux-intelligence".equals(agentId);
        String existingId = existingTask == null ? "" : existingTask.optString("taskId", "");
        String existingStatus = existingTask == null ? "not_created" : existingTask.optString("status", "");
        String existingTaskSummary = uxIntelligence
                ? "An existing task with this exact observation hash will be recovered instead of duplicated."
                : (existingId.isEmpty() ? "none" : existingId + " · " + existingStatus);
        String details = riskAuditor
                ? "Risk Auditor will independently inspect specialist task " + targetTaskId + "."
                : quantStrategist
                    ? "Quant Strategist will execute only this owner-approved deterministic calculation after the Data Scout artifact-integrity review has passed for task " + targetTaskId + ":\n" + calculation
                        + (sourceCandidateProvided ? "\n\nRisk-reviewed source candidate (still unverified):"
                            + "\nCandidate: " + sourceCandidate.optString("candidateId", "")
                            + "\nSource fact: " + sourceCandidate.optString("sourceFactId", "")
                            + "\nEntity: " + sourceCandidateDetails.optString("entityKey", "")
                            + "\nMetric: " + sourceCandidateDetails.optString("metricPhrase", "")
                            + "\nReporting period: " + sourceCandidateDetails.optString("reportingPeriodKey", "")
                            + "\nBase value derived by Node: " + sourceCandidateDetails.opt("baseValue")
                                + " " + sourceCandidateDetails.optString("unitKey", "")
                            + "\nPublisher: " + sourceCandidateDetails.optString("sourceDomain", "")
                            + "\nRetrieved: " + sourceCandidateDetails.optString("retrievedAtUtc", "")
                            + "\nClaim truth and source independence are not assessed. This is a hypothetical sensitivity, not a forecast."
                            : "")
                    : uxIntelligence
                        ? "UX Intelligence will create a six-dimension mention index from this owner-supplied observation. It is processed in memory only, not retained in the task ledger, and expires from process memory after 15 minutes:\n\n" + observation
                        : "Data Scout will search permitted public finance sources for:\n" + query;
        String message = "Entity Core request:\n" + subject
                + "\n\nNode mission: " + missionId
                + "\nSource Entity Core task: " + sourceEntityTaskId
                + "\nSource coordination message: " + sourceCoordinationMessageId
                + "\n\n" + details
                + "\n\nExisting task: " + existingTaskSummary
                + "\n\nOnly this exact assigned task may be run. Execution uses the locally assigned model and permitted local tools. If the model is unavailable, the task remains queued. No trade, broker order, external financial transaction, permission change, secret access or production deployment will occur.";
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(riskAuditor ? "Approve & run Risk Auditor?"
                        : quantStrategist ? "Approve & run Quant Strategist?"
                        : uxIntelligence ? "Approve & run UX Intelligence?" : "Approve & run Data Scout?")
                .setMessage(message)
                .setNegativeButton("Cancel", (ignored, which) -> {
                    pendingNodeTaskApprovals.remove(approvalKey);
                    postLocalAgentReply(replyProxy, nodeHandoffTaskApprovalResponse(
                            requestId, false, true, false, missionId, null, agentId, null,
                            "cancelled", null, null, null, sourceEntityTaskId,
                            sourceCoordinationMessageId, sourceDispatchReceiptId));
                })
                .setPositiveButton("Approve & run exact task", (ignored, which) -> {
                    if (webView == null || webView.getUrl() == null || !isAppOrigin(Uri.parse(webView.getUrl()))) {
                        pendingNodeTaskApprovals.remove(approvalKey);
                        postLocalAgentReply(replyProxy, errorResponseObject(requestId, "The trusted DarkFinMo page is no longer active."));
                        return;
                    }
                    localAgentExecutor.execute(() -> {
                        try {
                            String token = credentialStore.getLocalAgentToken(accountId);
                            if (token == null) throw new SecurityException("The Node Agent OS pairing no longer belongs to this account.");
                            JSONObject before = requestLocalAgentOs("/missions/" + missionId + "/handoff", "GET", null, token);
                            JSONObject mission = before.optJSONObject("mission");
                            if (!isExactNodeHandoffOrigin(mission, missionId, sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId)) {
                                throw new SecurityException("The Node mission origin changed before execution.");
                            }
                            if (riskAuditor && !isNodeRiskTargetReady(mission, targetTaskId)) {
                                throw new SecurityException("The exact specialist task is no longer eligible for Risk review.");
                            }
                            if (quantStrategist && !isNodeQuantSourceReady(mission, targetTaskId)) {
                                throw new SecurityException("The exact Data Scout source is no longer Risk-verified for Quant execution.");
                            }
                            if (sourceCandidateProvided
                                    && findNodeQuantSourceCandidate(mission, targetTaskId, sourceCandidate) == null) {
                                throw new SecurityException("The selected Quant source candidate changed or expired before owner approval.");
                            }
                            JSONObject taskBody = new JSONObject().put("agentId", agentId);
                            if (riskAuditor || quantStrategist) taskBody.put("targetTaskId", targetTaskId);
                            if (quantStrategist) {
                                taskBody.put("calculation", calculation);
                                if (sourceCandidateProvided) taskBody.put("sourceCandidate", sourceCandidate);
                            }
                            if (dataScout) taskBody.put("query", query);
                            if (uxIntelligence) taskBody.put("observation", observation);
                            JSONObject taskResponse = requestLocalAgentOs(
                                    "/missions/" + missionId + "/handoff-tasks", "POST", taskBody, token);
                            JSONObject task = taskResponse.optJSONObject("task");
                            if (task == null || !missionId.equals(task.optString("missionId", ""))
                                    || !agentId.equals(task.optString("agentId", ""))
                                    || !task.optString("taskId", "").matches("^[A-Za-z0-9_-]{1,180}$")) {
                                throw new IOException("Node Agent OS returned a task outside the confirmed handoff contract.");
                            }
                            String taskId = task.getString("taskId");
                            String status = task.optString("status", "");
                            String runStatus = "not_claimable";
                            String runId = null;
                            String outputHash = task.optString("outputHash", null);
                            String errorCode = null;
                            if ("queued".equals(status) || (uxIntelligence && "running".equals(status))) {
                                // UX restart recovery re-requests only this exact task; Node reclaims it only if its own lease expired.
                                JSONObject run = requestLocalAgentOs("/tasks/" + taskId + "/run", "POST",
                                        new JSONObject().put("agentId", agentId), token);
                                runStatus = run.optString("status", "unknown");
                                runId = run.isNull("runId") ? null : run.optString("runId", null);
                                outputHash = run.isNull("outputHash") ? outputHash : run.optString("outputHash", null);
                                errorCode = run.isNull("errorCode") ? null : run.optString("errorCode", null);
                                JSONObject after = requestLocalAgentOs("/missions/" + missionId + "/handoff", "GET", null, token);
                                JSONObject afterMission = after.optJSONObject("mission");
                                if (!isExactNodeHandoffOrigin(afterMission, missionId, sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId)) {
                                    throw new SecurityException("The Node mission origin changed before the final task status read.");
                                }
                                JSONObject afterTask = uxIntelligence
                                        ? findNodeHandoffTaskById(afterMission, taskId)
                                        : findNodeHandoffTask(afterMission, agentId, targetTaskId,
                                            sourceCandidateProvided ? sourceCandidate.optString("candidateId", "") : "");
                                if (afterTask == null || !taskId.equals(afterTask.optString("taskId", ""))) {
                                    throw new SecurityException("The exact Node task is missing from the final mission snapshot.");
                                }
                                status = afterTask.optString("status", status);
                                if (outputHash == null || outputHash.isEmpty()) outputHash = afterTask.optString("outputHash", null);
                            } else if ("completed".equals(status)) {
                                runStatus = "already_completed";
                            } else if ("running".equals(status)) {
                                runStatus = "already_running";
                                errorCode = "task_already_running";
                            } else {
                                errorCode = "task_not_queued";
                            }
                            postLocalAgentReply(replyProxy, nodeHandoffTaskApprovalResponse(
                                    requestId, true, false, taskResponse.optBoolean("reused", false),
                                    missionId, taskId, agentId, status, runStatus, runId,
                                    outputHash, errorCode, sourceEntityTaskId,
                                    sourceCoordinationMessageId, sourceDispatchReceiptId));
                        } catch (Exception error) {
                            postLocalAgentReply(replyProxy, errorResponseObject(
                                    requestId, "Node specialist execution could not be confirmed. No other queued task was selected; inspect the exact mission before retrying."));
                        } finally {
                            pendingNodeTaskApprovals.remove(approvalKey);
                        }
                    });
                })
                .setOnCancelListener(ignored -> {
                    pendingNodeTaskApprovals.remove(approvalKey);
                    postLocalAgentReply(replyProxy, nodeHandoffTaskApprovalResponse(
                            requestId, false, true, false, missionId, null, agentId, null,
                            "cancelled", null, null, null, sourceEntityTaskId,
                            sourceCoordinationMessageId, sourceDispatchReceiptId));
                })
                .setCancelable(true)
                .create();
        dialog.show();
    }

    private static boolean isExactNodeHandoffOrigin(
            JSONObject mission, String missionId, String sourceEntityTaskId,
            String sourceCoordinationMessageId, String sourceDispatchReceiptId
    ) {
        return mission != null
                && missionId.equals(mission.optString("missionId", ""))
                && "finance_only".equals(mission.optString("scope", ""))
                && "node-agent-os".equals(mission.optString("targetRuntime", ""))
                && sourceEntityTaskId.equals(mission.optString("sourceEntityTaskId", ""))
                && sourceCoordinationMessageId.equals(mission.optString("sourceCoordinationMessageId", ""))
                && sourceDispatchReceiptId.equals(mission.optString("sourceDispatchReceiptId", ""));
    }

    private static JSONObject findNodeHandoffTaskById(JSONObject mission, String taskId) {
        JSONArray tasks = mission == null ? null : mission.optJSONArray("tasks");
        if (tasks == null) return null;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task != null && taskId.equals(task.optString("taskId", ""))) return task;
        }
        return null;
    }

    private static JSONObject findNodeHandoffTask(JSONObject mission, String agentId, String targetTaskId, String sourceCandidateId) {
        JSONArray tasks = mission == null ? null : mission.optJSONArray("tasks");
        if (tasks == null) return null;
        String selectedCandidateId = sourceCandidateId == null ? "" : sourceCandidateId;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null || !agentId.equals(task.optString("agentId", ""))) continue;
            if ("data-scout".equals(agentId) && "finance_research".equals(task.optString("taskType", ""))) return task;
            if ("quant-strategist".equals(agentId) && "quantitative_review".equals(task.optString("taskType", ""))
                    && targetTaskId.equals(task.optString("targetTaskId", ""))) {
                String storedCandidateId = task.optString("sourceCandidateId", "");
                if (selectedCandidateId.equals(storedCandidateId)) return task;
            }
            if ("risk-auditor".equals(agentId) && "risk_review".equals(task.optString("taskType", ""))
                    && targetTaskId.equals(task.optString("targetTaskId", ""))) return task;
        }
        return null;
    }

    private static JSONObject findNodeQuantSourceCandidate(JSONObject mission, String sourceTaskId, JSONObject selection) {
        if (mission == null || selection == null
                || !selection.optString("candidateId", "").matches("^claim_[a-f0-9]{20}$")
                || !selection.optString("sourceFactId", "").matches("^[A-Za-z0-9_-]{1,100}$")) return null;
        JSONArray candidates = mission.optJSONArray("quantSourceCandidates");
        if (candidates == null) return null;
        String candidateId = selection.optString("candidateId", "");
        String sourceFactId = selection.optString("sourceFactId", "");
        for (int i = 0; i < candidates.length(); i++) {
            JSONObject candidate = candidates.optJSONObject(i);
            if (candidate == null
                    || !candidateId.equals(candidate.optString("candidateId", ""))
                    || !sourceFactId.equals(candidate.optString("sourceFactId", ""))
                    || !sourceTaskId.equals(candidate.optString("sourceTaskId", ""))
                    || !"candidate_unverified".equals(candidate.optString("status", ""))
                    || !"not_assessed".equals(candidate.optString("claimTruthStatus", ""))
                    || !"not_assessed".equals(candidate.optString("sourceIndependenceStatus", ""))
                    || !"illustrative_sensitivity_not_forecast".equals(candidate.optString("interpretation", ""))
                    || candidate.optString("entityKey", "").isEmpty()
                    || candidate.optString("metricPhrase", "").isEmpty()
                    || candidate.optString("reportingPeriodKey", "").isEmpty()
                    || candidate.optString("unitKey", "").isEmpty()
                    || candidate.optString("sourceDomain", "").isEmpty()
                    || !candidate.optString("sourceUrl", "").matches("^https://[^\\s]+$")
                    || !Double.isFinite(candidate.optDouble("baseValue", Double.NaN))
                    || candidate.optDouble("baseValue", Double.NaN) <= 0
                    || !candidate.optString("retrievedAtUtc", "").matches("^\\d{4}-\\d{2}-\\d{2}T.*Z$")) continue;
            return candidate;
        }
        return null;
    }

    private static boolean isNodeQuantSourceReady(JSONObject mission, String targetTaskId) {
        JSONArray tasks = mission == null ? null : mission.optJSONArray("tasks");
        if (tasks == null) return false;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null || !targetTaskId.equals(task.optString("taskId", ""))) continue;
            return "data-scout".equals(task.optString("agentId", ""))
                    && "finance_research".equals(task.optString("taskType", ""))
                    && "completed".equals(task.optString("status", ""))
                    && "passed".equals(task.optString("verificationStatus", ""))
                    && task.optString("outputHash", "").matches("^sha256:[a-f0-9]{64}$");
        }
        return false;
    }

    private static boolean isNodeRiskTargetReady(JSONObject mission, String targetTaskId) {
        JSONArray tasks = mission == null ? null : mission.optJSONArray("tasks");
        if (tasks == null) return false;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null || !targetTaskId.equals(task.optString("taskId", ""))) continue;
            String taskAgent = task.optString("agentId", "");
            String taskType = task.optString("taskType", "");
            return (("data-scout".equals(taskAgent) && "finance_research".equals(taskType))
                    || ("quant-strategist".equals(taskAgent) && "quantitative_review".equals(taskType))
                    || ("ux-intelligence".equals(taskAgent) && "first_party_experience_review".equals(taskType)))
                    && "completed".equals(task.optString("status", ""))
                    && "pending".equals(task.optString("verificationStatus", ""))
                    && task.optString("outputHash", "").matches("^sha256:[a-f0-9]{64}$");
        }
        return false;
    }

    private static JSONObject nodeHandoffTaskApprovalResponse(
            String requestId, boolean approved, boolean cancelled, boolean reused,
            String missionId, String taskId, String agentId, String taskStatus,
            String runStatus, String runId, String outputHash, String errorCode,
            String sourceEntityTaskId, String sourceCoordinationMessageId, String sourceDispatchReceiptId
    ) {
        try {
            JSONObject result = new JSONObject()
                    .put("approved", approved).put("cancelled", cancelled).put("reused", reused)
                    .put("missionId", missionId)
                    .put("taskId", taskId == null ? JSONObject.NULL : taskId)
                    .put("agentId", agentId)
                    .put("taskStatus", taskStatus == null ? JSONObject.NULL : taskStatus)
                    .put("runStatus", runStatus == null ? JSONObject.NULL : runStatus)
                    .put("runId", runId == null ? JSONObject.NULL : runId)
                    .put("outputHash", outputHash == null ? JSONObject.NULL : outputHash)
                    .put("errorCode", errorCode == null ? JSONObject.NULL : errorCode)
                    .put("sourceEntityTaskId", sourceEntityTaskId)
                    .put("sourceCoordinationMessageId", sourceCoordinationMessageId)
                    .put("sourceDispatchReceiptId", sourceDispatchReceiptId);
            return new JSONObject().put("requestId", requestId).put("ok", true).put("result", result);
        } catch (JSONException error) {
            return errorResponseObject(requestId, "The Node specialist task result could not be created.");
        }
    }

    private void dispatchLocalAgentRequest(
            String requestId,
            String accountId,
            String path,
            String method,
            JSONObject body,
            JavaScriptReplyProxy replyProxy
    ) {
        if (!("/models/status".equals(path) && "GET".equals(method))
                && !("/models/assignments".equals(path) && "GET".equals(method))
                && !("/models/chat".equals(path) && "POST".equals(method))
                && !("/models/inspect".equals(path) && "POST".equals(method))
                && !("/models/assign".equals(path) && "POST".equals(method))
                && !("/models/recommend".equals(path) && "POST".equals(method))
                && !(path != null && path.matches("^/missions/[A-Za-z0-9_-]{1,180}/handoff$")
                    && "GET".equals(method) && (body == null || body.length() == 0))
                && !("/performance".equals(path) && "GET".equals(method)
                    && (body == null || body.length() == 0))) {
            replyProxy.postMessage(errorResponse(requestId, "The local Agent OS route is not allowlisted."));
            return;
        }
        if ("/models/chat".equals(path) || "/models/assign".equals(path) || "/models/recommend".equals(path)) {
            try {
                if ("/models/chat".equals(path)) validateLocalAgentChatBody(body);
                else if ("/models/assign".equals(path)) validateLocalAgentModelAssignmentBody(body);
                else validateLocalAgentModelRecommendationBody(body);
            } catch (Exception error) {
                replyProxy.postMessage(errorResponse(requestId, "The local model request is invalid or exceeds its limits."));
                return;
            }
        }
        localAgentExecutor.execute(() -> {
            try {
                String bearerToken = credentialStore.getLocalAgentToken(accountId);
                if (bearerToken == null) {
                    postLocalAgentReply(replyProxy, errorResponseObject(
                            requestId, "Pair the Termux Agent OS companion before using this model."
                    ));
                    return;
                }
                JSONObject result = requestLocalAgentOs(path, method, body, bearerToken);
                JSONObject response = new JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("localAgentPaired", true)
                        .put("result", result);
                postLocalAgentReply(replyProxy, response);
                } catch (Exception error) {
                if ("/models/status".equals(path)) {
                    try {
                        JSONObject response = new JSONObject()
                                .put("requestId", requestId)
                                .put("ok", true)
                                .put("localAgentPaired", true)
                                .put("result", new JSONObject()
                                        .put("connected", false)
                                        .put("cloudFallbackEnabled", false)
                                        .put("error", "The Termux Agent OS is not responding on this phone."));
                        postLocalAgentReply(replyProxy, response);
                    } catch (JSONException ignored) {
                        postLocalAgentReply(replyProxy, errorResponseObject(requestId, "The local Agent OS is unavailable."));
                    }
                } else {
                    postLocalAgentReply(replyProxy, errorResponseObject(
                            requestId, "The local Agent OS is unavailable or rejected the request. Check that Termux is running and paired."
                    ));
                }
            }
        });
    }

    private static void validateLocalAgentChatBody(JSONObject body) throws JSONException {
        if (body == null) throw new IllegalArgumentException("Model request body is missing.");
        String agentId = body.optString("agentId", "");
        if (!LOCAL_AGENT_ID_PATTERN.matcher(agentId).matches()) {
            throw new IllegalArgumentException("Agent identity is invalid.");
        }
        org.json.JSONArray messages = body.optJSONArray("messages");
        if (messages == null || messages.length() < 1 || messages.length() > 12) {
            throw new IllegalArgumentException("Model message count is invalid.");
        }
        for (int index = 0; index < messages.length(); index++) {
            JSONObject message = messages.optJSONObject(index);
            String role = message == null ? "" : message.optString("role", "");
            String messageContent = message == null ? "" : message.optString("content", "");
            if (!("system".equals(role) || "user".equals(role) || "assistant".equals(role))
                    || messageContent.trim().isEmpty() || messageContent.length() > 12_000) {
                throw new IllegalArgumentException("Model message is invalid.");
            }
        }
        JSONObject format = body.optJSONObject("format");
        if (format == null || !"object".equals(format.optString("type", ""))) {
            throw new IllegalArgumentException("A structured object response schema is required.");
        }
        if (format.toString().getBytes(StandardCharsets.UTF_8).length > LOCAL_AGENT_REQUEST_LIMIT) {
            throw new IllegalArgumentException("Response schema exceeds the size limit.");
        }
        double temperature = body.optDouble("temperature", 0.15);
        int numPredict = body.optInt("numPredict", 512);
        if (Double.isNaN(temperature) || temperature < 0 || temperature > 1
                || numPredict < 32 || numPredict > 2048) {
            throw new IllegalArgumentException("Inference parameters are outside the allowed range.");
        }
        if (body.toString().getBytes(StandardCharsets.UTF_8).length > LOCAL_AGENT_REQUEST_LIMIT) {
            throw new IllegalArgumentException("Model request exceeds the size limit.");
        }
    }

    private static void validateLocalAgentModelRecommendationBody(JSONObject body) throws JSONException {
        if (body == null || body.length() != 3
                || !body.has("requestedByAgentId") || !body.has("agentId") || !body.has("taskProfile")) {
            throw new IllegalArgumentException("Model recommendation accepts only requester, agentId and taskProfile.");
        }
        if (!"commander".equals(body.optString("requestedByAgentId", ""))) {
            throw new IllegalArgumentException("Only Commander may request a local model recommendation.");
        }
        String agentId = body.optString("agentId", "");
        if (!("commander".equals(agentId) || "data-scout".equals(agentId)
                || "quant-strategist".equals(agentId) || "risk-auditor".equals(agentId)
                || "ux-intelligence".equals(agentId) || "evolution-agent".equals(agentId))) {
            throw new IllegalArgumentException("The requested local Agent OS identity is not canonical.");
        }
        JSONObject taskProfile = body.optJSONObject("taskProfile");
        if (taskProfile == null || taskProfile.length() < 2 || taskProfile.length() > 4) {
            throw new IllegalArgumentException("A bounded task profile is required.");
        }
        java.util.Iterator<String> profileKeys = taskProfile.keys();
        while (profileKeys.hasNext()) {
            String key = profileKeys.next();
            if (!("taskType".equals(key) || "complexity".equals(key)
                    || "maxMedianLatencyMs".equals(key) || "maxModelStorageBytes".equals(key))) {
                throw new IllegalArgumentException("The task profile contains an unsupported field.");
            }
        }
        String taskType = taskProfile.optString("taskType", "");
        String complexity = taskProfile.optString("complexity", "");
        if (!taskType.matches("^[a-z][a-z0-9_]{1,79}$")
                || !("routine".equals(complexity) || "standard".equals(complexity) || "complex".equals(complexity))) {
            throw new IllegalArgumentException("The task type or complexity is invalid.");
        }
        if (taskProfile.has("maxMedianLatencyMs")) {
            Object raw = taskProfile.opt("maxMedianLatencyMs");
            if (!(raw instanceof Number)) throw new IllegalArgumentException("Latency budget must be numeric.");
            double value = ((Number) raw).doubleValue();
            if (!Double.isFinite(value) || value != Math.rint(value) || value < 1 || value > 120_000) {
                throw new IllegalArgumentException("Latency budget is outside the allowed range.");
            }
        }
        if (taskProfile.has("maxModelStorageBytes")) {
            Object raw = taskProfile.opt("maxModelStorageBytes");
            if (!(raw instanceof Number)) throw new IllegalArgumentException("Storage budget must be numeric.");
            double value = ((Number) raw).doubleValue();
            if (!Double.isFinite(value) || value != Math.rint(value) || value < 0 || value > 100_000_000_000d) {
                throw new IllegalArgumentException("Storage budget is outside the allowed range.");
            }
        }
        if (body.toString().getBytes(StandardCharsets.UTF_8).length > 8_192) {
            throw new IllegalArgumentException("The model recommendation request exceeds its size limit.");
        }
    }

    private static void validateLocalAgentModelAssignmentBody(JSONObject body) throws JSONException {
        if (body == null || body.length() != 2
                || !body.has("agentId") || !body.has("modelName")) {
            throw new IllegalArgumentException("Model assignment accepts only agentId and modelName.");
        }
        String agentId = body.optString("agentId", "");
        String modelName = body.optString("modelName", "").trim();
        if (!("commander".equals(agentId) || "data-scout".equals(agentId)
                || "quant-strategist".equals(agentId) || "risk-auditor".equals(agentId)
                || "ux-intelligence".equals(agentId))) {
            throw new IllegalArgumentException("The requested local Agent OS identity is not assignable.");
        }
        if (modelName.isEmpty() || modelName.length() > 160
                || modelName.matches(".*[\\u0000-\\u001f\\u007f].*")) {
            throw new IllegalArgumentException("The selected installed model identifier is invalid.");
        }
        if (body.toString().getBytes(StandardCharsets.UTF_8).length > 8_192) {
            throw new IllegalArgumentException("The model assignment request exceeds its size limit.");
        }
    }

    private JSONObject requestLocalAgentOs(
            String path,
            String method,
            JSONObject body,
            String bearerToken
    ) throws IOException, JSONException {
        boolean nodeHandoffTaskCreate = path != null
                && path.matches("^/missions/[A-Za-z0-9_-]{1,180}/handoff-tasks$")
                && "POST".equals(method);
        boolean nodeHandoffTaskRun = path != null
                && path.matches("^/tasks/[A-Za-z0-9_-]{1,180}/run$")
                && "POST".equals(method);
        if (!("/models/status".equals(path) && "GET".equals(method))
                && !("/models/assignments".equals(path) && "GET".equals(method))
                && !("/models/chat".equals(path) && "POST".equals(method))
                && !("/models/inspect".equals(path) && "POST".equals(method))
                && !("/models/assign".equals(path) && "POST".equals(method))
                && !("/models/recommend".equals(path) && "POST".equals(method))
                && !("/missions".equals(path) && "POST".equals(method))
                && !("GET".equals(method) && path.matches("^/missions/by-source-message/[A-Za-z0-9_-]{1,180}$"))
                && !("GET".equals(method) && path.matches("^/missions/[A-Za-z0-9_-]{1,180}/handoff$"))
                && !("/performance".equals(path) && "GET".equals(method)
                    && (body == null || body.length() == 0))
                && !nodeHandoffTaskCreate && !nodeHandoffTaskRun) {
            throw new SecurityException("The requested local Agent OS route is not allowlisted.");
        }
        HttpURLConnection connection = (HttpURLConnection) new URL(LOCAL_AGENT_OS_ORIGIN + path).openConnection();
        activeLocalAgentConnection = connection;
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(3_000);
            connection.setReadTimeout("/models/chat".equals(path) ? 120_000
                    : nodeHandoffTaskRun ? 240_000
                    : nodeHandoffTaskCreate || "/models/recommend".equals(path) || "/missions".equals(path) ? 20_000
                    : path.matches("^/missions/[A-Za-z0-9_-]{1,180}/handoff$") ? 25_000 : 8_000);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Authorization", "Bearer " + bearerToken);
            connection.setRequestProperty("Accept", "application/json");
            connection.setUseCaches(false);
            if ("POST".equals(method)) {
                byte[] encoded = body.toString().getBytes(StandardCharsets.UTF_8);
                if (encoded.length > LOCAL_AGENT_REQUEST_LIMIT) {
                    throw new IOException("The local model request exceeds the native bridge limit.");
                }
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(encoded.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(encoded);
                } finally {
                    java.util.Arrays.fill(encoded, (byte) 0);
                }
            }

            int statusCode = connection.getResponseCode();
            InputStream stream = statusCode >= 200 && statusCode < 300
                    ? connection.getInputStream() : connection.getErrorStream();
            if (stream == null) throw new IOException("The local Agent OS returned an empty response.");
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            try (InputStream input = stream) {
                byte[] chunk = new byte[4096];
                int read;
                while ((read = input.read(chunk)) != -1) {
                    if (buffer.size() + read > LOCAL_AGENT_RESPONSE_LIMIT) {
                        throw new IOException("The local Agent OS response exceeds the native bridge limit.");
                    }
                    buffer.write(chunk, 0, read);
                }
                java.util.Arrays.fill(chunk, (byte) 0);
            }
            if (statusCode < 200 || statusCode >= 300) {
                throw new IOException("The local Agent OS rejected the request (HTTP " + statusCode + ").");
            }
            return new JSONObject(buffer.toString(StandardCharsets.UTF_8.name()));
        } finally {
            activeLocalAgentConnection = null;
            connection.disconnect();
        }
    }

    private void postLocalAgentReply(JavaScriptReplyProxy replyProxy, JSONObject response) {
        String payload = response.toString();
        runOnUiThread(() -> {
            if (webView != null && webView.getUrl() != null
                    && isAppOrigin(Uri.parse(webView.getUrl()))) replyProxy.postMessage(payload);
        });
    }

    private static JSONObject errorResponseObject(String requestId, String message) {
        try {
            return new JSONObject()
                    .put("requestId", requestId)
                    .put("ok", false)
                    .put("message", message);
        } catch (JSONException ignored) {
            return new JSONObject();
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
        HttpURLConnection active = activeLocalAgentConnection;
        if (active != null) active.disconnect();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (deviceRunnerLoop != null) deviceRunnerLoop.close();
        HttpURLConnection active = activeLocalAgentConnection;
        if (active != null) active.disconnect();
        localAgentExecutor.shutdownNow();
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
