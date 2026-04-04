import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult, readNumberParam } from "openclaw/plugin-sdk/provider-web-search";
import type { OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { resolveMoodleCredentials } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodleNotificationsSchema = Type.Object(
  {
    limit: Type.Optional(
      Type.Number({ description: "Maximum notifications to return. Default: 20.", minimum: 1, maximum: 100 }),
    ),
  },
  { additionalProperties: false },
);

export function createMoodleNotificationsTool(api: OpenClawPluginApi, ctx?: OpenClawPluginToolContext) {
  const senderId = ctx?.requesterSenderId;

  return {
    name: "moodle_notifications",
    label: "Moodle Notifications",
    description: "Get recent notifications and announcements from Moodle.",
    parameters: MoodleNotificationsSchema,
    execute: async (_toolCallId: string, rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const { baseUrl, username, password, sessionKey } = resolveMoodleCredentials(pluginConfig, senderId);

      if (!username || !password) {
        return jsonResult({ error: "No Moodle credentials configured for this user. Ask the bot owner to add your sender ID to the Moodle plugin config." });
      }

      const limit = readNumberParam(rawParams, "limit", { integer: true }) ?? 20;

      try {
        const page = await ensureLoggedIn(baseUrl, username, password, sessionKey);
        const notifUrl = `${baseUrl}/message/output/popup/notifications.php`;
        await page.goto(notifUrl, { timeout: 30_000, waitUntil: "load" });
        if (await reLoginIfNeeded(page, baseUrl, username, password, sessionKey)) {
          await page.goto(notifUrl, { timeout: 30_000, waitUntil: "load" });
        }

        // Wait briefly for notifications to render (they may load via JS)
        await page.waitForTimeout(2000);

        const notifications = await page.evaluate((maxItems: number) => {
          const items: Array<{
            title: string;
            message: string;
            date: string;
            read: boolean;
          }> = [];

          const notifEls = document.querySelectorAll(
            ".notification-message, .notification-area-content-item, [data-region='notification-content-item']",
          );

          for (const el of notifEls) {
            if (items.length >= maxItems) break;

            const title =
              el.querySelector(".notification-message-title, .subject, h6, .font-weight-bold")?.textContent?.trim() ?? "";
            const message =
              el.querySelector(".notification-message-body, .message, .small, .text-muted:not(.timestamp)")?.textContent?.trim() ?? "";
            const date =
              el.querySelector(".notification-message-date, .timestamp, time, .text-muted.timestamp")?.textContent?.trim() ?? "";
            const read = !el.classList.contains("unread");

            if (title || message) {
              items.push({ title, message, date, read });
            }
          }
          return items;
        }, limit);

        return jsonResult({ notifications, count: notifications.length });
      } catch (err) {
        return jsonResult({
          error: `Failed to fetch notifications: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
  };
}
