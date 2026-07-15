import { sign, verify } from 'jsonwebtoken';
import { config } from '../config/env.js';
import { query } from '../config/database.js';
import { logger } from '../lib/logger.js';
import { encryptToken, decryptToken } from '../lib/crypto.js';
import { OAuthError, AuthenticationError } from '../lib/errors.js';
import type { User, OAuthToken, JWTPayload, OAuthProvider } from '../types/index.js';

interface SlackOAuthResponse {
  ok: boolean;
  access_token: string;
  token_type: string;
  scope: string;
  bot_user_id: string;
  app_id: string;
  team: {
    id: string;
    name: string;
  };
  enterprise?: {
    id: string;
    name: string;
  };
  authed_user?: {
    id: string;
    scope: string;
    access_token: string;
    token_type: string;
  };
}

interface GitLabOAuthResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  created_at: number;
}

interface GitLabUserResponse {
  id: number;
  username: string;
  email: string;
  name: string;
  state: string;
  created_at: string;
}

export class AuthService {
  /**
   * Exchange Slack OAuth code for access token
   */
  static async exchangeSlackCode(code: string): Promise<{
    user_id: string;
    workspace_id: string;
    access_token: string;
  }> {
    try {
      const response = await fetch('https://slack.com/api/oauth.v2.access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: config.slack.clientId,
          client_secret: config.slack.clientSecret,
          code,
          redirect_uri: config.slack.redirectUri,
        }),
      });

      if (!response.ok) {
        logger.warn({ status: response.status }, 'Slack API returned error status');
        throw new OAuthError('Slack OAuth code expired or invalid');
      }

      const data = (await response.json()) as SlackOAuthResponse;

      if (!data.ok) {
        logger.warn({ ok: data.ok }, 'Slack API returned ok:false');
        throw new OAuthError('Slack OAuth code expired or invalid');
      }

      return {
        access_token: data.access_token,
        user_id: data.authed_user?.id || data.bot_user_id,
        workspace_id: data.team.id,
      };
    } catch (error) {
      if (error instanceof OAuthError) {
        throw error;
      }
      logger.error({ error }, 'Failed to exchange Slack OAuth code');
      throw new OAuthError('Slack OAuth exchange failed');
    }
  }

  /**
   * Exchange GitLab OAuth code for access token
   */
  static async exchangeGitLabCode(code: string): Promise<{
    access_token: string;
    refresh_token?: string;
    expires_at?: Date;
  }> {
    try {
      const response = await fetch('https://gitlab.com/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: config.gitlab.clientId,
          client_secret: config.gitlab.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: config.gitlab.redirectUri,
        }),
      });

      if (!response.ok) {
        logger.warn({ status: response.status }, 'GitLab API returned error status');
        throw new OAuthError('GitLab OAuth code expired or invalid');
      }

      const data = (await response.json()) as GitLabOAuthResponse;

      return {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
      };
    } catch (error) {
      if (error instanceof OAuthError) {
        throw error;
      }
      logger.error({ error }, 'Failed to exchange GitLab OAuth code');
      throw new OAuthError('GitLab OAuth code expired or invalid');
    }
  }

  /**
   * Get GitLab user info
   */
  static async getGitLabUser(accessToken: string): Promise<GitLabUserResponse> {
    try {
      const response = await fetch('https://gitlab.com/api/v4/user', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (!response.ok) {
        throw new OAuthError('Failed to fetch GitLab user info');
      }

      return (await response.json()) as GitLabUserResponse;
    } catch (error) {
      if (error instanceof OAuthError) {
        throw error;
      }
      logger.error({ error }, 'Failed to get GitLab user info');
      throw new OAuthError('Failed to fetch GitLab user info');
    }
  }

  /**
   * Handle Slack OAuth callback
   */
  static async handleSlackCallback(code: string): Promise<{ token: string; user_id: string; workspace_id: string }> {
    try {
      // Exchange code for token
      const { access_token, user_id, workspace_id } = await this.exchangeSlackCode(code);

      // Encrypt and store token
      const encrypted = await encryptToken(access_token, config.encryptionKey);

      // Get or create user
      let user = await this.getUserBySlackId(user_id);
      if (!user) {
        user = await this.createUser({
          slack_user_id: user_id,
          email: `slack-${user_id}@workspace.local`,
        });
      }

      // Store/update OAuth token
      await this.storeOAuthToken(user.id, 'slack', encrypted, null, undefined);

      // Generate JWT
      const jwtToken = this.generateJWT(user.id, 'slack');

      logger.info(
        { user_id: user.id, slack_user_id: user_id },
        'Slack OAuth callback successful'
      );

      return {
        token: jwtToken,
        user_id,
        workspace_id,
      };
    } catch (error) {
      logger.error({ error }, 'Slack OAuth callback failed');
      if (error instanceof OAuthError) {
        throw error;
      }
      throw new OAuthError('Slack OAuth callback failed');
    }
  }

  /**
   * Handle GitLab OAuth callback
   */
  static async handleGitLabCallback(code: string): Promise<{
    token: string;
    user_id: string;
    username: string;
  }> {
    try {
      // Exchange code for token
      const { access_token, refresh_token, expires_at } = await this.exchangeGitLabCode(code);

      // Get GitLab user info
      const gitlabUser = await this.getGitLabUser(access_token);

      // Encrypt tokens
      const encryptedAccess = await encryptToken(access_token, config.encryptionKey);
      const encryptedRefresh = refresh_token
        ? await encryptToken(refresh_token, config.encryptionKey)
        : null;

      // Get or create user
      let user = await this.getUserByGitLabId(gitlabUser.id);
      if (!user) {
        user = await this.createUser({
          gitlab_user_id: gitlabUser.id,
          email: gitlabUser.email,
        });
      }

      // Store/update OAuth token
      await this.storeOAuthToken(user.id, 'gitlab', encryptedAccess, encryptedRefresh, expires_at);

      // Generate JWT
      const jwtToken = this.generateJWT(user.id, 'gitlab');

      logger.info({ user_id: user.id, gitlab_user_id: gitlabUser.id }, 'GitLab OAuth callback successful');

      return {
        token: jwtToken,
        user_id: String(gitlabUser.id),
        username: gitlabUser.username,
      };
    } catch (error) {
      logger.error({ error }, 'GitLab OAuth callback failed');
      if (error instanceof OAuthError) {
        throw error;
      }
      throw new OAuthError('GitLab OAuth callback failed');
    }
  }

  /**
   * Generate JWT token
   */
  static generateJWT(userId: string, provider: OAuthProvider): string {
    const payload: JWTPayload = {
      user_id: userId,
      provider,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60, // 7 days
    };

    return sign(payload, config.jwt.secret);
  }

  /**
   * Verify JWT token
   */
  static verifyJWT(token: string): JWTPayload {
    try {
      const payload = verify(token, config.jwt.secret) as JWTPayload;
      return payload;
    } catch (error) {
      logger.debug({ error }, 'JWT verification failed');
      throw new AuthenticationError('Invalid or expired token');
    }
  }

  /**
   * Get user by Slack ID
   */
  static async getUserBySlackId(slackUserId: string): Promise<User | null> {
    try {
      const result = await query<User>(
        'SELECT * FROM users WHERE slack_user_id = $1',
        [slackUserId]
      );
      return result.rows[0] || null;
    } catch (error) {
      logger.error({ error }, 'Failed to get user by Slack ID');
      return null;
    }
  }

  /**
   * Get user by GitLab ID
   */
  static async getUserByGitLabId(gitlabUserId: number): Promise<User | null> {
    try {
      const result = await query<User>(
        'SELECT * FROM users WHERE gitlab_user_id = $1',
        [gitlabUserId]
      );
      return result.rows[0] || null;
    } catch (error) {
      logger.error({ error }, 'Failed to get user by GitLab ID');
      return null;
    }
  }

  /**
   * Create user
   */
  static async createUser(data: {
    slack_user_id?: string;
    gitlab_user_id?: number;
    email: string;
  }): Promise<User> {
    try {
      const result = await query<User>(
        `INSERT INTO users (slack_user_id, gitlab_user_id, email)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [data.slack_user_id || null, data.gitlab_user_id || null, data.email]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to create user');
      }

      return result.rows[0];
    } catch (error) {
      logger.error({ error }, 'Failed to create user');
      throw error;
    }
  }

  /**
   * Store OAuth token
   */
  static async storeOAuthToken(
    userId: string,
    provider: OAuthProvider,
    accessToken: string,
    refreshToken: string | null,
    expiresAt?: Date
  ): Promise<void> {
    try {
      await query(
        `INSERT INTO oauth_tokens (user_id, provider, access_token, refresh_token, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, provider)
         DO UPDATE SET access_token = $3, refresh_token = $4, expires_at = $5, updated_at = NOW()`,
        [userId, provider, accessToken, refreshToken, expiresAt || null]
      );

      logger.debug({ user_id: userId, provider }, 'OAuth token stored');
    } catch (error) {
      logger.error({ error, user_id: userId, provider }, 'Failed to store OAuth token');
      throw error;
    }
  }

  /**
   * Get OAuth token
   */
  static async getOAuthToken(userId: string, provider: OAuthProvider): Promise<OAuthToken | null> {
    try {
      const result = await query<{
        id: string;
        user_id: string;
        provider: OAuthProvider;
        access_token: string;
        refresh_token: string | null;
        expires_at: Date | null;
        created_at: Date;
        updated_at: Date;
      }>(
        'SELECT * FROM oauth_tokens WHERE user_id = $1 AND provider = $2',
        [userId, provider]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];

      // Decrypt tokens
      const accessToken = await decryptToken(row.access_token, config.encryptionKey);
      const refreshToken = row.refresh_token
        ? await decryptToken(row.refresh_token, config.encryptionKey)
        : undefined;

      return {
        user_id: row.user_id,
        provider: row.provider,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: row.expires_at ? new Date(row.expires_at) : undefined,
        created_at: new Date(row.created_at),
        updated_at: new Date(row.updated_at),
      };
    } catch (error) {
      logger.error({ error }, 'Failed to get OAuth token');
      return null;
    }
  }
}
