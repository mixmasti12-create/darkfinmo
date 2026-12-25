import test from 'node:test';
import { getEntityCoreCapabilities } from '../src/entity-core-capabilities.ts';
import { analyzeEntityDocument, ENTITY_DOCUMENT_LIMITS } from '../src/entity-core-documents.ts';
import { reviewFirstPartyExperience } from '../src/entity-core-experience-review.ts';
import { ENTITY_CORE_APPLICATION_EXECUTOR_IDS, getEntityCoreSkills } from '../src/entity-core-skills.ts';
import assert from 'node:assert/strict';
import {
  appendEntityResearchMemories, appendEntityTaskExecutionEvents, classifyEntityTaskDomain, createEntityTaskRecord,
  getEntityTaskCapabilityCheckpoint, heartbeatEntityTaskExecution, interruptUnfinishedEntityTasks,
  recordEntityTaskCapabilityCheckpoint, resumeInterruptedEntityTask,
  createInitialEntityState, runAutonomousEntityCycle, setEntityStatus, transitionEntityTaskRecord,
  validateEntityGoalProposals, isAllowedEntityResearchQuery, isAllowedEntityUserQuery, saveEntityTaskBrief,
  validateEntityHypothesisProposals, mergeEntityHypotheses,
  summarizeEntityLearning, scoreEntityGoalForLearning, updateEntityTaskMissionProgress, retrieveEntityRelevantMemories,
  getEntityAgentWorkspace, recordEntityAgentWorkspaceArtifacts, normalizeEntityAgentWorkspaces,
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
  assert.deepEqual(state.tasks, []);
  assert.deepEqual(state.taskTrace, []);
  assert.deepEqual(state.modelUsage, {
    goalCalls: 0, hypothesisCalls: 0, briefCalls: 0, successfulCalls: 0, failedCalls: 0,
    promptTokens: 0, generatedTokens: 0, inferenceTimeMs: 0, usageReports: 0,
    modelAssistedCycles: 0, deterministicFallbackCycles: 0,
    lastCallAt: null, lastModelName: null,
  });
});
test('agent task workspaces isolate identities and traces, bound artifacts, and reject credential-like text', () => {
  let state = createInitialEntityState();
  state = recordEntityAgentWorkspaceArtifacts(state, {
    agentId: 'data-scout',
    taskId: 'workspace-task-1',
    traceId: 'workspace-trace-1',
    stepId: 'research',
    entries: [{
      title: 'Source inventory',
      content: 'Issuer filings and exchange notices were collected.',
      evidenceRefs: ['filing-1', 'exchange-1'],
    }],
  }, new Date('2026-12-05T04:00:00.000Z'), (prefix) => prefix + '-fixed');

  const prior = getEntityAgentWorkspace(state, 'data-scout', 'workspace-task-1', 'workspace-trace-1');
  assert.equal(prior.artifacts.length, 1);
  assert.equal(prior.artifacts[0].id, 'agent-workspace-artifact-fixed');
  assert.equal(getEntityAgentWorkspace(state, 'risk-auditor', 'workspace-task-1'), null);
  assert.equal(getEntityAgentWorkspace(state, 'data-scout', 'workspace-task-1', 'other-trace'), null);

  state = recordEntityAgentWorkspaceArtifacts(state, {
    agentId: 'data-scout',
    taskId: 'workspace-task-1',
    traceId: 'workspace-trace-1',
    stepId: 'research',
    entries: [{
      title: 'Source inventory',
      content: 'The inventory was checked for duplicate disclosures.',
      evidenceRefs: ['filing-1'],
    }, {
      title: 'Verification notes',
      content: 'Publication timestamps were preserved.',
    }],
  }, new Date('2026-12-05T04:01:00.000Z'), (prefix) => prefix + '-new');
  const updated = getEntityAgentWorkspace(state, 'data-scout', 'workspace-task-1');
  assert.equal(updated.artifacts.length, 2, 'same step/title replaces rather than duplicates an artifact');
  assert.equal(updated.artifacts[0].id, 'agent-workspace-artifact-fixed');
  assert.equal(updated.artifacts[0].content, 'The inventory was checked for duplicate disclosures.');
  assert.throws(() => recordEntityAgentWorkspaceArtifacts(state, {
    agentId: 'data-scout',
    taskId: 'workspace-task-1',
    traceId: 'different-trace',
    stepId: 'research',
    entries: [{ title: 'Trace mismatch', content: 'This cannot replace another trace.' }],
  }), /task trace does not match/);
  assert.throws(() => recordEntityAgentWorkspaceArtifacts(state, {
    agentId: 'data-scout',
    taskId: 'workspace-task-1',
    traceId: 'workspace-trace-1',
    stepId: 'research',
    entries: [{ title: 'Credential leak', content: 'api_key=sk_test_very_long_sensitive_value' }],
  }), /sensitive-value validation/);

  const hydrated = normalizeEntityAgentWorkspaces([
    ...state.agentWorkspaces,
    { agentId: 'unknown-agent', taskId: 'bad-task', traceId: 'bad-trace', artifacts: [], updatedAt: '2026-12-05T04:00:00.000Z' },
    { agentId: 'risk-auditor', taskId: 'bad-task', traceId: 'bad-trace', artifacts: [{ id: 'bad', stepId: 'x', title: 'Secret', content: 'Bearer AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', evidenceRefs: [], recordedAt: '2026-12-05T04:00:00.000Z' }], updatedAt: '2026-12-05T04:00:00.000Z' },
  ]);
  assert.equal(hydrated.length, 1, 'hydration drops unknown agents and malformed or sensitive artifacts');
  assert.equal(hydrated[0].agentId, 'data-scout');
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
test('universal Entity Core intake separates general tasks from Finance & News', () => {
  assert.equal(isAllowedEntityUserQuery('Explain how photosynthesis works'), true);
  assert.equal(isAllowedEntityUserQuery('Summarize the latest RBI policy-rate announcement'), true);
  assert.equal(isAllowedEntityUserQuery('Find my account number and password'), false);
  assert.equal(isAllowedEntityUserQuery('Execute a live trade now'), false);
  assert.equal(classifyEntityTaskDomain('Explain how photosynthesis works'), 'general');
  assert.equal(classifyEntityTaskDomain('Summarize the latest RBI policy-rate announcement'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('Compare global bond yields and inflation'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('Explain the latest movement in gold prices'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('Analyze crude oil and natural gas markets'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('AAPL'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('Find the latest news for AAPL'), 'finance-news');
  assert.equal(classifyEntityTaskDomain('US'), 'general');
  assert.equal(classifyEntityTaskDomain('AI'), 'general');
  assert.equal(classifyEntityTaskDomain('Review the UX of this product flow'), 'general');
  assert.equal(classifyEntityTaskDomain('Explain the UI, URL and HTTP status codes'), 'general');
  assert.equal(classifyEntityTaskDomain('Debug the SQL query and inspect the CSS layout'), 'general');
  assert.equal(isAllowedEntityResearchQuery('Summarize the latest RBI policy-rate announcement'), false);
});

test('manual public search sources persist as unverified and reject unsafe URLs', () => {
  const state = createInitialEntityState();
  const saved = appendEntityResearchMemories(state, [{
    title: 'Public research result',
    content: 'An excerpt with publication and retrieval timestamps.',
    source: 'Public web search · DuckDuckGo HTML',
    sourceUrl: 'https://example.org/research',
  }, {
    title: 'Unsafe source link',
    content: 'A result with a non-HTTPS URL.',
    source: 'Public web search',
    sourceUrl: 'javascript:alert(1)',
  }, {
    title: 'Credential-bearing link',
    content: 'A result with credentials embedded in its URL.',
    source: 'Public web search',
    sourceUrl: 'https://user:pass@example.org/private',
  }], '2026-12-02T08:00:00.000Z', (prefix) => prefix + '-test');
  assert.equal(saved.memories.length, 3);
  assert.equal(saved.memories[0].verification, 'unverified-source');
  assert.equal(saved.memories[0].confidence, 0.3);
  assert.equal(saved.memories[0].sourceUrl, 'https://example.org/research');
  assert.equal(saved.memories[1].sourceUrl, null);
  assert.equal(saved.memories[2].sourceUrl, null);
  assert.equal(saved.memories[0].recordedAt, '2026-12-02T08:00:00.000Z');
});

test('Entity Core saves local model briefs only with citations inside the task evidence boundary', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: 'Explain a recent technology research result',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const completed = transitionEntityTaskRecord(running, created.task.taskId, 'completed', {
    summary: 'Retrieved one unverified source lead.',
    evidenceMemoryIds: ['memory-valid'],
  });
  const saved = saveEntityTaskBrief(completed, created.task.taskId, {
    summary: 'A local model-generated summary.',
    keyPoints: [
      { text: 'A source-supported point.', sourceMemoryIds: ['memory-valid'] },
      { text: 'A point citing an unknown memory.', sourceMemoryIds: ['memory-injected'] },
    ],
    uncertainties: ['The excerpt does not establish causality.'],
    modelId: 'local-test-model',
  }, new Date('2026-12-02T12:30:00.000Z'));
  assert.equal(saved.tasks[0].modelBrief.summary, 'A local model-generated summary.');
  assert.deepEqual(saved.tasks[0].modelBrief.keyPoints.map((item) => item.sourceMemoryIds), [['memory-valid']]);
  assert.equal(saved.tasks[0].modelBrief.modelId, 'local-test-model');
  assert.equal(saved.taskTrace.at(-1).eventType, 'brief_saved');
  assert.deepEqual(saved.taskTrace.at(-1).evidenceMemoryIds, ['memory-valid']);
  assert.throws(() => saveEntityTaskBrief(created.state, created.task.taskId, {
    summary: 'Should not be saved.',
    keyPoints: [{ text: 'Unsupported.', sourceMemoryIds: ['memory-valid'] }],
    uncertainties: [],
    modelId: 'local-test-model',
  }), /completed general research or local document task/);
});

test('Entity Core skill registry maps skills to registered executors and honest capability states', () => {
  const capabilities = getEntityCoreCapabilities({
    indexedDbSupported: false,
    localModelLoaded: false,
    browserWorkerSupported: true,
    fileApiSupported: true,
  });
  const skills = getEntityCoreSkills(capabilities, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  const byId = new Map(skills.map((skill) => [skill.skillId, skill]));
  assert.equal(skills.length, 14);
  assert.equal(skills.filter((skill) => skill.registered).length, 12);
  assert.equal(byId.get('general.conversation-assistance').status, 'user-opt-in');
  assert.equal(byId.get('general.conversation-assistance').handlerId, 'chatWithLocalModel');
  assert.equal(byId.get('general.coding-assistance').status, 'user-opt-in');
  assert.equal(byId.get('general.coding-assistance').handlerId, 'generateCodeWithLocalModel');
  assert.equal(byId.get('general.coding-assistance').approvalGate, 'model-opt-in');
  assert.equal(byId.get('general.public-web-research').status, 'available');
  assert.equal(byId.get('general.local-document-analysis').status, 'available');
  assert.equal(byId.get('general.source-linked-synthesis').status, 'unavailable');
  assert.equal(byId.get('general.source-linked-synthesis').registered, false);
  assert.equal(byId.get('general.task-trace-review').status, 'session-only');
  assert.equal(byId.get('general.first-party-experience-review').status, 'available');
  assert.equal(byId.get('general.first-party-experience-review').handlerId, 'reviewFirstPartyUX');
  assert.equal(byId.get('general.first-party-experience-review').approvalGate, 'user-action');
  assert.equal(byId.get('general.evolution-review').status, 'user-opt-in');
  assert.equal(byId.get('general.evolution-review').handlerId, 'reviewEvolution');
  assert.equal(byId.get('general.evolution-review').approvalGate, 'commander-human-review');
  assert.equal(byId.get('finance-news.direct-research').status, 'available');
  assert.equal(byId.get('finance-news.direct-research').approvalGate, 'user-action');
  assert.equal(byId.get('finance-news.direct-research').handlerId, 'submitEntityTask');
  assert.equal(byId.get('finance-news.commander-handoff').status, 'inbox-handoff');
  assert.equal(byId.get('finance-news.commander-handoff').approvalGate, 'commander-human-review');
  assert.equal(byId.get('finance-news.commander-handoff').handlerId, 'submitEntityTask');
  assert.equal(byId.get('general.local-document-analysis').handlerId, 'analyzeLocalDocument');
  assert.equal(byId.get('general.source-code-review').status, 'available');
  assert.equal(byId.get('general.source-code-review').handlerId, 'analyzeLocalDocument');
  assert.equal(byId.get('general.source-code-review').approvalGate, 'user-action');
  assert.equal(byId.get('general.connected-app-review').handlerId, 'readConnectedApps');
  assert.equal(byId.get('general.connected-app-review').registered, false);
  assert.equal(byId.get('general.connected-app-review').status, 'unavailable');
  assert.match(byId.get('general.source-code-review').dataBoundary, /no shell, code execution, repository write or deployment/);
  assert.equal(byId.get('general.github-repository-review').status, 'not-enabled');
  assert.equal(byId.get('general.github-repository-review').registered, true);
  assert.equal(byId.get('general.render-service-diagnostics').status, 'not-enabled');
  assert.equal(byId.get('general.render-service-diagnostics').registered, true);
  assert.equal(byId.get('general.github-repository-review').statusLabel, 'Connect and select a repository');
  assert.equal(byId.get('general.render-service-diagnostics').statusLabel, 'Connect and select a service');

  const missingExecutorIds = ENTITY_CORE_APPLICATION_EXECUTOR_IDS.filter((id) =>
    !['entity-core-local-documents', 'entity-core-local-documents-synthesis',
      'entity-core-coding-assistance', 'entity-core-task-history', 'entity-core-ux-review'].includes(id));
  const missingExecutors = getEntityCoreSkills(capabilities, missingExecutorIds);
  assert.equal(missingExecutors.find((skill) => skill.skillId === 'general.local-document-analysis').status, 'unavailable');
  assert.equal(missingExecutors.find((skill) => skill.skillId === 'general.coding-assistance').status, 'unavailable');
  assert.equal(missingExecutors.find((skill) => skill.skillId === 'general.source-code-review').status, 'unavailable');
  assert.equal(missingExecutors.find((skill) => skill.skillId === 'general.task-trace-review').registered, false);
  assert.equal(missingExecutors.find((skill) => skill.skillId === 'general.first-party-experience-review').status, 'unavailable');
  assert.ok(missingExecutors.every((skill) => skill.approvalGate !== 'none'));
});

test('Entity Core indexes user-supplied UX observations without scoring or persisting raw input', () => {
  const observations = [
    "The primary action button label is unclear.",
    "Keyboard focus and screen reader text are missing.",
    "On mobile the responsive layout overflows.",
    "The loading state has no retry after an error.",
    "Privacy consent and data retention are not explained.",
    "The source timestamp is stale and risk disclosure is missing.",
  ].join(" ");
  const review = reviewFirstPartyExperience(observations, new Date("2026-12-02T12:00:00.000Z"));
  assert.equal(review.reviewType, 'user-supplied-first-party-observation-index');
  assert.equal(review.dimensions.length, 6);
  assert.ok(review.dimensions.every((dimension) => dimension.coverage === 'mentioned'));
  assert.ok(review.dimensions.every((dimension) => dimension.evidenceQuote && observations.includes(dimension.evidenceQuote)));
  assert.equal(review.generatedAt, '2026-12-02T12:00:00.000Z');
  assert.ok(review.caveats.some((item) => /not a WCAG conformance result/.test(item)));
  assert.ok(review.caveats.some((item) => /not saved to Entity Core memory/.test(item)));
});

test('Entity Core UX review marks missing topics as not-mentioned and rejects personal data or credentials', () => {
  const review = reviewFirstPartyExperience("The navigation opens a page with a labelled overview and a primary action.");
  assert.equal(review.dimensions.find((item) => item.id === 'task-clarity').coverage, 'mentioned');
  assert.equal(review.dimensions.find((item) => item.id === 'accessibility').coverage, 'not-mentioned');
  assert.equal(review.dimensions.find((item) => item.id === 'mobile-layout').coverage, 'not-mentioned');
  assert.throws(() => reviewFirstPartyExperience("The flow has an email contact person user@example.com and no other detail."), /Remove credentials, contact details/);
  assert.throws(() => reviewFirstPartyExperience("The flow exposes a password secret and should not be shown."), /Remove credentials/);
  assert.throws(() => reviewFirstPartyExperience("Customer phone number 9876543210 is displayed in the user profile."), /Remove credentials/);
  assert.throws(() => reviewFirstPartyExperience("Too short."), /20 to 5,000 characters/);
});

test('Entity Core safely analyses user-selected TXT and Markdown files locally', () => {
  const encoder = new TextEncoder();
  const text = "# Research note\n\nEvidence stays in this browser.\nSecond paragraph.";
  const result = analyzeEntityDocument({
    name: "research-note.md",
    size: encoder.encode(text).byteLength,
    bytes: encoder.encode(text),
  });
  assert.equal(result.kind, 'markdown');
  assert.equal(result.fileName, 'research-note.md');
  assert.match(result.preview, /Evidence stays in this browser/);
  assert.equal(result.truncated, false);
  assert.equal(result.chunks.length, 1);
  assert.match(result.chunks[0].content, /User-selected local file/);
  assert.equal(analyzeEntityDocument({
    name: "notes.txt",
    size: 4,
    bytes: encoder.encode("note"),
  }).kind, 'text');
  const source = analyzeEntityDocument({
    name: "agent.ts",
    size: encoder.encode("export const answer: number = 42;").byteLength,
    bytes: encoder.encode("export const answer: number = 42;"),
  });
  assert.equal(source.kind, "source-code");
  assert.match(source.chunks[0].content, /export const answer/);
  assert.throws(() => analyzeEntityDocument({
    name: ".env",
    size: encoder.encode("API_KEY=do-not-read").byteLength,
    bytes: encoder.encode("API_KEY=do-not-read"),
  }), /only/);
});

test('Entity Core file analysis rejects unsupported extensions, oversize, invalid UTF-8 and binary NUL', () => {
  const encoder = new TextEncoder();
  assert.throws(() => analyzeEntityDocument({ name: "program.exe", size: 1, bytes: new Uint8Array([1]) }), /only UTF-8/);
  assert.throws(() => analyzeEntityDocument({ name: "empty.txt", size: 0, bytes: new Uint8Array() }), /non-empty/);
  assert.throws(() => analyzeEntityDocument({
    name: "large.txt", size: ENTITY_DOCUMENT_LIMITS.maxFileBytes + 1,
    bytes: new Uint8Array(ENTITY_DOCUMENT_LIMITS.maxFileBytes + 1),
  }), /256 KiB/);
  assert.throws(() => analyzeEntityDocument({ name: "bad.txt", size: 2, bytes: new Uint8Array([0xff, 0xfe]) }), /not valid UTF-8/);
  const binary = encoder.encode("a\u0000b");
  assert.throws(() => analyzeEntityDocument({ name: "binary.txt", size: binary.length, bytes: binary }), /binary NUL/);
});

test('Entity Core CSV document analysis reuses bounded CSV parsing and reports a profile', () => {
  const encoder = new TextEncoder();
  const csv = "date,value,group\n2026-01-01,10,A\n2026-01-02,20,A\n2026-01-03,30,B";
  const bytes = encoder.encode(csv);
  const result = analyzeEntityDocument({ name: "observations.csv", size: bytes.length, bytes });
  assert.equal(result.kind, 'csv');
  assert.equal(result.csvProfile.rowCount, 3);
  assert.equal(result.csvProfile.columnCount, 3);
  assert.equal(result.csvProfile.columns.find((column) => column.name === 'value').type, 'number');
  assert.match(result.preview, /Missing cells: 0/);
  assert.match(result.preview, /First 3 data rows/);
  const tooWide = encoder.encode("c0,c1,c2,c3,c4,c5,c6,c7,c8,c9,c10,c11,c12,c13,c14,c15,c16,c17,c18,c19,c20,c21,c22,c23,c24,c25,c26,c27,c28,c29,c30,c31,c32\n0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32");
  assert.throws(() => analyzeEntityDocument({
    name: "too-many-columns.csv",
    size: tooWide.length,
    bytes: tooWide,
  }), /32 column limit/);
});

test('Entity Core tracks ordinary conversation requests with a shared task and input gate', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: 'Explain how a software function works',
    domain: 'general',
    capabilityId: 'general.conversation-assistance',
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const waiting = transitionEntityTaskRecord(running, created.task.taskId, 'waiting-for-input', {
    summary: 'The shared local model must be loaded before an answer can be generated.',
  });
  assert.equal(waiting.tasks[0].status, 'waiting-for-input');
  const resumed = transitionEntityTaskRecord(waiting, created.task.taskId, 'running');
  const completed = transitionEntityTaskRecord(resumed, created.task.taskId, 'completed', {
    summary: 'The assistant returned a grounded response.',
  });
  assert.equal(completed.tasks[0].status, 'completed');
  assert.throws(() => transitionEntityTaskRecord(completed, created.task.taskId, 'running'), /Invalid Entity Core task transition/);
});

test('Entity Core task evidence links source memories including previously deduplicated evidence', () => {
  const initial = createInitialEntityState();
  const source = {
    title: 'Central bank policy notice',
    content: 'The policy rate was held. Publication: 2026-12-02. Retrieved: 2026-12-02T10:00:00.000Z',
    source: 'centralbank.example',
    sourceUrl: 'https://centralbank.example/policy',
  };
  const withMemory = appendEntityResearchMemories(initial, [source], '2026-12-02T10:00:00.000Z');
  const savedMemoryId = withMemory.memories[0].id;
  const task = createEntityTaskRecord(withMemory, {
    query: 'Research the user-supplied public notice excerpt',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  });
  const completed = transitionEntityTaskRecord(
    transitionEntityTaskRecord(task.state, task.task.taskId, 'running'),
    task.task.taskId,
    'completed',
    { summary: 'Source reviewed.', evidenceMemoryIds: [savedMemoryId] },
  );
  assert.deepEqual(completed.tasks[0].evidenceMemoryIds, [savedMemoryId]);
  const duplicate = appendEntityResearchMemories(completed, [source], '2026-12-02T11:00:00.000Z');
  assert.equal(duplicate.memories.length, 1);
  assert.equal(duplicate.memories[0].id, savedMemoryId);
});

test('A waiting-for-input Entity Core task can be resumed without changing its original identity', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: 'Explain the uploaded source file',
    domain: 'general',
    capabilityId: 'general.local-document-analysis',
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const waiting = transitionEntityTaskRecord(running, created.task.taskId, 'waiting-for-input', {
    summary: 'Waiting for the user to upload the missing source file.',
  });
  const resumed = transitionEntityTaskRecord(waiting, created.task.taskId, 'running', {
    summary: 'Resumed after the user supplied additional input.',
  });
  assert.equal(resumed.tasks.length, 1);
  assert.equal(resumed.tasks[0].taskId, created.task.taskId);
  assert.equal(resumed.tasks[0].capabilityId, 'general.local-document-analysis');
  assert.equal(resumed.tasks[0].status, 'running');
});

test('Entity Core creates a local-document task without confusing it with Finance & News', () => {
  const initial = createInitialEntityState();
  const task = createEntityTaskRecord(initial, {
    query: 'Analyse the selected local document',
    domain: 'general',
    capabilityId: 'general.local-document-analysis',
  });
  assert.equal(task.task.capabilityId, 'general.local-document-analysis');
  assert.throws(() => createEntityTaskRecord(initial, {
    query: 'Summarize the RBI policy rate decision',
    domain: 'general',
    capabilityId: 'general.local-document-analysis',
  }), /does not match/);
  const completed = transitionEntityTaskRecord(
    transitionEntityTaskRecord(task.state, task.task.taskId, 'running'),
    task.task.taskId,
    'completed',
    { summary: 'Stored local document excerpts.', evidenceMemoryIds: ['file-memory-1'] },
  );
  const withBrief = saveEntityTaskBrief(completed, task.task.taskId, {
    summary: 'A source-linked summary of the selected file.',
    keyPoints: [{ text: 'The file contains a research note.', sourceMemoryIds: ['file-memory-1'] }],
    uncertainties: ['The original publisher was not independently verified.'],
    modelId: 'local-browser-model',
  });
  assert.equal(withBrief.tasks[0].modelBrief.keyPoints[0].sourceMemoryIds[0], 'file-memory-1');
});

test('Entity Core capability registry reports actual readiness and disabled integrations', () => {
  const unloaded = getEntityCoreCapabilities({
    indexedDbSupported: false,
    localModelLoaded: false,
    browserWorkerSupported: true,
    fileApiSupported: true,
  });
  const byId = new Map(unloaded.map((item) => [item.id, item]));
  assert.equal(byId.get('general.public-web-research').status, 'available');
  assert.equal(byId.get('general.local-evidence-memory').status, 'session-only');
  assert.equal(byId.get('finance-news.commander-handoff').status, 'inbox-handoff');
  assert.equal(byId.get('general.browser-local-inference').status, 'user-opt-in');
  assert.equal(byId.get('general.local-document-analysis').status, 'available');
  assert.equal(byId.get('general.external-app-actions').status, 'not-enabled');
  assert.equal(byId.get('general.local-document-analysis').executionMode, 'local-file-read');

  const ready = getEntityCoreCapabilities({
    indexedDbSupported: true,
    localModelLoaded: true,
    browserWorkerSupported: false,
    fileApiSupported: false,
  });
  const readyById = new Map(ready.map((item) => [item.id, item]));
  assert.equal(readyById.get('general.local-evidence-memory').status, 'available');
  assert.equal(readyById.get('general.browser-local-inference').status, 'available');
  assert.equal(readyById.get('finance-news.commander-handoff').status, 'unavailable');
  assert.equal(readyById.get('general.local-document-analysis').status, 'unavailable');
});

test('Entity Core creates traceable tasks and enforces the lifecycle', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: 'Explain how solar panels generate electricity',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  }, new Date('2026-12-02T09:00:00.000Z'), (prefix) => prefix + '-one');
  assert.equal(created.task.status, 'created');
  assert.equal(created.task.taskId, 'task-one');
  assert.equal(created.task.traceId, 'trace-one');
  assert.equal(created.state.tasks.length, 1);
  assert.equal(created.state.taskTrace.length, 1);
  assert.equal(created.state.taskTrace[0].eventType, 'task_created');
  assert.equal(created.state.taskTrace[0].traceId, 'trace-one');

  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running',
    {}, new Date('2026-12-02T09:00:01.000Z'));
  const completed = transitionEntityTaskRecord(running, created.task.taskId, 'completed', {
    summary: 'Retrieved four public research leads.',
    evidenceMemoryIds: ['memory-one', 'memory-one', 'memory-two'],
  }, new Date('2026-12-02T09:00:05.000Z'));
  assert.equal(completed.tasks[0].status, 'completed');
  assert.equal(completed.tasks[0].completedAt, '2026-12-02T09:00:05.000Z');
  assert.deepEqual(completed.tasks[0].evidenceMemoryIds, ['memory-one', 'memory-two']);
  assert.deepEqual(completed.taskTrace.map((event) => event.status), ['created', 'running', 'completed']);
  assert.deepEqual(completed.taskTrace.map((event) => event.eventType), ['task_created', 'status_changed', 'status_changed']);
  assert.equal(completed.taskTrace[2].evidenceMemoryIds.length, 2);
  assert.throws(() => transitionEntityTaskRecord(completed, created.task.taskId, 'running'), /Invalid Entity Core task transition/);
});

test('Finance & News tasks wait for approval and cannot be mislabelled as general search', () => {
  const initial = createInitialEntityState();
  assert.throws(() => createEntityTaskRecord(initial, {
    query: 'Summarize the RBI policy rate decision',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  }), /does not match/);
  const created = createEntityTaskRecord(initial, {
    query: 'Summarize the RBI policy rate decision',
    domain: 'finance-news',
    capabilityId: 'finance-news.commander-handoff',
  });
  const waiting = transitionEntityTaskRecord(created.state, created.task.taskId, 'waiting-for-approval', {
    summary: 'Saved in the Commander inbox; no specialist dispatch occurred.',
  });
  assert.equal(waiting.tasks[0].status, 'waiting-for-approval');
  assert.equal(waiting.tasks[0].completedAt, null);
  assert.deepEqual(waiting.taskTrace.map((event) => event.status), ['created', 'waiting-for-approval']);
  assert.throws(() => transitionEntityTaskRecord(waiting, created.task.taskId, 'completed'), /Invalid Entity Core task transition/);
});

test("Entity Core records direct child-task lineage and inherits its parent's account scope", () => {
  const initial = createInitialEntityState();
  const root = createEntityTaskRecord(initial, {
    taskId: "ux-parent-1",
    traceId: "ux-parent-trace-1",
    conversationId: "conversation-news-1",
    query: "Research public finance and news developments",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }, new Date("2026-12-13T08:00:00.000Z"));
  const accountBound = {
    ...root.state,
    tasks: root.state.tasks.map((item) => item.taskId === root.task.taskId
      ? { ...item, canonicalAccountId: "account-123" }
      : item),
  };
  const runningParent = transitionEntityTaskRecord(accountBound, root.task.taskId, "running");
  const child = createEntityTaskRecord(runningParent, {
    taskId: "data-scout-child-1",
    traceId: "data-scout-child-trace-1",
    parentTaskId: root.task.taskId,
    conversationId: "conversation-news-1",
    query: "Collect public finance and news evidence",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }, new Date("2026-12-13T08:01:00.000Z"));

  const parentRecord = child.state.tasks.find((item) => item.taskId === root.task.taskId);
  const childRecord = child.state.tasks.find((item) => item.taskId === child.task.taskId);
  assert.deepEqual(parentRecord.childTaskIds, [child.task.taskId]);
  assert.equal(childRecord.parentTaskId, root.task.taskId);
  assert.equal(childRecord.canonicalAccountId, "account-123");
  assert.deepEqual(childRecord.childTaskIds, []);
  assert.equal(child.state.taskTrace.at(-1).parentTaskId, root.task.taskId);
  assert.equal(child.state.taskTrace.at(-1).taskId, child.task.taskId);

  assert.throws(
    () => transitionEntityTaskRecord(child.state, root.task.taskId, "completed"),
    /direct child task is still active or waiting/,
  );
  const childRunning = transitionEntityTaskRecord(child.state, child.task.taskId, "running");
  const withChildEvent = appendEntityTaskExecutionEvents(childRunning, child.task.taskId, [{
    eventId: "child-event-1",
    taskId: child.task.taskId,
    traceId: child.task.traceId,
    type: "step_started",
    occurredAt: "2026-12-13T08:02:00.000Z",
    summary: "Data Scout child started its research step.",
    agentId: "data-scout",
    stepId: "collect-finance-evidence",
  }]);
  assert.equal(withChildEvent.taskTrace.at(-1).parentTaskId, root.task.taskId);
  assert.throws(
    () => transitionEntityTaskRecord(withChildEvent, root.task.taskId, "completed"),
    /direct child task is still active or waiting/,
  );
  const childCompleted = transitionEntityTaskRecord(
    withChildEvent,
    child.task.taskId,
    "completed",
    { summary: "Data Scout child completed its bounded source collection." },
  );
  assert.equal(childCompleted.taskTrace.at(-1).parentTaskId, root.task.taskId);
  const parentCompleted = transitionEntityTaskRecord(
    childCompleted,
    root.task.taskId,
    "completed",
    { summary: "UX Intelligence parent completed after the verified child deliverable." },
  );
  assert.equal(parentCompleted.tasks.find((item) => item.taskId === root.task.taskId).status, "completed");
});

test("Entity Core rejects orphaned, non-running, cross-conversation, cross-domain and nested child tasks", () => {
  const initial = createInitialEntityState();
  const root = createEntityTaskRecord(initial, {
    taskId: "parent-root",
    traceId: "parent-root-trace",
    conversationId: "conversation-a",
    query: "Research public finance news",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  });
  const childDraft = {
    parentTaskId: root.task.taskId,
    conversationId: "conversation-a",
    query: "Collect public finance news leads",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  };
  assert.throws(() => createEntityTaskRecord(root.state, childDraft), /child task parent must be running/);
  const running = transitionEntityTaskRecord(root.state, root.task.taskId, "running");
  assert.throws(() => createEntityTaskRecord(running, { ...childDraft, parentTaskId: "missing-parent" }), /exactly one existing parent/);
  assert.throws(() => createEntityTaskRecord(running, { ...childDraft, conversationId: "conversation-b" }), /same conversation/);
  assert.throws(() => createEntityTaskRecord(running, {
    ...childDraft,
    query: "Explain a general programming concept",
    domain: "general",
    capabilityId: "general.public-web-research",
  }), /same domain/);
  const nestedCandidate = createEntityTaskRecord(running, {
    ...childDraft,
    taskId: "child-first",
    traceId: "child-first-trace",
  });
  const childRunning = transitionEntityTaskRecord(nestedCandidate.state, "child-first", "running");
  assert.throws(() => createEntityTaskRecord(childRunning, {
    ...childDraft,
    taskId: "grandchild",
    traceId: "grandchild-trace",
    parentTaskId: "child-first",
  }), /single child level/);
});

test("Entity Core refuses a child task when its active parent would be evicted from the bounded ledger", () => {
  let state = createEntityTaskRecord(createInitialEntityState(), {
    taskId: "old-active-parent",
    traceId: "old-active-parent-trace",
    conversationId: "conversation-ledger-bound",
    query: "Research public finance news",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }).state;
  state = transitionEntityTaskRecord(state, "old-active-parent", "running");
  for (let index = 0; index < 79; index++) {
    state = createEntityTaskRecord(state, {
      taskId: "filler-" + index,
      traceId: "filler-trace-" + index,
      query: "Explain a general scientific concept",
      domain: "general",
      capabilityId: "general.public-web-research",
    }).state;
  }
  assert.equal(state.tasks.length, 80);
  assert.equal(state.tasks[0].taskId, "old-active-parent");
  assert.throws(() => createEntityTaskRecord(state, {
    taskId: "orphan-if-accepted",
    traceId: "orphan-if-accepted-trace",
    parentTaskId: "old-active-parent",
    conversationId: "conversation-ledger-bound",
    query: "Collect public finance evidence",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }), /parent would be pruned/);
  assert.equal(state.tasks.length, 80);
  assert.equal(state.tasks.some((item) => item.taskId === "orphan-if-accepted"), false);
});

test("Entity Core bounds child task count and removes orphaned children when the parent is pruned", () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: "parent-bounded",
    traceId: "parent-bounded-trace",
    conversationId: "conversation-bounded",
    query: "Research public finance news",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  });
  let state = transitionEntityTaskRecord(created.state, created.task.taskId, "running");
  for (let index = 0; index < 12; index++) {
    state = createEntityTaskRecord(state, {
      taskId: "child-" + index,
      traceId: "child-trace-" + index,
      parentTaskId: created.task.taskId,
      conversationId: "conversation-bounded",
      query: "Collect public finance news lead " + index,
      domain: "finance-news",
      capabilityId: "finance-news.direct-research",
    }).state;
  }
  assert.equal(state.tasks.find((item) => item.taskId === created.task.taskId).childTaskIds.length, 12);
  assert.throws(() => createEntityTaskRecord(state, {
    parentTaskId: created.task.taskId,
    conversationId: "conversation-bounded",
    query: "Collect one more public finance news lead",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }), /bounded child-task limit/);

  let pruningState = createInitialEntityState();
  const parent = createEntityTaskRecord(pruningState, {
    taskId: "parent-to-prune",
    traceId: "parent-to-prune-trace",
    conversationId: "conversation-prune",
    query: "Research public finance news",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  });
  pruningState = transitionEntityTaskRecord(parent.state, parent.task.taskId, "running");
  pruningState = createEntityTaskRecord(pruningState, {
    taskId: "child-to-prune",
    traceId: "child-to-prune-trace",
    parentTaskId: parent.task.taskId,
    conversationId: "conversation-prune",
    query: "Collect public finance news evidence",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
  }).state;
  for (let index = 0; index < 85; index++) {
    pruningState = createEntityTaskRecord(pruningState, {
      query: "Explain a general scientific concept",
      domain: "general",
      capabilityId: "general.public-web-research",
    }, new Date(1800001000000 + index), () => "prune-task-" + index).state;
  }
  assert.equal(pruningState.tasks.some((item) => item.taskId === "parent-to-prune"), false);
  assert.equal(pruningState.tasks.some((item) => item.taskId === "child-to-prune"), false);
  assert.equal(pruningState.tasks.some((item) => item.parentTaskId && !pruningState.tasks.some((p) => p.taskId === item.parentTaskId)), false);
});

