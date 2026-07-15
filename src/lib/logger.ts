import pino from 'pino';
import { config } from '../config/env.js';

/**
 * Pino Logger with automatic token masking
 */

const tokenRegex = /(access_token|refresh_token|token|authorization|Bearer\s+[\w-]+):\s*"?([^"\s,}]+)"?/gi;
const slackTokenRegex = /(xoxb?-[A-Za-z0-9-]+)/gi;
const jwtRegex = /(eyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*)/g;

function maskSensitiveData(obj: any, depth = 0): any {
  if (depth > 5) return obj; // Prevent infinite recursion
  if (typeof obj !== 'object' || obj === null) {
    if (typeof obj === 'string') {
      return obj
        .replace(tokenRegex, '$1: "***"')
        .replace(slackTokenRegex, '***slack-token***')
        .replace(jwtRegex, '***jwt***');
    }
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => maskSensitiveData(item, depth + 1));
  }

  const masked: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (/secret|token|password|apikey|key|credential/i.test(key)) {
      masked[key] = '***';
    } else if (typeof value === 'string') {
      masked[key] = value
        .replace(tokenRegex, '$1: "***"')
        .replace(slackTokenRegex, '***slack-token***')
        .replace(jwtRegex, '***jwt***');
    } else if (typeof value === 'object' && value !== null) {
      masked[key] = maskSensitiveData(value, depth + 1);
    } else {
      masked[key] = value;
    }
  }

  return masked;
}

export const logger = pino({
  level: config.logLevel,
  transport: {
    target: 'pino-pretty',
    options: {
      colorize: config.nodeEnv === 'development',
      singleLine: false,
      translateTime: 'SYS:standard',
    },
  },
  serializers: {
    err: (err: Error) => ({
      message: err.message,
      name: err.name,
      stack: err.stack,
    }),
    req: (req: any) => ({
      id: req.id,
      method: req.method,
      url: req.url,
      headers: maskSensitiveData(req.headers),
    }),
    res: (res: any) => ({
      statusCode: res.statusCode,
      headers: maskSensitiveData(res.headers),
    }),
  },
  redact: {
    paths: [
      'access_token',
      'refresh_token',
      'token',
      'authorization',
      'apikey',
      'secret',
      'password',
      'req.headers.authorization',
      'body.token',
      'body.password',
    ],
    remove: true,
  },
  hooks: {
    logMethod(args, method) {
      args[0] = maskSensitiveData(args[0]);
      return method.apply(this, args);
    },
  },
});
