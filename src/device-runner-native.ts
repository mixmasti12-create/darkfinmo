import { authConfigured, neonClient } from "./auth-client";

export type NativeDeviceRunnerStatus = {
  bridgeAvailable?: boolean;
  sessionStored?: boolean;
  devicePaired?: boolean;
  deviceOwnerMatches?: boolean;
  backgroundExecutionEnabled?: boolean;
};

type NativeResponse = NativeDeviceRunnerStatus & {
  requestId?: string;
  ok?: boolean;
  message?: string;
};

type NativeMessageEvent = { data: unknown };
type NativeBridge = {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: NativeMessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: NativeMessageEvent) => void): void;
};

declare global {
  interface Window {
    DarkFinMoNative?: NativeBridge;
  }
}

function nativeBridge(): NativeBridge | null {
  if (typeof window === "undefined") return null;
  return window.DarkFinMoNative ?? null;
}

export function isNativeDeviceRunnerAvailable(): boolean {
  return nativeBridge() !== null;
}

async function sendNativeRequest(
  type: string,
  payload: Record<string, string> = {},
): Promise<NativeResponse> {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("The DarkFinMo Android companion bridge is not available.");

  const requestId = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "native-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

  return await new Promise<NativeResponse>((resolve, reject) => {
    let settled = false;
    let timeout: number | null = null;
    const cleanup = () => {
      if (timeout !== null) window.clearTimeout(timeout);
      bridge.removeEventListener("message", onMessage);
    };
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };
    const onMessage = (event: NativeMessageEvent) => {
      if (typeof event.data !== "string") return;
      let response: NativeResponse;
      try {
        response = JSON.parse(event.data) as NativeResponse;
      } catch {
        return;
      }
      if (response.requestId !== requestId) return;
      if (response.ok !== true) {
        finish(() => reject(new Error(response.message || "The native device operation failed.")));
        return;
      }
      finish(() => resolve(response));
    };
    timeout = window.setTimeout(() => {
      finish(() => reject(new Error("The Android companion did not respond.")));
    }, 8_000);

    bridge.addEventListener("message", onMessage);
    try {
      bridge.postMessage(JSON.stringify({ requestId, type, payload }));
    } catch {
      finish(() => reject(new Error("The native device request could not be sent.")));
    }
  });
}

export async function getNativeDeviceRunnerStatus(): Promise<NativeDeviceRunnerStatus> {
  return await sendNativeRequest("status.get");
}

/**
 * Stores the current Neon access token in Android Keystore only after an
 * explicit user action calls this function. It is never called automatically.
 */
export async function storeCurrentSessionOnDevice(): Promise<void> {
  if (!authConfigured || !neonClient) {
    throw new Error("Account authentication is not configured on this deployment.");
  }
  const result = await neonClient.auth.getSession();
  if (result.error || !result.data?.session || !result.data?.user) {
    throw new Error("Sign in before saving this account session to the Android companion.");
  }
  const accessToken = result.data.session.token;
  const expiresAt = Math.floor(result.data.session.expiresAt.getTime() / 1000);
  const accountId = result.data.user.id;
  if (typeof accessToken !== "string"
    || accessToken.length === 0
    || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)
    || typeof expiresAt !== "number"
    || !Number.isFinite(expiresAt)
    || expiresAt <= Math.floor(Date.now() / 1000) + 30
    || typeof accountId !== "string") {
    throw new Error("The active account did not provide a valid, unexpired JWT. No session credential was copied to the device.");
  }
  await sendNativeRequest("session.store", { accountId, accessToken });
}

/**
 * Store the one-time token returned by register_device_runner_device().
 * Call only from an explicit device-pairing action after checking the account.
 */
export async function storeDevicePairingOnDevice(
  accountId: string,
  deviceId: string,
  deviceToken: string,
): Promise<void> {
  await sendNativeRequest("device.store", { accountId, deviceId, deviceToken });
}

export async function clearNativeDeviceCredentials(): Promise<void> {
  await sendNativeRequest("credentials.clear");
}

// A confirmed web sign-out clears the native bearer and pairing tokens too.
if (typeof document !== "undefined") {
  document.addEventListener("darkfinmo:account-signed-out", () => {
    if (!nativeBridge()) return;
    void clearNativeDeviceCredentials().catch(() => {
      document.dispatchEvent(new CustomEvent("darkfinmo:native-credential-clear-failed"));
    });
  });
}
