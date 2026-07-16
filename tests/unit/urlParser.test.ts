import { describe, it, expect } from 'vitest';
import { parseGitLabUrl, extractGitLabUrls } from '../../src/lib/urlParser.js';

describe('URL Parser - GitLab Merge Requests', () => {
  // Test 1: Parse valid URL
  it('should parse valid GitLab URL with simple project path', () => {
    const url = 'https://gitlab.com/team/project/-/merge_requests/123';
    const result = parseGitLabUrl(url);

    expect(result).not.toBeNull();
    expect(result?.project_path).toBe('team/project');
    expect(result?.mr_id).toBe(123);
  });

  // Test 2: Parse URL with subgroups
  it('should parse GitLab URL with subgroups', () => {
    const url = 'https://gitlab.com/group/subgroup/project/-/merge_requests/456';
    const result = parseGitLabUrl(url);

    expect(result).not.toBeNull();
    expect(result?.project_path).toBe('group/subgroup/project');
    expect(result?.mr_id).toBe(456);
  });

  // Test 3: Reject GitHub URLs
  it('should reject GitHub URLs', () => {
    const url = 'https://github.com/owner/repo/pull/123';
    const result = parseGitLabUrl(url);

    expect(result).toBeNull();
  });

  // Test 4: Reject malformed URLs
  it('should reject malformed GitLab URL', () => {
    const url = 'https://gitlab.com/merge_requests/abc';
    const result = parseGitLabUrl(url);

    expect(result).toBeNull();
  });

  // Test 5: Support self-hosted GitLab
  it('should support self-hosted GitLab instances', () => {
    const url = 'https://gitlab.mycompany.com/internal/project/-/merge_requests/789';
    const result = parseGitLabUrl(url);

    expect(result).not.toBeNull();
    expect(result?.project_path).toBe('internal/project');
    expect(result?.mr_id).toBe(789);
  });

  it('should extract all GitLab URLs from text', () => {
    const text = 'Check this MR: https://gitlab.com/team/project/-/merge_requests/42 and this one https://gitlab.com/other/project/-/merge_requests/99';
    const results = extractGitLabUrls(text);

    expect(results).toHaveLength(2);
    expect(results[0]?.mr_id).toBe(42);
    expect(results[1]?.mr_id).toBe(99);
  });

  it('should handle URLs with query parameters', () => {
    const url = 'https://gitlab.com/team/project/-/merge_requests/123?tab=changes';
    const result = parseGitLabUrl(url);

    expect(result).not.toBeNull();
    expect(result?.mr_id).toBe(123);
  });

  it('should reject invalid MR IDs', () => {
    const url = 'https://gitlab.com/team/project/-/merge_requests/0';
    const result = parseGitLabUrl(url);

    expect(result).toBeNull();
  });

  it('should reject non-string input', () => {
    const result = parseGitLabUrl(null as any);
    expect(result).toBeNull();
  });
});
