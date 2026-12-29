import { defineConfig, devices } from "@playwright/test";

const url = `http://localhost:4173${process.env.BASE_PATH ?? "/"}`;

export default defineConfig({
  testDir: "e2e",
  use: { ...devices["Pixel 7"], baseURL: url },
  webServer: { command: "pnpm preview --strictPort", url },
});
