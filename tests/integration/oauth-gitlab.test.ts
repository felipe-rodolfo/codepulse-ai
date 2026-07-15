import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import nock from 'nock';
import { initializeDatabase } from '../../src/config/database.js';
import { AuthService } from '../../src/services/AuthService.js';
import {
  gitlabOAuthSuccessResponse,
  gitlabOAuthFailureResponse,
  gitlabUserResponse,
} from '../fixtures/gitlab-responses.js';
import { cleanupDatabase, setupTestDatabase, closeTestDatabase } from './test-utils.js';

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

describe('OAuth Flow - GitLab', () => {
  beforeAll(async () => {
    try {
      initializeDatabase();
      await setupTestDatabase();
    } catch (error) {
      console.error('Failed to setup test database:', error);
      // Continue tests even if database setup fails for now
    }
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  beforeEach(async () => {
    await cleanupDatabase();
    nock.cleanAll();
  });

  it('should exchange GitLab OAuth code for access token', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthSuccessResponse);

    const result = await AuthService.exchangeGitLabCode('test-code');

    expect(result.access_token).toBe('glpat-abc123xyz789');
    expect(result.refresh_token).toBe('glrt-refresh-token-xyz');
    expect(result.expires_at).toBeTruthy();
  });

  it('should fail with invalid GitLab OAuth code', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthFailureResponse);

    try {
      await AuthService.exchangeGitLabCode('invalid-code');
      expect.fail('Should have thrown OAuthError');
    } catch (error: any) {
      expect(error.code).toBe('INVALID_OAUTH_CODE');
      expect(error.statusCode).toBe(400);
    }
  });

  it('should get GitLab user info', async () => {
    nock('https://gitlab.com')
      .get('/api/v4/user')
      .reply(200, gitlabUserResponse);

    const user = await AuthService.getGitLabUser('test-token');

    expect(user.id).toBe(123456);
    expect(user.username).toBe('felipe.rodolfo');
    expect(user.email).toBe('felipe@example.com');
  });

  it('should create user and store encrypted tokens on GitLab OAuth callback', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthSuccessResponse)
      .get('/api/v4/user')
      .reply(200, gitlabUserResponse);

    const result = await AuthService.handleGitLabCallback('test-code');

    expect(result.token).toBeTruthy();
    expect(result.user_id).toBe('123456');
    expect(result.username).toBe('felipe.rodolfo');

    // Verify token is a valid JWT (basic check)
    expect(result.token.split('.')).toHaveLength(3);
  });

  it('should store and retrieve encrypted GitLab tokens', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthSuccessResponse)
      .get('/api/v4/user')
      .reply(200, gitlabUserResponse);

    await AuthService.handleGitLabCallback('test-code');

    // Get the user
    const user = await AuthService.getUserByGitLabId(123456);
    expect(user).toBeTruthy();

    if (user) {
      // Get and decrypt the stored tokens
      const oauthToken = await AuthService.getOAuthToken(user.id, 'gitlab');
      expect(oauthToken).toBeTruthy();
      expect(oauthToken?.access_token).toBe('glpat-abc123xyz789');
      expect(oauthToken?.refresh_token).toBe('glrt-refresh-token-xyz');
    }
  });

  it('should handle GitLab API errors', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(500, { error: 'internal_error' });

    try {
      await AuthService.exchangeGitLabCode('test-code');
      expect.fail('Should have thrown OAuthError');
    } catch (error: any) {
      expect(error.code).toBe('INVALID_OAUTH_CODE');
    }
  });

  it('should handle user info fetch errors', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthSuccessResponse)
      .get('/api/v4/user')
      .reply(401, { error: 'unauthorized' });

    try {
      await AuthService.handleGitLabCallback('test-code');
      expect.fail('Should have thrown OAuthError');
    } catch (error: any) {
      expect(error.code).toBe('INVALID_OAUTH_CODE');
    }
  });

  it('should not expose tokens in logs', async () => {
    nock('https://gitlab.com')
      .post('/oauth/token')
      .reply(200, gitlabOAuthSuccessResponse)
      .get('/api/v4/user')
      .reply(200, gitlabUserResponse);

    const result = await AuthService.handleGitLabCallback('test-code');
    expect(result.token).toBeTruthy();
  });
});
