import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataset } from "./index";
import {
  buildHumanEvalArtifacts,
  parseRatingsCsv,
  parseRatingsJsonl,
  renderRatingsTemplate,
  scoreHumanEval,
  HUMAN_EVAL_VERSION,
  type HumanAnswerKey,
  type HumanEvalReport,
  type RawHumanRating,
} from "./human";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DATASET_PATH = join(ROOT, "packages", "eval", "data", "bench.jsonl");
const REPORT_PATH = join(ROOT, "benchmarks", "eval", "sahaj-bench-v2.json");
const HUMAN_DIR = join(ROOT, "benchmarks", "human-eval");

interface CliArgs {
  command: string;
  flags: Set<string>;
  values: Map<string, string>;
}

function parseArgs(argv: string[]): CliArgs {
  const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "score";
  const rest = command === argv[0] ? argv.slice(1) : argv;
  const flags = new Set<string>();
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    if (!token.startsWith("--")) continue;
    const equals = token.indexOf("=");
    if (equals > 2) {
      values.set(token.slice(2, equals), token.slice(equals + 1));
    } else if (rest[index + 1] && !rest[index + 1]!.startsWith("--")) {
      values.set(token.slice(2), rest[index + 1]!);
      index += 1;
    } else {
      flags.add(token.slice(2));
    }
  }
  return { command, flags, values };
}

function outputDir(args: CliArgs): string {
  const custom = args.values.get("out-dir");
  return custom ? resolve(custom) : HUMAN_DIR;
}

async function readRatingsDir(ratingsDir: string): Promise<RawHumanRating[]> {
  let names: string[] = [];
  try {
    names = (await readdir(ratingsDir)).sort();
  } catch {
    return [];
  }
  const raw: RawHumanRating[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".jsonl")) continue;
    const text = await readFile(join(ratingsDir, name), "utf8");
    const parsed = lower.endsWith(".csv") ? parseRatingsCsv(text) : parseRatingsJsonl(text);
    raw.push(...parsed);
  }
  return raw;
}

async function evaluate(outDir: string): Promise<void> {
  const keyPath = join(outDir, "answer-key.json");
  let answerKey: HumanAnswerKey;
  try {
    answerKey = JSON.parse(await readFile(keyPath, "utf8")) as HumanAnswerKey;
  } catch {
    throw new Error(`No answer key at ${keyPath}. Run pnpm human:sample after pnpm bench:quality.`);
  }
  const raw = await readRatingsDir(join(outDir, "ratings"));
  const { report, errors, warnings } = scoreHumanEval(raw, answerKey);
  if (errors.length > 0) {
    console.error(`Human ratings have ${errors.length} validation error(s):`);
    for (const error of errors.slice(0, 60)) console.error(` - ${error}`);
    if (errors.length > 60) console.error(` … and ${errors.length - 60} more`);
    process.exitCode = 1;
    return;
  }
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  const reportPath = join(outDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  printSummary(report, reportPath);
}

function printSummary(report: HumanEvalReport, reportPath: string): void {
  const relativePath = reportPath.startsWith(ROOT)
    ? reportPath.slice(ROOT.length).replaceAll("\\", "/")
    : reportPath;
  if (report.status === "pending") {
    console.log(
      `Human evaluation pending: no ratings in the ratings folder. Wrote ${relativePath} with null human scores.`,
    );
    return;
  }
  console.log(
    `Human evaluation ${report.status}: ${report.raters.length} rater(s), ${report.totalRatings}/${report.sampleSize * report.raters.length} ratings.`,
  );
  for (const [dimension, entry] of Object.entries(report.dimensions)) {
    if (entry.mean === null) continue;
    const kappa = entry.meanKappa === null ? "n/a" : entry.meanKappa.toFixed(3);
    const weighted = entry.meanWeightedKappa === null ? "n/a" : entry.meanWeightedKappa.toFixed(3);
    console.log(
      `  ${dimension.padEnd(11)} mean ${entry.mean.toFixed(2)}  mean κ ${kappa}  weighted κ ${weighted}`,
    );
  }
  if (report.correlation.spearman !== null) {
    console.log(
      `  Spearman(human correctness, automated completeness) = ${report.correlation.spearman.toFixed(3)} (n=${report.correlation.n})`,
    );
  }
  console.log(`Wrote ${relativePath}`);
}

async function build(args: CliArgs): Promise<void> {
  const outDir = outputDir(args);
  const reportFile = args.values.get("report") ? resolve(args.values.get("report")!) : REPORT_PATH;
  const existingSample = join(outDir, "sample.json");
  let sampleExists = true;
  try {
    await readFile(existingSample, "utf8");
  } catch {
    sampleExists = false;
  }
  const existingRatings = await readRatingsDir(join(outDir, "ratings"));
  if (!args.flags.has("force") && (sampleExists || existingRatings.length > 0)) {
    throw new Error(
      `${outDir} already has a sample or ratings. Re-run with --force only if you accept that ratings for the old sample would become invalid.`,
    );
  }

  const dataset = await loadDataset(DATASET_PATH);
  const report = JSON.parse(await readFile(reportFile, "utf8")) as {
    datasetVersion: string;
    gitSha: string;
    cases: Parameters<typeof buildHumanEvalArtifacts>[1]["cases"];
  };
  const seedValue = args.values.get("seed");
  const seed = seedValue === undefined ? undefined : Number(seedValue);
  if (seedValue !== undefined && (!Number.isInteger(seed) || seed! < 0)) {
    throw new Error("--seed must be a non-negative integer");
  }
  const artifacts = buildHumanEvalArtifacts(dataset, report, { seed });
  await mkdir(join(outDir, "ratings"), { recursive: true });
  await writeFile(join(outDir, "sample.json"), `${JSON.stringify(artifacts.packet, null, 2)}\n`);
  await writeFile(
    join(outDir, "answer-key.json"),
    `${JSON.stringify(artifacts.answerKey, null, 2)}\n`,
  );
  for (const [name, content] of Object.entries(artifacts.templates)) {
    await writeFile(join(outDir, name), content);
  }
  const blindCount = artifacts.answerKey.items.length;
  console.log(
    `${HUMAN_EVAL_VERSION}: wrote blind sample of ${blindCount} cases (${artifacts.selection.perLanguage} per language, seed ${artifacts.selection.seed}).`,
  );
  console.log(
    `Packet: ${join(outDir, "sample.json")}; answer key: ${join(outDir, "answer-key.json")}; templates: ${Object.keys(artifacts.templates).join(", ")}.`,
  );
  console.log("Old automated scores stay in answer-key.json; raters only see sample.json.");
}

async function template(args: CliArgs): Promise<void> {
  const outDir = outputDir(args);
  const raterId = args.values.get("rater")?.trim();
  if (!raterId) throw new Error("Pass --rater <id>, for example --rater rater-4");
  const answerKey = JSON.parse(
    await readFile(join(outDir, "answer-key.json"), "utf8"),
  ) as HumanAnswerKey;
  const content = renderRatingsTemplate(
    raterId,
    answerKey.items.map((item) => item.blindId),
  );
  const out = args.values.get("out")
    ? resolve(args.values.get("out")!)
    : join(outDir, `template-${basename(raterId)}.csv`);
  await writeFile(out, content);
  console.log(`Wrote ${out} for ${raterId} (${answerKey.items.length} rows).`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "build":
      await build(args);
      await evaluate(outputDir(args));
      break;

    case "score":
      await evaluate(outputDir(args));
      break;
    case "template":
      await template(args);
      break;
    default:
      throw new Error(`Unknown command "${args.command}". Use build, score or template.`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
