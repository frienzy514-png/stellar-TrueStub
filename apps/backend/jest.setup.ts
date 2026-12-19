/**
 * Jest environment setup for apps/backend — runs before any test module loads.
 *
 * The backend's config/env.ts validates required environment variables at
 * module-load time (including Firebase credentials). Without this setup file,
 * every test suite that imports *any* backend module fails immediately with
 * "Invalid environment variables".
 *
 * We set minimal valid stub values here so the schema passes validation. Real
 * Firebase initialisation (firebase-admin) is NOT performed by these stubs —
 * tests that exercise Firebase-dependent code must mock firebase-admin directly.
 *
 * Recovery-code tests: fixtures must use redacted placeholder codes (e.g.
 * "REDACTED-CODE") and must never log generated recovery codes or other
 * sensitive values to console output.
 */

process.env.NODE_ENV = "test";
process.env.PORT = "4000";

// Firebase Admin SDK stubs — satisfy Zod validation without calling Firebase
process.env.FIREBASE_ADMIN_PROJECT_ID = "test-project";
process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "test@test-project.iam.gserviceaccount.com";
process.env.FIREBASE_ADMIN_PRIVATE_KEY = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBKAQEAtest\n-----END RSA PRIVATE KEY-----\n";

// Guard: prevent accidental logging of sensitive recovery-code values in tests.
// Any console output containing a generated recovery code is redacted before it
// reaches the terminal, so test fixtures and route handlers cannot leak codes.
const SENSITIVE_PATTERNS: RegExp[] = [
  // Recovery codes are typically alphanumeric groups separated by dashes.
  /\b[A-Z0-9]{4,}(?:-[A-Z0-9]{4,}){1,}\b/g,
];

const redact = (value: unknown): unknown => {
  if (typeof value === "string") {
    return SENSITIVE_PATTERNS.reduce(
      (acc, pattern) => acc.replace(pattern, "[REDACTED]"),
      value,
    );
  }
  if (Array.isArray(value)) {
    return value.map(redact);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redact(val);
    }
    return out;
  }
  return value;
};

const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
};

console.log = (...args: unknown[]) => originalConsole.log(...args.map(redact));
console.info = (...args: unknown[]) => originalConsole.info(...args.map(redact));
console.warn = (...args: unknown[]) => originalConsole.warn(...args.map(redact));
console.error = (...args: unknown[]) => originalConsole.error(...args.map(redact));
console.debug = (...args: unknown[]) => originalConsole.debug(...args.map(redact));