import test from "node:test";
import assert from "node:assert/strict";
import {
  readBrowserVoicePreferences,
  saveBrowserVoicePreferences,
} from "../src/browser-voice-preferences.ts";

function withWindow(value, run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value });
  try { return run(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
}

test("voice preferences default safely to Hindi and automatic device voice when browser storage is absent", () => {
  withWindow(undefined, () => {
    assert.deepEqual(readBrowserVoicePreferences(), { language: "hi-IN", voiceURI: "" });
    assert.equal(saveBrowserVoicePreferences({ language: "en-IN", voiceURI: "voice://test" }), false);
  });
});

test("voice preferences round-trip language and selected device voice in this browser profile", () => {
  withWindow({
    localStorage: (() => {
      const values = new Map();
      return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
      };
    })(),
  }, () => {
    assert.equal(saveBrowserVoicePreferences({ language: "en-IN", voiceURI: "voice://english-1" }), true);
    assert.deepEqual(readBrowserVoicePreferences(), { language: "en-IN", voiceURI: "voice://english-1" });
    assert.equal(saveBrowserVoicePreferences({ language: "hi-IN", voiceURI: "voice://hindi-2" }), true);
    assert.deepEqual(readBrowserVoicePreferences(), { language: "hi-IN", voiceURI: "voice://hindi-2" });
  });
});

test("voice preference parsing normalizes unsupported locales and bounds voice identifiers", () => {
  withWindow({
    localStorage: {
      getItem: () => JSON.stringify({ language: "fr-FR", voiceURI: "v".repeat(500) }),
      setItem: () => {},
    },
  }, () => {
    const preferences = readBrowserVoicePreferences();
    assert.equal(preferences.language, "hi-IN");
    assert.equal(preferences.voiceURI.length, 300);
  });
});

test("voice preference storage exceptions return safe defaults without throwing", () => {
  withWindow({
    localStorage: {
      getItem() { throw new Error("storage denied"); },
      setItem() { throw new Error("storage denied"); },
    },
  }, () => {
    assert.deepEqual(readBrowserVoicePreferences(), { language: "hi-IN", voiceURI: "" });
    assert.equal(saveBrowserVoicePreferences({ language: "en-IN", voiceURI: "" }), false);
  });
});
