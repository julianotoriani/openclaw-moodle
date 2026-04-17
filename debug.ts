/**
 * Debug script — logs in and runs the exact same calendar extraction logic
 * as moodle-calendar-tool.ts so you can inspect why course names are empty.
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
  headless: true,
  slowMo: 500,
  executablePath: process.env.CHROME_PATH || undefined,
});
const page = await browser.newPage();

// --- Login (same as session.ts ensureLoggedIn) ---
console.log(`Navigating to ${baseUrl}/login/index.php ...`);
await page.goto(`${baseUrl}/login/index.php`, { timeout: 30_000, waitUntil: "domcontentloaded" });
console.log(`Current URL: ${page.url()}`);

const hasLoginForm = await page.locator("#username").count();
if (hasLoginForm > 0) {
  console.log("Filling credentials...");
  await page.fill("#username", username);
  await page.fill("#password", password);
  await Promise.all([
    page.waitForURL((url) => !url.toString().includes("/login/"), { timeout: 30_000 }).catch(() => {}),
    page.click("#loginbtn"),
  ]);
  console.log(`Post-login URL: ${page.url()}`);
} else {
  console.log("Login form not found — may use SSO/CAS.");
}

// --- Navigate to calendar (same URL as the tool) ---
const calUrl = `${baseUrl}/calendar/view.php?view=upcoming`;
console.log(`\nNavigating to ${calUrl} ...`);
await page.goto(calUrl, { timeout: 30_000, waitUntil: "load" });
console.log(`Calendar URL: ${page.url()}`);

// Wait for events to render (same as the tool)
await page.waitForSelector(".eventlist .event, .eventlist:empty", { timeout: 15_000 }).catch(() => {});

// --- Extract events using the EXACT same logic as moodle-calendar-tool.ts ---
const events = await page.evaluate(() => {
  const items: Array<{
    name: string;
    date: string;
    time: string;
    course: string;
    type: string;
    component: string;
    url: string;
  }> = [];

  const eventEls = document.querySelectorAll(".eventlist [data-type='event']");

  for (const el of eventEls) {
    const name = el.querySelector("h3.name")?.textContent?.trim() ?? "";
    const component = el.getAttribute("data-event-component") ?? "";
    const eventType = el.getAttribute("data-event-eventtype") ?? "";

    const rows = el.querySelectorAll(".description .row");
    let date = "";
    let time = "";
    let course = "";

    for (const row of rows) {
      const icon = row.querySelector("i.icon");
      const label = icon?.getAttribute("aria-label") ?? icon?.getAttribute("title") ?? "";
      const valueEl = row.querySelector(".col-11");
      const value = valueEl?.textContent?.trim() ?? "";

      if (label === "When") {
        const linkText = valueEl?.querySelector("a")?.textContent?.trim() ?? "";
        const fullText = value;
        if (linkText) {
          date = linkText;
          const afterLink = fullText.slice(fullText.indexOf(linkText) + linkText.length);
          time = afterLink.replace(/^,\s*/, "").trim();
        } else {
          date = fullText;
        }
      } else if (label === "Course") {
        course = valueEl?.querySelector("a")?.textContent?.trim() ?? value;
      }
    }

    const actionLink = el.querySelector<HTMLAnchorElement>(".card-footer a.card-link");
    const url = actionLink?.href ?? "";

    if (name) {
      items.push({ name, date, time, course, type: eventType, component, url });
    }
  }

  return items;
});

console.log("\n--- Calendar events (tool logic) ---");
console.log(JSON.stringify(events, null, 2));
console.log(`\nTotal events: ${events.length}`);

// --- Extra debug: dump raw HTML structure of first event for inspection ---
const debugInfo = await page.evaluate(() => {
  const firstEvent = document.querySelector(".eventlist [data-type='event']");
  if (!firstEvent) return { raw: null, allRows: [] };

  const rows = firstEvent.querySelectorAll(".description .row");
  const allRows = Array.from(rows).map((row) => {
    const icon = row.querySelector("i.icon");
    return {
      iconAriaLabel: icon?.getAttribute("aria-label") ?? null,
      iconTitle: icon?.getAttribute("title") ?? null,
      iconClasses: icon?.className ?? null,
      col11Text: row.querySelector(".col-11")?.textContent?.trim() ?? null,
      col11Html: row.querySelector(".col-11")?.innerHTML?.trim() ?? null,
      fullRowHtml: row.innerHTML.trim(),
    };
  });

  return {
    raw: firstEvent.outerHTML.slice(0, 3000),
    allRows,
  };
});

console.log("\n--- Debug: first event raw structure ---");
console.log(JSON.stringify(debugInfo, null, 2));

console.log("\nBrowser will stay open for 120s so you can inspect. Press Ctrl+C to quit.");
await page.waitForTimeout(1_000);
await browser.close();
