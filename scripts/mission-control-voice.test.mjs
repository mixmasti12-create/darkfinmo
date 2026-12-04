import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Mission Control agent result speech uses shared browser preferences and native speech synthesis", async () => {
  const missionControl = await read("src/mission-control.tsx");
  assert.match(missionControl, /readBrowserVoicePreferences\(\)/);
  assert.match(missionControl, /Speak agent result/);
  assert.match(missionControl, /Stop agent audio/);
  assert.match(missionControl, /window\.speechSynthesis/);
  assert.match(missionControl, /synth\.getVoices\(\)/);
  assert.match(missionControl, /item\.voiceURI \|\| item\.name/);
  assert.match(missionControl, /synth\.speak\(utterance\)/);
  assert.match(missionControl, /agentSpeechGenerationRef/);
});

test("agent speech reads only concise summaries, findings and limitations, not raw evidence", async () => {
  const missionControl = await read("src/mission-control.tsx");
  const start = missionControl.indexOf("const speakAgentResult = useCallback");
  const end = missionControl.indexOf("\n  const loadMissionDetails", start);
  assert.ok(start >= 0 && end > start);
  const callback = missionControl.slice(start, end);
  assert.match(callback, /root\.summary/);
  assert.match(callback, /output\.summary/);
  assert.match(callback, /root\.findings \?\? output\.findings/);
  assert.match(callback, /root\.limitations \?\? output\.limitations/);
  assert.doesNotMatch(callback, /sourceLocation|linkedEvidence|pageExcerpt|evidence\.map/);
  assert.match(callback, /slice\(0, 6_000\)/);
});

test("Hindi agent result speech uses only the loaded browser-local model and falls back to original text", async () => {
  const missionControl = await read("src/mission-control.tsx");
  const start = missionControl.indexOf("const speakAgentResult = useCallback");
  const end = missionControl.indexOf("\n  const loadMissionDetails", start);
  const callback = missionControl.slice(start, end);
  assert.match(callback, /preferences\.language === "hi-IN"/);
  assert.match(callback, /loadBrowserModelKernel\(\)/);
  assert.match(callback, /kernel\.getStatus\(\)\.loaded/);
  assert.match(callback, /kernel\.generate/);
  assert.match(callback, /let spokenText = speechText/);
  assert.match(callback, /No Hindi device voice was listed/);
  assert.doesNotMatch(callback, /https?:\/\/|fetch\s*\(/i);
});
