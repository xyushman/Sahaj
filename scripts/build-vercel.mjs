#!/usr/bin/env node
/**
 * Build the static frontends for Vercel as one output directory:
 *
 *   /                 apps/web      (product SPA and workspace)
 *   /console/         apps/admin    (operations console, Vite base /console/)
 *   /sahaj-widget.js  packages/widget (embeddable web component)
 *
 * The Fastify API and worker stay on a persistent host. The frontends call it
 * directly through VITE_API_BASE, so no serverless functions are involved and
 * SSE never passes through a proxy.
 */
import { execSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist");

const missingEnv = ["VITE_API_BASE", "VITE_SAHAJ_KEY"].filter((name) => !process.env[name]?.trim());
if (missingEnv.length > 0) {
  throw new Error(
    `Missing build environment: ${missingEnv.join(", ")}. Set VITE_API_BASE to the public HTTPS API origin and VITE_SAHAJ_KEY to the deployment site key.`,
  );
}

const demoToken = process.env.VITE_DEMO_ADMIN_TOKEN?.trim();
if (demoToken) {
  console.warn(
    "Demo unlock is ON: the console bundle contains the deployment admin token. Use only for a demo build and rotate the token afterwards.",
  );
}

// Force production mode so Vite never bakes dev-only fallbacks into a bundle.
const env = { ...process.env, NODE_ENV: "production" };

rmSync(out, { recursive: true, force: true });

for (const filter of ["@sahaj/web", "@sahaj/admin", "@sahaj/widget"]) {
  execSync(`pnpm --filter ${filter} build`, { cwd: root, stdio: "inherit", env });
}

function copyDirContents(src, dest) {
  if (!existsSync(src)) {
    throw new Error(`Missing build output: ${path.relative(root, src)}`);
  }
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    cpSync(path.join(src, entry), path.join(dest, entry), { recursive: true });
  }
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const webDist = path.join(root, "apps/web/dist");
const adminDist = path.join(root, "apps/admin/dist");
const widgetScript = path.join(root, "packages/widget/dist/sahaj-widget.js");

copyDirContents(webDist, out);
copyDirContents(adminDist, path.join(out, "console"));
if (!existsSync(widgetScript)) {
  throw new Error("Missing build output: packages/widget/dist/sahaj-widget.js");
}
copyFileSync(widgetScript, path.join(out, "sahaj-widget.js"));

const apiBase = process.env.VITE_API_BASE.trim().replace(/\/+$/, "");
const siteKey = process.env.VITE_SAHAJ_KEY.trim();
const playgroundTemplate = readFileSync(path.join(root, "scripts/widget-playground.html"), "utf8");
const playground = playgroundTemplate
  .replaceAll("__API_BASE__", escapeHtml(apiBase))
  .replaceAll("__SITE_KEY__", escapeHtml(siteKey));
if (playground.includes("__API_BASE__") || playground.includes("__SITE_KEY__")) {
  throw new Error("Widget playground template has unreplaced placeholders");
}
mkdirSync(path.join(out, "widget"), { recursive: true });
writeFileSync(path.join(out, "widget/index.html"), playground);

const required = ["index.html", "console/index.html", "sahaj-widget.js", "widget/index.html"];
const missing = required.filter((file) => !existsSync(path.join(out, file)));
if (missing.length > 0) {
  throw new Error(`Vercel build is missing: ${missing.join(", ")}`);
}

console.log(`Vercel frontend bundle ready at dist/ (${required.join(", ")}).`);
