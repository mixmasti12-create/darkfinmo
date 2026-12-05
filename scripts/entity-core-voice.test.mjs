import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Entity Core defaults to the persisted Hindi preference and exposes English as an alternative", async () => {
  const [chat, preferences] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/browser-voice-preferences.ts"),
  ]);
  assert.match(chat, /readBrowserVoicePreferences\(\)\.language/);
  assert.match(chat, /type EntitySpeechLanguage = BrowserVoiceLanguage/);
  assert.match(preferences, /export type BrowserVoiceLanguage = "hi-IN" \| "en-IN"/);
  assert.match(preferences, /language: "hi-IN"/);
  assert.match(chat, /<option value="hi-IN">Hindi<\/option>/);
  assert.match(chat, /<option value="en-IN">English<\/option>/);
});

test("voice choices come only from the browser speech synthesis voice registry", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  assert.match(chat, /synth\.getVoices\(\)/);
  assert.match(chat, /addEventListener\("voiceschanged", refreshVoices\)/);
  assert.match(chat, /removeEventListener\("voiceschanged", refreshVoices\)/);
  assert.match(chat, /availableSpeechVoices = useMemo/);
  assert.match(chat, /browserSpeechVoiceKey\(voice\) === speechVoiceId/);
  assert.match(chat, /<select aria-label="Device voice"/);
  assert.match(chat, /availableSpeechVoices\.map\(\(voice\)/);
  assert.match(chat, /utterance\.voice = selectedVoice/);
  assert.match(chat, /function browserSpeechVoiceKey\(voice: SpeechSynthesisVoice\)/);
  assert.match(chat, /speechVoices\.length > 0/);
  assert.match(chat, /speechVoices\.length\]\);/);
  assert.match(chat, /voice\.voiceURI \|\| voice\.name/);
});

test("Hindi localization is optional and local; English playback preserves the original answer", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  const playbackStart = chat.indexOf("const speakAssistantMessage = useCallback");
  const playbackEnd = chat.indexOf("\n  const toggleSpeechPause", playbackStart);
  assert.ok(playbackStart >= 0 && playbackEnd > playbackStart);
  const playback = chat.slice(playbackStart, playbackEnd);
  assert.match(playback, /const wantsHindi = speechLanguage === "hi-IN"/);
  assert.match(playback, /if \(wantsHindi\) \{/);
  assert.match(playback, /sharedEntityCoreModelCentre\.getStatus\(\)/);
  assert.match(playback, /sharedEntityCoreModelCentre\.generate\(/);
  assert.match(playback, /let spokenText = message\.content/);
  assert.match(playback, /utterance\.lang = selectedVoice\?\.lang \|\| speechLanguage/);
  assert.match(playback, /No Hindi browser voice is listed/);
  assert.match(playback, /No English browser voice is listed/);
  assert.doesNotMatch(playback, /https?:\/\/|fetch\s*\(/i);
});

test("voice dictation follows the selected language and controls are disabled while active", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  assert.match(chat, /recognition\.lang = speechLanguage/);
  assert.match(chat, /\}, \[speechLanguage\]\);/);
  assert.match(chat, /disabled=\{voiceListening \|\| speakingMessageId !== null\}/);
  assert.match(chat, /Speak \(" \+ \(speechLanguage === "hi-IN" \? "Hindi" : "English"\)/);
  assert.match(chat, /dictation added to the message/i);
});

test("voice playback supports pause, resume and cancellation without a remote speech service", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  assert.match(chat, /window\.speechSynthesis\.pause\(\)/);
  assert.match(chat, /window\.speechSynthesis\.resume\(\)/);
  assert.match(chat, /window\.speechSynthesis\.cancel\(\)/);
  assert.match(chat, /const synth = window\.speechSynthesis/);
  assert.match(chat, /synth\.speak\(utterance\)/);
  assert.doesNotMatch(chat, /text-to-speech.*api|speech.*provider.*https?:\/\//i);
});

test("voice preference controls have compact responsive styling and visible focus", async () => {
  const css = await read("src/entity-core-chat.css");
  assert.match(css, /\.entity-chat-voice-preferences/);
  assert.match(css, /\.entity-chat-voice-preferences select:focus-visible/);
  assert.match(css, /@media\(max-width:680px\).*entity-chat-voice-preferences/s);
});

test("voice language and device voice preferences persist locally for use across workspace panels", async () => {
  const [chat, preferences] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/browser-voice-preferences.ts"),
  ]);
  assert.match(preferences, /darkfinmo\.entity-core\.voice-preferences/);
  assert.match(preferences, /language: "hi-IN"/);
  assert.match(preferences, /localStorage\.getItem\(STORAGE_KEY\)/);
  assert.match(preferences, /localStorage\.setItem\(STORAGE_KEY/);
  assert.match(preferences, /catch \{/);
  assert.match(chat, /readBrowserVoicePreferences\(\)\.language/);
  assert.match(chat, /readBrowserVoicePreferences\(\)\.voiceURI/);
  assert.match(chat, /saveBrowserVoicePreferences\(\{ language: speechLanguage, voiceURI: speechVoiceId \}\)/);
  assert.match(chat, /subscribeBrowserVoicePreferences\(\(preferences\) => \{/);
  assert.match(chat, /setSpeechLanguage\(preferences\.language\)/);
  assert.match(chat, /setSpeechVoiceId\(preferences\.voiceURI\)/);
});
