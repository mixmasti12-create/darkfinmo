import { spawn } from "node:child_process";

const apiPort = Number(process.env.API_PORT || 3000);
const vitePort = Number(process.env.VITE_PORT || 5173);
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535 || !Number.isInteger(vitePort) || vitePort < 1 || vitePort > 65535) {
  throw new Error("API_PORT and VITE_PORT must be valid TCP ports.");
}
if (apiPort === vitePort) throw new Error("API_PORT and VITE_PORT must be different.");

const children = [
  spawn(process.execPath, ["server.mjs"], { stdio: "inherit", env: { ...process.env, PORT: String(apiPort) } }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(vitePort)], {
    stdio: "inherit",
    env: { ...process.env, API_PROXY_TARGET: process.env.API_PROXY_TARGET || `http://127.0.0.1:${apiPort}` },
  }),
];
let shuttingDown = false;
function stop(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) if (child.exitCode === null && !child.killed) child.kill("SIGTERM");
  process.exitCode = code;
}
for (const child of children) {
  child.on("error", (error) => { process.stderr.write(`${error.message}\n`); stop(1); });
  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      process.stderr.write(`A development process stopped (${signal || code}).\n`);
      stop(code ?? 1);
    }
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
