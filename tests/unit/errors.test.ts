import { describe, it, expect } from 'vitest';
import {
  AppError,
  ValidationError,
  OAuthError,
  AuthenticationError,
  DatabaseError,
  RedisError,
} from '../../src/lib/errors.js';

describe('Error Classes', () => {
  describe('AppError', () => {
    it('should create AppError with message', () => {
      const error = new AppError('TEST_ERROR', 'Test message', 500);

      expect(error.message).toBe('Test message');
      expect(error.code).toBe('TEST_ERROR');
      expect(error.statusCode).toBe(500);
      expect(error.name).toBe('AppError');
    });

    it('should have default status code', () => {
      const error = new AppError('TEST_ERROR', 'Test message');

      expect(error.statusCode).toBe(500);
    });

    it('should serialize to JSON safely', () => {
      const error = new AppError('TEST_ERROR', 'Test message', 400, {
        internal_field: 'secret_data',
      });
      const json = error.toJSON();

      expect(json).toEqual({
        error: 'TEST_ERROR',
        message: 'Test message',
        statusCode: 400,
      });
      // Internal data should not be exposed in JSON
      expect(json).not.toHaveProperty('internal');
    });

    it('should not expose access_token in error stack', () => {
      const error = new AppError(
        'OAUTH_ERROR',
        'OAuth failed',
        400,
        { access_token: 'mock_slack_bot_token_123456789' }
      );
      const errorString = JSON.stringify(error);

      expect(errorString).not.toContain('mock_slack_bot_token_123456789');
    });
  });

  describe('ValidationError', () => {
    it('should create ValidationError with status 400', () => {
      const error = new ValidationError('Invalid input', { email: 'Invalid email' });

      expect(error.statusCode).toBe(400);
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.name).toBe('ValidationError');
    });

    it('should include field errors in JSON', () => {
      const error = new ValidationError('Invalid input', {
        email: 'Invalid email',
        password: 'Too short',
      });
      const json = error.toJSON();

      expect(json).toHaveProperty('fields');
      expect(json.fields).toEqual({
        email: 'Invalid email',
        password: 'Too short',
      });
    });
  });

  describe('OAuthError', () => {
    it('should create OAuthError with status 400', () => {
      const error = new OAuthError('Code expired');

      expect(error.statusCode).toBe(400);
      expect(error.code).toBe('INVALID_OAUTH_CODE');
      expect(error.name).toBe('OAuthError');
    });

    it('should use default message if not provided', () => {
      const error = new OAuthError('');

      expect(error.message).toBe('OAuth authentication failed');
    });

    it('should hide internal details', () => {
      const error = new OAuthError('Failed', {
        slack_response: 'unauthorized',
      });
      const json = error.toJSON();

      expect(json).not.toHaveProperty('slack_response');
    });
  });

  describe('AuthenticationError', () => {
    it('should create AuthenticationError with status 401', () => {
      const error = new AuthenticationError();

      expect(error.statusCode).toBe(401);
      expect(error.code).toBe('AUTHENTICATION_ERROR');
      expect(error.name).toBe('AuthenticationError');
    });

    it('should have default message', () => {
      const error = new AuthenticationError();

      expect(error.message).toBe('Authentication failed');
    });
  });

  describe('DatabaseError', () => {
    it('should create DatabaseError with status 500', () => {
      const error = new DatabaseError('Connection failed');

      expect(error.statusCode).toBe(500);
      expect(error.code).toBe('DATABASE_ERROR');
      expect(error.name).toBe('DatabaseError');
    });

    it('should have generic message to client', () => {
      const error = new DatabaseError('Connection failed', {
        postgres_error: 'timeout',
      });
      const json = error.toJSON();

      expect(json.message).toBe('Database operation failed');
      expect(json).not.toHaveProperty('postgres_error');
    });
  });

  describe('RedisError', () => {
    it('should create RedisError with status 500', () => {
      const error = new RedisError('Connection failed');

      expect(error.statusCode).toBe(500);
      expect(error.code).toBe('REDIS_ERROR');
      expect(error.name).toBe('RedisError');
    });
  });

  describe('Error inheritance', () => {
    it('should be instanceof Error', () => {
      const error = new AppError('TEST', 'message');

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(AppError);
    });

    it('should preserve stack trace', () => {
      const error = new AppError('TEST', 'message');

      expect(error.stack).toBeTruthy();
      expect(error.stack).toContain('AppError');
    });
  });
});
