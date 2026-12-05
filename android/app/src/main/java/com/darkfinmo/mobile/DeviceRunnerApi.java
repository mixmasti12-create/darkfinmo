package com.darkfinmo.mobile;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** Narrow authenticated Neon Data API client for the foreground Android runner. */
final class DeviceRunnerApi {
    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 12_000;
    private static final int MAX_RESPONSE_BYTES = 16_384;
    private static final Set<String> ALLOWED_RPCS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "claim_device_runner_task",
            "start_device_runner_task",
            "complete_device_runner_task",
            "release_device_runner_task"
    )));

    private DeviceRunnerApi() {}

    static Object call(
            String rpcName,
            JSONObject body,
            DeviceCredentialStore.RunnerCredentials credentials
    ) throws IOException, JSONException {
        if (!ALLOWED_RPCS.contains(rpcName)) {
            throw new SecurityException("The Android runner requested an unapproved database operation.");
        }
        if (credentials == null || !credentials.isUsable()) {
            throw new SecurityException("The signed-in device session needs refreshing.");
        }

        String base = BuildConfig.DEVICE_RUNNER_DATA_API_URL;
        URL endpoint;
        try {
            endpoint = new URL(base + "/rpc/" + rpcName);
        } catch (Exception error) {
            throw new IOException("The candidate task endpoint is invalid.");
        }
        if (!"https".equalsIgnoreCase(endpoint.getProtocol())
                || !"ep-wandering-star-aohabc9j.apirest.c-2.ap-southeast-1.aws.neon.tech".equalsIgnoreCase(endpoint.getHost())
                || !"/neondb/rest/v1/rpc/" .equals(endpoint.getPath().substring(0, Math.min(
                    endpoint.getPath().length(), "/neondb/rest/v1/rpc/".length()
                )))
                || endpoint.getUserInfo() != null || endpoint.getPort() != -1) {
            throw new SecurityException("The task endpoint is outside the pinned isolated candidate database.");
        }

        byte[] requestBytes = body.toString().getBytes(StandardCharsets.UTF_8);
        if (requestBytes.length > 16_000) throw new IOException("The task request exceeds the native size limit.");

        HttpURLConnection connection = (HttpURLConnection) endpoint.openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setInstanceFollowRedirects(false);
        connection.setDoOutput(true);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        connection.setRequestProperty("Authorization", "Bearer " + credentials.sessionToken);
        connection.setRequestProperty("Cache-Control", "no-store");
        connection.setFixedLengthStreamingMode(requestBytes.length);

        try {
            try (OutputStream output = connection.getOutputStream()) {
                output.write(requestBytes);
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300
                    ? connection.getInputStream()
                    : connection.getErrorStream();
            byte[] responseBytes = readBounded(stream);
            String responseText = new String(responseBytes, StandardCharsets.UTF_8).trim();
            Arrays.fill(responseBytes, (byte) 0);

            if (status < 200 || status >= 300) {
                // Do not relay provider error bodies: they may contain sensitive request metadata.
                if (status == 401 || status == 403) {
                    throw new SecurityException("The device session or pairing is no longer authorized.");
                }
                if (status == 404) {
                    throw new IOException("The device-runner RPC is not available on this candidate database.");
                }
                throw new IOException("The isolated task API returned HTTP " + status + ".");
            }
            if (responseText.isEmpty()) return JSONObject.NULL;
            return new JSONTokener(responseText).nextValue();
        } finally {
            Arrays.fill(requestBytes, (byte) 0);
            connection.disconnect();
        }
    }

    private static byte[] readBounded(InputStream input) throws IOException {
        if (input == null) return new byte[0];
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[2048];
            int total = 0;
            int count;
            while ((count = stream.read(buffer)) != -1) {
                total += count;
                if (total > MAX_RESPONSE_BYTES) throw new IOException("The task API response exceeds the native size limit.");
                output.write(buffer, 0, count);
            }
            Arrays.fill(buffer, (byte) 0);
            return output.toByteArray();
        }
    }
}
