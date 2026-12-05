package com.darkfinmo.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * App-private encrypted store for the Android companion's account and device tokens.
 * Plaintext is only held in process memory while a caller is using it.
 */
final class DeviceCredentialStore {
    private static final String PREFS_NAME = "darkfinmo_device_runner_v1";
    private static final String KEY_ALIAS = "com.darkfinmo.mobile.device-runner.aes.v1";
    private static final String SESSION_USER_ID = "session_user_id";
    private static final String SESSION_TOKEN = "session_access_token";
    private static final String DEVICE_ID = "device_id";
    private static final String DEVICE_TOKEN = "device_token";
    private static final String DEVICE_USER_ID = "device_user_id";
    private static final String LOCAL_AGENT_USER_ID = "local_agent_user_id";
    private static final String LOCAL_AGENT_TOKEN = "local_agent_token";
    private static final int MAX_TOKEN_LENGTH = 8192;

    private final Context appContext;
    private final SharedPreferences preferences;

    DeviceCredentialStore(Context context) {
        appContext = context.getApplicationContext();
        preferences = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    synchronized void storeSession(String userId, String accessToken)
            throws GeneralSecurityException, IOException {
        requireUuid(userId, "account identifier");
        if (accessToken == null
                || accessToken.length() > MAX_TOKEN_LENGTH
                || !accessToken.matches("^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$")) {
            throw new IllegalArgumentException("The account access token must be a compact JWT.");
        }
        if (!isJwtCurrent(accessToken)) {
            throw new IllegalArgumentException("The account access token is expired or has no valid expiry claim.");
        }

        String existingUser = read(SESSION_USER_ID);
        String existingDeviceUser = read(DEVICE_USER_ID);
        String existingLocalAgentUser = read(LOCAL_AGENT_USER_ID);
        if ((existingUser != null && !existingUser.equals(userId))
                || (existingDeviceUser != null && !existingDeviceUser.equals(userId))) {
            clearDevicePairing();
        }
        if (existingLocalAgentUser != null && !existingLocalAgentUser.equals(userId)) {
            clearLocalAgentPairing();
        }
        write(SESSION_USER_ID, userId);
        write(SESSION_TOKEN, accessToken);
    }

    synchronized void storeDevicePairing(String userId, String deviceId, String deviceToken)
            throws GeneralSecurityException, IOException {
        requireUuid(userId, "account identifier");
        requireUuid(deviceId, "device identifier");
        String sessionUser = read(SESSION_USER_ID);
        String sessionToken = read(SESSION_TOKEN);
        if (sessionUser == null || !sessionUser.equals(userId) || !isJwtCurrent(sessionToken)) {
            throw new SecurityException("The paired device must belong to the active native account.");
        }
        if (deviceToken == null || !deviceToken.matches("^[0-9a-f]{64}$")) {
            throw new IllegalArgumentException("The device pairing token is invalid.");
        }
        write(DEVICE_USER_ID, userId);
        write(DEVICE_ID, deviceId);
        write(DEVICE_TOKEN, deviceToken);
    }

    synchronized void clearDevicePairing() throws GeneralSecurityException, IOException {
        remove(DEVICE_USER_ID);
        remove(DEVICE_ID);
        remove(DEVICE_TOKEN);
    }

    /** Store a Termux Agent OS bearer only for the currently authenticated account. */
    synchronized void storeLocalAgentPairing(String userId, String bearerToken)
            throws GeneralSecurityException, IOException {
        requireUuid(userId, "account identifier");
        String sessionUser = read(SESSION_USER_ID);
        String sessionToken = read(SESSION_TOKEN);
        if (sessionUser == null || !sessionUser.equals(userId) || !isJwtCurrent(sessionToken)) {
            throw new SecurityException("The local Agent OS pairing must belong to the active native account.");
        }
        if (bearerToken == null || !bearerToken.matches("^[0-9a-f]{64}$")) {
            throw new IllegalArgumentException("The local Agent OS bearer token is invalid.");
        }
        write(LOCAL_AGENT_USER_ID, userId);
        write(LOCAL_AGENT_TOKEN, bearerToken);
    }

    synchronized void clearLocalAgentPairing() throws GeneralSecurityException, IOException {
        remove(LOCAL_AGENT_USER_ID);
        remove(LOCAL_AGENT_TOKEN);
    }

    synchronized void clearLocalAgentPairing(String activeAccountId)
            throws GeneralSecurityException, IOException {
        requireUuid(activeAccountId, "active account identifier");
        String owner = read(LOCAL_AGENT_USER_ID);
        if (owner == null) return;
        if (!activeAccountId.equals(owner) || !activeAccountId.equals(read(SESSION_USER_ID))
                || !isJwtCurrent(read(SESSION_TOKEN))) {
            throw new SecurityException("Only the signed-in account that owns this local Agent OS pairing may clear it.");
        }
        clearLocalAgentPairing();
    }

    /** Returns the bearer only to MainActivity's fixed loopback client, never to JavaScript. */
    synchronized String getLocalAgentToken(String activeAccountId)
            throws GeneralSecurityException, IOException {
        requireUuid(activeAccountId, "active account identifier");
        String sessionUser = read(SESSION_USER_ID);
        String localAgentUser = read(LOCAL_AGENT_USER_ID);
        String sessionToken = read(SESSION_TOKEN);
        String bearerToken = read(LOCAL_AGENT_TOKEN);
        if (localAgentUser == null || bearerToken == null) return null;
        if (!activeAccountId.equals(sessionUser) || !activeAccountId.equals(localAgentUser)
                || !isJwtCurrent(sessionToken) || !bearerToken.matches("^[0-9a-f]{64}$")) {
            throw new SecurityException("The local Agent OS credential does not belong to this signed-in account.");
        }
        return bearerToken;
    }

    synchronized boolean hasLocalAgentPairing(String activeAccountId)
            throws GeneralSecurityException, IOException {
        return getLocalAgentToken(activeAccountId) != null;
    }

    synchronized void clearAll() throws GeneralSecurityException, IOException {
        if (!preferences.edit().clear().commit()) {
            throw new IOException("The encrypted credential store could not be cleared.");
        }
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            keyStore.deleteEntry(KEY_ALIAS);
        }
    }

