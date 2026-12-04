export function assessBackendHealth(health) {
  if (!health || typeof health !== "object") return { status: "fail", summary: "The health endpoint returned an invalid response." };
  if (health.status !== "ok") return { status: "fail", summary: "The application health endpoint is not reporting healthy." };
  return { status: "pass", summary: "The application API is responding.", branch: typeof health.release?.branch === "string" ? health.release.branch : null, commit: typeof health.release?.commit === "string" ? health.release.commit : null };
}
export function assessAuthenticationHealth(health) {
  return typeof health?.authentication === "string" && health.authentication.startsWith("neon_auth_configured") ? { status: "pass", summary: "Managed authentication is configured on this deployment." } : { status: "blocked", summary: "Managed authentication is not configured on this deployment." };
}
export function assessPersistenceHealth(health) {
  return typeof health?.persistence === "string" && health.persistence.startsWith("neon_data_api_configured") ? { status: "pass", summary: "The account data service is configured." } : { status: "blocked", summary: "Account persistence is not configured on this deployment." };
}
export function assessResearchResponse(payload) {
  if (!payload || typeof payload !== "object" || payload.schemaVersion !== 1) return { status: "fail", summary: "The research endpoint returned an unsupported response." };
  if (typeof payload.generatedAt !== "string" || !Number.isFinite(Date.parse(payload.generatedAt))) return { status: "fail", summary: "The research response has no valid generation timestamp." };
  if (payload.queryType !== "financial_or_market_topic") return { status: "fail", summary: "The broad financial-topic request was not classified correctly." };
  const retrievedAt = payload.research?.retrievedAt;
  if (typeof retrievedAt !== "string" || !Number.isFinite(Date.parse(retrievedAt))) return { status: "blocked", summary: "The endpoint responded, but did not provide a verifiable retrieval timestamp." };
  if (payload.research?.status === "evidence_found" && Array.isArray(payload.research.results) && payload.research.results.length > 0) return { status: "pass", summary: "Current public research evidence was returned with a retrieval timestamp.", resultCount: payload.research.results.length, retrievedAt };
  return { status: "warning", summary: "The research route responded with an explicit no-evidence or partial result.", resultCount: Array.isArray(payload.research?.results) ? payload.research.results.length : 0, retrievedAt };
}
export function assessVoiceSupport(capabilities) {
  const output = capabilities?.speechSynthesis === true;
  const input = capabilities?.speechRecognition === true;
  if (output && input) return { status: "pass", summary: "Speech output and speech recognition APIs are available in this browser." };
  if (output) return { status: "warning", summary: "Speech output is available; speech recognition is not supported in this browser." };
  if (input) return { status: "warning", summary: "Speech recognition is available; speech output is not supported in this browser." };
  return { status: "blocked", summary: "Browser-native speech APIs are not available in this browser." };
}
