import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

type UserSession = {
  context: BrowserContext;
  page: Page;
  loggedIn: boolean;
  lastUsed: number;
};

let browser: Browser | null = null;
const sessions = new Map<string, UserSession>();

const SESSION_IDLE_MS = 30 * 60 * 1000; // 30 minutes

// playwright-core doesn't auto-discover browsers like the full playwright package.
// Look for a Chromium binary in the standard Playwright cache locations.
function findChromiumExecutable(): string | undefined {
  const browsersPath =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    path.join(process.env.HOME ?? "/home/node", ".cache", "ms-playwright");

  try {
    const entries = fs.readdirSync(browsersPath);
    const chromiumDir = entries
      .filter((e) => e.startsWith("chromium-"))
      .sort()
      .pop();
    if (chromiumDir) {
      const candidate = path.join(browsersPath, chromiumDir, "chrome-linux64", "chrome");
      if (fs.existsSync(candidate)) return candidate;
      // Older layout
      const alt = path.join(browsersPath, chromiumDir, "chrome-linux", "chrome");
      if (fs.existsSync(alt)) return alt;
    }
  } catch {
    // No Playwright cache found
  }
  return undefined;
}

async function getBrowser(): Promise<Browser> {
  if (browser && browser.isConnected()) return browser;

  const executablePath = findChromiumExecutable();
  browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  return browser;
}

/** Close sessions that have been idle for longer than SESSION_IDLE_MS. */
async function cleanupIdleSessions(): Promise<void> {
  const now = Date.now();
  for (const [key, session] of sessions) {
    if (now - session.lastUsed > SESSION_IDLE_MS) {
      await session.context.close().catch(() => {});
      sessions.delete(key);
    }
  }
}

async function getSession(sessionKey: string): Promise<UserSession> {
  // Clean up stale sessions opportunistically
  await cleanupIdleSessions();

  const existing = sessions.get(sessionKey);
  if (existing && !existing.page.isClosed()) {
    existing.lastUsed = Date.now();
    return existing;
  }

  // If old session exists but page closed, clean up its context
  if (existing) {
    await existing.context.close().catch(() => {});
    sessions.delete(sessionKey);
  }

  const b = await getBrowser();
  const ctx = await b.newContext();
  const page = await ctx.newPage();
  const session: UserSession = { context: ctx, page, loggedIn: false, lastUsed: Date.now() };
  sessions.set(sessionKey, session);
  return session;
}

async function performLogin(p: Page, baseUrl: string, username: string, password: string): Promise<void> {
  // Wait for any in-flight navigation to settle before navigating
  await p.waitForLoadState("domcontentloaded").catch(() => {});

  await p.goto(`${baseUrl}/login/index.php`, { timeout: 30_000, waitUntil: "load" });

  // If already on dashboard (cookie still valid), skip login
  if (!p.url().includes("/login/")) {
    return;
  }

  // Wait for the login form to be ready
  await p.waitForSelector("#username, input[name='username']", { timeout: 15_000 });

  await p.fill("#username", username);
  await p.fill("#password", password);

  // Use Promise.all to avoid the race between click and navigation.
  await Promise.all([
    p.waitForURL((url) => !url.toString().includes("/login/"), { timeout: 30_000, waitUntil: "load" }),
    p.click("#loginbtn"),
  ]);

  // Double-check we actually landed somewhere authenticated
  if (p.url().includes("/login/")) {
    const errorText = await p.evaluate(() => {
      const el = document.querySelector("#loginerrormessage, .loginerrors, .alert-danger");
      return el?.textContent?.trim() ?? "";
    });
    throw new Error(errorText || "Login failed — check your credentials.");
  }
}

/** Check if the current page is still on the login page. */
function isOnLoginPage(p: Page): boolean {
  try {
    return p.url().includes("/login/");
  } catch {
    return true;
  }
}

export async function ensureLoggedIn(
  baseUrl: string,
  username: string,
  password: string,
  sessionKey = "__default__",
): Promise<Page> {
  const session = await getSession(sessionKey);

  if (session.loggedIn && !isOnLoginPage(session.page)) {
    return session.page;
  }

  session.loggedIn = false;
  await performLogin(session.page, baseUrl, username, password);
  session.loggedIn = true;
  return session.page;
}

/**
 * Call this from tools after their page.goto() if the page ended up on /login/.
 * Re-logs in and returns true so the tool can retry its navigation.
 */
export async function reLoginIfNeeded(
  p: Page,
  baseUrl: string,
  username: string,
  password: string,
  sessionKey = "__default__",
): Promise<boolean> {
  if (!p.url().includes("/login/")) return false;

  const session = sessions.get(sessionKey);
  if (session) session.loggedIn = false;

  await performLogin(p, baseUrl, username, password);

  if (session) session.loggedIn = true;
  return true;
}
