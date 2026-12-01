const NEON_ENDPOINT_ENV = Object.freeze(["VITE_NEON_AUTH_URL", "VITE_NEON_DATA_API_URL"]);
// Exact HTTPS hosts from Hugging Face's live Hub metadata, plus the legacy Xet bridge and pinned runtime host.
// Recheck https://huggingface.co/.well-known/meta.json when updating this list.
const BROWSER_MODEL_CONNECT_ORIGINS = Object.freeze([
  "https://huggingface.co",
  "https://hf.co",
  "https://huggingface.com",
  "https://cdn-lfs.huggingface.co",
  "https://cdn-lfs.hf.co",
  "https://cdn-lfs-us-1.hf.co",
  "https://cdn-lfs-eu-1.hf.co",
  "https://transfer.xethub.hf.co",
  "https://transfer.xethub-eu.hf.co",
  "https://cas-server.xethub.hf.co",
  "https://cas-server.xethub-eu.hf.co",
  "https://cas-bridge.xethub.hf.co",
  "https://aws.cdn.hf.co",
  "https://us.aws.cdn.hf.co",
  "https://us-east-1.aws.cdn.hf.co",
  "https://us-west-2.aws.cdn.hf.co",
  "https://eu-west-3.aws.cdn.hf.co",
  "https://ap-southeast-1.aws.cdn.hf.co",
  "https://us.gcp.cdn.hf.co",
  "https://us-east1.us.gcp.cdn.hf.co",
  "https://us-central1.us.gcp.cdn.hf.co",
  "https://us-west4.us.gcp.cdn.hf.co",
  "https://europe-west4.us.gcp.cdn.hf.co",
  "https://asia-southeast1.us.gcp.cdn.hf.co",
  "https://s3.us-east-1.amazonaws.com",
  "https://s3.eu-west-3.amazonaws.com",
  "https://raw.githubusercontent.com",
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

export function buildContentSecurityPolicy(env = process.env, scriptNonce = null) {
  const connectSources = new Set(["'self'", "http://127.0.0.1:11434", "http://localhost:11434", "wss://ws.kraken.com", "https://api.kraken.com"]);
  const scriptSources = ["'self'"];
  if (typeof scriptNonce === "string" && /^[A-Za-z0-9+/_-]+={0,2}$/.test(scriptNonce)) {
    scriptSources.push("'nonce-" + scriptNonce + "'");
  }
  scriptSources.push("'wasm-unsafe-eval'", "https://esm.run", "https://cdn.jsdelivr.net");
  for (const name of NEON_ENDPOINT_ENV) {
    const origin = validatedHttpsOrigin(env?.[name]);
    if (origin) connectSources.add(origin);
  }
  connectSources.add("https://esm.run");
  for (const origin of BROWSER_MODEL_CONNECT_ORIGINS) connectSources.add(origin);
  return [
    "default-src 'self'",
    "script-src " + scriptSources.join(" "),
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
