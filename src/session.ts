import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
let loggedIn = false;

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

async function launchBrowser(): Promise<Page> {
  if (browser && browser.isConnected()) {
    await browser.close().catch(() => {});
  }
  const executablePath = findChromiumExecutable();
  browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  context = await browser.newContext();
  page = await context.newPage();
  loggedIn = false;
  return page;
}

export async function getPage(): Promise<Page> {
  if (!browser || !browser.isConnected()) {
    return launchBrowser();
  }
  if (!page || page.isClosed()) {
    page = await context!.newPage();
  }
  return page;
}

async function performLogin(p: Page, baseUrl: string, username: string, password: string): Promise<void> {
  // Wait for any in-flight navigation to settle before navigating
  await p.waitForLoadState("domcontentloaded").catch(() => {});

  await p.goto(`${baseUrl}/login/index.php`, { timeout: 30_000, waitUntil: "load" });

  // If already on dashboard (cookie still valid), skip login
  if (!p.url().includes("/login/")) {
    loggedIn = true;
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

  loggedIn = true;
}

/** Check if the current page is still in an authenticated session. */
function isOnLoginPage(p: Page): boolean {
  try {
    return p.url().includes("/login/");
  } catch {
    return true;
  }
}

export async function ensureLoggedIn(baseUrl: string, username: string, password: string): Promise<Page> {
  const p = await getPage();

  // If we think we're logged in, trust it — don't navigate just to check.
  // The individual tool will navigate to its target page next. If the session
  // expired, Moodle will redirect to /login/ and we handle it below.
  if (loggedIn && !isOnLoginPage(p)) {
    return p;
  }

  loggedIn = false;
  await performLogin(p, baseUrl, username, password);
  return p;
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
): Promise<boolean> {
  if (!p.url().includes("/login/")) return false;
  loggedIn = false;
  await performLogin(p, baseUrl, username, password);
  return true;
}
