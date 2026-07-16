import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initializeDatabase, closePool, query } from '../../src/config/database.js';
import { initializeRedis, getPRAnalysisQueue, closeRedis } from '../../src/config/redis.js';
import { handleSlackMessageEvent } from '../../src/handlers/slackEventHandler.js';
import { loadMonitoredChannels } from '../../src/config/slack-channels.js';
import { setupTestDatabase, cleanupDatabase } from './test-utils.js';

describe('E2E: Slack Message to BullMQ Queue', () => {
  beforeEach(async () => {
    initializeDatabase();
    initializeRedis();
    await setupTestDatabase();
  });

  afterEach(async () => {
    await cleanupDatabase();
    await closeRedis();
    await closePool();
  });

  // Test 1: End-to-end smoke test
  it('should process Slack message and enqueue job in BullMQ', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const workspaceId = 'T0000000000';
    const channelId = 'C1234567890';
    const slackUserId = 'U987654321';
    const mrUrl = 'https://gitlab.com/myteam/myproject/-/merge_requests/42';

    // Setup: Create user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );

    // Load channels into cache
    await loadMonitoredChannels();

    // Action: Send Slack message with MR URL
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: slackUserId,
        text: `Check this MR: ${mrUrl}`,
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    // Verify: Message was processed
    expect(result).toBe(true);

    // Verify: Job was enqueued in BullMQ
    const queue = getPRAnalysisQueue();
    const jobs = await queue.getJobs(['active', 'waiting']);
    expect(jobs.length).toBeGreaterThan(0);

    const job = jobs[0];
    const jobData = job.data as any;

    // Verify: Job contains correct data
    expect(jobData.mr_url).toBe(mrUrl);
    expect(jobData.slack_event_ts).toBe('1234567890.123456');
    expect(jobData.slack_channel_id).toBe(channelId);
    expect(jobData.slack_user_id).toBe(slackUserId);
    expect(jobData.notified_user_id).toBe(userId);

    // Verify: Job has priority
    expect(job.opts.priority).toBe(1);

    // Cleanup
    await job.remove();
  });

  // Test 2: Deduplication across flow
  it('should deduplicate MR within same day', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440001';
    const workspaceId = 'T0000000000';
    const channelId = 'C1234567890';
    const slackUserId = 'U987654321';
    const mrUrl = 'https://gitlab.com/myteam/myproject/-/merge_requests/99';

    // Setup
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );
    await query(
      'INSERT INTO pr_cache (user_id, mr_url, mr_id, processed_at) VALUES ($1, $2, $3, NOW())',
      [userId, mrUrl, 99]
    );

    await loadMonitoredChannels();

    // First attempt - should be skipped due to dedup
    const result1 = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: slackUserId,
        text: `Check this MR: ${mrUrl}`,
        ts: '1111111111.111111',
      },
      workspaceId,
      userId
    );

    expect(result1).toBe(false);

    // Verify no job was enqueued
    const queue = getPRAnalysisQueue();
    const jobs = await queue.getJobs(['active', 'waiting']);
    expect(jobs.length).toBe(0);
  });
});
