import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLocalOllama, proposeGoalsWithOllama, proposeEntityHypothesesWithOllama } from '../src/local-ollama-runtime.ts';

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
  let usage;
  const proposals = [{ title: 'Research agent memory methods', rationale: 'Compare evidence for persistent memory.', action: 'search-public-web', query: 'persistent memory architectures in autonomous AI agents', priority: 3 }];
  const result = await proposeGoalsWithOllama('qwen2.5:0.5b', {
    cycleCount: 2, now: '2026-11-28T18:00:00.000Z', observations: [],
    recentGoals: [], recentMemories: [], lastResearchAt: null,
  }, {
    fetcher: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat');
      body = JSON.parse(init.body);
      return response({
        message: { content: JSON.stringify({ goals: proposals }) },
        prompt_eval_count: 123, eval_count: 17, total_duration: 2500000000,
      });
    },
    onUsage: (sample) => { usage = sample; },
  });
  assert.deepEqual(result, proposals);
  assert.deepEqual(usage, { promptTokens: 123, generatedTokens: 17, inferenceTimeMs: 2500 });
  assert.equal(body.stream, false);
  assert.equal(typeof body.format, 'object');
  assert.equal(body.model, 'qwen2.5:0.5b');
});
test('local model connection failure is surfaced rather than treated as live', async () => {
  const result = await inspectLocalOllama({ fetcher: async () => { throw new Error('connection refused'); } });
  assert.equal(result.connected, false);
  assert.match(result.error ?? '', /connection refused/);
});


test('world-model proposal uses only source IDs supplied to the local model', async () => {
  let requestBody;
  let usage;
  const hypotheses = [{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The cited memory record discusses persistent retrieval.',
    supportingMemoryIds: ['memory-1'],
    contradictingMemoryIds: [],
    confidence: 0.6,
  }];
  const result = await proposeEntityHypothesesWithOllama('qwen2.5:0.5b', {
    cycleCount: 4, now: '2026-11-28T18:00:00.000Z', observations: [], recentGoals: [],
    recentLearning: [{ action: 'search-public-web', outcome: 'blocked', operationalYield: 0, evidenceCount: 0, independentSourceCount: 0, note: 'Search endpoint unavailable.', recordedAt: '2026-11-28T17:55:00.000Z' }],
    actionProfiles: [{ action: 'search-public-web', sampleCount: 3, meanOperationalYield: 0, blockedRate: 1 }],
    recentHypotheses: [{ id: 'hypothesis-1', statement: 'Prior hypothesis about AI memory systems.', status: 'contested', supportingMemoryIds: ['memory-1'], contradictingMemoryIds: [] }],
    recentMemories: [{
      id: 'memory-1', kind: 'research', title: 'Agent memory',
      content: 'A source excerpt concerning memory retrieval.', source: 'Research source',
      sourceUrl: 'https://example.org/memory', confidence: 0.3, verification: 'unverified-source',
    }, {
      id: 'reflection-1', kind: 'reflection', title: 'Prior internal reflection',
      content: 'This is not eligible evidence and must not be cited.', source: 'Internal reflection',
      sourceUrl: null, confidence: 0.2, verification: 'internal-reflection',
    }],
    evidenceMemories: [{
      id: 'memory-1', kind: 'research', title: 'Agent memory',
      content: 'A source excerpt concerning memory retrieval.', source: 'Research source',
      sourceUrl: 'https://example.org/memory', confidence: 0.3, verification: 'unverified-source',
    }],
    lastResearchAt: null,
  }, {
    fetcher: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat');
      requestBody = JSON.parse(init.body);
      return response({
        message: { content: JSON.stringify({ hypotheses }) },
        prompt_eval_count: 80, eval_count: 22, total_duration: 1000000000,
      });
    },
    onUsage: (sample) => { usage = sample; },
  });
  assert.deepEqual(result, hypotheses);
  assert.deepEqual(usage, { promptTokens: 80, generatedTokens: 22, inferenceTimeMs: 1000 });
  assert.equal(requestBody.format.type, 'object');
  assert.match(requestBody.messages[0].content, /Never invent IDs/);
  assert.match(requestBody.messages[1].content, /Search endpoint unavailable/);
  assert.match(requestBody.messages[1].content, /Prior hypothesis about AI memory systems/);
  assert.match(requestBody.messages[1].content, /memory-1/);
  assert.doesNotMatch(requestBody.messages[1].content, /reflection-1|This is not eligible evidence/);
});