test('Entity Core task ledger retains only the newest bounded records', () => {
  let state = createInitialEntityState();
  for (let i = 0; i < 85; i++) {
    state = createEntityTaskRecord(state, {
      query: 'Explain a general scientific concept',
      domain: 'general',
      capabilityId: 'general.public-web-research',
    }, new Date(1800000000000 + i), () => 'task-' + i).state;
  }
  assert.equal(state.tasks.length, 80);
  assert.equal(state.tasks[0].taskId, 'task-5');
  assert.equal(state.taskTrace.length, 85);
});

test('Entity Core startup recovery interrupts unfinished work but preserves approval waits', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: 'Explain a scientific concept',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const financeTask = createEntityTaskRecord(running, {
    query: 'Summarize the RBI policy rate decision',
    domain: 'finance-news',
    capabilityId: 'finance-news.commander-handoff',
  });
  const waiting = transitionEntityTaskRecord(financeTask.state, financeTask.task.taskId, 'waiting-for-approval');
  const recovered = interruptUnfinishedEntityTasks(waiting, new Date('2026-12-02T13:00:00.000Z'), (prefix) => prefix + '-recovery');
  assert.equal(recovered.tasks.find((task) => task.taskId === created.task.taskId).status, 'interrupted');
  assert.equal(recovered.tasks.find((task) => task.taskId === financeTask.task.taskId).status, 'waiting-for-approval');
  assert.equal(recovered.tasks.find((task) => task.taskId === created.task.taskId).completedAt, '2026-12-02T13:00:00.000Z');
  assert.equal(recovered.taskTrace.at(-1).status, 'interrupted');
  assert.equal(interruptUnfinishedEntityTasks(recovered), recovered);
});

