import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("primary navigation is Entity Core-first and names the universal Finance & News department", async () => {
  const navigation = await read("src/navigation.tsx");
  for (const label of [
    "Entity Core", "Finance & News", "Tasks & Activity",
    "Knowledge & Memory", "Skills & Models", "Connections", "Settings",
  ]) assert.ok(navigation.includes('label: "' + label + '"') || navigation.includes('"' + label + '"'), label + " must be represented in primary navigation.");
  assert.match(navigation, /useState<PageId>\("entity-core"\)/);
  assert.match(navigation, /const workspaceItems:[\s\S]*?page: "entity-core"[\s\S]*?page: "research"/);
});

test("legacy capabilities remain reachable behind a compact More tools disclosure", async () => {
  const navigation = await read("src/navigation.tsx");
  assert.match(navigation, /const moreToolsItems:[\s\S]*?page: "markets"/);
  for (const page of ["markets", "trading", "data-studio", "data-recovery", "portfolio", "risk", "overview"]) {
    assert.match(navigation, new RegExp('page: "' + page + '"'));
  }
  assert.match(navigation, /aria-expanded=\{moreToolsOpen\}/);
  assert.match(navigation, /setMoreToolsOpen\(\(open\) => !open\)/);
  assert.match(navigation, /moreToolsOpen \? <NavigationGroup/);
});

test("Finance & News research intake accepts broader financial and economic questions", async () => {
  const html = await read("index.html");
  assert.match(html, /<h1>Finance &amp; News<\/h1>/);
  assert.match(html, /markets, financial institutions, economic policy and global developments/i);
  assert.match(html, /Market, institution, economy, policy or news question/);
  assert.match(html, /Google-first/);
});

