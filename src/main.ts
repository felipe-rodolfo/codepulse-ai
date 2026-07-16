import Fastify from 'fastify';
import cors from '@fastify/cors';
import { config } from './config/env.js';
import { initializeDatabase, closePool, checkDatabaseConnection } from './config/database.js';
import {
  initializeRedis,
  initializePRAnalysisQueue,
  initializeSlackNotifyQueue,
  checkRedisConnection,
  closeRedis,
} from './config/redis.js';
import { logger } from './lib/logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authMiddleware, optionalAuthMiddleware } from './middleware/auth.js';
import { AuthService } from './services/AuthService.js';
import { slackEventListener } from './services/SlackEventListener.js';
import { loadMonitoredChannels, startMonitoredChannelsReload, stopMonitoredChannelsReload } from './config/slack-channels.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { JWTPayload } from './types/index.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: JWTPayload;
  }
}

let app: FastifyInstance | null = null;

export async function createApp(): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: false,
    requestIdHeader: 'x-request-id',
  });

  // Register CORS
  await fastify.register(cors, {
    origin: true,
  });

  // Health check endpoint
  fastify.get('/health', async (_request, reply) => {
    const dbConnected = await checkDatabaseConnection();
    const redisConnected = await checkRedisConnection();
    const slackConnected = slackEventListener.isListenerConnected();

    const status = dbConnected && redisConnected && slackConnected ? 'ok' : 'degraded';
    const statusCode = status === 'ok' ? 200 : 503;

    return reply.status(statusCode).send({
      status,
      database: dbConnected ? 'connected' : 'disconnected',
      redis: redisConnected ? 'connected' : 'disconnected',
      slack: slackConnected ? 'connected' : 'disconnected',
    });
  });

  // OAuth Slack callback
  fastify.get('/auth/slack/callback', async (request, reply) => {
    try {
      const { code, state } = request.query as { code?: string; state?: string };

      if (!code) {
        return reply.status(400).send({
          error: 'INVALID_REQUEST',
          message: 'Missing authorization code',
        });
      }

      const result = await AuthService.handleSlackCallback(code);

      return reply.send({
        token: result.token,
        user_id: result.user_id,
        workspace_id: result.workspace_id,
      });
    } catch (error) {
      logger.error({ error }, 'Slack OAuth callback error');
      throw error;
    }
  });

  // OAuth GitLab callback
  fastify.get('/auth/gitlab/callback', async (request, reply) => {
    try {
      const { code, state } = request.query as { code?: string; state?: string };

      if (!code) {
        return reply.status(400).send({
          error: 'INVALID_REQUEST',
          message: 'Missing authorization code',
        });
      }

      const result = await AuthService.handleGitLabCallback(code);

      return reply.send({
        token: result.token,
        user_id: result.user_id,
        username: result.username,
      });
    } catch (error) {
      logger.error({ error }, 'GitLab OAuth callback error');
      throw error;
    }
  });

  // Protected endpoint example
  fastify.get('/api/me', { onRequest: [authMiddleware] }, async (request, reply) => {
    return reply.send({
      user_id: request.user?.user_id,
      provider: request.user?.provider,
    });
  });

  // Error handler
  fastify.setErrorHandler(errorHandler);

  return fastify;
}

export async function start(): Promise<void> {
  try {
    // Load configuration
    logger.info({ nodeEnv: config.nodeEnv, port: config.port }, 'Starting application');

    // Initialize database
    initializeDatabase();

    // Initialize Redis and queues
    initializeRedis();
    initializePRAnalysisQueue();
    initializeSlackNotifyQueue();

    // Load monitored channels and start auto-reload
    await loadMonitoredChannels();
    startMonitoredChannelsReload();

    // Initialize Slack Event Listener
    if (config.nodeEnv !== 'test') {
      await slackEventListener.initialize();
    }

    // Create Fastify app
    app = await createApp();

    // Start server
    await app.listen({ port: config.port, host: '0.0.0.0' });

    logger.info(
      { port: config.port, nodeEnv: config.nodeEnv },
      'Application started successfully'
    );
  } catch (error) {
    logger.error({ error }, 'Failed to start application');
    process.exit(1);
  }
}

export async function stop(): Promise<void> {
  try {
    if (app) {
      await app.close();
    }
    stopMonitoredChannelsReload();
    await slackEventListener.close();
    await closeRedis();
    await closePool();
    logger.info('Application stopped');
  } catch (error) {
    logger.error({ error }, 'Error stopping application');
  }
}

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down...');
  await stop();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down...');
  await stop();
  process.exit(0);
});

// Start application if this is the main module
if (import.meta.url === `file://${process.argv[1]}`) {
  start().catch((error) => {
    logger.error({ error }, 'Fatal error');
    process.exit(1);
  });
}
