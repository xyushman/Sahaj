/**
 * Minimal Chrome DevTools Protocol harness shared by the QA scripts.
 *
 * It launches headless Chrome on a fixed debugging port, finds the page target
 * and exposes send/evaluate/wait helpers. No Puppeteer, no extra dependency.
 */
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

export function findChrome() {
  const path = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!path) throw new Error("No Chrome or Edge binary found");
  return path;
}

/** Launch Chrome and return the connected CDP client plus the process. */
export async function launchChrome({ port, profilePrefix = "sahaj-qa", extraArgs = [] }) {
  const profile = join(tmpdir(), `${profilePrefix}-${Date.now()}`);
  const chrome = spawn(
    findChrome(),
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      ...extraArgs,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  chrome.unref();
  process.on("exit", () => chrome.kill());

  let wsUrl = null;
  for (let attempt = 0; attempt < 60 && !wsUrl; attempt += 1) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      wsUrl = list.find((target) => target.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) throw new Error("Chrome did not expose a debugging target");

  return { cdp: await connect(wsUrl), chrome };
}

export async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const events = new Map();
  const errors = [];

  socket.addEventListener("message", (message) => {
    const payload = JSON.parse(message.data);
    if (payload.id) {
      const entry = pending.get(payload.id);
      if (!entry) return;
      pending.delete(payload.id);
      if (payload.error) entry.reject(new Error(payload.error.message));
      else entry.resolve(payload.result);
      return;
    }
    if (payload.method === "Runtime.exceptionThrown") {
      errors.push(payload.params.exceptionDetails?.text ?? "exception");
    }
    if (payload.method === "Runtime.consoleAPICalled" && payload.params.type === "error") {
      errors.push(payload.params.args.map((arg) => arg.value ?? arg.description).join(" "));
    }
    if (payload.method === "Network.loadingFailed") {
      errors.push(`network: ${payload.params.errorText}`);
    }
    const waiters = events.get(payload.method);
    if (waiters?.length) waiters.shift()(payload.params);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 20_000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const once = (method) =>
    new Promise((resolve) => {
      const waiters = events.get(method) ?? [];
      waiters.push(resolve);
      events.set(method, waiters);
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  return {
    errors,
    send,
    close: () => socket.close(),
    waitForLoad: async () => {
      const promise = once("Page.loadEventFired");
      await Promise.race([promise, sleep(15_000)]);
      // A timed-out waiter must not absorb the next page's load event.
      events.set("Page.loadEventFired", []);
    },
    evaluate: async (fn) => {
      const expression = `(${fn.toString()})()`;
      const result = await send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? "evaluate failed");
      }
      return result.result.value;
    },
  };
}
