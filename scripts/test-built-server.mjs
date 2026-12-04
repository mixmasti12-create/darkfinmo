import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createDarkFinmoServer } from "../server.mjs";

const serverSource = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
assert.doesNotMatch(serverSource, /legacy-index\.html/, "Production server must never fall back to the retired demo app");
await assert.rejects(readFile(new URL("../legacy-index.html", import.meta.url)), { code: "ENOENT" }, "Retired legacy demo application is removed");
const server = createDarkFinmoServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address === "object", "Test server is listening on a TCP port");
const origin = `http://127.0.0.1:${address.port}`;
try {
  const homeResponse = await fetch(origin + "/");
  assert.equal(homeResponse.status, 200, "Built home page responds successfully");
  const html = await homeResponse.text();
  assert.match(html, /<section class="page active" id="page-entity-core">/, "The production entry point activates the chat-first Entity Core page.");
  assert.match(html, /<section class="page" id="page-overview">/, "The legacy overview remains inactive in the compiled document.");
  assert.match(html, /id="entityCoreMount"/, "The Entity Core React mount is present in the compiled document.");
  assert.doesNotMatch(html, /<section class="page active" id="page-overview">/, "The legacy overview must not be the default page.");
  const navigationSource = await readFile(new URL("../src/navigation.tsx", import.meta.url), "utf8");
  assert.match(navigationSource, /useState<PageId>\("entity-core"\)/, "Client navigation also defaults to Entity Core.");
  assert.match(html, /\/assets\/[^" ]+\.js/, "Built HTML references a fingerprinted JavaScript asset");
  assert.match(html, /\/mobile-nav\.mjs/, "Mobile navigation enhancement remains same-origin");
  assert.doesNotMatch(html, /src="\/src\/main\.tsx"/, "Development entry point is not shipped to production");
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="(\/assets\/[^" ]+\.js)"[^>]*>/g)].map((match) => match[1]);
  assert.ok(scripts.length > 0, "Compiled app JavaScript is referenced");
  for (const path of scripts) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, `Compiled JavaScript is served: ${path}`);
    assert.match(response.headers.get("content-type") || "", /javascript/, "JavaScript has a script-compatible MIME type");
    assert.ok((await response.text()).length > 0, "Compiled JavaScript is not empty");
  }
  const assetNames = await readdir(new URL("../dist/assets/", import.meta.url));
  const entityCoreHomeChunk = assetNames.find((name) => name.startsWith("entity-core-home-") && name.endsWith(".js"));
  assert.ok(entityCoreHomeChunk, "The lazy-loaded Entity Core application bundle is included in the production build.");
  const entityCoreHomeResponse = await fetch(origin + "/assets/" + entityCoreHomeChunk);
  assert.equal(entityCoreHomeResponse.status, 200, "The Entity Core application bundle is served by the built server.");
  assert.match(entityCoreHomeResponse.headers.get("content-type") || "", /javascript/, "The Entity Core bundle has a script-compatible MIME type.");
  assert.ok((await entityCoreHomeResponse.text()).length > 10_000, "The Entity Core application bundle is not truncated or empty.");
  const inferenceWorker = assetNames.find((name) => name.startsWith("browser-local-inference.worker-") && name.endsWith(".js"));
  assert.ok(inferenceWorker, "Bundled browser inference worker exists");
  const workerResponse = await fetch(origin + "/assets/" + inferenceWorker);
  assert.equal(workerResponse.status, 200, "Browser inference worker is served");
  const workerCsp = workerResponse.headers.get("content-security-policy") || "";
  assert.ok(workerCsp.includes("connect-src 'self' https://huggingface.co"), "Worker CSP allows Hugging Face model retrieval");
  assert.ok(workerCsp.includes("https://cas-server.xethub.hf.co"), "Worker CSP permits current Xet CAS redirect");
  assert.ok(workerCsp.includes("https://transfer.xethub.hf.co"), "Worker CSP permits current Xet transfer host");
  assert.ok(workerCsp.includes("https://us.aws.cdn.hf.co"), "Worker CSP permits current Hugging Face CDN");
  assert.match(workerCsp, /wasm-unsafe-eval/, "Worker CSP permits WebAssembly compilation");
  assert.doesNotMatch(workerCsp, /unsafe-inline/, "Worker CSP does not enable inline scripts");

  const sharedModelWorker = assetNames.find((name) => name.startsWith("browser-model-inference.worker-") && name.endsWith(".js"));
  assert.ok(sharedModelWorker, "Shared WebLLM model worker is bundled");
  const sharedWorkerResponse = await fetch(origin + "/assets/" + sharedModelWorker);
  assert.equal(sharedWorkerResponse.status, 200, "Shared WebLLM model worker is served");
  const sharedWorkerCsp = sharedWorkerResponse.headers.get("content-security-policy") || "";
  assert.ok(sharedWorkerCsp.includes("connect-src 'self' https://huggingface.co"), "Shared model worker CSP permits model configuration and downloads");
  assert.ok(sharedWorkerCsp.includes("https://cas-server.xethub.hf.co"), "Shared model worker CSP permits Xet CAS redirects");
  assert.ok(sharedWorkerCsp.includes("https://transfer.xethub.hf.co"), "Shared model worker CSP permits Xet transfer downloads");
  assert.match(sharedWorkerCsp, /wasm-unsafe-eval/, "Shared model worker CSP permits WebAssembly compilation");
  assert.doesNotMatch(sharedWorkerCsp, /unsafe-inline/, "Shared model worker CSP keeps inline scripts disabled");

  const stylesheetPaths = [...html.matchAll(/<link\b[^>]*\bhref="(\/assets\/[^" ]+\.css)"[^>]*>/g)].map((match) => match[1]);
  for (const path of stylesheetPaths) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, `Compiled stylesheet is served: ${path}`);
    assert.match(response.headers.get("content-type") || "", /text\/css/, "Stylesheet has a CSS MIME type");
  }
  for (const path of ["/mobile-nav.mjs", "/csv-import.mjs", "/csv-series.mjs", "/csv-chart.mjs", "/market-record.mjs"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, `Existing application module remains available: ${path}`);
  }
  const healthResponse = await fetch(origin + "/api/health");
  assert.equal(healthResponse.status, 200, "Health API remains reachable beside compiled assets");
  const health = await healthResponse.json();
  assert.equal(health.service, "darkfinmo-web");
  assert.equal(health.mode, "local_first_research", "Health reports the local-first research workspace mode");
  assert.equal(health.capabilities.localDataAnalysis, "available");
  assert.equal(health.capabilities.localModelEvaluation, "available");
  assert.equal(health.capabilities.localScientistTools, "available");
  assert.equal(health.capabilities.validatedFinancialForecasts, "not_configured");
  assert.equal(health.capabilities.liveBrokerExecution, "disabled");
  assert.equal(health.liveTrading, false, "Live trading remains disabled");
  const manifest = JSON.parse(await readFile(new URL("../dist/release-manifest.json", import.meta.url), "utf8"));
  const checkedOutCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(manifest.commit, checkedOutCommit, "Build manifest records the checked-out Git commit.");
  assert.equal(health.release.buildCommit, checkedOutCommit, "Health reports the build's immutable commit.");
  assert.equal(health.release.commit, checkedOutCommit, "Canonical release commit comes from the build manifest.");
  assert.equal(health.release.runtimeCommit, process.env.RENDER_GIT_COMMIT || null, "Render runtime commit is reported separately.");
  assert.equal(health.release.runtimeMatchesBuild, health.release.runtimeCommit
    ? health.release.runtimeCommit === checkedOutCommit : null, "Runtime/build commit mismatch is explicit.");
  assert.equal(health.release.branch, manifest.branch || process.env.RENDER_GIT_BRANCH || null);
  assert.ok(Number.isFinite(Date.parse(health.release.builtAt)), "Build timestamp is exposed.");
  process.stdout.write("Built-server smoke checks passed.\n");
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
