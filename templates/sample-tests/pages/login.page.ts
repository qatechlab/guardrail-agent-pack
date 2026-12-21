import type { Page } from "@playwright/test";

export class LoginPage {
  constructor(private page: Page) {}

  async open() {
    await this.page.goto("https://hr.example.com/auth/login");
  }

  async login(user: string, password: string) {
    await this.page.locator("//div[2]/form/div[1]/div/div[2]/input").fill(user);
    await this.page.locator("input[name='password']").fill(password);
    await this.page.locator("#app > div > div > form > div:nth-child(4) > button").click({ force: true });
    await this.page.waitForTimeout(3000);
  }
}
