import type { FastifyReply, FastifyRequest, FastifyError } from 'fastify';
import { logger } from '../lib/logger.js';
import { AppError } from '../lib/errors.js';

export async function errorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const requestId = request.id;

  if (error instanceof AppError) {
    logger.warn(
      {
        requestId,
        error: error.code,
        message: error.message,
        statusCode: error.statusCode,
        internal: error.internal,
      },
      'Application error occurred'
    );

    return reply.status(error.statusCode).send(error.toJSON());
  }

  // Handle Fastify errors
  if ('statusCode' in error && typeof error.statusCode === 'number') {
    logger.warn(
      {
        requestId,
        statusCode: error.statusCode,
        message: error.message,
      },
      'HTTP error occurred'
    );

    return reply.status(error.statusCode).send({
      error: 'HTTP_ERROR',
      message: error.message,
      statusCode: error.statusCode,
    });
  }

  // Handle unknown errors
  logger.error(
    {
      requestId,
      error: error.message,
      stack: error.stack,
    },
    'Unexpected error occurred'
  );

  return reply.status(500).send({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred',
    statusCode: 500,
  });
}
