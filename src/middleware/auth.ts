import type { FastifyRequest, FastifyReply } from 'fastify';
import { AuthService } from '../services/AuthService.js';
import { AuthenticationError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { JWTPayload } from '../types/index.js';

declare global {
  namespace FastifyInstance {
    interface FastifyRequest {
      user?: JWTPayload;
    }
  }
}

export async function authMiddleware(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    const authHeader = request.headers.authorization;

    if (!authHeader) {
      throw new AuthenticationError('Missing authorization header');
    }

    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer') {
      throw new AuthenticationError('Invalid authorization scheme');
    }

    if (!token) {
      throw new AuthenticationError('Missing token');
    }

    const payload = AuthService.verifyJWT(token);
    request.user = payload;
  } catch (error) {
    logger.debug({ error }, 'Authentication middleware error');

    if (error instanceof AuthenticationError) {
      return reply.status(401).send({
        error: error.code,
        message: error.message,
      });
    }

    return reply.status(401).send({
      error: 'AUTHENTICATION_ERROR',
      message: 'Authentication failed',
    });
  }
}

export function optionalAuthMiddleware(request: FastifyRequest, _reply: FastifyReply): void {
  try {
    const authHeader = request.headers.authorization;

    if (!authHeader) {
      return;
    }

    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return;
    }

    const payload = AuthService.verifyJWT(token);
    request.user = payload;
  } catch (error) {
    logger.debug({ error }, 'Optional auth middleware: token verification failed, continuing');
    // Silently continue if token is invalid or missing
  }
}
