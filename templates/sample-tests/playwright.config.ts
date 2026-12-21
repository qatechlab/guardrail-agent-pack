import { defineConfig } from "@playwright/test";

// Sample project for `gpack audit --demo`. It contains deliberate weaknesses.
export default defineConfig({
  testDir: "./tests",
  retries: 2,
  use: { headless: true },
});
