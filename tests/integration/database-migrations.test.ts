import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getPool, query, initializeDatabase } from '../../src/config/database.js';

// Mock config for testing
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.PORT = '3000';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/codepulse_ai_test';
process.env.REDIS_URL = 'redis://localhost:6379/1';
process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
process.env.SLACK_CLIENT_ID = 'test-slack-client-id';
process.env.SLACK_CLIENT_SECRET = 'test-slack-client-secret';
process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
process.env.GITLAB_CLIENT_ID = 'test-gitlab-client-id';
process.env.GITLAB_CLIENT_SECRET = 'test-gitlab-client-secret';
process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
process.env.JWT_SECRET = 'test-jwt-secret';

describe('Database Migrations', () => {
  beforeAll(async () => {
    try {
      initializeDatabase();

      // Check if tables exist, if not create them
      const tablesExist = await query(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_name = 'users'
        )`
      );

      if (!tablesExist.rows[0]?.exists) {
        const fs = await import('fs');
        const migrationFile = await fs.promises.readFile(
          './migrations/001_initial_schema.sql',
          'utf-8'
        );

        const statements = migrationFile
          .split(';')
          .map(s => s.trim())
          .filter(s => s && !s.startsWith('--'));

        for (const statement of statements) {
          await query(statement);
        }
      }
    } catch (error) {
      console.error('Failed to setup test database:', error);
      // Continue with tests anyway
    }
  });

  afterAll(async () => {
    try {
      const pool = getPool();
      await pool.end();
    } catch (error) {
      console.error('Failed to close database:', error);
    }
  });

  it('should create users table', async () => {
    const result = await query(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'users'
      )`
    );

    expect(result.rows[0]?.exists).toBe(true);
  });

  it('should create oauth_tokens table', async () => {
    const result = await query(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'oauth_tokens'
      )`
    );

    expect(result.rows[0]?.exists).toBe(true);
  });

  it('should create pr_cache table', async () => {
    const result = await query(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'pr_cache'
      )`
    );

    expect(result.rows[0]?.exists).toBe(true);
  });

  it('should have correct columns in users table', async () => {
    const result = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'users'
       ORDER BY ordinal_position`
    );

    const columnNames = result.rows.map((r: any) => r.column_name);

    expect(columnNames).toContain('id');
    expect(columnNames).toContain('slack_user_id');
    expect(columnNames).toContain('gitlab_user_id');
    expect(columnNames).toContain('email');
    expect(columnNames).toContain('created_at');
    expect(columnNames).toContain('updated_at');
  });

  it('should have correct columns in oauth_tokens table', async () => {
    const result = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'oauth_tokens'
       ORDER BY ordinal_position`
    );

    const columnNames = result.rows.map((r: any) => r.column_name);

    expect(columnNames).toContain('id');
    expect(columnNames).toContain('user_id');
    expect(columnNames).toContain('provider');
    expect(columnNames).toContain('access_token');
    expect(columnNames).toContain('refresh_token');
    expect(columnNames).toContain('expires_at');
    expect(columnNames).toContain('created_at');
    expect(columnNames).toContain('updated_at');
  });

  it('should have indices on users table', async () => {
    const result = await query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'users'
       AND indexname LIKE 'idx_%'`
    );

    const indexNames = result.rows.map((r: any) => r.indexname);

    expect(indexNames).toContain('idx_users_slack_id');
    expect(indexNames).toContain('idx_users_gitlab_id');
  });

  it('should have indices on oauth_tokens table', async () => {
    const result = await query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'oauth_tokens'
       AND indexname LIKE 'idx_%'`
    );

    const indexNames = result.rows.map((r: any) => r.indexname);

    expect(indexNames).toContain('idx_oauth_tokens_user_id');
  });

  it('should have indices on pr_cache table', async () => {
    const result = await query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'pr_cache'
       AND indexname LIKE 'idx_%'`
    );

    const indexNames = result.rows.map((r: any) => r.indexname);

    expect(indexNames).toContain('idx_pr_cache_user_id');
    expect(indexNames).toContain('idx_pr_cache_processed_at');
  });

  it('should enforce unique constraint on email', async () => {
    try {
      // First insert should succeed
      await query('INSERT INTO users (email) VALUES ($1)', ['test@example.com']);

      // Second insert with same email should fail
      try {
        await query('INSERT INTO users (email) VALUES ($1)', ['test@example.com']);
        expect.fail('Should have thrown unique constraint violation');
      } catch (error: any) {
        expect(error.message).toContain('unique');
      }
    } finally {
      // Cleanup
      await query('DELETE FROM users WHERE email = $1', ['test@example.com']);
    }
  });

  it('should enforce unique constraint on user_id, provider in oauth_tokens', async () => {
    try {
      // Insert a user first
      const userResult = await query(
        'INSERT INTO users (email) VALUES ($1) RETURNING id',
        ['test@example.com']
      );
      const userId = userResult.rows[0]?.id;

      // First insert should succeed
      await query(
        'INSERT INTO oauth_tokens (user_id, provider, access_token) VALUES ($1, $2, $3)',
        [userId, 'slack', 'token-123']
      );

      // Second insert with same user_id and provider should fail
      try {
        await query(
          'INSERT INTO oauth_tokens (user_id, provider, access_token) VALUES ($1, $2, $3)',
          [userId, 'slack', 'token-456']
        );
        expect.fail('Should have thrown unique constraint violation');
      } catch (error: any) {
        expect(error.message).toContain('unique');
      }
    } finally {
      // Cleanup
      await query('DELETE FROM users WHERE email = $1', ['test@example.com']);
    }
  });

  it('should cascade delete oauth_tokens when user is deleted', async () => {
    try {
      // Insert a user
      const userResult = await query(
        'INSERT INTO users (email) VALUES ($1) RETURNING id',
        ['cascade-test@example.com']
      );
      const userId = userResult.rows[0]?.id;

      // Insert OAuth token
      await query(
        'INSERT INTO oauth_tokens (user_id, provider, access_token) VALUES ($1, $2, $3)',
        [userId, 'slack', 'token-123']
      );

      // Delete user
      await query('DELETE FROM users WHERE id = $1', [userId]);

      // Check that OAuth token was deleted
      const tokenResult = await query(
        'SELECT COUNT(*) as count FROM oauth_tokens WHERE user_id = $1',
        [userId]
      );

      expect(tokenResult.rows[0]?.count).toBe(0);
    } finally {
      // Cleanup
      await query('DELETE FROM users WHERE email = $1', ['cascade-test@example.com']);
    }
  });
});
