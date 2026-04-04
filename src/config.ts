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

export type MoodleCredentials = {
  baseUrl: string;
  username: string | undefined;
  password: string | undefined;
  sessionKey: string;
};

/**
 * Resolve Moodle credentials for a given sender. Looks up per-user config
 * under `pluginConfig.users[senderId]` first, then falls back to the
 * top-level / env-var defaults.
 */
export function resolveMoodleCredentials(
  pluginConfig?: Record<string, unknown>,
  senderId?: string,
): MoodleCredentials {
  const users = pluginConfig?.users as Record<string, Record<string, unknown>> | undefined;

  if (senderId && users && typeof users === "object" && users[senderId]) {
    const userCfg = users[senderId];
    const moodleUrl =
      typeof userCfg.moodleUrl === "string" && userCfg.moodleUrl
        ? userCfg.moodleUrl.replace(/\/+$/, "")
        : resolveMoodleUrl(pluginConfig);
    return {
      baseUrl: moodleUrl,
      username: typeof userCfg.username === "string" ? userCfg.username : undefined,
      password: typeof userCfg.password === "string" ? userCfg.password : undefined,
      sessionKey: senderId,
    };
  }

  // Default / owner credentials
  return {
    baseUrl: resolveMoodleUrl(pluginConfig),
    username: resolveMoodleUsername(pluginConfig),
    password: resolveMoodlePassword(pluginConfig),
    sessionKey: "__default__",
  };
}
