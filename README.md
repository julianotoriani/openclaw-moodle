# Moodle Plugin for OpenClaw

Browser automation plugin that gives the agent access to a Moodle LMS instance. Built for UTFPR's Moodle but works with any Moodle 4.x instance.

Uses Playwright to control a headless Chromium browser since Moodle's REST API is typically not available to students.

## Tools

All tools handle login transparently — credentials are read from config/env and the browser session is reused across calls.

| Tool | Parameters | Description |
|------|-----------|-------------|
| `moodle_courses` | _(none)_ | List enrolled courses with IDs and names |
| `moodle_grades` | `courseId?: number` | Grades overview (all courses) or detailed grades for one course |
| `moodle_course_content` | `courseId: number` | Sections, activities, and resources for a course |
| `moodle_notifications` | `limit?: number` | Recent notifications (default: 20) |

## Install (Docker — running container)

Assumes OpenClaw is running in a Docker container (e.g. via `docker-compose.yml`).

```bash
# 1. Find your container name
docker ps --format '{{.Names}}' | grep openclaw

# 2. Copy the plugin into the container's global extensions directory
docker cp extensions/moodle <container>:/home/node/.openclaw/extensions/moodle

# 3. Install runtime dependencies inside the container
docker exec <container> sh -c 'cd /home/node/.openclaw/extensions/moodle && npm install --omit=dev'

# 4. Install Chromium (needs root for system deps, ~300MB)
docker exec -u root <container> sh -c \
  'PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright npx playwright install --with-deps chromium'
docker exec -u root <container> chown -R node:node /home/node/.cache/ms-playwright

# 5. Enable the plugin (add to allow list if you have one)
docker exec <container> openclaw config set plugins.entries.moodle.enabled true
# If you have a plugins.allow list, add "moodle" to it:
# docker exec <container> openclaw config get plugins.allow
# docker exec <container> openclaw config set plugins.allow '["existing-plugin","moodle"]'

# 6. Restart the gateway
docker restart <container>

# 7. Verify it loaded
docker exec <container> openclaw plugins list | grep moodle
```

## Install (Docker — image build)

If you're building the image from source:

```bash
docker build \
  --build-arg OPENCLAW_EXTENSIONS="moodle" \
  --build-arg OPENCLAW_INSTALL_BROWSER=1 \
  -t openclaw:local .
```

Then enable the plugin in config as in step 5 above.

## Configuration

### Credentials

Set your Moodle username and password via one of:

**Environment variables** (add to `docker-compose.yml`):
```yaml
environment:
  MOODLE_USERNAME: your-username
  MOODLE_PASSWORD: your-password
```

**OpenClaw config**:
```bash
docker exec <container> openclaw config set plugins.entries.moodle.config.username "your-username"
docker exec <container> openclaw config set plugins.entries.moodle.config.password "your-password"
```

### Moodle URL

Defaults to `https://moodle.utfpr.edu.br`. Override with:

```bash
# env var
MOODLE_URL=https://moodle.example.edu

# or config
docker exec <container> openclaw config set plugins.entries.moodle.config.moodleUrl "https://moodle.example.edu"
```

## Sandbox Sessions

If the agent runs with `sandbox.mode: "non-main"` (the default), non-main sessions like WhatsApp DMs are sandboxed. The default sandbox tool allowlist only includes core tools, so plugin tools are filtered out and the model will not see them.

To make the Moodle tools available in sandboxed sessions, add them to `tools.sandbox.tools.alsoAllow` in your agent config:

```bash
openclaw config set agents.list.0.tools.sandbox.tools.alsoAllow \
  '["moodle_courses","moodle_grades","moodle_course_content","moodle_notifications"]'
```

If you also use `tools.profile` (e.g. `coding`), add the tools to `tools.alsoAllow` as well so the profile allowlist does not filter them:

```bash
openclaw config set agents.list.0.tools.alsoAllow \
  '["moodle_courses","moodle_grades","moodle_course_content","moodle_notifications"]'
```

Restart the gateway after changing config.

## Troubleshooting

**Plugin shows as "disabled"**: Check `plugins.allow` — if it exists, it acts as a whitelist and `moodle` must be in it.

**Login fails**: Verify credentials work in a regular browser first. UTFPR may use SSO/CAS — if the login page redirects before showing the standard Moodle form, the selectors will need updating.

**Chromium not found**: The plugin looks for Chromium in `~/.cache/ms-playwright/`. Ensure step 4 completed successfully. Check with:
```bash
docker exec <container> ls /home/node/.cache/ms-playwright/
```

**Wrong data / empty results**: The CSS selectors target standard Moodle 4.x markup. If your Moodle instance uses a custom theme, the selectors in `src/moodle-courses-tool.ts`, `src/moodle-grades-tool.ts`, etc. may need adjusting.
