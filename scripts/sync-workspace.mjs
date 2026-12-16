import { cpSync, existsSync, lstatSync, readdirSync, rmSync, unlinkSync } from "node:fs";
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

// pnpm recreates package-local @sahaj junctions on every install in this
// environment, and Windows then refuses to traverse them. Drop the links so
// resolution falls through to the mirrored copies below.
for (const group of ["apps", "packages"]) {
  const groupDir = join(root, group);
  if (!existsSync(groupDir)) continue;
  for (const name of readdirSync(groupDir)) {
    const linkDir = join(groupDir, name, "node_modules", "@sahaj");
    if (!existsSync(linkDir)) continue;
    for (const link of readdirSync(linkDir)) {
      const path = join(linkDir, link);
      try {
        if (lstatSync(path).isSymbolicLink()) unlinkSync(path);
      } catch {
        // A real directory is not ours to remove.
      }
    }
  }
}

const workspaces = [
  ...["types", "ai", "corpus", "eval", "guard", "widget"].map((name) => ({
    name,
    from: "packages",
  })),
  // The worker imports @sahaj/api/ai, so the API source needs the same mirror.
  { name: "api", from: "apps" },
];

for (const { name, from } of workspaces) {
  const source = join(root, from, name);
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