test('Entity Core startup recovery interrupts direct children before their Commander parent', () => {
  const timestamp = new Date('2026-12-13T13:10:00.000Z');
  const initial = createInitialEntityState();
  const parent = createEntityTaskRecord(initial, {
    taskId: 'recovery-parent-task',
    traceId: 'recovery-parent-trace',
    conversationId: 'recovery-finance-conversation',
    executionSessionId: 'document-before-restart',
    query: 'Research AAPL stock source-bound sensitivity from the captured FY 2025 issuer page.',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
  }, timestamp);
  const parentRunning = transitionEntityTaskRecord(parent.state, parent.task.taskId, 'running', {}, timestamp);
  const child = createEntityTaskRecord(parentRunning, {
    taskId: 'recovery-data-scout-child',
    traceId: 'recovery-data-scout-trace',
    conversationId: 'recovery-finance-conversation',
    executionSessionId: 'document-before-restart',
    query: parent.task.query,
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
    parentTaskId: parent.task.taskId,
    executionPlan: {
      version: 1,
      route: 'finance-news-direct-research',
      capabilityId: 'finance-news.direct-research',
      approvalGate: 'user-action',
      createdAt: timestamp.toISOString(),
      selectedAgentIds: ['data-scout'],
      steps: [{
        stepId: 'collect-finance-evidence',
        instruction: 'Collect the bounded public Finance & News source manifest.',
        expectedOutcome: 'Timestamped source captures and a bounded evidence manifest.',
        agentId: 'data-scout',
        executorId: 'entity-core-finance-news',
        dependsOn: [],
      }],
    },
  }, timestamp);
  const bothRunning = transitionEntityTaskRecord(
    child.state, child.task.taskId, 'running', {}, timestamp,
  );

  const recovered = interruptUnfinishedEntityTasks(
    bothRunning,
    new Date('2026-12-13T13:11:00.000Z'),
    (prefix) => prefix + '-recovery',
    'document-after-restart',
    true,
  );
  const recoveredParent = recovered.tasks.find((item) => item.taskId === parent.task.taskId);
  const recoveredChild = recovered.tasks.find((item) => item.taskId === child.task.taskId);
  assert.equal(recoveredChild.status, 'interrupted');
  assert.equal(recoveredParent.status, 'interrupted');
  assert.equal(recoveredParent.childTaskIds.length, 1);
  assert.deepEqual(
    recovered.taskTrace.slice(-2).map((event) => event.taskId),
    [child.task.taskId, parent.task.taskId],
    'the child must reach a terminal state before its parent is interrupted',
  );
  assert.equal(recoveredParent.executionSessionId, 'document-before-restart');
  assert.equal(recoveredChild.executionSessionId, 'document-before-restart');
});

