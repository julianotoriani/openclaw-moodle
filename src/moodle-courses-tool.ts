import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult } from "openclaw/plugin-sdk/provider-web-search";
import type { OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { resolveMoodleCredentials } from "./config.js";
import { ensureLoggedIn, reLoginIfNeeded } from "./session.js";

const MoodleCoursesSchema = Type.Object({}, { additionalProperties: false });

export function createMoodleCoursesTool(api: OpenClawPluginApi, ctx?: OpenClawPluginToolContext) {
  const senderId = ctx?.requesterSenderId;

  return {
    name: "moodle_courses",
    label: "Moodle Courses",
    description: "List all enrolled courses from Moodle with their IDs and names.",
    parameters: MoodleCoursesSchema,
    execute: async (_toolCallId: string, _rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const { baseUrl, username, password, sessionKey } = resolveMoodleCredentials(pluginConfig, senderId);

      if (!username || !password) {
        return jsonResult({ error: "No Moodle credentials configured for this user. Ask the bot owner to add your sender ID to the Moodle plugin config." });
      }

      try {
        const page = await ensureLoggedIn(baseUrl, username, password, sessionKey);
        await page.goto(`${baseUrl}/my/courses.php`, { timeout: 30_000, waitUntil: "load" });

        // If session expired, Moodle redirects to /login/ — re-login and retry
        if (await reLoginIfNeeded(page, baseUrl, username, password, sessionKey)) {
          await page.goto(`${baseUrl}/my/courses.php`, { timeout: 30_000, waitUntil: "load" });
        }

        // Course cards are rendered by JS after page load — wait for them
        await page.waitForSelector(
          '.course-card, a.coursename, [data-region="course-content"]',
          { timeout: 15_000 },
        ).catch(() => {});

        const result = await page.evaluate(() => {
          const courses: Array<{ id: number; name: string; url: string }> = [];

          // Scope to the main content area to avoid nav-bar duplicates
          const main = document.querySelector("#region-main, [role='main'], .course-listing") ?? document;
          let links = main.querySelectorAll<HTMLAnchorElement>(
            [
              'a.aalink.coursename[href*="/course/view.php"]',
              '.course-card a[href*="/course/view.php"]',
              '.coursename a[href*="/course/view.php"]',
              '.course-listitem a[href*="/course/view.php"]',
            ].join(", "),
          );
          // Fallback: grab any course link in main content
          if (links.length === 0) {
            links = main.querySelectorAll<HTMLAnchorElement>('a[href*="/course/view.php"]');
          }

          for (const link of links) {
            const url = link.href;
            const match = url.match(/[?&]id=(\d+)/);
            if (match) {
              // Prefer the innermost text node or a .multiline span to avoid
              // star-label / sr-only junk that wraps the course name.
              const nameEl = link.querySelector(".multiline .text-truncate")
                ?? link.querySelector(".multiline")
                ?? link.querySelector("span:not(.sr-only):not(.badge)")
                ?? null;
              const rawName = (nameEl?.textContent ?? link.textContent ?? "").trim();
              // Collapse whitespace from nested elements
              const name = rawName.replace(/\s{2,}/g, " ");
              courses.push({ id: Number(match[1]), name, url });
            }
          }

          // Deduplicate by ID
          const seen = new Set<number>();
          const deduped = courses.filter((c) => {
            if (seen.has(c.id)) return false;
            seen.add(c.id);
            return true;
          });

          // If nothing found, collect debug info
          if (deduped.length === 0) {
            const allCourseLinks = Array.from(
              document.querySelectorAll<HTMLAnchorElement>("a[href*='/course/view.php']"),
            ).map((a) => ({
              text: a.textContent?.trim() ?? "",
              href: a.href,
              classes: a.className,
              parentClasses: a.parentElement?.className ?? "",
            }));

            return {
              courses: [],
              count: 0,
              debug: {
                currentUrl: location.href,
                pageTitle: document.title,
                courseLinksFound: allCourseLinks.length,
                courseLinks: allCourseLinks.slice(0, 10),
                bodyTextPreview: document.body?.innerText?.slice(0, 1000) ?? "",
              },
            };
          }

          return { courses: deduped, count: deduped.length };
        });

        return jsonResult(result);
      } catch (err) {
        return jsonResult({ error: `Failed to fetch courses: ${err instanceof Error ? err.message : String(err)}` });
      }
    },
  };
}
