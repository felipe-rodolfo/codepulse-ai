/**
 * Global TypeScript Types
 */

export type OAuthProvider = 'slack' | 'gitlab';

export interface OAuthToken {
  user_id: string;
  provider: OAuthProvider;
  access_token: string;
  refresh_token?: string;
  expires_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface User {
  id: string;
  slack_user_id?: string;
  gitlab_user_id?: number;
  email: string;
  created_at: Date;
  updated_at: Date;
}

export interface PRAnalysisJob {
  mr_url: string;
  slack_event_ts: string;
  slack_channel_id: string;
  slack_user_id: string;
  notified_user_id: string;
  detected_at: string;
  retry_count?: number;
}

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  port: number;
  databaseUrl: string;
  redisUrl: string;
  encryptionKey: string;
  slack: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    botToken: string;
    appToken: string;
    signingSecret: string;
  };
  gitlab: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  };
  jwt: {
    secret: string;
    expiry: string;
  };
}

export interface JWTPayload {
  user_id: string;
  provider: OAuthProvider;
  iat: number;
  exp: number;
}

export interface AppError {
  code: string;
  message: string;
  statusCode: number;
  internal?: Record<string, unknown>;
}

export interface MonitoredChannel {
  workspace_id: string;
  channel_id: string;
  user_id: string;
}

export interface ParsedMRUrl {
  project_path: string;
  mr_id: number;
}