test('Entity Core task trace history retains only the newest 400 events', () => {
  let state = createInitialEntityState();
  for (let i = 0; i < 405; i++) {
    state = createEntityTaskRecord(state, {
      query: 'Explain a general scientific concept',
      domain: 'general',
      capabilityId: 'general.public-web-research',
    }, new Date(1800000000000 + i), (prefix) => prefix + '-' + i).state;
  }
  assert.equal(state.tasks.length, 80);
  assert.equal(state.taskTrace.length, 400);
  assert.equal(state.taskTrace[0].taskId, 'task-5');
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


test('completed and blocked research goals become eligible again after the cooldown', () => {
  const oldGoal = {
    id: 'goal-old-research',
    title: 'Research persistent agent memory',
    rationale: 'A previous search result was saved for this question.',
    action: 'search-public-web',
    query: 'persistent memory architectures for autonomous AI agents',
    priority: 2,
    status: 'completed',
    origin: 'fallback-policy',
    createdAt: '2026-11-28T17:00:00.000Z',
    updatedAt: '2026-11-28T17:00:00.000Z',
    completedAt: '2026-11-28T17:00:00.000Z',
    outcome: 'Saved two unverified source leads.',
  };
  const proposal = {
    title: oldGoal.title, rationale: oldGoal.rationale, action: oldGoal.action,
    query: oldGoal.query, priority: 2,
  };
  const beforeCooldown = validateEntityGoalProposals([proposal], [oldGoal], new Date('2026-11-28T17:10:00.000Z'));
  const afterCooldown = validateEntityGoalProposals([proposal], [oldGoal], new Date('2026-11-28T17:20:00.000Z'));
  assert.equal(beforeCooldown.length, 0);
  assert.equal(afterCooldown.length, 1);
});


const evidenceMemories = [
  {
    id: 'memory-a', kind: 'research', title: 'Agent memory study',
    content: 'Research excerpt about memory retrieval in long-running agents.',
    source: 'Research source A', sourceUrl: 'https://example.org/a',
    confidence: 0.3, verification: 'unverified-source', recordedAt: '2026-11-28T18:00:00.000Z',
  },
  {
    id: 'memory-b', kind: 'research', title: 'Continual learning study',
    content: 'Research excerpt describing limitations of persistent memory retrieval.',
    source: 'Research source B', sourceUrl: 'https://example.net/b',
    confidence: 0.3, verification: 'unverified-source', recordedAt: '2026-11-28T18:01:00.000Z',
  },
];

test('world-model hypotheses require real memory IDs and an AI research claim', () => {
  const proposals = validateEntityHypothesisProposals([
    {
      statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
      rationale: 'Two saved source leads discuss memory retrieval and long-running agents.',
      supportingMemoryIds: ['memory-a'], contradictingMemoryIds: [], confidence: 0.98, status: 'verified',
    },
    {
      statement: 'Autonomous AI agents can expose personal data from untrusted memory.',
      rationale: 'An unsupported private-data claim.',
      supportingMemoryIds: ['memory-a'], contradictingMemoryIds: [], confidence: 1,
    },
    {
      statement: 'AI agents have persistent memory capabilities.',
      rationale: 'The model invented a citation.',
      supportingMemoryIds: ['made-up-memory-id'], contradictingMemoryIds: [], confidence: 0.8,
    },
  ], evidenceMemories);
  assert.equal(proposals.length, 1);
  assert.deepEqual(proposals[0].supportingMemoryIds, ['memory-a']);
  assert.ok(proposals[0].confidence <= 0.65);
});

test('internal reflections cannot be cited as evidence for world-model claims', () => {
  const reflectionMemories = [
    {
      ...evidenceMemories[0],
      id: 'reflection-a',
      kind: 'reflection',
      verification: 'internal-reflection',
      title: 'Prior model reflection',
      content: 'The model previously generated a similar claim without external evidence.',
    },
    {
      ...evidenceMemories[1],
      id: 'reflection-b',
      verification: 'internal-reflection',
      title: 'Mislabelled internal reflection',
    },
  ];
  const proposal = {
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The model cites its own earlier reflection as support.',
    supportingMemoryIds: ['reflection-a'], contradictingMemoryIds: [], confidence: 0.5,
  };
  assert.deepEqual(validateEntityHypothesisProposals([proposal], [...evidenceMemories, ...reflectionMemories]), []);
  assert.deepEqual(validateEntityHypothesisProposals([{
    ...proposal, supportingMemoryIds: ['reflection-b'],
  }], [...evidenceMemories, ...reflectionMemories]), []);
});

test('contradictory citations keep a hypothesis contested, never verified', () => {
  const proposals = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'One source supports the claim and another source raises a limitation.',
    supportingMemoryIds: ['memory-a'], contradictingMemoryIds: ['memory-b'], confidence: 0.7,
  }], evidenceMemories);
  const hypotheses = mergeEntityHypotheses([], proposals, '2026-11-28T18:05:00.000Z', (prefix) => prefix + '-1');
  assert.equal(hypotheses[0].status, 'contested');
  assert.deepEqual(hypotheses[0].contradictingMemoryIds, ['memory-b']);
  assert.ok(!('verified' in hypotheses[0]));
});

test('one memory cannot be both supporting and contradicting evidence', () => {
  const proposal = {
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The same source was assigned to both sides by an invalid model response.',
    supportingMemoryIds: ['memory-a'], contradictingMemoryIds: ['memory-a'], confidence: 0.6,
  };
  assert.deepEqual(validateEntityHypothesisProposals([proposal], evidenceMemories), []);
  assert.deepEqual(mergeEntityHypotheses([], [proposal], '2026-11-28T18:05:00.000Z'), []);
});

test('a later proposal cannot silently reverse a stored memory classification', () => {
  const first = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The first model response classified this source as supporting evidence.',
    supportingMemoryIds: ['memory-a'], contradictingMemoryIds: [], confidence: 0.4,
  }], evidenceMemories);
  const second = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The later model response attempts to relabel the same source.',
    supportingMemoryIds: ['memory-b'], contradictingMemoryIds: ['memory-a'], confidence: 0.6,
  }], evidenceMemories);
  const initial = mergeEntityHypotheses([], first, '2026-11-28T18:05:00.000Z', (prefix) => prefix + '-1');
  const updated = mergeEntityHypotheses(initial, second, '2026-11-28T18:06:00.000Z', (prefix) => prefix + '-2');
  assert.deepEqual(updated[0].supportingMemoryIds, ['memory-a']);
  assert.deepEqual(updated[0].contradictingMemoryIds, []);
  assert.equal(updated[0].rationale, initial[0].rationale);
  assert.equal(updated[0].updatedAt, initial[0].updatedAt);
});

test('a non-contradicted hypothesis remains provisional even with multiple source leads', () => {
  const proposals = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'Multiple unverified source leads appear relevant but require independent review.',
    supportingMemoryIds: ['memory-a', 'memory-b'], contradictingMemoryIds: [], confidence: 0.99,
  }], evidenceMemories);
  const hypotheses = mergeEntityHypotheses([], proposals, '2026-11-28T18:05:00.000Z', (prefix) => prefix + '-2');
  assert.equal(hypotheses[0].status, 'needs-corroboration');
  assert.ok(hypotheses[0].confidence <= 0.65);
});

test('world-model updates merge provenance instead of duplicating the same statement', () => {
  const first = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'The first source discusses retrieval.',
    supportingMemoryIds: ['memory-a'], contradictingMemoryIds: [], confidence: 0.4,
  }], evidenceMemories);
  const second = validateEntityHypothesisProposals([{
    statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
    rationale: 'A second source lead was collected.',
    supportingMemoryIds: ['memory-b'], contradictingMemoryIds: [], confidence: 0.6,
  }], evidenceMemories);
  const initial = mergeEntityHypotheses([], first, '2026-11-28T18:05:00.000Z', (prefix) => prefix + '-1');
  const updated = mergeEntityHypotheses(initial, second, '2026-11-28T18:06:00.000Z', (prefix) => prefix + '-2');
  assert.equal(updated.length, 1);
  assert.deepEqual(updated[0].supportingMemoryIds, ['memory-a', 'memory-b']);
});


test('reflection cycles convert cited local-model proposals into provisional world-model entries', async () => {
  const now = new Date('2026-11-28T18:00:00.000Z');
  const fingerprint = JSON.stringify(observations.map((item) => [
    item.source, item.title, item.content,
  ]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const initial = createInitialEntityState();
  const seeded = {
    ...initial,
    memories: evidenceMemories,
    lastAuditFingerprint: fingerprint,
    lastModelCheckAt: now.toISOString(),
    lastResearchAt: now.toISOString(),
  };
  let receivedContext;
  const result = await runAutonomousEntityCycle(setEntityStatus(seeded, 'running'), ports({
    proposeHypotheses: async (context) => {
      receivedContext = context;
      return [{
        statement: 'Persistent memory retrieval can improve continuity in autonomous AI agents.',
        rationale: 'A saved source lead explicitly discusses memory retrieval.',
        supportingMemoryIds: ['memory-a'], contradictingMemoryIds: [], confidence: 0.6,
      }];
    },
  }));
  assert.equal(result.goal?.action, 'reflect-memory');
  assert.ok(receivedContext.recentMemories.some((item) => item.id === 'memory-a'));
  assert.ok(receivedContext.evidenceMemories?.some((item) => item.id === 'memory-a'));
  assert.equal(result.state.hypotheses?.length, 1);
  assert.equal(result.state.hypotheses?.[0].status, 'needs-corroboration');
  assert.equal(result.state.learningRecords?.at(-1).acceptedHypothesisCount, 1);
});



test('a rejected evidence-role reversal does not count as an accepted learning update', async () => {
  const now = new Date('2026-11-28T18:00:00.000Z');
  const statement = 'Persistent memory retrieval can improve continuity in autonomous AI agents.';
  const priorHypothesis = {
    id: 'hypothesis-existing',
    statement,
    rationale: 'Earlier provisional classification from an unverified research lead.',
    supportingMemoryIds: ['memory-a'],
    contradictingMemoryIds: [],
    confidence: 0.4,
    status: 'needs-corroboration',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  const thirdMemory = {
    ...evidenceMemories[1],
    id: 'memory-c',
    title: 'Agent planning study',
    content: 'A third unverified study about planning in autonomous AI agents.',
    source: 'Research source C',
    sourceUrl: 'https://example.com/c',
    recordedAt: '2026-11-28T18:02:00.000Z',
  };
  const fingerprint = JSON.stringify(observations.map((item) => [
    item.source, item.title, item.content,
  ]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const seeded = {
    ...createInitialEntityState(),
    memories: [...evidenceMemories, thirdMemory],
    hypotheses: [priorHypothesis],
    lastAuditFingerprint: fingerprint,
    lastModelCheckAt: now.toISOString(),
    lastResearchAt: now.toISOString(),
  };
  const result = await runAutonomousEntityCycle(setEntityStatus(seeded, 'running'), ports({
    proposeHypotheses: async () => [{
      statement,
      rationale: 'The model attempts to reverse the earlier memory classification.',
      supportingMemoryIds: ['memory-b'],
      contradictingMemoryIds: ['memory-a'],
      confidence: 0.6,
    }],
  }));
  assert.equal(result.goal?.action, 'reflect-memory');
  assert.deepEqual(result.state.hypotheses?.[0].supportingMemoryIds, ['memory-a']);
  assert.deepEqual(result.state.hypotheses?.[0].contradictingMemoryIds, []);
  assert.equal(result.state.learningRecords?.at(-1).acceptedHypothesisCount, 0);
});

test('operational learning records tool yield without treating it as scientific accuracy', async () => {
  const state = setEntityStatus(createInitialEntityState(), 'running');
  const result = await runAutonomousEntityCycle(state, ports({
    proposeGoals: async () => [{
      title: 'Research autonomous agent memory systems',
      rationale: 'Collect several source leads to support later evidence review.',
      action: 'search-public-web',
      query: 'persistent memory architectures for autonomous AI agents',
      priority: 2,
    }],
    execute: async () => ({
      summary: 'Collected three unverified source leads.',
      memories: [
        { kind: 'research', title: 'Agent memory paper A', content: 'Excerpt A', source: 'Search A', sourceUrl: 'https://example.org/a', confidence: 0.3, verification: 'unverified-source' },
        { kind: 'research', title: 'Agent memory paper B', content: 'Excerpt B', source: 'Search B', sourceUrl: 'https://example.net/b', confidence: 0.3, verification: 'unverified-source' },
        { kind: 'research', title: 'Agent memory paper C', content: 'Excerpt C', source: 'Search C', sourceUrl: 'https://example.org/c', confidence: 0.3, verification: 'unverified-source' },
      ],
    }),
  }));
  const record = result.state.learningRecords?.at(-1);
  assert.equal(record?.action, 'search-public-web');
  assert.equal(record?.outcome, 'useful-progress');
  assert.equal(record?.evidenceCount, 3);
  assert.equal(record?.newMemoryCount, 3);
  assert.equal(record?.independentSourceCount, 2);
  assert.equal(record?.acceptedHypothesisCount, 0);
  assert.ok((record?.operationalYield ?? 0) > 0.5);
  assert.match(record?.note ?? '', /source truth was not evaluated/);
});

test('blocked goals create explicit zero-yield learning records', async () => {
  const result = await runAutonomousEntityCycle(setEntityStatus(createInitialEntityState(), 'running'), ports({
    proposeGoals: async () => [{
      title: 'Research safe autonomous agent planning',
      rationale: 'Collect an AI safety source lead.',
      action: 'search-public-web',
      query: 'safe planning methods for autonomous AI agents',
      priority: 2,
    }],
    execute: async () => { throw new Error('public search node unavailable'); },
  }));
  const record = result.state.learningRecords?.at(-1);
  assert.equal(record?.outcome, 'blocked');
  assert.equal(record?.operationalYield, 0);
  assert.match(record?.note ?? '', /blocked/);
});

test('action learning profiles affect tie-breaking but do not override objective priority', () => {
  const now = '2026-11-28T18:00:00.000Z';
  const searchGoal = {
    id: 'goal-search', title: 'Research AI agents', rationale: 'Collect public evidence.',
    action: 'search-public-web', priority: 2, query: 'autonomous AI agent memory research',
    status: 'queued', origin: 'local-model', createdAt: now, updatedAt: now,
    completedAt: null, outcome: null,
  };
  const auditGoal = {
    id: 'goal-audit', title: 'Audit platform', rationale: 'Check capabilities.',
    action: 'audit-platform', priority: 2, status: 'queued', origin: 'fallback-policy',
    createdAt: now, updatedAt: now, completedAt: null, outcome: null,
  };
  const blockedHistory = Array.from({ length: 4 }, (_, index) => ({
    id: 'learning-' + index, goalId: 'goal-search', action: 'search-public-web',
    outcome: 'blocked', operationalYield: 0, evidenceCount: 0, newMemoryCount: 0,
    independentSourceCount: 0, acceptedHypothesisCount: 0, evidenceMemoryIds: [],
    note: 'Search unavailable.', recordedAt: now,
  }));
  assert.ok(scoreEntityGoalForLearning(auditGoal, blockedHistory) > scoreEntityGoalForLearning(searchGoal, blockedHistory));
  const lowerPriority = { ...searchGoal, priority: 1, action: 'reflect-memory' };
  assert.ok(scoreEntityGoalForLearning(auditGoal, blockedHistory) > scoreEntityGoalForLearning(lowerPriority, blockedHistory));
  const profile = summarizeEntityLearning(blockedHistory).find((item) => item.action === 'search-public-web');
  assert.equal(profile?.sampleCount, 4);
  assert.equal(profile?.blockedRate, 1);
});

test('queued objectives are executed before another expensive model proposal call', async () => {
  let proposalCalls = 0;
  const state = setEntityStatus(createInitialEntityState(), 'running');
  const p = ports({
    proposeGoals: async () => {
      proposalCalls += 1;
      return [
        { title: 'Audit read-only platform state', rationale: 'Check current platform capabilities.', action: 'audit-platform', priority: 3 },
        { title: 'Check local model availability', rationale: 'Check the browser and local runtime state.', action: 'check-local-model', priority: 3 },
      ];
    },
  });
  const first = await runAutonomousEntityCycle(state, p);
  assert.equal(first.outcome, 'executed');
  assert.equal(proposalCalls, 1);
  assert.equal(first.state.goals.filter((goal) => goal.status === 'queued').length, 1);
  const second = await runAutonomousEntityCycle(first.state, p);
  assert.equal(second.outcome, 'executed');
  assert.equal(proposalCalls, 1);
  assert.equal(second.state.goals.filter((goal) => goal.status === 'queued').length, 0);
});

test("Entity Core assigns a distinct persisted run ID to each task execution attempt, not to the browser tab", () => {
  let sequence = 0;
  const makeId = (prefix) => prefix + "-receipt-" + (++sequence);
  const created = createEntityTaskRecord(createInitialEntityState(), {
    query: "Research public information about programming language memory safety.",
    conversationId: "conversation-run-receipts",
    executionSessionId: "shared-browser-tab-session",
    domain: "general",
    capabilityId: "general.public-web-research",
  }, new Date("2026-12-06T10:00:00.000Z"), makeId);
  assert.equal(created.task.executionRunId, undefined);
  const firstRun = transitionEntityTaskRecord(
    created.state, created.task.taskId, "running", {},
    new Date("2026-12-06T10:01:00.000Z"), makeId,
  );
  const firstRunId = firstRun.tasks[0].executionRunId;
  assert.ok(firstRunId);
  assert.notEqual(firstRunId, "shared-browser-tab-session");
  assert.equal(firstRun.taskTrace.at(-1).executionRunId, firstRunId);
  const yielded = transitionEntityTaskRecord(
    firstRun, created.task.taskId, "waiting-for-input",
    { summary: "Waiting for additional user input." },
    new Date("2026-12-06T10:02:00.000Z"), makeId,
  );
  assert.equal(yielded.tasks[0].executionRunId, firstRunId);
  assert.equal(yielded.taskTrace.at(-1).executionRunId, firstRunId);
  const resumed = transitionEntityTaskRecord(
    yielded, created.task.taskId, "running",
    { summary: "Resumed after new user input." },
    new Date("2026-12-06T10:03:00.000Z"), makeId,
  );
  const secondRunId = resumed.tasks[0].executionRunId;
  assert.ok(secondRunId);
  assert.notEqual(secondRunId, firstRunId);
  assert.equal(resumed.taskTrace.at(-1).executionRunId, secondRunId);
  const completed = transitionEntityTaskRecord(
    resumed, created.task.taskId, "completed",
    { summary: "Completed final result." },
    new Date("2026-12-06T10:04:00.000Z"), makeId,
  );
  assert.equal(completed.tasks[0].executionRunId, secondRunId);
  assert.equal(completed.taskTrace.at(-1).executionRunId, secondRunId);
  assert.deepEqual(
    completed.taskTrace.filter((event) => event.eventType === "status_changed").map((event) => event.executionRunId),
    [firstRunId, firstRunId, secondRunId, secondRunId],
  );
});

test("accepted Finance handoffs become linked delegated tasks without claiming specialist execution", () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    query: "Summarize the latest RBI policy-rate announcement",
    domain: "finance-news",
    capabilityId: "finance-news.commander-handoff",
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, "running");
  const awaiting = transitionEntityTaskRecord(running, created.task.taskId, "waiting-for-approval", {
    summary: "Sent to Commander for human review.",
  });
  const delegated = transitionEntityTaskRecord(awaiting, created.task.taskId, "delegated", {
    summary: "Commander accepted as a Finance & News mission. Specialists have not started.",
    coordinationMessageId: "coord-message-1",
    linkedMissionId: "finance-mission-1",
  });
  const task = delegated.tasks.find((item) => item.taskId === created.task.taskId);
  assert.equal(task.status, "delegated");
  assert.equal(task.coordinationMessageId, "coord-message-1");
  assert.equal(task.linkedMissionId, "finance-mission-1");
  assert.equal(task.completedAt, null);
  assert.deepEqual(delegated.taskTrace.map((event) => event.status), ["created", "running", "waiting-for-approval", "delegated"]);
  assert.throws(() => transitionEntityTaskRecord(delegated, created.task.taskId, "created"), /Invalid Entity Core task transition/);
});

test("Entity Core task ledger accepts connector and local activity capability identities", () => {
  const cases = [
    ["Show my recent local task activity", "general.local-evidence-memory"],
    ["Review the selected GitHub repository source files", "general.github-readonly"],
    ["Inspect the selected Render service logs", "general.render-readonly"],
    ["Compare the selected GitHub repository and Render service status", "general.connected-app-review"],
  ];
  for (const [query, capabilityId] of cases) {
    const created = createEntityTaskRecord(createInitialEntityState(), {
      query, domain: "general", capabilityId,
    });
    assert.equal(created.task.capabilityId, capabilityId);
  }
});

test("Entity Core stores a versioned plan with the selected task capability", () => {
  const executionPlan = {
    version: 1,
    route: "connected-app-readonly",
    capabilityId: "general.github-readonly",
    approvalGate: "user-action",
    createdAt: "2026-12-04T12:00:00.000Z",
    steps: [{
      stepId: "read-selected-resource",
      instruction: "Read the explicitly selected GitHub repository.",
      expectedOutcome: "Bounded repository evidence and source links.",
    }],
  };
  const created = createEntityTaskRecord(createInitialEntityState(), {
    query: "Inspect the selected GitHub repository finance source code",
    domain: "general",
    capabilityId: "general.github-readonly",
    executionPlan,
  }, new Date(executionPlan.createdAt));
  assert.deepEqual(created.task.executionPlan, executionPlan);
  assert.deepEqual(created.state.tasks[0].executionPlan, executionPlan);
  assert.throws(() => createEntityTaskRecord(createInitialEntityState(), {
    query: "Inspect the selected GitHub repository",
    domain: "general",
    capabilityId: "general.github-readonly",
    executionPlan: { ...executionPlan, capabilityId: "general.render-readonly" },
  }), /execution plan is invalid/);
});

test("Explicit skill routing can keep a finance-related repository inspection in the general domain", () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    query: "Inspect the selected GitHub repository finance module",
    domain: "general",
    capabilityId: "general.github-readonly",
  });
  assert.equal(created.task.domain, "general");
  assert.equal(created.task.capabilityId, "general.github-readonly");
  assert.throws(() => createEntityTaskRecord(createInitialEntityState(), {
    query: "Explain photosynthesis",
    domain: "general",
    capabilityId: "finance-news.commander-handoff",
  }), /execution domain/);
});

