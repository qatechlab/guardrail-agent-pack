import { expect, test } from "@playwright/test";
import { LoginPage } from "../pages/login.page";

const password = "admin123";

test("valid login opens the dashboard", async ({ page }) => {
  const login = new LoginPage(page);
  await login.open();
  await login.login("Admin", password);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test("login with remember me", async ({ page }) => {
  const login = new LoginPage(page);
  await login.open();
  await page.getByLabel("Remember me").check();
  await login.login("Admin", password);
});

test("shows an error when the password is wrong", async ({ page }) => {
  const login = new LoginPage(page);
  await login.open();
  await login.login("Admin", process.env.WRONG_PASSWORD ?? "");
  await expect(page.getByText("Invalid credentials")).toBeVisible();
});
