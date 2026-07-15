export const gitlabOAuthSuccessResponse = {
  access_token: 'glpat-abc123xyz789',
  token_type: 'Bearer',
  expires_in: 7200,
  refresh_token: 'glrt-refresh-token-xyz',
  scope: 'api read_repository',
  created_at: Math.floor(Date.now() / 1000),
};

export const gitlabOAuthFailureResponse = {
  error: 'invalid_code',
  error_description: 'The authorization code is invalid',
};

export const gitlabUserResponse = {
  id: 123456,
  username: 'felipe.rodolfo',
  name: 'Felipe Rodolfo',
  state: 'active',
  avatar_url: 'https://www.gravatar.com/avatar/avatar.jpg',
  web_url: 'https://gitlab.com/felipe.rodolfo',
  email: 'felipe@example.com',
  created_at: '2023-01-01T00:00:00.000Z',
  bio: 'Developer',
  twitter: '@felipe',
  linkedin: 'felipe-rodolfo',
  last_activity_on: '2023-12-15',
  is_admin: false,
  is_bot: false,
};

export const gitlabMergeRequestResponse = {
  id: 1,
  iid: 1,
  project_id: 123,
  title: 'Test MR',
  description: 'Test description',
  state: 'opened',
  created_at: '2023-12-15T00:00:00.000Z',
  updated_at: '2023-12-15T00:00:00.000Z',
  author: {
    id: 123456,
    username: 'felipe.rodolfo',
    name: 'Felipe Rodolfo',
  },
  source_branch: 'feature/test',
  target_branch: 'main',
  work_in_progress: false,
  merge_when_pipeline_succeeds: false,
  approval_required: false,
};
