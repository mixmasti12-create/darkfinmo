import { readFile } from "node:fs/promises";

const allowedBranches = new Set(["feat/phase1-react-vite-nav-shell", "feat/phase7b-local-model-manager"]);
const branch = process.env.GITHUB_REF_NAME || "";
if (!allowedBranches.has(branch) || process.env.GITHUB_EVENT_NAME !== "push") {
  process.stdout.write("Lockfile persistence is restricted to approved feature-branch pushes; nothing changed.\n");
  process.exit(0);
}
const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
if (!token || repository !== "mixmasti12-create/darkfinmo") {
  throw new Error("A repository-scoped GitHub Actions token and expected repository are required.");
}
const lockfile = await readFile(new URL("../package-lock.json", import.meta.url));
const content = lockfile.toString("base64");
const endpoint = `https://api.github.com/repos/${repository}/contents/package-lock.json?ref=${encodeURIComponent(branch)}`;
const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json",
};
const currentResponse = await fetch(endpoint, { headers });
let sha;
if (currentResponse.status === 200) {
  const current = await currentResponse.json();
  sha = current.sha;
  if (Buffer.from(String(current.content || "").replace(/\s/g, ""), "base64").equals(lockfile)) {
    process.stdout.write("Committed package-lock.json is already up to date.\n");
    process.exit(0);
  }
} else if (currentResponse.status !== 404) {
  throw new Error(`Could not inspect lockfile on target branch (HTTP ${currentResponse.status}).`);
}
const response = await fetch(endpoint, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    message: "build: commit reproducible frontend dependency lockfile",
    content,
    branch,
    ...(sha ? { sha } : {}),
  }),
});
if (!response.ok) {
  const detail = (await response.text()).slice(0, 500);
  throw new Error(`GitHub rejected lockfile persistence (HTTP ${response.status}): ${detail}`);
}
const result = await response.json();
process.stdout.write(`Lockfile committed to ${branch}: ${result.commit?.sha || "commit created"}.\n`);
