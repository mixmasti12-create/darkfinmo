import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLocalOllama, proposeGoalsWithOllama } from '../src/local-ollama-runtime.ts';

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}
test('local model probe reads installed model tags from loopback only', async () => {
  let requested = '';
  const result = await inspectLocalOllama({
    fetcher: async (url) => { requested = url; return response({ models: [{ name: 'qwen2.5:0.5b', size: 320000000 }] }); },
  });
  assert.equal(requested, 'http://127.0.0.1:11434/api/tags');
  assert.equal(result.connected, true);
  assert.equal(result.models[0].name, 'qwen2.5:0.5b');
});
test('model URL cannot be redirected to a remote host', async () => {
  let calls = 0;
  const result = await inspectLocalOllama({ origin: 'https://remote.example/api', fetcher: async () => { calls++; return response({}); } });
  assert.equal(result.connected, false);
  assert.equal(calls, 0);
  assert.match(result.error ?? '', /local Ollama service/);
});
test('goal generation requests a strict JSON schema and parses candidate goals', async () => {
  let body;
  const proposals = [{ title: 'Research agent memory methods', rationale: 'Compare evidence for persistent memory.', action: 'search-public-web', query: 'persistent memory architectures in autonomous AI agents', priority: 3 }];
  const result = await proposeGoalsWithOllama('qwen2.5:0.5b', {
    cycleCount: 2, now: '2026-11-28T18:00:00.000Z', observations: [],
    recentGoals: [], recentMemories: [], lastResearchAt: null,
  }, {
    fetcher: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat');
      body = JSON.parse(init.body);
      return response({ message: { content: JSON.stringify({ goals: proposals }) } });
    },
  });
  assert.deepEqual(result, proposals);
  assert.equal(body.stream, false);
  assert.equal(typeof body.format, 'object');
  assert.equal(body.model, 'qwen2.5:0.5b');
});
test('local model connection failure is surfaced rather than treated as live', async () => {
  const result = await inspectLocalOllama({ fetcher: async () => { throw new Error('connection refused'); } });
  assert.equal(result.connected, false);
  assert.match(result.error ?? '', /connection refused/);
});
