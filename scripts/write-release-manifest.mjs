import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const commit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
if (!/^[a-f0-9]{40}$/i.test(commit)) {
  throw new Error("Git did not return a valid checked-out commit SHA.");
}

let branch = process.env.RENDER_GIT_BRANCH?.trim() || "";
if (!branch) {
  branch = execFileSync("git", ["branch", "--show-current"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

const builtAt = new Date().toISOString();
const outputDirectory = resolve(root, "dist");
await mkdir(outputDirectory, { recursive: true });
await writeFile(
  resolve(outputDirectory, "release-manifest.json"),
  JSON.stringify({ branch: branch || null, commit: commit.toLowerCase(), builtAt }, null, 2) + "\n",
  { encoding: "utf8", mode: 0o644 },
);
process.stdout.write("Release manifest recorded checked-out commit " + commit + "\n");
