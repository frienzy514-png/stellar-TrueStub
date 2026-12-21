/**
 * Regression tests for scripts/check-env-schema-usage.mjs (#890).
 *
 * Uses only the Node.js built-in test runner, so it needs no dependency
 * install:  node --test scripts/check-env-schema-usage.test.mjs
 *
 * The fixtures copy the exact read shapes that reached `main` undeclared:
 *   - `const bodySizeLimit = env.BODY_SIZE_LIMIT;`               (index.ts)
 *   - `env.WEBHOOK_SECRET && env.WEBHOOK_SECRET.trim()...`       (routes/health.ts)
 *   - `return Boolean(env.WEBHOOK_SECRET);`                      (services/deep-health.service.ts)
 *   - `env.TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY,` in an array (routes/webhooks.ts)
 * If a future change to the matcher or the comment stripper stops detecting
 * any of them, this test fails before the guard silently goes blind.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  collectEnvUsage,
  findUnknownEnvKeys,
  parseEnvSchemaKeys,
  stripComments,
} from "./check-env-schema-usage.mjs";

const SCHEMA_FIXTURE = `
import { z } from "zod";

export const envSchema = z.object({
  PORT: z.string().optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  TRUSTLESS_WORK_WEBHOOK_SECRET: z.string().min(1).optional(),
  DATABASE_URL: z.string().url().optional(),
});

export type Env = z.infer<typeof envSchema>;
`;

const SOURCE_FIXTURES = {
  "index.ts": `
import { env } from "./config/env";
// #798 — body size limit; a comment mentioning env.COMMENTED_OUT is ignored.
export function createApp() {
  const bodySizeLimit = env.BODY_SIZE_LIMIT;
  return { port: env.PORT, bodySizeLimit };
}
`,
  "routes/health.ts": `
import { env } from "../config/env";
/** Readiness check; see https://example.com/docs for details. */
const webhookConfigured = Boolean(
  env.WEBHOOK_SECRET && env.WEBHOOK_SECRET.trim().length > 0
);
`,
  "services/deep-health.service.ts": `
import { env } from "../config/env";
const QUERY = "query HealthCheck { __typename }";
function isWebhookVerificationConfigured(): boolean {
  return Boolean(env.WEBHOOK_SECRET);
}
`,
  "routes/webhooks.ts": `
import { env } from "../config/env";
/**
 * Trustless Work's escrow status webhook.
 */
const secrets = [
    env.TRUSTLESS_WORK_WEBHOOK_SECRET,
    env.TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY,
  ].filter(Boolean);
const label = \`outcome=\${process.env.NODE_ENV}\`;
`,
};

function withFixtureTree(run) {
  const root = mkdtempSync(join(tmpdir(), "env-schema-check-"));
  try {
    const files = [];
    for (const [relativePath, source] of Object.entries(SOURCE_FIXTURES)) {
      const path = join(root, relativePath);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, source);
      files.push(path);
    }
    return run(root, files.sort());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("flags BODY_SIZE_LIMIT, WEBHOOK_SECRET and TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY (#890)", () => {
  withFixtureTree((root, files) => {
    const schemaKeys = parseEnvSchemaKeys(SCHEMA_FIXTURE);
    const { usages } = collectEnvUsage(files, root);
    const unknown = findUnknownEnvKeys(schemaKeys, usages);

    assert.deepEqual(unknown, [
      "BODY_SIZE_LIMIT",
      "TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY",
      "WEBHOOK_SECRET",
    ]);
  });
});

test("reports every file that reads an undeclared key, once per line", () => {
  withFixtureTree((root, files) => {
    const { usages } = collectEnvUsage(files, root);

    assert.deepEqual(
      usages.get("WEBHOOK_SECRET").map(({ file }) => file),
      [join("routes", "health.ts"), join("services", "deep-health.service.ts")]
    );
    assert.equal(usages.get("BODY_SIZE_LIMIT")[0].file, "index.ts");
    assert.equal(
      usages.get("TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY")[0].file,
      join("routes", "webhooks.ts")
    );
  });
});

test("ignores env reads inside comments and process.env reads", () => {
  withFixtureTree((root, files) => {
    const { usages } = collectEnvUsage(files, root);
    assert.equal(usages.has("COMMENTED_OUT"), false);
    assert.equal(usages.has("NODE_ENV"), false);
  });
});

test("declared keys are not reported", () => {
  withFixtureTree((root, files) => {
    const schemaKeys = parseEnvSchemaKeys(SCHEMA_FIXTURE);
    const { usages } = collectEnvUsage(files, root);
    const unknown = findUnknownEnvKeys(schemaKeys, usages);
    assert.equal(unknown.includes("PORT"), false);
    assert.equal(unknown.includes("TRUSTLESS_WORK_WEBHOOK_SECRET"), false);
  });
});

test("stripComments keeps URLs inside strings and blanks real comments", () => {
  const stripped = stripComments('const u = "https://x.test"; // env.HIDDEN\n');
  assert.match(stripped, /https:\/\/x\.test/);
  assert.doesNotMatch(stripped, /env\.HIDDEN/);
});
