import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult } from "openclaw/plugin-sdk/provider-web-search";
import type { OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { resolveMoodleCredentials } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodleCalendarSchema = Type.Object({}, { additionalProperties: false });

export function createMoodleCalendarTool(api: OpenClawPluginApi, ctx?: OpenClawPluginToolContext) {
  const senderId = ctx?.requesterSenderId;

  return {
    name: "moodle_calendar",
    label: "Moodle Calendar",
    description:
      "Get upcoming events and due assignments from the Moodle calendar. Returns event names, due dates/times, types (assignment, quiz, etc.), and associated courses.",
    parameters: MoodleCalendarSchema,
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
              const label = icon?.getAttribute("aria-label") ?? icon?.getAttribute("title") ?? "";
              const valueEl = row.querySelector(".col-11");
              const value = valueEl?.textContent?.trim() ?? "";

              if (label === "When") {
                // Split "Today, 23:59" or "Wednesday, 8 April, 23:59"
                const linkText = valueEl?.querySelector("a")?.textContent?.trim() ?? "";
                // The text after the link is the time, separated by ", "
                const fullText = value;
                if (linkText) {
                  date = linkText;
                  // Extract time: everything after the link text + ", "
                  const afterLink = fullText.slice(fullText.indexOf(linkText) + linkText.length);
                  time = afterLink.replace(/^,\s*/, "").trim();
                } else {
                  date = fullText;
                }
              } else if (label === "Course") {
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
