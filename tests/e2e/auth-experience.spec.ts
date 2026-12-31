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
    await expect(page.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/auth/forgot-password");
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/auth/sign-up");

    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");
  });

  test("forgot password submits a reset request without revealing whether an account exists", async ({ page }) => {
    let requestBody: Record<string, unknown> | undefined;

    await page.route("**/api/auth/request-password-reset", async (route) => {
      requestBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: true })
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/auth/forgot-password");

    await expect(page.locator(".auth-visual")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
    await page.getByLabel("Email address").fill("Trader@Example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    await expect(page.getByText(/If an Atlas account exists for trader@example\.com/)).toBeVisible();
    expect(requestBody?.email).toBe("trader@example.com");
    expect(new URL(String(requestBody?.redirectTo)).pathname).toBe("/auth/reset-password");
    await expect(page.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/auth/sign-in");
  });

  test("forgot password shows an error when Neon rejects the reset request", async ({ page }) => {
    await page.route("**/api/auth/request-password-reset", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "SMTP unavailable" })
      });
    });

    await page.goto("/auth/forgot-password");
    await page.getByLabel("Email address").fill("trader@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(page.locator(".auth-error")).toContainText("couldn't send a reset link");
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toHaveCount(0);
  });

  test("reset password does not report success when Neon rejects the token", async ({ page }) => {
    await page.route("**/api/auth/reset-password", async (route) => {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ message: "Invalid or expired token" })
      });
    });

    await page.goto("/auth/reset-password?token=expired-token");
    await page.locator('input[autocomplete="new-password"]').nth(0).fill("AtlasStrongPass123");
    await page.locator('input[autocomplete="new-password"]').nth(1).fill("AtlasStrongPass123");
    await page.getByRole("button", { name: "Reset password" }).click();

    await expect(page.locator(".auth-error")).toContainText("couldn't reset your password");
    await expect(page.getByRole("heading", { name: "Your password has been reset" })).toHaveCount(0);
  });

  test("reset password validates confirmation and submits the one-time token", async ({ page }) => {
    let requestBody: Record<string, unknown> | undefined;

    await page.route("**/api/auth/reset-password", async (route) => {
      requestBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: true })
      });
    });

    await page.goto("/auth/reset-password?token=one-time-reset-token");

    await expect(page.locator(".auth-visual")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Create a new password" })).toBeVisible();
    const newPassword = page.locator('input[autocomplete="new-password"]').nth(0);
    const confirmPassword = page.locator('input[autocomplete="new-password"]').nth(1);
    await newPassword.fill("AtlasStrongPass123");
    await confirmPassword.fill("DifferentPass123");
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.locator(".auth-error")).toContainText("passwords do not match");
    expect(requestBody).toBeUndefined();

    await confirmPassword.fill("AtlasStrongPass123");
    await page.getByRole("button", { name: "Reset password" }).click();

    await expect(page.getByRole("heading", { name: "Your password has been reset" })).toBeVisible();
    expect(requestBody?.token).toBe("one-time-reset-token");
    expect(requestBody?.newPassword).toBe("AtlasStrongPass123");
    await expect(page.getByRole("link", { name: "Continue to sign in" })).toHaveAttribute("href", "/auth/sign-in");
  });

  test("expired reset links offer a route to request a new link", async ({ page }) => {
    await page.goto("/auth/reset-password?error=INVALID_TOKEN");

    await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Request another reset link" })).toHaveAttribute("href", "/auth/forgot-password");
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
    await expect(page.locator(".auth-switch a")).toHaveAttribute("href", "/auth/sign-in");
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
