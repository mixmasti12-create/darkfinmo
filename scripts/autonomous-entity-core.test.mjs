import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialEntityState, runAutonomousEntityCycle, setEntityStatus,
  validateEntityGoalProposals, isAllowedEntityResearchQuery,
} from '../src/autonomous-entity-core.ts';

const observations = [
  { title: 'Platform health', content: 'status=ok; persistence=configured', source: 'DarkFinMo API' },
  { title: 'Research connector', content: 'free public search is available', source: 'DarkFinMo API' },
];
function ports(overrides = {}) {
  let sequence = 0;
  return {
    now: () => new Date('2026-11-28T18:00:00.000Z'),
    makeId: (prefix) => prefix + '-' + (++sequence),
    observe: async () => observations,
    execute: async (goal) => ({ summary: 'completed ' + goal.action }),
    ...overrides,
  };
}
test('entity begins paused with an empty versioned memory state', () => {
  const state = createInitialEntityState();
  assert.equal(state.status, 'paused');
  assert.equal(state.entityId, 'darkfinmo-autonomous-entity');
  assert.equal(state.cycleCount, 0);
  assert.deepEqual(state.goals, []);
  assert.deepEqual(state.memories, []);
});
test('paused entity cannot observe, generate goals or execute actions', async () => {
  let calls = 0;
  const result = await runAutonomousEntityCycle(createInitialEntityState(), ports({
    observe: async () => { calls++; return observations; },
    execute: async () => { calls++; return { summary: 'unexpected' }; },
  }));
  assert.equal(result.outcome, 'paused');
  assert.equal(calls, 0);
  assert.equal(result.state.cycleCount, 0);
});
test('first active cycle observes DarkFinMo and completes a bounded self-audit', async () => {
  const state = setEntityStatus(createInitialEntityState(), 'running');
  const result = await runAutonomousEntityCycle(state, ports());
  assert.equal(result.outcome, 'executed');
  assert.equal(result.goal?.action, 'audit-platform');
  assert.equal(result.goal?.status, 'completed');
  assert.equal(result.state.cycleCount, 1);
  assert.ok(result.state.memories.some((item) => item.title === 'Platform health'));
});
test('model proposals are bounded to approved read-only actions and AI research questions', () => {
  const goals = validateEntityGoalProposals([
    { title: 'Research persistent agent memory', rationale: 'Find approaches to memory and state continuity.', action: 'search-public-web', query: 'persistent memory architectures for autonomous AI agents', priority: 3 },
    { title: 'Run an arbitrary script', rationale: 'Try a shell command.', action: 'run-shell', priority: 3 },
    { title: 'Search account secrets', rationale: 'Look for private data.', action: 'search-public-web', query: 'AI agent account credentials and private user data', priority: 3 },
    { title: 'Deploy a new version', rationale: 'Modify production.', action: 'deploy', priority: 2 },
  ]);
  assert.equal(goals.length, 1);
  assert.equal(goals[0].action, 'search-public-web');
  assert.equal(isAllowedEntityResearchQuery('persistent memory architectures for autonomous AI agents'), true);
  assert.equal(isAllowedEntityResearchQuery('sell stocks based on AI signals'), false);
});
test('completed goals are not recreated on later cycles', async () => {
  let now = new Date('2026-11-28T18:00:00.000Z');
  const p = ports({
    now: () => now,
    proposeGoals: async () => [{ title: 'Review autonomous memory architecture', rationale: 'Inspect current memory evidence.', action: 'reflect-memory', priority: 3 }],
  });
  let state = setEntityStatus(createInitialEntityState(), 'running');
  state = (await runAutonomousEntityCycle(state, p)).state;
  now = new Date(now.getTime() + 180000);
  const second = await runAutonomousEntityCycle(state, p);
  assert.equal(second.state.goals.filter((goal) => goal.title === 'Review autonomous memory architecture').length, 1);
});
test('fallback research goals observe cooldown before proposing more public research', async () => {
  let now = new Date('2026-11-28T18:00:00.000Z');
  const p = ports({ now: () => now });
  let state = setEntityStatus(createInitialEntityState(), 'running');
  for (let i = 0; i < 3; i++) {
    state = (await runAutonomousEntityCycle(state, p)).state;
    now = new Date(now.getTime() + 1000);
  }
  assert.equal(state.goals.filter((goal) => goal.action === 'search-public-web').length, 1);
  assert.equal((await runAutonomousEntityCycle(state, p)).state.goals.filter((goal) => goal.action === 'search-public-web').length, 1);
});
test('failed actions are marked blocked without granting new permissions', async () => {
  const result = await runAutonomousEntityCycle(setEntityStatus(createInitialEntityState(), 'running'), ports({
    execute: async () => { throw new Error('public search route unavailable'); },
  }));
  assert.equal(result.goal?.status, 'blocked');
  assert.match(result.goal?.outcome ?? '', /unavailable/);
  assert.equal(result.state.status, 'running');
});
