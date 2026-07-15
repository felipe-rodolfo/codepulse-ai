import { Pool, type PoolClient } from 'pg';
import { config } from './env.js';
import { logger } from '../lib/logger.js';
import { DatabaseError } from '../lib/errors.js';

let pool: Pool | null = null;

export function initializeDatabase(): Pool {
  if (pool) {
    return pool;
  }

  try {
    pool = new Pool({
      connectionString: config.databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    pool.on('error', (err) => {
      logger.error({ error: err }, 'Unexpected error on idle client');
    });

    logger.info('Database pool initialized');
    return pool;
  } catch (error) {
    logger.error({ error }, 'Failed to initialize database pool');
    throw new DatabaseError('Failed to initialize database', { error: String(error) });
  }
}

export function getPool(): Pool {
  if (!pool) {
    throw new DatabaseError('Database pool not initialized');
  }
  return pool;
}

export async function query<T extends Record<string, any> = Record<string, any>>(
  text: string,
  values?: unknown[]
): Promise<{ rows: T[]; rowCount: number }> {
  const p = getPool();
  try {
    const result = await p.query<T>(text, values);
    return { rows: result.rows, rowCount: result.rowCount || 0 };
  } catch (error) {
    logger.error({ error, query: text }, 'Database query failed');
    throw new DatabaseError('Query execution failed', { error: String(error) });
  }
}

export async function getClient(): Promise<PoolClient> {
  const p = getPool();
  try {
    return await p.connect();
  } catch (error) {
    logger.error({ error }, 'Failed to get database client');
    throw new DatabaseError('Failed to get database client', { error: String(error) });
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    try {
      await pool.end();
      logger.info('Database pool closed');
      pool = null;
    } catch (error) {
      logger.error({ error }, 'Error closing database pool');
    }
  }
}

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    const result = await query('SELECT 1');
    return result.rows.length > 0;
  } catch (error) {
    logger.warn({ error }, 'Database connection check failed');
    return false;
  }
}
