import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createMoodlePendingActivitiesTool } from "./src/moodle-calendar-tool.js";
import { createMoodleCourseContentTool } from "./src/moodle-content-tool.js";
import { createMoodleCoursesTool } from "./src/moodle-courses-tool.js";
import { createMoodleGradesTool } from "./src/moodle-grades-tool.js";
import { createMoodleNotificationsTool } from "./src/moodle-notifications-tool.js";

export default definePluginEntry({
  id: "moodle",
  name: "Moodle Plugin",
  description: "Browser automation plugin for accessing Moodle LMS (pending activities)",
  register(api) {
    api.registerTool(
      (ctx) => createMoodleCoursesTool(api, ctx),
      { names: ["moodle_courses"] },
    );
    api.registerTool(
      (ctx) => createMoodleGradesTool(api, ctx),
      { names: ["moodle_grades"] },
    );
    api.registerTool(
      (ctx) => createMoodleCourseContentTool(api, ctx),
      { names: ["moodle_course_content"] },
    );
    api.registerTool(
      (ctx) => createMoodleNotificationsTool(api, ctx),
      { names: ["moodle_notifications"] },
    );
    api.registerTool(
      (ctx) => createMoodlePendingActivitiesTool(api, ctx),
      { names: ["moodle_pending_activities"] },
    );
  },
});
