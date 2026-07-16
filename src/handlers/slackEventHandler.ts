/**
 * Slack Event Handler
 *
 * Processes incoming Slack message events:
 * 1. Extracts GitLab MR URLs from message text
 * 2. Checks if channel is monitored
 * 3. Checks for deduplication (already processed today)
 * 4. Enqueues job to pr-analysis queue
 */

import { parseGitLabUrl } from '../lib/urlParser.js';
import { getPRAnalysisQueue } from '../config/redis.js';
import { query } from '../config/database.js';
import { getMonitoredChannel } from '../config/slack-channels.js';
import { logger } from '../lib/logger.js';
import type { PRAnalysisJob } from '../types/index.js';

interface SlackMessageEvent {
  type: 'message';
  channel: string;
  user: string;
  text: string;
  ts: string;
}

/**
 * Process a Slack message event
 * @param event - Slack message event
 * @param workspaceId - Slack workspace ID
 * @param userId - App user ID (who receives notifications)
 * @returns true if message was processed and job enqueued, false if ignored
 */
export async function handleSlackMessageEvent(
  event: SlackMessageEvent,
  workspaceId: string,
  userId: string
): Promise<boolean> {
  const { channel, user, text, ts } = event;

  // Validate required fields
  if (!channel || !user || !text || !ts) {
    logger.debug(
      { channel, user, text, ts },
      'Slack message event missing required fields'
    );
    return false;
  }

  // Check if channel is monitored
  const monitoredChannel = getMonitoredChannel(channel, workspaceId);
  if (!monitoredChannel) {
    logger.debug(
      { channel, workspaceId },
      'Channel not monitored, ignoring message'
    );
    return false;
  }

  // Extract GitLab URL from message
  const mrUrl = parseGitLabUrl(text);
  if (!mrUrl) {
    logger.debug({ text }, 'No GitLab MR URL found in message');
    return false;
  }

  // Reconstruct full URL
  const fullUrl = `https://gitlab.com/${mrUrl.project_path}/-/merge_requests/${mrUrl.mr_id}`;

  // Check for deduplication (already processed today)
  const isDuplicate = await checkDuplicateToday(userId, fullUrl);
  if (isDuplicate) {
    logger.debug(
      { userId, mrUrl: fullUrl },
      'MR already processed today, skipping'
    );
    return false;
  }

  // Enqueue job to pr-analysis queue
  try {
    const job = await enqueuePRAnalysisJob({
      mr_url: fullUrl,
      slack_event_ts: ts,
      slack_channel_id: channel,
      slack_user_id: user,
      notified_user_id: monitoredChannel.user_id,
      detected_at: new Date().toISOString(),
    });

    logger.info(
      {
        jobId: job.id,
        mrUrl: fullUrl,
        channel,
        user,
      },
      'PR analysis job enqueued'
    );

    return true;
  } catch (error) {
    logger.error(
      { error, mrUrl: fullUrl, channel },
      'Failed to enqueue PR analysis job'
    );
    throw error;
  }
}

/**
 * Check if an MR URL has already been processed today
 * @param userId - User ID
 * @param mrUrl - MR URL
 * @returns true if already processed today, false otherwise
 */
async function checkDuplicateToday(userId: string, mrUrl: string): Promise<boolean> {
  try {
    const result = await query<{ already_processed: boolean }>(
      `SELECT COUNT(*) > 0 as already_processed
       FROM pr_cache
       WHERE user_id = $1
         AND mr_url = $2
         AND DATE(processed_at) = CURRENT_DATE`,
      [userId, mrUrl]
    );

    return result.rows[0]?.already_processed || false;
  } catch (error) {
    logger.error(
      { error, userId, mrUrl },
      'Failed to check duplicate MR'
    );
    // On error, allow processing (fail open)
    return false;
  }
}

/**
 * Enqueue a PR analysis job
 * @param jobData - Job data to enqueue
 * @returns The enqueued job
 */
async function enqueuePRAnalysisJob(jobData: PRAnalysisJob) {
  const queue = getPRAnalysisQueue();

  const job = await queue.add('analyze', jobData, {
    priority: 1, // Maximum priority
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 1000,
    },
  });

  return job;
}
