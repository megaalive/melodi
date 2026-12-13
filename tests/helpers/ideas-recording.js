// Exercise the same native disclosure and checkboxes as the Ideas user.
export async function disableIdeasCountIn(page, { disableAutoStop = false } = {}) {
  const settings = page.locator(".ideas-advanced > summary");
  await settings.click();
  await page.locator("[data-action='ideas-count-in']").uncheck();
  if (disableAutoStop) await page.locator("[data-action='ideas-auto-stop']").uncheck();
  await settings.click();
}