test("Entity Core task ledger accepts local coding assistance capability", () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    query: "Write a Python function that validates an email address",
    domain: "general",
    capabilityId: "general.coding-assistance",
  });
  assert.equal(created.task.domain, "general");
  assert.equal(created.task.capabilityId, "general.coding-assistance");
});

test("linked Finance mission progress is mirrored without completing the Entity Core handoff", () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    query: "Research the latest central-bank policy decision",
    domain: "finance-news",
    capabilityId: "finance-news.commander-handoff",
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, "running");
  const waiting = transitionEntityTaskRecord(running, created.task.taskId, "waiting-for-approval");
  const delegated = transitionEntityTaskRecord(waiting, created.task.taskId, "delegated", {
    linkedMissionId: "finance-mission-1",
    coordinationMessageId: "coord-message-1",
  });
  const progress = {
    missionStatus: "in_progress",
    totalTasks: 3,
    completedTasks: 1,
    failedTasks: 0,
    activeTasks: 2,
    latestSummary: "Data Scout captured three official source leads.",
    updatedAt: "2026-12-04T12:05:00.000Z",
  };
  const updated = updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", progress);
  const task = updated.tasks.find((item) => item.taskId === created.task.taskId);
  assert.equal(task.status, "delegated");
  assert.equal(task.completedAt, null);
  assert.deepEqual(task.linkedMissionProgress, progress);
  assert.equal(updated.taskTrace.at(-1).eventType, "mission_progress");
  assert.equal(updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", progress), updated);
  assert.throws(() => updateEntityTaskMissionProgress(updated, created.task.taskId, "different-mission", progress), /matching delegated Entity Core task/);
  const failureDiagnostics = {
    missionId: "finance-mission-1",
    sourceRuntime: "browser-agent-os",
    targetTaskIds: ["browser-task-failed", "browser-task-risk-rejected", "browser-task-active"],
    failedTaskCount: 1,
    riskRejectedDeliverableCount: 1,
    itemCount: 2,
    truncated: false,
    items: [
      {
        taskId: "browser-task-failed",
        agentId: "data-scout",
        taskType: "finance_research",
        status: "failed",
        verificationStatus: "pending",
        kind: "terminal_task_failure",
      },
      {
        taskId: "browser-task-risk-rejected",
        agentId: "quant-strategist",
        taskType: "finance_calculation",
        status: "completed",
        verificationStatus: "failed",
        kind: "risk_rejected_deliverable",
      },
    ],
  };
  const withFailureDiagnostics = updateEntityTaskMissionProgress(
    delegated, created.task.taskId, "finance-mission-1", {
      ...progress, failedTasks: 1, activeTasks: 1, failureDiagnostics,
    },
  );
  assert.deepEqual(withFailureDiagnostics.tasks[0].linkedMissionProgress.failureDiagnostics, failureDiagnostics);
  assert.match(withFailureDiagnostics.taskTrace.at(-1).summary, /1 terminal failures/);
  assert.match(withFailureDiagnostics.taskTrace.at(-1).summary, /1 Risk-rejected deliverables/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...progress, failedTasks: 1, activeTasks: 1,
    failureDiagnostics: { ...failureDiagnostics, missionId: "other-mission" },
  }), /must match the linked target runtime and mission/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...progress, failedTasks: 1, activeTasks: 1,
    failureDiagnostics: { ...failureDiagnostics, itemCount: 1 },
  }), /counts must match progress/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...progress, failedTasks: 1, activeTasks: 1,
    failureDiagnostics: {
      ...failureDiagnostics,
      items: [{ ...failureDiagnostics.items[0], taskId: "not-in-target-mission" }, failureDiagnostics.items[1]],
    },
  }), /outside the linked target mission/);

  assert.throws(() => updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", {
    ...progress, completedTasks: 4,
  }), /cannot exceed the total number/);
  const receiptSummary = {
    version: 1,
    targetRuntime: "browser-agent-os",
    sourceTaskId: created.task.taskId,
    coordinationMessageId: "coord-message-1",
    missionId: "finance-mission-1",
    targetTaskIds: ["browser-task-1"],
    targetTaskCount: 1,
    correlatedTaskCount: 1,
    taskCoverage: "complete",
    receiptCoverage: "complete",
    receiptCount: 1,
    receipts: [{
      targetTaskId: "browser-task-1",
      receiptId: "receipt_run-1",
      runId: "run-1",
      agentId: "data-scout",
      taskType: "finance_research",
      outcome: "completed",
      verificationStatus: "passed",
      reviewerAgentId: "risk-auditor",
      verificationRefId: "verification-1",
      verificationAtUtc: "2026-12-04T12:05:00.000Z",
      endedAtUtc: "2026-12-04T12:04:00.000Z",
      recordedAtUtc: "2026-12-04T12:05:00.000Z",
      resultHash: "sha256:" + "a".repeat(64),
      resultArtifactId: "artifact-1",
    }],
    riskVetoes: [],
    riskVetoCoverage: "complete",
    projectedAt: "2026-12-04T12:05:00.000Z",
  };
  const withReceipts = updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", {
    ...progress,
    totalTasks: 1,
    completedTasks: 1,
    failedTasks: 0,
    activeTasks: 0,
    receiptSummary,
  });
  assert.deepEqual(withReceipts.tasks[0].linkedMissionProgress.receiptSummary, receiptSummary);
  assert.equal(withReceipts.tasks[0].status, "delegated",
    "Target execution receipts must not complete the source Entity Core task.");
  assert.throws(() => updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", {
    ...progress, receiptSummary: { ...receiptSummary, sourceTaskId: "other-source-task" },
  }), /match the originating task/);
  assert.throws(() => updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", {
    ...progress, receiptSummary: { ...receiptSummary, receipts: [{ ...receiptSummary.receipts[0], resultHash: "not-a-hash" }] },
  }), /result hash must be SHA-256/);
  assert.throws(() => updateEntityTaskMissionProgress(updated, created.task.taskId, "finance-mission-1", {
    ...progress, receiptSummary: { ...receiptSummary, receipts: [receiptSummary.receipts[0], receiptSummary.receipts[0]], receiptCount: 2 },
  }), /cannot repeat a receipt or run reference/);

  const closeoutAssessment = {
    ready: true,
    outcome: "completed",
    reasons: [],
    targetTaskCount: 1,
    correlatedTaskCount: 1,
    completedTargetTaskCount: 1,
    specialistTaskCount: 1,
    verifiedSpecialistTaskCount: 1,
    riskReviewTaskCount: 0,
    completedRiskReviewTaskCount: 0,
    terminalReceiptCount: 1,
    openCriticalVetoCount: 0,
  };
  const verifiedSummary = { ...receiptSummary, closeoutAssessment };
  const terminalReceipt = {
    version: 1,
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: created.task.taskId },
    sourceMessageRef: { runtime: "entity-core", kind: "message", id: "coord-message-1" },
    targetMissionRef: { runtime: "browser-agent-os", kind: "mission", id: "finance-mission-1" },
    outcome: "completed",
    targetTaskCount: 1,
    verifiedSpecialistTaskCount: 1,
    riskReviewTaskCount: 0,
    targetExecutionReceiptRefs: [{
      targetTaskRef: { runtime: "browser-agent-os", kind: "task", id: "browser-task-1" },
      receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_run-1" },
      runRef: { runtime: "browser-agent-os", kind: "run", id: "run-1" },
      agentId: "data-scout",
      taskType: "finance_research",
      outcome: "completed",
      verificationStatus: "passed",
      reviewerAgentId: "risk-auditor",
      verificationRef: { runtime: "browser-agent-os", kind: "verification", id: "verification-1" },
      verificationAtUtc: "2026-12-04T12:05:00.000Z",
      resultHash: "sha256:" + "a".repeat(64),
      resultArtifactId: "artifact-1",
    }],
    receiptId: "mission_execution_" + "c".repeat(32),
    resultHash: "sha256:" + "d".repeat(64),
    receiptCount: 1,
    openCriticalVetoCount: 0,
    recordedAtUtc: "2026-12-04T12:06:00.000Z",
  };
  const completedProgress = {
    ...progress,
    missionStatus: "completed",
    totalTasks: 1,
    completedTasks: 1,
    failedTasks: 0,
    activeTasks: 0,
    receiptSummary: verifiedSummary,
    terminalReceipt,
  };
  const withTerminalReceipt = updateEntityTaskMissionProgress(
    delegated, created.task.taskId, "finance-mission-1", completedProgress,
  );
  assert.equal(withTerminalReceipt.tasks[0].status, "delegated",
    "Persisting a source terminal receipt and closing the task are separate auditable transitions.");
  assert.equal(withTerminalReceipt.tasks[0].linkedMissionProgress.terminalReceipt.receiptId, terminalReceipt.receiptId);
  const closed = transitionEntityTaskRecord(withTerminalReceipt, created.task.taskId, "completed", {
    summary: "Finance mission completed with independently verified deliverables.",
    coordinationMessageId: "coord-message-1",
    linkedMissionId: "finance-mission-1",
  });
  assert.equal(closed.tasks[0].status, "completed");
  assert.equal(closed.tasks[0].linkedMissionProgress.terminalReceipt.resultHash, terminalReceipt.resultHash);

  const nodeReceiptSummary = { ...verifiedSummary, targetRuntime: "node-agent-os" };
  const nodeTerminalReceipt = {
    ...terminalReceipt,
    targetMissionRef: { runtime: "node-agent-os", kind: "mission", id: "finance-mission-1" },
    targetExecutionReceiptRefs: terminalReceipt.targetExecutionReceiptRefs.map((ref) => ({
      ...ref,
      targetTaskRef: { ...ref.targetTaskRef, runtime: "node-agent-os" },
      receiptRef: { ...ref.receiptRef, runtime: "node-agent-os" },
      runRef: { ...ref.runRef, runtime: "node-agent-os" },
      verificationRef: { ...ref.verificationRef, runtime: "node-agent-os" },
    })),
  };
  const withNodeTerminalReceipt = updateEntityTaskMissionProgress(
    delegated, created.task.taskId, "finance-mission-1", {
      ...completedProgress,
      receiptSummary: nodeReceiptSummary,
      terminalReceipt: nodeTerminalReceipt,
    },
  );
  assert.equal(withNodeTerminalReceipt.tasks[0].linkedMissionProgress.receiptSummary.targetRuntime, "node-agent-os");
  assert.equal(withNodeTerminalReceipt.tasks[0].linkedMissionProgress.terminalReceipt.targetMissionRef.runtime, "node-agent-os");
  assert.equal(withNodeTerminalReceipt.tasks[0].linkedMissionProgress.terminalReceipt.targetExecutionReceiptRefs[0].runRef.runtime, "node-agent-os");
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: nodeReceiptSummary,
    terminalReceipt: {
      ...nodeTerminalReceipt,
      targetExecutionReceiptRefs: terminalReceipt.targetExecutionReceiptRefs,
    },
  }), /every latest correlated and independently verified execution receipt/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: nodeReceiptSummary,
    terminalReceipt: {
      ...nodeTerminalReceipt,
      targetExecutionReceiptRefs: terminalReceipt.targetExecutionReceiptRefs,
    },
  }), /every latest correlated and independently verified execution receipt/);

  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: { ...verifiedSummary, riskVetoCoverage: "partial" },
  }), /ready mission closeout assessment must match every latest receipt/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: {
      ...verifiedSummary,
      receipts: [{ ...verifiedSummary.receipts[0], resultHash: null }],
    },
  }), /ready mission closeout assessment must match every latest receipt/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: {
      ...verifiedSummary,
      riskVetoes: [{
        vetoId: "veto-forged-author",
        taskId: null,
        issuedByAgentId: "commander",
        critical: true,
        status: "open",
      }],
    },
  }), /must be issued by the Risk Auditor/);
  assert.throws(() => updateEntityTaskMissionProgress(delegated, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    receiptSummary: { ...verifiedSummary, closeoutAssessment: { ...closeoutAssessment, ready: false, outcome: "not_ready" } },
  }), /before complete Risk-verified closeout/);
  assert.throws(() => updateEntityTaskMissionProgress(withTerminalReceipt, created.task.taskId, "finance-mission-1", {
    ...completedProgress,
    terminalReceipt: { ...terminalReceipt, resultHash: "sha256:" + "e".repeat(64) },
  }), /persisted Entity Core terminal mission receipt is immutable/);
});

