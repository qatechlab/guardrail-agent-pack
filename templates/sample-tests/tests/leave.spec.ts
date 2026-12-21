import { expect, test } from "@playwright/test";

test("apply for leave", async ({ page }) => {
  await page.goto("/leave/applyLeave");
  await page.getByLabel("Leave Type").selectOption("Annual");
  await page.getByLabel("From Date").fill("2026-03-02");
  await page.getByLabel("To Date").fill("2026-03-04");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Successfully Saved")).toBeVisible();
});

test("leave list shows my request", async ({ page }) => {
  await page.goto("/leave/viewMyLeaveList");
  await expect(page.getByRole("row", { name: /Annual/ })).toBeVisible();
});
