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
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
import { launchChrome } from "./lib/cdp.mjs";

const WIDTHS = process.argv.slice(2).map(Number).filter(Boolean);
const TARGETS = WIDTHS.length ? WIDTHS : [375, 768, 1440, 1920];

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

/** Phone portrait, tablet 4:3, desktop 16:9. */
function viewportHeight(width) {
  if (width <= 480) return 812;
  if (width <= 1024) return Math.round((width * 4) / 3);
  return Math.round(width * 0.5625);
}

const { cdp, chrome } = await launchChrome({
  port: 9333,
  profilePrefix: "sahaj-qa",
  extraArgs: ["--hide-scrollbars"],
});

// A hung CDP call must not cost the whole run.
const watchdog = setTimeout(
  () => {
    console.error("qa-wide: no result after 6 minutes; stopping");
    chrome.kill();
    process.exit(2);
  },
  6 * 60 * 1000,
);
watchdog.unref();

const rows = [];
const widgetChecks = [];
const problems = [];

for (const width of TARGETS) {
  for (const [slug, url] of PAGES) {
    process.stderr.write(`  ${width} ${slug}\n`);
    const before = cdp.errors.length;
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: viewportHeight(width),
      deviceScaleFactor: 1,
      // Real touch layout: phones get the touch viewport, desktops keep hover.
      mobile: width <= 480,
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
      problems.push(
        `${slug} @${width}: ${measured.overflow}px horizontal overflow — ${measured.offenders.join(", ")}`,
      );
    }
    if (measured.longestLine > 980) {
      problems.push(
        `${slug} @${width}: text line ${Math.round(measured.longestLine)}px is too wide to read`,
      );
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
      problems.push(
        `${slug} @${width}: ${newErrors.length} console/network error(s): ${newErrors[0]}`,
      );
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

const report = {
  measuredAt: new Date().toISOString(),
  widths: TARGETS,
  rows,
  widgetChecks,
  problems,
};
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
          `${node.tagName.toLowerCase()}.${String(node.className || "")
            .split(" ")
            .filter(Boolean)
            .slice(0, 2)
            .join(".")}@${Math.round(rect.right)}`,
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
    const count = style.gridTemplateColumns
      .split(" ")
      .filter((part) => part && part !== "none").length;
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
