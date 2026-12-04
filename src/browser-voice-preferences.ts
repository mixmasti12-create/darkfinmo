export type BrowserVoiceLanguage = "hi-IN" | "en-IN";

export interface BrowserVoicePreferences {
  language: BrowserVoiceLanguage;
  voiceURI: string;
}

const STORAGE_KEY = "darkfinmo.entity-core.voice-preferences";
const DEFAULT_PREFERENCES: BrowserVoicePreferences = Object.freeze({
  language: "hi-IN",
  voiceURI: "",
});

function normalizePreferences(value: unknown): BrowserVoicePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_PREFERENCES };
  const record = value as Record<string, unknown>;
  return {
    language: record.language === "en-IN" ? "en-IN" : "hi-IN",
    voiceURI: typeof record.voiceURI === "string" ? record.voiceURI.slice(0, 300) : "",
  };
}

/** Preferences are local to this browser profile. Storage failures fall back to Hindi and automatic voice. */
export function readBrowserVoicePreferences(): BrowserVoicePreferences {
  try {
    if (typeof window === "undefined" || !window.localStorage) return { ...DEFAULT_PREFERENCES };
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? normalizePreferences(JSON.parse(saved)) : { ...DEFAULT_PREFERENCES };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveBrowserVoicePreferences(value: BrowserVoicePreferences): boolean {
  const preferences = normalizePreferences(value);
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

/** Subscribe to preference edits made in other tabs of the same browser profile. */
export function subscribeBrowserVoicePreferences(
  listener: (preferences: BrowserVoicePreferences) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    listener(readBrowserVoicePreferences());
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}
