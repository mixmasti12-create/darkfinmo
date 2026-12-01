const NEON_ENDPOINT_ENV = Object.freeze(["VITE_NEON_AUTH_URL", "VITE_NEON_DATA_API_URL"]);
const BROWSER_MODEL_CONNECT_ORIGINS = Object.freeze([
  "https://huggingface.co",
  "https://cdn-lfs.huggingface.co",
  "https://raw.githubusercontent.com",
  "https://cas-bridge.xethub.hf.co",
  "https://cdn.jsdelivr.net"
]);

function validatedHttpsOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildContentSecurityPolicy(env = process.env) {
  const connectSources = new Set(["'self'", "http://127.0.0.1:11434", "http://localhost:11434", "wss://ws.kraken.com", "https://api.kraken.com"]);
  for (const name of NEON_ENDPOINT_ENV) {
    const origin = validatedHttpsOrigin(env?.[name]);
    if (origin) connectSources.add(origin);
  }
  connectSources.add("https://esm.run");
  for (const origin of BROWSER_MODEL_CONNECT_ORIGINS) connectSources.add(origin);
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://esm.run https://cdn.jsdelivr.net",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src " + [...connectSources].join(" "),
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join("; ");
}


export function buildBrowserInferenceWorkerContentSecurityPolicy() {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "connect-src 'self' " + BROWSER_MODEL_CONNECT_ORIGINS.join(" "),
    "object-src 'none'",
    "base-uri 'none'"
  ].join("; ");
}
