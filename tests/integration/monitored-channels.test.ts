import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initializeDatabase, closePool, query } from '../../src/config/database.js';
import {
  loadMonitoredChannels,
  isChannelMonitored,
  getMonitoredChannels,
  getMonitoredChannel,
  getLastLoadTime,
  stopMonitoredChannelsReload,
} from '../../src/config/slack-channels.js';
import { setupTestDatabase, cleanupDatabase } from './test-utils.js';

describe('Monitored Channels Configuration', () => {
  beforeEach(async () => {
    initializeDatabase();
    await setupTestDatabase();
    stopMonitoredChannelsReload();
  });

  afterEach(async () => {
    stopMonitoredChannelsReload();
    await cleanupDatabase();
    await closePool();
  });

  // Test 1: Load channels from database
  it('should load monitored channels from database', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const workspaceId = 'T0000000000';
    const channelId = 'C1234567890';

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

    // Load channels
    await loadMonitoredChannels();

    const channels = getMonitoredChannels();
    expect(channels).toHaveLength(1);
    expect(channels[0]?.workspace_id).toBe(workspaceId);
    expect(channels[0]?.channel_id).toBe(channelId);
  });

  // Test 2: Reload auto-triggers periodically
  it('should be callable repeatedly (for auto-reload)', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440001';
    const workspaceId = 'T0000000000';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );

    // First load
    await loadMonitoredChannels();
    expect(getMonitoredChannels()).toHaveLength(0);

    // Add channel
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C1111111111', userId, true]
    );

    // Reload
    await loadMonitoredChannels();
    expect(getMonitoredChannels()).toHaveLength(1);

    // Add another channel
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C2222222222', userId, true]
    );

    // Reload again
    await loadMonitoredChannels();
    expect(getMonitoredChannels()).toHaveLength(2);
  });

  // Test 3: Respects enabled flag
  it('should filter out disabled channels', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440002';
    const workspaceId = 'T0000000000';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );

    // Insert enabled channel
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C1111111111', userId, true]
    );

    // Insert disabled channel
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C2222222222', userId, false]
    );

    // Load channels
    await loadMonitoredChannels();

    const channels = getMonitoredChannels();
    expect(channels).toHaveLength(1);
    expect(channels[0]?.channel_id).toBe('C1111111111');
  });

  // Test 4: isChannelMonitored utility
  it('should correctly check if channel is monitored', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440003';
    const workspaceId = 'T0000000000';

    // Insert user and channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C1111111111', userId, true]
    );

    await loadMonitoredChannels();

    expect(isChannelMonitored('C1111111111', workspaceId)).toBe(true);
    expect(isChannelMonitored('C2222222222', workspaceId)).toBe(false);
  });

  // Test 5: getMonitoredChannel utility
  it('should retrieve specific monitored channel', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440004';
    const workspaceId = 'T0000000000';

    // Insert user and channel
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );
    await query(
      'INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'C1111111111', userId, true]
    );

    await loadMonitoredChannels();

    const channel = getMonitoredChannel('C1111111111', workspaceId);
    expect(channel).toBeDefined();
    expect(channel?.user_id).toBe(userId);
  });

  // Test 6: getLastLoadTime
  it('should track last load time', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440005';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );

    const beforeLoad = Date.now();
    await loadMonitoredChannels();
    const afterLoad = Date.now();

    const lastLoadTime = getLastLoadTime();
    expect(lastLoadTime).toBeGreaterThanOrEqual(beforeLoad);
    expect(lastLoadTime).toBeLessThanOrEqual(afterLoad);
  });
});
