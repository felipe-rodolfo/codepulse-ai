/**
 * Slack Event Listener Service
 *
 * Connects to Slack via Socket Mode using @slack/bolt
 * Listens for message events and processes them
 */

import { App } from '@slack/bolt';
import { config } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { handleSlackMessageEvent } from '../handlers/slackEventHandler.js';

interface SlackMessage {
  type: string;
  channel: string;
  user: string;
  text: string;
  ts: string;
  bot_id?: string;
}

export class SlackEventListener {
  private app: App | null = null;
  private isConnected = false;

  /**
   * Initialize Slack Event Listener
   */
  async initialize(): Promise<void> {
    try {
      // Initialize Slack App with Socket Mode
      this.app = new App({
        token: config.slack.botToken,
        appToken: config.slack.appToken,
        socketMode: true,
      });

      // Register message event listener
      this.app.message(async ({ message, client }) => {
        try {
          const msg = message as SlackMessage;

          // Only process text messages from users (not bots)
          if (!msg.text || msg.bot_id) {
            return;
          }

          // Get workspace ID from client
          const workspaceId = await this.getWorkspaceId(client);

          // TODO: Get actual app user ID from context
          // For now, use a placeholder - this should come from authenticated user
          const appUserId = config.slack.clientId; // Placeholder

          // Process the message event
          await handleSlackMessageEvent(
            {
              type: 'message',
              channel: msg.channel,
              user: msg.user,
              text: msg.text,
              ts: msg.ts,
            },
            workspaceId,
            appUserId
          );
        } catch (error) {
          logger.error({ error }, 'Error processing Slack message event');
        }
      });

      // Start socket mode
      await this.app.start();
      this.isConnected = true;

      logger.info('Slack Event Listener initialized and connected');
    } catch (error) {
      logger.error({ error }, 'Failed to initialize Slack Event Listener');
      throw error;
    }
  }

  /**
   * Get workspace ID from Slack client
   */
  private async getWorkspaceId(client: any): Promise<string> {
    try {
      const info = await client.auth.test();
      return info.team_id || 'unknown';
    } catch (error) {
      logger.warn({ error }, 'Failed to get workspace ID, using placeholder');
      return 'unknown';
    }
  }

  /**
   * Check if listener is connected
   */
  isListenerConnected(): boolean {
    return this.isConnected;
  }

  /**
   * Close the listener and socket connection
   */
  async close(): Promise<void> {
    try {
      if (this.app) {
        await this.app.stop();
      }
      this.isConnected = false;
      logger.info('Slack Event Listener closed');
    } catch (error) {
      logger.error({ error }, 'Error closing Slack Event Listener');
    }
  }
}

// Export singleton instance
export const slackEventListener = new SlackEventListener();
