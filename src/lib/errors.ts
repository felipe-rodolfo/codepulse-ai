/**
 * Custom Error Classes
 */

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly internal?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode = 500,
    internal?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.internal = internal;

    Object.setPrototypeOf(this, AppError.prototype);
  }

  toJSON() {
    return {
      error: this.code,
      message: this.message,
      statusCode: this.statusCode,
    };
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fields?: Record<string, string>) {
    super('VALIDATION_ERROR', message, 400, { fields });
    this.name = 'ValidationError';

    Object.setPrototypeOf(this, ValidationError.prototype);
  }

  toJSON() {
    return {
      error: this.code,
      message: this.message,
      fields: this.internal?.fields,
      statusCode: this.statusCode,
    };
  }
}

export class OAuthError extends AppError {
  constructor(message: string, internal?: Record<string, unknown>) {
    super(
      'INVALID_OAUTH_CODE',
      message || 'OAuth authentication failed',
      400,
      internal
    );
    this.name = 'OAuthError';

    Object.setPrototypeOf(this, OAuthError.prototype);
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication failed') {
    super('AUTHENTICATION_ERROR', message, 401);
    this.name = 'AuthenticationError';

    Object.setPrototypeOf(this, AuthenticationError.prototype);
  }
}

export class DatabaseError extends AppError {
  constructor(message: string, internal?: Record<string, unknown>) {
    super('DATABASE_ERROR', 'Database operation failed', 500, internal);
    this.name = 'DatabaseError';

    Object.setPrototypeOf(this, DatabaseError.prototype);
  }
}

export class RedisError extends AppError {
  constructor(message: string, internal?: Record<string, unknown>) {
    super('REDIS_ERROR', 'Redis operation failed', 500, internal);
    this.name = 'RedisError';

    Object.setPrototypeOf(this, RedisError.prototype);
  }
}