    synchronized Status getStatus(String activeAccountId) throws GeneralSecurityException, IOException {
        String sessionUser = read(SESSION_USER_ID);
        String deviceUser = read(DEVICE_USER_ID);
        String deviceId = read(DEVICE_ID);
        boolean hasSession = sessionUser != null && isJwtCurrent(read(SESSION_TOKEN));
        boolean hasDevice = deviceUser != null && deviceId != null && read(DEVICE_TOKEN) != null;
        boolean accountMatches = activeAccountId != null && !activeAccountId.isEmpty()
                && activeAccountId.equals(sessionUser);
        return new Status(
                hasSession,
                hasDevice,
                hasDevice && accountMatches && sessionUser.equals(deviceUser),
                hasDevice ? deviceId : null
        );
    }

    /**
     * Returns credentials only to the native runner. This object is never serialized
     * into a WebMessage or returned to JavaScript.
     */
    synchronized RunnerCredentials getRunnerCredentials(String activeAccountId)
            throws GeneralSecurityException, IOException {
        requireUuid(activeAccountId, "active account identifier");
        String sessionUser = read(SESSION_USER_ID);
        String deviceUser = read(DEVICE_USER_ID);
        String deviceId = read(DEVICE_ID);
        String sessionToken = read(SESSION_TOKEN);
        String deviceToken = read(DEVICE_TOKEN);
        if (!activeAccountId.equals(sessionUser) || !activeAccountId.equals(deviceUser)
                || deviceId == null || deviceToken == null
                || !isJwtCurrent(sessionToken) || !deviceToken.matches("^[0-9a-f]{64}$")) {
            throw new SecurityException("The Android device is not paired to the current signed-in account.");
        }
        return new RunnerCredentials(activeAccountId, deviceId, sessionToken, deviceToken);
    }

