import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';
import { hash, verify } from 'argon2';
import { logger } from './logger.js';

/**
 * Token Encryption with AES-256-GCM
 */

const ALGORITHM = 'aes-256-gcm';
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;

export async function encryptToken(token: string, key: string): Promise<string> {
  try {
    // Decode key from base64
    const keyBuffer = Buffer.from(key, 'base64');

    // Generate random IV
    const iv = randomBytes(16);

    // Create cipher
    const cipher = createCipheriv(ALGORITHM, keyBuffer, iv);

    // Encrypt token
    let encrypted = cipher.update(token, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    // Get authentication tag
    const authTag = cipher.getAuthTag();

    // Combine IV + authTag + encrypted data
    const combined = iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted;

    return combined;
  } catch (error) {
    logger.error({ error }, 'Failed to encrypt token');
    throw new Error('Token encryption failed');
  }
}

export async function decryptToken(encrypted: string, key: string): Promise<string> {
  try {
    // Decode key from base64
    const keyBuffer = Buffer.from(key, 'base64');

    // Split IV, authTag, and encrypted data
    const [ivHex, authTagHex, encryptedData] = encrypted.split(':');

    if (!ivHex || !authTagHex || !encryptedData) {
      throw new Error('Invalid encrypted token format');
    }

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    // Create decipher
    const decipher = createDecipheriv(ALGORITHM, keyBuffer, iv);
    decipher.setAuthTag(authTag);

    // Decrypt token
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (error) {
    logger.error({ error }, 'Failed to decrypt token');
    throw new Error('Token decryption failed');
  }
}

export async function hashToken(token: string): Promise<string> {
  try {
    return await hash(token, {
      type: 2, // argon2id
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to hash token');
    throw new Error('Token hashing failed');
  }
}

export async function verifyTokenHash(token: string, hash: string): Promise<boolean> {
  try {
    return await verify(hash, token);
  } catch (error) {
    logger.debug({ error }, 'Token verification failed');
    return false;
  }
}

export function generateEncryptionKey(): string {
  // Generate 32-byte (256-bit) random key and encode as base64
  const key = randomBytes(32);
  return key.toString('base64');
}

export function deriveKeyFromPassword(password: string, salt: Buffer = randomBytes(SALT_LENGTH)): {
  key: Buffer;
  salt: Buffer;
} {
  const key = scryptSync(password, salt, 32);
  return { key, salt };
}
