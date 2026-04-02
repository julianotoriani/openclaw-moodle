import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult, readNumberParam } from "openclaw/plugin-sdk/provider-web-search";
import { resolveMoodlePassword, resolveMoodleUrl, resolveMoodleUsername } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodleGradesSchema = Type.Object(
  {
    courseId: Type.Optional(
      Type.Number({ description: "Course ID. If omitted, returns grades overview for all courses." }),
    ),
  },
  { additionalProperties: false },
);

export function createMoodleGradesTool(api: OpenClawPluginApi, _ctx?: unknown) {
  return {
    name: "moodle_grades",
    label: "Moodle Grades",
    description:
      "Get grades from Moodle. Without a courseId, returns an overview of all courses. With a courseId, returns detailed grade items for that course.",
    parameters: MoodleGradesSchema,
    execute: async (_toolCallId: string, rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const baseUrl = resolveMoodleUrl(pluginConfig);
      const username = resolveMoodleUsername(pluginConfig);
      const password = resolveMoodlePassword(pluginConfig);

      if (!username || !password) {
        return jsonResult({ error: "Missing credentials. Set MOODLE_USERNAME and MOODLE_PASSWORD." });
      }

      const courseId = readNumberParam(rawParams, "courseId", { integer: true });

      try {
        const page = await ensureLoggedIn(baseUrl, username, password);

        if (courseId) {
          // Detailed grades for a specific course
          const gradeUrl = `${baseUrl}/grade/report/user/index.php?id=${courseId}`;
          await page.goto(gradeUrl, { timeout: 30_000, waitUntil: "load" });
          if (await reLoginIfNeeded(page, baseUrl, username, password)) {
            await page.goto(gradeUrl, { timeout: 30_000, waitUntil: "load" });
          }

          const grades = await page.evaluate(() => {
            const rows = document.querySelectorAll<HTMLTableRowElement>(
              ".user-grade table tbody tr, #user-grade table tbody tr, .generaltable tbody tr",
            );
            const items: Array<{ item: string; grade: string; range: string; percentage: string }> = [];

            for (const row of rows) {
              const cells = row.querySelectorAll("td, th");
              if (cells.length < 2) continue;

              const item = cells[0]?.textContent?.trim() ?? "";
              // Grade columns vary by Moodle config; grab what's available
              const grade = cells[1]?.textContent?.trim() ?? "";
              const range = cells[2]?.textContent?.trim() ?? "";
              const percentage = cells[3]?.textContent?.trim() ?? "";

              if (item) {
                items.push({ item, grade, range, percentage });
              }
            }
            return items;
          });

          return jsonResult({ courseId, grades });
        }

        // Overview: all courses
        const overviewUrl = `${baseUrl}/grade/report/overview/index.php`;
        await page.goto(overviewUrl, { timeout: 30_000, waitUntil: "load" });
        if (await reLoginIfNeeded(page, baseUrl, username, password)) {
          await page.goto(overviewUrl, { timeout: 30_000, waitUntil: "load" });
        }

        const overview = await page.evaluate(() => {
          const rows = document.querySelectorAll<HTMLTableRowElement>(
            ".generaltable tbody tr, .overview-grade tbody tr",
          );
          const items: Array<{ course: string; grade: string }> = [];

          for (const row of rows) {
            const cells = row.querySelectorAll("td");
            if (cells.length < 2) continue;

            const courseLink = cells[0]?.querySelector("a");
            const course = courseLink?.textContent?.trim() ?? cells[0]?.textContent?.trim() ?? "";
            const grade = cells[1]?.textContent?.trim() ?? "";
            if (course) items.push({ course, grade });
          }
          return items;
        });

        return jsonResult({ overview });
      } catch (err) {
        return jsonResult({ error: `Failed to fetch grades: ${err instanceof Error ? err.message : String(err)}` });
      }
    },
  };
}
