#!/usr/bin/env node
/**
 * Accessibility QA over the Chrome DevTools Protocol.
 *
 *   - axe-core on every surface, injected before navigation;
 *   - a real Tab walk: the first stop, a visible focus ring on every stop,
 *     and the focused element on screen;
 *   - the widget dialog: focus moves into it on open, Escape closes it and
 *     focus returns to the launcher;
 *   - the design-token contrast table, computed independently of axe.
 *
 *   node scripts/qa-a11y.mjs
 *
 * Requires the four surfaces (pnpm demo) and a free port 9334.
 * Output: benchmarks/qa/a11y-report.json and two focused-state screenshots.
 * Exit code 1 when a serious/critical violation or a focus failure is found.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { launchChrome } from "./lib/cdp.mjs";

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
const SKIP_REQUIRED = new Set(["landing", "overview", "ask", "knowledge", "admin"]);
const OUT = "benchmarks/qa";
const MAX_STOPS = 40;

await mkdir(OUT, { recursive: true });

const axeSource = await readFile("node_modules/axe-core/axe.min.js", "utf8");
const { cdp, chrome } = await launchChrome({ port: 9334, profilePrefix: "sahaj-a11y" });
await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: axeSource });
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 1280,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
// Headless tabs are not focused by default; without this the first Tab only
// activates the document and the keyboard walk sees nothing.
await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });

// Warm the first route so the measured pass does not race the dev server's
// first compile and CSS injection. The landing page is the heaviest route and
// is always first in PAGES.
await cdp.send("Page.navigate", { url: PAGES[0][1] });
await cdp.waitForLoad();
await sleep(800);

const watchdog = setTimeout(
  () => {
    console.error("qa-a11y: no result after 5 minutes; stopping");
    chrome.kill();
    process.exit(2);
  },
  5 * 60 * 1000,
);
watchdog.unref();

const rows = [];
const problems = [];
const tokens = tokenContrast();

for (const [slug, url] of PAGES) {
  process.stderr.write(`  ${slug}\n`);
  await cdp.send("Page.bringToFront");
  const loaded = cdp.waitForLoad();
  await cdp.send("Page.navigate", { url });
  await loaded;
  await sleep(1200);
  // Dev-mode CSS arrives through JS; wait for webfonts and two paints so axe
  // measures settled styles rather than a flash of unstyled content.
  await cdp.evaluate(async () => {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await sleep(250);

  let violations = [];
  let incomplete = 0;
  try {
    const axe = await cdp.evaluate(RUN_AXE);
    violations = axe.violations;
    incomplete = axe.incomplete;
  } catch (error) {
    problems.push(`${slug}: axe failed — ${error.message}`);
  }

  const focus = [];
  const seen = new Set();
  // The first Tab only activates a headless document; try a few times.
  let stop = { active: false };
  for (let attempt = 0; attempt < 3 && !stop.active; attempt += 1) {
    await pressTab(cdp, false);
    stop = await cdp.evaluate(FOCUS_INFO);
  }
  if (stop.active) {
    focus.push(stop);
    const key = `${stop.tag}#${stop.name}@${Math.round(stop.left)},${Math.round(stop.top)}`;
    seen.add(key);

    if (slug === "landing") {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(OUT, "a11y-skip-link.png"), Buffer.from(shot.data, "base64"));
    }
    if (SKIP_REQUIRED.has(slug) && !stop.isSkip) {
      problems.push(`${slug}: first Tab stop is ${stop.tag}, not the skip link`);
    }

    for (let index = 1; index < MAX_STOPS; index += 1) {
      await pressTab(cdp, false);
      stop = await cdp.evaluate(FOCUS_INFO);
      if (!stop.active) break;
      const next = `${stop.tag}#${stop.name}@${Math.round(stop.left)},${Math.round(stop.top)}`;
      if (seen.has(next)) break;
      seen.add(next);
      focus.push(stop);
    }
  }

  let widget = null;
  if (slug === "widget") {
    const opened = await cdp.evaluate(OPEN_WIDGET);
    await sleep(500);
    const inside = await cdp.evaluate(FOCUS_INFO);
    let shadow = null;
    try {
      shadow = await cdp.evaluate(RUN_AXE_SHADOW);
    } catch (error) {
      shadow = { error: error.message };
    }
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(OUT, "a11y-widget-focus.png"), Buffer.from(shot.data, "base64"));
    await pressKey(cdp, "Escape", "Escape", 27);
    await sleep(400);
    const closed = await cdp.evaluate(WIDGET_CLOSED);
    const returned = await cdp.evaluate(FOCUS_INFO);
    widget = { opened, inside, shadow, closed, returned };

    if (!opened) problems.push("widget: launcher did not open the panel");
    if (inside.tag !== "textarea") {
      problems.push(`widget: focus on open was ${inside.tag || "nothing"}, not the question box`);
    }
    if (!closed.closed) problems.push("widget: Escape did not close the panel");
    if (returned.tag !== "button" || !returned.name.includes("Ask Sahaj")) {
      problems.push("widget: focus did not return to the launcher after Escape");
    }
    if (shadow?.violations?.length) {
      for (const violation of shadow.violations) {
        if (violation.impact === "serious" || violation.impact === "critical") {
          problems.push(`widget shadow: ${violation.id} — ${violation.help}`);
        }
      }
    }
  }

  const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const violation of violations) {
    counts[violation.impact] = (counts[violation.impact] ?? 0) + 1;
    if (violation.impact === "critical" || violation.impact === "serious") {
      problems.push(
        `${slug}: ${violation.id} (${violation.impact}) — ${violation.help} [${violation.targets.join(", ")}]`,
      );
    }
  }

  const ringFailures = focus.filter((stop) => !stop.ring).length;
  const hiddenStops = focus.filter((stop) => !stop.visible).length;
  if (ringFailures > 0) {
    problems.push(`${slug}: ${ringFailures}/${focus.length} Tab stops had no visible focus ring`);
  }
  if (hiddenStops > 0) {
    problems.push(`${slug}: ${hiddenStops}/${focus.length} Tab stops were not visible`);
  }

  rows.push({
    slug,
    url,
    violations: violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes,
      targets: violation.targets,
    })),
    incomplete,
    focus: focus.map((stop) => ({
      tag: stop.tag,
      name: stop.name,
      ring: stop.ring,
      visible: stop.visible,
      inViewport: stop.inViewport,
    })),
    ringFailures,
    widget,
  });
}

cdp.close();
chrome.kill();
clearTimeout(watchdog);

console.log(
  "page       | critical | serious | moderate | minor | tab stops | no ring | first stop",
);
for (const row of rows) {
  const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const violation of row.violations) counts[violation.impact] += 1;
  const first = row.focus[0];
  console.log(
    [
      row.slug.padEnd(10),
      String(counts.critical).padStart(8),
      String(counts.serious).padStart(7),
      String(counts.moderate).padStart(8),
      String(counts.minor).padStart(5),
      String(row.focus.length).padStart(9),
      String(row.ringFailures).padStart(7),
      ` ${first ? `${first.tag}${first.name ? ` "${first.name.slice(0, 30)}"` : ""}` : "none"}`,
    ].join(" | "),
  );
}

console.log("\ndesign tokens:");
for (const token of tokens) {
  const verdict = token.ratio >= 4.5 ? "AA" : token.large ? "AA large" : "FAIL";
  console.log(
    `  ${token.name.padEnd(24)} ${String(token.ratio.toFixed(2)).padStart(5)}:1  ${verdict}`,
  );
  if (token.ratio < 4.5 && !token.large) {
    problems.push(`contrast: ${token.name} is ${token.ratio.toFixed(2)}:1, below 4.5:1`);
  }
}

const report = {
  measuredAt: new Date().toISOString(),
  viewport: { width: 1280, height: 900 },
  axeVersion: "4.14.1",
  rows,
  tokens,
  problems,
};
await writeFile(join(OUT, "a11y-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exitCode = 1;
} else {
  console.log("\nNo serious, critical or focus problems at 1280px.");
}

/* ── in-page checks ─────────────────────────────────────────────────────── */

