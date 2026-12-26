import { sql, type SQL } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { UuidSchema } from '@cianotes/shared-types';
import { schema } from './schema.js';

export type CiaNotesDatabase = NodePgDatabase<typeof schema>;

export interface RlsTransaction {
  execute(query: SQL): Promise<unknown>;
}

export interface RlsDatabase<TTx extends RlsTransaction = RlsTransaction> {
  transaction<T>(callback: (tx: TTx) => Promise<T>): Promise<T>;
}

/**
 * Mandatory tenant transaction wrapper for all PostgreSQL queries against RLS-protected tables.
 * Validates userId as UUID and sets `app.current_user_id` with `is_local = true` (SET LOCAL)
 * so pooled pg connections can never leak tenant context across transactions.
 */
export async function withTenantContext<T, TTx extends RlsTransaction>(
  db: RlsDatabase<TTx>,
  rawUserId: string,
  fn: (tx: TTx) => Promise<T>,
): Promise<T> {
  const userId = UuidSchema.parse(rawUserId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_user_id', ${userId}, true)`);
    return fn(tx);
  });
}

export interface CreatePgDatabaseOptions {
  connectionString: string;
  /** Enforces TLS certificate validation by default; set false only for explicit loopback local dev. */
  sslRejectUnauthorized?: boolean;
  maxConnections?: number;
}

export function createPgDatabase(options: CreatePgDatabaseOptions): {
  pool: pg.Pool;
  db: CiaNotesDatabase;
} {
  const isLoopback = /^postgres(?:ql)?:\/\/[^/]*@(?:127\.0\.0\.1|localhost)(?::|\/|$)/i.test(
    options.connectionString,
  );
  const rejectUnauthorized = options.sslRejectUnauthorized ?? true;
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
    ssl: isLoopback ? undefined : { rejectUnauthorized },
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}
