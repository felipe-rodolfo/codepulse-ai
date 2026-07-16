/**
 * URL Parser for GitLab Merge Request URLs
 *
 * Extracts project path and MR ID from URLs like:
 * - https://gitlab.com/team/project/-/merge_requests/123
 * - https://gitlab.com/group/subgroup/project/-/merge_requests/456
 * - https://gitlab.mycompany.com/path/to/project/-/merge_requests/789
 */

import type { ParsedMRUrl } from '../types/index.js';
import { logger } from './logger.js';

/**
 * GitLab URL regex pattern
 * Matches: https://[domain]/[path]/-/merge_requests/[id]
 * Captures:
 * 1. domain (gitlab.com, gitlab.mycompany.com, etc.)
 * 2. project_path (team/project, group/subgroup/project, etc.)
 * 3. mr_id (digits)
 */
const GITLAB_URL_REGEX =
  /^https:\/\/([^/]+)\/(.*?)\/-\/merge_requests\/(\d+)(?:\?.*)?$/;

/**
 * Parse a GitLab Merge Request URL
 * @param url - The URL to parse
 * @returns Parsed URL with project_path and mr_id, or null if invalid
 */
export function parseGitLabUrl(url: string): ParsedMRUrl | null {
  if (!url || typeof url !== 'string') {
    logger.debug({ url }, 'Invalid URL input: not a string');
    return null;
  }

  const match = url.match(GITLAB_URL_REGEX);

  if (!match || match.length < 4) {
    logger.debug({ url }, 'URL does not match GitLab merge request pattern');
    return null;
  }

  const [, domain, projectPath, mrIdStr] = match;

  // Validate domain contains gitlab
  if (!domain.toLowerCase().includes('gitlab')) {
    logger.debug({ domain }, 'Domain is not a GitLab instance');
    return null;
  }

  // Validate project path is not empty
  if (!projectPath || projectPath.trim() === '') {
    logger.debug({ url }, 'Invalid project path in URL');
    return null;
  }

  const mrId = parseInt(mrIdStr, 10);

  if (isNaN(mrId) || mrId <= 0) {
    logger.debug({ mrIdStr }, 'Invalid MR ID');
    return null;
  }

  return {
    project_path: projectPath,
    mr_id: mrId,
  };
}

/**
 * Extract all GitLab URLs from text
 * @param text - Text that might contain GitLab URLs
 * @returns Array of parsed URLs
 */
export function extractGitLabUrls(text: string): ParsedMRUrl[] {
  if (!text || typeof text !== 'string') {
    return [];
  }

  // Find all https://... URLs in the text
  const urlRegex = /https:\/\/[^\s)]+/g;
  const urls = text.match(urlRegex) || [];

  return urls
    .map(url => parseGitLabUrl(url))
    .filter((url): url is ParsedMRUrl => url !== null);
}
