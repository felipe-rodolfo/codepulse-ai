import { describe, it, expect, beforeEach, vi } from 'vitest';
import crypto from 'crypto';
import { verifySlackSignature } from '../../src/middleware/slack-verification.js';

describe('Slack Verification Middleware', () => {
  const signingSecret = 'test-signing-secret';
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = '{"type":"event_callback","event":{"type":"message"}}';

  // Helper to create a valid signature
  function createSignature(secret: string, ts: string, requestBody: string): string {
    const baseString = `v0:${ts}:${requestBody}`;
    return `v0=${crypto
      .createHmac('sha256', secret)
      .update(baseString)
      .digest('hex')}`;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 1: Valid signature
  it('should validate correct Slack signature', () => {
    const signature = createSignature(signingSecret, timestamp, body);
    const isValid = verifySlackSignature(body, timestamp, signature);

    expect(isValid).toBe(true);
  });

  // Test 2: Invalid signature (tampering)
  it('should reject invalid signature (tampering detected)', () => {
    const invalidSignature = 'v0=invalid_signature_12345';
    const isValid = verifySlackSignature(body, timestamp, invalidSignature);

    expect(isValid).toBe(false);
  });

  // Test 3: Old timestamp (replay attack)
  it('should reject request with timestamp older than 5 minutes', () => {
    const oldTimestamp = (Math.floor(Date.now() / 1000) - 400).toString(); // 6+ minutes old
    const signature = createSignature(signingSecret, oldTimestamp, body);
    const isValid = verifySlackSignature(body, oldTimestamp, signature);

    expect(isValid).toBe(false);
  });

  it('should handle current timestamp with tolerance', () => {
    // Create a signature with current timestamp
    const currentTimestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createSignature(signingSecret, currentTimestamp, body);
    const isValid = verifySlackSignature(body, currentTimestamp, signature);

    expect(isValid).toBe(true);
  });

  it('should reject signature with wrong body', () => {
    const signature = createSignature(signingSecret, timestamp, body);
    const differentBody = '{"type":"event_callback","event":{"type":"different"}}';
    const isValid = verifySlackSignature(differentBody, timestamp, signature);

    expect(isValid).toBe(false);
  });
});
