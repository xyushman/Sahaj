import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Windows fallback for sandboxes that cannot traverse directory junctions.
 *
 * pnpm links workspace packages with junctions. When those cannot be read,
 * mirror the package sources into root `node_modules/@sahaj/*` instead, which
 * Node, tsc, Vite and tsx resolve by walking up the tree.
 *
 * Run after changing a workspace package's public surface:
 *   node scripts/sync-workspace.mjs
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packages = ["types", "ai", "corpus", "eval", "guard", "widget"];

for (const name of packages) {
  const source = join(root, "packages", name);
  const target = join(root, "node_modules", "@sahaj", name);
  if (!existsSync(join(source, "package.json"))) continue;

  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, {
    recursive: true,
    filter: (path) => {
      const normalized = path.replaceAll("\\", "/");
      return (
        !normalized.includes("/node_modules") &&
        !normalized.includes("/.turbo") &&
        !normalized.includes("/dist/")
      );
    },
  });
  console.log(`synced @sahaj/${name}`);
}