test("application brand uses violet accents in dark and light themes", async () => {
  const html = await read("index.html");
  assert.match(html, /<title>DarkFinMo — Intelligent Finance OS<\/title>/);
  assert.match(html, /--mint:#a78bfa;--mint2:#d0c5ff;--blue:#b7a1ff;/);
  assert.match(html, /--mint:#6946c4;--mint2:#5633ad;--blue:#7d5ed6;/);
  assert.match(html, /<style id="darkfinmo-violet-identity">/);
  assert.match(html, /body\.light \.nav-more-toggle/);
  assert.match(html, /inset 2px 0 0 #a78bfa/);
});

test("registered research capability and skill describe public search plus official macro data", async () => {
  const [capabilities, skills] = await Promise.all([
    read("src/entity-core-capabilities.ts"),
    read("src/entity-core-skills.ts"),
  ]);
  assert.match(capabilities, /free public web search plus fixed, read-only World Bank annual macro indicators/i);
  assert.match(skills, /free public search and matching fixed World Bank annual macro indicators/i);
  assert.match(skills, /observation years and retrieval timestamps/i);
});

test("Knowledge & Memory and Skills & Models open the real shared Entity Core console sections", async () => {
  const [navigation, home, consoleSource] = await Promise.all([
    read("src/navigation.tsx"),
    read("src/entity-core-home.tsx"),
    read("src/autonomous-entity-console.tsx"),
  ]);
  assert.match(navigation, /entityCoreSectionId: "entity-memory-status"/);
  assert.match(navigation, /entityCoreSectionId: "entity-skills-title"/);
  assert.match(navigation, /key=\{item\.entityCoreSectionId \?\? item\.page\}/);
  assert.match(navigation, /activeSectionId === item\.entityCoreSectionId/);
  assert.match(navigation, /setActiveSectionId\(null\)/);
  assert.match(navigation, /darkfinmo:entity-core-open-section/);
  assert.match(home, /addEventListener\("darkfinmo:entity-core-open-section", openSection\)/);
  assert.match(home, /setShowResearchTools\(true\)/);
  assert.match(home, /scrollIntoView\(\{ behavior: "smooth", block: "center" \}\)/);
  assert.match(consoleSource, /id="entity-memory-status"/);
  assert.match(consoleSource, /id="entity-skills-title"/);
});


test("Entity Core exposes real device and website diagnostics", async () => {
  const home = await read("src/entity-core-home.tsx");
  const component = await read("src/entity-core-diagnostics.tsx");
  assert.match(home, /const EntityCoreDiagnostics = lazy\(/);
  assert.match(home, /diagnosticsEnabled \? \(/);
  assert.match(home, /<EntityCorePanelErrorBoundary label="Diagnostics">[\s\S]*?<Suspense[\s\S]*?<EntityCoreDiagnostics \/>/);
  assert.match(home, /VITE_ENABLE_DEVICE_DIAGNOSTICS === "true"/);
  for (const feature of ["Run device check","/api/health","/api/v1/intelligence/search","createEntityChatConversation","saveEntityChatConversation","loadEntityChatConversation","deleteEntityChatConversation","user_entity_chat_conversations","speechRecognition","scrollWidth"]) assert.ok(component.includes(feature), "Diagnostics must exercise " + feature);
  assert.match(component, /cache:\s*"no-store"/);
  assert.match(component, /credentials:\s*"same-origin"/);
});


test("Entity Core home uses the website-native core surface without a separate Device Runner or Termux setup panel", async () => {
  const home = await read("src/entity-core-home.tsx");
  assert.match(home, /<EntityCoreChat \/>/);
  assert.match(home, /const DigitalWorkforceOutcomes = lazy\(/);
  assert.match(home, /import\("\.\/digital-workforce-outcomes-panel"\)/);
  assert.match(home, /EntityCorePanelErrorBoundary label="Workforce outcomes"/);
  assert.match(home, /Loading workforce outcomes/);
  assert.match(home, /<DigitalWorkforceOutcomes \/>/);
  assert.match(home, /<AutonomousEntityConsole \/>/);
  assert.doesNotMatch(home, /NativeCompanionStatus|device-runner-native|device-runner-task-contract/);
  assert.doesNotMatch(home, /Device Runner|Termux Agent OS bearer token|Pair Termux model|Approve and queue task|Use Termux model/);
});


test("lazy workspace chunks time out and recover through a visible error boundary", async () => {
  const main = await read("src/main.tsx");
  const workspaceLazyLoads = (main.match(/loadWorkspaceChunk\("[^"]+"/g) ?? []);
  assert.equal(workspaceLazyLoads.length, 10, "Every lazy workspace import must have a deadline");
  assert.match(main, /WORKSPACE_CHUNK_TIMEOUT_MS = 60_000/);
  assert.match(main, /runWithTimeout\(importer/);
  assert.match(main, /class WorkspaceChunkErrorBoundary extends Component/);
  assert.match(main, /static getDerivedStateFromError/);
  assert.match(main, /role="alert"/);
  assert.match(main, /Unable to load \{this\.props\.label\}/);
  assert.match(main, /window\.location\.reload\(\)/);
  assert.match(main, /<WorkspaceChunkErrorBoundary label=\{label\}>\s*<Suspense/);
});


test("Entity Core loads optional tools and disabled diagnostics only on demand with chunk recovery", async () => {
  const home = await read("src/entity-core-home.tsx");
  assert.doesNotMatch(home, /import \{ AutonomousEntityConsole \} from/);
  assert.doesNotMatch(home, /import \{ EntityCoreDiagnostics \} from/);
  assert.match(home, /const AutonomousEntityConsole = lazy\(/);
  assert.match(home, /const EntityCoreDiagnostics = lazy\(/);
  assert.match(home, /loadEntityCorePanel\("Entity Core tools"/);
  assert.match(home, /loadEntityCorePanel\("Entity Core diagnostics"/);
  assert.match(home, /ENTITY_CORE_PANEL_CHUNK_TIMEOUT_MS = 60_000/);
  assert.match(home, /class EntityCorePanelErrorBoundary extends Component/);
  assert.match(home, /static getDerivedStateFromError/);
  assert.match(home, /role="alert"/);
  assert.match(home, /Loading Entity Core tools/);
  assert.match(home, /<EntityCorePanelErrorBoundary label="Knowledge and specialist tools">/);
  assert.match(home, /showResearchTools \? \([\s\S]*?<Suspense[\s\S]*?<AutonomousEntityConsole \/>/);
});