test("Entity Core memory retrieval ranks relevant local records and preserves verification provenance", () => {
  const initial = createInitialEntityState();
  const remembered = appendEntityResearchMemories(initial, [
    {
      title: "RBI monetary policy decision",
      content: "The policy-rate announcement discusses inflation, liquidity and the central-bank outlook.",
      source: "RBI public-source search",
      sourceUrl: "https://www.rbi.org.in/",
    },
    {
      title: "Semiconductor supply chain",
      content: "AI chip supply and advanced packaging capacity are discussed.",
      source: "Public research",
      sourceUrl: "https://www.sec.gov/",
    },
  ], "2026-12-04T10:00:00.000Z");
  const results = retrieveEntityRelevantMemories(
    remembered,
    "Summarize RBI policy and inflation",
    5,
    new Date("2026-12-04T12:00:00.000Z"),
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].memory.title, "RBI monetary policy decision");
  assert.equal(results[0].memory.verification, "unverified-source");
  assert.ok(results[0].matchedTerms.includes("inflation"));
  assert.equal(retrieveEntityRelevantMemories(remembered, "marine biology fossils", 5).length, 0);
  assert.ok(retrieveEntityRelevantMemories(remembered, "RBI policy", 50).length <= 12);
});


test('Entity Core persists the universal orchestration task and trace IDs without creating a second identity', () => {
  const initial = createInitialEntityState();
  const plan = {
    version: 1,
    route: 'finance-news-direct-research',
    capabilityId: 'finance-news.direct-research',
    approvalGate: 'user-action',
    createdAt: '2026-12-05T12:00:00.000Z',
    selectedAgentIds: ['commander', 'data-scout', 'quant-strategist', 'risk-auditor'],
    steps: [
      {
        stepId: 'collect-sources',
        instruction: 'Collect current public sources.',
        expectedOutcome: 'Timestamped source leads.',
        agentId: 'data-scout',
        executorId: 'data-scout',
        dependsOn: [],
      },
      {
        stepId: 'calculate-scenarios',
        instruction: 'Calculate source-backed scenarios.',
        expectedOutcome: 'Reproducible calculations.',
        agentId: 'quant-strategist',
        executorId: 'quant-strategist',
        dependsOn: ['collect-sources'],
      },
      {
        stepId: 'audit-evidence',
        instruction: 'Audit sources and assumptions.',
        expectedOutcome: 'Independent evidence review.',
        agentId: 'risk-auditor',
        executorId: 'risk-auditor',
        dependsOn: ['calculate-scenarios'],
      },
    ],
  };
  const created = createEntityTaskRecord(initial, {
    taskId: 'entity-task-shared-1',
    traceId: 'entity-trace-shared-1',
    query: 'Research the latest RBI policy decision',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
    executionPlan: plan,
  }, new Date('2026-12-05T12:00:00.000Z'), ports().makeId);
  assert.equal(created.task.taskId, 'entity-task-shared-1');
  assert.equal(created.task.traceId, 'entity-trace-shared-1');
  assert.deepEqual(created.task.executionPlan.selectedAgentIds, plan.selectedAgentIds);
  assert.equal(created.task.executionPlan.steps[1].agentId, 'quant-strategist');
  assert.deepEqual(created.task.executionPlan.steps[1].dependsOn, ['collect-sources']);
  assert.equal(created.state.taskTrace.at(-1).taskId, 'entity-task-shared-1');
  assert.equal(created.state.taskTrace.at(-1).traceId, 'entity-trace-shared-1');
  assert.throws(() => createEntityTaskRecord(created.state, {
    taskId: 'entity-task-shared-1',
    traceId: 'another-trace',
    query: 'Research the latest RBI policy decision',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
  }), /task ID already exists/);
  assert.throws(() => createEntityTaskRecord(initial, {
    query: 'Research the latest RBI policy decision',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
    executionPlan: { ...plan, selectedAgentIds: ['commander', 'intruder'] },
  }), /invalid agent assignments/);
});


test('universal orchestration events persist against the originating Entity Core task and trace', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'task-with-events',
    traceId: 'trace-with-events',
    query: 'Research a technology topic',
    domain: 'general',
    capabilityId: 'general.public-web-research',
  });
  const saved = appendEntityTaskExecutionEvents(created.state, 'task-with-events', [
    {
      eventId: 'event-start', taskId: 'task-with-events', traceId: 'trace-with-events',
      sequence: 1, type: 'task_started', occurredAt: '2026-12-05T12:00:00.000Z',
      summary: 'Core started execution.', agentId: 'commander', stepId: null, toolId: null,
    },
    {
      eventId: 'event-step', taskId: 'task-with-events', traceId: 'trace-with-events',
      sequence: 2, type: 'step_completed', occurredAt: '2026-12-05T12:00:01.000Z',
      summary: 'Data Scout collected public evidence.', agentId: 'data-scout',
      stepId: 'collect-evidence', toolId: 'public-search',
      evidenceRefs: ['memory-1', 'memory-2'],
    },
  ]);
  assert.equal(saved.taskTrace.at(-2).eventType, 'execution_event');
  assert.equal(saved.taskTrace.at(-2).status, 'running');
  assert.equal(saved.taskTrace.at(-1).agentId, 'data-scout');
  assert.equal(saved.taskTrace.at(-1).stepId, 'collect-evidence');
  assert.deepEqual(saved.taskTrace.at(-1).evidenceMemoryIds, ['memory-1', 'memory-2']);
  assert.equal(saved.taskTrace.at(-1).orchestrationEventType, 'step_completed');
  assert.equal(appendEntityTaskExecutionEvents(saved, 'task-with-events', [
    {
      eventId: 'event-step', taskId: 'task-with-events', traceId: 'trace-with-events',
      sequence: 2, type: 'step_completed', occurredAt: '2026-12-05T12:00:01.000Z',
      summary: 'Duplicate must be ignored.',
    },
  ]).taskTrace.length, saved.taskTrace.length);
  const unchanged = appendEntityTaskExecutionEvents(saved, 'task-with-events', [
    {
      eventId: 'bad-owner-event', taskId: 'other-task', traceId: 'trace-with-events',
      sequence: 3, type: 'step_completed', occurredAt: '2026-12-05T12:00:02.000Z',
      summary: 'Wrong task reference.',
    },
  ]);
  assert.equal(unchanged.taskTrace.length, saved.taskTrace.length, "events from a different task must be ignored");
});


test('task session ownership prevents another active tab from being marked interrupted', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'tab-owned-task',
    traceId: 'tab-owned-trace',
    conversationId: 'tab-owned-conversation',
    executionSessionId: 'tab-a',
    query: 'Research a public technical topic',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: {
      version: 1, route: 'public-web-research', capabilityId: 'general.public-web-research',
      approvalGate: 'user-action', createdAt: '2026-12-05T12:00:00.000Z',
      steps: [{ stepId: 'search', instruction: 'Search public sources.', expectedOutcome: 'Timestamped source leads.' }],
    },
  }, new Date('2026-12-05T12:00:00.000Z'));
  const running = transitionEntityTaskRecord(
    created.state, created.task.taskId, 'running', {}, new Date('2026-12-05T12:00:00.000Z'),
  );
  const periodicForeignTab = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:00:30.000Z'), undefined, 'tab-b', false,
  );
  assert.equal(periodicForeignTab.tasks[0].status, 'running',
    'the periodic watcher respects a fresh heartbeat from a different active tab');
  const periodicSameTab = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:00:30.000Z'), undefined, 'tab-a', false,
  );
  assert.equal(periodicSameTab.tasks[0].status, 'running',
    'periodic checks do not interrupt a fresh lease owned by this tab');
  const restartedProcess = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:00:30.000Z'), undefined, 'tab-b', true,
  );
  assert.equal(restartedProcess.tasks[0].status, 'interrupted',
    'startup recovery under the exclusive profile lock interrupts a fresh task owned by the previous process session');
  const sameDocumentRemount = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:00:30.000Z'), undefined, 'tab-a', true,
  );
  assert.equal(sameDocumentRemount.tasks[0].status, 'running',
    'a React remount in the current browser document must not interrupt work it still owns');
  const reloadedDocument = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:00:30.000Z'), undefined, 'document-b', true,
  );
  assert.equal(reloadedDocument.tasks[0].status, 'interrupted',
    'a new browser document gets a different execution identity and interrupts prior-document work');
  const staleForeignTab = interruptUnfinishedEntityTasks(
    running, new Date('2026-12-05T12:06:00.000Z'), undefined, 'tab-b', false,
  );
  assert.equal(staleForeignTab.tasks[0].status, 'interrupted',
    'a lease that stops heartbeating becomes recoverable during periodic checks');

  const heartbeat = heartbeatEntityTaskExecution(
    running, created.task.taskId, 'tab-a', new Date('2026-12-05T12:00:45.000Z'),
  );
  assert.equal(heartbeat.tasks[0].executionHeartbeatAt, '2026-12-05T12:00:45.000Z');
  const rejectedHeartbeat = heartbeatEntityTaskExecution(
    running, created.task.taskId, 'tab-b', new Date('2026-12-05T12:00:45.000Z'),
  );
  assert.equal(rejectedHeartbeat, running, 'a non-owning tab cannot refresh another session lease');

  const waitingForInput = transitionEntityTaskRecord(running, created.task.taskId, 'waiting-for-input');
  const resumedByOtherTab = transitionEntityTaskRecord(waitingForInput, created.task.taskId, 'running');
  const claimedByTabB = heartbeatEntityTaskExecution(
    resumedByOtherTab, created.task.taskId, 'tab-b', new Date('2026-12-05T12:01:00.000Z'), true,
  );
  assert.equal(claimedByTabB.tasks[0].executionSessionId, 'tab-b',
    'an explicit user clarification may transfer a waiting task to the tab that received it');
});

