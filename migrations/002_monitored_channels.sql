-- T02: Add monitored_channels table for Slack event listener

CREATE TABLE IF NOT EXISTS monitored_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slack_workspace_id VARCHAR(20) NOT NULL,
  slack_channel_id VARCHAR(20) NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(slack_workspace_id, slack_channel_id, user_id)
);

-- Create indices
CREATE INDEX IF NOT EXISTS idx_monitored_channels_workspace ON monitored_channels(slack_workspace_id);
CREATE INDEX IF NOT EXISTS idx_monitored_channels_enabled ON monitored_channels(enabled) WHERE enabled = TRUE;

-- Add trigger for updated_at
CREATE TRIGGER update_monitored_channels_updated_at
BEFORE UPDATE ON monitored_channels
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();
