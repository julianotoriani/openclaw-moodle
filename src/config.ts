const DEFAULT_MOODLE_URL = "https://moodle.utfpr.edu.br";

export function resolveMoodleUrl(pluginConfig?: Record<string, unknown>): string {
  if (typeof pluginConfig?.moodleUrl === "string" && pluginConfig.moodleUrl) {
    return pluginConfig.moodleUrl.replace(/\/+$/, "");
  }
  const env = process.env.MOODLE_URL;
  if (env) return env.replace(/\/+$/, "");
  return DEFAULT_MOODLE_URL;
}

export function resolveMoodleUsername(pluginConfig?: Record<string, unknown>): string | undefined {
  if (typeof pluginConfig?.username === "string" && pluginConfig.username) {
    return pluginConfig.username;
  }
  return process.env.MOODLE_USERNAME || undefined;
}

export function resolveMoodlePassword(pluginConfig?: Record<string, unknown>): string | undefined {
  if (typeof pluginConfig?.password === "string" && pluginConfig.password) {
    return pluginConfig.password;
  }
  return process.env.MOODLE_PASSWORD || undefined;
}
