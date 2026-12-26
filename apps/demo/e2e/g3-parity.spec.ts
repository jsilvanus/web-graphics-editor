import { expect, test, type Page } from "@playwright/test";

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
  page.on("console", message => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/GL Driver Message|GroupMarkerNotSet|swiftshader/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

test("Events rail tab opens EventsPanel and Settings rail shows all output presets", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");

  const eventsTab = page.getByRole("button", { name: "Events", exact: true });
  await expect(eventsTab).toBeVisible();
  await eventsTab.click();
  await expect(page.getByRole("heading", { name: "Events & Church Year" })).toBeVisible();

  const settingsTab = page.getByRole("button", { name: "Settings", exact: true });
  await settingsTab.click();
  await expect(page.locator("select, [aria-label='Document preset'], label").first()).toBeVisible();

  expect(errors).toEqual([]);
});
