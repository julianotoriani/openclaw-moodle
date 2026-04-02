import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-runtime";
import { jsonResult } from "openclaw/plugin-sdk/provider-web-search";
import { resolveMoodlePassword, resolveMoodleUrl, resolveMoodleUsername } from "./config.js";
import { ensureLoggedIn, isLoggedIn } from "./session.js";

const MoodleLoginSchema = Type.Object({}, { additionalProperties: false });

export function createMoodleLoginTool(api: OpenClawPluginApi) {
  return {
    name: "moodle_login",
    label: "Moodle Login",
    description:
      "Log in to Moodle. Credentials are read from MOODLE_USERNAME and MOODLE_PASSWORD environment variables. Call this before using other Moodle tools, or they will auto-login.",
    parameters: MoodleLoginSchema,
    execute: async (_toolCallId: string, _rawParams: Record<string, unknown>) => {
      const pluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
      const baseUrl = resolveMoodleUrl(pluginConfig);
      const username = resolveMoodleUsername(pluginConfig);
      const password = resolveMoodlePassword(pluginConfig);

      if (!username || !password) {
        return jsonResult({
          error: "Missing credentials. Set MOODLE_USERNAME and MOODLE_PASSWORD environment variables.",
        });
      }

      if (isLoggedIn()) {
        return jsonResult({ status: "already_logged_in", moodleUrl: baseUrl });
      }

      try {
        await ensureLoggedIn(baseUrl, username, password);
        return jsonResult({ status: "logged_in", moodleUrl: baseUrl });
      } catch (err) {
        return jsonResult({ error: `Login failed: ${err instanceof Error ? err.message : String(err)}` });
      }
    },
  };
}
