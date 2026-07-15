export const slackOAuthSuccessResponse = {
  ok: true,
  access_token: 'mock_slack_bot_token_123456789',
  token_type: 'bot',
  scope: 'chat:write,users:read',
  bot_user_id: 'U123456',
  app_id: 'A123456',
  team: {
    id: 'T123456',
    name: 'Test Workspace',
  },
  authed_user: {
    id: 'U456789',
    scope: 'chat:write',
    access_token: 'mock_slack_user_token_987654321',
    token_type: 'user',
  },
};

export const slackOAuthFailureResponse = {
  ok: false,
  error: 'invalid_code',
};

export const slackOAuthInvalidCodeResponse = {
  ok: false,
  error: 'invalid_code_expired',
};

export const slackUserInfoResponse = {
  ok: true,
  user: {
    id: 'U123456',
    team_id: 'T123456',
    name: 'testuser',
    deleted: false,
    profile: {
      email: 'test@example.com',
      real_name: 'Test User',
      display_name: 'Test User',
    },
    is_bot: false,
    is_app_user: false,
  },
};
