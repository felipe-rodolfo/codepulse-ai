import { defineConfig } from 'vitest/config';

// Set up environment variables for tests
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.PORT = '3000';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/codepulse_ai_test';
process.env.REDIS_URL = 'redis://localhost:6379/1';
process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
process.env.SLACK_CLIENT_ID = 'test-slack-client-id';
process.env.SLACK_CLIENT_SECRET = 'test-slack-client-secret';
process.env.SLACK_REDIRECT_URI = 'http://localhost:3000/auth/slack/callback';
process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
process.env.SLACK_APP_TOKEN = 'xapp-test-token';
process.env.SLACK_SIGNING_SECRET = 'test-signing-secret';
process.env.GITLAB_CLIENT_ID = 'test-gitlab-client-id';
process.env.GITLAB_CLIENT_SECRET = 'test-gitlab-client-secret';
process.env.GITLAB_REDIRECT_URI = 'http://localhost:3000/auth/gitlab/callback';
process.env.JWT_SECRET = 'test-jwt-secret';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/types/**'],
      lines: 80,
      functions: 80,
      branches: 80,
      statements: 80
    },
    testTimeout: 30000,
    hookTimeout: 30000
  }
});
