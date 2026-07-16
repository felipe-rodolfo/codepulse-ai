/**
 * Slack Monitored Channels Configuration Loader
 *
 * Loads and caches monitored channels from the database
 * Auto-refreshes every 5 minutes
 */

import { query } from './database.js';
import { logger } from '../lib/logger.js';
import type { MonitoredChannel } from '../types/index.js';

let cachedChannels: MonitoredChannel[] = [];
let lastLoadTime = 0;
let loadInterval: NodeJS.Timeout | null = null;

/**
 * Load monitored channels from database
 */
export async function loadMonitoredChannels(): Promise<void> {
  try {
    const result = await query<{
      slack_workspace_id: string;
      slack_channel_id: string;
      user_id: string;
    }>(
      `SELECT slack_workspace_id, slack_channel_id, user_id
       FROM monitored_channels
       WHERE enabled = TRUE`
    );

    cachedChannels = result.rows.map(row => ({
      workspace_id: row.slack_workspace_id,
      channel_id: row.slack_channel_id,
      user_id: row.user_id,
    }));

    lastLoadTime = Date.now();
    logger.info(
      { count: cachedChannels.length },
      'Monitored channels loaded from database'
    );
  } catch (error) {
    logger.error({ error }, 'Failed to load monitored channels');
    throw error;
  }
}

/**
 * Start auto-reload of monitored channels (every 5 minutes)
 */
export function startMonitoredChannelsReload(): void {
  if (loadInterval) {
    return;
  }

  loadInterval = setInterval(async () => {
    try {
      await loadMonitoredChannels();
    } catch (error) {
      logger.error({ error }, 'Auto-reload of monitored channels failed');
    }
  }, 5 * 60 * 1000); // 5 minutes

  logger.debug('Monitored channels auto-reload started (5 min interval)');
}

/**
 * Stop auto-reload of monitored channels
 */
export function stopMonitoredChannelsReload(): void {
  if (loadInterval) {
    clearInterval(loadInterval);
    loadInterval = null;
    logger.debug('Monitored channels auto-reload stopped');
  }
}

/**
 * Check if a channel is being monitored
 * @param channelId - Slack channel ID
 * @param workspaceId - Slack workspace ID
 * @returns true if channel is monitored, false otherwise
 */
export function isChannelMonitored(channelId: string, workspaceId: string): boolean {
  return cachedChannels.some(
    ch =>
      ch.channel_id === channelId &&
      ch.workspace_id === workspaceId
  );
}

/**
 * Get all monitored channels
 */
export function getMonitoredChannels(): MonitoredChannel[] {
  return [...cachedChannels];
}

/**
 * Get monitored channel info
 */
export function getMonitoredChannel(
  channelId: string,
  workspaceId: string
): MonitoredChannel | undefined {
  return cachedChannels.find(
    ch =>
      ch.channel_id === channelId &&
      ch.workspace_id === workspaceId
  );
}

/**
 * Get last load time
 */
export function getLastLoadTime(): number {
  return lastLoadTime;
}
