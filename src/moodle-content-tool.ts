import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult, readNumberParam } from "openclaw/plugin-sdk/provider-web-search";
import type { OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { resolveMoodleCredentials } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodleCourseContentSchema = Type.Object(
  {
    courseId: Type.Number({ description: "Course ID to fetch content for." }),
  },
  { additionalProperties: false },
);

export function createMoodleCourseContentTool(api: OpenClawPluginApi, ctx?: OpenClawPluginToolContext) {
  const senderId = ctx?.requesterSenderId;

  return {
    name: "moodle_course_content",
    label: "Moodle Course Content",
    description: "Get the sections, activities, and resources for a specific Moodle course.",
    parameters: MoodleCourseContentSchema,
    execute: async (_toolCallId: string, rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const { baseUrl, username, password, sessionKey } = resolveMoodleCredentials(pluginConfig, senderId);

      if (!username || !password) {
        return jsonResult({ error: "No Moodle credentials configured for this user. Ask the bot owner to add your sender ID to the Moodle plugin config." });
      }

      const courseId = readNumberParam(rawParams, "courseId", { integer: true });
      if (!courseId) {
        return jsonResult({ error: "courseId is required." });
      }

      try {
        const page = await ensureLoggedIn(baseUrl, username, password, sessionKey);
        const courseUrl = `${baseUrl}/course/view.php?id=${courseId}`;
        await page.goto(courseUrl, { timeout: 30_000, waitUntil: "load" });
        if (await reLoginIfNeeded(page, baseUrl, username, password, sessionKey)) {
          await page.goto(courseUrl, { timeout: 30_000, waitUntil: "load" });
        }

        const content = await page.evaluate(() => {
          const sections: Array<{
            name: string;
            activities: Array<{ name: string; type: string; url: string }>;
          }> = [];

          const sectionEls = document.querySelectorAll(
            ".section.main, li.section, [data-region='section']",
          );

          for (const sectionEl of sectionEls) {
            const headerEl = sectionEl.querySelector(
              ".sectionname, .section-title, h3.sectionname",
            );
            const sectionName = headerEl?.textContent?.trim() ?? "";

            const activities: Array<{ name: string; type: string; url: string }> = [];
            const activityEls = sectionEl.querySelectorAll(
              ".activity, .modtype_resource, .modtype_url, .modtype_assign, .modtype_quiz, .modtype_forum, .modtype_page, [data-region='activity']",
            );

            for (const actEl of activityEls) {
              const link = actEl.querySelector<HTMLAnchorElement>(
                '.activityname a, .aalink, a[href*="/mod/"]',
              );
              const name = link?.textContent?.trim() ?? actEl.querySelector(".activityname")?.textContent?.trim() ?? "";

              // Extract activity type from class (modtype_xxx) or data attribute
              let type = "unknown";
              const classes = actEl.className ?? "";
              const modMatch = classes.match(/modtype_(\w+)/);
              if (modMatch) {
                type = modMatch[1];
              } else {
                const dataType = actEl.getAttribute("data-activityname") ?? "";
                if (dataType) type = dataType;
              }

              const url = link?.href ?? "";
              if (name) {
                activities.push({ name, type, url });
              }
            }

            // Only include sections that have a name or activities
            if (sectionName || activities.length > 0) {
              sections.push({ name: sectionName, activities });
            }
          }

          return sections;
        });

        return jsonResult({ courseId, sections: content });
      } catch (err) {
        return jsonResult({
          error: `Failed to fetch course content: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
  };
}