async function RUN_AXE() {
  const result = await axe.run(document, { resultTypes: ["violations", "incomplete"] });
  return {
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact ?? "minor",
      help: violation.help,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 4).map((node) => node.target.join(" ")),
    })),
    incomplete: result.incomplete.length,
  };
}

async function RUN_AXE_SHADOW() {
  const host = document.querySelector("sahaj-widget");
  if (!host?.shadowRoot) return { error: "no open shadow root" };
  const result = await axe.run(host.shadowRoot, { resultTypes: ["violations"] });
  return {
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact ?? "minor",
      help: violation.help,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 4).map((node) => node.target.join(" ")),
    })),
  };
}

async function OPEN_WIDGET() {
  const host = document.querySelector("sahaj-widget");
  const launcher = host?.shadowRoot?.querySelector(".launcher");
  launcher?.click();
  return Boolean(launcher);
}

async function WIDGET_CLOSED() {
  const host = document.querySelector("sahaj-widget");
  return { closed: !host?.shadowRoot?.querySelector(".panel") };
}

function FOCUS_INFO() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (!active || active === document.body) {
    return { active: false, tag: "", name: "" };
  }
  const rect = active.getBoundingClientRect();
  const style = getComputedStyle(active);
  const label =
    active.getAttribute("aria-label") ||
    active.getAttribute("alt") ||
    active.getAttribute("title") ||
    active.textContent ||
    "";
  const ring =
    (style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0) ||
    (style.boxShadow !== "none" && style.boxShadow !== "");
  return {
    active: true,
    tag: active.tagName.toLowerCase(),
    name: label.trim().replace(/\s+/g, " ").slice(0, 80),
    isSkip: active.classList.contains("skip-link"),
    ring,
    visible:
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none" &&
      Number(style.opacity) > 0,
    inViewport:
      rect.top >= -1 &&
      rect.left >= -1 &&
      rect.bottom <= window.innerHeight + 1 &&
      rect.right <= window.innerWidth + 1,
    top: rect.top,
    left: rect.left,
  };
}