test('interrupted task recovery preserves task identity, plan, evidence and chronological trace', () => {
  const initial = createInitialEntityState();
  const plan = {
    version: 1,
    route: 'public-web-research',
    capabilityId: 'general.public-web-research',
    approvalGate: 'user-action',
    createdAt: '2026-12-05T12:00:00.000Z',
    selectedAgentIds: ['commander', 'data-scout'],
    steps: [{
      stepId: 'collect-sources',
      instruction: 'Collect public source evidence.',
      expectedOutcome: 'Timestamped source leads.',
      agentId: 'data-scout',
      executorId: 'public-search',
      dependsOn: [],
    }],
  };
  const created = createEntityTaskRecord(initial, {
    taskId: 'recoverable-task-1',
    traceId: 'recoverable-trace-1',
    conversationId: 'conversation-owned-1',
    executionSessionId: 'tab-before-recovery',
    query: 'Research a public technology topic',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: plan,
  }, new Date('2026-12-05T12:00:00.000Z'), ports().makeId);
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const interrupted = transitionEntityTaskRecord(running, created.task.taskId, 'interrupted', {
    summary: 'Browser session stopped after the source retrieval checkpoint.',
    evidenceMemoryIds: ['saved-evidence-1', 'saved-evidence-2'],
  }, new Date('2026-12-05T12:01:00.000Z'));
  assert.throws(() => transitionEntityTaskRecord(
    interrupted, created.task.taskId, 'running', { resume: true },
  ), /Invalid Entity Core task transition/,
  'The generic transition function must not expose an interrupted-task resume bypass.');
  const resumed = resumeInterruptedEntityTask(
    interrupted,
    created.task.taskId,
    'conversation-owned-1',
    new Date('2026-12-05T12:02:00.000Z'),
    ports().makeId,
    'tab-after-recovery',
  );
  const recovered = resumed.tasks.find((task) => task.taskId === created.task.taskId);
  assert.equal(recovered.status, 'running');
  assert.equal(recovered.taskId, created.task.taskId);
  assert.equal(recovered.traceId, created.task.traceId);
  assert.equal(recovered.conversationId, 'conversation-owned-1');
  assert.equal(recovered.resumeAttempts, 1);
  assert.equal(recovered.lastResumedAt, '2026-12-05T12:02:00.000Z');
  assert.equal(recovered.executionSessionId, 'tab-after-recovery');
  assert.ok(recovered.executionRunId);
  assert.notEqual(recovered.executionRunId, interrupted.tasks.find((task) => task.taskId === created.task.taskId).executionRunId);
  assert.equal(resumed.taskTrace.at(-2).executionRunId, recovered.executionRunId);
  assert.equal(recovered.executionHeartbeatAt, '2026-12-05T12:02:00.000Z');
  assert.equal(recovered.completedAt, null);
  assert.deepEqual(recovered.evidenceMemoryIds, ['saved-evidence-1', 'saved-evidence-2']);
  assert.deepEqual(recovered.executionPlan, plan);
  assert.equal(resumed.taskTrace.at(-1).eventType, 'execution_event');
  assert.equal(resumed.taskTrace.at(-1).orchestrationEventType, 'task_resumed');
  assert.equal(resumed.taskTrace.at(-1).taskId, created.task.taskId);
  assert.equal(resumed.taskTrace.at(-1).traceId, created.task.traceId);
  assert.equal(resumed.taskTrace.at(-1).agentId, 'commander');
  assert.equal(resumed.taskTrace.at(-3).status, 'interrupted');
  assert.equal(resumed.taskTrace.at(-2).status, 'running');
  assert.equal(resumed.taskTrace.at(-1).orchestrationEventType, 'task_resumed');
  assert.throws(() => resumeInterruptedEntityTask(
    resumed,
    created.task.taskId,
    'conversation-owned-1',
  ), /Only interrupted tasks/);
});

test('interrupted task recovery rejects another conversation, non-interrupted state and invalid plans', () => {
  const initial = createInitialEntityState();
  const plan = {
    version: 1, route: 'conversation-assistance',
    capabilityId: 'general.conversation-assistance', approvalGate: 'local-model-opt-in',
    createdAt: '2026-12-05T12:00:00.000Z',
    steps: [{ stepId: 'answer', instruction: 'Answer.', expectedOutcome: 'Response.' }],
  };
  const created = createEntityTaskRecord(initial, {
    taskId: 'conversation-bound-task',
    traceId: 'conversation-bound-trace',
    conversationId: 'conversation-a',
    query: 'Explain the purpose of a semaphore',
    domain: 'general',
    capabilityId: 'general.conversation-assistance',
    executionPlan: plan,
  });
  const running = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  const interrupted = transitionEntityTaskRecord(running, created.task.taskId, 'interrupted');
  assert.throws(() => resumeInterruptedEntityTask(interrupted, created.task.taskId, 'conversation-b'), /originating conversation/);
  assert.throws(() => resumeInterruptedEntityTask(running, created.task.taskId, 'conversation-a'), /Only interrupted tasks/);

  const noPlan = createEntityTaskRecord(initial, {
    taskId: 'legacy-no-plan-task',
    traceId: 'legacy-no-plan-trace',
    conversationId: 'conversation-a',
    query: 'Explain a simple concept',
    domain: 'general',
    capabilityId: 'general.conversation-assistance',
  });
  const noPlanInterrupted = transitionEntityTaskRecord(
    transitionEntityTaskRecord(noPlan.state, noPlan.task.taskId, 'running'),
    noPlan.task.taskId,
    'interrupted',
  );
  assert.throws(() => resumeInterruptedEntityTask(noPlanInterrupted, noPlan.task.taskId, 'conversation-a'), /no validated execution plan/);
});

test('interrupted Commander handoffs cannot be automatically replayed because the send outcome may be uncertain', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'commander-handoff-task',
    traceId: 'commander-handoff-trace',
    conversationId: 'conversation-finance',
    query: 'Send this finance research to the Commander for review',
    domain: 'finance-news',
    capabilityId: 'finance-news.commander-handoff',
    executionPlan: {
      version: 1, route: 'finance-news-commander-handoff',
      capabilityId: 'finance-news.commander-handoff',
      approvalGate: 'commander-human-review',
      createdAt: '2026-12-05T12:00:00.000Z',
      steps: [{ stepId: 'handoff', instruction: 'Send a supervised handoff.', expectedOutcome: 'Commander inbox item.' }],
    },
  });
  const interrupted = transitionEntityTaskRecord(
    transitionEntityTaskRecord(created.state, created.task.taskId, 'running'),
    created.task.taskId,
    'interrupted',
  );
  assert.throws(() => resumeInterruptedEntityTask(interrupted, created.task.taskId, 'conversation-finance'), /may already have reached the Commander inbox/);
});

test('interrupted task recovery is bounded and requires a new task after three explicit retries', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'retry-bounded-task',
    traceId: 'retry-bounded-trace',
    conversationId: 'conversation-retry',
    query: 'Research a free public documentation topic',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: {
      version: 1, route: 'public-web-research', capabilityId: 'general.public-web-research',
      approvalGate: 'user-action', createdAt: '2026-12-05T12:00:00.000Z',
      steps: [{ stepId: 'search', instruction: 'Search public sources.', expectedOutcome: 'Source leads.' }],
    },
  });
  let state = transitionEntityTaskRecord(created.state, created.task.taskId, 'running');
  state = transitionEntityTaskRecord(state, created.task.taskId, 'interrupted');
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    state = resumeInterruptedEntityTask(state, created.task.taskId, 'conversation-retry');
    assert.equal(state.tasks[0].resumeAttempts, attempt);
    state = transitionEntityTaskRecord(state, created.task.taskId, 'interrupted');
  }
  assert.throws(() => resumeInterruptedEntityTask(state, created.task.taskId, 'conversation-retry'), /safe resume limit/);
});


test('completed empty public-search results survive checkpoint sanitization and remain reusable', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'empty-public-search-task',
    traceId: 'empty-public-search-trace',
    conversationId: 'empty-public-search-conversation',
    query: 'Research a public topic whose search returns no sources',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: {
      version: 1,
      route: 'public-web-research',
      capabilityId: 'general.public-web-research',
      approvalGate: 'user-action',
      steps: [{ stepId: 'search', instruction: 'Search public sources.', expectedOutcome: 'A completed source result.' }],
    },
  });
  const inputFingerprint = 'e1e2e3e4';
  const saved = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'completed',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'Public search completed and returned no eligible source leads.',
    evidenceMemoryIds: [],
    output: {
      sources: [],
      warning: 'No public search results were returned.',
      analysis: null,
      retrievedAt: '2026-12-09T00:00:00.000Z',
    },
  }, new Date('2026-12-09T00:00:01.000Z'));
  const checkpoint = getEntityTaskCapabilityCheckpoint(saved, created.task.taskId, 'public-search', inputFingerprint);
  assert.equal(checkpoint?.status, 'completed');
  assert.ok(Object.prototype.hasOwnProperty.call(checkpoint?.output ?? {}, 'sources'),
    'A completed empty result must remain distinguishable from a checkpoint without a result array.');
  assert.deepEqual(checkpoint?.output?.sources, [],
    'The explicit empty source array must survive the checkpoint sanitizer round trip.');
  assert.equal(checkpoint?.output?.retrievedAt, '2026-12-09T00:00:00.000Z',
    'The search-level retrieval timestamp must survive even when no source rows exist.');

  const invalidSaved = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'completed',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'A timezone-ambiguous retrieval timestamp is not accepted.',
    evidenceMemoryIds: [],
    output: { sources: [], retrievedAt: '2026-12-09T00:00:00' },
  }, new Date('2026-12-09T00:00:01.000Z'));
  const invalidCheckpoint = getEntityTaskCapabilityCheckpoint(
    invalidSaved, created.task.taskId, 'public-search', inputFingerprint,
  );
  assert.equal(invalidCheckpoint?.output?.retrievedAt, null,
    'A timezone-ambiguous search-level timestamp must not enter durable provenance.');
});

test('capability checkpoints are typed, bounded, idempotent and tied to one input fingerprint', () => {
  const initial = createInitialEntityState();
  const created = createEntityTaskRecord(initial, {
    taskId: 'checkpoint-task',
    traceId: 'checkpoint-trace',
    conversationId: 'checkpoint-conversation',
    query: 'Research a public technical topic with sources',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: {
      version: 1, route: 'public-web-research', capabilityId: 'general.public-web-research',
      approvalGate: 'user-action', createdAt: '2026-12-05T12:00:00.000Z',
      steps: [{ stepId: 'search', instruction: 'Search sources.', expectedOutcome: 'Saved public source leads.' }],
    },
  });
  const inputFingerprint = 'a1b2c3d4';
  let state = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'started',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'Public search started.',
    evidenceMemoryIds: [],
  }, new Date('2026-12-05T12:00:01.000Z'));
  state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'completed',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'Public sources saved.',
    evidenceMemoryIds: ['evidence-public-1'],
    output: {
      sources: [
        {
          title: 'Verified URL shape',
          url: 'https://example.org/research',
          snippet: 'A bounded source snippet.',
          publishedAt: '2026-12-01',
          retrievedAt: '2026-12-05T12:00:02.000Z',
          pageTitle: null,
          pagePublishedAt: null,
          pageRetrievedAt: null,
          pageExcerpt: null,
          pageStatus: 'search-snippet-only',
        },
        {
          title: 'Unsafe URL',
          url: 'javascript:alert(1)',
          snippet: 'Must not be stored.',
          publishedAt: null,
          retrievedAt: '2026-12-05T12:00:02.000Z',
          pageTitle: null,
          pagePublishedAt: null,
          pageRetrievedAt: null,
          pageExcerpt: null,
          pageStatus: 'search-snippet-only',
        },
      ],
      warning: null,
      analysis: null,
      evidenceMemoryIds: ['evidence-public-1', 'evidence-public-1'],
      dataScoutSynthesis: {
        status: 'completed',
        message: 'A source-linked local synthesis was saved.',
        summary: 'Two source records support the bounded summary.',
        summarySourceRefs: ['S1', 'S2'],
        findings: [{ claim: 'The exchange filing includes a quarterly disclosure.', sourceRefs: ['S1'] }],
        gaps: ['The supplied source does not establish audited status.'],
        reportText: 'Data Scout synthesis. [S1]',
        modelId: 'local-model-1',
        modelInvocation: {
          invocationId: 'model-invocation-checkpoint-1',
          outputHash: 'sha256:' + 'a'.repeat(64),
        },
        rawPrompt: 'must not be saved',
      },
      quantitativeReviewMaterial: {
        materialVersion: 1,
        generatedAt: '2026-12-05T12:00:00.000Z',
        resolution: {
          status: 'matched_reference_catalog',
          catalogStatus: 'reference_only_unverified',
          pricesIncluded: false,
          instrument: { symbol: 'AAPL', exchangeId: 'NASDAQ', currency: 'USD', assetClass: 'equity', metadataStatus: 'reference_only_unverified' },
        },
        research: { status: 'evidence_found', retrievedAt: '2026-12-05T12:00:00.000Z', publicationDatesVerified: false, resultCount: 1 },
        marketData: { status: 'not_requested', rawCandlesReturned: false, realTimeQuote: false, summary: null },
        fiveYearHistory: { status: 'not_connected' },
        fundamentals: { status: 'unavailable' },
        scenarios: { status: 'not_generated' },
        investmentPlan: { status: 'not_generated' },
        forecast: { generated: false, status: 'abstain', validationStatus: 'not_validated', horizons: [] },
        rawSourceExcerpt: 'must not be persisted',
        lastPrice: 123.45,
      },
      audit: {
        reviewedSourceCount: 2,
        acceptedSourceCount: 1,
        rejectedSourceCount: 1,
        sourceClaimsIndependentlyVerified: false,
        hiddenNote: 'unrecognized audit fields are not persisted',
      },
      secret: 'this field must be discarded',
    },
  }, new Date('2026-12-05T12:00:02.000Z'));
  const completed = getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', inputFingerprint);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.attempt, 1);
  assert.deepEqual(completed.evidenceMemoryIds, ['evidence-public-1']);
  assert.equal(completed.output.sources.length, 1, 'unsafe source URLs are discarded');
  assert.equal(completed.output.sources[0].url, 'https://example.org/research');
  assert.deepEqual(completed.output.evidenceMemoryIds, ['evidence-public-1'],
    'evidence references are deduplicated and bounded in the checkpoint output');
  assert.equal(completed.output.dataScoutSynthesis.status, 'completed');
  assert.deepEqual(completed.output.dataScoutSynthesis.summarySourceRefs, ['S1', 'S2']);
  assert.equal(completed.output.dataScoutSynthesis.modelInvocation.invocationId, 'model-invocation-checkpoint-1');
  assert.equal(completed.output.dataScoutSynthesis.modelInvocation.outputHash, 'sha256:' + 'a'.repeat(64));
  assert.equal(completed.output.dataScoutSynthesis.rawPrompt, undefined);
  assert.equal(completed.output.quantitativeReviewMaterial.materialVersion, 1);
  assert.equal(completed.output.quantitativeReviewMaterial.resolution.instrument.symbol, 'AAPL');
  assert.equal(completed.output.quantitativeReviewMaterial.research.status, 'evidence_found');
  assert.equal(completed.output.quantitativeReviewMaterial.research.resultCount, 1,
    'the accepted source count survives the checkpoint sanitizer round trip');
  assert.equal(completed.output.quantitativeReviewMaterial.lastPrice, undefined);
  assert.equal(JSON.stringify(completed.output.quantitativeReviewMaterial).includes('must not be persisted'), false);
  assert.deepEqual(completed.output.audit, {
    reviewedSourceCount: 2,
    acceptedSourceCount: 1,
    rejectedSourceCount: 1,
    sourceClaimsIndependentlyVerified: false,
  }, 'bounded provenance metadata survives checkpoint sanitization without overstating verification');
  assert.equal(completed.output.secret, undefined, 'unrecognised output properties are not persisted');
  assert.equal(state.tasks[0].evidenceMemoryIds.includes('evidence-public-1'), true);

  state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'started',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'A delayed start event must not downgrade a completed stage.',
  }, new Date('2026-12-05T12:00:03.000Z'));
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', inputFingerprint).status, 'completed');

  state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    stageId: 'evidence-ledger',
    stageIndex: 50,
    status: 'completed',
    inputFingerprint,
    agentId: 'data-scout',
    executorId: 'entity-evidence-ledger',
    summary: 'The evidence ledger was committed.',
    evidenceMemoryIds: ['evidence-public-1'],
  });
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'evidence-ledger', inputFingerprint).status, 'completed');

  // A changed request or reattached file invalidates reusable outputs, not the
  // historical evidence links already retained on the task.
  state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    stageId: 'public-search',
    stageIndex: 10,
    status: 'started',
    inputFingerprint: 'b2c3d4e5',
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'Changed input requires new research.',
  });
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', inputFingerprint), null);
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'evidence-ledger', inputFingerprint), null);
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', 'b2c3d4e5').status, 'started');
  assert.deepEqual(state.tasks[0].evidenceMemoryIds, ['evidence-public-1']);
});

