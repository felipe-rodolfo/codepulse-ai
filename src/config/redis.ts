import Redis from 'ioredis';
import { Queue, Worker, type Job } from 'bullmq';
import { config } from './env.js';
import { logger } from '../lib/logger.js';
import { RedisError } from '../lib/errors.js';
import type { PRAnalysisJob } from '../types/index.js';

let redisClient: Redis | null = null;
let prAnalysisQueue: Queue<PRAnalysisJob, unknown, string> | null = null;
let slackNotifyQueue: Queue<{ user_id: string; message: string }, unknown, string> | null = null;

export function initializeRedis(): Redis {
  if (redisClient) {
    return redisClient;
  }

  try {
    redisClient = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });

    redisClient.on('error', (err) => {
      logger.error({ error: err }, 'Redis connection error');
    });

    redisClient.on('connect', () => {
      logger.info('Redis connected');
    });

    logger.info('Redis client initialized');
    return redisClient;
  } catch (error) {
    logger.error({ error }, 'Failed to initialize Redis client');
    throw new RedisError('Failed to initialize Redis', { error: String(error) });
  }
}

export function getRedisClient(): Redis {
  if (!redisClient) {
    return initializeRedis();
  }
  return redisClient;
}

export function initializePRAnalysisQueue(): Queue<PRAnalysisJob, unknown, string> {
  if (prAnalysisQueue) {
    return prAnalysisQueue;
  }

  try {
    const redis = getRedisClient();
    prAnalysisQueue = new Queue<PRAnalysisJob, unknown, string>('pr-analysis', {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000, // 1s initial
        },
        removeOnComplete: true,
      },
    });

    prAnalysisQueue.on('completed', (job: Job<PRAnalysisJob>) => {
      logger.info({ jobId: job.id, name: job.name }, 'PR analysis job completed');
    });

    prAnalysisQueue.on('failed', (job: Job<PRAnalysisJob> | undefined, err: Error) => {
      logger.warn(
        {
          jobId: job?.id,
          attempts: job?.attemptsMade,
          error: err.message,
        },
        'PR analysis job failed'
      );
    });

    logger.info('PR Analysis queue initialized');
    return prAnalysisQueue;
  } catch (error) {
    logger.error({ error }, 'Failed to initialize PR Analysis queue');
    throw new RedisError('Failed to initialize PR Analysis queue', { error: String(error) });
  }
}

export function initializeSlackNotifyQueue(): Queue<
  { user_id: string; message: string },
  unknown,
  string
> {
  if (slackNotifyQueue) {
    return slackNotifyQueue;
  }

  try {
    const redis = getRedisClient();
    slackNotifyQueue = new Queue<{ user_id: string; message: string }, unknown, string>(
      'slack-notify',
      {
        connection: redis,
        defaultJobOptions: {
          attempts: 2,
          backoff: {
            type: 'exponential',
            delay: 1000,
          },
          removeOnComplete: true,
        },
      }
    );

    slackNotifyQueue.on('completed', (job: Job) => {
      logger.info({ jobId: job.id }, 'Slack notify job completed');
    });

    slackNotifyQueue.on('failed', (job: Job | undefined, err: Error) => {
      logger.warn({ jobId: job?.id, error: err.message }, 'Slack notify job failed');
    });

    logger.info('Slack Notify queue initialized');
    return slackNotifyQueue;
  } catch (error) {
    logger.error({ error }, 'Failed to initialize Slack Notify queue');
    throw new RedisError('Failed to initialize Slack Notify queue', { error: String(error) });
  }
}

export function getPRAnalysisQueue(): Queue<PRAnalysisJob, unknown, string> {
  if (!prAnalysisQueue) {
    return initializePRAnalysisQueue();
  }
  return prAnalysisQueue;
}

export function getSlackNotifyQueue(): Queue<{ user_id: string; message: string }, unknown, string> {
  if (!slackNotifyQueue) {
    return initializeSlackNotifyQueue();
  }
  return slackNotifyQueue;
}

export async function checkRedisConnection(): Promise<boolean> {
  try {
    const redis = getRedisClient();
    const result = await redis.ping();
    return result === 'PONG';
  } catch (error) {
    logger.warn({ error }, 'Redis connection check failed');
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  try {
    if (prAnalysisQueue) {
      await prAnalysisQueue.close();
    }
    if (slackNotifyQueue) {
      await slackNotifyQueue.close();
    }
    if (redisClient) {
      await redisClient.quit();
      logger.info('Redis connection closed');
      redisClient = null;
    }
  } catch (error) {
    logger.error({ error }, 'Error closing Redis connection');
  }
}
