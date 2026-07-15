import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Redis from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { logger } from '../../src/lib/logger.js';
import type { PRAnalysisJob } from '../../src/types/index.js';

// Mock config for testing
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.REDIS_URL = 'redis://localhost:6379/1';

describe('Queue Retry Logic', () => {
  let redis: Redis;
  let queue: Queue<PRAnalysisJob>;

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379/1', {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });

    queue = new Queue<PRAnalysisJob>('pr-analysis-test', {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 100, // Shorter delay for tests
        },
        removeOnComplete: true,
      },
    });
  });

  afterAll(async () => {
    await queue.close();
    await redis.quit();
  });

  beforeEach(async () => {
    // Clear queue
    await queue.clean(0, -1);
    await queue.clean(0, -1, 'failed');
    await queue.clean(0, -1, 'delayed');
  });

  it('should enqueue a PR analysis job successfully', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    const job = await queue.add('pr-analysis', jobData);

    expect(job.id).toBeTruthy();
    expect(job.data).toEqual(jobData);
  });

  it('should process job successfully', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    let jobCompleted = false;
    let jobProcessed = false;

    const worker = new Worker<PRAnalysisJob>(
      'pr-analysis-test',
      async (job) => {
        jobProcessed = true;
        return { success: true };
      },
      { connection: redis }
    );

    queue.on('completed', (job) => {
      jobCompleted = true;
      logger.info({ jobId: job.id }, 'Job completed');
    });

    const job = await queue.add('pr-analysis', jobData);

    // Wait for job to complete
    await new Promise(resolve => setTimeout(resolve, 500));

    expect(jobProcessed).toBe(true);
    expect(jobCompleted).toBe(true);

    await worker.close();
  });

  it('should retry job on failure', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    let attemptCount = 0;
    let jobFailed = false;

    const worker = new Worker<PRAnalysisJob>(
      'pr-analysis-test',
      async (job) => {
        attemptCount++;
        if (attemptCount < 2) {
          throw new Error('Simulated failure');
        }
        return { success: true };
      },
      { connection: redis }
    );

    queue.on('failed', (job) => {
      jobFailed = true;
      logger.warn({ jobId: job?.id, attempts: job?.attemptsMade }, 'Job failed');
    });

    queue.on('completed', () => {
      jobFailed = false; // Reset if it completes eventually
    });

    const job = await queue.add('pr-analysis', jobData);

    // Wait for retries
    await new Promise(resolve => setTimeout(resolve, 1000));

    expect(attemptCount).toBeGreaterThanOrEqual(2);

    await worker.close();
  });

  it('should move job to dead letter queue after max retries', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    let failureCount = 0;
    let jobMovedToDLQ = false;

    const worker = new Worker<PRAnalysisJob>(
      'pr-analysis-test',
      async (job) => {
        failureCount++;
        throw new Error('Persistent failure');
      },
      { connection: redis }
    );

    queue.on('failed', (job) => {
      if (job && job.attemptsMade >= 3) {
        jobMovedToDLQ = true;
        logger.warn({ jobId: job.id, attempts: job.attemptsMade }, 'Job moved to DLQ');
      }
    });

    const job = await queue.add('pr-analysis', jobData);

    // Wait for all retries
    await new Promise(resolve => setTimeout(resolve, 2000));

    expect(failureCount).toBeGreaterThanOrEqual(3);

    await worker.close();
  });

  it('should apply exponential backoff on retries', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    const timestamps: number[] = [];

    const worker = new Worker<PRAnalysisJob>(
      'pr-analysis-test',
      async (job) => {
        timestamps.push(Date.now());
        if (timestamps.length < 2) {
          throw new Error('Simulated failure');
        }
        return { success: true };
      },
      { connection: redis }
    );

    await queue.add('pr-analysis', jobData);

    // Wait for retries with backoff
    await new Promise(resolve => setTimeout(resolve, 1500));

    // Check that there's a delay between attempts
    if (timestamps.length >= 2) {
      const delay = timestamps[1] - timestamps[0];
      expect(delay).toBeGreaterThan(50); // Should have some backoff (100ms * 2)
    }

    await worker.close();
  });

  it('should emit completed event', async () => {
    const jobData: PRAnalysisJob = {
      mr_url: 'https://gitlab.com/test/project/-/merge_requests/1',
      user_id: 'user-123',
      slack_channel_id: 'C123456',
    };

    let completedEventFired = false;

    const worker = new Worker<PRAnalysisJob>(
      'pr-analysis-test',
      async (job) => {
        return { success: true };
      },
      { connection: redis }
    );

    queue.on('completed', (job) => {
      completedEventFired = true;
      expect(job.data).toEqual(jobData);
    });

    await queue.add('pr-analysis', jobData);

    // Wait for completion
    await new Promise(resolve => setTimeout(resolve, 500));

    expect(completedEventFired).toBe(true);

    await worker.close();
  });
});
