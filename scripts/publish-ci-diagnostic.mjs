import fs from "node:fs";

const repository = process.env.GH_REPOSITORY ?? "";
const requestedPullRequestNumber = Number(process.env.GH_PR_NUMBER);
const token = process.env.GITHUB_TOKEN ?? "";
const runUrl = process.env.GH_RUN_URL ?? "";
const logPath = process.env.DIAGNOSTIC_LOG_PATH ?? "";
const marker = process.env.DIAGNOSTIC_MARKER ?? "";
const title = process.env.DIAGNOSTIC_TITLE ?? "CI diagnostic";
const headBranch = process.env.GH_HEAD_BRANCH ?? "";

if (!/^[^/]+\/[^/]+$/.test(repository) ||
    !token || !logPath || !/^<!--[\s]*[a-z0-9-]+[\s]*-->$/.test(marker)) {
  process.stdout.write("Diagnostic publishing skipped: repository, token, log or marker is unavailable.\n");
  process.exit(0);
}

let log = "";
try {
  log = fs.readFileSync(logPath, "utf8");
} catch {
  log = "";
}

const filter = /not ok|failureType|AssertionError|error:|Error:|# fail|ERR!|pageerror|axe|overflow/i;
const selected = log.split(/\r?\n/).filter((line) => filter.test(line)).slice(-100);
const details = selected.length
  ? selected.join("\n")
  : (log ? log.slice(-4_000) : "No diagnostic log was captured; the job failed before or during log setup.");
const clipped = details.slice(-7_000);
const body = marker + "\n" +
  "### " + title + " (temporary)\n" +
  "Run: " + runUrl + "\n\n" +
  "```text\n" + clipped + "\n```";

const [owner, repo] = repository.split("/");
const base = "https://api.github.com/repos/" + owner + "/" + repo;
const headers = {
  authorization: "Bearer " + token,
  accept: "application/vnd.github+json",
  "content-type": "application/json",
  "X-GitHub-Api-Version": "2022-11-28",
};

try {
  let pullRequestNumber = Number.isInteger(requestedPullRequestNumber) && requestedPullRequestNumber > 0
    ? requestedPullRequestNumber : null;
  if (!pullRequestNumber && headBranch) {
    const query = new URLSearchParams({ state: "open", head: owner + ":" + headBranch });
    const prsResponse = await fetch(base + "/pulls?" + query.toString(), { headers });
    if (!prsResponse.ok) throw new Error("PR lookup HTTP " + prsResponse.status);
    const prs = await prsResponse.json();
    pullRequestNumber = prs[0]?.number ?? null;
  }
  if (!pullRequestNumber) {
    process.stdout.write("No open pull request was found for this branch; diagnostic comment skipped.\n");
    process.exit(0);
  }
  const list = await fetch(base + "/issues/" + pullRequestNumber + "/comments?per_page=100", { headers });
  if (!list.ok) throw new Error("comment lookup HTTP " + list.status);
  const comments = await list.json();
  const existing = comments.find((comment) => comment.body?.includes(marker));
  const endpoint = existing
    ? base + "/issues/comments/" + existing.id
    : base + "/issues/" + pullRequestNumber + "/comments";
  const response = await fetch(endpoint, {
    method: existing ? "PATCH" : "POST",
    headers,
    body: JSON.stringify({ body }),
  });
  if (!response.ok) throw new Error("comment publish HTTP " + response.status);
  process.stdout.write("Published " + title + " details to PR #" + pullRequestNumber + ".\n");
} catch (error) {
  process.stderr.write("Could not publish diagnostic comment: " + String(error?.message ?? error) + "\n");
  // Do not mask the original CI failure with a secondary diagnostics failure.
}