    static final class RunnerCredentials {
        final String userId;
        final String deviceId;
        final String sessionToken;
        final String deviceToken;

        RunnerCredentials(String userId, String deviceId, String sessionToken, String deviceToken) {
            this.userId = userId;
            this.deviceId = deviceId;
            this.sessionToken = sessionToken;
            this.deviceToken = deviceToken;
        }

        boolean isUsable() {
            return isJwtCurrent(sessionToken)
                    && deviceToken != null
                    && deviceToken.matches("^[0-9a-f]{64}$")
                    && deviceId != null;
        }

        boolean hasLeaseWindow() {
            // A claim needs a fresh five-minute database lease plus clock/network margin.
            return isJwtCurrent(sessionToken, 330L) && isUsable();
        }
    }

    private static boolean isJwtCurrent(String token) {
        return isJwtCurrent(token, 30L);
    }

    private static boolean isJwtCurrent(String token, long minimumRemainingSeconds) {
        if (token == null) return false;
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3 || parts[1].isEmpty()) return false;

        byte[] payload = null;
        try {
            payload = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP);
            JSONObject claims = new JSONObject(new String(payload, StandardCharsets.UTF_8));
            Object expiresClaim = claims.opt("exp");
            if (!(expiresClaim instanceof Number)) return false;
            long expiresAt = ((Number) expiresClaim).longValue();
            long now = System.currentTimeMillis() / 1000L;
            return expiresAt > now + Math.max(30L, minimumRemainingSeconds);
        } catch (IllegalArgumentException | JSONException error) {
            return false;
        } finally {
            if (payload != null) Arrays.fill(payload, (byte) 0);
        }
    }

    private void write(String name, String value) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        cipher.updateAAD(associatedData(name));
        byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        String packed = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                + "."
                + Base64.encodeToString(encrypted, Base64.NO_WRAP);
        if (!preferences.edit().putString(name, packed).commit()) {
            throw new IOException("The encrypted credential could not be stored.");
        }
        Arrays.fill(encrypted, (byte) 0);
    }

    private String read(String name) throws GeneralSecurityException, IOException {
        String packed = preferences.getString(name, null);
        if (packed == null) return null;

        int separator = packed.indexOf('.');
        if (separator <= 0 || separator == packed.length() - 1) {
            throw new GeneralSecurityException("Stored credential format is invalid.");
        }

        byte[] iv = Base64.decode(packed.substring(0, separator), Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(packed.substring(separator + 1), Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
        cipher.updateAAD(associatedData(name));
        byte[] plaintext = cipher.doFinal(encrypted);
        try {
            return new String(plaintext, StandardCharsets.UTF_8);
        } finally {
            Arrays.fill(plaintext, (byte) 0);
            Arrays.fill(encrypted, (byte) 0);
        }
    }

    private void remove(String name) throws GeneralSecurityException, IOException {
        if (!preferences.edit().remove(name).commit()) {
            throw new IOException("The encrypted credential could not be removed.");
        }
    }

    private SecretKey getOrCreateKey() throws GeneralSecurityException, IOException {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
        }

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    private byte[] associatedData(String name) {
        return (appContext.getPackageName() + ":" + name + ":v1").getBytes(StandardCharsets.UTF_8);
    }

    private static void requireUuid(String value, String label) {
        if (value == null) throw new IllegalArgumentException("The " + label + " is missing.");
        try {
            UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            throw new IllegalArgumentException("The " + label + " is invalid.");
        }
    }

    static final class Status {
        final boolean hasSession;
        final boolean hasDevice;
        final boolean deviceOwnerMatches;
        final String deviceId;

        Status(boolean hasSession, boolean hasDevice, boolean deviceOwnerMatches, String deviceId) {
            this.hasSession = hasSession;
            this.hasDevice = hasDevice;
            this.deviceOwnerMatches = deviceOwnerMatches;
            this.deviceId = deviceId;
        }
    }
}
