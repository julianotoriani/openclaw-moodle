import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult } from "openclaw/plugin-sdk/provider-web-search";
import type { OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { resolveMoodleCredentials } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodlePendingActivitiesSchema = Type.Object({}, { additionalProperties: false });

export function createMoodlePendingActivitiesTool(api: OpenClawPluginApi, ctx?: OpenClawPluginToolContext) {
  const senderId = ctx?.requesterSenderId;

  return {
    name: "moodle_pending_activities",
    label: "Moodle Pending Activities",
    description:
      "Get pending and upcoming activities from Moodle, such as assignments due, quizzes, deadlines, and scheduled events. Returns activity names, due dates/times, types (assignment, quiz, etc.), and associated courses. Use this when the user asks about upcoming deadlines, pending homework, what is due next, or scheduled academic activities.",
    parameters: MoodlePendingActivitiesSchema,
    execute: async (_toolCallId: string, _rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const { baseUrl, username, password, sessionKey } = resolveMoodleCredentials(pluginConfig, senderId);

      if (!username || !password) {
        return jsonResult({ error: "No Moodle credentials configured for this user. Ask the bot owner to add your sender ID to the Moodle plugin config." });
      }

      try {
        const page = await ensureLoggedIn(baseUrl, username, password, sessionKey);
        const calUrl = `${baseUrl}/calendar/view.php?view=upcoming`;
        await page.goto(calUrl, { timeout: 30_000, waitUntil: "load" });
        if (await reLoginIfNeeded(page, baseUrl, username, password, sessionKey)) {
          await page.goto(calUrl, { timeout: 30_000, waitUntil: "load" });
        }

        // Wait for event cards to render
        await page.waitForSelector(".eventlist .event, .eventlist:empty", { timeout: 15_000 }).catch(() => {});

        const events = await page.evaluate(() => {
          const items: Array<{
            name: string;
            date: string;
            time: string;
            course: string;
            type: string;
            component: string;
            url: string;
          }> = [];

          // Each event is a div.event with data attributes and card structure
          const eventEls = document.querySelectorAll(".eventlist [data-type='event']");

          for (const el of eventEls) {
            // Name from h3.name inside the card header
            const name = el.querySelector("h3.name")?.textContent?.trim() ?? "";

            // Component and event type from data attributes
            const component = el.getAttribute("data-event-component") ?? "";
            const eventType = el.getAttribute("data-event-eventtype") ?? "";

            // Date and time from the .description rows
            // Structure: .col-11 contains "<a>Today</a>, 23:59"
            const rows = el.querySelectorAll(".description .row");
            let date = "";
            let time = "";
            let course = "";

            for (const row of rows) {
              const icon = row.querySelector("i.icon");
              const iconClass = icon?.className ?? "";
              const valueEl = row.querySelector(".col-11");
              const value = valueEl?.textContent?.trim() ?? "";

              if (iconClass.includes("fa-clock")) {
                // Split "Today, 23:59" or "Wednesday, 8 April, 23:59"
                const linkText = valueEl?.querySelector("a")?.textContent?.trim() ?? "";
                const fullText = value;
                if (linkText) {
                  date = linkText;
                  const afterLink = fullText.slice(fullText.indexOf(linkText) + linkText.length);
                  time = afterLink.replace(/^,\s*/, "").trim();
                } else {
                  date = fullText;
                }
              } else if (iconClass.includes("fa-graduation-cap")) {
                course = valueEl?.querySelector("a")?.textContent?.trim() ?? value;
              }
            }

            // Action URL from the card footer link
            const actionLink = el.querySelector<HTMLAnchorElement>(".card-footer a.card-link");
            const url = actionLink?.href ?? "";

            if (name) {
              items.push({ name, date, time, course, type: eventType, component, url });
            }
          }

          return items;
        });

        return jsonResult({ events, count: events.length });
      } catch (err) {
        return jsonResult({
          error: `Failed to fetch calendar: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
  };
}
