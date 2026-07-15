import { describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('Config - Environment Variables', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should load valid environment variables', async () => {
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'debug';
    process.env.PORT = '3000';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
    process.env.SLACK_CLIENT_ID = 'mock_slack_bot_token_123456789';
    process.env.SLACK_CLIENT_SECRET = 'secret';
    process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
    process.env.GITLAB_CLIENT_ID = 'gitlab-123';
    process.env.GITLAB_CLIENT_SECRET = 'secret';
    process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
    process.env.JWT_SECRET = 'jwt-secret';

    // Use dynamic import to load fresh config
    const { loadConfig } = await import('../../src/config/env.js');
    const config = loadConfig();

    expect(config.nodeEnv).toBe('development');
    expect(config.logLevel).toBe('debug');
    expect(config.port).toBe(3000);
    expect(config.databaseUrl).toBe('postgresql://user:pass@localhost:5432/db');
    expect(config.slack.clientId).toBe('mock_slack_bot_token_123456789');
  });

  it('should fail if DATABASE_URL is not provided', async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'info';
    process.env.PORT = '3000';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
    process.env.SLACK_CLIENT_ID = 'mock_slack_bot_token_123456789';
    process.env.SLACK_CLIENT_SECRET = 'secret';
    process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
    process.env.GITLAB_CLIENT_ID = 'gitlab-123';
    process.env.GITLAB_CLIENT_SECRET = 'secret';
    process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
    process.env.JWT_SECRET = 'jwt-secret';

    const { loadConfig } = await import('../../src/config/env.js');

    expect(() => loadConfig()).toThrow();
  });

  it('should fail if ENCRYPTION_KEY is not provided', async () => {
    delete process.env.ENCRYPTION_KEY;
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'info';
    process.env.PORT = '3000';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.SLACK_CLIENT_ID = 'mock_slack_bot_token_123456789';
    process.env.SLACK_CLIENT_SECRET = 'secret';
    process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
    process.env.GITLAB_CLIENT_ID = 'gitlab-123';
    process.env.GITLAB_CLIENT_SECRET = 'secret';
    process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
    process.env.JWT_SECRET = 'jwt-secret';

    const { loadConfig } = await import('../../src/config/env.js');

    expect(() => loadConfig()).toThrow();
  });

  it('should parse PORT as number', async () => {
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'info';
    process.env.PORT = '8000';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
    process.env.SLACK_CLIENT_ID = 'mock_slack_bot_token_123456789';
    process.env.SLACK_CLIENT_SECRET = 'secret';
    process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
    process.env.GITLAB_CLIENT_ID = 'gitlab-123';
    process.env.GITLAB_CLIENT_SECRET = 'secret';
    process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
    process.env.JWT_SECRET = 'jwt-secret';

    const { loadConfig } = await import('../../src/config/env.js');
    const config = loadConfig();

    expect(config.port).toBe(8000);
    expect(typeof config.port).toBe('number');
  });

  it('should validate enum values for LOG_LEVEL', async () => {
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'invalid';
    process.env.PORT = '3000';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
    process.env.SLACK_CLIENT_ID = 'mock_slack_bot_token_123456789';
    process.env.SLACK_CLIENT_SECRET = 'secret';
    process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
    process.env.GITLAB_CLIENT_ID = 'gitlab-123';
    process.env.GITLAB_CLIENT_SECRET = 'secret';
    process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
    process.env.JWT_SECRET = 'jwt-secret';

    const { loadConfig } = await import('../../src/config/env.js');

    expect(() => loadConfig()).toThrow();
  });
});
