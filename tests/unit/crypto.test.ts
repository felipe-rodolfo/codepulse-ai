import { describe, it, expect } from 'vitest';
import {
  encryptToken,
  decryptToken,
  hashToken,
  verifyTokenHash,
  generateEncryptionKey,
} from '../../src/lib/crypto.js';

describe('Crypto Module', () => {
  let encryptionKey: string;

  it('should generate encryption key', () => {
    encryptionKey = generateEncryptionKey();
    expect(encryptionKey).toBeTruthy();
    expect(encryptionKey.length).toBeGreaterThan(0);
    // Should be base64 encoded
    expect(() => Buffer.from(encryptionKey, 'base64')).not.toThrow();
  });

  it('should encrypt and decrypt token with success', async () => {
    const token = 'mock_slack_bot_token_123456789';
    const encrypted = await encryptToken(token, encryptionKey);

    expect(encrypted).toBeTruthy();
    expect(encrypted).not.toBe(token);
    expect(encrypted).toContain(':'); // Format: iv:authTag:encrypted

    const decrypted = await decryptToken(encrypted, encryptionKey);
    expect(decrypted).toBe(token);
  });

  it('should detect corrupted token (invalid format)', async () => {
    const invalidToken = 'invalid:format';
    await expect(decryptToken(invalidToken, encryptionKey)).rejects.toThrow();
  });

  it('should detect corrupted token (wrong key)', async () => {
    const token = 'mock_slack_bot_token_123456789';
    const encrypted = await encryptToken(token, encryptionKey);

    const wrongKey = generateEncryptionKey();
    await expect(decryptToken(encrypted, wrongKey)).rejects.toThrow();
  });

  it('should hash token with argon2', async () => {
    const token = 'mock_slack_bot_token_123456789';
    const hash = await hashToken(token);

    expect(hash).toBeTruthy();
    expect(hash.length).toBeGreaterThan(0);
    // Argon2 hashes start with $argon2
    expect(hash).toMatch(/^\$argon2/);
  });

  it('should verify token hash correctly', async () => {
    const token = 'mock_slack_bot_token_123456789';
    const hash = await hashToken(token);

    const isValid = await verifyTokenHash(token, hash);
    expect(isValid).toBe(true);
  });

  it('should reject invalid token hash', async () => {
    const token = 'mock_slack_bot_token_123456789';
    const wrongToken = 'mock_slack_bot_token_123456789';
    const hash = await hashToken(token);

    const isValid = await verifyTokenHash(wrongToken, hash);
    expect(isValid).toBe(false);
  });

  it('should encrypt different tokens differently', async () => {
    const token1 = 'mock_slack_bot_token_123456789';
    const token2 = 'mock_slack_bot_token_123456789';

    const encrypted1 = await encryptToken(token1, encryptionKey);
    const encrypted2 = await encryptToken(token2, encryptionKey);

    expect(encrypted1).not.toBe(encrypted2);

    const decrypted1 = await decryptToken(encrypted1, encryptionKey);
    const decrypted2 = await decryptToken(encrypted2, encryptionKey);

    expect(decrypted1).toBe(token1);
    expect(decrypted2).toBe(token2);
  });

  it('should handle empty token', async () => {
    const emptyToken = '';
    const encrypted = await encryptToken(emptyToken, encryptionKey);
    const decrypted = await decryptToken(encrypted, encryptionKey);

    expect(decrypted).toBe(emptyToken);
  });

  it('should handle long token', async () => {
    const longToken = 'x'.repeat(10000);
    const encrypted = await encryptToken(longToken, encryptionKey);
    const decrypted = await decryptToken(encrypted, encryptionKey);

    expect(decrypted).toBe(longToken);
  });
});
