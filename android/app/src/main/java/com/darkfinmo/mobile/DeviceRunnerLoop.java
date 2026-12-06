package com.darkfinmo.mobile;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Explicitly started, foreground-only queue poller. It is stopped whenever the
 * Activity leaves the foreground; it is not a Service, WorkManager job or boot worker.
 */
final class DeviceRunnerLoop {
    interface Listener {
        void onTaskClaimed(JSONObject task);
        void onStatus(String status, boolean running);
    }

    interface Completion {
        void onFinished(boolean success, String message);
    }

    private static final long POLL_INTERVAL_MS = 7_000L;
    private static final long CLAIM_HEARTBEAT_INTERVAL_MS = 30_000L;
    private static final long MAX_TASK_RUNTIME_MS = 4 * 60_000L;
    private static final Set<String> ALLOWED_TASK_TYPES = new HashSet<>(Arrays.asList(
            "research", "repository_inspection", "code_review",
            "document_processing", "data_processing", "patch_proposal"
    ));

    private final DeviceCredentialStore credentialStore;
    private final Listener listener;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final ExecutorService actionExecutor = Executors.newSingleThreadExecutor();
    private volatile Thread pollThread;
    private volatile String accountId;
    private volatile ActiveTask activeTask;

    DeviceRunnerLoop(DeviceCredentialStore credentialStore, Listener listener) {
        this.credentialStore = credentialStore;
        this.listener = listener;
    }

    synchronized boolean start(String ownerAccountId) throws java.security.GeneralSecurityException, IOException {
        if (ownerAccountId == null || ownerAccountId.trim().isEmpty()) {
            throw new SecurityException("Sign in before starting the Android task session.");
        }
        if (running.get()) return false;
        Thread previous = pollThread;
        if (previous != null && previous.isAlive()) {
            throw new IllegalStateException("The previous foreground session is still releasing its task lease. Try again once it has stopped.");
        }
        DeviceCredentialStore.RunnerCredentials credentials =
                credentialStore.getRunnerCredentials(ownerAccountId);
        if (credentials == null || !credentials.isUsable()) {
            throw new SecurityException("Pair this device and refresh the signed-in session before running tasks.");
        }
        accountId = ownerAccountId;
        running.set(true);
        pollThread = new Thread(this::runLoop, "darkfinmo-device-runner");
        pollThread.setDaemon(true);
        pollThread.start();
        listener.onStatus("Foreground task session started.", true);
        return true;
    }

    synchronized void stop() {
        if (!running.getAndSet(false)) return;
        Thread thread = pollThread;
        if (thread != null) thread.interrupt();
        listener.onStatus("Foreground task session stopped.", false);
    }

    boolean isRunning() {
        return running.get();
    }

    synchronized void close() {
        stop();
        actionExecutor.shutdownNow();
    }

    void completeTask(String taskId, JSONObject result, Completion completion) {
        if (taskId == null || result == null) {
            completion.onFinished(false, "The completed task payload is invalid.");
            return;
        }
        actionExecutor.execute(() -> {
            ActiveTask current = activeTask;
            if (current == null || !current.taskId.equals(taskId) || !running.get()) {
                completion.onFinished(false, "The task is no longer active on this device.");
                return;
            }
            try {
                if (result.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 12_000) {
                    throw new IOException("The task result exceeds the 12 KiB database limit.");
                }
                DeviceCredentialStore.RunnerCredentials credentials =
                        credentialStore.getRunnerCredentials(accountId);
                JSONObject request = new JSONObject()
                        .put("p_device_id", credentials.deviceId)
                        .put("p_task_id", current.taskId)
                        .put("p_lease_token", current.leaseToken)
                        .put("p_device_token", credentials.deviceToken)
                        .put("p_result_json", result);
                Object response = DeviceRunnerApi.call("complete_device_runner_task", request, credentials);
                boolean completed = Boolean.TRUE.equals(response);
                if (completed) {
                    activeTask = null;
                    listener.onStatus("Task completed and saved to the account task ledger.", running.get());
                    completion.onFinished(true, "Task result saved.");
                } else {
                    failActiveTask(current, "output_invalid");
                    completion.onFinished(false, "The database did not accept this task completion.");
                }
            } catch (Exception error) {
                failActiveTask(current, "output_invalid");
                completion.onFinished(false, safeMessage(error));
            }
        });
    }

    void failTask(String taskId, String failureCode, Completion completion) {
        if (!"task_error".equals(failureCode) && !"output_invalid".equals(failureCode)) {
            completion.onFinished(false, "The requested task failure code is not allowed.");
            return;
        }
        actionExecutor.execute(() -> {
            ActiveTask current = activeTask;
            if (current == null || !current.taskId.equals(taskId)) {
                completion.onFinished(false, "The task is no longer active on this device.");
                return;
            }
            boolean released = failActiveTask(current, failureCode);
            completion.onFinished(released, released
                    ? "The task was safely released."
                    : "The task could not be released; its lease will expire automatically.");
        });
    }