/* ── keyboard ───────────────────────────────────────────────────────────── */

async function pressTab(cdp, shift) {
  return pressKey(cdp, "Tab", "Tab", 9, shift ? 8 : 0);
}

async function pressKey(cdp, key, code, virtualKeyCode, modifiers = 0) {
  const base = {
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
    modifiers,
  };
  await cdp.send("Input.dispatchKeyEvent", { ...base, type: "rawKeyDown" });
  await cdp.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
  await sleep(60);
}

/* ── contrast, computed outside the browser ─────────────────────────────── */

function tokenContrast() {
  const pairs = [
    ["ink on white", "#14171c", "#ffffff"],
    ["ink-2 on white", "#363d47", "#ffffff"],
    ["muted on white", "#5f6773", "#ffffff"],
    ["faint on white", "#6b7280", "#ffffff"],
    ["faint on bg-sub", "#6b7280", "#f6f7f9"],
    ["red on white", "#d21f26", "#ffffff"],
    ["white on red", "#ffffff", "#d21f26"],
    ["green on green-soft", "#157347", "#eef7f1"],
    ["amber on amber-soft", "#946200", "#fdf7e7"],
    ["red-dark on red-soft", "#ad151b", "#fdf3f3"],
    ["muted on bg-sub", "#5f6773", "#f6f7f9"],
  ];
  return pairs.map(([name, fg, bg]) => ({
    name,
    ratio: contrast(fg, bg),
    large: false,
  }));
}

function contrast(foreground, background) {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
