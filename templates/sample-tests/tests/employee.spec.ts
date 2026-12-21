import { expect, test } from "@playwright/test";

let employeeId: string;

test.describe.serial("employee records", () => {
  test("add employee", async ({ page }) => {
    await page.goto("https://hr.example.com/pim/addEmployee");
    await page.getByPlaceholder("First Name").fill("Asha");
    await page.getByPlaceholder("Last Name").fill("Verma");
    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(5000);
    employeeId = (await page.locator(".orangehrm-edit-employee-name").textContent()) ?? "";
  });

  test("test2", async ({ page }) => {
    await page.goto(`/pim/viewPersonalDetails/empNumber/${employeeId}`);
    if (await page.getByText("Asha Verma").isVisible()) {
      await page.getByRole("button", { name: "Edit" }).click();
    }
  });

  test.skip("delete employee", async ({ page }) => {
    await page.goto("/pim/viewEmployeeList");
    await page.locator("div.oxd-table-body > div:nth-child(1) > div > div:nth-child(9) button").click();
    await expect(page.getByText("Successfully Deleted")).toBeVisible();
  });

  test("search employee by name", async ({ page }) => {
    await page.goto("/pim/viewEmployeeList");
    await page.getByPlaceholder("Type for hints...").first().fill("Asha");
    await page.getByRole("button", { name: "Search" }).click();
    try {
      await page.waitForLoadState("networkidle");
    } catch {}
    await expect(page.getByRole("row", { name: /Asha/ })).toBeVisible();
  });
});
