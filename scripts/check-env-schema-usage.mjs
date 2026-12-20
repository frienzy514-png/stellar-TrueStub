#!/usr/bin/env node
/**
 * check-env-schema-usage.mjs
 *
 * Cross-checks every `env.SOMETHING` read in the backend against the keys
 * declared in the Zod `envSchema`, which is the sole source of the `Env` type.
 *
 * Why this exists (#526): `lib/hasura.ts` read `env.HASURA_ADMIN_SECRET` while
 * the schema only declared `HASURA_GRAPHQL_ADMIN_SECRET`. The property does not
 * exist on `Env`, so the value was always `undefined` and every Hasura request
 * threw "must be configured" even with a correct environment. A one-character
 * name mismatch in configuration is invisible in review and only shows up as a
 * runtime failure, so it is worth checking mechanically rather than by eye.
 *
 * The check is intentionally narrow:
 *   - It inspects `env.X` reads only. Direct `process.env.X` reads bypass
 *     validation entirely and are reported as advisory notes (they do not fail
 *     the run), because some of them are deliberate CLI/platform variables.
 *   - `process.env.X` is not matched as an `env.X` read, and neither is
 *     `this.env.X` on some unrelated object.
 *
 * CI (#890): this script has always caught bad reads — on 973744b it exits 1
 * and lists `env.BODY_SIZE_LIMIT` (index.ts), `env.WEBHOOK_SECRET` (health.ts,
 * deep-health.service.ts) and `env.TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY`
 * (webhooks.ts). Those reads reached `main` because the workflow was not a
 * required check and PRs were merged with it red. The workflow therefore has
 * no `paths` filter (a required check that is skipped never reports), and
 * `scripts/check-env-schema-usage.test.mjs` pins the detection of those
 * exact read shapes so a regex change cannot silently stop catching them.
 *
 * Usage:
 *   node scripts/check-env-schema-usage.mjs            # fail on mismatches
 *   node scripts/check-env-schema-usage.mjs --report   # also print a Markdown
 *                                                      # audit table for docs
 *
 * Exit codes: 0 = every `env.X` usage maps to a schema key, 1 = mismatch found
 * (or the schema could not be parsed).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const SCHEMA_PATH = "apps/backend/src/config/env.ts";
export const SRC_PATH = "apps/backend/src";
export const ENV_EXAMPLE_PATH = "apps/backend/.env.example";
export const README_PATH = "apps/backend/README.md";

/** Matches `env.SOME_KEY`, but not `process.env.SOME_KEY` or `x.env.SOME_KEY`. */
const ENV_READ_RE = /(?<![\w$.])env\.([A-Z][A-Z0-9_]*)/g;
const PROCESS_ENV_READ_RE = /process\.env\.([A-Z][A-Z0-9_]*)/g;

/**
 * Extracts the top-level keys of the `envSchema = z.object({ ... })` literal.
 * Keys are declared as two-space-indented `NAME:` properties, which matches
 * every entry in `env.ts` and avoids picking up nested object keys.
 */
export function parseEnvSchemaKeys(source) {
  const start = source.indexOf("envSchema = z.object({");
  if (start === -1) {
    throw new Error(`Could not find \`envSchema = z.object({\` in ${SCHEMA_PATH}`);
  }
  const end = source.indexOf("export type Env", start);
  if (end === -1) {
    throw new Error(`Could not find \`export type Env\` after envSchema in ${SCHEMA_PATH}`);
  }

  const body = source.slice(start, end);
  const keys = [];
  for (const match of body.matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)) {
    if (!keys.includes(match[1])) keys.push(match[1]);
  }
  return keys;
}

/**
 * Blanks out comments while preserving offsets and newlines, so a comment that
 * mentions `env.SOMETHING` (for example the explanation of an old bug) is not
 * treated as a real read. Handles line comments and block comments, and skips
 * over string and template literals so `https://` is not mistaken for a
 * comment.
 */
export function stripComments(source) {
  let result = "";
  let quote = null;
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (quote) {
      result += char;
      if (char === "\\") {
        result += next ?? "";
        index += 2;
        continue;
      }
      if (char === quote) quote = null;
      index += 1;
      continue;
    }

    if (char === "\"" || char === "'" || char === "`") {
      quote = char;
      result += char;
      index += 1;
      continue;
    }

    if (char === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") {
        result += " ";
        index += 1;
      }
      continue;
    }

    if (char === "/" && next === "*") {
      result += "  ";
      index += 2;
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        result += source[index] === "\n" ? "\n" : " ";
        index += 1;
      }
      if (index < source.length) {
        result += "  ";
        index += 2;
      }
      continue;
    }

    result += char;
    index += 1;
  }

  return result;
}

/** Recursively lists `.ts` files under `dir` (relative paths). */
export function listTypeScriptFiles(dir = SRC_PATH) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listTypeScriptFiles(path));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found.sort();
}

/**
 * Scans files for `env.X` reads and `process.env.X` reads.
 * Returns `{ usages, directReads }`, where `usages` maps a key to the list of
 * `{ file, line }` references and `directReads` is the same shape for direct
 * process access.
 */
export function collectEnvUsage(files, root = SRC_PATH) {
  const usages = new Map();
  const directReads = new Map();

  // A line that reads the same key twice (e.g. `env.X && env.X.trim()`) is
  // reported once, so the output lists each location a single time.
  const record = (map, key, location) => {
    if (!map.has(key)) map.set(key, []);
    const locations = map.get(key);
    if (locations.some(({ file, line }) => file === location.file && line === location.line)) return;
    locations.push(location);
  };

  for (const file of files) {
    const source = stripComments(readFileSync(file, "utf8"));
    source.split("\n").forEach((text, index) => {
      const line = index + 1;
      const location = { file: relative(root, file), line };
      for (const match of text.matchAll(ENV_READ_RE)) record(usages, match[1], location);
      // Tests legitimately mutate process.env to exercise configuration paths,
      // so only production code is reported as a validation bypass.
      if (!file.endsWith(".test.ts")) {
        for (const match of text.matchAll(PROCESS_ENV_READ_RE)) record(directReads, match[1], location);
      }
    });
  }

  return { usages, directReads };
}