    private void runLoop() {
        try {
            while (running.get()) {
                if (activeTask != null) {
                    ActiveTask current = activeTask;
                    if (System.currentTimeMillis() - current.claimedAtMs >= MAX_TASK_RUNTIME_MS) {
                        failActiveTask(current, "task_error");
                        listener.onStatus("Task reached the four-minute foreground execution limit.", running.get());
                    }
                    sleep(POLL_INTERVAL_MS);
                    continue;
                }

                DeviceCredentialStore.RunnerCredentials credentials =
                        credentialStore.getRunnerCredentials(accountId);
                if (credentials == null || !credentials.hasLeaseWindow()) {
                    throw new SecurityException("Refresh the signed-in session before claiming a five-minute task lease.");
                }

                JSONObject claimRequest = new JSONObject()
                        .put("p_device_id", credentials.deviceId)
                        .put("p_device_token", credentials.deviceToken);
                Object claimResponse = DeviceRunnerApi.call("claim_device_runner_task", claimRequest, credentials);
                if (claimResponse == null || claimResponse == JSONObject.NULL) {
                    sleep(POLL_INTERVAL_MS);
                    continue;
                }
                if (!(claimResponse instanceof JSONObject)) {
                    throw new IOException("The task database returned an invalid claim response.");
                }
                JSONObject claimed = (JSONObject) claimResponse;
                ActiveTask current = validateClaim(claimed, credentials.deviceId, credentials.userId);
                if (!running.get()) {
                    release(current, credentials, null);
                    break;
                }
                JSONObject startRequest = new JSONObject()
                        .put("p_device_id", credentials.deviceId)
                        .put("p_task_id", current.taskId)
                        .put("p_lease_token", current.leaseToken)
                        .put("p_device_token", credentials.deviceToken);
                Object started = DeviceRunnerApi.call("start_device_runner_task", startRequest, credentials);
                if (!Boolean.TRUE.equals(started)) {
                    release(current, credentials, "task_error");
                    sleep(1_000L);
                    continue;
                }
                if (!running.get()) {
                    release(current, credentials, null);
                    break;
                }

                activeTask = current;
                if (!running.get()) {
                    failActiveTask(current, "task_error");
                    break;
                }
                listener.onStatus("Running an explicitly approved task on this device.", true);
                listener.onTaskClaimed(current.toPagePayload(claimed));
                long lastCanonicalHeartbeatAt = System.currentTimeMillis();
                while (running.get() && activeTask == current
                        && System.currentTimeMillis() - current.claimedAtMs < MAX_TASK_RUNTIME_MS) {
                    long heartbeatNow = System.currentTimeMillis();
                    if (heartbeatNow - lastCanonicalHeartbeatAt >= CLAIM_HEARTBEAT_INTERVAL_MS) {
                        DeviceCredentialStore.RunnerCredentials heartbeatCredentials =
                                credentialStore.getRunnerCredentials(accountId);
                        if (heartbeatCredentials == null || !heartbeatCredentials.isUsable()) {
                            throw new SecurityException("Refresh the signed-in session to keep the canonical Android task lease alive.");
                        }
                        JSONObject heartbeatRequest = new JSONObject()
                                .put("p_device_id", heartbeatCredentials.deviceId)
                                .put("p_task_id", current.taskId)
                                .put("p_lease_token", current.leaseToken)
                                .put("p_device_token", heartbeatCredentials.deviceToken);
                        Object renewed = DeviceRunnerApi.call(
                                "heartbeat_device_runner_task", heartbeatRequest, heartbeatCredentials);
                        if (!Boolean.TRUE.equals(renewed)) {
                            // An unconfirmed canonical renewal is lease loss. Stop this runner
                            // without writing another checkpoint or completion as the old owner.
                            activeTask = null;
                            running.set(false);
                            listener.onStatus("The canonical Android task lease was lost. This device stopped execution without writing further results.", false);
                            break;
                        }
                        lastCanonicalHeartbeatAt = heartbeatNow;
                    }
                    sleep(500L);
                }
                if (activeTask == current && running.get()) {
                    failActiveTask(current, "task_error");
                    listener.onStatus("Task timed out and was released safely.", true);
                }
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } catch (Exception error) {
            listener.onStatus(safeMessage(error), false);
            running.set(false);
        } finally {
            ActiveTask current = activeTask;
            if (current != null) {
                DeviceCredentialStore.RunnerCredentials credentials = null;
                try {
                    credentials = credentialStore.getRunnerCredentials(accountId);
                } catch (Exception ignored) {
                    // An expired or revoked session cannot keep a lease alive; the database expires it.
                }
                if (credentials != null && credentials.isUsable()) release(current, credentials, null);
                activeTask = null;
            }
            running.set(false);
            pollThread = null;
            listener.onStatus("Foreground task session stopped.", false);
        }
    }

    private ActiveTask validateClaim(JSONObject claimed, String expectedDeviceId, String expectedAccountId) throws JSONException {
        JSONObject lease = claimed.optJSONObject("lease");
        JSONObject input = claimed.optJSONObject("input");
        String taskId = claimed.optString("taskId", "");
        String deviceId = claimed.optString("deviceId", "");
        String accountId = claimed.optString("accountId", "");
        String taskType = claimed.optString("taskType", "");
        String objective = claimed.optString("objective", "");
        String leaseToken = lease == null ? "" : lease.optString("token", "");
        String leaseOwner = lease == null ? "" : lease.optString("ownerDeviceId", "");
        int canonicalClaimGeneration = claimed.optInt("entityCoreClaimGeneration", 0);
        JSONObject approval = claimed.optJSONObject("approval");
        String approvedByAccountId = approval == null ? "" : approval.optString("approvedByAccountId", "");
        if (claimed.optInt("protocolVersion", 0) != 1
                || !isUuid(taskId) || !expectedDeviceId.equals(deviceId)
                || expectedAccountId == null || !expectedAccountId.equals(accountId)
                || !expectedAccountId.equals(approvedByAccountId)
                || !leaseOwner.equals(expectedDeviceId) || !isUuid(leaseToken)
                || canonicalClaimGeneration < 1
                || !ALLOWED_TASK_TYPES.contains(taskType)
                || objective.trim().isEmpty() || objective.length() > 500
                || input == null
                || !"approved".equals(approval == null ? "" : approval.optString("status", ""))) {
            throw new SecurityException("The device runner rejected a malformed or unapproved task.");
        }
        long now = System.currentTimeMillis();
        return new ActiveTask(taskId, leaseToken, canonicalClaimGeneration, taskType, objective, input, now);
    }

    private boolean failActiveTask(ActiveTask current, String failureCode) {
        try {
            DeviceCredentialStore.RunnerCredentials credentials =
                    credentialStore.getRunnerCredentials(accountId);
            if (credentials == null || !credentials.isUsable()) return false;
            boolean released = release(current, credentials, failureCode);
            if (released && activeTask == current) activeTask = null;
            return released;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean release(
            ActiveTask current,
            DeviceCredentialStore.RunnerCredentials credentials,
            String failureCode
    ) {
        try {
            JSONObject request = new JSONObject()
                    .put("p_device_id", credentials.deviceId)
                    .put("p_task_id", current.taskId)
                    .put("p_lease_token", current.leaseToken)
                    .put("p_device_token", credentials.deviceToken)
                    .put("p_failure_code", failureCode == null ? JSONObject.NULL : failureCode);
            Object result = DeviceRunnerApi.call("release_device_runner_task", request, credentials);
            return Boolean.TRUE.equals(result);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isUuid(String value) {
        try { UUID.fromString(value); return true; }
        catch (Exception ignored) { return false; }
    }

    private static String safeMessage(Exception error) {
        String message = error instanceof SecurityException
                ? error.getMessage()
                : "The Android runner could not complete the task request. Check connectivity and session status.";
        if (message == null || message.trim().isEmpty()) return "The Android runner is unavailable.";
        return message.replaceAll("[\\r\\n\\u0000-\\u001f]", " ").substring(0, Math.min(220, message.length()));
    }

    private static void sleep(long millis) throws InterruptedException {
        Thread.sleep(millis);
    }

    private static final class ActiveTask {
        final String taskId;
        final String leaseToken;
        final int canonicalClaimGeneration;
        final String taskType;
        final String objective;
        final JSONObject input;
        final long claimedAtMs;

        ActiveTask(String taskId, String leaseToken, int canonicalClaimGeneration,
                   String taskType, String objective, JSONObject input, long claimedAtMs) {
            this.taskId = taskId;
            this.leaseToken = leaseToken;
            this.canonicalClaimGeneration = canonicalClaimGeneration;
            this.taskType = taskType;
            this.objective = objective;
            this.input = input;
            this.claimedAtMs = claimedAtMs;
        }

        JSONObject toPagePayload(JSONObject original) throws JSONException {
            return new JSONObject()
                    .put("protocolVersion", 1)
                    .put("taskId", taskId)
                    .put("taskType", taskType)
                    .put("objective", objective)
                    .put("input", input)
                    .put("attempt", original.optInt("attempt", 1))
                    .put("entityCoreClaimGeneration", canonicalClaimGeneration)
                    .put("expiresAt", original.optString("expiresAt", ""));
        }
    }
}
