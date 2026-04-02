/**
 * Debug script — launches a visible browser to inspect Moodle pages.
 *
 * Usage:
 *   MOODLE_USERNAME=xxx MOODLE_PASSWORD=xxx bun extensions/moodle/debug.ts
 *
 * Optional:
 *   MOODLE_URL=https://moodle.example.edu  (defaults to UTFPR)
 */
import { chromium } from "playwright-core";

const baseUrl = (process.env.MOODLE_URL ?? "https://moodle.utfpr.edu.br").replace(/\/+$/, "");
const username = process.env.MOODLE_USERNAME;
const password = process.env.MOODLE_PASSWORD;

if (!username || !password) {
  console.error("Set MOODLE_USERNAME and MOODLE_PASSWORD env vars.");
  process.exit(1);
}

const browser = await chromium.launch({
  headless: false,
  slowMo: 500,
  executablePath: process.env.CHROME_PATH || undefined,
});
const page = await browser.newPage();

console.log(`Navigating to ${baseUrl}/login/index.php ...`);
await page.goto(`${baseUrl}/login/index.php`, { timeout: 30_000, waitUntil: "domcontentloaded" });
console.log(`Current URL: ${page.url()}`);

// Dump the login form state
const formInfo = await page.evaluate(() => {
  const usernameEl = document.querySelector<HTMLInputElement>("#username, input[name='username']");
  const passwordEl = document.querySelector<HTMLInputElement>("#password, input[name='password']");
  const loginBtn = document.querySelector("#loginbtn, input[type='submit'], button[type='submit']");
  return {
    url: location.href,
    title: document.title,
    hasUsernameField: !!usernameEl,
    usernameSelector: usernameEl?.id || usernameEl?.name || null,
    hasPasswordField: !!passwordEl,
    passwordSelector: passwordEl?.id || passwordEl?.name || null,
    hasLoginBtn: !!loginBtn,
    loginBtnTag: loginBtn?.tagName ?? null,
    loginBtnId: loginBtn?.id ?? null,
    loginBtnText: loginBtn?.textContent?.trim() ?? null,
  };
});
console.log("\n--- Login page info ---");
console.log(JSON.stringify(formInfo, null, 2));

// Fill and submit
if (formInfo.hasUsernameField && formInfo.hasPasswordField) {
  console.log("\nFilling credentials...");
  await page.fill("#username", username);
  await page.fill("#password", password);

  console.log("Clicking login...");
  await Promise.all([
    page.waitForURL((url) => !url.toString().includes("/login/"), { timeout: 30_000 }).catch(() => {}),
    page.click("#loginbtn"),
  ]);

  console.log(`Post-login URL: ${page.url()}`);
} else {
  console.log("\nLogin form not found — the page may use SSO/CAS. Check the browser window.");
  console.log("Waiting 30s for you to inspect...");
  await page.waitForTimeout(30_000);
}

// Navigate to courses page
console.log(`\nNavigating to ${baseUrl}/my/courses.php ...`);
await page.goto(`${baseUrl}/my/courses.php`, { timeout: 30_000, waitUntil: "domcontentloaded" });
console.log(`Courses URL: ${page.url()}`);

// Dump all links that look course-related
const courseLinks = await page.evaluate(() => {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href*='/course/view.php']"));
  return links.map((a) => ({
    text: a.textContent?.trim() ?? "",
    href: a.href,
    classes: a.className,
    parentClasses: a.parentElement?.className ?? "",
  }));
});
console.log("\n--- Course links found ---");
console.log(JSON.stringify(courseLinks, null, 2));

// Also dump what selectors the plugin uses
const pluginSelectors = await page.evaluate(() => {
  const selectors = [
    ".coursename a",
    ".course-listitem a",
    ".card-title a",
    "a.aalink[href*='/course/view.php']",
  ];
  return selectors.map((s) => ({
    selector: s,
    count: document.querySelectorAll(s).length,
    firstText: document.querySelector(s)?.textContent?.trim() ?? null,
  }));
});
console.log("\n--- Plugin selector matches ---");
console.log(JSON.stringify(pluginSelectors, null, 2));

console.log("\nBrowser will stay open for 120s so you can inspect. Press Ctrl+C to quit.");
await page.waitForTimeout(120_000);
await browser.close();
