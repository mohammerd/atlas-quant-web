import { expect, test } from "@playwright/test";

test.describe("Atlas authentication experience", () => {
  test("sign-in screen presents the branded workspace and accessible credentials", async ({ page }) => {
    await page.goto("/auth/sign-in");

    const password = page.locator('input[autocomplete="current-password"]');
    await expect(page.locator(".auth-visual")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in to Atlas" })).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(password).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/auth/sign-up");

    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");
  });

  test("sign-up screen includes password confirmation and remains usable on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/auth/sign-up");

    await expect(page.getByRole("heading", { name: "Create your Atlas account" })).toBeVisible();
    await expect(page.getByLabel("Full name")).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.locator('input[autocomplete="new-password"]').first()).toBeVisible();
    await expect(page.getByLabel("Confirm password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth/sign-in");
  });

  test("email verification uses the same branded account shell", async ({ page }) => {
    await page.goto("/auth/verify-email?email=trader%40example.com");

    await expect(page.locator(".auth-visual")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
    await expect(page.getByText("trader@example.com")).toBeVisible();
    await expect(page.getByLabel("Verification code")).toBeVisible();
    await expect(page.getByRole("button", { name: "Verify email" })).toBeVisible();
  });
});
