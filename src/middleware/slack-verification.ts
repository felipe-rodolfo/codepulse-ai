/**
 * Slack Event Verification Middleware
 *
 * Validates:
 * 1. Event signature (HMAC-SHA256)
 * 2. Request timestamp (prevents replay attacks)
 */

import crypto from 'crypto';
import { config } from '../config/env.js';
import { logger } from '../lib/logger.js';

// Store recent nonces to prevent replay attacks
const recentNonces = new Set<string>();

// Clean up nonces older than 5 minutes
setInterval(() => {
  // This is a simple in-memory store; in production, use Redis or similar
  recentNonces.clear();
}, 5 * 60 * 1000);

/**
 * Verify Slack request signature
 * https://api.slack.com/authentication/verifying-requests-from-slack
 *
 * @param body - Raw request body as string
 * @param timestamp - X-Slack-Request-Timestamp header
 * @param signature - X-Slack-Signature header
 * @returns true if signature is valid, false otherwise
 */
export function verifySlackSignature(
  body: string,
  timestamp: string,
  signature: string
): boolean {
  const signingSecret = config.slack.signingSecret;

  // Validate timestamp is recent (prevent replay attacks)
  const requestTimestampSeconds = parseInt(timestamp, 10);
  const currentTimestampSeconds = Math.floor(Date.now() / 1000);

  // Allow up to 5 minutes skew
  if (Math.abs(currentTimestampSeconds - requestTimestampSeconds) > 300) {
    logger.warn(
      { timestamp, currentTimestamp: currentTimestampSeconds },
      'Request timestamp too old, possible replay attack'
    );
    return false;
  }

  // Check for nonce replay
  const nonce = `${timestamp}-${body.substring(0, 50)}`;
  if (recentNonces.has(nonce)) {
    logger.warn({ nonce }, 'Duplicate nonce detected, possible replay attack');
    return false;
  }
  recentNonces.add(nonce);

  // Compute signature
  const baseString = `v0:${timestamp}:${body}`;
  const computedSignature = `v0=${crypto
    .createHmac('sha256', signingSecret)
    .update(baseString)
    .digest('hex')}`;

  // Constant-time comparison
  const isValid = crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(computedSignature)
  );

  if (!isValid) {
    logger.warn(
      { providedSignature: signature, computedSignature },
      'Invalid Slack signature'
    );
  }

  return isValid;
}
