import { expect, test } from "@playwright/test";

test("Testnet order ticket is gated behind an authenticated Atlas session", async ({ page }) => {
  await page.route("**/api/auth/get-session*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "null"
    });
  });

  await page.goto("/markets");

  await expect(page.getByRole("heading", { name: "Markets", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Testnet order ticket" })).toBeVisible();
  await expect(page.getByText("Sign in to Atlas to open a supervised Binance Spot Testnet session")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to Atlas" })).toHaveAttribute("href", "/auth/sign-in");
  await expect(page.getByRole("button", { name: "Place Testnet order" })).toHaveCount(0);
});
