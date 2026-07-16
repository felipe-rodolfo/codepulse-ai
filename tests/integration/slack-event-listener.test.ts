import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initializeDatabase, closePool, query } from '../../src/config/database.js';
import { initializeRedis, getPRAnalysisQueue, closeRedis } from '../../src/config/redis.js';
import { handleSlackMessageEvent } from '../../src/handlers/slackEventHandler.js';
import { loadMonitoredChannels } from '../../src/config/slack-channels.js';
import { setupTestDatabase, cleanupDatabase } from './test-utils.js';

describe('Slack Event Listener Integration', () => {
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

  // Test 1: Valid message with URL → job enqueued
  it('should enqueue job for valid message with MR URL', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';
    const slackUserId = 'U987654321';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );

    // Insert monitored channel
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );

    // Load monitored channels
    await loadMonitoredChannels();

    // Process message event
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: slackUserId,
        text: 'Check this MR: https://gitlab.com/team/project/-/merge_requests/42',
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    expect(result).toBe(true);

    // Verify job was enqueued
    const queue = getPRAnalysisQueue();
    const jobs = await queue.getJobs(['active', 'waiting']);
    expect(jobs.length).toBeGreaterThan(0);
  });

  // Test 2: Message without URL → ignored
  it('should ignore message without MR URL', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440001';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';

    // Insert user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );
    await loadMonitoredChannels();

    // Process message event without URL
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: 'U987654321',
        text: 'This is just a regular message',
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    expect(result).toBe(false);
  });

  // Test 3: Channel not monitored → ignored
  it('should ignore message from unmonitored channel', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440002';
    const channelId = 'C1111111111';
    const workspaceId = 'T0000000000';

    // Insert user but don't add monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await loadMonitoredChannels();

    // Process message event from unmonitored channel
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: 'U987654321',
        text: 'Check this MR: https://gitlab.com/team/project/-/merge_requests/42',
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    expect(result).toBe(false);
  });

  // Test 4: Duplicate MR today → ignored
  it('should skip duplicate MR processed today', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440003';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';
    const mrUrl = 'https://gitlab.com/team/project/-/merge_requests/42';

    // Insert user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );

    // Pre-populate pr_cache with today's MR
    await query(
      'INSERT INTO pr_cache (user_id, mr_url, mr_id, processed_at) VALUES ($1, $2, $3, NOW())',
      [userId, mrUrl, 42]
    );

    await loadMonitoredChannels();

    // Try to process the same MR again
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: 'U987654321',
        text: `Check this MR: ${mrUrl}`,
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    expect(result).toBe(false);
  });

  // Test 5: WIP/draft MR → processed normally
  it('should process WIP or draft MR normally', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440004';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';

    // Insert user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );
    await loadMonitoredChannels();

    // Process WIP message
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: 'U987654321',
        text: 'WIP: Check this MR: https://gitlab.com/team/project/-/merge_requests/99',
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    expect(result).toBe(true);
  });

  // Test 6: Job contains all required fields
  it('should enqueue job with all required fields', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440005';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';
    const slackUserId = 'U987654321';
    const eventTs = '1234567890.123456';

    // Insert user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );
    await loadMonitoredChannels();

    // Process message
    await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: slackUserId,
        text: 'Check this MR: https://gitlab.com/team/project/-/merge_requests/42',
        ts: eventTs,
      },
      workspaceId,
      userId
    );

    // Get the enqueued job
    const queue = getPRAnalysisQueue();
    const jobs = await queue.getJobs(['active', 'waiting']);
    expect(jobs.length).toBeGreaterThan(0);

    const job = jobs[0];
    const jobData = job.data as any;

    expect(jobData.mr_url).toBe('https://gitlab.com/team/project/-/merge_requests/42');
    expect(jobData.slack_event_ts).toBe(eventTs);
    expect(jobData.slack_channel_id).toBe(channelId);
    expect(jobData.slack_user_id).toBe(slackUserId);
    expect(jobData.notified_user_id).toBe(userId);
    expect(jobData.detected_at).toBeDefined();
  });

  // Test 7: Multiple MRs in one message
  it('should process only the first MR in message with multiple URLs', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440006';
    const channelId = 'C1234567890';
    const workspaceId = 'T0000000000';

    // Insert user and monitored channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, channelId, userId, true]
    );
    await loadMonitoredChannels();

    // Process message with multiple URLs
    const result = await handleSlackMessageEvent(
      {
        type: 'message',
        channel: channelId,
        user: 'U987654321',
        text: 'MR1: https://gitlab.com/team/project/-/merge_requests/11 and MR2: https://gitlab.com/team/project/-/merge_requests/22',
        ts: '1234567890.123456',
      },
      workspaceId,
      userId
    );

    // Should process (only first URL is extracted)
    expect(result).toBe(true);
  });
});