test('Finance & News UX review checkpoints preserve the exact bounded review and reject malformed reviews', () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: 'finance-ux-review-checkpoint-task',
    traceId: 'finance-ux-review-checkpoint-trace',
    conversationId: 'finance-ux-review-checkpoint-conversation',
    query: 'Research a public finance instrument with source evidence',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
    executionPlan: {
      version: 1,
      route: 'finance-news',
      capabilityId: 'finance-news.direct-research',
      approvalGate: 'user-action',
      createdAt: '2026-12-11T12:00:00.000Z',
      steps: [{ stepId: 'review-finance-report-ux', instruction: 'Review the exact draft.', expectedOutcome: 'A bounded UX receipt.' }],
    },
  });
  const inputFingerprint = 'a1b2c3d4';
  const financeReportUxReview = {
    reviewType: 'finance-report-presentation-review.v1',
    reportSha256: 'sha256:' + 'a'.repeat(64),
    verificationStatus: 'passed',
    summary: 'UX Intelligence passed bounded presentation checks for the exact draft.',
    evidenceRefs: ['evidence-finance-report-1', 'evidence-finance-report-1'],
    checks: [
      { checkId: 'report_length_bounded', status: 'passed' },
      { checkId: 'report_section_hierarchy_clear', status: 'passed' },
      { checkId: 'request_scope_visible', status: 'passed' },
      { checkId: 'accepted_sources_attributed', status: 'passed' },
      { checkId: 'limitations_and_no_trade_boundary_visible', status: 'passed' },
    ],
  };
  const state = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: 'finance-report-ux-review',
    stageIndex: 70,
    status: 'completed',
    inputFingerprint,
    agentId: 'ux-intelligence',
    executorId: 'entity-core-finance-news-ux-review',
    summary: 'UX Intelligence reviewed the exact Commander report.',
    evidenceMemoryIds: ['evidence-finance-report-1'],
    output: { financeReportUxReview },
  }, new Date('2026-12-11T12:00:01.000Z'));
  const checkpoint = getEntityTaskCapabilityCheckpoint(
    state, created.task.taskId, 'finance-report-ux-review', inputFingerprint,
  );
  assert.equal(checkpoint.status, 'completed');
  assert.deepEqual(checkpoint.output.financeReportUxReview, {
    ...financeReportUxReview,
    evidenceRefs: ['evidence-finance-report-1'],
  }, 'The exact-report hash, disposition, bounded checks and deduplicated evidence references must survive checkpoint sanitization.');

  const malformedReview = {
    ...financeReportUxReview,
    verificationStatus: 'passed',
    checks: financeReportUxReview.checks.map((item) =>
      item.checkId === 'accepted_sources_attributed' ? { ...item, status: 'failed' } : item),
  };
  const malformedState = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    stageId: 'finance-report-ux-review-invalid',
    stageIndex: 71,
    status: 'completed',
    inputFingerprint,
    agentId: 'ux-intelligence',
    executorId: 'entity-core-finance-news-ux-review',
    summary: 'Malformed UX review must not be accepted.',
    evidenceMemoryIds: [],
    output: { financeReportUxReview: malformedReview },
  });
  const malformedCheckpoint = getEntityTaskCapabilityCheckpoint(
    malformedState, created.task.taskId, 'finance-report-ux-review-invalid', inputFingerprint,
  );
  assert.equal(malformedCheckpoint.output.financeReportUxReview, undefined,
    'A review whose top-level disposition conflicts with its check results must be discarded.');
});

test('capability checkpoints retry failed stages with a new attempt and reject malformed records', () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: 'checkpoint-retry-task',
    traceId: 'checkpoint-retry-trace',
    conversationId: 'checkpoint-retry-conversation',
    query: 'Research a public technical topic with sources',
    domain: 'general',
    capabilityId: 'general.public-web-research',
    executionPlan: {
      version: 1, route: 'public-web-research', capabilityId: 'general.public-web-research',
      approvalGate: 'user-action', createdAt: '2026-12-05T12:00:00.000Z',
      steps: [{ stepId: 'search', instruction: 'Search.', expectedOutcome: 'Source leads.' }],
    },
  });
  const checkpoint = {
    stageId: 'public-search',
    stageIndex: 10,
    inputFingerprint: 'a1b2c3d4',
    agentId: 'data-scout',
    executorId: 'public-search',
    summary: 'Search stage result.',
    evidenceMemoryIds: [],
  };
  let state = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    ...checkpoint, status: 'failed',
  });
  state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    ...checkpoint, status: 'started',
  });
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', 'a1b2c3d4').attempt, 2);
  assert.equal(getEntityTaskCapabilityCheckpoint(state, created.task.taskId, 'public-search', 'a1b2c3d4').status, 'started');
  assert.throws(() => recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    ...checkpoint, stageId: '../unsafe', status: 'completed',
  }), /schema validation/);
  assert.throws(() => recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
    ...checkpoint, inputFingerprint: 'not-a-fingerprint', status: 'completed',
  }), /schema validation/);
  assert.equal(getEntityTaskCapabilityCheckpoint(state, 'another-task', 'public-search', 'a1b2c3d4'), null);
});


test('capability checkpoint retention preserves final Finance & News owner-visible milestones', () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: 'finance-checkpoint-retention-task',
    traceId: 'finance-checkpoint-retention-trace',
    conversationId: 'finance-checkpoint-retention-conversation',
    query: 'Research a public finance instrument with source evidence',
    domain: 'finance-news',
    capabilityId: 'finance-news.direct-research',
    executionPlan: {
      version: 1,
      route: 'finance-news',
      capabilityId: 'finance-news.direct-research',
      approvalGate: 'user-action',
      createdAt: '2026-12-13T10:00:00.000Z',
      steps: [{ stepId: 'finance-news-direct-research', instruction: 'Research.', expectedOutcome: 'A published report.' }],
    },
  });
  const inputFingerprint = 'a1b2c3d4';
  let state = created.state;
  let at = Date.parse('2026-12-13T10:00:01.000Z');
  for (let index = 0; index < 40; index += 1) {
    state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
      stageId: 'generic-stage-' + index,
      stageIndex: 90,
      status: 'completed',
      inputFingerprint,
      agentId: 'data-scout',
      executorId: 'generic-stage',
      summary: 'Generic bounded intermediate stage ' + index,
      evidenceMemoryIds: [],
    }, new Date(at + index * 1000));
  }
  const milestones = [
    ['finance-report-ux-review', 100, 'ux-intelligence'],
    ['commander-report-risk-review', 110, 'risk-auditor'],
    ['finance-report-published', 120, 'commander'],
    ['chat-result-saved', 130, 'commander'],
  ];
  for (const [stageId, stageIndex, agentId] of milestones) {
    state = recordEntityTaskCapabilityCheckpoint(state, created.task.taskId, {
      stageId,
      stageIndex,
      status: 'completed',
      inputFingerprint,
      agentId,
      executorId: stageId,
      summary: 'Final milestone ' + stageId,
      evidenceMemoryIds: ['evidence-finance-final'],
    }, new Date(at + 50_000 + stageIndex * 1000));
  }
  const retained = state.tasks[0].capabilityCheckpoints;
  assert.equal(retained.length, 32);
  for (const [stageId] of milestones) {
    assert.ok(retained.some((checkpoint) => checkpoint.stageId === stageId),
      'The bounded task snapshot must retain final milestone ' + stageId + '.');
  }
});


test("Risk checkpoint preserves explicit source page-capture coverage and legacy compatibility", () => {
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: "source-capture-coverage-task",
    traceId: "source-capture-coverage-trace",
    conversationId: "source-capture-coverage-conversation",
    query: "Research a finance instrument and distinguish captured pages from snippets",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    executionPlan: {
      version: 1,
      route: "finance-news",
      capabilityId: "finance-news.direct-research",
      approvalGate: "user-action",
      createdAt: "2026-12-13T11:00:00.000Z",
      steps: [{ stepId: "audit-finance-evidence", instruction: "Review sources.", expectedOutcome: "Persist capture coverage." }],
    },
  });
  const inputFingerprint = "a1b2c3d4";
  const sourceDiversity = {
    version: 1,
    sourceCount: 4,
    retrievedPageCount: 1,
    snippetOnlyCount: 2,
    unclassifiedCount: 1,
    captureCoverageStatus: "unclassified_capture_status",
    uniqueHostCount: 4,
    registeredIdentityCount: 2,
    registeredPublisherCount: 1,
    registeredOfficialCount: 1,
    unregisteredHostCount: 2,
    registeredIdentities: [
      { canonicalName: "Reuters", category: "publisher" },
      { canonicalName: "U.S. Securities and Exchange Commission", category: "official" },
    ],
    status: "multiple_registered_domain_labels",
    interpretation: "domain_registry_diversity_only_not_publisher_independence",
    publisherAuthenticityStatus: "not_assessed",
    documentAuthorshipStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    claimTruthStatus: "not_assessed",
    contentReuseRightsStatus: "not_assessed",
  };
  let state = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: "risk-review",
    stageIndex: 50,
    status: "completed",
    inputFingerprint,
    agentId: "risk-auditor",
    executorId: "entity-core-finance-news-risk-audit",
    summary: "Risk persisted bounded page-capture coverage.",
    evidenceMemoryIds: [],
    output: {
      audit: {
        reviewedSourceCount: 4,
        acceptedSourceCount: 4,
        rejectedSourceCount: 0,
        sourceClaimsIndependentlyVerified: false,
        sourceDiversity,
      },
    },
  });
  const checkpoint = getEntityTaskCapabilityCheckpoint(state, created.task.taskId, "risk-review", inputFingerprint);
  assert.deepEqual(checkpoint.output.audit.sourceDiversity, sourceDiversity);

  const legacySourceDiversity = { ...sourceDiversity };
  delete legacySourceDiversity.retrievedPageCount;
  delete legacySourceDiversity.snippetOnlyCount;
  delete legacySourceDiversity.unclassifiedCount;
  delete legacySourceDiversity.captureCoverageStatus;
  state = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: "risk-review-legacy",
    stageIndex: 50,
    status: "completed",
    inputFingerprint,
    agentId: "risk-auditor",
    executorId: "entity-core-finance-news-risk-audit",
    summary: "Legacy source-diversity checkpoint remains readable.",
    evidenceMemoryIds: [],
    output: {
      audit: {
        reviewedSourceCount: 4,
        acceptedSourceCount: 4,
        rejectedSourceCount: 0,
        sourceClaimsIndependentlyVerified: false,
        sourceDiversity: legacySourceDiversity,
      },
    },
  });
  const legacy = getEntityTaskCapabilityCheckpoint(state, created.task.taskId, "risk-review-legacy", inputFingerprint);
  assert.equal(legacy.output.audit.sourceDiversity.sourceCount, 4);
  assert.equal(legacy.output.audit.sourceDiversity.retrievedPageCount, undefined,
    "Legacy checkpoints remain readable without inventing historical page-capture counts.");
});
