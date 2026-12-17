import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Single-process hosts (including the Altare API deployment) do not run a
 * second worker service, which leaves manual crawl runs stuck in `queued`.
 * In production the API therefore supervises the existing crawl worker as a
 * child process. Multi-process Compose deployments set
 * `CRAWL_WORKER_IN_API=off` and run the dedicated `worker` service instead.
 */
function embeddedWorkerEnabled(): boolean {
  const setting = (process.env.CRAWL_WORKER_IN_API ?? "").trim().toLowerCase();
  if (["0", "off", "false", "no"].includes(setting)) return false;
  if (["1", "on", "true", "yes"].includes(setting)) return true;
  return process.env.NODE_ENV === "production";
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const workerEntry = path.join(rootDir, "apps", "worker", "src", "index.ts");

let child: ChildProcess | null = null;
let stopping = false;
let restartTimer: ReturnType<typeof setTimeout> | null = null;

function launch(): void {
  if (stopping || child) return;
  if (!existsSync(workerEntry)) {
    console.warn(`[crawler] worker entry not found at ${workerEntry}; embedded worker disabled`);
    return;
  }
  // The production runtime image ships tsx (apps/api dependency), which lets
  // the worker start from TypeScript without a separate build step.
  const proc = spawn(process.execPath, ["--import", "tsx", workerEntry], {
    cwd: rootDir,
    env: { ...process.env, CRAWL_WORKER_EMBEDDED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child = proc;
  const prefix = (line: string) => `[crawler] ${line}`;
  proc.stdout?.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) console.log(prefix(line));
    }
  });
  proc.stderr?.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) console.error(prefix(line));
    }
  });
  proc.on("error", (error) => {
    console.error(`[crawler] failed to start embedded worker: ${error.message}`);
  });
  proc.on("exit", (code, signal) => {
    if (child === proc) child = null;
    if (stopping) return;
    console.warn(
      `[crawler] embedded worker exited (code=${code ?? "null"}, signal=${signal ?? "none"}); restarting in 5s`,
    );
    restartTimer = setTimeout(() => {
      restartTimer = null;
      launch();
    }, 5_000);
    restartTimer.unref();
  });
}

export function startEmbeddedCrawlWorker(): boolean {
  if (!embeddedWorkerEnabled()) return false;
  stopping = false;
  launch();
  console.log("[crawler] embedded crawl worker enabled for this API process");
  return true;
}

export function stopEmbeddedCrawlWorker(): void {
  stopping = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (child) {
    child.kill("SIGTERM");
    child = null;
  }
}
