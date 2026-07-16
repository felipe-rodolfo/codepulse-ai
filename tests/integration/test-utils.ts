import { getPool, query } from '../../src/config/database.js';
import { logger } from '../../src/lib/logger.js';

export async function cleanupDatabase(): Promise<void> {
  try {
    // Disable foreign key checks temporarily
    await query('SET session_replication_role = replica');

    // Delete all data
    await query('DELETE FROM pr_cache');
    await query('DELETE FROM monitored_channels');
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

      // Load initial schema
      const initialSchema = await fs.promises.readFile(
        './migrations/001_initial_schema.sql',
        'utf-8'
      );

      // Load monitored channels migration
      const monitoredChannelsMigration = await fs.promises.readFile(
        './migrations/002_monitored_channels.sql',
        'utf-8'
      );

      // Combine and execute
      const allMigrations = initialSchema + '\n' + monitoredChannelsMigration;
      const statements = allMigrations
        .split(';')
        .map(s => s.trim())
        .filter(s => s && !s.startsWith('--'));

      for (const statement of statements) {
        await query(statement);
      }

      logger.info('Test database schema created');
    } else {
      // Check if monitored_channels table exists, if not create it
      const monitoredChannelsExist = await query(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_name = 'monitored_channels'
        )`
      );

      if (!monitoredChannelsExist.rows[0]?.exists) {
        logger.info('Creating monitored_channels table');
        const fs = await import('fs');
        const migrationFile = await fs.promises.readFile(
          './migrations/002_monitored_channels.sql',
          'utf-8'
        );

        const statements = migrationFile
          .split(';')
          .map(s => s.trim())
          .filter(s => s && !s.startsWith('--'));

        for (const statement of statements) {
          await query(statement);
        }

        logger.info('Monitored channels table created');
      }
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
