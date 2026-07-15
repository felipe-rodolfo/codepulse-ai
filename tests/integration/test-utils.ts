import { getPool, query } from '../../src/config/database.js';
import { logger } from '../../src/lib/logger.js';

export async function cleanupDatabase(): Promise<void> {
  try {
    // Disable foreign key checks temporarily
    await query('SET session_replication_role = replica');

    // Delete all data
    await query('DELETE FROM pr_cache');
    await query('DELETE FROM oauth_tokens');
    await query('DELETE FROM users');

    // Re-enable foreign key checks
    await query('SET session_replication_role = default');

    logger.debug('Database cleaned up');
  } catch (error) {
    logger.error({ error }, 'Failed to cleanup database');
    throw error;
  }
}

export async function setupTestDatabase(): Promise<void> {
  try {
    const pool = getPool();

    // Check if tables exist, if not create them
    const tablesExist = await query(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'users'
      )`
    );

    if (!tablesExist.rows[0]?.exists) {
      logger.info('Creating test database schema');
      const fs = await import('fs');
      const migrationFile = await fs.promises.readFile(
        './migrations/001_initial_schema.sql',
        'utf-8'
      );

      // Split by semicolon and execute each statement
      const statements = migrationFile
        .split(';')
        .map(s => s.trim())
        .filter(s => s && !s.startsWith('--'));

      for (const statement of statements) {
        await query(statement);
      }

      logger.info('Test database schema created');
    }
  } catch (error) {
    logger.error({ error }, 'Failed to setup test database');
    throw error;
  }
}

export async function closeTestDatabase(): Promise<void> {
  try {
    const pool = getPool();
    await pool.end();
    logger.debug('Test database connection closed');
  } catch (error) {
    logger.error({ error }, 'Failed to close test database');
  }
}
