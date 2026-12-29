import { expect, test } from "@playwright/test";

test("execution control shows qualification status without exposing order submission", async ({ page }) => {
  await page.goto("/execution");

  await expect(page.getByRole("heading", { name: "Execution control", exact: true })).toBeVisible();
  await expect(page.getByText("Submission disabled", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /submit order/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /manage exchange accounts/i })).toHaveAttribute("href", "/accounts");
});
