import { readFileSync } from 'fs';
import { initializeDatabase, query, closePool } from '../src/config/database.js';
import { logger } from '../src/lib/logger.js';

async function runMigrations(): Promise<void> {
  try {
    logger.info('Starting database migrations...');

    // Initialize database connection
    initializeDatabase();

    // Read migration file
    const migrationFile = readFileSync('./migrations/001_initial_schema.sql', 'utf-8');

    // Split by semicolon and execute each statement
    const statements = migrationFile
      .split(';')
      .map(s => s.trim())
      .filter(s => s && !s.startsWith('--'));

    for (const statement of statements) {
      logger.debug(`Executing: ${statement.substring(0, 50)}...`);
      await query(statement);
    }

    logger.info('Database migrations completed successfully');
  } catch (error) {
    logger.error({ error }, 'Migration failed');
    process.exit(1);
  } finally {
    await closePool();
  }
}

runMigrations();
