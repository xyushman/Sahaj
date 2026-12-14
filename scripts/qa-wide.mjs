#!/usr/bin/env node
/**
 * Wide-screen layout QA over the Chrome DevTools Protocol.
 *
 * The in-app browser viewport is fixed, so a 1440 or 1920 layout cannot be
 * judged from it. This drives a real Chrome at exact widths, measures the
 * things that actually break on a wide monitor, and writes screenshots.
 *
 *   node scripts/qa-wide.mjs            # 1440 and 1920
 *   node scripts/qa-wide.mjs 1280 1440  # explicit widths
 *
 * Output: benchmarks/qa/wide-<width>-<slug>.png and a JSON + table report.
 * Exit code 1 when a hard check fails.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find((path) => existsSync(path));
if (!CHROME) throw new Error("No Chrome or Edge binary found");

const WIDTHS = process.argv.slice(2).map(Number).filter(Boolean);
const TARGETS = WIDTHS.length ? WIDTHS : [1440, 1920];

const PAGES = [
  ["landing", "http://localhost:5173/"],
  ["overview", "http://localhost:5173/app"],
  ["ask", "http://localhost:5173/app/ask"],
  ["knowledge", "http://localhost:5173/app/knowledge"],
  ["evaluations", "http://localhost:5173/app/evaluations"],
  ["insights", "http://localhost:5173/app/insights"],
  ["developers", "http://localhost:5173/app/developers"],
  ["guardrails", "http://localhost:5173/app/guardrails"],
  ["admin", "http://localhost:5174/"],
  ["widget", "http://localhost:5175/"],
];

const OUT = "benchmarks/qa";
await mkdir(OUT, { recursive: true });

const profile = join(tmpdir(), `sahaj-qa-${Date.now()}`);
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--remote-debugging-port=9333",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: "ignore" },
);
chrome.unref();
process.on("exit", () => chrome.kill());

// A hung CDP call must not cost the whole run.
const watchdog = setTimeout(() => {
  console.error("qa-wide: no result after 6 minutes; stopping");
  chrome.kill();
  process.exit(2);
}, 6 * 60 * 1000);
watchdog.unref();

let wsUrl = null;
for (let i = 0; i < 60 && !wsUrl; i += 1) {
  await sleep(250);
  try {
    const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
    wsUrl = list.find((target) => target.type === "page")?.webSocketDebuggerUrl ?? null;
  } catch {
    /* not up yet */
  }
}
if (!wsUrl) throw new Error("Chrome did not expose a debugging target");

const cdp = await connect(wsUrl);
const rows = [];
const widgetChecks = [];
const problems = [];

for (const width of TARGETS) {
  for (const [slug, url] of PAGES) {
    process.stderr.write(`  ${width} ${slug}\n`);
    const before = cdp.errors.length;
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: Math.round(width * 0.5625),
      deviceScaleFactor: 1,
      mobile: false,
    });
    const loaded = cdp.waitForLoad();
    await cdp.send("Page.navigate", { url });
    await loaded;
    // Fonts and the first data fetch settle after load.
    await sleep(1200);

    let measured;
    try {
      measured = await cdp.evaluate(MEASURE);
    } catch (error) {
      problems.push(`${slug} @${width}: evaluate failed — ${error.message}`);
      continue;
    }
    let file = null;
    try {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      file = join(OUT, `wide-${width}-${slug}.png`);
      await writeFile(file, Buffer.from(shot.data, "base64"));
    } catch (error) {
      problems.push(`${slug} @${width}: screenshot failed — ${error.message}`);
    }

    const newErrors = cdp.errors.slice(before);
    const row = { width, slug, url, ...measured, errors: newErrors, file };
    rows.push(row);
    if (measured.overflow > 1) {
      problems.push(`${slug} @${width}: ${measured.overflow}px horizontal overflow — ${measured.offenders.join(", ")}`);
    }
    if (measured.longestLine > 980) {
      problems.push(`${slug} @${width}: text line ${Math.round(measured.longestLine)}px is too wide to read`);
    }
    if (measured.contentRatio < 0.55 && width >= 1440) {
      problems.push(
        `${slug} @${width}: content fills only ${(measured.contentRatio * 100).toFixed(0)}% of the width`,
      );
    }
    if (measured.coveredByHeader) {
      problems.push(`${slug} @${width}: first block sits under the fixed header`);
    }
    if (newErrors.length) {
      problems.push(`${slug} @${width}: ${newErrors.length} console/network error(s): ${newErrors[0]}`);
    }

    if (slug === "widget") {
      const state = await cdp.evaluate(OPEN_WIDGET);
      await sleep(500);
      const opened = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        join(OUT, `wide-${width}-widget-open.png`),
        Buffer.from(opened.data, "base64"),
      );
      widgetChecks.push({ viewport: width, ...state });
      if (!state.open) {
        problems.push(`widget @${width}: panel did not open — ${state.reason}`);
      } else {
        if (state.width < 300) problems.push(`widget @${width}: panel only ${state.width}px wide`);
        if (state.right < -1 || state.bottom < -1) {
          problems.push(`widget @${width}: panel hangs off the viewport`);
        }
      }
      if (state.open && state.brand !== "rgb(210, 31, 38)") {
        problems.push(`widget @${width}: launcher is ${state.brand}, not the product red`);
      }
    }
  }
}

cdp.close();
chrome.kill();
clearTimeout(watchdog);

