import { promises as fs } from 'fs';
import path from 'path';
import { Pool, PoolClient } from 'pg';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { getPool } from '../lib/postgres';
import {
  buildAuditRecord,
  diffMigrations,
  readAppliedMigrations,
  writeMigrationAudit,
} from './migrationAudit';

/**
 * SQL migration runner (issue #790).
 *
 * Applies plain `.sql` files from `src/db/migrations/` in filename order,
 * tracking applied migrations in a `schema_migrations` table so that re-runs
 * are safe: already-applied migrations are skipped.
 *
 * Usage:
 *
 *   yarn migrate:sql                 # apply all pending migrations
 *   yarn migrate:sql --dry-run       # list what would be applied
 *   yarn migrate:sql --status        # show applied/pending migrations
 *   yarn migrate:sql --dir <path>    # override migrations directory
 *
 * Each migration runs inside its own transaction; if a migration fails, it is
 * rolled back and the runner stops, leaving the tracking table consistent.
 */

const TRACKING_TABLE = 'schema_migrations';
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');

export interface SqlMigration {
  /** Filename, e.g. "1700000000000_create_users.sql". */
  name: string;
  /** Absolute path to the migration file. */
  filePath: string;
}

export interface RunMigrationsOptions {
  /** Directory containing `.sql` migration files. */
  migrationsDir?: string;
  /** List pending migrations without applying them. */
  dryRun?: boolean;
  /** Print applied/pending status and exit without applying. */
  status?: boolean;
  /** Optional audit options forwarded to the migration audit log. */
  audit?: {
    releaseVersion?: string;
    environment?: string;
    logFile?: string;
    note?: string;
    skipDatabase?: boolean;
    skipFile?: boolean;
  };
}

export interface RunMigrationsResult {
  applied: string[];
  skipped: string[];
  pending: string[];
}

/**
 * Idempotently create the tracking table used to record applied migrations.
 */
export async function ensureTrackingTable(client: PoolClient | Pool): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${TRACKING_TABLE} (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

/**
 * Read the names of migrations already recorded in the tracking table.
 * Returns an empty array if the table does not exist yet.
 */
export async function readTrackedMigrations(client: PoolClient | Pool): Promise<string[]> {
  try {
    const result = await client.query<{ name: string }>(
      `SELECT name FROM ${TRACKING_TABLE} ORDER BY applied_at ASC, name ASC`,
    );
    return result.rows.map((row) => row.name);
  } catch (error) {
    const code = (error as { code?: string }).code;
    // 42P01 = undefined_table: tracking table has not been created yet.
    if (code === '42P01') {
      return [];
    }
    throw error;
  }
}

/**
 * List `.sql` migration files in the given directory, sorted by filename.
 * Sorting by filename gives a deterministic, lexicographic order; use
 * zero-padded numeric prefixes (e.g. `0001_...`, `0002_...`) to control order.
 */
export async function listSqlMigrations(migrationsDir: string): Promise<SqlMigration[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(migrationsDir);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  return entries
    .filter((entry) => entry.toLowerCase().endsWith('.sql'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => ({ name, filePath: path.join(migrationsDir, name) }));
}

/**
 * Apply a single migration file inside a transaction and record it in the
 * tracking table. The tracking insert happens in the same transaction, so a
 * failed migration is never marked as applied.
 */
export async function applyMigration(
  client: PoolClient,
  migration: SqlMigration,
): Promise<void> {
  const sql = await fs.readFile(migration.filePath, 'utf8');

  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query(`INSERT INTO ${TRACKING_TABLE} (name) VALUES ($1)`, [migration.name]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/**
 * Run all pending SQL migrations in filename order.
 */
export async function runSqlMigrations(
  options: RunMigrationsOptions = {},
  pool: Pool = getPool(),
): Promise<RunMigrationsResult> {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const migrations = await listSqlMigrations(migrationsDir);

  const client = await pool.connect();
  try {
    await ensureTrackingTable(client);
    const tracked = await readTrackedMigrations(client);
    const trackedSet = new Set(tracked);

    const pending = migrations.filter((m) => !trackedSet.has(m.name));
    const skipped = migrations.filter((m) => trackedSet.has(m.name)).map((m) => m.name);

    if (options.status) {
      logger.info('sql migration status', {
        migrationsDir,
        total: migrations.length,
        applied: skipped,
        pending: pending.map((m) => m.name),
      });
      return { applied: [], skipped, pending: pending.map((m) => m.name) };
    }

    if (options.dryRun) {
      logger.info('sql migration dry run', {
        migrationsDir,
        pending: pending.map((m) => m.name),
      });
      return { applied: [], skipped, pending: pending.map((m) => m.name) };
    }

    const applied: string[] = [];
    for (const migration of pending) {
      logger.info('applying sql migration', { name: migration.name });
      await applyMigration(client, migration);
      applied.push(migration.name);
    }

    if (applied.length > 0) {
      // Record the applied migrations in the deploy audit trail (best effort).
      try {
        const record = buildAuditRecord(applied, options.audit ?? {});
        await writeMigrationAudit(record, options.audit ?? {}, client);
      } catch (error) {
        logger.warn('failed to write migration audit record', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    logger.info('sql migrations complete', {
      appliedCount: applied.length,
      skippedCount: skipped.length,
    });

    return { applied, skipped, pending: pending.map((m) => m.name) };
  } finally {
    client.release();
  }
}

function parseArgs(argv: string[]): RunMigrationsOptions {
  const options: RunMigrationsOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--status':
        options.status = true;
        break;
      case '--dir':
        options.migrationsDir = argv[i + 1];
        i += 1;
        break;
      case '--release':
        options.audit = { ...(options.audit ?? {}), releaseVersion: argv[i + 1] };
        i += 1;
        break;
      case '--environment':
        options.audit = { ...(options.audit ?? {}), environment: argv[i + 1] };
        i += 1;
        break;
      case '--note':
        options.audit = { ...(options.audit ?? {}), note: argv[i + 1] };
        i += 1;
        break;
      default:
        break;
    }
  }

  return options;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv);
  const pool = getPool();
  try {
    await runSqlMigrations(options, pool);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    logger.error('sql migration runner failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = 1;
  });
}

// Re-exported for convenience so callers can diff against node-pg-migrate state.
export { diffMigrations, readAppliedMigrations };