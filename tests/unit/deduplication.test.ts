import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { query } from '../../src/config/database.js';
import { initializeDatabase, closePool } from '../../src/config/database.js';
import { setupTestDatabase, cleanupDatabase } from '../integration/test-utils.js';

describe('Deduplication Logic', () => {
  beforeEach(async () => {
    initializeDatabase();
    await setupTestDatabase();
  });

  afterEach(async () => {
    await cleanupDatabase();
    await closePool();
  });

  // Test 1: Allows new MR (not in cache)
  it('should allow new MR that does not exist in cache', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const mrUrl = 'https://gitlab.com/team/project/-/merge_requests/123';

    // Insert a user first (required for foreign key)
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test@example.com']
    );

    // Check if MR was processed today
    const result = await query<{ already_processed: boolean }>(
      `SELECT COUNT(*) > 0 as already_processed
       FROM pr_cache
       WHERE user_id = $1
         AND mr_url = $2
         AND DATE(processed_at) = CURRENT_DATE`,
      [userId, mrUrl]
    );

    expect(result.rows[0]?.already_processed).toBe(false);
  });

  // Test 2: Blocks MR posted today
  it('should block MR that was already processed today', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440001';
    const mrUrl = 'https://gitlab.com/team/project/-/merge_requests/456';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test2@example.com']
    );

    // Insert MR in cache (processed today)
    await query(
      'INSERT INTO pr_cache (user_id, mr_url, mr_id, processed_at) VALUES ($1, $2, $3, NOW())',
      [userId, mrUrl, 456]
    );

    // Check if MR was processed today
    const result = await query<{ already_processed: boolean }>(
      `SELECT COUNT(*) > 0 as already_processed
       FROM pr_cache
       WHERE user_id = $1
         AND mr_url = $2
         AND DATE(processed_at) = CURRENT_DATE`,
      [userId, mrUrl]
    );

    expect(result.rows[0]?.already_processed).toBe(true);
  });

  // Test 3: Allows MR posted yesterday
  it('should allow MR that was processed yesterday (date cutoff passed)', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440002';
    const mrUrl = 'https://gitlab.com/team/project/-/merge_requests/789';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test3@example.com']
    );

    // Insert MR in cache with yesterday's timestamp
    await query(
      'INSERT INTO pr_cache (user_id, mr_url, mr_id, processed_at) VALUES ($1, $2, $3, NOW() - INTERVAL \'1 day\')',
      [userId, mrUrl, 789]
    );

    // Check if MR was processed today
    const result = await query<{ already_processed: boolean }>(
      `SELECT COUNT(*) > 0 as already_processed
       FROM pr_cache
       WHERE user_id = $1
         AND mr_url = $2
         AND DATE(processed_at) = CURRENT_DATE`,
      [userId, mrUrl]
    );

    expect(result.rows[0]?.already_processed).toBe(false);
  });

  // Test 4: Allows different MR from same project
  it('should allow different MR from the same project', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440003';
    const mrUrl1 = 'https://gitlab.com/team/project/-/merge_requests/111';
    const mrUrl2 = 'https://gitlab.com/team/project/-/merge_requests/222';

    // Insert user
    await query(
      'INSERT INTO users (id, email) VALUES ($1, $2)',
      [userId, 'test4@example.com']
    );

    // Insert first MR in cache (processed today)
    await query(
      'INSERT INTO pr_cache (user_id, mr_url, mr_id, processed_at) VALUES ($1, $2, $3, NOW())',
      [userId, mrUrl1, 111]
    );

    // Check if second MR was processed today
    const result = await query<{ already_processed: boolean }>(
      `SELECT COUNT(*) > 0 as already_processed
       FROM pr_cache
       WHERE user_id = $1
         AND mr_url = $2
         AND DATE(processed_at) = CURRENT_DATE`,
      [userId, mrUrl2]
    );

    expect(result.rows[0]?.already_processed).toBe(false);
  });
});