const header = [
  "width",
  "page",
  "overflow px",
  "longest line px",
  "content %",
  "col count",
  "gap px",
  "errors",
];
const table = rows.map((row) =>
  [
    row.width,
    row.slug,
    row.overflow,
    Math.round(row.longestLine),
    Math.round(row.contentRatio * 100),
    row.columns,
    Math.round(row.gutter),
    row.errors.length,
  ].join(" | "),
);
console.log(header.join(" | "));
console.log(table.join("\n"));
if (widgetChecks.length) {
  console.log("\nwidget launcher:");
  for (const check of widgetChecks) {
    console.log(
      `  ${check.viewport}px  open=${check.open}  brand=${check.brand ?? "?"}  panel=${
        check.width ? `${check.width}×${check.height}` : "n/a"
      }  inset=${check.right ?? "?"}/${check.bottom ?? "?"}`,
    );
  }
}

const report = { measuredAt: new Date().toISOString(), widths: TARGETS, rows, widgetChecks, problems };
await writeFile(join(OUT, "wide-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exitCode = 1;
} else {
  console.log("\nNo layout problems at these widths.");
}

/* ── measurement, run inside the page ───────────────────────────────────── */

async function OPEN_WIDGET() {
  const host = document.querySelector("sahaj-widget");
  const root = host?.shadowRoot;
  if (!root) return { open: false, reason: "no open shadow root on <sahaj-widget>" };
  const launcher = root.querySelector(".launcher");
  if (!launcher) return { open: false, reason: "no launcher in the shadow root" };
  const brand = getComputedStyle(launcher).backgroundColor;
  launcher.click();
  await new Promise((done) => setTimeout(done, 600));
  const panel = root.querySelector(".panel");
  if (!panel) return { open: false, reason: "panel did not mount after the click", brand };
  const rect = panel.getBoundingClientRect();
  return {
    open: true,
    brand,
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    right: Math.round(window.innerWidth - rect.right),
    bottom: Math.round(window.innerHeight - rect.bottom),
  };
}

function MEASURE() {
  const doc = document.documentElement;
  const viewport = window.innerWidth;
  const overflow = Math.max(0, doc.scrollWidth - viewport);
  const offenders = [];
  if (overflow > 1) {
    for (const node of document.querySelectorAll("body *")) {
      const style = getComputedStyle(node);
      if (style.position === "fixed" || style.display === "none" || style.visibility === "hidden")
        continue;
      const rect = node.getBoundingClientRect();
      if (rect.width === 0) continue;
      if (rect.right > viewport + 1) {
        offenders.push(
          `${node.tagName.toLowerCase()}.${String(node.className || "").split(" ").filter(Boolean).slice(0, 2).join(".")}@${Math.round(rect.right)}`,
        );
      }
      if (offenders.length >= 4) break;
    }
  }

  // A line box wider than ~95 characters is hard to read; Range rects give the
  // rendered width of each line rather than the container width.
  let longestLine = 0;
  let longestOn = "";
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? "";
    if (text.length < 40) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    const style = getComputedStyle(parent);
    if (style.display === "none" || style.visibility === "hidden") continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width > longestLine) {
        longestLine = rect.width;
        longestOn = `${parent.tagName.toLowerCase()}.${String(parent.className || "").split(" ")[0]}`;
      }
    }
  }

  // Main content block: the widest child of body's first flex/grid wrapper,
  // falling back to <main>.
  const main = document.querySelector("main") ?? document.body.firstElementChild ?? document.body;
  const mainRect = main.getBoundingClientRect();
  const contentRatio = Math.min(1, mainRect.width / viewport);

  // Card grids: how many equal columns at this width, and the gap.
  let columns = 0;
  let gutter = 0;
  for (const node of document.querySelectorAll("main *")) {
    const style = getComputedStyle(node);
    if (!style.display.includes("grid")) continue;
    const count = style.gridTemplateColumns.split(" ").filter((part) => part && part !== "none").length;
    if (count >= columns) {
      columns = count;
      gutter = Number.parseFloat(style.columnGap) || 0;
    }
  }

  const header = document.querySelector("header");
  // Measure the first *rendered text* in main, not the section box: a section
  // legitimately starts at y=0 and pads down past a fixed header.
  let firstTextTop = null;
  const textWalker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let node = textWalker.nextNode(); node; node = textWalker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    const style = getComputedStyle(parent);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getClientRects()[0];
    if (!rect || rect.width === 0) continue;
    firstTextTop = rect.top;
    break;
  }
  // Only a fixed (not sticky) header can cover content at scroll top: a sticky
  // header keeps its layout row until the page scrolls.
  const headerStyle = header ? getComputedStyle(header) : null;
  const coveredByHeader = Boolean(
    header &&
      headerStyle?.position === "fixed" &&
      firstTextTop !== null &&
      header.getBoundingClientRect().bottom > firstTextTop + 2,
  );

  return {
    overflow,
    offenders,
    longestLine,
    longestOn,
    contentRatio,
    columns,
    gutter,
    coveredByHeader: Boolean(coveredByHeader),
    headerBottom: header ? Math.round(header.getBoundingClientRect().bottom) : null,
    headerPosition: headerStyle?.position ?? null,
    firstTextTop: firstTextTop === null ? null : Math.round(firstTextTop),
    scrollHeight: doc.scrollHeight,
  };
}

/* ── minimal CDP client ─────────────────────────────────────────────────── */

async function connect(url) {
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