/** Returns the `env.X` keys that are not declared in the schema, sorted. */
export function findUnknownEnvKeys(schemaKeys, usages) {
  const known = new Set(schemaKeys);
  return [...usages.keys()].filter((key) => !known.has(key)).sort();
}

/**
 * Extracts the documented variable names from a docs/example file. A key is
 * considered documented when it appears as a whole word (so `FOO` is not
 * satisfied by `FOO_BAR`).
 */
export function findDocumentedKeys(source, keys) {
  const documented = new Set();
  for (const key of keys) {
    const re = new RegExp(`(?<![A-Z0-9_])${key}(?![A-Z0-9_])`);
    if (re.test(source)) documented.add(key);
  }
  return documented;
}

/**
 * Returns the schema keys that are missing from the given docs/example files.
 * `docs` is a list of `{ path, source }` entries; the result maps each missing
 * key to the list of paths it is absent from.
 */
export function findUndocumentedKeys(schemaKeys, docs) {
  const missing = new Map();
  for (const { path, source } of docs) {
    const documented = findDocumentedKeys(source, schemaKeys);
    for (const key of schemaKeys) {
      if (documented.has(key)) continue;
      if (!missing.has(key)) missing.set(key, []);
      missing.get(key).push(path);
    }
  }
  return missing;
}

function formatLocations(locations) {
  return locations.map(({ file, line }) => `    ${file}:${line}`).join("\n");
}

export function buildMarkdownReport(schemaKeys, usages, directReads) {
  const lines = [
    "| Variable | Referenced as `env.X` | Where |",
    "| --- | --- | --- |",
  ];
  for (const key of schemaKeys) {
    const locations = usages.get(key) ?? [];
    const files = [...new Set(locations.map(({ file }) => file))].sort();
    lines.push(
      `| \`${key}\` | ${locations.length} | ${files.map((file) => `\`${file}\``).join(", ") || "—"} |`
    );
  }

  const directKeys = [...directReads.keys()].sort();
  if (directKeys.length > 0) {
    lines.push("", "| Direct `process.env` read (bypasses validation) | Where |", "| --- | --- |");
    for (const key of directKeys) {
      const files = [...new Set(directReads.get(key).map(({ file }) => file))].sort();
      lines.push(`| \`${key}\` | ${files.map((file) => `\`${file}\``).join(", ")} |`);
    }
  }
  return lines.join("\n");
}

function main(argv) {
  const schemaSource = readFileSync(SCHEMA_PATH, "utf8");
  const schemaKeys = parseEnvSchemaKeys(schemaSource);
  const files = listTypeScriptFiles(SRC_PATH);
  const { usages, directReads } = collectEnvUsage(files);
  const unknown = findUnknownEnvKeys(schemaKeys, usages);

  console.log(
    `env schema audit (#526): ${schemaKeys.length} schema keys, ` +
      `${usages.size} distinct env.X keys read across ${files.length} files`
  );

  if (argv.includes("--report")) {
    console.log("");
    console.log(buildMarkdownReport(schemaKeys, usages, directReads));
  }

  const directKeys = [...directReads.keys()].sort();
  if (directKeys.length > 0) {
    console.log("");
    console.log("Advisory — direct process.env reads (not validated by the schema):");
    for (const key of directKeys) {
      console.log(`  - ${key}\n${formatLocations(directReads.get(key))}`);
    }
  }

  // Docs sync check (#782): every validated env var must be documented in
  // `.env.example` and the backend README. Runs by default; `--no-docs` skips it.
  const docsMissing = new Map();
  if (!argv.includes("--no-docs")) {
    const docs = [
      { path: ENV_EXAMPLE_PATH, source: readFileSync(ENV_EXAMPLE_PATH, "utf8") },
      { path: README_PATH, source: readFileSync(README_PATH, "utf8") },
    ];
    for (const [key, paths] of findUndocumentedKeys(schemaKeys, docs)) {
      docsMissing.set(key, paths);
    }
  }

  let failed = false;

  if (unknown.length > 0) {
    failed = true;
    console.error("");
    console.error("FAIL: env.X usage does not exist in envSchema (it is always undefined at runtime):");
    for (const key of unknown) {
      console.error(`  - env.${key}\n${formatLocations(usages.get(key))}`);
    }
    console.error("");
    console.error(
      `Fix the reference, or declare the key in ${SCHEMA_PATH} and document it in ${ENV_EXAMPLE_PATH}.`
    );
  }

  if (docsMissing.size > 0) {
    failed = true;
    console.error("");
    console.error("FAIL: envSchema keys are missing from docs/examples:");
    for (const key of [...docsMissing.keys()].sort()) {
      console.error(`  - ${key} (missing from ${docsMissing.get(key).join(", ")})`);
    }
    console.error("");
    console.error(
      `Document every validated env var in ${ENV_EXAMPLE_PATH} and ${README_PATH}.`
    );
  }

  if (!failed) {
    console.log("");
    console.log("OK: every env.X usage corresponds to a key in envSchema.");
    if (!argv.includes("--no-docs")) {
      console.log("OK: every envSchema key is documented in .env.example and README.md.");
    }
    return 0;
  }

  return 1;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`env schema audit could not run: ${error.message}`);
    process.exitCode = 1;
  }
}
